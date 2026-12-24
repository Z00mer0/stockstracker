// src/components/layout/Header.jsx
import { lazy, Suspense, useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useApp } from '../../context/AppContext';
import { usePrivacy } from '../../context/PrivacyContext';
import { useLanguage, useT } from '../../context/LanguageContext';
// Okna dociągane dopiero przy otwarciu — okno spółki ciągnie za sobą
// zakładki finansów, wskaźników i AI, zbędne przy pierwszym wczytaniu.
const AddStockModal = lazy(() => import('../AddStockModal'));
const StockDetailModal = lazy(() => import('../StockDetailModal'));
import NotificationBell from '../NotificationBell';
import { Sun, Moon, Eye, EyeOff, Search, CalendarDays, ChevronDown } from 'lucide-react';
import { Menu } from '../ui';
import { lsSet } from '../../utils/safeStorage.js';
import { formatNumber } from '../../utils/format.js';
import { isEarlyClose } from '../../utils/marketCalendar.js';

function isEuropeDST() {
  const now = new Date();
  const y = now.getUTCFullYear();
  const lastSunMarch = new Date(Date.UTC(y, 2, 31));
  while (lastSunMarch.getUTCDay() !== 0) lastSunMarch.setUTCDate(lastSunMarch.getUTCDate() - 1);
  const lastSunOct = new Date(Date.UTC(y, 9, 31));
  while (lastSunOct.getUTCDay() !== 0) lastSunOct.setUTCDate(lastSunOct.getUTCDate() - 1);
  return now >= lastSunMarch && now < lastSunOct;
}

function isUsDST() {
  const now = new Date();
  const y = now.getUTCFullYear();
  // Second Sunday of March (starts at >= Mar 8)
  const secondSunMar = new Date(Date.UTC(y, 2, 8));
  while (secondSunMar.getUTCDay() !== 0) secondSunMar.setUTCDate(secondSunMar.getUTCDate() + 1);
  // First Sunday of November
  const firstSunNov = new Date(Date.UTC(y, 10, 1));
  while (firstSunNov.getUTCDay() !== 0) firstSunNov.setUTCDate(firstSunNov.getUTCDate() + 1);
  return now >= secondSunMar && now < firstSunNov;
}

const GPW_HOLIDAYS = new Set([
  '2025-01-01','2025-01-06','2025-04-18','2025-04-21','2025-05-01',
  '2025-06-19','2025-08-15','2025-11-11','2025-12-24','2025-12-25','2025-12-26','2025-12-31',
  '2026-01-01','2026-01-06','2026-04-03','2026-04-06','2026-05-01',
  '2026-06-04','2026-11-11','2026-12-24','2026-12-25','2026-12-31',
  '2027-01-01','2027-01-06','2027-03-26','2027-03-29','2027-05-03',
  '2027-05-27','2027-11-01','2027-11-11','2027-12-24','2027-12-31',
]);

const NYSE_HOLIDAYS = new Set([
  '2025-01-01','2025-01-20','2025-02-17','2025-04-18','2025-05-26',
  '2025-06-19','2025-07-04','2025-09-01','2025-11-27','2025-12-25',
  '2026-01-01','2026-01-19','2026-02-16','2026-04-03','2026-05-25',
  '2026-06-19','2026-07-03','2026-09-07','2026-11-26','2026-12-25',
  '2027-01-01','2027-01-18','2027-02-15','2027-03-26','2027-05-31',
  '2027-06-18','2027-07-05','2027-09-06','2027-11-25','2027-12-24',
]);

const LSE_HOLIDAYS = new Set([
  '2025-01-01','2025-04-18','2025-04-21','2025-05-05','2025-05-26',
  '2025-08-25','2025-12-25','2025-12-26',
  '2026-01-01','2026-04-03','2026-04-06','2026-05-04','2026-05-25',
  '2026-08-31','2026-12-25','2026-12-28',
  '2027-01-01','2027-03-26','2027-03-29','2027-05-03','2027-05-31',
  '2027-08-30','2027-12-27','2027-12-28',
]);

function getMarketStatuses() {
  const now = new Date();
  const day = now.getUTCDay();
  const t = now.getUTCHours() * 60 + now.getUTCMinutes();
  const isWd = day >= 1 && day <= 5;
  const euDst = isEuropeDST();
  const usDst = isUsDST();
  const d = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(now.getUTCDate()).padStart(2, '0')}`;
  return [
    { label: 'GPW',  open: isWd && !GPW_HOLIDAYS.has(d)  && t >= (euDst ? 420 : 480) && t < (euDst ? 905 : 965) },
    { label: 'NYSE', open: isWd && !NYSE_HOLIDAYS.has(d) && t >= (usDst ? 810 : 870) && t < (usDst ? 1200 : 1260) - (isEarlyClose(d) ? 180 : 0) },
    { label: 'LSE',  open: isWd && !LSE_HOLIDAYS.has(d)  && t >= (euDst ? 420 : 480) && t < (euDst ? 930 : 990) },
  ];
}

// Prędkość przewijania taśmy notowań w pikselach na sekundę.
const TICKER_SPEED_PX_S = 18;

const FX_KEYS = new Set(['EUR/PLN', 'USD/PLN']);
const CACHE_KEY = 'myfund_market_tickers';
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

function formatPrice(key, price, locale = 'pl-PL') {
  if (price == null) return '—';
  if (FX_KEYS.has(key)) return formatNumber(price, 3);
  return Math.round(price).toLocaleString(locale).replace(/\u00A0/g, ' ');
}

function loadCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const { tickers, ts } = JSON.parse(raw);
    if (Date.now() - ts > CACHE_TTL) return null;
    return tickers;
  } catch { return null; }
}

function saveCache(tickers) {
  try { lsSet(CACHE_KEY, JSON.stringify({ tickers, ts: Date.now() })); } catch {}
}

const FALLBACK_TICKERS = [
  { key: 'WIG20',   price: null, delta: null },
  { key: 'S&P500',  price: null, delta: null },
  { key: 'NASDAQ',  price: null, delta: null },
  { key: 'DAX',     price: null, delta: null },
  { key: 'EUR/PLN', price: null, delta: null },
  { key: 'USD/PLN', price: null, delta: null },
];

const SunIcon  = () => <Sun size={15} aria-hidden />;
const MoonIcon = () => <Moon size={15} aria-hidden />;
const EyeIcon  = ({ closed, size = 15 }) => closed ? <EyeOff size={size} aria-hidden /> : <Eye size={size} aria-hidden />;

// Telefon: wybór portfela wprost w nagłówku (wcześniej tylko w „Więcej”).
function PortfolioSwitch() {
  const t = useT();
  const { portfolios, sharedPortfolios, groups = [], activePortfolioId, switchPortfolio } = useApp();
  const items = [{ id: 'all', name: t('nav_all') }, ...groups.map(g => ({ id: `group:${g.id}`, name: g.name })), ...portfolios, ...sharedPortfolios];
  const active = items.find(p => p.id === activePortfolioId) ?? items[0];
  return (
    <div className="min-w-0 flex-1">
      <Menu
        width={260}
        label={t('nav_portfolios')}
        items={items.map(p => ({ label: p.name, checked: p.id === active.id, hint: p.owner || p.currency, onSelect: () => switchPortfolio(p.id) }))}
        trigger={(
          <button type="button" aria-label={`${t('nav_portfolios')}: ${active.name}`} className="flex h-11 max-w-full items-center gap-1.5 text-[16px] font-bold text-fg">
            <span className="truncate">{active.name}</span>
            <ChevronDown size={16} aria-hidden className="shrink-0 text-dim" />
          </button>
        )}
      />
    </div>
  );
}

export default function Header({ theme, onThemeToggle, isMobile }) {
  const { refresh, portfolio, addPosition, viewOnly } = useApp();
  const { isPrivate, toggle: togglePrivacy } = usePrivacy();
  const { language, locale, toggle: toggleLanguage } = useLanguage();
  const t = useT();
  const navigate = useNavigate();
  // Dodawanie transakcji ma sens tylko na Portfelu — na pozostałych stronach
  // miejsce po prawej zajmuje dzwonek powiadomień.
  const { pathname } = useLocation();
  const isPortfolioPage = pathname.startsWith('/portfolio');
  // Telefon: jeden rząd nagłówka. Notowania indeksów i status giełd zajmowały
  // stale kawał ekranu — są tam, gdzie się ich szuka, na stronie Rynek.
  const showTicker = !isMobile || pathname.startsWith('/market');
  const [markets, setMarkets] = useState(getMarketStatuses);
  const [showAdd, setShowAdd] = useState(false);
  const [selectedStock, setSelectedStock] = useState(null);
  const [tickers, setTickers] = useState(() => loadCache() ?? FALLBACK_TICKERS);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef(null);
  const inputRef = useRef(null);
  const tickerRef = useRef(null);
  const trackRef = useRef(null);
  const tickerPaused = useRef(false);
  const dragRef = useRef({ active: false, startX: 0, startOffset: 0 });
  const offsetRef = useRef(0);
  const periodRef = useRef(0);
  const [copies, setCopies] = useState(2);

  // Taśma jedzie transformem, nie scrollem.
  //
  // scrollLeft jest kwantowany — przeglądarka zapisuje go z dokładnością do
  // piksela (na iOS do pełnego), więc przy cyklu 410.77 px zawinięcie siadało
  // na 411 i zostawała resztka, którą widać jako drgnięcie. Do tego kontener
  // miał -webkit-overflow-scrolling: touch, gdzie programowy zapis scrollLeft
  // miesza się z inercją iOS-a. translate3d przyjmuje wartości ułamkowe co do
  // subpiksela, leci na kompozytorze i nie ma z inercją nic wspólnego, więc
  // zawinięcie jest dokładnie o jeden cykl — bez reszty.
  const setTrackOffset = useCallback((value) => {
    const track = trackRef.current;
    if (track) track.style.transform = `translate3d(${-value}px, 0, 0)`;
  }, []);

  // Długość jednego pełnego cyklu taśmy, mierzona z DOM-u.
  //
  // Kusi wziąć szerokość / 2 (treść jest zdublowana), ale kontener ma flexowy
  // `gap`: przy 2N elementach jest 2N-1 przerw, więc połowa szerokości to N
  // elementów i N-0.5 przerwy, a pełny cykl to N elementów i N przerw.
  // Pozycja pierwszego elementu drugiej kopii daje cykl co do subpiksela,
  // niezależnie od gapu i szerokości tekstów.
  const measurePeriod = useCallback(() => {
    const track = trackRef.current;
    const box = tickerRef.current;
    const kids = track?.children;
    const per = tickers.length;
    if (!box || !kids || !per || kids.length < per * 2) return;
    // getBoundingClientRect, nie offsetLeft: offsetLeft zaokrągla do pełnych
    // pikseli, a ułamkowa reszta wystarczy, żeby tekst usiadł po zawinięciu
    // na innym subpikselu.
    const period = kids[per].getBoundingClientRect().left - kids[0].getBoundingClientRect().left;
    if (period <= 0) return;
    periodRef.current = period;
    // Treść musi starczyć na całą szerokość paska nawet przy offsecie tuż
    // przed zawinięciem, inaczej z prawej strony wyjrzałaby dziura.
    // Ostatnia kopia nie ma za sobą przerwy, więc treść jest o jeden gap
    // węższa niż copies * period — stąd gap wyliczony z pomiaru.
    const gap = copies * period - track.scrollWidth;
    const needed = Math.max(2, Math.ceil((box.clientWidth + gap) / period) + 1);
    setCopies(c => (c === needed ? c : needed));
  }, [tickers.length, copies]);

  // Szerokości pozycji zmieniają się, gdy dojadą notowania (— zamienia się
  // na liczbę) i przy obrocie ekranu, więc cykl mierzymy ponownie.
  useEffect(() => {
    measurePeriod();
    window.addEventListener('resize', measurePeriod);
    return () => window.removeEventListener('resize', measurePeriod);
  }, [measurePeriod, tickers, isMobile, locale, copies, showTicker]);

  // Prędkość liczona w pikselach na sekundę, nie na klatkę: iPhone z
  // ProMotion renderuje 120 Hz, więc stałe „+0.6 na klatkę" jechało tam
  // dwa razy szybciej niż na 60 Hz desktopie.
  useEffect(() => {
    let frameId;
    let last = performance.now();
    function tick(now) {
      // Clamp — po powrocie z tła delta potrafi być wielosekundowa
      // i taśma przeskoczyłaby kawał drogi jednym susem.
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const period = periodRef.current;
      if (period > 0 && !tickerPaused.current && !dragRef.current.active) {
        let next = offsetRef.current + TICKER_SPEED_PX_S * dt;
        if (next >= period) next -= period;
        offsetRef.current = next;
        setTrackOffset(next);
      }
      frameId = requestAnimationFrame(tick);
    }
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [setTrackOffset]);

  // Przeciąganie na Pointer Events — jeden zestaw handlerów dla myszy i
  // palca. Natywnego scrolla już nie ma (kontener jest overflow: hidden),
  // więc pozycję przy przeciąganiu ustawiamy sami, w tej samej jednostce
  // co animacja. touchAction: 'pan-y' zostawia pionowe przewijanie strony.
  function normalizeOffset(value) {
    const period = periodRef.current;
    if (!(period > 0)) return 0;
    return ((value % period) + period) % period;
  }
  function handleTickerPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dragRef.current = { active: true, startX: e.clientX, startOffset: offsetRef.current };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.currentTarget.style.cursor = 'grabbing';
  }
  function handleTickerPointerMove(e) {
    if (!dragRef.current.active) return;
    const next = normalizeOffset(dragRef.current.startOffset - (e.clientX - dragRef.current.startX));
    offsetRef.current = next;
    setTrackOffset(next);
  }
  function handleTickerPointerUp(e) {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    e.currentTarget.style.cursor = 'grab';
  }

  useEffect(() => {
    const id = setInterval(() => setMarkets(getMarketStatuses()), 60000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    async function fetchTickers() {
      try {
        const res = await fetch('/api/market');
        if (!res.ok) return;
        const { tickers: fresh } = await res.json();
        setTickers(fresh);
        saveCache(fresh);
      } catch {}
    }
    if (!loadCache()) fetchTickers();
    // Refresh when cache expires
    const id = setInterval(() => {
      if (!loadCache()) fetchTickers();
    }, 60000);
    return () => clearInterval(id);
  }, []);

  // ⌘K otwiera paletę poleceń (Layout); tu tylko Esc dla wyszukiwarki.
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') { setSearchOpen(false); setQuery(''); inputRef.current?.blur(); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Close on outside click
  useEffect(() => {
    function onDown(e) { if (searchRef.current && !searchRef.current.contains(e.target)) { setSearchOpen(false); setQuery(''); } }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const [externalResults, setExternalResults] = useState([]);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setExternalResults([]); return; }
    const id = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
        if (!res.ok) return;
        const { results } = await res.json();
        // Only show external results for symbols not already in portfolio
        const portfolioSymbols = new Set((portfolio ?? []).map(p => p.symbol));
        setExternalResults((results ?? []).filter(r => !portfolioSymbols.has(r.symbol)).slice(0, 4));
      } catch {}
    }, 350);
    return () => clearTimeout(id);
  }, [query, portfolio]);

  const q = query.trim().toLowerCase();
  const portfolioResults = q.length < 1
    ? (portfolio ?? []).slice(0, 6)
    : (portfolio ?? []).filter(p => p.symbol?.toLowerCase().includes(q) || p.name?.toLowerCase().includes(q)).slice(0, 6);
  const searchResults = portfolioResults;
  const showExternal = externalResults.length > 0 && q.length >= 2;

  function handleSearchSelect(item) {
    setSearchOpen(false); setQuery(''); setExternalResults([]);
    setSelectedStock(item);
  }
  function handleExternalSelect(item) {
    setSearchOpen(false); setQuery(''); setExternalResults([]);
    setSelectedStock({ symbol: item.symbol, name: item.name, qty: 0, currency: item.exchange?.includes('Warsaw') || item.symbol.endsWith('.WA') ? 'PLN' : 'USD' });
  }

  const iconBtn = {
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    width: isMobile ? 44 : 32, height: isMobile ? 44 : 32, borderRadius: 8,
    background: 'none', border: 'none',
    color: 'var(--text-dim)', cursor: 'pointer',
    transition: 'background 0.1s, color 0.1s',
  };

  const searchBlock = (
    <div ref={searchRef} style={{ position: 'relative', maxWidth: 200, flex: '0 1 200px' }}>
        <Search size={14} aria-hidden style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-faint)', pointerEvents: 'none', zIndex: 1 }} />
        <input
          ref={inputRef}
          className="field-input"
          style={{ paddingLeft: 32, paddingRight: 44, height: 34, fontSize: 12, color: 'var(--text-dim)' }}
          placeholder={t('search_placeholder')}
          value={query}
          onChange={e => { setQuery(e.target.value); setSearchOpen(true); }}
          onFocus={() => setSearchOpen(true)}
        />
        {!query && (
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event('myfund-open-palette'))}
            aria-label={t('cmd_title')}
            title={t('cmd_title')}
            style={{
              position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)',
              fontSize: 12, color: 'var(--text-faint)', background: 'var(--panel-2)',
              border: '1px solid var(--border)', borderRadius: 4, padding: '1px 5px',
              fontFamily: 'var(--font-mono)', cursor: 'pointer',
            }}
          >⌘K</button>
        )}
        {searchOpen && (searchResults.length > 0 || showExternal) && (
          <div style={{
            position: 'absolute', top: '100%', left: 0, right: 0, marginTop: 4,
            background: 'var(--bg-2)', border: '1px solid var(--border)', borderRadius: 8,
            boxShadow: '0 8px 24px rgba(0,0,0,0.4)', zIndex: 100, overflow: 'hidden',
          }}>
            {searchResults.length > 0 && (
              <>
                {!query && <div style={{ padding: '6px 12px 4px', fontSize: 12, color: 'var(--text-faint)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{t('your_portfolio')}</div>}
                {searchResults.map(item => (
                  <div key={item.symbol}
                    onMouseDown={() => handleSearchSelect(item)}
                    style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', cursor: 'pointer', transition: 'background 0.1s' }}
                    onMouseEnter={e => e.currentTarget.style.background = 'var(--panel-2)'}
                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                  >
                    <span style={{ width: 28, height: 28, borderRadius: 6, background: 'var(--panel-2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, color: 'var(--accent)', flexShrink: 0 }}>{item.symbol?.slice(0, 2)}</span>
                    <div style={{ flex: 1, overflow: 'hidden' }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.symbol}</div>
                      {item.name && <div style={{ fontSize: 12, color: 'var(--text-faint)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.name}</div>}
                    </div>
                    <span className="mono" style={{ fontSize: 12, color: 'var(--text-dim)', flexShrink: 0 }}>{item.qty} szt.</span>
                  </div>
                ))}
              </>
            )}
            {showExternal && (
              <>
                <div style={{ padding: '6px 12px 4px', fontSize: 12, color: 'var(--text-faint)', textTransform: 'uppercase', letterSpacing: '0.06em', borderTop: searchResults.length > 0 ? '1px solid var(--border)' : 'none' }}>{t('search_exchange')}</div>
                {externalResults.map(item => (
                  <div key={item.symbol}
                    onMouseDown={() => handleExternalSelect(item)}
                    style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', cursor: 'pointer', transition: 'background 0.1s' }}
                    onMouseEnter={e => e.currentTarget.style.background = 'var(--panel-2)'}
                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                  >
                    <span style={{ width: 28, height: 28, borderRadius: 6, background: 'var(--panel-2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, color: 'var(--text-dim)', flexShrink: 0 }}>{item.symbol?.slice(0, 2)}</span>
                    <div style={{ flex: 1, overflow: 'hidden' }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.symbol}</div>
                      {item.name && <div style={{ fontSize: 12, color: 'var(--text-faint)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.name}</div>}
                    </div>
                    <span style={{ fontSize: 12, color: 'var(--text-faint)', flexShrink: 0 }}>{item.exchange}</span>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
    </div>
  );

  // Ticker strip — pudełko przycina, wewnętrzny tor jedzie transformem.
  const tickerStrip = (
      <div
        ref={tickerRef}
        onMouseEnter={() => { tickerPaused.current = true; }}
        onMouseLeave={() => { tickerPaused.current = false; }}
        onPointerDown={handleTickerPointerDown}
        onPointerMove={handleTickerPointerMove}
        onPointerUp={handleTickerPointerUp}
        onPointerCancel={handleTickerPointerUp}
        style={{
          flex: 1,
          minWidth: 0,
          overflow: 'hidden',
          cursor: 'grab',
          userSelect: 'none',
          touchAction: 'pan-y',
          // Wygaszenie brzegów — bez niego pasek ucinał nazwy w pół litery
          // („&P500"), co wyglądało jak błąd, a nie jak przewijanie.
          maskImage: 'linear-gradient(90deg, transparent, #000 24px, #000 calc(100% - 24px), transparent)',
          WebkitMaskImage: 'linear-gradient(90deg, transparent, #000 24px, #000 calc(100% - 24px), transparent)',
        }}
      >
        <div
          ref={trackRef}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: isMobile ? 14 : 18,
            width: 'max-content',
            willChange: 'transform',
          }}
        >
          {Array.from({ length: copies }, () => tickers).flat().map((tick, i) => (
            <div key={`${tick.key}-${i}`} aria-hidden={i >= tickers.length || undefined} style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
              <span style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', color: 'var(--text-dim)', letterSpacing: '0.04em' }}>{tick.key}</span>
              <span className="mono" style={{ fontSize: isMobile ? 11 : 12, color: 'var(--text)' }}>{formatPrice(tick.key, tick.price, locale)}</span>
              {tick.delta != null && (
                <span className="mono" style={{ fontSize: 11, color: tick.delta >= 0 ? 'var(--up)' : 'var(--down)' }}>
                  {tick.delta >= 0 ? '+' : ''}{tick.delta.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
  );

  // Status giełd — na komputerze w głównym rzędzie, na telefonie na stronie Rynek
  const marketDots = (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
          {markets.map(m => (
            <span key={m.label} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--text-faint)' }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: m.open ? 'var(--up)' : 'var(--text-faint)', display: 'inline-block' }} />
              {m.label}
            </span>
          ))}
        </div>
  );

  const actions = (
    <>
      {/* Motyw i język — na telefonie w menu „Więcej” i w Ustawieniach */}
      {!isMobile && <button
        style={iconBtn}
        onClick={onThemeToggle}
        title={theme === 'dark' ? t('light_theme') : t('dark_theme')}
        aria-label={theme === 'dark' ? t('light_theme') : t('dark_theme')}
      >
        {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
      </button>}

      {isMobile && (
        <button style={iconBtn} onClick={() => window.dispatchEvent(new Event('myfund-open-palette'))} aria-label={t('hdr_search')}>
          <Search size={19} aria-hidden />
        </button>
      )}

      {/* Privacy toggle */}
      <button
        style={iconBtn}
        onClick={togglePrivacy}
        title={isPrivate ? t('show_values') : t('hide_values')}
        aria-label={isPrivate ? t('show_values') : t('hide_values')}
      >
        <EyeIcon closed={isPrivate} size={isMobile ? 19 : 15} />
      </button>

      {/* Language toggle */}
      {!isMobile && <button
        style={iconBtn}
        onClick={toggleLanguage}
        title={language === 'pl' ? 'Switch to English' : 'Przełącz na Polski'}
      >
        <span style={{ fontSize: 18, lineHeight: 1 }}>
          {language === 'pl' ? '🇬🇧' : '🇵🇱'}
        </span>
      </button>}

      {/* Calendar / earnings shortcut */}
      {!isMobile && (
        <button
          style={iconBtn}
          onClick={() => navigate('/calendar')}
          title={t('earnings_calendar')}
          aria-label={t('earnings_calendar')}
        >
          <CalendarDays size={15} aria-hidden />
        </button>
      )}

      {/* Powiadomienia rynkowe — karty czekają za dzwonkiem zamiast zasłaniać
          zawartość strony od razu po wejściu. */}
      <NotificationBell buttonStyle={iconBtn} />

      {/* Add transaction CTA — tylko na Portfelu */}
      {isPortfolioPage && !viewOnly && (
        <button className="btn btn-primary" onClick={() => setShowAdd(true)} style={{ fontSize: 12, whiteSpace: 'nowrap', flexShrink: 0 }}>
          {isMobile ? '+' : t('add_transaction')}
        </button>
      )}
    </>
  );

  return (
    <header style={{
      flexShrink: 0,
      display: 'flex', flexDirection: 'column',
      background: 'var(--bg-2)',
      borderBottom: '1px solid var(--border)',
      position: 'sticky', top: 0, zIndex: 10,
      // iPhone (viewport-fit=cover): tło nagłówka pod paskiem statusu, treść niżej.
      paddingTop: 'env(safe-area-inset-top)',
    }}>
      <div style={{
        height: isMobile ? 52 : 56, display: 'flex', alignItems: 'center',
        gap: isMobile ? 0 : 12,
        padding: isMobile ? '0 8px 0 16px' : '0 20px',
      }}>
        {isMobile ? <PortfolioSwitch /> : <>{searchBlock}{tickerStrip}{marketDots}</>}
        {actions}
      </div>

      {isMobile && showTicker && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0 16px 10px' }}>
          {tickerStrip}
          {marketDots}
        </div>
      )}

      <Suspense fallback={null}>
      {showAdd && (
        <AddStockModal
          existingPortfolio={portfolio}
          onSave={async (data) => { await addPosition(data); refresh(); }}
          onClose={() => setShowAdd(false)}
        />
      )}

      {selectedStock && (
        <StockDetailModal
          item={selectedStock}
          onClose={() => setSelectedStock(null)}
        />
      )}
      </Suspense>
    </header>
  );
}
