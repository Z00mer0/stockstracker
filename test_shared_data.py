"""Co jest wspólne dla wszystkich kont: tylko dane publiczne (statycznie, z server.py; na dwóch kontach: e2e/accounts.e2e.js)."""
import re
from pathlib import Path

src = (Path(__file__).parent / 'server.py').read_text()
tables = {m.group(1): m.group(2) for m in re.finditer(r'CREATE TABLE IF NOT EXISTS (\w+)\s*\((.*?)\n\s*\)"""', src, re.S)}
shared = {t for t, c in tables.items() if not re.search(r'^\s*(username|user_id|portfolio_id)\s', c, re.M)}
# Nowa tabela bez właściciela musi trafić tu świadomie: żadna nie może trzymać tego, co wpisał użytkownik.
PUBLIC = {'logo_domains', 'symbol_profiles', 'financials', 'stock_summaries', 'company_profiles', 'gpw_reports', 'gpw_isins',
          'financial_analyses', 'fx_rates_history', 'symbol_price_cache', 'push_runs', 'one_time_jobs'}
assert shared - PUBLIC == {'withdrawals'}, shared ^ PUBLIC          # odstąpienia od umowy: szukane po `ref` konta
assert all('ref=%s' in q or 'NOT done' in q or 'mailed' in q or 'sub_id=%s' in q
           for q in re.findall(r'FROM withdrawals[^\n]*', src)), re.findall(r'FROM withdrawals[^\n]*', src)

# Sprawozdania wpisane lub wgrane przez kogoś nie są pokazywane innym.
reads = re.findall(r'SELECT [^\n]*data_json[^\n]* FROM financials WHERE [^\n]*', src)
assert len(reads) >= 6 and all('{_FROM_SOURCE}' in q for q in reads), reads
print('OK test_shared_data')
