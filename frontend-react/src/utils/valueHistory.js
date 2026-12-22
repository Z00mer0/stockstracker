// Punkty wykresu wartości portfela (akcje i gotówka) z dzisiejszą wartością na
// żywo i kapitałem własnym — wspólne dla Startu, Portfela, Historii i Raportu.
import { todayCapital, withCapital } from './capital.js';

const DAYS = { '1T': 7, '1M': 30, '3M': 90, '6M': 180, '1R': 365 };

/** Zapisy wartości rosnąco, z dzisiejszą wartością na żywo.
 *  total: akcje i gotówka albo null, gdy nie ma jeszcze kursów.
 *  aggregate: widok kilku portfeli — zapis z dziś bywa niepełny (tylko otwarty
 *  portfel) i wygląda jak spadek, więc zastępuje go wartość na żywo. */
export function withLiveDay(snapshots, { total, invested, holdings, cash, transactions, fxRates, today, aggregate }) {
  let rows = [...snapshots].sort((a, b) => a.date.localeCompare(b.date));
  if (!(total > 0)) return rows;
  if (aggregate) rows = rows.filter(s => s.date !== today);
  if (rows.at(-1)?.date === today) return rows;
  // fx dnia dołączony — wykres używa kursu każdego punktu osobno.
  const { capital, native } = todayCapital({ snapshots, holdings, cash, transactions, fxRates, today });
  return [...rows, { date: today, total, invested: invested ?? null, capital, capitalNative: native, fx: { ...fxRates } }];
}

/** Punkty wykresu: zapisy, dzień dzisiejszy i kapitał. Linia przerywana to kapitał
 *  własny (wpłaty), nie koszt pozycji: wartość obejmuje gotówkę, więc przy koszcie
 *  różnica między liniami była „zyskiem + gotówką". Dni bez zapisanego kapitału —
 *  szacunek. base: waluta portfela — zob. withCapital. */
export function valueHistory({ snapshots, transactions, fxRates, cashPLN, base = 'PLN', ...live }) {
  return withCapital(withLiveDay(snapshots, { transactions, fxRates, ...live }), { transactions, fxRates, cashPLN, base });
}

/** Wiersze z wybranego okresu, z kapitałem jako linią przerywaną. */
export function rowsInRange(rows, tf) {
  const all = rows.map(s => ({ ...s, invested: s.capital }));
  if (tf === 'MAX') return all;
  const cutoff = new Date(Date.now() - (DAYS[tf] || 30) * 86400000).toISOString().slice(0, 10);
  const inRange = all.filter(s => s.date >= cutoff);
  if (inRange.length >= 2) return inRange;
  // za mało punktów — ostatni zapis sprzed okresu jako punkt zaczepienia
  const before = all.filter(s => s.date < cutoff);
  return [...before.slice(-1), ...inRange];
}
