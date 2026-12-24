// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import SymbolInput from './SymbolInput.jsx';

let pending, root, box;
const show = async value => { await act(async () => root.render(<SymbolInput id="s" label="Symbol" value={value} onChange={() => {}} />)); };
const answer = async (q, symbol) => act(async () => { pending[q]({ ok: true, json: async () => ({ results: [{ symbol, name: symbol }] }) }); });
const options = () => [...document.querySelectorAll('[role=option]')].map(o => o.textContent);
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  pending = {};
  vi.stubGlobal('fetch', url => new Promise(resolve => { pending[new URL(url, 'http://x').searchParams.get('q')] = resolve; }));
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(async () => { await act(async () => root.unmount()); box.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('spóźniona odpowiedź na „MS” nie zastępuje wyników dla „MSFT”', async () => {
  await show('MS'); await act(async () => vi.advanceTimersByTime(300));
  await show('MSFT'); await act(async () => vi.advanceTimersByTime(300));
  expect(Object.keys(pending)).toEqual(['MS', 'MSFT']);
  await answer('MSFT', 'MSFT');
  expect(options()).toEqual(['MSFTMSFT']);
  await answer('MS', 'MSTR');
  expect(options()).toEqual(['MSFTMSFT']);
});
