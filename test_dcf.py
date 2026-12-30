"""Uproszczony DCF: podstawa FCF (zysk netto dla instytucji finansowych),
wzrost wygasający przez 10 lat, trzy warianty, zdanie o położeniu kursu."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import server                                    # noqa: E402

fails = []
def check(cond, msg):
    if not cond:
        fails.append(msg)

V = server._dcf_valuation
d = V(10.0, 20.0, 0.10, 1.0)
check(d['basis'] == 'fcf' and abs(d['base'] - V(15.0, 15.0, 0.10, 1.0)['base']) < 1e-9, 'podstawa: średnia FCF i zysku')
check(d['low'] < d['base'] < d['high'], f"kolejność wariantów: {d}")
# Wycena w rozsądnych mnożnikach (bazowo): bez wzrostu ~13×, przy 15% ~23×
flat, fast = V(1.0, 1.0, 0.0, 1.0)['base'], V(1.0, 1.0, 0.15, 1.0)['base']
check(12 < flat < 15, f'bez wzrostu: {flat:.1f}×')
check(20 < fast < 28, f'wzrost 15%: {fast:.1f}×')
check(V(1.0, 1.0, 0.60, 1.0)['base'] == fast, 'wzrost obcięty do 15%')
check(V(1.0, 1.0, -0.3, 1.0)['base'] == flat, 'ujemny wzrost jak zerowy')
# Instytucja finansowa: zysk netto mimo ujemnego FCF
f = V(-5.0, 2.0, 0.1, 1.0, financial=True)
check(f and f['basis'] == 'ni', f'finansowa: {f}')
check(V(-5.0, 2.0, 0.1, 1.0) is None and V(5.0, -2.0, 0.1, 1.0) is None, 'ujemny FCF albo zysk zwykłej spółki → brak wyceny')
check(V(None, 2.0, 0.1, 1.0)['basis'] == 'ni', 'bez FCF → zysk netto')
check(V(5.0, 2.0, 0.1, 0) is None and V(0, 0, 0.1, 1.0) is None, 'brak akcji / zerowa podstawa')
# Bank: wzrost zatrzymuje część zysku; wysokie ROE prawie nic nie zmienia, zwykłej spółki to nie dotyczy
B = lambda g, roe: V(None, 1.0, g, 1.0, financial=True, roe=roe)
check(B(0.066, 0.19)['base'] < 0.85 * B(0.066, None)['base'], 'bank: część zysku zostaje na wzrost')
check(all(b['low'] < b['base'] < b['high'] for b in (B(g / 100, r / 100) for g in range(0, 16) for r in range(2, 61))), 'bank: kolejność wariantów')
check(V(1.0, 1.0, 0.1, 1.0, roe=0.1) == V(1.0, 1.0, 0.1, 1.0), 'ROE liczy się tylko w instytucji finansowej')
S = lambda price: server._snapshot_dcf({'avgFcf': 1.0, 'avgNetIncome': 1.0, 'steadyGrowth': 0.0, 'sharesOutstanding': 1.0}, price)
check(S(None) and S(flat) and S(flat / 2.9) and not S(flat / 3.1) and not S(flat * 3.1), 'wycena dalej niż 3× od kursu znika')

# Shell: raport w dolarach, kurs w funtach, Yahoo nie podało waluty kursu
check([server._home_currency(x) for x in ('SHEL.L', 'SAP.DE', 'NESN.SW', 'PKO.WA', 'AAPL', 'X.ZZ')] == ['GBP', 'EUR', 'CHF', 'PLN', 'USD', None], 'waluta notowań')
server._stored_financials = lambda *a: [{'period': 'annual', 'currency': 'USD', 'valuation': {'sharesOutstanding': 10}, 'periods': [{'date': '2026-06-30', 'netIncome': 100.0, 'equity': 1000.0}]}]
server._fx_rates_for = lambda *a: {'USD': 4.0, 'GBP': 5.0}
shell = server._fundamental_snapshot('SHEL.L')
check(shell['currency'] == 'GBP' and shell['equity'] == 800 and shell['avgNetIncome'] == 80, f'Shell w funtach: {shell}')

# Opis od AI: zostają tylko zdania z liczbami, które dostał
O = server._only_sourced
src = 'Spółka: XTB S.A.\nPrzychody TTM: 1.03 mld\nMarża netto: 6.4%\nDług netto: -58.70 mln\nDCF, wartość JEDNEJ akcji: pesymistycznie 244.08 PLN'
good = 'Spółka XTB S.A. Domy maklerskie. Przychody za 12 miesięcy to **1,03 mld PLN**, a marża 6,4 %.\n\nDług netto wynosi -58,7 mln PLN. DCF daje 244,08 PLN na akcję.'
check(O(good, src) == good, O(good, src))
check(O('Przychody to 1,03 mld PLN. DCF daje **244,08 mld PLN**.', src) == 'Przychody to 1,03 mld PLN.', 'cena akcji w miliardach')
check(O('Przychody to 1,03 bln PLN. Marża to 6,4%.', src) == 'Marża to 6,4%.', 'bln zamiast mld')
check(O('Marża to 6,4%. Analitycy zalecają kupno.', src, r'analityk|analitycy|rekomendac') == 'Marża to 6,4%.', 'analitycy bez danych')
G = server._guessed_from_name
hosting = 'Spółka: CYBER_FOLKS\nBranża według GPW: Nowe technologie'
check(O('Działa w nowych technologiach. Oferuje usługi cyberbezpieczeństwa.', hosting, G('CYBER_FOLKS', hosting)) == 'Działa w nowych technologiach.', 'zgadnięte z nazwy')
check('CYBER' not in G('CYBER_FOLKS', hosting + '\nKomunikat spółki: umowa na cyberbezpieczeństwo') and G('XTB', '') is None, 'jest w danych → wolno')
check(O('Synektikowi przybyło umów, a Mirbudowi dróg.', '', G('SYNEKTIK SA MIRBUD', '')) != '', 'odmiana nazwy zostaje')

if fails:
    print('FAIL:'); [print(' -', f) for f in fails]; sys.exit(1)
print('OK test_dcf')
