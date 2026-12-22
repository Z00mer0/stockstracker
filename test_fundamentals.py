"""Sprawozdania finansowe (fundamentals.py): kwartały z SEC, Yahoo i Bankiera,
12 miesięcy, dynamika r/r, dług, waluty i liczba akcji zgodna z kursem."""
import fundamentals as f

near = lambda a, b, tol=1e-9: a is not None and abs(a - b) <= tol * max(1, abs(b))

# ── SEC: przepływy narastająco, brak czwartego kwartału w 10-Q ───────────────
def fact(start, end, val, form='10-Q', filed=None):
    return {'start': start, 'end': end, 'val': val, 'form': form, 'filed': filed or end}
year = [('2025-01-01', '2025-03-31'), ('2025-01-01', '2025-06-30'), ('2025-01-01', '2025-09-30')]
cum = [fact(s, e, v) for (s, e), v in zip(year, (10, 25, 45))] + [fact('2025-01-01', '2025-12-31', 70, '10-K'),
       fact('2026-01-01', '2026-03-31', 12)]
assert f.sec_flows(cum, False) == {'2025-03-31': 10, '2025-06-30': 15, '2025-09-30': 20, '2025-12-31': 25, '2026-03-31': 12}
assert f.sec_flows(cum, True) == {'2025-12-31': 70}
# korekta z późniejszego raportu wygrywa
assert f.sec_flows([fact('2025-01-01', '2025-03-31', 1), fact('2025-01-01', '2025-03-31', 2, filed='2026-05-01')], False) == {'2025-03-31': 2}

lvl = lambda end, v: {'end': end, 'val': v, 'form': '10-Q', 'filed': end}
FACTS = {
    ('RevenueFromContractWithCustomerExcludingAssessedTax', 'USD'): [fact(a, b, v / 6) for a, b, v in (('2025-01-01', '2025-03-31', 600),)],
    ('Revenues', 'USD'): [fact('2025-01-01', '2025-03-31', 600), fact('2025-04-01', '2025-06-30', 700), fact('2025-07-01', '2025-09-30', 800),
                          fact('2025-01-01', '2025-12-31', 3000, '10-K'), fact('2025-01-01', '2025-09-30', 2100)],
    ('NetIncomeLoss', 'USD'): cum,
    ('NetCashProvidedByUsedInOperatingActivities', 'USD'): cum,
    ('PaymentsToAcquirePropertyPlantAndEquipment', 'USD'): [fact(s, e, v) for (s, e), v in zip(year, (1, 2, 3))] + [fact('2025-01-01', '2025-12-31', 4, '10-K')],
    ('LongTermDebtNoncurrent', 'USD'): [lvl('2025-12-31', 50)], ('LongTermDebtCurrent', 'USD'): [lvl('2025-12-31', 5)],
    ('CashAndCashEquivalentsAtCarryingValue', 'USD'): [lvl('2025-12-31', 20)], ('ShortTermInvestments', 'USD'): [lvl('2025-12-31', 10)],
    ('CommonStockSharesOutstanding', 'shares'): [lvl('2025-12-31', 7)],
}
sec = f.from_sec(lambda c, u: FACTS.get((c, u), []), 'quarterly', share_ratio=2)
q4 = next(p for p in sec['periods'] if p['date'] == '2025-12-31')
assert q4['revenue'] == 900 and q4['fcf'] == 24 and q4['totalDebt'] == 55 and q4['netDebt'] == 25, q4
assert next(p for p in sec['periods'] if p['date'] == '2025-03-31')['revenue'] == 600      # nie część „z umów z klientami”
assert sec['valuation']['sharesOutstanding'] == 14

# ── 12 miesięcy: tylko cztery kolejne kwartały ───────────────────────────────
Q = lambda d, v: {'date': d, 'revenue': v}
row = [Q('2026-09-30', 4), Q('2026-06-30', 3), Q('2026-03-31', 2), Q('2025-12-31', 1)]
assert f.ttm(row, 'revenue') == 10
assert f.ttm(row[:3] + [Q('2025-09-30', 1)], 'revenue') is None        # dziura w grudniu
assert f.ttm(row[:3], 'revenue') is None
assert f.quarter_label('2026-10-25') == "Q3 '26" and f.quarter_label('2025-12-31') == "Q4 '25"
done = f.finish([Q('2026-09-30', 120), Q('2025-09-30', 100), Q('2026-06-30', 90)], 'quarterly')
assert near(done[0]['revenueGrowthYoY'], 0.2) and done[1]['revenueGrowthYoY'] is None

# ── Yahoo ────────────────────────────────────────────────────────────────────
def ts(**series):
    return {'timeseries': {'result': [{'meta': {'type': [k]}, k: [None] + [{'asOfDate': d, 'currencyCode': 'EUR', 'reportedValue': {'raw': v}} for d, v in rows]}
                                      for k, rows in series.items()]}}
y = f.from_yahoo(ts(quarterlyTotalRevenue=[('2025-09-30', 80), ('2026-03-31', 90), ('2026-09-30', 100)], quarterlyNetIncome=[('2026-09-30', 10)],
                    quarterlyCapitalExpenditure=[('2026-09-30', -5)], quarterlyOperatingCashFlow=[('2026-09-30', 12)],
                    trailingTotalRevenue=[('2026-09-30', 190)], trailingNetIncome=[('2026-09-30', 21)]), 'quarterly')
assert y['currency'] == 'EUR' and [p['date'] for p in y['periods']] == ['2026-09-30', '2026-03-31', '2025-09-30']
assert y['periods'][0]['fcf'] == 7 and near(y['periods'][0]['revenueGrowthYoY'], 0.25)
assert f.last12(y)['revenue'] == 190 and f.last12(y)['netIncome'] == 21      # raport co pół roku → suma ze źródła
assert f.from_yahoo({'timeseries': {'result': []}}, 'annual') is None

# ── Bankier ──────────────────────────────────────────────────────────────────
def table(head, rows):
    tr = lambda cells, t: '<tr>' + ''.join(f'<{t}>{c}</{t}>' for c in cells) + '</tr>'
    return '<table class="m-quotes-data-table x">' + tr(head, 'th') + ''.join(tr(r, 'td') for r in rows) + '</table>'
kgh = f.from_bankier(table(['Nazwa (dane w tys. zł)', 'Gru 2025', 'Mar 2026', 'Cze&nbsp;2026', 'Wrz 2026'], [
    ['Przychody netto ze sprzedaży', '10&nbsp;495&nbsp;000', '11 872 000', '12 839 000', '12 035 000 <span>r/r +44%</span>'],
    ['Zysk (strata) brutto', '1', '1', '1', '1'], ['Zysk (strata) netto', '2 675 000', '3 529 000', '2 050 000', '1 937 000'],
    ['EBITDA', '3 537 000', '5 371 000', '3 727 000', '3 506 000'],
    ['Aktywa', '58 240 000', '63 455 000', '65 862 000', '67 132 000'], ['Kapitał własny', '32 828 000', '36 941 000', '39 742 000', '41 589 000'],
    ['Zobowiązania długoterminowe', '1', '1', '1', '12 915 000'], ['Przepływy z działalności inwestycyjnej', '-1', '-1', '-1', '-622 000'],
    ['Liczba akcji (szt.)', '200 000 000', '200 000 000', '200 000 000', '200 000 000'],
    ['Aktywa obrotowe', '1', '1', '1', '1']]))
last = kgh['periods'][0]
assert last['date'] == '2026-09-30' and last['revenue'] == 12035e6 and last['totalAssets'] == 67132e6
assert last.get('totalDebt') is None and last.get('capex') is None and last.get('fcf') is None      # zobowiązania to nie dług
snap = f.snapshot([kgh])
assert near(snap['ttmNetIncome'] / snap['sharesOutstanding'], 50.955), snap     # Bankier podaje 50,95 zł na akcję
pko = f.from_bankier(table(['Nazwa', 'Gru 2025', 'Mar 2026', 'Cze 2026', 'Wrz 2026'], [
    ['Wynik na działalności bankowej', '7 515 000', '7 481 000', '7 696 000', '8 025 000'], ['Zysk (strata) netto', '2 715 000', '2 522 000', '2 768 000', '2 933 000'],
    ['Aktywa', '583 079 000', '593 843 000', '608 448 000', '619 866 000'], ['Kapitał własny', '58 514 000', '59 880 000', '55 914 000', '57 149 000']]))
bank = f.snapshot([pko])
assert bank['ttmRevenue'] == 30717e6 and bank['financial'] and bank['totalDebt'] is None
year4 = f.quarters_to_years(f.from_bankier(table(['N', 'Mar 2025', 'Cze 2025', 'Wrz 2025', 'Gru 2025', 'Mar 2026'], [['Przychody netto ze sprzedaży', '1', '2', '3', '4', '5']])))
assert [(p['label'], p['revenue']) for p in year4['periods']] == [('FY2025', 10000.0)]
assert f.from_bankier('<html></html>') is None

# ── Zestaw do wskaźników ─────────────────────────────────────────────────────
annual = {'period': 'annual', 'currency': 'PLN', 'valuation': {}, 'periods': [{'date': '2025-12-31', 'fcf': -1579, 'revenue': 1, 'totalDebt': 60, 'cashAndEquivalents': 4}]}
both = f.snapshot([kgh, annual])
assert both['ttmFcf'] == -1579 and both['totalDebt'] == 60 and both['cashAndEquivalents'] == 4 and both['ttmRevenue'] == 47241e6
assert f.snapshot([kgh, {**annual, 'currency': 'EUR'}])['ttmFcf'] is None                             # inna waluta — nie mieszamy
assert f.snapshot([]) == {} and f.convert({}, 'PLN', {}) == {}
# ADR: kapitalizacja / kurs, nie liczba akcji ze sprawozdania
tsm = {'valuation': {'marketCap': 1000.0, 'price': 200.0, 'sharesOutstanding': 25.0}}
assert f.shares_for_price(tsm) == 5
eur = f.convert({'currency': 'EUR', 'ttmNetIncome': 100, 'ttmFcf': None, 'sharesOutstanding': 7}, 'PLN', {'EUR': 4.4, 'PLN': 1.0})
assert near(eur['ttmNetIncome'], 440) and eur['ttmFcf'] is None and eur['sharesOutstanding'] == 7 and eur['statementCurrency'] == 'EUR'
assert f.convert({'currency': 'TWD', 'ttmNetIncome': 100}, 'USD', {'USD': 4.0})['ttmNetIncome'] is None
print('ok')
