"""Alert „Portfel −X% od szczytu” (_state_flow): wypłata i wpłata to nie strata ani zysk."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from server import _state_flow    # noqa: E402

RATES = {'PLN': 1.0, 'USD': 4.0}
PRICES = {'PKO.WA': {'price': 50.0}, 'AAPL': {'price': 200.0}, 'XYZ': None}
START = {'h': {'PKO.WA|PLN': [10, 400], 'AAPL|USD': [5, 700]}, 'c': {'PLN': 1000.0, 'USD': 100.0}}

fails = []
def check(name, holdings, cash, expected, rates=RATES):
    now = {'h': {**START['h'], **holdings}, 'c': {**START['c'], **cash}}
    got = _state_flow(START, now, dict(PRICES), rates)
    if (got is None) != (expected is None) or (got is not None and abs(got - expected) > 0.01):
        fails.append(f'{name}: {got}, oczekiwano {expected}')

check('bez zmian', {}, {}, 0)
check('wypłata dolarów', {}, {'USD': 0.0}, -400)
check('wpłata', {}, {'PLN': 1500.0}, 500)
check('sprzedaż na konto', {'AAPL|USD': [2, 280]}, {'USD': 700.0}, 0)
check('zakup z gotówki', {'PKO.WA|PLN': [20, 900]}, {'PLN': 500.0}, 0)
check('zakup bez ruszania gotówki', {'PKO.WA|PLN': [20, 900]}, {}, 500)
check('usunięta pozycja', {'AAPL|USD': [0, 0]}, {}, -4000)
check('split', {'AAPL|USD': [50, 700.02]}, {}, 0)
check('brak ceny: koszt', {'XYZ|PLN': [3, 90]}, {}, 90)
check('brak kursu waluty', {}, {'USD': 0.0}, None, {'PLN': 1.0})

if fails:
    print('\n'.join(fails))
    sys.exit(1)
print('OK')
