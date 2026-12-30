import { useState } from 'react';
import { useT, useLanguage } from '../../context/LanguageContext';
import { useEtfHoldings } from '../../hooks/useSymbolProfiles.js';
import { sectorLookThrough } from '../../utils/lookThrough.js';
import { sectorLabel } from '../../utils/sectors.js';
import { Modal } from '../ui';
import SectorPositions from './SectorPositions.jsx';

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
  Communication: '#a855f7', 'Communication Services': '#a855f7',
  Utilities: '#a3e635',
  'Real Estate': '#f87171',
  Industrials: '#c8956c',
  'ETF:world': '#4f8cff', 'ETF:usa': '#38bdf8', 'ETF:em': '#f59e0b', 'ETF:europe': '#818cf8', 'ETF:poland': '#f43f5e',
  'ETF:asia': '#2dd4bf', 'ETF:bonds': '#9ca3af', 'ETF:commodities': '#eab308', 'ETF:crypto': '#f97316', 'ETF:other': '#a1a1aa',
  Inne: '#8a929d',
};

function getColor(sector) {
  return SECTOR_COLORS[sector] || '#8a929d';
}

export default function StackedAllocation({ positions = [], totalValue, currency = 'PLN', fxRate = 1, compact = false, onOpenStock }) {
  const t = useT();
  const { locale } = useLanguage();
  const etfs = useEtfHoldings(positions);
  const [openKey, setOpenKey] = useState(null);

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
  const parts = sectorLookThrough(positions, etfs ?? {});
  parts.forEach(p => {
    const sec = p.sector || 'Inne';
    bySector[sec] = (bySector[sec] || 0) + (p.valuePLN ?? 0);
  });

  const total = totalValue || Object.values(bySector).reduce((a, b) => a + b, 0) || 1;
  const slices = Object.entries(bySector)
    .map(([key, value]) => ({
      key,
      label: sectorLabel(key, t),
      value,
      color: getColor(key),
      ratio: value / total,
    }))
    .sort((a, b) => b.value - a.value);

  if (!slices.length) return null;
  const open = slices.find(s => s.key === openKey);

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
              onClick={() => setOpenKey(s.key)}
            >
              {s.ratio > 0.09 ? pctStr : ''}
            </div>
          );
        })}
      </div>
      {compact ? (
        // Flex zamiast siatki: długie słowo („Communication”) poszerza swoją pozycję, zamiast nachodzić na procent.
        <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[14px] leading-tight">
          {slices.map(s => (
            <li key={s.key} className="basis-[calc(50%-0.375rem)]">
              <button type="button" onClick={() => setOpenKey(s.key)} className="flex min-h-[32px] w-full items-center gap-2 text-left text-dim">
                <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: s.color }} />
                <span className="flex-1">{s.label}</span>
                <span className="lg-pct font-semibold tabular-nums text-fg">{pctFmt.format(s.ratio)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : <div className="stack-legend">
        {slices.map((s, i) => (
          <button type="button" className="lg" key={i} onClick={() => setOpenKey(s.key)}>
            <span className="sw" style={{ background: s.color }} />
            <span className="lg-name">{s.label}</span>
            <span className="lg-val">{fmtK(s.value)}</span>
            <span className="lg-pct">{pctFmt.format(s.ratio)}</span>
          </button>
        ))}
      </div>}
      {open && (
        <Modal title={open.label} description={t('sector_share').replace('{pct}', pctFmt.format(open.ratio))} onClose={() => setOpenKey(null)}>
          <SectorPositions
            parts={parts.filter(p => (p.sector || 'Inne') === open.key)}
            total={total} fxRate={fxRate} currencySymbol={currencySymbol}
            onOpen={onOpenStock && (symbol => { setOpenKey(null); onOpenStock(positions.find(p => p.symbol === symbol)); })}
          />
        </Modal>
      )}
    </div>
  );
}
