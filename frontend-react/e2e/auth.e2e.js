// Konto: rejestracja, logowanie, wylogowanie, reset hasła kodem odzyskiwania,
// logowanie dwuetapowe, wersja demo.
import crypto from 'node:crypto';
import { test, expect, openApp, closeOverlays, seedPortfolio } from './fixtures.js';

// Kod TOTP jak w aplikacji na telefonie (RFC 6238, SHA1, 6 cyfr, 30 s).
function totp(secret, offset = 0) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret.replace(/\s/g, '')) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)));
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + offset));
  const mac = crypto.createHmac('sha1', key).update(msg).digest();
  const o = mac[mac.length - 1] & 0xf;
  return String((mac.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}

async function loginForm(page, username, password) {
  await page.locator('input[autocomplete=username]').fill(username);
  await page.locator('input[type=password]').first().fill(password);
  await page.getByRole('button', { name: /^Zaloguj(?! przez)/ }).click();
}

async function logout(page) {
  await page.goto('/settings');
  await closeOverlays(page);
  await page.locator('main').getByRole('button', { name: 'Wyloguj', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Zaloguj się' })).toBeVisible();
}

test('rejestracja w formularzu pokazuje kody odzyskiwania i wpuszcza do aplikacji', async ({ page }) => {
  const username = `reg${Date.now().toString(36)}`;
  // Serwer bez skonfigurowanej poczty: konto na nazwę użytkownika (na e-mail: email.e2e.js).
  await page.route('**/api/terms', r => r.fulfill({ contentType: 'application/json', body: '{"version":"","accepted":true,"mail":false}' }));
  await page.goto('/#login');
  await page.getByText('Zarejestruj się').click();
  await expect(page.getByRole('heading', { name: 'Załóż konto' })).toBeVisible();
  await page.getByPlaceholder(/nazwa|użytkownik|username/i).first().fill(username);
  const pw = page.locator('input[type=password]');
  await pw.nth(0).fill('Bardzo-dlugie-haslo-1');
  await pw.nth(1).fill('Inne-haslo-xxxxxxxx');
  await expect(page.getByText('Hasła nie są identyczne')).toBeVisible();
  await pw.nth(1).fill('Bardzo-dlugie-haslo-1');
  await expect(page.getByText('Hasła zgodne')).toBeVisible();
  await page.getByRole('button', { name: /Utwórz konto/ }).click();
  // Kody odzyskiwania przed wejściem do aplikacji: 8 kodów XXXX-XXXX
  await expect(page.getByRole('button', { name: /Zapisałem kody/ })).toBeVisible();
  expect((await page.locator('body').innerText()).match(/\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/g)?.length).toBeGreaterThanOrEqual(8);
  await page.getByRole('button', { name: /Zapisałem kody/ }).click();
  await expect(page.getByRole('link', { name: 'Start', exact: true }).first()).toBeVisible();
});

test('logowanie: złe hasło, poprawne hasło, wylogowanie', async ({ page, context, user }) => {
  // Konto bez portfela dostaje po kreatorze okno „Nowy portfel” — tu niepotrzebne.
  await seedPortfolio(context.request, {});
  await context.clearCookies();
  await page.goto('/#login');
  await loginForm(page, user.username, 'zle-haslo-123');
  await expect(page.getByText('Błędny login lub hasło')).toBeVisible();
  // Lista kont nie jest publiczna (audyt 12.2026: /api/users zwracało loginy bez logowania).
  const users = await page.request.get('/api/users');
  expect(users.status()).not.toBe(200);
  expect(await users.text()).not.toContain(user.username);
  await loginForm(page, user.username, user.password);
  await expect(page.getByRole('link', { name: 'Start', exact: true }).first()).toBeVisible();
  await logout(page);
  // Po wylogowaniu sesja nie działa. Aplikacja wysyła /api/logout w tle
  // i od razu pokazuje logowanie — czekamy, aż serwer unieważni sesję.
  await expect.poll(async () => (await page.request.get('/api/portfolios')).status(), { timeout: 10_000 }).toBe(401);
});

test('reset hasła kodem odzyskiwania; kod działa tylko raz', async ({ page, context, user }) => {
  // Kody dostaje się w Ustawieniach po podaniu hasła.
  await seedPortfolio(context.request, {});
  await openApp(page, user, { path: '/settings' });
  const card = page.locator('form').filter({ has: page.getByRole('button', { name: 'Wygeneruj nowe kody' }) });
  await card.getByLabel('Aktualne hasło').fill('zle-haslo-123');
  await card.getByRole('button').click();
  await expect(page.getByText('Aktualne hasło jest nieprawidłowe')).toBeVisible();
  await card.getByLabel('Aktualne hasło').fill(user.password);
  await card.getByRole('button').click();
  const shown = page.locator('main span.select-all.font-mono');
  await expect(shown).toHaveCount(8);
  const codes = await shown.allInnerTexts();
  await context.clearCookies();
  await page.goto('/');
  await page.getByText('Zapomniałeś hasła?').click();
  await expect(page.getByRole('heading', { name: 'Odzyskaj dostęp' })).toBeVisible();
  await page.getByText('Mam kod odzyskiwania').click();
  await page.getByPlaceholder(/nazwa|użytkownik|username/i).first().fill(user.username);
  await page.getByPlaceholder('XXXX-XXXX').fill(codes[0]);
  const pw = page.locator('input[type=password]');
  await pw.nth(0).fill('Nowe-haslo-po-resecie');
  await pw.nth(1).fill('Nowe-haslo-po-resecie');
  await page.getByRole('button', { name: /Ustaw nowe hasło/ }).click();
  await expect(page.getByText('Hasło zmienione. Zaloguj się nowym hasłem.')).toBeVisible();
  await loginForm(page, user.username, 'Nowe-haslo-po-resecie');
  await expect(page.getByRole('link', { name: 'Start', exact: true }).first()).toBeVisible();
  // ten sam kod drugi raz
  const again = await context.request.post('/api/reset-password', { data: { username: user.username, recovery_code: codes[0], new_password: 'Jeszcze-inne-haslo' } });
  expect(again.status()).toBe(401);
});

test('logowanie dwuetapowe: włączenie, logowanie z kodem, wyłączenie', async ({ page, context, user }) => {
  await seedPortfolio(context.request, {});
  await openApp(page, user, { path: '/settings' });
  await page.getByRole('button', { name: 'Włącz logowanie dwuetapowe' }).click();
  await expect(page.getByAltText('Kod QR do aplikacji uwierzytelniającej')).toBeVisible();
  const secret = (await page.locator('span.select-all.font-mono').first().innerText()).replace(/\s/g, '');
  await page.locator('form').filter({ has: page.getByRole('button', { name: 'Potwierdź i włącz' }) }).getByLabel('Aktualne hasło').fill(user.password);
  await page.getByPlaceholder('123 456').fill('000000');
  await page.getByRole('button', { name: 'Potwierdź i włącz' }).click();
  await expect(page.getByText(/Nieprawidłowy kod/)).toBeVisible();
  await page.getByPlaceholder('123 456').fill(totp(secret));
  await page.getByRole('button', { name: 'Potwierdź i włącz' }).click();
  await expect(page.getByText('Logowanie dwuetapowe włączone.')).toBeVisible();

  await logout(page);
  await loginForm(page, user.username, user.password);
  await expect(page.getByText('Hasło poprawne. Wpisz kod z aplikacji uwierzytelniającej.')).toBeVisible();
  await page.getByPlaceholder('123 456').fill('111111');
  await page.getByRole('button', { name: /^Zaloguj(?! przez)/ }).click();
  await expect(page.getByText('Nieprawidłowy kod')).toBeVisible();
  const loginStep = Math.floor(Date.now() / 30000) + 1;
  await page.getByPlaceholder('123 456').fill(totp(secret, 1));
  await page.getByRole('button', { name: /^Zaloguj(?! przez)/ }).click();
  await expect(page.getByRole('link', { name: 'Start', exact: true }).first()).toBeVisible();

  // Wyłączenie: hasło + kod (ten z logowania nie zadziała drugi raz — następny)
  await page.goto('/settings'); await closeOverlays(page);
  await page.getByRole('button', { name: 'Wyłącz logowanie dwuetapowe' }).click();
  const form = page.locator('form').filter({ hasText: 'Zamiast kodu z aplikacji' });
  await form.getByLabel('Aktualne hasło').fill(user.password);
  while (Math.floor(Date.now() / 30000) < loginStep) await page.waitForTimeout(1000);
  await form.getByPlaceholder('123 456').fill(totp(secret, 1));
  await form.getByRole('button', { name: 'Wyłącz logowanie dwuetapowe' }).click();
  await expect(page.getByText('Logowanie dwuetapowe wyłączone.')).toBeVisible();
  expect((await (await context.request.get('/api/2fa')).json()).enabled).toBe(false);
});

test('wersja demo startuje z przykładowym portfelem', async ({ page }) => {
  await page.goto('/#login');
  await page.getByRole('button', { name: /Wypróbuj wersję demo/ }).click();
  await expect(page.getByRole('link', { name: 'Start', exact: true }).first()).toBeVisible();
  await page.goto('/portfolio');
  await closeOverlays(page);
  await expect(page.locator('table tbody tr').first()).toBeVisible();
});

test('Face ID (passkey): dodanie w Ustawieniach i logowanie bez hasła', async ({ page, context, user }) => {
  // Wirtualny czytnik biometryczny Chromium — udaje Face ID z kluczem na urządzeniu.
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
    protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true,
  } });
  await seedPortfolio(context.request, {});
  await openApp(page, user, { path: '/settings' });
  const add = page.getByRole('button', { name: 'Dodaj na tym urządzeniu' });
  await expect(add).toBeDisabled();
  await page.locator('form').filter({ has: add }).getByLabel('Aktualne hasło').fill(user.password);
  await add.click();
  await expect(page.getByText(/Gotowe — przy następnym logowaniu/)).toBeVisible();
  const keys = await (await context.request.get('/api/passkeys')).json();
  expect(keys).toHaveLength(1);

  await logout(page);
  await page.getByRole('button', { name: 'Zaloguj przez Face ID' }).click();
  await expect(page.getByRole('link', { name: 'Start', exact: true }).first()).toBeVisible();
  const after = await (await page.request.get('/api/passkeys')).json();
  expect(after[0].lastUsed).toBeTruthy();

  // Usunięcie klucza z listy
  await page.goto('/settings'); await closeOverlays(page);
  await page.getByRole('button', { name: /Usuń klucz/ }).click();
  await expect.poll(async () => (await (await page.request.get('/api/passkeys')).json()).length).toBe(0);
});
