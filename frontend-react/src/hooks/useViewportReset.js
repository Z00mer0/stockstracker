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

// iPhone (PWA, pasek stanu „black-translucent”): po powrocie z tła iOS potrafi
// zgłosić okno niższe o wysokość paska stanu (innerHeight < wysokość ekranu),
// choć aplikacja dalej zajmuje cały ekran. Wszystko przypięte do dołu
// (bottom: 0) staje wtedy za wysoko — dolny pasek wisiał nad pustym pasem.
// Brakującą wysokość zapisujemy w --vp-gap; powłoka i dolny pasek sięgają
// o tyle niżej, do prawdziwej krawędzi ekranu.
export function viewportGap() {
  const w = window;
  const standalone = w.navigator?.standalone === true || w.matchMedia?.('(display-mode: standalone)').matches;
  if (isTyping()) return null;                 // klawiatura — bez zmian
  if (!standalone || !w.screen) return 0;
  const landscape = w.innerWidth > w.innerHeight;
  const sw = landscape ? Math.max(w.screen.width, w.screen.height) : Math.min(w.screen.width, w.screen.height);
  const sh = landscape ? Math.min(w.screen.width, w.screen.height) : Math.max(w.screen.width, w.screen.height);
  // Tylko aplikacja na cały ekran (nie iPad w podzielonym widoku) i tylko
  // brak rzędu paska stanu — większa różnica to nie ten błąd.
  if (Math.abs(w.innerWidth - sw) > 2) return 0;
  const gap = Math.round(sh - w.innerHeight);
  return gap > 2 && gap <= 80 ? gap : 0;
}

export function syncViewportGap() {
  const gap = viewportGap();
  if (gap == null) return;
  const root = document.documentElement;
  if (gap) root.style.setProperty('--vp-gap', `${gap}px`);
  else root.style.removeProperty('--vp-gap');
}

export default function useViewportReset() {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('app-shell');
    const fix = () => { resetViewport(); syncViewportGap(); };
    const later = () => setTimeout(fix, 60);
    syncViewportGap();
    const onVisible = () => { if (document.visibilityState === 'visible') later(); };
    const vv = window.visualViewport;
    window.addEventListener('focusout', later);
    window.addEventListener('pageshow', later);
    window.addEventListener('orientationchange', later);
    window.addEventListener('resize', later);
    window.addEventListener('focusin', later);
    window.addEventListener('scroll', resetViewport, { passive: true });
    document.addEventListener('visibilitychange', onVisible);
    vv?.addEventListener('resize', later);
    vv?.addEventListener('scroll', later);
    return () => {
      root.classList.remove('app-shell');
      window.removeEventListener('focusout', later);
      window.removeEventListener('pageshow', later);
      window.removeEventListener('orientationchange', later);
      window.removeEventListener('resize', later);
      window.removeEventListener('focusin', later);
      root.style.removeProperty('--vp-gap');
      window.removeEventListener('scroll', resetViewport);
      document.removeEventListener('visibilitychange', onVisible);
      vv?.removeEventListener('resize', later);
      vv?.removeEventListener('scroll', later);
    };
  }, []);
}
