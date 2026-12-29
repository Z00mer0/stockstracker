"""Buduje etf_data.json: karta każdego ETF-u z giełd europejskich i z GPW.

    pip install openpyxl
    python tools/build_etf_data.py          # ok. 20 min (limit zapytań OpenFIGI)

Tylko źródła, których regulamin nie zabrania użycia danych (SIX, Borsa Italiana, Euronext,
justETF i atlasETF zabraniają albo tego nie potwierdzają, więc brakuje opłat większości funduszy):
  * Deutsche Börse, miesięczny arkusz ETF/ETP: nazwa, ISIN, Acc/Dist, replikacja, wielkość;
  * BETA ETF: polskie fundusze z GPW, z kosztem i replikacją;
  * ESMA FIRDS: kod CFI, w nim sposób podziału dochodu (I — wypłaca, G — reinwestuje);
  * OpenFIGI: symbole funduszu na giełdach.
Warto odświeżać co kwartał: opłaty i wielkość funduszy się zmieniają.
"""
import html
import io
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / 'etf_data.json'
UA = 'etf-data-builder/1.0'
DB = 'https://www.cashmarket.deutsche-boerse.com'
# Kod giełdy w OpenFIGI → końcówka symbolu Yahoo.
SUFFIX = {'GR': 'DE', 'GF': 'F', 'LN': 'L', 'NA': 'AS', 'FP': 'PA', 'IM': 'MI', 'SW': 'SW', 'SE': 'SW', 'PW': 'WA',
          'AV': 'VI', 'SM': 'MC', 'BB': 'BR'}
# Fundusz pod polskim symbolem z GPW, którego OpenFIGI nie zna.
GPW_ALIAS = {'LYPS.WA': 'ETFSP500.WA'}
REPLICATION = {'full replication': 'full', 'optimised': 'sample', 'sample': 'sample', 'swap-based': 'swap', 'swap based': 'swap',
               'physical': 'physical', 'synthetic': 'swap', 'fizyczna': 'physical', 'syntetyczna': 'swap'}
_ACC = re.compile(r'\bacc(um\w*)?\b|\bthesaur|\b\d?C\b|capitali', re.I)
_DIST = re.compile(r'\bdis(t\w*)?\b|\binc(ome)?\)?$|\b\d?D\b', re.I)


def policy(names, *official):
    """'A' (reinwestuje) / 'D' (wypłaca) / None. Głosują nazwa funduszu i rejestry;
    remis zostaje bez odpowiedzi — błędna etykieta jest gorsza niż żadna."""
    text = ' | '.join(n for n in names if n)
    a, d = bool(_ACC.search(text)), bool(_DIST.search(text))
    votes = [v for v in ('A' if a and not d else 'D' if d and not a else None, *official) if v]
    acc, dist = votes.count('A'), votes.count('D')
    return 'A' if acc > dist else 'D' if dist > acc else None


def get(url, data=None, headers=None, tries=5):
    for n in range(tries):
        try:
            req = urllib.request.Request(url, data=data, headers={'User-Agent': UA, **(headers or {})})
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except Exception as e:
            if n == tries - 1:
                raise
            print(f'  ponawiam ({e})', file=sys.stderr)
            time.sleep(15)


def deutsche_boerse():
    import openpyxl
    page = get(f'{DB}/cash-en/Data-Tech/statistics/etf-etp-statistics').decode()
    link = max(re.findall(r'/resource/blob/[^"]*?/(\d{8})-ETF-ETP-Statistic\.xlsx', page))
    path = next(m for m in re.findall(r'/resource/blob/[^"]*\.xlsx', page) if link in m)
    book = openpyxl.load_workbook(io.BytesIO(get(DB + path)), read_only=True, data_only=True)
    num = lambda v: round(v) if isinstance(v, (int, float)) and v > 0 else None
    out = {}
    for r in book['Exchange Traded Funds'].iter_rows(values_only=True):
        if len(r) > 12 and isinstance(r[1], int) and r[3]:
            out.setdefault(r[3], {'name': r[2], 'family': r[5], 'active': r[6] == 'Active', 'rep': REPLICATION.get(str(r[7]).lower()),
                                  'pol': {'Accumulating': 'A', 'Distributing': 'D'}.get(r[8]), 'aum': num(r[12])})
    for r in book['Exchange Traded Commodities'].iter_rows(values_only=True):
        if len(r) > 9 and isinstance(r[1], int) and r[3]:
            out.setdefault(r[3], {'name': r[2], 'family': r[5], 'aum': num(r[9]), 'etc': True})
    return out, f'{link[:4]}-{link[4:6]}-{link[6:]}'


def beta():
    text = re.sub(r'<script.*?</script>|<style.*?</style>', '', get('https://betaetf.pl/nasze-fundusze').decode(), flags=re.S)
    text = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', text)))
    rows = re.findall(r'• (BETA ETF .+?) ISIN (PL\w{10}) Ticker GPW (\w+) .*?Aktywa ([\d.]+) mln zł Replikacja (\w+) TER .*?kosztów ([\d.]+)', text)
    return {isin: {'n': name, 'f': 'BETA ETF', 'c': 'PL', 't': float(ter), 'r': REPLICATION.get(rep.lower()), 'a': round(float(aum)), 'ac': 'PLN',
                   '_ticker': f'{ticker}.WA'} for name, isin, ticker, aum, rep, ter in rows}


def cfi(isins):
    out = {}
    for k in range(0, len(isins), 60):
        q = urllib.parse.urlencode({'q': f'isin:({" OR ".join(isins[k:k + 60])})', 'wt': 'json', 'rows': 80, 'group': 'true',
                                    'group.field': 'isin', 'group.limit': 1, 'fl': 'isin,gnr_cfi_code,gnr_full_name'})
        for g in json.loads(get(f'https://registers.esma.europa.eu/solr/esma_registers_firds/select?{q}'))['grouped']['isin']['groups']:
            d = g['doclist']['docs'][0]
            out[d['isin']] = (d.get('gnr_cfi_code') or '', d.get('gnr_full_name') or '')
        time.sleep(1)
    return out


def tickers(isins):
    out = {}
    for k in range(0, len(isins), 10):
        part = isins[k:k + 10]
        body = json.dumps([{'idType': 'ID_ISIN', 'idValue': i} for i in part]).encode()
        for isin, found in zip(part, json.loads(get('https://api.openfigi.com/v3/mapping', body, {'Content-Type': 'application/json'}))):
            out[isin] = sorted({(d['ticker'], d['exchCode']) for d in found.get('data', []) if d['exchCode'] in SUFFIX})
        time.sleep(2.6)                      # bez klucza: 25 zapytań na minutę
    return out


def build(xetra, polish, codes, symbols, as_of):
    funds, by_symbol = {}, {}
    for isin in sorted({*xetra, *polish}):
        x, code = xetra.get(isin, {}), codes.get(isin, ('', ''))
        f = polish.get(isin) or {
            'n': x.get('name'), 'f': x.get('family'),
            'c': isin[:2] if isin[:2] != 'XS' else None,
            'r': x.get('rep'),
            'a': x.get('aum'), 'ac': 'EUR' if x.get('aum') else None,
            'm': 1 if x.get('active') else None,
            'e': 1 if x.get('etc') else None,
        }
        official = {'I': 'D', 'G': 'A'}.get(code[0][3:4]) if code[0].startswith('CE') else None
        if not f.get('e'):
            f['p'] = policy((f['n'], code[1]), x.get('pol'), official)
        if '_ticker' in f:
            by_symbol[f.pop('_ticker')] = isin
        for ticker, exch in symbols.get(isin, []):
            by_symbol.setdefault(f'{ticker}.{SUFFIX[exch]}'.replace('/', '-'), isin)
        for symbol, alias in GPW_ALIAS.items():
            if by_symbol.get(symbol) == isin:
                by_symbol[alias] = isin
        funds[isin] = {k: v for k, v in f.items() if v not in (None, '')}
    return {'asOf': as_of, 'funds': funds, 'symbols': dict(sorted(by_symbol.items()))}


def main():
    xetra, as_of = deutsche_boerse()
    polish = beta()
    isins = sorted({*xetra, *polish})
    print(f'Xetra {len(xetra)}, BETA {len(polish)} → {len(isins)} funduszy ({as_of})')
    if len(xetra) < 2500 or len(polish) < 10:
        sys.exit('Za mało funduszy — źródło zmieniło układ. Plik zostaje bez zmian.')
    old = json.loads(OUT.read_text(encoding='utf-8'))['funds'] if OUT.exists() else {}
    data = build(xetra, polish, cfi(isins), tickers(isins), as_of)
    for isin, f in data['funds'].items():      # opłaty dokłada tools/etf_kid_ter.py
        if 't' not in f and 'td' in old.get(isin, {}):
            f.update(t=old[isin]['t'], td=old[isin]['td'])
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'{OUT.name}: {len(data["funds"])} funduszy, {len(data["symbols"])} symboli, {OUT.stat().st_size // 1024} kB')


if __name__ == '__main__':
    main()
