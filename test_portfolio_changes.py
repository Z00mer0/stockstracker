"""Historia zmian portfela (_portfolio_changes): co trafia do wpisu, a co nie."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from server import _portfolio_changes as diff    # noqa: E402

fails = []
def check(cond, msg):
    if not cond:
        fails.append(msg)

tx = {'id': 'a', 'type': 'BUY', 'symbol': 'PKO.WA', 'qty': 10.0, 'price': 50.0, 'currency': 'PLN', 'date': '2026-01-02', 'note': None}
old = {'transactions': [tx], 'portfolio': {'holdings': [{'symbol': 'PKO.WA', 'qty': 10.0, 'avgPrice': 50.0, 'currency': 'PLN'}]}, 'cash': {'PLN': 100.0},
       'snapshots': {'2026-01-02': 500}}

check(diff(old, {**old, 'snapshots': {'2026-01-03': 510}}) is None, 'sama wartość dnia nie jest zmianą')
check(diff(old, {**old, 'transactions': [{**tx, 'qty': 10, 'note': ''}]}) is None, 'inny zapis tej samej liczby / pusta notatka')

sell = {'id': 'b', 'type': 'SELL', 'symbol': 'PKO.WA', 'qty': 10, 'price': 60, 'currency': 'PLN', 'date': '2026-02-01'}
r = diff(old, {**old, 'transactions': [tx, sell], 'portfolio': {'holdings': []}, 'cash': {'PLN': 700}})
check([(i['kind'], i['op']) for i in r['items']] == [('tx', 'add')], f'skutki transakcji (pozycja, gotówka) bez osobnych wpisów: {r}')

r = diff(old, {**old, 'transactions': [{**tx, 'price': 55}]})
check(r['items'][0]['op'] == 'edit' and r['items'][0]['was'] == {'price': 50.0} and r['items'][0]['item']['price'] == 55, f'edycja: {r}')
check(diff(old, {**old, 'transactions': []})['items'][0]['op'] == 'remove', 'usunięcie')

r = diff(old, {**old, 'portfolio': {'holdings': []}, 'cash': {'PLN': 150}})
check([(i['kind'], i['op']) for i in r['items']] == [('holding', 'remove'), ('cash', 'edit')], f'ręczna zmiana pozycji i gotówki: {r}')

b = {'id': 'x', 'name': 'EDO', 'type': 'EDO', 'count': 5}
r = diff({'bonds': [b]}, {'bonds': [{**b, 'closed': {'date': '2026-05-05', 'amount': 600}}]})
check(r['items'][0]['op'] == 'edit' and r['items'][0]['item']['closedOn'] == '2026-05-05' and r['items'][0]['was'] == {'closedOn': None}, f'wykup: {r}')

r = diff({}, {'transactions': [{**tx, 'id': str(i)} for i in range(100)]})
check(len(r['items']) == 30 and r['more'] == 70, 'duży import przycięty')
check(diff({'transactions': [None, {'type': 'BUY'}]}, {'cash': {'PLN': None}}) is None, 'zepsute wiersze nie wywracają zapisu')

if fails:
    print('FAIL:'); [print(' -', f) for f in fails]; sys.exit(1)
print('OK test_portfolio_changes')
