"""Yahoo przez Vercela: adres zapytania, zapas i brak spółki."""
import io, json, urllib.error
import server as s

asked = []
def fake(status):
    def f(req, timeout=0):
        asked.append(req.full_url)
        if status != 200:
            raise urllib.error.HTTPError(req.full_url, status, 'x', {}, None)
        return io.BytesIO(json.dumps({'quoteSummary': {'result': [{'price': {'ok': 1}}]}}).encode())
    return f

direct = []
s._get_yf_opener = lambda: direct.append(1) or (_ for _ in ()).throw(RuntimeError('wprost'))
real = s.urllib.request.urlopen
try:
    s.urllib.request.urlopen = fake(200)
    assert s._yf_quotesummary('PKO.WA', 'price,calendarEvents') == {'price': {'ok': 1}}
    assert asked[-1].endswith('/api/yahoo?symbol=PKO.WA&modules=price,calendarEvents'), asked[-1]
    assert not direct
    # 502 z Vercela → próba wprost; 404 (nieznana spółka) → bez drugiego pytania
    s.urllib.request.urlopen = fake(502)
    try: s._yf_quotesummary('PKO.WA', 'price'); assert False
    except RuntimeError: assert len(direct) == 1
    # odmowa zapamiętana — następne pytanie bez czekania na sieć
    n = len(asked)
    try: s._yf_quotesummary('PKO.WA', 'price'); assert False
    except RuntimeError: assert len(asked) == n and len(direct) == 1
    s._YF_REFUSED['until'] = 0
    s.urllib.request.urlopen = fake(404)
    try: s._yf_quotesummary('XXX', 'price'); assert False
    except urllib.error.HTTPError as e: assert e.code == 404 and len(direct) == 1
finally:
    s.urllib.request.urlopen = real
print('ok')
