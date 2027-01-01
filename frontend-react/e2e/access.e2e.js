// Dostęp do portfela dla innych osób: zaproszenie, role, odebranie dostępu.
import { request as pwRequest } from '@playwright/test';
import { test, expect, seedPortfolio, serverData, openApp, mockMarket, day } from './fixtures.js';
import { CONTRIBUTION_LIMITS } from '../src/utils/accounts.js';

const tx = { id: 'acc1', type: 'BUY', symbol: 'PKO.WA', qty: 10, price: 50, currency: 'PLN', date: day(-5) };

// Druga osoba: osobne konto i sesja.
async function otherUser(baseURL, ip) {
  const api = await pwRequest.newContext({ baseURL, extraHTTPHeaders: { 'X-Forwarded-For': ip.replace(/^10\./, '11.') } });
  const username = `e2e-klient-${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  const r = await api.post('/api/register', { data: { username, password: 'Haslo-testowe-123' } });
  expect(r.ok()).toBeTruthy();
  return { api, username };
}
const invite = async (request, pid, role) => (await (await request.post(`/api/portfolios/${pid}/access`, { data: { action: 'invite', role } })).json()).token;

test('dostęp: podgląd nie zapisuje, edycja zapisuje, obcy nic nie widzi', async ({ context, user, baseURL, ip }) => {
  const owner = context.request;
  const p = await seedPortfolio(owner, { holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }], transactions: [tx] });
  const { api, username } = await otherUser(baseURL, ip);
  const url = `/api/portfolios/${p.id}`;
  const status = async (method, path, data) => (await api[method](path, data ? { data } : undefined)).status();

  // Obcy: nic.
  for (const path of ['/data', '/access', '/changes']) expect(await status('get', url + path)).toBe(403);
  expect(await status('post', `${url}/data`, {})).toBe(403);
  expect(await status('post', `${url}/access`, { action: 'invite', role: 'editor' })).toBe(403);
  expect(await status('post', `${url}/leave`, {})).toBe(403);
  expect(await status('post', '/api/invite/accept', { token: 'zmyslony-kod-zaproszenia' })).toBe(404);

  // Zaproszenie do podglądu: raz użyte przestaje działać, właściciel nie zaprasza sam siebie.
  const token = await invite(owner, p.id, 'viewer');
  expect((await owner.post('/api/invite/read', { data: { token } })).status()).toBe(409);
  expect(await (await api.post('/api/invite/read', { data: { token } })).json()).toEqual({ name: 'Testowy', owner: user.username, role: 'viewer' });
  expect(await (await api.post('/api/invite/accept', { data: { token } })).json()).toEqual({ id: p.id });
  expect(await status('post', '/api/invite/accept', { token })).toBe(404);

  // Podgląd: czyta, ale nie zapisuje, nie zarządza dostępem ani portfelem.
  const data = await serverData(api, p.id);
  expect(data._role).toBe('viewer');
  expect(data.transactions).toHaveLength(1);
  expect(await status('post', `${url}/data`, { ...data, transactions: [] })).toBe(403);
  expect(await status('get', `${url}/access`)).toBe(403);
  expect(await status('post', `${url}/access`, { action: 'role', username, role: 'editor' })).toBe(403);
  expect(await status('post', url, { _method: 'DELETE' })).toBe(403);
  expect(await status('post', '/api/share', { portfolio_id: p.id })).toBe(404);
  await api.post('/api/portfolios/save-snapshots', { data: { [p.id]: { total: 1, invested: 1 } } });
  expect((await serverData(owner, p.id)).snapshots ?? {}).toEqual({});
  // Cudzy portfel nie wchodzi do własnej listy ani sumy „Wszystkie”.
  expect((await (await api.get('/api/portfolios')).json()).map(x => x.id)).not.toContain(p.id);
  expect((await serverData(api, 'all')).transactions).toEqual([]);
  expect(await (await api.get('/api/shared-portfolios')).json()).toMatchObject([{ id: p.id, name: 'Testowy', owner: user.username, role: 'viewer' }]);

  // Edycja: zapisuje i widać w historii, kto to zrobił.
  await owner.post(`${url}/access`, { data: { action: 'role', username, role: 'editor' } });
  const sell = { ...tx, id: 'acc2', type: 'SELL', price: 60, date: day(-1) };
  expect(await status('post', `${url}/data`, { ...data, transactions: [...data.transactions, sell] })).toBe(200);
  const [last] = await (await owner.get(`${url}/changes`)).json();
  expect(last).toMatchObject({ who: username, items: [{ kind: 'tx', op: 'add', item: { type: 'SELL', price: 60 } }] });
  expect(await status('post', url, { _method: 'DELETE' })).toBe(403);

  // Odebranie dostępu działa od razu; anulowane zaproszenie też.
  await owner.post(`${url}/access`, { data: { action: 'remove', username } });
  expect(await status('get', `${url}/data`)).toBe(403);
  const second = await invite(owner, p.id, 'editor');
  const { members, invites } = await (await owner.get(`${url}/access`)).json();
  expect(members).toEqual([]);
  await owner.post(`${url}/access`, { data: { action: 'cancel', id: invites[0].id } });
  expect(await status('post', '/api/invite/accept', { token: second })).toBe(404);
  await api.dispose();
});

test('opisy i etykiety: każdy widzi tylko swoje, także w historii zmian', async ({ context, user: _user, baseURL, ip }) => {
  const owner = context.request;
  const p = await seedPortfolio(owner, { transactions: [{ ...tx, note: 'prywatne właściciela', labels: ['tajna'] }] });
  const { api } = await otherUser(baseURL, ip);
  const url = `/api/portfolios/${p.id}`;
  await api.post('/api/invite/accept', { data: { token: await invite(owner, p.id, 'editor') } });
  const guest = await serverData(api, p.id);
  expect(JSON.stringify(guest)).not.toMatch(/prywatne|tajna|memberNotes/);
  // Edycja przez gościa: kwota się zmienia, opis właściciela zostaje, a opis gościa widzi tylko on.
  expect((await api.post(`${url}/data`, { data: { ...guest, transactions: [{ ...guest.transactions[0], price: 55, note: 'uwaga gościa' }] } })).ok()).toBeTruthy();
  const mine = await serverData(owner, p.id);
  expect(mine.transactions[0]).toMatchObject({ price: 55, note: 'prywatne właściciela', labels: ['tajna'] });
  expect(JSON.stringify(mine)).not.toMatch(/uwaga gościa|memberNotes/);
  expect((await serverData(api, p.id)).transactions[0].note).toBe('uwaga gościa');
  // Zapis właściciela nie kasuje opisu gościa; suma „Wszystkie” też go nie zdradza.
  await owner.post(`${url}/data`, { data: { ...mine, transactions: [{ ...mine.transactions[0], note: 'nowy właściciela' }] } });
  expect((await serverData(api, p.id)).transactions[0].note).toBe('uwaga gościa');
  expect(JSON.stringify(await serverData(owner, 'all'))).not.toMatch(/uwaga gościa|memberNotes/);
  const changes = async who => JSON.stringify(await (await who.get(`${url}/changes`)).json());
  expect(await changes(owner)).not.toContain('uwaga gościa');
  expect(await changes(owner)).toContain('nowy właściciela');
  expect(await changes(api)).not.toMatch(/właściciela/);
  expect(await changes(api)).toContain('uwaga gościa');
  // Opis przelewu z pliku biura (starsza wersja aplikacji) nie trafia do bazy.
  const now = await serverData(owner, p.id);
  await owner.post(`${url}/data`, { data: { ...now, transactions: [...now.transactions, { id: 'x1', type: 'CASH', symbol: '', qty: null, price: 100, currency: 'PLN', date: day(-1), importId: 'imp_1', brokerPositionId: '7', note: 'Transfer from 7654321 to 1234567' }] } });
  expect((await serverData(owner, p.id)).transactions.find(t => t.brokerPositionId === '7').note).toBe('Transfer');
  await api.dispose();
});

test('zaproszenie przez aplikację: link, przyjęcie, podgląd bez edycji, historia', async ({ page, browser, context, user, baseURL, ip }) => {
  const snapshots = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [day(-40 + i), 1000 + i * 5]));
  const p = await seedPortfolio(context.request, {
    name: 'Emerytura', holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }], transactions: [tx], snapshots,
    extra: { snapshotsCapital: Object.fromEntries(Object.keys(snapshots).map(d => [d, 900])) },
  });
  await openApp(page, user, { portfolioId: p.id, path: '/settings?tab=account' });
  await page.getByRole('button', { name: 'Dostęp: Emerytura' }).click();
  await page.getByRole('button', { name: 'Utwórz link z zaproszeniem' }).click();
  const link = await page.getByTestId('invite-link').innerText();

  const guest = await otherUser(baseURL, ip);
  const ctx = await browser.newContext({ storageState: await guest.api.storageState(), baseURL, viewport: { width: 390, height: 844 }, extraHTTPHeaders: { 'X-Forwarded-For': ip } });
  await mockMarket(ctx);
  const g = await ctx.newPage();
  await openApp(g, guest, { path: link.replace(/^https?:\/\/[^/]+/, '') });
  await expect(g.locator('main')).toContainText(`${user.username} udostępnia Ci portfel „Emerytura”`);
  await g.getByRole('button', { name: 'Przyjmij' }).click();
  await expect(g.locator('main')).toContainText(`${user.username} · tylko podgląd`);
  // Podgląd: bez dodawania, publicznego linku i edycji gotówki.
  await expect(g.locator('main').getByRole('button', { name: 'Sesja GPW' })).toBeVisible();
  for (const name of ['Dodaj', 'Udostępnij']) await expect(g.locator('main').getByRole('button', { name, exact: true })).toHaveCount(0);
  await g.locator('main').getByRole('button', { name: /^Gotówka/ }).click();
  await expect(g.getByRole('dialog')).toHaveCount(0);
  await g.goto('/transactions');
  await expect(g.locator('main')).toContainText('PKO.WA');
  await expect(g.getByRole('button', { name: 'Dodaj', exact: true })).toBeDisabled();
  await g.getByRole('button', { name: 'Historia zmian' }).click();
  await expect(g.getByRole('dialog')).toContainText(/dodano\s*Kupno PKO\.WA · 10 × 50 PLN/);
  await g.goto('/portfolio');
  await expect(g.locator('main')).toContainText('PKO.WA');
  await expect(g.locator('main').getByRole('button', { name: 'Dodaj' })).toHaveCount(0);
  await g.goto('/clients');
  await expect(g.locator('main')).toContainText(/1\s195\szł/);
  await expect(g.locator('main')).toContainText('+14,4%');   // +150 zł od 1045 zł

  await page.getByRole('dialog').getByRole('button', { name: 'Zamknij' }).last().click();
  await page.getByRole('button', { name: 'Dostęp: Emerytura' }).click();
  await page.getByRole('button', { name: `Odbierz dostęp: ${guest.username}` }).click();
  await expect(page.getByRole('dialog')).toContainText('Nikt poza Tobą nie widzi tego portfela');
  await g.goto('/');
  await expect(g.locator('main')).not.toContainText('tylko podgląd');
  await ctx.close();
  await guest.api.dispose();
});

test('usunięcie konta: hasło, potwierdzenie, dane znikają także osobie z dostępem', async ({ page, context, user, baseURL, ip }) => {
  const owner = context.request;
  const { api, username } = await otherUser(baseURL, ip);
  const mine = await seedPortfolio(owner, { transactions: [tx] });
  await api.post('/api/invite/accept', { data: { token: await invite(owner, mine.id, 'viewer') } });
  // Portfel drugiej osoby, w którym właściciel usuwanego konta coś zmienił — ma przetrwać, bez jego nazwy.
  const theirs = await seedPortfolio(api, { name: 'Cudzy' });
  await owner.post('/api/invite/accept', { data: { token: await invite(api, theirs.id, 'editor') } });
  const data = await serverData(owner, theirs.id);
  expect((await owner.post(`/api/portfolios/${theirs.id}/data`, { data: { ...data, transactions: [tx] } })).ok()).toBeTruthy();

  await openApp(page, user, { path: '/settings' });
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Usuń konto' }) });
  const remove = async password => {
    await form.getByLabel('Aktualne hasło').fill(password);
    await form.getByRole('button', { name: 'Usuń konto' }).click();
    await page.getByRole('button', { name: 'Tak, usuń wszystko' }).click();
  };
  await remove('zle-haslo-123');
  await expect(page.getByText('Aktualne hasło jest nieprawidłowe')).toBeVisible();
  await remove(user.password);
  await expect(page.getByRole('heading', { name: 'Zaloguj się' })).toBeVisible();

  const login = await owner.post('/api/login', { data: user });
  expect(login.status()).toBe(401);
  expect(await (await api.get('/api/shared-portfolios')).json()).toEqual([]);
  expect((await api.get(`/api/portfolios/${mine.id}/data`)).status()).toBe(403);
  expect((await serverData(api, theirs.id)).transactions).toHaveLength(1);
  const [last] = await (await api.get(`/api/portfolios/${theirs.id}/changes`)).json();
  expect(last.who).toBe('usunięte konto');
  expect(username).not.toBe(user.username);
  // Ta sama nazwa założona od nowa jest pusta.
  expect((await owner.post('/api/register', { data: user })).ok()).toBeTruthy();
  expect(await (await owner.get('/api/portfolios')).json()).toEqual([]);
  await api.dispose();
});

test('przegląd AI: przed pierwszym wysłaniem danych pyta o zgodę', async ({ page, context, user }) => {
  await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 50, currency: 'PLN' }], transactions: [tx] });
  let sent = 0;
  await context.route('**/api/portfolio-review', r => { sent += 1; return r.fulfill({ contentType: 'text/event-stream', body: 'data: {"text":"Przegląd gotowy."}\n\ndata: [DONE]\n\n' }); });
  await openApp(page, user, { path: '/ai' });
  const tab = page.getByRole('tab', { name: 'Przegląd portfela' });
  await tab.click();
  await page.getByRole('button', { name: 'Generuj przegląd' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('Groq (USA)');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Anuluj' }).click();
  expect(sent).toBe(0);
  await page.getByRole('button', { name: 'Generuj przegląd' }).click();
  await page.getByRole('button', { name: 'Wyślij i przygotuj przegląd' }).click();
  await expect(page.getByText('Przegląd gotowy.')).toBeVisible();
  expect(sent).toBe(1);
  await page.reload(); await tab.click();
  await page.getByRole('button', { name: 'Generuj przegląd' }).click();
  await expect(page.getByText('Przegląd gotowy.')).toBeVisible();
});

test('konto OIPE: zakładanie w oknie, limit wpłat', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {});
  await openApp(page, user, { portfolioId: p.id, path: '/' });
  await page.getByRole('button', { name: /Testowy/ }).first().click();
  await page.getByRole('button', { name: /Nowy portfel/ }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('textbox').first().fill('Emerytura EU');
  await dlg.getByText('OIPE', { exact: true }).click();
  await dlg.getByRole('button', { name: 'Utwórz portfel' }).click();
  await expect.poll(async () => (await (await context.request.get('/api/portfolios')).json()).map(x => x.accountType)).toContain('OIPE');
  await page.getByRole('link', { name: 'Portfel', exact: true }).first().click();
  const limit = CONTRIBUTION_LIMITS.OIPE[day().slice(0, 4)].toLocaleString('pl-PL', { minimumFractionDigits: 2, useGrouping: 'always' });
  await expect(page.getByText(`${limit} zł`)).toBeVisible();
});

test('ten sam identyfikator zapisany naraz w kilku portfelach: każdy zachowuje swoją transakcję', async ({ context, user: _user }) => {
  const id = `naraz${Date.now()}`;
  const list = await Promise.all(Array.from({ length: 8 }, (_, i) => context.request.post('/api/portfolios', { data: { name: `P${i}`, currency: 'PLN' } }).then(r => r.json())));
  await Promise.all(list.map((p, i) => context.request.post(`/api/portfolios/${p.id}/data`, { data: { portfolio: { holdings: [] }, transactions: [{ ...tx, id, price: 100 + i }], cash: {} } })));
  const saved = await Promise.all(list.map(p => serverData(context.request, p.id)));
  expect(saved.map(d => d.transactions.map(t => t.price))).toEqual(list.map((_, i) => [100 + i]));
});
