import { describe, expect, it } from 'vitest';
import { formatPrice, priceText } from './format.js';

describe('cena jednostkowa', () => {
  it('bez ogona z dzieleń, a ułamki grosza zostają', () => {
    expect([50.123456789012, 150, 342.1100158, 0.00001234567, 0.5].map(priceText)).toEqual(['50.1235', '150', '342.11', '0.0000123457', '0.5']);
    expect(formatPrice(50.123456789012, 'pl-PL')).toBe('50,1235');
    expect(formatPrice(0.0000123, 'pl-PL')).toBe('0,0000123');
  });
});
