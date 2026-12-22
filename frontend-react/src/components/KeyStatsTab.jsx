import { formatNumber, formatLarge } from '../utils/format.js';
import React, { useState, useEffect } from 'react';
import { useLanguage, useT } from '../context/LanguageContext';
import { useIsMobile } from '../hooks/useIsMobile.js';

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

// Hardcoded per-symbol overrides for metrics unavailable via keystats API
const HARDCODED_METRICS = {
  'DNP.WA': {
    roic:          20.2,
    netDebtEbitda:  0.8,
    roe:           30.0,
    assetTurnover:  2.8,
    leverageRatio:  2.2,
  },
};

const GROWTH_DRIVERS = {
  'DNP.WA': {
    openings:     'ks_openings_dnp',
    reinvestment: '~100% OCF',
  },
};

const COMPOUNDER_TOOLTIP_KEY = 'ks_compounder_tooltip';

// ─── Tooltip ─────────────────────────────────────────────────────────────────
function Tooltip({ text, children }) {
  const [show, setShow] = useState(false);
  return (
    <span
      style={{ position: 'relative', cursor: 'help', display: 'inline-flex', alignItems: 'center' }}
      onMouseEnter={() => setShow(true)}
      onMouseLeave={() => setShow(false)}
    >
      {children}
      {show && (
        <div style={{
          position: 'absolute', bottom: 'calc(100% + 6px)', left: 0,
          background: 'var(--panel-2)', color: 'var(--text-dim)',
          fontSize: 11.5, lineHeight: 1.5, padding: '6px 10px', borderRadius: 6,
          width: 220, zIndex: 200, border: '1px solid var(--border-strong)',
          boxShadow: 'var(--shadow-pop)', pointerEvents: 'none',
        }}>
          {text}
        </div>
      )}
    </span>
  );
}

// ─── Row ─────────────────────────────────────────────────────────────────────
function Row({ label, value, color, tooltip }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 0', borderBottom: '1px solid var(--border)' }}>
      {tooltip
        ? <Tooltip text={tooltip}><span style={{ fontSize: 12, color: 'var(--text-dim)', borderBottom: '1px dashed var(--border-strong)', paddingBottom: 1 }}>{label}</span></Tooltip>
        : <span style={{ fontSize: 12, color: 'var(--text-dim)' }}>{label}</span>
      }
      <span style={{ fontSize: 12, fontWeight: 600, color: color || 'var(--text)', fontFamily: 'var(--font-mono)' }}>{value}</span>
    </div>
  );
}

// ─── Section ─────────────────────────────────────────────────────────────────
// wide — sekcja z własną siatką albo wykresem: zajmuje obie kolumny.
function Section({ title, children, wide = false }) {
  return (
    <div className={wide ? 'ks-section ks-section-wide' : 'ks-section'} style={{ marginBottom: 18 }}>
      <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-faint)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 4 }}>
        {title}
      </div>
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

function HealthBar({ label, score, tooltip }) {
  const color = scoreColor(score);
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
        <span style={{ fontSize: 12, color: 'var(--text-dim)', display: 'flex', alignItems: 'center', gap: 4 }}>
          {label}
          {tooltip && (
            <Tooltip text={tooltip}>
              <span style={{ fontSize: 11.5, color: 'var(--text-faint)', lineHeight: 1 }}>ⓘ</span>
            </Tooltip>
          )}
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

// ─── Growth Drivers ───────────────────────────────────────────────────────────
function GrowthDrivers({ symbol, roic }) {
  const t = useT();
  const isMobile = useIsMobile();
  const drivers = GROWTH_DRIVERS[symbol];
  if (!drivers) return null;
  const items = [
    { label: t('ks_openings_label'),   value: drivers.openings },
    { label: 'Stopa reinwestycji', value: drivers.reinvestment },
    { label: 'ROIC',               value: roic != null ? `${formatNumber(roic, 1)}%` : '—', highlight: true },
  ];
  return (
    <Section wide title={t('ks_growth_dynamics')}>
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(3, 1fr)', gap: 6 }}>
        {items.map(({ label, value, highlight }) => (
          <div key={label} style={{ background: 'var(--panel-2)', borderRadius: 8, padding: '8px 10px' }}>
            <div style={{ fontSize: 11.5, color: 'var(--text-faint)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{label}</div>
            <div style={{ fontSize: 13, fontWeight: 700, color: highlight ? 'var(--up)' : 'var(--text)', fontFamily: 'var(--font-mono)' }}>{value}</div>
          </div>
        ))}
      </div>
    </Section>
  );
}

// ─── DuPont Analysis ─────────────────────────────────────────────────────────
function DuPontAnalysis({ netMargin, assetTurnover, leverage, roe }) {
  const t = useT();
  if (netMargin == null && roe == null) return null;
  const fmtM = v => v != null ? `${formatNumber((v * 100), 1)}%` : '—';
  const fmtX = v => v != null ? `${formatNumber(v, 1)}x` : '—';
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
    <Section wide title={t('ks_dupont')}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 6 }}>
        {boxes.map((box, i) => (
          <React.Fragment key={i}>
            <div style={{ flex: 1, background: 'var(--panel-2)', borderRadius: 8, padding: '7px 6px', textAlign: 'center' }}>
              <div style={{ fontSize: 11.5, color: 'var(--text-faint)', marginBottom: 3, lineHeight: 1.2 }}>{box.label}</div>
              <Tooltip text={box.tooltip}>
                <span style={{ fontSize: 13, fontWeight: 700, color: box.color, fontFamily: 'var(--font-mono)', borderBottom: '1px dashed var(--border-strong)', paddingBottom: 1, cursor: 'help' }}>
                  {box.value}
                </span>
              </Tooltip>
            </div>
            <span style={{ fontSize: 14, color: 'var(--text-faint)', flexShrink: 0, userSelect: 'none' }}>×</span>
          </React.Fragment>
        ))}
        <span style={{ fontSize: 14, color: 'var(--text-faint)', flexShrink: 0, userSelect: 'none' }}>=</span>
        <div style={{
          flex: 1, background: 'var(--up-soft)', border: '1px solid color-mix(in srgb, var(--up) 22%, transparent)',
          borderRadius: 8, padding: '7px 6px', textAlign: 'center',
        }}>
          <div style={{ fontSize: 11.5, color: 'var(--text-faint)', marginBottom: 3 }}>ROE</div>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--up)', fontFamily: 'var(--font-mono)' }}>
            {roe != null ? `${formatNumber(roe, 1)}%` : '—'}
          </div>
        </div>
      </div>
      <div style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>{t('ks_dupont_title')}</div>
    </Section>
  );
}

// ─── Valuation Gauge ─────────────────────────────────────────────────────────
function ValuationGauge({ currentPrice, dcfValue, dcfLow, dcfHigh, dcfBasis, analystTarget }) {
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
  const isUndervalued = dcfPremium != null && dcfPremium < 0;

  return (
    <div>
      <div style={{ position: 'relative', height: 6, borderRadius: 3, background: 'var(--panel-2)', margin: '26px 0 30px' }}>
        {/* Przedział wyceny (wariant pesymistyczny–optymistyczny) — jedna liczba
            sugerowała precyzję, której uproszczony DCF nie ma. */}
        {dcfLow != null && dcfHigh != null && (
          <div title={`DCF ${dcfLow.toFixed(2)} – ${dcfHigh.toFixed(2)}`} style={{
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
            background: isUndervalued ? 'color-mix(in srgb, var(--up) 25%, transparent)' : 'var(--down-soft)',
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
        <span style={{ color: 'var(--text-faint)' }}>{t(dcfBasis === 'ni' ? 'ks_dcf_note_ni' : 'ks_dcf_note')}</span>
        {dcfPremium != null && (
          <span style={{ color: isUndervalued ? 'var(--up)' : 'var(--down)', fontWeight: 600 }}>
            {dcfPremium < 0
              ? `Dyskonto: ${formatNumber(dcfPremium, 1, locale)}%`
              : `Premia rynkowa: +${formatNumber(dcfPremium, 1, locale)}%`}
          </span>
        )}
      </div>
    </div>
  );
}

// ─── Peer Comparison ─────────────────────────────────────────────────────────
const SYMBOL_NAMES = {
  'DNP.WA': 'Dino Polska',    'EUR.WA': 'Eurocash',        'CDR.WA': 'CD Projekt',
  '11B.WA': '11 bit studios', 'PLW.WA': 'PlayWay',         'ATG.WA': 'Artifex Mundi',
  'PKO.WA': 'PKO BP',         'PEO.WA': 'Bank Pekao',      'MBK.WA': 'mBank',
  'SPL.WA': 'Santander Polska','ING.WA': 'ING Bank Śląski','LPP.WA': 'LPP',
  'CCC.WA': 'CCC',            'KGH.WA': 'KGHM',            'PKN.WA': 'PKN Orlen',
  'PZU.WA': 'PZU',            'ALE.WA': 'Allegro',         'OPL.WA': 'Orange Polska',
  'JSW.WA': 'JSW',            'GPW.WA': 'GPW',             'PCO.WA': 'Pepco Group',
  'EMP.WA': 'Emperia Holding','BDX.WA': 'Budimex',         'DOM.WA': 'Dom Development',
  'DIA.WA': 'Diagnostyka',    'ENE.WA': 'Enel-Med',        'SNT.WA': 'Synektik',
};

const PEERS_BY_SYMBOL = {
  'DNP.WA': [
    { name: 'Jeronimo Martins', ticker: 'JMT.LS',  pe: 17.2, netMargin: 2.1 },
    { name: 'Eurocash',         ticker: 'EUR.WA',  pe: 11.8, netMargin: 0.7 },
    { name: 'Pepco Group',      ticker: 'PCO.WA',  pe: 18.5, netMargin: 1.9 },
  ],
  'EUR.WA': [
    { name: 'Dino Polska',      ticker: 'DNP.WA',  pe: 22.1, netMargin: 4.2 },
    { name: 'Jeronimo Martins', ticker: 'JMT.LS',  pe: 17.2, netMargin: 2.1 },
    { name: 'Emperia Holding',  ticker: 'EMP.WA',  pe: 12.4, netMargin: 1.3 },
  ],
  'CDR.WA': [
    { name: '11 bit studios',   ticker: '11B.WA',  pe: 33.5, netMargin: 28.4 },
    { name: 'PlayWay',          ticker: 'PLW.WA',  pe: 21.8, netMargin: 41.2 },
    { name: 'Artifex Mundi',    ticker: 'ATG.WA',  pe: 17.2, netMargin: 22.8 },
  ],
  '11B.WA': [
    { name: 'CD Projekt',       ticker: 'CDR.WA',  pe: 39.2, netMargin: 18.1 },
    { name: 'PlayWay',          ticker: 'PLW.WA',  pe: 21.8, netMargin: 41.2 },
    { name: 'Artifex Mundi',    ticker: 'ATG.WA',  pe: 17.2, netMargin: 22.8 },
  ],
  'PLW.WA': [
    { name: 'CD Projekt',       ticker: 'CDR.WA',  pe: 39.2, netMargin: 18.1 },
    { name: '11 bit studios',   ticker: '11B.WA',  pe: 33.5, netMargin: 28.4 },
    { name: 'Paradox Interac.', ticker: 'PDX.ST',  pe: 28.4, netMargin: 31.2 },
  ],
  'ATG.WA': [
    { name: 'CD Projekt',       ticker: 'CDR.WA',  pe: 39.2, netMargin: 18.1 },
    { name: '11 bit studios',   ticker: '11B.WA',  pe: 33.5, netMargin: 28.4 },
    { name: 'PlayWay',          ticker: 'PLW.WA',  pe: 21.8, netMargin: 41.2 },
  ],
  'PKO.WA': [
    { name: 'Bank Pekao',       ticker: 'PEO.WA',  pe: 9.1,  netMargin: 33.4 },
    { name: 'mBank',            ticker: 'MBK.WA',  pe: 7.8,  netMargin: 28.6 },
    { name: 'ING Bank Śląski',  ticker: 'ING.WA',  pe: 8.8,  netMargin: 30.1 },
  ],
  'PEO.WA': [
    { name: 'PKO BP',           ticker: 'PKO.WA',  pe: 7.3,  netMargin: 36.2 },
    { name: 'mBank',            ticker: 'MBK.WA',  pe: 7.8,  netMargin: 28.6 },
    { name: 'Santander Polska', ticker: 'SPL.WA',  pe: 8.4,  netMargin: 31.5 },
  ],
  'MBK.WA': [
    { name: 'PKO BP',           ticker: 'PKO.WA',  pe: 7.3,  netMargin: 36.2 },
    { name: 'Bank Pekao',       ticker: 'PEO.WA',  pe: 9.1,  netMargin: 33.4 },
    { name: 'ING Bank Śląski',  ticker: 'ING.WA',  pe: 8.8,  netMargin: 30.1 },
  ],
  'SPL.WA': [
    { name: 'PKO BP',           ticker: 'PKO.WA',  pe: 7.3,  netMargin: 36.2 },
    { name: 'Bank Pekao',       ticker: 'PEO.WA',  pe: 9.1,  netMargin: 33.4 },
    { name: 'mBank',            ticker: 'MBK.WA',  pe: 7.8,  netMargin: 28.6 },
  ],
  'ING.WA': [
    { name: 'PKO BP',           ticker: 'PKO.WA',  pe: 7.3,  netMargin: 36.2 },
    { name: 'Bank Pekao',       ticker: 'PEO.WA',  pe: 9.1,  netMargin: 33.4 },
    { name: 'mBank',            ticker: 'MBK.WA',  pe: 7.8,  netMargin: 28.6 },
  ],
  'LPP.WA': [
    { name: 'CCC',              ticker: 'CCC.WA',  pe: 24.8, netMargin: 3.8 },
    { name: 'Inditex (Zara)',   ticker: 'ITX.MC',  pe: 23.4, netMargin: 13.7 },
    { name: 'H&M',              ticker: 'HM-B.ST', pe: 17.8, netMargin: 4.6 },
  ],
  'CCC.WA': [
    { name: 'LPP',              ticker: 'LPP.WA',  pe: 31.4, netMargin: 8.2 },
    { name: 'Inditex (Zara)',   ticker: 'ITX.MC',  pe: 23.4, netMargin: 13.7 },
    { name: 'H&M',              ticker: 'HM-B.ST', pe: 17.8, netMargin: 4.6 },
  ],
  'KGH.WA': [
    { name: 'Freeport-McMoRan', ticker: 'FCX',     pe: 17.5, netMargin: 13.8 },
    { name: 'Antofagasta',      ticker: 'ANTO.L',  pe: 14.9, netMargin: 22.4 },
    { name: 'Boliden',          ticker: 'BOL.ST',  pe: 13.2, netMargin: 10.8 },
  ],
  'PKN.WA': [
    { name: 'MOL Group',        ticker: 'MOL.BD',  pe: 6.1,  netMargin: 3.9 },
    { name: 'Repsol',           ticker: 'REP.MC',  pe: 5.8,  netMargin: 3.6 },
    { name: 'OMV',              ticker: 'OMV.VI',  pe: 8.2,  netMargin: 4.1 },
  ],
  'PZU.WA': [
    { name: 'Vienna Insurance', ticker: 'VIG.VI',  pe: 10.8, netMargin: 6.2 },
    { name: 'Generali',         ticker: 'G.MI',    pe: 11.5, netMargin: 7.1 },
    { name: 'Allianz',          ticker: 'ALV.DE',  pe: 12.8, netMargin: 8.4 },
  ],
  'ALE.WA': [
    { name: 'InPost',           ticker: 'INPST.AS', pe: 33.8, netMargin: 11.7 },
    { name: 'Zalando',          ticker: 'ZAL.DE',  pe: 28.4, netMargin: 2.1 },
    { name: 'eBay',             ticker: 'EBAY',    pe: 13.2, netMargin: 22.4 },
  ],
  'OPL.WA': [
    { name: 'Orange S.A.',      ticker: 'ORA.PA',  pe: 12.4, netMargin: 5.8 },
    { name: 'Deutsche Telekom', ticker: 'DTE.DE',  pe: 13.8, netMargin: 7.2 },
    { name: 'Proximus',         ticker: 'PROX.BR', pe: 11.2, netMargin: 8.9 },
  ],
  'JSW.WA': [
    { name: 'Teck Resources',   ticker: 'TECK-B.TO', pe: 18.4, netMargin: 16.2 },
    { name: 'Coal India',       ticker: 'COALINDIA.NS', pe: 9.2, netMargin: 21.8 },
    { name: 'Warrior Met Coal', ticker: 'HCC',     pe: 7.8,  netMargin: 22.4 },
  ],
  'GPW.WA': [
    { name: 'Deutsche Börse',   ticker: 'DB1.DE',  pe: 22.4, netMargin: 28.6 },
    { name: 'Euronext',         ticker: 'ENX.PA',  pe: 18.2, netMargin: 24.1 },
    { name: 'LSE Group',        ticker: 'LSEG.L',  pe: 31.5, netMargin: 22.8 },
  ],
  'BDX.WA': [
    { name: 'Strabag',          ticker: 'STR.VI',  pe: 12.4, netMargin: 3.8 },
    { name: 'Porr',             ticker: 'POS.VI',  pe: 10.8, netMargin: 2.4 },
    { name: 'Hochtief',         ticker: 'HOT.DE',  pe: 14.2, netMargin: 2.1 },
  ],
  'DOM.WA': [
    { name: 'Matexi (priv.)',   ticker: '—',       pe: null,  netMargin: null },
    { name: 'Robyg',            ticker: 'ROB.WA',  pe: 11.4, netMargin: 12.8 },
    { name: 'Develia',          ticker: 'DVL.WA',  pe: 9.8,  netMargin: 14.2 },
  ],
  'DIA.WA': [
    { name: 'Enel-Med',         ticker: 'ENE.WA',  pe: 18.4, netMargin: 8.2 },
    { name: 'Synektik',         ticker: 'SNT.WA',  pe: 24.1, netMargin: 11.4 },
    { name: 'Quest Diagnostics',ticker: 'DGX',     pe: 14.2, netMargin: 12.3 },
  ],
};

function PeerComparison({ symbol, pe, netMargin }) {
  const t = useT();
  const [tip, setTip] = useState(false);
  const peers = PEERS_BY_SYMBOL[symbol];
  if (!peers || (pe == null && netMargin == null)) return null;

  const companyName = SYMBOL_NAMES[symbol] || symbol;
  const currentMarginPct = netMargin != null ? netMargin * 100 : 0;
  const maxMarginPct = Math.max(
    currentMarginPct,
    ...peers.map(p => p.netMargin ?? 0),
  );

  return (
    <Section wide title={
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        {t('ks_peer_title')}
        <span
          style={{ fontSize: 11.5, color: 'var(--text-faint)', cursor: 'help', position: 'relative' }}
          onMouseEnter={() => setTip(true)}
          onMouseLeave={() => setTip(false)}
        >
          ⓘ
          {tip && (
            <div style={{
              position: 'absolute', bottom: 'calc(100% + 6px)', left: 0,
              background: 'var(--panel-2)', color: 'var(--text-dim)', fontSize: 11.5, lineHeight: 1.5,
              padding: '6px 10px', borderRadius: 6, width: 240, zIndex: 200,
              border: '1px solid var(--border-strong)', boxShadow: 'var(--shadow-pop)', pointerEvents: 'none',
            }}>
              {t('ks_peer_intro')}
            </div>
          )}
        </span>
      </span>
    }>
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
                {p.pe != null ? `${formatNumber(p.pe, 1)}x` : '—'}
              </td>
              <td style={{ textAlign: 'right', padding: '5px 0', color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <div style={{ width: 36, height: 3, borderRadius: 2, background: 'var(--panel-2)', overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${maxMarginPct > 0 && p.netMargin != null ? (p.netMargin / maxMarginPct) * 100 : 0}%`, background: 'var(--text-faint)', borderRadius: 2 }} />
                  </div>
                  {p.netMargin != null ? `${formatNumber(p.netMargin, 1)}%` : '—'}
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
  const color = pass === true ? 'var(--up)' : pass === false ? 'var(--down)' : 'var(--text-faint)';
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid var(--border)', opacity: pass === null ? 0.38 : 1 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 13, color, lineHeight: 1 }}>{pass === true ? '✓' : pass === false ? '✗' : '–'}</span>
        {tooltip
          ? <Tooltip text={tooltip}><span style={{ fontSize: 12, color: 'var(--text-dim)', borderBottom: '1px dashed var(--border-strong)', paddingBottom: 1 }}>{label}</span></Tooltip>
          : <span style={{ fontSize: 12, color: 'var(--text-dim)' }}>{label}</span>
        }
      </div>
      <span style={{ fontSize: 12, fontFamily: 'var(--font-mono)', color, fontWeight: 600 }}>{value ?? '—'}</span>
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
      tooltip: t('ks_ps_tip'),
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
    <Section wide title={`${t('ks_signals')} ${total > 0 ? `(${passCount}/${total})` : ''}`}>
      {checks.map((c, i) => <CheckItem key={i} {...c} />)}
    </Section>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────
export default function KeyStatsTab({ symbol, livePrice, yearChangePct }) {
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

  const hm = HARDCODED_METRICS[symbol] ?? {};

  const shares        = raw?.sharesOutstanding ?? null;
  const liveMarketCap = livePrice && shares ? livePrice * shares : null;
  const netDebt       = (raw?.totalDebt != null && raw?.cashAndEquivalents != null)
    ? raw.totalDebt - raw.cashAndEquivalents : null;
  const liveEV        = liveMarketCap != null && netDebt != null ? liveMarketCap + netDebt : null;

  const peRatio  = liveMarketCap && raw?.ttmNetIncome  ? liveMarketCap / raw.ttmNetIncome  : null;
  const psRatio  = liveMarketCap && raw?.ttmRevenue    ? liveMarketCap / raw.ttmRevenue    : null;
  const evEbitda = liveEV        && raw?.ttmEbitda     ? liveEV        / raw.ttmEbitda     : null;
  const pfcf     = liveMarketCap && raw?.ttmFcf        ? liveMarketCap / raw.ttmFcf        : null;
  const epsTtm   = raw?.ttmNetIncome && shares         ? raw.ttmNetIncome / shares         : null;
  const fcfYield = liveMarketCap && raw?.ttmFcf        ? (raw.ttmFcf / liveMarketCap) * 100 : null;

  const netMargin = raw?.ttmNetIncome && raw?.ttmRevenue ? raw.ttmNetIncome / raw.ttmRevenue : null;
  const fcfMargin = raw?.ttmFcf       && raw?.ttmRevenue ? raw.ttmFcf       / raw.ttmRevenue : null;

  // ROIC — computed first, fall back to hardcoded
  const roicComputed = raw?.ttmNetIncome && raw?.equity != null && netDebt != null && (raw.equity + netDebt) > 0
    ? (raw.ttmNetIncome / (raw.equity + netDebt)) * 100 : null;
  const roic = roicComputed ?? hm.roic ?? null;

  // Net Debt / EBITDA — computed first, fall back to hardcoded
  const netDebtEbitdaComputed = netDebt != null && raw?.ttmEbitda && raw.ttmEbitda > 0
    ? netDebt / raw.ttmEbitda : null;
  const netDebtEbitda = netDebtEbitdaComputed ?? hm.netDebtEbitda ?? null;

  // DuPont components
  const roeComputed   = raw?.ttmNetIncome && raw?.equity && raw.equity > 0
    ? (raw.ttmNetIncome / raw.equity) * 100 : null;
  const roe           = roeComputed ?? hm.roe ?? null;
  const assetTurnover = hm.assetTurnover ?? null;
  const leverageRatio = hm.leverageRatio ?? null;

  const isCompounder = !!GROWTH_DRIVERS[symbol];

  const gScore    = growthScore(raw?.revenueGrowthYoY);
  const pScore    = profitScore(netMargin);
  const cfScore   = cashFlowScore(fcfMargin);
  const hasHealth = gScore != null || pScore != null || cfScore != null;

  const low52  = raw?.fiftyTwoWeekLow;
  const high52 = raw?.fiftyTwoWeekHigh;
  const pct52  = livePrice != null && low52 != null && high52 != null && high52 > low52
    ? ((livePrice - low52) / (high52 - low52)) * 100 : null;

  const rec              = raw?.recommendationKey ? REC_LABEL[raw.recommendationKey.toLowerCase()] : null;
  const analystUpside    = livePrice && raw?.targetMeanPrice
    ? ((raw.targetMeanPrice - livePrice) / livePrice) * 100 : null;
  const dcfUpside = livePrice && raw?.dcfFairValue
    ? ((livePrice - raw.dcfFairValue) / raw.dcfFairValue) * 100 : null;

  const hasFundamentalValuation = analystUpside != null || dcfUpside != null;
  const hasValuation    = peRatio || psRatio || evEbitda || pfcf || raw?.forwardPE;
  const hasProfit       = epsTtm || raw?.forwardEps;
  const hasDividend     = raw?.dividendYield != null || raw?.dividendRate != null;
  const has52W          = low52 != null || high52 != null;
  const hasAnalysts     = raw?.targetMeanPrice != null || rec || raw?.nextEarningsDate;
  const hasFundamentals = raw?.ttmRevenue || raw?.bookPerShare || fcfYield != null;
  const hasChecklist    = psRatio != null || roic != null || netDebtEbitda != null;
  const hasDuPont       = netMargin != null || roe != null;

  if (!hasValuation && !has52W && !hasAnalysts && !hasDividend && !hasProfit && !hasFundamentals) {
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

      {hasValuation && (
        <Section title={t('ks_valuation')}>
          {peRatio        != null && <Row label={t('ks_pe_ttm')}     value={fmtL(peRatio,  { decimals: 1, suffix: 'x' })} tooltip={t('ks_pe_tip')} />}
          {raw?.forwardPE != null && <Row label={t('ks_pe_fwd')} value={fmtL(raw.forwardPE, { decimals: 1, suffix: 'x' })} tooltip={t('ks_fpe_tip')} />}
          {psRatio        != null && <Row label={t('ks_ps')}           value={fmtL(psRatio,  { decimals: 1, suffix: 'x' })} tooltip={t('ks_ps_tip2')} />}
          {evEbitda       != null && <Row label="EV/EBITDA"     value={fmtL(evEbitda, { decimals: 1, suffix: 'x' })} tooltip={t('ks_evebitda_tip')} />}
          {pfcf           != null && <Row label={t('ks_pfcf')}         value={fmtL(pfcf,     { decimals: 1, suffix: 'x' })} tooltip={t('ks_pfcf_tip')} />}
          {fcfYield       != null && <Row label="FCF Yield"     value={fmtL(fcfYield, { decimals: 2, suffix: '%' })} color={fcfYield > 0 ? 'var(--up)' : 'var(--down)'} tooltip={t('ks_fcfyield_tip')} />}
          {raw?.priceToBook != null && <Row label={t('ks_pb')}  value={fmtL(raw.priceToBook, { decimals: 2, suffix: 'x' })} tooltip={t('ks_pb_tip')} />}
          {raw?.pegRatio    != null && <Row label="PEG"          value={fmtL(raw.pegRatio,    { decimals: 2 })} tooltip={t('ks_peg_tip')} />}
          {liveMarketCap    != null && <Row label={t('ks_mcap')} value={fmtLargeL(liveMarketCap)} />}
          {liveEV           != null && <Row label="EV"           value={fmtLargeL(liveEV)} tooltip={t('ks_ev_tip')} />}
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
                ? `Przychody TTM (${raw.revenueGrowthYoY >= 0 ? '+' : ''}${formatNumber((raw.revenueGrowthYoY * 100), 1, locale)}% r/r)`
                : 'Przychody TTM'}
              value={fmtLargeL(raw.ttmRevenue)}
              color={raw?.revenueGrowthYoY != null ? (raw.revenueGrowthYoY >= 0 ? 'var(--up)' : 'var(--down)') : undefined}
            />
          )}
          {raw?.bookPerShare != null && <Row label={t('ks_book_per_share')} value={fmtL(raw.bookPerShare, { decimals: 2 })} />}
          {netMargin != null && <Row label={t('ks_net_margin')} value={fmtL(netMargin * 100, { decimals: 1, suffix: '%' })} color={netMargin > 0 ? 'var(--up)' : 'var(--down)'} tooltip={t('ks_netmargin_tip2')} />}
        </Section>
      )}

      <GrowthDrivers symbol={symbol} roic={roic} />

      {(hasProfit || raw?.beta != null || yearChangePct != null) && (
        <Section title={t('ks_profit_risk')}>
          {epsTtm          != null && <Row label="EPS (TTM)"     value={fmtL(epsTtm, { decimals: 2 })} tooltip={t('ks_eps_tip')} />}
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
          <Row label={t('ks_div_yield')} value={raw.dividendYield != null ? fmtL(raw.dividendYield, { percent: true, suffix: '%' }) : '—'} tooltip={t('ks_divyield_tip')} />
          {raw.dividendRate != null && <Row label="DPS" value={fmtL(raw.dividendRate)} tooltip={t('ks_dps_tip')} />}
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
          {raw?.dividendGrowthStreak != null && raw?.dividendRate != null && (
            <Row
              label={t('ks_div_growth')}
              value={raw.dividendGrowthStreak > 0 ? `${raw.dividendGrowthStreak} lat` : '0 lat'}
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
                Kurs: {formatNumber(pct52, 0, locale)}% zakresu
              </div>
            </div>
          )}
        </Section>
      )}

      {hasAnalysts && (
        <Section title={t('ks_analysts_section')}>
          {raw.targetMeanPrice != null && <Row label={t('ks_target_avg')} value={fmtL(raw.targetMeanPrice, { decimals: 2 })} />}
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
            dcfBasis={raw?.dcfBasis}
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
              color={dcfUpside <= 0 ? 'var(--up)' : 'var(--down)'}
            />
          )}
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
        <Section wide title={t('ks_fin_health')}>
          {gScore  != null && <HealthBar label={t('ks_growth')}        score={gScore} />}
          {pScore  != null && <HealthBar label={t('ks_profitability')}    score={pScore}  tooltip={isCompounder ? t(COMPOUNDER_TOOLTIP_KEY) : undefined} />}
          {cfScore != null && <HealthBar label={t('ks_fcf_flows')} score={cfScore} tooltip={isCompounder ? t(COMPOUNDER_TOOLTIP_KEY) : undefined} />}
        </Section>
      )}

    </div>
  );
}
