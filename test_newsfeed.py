"""Newsfeed: bez przeglądów rynku przypisanych do każdej spółki z listy,
AI odrzuca wiadomości bez konkretu o spółce."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import server                                    # noqa: E402

fails = []
def check(cond, msg):
    if not cond:
        fails.append(msg)

def n(sym, title, t, **kw):
    return {'symbol': sym, 'title': title, 'publishedAt': f'2026-12-08T{t}:00+00:00', 'url': 'u', 'source': 's', **kw}

ROUNDUP = 'Dow Jones Futures: Tesla, Nvidia, Anthropic, CrowdStrike Lead Big Losers'
per = {
    'NVDA': [n('NVDA', ROUNDUP, '12'), n('NVDA', 'Nvidia wins $5 billion order from Meta', '10', lead='Nvidia said...'),
             n('NVDA', 'Nvidia wins $5 billion order from Meta!', '09')],
    'TSLA': [n('TSLA', ROUNDUP, '12'), n('TSLA', 'Tesla November China sales fall 12%', '11')],
    'SNDK': [n('SNDK', ROUNDUP, '12'), n('SNDK', 'Top 10 stocks to watch', '08', related=['A', 'B', 'C', 'D', 'E'])],
}
c = server._news_candidates(per)
titles = [x['title'] for x in c]
check(ROUNDUP not in titles, f'przegląd rynku: {titles}')
check(titles.count('Nvidia wins $5 billion order from Meta') == 1 and len([t for t in titles if 'Meta' in t]) == 1, f'duplikat: {titles}')
check('Top 10 stocks to watch' not in titles, 'długa lista tickerów')
check(titles == ['Tesla November China sales fall 12%', 'Nvidia wins $5 billion order from Meta'], f'kolejność: {titles}')

parsed = {'items': [{'i': 0, 'relevance': 2, 'sentiment': 'negative', 'summary': 'Sprzedaż Tesli w Chinach spadła o 12%.'},
                    {'i': 1, 'relevance': 0, 'sentiment': 'neutral', 'summary': 'x'}]}
out = server._news_apply_ai(c, parsed)
check([x['symbol'] for x in out] == ['TSLA'] and out[0]['summary'].startswith('Sprzedaż'), f'AI: {out}')
check(len(server._news_apply_ai(c, None)) == 2, 'bez AI zostaje lista po filtrze')
many = [n('AAPL', f'Apple news {i}', f'{10 + i}') for i in range(6)]
check(len(server._news_apply_ai(many, None)) == 3, 'po 3 na spółkę')

if fails:
    print('FAIL:'); [print(' -', f) for f in fails]; sys.exit(1)
print('OK test_newsfeed')
