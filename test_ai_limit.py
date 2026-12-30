"""Limit nowych analiz AI na konto: wspólnego klucza Groq nie zużyje jedno konto."""
import json
import os
import sys
import threading
import time
import types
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

# Plan Darmowy: billing.FREE_AI różnych analiz w miesiącu; powrót do obejrzanej i nieudana nic nie kosztują
seen = []


class Db:
    __enter__ = lambda self: self
    __exit__ = lambda self, *a: None
    cursor = lambda self: self

    def execute(self, sql, args):
        assert 'INSERT INTO ai_free' in sql
        if args[2] not in seen:
            seen.append(args[2])


def answer(*a, **kw):
    asked.append(a)
    chunk = types.SimpleNamespace(choices=[types.SimpleNamespace(finish_reason='stop', delta=types.SimpleNamespace(content='Tekst'))])
    return [chunk]


def broken(*a, **kw):
    raise RuntimeError('AI nie działa')


server._is_pro, server._ai_free_used, server._conn, server._groq_text = (lambda u: False), (lambda u: list(seen)), Db, broken
look = lambda key: call('/api/portfolio-review', {'context': {'positions': [1]}, 'portfolioKey': key})
assert look('a')[0] == 200 and seen == []
server._groq_text = answer
for key in ('a', 'b', 'a', 'c', 'b'):
    assert look(key)[0] == 200 and b'Tekst' in look(key)[1], key
assert seen == ['review:a', 'review:b', 'review:c'] and server.billing.FREE_AI == 3
asked.clear()
assert look('d') == (402, {'error': 'ai_free_used'}) and not asked and look('c')[0] == 200
assert call('/api/financials/summary?symbol=AAPL') == (402, {'error': 'ai_free_used'})
assert call('/api/analyze', {'symbol': 'AAPL', 'period': 'annual'}) == (402, {'error': 'ai_free_used'})
assert call('/api/espi-digest?symbols=PKO.WA') == (402, {'error': 'pro_required'})
server._is_pro = lambda u: True
assert look('d')[0] == 200 and len(seen) == 3

# /api/analyze i /api/financials/summary potrzebują bazy, więc sprawdzamy sam kod
src = Path(server.__file__).read_text()
for path in ('/api/portfolio-review', '/api/analyze', '/api/financials/summary', '/api/espi-digest', '/api/financials/upload'):
    start = max(src.find(f"elif path == '{path}'"), src.find(f"elif path.startswith('{path}')"))
    assert start > 0, path
    block = src[start:src.index('_GroqClient(api_key', start)]
    assert '_ai_limited(username)' in block, path
print('OK test_ai_limit')
