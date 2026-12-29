"""Obligacje, lokaty i reszta majątku na serwerze (widget, powiadomienia) — te same kwoty co w aplikacji.
Przypadki wspólne z frontend-react/src/services/outsideCases.test.js."""
import datetime
import json
import sys
from pathlib import Path

import outside_assets as o

data = json.loads((Path(__file__).parent / 'frontend-react/src/services/outsideCases.json').read_text(encoding='utf-8'))
fails = []
def run(bonds, assets, day):
    return at(bonds, assets, day)[0]
def at(bonds, assets, day):
    return o.outside_at(bonds, assets, datetime.date.fromisoformat(day), data['cpi'], [tuple(r) for r in data['nbp']], data['rates'], data['prices'])

for c in data['cases']:
    got = at(c['bonds'], c['assets'], c['day'])
    for v, key in zip(got, ('value', 'capital', 'fixed')):
        if abs(v - c[key]) > 0.01:
            fails.append(f"{c['name']} ({key}): {v} zamiast {c[key]}")

# Zepsuty wpis nie zabiera reszty; brak wskaźników nie wywraca wyceny.
good = {'type': 'TOS', 'purchaseDate': '2026-01-01', 'count': 1, 'firstYearRate': 0}
if run([None, {}, {'type': 'CORP', 'purchaseDate': '2026-01-01', 'count': 1}, {'type': 'EDO', 'purchaseDate': 'x'}, good], [None, {'value': None}, {'value': 5}], '2026-12-22') != 105:
    fails.append('zepsute wpisy')
if o.outside_value([{'type': 'EDO', 'purchaseDate': '2024-01-01', 'count': 1, 'firstYearRate': 5, 'margin': 2}], [], datetime.date(2026, 1, 1), {}, [], {}) <= 105:
    fails.append('bez inflacji: sama marża')
# Okres od marca: styczniowa inflacja z pierwszego ogłoszenia (EDO0335 w tabeli odsetkowej MF: 10,26 zł brutto).
march = {'type': 'EDO', 'purchaseDate': '2025-03-01', 'count': 1, 'firstYearRate': 6.55, 'margin': 2, 'taxFree': True}
if abs(o.outside_value([march], [], datetime.date(2026, 12, 29), {'2025-01': 100, '2026-01': 102.1, '2026-01 r/r': 2.2}, [], {}) - 110.26) > 0.005:
    fails.append('styczeń z pierwszego ogłoszenia')
if o.add_months(datetime.date(2027, 1, 31), 1) != datetime.date(2027, 2, 28) or o.add_months(datetime.date(2026, 12, 5), -12) != datetime.date(2025, 12, 5):
    fails.append('add_months')
if fails:
    print('FAIL:'); [print(' -', f) for f in fails]; sys.exit(1)
print('OK test_outside_assets')
