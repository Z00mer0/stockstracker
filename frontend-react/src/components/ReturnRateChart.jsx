import { axisDate, dateAxisLabels, roundTicks } from '../utils/axisLabels.js';
import { priceAt } from '../utils/benchmarkCompare.js';
import { formatDate, formatNumber } from '../utils/format.js';
import { Fragment, useRef, useState, useEffect, useMemo } from 'react';
import { useLanguage, useT } from '../context/LanguageContext';

const H = 220;

// benches: [{ label, data: [{ date, price }] rosnąco, color?, dash? }]; legend={false},
// gdy legendę rysuje karta. unit: zamiast stóp zwrotu gotowe kwoty w tej walucie (data[].total i benches[].values).
export default function ReturnRateChart({ data, benches = [], legend = true, unit = null }) {
  const M = { top: 10, right: unit ? 72 : 56, bottom: 28, left: 10 };
  const { locale } = useLanguage();
  const t = useT();

  const containerRef = useRef(null);
  const svgRef       = useRef(null);
  const [svgWidth, setSvgWidth] = useState(800);
  const [tooltip, setTooltip]   = useState(null);

  useEffect(() => {
    const obs = new ResizeObserver(([e]) => setSvgWidth(Math.floor(e.contentRect.width)));
    if (containerRef.current) obs.observe(containerRef.current);
    return () => obs.disconnect();
  }, []);

  const baseline = data[0]?.total ?? 0;
  const portfolioPct = useMemo(
    () => data.map(d => unit ? d.total : baseline > 0 ? ((d.total ?? 0) / baseline - 1) * 100 : 0),
    [data, baseline, unit]
  );

  // Linie porównawcze: [{ label, color, dash, pct: [%] }] — tylko te z danymi od początku okresu.
  const lines = useMemo(() => {
    if (!data.length) return [];
    return benches.flatMap(b => {
      if (unit) return b.values ? [{ ...b, pct: b.values }] : [];
      const first = priceAt(b.data, data[0].date);
      return first ? [{ ...b, pct: data.map(s => (priceAt(b.data, s.date) / first - 1) * 100) }] : [];
    });
  }, [benches, data, unit]);
  const show = (v, d) => `${v >= 0 ? '+' : ''}${formatNumber(v, unit ? 0 : d, locale)}${unit ? ` ${unit}` : '%'}`;

  if (!data || data.length < 2) return null;

  const chartW = svgWidth - M.right - M.left;
  const totalH = H + M.top + M.bottom;

  const allVals = [...portfolioPct, ...lines.flatMap(l => l.pct), 0];
  const rawMin = Math.min(...allVals);
  const rawMax = Math.max(...allVals);
  const pad = Math.max((rawMax - rawMin) * 0.08, 0.5);
  const minVal = rawMin - pad;
  const maxVal = rawMax + pad;
  const range  = maxVal - minVal || 1;

  const xScale = (i) => M.left + (i / (data.length - 1)) * chartW;
  const yScale = (v) => M.top + H - ((v - minVal) / range) * H;

  const buildPath = (values) => {
    const parts = [];
    let movePending = true;
    for (let i = 0; i < values.length; i++) {
      if (values[i] == null) { movePending = true; continue; }
      parts.push(`${movePending ? 'M' : 'L'}${xScale(i).toFixed(1)},${yScale(values[i]).toFixed(1)}`);
      movePending = false;
    }
    return parts.join(' ');
  };

  const portfolioPath = buildPath(portfolioPct);
  const lastPct       = portfolioPct[portfolioPct.length - 1];
  const isUp          = lastPct >= 0;
  const lineColor     = isUp ? 'var(--up)' : 'var(--down)';
  const zeroY         = yScale(0);

  const areaPath = `${portfolioPath} L${xScale(data.length - 1).toFixed(1)},${zeroY.toFixed(1)} L${M.left.toFixed(1)},${zeroY.toFixed(1)} Z`;

  const tickCount = 5;
  const tickStep  = (maxVal - minVal) / (tickCount - 1);
  const yTicks    = unit ? roundTicks(minVal, maxVal, tickCount) : Array.from({ length: tickCount }, (_, i) => minVal + i * tickStep);

  const dateLabels = dateAxisLabels(data, chartW);

  function handleMouseMove(e) {
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const mx  = e.clientX - rect.left - M.left;
    const idx = Math.max(0, Math.min(data.length - 1, Math.round((mx / chartW) * (data.length - 1))));
    setTooltip({
      x:           xScale(idx),
      screenX:     e.clientX - rect.left,
      y:           e.clientY - rect.top,
      date:        data[idx].date,
      portfolioPct: portfolioPct[idx],
      idx,
    });
  }

  return (
    <div ref={containerRef} className="w-full relative select-none cursor-crosshair">
      <svg
        ref={svgRef}
        width={svgWidth}
        height={totalH}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setTooltip(null)}
      >
        <defs>
          <linearGradient id="rr-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%"   style={{ stopColor: lineColor, stopOpacity: 0.18 }} />
            <stop offset="100%" style={{ stopColor: lineColor, stopOpacity: 0.02 }} />
          </linearGradient>
        </defs>

        {yTicks.map((v, i) => {
          const y = yScale(v);
          return (
            <g key={i}>
              <line x1={M.left} x2={svgWidth - M.right} y1={y} y2={y}
                stroke="var(--border)" strokeDasharray="3,3" strokeWidth={0.5} />
              <text x={svgWidth - M.right + 4} y={y + 4} fill="var(--text-faint)" fontSize={11} textAnchor="start">
                {unit ? formatNumber(v, 0, locale) : show(v, 1)}
              </text>
            </g>
          );
        })}

        {/* Zero baseline */}
        <line x1={M.left} x2={svgWidth - M.right} y1={zeroY} y2={zeroY}
          stroke="var(--border-strong)" strokeWidth={1} />

        <path d={areaPath} fill="url(#rr-area)" />

        {lines.map(l => (
          <path key={l.label} d={buildPath(l.pct)} fill="none" stroke={l.color ?? 'var(--warn)'} strokeWidth={1.75} strokeDasharray={l.dash ?? '4,2'} />
        ))}

        <path d={portfolioPath} fill="none" stroke={lineColor} strokeWidth={2} strokeLinejoin="round" />

        {tooltip && (
          <>
            <line x1={tooltip.x} x2={tooltip.x} y1={M.top} y2={M.top + H}
              stroke="var(--text-faint)" strokeWidth={1} strokeDasharray="2,2" />
            <circle cx={tooltip.x} cy={yScale(tooltip.portfolioPct ?? 0)} r={4}
              fill={lineColor} stroke="var(--panel)" strokeWidth={2} />
          </>
        )}

        <line x1={M.left} x2={svgWidth - M.right} y1={M.top + H} y2={M.top + H}
          stroke="var(--border)" strokeWidth={0.5} />

        {dateLabels.map(({ i, date, anchor }) => (
          <text key={i} x={xScale(i)} y={M.top + H + 17} fill="var(--text-faint)" fontSize={11} textAnchor={anchor}>
            {axisDate(date, data, locale)}
          </text>
        ))}
      </svg>

      {tooltip && (
        <div
          className="absolute z-10 bg-slate-900 border border-slate-600 rounded-lg p-2.5 text-small pointer-events-none shadow-xl"
          style={{
            left: tooltip.screenX > svgWidth / 2 ? tooltip.screenX - 175 : tooltip.screenX + 14,
            top:  Math.max(4, tooltip.y - 52),
          }}
        >
          <p className="font-semibold text-slate-300 mb-1.5">{formatDate(tooltip.date, locale)}</p>
          <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-slate-400">
            <span>{t('nav_portfolio')}</span>
            <span className={`text-right font-semibold ${(tooltip.portfolioPct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {show(tooltip.portfolioPct ?? 0, 2)}
            </span>
            {lines.map(l => (
              <Fragment key={l.label}>
                <span>{l.label}</span>
                <span className="text-right text-slate-200">
                  {show(l.pct[tooltip.idx], 2)}
                </span>
              </Fragment>
            ))}
          </div>
        </div>
      )}

      {legend && <div className="flex gap-5 mt-3 text-small text-slate-500">
        <div className="flex items-center gap-1.5">
          <svg width="16" height="4"><line x1="0" y1="2" x2="16" y2="2" stroke={lineColor} strokeWidth="2" /></svg>
          Portfel
        </div>
        {lines.map(l => (
          <div key={l.label} className="flex items-center gap-1.5">
            <svg width="16" height="4">
              <line x1="0" y1="2" x2="16" y2="2" stroke={l.color ?? 'var(--warn)'} strokeWidth="1.5" strokeDasharray={l.dash ?? '4,2'} />
            </svg>
            {l.label}
          </div>
        ))}
      </div>}
      {legend && benches.filter(b => !lines.some(l => l.label === b.label)).map(b => (
        <p key={b.label} style={{ fontSize: 12, color: 'var(--text-faint)', marginTop: 6 }}>
          {t('bench_no_data').replace('{name}', b.label)}
        </p>
      ))}
    </div>
  );
}
