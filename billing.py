"""Plany Darmowy i Pro (Stripe) — na razie wyłącznie tryb testowy.

Włączone tylko dla kont z BILLING_TESTERS (nazwy po przecinku); reszta ma wszystko bez zmian.
Klucz STRIPE_TEST_KEY musi być testowy: z prawdziwym moduł nie łączy się ze Stripe, więc nikogo
nie da się obciążyć. Sprzedaż wymaga osobnej zmiany (regulamin, dane sprzedawcy, potwierdzenia).

Źródłem prawdy o abonamencie jest Stripe: po powrocie z płatności, po webhooku i po końcu
opłaconego okresu pytamy o stan klienta, zamiast składać go ze zdarzeń.
"""
import datetime
import hashlib
import hmac
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo

TRIAL_DAYS = 14
WITHDRAW_DAYS = 14          # prawo odstąpienia od umowy zawartej na odległość
FREE_PORTFOLIOS = 2         # plan Darmowy: tyle własnych portfeli da się założyć (dodane wcześniej zostają)
FREE_AI = 3                 # i tyle różnych analiz AI w miesiącu
GRACE_DAYS = 7              # nieudana płatność: Stripe ponawia, dostęp jeszcze zostaje
CURRENCY = 'pln'
PRICES = {'month': 1999, 'year': 14900}      # grosze
_LOOKUP = {'month': 'zyskomierz_pro_month_1999', 'year': 'zyskomierz_pro_year_14900'}
_API = os.environ.get('STRIPE_API', 'https://api.stripe.com').rstrip('/')
_VERSION = '2025-03-31.basil'
UTC = datetime.timezone.utc
_WARSAW = ZoneInfo('Europe/Warsaw')


def testers():
    return {u.strip().lower() for u in os.environ.get('BILLING_TESTERS', '').split(',') if u.strip()}


def enabled_for(username):
    return bool(username) and username.lower() in testers()


def _key():
    key = os.environ.get('STRIPE_TEST_KEY', '').strip()
    return key if key.startswith(('sk_test_', 'rk_test_')) else ''


def ready():
    return bool(_key())


class StripeError(Exception):
    pass


def _flat(params, prefix=''):
    """{'a': {'b': [1]}} → [('a[b][0]', 1)] — tak Stripe przyjmuje zagnieżdżone pola."""
    out = []
    for k, v in (params.items() if isinstance(params, dict) else enumerate(params)):
        name = f'{prefix}[{k}]' if prefix else str(k)
        if isinstance(v, (dict, list)):
            out += _flat(v, name)
        elif v is not None:
            out.append((name, {True: 'true', False: 'false'}.get(v, v) if isinstance(v, bool) else v))
    return out


def call(method, path, params=None, idempotency=None):
    if not ready():
        raise StripeError('brak testowego klucza')
    data, url = urllib.parse.urlencode(_flat(params or {})), f'{_API}/v1/{path}'
    if method != 'POST' and data:
        url, data = f'{url}?{data}', ''
    headers = {'Authorization': f'Bearer {_key()}', 'Stripe-Version': _VERSION, 'Content-Type': 'application/x-www-form-urlencoded'}
    if idempotency:
        headers['Idempotency-Key'] = idempotency
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data=data.encode() if method == 'POST' else None, headers=headers, method=method), timeout=15) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        try:
            err = json.loads(e.read()).get('error', {})
        except ValueError:
            err = {}
        raise StripeError(f"HTTP {e.code} {err.get('type', '')} {err.get('code', '')} {err.get('param', '')}".strip()) from None
    except (urllib.error.URLError, TimeoutError, ValueError) as e:
        raise StripeError(type(e).__name__) from None


def price_id(interval):
    """Cena w Stripe; przy pierwszym użyciu zakładamy ją razem z produktem."""
    found = call('GET', 'prices', {'lookup_keys': [_LOOKUP[interval]], 'active': True})['data']
    if found:
        return found[0]['id']
    return call('POST', 'prices', {
        'currency': CURRENCY, 'unit_amount': PRICES[interval], 'recurring': {'interval': interval}, 'lookup_key': _LOOKUP[interval],
        'product_data': {'name': 'Zyskomierz Pro (test)'},
    }, idempotency=_LOOKUP[interval])['id']


def new_customer(ref):
    """Klient w Stripe znany tylko z losowego numeru: nazwy konta tam nie wysyłamy."""
    return call('POST', 'customers', {'metadata': {'ref': ref}}, idempotency=f'customer-{ref}')['id']


def close_checkouts(customer):
    """Unieważnia niedokończone płatności: strona Stripe otwarta w drugiej karcie nie sprzeda już drugiego abonamentu."""
    for s in call('GET', 'checkout/sessions', {'customer': customer, 'status': 'open', 'limit': 20})['data']:
        call('POST', f"checkout/sessions/{s['id']}/expire")


def customer_email(customer):
    """Adres podany przy płatności na stronie Stripe."""
    return call('GET', f'customers/{customer}').get('email')


def checkout_url(customer, interval, back):
    return call('POST', 'checkout/sessions', {
        'mode': 'subscription', 'customer': customer, 'locale': 'pl',
        'line_items': [{'price': price_id(interval), 'quantity': 1}],
        'success_url': f'{back}&billing=success', 'cancel_url': f'{back}&billing=cancel',
    })['url']


def portal_url(customer, back):
    """Strona Stripe z rachunkami, zmianą karty i anulowaniem na koniec okresu."""
    ours = [c for c in call('GET', 'billing_portal/configurations', {'active': True, 'limit': 20})['data'] if (c.get('metadata') or {}).get('app') == 'zyskomierz']
    config = ours[0] if ours else call('POST', 'billing_portal/configurations', {
        'metadata': {'app': 'zyskomierz'}, 'features': {
            'invoice_history': {'enabled': True}, 'payment_method_update': {'enabled': True},
            'subscription_cancel': {'enabled': True, 'mode': 'at_period_end'}}})
    return call('POST', 'billing_portal/sessions', {'customer': customer, 'configuration': config['id'], 'return_url': back, 'locale': 'pl'})['url']


def _when(ts):
    return datetime.datetime.fromtimestamp(ts, UTC) if ts else None


def subscription(customer):
    """Najważniejszy abonament klienta → pola tabeli billing; {} gdy żadnego nie było."""
    rank = {'active': 0, 'trialing': 0, 'past_due': 1}
    subs = sorted(call('GET', 'subscriptions', {'customer': customer, 'status': 'all', 'limit': 20})['data'],
                  key=lambda s: (rank.get(s['status'], 2), -s.get('created', 0)))
    if not subs:
        return {}
    s = subs[0]
    item = (s.get('items', {}).get('data') or [{}])[0]
    return {'sub_id': s['id'], 'status': s['status'], 'plan_interval': ((item.get('price') or {}).get('recurring') or {}).get('interval'),
            'period_end': _when(item.get('current_period_end') or s.get('current_period_end')),
            'cancel_at_end': bool(s.get('cancel_at_period_end') or s.get('cancel_at')),
            'started_at': _when(s.get('start_date') or s.get('created')), 'period_start': _when(item.get('current_period_start') or s.get('current_period_start'))}


def cancel_all(customer):
    """Natychmiastowe zakończenie abonamentów — przy usuwaniu konta."""
    for s in call('GET', 'subscriptions', {'customer': customer, 'status': 'all', 'limit': 20})['data']:
        if s['status'] not in ('canceled', 'incomplete_expired'):
            call('DELETE', f"subscriptions/{s['id']}")


def withdraw_until(row, now=None):
    """Do kiedy można odstąpić od umowy: koniec 14. dnia po jej zawarciu (czas polski). None, gdy już nie albo nie ma od czego."""
    started = (row or {}).get('started_at')
    if not started or row.get('status') not in ('active', 'trialing', 'past_due'):
        return None
    last = started.astimezone(_WARSAW).date() + datetime.timedelta(days=WITHDRAW_DAYS)
    end = datetime.datetime.combine(last, datetime.time(23, 59, 59), _WARSAW)
    return end if (now or datetime.datetime.now(UTC)) <= end else None


def refund_for(paid, started, start, end, now):
    """(zwrot, dni działania): potrącamy tylko pełne dni, w których abonament działał na żądanie klienta."""
    days = max(0, (now - started).days)
    whole = max(1, (end - start).days)
    return paid - min(paid, round(paid * days / whole)), days


def quote(customer, now=None):
    """Rozliczenie odstąpienia: ile klient zapłacił i ile dostanie (grosze)."""
    now = now or datetime.datetime.now(UTC)
    s = subscription(customer)
    charges = [c for c in call('GET', 'charges', {'customer': customer, 'limit': 20})['data']
               if c.get('paid') and c.get('status') == 'succeeded' and s and _when(c['created']) >= s['started_at'] - datetime.timedelta(hours=1)]
    if not charges:
        return {'paid': 0, 'refund': 0, 'days': 0, 'charge': None, 'refunded': False}
    c = max(charges, key=lambda c: c['created'])
    start = s['period_start'] or s['started_at']
    refund, days = refund_for(c['amount'], s['started_at'], start, s['period_end'] or start + datetime.timedelta(days=30), now)
    return {'paid': c['amount'], 'refund': refund, 'days': days, 'charge': c['id'], 'refunded': bool(c.get('amount_refunded'))}


def withdraw(customer, sub_id, q):
    """Koniec abonamentu od razu i zwrot tą samą metodą. Powtórzenie nie zwróci drugi raz."""
    if any(s['id'] == sub_id and s['status'] not in ('canceled', 'incomplete_expired')
           for s in call('GET', 'subscriptions', {'customer': customer, 'status': 'all', 'limit': 20})['data']):
        call('DELETE', f'subscriptions/{sub_id}')
    if q['charge'] and q['refund'] > 0 and not q['refunded']:
        call('POST', 'refunds', {'charge': q['charge'], 'amount': q['refund'], 'reason': 'requested_by_customer'}, idempotency=f'refund-{sub_id}')


def state(row, now=None):
    """Wiersz tabeli billing → plan dla aplikacji."""
    now = now or datetime.datetime.now(UTC)
    row = row or {}
    status, end, trial = row.get('status'), row.get('period_end'), row.get('trial_end')
    paid = status in ('active', 'trialing') or status == 'past_due' and bool(end) and now < end + datetime.timedelta(days=GRACE_DAYS)
    on_trial = bool(trial) and now < trial
    return {'plan': 'pro' if paid or on_trial else 'free', 'source': 'paid' if paid else 'trial' if on_trial else None,
            'trialEndsAt': trial.isoformat() if trial else None, 'status': status, 'interval': row.get('plan_interval'),
            'periodEnd': end.isoformat() if end else None, 'cancelAtEnd': bool(row.get('cancel_at_end')), 'hasCustomer': bool(row.get('customer_id')),
            'withdrawUntil': until.isoformat() if (until := withdraw_until(row, now)) else None}


def stale(row, now=None):
    """Opłacony okres minął, a o nowym jeszcze nie wiemy: trzeba zapytać Stripe (najwyżej co 10 minut)."""
    now = now or datetime.datetime.now(UTC)
    synced = (row or {}).get('synced_at')
    return bool(row and row.get('customer_id') and row.get('status') in ('active', 'trialing', 'past_due') and row.get('period_end') and now > row['period_end']
                and (not synced or now - synced > datetime.timedelta(minutes=10)))


def webhook_customer(payload, header, now=None):
    """Podpisane zdarzenie Stripe → identyfikator klienta albo None (zły podpis, stare, nie testowe)."""
    secret = os.environ.get('STRIPE_TEST_WEBHOOK_SECRET', '').strip()
    parts = [p.partition('=')[::2] for p in (header or '').split(',')]
    stamp = next((v for k, v in parts if k.strip() == 't'), '')
    if not secret or not stamp.isdigit() or abs((now or time.time()) - int(stamp)) > 300:
        return None
    good = hmac.new(secret.encode(), f'{stamp}.'.encode() + payload, hashlib.sha256).hexdigest()
    if not any(k.strip() == 'v1' and hmac.compare_digest(v.encode(), good.encode()) for k, v in parts):
        return None
    try:
        event = json.loads(payload)
        obj = event['data']['object']
    except (ValueError, KeyError, TypeError):
        return None
    if event.get('livemode'):
        return None
    customer = obj.get('customer') or (obj.get('id') if obj.get('object') == 'customer' else None)
    return customer if isinstance(customer, str) else None
