import { useState } from 'react';
import { ArrowDown, ArrowUp, RotateCcw } from 'lucide-react';
import { useT } from '../context/LanguageContext';
import { loadSections, mergeSections, moveSection, saveSections } from '../utils/sections.js';
import { Button, IconButton, Modal } from './ui';

/** Układ kart strony zapisany na tym urządzeniu: { list, visible, save, reset }. */
export function useSections(key, ids, off) {
  // Klucz obok listy: ta sama strona ma inny układ na telefonie niż na komputerze.
  const [state, setState] = useState(() => ({ key, list: loadSections(key, ids, off) }));
  const list = state.key === key ? state.list : loadSections(key, ids, off);
  const save = next => { saveSections(key, next); setState({ key, list: next }); };
  return { list, visible: list.filter(s => s.on).map(s => s.id), save, reset: () => save(mergeSections(null, ids, off)) };
}

// Wybór kart: ptaszek pokazuje, strzałki zmieniają kolejność (movable). Zmiany
// widać od razu pod oknem, więc nie ma osobnego „Zapisz”.
export default function CustomizeModal({ title, sections, labels, movable = true, hint, onReset = sections.reset, onClose }) {
  const t = useT();
  const { list, save } = sections;
  const toggle = id => save(list.map(s => (s.id === id ? { ...s, on: !s.on } : s)));
  return (
    <Modal
      title={title}
      description={hint}
      onClose={onClose}
      footer={(
        <>
          <Button variant="ghost" icon={RotateCcw} onClick={onReset}>{t('cust_reset')}</Button>
          <Button variant="primary" onClick={onClose}>{t('pf_layout_done')}</Button>
        </>
      )}
    >
      <ul className="divide-y divide-line">
        {list.map((s, i) => (
          <li key={s.id} className="flex items-center gap-2">
            <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 py-2 text-ui text-fg">
              <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={s.on} onChange={() => toggle(s.id)} />
              <span className={s.on ? undefined : 'text-faint'}>{labels[s.id]}</span>
            </label>
            {movable && (
              <>
                <IconButton icon={ArrowUp} size="sm" label={`${t('cust_up')}: ${labels[s.id]}`} disabled={i === 0} className="disabled:opacity-30" onClick={() => save(moveSection(list, s.id, -1))} />
                <IconButton icon={ArrowDown} size="sm" label={`${t('cust_down')}: ${labels[s.id]}`} disabled={i === list.length - 1} className="disabled:opacity-30" onClick={() => save(moveSection(list, s.id, 1))} />
              </>
            )}
          </li>
        ))}
      </ul>
    </Modal>
  );
}
