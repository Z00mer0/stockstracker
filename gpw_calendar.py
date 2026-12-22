"""Kalendarz spółek z GPW z Bankiera: terminy raportów i dywidendy.

Samo czytanie stron, bez sieci i bazy (te są w server.py). Strona spółki podaje
terminy uchwalone; propozycje zarządów są tylko we wspólnej tabeli dywidend.
"""
import datetime
import html as _html
import re

from market_summary import is_trading_day

_day = datetime.date.fromisoformat
_text = lambda s: re.sub(r'\s+', ' ', _html.unescape(re.sub(r'<[^>]+>', ' ', s)).replace('\xa0', ' ')).strip()


def next_session(day):
    """Pierwszy dzień notowań po `day` ('RRRR-MM-DD')."""
    d = _day(day) + datetime.timedelta(days=1)
    while not is_trading_day(d, 'GPW'):
        d += datetime.timedelta(days=1)
    return d.isoformat()


def _money(text):
    """'… dywidendy 1,50 zł na akcję' → (1.5, 'PLN'). Bez kwoty (None, None)."""
    m = re.search(r'(\d[\d ]*(?:,\d+)?) (zł|gr|eurocent|euro|EUR|USD|dolar)', text)
    if not m:
        return None, None
    amount = float(m.group(1).replace(' ', '').replace(',', '.'))
    unit = m.group(2)
    return (amount / 100 if unit in ('gr', 'eurocent') else amount), {'zł': 'PLN', 'gr': 'PLN', 'USD': 'USD', 'dolar': 'USD'}.get(unit, 'EUR')


def company_page(html, tz):
    """Strona /kalendarium spółki → (nazwa u Bankiera, [(dzień, opis, rodzaj)])."""
    name = re.search(r'/gielda/notowania/akcje/([A-Z0-9-]+)/(?:wyniki-finansowe|dywidendy)', html)
    events = []
    for item in re.split(r'm-quotes-calendar-list__item"', html)[1:]:
        ts = re.search(r'data-timestamp="(\d+)"', item)
        if not ts:
            continue
        day = datetime.datetime.fromtimestamp(int(ts.group(1)), tz).date().isoformat()
        for ev in re.split(r'm-quotes-calendar-list__event"', item)[1:]:
            info = re.search(r'list__info"[^>]*>(.*?)</div>', ev, re.DOTALL)
            kind = re.search(r'class="value"[^>]*>(.*?)</span>', ev, re.DOTALL)
            if info and kind:
                events.append((day, _text(info.group(1)), _text(kind.group(1))))
    return name.group(1) if name else None, sorted(events)


def dividend_table(html):
    """Wspólna tabela dywidend → {nazwa: [{'last', 'pay', 'amount', 'currency', 'proposed'}]}.
    last: ostatni dzień z prawem do dywidendy. Bez wierszy bez tej daty."""
    out = {}
    iso = lambda s: s if re.fullmatch(r'\d{4}-\d\d-\d\d', s) else None
    for row in re.findall(r'<tr[^>]*>(.*?)</tr>', html, re.DOTALL):
        cells = re.findall(r'<td[^>]*>(.*?)</td>', row, re.DOTALL)
        name = re.search(r'/akcje/([A-Z0-9-]+)/dywidendy', cells[0]) if len(cells) > 5 else None
        if name and iso(_text(cells[1])):
            amount, currency = _money(_text(cells[2]))
            out.setdefault(name.group(1), []).append({'last': _text(cells[1]), 'pay': iso(_text(cells[5])), 'amount': amount,
                                                      'currency': currency, 'proposed': _text(cells[4]).startswith('proponowan')})
    return out


def entry(events, table_rows, today):
    """→ {'earnings', 'estimated', 'dividends': [{'exDate', 'payDate', 'amount', 'currency', 'proposed'}]}.
    Tylko to, co przed nami (dywidenda — dopóki nie została wypłacona)."""
    reports = [d for d, _, kind in events if kind.startswith('Wyniki')]
    coming = [d for d in reports if d >= today]
    # Terminy na nowy rok spółki ogłaszają w styczniu. Do tego czasu: ten sam
    # raport rok wcześniej (ten sam dzień tygodnia), oznaczony jako orientacyjny.
    likely = sorted(d for d in ((_day(r) + datetime.timedelta(days=364)).isoformat() for r in reports) if d >= today)
    dates = coming or likely

    ex = [(d, *_money(text)) for d, text, kind in events if kind == 'Dywidendy' and 'bez dywidendy' in text]
    pays = [(d, *_money(text)) for d, text, kind in events if kind == 'Dywidendy' and text.startswith('Wypłata')]
    dividends = []
    for d, amount, currency in ex:
        after = [p for p in pays if p[0] >= d]
        pay = next((p for p in after if p[1] == amount), after[0] if after else None)
        dividends.append({'exDate': d, 'payDate': pay[0] if pay else None, 'amount': amount, 'currency': currency or 'PLN', 'proposed': False})
    for r in table_rows:
        d = next_session(r['last'])
        same = next((x for x in dividends if abs((_day(d) - _day(x['exDate'])).days) <= 5), None)
        if same:
            same['payDate'] = same['payDate'] or r['pay']
        else:
            dividends.append({'exDate': d, 'payDate': r['pay'], 'amount': r['amount'], 'currency': r['currency'] or 'PLN', 'proposed': r['proposed']})
    return {'earnings': dates[0] if dates else None, 'estimated': bool(dates) and not coming,
            'dividends': sorted((x for x in dividends if max(x['exDate'], x['payDate'] or '') >= today), key=lambda x: x['exDate'])}
