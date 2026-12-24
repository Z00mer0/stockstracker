import { api } from '../hooks/useApi';

// Klucze dostępu (passkey, WebAuthn): Face ID / Touch ID / odcisk palca zamiast
// hasła. Biblioteka ładowana dopiero przy użyciu — nie obciąża startu aplikacji.
const lib = () => import('@simplewebauthn/browser');

export function passkeySupported() {
  return typeof window !== 'undefined' && !!window.PublicKeyCredential && typeof navigator?.credentials?.create === 'function';
}

// Nazwa urządzenia na liście kluczy (żeby wiedzieć, który usunąć).
export function deviceName() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Mac OS X/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  return 'To urządzenie';
}

export async function registerPasskey(password, name = deviceName()) {
  const { startRegistration } = await lib();
  const { data } = await api.post('/api/passkey/register/options', { password });
  const credential = await startRegistration({ optionsJSON: data.options });
  await api.post('/api/passkey/register/verify', { credential, name });
}

export async function loginWithPasskey() {
  const { startAuthentication } = await lib();
  const { data } = await api.post('/api/passkey/login/options', {});
  const credential = await startAuthentication({ optionsJSON: data.options });
  const res = await api.post('/api/passkey/login/verify', { challengeId: data.challengeId, credential });
  return res.data;
}

// Anulowanie okna Face ID przez użytkownika to nie błąd do pokazania.
export const isCancel = err => err?.name === 'NotAllowedError' || err?.name === 'AbortError';
