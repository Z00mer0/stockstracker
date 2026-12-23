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
check(d['basis'] == 'fcf', 'podstawa FCF')
check(d['low'] < d['base'] < d['high'], f"kolejność wariantów: {d}")
# Wycena w rozsądnych mnożnikach FCF (bazowo): bez wzrostu ~13×, przy 25% ~35×
flat, fast = V(1.0, None, 0.0, 1.0)['base'], V(1.0, None, 0.25, 1.0)['base']
check(12 < flat < 15, f'bez wzrostu: {flat:.1f}×')
check(30 < fast < 40, f'wzrost 25%: {fast:.1f}×')
check(V(1.0, None, 0.60, 1.0)['base'] == fast, 'wzrost obcięty do 25%')
check(V(1.0, None, -0.3, 1.0)['base'] == flat, 'ujemny wzrost jak zerowy')
# Instytucja finansowa (zobowiązania ≥ 75% aktywów): zysk netto mimo ujemnego FCF
f = V(-5.0, 2.0, 0.1, 1.0, financial=True)
check(f and f['basis'] == 'ni', f'finansowa: {f}')
check(V(-5.0, 2.0, 0.1, 1.0) is None, 'ujemny FCF zwykłej spółki → brak wyceny')
check(V(None, 2.0, 0.1, 1.0)['basis'] == 'ni', 'bez FCF → zysk netto')
check(V(5.0, 2.0, 0.1, 0) is None and V(0, 0, 0.1, 1.0) is None, 'brak akcji / zerowa podstawa')
# Zysk netto 4× większy niż FCF (duże inwestycje) → wycena od FCF, czyli niższa
check(V(10.0, 40.0, 0.2, 1.0)['base'] < V(None, 40.0, 0.2, 1.0)['base'] / 3, 'FCF zamiast zysku przy dużych inwestycjach')

S = server._dcf_position_sentence
dd = {'low': 100.0, 'base': 130.0, 'high': 170.0}
check('poniżej przedziału' in S(dd, 90) and 'niedowartościowanie' in S(dd, 90), S(dd, 90))
check('powyżej przedziału' in S(dd, 200) and 'przewartościowanie' in S(dd, 200), S(dd, 200))
check('w przedziale' in S(dd, 150) and '100.00–170.00' in S(dd, 150), S(dd, 150))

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
