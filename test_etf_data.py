"""Karta ETF-u: etf_data.json, wyszukanie po symbolu i zasada wyboru Acc/Dist."""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).parent
sys.path[:0] = [str(ROOT), str(ROOT / 'tools')]
import build_etf_data as build                   # noqa: E402
import etf_data                                  # noqa: E402


def test_karta():
    vwce = etf_data.lookup('VWCE.DE')
    assert (vwce['country'], vwce['policy'], vwce['isin']) == ('IE', 'A', 'IE00BK5BQT80')
    assert 'VWRA.L' in vwce['listings']
    assert etf_data.lookup('VWRL.AS')['policy'] == 'D'
    beta = etf_data.lookup('ETFBW20TR.WA')
    assert beta['country'] == 'PL' and beta['ter'] > 0
    assert etf_data.lookup('PKO.WA') is None and etf_data.lookup('AAPL') is None


def test_dane():
    data = json.loads((ROOT / 'etf_data.json').read_text(encoding='utf-8'))
    funds = data['funds']
    assert len(funds) > 2500 and len(data['symbols']) > 5000
    for isin, f in funds.items():
        assert re.fullmatch(r'[A-Z]{2}[A-Z0-9]{10}', isin) and f['n'], isin
        assert f.get('p') in (None, 'A', 'D') and f.get('t', 0.1) < 5, isin
        assert set(f) <= set(etf_data._KEYS), isin
    assert all(i in funds for i in data['symbols'].values())


def test_acc_dist():
    # Nazwa zgodna z jednym rejestrem wygrywa z drugim.
    assert build.policy(['iShares Edge MSCI World Momentum UCITS ETF USD (Acc)'], 'A', 'D') == 'A'
    assert build.policy(['Xtrackers MSCI World UCITS ETF 1D'], 'D', 'A') == 'D'
    # Rejestry się różnią, a nazwa milczy — bez etykiety.
    assert build.policy(['HSBC MSCI Emerging Markets UCITS ETF'], 'D', 'A') is None
    assert build.policy(['Vanguard S&P 500 UCITS ETF'], 'D', None) == 'D'
    assert build.policy(['Invesco EQQQ'], None, None) is None


if __name__ == '__main__':
    test_karta()
    test_dane()
    test_acc_dist()
    print('WSZYSTKO OK')
