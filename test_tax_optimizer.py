"""Optymalizator podatku: walidacja strat z lat ubiegłych i grudniowe przypomnienie."""
import datetime
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import server                                    # noqa: E402

fails = []
def check(cond, msg):
    if not cond:
        fails.append(msg)

clean = server._clean_tax_losses
check(clean(None) is None, 'None = z historii aplikacji')
check(clean([{'year': 2024, 'amount': '2400.456', 'deducted': 0}, {'year': 2021, 'amount': 1000, 'oneTimeUsed': 1}]) == [
    {'year': 2021, 'amount': 1000.0, 'deducted': 0.0, 'oneTimeUsed': True},
    {'year': 2024, 'amount': 2400.46, 'deducted': 0.0, 'oneTimeUsed': False},
], 'normalizacja i sortowanie')
for bad in ([{'year': '2024', 'amount': 1}], [{'year': 2024, 'amount': -1}], [{'year': 2024, 'amount': 10, 'deducted': 11}],
            [{'year': 2024, 'amount': 1}, {'year': 2024, 'amount': 2}], [{'year': True, 'amount': 1}],
            [{'year': 2024, 'amount': 'x'}], {'year': 2024}, [{'year': 2024}] * 21, ['x']):
    try:
        clean(bad)
        fails.append(f'powinno odrzucić: {bad!r}'[:80])
    except ValueError:
        pass

# Stan strat pamięta, sprzed którego zeznania pochodzi; starsze zapisy (sama lista) są z 2026
import tempfile                                   # noqa: E402
if not server.DATABASE_URL:
    server.BASE = Path(tempfile.mkdtemp())
    rows = [{'year': 2023, 'amount': 10.0, 'deducted': 0.0, 'oneTimeUsed': False}]
    check(server.load_tax_losses('t') == {'losses': None, 'asOf': None}, 'brak wpisu')
    (server.BASE / 'taxlosses_t.json').write_text(server.json.dumps(rows))
    check(server.load_tax_losses('t') == {'losses': rows, 'asOf': 2026}, 'stary zapis')
    server.save_tax_losses('t', rows, 2027)
    check(server.load_tax_losses('t') == {'losses': rows, 'asOf': 2027}, 'nowy zapis')
    server.save_tax_losses('t', None, 2027)
    check(server.load_tax_losses('t')['losses'] is None, 'powrót do historii aplikacji')

W = server._WARSAW
D = datetime.date
days = server._tax_reminder_days
dl = server._tax_sell_deadlines(D(2026, 12, 16))
check(dl == {'gpw': (D(2026, 12, 28), 13), 'us': (D(2026, 12, 30), 15)}, f'16.12.2026: {dl}')
check(server._tax_sell_deadlines(D(2026, 12, 28))['gpw'][1] == 1, 'GPW: 28.12 to ostatni dzień')
check(server._tax_sell_deadlines(D(2026, 12, 29))['gpw'][1] == 0, 'GPW po terminie 29.12')
check(server._last_sell_date(2024, 'GPW', 2) == D(2024, 12, 23), 'GPW 2024 (24–26 i 31 zamknięte)')
check(server._last_sell_date(2027, 'NYSE', 1) == D(2027, 12, 30), 'NYSE 2027')
check(days(datetime.datetime(2026, 12, 1, 10, 0, tzinfo=W)) is not None, '1 grudnia 10:00')
check(days(datetime.datetime(2026, 12, 15, 9, 59, tzinfo=W)) is None, 'przed 10:00')
check(days(datetime.datetime(2026, 12, 30, 12, 0, tzinfo=W)) is not None, '30.12 — USA jeszcze można')
check(days(datetime.datetime(2026, 12, 31, 12, 0, tzinfo=W)) is None, '31.12 — po terminie w USA')
check(days(datetime.datetime(2026, 11, 30, 12, 0, tzinfo=W)) is None, 'listopad')

t, b = server._tax_reminder_text(dl)
check(t == '🧾 Sprzedaż w 2026: GPW — 13 dni, USA — 15 dni', f'pl: {t!r}')
check('GPW 28.12, USA 30.12' in b and 'optymalizatorze' in b, f'pl body: {b!r}')
t, _ = server._tax_reminder_text(server._tax_sell_deadlines(D(2026, 12, 29)))
check(t == '🧾 Sprzedaż w 2026: GPW — po terminie, USA — 2 dni', f'pl po terminie: {t!r}')
t, _ = server._tax_reminder_text(server._tax_sell_deadlines(D(2026, 12, 28)))
check(t == '🧾 Sprzedaż w 2026: GPW — dziś ostatni dzień, USA — 3 dni', f'pl ostatni dzień: {t!r}')
t, b = server._tax_reminder_text(dl, 'en')
check(t == '🧾 Selling in 2026: WSE — 13 days, US — 15 days' and 'WSE Dec 28, US Dec 30' in b, f'en: {t!r} {b!r}')

if fails:
    print('FAIL:'); [print(' -', f) for f in fails]; sys.exit(1)
print('OK test_tax_optimizer')
