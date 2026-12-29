"""Karta ETF-u: koszt, kraj, Acc/Dist, replikacja… z etf_data.json (tools/build_etf_data.py), skład z etf_composition.json (tools/etf_composition.py)."""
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


@functools.lru_cache(maxsize=1)
def _compositions():
    return json.loads((Path(__file__).parent / 'etf_composition.json').read_text(encoding='utf-8'))


def holdings(symbol):
    """Skład w kształcie /api/etf-holdings (wagi 0–1) albo None."""
    c = _compositions().get(_data()[0]['symbols'].get(symbol))
    if not c or not (c.get('top') or c.get('sectors')):
        return None
    return {'name': '', 'holdings': [{'symbol': h.get('s'), 'name': h['n'], 'weight': h['w'] / 100} for h in c.get('top', [])],
            'sectors': {'Inne' if k == 'Other' else k: v / 100 for k, v in c.get('sectors', {}).items()}, 'assets': {k: v / 100 for k, v in c.get('assets', {}).items()}}


def lookup(symbol):
    """Karta funduszu o tym symbolu (z giełdą: VWCE.DE) albo None."""
    data, listings = _data()
    isin = data['symbols'].get(symbol)
    if not isin:
        return None
    card = {_KEYS[k]: v for k, v in data['funds'][isin].items()}
    parts = _compositions().get(isin)
    return {**card, 'isin': isin, 'listings': listings[isin], 'asOf': data['asOf'], **({'composition': parts} if parts else {})}
