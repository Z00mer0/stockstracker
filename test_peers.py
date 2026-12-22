"""Wskaźniki konkurentów na karcie spółki i suma czterech kwartałów (TTM)."""
import datetime
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import server                                    # noqa: E402

fails = []
def check(cond, msg):
    if not cond:
        fails.append(msg)

TODAY = datetime.date(2026, 12, 22)
def series(kind, *rows):
    return {'meta': {'type': [kind]}, kind: [None if r is None else {'asOfDate': r[0], 'currencyCode': r[2], 'reportedValue': {'raw': r[1]}} for r in rows]}
def ts(*parts):
    return {'timeseries': {'result': list(parts)}}

P = server._peer_from_timeseries
r = P(ts(series('trailingPeRatio', ('2026-06-30', 20.0, 'EUR'), None, ('2026-12-21', 17.5, 'EUR')),
         series('trailingNetIncome', ('2026-09-30', 50, 'EUR'), ('2026-06-30', 40, 'EUR')),
         series('trailingTotalRevenue', ('2026-06-30', 900, 'EUR'), ('2026-09-30', 1000, 'EUR'))), TODAY)
check(r == {'pe': 17.5, 'netMargin': 5.0, 'asOf': '2026-09-30'}, f'najnowsze: {r}')
r = P(ts(series('trailingNetIncome', ('2026-09-30', -50, 'USD')), series('trailingTotalRevenue', ('2026-09-30', 1000, 'USD'))), TODAY)
check(r['pe'] is None and r['netMargin'] == -5.0, f'strata: {r}')
r = P(ts(series('trailingNetIncome', ('2026-09-30', 50, 'EUR')), series('trailingTotalRevenue', ('2026-06-30', 1000, 'EUR'))), TODAY)
check(r['netMargin'] is None, f'różne okresy: {r}')
r = P(ts(series('trailingPeRatio', ('2018-05-01', 11.4, 'PLN'))), TODAY)
check(r == {'pe': None, 'netMargin': None, 'asOf': None}, f'zdjęta z giełdy: {r}')
check(P(None, TODAY)['pe'] is None and P({'timeseries': {'result': None}}, TODAY)['pe'] is None, 'pusta odpowiedź')

q = [{'date': d, 'netIncome': 10, 'revenue': 100} for d in ('2026-09-30', '2026-06-30', '2026-03-31', '2025-12-31', '2025-09-30')]
fin = {'period': 'quarterly', 'periods': q[::-1], 'valuation': {'sharesOutstanding': 8}}
F = server._peer_from_financials
check(F(fin, 50, TODAY) == {'pe': 10.0, 'netMargin': 10.0, 'asOf': '2026-09-30'}, f'sprawozdania: {F(fin, 50, TODAY)}')
check(F(fin, None, TODAY)['pe'] is None, 'bez kursu bez C/Z')
check(F({**fin, 'periods': q[:3]}, 50, TODAY) is None, 'trzy kwartały to nie rok')
check(F({**fin, 'periods': [{**p, 'date': '2024-0' + str(i + 1) + '-01'} for i, p in enumerate(q)]}, 50, TODAY) is None, 'stare sprawozdania')
check(server._ttm(q, 'revenue', 4) == 400 and server._ttm(q[:3], 'revenue', 4) is None and server._ttm(q, 'ebitda', 4) is None, 'ttm')

# Awaria źródła: brak danych, bez wyjątku; wynik pamiętany.
calls = []
real = server.urllib.request.urlopen
def down(req, timeout=0):
    calls.append(1); raise OSError('brak sieci')
server.urllib.request.urlopen = down
check(server._peer_metrics('ITX.MC') == {'pe': None, 'netMargin': None, 'asOf': None}, 'awaria')
server._peer_metrics('ITX.MC')
check(len(calls) == 1, f'pamięć: {len(calls)} zapytań')
server.urllib.request.urlopen = real

if fails:
    print('FAIL:'); [print(' -', f) for f in fails]; sys.exit(1)
print('OK test_peers')
