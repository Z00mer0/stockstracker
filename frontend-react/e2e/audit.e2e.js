// Audyt kwot: ten sam portfel (akcje w 5 walutach, kurs w pensach, krypto, sprzedaże,
// dywidendy, prowizje, gotówka) prowadzony w PLN, USD, EUR i GBP. Każda strona musi
// pokazać to, co wychodzi z niezależnego kalkulatora w auditData.js.
import { test, expect, openApp, closeOverlays, day } from './fixtures.js';
import { NOW_FX, fxOn, seedAudit } from './auditData.js';

const YEAR = day(0).slice(0, 4);
const norm = s => s.replace(/[\u00a0\u202f\u2009]/g, ' ').replace(/\s+/g, ' ').replace(/−/g, '-');
const num = (v, d) => { const s = Math.abs(v).toFixed(d).replace('.', ','); const [i, f] = s.split(','); return i.replace(/\B(?=(\d{3})+$)/g, ' ') + (f ? `,${f}` : ''); };

for (const cur of ['PLN', 'USD', 'EUR', 'GBP']) {
  test(`kwoty na wszystkich stronach: portfel w ${cur}`, async ({ page, context, user }) => {
    test.setTimeout(150_000);
    const { p, o } = await seedAudit(context, cur);
    await openApp(page, user, { portfolioId: p.id, path: '/portfolio' });
    const wrong = [];
    const text = async () => norm(await page.locator('main').innerText()).replace(/(\d) (?=\d{3}\b)/g, '$1 ');
    // Czeka, aż kwota pojawi się najwyżej 60 znaków za etykietą.
    const expectAfter = async (label, v, d = 0, sign = '') => {
      const want = sign + num(v, d);
      const ok = await expect.poll(async () => {
        const t = (await text()).toLowerCase(), l = label.toLowerCase();
        for (let i = t.indexOf(l); i >= 0; i = t.indexOf(l, i + 1)) if (new RegExp(`(^|[^\\d,])${want.replace(/[+]/g, '\\+')}(?![\\d,]*\\d)`).test(t.slice(i + l.length, i + l.length + 60))) return true;
        return false;
      }, { timeout: 7000 }).toBe(true).then(() => true, () => false);
      if (!ok) { const t = await text(), i = t.toLowerCase().indexOf(label.toLowerCase()); wrong.push(`${page.url().replace(/^.*?\/\/[^/]+/, '')} „${label}”: ma być ${want}, jest: ${i < 0 ? 'brak etykiety' : t.slice(i + label.length, i + label.length + 60)}`); }
    };
    const go = async path => { await page.goto(path); await page.waitForTimeout(800); await closeOverlays(page).catch(() => {}); };
    const plus = v => (v >= 0 ? '+' : '-');

    await expectAfter('Wartość portfela', o.total, 2);
    await expectAfter('Koszt otwartych pozycji', o.cost, 2);
    await expectAfter('Zysk niezrealizowany', o.unreal, 2, plus(o.unreal));
    await expectAfter('Wpłacono netto', o.paidIn, 2);
    await expectAfter('Zysk razem', o.total - o.paidIn, 2, plus(o.total - o.paidIn));

    await go('/');
    await expectAfter('Majątek łącznie', o.total);
    await expectAfter('Obecny zysk', o.total - o.paidIn, 0, plus(o.total - o.paidIn));
    await expectAfter('Dywidendy 12 mies. · netto', o.divAfterTax);
    await expectAfter('Wolne środki', o.cash);

    await go('/closed');
    await expectAfter('Zrealizowane zyski', o.gain, 2, '+');
    await expectAfter('Zrealizowane straty', o.loss, 2, '-');

    await go('/dividends');
    await expectAfter('Dywidendy 12 mies. · brutto', o.divGross, 2);
    await page.locator('main').getByText('netto', { exact: true }).first().click();
    await expectAfter('Dywidendy 12 mies. · netto', o.divAfterTax, 2);

    await go('/analysis?tab=overview');
    await expectAfter('Łącznie', o.unreal + o.realizedSum + o.div, 0, plus(1));
    for (const [sym, x] of Object.entries(o.pos)) await expectAfter(sym, x.pl, 0, plus(x.pl));
    await go('/analysis?tab=allocation');
    await expectAfter('Cały majątek', o.total);
    await expectAfter('Gotówka', o.cash);

    await go(`/report?m=${YEAR}`);
    await expectAfter('Wartość na koniec', o.total);
    // Transakcje są sprzed kilku miesięcy, więc na początku roku leżą w poprzednim.
    for (const y of new Set([YEAR, day(-150).slice(0, 4)])) {
      await go(`/report?m=${y}`);
      const sold = o.realizedIn[y] ?? 0;
      await expectAfter('Dywidendy (wpłynęło)', o.divIn[y] ?? 0);
      await expectAfter('zrealizowany zysk:', sold, 0, sold ? plus(sold) : '');
    }

    // Historia, bez czekania na zapis dnia. Zysk całej historii = wartość − wpłaty, ten sam co w Portfelu i na Starcie.
    await go('/history');
    await expectAfter('Wartość na koniec okresu', o.total, 2);
    await expectAfter('Zysk/strata', o.total - o.paidIn, 2, plus(o.total - o.paidIn));

    // Żadna strona portfela w obcej walucie nie pokazuje złotówek (podatki i obligacje są w PLN celowo).
    if (cur !== 'PLN') for (const path of ['/', '/portfolio', '/history', `/report?m=${YEAR}`, '/analysis?tab=overview', '/analysis?tab=allocation', '/analysis?tab=risk', '/analysis?tab=fire']) {
      await go(path); await page.waitForTimeout(path.includes('risk') ? 3500 : 1200);
      const zl = (await text()).match(/.{0,40}\d zł.{0,10}/);
      if (zl && !/1 mln zł|2000 zł/.test(zl[0])) wrong.push(`${path}: złotówki w portfelu ${cur}: …${zl[0]}…`);
    }
    expect(wrong, wrong.join('\n')).toEqual([]);
  });
}

test('ta sama spółka w złotych i w dolarach, obligacje i inne aktywa w portfelu dolarowym', async ({ page, context, user }) => {
  await context.route(/\/api\/fx-rate\?/, route => {
    const q = new URL(route.request().url()).searchParams;
    return route.fulfill({ json: { rates: Object.fromEntries((q.get('dates') || '').split(',').map(d => [d, fxOn(q.get('currency'), d)])) } });
  });
  const make = async (name, currency, data) => {
    const p = await (await context.request.post('/api/portfolios', { data: { name, currency, account_type: '' } })).json();
    expect((await context.request.post(`/api/portfolios/${p.id}/data`, { data })).ok()).toBeTruthy();
    return p;
  };
  const USD = NOW_FX.USD, EUR = NOW_FX.EUR, then = fxOn('USD', day(-200));
  // Biuro rozlicza akcje z USA w złotych: 2 × 700 zł.
  const a = await make('Złotowy', 'PLN', { portfolio: { holdings: [{ symbol: 'AAPL', qty: 2, avgPrice: 700, currency: 'PLN' }] }, cash: { PLN: 100 },
    transactions: [{ id: 'm1', type: 'BUY', symbol: 'AAPL', qty: 2, price: 700, currency: 'PLN', date: day(-100) }] });
  const b = await make('Dolarowy', 'USD', { portfolio: { holdings: [{ symbol: 'AAPL', qty: 3, avgPrice: 150, currency: 'USD' }] }, cash: { USD: 50 },
    transactions: [{ id: 'm2', type: 'BUY', symbol: 'AAPL', qty: 3, price: 150, currency: 'USD', date: day(-200) }],
    bonds: [{ id: 'mb', type: 'TOS', name: 'TOS1229', purchaseDate: day(0), count: 36, firstYearRate: 4.4 }],
    otherAssets: [{ id: 'mo', name: 'Złoto', category: 'metals', value: 1000, currency: 'EUR', note: '', updatedAt: day(0) }] });
  const stat = name => page.locator('.rail-stat', { hasText: name });
  const val = (v, cur, d = 2) => new RegExp(num(v, d).replace(/ /g, '\\s') + `\\s${cur}`);

  await openApp(page, user, { portfolioId: a.id, path: '/portfolio' });
  await expect(page.locator('main')).toContainText(val(2 * 200 * USD + 100, 'zł'));      // 200 $ to nie 200 zł
  await expect(stat('Koszt otwartych pozycji')).toContainText(val(1400, 'zł'));

  const choose = async id => { await page.evaluate(x => localStorage.setItem('myfund_active_portfolio', x), id); };
  await page.addInitScript(() => { const x = sessionStorage.getItem('pf'); if (x) localStorage.setItem('myfund_active_portfolio', x); });
  const open = async (id, path) => { await choose(id); await page.evaluate(x => sessionStorage.setItem('pf', x), id); await page.goto(path); await closeOverlays(page).catch(() => {}); };

  await open('all', '/portfolio');
  await expect(page.locator('main')).toContainText(val(5 * 200 * USD + 100 + 50 * USD, 'zł'));
  await expect(stat('Koszt otwartych pozycji')).toContainText(val(1400 + 450 * then, 'zł'));         // każda część po swoim kursie

  await open(b.id, '/');
  await expect(page.locator('main')).toContainText(val(650 + 3600 / USD + 1000 * EUR / USD, 'USD', 0));   // akcje, gotówka, obligacje, złoto
  await open(b.id, '/analysis?tab=allocation');
  await expect(page.locator('main')).toContainText(val(3600 / USD, 'USD', 0));
  await expect(page.locator('main')).toContainText(val(1000 * EUR / USD, 'USD', 0));

  // Wydatki wpisane w złotych nie stają się dolarami.
  await page.evaluate(() => localStorage.setItem('myfund_fire_settings', JSON.stringify({ expenses: '5000', savings: '1000', ccy: 'PLN' })));
  await open(b.id, '/analysis?tab=fire');
  await expect(page.getByLabel('Miesięczne wydatki')).toHaveValue(String(Math.round(5000 / USD)));
});
