import { describe, it, expect } from 'vitest';
import { boughtInNewUnits, detectSplits } from './useSplitDetector.js';

const NVDA = { NVDA: [{ date: '2024-06-10', numerator: 10, denominator: 1, ratio: '10:1' }] };
const pos = [{ symbol: 'NVDA', qty: 5, avgPrice: 900, currency: 'USD' }];

describe('detectSplits', () => {
  it('zgłasza split po zakupie (typ z importu małymi literami też)', () => {
    const a = detectSplits(pos, [{ type: 'buy', symbol: 'NVDA', qty: 5, date: '2024-01-02' }], NVDA);
    expect(a).toEqual([expect.objectContaining({ symbol: 'NVDA', ratio: 10, label: '10:1', qty: 5, avgPrice: 900 })]);
  });
  it('pomija: zakup po splicie, split już zastosowany, odrzucony', () => {
    expect(detectSplits(pos, [{ type: 'BUY', symbol: 'NVDA', date: '2024-07-01' }], NVDA)).toEqual([]);
    const applied = [{ type: 'BUY', symbol: 'NVDA', date: '2024-01-02' }, { type: 'SPLIT', symbol: 'NVDA', date: '2024-06-10', ratio: 10 }];
    expect(detectSplits(pos, applied, NVDA)).toEqual([]);
    expect(detectSplits(pos, applied.slice(0, 1), NVDA, new Set(['NVDA_2024-06-10']))).toEqual([]);
  });
  it('split z pliku biura zapisany z za wczesną datą to ten sam split, późniejszy o latach — już nie', () => {
    const tx = [{ type: 'BUY', symbol: 'NVDA', qty: 1, date: '2024-01-02' }, { type: 'SPLIT', symbol: 'NVDA', date: '2024-05-02', after: '2024-01-02', ratio: 10 }];
    expect(detectSplits(pos, tx, NVDA)).toEqual([]);
    expect(detectSplits(pos, tx, { NVDA: [{ ...NVDA.NVDA[0], date: '2027-06-10' }] })).toHaveLength(1);
  });
  it('„Wszystkie”: akcje sprzedane w jednym portfelu nie wywołują ostrzeżenia o drugim', () => {
    const tx = [
      { type: 'BUY', symbol: 'NVDA', qty: 1, date: '2024-01-02', _portfolioId: 'a' }, { type: 'SELL', symbol: 'NVDA', qty: 10, date: '2024-08-01', _portfolioId: 'a' },
      { type: 'BUY', symbol: 'NVDA', qty: 5, date: '2024-09-01', _portfolioId: 'b' },
    ];
    expect(detectSplits([{ ...pos[0], _portfolioId: 'b' }], tx, NVDA)).toEqual([]);
    expect(detectSplits([{ ...pos[0], _portfolioId: 'a' }], tx, NVDA)).toEqual([expect.objectContaining({ portfolioId: 'a' })]);
  });
  it('pozycja ma już ilość po splicie, a historia zakup sprzed niego — bez ostrzeżenia', () => {
    expect(detectSplits([{ ...pos[0], qty: 50 }], [{ type: 'BUY', symbol: 'NVDA', qty: 5, date: '2024-01-02' }], NVDA)).toEqual([]);
  });
  it('zakup zapisany w cenie po splicie rozpoznany po kursie z tego dnia', () => {
    const chart = { chart: { result: [{ meta: { currency: 'USD' }, timestamp: [Date.parse('2024-01-02T15:00:00Z') / 1000], indicators: { quote: [{ close: [48.2] }] } }] } };
    const buy = o => ({ ratio: 10, buys: [{ date: '2024-01-03', price: 48.9, currency: 'USD', ...o }] });
    expect(boughtInNewUnits(buy(), chart)).toBe(true);
    expect(boughtInNewUnits(buy({ price: 489 }), chart)).toBe(false);
    expect(boughtInNewUnits(buy({ currency: 'PLN' }), chart)).toBe(false);      // nie ma czego porównać
    expect(boughtInNewUnits(buy({ date: '2023-12-01' }), chart)).toBe(false);
    expect(boughtInNewUnits(buy(), null)).toBe(false);
  });
});
