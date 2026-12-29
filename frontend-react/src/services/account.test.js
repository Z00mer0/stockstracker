import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(async () => ({})) }));
const push = vi.hoisted(() => ({ getPushSubscription: vi.fn(async () => null), claimPush: vi.fn(async () => {}), subscribePush: vi.fn(async () => {}) }));
vi.mock('../hooks/useApi', () => ({ api }));
vi.mock('../utils/pushSubscription.js', () => push);

const server = (account, settings = {}) => api.get.mockResolvedValue({ data: { account, settings } });
const sub = () => ({ endpoint: 'https://fcm.googleapis.com/x', unsubscribe: vi.fn(async () => true) });
async function load() { vi.resetModules(); return import('./account.js'); }

// Jak w przeglądarce: wpisy są własnymi polami obiektu (Object.keys).
const storage = () => Object.create({
  getItem(k) { return Object.hasOwn(this, k) ? this[k] : null; },
  setItem(k, v) { this[k] = String(v); },
  removeItem(k) { delete this[k]; },
});

beforeEach(() => {
  vi.stubGlobal('localStorage', storage());
  vi.clearAllMocks();
  push.getPushSubscription.mockResolvedValue(null);
  vi.stubGlobal('Notification', { permission: 'granted' });
});

describe('konto a przeglądarka', () => {
  it('wylogowanie zapisuje ustawienia na koncie i odpina powiadomienia', async () => {
    server('a');
    const m = await load();
    await m.enterAccount();
    localStorage.setItem('myfund_folds', '{}');
    localStorage.setItem('myfund_note_X', 'notatka');
    localStorage.setItem('myfund_language', 'en');
    const s = sub();
    push.getPushSubscription.mockResolvedValue(s);
    await m.leaveAccount();
    expect(api.post).toHaveBeenCalledWith('/api/logout', { settings: { myfund_folds: '{}' }, endpoint: s.endpoint }, { headers: { 'X-Account': 'a' } });
    expect(s.unsubscribe).toHaveBeenCalled();
    expect({ ...localStorage }).toEqual({ myfund_language: 'en', myfund_visited: '1', myfund_push_account: 'a' });
  });

  it('powiadomienia odpina także wtedy, gdy serwer nie odpowiada', async () => {
    server('a');
    const m = await load();
    await m.enterAccount();
    const s = sub();
    push.getPushSubscription.mockResolvedValue(s);
    api.post.mockRejectedValueOnce(new Error('sieć'));
    await m.leaveAccount().catch(() => {});
    expect(s.unsubscribe).toHaveBeenCalled();
  });

  it('powiadomienia wracają do osoby, która je miała, a nie do następnej', async () => {
    localStorage.setItem('myfund_push_account', 'a');
    localStorage.setItem('myfund_authed', '1');
    server('b');
    await (await load()).syncAccount();
    expect(push.subscribePush).not.toHaveBeenCalled();
    localStorage.removeItem('myfund_account');
    server('a');
    await (await load()).syncAccount();
    expect(push.subscribePush).toHaveBeenCalledTimes(1);
  });

  it('inne konto po wygasłej sesji: czyści dane i powiadomienia poprzedniego, każe przeładować stronę', async () => {
    localStorage.setItem('myfund_account', 'a');
    localStorage.setItem('myfund_watchlist', '[1]');
    const s = sub();
    push.getPushSubscription.mockResolvedValue(s);
    server('b', { myfund_folds: '{"x":true}' });
    expect(await (await load()).enterAccount()).toBe(true);
    expect(s.unsubscribe).toHaveBeenCalled();
    expect(localStorage.getItem('myfund_watchlist')).toBeNull();
    expect(localStorage.getItem('myfund_folds')).toBe('{"x":true}');
  });

  it('gdy nie wiadomo, czyje to dane, nie zostawia ich', async () => {
    localStorage.setItem('myfund_watchlist', '[1]');
    api.get.mockRejectedValue(new Error('sieć'));
    await (await load()).enterAccount();
    expect(localStorage.getItem('myfund_watchlist')).toBeNull();
  });

  it('wysyła tylko zmiany, usunięte ustawienie jako null', async () => {
    server('a', { myfund_folds: '{}', myfund_drip_years: '10' });
    const m = await load();
    await m.enterAccount();
    localStorage.removeItem('myfund_drip_years');
    localStorage.setItem('myfund_fire_settings', 'f');
    await m.saveSettings();
    expect(api.post).toHaveBeenCalledWith('/api/settings', { settings: { myfund_fire_settings: 'f', myfund_drip_years: null } });
    api.post.mockClear();
    await m.saveSettings();
    expect(api.post).not.toHaveBeenCalled();
  });
});
