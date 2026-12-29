"""Zapis samych zmian w portfelu (frontend: utils/portfolioDelta.js).

Przy 16 tysiącach transakcji każda zmiana gotówki wysyłała 4 MB i przepisywała całą historię
w bazie. Teraz aplikacja podaje, co zostaje bez zmian (`keep`), a transakcje jako dodane albo
zmienione (`txSet`) i usunięte (`txDel`). Podstawą jest wersja, na której zbudowano zapis."""

KEYS = ('portfolio', 'transactions', 'snapshots', 'snapshotsInvested', 'snapshotsFx', 'snapshotsCapital', 'snapshotsCapitalNative',
        'snapshotsRebuilt', 'historyMeta', 'cash', 'otherAssets', 'importSnapshots', 'bonds')


class Stale(Exception):
    """Zapis odwołuje się do transakcji, której już nie ma — aplikacja musi wczytać dane od nowa."""


def keeps_transactions(body):
    return 'transactions' in (body.get('keep') or [])


def expand(stored, body):
    """Pełne dane do zapisu z obecnych (tak, jak widzi je ta osoba) i samych zmian.
    Bez zmian w transakcjach wynik nie ma klucza `transactions`. ValueError — zły format."""
    keep, tx_set, tx_del = body.get('keep') or [], body.get('txSet') or [], body.get('txDel') or []
    if not all(isinstance(x, list) for x in (keep, tx_set, tx_del)) or not all(k in KEYS for k in keep) \
            or not all(isinstance(t, dict) and isinstance(t.get('id'), str) and t['id'] for t in tx_set) or not all(isinstance(i, str) for i in tx_del):
        raise ValueError('Odrzucono zapis: zły format zmian.')
    data = {k: body[k] for k in KEYS if k in body and k != 'transactions'}
    data.update({k: stored[k] for k in keep if k != 'transactions' and k in stored})
    if keeps_transactions(body):
        if tx_set or tx_del:
            raise ValueError('Odrzucono zapis: zły format zmian.')
    else:
        rows = {t['id']: t for t in stored.get('transactions') or []}
        for i in tx_del:
            if rows.pop(i, None) is None:
                raise Stale()
        rows.update({t['id']: t for t in tx_set})
        data['transactions'] = list(rows.values())
    portfolio = data.get('portfolio')
    if not isinstance(portfolio, dict) or not isinstance(portfolio.get('holdings'), list):
        raise ValueError('Odrzucono zapis: brakuje listy pozycji lub transakcji.')
    return data


def changed_rows(old, new):
    """(transakcje dodane albo zmienione, id usuniętych) — tyle trzeba zapisać w bazie."""
    before = {t.get('id'): t for t in old}
    now = {t['id']: t for t in new}
    return [t for i, t in now.items() if before.get(i) != t], [i for i in before if i not in now]
