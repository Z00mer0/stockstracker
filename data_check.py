"""Cotygodniowe porównanie liczb z drugim, niezależnym źródłem.

live_check.py pilnuje, czy dane przychodzą i są świeże. Tu sprawdzamy, czy są
PRAWDZIWE: spółki liczone tym samym kodem co w aplikacji kontra Bankier (GPW),
SEC (USA) i wskaźnik Yahoo; kursy krypto i walut kontra CoinGecko i NBP. W ten
sposób 22.12.2026 wyszły złe liczby akcji TSMC, Berkshire i PZU oraz brak
najnowszego kwartału LPP. Rozjazd = nieudany przebieg i e-mail z GitHuba.
"""
import datetime
import functools
import json
import pathlib
import re
import sys
import unicodedata
from concurrent.futures import ThreadPoolExecutor

import fundamentals
import gpw_reports
import server

# Różne przypadki: banki, ubezpieczyciel, broker, ADR-y, klasy akcji, inny rok
# obrotowy, sprawozdanie w innej walucie niż kurs, raport co pół roku.
STOCKS = ('KGH.WA PKO.WA PZU.WA LPP.WA CDR.WA ALE.WA DNP.WA XTB.WA KRU.WA ZAB.WA PCO.WA '
          'AAPL MSFT NVDA GOOGL META HOOD SOFI JPM BRK-B TSM ASML BABA SHEL SAP.DE ANTO.L').split()
CRYPTO = 'BTC ETH SOL XRP ADA DOGE POL LINK UNI TON'.split()


def far(a, b, tol):
    return a is not None and b is not None and abs(a - b) > tol * max(abs(a), abs(b))


def compare_statements(ours, other, revenue=True):
    """Nasze kwartały kontra drugie źródło → lista rozjazdów. revenue=False:
    banki, ubezpieczyciele, brokerzy i holdingi — każde źródło inaczej składa
    ich przychody, za to zysk mają ten sam."""
    if not other or ours.get('currency') != other.get('currency'):
        return []
    out, theirs = [], {p['date'][:7]: p for p in other['periods']}
    for p in ours['periods'][:4]:
        q = theirs.get(p['date'][:7])
        for field, name, tol in (('netIncome', 'zysk', 0.05), ('revenue', 'przychody', 0.10))[:2 if revenue else 1]:
            if q and far(p.get(field), q.get(field), tol):
                out.append(f"{name} {p['date'][:7]}: {p[field] / 1e6:,.0f} mln, drugie źródło {q[field] / 1e6:,.0f} mln")
    if other['periods'][0]['date'][:7] > ours['periods'][0]['date'][:7] and other['periods'][0].get('netIncome') is not None:
        out.append(f"brakuje kwartału {other['periods'][0]['date'][:7]}")
    a, b = ((x.get('valuation') or {}).get('sharesOutstanding') for x in (ours, other))
    if ours.get('origin') != other.get('origin') and other.get('origin') == 'bankier' and far(a, b, 0.05):
        out.append(f'liczba akcji {a:,.0f}, drugie źródło {b:,.0f}')
    return out


def compare_ratios(snap, price, yahoo_ev_ebitda):
    """Wskaźniki niemożliwe albo dalekie od podanych przez Yahoo → lista."""
    get, shares = snap.get, snap.get('sharesOutstanding')
    if not shares or get('ttmNetIncome') is None:
        return ['brak liczby akcji albo zysku za 12 miesięcy — bez wskaźników']
    cap, out = shares * price, []
    for name, base, low, high in (('C/Z', get('ttmNetIncome'), 1, 1000), ('C/S', get('ttmRevenue'), 0.02, 300), ('C/WK', get('equity'), 0.05, 300)):
        if base and base > 0 and not low <= cap / base <= high:
            out.append(f'{name} = {cap / base:,.2f}')
    if yahoo_ev_ebitda and get('totalDebt') is not None and (get('ttmEbitda') or 0) > 0:
        # Yahoo dolicza do EBITDA zyski z inwestycji i ma kurs sprzed kilku
        # tygodni, więc dopiero ponad dwukrotna różnica to błąd (np. zły ADR).
        ratio = (cap + get('totalDebt') - get('cashAndEquivalents')) / get('ttmEbitda')
        if ratio > 0 and not 1 / 2.2 < ratio / yahoo_ev_ebitda < 2.2:
            out.append(f'EV/EBITDA = {ratio:.1f}, u Yahoo {yahoo_ev_ebitda:.1f}')
    return out


def fetch(url):
    req = server.urllib.request.Request(url, headers={'User-Agent': server._APP_UA})
    with server.urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())


def quote(symbol):
    q = fetch(f'{server.QUOTES_BASE}/api/quotes?format=map&symbols={symbol}')['quotes'][symbol]
    return q.get('quote') or q


def check_stock(symbol):
    found = [f for f in (server._fetch_financials(symbol, p) for p in ('quarterly', 'annual')) if f]
    if not found:
        raise ValueError('brak sprawozdań')
    if len(found) == 2:
        found[0] = fundamentals.quarter_with_final(*found)
    out, us, snap = [], '.' not in symbol, fundamentals.snapshot(found)
    if found[0]['period'] == 'quarterly' and (us or symbol.endswith('.WA')):
        other = server._fetch_sec_edgar_financials(symbol, 'quarterly') if us else server._fetch_bankier_financials(symbol)
        out += compare_statements(found[0], other, revenue=not snap.get('financial') and snap.get('ttmEbitda') is not None)
    q = quote(symbol)
    now = server._pence_to_pounds({'price': q.get('regularMarketPrice') or q.get('price'), 'currency': q.get('currency') or server._home_currency(symbol)})
    snap = fundamentals.convert(snap, now['currency'], server._fx_rates_for(snap['currency'], now['currency']))
    given = fundamentals._yahoo_series(server._yahoo_timeseries(symbol, ['trailingEnterprisesValueEBITDARatio'])).get('trailingEnterprisesValueEBITDARatio') or {}
    recent = (datetime.date.today() - datetime.timedelta(days=60)).isoformat()
    out += compare_ratios(snap, now['price'], given[max(given)][0] if given and max(given) >= recent else None)
    second = (q.get('priceCheck') or {}).get('price') if symbol.endswith('.WA') else None
    if far(now['price'], second, 0.07):
        out.append(f"kurs {now['price']}, BiznesRadar {second}")
    return out


def compare_gpw(snap, page):
    """Akcje, kapitał i zysk spółki kontra jej strona na GPW → lista rozjazdów."""
    if snap.get('currency') != 'PLN':
        return []                                    # GPW przelicza raporty w euro kursem z innego dnia
    pairs = (('akcje', 'sharesOutstanding', gpw_reports.listed(page), 0.5), ('kapitał własny', 'equity', gpw_reports.book_value(page), 0.12),
             ('zysk za 12 miesięcy', 'ttmNetIncome', gpw_reports.profit(page), 0.2))
    return [f'{name} {snap[k]:,.0f}, GPW {theirs:,.0f}' for name, k, theirs, tol in pairs if far(snap.get(k), theirs, tol)]


GPW_SAMPLE = 40


def check_gpw(_):
    """Co tydzień inne spółki, więc cała giełda w ok. dwa miesiące. Pojedyncze rozjazdy wypisujemy
    (GPW też miewa opóźnienia), błędem są dopiero więcej niż trzy."""
    listed = sorted(server._gpw_isins().items())
    start = datetime.date.today().isocalendar().week * GPW_SAMPLE
    out = []
    for i in range(GPW_SAMPLE):
        ticker, isin = listed[(start + i) % len(listed)]
        try:
            quarterly, annual = (server._fetch_financials(f'{ticker}.WA', p) for p in ('quarterly', 'annual'))
            if not quarterly:
                continue
            page = server._gpw_page(f'ajaxindex.php?start=indicatorsTab&format=html&action=GPWListaSp&gls_isin={isin}&lang=PL')
            snap = fundamentals.snapshot([f for f in (fundamentals.quarter_with_final(quarterly, annual), annual) if f])
            out += [f'{ticker}: {p}' for p in compare_gpw(snap, page)]
        except Exception as e:
            print('GPW', ticker, type(e).__name__)
    print('GPW:', '; '.join(out) or f'{GPW_SAMPLE} spółek zgodnych')
    return out if len(out) > 3 else []


@functools.cache
def coingecko():
    """Jedno pytanie o wszystkie — przy osobnych CoinGecko odmawia po kilku."""
    return fetch(f"{server.QUOTES_BASE}/api/crypto-price?symbols={','.join(CRYPTO)}")


def check_crypto(symbol):
    q = quote(symbol)
    a, b = q.get('regularMarketPrice') or q.get('price'), coingecko()[symbol]['usd']
    return [f'kurs {a}, CoinGecko {b}'] if far(a, b, 0.05) else []


def check_fx(_):
    rates, nbp = fetch(f'{server.QUOTES_BASE}/api/fx')['rates'], server._nbp_rates()
    return [f"{c}: {rates['PLN'] / rates.get(c, 1):.4f} zł, NBP {nbp[c]:.4f} zł" for c in ('USD', 'EUR', 'GBP', 'CHF')
            if far(rates['PLN'] / rates.get(c, 1), nbp.get(c), 0.03)]


def listed_symbols(root=pathlib.Path(__file__).parent / 'frontend-react/src'):
    """Spółki wpisane w aplikacji na stałe → {symbol: nazwa z listy porównań albo None}."""
    def block(path, name):
        return (root / path).read_text(encoding='utf-8').split(f'const {name} = {{')[1].split('\n};')[0]
    sectors = ''.join(block('hooks/usePortfolioMetrics.js', n) for n in ('WA_SECTOR_MAP', 'US_SECTOR_MAP'))
    out = dict.fromkeys(re.findall(r"'([A-Z0-9.-]+)'\s*:", sectors))
    out.update((sym, name) for name, sym in re.findall(r"name: '([^']+)',\s*ticker: '([^']+)'", block('components/KeyStatsTab.jsx', 'PEERS_BY_SYMBOL')))
    return out


# Nazwy skrócone na liście porównań: symbol → nazwa, pod którą spółka jest notowana.
FULL_NAMES = {'ITX.MC': 'Industria', 'LSEG.L': 'London'}


def symbol_problems(names, quotes):
    """Symbol bez notowań (Santander → Erste, Block: SQ → XYZ) albo należący już do innej firmy (ATG.WA nie było Artifeksem)."""
    def plain(text):
        text = unicodedata.normalize('NFKD', text.lower().replace('ł', 'l'))
        return re.sub(r'[^a-z0-9]', '', text.encode('ascii', 'ignore').decode())
    out = []
    for sym, name in names.items():
        q = quotes.get(sym) or {}
        full = ' '.join(filter(None, ((q.get('quote') or {}).get(k) for k in ('longName', 'shortName'))))
        if q.get('notFound'):
            out.append(f'{sym}: brak notowań')
        elif name and full and plain(FULL_NAMES.get(sym, name.split()[0])) not in plain(full):
            out.append(f'{sym}: w aplikacji „{name}”, na giełdzie „{full}”')
    return out


def check_symbols(_):
    names, quotes = listed_symbols(), {}
    symbols = sorted(names)
    for i in range(0, len(symbols), 20):
        url = f"{server.QUOTES_BASE}/api/quotes?format=map&symbols={','.join(symbols[i:i + 20])}"
        req = server.urllib.request.Request(url, headers={'User-Agent': 'Zyskomierz/1.0 (+https://zyskomierz.com)'})
        with server.urllib.request.urlopen(req, timeout=40) as r:
            quotes.update(json.loads(r.read())['quotes'])
    priced = sum(bool((quotes.get(s) or {}).get('quote')) for s in symbols)
    problems = symbol_problems(names, quotes)
    if not problems and priced < len(symbols) * 0.9:
        raise RuntimeError(f'kursy tylko {priced} z {len(symbols)} spółek')
    return problems


def main():
    jobs = [(s, check_stock) for s in STOCKS] + [(c, check_crypto) for c in CRYPTO] + [('waluty', check_fx), ('spółki z GPW', check_gpw), ('symbole spółek', check_symbols)]

    def run(job):
        name, check = job
        try:
            return name, check(name), None
        except Exception as e:
            return name, [], f'{type(e).__name__}: {str(e)[:120]}'
    try:
        coingecko()                  # przed wątkami, żeby poszło raz
    except Exception as e:
        print('CoinGecko:', type(e).__name__)
    with ThreadPoolExecutor(4) as pool:
        done = list(pool.map(run, jobs))
    for name, problems, error in done:
        print('BŁĄD' if problems else 'NIE SPRAWDZONO' if error else 'OK  ', name, '—', '; '.join(problems) or error or 'zgodne')
    wrong, missed = sum(bool(p) for _, p, _ in done), sum(bool(e) for *_, e in done)
    print(f'\nZgodne: {len(done) - wrong - missed}, rozjazdy: {wrong}, nie sprawdzono: {missed}')
    # Pojedyncza przerwa w źródle to nie błąd danych, ale gdy milczy wiele — trzeba wiedzieć.
    return 1 if wrong or missed > len(done) // 5 else 0


if __name__ == '__main__':
    sys.exit(main())
