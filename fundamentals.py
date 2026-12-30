"""Sprawozdania finansowe spółek w jednej postaci — z Yahoo, SEC i Bankiera.

Same obliczenia, bez sieci i bazy (te są w server.py). Zasady wspólne:
  - okresy od najnowszego, kwoty w walucie sprawozdania (`currency`),
  - 12 miesięcy = cztery KOLEJNE kwartały; brak któregoś → brak sumy,
  - dynamika r/r do okresu o rok wcześniejszego dobranego po dacie,
  - dług = kredyty, obligacje i leasing, a nie wszystkie zobowiązania,
  - czego źródło nie podaje, tego nie zgadujemy (None).
"""
import datetime
import re

VERSION = 7          # zapisane sprawozdania ze starszą wersją pobieramy od nowa
KEEP = {'quarterly': 12, 'annual': 6}

_day = datetime.date.fromisoformat


def quarter_label(date):
    """'2026-09-30' → "Q3 '26". Kwartał z miesiąca sprzed połowy okresu: rok
    obrotowy Nvidii kończy się w październiku, a to wciąż sierpień–październik."""
    d = _day(date[:10]) - datetime.timedelta(days=45)
    return f"Q{(d.month - 1) // 3 + 1} '{d.year % 100:02d}"


def _gap(a, b):
    return abs((_day(a[:10]) - _day(b[:10])).days)


def ttm(periods, field, quarterly=True):
    """Suma czterech kolejnych kwartałów (periods od najnowszego) albo wartość
    z ostatniego roku. None, gdy brakuje któregoś kwartału albo wartości."""
    n = 4 if quarterly else 1
    rows = periods[:n]
    values = [p.get(field) for p in rows]
    if len(rows) < n or any(v is None for v in values):
        return None
    if quarterly and any(not 75 <= _gap(a['date'], b['date']) <= 110 for a, b in zip(rows, rows[1:])):
        return None
    return sum(values)


def distinct(periods):
    """Okresy od najnowszego, każdy raz. Spółki z USA kończą kwartał np. 1 sierpnia, a Yahoo podaje 31 lipca —
    dwa zapisy jednego kwartału psuły sumę z 12 miesięcy (Marvell: 8,2 zamiast 10,5 mld)."""
    out = []
    for p in sorted(periods, key=lambda p: p['date'], reverse=True):
        if out and _gap(out[-1]['date'], p['date']) <= 10:
            out[-1] = {**p, **{k: v for k, v in out[-1].items() if v is not None}}
        else:
            out.append(p)
    return out


def finish(periods, period):
    """Uzupełnia wskaźniki pochodne okresów i sortuje je od najnowszego."""
    periods = distinct(periods)[:KEEP[period]]
    share = lambda a, b: a / b if a is not None and b and b > 0 else None
    for p in periods:
        rev = p.get('revenue')
        if p.get('fcf') is None and p.get('operatingCashFlow') is not None and p.get('capex') is not None:
            p['fcf'] = p['operatingCashFlow'] - abs(p['capex'])
        if p.get('netDebt') is None and p.get('totalDebt') is not None and p.get('cashAndEquivalents') is not None:
            p['netDebt'] = p['totalDebt'] - p['cashAndEquivalents']
        p.update(grossMargin=share(p.get('grossProfit'), rev), ebitdaMargin=share(p.get('ebitda'), rev),
                 netMargin=share(p.get('netIncome'), rev))
        year_ago = next((q for q in periods if q is not p and abs((_day(p['date']) - _day(q['date'])).days - 365) <= 20), None)
        prev = (year_ago or {}).get('revenue')
        p['revenueGrowthYoY'] = (rev - prev) / prev if rev is not None and prev and prev > 0 else None
        p['label'] = quarter_label(p['date']) if period == 'quarterly' else f"FY{p['date'][:4]}"
    return periods


# ── Yahoo: fundamentals-timeseries ───────────────────────────────────────────
# pole → nazwy u Yahoo, pierwsza dostępna wygrywa
YAHOO_FIELDS = {
    'revenue': ('TotalRevenue', 'OperatingRevenue'),
    'grossProfit': ('GrossProfit',),
    'operatingCost': ('OperatingExpense',),
    'operatingIncome': ('OperatingIncome',),
    'ebitda': ('EBITDA', 'NormalizedEBITDA'),
    'netIncome': ('NetIncomeCommonStockholders', 'NetIncome'),
    'totalCurrentAssets': ('CurrentAssets',),
    'totalAssets': ('TotalAssets',),
    'totalCurrentLiabilities': ('CurrentLiabilities',),
    'totalLiabilities': ('TotalLiabilitiesNetMinorityInterest',),
    'equity': ('StockholdersEquity',),
    # z lokatami i papierami krótkoterminowymi — tak liczy się dług netto i EV
    'cashAndEquivalents': ('CashCashEquivalentsAndShortTermInvestments', 'CashAndCashEquivalents'),
    'totalDebt': ('TotalDebt',),
    'operatingCashFlow': ('OperatingCashFlow',),
    'capex': ('CapitalExpenditure',),
    'cashFromFinancing': ('FinancingCashFlow',),
    'fcf': ('FreeCashFlow',),
    'shareRepurchases': ('RepurchaseOfCapitalStock',),
}
_TTM_FIELDS = ('revenue', 'netIncome', 'ebitda', 'fcf', 'operatingCashFlow', 'capex')


def yahoo_types(period):
    names = [n for ns in YAHOO_FIELDS.values() for n in ns]
    trailing = [n for f in _TTM_FIELDS for n in YAHOO_FIELDS[f]]
    return [period + n for n in names + ['OrdinarySharesNumber']] + ['trailing' + n for n in trailing]


def _yahoo_series(payload):
    out = {}
    for r in ((payload or {}).get('timeseries') or {}).get('result') or []:
        for kind in ((r.get('meta') or {}).get('type') or []):
            for v in r.get(kind) or []:
                raw = ((v or {}).get('reportedValue') or {}).get('raw')
                if raw is not None and v.get('asOfDate'):
                    out.setdefault(kind, {})[v['asOfDate']] = (float(raw), v.get('currencyCode'))
    return out


def from_yahoo(payload, period):
    """Odpowiedź fundamentals-timeseries → sprawozdania. None bez przychodów i zysku."""
    series = _yahoo_series(payload)
    pick = lambda prefix, field, date: next((series[prefix + n][date] for n in YAHOO_FIELDS[field]
                                             if date in series.get(prefix + n, {})), (None, None))
    dates = sorted({d for f in ('revenue', 'netIncome') for n in YAHOO_FIELDS[f] for d in series.get(period + n, {})}, reverse=True)
    periods, currency = [], None
    for d in dates:
        p = {'date': d}
        for field in YAHOO_FIELDS:
            p[field], ccy = pick(period, field, d)
            currency = currency or ccy
        periods.append(p)
    if not periods:
        return None
    periods = finish(periods, period)
    shares = series.get(period + 'OrdinarySharesNumber') or {}
    out = {'period': period, 'currency': currency or 'USD', 'periods': periods, 'version': VERSION, 'origin': 'yahoo',
           'valuation': {'sharesOutstanding': shares[max(shares)][0] if shares else None}}
    # Gotowa suma 12 miesięcy od Yahoo — ratuje spółki raportujące co pół roku.
    ends = [max(series['trailing' + n]) for n in YAHOO_FIELDS['netIncome'] if series.get('trailing' + n)]
    if ends:
        end = max(ends)
        out['ttm'] = {'date': end, **{f: pick('trailing', f, end)[0] for f in _TTM_FIELDS}}
    return out


def cleaned(fin):
    """Sprawozdanie zapisane, zanim powtórzone okresy łączył zapis (`distinct`)."""
    periods = [p for p in fin.get('periods') or [] if p.get('date')]
    return fin if len(distinct(periods)) == len(periods) else {**fin, 'periods': finish([dict(p) for p in periods], fin.get('period') or 'quarterly')}


def last12(fin):
    """{'revenue', 'netIncome', 'ebitda', 'fcf', …} za ostatnie 12 miesięcy: suma
    czterech kwartałów, a gdy się nie da albo źródło ma już nowszą — gotowa suma."""
    periods = sorted(fin.get('periods') or [], key=lambda p: p.get('date') or '', reverse=True)
    quarterly = fin.get('period') == 'quarterly'
    periods = [p for p in periods if p.get('date')]
    given, last = fin.get('ttm') or {}, periods[0]['date'] if periods else ''
    out = {}
    for f in _TTM_FIELDS:
        v = ttm(periods, f, quarterly) if periods else None
        if v is None and quarterly and periods and periods[0].get('espi') and periods[0].get(f) is None:
            v = ttm(periods[1:], f)          # raport ESPI nie podaje EBITDA ani nakładów — suma do poprzedniego kwartału
        use = given.get(f) is not None and (given['date'] > last or v is None and given['date'] == last)
        out[f] = given[f] if use else v
    return out


def with_newer(fin, other):
    """Dokłada do `fin` kwartały, których w nim nie ma, z drugiego źródła (Yahoo
    dostaje nowe raporty z GPW nawet miesiąc później niż Bankier). Tylko gdy
    wspólny kwartał ma w obu ten sam zysk — inaczej to nie te same dane."""
    if not other or fin.get('currency') != other.get('currency'):
        return fin
    have = {p['date'][:7]: p for p in fin['periods']}
    both = [(have[p['date'][:7]].get('netIncome'), p.get('netIncome')) for p in other['periods'] if p['date'][:7] in have]
    both = [(a, b) for a, b in both if a is not None and b is not None]
    if not both or any(abs(a - b) > 0.05 * max(abs(a), abs(b)) for a, b in both[:2]):
        return fin
    extra = [p for p in other['periods'] if p['date'][:7] not in have]
    return {**fin, 'periods': finish(fin['periods'] + extra, fin['period'])} if extra else fin


# ── Raporty ESPI („Wybrane dane finansowe”, gpw_reports.py) ──────────────────
_REPORT_FLOWS = {      # pole → (wiersz, czego w nim nie może być); pierwszy pasujący wzorzec wygrywa
    'revenue': ((r'^(?:razem )?przych|^(?:operating )?revenue', r'odset|prowizj|opłat'),),
    'operatingIncome': ((r'^\W*(?:zysk|strata).*operacyjn|^operating profit', r'ebitda|amortyzac'),),
    'netIncome': ((r'^\W*(?:zysk|strata)\b.*netto.*(?:akcjonariusz|właściciel)', r'niekontrol|niedając|kontynuowan|zaniechan|całkowit'),
                  (r'^\W*(?:zysk|strata)\W*(?:(?:zysk|strata)\W*)?netto|^net profit', r'kontynuowan|zaniechan|wydziel|ze sprzedaży|niekontrol|niedając|przed odpis')),
    'operatingCashFlow': ((r'(?:przepływy|środki).*działalności operacyjnej|^net cash.*operating', r'przed'),),
    'cashFromFinancing': ((r'(?:przepływy|środki).*działalności finansowej|^net cash.*financing', r'przed'),),
}
_REPORT_LEVELS = {
    'totalAssets': ((r'^(?:razem |suma )?aktyw(?:a|ów)(?:$| razem| ogółem)|^total assets', r'^$'),),
    'totalCurrentAssets': ((r'^aktywa obrotowe$', r'^$'),),
    'totalLiabilities': ((r'^zobowiązania(?: razem| ogółem| i rezerwy na zobowiązania)(?:$| razem)|^total liabilities$', r'^$'),),
    'totalCurrentLiabilities': ((r'^zobowiązania krótkoterminowe|^total current liabilities', r'związane|finansow'),),
    'equity': ((r'^kapitały? .*przypad.*(?:akcjonariusz|właściciel)', r'niekontrol'), (r'^kapitał(?:y)?,? (?:własny|razem|ogółem)|^total equity', r'niekontrol|przypisany udz')),
    'cashAndEquivalents': ((r'^środki pieniężne(?: i ich ekwiwalenty| i ekwiwalenty.*)?(?:\W|$)', r'początek|zmiana|netto|z działalności'),),
}


def _report_values(figures, wanted, which):
    rows = [(f['label'].lower(), f[which]) for f in figures if not f['perShare']]
    return {field: next((v for rx, no in patterns for l, v in rows if re.search(rx, l) and not re.search(no, l)), None)
            for field, patterns in wanted.items()}


def _with_final(fin, report):
    """Rok, który źródło już ma (np. z raportu za czwarty kwartał): zbadany raport roczny zastępuje
    dane wstępne. Tylko pozycje zgodne rok wcześniej — inne źródło liczy po swojemu (Yahoo: zysk
    operacyjny). `final`: {pole: [było, jest]} dla quarter_with_final."""
    end = report['span'][1]
    row = next((p for p in fin['periods'] if p['date'][:7] == end[:7]), None)
    if fin['period'] != 'annual' or report.get('period') != 'annual' or not row or row.get('final'):
        return fin
    old = next((p for p in fin['periods'] if abs(_gap(p['date'], end) - 365) <= 20), {})
    wanted = {**_REPORT_FLOWS, **_REPORT_LEVELS}
    now, before = (_report_values(report['figures'], wanted, w) for w in ('now', 'prev'))
    same = lambda f: old.get(f) is not None and before[f] is not None and abs(old[f] - before[f]) <= 0.005 * abs(old[f])
    final = {f: [row[f], v] for f, v in now.items() if v is not None and row.get(f) is not None and same(f)}
    if not final:
        return fin
    new = {**row, **{f: v for f, (_, v) in final.items()}, 'final': final, 'espi': True}
    for f, parts in (('fcf', ('operatingCashFlow', 'capex')), ('netDebt', ('totalDebt', 'cashAndEquivalents'))):
        if all(new.get(p) is not None for p in parts):
            new[f] = None                                             # policzy finish()
    return {**fin, 'periods': finish([new if p is row else dict(p) for p in fin['periods']], 'annual')}


def quarter_with_final(quarterly, annual):
    """Różnica między zbadanym raportem rocznym a danymi wstępnymi trafia do ostatniego kwartału
    roku — żeby suma czterech kwartałów była równa rokowi. Przy odczycie, zapis zostaje bez zmian."""
    years = (annual or {}).get('periods') or []
    if not years or quarterly.get('period') != 'quarterly' or quarterly.get('currency') != annual.get('currency'):
        return quarterly
    periods = sorted((dict(p) for p in quarterly.get('periods') or []), key=lambda p: p['date'], reverse=True)
    if _fit_restated(periods, max(years, key=lambda p: p['date'])):
        return {**quarterly, 'periods': finish(periods, 'quarterly')}
    year = next((p for p in years if p.get('final')), None)
    if not year:
        return {**quarterly, 'periods': finish(periods, 'quarterly')} if _fit_year(periods, max(years, key=lambda p: p['date'])) else quarterly
    i = next((i for i, p in enumerate(periods) if p['date'][:7] == year['date'][:7]), None)
    if i is None:
        return quarterly
    for f, (was, now) in year['final'].items():
        have = ttm(periods[i:], f) if f in _REPORT_FLOWS else periods[i].get(f)
        if have is not None and abs(have - was) <= 0.005 * abs(was):
            periods[i][f] += now - was
    return {**quarterly, 'periods': finish(periods, 'quarterly')}



def _fit_year(periods, year):
    """Zysk za rok ze sprawozdania rocznego różny od sumy kwartałów: źródła zostawiają w czwartym kwartale
    dane wstępne (Orlen 2025: bez 8 mld zł odpisów). Różnica trafia do niego, o ile przychody się
    zgadzają, czyli to na pewno ta sama spółka i jednostka. → czy coś zmieniono"""
    i = next((i for i, p in enumerate(periods) if p['date'][:7] == year['date'][:7]), None)
    if i is None or i > 3:                                       # starszy rok nie wchodzi do 12 miesięcy
        return False
    sales, profit = ttm(periods[i:], 'revenue'), ttm(periods[i:], 'netIncome')
    if not sales or profit is None or year.get('netIncome') is None or abs((year.get('revenue') or 0) - sales) > 0.03 * abs(sales):
        return False
    gap = year['netIncome'] - profit
    if abs(gap) <= 0.02 * abs(year['netIncome']):
        return False
    periods[i]['netIncome'] += gap
    return True


def _fit_restated(periods, year):
    """Czwarty kwartał roku, który spółka przeliczyła (restated_sales): źródła liczą go jako rok po zmianie
    minus trzy kwartały sprzed zmiany (CD PROJEKT 2025: 75 zamiast 209 mln zł). → czy coś zmieniono"""
    i = next((i for i, p in enumerate(periods) if p['date'][:7] == year['date'][:7]), None)
    rest = periods[i + 1:i + 4] if i is not None else []
    if len(rest) < 3 or not any(p.get('restated') for p in rest) or _gap(year['date'], rest[-1]['date']) > 290:
        return False
    fits = {}
    for f in ('revenue', 'netIncome'):
        if year.get(f) is None or any(p.get(f) is None for p in rest):
            return False
        fits[f] = year[f] - sum(p[f] for p in rest)
    usual = sum(p['revenue'] for p in rest) / 3
    if not 0.2 * usual < fits['revenue'] < 5 * usual:            # rok i kwartały to jednak różne miary
        return False
    periods[i].update(fits)
    return True


def restated_sales(fin, reports):
    """Spółka, która sprzedała albo wydzieliła część firmy, podaje w nowych raportach zeszły rok już bez
    niej, a źródła zostawiają stare kwartały. Przychody z zeszłego roku dopasowane do raportów ESPI
    (od początku roku), o ile bieżący okres i zeszłoroczny zysk są w obu takie same."""
    if fin.get('period') != 'quarterly' or fin.get('currency') != 'PLN' or not fin.get('periods'):
        return fin
    periods = sorted((dict(p) for p in fin['periods']), key=lambda p: p['date'])
    near = lambda a, b, tol: a is not None and b is not None and abs(a - b) <= tol * max(abs(a), abs(b))
    total = lambda rows, f: None if any(p.get(f) is None for p in rows) else sum(p[f] for p in rows)
    year_back = lambda d: (_day(d) - datetime.timedelta(days=365)).isoformat()
    within = lambda start, end: [p for p in periods if start < p['date'] <= end]
    found = []
    for report in (r for r in reports if r.get('figures')):
        now, before = (_report_values(report['figures'], _REPORT_FLOWS, w) for w in ('now', 'prev'))
        this, last = [], []
        if report.get('span'):
            start, end = report['span']
            n = round(((_day(end) - _day(start)).days + 1) / 91.3)
            this, last = within(start, end), within(year_back(start), year_back(end))
        elif report.get('period') == 'half':                     # raport półroczny nie podaje dat — poznajemy go po liczbach
            n = 2
            this = next((pair for pair in zip(periods, periods[1:]) if near(total(pair, 'revenue'), now['revenue'], 0.005)
                         and near(total(pair, 'netIncome'), now['netIncome'], 0.01)), [])
            last = [p for q in this for p in periods if abs(_gap(p['date'], q['date']) - 365) <= 20 and p['date'] < q['date']]
        if this and 1 <= n <= 3 and len(this) == n == len(last) and near(total(this, 'revenue'), now['revenue'], 0.01) \
                and near(total(last, 'netIncome'), before['netIncome'], 0.03) and near(total(last, 'revenue'), before['revenue'], 0.5):
            found.append((this[-1]['date'], last, before))
    sure, changed = set(), False
    for _, last, before in sorted(found, key=lambda x: x[0]):
        if not near(total(last, 'revenue'), before['revenue'], 0.002):
            free = [p for p in last if p['date'] not in sure] or last[-1:]
            old = total(free, 'revenue')
            new = before['revenue'] - (total(last, 'revenue') - old)
            if not old or new / old <= 0:
                continue
            for p in free:
                p.update(revenue=p['revenue'] * new / old, restated=True)
            changed = True
        sure |= {p['date'] for p in last}
    return {**fin, 'periods': finish(periods, 'quarterly')} if changed else fin


def with_report(fin, report):
    """Dokłada do sprawozdań okres, którego źródło jeszcze nie ma, z raportu ESPI spółki
    ({'span': [od, do], 'figures': [...]}). Raport podaje przepływy od początku roku, więc
    kwartał to różnica: raport − wcześniejsze kwartały. Tylko gdy dane z obu źródeł są
    porównywalne; w razie wątpliwości `fin` zostaje bez zmian."""
    if not report.get('span') or not report.get('figures') or fin.get('currency') != 'PLN' or not fin.get('periods'):
        return fin
    start, end = report['span']
    days = (_day(end) - _day(start)).days + 1
    have = sorted(fin['periods'], key=lambda p: p['date'])
    if have[-1]['date'][:7] >= end[:7]:
        return _with_final(fin, report)
    flows, before = (_report_values(report['figures'], _REPORT_FLOWS, w) for w in ('now', 'prev'))
    if flows['revenue'] is None or flows['netIncome'] is None:       # banki: tabela nie ma odpowiednika przychodów
        return fin
    near = lambda a, b, tol=0.03: a is not None and b is not None and abs(a - b) <= tol * max(abs(a), abs(b))
    year_back = lambda d: (_day(d) - datetime.timedelta(days=365)).isoformat()
    if fin['period'] == 'annual':
        old = next((p for p in have if _gap(p['date'], year_back(end)) <= 20), None)
        # Przychody z zeszłego roku spółka mogła przeliczyć (wydzielona część), zysk ma się zgadzać.
        if not 340 <= days <= 380 or not old or not near(old.get('revenue'), before['revenue'], 0.5) or not near(old.get('netIncome'), before['netIncome']):
            return fin
        flows = {f: v if f == 'revenue' or near(old.get(f), before[f]) else None for f, v in flows.items()}
    else:
        n = round(days / 91.3)
        within = lambda a, b: [p for p in have if a < p['date'] <= b]
        earlier, last_year = within(start, end), within(year_back(start), year_back(end))
        chain = [p['date'] for p in earlier] + [end]
        if not 1 <= n <= 4 or len(earlier) != n - 1 or len(last_year) != n or any(not 75 <= _gap(a, b) <= 110 for a, b in zip(chain, chain[1:])):
            return fin
        total = lambda rows, f: None if any(p.get(f) is None for p in rows) else sum(p[f] for p in rows)
        # Rok temu to samo w obu źródłach? Inaczej to inne pojęcie albo dane przeliczone.
        flows = {f: v - done if near(total(last_year, f), before[f]) and (done := total(earlier, f)) is not None else None for f, v in flows.items()}
        if flows['revenue'] is None or flows['netIncome'] is None:
            return fin
    levels, opening = (_report_values(report['figures'], _REPORT_LEVELS, w) for w in ('now', 'prev'))
    closing = next((p for p in have if 0 <= (_day(start) - _day(p['date'])).days <= 20), {})     # bilans na koniec zeszłego roku
    period = {'date': end, **flows, **{f: v if closing.get(f) is None or near(closing[f], opening[f]) else None for f, v in levels.items()}, 'espi': True}
    if period['totalLiabilities'] is None and period['totalAssets'] is not None and period['equity'] is not None:
        period['totalLiabilities'] = period['totalAssets'] - period['equity']
    return {**fin, 'periods': finish(fin['periods'] + [period], fin['period'])}


# ── SEC (XBRL) ───────────────────────────────────────────────────────────────
def sec_flows(facts, annual):
    """Fakty jednego pojęcia z rachunku wyników albo przepływów → {koniec okresu: kwota}.

    W raportach 10-Q przepływy są liczone od początku roku, a czwartego kwartału
    w ogóle nie ma (10-K podaje cały rok). Kwartał bierzemy wprost, gdy jest,
    a inaczej jako różnicę dwóch sum od początku tego samego roku."""
    spans = {}
    for f in facts:
        if not f.get('start') or not f.get('end') or f.get('val') is None or not str(f.get('form', '')).startswith(('10-K', '10-Q', '20-F', '40-F')):
            continue
        key = (f['start'], f['end'])
        if key not in spans or f.get('filed', '') >= spans[key][1]:
            spans[key] = (f['val'], f.get('filed', ''))
    days = lambda s, e: (_day(e) - _day(s)).days
    if annual:
        return {e: v for (s, e), (v, _) in sorted(spans.items()) if 340 <= days(s, e) <= 380}
    out = {e: v for (s, e), (v, _) in spans.items() if 75 <= days(s, e) <= 105}
    by_start = {}
    for (s, e), (v, _) in spans.items():
        if 75 <= days(s, e) <= 380:
            by_start.setdefault(s, []).append((e, v))
    for rows in by_start.values():
        rows.sort()
        for (e0, v0), (e1, v1) in zip(rows, rows[1:]):
            if e1 not in out and 75 <= _gap(e0, e1) <= 105:
                out[e1] = v1 - v0
    return out


def sec_levels(facts):
    """Fakty bilansowe → {dzień: kwota}, z najnowszego raportu."""
    best = {}
    for f in facts:
        if f.get('end') and f.get('val') is not None and (f['end'] not in best or f.get('filed', '') >= best[f['end']][1]):
            best[f['end']] = (f['val'], f.get('filed', ''))
    return {d: v for d, (v, _) in best.items()}


def from_sec(facts, period):
    """facts(pojęcie, jednostka) → lista faktów SEC."""
    annual = period == 'annual'
    memo = {}

    def flow(*concepts):
        """Pierwsze pojęcie, które ma dany dzień."""
        out = {}
        for c in concepts:
            if c not in memo:
                memo[c] = sec_flows(facts(c, 'USD'), annual)
            for d, v in memo[c].items():
                out.setdefault(d, v)
        return out

    def level(*concepts):
        out = {}
        for c in concepts:
            for d, v in sec_levels(facts(c, 'USD')).items():
                out.setdefault(d, v)
        return out

    # Przychody: „z umów z klientami” bywają tylko częścią (SoFi: 163 mln z ponad
    # miliarda), więc przy kilku pojęciach liczy się największe.
    revenue = flow('RevenuesNetOfInterestExpense')
    for c in ('Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax',
              'RevenueFromContractWithCustomerIncludingAssessedTax', 'SalesRevenueNet'):
        for d, v in flow(c).items():
            revenue[d] = max(v, revenue.get(d, v))
    net_income = flow('NetIncomeLossAvailableToCommonStockholdersBasic', 'NetIncomeLoss', 'ProfitLoss')
    dates = sorted(set(revenue) | set(net_income), reverse=True)[:KEEP[period]]
    if not dates:
        return None
    gross, op_income = flow('GrossProfit'), flow('OperatingIncomeLoss')
    da = flow('DepreciationDepletionAndAmortization', 'DepreciationAmortizationAndAccretionNet', 'DepreciationAndAmortization')
    cfo = flow('NetCashProvidedByUsedInOperatingActivities', 'NetCashProvidedByUsedInOperatingActivitiesContinuingOperations')
    capex = flow('PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets')
    financing = flow('NetCashProvidedByUsedInFinancingActivities')
    buyback = flow('PaymentsForRepurchaseOfCommonStock')
    assets, cur_assets = level('Assets'), level('AssetsCurrent')
    liabilities, cur_liabilities = level('Liabilities'), level('LiabilitiesCurrent')
    equity = level('StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest')
    cash = level('CashAndCashEquivalentsAtCarryingValue', 'CashCashEquivalentsAndShortTermInvestments')
    short_inv = level('ShortTermInvestments', 'MarketableSecuritiesCurrent', 'AvailableForSaleSecuritiesDebtSecuritiesCurrent')
    long_debt, total_long = level('LongTermDebtNoncurrent'), level('LongTermDebt')
    short_debt = level('DebtCurrent')
    parts = [level('LongTermDebtCurrent'), level('CommercialPaper', 'ShortTermBorrowings')]

    def debt(d):
        short = short_debt.get(d)
        if d in long_debt:
            rest = [p[d] for p in parts if d in p]
            return long_debt[d] + (short if short is not None else sum(rest))
        if d in total_long:                       # już z częścią przypadającą na ten rok
            return total_long[d] + parts[1].get(d, 0)
        return short

    periods = []
    for d in dates:
        oi, a = op_income.get(d), da.get(d)
        buy = buyback.get(d)
        periods.append({
            'date': d, 'revenue': revenue.get(d), 'grossProfit': gross.get(d), 'operatingIncome': oi,
            'ebitda': oi + a if oi is not None and a is not None else None, 'netIncome': net_income.get(d),
            'totalAssets': assets.get(d), 'totalCurrentAssets': cur_assets.get(d),
            'totalLiabilities': liabilities.get(d), 'totalCurrentLiabilities': cur_liabilities.get(d), 'equity': equity.get(d),
            'cashAndEquivalents': cash[d] + short_inv.get(d, 0) if d in cash else None, 'totalDebt': debt(d),
            'operatingCashFlow': cfo.get(d), 'capex': -abs(capex[d]) if d in capex else None,
            'cashFromFinancing': financing.get(d), 'shareRepurchases': -abs(buy) if buy is not None else None,
        })
    shares = {}
    for c in ('CommonStockSharesOutstanding', 'WeightedAverageNumberOfDilutedSharesOutstanding', 'WeightedAverageNumberOfSharesOutstandingBasic'):
        for d, v in sec_levels(facts(c, 'shares')).items():
            if v > 0:
                shares.setdefault(d, v)
    return {'period': period, 'currency': 'USD', 'periods': finish(periods, period), 'version': VERSION, 'origin': 'sec',
            'valuation': {'sharesOutstanding': shares[max(shares)] if shares else None}}


# ── Bankier.pl (kwartały spółek z GPW) ───────────────────────────────────────
_MONTHS = {m: i for i, m in enumerate(('sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'), 1)}
_text = lambda cell: re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', cell).replace('\xa0', ' ').replace('&nbsp;', ' ')).strip()


def _month_end(year, month):
    return (datetime.date(year + month // 12, month % 12 + 1, 1) - datetime.timedelta(days=1)).isoformat()


def from_bankier(html):
    """Tabela „Wyniki finansowe” → kwartały (kwoty w tys. zł, za sam kwartał).

    Bankier nie podaje długu ani nakładów inwestycyjnych. Wcześniej za dług
    brane były wszystkie zobowiązania (KGHM: 25 mld zł), a za nakłady całe
    przepływy inwestycyjne — stąd zawyżone EV i dług do EBITDA."""
    table = re.search(r'<table[^>]*m-quotes-data-table[^>]*>(.*?)</table>', html, re.DOTALL)
    rows = [re.findall(r'<t[hd][^>]*>(.*?)</t[hd]>', r, re.DOTALL) for r in re.findall(r'<tr[^>]*>(.*?)</tr>', table.group(1), re.DOTALL)] if table else []
    if len(rows) < 2:
        return None
    dates = []
    for h in rows[0][1:]:
        m = re.match(r'(\w{3})\w*\s+(\d{4})', _text(h))
        dates.append(_month_end(int(m.group(2)), _MONTHS[m.group(1).lower()]) if m and m.group(1).lower() in _MONTHS else None)

    def number(cell):
        raw = re.split(r'r/r|k/k|~|zł|%', _text(cell))[0].replace(' ', '').replace(',', '.').replace('−', '-')
        try:
            return float(raw)
        except ValueError:
            return None
    data = {}
    for cells in rows[1:]:
        if cells:
            data.setdefault(_text(cells[0]).lower(), [number(c) for c in cells[1:]])
    row = lambda *starts: next((v for s in starts for k, v in data.items() if k.startswith(s)), [])
    fields = {   # banki nie mają „przychodów ze sprzedaży” — ich odpowiednikiem jest wynik na działalności bankowej
        'revenue': row('przychody netto ze sprzeda', 'wynik na działalności bankowej', 'składka zarobiona', 'przychody'),
        'operatingIncome': row('zysk (strata) z dział. operacyjnej', 'zysk (strata) z działalności operacyjnej', 'wynik na działalności operacyjnej'),
        'ebitda': row('ebitda'), 'netIncome': row('zysk (strata) netto'), 'totalAssets': row('aktywa'), 'equity': row('kapitał własny'),
        'cashAndEquivalents': row('środki pieniężne'), 'operatingCashFlow': row('przepływy z działalności operacyjn'),
        'cashFromFinancing': row('przepływy z działalności finansow'),
    }
    periods = []
    for i, d in enumerate(dates):
        at = lambda vals: vals[i] * 1000 if d and i < len(vals) and vals[i] is not None else None
        p = {'date': d, **{f: at(v) for f, v in fields.items()}}
        if d and (p['revenue'] or p['netIncome']):
            p['totalLiabilities'] = p['totalAssets'] - p['equity'] if p['totalAssets'] is not None and p['equity'] is not None else None
            periods.append(p)
    if not periods:
        return None
    shares = [v for v in row('liczba akcji') if v]      # w sztukach, także gdy opis mówi „tys. szt.” (PZU)
    return {'period': 'quarterly', 'currency': 'PLN', 'periods': finish(periods, 'quarterly'), 'version': VERSION, 'origin': 'bankier',
            'valuation': {'sharesOutstanding': shares[-1] if shares else None}}


def quarters_to_years(fin):
    """Lata kalendarzowe z pełnych czwórek kwartałów (dla spółek, których źródło
    roczne nie zna, np. banków)."""
    by_year = {}
    for p in fin.get('periods') or []:
        by_year.setdefault(p['date'][:4], []).append(p)
    flows = ('revenue', 'operatingIncome', 'ebitda', 'netIncome', 'operatingCashFlow', 'capex', 'cashFromFinancing')
    levels = ('totalAssets', 'totalLiabilities', 'equity', 'cashAndEquivalents', 'totalDebt')
    periods = []
    for year, rows in by_year.items():
        rows = sorted(rows, key=lambda p: p['date'], reverse=True)
        if len(rows) == 4 and rows[0]['date'][5:7] == '12':
            periods.append({'date': rows[0]['date'], **{f: ttm(rows, f) for f in flows}, **{f: rows[0].get(f) for f in levels}})
    return {**fin, 'period': 'annual', 'periods': finish(periods, 'annual')} if periods else None


# ── Wspólny zestaw do wskaźników, DCF i opisów AI ────────────────────────────
# Ile akcji z raportu przypada na jeden papier notowany w USA (kwity ADR) albo
# na akcję tej klasy. Sprawdzone 22.12.2026 z kapitalizacją u Yahoo.
SHARES_PER_LISTED = {
    'TSM': 5, 'BABA': 8, 'TM': 10, 'PDD': 4, 'JD': 2, 'SHEL': 2, 'BP': 6, 'HSBC': 5, 'BHP': 2, 'GSK': 2, 'DEO': 4, 'PBR': 2,
    'HDB': 3, 'NTES': 5, 'LI': 2, 'XPEV': 2, 'BIDU': 8, 'HMC': 3, 'E': 2, 'SNY': 0.5, 'BRK-B': 1 / 1500,
    **dict.fromkeys(('ASML', 'SAP', 'NVO', 'NVS', 'SPOT', 'SONY', 'UL', 'AZN', 'RIO', 'TTE', 'INFY', 'VALE', 'BTI', 'NIO', 'ITUB',
                     'SAN', 'BBVA', 'ING', 'MUFG', 'ARM', 'STLA', 'RACE'), 1),
}


def listed_shares(symbol, fin, us):
    """Liczba papierów w obrocie z liczby akcji w raporcie. None, gdy spółka z USA
    raportuje w obcej walucie, a nie wiemy, ile akcji przypada na kwit."""
    shares, ratio = (fin.get('valuation') or {}).get('sharesOutstanding'), SHARES_PER_LISTED.get(symbol)
    if not shares or (us and ratio is None and fin.get('currency') != 'USD'):
        return None
    return shares / (ratio or 1)


def shares_for_price(fin):
    """Liczba akcji zgodna z notowanym kursem: kapitalizacja / kurs. Sama liczba
    ze sprawozdania myli się przy ADR-ach (TSMC: 1 ADR = 5 akcji) i spółkach
    z kilkoma klasami akcji."""
    val = fin.get('valuation') or {}
    if val.get('marketCap') and val.get('price'):
        return val['marketCap'] / val['price']
    return val.get('sharesOutstanding')



def with_listed(valuation, listed):
    """Liczba akcji sprawdzona z GPW. Mniejsza bywa prawdziwa (akcje własne spółki), ale większa niż
    wyemitowana albo o ponad połowę mniejsza to stara liczba: sprzed umorzenia, emisji lub podziału."""
    ours = shares_for_price({'valuation': valuation})
    if not listed or (ours and listed * 0.5 <= ours <= listed * 1.005):
        return valuation
    price = valuation.get('price')
    return {**valuation, 'sharesOutstanding': listed, 'marketCap': listed * price if price else None}


def _is_financial(periods, liab_ratio, revenue):
    """Bank, broker, ubezpieczyciel. Same wysokie zobowiązania to za mało — Apple,
    H&M czy InPost też je mają. Bank nie dzieli bilansu na obrotowy i trwały ani
    nie ma EBITDA; u brokera prawie cały majątek to pieniądze klientów."""
    if liab_ratio < 0.75:
        return False
    p = next((p for p in periods if p.get('totalCurrentAssets') is not None), None)
    if p is None:
        return all(q.get('ebitda') is None for q in periods[:4])
    return p['totalCurrentAssets'] > 0.8 * (p.get('totalAssets') or 0) and (p.get('totalAssets') or 0) > 2 * (revenue or 0)


def snapshot(stored):
    """stored: sprawozdania w kolejności ważności (kwartalne, roczne).
    Braki z kwartałów uzupełnia rok, o ile jest w tej samej walucie i nie za stary.
    Kwoty w walucie sprawozdania. {} bez danych."""
    out, stored = {}, [cleaned(f) for f in stored]
    for fin in stored:
        periods = sorted((p for p in fin.get('periods') or [] if p.get('date')), key=lambda p: p['date'], reverse=True)
        if not periods:
            continue
        last, year = periods[0], last12(fin)
        if out and (fin.get('currency') != out['currency'] or _gap(out['asOf'], last['date']) > 460):
            continue
        out.setdefault('currency', fin.get('currency'))
        out.setdefault('asOf', max(last['date'], (fin.get('ttm') or {}).get('date', '')))
        fill = {'ttmRevenue': year['revenue'], 'ttmNetIncome': year['netIncome'], 'ttmEbitda': year['ebitda'], 'ttmFcf': year['fcf'],
                'equity': last.get('equity'), 'totalAssets': last.get('totalAssets'), 'sharesOutstanding': shares_for_price(fin)}
        if last.get('totalAssets') and last.get('totalLiabilities') is not None:
            fill['liabRatio'] = last['totalLiabilities'] / last['totalAssets']
        for k, v in fill.items():
            if out.get(k) is None:
                out[k] = v
        # dług i gotówka zawsze z tego samego bilansu, najwyżej dwa kwartały wstecz
        sheet = next((p for p in periods if p.get('totalDebt') is not None and p.get('cashAndEquivalents') is not None
                      and _gap(p['date'], last['date']) <= 190), None)
        if out.get('totalDebt') is None and sheet:
            out['totalDebt'], out['cashAndEquivalents'] = sheet['totalDebt'], sheet['cashAndEquivalents']
        if 'financial' not in out and last.get('totalAssets') and 'liabRatio' in fill:
            out['financial'] = _is_financial(periods, fill['liabRatio'], out.get('ttmRevenue'))
    if out.get('financial'):
        # Bank, broker, ubezpieczyciel: wpływy klientów są w przepływach, a dług
        # to surowiec — FCF, EV i dług do EBITDA nic tu nie znaczą.
        out['ttmFcf'] = out['totalDebt'] = out['cashAndEquivalents'] = None
    if out:
        out['revenueGrowthYoY'], out['growthOfQuarter'] = _growth([f for f in stored if f.get('currency') == out['currency']])
        out.update(_normal_year(stored, out))
    return out


def _growth(stored):
    """(zmiana przychodów z 12 miesięcy rok do roku, False). Gdy nie znamy sumy sprzed roku: (zmiana z ostatniego
    kwartału, True) albo (None, False). Wcześniej jedno udawało drugie: Apple +11,7% zamiast +15,1%."""
    for fin in stored:
        periods = sorted((p for p in fin.get('periods') or [] if p.get('date')), key=lambda p: p['date'], reverse=True)
        now = last12(fin)['revenue'] if periods else None
        if now is None:
            continue
        quarterly, last = fin.get('period') == 'quarterly', periods[0]
        own = ttm(periods, 'revenue', quarterly) == now
        end = last['date'] if own else (fin.get('ttm') or {}).get('date') or last['date']
        year_ago = lambda p: abs((_day(end) - _day(p['date'])).days - 365) <= 20
        older = [ttm(periods[i:], 'revenue') for i, p in enumerate(periods) if quarterly and year_ago(p)]
        older += [p.get('revenue') for f in stored if f.get('period') == 'annual' for p in f['periods'] if p.get('date') and year_ago(p)]
        before = next((v for v in older if v and v > 0), None)
        if before:
            return (now - before) / before, False
        quarter = last.get('revenueGrowthYoY') if quarterly and own else None
        return quarter, quarter is not None
    return None, False


def _own_part(year, field, quarters, end):
    """(wartość roku bez kwartałów, które są już w 12 miesiącach do `end`, jaka to część roku).
    None, gdy któregoś z tych kwartałów nie znamy."""
    n = max(4 - round(_gap(end, year['date']) / 91.3), 0)
    if n == 4:                                   # cały rok jest już w 12 miesiącach
        return 0, 0
    shared = [next((q.get(field) for q in quarters if abs((_day(year['date']) - _day(q['date'])).days - 91.3 * i) <= 20), None) for i in range(n)]
    if None in shared:
        return None
    return year[field] - sum(shared), (4 - n) / 4


def _normal_year(stored, out):
    """Przeciętny rok do wyceny DCF: zysk i wolna gotówka z ostatnich 12 miesięcy i trzech pełnych lat oraz tempo
    przychodów z kilku lat. Pojedynczy rekordowy rok zawyżał wyceny (Azoty 60× kurs). Kwartały wspólne dla
    12 miesięcy i ostatniego roku odejmujemy od roku; gdy któregoś brakuje — średnia z samych pełnych lat."""
    def periods(kind):
        return next((sorted(f['periods'], key=lambda p: p['date'], reverse=True) for f in stored
                     if f.get('period') == kind and f.get('periods') and f.get('currency') == out['currency']), [])
    quarters = periods('quarterly')
    years = [y for y in periods('annual') if y['date'] != out['asOf'] and _gap(out['asOf'], y['date']) < 5 * 366]
    other = [y for y in years if _gap(out['asOf'], y['date']) > 45][:3]         # bez roku, który pokrywa się z 12 miesiącami
    now = {f: v for f, v in (('netIncome', out.get('ttmNetIncome')), ('fcf', out.get('ttmFcf'))) if v is not None}
    # Raport ESPI nie podaje nakładów — wolna gotówka kończy się wtedy kwartał wcześniej (last12).
    end = {f: quarters[1]['date'] if len(quarters) > 4 and quarters[0].get(f) is None and ttm(quarters[1:], f) == now[f] else out['asOf'] for f in now}
    full = {f: [(y[f], 1) for y in other if y.get(f) is not None] for f in now}
    parts = {f: [_own_part(y, f, quarters, end[f]) for y in other if y.get(f) is not None] for f in now}
    whole = any(None in p for p in parts.values())         # brak wspólnego kwartału: zysk i gotówka z pełnych lat
    def mean(field):
        if field not in now:
            return None
        rows = whole and full[field] or [(now[field], 1)] + [p for p in parts[field] if p]     # bez pełnych lat zostaje 12 miesięcy
        return sum(v for v, _ in rows) / sum(w for _, w in rows)
    recent = [y for y in periods('annual') if _gap(out['asOf'], y['date']) < 5 * 366][:4]       # także rok kończący się razem z 12 miesiącami
    revenue = [y['revenue'] for y in recent if (y.get('revenue') or 0) > 0]
    cagr = (revenue[0] / revenue[-1]) ** (1 / (len(revenue) - 1)) - 1 if len(revenue) >= 3 else None
    last = out.get('revenueGrowthYoY')
    growth = [g for g in (last if last is not None else years[0].get('revenueGrowthYoY') if years else None, cagr) if g is not None]
    return {'avgNetIncome': mean('netIncome'), 'avgFcf': mean('fcf'), 'avgFullYears': whole and all(full.values()), 'steadyGrowth': min(growth) if growth else None}


_MONEY = ('ttmRevenue', 'ttmNetIncome', 'ttmEbitda', 'ttmFcf', 'equity', 'totalAssets', 'totalDebt', 'cashAndEquivalents', 'avgNetIncome', 'avgFcf')


def convert(snap, currency, rates):
    """Kwoty przeliczone na walutę kursu akcji (C/Z spółki z raportem w euro
    i kursem w złotych). Bez kursu waluty kwoty znikają — lepszy brak niż błąd."""
    if not snap or not currency or snap.get('currency') == currency:
        return snap
    own, quote = rates.get(snap['currency']), rates.get(currency)
    fx = own / quote if own and quote else None
    return {**snap, 'statementCurrency': snap['currency'], 'currency': currency,
            **{k: snap[k] * fx if fx and snap.get(k) is not None else None for k in _MONEY}}
