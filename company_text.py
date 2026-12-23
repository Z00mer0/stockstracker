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


def _pl(v, d=2):
    return f'{v:,.{d}f}'.replace(',', ' ').replace('.', ',')


def _money(v, ccy):
    for k, unit in ((1e12, ' bln'), (1e9, ' mld'), (1e6, ' mln'), (1, '')):
        if abs(v) >= k:
            break
    return f'**{_pl(v / k)}{unit}{ccy}**'


def results(s):
    """Wyniki, przepływy i dług z fundamentals.snapshot → akapit ('' bez danych)."""
    ccy = f' {s["currency"]}' if s.get('currency') else ''
    rev, net, ebitda, fcf, growth = (s.get(k) for k in ('ttmRevenue', 'ttmNetIncome', 'ttmEbitda', 'ttmFcf', 'revenueGrowthYoY'))
    out = []
    if rev:
        out.append(f'Przychody za ostatnie 12 miesięcy to {_money(rev, ccy)}.')
    if growth is not None:
        out.append('Rok do roku przychody się nie zmieniły.' if abs(growth) < 0.0005 else
                   f'Rok do roku przychody {"wzrosły" if growth > 0 else "spadły"} o {_pl(abs(growth) * 100, 1)}%.')
    if net:
        share = f' ({_pl(net / rev * 100, 1)}% przychodów)' if net > 0 and rev and rev > 0 else ''
        out.append(f'{"Zysk" if net > 0 else "Strata"} netto: {_money(abs(net), ccy)}{share}.')
    if ebitda is not None and rev and rev > 0:
        out.append(f'Marża EBITDA to {_pl(ebitda / rev * 100, 1)}%.')
        if net and net > ebitda > 0 and not s.get('financial'):
            out.append('Zysk netto jest wyższy od EBITDA, więc część zysku nie pochodzi ze zwykłej działalności (np. jednorazowa transakcja).')
    if fcf:
        out.append(f'Wolne przepływy pieniężne są dodatnie: {_money(fcf, ccy)}.' if fcf > 0 else
                   f'Wolne przepływy pieniężne są ujemne: {_money(fcf, ccy)}, czyli działalność i inwestycje pochłonęły więcej gotówki, niż wypracowała spółka.')
    debt, cash = s.get('totalDebt'), s.get('cashAndEquivalents')
    if debt is not None and cash is not None:
        nd = debt - cash
        if nd <= 0:
            out.append(f'Spółka ma więcej gotówki niż długu, o {_money(-nd, ccy)}.' if nd else 'Spółka ma tyle samo gotówki co długu.')
        elif ebitda and ebitda > 0:
            r = nd / ebitda
            out.append(f'Dług po odjęciu gotówki to {_money(nd, ccy)}, czyli {_pl(r, 1)} rocznej EBITDA — poziom {"niski" if r < 1 else "umiarkowany" if r <= 3 else "wysoki"}.')
        else:
            out.append(f'Dług po odjęciu gotówki to {_money(nd, ccy)}' + (', a EBITDA jest ujemna.' if ebitda and ebitda < 0 else '.'))
    return ' '.join(out)


def valuation(s, dcf, price, day, target=None, rating=None):
    """Kurs wobec wartości księgowej, modelu DCF i ceny docelowej analityków → akapit ('' bez danych)."""
    ccy = f' {s["currency"]}' if s.get('currency') else ''
    equity, shares = s.get('equity'), s.get('sharesOutstanding')
    out = []
    if equity and equity < 0:
        out.append('Kapitał własny jest ujemny.')
    elif price and equity and shares:
        book = equity / shares
        out.append(f'Kurs **{_pl(price)}{ccy}** ({day}) to {_pl(price / book, 1)}× wartość księgowa na akcję ({_pl(book)}{ccy}).')
    if dcf:
        lo, base, hi = dcf['low'], dcf['base'], dcf['high']
        out.append(f'Uproszczony model DCF, liczony ze średniego {"zysku i wolnych przepływów" if dcf["basis"] == "fcf" else "zysku"} z ostatnich lat, '
                   f'daje {_pl(lo)}–{_pl(hi)}{ccy} za akcję (wariant bazowy {_pl(base)}{ccy}).')
        if price:
            gap = (price / base - 1) * 100
            to_base = f'o {_pl(abs(gap), 0)}% {"powyżej" if gap > 0 else "poniżej"} wariantu bazowego'
            out.append(f'Kurs {_pl(price)}{ccy} jest poniżej tego przedziału, {to_base}: według modelu akcja jest niedowartościowana.' if price < lo else
                       f'Kurs {_pl(price)}{ccy} jest powyżej tego przedziału, {to_base}: według modelu akcja jest przewartościowana.' if price > hi else
                       f'Kurs {_pl(price)}{ccy} mieści się w tym przedziale, {to_base}: model nie wskazuje wyraźnie, czy akcja jest tania, czy droga.')
        out.append('To orientacyjne wyliczenie, nie rekomendacja.')
    if target:
        diff = f', {_pl(abs(target / price - 1) * 100, 0)}% {"powyżej" if target >= price else "poniżej"} kursu' if price else ''
        out.append(f'Średnia cena docelowa analityków to {_pl(target)}{ccy}{diff}.')
    if rating:
        out.append(f'Średnia rekomendacja analityków: {rating}.')
    return ' '.join(out)


def with_profile(profile, ai, *facts):
    """Profil ze źródła, zdania aplikacji, a na końcu nowości, szanse i ryzyka od AI, podpisane jako jego ocena."""
    news, risks = ([p.strip() for p in re.split(r'\n\s*\n', ai or '') if p.strip() and 'BRAK NOWOŚCI' not in p.upper()] + ['', ''])[:2]
    if news and not risks:
        news, risks = '', news
    return '\n\n'.join(p for p in (profile, news, *facts, f'**Szanse i ryzyka (ocena AI):** {risks}' if risks else '') if p)


def with_facts(ai, *facts):
    """Opis: działalność (pierwszy akapit AI), zdania aplikacji, szanse i ryzyka (reszta AI)."""
    first, *rest = [p.strip() for p in re.split(r'\n\s*\n', ai or '') if p.strip()] or ['']
    return '\n\n'.join(p for p in (first, *facts, *rest) if p)
