import { expect, it } from 'vitest';
import { mergeSections, moveSection } from './sections.js';

const show = list => list.map(s => (s.on ? s.id : `-${s.id}`)).join(' ');

it('mergeSections: bez zapisu wszystko widać; nowa karta na domyślnym miejscu, usunięta znika', () => {
  expect(show(mergeSections(null, ['a', 'b', 'c']))).toBe('a b c');
  expect(show(mergeSections([{ id: 'c', on: true }, { id: 'old', on: true }, { id: 'a', on: false }], ['a', 'b', 'c']))).toBe('c -a b');
  expect(show(mergeSections([{ id: 'b', on: true }], ['a', 'b']))).toBe('a b');
  expect(show(mergeSections([{ id: 'c', on: true }], ['b', 'c', 'd'], ['c', 'd']))).toBe('b c -d');   // domyślnie ukryta, ale włączona zostaje
  expect(show(mergeSections('zepsute', ['a']))).toBe('a');
  expect(show(mergeSections([null, { id: 'a' }, { id: 'a', on: false }], ['a']))).toBe('a');
});

it('moveSection: zamiana z sąsiadem, na brzegach bez zmian', () => {
  const l = mergeSections(null, ['a', 'b', 'c']);
  expect(show(moveSection(l, 'c', -1))).toBe('a c b');
  expect(moveSection(l, 'a', -1)).toBe(l);
  expect(moveSection(l, 'c', 1)).toBe(l);
});
