// Pierwsze wczytanie danych, gdy serwer dopiero się budzi (Render usypia po
// 15 minutach, start trwa nawet ponad minutę).

const sleep = ms => new Promise(r => setTimeout(r, ms));
const DELAYS = [1000, 2000, 4000, 8000, 15000];

// GET z limitem czasu i ponawianiem. Bez limitu zawieszone połączenie (iPhone
// uśpił aplikację w trakcie) kręciło się bez końca. Ponawiamy brak odpowiedzi
// i 502/503/504; pozostałe błędy (np. 401) wracają od razu.
export async function getWithRetry(get, url, { timeout = 45_000, headers, delays = DELAYS, isCurrent = () => true, wait = sleep } = {}) {
  for (let i = 0; ; i++) {
    try {
      return await get(url, headers ? { timeout, headers } : { timeout });
    } catch (e) {
      const status = e.response?.status;
      const temporary = !e.response || [502, 503, 504].includes(status);
      if (!temporary || i >= delays.length || !isCurrent()) throw e;
      await wait(delays[i]);
      if (!isCurrent()) throw e;
    }
  }
}

// Ostatnie odpowiedzi zapisane przez service worker (sw.js, „api-last-known”;
// czyszczone przy wylogowaniu). null — brak albo nieczytelne.
export async function readLastKnown(urls, store = typeof caches === 'undefined' ? null : caches) {
  if (!store) return null;
  try {
    const cache = await store.open('api-last-known');
    const hits = await Promise.all(urls.map(u => cache.match(u)));
    if (hits.some(h => !h)) return null;
    return await Promise.all(hits.map(h => h.json()));
  } catch { return null; }
}

// Kiedy serwer oddał zapisane dane (nagłówek Date). null — brak albo nieczytelne.
export async function lastKnownDate(url, store = typeof caches === 'undefined' ? null : caches) {
  if (!store) return null;
  try {
    const hit = await (await store.open('api-last-known')).match(url);
    const at = new Date(hit?.headers.get('Date') ?? NaN);
    return isNaN(at) ? null : at;
  } catch { return null; }
}

// Dane złożone z odpowiedzi bez transakcji (AppContext → fetchData): service worker jej nie
// zapamiętuje, więc zapisujemy całość sami, gdy przeglądarka nie ma nic do roboty.
export function rememberLast(url, data) {
  if (typeof caches === 'undefined') return;
  const save = async () => {
    try {
      if (!(await caches.has('api-last-known'))) return;      // bez service workera nic nie trzymamy
      await (await caches.open('api-last-known')).put(url, new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json', Date: new Date().toUTCString() } }));
    } catch { /* brak miejsca albo tryb prywatny */ }
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(save, { timeout: 10_000 }); else setTimeout(save, 3000);
}
