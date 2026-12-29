"""Skład funduszy (największe pozycje, sektory, kraje, terminy obligacji) → etf_composition.json: z miesięcznych kart
wystawców, a dla funduszy na popularne indeksy z raportów SEC amerykańskich funduszy na ten sam indeks (SAME).

    python tools/etf_kid_ter.py          # pobiera karty do .kid-cache; żeby odświeżyć, skasuj najpierw ten katalog
    python tools/etf_composition.py      # ok. 1 min

Wystawca: WisdomTree. Karta z zakazem powielania jest pomijana. Tabela, której suma się nie zgadza albo z niejednoznaczną
etykietą, jest pomijana: brak danych jest lepszy niż błędne.
"""
import collections
import datetime
import html
import json
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

from etf_facts import COUNTRY, SECTORS, bare, group, sec, sec_report, sec_tickers, tidy, top
from etf_kid_ter import CACHE, MAX_AGE, ROOT, parse

OUT = ROOT / 'etf_composition.json'
FACTS = ROOT / 'frontend-react' / 'src' / 'data' / 'etfFacts.json'
# Karty z takim zapisem pomijamy. State Street i HSBC mają go w (prawie) każdej karcie, więc ich składów nie bierzemy wcale.
BANNED = re.compile(r'not be (reproduced|copied|redistribut)|not redistribute|internal use|disclosed to third|further distribution of', re.I)
WISDOM = {'Holdings': 'top', 'Sector': 'sectors', 'Countries': 'countries'}


SECTORS = {**SECTORS, 'reit': 'Real Estate', 'reoc': 'Real Estate', 'real estate investment trusts': 'Real Estate', 'real estate investment & services': 'Real Estate'}
COUNTRY = {**COUNTRY, 'mainland china': 'CN', 'hong kong (sar)': 'HK', 'macao (sar)': 'MO', 'united arab…': 'AE', 'jersey channel islands': 'JE', 'bahrain': 'BH', 'oman': 'OM', 'nigeria': 'NG'}


# Indeks → (nazwa w karcie, fundusz z USA na ten indeks, część indeksu dla etf_facts.sec).
SAME = {
    's&p 500': ('S&P 500', 'IVV'), 's&p 500 equal weight': ('S&P 500 Equal Weight', 'RSP'), 's&p 500 low volatility': ('S&P 500 Low Volatility', 'SPLV'),
    's&p 500 high dividend low volatility': ('S&P 500 Low Volatility High Dividend', 'SPHD'), 's&p us dividend aristocrats': ('S&P High Yield Dividend Aristocrats', 'SDY'), 's&p 400 us mid cap': ('S&P MidCap 400', 'IJH'),
    'nasdaq 100': ('Nasdaq-100', 'QQQ'), 'dow jones industrial average': ('Dow Jones Industrial Average', 'DIA'), 'russell 2000': ('Russell 2000', 'IWM'), 'russell 1000 us growth': ('Russell 1000 Growth', 'IWF'), 'russell 1000 us value': ('Russell 1000 Value', 'IWD'),
    'msci world': ('MSCI World', 'URTH'), 'msci world ex usa': ('MSCI World ex USA', 'URTH', '-US'), 'msci acwi': ('MSCI ACWI', 'ACWI'), 'msci acwi imi': ('MSCI ACWI IMI', 'SPGM'), 'msci usa': ('MSCI USA', 'PBUS'), 'msci canada': ('MSCI Canada', 'URTH', 'CA'),
    'msci europe': ('MSCI Europe', 'URTH', 'EUROPE'), 'msci emu': ('MSCI EMU', 'EZU'), 'euro stoxx 50': ('EURO STOXX 50', 'FEZ'), 'dax': ('DAX', 'DAX'), 'msci united kingdom': ('MSCI United Kingdom', 'EWU'),
    'msci japan': ('MSCI Japan', 'EWJ'), 'msci australia': ('MSCI Australia', 'EWA'), 'msci pacific ex japan': ('MSCI Pacific ex Japan', 'EPP'), 'msci ac asia ex japan': ('MSCI AC Asia ex Japan', 'AAXJ'),
    'msci em': ('MSCI Emerging Markets', 'EEM'), 'msci em imi': ('MSCI Emerging Markets IMI', 'IEMG'), 'msci em ex china': ('MSCI Emerging Markets ex China', 'EMXC'), 'msci em asia': ('MSCI EM Asia', 'EEMA'),
    'msci china': ('MSCI China', 'MCHI'), 'msci india': ('MSCI India', 'INDA'),
    'msci north america': ('MSCI North America', 'URTH', 'US CA'), 'msci nordic': ('MSCI Nordic Countries', 'URTH', 'DK FI NO SE'), 'msci europe ex uk': ('MSCI Europe ex UK', 'URTH', 'EUROPE -GB'),
    'msci world ex emu': ('MSCI World ex EMU', 'URTH', '-EMU'), 'msci world ex europe': ('MSCI World ex Europe', 'URTH', '-EUROPE'), 'vanguard ftse global all cap': ('FTSE Global All Cap', 'VT'),
    's&p smallcap 600': ('S&P SmallCap 600', 'IJR'), 's&p 500 quality': ('S&P 500 Quality', 'SPHQ'), 's&p 500 scored & screened': ('S&P 500 Scored & Screened', 'SNPE'),
    'l&g artificial intelligence': ('ROBO Global Artificial Intelligence', 'THNQ'), 'vaneck junior gold miners': ('MVIS Global Junior Gold Miners', 'GDXJ'), 'invesco solar energy': ('MAC Global Solar Energy', 'TAN'),
    # Branże: część indeksu szerokiego.
    **{f'{base} {word}': (f'{name} {full}', *us, sector) for base, name, *us in (('s&p 500', 'S&P 500', 'IVV', None), ('msci usa', 'MSCI USA', 'PBUS', None), ('msci world', 'MSCI World', 'URTH', None), ('msci europe', 'MSCI Europe', 'URTH', 'EUROPE'))
       for word, full, sector in (('technology', 'Information Technology', 'Technology'), ('health care', 'Health Care', 'Healthcare'), ('financials', 'Financials', 'Financial Services'), ('energy', 'Energy', 'Energy'),
                                  ('consumer discretionary', 'Consumer Discretionary', 'Consumer Cyclical'), ('consumer staples', 'Consumer Staples', 'Consumer Defensive'), ('industrials', 'Industrials', 'Industrials'),
                                  ('materials', 'Materials', 'Basic Materials'), ('utilities', 'Utilities', 'Utilities'), ('communication', 'Communication Services', 'Communication Services'))},
    # Obligacje: ICE w iShares, Bloomberg u pozostałych.
    **{f'ishares usd treasury bond{k}': (f'ICE US Treasury {n}', us, 'BONDS') for k, n, us in (('', 'Core Bond', 'GOVT'), (' 0-1yr', 'Short Bond', 'SHV'), (' 1-3yr', '1-3 Year Bond', 'SHY'), (' 3-7yr', '3-7 Year Bond', 'IEI'),
                                                                                  (' 7-10yr', '7-10 Year Bond', 'IEF'), (' 10-20yr', '10-20 Year Bond', 'TLH'), (' 20+yr', '20+ Year Bond', 'TLT'))},
    **dict.fromkeys(('invesco us treasury bond 1-3 year', 'spdr bloomberg 1-3 year us treasury bond'), ('Bloomberg US Treasury 1-3 Year', 'VGSH', 'BONDS')),
    **dict.fromkeys(('invesco us treasury bond 10+ year', 'spdr bloomberg 10+ year us treasury bond', 'amundi us treasury bond long dated'), ('Bloomberg US Long Treasury', 'SPTL', 'BONDS')),
    'spdr bloomberg 1-3 month t-bill': ('Bloomberg US Treasury Bills 1-3 Month', 'BIL', 'BONDS'), 'ishares us aggregate bond': ('Bloomberg US Aggregate Bond', 'AGG', 'BONDS'),
    'ishares us mortgage backed securities': ('Bloomberg US Mortgage Backed Securities', 'MBB', 'BONDS'), 'ishares j.p. morgan usd em bond': ('J.P. Morgan EMBI Global Core', 'EMB', 'BONDS'),
    'ishares usd corp bond': ('iBoxx $ Liquid Investment Grade', 'LQD', 'BONDS'), 'ishares broad usd high yield corp bond': ('ICE BofA US High Yield Constrained', 'USHY', 'BONDS'),
    'ishares usd floating rate bond': ('Bloomberg US Floating Rate Note < 5 Years', 'FLOT', 'BONDS'),
}
# Słowa bez wpływu na skład: wystawca, waluta, zabezpieczenie kursu, klasa jednostek, sposób odwzorowania.
NEUTRAL = re.compile(r"""\b(amundi|pea|core|ishares|xtrackers|invesco|eqqq|ubs|etf|ucits|hsbc|state\ street|spdr|bnp\ paribas|easy|deka|dz\ bank|finanzen\.net|vanguard|ossiam|dr|
    swap|sf|ii|2|acc|dist|dis|cap|capitali[sz]ation|distribution|accumulating|distributing|sector|usd|eur|gbp|jpy|cad|mxn|sgd|chf|heur|hedged|hdg|h|a-acc|[1-5][cd]|c|d|us\ small[\ -]cap)\b|\((de|ausschuettend)\)|[()–]|(?<=\s)-(?=\s)""", re.X)


def index_of(name):
    """Nazwa funduszu → indeks z SAME, tylko gdy poza nim zostają same słowa obojętne („ESG”, „Equal Weight”, „2x”… wykluczają)."""
    s = ' '.join(name.lower().split())
    s = re.sub(r's ?& ?p ?500', 's&p 500', s)
    s = re.sub(r'nasdaq[ -]+100', 'nasdaq 100', s).replace('all country world investable market', 'acwi imi').replace('all country world', 'acwi').replace('ex-', 'ex ')
    s = re.sub(r'msci emerging( markets)?\b', 'msci em', s).replace('u.s.', 'us').replace('russell 1000 growth', 'russell 1000 us growth')
    s = s.replace('ishares $', 'ishares usd').replace('all-cap', 'all cap').replace('scored and screened', 'scored & screened')
    s = re.sub(r's&p us (.*) select sector', r's&p 500 \1', s).replace('information technology', 'technology').replace('communication services', 'communication')
    for index in sorted(SAME, key=len, reverse=True):
        if index in s:
            rest = NEUTRAL.sub(' ', s.replace(index, ' ', 1))
            return None if re.search(r'\w', rest) else index
    return None


def pdftotext(path, mode):
    return subprocess.run(['pdftotext', mode, str(path), '-'], capture_output=True, text=True, timeout=60).stdout


def wisdomtree(path):
    """Trzy wykresy obok siebie, etykiety bywają w dwóch wierszach: słowo trafia do najbliższej w pionie wartości ze swojej kolumny."""
    out = {}
    for page in pdftotext(path, '-bbox').split('<page ')[1:]:
        words = [(float(a), float(b), float(c), float(d), html.unescape(w)) for a, b, c, d, w in
                 re.findall(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)</word>', page)]
        heads = []
        for x0, y0, x1, _, w in words:
            if w == 'Weight)':
                line = sorted(v for v in words if abs(v[1] - y0) < 3 and x1 - 230 < v[0] <= x0)
                # Tytuł: ciąg słów bez przerwy, licząc od „Weight)” w lewo.
                title = [line[-1]]
                for v in reversed(line[:-1]):
                    if title[0][0] - v[2] > 8:
                        break
                    title.insert(0, v)
                key = next((WISDOM[v[4]] for v in title if v[4] in WISDOM), None)
                if key:
                    heads.append((title[0][0], x1, y0, key))
        heads.sort()
        for n, (left, right, y, key) in enumerate(heads):
            same = [h for h in heads if abs(h[2] - y) < 20]
            i = same.index((left, right, y, key))
            lo = (same[i - 1][1] + left) / 2 if i else 0
            hi = (right + same[i + 1][0]) / 2 if i + 1 < len(same) else 1e9
            end = min([v[1] for v in words if v[4] in ('NB:', 'Glossary', 'Listing') and v[1] > y] + [1e9])
            box = [v for v in words if lo <= v[0] and v[2] <= hi and y + 8 < v[1] < end - 2]
            values = [v for v in box if re.fullmatch(r'-?\d{1,3}\.\d\d%', v[4])]
            labels = collections.defaultdict(list)
            for v in box:
                if values and v not in values:
                    best = min(values, key=lambda p: abs((p[1] + p[3]) - (v[1] + v[3])))
                    if abs(best[1] + best[3] - v[1] - v[3]) < 30 and v[0] < best[0]:
                        labels[best].append(v)
            if key not in out and values:
                out[key] = [(' '.join(v[4] for v in sorted(labels[p], key=lambda v: (round(v[1]), v[0]))), float(p[4][:-1])) for p in values]
        if 'Credit</word>' in page and 'Rating</word>' in page:
            out['rating'] = [('x', 1)]
    return out


def sector(name, all_names):
    """Etykieta z wykresu bywa ucięta: „Consumer…” to Discretionary, tylko gdy Staples stoi obok (i odwrotnie)."""
    n = name.strip().lower().replace('...', '…')
    if not n.endswith('…'):
        return n
    hits = {k for k in ('information technology', 'consumer discretionary', 'consumer staples', 'communication services', 'health care', 'real estate')
            if k.startswith(n[:-1].strip())} - {x.strip().lower() for x in all_names}
    if len(hits) != 1 or sum(x == name for x in all_names) > 1:
        raise ValueError(f'ucięta etykieta {name}')
    return hits.pop()


def clean(name):
    """„ALPHABET INC-CL A”, „NOVARTIS AG-REG”, „MERCK & CO. INC./NJ” → bez końcówek z terminala Bloomberga."""
    s = re.sub(r'\s*[-,]?\s*(?:CL|CLASS)\.? ([A-C])$', r' Class \1', name.strip(), flags=re.I)
    return re.sub(r'(/[A-Z]{2}|-REG|-BR|-BEARER)$', '', s)


def positions(rows, tickers):
    if len(rows) != 10 and not (len(rows) < 10 and sum(w for _, w in rows) > 99) or any(not n or w <= 0 for n, w in rows):
        raise ValueError(f'top: {len(rows)} pozycji')
    if sum(w for _, w in rows) > 100.5 or [w for _, w in rows] != sorted((w for _, w in rows), reverse=True):
        raise ValueError('top: wartości nie po kolei')
    rows = [(clean(n), w) for n, w in rows]
    return top([(n, tickers.get(n.upper()) or tickers.get(bare(n)), w) for n, w in rows])


def card(raw, tickers):
    """Surowe tabele → wpis w kształcie etfFacts.json; zła tabela odpada, reszta zostaje."""
    bond = 'rating' in raw or 'maturity' in raw
    out, bad = {}, []
    parts = {'assets': {'bond': 100}} if bond else {}
    make = {
        'sectors': lambda r: None if bond else group([(sector(n, [x for x, _ in r]), w) for n, w in r], SECTORS),
        'countries': lambda r: group(r, COUNTRY),
        'maturity': lambda r: {re.sub(r'^> ?(\d+)$', r'\1+', re.sub(r' Years?$', '', n)) + ' Years': w for n, w in r},
        'top': lambda r: positions(r, tickers),
    }
    for key, fn in make.items():
        if not raw.get(key):
            continue
        try:
            made = fn(raw[key])
            if key == 'sectors' and made and made.get('Other', 0) > 5:
                raise ValueError(f"nieznane sektory {made['Other']}%: {[n for n, _ in raw[key]]}")
            if key == 'maturity' and not 90 <= sum(made.values()) <= 102:
                raise ValueError(f'maturity: suma {sum(made.values()):.1f}')
            if made:
                out.update({k: v for k, v in tidy({**parts, key: made}).items() if k != 'assets'})
        except ValueError as e:
            bad.append(str(e))
    if out and bond:
        out['assets'] = {'bond': 100}
    return out, bad


def main():
    funds = json.loads((ROOT / 'etf_data.json').read_text(encoding='utf-8'))['funds']
    facts = json.loads(FACTS.read_text(encoding='utf-8'))
    seen = collections.defaultdict(set)
    for f in facts.values():
        for h in f.get('top') or []:
            if h.get('s'):
                seen[bare(h['n'])].add(h['s'])
                seen[h['n'].upper()].add(h['s'])
    # Spółki z giełd w USA z listy SEC („NSRGY”, „EADSF” to kwity z rynku pozagiełdowego, nie akcje z funduszu).
    tickers = {n: s.replace('-', '.') for n, s in sec_tickers().items() if not re.fullmatch(r'[A-Z]{4}[FY]', s)} | {n: s.copy().pop() for n, s in seen.items() if len(s) == 1}
    readers = {'WisdomTree': wisdomtree}

    def one(isin):
        path = CACHE / f'{isin}.pdf'
        text = pdftotext(path, '-layout')
        found = parse(text, isin, datetime.date.today())      # ISIN się zgadza, data jest i nie jest za stara
        if not found:
            return isin, {}, ['karta nieczytelna']
        if BANNED.search(re.sub(r'\s+', ' ', pdftotext(path, '-raw'))):
            return isin, {}, ['zakaz powielania']
        out, bad = card(readers[funds[isin]['f']](path), tickers)
        return isin, {**out, 'asOf': found[1]} if out else {}, bad

    todo = [i for i, f in funds.items() if f['f'] in readers and (CACHE / f'{i}.pdf').exists()]
    with ThreadPoolExecutor(4) as pool:
        done = list(pool.map(one, todo))
    out = {i: c for i, c, _ in done if c}
    same = {isin: index for isin, f in funds.items() if isin not in out and (index := index_of(f['n']))}
    with ThreadPoolExecutor(3) as pool:      # SEC pozwala na 10 pytań na sekundę
        list(pool.map(sec_report, {SAME[i][1] for i in same.values()}))
    parts = {}
    for index in sorted(set(same.values())):
        try:
            parts[index] = tidy(sec(*SAME[index][1:]))
        except ValueError as e:
            print('  ', index, '—', e, file=sys.stderr)
    for isin, index in same.items():
        if index not in parts:
            continue
        name, *us = SAME[index]
        out[isin] = {k: parts[index][k] for k in ('sectors', 'countries', 'assets', 'maturity', 'top', 'asOf') if k in parts[index]} | {'idx': name, 'of': us[0]}
    print('z raportów SEC', dict(collections.Counter(c['idx'] for c in out.values() if 'of' in c)), file=sys.stderr)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    for i, c, bad in done:
        if bad or not c:
            print(i, funds[i]['n'], '|', '; '.join(bad) or 'brak tabel', file=sys.stderr)
    for fam in readers:
        got = [c for i, c in out.items() if funds[i]['f'] == fam]
        print(fam, f"{len(got)}/{sum(funds[i]['f'] == fam for i in todo)}", dict(collections.Counter(k for c in got for k in c)), f'(MAX_AGE {MAX_AGE})', file=sys.stderr)


if __name__ == '__main__':
    main()
