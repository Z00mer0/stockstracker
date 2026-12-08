"""Domeny do logo spółek: strona z Yahoo, emitent ETF-u z nazwy, Finnhub;
błąd źródła nie zapisuje „brak logo”."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import server                                    # noqa: E402

fails = []
def check(cond, msg):
    if not cond:
        fails.append(msg)

YF = {
    'NU': {'assetProfile': {'website': 'https://www.nubank.com.br'}},
    'IWDA.AS': {'fundProfile': {'family': 'iShares'}, 'quoteType': {'longName': 'iShares Core MSCI World UCITS ETF'}},
    'ETFBW20TR.WA': {'quoteType': {'longName': 'Beta ETF WIG20TR Portfelowy FIZ'}},
    'XYZ': {'quoteType': {'longName': 'Xyz Corp'}},
}
def fake_yf(sym, modules):
    if sym == 'ERR':
        raise TimeoutError('yahoo')
    return YF.get(sym)
server._yf_quotesummary = fake_yf
server.os.environ.pop('FINNHUB_TOKEN', None)

check(server._resolve_logo_domain('NU') == ('nubank.com.br', False), f"NU: {server._resolve_logo_domain('NU')}")
check(server._resolve_logo_domain('IWDA.AS') == ('ishares.com', False), 'iShares')
check(server._resolve_logo_domain('ETFBW20TR.WA') == ('betasecurities.pl', False), 'Beta ETF')
check(server._resolve_logo_domain('XYZ') == (None, False), 'brak domeny bez błędu')
check(server._resolve_logo_domain('ERR') == (None, True), 'błąd Yahoo')
check(server._domain_of('nubank.com.br') == 'nubank.com.br' and server._domain_of('https://WWW.Uber.com/pl') == 'uber.com', 'domain_of')

if fails:
    print('FAIL:'); [print(' -', f) for f in fails]; sys.exit(1)
print('OK test_logo_domains')
