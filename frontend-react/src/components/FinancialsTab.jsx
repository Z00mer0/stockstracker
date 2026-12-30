import { formatNumber, formatLarge } from '../utils/format.js';
import AiText from './shared/AiText';
import { AiGate } from './ProGate.jsx';
import { useBilling } from '../context/BillingContext';
import { useState, useEffect, useRef } from 'react';
import { useLanguage, useT } from '../context/LanguageContext';
import { useIsMobile } from '../hooks/useIsMobile.js';
import { ratios, sharesForPrice } from '../utils/valuation.js';
import { parseFinancialsCsv } from '../utils/financialsCsv.js';


function fmtM(val, locale = 'pl-PL') {
  if (val == null) return '—';
  const m = val / 1e6;
  return m.toLocaleString(locale, { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}

function fmtPct(val) {
  if (val == null) return '—';
  return formatNumber((val * 100), 1) + '%';
}

function fmtX(val) {
  if (val == null) return '—';
  return formatNumber(val, 1) + 'x';
}

const fmtLarge = (val, locale = 'pl-PL') => formatLarge(val, 1, locale);

function growthColor(v) {
  if (v == null) return 'var(--text-dim)';
  return v >= 0 ? 'var(--up)' : 'var(--down)';
}

const RC_H = 80;
const RC_MT = 8;
const RC_MB = 20;
const RC_ML = 8;
const RC_MR = 8;

function RevenueChart({ periods, currency }) {
  const t = useT();
  const containerRef = useRef(null);
  const [chartWidth, setChartWidth] = useState(380);

  useEffect(() => {
    const obs = new ResizeObserver(([e]) => e.contentRect.width > 0 && setChartWidth(Math.floor(e.contentRect.width)));
    if (containerRef.current) obs.observe(containerRef.current);
    return () => obs.disconnect();
  }, []);

  const pts = periods.filter(p => p.revenue != null);
  if (pts.length < 2) return null;

  const revenues = pts.map(p => p.revenue);
  const maxRev = Math.max(...revenues);
  const baseline = Math.min(0, ...revenues); // słupki od zera — ucięta oś wyolbrzymiała zmiany
  const range = maxRev - baseline || 1;

  const innerW = chartWidth - RC_ML - RC_MR;
  const totalH = RC_H + RC_MT + RC_MB;
  const barSlot = innerW / pts.length;
  const barPad = barSlot * 0.18;

  const yS = v => RC_MT + RC_H - ((v - baseline) / range) * RC_H;
  const xC = i => RC_ML + (i + 0.5) * barSlot;

  // linear regression
  const n = pts.length;
  const sumX = revenues.reduce((a, _, i) => a + i, 0);
  const sumY = revenues.reduce((a, v) => a + v, 0);
  const sumXY = revenues.reduce((a, v, i) => a + i * v, 0);
  const sumX2 = revenues.reduce((a, _, i) => a + i * i, 0);
  const slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
  const intercept = (sumY - slope * sumX) / n;

  return (
    <div ref={containerRef} style={{ width: '100%', padding: '8px 10px 4px' }}>
      <div style={{ fontSize: 12, color: 'var(--text-faint)', marginBottom: 2 }}>
        {t('fin_revenue_quarterly')} · mln {currency}
      </div>
      <svg width={chartWidth} height={totalH}>
        {pts.map((p, i) => {
          const barTop = yS(p.revenue);
          const barBot = RC_MT + RC_H;
          return (
            <g key={i}>
              <rect
                x={RC_ML + i * barSlot + barPad}
                y={barTop}
                width={barSlot - barPad * 2}
                height={barBot - barTop}
                fill="var(--accent)"
                fillOpacity={0.45}
                rx={1}
              />
              <text x={xC(i)} y={totalH - 5} textAnchor="middle" fontSize={11} fill="var(--text-faint)">
                {p.label}
              </text>
            </g>
          );
        })}
        <line
          x1={xC(0)} y1={yS(intercept)}
          x2={xC(n - 1)} y2={yS(slope * (n - 1) + intercept)}
          stroke="var(--warn)" strokeWidth={1.5} strokeDasharray="4,3"
        />
      </svg>
    </div>
  );
}

const COL_W = '110px';
const NUM_COLS = 4;

function useFinancialsGrid() {
  const isMobile = useIsMobile();
  // Na telefonie nazwa stoi nad liczbami: obok nich duże kwoty stykały się ze sobą.
  return isMobile ? `repeat(${NUM_COLS}, minmax(0, 1fr))` : `${COL_W} repeat(${NUM_COLS}, 1fr)`;
}

function TableRow({ label, values, fmt, locale = 'pl-PL' }) {
  const fmtFn = fmt ?? ((v) => fmtM(v, locale));
  const gridCols = useFinancialsGrid();
  const cols = values.slice(0, NUM_COLS);
  const allEmpty = cols.every(v => v == null);
  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: gridCols,
      gap: 2,
      padding: '4px 10px',
      fontSize: 12,
      opacity: allEmpty ? 0.35 : 1,
    }}>
      <span className="max-md:col-span-full" style={{ color: 'var(--text)' }}>{label}</span>
      {cols.map((v, i) => (
        <span key={i} style={{
          color: 'var(--text)',
          fontWeight: i === cols.length - 1 ? 700 : 400,
          fontFamily: 'var(--font-mono)',
          fontSize: 12,
          textAlign: 'right',
        }}>{fmtFn(v)}</span>
      ))}
      {Array.from({ length: NUM_COLS - cols.length }).map((_, i) => <span key={`e${i}`} />)}
    </div>
  );
}

function SubRow({ label, values, fmt = fmtPct }) {
  const cols = values.slice(0, NUM_COLS);
  const gridCols = useFinancialsGrid();
  const allEmpty = cols.every(v => v == null);
  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: gridCols,
      gap: 2,
      padding: '2px 10px 3px',
      fontSize: 12,
      opacity: allEmpty ? 0.35 : 1,
    }}>
      <span className="max-md:col-span-full" style={{ color: 'var(--text-faint)' }}>{label}</span>
      {cols.map((v, i) => (
        <span key={i} style={{
          color: fmt === fmtPct ? growthColor(v) : 'var(--text-dim)',
          fontFamily: 'var(--font-mono)',
          textAlign: 'right',
        }}>
          {fmt === fmtPct && v != null && v >= 0 ? '+' : ''}{fmt(v)}
        </span>
      ))}
      {Array.from({ length: NUM_COLS - cols.length }).map((_, i) => <span key={`e${i}`} />)}
    </div>
  );
}

function ColumnHeaders({ periods }) {
  const cols = periods.slice(0, NUM_COLS);
  const gridCols = useFinancialsGrid();
  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: gridCols,
      gap: 2,
      padding: '5px 10px',
      fontSize: 12,
      color: 'var(--text-faint)',
      borderBottom: '1px solid var(--border)',
    }}>
      <span className="max-md:hidden" />
      {cols.map((p, i) => (
        <span key={i} style={{ textAlign: 'right', fontWeight: i === cols.length - 1 ? 700 : 400, color: i === cols.length - 1 ? 'var(--text-dim)' : 'var(--text-faint)' }}>
          {p.label}
        </span>
      ))}
      {Array.from({ length: NUM_COLS - cols.length }).map((_, i) => <span key={`e${i}`} />)}
    </div>
  );
}

function Accordion({ title, unit, defaultOpen, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div style={{ background: 'var(--panel)', borderRadius: 8, marginBottom: 6, overflow: 'hidden' }}>
      <div
        onClick={() => setOpen(o => !o)}
        style={{
          padding: '7px 10px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          cursor: 'pointer',
          borderBottom: open ? '1px solid var(--border)' : 'none',
          userSelect: 'none',
        }}
      >
        <span style={{ color: open ? 'var(--text)' : 'var(--text-dim)', fontWeight: 600, fontSize: 12 }}>
          {open ? '▾' : '▸'} {title}
        </span>
        {unit && <span style={{ fontSize: 12, color: 'var(--text-faint)' }}>{unit}</span>}
      </div>
      {open && children}
    </div>
  );
}

function ValuationCard({ label, value, sub }) {
  return (
    <div style={{
      background: 'var(--panel-2)',
      borderRadius: 8,
      padding: '10px 12px',
    }}>
      <div style={{ fontSize: 12, color: 'var(--text-faint)', marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)', fontFamily: 'var(--font-mono)' }}>
        {value}
      </div>
      {sub && <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 3 }}>{sub}</div>}
    </div>
  );
}

export default function FinancialsTab({ symbol, livePrice, companyName }) {
  const isMobile = useIsMobile();
  const { isPro, aiDone } = useBilling();
  const { locale, language } = useLanguage();
  const t = useT();
  const fmtL = (val) => fmtLarge(val, locale);
  const [period, setPeriod]         = useState('quarterly');
  const [data, setData]             = useState(null);
  const [loading, setLoading]       = useState(false);
  const [error, setError]           = useState(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploading, setUploading]   = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [csvCurrency, setCsvCurrency] = useState('PLN');
  const fileRef = useRef(null);
  const csvRef  = useRef(null);

  const [analysis, setAnalysis]               = useState('');
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisError, setAnalysisError]     = useState('');
  // Techniczny powód błędu z serwera (np. limit Groq) — bez niego nie da się zdiagnozować awarii.
  const [analysisDebug, setAnalysisDebug]     = useState('');
  const [analysisLoaded, setAnalysisLoaded]   = useState(false);

  useEffect(() => {
    setAnalysis('');
    setAnalysisLoaded(false);
    setAnalysisError('');
  }, [symbol, period]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/financials?symbol=${encodeURIComponent(symbol)}&period=${period}`, {
    })
      .then(r => {
        if (!r.ok) throw new Error(r.status === 404 ? 'no_data' : 'fetch_error');
        return r.json();
      })
      .then(d => { if (!cancelled) setData(d); })
      .catch(e => { if (!cancelled) setError(e.message === 'no_data' ? 'no_data' : 'fetch_error'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [symbol, period]);

  // ── CSV import (no API needed) ────────────────────────────────────────
  async function handleCsvUpload(file) {
    if (!file) return;
    setUploading(true);
    setUploadError('');
    try {
      const text = await file.text();
      const parsed = parseFinancialsCsv(text, csvCurrency);
      const resp = await fetch('/api/financials/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol, period: parsed.period, data: parsed }),
      });
      if (!resp.ok) { const b = await resp.json().catch(() => ({})); throw new Error(b.error || 'save_error'); }
      const d = await resp.json();
      setData(d);
      setUploadOpen(false);
    } catch (e) {
      setUploadError(`${t('error')}: ${t(e.message) || e.message}`);
    } finally {
      setUploading(false);
    }
  }

  // ── Screenshot import (requires Anthropic API key) ────────────────────
  async function compressImage(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        const MAX_W = 1600;
        let { width, height } = img;
        if (width > MAX_W) { height = Math.round(height * MAX_W / width); width = MAX_W; }
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        canvas.toBlob(blob => {
          const reader = new FileReader();
          reader.onload = e => resolve(e.target.result.split(',')[1]);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        }, 'image/jpeg', 0.88);
      };
      img.onerror = reject;
      img.src = url;
    });
  }

  async function handleScreenshotUpload(file) {
    if (!file) return;
    setUploading(true);
    setUploadError('');
    try {
      const base64 = await compressImage(file);
      const resp = await fetch('/api/financials/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol, period, image_b64: base64 }),
      });
      if (resp.status === 422) throw new Error('parse_failed');
      if (resp.status === 503) throw new Error('api_key_missing');
      if (!resp.ok) { const b = await resp.json().catch(() => ({})); throw new Error(b.error || 'upload_error'); }
      const d = await resp.json();
      setData(d);
      setUploadOpen(false);
    } catch (e) {
      if (e.message === 'parse_failed') setUploadError(t('fin_ocr_failed'));
      else if (e.message === 'api_key_missing') setUploadError(t('review_err_no_key'));
      else if (e.message === 'err_ai_limit') setUploadError(t('err_ai_limit'));
      else setUploadError(`${t('error')}: ${e.message}`);
    } finally {
      setUploading(false);
    }
  }

  function handlePaste(e) {
    if (!uploadOpen) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) { handleScreenshotUpload(item.getAsFile()); break; }
    }
  }

  async function generateAnalysis(force = false) {
    setAnalysisLoading(true);
    setAnalysis('');
    setAnalysisError('');
    setAnalysisDebug('');
    try {
      const resp = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol, period, companyName: companyName || '', force, lang: language }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err.error || 'err_groq_failed');
      }
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const payload = line.slice(6);
            if (payload === '[DONE]') { setAnalysisLoaded(true); break; }
            try {
              const parsed = JSON.parse(payload);
              if (parsed.error) { setAnalysisError(parsed.error); setAnalysisDebug(parsed.debug || ''); break; }
              if (parsed.text) setAnalysis(prev => prev + parsed.text);
            } catch (_) {}
          }
        }
      }
      setAnalysisLoaded(true);
    } catch (e) {
      setAnalysisError(e.message || 'err_groq_failed');
    } finally {
      setAnalysisLoading(false);
      aiDone();
    }
  }

  const periods  = data?.periods ?? [];
  const currency = data?.currency ?? '';

  // Sort newest-first (handles both Yahoo newest-first and CSV oldest-first sources)
  const sortedPeriods = [...periods].sort((a, b) => {
    if (!a.date && !b.date) return 0;
    if (!a.date) return 1;
    if (!b.date) return -1;
    return b.date.localeCompare(a.date);
  });
  // Display: 4 most recent periods, oldest on the left → newest on the right
  const displayPeriods = sortedPeriods.slice(0, 4).reverse();

  // auto-compute valuation from live price + stored shares; fall back to stored values
  // Kurs jest w walucie notowań, sprawozdanie bywa w innej (Pepco: euro) — fx.
  const storedVal = data?.valuation ?? {};
  const isQuarterly = period === 'quarterly';
  const fx = data?.fxToPrice === undefined ? 1 : data.fxToPrice;
  const sum = data?.summary ?? {};          // sumy za 12 miesięcy liczy serwer (fundamentals.snapshot)
  const r = ratios({
    price: livePrice, shares: sharesForPrice(storedVal), fx,
    revenue: sum.ttmRevenue, netIncome: sum.ttmNetIncome, ebitda: sum.ttmEbitda, fcf: sum.ttmFcf,
    totalDebt: sum.totalDebt, cash: sum.cashAndEquivalents,
  });
  const val = {
    peRatio: r.pe, loss: r.loss, ps: r.ps, pfcf: r.pfcf, evEbitda: r.evEbitda,
    // prognozowane C/Z pobrane przy innym kursie — przeliczone na dzisiejszy
    forwardPE: storedVal.forwardPE > 0 && livePrice && storedVal.price ? storedVal.forwardPE * livePrice / storedVal.price : null,
    marketCap: r.marketCap ?? storedVal.marketCap ?? null,
    sharesOutstanding: sharesForPrice(storedVal),
    ev: r.ev,
    netDebtLatest: r.netDebt,
    ttmFcf: sum.ttmFcf == null || fx == null ? null : sum.ttmFcf * fx,
  };
  const priceCurrency = storedVal.priceCurrency ?? (fx === 1 ? currency : '');
  const SOURCES = { yahoo: 'Yahoo Finance', sec: 'SEC', bankier: 'Bankier.pl', biznesradar: 'BiznesRadar' };
  const source = { manual: 'CSV', screenshot: t('fin_source_shot') }[data?.source] ?? SOURCES[data?.origin] ?? 'Yahoo Finance';
  const sourceLabel = data ? `${source}${sortedPeriods[0]?.espi ? ' + ESPI' : ''} · ${sortedPeriods[0]?.label ?? ''}` : '';

  if (loading) {
    return (
      <div style={{ padding: '40px 20px', textAlign: 'center' }}>
        <span style={{ fontSize: 13, color: 'var(--text-faint)' }}>{t('fin_loading')}</span>
      </div>
    );
  }

  return (
    <div style={{ padding: '12px 16px 20px' }} onPaste={handlePaste}>
      {/* Controls row */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <div style={{ display: 'flex', gap: 4, padding: 3, background: 'var(--panel-2)', borderRadius: 8 }}>
          {[['quarterly', t('fin_quarterly')], ['annual', t('fin_annual')]].map(([k, l]) => (
            <button
              key={k}
              onClick={() => setPeriod(k)}
              style={{
                padding: '4px 12px',
                fontSize: 12,
                fontWeight: 600,
                border: 'none',
                borderRadius: 6,
                cursor: 'pointer',
                background: period === k ? 'var(--bg-2)' : 'transparent',
                color: period === k ? 'var(--text)' : 'var(--text-dim)',
                boxShadow: period === k ? '0 1px 3px rgba(0,0,0,0.3)' : 'none',
                transition: 'background 0.15s',
              }}
            >{l}</button>
          ))}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {sourceLabel && <span style={{ fontSize: 12, color: 'var(--text-faint)' }}>{sourceLabel}</span>}
          <button
            onClick={() => setUploadOpen(o => !o)}
            style={{
              background: 'var(--panel-2)',
              border: '1px solid var(--border)',
              borderRadius: 6,
              padding: '4px 8px',
              fontSize: 12,
              color: 'var(--text-dim)',
              cursor: 'pointer',
            }}
          >{t('fin_import_shot')}</button>
        </div>
      </div>

      {/* Import panel */}
      {uploadOpen && (
        <div style={{
          background: 'rgba(124, 158, 255, 0.06)',
          border: '1px solid rgba(124, 158, 255, 0.2)',
          borderRadius: 8,
          padding: '10px 12px',
          marginBottom: 10,
          fontSize: 12,
        }}>
          {/* CSV — primary (free) */}
          <div style={{ marginBottom: 10 }}>
            <div style={{ color: 'var(--info)', fontWeight: 600, marginBottom: 4 }}>{t('fin_import_csv_free')}</div>
            <div style={{ color: 'var(--text-faint)', lineHeight: 1.5, marginBottom: 6 }}>
              Format: pierwsza kolumna = nazwa wskaźnika, kolejne = lata/kwartały. Wartości w milionach.{' '}
              <a
                href="data:text/csv;charset=utf-8,Metric%2C2022%2C2023%2C2024%2C2025%0ARevenue%2C%2C%2C%2C%0AOperating%20Income%2C%2C%2C%2C%0AEBITDA%2C%2C%2C%2C%0ANet%20Income%2C%2C%2C%2C%0ATotal%20Assets%2C%2C%2C%2C%0ATotal%20Liabilities%2C%2C%2C%2C%0ATotal%20Equity%2C%2C%2C%2C%0ATotal%20Debt%2C%2C%2C%2C%0ACash%20from%20Operations%2C%2C%2C%2C%0ACapEx%2C%2C%2C%2C%0AFCF%2C%2C%2C%2C"
                download="financials_template.csv"
                style={{ color: 'var(--info)', textDecoration: 'underline' }}
              >{t('fin_template')}</a>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                onClick={() => csvRef.current?.click()}
                disabled={uploading}
                style={{ background: 'var(--info)', color: '#fff', border: 'none', borderRadius: 6, padding: '5px 14px', fontSize: 12, fontWeight: 600, cursor: uploading ? 'wait' : 'pointer' }}
              >{uploading ? t('fin_reading') : t('fin_drop_csv')}</button>
              <span style={{ color: 'var(--text-faint)', fontSize: 12 }}>{t('fin_currency')}</span>
              <select
                value={csvCurrency}
                onChange={e => setCsvCurrency(e.target.value)}
                disabled={uploading}
                style={{ background: 'var(--panel-2)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 4, padding: '3px 6px', fontSize: 12 }}
              >
                {['PLN','EUR','USD','GBP','CHF','CZK','SEK','NOK','DKK'].map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
          </div>

          {/* Screenshot — secondary (requires API) */}
          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
            <div style={{ color: 'var(--text-dim)', fontWeight: 600, marginBottom: 4, fontSize: 12 }}>{t('fin_from_shot')}</div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <button
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                style={{ background: 'var(--panel-2)', color: 'var(--text-dim)', border: '1px solid var(--border)', borderRadius: 6, padding: '4px 12px', fontSize: 12, cursor: uploading ? 'wait' : 'pointer' }}
              >{t('fin_drop_image')}</button>
              <span style={{ color: 'var(--text-faint)', fontSize: 12 }}>{t('fin_or_paste')}</span>
            </div>
          </div>

          {uploadError && (
            <div style={{ color: 'var(--down)', fontSize: 12, marginTop: 6 }}>{uploadError}</div>
          )}
          <input ref={csvRef} type="file" accept=".csv,.txt" style={{ display: 'none' }}
            onChange={e => { handleCsvUpload(e.target.files?.[0]); e.target.value = ''; }} />
          <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }}
            onChange={e => { handleScreenshotUpload(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      )}

      {/* No data state */}
      {error === 'no_data' && (
        <div style={{
          background: 'rgba(124, 158, 255, 0.06)',
          border: '1px solid rgba(124, 158, 255, 0.15)',
          borderRadius: 8,
          padding: '12px 14px',
          marginBottom: 10,
          fontSize: 12,
          color: 'var(--info)',
        }}>
          {t('fin_no_data')}
        </div>
      )}

      {error === 'fetch_error' && (
        <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-faint)', fontSize: 12 }}>
          {t('fin_fetch_error')}
        </div>
      )}

      {data && periods.length === 0 && (
        <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-faint)', fontSize: 12 }}>
          {t('fin_no_period')}
        </div>
      )}

      {/* Data tables */}
      {data && periods.length > 0 && (
        <>
          {/* Revenue chart */}
          {isQuarterly && (
            <div style={{ background: 'var(--panel)', borderRadius: 8, marginBottom: 6, overflow: 'hidden' }}>
              <RevenueChart periods={displayPeriods} currency={currency} />
            </div>
          )}

          {/* RZiS */}
          <Accordion title={t('fin_income_statement')} unit={`mln ${currency}`} defaultOpen={true}>
            <ColumnHeaders periods={displayPeriods} />
            <TableRow label={t('fin_revenue')} values={displayPeriods.map(p => p.revenue)} locale={locale} />
            <SubRow label={t('fin_growth_yoy')} values={displayPeriods.map(p => p.revenueGrowthYoY)} fmt={fmtPct} />
            <TableRow label={t('fin_gross_profit')} values={displayPeriods.map(p => p.grossProfit)} locale={locale} />
            <SubRow label={t('fin_gross_margin')} values={displayPeriods.map(p => p.grossMargin)} fmt={v => v != null ? formatNumber((v * 100), 1, locale) + '%' : '—'} />
            <TableRow label={t('fin_opex')} values={displayPeriods.map(p => p.operatingCost)} locale={locale} />
            <TableRow label={t('fin_op_income')} values={displayPeriods.map(p => p.operatingIncome)} locale={locale} />
            <TableRow label="EBITDA" values={displayPeriods.map(p => p.ebitda)} locale={locale} />
            <SubRow label={t('fin_ebitda_margin')} values={displayPeriods.map(p => p.ebitdaMargin)} fmt={v => v != null ? formatNumber((v * 100), 1, locale) + '%' : '—'} />
            <TableRow label={t('fin_net_income')} values={displayPeriods.map(p => p.netIncome)} locale={locale} />
            <TableRow label={t('fin_net_debt')} values={displayPeriods.map(p => p.netDebt)} locale={locale} />
          </Accordion>

          {/* Bilans */}
          <Accordion title={t('fin_balance')} unit={`mln ${currency}`} defaultOpen={false}>
            <ColumnHeaders periods={displayPeriods} />
            <TableRow label={t('fin_current_assets')} values={displayPeriods.map(p => p.totalCurrentAssets)} locale={locale} />
            <TableRow label={t('fin_total_assets')} values={displayPeriods.map(p => p.totalAssets)} locale={locale} />
            <TableRow label={t('fin_current_liabilities')} values={displayPeriods.map(p => p.totalCurrentLiabilities)} locale={locale} />
            <TableRow label={t('fin_liabilities')} values={displayPeriods.map(p => p.totalLiabilities)} locale={locale} />
            <TableRow label={t('fin_equity')} values={displayPeriods.map(p => p.equity)} locale={locale} />
            <TableRow label={t('fin_cash')} values={displayPeriods.map(p => p.cashAndEquivalents)} locale={locale} />
            <TableRow label={t('fin_total_debt')} values={displayPeriods.map(p => p.totalDebt)} locale={locale} />
          </Accordion>

          {/* Przepływy */}
          <Accordion title={t('fin_cash_flow')} unit={`mln ${currency}`} defaultOpen={false}>
            <ColumnHeaders periods={displayPeriods} />
            <TableRow label={t('fin_cfo')} values={displayPeriods.map(p => p.operatingCashFlow)} locale={locale} />
            <TableRow label={t('fin_capex')} values={displayPeriods.map(p => p.capex)} locale={locale} />
            <SubRow label={t('fin_reinvest')} values={displayPeriods.map(p =>
              p.capex != null && p.operatingCashFlow != null && Math.abs(p.operatingCashFlow) > 0
                ? Math.abs(p.capex) / Math.abs(p.operatingCashFlow)
                : null
            )} fmt={v => v == null ? '—' : formatNumber((v * 100), 0, locale) + '%'} />
            <TableRow label={t('fin_financing')} values={displayPeriods.map(p => p.cashFromFinancing)} locale={locale} />
            <TableRow label="FCF" values={displayPeriods.map(p => p.fcf)} locale={locale} />
            <TableRow label={t('fin_buyback')} values={displayPeriods.map(p => p.shareRepurchases)} locale={locale} />
          </Accordion>

          {/* Wycena */}
          <Accordion title={t('ks_valuation')} unit={priceCurrency} defaultOpen={true}>
            <div style={{ padding: '10px', display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 8 }}>
              <ValuationCard
                label="P/E (trailing)"
                value={val.loss ? t('ks_loss') : fmtX(val.peRatio)}
                sub={val.forwardPE != null ? `Forward P/E: ${fmtX(val.forwardPE)}` : null}
              />
              <ValuationCard
                label="EV/EBITDA"
                value={fmtX(val.evEbitda)}
                sub={val.ev != null ? `EV: ${fmtL(val.ev)}` : null}
              />
              <ValuationCard
                label="P/S"
                value={fmtX(val.ps)}
                sub={val.marketCap != null ? `Market Cap: ${fmtL(val.marketCap)}` : null}
              />
              <ValuationCard
                label="P/FCF"
                value={fmtX(val.pfcf)}
                sub={val.ttmFcf != null ? `TTM FCF: ${fmtL(val.ttmFcf)}` : null}
              />
              <ValuationCard
                label="EqV (Market Cap)"
                value={val.marketCap != null ? fmtL(val.marketCap) : '—'}
                sub={val.sharesOutstanding != null ? `${fmtL(val.sharesOutstanding)} ${t('shares')}` : null}
              />
              <ValuationCard
                label="EV"
                value={val.ev != null ? fmtL(val.ev) : '—'}
                sub={val.netDebtLatest != null
                  ? `${t('fin_net_debt')}: ${val.netDebtLatest < 0 ? '' : '+'}${fmtL(val.netDebtLatest)}`
                  : null}
              />
            </div>
          </Accordion>
        </>
      )}

      {/* ── AI Fundamental Analysis ─────────────────────────────────────── */}
      <AiGate item={`analyze:${symbol}`}>
      <div style={{ marginTop: 32, borderTop: '1px solid var(--border)', paddingTop: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <h3 style={{ margin: 0, fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
            🧠 {t('ai_analysis_title')}
          </h3>
          {(isPro ? analysisLoaded || analysisError : analysisError) && !analysisLoading && (
            <button
              onClick={() => generateAnalysis(true)}
              style={{ fontSize: 12, padding: '3px 10px', border: '1px solid var(--border)', borderRadius: 4, background: 'var(--card)', color: 'var(--text)', cursor: 'pointer' }}
            >
              ↻ {t('ai_analysis_refresh')}
            </button>
          )}
        </div>

        {!analysis && !analysisLoading && !analysisError && (
          <button
            // Bez strzałki dostawał zdarzenie kliknięcia jako `force` — JSON.stringify
            // padał na cyklicznym obiekcie i zapytanie nigdy nie wychodziło.
            onClick={() => generateAnalysis()}
            style={{ fontSize: 12, padding: '7px 16px', border: 'none', borderRadius: 6, background: 'var(--accent)', color: '#fff', cursor: 'pointer', fontWeight: 600 }}
          >
            {t('ai_analysis_generate')}
          </button>
        )}

        {analysis && (
          <AiText text={analysis} />
        )}

        {analysisLoading && (
          <span style={{ color: 'var(--text-dim)', fontSize: 12 }}>●●●</span>
        )}

        {analysisError && !analysisLoading && (
          <>
            <p style={{ color: 'var(--down)', fontSize: 12, margin: '8px 0 0' }}>{t(analysisError) || analysisError}</p>
            {analysisDebug && <p className="mt-1 break-words font-mono text-tiny text-faint">{analysisDebug}</p>}
          </>
        )}
      </div>
      </AiGate>
    </div>
  );
}
