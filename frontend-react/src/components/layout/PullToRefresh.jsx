import { useEffect, useRef, useState } from 'react';
import { ArrowDown } from 'lucide-react';
import { useT } from '../../context/LanguageContext';
import { refreshAll } from '../../hooks/useRefresh.js';
import { Spinner } from '../ui';

const TRIGGER = 64;        // tyle trzeba pociągnąć
const HOLD = 52;           // tu treść czeka na odpowiedź
const MIN_MS = 600;        // krótszy obrót wyglądałby jak mrugnięcie
const MAX_MS = 15_000;

const wait = ms => new Promise(r => { setTimeout(r, ms); });

// Pociągnięcie strony w dół odświeża kursy i dane. scroller — ref elementu, który się przewija;
// strzałka siedzi nad nim, a jego treść zjeżdża razem z palcem.
export default function PullToRefresh({ scroller }) {
  const t = useT();
  const [state, setState] = useState(null);       // null | 'pull' | 'ready' | 'busy'
  const badge = useRef(null);
  const busy = useRef(false);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return undefined;
    let start = null, dist = 0, alive = true;

    const move = (y, animate) => {
      for (const node of [el, badge.current]) if (node) node.style.transition = animate ? 'transform .25s ease' : 'none';
      el.style.transform = y ? `translateY(${y}px)` : '';
      if (badge.current) badge.current.style.transform = `translateY(${y}px)`;
    };
    const onStart = e => {
      // Okno, pole tekstowe i przestawianie kart mają własne gesty.
      const own = e.target.closest?.('[role="dialog"], input, textarea, select, .rgl-edit');
      start = !busy.current && e.touches.length === 1 && el.scrollTop <= 0 && !own ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
      dist = 0;
    };
    const onMove = e => {
      if (!start) return;
      const dx = e.touches[0].clientX - start.x, dy = e.touches[0].clientY - start.y;
      // Ruch w górę albo w bok (np. tabela) to nie to; po rozstrzygnięciu zostaje do końca gestu.
      if (!dist && (dy <= 0 || Math.abs(dx) > dy || e.touches.length > 1)) { start = null; return; }
      if (e.cancelable) e.preventDefault();       // iPhone: zamiast sprężynowania strony
      dist = Math.max(1, Math.min(110, dy * 0.5));
      move(dist, false);
      setState(dist >= TRIGGER ? 'ready' : 'pull');
    };
    const onEnd = async () => {
      if (!start) return;
      start = null;
      if (dist < TRIGGER) { move(0, true); setState(null); return; }
      busy.current = true;
      move(HOLD, true); setState('busy');
      await Promise.all([Promise.race([refreshAll(), wait(MAX_MS)]), wait(MIN_MS)]);
      busy.current = false;
      if (alive) { move(0, true); setState(null); }
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      alive = false;
      el.style.transform = '';
      el.removeEventListener('touchstart', onStart); el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd); el.removeEventListener('touchcancel', onEnd);
    };
  }, [scroller]);

  return (
    <div className="pointer-events-none relative z-[1] h-0" role="status">
      <div ref={badge} className="absolute inset-x-0 -top-11 flex h-9 items-center justify-center gap-2 text-ui text-dim">
        {state === 'busy' && <><Spinner size="sm" /> {t('pull_busy')}</>}
        {(state === 'pull' || state === 'ready') && (
          <><ArrowDown size={16} aria-hidden className={`transition-transform ${state === 'ready' ? 'rotate-180' : ''}`} /> {t(state === 'ready' ? 'pull_ready' : 'pull_hint')}</>
        )}
      </div>
    </div>
  );
}
