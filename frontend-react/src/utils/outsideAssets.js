// Obligacje i „inne aktywa” na Start. Dzienne zapisy (snapshoty) obejmują tylko
// akcje i gotówkę, a „Majątek łącznie” wszystko — wykres nie zgadzał się więc
// z liczbą nad nim. Tu liczymy brakującą część: dziś i na dowolny dawny dzień.
//   otherAssets — z kontekstu aplikacji (lokaty i kontrakty już wycenione),
//   indexes — z fetchBondIndexes; null, dopóki się wczytują (bez obligacji).
import { valueBond } from '../services/bondService.js';
import { depositValue } from './deposits.js';
import { pensionStats } from './pension.js';

const bondCost = (b, v) => (b.type === 'CORP' ? v.totalNominal * (Number(b.buyPrice) || 100) / 100 : v.totalNominal);

/** Wiersze na dziś, od największego: [{ id, name, kind, valuePLN, gainPLN }] — gainPLN null, gdy nieznany. */
export function outsideRows({ bonds = [], otherAssets = [], indexes, fxRates = {} }, today = new Date()) {
  const rows = (indexes ? bonds : []).map(b => {
    const v = valueBond(b, indexes, today);
    return { id: `b-${b.id}`, name: b.name, kind: b.type === 'CORP' ? 'ac_corp_bonds' : 'ac_treasury', valuePLN: v.totalValue, gainPLN: v.totalValue - bondCost(b, v) + v.paidInterestTotal };
  });
  for (const a of otherAssets) {
    const fx = fxRates[a.currency] ?? 1;
    const gain = a.deposit ? a.interest : a.future ? a.pl : a.pension ? pensionStats(a)?.gain : null;
    rows.push({ id: `o-${a.id}`, name: a.name, kind: `asset_cat_${a.category}`, valuePLN: (a.value || 0) * fx, gainPLN: gain == null ? null : gain * fx });
  }
  return rows.filter(r => r.valuePLN > 0).sort((x, y) => y.valuePLN - x.valuePLN);
}

/**
 * Wartość i wpłacony kapitał tej części majątku w dniu `date` (RRRR-MM-DD), w PLN.
 * Obligacje i lokaty liczone na ten dzień, od daty zakupu; reszta (PPK,
 * nieruchomości…) nie ma historii, więc w dzisiejszej wartości przez cały czas —
 * po obu stronach, żeby nie udawała zysku.
 */
export function outsideAt({ bonds = [], otherAssets = [], indexes, fxRates = {} }, date) {
  let value = 0, capital = 0;
  if (indexes) {
    const day = new Date(`${date}T23:59:59`);
    for (const b of bonds) {
      if (!(b.purchaseDate <= date)) continue;
      const v = valueBond(b, indexes, day);
      value += v.totalValue; capital += bondCost(b, v);
    }
  }
  for (const a of otherAssets) {
    const fx = fxRates[a.currency] ?? 1;
    if (a.deposit) {
      if (!(a.deposit.startDate <= date)) continue;
      value += depositValue(a.principal, a.deposit, date).value * fx;
      capital += (Number(a.principal) || 0) * fx;
    } else { value += (a.value || 0) * fx; capital += (a.value || 0) * fx; }
  }
  return { value, capital };
}

/** Pierwszy dzień każdego miesiąca od najstarszego zakupu — wykres portfela bez akcji. */
export function outsideDates({ bonds = [], otherAssets = [] }, today) {
  const first = [...bonds.map(b => b.purchaseDate), ...otherAssets.map(a => a.deposit?.startDate)].filter(d => d && d < today).sort()[0];
  if (!first) return [];
  const out = [first];
  let [y, m] = first.split('-').map(Number);
  for (;;) {
    if (++m > 12) { m = 1; y++; }
    const d = `${y}-${String(m).padStart(2, '0')}-01`;
    if (d >= today) return out;
    out.push(d);
  }
}
