"""Wysyłka e-maili przez Brevo. Bez MAIL_API_KEY i MAIL_FROM wyłączona: aplikacja działa wtedy na nazwach użytkowników.

MAIL_FROM: adres w domenie potwierdzonej u dostawcy, np. „Zyskomierz <konto@domena.pl>”.
"""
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


def send(to, message):
    subject, text = message
    page = ''.join(f'<p>{html.escape(p)}</p>' for p in text.split('\n\n'))
    body = {'sender': _sender(), 'to': [{'email': to}], 'subject': subject, 'textContent': text,
            'htmlContent': f'<div style="font-family:sans-serif;font-size:16px;line-height:1.5;color:#1a1f2b">{page}</div>'}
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
