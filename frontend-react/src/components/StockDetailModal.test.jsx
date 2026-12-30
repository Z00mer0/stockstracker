// @vitest-environment happy-dom
// Okno spółki: odpowiedź, która przyszła za późno, nie podmienia nowszej (indeks, zakres, spółka),
// a waluta jest z notowania. Odpowiedzi serwera czekają, aż test je odda.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../context/LanguageContext';
import StockDetailModal from './StockDetailModal.jsx';

vi.mock('../context/AppContext', async () => {
  const { createContext } = await import('react');
  return { AppContext: createContext(null), useApp: () => ({ displayCurrency: 'PLN', fxRates: { PLN: 1, USD: 4, EUR: 4.3 }, transactions: [] }) };
});
vi.mock('../context/ChartContext', () => ({ useChart: () => ({ openChart: () => {} }) }));
vi.mock('../services/journalService', () => ({ getThesis: async () => '', setThesis: async () => {} }));
vi.mock('../hooks/useHistoricalFx.js', () => ({ useHistoricalFx: () => null }));

let pending, root, box;
const settle = () => act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  pending = [];
  vi.stubGlobal('fetch', url => new Promise((resolve, reject) => pending.push({ url: decodeURIComponent(decodeURIComponent(String(url))), resolve, reject })));
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(async () => { await act(async () => root.unmount()); box.remove(); vi.unstubAllGlobals(); });

// Najnowsze zapytanie pasujące do wzorca; answer() oddaje odpowiedź, fail() błąd sieci.
const asked = re => {
  const p = pending.findLast(x => re.test(x.url));
  if (!p) throw new Error(`brak zapytania ${re}: ${pending.map(x => x.url).join('\n')}`);
  return {
    answer: async body => { p.resolve({ ok: true, json: async () => body }); await settle(); },
    fail: async () => { p.reject(new Error('timeout')); await settle(); },
  };
};
const NOW = Math.floor(Date.now() / 1000);
const yahoo = (closes, currency = 'USD', step = 86400) => ({ chart: { result: [{
  meta: { currency, exchangeTimezoneName: 'America/New_York' },
  timestamp: closes.map((_, i) => NOW - (closes.length - 1 - i) * step), indicators: { quote: [{ close: closes, volume: closes.map(() => 1) }] },
}] } });
const day = i => new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
const bankier = prices => prices.map((price, i) => ({ date: day(prices.length - 1 - i), price }));
const show = async item => { await act(async () => root.render(<LanguageProvider><StockDetailModal item={item} onClose={() => {}} /></LanguageProvider>)); await settle(); };
const click = async text => {
  const el = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === text);
  if (!el) throw new Error(`brak przycisku ${text}`);
  await act(async () => el.click()); await settle();
};
const drawing = () => [...document.querySelectorAll('svg[role="img"] path')].map(p => p.getAttribute('d')).join('|');
const text = () => document.body.textContent.replace(/[\u00a0\u202f]/g, ' ');

const daily = [100, 101, 103, 102, 105, 107, 106, 110];
const wig = [2000, 1990, 1980, 2010, 2050, 2040, 2060, 2100], spx = [6000, 5000, 6500, 5200, 6600, 5100, 6700, 5000];

describe('okno spółki: spóźnione odpowiedzi', () => {
  it('indeks: S&P 500 po wybraniu WIG20 niczego nie zmienia, także błędem', async () => {
    await show({ symbol: 'AAPL' });
    await asked(/chart\/AAPL/).answer(yahoo(daily));
    for (const late of ['answer', 'fail']) {
      await click('S&P 500'); const old = asked(/\^GSPC/);
      await click('WIG20'); await asked(/bench-pl\?s=WIG20/).answer(bankier(wig));
      const good = drawing();
      await old[late](yahoo(spx));
      expect(drawing()).toBe(good);
      await click('S&P 500'); await asked(/\^GSPC/).answer(yahoo(spx));
      expect(drawing()).not.toBe(good);                       // sam S&P 500 rysuje się inaczej
      await click('Brak');
    }
  });

  it('zakres: wykres 1D po wybraniu 1T z handlem po godzinach niczego nie zmienia', async () => {
    await show({ symbol: 'AAPL' });
    await asked(/chart\/AAPL\?interval=1d/).answer(yahoo(daily));
    await click('1T'); await click('Po godzinach');
    await asked(/interval=30m/).answer(yahoo([300, 310, 305, 320], 'USD', 1800));
    const week = drawing();
    await click('1D'); const old = asked(/interval=5m/);
    await click('1T'); await asked(/interval=30m/).answer(yahoo([300, 310, 305, 320], 'USD', 1800));
    expect(drawing()).toBe(week);
    await old.answer(yahoo([111, 90, 111, 80], 'USD', 300));
    expect(drawing()).toBe(week);
  });

  it('spółka: kurs poprzedniej nie wraca pod nową nazwą', async () => {
    await show({ symbol: 'AAPL' });
    const old = asked(/chart\/AAPL/);
    await show({ symbol: 'SAP.DE' });
    await asked(/chart\/SAP\.DE/).answer(yahoo([180, 189.72], 'EUR'));
    await old.answer(yahoo([340, 345.67], 'USD'));
    expect(text()).toContain('189,72 EUR');
    expect(text()).not.toContain('345,67');
  });

  it('spółka: po zmianie znika kurs poprzedniej, nawet gdy nowej nie da się pobrać', async () => {
    await show({ symbol: 'AAPL' });
    await asked(/chart\/AAPL/).answer(yahoo([340, 345.67], 'USD'));
    expect(text()).toContain('345,67 USD');
    await show({ symbol: 'SAP.DE' });
    expect(text()).not.toMatch(/345,67|USD/);
    await asked(/chart\/SAP\.DE/).fail();
    expect(text()).not.toMatch(/345,67|USD/);
  });
});

describe('okno spółki: waluta z notowania', () => {
  it.each([
    ['SAP.DE', 'EUR', 189.72, '189,72 EUR'], ['ASML.AS', 'EUR', 271.8, '271,80 EUR'], ['SHEL.L', 'GBp', 3836, '38,36 GBP'],
    ['PKO.WA', 'PLN', 104.7, '104,70 PLN'], ['AAPL', 'USD', 345.67, '345,67 USD'],
  ])('%s z wyszukiwarki', async (symbol, currency, price, shown) => {
    await show({ symbol, qty: 0 });
    if (symbol !== 'AAPL') expect(text()).not.toContain('USD');   // nic nie miga przed odpowiedzią
    await asked(/interval=1d/).answer(yahoo([price * 0.99, price], currency));
    expect(text()).toContain(shown);
  });

  it('notowanie bez waluty: kurs bez podpisu zamiast domyślnego USD', async () => {
    await show({ symbol: 'SAP.DE', qty: 0 });
    await asked(/interval=1d/).answer(yahoo([188, 189.72], null));
    expect(text()).toContain('189,72');
    expect(text()).not.toContain('USD');
  });
});

// Finnhub (tylko USA) podawał dywidendę sprzed podwyżki, a spółki spoza USA nie miały jej wcale.
describe('okno spółki: dywidenda i zakres 52 tygodni z wykresu', () => {
  it.each([
    ['NVDA', 'USD', 1, { dividendRate: 0.04, dividendYield: 0.004 }, '0,76', '0,76%', '90,00'],
    ['BP.L', 'GBp', 100, {}, '0,76', '0,76%', '90,00'],
  ])('%s', async (symbol, currency, unit, keystats, dps, yld, low) => {
    await show({ symbol });
    const chart = yahoo([99 * unit, 100 * unit], currency), res = chart.chart.result[0];
    Object.assign(res.meta, { fiftyTwoWeekLow: 90 * unit, fiftyTwoWeekHigh: 120 * unit });
    const paid = (days, amount) => [NOW - days * 86400, { date: NOW - days * 86400, amount: amount * unit }];
    res.events = { dividends: Object.fromEntries([paid(400, 5), paid(200, 0.01), paid(100, 0.25), paid(50, 0.25), paid(5, 0.25)]) };
    await asked(/events=div/).answer(chart);
    await click('Wskaźniki');
    await asked(/keystats/).answer({ sharesOutstanding: 1e9, ttmNetIncome: 1e9, ttmRevenue: 5e9, ...keystats });
    expect(text()).toContain(`Stopa dywidendowa${yld}`);
    expect(text()).toContain(`DPS${dps}`);
    expect(text()).toContain(`Min${low}`);
  });

  it('spółka bez dywidendy nie ma tej sekcji', async () => {
    await show({ symbol: 'CDR.WA' });
    await asked(/events=div/).answer(yahoo([99, 100], 'PLN'));
    await click('Wskaźniki');
    await asked(/keystats/).answer({ sharesOutstanding: 1e9, ttmNetIncome: 1e9 });
    expect(text()).not.toContain('Stopa dywidendowa');
  });
});
