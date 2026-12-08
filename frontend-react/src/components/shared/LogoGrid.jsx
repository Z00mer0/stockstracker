import { formatPercent } from '../../utils/format.js';
import { useLanguage, useT } from '../../context/LanguageContext';
import { cx } from '../ui/cx.js';
import TickerLogo from './TickerLogo';

// Spółki z portfela jako kafelki z logo (jak ikony aplikacji), kolejność wg
// wartości pozycji. Kropka w rogu: zielona — dziś w górę, czerwona — w dół,
// szara — bez notowania z dziś. Pod kafelkiem symbol i zmiana dnia.
export default function LogoGrid({ positions, onOpen }) {
  const t = useT();
  const { locale } = useLanguage();
  const bySymbol = new Map();
  for (const p of positions) {
    if (!p.symbol || !(p.qty > 0)) continue;
    const prev = bySymbol.get(p.symbol);
    if (!prev || (p.valuePLN ?? 0) > (prev.valuePLN ?? 0)) bySymbol.set(p.symbol, p);
  }
  const items = [...bySymbol.values()].sort((a, b) => (b.valuePLN ?? 0) - (a.valuePLN ?? 0));

  return (
    <ul className="grid grid-cols-4 gap-x-3 gap-y-4 sm:grid-cols-6 lg:grid-cols-8">
      {items.map(p => {
        const chg = p.dailyChg;
        const tone = chg == null ? 'bg-faint' : chg >= 0 ? 'bg-up' : 'bg-down';
        const label = `${p.symbol}: ${chg == null ? t('heatmap_no_change') : `${t('heatmap_today')} ${formatPercent(chg, { locale, decimals: 2 })}`}`;
        return (
          <li key={p.symbol} className="min-w-0">
            <button type="button" onClick={() => onOpen(p)} aria-label={label} title={label} className="group flex w-full flex-col items-center gap-1.5 text-center">
              <span className="logo-tile relative block aspect-square w-full max-w-[72px]">
                <span className="block h-full w-full overflow-hidden rounded-[22%] border border-line bg-panel-2 shadow-sm transition-transform duration-150 group-hover:scale-105">
                  <TickerLogo symbol={p.symbol} size={64} />
                </span>
                <span aria-hidden className={cx('absolute -bottom-1 -right-1 h-[30%] w-[30%] rounded-full ring-[3px] ring-panel', tone)} />
              </span>
              <span className="w-full truncate text-[11px] font-semibold text-fg">{p.symbol.replace(/\.WA$/, '')}</span>
              <span className={cx('-mt-1 text-[11px] tabular-nums', chg == null ? 'text-faint' : chg >= 0 ? 'text-up' : 'text-down')}>
                {chg == null ? '—' : formatPercent(chg, { locale, decimals: 1 })}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
