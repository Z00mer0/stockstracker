"""company_text: zdania o wynikach i wycenie muszą zgadzać się z liczbami. python3 test_company_text.py"""
import re
import company_text as c

snt = {'currency': 'PLN', 'ttmRevenue': 898.71e6, 'ttmNetIncome': 415.06e6, 'ttmEbitda': 230.07e6, 'ttmFcf': 146.6e6, 'equity': 243e6,
       'sharesOutstanding': 8.53e6, 'totalDebt': 40e6, 'cashAndEquivalents': 98.7e6, 'revenueGrowthYoY': -0.172}
t = c.results(snt)
assert 'więcej gotówki niż długu, o **58,70 mln PLN**' in t and 'Dług po' not in t, t
assert 'przychody spadły o 17,2%' in t and 'Zysk netto: **415,06 mln PLN** (46,2% przychodów)' in t and 'nie pochodzi ze zwykłej' in t, t
mrb = c.results({'currency': 'PLN', 'ttmRevenue': 3.52e9, 'ttmNetIncome': -14.57e6, 'ttmEbitda': 278e6, 'ttmFcf': -19.09e6, 'totalDebt': 400e6, 'cashAndEquivalents': 22.65e6})
assert '**3,52 mld PLN**' in mrb and 'Strata netto: **14,57 mln PLN**.' in mrb and 'są ujemne: **-19,09 mln PLN**' in mrb and '1,4 rocznej EBITDA — poziom umiarkowany' in mrb, mrb
debt = lambda d, e: c.results({'totalDebt': d, 'cashAndEquivalents': 0, 'ttmEbitda': e})
assert 'niski' in debt(50, 100) and 'wysoki' in debt(400, 100) and debt(400, -5).endswith('a EBITDA jest ujemna.') and debt(400, None).endswith('**400,00**.')
assert c.results({}) == '' and c.valuation({}, None, None, 'x') == ''

dcf = {'low': 244.08, 'base': 456.42, 'high': 654.59, 'basis': 'fcf'}
v = lambda p: c.valuation({'currency': 'PLN', 'equity': 700e6, 'sharesOutstanding': 14.14e6}, dcf, p, '23.12.2026')
assert 'mieści się w tym przedziale, o 44% poniżej wariantu bazowego: model nie wskazuje' in v(254.4) and '5,1× wartość księgowa' in v(254.4), v(254.4)
assert 'jest poniżej tego przedziału, o 78% poniżej' in v(100) and 'niedowartościowana' in v(100)
assert 'jest powyżej tego przedziału, o 53% powyżej' in v(700) and 'przewartościowana' in v(700)
assert 'Kurs' not in v(None) and '244,08–654,59 PLN za akcję' in v(None)
assert 'Średnia cena docelowa analityków to 120,00 PLN, 20% powyżej kursu.' in c.valuation({'currency': 'PLN'}, None, 100, 'x', 120)

# zdania, które AI już napisało błędnie, wypadają; działalność, szanse i ryzyka zostają
bad = ['Ryzyko związane z wysoką wyceną względem bazowego scenariusza DCF.', 'Bilans charakteryzuje się niewielkim długiem netto.', 'Firma wykazuje stabilne marże brutto.',
       'Ryzykiem pozostaje stosunkowo wysokie zadłużenie.', 'W ostatnim kwartale przychody wzrosły o 45 %.', 'Wzrost przychodów jest silny.', 'Aktualny kurs jest niski.']
good = ['Spółka podpisała długoterminową umowę na dostawę systemów.', 'Nowe kontrakty mogą przyczynić się do wzrostu przychodów.', 'Ryzykiem jest zależność od dużych zamówień publicznych.',
        'Emisja obligacji serii B sfinansuje budowę zakładu.', 'Zarząd proponuje dywidendę 12 zł na akcję.', 'Umowę zawarto w euro, więc ryzykiem jest kurs euro.']
hit = lambda z: re.search(c.CLAIMS, z, re.I)
assert all(map(hit, bad)), [z for z in bad if not hit(z)]
assert not any(map(hit, good)), [z for z in good if hit(z)]
formal = ['Powiadomienie o transakcjach w trybie art. 19 MAR', 'Zmiana udziału akcjonariusza w ogólnej liczbie głosów', 'Sprostowanie omyłki pisarskiej w protokole',
          'Komunikat KDPW - rejestracja akcji serii F', 'Dopuszczenie i wprowadzenie do obrotu akcji zwykłych serii F', 'Lista akcjonariuszy na ZWZ', 'Zawiadomienie na podstawie art. 69 ustawy o ofercie publicznej']
real = ['Zawarcie umowy na budowę obwodnicy Kalisza', 'Rekomendacja Zarządu w sprawie dywidendy', 'Emisja obligacji serii B', 'Otrzymanie oceny nadzorczej BION', 'Wstępne wyniki za III kwartał 2026']
assert all(map(c.FORMAL.search, formal)), [t for t in formal if not c.FORMAL.search(t)]
assert not any(map(c.FORMAL.search, real)), [t for t in real if c.FORMAL.search(t)]
assert re.search(c.NEWS[1:], 'Ostatnio ogłosiła plan inwestycyjny.', re.I) and not re.search(c.NEWS[1:], 'Shell wydobywa gaz i ropę.', re.I)
assert c.with_facts('A.\n\nB.', 'F.', '') == 'A.\n\nF.\n\nB.' and c.with_facts(None, 'F.') == 'F.' and c.with_facts('', '') == ''
assert c.with_profile('P.', 'Umowa.\n\nSzansa.', 'F.') == 'P.\n\nUmowa.\n\nF.\n\n**Szanse i ryzyka (ocena AI):** Szansa.'
assert c.with_profile('P.', 'Brak nowości.\n\nSzansa.', 'F.', '') == 'P.\n\nF.\n\n**Szanse i ryzyka (ocena AI):** Szansa.' and c.with_profile('P.', '', 'F.') == 'P.\n\nF.'

# angielska wersja: te same liczby, angielski zapis, ani słowa po polsku
en = c.results(snt, 'en') + ' ' + c.valuation({'currency': 'PLN', 'equity': 700e6, 'sharesOutstanding': 14.14e6}, dcf, 1254.4, '29.12.2026', 120, 'Buy', lang='en')
assert '**898.71m PLN**' in en and 'Revenue fell 17.2% year on year' in en and '**58.70m PLN** more cash than debt' in en and '1,254.40 PLN is above this range, 175% above the base case' in en, en
assert not re.search('[ąćęłńóśźż]', en), en
assert c.with_profile('P.', 'Deal.\n\nGrowth.', 'F.', lang='en') == 'P.\n\nDeal.\n\nF.\n\n**Opportunities and risks (AI view):** Growth.'
assert c.drop_empty_news('BRAK NOWOŚCI\n\nSzansa.') == 'Szansa.'
assert c.numbers_kept('Umowa na 1 234,5 mln zł w III kwartale, 35 krajów', 'A PLN 1,234.5m deal in Q3, 35 countries') and not c.numbers_kept('35 krajów', '53 countries')
assert 'W ostatnim kwartale rok do roku przychody spadły o 17,2%.' in c.results({**snt, 'growthOfQuarter': True}) and 'Last quarter revenue fell 17.2% year on year.' in c.results({**snt, 'growthOfQuarter': True}, 'en')
print('OK test_company_text')
