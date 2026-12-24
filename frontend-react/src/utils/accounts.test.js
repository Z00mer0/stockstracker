import { describe, it, expect } from 'vitest';
import { ACCOUNT_TYPES, CONTRIBUTION_LIMITS, isBelkaFree } from './accounts.js';

describe('typy kont', () => {
  it('bez 19% podatku są wszystkie poza zwykłym', () => {
    expect(ACCOUNT_TYPES.filter(isBelkaFree)).toEqual(['IKE', 'IKZE', 'OIPE', 'OKI']);
    expect([undefined, null, '', 'INNE'].some(isBelkaFree)).toBe(false);
  });
  it('OIPE ma limit jak IKE, OKI nie ma limitu wpłat', () => {
    expect(CONTRIBUTION_LIMITS.OIPE[2026]).toBe(28260);
    expect(CONTRIBUTION_LIMITS.OIPE[2027]).toBe(30099);
    expect(CONTRIBUTION_LIMITS.OKI).toBeUndefined();
  });
});
