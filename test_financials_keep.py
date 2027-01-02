"""Odświeżone sprawozdanie nie gubi nowszego kwartału, który już jest w bazie."""
import copy
import json
import server

Q = lambda d, net: {'date': d, 'revenue': net * 5, 'netIncome': net}
fin = lambda *q, **k: {'period': 'quarterly', 'currency': 'PLN', 'version': server.fundamentals.VERSION, 'origin': 'yahoo', 'valuation': {}, 'periods': list(q), **k}
stored = None


class Cur:
    def __enter__(self): return self
    def __exit__(self, *a): return False
    def cursor(self): return self
    def execute(self, *a): pass
    def fetchone(self): return stored and (json.dumps(stored),)


server.DATABASE_URL, server._conn = 'x', Cur
dates = lambda new: [p['date'] for p in server._keep_newest('ABC.WA', copy.deepcopy(new))['periods']]
new = fin(Q('2026-06-30', 529), Q('2026-03-31', 341))
both = ['2026-06-30', '2026-03-31']

assert dates(new) == both                                                  # nic w bazie
stored = fin(Q('2026-09-30', 574), Q('2026-06-30', 529), Q('2026-03-31', 341))
assert dates(new) == ['2026-09-30'] + both                                 # źródło cofnęło kwartał
assert dates(fin(Q('2026-09-30', 580), *new['periods'])) == ['2026-09-30'] + both
assert server._keep_newest('ABC.WA', fin(Q('2026-09-30', 580), *new['periods']))['periods'][0]['netIncome'] == 580     # nowe dane wygrywają
stored = {**stored, 'version': -1}
assert dates(new) == both                                                  # zapis ze starego odczytu
stored = fin(Q('2026-09-30', 574), Q('2026-06-30', 900), Q('2026-03-31', 341))
assert dates(new) == both                                                  # źródło poprawiło wspólny kwartał: stary zapis niepewny
print('OK test_financials_keep')
