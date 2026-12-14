"""Bezpieczeństwo API (z audytu 12.2026):
  1. nie ma publicznej listy kont (/api/users zwracało loginy bez logowania),
  2. odpowiedzi 500 nie zawierają treści wyjątku (zdradzała SQL i nazwy tabel).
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
if fails:
    print('FAIL:'); [print(' -', f) for f in fails]; sys.exit(1)
print('OK test_api_hardening')
