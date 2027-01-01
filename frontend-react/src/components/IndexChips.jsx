import { cx } from './ui/cx.js';

// Legenda wykresu z indeksami i ich wynik w jednym; stuknięcie ukrywa linię.
// items: [{ key, label, color, dash, value (tekst) }]
export default function IndexChips({ items, hidden, onToggle, blur }) {
  return (
    <div className="mb-2 flex flex-wrap gap-1.5">
      {items.map(i => {
        const on = !hidden.includes(i.key);
        return (
          <button key={i.key} type="button" aria-pressed={on} onClick={() => onToggle(i.key)}
            className={cx('inline-flex items-center gap-1.5 rounded-card-sm border border-line px-2 py-1 text-small transition touch:min-h-10', on ? 'text-fg' : 'text-faint opacity-60')}>
            <svg width="18" height="4" aria-hidden><line x1="0" y1="2" x2="18" y2="2" stroke={on ? i.color : 'var(--text-faint)'} strokeWidth="2" strokeDasharray={i.dash} /></svg>
            {i.label} <b className={cx('tabular-nums', blur && 'privacy-blur')}>{i.value}</b>
          </button>
        );
      })}
    </div>
  );
}
