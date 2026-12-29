import { useEffect, useRef } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useT } from '../../context/LanguageContext';
import { cx } from '../ui/cx.js';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { PORTFOLIO_PAGES, getMenu, getNavItems } from './navItems.jsx';

// Pokrewne strony jako zakładki nad treścią (np. Obserwowane | Alerty) —
// w menu zajmują jedną pozycję zamiast kilku.
export default function SectionNav() {
  const t = useT();
  const path = useLocation().pathname.replace(/\/$/, '') || '/';
  const isMobile = useIsMobile();
  // Wąski telefon: otwarta zakładka ma być widoczna, nie za krawędzią.
  const nav = useRef(null);
  useEffect(() => { nav.current?.querySelector('[aria-current=page]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [path]);
  const section = isMobile && PORTFOLIO_PAGES.includes(path)
    ? { label: t('nav_portfolio'), pages: getNavItems(t).filter(i => PORTFOLIO_PAGES.includes(i.to)) }
    : getMenu(t).find(m => m.pages.length > 1 && m.pages.some(p => p.to === path || path.startsWith(`${p.to}/`)));
  if (!section) return null;
  return (
    <nav ref={nav} aria-label={section.label} className="no-scrollbar -mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 md:mx-0 md:px-0">
      {section.pages.map(p => (
        <NavLink
          key={p.to}
          to={p.to}
          className={({ isActive }) => cx(
            'inline-flex h-8 touch:h-10 shrink-0 items-center rounded-full border px-2.5 min-[430px]:px-3.5 text-ui font-medium transition',
            isActive ? 'border-transparent bg-panel-hover text-fg' : 'border-line text-dim hover:border-line-strong hover:text-fg',
          )}
        >
          {p.short ?? p.label}
        </NavLink>
      ))}
    </nav>
  );
}
