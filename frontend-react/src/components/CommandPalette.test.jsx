// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { LanguageProvider } from '../context/LanguageContext';
import CommandPalette from './CommandPalette.jsx';

vi.mock('../context/AppContext', () => ({ useApp: () => ({ portfolio: [], portfolios: [] }) }));

let root, box;
beforeEach(() => { globalThis.IS_REACT_ACT_ENVIRONMENT = true; vi.useFakeTimers(); box = document.body.appendChild(document.createElement('div')); root = createRoot(box); });
afterEach(async () => { await act(async () => root.unmount()); box.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('spółka z wyszukiwarki otwiera się bez narzuconej waluty', async () => {
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ results: [{ symbol: 'SAP.DE', name: 'SAP SE', exchange: 'XETRA' }] }) }));
  const onOpenStock = vi.fn();
  await act(async () => root.render(<MemoryRouter><LanguageProvider><CommandPalette onClose={() => {}} onOpenStock={onOpenStock} /></LanguageProvider></MemoryRouter>));
  const input = document.querySelector('[role=combobox]');
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'SAP'); input.dispatchEvent(new Event('input', { bubbles: true })); });
  await act(async () => vi.advanceTimersByTimeAsync(300));
  await act(async () => { [...document.querySelectorAll('[role=option]')].find(o => o.textContent.includes('SAP.DE')).click(); vi.runAllTimers(); });
  expect(onOpenStock).toHaveBeenCalledWith({ symbol: 'SAP.DE', name: 'SAP SE', qty: 0 });
});
