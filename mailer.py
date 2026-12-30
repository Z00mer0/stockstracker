"""Wysyłka e-maili przez Brevo. Bez MAIL_API_KEY i MAIL_FROM wyłączona: aplikacja działa wtedy na nazwach użytkowników.

MAIL_FROM: adres w domenie potwierdzonej u dostawcy, np. „Zyskomierz <konto@domena.pl>”.
SELLER: imię i nazwisko oraz adres sprzedawcy do wiadomości o zakupie (nie trafia do repozytorium).
"""
import base64
import email.utils
import html
import json
import os
import urllib.error
import urllib.request

_API = os.environ.get('MAIL_API', 'https://api.brevo.com').rstrip('/')
CODE_MINUTES = 15


class MailError(Exception):
    pass


def _sender():
    name, address = email.utils.parseaddr(os.environ.get('MAIL_FROM', ''))
    return {'name': name or 'Zyskomierz', 'email': address}


def ready():
    return bool(os.environ.get('MAIL_API_KEY', '').strip() and _sender()['email'])


def contact():
    return _sender()['email']


def send(to, message, files=()):
    """files: [(nazwa, treść)] — załączniki tekstowe."""
    subject, text = message
    page = ''.join(f'<p>{html.escape(p)}</p>' for p in text.split('\n\n'))
    body = {'sender': _sender(), 'to': [{'email': to}], 'subject': subject, 'textContent': text,
            'htmlContent': f'<div style="font-family:sans-serif;font-size:16px;line-height:1.5;color:#1a1f2b">{page}</div>'}
    if files:
        body['attachment'] = [{'name': name, 'content': base64.b64encode(content.encode()).decode()} for name, content in files]
    req = urllib.request.Request(f'{_API}/v3/smtp/email', data=json.dumps(body).encode(), method='POST',
                                 headers={'api-key': os.environ.get('MAIL_API_KEY', '').strip(), 'Content-Type': 'application/json', 'Accept': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=15):
            pass
    except urllib.error.HTTPError as e:             # treść odpowiedzi może zawierać adres: do logu tylko numer
        raise MailError(f'HTTP {e.code}') from None
    except (urllib.error.URLError, TimeoutError) as e:
        raise MailError(type(e).__name__) from None


_WHY = {
    'pl': {'register': 'Wpisz go w aplikacji, żeby założyć konto.', 'reset': 'Wpisz go w aplikacji, żeby ustawić nowe hasło.', 'link': 'Wpisz go w aplikacji, żeby dodać ten adres do konta.'},
    'en': {'register': 'Enter it in the app to create your account.', 'reset': 'Enter it in the app to set a new password.', 'link': 'Enter it in the app to add this address to your account.'},
}


def code_message(kind, code, lang):
    """Kod w temacie: widać go w powiadomieniu na telefonie, bez otwierania poczty."""
    if lang == 'en':
        return (f'{code} is your Zyskomierz code',
                f'Your code: {code}\n\n{_WHY["en"][kind]} The code is valid for {CODE_MINUTES} minutes.\n\nIf this was not you, ignore this message. Do not share the code with anyone.')
    return (f'{code} to Twój kod do Zyskomierza',
            f'Twój kod: {code}\n\n{_WHY["pl"][kind]} Kod jest ważny {CODE_MINUTES} minut.\n\nJeśli to nie Ty, zignoruj tę wiadomość. Nie podawaj kodu nikomu.')


def taken_message(lang):
    if lang == 'en':
        return ('You already have a Zyskomierz account', 'Someone entered this address to create an account, but it already has one.\n\nLog in with this address. If you do not remember the password, choose “Forgot password?”.\n\nIf this was not you, ignore this message.')
    return ('Masz już konto w Zyskomierzu', 'Ktoś podał ten adres przy zakładaniu konta, ale takie konto już istnieje.\n\nZaloguj się tym adresem. Jeśli nie pamiętasz hasła, wybierz „Zapomniałeś hasła?”.\n\nJeśli to nie Ty, zignoruj tę wiadomość.')


def moved_message(lang):
    if lang == 'en':
        return ('Your Zyskomierz e-mail address has changed', 'Your account now uses a different e-mail address, so this one no longer works for logging in.\n\nIf this was not you, reply to this message as soon as possible.')
    return ('Zmieniono adres e-mail w Zyskomierzu', 'Twoje konto ma teraz inny adres e-mail. Tym adresem już się nie zalogujesz.\n\nJeśli to nie Ty, jak najszybciej odpisz na tę wiadomość.')


# ── Zakup, odnowienie i odstąpienie (po polsku, jak sprzedaż i strona Stripe) ──
_PLAN = {'month': 'miesięczny', 'year': 'roczny'}
_TEST = 'To wersja testowa. Żadne prawdziwe pieniądze nie zostały pobrane ani zwrócone.'


def _seller():
    return ', '.join(x for x in (os.environ.get('SELLER', '').strip(), contact()) if x)


def _join(*paragraphs):
    return '\n\n'.join(p for p in paragraphs if p)


def purchase_message(number, interval, price, concluded, renews, withdraw_until, terms):
    """Potwierdzenie zawarcia umowy. Kwoty i daty już sformatowane; terms — czy regulamin jest w załączniku."""
    return ('Potwierdzenie zakupu Zyskomierz Pro', _join(
        'Dzień dobry,', 'dziękujemy za zakup. Twój plan Pro już działa.',
        f'Umowa: {number}, zawarta {concluded}',
        f'Plan: Zyskomierz Pro, {_PLAN[interval]}',
        f'Cena: {price}, pełna kwota do zapłaty',
        f'Następna opłata: {price}, {renews}, jeśli wcześniej nie anulujesz',
        'Co obejmuje: portfele bez limitu, pełny PIT-38 z plikiem, optymalizator podatku, raporty kwartalne i roczne, PDF, do 100 analiz AI dziennie i powiadomienia o raportach ESPI',
        'Jak anulować: Ustawienia → Plan i płatności. Pro działa wtedy do końca opłaconego okresu.',
        f'Prawo odstąpienia: do {withdraw_until}, bez podawania przyczyny. Użyj przycisku w Ustawieniach, napisz na {contact()} albo wyślij załączony formularz. '
        'Na Twoje żądanie Pro zaczęło działać od razu, więc przy odstąpieniu zapłacisz tylko za dni, w których działało.',
        f'Reklamacje: {contact()}. Odpowiadamy w ciągu 14 dni.',
        f'Sprzedawca: {_seller()}',
        f'W załączniku: {"regulamin i " if terms else ""}formularz odstąpienia od umowy.', _TEST))


def withdrawal_form(number):
    return (f'FORMULARZ ODSTĄPIENIA OD UMOWY\n\nWypełnij i odeślij tylko wtedy, gdy chcesz odstąpić od umowy. Użycie formularza nie jest obowiązkowe.\n\n'
            f'Adresat: {_seller()}\n\nOdstępuję od umowy o abonament w aplikacji Zyskomierz.\n\nNumer umowy: {number}\nData zawarcia umowy:\nImię i nazwisko:\nAdres:\n'
            'Data i podpis (podpis tylko na papierze):\n')


def renewal_message(price, renews):
    return (f'Zyskomierz Pro odnowi się {renews}', _join(
        'Dzień dobry,', f'Twój roczny plan Pro odnowi się {renews}. Pobierzemy wtedy {price} za kolejny rok.',
        'Jeśli chcesz zostać przy Pro, nic nie musisz robić.',
        'Jeśli nie, anuluj przed tą datą: Ustawienia → Plan i płatności. Konto przejdzie na plan Darmowy, a Twoje dane zostaną.',
        f'Zyskomierz, {_seller()}', _TEST))


def withdrawal_message(number, name, stated, deadline, refund, kept, days):
    """refund — None, gdy kwoty jeszcze nie znamy (Stripe nie odpowiada)."""
    return ('Otrzymaliśmy Twoje odstąpienie od umowy', _join(
        'Dzień dobry,', f'potwierdzamy, że {stated} dostaliśmy Twoje oświadczenie o odstąpieniu od umowy {number}.',
        f'Treść oświadczenia: Odstępuję od umowy o plan Zyskomierz Pro. {name}',
        f'Zwrot: {refund + ", " if refund else ""}tą samą metodą płatności, najpóźniej {deadline}',
        f'Potrącenie: {kept} za dni, w których Pro działało na Twoje żądanie (pełne dni: {days})' if kept else '',
        'Kolejnych opłat nie będzie. Konto przechodzi na plan Darmowy, a Twoje dane zostają.',
        f'Zyskomierz, {_seller()}', _TEST))
