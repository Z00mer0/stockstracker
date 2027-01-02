"""Scheduler snapshotow: fallback do avgPrice zamiast cichego pominiecia portfela.

Wczesniej _run_daily_snapshots wymagal pelnego pokrycia cenami — mial zabezpiecza
przed zaniżonym snapshotem, gdy batch YF wraca z 25% pozycji (patrz 4000fb3).
Efekt uboczny, ktory nas wywrocil: JEDEN bledny ticker w portfelu 41-elementowym
(np. SMSN zamiast SMSN.IL) wylaczal snapshoty dla calego portfela na 20 dni,
bez zadnego sygnalu w UI.

Kompromis: <=20% brakujacych to lokalny problem, uzupelniamy cena kosztu
(avgPrice). Wiecej to awaria batcha — pomijamy jak dawniej.
"""
import datetime
import io
import json
import sys
import types
import urllib.error
from pathlib import Path

# ── zaslepka bazy — tak samo jak w test_fx_backfill.py, wyciete do minimum ──
HOLDINGS = {}        # pid -> [{'symbol','qty','avg_price','currency'}]
CASH = {}            # pid -> [{'currency','amount'}]
FX_HIST = {}
SNAPSHOTS_WRITTEN = {}   # (pid, date) -> {'total','invested','fx_json','capital','capital_native'}
SYMBOL_PRICE_CACHE = {}  # symbol -> price (upsertowane przez scheduler)
CACHE_MAX_AGE_OK = True  # gdy False, _load_symbol_price_cache zwraca {}


class _RealDictCursor: pass


SOLD = set()      # portfele ze sprzedażą albo dywidendą
LAST_TRADE = {}   # pid -> dzień ostatniej transakcji


class FakeCursor:
    def __init__(self, cursor_factory=None):
        self.dict_rows = cursor_factory is _RealDictCursor
        self.rows = []

    def __enter__(self): return self
    def __exit__(self, *a): return False

    def execute(self, sql, params=None):
        s = ' '.join(sql.split())
        p = params or ()
        self.rows = []

        if 'SELECT id FROM portfolio_list' in s:
            pids = list(HOLDINGS)
            if 'NOT EXISTS' in s:      # miniona noc: z wcześniejszym zapisem i bez późniejszych transakcji
                pids = [x for x in pids if any(q == x and d < p[0] for q, d in SNAPSHOTS_WRITTEN) and (x, p[1]) not in SNAPSHOTS_WRITTEN and LAST_TRADE.get(x, '') <= p[2]]
            self.rows = [{'id': pid} if self.dict_rows else (pid,) for pid in pids]

        elif 'COUNT(s.date) FROM (SELECT DISTINCT p.portfolio_id' in s:
            day, since, _ = (x.isoformat() for x in p)
            active = {pid for pid, d in SNAPSHOTS_WRITTEN if since <= d < day}
            self.rows = [(len(active), sum((pid, day) in SNAPSHOTS_WRITTEN for pid in active))]

        elif 'FROM portfolio_holdings' in s and 'qty>0' in s:
            pid = p[0]
            self.rows = [dict(h) for h in HOLDINGS.get(pid, [])]

        elif 'FROM portfolio_cash' in s and 'portfolio_id=%s' in s:
            pid = p[0]
            self.rows = [dict(c) for c in CASH.get(pid, [])]

        elif 'SELECT capital, capital_native FROM portfolio_snapshots' in s:
            pid, date = p
            prev = sorted((d, v) for (q, d), v in SNAPSHOTS_WRITTEN.items()
                          if q == pid and d < date and v.get('capital') is not None)
            if prev:
                v = prev[-1][1]
                self.rows = [(v['capital'], v['capital_native'])]

        elif 'INSERT INTO portfolio_snapshots' in s:
            pid, date, total, invested, fx_json, capital, capital_native = p
            old = SNAPSHOTS_WRITTEN.get((pid, date), {})
            # ON CONFLICT ... capital=COALESCE(istniejący, nowy)
            SNAPSHOTS_WRITTEN[(pid, date)] = {
                'total': float(total), 'invested': float(invested), 'fx_json': fx_json,
                'capital': old.get('capital') if old.get('capital') is not None else capital,
                'capital_native': old.get('capital_native') if old.get('capital_native') is not None else capital_native,
            }

        elif 'FROM portfolio_transactions' in s:
            self.rows = [(1,)] if p[0] in SOLD else []

        elif 'FROM fx_rates_history' in s:
            currency, dates = p[0], list(p[1])
            for d in dates:
                r = FX_HIST.get((currency, d))
                if r is not None:
                    self.rows.append((datetime.date.fromisoformat(d), r))

        elif 'INSERT INTO fx_rates_history' in s:
            currency, d, rate = p
            FX_HIST.setdefault((currency, d), rate)

    def executemany(self, sql, seq):
        for params in seq:
            self.execute(sql, params)

    def fetchall(self):
        return self.rows

    def fetchone(self):
        return self.rows[0] if self.rows else None


class FakeConn:
    def cursor(self, cursor_factory=None): return FakeCursor(cursor_factory)
    def __enter__(self): return self
    def __exit__(self, *a): return False
    def commit(self): pass
    def close(self): pass


fake_psycopg2 = types.ModuleType('psycopg2')
fake_psycopg2.connect = lambda *a, **k: FakeConn()
fake_extras = types.ModuleType('psycopg2.extras')
fake_extras.RealDictCursor = _RealDictCursor
fake_psycopg2.extras = fake_extras
sys.modules['psycopg2'] = fake_psycopg2
sys.modules['psycopg2.extras'] = fake_extras

import os                                          # noqa: E402
os.environ['DATABASE_URL'] = 'postgresql://test/test'
sys.path.insert(0, str(Path(__file__).parent))
import server                                      # noqa: E402


# ── zaslepki cen i kursow ────────────────────────────────────────────────────
PRICES = {}


def fake_fetch_all_prices(symbols):
    return {s: PRICES[s] for s in symbols if s in PRICES}


def fake_nbp_rates():
    return {'PLN': 1.0, 'USD': 3.80, 'EUR': 4.30, 'GBP': 5.10}


server._fetch_all_prices = fake_fetch_all_prices
server._nbp_rates = fake_nbp_rates
# _refresh_financials_background wystartowalby prawdziwy watek — nie chcemy.
server._refresh_financials_background = lambda *a, **k: None


# ── zaslepki cache cen (in-memory zamiast SQL, tak samo jak w prawdziwej sciezce) ──
def fake_update_symbol_price_cache(prices):
    for sym, p in (prices or {}).items():
        if p is not None and float(p) > 0:
            SYMBOL_PRICE_CACHE[sym] = float(p)


def fake_load_symbol_price_cache(max_age_days=14):
    return dict(SYMBOL_PRICE_CACHE) if CACHE_MAX_AGE_OK else {}


server._update_symbol_price_cache = fake_update_symbol_price_cache
server._load_symbol_price_cache = fake_load_symbol_price_cache

fails = []


def check(name, cond, detail=''):
    print(('PASS  ' if cond else 'FAIL  ') + name + ('  -- ' + str(detail) if detail else ''))
    if not cond:
        fails.append(name)


def reset():
    HOLDINGS.clear()
    CASH.clear()
    FX_HIST.clear()
    SNAPSHOTS_WRITTEN.clear()
    PRICES.clear()
    SYMBOL_PRICE_CACHE.clear()


TODAY = datetime.date.today().isoformat()


# ── 1. Pojedynczy brakujacy ticker w portfelu 5-elementowym: snapshot zapisany
#      z avgPrice dla brakujacego. Regresja SMSN. ─────────────────────────────
reset()
HOLDINGS['pid1'] = [
    {'symbol': 'AAPL', 'qty': 10, 'avg_price': 150.0, 'currency': 'USD'},
    {'symbol': 'MSFT', 'qty': 5,  'avg_price': 300.0, 'currency': 'USD'},
    {'symbol': 'NVDA', 'qty': 8,  'avg_price': 400.0, 'currency': 'USD'},
    {'symbol': 'META', 'qty': 3,  'avg_price': 500.0, 'currency': 'USD'},
    {'symbol': 'SMSN', 'qty': 0.045, 'avg_price': 4534.0, 'currency': 'GBP'},
]
PRICES.update({'AAPL': 180.0, 'MSFT': 350.0, 'NVDA': 500.0, 'META': 550.0})
# SMSN celowo pominiete — nie ma go w PRICES

server._run_daily_snapshots()
snap = SNAPSHOTS_WRITTEN.get(('pid1', TODAY))
check('snapshot zapisany mimo braku ceny dla 1/5 pozycji (ratio 20%)',
      snap is not None, snap)
if snap:
    # total = 10*180*3.80 + 5*350*3.80 + 8*500*3.80 + 3*550*3.80 + 0.045*4534*5.10
    expected = 10*180*3.80 + 5*350*3.80 + 8*500*3.80 + 3*550*3.80 + 0.045*4534.0*5.10
    check('total uzywa avgPrice dla brakujacego symbolu',
          abs(snap['total'] - expected) < 0.01,
          f'got={snap["total"]:.2f} expected={expected:.2f}')


# ── 2. Duza awaria batcha (4/5 bez ceny): portfel pomijany jak dawniej ─────
reset()
HOLDINGS['pid1'] = [
    {'symbol': 'AAPL', 'qty': 10, 'avg_price': 150.0, 'currency': 'USD'},
    {'symbol': 'MSFT', 'qty': 5,  'avg_price': 300.0, 'currency': 'USD'},
    {'symbol': 'NVDA', 'qty': 8,  'avg_price': 400.0, 'currency': 'USD'},
    {'symbol': 'META', 'qty': 3,  'avg_price': 500.0, 'currency': 'USD'},
    {'symbol': 'AMZN', 'qty': 2,  'avg_price': 100.0, 'currency': 'USD'},
]
PRICES.update({'AAPL': 180.0})   # tylko jedna cena

server._run_daily_snapshots()
check('awaria batcha (4/5 bez ceny) — portfel pominiety, brak wpisu lepszy niz zaniżony',
      ('pid1', TODAY) not in SNAPSHOTS_WRITTEN, SNAPSHOTS_WRITTEN)


# ── 3. Pelne pokrycie: snapshot bez fallbacku, tak samo jak dotad ──────────
reset()
HOLDINGS['pid1'] = [
    {'symbol': 'AAPL', 'qty': 10, 'avg_price': 150.0, 'currency': 'USD'},
    {'symbol': 'MSFT', 'qty': 5,  'avg_price': 300.0, 'currency': 'USD'},
]
PRICES.update({'AAPL': 180.0, 'MSFT': 350.0})

server._run_daily_snapshots()
snap = SNAPSHOTS_WRITTEN.get(('pid1', TODAY))
check('pelne pokrycie -> snapshot zapisany normalnie', snap is not None, snap)
if snap:
    expected = 10*180*3.80 + 5*350*3.80
    check('pelne pokrycie -> total z prawdziwych cen (bez fallbacku)',
          abs(snap['total'] - expected) < 0.01,
          f'got={snap["total"]:.2f} expected={expected:.2f}')


# ── 4. Granica tolerancji: dokladnie 20% brakujacych to jeszcze fallback ───
reset()
HOLDINGS['pid1'] = [
    {'symbol': 'AAPL', 'qty': 1, 'avg_price': 150.0, 'currency': 'USD'},
    {'symbol': 'MSFT', 'qty': 1, 'avg_price': 300.0, 'currency': 'USD'},
    {'symbol': 'NVDA', 'qty': 1, 'avg_price': 400.0, 'currency': 'USD'},
    {'symbol': 'META', 'qty': 1, 'avg_price': 500.0, 'currency': 'USD'},
    {'symbol': 'AMZN', 'qty': 1, 'avg_price': 100.0, 'currency': 'USD'},
]
PRICES.update({'AAPL': 180.0, 'MSFT': 350.0, 'NVDA': 500.0, 'META': 550.0})

server._run_daily_snapshots()
check('ratio dokladnie 20% -> snapshot zapisany',
      ('pid1', TODAY) in SNAPSHOTS_WRITTEN, SNAPSHOTS_WRITTEN)


# ── 5. Regresja 29.07.2026: PARTIAL bral avgPrice zamiast ostatniej znanej ceny.
#      Cache trzyma cene z dnia poprzedniego — fallback musi jej uzyc, nie kosztu.
reset()
HOLDINGS['pid1'] = [
    {'symbol': 'AAPL', 'qty': 10, 'avg_price': 100.0, 'currency': 'USD'},  # +80% niereal.
    {'symbol': 'MSFT', 'qty': 5,  'avg_price': 200.0, 'currency': 'USD'},  # +75% niereal.
    {'symbol': 'NVDA', 'qty': 8,  'avg_price': 300.0, 'currency': 'USD'},  # +67% niereal.
    {'symbol': 'META', 'qty': 3,  'avg_price': 400.0, 'currency': 'USD'},  # +38% niereal.
    {'symbol': 'AMZN', 'qty': 2,  'avg_price': 80.0,  'currency': 'USD'},  # +25% niereal.
]
# vczoraj: pelne pokrycie -> wszystkie ceny w cache
SYMBOL_PRICE_CACHE.update({'AAPL': 180.0, 'MSFT': 350.0, 'NVDA': 500.0, 'META': 550.0, 'AMZN': 100.0})
# dzis: AMZN nie wraca z Yahoo (1/5 = 20% missing, akurat na granicy)
PRICES.update({'AAPL': 180.0, 'MSFT': 350.0, 'NVDA': 500.0, 'META': 550.0})

server._run_daily_snapshots()
snap = SNAPSHOTS_WRITTEN.get(('pid1', TODAY))
check('PARTIAL z cache: snapshot zapisany',
      snap is not None, snap)
if snap:
    # AMZN wziete z cache (100), nie z avgPrice (80)
    expected = (10*180 + 5*350 + 8*500 + 3*550 + 2*100) * 3.80
    with_cost = (10*180 + 5*350 + 8*500 + 3*550 + 2*80)  * 3.80
    check('PARTIAL siega po cache, nie po avgPrice',
          abs(snap['total'] - expected) < 0.01,
          f'got={snap["total"]:.2f} expected_cache={expected:.2f} old_cost={with_cost:.2f}')


# ── 6. Cache pusty (nowy symbol albo TTL) — spadamy na avgPrice, tak jak dotad ─
reset()
CACHE_MAX_AGE_OK = True   # jawnie: cache dziala, ale jest pusty
HOLDINGS['pid1'] = [
    {'symbol': 'AAPL', 'qty': 10, 'avg_price': 150.0, 'currency': 'USD'},
    {'symbol': 'MSFT', 'qty': 5,  'avg_price': 300.0, 'currency': 'USD'},
    {'symbol': 'NVDA', 'qty': 8,  'avg_price': 400.0, 'currency': 'USD'},
    {'symbol': 'META', 'qty': 3,  'avg_price': 500.0, 'currency': 'USD'},
    {'symbol': 'NEWS', 'qty': 1,  'avg_price': 250.0, 'currency': 'USD'},
]
PRICES.update({'AAPL': 180.0, 'MSFT': 350.0, 'NVDA': 500.0, 'META': 550.0})
# NEWS brak w PRICES, brak w cache -> avgPrice

server._run_daily_snapshots()
snap = SNAPSHOTS_WRITTEN.get(('pid1', TODAY))
if snap:
    expected = (10*180 + 5*350 + 8*500 + 3*550 + 1*250) * 3.80
    check('brak w cache -> fallback do avgPrice (stara sciezka)',
          abs(snap['total'] - expected) < 0.01,
          f'got={snap["total"]:.2f} expected={expected:.2f}')


# ── 7. Cache jest zasilany kazdego dnia — po pierwszym udanym batchu bedzie
#      gotowy na nastepny partial. Sprawdzenie sciezki write-through. ─────────
reset()
HOLDINGS['pid1'] = [
    {'symbol': 'AAPL', 'qty': 10, 'avg_price': 150.0, 'currency': 'USD'},
    {'symbol': 'MSFT', 'qty': 5,  'avg_price': 300.0, 'currency': 'USD'},
]
PRICES.update({'AAPL': 180.0, 'MSFT': 350.0})

server._run_daily_snapshots()
check('cache zapelniony po udanym snapshocie (write-through)',
      SYMBOL_PRICE_CACHE == {'AAPL': 180.0, 'MSFT': 350.0},
      SYMBOL_PRICE_CACHE)


# ── 8. Repair: dodane 29.07 + prog 90% zamiast 50% ────────────────────────────
reset()
# Zaslepka DB dla _repair_partial_snapshots_2026 — inny zestaw zapytan
REPAIR_SNAPSHOTS = {}  # (pid, date) -> {'total','invested'}
REPAIR_PIDS = ['pidA']

class RepairCursor:
    def __init__(self, cursor_factory=None):
        self.dict_rows = cursor_factory is _RealDictCursor
        self.rows = []
    def __enter__(self): return self
    def __exit__(self, *a): return False
    def execute(self, sql, params=None):
        s = ' '.join(sql.split())
        p = params or ()
        self.rows = []
        if 'SELECT id FROM portfolio_list' in s:
            self.rows = [{'id': pid} for pid in REPAIR_PIDS]
        elif 'FROM portfolio_snapshots WHERE portfolio_id=%s ORDER BY date' in s:
            pid = p[0]
            self.rows = [
                {'date': d, 'total': v['total'], 'invested': v['invested']}
                for (rpid, d), v in sorted(REPAIR_SNAPSHOTS.items()) if rpid == pid
            ]
        elif 'UPDATE portfolio_snapshots' in s:
            total, invested, pid, date = p
            REPAIR_SNAPSHOTS[(pid, date)] = {'total': float(total), 'invested': float(invested)}
    def fetchall(self): return self.rows

class RepairConn:
    def cursor(self, cursor_factory=None): return RepairCursor(cursor_factory)
    def __enter__(self): return self
    def __exit__(self, *a): return False
    def commit(self): pass
    def close(self): pass

fake_psycopg2.connect = lambda *a, **k: RepairConn()

# Zdrowy 28.07 (17000), zdeflowany 29.07 (13927 = ~82%), zdrowy 30.07 (16300).
REPAIR_SNAPSHOTS[('pidA', '2026-07-28')] = {'total': 17000.0, 'invested': 14395.0}
REPAIR_SNAPSHOTS[('pidA', '2026-07-29')] = {'total': 13927.0, 'invested': 14395.0}
REPAIR_SNAPSHOTS[('pidA', '2026-07-30')] = {'total': 16300.0, 'invested': 14395.0}

server._repair_partial_snapshots_2026()
check('repair nadpisuje 29.07 wartoscia z 28.07 (13927 < 17000*0.9)',
      REPAIR_SNAPSHOTS[('pidA', '2026-07-29')]['total'] == 17000.0,
      REPAIR_SNAPSHOTS[('pidA', '2026-07-29')])

# 30.07 nie jest w TARGETS mimo zdrowej wartosci — nie ruszamy
check('repair nie tyka dat spoza TARGETS',
      REPAIR_SNAPSHOTS[('pidA', '2026-07-30')]['total'] == 16300.0,
      REPAIR_SNAPSHOTS[('pidA', '2026-07-30')])


# ── 9. Repair idempotentny — drugi przebieg nic nie ruszy ─────────────────────
server._repair_partial_snapshots_2026()
check('repair idempotentny (drugi run nie odwraca ani nie dubluje zmian)',
      REPAIR_SNAPSHOTS[('pidA', '2026-07-29')]['total'] == 17000.0,
      REPAIR_SNAPSHOTS[('pidA', '2026-07-29')])


# ── 10. Repair szanuje realny -15% dnia (poza TARGETS) — 27.07 nie ruszony ────
reset()
REPAIR_SNAPSHOTS.clear()
REPAIR_SNAPSHOTS[('pidA', '2026-07-26')] = {'total': 17000.0, 'invested': 14395.0}
REPAIR_SNAPSHOTS[('pidA', '2026-07-27')] = {'total': 14000.0, 'invested': 14395.0}  # realny -18%, ale 27 nie jest w TARGETS
server._repair_partial_snapshots_2026()
check('repair nie tyka 27.07 (nie ma w TARGETS) mimo -18%',
      REPAIR_SNAPSHOTS[('pidA', '2026-07-27')]['total'] == 14000.0,
      REPAIR_SNAPSHOTS[('pidA', '2026-07-27')])


# ── 11. Kapitał własny: scheduler przenosi ostatni znany, nie nadpisuje
#       dzisiejszego zapisu klienta, a bez historii zostawia pusty ────────────
fake_psycopg2.connect = lambda *a, **k: FakeConn()   # sekcje 7–10 podmieniły bazę na RepairConn
reset()
HOLDINGS['pid1'] = [{'symbol': 'AAPL', 'qty': 10, 'avg_price': 150.0, 'currency': 'USD'}]
PRICES.update({'AAPL': 180.0})
YESTERDAY = (datetime.date.today() - datetime.timedelta(days=1)).isoformat()
SNAPSHOTS_WRITTEN[('pid1', '2020-01-01')] = {'total': 1.0, 'invested': 1.0, 'fx_json': None,
                                             'capital': 1.0, 'capital_native': '{"PLN": 1}'}
SNAPSHOTS_WRITTEN[('pid1', YESTERDAY)] = {'total': 6000.0, 'invested': 5700.0, 'fx_json': None,
                                          'capital': 5800.0, 'capital_native': '{"USD": 1500}'}
server._run_daily_snapshots()
snap = SNAPSHOTS_WRITTEN.get(('pid1', TODAY))
check('scheduler przenosi kapitał z ostatniego dnia (nie z najstarszego)',
      snap and snap['capital'] == 5800.0 and snap['capital_native'] == '{"USD": 1500}', snap)

SNAPSHOTS_WRITTEN[('pid1', TODAY)]['capital'] = 6100.0   # klient zapisał dziś po wpłacie
server._run_daily_snapshots()
check('dzisiejszy kapitał od klienta nie jest nadpisywany',
      SNAPSHOTS_WRITTEN[('pid1', TODAY)]['capital'] == 6100.0, SNAPSHOTS_WRITTEN[('pid1', TODAY)])

reset()
HOLDINGS['pid1'] = [{'symbol': 'AAPL', 'qty': 10, 'avg_price': 150.0, 'currency': 'USD'}]
PRICES.update({'AAPL': 180.0})
server._run_daily_snapshots()
check('bez wcześniejszego kapitału — pusty (klient oszacuje)',
      SNAPSHOTS_WRITTEN[('pid1', TODAY)]['capital'] is None, SNAPSHOTS_WRITTEN[('pid1', TODAY)])


# ── 11b. Portfel z samą gotówką: bez zapisu brakowało jej w historii „Wszystkie” ─
reset()
HOLDINGS.update({'pid1': [{'symbol': 'AAPL', 'qty': 1, 'avg_price': 150.0, 'currency': 'USD'}], 'got': [], 'pusty': [], 'posprzedazy': []})
CASH.update({'got': [{'currency': 'PLN', 'amount': 5000}, {'currency': 'EUR', 'amount': 100}], 'pusty': [{'currency': 'PLN', 'amount': 0}],
             'posprzedazy': [{'currency': 'PLN', 'amount': 900}]})
SOLD.add('posprzedazy')
PRICES.update({'AAPL': 180.0})
server._run_daily_snapshots()
got = SNAPSHOTS_WRITTEN.get(('got', TODAY), {})
check('gotówka: wartość i kapitał = wpłaty', abs(got.get('total', 0) - 5430) < 0.01 and abs((got.get('capital') or 0) - 5430) < 0.01 and got.get('invested') == 0, got)
check('pusty portfel i nieznany kapitał — bez zapisu', set(p for p, _ in SNAPSHOTS_WRITTEN) == {'pid1', 'got'}, SNAPSHOTS_WRITTEN.keys())


# ── 12. Demo: wartość = pozycje + gotówka, zysk = wartość − wpłaty, a ostatni dzień
#       zgadza się z dzisiejszym kursem (dawniej wykres na końcu skakał) ──────────
def check_demo(name):
    demo = server._demo_seed_data()
    days, txs = sorted(demo['snapshots']), demo['transactions']
    last, price = days[-1], server._demo_price_at()
    today = datetime.date.today()
    usd = demo['snapshotsFx'][last]['USD']
    fx = {'PLN': 1, 'USD': usd}
    cash = {'PLN': 0, 'USD': 0}
    for x in txs:
        cash[x['currency']] += -x['qty'] * x['price'] if x['type'] == 'BUY' else x['qty'] * x['price'] - x.get('tax', 0)
    check(f'{name}: gotówka z transakcji i bez minusa', all(abs(demo['cash'][c] - v) < 0.01 and v >= 0 for c, v in cash.items()), demo['cash'])
    now = sum(h['qty'] * price(h['symbol'], today) * fx[h['currency']] for h in demo['portfolio']['holdings']) + sum(v * fx[c] for c, v in cash.items())
    check(f'{name}: ostatni dzień = pozycje po dzisiejszym kursie + gotówka', abs(demo['snapshots'][last] - now) < 0.05, (demo['snapshots'][last], now))
    check(f'{name}: 301 dni bez przerwy, od samej wpłaty', len(days) == 301 and demo['snapshots'][days[0]] == demo['snapshotsCapital'][days[0]] == txs[0]['price'], days[:2])
    check(f'{name}: kapitał, koszt i kursy na każdy dzień', all(set(demo[k]) == set(days) for k in ('snapshotsCapital', 'snapshotsCapitalNative', 'snapshotsInvested', 'snapshotsFx')))
    check(f'{name}: identyfikatory przykładu', all(x['id'].startswith('demo-') for x in txs) and len({x['id'] for x in txs}) == len(txs))
    return demo


server._demo_closes.clear()
real_open = server.urllib.request.urlopen
server.urllib.request.urlopen = lambda *a, **k: (_ for _ in ()).throw(OSError('brak sieci'))
check_demo('demo bez źródła')
check('demo bez źródła: następnym razem próbuje znowu', not server._demo_closes)


class _Chart(io.BytesIO):
    def __enter__(self): return self
    def __exit__(self, *a): return False


asked = []
def fake_chart(req, timeout=None):
    asked.append(req.full_url)
    base = 3.6 if 'USDPLN' in req.full_url else 250.0
    stamp = int(datetime.datetime.now(datetime.timezone.utc).replace(hour=9, minute=0, second=0, microsecond=0).timestamp())
    days = [d for d in range(500, -1, -1) if d % 7 not in (1, 2)]
    return _Chart(json.dumps({'chart': {'result': [{'timestamp': [stamp - d * 86400 for d in days], 'indicators': {'quote': [{'close': [None if d == 14 else base * (1 + (500 - d) / 1000) for d in days]}]}}]}}).encode())


server.urllib.request.urlopen = fake_chart
demo = check_demo('demo z notowań')
check('demo z notowań: cena zakupu z tamtego dnia', all(180 < x['price'] < 400 for x in demo['transactions'] if x['type'] == 'BUY'), demo['transactions'])
check('demo z notowań: kursy pobrane raz na dzień', len(asked) == 6, len(asked))
server.urllib.request.urlopen = real_open


# ── Serwer nie działał przez dwie noce: brakujące dni z zamknięć i kursów z tamtych dni ──
reset()
ago = lambda n: (datetime.date.today() - datetime.timedelta(days=n)).isoformat()
HOLDINGS.update({pid: [{'symbol': 'AAPL', 'qty': 10, 'avg_price': 150.0, 'currency': 'USD'}] for pid in ('bez zmian', 'po zakupie', 'nowy', 'zapisany')})
CASH['bez zmian'] = [{'currency': 'PLN', 'amount': 100.0}]
LAST_TRADE.update({'bez zmian': ago(30), 'po zakupie': ago(1), 'nowy': ago(30)})
for n in (7, 6, 5, 4, 1):
    for pid in ('bez zmian', 'po zakupie', 'zapisany'):
        SNAPSHOTS_WRITTEN[(pid, ago(n))] = {'total': 1.0, 'invested': 1.0, 'fx_json': '{}', 'capital': 5000.0, 'capital_native': None}
SNAPSHOTS_WRITTEN[('zapisany', ago(3))] = SNAPSHOTS_WRITTEN[('zapisany', ago(2))] = {'total': 2.0, 'invested': 1.0, 'fx_json': '{}', 'capital': 5000.0, 'capital_native': None}
SNAPSHOTS_WRITTEN[('nowy', ago(1))] = {'total': 1.0, 'invested': 1.0, 'fx_json': '{}', 'capital': 5000.0, 'capital_native': None}
before = dict(SNAPSHOTS_WRITTEN)
d = lambda n: datetime.date.today() - datetime.timedelta(days=n)
real_closes, real_hist, fetched = server._month_closes, server._nbp_historical_rates, []
server._month_closes = lambda sym: (fetched.append(sym), ([(d(4), 200.0), (d(3), 210.0), (d(1), 300.0)], 'USD'))[1]      # dwa dni temu giełda nie działała
server._nbp_historical_rates = lambda dates, currencies: {x: {'PLN': 1.0, 'USD': 4.0 if x == ago(3) else 4.1, 'EUR': 4.3, 'GBP': 5.1} for x in dates}
server._fill_missed_snapshots()
server._fill_missed_snapshots()      # drugi raz: nic nowego
new = {k: v for k, v in SNAPSHOTS_WRITTEN.items() if k not in before}
check('brakujące noce: tylko portfel bez późniejszych zmian i z wcześniejszym zapisem', set(new) == {('bez zmian', ago(3)), ('bez zmian', ago(2))}, sorted(new))
check('brakująca noc: zamknięcie i kurs waluty z tamtego dnia', abs(new[('bez zmian', ago(3))]['total'] - (10 * 210 * 4.0 + 100)) < .01, new)
check('noc w dniu bez sesji: ostatnie zamknięcie', abs(new[('bez zmian', ago(2))]['total'] - (10 * 210 * 4.1 + 100)) < .01 and new[('bez zmian', ago(2))]['capital'] == 5000.0, new)
check('zapisane dni bez zmian, kursy pobrane raz', all(SNAPSHOTS_WRITTEN[k] == v for k, v in before.items()) and fetched == ['AAPL'] and not SYMBOL_PRICE_CACHE, fetched)
server._month_closes, server._nbp_historical_rates = real_closes, real_hist


print()
print('BLEDY: ' + ', '.join(fails) if fails else 'WSZYSTKO OK')
sys.exit(1 if fails else 0)
