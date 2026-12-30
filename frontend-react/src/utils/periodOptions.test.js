import { expect, it } from 'vitest';
import { periodOptions } from './periodOptions.js';

const labels = locale => periodOptions(['1T', '1M', '1R', 'MAX'], locale).map(o => o.label);

it('po polsku 1T i 1R, po angielsku 1W i 1Y, klucze bez zmian', () => {
  expect(labels('pl-PL')).toEqual(['1T', '1M', '1R', 'MAX']);
  expect(labels('en-US')).toEqual(['1W', '1M', '1Y', 'MAX']);
  expect(periodOptions(['1R'], 'en-US')[0].value).toBe('1R');
});
