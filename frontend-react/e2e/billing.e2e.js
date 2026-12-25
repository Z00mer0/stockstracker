// Plany Darmowy i Pro na prawdziwym serwerze: próba, blokady, zakup, anulowanie, usunięcie konta.
// Stripe podstawiony małym serwerem (STRIPE_API w playwright.config.js); konto testera: e2e-plan.
import http from 'node:http';
import { test, expect, openApp, closeOverlays, seedPortfolio, day } from './fixtures.js';

const DAY = 86400;
function fakeStripe() {
  const st = { sub: null, log: [], prices: [], charges: [], refunds: [], down: false };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; }).on('end', () => {
      const path = req.url.split('?')[0].replace('/v1/', ''), form = Object.fromEntries(new URLSearchParams(body));
      st.log.push(`${req.method} ${path}`);
      if (st.down) { res.statusCode = 500; return res.end('{}'); }
      const send = json => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(json)); };
      if (path === 'prices' && req.method === 'GET') return send({ data: st.prices });
      if (path === 'prices') { st.prices = [{ id: 'price_1' }]; st.amount = form.unit_amount; return send(st.prices[0]); }
      if (path === 'customers') { st.customer = form; return send({ id: `cus_${Date.now()}` }); }
      if (path === 'checkout/sessions') return send({ url: `http://localhost:5173/zaplata?ok=${encodeURIComponent(form.success_url)}` });
      if (path === 'charges') return send({ data: st.charges });
      if (path === 'refunds') {      // ten sam klucz = ten sam zwrot, jak w Stripe
        const key = req.headers['idempotency-key'];
        if (!st.refunds.some(r => r.key === key)) st.refunds.push({ key, ...form });
        return send({ id: 're_1' });
      }
      if (path === 'subscriptions') return send({ data: st.sub ? [st.sub] : [] });
      if (path.startsWith('subscriptions/')) { st.sub = { ...st.sub, status: 'canceled' }; return send(st.sub); }
      if (path === 'billing_portal/configurations') return send(req.method === 'GET' ? { data: [] } : { id: 'bpc_1' });
      if (path === 'billing_portal/sessions') return send({ url: 'http://localhost:5173/portal' });
      res.statusCode = 404; return send({ error: { type: 'x' } });
    });
  });
  // Opłacony abonament zawarty tyle dni temu.
  st.pay = (interval = 'year', daysAgo = 0, id = 'sub_1') => {
    const from = Math.floor(Date.now() / 1000) - daysAgo * DAY - 60;
    st.sub = { id, status: 'active', created: from, start_date: from, cancel_at_period_end: false, items: { data: [{ price: { recurring: { interval } }, current_period_start: from, current_period_end: from + (interval === 'year' ? 365 : 30) * DAY }] } };
    st.charges = [{ id: `ch_${id}`, paid: true, status: 'succeeded', amount: interval === 'year' ? 14900 : 1999, created: from }];
  };
  return new Promise(done => server.listen(8799, '127.0.0.1', () => done({ ...st, state: st, close: () => server.close() })));
}

const PASSWORD = 'Haslo-testowe-123';
const login = { username: 'e2e-plan', password: PASSWORD };
async function freshTester(api, stripe) {
  if ((await api.post('/api/register', { data: login })).ok()) return;      // inaczej: konto z przerwanego przebiegu
  await api.post('/api/login', { data: login });
  stripe.state.sub = null;
  await api.post('/api/account/delete', { data: { password: PASSWORD } });
  expect((await api.post('/api/register', { data: login })).ok()).toBeTruthy();
}

test.describe.configure({ mode: 'serial' });      // jedno konto testera i jeden podstawiony Stripe
test('plan Pro: próba, plan darmowy, zakup, anulowanie i usunięcie konta', async ({ page, context }) => {
  const stripe = await fakeStripe();
  try {
    const api = context.request;
    await freshTester(api, stripe);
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
    const order = main.getByRole('button', { name: 'Zamawiam z obowiązkiem zapłaty' });
    await main.getByRole('checkbox', { name: /Akceptuję regulamin/ }).check();
    await expect(order).toBeDisabled();                                      // potrzebne obie zgody
    await main.getByRole('checkbox', { name: /działać od razu/ }).check();
    expect((await api.post('/api/billing/checkout', { data: { interval: 'month', terms: true } })).status()).toBe(400);
    await order.click();
    await page.waitForURL(/zaplata\?ok=/).catch(() => {});
    await expect.poll(() => stripe.state.log).toContain('POST checkout/sessions');
    expect(stripe.state.amount).toBe('1999');
    expect(JSON.stringify(stripe.state.customer)).not.toContain('e2e-plan');
    stripe.state.pay('month');
    await page.goto('/settings?section=plan&billing=success'); await closeOverlays(page);
    await expect(main).toContainText('Abonament odnowi się');
    await expect(main.getByRole('button', { name: 'Zamawiam z obowiązkiem zapłaty' })).toHaveCount(0);
    expect((await api.post('/api/billing/checkout', { data: { interval: 'year', terms: true, startNow: true } })).status()).toBe(409);      // bez drugiego abonamentu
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

test('odstąpienie od umowy: zwrot za niewykorzystane dni, potwierdzenie i awaria Stripe', async ({ page, context }) => {
  const stripe = await fakeStripe(), sub = `sub_${Date.now()}`;      // odstąpienia zostają w bazie po usunięciu konta
  try {
    const api = context.request;
    await freshTester(api, stripe);
    const p = await seedPortfolio(api, { holdings: [{ symbol: 'PKO.WA', qty: 10, avgPrice: 41, currency: 'PLN' }] });
    const main = page.locator('main'), dialog = page.getByRole('dialog', { name: /dstąpieni/ });
    const back = async () => { await page.goto('/settings?section=plan&billing=success'); await closeOverlays(page); };
    await api.post('/api/billing/trial', { data: { restart: false } });
    expect((await api.post('/api/billing/checkout', { data: { interval: 'year', terms: true, startNow: true } })).ok()).toBeTruthy();

    // Po terminie: przycisku nie ma, serwer odmawia
    stripe.state.pay('year', 20, 'sub_old');
    await openApp(page, login, { portfolioId: p.id, path: '/settings?section=plan&billing=success' });
    await expect(main).toContainText('Abonament odnowi się');
    await expect(main.getByRole('button', { name: 'Odstąp od umowy tutaj' })).toHaveCount(0);
    expect((await api.post('/api/billing/withdraw', { data: { name: 'Jan Testowy', email: 'jan@example.com' } })).status()).toBe(409);

    // 10. dzień: 149 zł minus 10 z 365 dni
    stripe.state.pay('year', 10, sub);
    await back();
    await main.getByRole('button', { name: 'Odstąp od umowy tutaj' }).click();
    await expect(dialog).toContainText('149,00 zł');
    await expect(dialog).toContainText('10 dni');
    await expect(dialog).toContainText('144,92 zł');
    await dialog.getByLabel(/Imię i nazwisko/).fill('Jan Testowy');
    await dialog.getByLabel(/E-mail/).fill('jan@example.com');

    // Stripe nie odpowiada: oświadczenie i tak jest przyjęte, zwrot czeka
    stripe.state.down = true;
    await dialog.getByRole('button', { name: 'Potwierdź odstąpienie' }).click();
    await expect(dialog).toContainText('Oświadczenie przyjęte');
    await expect(dialog).toContainText(sub);
    expect(stripe.state.refunds).toEqual([]);

    // Następne wejście kończy sprawę: jeden zwrot, abonament zakończony, plan Darmowy
    stripe.state.down = false;
    await page.goto('/settings?section=plan'); await closeOverlays(page);
    await expect(main).toContainText('Abonament zakończony, zwrot zlecony');
    await expect(main).toContainText('144,92 zł');
    await expect.poll(() => stripe.state.refunds).toEqual([{ key: `refund-${sub}`, charge: `ch_${sub}`, amount: '14492', reason: 'requested_by_customer' }]);
    expect(stripe.state.log).toContain(`DELETE subscriptions/${sub}`);
    await expect(main).toContainText('Masz plan Darmowy');
    const [file] = await Promise.all([page.waitForEvent('download'), main.getByRole('button', { name: 'Zapisz potwierdzenie' }).click()]);
    expect(file.suggestedFilename()).toBe('zyskomierz-odstapienie.txt');

    // Drugie wysłanie: to samo potwierdzenie, bez drugiego zwrotu
    const again = await (await api.post('/api/billing/withdraw', { data: { name: 'Jan Testowy', email: 'jan@example.com' } })).json();
    expect(again).toMatchObject({ number: sub, refund: 14492, done: true });
    expect(stripe.state.refunds).toHaveLength(1);
    expect((await api.post('/api/account/delete', { data: { password: PASSWORD } })).ok()).toBeTruthy();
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
