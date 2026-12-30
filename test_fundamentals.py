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
sec = f.from_sec(lambda c, u: FACTS.get((c, u), []), 'quarterly')
q4 = next(p for p in sec['periods'] if p['date'] == '2025-12-31')
assert q4['revenue'] == 900 and q4['fcf'] == 24 and q4['totalDebt'] == 55 and q4['netDebt'] == 25, q4
assert next(p for p in sec['periods'] if p['date'] == '2025-03-31')['revenue'] == 600      # nie część „z umów z klientami”
assert sec['valuation']['sharesOutstanding'] == 7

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

# ── Porównanie z Yahoo i Bankierem z 22.12.2026: co wtedy wyszło źle ─────────
fin = lambda shares, ccy='USD': {'currency': ccy, 'valuation': {'sharesOutstanding': shares}}
assert f.listed_shares('TSM', fin(25932, 'TWD'), True) == 25932 / 5 and near(f.listed_shares('BRK-B', fin(1.4189), True), 2128.35)
assert f.listed_shares('NOWA', fin(10, 'EUR'), True) is None and f.listed_shares('AAPL', fin(10), True) == 10
assert f.listed_shares('KGH.WA', fin(200, 'PLN'), False) == 200 and f.listed_shares('INPST.AS', fin(5, 'EUR'), False) == 5
# PZU: opis mówi „tys. szt.”, a liczba jest w sztukach
pzu = f.from_bankier(table(['N', 'Wrz 2026'], [['Zysk (strata) netto', '1 000'], ['Liczba akcji (tys. szt.)', '863 523 000']]))
assert pzu['valuation']['sharesOutstanding'] == 863523000
assert f.from_bankier(table(['N', 'Wrz 2026'], [['Przychody netto ze sprzedaży', '0'], ['Zysk (strata) netto', '-- --']])) is None
# LPP: Bankier ma nowszy kwartał niż Yahoo
P = lambda d, ni, **k: {'date': d, 'revenue': ni * 10, 'netIncome': ni, **k}
old = {'period': 'quarterly', 'currency': 'PLN', 'valuation': {}, 'periods': [P('2026-07-31', 768, totalDebt=7, cashAndEquivalents=1), P('2026-04-30', 475), P('2026-01-31', 714), P('2025-10-31', -18)]}
new = {'currency': 'PLN', 'periods': [P('2026-10-31', 1205), P('2026-07-31', 769)]}
joined = f.with_newer(old, new)
assert joined['periods'][0]['date'] == '2026-10-31' and f.last12(joined)['netIncome'] == 1205 + 768 + 475 + 714
assert f.snapshot([joined])['totalDebt'] == 7                                        # bilans sprzed kwartału
assert f.with_newer(old, {**new, 'periods': [P('2026-10-31', 1205), P('2026-07-31', 300)]}) is old      # inne dane — bez mieszania
assert f.with_newer(old, {**new, 'currency': 'EUR'}) is old and f.with_newer(old, None) is old
# Nvidia: suma 12 miesięcy nowsza niż ostatni kwartał
fresh = {**old, 'ttm': {'date': '2026-10-31', 'netIncome': 5000, 'revenue': None}}
assert f.last12(fresh)['netIncome'] == 5000 and f.last12(fresh)['revenue'] == 19390 and f.snapshot([fresh])['asOf'] == '2026-10-31'
# Bank i broker tak, a spółka z dużym leasingiem albo długiem — nie
def kind(**k):
    return f.snapshot([{'period': 'annual', 'currency': 'PLN', 'periods': [{'date': '2025-12-31', 'netIncome': 1, 'totalAssets': 100, 'totalLiabilities': 85, **k}]}]).get('financial')
assert kind(revenue=5) and kind(revenue=20, ebitda=10, totalCurrentAssets=95)
assert not kind(revenue=90, ebitda=20, totalCurrentAssets=40) and not kind(revenue=30, ebitda=9, totalCurrentAssets=15) and not kind(revenue=90, ebitda=20)
# ── Raport ESPI: kwartał = od początku roku minus wcześniejsze kwartały ──────
fig = lambda label, now, prev, ps=False: {'label': label, 'now': now, 'prev': prev, 'perShare': ps}
pln = lambda d, rev, net, **k: {'date': d, 'revenue': rev, 'operatingIncome': rev / 5, 'netIncome': net, 'operatingCashFlow': net, 'ebitda': 30, **k}
base = {'period': 'quarterly', 'currency': 'PLN', 'origin': 'yahoo', 'valuation': {}, 'periods': [
    pln('2026-06-30', 110, 11), pln('2026-03-31', 100, 10), pln('2025-12-31', 95, 9), pln('2025-09-30', 90, 9), pln('2025-06-30', 85, 8), pln('2025-03-31', 80, 7)]}
q3 = {'span': ['2026-01-01', '2026-09-30'], 'figures': [
    fig('Przychody ze sprzedaży', 330, 255), fig('Zysk (strata) z działalności operacyjnej', 66, 51), fig('Zysk (strata) netto', 36, 25),
    fig('Zysk netto przypadający akcjonariuszom jednostki dominującej', 33, 24), fig('Zysk netto na jedną akcję', 3, 2, True),
    fig('Przepływy pieniężne netto z działalności operacyjnej', 40, 99), fig('Aktywa razem', 500, 480), fig('Kapitał własny', 300, 290)]}
new = f.with_report(base, q3)
p = new['periods'][0]
assert (p['date'], p['label'], p['revenue'], p['netIncome'], p['totalLiabilities'], p['espi']) == ('2026-09-30', "Q3 '26", 120, 12, 200, True), p
assert near(p['operatingIncome'], 24) and p['operatingCashFlow'] is None      # rok temu przepływy nie zgadzają się ze źródłem
assert near(p['revenueGrowthYoY'], 120 / 90 - 1) and len(base['periods']) == 6
assert f.last12(new)['revenue'] == 425 and f.last12(new)['ebitda'] == 120      # EBITDA do poprzedniego kwartału
assert f.with_report(new, q3) is new                                          # już jest
bad = {**q3, 'figures': [fig('Przychody ze sprzedaży', 330, 400), fig('Zysk netto', 33, 24)]}
assert f.with_report(base, bad) is base                                       # rok temu inne przychody — inne dane
assert f.with_report({**base, 'periods': base['periods'][1:]}, q3)['periods'][0]['date'] == '2026-03-31'      # brak drugiego kwartału
assert f.with_report({**base, 'periods': base['periods'][:4]}, q3)['periods'][0]['date'] == '2026-06-30'      # nie ma czego porównać rok temu
level = {**base, 'periods': [{**q, 'equity': 200} if q['date'] == '2025-12-31' else q for q in base['periods']]}
assert f.with_report(level, q3)['periods'][0]['equity'] is None                 # w źródle bez udziałów mniejszości
assert f.with_report({**base, 'currency': 'EUR'}, q3)['periods'][0]['date'] == '2026-06-30'
# Zbadany raport roczny zastępuje dane wstępne (Synektik: zysk 414,0 → 415,1 mln)
yr = {'period': 'annual', 'currency': 'PLN', 'valuation': {}, 'periods': [
    {'date': '2026-09-30', 'revenue': 898.7e6, 'netIncome': 414.0e6, 'operatingIncome': 212.9e6, 'equity': 242.1e6},
    {'date': '2025-09-30', 'revenue': 681.6e6, 'netIncome': 102.9e6, 'operatingIncome': 159.3e6, 'equity': 223.5e6}]}
srr = {'period': 'annual', 'span': ['2025-10-01', '2026-09-30'], 'figures': [fig('Przychód razem', 898.7e6, 681.6e6), fig('Zysk operacyjny', 210e6, 157.4e6),
       fig('Zysk (strata) netto', 415.1e6, 102.9e6), fig('Kapitał własny', 243.2e6, 223.5e6)]}
done = f.with_report(yr, srr)
p = done['periods'][0]
assert (p['netIncome'], p['equity'], p['operatingIncome']) == (415.1e6, 243.2e6, 212.9e6) and yr['periods'][0]['netIncome'] == 414.0e6, p      # operacyjny: inna definicja
assert f.with_report(done, srr) is done and f.with_report(yr, {**srr, 'period': 'quarter'}) is yr
qs = {'period': 'quarterly', 'currency': 'PLN', 'periods': [{'date': d, 'revenue': r, 'netIncome': n, 'equity': e} for d, r, n, e in (
    ('2026-09-30', 165.3e6, 27.6e6, 242.1e6), ('2026-06-30', 292.3e6, 55.1e6, 214e6), ('2026-03-31', 213.2e6, 296.4e6, 158e6), ('2025-12-31', 227.9e6, 34.9e6, 250e6))]}
q4 = f.quarter_with_final(qs, done)
assert near(f.last12(q4)['netIncome'], 415.1e6) and near(q4['periods'][0]['netIncome'], 28.7e6, 1e-6) and q4['periods'][0]['equity'] == 243.2e6 and qs['periods'][0]['netIncome'] == 27.6e6
assert f.quarter_with_final(qs, yr) is qs and f.quarter_with_final(qs, None) is qs
# Rok obrotowy Synektika
years = {'period': 'annual', 'currency': 'PLN', 'valuation': {}, 'periods': [{'date': '2025-09-30', 'revenue': 690e6, 'netIncome': 103e6}]}
snt = f.with_report(years, {'span': ['2025-10-01', '2026-09-30'], 'figures': [fig('Przychód razem', 898.7e6, 681.6e6), fig('Zysk (strata) netto', 415.1e6, 102.9e6)]})
assert [q['date'] for q in snt['periods']] == ['2026-09-30', '2025-09-30'] and snt['periods'][0]['netIncome'] == 415.1e6

# Orlen 2025: czwarty kwartał z danych wstępnych, rok po odpisach
Q = lambda d, ni, rev: {'date': d, 'netIncome': ni * 1e6, 'revenue': rev * 1e6}
orlen = {'period': 'quarterly', 'currency': 'PLN', 'valuation': {}, 'periods': [Q('2026-09-30', 5581, 80140), Q('2026-06-30', 7680, 76471), Q('2026-03-31', 8079, 75769),
         Q('2025-12-31', 3129, 72128), Q('2025-09-30', 2139, 61130), Q('2025-06-30', 1428, 60791), Q('2025-03-31', 4159, 73650)]}
rok = {'period': 'annual', 'currency': 'PLN', 'valuation': {}, 'periods': [Q('2025-12-31', 2531, 267827), Q('2024-12-31', 2826, 294886), Q('2023-12-31', 20922, 371916)]}
fit = f.quarter_with_final(orlen, rok)
assert round(f.last12(fit)['netIncome'] / 1e6) == 16145 and orlen['periods'][3]['netIncome'] == 3129e6                # wejście bez zmian
assert f.quarter_with_final(orlen, {**rok, 'periods': [Q('2025-12-31', 2531, 90000)]}) is orlen                       # inne przychody — nie ta sama miara
assert f.quarter_with_final(orlen, {**rok, 'periods': [Q('2025-12-31', 10900, 267827)]}) is orlen                     # zgodne
# CD PROJEKT po sprzedaży GOG: rok bez GOG, kwartały u źródła jeszcze z nim
C = lambda d, rev, ni: {'date': d, 'revenue': rev, 'netIncome': ni}
cdr = {'period': 'quarterly', 'currency': 'PLN', 'valuation': {}, 'periods': [C('2026-09-30', 208.2, 108.5), C('2026-06-30', 244.2, 142.9), C('2026-03-31', 191.1, 106.2),
       C('2025-12-31', 74.9, 246.3), C('2025-09-30', 349.1, 193.5), C('2025-06-30', 216.7, 69.0), C('2025-03-31', 180.1, 111.8), C('2024-12-31', 146.2, 196.1)]}
cdr_year = {'period': 'annual', 'currency': 'PLN', 'valuation': {}, 'periods': [C('2025-12-31', 867.0, 594.7), C('2024-12-31', 798.4, 444.3)]}
R = lambda a, b, rev, rev0, ni, ni0: {'span': [a, b], 'figures': [fig('Przychody ze sprzedaży', rev, rev0), fig('Zysk netto', ni, ni0)]}
reps = [R('2026-01-01', '2026-03-31', 191.1, 180.1, 106.2, 111.8), R('2026-01-01', '2026-06-30', 435.3, 355.0, 249.1, 180.7), R('2026-01-01', '2026-09-30', 643.5, 657.9, 357.7, 374.2)]
fixed = f.restated_sales(cdr, reps)
assert [round(p['revenue'], 1) for p in fixed['periods'][4:7]] == [302.9, 174.9, 180.1] and cdr['periods'][4]['revenue'] == 349.1, fixed['periods']
full = f.quarter_with_final(fixed, cdr_year)
assert round(full['periods'][3]['revenue'], 1) == 209.1 and round(full['periods'][3]['netIncome'], 1) == 220.4
assert round(f.last12(full)['revenue'], 1) == 852.6 and round(f.last12(full)['netIncome'], 1) == 578.0
one = f.restated_sales(cdr, [reps[0], reps[2]])                                       # bez raportu półrocznego: suma trzech kwartałów się zgadza
assert round(sum(p['revenue'] for p in one['periods'][4:7]), 1) == 657.9 and one['periods'][6]['revenue'] == 180.1
half = {**reps[1], 'span': None, 'period': 'half'}                                    # raport półroczny bez dat
assert [round(p['revenue'], 1) for p in f.restated_sales(cdr, [reps[0], half, reps[2]])['periods'][4:7]] == [302.9, 174.9, 180.1]
assert f.restated_sales(cdr, reps[:1]) is cdr and f.restated_sales(cdr, []) is cdr and f.quarter_with_final(cdr, cdr_year) is cdr
assert f.restated_sales(cdr, [R('2026-01-01', '2026-06-30', 435.3, 355.0, 249.1, 120)]) is cdr    # rok temu inny zysk — inne dane
assert f.restated_sales(cdr, [R('2026-01-01', '2026-06-30', 500, 355.0, 249.1, 180.7)]) is cdr    # inna miara przychodów
# przeciętny rok do DCF: 12 miesięcy i trzy pełne lata; IV kwartał 2025 (−5195) jest w obu, więc z roku 2025 zostają trzy kwartały
avg = f.snapshot([fit, rok])
assert round(avg['avgNetIncome'] / 1e6) == round((16145 + (2531 + 5195) + 2826 + 20922) / 3.75) == 12698 and avg['avgFcf'] is None and not avg['avgFullYears'] and avg['steadyGrowth'] < 0
assert 'avgNetIncome' in f.convert(avg, 'EUR', {'PLN': 1, 'EUR': 4}) and round(f.convert(avg, 'EUR', {'PLN': 1, 'EUR': 4})['avgNetIncome'] / avg['avgNetIncome'], 2) == .25
years3 = round((2531 + 2826 + 20922) / 3)
no_q4 = {**fit, 'ttm': {'date': '2026-09-30', 'netIncome': 16145e6}, 'periods': [p for p in fit['periods'] if p['date'] != '2025-12-31']}
gap = f.snapshot([no_q4, rok])                                                                                         # brak wspólnego kwartału → same pełne lata
assert round(gap['avgNetIncome'] / 1e6) == years3 and gap['avgFullYears'] and round(gap['ttmNetIncome'] / 1e6) == 16145
cash = lambda fin, v: {**fin, 'periods': [{**p, 'fcf': x} for p, x in zip(fin['periods'], v)]}
both = f.snapshot([cash(fit, [6e9, 5e9, 4e9, 3e9, 2e9, 2e9, 10e9]), cash(rok, [17e9, 6e9, 5e9])])
assert both['ttmFcf'] == 18e9 and both['avgFcf'] == (18e9 + 14e9 + 6e9 + 5e9) / 3.75 and round(both['avgNetIncome'] / 1e6) == 12698
half = f.snapshot([cash({**fit, 'ttm': {'date': '2026-09-30', 'fcf': 18e9}}, [6e9, 5e9, 4e9, None, 2e9, 2e9, 10e9]), cash(rok, [17e9, 6e9, 5e9])])
assert round(half['avgFcf'] / 1e6) == 9333 and round(half['avgNetIncome'] / 1e6) == years3                             # zysk i gotówka z tych samych lat
espi = f.snapshot([cash({**fit, 'periods': [{**fit['periods'][0], 'espi': True}, *fit['periods'][1:]]}, [None, 5e9, 4e9, 3e9, 2e9, 2e9, 10e9]), cash(rok, [17e9, 6e9, 5e9])])
assert espi['ttmFcf'] == 14e9 and espi['avgFcf'] == (14e9 + 12e9 + 6e9 + 5e9) / 3.5                                     # gotówka do II kwartału: wspólne dwa kwartały
# raport ESPI za I kwartał bez nakładów: gotówka kończy się równo z rokiem 2025, więc ten rok nie wchodzi do niej drugi raz (nawet różnicą korekt)
q1 = {**fit, 'periods': [{**fit['periods'][2], 'espi': True}, *fit['periods'][3:], Q('2024-12-31', 500, 80000), Q('2024-09-30', 500, 80000)]}
late = f.snapshot([cash(q1, [None, 3e9, 4e9, 5e9, 2e9, 1e9, 1e9]), cash(rok, [17e9, 6e9, 5e9])])
assert late['asOf'] == '2026-03-31' and late['ttmFcf'] == 14e9 and late['avgFcf'] == (14e9 + 6e9 + 5e9) / 3 and not late['avgFullYears'], late
# brak wspólnego kwartału zysku, a gotówka tylko z 12 miesięcy: zysk z pełnych lat, bez gubienia roku 2025
lone = f.snapshot([{**no_q4, 'ttm': {**no_q4['ttm'], 'fcf': 18e9}}, rok])
assert round(lone['avgNetIncome'] / 1e6) == years3 and lone['avgFcf'] == 18e9 and not lone['avgFullYears'], lone
# tuż po raporcie rocznym: tempo z najnowszych czterech lat, razem z właśnie zakończonym
Y = lambda y, rev: {'date': f'{y}-12-31', 'netIncome': 10e6, 'revenue': rev * 1e6}
fresh = f.snapshot([{'period': 'annual', 'currency': 'PLN', 'valuation': {}, 'periods': [Y(2025, 133.1), Y(2024, 100), Y(2023, 100), Y(2022, 100), Y(2021, 200)]}])
assert near(fresh['steadyGrowth'], 0.1), fresh
# liczba akcji kontra GPW
W = f.with_listed
assert W({'sharesOutstanding': 550e6}, 639e6)['sharesOutstanding'] == 550e6                                           # akcje własne Polsatu
assert W({'sharesOutstanding': 12e6, 'price': 2.0}, 225e6) == {'sharesOutstanding': 225e6, 'price': 2.0, 'marketCap': 450e6}
assert W({'sharesOutstanding': 567e6}, 526e6)['sharesOutstanding'] == 526e6 and W({'sharesOutstanding': 5}, None) == {'sharesOutstanding': 5}

# Kwartał zapisany dwa razy (1 sierpnia i 31 lipca) liczy się raz; zmiana przychodów to 12 miesięcy do 12 miesięcy sprzed roku.
R = lambda d, rev, **k: {'date': d, 'revenue': rev, **k}
twice = {'period': 'quarterly', 'currency': 'USD', 'periods': [R('2026-10-31', 32), R('2026-08-01', 27, ebitda=None), R('2026-07-31', 27, ebitda=8), R('2026-05-02', 24), R('2026-04-30', 24), R('2026-01-31', 22), R('2025-11-01', 20)]}
one = f.cleaned(twice)
assert [q['date'] for q in one['periods']] == ['2026-10-31', '2026-08-01', '2026-05-02', '2026-01-31', '2025-11-01'] and one['periods'][1]['ebitda'] == 8 and len(twice['periods']) == 7
assert f.cleaned(one) is one and f.snapshot([twice])['ttmRevenue'] == 105
g = lambda *fins: (lambda x: (x['revenueGrowthYoY'] and round(x['revenueGrowthYoY'], 3), x['growthOfQuarter']))(f.snapshot(list(fins)))
year = lambda *rows: {'period': 'annual', 'currency': 'USD', 'periods': [R(d, v) for d, v in rows]}
assert g(twice, year(('2025-11-01', 84), ('2024-11-02', 60))) == (0.25, False)          # rok temu suma z rocznego sprawozdania
assert g(twice) == (0.6, True) and g(twice, year(('2026-01-31', 90), ('2025-02-01', 60))) == (0.6, True)      # nie znamy jej: kwartał, podpisany
assert g(year(('2025-12-31', 90), ('2024-12-31', 100))) == (-0.1, False)
assert g({**year(('2025-12-31', 90), ('2024-12-31', 100)), 'ttm': {'date': '2026-09-30', 'revenue': 120}}) == (None, False)      # nowsza suma, stara dynamika
print('ok')
