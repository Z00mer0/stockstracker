"""Raporty ESPI/EBI z gpw.pl (gpw_reports.py): układ stron i liczby z prawdziwych raportów z grudnia 2026."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import gpw_reports as g                          # noqa: E402
import server                                     # noqa: E402

item = lambda rid, date, kind, num, name, isin, title: (f'<li style="padding: 15px 0;">\n <span class="date">{date} | {kind} | ESPI | {num}</span>\n<strong class="name">'
    f'<a href="komunikat?geru_id={rid}&amp;title=x">\n   {name} ({isin})\n </a></strong><span class="loss"><small>Zmiana</small> 1%</span><p>\n  {title} </p><a href="komunikat?geru_id={rid}">więcej &gt;</a></li>')
rows = g.listing(item(503140, '22-12-2026 23:10:28', 'Bieżący', '/2025', 'SYNEKTIK SPÓŁKA AKCYJNA', 'PLSNKTK00019', '') +
                 item(503075, '22-12-2026 13:51:06', 'Bieżący', '48/2026', 'KGHM POLSKA MIEDŹ SPÓŁKA AKCYJNA', 'PLKGHM000017', 'Wstępne wyniki za listopad 2026 r.'))
assert rows[0] == {'id': 503140, 'at': '2026-12-22 23:10:28', 'system': 'ESPI', 'number': '2025', 'company': 'SYNEKTIK', 'isin': 'PLSNKTK00019', 'title': ''}, rows[0]
assert rows[1]['number'] == '48/2026' and rows[1]['title'] == 'Wstępne wyniki za listopad 2026 r.', rows[1]
# EBI: tytuł wklejony przed nazwę spółki.
assert g.listing(item(1, '29-12-2026 10:00:00', 'Bieżący', '2/2026', 'Informacja o stosowaniu Dobrych Praktyk 2021 TESTOWA SPÓŁKA AKCYJNA', 'PLTEST000017', 'Informacja o stosowaniu Dobrych Praktyk 2021'))[0]['company'] == 'TESTOWA'
# „CDR” to CD Projekt, a nie CDRL — dlatego szukamy po ISIN.
assert g.isins('<td class="left col3" >PLOPTTC00011</td><td class="left col4" >CDR</td><td>PLCDRL000043</td><td>CDL</td>') == {'CDR': 'PLOPTTC00011', 'CDL': 'PLCDRL000043'}

for title, want in (('Projekty uchwał na Walne Zgromadzenie w sprawie dywidendy', 'meeting'), ('Podjęcie decyzji dot. zaliczki na poczet dywidendy', 'dividend'),
                    ('Informacja o transakcjach osoby pełniącej obowiązki zarządcze', 'holders'), ('Podsumowanie subskrypcji akcji serii E', 'capital'),
                    ('Skup akcji własnych', 'capital'), ('Rekomendacja w sprawie pokrycia ujemnego kapitału i podziału zysku netto', 'dividend'), ('Wstępne wyniki produkcyjne i sprzedażowe', 'results'), ('Zgoda Zarządu na zawarcie umowy kredytu', 'contracts'), ('Informacja o zawarciu istotnej umowy sprzedaży', 'contracts'),
                    ('Rezygnacja członka Rady Nadzorczej', 'board'), ('Rejestracja zmiany Statutu', 'other')):
    assert g.category(title) == want, (title, g.category(title))
assert g.category('', 'annual') == 'results'

tr = lambda *c: '<TR CLASS="nTekst"> <TD> </TD> ' + ' '.join(f'<TD ALIGN="RIGHT" NOWRAP=""> {x}</TD>' for x in c) + ' <TD> </TD> </TR>'
def page(code, sheets, files=()):
    return ('<div class="report-data"><table><tr><td><span class="bold">' + code + ': </span></td></tr></table>'
            + ''.join(f'<li><a href="attachment/zal_{f},2026_1,2026"> {f}</a></li>' for f in files * 2) + '<a href="attachment/,2026_1,2026"> </a>'
            + ''.join(f'<H4>Nazwa arkusza: <a name="x">{n}</a></H4> <table>{b}</table>' for n, b in sheets) + 'Copyright PAP SA')
# Raport roczny Synektika za rok obrotowy 2025/26
SYN = [tr('WYBRANE DANE FINANSOWE', 'w tys.', 'PLN', 'w tys.', 'EUR'), tr('2025', '2024', '2025', '2024'), tr('WYBRANE ELEMENTY RACHUNKU', '', '', '', ''),
       tr('Przychód razem', '898 713,81', '681 598,58', '210 481,89', '160 191,45'), tr('Zysk _ strata_ na działalności operacyjnej', '210 010,65', '157 408,54', '49 185,22', '36 994,65'),
       tr('Zysk _strata_ netto z działalności kontynuowanej', '166 593,82', '126 019,16', '39 016,85', '29 617,42'),
       tr('Zysk _strata_ na wydzieleniu', '261 324,44', '0,00', '61 203,09', '0,00'), tr('Zysk _strata_ netto z działalności wydzielanej razem', '248 462,10', '-23 091,29', '58 190,68', '-5 426,99'),
       tr('Zysk _strata_ netto', '415 055,92', '102 927,87', '97 207,53', '24 190,43'), tr('Średnia ważona liczba akcji', '8 529 129,00', '8 529 129,00', '8 529 129,00', '8 529 129,00'),
       tr('Zysk _ strata_ na jedną akcję _zł i EUR_', '48,66', '12,07', '11,40', '2,84')]
d = g.detail(page('SRR', [('STRONA TYTUŁOWA', tr('Raport roczny')), ('WYBRANE DANE FINANSOWE', ''.join(SYN))], ('raport.xhtml', 'raport.xhtml.xades')))
assert d['period'] == 'annual' and d['consolidated'] and d['files'] == ['raport.xhtml'], d
f = {x['label']: x for x in d['figures']}
assert f['Przychód razem']['now'] == 898_713_810 and f['Zysk (strata) netto z działalności wydzielanej razem']['prev'] == -23_091_290, f
assert f['Zysk (strata) na jedną akcję']['now'] == 48.66 and not any('liczba akcji' in k for k in f), f
key = {k['key']: k for k in g.key_figures(d['figures'])}
assert key['revenue']['now'] == 898_713_810 and key['operating']['prev'] == 157_408_540 and key['net']['now'] == 415_055_920 and key['netContinuing']['now'] == 166_593_820, key
src = g.ai_source('SYNEKTIK', 'Raport roczny', d)
assert 'Przychód razem: 898,7 mln zł (poprzednio 681,6 mln zł, zmiana 31,9%)' in src and 'zmiana' not in next(l for l in src.split('\n') if 'wydzielanej' in l), src

assert g.period_summary(d['figures']) == ('Przychody 898,7 mln zł (+31,9%), zysk operacyjny 210,0 mln zł (+33,4%). Zysk netto 415,1 mln zł (+303,2%). '
    'Bez działalności wydzielonej, sprzedanej lub zaniechanej: zysk netto 166,6 mln zł (+32,2%).', 'positive'), g.period_summary(d['figures'])
row = lambda label, now, prev: {'label': label, 'now': now * 1e6, 'prev': prev * 1e6, 'perShare': False}
assert g.period_summary([row('Przychody', 100, 120), row('Strata operacyjna', -5, 10), row('Strata netto', -7, -2)]) == (
    'Przychody 100,0 mln zł (−16,7%), strata operacyjna 5,0 mln zł (rok wcześniej zysk 10,0 mln zł). Strata netto 7,0 mln zł (rok wcześniej strata 2,0 mln zł).', 'negative')
assert g.period_summary([row('Wynik odsetkowy', 100, 90), row('Zysk netto', 7, 8)])[0] == 'Odsetki 100,0 mln zł (+11,1%). Zysk netto 7,0 mln zł (−12,5%).'
assert g.period_summary([row('Zysk operacyjny', 9, 8), row('Zysk netto', 7, 8)])[1] == 'neutral' and g.period_summary([]) is None

# Streszczenie z liczbą, której nie ma w raporcie, odpada.
assert g.numbers_ok('Przychody wzrosły o 31,9% do 898,7 mln zł.', src) and not g.numbers_ok('Przychody wzrosły o 35% do 898,7 mln zł.', src)
usd = 'Umowa z 11.12.2026 na kwotę 450.000.000 USD, transze od 10 mln USD, wartość 14 141 840,00 PLN'
assert g.numbers_ok('11 grudnia 2026 r. umowa na 450 mln USD, transze od 10 mln; 14,1 mln zł.', usd) and g.numbers_ok('450 000 000 USD', usd)
assert not g.numbers_ok('Umowa na 45 mln USD', usd) and not g.numbers_ok('Umowa na 14,2 mln zł', usd)

assert g.sector('<td>Rynek/Segment</td><td>Podstawowy</td><td>Sektor</td><td>Gry</td><td>Liczba wyemitowanych akcji</td><td>2 417 199</td>') == 'Gry' and g.sector('') is None
# KGHM i LPP: w nagłówku „w tys.”, kwoty w milionach; 11 bit: złote. Zdradza to wartość księgowa z GPW.
assert g.book_value('<td>Liczba wyemitowanych akcji</td><td>2 417 199</td><td>Wartość księgowa (mln&nbsp;zł)</td><td>41 589,20</td><td>C/WK</td>') == 41_589.2e6
qs = lambda *rows, book=None: g.detail(page('QSr', [('STRONA TYTUŁOWA', tr('okres od 2026-01-01 do 2026-09-30')), ('WYBRANE DANE FINANSOWE', ''.join(rows))]), lambda: book)
kgh = qs(tr('WYBRANE DANE FINANSOWE', 'w tys.', 'PLN', 'w tys.', 'EUR'), tr('I. Przychody z umów z klientami', '36 746,00', '25 871,00', '8 603,00', '6 100,00'),
         tr('II. Zysk netto ze sprzedaży', '8 215,00', '2 960,00', '1 923,00', '698,00'), tr('IV. Zysk netto', '7 516,00', '1 013,00', '1 760,00', '239,00'),
         tr('XI. Ilość akcji _w mln szt._', '200,00', '200,00', '200,00', '200,00'), tr('XII. Zysk netto na jedną akcję zwykłą _w PLN/EUR_ przypadający akcjonariuszom', '37,58', '5,06', '8,80', '1,20'),
         tr('XXII. Kapitał własny', '41 662,00', '32 898,00', '9 540,00', '7 784,00'), tr('dane dotyczące informacji finansowej spółki'), tr('I.Przychody z umów z klientami', '32 562,00', '21 986,00', '7 623,00', '5 184,00'), tr('IV. Inny zysk', '1,00', '1,00', '1,00', '1,00'), book=40_000e6)
key = {k['key']: k['now'] for k in g.key_figures(kgh['figures'])}
assert key == {'revenue': 36_746e6, 'net': 7_516e6} and len(kgh['figures']) == 5 and kgh['span'] == ['2026-01-01', '2026-09-30'], kgh
lpp = qs(tr('w tys. PLN'), tr('WYBRANE DANE SKONSOLIDOWANE'), tr('Przychody ze sprzedaży', '19 470,00', '16 649,00', '4 528,00', '3 926,00'),
         tr('Zysk _strata_ netto przypadający akcjonariuszom jednostki dominującej', '2 448,00', '786,00', '569,00', '185,00'), tr('Średnia ważona liczba akcji', '1 857 979,00', '1 855 890,00', '1 857 979,00', '1 855 890,00'),
         tr('Zysk _strata_ na jedną akcję _w PLN_', '1 317,56', '423,52', '306,40', '99,86'), tr('Aktywa razem', '22 227,00', '19 183,00', '5 057,00', '4 553,00'), tr('WYBRANE DANE JEDNOSTKOWE'), tr('Zysk _strata_ netto', '2 542,00', '940,00', '591,00', '222,00'), book=6_454e6)
assert {k['key']: k['now'] for k in g.key_figures(lpp['figures'])} == {'revenue': 19_470e6, 'net': 2_448e6}, lpp
bit = qs(tr('w tys. PLN'), tr('Przychody ze sprzedaży', '80 087 085,00', '101 310 402,00', '18 711 936,00', '23 913 703,00'), tr('Kapitał własny', '237 198 398,00', '236 421 687,00', '54 313 610,00', '55 935 289,00'), book=237.2e6)
assert bit['figures'][0]['now'] == 80_087_085, bit
cps = g.detail(page('QSr', [('STRONA TYTUŁOWA', tr('okres od 2026-07-01 do 2026-09-30')), ('WYBRANE DANE FINANSOWE', tr('w tys. PLN') + tr('dane w mln zł oraz mln EUR') + tr('3 kwartał narastająco / 2026 okres od 2026-01-01 do 2026-09-30', '3 kwartał / 2025 okres od 2025-01-01 do 2025-09-30')
    + tr('Przychody ze sprzedaży', '11 000,00', '10 600,00', '2 570,00', '2 500,00') + tr('Zysk netto', '423,00', '257,00', '98,80', '60,60') + tr('Zysk na jedną akcję _nie w milionach_', '0,77', '0,47', '0,18', '0,11'))]))
assert g.key_figures(cps['figures'])[0]['now'] == 11_000e6 and cps['span'] == ['2026-01-01', '2026-09-30'] and len(cps['figures']) == 3, cps
# Nazwy wierszy przy stracie i u banków
key = lambda *labels: {k['key']: labels[int(k['now'])] for k in g.key_figures([{'label': l, 'now': i, 'prev': 1, 'perShare': False} for i, l in enumerate(labels)])}
assert key('(Strata) operacyjna', '(Strata) netto z działalności kontynuowanej', 'Zysk/(strata) netto z działalności zaniechanej', '(Strata) netto') == {
    'operating': '(Strata) operacyjna', 'net': '(Strata) netto', 'netContinuing': '(Strata) netto z działalności kontynuowanej'}
assert key('Zysk brutto', 'Zysk/(strata) netto z działalności zaniechanej', 'Zysk netto z działalności kontynuowanej i zaniechanej') == {'net': 'Zysk netto z działalności kontynuowanej i zaniechanej'}
assert key('Wynik netto na działalności inwestycyjnej', 'Wynik finansowy po opodatkowaniu') == {'net': 'Wynik finansowy po opodatkowaniu'}
# Zysk grupy z udziałem innych właścicieli (PZU: Pekao i Alior) → część akcjonariuszy, opisana.
pzu = [row('VI. Zysk netto, w tym:', 8721, 10580), row('VII. zysk przypisywany właścicielom jednostki dominującej', 4452, 5225), row('VIII. zysk przypisywany właścicielom udziałów niekontrolujących', 4269, 5355)]
pzu = [{**r, 'label': r['label'].split('. ', 1)[1]} for r in pzu]
assert g.key_figures(pzu) == [{'key': 'net', 'now': 4452e6, 'prev': 5225e6, 'owners': True}], g.key_figures(pzu)
assert g.period_summary(pzu) == ('Zysk netto dla akcjonariuszy 4,45 mld zł (−14,8%).', 'negative'), g.period_summary(pzu)
stp = [row('Zysk (strata) netto w tym:', 5, -36), row('zysk (strata) przypadający na udziały niekontrolujące', 3, -4), row('zysk (strata) przypadający na właścicieli jednostki dominującej', 2, -32)]
assert g.key_figures(stp)[0]['now'] == 2e6 and 'strata' in g.period_summary(stp)[0]
bare = [row('Zysk netto, w tym', 127, 98), row('przypadający akcjonariuszom Jednostki Dominującej', 106, 80), row('Kapitał własny', 9, 9), row('Dochody', 1, 1), row('przypadający akcjonariuszom Jednostki Dominującej', 9, 9)]
assert g.key_figures(bare)[0]['now'] == 106e6 and g.key_figures(bare[:1] + bare[2:])[0]['now'] == 127e6
en = [row('Net profit for the period', 10, 9), row('Net profit attributable to non-controlling interests', 4, 3), row('Net profit attributable to shareholders of the parent', 6, 6)]
assert g.key_figures(en)[0]['now'] == 6e6
# KGHM: ta sama kwota → zwykły „Zysk netto”; same akcje i całkowity dochód się nie liczą.
same = [row('Zysk netto', 7516, 1013), row('Zysk netto przypadający akcjonariuszom Jednostki Dominującej', 7516, 1012), row('Całkowity dochód przypadający akcjonariuszom', 1, 1)]
assert g.key_figures(same) == [{'key': 'net', 'now': 7516e6, 'prev': 1013e6}]
# Allegro 2025: przecinek oddziela tysiące
ale = qs(tr('w tys. PLN'), tr('Operating revenue', '5,594,093', '5,172,250', '1,322,062', '1,197,877'), tr('IV. Net profit / _loss_', '682,273', '588,874', '161,243', '136,381'))
assert {k['key']: k['now'] for k in g.key_figures(ale['figures'])} == {'revenue': 5_594_093e3, 'net': 682_273e3}, ale
# Asseco: miliony złotych obok tysięcy euro; PKO: bank bez przychodów
acp = qs(tr('w mln. PLN'), tr('Przychody operacyjne', '14 205,90', '12 254,50', '3 319 136,00', '2 892 600,00'))
assert acp['figures'][0]['now'] == 14_205.9e6, acp
pko = qs(tr('w mln. PLN'), tr('Wynik odsetkowy', '18 499,00', '18 197,00', '4 322,00', '4 295,00'), tr('Współczynnik _%_', '15,30', '17,40', '15,30', '17,40'))
assert g.key_figures(pko['figures']) == [{'key': 'interest', 'now': 18_499e6, 'prev': 18_197e6}] and len(pko['figures']) == 1, pko
# Raport jednostkowy: nagłówki „jednostkowego” nie kończą odczytu
rr = g.detail(page('RR', [('WYBRANE DANE FINANSOWE', tr('w tys.', 'PLN', 'EUR') + tr('ELEMENTY JEDNOSTKOWEGO RACHUNKU') + tr('Razem przychody', '647 584,32', '449 444,53', '151 666,49', '105 629,87') + tr('ELEMENTY JEDNOSTKOWEGO BILANSU') + tr('Aktywa razem', '362 490,06', '345 698,94', '83 002,85', '80 975,11'))]))
assert rr['consolidated'] is False and len(rr['figures']) == 2 and g.key_figures(rr['figures'])[0]['now'] == 647_584_320, rr

# Kolumny niepasujące do kursu euro albo odwrócone lata
assert g.detail(page('SRR', [('WYBRANE DANE FINANSOWE', tr('w tys. PLN') + tr('Przychody', '100', '90', '100', '90'))]))['figures'] == []
rev = g.detail(page('QSr', [('WYBRANE DANE FINANSOWE', tr('w tys. PLN') + tr('2025', '2026') + tr('I. Przychody ze sprzedaży', '430', '860', '100', '200'))]))
assert rev['period'] == 'quarter' and rev['figures'] == [{'label': 'Przychody ze sprzedaży', 'now': 860000.0, 'prev': 430000.0, 'perShare': False}], rev

rb = g.detail(page('RB-W', [('RAPORT BIEŻĄCY', tr('Temat') + tr('Wstępne wyniki') + tr('Podstawa prawna') + tr('Art. 17 MAR') + tr('Treść raportu:') + tr('Zarząd przekazuje wyniki.') + tr('Załączniki') + tr('Plik', 'Opis'))]))
assert rb == {'period': None, 'consolidated': None, 'span': None, 'title': 'Wstępne wyniki', 'text': 'Zarząd przekazuje wyniki.', 'figures': [], 'files': []}, rb
assert g.short_amounts('kapitał 304.489.905,30 zł, dywidenda 12,00 zł na akcję, umowa 1.599.000.000,00 zł i 145 974 690,00 CZK') == (
    'kapitał 304,5 mln zł, dywidenda 12,00 zł na akcję, umowa 1,60 mld zł i 146,0 mln CZK')
assert g.short_amounts('8 529 129 akcji, w 2026 450 000 000 USD') == '8 529 129 akcji, w 2026 450,0 mln USD'
assert g._brackets('w sposób: a_ kwotę 43 zł _słownie: trzy_ pokryć; b_ kwotę') == 'w sposób: a) kwotę 43 zł (słownie: trzy) pokryć; b) kwotę'

# Powiadomienia: do trzech osobno (ze streszczeniem), więcej razem
rep = lambda i, sym, **k: {'id': i, 'symbol': sym, 'company': sym[:3], 'title': '', 'period': None, 'consolidated': None, 'summary': None, 'sentiment': None, **k}
one = server._report_pushes([rep(1, 'SNT.WA', period='annual', consolidated=True, summary='Zysk wzrósł.', sentiment='positive'), rep(2, 'KGH.WA', title='Budżet na 2027')])
assert one == [([1], '🟢 Pozytywne · SNT: Raport roczny grupy', 'Zysk wzrósł.'), ([2], '📄 ESPI · KGH: Budżet na 2027', 'KGH: nowy raport. Szczegóły w aplikacji.')], one
many = server._report_pushes([rep(i, s) for i, s in enumerate(('SNT.WA', 'SNT.WA', 'KGH.WA', 'PKO.WA'))])
assert many == [([0, 1, 2, 3], '📄 Nowe komunikaty ESPI: 4', 'SNT, KGH, PKO')], many
assert server._report_pushes([]) == []
# Prawdziwy komunikat Mirbudu: tekst nie urywa się w pół słowa
_, title, body = server._report_pushes([rep(9, 'MRB.WA', title='Podpisanie umowy na zaprojektowanie i budowę zakładu produkcyjnego samochodów elektrycznych w Jaworznie, woj. śląskie',
                                            summary='MIRBUD podpisał umowę z ElectroMobility Poland. ' * 9, sentiment='positive')])[0]
assert title == '🟢 Pozytywne · MRB: Podpisanie umowy na zaprojektowanie i budowę zakładu produkcyjnego…' and body.endswith('…') and len(body) <= 231, (title, body)

# Limit głównego modelu AI → mniejszy; inny błąd nie zużywa drugiego modelu
class RateLimitError(Exception):
    pass
class FakeGroq:
    def __init__(self, error):
        self.chat = self.completions = self
        self.error, self.used = error, []

    def create(self, model, **kwargs):
        self.used.append(model)
        if model == server.GROQ_TEXT_MODEL:
            raise self.error('limit')
        return 'odpowiedź'
groq = FakeGroq(RateLimitError)
assert server._groq_text(groq, max_tokens=5) == 'odpowiedź' and groq.used == [server.GROQ_TEXT_MODEL, server.GROQ_SMALL_MODEL]
groq = FakeGroq(ValueError)
try:
    server._groq_text(groq)
    raise AssertionError('błąd nie doszedł')
except ValueError:
    assert groq.used == [server.GROQ_TEXT_MODEL]

print('raporty GPW: OK')
