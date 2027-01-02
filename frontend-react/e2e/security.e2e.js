// Próby nadużyć: równoczesne zakładanie konta, stare klucze, spreparowane dane, wrogi tekst.
import { gzipSync } from 'node:zlib';
import { request as pwRequest } from '@playwright/test';
import { test, expect, seedPortfolio, serverData, openApp, waitReady, day } from './fixtures.js';

const tx = { id: 'sec1', type: 'BUY', symbol: 'PKO.WA', qty: 10, price: 50, currency: 'PLN', date: day(-5) };
const holding = { symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' };

test('konto: jedna nazwa to jedno konto, a nowe hasło unieważnia klucz widgetu i inne sesje', async ({ context, user, baseURL, ip }) => {
  const at = i => pwRequest.newContext({ baseURL, extraHTTPHeaders: { 'X-Forwarded-For': ip.replace(/^10\./, `${20 + i}.`) } });
  const all = await Promise.all(Array.from({ length: 8 }, (_, i) => at(i)));
  const username = `wyscig-${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  const answers = await Promise.all(all.map((api, i) => api.post('/api/register', { data: { username, password: `Haslo-osoby-${i}-abc` } })));
  expect(answers.map(r => r.status()).sort()).toEqual([200, ...Array(7).fill(409)]);

  const other = all[0];
  expect((await other.post('/api/login', { data: user })).ok()).toBeTruthy();
  const { token } = await (await context.request.post('/api/widget-token', { data: { action: 'create' } })).json();
  const widget = async () => (await other.get('/api/widget', { headers: { Authorization: `Bearer ${token}` } })).status();
  expect(await widget()).toBe(200);
  expect((await context.request.post('/api/change-password', { data: { current_password: user.password, new_password: 'Nowe-haslo-456' } })).ok()).toBeTruthy();
  expect(await widget()).toBe(401);
  expect((await other.get('/api/portfolios')).status()).toBe(401);
  expect((await context.request.get('/api/portfolios')).status()).toBe(200);
});

test('dane: spreparowany zapis jest odrzucany, a portfel dalej się otwiera', async ({ context, user }) => {
  expect(user).toBeTruthy();
  const p = await seedPortfolio(context.request, { holdings: [holding], transactions: [tx] });
  const post = (data, headers) => context.request.post(`/api/portfolios/${p.id}/data`, { data, headers });
  const good = { portfolio: { holdings: [holding] }, transactions: [tx], cash: {} };
  const big = gzipSync(Buffer.from(`[${' '.repeat(40 * 2 ** 20)}]`)).toString('base64');
  expect((await post({ ...good, importSnapshots: { a: { replaced: { gz: big } } } })).status()).toBe(400);
  for (const bad of ['NaN', 'Infinity', '1e999', '"NaN"', '"abc"', '[1]', '9'.repeat(400)]) {
    const body = JSON.stringify(good).replace('"price":50', `"price":${bad}`);
    expect((await post(Buffer.from(body), { 'Content-Type': 'application/json' })).status(), bad).toBe(400);
  }
  expect((await serverData(context.request, p.id)).transactions[0].price).toBe(50);
  let status = 201;
  for (let i = 0; i < 50 && status === 201; i++) status = (await context.request.post('/api/portfolios', { data: { name: `P${i}`, currency: 'PLN' } })).status();
  expect(status).toBe(409);
});

test('wrogi tekst w nazwach i opisach jest tylko tekstem, także na publicznej stronie portfela', async ({ page, context, user }) => {
  const evil = '<img src=x onerror="window.__zle=1"><script>window.__zle=1</script>';
  const p = await seedPortfolio(context.request, { name: evil.slice(0, 64), holdings: [{ ...holding, name: evil }], transactions: [{ ...tx, note: evil, labels: [evil] }], cash: { PLN: 5 } });
  const { token } = await (await context.request.post('/api/share', { data: { portfolio_id: p.id } })).json();
  await openApp(page, user, { portfolioId: p.id });
  for (const path of ['/', '/portfolio', '/transactions', '/history', '/settings', `/s/${token}`]) {
    await page.goto(path);
    if (path.startsWith('/s/')) await expect(page.getByText('PKO').first()).toBeVisible(); else await waitReady(page);
    expect(await page.evaluate(() => window.__zle), path).toBeUndefined();
  }
});
