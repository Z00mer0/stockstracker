"""Dane z SEC po jednym pojęciu (companyconcept) zamiast całego companyfacts,
który przy dużych spółkach przekraczał limit pamięci serwera.

  1. _fetch_sec_edgar_financials nie pobiera companyfacts, tylko pojęcia,
  2. brak pojęcia (404) = pusto, bez kolejnych zapytań (cache),
  3. wynik liczony jak dawniej z danych pojęć.
"""
import io
import json
import sys
import urllib.error
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import server                                    # noqa: E402

fails = []
def check(cond, msg):
    if not cond:
        fails.append(msg)

def fy(end, val):
    return {'start': end[:4] + '-01-01', 'end': end, 'val': val, 'fp': 'FY', 'form': '10-K', 'filed': end[:4] + '-02-15'}

CONCEPTS = {
    'Revenues': {'USD': [fy('2024-12-31', 1000.0), fy('2025-12-31', 1200.0)]},
    'NetIncomeLoss': {'USD': [fy('2024-12-31', 100.0), fy('2025-12-31', 150.0)]},
    'CommonStockSharesOutstanding': {'shares': [fy('2025-12-31', 50.0)]},
}
urls = []

def fake_urlopen(req, timeout=0):
    url = req.full_url
    urls.append(url)
    concept = url.rsplit('/', 1)[1][:-5]
    if 'companyconcept' not in url or concept not in CONCEPTS:
        raise urllib.error.HTTPError(url, 404, 'Not Found', {}, None)
    return io.BytesIO(json.dumps({'units': CONCEPTS[concept]}).encode())

server.urllib.request.urlopen = fake_urlopen
server._sec_get_cik = lambda s: '0000000001'
server._SEC_RATE['last'] = 0.0

d = server._fetch_sec_edgar_financials('TEST', 'annual')
check(not any('companyfacts' in u for u in urls), 'pobrano companyfacts')
check(d and [p['date'] for p in d['periods']] == ['2025-12-31', '2024-12-31'], f'okresy: {d and d["periods"]}')
check(d and d['periods'][0]['revenue'] == 1200.0 and d['periods'][0]['netIncome'] == 150.0, f'liczby: {d and d["periods"][0]}')
n = len(urls)
server._fetch_sec_edgar_financials('TEST', 'quarterly')
check(len(urls) == n, f'drugie wywołanie bez cache: {len(urls) - n} zapytań')

if fails:
    print('FAIL:'); [print(' -', f) for f in fails]; sys.exit(1)
print('OK test_sec_concepts')
