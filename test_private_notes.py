"""Prywatne opisy (private_notes.py): czyszczenie danych z plików biur i „każdy widzi swoje”. Dane zmyślone."""
import base64
import copy
import gzip

import private_notes as pn

cash = lambda note, price=100, **x: {'type': 'CASH', 'price': price, 'note': note, 'importId': 'imp_1', 'brokerPositionId': '9', **x}
clean = lambda *a, **k: pn.clean_note(cash(*a, **k))
assert [clean('Transfer from 7654321 to 1234567'), clean('Withdrawal from 7654321', -5), clean('eWallet OT|BA:61109010140000071219812874', -5),
        clean('Blik(Payu) deposit, PayU provider transaction id=X1GUEST'), clean('Swap of position #12345678', kind='cfd')] == ['Transfer', 'Withdrawal', 'Withdrawal', 'Deposit', 'Swap']
assert clean('Janina Kowalska, zasilenie') == 'Deposit' and clean('IKZE deposit') == 'IKZE deposit' and clean('Deposit') == 'Deposit'
assert clean('Free-funds Interest 2026-11', kind='interest') == 'Free-funds Interest 2026-11'
# Własne notatki zostają, z importu znika tylko długi numer i e-mail
assert pn.clean_note({'type': 'CASH', 'price': 5, 'note': 'premia roczna 2026'}) == 'premia roczna 2026'
assert pn.clean_note({'type': 'BUY', 'note': 'OPEN BUY 3 @ 102.20', 'importId': 'i'}) == 'OPEN BUY 3 @ 102.20'
assert pn.clean_note({'type': 'BUY', 'note': 'z konta PL61 1090 1014 0000 0712 1981 2874 a@b.pl', 'importId': 'i'}) == 'z konta'

tx = {'id': 'a', 'type': 'BUY', 'symbol': 'PKO.WA', 'qty': 1, 'price': 5}
old = {'transactions': [{**tx, 'note': 'moja', 'labels': ['ike'], 'memberNotes': {'ola': {'note': 'uwaga Oli'}}}], 'otherAssets': [{'id': 'o', 'name': 'Złoto', 'note': 'w sejfie'}],
       'importSnapshots': {'imp_0': {'cash': {}, 'replaced': pn.repack([{**tx, 'id': 'z', 'note': 'dawna'}], {'gz': '1'})}}}
keep = copy.deepcopy(old)
own, ola, jan = pn.view(old, 'ja', True), pn.view(old, 'ola', False), pn.view(old, 'jan', False)
assert own['transactions'][0] == {**tx, 'note': 'moja', 'labels': ['ike']}
assert ola['transactions'][0] == {**tx, 'note': 'uwaga Oli'} and jan['transactions'][0] == {**tx, 'note': ''}
for v in (ola, jan):
    text = str(v) + str(pn.unpack(v['importSnapshots']['imp_0']['replaced']))
    assert not any(s in text for s in ('moja', 'ike', 'sejfie', 'dawna', 'memberNotes'))
assert 'uwaga Oli' not in str(own) + str(jan) and old == keep

# Zapis osoby z dostępem: opisy właściciela zostają, a jej własne widzi tylko ona
sent = copy.deepcopy(jan)
sent['transactions'] = [{**sent['transactions'][0], 'price': 6, 'note': 'Jana'}, {**tx, 'id': 'b', 'note': 'nowa Jana', 'memberNotes': {'ola': {'note': 'podrobione'}}}, {**tx, 'id': 'z', 'note': ''}]
new = pn.merge(old, sent, 'jan', False)
assert [t['note'] for t in pn.view(new, 'ja', True)['transactions']] == ['moja', '', 'dawna'] and new['transactions'][0]['price'] == 6
assert [t['note'] for t in pn.view(new, 'jan', False)['transactions']] == ['Jana', 'nowa Jana', ''] and [t['note'] for t in pn.view(new, 'ola', False)['transactions']] == ['uwaga Oli', '', '']
assert new['otherAssets'][0]['note'] == 'w sejfie' and pn.unpack(new['importSnapshots']['imp_0']['replaced'])[0]['note'] == 'dawna'
# Właściciel czyści swój opis: opis Oli zostaje; transakcja usunięta razem z opisami
mine = pn.view(old, 'ja', True)
mine['transactions'][0] = {**mine['transactions'][0], 'note': ''}
assert pn.merge(old, mine, 'ja', True)['transactions'][0]['memberNotes'] == {'ola': {'note': 'uwaga Oli'}}
assert pn.merge(old, {'transactions': []}, 'ja', True)['transactions'] == []

entry = {'items': [{'kind': 'tx', 'op': 'edit', 'item': {**tx, 'note': 'x'}, 'was': {'note': 'y'}}, {'kind': 'tx', 'op': 'add', 'item': {**tx, 'note': 'x'}}], 'more': 0}
assert pn.view_changes(entry, 'ja', 'ja') is entry
assert pn.view_changes(entry, 'ja', 'ola') == {'items': [{'kind': 'tx', 'op': 'add', 'item': tx}], 'more': 0}
assert pn.view_changes({'items': entry['items'][:1], 'more': 0}, 'ja', 'ola') is None
assert pn.clean_changes({'items': [{'kind': 'tx', 'op': 'add', 'item': cash('Transfer from 1 to 2')}], 'more': 3})['items'][0]['item'].get('note') is None
assert pn.clean_changes(entry) is None

row = {'memberNotes': {'ola': {'note': 'x'}}}
assert pn.forget_member(row, 'ola') and row == {} and not pn.forget_member(row, 'ola')
# Kopia sprzed importu: mały plik nie może się rozpakować do setek megabajtów; limit jest wspólny dla wszystkich importów.
def packed(size):
    return {'replaced': {'gz': base64.b64encode(gzip.compress(b'[' + b' ' * size + b']')).decode()}}
pn.merge({}, {'importSnapshots': {'a': packed(pn.MAX_UNPACKED // 2 - 10)}}, 'ja', True)
for snaps in ({'a': packed(pn.MAX_UNPACKED)}, {'a': packed(pn.MAX_UNPACKED // 2), 'b': packed(pn.MAX_UNPACKED // 2)}, {'a': {'replaced': {'gz': 'AAAA'}}}, {'a': {'replaced': {'gz': 5}}}):
    for owner in (True, False):
        try:
            pn.merge({}, {'importSnapshots': snaps}, 'ja', owner)
            assert False, 'kopia ponad limit albo uszkodzona przeszła'
        except ValueError:
            pass
print('OK test_private_notes')
