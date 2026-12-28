// Wpływ transakcji na pozycje i gotówkę portfela.
//
// Pozycje i historia są zapisane osobno — pozycje pochodzą też z importów
// brokera i ręcznych korekt, które w historii śladu nie mają — więc pozycji
// nie da się po prostu odtworzyć z historii. Zamiast tego transakcja dodana
// w aplikacji od razu zmienia pozycję i gotówkę, a w `effect` zapisuje, co
// dokładnie zmieniła. Usunięcie cofa dokładnie to; transakcja bez `effect`
// (starsza albo dopisana tylko do historii) niczego nie cofa.
//   effect: { qty?: akcje dodane (+) / zdjęte (−), ratio?: split,
//             cash?: zmiana gotówki w walucie transakcji,
//             z importu także other?: { waluta: zmiana }, avg?: średnia przed sprzedażą }
import { weightedAvg } from './weightedAvg.js';
import { normalizeType, txAmount, txFee, buyUnitCost, divNet } from './transactions.js';
import { holdingsAt } from './investedAtDate.js';
import { tStatic } from './i18n.js';

const EPS = 1e-9;
const newId = () => Math.random().toString(36).slice(2, 10);

// XTB.PL i XTB.WA to ta sama spółka (import brokera dopasowuje tak samo).
export function baseSymbol(sym) {
  return String(sym).replace(/\.(WA|PL|US|UK|DE|FR|NL|IT|ES|SE|DK|NO|FI|BE|AT|CH)$/i, '').toUpperCase();
}

// Kwota, o jaką transakcja zmienia gotówkę (CASH: znak w cenie, wpłata +).
// Prowizja idzie z gotówki, dywidenda wpływa po podatku pobranym u źródła.
export function cashAmount(tx) {
  const type = normalizeType(tx.type);
  if (type === 'BUY') return -(txAmount(tx) + txFee(tx));
  if (type === 'SELL') return txAmount(tx) - txFee(tx);
  if (type === 'DIV') return divNet(tx);
  if (type === 'CASH') return Number(tx.price) || 0;
  return 0;
}

// opts.positions — zmienić pozycję (BUY/SELL/SPLIT);
// opts.cash — zmienić gotówkę (BUY/SELL/DIV; CASH zmienia ją zawsze).
// Zwraca { holdings, cash, tx } — tx z dopisanym `effect`.
export function applyTransaction({ holdings = [], cash = {} }, tx, { positions = true, cash: toCash = false } = {}) {
  const type = normalizeType(tx.type);
  const cur = tx.currency || 'PLN';
  // Ostatnia linia obrony dla każdej ścieżki zapisu (formularze, import):
  // ujemna ilość „kupna” zmniejszała pozycję, ujemna cena dopisywała gotówkę.
  if (type === 'BUY' || type === 'SELL') {
    if (!(Number(tx.qty) > 0)) throw new Error(`${tx.symbol}: ${tStatic('err_enter_qty_short')}`);
    if (!(Number(tx.price) >= 0)) throw new Error(`${tx.symbol}: ${tStatic('err_enter_price_short')}`);
  }
  const effect = {};
  let nextHoldings = holdings;
  let nextCash = cash;
  let out = tx;

  if (positions && (type === 'BUY' || type === 'SELL' || type === 'SPLIT')) {
    const h = holdings.find(x => x.symbol === tx.symbol);
    if (h && type !== 'SPLIT' && h.currency && h.currency !== cur) {
      throw new Error(tStatic('err_tx_currency').replace('{symbol}', tx.symbol).replace('{have}', h.currency).replace('{got}', cur));
    }
    if (type === 'BUY') {
      nextHoldings = h
        ? holdings.map(x => x === h ? { ...x, qty: x.qty + tx.qty, avgPrice: weightedAvg(x.qty, x.avgPrice, tx.qty, buyUnitCost(tx)) } : x)
        : [...holdings, { id: newId(), symbol: tx.symbol, qty: tx.qty, avgPrice: buyUnitCost(tx), currency: cur, date: tx.date, name: '' }];
      effect.qty = tx.qty;
    } else if (type === 'SELL') {
      if (!h || tx.qty > h.qty + EPS) throw new Error(tStatic('err_not_enough_shares').replace('{symbol}', tx.symbol).replace('{qty}', h?.qty ?? 0));
      const left = h.qty - tx.qty;
      nextHoldings = left <= EPS ? holdings.filter(x => x !== h) : holdings.map(x => x === h ? { ...x, qty: left } : x);
      effect.qty = -tx.qty;
      if (out.costBasis == null) out = { ...out, costBasis: h.avgPrice };
    } else {
      if (!h) throw new Error(`${tStatic('err_position_missing')} ${tx.symbol}`);
      nextHoldings = holdings.map(x => x === h ? { ...x, qty: x.qty * tx.ratio, avgPrice: x.avgPrice / tx.ratio } : x);
      effect.ratio = tx.ratio;
    }
  }

  if (type === 'CASH' || (toCash && (type === 'BUY' || type === 'SELL' || type === 'DIV'))) {
    let delta = cashAmount(tx);
    // Zakup za więcej, niż jest gotówki, zdejmuje ją do zera (jak dotąd
    // przy dodawaniu pozycji). Zapisana jest faktyczna zmiana.
    if (type === 'BUY') delta = Math.max(delta, -Math.max(0, cash[cur] ?? 0));
    if (delta) {
      nextCash = { ...cash, [cur]: (cash[cur] ?? 0) + delta };
      effect.cash = delta;
    }
  }

  if (Object.keys(effect).length) out = { ...out, effect };
  return { holdings: nextHoldings, cash: nextCash, tx: out };
}

// Cofa `effect` transakcji. Pozycja, którą w międzyczasie usunięto, przy
// cofnięciu zakupu zostaje usunięta; przy cofnięciu sprzedaży wraca po
// koszcie z dnia sprzedaży.
// Pozycja symbolu z historii po usunięciu zakupu `tx` — albo null, gdy historia
// nie zgadza się z pozycją (import stanu, ręczne korekty) i nie jest
// wiarygodna. Rzuca, gdy bez tego zakupu późniejsza sprzedaż przekroczyłaby
// stan: takiej historii nie da się przeliczyć, trzeba najpierw usunąć sprzedaż.
function buyRemovedFromHistory(transactions, tx, h) {
  const before = holdingsAt(transactions).get(tx.symbol);
  const after = holdingsAt(transactions.filter(x => x !== tx)).get(tx.symbol) ?? { qty: 0, avg: 0 };
  if (after.oversold && !before?.oversold) {
    throw new Error(tStatic('err_tx_needed_by_sale').replace('{symbol}', tx.symbol));
  }
  const held = h?.qty ?? 0;
  return before && Math.abs(before.qty - held) <= 1e-6 * Math.max(1, held) ? after : null;
}

// `transactions` (cała historia portfela, razem z `tx`) — przy usuwaniu zakupu
// ilość i średnia liczone są z historii. Dawniej ilość zakupu odejmowano od
// bieżącej pozycji: kupno 10 → sprzedaż 10 → kupno 5 i usunięcie pierwszego
// kupna kasowało pozycję razem z 5 nowymi akcjami.
export function revertTransaction({ holdings = [], cash = {} }, tx, transactions) {
  const e = tx.effect;
  if (!e) return { holdings, cash };
  const cur = tx.currency || 'PLN';
  let nextHoldings = holdings;
  const h = holdings.find(x => x.symbol === tx.symbol);
  const fromHistory = e.qty > 0 && transactions ? buyRemovedFromHistory(transactions, tx, h) : null;

  if (fromHistory && h) {
    nextHoldings = fromHistory.qty <= EPS
      ? holdings.filter(x => x !== h)
      : holdings.map(x => x === h ? { ...x, qty: fromHistory.qty, avgPrice: fromHistory.avg } : x);
  } else if (e.qty > 0 && h) {
    const left = h.qty - e.qty;
    if (left <= EPS) {
      nextHoldings = holdings.filter(x => x !== h);
    } else {
      // Średnia bez tego zakupu; dokładna, o ile pozycja nie zmieniała się
      // w inny sposób niż sprzedażą (sprzedaż średniej nie rusza).
      const avg = (h.qty * h.avgPrice - e.qty * buyUnitCost(tx)) / left;
      nextHoldings = holdings.map(x => x === h ? { ...x, qty: left, avgPrice: avg > 0 ? avg : x.avgPrice } : x);
    }
  } else if (e.qty < 0) {
    nextHoldings = h
      ? holdings.map(x => x === h ? { ...x, qty: x.qty - e.qty } : x)
      : [...holdings, { id: newId(), symbol: tx.symbol, qty: -e.qty, avgPrice: tx.costBasis ?? e.avg ?? tx.price, currency: cur, date: tx.date, name: '' }];
  } else if (e.ratio > 0 && h) {
    nextHoldings = holdings.map(x => x === h ? { ...x, qty: x.qty / e.ratio, avgPrice: x.avgPrice * e.ratio } : x);
  }

  let nextCash = e.cash ? { ...cash, [cur]: (cash[cur] ?? 0) - e.cash } : cash;
  for (const [c, v] of Object.entries(e.other ?? {})) nextCash = { ...nextCash, [c]: (nextCash[c] ?? 0) - v };
  return { holdings: nextHoldings, cash: nextCash };
}

// Pozycje, których ilość nie zgadza się z historią transakcji — zostały po
// zmianach sprzed wspólnego zapisu, ręcznych korektach albo importach.
// Zwraca [{ symbol, history, portfolio, avgPrice, currency }].
export function positionMismatches(transactions = [], holdings = []) {
  const fromHistory = new Map();
  for (const [sym, h] of holdingsAt(transactions)) {
    const k = baseSymbol(sym);
    const prev = fromHistory.get(k);
    fromHistory.set(k, { symbol: prev?.symbol ?? sym, qty: (prev?.qty ?? 0) + h.qty, currency: h.currency });
  }
  const held = new Map();
  for (const h of holdings) {
    const k = baseSymbol(h.symbol);
    const prev = held.get(k);
    held.set(k, { symbol: h.symbol, qty: (prev?.qty ?? 0) + (h.qty ?? 0), avgPrice: h.avgPrice, currency: h.currency });
  }
  const out = [];
  for (const k of new Set([...fromHistory.keys(), ...held.keys()])) {
    const a = fromHistory.get(k)?.qty ?? 0;
    const b = held.get(k)?.qty ?? 0;
    if (Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b))) continue;
    out.push({
      symbol: held.get(k)?.symbol ?? fromHistory.get(k).symbol,
      history: a,
      portfolio: b,
      avgPrice: held.get(k)?.avgPrice ?? null,
      currency: held.get(k)?.currency ?? fromHistory.get(k)?.currency,
    });
  }
  return out.sort((x, y) => x.symbol.localeCompare(y.symbol));
}

// Spółki (baseSymbol), których historia nie zgadza się z pozycją albo sprzedaje
// więcej, niż kupiono (import od połowy). Do stopy rocznej się nie nadają:
// sprzedaż bez zakupu byłaby samym wpływem i zawyżała wynik.
export function incompleteHistory(transactions = [], holdings = []) {
  const out = new Set(positionMismatches(transactions, holdings).map(m => baseSymbol(m.symbol)));
  for (const [sym, h] of holdingsAt(transactions)) if (h.oversold) out.add(baseSymbol(sym));
  return out;
}
