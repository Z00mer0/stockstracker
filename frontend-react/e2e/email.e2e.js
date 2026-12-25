// Konto na e-mail na prawdziwym serwerze; dostawca poczty podstawiony (MAIL_API w playwright.config.js).
import http from 'node:http';
import { test, expect, openApp, closeOverlays, seedPortfolio } from './fixtures.js';

const inbox = [];
let server, down = false;
test.describe.configure({ mode: 'serial' });
test.beforeAll(() => new Promise(done => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; }).on('end', () => {
      if (!down) { const m = JSON.parse(body); inbox.push({ to: m.to[0].email, subject: m.subject, text: m.textContent }); }
      res.statusCode = down ? 500 : 201; res.end('{}');
    });
  }).listen(8798, '127.0.0.1', done);
}));
test.afterAll(() => server.close());

const mails = to => inbox.filter(m => m.to === to);
async function codeFor(to, n) {
  await expect.poll(() => mails(to).length).toBe(n);
  return mails(to)[n - 1].subject.match(/^\d{6}/)[0];
}
const address = () => `e2e.${Date.now().toString(36)}${Math.floor(Math.random() * 1e6)}@example.com`;
const PW = 'Haslo-testowe-123', PW2 = 'Nowe-haslo-testowe-456';
const wrong = code => (code === '000000' ? '111111' : '000000');

test('konto na e-mail: kod, błędny kod, wejście, wylogowanie i nowe hasło', async ({ page, context }) => {
  const email = address();
  await page.goto('/#register');
  await page.getByPlaceholder('jan@example.com').fill(email.toUpperCase());
  const pw = page.locator('input[type=password]');
  await pw.nth(0).fill(PW); await pw.nth(1).fill(PW);

  // Awaria poczty: komunikat, formularz zostaje
  down = true;
  await page.getByRole('button', { name: 'Wyślij kod' }).click();
  await expect(page.getByText('Nie udało się wysłać e-maila')).toBeVisible();
  down = false;
  await page.getByRole('button', { name: 'Wyślij kod' }).click();
  await expect(page.getByText(`Wysłaliśmy kod na ${email}`)).toBeVisible();
  const code = await codeFor(email, 1);
  await page.getByPlaceholder('123456').fill(wrong(code));
  await page.getByRole('button', { name: 'Utwórz konto' }).click();
  await expect(page.getByText('Kod jest nieprawidłowy albo wygasł')).toBeVisible();
  await page.getByPlaceholder('123456').fill(code);
  await page.getByRole('button', { name: 'Utwórz konto' }).click();
  await expect(page.getByRole('link', { name: 'Start', exact: true }).first()).toBeVisible();
  expect(await (await context.request.get('/api/email')).json()).toEqual({ enabled: true, email });

  // Ten sam adres drugi raz: aplikacja odpowiada jak zawsze, w wiadomości nie ma kodu
  expect((await context.request.post('/api/email/code', { data: { email, kind: 'register' } })).status()).toBe(200);
  await expect.poll(() => mails(email).length).toBe(2);
  expect(mails(email)[1].subject).toBe('Masz już konto w Zyskomierzu');
  expect(mails(email)[1].text).not.toMatch(/\d{6}/);

  // Nowe hasło kodem z e-maila; stare przestaje działać, a otwarta sesja się kończy
  await context.clearCookies();
  await page.evaluate(() => localStorage.clear());
  await page.goto('/');
  await page.getByText('Zapomniałeś hasła?').click();
  await page.getByPlaceholder('jan@example.com').fill(email);
  await page.getByRole('button', { name: 'Wyślij kod' }).click();
  await expect(page.getByText(`Jeśli ${email} ma konto`)).toBeVisible();
  await page.getByPlaceholder('123456').fill(await codeFor(email, 3));
  await pw.nth(0).fill(PW2); await pw.nth(1).fill(PW2);
  await page.getByRole('button', { name: 'Ustaw nowe hasło' }).click();
  await expect(page.getByText('Hasło zmienione')).toBeVisible();
  expect((await context.request.post('/api/login', { data: { username: email, password: PW } })).status()).toBe(401);
  await expect(page.getByText('E-mail lub nazwa użytkownika')).toBeVisible();
  await page.locator('input[autocomplete=username]').fill(email);
  await pw.first().fill(PW2);
  await page.getByRole('button', { name: 'Zaloguj', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Start', exact: true }).first()).toBeVisible();
  expect((await context.request.post('/api/account/delete', { data: { password: PW2 } })).ok()).toBeTruthy();
});

test('kod: pięć prób, jednorazowość, limit wysyłek i brak śladu, że adresu nie ma', async ({ context }) => {
  const api = context.request, email = address(), post = (path, data) => api.post(`/api/email/${path}`, { data: { email, ...data } });
  // Nieznany adres przy odzyskiwaniu: taka sama odpowiedź, bez wiadomości
  expect((await post('code', { kind: 'reset' })).status()).toBe(200);
  expect((await post('code', { kind: 'register' })).status()).toBe(200);
  const code = await codeFor(email, 1);
  for (let i = 0; i < 5; i++) expect((await post('register', { code: wrong(code), password: PW })).status()).toBe(400);
  expect((await post('register', { code, password: PW })).status()).toBe(400);      // po pięciu próbach nawet dobry kod nie działa
});

test('kod nie działa drugi raz, a szósta wysyłka na dobę jest ostatnia', async ({ context }) => {
  const api = context.request, email = address(), post = (path, data) => api.post(`/api/email/${path}`, { data: { email, ...data } });
  for (let i = 0; i < 6; i++) expect((await post('code', { kind: 'register' })).status()).toBe(200);
  expect((await post('code', { kind: 'register' })).status()).toBe(429);
  const old = await codeFor(email, 6).then(() => mails(email)[4].subject.slice(0, 6)), code = mails(email)[5].subject.slice(0, 6);
  if (old !== code) expect((await post('register', { code: old, password: PW })).status()).toBe(400);
  expect((await post('register', { code, password: PW })).status()).toBe(200);
  expect((await post('register', { code, password: PW })).status()).toBe(400);
  expect((await api.post('/api/account/delete', { data: { password: PW } })).ok()).toBeTruthy();
});

test('istniejące konto: dodanie i zmiana adresu, cudzy adres odrzucony', async ({ page, context, user, browser }) => {
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 41, currency: 'PLN' }] });
  const first = address(), second = address(), main = page.locator('main');
  await openApp(page, user, { portfolioId: p.id, path: '/settings?section=account' });
  const card = main.locator('form').filter({ hasText: 'Dodaj e-mail' });
  await card.getByLabel('E-mail').fill(first);
  await card.getByLabel('Aktualne hasło').fill('zle-haslo-123');
  await card.getByRole('button', { name: 'Wyślij kod' }).click();
  await expect(card.getByText('Aktualne hasło jest nieprawidłowe')).toBeVisible();
  expect(mails(first)).toEqual([]);
  await card.getByLabel('Aktualne hasło').fill(user.password);
  await card.getByRole('button', { name: 'Wyślij kod' }).click();
  await card.getByLabel('Kod z e-maila').fill(await codeFor(first, 1));
  await card.getByRole('button', { name: 'Potwierdź adres' }).click();
  await expect(main).toContainText(`Logujesz się adresem ${first}`);
  expect((await context.request.post('/api/login', { data: { username: first, password: user.password } })).ok()).toBeTruthy();

  // Cudza sesja nie użyje kodu wysłanego dla tego konta
  const post = (path, data) => context.request.post(`/api/email/${path}`, { data });
  await post('code', { email: second, kind: 'link', password: user.password });
  const code = await codeFor(second, 1);
  const other = await browser.newContext({ baseURL: 'http://localhost:5173', extraHTTPHeaders: { 'X-Forwarded-For': '10.9.8.7' } });
  expect((await other.request.post('/api/register', { data: { username: `${user.username}b`, password: PW } })).ok()).toBeTruthy();
  expect((await other.request.post('/api/email/link', { data: { email: second, code } })).status()).toBe(400);
  await other.close();
  expect((await post('link', { email: second, code })).ok()).toBeTruthy();
  await expect.poll(() => mails(first).at(-1).subject).toBe('Zmieniono adres e-mail w Zyskomierzu');
  await page.reload(); await closeOverlays(page);
  await expect(main).toContainText(`Logujesz się adresem ${second}`);
});
