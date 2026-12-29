// Sesję niesie ciasteczko HttpOnly, dokładane przez przeglądarkę samoczynnie. Jest wspólne
// dla wszystkich kart, więc każda mówi, dla którego konta jest otwarta — po zalogowaniu
// kogoś innego w drugiej karcie serwer odmówi jej (401) zamiast pomieszać dane.
export const ACCOUNT_KEY = 'myfund_account';
let account = null;
try { account = localStorage.getItem(ACCOUNT_KEY); } catch { /* pamięć przeglądarki niedostępna */ }

export const accountId = () => account;
export function setAccountId(id) { account = id; }

export function authHeader() {
  return account ? { 'X-Account': account } : {};
}

// Flaga „ktoś jest zalogowany". Nie jest poświadczeniem i niczego nie
// odblokowuje — służy wyłącznie do tego, żeby nie wysyłać zapytań, o których
// z góry wiadomo, że wrócą z 401. O dostępie decyduje wyłącznie ciasteczko.
export const AUTHED_KEY = 'myfund_authed';

export function isAuthed() {
  return localStorage.getItem(AUTHED_KEY) === '1'
      || !!localStorage.getItem('myfund_auth_token');   // sesja sprzed migracji
}
