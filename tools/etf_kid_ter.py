"""Opłaty (TER) funduszy z dokumentów ich wystawców → pole „t” w etf_data.json.

    apt-get install poppler-utils           # pdftotext
    python tools/etf_kid_ter.py             # ok. 10 min; pobrane PDF-y zostają w .kid-cache

Źródła: KID (Amundi, Invesco, iShares), karta funduszu (State Street, HSBC, WisdomTree) i listy produktów z kolumną
opłat (LISTS). Bierzemy jedną liczbę — opłaty za zarządzanie i administrację w skali roku — oraz
datę dokumentu („td”). Dokument bez ISIN-u, bez daty albo starszy niż MAX_AGE i wiersz listy
z więcej niż jedną opłatą pomijamy: brak opłaty jest lepszy niż błędna.
Odświeżać co kwartał, po build_etf_data.py; adresy w LISTS mogą się wtedy zmienić.
"""
import collections
import contextlib
import datetime
import json
import re
import subprocess
import sys
import threading
import time
import unicodedata
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA, CACHE = ROOT / 'etf_data.json', ROOT / '.kid-cache'
UA = 'etf-data-builder/1.0'
ONE_AT_A_TIME = threading.Lock()
MAX_AGE = 500      # dni; KID trzeba odnowić co najmniej raz w roku
# Wystawca → (adresy list, która opłata w wierszu: 'only' — jedyna, 'first' — pierwsza kolumna).
LISTS = {
    'Xtrackers': ([f'https://etf.dws.com/download/asset/{g}' for g in (
        '47193ae5-a402-452b-acf6-01069ffdad58', '461b6a3b-bbaa-4b84-a11e-fb9fb15145a6')], 'only'),
    'EasyETF': ([f'https://docfinder.bnpparibas-am.com/api/files/{g}' for g in (
        '3e9f06ca-0e29-42ef-b391-d6d46141fca4', '4897c7b2-4a2b-4499-a078-6f695e76ef75')], 'only'),
    'Vanguard': (['https://fund-docs.vanguard.com/vanguard-funds-cost-and-charges-European_jurisdictions_where_the_UCITS_ETFs_are_registered.pdf'], 'first'),
    'J.P. Morgan ETF': (['https://am.jpmorgan.com/content/dam/jpm-am-aem/emea/regional/en/regulatory/product-list/etf-product-list-emea.pdf'], 'only'),
    'Deka ETF': (['https://www.deka-etf.de/documents/productsoverview_20260310_de.pdf'], 'only'),
}
MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']


def slugs(name):
    """Nazwa funduszu → możliwe nazwy pliku iShares. Znak waluty („€ Govt Bond”) i część nazw po zmianach
    wyglądają tam inaczej niż w rejestrze, a klasy jednostek czasem brak; zły adres to tylko 404."""
    bare = re.sub(r'\b(EUR|USD|GBP) (?=[A-Z].*UCITS)', '', name, count=1)
    renamed = bare.replace('ESG Screened', 'Screened').replace('ESG Enhanced CTB', 'CTB Enhanced ESG')
    out = []
    for n in (name, bare, renamed):
        s = unicodedata.normalize('NFKD', n).encode('ascii', 'ignore').decode().lower()
        s = re.sub(r'[&()$/.,+%\']', '', s)
        s = re.sub(r'[\s-]+', '-', s).strip('-')
        base = re.sub(r'(-(usd|eur|gbp|chf|mxn|jpy))?(-hedged)?-(acc|dist)$', '', s)
        out += [s, base, *(f'{base}-{c}-{p}' for c in ('usd', 'eur') for p in ('acc', 'dist'))]
    return list(dict.fromkeys(out))


def urls(isin, fund):
    family = fund.get('f')
    if family == 'SPDR':
        return [f'https://www.ssga.com/library-content/products/factsheets/etfs/emea/factsheet-emea-en_gb-{s[:-3].lower()}-gy.pdf'
                for s in fund['xetra']]
    if family == 'HSBC ETF':
        return [f'https://www.assetmanagement.hsbc.co.uk/api/v1/download/document/{isin.lower()}/gb/en/factsheet']
    if family == 'WisdomTree' and isin.startswith('IE'):
        return [f'https://dataspanapi.wisdomtree.com/pdr/documents/FACTSHEET/UCITS/EU/EN-GB/{isin}/']
    if family == 'Amundi':
        return [f'https://www.amundietf.lu/pdfDocuments/kid-priips/{isin}/ENG/LUX']
    if family == 'Invesco':
        return [f'https://www.invesco.com/content/dam/invesco/emea/en/product-documents/etf/share-class/kid/{isin}_kid_en.pdf']
    if family == 'iShares':
        return [f'https://www.ishares.com/gls-download/literature/kiid/eu-priips-{s}-{isin.lower()}-en.pdf' for s in slugs(fund['n'])]
    return []


def fetch(isin, fund):
    path = CACHE / f'{isin}.pdf'
    if path.exists():
        return path
    for url in urls(isin, fund):
        slow = fund['f'] == 'HSBC ETF'      # robots.txt: Crawl-delay 2
        time.sleep(0.4)
        try:
            with ONE_AT_A_TIME if slow else contextlib.nullcontext():
                time.sleep(2 if slow else 0)
                with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=40) as r:
                    body = r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404:
                continue
            raise
        if body[:4] == b'%PDF':
            path.write_bytes(body)
            return path
    return None


def parse(text, isin, today):
    """Tekst KID → (opłata w %, data) albo None."""
    if isin not in text.replace(' ', ''):
        return None
    flat = re.sub(r'\s+', ' ', text)
    fee = re.search(r'Management fees.{0,160}?(\d{1,2}\.\d{1,3}) ?% of the value of your investment', flat) or re.search(r'(?:\bTER|Total Expense Ratio|Ongoing charge figure\S?) (\d\.\d{1,3})%', flat)
    day = None
    for d, m, y in re.findall(r'\b(\d{1,2})[ /.]([A-Za-z]{3,9}|\d{2})[ /.](20\d\d)\b', flat[:4000] + flat[-3000:]):
        month = int(m) if m.isdigit() else next((i + 1 for i, n in enumerate(MONTHS) if n == m.lower()), 0)
        try:
            found = datetime.date(int(y), month, int(d))
        except ValueError:
            continue
        if found <= today and (day is None or found > day):
            day = found
    if not fee or not day or (today - day).days > MAX_AGE or not 0 <= float(fee[1]) < 4:
        return None
    return float(fee[1]), day.isoformat()


def parse_list(text, rule):
    """Wiersze listy produktów → {ISIN: opłata}. Sprzeczne wiersze tego samego funduszu odpadają."""
    out = collections.defaultdict(set)
    # J.P. Morgan: „0.04%***” to promocja, a przypis podaje opłatę po jej końcu. Bez przypisu taki wiersz odpada.
    after = re.search(r'\*\*\* The TER includes a waiver.*?revert to up to (\d\.\d\d)%', re.sub(r'\s+', ' ', text))
    for line in text.splitlines():
        isins = re.findall(r'\b[A-Z]{2}[A-Z0-9]{9}\d\b', line)
        fees = re.findall(r'(?<![\d.,])(\d[.,]\d{2,3}) ?%', line)
        if re.search(r'\d%\*', line):
            fees = [after[1]] if after else []
        if len(isins) == 1 and fees and (rule == 'first' or len(fees) == 1):
            out[isins[0]].add(float(fees[0].replace(',', '.')))
    return {i: v.pop() for i, v in out.items() if len(v) == 1}


def from_lists(funds):
    for family, (links, rule) in LISTS.items():
        for n, url in enumerate(links):
            path = CACHE / f'list-{family.replace(" ", "")}-{n}.pdf'
            if not path.exists():
                with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=60) as r:
                    body = r.read()
                if body[:4] != b'%PDF':
                    print(f'{family}: {url} to nie PDF', file=sys.stderr)
                    continue
                path.write_bytes(body)
            run = lambda *cmd: subprocess.run(cmd, capture_output=True, text=True, timeout=60).stdout
            stamp = re.search(r'CreationDate:\s+(\S+)', run('pdfinfo', '-isodates', str(path)))
            day = stamp and datetime.date.fromisoformat(stamp[1][:10])
            if not day or (datetime.date.today() - day).days > MAX_AGE:
                print(f'{family}: lista bez daty albo za stara', file=sys.stderr)
                continue
            for isin, fee in parse_list(run('pdftotext', '-layout', str(path), '-'), rule).items():
                fund = funds.get(isin)
                if fund and fund['f'] == family and (fund.get('td') or '') < day.isoformat():
                    fund['t'], fund['td'] = fee, day.isoformat()


def one(item):
    isin, fund = item
    try:
        path = fetch(isin, fund)
        if not path:
            return isin, 'brak pliku'
        text = subprocess.run(['pdftotext', '-layout', str(path), '-'], capture_output=True, text=True, timeout=60).stdout
        return isin, parse(text, isin, datetime.date.today()) or 'nieczytelny'
    except Exception as e:
        return isin, f'{type(e).__name__} {e}'[:60]


def main():
    CACHE.mkdir(exist_ok=True)
    data = json.loads(DATA.read_text(encoding='utf-8'))
    xetra = collections.defaultdict(list)
    for symbol, isin in data['symbols'].items():
        if symbol.endswith('.DE'):
            xetra[isin].append(symbol)
    todo = [(i, {**f, 'xetra': xetra[i]}) for i, f in data['funds'].items() if urls(i, {**f, 'xetra': xetra[i]})]
    stats = collections.defaultdict(collections.Counter)
    with ThreadPoolExecutor(4) as pool:
        for isin, got in pool.map(one, todo):
            fund = data['funds'][isin]
            stats[fund['f']]['ok' if isinstance(got, tuple) else got] += 1
            if isinstance(got, tuple):
                fund['t'], fund['td'] = got
    from_lists(data['funds'])
    DATA.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    total = collections.Counter(f['f'] for f in data['funds'].values() if 't' in f)
    print('z opłatą:', sum(total.values()), 'z', len(data['funds']), dict(total.most_common()), file=sys.stderr)
    for family, c in stats.items():
        print(family, dict(c), file=sys.stderr)


if __name__ == '__main__':
    main()
