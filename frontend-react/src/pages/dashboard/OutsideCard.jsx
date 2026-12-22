import { ChevronRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useLanguage, useT } from '../../context/LanguageContext';
import { Card } from '../../components/ui';
import { cx } from '../../components/ui/cx.js';
import { formatNumber } from '../../utils/format.js';

const ROWS = 5;

// Obligacje, PPK, lokaty i reszta majątku spoza giełdy (utils/outsideAssets.js).
export default function OutsideCard({ rows, dispFx, currLabel, blur }) {
  const t = useT();
  const { locale } = useLanguage();
  const navigate = useNavigate();
  if (!rows.length) return null;
  const hide = blur && 'privacy-blur';
  const money = v => `${formatNumber(v / dispFx, 0, locale)} ${currLabel}`;
  return (
    <Card
      className="mb-4"
      title={t('dash_outside')}
      actions={(
        <button type="button" onClick={() => navigate('/portfolio')} className="-my-2 flex min-h-11 items-center gap-0.5 text-[14px] font-semibold text-accent-text">
          {t('dash_all')} <ChevronRight size={16} aria-hidden />
        </button>
      )}
    >
      <ul className="divide-y divide-line px-4 py-1">
        {rows.slice(0, ROWS).map(r => (
          <li key={r.id} className="flex min-h-[56px] items-center justify-between gap-3">
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-semibold text-fg">{r.name}</span>
              <span className="block truncate text-ui text-dim">{t(r.kind)}</span>
            </span>
            <span className={cx('shrink-0 text-right tabular-nums', hide)}>
              <span className="block text-[15px] font-semibold text-fg">{money(r.valuePLN)}</span>
              {r.gainPLN != null && <span className={cx('block text-[14px] font-semibold', r.gainPLN >= 0 ? 'text-up' : 'text-down')}>{r.gainPLN > 0 ? '+' : ''}{money(r.gainPLN)}</span>}
            </span>
          </li>
        ))}
      </ul>
      {rows.length > ROWS && <p className="border-t border-line px-4 py-2.5 text-small text-faint">{t('dash_outside_more').replace('{n}', rows.length - ROWS)}</p>}
    </Card>
  );
}
