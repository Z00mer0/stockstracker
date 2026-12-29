import { useT, useLanguage } from '../../context/LanguageContext';
import TickerLogo from './TickerLogo';

// Zawartość okna sektora: spółki od największej, a przy ETF-ach ta część funduszu,
// która przypada na sektor. Ta sama spółka z kilku portfeli to jeden wiersz.
//   parts: kawałki z sectorLookThrough należące do sektora
export default function SectorPositions({ parts, total, fxRate, currencySymbol, onOpen }) {
  const t = useT();
  const { locale } = useLanguage();
  const pct = new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const rows = new Map();
  for (const p of parts) {
    const row = rows.get(p.symbol) ?? { symbol: p.symbol, name: p.name, viaEtf: p.viaEtf, value: 0 };
    row.value += p.valuePLN ?? 0;
    rows.set(p.symbol, row);
  }
  const Row = onOpen ? 'button' : 'div';
  return (
    <ul className="divide-y divide-line">
      {[...rows.values()].sort((a, b) => b.value - a.value).map(r => (
        <li key={r.symbol}>
          <Row {...(onOpen ? { type: 'button', onClick: () => onOpen(r.symbol) } : {})} className="flex min-h-[56px] w-full items-center gap-3 text-left">
            <TickerLogo symbol={r.symbol} size={32} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold text-fg">{r.symbol.replace('.WA', '')}</span>
              <span className="block truncate text-small text-dim">{r.viaEtf ? t('sector_etf_part') : r.name}</span>
            </span>
            <span className="shrink-0 text-right tabular-nums">
              <span className="lg-val block font-semibold text-fg">{(r.value / fxRate).toLocaleString(locale, { maximumFractionDigits: 0 })}{currencySymbol}</span>
              <span className="lg-pct block text-small text-dim">{pct.format(r.value / total)}</span>
            </span>
          </Row>
        </li>
      ))}
    </ul>
  );
}
