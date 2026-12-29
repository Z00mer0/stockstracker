import { describe, it, expect, vi } from 'vitest';
import { getWithRetry, lastKnownDate, readLastKnown } from './lastKnown.js';

const wait = () => Promise.resolve();
const err = status => Object.assign(new Error('x'), status ? { response: { status } } : {});

describe('getWithRetry', () => {
  it('ponawia brak odpowiedzi i 503, z limitem czasu', async () => {
    const get = vi.fn().mockRejectedValueOnce(err()).mockRejectedValueOnce(err(503)).mockResolvedValue({ data: 1 });
    expect(await getWithRetry(get, '/a', { wait })).toEqual({ data: 1 });
    expect(get).toHaveBeenCalledTimes(3);
    expect(get).toHaveBeenLastCalledWith('/a', { timeout: 45_000 });
  });
  it('401 i 500 od razu', async () => {
    for (const s of [401, 500]) {
      const get = vi.fn().mockRejectedValue(err(s));
      await expect(getWithRetry(get, '/a', { wait })).rejects.toThrow();
      expect(get).toHaveBeenCalledTimes(1);
    }
  });
  it('po wyczerpaniu prób zwraca błąd; nieaktualne zapytanie nie ponawia', async () => {
    const get = vi.fn().mockRejectedValue(err());
    await expect(getWithRetry(get, '/a', { wait, delays: [1, 1] })).rejects.toThrow();
    expect(get).toHaveBeenCalledTimes(3);
    get.mockClear();
    await expect(getWithRetry(get, '/a', { wait, isCurrent: () => false })).rejects.toThrow();
    expect(get).toHaveBeenCalledTimes(1);
  });
});

describe('readLastKnown', () => {
  const store = map => ({ open: async () => ({ match: async u => (u in map ? { json: async () => map[u] } : undefined) }) });
  it('komplet albo nic', async () => {
    expect(await readLastKnown(['/a', '/b'], store({ '/a': 1, '/b': 2 }))).toEqual([1, 2]);
    expect(await readLastKnown(['/a', '/b'], store({ '/a': 1 }))).toBeNull();
    expect(await readLastKnown(['/a'], null)).toBeNull();
    expect(await readLastKnown(['/a'], { open: async () => { throw new Error(); } })).toBeNull();
  });
});

describe('lastKnownDate', () => {
  const store = headers => ({ open: async () => ({ match: async () => headers && new Response('{}', { headers }) }) });
  it('data odpowiedzi albo null', async () => {
    expect(await lastKnownDate('/a', store({ Date: 'Tue, 29 Dec 2026 19:05:00 GMT' }))).toEqual(new Date('2026-12-29T19:05:00Z'));
    expect(await lastKnownDate('/a', store({}))).toBeNull();
    expect(await lastKnownDate('/a', store(null))).toBeNull();
    expect(await lastKnownDate('/a', null)).toBeNull();
  });
});
