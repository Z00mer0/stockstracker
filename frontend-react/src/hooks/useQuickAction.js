import { useSearchParams } from 'react-router-dom';

// Okna wspólne dla całej aplikacji (import, dodanie spółki) otwiera Layout po ?action=…,
// tak samo jak ze skrótów ikony na telefonie.
export default function useQuickAction() {
  const [, setParams] = useSearchParams();
  return action => setParams(p => { const next = new URLSearchParams(p); next.set('action', action); return next; }, { replace: true });
}
