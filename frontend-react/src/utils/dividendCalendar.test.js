import { expect, it } from 'vitest';
import { dividendCalendar } from './dividendCalendar.js';

const today = '2026-12-22';
const portfolio = [{ symbol: 'KO', qty: 10, currency: 'USD' }, { symbol: 'PKO.WA', qty: 5, currency: 'PLN' }, { symbol: 'KO', qty: 3, currency: 'USD' }];
const history = {
  KO: [{ date: '2026-03-13', amount: 0.5 }, { date: '2026-06-12', amount: 0.5 }, { date: '2026-09-14', amount: 0.5 }, { date: '2026-11-30', amount: 0.52 }],
  'PKO.WA': [{ date: '2025-12-28', amount: 4 }, { date: '2026-12-10', amount: 5.48 }],
};
const run = (announced = []) => dividendCalendar({ announced, portfolio, transactions: [], history, today });
const of = (list, s) => list.filter(e => e.symbol === s).map(e => `${e.date}${e.kind === 'pay' ? ' wypłata' : ''}${e.projected ? ' ~' : ''}`).sort();

it('prognoza z historii: raz na spółkę, bez wypłaty, która już była w tym roku', () => {
  expect(of(run(), 'KO')).toEqual(['2027-03-13 ~', '2027-06-12 ~', '2027-09-14 ~', '2027-11-30 ~']);
  expect(of(run(), 'PKO.WA')).toEqual([]);   // nie 28.12.2026 — ta była 10.12; następna już poza 12 miesiącami
});

it('ogłoszona zastępuje prognozę (także bez kwoty) i ma dzień wypłaty', () => {
  const ko = { type: 'DIV', symbol: 'KO', date: '2027-03-15', payDate: '2027-04-01', amount: null, currency: 'USD' };
  expect(of(run([ko]), 'KO')).toEqual(['2027-03-15', '2027-04-01 wypłata', '2027-06-12 ~', '2027-09-14 ~', '2027-11-30 ~']);
});

it('po dniu odcięcia zostaje wypłata', () => {
  const pko = { type: 'DIV', symbol: 'PKO.WA', date: '2026-12-10', payDate: '2026-12-29', amount: 5.48, currency: 'PLN' };
  expect(of(run([pko]), 'PKO.WA')).toEqual(['2026-12-10', '2026-12-29 wypłata']);
});
