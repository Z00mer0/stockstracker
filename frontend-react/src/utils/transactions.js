// Wspólne drobiazgi dla list transakcji.

// Typ transakcji w jednej postaci. Część danych (import brokera) ma
// „DIVIDEND" zamiast „DIV" albo małe litery — filtr „Dywidendy" i suma
// dywidend z 30 dni ich nie widziały, choć Portfel liczył je poprawnie.
export function normalizeType(type) {
  const up = String(type ?? '').toUpperCase();
  return up === 'DIVIDEND' ? 'DIV' : up;
}

// CFD i opcje z importu: kurs razy ilość kontraktów to nie zapłacona kwota,
// a jedyny pieniądz w takiej parze to wynik zamknięcia (`overridePL` przy SELL).
export const isCfd = tx => tx?.kind === 'cfd';

// Kwota transakcji w jej własnej walucie (CASH nie ma ilości).
export const txAmount = tx => (tx.qty ?? 1) * (tx.price ?? 0);

// Kwota do pokazania na liście: przy CFD wynik zamknięcia, a otwarcie bez kwoty (null).
export const txShown = tx => (isCfd(tx) && normalizeType(tx.type) !== 'CASH' ? tx.overridePL ?? null : txAmount(tx));

// Prowizja kupna/sprzedaży (tx.fee) — łącznie, w walucie transakcji.
export const txFee = tx => Number(tx.fee) || 0;

// Koszt jednej akcji z zakupu razem z prowizją — z tego liczy się średnia
// cena pozycji, a więc i wynik sprzedaży.
export const buyUnitCost = tx => (tx.price ?? 0) + (tx.qty > 0 ? txFee(tx) / tx.qty : 0);

// Podatek pobrany od dywidendy (tx.tax) — łącznie, w walucie dywidendy.
export const divNet = tx => txAmount(tx) - (Number(tx.tax) || 0);

// Sumy kupna / sprzedaży / dywidend / gotówki z ostatnich 30 dni w walucie
// wyświetlania. Wcześniej kwoty w różnych walutach były dodawane wprost
// i podpisane walutą wyświetlania — zakup za 1110 $ liczył się jako 1110 zł.
export function last30Totals(transactions, fxRates, displayCurrency, now = new Date()) {
  const cutoff = new Date(now.getTime() - 30 * 24 * 3600 * 1000);
  const toDisp = fxRates[displayCurrency] ?? 1;
  const totals = { BUY: 0, SELL: 0, DIV: 0, CASH: 0 };
  for (const tx of transactions) {
    if (!(new Date(tx.date) >= cutoff)) continue;
    const type = normalizeType(tx.type);
    if (!(type in totals) || (isCfd(tx) && type !== 'CASH')) continue;
    totals[type] += txAmount(tx) * (fxRates[tx.currency] ?? 1) / toDisp;
  }
  return { buy: totals.BUY, sell: totals.SELL, div: totals.DIV, cash: totals.CASH };
}

// Dywidendy zebrane według spółek, od największej sumy: [{ symbol, name, rows (od najnowszej), gross, net, currency, value }].
// Kwoty w walucie wypłat; przy różnych walutach (currency: null) w walucie wyświetlania po dzisiejszym kursie. value — zawsze w niej.
export function groupDividends(dividends, fxRates, displayCurrency) {
  const groups = new Map(), rate = tx => (fxRates[tx.currency] ?? 1) / (fxRates[displayCurrency] ?? 1);
  for (const tx of dividends) {
    const key = tx.symbol || '—';
    if (!groups.has(key)) groups.set(key, { symbol: key, rows: [] });
    groups.get(key).rows.push(tx);
  }
  return [...groups.values()].map(g => {
    const same = g.rows.every(tx => tx.currency === g.rows[0].currency), sum = f => g.rows.reduce((s, tx) => s + f(tx), 0);
    return {
      ...g,
      name: g.rows.find(tx => tx.name && tx.name !== g.symbol)?.name ?? '',
      rows: [...g.rows].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')),
      currency: same ? g.rows[0].currency : null,
      gross: sum(tx => txAmount(tx) * (same ? 1 : rate(tx))),
      net: sum(tx => divNet(tx) * (same ? 1 : rate(tx))),
      value: sum(tx => txAmount(tx) * rate(tx)),
    };
  }).sort((a, b) => b.value - a.value);
}

// Ruch gotówki, który jest wynikiem, a nie wpłatą albo wypłatą: odsetki, opłaty, podatek, korekta biura.
// Bez 'cfd': wynik CFD niosą już zamknięte pozycje (`overridePL`), razem ze swapem.
const RESULT_KINDS = new Set(['interest', 'fee', 'tax', 'correction']);
export const cashResult = tx => (normalizeType(tx.type) === 'CASH' && RESULT_KINDS.has(tx.kind) ? Number(tx.price) || 0 : 0);

// Kupna i sprzedaże w kolejności, w jakiej liczy je portfel (utils/importApply.js): dniami, a w obrębie dnia tak,
// jak są zapisane. Sprzedaż bez pokrycia czeka na zakup z tego samego dnia — biura podają je w różnej kolejności.
// Jedna kolejność dla wszystkich wyliczeń: inaczej suma źródeł zysku różniła się od zysku portfela o kilka złotych.
export function tradeOrder(trades) {
  const held = new Map(), out = [];
  let waiting = [], day = null;
  const key = t => `${t._portfolioId ?? ''}|${t.symbol}`;
  const apply = t => {
    const have = held.get(key(t)) ?? 0;
    held.set(key(t), normalizeType(t.type) === 'BUY' ? (t.fromSnapshot ? t.qty : have + t.qty) : Math.max(0, have - t.qty));
    out.push(t);
  };
  for (const t of [...trades].sort((a, b) => (a.date || '').localeCompare(b.date || ''))) {
    if (t.date !== day) { waiting.forEach(apply); waiting = []; day = t.date; }
    if (normalizeType(t.type) === 'SELL' && (held.get(key(t)) ?? 0) + 1e-6 < t.qty) waiting.push(t);
    else apply(t);
  }
  waiting.forEach(apply);
  return out;
}
