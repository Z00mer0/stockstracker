"""Karta ETF-u: etf_data.json, wyszukanie po symbolu i zasada wyboru Acc/Dist."""
import datetime
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).parent
sys.path[:0] = [str(ROOT), str(ROOT / 'tools')]
import build_etf_data as build                   # noqa: E402
import etf_composition as comp                   # noqa: E402
import etf_data                                  # noqa: E402
import etf_kid_ter as kid                        # noqa: E402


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


def test_oplaty():
    today = datetime.date(2026, 12, 29)
    text = ('ISIN: IE00B5BMR087 This document is dated 15 December 2026. Management fees and 0.07% of the value of your investment per year. '
            'Transaction costs 0.01% of the value of your investment per year.')
    assert kid.parse(text, 'IE00B5BMR087', today) == (0.07, '2026-12-15')
    assert kid.parse(text, 'IE00B4L5Y983', today) is None                          # KID innego funduszu
    assert kid.parse(text.replace('2026', '2020'), 'IE00B5BMR087', today) is None  # stary
    rows = 'A IE00B5BMR087 0.07%\nB IE00B4L5Y983 0,20 %\nC IE00BKM4GZ66 0.18% 0.05%\nD LU0290358497 0.10%\nD LU0290358497 0.05%\nE 0.30%'
    assert kid.parse_list(rows, 'only') == {'IE00B5BMR087': 0.07, 'IE00B4L5Y983': 0.2}   # niejednoznaczne odpadają
    assert kid.parse_list(rows, 'first')['IE00BKM4GZ66'] == 0.18
    promo = 'A IE00BF59RX87 0.04%***\n*** The TER includes a waiver of 0.15% p.a. until 31 May 2026. From 1 June 2026, the TER will revert to up to 0.19% p.a.'
    assert kid.parse_list(promo, 'only') == {'IE00BF59RX87': 0.19} and kid.parse_list(promo[:23], 'only') == {}


def test_sklad():
    rows = [(f'Spółka {n}', 10 - n / 2) for n in range(10)]
    assert len(comp.positions(rows, {})) == 10
    for zle in (rows[:9], [('Energy', 88.0), *rows[1:]], [('', 10.0), *rows[1:]]):      # niepełna, pomieszane kategorie, pusta nazwa
        try:
            comp.positions(zle, {})
        except ValueError:
            continue
        raise AssertionError(zle)
    assert comp.sector('Consumer…', ['Consumer…', 'Consumer Staples']) == 'consumer discretionary'
    assert comp.BANNED.search('any of its contents disclosed to third parties')

    funds = json.loads((ROOT / 'etf_data.json').read_text(encoding='utf-8'))['funds']
    data = json.loads((ROOT / 'etf_composition.json').read_text(encoding='utf-8'))
    assert len(data) > 460
    assert {funds[i]['f'] for i, c in data.items() if 'of' not in c} == {'WisdomTree'}      # State Street i HSBC zabraniają powielania kart
    # Skład z funduszu z USA tylko przy dokładnie tym samym indeksie.
    for name, index in (('Invesco S&P 500 UCITS ETF Acc', 's&p 500'), ('Xtrackers MSCI World Swap UCITS ETF 4C EUR Hedged', 'msci world'), ('Ossiam S&P500 - UCITS ETF 1C (EUR)', 's&p 500'),
                        ('iShares MSCI World ex-USA UCITS ETF USD (Acc)', 'msci world ex usa'), ('iShares Nasdaq-100 UCITS ETF (DE)', 'nasdaq 100'),
                        ('Xtrackers S&P 500 2x Leveraged Daily Swap UCITS ETF 1C', None), ('Invesco S&P 500 Equal Weight UCITS ETF', 's&p 500 equal weight'), ('Xtrackers S&P 500 Equal Weight ESG UCITS ETF 2C - EUR Hedged', None),
                        ('iShares MSCI EM ex-China UCITS ETF USD (Acc)', 'msci em ex china'), ('BNP Paribas Easy MSCI Emerging UCITS ETF Capitalisation', 'msci em'), ('iShares MSCI EMU Large Cap UCITS ETF EUR (Acc)', None),
                        ('iShares Core DAX UCITS ETF (DE) EUR (Acc)', 'dax'), ('Deka DAXplus Maximum Dividend UCITS ETF', None),
                        ('iShares USD Treasury Bond 7-10yr UCITS ETF EUR Hedged (Dist)', 'ishares usd treasury bond 7-10yr'), ('Invesco US Treasury Bond 3-7 Year UCITS ETF', None), ('iShares USD Corp Bond UCITS ETF USD (Dist)', 'ishares usd corp bond'),
                        ('iShares USD Corp Bond 0-3yr ESG SRI UCITS ETF USD (Acc)', None), ('State Street SPDR S&P U.S. HEALTH CARE SELECT SECTOR UCITS ETF (Acc)', 's&p 500 health care'), ('iShares MSCI World Health Care Sector Advanced UCITS ETF USD (Dist)', None),
                        ('Xtrackers MSCI World Financials UCITS ETF 1C', 'msci world financials'), ('Amundi S&P SmallCap 600 Screened UCITS ETF DIST', None), ('HSBC MSCI China A UCITS ETF', None), ('Amundi MSCI India IMI UCITS ETF Acc', None), ('Xtrackers S&P 500 Inverse Daily Swap UCITS ETF 1C', None),
                        ('iShares MSCI World SRI UCITS ETF EUR (Acc)', None), ('UBS MSCI World Small Cap UCITS ETF USD acc', None), ('Amundi MSCI World Ex EMU UCITS ETF Acc', 'msci world ex emu'),
                        ('Invesco MSCI Europe ex-UK UCITS ETF Acc', 'msci europe ex uk'), ('iShares S&P 500 3% Capped UCITS ETF USD (Acc)', None), ('Amundi Prime All Country World UCITS ETF Dist', None)):
        assert comp.index_of(name) == index, name
    for isin, c in data.items():
        assert isin in funds and c['asOf'] and set(c) - {'asOf', 'assets', 'idx', 'of'}, isin
        for k in ('sectors', 'countries', 'maturity'):
            assert k not in c or 85 < sum(c[k].values()) < 102, (isin, k)
        assert sum(h['w'] for h in c.get('top', [])) <= 100.5, isin
    symbol = 'WDAF.DE'
    assert etf_data.lookup(symbol)['composition']['top'][0]['w'] > 1
    look = etf_data.holdings(symbol)
    assert 0.01 < look['holdings'][0]['weight'] < 0.3 and 0.9 < sum(look['sectors'].values()) < 1.02
    sp = etf_data.lookup('SPXS.L')['composition']
    assert sp['of'] == 'IVV' and sp['countries']['US'] > 95 and etf_data.holdings('SPXS.L')['holdings'][0]['weight'] > 0.03
    assert etf_data.holdings('AAPL') is None and 'composition' not in etf_data.lookup('ETFBW20TR.WA')


if __name__ == '__main__':
    test_karta()
    test_dane()
    test_acc_dist()
    test_oplaty()
    test_sklad()
    print('WSZYSTKO OK')
