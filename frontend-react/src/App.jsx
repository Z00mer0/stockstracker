import React from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AppProvider, useApp } from './context/AppContext';
import { ChartProvider } from './context/ChartContext';
import { BillingProvider } from './context/BillingContext';
import Layout from './components/layout/Layout';
import AuthGate from './components/auth/AuthGate';
import UpdatePrompt from './components/UpdatePrompt';
import SetupWizard, { shouldShowWizard, WIZARD_RESTART_EVENT } from './components/SetupWizard';
import RouteFallback from './components/RouteFallback';
import ErrorBoundary from './components/ErrorBoundary';
import TermsPrompt from './components/TermsPrompt';

// Strony ładowane na żądanie. Wcześniej wszystkie 15 siedziało w jednej paczce
// ~2 MB, którą przeglądarka musiała ściągnąć i sparsować, zanim pokazała
// cokolwiek — łącznie z ekranem logowania. Teraz wejście ciągnie tylko trasę,
// na której użytkownik faktycznie jest.
const Dashboard       = React.lazy(() => import('./pages/Dashboard'));
const Portfolio       = React.lazy(() => import('./pages/Portfolio'));
const BigMoves        = React.lazy(() => import('./pages/BigMoves'));
const PublicPortfolios = React.lazy(() => import('./pages/PublicPortfolios'));
const MonthlyReport   = React.lazy(() => import('./pages/MonthlyReport'));
const YearWrapped     = React.lazy(() => import('./pages/YearWrapped'));
const History         = React.lazy(() => import('./pages/History'));
const Transactions    = React.lazy(() => import('./pages/Transactions'));
const Dividends       = React.lazy(() => import('./pages/Dividends'));
const Calendar        = React.lazy(() => import('./pages/Calendar'));
const MarketSummary   = React.lazy(() => import('./pages/MarketSummary'));
const Watchlist       = React.lazy(() => import('./pages/Watchlist'));
const Alerts          = React.lazy(() => import('./pages/Alerts'));
const ScenarioLab     = React.lazy(() => import('./pages/ScenarioLab'));
const OkiCalculator   = React.lazy(() => import('./pages/OkiCalculator'));
const AccountCompare  = React.lazy(() => import('./pages/AccountCompare'));
const Analysis        = React.lazy(() => import('./pages/Analysis'));
const AiInsights      = React.lazy(() => import('./pages/AiInsights'));
const Espi            = React.lazy(() => import('./pages/Espi'));
const Today           = React.lazy(() => import('./pages/Today'));
const News            = React.lazy(() => import('./pages/News'));
const ClosedPositions = React.lazy(() => import('./pages/ClosedPositions'));
const Settings        = React.lazy(() => import('./pages/Settings'));
const Clients         = React.lazy(() => import('./pages/Clients'));
const Invite          = React.lazy(() => import('./pages/Invite'));
const SharedPortfolio = React.lazy(() => import('./pages/SharedPortfolio'));
// Przegląd komponentów — tylko w `vite dev`. W buildzie warunek jest stałym
// false, więc import (i cały plik) wypada z paczki.
const UiKit = import.meta.env.DEV ? React.lazy(() => import('./pages/UiKit')) : null;

function AppRoutes() {
  const { isAuthenticated, login, portfolio, transactions, portfolios, bonds, otherAssets, loading, error } = useApp();
  const [wizardDone, setWizardDone] = React.useState(false);
  React.useEffect(() => {
    const again = () => setWizardDone(false);
    window.addEventListener(WIZARD_RESTART_EVENT, again);
    return () => window.removeEventListener(WIZARD_RESTART_EVENT, again);
  }, []);
  const location = useLocation();

  // Publiczny widok udostępnionego portfela — bez logowania
  if (location.pathname.startsWith('/s/')) {
    return (
      <React.Suspense fallback={<RouteFallback />}>
        <ErrorBoundary name="shared">
          <Routes>
            <Route path="/s/:token" element={<SharedPortfolio />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </ErrorBoundary>
      </React.Suspense>
    );
  }

  if (!isAuthenticated) {
    return <AuthGate onLogin={login} />;
  }

  // Pusty portfel w trakcie ładowania albo po błędzie serwera to nie „nowy
  // użytkownik" — bez tego kreator powitalny wyskakiwał przy każdym pierwszym
  // wczytaniu na nowym urządzeniu i zasłaniał komunikat o awarii (np. gdy
  // Render się budzi). Ta sama osłona co przy oknie „Nowy portfel" w Layout.
  // Zaproszenie do cudzego portfela ma pierwszeństwo przed kreatorem.
  const showWizard = !wizardDone && location.pathname !== '/invite' && !loading && !error && shouldShowWizard({ portfolio, transactions, portfolios, bonds, otherAssets });

  return (
    <BillingProvider>
      {showWizard ? <SetupWizard onDone={() => setWizardDone(true)} /> : <TermsPrompt />}
      <Routes>
        <Route element={<Layout />}>
          <Route index              element={<Dashboard />} />
          <Route path="today"       element={<Today />} />
          <Route path="portfolio"   element={<Portfolio />} />
          <Route path="history"     element={<History />} />
          <Route path="transactions" element={<Transactions />} />
          <Route path="closed"      element={<ClosedPositions />} />
          <Route path="dividends"   element={<Dividends />} />
          <Route path="calendar"    element={<Calendar />} />
          <Route path="market/:market?" element={<MarketSummary />} />
          <Route path="watchlist"   element={<Watchlist />} />
          <Route path="moves"       element={<BigMoves />} />
          <Route path="public"      element={<PublicPortfolios />} />
          <Route path="report"      element={<MonthlyReport />} />
          <Route path="wrapped"     element={<YearWrapped />} />
          <Route path="alerts"      element={<Alerts />} />
          <Route path="scenario"    element={<ScenarioLab />} />
          <Route path="accounts"    element={<AccountCompare />} />
          <Route path="oki"         element={<OkiCalculator />} />
          <Route path="analysis"    element={<Analysis />} />
          <Route path="ai"          element={<AiInsights />} />
          <Route path="news"        element={<News />} />
          <Route path="espi"        element={<Espi />} />
          <Route path="clients"     element={<Clients />} />
          <Route path="invite"      element={<Invite />} />
          <Route path="settings"    element={<Settings />} />
          {UiKit && <Route path="dev/ui" element={<UiKit />} />}
          <Route path="*"           element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BillingProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      {/* Ostatnia deska ratunku — łapie też awarie samych kontekstów. Celowo
          bez tłumaczeń: jeśli wywalił się AppProvider, to i warstwa
          językowa może być niesprawna. */}
      <ErrorBoundary name="root">
        <AppProvider>
          <ChartProvider>
            <AppRoutes />
            <UpdatePrompt />
          </ChartProvider>
        </AppProvider>
      </ErrorBoundary>
    </BrowserRouter>
  );
}
