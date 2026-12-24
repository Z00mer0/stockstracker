// Plany Darmowy i Pro na prawdziwym serwerze: próba, blokady, zakup, anulowanie, usunięcie konta.
// Stripe podstawiony małym serwerem (STRIPE_API w playwright.config.js); konto testera: e2e-plan.
import http from 'node:http';
import { test, expect, openApp, closeOverlays, seedPortfolio, day } from './fixtures.js';

const DAY = 86400;
function fakeStripe() {
  const st = { sub: null, log: [], prices: [] };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; }).on('end', () => {
      const path = req.url.split('?')[0].replace('/v1/', ''), form = Object.fromEntries(new URLSearchParams(body));
      st.log.push(`${req.method} ${path}`);
      const send = json => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(json)); };
      if (path === 'prices' && req.method === 'GET') return send({ data: st.prices });
      if (path === 'prices') { st.prices = [{ id: 'price_1' }]; st.amount = form.unit_amount; return send(st.prices[0]); }
      if (path === 'customers') { st.customer = form; return send({ id: `cus_${Date.now()}` }); }
      if (path === 'checkout/sessions') return send({ url: `http://localhost:5173/zaplata?ok=${encodeURIComponent(form.success_url)}` });
      if (path === 'subscriptions') return send({ data: st.sub ? [st.sub] : [] });
      if (path.startsWith('subscriptions/')) { st.sub = { ...st.sub, status: 'canceled' }; return send(st.sub); }
      if (path === 'billing_portal/configurations') return send(req.method === 'GET' ? { data: [] } : { id: 'bpc_1' });
      if (path === 'billing_portal/sessions') return send({ url: 'http://localhost:5173/portal' });
      res.statusCode = 404; return send({ error: { type: 'x' } });
    });
  });
  st.pay = (interval = 'year') => { st.sub = { id: 'sub_1', status: 'active', created: 1, cancel_at_period_end: false, items: { data: [{ price: { recurring: { interval } }, current_period_end: Math.floor(Date.now() / 1000) + 365 * DAY }] } }; };
  return new Promise(done => server.listen(8799, '127.0.0.1', () => done({ ...st, state: st, close: () => server.close() })));
}

const PASSWORD = 'Haslo-testowe-123';
test('plan Pro: próba, plan darmowy, zakup, anulowanie i usunięcie konta', async ({ page, context }) => {
  const stripe = await fakeStripe();
  try {
    const api = context.request, login = { username: 'e2e-plan', password: PASSWORD };
    if (!(await api.post('/api/register', { data: login })).ok()) {      // konto z przerwanego przebiegu
      await api.post('/api/login', { data: login });
      stripe.state.sub = null;
      await api.post('/api/account/delete', { data: { password: PASSWORD } });
      expect((await api.post('/api/register', { data: login })).ok()).toBeTruthy();
    }
    const p = await seedPortfolio(api, {
      holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 41, currency: 'PLN' }],
      transactions: [{ id: 'k1', type: 'BUY', symbol: 'CDR.WA', qty: 5, price: 200, currency: 'PLN', date: day(-90) }, { id: 's1', type: 'SELL', symbol: 'CDR.WA', qty: 5, price: 250, currency: 'PLN', date: day(-30) }],
    });
    const main = page.locator('main');
    const plan = async () => { await page.goto('/settings?section=plan'); await closeOverlays(page); };
    await openApp(page, login, { portfolioId: p.id, path: '/settings?section=plan' });

    // Próba: Pro działa bez karty
    await expect(main).toContainText('Testujesz Pro za darmo do');
    await expect(main).toContainText('149,00 zł / rok');
    await page.goto('/closed'); await expect(main).toContainText('Podatek 19%');

    // Po próbie: dane zostają, funkcje Pro mają kłódkę, serwer też odmawia
    await plan();
    await main.getByRole('button', { name: 'Zakończ okres próbny' }).click();
    await expect(main).toContainText('Masz plan Darmowy');
    for (const [path, name] of [['/closed', 'PIT-38'], ['/report', 'Raporty i PDF'], ['/ai', 'Analizy AI'], ['/analysis?tab=tax', 'Optymalizator podatku']]) {
      await page.goto(path); await closeOverlays(page);
      await expect(main).toContainText(`${name} – w planie Pro`);
    }
    await page.goto('/portfolio'); await expect(main).toContainText('PKO');
    expect((await api.post('/api/portfolio-review', { data: { context: { positions: [1] } } })).status()).toBe(402);
    expect((await api.get('/api/financials/summary?symbol=AAPL')).status()).toBe(402);

    // Zakup: kwota i numer klienta bez nazwy konta, po powrocie od razu Pro
    await plan();
    await main.getByRole('radio', { name: 'Miesięcznie' }).or(main.getByRole('button', { name: 'Miesięcznie' })).first().click();
    await expect(main).toContainText('19,99 zł / miesiąc');
    await main.getByRole('button', { name: 'Zamawiam z obowiązkiem zapłaty' }).click();
    await page.waitForURL(/zaplata\?ok=/).catch(() => {});
    await expect.poll(() => stripe.state.log).toContain('POST checkout/sessions');
    expect(stripe.state.amount).toBe('1999');
    expect(JSON.stringify(stripe.state.customer)).not.toContain('e2e-plan');
    stripe.state.pay('month');
    await page.goto('/settings?section=plan&billing=success'); await closeOverlays(page);
    await expect(main).toContainText('Abonament odnowi się');
    await expect(main.getByRole('button', { name: 'Zamawiam z obowiązkiem zapłaty' })).toHaveCount(0);
    expect((await api.post('/api/billing/checkout', { data: { interval: 'year' } })).status()).toBe(409);      // bez drugiego abonamentu
    await page.goto('/closed'); await expect(main).toContainText('Podatek 19%');

    // Anulowany: działa do końca okresu
    stripe.state.sub.cancel_at_period_end = true;
    await page.goto('/settings?section=plan&billing=success'); await closeOverlays(page);
    await expect(main).toContainText('Abonament jest anulowany. Pro działa do');

    // Usunięcie konta kończy abonament w Stripe
    expect((await api.post('/api/account/delete', { data: { password: PASSWORD } })).ok()).toBeTruthy();
    expect(stripe.state.log).toContain('DELETE subscriptions/sub_1');
  } finally { stripe.close(); }
});

test('zwykłe konto: nic o planach nie widać i wszystko działa', async ({ page, context, user }) => {
  const p = await seedPortfolio(context.request, { holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 41, currency: 'PLN' }] });
  await openApp(page, user, { portfolioId: p.id, path: '/settings?section=plan' });
  await expect(page.getByRole('navigation', { name: 'Ustawienia' }).last()).toContainText('Powiadomienia');
  await expect(page.locator('main')).not.toContainText(/Plan i płatności|Pro\b/);
  expect((await context.request.post('/api/billing/checkout', { data: { interval: 'year' } })).status()).toBe(403);
  expect((await context.request.get('/api/financials/summary?symbol=AAPL')).status()).not.toBe(402);
  await page.goto('/analysis?tab=tax'); await closeOverlays(page);
  await expect(page.locator('main')).toContainText('Optymalizator podatku');
  await expect(page.locator('main')).not.toContainText('w planie Pro');
});
