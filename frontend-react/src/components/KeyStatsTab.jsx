import { formatNumber, formatLarge } from '../utils/format.js';
import React, { useState, useEffect, useId } from 'react';
import { useLanguage, useT } from '../context/LanguageContext';
import { ratios } from '../utils/valuation.js';

function fmt(val, opts = {}) {
  if (val == null || (typeof val === 'number' && !isFinite(val))) return '—';
  const { decimals = 2, suffix = '', percent = false, locale = 'pl-PL' } = opts;
  const num = typeof val === 'number' ? val : parseFloat(val);
  if (isNaN(num)) return '—';
  const v = percent ? num * 100 : num;
  return v.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + suffix;
}

const fmtLarge = (val, locale = 'pl-PL') => formatLarge(val, 2, locale);

function fmtDate(ts, locale = 'pl-PL') {
  if (!ts) return '—';
  return new Date(ts * 1000).toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' });
}

// Stale modulowe trzymaja klucze i18n, nie gotowy tekst — t() zyje w
// komponencie, a te obiekty powstaja raz przy imporcie modulu.
const REC_LABEL = {
  'strong_buy':   ['ks_rec_strong_buy',   'var(--up)'],
  'buy':          ['ks_rec_buy',          'var(--up)'],
  'hold':         ['ks_rec_hold',         'var(--warn)'],
  'underperform': ['ks_rec_underperform', 'var(--down)'],
  'sell':         ['ks_rec_sell',         'var(--down)'],
};

// ─── Wyjaśnienia ─────────────────────────────────────────────────────────────
// Rozwijane pod wierszem po dotknięciu — dymek na najechanie nie działał dobrze na telefonie.
function Explanation({ id, text, calc }) {
  const t = useT();
  return (
    <div id={id} style={{ whiteSpace: 'pre-line', fontSize: 12, lineHeight: 1.55, color: 'var(--text-dim)', background: 'var(--panel-2)', borderRadius: 8, padding: '8px 10px', margin: '6px 0' }}>
      {text}
      {calc && <div style={{ marginTop: 6, color: 'var(--text)' }}>{t('ks_calc')} {calc}</div>}
    </div>
  );
}

function ExplainButton({ id, open, onToggle, style, children }) {
  return (
    <button type="button" aria-expanded={open} aria-controls={open ? id : undefined} onClick={onToggle}
      style={{ background: 'none', border: 0, padding: 0, font: 'inherit', color: 'inherit', textAlign: 'left', letterSpacing: 'inherit', textTransform: 'inherit', cursor: 'pointer', ...style }}>
      {children}
    </button>
  );
}

const DASHED = { fontSize: 12, color: 'var(--text-dim)', borderBottom: '1px dashed var(--border-strong)', paddingBottom: 1 };

// ─── Row ─────────────────────────────────────────────────────────────────────
function Row({ label, value, color, tooltip, calc }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <div style={{ padding: '7px 0', borderBottom: '1px solid var(--border)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        {tooltip
          ? <ExplainButton id={id} open={open} onToggle={() => setOpen(o => !o)} style={DASHED}>{label}</ExplainButton>
          : <span style={{ fontSize: 12, color: 'var(--text-dim)' }}>{label}</span>
        }
        <span style={{ fontSize: 12, fontWeight: 600, color: color || 'var(--text)', fontFamily: 'var(--font-mono)' }}>{value}</span>
      </div>
      {open && <Explanation id={id} text={tooltip} calc={calc} />}
    </div>
  );
}

// ─── Section ─────────────────────────────────────────────────────────────────
// wide — sekcja z własną siatką albo wykresem: zajmuje obie kolumny.
// info — wyjaśnienie całej sekcji, rozwijane z nagłówka.
function Section({ title, children, wide = false, info }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <div className={wide ? 'ks-section ks-section-wide' : 'ks-section'} style={{ marginBottom: 18 }}>
      <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-faint)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 4 }}>
        {info ? <ExplainButton id={id} open={open} onToggle={() => setOpen(o => !o)}>{title} ⓘ</ExplainButton> : title}
      </div>
      {open && <Explanation id={id} text={info} />}
      {children}
    </div>
  );
}

// ─── Health bar ───────────────────────────────────────────────────────────────
function scoreColor(s) {
  if (s >= 7) return 'var(--up)';
  if (s >= 5) return 'var(--warn)';
  return 'var(--down)';
}

function HealthBar({ label, score }) {
  const color = scoreColor(score);
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
        <span style={{ fontSize: 12, color: 'var(--text-dim)', display: 'flex', alignItems: 'center', gap: 4 }}>
          {label}
        </span>
        <span style={{ fontSize: 12, fontWeight: 700, color, fontFamily: 'var(--font-mono)' }}>{formatNumber(score, 1)} / 10</span>
      </div>
      <div style={{ height: 4, borderRadius: 2, background: 'var(--panel-2)' }}>
        <div style={{ height: '100%', width: `${score * 10}%`, background: color, borderRadius: 2, transition: 'width 0.4s' }} />
      </div>
    </div>
  );
}

// ─── Score functions ──────────────────────────────────────────────────────────
function growthScore(g) {
  if (g == null) return null;
  if (g > 0.20) return 10; if (g > 0.15) return 9; if (g > 0.10) return 8;
  if (g > 0.07) return 7;  if (g > 0.05) return 6; if (g > 0.02) return 5;
  if (g > 0)    return 4;  if (g > -0.05) return 3; if (g > -0.10) return 2;
  return 1;
}
function profitScore(m) {
  if (m == null) return null;
  if (m > 0.25) return 10; if (m > 0.20) return 9; if (m > 0.15) return 8;
  if (m > 0.10) return 7;  if (m > 0.07) return 6; if (m > 0.05) return 5;
  if (m > 0.03) return 4;  if (m > 0)    return 3; if (m > -0.05) return 2;
  return 1;
}
function cashFlowScore(m) {
  if (m == null) return null;
  if (m > 0.20) return 10; if (m > 0.15) return 9; if (m > 0.10) return 8;
  if (m > 0.07) return 7;  if (m > 0.05) return 6; if (m > 0.03) return 5;
  if (m > 0.01) return 4;  if (m > 0)    return 3;
  return 2;
}

// ─── DuPont Analysis ─────────────────────────────────────────────────────────
function DuPontAnalysis({ netMargin, assetTurnover, leverage, roe }) {
  const t = useT();
  const { locale } = useLanguage();
  const id = useId();
  const [picked, setPicked] = useState(null);
  if (netMargin == null && roe == null) return null;
  const fmtM = v => v != null ? `${formatNumber((v * 100), 2, locale)}%` : '—';
  const fmtX = v => v != null ? `${formatNumber(v, 2, locale)}x` : '—';
  const boxes = [
    {
      label: t('ks_net_margin'),
      value: fmtM(netMargin),
      color: 'var(--up)',
      tooltip: t('ks_net_margin_tip'),
    },
    {
      label: t('ks_asset_turnover'),
      value: fmtX(assetTurnover),
      color: 'var(--accent)',
      tooltip: t('ks_asset_turnover_tip'),
    },
    {
      label: t('ks_leverage'),
      value: fmtX(leverage),
      color: 'var(--warn)',
      tooltip: t('ks_leverage_tip'),
    },
  ];
  return (
    <Section wide title={t('ks_dupont')} info={t('ks_dupont_info')}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 6 }}>
        {boxes.map((box, i) => (
          <React.Fragment key={i}>
            <div style={{ flex: 1, background: 'var(--panel-2)', borderRadius: 8, padding: '7px 6px', textAlign: 'center' }}>
              <div style={{ fontSize: 11.5, color: 'var(--text-faint)', marginBottom: 3, lineHeight: 1.2 }}>{box.label}</div>
              <ExplainButton id={id} open={picked === i} onToggle={() => setPicked(picked === i ? null : i)}
                style={{ fontSize: 13, fontWeight: 700, color: box.color, fontFamily: 'var(--font-mono)', borderBottom: '1px dashed var(--border-strong)', paddingBottom: 1 }}>
                {box.value}
              </ExplainButton>
            </div>
            <span style={{ fontSize: 14, color: 'var(--text-faint)', flexShrink: 0, userSelect: 'none' }}>{i < boxes.length - 1 ? '×' : '='}</span>
          </React.Fragment>
        ))}
        <div style={{
          flex: 1, background: 'var(--up-soft)', border: '1px solid color-mix(in srgb, var(--up) 22%, transparent)',
          borderRadius: 8, padding: '7px 6px', textAlign: 'center',
        }}>
          <div style={{ fontSize: 11.5, color: 'var(--text-faint)', marginBottom: 3 }}>ROE</div>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--up)', fontFamily: 'var(--font-mono)' }}>
            {roe != null ? `${formatNumber(roe, 2, locale)}%` : '—'}
          </div>
        </div>
      </div>
      {picked != null && <Explanation id={id} text={boxes[picked].tooltip} />}
      <div style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>{t('ks_dupont_title')}</div>
    </Section>
  );
}

// Podpis pod wyceną: sam zysk liczy się też zwykłej spółce, której źródło nie podaje wolnej gotówki.
export const dcfNoteKey = raw => (raw?.dcfBasis !== 'ni' ? 'ks_dcf_note' : 'ks_dcf_note_nofcf');

// Kurs w przedziale wyceny: model nie mówi, czy akcja jest tania, czy droga — bez koloru.
export const dcfColor = (price, raw) => (price < (raw.dcfLow ?? raw.dcfFairValue) ? 'var(--up)' : price > (raw.dcfHigh ?? raw.dcfFairValue) ? 'var(--down)' : 'var(--text)');

// ─── Valuation Gauge ─────────────────────────────────────────────────────────
// Założenia wyceny z liczbami tej spółki. Wzór i stałe: server.py, _dcf_valuation.
function DcfExplained({ raw }) {
  const t = useT();
  const { locale } = useLanguage();
  const id = useId();
  const [open, setOpen] = useState(false);
  const both = raw.dcfBasis !== 'ni';
  const { avgNetIncome: ni, avgFcf: fcf, sharesOutstanding: shares, dcfGrowth: g } = raw;
  const fill = (key, values) => Object.entries(values).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, v), t(key));
  const steps = [
    t('ks_dcf_what'),
    ni != null && shares > 0 && fill(both ? 'ks_dcf_step_base' : 'ks_dcf_step_base_ni', {
      ni: fmtLarge(ni, locale), fcf: fmtLarge(fcf, locale), base: fmtLarge(both ? (ni + fcf) / 2 : ni, locale),
      share: fmt((both ? (ni + fcf) / 2 : ni) / shares, { locale }), ccy: raw.currency ?? '', period: t(raw.avgFullYears ? 'ks_dcf_avg_years' : 'ks_dcf_avg_mixed'),
    }),
    g != null && fill('ks_dcf_step_growth', { g: formatNumber(g * 100, 1, locale) }),
    t('ks_dcf_step_rate'), t('ks_dcf_step_after'), t('ks_dcf_step_range'), t('ks_dcf_step_limits'), t('ks_dcf_step_source'),
  ].filter(Boolean);
  return (
    <div style={{ padding: '7px 0' }}>
      <ExplainButton id={id} open={open} onToggle={() => setOpen(o => !o)} style={DASHED}>{t('ks_dcf_how')}</ExplainButton>
      {open && <Explanation id={id} text={steps.join('\n\n')} />}
    </div>
  );
}

function ValuationGauge({ currentPrice, dcfValue, dcfLow, dcfHigh, dcfNote, analystTarget }) {
  const t = useT();
  const { locale } = useLanguage();
  if (!currentPrice) return null;
  const vals = [currentPrice, dcfValue, dcfLow, dcfHigh, analystTarget].filter(v => v != null);
  if (vals.length < 2) return null;

  const minVal = Math.min(...vals) * 0.88;
  const maxVal = Math.max(...vals) * 1.12;
  const range  = maxVal - minVal || 1;
  const toX    = v => ((v - minVal) / range) * 100;

  const priceX  = toX(currentPrice);
  const dcfX    = dcfValue      != null ? toX(dcfValue)      : null;
  const targetX = analystTarget != null ? toX(analystTarget) : null;

  const dcfPremium = dcfValue != null ? ((currentPrice - dcfValue) / dcfValue * 100) : null;
  // Bliskie podpisy DCF i TP nachodziły na siebie — rozsuwamy je na boki.
  const near = dcfX != null && targetX != null && Math.abs(dcfX - targetX) < 24;
  const dcfShift = near ? (dcfX <= targetX ? 'translateX(-100%)' : 'translateX(0)') : 'translateX(-50%)';
  const tpShift = near ? (dcfX <= targetX ? 'translateX(0)' : 'translateX(-100%)') : 'translateX(-50%)';
  const tone = dcfColor(currentPrice, { dcfFairValue: dcfValue, dcfLow, dcfHigh });

  return (
    <div>
      <div style={{ position: 'relative', height: 6, borderRadius: 3, background: 'var(--panel-2)', margin: '26px 0 30px' }}>
        {/* Przedział wyceny (wariant pesymistyczny–optymistyczny) — jedna liczba
            sugerowała precyzję, której uproszczony DCF nie ma. */}
        {dcfLow != null && dcfHigh != null && (
          <div title={`DCF ${formatNumber(dcfLow, 2, locale)} – ${formatNumber(dcfHigh, 2, locale)}`} style={{
            position: 'absolute', top: -3, height: 12, borderRadius: 3,
            left: `${toX(dcfLow)}%`, width: `${toX(dcfHigh) - toX(dcfLow)}%`,
            background: 'color-mix(in srgb, var(--up) 14%, transparent)', border: '1px dashed color-mix(in srgb, var(--up) 45%, transparent)',
          }} />
        )}
        {dcfX != null && (
          <div style={{
            position: 'absolute', top: 0, height: '100%',
            left: `${Math.min(dcfX, priceX)}%`,
            width: `${Math.abs(priceX - dcfX)}%`,
            background: `color-mix(in srgb, ${tone} 25%, transparent)`,
            borderRadius: 2,
          }} />
        )}
        {dcfX != null && (
          <div style={{ position: 'absolute', top: '50%', left: `${dcfX}%`, transform: 'translate(-50%, -50%)', zIndex: 3 }}>
            <div style={{ width: 0, height: 0, borderLeft: '5px solid transparent', borderRight: '5px solid transparent', borderBottom: '9px solid var(--up)' }} />
            <div style={{ position: 'absolute', top: 14, left: '50%', transform: dcfShift, fontSize: 11.5, color: 'var(--up)', whiteSpace: 'nowrap', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
              DCF {dcfValue.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          </div>
        )}
        <div style={{ position: 'absolute', top: '50%', left: `${priceX}%`, transform: 'translate(-50%, -50%)', zIndex: 4 }}>
          <div style={{ width: 12, height: 12, borderRadius: '50%', background: 'var(--text)', border: '2px solid var(--panel)' }} />
          <div style={{ position: 'absolute', bottom: 14, left: '50%', transform: 'translateX(-50%)', fontSize: 11.5, color: 'var(--text)', whiteSpace: 'nowrap', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
            {currentPrice.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>
        {targetX != null && (
          <div style={{ position: 'absolute', top: '50%', left: `${targetX}%`, transform: 'translate(-50%, -50%)', zIndex: 3 }}>
            <div style={{ width: 2, height: 14, background: 'var(--warn)', marginLeft: -1 }} />
            <div style={{ position: 'absolute', top: 14, left: '50%', transform: tpShift, fontSize: 11.5, color: 'var(--warn)', whiteSpace: 'nowrap', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
              TP {analystTarget.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          </div>
        )}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, marginTop: -6 }}>
        <span style={{ color: 'var(--text-faint)' }}>{dcfValue != null && t(dcfNote)}</span>
        {dcfPremium != null && (
          <span style={{ color: tone, fontWeight: 600 }}>
            {dcfPremium < 0
              ? t('ks_discount').replace('{n}', formatNumber(dcfPremium, 1, locale))
              : t('ks_premium').replace('{n}', formatNumber(dcfPremium, 1, locale))}
          </span>
        )}
      </div>
    </div>
  );
}

// ─── Peer Comparison ─────────────────────────────────────────────────────────
const SYMBOL_NAMES = {
  'DNP.WA': 'Dino Polska',    'EUR.WA': 'Eurocash',        'CDR.WA': 'CD Projekt',
  '11B.WA': '11 bit studios', 'PLW.WA': 'PlayWay',         'ART.WA': 'Artifex Mundi',
  'PKO.WA': 'PKO BP',         'PEO.WA': 'Bank Pekao',      'MBK.WA': 'mBank',
  'EBP.WA': 'Erste Bank Polska','ING.WA': 'ING Bank Śląski','LPP.WA': 'LPP',
  'MDV.WA': 'Modivo',         'KGH.WA': 'KGHM',            'PKN.WA': 'PKN Orlen',
  'PZU.WA': 'PZU',            'ALE.WA': 'Allegro',         'OPL.WA': 'Orange Polska',
  'JSW.WA': 'JSW',            'GPW.WA': 'GPW',             'PCO.WA': 'Pepco Group',
  'BDX.WA': 'Budimex',         'DOM.WA': 'Dom Development',
  'DIA.WA': 'Diagnostyka',    'ENE.WA': 'Enel-Med',        'SNT.WA': 'Synektik',
};

// Tylko lista spółek — wskaźniki liczy serwer (/api/financials/peers).
const PEERS_BY_SYMBOL = {
  'DNP.WA': [
    { name: 'Jeronimo Martins', ticker: 'JMT.LS' },
    { name: 'Eurocash',         ticker: 'EUR.WA' },
    { name: 'Pepco Group',      ticker: 'PCO.WA' },
  ],
  'EUR.WA': [
    { name: 'Dino Polska',      ticker: 'DNP.WA' },
    { name: 'Jeronimo Martins', ticker: 'JMT.LS' },
  ],
  'CDR.WA': [
    { name: '11 bit studios',   ticker: '11B.WA' },
    { name: 'PlayWay',          ticker: 'PLW.WA' },
    { name: 'Artifex Mundi',    ticker: 'ART.WA' },
  ],
  '11B.WA': [
    { name: 'CD Projekt',       ticker: 'CDR.WA' },
    { name: 'PlayWay',          ticker: 'PLW.WA' },
    { name: 'Artifex Mundi',    ticker: 'ART.WA' },
  ],
  'PLW.WA': [
    { name: 'CD Projekt',       ticker: 'CDR.WA' },
    { name: '11 bit studios',   ticker: '11B.WA' },
    { name: 'Paradox Interac.', ticker: 'PDX.ST' },
  ],
  'ART.WA': [
    { name: 'CD Projekt',       ticker: 'CDR.WA' },
    { name: '11 bit studios',   ticker: '11B.WA' },
    { name: 'PlayWay',          ticker: 'PLW.WA' },
  ],
  'PKO.WA': [
    { name: 'Bank Pekao',       ticker: 'PEO.WA' },
    { name: 'mBank',            ticker: 'MBK.WA' },
    { name: 'ING Bank Śląski',  ticker: 'ING.WA' },
  ],
  'PEO.WA': [
    { name: 'PKO BP',           ticker: 'PKO.WA' },
    { name: 'mBank',            ticker: 'MBK.WA' },
    { name: 'Erste Bank Polska', ticker: 'EBP.WA' },
  ],
  'MBK.WA': [
    { name: 'PKO BP',           ticker: 'PKO.WA' },
    { name: 'Bank Pekao',       ticker: 'PEO.WA' },
    { name: 'ING Bank Śląski',  ticker: 'ING.WA' },
  ],
  'EBP.WA': [
    { name: 'PKO BP',           ticker: 'PKO.WA' },
    { name: 'Bank Pekao',       ticker: 'PEO.WA' },
    { name: 'mBank',            ticker: 'MBK.WA' },
  ],
  'ING.WA': [
    { name: 'PKO BP',           ticker: 'PKO.WA' },
    { name: 'Bank Pekao',       ticker: 'PEO.WA' },
    { name: 'mBank',            ticker: 'MBK.WA' },
  ],
  'LPP.WA': [
    { name: 'Modivo (CCC)',     ticker: 'MDV.WA' },
    { name: 'Inditex (Zara)',   ticker: 'ITX.MC' },
    { name: 'H&M',              ticker: 'HM-B.ST' },
  ],
  'MDV.WA': [
    { name: 'LPP',              ticker: 'LPP.WA' },
    { name: 'Inditex (Zara)',   ticker: 'ITX.MC' },
    { name: 'H&M',              ticker: 'HM-B.ST' },
  ],
  'KGH.WA': [
    { name: 'Freeport-McMoRan', ticker: 'FCX' },
    { name: 'Antofagasta',      ticker: 'ANTO.L' },
    { name: 'Boliden',          ticker: 'BOL.ST' },
  ],
  'PKN.WA': [
    { name: 'MOL Group',        ticker: 'MOL.BD' },
    { name: 'Repsol',           ticker: 'REP.MC' },
    { name: 'OMV',              ticker: 'OMV.VI' },
  ],
  'PZU.WA': [
    { name: 'Vienna Insurance', ticker: 'VIG.VI' },
    { name: 'Generali',         ticker: 'G.MI' },
    { name: 'Allianz',          ticker: 'ALV.DE' },
  ],
  'ALE.WA': [
    { name: 'InPost',           ticker: 'INPST.AS' },
    { name: 'Zalando',          ticker: 'ZAL.DE' },
    { name: 'eBay',             ticker: 'EBAY' },
  ],
  'OPL.WA': [
    { name: 'Orange S.A.',      ticker: 'ORA.PA' },
    { name: 'Deutsche Telekom', ticker: 'DTE.DE' },
    { name: 'Proximus',         ticker: 'PROX.BR' },
  ],
  'JSW.WA': [
    { name: 'Teck Resources',   ticker: 'TECK-B.TO' },
    { name: 'Coal India',       ticker: 'COALINDIA.NS' },
    { name: 'Warrior Met Coal', ticker: 'HCC' },
  ],
  'GPW.WA': [
    { name: 'Deutsche Börse',   ticker: 'DB1.DE' },
    { name: 'Euronext',         ticker: 'ENX.PA' },
    { name: 'LSE Group',        ticker: 'LSEG.L' },
  ],
  'BDX.WA': [
    { name: 'Strabag',          ticker: 'STR.VI' },
    { name: 'Porr',             ticker: 'POS.VI' },
    { name: 'Hochtief',         ticker: 'HOT.DE' },
  ],
  'DOM.WA': [
    { name: 'Atal',             ticker: '1AT.WA' },
    { name: 'Develia',          ticker: 'DVL.WA' },
  ],
  'DIA.WA': [
    { name: 'Enel-Med',         ticker: 'ENE.WA' },
    { name: 'Synektik',         ticker: 'SNT.WA' },
    { name: 'Quest Diagnostics',ticker: 'DGX' },
  ],
};

function PeerComparison({ symbol, pe, netMargin }) {
  const t = useT();
  const list = PEERS_BY_SYMBOL[symbol];
  const [data, setData] = useState(null);      // null — wczytuje się
  useEffect(() => {
    if (!list) return;
    let cancelled = false;
    setData(null);
    fetch(`/api/financials/peers?symbols=${encodeURIComponent(list.map(p => p.ticker).join(','))}`)
      .then(res => (res.ok ? res.json() : {}))
      .catch(() => ({}))
      .then(json => { if (!cancelled) setData(json); });
    return () => { cancelled = true; };
  }, [list]);
  if (!list || (pe == null && netMargin == null)) return null;
  const peers = list.map(p => ({ ...p, ...data?.[p.ticker] }));
  const none = data ? '—' : '…';

  const companyName = SYMBOL_NAMES[symbol] || symbol;
  const currentMarginPct = netMargin != null ? netMargin * 100 : 0;
  const maxMarginPct = Math.max(
    currentMarginPct,
    ...peers.map(p => p.netMargin ?? 0),
  );

  return (
    <Section wide title={t('ks_peer_title')} info={t('ks_peer_intro')}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
        <thead>
          <tr>
            <th style={{ textAlign: 'left',  color: 'var(--text-faint)', fontWeight: 500, padding: '3px 0 5px', borderBottom: '1px solid var(--border)' }}>{t('ks_company')}</th>
            <th style={{ textAlign: 'right', color: 'var(--text-faint)', fontWeight: 500, padding: '3px 8px 5px', borderBottom: '1px solid var(--border)' }}>C/Z</th>
            <th style={{ textAlign: 'right', color: 'var(--text-faint)', fontWeight: 500, padding: '3px 0 5px', borderBottom: '1px solid var(--border)' }}>{t('ks_net_margin')}</th>
          </tr>
        </thead>
        <tbody>
          <tr style={{ background: 'color-mix(in srgb, var(--up) 6%, transparent)' }}>
            <td style={{ padding: '5px 0', color: 'var(--text)', fontWeight: 600 }}>
              {companyName} <span style={{ fontSize: 11.5, color: 'var(--text-faint)', fontWeight: 400 }}>{symbol}</span>
            </td>
            <td style={{ textAlign: 'right', padding: '5px 8px', color: 'var(--text)', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
              {pe != null ? `${formatNumber(pe, 1)}x` : '—'}
            </td>
            <td style={{ textAlign: 'right', padding: '5px 0', color: 'var(--up)', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <div style={{ width: 36, height: 3, borderRadius: 2, background: 'var(--panel-2)', overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${maxMarginPct > 0 ? (currentMarginPct / maxMarginPct) * 100 : 0}%`, background: 'var(--up)', borderRadius: 2 }} />
                </div>
                {netMargin != null ? `${formatNumber(currentMarginPct, 1)}%` : '—'}
              </div>
            </td>
          </tr>
          {peers.map(p => (
            <tr key={p.ticker}>
              <td style={{ padding: '5px 0', color: 'var(--text-dim)' }}>
                {p.name} <span style={{ fontSize: 11, color: 'var(--text-faint)' }}>{p.ticker}</span>
              </td>
              <td style={{ textAlign: 'right', padding: '5px 8px', color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' }}>
                {p.pe != null ? `${formatNumber(p.pe, 1)}x` : none}
              </td>
              <td style={{ textAlign: 'right', padding: '5px 0', color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <div style={{ width: 36, height: 3, borderRadius: 2, background: 'var(--panel-2)', overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${maxMarginPct > 0 && p.netMargin != null ? (Math.max(p.netMargin, 0) / maxMarginPct) * 100 : 0}%`, background: 'var(--text-faint)', borderRadius: 2 }} />
                  </div>
                  {p.netMargin != null ? `${formatNumber(p.netMargin, 1)}%` : none}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ fontSize: 11.5, color: 'var(--text-faint)', marginTop: 5 }}>{t('ks_peers_note')}</div>
    </Section>
  );
}

// ─── Investment Checklist ─────────────────────────────────────────────────────
function CheckItem({ label, pass, value, tooltip }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const color = pass === true ? 'var(--up)' : pass === false ? 'var(--down)' : 'var(--text-faint)';
  return (
    <div style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', opacity: pass === null ? 0.38 : 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 13, color, lineHeight: 1 }}>{pass === true ? '✓' : pass === false ? '✗' : '–'}</span>
          <ExplainButton id={id} open={open} onToggle={() => setOpen(o => !o)} style={DASHED}>{label}</ExplainButton>
        </div>
        <span style={{ fontSize: 12, fontFamily: 'var(--font-mono)', color, fontWeight: 600 }}>{value ?? '—'}</span>
      </div>
      {open && <Explanation id={id} text={tooltip} />}
    </div>
  );
}

function InvestmentChecklist({ psRatio, roic, netDebtEbitda }) {
  const t = useT();
  const checks = [
    {
      label: 'C/P < 1,0',
      pass: psRatio != null ? psRatio < 1.0 : null,
      value: psRatio != null ? `${formatNumber(psRatio, 2)}x` : null,
      tooltip: t('ks_ps_tip2'),
    },
    {
      label: 'ROIC > 20%',
      pass: roic != null ? roic > 20 : null,
      value: roic != null ? `${formatNumber(roic, 1)}%` : null,
      tooltip: t('ks_roic_tip'),
    },
    {
      label: t('ks_netdebt_label'),
      pass: netDebtEbitda != null ? netDebtEbitda < 2.0 : null,
      value: netDebtEbitda != null ? `${formatNumber(netDebtEbitda, 2)}x` : null,
      tooltip: t('ks_netdebt_tip'),
    },
  ];

  const passCount = checks.filter(c => c.pass === true).length;
  const total     = checks.filter(c => c.pass !== null).length;

  return (
    <Section wide title={`${t('ks_signals')} ${total > 0 ? `(${passCount}/${total})` : ''}`} info={t('ks_signals_info')}>
      {checks.map((c, i) => <CheckItem key={i} {...c} />)}
    </Section>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────
// market: zakres 52 tygodni i dywidendy z ostatniego roku z wykresu spółki — są dla każdej
// giełdy, a Finnhub ma tylko USA (i dla NVIDII podawał dywidendę sprzed podwyżki: 0,04 zamiast 0,76 $).
export default function KeyStatsTab({ symbol, livePrice, yearChangePct, market = {} }) {
  const t = useT();
  const { locale } = useLanguage();
  const fmtL      = (val, opts = {}) => fmt(val, { ...opts, locale });
  const fmtLargeL = (val) => fmtLarge(val, locale);
  const fmtDateL  = (ts) => fmtDate(ts, locale);
  const [raw, setRaw]         = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState(false);

  useEffect(() => {
    if (!symbol) return;
    setLoading(true);
    setRaw(null);
    setLoadErr(false);
    fetch(`/api/financials/keystats?symbol=${encodeURIComponent(symbol)}`, {
      })
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then(json => setRaw(json.error ? null : json))
      .catch(() => setLoadErr(true))
      .finally(() => setLoading(false));
  }, [symbol]);

  if (loading) return (
    <div style={{ padding: '32px 20px', textAlign: 'center', fontSize: 12, color: 'var(--text-faint)' }}>{t('ks_loading')}</div>
  );

  // Kwoty z serwera są już w walucie kursu akcji (raw.currency).
  const r = ratios({
    price: livePrice, shares: raw?.sharesOutstanding, revenue: raw?.ttmRevenue, netIncome: raw?.ttmNetIncome, ebitda: raw?.ttmEbitda,
    fcf: raw?.ttmFcf, equity: raw?.equity, totalDebt: raw?.totalDebt, cash: raw?.cashAndEquivalents,
  });
  const { marketCap: liveMarketCap, ev: liveEV, pe: peRatio, ps: psRatio, evEbitda, pfcf, eps: epsTtm, fcfYield,
    netMargin, fcfMargin, roic, netDebtEbitda, roe } = r;

  // „Dla tej spółki: 132,76 ÷ 13,91” pod wyjaśnieniem wskaźnika.
  const calc = (key, a, b, large = true) => (a == null || b == null ? null : t(key)
    .replace('{a}', large ? fmtLargeL(a) : fmtL(a)).replace('{b}', large ? fmtLargeL(b) : fmtL(b)));

  // DuPont
  const assetTurnover = raw?.ttmRevenue && raw?.totalAssets > 0 ? raw.ttmRevenue / raw.totalAssets : null;
  const leverageRatio = raw?.totalAssets && raw?.equity > 0 ? raw.totalAssets / raw.equity : null;

  const gScore    = growthScore(raw?.revenueGrowthYoY);
  const pScore    = profitScore(netMargin);
  const cfScore   = cashFlowScore(fcfMargin);
  const hasHealth = gScore != null || pScore != null || cfScore != null;

  const low52  = market.low52 ?? raw?.fiftyTwoWeekLow;
  const high52 = market.high52 ?? raw?.fiftyTwoWeekHigh;
  const pct52  = livePrice != null && low52 != null && high52 != null && high52 > low52
    ? ((livePrice - low52) / (high52 - low52)) * 100 : null;

  const rec              = raw?.recommendationKey ? REC_LABEL[raw.recommendationKey.toLowerCase()] : null;
  const analystUpside    = livePrice && raw?.targetMeanPrice
    ? ((raw.targetMeanPrice - livePrice) / livePrice) * 100 : null;
  const dcfUpside = livePrice && raw?.dcfFairValue
    ? ((livePrice - raw.dcfFairValue) / raw.dcfFairValue) * 100 : null;

  const hasFundamentalValuation = analystUpside != null || dcfUpside != null || raw?.financial;
  const hasValuation    = peRatio || r.loss || psRatio || evEbitda || pfcf || raw?.forwardPE;
  const hasProfit       = epsTtm || raw?.forwardEps;
  const dividend        = market.dividend ?? raw?.dividendRate;
  const divYield        = market.dividend != null ? (livePrice > 0 ? dividend / livePrice : null) : raw?.dividendYield;
  const hasDividend     = dividend > 0 || divYield > 0;
  const has52W          = low52 != null || high52 != null;
  const hasAnalysts     = raw?.targetMeanPrice != null || rec || raw?.nextEarningsDate;
  const hasFundamentals = raw?.ttmRevenue || raw?.bookPerShare || fcfYield != null;
  const hasChecklist    = psRatio != null || roic != null || netDebtEbitda != null;
  const hasDuPont       = netMargin != null || roe != null;

  if (loadErr || (!hasValuation && !has52W && !hasAnalysts && !hasDividend && !hasProfit && !hasFundamentals)) {
    return (
      <div style={{ padding: '24px 20px', textAlign: 'center', fontSize: 12, color: 'var(--text-faint)' }}>
        {loadErr
          ? t('ks_source_error')
          : t('ks_no_data')}
      </div>
    );
  }

  return (
    <div className="ks-cols" style={{ padding: '12px 20px 20px' }}>
      {raw?.currency && raw?.asOf && (
        <p className="ks-section-wide mb-3 text-tiny text-faint">
          {t(raw.statementCurrency ? 'ks_basis_fx' : 'ks_basis').replace('{ccy}', raw.currency).replace('{from}', raw.statementCurrency ?? '')
            .replace('{date}', new Date(`${raw.asOf}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' }))}
        </p>
      )}

      {hasValuation && (
        <Section title={t('ks_valuation')}>
          {(peRatio != null || r.loss) && <Row label={t('ks_pe_ttm')} value={r.loss ? t('ks_loss') : fmtL(peRatio, { decimals: 1, suffix: 'x' })} tooltip={t('ks_pe_tip')} calc={calc('ks_calc_pe', livePrice, epsTtm, false)} />}
          {raw?.forwardPE > 0 && <Row label={t('ks_pe_fwd')} value={fmtL(raw.forwardPE, { decimals: 1, suffix: 'x' })} tooltip={t('ks_fpe_tip')} />}
          {psRatio        != null && <Row label={t('ks_ps')}           value={fmtL(psRatio,  { decimals: 1, suffix: 'x' })} tooltip={t('ks_ps_tip2')} calc={calc('ks_calc_ps', liveMarketCap, raw?.ttmRevenue)} />}
          {evEbitda       != null && <Row label="EV/EBITDA"     value={fmtL(evEbitda, { decimals: 1, suffix: 'x' })} tooltip={t('ks_evebitda_tip')} calc={calc('ks_calc_evebitda', liveEV, raw?.ttmEbitda)} />}
          {pfcf           != null && <Row label={t('ks_pfcf')}         value={fmtL(pfcf,     { decimals: 1, suffix: 'x' })} tooltip={t('ks_pfcf_tip')} calc={calc('ks_calc_pfcf', liveMarketCap, raw?.ttmFcf)} />}
          {fcfYield       != null && <Row label="FCF Yield"     value={fmtL(fcfYield, { decimals: 2, suffix: '%' })} color={fcfYield > 0 ? 'var(--up)' : 'var(--down)'} tooltip={t('ks_fcfyield_tip')} calc={calc('ks_calc_fcfyield', raw?.ttmFcf, liveMarketCap)} />}
          {r.pb != null && <Row label={t('ks_pb')}  value={fmtL(r.pb, { decimals: 2, suffix: 'x' })} tooltip={t('ks_pb_tip')} calc={calc('ks_calc_pb', livePrice, raw?.bookPerShare, false)} />}
          {raw?.pegRatio    != null && <Row label="PEG"          value={fmtL(raw.pegRatio,    { decimals: 2 })} tooltip={t('ks_peg_tip')} />}
          {liveMarketCap    != null && <Row label={t('ks_mcap')} value={fmtLargeL(liveMarketCap)} tooltip={t('ks_mcap_tip')} />}
          {liveEV           != null && <Row label="EV"           value={fmtLargeL(liveEV)} tooltip={t('ks_ev_tip')} calc={calc('ks_calc_ev', liveMarketCap, r.netDebt)} />}
          {(raw?.epsRevisionsUp30d != null || raw?.epsRevisionsDown30d != null) && (
            <Row
              label={t('ks_eps_rev')}
              value={`↑${raw.epsRevisionsUp30d ?? 0} ↓${raw.epsRevisionsDown30d ?? 0}`}
              color={(raw.epsRevisionsUp30d ?? 0) > (raw.epsRevisionsDown30d ?? 0) ? 'var(--up)' : (raw.epsRevisionsDown30d ?? 0) > (raw.epsRevisionsUp30d ?? 0) ? 'var(--down)' : undefined}
              tooltip={t('ks_revisions_tip')}
            />
          )}
          {raw?.forwardRevenueEstimate != null && (
            <Row label={t('ks_rev_forecast')} value={fmtLargeL(raw.forwardRevenueEstimate)} />
          )}
        </Section>
      )}

      {hasFundamentals && (
        <Section title={t('ks_fundamentals')}>
          {raw?.ttmRevenue != null && (
            <Row
              label={raw?.revenueGrowthYoY != null
                ? `${t('ks_revenue_ttm')} (${raw.revenueGrowthYoY >= 0 ? '+' : ''}${formatNumber((raw.revenueGrowthYoY * 100), 1, locale)}% ${t(raw.growthOfQuarter ? 'ks_yoy_quarter' : 'ks_yoy')})`
                : t('ks_revenue_ttm')}
              value={fmtLargeL(raw.ttmRevenue)}
              color={raw?.revenueGrowthYoY != null ? (raw.revenueGrowthYoY >= 0 ? 'var(--up)' : 'var(--down)') : undefined}
              tooltip={t('ks_revenue_tip')}
            />
          )}
          {raw?.bookPerShare != null && <Row label={t('ks_book_per_share')} value={fmtL(raw.bookPerShare, { decimals: 2 })} tooltip={t('ks_book_tip')} calc={calc('ks_calc_book', raw?.equity, raw?.sharesOutstanding)} />}
          {netMargin != null && <Row label={t('ks_net_margin')} value={fmtL(netMargin * 100, { decimals: 1, suffix: '%' })} color={netMargin > 0 ? 'var(--up)' : 'var(--down)'} tooltip={t('ks_netmargin_tip2')} calc={calc('ks_calc_netmargin', raw?.ttmNetIncome, raw?.ttmRevenue)} />}
        </Section>
      )}

      {(hasProfit || raw?.beta != null || yearChangePct != null) && (
        <Section title={t('ks_profit_risk')}>
          {epsTtm          != null && <Row label="EPS (TTM)"     value={fmtL(epsTtm, { decimals: 2 })} tooltip={t('ks_eps_tip')} calc={calc('ks_calc_eps', raw?.ttmNetIncome, raw?.sharesOutstanding)} />}
          {raw?.forwardEps != null && <Row label="EPS (forward)" value={fmtL(raw.forwardEps, { decimals: 2 })} tooltip={t('ks_feps_tip')} />}
          {raw?.beta       != null && <Row label="Beta"          value={fmtL(raw.beta, { decimals: 2 })} tooltip={t('ks_beta_tip')} />}
          {yearChangePct   != null && (
            <Row
              label={t('ks_change_1y')}
              value={`${yearChangePct >= 0 ? '+' : ''}${formatNumber(yearChangePct, 1, locale)}%`}
              color={yearChangePct >= 0 ? 'var(--up)' : 'var(--down)'}
            />
          )}
        </Section>
      )}

      {hasDividend && (
        <Section title={t('ks_dividend')}>
          <Row label={t('ks_div_yield')} value={divYield != null ? fmtL(divYield, { percent: true, suffix: '%' }) : '—'} tooltip={t('ks_divyield_tip')} />
          {dividend != null && <Row label="DPS" value={fmtL(dividend)} tooltip={t('ks_dps_tip')} />}
          {raw?.payoutRatio != null && (
            <Row
              label="Payout Ratio"
              value={`${formatNumber((raw.payoutRatio * 100), 0, locale)}%`}
              color={raw.payoutRatio > 1 ? 'var(--down)' : raw.payoutRatio > 0.7 ? 'var(--warn)' : 'var(--up)'}
              tooltip={t('ks_payout_tip')}
            />
          )}
          {raw?.exDividendDate && (
            <Row
              label={t('ks_ex_div')}
              value={new Date(raw.exDividendDate).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' })}
              tooltip={t('ks_exdate_tip')}
            />
          )}
          {raw?.dividendGrowthStreak != null && (
            <Row
              label={t('ks_div_growth')}
              value={String(raw.dividendGrowthStreak)}
              color={raw.dividendGrowthStreak >= 5 ? 'var(--up)' : raw.dividendGrowthStreak >= 1 ? 'var(--warn)' : undefined}
            />
          )}
        </Section>
      )}

      {has52W && (
        <Section title={t('ks_52w')}>
          <Row label="Min"  value={fmtL(low52,  { decimals: 2 })} />
          <Row label={t('ks_max')} value={fmtL(high52, { decimals: 2 })} />
          {pct52 != null && (
            <div style={{ marginTop: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>{fmtL(low52, { decimals: 2 })}</span>
                <span style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>{fmtL(high52, { decimals: 2 })}</span>
              </div>
              <div style={{ height: 4, borderRadius: 2, background: 'var(--panel-2)', overflow: 'hidden' }}>
                <div style={{ height: '100%', width: `${Math.min(100, Math.max(0, pct52))}%`, background: 'var(--accent)', borderRadius: 2 }} />
              </div>
              <div style={{ textAlign: 'center', fontSize: 11.5, color: 'var(--text-dim)', marginTop: 4 }}>
                {t('ks_52w_pos').replace('{n}', formatNumber(pct52, 0, locale))}
              </div>
            </div>
          )}
        </Section>
      )}

      {hasAnalysts && (
        <Section title={t('ks_analysts_section')}>
          {raw.targetMeanPrice != null && <Row label={t('ks_target_avg')} value={fmtL(raw.targetMeanPrice, { decimals: 2 })} tooltip={t('ks_target_tip')} />}
          {raw.targetLowPrice  != null && raw.targetHighPrice != null && (
            <Row label={t('ks_target_range')} value={`${fmtL(raw.targetLowPrice, { decimals: 2 })} – ${fmtL(raw.targetHighPrice, { decimals: 2 })}`} />
          )}
          {raw.numberOfAnalystOpinions != null && <Row label={t('ks_analysts')} value={String(raw.numberOfAnalystOpinions)} />}
          {rec && <Row label={t('ks_recommendation')} value={t(rec[0])} color={rec[1]} />}
          {raw.nextEarningsDate != null && <Row label={t('ks_next_earnings')} value={fmtDateL(raw.nextEarningsDate)} />}
        </Section>
      )}

      {hasFundamentalValuation && (
        <Section wide title={t('ks_fair_value')}>
          <ValuationGauge
            currentPrice={livePrice}
            dcfValue={raw?.dcfFairValue}
            dcfLow={raw?.dcfLow}
            dcfHigh={raw?.dcfHigh}
            dcfNote={dcfNoteKey(raw)}
            analystTarget={raw?.targetMeanPrice}
          />
          {analystUpside != null && (
            <Row
              label={t('ks_analyst_target')}
              value={`${fmtL(raw.targetMeanPrice, { decimals: 2 })}  ${analystUpside >= 0 ? '+' : ''}${formatNumber(analystUpside, 1, locale)}% ${analystUpside >= 0 ? '▲' : '▼'}`}
              color={analystUpside >= 0 ? 'var(--up)' : 'var(--down)'}
            />
          )}
          {dcfUpside != null && (
            <Row
              label={t('ks_dcf_value')}
              value={raw.dcfLow != null
                ? `${fmtL(raw.dcfFairValue, { decimals: 2 })} (${fmtL(raw.dcfLow, { decimals: 0 })}–${fmtL(raw.dcfHigh, { decimals: 0 })})`
                : fmtL(raw.dcfFairValue, { decimals: 2 })}
              color={dcfColor(livePrice, raw)}
            />
          )}
          {dcfUpside != null && <DcfExplained raw={raw} />}
          {raw?.financial && <p className="mt-2 text-tiny text-faint">{t('ks_dcf_financial')}</p>}
        </Section>
      )}

      <PeerComparison symbol={symbol} pe={peRatio} netMargin={netMargin} />

      {hasChecklist && (
        <InvestmentChecklist psRatio={psRatio} roic={roic} netDebtEbitda={netDebtEbitda} />
      )}

      {hasDuPont && (
        <DuPontAnalysis
          netMargin={netMargin}
          assetTurnover={assetTurnover}
          leverage={leverageRatio}
          roe={roe}
        />
      )}

      {hasHealth && (
        <Section wide title={t('ks_fin_health')} info={t('ks_health_info')}>
          {gScore  != null && <HealthBar label={t('ks_growth')}        score={gScore} />}
          {pScore  != null && <HealthBar label={t('ks_profitability')}    score={pScore}  />}
          {cfScore != null && <HealthBar label={t('ks_fcf_flows')} score={cfScore} />}
        </Section>
      )}

    </div>
  );
}
