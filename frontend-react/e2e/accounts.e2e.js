// Każde konto ma swoje dane: na serwerze, w przeglądarce i w powiadomieniach.
import { request as pwRequest } from '@playwright/test';
import { test, expect, seedPortfolio, closeOverlays, waitReady, day } from './fixtures.js';

const PASSWORD = 'Haslo-testowe-123';
const MARK = 'tajne-pierwszej-osoby';

// Druga osoba: osobne konto i sesja.
async function otherUser(baseURL, ip) {
  const api = await pwRequest.newContext({ baseURL, extraHTTPHeaders: { 'X-Forwarded-For': ip.replace(/^10\./, '12.') } });
  const username = `e2e-druga-${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  expect((await api.post('/api/register', { data: { username, password: PASSWORD } })).ok()).toBeTruthy();
  return { api, username };
}
const json = async (api, path) => (await api.get(path)).json();
const accountOf = async api => (await json(api, '/api/settings')).account;

async function login(page, username) {
  await page.locator('input[autocomplete=username]').fill(username);
  await page.locator('input[type=password]').first().fill(PASSWORD);
  await page.getByRole('button', { name: /^Zaloguj(?! przez)/ }).click();
  await waitReady(page);
}
async function logout(page) {
  await page.goto('/settings');
  await closeOverlays(page);
  const done = page.waitForResponse('**/api/logout');
  await page.locator('main').getByRole('button', { name: 'Wyloguj', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Zaloguj się' })).toBeVisible();
  await done;
}
const stored = page => page.evaluate(() => ({ ...localStorage }));

test('konta: druga osoba nie widzi ani nie zmienia niczego z pierwszego konta', async ({ context, user: _user, baseURL, ip }) => {
  const a = context.request;
  const tx = { id: 'k1', type: 'BUY', symbol: 'PKO.WA', qty: 10, price: 50, currency: 'PLN', date: day(-5), note: MARK };
  const asset = { id: 'm1', name: MARK, category: 'Inne', value: 100, currency: 'PLN', note: '' };
  const p = await seedPortfolio(a, { name: MARK, holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }], transactions: [tx], snapshots: { [day(-1)]: 500 }, otherAssets: [asset] });
  const own = {
    '/api/watchlist': [{ id: 'w1', symbol: 'KGH.WA', name: MARK, alerts: [] }],
    '/api/goals': { goals: [{ id: 'g1', name: MARK, target: 1000 }] },
    '/api/portfolio-groups': { groups: [{ id: 'gr1', name: MARK, portfolioIds: [p.id] }] },
    '/api/insights': { 'PKO.WA': { text: MARK, savedAt: null } },
    '/api/journal': { theses: { 'PKO.WA': { text: MARK, updatedAt: day(-1) } }, retros: {} },
    '/api/settings': { settings: { myfund_fire_settings: MARK } },
    '/api/financials/manual': { symbol: 'PKO.WA', period: 'annual', data: { currency: 'PLN', periods: [{ label: MARK, date: '2025-12-31', revenue: 1 }] } },
  };
  for (const [path, data] of Object.entries(own)) expect((await a.post(path, { data })).ok(), path).toBeTruthy();
  const reads = ['/api/watchlist', '/api/goals', '/api/portfolio-groups', '/api/insights', '/api/journal', '/api/settings', '/api/portfolios',
    '/api/portfolios/all/data', `/api/portfolios/all/data?ids=${p.id}`, '/api/shared-portfolios', '/api/tax-losses', '/api/data', '/api/passkeys', '/api/widget-token',
    '/api/portfolio-alert', '/api/notification-tone', '/api/push/status', `/api/public-portfolios?portfolio_id=${p.id}`];
  const before = {};
  for (const path of [...reads, `/api/portfolios/${p.id}/data`]) before[path] = await (await a.get(path)).text();
  for (const path of Object.keys(own).filter(x => reads.includes(x))) expect(before[path], path).toContain(MARK);

  const { api: b } = await otherUser(baseURL, ip);
  for (const path of reads) {
    const body = await (await b.get(path)).text();
    expect(body, path).not.toContain(MARK);
    expect(body, path).not.toContain(p.id);
  }
  const statements = '/api/financials?symbol=PKO.WA&period=annual';
  expect(await (await a.get(statements)).text()).toContain(MARK);
  expect(await (await b.get(statements)).text()).not.toContain(MARK);
  for (const path of ['data', 'layout', 'access', 'changes']) expect((await b.get(`/api/portfolios/${p.id}/${path}`)).status(), path).toBe(403);
  expect((await b.get(`/api/share?portfolio_id=${p.id}`)).status()).toBe(404);

  // Zapisy drugiej osoby trafiają na jej konto, a w cudzy portfel nie trafiają wcale.
  for (const [path, data] of [['data', { portfolio: { holdings: [] }, transactions: [] }], ['layout', { layout: [] }]])
    expect((await b.post(`/api/portfolios/${p.id}/${path}`, { data })).status(), path).toBe(403);
  for (const data of [{ _method: 'DELETE' }, { name: 'x' }]) expect((await b.post(`/api/portfolios/${p.id}`, { data })).status()).toBe(403);
  await b.post('/api/portfolios/save-snapshots', { data: { [p.id]: { total: 9999, invested: 1 } } });
  // Te same identyfikatory wpisów na własnym portfelu nie ruszają cudzych.
  await seedPortfolio(b, { transactions: [{ ...tx, qty: 1, note: '' }], otherAssets: [{ ...asset, name: 'x', value: 1 }] });
  await b.post('/api/watchlist', { data: [] });
  await b.post('/api/goals', { data: { goals: [] } });
  await b.post('/api/portfolio-groups', { data: { groups: [] } });
  await b.post('/api/insights', { data: {} });
  await b.post('/api/journal', { data: { theses: {}, retros: {} } });
  await b.post('/api/settings', { data: { settings: { myfund_fire_settings: null } } });
  for (const [path, body] of Object.entries(before)) expect(await (await a.get(path)).text(), path).toBe(body);

  // Bez logowania nie ma nic.
  const nobody = await pwRequest.newContext({ baseURL });
  for (const path of reads) expect((await nobody.get(path)).status(), path).toBe(401);
  await nobody.dispose();
  await b.dispose();
});

test('konta: ta sama przeglądarka po wylogowaniu nie pamięta poprzedniej osoby, a ustawienia wracają do niej', async ({ page, context, user, baseURL, ip }) => {
  await seedPortfolio(context.request, { name: 'Portfel pierwszej', transactions: [{ id: 'k2', type: 'BUY', symbol: 'PKO.WA', qty: 1, price: 50, currency: 'PLN', date: day(-5) }], holdings: [{ symbol: 'PKO.WA', qty: 1, avgPrice: 50, currency: 'PLN' }] });
  const second = await otherUser(baseURL, ip);
  await seedPortfolio(second.api, { name: 'Portfel drugiej' });
  await context.clearCookies();
  await page.goto('/#login');
  await login(page, user.username);
  await page.evaluate(mark => {
    localStorage.setItem('myfund_folds', '{"dividends":true}');
    localStorage.setItem('myfund_fire_settings', mark);
    localStorage.setItem('myfund_pdf_report', mark);
    localStorage.setItem('marketdata_api_key', mark);
    localStorage.setItem('jakis_nowy_klucz', mark);
    localStorage.setItem('myfund_position_notes', JSON.stringify({ 'PKO.WA': { text: mark } }));
    localStorage.setItem('myfund_theme', 'light');
  }, MARK);
  await logout(page);
  const left = await stored(page);
  expect(JSON.stringify(left)).not.toMatch(new RegExp(`${MARK}|dividends|${user.username}`));
  expect(left.myfund_theme).toBe('light');                                   // wygląd należy do urządzenia

  await login(page, second.username);
  await expect(page.getByText('Portfel pierwszej')).toHaveCount(0);
  await page.goto('/portfolio'); await waitReady(page);
  expect(JSON.stringify(await stored(page))).not.toContain(MARK);
  for (const path of ['/api/settings', '/api/journal']) expect(await (await second.api.get(path)).text(), path).not.toContain(MARK);
  await logout(page);

  await login(page, user.username);
  const back = await stored(page);
  expect(back).toMatchObject({ myfund_folds: '{"dividends":true}', myfund_fire_settings: MARK });
  // Klucz do MarketData i dane do raportu PDF nie trafiają na serwer.
  expect(back.marketdata_api_key ?? back.myfund_pdf_report).toBeUndefined();
  expect(Object.keys((await json(context.request, '/api/settings')).settings)).not.toContain('myfund_pdf_report');
  await second.api.dispose();
});

test('konta: po wygaśnięciu sesji ta sama osoba zastaje ustawienia, inna już nie', async ({ page, context, user, baseURL, ip }) => {
  await seedPortfolio(context.request, {});
  const second = await otherUser(baseURL, ip);
  await seedPortfolio(second.api, {});
  await context.clearCookies();
  await page.goto('/#login');
  await login(page, user.username);
  await page.evaluate(m => localStorage.setItem('myfund_pdf_report', m), MARK);
  for (const [who, kept] of [[user.username, MARK], [second.username, undefined]]) {
    await context.clearCookies();
    await page.goto('/');
    await expect(page.getByText(/Sesja wygasła/)).toBeVisible();
    await login(page, who);
    expect((await stored(page)).myfund_pdf_report).toBe(kept);
  }
  await second.api.dispose();
});

test('konta: karta otwarta na jednym koncie nie zapisze danych na drugim', async ({ page, context, user, baseURL, ip }) => {
  await seedPortfolio(context.request, {});
  const second = await otherUser(baseURL, ip);
  await seedPortfolio(second.api, {});
  await context.clearCookies();
  await page.goto('/#login');
  await login(page, user.username);
  const firstAccount = await page.evaluate(() => localStorage.getItem('myfund_account'));
  expect(firstAccount).toBe(await accountOf(context.request));

  const tab = await context.newPage();
  await tab.goto('/');
  await waitReady(tab);
  await logout(tab);
  await expect(page.getByRole('heading', { name: 'Zaloguj się' })).toBeVisible();       // pierwsza karta też się wylogowała
  await login(tab, second.username);

  // Zapytanie spóźnionej karty: ciasteczko ma już druga osoba.
  const headers = { 'X-Account': firstAccount };
  const late = [{ id: 'z', symbol: 'KGH.WA', name: MARK, alerts: [] }];
  expect((await context.request.post('/api/watchlist', { headers, data: late })).status()).toBe(401);
  expect((await context.request.get('/api/portfolios', { headers })).status()).toBe(401);
  expect(await json(second.api, '/api/watchlist')).toEqual([]);
  expect((await context.request.get('/api/portfolios')).status()).toBe(200);
  await second.api.dispose();
});

test('konta: powiadomienia na urządzeniu dostaje tylko osoba, która jest na nim zalogowana', async ({ context, user, baseURL, ip }) => {
  const a = context.request;
  const { api: b, username: second } = await otherUser(baseURL, ip);
  const endpoint = `https://fcm.googleapis.com/fcm/send/${user.username}`;
  const subscribe = (api, e = endpoint) => api.post('/api/push/subscribe', { data: { subscription: { endpoint: e, keys: { p256dh: 'x', auth: 'y' } } } });
  const count = async api => (await json(api, '/api/push/status')).subscriptions;

  expect((await subscribe(a)).ok()).toBeTruthy();
  expect((await subscribe(a, `${endpoint}-telefon`)).ok()).toBeTruthy();
  expect(await count(a)).toBe(2);
  await subscribe(b);                                             // to samo urządzenie, inna osoba
  expect([await count(a), await count(b)]).toEqual([1, 1]);

  await b.post('/api/logout', { data: { endpoint } });
  await b.post('/api/login', { data: { username: second, password: PASSWORD } });
  expect(await count(b)).toBe(0);
  // Zmiana hasła wylogowuje i ucisza pozostałe urządzenia.
  expect((await a.post('/api/change-password', { data: { current_password: PASSWORD, new_password: 'Nowe-haslo-testowe-9' } })).ok()).toBeTruthy();
  expect(await count(a)).toBe(0);
  await b.dispose();
});
