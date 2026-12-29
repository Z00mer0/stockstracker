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

# Porady i rankingi to nie wiadomości; zwykłe nagłówki zostają.
for bad in ("Not Nvidia. Not Broadcom. Here’s My Top AI Chip Stock to Buy Ahead of 2027", 'Should You Buy Tesla Before January?', 'Better AI Stock: Nvidia vs. AMD', '3 Stocks to Buy Now',
            'NVIDIA Corporation (NVDA): Underweight Position Weighed on Relative Returns', "If You'd Invested $1,000 in Apple"):
    check(server._NEWS_ADVICE.search(bad), f'porada przeszła: {bad}')
for good in ('Nvidia to buy Israeli startup for $700 million', 'Apple tops estimates as iPhone sales rise 8%', 'Tesla stock falls after China sales drop', 'Goldman raises Nvidia target to $250', 'Musk says Tesla will not sell Bitcoin'):
    check(not server._NEWS_ADVICE.search(good), f'wiadomość odpadła: {good}')
one = [n('AAPL', 'Apple sales rise 8%', '10', lead='Revenue reached $102 billion.')]
ai = lambda s: server._news_apply_ai(one, {'items': [{'i': 0, 'relevance': 2, 'sentiment': 'positive', 'summary': s}]})[0]
check(ai('Sprzedaż wzrosła o 8%, do 102 mld USD.')['summary'], 'liczby ze źródła')
check(server._pl_units('$1,250.5 billion, $5B, 30-million, 1,000 shares') == '$1250.5 mld, $5 mld, 30 mln, 1000 shares', server._pl_units('$1,250.5 billion, $5B, 30-million, 1,000 shares'))
one = [n('TSLA', 'Tesla Door-Handle Probe Grows to 3.7 Million Vehicles From 174,000', '10')]
check(ai('Kontrola klamek obejmuje 3,7 mln aut zamiast 174 tys.')['summary'] and ai('Kontrola obejmuje 3,7 miliona aut.')['summary'], 'Million wielką literą i „miliona”')
check(ai('Kontrola obejmuje 3,8 mln aut.')['summary'] is None, 'zmyślone miliony')
one = [n('AAPL', 'Apple sales rise 8%', '10', lead='Revenue reached $102 billion.')]
check(ai('Sprzedaż wzrosła o 12%.')['summary'] is None and ai('Sprzedaż wzrosła o 12%.')['sentiment'] is None, 'zmyślona liczba')

# Spółki z GPW: raporty ESPI jako wiadomości, po 3 na spółkę, czas w UTC jak w pozostałych.
rep = lambda sym, at, title='', period=None, **kw: {'symbol': sym, 'at': f'2026-12-{at}:00+01:00', 'title': title, 'period': period, 'summary': 's', 'sentiment': 'positive', 'system': 'ESPI', 'url': 'g', **kw}
esp = server._news_from_reports([rep('SNT.WA', '23T10:00', 'Umowa'), rep('SNT.WA', '22T23:10', period='annual'), rep('SNT.WA', '21T10:00'), rep('SNT.WA', '20T10:00', 'A'), rep('SNT.WA', '19T10:00', 'B'),
                                 rep(None, '23T10:00', 'Spółka bez tickera'), rep('MRB.WA', '18T00:30', 'C')])
check([(x['symbol'], x['title']) for x in esp] == [('SNT.WA', 'Umowa'), ('SNT.WA', 'Raport roczny'), ('SNT.WA', 'A'), ('MRB.WA', 'C')], f'ESPI: {esp}')
check(esp[-1]['publishedAt'] == '2026-12-17T23:30:00+00:00' and esp[0]['source'] == 'ESPI', f'czas: {esp[-1]}')
check(server._news_reports(['AAPL']) == [], 'bez spółek z GPW')

if fails:
    print('FAIL:'); [print(' -', f) for f in fails]; sys.exit(1)
print('OK test_newsfeed')
