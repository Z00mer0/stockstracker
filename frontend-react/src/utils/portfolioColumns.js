import { lsSet } from './safeStorage.js';
// frontend-react/src/utils/portfolioColumns.js

// `private: true` marks columns whose value reveals holdings, cost basis
// or P&L — hidden in privacy mode. Columns without the flag are public
// market data (current price, daily % change, fundamentals).
export const COLUMN_DEFS = [
  { key: 'qty',      tKey: 'col_qty_lbl',       fixed: true, private: true },
  { key: 'avgPrice', tKey: 'col_avg_price_lbl', private: true },
  { key: 'price',    tKey: 'col_price_lbl', tKeyShort: 'col_price_short' },
  { key: 'dailyChg', tKey: 'col_daily_chg_lbl' },
  { key: 'costPLN',  tKey: 'col_cost_pln_lbl', private: true },
  { key: 'valuePLN', tKey: 'col_value_pln_lbl', private: true },
  { key: 'plPLN',    tKey: 'col_pl_pln_lbl', private: true },
  { key: 'fxEffect', tKey: 'col_fx_effect_lbl', private: true },
  { key: 'period',   tKey: 'col_period_lbl' },
  { key: 'moic',     tKey: null, label: 'MOIC', private: true },
  { key: 'irr',      tKey: null, label: 'IRR r.', private: true },
  { key: 'pe',       tKey: null, label: 'P/E' },
  { key: 'peFwd',    tKey: null, label: 'P/E FWD' },
  { key: 'pb',       tKey: null, label: 'P/B' },
  { key: 'divYoc',   tKey: 'col_dividends_lbl', private: true },
];

export const PRIVATE_COLS = new Set(COLUMN_DEFS.filter(c => c.private).map(c => c.key));

// short: krótsza etykieta do kart na telefonie — „Cena Teraz" przy cenie
// czterocyfrowej (MELI 1696,56) ucinała się do „Cena Te…".
export function getColLabel(key, t, { short = false } = {}) {
  const def = COLUMN_DEFS.find(c => c.key === key);
  if (!def) return key;
  if (short && def.tKeyShort) return t(def.tKeyShort);
  return def.tKey ? t(def.tKey) : (def.label ?? key);
}

export const DEFAULT_COLS = [
  'qty', 'price', 'dailyChg', 'valuePLN', 'plPLN',
];

const LS_KEY = 'portfolio_col_config_v2';

export function loadColumnConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(LS_KEY));
    if (Array.isArray(saved) && saved.length > 0) return saved;
  } catch {}
  return DEFAULT_COLS;
}

export function saveColumnConfig(cols) {
  lsSet(LS_KEY, JSON.stringify(cols));
}

// Maps column key → function extracting a numeric sort value from an enriched position
export const SORT_GETTERS = {
  qty:      p => p.qty ?? 0,
  avgPrice: p => p.avgPrice ?? 0,
  price:    p => p.price ?? 0,
  dailyChg: p => p.dailyChg ?? -Infinity,
  costPLN:  p => p.costPLN ?? 0,
  valuePLN: p => p.valuePLN ?? 0,
  plPLN:    p => p.plPLN ?? -Infinity,
  fxEffect: p => p.fxEffectPLN ?? -Infinity,
  period:   p => p.periodDays ?? 0,
  moic:     p => p.moic ?? 0,
  irr:      p => p.irr ?? -Infinity,
  pe:       p => p.pe ?? Infinity,
  peFwd:    p => p.peFwd ?? Infinity,
  pb:       p => p.pb ?? Infinity,
  divYoc:   p => p.divYield ?? 0,
};
