"""Bezpieczeństwo API (z audytu 12.2026):
  1. nie ma publicznej listy kont (/api/users zwracało loginy bez logowania),
  2. odpowiedzi 500 nie zawierają treści wyjątku (zdradzała SQL i nazwy tabel).
  3. duże odpowiedzi są skompresowane (transfer), i dają się odczytać.
"""
import re
import sys
from pathlib import Path

src = (Path(__file__).parent / 'server.py').read_text()
fails = []
if re.search(r"path == '/api/users'", src):
    fails.append('endpoint /api/users wrócił')
# 502 przy odczycie zrzutu zostaje celowo: to komunikat Groq (np. wycofany model),
# potrzebny do diagnozy, bez szczegółów bazy.
leaks = re.findall(r"send_json\(500, \{'error': str\(", src)
if leaks:
    fails.append(f'{len(leaks)}× odpowiedź 500 z treścią wyjątku')
if 'def send_server_error' not in src:
    fails.append('brak send_server_error')
# Przeglądarka blokuje obce skrypty, a nie tylko je zgłasza.
if '"Content-Security-Policy"' not in (Path(__file__).parent / 'vercel.json').read_text():
    fails.append('Content-Security-Policy nie blokuje')
# Duża odpowiedź skompresowana, gdy przeglądarka to umie; mała i dla starego klienta — wprost
import gzip, io, json                              # noqa: E401, E402
sys.path.insert(0, str(Path(__file__).parent))
import server                                    # noqa: E402
class _H(server.Handler):
    def __init__(self, accept):
        self.headers, self.sent, self.wfile = ({'Accept-Encoding': accept} if accept else {}), {}, io.BytesIO()
    def send_response(self, status): self.status = status
    def send_header(self, k, v): self.sent[k] = v
    def end_headers(self): pass
big = {'x': ['zażółć'] * 2000}
for accept, data, packed in (('gzip, br', big, True), ('gzip', {'ok': 1}, False), ('', big, False)):
    h = _H(accept); h.send_json(200, data); raw = h.wfile.getvalue()
    ok = (h.sent.get('Content-Encoding') == 'gzip') == packed and json.loads(gzip.decompress(raw) if packed else raw) == data
    if not ok:
        fails.append(f'kompresja: {accept!r} {packed}')

if fails:
    print('FAIL:'); [print(' -', f) for f in fails]; sys.exit(1)
print('OK test_api_hardening')
