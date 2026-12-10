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
f = V(-5.0, 2.0, 0.1, 1.0, liab_ratio=0.83)
check(f and f['basis'] == 'ni', f'finansowa: {f}')
check(V(-5.0, 2.0, 0.1, 1.0, liab_ratio=0.3) is None, 'ujemny FCF zwykłej spółki → brak wyceny')
check(V(None, 2.0, 0.1, 1.0)['basis'] == 'ni', 'bez FCF → zysk netto')
check(V(5.0, 2.0, 0.1, 0) is None and V(0, 0, 0.1, 1.0) is None, 'brak akcji / zerowa podstawa')
# Zysk netto 4× większy niż FCF (duże inwestycje) → wycena od FCF, czyli niższa
check(V(10.0, 40.0, 0.2, 1.0)['base'] < V(None, 40.0, 0.2, 1.0)['base'] / 3, 'FCF zamiast zysku przy dużych inwestycjach')

S = server._dcf_position_sentence
dd = {'low': 100.0, 'base': 130.0, 'high': 170.0}
check('poniżej przedziału' in S(dd, 90) and 'niedowartościowanie' in S(dd, 90), S(dd, 90))
check('powyżej przedziału' in S(dd, 200) and 'przewartościowanie' in S(dd, 200), S(dd, 200))
check('w przedziale' in S(dd, 150) and '100.00–170.00' in S(dd, 150), S(dd, 150))

if fails:
    print('FAIL:'); [print(' -', f) for f in fails]; sys.exit(1)
print('OK test_dcf')
