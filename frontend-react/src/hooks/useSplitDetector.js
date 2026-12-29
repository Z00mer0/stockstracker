import { useState, useEffect } from 'react';
import { lsSet } from '../utils/safeStorage.js';
import { authHeader } from '../utils/auth.js';
import { normalizeType } from '../utils/transactions.js';
import { isSplit, splitAdjusted, splitRatio } from '../utils/splits.js';
import { holdingsAt } from '../utils/investedAtDate.js';
import { formatDate } from '../utils/format.js';

const DISMISS_KEY = 'myfund_dismissed_splits';

function getDismissed() {
  try { return new Set(JSON.parse(localStorage.getItem(DISMISS_KEY) || '[]')); }
  catch { return new Set(); }
}

function dismiss(key) {
  const s = getDismissed();
  s.add(key);
  lsSet(DISMISS_KEY, JSON.stringify([...s]));
}

export function splitMessage(a, t, locale) {
  const n = v => (v == null ? '—' : Number(v).toLocaleString(locale, { maximumFractionDigits: 4 }));
  return t('split_alert_msg')
    .replace('{ratio}', a.label).replace('{date}', formatDate(a.date, locale))
    .replace('{qty}', n(a.qty)).replace('{avg}', n(a.avgPrice))
    .replace('{newQty}', n(a.qty * a.ratio)).replace('{newAvg}', n(a.avgPrice / a.ratio))
    .replace(/\{cur\}/g, a.currency ?? '');
}

const shiftYear = iso => `${+iso.slice(0, 4) + 1}${iso.slice(4)}`;

// Splity z /api/splits, które mogą dotyczyć pozycji: jest zakup sprzed daty
// splitu, a split nie został jeszcze zastosowany (brak wpisu SPLIT) ani
// odrzucony („ilość jest już po splicie"). Każdy portfel osobno: w widoku
// „Wszystkie" akcje sprzedane w jednym nie mówią nic o akcjach w drugim.
export function detectSplits(portfolio, transactions, splitsBySymbol, dismissed = new Set()) {
  const found = [];
  for (const pos of portfolio) {
    const sym = pos.symbol, splits = splitsBySymbol?.[sym];
    if (!splits || !(pos.qty > 0)) continue;
    const txs = transactions.filter(t => t.symbol === sym && t._portfolioId === pos._portfolioId);
    for (const split of splits) {
      const key = `${sym}_${split.date}`;
      const ratio = splitRatio(split.numerator, split.denominator);
      if (!ratio || ratio === 1 || dismissed.has(key)) continue;
      // Split z pliku biura zna tylko przedział: po ostatniej transakcji w starych cenach (`after`). Zapisany
      // przy wcześniejszych importach mógł mieć za wczesną datę — ten sam przelicznik w ciągu roku to ten sam split.
      if (txs.some(t => isSplit(t) && (t.date === split.date || (t.after && t.after < split.date && split.date <= shiftYear(t.date) && Math.abs(t.ratio / ratio - 1) < 0.01)))) continue;
      // Akcje trzymane w dniu splitu, liczone w starych jednostkach. Zakup z arkusza pozycji XTB jest już przeliczony (`unitsDate`).
      const before = txs.filter(t => (t.date || '') < split.date && !(t.unitsDate >= split.date)).map(t => ({ ...t, type: normalizeType(t.type) }));
      if (!(holdingsAt(before).get(sym)?.qty > 1e-6)) continue;
      // Pozycja ma już tyle akcji, ile wychodzi z historii po splicie — nie ma czego przeliczać.
      const qtyIn = list => holdingsAt(list.map(t => ({ ...t, type: normalizeType(t.type) }))).get(sym)?.qty ?? 0;
      const near = q => q > 0 && Math.abs(pos.qty / q - 1) < 0.01;
      if (!near(qtyIn(txs)) && near(qtyIn(splitAdjusted([...txs, { type: 'SPLIT', symbol: sym, date: split.date, ratio, _portfolioId: pos._portfolioId }])))) continue;
      found.push({ portfolioId: pos._portfolioId, buys: before.filter(t => t.type === 'BUY' && t.price > 0), key, symbol: sym, date: split.date, label: split.ratio, ratio, qty: pos.qty, avgPrice: pos.avgPrice, currency: pos.currency });
    }
  }
  return found.sort((a, b) => a.date.localeCompare(b.date));
}

// Zakupy sprzed splitu zapisane już w nowych cenach (biuro przeliczyło historię): cena bliższa kursowi z tego dnia
// po splicie niż przed nim. chart: odpowiedź /api/chart — Yahoo podaje w niej kursy przeliczone przez splity.
export function boughtInNewUnits({ buys, ratio }, chart) {
  const r = chart?.chart?.result?.[0], closes = r?.indicators?.quote?.[0]?.close ?? [];
  const days = (r?.timestamp ?? []).map((ts, i) => [new Date(ts * 1000).toISOString().slice(0, 10), closes[i]]).filter(([, c]) => c > 0);
  const known = buys.map(t => [t, days.findLast(([d]) => d <= t.date)?.[1]]);
  return known.length > 0 && known.every(([t, close]) => close && t.currency === r.meta?.currency
    && Math.abs(Math.log(t.price / close)) < Math.abs(Math.log(t.price / close / ratio)));
}

export function useSplitDetector(portfolio, transactions) {
  const [splits, setSplits] = useState({});
  const [charts, setCharts] = useState({});
  const [, setDismissTick] = useState(0); // odrzucenie → nowy render

  const symbols = portfolio.map(p => p.symbol).filter(Boolean);

  useEffect(() => {
    if (!symbols.length) return;
    let cancelled = false;
    const base = import.meta.env.VITE_API_URL ?? '';
    const url = `${base}/api/splits?symbols=${encodeURIComponent(symbols.join(','))}`;
    fetch(url, { headers: authHeader(), signal: AbortSignal.timeout(15000) })
      .then(r => (r.ok ? r.json() : {}))
      .then(data => { if (!cancelled) setSplits(data || {}); })
      .catch(() => {});
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbols.join(',')]);

  const found = detectSplits(portfolio, transactions, splits, getDismissed());
  const toCheck = [...new Set(found.map(a => a.symbol))].join(',');
  useEffect(() => {
    if (!toCheck) return;
    let cancelled = false;
    for (const s of toCheck.split(',')) {
      fetch(`/api/chart?symbol=${encodeURIComponent(s)}&interval=1d&range=5y`, { signal: AbortSignal.timeout(15000) })
        .then(r => (r.ok ? r.json() : null)).catch(() => null)
        .then(d => { if (!cancelled) setCharts(c => ({ ...c, [s]: d })); });
    }
    return () => { cancelled = true; };
  }, [toCheck]);
  // Ostrzeżenie dopiero po sprawdzeniu cen, żeby nie mignęło przy fałszywym tropie.
  const alerts = found.filter(a => a.symbol in charts && !boughtInNewUnits(a, charts[a.symbol]));

  function dismissAlert(key) {
    dismiss(key);
    setDismissTick(n => n + 1);
  }

  return { alerts, dismissAlert };
}
