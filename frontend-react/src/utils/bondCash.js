// Obligacje a gotówka: wykup i dopisywanie odsetek. Funkcje na surowych danych
// portfela (rd) — zwracają zmienione pola do jednego zapisu.
import { bondPayments } from '../services/bondService.js';
import { applyTransaction, revertTransaction } from './ledger.js';

const newId = () => Math.random().toString(36).slice(2, 10);
const round2 = n => Math.round(n * 100) / 100;
// Bez wskazanego dnia nie pytamy o odsetki sprzed lat — tylko o świeże.
const LOOKBACK_DAYS = 45;
const addDays = (iso, n) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);

// kind: nie jest wpłatą własną — limit IKE/IKZE jej nie liczy.
function toCash(rd, { amount, date, note, kind }) {
  const r = applyTransaction({ holdings: rd.portfolio?.holdings ?? [], cash: rd.cash ?? {} },
    { id: newId(), type: 'CASH', symbol: '', qty: null, price: round2(amount), currency: 'PLN', date, note, kind });
  return { cash: r.cash, transactions: [...(rd.transactions ?? []), r.tx], txId: r.tx.id };
}

/** Wykup całości albo części. amount — kwota na konto za `count` sztuk; book — dopisać do gotówki. */
export function redeemBond(rd, id, { count, date, amount, book, note }) {
  const bond = rd.bonds.find(b => b.id === id);
  const out = book ? toCash(rd, { amount, date, note, kind: 'bond_redeem' }) : {};
  const { txId, ...changes } = out;
  const closed = { ...bond, count, closed: { date, amount: round2(amount), ...(txId ? { txId } : {}) } };
  const rest = bond.count - count;
  return {
    ...changes,
    bonds: rd.bonds.flatMap(b => (b !== bond ? [b] : rest > 0 ? [{ ...bond, count: rest }, { ...closed, id: newId() }] : [closed])),
  };
}

/** Cofnięcie wykupu razem z wpisem w gotówce, jeśli jeszcze jest. */
export function reopenBond(rd, id) {
  const bond = rd.bonds.find(b => b.id === id);
  const { closed, ...open } = bond;
  const bonds = rd.bonds.map(b => (b === bond ? open : b));
  const tx = (rd.transactions ?? []).find(x => x.id === closed.txId);
  if (!tx) return { bonds };
  const { cash } = revertTransaction({ holdings: rd.portfolio?.holdings ?? [], cash: rd.cash ?? {} }, tx, rd.transactions);
  return { bonds, cash, transactions: rd.transactions.filter(x => x !== tx) };
}

/**
 * Odsetki, które wpłynęły, a nie są dopisane: [{ bond, payments: [{ date, amount }], total }].
 * bond.interestTo — dzień, do którego sprawa jest załatwiona (dopisane albo pominięte).
 */
export function pendingInterest(bonds = [], indexes, today) {
  if (!indexes) return [];
  return bonds.flatMap(bond => {
    const recent = addDays(today, -LOOKBACK_DAYS);
    const from = [bond.purchaseDate, bond.interestTo ? addDays(bond.interestTo, 1) : recent].sort().at(-1);
    if (from > today) return [];
    const payments = bondPayments(bond, indexes, new Date(`${from}T00:00:00`)).filter(p => p.kind === 'interest' && p.date <= today && p.amount > 0);
    return payments.length ? [{ bond, payments, total: payments.reduce((s, p) => s + round2(p.amount), 0) }] : [];
  });
}

/** Dopisuje odsetki do gotówki (book) albo tylko oznacza je jako załatwione. */
export function settleInterest(rd, items, today, { book, note }) {
  const ids = new Set(items.map(i => i.bond.id));
  let next = rd;
  if (book) for (const { bond, payments } of items) for (const p of payments) {
    const { txId: _id, ...changes } = toCash(next, { amount: p.amount, date: p.date, note: note(bond), kind: 'interest' });
    next = { ...next, ...changes };
  }
  return { cash: next.cash, transactions: next.transactions, bonds: rd.bonds.map(b => (ids.has(b.id) ? { ...b, interestTo: today } : b)) };
}
