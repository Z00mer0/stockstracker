// Wykres od pierwszej transakcji (utils/rebuildHistory.js) na prawdziwym serwerze; kursy podstawione.
import { test, expect, openApp, seedPortfolio, serverData, day, chart, USD_PLN } from './fixtures.js';

const buy = (id, symbol, qty, price, d, currency = 'PLN') => ({ id, type: 'BUY', symbol, qty, price, currency, date: day(d) });
const uid = Math.random().toString(36).slice(2, 7);
const closeOn = (symbol, iso) => { const r = chart(symbol).chart.result[0]; return r.indicators.quote[0].close.filter((_, i) => new Date(r.timestamp[i] * 1000).toISOString().slice(0, 10) <= iso).at(-1); };
const usd = context => context.route(/\/api\/fx-rate\?/, r => r.fulfill({ json: { rates: Object.fromEntries((new URL(r.request().url()).searchParams.get('dates') || '').split(',').map(d => [d, USD_PLN])) } }));

test('nowe konto z historią zakupów: wykres sam zaczyna się od pierwszej transakcji', async ({ page, context, user }) => {
  await usd(context);
  const p = await seedPortfolio(context.request, {
    holdings: [{ symbol: 'PKO.WA', qty: 100, avgPrice: 50, currency: 'PLN' }, { symbol: 'AAPL', qty: 5, avgPrice: 170, currency: 'USD' }],
    transactions: [buy(`${uid}a`, 'PKO.WA', 100, 50, -200), buy(`${uid}b`, 'AAPL', 5, 170, -100, 'USD')],
  });
  await openApp(page, user, { portfolioId: p.id, path: '/' });
  await expect.poll(async () => (await serverData(context.request, p.id)).snapshotsRebuilt?.length ?? 0, { timeout: 20_000 }).toBeGreaterThan(130);
  const d = await serverData(context.request, p.id);
  for (const iso of [d.snapshotsRebuilt[5], d.snapshotsRebuilt.at(-1)]) {
    const want = 100 * closeOn('PKO.WA', iso) + (iso >= day(-100) ? 5 * closeOn('AAPL', iso) * USD_PLN : 0);
    expect(d.snapshots[iso]).toBeCloseTo(want, 1);
  }
  expect(d.snapshotsCapital[d.snapshotsRebuilt[0]]).toBe(5000);
  expect(d.snapshotsCapital[d.snapshotsRebuilt.at(-1)]).toBeCloseTo(5000 + 850 * USD_PLN, 1);
  await page.goto('/history');
  const main = page.locator('main');
  await expect(main).toContainText('policzyliśmy z transakcji i kursów z tamtych dni');
  await expect(main).not.toContainText('Pokaż pełną historię');

  // Widok „Wszystkie” ma ten sam wykres
  const all = await (await context.request.get('/api/portfolios/all/data')).json();
  expect(all.snapshots[d.snapshotsRebuilt[5]]).toBeCloseTo(d.snapshots[d.snapshotsRebuilt[5]], 2);
  expect(all.snapshotsRebuilt.length).toBe(d.snapshotsRebuilt.length);

  // Dopisany dawny zakup: przelicza się sam
  await context.request.post(`/api/portfolios/${p.id}/data`, { data: { ...d, _baseVersion: undefined, transactions: [...d.transactions, buy(`${uid}c`, 'PKO.WA', 100, 50, -200)], portfolio: { holdings: d.portfolio.holdings.map(h => (h.symbol === 'PKO.WA' ? { ...h, qty: 200 } : h)) } } });
  await page.reload();
  const first = d.snapshotsRebuilt[0];
  await expect.poll(async () => (await serverData(context.request, p.id)).snapshots[first], { timeout: 20_000 }).toBeCloseTo(2 * d.snapshots[first], 1);
});

test('konto z własną historią: dopiero po kliknięciu, zapisane dni bez zmian, można cofnąć', async ({ page, context, user }) => {
  const snapshots = Object.fromEntries([30, 29, 28, 27].map(n => [day(-n), 6000 + n]));
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 100, avgPrice: 50, currency: 'PLN' }], transactions: [buy(`${uid}d`, 'PKO.WA', 100, 50, -200)], snapshots });
  await openApp(page, user, { portfolioId: p.id, path: '/history' });
  const main = page.locator('main');
  await expect(main).toContainText('Wykres może zaczynać się');
  await page.waitForTimeout(4000);
  expect((await serverData(context.request, p.id)).snapshotsRebuilt).toEqual([]);
  await main.getByRole('button', { name: 'Pokaż pełną historię' }).click();
  await expect(main).toContainText('policzyliśmy z transakcji', { timeout: 20_000 });
  const saved = async () => (await serverData(context.request, p.id)).snapshotsRebuilt.length;      // ekran wyprzedza zapis na serwerze
  await expect.poll(saved).toBeGreaterThan(100);
  let d = await serverData(context.request, p.id);
  expect(d.snapshots).toMatchObject(snapshots);
  expect(d.snapshotsRebuilt.at(-1) < day(-30)).toBe(true);
  await main.getByText('Dawne wartości policzyliśmy').click();
  await main.getByRole('button', { name: 'Usuń tę część' }).click();
  await expect(main).toContainText('Wykres może zaczynać się');
  await expect.poll(saved).toBe(0);
  d = await serverData(context.request, p.id);
  expect([d.snapshotsRebuilt, d.historyMeta]).toEqual([[], null]);
  expect(Object.keys(d.snapshots).filter(x => x < day(-26)).sort()).toEqual(Object.keys(snapshots).sort());
});

test('niepełna historia: bez wykresu, z listą spółek; awaria kursów: komunikat i ponowienie', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { name: 'Niepełny', holdings: [{ symbol: 'PKO.WA', qty: 150, avgPrice: 50, currency: 'PLN' }], transactions: [buy(`${uid}e`, 'PKO.WA', 100, 50, -200)] });
  await openApp(page, user, { portfolioId: p.id, path: '/history' });
  const main = page.locator('main');
  await expect(main).toContainText('Niepełny: brakuje części historii');
  await expect(main).toContainText('Do uzupełnienia: PKO.');

  const q = await seedPortfolio(context.request, { name: 'Awaria', holdings: [{ symbol: 'CDR.WA', qty: 10, avgPrice: 200, currency: 'PLN' }], transactions: [buy(`${uid}f`, 'CDR.WA', 10, 200, -200)], snapshots: { [day(-20)]: 2000, [day(-19)]: 2000 } });
  let broken = true;
  await context.route(/\/api\/chart\?/, r => (broken ? r.fulfill({ status: 502, json: { error: 'Yahoo HTTP 500' } }) : r.fallback()));
  await page.evaluate(id => localStorage.setItem('myfund_active_portfolio', id), q.id);
  await context.newPage().then(async other => {
    await openApp(other, user, { portfolioId: q.id, path: '/history' });
    const area = other.locator('main');
    await area.getByRole('button', { name: 'Pokaż pełną historię' }).click();
    await expect(area).toContainText('Nie udało się pobrać dawnych kursów', { timeout: 20_000 });
    broken = false;
    await area.getByRole('button', { name: 'Spróbuj ponownie' }).click();
    await expect(area).toContainText('policzyliśmy z transakcji', { timeout: 20_000 });
  });
});

test('nowe konto: Portfel mówi, czego brakuje do wykresu, a po awarii kursów daje przycisk', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { name: 'Z luką', holdings: [{ symbol: 'PKO.WA', qty: 150, avgPrice: 50, currency: 'PLN' }], transactions: [buy(`${uid}g`, 'PKO.WA', 100, 50, -200)] });
  const q = await seedPortfolio(context.request, { name: 'Pełny', holdings: [{ symbol: 'CDR.WA', qty: 10, avgPrice: 200, currency: 'PLN' }], transactions: [buy(`${uid}h`, 'CDR.WA', 10, 200, -200)] });
  await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
  await expect(page.locator('main')).toContainText('Z luką: brakuje części historii');
  let broken = true;
  await context.route(/\/api\/chart\?/, r => (broken ? r.fulfill({ status: 502, json: { error: 'Yahoo HTTP 500' } }) : r.fallback()));
  const other = await context.newPage();
  await openApp(other, user, { portfolioId: q.id, path: '/portfolio' });
  await expect(other.locator('main')).toContainText('Nie udało się pobrać dawnych kursów', { timeout: 30_000 });
  broken = false;
  await other.locator('main').getByRole('button', { name: 'Spróbuj ponownie' }).click();
  await expect.poll(async () => (await serverData(context.request, q.id)).snapshotsRebuilt.length, { timeout: 20_000 }).toBeGreaterThan(100);
});
