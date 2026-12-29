import { beforeEach, describe, expect, it, vi } from 'vitest';
import { _clearTables, gpwQuote, isFundSymbol, parseFunds, parseFutures, parseShares, searchFunds, tradeTime } from '../../../api/_gpwQuotes.js';
import { isFundSymbol as appFund } from './funds.js';

// Wiersze skopiowane ze stron 22.12.2026 (skrócone o wykresy).
const SHARES = `<table><thead><tr><th>Profil</th></tr></thead><tbody>
 <tr data-blink-soid="99" class="hot-row"> <td><a href="/notowania/PKO" title="PKO BP">PKO (PKOBP)</a></td> <td class="hot-value"><span data-push-soid="99" data-push-type="time">16:09</span></td> <td class="hot-value"><span data-push-soid="99" data-push-type="QuoteClose">103,74</span></td> <td><span data-push-soid="99" data-push-type="change"><span>0,00</span></span></td> <td><span data-push-soid="99" data-push-type="QuotePrevClose">103,74</span></td></tr>
 <tr data-blink-soid="133"> <td><a href="/notowania/KGHM" title="KGHM POLSKA MIEDZ SA">KGH (KGHM)</a></td> <td><span data-push-soid="133" data-push-type="time">4 maj 15:00</span></td> <td><span data-push-soid="133" data-push-type="QuoteClose">1 236,15</span></td></tr></tbody></table>`;
const q = v => `<td><span class="a-quote-item -value">${v}</span></td>`;
const FUTURES = `<table><tr class=" -positive"><td><a href="/inwestowanie/profile/quote.html?symbol=FW20H2720" class="a-anchor">FW20H2720</a></td>${q('4 114,0')}<td><span class="a-quote-item -value-change -positive">+0,10%</span></td>${q('4,0')}${q('75 500')}<td>2026-12-22 16:07</td><td>2027-03-18</td></tr></table>`;
const FUNDS = `<table><tr class=""><td class=" -fund-name"><div class="m-fund-name"><div class="a-quotes-badge -equity -fund"><span class="value">Akcyjne</span></div><span data-raw-value="&#34;PKO&#34;"><a href="/fundusze/notowania/PCS61" class="a-anchor">PKO Akcji Dużych Spółek Europejskich (PKO Parasolowy FIO)</a></span></div></td><td class=""><span data-raw-value="{&#34;value&#34;:&#34;274.94&#34;}"><span class="a-quote-item -value">274,94</span></span></td><td class=""><span data-raw-value="&#34;PLN&#34;">PLN</span></td><td class=""><span class="a-quote-item">+0,94%</span></td><td class=""><span data-raw-value="&#34;2026-12-21&#34;">2026-12-21</span></td></tr></table>`;
const NOW = new Date('2026-12-22T15:10:00Z');

describe('tabele kursów GPW', () => {
  it('spółki: kurs, dzisiejsza godzina albo dawna data', () => {
    const m = parseShares(SHARES, NOW);
    expect(m.get('PKO.WA')).toEqual({ source: 'BiznesRadar', price: 103.74, date: '2026-12-22', time: '16:09' });
    expect(m.get('KGH.WA')).toMatchObject({ price: 1236.15, date: '2026-05-04' });
    expect(tradeTime('30 gru 17:00', new Date('2026-01-02T10:00:00Z')).date).toBe('2025-12-30');
    expect(tradeTime('b.d.')).toBeNull();
  });
  it('ETF-y z GPW: długi ticker, osobna tabela', async () => {
    const page = SHARES.replace('/notowania/PKO"', '/notowania/ETFBM40TR"').replace('PKO (PKOBP)', 'ETFBM40TR (BETA ETF MWIG40TR)');
    _clearTables();
    const fetchImpl = vi.fn(async url => ({ ok: true, text: async () => (url.endsWith('/etf') ? page : SHARES) }));
    expect((await gpwQuote('ETFBM40TR.WA', { fetchImpl })).price).toBe(103.74);
    expect(fetchImpl.mock.calls.map(c => c[0])).toEqual(['https://www.biznesradar.pl/gielda/etf']);
  });
  it('kontrakty i fundusze', () => {
    expect(parseFutures(FUTURES).get('FW20H2720')).toEqual({ source: 'Bankier.pl', price: 4114, date: '2026-12-22', time: '16:07' });
    expect(parseFunds(FUNDS).get('PCS61.TFI')).toEqual({ source: 'Bankier.pl', price: 274.94, date: '2026-12-21', time: null, name: 'PKO Akcji Dużych Spółek Europejskich (PKO Parasolowy FIO)', currency: 'PLN' });
  });
});

describe('gpwQuote', () => {
  beforeEach(() => { _clearTables(); vi.spyOn(console, 'error').mockImplementation(() => {}); });
  const pages = () => vi.fn(async url => ({ ok: true, text: async () => (url.includes('futures') ? FUTURES : url.includes('fundusze') ? FUNDS : SHARES) }));

  it('jedna strona na tabelę, wspólna dla wszystkich symboli', async () => {
    const fetchImpl = pages();
    expect((await gpwQuote('PKO.WA', { fetchImpl })).price).toBe(103.74);
    expect((await gpwQuote('KGH.WA', { fetchImpl })).price).toBe(1236.15);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect((await gpwQuote('STOOQ:fw20h2720', { fetchImpl })).price).toBe(4114);
    expect((await gpwQuote('PCS61.TFI', { fetchImpl })).price).toBe(274.94);
    expect(await gpwQuote('AAPL', { fetchImpl })).toBeNull();
    expect(await gpwQuote('1048.N', { fetchImpl })).toBeNull();       // stary kod — bez kursu
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });
  it('awaria: ostatnie znane, ponowna próba po minucie', async () => {
    const t = NOW.getTime(), bad = vi.fn(async () => ({ ok: false, status: 503 }));
    await gpwQuote('PKO.WA', { fetchImpl: pages(), now: t });
    expect((await gpwQuote('PKO.WA', { fetchImpl: bad, now: t + 6 * 60_000 })).price).toBe(103.74);
    await gpwQuote('PKO.WA', { fetchImpl: bad, now: t + 6 * 60_000 + 30_000 });
    expect(bad).toHaveBeenCalledTimes(1);
    await gpwQuote('PKO.WA', { fetchImpl: bad, now: t + 8 * 60_000 });
    expect(bad).toHaveBeenCalledTimes(2);
  });
  it('szukanie funduszu po słowach nazwy', async () => {
    const fetchImpl = pages();
    expect(await searchFunds('pko europejskich', { fetchImpl })).toEqual([{ symbol: 'PCS61.TFI', name: expect.stringContaining('PKO Akcji'), price: 274.94, currency: 'PLN', date: '2026-12-21' }]);
    expect(await searchFunds('pekao', { fetchImpl })).toEqual([]);
  });
  it('kody funduszy tak samo w aplikacji i na Vercelu', () => {
    for (const s of ['PCS61.TFI', '1048.N', 'PKO.WA', 'AAPL', 'TFI']) expect(appFund(s)).toBe(isFundSymbol(s));
    expect(appFund('PCS61.TFI') && appFund('1048.N') && !appFund('PKO.WA')).toBe(true);
  });
});
