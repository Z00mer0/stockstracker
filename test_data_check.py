"""data_check.py: czy kontrola łapie błędy, które naprawdę się zdarzyły."""
import data_check as d

P = lambda day, ni, rev: {'date': day, 'netIncome': ni * 1e6, 'revenue': rev * 1e6}
fin = lambda *rows, shares=None, origin='yahoo', currency='PLN': {'currency': currency, 'origin': origin, 'periods': list(rows), 'valuation': {'sharesOutstanding': shares}}
ours = fin(P('2026-07-31', 768, 6577), P('2026-04-30', 475, 5472), shares=1.86e6)
bank = lambda *rows, shares=1.86e6: fin(*rows, shares=shares, origin='bankier')
assert d.compare_statements(ours, bank(P('2026-07-31', 768, 6577))) == []
assert d.compare_statements(ours, bank(P('2026-10-31', 1205, 7421), P('2026-07-31', 768, 6577))) == ['brakuje kwartału 2026-10']      # LPP
assert len(d.compare_statements(ours, bank(P('2026-07-31', 700, 5000)))) == 2
assert len(d.compare_statements(ours, bank(P('2026-07-31', 768, 5000)), revenue=False)) == 0
assert 'liczba akcji' in d.compare_statements(ours, bank(P('2026-07-31', 768, 6577), shares=1.86e9))[0]                               # PZU
assert d.compare_statements(ours, None) == [] and d.compare_statements(ours, {**bank(P('2026-07-31', 1, 1)), 'currency': 'EUR'}) == []

snap = {'sharesOutstanding': 100, 'ttmNetIncome': 50, 'ttmRevenue': 500, 'equity': 300, 'ttmEbitda': 90, 'totalDebt': 40, 'cashAndEquivalents': 40}
assert d.compare_ratios(snap, 9, 10) == [] and d.compare_ratios(snap, 9, None) == []
assert d.compare_ratios({**snap, 'sharesOutstanding': 500}, 9, 10) == ['EV/EBITDA = 50.0, u Yahoo 10.0']       # ADR 5:1 (TSMC)
assert 'C/Z' in d.compare_ratios({**snap, 'sharesOutstanding': 0.07}, 9, None)[0]                              # Berkshire B
assert d.compare_ratios({**snap, 'ttmNetIncome': -5}, 9, 10) == []                                             # strata to nie błąd
assert d.compare_ratios({**snap, 'ttmNetIncome': None}, 9, 10)                                                 # brak danych (Pepco)
page = '<td>Liczba wyemitowanych akcji</td><td>1 160 942 049</td><td>Wartość rynkowa (mln zł)</td><td>144 653,38</td><td>Wartość księgowa (mln zł)</td><td>148 088,00</td><td>C/WK</td><td>0,98</td><td>C/Z</td><td>9,00</td>'
pkn = {'currency': 'PLN', 'sharesOutstanding': 1160942049, 'equity': 148.1e9, 'ttmNetIncome': 16.145e9}
assert d.compare_gpw(pkn, page) == [] and d.compare_gpw(pkn, '') == []
assert 'zysk' in d.compare_gpw({**pkn, 'ttmNetIncome': 24.469e9}, page)[0]                                     # Orlen: czwarty kwartał sprzed odpisów
assert 'akcje' in d.compare_gpw({**pkn, 'sharesOutstanding': 12e6}, page)[0]                                   # MQR sprzed emisji
q = lambda name: {'quote': {'longName': name, 'regularMarketPrice': 1}}
named = {'SPL.WA': 'Santander BP', 'SQ': None, 'ATG.WA': 'Artifex Mundi', 'BDX.WA': 'Budimex', 'ZAB.WA': 'Żabka Group', 'ITX.MC': 'Inditex (Zara)', 'KGH.WA': 'KGHM'}
found = d.symbol_problems(named, {'SPL.WA': {'notFound': True}, 'SQ': {'notFound': True}, 'ATG.WA': q('Inna Firma S.A.'), 'BDX.WA': q('Budimex SA'),
                                  'ZAB.WA': q('Zabka Group Spólka Akcyjna'), 'ITX.MC': q('Industria de Diseño Textil, S.A.'), 'KGH.WA': {'error': 'timeout'}})
assert [f.split(':')[0] for f in found] == ['SPL.WA', 'SQ', 'ATG.WA'], found                                  # przerwa w kursach to nie błąd
listed = d.listed_symbols()
assert len(listed) > 150 and listed['EBP.WA'] and listed['XYZ'] is None and 'SPL.WA' not in listed
print('OK test_data_check')
