"""Krypto: symbole dla Yahoo, wycena pozycji w złotych i nocny zapis."""
import json
import server as s

assert s._yahoo_symbol('BTC') == 'BTC-USD' and s._yahoo_symbol('uni') == 'UNI7083-USD'
assert s._yahoo_symbol('AAPL') == 'AAPL' and s._yahoo_symbol('PKO.WA') == 'PKO.WA'

fx = {'PLN': 1.0, 'USD': 4.0, 'EUR': 4.4}
assert s._price_in('BTC', 90000, 'PLN', fx) == 360000
assert s._price_in('BTC', 90000, 'USD', fx) == 90000
assert abs(s._price_in('ETH-EUR', 3000, 'PLN', fx) - 13200) < 1e-6
assert s._price_in('AAPL', 250, 'EUR', fx) == 250          # akcje bez zmian
assert s._price_in('BTC', 90000, 'PLN', {'PLN': 1.0}) is None

w = s._widget_summary_from([('BTC', 0.5, 'PLN', 300000)], [], {'BTC': {'price': 90000, 'changePct': 0.0}}, fx)
assert w['value'] == 180000, w

# Nocny zapis: Londyn w funtach, krypto z pary.
asked = []
def fake(url, timeout=0):
    asked.append(url)
    import io
    return io.BytesIO(json.dumps({'chart': {'result': [{'meta': {'regularMarketPrice': 450, 'currency': 'GBp'}}]}}).encode())
s.urllib.request.urlopen, real = (lambda req, timeout=0: fake(req.full_url)), s.urllib.request.urlopen
try:
    assert s._fetch_price_chart('BP.L') == 4.5
    s._fetch_price_chart('BTC')
    assert 'BTC-USD' in asked[-1]
finally:
    s.urllib.request.urlopen = real
print('ok')
