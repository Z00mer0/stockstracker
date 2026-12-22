"""Kalendarz spółek: daty wyników i dywidend z Yahoo, pamięć, awarie źródeł."""
import datetime
import json
import os
import sys
import urllib.error
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import server                                    # noqa: E402

fails = []
def check(cond, msg):
    if not cond:
        fails.append(msg)

def ts(iso, hour=0):
    return int(datetime.datetime.fromisoformat(f'{iso}T{hour:02d}:00:00+00:00').timestamp())
def res(earn=(), est=None, ex=None, pay=None, last=None, cur='USD', kind='EQUITY'):
    return {'calendarEvents': {'earnings': {'earningsDate': [{'raw': ts(d, 21), 'fmt': d} for d in earn], 'isEarningsDateEstimate': est},
                               **({'exDividendDate': {'raw': ts(ex)}} if ex else {}), **({'dividendDate': {'raw': ts(pay)}} if pay else {})},
            'defaultKeyStatistics': {'lastDividendValue': {'raw': last[1]}, 'lastDividendDate': {'raw': ts(last[0])}} if last else {},
            'price': {'currency': cur, 'quoteType': kind}}

E = lambda r: server._company_calendar_entry(r, '2026-12-22')
e = E(res(['2027-01-28'], ex='2027-02-06', pay='2027-02-12', last=('2026-11-07', 0.26)))
check((e['earnings'], e['estimated'], e['exDate'], e['payDate'], e['amount'], e['amountApprox']) == ('2027-01-28', False, '2027-02-06', '2027-02-12', 0.26, True), f'USA: {e}')
e = E(res(['2027-03-10', '2027-03-15'], ex='2027-01-15', last=('2027-01-15', 5.48), cur='PLN'))
check(e['estimated'] and e['earnings'] == '2027-03-10' and e['amountApprox'] is False and e['payDate'] is None, f'przedział dat, kwota z tego odcięcia: {e}')
e = E(res(['2026-11-20'], ex='2026-11-07', pay='2026-11-13', last=('2026-11-07', 1)))
check(e['earnings'] is None and e['exDate'] is None and e['payDate'] is None and e['amount'] is None, f'wszystko minęło: {e}')
e = E(res(ex='2026-12-18', pay='2027-01-05', last=('2026-12-18', 1)))
check(e['exDate'] == '2026-12-18' and e['payDate'] == '2027-01-05', f'po odcięciu, przed wypłatą: {e}')
e = E(res(ex='2027-02-06', pay='2026-12-30'))
check(e['payDate'] is None, f'wypłata poprzedniej dywidendy nie należy do następnej: {e}')
check(E(res(ex='2027-01-10', last=('2026-07-10', 12), cur='GBp'))['amount'] is None, 'Londyn bez kwoty')
check(E(None)['earnings'] is None and E({'calendarEvents': None})['exDate'] is None, 'puste')
check(E(res(kind='ETF'))['equity'] is False, 'ETF')

# Pamięć, spółki nieznane, awaria, symbole bez kalendarza.
asked = []
def fake(symbol, modules):
    asked.append(symbol)
    if symbol == 'BRAK':
        raise urllib.error.HTTPError('', 404, '', {}, None)
    if symbol == 'PADA.WA':
        raise OSError('timeout')
    return res(['2099-01-28'], ex='2099-02-06', last=('2099-02-06', 2), cur='PLN')
server._get_yf_opener = lambda: (None, 'x')
server._yf_quotesummary = fake
os.environ.pop('FINNHUB_TOKEN', None)
def no_page(path):
    raise OSError('Bankier nie odpowiada')          # GPW: wtedy pytamy Yahoo
server._bankier_page = no_page
got = server._company_calendar(['ALE.WA', 'BRAK', 'PADA.WA', '1234.N', 'BTC-USD', 'BRK-B', 'STOOQ:FW20'])
check(sorted(got) == ['ALE.WA', 'BRAK', 'BRK-B', 'PADA.WA'], f'symbole: {sorted(got)}')
check(got['PADA.WA'] is None and got['BRAK']['earnings'] is None and got['ALE.WA']['earnings'] == '2099-01-28', f'wyniki: {got}')
n = len(asked)
server._company_calendar(['ALE.WA', 'BRAK'])
check(len(asked) == n, 'drugi raz z pamięci')
div = server._upcoming_dividends(['ALE.WA', 'BRAK'])
check(div == [{'symbol': 'ALE.WA', 'exDate': '2099-02-06', 'payDate': None, 'amount': 2, 'proposed': False, 'amountApprox': False, 'currency': 'PLN', 'isManual': False}], f'dywidendy: {div}')

# Bez sesji Yahoo: spółka z USA z Finnhuba, polska bez zgadywania.
def no_session():
    raise OSError('blokada')
server._get_yf_opener = no_session
os.environ['FINNHUB_TOKEN'] = 'test'
class Resp:
    def __init__(self, body): self.body = body
    def read(self): return json.dumps(self.body).encode()
    def __enter__(self): return self
    def __exit__(self, *a): return False
real = server.urllib.request.urlopen
server.urllib.request.urlopen = lambda req, timeout=0: Resp({'earningsCalendar': [{'symbol': 'NVDA', 'date': '2099-05-20'}, {'symbol': 'NVDA', 'date': '2099-02-25'}]})
got = server._company_calendar(['NVDA', 'KGH.WA'])
check(got['NVDA']['earnings'] == '2099-02-25' and got['KGH.WA'] is None, f'zapas: {got}')
server.urllib.request.urlopen = real

if fails:
    print('FAIL:'); [print(' -', f) for f in fails]; sys.exit(1)
print('OK test_company_calendar')
