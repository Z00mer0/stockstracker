"""Plany Darmowy i Pro: stan konta, tylko testowy klucz, podpis webhooka, zapytania do Stripe (podstawione)."""
import datetime
import hashlib
import hmac
import io
import json
import os
import re
import urllib.error
import urllib.parse
from pathlib import Path

for k in ('STRIPE_TEST_KEY', 'STRIPE_TEST_WEBHOOK_SECRET', 'BILLING_TESTERS'):
    os.environ.pop(k, None)
import billing as b

now = datetime.datetime(2026, 12, 25, 12, tzinfo=b.UTC)
day = lambda n: now + datetime.timedelta(days=n)
plan = lambda **row: (lambda s: (s['plan'], s['source']))(b.state(row, now))

# ── kto widzi plany ──
assert not b.enabled_for('Ania') and not b.enabled_for(None)
os.environ['BILLING_TESTERS'] = ' Ania , ola'
assert b.enabled_for('ania') and b.enabled_for('Ola') and not b.enabled_for('inny') and not b.enabled_for('')

# ── stan konta ──
assert plan(trial_end=day(1)) == ('pro', 'trial') and plan(trial_end=day(-1)) == ('free', None) and plan() == ('free', None)
assert plan(trial_end=day(-9), status='active', period_end=day(3)) == ('pro', 'paid')
assert plan(status='active', period_end=day(-1)) == ('pro', 'paid')                       # nowy okres jeszcze niepobrany
assert plan(status='past_due', period_end=day(-3)) == ('pro', 'paid') and plan(status='past_due', period_end=day(-8)) == ('free', None)
assert all(plan(status=s, period_end=day(5)) == ('free', None) for s in ('canceled', 'unpaid', 'incomplete', 'incomplete_expired', 'paused'))
assert plan(status='canceled', trial_end=day(2)) == ('pro', 'trial')
row = {'customer_id': 'cus_1', 'status': 'active', 'period_end': day(-1), 'synced_at': day(-20)}
assert b.stale(row, now) and not b.stale({**row, 'synced_at': now}, now) and not b.stale({**row, 'period_end': day(1)}, now)
assert not b.stale({**row, 'status': 'canceled'}, now) and not b.stale(None, now) and not b.stale({**row, 'customer_id': None}, now)

# ── tylko testowy klucz ──
calls = []
def fake(req, timeout=0):
    calls.append((req.get_method(), req.full_url.split('/v1/')[1], dict(urllib.parse.parse_qsl((req.data or b'').decode())), dict(req.header_items())))
    out = answers.pop(0)
    if isinstance(out, Exception):
        raise out
    return io.BytesIO(json.dumps(out).encode())
b.urllib.request.urlopen = fake
answers = []
for key in ('', 'sk_live_abc', 'rk_live_abc', 'pk_test_abc'):
    os.environ['STRIPE_TEST_KEY'] = key
    assert not b.ready()
    try:
        b.call('GET', 'prices'); raise SystemExit(f'poszło zapytanie z kluczem {key}')
    except b.StripeError:
        pass
assert not calls
os.environ['STRIPE_TEST_KEY'] = 'sk_test_abc'
assert b.ready()

# ── płatność: cena zakładana raz, klient bez nazwy konta ──
answers = [{'data': []}, {'id': 'price_1'}, {'url': 'https://checkout.stripe.com/x'}]
assert b.checkout_url('cus_1', 'year', 'https://app/settings?section=plan') == 'https://checkout.stripe.com/x'
_, _, price, head = calls[1]
assert price['unit_amount'] == '14900' and price['currency'] == 'pln' and price['recurring[interval]'] == 'year' and head['Idempotency-key'] == price['lookup_key']
_, path, session, head = calls[2]
assert path == 'checkout/sessions' and session['mode'] == 'subscription' and session['customer'] == 'cus_1' and session['line_items[0][price]'] == 'price_1'
assert session['success_url'].endswith('section=plan&billing=success') and head['Authorization'] == 'Bearer sk_test_abc'
answers = [{'id': 'cus_9'}]
assert b.new_customer('losowy') == 'cus_9' and calls[-1][2] == {'metadata[ref]': 'losowy'}
answers = [{'data': [{'id': 'bpc_cudza', 'metadata': {}}]}, {'id': 'bpc_1'}, {'url': 'https://billing.stripe.com/p'}]
assert b.portal_url('cus_1', 'https://app') == 'https://billing.stripe.com/p' and calls[-1][2]['configuration'] == 'bpc_1'
assert calls[-2][2]['features[subscription_cancel][mode]'] == 'at_period_end'

# ── stan ze Stripe: działający abonament przed starszym zakończonym; data końca w pozycji (nowe API) albo w abonamencie ──
sub = lambda i, status, created, **k: {'id': i, 'status': status, 'created': created, 'items': {'data': [{'price': {'recurring': {'interval': 'month'}}, 'current_period_end': 1800000000}]}, **k}
answers = [{'data': [sub('nowszy', 'canceled', 9), sub('dzialajacy', 'active', 5, cancel_at_period_end=True)]}]
s = b.subscription('cus_1')
assert (s['sub_id'], s['status'], s['plan_interval'], s['cancel_at_end']) == ('dzialajacy', 'active', 'month', True) and s['period_end'].timestamp() == 1800000000
answers = [{'data': [{'id': 'x', 'status': 'active', 'created': 1, 'current_period_end': 1800000000}]}]
assert b.subscription('cus_1')['period_end'].timestamp() == 1800000000
answers = [{'data': []}]
assert b.subscription('cus_1') == {}
answers = [{'data': [sub('a', 'active', 1), sub('b', 'canceled', 2), sub('c', 'past_due', 3)]}, {}, {}]
b.cancel_all('cus_1')
assert [c[:2] for c in calls[-2:]] == [('DELETE', 'subscriptions/a'), ('DELETE', 'subscriptions/c')]
answers = [urllib.error.HTTPError('u', 402, 'x', {}, io.BytesIO(b'{"error": {"type": "card_error", "message": "sk_test_abc"}}'))]
try:
    b.call('GET', 'prices'); raise SystemExit('brak błędu')
except b.StripeError as e:
    assert 'card_error' in str(e) and 'sk_test' not in str(e)

# ── odstąpienie: 14 dni od zawarcia (czas polski), zwrot bez pełnych dni działania ──
utc = lambda *a: datetime.datetime(*a, tzinfo=b.UTC)
deal = {'status': 'active', 'started_at': utc(2026, 12, 1, 23, 30)}                      # w Polsce już 2 grudnia
assert b.withdraw_until(deal, utc(2026, 12, 16, 22, 59)).isoformat() == '2026-12-16T23:59:59+01:00'
assert b.withdraw_until(deal, utc(2026, 12, 16, 23, 0)) is None and b.withdraw_until({**deal, 'status': 'canceled'}, utc(2026, 12, 2)) is None
assert b.withdraw_until({'status': 'active', 'started_at': None}, now) is None and b.withdraw_until(None, now) is None
assert b.state(deal, utc(2026, 12, 5))['withdrawUntil'] == '2026-12-16T23:59:59+01:00' and b.state({}, now)['withdrawUntil'] is None
ref = lambda paid, days, whole, hours=0: b.refund_for(paid, utc(2026, 1, 1), utc(2026, 1, 1), utc(2026, 1, 1) + datetime.timedelta(days=whole), utc(2026, 1, 1) + datetime.timedelta(days=days, hours=hours))
assert ref(1999, 0, 31, 20) == (1999, 0) and ref(1999, 10, 31) == (1999 - 645, 10) and ref(14900, 14, 365) == (14900 - 572, 14) and ref(1999, 40, 31) == (0, 40)
t0 = int(utc(2026, 12, 1).timestamp())
live = {'id': 'sub_1', 'status': 'active', 'created': t0, 'items': {'data': [{'current_period_start': t0, 'current_period_end': t0 + 31 * 86400}]}}
charge = lambda i, amount, created, **k: {'id': i, 'amount': amount, 'created': created, 'paid': True, 'status': 'succeeded', **k}
answers = [{'data': [live]}, {'data': [charge('stara', 14900, t0 - 86400 * 90), charge('ch_1', 1999, t0 + 5), charge('odrzucona', 1999, t0 + 9, paid=False, status='failed')]}]
q = b.quote('cus_1', utc(2026, 12, 11, 5))
assert q == {'paid': 1999, 'refund': 1354, 'days': 10, 'charge': 'ch_1', 'refunded': False}, q
answers = [{'data': [live]}, {'data': []}]
assert b.quote('cus_1', now) == {'paid': 0, 'refund': 0, 'days': 0, 'charge': None, 'refunded': False}
answers = [{'data': [live]}, {}, {}]
b.withdraw('cus_1', 'sub_1', q)
assert calls[-2][:2] == ('DELETE', 'subscriptions/sub_1') and calls[-1][1] == 'refunds' and calls[-1][2]['amount'] == '1354' and calls[-1][3]['Idempotency-key'] == 'refund-sub_1'
answers = [{'data': [{**live, 'status': 'canceled'}]}, {}]
b.withdraw('cus_1', 'sub_1', q)                                                          # ponowienie: sam zwrot, z tym samym kluczem
assert calls[-1][3]['Idempotency-key'] == 'refund-sub_1' and calls[-2][0] == 'GET'
answers, n = [{'data': [live]}, {'data': [charge('ch_1', 1999, t0 + 5, amount_refunded=1354)]}, {'data': [{**live, 'status': 'canceled'}]}], len(calls)
b.withdraw('cus_1', 'sub_1', b.quote('cus_1', utc(2026, 12, 11, 5)))                     # Stripe pokazuje, że już zwrócono: nic więcej nie zlecamy
assert not any(c[1] == 'refunds' for c in calls[n:])

# ── webhook ──
os.environ['STRIPE_TEST_WEBHOOK_SECRET'] = 'whsec_1'
body = lambda **k: json.dumps({'livemode': False, 'data': {'object': {'object': 'subscription', 'customer': 'cus_1'}}, **k}).encode()
sign = lambda p, t=1000, secret=b'whsec_1': f't={t},v1=stary,v1={hmac.new(secret, f"{t}.".encode() + p, hashlib.sha256).hexdigest()}'
assert b.webhook_customer(body(), sign(body()), 1010) == 'cus_1'
assert b.webhook_customer(body(), sign(body()), 1400) is None                              # stare zdarzenie
assert b.webhook_customer(body(), sign(body(), secret=b'zly'), 1010) is None and b.webhook_customer(body() + b' ', sign(body()), 1010) is None
assert b.webhook_customer(body(livemode=True), sign(body(livemode=True)), 1010) is None
for bad in (None, '', 't=abc', 'v1=x', 't=1000'):
    assert b.webhook_customer(body(), bad, 1010) is None
assert b.webhook_customer(b'[]', sign(b'[]'), 1010) is None
del os.environ['STRIPE_TEST_WEBHOOK_SECRET']
assert b.webhook_customer(body(), sign(body(), secret=b''), 1010) is None                  # bez sekretu nic nie przechodzi

# ── serwer: analizy AI i powiadomienia ESPI w planie Pro, abonament kończony przed usunięciem konta ──
src = (Path(__file__).parent / 'server.py').read_text()
paths = set(re.findall(r"'(/api/[^']+)'", re.search(r'_PRO_PATHS = \{(.*?)\}', src).group(1)))
assert src.count('if self._ai_plan_used_up(username, ') == 3                              # przegląd portfela, analiza i opis spółki
assert paths == {'/api/espi-digest'} and all(f"path == '{p}'" in src for p in paths)
assert '_is_pro(username)' in re.search(r'def _run_espi_pushes.*?\ndef ', src, re.S).group(0)
gone = re.search(r"path == '/api/account/delete':.*?_session_drop_all", src, re.S).group(0)
assert gone.index('billing.cancel_all') < gone.index('_delete_user_rows')
# ── zgody: rejestracja i zakup; oświadczenie zapisane, zanim ruszy Stripe, i zostaje po usunięciu konta ──
assert "body.get('terms') != TERMS_VERSION" in re.search(r"path == '/api/register':.*?create_user", src, re.S).group(0)
for order in (('billing.close_checkouts', '_billing_sync(row)', 'already_active', 'billing.checkout_url'),):      # najpierw unieważnienie, potem pytanie o abonament
    part = src[src.index("path == '/api/billing/checkout'"):]
    assert [part.index(x) for x in order] == sorted(part.index(x) for x in order)
buy = re.search(r"path == '/api/billing/checkout':.*?/api/billing/withdraw", src, re.S).group(0)
assert buy.index('consents_required') < buy.index("_save_consent(username, 'start_now'") < buy.index('checkout_url')
out = re.search(r"elif path == '/api/billing/withdraw':.*?/api/billing/portal", src, re.S).group(0)
assert out.index('INSERT INTO withdrawals') < out.index('_finish_withdrawal')
assert 'username' not in re.search(r'CREATE TABLE IF NOT EXISTS withdrawals \((.*?)\)"""', src, re.S).group(1)
print('OK test_billing')
