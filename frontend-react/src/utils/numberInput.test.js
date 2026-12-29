import { describe, expect, it } from 'vitest';
import { numberText, typedNumber } from './numberInput.js';

describe('pole liczby', () => {
  it.each([['12,50', '12.5'], ['12.50', '12.5'], ['1 234,56', '1234.56'], ['1.234,56', '1234.56'], ['1,234.56', '1234.56'],
    ['12,', '12'], ['0,00000001', '1e-8'], ['-5', '-5'], ['', ''], ['-', ''], [',', '']])('%s → %s', (text, out) => {
    expect(typedNumber(text)).toBe(out);
  });
  it('małe liczby bez notacji naukowej', () => {
    expect(numberText(1e-8)).toBe('0.00000001');
    expect(numberText(1200)).toBe('1200');
    expect(numberText(null)).toBe('');
  });
});
