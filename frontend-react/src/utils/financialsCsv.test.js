import { describe, it, expect } from 'vitest';
import { parseFinancialsCsv, csvField, csvNumber } from './financialsCsv.js';

describe('import sprawozdań z CSV', () => {
  it('EBITDA nie jest zyskiem operacyjnym, a koszt sprzedaży przychodem', () => {
    expect(csvField('EBITDA')).toBe('ebitda');
    expect(csvField('EBIT')).toBe('operatingIncome');
    expect(csvField('Cost of Revenues')).toBeNull();
    expect(csvField('Revenue Growth (YoY)')).toBeNull();
    expect(csvField('Total Liabilities and Equity')).toBeNull();
    expect(csvField('Total Revenues')).toBe('revenue');
  });
  it('liczby: separatory, przecinek dziesiętny, nawiasy', () => {
    expect(csvNumber('1,234.5')).toBe(1234.5e6);
    expect(csvNumber('1 234,5')).toBe(1234.5e6);
    expect(csvNumber('1,234')).toBe(1234e6);
    expect(csvNumber('(12.3)')).toBe(-12.3e6);
    expect(csvNumber('—')).toBeNull();
  });
  it('dynamika r/r do tego samego kwartału rok wcześniej', () => {
    const csv = "Metric,Q3 '25,Q4 '25,Q1 '26,Q2 '26,Q3 '26,LTM\nRevenue,100,200,110,115,120,545\nCost of Revenue,60,1,1,1,1,1\nCapEx,-5,,,,-6,\nCash from Operations,20,,,,30,";
    const d = parseFinancialsCsv(csv, 'PLN');
    expect(d).toMatchObject({ period: 'quarterly', currency: 'PLN' });
    expect(d.periods).toHaveLength(5);
    expect(d.periods[0]).toMatchObject({ date: '2026-09-30', revenue: 120e6, fcf: 24e6 });
    expect(d.periods[0].revenueGrowthYoY).toBeCloseTo(0.2, 9);
    expect(d.periods[1].revenueGrowthYoY).toBeUndefined();
  });
  it('błędy jako klucze tłumaczeń', () => {
    expect(() => parseFinancialsCsv('x', 'PLN')).toThrow('fin_csv_too_few_rows');
    expect(() => parseFinancialsCsv('a,b\nc,d', 'PLN')).toThrow('fin_csv_no_columns');
  });
});
