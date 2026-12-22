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
print('OK test_data_check')
