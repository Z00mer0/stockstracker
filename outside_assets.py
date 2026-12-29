"""Wycena obligacji, lokat i reszty majątku spoza giełdy — ta sama co w aplikacji.

Odpowiednik frontend-react/src/services/bondService.js (valueBond),
utils/deposits.js i utils/outsideAssets.js (outsideAt). Zgodności pilnują
wspólne przypadki w frontend-react/src/services/outsideCases.json, liczone przez
oba testy (test_outside_assets.py i outsideCases.test.js).
"""
import datetime
import math

NOMINAL = 100
BOND_TAX = 0.19
# miesiące trwania, długość okresu odsetkowego, dopisywanie odsetek, wskaźnik
BOND_TYPES = {
    'OTS': (3, 3, True, None), 'ROR': (12, 1, False, 'nbp'), 'DOR': (24, 1, False, 'nbp'), 'TOS': (36, 12, True, None),
    'COI': (48, 12, False, 'cpi'), 'EDO': (120, 12, True, 'cpi'), 'ROS': (72, 12, True, 'cpi'), 'ROD': (144, 12, True, 'cpi'),
}


def _num(v):
    try:
        n = float(v)
        return n if math.isfinite(n) else 0.0
    except (TypeError, ValueError):
        return 0.0


def _round2(n):
    return math.floor(n * 100 + 0.5) / 100


def _date(s):
    return datetime.date.fromisoformat(str(s)[:10])


def add_months(d, n):
    """n miesięcy później, najdalej ostatni dzień miesiąca (31.01 + 1 → 28.02)."""
    m = d.year * 12 + d.month - 1 + n
    nxt = datetime.date((m + 1) // 12, (m + 1) % 12 + 1, 1)
    return datetime.date(m // 12, m % 12 + 1, min(d.day, (nxt - datetime.timedelta(days=1)).day))


def _yoy(cpi, ym):
    a, b = cpi.get(ym), cpi.get(f'{int(ym[:4]) - 1:04d}{ym[4:]}')
    return a / b - 1 if a is not None and b else None


def _inflation(cpi, start):
    """Inflacja r/r sprzed dwóch miesięcy, a gdy jej jeszcze nie ma — ostatnia znana."""
    ref = add_months(start.replace(day=1), -2).isoformat()[:7]
    first = cpi.get(f'{ref} r/r')      # pierwsza ogłoszona liczba, zanim GUS ją poprawił (styczeń)
    v = first / 100 if first is not None else _yoy(cpi, ref)
    if v is None:
        v = next((x for x in (_yoy(cpi, ym) for ym in sorted(cpi, reverse=True) if len(ym) == 7) if x is not None), 0)
    return max(v, 0)


def bond_value(bond, cpi, nbp, day):
    """(wartość, odsetki wypłacone do tego dnia) pozycji w złotych, odsetki po podatku.
    cpi: {'RRRR-MM': poziom}, nbp: [('RRRR-MM-DD', %)] rosnąco."""
    count, net = _num(bond.get('count')), 1 if bond.get('taxFree') else 1 - BOND_TAX
    if bond.get('type') == 'CORP':
        nominal, maturity = _num(bond.get('nominal')), _date(bond['maturityDate'])
        step = max(1, 12 // int(_num(bond.get('couponsPerYear')) or 2))
        coupon = nominal * _num(bond.get('firstYearRate')) / 100 * step / 12 * net
        left = 0 if day >= maturity else 1    # wypłaty odsetek do wykupu
        while left and add_months(maturity, -left * step) > day:
            left += 1
        buy, k = _date(bond['purchaseDate']), left
        while add_months(maturity, -k * step) > buy:
            k += 1
        paid = coupon * (k - left) * count
        if not left:
            return nominal * count, paid
        prev, nxt = add_months(maturity, -left * step), add_months(maturity, -(left - 1) * step)
        return (nominal * (_num(bond.get('price')) or 100) / 100 + coupon * (day - prev).days / (nxt - prev).days) * count, paid

    months, period, capitalizes, index = BOND_TYPES.get(bond.get('type'), BOND_TYPES['EDO'])
    buy, margin = _date(bond['purchaseDate']), _num(bond.get('margin')) / 100
    day = min(day, add_months(buy, months))
    capital, accrued, paid = NOMINAL, 0, 0
    for k in range(months // period):
        start, end = add_months(buy, k * period), add_months(buy, (k + 1) * period)
        if day <= start:
            break
        if k == 0 or not index:
            rate = _num(bond.get('firstYearRate')) / 100
        elif index == 'nbp':
            known = [r for d, r in nbp if d <= start.isoformat()]
            rate = margin + max(known[-1] if known else nbp[0][1] if nbp else 0, 0) / 100
        else:
            rate = margin + _inflation(cpi, start)
        interest = capital * rate * period / 12
        if day < end:
            accrued = interest * (day - start).days / (end - start).days
            break
        if capitalizes:
            capital += interest
        else:
            paid += interest
    return (NOMINAL + (capital + accrued - NOMINAL) * net) * count, paid * net * count


def _bond_at(bond, cpi, nbp, day):
    """(wartość, wpłacony kapitał). Wypłacone odsetki i kwota wykupu pomniejszają
    kapitał jak wypłata na konto, więc nie wyglądają na stratę."""
    corp, closed = bond.get('type') == 'CORP', bond.get('closed')
    cost = _num(bond.get('count')) * (_num(bond.get('nominal')) * (_num(bond.get('buyPrice')) or 100) / 100 if corp else NOMINAL)
    if not (closed and day >= _date(closed['date'])):
        value, paid = bond_value(bond, cpi, nbp, day)
        return value, cost - paid
    # Wykupiona: zero od dnia wykupu. Ostatnie odsetki przy wykupie w terminie
    # są w kwocie wykupu, nie osobno.
    maturity = _date(bond['maturityDate']) if corp else add_months(_date(bond['purchaseDate']), BOND_TYPES.get(bond.get('type'), BOND_TYPES['EDO'])[0])
    paid = bond_value(bond, cpi, nbp, min(_date(closed['date']), maturity - datetime.timedelta(days=1)))[1]
    return 0, cost - paid - _num(closed.get('amount'))


def deposit_value(principal, dep, day):
    p, rate = _num(principal), _num(dep.get('rate')) / 100
    start = _date(dep['startDate'])
    if not rate or not p or day < start:
        return p
    net = 1 if dep.get('belka') is False else 0.81
    if dep.get('kind') == 'savings':
        months = (day.year - start.year) * 12 + day.month - start.month - (1 if day.day < start.day else 0)
        v = p
        for _ in range(max(0, months)):
            v += _round2(v * rate / 12 * net)
        return _round2(v)
    until = min(day, _date(dep['endDate'])) if dep.get('endDate') else day
    return _round2(p + _round2(p * rate * max(0, (until - start).days) / 365 * net))


def _asset_at(asset, day):
    """(wartość, kapitał, czy historia nieznana) aktywa wycenianego ręcznie: po linii
    prostej między zapisanymi wartościami, kapitał jak w assetHistory.js (assetAt)."""
    now, h = _num(asset.get('value')), asset.get('history') or []
    if len(h) < 2:
        return now, now, True
    pts = [(_date(p['date']), _num(p['value']), _num(p.get('paid'))) for p in h]
    pts[-1] = (pts[-1][0], now, pts[-1][2])
    if day < pts[0][0]:
        return pts[0][1], pts[0][1], True
    value, paid = pts[-1][1:]
    for (d0, v0, p0), (d1, v1, p1) in zip(pts, pts[1:]):
        if day < d1:
            part = (day - d0).days / (d1 - d0).days
            value, paid = v0 + (v1 - v0) * part, p0 + (p1 - p0) * part
            break
    if all(p[2] > 0 for p in pts):
        return value, pts[0][1] + paid - pts[0][2], False
    return value, pts[0][1] if asset.get('category') in ('real_estate', 'metals', 'vehicle') else value, False


def future_symbol(asset):
    code = str((asset.get('future') or {}).get('code') or '').strip().upper()
    return f'STOOQ:{code}' if code else None


def outside_at(bonds, assets, day, cpi, nbp, rates, prices=None):
    """(wartość, kapitał, w tym aktywa bez znanej historii) w złotych na dany dzień.
    Obligacje i lokaty od daty zakupu. Zepsuty wpis pomijamy — nie może zabrać
    całego widgetu ani powiadomienia."""
    total = capital = fixed = 0.0
    for b in bonds:
        try:
            if _date(b['purchaseDate']) <= day:
                v, c = _bond_at(b, cpi, nbp, day)
                total, capital = total + v, capital + c
        except (KeyError, TypeError, ValueError, ArithmeticError, AttributeError):
            continue
    for a in assets:
        try:
            fx, dep, fut = rates.get(a.get('currency') or 'PLN', 1), a.get('deposit'), a.get('future')
            if dep:
                if _date(dep['startDate']) > day:
                    continue
                v, c, unknown = deposit_value(a.get('value'), dep, day), _num(a.get('value')), False
            else:
                price = (prices or {}).get(future_symbol(a)) if fut else None
                if price and price > 0:
                    side = -1 if fut.get('side') == 'short' else 1
                    pl = _round2(side * _num(fut.get('contracts')) * _num(fut.get('multiplier')) * (price - _num(fut.get('entryPrice'))))
                    a = {**a, 'value': _round2(_num(a.get('value')) + pl)}
                v, c, unknown = _asset_at(a, day)
            total, capital = total + v * fx, capital + c * fx
            if unknown:
                fixed += v * fx
        except (KeyError, TypeError, ValueError, ArithmeticError, AttributeError):
            continue
    return total, capital, fixed


def outside_value(*args):
    return outside_at(*args)[0]
