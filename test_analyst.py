"""Powiadomienia o zmianach rekomendacji analityków: zdarzenia z Yahoo,
zmiana konsensusu z Finnhuba, tekst powiadomienia."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import server                                    # noqa: E402

fails = []
def check(cond, msg):
    if not cond:
        fails.append(msg)

res = {'upgradeDowngradeHistory': {'history': [
    {'epochGradeDate': 2000, 'firm': 'Morgan Stanley', 'action': 'up', 'fromGrade': 'Equal-Weight', 'toGrade': 'Overweight'},
    {'epochGradeDate': {'raw': 1900}, 'firm': 'Goldman Sachs', 'action': 'down', 'fromGrade': 'Buy', 'toGrade': 'Neutral'},
    {'epochGradeDate': 1950, 'firm': 'JPMorgan', 'action': 'main', 'fromGrade': 'Overweight', 'toGrade': 'Overweight'},
    {'epochGradeDate': 100, 'firm': 'Stary', 'action': 'up', 'fromGrade': 'Sell', 'toGrade': 'Buy'},
]}}
ev = server._analyst_events_from_yahoo(res, 1000)
check([e['firm'] for e in ev] == ['Morgan Stanley', 'Goldman Sachs'], f'zdarzenia: {ev}')
check(server._analyst_events_from_yahoo(None, 0) == [], 'brak danych')

t, b = server._analyst_push_text('HOOD', events=ev[:1])
check(t == '⬆️ HOOD: podniesiona ocena' and b == 'Morgan Stanley podnosi: Equal-Weight → Overweight', f'pl: {t!r} {b!r}')
t, b = server._analyst_push_text('HOOD', events=ev, lang='en')
check(t == '↕️ HOOD: rating changes' and 'Goldman Sachs downgrades: Buy → Neutral' in b, f'en: {t!r} {b!r}')

# Ceny docelowe: zmiana przy podtrzymanej ocenie → zdarzenie 'pt'; bez zmiany → pominięte
res_pt = {'upgradeDowngradeHistory': {'history': [
    {'epochGradeDate': 3000, 'firm': 'JPMorgan', 'action': 'main', 'fromGrade': 'Overweight', 'toGrade': 'Overweight',
     'priorPriceTarget': 210, 'currentPriceTarget': 240},
    {'epochGradeDate': 2900, 'firm': 'Citi', 'action': 'reit', 'priorPriceTarget': 300, 'currentPriceTarget': 300},
    {'epochGradeDate': 2800, 'firm': 'UBS', 'action': 'init', 'priorPriceTarget': 0, 'currentPriceTarget': 250},
    {'epochGradeDate': 2700, 'firm': 'Barclays', 'action': 'down', 'fromGrade': 'Overweight', 'toGrade': 'Equal-Weight',
     'priorPriceTarget': {'raw': 1250.5}, 'currentPriceTarget': {'raw': 1100}},
    {'epochGradeDate': 2600, 'firm': 'Bernstein', 'action': 'main', 'priorPriceTarget': 0, 'currentPriceTarget': 0},
]}}
ev_pt = server._analyst_events_from_yahoo(res_pt, 1000)
check([(e['firm'], e['action']) for e in ev_pt] == [('JPMorgan', 'pt'), ('Barclays', 'down')], f'pt zdarzenia: {ev_pt}')
check(ev_pt[1]['pt'] == (1250.5, 1100.0), f'pt z raw: {ev_pt[1]}')
check(ev[0]['pt'] is None, 'bez ceny docelowej pt=None')
t, b = server._analyst_push_text('NVDA', events=ev_pt[:1])
check(t == '⬆️ NVDA: podniesiona cena docelowa' and b == 'JPMorgan podnosi cenę docelową: 210 → 240', f'pt pl: {t!r} {b!r}')
t, b = server._analyst_push_text('NVDA', events=ev_pt[1:], lang='en')
check(t == '⬇️ NVDA: downgrade' and b == 'Barclays downgrades: Overweight → Equal-Weight, target 1,250.50 → 1,100', f'pt en: {t!r} {b!r}')
t, b = server._analyst_push_text('NVDA', events=ev_pt)
check(t == '↕️ NVDA: zmiany rekomendacji' and 'Barclays obniża: Overweight → Equal-Weight, cena docelowa 1 250,50 → 1 100' in b, f'mix pl: {t!r} {b!r}')
cut = [{'ts': 1, 'firm': 'Citi', 'action': 'pt', 'from': '', 'to': '', 'pt': (300.0, 280.0)}]
check(server._analyst_push_text('NVDA', events=cut, lang='en') == ('⬇️ NVDA: price target cut', 'Citi cuts target: 300 → 280'), 'pt cut en')

trend = [
    {'period': '2026-11-01', 'strongBuy': 10, 'buy': 20, 'hold': 5, 'sell': 0, 'strongSell': 0},
    {'period': '2026-12-01', 'strongBuy': 2, 'buy': 8, 'hold': 20, 'sell': 3, 'strongSell': 0},
]
ch = server._consensus_change(trend)
check(ch == ('2026-12-01', 3, 2), f'konsensus: {ch}')
t, b = server._analyst_push_text('META', change=ch)
check(t == '⬇️ META: konsensus analityków' and b == 'Kupuj → Trzymaj', f'konsensus tekst: {t!r} {b!r}')
check(server._consensus_change(trend[:1]) is None, 'jeden miesiąc')
check(server._consensus_change([{'period': '2026-11-01', 'buy': 10}, {'period': '2026-12-01', 'buy': 12}]) is None, 'bez zmiany kategorii')
check(server._consensus_bucket({'buy': 1, 'hold': 1}) is None, 'za mało ocen')

# Strona „Dziś”: od najnowszych, z wydźwiękiem; spółki bez zmian ocen nie ma na liście
signals = {'A': {'events': [{'ts': 100, 'firm': 'X', 'action': 'down', 'from': 'Buy', 'to': 'Hold', 'pt': None}]},
           'B': {'events': [{'ts': 200, 'firm': 'Y', 'action': 'up', 'from': 'Hold', 'to': 'Buy', 'pt': None}]}, 'C': None}
real, server._analyst_signal = server._analyst_signal, lambda s, stamp: signals[s]
ch = server._analyst_changes(['A', 'B', 'C'])
server._analyst_signal = real
check([(c['symbol'], c['sentiment']) for c in ch] == [('B', 'positive'), ('A', 'negative')] and 'Y podnosi: Hold → Buy' in ch[0]['text'], 'zmiany ocen na stronę Dziś')
# Gdy Yahoo odmawia: zmiany z nagłówków Benzingi (z Finnhuba)
def h(title, ts=5000, source='Benzinga'):
    return {'headline': title, 'datetime': ts, 'source': source}
hv = server._analyst_events_from_headlines([
    h('Needham Maintains Buy on Robinhood Markets, Lowers Price Target to $102', 5001),
    h('Rosenblatt Reiterates Buy on Micron Technology, Raises Price Target to $2,000.50', 5002),
    h('Keefe, Bruyette & Woods Downgrades Coinbase Global to Market Perform, Lowers Price Target to $104', 5003),
    h('Keybanc Upgrades Salesforce to Overweight, Announces $345 Price Target', 5004),
    h('Citi Upgrades Nike to Buy', 5005), h('Citi Upgrades Nike to Buy', 5005),
    h('Wedbush Reiterates Outperform on Micron Technology, Maintains $1200 Price Target'),
    h('This Coinbase Analyst Is No Longer Bullish; Here Are Top 5 Downgrades For Tuesday'),
    h('Bank Maintains Buy on Broadcom Stock, Raises Price Target to $5', source='Yahoo'),
    h('Stary Maintains Buy on Nike, Raises Price Target to $5', 10),
], 1000)
check([(e['firm'], e['action'], e['to'], e['pt']) for e in hv] == [
    ('Citi', 'up', 'Buy', None), ('Keybanc', 'up', 'Overweight', (None, 345.0)),
    ('Keefe, Bruyette & Woods', 'down', 'Market Perform', (None, 104.0)),
    ('Rosenblatt', 'pt', '', (None, 2000.5)), ('Needham', 'pt', '', (None, 102.0))], f'nagłówki: {hv}')
check(server._analyst_push_text('HOOD', events=hv[4:]) == ('⬇️ HOOD: obniżona cena docelowa', 'Needham obniża cenę docelową do 102'), 'nagłówek pt pl')
check(server._analyst_push_text('MU', events=hv[3:4], lang='en') == ('⬆️ MU: price target raised', 'Rosenblatt raises target to 2,000.50'), 'nagłówek pt en')
check(server._analyst_push_text('COIN', events=hv[2:3])[1] == 'Keefe, Bruyette & Woods obniża: Market Perform, cena docelowa 104', 'nagłówek ocena')

import io, json, os                              # noqa: E402
now, asked = server.time.time(), []
def fake(req, timeout=0):
    asked.append(req.full_url)
    if 'company-news' in req.full_url and 'symbol=HOOD' in req.full_url:
        return io.BytesIO(json.dumps([h('Needham Maintains Buy on Robinhood Markets, Lowers Price Target to $102', now - 60)]).encode())
    if 'company-news' in req.full_url and 'symbol=NKE' in req.full_url:
        return io.BytesIO(b'[]')
    raise OSError('brak')
real_open, server.urllib.request.urlopen = server.urllib.request.urlopen, fake
os.environ['FINNHUB_TOKEN'] = 'x'
server._YF_REFUSED['until'] = now + 60
check([c['text'] for c in server._analyst_changes(['HOOD', 'NKE'])] == ['Needham obniża cenę docelową do 102'], 'zapasowe źródło ocen')
seen = len(asked)
server._analyst_changes(['HOOD', 'NKE'])
check(len(asked) == seen, 'odpowiedź bez zmian ocen też jest pamiętana')
check(server._analyst_changes(['NKE']) == [], 'brak zmian to nie błąd')
try:
    server._analyst_changes(['MU']); check(False, 'awaria obu źródeł podana jako brak zmian')
except RuntimeError:
    pass
server.urllib.request.urlopen = real_open
server._YF_REFUSED['until'] = 0
del os.environ['FINNHUB_TOKEN']
noon = __import__('datetime').datetime(2026, 12, 29, 12, 0)
check(server._analyst_stamp(noon) != server._analyst_stamp(noon.replace(hour=15)), 'powiadomienie o 15:00 nie bierze porannych danych')

if fails:
    print('FAIL:'); [print(' -', f) for f in fails]; sys.exit(1)
print('OK test_analyst')
