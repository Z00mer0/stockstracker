import { useEffect } from 'react';

const isTyping = () => document.activeElement?.matches?.('input, textarea, select, [contenteditable="true"]');

// iPhone (PWA): po zamknięciu klawiatury, powrocie z tła albo obrocie Safari
// potrafi zostawić przesunięty widoczny obszar (window.scrollY / visualViewport
// .offsetTop > 0). Przypięte elementy jadą razem z nim — cała aplikacja
// wisiała wyżej, a pod dolnym paskiem zostawał pusty pas. Dokument się nie
// przewija (przewija się <main>), więc każde takie przesunięcie cofamy —
// poza chwilą pisania, gdy iOS celowo przesuwa widok nad klawiaturę.
export function resetViewport() {
  if (isTyping()) return;
  const vv = window.visualViewport;
  if (window.scrollY !== 0 || window.scrollX !== 0 || (vv && Math.round(vv.offsetTop) !== 0)) window.scrollTo(0, 0);
}

export default function useViewportReset() {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('app-shell');
    const later = () => setTimeout(resetViewport, 60);
    const onVisible = () => { if (document.visibilityState === 'visible') later(); };
    const vv = window.visualViewport;
    window.addEventListener('focusout', later);
    window.addEventListener('pageshow', later);
    window.addEventListener('orientationchange', later);
    window.addEventListener('scroll', resetViewport, { passive: true });
    document.addEventListener('visibilitychange', onVisible);
    vv?.addEventListener('resize', later);
    vv?.addEventListener('scroll', later);
    return () => {
      root.classList.remove('app-shell');
      window.removeEventListener('focusout', later);
      window.removeEventListener('pageshow', later);
      window.removeEventListener('orientationchange', later);
      window.removeEventListener('scroll', resetViewport);
      document.removeEventListener('visibilitychange', onVisible);
      vv?.removeEventListener('resize', later);
      vv?.removeEventListener('scroll', later);
    };
  }, []);
}
