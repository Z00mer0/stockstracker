// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../context/LanguageContext';
import { PrivacyProvider } from '../../context/PrivacyContext';
import OverviewTab from './OverviewTab.jsx';

vi.mock('../../context/AppContext', async () => {
  const { createContext } = await import('react');
  return { AppContext: createContext(null), useApp: () => ({ displayCurrency: 'PLN', fxRates: { PLN: 1 }, transactions: [] }) };
});
vi.mock('../../hooks/useHistoricalFx.js', () => ({ useHistoricalFx: () => null }));
vi.mock('../../hooks/useSymbolProfiles.js', () => ({ useEtfHoldings: () => ({}) }));
vi.mock('./PicksVsIndexCard.jsx', () => ({ default: () => null }));

const enriched = [{ symbol: 'PKO.WA', qty: 10, avgPrice: 400, price: 523.4, currency: 'PLN', costPLN: 4000, valuePLN: 5234, plPLN: 1234 }];
let root, box;
beforeEach(() => { globalThis.IS_REACT_ACT_ENVIRONMENT = true; box = document.body.appendChild(document.createElement('div')); root = createRoot(box); });
afterEach(async () => { await act(async () => root.unmount()); box.remove(); localStorage.clear(); });
const attributes = async isPrivate => {
  localStorage.setItem('privacyMode', String(isPrivate));
  await act(async () => root.render(<PrivacyProvider><LanguageProvider><OverviewTab enriched={enriched} positionsCount={1} realizedYtdPLN={0} taxable /></LanguageProvider></PrivacyProvider>));
  return [...box.querySelectorAll('[title],[aria-label]')].flatMap(e => [e.getAttribute('title'), e.getAttribute('aria-label')]).filter(Boolean).join(' | ').replace(/[\u00a0\u202f]/g, ' ');
};

it('podpowiedź z rozbiciem wyniku jest widoczna normalnie', async () => expect(await attributes(false)).toMatch(/1 ?234/));
it('w trybie prywatności nie ma kwot w title ani aria-label, a procent zostaje na ekranie', async () => {
  expect(await attributes(true)).not.toMatch(/1 ?234|zł/);
  expect(box.textContent).toMatch(/30,[89]%/);
});
