"""Karta ETF-u: koszt, kraj, Acc/Dist, replikacja… z etf_data.json (tools/build_etf_data.py)."""
import functools
import json
from pathlib import Path

_KEYS = {'n': 'name', 'f': 'family', 'c': 'country', 't': 'ter', 'td': 'terDate', 'p': 'policy', 'r': 'replication', 'a': 'aum', 'ac': 'aumCurrency',
         'm': 'active', 'e': 'etc'}


@functools.lru_cache(maxsize=1)
def _data():
    data = json.loads((Path(__file__).parent / 'etf_data.json').read_text(encoding='utf-8'))
    listings = {}
    for symbol, isin in data['symbols'].items():
        listings.setdefault(isin, []).append(symbol)
    return data, listings


def lookup(symbol):
    """Karta funduszu o tym symbolu (z giełdą: VWCE.DE) albo None."""
    data, listings = _data()
    isin = data['symbols'].get(symbol)
    if not isin:
        return None
    card = {_KEYS[k]: v for k, v in data['funds'][isin].items()}
    return {**card, 'isin': isin, 'listings': listings[isin], 'asOf': data['asOf']}
