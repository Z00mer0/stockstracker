import { BarChart, Bar, Cell, LabelList, ReferenceLine, XAxis, YAxis, ResponsiveContainer } from 'recharts';
import { axisProps } from '../charts/theme.js';
import { usePrivacy } from '../../context/PrivacyContext';
import { pnlBarRows } from '../../utils/pnlBarRows.js';

/**
 * Poziomy wykres słupkowy niezrealizowanego P&L per pozycja.
 * rows: [{ symbol, pl, pct }], pl w walucie wyświetlania. W trybie prywatności
 * słupki, oś i kolejność wynikają z pct, bo długość słupka też zdradza kwotę.
 * onSymbolClick(symbol) — klik na słupku (na mobile tooltip zasłaniał wykres).
 */
export default function UnrealizedPnlBar({ rows: allRows, locale, onSymbolClick }) {
  const { isPrivate } = usePrivacy();
  const dataKey = isPrivate ? 'pct' : 'pl';
  const rows = pnlBarRows(allRows, dataKey);
  const label = (v, digits = 0) => Number(v).toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: Math.max(digits, isPrivate ? 1 : 0) }) + (isPrivate ? '%' : '');
  const clickable = typeof onSymbolClick === 'function';
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 52, bottom: 4, left: 8 }}>
        {/* Miejsce na kwotę przy najdłuższej stracie — nachodziła na symbol. */}
        <XAxis type="number" {...axisProps} padding={{ left: rows.some(r => r[dataKey] < 0) ? 48 : 0 }}
          tickFormatter={v => label(v)} />
        <YAxis
          type="category"
          dataKey="symbol"
          width={72}
          interval={0}
          tick={{ fontSize: 11, fill: 'var(--text-dim)', fontFamily: 'var(--font-mono)', cursor: clickable ? 'pointer' : 'default' }}
          tickLine={false}
          axisLine={false}
          onClick={clickable ? (e) => e?.value && onSymbolClick(e.value) : undefined}
        />
        <ReferenceLine x={0} stroke="var(--border)" />
        <Bar
          dataKey={dataKey}
          radius={[0, 3, 3, 0]}
          maxBarSize={16}
          onClick={clickable ? (data) => data?.symbol && onSymbolClick(data.symbol) : undefined}
          style={clickable ? { cursor: 'pointer' } : undefined}
        >
          {rows.map(r => (
            <Cell key={r.symbol} fill={r[dataKey] >= 0 ? 'var(--up)' : 'var(--down)'} fillOpacity={0.8} />
          ))}
          <LabelList
            dataKey={dataKey}
            position="right"
            formatter={v => `${v >= 0 ? '+' : ''}${label(v, isPrivate ? 1 : 0)}`}
            style={{ fontSize: 12, fontWeight: 600, fontFamily: 'var(--font-mono)', fill: 'var(--text)' }}
          />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
