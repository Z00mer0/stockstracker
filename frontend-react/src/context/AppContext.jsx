import { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { api } from '../hooks/useApi';
import { AI_REVIEW_KEY } from '../utils/reviewContext.js';
import { resetJournalCache } from '../services/journalService';
import { migratePortfolioAlertsOnce } from '../services/watchlistService';
import { weightedAvg } from '../utils/weightedAvg.js';
import { applyTransaction, revertTransaction, baseSymbol } from '../utils/ledger.js';
import { normalizeSymbol, QTY_EPS } from '../utils/brokerImport.js';
import { getWithRetry, readLastKnown } from '../utils/lastKnown.js';
import { isAggregateView, groupIdOf, dataUrlFor } from '../utils/portfolioView.js';
import { lsSet } from '../utils/safeStorage.js';
import * as bondCash from '../utils/bondCash.js';
import { withDepositValue } from '../utils/deposits.js';
import { withFutureValue, futureQuoteSymbol, futureValue } from '../utils/futures.js';
import { labelView, parseLabels } from '../utils/labels.js';
import { tStatic } from '../utils/i18n.js';
import { localDate } from '../utils/localDate.js';
import { excludeMissing } from '../utils/missingRates.js';

export const AppContext = createContext(null);

// Token nie jest już przechowywany po stronie przeglądarki — siedzi
// w ciasteczku HttpOnly, do którego JavaScript nie ma dostępu. W localStorage
// zostaje wyłącznie flaga „ktoś jest zalogowany", która niczego nie odblokowuje:
// o dostępie decyduje ciasteczko, a przy jego braku serwer i tak odpowie 401.
const AUTHED_KEY = 'myfund_authed';
const LEGACY_TOKEN_KEY = 'myfund_auth_token';
const DEMO_KEY   = 'myfund_demo';
const AUTH_NOTICE_KEY = 'myfund_auth_notice';
const FX_CACHE_KEY = 'myfund_fx_rates';
const FX_PERSIST_KEY = 'myfund_fx_last';
const FX_CACHE_TTL = 30 * 60 * 1000; // 30 min
const FX_FALLBACK  = { PLN: 1, USD: 3.62, EUR: 4.24, GBP: 4.91 };
const DISPLAY_NAME_KEY = 'myfund_display_name';

// Zwraca { rates, stale }. `stale` mówi, na ile kursom można ufać:
//   null       — świeże z API albo z 30-minutowego cache
//   'last'     — ostatnie znane, prawdziwe kursy, ale nieaktualne
//   'fallback' — zaszyte w kodzie stałe, czyli wartości wymyślone
// Bez tego rozróżnienia awaria /api/fx po cichu przeliczała cały portfel po
// kursie sprzed nie wiadomo jak dawna, a jedynym śladem był console.warn.
async function loadFxRates() {
  try {
    const cached = JSON.parse(localStorage.getItem(FX_CACHE_KEY) || 'null');
    if (cached?.ts && Date.now() - cached.ts < FX_CACHE_TTL) return { rates: cached.rates, stale: null };
  } catch {}
  try {
    const res = await fetch('/api/fx', { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const r = data.rates;
    if (!r?.PLN) throw new Error('no PLN in response');
    // Kurs waluty w złotych: PLN za 1 USD podzielone przez kurs waluty do USD.
    // Wszystkie waluty z odpowiedzi — waluta bez kursu liczy się 1:1 do
    // złotego (akcja z Toronto za 50 CAD jak 50 zł).
    const rates = { PLN: 1, USD: r.PLN };
    for (const c of Object.keys(r)) if (c !== 'PLN' && r[c] > 0) rates[c] = r.PLN / r[c];
    lsSet(FX_CACHE_KEY, JSON.stringify({ ts: Date.now(), rates }));
    lsSet(FX_PERSIST_KEY, JSON.stringify({ rates }));
    return { rates, stale: null };
  } catch (e) {
    console.warn('[fx] fetch failed, using fallback:', e.message);
    try {
      const persisted = JSON.parse(localStorage.getItem(FX_PERSIST_KEY) || 'null');
      if (persisted?.rates) return { rates: persisted.rates, stale: 'last' };
    } catch {}
    return { rates: FX_FALLBACK, stale: 'fallback' };
  }
}

export function AppProvider({ children }) {
  const [authed, setAuthed]         = useState(() => localStorage.getItem(AUTHED_KEY) === '1'
                                                  || !!localStorage.getItem(LEGACY_TOKEN_KEY));
  const [displayName, setDisplayName] = useState(() => localStorage.getItem(DISPLAY_NAME_KEY) || '');
  const [rawData, setRawData]       = useState(null);
  const [loading, setLoading]       = useState(() => localStorage.getItem(AUTHED_KEY) === '1'
                                                  || !!localStorage.getItem(LEGACY_TOKEN_KEY));
  const [error, setError]           = useState(null);
  const [loadedRates, setFxRates]   = useState(FX_FALLBACK);
  // Zanim /api/fx odpowie, w fxRates siedzą stałe z kodu — dlatego start jest
  // 'fallback', a nie null.
  const [fxStale, setFxStale]       = useState('fallback');
  const [logoMap, setLogoMap]       = useState({});
  // Liczba zapisów w toku (nie flaga: przy dwóch naraz pierwszy kończący
  // zdejmowałby blokadę odświeżania drugiemu).
  const writeInProgressRef          = useRef(0);
  const postChainRef                = useRef(Promise.resolve());
  // Wersja danych portfela z serwera — zapis jej nie zgodny (inna karta,
  // urządzenie, serwerowa wartość dnia) jest odrzucany zamiast nadpisać zmiany.
  const versionRef                  = useRef(null);
  // Licznik rozpoczętych zapisów: odczyt, w trakcie którego ruszył zapis, niesie
  // stan sprzed niego — nie może nadpisać ekranu ani być bazą kolejnego zapisu.
  const writeGenRef                 = useRef(0);
  const refetchPendingRef           = useRef(false);
  const fetchDataRef                = useRef(null);
  const fetchIdRef                  = useRef(0);
  // Mirrors rawData, always current regardless of which render a callback's closure
  // came from — write functions read this instead of the `rawData` variable directly,
  // so a callback bound to a stale render (e.g. an async handler that resolves after
  // rawData has since updated) can never spread an outdated snapshot into a write.
  const rawDataRef                  = useRef(null);
  rawDataRef.current = rawData;
  // Czyje dane są w rawData. Po przełączeniu portfela, zanim przyjdą nowe (albo gdy
  // serwer nie odpowie), to wciąż dane poprzedniego — zapis trafiłby do złego portfela.
  const rawOwnerRef = useRef(null);
  // Na ekranie są dane z ostatniej wizyty, a serwer jeszcze nie odpowiedział.
  // Tylko do oglądania: zapis zbudowany na nich nadpisałby nowsze (assertLoaded).
  const [stale, setStale]           = useState(false);
  const staleRef                    = useRef(false);
  const markStale = v => { staleRef.current = v; setStale(v); };

  const ACTIVE_PORTFOLIO_KEY = 'myfund_active_portfolio';

  const [portfolios, setPortfolios] = useState([]);
  // Portfele innych osób, do których mam dostęp (np. klienci) — osobno, żeby nie
  // wchodziły do „Wszystkie”, podatków i kopii zapasowej.
  const [sharedPortfolios, setSharedPortfolios] = useState([]);
  const [groups, setGroups] = useState([]);
  const [groupsLoaded, setGroupsLoaded] = useState(false);
  const [activePortfolioId, setActivePortfolioId] = useState(
    () => localStorage.getItem(ACTIVE_PORTFOLIO_KEY) || 'all'
  );
  // Adres danych zależy od składu grupy — zmiana grupy przeładowuje jej dane.
  const fetchUrl = dataUrlFor(activePortfolioId, groups);
  // Grupa z etykietami: widok tylko z oznaczonych transakcji (utils/labels.js).
  const labelsKey = (groups.find(g => g.id === groupIdOf(activePortfolioId))?.labels ?? []).join(',');
  // True only while we have old localStorage alerts that still need to be merged
  // into the server watchlist — gates Watchlist.jsx's autosave and Portfolio's
  // "Ustaw alert" button so they can't race the migration write.
  const [watchlistMigrationPending, setWatchlistMigrationPending] = useState(
    () => !!localStorage.getItem('myfund_price_alerts')
          && !localStorage.getItem('myfund_alerts_migrated_v1')
          && localStorage.getItem('myfund_demo') !== '1'
  );

  useEffect(() => {
    loadFxRates().then(({ rates, stale }) => { setFxRates(rates); setFxStale(stale); });
    fetch('/api/keepalive').catch(() => {});
  }, []);

  // Jednorazowe przeniesienie sesji sprzed zmiany: kto był zalogowany, ten ma
  // token wyłącznie w localStorage i bez tego kroku wyleciałby przy pierwszym
  // wejściu. Oddajemy go raz, serwer odsyła ciasteczko, token znika z dysku.
  useEffect(() => {
    const legacy = localStorage.getItem(LEGACY_TOKEN_KEY);
    if (!legacy) return;
    api.post('/api/session/upgrade', {}, { headers: { 'X-Auth-Token': legacy } })
      .then(() => {
        lsSet(AUTHED_KEY, '1');
        localStorage.removeItem(LEGACY_TOKEN_KEY);
      })
      .catch(() => {
        // Token wygasł albo serwer nie odpowiada — czyścimy go tak czy tak,
        // bo trzymanie go dalej to dokładnie ta podatność, którą usuwamy.
        localStorage.removeItem(LEGACY_TOKEN_KEY);
      });
  }, []);

  function login(name, opts = {}) {
    lsSet(AUTHED_KEY, '1');
    lsSet(DISPLAY_NAME_KEY, name || '');
    if (opts.demo) lsSet(DEMO_KEY, '1');
    else localStorage.removeItem(DEMO_KEY);
    resetJournalCache();
    setLoading(true); // prevent premature empty-portfolio modal before fetchData fires
    setAuthed(true);
    setDisplayName(name || '');
  }

  function logout() {
    // Ciasteczka nie da się skasować z JavaScriptu (HttpOnly), więc wylogowanie
    // musi przejść przez serwer. Przy okazji sesja jest naprawdę unieważniana —
    // wcześniej wylogowanie tylko czyściło localStorage, a token zostawał ważny.
    api.post('/api/logout', {}).catch(() => {});
    localStorage.removeItem(AUTHED_KEY);
    localStorage.removeItem(LEGACY_TOKEN_KEY);
    localStorage.removeItem(DISPLAY_NAME_KEY);
    localStorage.removeItem(DEMO_KEY);
    localStorage.removeItem(AI_REVIEW_KEY);
    resetJournalCache();
    // Dane portfela zapisane przez service worker na czas bez sieci (sw.js).
    if (typeof caches !== 'undefined') caches.delete('api-last-known').catch(() => {});
    setAuthed(false);
    setRawData(null);
    markStale(false);
    setDisplayName('');
  }

  // 401 = session gone (Render free tier restarts wipe in-memory sessions).
  // Demo sessions are restarted silently; real users land on the login screen
  // with a notice instead of being logged out without explanation.
  const demoRestartRef = useRef(false);
  async function handleUnauthorized() {
    if (localStorage.getItem(DEMO_KEY) === '1') {
      if (demoRestartRef.current) return;
      demoRestartRef.current = true;
      try {
        const res = await api.post('/api/demo', {});
        login(res.data.display_name, { demo: true });
        return;
      } catch {
        sessionStorage.setItem(AUTH_NOTICE_KEY, 'demo_expired');
      } finally {
        demoRestartRef.current = false;
      }
    } else {
      sessionStorage.setItem(AUTH_NOTICE_KEY, 'session_expired');
    }
    logout();
  }

  // Interceptor i fetchData wołają zawsze aktualną wersję (ref) — bez
  // przepinania interceptora i odtwarzania fetchData przy każdym renderze.
  const handleUnauthorizedRef = useRef(handleUnauthorized);
  handleUnauthorizedRef.current = handleUnauthorized;

  // Auto-logout on any 401 from write operations (e.g. backend session cleared after restart)
  useEffect(() => {
    const id = api.interceptors.response.use(
      r => r,
      err => {
        if (err.response?.status === 401 && err.config?.url !== '/api/demo') handleUnauthorizedRef.current();
        return Promise.reject(err);
      }
    );
    return () => api.interceptors.response.eject(id);
  }, []);

  const fetchData = useCallback(async () => {
    if (!authed) return;
    if (writeInProgressRef.current > 0) { refetchPendingRef.current = true; return; }
    // Grupa: skład znany dopiero po wczytaniu grup — wcześniej adres był bez
    // portfeli i na chwilę pokazywał się pusty portfel.
    if (groupIdOf(activePortfolioId) && !groupsLoaded) return;
    const writeGen = writeGenRef.current;
    // Guard against out-of-order responses: if activePortfolioId changes while a
    // fetch is in flight, an older (e.g. "all") request can resolve AFTER a newer
    // one and overwrite rawData with the wrong portfolio's data. Only the response
    // matching the most recently started fetch is applied.
    const myFetchId = ++fetchIdRef.current;
    setLoading(true);
    setError(null);
    const isCurrent = () => myFetchId === fetchIdRef.current;
    let settled = false;
    if (!rawDataRef.current || staleRef.current) {
      readLastKnown(['/api/portfolios', fetchUrl]).then(last => {
        if (!last || settled || !isCurrent()) return;
        markStale(true);
        setPortfolios(last[0]);
        rawOwnerRef.current = activePortfolioId;
        setRawData(labelView(last[1], labelsKey));
      });
    }
    try {
      const [portfoliosRes, dataRes] = await Promise.all([
        getWithRetry(api.get, '/api/portfolios', { isCurrent }),
        getWithRetry(api.get, fetchUrl, { isCurrent }),
      ]);
      settled = true;
      if (myFetchId !== fetchIdRef.current) return; // stale response, ignore
      if (writeGenRef.current !== writeGen) {
        // W trakcie odczytu ruszył zapis — odczyt jest starszy niż ekran.
        if (writeInProgressRef.current > 0) refetchPendingRef.current = true;
        else setTimeout(() => fetchDataRef.current?.(), 0);
        return;
      }
      setPortfolios(portfoliosRes.data);
      versionRef.current = isAggregateView(activePortfolioId) ? null : (dataRes.data?._version ?? null);
      markStale(false);
      rawOwnerRef.current = activePortfolioId;
      setRawData(labelView(dataRes.data, labelsKey));
    } catch (err) {
      if (myFetchId !== fetchIdRef.current) return; // stale error, ignore
      if (err.response?.status === 401) {
        handleUnauthorizedRef.current();
      } else if ([400, 403].includes(err.response?.status) && !isAggregateView(activePortfolioId)) {
        // stale portfolio id in localStorage — fall back to aggregate view
        // (403: cudzy/usunięty portfel, 400: identyfikator w złym formacie)
        switchPortfolio('all');
      } else {
        if (rawOwnerRef.current !== activePortfolioId) setRawData(null);     // nie pokazujemy cudzych liczb pod tą nazwą
        setError(err.response?.data?.error ?? err.message);
      }
    } finally {
      if (myFetchId === fetchIdRef.current) setLoading(false);
    }
  }, [authed, activePortfolioId, fetchUrl, labelsKey, groupsLoaded]);

  fetchDataRef.current = fetchData;

  useEffect(() => {
    if (authed) fetchData();
  }, [authed, activePortfolioId, fetchData]);

  // Grupy portfeli (np. „Emerytura” = IKE + zwykły) — z serwera, wspólne dla urządzeń.
  useEffect(() => {
    if (!authed) return;
    api.get('/api/portfolio-groups').then(r => { setGroups(Array.isArray(r.data) ? r.data : []); setGroupsLoaded(true); }).catch(() => setGroupsLoaded(true));
  }, [authed]);
  // Usunięta grupa — wróć do „Wszystkie”.
  useEffect(() => {
    const gid = groupIdOf(activePortfolioId);
    if (gid && groupsLoaded && !groups.some(g => g.id === gid)) switchPortfolio('all');
  }, [groups, groupsLoaded, activePortfolioId]);

  const refreshShared = useCallback(
    () => api.get('/api/shared-portfolios').then(r => setSharedPortfolios(Array.isArray(r.data) ? r.data : [])).catch(() => {}),
    [],
  );
  useEffect(() => { if (authed) refreshShared(); }, [authed, refreshShared]);

  async function leavePortfolio(id) {
    await api.post(`/api/portfolios/${id}/leave`, {});
    if (activePortfolioId === id) switchPortfolio('all');
    await refreshShared();
  }

  async function saveGroups(next) {
    await api.post('/api/portfolio-groups', { groups: next });
    setGroups(next);
  }

  // Jednorazowa migracja starych localStorage-owych alertów z Portfela
  // do watchlisty (backend jako single source of truth).
  useEffect(() => {
    if (!authed) return;
    let cancelled = false;
    (async () => {
      try { await migratePortfolioAlertsOnce(); } catch {}
      finally { if (!cancelled) setWatchlistMigrationPending(false); }
    })();
    return () => { cancelled = true; };
  }, [authed]);

  // Fetch company logos for all portfolio symbols after data loads
  useEffect(() => {
    const holdings = rawData?.portfolio?.holdings ?? [];
    if (!authed || !holdings.length) return;
    const symbols = [...new Set(holdings.map(h => h.symbol))];
    const missing = symbols.filter(s => !(s in logoMap));
    if (!missing.length) return;
    // Serwer przyjmuje do 30 symboli na zapytanie — przy większym portfelu
    // reszta spółek zostawała bez logo.
    for (let i = 0; i < missing.length; i += 30) {
      const chunk = missing.slice(i, i + 30);
      api.get(`/api/logos?symbols=${chunk.map(encodeURIComponent).join(',')}`)
        .then(res => setLogoMap(prev => ({ ...prev, ...res.data })))
        .catch(() => {});
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawData, authed]);

  function switchPortfolio(id) {
    lsSet(ACTIVE_PORTFOLIO_KEY, id);
    setActivePortfolioId(id);
  }

  async function createPortfolio(name, currency, accountType = '') {
    const res = await api.post('/api/portfolios', { name, currency, account_type: accountType });
    const newP = res.data;
    setPortfolios(prev => [...prev, newP]);
    switchPortfolio(newP.id);
  }

  // Odtworzenie kopii (utils/backup.js): każdy portfel z pliku jako NOWY
  // portfel — istniejących nie ruszamy. Zwraca liczbę utworzonych.
  async function restorePortfolios(entries) {
    const created = [];
    try {
      for (const e of entries) {
        const res = await api.post('/api/portfolios', { name: e.name, currency: e.currency, account_type: e.accountType });
        created.push(res.data);
        await api.post(`/api/portfolios/${res.data.id}/data`, e.data);
      }
    } finally {
      // Także po błędzie w połowie — to, co już powstało, ma być widać.
      if (created.length) setPortfolios(prev => [...prev, ...created]);
    }
    return created.length;
  }

  async function updatePortfolio(id, name, currency, accountType = '') {
    const res = await api.post(`/api/portfolios/${id}`, { name, currency, account_type: accountType, _method: 'PUT' });
    setPortfolios(prev => prev.map(p => p.id === id ? res.data : p));
  }

  async function deletePortfolio(id) {
    await api.post(`/api/portfolios/${id}`, { _method: 'DELETE' });
    setPortfolios(prev => {
      const next = prev.filter(p => p.id !== id);
      if (activePortfolioId === id) switchPortfolio(next[0]?.id || 'all');
      return next;
    });
  }

  const dataUrl = fetchUrl;
  const shared = sharedPortfolios.find(p => p.id === activePortfolioId) ?? null;
  const canWrite = !isAggregateView(activePortfolioId) && shared?.role !== 'viewer' && rawData?._role !== 'viewer';
  const blockedMsg = shared ? 'err_view_only' : 'err_pick_portfolio';
  const activePortfolio = portfolios.find(p => p.id === activePortfolioId) ?? shared;

  // Guards against writing while rawData hasn't loaded yet (e.g. slow/cold backend on
  // first page load) — spreading `{ ...null, ... }` silently drops every other field,
  // wiping the portfolio record instead of throwing. Every write function must call
  // this before touching rawData.
  function assertLoaded() {
    if (!rawDataRef.current || staleRef.current || rawOwnerRef.current !== activePortfolioId) throw new Error(tStatic('err_data_loading'));
  }

  // Single choke point for all writes: blocks fetchData() from running (and clobbering
  // rawData with a fetch that started before this write finished) for the entire
  // optimistic-update + POST round trip, not just around the network call.
  // Zapisy portfela idą do serwera po kolei. Każdy niesie cały portfel, więc
  // gdy dwa leciały naraz (np. automatyczny zapis wartości dnia i usunięcie
  // pozycji), starszy mógł dojść później i przywrócić usuniętą pozycję.
  // Wersja dołączana przy wysyłce, nie przy budowaniu zapisu: kolejny zapis
  // z kolejki jest zbudowany na poprzednim, więc ma dostać jego nową wersję.
  function postSerialized(updated) {
    writeGenRef.current += 1;
    const url = dataUrl;
    const run = postChainRef.current.catch(() => {}).then(async () => {
      const body = versionRef.current != null ? { ...updated, _baseVersion: versionRef.current } : updated;
      try {
        const res = await api.post(url, body);
        if (res.data?.version != null) versionRef.current = res.data.version;
        return res;
      } catch (e) {
        if (e.response?.status === 409 && e.response.data?.conflict) {
          refetchPendingRef.current = true;   // świeże dane po zakończeniu zapisów
          throw new Error(tStatic('err_data_conflict'), { cause: e });
        }
        throw e;
      }
    });
    postChainRef.current = run;
    return run;
  }

  function endWrite() {
    writeInProgressRef.current -= 1;
    if (writeInProgressRef.current === 0 && refetchPendingRef.current) {
      refetchPendingRef.current = false;
      setTimeout(() => fetchDataRef.current?.(), 0);
    }
  }

  async function postUpdate(updated) {
    writeInProgressRef.current += 1;
    const prev = rawDataRef.current;
    try {
      setRawData(updated);
      await postSerialized(updated);
    } catch (e) {
      // Serwer zapisu nie przyjął — cofamy zmianę na ekranie. Inaczej np.
      // usunięta pozycja znikała, a po odświeżeniu wracała bez słowa.
      setRawData(cur => (cur === updated ? prev : cur));
      throw e;
    } finally {
      endWrite();
    }
  }

  const snapshotsInv = rawData?.snapshotsInvested ?? {};
  const snapshotsFx = rawData?.snapshotsFx ?? {};
  const snapshotsCap = rawData?.snapshotsCapital ?? {};
  const snapshotsCapNative = rawData?.snapshotsCapitalNative ?? {};
  const rebuiltDays = new Set(rawData?.snapshotsRebuilt ?? []);
  const snapshots = rawData?.snapshots
    ? Object.entries(rawData.snapshots)
        .map(([date, total]) => ({
          date, total,
          invested: snapshotsInv[date] ?? null,
          fx: snapshotsFx[date] ?? null,
          // Kapitał własny w PLN (wpłaty − wypłaty) — patrz utils/capital.js.
          capital: snapshotsCap[date] ?? null,
          capitalNative: snapshotsCapNative[date] ?? null,
          rebuilt: rebuiltDays.has(date),      // odtworzony z transakcji (utils/rebuildHistory.js)
        }))
    : [];

  // Lokaty wyceniane z oprocentowania; w rawData zostaje wpisana kwota.
  // Kontrakty terminowe: depozyt + bieżący wynik z kursu.
  const futuresKey = [...new Set((rawData?.otherAssets ?? []).filter(a => a.future?.code).map(a => futureQuoteSymbol(a.future.code)))].sort().join(',');
  const [futureQuotes, setFutureQuotes] = useState({});
  useEffect(() => {
    if (!futuresKey) return undefined;
    let cancelled = false;
    fetch(`/api/quotes?format=map&symbols=${futuresKey.split(',').map(encodeURIComponent).join(',')}`)
      .then(r => r.json())
      .then(({ quotes }) => {
        if (cancelled) return;
        setFutureQuotes(Object.fromEntries(Object.entries(quotes ?? {}).filter(([, q]) => q?.price > 0).map(([s, q]) => [s, q.price])));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [futuresKey]);

  const otherAssets = useMemo(
    () => (rawData?.otherAssets ?? []).map(a => withFutureValue(withDepositValue(a), futureQuotes)),
    [rawData?.otherAssets, futureQuotes],
  );

  // Pozycje, gotówka i aktywa w walucie bez kursu nie wchodzą do sum (pasek FxMissingBanner).
  const fxRates = useMemo(
    () => excludeMissing(loadedRates, { portfolio: rawData?.portfolio?.holdings, cash: rawData?.cash, otherAssets }),
    [loadedRates, rawData, otherAssets],
  );

  const portfolioInvested = useMemo(() => {
    const holdings = rawData?.portfolio?.holdings ?? [];
    return holdings.reduce((sum, pos) =>
      sum + (pos.qty ?? 0) * (pos.avgPrice ?? 0) * (fxRates[pos.currency] ?? 1),
    0);
  }, [rawData, fxRates]);

  async function saveCash(newCash) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    await postUpdate({ ...rawDataRef.current, cash: newCash });
  }

  async function saveHoldings(newHoldings) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    const updated = { ...rd, portfolio: { ...rd.portfolio, holdings: newHoldings } };
    await postUpdate(updated);
  }

  // Accepts either a full array or an updater `(prevTransactions) => nextTransactions`
  // (mirrors setState's functional-update form). Callers that spread an array they
  // read earlier (e.g. `[...transactions, newTx]` from a component's own render
  // closure) can end up posting a stale snapshot if that closure is older than the
  // latest rawData — passing an updater instead always derives from rawDataRef.current
  // at the moment this actually runs, closing that gap regardless of caller staleness.
  async function saveTransactions(newTransactionsOrFn) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    const newTransactions = typeof newTransactionsOrFn === 'function'
      ? newTransactionsOrFn(rd.transactions ?? [])
      : newTransactionsOrFn;
    const updated = { ...rd, transactions: newTransactions };
    await postUpdate(updated);
  }

  // Transakcja razem z jej wpływem na pozycję i gotówkę (utils/ledger.js) —
  // jednym zapisem, żeby historia i portfel się nie rozjeżdżały.
  async function addTransaction(tx, opts) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    const r = applyTransaction({ holdings: rd?.portfolio?.holdings ?? [], cash: rd?.cash ?? {} }, tx, opts);
    await postUpdate({
      ...rd,
      portfolio: { ...rd.portfolio, holdings: r.holdings },
      transactions: [...(rd.transactions ?? []), r.tx],
      cash: r.cash,
    });
    return r.tx;
  }

  // Import z pliku: same wpisy do historii albo (apply) z wpływem na pozycje
  // i gotówkę, nakładane po kolei od najstarszych — kupno przed sprzedażą
  // z tego samego dnia. Błąd w którymkolwiek wierszu przerywa cały import.
  async function importTransactions(txs, { apply = false } = {}) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    let state = { holdings: rd?.portfolio?.holdings ?? [], cash: rd?.cash ?? {} };
    let added = txs;
    if (apply) {
      const order = t => (t.type === 'SELL' ? 1 : 0);
      added = [];
      for (const tx of [...txs].sort((a, b) => (a.date || '').localeCompare(b.date || '') || order(a) - order(b))) {
        try {
          state = applyTransaction(state, tx, { positions: true, cash: true });
        } catch (e) {
          throw new Error(`${tx.date} ${tx.symbol}: ${e.message}`, { cause: e });
        }
        added.push(state.tx);
      }
    }
    await postUpdate({
      ...rd,
      portfolio: { ...rd.portfolio, holdings: state.holdings },
      transactions: [...(rd.transactions ?? []), ...added],
      cash: state.cash,
    });
  }

  // Etykiety nie wpływają na pozycje ani gotówkę — zmienia się tylko wpis.
  async function setTransactionLabels(ids, labels) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    const clean = parseLabels(labels);
    await postUpdate({
      ...rd,
      transactions: (rd.transactions ?? []).map(x => {
        if (!ids.includes(x.id)) return x;
        const { labels: _old, ...rest } = x;
        return clean.length ? { ...rest, labels: clean } : rest;
      }),
    });
  }

  // Usuwa transakcję i cofa to, co zmieniła w pozycji i gotówce.
  async function deleteTransaction(id) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    const tx = (rd.transactions ?? []).find(x => x.id === id);
    if (!tx) return;
    const r = revertTransaction({ holdings: rd?.portfolio?.holdings ?? [], cash: rd?.cash ?? {} }, tx, rd.transactions ?? []);
    await postUpdate({
      ...rd,
      portfolio: { ...rd.portfolio, holdings: r.holdings },
      transactions: rd.transactions.filter(x => x !== tx),
      cash: r.cash,
    });
  }

  // Waluta pozycji i jej kupna/sprzedaży — gdy notowanie jest w innej walucie,
  // niż zapisano (ETF z Londynu w USD zapisany jako GBP). Ceny zostają: biuro
  // podaje je w walucie notowania. Dywidendy i gotówka są w walucie rachunku.
  async function setSymbolCurrency(symbol, currency) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    const holdings = (rd?.portfolio?.holdings ?? []).map(h => (h.symbol === symbol ? { ...h, currency } : h));
    const transactions = (rd?.transactions ?? []).map(t => {
      const type = String(t.type ?? '').toUpperCase();
      return t.symbol === symbol && (type === 'BUY' || type === 'SELL') ? { ...t, currency } : t;
    });
    await postUpdate({ ...rd, portfolio: { ...rd.portfolio, holdings }, transactions });
  }

  async function renameSymbol(oldSymbol, newSymbol) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    const holdings = rd?.portfolio?.holdings ?? [];
    const src = holdings.find(h => h.symbol === oldSymbol);
    const dst = holdings.find(h => h.symbol === newSymbol);

    let newHoldings;
    if (src && dst) {
      // Target already exists — merge: weighted avg price, summed qty
      const mergedAvg = weightedAvg(dst.qty, dst.avgPrice, src.qty, src.avgPrice);
      newHoldings = holdings
        .filter(h => h.symbol !== oldSymbol)
        .map(h => h.symbol === newSymbol ? { ...h, qty: dst.qty + src.qty, avgPrice: mergedAvg } : h);
    } else {
      newHoldings = holdings.map(h =>
        h.symbol === oldSymbol ? { ...h, symbol: newSymbol } : h
      );
    }

    const newTxs = (rd?.transactions ?? []).map(t =>
      t.symbol === oldSymbol ? { ...t, symbol: newSymbol } : t
    );
    const updated = { ...rd, portfolio: { ...rd.portfolio, holdings: newHoldings }, transactions: newTxs };
    await postUpdate(updated);
  }

  async function editPosition({ symbol, qty, avgPrice }) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    const holdings = rd?.portfolio?.holdings ?? [];
    const updated = {
      ...rd,
      portfolio: {
        ...rd.portfolio,
        holdings: holdings.map(h => h.symbol === symbol ? { ...h, qty, avgPrice } : h),
      },
    };
    await postUpdate(updated);
  }

  // Split: pozycja dostaje ilość × ratio i cenę / ratio (wartość bez zmian),
  // a historia wpis SPLIT — obliczenia z historii przeliczają przez niego
  // wcześniejsze transakcje (utils/splits.js).
  async function applySplit({ symbol, date, ratio, label }) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    if (!(ratio > 0)) throw new Error(tStatic('err_bad_split'));
    assertLoaded();
    const rd = rawDataRef.current;
    const holdings = rd?.portfolio?.holdings ?? [];
    const existing = holdings.find(h => h.symbol === symbol);
    if (!existing) throw new Error(tStatic('err_position_missing'));
    const r = applyTransaction({ holdings, cash: rd?.cash ?? {} }, {
      id: Math.random().toString(36).slice(2, 10),
      type: 'SPLIT', symbol, date, ratio, qty: null, price: 0,
      currency: existing.currency, note: `Split ${label ?? ratio}`,
    });
    const updated = {
      ...rd,
      portfolio: { ...rd.portfolio, holdings: r.holdings },
      transactions: [...(rd.transactions ?? []), r.tx],
    };
    await postUpdate(updated);
  }

  async function removePosition(symbol) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    const holdings = rd?.portfolio?.holdings ?? [];
    const updated = {
      ...rd,
      portfolio: { ...rd.portfolio, holdings: holdings.filter(h => h.symbol !== symbol) },
    };
    await postUpdate(updated);
  }

  // toCash — przychód zostaje na rachunku jako gotówka.
  async function sellPosition({ symbol, qty, price, currency, date, note, overridePL, toCash = false, fee }) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    const holdings = rd?.portfolio?.holdings ?? [];
    if (!holdings.some(h => h.symbol === symbol)) throw new Error(tStatic('err_position_missing'));
    const txId = Math.random().toString(36).slice(2, 10);
    const r = applyTransaction({ holdings, cash: rd?.cash ?? {} }, {
      id: txId,
      type: 'SELL', symbol, qty, price, currency, date, note,
      ...(fee > 0 ? { fee } : {}),
      ...(overridePL != null ? { overridePL } : {}),
    }, { cash: toCash });
    const updated = {
      ...rd,
      portfolio: { ...rd.portfolio, holdings: r.holdings },
      transactions: [...(rd?.transactions ?? []), r.tx],
      cash: r.cash,
    };
    await postUpdate(updated);
    return txId;
  }

  async function addPosition({ symbol, qty, price, currency, date, note, funding, assetType, fee, name }) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    const holdings = rd?.portfolio?.holdings ?? [];
    const isNew = !holdings.some(h => h.symbol === symbol);
    const r = applyTransaction({ holdings, cash: rd?.cash ?? {} }, {
      id: Math.random().toString(36).slice(2, 10),
      type: 'BUY', symbol, qty, price, currency, date, note,
      ...(fee > 0 ? { fee } : {}),
    }, { cash: funding === 'cash' });
    const newHoldings = isNew && (assetType || name)
      ? r.holdings.map(h => h.symbol === symbol ? { ...h, ...(assetType ? { assetType } : {}), ...(name ? { name } : {}) } : h)
      : r.holdings;

    const updated = {
      ...rd,
      portfolio: { ...rd.portfolio, holdings: newHoldings },
      transactions: [...(rd?.transactions ?? []), r.tx],
      cash: r.cash,
    };
    await postUpdate(updated);
  }

  async function importBrokerTransactions(newTxs) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    const importId = `imp_${Date.now()}`;
    const tagged = newTxs.map(t => ({ ...t, importId }));

    // XTB.PL i XTB.WA to ta sama pozycja (baseSymbol).
    function findHolding(arr, symbol) {
      return arr.findIndex(h => h.symbol === symbol || normalizeSymbol(h.symbol) === normalizeSymbol(symbol) || baseSymbol(h.symbol) === baseSymbol(symbol));
    }

    // For snapshot imports: auto-replace any existing snapshot for the same date.
    // Restores portfolio to the state before the earliest old import for that date,
    // so re-importing the same quarter never stacks on top of old data.
    const isSnapshot = newTxs.length > 0 && newTxs.every(t => t.fromSnapshot);
    const snapshotDate = isSnapshot ? newTxs[0]?.date : null;

    let baseTransactions = rd?.transactions ?? [];
    let baseHoldings = rd?.portfolio?.holdings ?? [];
    let baseCash = rd?.cash ?? {};
    let baseSnapshots = { ...(rd?.importSnapshots ?? {}) };

    if (isSnapshot && snapshotDate) {
      const oldIds = [...new Set(
        baseTransactions
          .filter(t => t.fromSnapshot && t.date === snapshotDate && t.importId)
          .map(t => t.importId)
      )].sort(); // chronological (imp_<timestamp>)

      if (oldIds.length > 0) {
        // Restore to the state before the earliest old snapshot import
        const earliestId = oldIds[0];
        if (baseSnapshots[earliestId]) {
          baseHoldings = baseSnapshots[earliestId].holdings;
          baseCash = baseSnapshots[earliestId].cash;
        }
        // Remove all old snapshot transactions and their undo-snapshots for this date
        baseTransactions = baseTransactions.filter(t => !oldIds.includes(t.importId));
        oldIds.forEach(id => delete baseSnapshots[id]);
      }
    }

    const allTransactions = [...baseTransactions, ...tagged];
    let newHoldings = [...baseHoldings];
    let newCash = { ...baseCash };
    const sorted = [...tagged].sort((a, b) => (a.date || '').localeCompare(b.date || ''));

    // Cash adjust w tym samym warunku dla BUY i SELL:
    // - fromClosedPosition: cash-flow już policzony z arkusza Cash Operations
    // - skipCashAdjust: świadomy opt-out (broker historical dump)
    // - fromSnapshot: replace stanu, snapshot ma własną gotówkę
    const affectsCash = tx => !tx.fromClosedPosition && !tx.skipCashAdjust && !tx.fromSnapshot;

    for (const tx of sorted) {
      const cur = tx.currency || 'PLN';

      // CASH/DIV nie mają qty — obsługiwane osobno, nie ruszają holdings.
      if (tx.type === 'CASH') {
        if (affectsCash(tx) === false && tx.fromSnapshot) continue; // snapshot: cash już zamrożony
        const delta = Number(tx.price) || 0; // znak w price: wpłata +, wypłata −
        newCash = { ...newCash, [cur]: (newCash[cur] ?? 0) + delta };
        continue;
      }
      if (tx.type === 'DIV') {
        if (tx.fromSnapshot) continue;
        // Na rachunek wpływa dywidenda po podatku u źródła.
        const credit = Math.abs(Number(tx.price) || 0) - (Number(tx.tax) || 0);
        newCash = { ...newCash, [cur]: (newCash[cur] ?? 0) + credit };
        continue;
      }

      if (!tx.qty || tx.qty <= 0) continue;

      if (tx.type === 'BUY') {
        const idx = findHolding(newHoldings, tx.symbol);
        if (idx >= 0 && !tx.fromClosedPosition) {
          const h = newHoldings[idx];
          if (tx.fromSnapshot) {
            // Snapshot = authoritative state: replace holding entirely (avoids mixing currencies / stale symbols)
            newHoldings = newHoldings.map((h2, i) => i === idx ? { ...h2, symbol: tx.symbol, qty: tx.qty, avgPrice: tx.price, currency: cur } : h2);
          } else {
            const newAvg = weightedAvg(h.qty, h.avgPrice, tx.qty, tx.price);
            newHoldings = newHoldings.map((h2, i) => i === idx ? { ...h2, qty: h.qty + tx.qty, avgPrice: newAvg } : h2);
          }
        } else if (idx < 0) {
          newHoldings = [...newHoldings, {
            id: Math.random().toString(36).slice(2, 10),
            symbol: tx.symbol, qty: tx.qty, avgPrice: tx.price,
            currency: cur, date: tx.date, name: '',
          }];
        }
        // Zdejmij środki na zakup (symetrycznie do SELL).
        // fromClosedPosition BUY: nie ruszaj holdings (SELL zredukuje), ale
        // też nie ruszaj cash — cash-flow wynika z Cash Ops, nie z Closed Pos.
        // Import XTB: kwota z kolumny Amount w walucie rachunku (cashAmount).
        if (affectsCash(tx)) {
          newCash = tx.cashAmount != null
            ? { ...newCash, [tx.cashCurrency]: (newCash[tx.cashCurrency] ?? 0) + tx.cashAmount }
            : { ...newCash, [cur]: (newCash[cur] ?? 0) - tx.qty * tx.price };
        }
      } else if (tx.type === 'SELL') {
        const idx = findHolding(newHoldings, tx.symbol);
        if (idx >= 0) {
          const newQty = newHoldings[idx].qty - tx.qty;
          newHoldings = newQty <= QTY_EPS
            ? newHoldings.filter((_, i) => i !== idx)
            : newHoldings.map((h2, i) => i === idx ? { ...h2, qty: newQty } : h2);
        }
        if (affectsCash(tx)) {
          newCash = tx.cashAmount != null
            ? { ...newCash, [tx.cashCurrency]: (newCash[tx.cashCurrency] ?? 0) + tx.cashAmount }
            : { ...newCash, [cur]: (newCash[cur] ?? 0) + tx.qty * tx.price };
        }
      }
    }

    // Snapshot pre-import state so undo can fully revert
    const preSnapshot = {
      holdings: JSON.parse(JSON.stringify(baseHoldings)),
      cash: JSON.parse(JSON.stringify(baseCash)),
    };

    const updated = {
      ...rd,
      portfolio: { ...rd.portfolio, holdings: newHoldings },
      transactions: allTransactions,
      cash: newCash,
      importSnapshots: { ...baseSnapshots, [importId]: preSnapshot },
    };

    writeInProgressRef.current += 1;
    try {
      await postSerialized(updated); // save first — state only updates after confirmed save
      setRawData(updated);
    } finally {
      endWrite();
    }
  }

  async function clearBrokerImport(importId) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    const filtered = (rd?.transactions ?? []).filter(t =>
      importId ? t.importId !== importId : !String(t.note ?? '').startsWith('Import brokera')
    );

    // Restore pre-import snapshot if available (fully reverts portfolio + cash)
    const snapshots = { ...(rd.importSnapshots ?? {}) };
    let restoredHoldings = rd?.portfolio?.holdings;
    let restoredCash = rd?.cash;
    if (importId && snapshots[importId]) {
      restoredHoldings = snapshots[importId].holdings;
      restoredCash = snapshots[importId].cash;
      delete snapshots[importId];
    }

    const updated = {
      ...rd,
      portfolio: { ...rd.portfolio, holdings: restoredHoldings },
      transactions: filtered,
      cash: restoredCash,
      importSnapshots: snapshots,
    };

    writeInProgressRef.current += 1;
    try {
      await postSerialized(updated); // save first
      setRawData(updated);
    } finally {
      endWrite();
    }
  }

  async function deleteSnapshot(date) {
    // Bez tego w widoku „Wszystkie" zmiana pojawiała się na ekranie, a serwer
    // odrzucał zapis (400) — po odświeżeniu znikała bez słowa.
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    const newSnapshots = { ...(rd?.snapshots ?? {}) };
    const newSnapshotsInv = { ...(rd?.snapshotsInvested ?? {}) };
    const newSnapshotsCap = { ...(rd?.snapshotsCapital ?? {}) };
    const newSnapshotsCapNative = { ...(rd?.snapshotsCapitalNative ?? {}) };
    delete newSnapshots[date];
    delete newSnapshotsInv[date];
    delete newSnapshotsCap[date];
    delete newSnapshotsCapNative[date];
    const updated = {
      ...rd, snapshots: newSnapshots, snapshotsRebuilt: (rd?.snapshotsRebuilt ?? []).filter(d => d !== date), snapshotsInvested: newSnapshotsInv,
      snapshotsCapital: newSnapshotsCap, snapshotsCapitalNative: newSnapshotsCapNative,
    };
    await postUpdate(updated);
  }

  async function setSnapshot(date, totalValue, investedValue, fxSnapshot) {
    // Bez tego w widoku „Wszystkie" zmiana pojawiała się na ekranie, a serwer
    // odrzucał zapis (400) — po odświeżeniu znikała bez słowa.
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    const updated = {
      ...rd,
      snapshots: { ...(rd.snapshots ?? {}), [date]: totalValue },
      snapshotsRebuilt: (rd.snapshotsRebuilt ?? []).filter(d => d !== date),
      snapshotsInvested: { ...(rd.snapshotsInvested ?? {}), [date]: investedValue },
      snapshotsFx: fxSnapshot
        ? { ...(rd.snapshotsFx ?? {}), [date]: fxSnapshot }
        : (rd.snapshotsFx ?? {}),
    };
    await postUpdate(updated);
  }

  // capitalInfo: { capital, native } z utils/capital.js — opcjonalne.
  async function saveSnapshot(totalValue, investedValue, fxSnapshot, capitalInfo) {
    if (!canWrite) return; // "all" view cannot save directly — use saveBatchSnapshots instead
    assertLoaded();
    const rd = rawDataRef.current;
    const today = localDate();
    // Zamrażamy kursy dnia razem ze snapshotem — inaczej historyczne
    // wartości pływałyby z aktualnym kursem NBP (widoczna wartość invested
    // zmieniałaby się mimo braku transakcji, patrz PR #15).
    const updated = {
      ...rd,
      snapshots: { ...(rd.snapshots ?? {}), [today]: totalValue },
      snapshotsInvested: { ...(rd.snapshotsInvested ?? {}), [today]: investedValue },
      snapshotsFx: fxSnapshot
        ? { ...(rd.snapshotsFx ?? {}), [today]: fxSnapshot }
        : (rd.snapshotsFx ?? {}),
      ...(capitalInfo && {
        snapshotsCapital: { ...(rd.snapshotsCapital ?? {}), [today]: capitalInfo.capital },
        snapshotsCapitalNative: { ...(rd.snapshotsCapitalNative ?? {}), [today]: capitalInfo.native },
      }),
    };
    await postUpdate(updated);
  }

  // Portfele, których dawną wartość można odtworzyć z transakcji: aktywny albo, w widoku
  // „Wszystkie”, każdy z osobna. data — tyle, ile potrzebuje rebuildStatus.
  const historyTargets = useMemo(() => {
    if (!rawData || stale) return [];
    if (canWrite) return activePortfolio && !shared ? [{ id: activePortfolioId, name: activePortfolio.name, data: rawData }] : [];
    if (activePortfolioId !== 'all') return [];
    return portfolios.map(p => {
      const h = rawData.historyByPortfolio?.[p.id];
      return h && { id: p.id, name: p.name, data: {
        transactions: (rawData.transactions ?? []).filter(t => t._portfolioId === p.id),
        portfolio: { holdings: (rawData.holdingsByPortfolio ?? []).filter(x => x._portfolioId === p.id) },
        snapshots: Object.fromEntries(h.dates.map(d => [d, 0])), historyMeta: h.meta,
      } };
    }).filter(Boolean);
  }, [rawData, stale, canWrite, activePortfolio, activePortfolioId, shared, portfolios]);

  // Zmiana całych danych portfela, także innego niż otwarty (w widoku „Wszystkie”).
  // change(dane) → nowe dane albo null (nic do zmiany).
  async function rewritePortfolio(id, change) {
    if (id === activePortfolioId) {      // jak każdy zapis: na bieżącym stanie, więc zmiana zrobiona w międzyczasie zostaje
      assertLoaded();
      const next = change(rawDataRef.current);
      if (next) await postUpdate(next);
      return !!next;
    }
    writeInProgressRef.current += 1;
    writeGenRef.current += 1;
    const url = `/api/portfolios/${id}/data`;
    const run = postChainRef.current.catch(() => {}).then(async () => {
      const { _version, _role, ...current } = (await api.get(url)).data;
      const next = change(current);
      if (next) await api.post(url, { ...next, _baseVersion: _version });
      return !!next;
    });
    postChainRef.current = run;
    refetchPendingRef.current = true;
    try { return await run; } finally { endWrite(); }
  }

  async function saveBatchSnapshots(snapshotsMap) {
    // snapshotsMap: {portfolioId: {total, invested, fx?, capital?, capitalNative?}}
    await api.post('/api/portfolios/save-snapshots', snapshotsMap);
  }

  async function addOtherAsset({ name, category, value: val, currency, note, deposit, future, pension, history }) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    const assets = rd?.otherAssets ?? [];
    const newAsset = {
      id: Math.random().toString(36).slice(2, 10),
      name, category, value: parseFloat(val), currency,
      note: note || '',
      ...(deposit ? { deposit } : {}),
      ...(future ? { future } : {}),
      ...(pension ? { pension } : {}),
      ...(history ? { history } : {}),
      updatedAt: localDate(),
    };
    const updated = { ...rd, otherAssets: [...assets, newAsset] };
    await postUpdate(updated);
  }

  async function editOtherAsset(id, changes) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    const assets = rd?.otherAssets ?? [];
    const updated = {
      ...rd,
      otherAssets: assets.map(a => a.id === id ? { ...a, ...changes, updatedAt: localDate() } : a),
    };
    await postUpdate(updated);
  }

  // Zamknięcie kontraktu: depozyt z wynikiem wraca do gotówki (wpis w historii),
  // a kontrakt znika z innych aktywów — jednym zapisem.
  async function closeFuture(id, closePrice, date) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    const asset = (rd?.otherAssets ?? []).find(a => a.id === id);
    if (!asset?.future) return;
    const { value, pl } = futureValue(asset.value, asset.future, closePrice);
    const r = applyTransaction({ holdings: rd?.portfolio?.holdings ?? [], cash: rd?.cash ?? {} }, {
      id: Math.random().toString(36).slice(2, 10),
      type: 'CASH', symbol: '', qty: null, price: value, currency: asset.currency || 'PLN', date,
      note: `${asset.future.code} × ${asset.future.contracts} @ ${closePrice}: ${pl >= 0 ? '+' : ''}${pl}`,
    });
    await postUpdate({
      ...rd,
      otherAssets: rd.otherAssets.filter(a => a.id !== id),
      transactions: [...(rd.transactions ?? []), r.tx],
      cash: r.cash,
    });
  }

  async function deleteOtherAsset(id) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    const assets = rd?.otherAssets ?? [];
    const updated = { ...rd, otherAssets: assets.filter(a => a.id !== id) };
    await postUpdate(updated);
  }

  async function addBond(bond) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    const bonds = rd?.bonds ?? [];
    const newBond = { id: Math.random().toString(36).slice(2, 10), ...bond };
    const updated = { ...rd, bonds: [...bonds, newBond] };
    await postUpdate(updated);
  }

  async function editBond(id, changes) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    const bonds = rd?.bonds ?? [];
    const updated = { ...rd, bonds: bonds.map(b => b.id === id ? { ...b, ...changes } : b) };
    await postUpdate(updated);
  }

  // Wykup, jego cofnięcie i odsetki do gotówki — utils/bondCash.js, jednym zapisem.
  async function bondWrite(change) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    await postUpdate({ ...rd, ...change(rd) });
  }
  const redeemBond = (id, opts) => bondWrite(rd => bondCash.redeemBond(rd, id, opts));
  const reopenBond = id => bondWrite(rd => bondCash.reopenBond(rd, id));
  const settleInterest = (items, opts) => bondWrite(rd => bondCash.settleInterest(rd, items, localDate(), opts));

  async function deleteBond(id) {
    if (!canWrite) throw new Error(tStatic(blockedMsg));
    assertLoaded();
    const rd = rawDataRef.current;
    const bonds = rd?.bonds ?? [];
    const updated = { ...rd, bonds: bonds.filter(b => b.id !== id) };
    await postUpdate(updated);
  }

  const value = {
    isAuthenticated: authed,
    displayName,
    login,
    logout,
    portfolio:    rawData?.portfolio?.holdings ?? [],
    // Widok zbiorczy: pozycje każdego portfela osobno (bez łączenia spółek).
    holdingsByPortfolio: rawData?.holdingsByPortfolio ?? null,
    transactions: rawData?.transactions ?? [],
    snapshots,
    cash:         rawData?.cash ?? {},
    otherAssets,
    bonds:        rawData?.bonds ?? [],
    loading,
    stale,
    error,
    refresh: fetchData,
    fxRates,
    fxStale,
    invested: portfolioInvested,
    saveCash,
    saveHoldings,
    saveTransactions,
    addTransaction,
    deleteTransaction,
    closeFuture,
    setTransactionLabels,
    importTransactions,
    saveSnapshot,
    saveBatchSnapshots,
    historyTargets,
    rewritePortfolio,
    setSnapshot,
    deleteSnapshot,
    addPosition,
    editPosition,
    applySplit,
    removePosition,
    sellPosition,
    renameSymbol,
    setSymbolCurrency,
    importBrokerTransactions,
    clearBrokerImport,
    portfolios,
    activePortfolioId,
    activePortfolio,
    viewOnly: !!shared && !canWrite,   // cudzy portfel w samym podglądzie — bez przycisków zapisu
    shared,              // aktywny portfel innej osoby: { owner, role, … } albo null
    sharedPortfolios,
    refreshShared,
    leavePortfolio,
    displayCurrency: activePortfolio?.currency || 'PLN',
    switchPortfolio,
    createPortfolio,
    restorePortfolios,
    updatePortfolio,
    deletePortfolio,
    groups,
    saveGroups,
    canWrite,
    logoMap,
    addOtherAsset,
    editOtherAsset,
    deleteOtherAsset,
    addBond,
    editBond,
    deleteBond,
    redeemBond,
    reopenBond,
    settleInterest,
    watchlistMigrationPending,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp musi być użyty wewnątrz AppProvider');
  return ctx;
}
