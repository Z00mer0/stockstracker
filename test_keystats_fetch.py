"""Wskaźniki spółki, której nikt nie ma w portfelu: sprawozdania dociągane raz na godzinę,
a nie dopiero po otwarciu zakładki Finanse."""
import sys

sys.path.insert(0, str(__import__('pathlib').Path(__file__).parent))
import server                                    # noqa: E402

fails, asked = [], []


def check(name, cond, detail=''):
    print(('PASS  ' if cond else 'FAIL  ') + name + ('  -- ' + str(detail) if detail else ''))
    if not cond:
        fails.append(name)


server._refresh_financials_background = lambda symbols: asked.append(symbols)
server._fetch_missing_financials('LPP.WA')
server._fetch_missing_financials('LPP.WA')
server._fetch_missing_financials('KO')
check('każda spółka pobierana raz', asked == [['LPP.WA'], ['KO']], asked)

server._FIN_TRIED['LPP.WA'] -= 3601
server._fetch_missing_financials('LPP.WA')
check('po godzinie ponowna próba', asked[-1] == ['LPP.WA'] and len(asked) == 3, asked)

print('\n' + ('BLEDY: ' + ', '.join(fails) if fails else 'WSZYSTKO OK'))
sys.exit(1 if fails else 0)
