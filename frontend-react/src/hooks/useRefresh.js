import { useEffect, useRef } from 'react';

// Pociągnięcie ekranu w dół (components/layout/PullToRefresh.jsx) odświeża wszystko, co się tu zapisało.
const pulled = new Set();
export const refreshAll = () => Promise.allSettled([...pulled].map(run => run()));

export function usePull(refresh) {
  const latest = useRef(refresh);
  useEffect(() => { latest.current = refresh; });
  useEffect(() => {
    const run = () => latest.current();
    pulled.add(run);
    return () => { pulled.delete(run); };
  }, []);
}

// Odświeżanie w tle: co `ms`, gdy strona jest widoczna, i od razu po powrocie do niej
// (telefon w kieszeni wstrzymuje zegary, więc sam zegar zostawiałby stare dane).
export function useRefresh(refresh, ms) {
  usePull(refresh);
  useVisibleInterval(refresh, ms);
}

export function useVisibleInterval(refresh, ms) {
  const latest = useRef(refresh);
  useEffect(() => { latest.current = refresh; });
  useEffect(() => {
    const run = () => { if (!document.hidden) latest.current(); };
    const id = setInterval(run, ms);
    document.addEventListener('visibilitychange', run);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', run); };
  }, [ms]);
}
