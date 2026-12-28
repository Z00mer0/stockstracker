"""Sektor i branża spółek: pobieranie (Yahoo), zapamiętanie, limit nowych na raz."""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import server                                    # noqa: E402

fails = []
def check(cond, msg):
    if not cond:
        fails.append(msg)

calls = []
PROFILES = {'NVDA': ('Technology', 'Semiconductors'), 'CDR.WA': ('Communication Services', 'Electronic Gaming & Multimedia')}
def fake_qs(symbol, modules):
    calls.append(symbol)
    if symbol == 'BROKEN':
        raise RuntimeError('yahoo down')
    s, i = PROFILES.get(symbol, ('', ''))
    return {'assetProfile': {'sector': s, 'industry': i}}
server._yf_quotesummary = fake_qs
server.os.environ.pop('FINNHUB_TOKEN', None)
server.DATABASE_URL = ''

r = server._symbol_profiles(['NVDA', 'CDR.WA', 'BROKEN', 'UNKNOWN'])
check(r == {'NVDA': {'sector': 'Technology', 'industry': 'Semiconductors'},
            'CDR.WA': {'sector': 'Communication Services', 'industry': 'Electronic Gaming & Multimedia'}}, f'profile: {r}')
check(sorted(calls) == ['BROKEN', 'CDR.WA', 'NVDA', 'UNKNOWN'], f'zapytania: {calls}')

calls.clear()
r2 = server._symbol_profiles(['NVDA', 'BROKEN'])
check(calls == [] and r2 == {'NVDA': r['NVDA']}, f'zapamiętane, puste nie ponawiane od razu: {calls} {r2}')

# Puste sprawdzone ponad 7 dni temu — ponowna próba
server._PROFILE_MEM['BROKEN'] = (time.time() - 8 * 86400, None, None)
calls.clear()
server._symbol_profiles(['BROKEN'])
check(calls == ['BROKEN'], f'ponowna próba po 7 dniach: {calls}')

# Limit nowych spółek w jednym zapytaniu
calls.clear()
many = [f'X{i}' for i in range(30)]
server._symbol_profiles(many)
check(len(calls) == server._PROFILE_FETCH_MAX, f'limit: {len(calls)}')

# Yahoo milczy, a Finnhub zna tylko branżę — sektor z branży; nieznana branża zostaje bez sektora
for sym, industry, want in (('IREN', 'Semiconductors', 'Technology'), ('XX', 'Coś nowego', None)):
    server._PROFILE_MEM[sym] = (time.time(), None, industry)
    got = server._symbol_profiles([sym])
    check(got == {sym: {'sector': want, 'industry': industry}}, f'sektor z branży: {got}')

if fails:
    print('FAIL:'); [print(' -', f) for f in fails]; sys.exit(1)
print('OK test_profiles')
