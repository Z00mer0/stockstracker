"""Kalendarz GPW z Bankiera (gpw_calendar.py) i jego użycie na serwerze."""
import datetime
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import gpw_calendar as g                          # noqa: E402
import server                                     # noqa: E402

TZ = server._WARSAW
def page(name, events):
    item = lambda d, text, kind: (f'<div class="m-quotes-calendar-list__item" data-timestamp="{int(datetime.datetime.fromisoformat(d).replace(tzinfo=TZ).timestamp())}">'
        f'<div class="m-quotes-calendar-list__date">x</div><div class="m-quotes-calendar-list__event"><div class="m-quotes-calendar-list__info">{text}</div>'
        f'<div class="a-quotes-badge"><span class="value">{kind}</span></div></div></div>')
    return f'<a href="/gielda/notowania/akcje/{name}/wyniki-finansowe">W</a>' + ''.join(item(*e) for e in events)
def table(*rows):
    td = lambda c: f'<td class=""><span data-raw-value="&#34;x&#34;">{c}</span></td>'
    return '<table><tr><th>Spółka</th></tr>' + ''.join('<tr class="">' + td(f'<a href="/gielda/notowania/akcje/{r[0]}/dywidendy">{r[0]}</a>') + ''.join(map(td, r[1:])) + '</tr>' for r in rows) + '</table>'

# Prawdziwe wpisy CD Projektu z 22.12.2026
CDR = [('2026-03-19', 'Publikacja jednostkowego oraz skonsolidowanego raportu za 2025 rok.', 'Wyniki spółek'),
       ('2026-06-23', 'ZWZA ws. m.in. podziału zysku za rok 2025.', 'WZA'), ('2026-11-24', 'Publikacja skonsolidowanego raportu za III kwartał 2026 roku.', 'Wyniki spółek'),
       ('2026-12-21', 'Pierwszy dzień notowań bez dywidendy 1,20&nbsp;zł na akcję.', 'Dywidendy'),
       ('2026-12-22', 'Dzień ustalenia prawa do zaliczki na poczet dywidendy za rok obrotowy 2026, w wysokości 1,20 zł na akcję.', 'Dywidendy'),
       ('2026-12-29', 'Wypłata zaliczki na poczet dywidendy za rok obrotowy 2026, w wysokości 1,20 zł na akcję.', 'Dywidendy')]
name, events = g.company_page(page('CDPROJEKT', CDR), TZ)
assert name == 'CDPROJEKT' and events[0][0] == '2026-03-19' and len(events) == 6, events
divs = g.dividend_table(table(['CDPROJEKT', '2026-12-18', '1,20 zł', '0,40%', 'odcięta od kursu', '2026-12-29'], ['PEPCO', '2027-02-16', '1,00 zł', '2%', 'proponowana', '2027-03-11'],
                              ['STALEXP', '-- --', '0,74 zł', '35%', 'uchwalona', '-- --']))
assert set(divs) == {'CDPROJEKT', 'PEPCO'}
e = g.entry(events, divs['CDPROJEKT'], '2026-12-22')
assert e['dividends'] == [{'exDate': '2026-12-21', 'payDate': '2026-12-29', 'amount': 1.2, 'currency': 'PLN', 'proposed': False}], e      # bez powtórki z tabeli
assert e['earnings'] == '2027-03-18' and e['estimated']                      # bez ogłoszonego terminu: rok temu, ten sam dzień tygodnia
assert g.entry(events, [], '2026-12-30')['dividends'] == []
e = g.entry([('2027-03-24', 'Publikacja raportu', 'Wyniki spółek')] + events, [], '2026-12-22')
assert e['earnings'] == '2027-03-24' and not e['estimated']
e = g.entry([], divs['PEPCO'], '2026-12-22')
assert e['dividends'][0]['exDate'] == '2027-02-17' and e['dividends'][0]['proposed'] and e['earnings'] is None
assert g.next_session('2026-12-23') == '2026-12-28' and g.next_session('2026-12-30') == '2027-01-04'      # Wigilia i Sylwester bez sesji
assert g._money('dywidendy 6,9 eurocenta na akcję') == (0.069, 'EUR') and g._money('zaliczki 1 200,50 zł na') == (1200.5, 'PLN') and g._money('dywidendy') == (None, None)
# strona spółki bez dnia wypłaty (Text) — z tabeli
txt = g.entry([('2026-12-23', 'Pierwszy dzień notowań bez dywidendy 1,21 zł na akcję.', 'Dywidendy')], [{'last': '2026-12-22', 'pay': '2027-01-04', 'amount': 1.21, 'currency': 'PLN', 'proposed': False}], '2026-12-22')
assert [(d['exDate'], d['payDate']) for d in txt['dividends']] == [('2026-12-23', '2027-01-04')]
# dwie wypłaty: kwoty łączą dzień odcięcia z wypłatą
two = [('2027-01-05', 'Pierwszy dzień notowań bez dywidendy 0,35 zł na akcję.', 'Dywidendy'), ('2027-01-19', 'Pierwszy dzień notowań bez dywidendy 0,65 zł na akcję.', 'Dywidendy'),
       ('2027-01-21', 'Wypłata dywidendy 0,35 zł na akcję.', 'Dywidendy'), ('2027-02-10', 'Wypłata dywidendy 0,65 zł na akcję.', 'Dywidendy')]
assert [(d['exDate'], d['payDate']) for d in g.entry(two, [], '2026-12-22')['dividends']] == [('2027-01-05', '2027-01-21'), ('2027-01-19', '2027-02-10')]

# ── Serwer: GPW z Bankiera bez pytania Yahoo, propozycje oznaczone ───────────
os.environ.pop('FINNHUB_TOKEN', None)
far = [('2099-03-19', 'Publikacja raportu za 2098 rok.', 'Wyniki spółek'), ('2099-06-22', 'Pierwszy dzień notowań bez dywidendy 2 zł na akcję.', 'Dywidendy'), ('2099-07-01', 'Wypłata dywidendy 2 zł na akcję.', 'Dywidendy')]
asked = []
def fake(path):
    asked.append(path)
    if path == 'dywidendy':
        return table(['PEPCO', '2099-02-16', '1,00 zł', '2%', 'proponowana', '2099-03-11'])
    if '/ZLA/' in path:
        return '<html>przebudowa</html>'
    return page({'KGH': 'KGHM', 'PCO': 'PEPCO'}[path.split('/')[2]], far if '/KGH/' in path else [])
def refuse(*a):
    raise OSError('blokada')
server._bankier_page, server._get_yf_opener, server._yf_quotesummary, server._gpw_isins = fake, lambda: refuse(), refuse, refuse
got = server._company_calendar(['KGH.WA', 'PCO.WA', 'ZLA.WA'])
assert got['KGH.WA']['earnings'] == '2099-03-19' and got['ZLA.WA'] is None and asked.count('dywidendy') == 1, got
up = {d['symbol']: d for d in server._upcoming_dividends(['KGH.WA', 'PCO.WA'])}
assert up['KGH.WA'] == {'symbol': 'KGH.WA', 'exDate': '2099-06-22', 'payDate': '2099-07-01', 'amount': 2.0, 'proposed': False, 'amountApprox': False, 'currency': 'PLN', 'isManual': False}, up
assert up['PCO.WA']['proposed'] and up['PCO.WA']['payDate'] == '2099-03-11'
# Od 1 stycznia strona spółki nie ma zeszłorocznych raportów: orientacyjny termin z listy raportów GPW
days = [(datetime.date.today() - datetime.timedelta(days=n)).isoformat() for n in (300, 200, 40)]
row = lambda d, number, isin='PLTEST000012': {'at': f'{d} 08:00:00', 'number': number, 'isin': isin}
assert got['PCO.WA']['earnings'] is None and got['PCO.WA']['partial']           # lista GPW nie odpowiada: bez daty, ponowna próba za godzinę
server._gpw_isins, server._gpw_page = lambda: {'PCO': 'PLTEST000012'}, lambda q: q
server.gpw_reports.listing = lambda html: [row(d, d[:4]) for d in days] + [row(days[0], days[0][:4])] + [row('2026-01-19', '1/2026'), row(days[1], days[1][:4], 'PLINNA000019')]
e = server._fetch_gpw_calendar('PCO.WA', datetime.date.today().isoformat())
assert e['earnings'] == (datetime.date.fromisoformat(days[0]) + datetime.timedelta(days=364)).isoformat() and e['estimated'] and 'partial' not in e, e
assert server.gpw_reports.periodic_days([row('2026-03-19', '2025'), row('2026-01-19', '1/2026'), row('2026-02-01', '')]) == ['2026-03-19']
assert server._company_calendar(['ASML.AS'])['ASML.AS']['noSource']           # inna giełda bez Yahoo: „nie mamy źródła”, a nie „spróbuj później”
assert server._company_calendar(['ETFBW20TR.WA']) == {}                       # ETF z GPW nie ma raportów
print('OK test_gpw_calendar')
