"""Limit nowych analiz AI na konto: wspólnego klucza Groq nie zużyje jedno konto."""
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

os.environ.pop('DATABASE_URL', None)
os.environ['GROQ_API_KEY'] = 'test'
sys.path.insert(0, str(Path(__file__).parent))
import server                                    # noqa: E402

for user, limit in (('anna', server._AI_MAX), ('demo-1-ab', server._AI_MAX_DEMO)):
    assert not any(server._ai_limited(user) for _ in range(limit)), user
    assert server._ai_limited(user), user
assert not server._ai_limited('jan')                                       # limit jest osobny dla konta
server._AI_SEEN['anna'] = [time.time() - server._AI_WINDOW - 1] * server._AI_MAX
assert not server._ai_limited('anna')                                      # po dobie znów wolno

# Każda ścieżka: konto po limicie dostaje 429, zanim cokolwiek pójdzie do AI
asked = []
server._groq_text = server._groq_vision = lambda *a, **kw: asked.append(a)
server.get_username, server._is_pro = (lambda h: 'ola'), (lambda u: True)
server._own_financials = lambda u, s: {'annual': {'currency': 'PLN', 'periods': []}}
server._stored_profile = lambda s: (None, None)
srv = ThreadingHTTPServer(('127.0.0.1', 0), server.Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()


def call(path, body=None):
    req = urllib.request.Request(f'http://127.0.0.1:{srv.server_port}{path}', headers={'Content-Type': 'application/json'},
                                 data=None if body is None else json.dumps(body).encode())
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


review = ('/api/portfolio-review', {'context': {'positions': [1]}, 'force': True})
server._AI_SEEN['ola'] = [time.time()] * server._AI_MAX
for path, body in (review, ('/api/espi-digest?symbols=PKO.WA', None),
                   ('/api/financials/upload', {'symbol': 'AAPL', 'image_b64': 'iVBORw0KGgo='})):
    assert call(path, body) == (429, {'error': 'err_ai_limit'}), path
assert not asked
server._AI_SEEN.clear()
assert call(*review)[0] == 200 and len(asked) == 1 and len(server._AI_SEEN['ola']) == 1

# /api/analyze i /api/financials/summary potrzebują bazy, więc sprawdzamy sam kod
src = Path(server.__file__).read_text()
for path in server._PRO_PATHS | {'/api/financials/upload'}:
    start = max(src.find(f"elif path == '{path}'"), src.find(f"elif path.startswith('{path}')"))
    assert start > 0, path
    block = src[start:src.index('_GroqClient(api_key', start)]
    assert '_ai_limited(username)' in block, path
print('OK test_ai_limit')
