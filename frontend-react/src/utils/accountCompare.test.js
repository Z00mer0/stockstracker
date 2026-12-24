import { describe, expect, it } from 'vitest';
import { compareAccounts } from './accountCompare.js';

const base = { age: 35, payoutAge: 65, monthly: 500, returnPct: 0, pit: 0.12 };
const get = (over, key) => compareAccounts({ ...base, ...over }).accounts.find(a => a.key === key);

describe('porównanie kont IKE, IKZE, OKI i zwykłego', () => {
  it('bez zysku: zwykłe, IKE i OKI oddają wpłaty, IKZE dodaje ulgę i zabiera 10%', () => {
    // 500 zł × 12 × 30 = 180 000 zł
    expect(get({}, 'regular').net).toBeCloseTo(180_000, 4);
    expect(get({}, 'ike').net).toBeCloseTo(180_000, 4);
    expect(get({}, 'ikze').net).toBeCloseTo(180_000 * 0.9 + 6000 * 0.12 * 30, 4);
    expect(get({ payoutAge: 45 }, 'oki').net).toBeCloseTo(60_000, 4);          // poniżej 100 tys. zł bez podatku
  });

  it('zysk: zwykłe konto traci 19%, IKE nic', () => {
    // jeden rok, 12 wpłat po 1000 zł, 12% rocznie
    const m = 1.12 ** (1 / 12), value = 1000 * m * (m ** 12 - 1) / (m - 1);
    const p = { age: 60, payoutAge: 61, monthly: 1000, returnPct: 12 };
    expect(get(p, 'regular').net).toBeCloseTo(value - 0.19 * (value - 12_000), 4);
    expect(get(p, 'ike').free).toBe(false);                                     // wpłaty tylko w 1 roku, trzeba 5
    expect(get({ ...base, returnPct: 7 }, 'ike').net).toBeGreaterThan(get({ ...base, returnPct: 7 }, 'regular').net);
  });

  it('wypłata przed czasem: IKE jak zwykłe konto, IKZE według skali', () => {
    const early = { payoutAge: 45, returnPct: 7 };
    expect(get(early, 'ike').net).toBeCloseTo(get(early, 'regular').net, 6);
    expect(get(early, 'ike').free).toBe(false);
    expect(get({ payoutAge: 64 }, 'ikze').free).toBe(false);
    expect(get({ payoutAge: 64 }, 'ike').free).toBe(true);
    // 60 000 zł po 12%, zwrot 720 zł rocznie przez 10 lat
    expect(get({ payoutAge: 45 }, 'ikze').net).toBeCloseTo(60_000 * 0.88 + 7200, 4);
    // 180 000 zł: 120 tys. po 12% i 60 tys. po 32%
    expect(get({ age: 30, payoutAge: 60 }, 'ikze').net).toBeCloseTo(180_000 - 14_400 - 19_200 + 21_600, 4);
  });

  it('nadwyżka ponad limit idzie na zwykłe konto, liniowy ma wyższy limit IKZE', () => {
    const p = { monthly: 4000, returnPct: 0 };
    expect(get(p, 'ike').over).toBeCloseTo(48_000 - 30_099, 4);
    expect(get(p, 'ike').net).toBeCloseTo(4000 * 12 * 30, 2);
    expect(get(p, 'ikze').limit).toBe(12_039.60);
    expect(get({ ...p, pit: 0.19 }, 'ikze').limit).toBe(18_059.40);
    expect(get({ ...p, pit: 0.32 }, 'ikze').refund).toBeCloseTo(12_039.60 * 0.32, 4);
  });

  it('OKI: aktywa zagraniczne opodatkowane od pierwszej złotówki', () => {
    const one = { age: 35, payoutAge: 36, monthly: 1000 };
    expect(get({ ...one, qualified: 1 }, 'oki').tax).toBe(0);
    expect(get({ ...one, qualified: 0 }, 'oki').tax).toBeCloseTo(6500 * 0.0085, 4);     // średnia z 1000…12000
  });

  it('od najlepszego, wynik względem zwykłego konta', () => {
    const { accounts } = compareAccounts({ ...base, returnPct: 7, pit: 0.32 });
    expect(accounts[0].key).toBe('ikze');
    expect(accounts.at(-1).net).toBeLessThanOrEqual(accounts[0].net);
    expect(accounts.find(a => a.key === 'regular').gain).toBe(0);
  });
});
