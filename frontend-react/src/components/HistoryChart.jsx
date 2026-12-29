import { axisDate, dateAxisLabels, roundTicks } from '../utils/axisLabels.js';
import { formatDate } from '../utils/format.js';
import { paidText, valueScale } from '../utils/valueChart.js';
import { useRef, useState, useEffect } from 'react';
import { useLanguage, useT } from '../context/LanguageContext';
import { usePrivacy } from '../context/PrivacyContext';

const SIZE = {
  full: { M: { top: 10, right: 75, bottom: 28, left: 10 }, H: 220 },
  // Start na telefonie: od lewej krawędzi, okrągłe kwoty po prawej, bez legendy.
  compact: { M: { top: 8, right: 58, bottom: 24, left: 0 }, H: 150 },
};

// Wykres wartości portfela. Bez linii benchmarku: indeks skalowany do
// pierwszej wartości portfela porównywał go z wartością, w której siedzą
// późniejsze wpłaty — różnica między liniami nie była wynikiem inwestycji.
// Porównanie z indeksem jest na wykresie stopy zwrotu (TWR) i w karcie
// „Ty vs indeks" na stronie Historia.
// fill: wykres wypełnia kartę rozciągniętą do sąsiedniej (rodzic ma `relative` i własną wysokość),
// zamiast zostawiać pod sobą puste miejsce.
const LEGEND_H = 34;
export default function HistoryChart({ data, displayCurrency = 'PLN', fxRate = 1, compact = false, fill = false }) {
  const { M, H: baseH } = compact ? SIZE.compact : SIZE.full;
  const [boxH, setBoxH] = useState(0);
  const { locale } = useLanguage();
  const t = useT();
  const { isPrivate } = usePrivacy();
  const blurCls = isPrivate ? 'privacy-blur' : undefined;
  const currLabel = displayCurrency === 'PLN' ? 'zł' : displayCurrency;

  // Per-punkt fx: snapshoty z zapisanym .fx (od PR #15) używają swojego
  // wtedy-aktualnego kursu — historyczna wartość zamrożona. Fallback do
  // `fxRate` prop dla starych wpisów bez fx w bazie. Bez tego Y-oś i
  // tooltipy chart oddychają z dzisiejszym NBP mimo tego samego portfela.
  const rateFor = (d) => {
    const dayFx = d?.fx?.[displayCurrency];
    return (dayFx && dayFx > 0) ? dayFx : (fxRate || 1);
  };

  function fmtVal(n) {
    if (n == null || isNaN(n)) return '—';
    // useGrouping:'always' — pl-PL domyślnie grupuje dopiero od 10 000
    // ("5162" vs "10 907"), przez co Y-oś wyglądała niespójnie.
    return n.toLocaleString(locale, { minimumFractionDigits: 0, maximumFractionDigits: 0, useGrouping: 'always' });
  }
  const containerRef = useRef(null);
  const svgRef       = useRef(null);
  const [svgWidth, setSvgWidth] = useState(800);
  const [tooltip, setTooltip]   = useState(null);

  useEffect(() => {
    const obs = new ResizeObserver(([e]) => { setSvgWidth(Math.floor(e.contentRect.width)); setBoxH(Math.floor(e.contentRect.height)); });
    if (containerRef.current) obs.observe(containerRef.current);
    return () => obs.disconnect();
  }, []);

  if (!data || data.length < 2) return null;

  const chartW = svgWidth - M.right - M.left;

  // Przekonwertowane od razu na displayCurrency przez per-pkt fx —
  // Y-oś i scale operują na spójnych jednostkach niezależnie od dnia.
  const totals    = data.map(d => (d.total    ?? 0) / rateFor(d));
  const investeds = data.map(d => (d.invested == null ? null : d.invested / rateFor(d)));
  const hasInvested = !compact && investeds.some(v => v != null);

  const { min: minVal, max: maxVal, showPaid } = valueScale(totals, compact ? [] : investeds);
  // Gdy linia wpłat jest poza skalą, legenda podaje jej kwotę i zajmuje dwa wiersze.
  const offScale = hasInvested && !showPaid ? paidText(investeds.findLast(v => v != null)) : null;
  const legendH = offScale ? LEGEND_H + 20 : LEGEND_H;
  const H = fill ? Math.max(baseH + LEGEND_H - legendH, boxH - M.top - M.bottom - legendH) : baseH;
  const totalH = H + M.top + M.bottom;
  const range  = maxVal - minVal || 1;

  const xScale = (i) => M.left + (i / (data.length - 1)) * chartW;
  const yScale = (v) => M.top + H - ((v - minVal) / range) * H;

  const buildPath = (values) =>
    values.map((v, i) => `${i === 0 ? 'M' : 'L'}${xScale(i).toFixed(1)},${yScale(v).toFixed(1)}`).join(' ');

  const totalPath = buildPath(totals);
  const baseY = yScale(Math.max(0, minVal)).toFixed(1);
  const areaPath = `${totalPath} L${xScale(data.length - 1).toFixed(1)},${baseY} L${M.left.toFixed(1)},${baseY} Z`;

  const isUp      = totals[totals.length - 1] >= totals[0];
  const lineColor = isUp ? 'var(--up)' : 'var(--down)';

  // Y-axis ticks
  const tickCount = 5;
  const tickStep  = (maxVal - minVal) / (tickCount - 1);
  const yTicks    = compact ? roundTicks(minVal, maxVal) : minVal < 0 ? roundTicks(minVal, maxVal, 6) : Array.from({ length: tickCount }, (_, i) => minVal + i * tickStep);
  const tickText  = v => (!compact ? `${fmtVal(v)} ${currLabel}`
    : Math.abs(v) >= 1e6 ? v.toLocaleString(locale, { notation: 'compact', maximumFractionDigits: 2 }) : fmtVal(v));

  // X-axis labels (at most 7)
  const dateLabels = compact
    ? dateAxisLabels(data, chartW, 80).map(l => (l.i === 0 ? { ...l, dx: 16 } : l))
    : dateAxisLabels(data, chartW);

  const paid = hasInvested && tooltip?.invested != null ? paidText(tooltip.invested) : null;
  const tipW = paid ? 240 : 160;
  const pl = Math.round(tooltip?.pl ?? 0) || 0;     // „-0 zł” to zero

  const handleMouseMove = (e) => {
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const mx   = e.clientX - rect.left - M.left;
    const idx  = Math.max(0, Math.min(data.length - 1, Math.round((mx / chartW) * (data.length - 1))));
    const d    = data[idx];
    const r    = rateFor(d);
    const dispTotal    = d.total    != null ? d.total    / r : null;
    const dispInvested = d.invested != null ? d.invested / r : null;
    const pl = dispTotal != null && dispInvested != null ? dispTotal - dispInvested : null;
    setTooltip({
      x:          xScale(idx),
      screenX:    e.clientX - rect.left,
      y:          e.clientY - rect.top,
      date:       d.date,
      total:      dispTotal,       // już w displayCurrency
      invested:   dispInvested,    // już w displayCurrency
      pl,                          // już w displayCurrency
      idx,
    });
  };

  return (
    <div ref={containerRef} className={`${fill ? 'absolute inset-0' : 'w-full relative'} select-none cursor-crosshair`}>
      <svg
        ref={svgRef}
        width={svgWidth}
        height={totalH}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setTooltip(null)}
      >
        <defs>
          <linearGradient id="hc-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%"   style={{ stopColor: lineColor, stopOpacity: 0.18 }} />
            <stop offset="100%" style={{ stopColor: lineColor, stopOpacity: 0.02 }} />
          </linearGradient>
        </defs>

        {/* Y-axis grid + labels */}
        {yTicks.map((v, i) => {
          const y = yScale(v);
          return (
            <g key={i}>
              <line x1={M.left} x2={svgWidth - M.right} y1={y} y2={y}
                stroke="var(--border)" strokeDasharray="3,3" strokeWidth={0.5} />
              <text x={svgWidth - M.right + 4} y={y + 4} fill={compact ? 'var(--text-dim)' : 'var(--text-faint)'} fontSize={compact ? 12 : 11} textAnchor="start" className={blurCls}>
                {tickText(v)}
              </text>
            </g>
          );
        })}

        {/* Area fill */}
        <path d={areaPath} fill="url(#hc-area)" />

        {minVal < 0 && <line x1={M.left} x2={svgWidth - M.right} y1={yScale(0)} y2={yScale(0)} stroke="var(--text-faint)" strokeWidth={1} />}

        {/* Wpłaty minus wypłaty; przerwa tam, gdzie brak danych */}
        {showPaid && (
          <path
            d={investeds.map((v, i) => (v == null ? '' : `${investeds[i - 1] == null ? 'M' : 'L'}${xScale(i).toFixed(1)},${yScale(v).toFixed(1)}`)).join(' ')}
            fill="none" stroke="var(--text-dim)" strokeWidth={1.5} strokeDasharray="5,3"
          />
        )}

        {/* Portfolio value line */}
        <path d={totalPath} fill="none" stroke={lineColor} strokeWidth={2} strokeLinejoin="round" />

        {/* Hover: vertical line + dot */}
        {tooltip && (
          <>
            <line
              x1={tooltip.x} x2={tooltip.x}
              y1={M.top} y2={M.top + H}
              stroke="var(--text-faint)" strokeWidth={1} strokeDasharray="2,2"
            />
            <circle cx={tooltip.x} cy={yScale(tooltip.total ?? 0)} r={4}
              fill={lineColor} stroke="var(--panel)" strokeWidth={2} />
          </>
        )}

        {/* X-axis baseline */}
        <line x1={M.left} x2={svgWidth - M.right} y1={M.top + H} y2={M.top + H}
          stroke="var(--border)" strokeWidth={0.5} />

        {/* X-axis date labels */}
        {dateLabels.map(({ i, date, anchor, dx }) => (
          <text key={i} x={xScale(i) + (dx ?? 0)} y={M.top + H + 17} fill={compact ? 'var(--text-dim)' : 'var(--text-faint)'} fontSize={compact ? 12 : 9} textAnchor={anchor}>
            {axisDate(date, data, locale)}
          </text>
        ))}
      </svg>

      {/* Tooltip */}
      {tooltip && (
        <div
          className="absolute z-10 bg-slate-900 border border-slate-600 rounded-lg p-2.5 text-small pointer-events-none shadow-xl"
          style={{
            width: tipW,
            left: Math.max(0, Math.min(svgWidth - tipW, tooltip.screenX > svgWidth / 2 ? tooltip.screenX - tipW - 14 : tooltip.screenX + 14)),
            top:  Math.max(4, tooltip.y - 72),
          }}
        >
          <p className="font-semibold text-slate-300 mb-1.5">{formatDate(tooltip.date, locale)}</p>
          <div className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-slate-400 [&>span:nth-child(even)]:whitespace-nowrap">
            <span>{t('hist_value')}</span>
            <span className={`text-slate-100 text-right font-semibold${isPrivate ? ' privacy-blur' : ''}`}>{fmtVal(tooltip.total)} {currLabel}</span>
            {paid && (
              <>
                <span>{t(paid.label)}</span>
                <span className={`text-slate-400 text-right${isPrivate ? ' privacy-blur' : ''}`}>{fmtVal(paid.amount)} {currLabel}</span>
                <span>{t('stats_total_gain')}</span>
                <span className={`text-right font-semibold ${pl >= 0 ? 'text-emerald-400' : 'text-rose-400'}${isPrivate ? ' privacy-blur' : ''}`}>
                  {pl > 0 ? '+' : ''}{fmtVal(pl)} {currLabel}
                </span>
              </>
            )}
          </div>
        </div>
      )}

      {/* Legend */}
      {!compact && <div className="hc-legend">
        <div className="hc-legend-item">
          <svg width="18" height="4" aria-hidden="true"><line x1="0" y1="2" x2="18" y2="2" stroke={lineColor} strokeWidth="2.5" strokeLinecap="round" /></svg>
          <span>{t('legend_portfolio_value')}</span>
        </div>
        {hasInvested && (
          <div className="hc-legend-item">
            <svg width="18" height="4" aria-hidden="true"><line x1="0" y1="2" x2="18" y2="2" stroke="var(--text-dim)" strokeWidth="1.8" strokeDasharray="5,3" strokeLinecap="round" /></svg>
            {offScale
              ? <span>{t(offScale.label)} <span className={blurCls}>{fmtVal(offScale.amount)} {currLabel}</span> ({t('legend_off_scale')})</span>
              : <span>{t('legend_invested')}</span>}
          </div>
        )}
      </div>}
    </div>
  );
}
