// src/components/shared/Card.jsx
import { useMemo, useRef, useState } from 'react';
import { lsSet } from '../../utils/safeStorage.js';
import { ChevronDown } from 'lucide-react';
import { useT } from '../../context/LanguageContext';
import Modal from '../ui/Modal.jsx';
import IconButton from '../ui/IconButton.jsx';
import FullscreenButton from '../ui/FullscreenButton.jsx';
import { FullscreenContext } from '../ui/fullscreen.js';

const COLLAPSE_KEY = 'myfund_collapsed_cards';

function loadCollapsed() {
  try { return JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '{}'); } catch { return {}; }
}

// iOS Safari doesn't clamp scrollTop when content shrinks inside an inner
// scroll container, so taps can land on stale offsets until the user
// scrolls. Nudge the nearest scroll ancestor after a collapse.
function clampAncestorScroll(el) {
  let node = el?.parentElement;
  while (node) {
    const style = getComputedStyle(node);
    if (/(auto|scroll)/.test(style.overflowY)) {
      const max = node.scrollHeight - node.clientHeight;
      if (node.scrollTop > max) node.scrollTop = max;
      return;
    }
    node = node.parentElement;
  }
}

// fullTitle — karta ma przycisk pełnego ekranu (w nagłówku; karta bez `title`
// wstawia <FullscreenButton /> sama), a tekst jest tytułem okna.
export default function Card({ title, actions, children, className = '', collapsible = false, collapseKey, defaultCollapsed = false, fullTitle }) {
  const t = useT();
  const storageKey = collapseKey ?? (typeof title === 'string' ? title : null);
  const [collapsed, setCollapsed] = useState(() => {
    if (!collapsible) return false;
    if (!storageKey) return defaultCollapsed;
    const saved = loadCollapsed();
    return storageKey in saved ? !!saved[storageKey] : defaultCollapsed;
  });
  const rootRef = useRef(null);
  // Wysokość treści w chwili otwarcia: karta trzyma miejsce, więc strona pod oknem nie skacze.
  const [fullFrom, setFullFrom] = useState(null);
  const inPage = useMemo(() => ({ full: false, open: fullTitle ? () => setFullFrom(rootRef.current.offsetHeight) : null }), [fullTitle]);

  function toggle() {
    setCollapsed(prev => {
      const next = !prev;
      if (storageKey) {
        const all = loadCollapsed();
        all[storageKey] = next;
        lsSet(COLLAPSE_KEY, JSON.stringify(all));
      }
      if (next) requestAnimationFrame(() => clampAncestorScroll(rootRef.current));
      return next;
    });
  }

  return (
    <FullscreenContext.Provider value={inPage}>
    <div ref={rootRef} className={`card ${className}`} style={fullFrom ? { minHeight: fullFrom } : undefined}>
      {title != null && (
        <div
          className="card-head"
          onClick={collapsible ? toggle : undefined}
          style={collapsible ? { flexWrap: actions ? undefined : 'nowrap', cursor: 'pointer', userSelect: 'none', touchAction: 'manipulation' } : undefined}
        >
          <span className={`card-title ${collapsible ? 'min-w-0 flex-1' : ''}`}>{title}</span>
          {/* Na telefonie przyciski karty schodzą pod tytuł, a strzałka zostaje obok niego. */}
          {collapsible && !collapsed && actions && <div className="flex items-center gap-2 max-md:order-last max-md:w-full" onClick={e => e.stopPropagation()}>{actions}</div>}
          <div className="flex items-center gap-2" onClick={e => collapsible && e.stopPropagation()}>
            {!collapsible && actions}
            <FullscreenButton />
            {collapsible && (
              <IconButton
                icon={ChevronDown} size="sm" onClick={toggle} aria-expanded={!collapsed}
                label={t(collapsed ? 'card_unfold' : 'card_fold')}
                className={`-my-1 [&>svg]:transition-transform ${collapsed ? '' : '[&>svg]:rotate-180'}`}
              />
            )}
          </div>
        </div>
      )}
      {!(collapsible && collapsed) && !fullFrom && children}
    </div>
    {fullFrom && (
      <Modal size="full" title={fullTitle} onClose={() => setFullFrom(null)}>
        <FullscreenContext.Provider value={{ full: true, open: null }}>
          {/* Wysokość okna dla wykresów: dziecko z flex-1 wypełnia je do dołu.
              data-card-title: tytuł w treści karty, w oknie byłby drugi raz. */}
          <div className="-mx-5 flex min-h-full flex-col [&_[data-card-title]]:hidden">
            {actions && <div className="flex flex-wrap justify-end gap-2 px-4 pb-3">{actions}</div>}
            {children}
          </div>
        </FullscreenContext.Provider>
      </Modal>
    )}
    </FullscreenContext.Provider>
  );
}
