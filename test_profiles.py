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
PROFILES = {'NVDA': ('Technology', 'Semiconductors'), 'CDR.WA': ('Communication Services', 'Electronic Gaming & Multimedia'), 'PKO.WA': ('Financial Services', 'Banks—Regional')}
def fake_search(symbol):
    calls.append(symbol)
    if symbol == 'BROKEN':
        raise RuntimeError('yahoo down')
    s, i = PROFILES.get(symbol, ('', ''))
    # Wyszukiwarka podaje też inne spółki o podobnym symbolu — liczy się tylko dokładnie ten
    return [{'symbol': symbol + 'X', 'sector': 'Energy', 'industry': 'Oil'}] + ([{'symbol': symbol, 'sector': s, 'industry': i}] if s else [])
server._symbol_search = fake_search
server.os.environ.pop('FINNHUB_TOKEN', None)
server.DATABASE_URL = ''
server._PROFILE_SINCE = server.datetime.datetime.now(server.datetime.timezone.utc) - server.datetime.timedelta(days=1)

def fresh():
    calls.clear()
    server._PROFILE_PAUSE['until'] = 0

r = server._symbol_profiles(['NVDA', 'CDR.WA', 'PKO.WA', 'UNKNOWN'])
check(r == {'NVDA': {'sector': 'Technology', 'industry': 'Semiconductors'},
            'CDR.WA': {'sector': 'Communication Services', 'industry': 'Electronic Gaming & Multimedia'},
            'PKO.WA': {'sector': 'Financial Services', 'industry': 'Banks - Regional'}}, f'profile: {r}')
check(sorted(calls) == ['CDR.WA', 'NVDA', 'PKO.WA', 'UNKNOWN'], f'zapytania: {calls}')

calls.clear()
r2 = server._symbol_profiles(['NVDA', 'UNKNOWN'])
check(calls == [] and r2 == {'NVDA': r['NVDA']}, f'zapamiętane, nieznane nie ponawiane od razu: {calls} {r2}')

# Puste sprawdzone ponad 7 dni temu — ponowna próba
server._PROFILE_MEM['UNKNOWN'] = (time.time() - 8 * 86400, None, None)
server._symbol_profiles(['UNKNOWN'])
check(calls == ['UNKNOWN'], f'ponowna próba po 7 dniach: {calls}')

# Awaria źródła: nic nie zapisujemy, chwilę nie pytamy, potem znowu
fresh()
server._symbol_profiles(['BROKEN'])
server._symbol_profiles(['BROKEN'])
check(calls == ['BROKEN'] and 'BROKEN' not in server._PROFILE_MEM, f'awaria: {calls}')
fresh()
server._symbol_profiles(['BROKEN'])
check(calls == ['BROKEN'], f'po przerwie znowu: {calls}')

# Zapis sprzed zmiany źródła: pokazywany, gdy źródło milczy, a potem zastąpiony
old = server._PROFILE_SINCE.timestamp() - 60
server._PROFILE_MEM['NVDA'] = (old, None, 'Media')
check(server._symbol_profiles(['NVDA'])['NVDA']['sector'] == 'Communication Services', 'stary zapis w czasie przerwy')
fresh()
check(server._symbol_profiles(['NVDA']) == {'NVDA': r['NVDA']}, 'stary zapis odświeżony')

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
