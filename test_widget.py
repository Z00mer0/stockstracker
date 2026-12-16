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
quotes = {'CDR.WA': {'price': 250.0, 'changePct': 2.0}, 'AAPL': {'price': 200.0, 'changePct': -1.0}, 'XYZ.WA': None}
s = server._widget_summary_from(holdings, [('PLN', 1000), ('USD', 50)], quotes, rates)
# 15 × 250 + 2 × 200 × 4 + 4 × 50 + 1000 + 50 × 4 = 3750 + 1600 + 200 + 1000 + 200
check(s['value'] == 6750.0, f"wartość: {s['value']}")
d_cdr = 3750 - 3750 / 1.02
d_aapl = 1600 - 1600 / 0.99
check(abs(s['dayChange'] - round(d_cdr + d_aapl, 2)) < 0.011, f"zmiana dnia: {s['dayChange']}")
check(abs(s['dayChangePct'] - round((d_cdr + d_aapl) / (6750 - d_cdr - d_aapl) * 100, 2)) < 0.011, f"zmiana %: {s['dayChangePct']}")
check([m['symbol'] for m in s['movers']] == ['CDR.WA', 'AAPL'], f"ruchy: {s['movers']}")
check(s['partial'] is True and s['positions'] == 3, f"partial/positions: {s}")

s2 = server._widget_summary_from([], [], {}, rates)
check(s2['value'] == 0 and s2['dayChangePct'] is None and s2['movers'] == [], f'pusty: {s2}')

check(server._widget_user('Bearer mfw_abc') is None, 'za krótki klucz')
check(server._widget_user('Token mfw_' + 'a' * 30) is None, 'zły schemat')
check(server._widget_token_hash('x') == server._widget_token_hash('x') != server._widget_token_hash('y'), 'skrót')

if fails:
    print('FAIL:'); [print(' -', f) for f in fails]; sys.exit(1)
print('OK test_widget')
