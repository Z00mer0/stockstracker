import { CONTRIBUTION_LIMITS } from './accounts.js';
import { okiAssetTax } from './okiAccount.js';
import { BELKA_RATE } from './okiCalc.js';

// Ile zostaje na rękę po latach tych samych wpłat na zwykłym koncie, IKE, IKZE i OKI.
//
//   zwykłe  19% od zysku, raz, przy sprzedaży na końcu
//   IKE     bez podatku od 60. roku życia i po wpłatach w co najmniej 5 latach; wcześniej 19% od zysku
//   IKZE    wpłata obniża dochód do PIT, na końcu 10% od całości (od 65. roku i po 5 latach wpłat);
//           wcześniej cała kwota dolicza się do dochodu
//   OKI     co roku 0,85% średniej wartości: aktywa złotowe ponad 100 tys. zł, zagraniczne od pierwszej złotówki
//
// Co nie mieści się w rocznym limicie IKE lub IKZE, idzie na zwykłe konto — tak samo
// zwrot z PIT za IKZE. Dzięki temu porównujemy te same pieniądze.
export const IKE_AGE = 60, IKZE_AGE = 65, MIN_YEARS = 5, IKZE_TAX = 0.10;

// Zwrot z IKZE: cała kwota w jednym roku według skali (bez innych dochodów i kwoty wolnej — przybliżenie).
const SCALE_LIMIT = 120_000;
const scaleTax = (amount, pit) => (pit >= 0.32 ? amount * 0.32 : Math.min(amount, SCALE_LIMIT) * 0.12 + Math.max(0, amount - SCALE_LIMIT) * 0.32);

const afterBelka = b => b.value - BELKA_RATE * Math.max(0, b.value - b.paid);

// pit: stawka PIT (0, 0.12, 0.19 liniowy, 0.32); qualified: udział aktywów złotowych (0–1).
export function compareAccounts({ age, payoutAge, monthly, returnPct, pit, qualified = 1, year = 2027 }) {
  const years = Math.max(1, Math.round(payoutAge - age));
  const m = Math.pow(1 + (Number(returnPct) || 0) / 100, 1 / 12) - 1;
  const limitOf = type => CONTRIBUTION_LIMITS[type][year] ?? Math.max(...Object.values(CONTRIBUTION_LIMITS[type]));
  const limits = { ike: limitOf('IKE'), ikze: limitOf(pit === 0.19 ? 'IKZE_SELF' : 'IKZE') };   // liniowy = własna działalność

  // Wpłata na początku każdego miesiąca; yearEnd(wartość, średnia roku) → dopłata albo podatek.
  const grow = (perMonth, yearEnd = () => 0) => {
    let value = 0, paid = 0;
    for (let y = 0; y < years; y++) {
      let sum = 0;
      for (let k = 0; k < 12; k++) { value = (value + perMonth) * (1 + m); paid += perMonth; sum += value; }
      const extra = yearEnd(sum / 12);
      value += extra;
      if (extra > 0) paid += extra;
    }
    return { value, paid };
  };
  const inside = limit => Math.min(monthly, limit / 12);

  const regular = afterBelka(grow(monthly));

  const ikeIn = inside(limits.ike), ike = grow(ikeIn);
  const ikeFree = payoutAge >= IKE_AGE && years >= MIN_YEARS;

  const ikzeIn = inside(limits.ikze), ikze = grow(ikzeIn), refund = ikzeIn * 12 * pit;
  const ikzeFree = payoutAge >= IKZE_AGE && years >= MIN_YEARS;
  const ikzeTax = ikzeFree ? ikze.value * IKZE_TAX : scaleTax(ikze.value, pit);

  let okiTax = 0;
  const oki = grow(monthly, mean => { const tax = okiAssetTax(mean, qualified); okiTax += tax; return -tax; });

  const accounts = [
    { key: 'ike', net: (ikeFree ? ike.value : afterBelka(ike)) + afterBelka(grow(monthly - ikeIn)), free: ikeFree, limit: limits.ike, over: Math.max(0, monthly * 12 - limits.ike) },
    { key: 'ikze', net: ikze.value - ikzeTax + afterBelka(grow(monthly - ikzeIn, () => refund)), free: ikzeFree, limit: limits.ikze, over: Math.max(0, monthly * 12 - limits.ikze), refund },
    { key: 'oki', net: oki.value, free: true, tax: okiTax },
    { key: 'regular', net: regular, free: true },
  ].map(a => ({ ...a, gain: a.net - regular }));
  accounts.sort((a, b) => b.net - a.net);
  return { years, paid: monthly * 12 * years, accounts };
}
