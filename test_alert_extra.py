"""Nowe powiadomienia: wyniki kwartalne jutro, koncentracja portfela, wykup obligacji;
notowania z Londynu w pensach."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import server                                    # noqa: E402


def test_wyniki_tylko_posiadane_spolki_z_usa():
    events = [{'symbol': 'AAPL', 'hour': 'amc'}, {'symbol': 'PKO', 'hour': 'bmo'}, {'symbol': 'MSFT', 'hour': ''}]
    held = ['AAPL', 'PKO.WA', 'NVDA']
    # PKO z kalendarza USA to nie PKO.WA z GPW
    assert server._earnings_for_held(events, held) == [{'symbol': 'AAPL', 'hour': 'amc'}]
    assert server._earnings_for_held(events, []) == []


def test_koncentracja():
    values = {'NVDA': 6000.0, 'PKO.WA': 2000.0, 'CDR.WA': 1000.0}
    # gotówka 1000 → razem 10 000; NVDA 60%, PKO 20%
    assert server._concentrated(values, 1000.0, 25) == [('NVDA', 60.0)]
    assert server._concentrated(values, 1000.0, 20) == [('NVDA', 60.0), ('PKO.WA', 20.0)]
    # jedna pozycja w portfelu to zawsze 100% — bez alarmu
    assert server._concentrated({'NVDA': 5000.0}, 0.0, 25) == []
    assert server._concentrated({}, 0.0, 25) == []


def test_sprawdzenia_nie_nakladaja_sie():
    """Serwer sprawdza co 10 minut, a GitHub od czasu do czasu — dwa naraz wysłałyby to samo."""
    calls, orig = [], server._run_push_checks
    server._run_push_checks = lambda: calls.append(server._push_checks_once()) or {'users': 1}
    try:
        assert server._push_checks_once() == {'users': 1} and calls == [{'busy': True}]
        assert server._push_checks_once() == {'users': 1}          # blokada zwolniona
    finally:
        server._run_push_checks = orig


def test_raporty_espi_blad_kroku_nie_zatrzymuje_powiadomien():
    def fail():
        raise OSError('GPW nie odpowiada')
    names = ('_gpw_isins', '_refresh_reports', '_load_new_statements', '_run_espi_pushes')
    orig = {n: getattr(server, n) for n in names}
    try:
        server._gpw_isins, server._refresh_reports, server._load_new_statements = dict, fail, fail
        server._run_espi_pushes = lambda: {'users': 1, 'reports': 3, 'found': 1, 'sent': 1}
        server._espi_round()
        assert server._ESPI_STATUS['errors'] == ['OSError', 'OSError'] and server._ESPI_STATUS['sent'] == 1, server._ESPI_STATUS
    finally:
        for n, fn in orig.items():
            setattr(server, n, fn)


def test_jak_dlugo_ufac_sprawozdaniom():
    import datetime
    ago = lambda days: (datetime.date.today() - datetime.timedelta(days=days)).isoformat()
    fin = lambda days, period='quarterly', **k: {'period': period, 'periods': [{'date': ago(days), **k}, {'date': ago(days + 91)}]}
    assert server._financials_days(fin(85)) == 14
    assert server._financials_days(fin(176)) == 2                  # Allegro: źródło chwilowo bez trzeciego kwartału
    assert server._financials_days(fin(300, 'annual')) == 14
    assert server._financials_days(fin(85, espi=True)) == 3 and server._financials_days({}) == 14


def test_wykup_obligacji():
    m = server._bond_maturity
    assert m({'type': 'EDO', 'purchaseDate': '2016-12-23'}) == '2026-12-23'
    assert m({'type': 'OTS', 'purchaseDate': '2026-11-30'}) == '2027-02-28'
    assert m({'type': 'ROR', 'purchaseDate': '2025-12-31'}) == '2026-12-31'
    assert m({'type': 'CORP', 'purchaseDate': '2025-01-01', 'maturityDate': '2026-12-23'}) == '2026-12-23'
    # zepsute albo niepełne wpisy pomijamy, nie wywracają powiadomień
    for bad in ({}, {'type': 'EDO'}, {'type': 'XYZ', 'purchaseDate': '2020-01-01'}, {'type': 'CORP', 'maturityDate': ''}, None):
        assert m(bad) is None
    bonds = [{'type': 'EDO', 'name': 'EDO1226', 'purchaseDate': '2016-12-23'}, {'type': 'EDO', 'name': 'EDO1226', 'purchaseDate': '2016-12-23'},
             {'type': 'EDO', 'name': 'WYKUPIONA', 'purchaseDate': '2016-12-23', 'closed': {'date': '2026-01-05', 'amount': 1}},
             {'type': 'COI', 'name': 'COI1226', 'purchaseDate': '2022-12-24'}]
    assert server._bonds_maturing(bonds, '2026-12-23') == ['EDO1226']


def test_te_same_okresy_co_w_aplikacji():
    import re
    js = (Path(__file__).parent / 'frontend-react/src/services/bondService.js').read_text()
    assert {k: int(v) for k, v in re.findall(r'^  ([A-Z]{3}): \{ months: (\d+)', js, re.M)} == {k: v[0] for k, v in server.outside_assets.BOND_TYPES.items()}


def test_pensy_z_londynu_w_funtach():
    q = server._quote_from_entry({'quote': {'regularMarketPrice': 450.0, 'fiftyTwoWeekHigh': 500.0,
                                            'fiftyTwoWeekLow': 400.0, 'currency': 'GBp'}})
    assert (q['price'], q['high52'], q['low52'], q['currency']) == (4.5, 5.0, 4.0, 'GBP')
    usd = server._quote_from_entry({'quote': {'regularMarketPrice': 550.3, 'currency': 'USD'}})
    assert (usd['price'], usd['currency']) == (550.3, 'USD')


if __name__ == '__main__':
    for name, fn in list(globals().items()):
        if name.startswith('test_'):
            fn()
            print('OK', name)
