// PPK i PPE: wartość rachunku wpisana ręcznie plus sumy wpłat (asset.pension:
// { own, employer, state }).
//
// Zwrot z PPK przed 60. rokiem życia: wpłaty uczestnika i 70% wpłat pracodawcy
// razem z ich zyskiem, po 19% podatku od zysku. 30% wpłat pracodawcy idzie do
// ZUS, dopłaty państwa wracają do państwa. Zysk dzielimy proporcjonalnie do
// wpłat — rachunek nie podaje, które jednostki kupiono za czyje pieniądze.
const TAX = 0.19;

/** @returns {{ gain, vsOwn, refund } | null} — refund tylko dla PPK. */
export function pensionStats({ category, value, pension }) {
  const own = Number(pension?.own) || 0, employer = Number(pension?.employer) || 0, state = Number(pension?.state) || 0;
  const paid = own + employer + state;
  if (!paid) return null;
  const growth = value / paid;
  const net = growth - TAX * Math.max(growth - 1, 0);
  return {
    gain: value - paid,
    vsOwn: value - own,
    refund: category === 'ppk' ? (own + 0.7 * employer) * net : null,
  };
}
