"""Wycena obligacji, lokat i reszty majątku spoza giełdy — ta sama co w aplikacji.

Odpowiednik frontend-react/src/services/bondService.js (valueBond),
utils/deposits.js i utils/outsideAssets.js (outsideAt). Zgodności pilnują
wspólne przypadki w frontend-react/src/services/outsideCases.json, liczone przez
oba testy (test_outside_assets.py i outsideCases.test.js).
"""
import datetime
import math

NOMINAL = 100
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
    v = _yoy(cpi, add_months(start.replace(day=1), -2).isoformat()[:7])
    if v is None:
        v = next((x for x in (_yoy(cpi, ym) for ym in sorted(cpi, reverse=True)) if x is not None), 0)
    return max(v, 0)


def bond_value(bond, cpi, nbp, day):
    """Wartość pozycji w złotych. cpi: {'RRRR-MM': poziom}, nbp: [('RRRR-MM-DD', %)] rosnąco."""
    count = _num(bond.get('count'))
    if bond.get('type') == 'CORP':
        nominal, maturity = _num(bond.get('nominal')), _date(bond['maturityDate'])
        if day >= maturity:
            return nominal * count
        step = 12 // int(_num(bond.get('couponsPerYear')) or 2)
        left = 1
        while add_months(maturity, -left * step) > day:
            left += 1
        prev, nxt = add_months(maturity, -left * step), add_months(maturity, -(left - 1) * step)
        coupon = nominal * _num(bond.get('firstYearRate')) / 100 * step / 12
        return (nominal * (_num(bond.get('price')) or 100) / 100 + coupon * (day - prev).days / (nxt - prev).days) * count

    months, period, capitalizes, index = BOND_TYPES.get(bond.get('type'), BOND_TYPES['EDO'])
    buy, margin = _date(bond['purchaseDate']), _num(bond.get('margin')) / 100
    day = min(day, add_months(buy, months))
    capital, accrued = NOMINAL, 0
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
    return (capital + accrued) * count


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


def asset_value(asset, day):
    """Aktywo wyceniane ręcznie: po linii prostej między zapisanymi wartościami (assetHistory.js)."""
    now, h = _num(asset.get('value')), asset.get('history') or []
    if len(h) < 2:
        return now
    pts = [(_date(p['date']), _num(p['value'])) for p in h]
    pts[-1] = (pts[-1][0], now)
    if day < pts[0][0]:
        return pts[0][1]
    for (d0, v0), (d1, v1) in zip(pts, pts[1:]):
        if day < d1:
            return v0 + (v1 - v0) * (day - d0).days / (d1 - d0).days
    return now


def future_symbol(asset):
    code = str((asset.get('future') or {}).get('code') or '').strip().upper()
    return f'STOOQ:{code}' if code else None


def outside_value(bonds, assets, day, cpi, nbp, rates, prices=None):
    """Suma w złotych na dany dzień. Obligacje i lokaty od daty zakupu, reszta
    w obecnej wartości. Zepsuty wpis pomijamy — nie może zabrać całego widgetu."""
    total = 0.0
    for b in bonds:
        try:
            closed = b.get('closed')          # wykupiona: zero od dnia wykupu
            if _date(b['purchaseDate']) <= day and not (closed and day >= _date(closed['date'])):
                total += bond_value(b, cpi, nbp, day)
        except (KeyError, TypeError, ValueError, ArithmeticError, AttributeError):
            continue
    for a in assets:
        try:
            fx, dep, fut = rates.get(a.get('currency') or 'PLN', 1), a.get('deposit'), a.get('future')
            v = asset_value(a, day)
            if dep:
                v = deposit_value(a.get('value'), dep, day) if _date(dep['startDate']) <= day else 0
            elif fut:
                price = (prices or {}).get(future_symbol(a))
                if price and price > 0:
                    side = -1 if fut.get('side') == 'short' else 1
                    v = _round2(v + _round2(side * _num(fut.get('contracts')) * _num(fut.get('multiplier')) * (price - _num(fut.get('entryPrice')))))
            total += v * fx
        except (KeyError, TypeError, ValueError, ArithmeticError, AttributeError):
            continue
    return total
