import { useContext, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { lsSet } from '../../utils/safeStorage.js';
import { useT } from '../../context/LanguageContext';
import Button from './Button.jsx';
import { FullscreenContext } from './fullscreen.js';

// Zwijanie długiej listy: na początku `limit` pozycji i „Pokaż wszystkie (n)”,
// po rozwinięciu „Zwiń”. Wybór jest zapamiętany pod `id` i wraca po zalogowaniu (services/account.js).
// children(folded) — treść; folded mówi, czy pokazać skrót. W oknie na pełnym
// ekranie lista jest zawsze cała.
const KEY = 'myfund_folds';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };

export default function Fold({ id, total, limit = 10, children }) {
  const t = useT();
  const { full } = useContext(FullscreenContext);
  const [open, setOpen] = useState(() => load()[id] === true);
  const ref = useRef(null);
  // Dla jednej czy dwóch ukrytych pozycji przycisk nie ma sensu.
  const foldable = !full && total > limit + 2;

  function toggle() {
    const next = !open;
    setOpen(next);
    lsSet(KEY, JSON.stringify({ ...load(), [id]: next }));
    // Po zwinięciu przycisk ucieka w górę o całą listę — zostań przy nim.
    if (!next) requestAnimationFrame(() => ref.current?.scrollIntoView({ block: 'center' }));
  }

  return (
    <>
      {children(foldable && !open)}
      {foldable && (
        <div ref={ref} className="border-t border-line p-2 text-center">
          <Button size="sm" variant="ghost" icon={open ? ChevronUp : ChevronDown} aria-expanded={open} onClick={toggle}>
            {open ? t('fold_less') : t('fold_all').replace('{n}', total)}
          </Button>
        </div>
      )}
    </>
  );
}
