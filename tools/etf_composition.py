"""Skład funduszy (największe pozycje, sektory, kraje, terminy obligacji) z miesięcznych kart wystawców → etf_composition.json.

    python tools/etf_kid_ter.py          # pobiera karty do .kid-cache; żeby odświeżyć, skasuj najpierw ten katalog
    python tools/etf_composition.py      # ok. 1 min

Wystawcy: State Street, HSBC, WisdomTree. Tabela, której suma się nie zgadza albo z niejednoznaczną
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

from etf_facts import COUNTRY, SECTORS, bare, group, tidy, top
from etf_kid_ter import CACHE, MAX_AGE, ROOT, parse

OUT = ROOT / 'etf_composition.json'
FACTS = ROOT / 'frontend-react' / 'src' / 'data' / 'etfFacts.json'
ROW = re.compile(r'(?:^|\s{2,})(\S+(?: \S+)*)\s{2,}(-?\d{1,3}\.\d\d)(?:\s|$)')      # etykieta bez dużych odstępów: inaczej skleiłyby się dwie kolumny
SPDR = {'Top 10 Holdings': 'top', 'Sector Breakdown': 'sectors', 'Sector Allocation': 'sectors', 'Country Weights': 'countries', 'Maturity Breakdown': 'maturity',
        'Credit Quality Breakdown': 'rating'}
SPDR_HEAD = re.compile(r'((?:Top )?[A-Z][A-Za-z0-9]*(?: [A-Z0-9][A-Za-z0-9]*)*)\s+Weight \(%\)')
HSBC = {'Sector allocation': 'sectors', 'Geographical allocation': 'countries', 'Credit rating (': 'rating', 'Fixed Income Characteristics': 'rating', 'Top ': 'top'}
WISDOM = {'Holdings': 'top', 'Sector': 'sectors', 'Countries': 'countries'}


SECTORS = {**SECTORS, 'reit': 'Real Estate', 'reoc': 'Real Estate', 'real estate investment trusts': 'Real Estate', 'real estate investment & services': 'Real Estate'}
COUNTRY = {**COUNTRY, 'mainland china': 'CN', 'hong kong (sar)': 'HK', 'macao (sar)': 'MO', 'united arab…': 'AE', 'jersey channel islands': 'JE', 'bahrain': 'BH', 'oman': 'OM', 'nigeria': 'NG'}


def pdftotext(path, mode):
    return subprocess.run(['pdftotext', mode, str(path), '-'], capture_output=True, text=True, timeout=60).stdout


def spdr(path):
    """Tabele „… Weight (%)” stoją jedna pod drugą, czasem w dwóch kolumnach naraz; każda trwa do następnego nagłówka w swojej kolumnie."""
    out, open_ = collections.defaultdict(list), []      # open_: [(kolumna, tabela albo None)]
    for line in pdftotext(path, '-layout').splitlines():
        line = line.replace('\f', '')
        heads = [(m.start(), next((k for t, k in SPDR.items() if m[1].endswith(t)), None)) for m in SPDR_HEAD.finditer(line)]
        for col, key in heads:
            open_ = sorted([o for o in open_ if abs(o[0] - col) > 20] + [(col, None if key in out else key)], key=lambda o: o[0])
        for n, (col, key) in enumerate(open_):
            start, end = (max(0, col - 4) if col > 20 else 0), (open_[n + 1][0] - 4 if n + 1 < len(open_) else 999)
            m = key and not any(abs(h[0] - col) <= 20 for h in heads) and ROW.search(line[start:])
            if m and start + m.start(1) < end:      # etykieta zaczyna się w tej kolumnie, nie w sąsiedniej
                out[key].append((m[1], float(m[2])))
    return out


def hsbc(path):
    out, key = collections.defaultdict(list), None
    for line in pdftotext(path, '-layout').splitlines():
        s = line.strip()
        head = next((k for t, k in HSBC.items() if s.startswith(t) and (k != 'top' or re.match(r'Top \d+ holdings +.*Weight', s))), None)
        if head:
            key = None if head in out else head
            if head == 'rating':
                out['rating'].append(('x', 1))
        elif key and re.match(r'(Past performance|Source:|Top \d+ holdings exclude|Fund$)', s):
            key = None
        elif key and (m := re.match(r'^(\S.*?)\s{2,}(?:([A-Z][A-Za-z &]+?)\s{2,})?(-?\d{1,3}\.\d\d)(\s|$)', s)):
            out[key].append((m[1], float(m[3])))
    return out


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
    seen = collections.defaultdict(set)
    for f in json.loads(FACTS.read_text(encoding='utf-8')).values():
        for h in f.get('top') or []:
            if h.get('s'):
                seen[bare(h['n'])].add(h['s'])
                seen[h['n'].upper()].add(h['s'])
    tickers = {n: s.copy().pop() for n, s in seen.items() if len(s) == 1}
    readers = {'SPDR': spdr, 'HSBC ETF': hsbc, 'WisdomTree': wisdomtree}

    def one(isin):
        path = CACHE / f'{isin}.pdf'
        text = pdftotext(path, '-layout')
        found = parse(text, isin, datetime.date.today())      # ISIN się zgadza, data jest i nie jest za stara
        if not found:
            return isin, {}, ['karta nieczytelna']
        out, bad = card(readers[funds[isin]['f']](path), tickers)
        return isin, {**out, 'asOf': found[1]} if out else {}, bad

    todo = [i for i, f in funds.items() if f['f'] in readers and 'MULTI-ASSET' not in f['n'].upper() and (CACHE / f'{i}.pdf').exists()]
    with ThreadPoolExecutor(4) as pool:
        done = list(pool.map(one, todo))
    out = {i: c for i, c, _ in done if c}
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    for i, c, bad in done:
        if bad or not c:
            print(i, funds[i]['n'], '|', '; '.join(bad) or 'brak tabel', file=sys.stderr)
    for fam in readers:
        got = [c for i, c in out.items() if funds[i]['f'] == fam]
        print(fam, f"{len(got)}/{sum(funds[i]['f'] == fam for i in todo)}", dict(collections.Counter(k for c in got for k in c)), f'(MAX_AGE {MAX_AGE})', file=sys.stderr)


if __name__ == '__main__':
    main()
