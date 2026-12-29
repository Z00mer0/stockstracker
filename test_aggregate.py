"""Widok „Wszystkie”: brakujący zapis jednego portfela nie może wyglądać jak spadek."""
import server

F = server._filled_snapshot_dates
days = ['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-22']
assert F({'2026-12-18': 1, '2026-12-20': 2}, days, True) == {'2026-12-18': '2026-12-18', '2026-12-19': '2026-12-18', '2026-12-20': '2026-12-20', '2026-12-22': '2026-12-20'}
assert F({'2026-12-19': 1}, days, False) == {'2026-12-19': '2026-12-19'}                       # opróżniony: bez przeciągania
assert '2026-12-22' not in F({'2026-10-01': 1}, days, True) and F({}, days, True) == {}         # za stary zapis, brak zapisów

DATA = {
    'main': {'portfolio': {'holdings': [{'symbol': 'PKO.WA', 'qty': 10, 'avgPrice': 50}]}, 'cash': {'PLN': 23},
             'snapshots': {'2026-12-21': 15000, '2026-12-22': 14818}, 'snapshotsInvested': {'2026-12-21': 16000, '2026-12-22': 16000},
             'snapshotsCapital': {'2026-12-21': 16255, '2026-12-22': 16255}, 'snapshotsCapitalNative': {'2026-12-21': {'PLN': 16255}, '2026-12-22': {'PLN': 16255}}},
    'gotowka': {'portfolio': {'holdings': []}, 'cash': {'PLN': 5000, 'EUR': 100}, 'snapshots': {'2026-12-21': 5430}, 'snapshotsInvested': {'2026-12-21': 0},
                'snapshotsCapital': {'2026-12-21': 5430}, 'snapshotsCapitalNative': {'2026-12-21': {'PLN': 5000, 'EUR': 100}}},
}
server.list_portfolios = lambda u: [{'id': k, 'name': k} for k in DATA]
server.load_portfolio_data = lambda pid, with_tx=True: DATA[pid] if with_tx else {k: v for k, v in DATA[pid].items() if k != 'transactions'}
all_ = server.load_aggregate_data('x')
assert all_['cash'] == {'PLN': 5023, 'EUR': 100}
assert all_['snapshots'] == {'2026-12-21': 20430, '2026-12-22': 20248}, all_['snapshots']        # wcześniej 14818: pozorny spadek o 5612 zł
assert all_['snapshotsInvested']['2026-12-22'] == 16000 and all_['snapshotsCapital']['2026-12-22'] == 21685
assert all_['snapshotsCapitalNative']['2026-12-22'] == {'PLN': 21255, 'EUR': 100}
# Bez transakcji (aplikacja już je ma): reszta bez zmian.
assert server.load_aggregate_data('x', None, False) == {k: v for k, v in all_.items() if k != 'transactions'}
assert server.load_aggregate_data('x', {'main'})['snapshots']['2026-12-22'] == 14818
# Ta sama spółka kupiona w złotych i w dolarach: nie wolno uśrednić 700 zł z 150 $
server._nbp_last_good.update({'PLN': 1.0, 'USD': 4.0})
DATA.clear()
DATA.update(a={'portfolio': {'holdings': [{'symbol': 'AAPL', 'qty': 2, 'avgPrice': 700, 'currency': 'PLN'}]}}, b={'portfolio': {'holdings': [{'symbol': 'AAPL', 'qty': 2, 'avgPrice': 150, 'currency': 'USD'}]}})
aapl, = server.load_aggregate_data('x')['portfolio']['holdings']
assert (aapl['qty'], aapl['currency'], aapl['avgPrice']) == (4, 'PLN', 650) and aapl['costLots'] == [{'qty': 2, 'avgPrice': 700, 'currency': 'PLN'}, {'qty': 2, 'avgPrice': 150, 'currency': 'USD'}], aapl
# Notowanie w dolarach, pozycja w złotych (nocny zapis, widżet, alerty)
server._QUOTE_CCY['AAPL'] = 'USD'
assert server._price_in('AAPL', 200.0, 'PLN', {'PLN': 1.0, 'USD': 4.0}) == 800 and server._price_in('AAPL', 200.0, 'USD', {'USD': 4.0}) == 200
assert server._price_in('PKO.WA', 60.0, 'PLN', {'PLN': 1.0}) == 60
print('OK test_aggregate')
