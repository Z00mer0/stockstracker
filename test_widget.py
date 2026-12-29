"""Widget na iPhone'a: podsumowanie portfela (wartość, zmiana dnia, ruchy)."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import server                                    # noqa: E402

fails = []
def check(cond, msg):
    if not cond:
        fails.append(msg)

rates = {'PLN': 1.0, 'USD': 4.0}
holdings = [
    ('CDR.WA', 10, 'PLN', 300), ('CDR.WA', 5, 'PLN', 260),     # dwa portfele → jedna pozycja
    ('AAPL', 2, 'USD', 150),
    ('XYZ.WA', 4, 'PLN', 50),                                  # bez notowania → po średniej
    ('OLD', 0, 'PLN', 10),                                     # sprzedana
]
quotes = {'CDR.WA': {'price': 250.0, 'changePct': 2.0, 'marketTime': 1798000000}, 'AAPL': {'price': 200.0, 'changePct': -1.0}, 'XYZ.WA': None}
s = server._widget_summary_from(holdings, [('PLN', 1000), ('USD', 50)], quotes, rates)
# 15 × 250 + 2 × 200 × 4 + 4 × 50 + 1000 + 50 × 4 = 3750 + 1600 + 200 + 1000 + 200
check(s['value'] == 6750.0, f"wartość: {s['value']}")
d_cdr = 3750 - 3750 / 1.02
d_aapl = 1600 - 1600 / 0.99
check(abs(s['dayChange'] - round(d_cdr + d_aapl, 2)) < 0.011, f"zmiana dnia: {s['dayChange']}")
check(abs(s['dayChangePct'] - round((d_cdr + d_aapl) / (6750 - d_cdr - d_aapl) * 100, 2)) < 0.011, f"zmiana %: {s['dayChangePct']}")
check([m['symbol'] for m in s['movers']] == ['CDR.WA', 'AAPL'], f"ruchy: {s['movers']}")
check([m['time'] for m in s['movers']] == [1798000000, None], f"czas transakcji: {s['movers']}")
check(s['partial'] is True and s['positions'] == 3, f"partial/positions: {s}")

# Lista spółek (?holdings=1): od największej, zysk od zakupu w walucie pozycji, udział z gotówką
hold = {i['symbol']: i for i in s['holdings']}
check([i['symbol'] for i in s['holdings']] == ['CDR.WA', 'AAPL', 'XYZ.WA'], f"kolejność spółek: {s['holdings']}")
check(hold['CDR.WA'] == {'symbol': 'CDR.WA', 'currency': 'PLN', 'qty': 15, 'price': 250.0, 'value': 3750.0, 'gain': -550.0,
                         'gainPct': round(-550 / 4300 * 100, 2), 'changePct': 2.0, 'change': round(d_cdr, 2), 'weight': 55.6}, f"CDR: {hold['CDR.WA']}")
check(hold['AAPL']['gain'] == 100.0 and hold['AAPL']['gainPct'] == 33.33 and hold['AAPL']['value'] == 1600.0, f"AAPL: {hold['AAPL']}")
check(hold['XYZ.WA'] == {'symbol': 'XYZ.WA', 'currency': 'PLN', 'qty': 4, 'value': 200.0, 'weight': 3.0}, f"bez notowania: {hold['XYZ.WA']}")

s2 = server._widget_summary_from([], [], {}, rates)
check(s2['value'] == 0 and s2['dayChangePct'] is None and s2['movers'] == [], f'pusty: {s2}')

check(server._widget_user('Bearer mfw_abc') is None, 'za krótki klucz')
check(server._widget_user('Token mfw_' + 'a' * 30) is None, 'zły schemat')
check(server._widget_token_hash('x') == server._widget_token_hash('x') != server._widget_token_hash('y'), 'skrót')

# Zysk dnia w zł: osobno najlepsze i najgorsze
check([m['symbol'] for m in s['gainers']] == ['CDR.WA'] and [m['symbol'] for m in s['losers']] == ['AAPL'], f"zarobiło/straciło: {s['gainers']} {s['losers']}")

# Historia: dwa portfele, dzień bez zapisu jednego z nich (ostatnia wartość), kapitał
import datetime as dt
D = dt.date
today = D(2026, 12, 17)
snaps = [
    ('A', D(2025, 12, 31), 10000, 9000), ('B', D(2025, 12, 31), 5000, 5000),
    ('A', D(2026, 11, 17), 11000, 9500), ('B', D(2026, 11, 17), 5200, 5000),
    ('A', D(2026, 12, 10), 11500, 9500),                                   # B bez zapisu → 5200
    ('A', D(2026, 12, 16), 12000, 10500), ('B', D(2026, 12, 16), 5300, 5000),
    ('A', D(2026, 12, 17), 99999, 99999),                                  # dzisiejszy zapis pomijany
]
h = server._widget_history(snaps, today, value_now=17600)
check(h['chart'] == [16200.0, 16700.0, 17300.0, 17600.0], f"wykres: {h['chart']}")
# kapitał teraz 15500: zysk całkowity 2100, % od kapitału
check(h['totalGain'] == {'gain': 2100.0, 'pct': round(2100 / 15500 * 100, 2)}, f"zysk całkowity: {h['totalGain']}")
# 30 dni (od 17.11): (17600−15500) − (16200−14500) = 400; baza 16200 + 1000
check(h['change30'] == {'gain': 400.0, 'pct': round(400 / 17200 * 100, 2)}, f"30 dni: {h['change30']}")
# od początku roku (31.12.2025): (2100) − (15000−14000) = 1100; baza 15000 + 1500
check(h['ytd'] == {'gain': 1100.0, 'pct': round(1100 / 16500 * 100, 2)}, f"ytd: {h['ytd']}")
# cały majątek: obligacje i inne aktywa dochodzą do wykresu, zyski bez zmian
hx = server._widget_history(snaps, today, value_now=17600, extra=lambda d: 1000 if d >= D(2026, 12, 10) else 0)
check(hx['chart'] == [16200.0, 17700.0, 18300.0, 18600.0] and hx['totalGain'] == h['totalGain'] and hx['ytd'] == h['ytd'], f"cały majątek: {hx}")
# wypłata: procent od największej kwoty, która pracowała, a nie od tego, co zostało
hw = server._widget_history([('A', D(2026, 1, 5), 1000, 1000), ('A', D(2026, 6, 1), 10200, 10000), ('A', D(2026, 12, 16), 1200, 1000)], today, 1200)
check(hw['totalGain'] == {'gain': 200.0, 'pct': 2.0}, f"po wypłacie: {hw['totalGain']}")
# bez kapitału: wykres i zmiana wartości (oznaczona raw), bez zysków
h2 = server._widget_history([('A', D(2026, 11, 20), 1000, None), ('A', D(2026, 12, 16), 1100, None)], today, 1210)
check(h2['totalGain'] is None and h2['ytd'] is None and h2['change30'] == {'gain': 210.0, 'pct': 21.0, 'raw': True}, f"bez kapitału: {h2}")
# Nowe konto z samą gotówką nie kasuje wykresu i nie jest zyskiem
cash_only = server._widget_history(snaps + [('GOT', D(2026, 12, 16), 5000, 5000)], today, value_now=22600)
check(len(cash_only['chart']) == len(h['chart']) and all(cash_only[k]['gain'] == h[k]['gain'] for k in ('totalGain', 'change30', 'ytd')), f'konto gotówkowe: {cash_only}')
check(server._widget_history([], today, 100) == {'chart': [], 'change30': None, 'totalGain': None, 'ytd': None}, 'bez historii')

# Portfel w USD (?currency=portfolio): wartość po kursie dnia, wpłaty po kursie z dnia wpłaty
usd = [
    ('U', D(2025, 12, 31), 4000, 4000, '{"USD": 4.0}', '{"USD": 1000}'),
    ('U', D(2026, 11, 17), 3960, 4000, '{"USD": 3.6}', '{"USD": 1000}'),
    ('U', D(2026, 12, 16), 5550, 5850, '{"USD": 3.7}', '{"USD": 1500}'),     # wpłata 500 USD po 3,7
]
conv = server._widget_snapshots_in(usd[::-1], 'USD', {'PLN': 1.0, 'USD': 3.5})
check([(round(v, 6), c) for _, _, v, c in conv] == [(1000, 1000), (1100, 1000), (1500, 1500)], f'zapisy w USD: {conv}')
hu = server._widget_history(conv, today, value_now=1650)
# w dolarach zysk jest, choć w złotych spadek dolara zjadł go w całości (1650 × 3,5 − 5850 < 0)
check(hu['chart'] == [1100.0, 1500.0, 1650.0] and hu['totalGain'] == {'gain': 150.0, 'pct': 10.0}, f'zysk w USD: {hu}')
check(hu['ytd'] == {'gain': 150.0, 'pct': 10.0} and hu['change30']['gain'] == 50.0, f'okresy w USD: {hu}')
# gotówka w PLN na koncie w USD: sam ruch kursu nie jest wpłatą; brak kursu dnia → ostatni znany; brak kapitału → None
mix = server._widget_snapshots_in([('U', D(2026, 1, 1), 800, 800, '{"USD": 4.0}', '{"PLN": 400, "USD": 100}'),
                                   ('U', D(2026, 1, 2), 800, 800, None, '{"PLN": 400, "USD": 100}'),
                                   ('U', D(2026, 1, 3), 900, None, '{"USD": 3.0}', None)], 'USD', {'PLN': 1.0, 'USD': 3.0})
check([r[2:] for r in mix] == [(200.0, 200.0), (200.0, 200.0), (300.0, None)], f'mieszane: {mix}')

# Cała odpowiedź: portfel w swojej walucie, wszystkie razem i bez parametru dalej w złotych
class _Cur:
    def __enter__(self): return self
    def __exit__(self, *a): pass
    def cursor(self): return self
    def execute(self, sql, args=()):
        day = dt.date.today()
        rows = [('U', day - dt.timedelta(days=2), 4000, 4000, '{"USD": 4.0}', '{"USD": 1000}')]
        self.rows = ([('U', 'Dolarowy', 'USD'), ('Z', 'Polski', 'PLN')] if 'portfolio_list' in sql
                     else [('AAPL', 5, 'USD', 150)] if 'portfolio_holdings' in sql
                     else [('USD', 100), ('PLN', 350)] if 'portfolio_cash' in sql
                     else (rows if 'fx_json' in sql else [r[:4] for r in rows]) if 'portfolio_snapshots' in sql
                     else [(False,)])
    def fetchall(self): return self.rows
    def fetchone(self): return self.rows[0]
server._conn = _Cur
server._prefill_quotes = lambda syms, out: out.update(AAPL={'price': 200.0, 'changePct': 1.0})
server._widget_market = lambda: []
nbp = {'PLN': 1.0, 'USD': 3.5}
server._nbp_rates = lambda: dict(nbp)
server._live_fx = lambda: {}
u = server._widget_summary('ja', 'Dolarowy', True)
z = server._widget_summary('ja', 'Dolarowy')
check(u['currency'] == 'USD' and u['value'] == 1200.0 and u['dayChange'] == round(1000 - 1000 / 1.01, 2), f"USD: {u}")
check(u['holdings'][0]['value'] == 1000.0 and u['totalGain'] == {'gain': 200.0, 'pct': 20.0}, f"USD zysk: {u}")
check(z['currency'] == 'PLN' and z['value'] == 4200.0 and z['totalGain'] == {'gain': 200.0, 'pct': 5.0}, f"PLN: {z}")
check(z['dayChangePct'] == u['dayChangePct'] and z['holdings'][0]['weight'] == u['holdings'][0]['weight'], 'procent dnia i udziały bez zmian')
check(server._widget_summary('ja', '', True)['currency'] == 'PLN' and server._widget_summary('ja', 'Polski', True)['currency'] == 'PLN', 'wszystkie i portfel w PLN')
server._WIDGET_CACHE.clear(); del nbp['USD']
check(server._widget_summary('ja', 'Dolarowy', True)['currency'] == 'PLN', 'bez kursu USD kwoty w złotych')

# Wybór portfela: id, nazwa bez wielkości liter, pusty = wszystkie, brak = KeyError
pf = [('p1', 'XTB'), ('p2', 'IKE mBank')]
check(server._widget_pick_portfolio(pf, '') is None, 'wszystkie')
check(server._widget_pick_portfolio(pf, 'p2') == ('p2', 'IKE mBank'), 'po id')
check(server._widget_pick_portfolio(pf, '  ike MBANK ') == ('p2', 'IKE mBank'), 'po nazwie')
try:
    server._widget_pick_portfolio(pf, 'Revolut'); fails.append('brak portfela')
except KeyError:
    pass

if fails:
    print('FAIL:'); [print(' -', f) for f in fails]; sys.exit(1)
print('OK test_widget')
