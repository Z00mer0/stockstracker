"""Raporty spółek (ESPI/EBI) z gpw.pl: lista, dane finansowe z raportu, kategoria.

Samo czytanie stron, bez sieci i bazy (te są w server.py). Pełnej treści nie
przechowujemy ani nie pokazujemy: tytuł, liczby, własne streszczenie i odnośnik.
"""
import html as _html
import math
import re

_text = lambda s: re.sub(r'\s+', ' ', _html.unescape(re.sub(r'<[^>]+>', ' ', s)).replace('\xa0', ' ')).strip()
# GPW zamienia nawiasy na podkreślenia: „Zysk _ strata_ netto”, a w wyliczeniach „a_ kwotę”.
_brackets = lambda s: re.sub(r'_\s*([^_]*?)\s*_', r'(\1)', re.sub(r'(?<!\S)([a-z]|\d{1,2})_(?=\s)', r'\1)', s))


def isins(html):
    """Tabela notowań → {ticker: ISIN}."""
    return {t: i for i, t in re.findall(r'<td[^>]*>\s*([A-Z]{2}[A-Z0-9]{10})\s*</td>\s*<td[^>]*>\s*([A-Z0-9]{1,6})\s*</td>', html)}


def listing(html):
    """Lista raportów → [{'id', 'at', 'system', 'number', 'company', 'isin', 'title'}]; at: czas polski."""
    out = []
    for item in re.split(r'<li\b', html)[1:]:
        head = re.search(r'class="date">\s*(\d\d)-(\d\d)-(\d{4}) (\d\d:\d\d:\d\d)\s*\|(.*?)</span>', item, re.S)
        rid = re.search(r'komunikat\?geru_id=(\d+)', item)
        who = re.search(r'<a href="komunikat[^>]*>\s*(.*?)\s*\(([A-Z0-9]{12})\)\s*</a>', item, re.S)
        if not (head and rid and who):
            continue
        parts = [p.strip() for p in head.group(5).split('|')]
        title = re.search(r'<p>(.*?)</p>', item, re.S)
        title = _text(title.group(1)) if title else ''
        company = re.sub(r'\s+SPÓŁKA AKCYJNA\b.*', '', _text(who.group(1)))
        # W części raportów EBI giełda wkleja tytuł przed nazwę spółki.
        if title and company.startswith(f'{title} '):
            company = company[len(title) + 1:]
        out.append({'id': int(rid.group(1)), 'at': f'{head.group(3)}-{head.group(2)}-{head.group(1)} {head.group(4)}',
                    'system': 'EBI' if 'EBI' in parts else 'ESPI', 'number': '' if parts[-1] in ('ESPI', 'EBI') else parts[-1].lstrip('/'),
                    'company': company, 'isin': who.group(2), 'title': title})
    return out


def periodic_days(rows):
    """Dni raportów okresowych z listy: mają w numerze sam rok („2026”), bieżące numer z rokiem („5/2026”)."""
    return sorted({r['at'][:10] for r in rows if re.fullmatch(r'20\d\d', r['number'])})


_CATEGORIES = (
    ('meeting',   r'walne|zgromadzen|\b[zn]wza\b'),
    ('dividend',  r'dywidend|podział\w* zysku'),
    ('holders',   r'art\. ?19|obowiązki zarządcze|transakcj\w* (?:osob|osób|na akcjach)|znaczn\w* pakiet|stan\w* posiadania|(?:zmian|zmniejszen|zwiększen|przekroczen)\w* .*(?:udział|głos)'),
    ('capital',   r'skup|akcji własnych|akcje własne|emisj|subskrypc|prospekt|obligacj|podział\w* akcji|scaleni\w* akcji|kapitał\w* zakładow|dopuszczeni|wprowadzeni\w* .*akcji'),
    ('contracts', r'umow|umów|kontrakt|zamówie|przetarg|ofert|kredyt|pożycz|porozumie|gwaranc|list\w* intencyjn'),
    ('results',   r'wynik|szacunk|szacunkow|raport\w* okresow|przychod|sprzedaż|prognoz|budżet'),
    ('board',     r'powołan|odwołan|rezygnac|prezes|prokur|członk\w* (?:zarządu|rady)|skład\w* (?:zarządu|rady)'),
)


def category(title, period=None):
    if period:
        return 'results'
    t = title.lower()
    return next((name for name, rx in _CATEGORIES if re.search(rx, t)), 'other')


def _number(s):
    s = s.replace(' ', '').replace('−', '-')
    if re.fullmatch(r'\(.+\)', s):
        s = '-' + s[1:-1]
    return float(s.replace(',', '.')) if re.fullmatch(r'-?\d+(?:[.,]\d+)?', s) else None


_PER_SHARE = re.compile(r'\bna (?:(?:jedną|1|każdą) )?akcję|jednej akcji|per share', re.I)


# „Zysk netto”, „Zysk (strata) netto”, „(Strata)/Zysk netto”, „Wynik finansowy po opodatkowaniu”
_NET = r'^\W*(?:zysk|strata)\W*(?:(?:zysk|strata)\W*)?netto|^wynik (?:finansowy )?(?:netto(?! [nz])|po opodatkowaniu)|^net profit'
_NOT_NET = r'kontynuowanej$|kontynuowanej [^i]|(?<! i )zaniechan|wydziel|ze sprzedaży|niekontrol|niedając|przed odpis'
# „Zysk netto przypadający akcjonariuszom jednostki dominującej”, samo „przypadający na właścicieli…” pod zyskiem
_OWNERS = r'(?:przypad|przypis).*(?:akcjonariusz|właściciel)|attributable to (?:the )?(?:share|equity |owners)'
_PROFIT = r'\W*(?:zysk|strata|wynik)|(?:net )?(?:profit|loss|result)'
_NOT_OWNERS = r'niekontrol|niedając|mniejszo|non-?controlling|całkowit|comprehensive|kapitał|equity attrib|kontynuowan|zaniechan|continu|brutto|operacyjn'
_COUNT = re.compile(r'(?:liczba|ilość)\b[^()]*\bakcji', re.I)


def sector(html):
    """Wskaźniki spółki na GPW → branża, np. „Gry”."""
    m = re.search(r'Sektor (.{2,60}?) Liczba wyemitowanych', _text(html))
    return m.group(1) if m else None


def book_value(html):
    """Wskaźniki spółki na GPW → wartość księgowa w złotych (strona podaje miliony)."""
    m = re.search(r'Wartość księgowa \(mln zł\) (-?[\d ]+,\d+)', _text(html))
    return _number(m.group(1)) * 1e6 if m else None



def listed(html):
    """Wskaźniki spółki na GPW → liczba wyemitowanych akcji."""
    m = re.search(r'Liczba wyemitowanych akcji (\d[\d ]*)(?: |$)', _text(html))
    return _number(m.group(1)) if m else None



def profit(html):
    """Wskaźniki spółki na GPW → zysk netto za 12 miesięcy w złotych, z kapitalizacji i C/Z."""
    m = re.search(r'Wartość rynkowa \(mln zł\) ([\d ]+,\d+).*?C/Z (-?[\d ]+,\d+)', _text(html))
    return _number(m.group(1)) / _number(m.group(2)) * 1e6 if m and _number(m.group(2)) else None


def _factor(rows, header, book):
    """Mnożnik kwot. Spółki mylą nagłówek (pod „w tys.” KGHM i LPP podają miliony, a 11 bit
    złote), więc kapitał z raportu porównujemy z wartością księgową z GPW."""
    find = lambda rx: next((v[0] for l, v in rows if v[0] and re.search(rx, l, re.I)), None)
    ours = find(r'^(?:razem )?kapitał(?:y)?,? (?:własn|razem|ogółem|przypad)|^total equity') or find(r'^(?:razem |suma )?aktyw(?:a|ów)(?:$| razem| ogółem)|^total assets')
    if not (book and ours):
        return header
    return min((1, 1e3, 1e6), key=lambda f: abs(math.log10(abs(ours * f / book))))


def _figures(sheet, consolidated, book):
    """„Wybrane dane finansowe” → [{'label', 'now', 'prev', 'perShare'}] w złotych.
    Szablon KNF: okres bieżący i poprzedni w PLN, potem te same w EUR. Gdy kolumny
    nie układają się w kurs euro, nie wiadomo, co jest czym — wtedy nic."""
    unit, swapped, group, rows = None, False, False, []
    # Zapis angielski, np. „5,594,093”: przecinek oddziela tysiące w całej tabeli (Allegro).
    english = re.search(r'>\s*-?\d{1,3}(?:,\d{3}){2,}(?:\.\d+)?\s*<', sheet)
    for r in re.findall(r'<tr[^>]*>(.*?)</tr>', sheet, re.S | re.I):
        cells = [c for c in (_text(c) for c in re.findall(r'<td[^>]*>(.*?)</td>', r, re.S | re.I)) if c]
        nums = [_number(c.replace(',', '') if english else c) for c in cells[1:5]]
        years = [m.group(0) for m in (re.search(r'\b20\d\d\b', c) for c in cells) if m]
        if not rows and len(years) >= 2 and years[0] < years[1]:
            swapped = True
        if len(nums) < 4 or None in nums or _number(cells[0]) is not None:
            # Liczy się ostatni dopisek przed liczbami: Polsat pod „w tys.” ma wiersz „dane w mln zł”.
            if not rows:
                unit = re.search(r'\bw (tys|mln)\.?\s*(?:zł|PLN)', ' '.join(cells)) or unit
            # Po danych grupy bywają te same pozycje samej spółki matki — ich nie chcemy.
            if consolidated and len(cells) == 1:
                if group and rows and re.search('jednostkow', cells[0], re.I):
                    break
                group = group or bool(re.search('skonsolidowan', cells[0], re.I))
            continue
        label = re.sub(r'^[IVXL]+\s*\.\s*|\s*\([^()]*EUR[^()]*\)|,? w tym:?$', '', _brackets(cells[0]), flags=re.I)
        if rows and label == rows[0][0]:
            break
        if '%' not in label:
            rows.append((label, nums))
    money = [n for l, n in rows if n[2] and not _PER_SHARE.search(l) and not _COUNT.search(l)]
    rates = sorted(n[0] / n[2] for n in money)
    rate = rates[len(rates) // 2] if rates else 0
    if 3 < rate * 1000 < 6:
        factor = 1e6     # miliony złotych obok tysięcy euro
    elif 3 < rate < 6:
        factor = _factor(rows, {'tys': 1e3, 'mln': 1e6}[unit.group(1)] if unit else 1, book() if book else None)
    else:
        return []
    out = []
    for label, n in rows:
        if _COUNT.search(label) or not (n[0] or n[1]):
            continue
        per_share = bool(_PER_SHARE.search(label))
        now, prev = (round(v * (1 if per_share else factor), 2) for v in ((n[1], n[0]) if swapped else n[:2]))
        out.append({'label': label, 'now': now, 'prev': prev, 'perShare': per_share})
    return out


_PERIOD = {'R': 'annual', 'P': 'half', 'Q': 'quarter'}


def detail(html, book=None):
    """Strona raportu → {'period', 'consolidated', 'span', 'title', 'text', 'figures', 'files'}.
    period: annual / half / quarter dla raportów okresowych; text: treść dla AI.
    book: funkcja podająca wartość księgową spółki — kontrola jednostek w tabeli."""
    start = html.find('class="report-data"')
    if start < 0:
        raise ValueError('nieznany układ strony raportu')
    body = re.split(r'Copyright PAP|Identyfikator raportu', html[start:])[0]
    code = re.search(r'class="bold">\s*([A-Za-z]+)[^<:]*:', body)
    code = code.group(1) if code else ''
    # Z „S” skonsolidowane (SRR, PSr, QSr), bez — samej spółki (RR, P, Q). „RB”, „ZFP” to raporty bieżące.
    m = re.fullmatch(r'S?(R)R|(P|Q)S?r?', code)
    period = _PERIOD[m.group(1) or m.group(2)] if m else None
    consolidated = 'S' in code if m else None
    sheets = re.split(r'<h4[^>]*>', body, flags=re.I)
    data = next((s for s in sheets if re.match(r'\s*Nazwa arkusza:.{0,200}?WYBRANE DANE', s, re.S)), '')
    flat = _brackets(_text(body))
    topic = re.search(r'Temat(?: raportu)?:? (.{3,300}?) Podstawa prawna', flat)
    text = re.search(r'Treść raportu:? (.*?)(?: Załączniki Plik| MESSAGE \(| Nazwa arkusza:|$)', flat[flat.find('Podstawa prawna'):] if 'Podstawa prawna' in flat else flat)
    files = []
    for f in re.findall(r'<a[^>]*href="attachment/[^",]+,[^"]*"[^>]*>(.*?)</a>', body, re.S):
        name = _text(f)
        if name and not name.endswith('.xades') and name not in files:
            files.append(name)
    # Najpierw nagłówek danych: strona tytułowa podaje czasem sam kwartał, a dane są od początku roku.
    span = next((m for m in (re.search(r'okres od (\d{4}-\d\d-\d\d) do (\d{4}-\d\d-\d\d)', x) for x in (_text(data), flat)) if m), None)
    return {'period': period, 'consolidated': consolidated, 'span': list(span.groups()) if period and span else None, 'title': topic.group(1).strip() if topic else '', 'text': text.group(1).strip() if text else '',
            'figures': _figures(data, consolidated, book) if data else [], 'files': files}


def key_figures(figures):
    """Najważniejsze wiersze: przychody, zysk operacyjny, zysk netto; gdy wynik netto
    obejmuje działalność wydzieloną lub sprzedaną — także ten z działalności kontynuowanej."""
    low = [(f['label'].lower(), f) for f in figures if not f['perShare']]
    first = lambda rx, no='$^': next((f for l, f in low if re.search(rx, l) and not re.search(no, l)), None)
    revenue = first(r'^(?:razem )?przych|^(?:operating )?revenue', r'odset|prowizj|opłat')
    net = first(_NET, _NOT_NET)
    # Zysk grupy zawiera część innych udziałowców spółek zależnych (PZU: Pekao, Alior). Wyniki spółki
    # i wskaźniki liczą tylko część akcjonariuszy, więc gdy raport ją podaje i jest inna, bierzemy ją.
    group, near = net, lambda a, b: abs(a - b) <= .01 * abs(a)
    if net:
        at = next(i for i, (_, f) in enumerate(low) if f is net)
        own = next((f for i, (l, f) in enumerate(low) if re.search(_OWNERS, l) and not re.search(_NOT_OWNERS, l)
                    and (re.match(_PROFIT, l) or at < i <= at + 2)), None)
        if own and not (near(net['now'], own['now']) and near(net['prev'], own['prev'])):
            net = {**own, 'owners': True}
    cont = first(r'^\W*(?:zysk|strata).*netto.*z działalności kontynuowanej', r'kontynuowanej i')
    picked = [('revenue', revenue), ('interest', None if revenue else first(r'^wynik (?:z tytułu odsetek|odsetkowy)|^przychody z tytułu odsetek')),
              ('operating', first(r'^\W*(?:zysk|strata).*operacyjn|^operating profit', r'ebitda|amortyzac')), ('net', net),
              ('netContinuing', cont if cont and group and cont['now'] != group['now'] else None)]
    return [{'key': k, 'now': f['now'], 'prev': f['prev'], **({'owners': True} if f.get('owners') else {})} for k, f in picked if f]


def _pl(v, d):
    return f'{v:,.{d}f}'.replace(',', ' ').replace('.', ',')


def money(v):
    a = abs(v)
    return f'{_pl(v / 1e9, 2)} mld zł' if a >= 1e9 else f'{_pl(v / 1e6, 1)} mln zł' if a >= 1e6 else f'{_pl(v / 1e3, 0)} tys. zł' if a >= 1e3 else f'{_pl(v, 2)} zł'


def period_summary(figures):
    """Podsumowanie raportu okresowego z samych liczb → (tekst, wydźwięk) albo None. Bez AI: model
    mylił pozycje i dopisywał oceny. Wydźwięk: czy wynik operacyjny i netto (z działalności
    kontynuowanej, bez jednorazowych zdarzeń) razem wzrosły albo razem spadły."""
    key = {k['key']: k for k in key_figures(figures)}
    if 'net' not in key:
        return None
    change = lambda f: f"{'+' if f['now'] >= f['prev'] else '−'}{_pl(abs(f['now'] / f['prev'] - 1) * 100, 1)}%"

    def result(k, adjective):
        f = key[k]
        name = lambda v: ('zysk ' if v >= 0 else 'strata ') + adjective[v < 0]
        if f['now'] >= 0 and f['prev'] > 0:
            return f"{name(f['now'])} {money(f['now'])} ({change(f)})"
        return f"{name(f['now'])} {money(abs(f['now']))} (rok wcześniej {'zysk' if f['prev'] >= 0 else 'strata'} {money(abs(f['prev']))})"

    first = [f"{name} {money(key[k]['now'])}" + (f' ({change(key[k])})' if key[k]['prev'] > 0 else '')
             for k, name in (('revenue', 'przychody'), ('interest', 'odsetki')) if k in key]
    if 'operating' in key:
        first.append(result('operating', ('operacyjny', 'operacyjna')))
    text = '. '.join(x[0].upper() + x[1:] for x in (', '.join(first), result('net', ('netto dla akcjonariuszy',) * 2 if key['net'].get('owners') else ('netto', 'netto'))) if x)
    if 'netContinuing' in key:
        text += f". Bez działalności wydzielonej, sprzedanej lub zaniechanej: {result('netContinuing', ('netto', 'netto'))}"
    moves = [key[k]['now'] - key[k]['prev'] for k in ('operating', 'netContinuing' if 'netContinuing' in key else 'net') if k in key]
    return text + '.', 'positive' if min(moves) > 0 else 'negative' if max(moves) < 0 else 'neutral'


def short_amounts(text):
    """„304.489.905,30 zł” → „304,5 mln zł”. Kwoty od miliona, z walutą."""
    def short(m):
        v = float(re.sub(r'\D', '', m[1]))
        return f'{_pl(v / 1e9, 2)} mld' if v >= 1e9 else f'{_pl(v / 1e6, 1)} mln'
    return re.sub(r'(?<![\d.,])(\d{1,3}(?:[. \xa0\u202f]\d{3}){2,})(?:,\d+)?(?=\s*(?:zł|PLN|USD|EUR|CZK|GBP|CHF|euro)\b)', short, text)


def ai_source(company, title, d):
    """Tekst raportu dla AI. Kwoty i zmiany policzone tutaj, model ma je tylko przepisać."""
    lines = [f'Spółka: {company}', f'Tytuł: {title}']
    if d['period']:
        lines.append('Dane skonsolidowane (cała grupa)' if d['consolidated'] else 'Dane jednostkowe (sama spółka, bez grupy)')
    if d['span']:
        lines.append(f'Okres: od {d["span"][0]} do {d["span"][1]}, porównanie z rokiem wcześniej (bilans: z końcem poprzedniego roku)')
    for f in d['figures'][:30]:
        fmt = (lambda v: f'{_pl(v, 2)} zł') if f['perShare'] else money
        ch = f', zmiana {_pl((f["now"] / f["prev"] - 1) * 100, 1)}%' if f['prev'] > 0 and f['now'] > 0 else ''
        lines.append(f'{f["label"]}: {fmt(f["now"])} (poprzednio {fmt(f["prev"])}{ch})')
    if d['text']:
        lines.append('Treść: ' + d['text'][:3500])
    return '\n'.join(lines)


_UNITS = {'tys': 1e3, 'mln': 1e6, 'mld': 1e9, 'bln': 1e12}


def _values(text):
    """Liczby z tekstu → [(liczba, miejsca po przecinku, mnożnik)]: „450.000.000”, „14 141 840,00”, „898,7 mln”."""
    text = re.sub(r'\b(\d{1,2})\.(\d{2})\.(\d{4})\b', r'\1 / \2 / \3', text)     # daty
    return [(float(re.sub(r'\D', '', m[1]) + '.' + (m[2] or m[3] or '0')), len(m[2] or m[3] or ''), _UNITS.get(m[4], 1))
            for m in re.finditer(r'(\d{1,3}(?:[ \xa0\u202f.]\d{3})+(?!\d)|\d+)(?:,(\d+)|\.(\d{1,2})(?!\d))?(?:\s*(tys|mln|mld|bln))?', text)]


def numbers_ok(summary, source):
    """Czy każda liczba ze streszczenia jest w raporcie (żadnej wymyślonej). „450 mln” to to samo co „450.000.000”."""
    have = [v * k for v, _, k in _values(source)]
    return all(any(abs(round(h / k, dec) - v) < 1e-6 for h in have) for v, dec, k in _values(summary))
