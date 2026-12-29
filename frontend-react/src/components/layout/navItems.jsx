// src/components/layout/navItems.jsx
import { Activity, ArrowLeftRight, BarChart3, Bell, Briefcase, Calculator, CalendarDays, CalendarRange, ChartPie, Coins, Eye, FileText, FlaskConical, Gift, LayoutGrid, Newspaper, Scale, Settings, Sparkles, SquareCheckBig, TrendingUpDown, Users, UsersRound, Zap } from 'lucide-react';

// Jeden rozmiar i grubość dla całej nawigacji (docs/REDESIGN-PLAN.md).
const ICON = { size: 18, strokeWidth: 2, 'aria-hidden': true };

// Na telefonie zakładki nad treścią Portfela — Transakcje i Dywidendy nie mają miejsca na dolnym pasku.
export const PORTFOLIO_PAGES = ['/portfolio', '/transactions', '/closed', '/dividends'];

export function getNavItems(t) {
  return [
    { to: '/',             icon: <LayoutGrid {...ICON} />, group: 'portfolio', label: t('nav_dashboard') },
    { to: '/today',        icon: <Zap {...ICON} />, group: 'portfolio', label: t('nav_today') },
    { to: '/portfolio',    icon: <Briefcase {...ICON} />, group: 'portfolio', label: t('nav_portfolio') },
    { to: '/transactions', icon: <ArrowLeftRight {...ICON} />, group: 'portfolio', label: t('nav_transactions'), section: 'nav_transactions' },
    { to: '/closed',       icon: <SquareCheckBig {...ICON} />, group: 'portfolio', label: t('nav_closed'), section: 'nav_transactions', short: t('nav_closed_short') },
    { to: '/dividends',    icon: <Coins {...ICON} />, group: 'portfolio', label: t('nav_dividends') },
    { to: '/clients',      icon: <UsersRound {...ICON} />, group: 'portfolio', label: t('nav_clients') },
    { to: '/history',      icon: <Activity {...ICON} />, group: 'portfolio', label: t('nav_history'), section: 'nav_results' },
    { to: '/report',       icon: <CalendarRange {...ICON} />, group: 'portfolio', label: t('nav_reports'), section: 'nav_results' },
    { to: '/wrapped',      icon: <Gift {...ICON} />, group: 'portfolio', label: t('nav_wrapped'), section: 'nav_results' },
    { to: '/market',       icon: <BarChart3 {...ICON} />, group: 'market', label: t('nav_market'), section: 'nav_market_section', short: t('nav_market_short') },
    { to: '/moves',        icon: <TrendingUpDown {...ICON} />, group: 'market', label: t('nav_moves'), section: 'nav_market_section' },
    { to: '/calendar',     icon: <CalendarDays {...ICON} />, group: 'market', label: t('nav_calendar'), section: 'nav_market_section' },
    { to: '/news',         icon: <Newspaper {...ICON} />, group: 'market', label: t('nav_news'), section: 'nav_market_section' },
    { to: '/espi',         icon: <FileText {...ICON} />, group: 'market', label: t('nav_espi') },
    { to: '/watchlist',    icon: <Eye {...ICON} />, group: 'market', label: t('nav_watchlist'), section: 'nav_watchlist' },
    { to: '/alerts',       icon: <Bell {...ICON} />, group: 'market', label: t('nav_alerts'), section: 'nav_watchlist' },
    { to: '/public',       icon: <Users {...ICON} />, group: 'market', label: t('nav_public') },
    { to: '/analysis',     icon: <ChartPie {...ICON} />, group: 'tools', label: t('nav_analysis') },
    { to: '/ai',           icon: <Sparkles {...ICON} />, group: 'tools', label: t('nav_ai') },
    { to: '/accounts',     icon: <Scale {...ICON} />, group: 'tools', label: t('nav_accounts'), section: 'nav_calculators', short: t('nav_accounts_short') },
    { to: '/oki',          icon: <Calculator {...ICON} />, group: 'tools', label: t('nav_oki'), section: 'nav_calculators', short: 'OKI' },
    { to: '/scenario',     icon: <FlaskConical {...ICON} />, group: 'tools', label: t('nav_scenario'), section: 'nav_calculators' },
  ];
}

// Menu boczne: strony z tym samym `section` to jedna pozycja (prowadzi do
// pierwszej z nich), a przełącza się między nimi zakładkami (SectionNav).
// Pełna lista zostaje w getNavItems — korzysta z niej wyszukiwarka.
export function getMenu(t) {
  const menu = [];
  for (const item of getNavItems(t)) {
    const same = item.section && menu.find(m => m.section === item.section);
    if (same) same.pages.push(item);
    else menu.push({ ...item, label: item.section ? t(item.section) : item.label, pages: [item] });
  }
  return menu;
}

export function getNavBottom(t) {
  return [
    { to: '/settings', icon: <Settings {...ICON} />, label: t('nav_settings') },
  ];
}

// Backward-compat static exports (identity function returns key as label — usable as fallback)
export const NAV_ITEMS = getNavItems(k => k);
export const NAV_BOTTOM = getNavBottom(k => k);
