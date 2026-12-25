// @vitest-environment happy-dom
// Zgoda na regulamin: rejestracja, prośba o akceptację dla istniejących kont i brak pytań, zanim regulamin obowiązuje.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../context/LanguageContext';
import { api } from '../hooks/useApi.js';
import AuthScreen from './auth/AuthScreen.jsx';
import TermsPrompt from './TermsPrompt.jsx';

vi.mock('../hooks/useApi.js', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

let root, box;
const settle = () => act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });
const show = async el => { await act(async () => root.render(<LanguageProvider>{el}</LanguageProvider>)); await settle(); };
const click = async el => { await act(async () => el.click()); await settle(); };
const type = (el, value) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const button = name => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === name);
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(async () => { await act(async () => root.unmount()); box.remove(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('rejestracja', () => {
  const open = async (version, onRegister) => {
    vi.stubGlobal('fetch', async url => ({ ok: true, json: async () => (String(url).endsWith('/api/terms') ? { version, accepted: !version } : {}) }));
    await show(<AuthScreen defaultMode="register" onRegister={onRegister} />);
    await type(box.querySelector('input[autocomplete="username"]'), 'nowak');
    for (const el of box.querySelectorAll('input[autocomplete="new-password"]')) await type(el, 'Haslo-testowe-123');
  };
  const submit = () => box.querySelector('button[type="submit"]');

  it('konto zakłada się dopiero po zgodzie, a wersja regulaminu idzie na serwer', async () => {
    const register = vi.fn(async () => {});
    await open('2027-01-15', register);
    expect(submit().disabled).toBe(true);
    expect(box.querySelector('a[href="/regulamin.html"]')).toBeTruthy();
    await click(box.querySelector('input[id$="-terms"]'));
    expect(submit().disabled).toBe(false);
    await click(submit());
    expect(register).toHaveBeenCalledWith({ username: 'nowak', password: 'Haslo-testowe-123', terms: '2027-01-15' });
  });

  it('bez obowiązującego regulaminu o nic nie pyta', async () => {
    const register = vi.fn(async () => {});
    await open('', register);
    expect(box.querySelector('input[id$="-terms"]')).toBeNull();
    await click(submit());
    expect(register).toHaveBeenCalledWith({ username: 'nowak', password: 'Haslo-testowe-123', terms: undefined });
  });
});

describe('istniejące konto', () => {
  it('pyta o nowy regulamin i zapisuje zgodę; błąd zapisu nie zamyka okna', async () => {
    api.get.mockResolvedValue({ data: { version: '2027-01-15', accepted: false } });
    api.post.mockRejectedValueOnce(new Error('500')).mockResolvedValueOnce({ data: { ok: true } });
    await show(<TermsPrompt />);
    expect(document.body.textContent).toContain('Regulamin aplikacji');
    await click(button('Akceptuję'));
    expect(document.body.textContent).toContain('Błąd zapisu');
    await click(button('Akceptuję'));
    expect(api.post).toHaveBeenLastCalledWith('/api/terms', { version: '2027-01-15' });
    expect(document.body.textContent).not.toContain('Regulamin aplikacji');
  });

  it.each([[{ version: '2027-01-15', accepted: true }], [{ version: '', accepted: true }]])('nie pyta, gdy %o', async data => {
    api.get.mockResolvedValue({ data });
    await show(<TermsPrompt />);
    expect(document.body.textContent).not.toContain('Regulamin aplikacji');
  });
});
