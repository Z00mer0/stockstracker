"""Opisy i etykiety transakcji są prywatne: każdy widzi tylko to, co sam wpisał.

Właściciel ma je w transakcji (`note`, `labels`), a osoby z dostępem do jego portfela w polu
`memberNotes` ({użytkownik: {...}}), które nigdy nie wychodzi z serwera.
Tu też czyszczenie opisów z plików biur: były w nich numery rachunków i dane przelewów."""
import base64
import gzip
import json
import re
import zlib

PRIVATE = ('note', 'labels')
LISTS = ('transactions', 'otherAssets')


# ── Opisy z plików biur ──────────────────────────────────────────────────────
_BROKER = [
    (r'^Transfer (from|to|out)\b', 'Transfer'), (r'^Withdrawal from\b', 'Withdrawal'), (r'^Currency conversion\b', 'Currency conversion'),
    (r'^Profit of position\b', 'Close trade'), (r'^Swap of position\b', 'Swap'), (r'^Rollover of position\b', 'Rollover'),
    (r'^option_instrument\b', 'Option premium'), (r'^eWallet\b|provider transaction', None),
]
_PLAIN = re.compile(r'(ike |ikze )?(deposit|withdrawal|transfer|currency conversion|wpłata|wypłata|przelew)', re.I)


def clean_note(tx):
    """Opis transakcji bez danych z przelewu. Własne notatki (bez importu z pliku) zostają, jak są."""
    note = str(tx.get('note') or '')
    if not note:
        return tx.get('note')
    by_sign = 'Withdrawal' if (tx.get('price') or 0) < 0 else 'Deposit'
    if str(tx.get('type')).upper() == 'CASH':
        for pattern, label in _BROKER:
            if re.search(pattern, note):
                return label or by_sign
        # Wpłata albo wypłata z pliku biura: tytuł przelewu może być czyimś nazwiskiem.
        if tx.get('importId') and tx.get('brokerPositionId') and not tx.get('kind') and not _PLAIN.fullmatch(note):
            return by_sign
    if tx.get('importId'):
        masked = re.sub(r'[A-Z]{0,2}\d(?: ?\d){7,}', '', re.sub(r'\S+@\S+', '', note))
        return note if masked == note else re.sub(r' {2,}', ' ', masked).strip()
    return note


def clean_all(txs):
    """Czyści opisy w miejscu; True, gdy coś zmieniono."""
    changed = False
    for tx in txs:
        if isinstance(tx, dict):
            note = clean_note(tx)
            if note != tx.get('note'):
                tx['note'] = note
                changed = True
    return changed


def clean_changes(entry):
    """Stary wpis historii zmian bez opisów operacji gotówkowych; None, gdy nic się nie zmienia."""
    items, changed = [], False
    for it in entry.get('items') or []:
        item, was = it.get('item') or {}, it.get('was') or {}
        if it.get('kind') == 'tx' and str(item.get('type')).upper() == 'CASH' and ('note' in item or 'note' in was):
            it = _without_private(it)
            changed = True
        if it:
            items.append(it)
    return {**entry, 'items': items} if changed else None


# Transakcje sprzed importu schowane do cofnięcia (frontend: utils/pack.js).
def unpack(packed):
    if isinstance(packed, dict) and packed.get('gz'):
        return json.loads(_gunzip(packed['gz'], MAX_UNPACKED))
    return packed if isinstance(packed, list) else []


# Pełna historia z XTB (16 tys. transakcji) to około 4 MB. Bez limitu mały plik rozpakowywał się do setek MB.
MAX_UNPACKED = 16 * 1024 * 1024


def _gunzip(gz, limit):
    try:
        raw = zlib.decompressobj(31).decompress(base64.b64decode(gz), limit + 1)
    except (zlib.error, TypeError) as e:
        raise ValueError('Odrzucono zapis: uszkodzona kopia sprzed importu.') from e
    if len(raw) > limit:
        raise ValueError('Odrzucono zapis: kopia sprzed importu jest za duża.')
    return raw


def check_packed(snaps):
    """ValueError, gdy schowane transakcje ze wszystkich importów razem przekraczają limit."""
    left = MAX_UNPACKED
    for s in (snaps or {}).values():
        packed = s.get('replaced') if isinstance(s, dict) else None
        if isinstance(packed, dict) and packed.get('gz'):
            left -= len(_gunzip(packed['gz'], left))


def repack(rows, like):
    if isinstance(like, dict) and like.get('gz'):
        return {'gz': base64.b64encode(gzip.compress(json.dumps(rows, ensure_ascii=False).encode())).decode()}
    return rows


# ── Każdy widzi swoje ────────────────────────────────────────────────────────
def _own(row):
    return {k: row[k] for k in PRIVATE if row.get(k)}


def _bare(row):
    out = {k: v for k, v in row.items() if k not in PRIVATE and k != 'memberNotes'}
    return {**out, 'note': ''}


def _seen_by(row, viewer, owner):
    if owner:
        return {k: v for k, v in row.items() if k != 'memberNotes'} if 'memberNotes' in row else row
    return {**_bare(row), **((row.get('memberNotes') or {}).get(viewer) or {})}


def view(data, viewer, owner):
    """Dane portfela tak, jak widzi je ta osoba."""
    out = {**data, **{k: [_seen_by(r, viewer, owner) for r in data.get(k) or []] for k in LISTS}}
    if not owner:
        out['importSnapshots'] = {i: {**s, 'replaced': repack([_bare(t) for t in unpack(s['replaced'])], s['replaced'])}
                                  if isinstance(s, dict) and s.get('replaced') else s
                                  for i, s in (data.get('importSnapshots') or {}).items()}
    return out


def merge(old, new, viewer, owner):
    """Zapis od tej osoby z opisami pozostałych, których ona nie widzi. Zmienia `new` w miejscu."""
    check_packed(new.get('importSnapshots'))
    snaps = old.get('importSnapshots') or {}
    for key in LISTS:
        prev = {}
        if key == 'transactions' and not owner:       # cofnięty import oddaje dawne transakcje
            for s in snaps.values():
                prev.update({t.get('id'): t for t in unpack((s or {}).get('replaced'))})
        prev.update({r.get('id'): r for r in old.get(key) or []})
        rows = new.get(key) or []
        for i, row in enumerate(rows):
            if not isinstance(row, dict):
                continue
            was = prev.get(row.get('id')) or {}
            notes = dict(was.get('memberNotes') or {})
            if owner:
                row = {k: v for k, v in row.items() if k != 'memberNotes'}
            else:
                notes.pop(viewer, None)
                if _own(row):
                    notes[viewer] = _own(row)
                row = {**_bare(row), **_own(was)}
            rows[i] = {**row, 'memberNotes': notes} if notes else row
        if key == 'transactions' and not owner:
            for i, s in (new.get('importSnapshots') or {}).items():
                if not isinstance(s, dict) or not s.get('replaced'):
                    continue
                if (snaps.get(i) or {}).get('replaced'):
                    s['replaced'] = snaps[i]['replaced']
                else:
                    s['replaced'] = repack([{**_bare(t), **_own(prev.get(t.get('id')) or {})} for t in unpack(s['replaced'])], s['replaced'])
    return new


def _without_private(it):
    """Zmiana bez opisów; None, gdy dotyczyła samego opisu."""
    strip = lambda d: {k: v for k, v in (d or {}).items() if k not in PRIVATE}
    out = {**it, 'item': strip(it.get('item'))}
    if 'was' in it:
        out['was'] = strip(it['was'])
        if not out['was']:
            return None
    return out


def view_changes(entry, author, viewer):
    """Wpis historii zmian: cudze opisy znikają. None, gdy nic więcej w nim nie było."""
    if author == viewer:
        return entry
    items = [x for x in map(_without_private, entry.get('items') or []) if x]
    return {**entry, 'items': items} if items or entry.get('more') else None


def forget_member(row, viewer):
    """Usuwa opisy osoby, która skasowała konto; True, gdy jakieś były."""
    notes = row.get('memberNotes') or {}
    if viewer not in notes:
        return False
    del notes[viewer]
    if not notes:
        row.pop('memberNotes')
    return True
