// Obligacje i „inne aktywa” na Start. Dzienne zapisy (snapshoty) obejmują tylko
// akcje i gotówkę, a „Majątek łącznie” wszystko — wykres nie zgadzał się więc
// z liczbą nad nim. Tu liczymy brakującą część: dziś i na dowolny dawny dzień.
//   otherAssets — z kontekstu aplikacji (lokaty i kontrakty już wycenione),
//   indexes — z fetchBondIndexes; null, dopóki się wczytują (bez obligacji).
import { BOND_TAX, isClosed, valueBond } from '../services/bondService.js';
import { assetAt } from './assetHistory.js';
import { depositValue } from './deposits.js';
import { pensionStats } from './pension.js';

const paidNet = (b, v) => v.paidInterestTotal * (b.taxFree ? 1 : 1 - BOND_TAX);
const bondCost = (b, v) => (b.type === 'CORP' ? v.totalNominal * (Number(b.buyPrice) || 100) / 100 : v.totalNominal);

/** Wiersze na dziś, od największego: [{ id, name, kind, valuePLN, gainPLN }] — gainPLN null, gdy nieznany. */
export function outsideRows({ bonds = [], otherAssets = [], indexes, fxRates = {} }, today = new Date()) {
  const rows = (indexes ? bonds : []).map(b => {
    const v = valueBond(b, indexes, today);
    return { id: `b-${b.id}`, name: b.name, kind: b.type === 'CORP' ? 'ac_corp_bonds' : 'ac_treasury', valuePLN: v.totalValue, gainPLN: v.totalValue - bondCost(b, v) + paidNet(b, v) };
  });
  for (const a of otherAssets) {
    const fx = fxRates[a.currency] ?? 1;
    const known = assetAt(a, '9999-12-31');
    const gain = a.deposit ? a.interest : a.future ? a.pl : a.pension ? pensionStats(a)?.gain : !known.fixed && known.value !== known.capital ? known.value - known.capital : null;
    rows.push({ id: `o-${a.id}`, name: a.name, kind: `asset_cat_${a.category}`, valuePLN: (a.value || 0) * fx, gainPLN: gain == null ? null : gain * fx });
  }
  return rows.filter(r => r.valuePLN > 0).sort((x, y) => y.valuePLN - x.valuePLN);
}

/**
 * Wartość i wpłacony kapitał tej części majątku w dniu `date` (RRRR-MM-DD), w PLN.
 * Obligacje i lokaty liczone na ten dzień, od daty zakupu. Wypłacone odsetki
 * i kwota wykupu wychodzą z obligacji na konto jak wypłata: pomniejszają
 * kapitał, więc nie wyglądają na stratę. Reszta (PPK, nieruchomości…) według zapisanych wartości
 * (utils/assetHistory.js), a gdzie ich brak — `fixed`: stała wartość po obu
 * stronach, żeby nie udawała zysku.
 */
export function outsideAt({ bonds = [], otherAssets = [], indexes, fxRates = {} }, date) {
  let value = 0, capital = 0, fixed = 0;
  if (indexes) {
    const day = new Date(`${date}T23:59:59`);
    for (const b of bonds) {
      if (!(b.purchaseDate <= date)) continue;
      const v = valueBond(b, indexes, day);
      value += v.totalValue; capital += bondCost(b, v) - paidNet(b, v) - (isClosed(b, day) ? b.closed.amount : 0);
    }
  }
  for (const a of otherAssets) {
    const fx = fxRates[a.currency] ?? 1;
    if (a.deposit) {
      if (!(a.deposit.startDate <= date)) continue;
      value += depositValue(a.principal, a.deposit, date).value * fx;
      capital += (Number(a.principal) || 0) * fx;
    } else {
      const v = assetAt(a, date);
      if (v.fixed) fixed += v.value * fx;
      else { value += v.value * fx; capital += v.capital * fx; }
    }
  }
  return { value: value + fixed, capital: capital + fixed, fixed };
}

/** Końce miesięcy od najstarszego zakupu, a ostatnie 30 dni codziennie — dla portfela bez zapisów. */
export function outsideDates({ bonds = [], otherAssets = [] }, today) {
  const first = [...bonds.map(b => b.purchaseDate), ...otherAssets.map(a => a.deposit?.startDate)].filter(d => d && d < today).sort()[0];
  if (!first) return [];
  const iso = d => d.toISOString().slice(0, 10);
  const dates = new Set([first]);
  const [y, m] = first.split('-').map(Number);
  for (let k = 0, d; (d = iso(new Date(Date.UTC(y, m + k, 0)))) < today; k++) dates.add(d);
  for (let k = 1; k <= 30; k++) dates.add(iso(new Date(Date.parse(today) - k * 86400000)));
  return [...dates].filter(d => d >= first).sort();
}

/**
 * Zapisy akcji i gotówki uzupełnione o resztę majątku: { …wiersz, total, capital, fixed }.
 * rows: rosnąco, { date, total, capital }. Portfel, który nie ma zapisów (bez
 * akcji), dostaje dni z wyceny obligacji i lokat; listed — jego gotówka w PLN.
 */
export function addOutside(rows, input, { listed = 0, today }) {
  const base = rows.length >= 2 ? rows
    : [...outsideDates(input, today), today].map(date => ({ date, total: listed, capital: listed, capitalEstimated: false }));
  return base.map(r => {
    const o = outsideAt(input, r.date);
    return { ...r, total: r.total == null ? null : r.total + o.value, capital: r.capital == null ? null : r.capital + o.capital, fixed: o.fixed };
  });
}

/** Wiersz do stóp zwrotu: bez aktywów o nieznanej historii, które rozwadniałyby procent. */
export const withoutFixed = r => (r.fixed ? { ...r, total: r.total == null ? null : r.total - r.fixed, capital: r.capital == null ? null : r.capital - r.fixed } : r);
