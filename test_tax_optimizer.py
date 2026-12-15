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

W = server._WARSAW
days = server._tax_reminder_days
check(days(datetime.datetime(2026, 12, 1, 10, 0, tzinfo=W)) == 30, '1 grudnia 10:00')
check(days(datetime.datetime(2026, 12, 15, 16, 0, tzinfo=W)) == 16, '15 grudnia')
check(days(datetime.datetime(2026, 12, 15, 9, 59, tzinfo=W)) is None, 'przed 10:00')
check(days(datetime.datetime(2026, 12, 29, 12, 0, tzinfo=W)) is None, 'po 28 grudnia')
check(days(datetime.datetime(2026, 11, 30, 12, 0, tzinfo=W)) is None, 'listopad')

t, b = server._tax_reminder_text(16)
check(t == '🧾 Do końca roku podatkowego: 16 dni' and 'optymalizatorze' in b, f'pl: {t!r}')
check(server._tax_reminder_text(1)[0].endswith('1 dzień'), 'pl 1 dzień')
check(server._tax_reminder_text(3, 'en')[0] == '🧾 Tax year ends in 3 days', 'en')

if fails:
    print('FAIL:'); [print(' -', f) for f in fails]; sys.exit(1)
print('OK test_tax_optimizer')
