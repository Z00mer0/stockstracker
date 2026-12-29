// Wpływ importu na portfel: pozycje, gotówka i historia. To samo liczy podgląd
// w oknie importu i zapis (AppContext), więc podgląd nie może obiecać czego innego.
//
// Zasady:
//   • sprzedaż większa niż stan (akcje kupione przed okresem z pliku) nie przerywa
//     importu — zdejmuje, co jest, a spółka trafia na listę `short`;
//   • gotówka na minusie na koniec dnia: najpierw wymiana z innej waluty na koncie,
//     reszta to wpłata, której biuro nie podało (tak samo liczy rebuildHistory.js);
//   • `effect` przy transakcji mówi, co zmieniła — usunięcie cofa dokładnie to.
import { avgAfterSell, weightedAvg } from './weightedAvg.js';
import { baseSymbol, positionMismatches } from './ledger.js';
import { buyUnitCost, divNet, normalizeType, txAmount, txFee } from './transactions.js';
import { normalizeSymbol, QTY_EPS } from './brokerImport.js';
import { mergeBySymbol } from './holdingsImport.js';
import { applyBrokerQuantities, reconcileHoldings } from './brokerReconcile.js';
import { cashBuyPositions, coarseKey, dedupeAgainstExisting, dedupeBatch, isOpeningBuy, txKey } from './brokerDedupe.js';
import { holdingsAt } from './investedAtDate.js';
import { localDate } from './localDate.js';

const CENT = 0.005;
const newId = () => Math.random().toString(36).slice(2, 10);

export const isEmptyPortfolio = ({ holdings = [], cash = {} }) => !holdings.length && Object.values(cash).every(v => Math.abs(v || 0) < CENT);

// Closed Positions: gotówkę zmieniły Cash Operations; zestawienie: stan, nie ruch.
const touchesCash = tx => !tx.fromClosedPosition && !tx.skipCashAdjust && !tx.fromSnapshot;

// PKO.PL i PKO.WA to ta sama spółka; ING.WA (złotówki) i ING z USA — nie.
export function findHolding(holdings, symbol, currency) {
  const exact = holdings.findIndex(h => h.symbol === symbol);
  if (exact >= 0) return exact;
  const same = holdings.findIndex(h => normalizeSymbol(h.symbol) === normalizeSymbol(symbol));
  return same >= 0 ? same : holdings.findIndex(h => h.currency === currency && baseSymbol(h.symbol) === baseSymbol(symbol));
}

/** Pokrywa niedobór waluty `cur`: { waluta: ile zdjęto }, reszta to wpłata. rate(waluta) → zł. */
export function coverShortfall(cash, cur, missing, rate) {
  const taken = {};
  let need = missing * rate(cur);
  for (const other of Object.keys(cash).sort((a, b) => (b === 'PLN') - (a === 'PLN'))) {
    if (other === cur || !(cash[other] > 0) || need <= 1e-9) continue;
    const take = Math.min(need, cash[other] * rate(other));
    taken[other] = take / rate(other);
    cash[other] -= taken[other];
    need -= take;
  }
  return { taken, deposit: Math.max(0, need) / rate(cur) };
}

/** Transakcje na stan portfela, dzień po dniu. rate(waluta, dzień) → zł.
 *  → { holdings, cash, txs (z `effect`), short: [{ symbol, qty }], deposits: { waluta: kwota }, converted } */
export function applyImport({ holdings: start = [], cash: startCash = {} }, txs, rate = () => 1) {
  let holdings = start.map(h => ({ ...h }));
  const cash = { ...startCash }, deposits = {}, short = new Map(), effects = new Map();
  const heldBefore = new Set(start.map(h => normalizeSymbol(h.symbol)));
  let converted = false;

  const days = new Map();
  const later = tx => (tx.type === 'SPLIT' ? 0 : 1);      // transakcje z dnia splitu są już w nowych jednostkach
  for (const tx of [...txs].sort((a, b) => (a.date || '').localeCompare(b.date || '') || later(a) - later(b))) {
    if (!days.has(tx.date)) days.set(tx.date, []);
    days.get(tx.date).push(tx);
  }

  for (const [day, list] of days) {
    const moved = new Map();       // tx → { waluta: zmiana gotówki }
    const move = (tx, cur, v) => {
      if (!v) return;
      const m = moved.get(tx) ?? {};
      m[cur] = (m[cur] ?? 0) + v;
      moved.set(tx, m);
      cash[cur] = (cash[cur] ?? 0) + v;
    };
    const effect = (tx, e) => effects.set(tx, { ...effects.get(tx), ...e });

    const sell = (tx, last) => {
      const i = findHolding(holdings, tx.symbol, tx.currency || 'PLN');
      const have = i >= 0 ? holdings[i].qty : 0;
      if (have + QTY_EPS < tx.qty && !last) return false;       // zakup z tego samego dnia może stać niżej w pliku
      const qty = Math.min(tx.qty, have);
      if (tx.qty - qty > QTY_EPS) short.set(tx.symbol, (short.get(tx.symbol) ?? 0) + tx.qty - qty);
      if (i >= 0) {
        effect(tx, { qty: -qty, avg: holdings[i].avgPrice });
        holdings = have - qty <= QTY_EPS ? holdings.filter((_, k) => k !== i) : holdings.map((h, k) => (k === i ? { ...h, qty: have - qty, avgPrice: avgAfterSell(have, h.avgPrice, tx) } : h));
      }
      if (touchesCash(tx)) move(tx, tx.cashAmount != null ? tx.cashCurrency : tx.currency || 'PLN', tx.cashAmount ?? txAmount(tx) - txFee(tx));
      return true;
    };

    const later = [];
    for (const tx of list) {
      const type = normalizeType(tx.type), cur = tx.currency || 'PLN';
      if (tx.kind === 'cfd' && type !== 'CASH') continue;       // wynik CFD jest w gotówce, akcji nie ma
      if (type === 'CASH') { if (!tx.fromSnapshot) move(tx, cur, Number(tx.price) || 0); continue; }
      if (type === 'DIV') { if (!tx.fromSnapshot) move(tx, cur, divNet(tx)); continue; }
      const i = findHolding(holdings, tx.symbol, cur);
      if (type === 'SPLIT') {
        if (i < 0 || !(tx.ratio > 0)) continue;
        holdings = holdings.map((h, k) => (k === i ? { ...h, qty: h.qty * tx.ratio, avgPrice: h.avgPrice / tx.ratio } : h));
        effect(tx, { ratio: tx.ratio });
        continue;
      }
      if (!(tx.qty > 0) || !(tx.price >= 0)) continue;
      if (type === 'SELL') { if (!sell(tx, false)) later.push(tx); continue; }
      if (type !== 'BUY') continue;
      // Zakup z Closed Positions spółki, która była w portfelu przed importem: te akcje już w nim są.
      if (tx.fromClosedPosition && heldBefore.has(normalizeSymbol(tx.symbol))) continue;
      if (i < 0) {
        holdings = [...holdings, { id: newId(), symbol: tx.symbol, qty: tx.qty, avgPrice: buyUnitCost(tx), currency: cur, date: tx.date, name: '' }];
      } else {
        const h = holdings[i];
        const unit = h.currency && h.currency !== cur ? buyUnitCost(tx) * rate(cur, day) / rate(h.currency, day) : buyUnitCost(tx);
        holdings = holdings.map((x, k) => (k !== i ? x
          : tx.fromSnapshot ? { ...x, symbol: tx.symbol, qty: tx.qty, avgPrice: tx.price, currency: cur }      // zestawienie to stan, nie zakup
            : { ...x, qty: x.qty + tx.qty, avgPrice: weightedAvg(x.qty, x.avgPrice, tx.qty, unit) }));
      }
      if (!tx.fromSnapshot) effect(tx, { qty: tx.qty });
      if (touchesCash(tx)) move(tx, tx.cashAmount != null ? tx.cashCurrency : cur, tx.cashAmount ?? -(txAmount(tx) + txFee(tx)));
    }
    for (const tx of later) sell(tx, true);

    for (const cur of Object.keys(cash)) {
      const floor = Math.min(0, startCash[cur] ?? 0);        // minus, który był przed importem, zostaje
      let missing = floor - cash[cur];
      if (!(missing > 1e-9)) continue;
      cash[cur] = floor;
      const { taken, deposit } = coverShortfall(cash, cur, missing, c => rate(c, day));
      if (Object.keys(taken).length) converted = true;
      if (deposit > CENT) deposits[cur] = (deposits[cur] ?? 0) + deposit;
      // Kto wyciągnął gotówkę na minus — od ostatniej transakcji dnia.
      const whole = missing;
      for (const tx of [...list].reverse()) {
        const m = moved.get(tx);
        if (!(m?.[cur] < 0) || missing <= 1e-9) continue;
        const part = Math.min(-m[cur], missing);
        m[cur] += part;
        for (const [o, v] of Object.entries(taken)) m[o] = (m[o] ?? 0) - v * part / whole;
        missing -= part;
      }
    }
    for (const [tx, m] of moved) {
      const own = tx.currency || 'PLN', rest = Object.entries(m).filter(([c, v]) => c !== own && Math.abs(v) > 1e-9);
      effect(tx, { ...(Math.abs(m[own] ?? 0) > 1e-9 ? { cash: m[own] } : {}), ...(rest.length ? { other: Object.fromEntries(rest) } : {}) });
    }
  }

  for (const c of Object.keys(cash)) {
    if (Math.abs(cash[c]) < 1e-6 && !(c in startCash)) delete cash[c];
    else cash[c] = Math.round(cash[c] * 1e6) / 1e6;
  }
  return {
    holdings, cash, deposits, converted,
    txs: txs.map(({ effect: _old, ...tx }, i) => { const e = effects.get(txs[i]); return e && Object.keys(e).length ? { ...tx, effect: e } : tx; }),
    short: [...short].map(([symbol, qty]) => ({ symbol, qty })),
  };
}

// Zakup z arkusza pozycji, zapisany już po splicie, w jednostkach z dnia zakupu — jak reszta historii.
function oldUnits(tx, splits) {
  const f = splits.filter(s => s.symbol === tx.symbol && tx.date < s.date && tx.unitsDate >= s.date).reduce((m, s) => m * s.ratio, 1);
  return f === 1 ? tx : { ...tx, qty: tx.qty / f, price: tx.price * f, unitsDate: undefined };
}

/** Splity widoczne w pliku z XTB: Cash Operations podają zakup w jednostkach z tamtego dnia (0,05 szt. po 864,90),
 *  arkusze pozycji — po splicie (0,4 szt. po 108,11). txs — transakcje ze wszystkich arkuszy, przed usunięciem powtórek. */
export function xtbSplits(txs, lots) {
  const buys = txs.filter(t => t.type === 'BUY' && t.position && !t.fromClosedPosition), byPosition = new Map(buys.map(t => [t.position, t]));
  const found = new Map();
  const rows = [...txs.filter(t => t.type === 'BUY' && t.fromClosedPosition && t.unitsDate), ...lots.map(l => ({ ...l, price: l.avgPrice, unitsDate: '9999' }))];
  for (const r of rows) {
    const bought = byPosition.get(r.position);
    if (!bought || bought.symbol !== r.symbol || !(r.price >= 1)) continue;
    const x = bought.price / r.price, ratio = [Math.round(x), 1 / Math.round(1 / x), Math.round(x * 2) / 2].find(k => k > 0 && Number.isFinite(k) && Math.abs(x / k - 1) < 0.01);
    if (!ratio || ratio === 1) continue;
    const s = found.get(r.symbol) ?? { ratio, before: '', until: '9999', ratios: new Set(), positions: new Set() };
    s.ratios.add(ratio); s.positions.add(r.position);
    if (bought.date > s.before) { s.before = bought.date; s.position = r.position; }
    if (r.unitsDate < s.until) s.until = r.unitsDate;
    found.set(r.symbol, s);
  }
  // Dniem splitu jest pierwszy dzień z transakcją w nowych cenach. XTB handluje też w nocy, więc tego dnia bywają
  // jeszcze transakcje w starych — poznajemy je po cenie i oddajemy w `old` do przeliczenia.
  const out = [];
  for (const [symbol, s] of found) {
    if (s.ratios.size !== 1) continue;
    const own = txs.filter(t => t.symbol === symbol && ['BUY', 'SELL'].includes(t.type) && !t.fromClosedPosition && t.kind !== 'cfd' && t.price > 0).sort((a, b) => a.date.localeCompare(b.date));
    // Zakup, którego arkusz nie przeliczył, choć zamknięto go już po splicie, był w nowych jednostkach.
    const later = new Set(rows.filter(r => r.symbol === symbol && r.unitsDate > s.until).map(r => r.position));
    let price = byPosition.get(s.position).price, date = s.until;
    const inOld = [];
    for (const t of own) {
      if (t.date > date) break;
      const near = p => Math.abs(Math.log(t.price / p));
      if (t.date >= s.before && ((t.type === 'BUY' && later.has(t.position) && !s.positions.has(t.position)) || near(price / s.ratio) < near(price))) { date = t.date; continue; }
      if (t.date >= s.before) price = t.price;
      inOld.push(t);
    }
    const split = (day, old) => ({
      old: new Map(old.map(t => [t, s.ratio])),
      split: { id: newId(), type: 'SPLIT', symbol, qty: null, price: null, ratio: s.ratio, currency: own[0].currency, date: day === '9999' ? localDate() : day, after: own.filter(t => t.date < day && t.date <= s.before).at(-1)?.date ?? s.before, note: '' },
    });
    const best = split(date, inOld.filter(t => t.date >= date));
    best.split.after = inOld.filter(t => t.date < best.split.date).at(-1)?.date ?? '';
    // Gdy ilości się z tym nie zgodzą: inne możliwe dni, od najbliższych (combineSheets wybiera).
    const far = d => Math.abs(Date.parse(d) - Date.parse(best.split.date));
    const nextBuy = own.find(t => t.type === 'BUY' && t.date > s.before)?.date;
    const others = [...new Set([...(nextBuy ? [nextBuy] : []), ...[...own.map(t => t.date), ...(s.until === '9999' ? [] : [s.until])].sort((a, b) => far(a) - far(b))])].filter(d => d !== best.split.date).slice(0, 400);
    out.push([best, ...others.map(d => split(d, []))]);
  }
  return out;
}

/** Podział zapisany przez XTB jako przeksięgowanie, bez operacji gotówkowych: stare pozycje zamknięte po cenie zakupu
 *  („STC Transfer Out”), a nowe otwarte tego samego dnia po cenie po podziale („Corr split”). Netflix 11.2025: 0,1092 szt. po 1120
 *  → 1,092 po 112. Zamiast sprzedaży i zakupu, których nie było, zostają stare zakupy i podział.
 *  → { lists bez tych wierszy, splits, moved: nowe pozycje (ich ceny są kosztem późniejszych sprzedaży) } */
function rebooked(lists, lots) {
  if (!lists.some(l => l.some(t => t.transferOut))) return { lists, splits: [], moved: [] };
  const all = dedupeBatch(lists), paid = cashBuyPositions(all), splits = [], moved = [], outIds = new Set(), inIds = new Set();
  const sum = list => list.reduce((s, t) => s + t.qty, 0);
  for (const symbol of new Set(all.filter(t => t.transferOut).map(t => t.symbol))) {
    const own = all.filter(t => t.symbol === symbol), out = own.filter(t => t.transferOut), day = out.map(t => t.date).sort().at(-1);
    const isNew = t => t.symbol === symbol && t.position && !paid.has(t.position) && t.date >= day && Date.parse(t.date) - Date.parse(day) <= 3 * 864e5;
    // Nowa pozycja bywa częściowo zamknięta, a częściowo nadal otwarta.
    const into = [...own.filter(t => t.type === 'BUY' && t.fromClosedPosition && isNew(t)), ...lots.filter(isNew).map(l => ({ ...l, price: l.avgPrice }))];
    if (!into.length) continue;                      // akcje naprawdę przeniesione gdzie indziej
    const x = sum(into) / sum(out), nice = [Math.round(x), 1 / Math.round(1 / x), Math.round(x * 2) / 2].find(k => k > 0 && Math.abs(sum(out) * k - sum(into)) <= QTY_EPS);
    const date = into.map(t => t.date).sort()[0];
    moved.push(...into);
    out.forEach(t => outIds.add(t.position));
    into.forEach(t => inIds.add(t.position));
    splits.push({
      id: newId(), type: 'SPLIT', symbol, qty: null, price: null, ratio: nice ?? x, currency: into[0].currency, date, note: '',
      after: own.filter(t => t.date < date).map(t => t.date).sort().at(-1) ?? '', rebooked: [...new Set([...out.map(t => t.brokerPositionId), ...into.map(t => t.position)])],
    });
  }
  const sheet = list => list.filter(t => !(t.transferOut && outIds.has(t.position)) && !(t.fromClosedPosition && t.type === 'BUY' && inIds.has(t.position)))
    // Stary zakup znany tylko z arkusza zamkniętych jest w jednostkach sprzed podziału.
    .map(t => (t.fromClosedPosition && t.type === 'BUY' && outIds.has(t.position) ? { ...t, unitsDate: undefined } : t));
  return { splits, moved, lists: lists.map(sheet) };
}

/** Gotówka za ułamki akcji przy splicie („Fractional shares”) to sprzedaż: ilość i cenę zna arkusz zamkniętych, kwotę — gotówkowy.
 *  Bez arkusza zamkniętych zostaje sam ruch gotówki. */
function payoutSales(lists) {
  if (!lists.some(l => l.some(t => t.payout))) return lists;
  const key = (position, date) => `${position}|${date}`;
  const closed = new Map(lists.flat().filter(t => t.fromClosedPosition && t.type === 'SELL' && t.position && t.kind !== 'cfd').map(t => [key(t.position, t.date), t]));
  return lists.map(list => list.map(({ payout, ...t }) => {
    const c = payout && closed.get(key(payout, t.date));
    return c ? { id: t.id, type: 'SELL', symbol: c.symbol, qty: c.qty, price: c.price, currency: c.currency, date: t.date, note: t.note, brokerPositionId: t.brokerPositionId, position: payout, cashAmount: t.price, cashCurrency: t.currency } : t;
  }));
}

/** Arkusze i pliki jednego importu → transakcje bez powtórek, razem ze splitami. lists: [[transakcje arkusza]]. */
export function combineSheets(sheets, lots = []) {
  const { lists, splits: booked, moved } = rebooked(payoutSales(sheets), lots);
  const all = dedupeBatch(lists);
  const build = (txs, picked) => {
    const old = new Map(picked.flatMap(p => [...p.old]));
    return openingBuys(txs.map(t => (old.has(t) ? { ...t, qty: t.qty * old.get(t), price: t.price / old.get(t) } : t)))
      .map(t => (t.skipCashAdjust && t.unitsDate ? oldUnits(t, picked.map(p => p.split)) : t));
  };
  const picked = xtbSplits(lists.flat(), lots).map(options => {
    const { symbol } = options[0].split, own = all.filter(t => t.symbol === symbol), held = lots.filter(l => l.symbol === symbol);
    return options.find(o => agrees([o.split, ...build(own, [o])], held)) ?? options[0];
  });
  const splits = [...booked, ...picked.map(p => p.split)];
  return [...splits, ...lotCosts(build(all, picked), lots, splits, moved)];
}

// Czy z historii jednej spółki wychodzi tyle akcji, ile jest w arkuszu otwartych pozycji, bez sprzedaży na minusie.
function agrees(txs, held) {
  const [h] = holdingsAt(txs).values(), opened = cashBuyPositions(txs);
  const before = held.filter(l => l.position && !opened.has(l.position)).reduce((s, l) => s + l.qty, 0);
  const total = held.reduce((s, l) => s + l.qty, 0);
  return !h?.oversold && (!held.length || Math.abs((h?.qty ?? 0) + before - total) <= 1e-6 * Math.max(1, total));
}

function lotCosts(txs, lots, splits, moved = []) {
  // Każda sprzedaż w XTB zamyka konkretny zakup: koszt bierzemy z niego (w jednostkach z dnia sprzedaży),
  // a nie ze średniej, więc wynik zamkniętych i otwartych pozycji jest taki sam jak w XTB.
  const bought = new Map([...lots.map(l => ({ ...l, price: l.avgPrice, unitsDate: localDate() })).map(l => oldUnits(l, splits)), ...moved, ...txs.filter(t => t.type === 'BUY' && t.position && t.kind !== 'cfd')].map(t => [t.position, t]));
  return txs.map(t => {
    const b = t.type === 'SELL' && t.position && !t.fromClosedPosition && bought.get(t.position);
    if (!b || b.symbol !== t.symbol) return t;
    return { ...t, costBasis: b.price / splits.filter(s => s.symbol === t.symbol && b.date < s.date && s.date <= t.date).reduce((m, s) => m * s.ratio, 1) };
  });
}

// Zakup z Closed Positions, którego sprzedaż jest w Cash Operations, to zwykły zakup sprzed
// okresu eksportu: bez niego historia sprzedawałaby akcje, których nie kupiono.
export function openingBuys(txs) {
  const sells = new Map(), k = t => (t.position ? `#${t.position}|` : `${normalizeSymbol(t.symbol)}|`) + Number(t.qty).toFixed(4);
  for (const t of txs) if (t.fromClosedPosition && t.type === 'SELL') sells.set(k(t), (sells.get(k(t)) ?? 0) + 1);
  return txs.map(t => {
    if (!t.fromClosedPosition || t.type !== 'BUY' || t.kind === 'cfd') return t;
    if (sells.get(k(t)) > 0) { sells.set(k(t), sells.get(k(t)) - 1); return t; }
    const { fromClosedPosition: _closed, ...rest } = t;
    return { ...rest, skipCashAdjust: true, closedOn: t.unitsDate };
  });
}

const lotTx = lot => ({
  id: newId(), type: 'BUY', symbol: lot.symbol, qty: lot.qty, price: lot.avgPrice, currency: lot.currency, date: lot.date, note: '', skipCashAdjust: true,
  ...(lot.position ? { position: lot.position, brokerPositionId: lot.position, unitsDate: localDate() } : {}),
});

// Otwarte pozycje kupione przed okresem eksportu: arkusz Open Positions zna ich datę i cenę.
function lotsBeforeHistory(diffs, lots, known) {
  const seen = new Set(known.map(coarseKey)), opened = cashBuyPositions(known), out = [];
  const numbered = known.some(t => t.position && !t.skipCashAdjust && !t.fromClosedPosition);      // operacje gotówkowe też mają numery pozycji
  for (const d of diffs) {
    if (!(d.diff > QTY_EPS)) continue;
    const extra = lots.filter(l => normalizeSymbol(l.symbol) === normalizeSymbol(d.symbol)).map(lotTx).filter(t => (t.position && numbered ? !opened.has(t.position) : !seen.has(coarseKey(t))));
    if (extra.length && extra.reduce((s, t) => s + t.qty, 0) <= d.diff + QTY_EPS) out.push(...extra);
  }
  return out;
}

/** Portfel po imporcie.
 *  incoming — nowe transakcje (bez powtórek), lots — otwarte pozycje z pliku ({ symbol, qty, avgPrice, currency, date }),
 *  apply — zmienić pozycje i gotówkę (inaczej sama historia), positionsOnly — plik podaje stan, nie historię,
 *  replace — przy positionsOnly: portfel ma być taki jak plik, importId — znacznik do cofnięcia. */
export function planImport({ transactions = [], holdings = [], cash = {} }, { incoming = [], lots = [], apply = true, positionsOnly = false, replace = false, rewrite = false, importId, rate } = {}) {
  const tag = list => (importId ? list.map(t => ({ ...t, importId })) : list);
  const none = { short: [], deposits: {}, converted: false, diffs: null, since: '' };
  if (rewrite) {
    // Cała historia i pozycje z pliku; etykiety transakcji oraz nazwy i ustawienia pozycji zostają.
    const labels = new Map(transactions.filter(t => t.labels?.length).flatMap(t => [[t.brokerPositionId, t.labels], [txKey(t), t.labels]]));
    const r = planImport({}, { incoming: incoming.map(t => { const l = labels.get(t.brokerPositionId || txKey(t)) ?? labels.get(txKey(t)); return l ? { ...t, labels: l } : t; }), lots, importId, rate });
    const kept = r.holdings.map(h => { const i = findHolding(holdings, h.symbol, h.currency); return i < 0 ? h : { ...holdings[i], symbol: h.symbol, qty: h.qty, avgPrice: h.avgPrice, currency: h.currency, date: h.date }; });
    return { ...r, holdings: kept, replaced: transactions, rewritten: true };
  }
  if (positionsOnly) {
    const target = mergeBySymbol(lots), added = [];
    const history = holdingsAt(transactions);
    for (const p of target) {
      const buys = dedupeAgainstExisting(lots.filter(l => l.symbol === p.symbol).map(lotTx), transactions);
      const known = [...history].filter(([s]) => normalizeSymbol(s) === normalizeSymbol(p.symbol)).reduce((s, [, h]) => s + h.qty, 0);
      if (Math.abs(known + buys.reduce((s, t) => s + t.qty, 0) - p.qty) <= QTY_EPS) added.push(...buys);
    }
    const next = target.map(p => { const i = findHolding(holdings, p.symbol, p.currency); return i >= 0 ? { ...holdings[i], symbol: p.symbol, qty: p.qty, avgPrice: p.avgPrice, currency: p.currency } : { ...p }; });
    const others = replace ? [] : holdings.filter(h => !target.some(p => findHolding([h], p.symbol, p.currency) === 0));
    return { ...none, holdings: [...others, ...next], cash, transactions: [...transactions, ...tag(added)], added: added.length };
  }

  // Starsza historia tego samego konta: prawdziwy zakup zastępuje partię, którą wcześniejszy plik znał tylko
  // z arkusza pozycji (`replaced` — do cofnięcia importu). Razem liczymy je od początku, tak jak z jednego pliku.
  const bought = cashBuyPositions(incoming);
  const newSplits = incoming.filter(t => t.type === 'SPLIT');
  const restated = transactions.filter(t => isOpeningBuy(t) && !bought.has(t.position) && t.unitsDate && oldUnits(t, newSplits) !== t);      // partia w jednostkach po splicie, którego tamten plik nie znał
  // Wcześniejsza wersja zapisała przeksięgowanie przy podziale jako zakup i sprzedaż.
  const booked = new Set(newSplits.flatMap(s => s.rebooked ?? []));
  const replaced = [...transactions.filter(t => (isOpeningBuy(t) && bought.has(t.position)) || (booked.has(t.brokerPositionId) && (isOpeningBuy(t) || t.fromClosedPosition))), ...restated];
  const last = transactions.reduce((m, t) => (t.date > m ? t.date : m), '');
  // Dawny split i nieznana dotąd część starej pozycji też tylko razem z historią: dzisiejsze ilości już je uwzględniają.
  if (replaced.length || (!isEmptyPortfolio({ holdings, cash }) && incoming.some(t => (t.type === 'SPLIT' || (isOpeningBuy(t) && transactions.some(x => x.position))) && t.date <= last))) {
    const rest = [...transactions.filter(t => !replaced.includes(t)), ...tag(restated.map(t => oldUnits(t, newSplits)))];
    // Portfel zmieniany też ręcznie: pozycje i gotówka już się zgadzają, uzupełniamy samą historię.
    if (!apply || !transactions.every(t => t.importId)) return { ...none, holdings, cash, transactions: [...rest, ...tag(incoming)], added: incoming.length, replaced };
    const costs = lotCosts([...rest, ...incoming], lots, [...rest, ...incoming].filter(t => t.type === 'SPLIT'));
    const r = planImport({ transactions: costs.slice(0, rest.length) }, { incoming: costs.slice(rest.length), lots, importId, rate });
    // Bez pełnej historii nie wiadomo, ile gotówki było na początku — kwota poprawiona ręcznie zostaje.
    const before = applyImport({}, transactions, rate).cash;
    const corrected = [...new Set([...Object.keys(before), ...Object.keys(cash)])].some(c => Math.abs((before[c] ?? 0) - (cash[c] ?? 0)) >= CENT);
    return { ...r, ...(corrected && r.since && incoming.every(t => t.date <= last) ? { cash } : {}), replaced };
  }
  if (!apply) return { ...none, holdings, cash, transactions: [...transactions, ...tag(incoming)], added: incoming.length };

  // Pusty portfel liczymy z całej historii, także z tej dopisanej wcześniej bez pozycji.
  const fresh = isEmptyPortfolio({ holdings, cash });
  const run = extra => {
    const r = applyImport({ holdings, cash }, [...(fresh ? transactions : []), ...tag([...incoming, ...extra])], rate);
    return { ...r, transactions: fresh ? r.txs : [...transactions, ...r.txs] };
  };
  let r = run([]), diffs = null, extra = [];
  const splits = incoming.filter(t => t.type === 'SPLIT');
  if (lots.length) {
    const broker = mergeBySymbol(lots);
    extra = lotsBeforeHistory(reconcileHoldings(r.holdings, broker), lots, [...transactions, ...incoming]);
    extra = extra.map(t => oldUnits(t, splits));
    if (extra.length) r = run(extra);
    diffs = reconcileHoldings(r.holdings, broker);
    if (fresh && diffs.length) r = { ...r, holdings: applyBrokerQuantities(r.holdings, diffs) };
  }
  // Pozycje sprzed okresu z pliku: ile było wtedy gotówki, plik nie mówi.
  const since = [...incoming, ...extra].some(t => t.skipCashAdjust && t.type === 'BUY') ? incoming.filter(t => !t.skipCashAdjust && !t.fromClosedPosition).reduce((m, t) => (!m || t.date < m ? t.date : m), '') : '';
  return { ...r, diffs, since, added: incoming.length + extra.length };
}

/** Czy plik z XTB może zastąpić całą historię portfela, i co by wtedy zniknęło. null — to nie taki plik.
 *  Historia wczytana starszą wersją aplikacji nie ma numerów pozycji: dogranie pliku poprawia pozycje, ale nie jej.
 *  → { legacy, covers, from (najstarszy wpis z biura), outside: [transakcje spoza pliku], gone: [pozycje, których plik nie zna] } */
export function rewriteInfo({ transactions = [], holdings = [] }, batch, lots) {
  const cashOps = t => !t.fromClosedPosition && !t.skipCashAdjust && !t.fromSnapshot && t.type !== 'SPLIT';
  if (!holdings.length || !lots.length || !batch.some(t => t.position && cashOps(t))) return null;
  const oldest = list => list.reduce((m, t) => (!m || t.date < m ? t.date : m), '');
  const broker = transactions.filter(t => t.brokerPositionId && cashOps(t));
  // Sprzedaż znana dotąd tylko z arkusza zamkniętych, a plik ma jej gotówkę: starsza wersja pomijała wypłaty za ułamki akcji.
  const sales = list => new Set(list.filter(t => t.type === 'SELL' && t.position && cashOps(t)).map(t => t.position));
  const paid = sales(batch), had = sales(transactions);
  const ids = new Set(batch.map(t => t.brokerPositionId).filter(Boolean)), keys = new Set(batch.map(txKey)), symbols = new Set([...batch, ...lots].map(t => normalizeSymbol(t.symbol ?? '')));
  // Odsetki, opłaty i dywidendy z biura mają numer; starsza wersja zapisywała niektóre inaczej (np. cofnięte dywidendy).
  const outside = transactions.filter(t => cashOps(t) && !ids.has(t.brokerPositionId) && !keys.has(txKey(t)) && (['BUY', 'SELL'].includes(t.type) || !(t.brokerPositionId || (t.importId && t.kind))));
  return {
    legacy: broker.some(t => ['BUY', 'SELL'].includes(t.type) && ids.has(t.brokerPositionId) && !t.position)
      || transactions.some(t => t.fromClosedPosition && t.type === 'SELL' && t.position && paid.has(t.position) && !had.has(t.position)),
    covers: broker.length > 0 && oldest(batch.filter(cashOps)) <= oldest(broker), from: oldest(broker), outside,
    gone: holdings.filter(h => !symbols.has(normalizeSymbol(h.symbol))).map(h => h.symbol),
  };
}

/** Czy import ma domyślnie zmienić pozycje. Pusty portfel — tak. Kolejny wyciąg (historia zgodna
 *  z portfelem albo same transakcje późniejsze od zapisanych) — tak. Pozycje wpisane ręcznie, a plik je właśnie objaśnia — nie, weszłyby drugi raz. */
export function suggestApply({ transactions = [], holdings = [], cash = {} }, incoming) {
  if (isEmptyPortfolio({ holdings, cash })) return true;
  const off = positionMismatches(transactions, holdings);
  const last = transactions.reduce((m, t) => ((t.date ?? '') > m ? t.date : m), '');
  if (transactions.length && (!off.length || incoming.every(t => t.date >= last))) return true;
  const touched = new Set(incoming.filter(t => t.symbol && t.type !== 'DIV').map(t => baseSymbol(t.symbol)));
  const count = list => list.filter(m => touched.has(baseSymbol(m.symbol))).length;
  return count(off) < count(positionMismatches([...transactions, ...incoming], holdings));
}

const quantities = ({ holdings = [], cash = {} }) => ({ holdings: Object.fromEntries(holdings.map(h => [h.symbol, h.qty])), cash });

/** Zapis potrzebny do cofnięcia importu: stan sprzed niego i skrót stanu po nim. */
export function undoPoint(before, after) {
  const redone = (after.replaced && !after.rewritten) || (isEmptyPortfolio(before) && before.transactions?.length > 0);      // stara historia też dostała `effect`
  return {
    holdings: before.holdings, cash: before.cash, after: quantities(after),
    ...(redone ? { effects: Object.fromEntries(before.transactions.map(t => [t.id, t.effect ?? null])) } : {}),
    ...(after.replaced ? { replaced: after.replaced } : {}),
  };
}

/** Czy po imporcie zmieniły się pozycje albo gotówka — cofnięcie skasuje też te zmiany. */
export function changedSinceImport(point, state) {
  if (!point?.after) return false;
  const now = quantities(state), same = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].every(k => Math.abs((a[k] ?? 0) - (b[k] ?? 0)) < CENT);
  return !same(now.holdings, point.after.holdings) || !same(now.cash, point.after.cash);
}
