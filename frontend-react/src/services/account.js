// Czyje jest to, co aplikacja trzyma w przeglądarce.
//
// Ustawienia należą do konta, nie do urządzenia: serwer pamięta je przy koncie (/api/settings),
// wylogowanie usuwa je z przeglądarki, a zalogowanie przywraca. Na urządzeniu zostaje tylko to,
// co nie mówi nic o osobie (DEVICE). Nowy klucz jest domyślnie prywatny.
import { api } from '../hooks/useApi';
import { ACCOUNT_KEY, accountId, setAccountId, authHeader, isAuthed } from '../utils/auth.js';
import { getPushSubscription, claimPush, subscribePush } from '../utils/pushSubscription.js';
import { lsSet } from '../utils/safeStorage.js';

const SENT_KEY = 'myfund_settings_sent';          // ustawienia, które serwer już ma
const PUSH_KEY = 'myfund_push_account';           // konto, które przed wylogowaniem miało tu włączone powiadomienia
const VISITED_KEY = 'myfund_visited';             // po wylogowaniu: ekran logowania, nie strona powitalna (main.jsx)
const DEVICE = new Set(['myfund_language', 'myfund_theme', 'myfund_sidebar_collapsed', 'privacyMode',
  'myfund_fx_rates', 'myfund_fx_last', 'myfund_market_tickers', PUSH_KEY, VISITED_KEY]);
// Nie trafiają do ustawień konta: stan logowania, dane, które serwer ma osobno (notatki, lista obserwowanych,
// alerty, ton powiadomień), oraz wpisane do raportu PDF nazwisko i logo.
const NOT_SAVED = /^myfund_(account|authed|auth_token|display_name|demo|settings_sent|position_notes|note_.*|price_alerts|alerts_migrated_v1|watchlist|manual_insights|notification_.*|notif_scan|ai_review_ok|pdf_report)$/;
const SETTING = /^(myfund_|portfolio_(col_config|dash_layout)_v)[A-Za-z0-9_:.-]{1,80}$/;
const MAX_VALUE = 40_000;

const keys = () => Object.keys(localStorage);

function settings() {
  return Object.fromEntries(keys()
    .filter(k => SETTING.test(k) && !DEVICE.has(k) && !NOT_SAVED.test(k))
    .map(k => [k, localStorage.getItem(k)])
    .filter(([, v]) => v.length <= MAX_VALUE));
}

// Zmiany od ostatniego zapisu; null — ustawienie usunięte.
function unsaved() {
  let sent = {};
  try { sent = JSON.parse(localStorage.getItem(SENT_KEY)) || {}; } catch { /* wyślemy wszystko */ }
  const now = settings();
  const changes = Object.fromEntries(Object.entries(now).filter(([k, v]) => sent[k] !== v));
  for (const k of Object.keys(sent)) if (!(k in now)) changes[k] = null;
  return { now, changes };
}

function forget() {
  keys().filter(k => !DEVICE.has(k)).forEach(k => localStorage.removeItem(k));
  lsSet(VISITED_KEY, '1');
  // Dane portfela zapisane przez service worker na czas bez sieci (sw.js).
  if (typeof caches !== 'undefined') caches.delete('api-last-known').catch(() => {});
}

let pageAccount = accountId();       // czyje dane mogą być w pamięci tej karty

// Po zalogowaniu, przed wejściem do aplikacji. Zwraca true, gdy w tej karcie było wcześniej
// inne konto — wtedy trzeba przeładować stronę, bo jego dane są jeszcze w pamięci.
export async function enterAccount() {
  setAccountId(null);
  const { data } = await api.get('/api/settings', { timeout: 10_000 }).catch(() => ({}));
  const before = localStorage.getItem(ACCOUNT_KEY);
  const account = data?.account ?? null;
  if (!account || before !== account) {
    forget();
    const saved = data?.settings ?? {};
    for (const [k, v] of Object.entries(saved)) lsSet(k, v);
    lsSet(SENT_KEY, JSON.stringify(saved));
    if (before) await getPushSubscription().then(sub => sub?.unsubscribe()).catch(() => {});
  }
  const other = !!pageAccount && pageAccount !== account;
  pageAccount = account;
  if (account) { lsSet(ACCOUNT_KEY, account); setAccountId(account); }
  return other;
}

// Przy każdym otwarciu aplikacji przez zalogowaną osobę.
export async function syncAccount() {
  if (!accountId()) {
    const { data } = await api.get('/api/settings');
    if (!data?.account || !isAuthed()) return;             // w międzyczasie się wylogowano
    lsSet(ACCOUNT_KEY, data.account);
    setAccountId(data.account);
    pageAccount = data.account;
  }
  await saveSettings();
  if (await getPushSubscription()) await claimPush();
  else if (localStorage.getItem(PUSH_KEY) === accountId() && Notification.permission === 'granted') await subscribePush();
  if (localStorage.getItem(PUSH_KEY) === accountId()) localStorage.removeItem(PUSH_KEY);
}

export async function saveSettings() {
  if (!accountId()) return;
  const { now, changes } = unsaved();
  if (!Object.keys(changes).length) return;
  await api.post('/api/settings', { settings: changes });
  if (accountId()) lsSet(SENT_KEY, JSON.stringify(now));
}

// Wylogowanie: ustawienia zostają na koncie, z urządzenia znika wszystko, co osobiste, i powiadomienia.
export async function leaveAccount() {
  const account = accountId();
  const { changes } = unsaved();
  const headers = authHeader();
  forget();
  setAccountId(null);
  const sub = await getPushSubscription();
  if (sub && account) lsSet(PUSH_KEY, account);
  const reg = await navigator.serviceWorker?.getRegistration?.();
  (await reg?.getNotifications?.())?.forEach(n => n.close());
  try {
    await api.post('/api/logout', { settings: changes, endpoint: sub?.endpoint }, { headers });
  } finally {
    await sub?.unsubscribe();
  }
}

// W innej karcie zalogowano inne konto albo się wylogowano.
export const accountChanged = () => !!accountId() && localStorage.getItem(ACCOUNT_KEY) !== accountId();
