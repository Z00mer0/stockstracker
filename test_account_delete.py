"""Usuwanie konta obejmuje każdą tabelę z danymi osoby lub portfela (statycznie, z server.py; na bazie: e2e/auth.e2e.js)."""
import re
from pathlib import Path

src = (Path(__file__).parent / 'server.py').read_text()
tables = {m.group(1): m.group(2) for m in re.finditer(r'CREATE TABLE IF NOT EXISTS (\w+)\s*\((.*?)\n\s*\)"""', src, re.S)}
for m in re.finditer(r'ALTER TABLE (\w+) ADD COLUMN IF NOT EXISTS (\w+)', src):
    tables[m.group(1)] = tables.get(m.group(1), '') + f'\n{m.group(2)} TEXT'
personal = set(re.findall(r"'(\w+)'", re.search(r'_USER_TABLES = \((.*?)\)', src, re.S).group(1)))
body = re.search(r'def _delete_user_rows\(.*?(?=\ndef )', src, re.S).group(0)
by_portfolio = set(re.findall(r"'(portfolio_\w+|share_links)'", body))

with_user = {t for t, c in tables.items() if re.search(r'^\s*username\s', c, re.M)}
assert len(with_user) >= 18 and with_user - personal == {'portfolio_changes'}, with_user ^ personal
assert "UPDATE portfolio_changes SET username=" in body
for t, c in tables.items():
    if re.search(r'^\s*portfolio_id\s', c, re.M):
        assert t in by_portfolio or 'ON DELETE CASCADE' in c, f'{t} zostałaby w bazie po usunięciu konta'
print('OK test_account_delete')
