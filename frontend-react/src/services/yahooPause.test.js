import { afterEach, expect, it, vi } from 'vitest';
import handler from '../../../api/yahoo.js';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const ask = async query => {
  const res = { setHeader() {}, status(c) { this.code = c; return this; }, json(d) { this.body = d; return this; }, end() { return this; } };
  await handler({ method: 'GET', query, headers: {}, socket: {} }, res);
  return res.code;
};

it('po odmowie sesji Yahoo nie pyta przez kwadrans, a sprawozdania działają dalej', async () => {
  vi.useFakeTimers({ now: Date.parse('2026-12-29T19:00:00Z') });
  let refuse = true;
  const fetch = vi.fn(async url => (/getcrumb|fc\.yahoo/.test(url)
    ? new Response(refuse ? 'Too Many Requests' : 'abc', { status: refuse ? 429 : 200 })
    : new Response('{}', { status: 200 })));
  vi.stubGlobal('fetch', fetch);
  const summary = { symbol: 'NVDA', modules: 'price' };
  expect(await ask(summary)).toBe(502);
  const asked = fetch.mock.calls.length;
  refuse = false;
  expect(await ask(summary)).toBe(502);
  expect(fetch.mock.calls.length).toBe(asked);
  expect(await ask({ symbol: 'NVDA', types: 'trailingPeRatio' })).toBe(200);
  vi.advanceTimersByTime(16 * 60_000);
  expect(await ask(summary)).toBe(200);
});
