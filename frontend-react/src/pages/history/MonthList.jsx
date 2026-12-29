import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useLanguage, useT } from '../../context/LanguageContext';
import Fold from '../../components/ui/Fold.jsx';
import { cx } from '../../components/ui/cx.js';
import { formatDate } from '../../utils/format.js';

// Miesiące z rozwijanymi dniami. `money` i `signed` — formatery strony Historia
// (waluta wyświetlania), `blur` — tryb prywatności.
export default function MonthList({ months, money, signed, blur }) {
  const t = useT();
  const { locale } = useLanguage();
  const [open, setOpen] = useState(null);
  const tone = v => (v == null ? 'text-faint' : v >= 0 ? 'text-up' : 'text-down');
  const pct = v => `${v >= 0.05 ? '+' : ''}${(Math.abs(v) < 0.05 ? 0 : v).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
  return (
    <Fold id="history_months" total={months.length} limit={12}>{folded => (
    <ul className="divide-y divide-line">
      {(folded ? months.slice(0, 12) : months).map(m => {
        const expanded = open === m.month;
        const name = new Date(`${m.month}-15T12:00:00`).toLocaleDateString(locale, { month: 'long', year: 'numeric' });
        return (
          <li key={m.month}>
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setOpen(expanded ? null : m.month)}
              className="flex min-h-[60px] w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-panel-hover"
            >
              <ChevronRight size={16} aria-hidden className={cx('shrink-0 text-faint transition', expanded && 'rotate-90')} />
              <span className="min-w-0 flex-1">
                <span className="block text-body font-semibold text-fg first-letter:uppercase">{name}</span>
                <span className={cx('block text-small text-dim', blur)}>
                  {m.flows ? `${t(m.flows > 0 ? 'hist_deposits' : 'hist_withdrawals')} ${m.estimated ? '≈ ' : ''}${money(Math.abs(m.flows))}` : t('hist_no_flows')}
                </span>
              </span>
              <span className="shrink-0 text-right tabular-nums">
                <span className={cx('block text-body font-semibold text-fg', blur)}>{money(m.value)}</span>
                <span className={cx('block text-small font-semibold', tone(m.result))}>
                  <span className={blur}>{m.result == null ? '—' : signed(m.result)}</span>
                  {m.pct != null && <span className="ml-1.5 font-normal">{pct(m.pct)}</span>}
                </span>
              </span>
            </button>
            {expanded && (
              <ul className="border-t border-line bg-panel-2 px-4 py-1">
                {m.days.map(d => (
                  <li key={d.key ?? d.date} className="flex items-center justify-between gap-3 py-1.5 text-small tabular-nums">
                    <span className="text-dim">{formatDate(d.date, locale)}</span>
                    <span className="flex gap-4">
                      <span className={cx(tone(d.delta), blur)}>{d.delta == null ? '—' : signed(d.delta)}</span>
                      <span className={cx('min-w-[5.5rem] text-right font-medium text-fg', blur)}>{money(d.totDisp)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
    )}</Fold>
  );
}
