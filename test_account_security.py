"""Konto: limity prób logowania, sesje po zmianie hasła, potwierdzanie hasłem, zapis portfela."""
import http.client
import json
import os
import sys
import tempfile
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

os.environ.pop('DATABASE_URL', None)
os.environ['TRUSTED_PROXY_COUNT'] = '1'
os.environ['RENDER'] = 'true'
sys.path.insert(0, str(Path(__file__).parent))
import server                                    # noqa: E402

tmp = tempfile.TemporaryDirectory()
server.BASE, server.USERS_FILE = Path(tmp.name), Path(tmp.name) / 'users.json'
server.hash_password = lambda p: server.bcrypt.hashpw(p.encode(), server.bcrypt.gensalt(4)).decode()     # szybkie hashe, tylko w teście
server._DUMMY_HASH = server.hash_password('x')
srv = ThreadingHTTPServer(('127.0.0.1', 0), server.Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()


def post(path, body, ip='1.1.1.1', cookie='', hop='9.9.9.9'):
    """→ (status, odpowiedź, ciasteczko). Jak na produkcji: użytkownik, Vercel, pośrednik Rendera."""
    req = urllib.request.Request(f'http://127.0.0.1:{srv.server_port}{path}', data=json.dumps(body).encode(), headers={
        'Content-Type': 'application/json', 'X-Forwarded-For': f'{ip}, {hop}, 10.0.0.1', 'CF-Connecting-IP': hop, 'Cookie': cookie})
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read() or 'null'), (r.headers.get('Set-Cookie') or '').split(';')[0]
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or 'null'), ''


login = lambda pw, ip, user='anna', **kw: post('/api/login', {'username': user, 'password': pw}, ip, **kw)
status, _, phone = post('/api/register', {'username': 'anna', 'password': 'haslo-pierwsze'}, '1.0.0.1')
assert status == 200 and phone

# 1. Limit prób: osobno dla każdej osoby, choć wszyscy przychodzą przez tego samego pośrednika.
tries = [login('x', '2.0.0.1', 'ktos')[0] for _ in range(11)]
assert tries == [401] * 10 + [429], tries
status, _, laptop = login('haslo-pierwsze', '2.0.0.2')
assert status == 200, 'cudze próby zablokowały logowanie'
# Podrabiany adres: zatrzymuje limit pośrednika.
tries = [login('x', f'3.0.{i}.1', f'nikt{i}', hop='8.8.8.8')[0] for i in range(server._RL_HOP_MAX + 1)]
assert set(tries[:-1]) == {401} and tries[-1] == 429, tries

# 2. Nowe kody odzyskiwania tylko z hasłem.
assert post('/api/recovery-codes', {}, cookie=phone)[0] == 403
assert post('/api/recovery-codes', {'password': 'zle'}, cookie=phone)[0] == 403
assert 'recovery_codes' not in server.load_users()['anna']
assert len(post('/api/recovery-codes', {'password': 'haslo-pierwsze'}, cookie=phone)[1]['codes']) == 8

# 3. Zmiana hasła kończy inne sesje, obecna działa dalej; cudze konta bez zmian.
other = post('/api/register', {'username': 'jan', 'password': 'haslo-drugie'}, '1.0.0.2')[2]
assert post('/api/change-password', {'current_password': 'haslo-pierwsze', 'new_password': 'haslo-trzecie'}, cookie=laptop)[0] == 200
codes = lambda cookie: post('/api/recovery-codes', {'password': 'zle'}, cookie=cookie)[0]
assert (codes(phone), codes(laptop), codes(other)) == (401, 403, 403)

# 4. Zapis bez listy pozycji albo transakcji niczego nie kasuje; pusty portfel wolno zapisać.
pid = post('/api/portfolios', {'name': 'P', 'currency': 'PLN'}, cookie=laptop)[1]['id']
url = f'/api/portfolios/{pid}/data'
good = {'portfolio': {'holdings': [{'symbol': 'PKN.WA', 'qty': 1, 'avgPrice': 50, 'currency': 'PLN'}]}, 'transactions': [{'id': 'a', 'type': 'buy', 'symbol': 'PKN.WA', 'qty': 1, 'price': 50, 'date': '2026-01-02'}]}
assert post(url, good, cookie=laptop)[0] == 200
for bad in ({}, {'transactions': []}, {'portfolio': {'holdings': []}}, {**good, 'transactions': 'x'}, {**good, 'portfolio': []}, {**good, 'portfolio': {'holdings': None}}):
    assert post(url, bad, cookie=laptop)[0] == 400, bad
assert len(server.load_portfolio_data(pid)['transactions']) == 1
assert post(url, {'portfolio': {'holdings': []}, 'transactions': []}, cookie=laptop)[0] == 200

# 5. Limit nieudanych prób na jedno konto, z różnych adresów; inne konta działają.
server._rl_store.clear()
tries = [login('x', f'4.0.0.{i}', hop=f'4.4.4.{i}')[0] for i in range(server._RL_ACC_MAX + 1)]
assert tries == [401] * server._RL_ACC_MAX + [429], tries
assert login('haslo-trzecie', '5.0.0.1')[0] == 429 and login('haslo-drugie', '5.0.0.2', 'jan')[0] == 200

# 6. Słabe hasła i adresy powiadomień.
server._rl_store.clear()
for i, bad in enumerate(('krotkie', '12345678', 'Haslo123', 'aaaaaaaa', 'nowekonto')):
    assert post('/api/register', {'username': 'nowekonto', 'password': bad}, f'6.0.0.{i}')[0] == 400, bad
assert post('/api/change-password', {'current_password': 'haslo-drugie', 'new_password': 'qwerty123'}, cookie=other)[0] == 400
ok = server._push_endpoint_ok
assert all(map(ok, ('https://fcm.googleapis.com/fcm/send/a:b', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/Q', 'https://wns2-by3p.notify.windows.com/w/?token=x')))
assert not any(map(ok, ('http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://zla.example/fcm.googleapis.com', 'https://fcm.googleapis.com@zla.example/x',
                        'https://fcm.googleapis.com:8080/x', 'https://xgoogleapis.com/x', '', None, {}, 'https://[zly')))

# 7. Logowanie dwuetapowe włącza się tylko z hasłem.
post('/api/2fa/setup', {}, cookie=other)
assert post('/api/2fa/enable', {'code': '000000'}, '7.0.0.1', other)[0] == 403
assert post('/api/2fa/enable', {'code': '000000', 'password': 'haslo-drugie'}, '7.0.0.1', other)[0] == 400

# 8. Wyłączanie logowania dwuetapowego też liczy nieudane próby hasła.
server._rl_store.clear()
tries = [post('/api/2fa/disable', {'password': 'zle'}, f'8.0.0.{i}', other, hop=f'8.8.8.{i}')[0] for i in range(server._RL_ACC_MAX + 1)]
assert tries == [403] * server._RL_ACC_MAX + [429], tries

# 9. Poza Renderem nagłówka CF-Connecting-IP nikt nie sprawdza, więc nie może omijać limitu pośrednika.
server._rl_store.clear()
del os.environ['RENDER']
tries = [login('x', f'9.0.{i}.1', f'nikt{i}', hop=f'9.9.{i}.9')[0] for i in range(server._RL_HOP_MAX + 1)]
assert set(tries[:-1]) == {401} and tries[-1] == 429, tries

# 10. Hasło dłuższe niż przyjmuje bcrypt: zrozumiały komunikat. Nazwy kont demo (kasowanych po dobie) są zajęte.
server._rl_store.clear()
status, answer, _ = post('/api/register', {'username': 'dlugie', 'password': 'ąćęł' * 10}, '10.0.0.1')
assert status == 400 and 'za długie' in answer['error'], answer
assert post('/api/register', {'username': 'demo-1-abc', 'password': 'haslo-czwarte'}, '10.0.0.2')[0] == 409

# 11. HEAD nie zdradza plików z katalogu serwera.
for name in ('/server.py', '/.git/config', '/assets/../../../server.py'):
    c = http.client.HTTPConnection('127.0.0.1', srv.server_port)
    c.request('HEAD', name)
    assert c.getresponse().status == 404, name

# 12. Obcy, celowo myląc hasło, nie blokuje osoby na jej urządzeniu; ze znanego urządzenia też nie zgaduje się bez końca.
server._rl_store.clear()
def cookies_after(path, body, cookie=''):
    c = http.client.HTTPConnection('127.0.0.1', srv.server_port)
    c.request('POST', path, json.dumps(body), {'X-Forwarded-For': '11.0.0.1', 'Cookie': cookie})
    r = c.getresponse(); r.read()
    return r.status, '; '.join(v.split(';')[0] for k, v in r.getheaders() if k == 'Set-Cookie' and v.startswith(server._DEVICE_COOKIE))
_, device = cookies_after('/api/register', {'username': 'ofiara', 'password': 'haslo-ofiary'})
assert device
for i in range(server._RL_ACC_MAX):
    assert post('/api/login', {'username': 'ofiara', 'password': 'zle'}, f'12.0.0.{i}', hop=f'12.1.0.{i}')[0] == 401
assert post('/api/login', {'username': 'ofiara', 'password': 'haslo-ofiary'}, '12.0.1.1')[0] == 429
assert cookies_after('/api/login', {'username': 'ofiara', 'password': 'haslo-ofiary'}, device)[0] == 200
server._rl_store.clear()
tries = [post('/api/login', {'username': 'ofiara', 'password': 'zle'}, f'13.0.0.{i}', device, hop=f'13.1.0.{i}')[0] for i in range(server._RL_ACC_MAX + 1)]
assert tries[-1] == 429, tries
# 13. NaN i 1e999 nie wchodzą do danych: przeglądarka nie odczytałaby potem odpowiedzi.
for raw in ('{"a": ' + '9' * 400 + '}', '{"a": NaN}', '{"a": -Infinity}', '{"a": 1e999}', '{"a":' + '[' * 200000):
    try:
        server._body_json(raw); assert False, raw[:20]
    except ValueError:
        pass
assert server._body_json('{"a": [1.5, -2, 0, 1e-9, null]}') == {'a': [1.5, -2, 0, 1e-9, None]}
srv.shutdown()
print('OK test_account_security')
