"""E-maile: wyłączone bez konfiguracji, treść z kodem, brak adresu w błędach (mailer.py); kolejność zabezpieczeń w server.py."""
import http.server
import json
import os
import re
import threading
from pathlib import Path

seen, status = [], [201]


class Brevo(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        seen.append((self.path, dict(self.headers), json.loads(self.rfile.read(int(self.headers['Content-Length'])))))
        self.send_response(status[0]); self.end_headers(); self.wfile.write(b'{"message":"tajne@example.com"}')

    def log_message(self, *_):
        pass


srv = http.server.HTTPServer(('127.0.0.1', 0), Brevo)
threading.Thread(target=srv.serve_forever, daemon=True).start()
os.environ['MAIL_API'] = f'http://127.0.0.1:{srv.server_port}'
os.environ.pop('MAIL_API_KEY', None), os.environ.pop('MAIL_FROM', None)
import mailer as m

assert not m.ready()
os.environ['MAIL_API_KEY'] = 'klucz'
assert not m.ready()                                       # sam klucz bez nadawcy nie wystarczy
os.environ['MAIL_FROM'] = 'Zyskomierz <konto@example.com>'
assert m.ready()

m.send('jan@example.com', m.code_message('register', '012345', 'pl'))
path, headers, body = seen[-1]
assert path == '/v3/smtp/email' and {k.lower(): v for k, v in headers.items()}['api-key'] == 'klucz'
assert body['sender'] == {'name': 'Zyskomierz', 'email': 'konto@example.com'} and body['to'] == [{'email': 'jan@example.com'}]
assert body['subject'].startswith('012345 ') and '012345' in body['textContent'] and '012345' in body['htmlContent'] and '15 minut' in body['textContent']
for lang in ('pl', 'en'):
    assert not re.search(r'\d{6}', ' '.join(m.taken_message(lang) + m.moved_message(lang)))
    assert len({m.code_message(k, '1', lang)[1] for k in ('register', 'reset', 'link')}) == 3
m.send('jan@example.com', ('t', '<b>x</b>'))
assert '&lt;b&gt;' in seen[-1][2]['htmlContent']

m.send('jan@example.com', ('t', 'x'), [('formularz.txt', 'zażółć')])
assert seen[-1][2]['attachment'] == [{'name': 'formularz.txt', 'content': 'emHFvMOzxYLEhw=='}] and 'attachment' not in seen[-2][2]

# E-maile o płatnościach
os.environ['SELLER'] = 'Anna Testowa, ul. Próbna 1'
buy = m.purchase_message('sub_1', 'month', '19,99 zł', '1 grudnia 2026 o 10:00', '1 stycznia 2027', '15 grudnia 2026', True)[1]
assert all(x in buy for x in ('miesięczny', '19,99 zł, 1 stycznia 2027', 'do 15 grudnia 2026', 'regulamin i formularz', 'Anna Testowa, ul. Próbna 1, konto@example.com'))
assert 'regulamin i' not in m.purchase_message('s', 'year', 'x', 'x', 'x', 'x', False)[1]
known = m.withdrawal_message('sub_1', 'Jan', '2 grudnia 2026 o 9:00', '16 grudnia 2026', '13,54 zł', '6,45 zł', 10)[1]
unknown = m.withdrawal_message('sub_1', 'Jan', '2 grudnia 2026 o 9:00', '16 grudnia 2026', None, None, None)[1]
assert 'Zwrot: 13,54 zł, tą samą' in known and 'Potrącenie: 6,45 zł' in known
assert 'Zwrot: tą samą' in unknown and 'Potrącenie' not in unknown and 'None' not in unknown

status[0] = 400
try:
    m.send('jan@example.com', ('t', 'x'))
    raise SystemExit('błąd dostawcy przeszedł bez echa')
except m.MailError as e:
    assert str(e) == 'HTTP 400'                            # bez treści odpowiedzi: mogą tam być adresy

src = (Path(__file__).parent / 'server.py').read_text()
use = re.search(r'def _use_email_code\(.*?(?=\ndef )', src, re.S).group(0)
assert use.index('tries=tries+1') < use.index('compare_digest') and 'expires_at > NOW()' in use and 'tries < %s' in use
handler = re.search(r'def _handle_email\(.*?(?=\n    def )', src, re.S).group(0)
assert handler.index("kind == 'link'") < handler.index('_password_confirmed') < handler.index('_new_email_code')
assert '_mail_later(email, mailer.code_message' in handler.split("if kind == 'reset':")[1].split('else:')[0]      # czas odpowiedzi nie zdradza konta
assert handler.index('_use_email_code(email, \'register\'') < handler.index('INSERT INTO users')
assert "path.startswith('/api/email/'):\n            if _too_many_tries(self)" in src
print('OK test_mailer')
