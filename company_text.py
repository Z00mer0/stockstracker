"""Zdania o wynikach i wycenie spółki pisane przez aplikację, nie przez AI: model dostawał dobre
liczby i wyciągał z nich błędne wnioski (gotówka netto jako „niewielki dług”, kurs poniżej
wariantu bazowego jako „wysoka wycena”)."""
import re

# O tym AI nie pisze wcale: zdanie z tymi słowami wypada z opisu, bo fakty są w zdaniach poniżej.
CLAIMS = (r'\bdług(?!o)|zadłuż|wycen|\bdcf\b|niedowarto|przewarto|marż|ebitda|rentown|\bfcf\b|przepływ\w* (?:pien|got|oper)|gotówk|bilans'
          r'|kapitalizac|\bkurs\w* akcji|aktualny kurs|kondycj|(?:przychod|zysk)\w*[^.]{0,25}(?:wzros|spad|rosn|malej)|(?:wzrost|spadek|wzros[łl]\w*|spad[łl]\w*) (?:przychod|zysk)')

# Bez komunikatów AI zmyślało nowości („Shell ogłosił plan inwestycyjny”).
NEWS = r'|\bostatnio|w ostatni\w+ (?:czas|okres)|ogłosił|poinformował|komunikat'

# Komunikaty formalne: nic nie mówią o działalności, szansach ani ryzykach.
FORMAL = re.compile(r'art\.? ?(?:19|69)\b|\bMAR\b|zmian\w* (?:stanu posiadania|udziału)|zawiadomieni\w+ o (?:zmianie|transakcj)|sprostowani|korekt|dopuszczeni\w+ .*akcji|rejestracj\w+ akcji'
                    r'|KDPW|lista akcjonariuszy|wykaz akcjonariuszy|terminy? (?:publikacji|przekazania)|harmonogram|zwołani\w+ .*walne|projekty uchwał|treść uchwał', re.I)


def _num(v, d=2, lang='pl'):
    t = f'{v:,.{d}f}'
    return t if lang == 'en' else t.replace(',', ' ').replace('.', ',')


_UNITS = {'pl': (' bln', ' mld', ' mln', ''), 'en': ('tn', 'bn', 'm', '')}


def _money(v, ccy, lang='pl'):
    for k, unit in zip((1e12, 1e9, 1e6, 1), _UNITS[lang]):
        if abs(v) >= k:
            break
    return f'**{_num(v / k, 2, lang)}{unit}{ccy}**'


def results(s, lang='pl'):
    """Wyniki, przepływy i dług z fundamentals.snapshot → akapit ('' bez danych). Zdania pisze aplikacja w obu językach."""
    en, ccy = lang == 'en', f' {s["currency"]}' if s.get('currency') else ''
    say = lambda pl, eng: out.append(eng if en else pl)
    n, m = (lambda v, d=2: _num(v, d, lang)), (lambda v: _money(v, ccy, lang))
    rev, net, ebitda, fcf, growth = (s.get(k) for k in ('ttmRevenue', 'ttmNetIncome', 'ttmEbitda', 'ttmFcf', 'revenueGrowthYoY'))
    out = []
    if rev:
        say(f'Przychody za ostatnie 12 miesięcy to {m(rev)}.', f'Revenue over the last 12 months was {m(rev)}.')
    if growth is not None:
        when = ('W ostatnim kwartale rok do roku', 'Last quarter revenue') if s.get('growthOfQuarter') else ('Rok do roku', 'Revenue')
        if abs(growth) < 0.0005:
            say(f'{when[0]} przychody się nie zmieniły.', f'{when[1]} was unchanged year on year.')
        else:
            g = n(abs(growth) * 100, 1)
            say(f'{when[0]} przychody {"wzrosły" if growth > 0 else "spadły"} o {g}%.', f'{when[1]} {"rose" if growth > 0 else "fell"} {g}% year on year.')
    if net:
        share = n(net / rev * 100, 1) if net > 0 and rev and rev > 0 else None
        say(f'{"Zysk" if net > 0 else "Strata"} netto: {m(abs(net))}{f" ({share}% przychodów)" if share else ""}.',
            f'Net {"profit" if net > 0 else "loss"}: {m(abs(net))}{f" ({share}% of revenue)" if share else ""}.')
    if ebitda is not None and rev and rev > 0:
        say(f'Marża EBITDA to {n(ebitda / rev * 100, 1)}%.', f'The EBITDA margin is {n(ebitda / rev * 100, 1)}%.')
        if net and net > ebitda > 0 and not s.get('financial'):
            say('Zysk netto jest wyższy od EBITDA, więc część zysku nie pochodzi ze zwykłej działalności (np. jednorazowa transakcja).',
                'Net profit is higher than EBITDA, so part of it does not come from regular business (e.g. a one-off transaction).')
    if fcf:
        if fcf > 0:
            say(f'Wolne przepływy pieniężne są dodatnie: {m(fcf)}.', f'Free cash flow is positive: {m(fcf)}.')
        else:
            say(f'Wolne przepływy pieniężne są ujemne: {m(fcf)}, czyli działalność i inwestycje pochłonęły więcej gotówki, niż wypracowała spółka.',
                f'Free cash flow is negative: {m(fcf)}, so operations and investments used more cash than the company generated.')
    debt, cash = s.get('totalDebt'), s.get('cashAndEquivalents')
    if debt is not None and cash is not None:
        nd = debt - cash
        if nd == 0:
            say('Spółka ma tyle samo gotówki co długu.', 'The company has as much cash as debt.')
        elif nd < 0:
            say(f'Spółka ma więcej gotówki niż długu, o {m(-nd)}.', f'The company has {m(-nd)} more cash than debt.')
        elif ebitda and ebitda > 0:
            r = nd / ebitda
            say(f'Dług po odjęciu gotówki to {m(nd)}, czyli {n(r, 1)} rocznej EBITDA — poziom {"niski" if r < 1 else "umiarkowany" if r <= 3 else "wysoki"}.',
                f'Debt net of cash is {m(nd)}, or {n(r, 1)}× annual EBITDA, which is {"low" if r < 1 else "moderate" if r <= 3 else "high"}.')
        else:
            neg = ebitda and ebitda < 0
            say(f'Dług po odjęciu gotówki to {m(nd)}' + (', a EBITDA jest ujemna.' if neg else '.'), f'Debt net of cash is {m(nd)}' + (', and EBITDA is negative.' if neg else '.'))
    return ' '.join(out)


def valuation(s, dcf, price, day, target=None, rating=None, lang='pl'):
    """Kurs wobec wartości księgowej, modelu DCF i ceny docelowej analityków → akapit ('' bez danych)."""
    en, ccy = lang == 'en', f' {s["currency"]}' if s.get('currency') else ''
    say, n = (lambda pl, eng: out.append(eng if en else pl)), (lambda v, d=2: _num(v, d, lang))
    equity, shares = s.get('equity'), s.get('sharesOutstanding')
    out = []
    if equity and equity < 0:
        say('Kapitał własny jest ujemny.', 'Shareholders’ equity is negative.')
    elif price and equity and shares:
        book = equity / shares
        say(f'Kurs **{n(price)}{ccy}** ({day}) to {n(price / book, 1)}× wartość księgowa na akcję ({n(book)}{ccy}).',
            f'The price of **{n(price)}{ccy}** ({day}) is {n(price / book, 1)}× book value per share ({n(book)}{ccy}).')
    if dcf:
        lo, base, hi, fcf = dcf['low'], dcf['base'], dcf['high'], dcf['basis'] == 'fcf'
        say(f'Uproszczony model DCF, liczony ze średniego {"zysku i wolnych przepływów" if fcf else "zysku"} z ostatnich lat, daje {n(lo)}–{n(hi)}{ccy} za akcję (wariant bazowy {n(base)}{ccy}).',
            f'A simplified DCF model, based on average {"profit and free cash flow" if fcf else "profit"} from recent years, gives {n(lo)}–{n(hi)}{ccy} per share (base case {n(base)}{ccy}).')
        if price:
            gap = (price / base - 1) * 100
            pct = n(abs(gap), 0)
            to_base, vs_base = f'o {pct}% {"powyżej" if gap > 0 else "poniżej"} wariantu bazowego', f'{pct}% {"above" if gap > 0 else "below"} the base case'
            if price < lo:
                say(f'Kurs {n(price)}{ccy} jest poniżej tego przedziału, {to_base}: według modelu akcja jest niedowartościowana.', f'The price of {n(price)}{ccy} is below this range, {vs_base}: the model suggests the stock is undervalued.')
            elif price > hi:
                say(f'Kurs {n(price)}{ccy} jest powyżej tego przedziału, {to_base}: według modelu akcja jest przewartościowana.', f'The price of {n(price)}{ccy} is above this range, {vs_base}: the model suggests the stock is overvalued.')
            else:
                say(f'Kurs {n(price)}{ccy} mieści się w tym przedziale, {to_base}: model nie wskazuje wyraźnie, czy akcja jest tania, czy droga.', f'The price of {n(price)}{ccy} is within this range, {vs_base}: the model does not clearly show whether the stock is cheap or expensive.')
        say('To orientacyjne wyliczenie, nie rekomendacja.', 'This is a rough estimate, not a recommendation.')
    if target:
        diff = n(abs(target / price - 1) * 100, 0) if price else None
        say(f'Średnia cena docelowa analityków to {n(target)}{ccy}{f", {diff}% " + ("powyżej" if target >= price else "poniżej") + " kursu" if price else ""}.',
            f'The average analyst target price is {n(target)}{ccy}{f", {diff}% " + ("above" if target >= price else "below") + " the current price" if price else ""}.')
    if rating:
        say(f'Średnia rekomendacja analityków: {rating}.', f'Average analyst rating: {rating}.')
    return ' '.join(out)


def drop_empty_news(ai):
    """Tekst AI bez akapitu „BRAK NOWOŚCI”."""
    return '\n\n'.join(p.strip() for p in re.split(r'\n\s*\n', ai or '') if p.strip() and 'BRAK NOWOŚCI' not in p.upper())


def numbers_kept(source, translated):
    """Czy w tłumaczeniu nie ma liczby, której nie było w tekście. „1 234,5” i „1,234.5” to ta sama; kwartał bywa słowem."""
    digits = lambda t: {re.sub(r'\D', '', x) for x in re.findall(r'\d+(?:[ \u00a0\u202f]\d{3}(?!\d))*(?:[.,]\d+)*', t)}
    return digits(translated) <= digits(source) | {'1', '2', '3', '4'}


def with_profile(profile, ai, *facts, lang='pl'):
    """Profil ze źródła, zdania aplikacji, a na końcu nowości, szanse i ryzyka od AI, podpisane jako jego ocena."""
    news, risks = ([p for p in drop_empty_news(ai).split('\n\n') if p] + ['', ''])[:2]
    if news and not risks:
        news, risks = '', news
    return '\n\n'.join(p for p in (profile, news, *facts, f'**{"Opportunities and risks (AI view)" if lang == "en" else "Szanse i ryzyka (ocena AI)"}:** {risks}' if risks else '') if p)


def with_facts(ai, *facts):
    """Opis: działalność (pierwszy akapit AI), zdania aplikacji, szanse i ryzyka (reszta AI)."""
    first, *rest = [p.strip() for p in re.split(r'\n\s*\n', ai or '') if p.strip()] or ['']
    return '\n\n'.join(p for p in (first, *facts, *rest) if p)
