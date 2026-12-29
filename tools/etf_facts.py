"""Dane funduszy ETF (opłata, sektory, kraje, największe pozycje) od wystawców i z raportów funduszy w SEC.

    python3 tools/etf_facts.py            — wszystkie fundusze
    python3 tools/etf_facts.py SXR8.DE …  — tylko wskazane (reszta zostaje, jak była)

Zapisuje frontend-react/src/data/etfFacts.json. Fundusz, którego strona nie odpowie albo
odda dane nie do przyjęcia (np. sektory niesumujące się do 100%), zostaje z poprzednimi danymi
i trafia na listę błędów. Odświeżać mniej więcej co kwartał i wysłać zwykłym PR-em.
"""
import datetime
import html
import io
import json
import re
import subprocess
import sys
import zipfile
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path
from threading import Lock

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'frontend-react' / 'src' / 'data' / 'etfFacts.json'
UA = 'Zyskomierz/1.0'
SEC_UA = 'Zyskomierz https://zyskomierz.com'      # SEC wpuszcza tylko automaty, które podają, czyje są

# Nazwy sektorów u wystawców → te, których używa aplikacja (utils/sectors.js).
SECTORS = {
    'information technology': 'Technology', 'technology': 'Technology', 'it': 'Technology',
    'financials': 'Financial Services', 'financial': 'Financial Services',
    'health care': 'Healthcare', 'healthcare': 'Healthcare',
    'consumer discretionary': 'Consumer Cyclical', 'consumer staples': 'Consumer Defensive',
    'industrials': 'Industrials', 'materials': 'Basic Materials', 'basic materials': 'Basic Materials',
    'energy': 'Energy', 'utilities': 'Utilities', 'real estate': 'Real Estate',
    'communication': 'Communication Services', 'communication services': 'Communication Services',
    'telecommunications': 'Communication Services',
}
# Kraje jako kody ISO — nazwę w języku użytkownika daje przeglądarka (Intl.DisplayNames).
COUNTRY = {n: c for c, names in {
    'US': 'united states', 'JP': 'japan', 'GB': 'united kingdom', 'CA': 'canada', 'CH': 'switzerland', 'FR': 'france', 'DE': 'germany', 'AU': 'australia', 'NL': 'netherlands', 'ES': 'spain',
    'SE': 'sweden', 'IT': 'italy', 'DK': 'denmark', 'HK': 'hong kong', 'SG': 'singapore', 'FI': 'finland', 'BE': 'belgium', 'NO': 'norway', 'IL': 'israel', 'IE': 'ireland', 'PT': 'portugal', 'AT': 'austria',
    'NZ': 'new zealand', 'LU': 'luxembourg', 'CN': 'china', 'TW': 'taiwan', 'IN': 'india', 'KR': 'south korea|korea|korea, republic of|korea (south)|republic of korea', 'BR': 'brazil', 'ZA': 'south africa',
    'SA': 'saudi arabia', 'MX': 'mexico', 'AE': 'united arab emirates', 'MY': 'malaysia', 'ID': 'indonesia', 'TH': 'thailand', 'PL': 'poland', 'TR': 'turkey|turkiye|türkiye', 'KW': 'kuwait', 'QA': 'qatar', 'GR': 'greece',
    'CL': 'chile', 'PH': 'philippines', 'PE': 'peru', 'HU': 'hungary', 'CZ': 'czech republic|czechia', 'CO': 'colombia', 'EG': 'egypt', 'RO': 'romania', 'KZ': 'kazakhstan', 'UY': 'uruguay', 'PK': 'pakistan', 'VN': 'vietnam',
    'IS': 'iceland', 'BM': 'bermuda', 'KY': 'cayman islands', 'MO': 'macau', 'CY': 'cyprus', 'JE': 'jersey', 'GG': 'guernsey', 'IM': 'isle of man', 'MT': 'malta', 'PR': 'puerto rico', 'BS': 'bahamas', 'MC': 'monaco', 'GI': 'gibraltar',
    'SK': 'slovakia', 'SI': 'slovenia', 'LT': 'lithuania', 'LV': 'latvia', 'EE': 'estonia', 'HR': 'croatia', 'BG': 'bulgaria', 'AR': 'argentina', 'PA': 'panama', 'CR': 'costa rica', 'ZM': 'zambia', 'GH': 'ghana', 'BF': 'burkina faso',
}.items() for n in names.split('|')}
CASH = re.compile(r'cash|derivative|future|money market|forward|swap', re.I)


def get(url, data=None, headers=()):
    """curl zamiast urllib: strony wystawców odrzucają stare szyfry, a proxy obsługuje sam."""
    cmd = ['curl', '-sfL', '--compressed', '--retry', '2', '-m', '60', '-A', SEC_UA if 'sec.gov/' in url else UA, '-b', '']
    for h in headers:
        cmd += ['-H', h]
    if data is not None:
        cmd += ['-d', json.dumps(data)]
    r = subprocess.run(cmd + [url], capture_output=True)
    if r.returncode or not r.stdout:
        raise RuntimeError(f'pobieranie nieudane (curl {r.returncode}): {url}')
    return r.stdout


def num(s):
    m = re.search(r'-?[\d,]*\.?\d+([eE][-+]?\d+)?', str(s or ''))
    return float(m[0].replace(',', '')) if m else None


MONTHS = {m: i + 1 for i, m in enumerate(['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'])}


def iso(s):
    s = str(s or '')
    m = re.search(r'(\d{4})-(\d{2})-(\d{2})', s)
    if m:
        return m[0]
    m = re.search(r'(\d{1,2})[/ -]([A-Za-z]{3})[a-z]*[/ -](\d{4})', s)
    if m:
        return f'{m[3]}-{MONTHS[m[2].lower()]:02d}-{int(m[1]):02d}'
    m = re.search(r'([A-Za-z]{3})[a-z]* (\d{1,2}),? (\d{4})', s)
    if m:
        return f'{m[3]}-{MONTHS[m[1].lower()]:02d}-{int(m[2]):02d}'
    m = re.search(r'(\d{2})[.-](\d{2})[.-](\d{4})', s)
    return f'{m[3]}-{m[2]}-{m[1]}' if m else None


def group(pairs, names):
    """[(nazwa, procent)] → {nasza nazwa: procent}; gotówka i kontrakty pominięte, nieznane → 'Other'."""
    out = {}
    for name, w in pairs:
        if w is None or w <= 0 or CASH.search(name):
            continue
        key = names.get(name.strip().lower(), 'Other')
        out[key] = out.get(key, 0) + w
    return {k: round(v, 2) for k, v in sorted(out.items(), key=lambda x: -x[1]) if v >= 0.005}


TITLE = {'ucits': 'UCITS', 'etf': 'ETF', 'sa': 'SA', 'se': 'SE', 'nv': 'NV', 'ag': 'AG', 'asml': 'ASML', 'tsmc': 'TSMC', 'sap': 'SAP', 'hsbc': 'HSBC',
         'ibm': 'IBM', 'pkn': 'PKN', 'pko': 'PKO', 'pzu': 'PZU', 'kghm': 'KGHM', 'lpp': 'LPP', 'plc': 'plc', 'us': 'US', 'jpmorgan': 'JPMorgan', 'amd': 'AMD', 'sk': 'SK', 'bhp': 'BHP',
         'ab': 'AB', 'asa': 'ASA', 'spa': 'SpA', 'rtx': 'RTX', 'bp': 'BP', 'inc': 'Inc', 'corp': 'Corp', 'ltd': 'Ltd', 'hdfc': 'HDFC', 'icici': 'ICICI', 'dhl': 'DHL', 'abb': 'ABB', 'ubs': 'UBS', 'ing': 'ING', 'bnp': 'BNP', 'nvidia': 'NVIDIA',
         'totalenergies': 'TotalEnergies', 'mediatek': 'MediaTek', 'astrazeneca': 'AstraZeneca', 'pepsico': 'PepsiCo'}


def company(name):
    """„APPLE INC USD0.00001” → „Apple Inc”."""
    s = re.sub(r'\s+(USD|EUR|GBP|JPY|CHF|TWD|KRW|HKD|NPV|COM(MON)?( STOCK)?)\s?[\d.]*( CLASS [A-Z])?$', lambda m: (m[4] or ''), re.sub(r'\s+', ' ', html.unescape(name)).strip())
    s = re.sub(r'/the$', '', s, flags=re.I)
    s = re.sub(r'Aktiengesellschaft$', 'AG', s)
    s = re.sub(r'^Facebook Inc', 'Meta Platforms Inc', s)      # Vanguard trzyma dawną nazwę
    s = re.sub(r' N AG$', ' AG', re.sub(r' (Ps Par|PS PAR|DR|ADR) ', ' ', s))
    if s != s.upper():
        return ' '.join(TITLE.get(w.lower(), w) if w != w.lower() else w for w in s.split(' '))
    return ' '.join(TITLE.get(w.lower(), w if re.fullmatch(r'[A-Z]|.*\d.*', w) else w.capitalize()) for w in s.split(' '))


def top(rows, n=10):
    """[(nazwa, symbol, procent)] → największe pozycje bez gotówki."""
    rows = [(company(a), (b or '').strip().upper() or None, round(w, 2)) for a, b, w in rows if w and w > 0 and not CASH.search(a)]
    return [{'n': a, 's': b, 'w': w} if b and re.fullmatch(r'[A-Z][A-Z.]{0,5}', b) else {'n': a, 'w': w} for a, b, w in sorted(rows, key=lambda r: -r[2])[:n]]


# ── wystawcy ─────────────────────────────────────────────────────────────────

def ishares(pid):
    """Opłata, wielkość, indeks i rodzaj aktywów. Bez składu: iShares udostępnia go tylko do użytku osobistego."""
    raw = get('https://www.blackrock.com/varnish-api/uk-retail01-product-data/product-data/api/v1/get-fund-document?appType=PRODUCT_PAGE&appSubType=ISHARES'
              f'&targetSite=ishares-uk&locale=en_GB&portfolioId={pid}&component=fundDownloadV2&userType=individual').decode('utf-8-sig')
    sheets = {}
    for name, body in re.findall(r'<ss:Worksheet ss:Name="([^"]+)">(.*?)</ss:Worksheet>', raw, re.S):
        sheets[name] = [[html.unescape(re.sub(r'<[^>]+>', '', c)).strip() for c in re.findall(r'<ss:Data[^>]*>(.*?)</ss:Data>', r, re.S)]
                        for r in re.findall(r'<ss:Row.*?</ss:Row>', body, re.S)]
    facts = {r[0]: r for r in sheets.get('Key Facts', []) + sheets.get('Portfolio Characteristics', []) if len(r) > 1}
    val = lambda k: facts[k][1] if k in facts else None
    rows = sheets.get('Holdings', [])
    head = next((i for i, r in enumerate(rows) if 'Name' in r and 'Weight (%)' in r), None)
    hold, asof = [], None
    if head is not None:
        asof = next((iso(r[1]) for r in rows[:head] if len(r) > 1 and r[0] == 'as of'), None)
        h = rows[head]
        for r in rows[head + 1:]:
            if len(r) == len(h):
                hold.append(dict(zip(h, r)))
    aum = val('Net Assets of Fund') or val('Net Assets of Share Class') or val('Net Assets') or ''
    income = (val('Use of Income') or '').lower()
    assets = {}
    for h in hold:
        w = num(h['Weight (%)']) or 0
        a = h.get('Asset Class', '')
        k = 'cash' if CASH.search(a) else 'stock' if a == 'Equity' else 'bond' if re.search('fixed|bond', a, re.I) else 'commodity' if re.search('commod|alternat', a, re.I) else 'other'
        assets[k] = assets.get(k, 0) + w
    return {
        'isin': val('ISIN'), 'ter': num(val('Total Expense Ratio')), 'acc': True if 'accum' in income else False if 'distrib' in income else None,
        'idx': val('Benchmark Index'), 'rep': 'synthetic' if re.search('synth|swap', val('Product Structure') or '', re.I) else 'physical',
        'aum': [round(num(aum) * 1e6), aum[:3]] if num(aum) else None, 'start': iso(val('Share Class Launch Date') or val('Inception Date') or val('Fund Launch Date')), 'count': int(num(val('Number of Holdings')) or 0) or None,
        'assets': {max(assets, key=assets.get): 100} if assets else {},
        'asOf': asof or iso(' '.join(facts.get('Net Assets of Fund', []))), 'src': 'iShares',
    }


def xlsx(raw):
    """Wiersze arkusza jako {litera kolumny: tekst} — pustych komórek w pliku nie ma, więc sama kolejność by je pomyliła."""
    z = zipfile.ZipFile(io.BytesIO(raw))
    clean = lambda s: re.sub(r'<(/?)\w+:', r'<\1', s)
    ss = [html.unescape(''.join(re.findall(r'<t(?: [^>]*)?>(.*?)</t>', x, re.S))) for x in re.findall(r'<si>(.*?)</si>', clean(z.read('xl/sharedStrings.xml').decode()), re.S)]
    out = []
    for name in sorted(n for n in z.namelist() if re.match(r'xl/worksheets/sheet\d+\.xml', n)):
        for row in re.findall(r'<row.*?</row>', clean(z.read(name).decode()), re.S):
            cells = {}
            for attrs, body in re.findall(r'<c ([^>]*?)(?:/>|>(.*?)</c>)', row, re.S):
                ref, v = re.search(r'r="([A-Z]+)\d+"', attrs), re.search(r'<v>(.*?)</v>', body or '', re.S)
                txt = re.search(r'<t[^>]*>(.*?)</t>', body or '', re.S)
                val = ss[int(v[1])] if v and 't="s"' in attrs else v[1] if v else html.unescape(txt[1]) if txt else ''
                cells[ref[1] if ref else str(len(cells))] = val
            out.append(cells)
    return out


def table(rows, name, weight):
    """Wiersze arkusza → słowniki, od wiersza nagłówka z kolumnami `name` i `weight`. Zwraca też wiersze sprzed nagłówka."""
    i = next(i for i, r in enumerate(rows) if name in r.values() and weight in r.values())
    return rows[:i], [{h: r.get(c, '') for c, h in rows[i].items()} for r in rows[i + 1:]]


def spdr(code):
    """code: „spyi-gy”."""
    meta, rows = table(xlsx(get(f'https://www.ssga.com/library-content/products/fund-data/etfs/emea/holdings-daily-emea-en-{code}.xlsx')), 'Security Name', 'Percent of Fund')
    isin = re.search(r'\b[A-Z]{2}[A-Z0-9]{9}\d\b', ' '.join(' '.join(r.values()) for r in meta))
    return {'isin': isin and isin[0], 'count': sum(1 for r in rows if num(r.get('Percent of Fund'))), 'src': 'State Street SPDR'}


def xtrackers(isin):
    rows = xlsx(get(f'https://etf.dws.com/etfdata/export/GBR/ENG/excel/product/constituent/{isin}/'))
    _, rows = table(rows, 'Name', 'Weighting')
    rows, pct = [r for r in rows if num(r['Weighting'])], lambda r: num(r['Weighting']) * 100
    kinds = {}
    for r in rows:
        k = r['Type of Security']
        k = 'stock' if re.search('equit|share|receipt', k, re.I) else 'bond' if re.search('bond|note|govern', k, re.I) else 'cash' if CASH.search(k) else 'other'
        kinds[k] = kinds.get(k, 0) + pct(r)
    sect = [(r['Industry Classification'], pct(r)) for r in rows]
    return {'isin': isin, 'count': len(rows), 'assets': kinds, 'sectors': group(sect, SECTORS), 'countries': group([(r.get('Country') or '', pct(r)) for r in rows if r.get('Country') not in ('', '-', None)], COUNTRY),
            'top': top([(r['Name'], None, pct(r)) for r in rows]), 'asOf': datetime.date.today().isoformat(), 'src': 'Xtrackers (DWS)'}


VG = '''query Q($p: [String!]!) { funds(portIds: $p) { sectorDiversification { date sectorName fundPercent } marketAllocation { date countryName fundMktPercent holdingStatCode } }
 borHoldings(portIds: $p) { holdings(limit: 40) { items { securityLongDescription issuerName ticker marketValuePercentage effectiveDate } totalHoldings } } }'''


def vanguard(slug):
    d = json.loads(get(f'https://www.vanguardinvestor.co.uk/api/funds/vanguard-{slug}'))
    q = json.loads(get('https://www.vanguardinvestor.co.uk/gpx/graphql', {'query': VG, 'variables': {'p': [d['portId']]}}, ['Content-Type: application/json', 'x-consumer-id: uk0']))['data']
    f, h = q['funds'][0], ((q.get('borHoldings') or [{}])[0].get('holdings') or {})
    sect, land = f.get('sectorDiversification') or [], f.get('marketAllocation') or []
    codes = [c['holdingStatCode'] for c in land]
    land = [c for c in land if c['holdingStatCode'] == max(set(codes), key=codes.count)] if land else []
    aum, scale = d.get('totalNetAssets') or {}, {'Billion': 1e9, 'Million': 1e6}
    unit = next((v for k, v in scale.items() if k in str(aum.get('value'))), None)
    return {
        'ter': num(d['OCF']), 'acc': d['shareClassCode'] == 'ACCM', 'idx': d.get('benchmark'), 'rep': 'physical',
        'aum': [round(num(aum['value']) * unit), aum['currency']] if unit else None, 'start': iso(d.get('inceptionDate')),
        'count': int(num(d.get('numberOfStocks')) or 0) or int(num(d.get('numberOfBonds')) or 0) or h.get('totalHoldings'),
        'assets': {{'STCK': 'stock', 'BOND': 'bond'}.get(a['code'], 'cash' if CASH.search(a['label']) else 'other'): a['value'] for a in d.get('assetAllocations') or []},
        'sectors': group([(s['sectorName'], num(s['fundPercent'])) for s in sect], SECTORS), 'countries': group([(c['countryName'], num(c['fundMktPercent'])) for c in land], COUNTRY),
        'top': top([(i.get('issuerName') or i['securityLongDescription'], i.get('ticker'), num(i['marketValuePercentage'])) for i in h.get('items') or []]),
        'asOf': iso((sect or land or [{}])[0].get('date')) or iso(aum.get('asOfDate')), 'src': 'Vanguard',
    }


def vanguard_us(ticker):
    base = f'https://investor.vanguard.com/vmf/api/{ticker}'
    prof, hold, div = (json.loads(get(f'{base}/{x}')) for x in ('profile', 'portfolio-holding/stock.json', 'diversification'))
    rows = hold['fund']['entity']
    sect = ((div.get('sector') or {}).get('long') or [{}])[0].get('item') or []
    return {'ter': num(prof['fundProfile']['expenseRatio']), 'start': iso(prof['fundProfile']['inceptionDate']), 'count': hold.get('size'), 'acc': False, 'rep': 'physical', 'assets': {'stock': 100},
            'sectors': group([(i['name'], num(i.get('currYrPct'))) for i in sect], SECTORS),
            'countries': group([(i['name'], num(i.get('currYrPct'))) for i in (div.get('country') or {}).get('item') or []], COUNTRY),
            'top': top([(r.get('longName') or r['shortName'], r.get('ticker'), num(r['percentWeight'])) for r in rows]), 'asOf': iso(hold['asOfDate']), 'src': 'Vanguard'}


def ishares_us(ticker):
    """Amerykańskie iShares: opłata, wielkość i start; skład jest z ich raportu SEC."""
    global _US
    _US = _US or json.loads(get('https://www.ishares.com/us/product-screener/product-screener-v3.1.jsn?dcrPath=/templatedata/config/product-screener-v3/data/en/us-ishares/ishares-product-screener-excel-config&siteEntryPassthrough=true'))
    d = next(v for v in _US.values() if v.get('localExchangeTicker') == ticker)
    date = str(d['inceptionDate']['r'])
    return {'isin': d['isin'], 'ter': d['fees']['r'], 'aum': [round(d['totalNetAssetsFund']['r']), 'USD'], 'start': f'{date[:4]}-{date[4:6]}-{date[6:]}', 'asOf': iso(d['totalNetAssetsFundAsOf']['d']), 'src': 'iShares'}


_US = None


def amundi(isin):
    q = {'context': {'countryCode': 'LUX', 'languageCode': 'en', 'userProfileName': 'RETAIL'}, 'productIds': [isin], 'productType': 'PRODUCT',
         'characteristics': ['TER', 'FUND_AUM', 'DISTRIBUTION_POLICY'], 'composition': {'compositionFields': ['name', 'weight', 'sector', 'countryOfRisk', 'type', 'date']}}
    d = json.loads(get('https://www.amundietf.lu/mapi/ProductAPI/getProductsData', q, ['Content-Type: application/json']))['products'][0]
    rows = [r['compositionCharacteristics'] for r in d['composition']['compositionData']]
    eq = [r for r in rows if 'EQUITY' in (r.get('type') or '')]
    c, w = d['characteristics'], sum(r['weight'] for r in eq) * 100
    return {'isin': isin, 'ter': c['TER'], 'aum': [round(c['FUND_AUM']), d['currencies']['BASE_CURRENCY']], 'acc': c['DISTRIBUTION_POLICY'].startswith('Capital'), 'rep': 'physical', 'count': len(eq),
            'assets': {'stock': w, 'cash': 100 - w}, 'sectors': group([(r.get('sector') or '', r['weight'] * 100) for r in eq], SECTORS), 'countries': group([(r.get('countryOfRisk') or 'Other', r['weight'] * 100) for r in eq], COUNTRY),
            'top': top([(r['name'], None, r['weight'] * 100) for r in eq]), 'asOf': rows[0]['date'], 'src': 'Amundi'}


# ── raporty funduszy z USA w SEC (formularz N-PORT, wolno je swobodnie wykorzystywać) ──

# Branżę spółki rozpoznajemy po tym, który fundusz branżowy ją trzyma — raport sam jej nie podaje.
SECTOR_FUNDS = {
    'Technology': 'XLK IXN VGT', 'Financial Services': 'XLF IXG VFH EUFN', 'Healthcare': 'XLV IXJ VHT', 'Energy': 'XLE IXC VDE', 'Consumer Cyclical': 'XLY RXI VCR', 'Consumer Defensive': 'XLP KXI VDC',
    'Industrials': 'XLI EXI VIS', 'Basic Materials': 'XLB MXI VAW PICK', 'Utilities': 'XLU JXI VPU', 'Communication Services': 'XLC IXP VOX', 'Real Estate': 'XLRE VNQ REET VNQI',
}
SEC_CIK = {'SPY': '884394', 'DIA': '1041130'}      # fundusze powiernicze: nie ma ich na liście serii SEC
UNKNOWN_MAX = 12      # przy większym udziale nierozpoznanych spółek podział na sektory wprowadzałby w błąd


@lru_cache(None)
def sec_series():
    return {r[3]: r[1] for r in json.loads(get('https://www.sec.gov/files/company_tickers_mf.json'))['data']}


@lru_cache(None)
def sec_report(ticker):
    """Najnowszy raport funduszu: (data, [{nazwa, isin, lei, rodzaj, kraj, procent, wykup}])."""
    feed = get(f'https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK={SEC_CIK.get(ticker) or sec_series()[ticker]}&type=NPORT-P&dateb=&owner=include&count=10&output=atom').decode()
    x = get(re.search(r'<filing-href>([^<]+)/[^/<]+<', feed)[1] + '/primary_doc.xml').decode()
    f = lambda t, k: html.unescape((re.search(rf'<(?:\w+:)?{k}>([^<]*)<', t) or [0, ''])[1]).strip()
    attr = lambda t, k: (re.search(k, t) or [0, ''])[1]
    rows = [{'name': f(r, 'name'), 'isin': attr(r, r'<(?:\w+:)?isin value="([^"]+)"'), 'lei': f(r, 'lei').replace('N/A', ''), 'country': f(r, 'invCountry'), 'w': float(f(r, 'pctVal') or 0),
             'mat': f(r, 'maturityDt'), 'kind': f(r, 'assetCat') or attr(r, 'assetCat="([^"]+)"')} for r in re.findall(r'<(?:\w+:)?invstOrSec>(.*?)</(?:\w+:)?invstOrSec>', x, re.S)]
    return f(x, 'repPdDate'), rows


def bare(name):
    """„The Coca-Cola Co.” i „COCA-COLA COMPANY” → ta sama nazwa."""
    s = re.sub(r'[^A-Z0-9 ]', ' ', name.upper())
    return ' '.join(re.sub(r'\b(INC|CORP|CORPORATION|CO|COMPANY|LTD|LIMITED|PLC|SA|AG|NV|SE|AB|ASA|SPA|OYJ|AS|HOLDINGS?|GROUP|CLASS [A-C]|CL [A-C]|THE|ADR|SPONSORED|REIT|TRUST|KGAA|SPOLKA AKCYJNA|S A|N A|N V)\b', '', s).split())


SEC_LOCK = Lock()


@lru_cache(None)
def sec_sectors():
    out = {}
    for level in range(4):      # najpierw fundusze z USA, potem światowe — pierwsze przypisanie zostaje
        for sector, funds in SECTOR_FUNDS.items():
            for t in funds.split()[level:level + 1]:
                for r in sec_report(t)[1]:
                    if r['kind'] == 'EC':
                        for k in (r['isin'], r['lei'], bare(r['name'])):
                            if k:
                                out.setdefault(k, sector)
    out.update({bare(n): SECTOR_PL[k] for n, k in SEC_PL.items()})
    out.update({n: sector for sector, names in SEC_WORLD.items() for n in names.split('; ')})
    return out


@lru_cache(None)
def sec_tickers():
    out = {}
    for r in json.loads(get('https://www.sec.gov/files/company_tickers.json')).values():
        out.setdefault(bare(re.sub(r'\s*/[A-Z]{2,3}/?$', '', r['title'])), r['ticker'])      # „APPLIED MATERIALS INC /DE”
    return out


EUROPE = set('AT BE CH DE DK ES FI FR GB IE IT NL NO PT SE'.split())
# Siedziba tylko na papierze → kraj, w którym spółka działa: ogólnie i dla znanych wyjątków.
OFFSHORE = {'KY': 'CN', 'BM': 'HK', 'JE': 'GB', 'GG': 'GB', 'IM': 'GB'}
LAND = {'AIRBUS': 'FR', 'STMICROELECTRONICS': 'FR', 'FERRARI': 'IT', 'STELLANTIS': 'IT', 'TENARIS': 'IT', 'DAVIDE CAMPARI MILANO': 'IT', 'FERROVIAL': 'ES', 'QIAGEN': 'DE', 'ARGENX': 'BE', 'INPOST': 'PL', 'AEGON': 'NL',
        'SPOTIFY TECHNOLOGY': 'SE', 'AERCAP': 'IE', 'AMCOR': 'AU', 'GRAB': 'SG', 'CREDICORP': 'PE', 'NU': 'BR',
        **dict.fromkeys(['CK HUTCHISON', 'CK ASSET', 'WH', 'SANDS CHINA', 'SITC INTERNATIONAL', 'WHARF REAL ESTATE INVESTMENT', 'ESR'], 'HK')}


ALPHABET = {'US02079K3059': 'Alphabet Inc Class A', 'US02079K1079': 'Alphabet Inc Class C'}      # w raporcie obie klasy nazywają się tak samo


def land(r, us):
    """Kraj spółki: z indeksu USA → US, dalej wyjątki, chińskie papiery notowane w Hongkongu i na Kajmanach → CN."""
    if r['isin'] in us:
        return 'US'
    return LAND.get(bare(r['name'])) or ('CN' if r['isin'][:3] in ('CNE', 'KYG') else OFFSHORE.get(r['country'], r['country']))


REGIONS = {'EUROPE': EUROPE, 'EMU': set('AT BE DE ES FI FR IE IT NL PT'.split())}


def within(only):
    """„US CA” → tylko te kraje, „-EMU” → bez nich, „EUROPE -GB” → Europa bez Wielkiej Brytanii."""
    pick = lambda minus: set().union(*(REGIONS.get(p.lstrip('-'), {p.lstrip('-')}) for p in only.split() if p.startswith('-') == minus))
    yes, no = pick(False), pick(True)
    return lambda c: (not yes or c in yes) and c not in no


# Indeksy branżowe funduszy w UE mają limit na spółkę (największa 35%, reszta 20%, przy rewizji z zapasem 10%).
# Poniżej tych progów limit nic nie zmienia, a skład to po prostu ta branża z indeksu.
CAP = (31.5, 18)
YEARS = ((1, '0 - 1'), (2, '1 - 2'), (3, '2 - 3'), (5, '3 - 5'), (7, '5 - 7'), (10, '7 - 10'), (15, '10 - 15'), (20, '15 - 20'), (999, '20+'))


def sec_bonds(ticker):
    """Fundusz obligacji z raportu SEC: terminy wykupu i kraje emitentów."""
    date, rows = sec_report(ticker)
    rows, day = [r for r in rows if r['mat'] and r['w'] > 0], datetime.date.fromisoformat
    full, maturity, lands = sum(r['w'] for r in rows), {}, {}
    for r in rows:
        k = next(n for limit, n in YEARS if (day(r['mat']) - day(date)).days / 365.25 <= limit) + ' Years'
        maturity[k] = maturity.get(k, 0) + r['w'] / full * 100
        k = r['country'].replace('XX', 'Other') or 'Other'      # XX: instytucje międzynarodowe
        lands[k] = lands.get(k, 0) + r['w'] / full * 100
    return {'count': len(rows), 'assets': {'bond': full, 'cash': max(0, 100 - full)}, 'maturity': {f'{n} Years': maturity[f'{n} Years'] for _, n in YEARS if f'{n} Years' in maturity}, 'countries': lands, 'asOf': date, 'src': 'SEC'}


def sec(ticker, only=None, sector=None):
    """Skład funduszu z raportu SEC. only: część indeksu światowego (within) albo 'BONDS'; sector: tylko ta branża."""
    if only == 'BONDS':
        return sec_bonds(ticker)
    with SEC_LOCK:
        (date, rows), sectors, symbols, us = sec_report(ticker), sec_sectors(), sec_tickers(), {r['isin'] for r in sec_report('VTI')[1] if r['isin']}
    eq = [r | {'land': land(r, us)} for r in rows if r['kind'] in ('EC', 'EP') and r['w'] > 0]
    full, other = sum(r['w'] for r in eq), sum(r['w'] for r in rows if r['kind'] == 'SN')      # SN: noty strukturyzowane
    of = lambda r: next((sectors[x] for x in (r['isin'], r['lei'], bare(r['name'])) if x in sectors), 'Other')
    eq = [r for r in eq if (not only or within(only)(r['land'])) and (not sector or of(r) == sector)]
    stock = sum(r['w'] for r in eq)
    pl, split, lands = {bare(n): k for n, k in SEC_PL.items()}, {}, {}
    for r in eq:
        k = of(r)
        split[k] = split.get(k, 0) + r['w'] / stock * 100
        lands[r['land']] = lands.get(r['land'], 0) + r['w'] / stock * 100
    if sector:
        firms = {}
        for r in eq:
            firms[bare(r['name'])] = firms.get(bare(r['name']), 0) + r['w'] / stock * 100
        big = sorted(firms.values(), reverse=True)
        if big[0] > CAP[0] or big[1] > CAP[1]:
            raise ValueError(f'{ticker} {sector}: limit na spółkę zmienia skład ({big[0]:.0f}%, {big[1]:.0f}%)')
    if split.get('Other', 0) > UNKNOWN_MAX:
        print(f"   {ticker}: {split['Other']:.0f}% spółek bez branży, sektory pominięte")
        split = {}

    def symbol(r):
        s = 'GOOG' if r['isin'] == 'US02079K1079' else (symbols.get(bare(r['name'])) or '').replace('-', '.')
        return None if bare(r['name']) in pl or re.fullmatch(r'[A-Z]{4}[FY]', s) else s      # „NSRGY”: kwit z rynku pozagiełdowego, nie akcja z funduszu
    return {'count': len(eq), 'assets': {'stock': full, 'other': other, 'cash': max(0, 100 - full - other)}, 'sectors': split, 'countries': lands,
            'top': top([(name_pl(pl[bare(r['name'])]) if bare(r['name']) in pl else ALPHABET.get(r['isin'], r['name']), symbol(r), r['w'] * (full / stock)) for r in eq]), 'asOf': date, 'src': 'SEC'}


def spdr_page(slug):
    t = re.sub(r'(\| ?)+', '|', re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', '|', html.unescape(get(f'https://www.ssga.com/uk/en_gb/intermediary/etfs/{slug}').decode()))))
    f = lambda k: (re.search(re.escape(k) + r' ?\|([^|]+)', t) or [0, ''])[1].strip()
    return {'ter': num(f('TER')), 'idx': f('Benchmark') or None, 'acc': {'Accumulation': True, 'Distribution': False}.get(f('Income Treatment')), 'start': iso(f('Inception Date')), 'rep': 'physical'}


def beta_page():
    """Opłaty i aktywa Beta ETF z listy funduszy wystawcy → {ticker: …}."""
    t = re.sub(r'(\| ?)+', '|', re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', '|', re.sub(r'<script.*?</script>|<style.*?</style>', '', html.unescape(get('https://betaetf.pl/nasze-fundusze').decode()), flags=re.S))))
    out = {}
    for m in re.finditer(r'ISIN\|(PL[A-Z0-9]{10})\|Ticker GPW\|(\w+)\|.*?Aktywa\|([\d.]+) mln zł\|Replikacja\|(\w+)\|TER\|[^|]*\|([\d.]+)', t):
        out[m[2]] = {'isin': m[1], 'aum': [round(float(m[3]) * 1e6), 'PLN'], 'rep': 'physical' if m[4].startswith('Fiz') else 'synthetic', 'ter': float(m[5]), 'src': 'Beta ETF', 'asOf': datetime.date.today().isoformat()}
    return out


def invesco(isin):
    base = f'https://dng-api.invesco.com/cache/v1/accounts/en_GB/shareclasses/{isin}'
    d = json.loads(get(f'{base}?expand=nav&idType=isin&variationType=fundDetails'))
    out = {'isin': isin, 'ter': d.get('fundManagementCharge'), 'rep': (d.get('replicationMethod') or '').lower() or None,
           'aum': [round(d['aum']), d['shareClassCurrency']] if d.get('aum') else None, 'asOf': d.get('aumDate'), 'src': 'Invesco'}
    try:
        h = json.loads(get(f'{base}/holdings/index?idType=isin'))
        out.update(count=len(h['holdings']), top=top([(r['name'], None, r['weight']) for r in h['holdings']]), asOf=h['effectiveDate'])
    except RuntimeError:
        pass      # fundusz na złoto nie ma listy składników
    return out


def vaneck(slug):
    page = html.unescape(get(f'https://www.vaneck.com/ucits/investments/{slug}/overview/').decode())
    text = re.sub(r'(\| ?)+', '|', re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', '|', re.sub(r'<script.*?</script>|<style.*?</style>', '', page, flags=re.S))))
    blocks = re.findall(r'<ve-(holdingsblock|holdingsweightingschartblock)[^>]*data-blockid="(\d+)" data-pageid="(\d+)"[^>]*data-template="([^"]*)"', page)
    out = {'ter': num((re.search(r'Total Expense Ratio ?\|([\d.]+)', text) or [0, None])[1]), 'isin': (re.search(r'ISIN:?\|([A-Z0-9]{12})', text) or [0, None])[1], 'rep': 'physical',
           'start': iso((re.search(r'Inception Date ?\|([^|]+)', text) or [0, None])[1]), 'src': 'VanEck', 'sectors': {}, 'countries': {}}
    m = re.search(r'Total Net Assets ?\|([$€£])\|([\d.,]+) (billion|million)', text, re.I)
    if m:
        out['aum'] = [round(num(m[2]) * (1e9 if m[3].lower() == 'billion' else 1e6)), {'$': 'USD', '€': 'EUR', '£': 'GBP'}[m[1]]]
    ticker = re.search(r'<title>[^<|]*\|\s*([A-Z0-9]+)', page)[1]
    # Część europejskich funduszy ma w tych danych dopisek „UCT”.
    first = next(b for b in blocks if b[0] == 'holdingsblock')
    holdings = lambda t: json.loads(get(f'https://www.vaneck.com/Main/HoldingsBlock/GetDataset/?blockId={first[1]}&pageId={first[2]}&ticker={t}'))
    d = holdings(f'UCT{ticker}')
    ticker, d = (f'UCT{ticker}', d) if d['Holdings'] else (ticker, holdings(ticker))
    for kind, bid, pid, tpl in blocks:
        if tpl.startswith('Index'):
            continue
        if kind == 'holdingsblock':
            rows = [r for r in d['Holdings'] if r['LabelType'] == 'Holdings']
            cash = sum(num(r['Weight']) or 0 for r in rows if CASH.search(r['HoldingName'] + r['AssetClass']))
            out.update(count=len(rows), asOf=iso(d['AsOfDate']), assets={'stock': 100 - cash, 'cash': cash},
                       top=top([(r['HoldingName'], re.sub(r' US$', '', r['Label']), num(r['Weight'])) for r in rows]))
        else:
            w = json.loads(get(f'https://www.vaneck.com/Main/HoldingsWeightingsChartBlock/GetContent/?blockid={bid}&pageid={pid}&ticker={ticker}'))['data']
            pairs = [(re.sub(r' Region$', '', r['Label']), num(r['Weight'])) for r in w['Holdings'] or []]
            if w['WeightingsType'] == 'Sector':
                out['sectors'] = group(pairs, SECTORS)
            elif w['WeightingsType'].startswith('Country'):
                out['countries'] = group(pairs, COUNTRY)
    return out


def name_pl(n):
    return NAMES_PL.get(n) or (n if len(n) < 5 else n.capitalize())


def gpw(index):
    """Skład indeksu GPW z wagami (gpwbenchmark.pl); symbole i branże spółek — SECTOR_PL."""
    page = get(f'https://gpwbenchmark.pl/ajaxindex.php?action=GPWIndexes&start=ajaxPortfolio&format=html&lang=PL&isin={index}').decode()
    rows = []
    for r in re.findall(r'<tr.*?</tr>', page, re.S):
        c = [re.sub(r'\s+', '', html.unescape(re.sub(r'<[^>]+>', '', x))) for x in re.findall(r'<td.*?</td>', r, re.S)]
        if len(c) >= 5 and re.fullmatch(r'[A-Z]{2}[A-Z0-9]{9}\d', c[1]):
            rows.append((c[0], float(c[4].replace(',', '.'))))
    if len(rows) < 15:
        raise RuntimeError(f'indeks {index}: {len(rows)} spółek')
    missing = [n for n, _ in rows if n not in SECTOR_PL]
    if missing:
        print('   bez branży:', ', '.join(missing))
    return {'count': len(rows), 'sectors': group([(SECTOR_PL.get(n, 'x'), w) for n, w in rows], {**{s.lower(): s for s in SECTORS.values()}}),
            'countries': {'PL': 100}, 'assets': {'stock': 100}, 'top': [{'n': name_pl(n), 'w': round(w, 2)} for n, w in sorted(rows, key=lambda x: -x[1])[:10]], 'asOf': iso(page), 'src': 'GPW Benchmark'}


# Branże spółek z WIG20, mWIG40 i sWIG80 (nazwy skrócone z GPW), w podziale jak u wystawców ETF-ów.
SECTOR_PL = {n: k for k, names in {
    'Financial Services': 'PKOBP PEKAO PZU ERSTEPL MBANK ALIOR KRUK INGBSK MILLENNIUM XTB BNPPPL HANDLOWY GPW BOS MCI QUERCUS VOTUM',
    'Energy': 'PKNORLEN UNIMOT BOGDANKA JSW BUMECHDEF',
    'Consumer Cyclical': 'ALLEGRO LPP MODIVO PEPCO INTERCARS AUTOPARTN RAINBOW VRG OPONEO.PL ANSWEAR DADELO AMREST ENTER WIELTON SANOK AMICA FORTE REX BENEFIT AMBRA',
    'Consumer Defensive': 'DINOPL ZABKA EUROCASH TARCZYNSKI WAWEL ASTARTA IMCOMPANY TOYA',
    'Basic Materials': 'KGHM GRUPAAZOTY KETY COGNOR STALPROD PCCROKITA SNIEZKA SELENAFM ARCTIC GREENX BORYSZEW STALEXP MENNICA DECORA',
    'Industrials': 'BUDIMEX NEWAG MIRBUD MOBRUK POLIMEXMS LUBAWA TORPOL FERRO APATOR ELEKTROTI NIEWIADOW UNIBEP MOSTALZAB ATREM ZREMB SCANWAY CREOTECH ONDE GRUPRACUJ ARLEN',
    'Technology': 'ASSECOPOL ASBIS CYBERFLKS COMP ABPL VERCOM TEXT DIGITANET VOXEL ASSECOSEE ASSECOBS DATAWALK SYGNITY VIGOPHOTN WASKO PASSUS NTTSYSTEM ACTION CRQUANTUM SNTVERSE',
    'Communication Services': 'CDPROJEKT ORANGEPL CYFRPLSAT WIRTUALNA TSGAMES AGORA CIGAMES HUUUGE PLAYWAY 11BIT BLOOBER CREEPYJAR',
    'Utilities': 'PGE TAURONPE ENEA PEP KOGENERA',
    'Real Estate': 'DEVELIA DOMDEV MURAPOL ROBYG ARCHICOM ECHO ATAL',
    'Healthcare': 'DIAG SYNEKTIK NEUCA MEDINICE SELVITA CLNPHARMA SYN2BIO BIOCELTIX RYVU CAPTORTX SCPFL MEDICALG MERCATOR BIOTON',
}.items() for n in names.split()}

# Pełne nazwy z raportu SEC → nazwy skrócone z GPW.
SEC_PL = {'POWSZECHNA KASA OSZCZEDNOSCI BANK POLSKI': 'PKOBP', 'ORLEN': 'PKNORLEN', 'BANK POLSKA KASA OPIEKI': 'PEKAO', 'ALLEGRO.EU': 'ALLEGRO', 'POWSZECHNY ZAKLAD UBEZPIECZEN': 'PZU', 'ERSTE BANK POLSKA': 'ERSTEPL',
          'KGHM POLSKA MIEDZ': 'KGHM', 'LPP': 'LPP', 'MBANK': 'MBANK', 'DINO POLSKA': 'DINOPL', 'BENEFIT SYSTEMS': 'BENEFIT', 'CD PROJEKT RED': 'CDPROJEKT', 'XTB': 'XTB', 'ASSECO POLAND': 'ASSECOPOL', 'ZABKA': 'ZABKA',
          'GRUPA KETY': 'KETY', 'BANK MILLENNIUM': 'MILLENNIUM', 'ALIOR BANK': 'ALIOR', 'PGE POLSKA GRUPA ENERGETYCZNA': 'PGE', 'ORANGE POLSKA': 'ORANGEPL', 'BUDIMEX': 'BUDIMEX', 'TAURON POLSKA ENERGIA': 'TAURONPE',
          'PEPCO': 'PEPCO', 'KRUK': 'KRUK', 'ENEA': 'ENEA', 'MODIVO': 'MODIVO', 'CYFROWY POLSAT': 'CYFRPLSAT', 'BANK HANDLOWY W WARSZAWIE': 'HANDLOWY', 'AUTO PARTNER': 'AUTOPARTN', 'DIAGNOSTYKA': 'DIAG',
          'JASTRZEBSKA SPOLKA WEGLOWA': 'JSW', 'GRUPA AZOTY': 'GRUPAAZOTY'}

# Największe spółki spoza funduszy branżowych (głównie rynki wschodzące); nazwy po bare().
SEC_WORLD = {
    'Financial Services': 'HDFC BANK; ICICI BANK; AL RAJHI BANKING AND INVESTMENT SJSC; ITAU UNIBANCO; ITAUSA; BANK LEUMI LE ISRAEL B M; BANK HAPOALIM B M; OTP BANK NYRT; SAUDI NATIONAL BANK SJSC; KUWAIT FINANCE HOUSE K S C P; HANA FINANCIAL; FIRSTRAND; BOC HONG KONG; '
                          'AXIS BANK; KOTAK MAHINDRA BANK; AGRICULTURAL BANK OF CHINA; CAPITEC; BAJAJ FINANCE; E SUN FINANCIAL; STANDARD BANK; FIRST ABU DHABI BANK P J S C; NATIONAL BANK OF KUWAIT K P; MEGA FINANCIAL; SINOPAC FINANCIAL; QATAR NATIONAL BANK Q P S C; '
                          'STATE BANK OF INDIA; GREAT WEST LIFECO; FIRST FINANCIAL; EMIRATES NBD BANK P J S C; KGI FINANCIAL; GRUPO CIBEST; SAMSUNG LIFE INSURANCE; SAMSUNG FIRE MARINE INSURANCE; PUBLIC BANK BHD; PT BANK CENTRAL ASIA TBK; WOORI FINANCIAL; '
                          'PICC PROPERTY AND CASUALTY; MALAYAN BANKING BERHAD; BANCO BRADESCO; SINGAPORE EXCHANGE; SHRIRAM FINANCE; IA FINANCIAL; HUA NAN FINANCIAL; CIMB BERHAD; RIYAD BANK SJSC; MIZRAHI TEFAHOT BANK',
    'Energy': 'RELIANCE INDUSTRIES; PETROLEO BRASILEIRO PETROBRAS; SAUDI ARABIAN OIL; WHITECAP RESOURCES; CHINA SHENHUA ENERGY; CHINA PETROLEUM AND CHEMICAL',
    'Communication Services': 'SPOTIFY TECHNOLOGY; BHARTI AIRTEL; SAUDI TELECOM SJSC; MTN; CHUNGHWA TELECOM; EMIRATES TELECOMMUNICATIONS PJSC',
    'Technology': 'SAMSUNG ELECTRO MECHANICS; UNIMICRON TECHNOLOGY; INFOSYS; NEBIUS; ASIA VITAL COMPONENTS; QUANTA COMPUTER; YAGEO; SAMSUNG SDI; ACCTON TECHNOLOGY; TATA CONSULTANCY SERVICES; CHROMA ATE; TOWER SEMICONDUCTOR; LENOVO; GLOBAL UNICHIP; ASUSTEK COMPUTER INCORPORATION; '
                  'WIWYNN; NANYA TECHNOLOGY; KING SLIDE WORKS; JENTECH PRECISION INDUSTRIAL; WISTRON; LARGAN PRECISION; ASPEED TECHNOLOGY; WINBOND ELECTRONICS; LITE ON TECHNOLOGY; HCL TECHNOLOGIES; CHECK POINT SOFTWARE TECHNOLOGIES; TECH MAHINDRA; REALTEK SEMICONDUCTOR',
    'Healthcare': 'TEVA PHARMACEUTICAL INDUSTRIES; ROYALTY PHARMA; CELLTRION; WUXI BIOLOGICS CAYMAN; SUN PHARMACEUTICAL INDUSTRIES; FISHER PAYKEL HEALTHCARE; INNOVENT BIOLOGICS; DIVI S LABORATORIES; PHARMAESSENTIA; SAMSUNG BIOLOGICS',
    'Basic Materials': 'ANGLOGOLD ASHANTI; GOLD FIELDS; PAN AMERICAN SILVER',
    'Industrials': 'SUNBELT RENTALS; LARSEN AND TOUBRO; AERCAP; ELBIT SYSTEMS; BOMBARDIER; SAMSUNG C T; RB GLOBAL; BHARAT ELECTRONICS; SINGAPORE TECHNOLOGIES ENGINEERING; GFL ENVIRONMENTAL; EMBRAER; LG ENERGY SOLUTION',
    'Consumer Cyclical': 'NASPERS; MAHINDRA AND MAHINDRA; YUM CHINA; ETERNAL; RYOHIN KEIKAKU; MARUTI SUZUKI INDIA; HYUNDAI MOBIS; LG ELECTRONICS',
    'Consumer Defensive': 'COCA COLA EUROPACIFIC PARTNERS; KWEICHOW MOUTAI; KT G; HINDUSTAN UNILEVER; AMBEV',
    'Utilities': 'CLP; NTPC; POWER GRID OF INDIA',
}

# Duże spółki z rynków wschodzących, których nie trzyma żaden z funduszy branżowych powyżej.
for _sector, _names in {
    'Financial Services': 'CHINA PACIFIC INSURANCE; BANK OF COMMUNICATIONS; CHOLAMANDALAM INVESTMENT AND FINANCE; SBI LIFE INSURANCE; BAJAJ FINSERV; CHINA CITIC BANK; JIO FINANCIAL SERVICES; ONE 97 COMMUNICATIONS; '
                          'PB FINTECH; FEDERAL BANK; CITIC SECURITIES; POSTAL SAVINGS BANK OF CHINA; BSE; AU SMALL FINANCE BANK; INDUSIND BANK; EUROBANK; PEOPLE S INSURANCE OF CHINA; ABU DHABI COMMERCIAL BANK PJSC; '
                          'PIRAEUS BANK; GUOTAI HAITONG SECURITIES; HDFC LIFE INSURANCE; NEW CHINA LIFE INSURANCE; ABSA; HDFC ASSET MANAGEMENT; PT BANK RAKYAT INDONESIA PERSERO TBK; CHINA INTERNATIONAL CAPITAL; '
                          'QATAR ISLAMIC BANK Q P S C; POWER FINANCE; ALINMA BANK SJSC; SANLAM; TAIWAN COOPERATIVE FINANCIAL; SAUDI AWWAL BANK SJSC; ABU DHABI ISLAMIC BANK PJSC; DISCOVERY; '
                          'ICICI LOMBARD GENERAL INSURANCE; REC; PT BANK MANDIRI PERSERO TBK; IDFC FIRST BANK; ALPHA BANK; MULTI COMMODITY EXCHANGE OF INDIA; YES BANK; NEDBANK; CHINA GALAXY SECURITIES; '
                          'HUATAI SECURITIES; MUTHOOT FINANCE; CHINA MINSHENG BANKING; ADITYA BIRLA CAPITAL; XP; BAJAJ INVESTMENT; CHINA TAIPING INSURANCE; BANQUE SAUDI FRANSI SJSC; UNION BANK OF INDIA; '
                          'SUNDARAM FINANCE; GF SECURITIES; COMMERCIAL INTERNATIONAL BANK EGYPT CIB; PUNJAB NATIONAL BANK; INDUSTRIAL BANK; L T FINANCE; '
                          'EAST MONEY INFORMATION; SHANGHAI PUDONG DEVELOPMENT BANK; FAR EAST HORIZON; PING AN BANK; BANK OF NINGBO; BANK OF JIANGSU; CHONGQING RURAL COMMERCIAL BANK; MERITZ FINANCIAL; KOREA INVESTMENT; '
                          'DB INSURANCE; REMGRO; CHANG HWA COMMERCIAL BANK; DUBAI ISLAMIC BANK P J S C; BANCO SANTANDER CHILE; BANCO DE CREDITO E INVERSIONES; CHAILEASE; ARAB NATIONAL BANK SJSC; BANK ALBILAD SJSC; '
                          'SHANGHAI COMMERCIAL SAVINGS BANK; BB SEGURIDADE PARTICIPACOES; MIRAE ASSET SECURITIES; AKBANK TURK ANONIM SIRKETI; OUTSURANCE; BDO UNIBANK; MAX FINANCIAL SERVICES; AMMB BERHAD; '
                          'TAIWAN BUSINESS BANK; KOMERCNI BANKA A S; GRUPO FINANCIERO INBURSA B DE C V; COMMERCIAL BANK P S Q C; HONG LEONG BANK BERHAD; REINET INVESTMENTS S C A; INDUSTRIAL BANK OF KOREA; '
                          'SAMSUNG SECURITIES; BOUBYAN BANK K S C P; RHB BANK BERHAD; OLD MUTUAL; BUPA ARABIA FOR COOPERATIVE INSURANCE SJSC; BANK OF PHILIPPINE ISLANDS; QATAR INTERNATIONAL ISLAMIC BANK Q P S C; '
                          'ALRAYAN BANK Q P S C; PT BANK NEGARA INDONESIA PERSERO TBK; KIWOOM SECURITIES; NH INVESTMENT SECURITIES; BANCO DEL BAJIO INSTITUCION DE BANCA MULTIPLE; INDIAN BANK; WARBA BANK K S C P; '
                          'KAKAOBANK; BANK OF BARODA; BNK FINANCIAL; YAPI VE KREDI BANKASI ANONIM SIRKETI; MONETA MONEY BANK A S; TAICHUNG COMMERCIAL BANK; JB FINANCIAL',
    'Energy': 'COAL INDIA; OIL AND NATURAL GAS; YANKUANG ENERGY; BHARAT PETROLEUM; PRIO; INDIAN OIL; TURKIYE PETROL RAFINERILERI ANONIM SIRKETI; HINDUSTAN PETROLEUM; ADNOC GAS; '
              'COSCO SHIPPING ENERGY TRANSPORTATION; '
              'INNER MONGOLIA YITAI COAL; CHINA COAL ENERGY; SHAANXI COAL INDUSTRY; CHINA OILFIELD SERVICES; MOL MAGYAR OLAJ ES GAZIPARI NYILVANOSAN MUKODO RESZVENYTARSASAG; SK INNOVATION; S OIL; '
              'ULTRAPAR PARTICIPACOES; ADNOC DRILLING P J S C; MOTOR OIL HELLAS CORINTH REFINERIES; '
              'QATAR GAS TRANSPORT NAKILAT QPSC; EXXARO RESOURCES',
    'Communication Services': 'KUAISHOU TECHNOLOGY; INDUS TOWERS; CHINA TOWER; VODAFONE IDEA; KAKAO; BILIBILI; SK TELECOM; ETIHAD ETISALAT SJSC; PT TELKOM INDONESIA PERSERO TBK; TAIWAN MOBILE; INFO EDGE INDIA; '
                              'KINGSOFT; CHINA RUYI; VODACOM; FAR EASTONE TELECOMMUNICATIONS; INTERNATIONAL GAMES SYSTEM; KRAFTON; TELEFONICA BRASIL; '
                              'HELLENIC TELECOMMUNICATIONS ORGANIZATION; MOBILE TELECOMMUNICATIONS K S C P; HYBE; OOREDOO Q P S C; MAGYAR TELEKOM TAVKOZLESI NYILVANOSAN MUKODO RESZVENYTARSASAG; CELCOMDIGI BERHAD; TIM',
    'Technology': 'HUA HONG GRACE SEMICONDUCTOR; YANGTZE OPTICAL FIBRE AND CABLE JOINT STOCK; ZHONGJI INNOLIGHT; HONPRECISION; MPI; PERSISTENT SYSTEMS; GOLD CIRCUIT ELECTRONICS; ZHEN DING TECHNOLOGY; INNOLUX; '
                  'CAMBRICON TECHNOLOGIES; FOXCONN INDUSTRIAL INTERNET; KINGBOARD LAMINATES; SUNNY OPTICAL TECHNOLOGY; ADVANTECH; ALCHIP TECHNOLOGIES; WIPRO; HYGON INFORMATION TECHNOLOGY; '
                  'NOVATEK MICROELECTRONICS; SENSETIME; KING YUAN ELECTRONICS; EOPTOLINK TECHNOLOGY; NAURA TECHNOLOGY; AAC TECHNOLOGIES; GDS; GLOBALWAFERS; LUXSHARE PRECISION INDUSTRY; SAMSUNG SDS; LTM; '
                  'MPHASIS; HANMI SEMICONDUCTOR; ZTE; ADVANCED MICRO FABRICATION EQUIPMENT CHINA; ORACLE FINANCIAL SERVICES SOFTWARE; SHENGYI TECHNOLOGY; GIGABYTE TECHNOLOGY; PREMIER ENERGIES; '
                  'LONGI GREEN ENERGY TECHNOLOGY; JINKO SOLAR; '
                  'SUZHOU DONGSHAN PRECISION MANUFACTURING; KINGDEE INTERNATIONAL SOFTWARE; HORIZON ROBOTICS; BYD ELECTRONIC INTERNATIONAL; SUZHOU TFC OPTICAL COMMUNICATION; GIGADEVICE SEMICONDUCTOR; '
                  'SHENNAN CIRCUITS; GCL TECHNOLOGY; WUS PRINTED CIRCUIT KUNSHAN; MONTAGE TECHNOLOGY; BOE TECHNOLOGY; CHAOZHOU THREE CIRCLE; VICTORY GIANT TECHNOLOGY HUIZHOU; YUANJIE SEMICONDUCTOR TECHNOLOGY; '
                  'LENS TECHNOLOGY; PIOTECH; AVARY SHENZHEN; PHISON ELECTRONICS; TAIWAN UNION TECHNOLOGY; LANDMARK OPTOELECTRONICS; NAN YA PRINTED CIRCUIT BOARD; KINSUS INTERCONNECT TECHNOLOGY; '
                  'COMPEQ MANUFACTURING; POWERCHIP SEMICONDUCTOR MANUFACTURING; MACRONIX INTERNATIONAL; TRIPOD TECHNOLOGY; COFORGE; LG INNOTEK; POWERTECH TECHNOLOGY; PEGATRON; '
                  'VANGUARD INTERNATIONAL SEMICONDUCTOR; INVENTEC; COMPAL ELECTRONICS; AUO; WINWAY TECHNOLOGY; WPG; WIN SEMICONDUCTORS; EMEMORY TECHNOLOGY; WT MICROELECTRONICS; ISU PETASYS; LOTES; SILERGY; '
                  'ELM SJSC; ITEQ; E INK; INNODISK; '
                  'FOSITEK; JUSUNG ENGINEERING; ADATA TECHNOLOGY; TOTVS; WNC; MICRO STAR INTERNATIONAL; SYNNEX TECHNOLOGY INTERNATIONAL; CHIPBOND TECHNOLOGY; AP MEMORY TECHNOLOGY; SIGURD MICROELECTRONICS; '
                  'SINO AMERICAN SILICON PRODUCTS; CATCHER TECHNOLOGY; ARDENTEC; DAEDUCK ELECTRONICS; ACER INCORPORATED; MITAC; WONIK IPS; WALSIN TECHNOLOGY; ALL RING TECH; SIMMTECH',
    'Healthcare': 'WUXI APPTEC; APOLLO HOSPITALS ENTERPRISE; CSPC PHARMACEUTICAL; MAX HEALTHCARE INSTITUTE; TORRENT PHARMACEUTICALS; CIPLA; AKESO; DR REDDY S LABORATORIES; SINO BIOPHARMACEUTICAL; ALTEOGEN; '
                  'LUPIN; HANSOH PHARMACEUTICAL; AUROBINDO PHARMA; FORTIS HEALTHCARE; GENSCRIPT BIOTECH; 3SBIO; SICHUAN KELUN BIOTECH BIOPHARMACEUTICAL; WUXI XDC CAYMAN; '
                  'SINOPHARM; JIANGSU HENGRUI PHARMACEUTICALS; REMEGEN; SHENZHEN MINDRAY BIO MEDICAL ELECTRONICS; LAURUS LABS; RICHTER GEDEON VEGYESZETI GYAR NYILVANOSAN MUKODO RT; '
                  'DR SULAIMAN AL HABIB MEDICAL SERVICES; IHH HEALTHCARE BERHAD; YUHAN; '
                  'GLENMARK PHARMACEUTICALS; ASPEN PHARMACARE; IPCA LABORATORIES; BIOCON; MANKIND PHARMA; ZAI LAB; ZYDUS LIFESCIENCES; ALKEM LABORATORIES; HLB; PEPTRON',
    'Basic Materials': 'ULTRATECH CEMENT; ASIAN PAINTS; GRASIM INDUSTRIES; CHINA GOLD INTERNATIONAL RESOURCES; ZIJIN GOLD INTERNATIONAL; SAUDI BASIC INDUSTRIES SJSC; SOCIEDAD QUIMICA Y MINERA DE CHILE; '
                       'HARMONY GOLD MINING; PIDILITE INDUSTRIES; SOLAR INDUSTRIES INDIA; INDUSTRIAS PENOLES B DE C V; LG CHEM; ZHAOJIN MINING INDUSTRY; SHANDONG GOLD MINING; SABIC AGRI NUTRIENTS SJSC; '
                       'FORMOSA PLASTICS; SRF; FORMOSA CHEMICALS AND FIBRE; UPL; SASOL; GANFENG LITHIUM; '
                       'ANHUI CONCH CEMENT; WANHUA CHEMICAL; NINGXIA BAOFENG ENERGY; CHINA NATIONAL BUILDING MATERIAL; SUZANO; TCC; '
                       'AURA MINERALS; NAVIN FLUORINE INTERNATIONAL; PETRONAS CHEMICALS BERHAD; AMBUJA CEMENTS; COROMANDEL INTERNATIONAL; ASIA CEMENT',
    'Industrials': 'CONTEMPORARY AMPEREX TECHNOLOGY; INTERGLOBE AVIATION; ADANI PORTS AND SPECIAL ECONOMIC ZONE; HINDUSTAN AERONAUTICS; WEICHAI POWER; CUMMINS INDIA; ZTO EXPRESS CAYMAN; '
                   'INTERNATIONAL CONTAINER TERMINAL SERVICES; CITIC; HD HYUNDAI ELECTRIC; CG POWER AND INDUSTRIAL SOLUTIONS; GE VERNOVA T D INDIA; COSCO SHIPPING; BHARAT HEAVY ELECTRICALS; POLYCAB INDIA; '
                   'LS ELECTRIC; SUZLON ENERGY; ASHOK LEYLAND; HYOSUNG HEAVY INDUSTRIES; HD KOREA SHIPBUILDING OFFSHORE ENGINEERING; HD HYUNDAI HEAVY INDUSTRIES; SAMSUNG HEAVY INDUSTRIES; HITACHI ENERGY INDIA; '
                   'ASELSAN ELEKTRONIK SANAYI VE TICARET ANONIM SIRKETI; HANWHA OCEAN; EVERGREEN MARINE TAIWAN; ABB INDIA; GRUPO AEROPORTUARIO DEL PACIFICO B DE C V; SINOTRUK HONG KONG; CRRC; LG; SIEMENS; '
                   'HYUNDAI ROTEM; DOOSAN; KOREA AEROSPACE INDUSTRIES; HYUNDAI ENGINEERING CONSTRUCTION; LIG DEFENSE AEROSPACE; AIRTAC INTERNATIONAL; SIEMENS ENERGY INDIA; NORDEX; WAAREE ENERGIES; '
                   'SUNGROW POWER SUPPLY; DOOSAN FUEL CELL; CS WIND; GOLDWIND SCIENCE TECHNOLOGY; INOX WIND; CERES POWER; ADANI ENTERPRISES; '
                   'J T GLOBAL EXPRESS; ORIENT OVERSEAS INTERNATIONAL; CHINA MERCHANTS PORT; JD LOGISTICS; UBTECH ROBOTICS; CHINA CSSC; BEIJING SHANGHAI HIGH SPEED RAILWAY; BOC AVIATION; '
                   'ZHUZHOU CRRC TIMES ELECTRIC; CHINA RAILWAY; NARI TECHNOLOGY; BIZLINK; HYUNDAI GLOVIS; GAMUDA BERHAD; UNITED INTEGRATED SERVICES; SAMSUNG E A; PT ASTRA INTERNATIONAL TBK; '
                   'GRUPO AEROPORTUARIO DEL SURESTE B DE C V; BIDVEST; HANWHA SYSTEMS; KEI INDUSTRIES; FORTUNE ELECTRIC; ECOPRO; ECOPRO BM; POSCO FUTURE M; TATA MOTORS; '
                   'GEK TERNA SOCIETE ANONYME; RUMO; KOREAN AIR LINES; AIR ARABIA PJSC; GRUPO AEROPORTUARIO DEL CENTRO NORTE B DE C V; HMM; EVA AIRWAYS; TURK HAVA YOLLARI ANONIM ORTAKLIGI; '
                   'YANG MING MARINE TRANSPORT; PROMOTORA Y OPERADORA DE INFRAESTRUCTURA B DE C V; HIWIN TECHNOLOGIES; TECO ELECTRIC MACHINERY; DAEWOO ENGINEERING CONSTRUCTION; HAVELLS INDIA; GMR AIRPORTS; '
                   'DELHIVERY; WAN HAI LINES; DOOSAN BOBCAT; RAINBOW ROBOTICS; HD CONSTRUCTION EQUIPMENT; VOLTAS',
    'Consumer Cyclical': 'TITAN; GEELY AUTOMOBILE; EICHER MOTORS; TVS MOTOR; ANTA SPORTS PRODUCTS; TATA MOTORS PASSENGER VEHICLES; BAJAJ AUTO; POP MART INTERNATIONAL; TRENT; SAMVARDHANA MOTHERSON INTERNATIONAL; MIDEA; '
                         'HERO MOTOCORP; INDIAN HOTELS; NIO; HAIER SMART HOME; NEW ORIENTAL EDUCATION TECHNOLOGY; LI AUTO; XPENG; DIXON TECHNOLOGIES INDIA; FSN E COMMERCE VENTURES; FUYAO GLASS INDUSTRY; SWIGGY; BOSCH; '
                         'LI NING; MRF; SHENZHOU INTERNATIONAL; '
                         'CHOW TAI FOOK JEWELLERY; HAIDILAO INTERNATIONAL; BOSIDENG INTERNATIONAL; GREAT WALL MOTOR; ZHEJIANG LEAPMOTOR TECHNOLOGY; TONGCHENG TRAVEL; LAOPU GOLD; HOTAI MOTOR; PEPKOR; '
                         'SONA BLW PRECISION FORGINGS; COWAY; BHARAT FORGE; '
                         'HANKOOK TIRE TECHNOLOGY; JUMBO; MR PRICE; UNO MINDA; MINTH; KALYAN JEWELLERS INDIA; JARIR MARKETING SJSC; ALLWYN',
    'Consumer Defensive': 'NESTLE INDIA; NONGFU SPRING; ITC; AVENUE SUPERMARTS; BRITANNIA INDUSTRIES; TATA CONSUMER PRODUCTS; CHINA MENGNIU DAIRY; VARUN BEVERAGES; UNI PRESIDENT ENTERPRISES; UNITED SPIRITS; MARICO; '
                          'BID; SHOPRITE; JD HEALTH INTERNATIONAL; GODREJ CONSUMER PRODUCTS; BIM BIRLESIK MAGAZALAR ANONIM SIRKETI; CHINA RESOURCES BEER; TSINGTAO BREWERY; '
                          'TINGYI CAYMAN ISLANDS; WULIANGYE YIBIN; SMOORE INTERNATIONAL; MUYUAN FOODS; HENGAN INTERNATIONAL; WANT WANT CHINA; ALMARAI SJSC; ALIBABA HEALTH INFORMATION TECHNOLOGY; RAIA DROGASIL; '
                          'SAMYANG FOODS; JBS; SIGMA FOODS B DE C V; RADICO KHAITAN; AMOREPACIFIC; APR; '
                          'PRESIDENT CHAIN STORE; KIMBERLY CLARK DE MEXICO B DE C V; SD GUTHRIE BERHAD; IOI BERHAD; KUALA LUMPUR KEPONG BERHAD; TIGER BRANDS; CLICKS; COLGATE PALMOLIVE INDIA',
    'Utilities': 'ADANI POWER; TATA POWER; ACWA POWER SJSC; CHINA YANGTZE POWER; GAIL INDIA; CHINA RESOURCES POWER; ENN ENERGY; TENAGA NASIONAL BERHAD; CEZ A S; EQUATORIAL; PUBLIC POWER; CGN POWER; '
                 'KUNLUN ENERGY; HUANENG POWER INTERNATIONAL; ENLIGHT RENEWABLE ENERGY; HUADIAN NEW ENERGY; HUANENG LANCANG RIVER HYDROPOWER; SOLARIA ENERGIA Y MEDIO AMBIENTE; CHINA LONGYUAN POWER; '
                 'CHINA THREE GORGES RENEWABLES; EDP RENEWABLES SOCIEDAD ANONIMA; SICHUAN CHUANTOU ENERGY; DORAL RENEWABLE ENERGY RESOURCES; ENGIE BRASIL ENERGIA; NHPC; CPFL ENERGIA; RENEW ENERGY GLOBAL; '
                 'GUANGDONG INVESTMENT; CHINA RESOURCES GAS; CHINA GAS; CHINA NATIONAL NUCLEAR POWER; KOREA ELECTRIC POWER; COMPANHIA PARANAENSE DE ENERGIA COPEL; ENEVA; '
                 'DUBAI ELECTRICITY AND WATER AUTHORITY PJSC; YTL POWER INTERNATIONAL BERHAD; '
                 'COMPANHIA ENERGETICA DE MINAS GERAIS CEMIG; SAUDI ENERGY SJSC; PETRONAS GAS BERHAD; COMPANHIA DE SANEAMENTO DE MINAS GERAIS COPASA MG; JSW ENERGY',
    'Real Estate': 'KE',
}.items():
    SEC_WORLD[_sector] = '; '.join(filter(None, (SEC_WORLD.get(_sector), _names)))

NAMES_PL = {'ZABKA': 'Żabka', 'PKOBP': 'PKO BP', 'PKNORLEN': 'Orlen', 'PEKAO': 'Bank Pekao', 'ERSTEPL': 'Erste Bank Polska', 'BENEFIT': 'Benefit Systems', 'CDPROJEKT': 'CD Projekt', 'DINOPL': 'Dino Polska', 'KETY': 'Grupa Kęty', 'MBANK': 'mBank',
            'ALIOR': 'Alior Bank', 'TAURONPE': 'Tauron', 'KRUK': 'Kruk', 'INGBSK': 'ING Bank Śląski', 'ASSECOPOL': 'Asseco Poland', 'MILLENNIUM': 'Bank Millennium', 'ORANGEPL': 'Orange Polska', 'INTERCARS': 'Inter Cars',
            'BNPPPL': 'BNP Paribas Bank Polska', 'HANDLOWY': 'Bank Handlowy', 'CYFRPLSAT': 'Cyfrowy Polsat', 'CYBERFLKS': 'cyber_Folks', 'DOMDEV': 'Dom Development', 'ASSECOSEE': 'Asseco SEE', 'ASSECOBS': 'Asseco Business Solutions',
            'ECHO': 'Echo Investment', 'MENNICA': 'Mennica Polska', 'KOGENERA': 'Kogeneracja', 'ENEA': 'Enea', 'ATAL': 'Atal'}

# ── fundusze ─────────────────────────────────────────────────────────────────
# Klucz: pierwsze notowanie z wiersza listy w utils/etf.js. Wartość: skąd dane, a po nich poprawki.
S = lambda k: {k: 100}
FUNDS = {
    'VWCE.DE': lambda: vanguard('ftse-all-world-ucits-etf-usd-accumulating'),
    'VGWL.DE': lambda: vanguard('ftse-all-world-ucits-etf-usd-distributing'),
    'VGVF.DE': lambda: vanguard('ftse-developed-world-ucits-etf-usd-accumulating'),
    'VGWD.DE': lambda: vanguard('ftse-all-world-high-dividend-yield-ucits-etf-usd-distributing'),
    'VUAA.DE': lambda: vanguard('s-and-p-500-ucits-etf-usd-accumulating'),
    'VUSA.DE': lambda: vanguard('s-and-p-500-ucits-etf-usd-distributing'),
    'VFEM.L': lambda: vanguard('ftse-emerging-markets-ucits-etf-usd-distributing'),
    'VGEU.DE': lambda: vanguard('ftse-developed-europe-ucits-etf-eur-distributing'),
    'VAGF.DE': lambda: vanguard('global-aggregate-bond-ucits-etf-gbp-hedged-accumulating') | {'isin': 'IE00BG47KH54', 'ter': 0.08, 'acc': True, 'start': '2019-06-18', 'count': None, 'idx': 'Bloomberg Global Aggregate Float Adjusted and Scaled'},
    'SPYI.DE': lambda: spdr('spyi-gy') | spdr_page('state-street-spdr-msci-acwi-imi-ucits-etf-acc-spyi-gy'),
    'SPYY.DE': lambda: spdr('spyy-gy') | spdr_page('state-street-spdr-msci-acwi-ucits-etf-acc-spyy-gy'),
    'SPY5.DE': lambda: spdr('spy5-gy') | spdr_page('state-street-spdr-sp-500-ucits-etf-dist-spy5-gy'),
    'SPYL.DE': lambda: spdr('spyl-gy') | spdr_page('state-street-spdr-sp-500-ucits-etf-acc-spyl-gy'),
    'EXSA.DE': lambda: {k: v for k, v in ishares(349428).items() if k in COMPOSITION + ('asOf', 'src', 'rep')} | {'isin': 'DE0002635307', 'ter': 0.2, 'acc': False, 'idx': 'STOXX Europe 600'},
    # Opłat nie ma w pliku DWS — wpisane z kart funduszy na etf.dws.com (12.2026).
    'XDWD.DE': lambda: xtrackers('IE00BJ0KDQ92') | {'ter': 0.12, 'acc': True, 'idx': 'MSCI World', 'rep': 'physical'},
    'EXUS.L': lambda: xtrackers('IE0006WW1TQ4') | {'ter': 0.15, 'acc': True, 'idx': 'MSCI World ex USA', 'rep': 'physical'},
    'XMME.DE': lambda: xtrackers('IE00BTJRMP35') | {'ter': 0.18, 'acc': True, 'idx': 'MSCI Emerging Markets', 'rep': 'physical'},
    'XNAS.DE': lambda: xtrackers('IE00BMFKG444') | {'ter': 0.2, 'acc': True, 'idx': 'Nasdaq-100', 'rep': 'physical'},
    'XAIX.DE': lambda: xtrackers('IE00BGV5VN51') | {'ter': 0.35, 'acc': True, 'idx': 'Nasdaq Global Artificial Intelligence and Big Data', 'rep': 'physical'},
    # Fundusz ze swapem: w pliku jest zabezpieczenie, a nie to, od czego zależy wynik.
    'XEON.DE': lambda: {'isin': 'LU0290358497', 'ter': 0.1, 'acc': True, 'idx': 'Solactive €STR +8.5 Daily', 'rep': 'synthetic', 'assets': {'cash': 100}, 'asOf': datetime.date.today().isoformat(), 'src': 'Xtrackers (DWS)'},
    'WEBN.DE': lambda: amundi('IE0003XJA0J9') | {'idx': 'Solactive GBS Global Markets Large & Mid Cap'},
    'EQQQ.DE': lambda: invesco('IE0032077012') | {'acc': False, 'idx': 'Nasdaq-100'},
    'EQQB.DE': lambda: invesco('IE00BFZXGZ54') | {'acc': True, 'idx': 'Nasdaq-100'},
    '8PSG.DE': lambda: invesco('IE00B579F325') | {'ter': 0.12, 'assets': {'commodity': 100}, 'idx': 'LBMA Gold Price'},
    'TDIV.AS': lambda: vaneck('dividend-etf') | {'acc': False, 'idx': 'Morningstar Developed Markets Large Cap Dividend Leaders'},
    'VVSM.DE': lambda: vaneck('semiconductor-etf') | {'acc': True, 'idx': 'MarketVector US Listed Semiconductor 10% Capped'},
    'DFEN.DE': lambda: vaneck('defense-etf') | {'acc': True, 'idx': 'MarketVector Global Defense Industry'},
    'NUKL.DE': lambda: vaneck('nuclear-etf') | {'acc': True, 'idx': 'MarketVector Global Uranium and Nuclear Energy Infrastructure'},
    'G2X.DE': lambda: vaneck('gold-miners-etf') | {'acc': True, 'idx': 'NYSE Arca Gold Miners'},
    **{k: (lambda i=i: ishares(i)) for k, i in {
        'EUNL.DE': 251882, 'IUSQ.DE': 251850, 'IUSN.DE': 296576, 'IS3R.DE': 270051, 'IS3Q.DE': 270054, 'IS3S.DE': 270048, 'SXR8.DE': 253743, 'IUSA.DE': 251900, 'SXRV.DE': 253741, 'NQSE.DE': 304353,
        'IS3N.DE': 264659, 'EXS1.DE': 251464, 'IMAE.AS': 251861, 'IMEU.L': 251860, 'SPOL.L': 251875, 'QDVE.DE': 280510, 'QDVG.DE': 280507, 'QDVH.DE': 280523, 'QDVF.DE': 280503,
        'QDVK.DE': 280526, '2B7D.DE': 287102, '2B7C.DE': 287109, '2B7A.DE': 287115, '2B7B.DE': 287104, 'IU5C.DE': 304659, '2B76.DE': 284219, 'L0CK.DE': 297843, 'IQQH.DE': 251911,
        'EUNA.DE': 291770, 'AGGG.L': 291773, 'AGGU.L': 291772, 'IS04.DE': 272124, 'DTLA.L': 297191}.items()},
    'IB01.L': lambda: ishares(307243) | {'assets': {'bond': 100}, 'countries': S('US')},
    'PPFB.DE': lambda: ishares(258441) | {'assets': {'commodity': 100}, 'idx': 'LBMA Gold Price'},
    'ISLN.L': lambda: ishares(258443) | {'assets': {'commodity': 100}, 'idx': 'LBMA Silver Price'},
    'ETFBW20TR.WA': lambda: gpw('PL9999999987') | beta_page()['ETFBW20TR'] | {'idx': 'WIG20TR', 'acc': True},
    'ETFBM40TR.WA': lambda: gpw('PL9999999912') | beta_page()['ETFBM40TR'] | {'idx': 'mWIG40TR', 'acc': True},
    'ETFBS80TR.WA': lambda: gpw('PL9999999979') | beta_page()['ETFBS80TR'] | {'idx': 'sWIG80TR', 'acc': True},
    'ETFBW20LV.WA': lambda: gpw('PL9999999987') | beta_page()['ETFBW20LV'] | {'idx': 'WIG20lev', 'lev': 2},
    'ETFBW20ST.WA': lambda: beta_page()['ETFBW20ST'] | {'idx': 'WIG20short', 'lev': -1},
    'ETFBTBSP.WA': lambda: beta_page()['ETFBTBSP'] | {'idx': 'TBSP', 'assets': {'bond': 100}, 'countries': S('PL')},
    'ETFBCASH.WA': lambda: beta_page()['ETFBCASH'] | {'assets': {'bond': 100}, 'countries': S('PL')},
    'ETFBSPXPL.WA': lambda: beta_page()['ETFBSPXPL'] | {'idx': 'S&P 500 PLN-Hedged'},
    'ETFBNDXPL.WA': lambda: beta_page()['ETFBNDXPL'] | {'idx': 'Nasdaq-100 PLN-Hedged'},
    'ETFBDIVPL.WA': lambda: gpw('PL9999996439') | beta_page()['ETFBDIVPL'] | {'idx': 'WIGdivplus', 'acc': False},
    **{t: (lambda f=f, i=i, d=d: {'ter': f, 'idx': i, 'acc': False, 'rep': 'physical', 'start': d, 'src': 'State Street SPDR'}) for t, f, i, d in (
        ('SPY', 0.0945, 'S&P 500', '1993-01-22'), ('DIA', 0.16, 'Dow Jones Industrial Average', '1998-01-14'), ('XLK', 0.08, 'Technology Select Sector', '1998-12-16'), ('XLF', 0.08, 'Financial Select Sector', '1998-12-16'),
        ('XLV', 0.08, 'Health Care Select Sector', '1998-12-16'), ('XLE', 0.08, 'Energy Select Sector', '1998-12-16'))},
    'GLD': lambda: {'ter': 0.4, 'idx': 'LBMA Gold Price', 'rep': 'physical', 'assets': {'commodity': 100}, 'start': '2004-11-18', 'src': 'State Street SPDR'},
    **{t: (lambda t=t: vanguard_us(t)) for t in ('VTI', 'VOO', 'VYM', 'VT', 'VEA', 'VWO', 'VGT')},
    **{t: (lambda f=f: {'ter': f, 'idx': 'Nasdaq-100', 'acc': False, 'rep': 'physical', 'src': 'Invesco'}) for t, f in (('QQQ', 0.18), ('QQQM', 0.15))},
    **{t: (lambda t=t: ishares_us(t) | {'acc': False, 'rep': 'physical'}) for t in ('IVV', 'IWM', 'EEM', 'IEMG', 'EPOL', 'SOXX', 'TLT')},
    **{t: (lambda t=t, k=k: ishares_us(t) | {'rep': 'physical', 'assets': {k: 100}}) for t, k in (('IAU', 'commodity'), ('SLV', 'commodity'), ('IBIT', 'crypto'))},
    # Wystawca nie wpuszcza automatów albo nie publikuje pliku — opłaty wpisane ręcznie z prospektu.
    'PHAU.L': lambda: {'isin': 'JE00B1VS3770', 'ter': 0.39, 'idx': 'LBMA Gold Price', 'rep': 'physical', 'assets': {'commodity': 100}, 'src': 'WisdomTree'},
    'SCHD': lambda: {'ter': 0.06, 'idx': 'Dow Jones U.S. Dividend 100', 'acc': False, 'rep': 'physical'},
    'JEPI': lambda: {'ter': 0.35, 'acc': False},
    'SMH': lambda: {'ter': 0.35, 'idx': 'MVIS US Listed Semiconductor 25', 'acc': False, 'rep': 'physical'},
    '4GLD.DE': lambda: {'isin': 'DE000A0S9GB0', 'rep': 'physical', 'assets': {'commodity': 100}, 'src': 'Xetra-Gold'},
}

# Skład z raportu SEC: własnego albo funduszu z USA na ten sam indeks. Reszta ma skład od wystawcy, bo odpowiednika
# w SEC nie ma (Vanguard FTSE, Beta ETF); iShares bez odpowiednika składu nie mają.
SEC_SAME = {
    **{k: ('IVV',) for k in ('SXR8.DE', 'VUAA.DE', 'VUSA.DE', 'SPY5.DE', 'SPYL.DE', 'IUSA.DE', 'IVV', 'SPY', 'VOO', 'ETFBSPXPL.WA')},
    **{k: ('QQQ',) for k in ('SXRV.DE', 'NQSE.DE', 'EQQQ.DE', 'EQQB.DE', 'XNAS.DE', 'QQQ', 'QQQM', 'ETFBNDXPL.WA')},
    'EUNL.DE': ('URTH',), 'XDWD.DE': ('URTH',), 'EXUS.L': ('URTH', '-US'), 'IMAE.AS': ('URTH', 'EUROPE'), 'IMEU.L': ('URTH', 'EUROPE'), 'IUSQ.DE': ('ACWI',), 'SPYY.DE': ('ACWI',), 'SPYI.DE': ('SPGM',),
    'IS3N.DE': ('IEMG',), 'EXS1.DE': ('DAX',), 'IQQH.DE': ('ICLN',),
    'QDVG.DE': ('IVV', None, 'Healthcare'), 'QDVH.DE': ('IVV', None, 'Financial Services'), '2B7D.DE': ('IVV', None, 'Consumer Defensive'), '2B7C.DE': ('IVV', None, 'Industrials'), '2B7A.DE': ('IVV', None, 'Utilities'), '2B7B.DE': ('IVV', None, 'Basic Materials'),
    'IS04.DE': ('TLT', 'BONDS'), 'DTLA.L': ('TLT', 'BONDS'), 'TLT': ('TLT', 'BONDS'), 'IB01.L': ('SHV', 'BONDS'),
    **{k: (k,) for k in ('VTI', 'VYM', 'VT', 'VGT', 'DIA', 'XLK', 'XLF', 'XLV', 'XLE', 'IWM', 'EPOL', 'SOXX', 'SCHD', 'JEPI', 'SMH', 'EEM', 'IEMG')},
}
# Fundusz na ten sam indeks: skład (nie opłata) z innego wiersza, gdy własny wystawca go nie podaje.
LIKE = {'VGWL.DE': 'VWCE.DE'}
COMPOSITION = ('sectors', 'countries', 'assets', 'maturity', 'top', 'count')
# Fundusze jednej branży i jednego kraju: wystawca nie rozpisuje podziału, bo nie ma czego dzielić.
ONE_SECTOR = {'QDVE.DE': 'Technology', 'QDVG.DE': 'Healthcare', 'QDVH.DE': 'Financial Services', 'QDVF.DE': 'Energy', 'QDVK.DE': 'Consumer Cyclical', '2B7D.DE': 'Consumer Defensive', '2B7C.DE': 'Industrials',
              '2B7A.DE': 'Utilities', '2B7B.DE': 'Basic Materials', 'IU5C.DE': 'Communication Services', 'SOXX': 'Technology', 'SMH': 'Technology', 'VGT': 'Technology', 'XLK': 'Technology', 'XLF': 'Financial Services', 'XLV': 'Healthcare', 'XLE': 'Energy'}
ONE_COUNTRY = {**{k: 'US' for k in (*(k for k, v in SEC_SAME.items() if v == ('IVV',)), 'VTI', 'VYM', 'IWM', 'DIA', 'SCHD', 'JEPI', 'IS04.DE', 'DTLA.L', 'TLT', *(k for k in ONE_SECTOR if k not in ('SOXX', 'SMH')))},
               'EXS1.DE': 'DE', 'SPOL.L': 'PL', 'EPOL': 'PL'}


def tidy(d):
    """Zaokrąglenia, skróty i kontrola: zwraca gotowy wpis albo rzuca ValueError z powodem."""
    d = {k: v for k, v in d.items() if v not in (None, '', [], {})}
    if d.get('assets'):
        known = {k: v for k, v in d['assets'].items() if k != 'cash' and v > 0}
        # Obligacje: część papierów ma u wystawcy własne klasy („Agency”, „MBS”) — to nadal obligacje.
        if d['assets'].get('bond', 0) > 50:
            cash = max(0, min(100, d['assets'].get('cash', 0)))
            d['assets'] = {'bond': 100 - cash, 'cash': cash}
            d.pop('sectors', None)
        total = sum(known.values()) + max(0, d['assets'].get('cash', 0))
        d['assets'] = {k: round(v * (100 / total if total > 100.5 else 1), 1) for k, v in d['assets'].items() if v >= 0.05}
    for k, lo in (('sectors', 90), ('countries', 60)):
        if d.get(k):
            total = sum(d[k].values())
            if not lo <= total <= 102:
                raise ValueError(f'{k}: suma {total:.1f}%')
            rest = 100 - sum(v for n, v in d[k].items() if n != 'Other')
            top_n = dict(sorted(((n, v) for n, v in d[k].items() if n != 'Other'), key=lambda x: -x[1])[:12])
            left = 100 - sum(top_n.values())
            d[k] = {n: round(v, 1) for n, v in top_n.items() if v >= 0.05} | ({'Other': round(left, 1)} if left >= 0.5 and (k == 'countries' or rest >= 0.5) else {})
    for k in ('maturity', 'rating'):
        if d.get(k):
            d[k] = {n: round(v, 1) for n, v in d[k].items() if v and v >= 0.5 and not CASH.search(n)}
            if not d[k] or not d.get('assets', {}).get('bond'):
                d.pop(k)
    if d.get('idx'):
        # „S&P 500 Capped 35/20 Energy Index NTR (USD)” → „S&P 500 Capped 35/20 Energy”
        cut = r'\s*(\((All Country|Net|Gross|TR|USD|EUR|Total Return|Performance)[^)]*\)|\b(Net USD|in USD|in Net USD|Net Index|NTR|NET|Net Total Return|Net|USD|Index|index)\b(?=\s*(\(|$)))\s*'
        idx = html.unescape(d['idx'])
        while re.search(cut, idx):
            idx = re.sub(cut, ' ', idx).strip()
        d['idx'] = idx
    if d.get('assets', {}).get('bond') or d.get('assets', {}).get('commodity'):
        d.pop('top', None), d.pop('count', None) if d['assets'].get('commodity') else None
    if d.get('assets', {}).get('bond'):
        d.pop('top', None)      # kilkanaście serii obligacji tego samego rządu nic nie mówi
    if 'ter' in d and not 0 <= d['ter'] <= 3:
        raise ValueError(f"opłata {d['ter']}")
    if d.get('asOf') and not '2025' <= d['asOf'][:4] <= str(datetime.date.today().year):
        raise ValueError(f"data {d['asOf']}")
    return d


def main(only):
    old = json.loads(OUT.read_text()) if OUT.exists() else {}
    keys = only or list(FUNDS)

    def run(k):
        try:
            d = FUNDS[k]()
            if k in SEC_SAME:
                c = sec(*SEC_SAME[k])
                d |= {f: c[f] for f in COMPOSITION if c.get(f) and not (f == 'count' and d.get(f))} | {'asOf': c['asOf'], 'src': f"{d['src']}, SEC" if d.get('src') else 'SEC'}
            return k, d, None
        except Exception as e:
            return k, None, f'{type(e).__name__}: {e}'
    with ThreadPoolExecutor(6) as ex:
        got = list(ex.map(run, keys))
    raw, errors = {k: d for k, d, _ in got if d}, {k: e for k, _, e in got if e}
    out = dict(old)
    for k, d in raw.items():
        src = raw.get(LIKE.get(k)) or {}
        d = d | {f: src[f] for f in COMPOSITION if src.get(f) and not d.get(f)}
        for one, f in ((ONE_SECTOR, 'sectors'), (ONE_COUNTRY, 'countries')):
            if k in one:
                d[f] = S(one[k])
        try:
            out[k] = tidy(d)
        except ValueError as e:
            errors[k] = str(e)
    out = {k: out[k] for k in FUNDS if k in out}
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text('{\n' + ',\n'.join(f'{json.dumps(k)}: {json.dumps(v, ensure_ascii=False, separators=(",", ":"))}' for k, v in out.items()) + '\n}\n')
    print(f'{len(out)} funduszy, błędów {len(errors)}')
    for k, e in errors.items():
        print('  ', k, e)
    return 1 if len(errors) > len(keys) / 4 else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
