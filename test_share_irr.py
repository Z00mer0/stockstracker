"""IRR publicznego portfela (/s/:token): przepływy z transakcji.

Wcześniej liczone były tylko typy dokładnie „BUY"/„SELL"/„DIV" — dywidendy
z importu brokera („DIVIDEND", małe litery) wypadały, a dywidenda bez ilości
(qty=None) była pomijana, choć aplikacja liczy ją jako 1 × kwota.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import server                                    # noqa: E402

FX = {'PLN': 1.0, 'USD': 4.0}


def test_typy_i_waluty():
    txs = [
        {'type': 'BUY', 'qty': 10, 'price': 100, 'currency': 'PLN', 'date': '2025-01-02'},
        {'type': 'buy', 'qty': 1, 'price': 50, 'currency': 'USD', 'date': '2025-02-01'},
        {'type': 'SELL', 'qty': 2, 'price': 120, 'currency': 'PLN', 'date': '2025-06-01'},
        {'type': 'DIVIDEND', 'qty': 8, 'price': 3, 'currency': 'PLN', 'date': '2025-07-01'},
        {'type': 'div', 'qty': None, 'price': 5, 'currency': 'USD', 'date': '2025-08-01'},
        {'type': 'CASH', 'qty': 1, 'price': 1000, 'currency': 'PLN', 'date': '2025-01-01'},
        {'type': 'BUY', 'qty': 1, 'price': 100, 'fee': 2, 'currency': 'PLN', 'date': '2025-09-01', 'symbol': 'F'},
        {'type': 'DIV', 'qty': 1, 'price': 10, 'tax': 1.9, 'currency': 'PLN', 'date': '2025-09-02', 'symbol': 'F'},
        {'type': 'BUY', 'qty': 0, 'price': 10, 'currency': 'PLN', 'date': '2025-03-01'},
    ]
    assert server._share_cashflows(txs, FX) == [
        (-1000.0, '2025-01-02'),
        (-200.0, '2025-02-01'),
        (240.0, '2025-06-01'),
        (24.0, '2025-07-01'),
        (20.0, '2025-08-01'),
        (-102.0, '2025-09-01'),
        (8.1, '2025-09-02'),
    ]


def test_xirr_dokladnie_10_procent():
    # 1000 zł na rok, na koniec 1100 zł (rok nieprzestępny: 365 dni) → 10%
    cfs = [(-1000.0, '2025-01-01'), (1100.0, '2026-01-01')]
    assert abs(server._xirr(cfs) - 0.10) < 1e-6


def test_niepelna_historia():
    b = lambda typ, sym, qty, date, **k: {'type': typ, 'symbol': sym, 'qty': qty, 'price': 1, 'date': date, **k}
    txs = [b('BUY', 'A', 10, '2025-01-01'), b('SPLIT', 'A', None, '2025-06-01', ratio=2), b('SELL', 'A', 5, '2025-07-01'),
           b('SELL', 'B', 5, '2025-01-01'), b('BUY', 'C', 1, '2025-01-01')]
    assert server._incomplete_history(txs, [{'symbol': 'A', 'qty': 15}, {'symbol': 'C', 'qty': 4}, {'symbol': 'D', 'qty': 1}]) == {'B', 'C', 'D'}


def test_cfd_poza_przeplywami():
    # CFD: kurs razy ilość kontraktów to nie zapłacona kwota, a pozycji w akcjach nie zmienia.
    cfd = lambda typ, price, date: {'type': typ, 'kind': 'cfd', 'symbol': 'ABC.WA', 'qty': 5, 'price': price, 'currency': 'PLN', 'date': date}
    txs = [cfd('BUY', 50, '2025-01-02'), {'type': 'BUY', 'symbol': 'ABC.WA', 'qty': 10, 'price': 100, 'currency': 'PLN', 'date': '2025-02-03'}]
    assert server._share_cashflows(txs + [cfd('SELL', 40, '2025-06-10')], FX) == [(-1000.0, '2025-02-03')]
    assert server._incomplete_history(txs, [{'symbol': 'ABC.WA', 'qty': 10}]) == set()


def test_kursy_z_dni():
    # Dolar po 3 zł przy zakupie, dziś po 4: w złotych +33% z samej waluty, w portfelu dolarowym 0%.
    class Cur:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def cursor(self): return self
        def execute(self, *a): pass
        def fetchall(self): return [('USD', '2025-01-02', 3.0), ('USD', '2025-03-03', 3.5)]
    server.DATABASE_URL, server._conn = 'x', Cur
    txs = [{'type': 'BUY', 'symbol': 'AAPL', 'qty': 1, 'price': 100, 'currency': 'USD', 'date': '2025-01-02'},
           {'type': 'SPLIT', 'symbol': 'AAPL', 'ratio': 2, 'date': '2025-02-01'},
           {'type': 'SELL', 'symbol': 'AAPL', 'qty': 1, 'price': 60, 'currency': 'USD', 'date': '2025-02-10'},
           {'type': 'BUY', 'symbol': 'AAPL', 'qty': 1, 'price': 50, 'currency': 'USD', 'date': '2025-03-03'},
           {'type': 'BUY', 'symbol': 'PKO.WA', 'qty': 1, 'price': 30, 'currency': 'PLN', 'date': '2025-01-02'}]
    pln = server._rates_by_day(txs, 'PLN', FX)
    assert server._purchase_rates(txs, pln)[('AAPL', 'USD')] == 3.25
    usd = server._rates_by_day(txs, 'USD', FX)
    got = server._purchase_rates(txs, usd)
    assert got[('AAPL', 'USD')] == 4.0 and abs(got[('PKO.WA', 'PLN')] - 4 / 3) < 1e-9
    assert server._share_cashflows(txs[:1], FX, pln) == [(-300.0, '2025-01-02')]
    assert pln('EUR', '2025-01-02') == 1.0 and pln('USD', '2024-01-01') == 4.0      # brak kursu → dzisiejszy


if __name__ == '__main__':
    test_kursy_z_dni()
    test_typy_i_waluty()
    test_niepelna_historia()
    test_cfd_poza_przeplywami()
    test_xirr_dokladnie_10_procent()
    print('WSZYSTKO OK')
