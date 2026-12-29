// src/components/layout/Layout.jsx
import { lazy, useState, useEffect, useCallback, useRef } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Suspense } from 'react';
import RouteFallback, { PageSkeleton } from '../RouteFallback';
import Spinner from '../ui/Spinner.jsx';
import PageHeader from '../ui/PageHeader.jsx';
import ErrorBoundary from '../ErrorBoundary';
import { useT } from '../../context/LanguageContext';
import Sidebar from './Sidebar';
import Header from './Header';
import BottomNav from './BottomNav';
import OfflineBanner from './OfflineBanner.jsx';
import FxMissingBanner from './FxMissingBanner.jsx';
import SharedBanner from './SharedBanner.jsx';
import SectionNav from './SectionNav.jsx';
import WakingBanner from './WakingBanner.jsx';
import PullToRefresh from './PullToRefresh.jsx';
import useViewportReset from '../../hooks/useViewportReset.js';
import NewPortfolioModal from '../NewPortfolioModal.jsx';
import { HistoryAutoRebuild } from '../HistoryRebuild.jsx';
import { wizardPending, WIZARD_DONE_EVENT } from '../SetupWizard.jsx';
import { useApp } from '../../context/AppContext';
import { lsSet } from '../../utils/safeStorage.js';
import { useIsMobile } from '../../hooks/useIsMobile.js';

// Paleta ⌘K i okna, które z niej otwieramy — dociągane dopiero przy użyciu.
const CommandPalette = lazy(() => import('../CommandPalette.jsx'));
const StockDetailModal = lazy(() => import('../StockDetailModal.jsx'));
const AddStockModal = lazy(() => import('../AddStockModal.jsx'));
const ImportModal = lazy(() => import('../ImportModal.jsx'));

const THEME_KEY = 'myfund_theme';
const COLLAPSE_KEY = 'myfund_sidebar_collapsed';

// Strony, które same nie mają nagłówka — bez tego po przejściu z menu nie było
// widać, gdzie się jest. Strony z własnym tytułem (Dashboard, AI) celowo
// tu nie występują.
const PAGE_HEADINGS = {
  '/today':        ['nav_today',        'page_sub_today'],
  '/portfolio':    ['nav_portfolio',    'page_sub_portfolio'],
  '/history':      ['nav_history',      'page_sub_history'],
  '/closed':       ['closed_positions_title', 'closed_positions_subtitle'],
  '/transactions': ['nav_transactions', 'page_sub_transactions'],
  '/dividends':    ['nav_dividends',    'page_sub_dividends'],
  '/news':         ['news_title',       'news_subtitle'],
  '/espi':         ['nav_espi',         'page_sub_espi'],
  '/accounts':     ['nav_accounts',     'page_sub_accounts'],
  '/oki':          ['nav_oki',          'oki_title'],
  '/scenario':     ['nav_scenario',     'scenario_subtitle'],
  '/calendar':     ['nav_calendar',     'page_sub_calendar'],
  '/market':       ['nav_market',       'page_sub_market'],
  '/market/gpw':   ['nav_market',       'page_sub_market'],
  '/market/us':    ['nav_market',       'page_sub_market'],
  '/watchlist':    ['nav_watchlist',    'page_sub_watchlist'],
  '/clients':      ['nav_clients',      'page_sub_clients'],
  '/invite':       ['inv_heading',      'page_sub_invite'],
  '/public':       ['nav_public',       'page_sub_public'],
  '/alerts':       ['nav_alerts',       'page_sub_alerts'],
  '/analysis':     ['nav_analysis',     'page_sub_analysis'],
  '/settings':     ['nav_settings',     'page_sub_settings'],
};

// Strony, których treść nie zależy od wybranego portfela — przy jego zmianie zostają na ekranie.
const NO_PORTFOLIO_DATA = /^\/(settings|market|watchlist|alerts|clients|invite|public|wrapped)(\/|$)/;

export default function Layout() {
  const [theme, setTheme] = useState(() => localStorage.getItem(THEME_KEY) || 'dark');
  const isMobile = useIsMobile();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Zwinięte menu to wygoda jednej przeglądarki — pamiętane lokalnie.
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; }
  });
  const toggleTheme = useCallback(() => setTheme(th => (th === 'dark' ? 'light' : 'dark')), []);
  const closeSidebar = useCallback(() => setSidebarOpen(false), []);
  const [showNewPortfolio, setShowNewPortfolio] = useState(false);

  const { portfolios, shared, sharedPortfolios, activePortfolioId, switchPortfolio, isAuthenticated, loading, switching, error, portfolio, addPosition, refresh } = useApp();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteStock, setPaletteStock] = useState(null);
  const [paletteAdd, setPaletteAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [afterCreate, setAfterCreate] = useState(null);      // co otworzyć po utworzeniu pierwszego portfela
  const scroller = useRef(null);
  useViewportReset();

  // ⌘K / Ctrl+K — paleta poleceń (wcześniej tylko fokus na wyszukiwarce).
  useEffect(() => {
    function onKey(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(o => !o);
      }
    }
    window.addEventListener('keydown', onKey);
    const onOpen = () => setPaletteOpen(true);
    window.addEventListener('myfund-open-palette', onOpen);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('myfund-open-palette', onOpen); };
  }, []);
  const location = useLocation();
  const navigate = useNavigate();
  const t = useT();

  // Skróty z ikony aplikacji na telefonie (manifest → shortcuts): /?action=…
  useEffect(() => {
    const params = new URLSearchParams(location.search), action = params.get('action');
    if (!action) return;
    const open = { add: setPaletteAdd, import: setShowImport }[action];
    if (open && loading && !portfolios.length) return;      // jeszcze nie wiadomo, czy jest już portfel
    if (open && !portfolios.length && !shared) { setAfterCreate(action); setShowNewPortfolio(true); }
    else if (open) {
      if (activePortfolioId === 'all' && portfolios.length === 1) switchPortfolio(portfolios[0].id);      // jest tylko jedno miejsce zapisu
      open(true);
    }
    else if (action === 'search') setPaletteOpen(true);
    params.delete('action');
    navigate({ pathname: location.pathname, search: params.toString() }, { replace: true });
  }, [location.search, location.pathname, navigate, loading, portfolios, shared, activePortfolioId]); // eslint-disable-line react-hooks/exhaustive-deps
  const showSwitching = switching && !NO_PORTFOLIO_DATA.test(location.pathname);
  const heading = PAGE_HEADINGS[location.pathname.replace(/\/$/, '')];

  // Auto-open new portfolio modal only for genuinely new users (after data loads).
  // Guard against backend errors (503/timeouts): portfolios stays [] on a failed
  // fetch, so we'd otherwise pop the "create portfolio" modal at users who already
  // have data — during a Render cold start, for example.
  // Nowe konto: najpierw powitanie, potem to okno.
  const [wizardTick, setWizardTick] = useState(0);
  useEffect(() => {
    const onDone = () => setWizardTick(n => n + 1);
    window.addEventListener(WIZARD_DONE_EVENT, onDone);
    return () => window.removeEventListener(WIZARD_DONE_EVENT, onDone);
  }, []);
  useEffect(() => {
    if (isAuthenticated && !loading && !error && portfolios.length === 0 && !sharedPortfolios.length && location.pathname !== '/invite' && !wizardPending()) {
      setShowNewPortfolio(true);
    }
  }, [isAuthenticated, loading, error, portfolios.length, sharedPortfolios.length, location.pathname, wizardTick]);

  useEffect(() => { lsSet(COLLAPSE_KEY, collapsed ? '1' : '0'); }, [collapsed]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    lsSet(THEME_KEY, theme);
  }, [theme]);

  // Szerokosc czyta teraz useIsMobile (jedno zrodlo dla calej aplikacji);
  // tutaj zostaje tylko skutek uboczny: wyjscie z mobile zamyka szuflade.
  useEffect(() => {
    if (!isMobile) setSidebarOpen(false);
  }, [isMobile]);

  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: isMobile ? '1fr' : `${collapsed ? 68 : 232}px 1fr`,
      transition: 'grid-template-columns 0.2s ease',
      // Przypięte do krawędzi ekranu zamiast height: 100dvh. Na iPhonie (PWA)
      // po zamknięciu klawiatury lub powrocie z tła 100dvh potrafiło zostać
      // nieaktualne, a dokument przewijał się w górę — dolny pasek wisiał
      // nad pustym pasem i nie dało się go opuścić.
      position: 'fixed',
      inset: 0,
      // Telefon w poziomie: treść nie wchodzi pod wycięcie aparatu.
      paddingLeft: 'env(safe-area-inset-left)',
      paddingRight: 'env(safe-area-inset-right)',
      background: 'var(--bg)',
      color: 'var(--text)',
      overflow: 'hidden',
    }}>
      <Sidebar
        isMobile={isMobile}
        isOpen={sidebarOpen}
        onClose={closeSidebar}
        onNewPortfolio={() => setShowNewPortfolio(true)}
        theme={theme}
        onToggleTheme={toggleTheme}
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed(c => !c)}
      />
      <div style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {/* Nagłówek ma własną granicę i pusty fallback: pasek notowań czerpie
            z zewnętrznego API i już raz wywrócił całą aplikację ("tickers is
            not iterable"). Jego awaria ma go po prostu ukryć, nie zabierać
            użytkownikowi portfela. */}
        <ErrorBoundary name="header" fallback={null}>
          <Header
            theme={theme}
            onThemeToggle={toggleTheme}
            isMobile={isMobile}
          />
        </ErrorBoundary>
        {/* Pod nagłówkiem, nie nad nim: nagłówek ma odstęp na pasek statusu
            iPhone'a (safe-area). Nad nim komunikat chował się pod zegarem,
            a nagłówek dokładał drugi odstęp — pusty pas na górze. */}
        <OfflineBanner />
        <WakingBanner />
        <FxMissingBanner />
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <PullToRefresh scroller={scroller} />
        <main ref={scroller} style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch', padding: isMobile ? '16px 16px calc(var(--tabbar-h) + 28px)' : '24px max(28px, calc(50% - 792px)) 60px', width: '100%', containerType: 'inline-size', containerName: 'app' }}>
          {/* Suspense tutaj, a nie wokół <Routes> — dzięki temu przy przejściu
              między stronami menu i nagłówek zostają na miejscu, a wymienia się
              tylko obszar treści. Granica błędu w tym samym miejscu i z tego
              samego powodu; resetKey na ścieżce sprawia, że wyjście na inną
              stronę czyści komunikat. */}
          <ErrorBoundary
            name="page"
            resetKey={location.pathname}
            title={t('page_error')}
            hint={t('page_error_hint')}
          >
            {/* key na ścieżce: każda strona dostaje świeżą granicę Suspense.
                Router przełącza trasy w startTransition, a wtedy React trzyma
                na ekranie starą stronę, dopóki nie dojdzie kod nowej — na
                wolnym łączu stuknięcie w zakładkę przez 2 s nic nie zmieniało,
                nawet podświetlenie w dolnym pasku. Nowa granica pokazuje
                szkielet od razu (po 180 ms, patrz RouteFallback). */}
            <Suspense key={location.pathname} fallback={<RouteFallback />}>
              <SectionNav />
              <SharedBanner />
              {heading && <PageHeader title={t(heading[0])} subtitle={t(heading[1])} />}
              {showSwitching && (
                <div role="status" aria-busy="true">
                  <p className="mb-4 flex items-center gap-2.5 text-ui text-dim"><Spinner size="sm" className="shrink-0" />{t('switching_portfolio')}</p>
                  <PageSkeleton />
                </div>
              )}
              {/* Ukryta, nie odmontowana: strona zachowuje swój stan (filtry, wybrany zakres). */}
              <div className={showSwitching ? 'hidden' : 'contents'}><Outlet /></div>
            </Suspense>
          </ErrorBoundary>
        </main>
        </div>
      </div>
      {isMobile && <BottomNav onMore={() => setSidebarOpen(o => !o)} moreOpen={sidebarOpen} />}
      <HistoryAutoRebuild />
      {showNewPortfolio && (
        <NewPortfolioModal
          forImport={afterCreate === 'import'}
          onCreated={() => { if (afterCreate) navigate({ search: `?action=${afterCreate}` }, { replace: true }); }}
          onClose={() => { setShowNewPortfolio(false); setAfterCreate(null); }}
        />
      )}
      <Suspense fallback={null}>
        {paletteOpen && (
          <CommandPalette
            onClose={() => setPaletteOpen(false)}
            onOpenStock={setPaletteStock}
            onAddPosition={() => setPaletteAdd(true)}
            onNewPortfolio={() => setShowNewPortfolio(true)}
            onToggleTheme={toggleTheme}
          />
        )}
        {paletteStock && (
          <StockDetailModal item={paletteStock} onClose={() => setPaletteStock(null)} />
        )}
        {showImport && <ImportModal onClose={() => setShowImport(false)} />}
        {paletteAdd && (
          <AddStockModal
            existingPortfolio={portfolio}
            onSave={async data => { await addPosition(data); refresh(); }}
            onClose={() => setPaletteAdd(false)}
          />
        )}
      </Suspense>
    </div>
  );
}
