import { useT, useLanguage } from '../../context/LanguageContext';
import { useEtfHoldings } from '../../hooks/useSymbolProfiles.js';
import { sectorLookThrough } from '../../utils/lookThrough.js';
import { sectorLabel } from '../../utils/sectors.js';

const SECTOR_COLORS = {
  Technology: '#7c9eff', Tech: '#7c9eff',
  Gaming: '#a78bfa',
  Energy: '#ffb020',
  'Consumer Cyclical': '#34d399', Retail: '#34d399',
  'Consumer Defensive': '#c4b5fd',
  Auto: '#ff4d6d', Automotive: '#ff4d6d',
  Finance: '#22d3ee', Financials: '#22d3ee', 'Financial Services': '#22d3ee',
  Healthcare: '#f472b6', Health: '#f472b6',
  'Basic Materials': '#fb923c', Construction: '#fb923c',
  Food: '#facc15', 'Consumer Staples': '#facc15',
  Communication: '#60a5fa', 'Communication Services': '#60a5fa',
  Utilities: '#a3e635',
  'Real Estate': '#f87171',
  Industrials: '#94a3b8',
  'ETF:world': '#4f8cff', 'ETF:usa': '#38bdf8', 'ETF:em': '#f59e0b', 'ETF:europe': '#818cf8', 'ETF:poland': '#f43f5e',
  'ETF:asia': '#2dd4bf', 'ETF:bonds': '#9ca3af', 'ETF:commodities': '#eab308', 'ETF:crypto': '#f97316', 'ETF:other': '#a1a1aa',
  Inne: '#8a929d',
};

function getColor(sector) {
  return SECTOR_COLORS[sector] || '#8a929d';
}

export default function StackedAllocation({ positions = [], totalValue, currency = 'PLN', fxRate = 1, compact = false }) {
  const t = useT();
  const { locale } = useLanguage();
  const etfs = useEtfHoldings(positions);

  const currencySymbol = currency === 'PLN' ? ' zł' : ` ${currency}`;

  const pctFmt = new Intl.NumberFormat(locale, {
    style: 'percent',
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

  function fmtK(n) {
    if (n == null) return '—';
    return ((n / fxRate) / 1000).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + 'k' + currencySymbol;
  }

  // ETF-y rozłożone na sektory, tak samo jak w Analizie → Alokacja.
  const bySector = {};
  sectorLookThrough(positions, etfs ?? {}).forEach(p => {
    const sec = p.sector || 'Inne';
    bySector[sec] = (bySector[sec] || 0) + (p.valuePLN ?? 0);
  });

  const total = totalValue || Object.values(bySector).reduce((a, b) => a + b, 0) || 1;
  const slices = Object.entries(bySector)
    .map(([key, value]) => ({
      label: sectorLabel(key, t),
      value,
      color: getColor(key),
      ratio: value / total,
    }))
    .sort((a, b) => b.value - a.value);

  if (!slices.length) return null;

  return (
    <div className="stack-alloc">
      <div className="stack-bar">
        {slices.map((s, i) => {
          const pctStr = pctFmt.format(s.ratio);
          return (
            <div
              key={i}
              className="stack-seg"
              style={{ flex: s.value, background: s.color }}
              title={`${s.label}: ${pctStr}`}
            >
              {s.ratio > 0.09 ? pctStr : ''}
            </div>
          );
        })}
      </div>
      {compact ? (
        <ul className="grid grid-cols-2 gap-x-5 gap-y-2.5 text-[14px] leading-tight">
          {slices.map(s => (
            <li key={s.label} className="flex min-w-0 items-center gap-2 text-dim">
              <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: s.color }} />
              <span className="min-w-0 flex-1">{s.label}</span>
              <span className="lg-pct font-semibold tabular-nums text-fg">{pctFmt.format(s.ratio)}</span>
            </li>
          ))}
        </ul>
      ) : <div className="stack-legend">
        {slices.map((s, i) => (
          <div className="lg" key={i}>
            <span className="sw" style={{ background: s.color }} />
            <span className="lg-name">{s.label}</span>
            <span className="lg-val">{fmtK(s.value)}</span>
            <span className="lg-pct">{pctFmt.format(s.ratio)}</span>
          </div>
        ))}
      </div>}
    </div>
  );
}
