// Wspólne narzędzia testów E2E.
//
// Serwer (server.py + Postgres) jest prawdziwy: konta, portfele, transakcje,
// sesje i wersje danych przechodzą przez niego naprawdę. Podstawione są tylko
// źródła zewnętrzne (kursy, wykresy, kursy walut, wyszukiwarka, wskaźniki) —
// stałe dane, żeby wyniki były powtarzalne i nie zależały od internetu.
import { test as base, expect } from '@playwright/test';

export const NOW = Math.floor(Date.now() / 1000);
export const PRICES = {
  'PKO.WA': [62, 'PLN'], 'CDR.WA': [250, 'PLN'], 'PZU.WA': [55, 'PLN'],
  AAPL: [200, 'USD'], MSFT: [500, 'USD'], NVDA: [180, 'USD'], MRVL: [90, 'USD'],
  'NOVO-B.CO': [280, 'DKK'], 'PCS61.TFI': [274.94, 'PLN'], '^GSPC': [6800, 'USD'], 'BTC-USD': [90000, 'USD'],
};
export const USD_PLN = 3.6;

const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

export function quote(sym) {
  const [price, currency] = PRICES[sym] ?? [100, sym.endsWith('.WA') ? 'PLN' : 'USD'];
  return {
    regularMarketPrice: price, regularMarketChangePercent: 1.5, regularMarketTime: NOW,
    exchangeTimezoneName: sym.endsWith('.WA') ? 'Europe/Warsaw' : 'America/New_York',
    currency, shortName: sym, fiftyTwoWeekHigh: price * 1.2, fiftyTwoWeekLow: price * 0.7,
  };
}

// Rok dziennych notowań; każdy symbol ma inny przebieg (korelacje różne od 1).
export function chart(sym) {
  const [price, currency] = PRICES[sym] ?? [100, 'USD'];
  const seed = [...sym].reduce((h, c) => h * 31 + c.charCodeAt(0), 7) % 97;
  const ts = [], close = [];
  for (let i = 260; i >= 0; i--) {
    ts.push(NOW - i * 86400);
    close.push(+(price * (0.8 + 0.2 * (260 - i) / 260) * (1 + 0.04 * Math.sin((i + seed) / (5 + seed % 7)))).toFixed(2));
  }
  return { chart: { result: [{ meta: { symbol: sym, regularMarketPrice: price, chartPreviousClose: price * 0.985, currency },
    timestamp: ts, indicators: { quote: [{ close, open: close, high: close.map(c => c * 1.01), low: close.map(c => c * 0.99), volume: close.map(() => 1e6) }], adjclose: [{ adjclose: close }] } }] } };
}

export const KEYSTATS = {
  sharesOutstanding: 15e9, totalDebt: 1e11, cashAndEquivalents: 6.5e10, ttmNetIncome: 9.7e10, ttmRevenue: 3.9e11,
  ttmEbitda: 1.3e11, ttmFcf: 1e11, equity: 6e10, totalAssets: 3.6e11, revenueGrowthYoY: 0.06, recommendationKey: 'buy', targetMeanPrice: 250, dcfFairValue: 210,
};

export async function mockMarket(context) {
  await context.route(/\/api\/reports(\?|$)/, route => json(route, { items: [], missing: [], pending: false }));
  await context.route(/\/api\/(quotes|fx|chart|market|search|bench-pl|cpi-pl|nbp-ref|crypto-price|splits|keepalive|finnhub-batch|proxy|financials\/keystats|wig20-quote)(\?|$)/, route => {
    const u = new URL(route.request().url());
    const p = u.pathname;
    if (p === '/api/quotes') {
      const syms = (u.searchParams.get('symbols') || '').split(',').filter(Boolean);
      if (u.searchParams.get('format') === 'map') return json(route, { quotes: Object.fromEntries(syms.map(s => [s, { quote: quote(s) }])) });
      return json(route, { quoteResponse: { result: syms.map(quote) } });
    }
    if (p === '/api/fx') return json(route, { base: 'USD', rates: { PLN: USD_PLN, EUR: 0.86, GBP: 0.76, CHF: 0.8, DKK: 6 } });
    if (p === '/api/chart') return json(route, chart(u.searchParams.get('symbol')));
    if (p === '/api/proxy') { const m = decodeURIComponent(u.search).match(/chart\/([^?&/]+)/); return json(route, chart(m ? m[1] : 'AAPL')); }
    if (p === '/api/market') return json(route, { tickers: [{ key: 'WIG20', price: 2900, delta: 0.4 }, { key: 'SP500', price: 6800, delta: 0.2 }], ts: Date.now() });
    if (p === '/api/search') {
      if (u.searchParams.get('type') === 'fund') return json(route, { results: [{ symbol: 'PCS61.TFI', name: 'PKO Akcji Dużych Spółek Europejskich', price: 274.94, currency: 'PLN', date: '2026-12-21' }] });
      const q = (u.searchParams.get('q') || '').toUpperCase();
      return json(route, { results: Object.keys(PRICES).filter(s => s.startsWith(q) && !s.startsWith('^')).map(s => ({ symbol: s, name: `${s} Inc.`, exchange: s.endsWith('.WA') ? 'WSE' : 'NASDAQ' })) });
    }
    if (p === '/api/bench-pl') return json(route, chart('WIG').chart.result[0].timestamp.map((t, i) => ({ date: new Date(t * 1000).toISOString().slice(0, 10), price: 80000 + i * 20 })));
    if (p === '/api/financials/keystats') return json(route, KEYSTATS);
    if (p === '/api/crypto-price') return json(route, u.searchParams.get('symbols') === 'BTC' ? { BTC: { usd: 90000, pln: 324000, eur: 77400, change24h: 2 } } : {});
    if (p === '/api/finnhub-batch') return json(route, {});
    if (p === '/api/wig20-quote') return json(route, { changePct: 0.4 });
    return json(route, p === '/api/cpi-pl' || p === '/api/nbp-ref' || p === '/api/splits' ? [] : {});
  });
}

// Lokator automatu pomijającego kreator — test samego kreatora go wyłącza.
export const wizardHandler = new WeakMap();

let ipCounter = 0;
export const test = base.extend({
  // Osobny adres na test — limiter logowania nie łączy testów.
  ip: async ({}, use, info) => {
    await use(`10.${info.workerIndex % 250}.${(++ipCounter) % 250}.${Math.floor(Math.random() * 250) + 1}`);
  },
  context: async ({ context, ip }, use) => {
    await context.setExtraHTTPHeaders({ 'X-Forwarded-For': ip });
    await mockMarket(context);
    await use(context);
  },
  // Błąd JavaScriptu na stronie = porażka testu (nie tylko „coś nie zadziałało”).
  page: async ({ page }, use) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    // Kreator powitalny nowego konta pojawia się z opóźnieniem (po wczytaniu
    // danych) — gdy zasłoni klikany element, pomijamy go. Inne okna zostają.
    const wizard = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: /Witaj w Zyskomierzu|Welcome to Zyskomierz/ }) });
    wizardHandler.set(page, wizard);
    await page.addLocatorHandler(wizard, async d => { await d.getByRole('button', { name: /^(Pomiń|Skip)$/ }).click(); });
    await use(page);
    expect(errors, 'błędy JavaScriptu na stronie').toEqual([]);
  },
  // Świeże konto (rejestracja przez API, sesja w ciasteczku kontekstu).
  user: async ({ context }, use, info) => {
    const username = `e2e${info.workerIndex}${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`.slice(0, 40);
    const password = 'Haslo-testowe-123';
    const r = await context.request.post('/api/register', { data: { username, password } });
    expect(r.ok(), `rejestracja: ${await r.text()}`).toBeTruthy();
    await use({ username, password });
  },
});
export { expect };

// Wiadomości, które serwer wysłał na ten adres (mailbox.js).
export const mails = async to => (await fetch(`http://127.0.0.1:8798/?to=${encodeURIComponent(to)}`)).json();

// Portfel z danymi przez API. holdings: [{symbol, qty, avgPrice, currency}]
export async function seedPortfolio(request, { name = 'Testowy', holdings = [], transactions = [], cash = {}, snapshots, ...rest } = {}) {
  const p = await (await request.post('/api/portfolios', { data: { name, currency: 'PLN', account_type: rest.accountType ?? '' } })).json();
  const data = { portfolio: { holdings }, transactions, cash, ...(snapshots ? { snapshots } : {}), ...rest.extra };
  const r = await request.post(`/api/portfolios/${p.id}/data`, { data });
  expect(r.ok(), `zapis portfela: ${await r.text()}`).toBeTruthy();
  return p;
}

export async function serverData(request, pid) {
  return (await request.get(`/api/portfolios/${pid}/data`)).json();
}

// Wejście do aplikacji jako zalogowany (sesja z rejestracji/logowania przez API).
export async function openApp(page, user, { portfolioId, path = '/', lang = 'pl', theme } = {}) {
  await page.addInitScript(([name, pid, lng, th]) => {
    localStorage.setItem('myfund_authed', '1');
    localStorage.setItem('myfund_display_name', name);
    localStorage.setItem('myfund_language', lng);
    if (pid) localStorage.setItem('myfund_active_portfolio', pid);
    if (th) localStorage.setItem('myfund_theme', th);
  }, [user.username, portfolioId ?? null, lang, theme ?? null]);
  await page.goto(path);
  await waitReady(page);
}

export async function waitReady(page) {
  await page.locator('aside, nav').first().waitFor();
  // Aplikacja odpytuje serwer okresowo — „cisza w sieci” bywa nieosiągalna.
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
  await closeOverlays(page);
}

// Okna powitalne / podpowiedzi, które przykrywają stronę przy nowym koncie.
export async function closeOverlays(page) {
  for (let i = 0; i < 3 && await page.locator('.ui-overlay').count(); i++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
  }
}

export async function toasts(page) {
  return (await page.locator('[role=status], [role=alert]').allInnerTexts()).join(' | ');
}

// Menu ⋯ wiersza pozycji w tabeli Portfela.
export async function rowMenu(page, symbol) {
  const row = page.locator('table tbody tr').filter({ hasText: symbol }).first();
  const btns = row.locator('button');
  await btns.nth((await btns.count()) - 1).click();
  return page.getByRole('menu');
}

// Data w strefie przeglądarki testów (Europe/Warsaw, playwright.config) — jak w aplikacji
// (utils/localDate). Z datą UTC test lokaty padał między północą a 1:00 czasu polskiego.
export const day = (offset = 0) => new Date(Date.now() + offset * 864e5).toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' });

// Potwierdzenie w oknie „Na pewno?” (ConfirmModal, role=alertdialog).
export async function confirm(page, name = /^(Usuń|Potwierdź|Tak|Delete|Confirm)$/) {
  await page.getByRole('alertdialog').getByRole('button', { name }).click();
}
