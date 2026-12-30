import { useLanguage, useT } from '../context/LanguageContext';
import { formatNumber, formatPercent } from '../utils/format.js';
import { extendedChange } from '../utils/extendedHours.js';
import { cx } from './ui/cx.js';

const tone = pct => (Math.abs(pct) < 0.005 ? undefined : pct > 0 ? 'text-up' : 'text-down');

// „przed sesją −2,71%” przy spółce; `price` — także kurs.
export function ExtendedPct({ ext, price = false, className }) {
  const t = useT();
  const { locale } = useLanguage();
  if (!ext) return null;
  return (
    <span className={cx('whitespace-nowrap text-tiny font-normal text-faint', className)} title={t('ext_hint')}>
      {t(ext.session === 'pre' ? 'ext_pre' : 'ext_post')}{price && ` ${formatNumber(ext.price, 2, locale)}`}{' '}
      <span className={tone(ext.pct)}>{formatPercent(ext.pct, { locale, decimals: 2 })}</span>
    </span>
  );
}

// Druga linia pod wartością portfela: ile byłby wart po kursach spoza sesji.
export function ExtendedTotal({ positions, totalPLN, fx, label, blur, className }) {
  const t = useT();
  const { locale } = useLanguage();
  const c = extendedChange(positions, totalPLN);
  if (!c) return null;
  const money = v => `${formatNumber(v / fx, 0, locale)} ${label}`;
  const hide = blur ? 'privacy-blur' : undefined;
  return (
    <span className={cx('block text-ui text-dim', className)} title={t('ext_hint')}>
      {t(c.session === 'pre' ? 'ext_total_pre' : 'ext_total_post')}{' '}
      <span className={hide}>{money(c.total)}</span>{' '}
      <span className={cx('whitespace-nowrap', tone(c.pct))}>(<span className={hide}>{c.pln > 0 ? '+' : ''}{money(c.pln)}</span>, {formatPercent(c.pct, { locale, decimals: 2 })})</span>
    </span>
  );
}
