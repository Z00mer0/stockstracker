"""Dane finansowe w prompcie analizy AI: ostatnie okresy, bez pustych pól,
duże kwoty w mln — pełny JSON przekraczał limit tokenów Groq."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import server                                    # noqa: E402

fails = []
def check(cond, msg):
    if not cond:
        fails.append(msg)

periods = [{'date': f'{2000 + i}-12-31', 'revenue': 1_234_567_890.0 + i, 'grossMargin': 0.456789,
            'eps': 1.23456, 'netDebt': None, 'notes': ''} for i in range(40)]
fin = {'currency': 'USD', 'source': 'sec', 'sharesOutstanding': 913_000_000, 'periods': list(reversed(periods))}
c = server._compact_financials(fin)
check(len(c['periods']) == 8, f"okresy: {len(c['periods'])}")
check(c['periods'][0]['date'] == '2032-12-31' and c['periods'][-1]['date'] == '2039-12-31', f"kolejność: {c['periods'][0]['date']} {c['periods'][-1]['date']}")
p = c['periods'][-1]
check(p['revenue'] == '1,23 mld' and p['grossMargin'] == '45,7%' and p['eps'] == 1.2346, f'liczby: {p}')
check(server._compact_financials({'periods': [{'date': 'x', 'netDebt': 69_700_000_000, 'capex': -850_300_000, 'revenueGrowthYoY': -0.123}]})['periods'][0] == {'date': 'x', 'netDebt': '69,70 mld', 'capex': '-850,3 mln', 'revenueGrowthYoY': '-12,3%'}, 'jednostki')
check(server._compact_financials({'periods': [{'date': 'x', 'netDebt': -58_700_000}]})['periods'][0]['netDebt'] == '58,7 mln więcej gotówki niż długu', 'gotówka netto')
check('netDebt' not in p and 'notes' not in p, f'puste pola: {p}')
check(c['sharesOutstanding'] == '913,0 mln szt.' and c['currency'] == 'USD', f'nagłówek: {c}')
full = len(json.dumps(fin)); short = len(json.dumps(c, separators=(',', ':')))
check(short * 4 < full, f'rozmiar: {short} vs {full}')
check(server._compact_financials({'periods': None})['periods'] == [], 'brak okresów')

if fails:
    print('FAIL:'); [print(' -', f) for f in fails]; sys.exit(1)
print('OK test_ai_prompt')
