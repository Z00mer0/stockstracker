// „Twój rok w Zyskomierzu” — podsumowanie roku w formie relacji (slajdy na cały
// ekran, przewijane stuknięciem albo same). Liczone z danych zalogowanego
// użytkownika: całe konto (wszystkie portfele) albo jeden portfel.
// Liczby: utils/yearWrapped.js. Karta do udostępnienia rysowana na canvasie.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Eye, EyeOff, Share2, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { isFundSymbol } from '../utils/funds.js';
import { usePrivacy } from '../context/PrivacyContext';
import { useLanguage, useT } from '../context/LanguageContext';
import { api } from '../hooks/useApi';
import { useHistoricalFx } from '../hooks/useHistoricalFx.js';
import { currencyLabel, currencyOf, dataUrlFor } from '../utils/portfolioView.js';
import { rebaseRows, snapshotRows } from '../utils/capital.js';
import { fetchPriceOnDate } from '../utils/priceOnDate.js';
import { pool } from '../services/dayRates.js';
import { useMarketBench } from '../hooks/useMarketBench.js';
import { localDate } from '../utils/localDate.js';
import { companyYear, yearWrapped, wrappedPersona, defaultWrappedYear } from '../utils/yearWrapped.js';

const DURATION = 7000;
// Kolory slajdów (dwie plamy w tle) — własna paleta aplikacji.
const THEMES = [
  ['#6366f1', '#22d3ee'], ['#f43f5e', '#f59e0b'], ['#10b981', '#6366f1'], ['#a855f7', '#ec4899'],
  ['#0ea5e9', '#22c55e'], ['#f59e0b', '#ef4444'], ['#14b8a6', '#a855f7'], ['#6366f1', '#f43f5e'],
];

// Dane wybranego zakresu (całe konto albo portfel) prosto z serwera — bez
// przełączania portfela w reszcie aplikacji.
function useScopeData(scope, groups) {
  const [data, setData] = useState(null);
  useEffect(() => {
    let cancelled = false;
    setData(null);
    api.get(dataUrlFor(scope, groups)).then(r => {
      if (cancelled) return;
      const d = r.data || {};
      const cap = d.snapshotsCapital ?? {}, at = key => date => d[key]?.[date] ?? null;
      const invested = at('snapshotsInvested'), fx = at('snapshotsFx'), native = at('snapshotsCapitalNative');
      setData({
        holdings: d.portfolio?.holdings ?? [],
        holdingsByPortfolio: d.holdingsByPortfolio ?? null,
        transactions: d.transactions ?? [],
        snapshots: Object.entries(d.snapshots ?? {}).map(([date, total]) => ({ date, total, capital: cap[date] ?? null, invested: invested(date), fx: fx(date), capitalNative: native(date) })),
        cash: d.cash ?? {},
      });
    }).catch(() => { if (!cancelled) setData({ holdings: [], transactions: [], snapshots: [], error: true }); });
    return () => { cancelled = true; };
  }, [scope, groups]);
  return data;
}

// Ceny spółek na początku i na końcu roku (gwiazda / rozczarowanie).
function useYearPrices(data, year) {
  const [prices, setPrices] = useState(null);
  const today = localDate();
  const start = `${year - 1}-12-31`;
  const end = `${year}-12-31` < today ? `${year}-12-31` : today;
  // Kupiona i sprzedana w tym samym roku ceny nie potrzebuje. „a”: cena z początku roku, „b”: z końca.
  const key = useMemo(() => (!data ? '' : companyYear({ ...data, holdings: data.holdingsByPortfolio ?? data.holdings, year }).filter(c => (c.start || c.end) && !c.incomplete && !isFundSymbol(c.symbol))
    .map(c => `${c.symbol}|${c.start ? 'a' : ''}${c.end ? 'b' : ''}`).join(',')), [data, year]);
  useEffect(() => {
    let cancelled = false;
    setPrices(null);
    if (!data) return undefined;
    const out = {}, get = (s, day) => fetchPriceOnDate(s, day).catch(() => null);
    pool(key.split(',').filter(Boolean), 6, async item => {
      if (cancelled) return;
      const [s, when] = item.split('|');
      const [a, b] = await Promise.all([when.includes('a') ? get(s, start) : null, when.includes('b') ? get(s, end) : null]);
      out[s] = { start: a, end: b };
    }).then(() => { if (!cancelled) setPrices(out); });
    return () => { cancelled = true; };
  }, [data, key, start, end]);
  return prices;
}

export default function YearWrapped() {
  const t = useT();
  const { locale } = useLanguage();
  const { isPrivate } = usePrivacy();
  const navigate = useNavigate();
  const { search } = useLocation();
  const { portfolios, groups, fxRates, displayName } = useApp();
  const params = new URLSearchParams(search);
  const year = Number(params.get('y')) || defaultWrappedYear(localDate());
  const [scope, setScope] = useState(params.get('p') || 'all');
  const data = useScopeData(scope, groups);
  // Kwoty i wynik w walucie portfela; całe konto w różnych walutach — w złotych.
  const currency = currencyOf(scope, portfolios, groups);
  // Do kursów z dni transakcji dochodzą kursy z początku i końca roku: po nich wyceniamy trzymane spółki.
  const fxDays = useMemo(() => {
    const list = data?.transactions ?? [], days = [`${year - 1}-12-31`, `${year}-12-31`].filter(d => d < localDate());
    return [...list, ...[...new Set(list.map(x => x.currency).filter(Boolean))].flatMap(c => days.map(date => ({ type: 'DIV', currency: c, date })))];
  }, [data, year]);
  const hist = useHistoricalFx(fxDays, currency);
  const prices = useYearPrices(data, year);
  const snapshots = useMemo(() => {
    if (!data || currency === 'PLN') return data?.snapshots;
    const cashPLN = Object.entries(data.cash ?? {}).reduce((s, [c, a]) => s + (a || 0) * (fxRates[c] ?? 1), 0);
    return rebaseRows(snapshotRows(data.snapshots, { transactions: data.transactions, fxRates, cashPLN, base: currency }).map(r => (r.capitalEstimated ? { ...r, capital: null } : r)), currency, fxRates);
  }, [data, currency, fxRates]);
  const stats = useMemo(
    () => (data ? yearWrapped({ ...data, snapshots, fxRates, hist, year, prices }) : undefined),
    [data, snapshots, fxRates, hist, year, prices],
  );
  const bench = useMarketBench(stats?.rows, { currency, snapshots: data?.snapshots, fxRates });
  const persona = stats ? wrappedPersona(stats, bench) : null;
  const [showAmounts, setShowAmounts] = useState(!isPrivate);

  const fmt = (v, d = 0) => Math.abs(v).toLocaleString(locale, { minimumFractionDigits: d, maximumFractionDigits: d });
  const money = (v, sign = true) => (showAmounts ? `${sign ? (v > 0 ? '+' : v < 0 ? '−' : '') : ''}${fmt(v / (fxRates[currency] ?? 1))} ${currencyLabel(currency)}` : '•••');
  const pct = (v, d = 1) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(v, d)}%`);
  const day = iso => new Date(`${iso}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'long' });
  const monthName = ym => new Date(`${ym}-15T12:00:00`).toLocaleDateString(locale, { month: 'long' });
  const short = s => String(s).replace(/\.WA$/, '');
  const scopeName = scope === 'all' ? t('wrp_scope_all') : portfolios.find(p => p.id === scope)?.name ?? '';

  const slides = useMemo(() => {
    if (!stats) return [];
    const s = stats;
    const out = [];
    out.push({ id: 'intro', render: () => (
      <>
        <p className="wrp-kicker">{displayName ? t('wrp_hi').replace('{name}', displayName) : t('wrp_hi_anon')}</p>
        <h2 className="wrp-big">{t('wrp_intro_title').replace('{year}', year)}</h2>
        <p className="wrp-sub">{t('wrp_intro_sub')}</p>
        {portfolios.length > 1 && (
          <div className="wrp-scope" onPointerDown={e => e.stopPropagation()} onPointerUp={e => e.stopPropagation()}>
            {[{ id: 'all', name: t('wrp_scope_all') }, ...portfolios].map(p => (
              <button key={p.id} type="button" aria-pressed={scope === p.id} onClick={() => setScope(p.id)}>{p.name}</button>
            ))}
          </div>
        )}
        <p className="wrp-hint">{t('wrp_tap_hint')}</p>
      </>
    ) });
    out.push({ id: 'activity', render: () => (
      <>
        <p className="wrp-kicker">{t('wrp_activity_kicker').replace('{year}', year)}</p>
        <h2 className="wrp-huge">{s.trades}</h2>
        <p className="wrp-unit">{t({ one: 'wrp_tx_one', few: 'wrp_tx_few' }[new Intl.PluralRules(locale).select(s.trades)] ?? 'wrp_tx_many')}</p>
        <p className="wrp-sub">{s.trades ? t('wrp_activity_split').replace('{buys}', s.buys).replace('{sells}', s.sells) : t('wrp_activity_none')}</p>
        {s.mostTraded && <p className="wrp-note">{t('wrp_most_traded').replace('{symbol}', short(s.mostTraded.symbol)).replace('{n}', s.mostTraded.count)}</p>}
        {s.busiestMonth && s.trades >= 3 && <p className="wrp-note">{t('wrp_busiest').replace('{month}', monthName(s.busiestMonth.month))}</p>}
        {s.newCompanies.length > 0 && <p className="wrp-note">{t('wrp_new_companies').replace('{n}', s.newCompanies.length)}</p>}
      </>
    ) });
    if (s.closedTrades > 0) {
      out.push({ id: 'winrate', render: () => (s.profitable === 0 ? (
        <>
          <p className="wrp-kicker">{t('wrp_zero_kicker')}</p>
          <h2 className="wrp-huge">{t('wrp_zero')}</h2>
          <p className="wrp-unit">{t('wrp_zero_unit').replace('{year}', year)}</p>
          <p className="wrp-sub">{t('wrp_zero_joke')}</p>
        </>
      ) : (
        <>
          <p className="wrp-kicker">{t('wrp_win_kicker')}</p>
          <h2 className="wrp-huge">{s.profitable}<span className="wrp-of"> / {s.closedTrades}</span></h2>
          <p className="wrp-unit">{t('wrp_win_unit')}</p>
          <p className="wrp-sub">{t(s.winRate >= 0.7 ? 'wrp_win_high' : s.winRate >= 0.5 ? 'wrp_win_mid' : 'wrp_win_low').replace('{pct}', Math.round(s.winRate * 100))}</p>
        </>
      )) });
    }
    if (s.bestTrade || s.worstTrade) {
      out.push({ id: 'trades', render: () => (
        <>
          {s.bestTrade && (
            <>
              <p className="wrp-kicker">{t('wrp_best_trade')}</p>
              <h2 className="wrp-big wrp-up">{money(s.bestTrade.plPLN)}</h2>
              <p className="wrp-sub">{short(s.bestTrade.symbol)} · {day(s.bestTrade.date)}</p>
            </>
          )}
          {s.worstTrade && (
            <div className="wrp-second">
              <p className="wrp-kicker">{t('wrp_worst_trade')}</p>
              <h3 className="wrp-mid wrp-down">{money(s.worstTrade.plPLN)}</h3>
              <p className="wrp-sub">{short(s.worstTrade.symbol)} · {day(s.worstTrade.date)}</p>
            </div>
          )}
        </>
      ) });
    }
    if (s.star || s.flop) {
      out.push({ id: 'stars', render: () => (
        <>
          {s.star && (
            <>
              <p className="wrp-kicker">{t('wrp_star').replace('{year}', year)}</p>
              <h2 className="wrp-big">{short(s.star.symbol)}</h2>
              <p className="wrp-sub wrp-up">{money(s.star.gain)}</p>
            </>
          )}
          {s.flop && (
            <div className="wrp-second">
              <p className="wrp-kicker">{t('wrp_flop')}</p>
              <h3 className="wrp-mid">{short(s.flop.symbol)}</h3>
              <p className="wrp-sub wrp-down">{money(s.flop.gain)}</p>
            </div>
          )}
          {s.skipped.length > 0 && <p className="wrp-note">{t('wrp_skipped').replace('{list}', s.skipped.slice(0, 6).map(short).join(', ') + (s.skipped.length > 6 ? ` +${s.skipped.length - 6}` : ''))}</p>}
        </>
      ) });
    }
    if (s.resultPct != null) {
      const market = Math.max(bench.sp500 ?? -Infinity, bench.wig20 ?? -Infinity);
      out.push({ id: 'result', render: () => (
        <>
          <p className="wrp-kicker">{t('wrp_result_kicker').replace('{year}', year)}</p>
          <h2 className={`wrp-huge ${s.resultPct >= 0 ? 'wrp-up' : 'wrp-down'}`}>{pct(s.resultPct)}</h2>
          <p className="wrp-unit">{showAmounts ? t('wrp_result_amount').replace('{amount}', money(s.result)) : t('wrp_result_no_flows')}</p>
          {(bench.sp500 != null || bench.wig20 != null) && (
            <p className="wrp-note">{t('wrp_market').replace('{sp}', pct(bench.sp500)).replace('{wig}', pct(bench.wig20)).replace('{cur}', currencyLabel(currency))}</p>
          )}
          {Number.isFinite(market) && <p className="wrp-sub">{t(s.resultPct > market ? 'wrp_beat' : 'wrp_lost')}</p>}
          {s.partialYear && <p className="wrp-note">{t('wrp_partial')}</p>}
        </>
      ) });
    }
    if (s.bestDay || s.worstDay) {
      out.push({ id: 'days', render: () => (
        <>
          {s.bestDay && (
            <>
              <p className="wrp-kicker">{t('wrp_best_day')}</p>
              <h2 className="wrp-big">{day(s.bestDay.date)}</h2>
              <p className="wrp-sub wrp-up">{money(s.bestDay.change)}</p>
            </>
          )}
          {s.worstDay && (
            <div className="wrp-second">
              <p className="wrp-kicker">{t('wrp_worst_day')}</p>
              <h3 className="wrp-mid">{day(s.worstDay.date)}</h3>
              <p className="wrp-sub wrp-down">{money(s.worstDay.change)}</p>
            </div>
          )}
        </>
      ) });
    }
    if (s.dividends > 0 || s.fees > 0) {
      out.push({ id: 'money', render: () => (
        <>
          {s.dividends > 0 && (
            <>
              <p className="wrp-kicker">{t('wrp_div_kicker')}</p>
              <h2 className="wrp-big wrp-up">{money(s.dividends, false)}</h2>
              <p className="wrp-sub">{t('wrp_div_sub').replace('{n}', s.divCount).replace('{symbol}', s.topPayer ? short(s.topPayer) : '—')}</p>
            </>
          )}
          {s.fees > 0 && (
            <div className="wrp-second">
              <p className="wrp-kicker">{t('wrp_fees_kicker')}</p>
              <h3 className="wrp-mid">{money(s.fees, false)}</h3>
              <p className="wrp-sub">{t('wrp_fees_joke')}</p>
            </div>
          )}
        </>
      ) });
    }
    if (persona) {
      out.push({ id: 'persona', render: () => (
        <>
          <p className="wrp-kicker">{t('wrp_persona_kicker')}</p>
          <h2 className="wrp-big wrp-persona">{t(`wrp_persona_${persona}_title`)}</h2>
          <div className="wrp-badge" aria-hidden>{PERSONA_ICON[persona]}</div>
          <p className="wrp-sub">{t(`wrp_persona_${persona}_desc`)}</p>
        </>
      ) });
    }
    out.push({ id: 'summary', render: () => (
      <SummaryCard s={s} persona={persona} year={year} scopeName={scopeName} pct={pct} money={money} t={t}
        showAmounts={showAmounts} setShowAmounts={setShowAmounts} short={short} />
    ) });
    return out;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats, persona, bench, showAmounts, scope, portfolios, locale, currency]);

  const close = () => navigate('/');
  if (data && !stats) {
    return (
      <Story slides={[{ id: 'empty', render: () => (
        <>
          <h2 className="wrp-big">{t('wrp_empty_title').replace('{year}', year)}</h2>
          <p className="wrp-sub">{t('wrp_empty_desc')}</p>
          {portfolios.length > 1 && scope !== 'all' && (
            <div className="wrp-scope" onPointerDown={e => e.stopPropagation()} onPointerUp={e => e.stopPropagation()}>
              <button type="button" onClick={() => setScope('all')}>{t('wrp_scope_all')}</button>
            </div>
          )}
        </>
      ) }]} onClose={close} t={t} />
    );
  }
  if (!stats) return <Story slides={[{ id: 'loading', render: () => <p className="wrp-sub">{t('wrp_loading')}</p> }]} onClose={close} t={t} />;
  return <Story key={scope} slides={slides} onClose={close} t={t} />;
}

const PERSONA_ICON = {
  liquidity: '🫗', hyperactive: '⚡', sniper: '🎯', dividends: '💸', diamond: '💎',
  collector: '🧩', beatmarket: '🏆', optimist: '🌱', steady: '🧭',
};

function Story({ slides, onClose, t }) {
  const [idx, setIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const down = useRef(0);
  const last = idx === slides.length - 1;
  const go = useCallback(n => { setIdx(i => Math.max(0, Math.min(slides.length - 1, i + n))); setProgress(0); }, [slides.length]);

  useEffect(() => {
    if (paused || last || slides.length < 2) return undefined;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return undefined;
    const id = setInterval(() => setProgress(p => {
      const next = p + 100 / DURATION;
      if (next >= 1) { go(1); return 0; }
      return next;
    }), 100);
    return () => clearInterval(id);
  }, [paused, last, slides.length, go, idx]);

  useEffect(() => {
    const onKey = e => {
      if (e.key === 'ArrowRight' || e.key === ' ') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, onClose]);

  const slide = slides[Math.min(idx, slides.length - 1)];
  const [c1, c2] = THEMES[idx % THEMES.length];
  // Portal do <body>: <main> ma container-type (zawiera układ), więc
  // position: fixed liczyłoby się od niego — pod nagłówkiem i nad dolnym paskiem.
  return createPortal(
    <div className="wrp" role="dialog" aria-label={t('wrp_title')} style={{ '--wrp-c1': c1, '--wrp-c2': c2 }}
      onPointerDown={e => { down.current = Date.now(); setPaused(true); e.currentTarget.dataset.x = e.clientX; }}
      onPointerUp={e => {
        setPaused(false);
        if (Date.now() - down.current > 300) return;           // przytrzymanie = pauza, nie przewijanie
        const w = e.currentTarget.clientWidth;
        go(Number(e.currentTarget.dataset.x) < w / 3 ? -1 : 1);
      }}
      onPointerCancel={() => setPaused(false)}>
      <div className="wrp-blob wrp-blob-1" aria-hidden />
      <div className="wrp-blob wrp-blob-2" aria-hidden />
      <div className="wrp-top">
        <div className="wrp-bars" aria-hidden>
          {slides.map((s, i) => (
            <span key={s.id}><i style={{ width: `${(i < idx ? 1 : i === idx ? progress : 0) * 100}%` }} /></span>
          ))}
        </div>
        <div className="wrp-head">
          <span className="wrp-brand">Zyskomierz</span>
          <button type="button" className="wrp-close" aria-label={t('wrp_close')}
            onPointerDown={e => e.stopPropagation()} onPointerUp={e => e.stopPropagation()} onClick={onClose}>
            <X size={22} />
          </button>
        </div>
      </div>
      <div key={slide.id} className="wrp-slide" aria-live="polite">{slide.render()}</div>
      {slides.length > 1 && (
        <div className="wrp-nav" onPointerDown={e => e.stopPropagation()} onPointerUp={e => e.stopPropagation()}>
          <button type="button" aria-label={t('wrp_prev')} disabled={idx === 0} onClick={() => go(-1)}><ChevronLeft size={20} /></button>
          <span>{idx + 1} / {slides.length}</span>
          <button type="button" aria-label={t('wrp_next')} disabled={last} onClick={() => go(1)}><ChevronRight size={20} /></button>
        </div>
      )}
    </div>,
    document.body,
  );
}

function SummaryCard({ s, persona, year, scopeName, pct, money, t, showAmounts, setShowAmounts, short }) {
  const [busy, setBusy] = useState(false);
  const rows = [
    [t('wrp_sum_result'), s.resultPct != null ? pct(s.resultPct) : '—'],
    [t('wrp_sum_trades'), String(s.trades)],
    [t('wrp_sum_winrate'), s.closedTrades ? `${s.profitable} / ${s.closedTrades}` : '—'],
    [t('wrp_sum_dividends'), s.dividends > 0 ? money(s.dividends, false) : '—'],
    [t('wrp_sum_star'), s.star ? `${short(s.star.symbol)}${showAmounts ? ` ${money(s.star.gain)}` : ''}` : '—'],
  ].filter(([, v]) => v !== '—');
  const personaTitle = persona ? t(`wrp_persona_${persona}_title`) : '';
  async function share() {
    setBusy(true);
    try {
      const blob = await drawShareImage({ scopeName, personaTitle, rows, title: t('wrp_share_title').replace('{year}', year), statusLabel: t('wrp_status_label') });
      const file = new File([blob], `zyskomierz-${year}.png`, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: t('wrp_share_title').replace('{year}', year) });
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = file.name;
        a.click();
        URL.revokeObjectURL(a.href);
      }
    } catch { /* anulowane udostępnienie */ } finally { setBusy(false); }
  }
  const stop = e => e.stopPropagation();
  return (
    <>
      <p className="wrp-kicker">{t('wrp_sum_kicker').replace('{year}', year)} · {scopeName}</p>
      {personaTitle && <h2 className="wrp-mid">{personaTitle}</h2>}
      <dl className="wrp-sum">
        {rows.map(([k, v]) => (
          <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>
      <div className="wrp-actions" onPointerDown={stop} onPointerUp={stop}>
        <button type="button" className="wrp-share" disabled={busy} onClick={share}><Share2 size={18} /> {t('wrp_share')}</button>
        <button type="button" className="wrp-toggle" aria-pressed={showAmounts} onClick={() => setShowAmounts(v => !v)}>
          {showAmounts ? <EyeOff size={16} /> : <Eye size={16} />} {t(showAmounts ? 'wrp_hide_amounts' : 'wrp_show_amounts')}
        </button>
      </div>
    </>
  );
}

// Obraz 1080 × 1920 do relacji / wiadomości — rysowany ręcznie na canvasie.
export async function drawShareImage({ scopeName, personaTitle, rows, title, statusLabel }) {
  const W = 1080, H = 1920;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#0b0d17';
  x.fillRect(0, 0, W, H);
  for (const [cx, cy, r, col] of [[180, 260, 520, '#6366f1'], [940, 1700, 560, '#22d3ee'], [900, 380, 360, '#ec4899']]) {
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `${col}aa`);
    g.addColorStop(1, `${col}00`);
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);
  }
  const font = (w, s) => `${w} ${s}px Inter, -apple-system, Helvetica, Arial, sans-serif`;
  x.fillStyle = '#c7d2fe';
  x.font = font(700, 44);
  x.fillText('Zyskomierz', 90, 150);
  x.fillStyle = '#ffffff';
  x.font = font(900, 96);
  x.fillText(title, 90, 420);
  x.fillStyle = '#cbd5e1';
  x.font = font(500, 44);
  x.fillText(scopeName, 90, 500);
  if (personaTitle) {
    x.fillStyle = '#a5b4fc';
    x.font = font(600, 40);
    x.fillText(statusLabel, 90, 640);
    x.fillStyle = '#ffffff';
    x.font = font(900, 84);
    x.fillText(personaTitle, 90, 740);
  }
  let y = 940;
  for (const [k, v] of rows) {
    x.fillStyle = '#94a3b8';
    x.font = font(500, 40);
    x.fillText(k, 90, y);
    x.fillStyle = '#ffffff';
    x.font = font(800, 64);
    x.fillText(v, 90, y + 76);
    y += 170;
  }
  return new Promise(res => c.toBlob(res, 'image/png'));
}
