"""Raport miesięczny w pushu: pary snapshotów miesiąca i tekst powiadomienia.

  1. start = ostatni snapshot sprzed miesiąca, koniec = ostatni z miesiąca;
     nowy portfel (bez dni sprzed) zaczyna się od pierwszego dnia z danymi,
     portfel bez danych w miesiącu jest pomijany,
  2. wynik bez wpłat (zmiana kapitału) i procent jak w aplikacji — wspólne
     z podsumowaniem tygodnia (_week_result),
  3. tekst: nazwa miesiąca, wynik, wartość, wpłaty i dywidendy, gdy są.
"""
import datetime
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import server                                    # noqa: E402

D = datetime.date
fails = []
def check(cond, msg):
    if not cond:
        fails.append(msg)

snaps = {
    'a': [(D(2026, 9, 30), 10000.0, 9000.0), (D(2026, 10, 15), 12500.0, 11000.0), (D(2026, 10, 31), 12800.0, 11000.0)],
    'b': [(D(2026, 10, 10), 1000.0, 1000.0), (D(2026, 10, 30), 1100.0, 1000.0)],
    'c': [(D(2026, 9, 1), 500.0, 500.0)],
}
pairs = server._month_pairs(snaps, D(2026, 10, 1), D(2026, 10, 31))
check(len(pairs) == 2, f'pary: {pairs}')
s = server._week_result(pairs)
check(abs(s['result'] - 900) < 1e-9 and abs(s['flows'] - 2000) < 1e-9, f'wynik: {s}')

title, body = server._monthly_report_text(s, D(2026, 10, 1), 16.2, 'pl')
check(title.startswith('📅 Październik: +900 zł (+'), f'tytuł: {title!r}')
check('Portfel: 13 900 zł' in body and 'Wpłaty: +2 000 zł' in body and 'Dywidendy: 16 zł' in body, f'treść: {body!r}')
title, body = server._monthly_report_text({**s, 'net': False, 'flows': 0}, D(2026, 10, 1), 0, 'en')
check(title.startswith('📅 October: +900 zł') and 'Deposits' not in body and 'Dividends' not in body, f'en: {title!r} {body!r}')

# Kwartał i rok: okresy kończące się z danym miesiącem i tekst pusha.
P = server._report_periods
check([p[0] for p in P(D(2026, 11, 30))] == ['month'], f'listopad: {P(D(2026, 11, 30))}')
check(P(D(2026, 9, 30))[1] == ('quarter', D(2026, 7, 1), 'quarterly:2026-Q3', '2026-Q3'), f'wrzesień: {P(D(2026, 9, 30))}')
check(P(D(2026, 12, 31))[1] == ('year', D(2026, 1, 1), 'yearly:2026', '2026') and len(P(D(2026, 12, 31))) == 2, f'grudzień: {P(D(2026, 12, 31))}')
check(P(D(2026, 3, 31))[1][3] == '2026-Q1', 'marzec')
title, _ = server._monthly_report_text(s, D(2026, 7, 1), 0, 'pl', 'quarter')
check(title.startswith('📅 III kwartał 2026: +900 zł'), f'kwartał: {title!r}')
title, _ = server._monthly_report_text(s, D(2026, 7, 1), 0, 'en', 'quarter')
check(title.startswith('📅 Q3 2026: +900 zł'), f'quarter en: {title!r}')
title, _ = server._monthly_report_text(s, D(2026, 1, 1), 0, 'pl', 'year')
check(title.startswith('📅 Rok 2026: +900 zł'), f'rok: {title!r}')

title, body = server._monthly_report_text(s, D(2026, 10, 1), 16.2, 'pl', cur='USD')
check('+900 USD' in title and 'zł' not in title + body, f'waluta konta: {title!r} {body!r}')

# Waluta konta: wspólna dla wszystkich portfeli, przy różnych złoty; zapisy dni w tej walucie
import json                                       # noqa: E402
class _Cur:
    rows = []
    def __enter__(self): return self
    def __exit__(self, *a): return False
    def cursor(self): return self
    def execute(self, sql, args=()): self.sql = sql
    def fetchall(self): return [('USD',)] if 'DISTINCT' in self.sql and self.one else [('USD',), ('PLN',)] if 'DISTINCT' in self.sql else self.rows
server._conn = _Cur
_Cur.one = True
check(server._account_currency('u') == 'USD', 'same portfele w USD')
_Cur.one = False
check(server._account_currency('u') == 'PLN', 'różne waluty')
fx = lambda r: json.dumps({'USD': r})
_Cur.rows = [('p', D(2026, 9, 1), 4000, 4000, fx(4.0), json.dumps({'USD': 1000})), ('p', D(2026, 10, 2), 4200, 4000, fx(4.2), json.dumps({'USD': 1000}))]
got = server._snapshots_for_push('u', D(2026, 9, 15), D(2026, 10, 31), 'USD', {'PLN': 1.0, 'USD': 4.2})
check(got == {'p': [(D(2026, 10, 2), 1000.0, 1000.0)]}, f'sam wzrost dolara nie jest zyskiem w USD: {got}')

if fails:
    print('FAIL:'); [print(' -', f) for f in fails]; sys.exit(1)
print('OK test_monthly_report')
