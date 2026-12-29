import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import TickerLogo from '../../components/shared/TickerLogo';
import EtfBadge from '../../components/shared/EtfBadge.jsx';
import Fold from '../../components/ui/Fold.jsx';
import { cx } from '../../components/ui/cx.js';
import { useLanguage, useT } from '../../context/LanguageContext';
import { formatDate, formatNumber } from '../../utils/format.js';
import { currencyLabel } from '../../utils/portfolioView.js';
import { groupDividends, txAmount } from '../../utils/transactions.js';

// Dywidendy zebrane według spółek: suma i liczba wypłat, a po dotknięciu — pojedyncze wypłaty.
// rowMenu(tx) — menu wypłaty (etykiety, usunięcie), to samo co na zwykłej liście.
export default function DividendGroups({ dividends, fxRates, displayCurrency, blur, rowMenu }) {
  const t = useT();
  const { locale } = useLanguage();
  const [open, setOpen] = useState(null);
  const groups = useMemo(() => groupDividends(dividends, fxRates, displayCurrency), [dividends, fxRates, displayCurrency]);
  const currencies = new Set(dividends.map(tx => tx.currency));
  const money = (v, cur) => `${cur ? '' : '≈ '}${formatNumber(v, 2, locale)} ${currencyLabel(cur ?? displayCurrency)}`;
  // Jedna waluta wypłat: suma dokładna; różne: przeliczona po dzisiejszym kursie.
  const only = currencies.size === 1 ? [...currencies][0] : null;
  const total = groups.reduce((s, g) => s + (only ? g.gross : g.value), 0);

  return (
    <div>
      <div className="flex items-center justify-between gap-3 border-b border-line bg-bg-2 px-4 py-2.5 text-small">
        <span className="text-dim">{t('tx_div_total').replace('{n}', groups.length)}</span>
        <span className={cx('text-[15px] font-semibold tabular-nums text-fg', blur)}>{money(total, only)}</span>
      </div>
      <Fold id="tx_dividends" total={groups.length}>{folded => (
      <ul className="divide-y divide-line">
        {(folded ? groups.slice(0, 10) : groups).map(g => {
          const expanded = open === g.symbol;
          return (
            <li key={g.symbol}>
              <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : g.symbol)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-panel-hover">
                <TickerLogo symbol={g.symbol} size={36} />
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-[15px] font-semibold text-fg">{g.symbol}</span>
                    <EtfBadge symbol={g.symbol} name={g.name} />
                    {g.name && <span className="hidden truncate text-tiny text-faint sm:inline">{g.name}</span>}
                  </span>
                  <span className="block text-small text-dim">{t('tx_div_count').replace('{n}', g.rows.length)}<span className="hidden sm:inline"> · {t('tx_div_last').replace('{date}', formatDate(g.rows[0].date, locale))}</span></span>
                </span>
                <span className={cx('shrink-0 text-right tabular-nums', blur)}>
                  <span className="block text-[15px] font-semibold text-fg">{money(g.gross, g.currency)}</span>
                  {g.gross - g.net > 0.005 && <span className="block text-small text-dim">{t('tx_div_net').replace('{v}', money(g.net, g.currency))}</span>}
                </span>
                <ChevronDown size={16} aria-hidden className={cx('shrink-0 text-faint transition-transform', expanded && 'rotate-180')} />
              </button>
              {expanded && (
                <ul className="border-t border-line bg-bg-2 pb-1">
                  {g.rows.map((tx, i) => (
                    <li key={tx.id ?? i} className="flex items-center gap-3 py-1.5 pl-16 pr-4 text-small">
                      <span className="shrink-0 tabular-nums text-dim">{formatDate(tx.date, locale)}</span>
                      <span className="min-w-0 flex-1 truncate text-tiny text-faint">{[tx._portfolioName, tx.note].filter(Boolean).join(' · ')}</span>
                      <span className={cx('shrink-0 font-semibold tabular-nums text-fg', blur)}>{money(txAmount(tx), tx.currency)}</span>
                      {rowMenu(tx)}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      )}</Fold>
    </div>
  );
}
