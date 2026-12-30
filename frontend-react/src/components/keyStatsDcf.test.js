import { describe, expect, it } from 'vitest';
import { dcfColor } from './KeyStatsTab.jsx';

describe('kolor wyceny DCF', () => {
  const raw = { dcfFairValue: 125, dcfLow: 110, dcfHigh: 146 };
  it('kurs w przedziale jest neutralny, poza nim ma kolor', () => {
    expect([109, 110, 132.76, 146, 147].map(p => dcfColor(p, raw))).toEqual(['var(--up)', 'var(--text)', 'var(--text)', 'var(--text)', 'var(--down)']);
  });
  it('bez przedziału liczy się wariant bazowy', () => {
    expect([100, 150].map(p => dcfColor(p, { dcfFairValue: 125 }))).toEqual(['var(--up)', 'var(--down)']);
  });
});
