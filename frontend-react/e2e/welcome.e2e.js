// Pierwsze wejście nowej osoby: powitanie, przykładowy portfel i puste ekrany.
import { test, expect, openApp, serverData, closeOverlays, wizardHandler, seedPortfolio } from './fixtures.js';

const portfolios = async context => (await context.request.get('/api/portfolios')).json();
const welcome = async (page, user) => {
  await page.removeLocatorHandler(wizardHandler.get(page));
  await page.addInitScript(name => { localStorage.setItem('myfund_authed', '1'); localStorage.setItem('myfund_display_name', name); localStorage.setItem('myfund_language', 'pl'); }, user.username);
  await page.goto('/#login'); await page.reload();
  const dlg = page.getByRole('dialog', { name: 'Witaj w Zyskomierzu!' });
  await expect(dlg).toBeVisible({ timeout: 20_000 });
  return dlg;
};

test('powitanie → plik z biura: portfel, import i gotowe pozycje', async ({ page, context, user }) => {
  await (await welcome(page, user)).getByRole('button', { name: /Wgraj plik z biura/ }).click();
  const create = page.getByRole('dialog', { name: 'Nowy portfel' });
  await expect(create).toContainText('Wybierz walutę rachunku, z którego masz plik.');
  await expect(create.getByLabel('Nazwa')).toHaveValue('Mój portfel');
  await create.getByRole('button', { name: 'Utwórz' }).click();
  const dlg = page.getByRole('dialog', { name: 'Import z pliku' });
  await dlg.locator('input[type=file]').setInputFiles({ name: 'h.csv', mimeType: 'text/csv', buffer: Buffer.from('Data;Typ;Symbol;Ilość;Cena;Waluta\n2026-01-10;Wpłata;;;5000;PLN\n2026-02-01;Kupno;PKO.WA;20;50;PLN') });
  await dlg.getByRole('button', { name: 'Importuj (2)' }).click();
  await page.getByRole('dialog', { name: 'Import gotowy' }).getByRole('button', { name: 'Zobacz portfel' }).click();
  await expect(page.locator('main')).toContainText('PKO.WA');
  const list = await portfolios(context);
  expect(list.map(p => [p.name, p.currency])).toEqual([['Mój portfel', 'PLN']]);
  const d = await serverData(context.request, list[0].id);
  expect([d.portfolio.holdings.map(h => [h.symbol, h.qty]), d.cash.PLN]).toEqual([[['PKO.WA', 20]], 4000]);
  await page.reload();
  await page.waitForTimeout(1500);
  await expect(page.getByRole('dialog')).toHaveCount(0);      // powitanie nie wraca
});

test('powitanie → ręcznie: portfel i okno dodawania spółki', async ({ page, context, user }) => {
  await (await welcome(page, user)).getByRole('button', { name: /Dodaj spółki ręcznie/ }).click();
  const create = page.getByRole('dialog', { name: 'Nowy portfel' });
  await expect(create).not.toContainText('Wybierz walutę rachunku');
  await create.getByRole('button', { name: 'Utwórz' }).click();
  await expect(page.getByRole('dialog', { name: /Dodaj/ })).toBeVisible();
  expect(await portfolios(context)).toHaveLength(1);
});

test('powitanie → przykład: gotowy portfel, a potem przejście do własnego', async ({ page, context, user }) => {
  await (await welcome(page, user)).getByRole('button', { name: /Zobacz przykład/ }).click();
  const main = page.locator('main');
  await expect(main).toContainText('To przykładowy portfel');
  await expect(main).not.toContainText('Wykres może zaczynać się');
  const [p] = await portfolios(context);
  const d = await serverData(context.request, p.id);
  expect([p.name, d.portfolio.holdings.length, Object.keys(d.snapshots).length]).toEqual(['Przykładowy portfel', 5, 301]);
  await page.goto('/portfolio');
  await expect(main).toContainText('To przykładowy portfel');
  await main.getByRole('button', { name: 'Zacznij od swojego' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Zacznij od swojego' }).click();
  await expect(page.getByRole('dialog', { name: 'Witaj w Zyskomierzu!' })).toBeVisible();
  expect(await portfolios(context)).toEqual([]);
  // Zwykły ostatni portfel nadal jest chroniony
  const own = await seedPortfolio(context.request, { name: 'Własny' });
  expect((await context.request.post(`/api/portfolios/${own.id}`, { data: { _method: 'DELETE' } })).status()).toBe(400);
});

test('przykład obok własnego portfela: ostrzeżenie w widoku „Wszystkie”, usunięcie nie rusza własnego', async ({ page, context, user }) => {
  const own = await seedPortfolio(context.request, { name: 'Własny', holdings: [{ symbol: 'PZU.WA', qty: 3, avgPrice: 40, currency: 'PLN' }] });
  expect((await context.request.post('/api/portfolios', { data: { name: 'Próbny', currency: 'PLN', example: true } })).status()).toBe(201);
  await openApp(page, user, { portfolioId: 'all', path: '/' });
  const main = page.locator('main');
  await expect(main).toContainText('„Próbny” ma zmyślone dane');
  await main.getByRole('button', { name: 'Zacznij od swojego' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Zacznij od swojego' }).click();
  await expect(main).not.toContainText('zmyślone');
  expect((await portfolios(context)).map(p => p.id)).toEqual([own.id]);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('puste ekrany prowadzą do importu i dodania spółki', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, {});
  await openApp(page, user, { portfolioId: p.id, path: '/' });
  const main = page.locator('main');
  for (const path of ['/', '/portfolio', '/transactions', '/analysis', '/history', '/news', '/ai', '/dividends', '/closed', '/report']) {
    await page.goto(path); await closeOverlays(page);
    await main.getByRole('button', { name: 'Import z pliku' }).last().click();
    const dlg = page.getByRole('dialog', { name: 'Import z pliku' });
    await expect(dlg, path).toBeVisible();
    expect(new URL(page.url()).pathname, path).toBe(path);
    await dlg.getByRole('button', { name: 'Anuluj' }).click();
    await expect(dlg).toBeHidden();
  }
  await page.goto('/analysis'); await closeOverlays(page);
  await main.getByRole('button', { name: 'Dodaj spółkę' }).click();
  await expect(page.getByRole('dialog', { name: /Dodaj/ })).toBeVisible();
});
