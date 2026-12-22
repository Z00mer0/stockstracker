// Serwer (outside_assets.py) wycenia obligacje i lokaty do widgetu i powiadomień po swojemu.
// Te same przypadki liczy test_outside_assets.py — kwoty muszą się zgadzać.
import { expect, it } from 'vitest';
import data from './outsideCases.json';
import { outsideAt } from '../utils/outsideAssets.js';
import { withDepositValue } from '../utils/deposits.js';
import { withFutureValue } from '../utils/futures.js';

const indexes = { cpi: new Map(Object.entries(data.cpi)), nbp: data.nbp.map(([date, rate]) => ({ date, rate })) };

for (const c of data.cases) {
  it(`wycena jak na serwerze: ${c.name}`, () => {
    const otherAssets = c.assets.map(a => withFutureValue(withDepositValue(a, c.day), data.prices));
    const { value, capital, fixed } = outsideAt({ bonds: c.bonds, otherAssets, indexes, fxRates: data.rates }, c.day);
    // Aplikacja liczy odsetki do końca dnia, serwer do jego początku — różnica to jeden dzień odsetek.
    expect(Math.abs(value - c.value)).toBeLessThan(Math.max(0.01, c.value * 0.0004));
    expect(capital).toBeCloseTo(c.capital, 1);
    expect(fixed).toBeCloseTo(c.fixed, 1);
  });
}
