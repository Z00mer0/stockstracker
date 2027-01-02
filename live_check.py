"""Codzienna kontrola źródeł danych na działającej aplikacji.

Testy w CI używają danych zastępczych, więc nie zauważą, że źródło zamilkło albo
stanęło w miejscu (Stooq przestał oddawać kursy, Eurostat zamknął zbiór inflacji
na grudniu 2025 — w aplikacji nic się nie wywróciło, tylko liczby były stare).
Nieudany przebieg w GitHub Actions wysyła e-mail do właściciela repozytorium.
"""
import datetime
import json
import sys
import time
import urllib.request

import fundamentals
import server

BASE = server.QUOTES_BASE
TODAY = datetime.date.today()
results, checks = [], {}


def get(url, as_json=True):
    req = urllib.request.Request(url, headers={'User-Agent': 'Zyskomierz/1.0 (+https://zyskomierz.com)', 'Accept': '*/*'})
    with urllib.request.urlopen(req, timeout=40) as r:
        body = r.read()
    return json.loads(body) if as_json else body


def age(day):
    return (TODAY - datetime.date.fromisoformat(str(day)[:10])).days


def check(name, limit_days=None):
    """Funkcja zwraca opis (i datę danych, gdy jest limit wieku) albo rzuca."""
    def wrap(f):
        checks[name] = lambda: wrap(f)
        try:
            text, day = f() if limit_days is not None else (f(), None)
            old = limit_days is not None and age(day) > limit_days
            results.append((not old, name, f'{text} — dane z {day}, ponad {limit_days} dni' if old else text))
        except Exception as e:
            results.append((False, name, f'{type(e).__name__}: {str(e)[:140]}'))
        return f
    return wrap


def quote(sym):
    q = get(f'{BASE}/api/quotes?format=map&symbols={sym}')['quotes'][sym]
    q = q.get('quote') or q
    price = q.get('regularMarketPrice') or q['price']
    assert price > 0
    return price, datetime.datetime.fromtimestamp(q['regularMarketTime'], datetime.timezone.utc).date() if q.get('regularMarketTime') else q.get('date') or TODAY


@check('kurs GPW (PKO)', 6)
def _(): return quote('PKO.WA')


@check('kurs USA (AAPL)', 6)
def _(): return quote('AAPL')


@check('bitcoin')
def _():
    usd = get(f'{BASE}/api/crypto-price?symbols=BTC')['BTC']['usd']
    assert usd > 1000, usd          # fundusz o tym samym symbolu kosztuje ok. 40 $
    return usd


@check('kursy walut', 6)
def _():
    d = get(f'{BASE}/api/fx')
    assert 2 < d['rates']['PLN'] < 7
    return d['rates']['PLN'], d['date']


@check('inflacja', 80)              # ogłaszana w połowie następnego miesiąca
def _():
    rows = get(f'{BASE}/api/cpi-pl')
    at = {r['date'][:7]: r['price'] for r in rows}
    last = rows[-1]['date']
    return f"{(at[last[:7]] / at[f'{int(last[:4]) - 1}{last[4:7]}'] - 1) * 100:.1f}% r/r", last


@check('inflacja za styczeń do obligacji')
def _():      # ogłaszana w połowie lutego, w marcu poprawiana
    year = TODAY.year if TODAY >= datetime.date(TODAY.year, 2, 20) else TODAY.year - 1
    first = next(r for r in get(f'{BASE}/api/cpi-pl') if r['date'] == f'{year}-01-01').get('first')
    assert first is not None, f'dopisz styczeń {year} do JANUARY w api/cpi-pl.js'
    return f'{first}% ({year})'


@check('stopa NBP')
def _():
    r = get(f'{BASE}/api/nbp-ref')[-1]
    assert 0 <= r['rate'] < 30
    return r


@check('WIG20', 6)
def _():
    r = get(f'{BASE}/api/bench-pl?s=WIG20')[-1]
    return r['price'], r['date']


for ticker in ('KGH', 'PKO'):       # spółka i bank — inne tabele
    @check(f'sprawozdania GPW ({ticker}, Bankier)', 215)
    def _():
        s = fundamentals.snapshot([server._fetch_bankier_financials(f'{ticker}.WA')])
        assert s['ttmNetIncome'] and s['ttmRevenue'] and s['sharesOutstanding'], s
        return f"zysk 12 mies. {s['ttmNetIncome'] / 1e6:,.0f} mln", s['asOf']


@check('sprawozdania USA (AAPL, SEC)', 215)
def _():
    s = fundamentals.snapshot([server._fetch_sec_edgar_financials('AAPL', 'quarterly')])
    assert s['ttmNetIncome'] > 5e10 and s['ttmFcf'] < s['ttmRevenue'] / 2, s
    return f"zysk 12 mies. {s['ttmNetIncome'] / 1e9:,.1f} mld", s['asOf']


@check('kalendarz GPW (Bankier)')
def _():
    e = server._fetch_gpw_calendar('KGH.WA', TODAY.isoformat())
    rows = server.gpw_calendar.dividend_table(server._bankier_page('dywidendy'))
    assert e['earnings'] and rows, (len(rows), e)      # na początku roku tabela jest krótka
    return f"KGHM {e['earnings']}{' (orientacyjnie)' if e['estimated'] else ''}, tabela dywidend: {len(rows)} spółek"


@check('raporty ESPI (GPW)')
def _():
    isin = server._gpw_isins()['KGH']
    q = f'ajaxindex.php?action=GPWEspiReportUnion&start=ajaxSearch&page=komunikaty&format=html&lang=PL&offset=0&limit=1&categoryRaports%5B%5D=ESPI&typeRaports%5B%5D=Q&typeRaports%5B%5D=P&typeRaports%5B%5D=R&searchText={isin}'
    last = server.gpw_reports.listing(server._gpw_page(q))[0]
    book = lambda: server.gpw_reports.book_value(server._gpw_page(f'ajaxindex.php?start=indicatorsTab&format=html&action=GPWListaSp&gls_isin={isin}&lang=PL'))
    d = server.gpw_reports.detail(server._gpw_page(f"komunikat?geru_id={last['id']}"), book)
    key = {k['key']: k['now'] for k in server.gpw_reports.key_figures(d['figures'])}
    assert last['isin'] == isin and key['revenue'] > 5e9, (last, key)     # KGHM myli tysiące z milionami
    return f"KGHM {last['at'][:10]}: przychody {server.gpw_reports.money(key['revenue'])}"


@check('wyszukiwarka funduszy')
def _():
    rows = get(f'{BASE}/api/search?type=fund&q=pko')['results']
    assert rows and rows[0]['price'] > 0, rows[:1]
    return f'{len(rows)} wyników'


# Druga próba po chwili, tylko tego, co zawiodło: serwer mógł spać, a pojedyncza przerwa źródła to nie awaria.
failed = [name for ok, name, _ in results if not ok]
if failed:
    print('Ponawiam za 2 minuty:', ', '.join(f'{name} ({text})' for ok, name, text in results if not ok), flush=True)
    time.sleep(120)
    results = [r for r in results if r[0]]
    for name in failed:
        checks[name]()
for ok, name, text in results:
    print('OK  ' if ok else 'BŁĄD', name, '—', text)
if not all(ok for ok, *_ in results):
    sys.exit(1)
