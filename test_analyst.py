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

if fails:
    print('FAIL:'); [print(' -', f) for f in fails]; sys.exit(1)
print('OK test_analyst')
