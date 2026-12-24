import { describe, it, expect } from 'vitest';
import { sessionDate } from './sessionDate.js';

const utc = s => Date.parse(s) / 1000;
describe('sessionDate', () => {
  it('Sydney: start sesji to wieczór poprzedniego dnia w UTC', () => expect(sessionDate(utc('2026-12-20T23:00:00Z'), { gmtoffset: 39600 })).toBe('2026-12-21'));
  it('Warszawa, Nowy Jork i brak strefy — bez zmian', () => {
    expect(sessionDate(utc('2026-12-21T08:00:00Z'), { gmtoffset: 3600 })).toBe('2026-12-21');
    expect(sessionDate(utc('2026-12-21T21:00:00Z'), { gmtoffset: -18000 })).toBe('2026-12-21');
    expect(sessionDate(utc('2026-12-21T00:00:00Z'))).toBe('2026-12-21');
  });
});
