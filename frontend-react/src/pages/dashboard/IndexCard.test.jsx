// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../context/LanguageContext';
import { localDate } from '../../utils/localDate.js';
import IndexCard from './IndexCard.jsx';

const today = localDate(), before = localDate(new Date(Date.now() - 864e5));
vi.mock('../../context/AppContext', () => ({ useApp: () => ({ displayCurrency: 'PLN', fxRates: { PLN: 1, USD: 4.1 }, snapshots: [{ date: before, fx: { USD: 4 } }] }) }));
vi.mock('../../components/ReturnRateChart', () => ({ default: () => null }));
vi.mock('../../utils/wig20.js', () => ({ wig20Series: async () => [] }));
vi.mock('../../services/chartSeries.js', () => ({ loadMany: async keys => Object.fromEntries(keys.map(k => [k, [{ date: before, price: 100 }, { date: today, price: 100 }]])) }));

it('indeks w dolarach po dzisiejszym kursie, tak jak portfel', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const box = document.body.appendChild(document.createElement('div')), root = createRoot(box);
  // Portfel to dokładnie indeks: dolar 4,00 → 4,10, więc oba mają po +250 zł.
  const flows = [{ date: before, total: 10000, capital: 10000 }, { date: today, total: 10250, capital: 10000 }];
  const live = [{ date: before, fx: { USD: 4 } }, { date: today, fx: { USD: 4.1 } }];
  await act(async () => root.render(<LanguageProvider><IndexCard flows={flows} snapshots={live} /></LanguageProvider>));
  expect([...box.querySelectorAll('button b')].map(b => b.textContent.replace(/\s/g, ' '))).toEqual(expect.arrayContaining(['+250 zł', '+250 zł']));
  expect(box.textContent.match(/\+250/g)).toHaveLength(3);
  await act(async () => root.unmount());
});
