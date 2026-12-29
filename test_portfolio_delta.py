"""Zapis samych zmian w portfelu: wynik ma być taki, jak po wysłaniu całości."""
import copy
import os
import sys
from pathlib import Path

os.environ.pop('DATABASE_URL', None)
sys.path.insert(0, str(Path(__file__).parent))
import portfolio_delta as d                      # noqa: E402
import server                                    # noqa: E402

A, B = {'id': 'a', 'type': 'BUY', 'price': 1}, {'id': 'b', 'type': 'BUY', 'price': 2}
STORED = {'portfolio': {'holdings': [{'symbol': 'X'}]}, 'transactions': [A, B], 'cash': {'PLN': 1}, 'snapshots': {'2026-01-01': 5}, 'bonds': [], '_version': 3}


def raises(kind, body, stored=STORED):
    try:
        d.expand(stored, body)
    except kind:
        return True
    return False


def test_expand():
    before = copy.deepcopy(STORED)
    out = d.expand({k: v for k, v in STORED.items() if k != 'transactions'}, {'keep': ['portfolio', 'transactions', 'snapshots', 'bonds'], 'cash': {'PLN': 9}})
    assert out == {'portfolio': STORED['portfolio'], 'cash': {'PLN': 9}, 'snapshots': {'2026-01-01': 5}, 'bonds': []}      # bez transakcji
    a2, c = {**A, 'price': 7}, {'id': 'c', 'type': 'SELL'}
    out = d.expand(STORED, {'keep': ['portfolio', 'cash'], 'txSet': [a2, c], 'txDel': ['b']})
    assert out['transactions'] == [a2, c] and 'snapshots' not in out
    assert STORED == before
    assert d.changed_rows([A, B], [a2, c, ]) == ([a2, c], ['b'])
    assert d.changed_rows([A, B], [B, dict(A)]) == ([], [])


def test_odmowy():
    assert raises(d.Stale, {'keep': ['portfolio'], 'txDel': ['nie-ma']})
    for bad in ({'keep': ['hasło']}, {'keep': 'x'}, {'keep': ['portfolio', 'transactions'], 'txSet': [A]}, {'keep': ['portfolio'], 'txSet': [{'price': 1}]},
                {'keep': ['portfolio'], 'txDel': [1]}, {'keep': ['transactions']}, {'keep': ['transactions'], 'portfolio': {'holdings': None}}):
        assert raises(ValueError, bad), bad


def test_zapis_bez_transakcji_ich_nie_kasuje():
    pid = 'e' * 24
    f = server.BASE / f'pdata_{pid}.json'
    try:
        server.save_portfolio_data(pid, {k: v for k, v in STORED.items() if k != '_version'})
        assert 'transactions' not in server.load_portfolio_data(pid, False)
        server.save_portfolio_data(pid, {'portfolio': STORED['portfolio'], 'cash': {'PLN': 2}}, 1)
        assert server.load_portfolio_data(pid)['transactions'] == [A, B]
    finally:
        if f.exists():
            f.unlink()


if __name__ == '__main__':
    test_expand()
    test_odmowy()
    test_zapis_bez_transakcji_ich_nie_kasuje()
    print('WSZYSTKO OK')
