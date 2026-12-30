// Nic nie wychodzi poza ekran, kartę ani przycisk: wszystkie strony i zakładki z celowo długimi
// nazwami, od małego telefonu po komputer. Samo „strona nie przewija się w bok” nie wystarcza —
// główna kolumna ucina nadmiar po cichu.
import { test, expect, seedPortfolio, openApp, closeOverlays, quote, day } from './fixtures.js';
import { spilled } from './spilled.js';

const WIDTHS = [320, 375, 430, 768, 1024, 1440];
const LONG = 'KOSZALIŃSKIE PRZEDSIĘBIORSTWO PRZEMYSŁU DRZEWNEGO I TOWARZYSTWO FUNDUSZY INWESTYCYJNYCH';
const TITLE = 'Informacja dotycząca incydentalnego naruszenia cyberbezpieczeństwa oraz współfinansowania Przedsiębiorstwa Telekomunikacyjnego / Receipt of a Significant Order';
const SYMBOLS = ['PKO.WA', 'AAPL', 'MRVL', 'ETFBM40TR.WA', 'CDR.WA'];
const ago = min => new Date(Date.now() - min * 60000).toISOString();

async function mockLong(context) {
  const quotes = r => {
    const syms = (new URL(r.request().url()).searchParams.get('symbols') || '').split(',').filter(Boolean);
    const list = syms.map((s, i) => ({ symbol: s, ...quote(s), shortName: LONG, longName: LONG, regularMarketChangePercent: [6.5, -12.35, 0.4][i % 3] }));
    return r.fulfill({ json: r.request().url().includes('format=map') ? { quotes: Object.fromEntries(list.map(q => [q.symbol, { quote: q }])) } : { quoteResponse: { result: list } } });
  };
  await context.route(/\/api\/quotes\?/, quotes);
  const report = (id, over) => ({ id, symbol: 'PKO.WA', company: LONG, at: ago(id * 50), system: 'ESPI', number: '55/2026', title: TITLE, period: null, consolidated: null, span: null, category: 'contracts', figures: [], key: [], files: ['a.pdf', 'b.pdf'], summary: null, sentiment: null, loaded: false, url: 'https://www.gpw.pl/', ...over });
  await context.route(/\/api\/reports\?|\/api\/reports$/, r => r.fulfill({ json: { missing: ['XYZ.WA'], pending: false, items: [report(1), ...(r.request().url().includes('symbols=') ? [] : [report(2, { symbol: null })]),
    report(3, { title: '', period: 'annual', consolidated: true, span: ['2025-10-01', '2026-09-30'], category: 'results', loaded: true, sentiment: 'positive', summary: `${TITLE}.`,
      key: ['revenue', 'net', 'netContinuing'].map(key => ({ key, now: 898713810000, prev: 681598580000 })), figures: [{ label: TITLE, now: 898713810, prev: 681598580, perShare: false }] })] } }));
  await context.route(/\/api\/newsfeed\?/, r => r.fulfill({ json: { items: [{ symbol: 'CDR.WA', title: TITLE, summary: TITLE, sentiment: 'negative', source: LONG, url: 'https://example.com/a', publishedAt: ago(90) }] } }));
  await context.route(/\/api\/analyst-changes\?/, r => r.fulfill({ json: { items: [{ symbol: 'AAPL', at: ago(60), text: `${LONG} obniża: Kupuj → Trzymaj`, sentiment: 'negative' }] } }));
  await context.route(/\/api\/calendar\/earnings/, r => r.fulfill({ json: { events: [{ symbol: 'AAPL', date: day(3) }, { symbol: 'MRVL', date: day(5) }], noDate: [], failed: [] } }));
  const row = (symbol, changePct) => ({ symbol, name: LONG, price: 12345.67, changePct, turnover: 1.234e9 });
  await context.route(/\/api\/market-summary/, r => r.fulfill({ json: { market: 'gpw', name: 'GPW', date: day(-1), closed: true, currency: 'PLN', headline: 'WIG20',
    indices: ['WIG20', 'mWIG40', 'sWIG80'].map(n => ({ name: n, symbol: `${n}.WA`, value: 84116.55, changePct: -1.25, spark: [1, 3, 2] })), breadth: { up: 123, down: 211, flat: 45, total: 379 }, turnover: 1.9e9, volume: 1e8,
    gainers: [row('ETFBM40TR', 12.5), row('PKO', 9.1)], losers: [row('CDR', -11.25)], active: [row('PKO', 9.1)], universe: { label: 'GPW', size: 379, priced: 379 }, asOf: Math.floor(Date.now() / 1000) } }));
}

async function seedLong(context) {
  const tx = (id, type, symbol, qty, price, currency, ago_, x = {}) => ({ id, type, symbol, qty, price, currency, date: day(-ago_), ...x });
  const p = await seedPortfolio(context.request, {
    name: 'Emerytura i długoterminowe oszczędności rodzinne na IKZE w biurze', accountType: 'IKE',
    holdings: SYMBOLS.map(symbol => ({ symbol, name: LONG, qty: 1234.5678, avgPrice: 95.55, currency: symbol.endsWith('.WA') ? 'PLN' : 'USD' })),
    cash: { PLN: 1234567.89, USD: 98765.43 },
    snapshots: Object.fromEntries(Array.from({ length: 900 }, (_, i) => [day(-900 + i), 900000 + i * 1500 - (i % 9) * 9000])),
    transactions: [
      tx('l1', 'CASH', '', null, 2500000, 'PLN', 400), tx('l2', 'BUY', 'PKO.WA', 2234.5678, 50, 'PLN', 390, { fee: 12.5, note: TITLE }), tx('l3', 'SELL', 'PKO.WA', 1000, 58, 'PLN', 30, { note: TITLE }),
      tx('l4', 'BUY', 'AAPL', 1234.5678, 95.55, 'USD', 200), tx('l5', 'DIV', 'AAPL', 1234.5678, 0.25, 'USD', 20, { tax: 46.3 }), tx('l6', 'BUY', 'ETFBM40TR.WA', 1234.5678, 95.55, 'PLN', 90),
    ],
    otherAssets: [{ id: 'o1', name: LONG, category: 'other', value: 1234567, currency: 'PLN' }],
    extra: { bonds: [{ id: 'b1', type: 'EDO', name: 'EDO0136', purchaseDate: day(-300), count: 1234, firstYearRate: 5.6, margin: 2 }] },
  });
  await context.request.post('/api/watchlist', { data: ['PKO.WA', 'AAPL', 'ETFBM40TR.WA'].map((symbol, i) => ({ id: `w${i}`, symbol, name: LONG, note: TITLE, alerts: i ? [{ id: `a${i}`, kind: 'price', type: 'above', targetPrice: 230, mode: 'rearm' }] : [] })) });
  return p;
}

// Strona, opcjonalnie zakładka albo przycisk do kliknięcia.
const GROUPS = {
  portfel: [['/'], ['/today'], ['/portfolio'], ['/transactions'], ['/closed'], ['/dividends'], ['/history'], ['/watchlist'], ['/moves']],
  rynek: [['/espi'], ['/espi', 'Cały rynek'], ['/news'], ['/market'], ['/calendar'], ['/public'], ['/clients'], ['/invite'], ['/alerts'], [`/report?m=${day(-31).slice(0, 7)}`], [`/report?m=${day(0).slice(0, 4)}`]],
  narzędzia: [...['overview', 'allocation', 'risk', 'tax', 'fire'].map(t => [`/analysis?tab=${t}`]), ['/ai'], ['/scenario'], ['/accounts'], ['/oki'], ...['account', 'market', 'notifications', 'data'].map(s => ['/settings', null, s])],
};

// Sprawdza bieżący widok na wszystkich szerokościach i dopisuje uwagi do `found`.
async function check(page, label, found) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForTimeout(150);
    let bad = await page.evaluate(spilled);
    if (bad.length) { await page.waitForTimeout(600); bad = await page.evaluate(spilled); }      // kafelki mogły być jeszcze w ruchu
    for (const m of bad) (found[`${label}: ${m.replace(/\+\d+px/, '')}`] ??= []).push(`${width}: ${m.match(/\+\d+px/)}`);
    if (process.env.SHOT && [375, 1440].includes(width)) await page.screenshot({ path: `${process.env.SHOT}${`${label}_${width}`.replace(/[^a-z0-9]+/gi, '_')}.png` });
  }
}
const list = found => Object.entries(found).map(([k, v]) => `${k} (${v.join(', ')})`);

for (const [group, pages] of Object.entries(GROUPS)) {
  test(`nic nie wychodzi poza ekran ani kartę: ${group}`, async ({ page, context, user }) => {
    test.setTimeout(180_000);
    await mockLong(context);
    const p = await seedLong(context);
    await page.setViewportSize({ width: 390, height: 844 });
    await openApp(page, user, { portfolioId: p.id });
    const found = {};
    for (const [path, click, section] of pages) {
      if (section) await page.evaluate(s => localStorage.setItem('myfund_settings_section', s), section);
      await page.goto(path);
      await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
      await closeOverlays(page);
      if (click) await page.locator('main').getByRole('button', { name: click }).first().click();
      await check(page, [path, click ?? section].filter(Boolean).join(' '), found);
      await page.setViewportSize({ width: 390, height: 844 });
    }
    expect(list(found)).toEqual([]);
  });
}

test('nic nie wychodzi poza ekran ani kartę: okna', async ({ page, context, user }) => {
  test.setTimeout(180_000);
  await mockLong(context);
  const p = await seedLong(context);
  await openApp(page, user, { portfolioId: p.id });
  const found = {}, dlg = page.getByRole('dialog');
  const visit = async path => { await page.setViewportSize({ width: 1440, height: 844 }); await page.goto(path); await closeOverlays(page); };
  for (const [symbol, tabs] of [['AAPL', ['Wykres', 'Wskaźniki', 'Finanse', 'AI', 'Notatki']], ['ETFBM40TR.WA', ['Wykres', 'Fundusz']]]) {
    await visit('/');
    await page.getByRole('button', { name: `${symbol}: dziś` }).click();
    for (const tab of tabs) {
      await dlg.getByRole('tab', { name: tab }).click();
      await page.waitForTimeout(400);
      await check(page, `okno ${symbol} ${tab}`, found);
    }
  }
  for (const [path, button] of [['/?action=add'], ['/?action=import'], ['/portfolio', 'Wpisz wpłaty'], ['/analysis?tab=risk', /^Co to znaczy/]]) {
    await visit(path);
    if (button) await page.getByRole('button', { name: button }).first().click();
    await expect(dlg.last()).toBeVisible();
    await check(page, `okno ${path}`, found);
  }
  expect(list(found)).toEqual([]);
});
