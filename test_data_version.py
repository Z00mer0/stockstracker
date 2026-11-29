"""Wersja danych portfela: zapis oparty na starszym odczycie jest odrzucany.

Każdy zapis niesie cały portfel. Bez kontroli wersji karta albo urządzenie
ze starszymi danymi nadpisywało zmiany zrobione w międzyczasie. Test w trybie
plikowym (bez bazy) — w bazie ta sama logika pod blokadą wiersza portfela.
"""
import os
import sys
from pathlib import Path

os.environ.pop('DATABASE_URL', None)
sys.path.insert(0, str(Path(__file__).parent))
import server                                    # noqa: E402

PID = 'f' * 24


def data(symbol):
    return {'portfolio': {'holdings': [{'symbol': symbol, 'qty': 1, 'avgPrice': 1, 'currency': 'PLN'}]},
            'transactions': [], 'cash': {}}


def test_wersje():
    f = server.BASE / f'pdata_{PID}.json'
    try:
        assert server.get_data_version(PID) == 0
        assert server.save_portfolio_data(PID, data('A')) == 1           # bez kontroli (stara aplikacja)
        assert server.save_portfolio_data(PID, data('B'), 1) == 2        # oparty na aktualnej wersji
        assert server.get_data_version(PID) == 2
        try:
            server.save_portfolio_data(PID, data('C'), 1)                # oparty na starszej
            raise AssertionError('zapis na starszej wersji przeszedł')
        except server.VersionConflict:
            pass
        assert server.load_portfolio_data(PID)['portfolio']['holdings'][0]['symbol'] == 'B'
        # _version z odczytu w danych klienta nie nadpisuje licznika
        assert server.save_portfolio_data(PID, {**data('D'), '_version': 0}, 2) == 3
    finally:
        if f.exists():
            f.unlink()


if __name__ == '__main__':
    test_wersje()
    print('WSZYSTKO OK')
