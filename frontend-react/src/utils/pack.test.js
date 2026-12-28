import { expect, it } from 'vitest';
import { pack, unpack } from './pack.js';

it('lista po spakowaniu wraca taka sama i jest wyraźnie mniejsza; zapis bez kompresji też działa', async () => {
  const list = Array.from({ length: 2000 }, (_, i) => ({ id: `t${i}`, symbol: 'PKO.WA', note: 'zażółć gęślą', qty: i / 7 }));
  const packed = await pack(list);
  expect(await unpack(packed)).toEqual(list);
  expect(JSON.stringify(packed).length).toBeLessThan(JSON.stringify(list).length / 3);
  expect(await unpack(list)).toBe(list);
  expect(await unpack(undefined)).toEqual([]);
});
