import { useEffect, useRef } from 'react';

// Odświeżanie w tle: co `ms`, gdy strona jest widoczna, i od razu po powrocie do niej
// (telefon w kieszeni wstrzymuje zegary, więc sam zegar zostawiałby stare dane).
export function useRefresh(refresh, ms) {
  const latest = useRef(refresh);
  useEffect(() => { latest.current = refresh; });
  useEffect(() => {
    const run = () => { if (!document.hidden) latest.current(); };
    const id = setInterval(run, ms);
    document.addEventListener('visibilitychange', run);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', run); };
  }, [ms]);
}
