import { useEffect, useMemo, useState } from 'react';
import { Hourglass, Info } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useLanguage, useT } from '../../context/LanguageContext';
import { usePrivacy } from '../../context/PrivacyContext';
import { isFundSymbol } from '../../utils/funds.js';
import { fxBreakdown } from '../../hooks/useFxBreakdown';
import { Card, EmptyState, IconButton, Modal, Stat, Table } from '../../components/ui';
import { cx } from '../../components/ui/cx.js';
import { formatDate, formatNumber, formatPercent } from '../../utils/format.js';
import { useFlowRows } from '../../hooks/useFlowRows.js';
import { maxDrawdown, twrSeries } from '../../utils/historyStats.js';
import { dailyReturns, volatility, sharpe, sortino, beta } from '../../utils/riskMetrics.js';
import { benchInBase } from '../../utils/benchmarkCompare.js';
import { chartPoints, loadMany } from '../../services/chartSeries.js';
import { LossRiskCard, StressCard } from './LossRiskCards.jsx';
import { correlationMatrix, weightedAvgCorrelation } from '../../utils/correlation.js';

const MIN_SESSIONS = 60;

// Miary ryzyka na dziennych stopach ważonych czasem (bez wpłat i wypłat) —
// patrz utils/riskMetrics.js. Portfel i indeksy w walucie portfela: beta do
// indeksu w innej walucie mieszałaby w wynik ruch kursu.
function RiskCard() {
  const t = useT();
  const { locale } = useLanguage();
  const { snapshots, fxRates, displayCurrency } = useApp();
  const flows = useFlowRows();
  // Bez dni z kontem na zero: dzienna stopa −100% zatrzymałaby indeks na zawsze.
  const series = useMemo(() => twrSeries(flows.filter(r => r.total > 0)), [flows]);
  const returns = useMemo(() => dailyReturns(series), [series]);
  const daySpan = series.length >= 2
    ? Math.round((new Date(series[series.length - 1].date) - new Date(series[0].date)) / 86400000)
    : 0;
  const sessions = series.length;
  const enough = sessions >= MIN_SESSIONS;

  const [info, setInfo] = useState(null);   // otwarte wyjaśnienie wskaźnika
  const [betas, setBetas] = useState({ wig: null, spx: null });
  const [betaLoading, setBetaLoading] = useState(false);
  useEffect(() => {
    if (!enough) return;
    const ctrl = new AbortController();
    const get = url => fetch(url, { signal: ctrl.signal }).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
    const byDate = pts => Object.fromEntries(pts.map(p => [p.date, p.price]));
    const spxUrl = 'https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?interval=1d&range=5y';
    setBetaLoading(true);
    Promise.allSettled([
      get('/api/bench-pl?s=WIG').then(pts => (Array.isArray(pts) ? beta(returns, byDate(benchInBase(pts, 'PLN', displayCurrency, snapshots, fxRates))) : null)),
      get(`/api/proxy?url=${encodeURIComponent(spxUrl)}`).then(data => {
        const pts = chartPoints(data);
        return pts.length ? beta(returns, byDate(benchInBase(pts, 'USD', displayCurrency, snapshots, fxRates))) : null;
      }),
    ]).then(([wig, spx]) => {
      if (ctrl.signal.aborted) return;
      for (const r of [wig, spx]) if (r.status === 'rejected') console.warn('[risk/beta]', r.reason?.message);
      setBetas({ wig: wig.value ?? null, spx: spx.value ?? null });
      setBetaLoading(false);
    });
    return () => ctrl.abort();
  }, [enough, returns, snapshots, fxRates, displayCurrency]);

  if (sessions < 10 || daySpan < 30) {
    return (
      <EmptyState
        icon={Hourglass}
        title={t('risk_section')}
        description={`${t('not_enough_history')} (min. 30 ${t('days_of_history')}: ${daySpan})`}
      />
    );
  }

  const vol = volatility(returns);
  const mdd = maxDrawdown(flows);
  const sh = sharpe(returns);
  const so = sortino(returns);
  const ratioTone = v => (v == null ? undefined : v >= 1 ? 'up' : v < 0 ? 'down' : undefined);
  const waiting = (
    <span className="block w-full min-w-[120px]">
      <span className="block text-faint">{t('waiting_for_data')}</span>
      <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={sessions} aria-valuemin={0} aria-valuemax={MIN_SESSIONS}>
        <span className="block h-full rounded-full bg-up" style={{ width: `${Math.round(sessions / MIN_SESSIONS * 100)}%` }} />
      </span>
      <span className="mt-1 block text-tiny font-normal text-faint">{sessions}/{MIN_SESSIONS}</span>
    </span>
  );

  const pct = v => formatPercent(v, { locale, decimals: 1, showSign: false });
  const signed = v => formatPercent(v, { locale, decimals: 1 });
  // Wyjaśnienie pod „i”: co to jest, wynik użytkownika własnymi słowami, jak go czytać.
  const about = (key, label, you) => (
    <IconButton icon={Info} size="sm" label={`${t('risk_info_open')}: ${t(label)}`} className="-my-2 -mr-2 shrink-0"
      onClick={() => setInfo({ key, title: t(label), you: you && Object.entries(you).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, v), t(`risk_info_${key}_you`)) })} />
  );
  const aboutBeta = (label, index, v) => about('beta', label, enough && !betaLoading && v != null && { index, v: signed(-10 * v) });

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <Stat
        action={about('vol', 'volatility_label', enough && vol != null && { v: pct(vol) })} label={t('volatility_label')} hint={!enough ? waiting : t('volatility_sub')}
        value={enough && vol != null ? formatPercent(vol, { locale, decimals: 1, showSign: false }) : '—'}
        tone={!enough || vol == null ? undefined : vol < 15 ? 'up' : vol > 30 ? 'down' : 'warn'}
      />
      <Stat
        action={about('mdd', 'max_drawdown_label', mdd && { v: pct(mdd.pct), from: formatDate(mdd.from, locale), to: formatDate(mdd.to, locale) })} label={t('max_drawdown_label')} hint={t('max_drawdown_sub')}
        value={mdd ? formatPercent(-mdd.pct, { locale, decimals: 1, showSign: false }) : '—'}
        tone={!mdd ? undefined : mdd.pct < 10 ? undefined : mdd.pct > 25 ? 'down' : 'warn'}
      />
      <Stat action={about('sharpe', 'sharpe_label', sh != null && { v: formatNumber(sh, 2, locale) })} label={t('sharpe_label')} hint={t('sharpe_sub')} value={sh != null ? formatNumber(sh, 2, locale) : '—'} tone={ratioTone(sh)} />
      <Stat action={about('sortino', 'sortino_label', so != null && { v: formatNumber(so, 2, locale) })} label={t('sortino_label')} hint={t('sortino_sub')} value={so != null ? formatNumber(so, 2, locale) : '—'} tone={ratioTone(so)} />
      <Stat
        action={aboutBeta('beta_wig_label', 'WIG', betas.wig)} label={t('beta_wig_label')} hint={!enough ? waiting : betaLoading ? t('loading') : t('beta_wig_sub')}
        value={enough && !betaLoading && betas.wig != null ? formatNumber(betas.wig, 2, locale) : '—'}
      />
      <Stat
        action={aboutBeta('beta_label', 'S&P 500', betas.spx)} label={t('beta_label')} hint={!enough ? waiting : betaLoading ? t('loading') : t('beta_sub')}
        value={enough && !betaLoading && betas.spx != null ? formatNumber(betas.spx, 2, locale) : '—'}
      />
      <p className="col-span-full text-small text-faint">{t('risk_twr_note')}</p>
      {info && (
        <Modal title={info.title} onClose={() => setInfo(null)}>
          <div className="space-y-4 leading-relaxed">
            <p>{t(`risk_info_${info.key}`)}</p>
            {info.you && <div className="rounded-card-sm border border-line bg-panel-2 px-3 py-2.5"><p className="text-label font-semibold uppercase text-faint">{t('risk_info_you')}</p><p className="mt-1">{info.you}</p></div>}
            <div><p className="text-label font-semibold uppercase text-faint">{t('risk_info_read')}</p><p className="mt-1">{t(`risk_info_${info.key}_read`)}</p></div>
            <p className="text-small text-faint">{t('risk_info_note').replace('{n}', sessions)}</p>
          </div>
        </Modal>
      )}
    </div>
  );
}

// Korelacja dziennych stóp między największymi pozycjami (rok notowań z
// Yahoo). Fundusze TFI i kontrakty nie mają historii w Yahoo — pomijane.
const CORR_MAX = 12;
const RISK_MAX = 30;
const noHistory = sym => isFundSymbol(sym) || /^STOOQ:/i.test(sym);

function CorrelationCard({ positions, charts }) {
  const t = useT();
  const { locale } = useLanguage();
  const top = useMemo(() => positions.slice(0, CORR_MAX), [positions]);
  const series = useMemo(() => {
    if (!charts) return null;   // ładowanie
    const yearAgo = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
    return Object.fromEntries(top.filter(p => charts[p.symbol]).map(p => [p.symbol, charts[p.symbol].filter(x => x.date >= yearAgo)]));
  }, [top, charts]);

  const corr = useMemo(() => (series ? correlationMatrix(series) : null), [series]);
  if (top.length < 2) return null;

  const weights = Object.fromEntries(top.map(p => [p.symbol, p.valuePLN]));
  const avg = corr ? weightedAvgCorrelation(corr.pairs, weights) : null;
  const skipped = series ? top.map(p => p.symbol).filter(s => !series[s]) : [];
  const fmt = v => (v == null ? '—' : formatNumber(v, 2, locale));
  const verdict = avg == null ? null : avg < 0.3 ? 'corr_low' : avg < 0.6 ? 'corr_mid' : 'corr_high';
  // Kolor komórki: akcent dla dodatniej, niebieski dla ujemnej; nasycenie = siła.
  const cellBg = r => (r == null ? undefined
    : `color-mix(in srgb, var(${r >= 0 ? '--accent' : '--info'}) ${Math.round(Math.abs(r) * 70)}%, transparent)`);

  return (
    <Card collapsible collapseKey="corr" title={t('corr_title')}>
      <div className="space-y-3 px-4 py-3">
        <p className="text-small text-faint">{t('corr_desc')}</p>
        {!corr ? (
          <p className="text-small text-faint">{t('loading')}</p>
        ) : corr.pairs.length === 0 ? (
          <p className="text-small text-faint">{t('corr_no_data')}</p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Stat
                label={t('corr_avg_label')} hint={verdict ? t(verdict) : t('corr_avg_sub')}
                value={fmt(avg)} tone={avg == null ? undefined : avg < 0.3 ? 'up' : avg >= 0.6 ? 'warn' : undefined}
              />
              <div className="rounded-[var(--radius-sm)] border border-line px-3 py-2.5">
                <p className="text-label uppercase text-faint">{t('corr_top_pairs')}</p>
                <ul className="mt-1.5 space-y-1 text-small">
                  {corr.pairs.slice(0, 3).map(p => (
                    <li key={`${p.a}-${p.b}`} className="flex justify-between gap-3">
                      <span className="text-dim">{p.a} – {p.b}</span>
                      <span className="font-semibold tabular-nums text-fg">{fmt(p.r)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="border-separate border-spacing-0.5 text-tiny tabular-nums">
                <thead>
                  <tr>
                    <th />
                    {corr.symbols.map(s => <th key={s} className="px-1.5 py-1 font-semibold text-faint">{s}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {corr.symbols.map((s, i) => (
                    <tr key={s}>
                      <th className="whitespace-nowrap pr-2 text-left font-semibold text-faint">{s}</th>
                      {corr.matrix[i].map((r, j) => (
                        <td key={j} className={cx('min-w-[44px] rounded px-1.5 py-1 text-center', i === j ? 'text-faint' : 'text-fg')}
                          style={{ background: i === j ? undefined : cellBg(r) }}>
                          {i === j ? '·' : fmt(r)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {skipped.length > 0 && <p className="text-small text-faint">{t('corr_skipped')}: {skipped.join(', ')}</p>}
        <p className="text-tiny leading-relaxed text-faint">{t('corr_note')}</p>
      </div>
    </Card>
  );
}

function FxBreakdownCard({ enriched }) {
  const t = useT();
  const { locale } = useLanguage();
  const { fxRates, displayCurrency } = useApp();
  const { isPrivate } = usePrivacy();
  const breakdown = fxBreakdown(enriched, fxRates, displayCurrency);
  const rows = enriched.filter(p => p.currency && p.currency !== displayCurrency && p.price != null)
    .sort((x, y) => (y.valuePLN ?? 0) - (x.valuePLN ?? 0));
  if (!rows.length) return null;

  const pct = v => (v == null ? '—' : formatPercent(v, { locale, decimals: 2 }));
  const tone = v => (v == null ? 'text-faint' : v >= 0 ? 'text-up' : 'text-down');
  const zl = v => (v == null ? '' : `${v >= 0 ? '+' : '−'}${Math.abs(v).toLocaleString(locale, { maximumFractionDigits: 0 })} ${displayCurrency === 'PLN' ? 'zł' : displayCurrency}`);
  const both = (pctKey, plnKey, bold) => p => cell(p, pctKey, v => (
    <span className="inline-flex flex-col items-end leading-tight">
      <span className={cx(bold ? 'font-bold' : 'font-semibold', tone(v))}>{pct(v)}</span>
      <span className={cx('text-tiny text-faint', isPrivate && 'privacy-blur')}>{zl(breakdown[p.symbol][plnKey])}</span>
    </span>
  ));
  const done = rows.map(p => breakdown[p.symbol]).filter(Boolean);
  const sum = k => done.reduce((s, b) => s + b[k], 0);
  const cell = (p, k, render) => {
    const bd = breakdown[p.symbol];
    return bd ? render(bd[k]) : <span className="text-faint">—</span>;
  };

  return (
    <Card collapsible collapseKey="fx_decomp" title={t('fx_decomp')} fullTitle={t('fx_decomp')}>
      <p className="px-4 pt-3 text-small text-faint">{t('fx_description')}</p>
      {done.length > 0 && (
        <div className="grid grid-cols-2 gap-3 px-4 pt-3 sm:grid-cols-3">
          <Stat blur={isPrivate} label={t('fx_sum_stock')} value={zl(sum('stockPLN'))} tone={sum('stockPLN') >= 0 ? 'up' : 'down'} />
          <Stat blur={isPrivate} label={t('fx_sum_fx')} value={zl(sum('fxPLN'))} tone={sum('fxPLN') >= 0 ? 'up' : 'down'} />
          <Stat className="col-span-2 sm:col-span-1" blur={isPrivate} label={t('fx_sum_total')} value={zl(sum('totalPLN'))} tone={sum('totalPLN') >= 0 ? 'up' : 'down'} />
        </div>
      )}
      <Table
        columns={[
          { key: 'symbol', header: t('col_symbol'), mobile: 'title', render: p => <span className="font-semibold text-fg">{p.symbol}</span> },
          { key: 'currency', header: t('col_currency'), render: p => <span className="text-dim">{p.currency}</span> },
          { key: 'buy', header: t('col_buy_rate'), align: 'right', render: p => cell(p, 'purchaseFx', v => <span className="text-dim">{v != null ? formatNumber(v, 4, locale) : '—'}</span>) },
          { key: 'cur', header: t('col_current_rate'), align: 'right', render: p => cell(p, 'currentFx', v => <span className="text-dim">{v != null ? formatNumber(v, 4, locale) : '—'}</span>) },
          { key: 'asset', header: t('col_asset_return'), align: 'right', render: both('assetReturn', 'stockPLN') },
          { key: 'fx', header: t('col_fx_impact'), align: 'right', render: both('fxReturn', 'fxPLN') },
          { key: 'total', header: t('col_total_pln').replace('PLN', displayCurrency), align: 'right', mobile: 'aside', render: both('totalReturn', 'totalPLN', true) },
        ]}
        rows={rows}
        rowKey={p => p.symbol}
        foldId="fx_decomp"
      />
      <p className="px-4 pb-3 pt-2 text-tiny leading-relaxed text-faint">{t('fx_footer')}</p>
    </Card>
  );
}

// Największe pozycje z notowaniami i ich ceny z 5 lat — wspólne dla kart.
function usePositionCharts(enriched) {
  const positions = useMemo(
    () => enriched
      .filter(p => p.valuePLN > 0 && p.symbol && !noHistory(p.symbol))
      .sort((a, b) => b.valuePLN - a.valuePLN)
      .slice(0, RISK_MAX),
    [enriched]
  );
  const key = positions.map(p => p.symbol).join(',');
  const [charts, setCharts] = useState(null);
  useEffect(() => {
    let cancelled = false;
    setCharts(null);
    if (key) loadMany(key.split(','), '5y').then(r => { if (!cancelled) setCharts(r); });
    return () => { cancelled = true; };
  }, [key]);
  return { positions, charts };
}

export default function RiskTab({ enriched }) {
  const { positions, charts } = usePositionCharts(enriched);
  return (
    <div className="space-y-4">
      <RiskCard />
      {positions.length > 0 && <LossRiskCard positions={positions} charts={charts} />}
      {positions.length > 0 && <StressCard positions={positions} />}
      <CorrelationCard positions={positions} charts={charts} />
      <FxBreakdownCard enriched={enriched} />
    </div>
  );
}
