// src/pages/Today.jsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarChart3, Bell, ChevronRight, Coins, FileText, Landmark, Newspaper, Zap } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useLanguage, useT } from '../context/LanguageContext';
import { usePrivacy } from '../context/PrivacyContext';
import { usePortfolioMetrics } from '../hooks/usePortfolioMetrics';
import useCalendarEvents from '../hooks/useCalendarEvents.js';
import { useRefresh } from '../hooks/useRefresh.js';
import { SENTIMENT_TONE, gpwSymbols, loadReports, reportTitle } from '../services/reportService.js';
import { apiLoadWatchlist, collectAllAlerts } from '../services/watchlistService';
import { alertCondition } from '../utils/alertText.js';
import { authHeader } from '../utils/auth.js';
import { formatNumber, formatPercent } from '../utils/format.js';
import { localDate } from '../utils/localDate.js';
import { formatRelative } from '../utils/relativeTime.js';
import { lsSet } from '../utils/safeStorage.js';
import { buildFeed, dayContributions, moveReason, visit } from '../utils/todayFeed.js';
import { livePosition } from '../utils/portfolioView.js';
import { PageSkeleton } from '../components/RouteFallback';
import StartActions from '../components/StartActions';
import StockDetailModal from '../components/StockDetailModal';
import TickerLogo from '../components/shared/TickerLogo';
import { Badge, Button, Card, EmptyState, Fold, Modal, SegmentedControl, Skeleton } from '../components/ui';
import { cx } from '../components/ui/cx.js';

const SEEN_KEY = 'myfund_today_seen';
const REFRESH_MS = 5 * 60 * 1000;
const TOP = 3, ROWS = 8, DAYS = 7;
const EXPLAIN_PCT = 3;      // od takiego ruchu piszemy też, że powodu nie znaleźliśmy
const KIND_ICON = { report: FileText, news: Newspaper, analyst: BarChart3, alert: Bell };

const get = async path => {
  const r = await fetch(`${import.meta.env.VITE_API_URL ?? ''}${path}`, { headers: authHeader(), signal: AbortSignal.timeout(90000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()).items ?? [];
};
// Serwer przyjmuje po 40 spółek; stały podział, żeby korzystać z jego pamięci podręcznej.
const inParts = async (path, symbols) => {
  const parts = [];
  for (let i = 0; i < symbols.length; i += 40) parts.push(get(`${path}symbols=${encodeURIComponent(symbols.slice(i, i + 40).join(','))}`));
  return (await Promise.all(parts)).flat();
};

// Raporty, wiadomości, oceny analityków i alerty. Każde źródło pokazuje się, gdy odpowie.
function useSources(symbolsKey, lang) {
  const [data, setData] = useState({ key: '', failed: [] });
  const load = useCallback(() => {
    if (!symbolsKey) return undefined;
    const symbols = symbolsKey.split(','), gpw = gpwSymbols(symbols.map(symbol => ({ symbol })));
    const put = (name, value, failed) => setData(d => {
      const base = d.key === symbolsKey ? d : { key: symbolsKey, failed: [] };
      return { ...base, ...(value ? { [name]: value } : {}), failed: failed ? [...new Set([...base.failed, name])] : base.failed.filter(n => n !== name) };
    });
    return Promise.all(Object.entries({
      reports: gpw.length ? loadReports(`?recent=1&symbols=${encodeURIComponent(gpw.join(','))}`).then(d => d.items) : Promise.resolve([]),
      news: inParts('/api/newsfeed?', symbols),
      analysts: inParts(`/api/analyst-changes?lang=${lang}&`, symbols.filter(s => /^[A-Z]{1,5}(-[AB])?$/.test(s))),
      alerts: apiLoadWatchlist().then(list => collectAllAlerts(Array.isArray(list) ? list : []).filter(a => a.lastSentAt)),
    }).map(([name, job]) => job.then(v => put(name, v), () => put(name, null, true))));
  }, [symbolsKey, lang]);
  useEffect(() => { load(); }, [load]);
  useRefresh(load, REFRESH_MS);
  return data.key === symbolsKey ? data : { failed: [] };
}

function MoreLink({ to, children }) {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(to)} className="-my-2 flex min-h-11 items-center gap-0.5 text-[14px] font-semibold text-accent-text">
      {children} <ChevronRight size={16} aria-hidden />
    </button>
  );
}

function Contribution({ row, reason, pending, money, hide, onOpen }) {
  const t = useT();
  const { locale } = useLanguage();
  const note = reason ? <><b className="font-semibold">{t(reason.likely ? 'today_reason' : 'today_same_day')}</b> {reason.text}</>
    : Math.abs(row.pct) < EXPLAIN_PCT ? null : t(pending ? 'today_reason_pending' : 'today_no_reason');
  const tone = row.pln >= 0 ? 'text-up' : 'text-down';
  return (
    <li>
      <button type="button" onClick={() => onOpen(row.pos)} className="flex min-h-[60px] w-full items-start gap-3 py-2.5 text-left">
        <TickerLogo symbol={row.symbol} size={38} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-3">
            <span className="truncate text-[15px] font-semibold text-fg">{row.symbol.replace('.WA', '')}</span>
            <span className={cx('shrink-0 text-[15px] font-semibold tabular-nums', tone, hide)}>{money(row.pln)}</span>
          </span>
          <span className="flex items-baseline justify-between gap-3 text-ui">
            <span className="min-w-0 truncate text-dim">{row.name}</span>
            <span className={cx('shrink-0 tabular-nums', tone)}>{formatPercent(row.pct, { locale })}</span>
          </span>
          {note && <span className={cx('mt-1 line-clamp-3 text-ui leading-snug', reason ? 'text-dim' : 'text-faint')}>{note}</span>}
        </span>
      </button>
    </li>
  );
}

// Wszystkie spółki z dzisiejszą zmianą, po kwocie albo po procentach.
function AllChanges({ rows, money, hide, onOpen, onClose }) {
  const t = useT();
  const { locale } = useLanguage();
  const [by, setBy] = useState('pln');
  return (
    <Modal title={t('today_all')} onClose={onClose}>
      <SegmentedControl block options={[{ value: 'pln', label: t('today_by_amount') }, { value: 'pct', label: t('today_by_pct') }]} value={by} onChange={setBy} />
      <ul className="mt-2 divide-y divide-line">
        {[...rows].sort((a, b) => b[by] - a[by]).map(r => {
          const tone = r.pln > 0 ? 'text-up' : r.pln < 0 ? 'text-down' : 'text-dim';
          return (
            <li key={r.symbol}>
              <button type="button" onClick={() => onOpen(r.pos)} className="flex min-h-[52px] w-full items-center gap-3 py-1.5 text-left">
                <TickerLogo symbol={r.symbol} size={32} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-fg">{r.symbol.replace('.WA', '')}</span>
                  {r.name && <span className="block truncate text-small text-dim">{r.name}</span>}
                </span>
                <span className={cx('w-[72px] shrink-0 text-right text-ui tabular-nums', tone)}>{formatPercent(r.pct, { locale })}</span>
                <span className={cx('w-[92px] shrink-0 text-right text-[15px] font-semibold tabular-nums', tone, hide)}>{money(r.pln)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}

function FeedRow({ item, isNew, onOpen }) {
  const t = useT();
  const { locale } = useLanguage();
  const Icon = KIND_ICON[item.kind];
  const body = (
    <>
      <TickerLogo symbol={item.symbol} size={38} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-1.5 text-small text-dim">
          <Icon size={13} aria-hidden /><b className="font-semibold text-fg">{item.symbol.replace('.WA', '')}</b>
          <span>{t(`today_kind_${item.kind}`)} · {formatRelative(item.time, locale, t)}</span>
          {isNew && <Badge tone="info">{t('today_new')}</Badge>}
        </span>
        <span className="mt-0.5 line-clamp-3 whitespace-pre-line text-[14px] leading-snug text-fg">{item.text}</span>
      </span>
      {SENTIMENT_TONE[item.sentiment] && item.sentiment !== 'neutral' && <Badge tone={SENTIMENT_TONE[item.sentiment]}>{t(`sentiment_${item.sentiment}`)}</Badge>}
    </>
  );
  const cls = 'flex min-h-[60px] w-full items-start gap-3 py-2.5 text-left';
  return (
    <li>
      {item.kind === 'news'
        ? <a href={item.url} target="_blank" rel="noopener noreferrer" className={cls}>{body}</a>
        : <button type="button" onClick={() => onOpen(item)} className={cls}>{body}</button>}
    </li>
  );
}

function eventText(ev, t, locale) {
  if (ev.type === 'EARN') return { icon: BarChart3, tone: 'text-info', name: ev.symbol, text: `${t('financial_results')}${ev.estimated ? ` ${t('cal_estimated')}` : ''}` };
  if (ev.type === 'BOND') return { icon: Landmark, tone: 'text-up', name: ev.symbol, text: t(`cal_bond_${ev.kind}`), amount: `≈ ${formatNumber(ev.amount, 2, locale)} zł`, own: true };
  if (ev.type === 'DIV') {
    const notes = [ev.projected && t('forecast_approx'), ev.proposed && t('cal_div_proposed')].filter(Boolean);
    return {
      icon: Coins, tone: 'text-warn', name: ev.symbol, text: [t(ev.kind === 'pay' ? 'cal_div_pay' : 'ex_dividend'), ...notes].join(' · '),
      amount: Number(ev.amount) > 0 ? `${ev.amountApprox || ev.projected ? '≈ ' : ''}${formatNumber(Number(ev.amount), 2, locale)} ${ev.currency ?? ''}` : null,
    };
  }
  return { icon: Zap, tone: 'text-down', name: ev.title, text: [ev.currency, ev.time].filter(Boolean).join(' · ') };
}

export default function Today() {
  const { portfolio, transactions, fxRates, loading, displayCurrency } = useApp();
  const t = useT();
  const { locale, language: lang } = useLanguage();
  const { isPrivate } = usePrivacy();
  const navigate = useNavigate();
  const [stock, setStock] = useState(null);
  const [all, setAll] = useState(false);
  const [changes, setChanges] = useState(false);
  const { enrichPosition, metricsLoading } = usePortfolioMetrics(portfolio, transactions, fxRates);
  const { events, loading: eventsLoading } = useCalendarEvents();
  // Pobieranie kursów i terminów rusza dopiero po pierwszym wyświetleniu listy.
  const [asked, setAsked] = useState(false);
  useEffect(() => { if (portfolio.length) setAsked(true); }, [portfolio]);

  const held = useMemo(() => portfolio.filter(p => p.qty > 0), [portfolio]);
  const symbolsKey = [...new Set(held.map(p => p.symbol))].sort().join(',');
  const sources = useSources(symbolsKey, lang);

  const [seen] = useState(() => {
    try { return visit(JSON.parse(localStorage.getItem(SEEN_KEY))); } catch { return visit(null); }
  });
  useEffect(() => { lsSet(SEEN_KEY, JSON.stringify(seen)); }, [seen]);

  const feed = useMemo(() => buildFeed({
    news: sources.news,
    analysts: sources.analysts,
    reports: sources.reports?.map(r => ({ symbol: r.symbol, at: r.at, url: r.url, sentiment: r.sentiment, text: r.summary || reportTitle(r, t) })),
    alerts: sources.alerts?.map(a => ({ id: a.id, symbol: a.symbol, at: a.lastSentAt, text: alertCondition(a, t) })),
  }), [sources, t]);

  if (loading && !portfolio.length) return <PageSkeleton />;
  if (!held.length) return <EmptyState icon={Zap} title={t('today_empty')} action={<StartActions />} className="py-16" />;

  const dispFx = fxRates[displayCurrency] ?? 1;
  const money = v => `${v > 0 ? '+' : ''}${formatNumber(v / dispFx, 0, locale)} ${displayCurrency === 'PLN' ? 'zł' : displayCurrency}`;
  const hide = isPrivate && 'privacy-blur';

  const positions = held.map(enrichPosition);
  const rows = dayContributions(positions);
  const up = rows.filter(r => r.pln > 0), down = rows.filter(r => r.pln < 0).reverse();
  const shown = [...up.slice(0, TOP), ...down.slice(0, TOP)];
  const total = rows.reduce((s, r) => s + r.pln, 0);
  const rest = rows.length - shown.length;
  const sum = list => list.reduce((s, r) => s + r.pln, 0);

  const pending = ['reports', 'news', 'analysts'].some(n => !sources[n] && !sources.failed.includes(n));
  const unseen = seen.prev ? feed.filter(i => i.time > seen.prev).length : 0;
  const today = localDate(), until = localDate(new Date(Date.now() + DAYS * 86400000));
  const ahead = events.filter(e => e.date >= today && e.date <= until && (e.type !== 'MACRO' || e.impact === 'High'));
  const dayLabel = iso => (iso === today ? t('today') : new Date(`${iso}T12:00:00`).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' }));

  const group = (list, label, tone) => list.length > 0 && (
    <>
      <h3 className={cx('px-4 pt-3 text-small font-semibold', tone)}>{label}</h3>
      <ul className="divide-y divide-line px-4">
        {list.slice(0, TOP).map(r => <Contribution key={r.symbol} row={r} reason={moveReason(r, feed)} pending={pending} money={money} hide={hide} onOpen={setStock} />)}
      </ul>
    </>
  );

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card title={t('today_result')} className="min-w-0">
        {rows.length > 0 ? (
          <>
            <p className="px-4 pt-3">
              <span className={cx('block text-[26px] font-bold tabular-nums leading-tight', total >= 0 ? 'text-up' : 'text-down', hide)}>{money(total)}</span>
              <span className="text-ui text-dim">{t('today_counts').replace('{up}', up.length).replace('{down}', down.length)}</span>
            </p>
            {group(up, t('today_gave'), 'text-up')}
            {group(down, t('today_took'), 'text-down')}
            {rest > 0 && (
              <button type="button" onClick={() => setChanges(true)} className="flex min-h-12 w-full items-center gap-2 border-t border-line px-4 py-2.5 text-left text-ui text-dim">
                <span className="flex-1 font-semibold text-accent-text">{t('today_rest').replace('{n}', rest)}</span><span className={cx('tabular-nums', hide)}>{money(total - sum(shown))}</span>
                <ChevronRight size={16} aria-hidden className="text-accent-text" />
              </button>
            )}
          </>
        ) : metricsLoading || !asked
          ? <div className="grid gap-3 p-4" aria-busy="true"><Skeleton className="h-7 w-32" /><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
          : <EmptyState icon={Zap} title={t('bm_no_session')} className="py-8" />}
      </Card>

      <div className="grid min-w-0 gap-4">
        <Card title={unseen ? t('today_feed_new').replace('{n}', unseen) : t('today_feed')} actions={<MoreLink to="/news">{t('nav_news')}</MoreLink>} className="min-w-0">
          {feed.length > 0 && (
            <ul className="divide-y divide-line px-4">
              {feed.slice(0, all ? undefined : ROWS).map(i => (
                <FeedRow key={i.key} item={i} isNew={!!seen.prev && i.time > seen.prev} onOpen={it => (it.kind === 'report' ? navigate('/espi') : it.kind === 'alert' ? navigate('/alerts') : setStock(held.find(p => p.symbol === it.symbol) ?? { symbol: it.symbol, qty: 0 }))} />
              ))}
            </ul>
          )}
          {feed.length > ROWS && <div className="border-t border-line p-2 text-center"><Button size="sm" variant="ghost" aria-expanded={all} onClick={e => { const el = e.currentTarget; setAll(!all); if (all) requestAnimationFrame(() => el.scrollIntoView({ block: 'center' })); }}>{all ? t('fold_less') : t('today_show_all').replace('{n}', feed.length)}</Button></div>}
          {pending && <p role="status" className="border-t border-line px-4 py-2.5 text-small text-faint first:border-t-0">{t('today_loading')}</p>}
          {!pending && !feed.length && !sources.failed.length && <EmptyState icon={Newspaper} title={t('today_feed_empty')} className="py-8" />}
          {!pending && !feed.length && sources.failed.length > 0 && <p role="status" className="border-t border-line px-4 py-2.5 text-small text-warn first:border-t-0">{t('today_failed')}</p>}
        </Card>

        <Card title={t('today_ahead')} actions={<MoreLink to="/calendar">{t('nav_calendar')}</MoreLink>} className="min-w-0">
          {ahead.length > 0 ? (
            <Fold id="today_ahead" total={ahead.length}>{folded => (
            <ul className="divide-y divide-line px-4">
              {(folded ? ahead.slice(0, 10) : ahead).map((ev, i) => {
                const { icon: Icon, tone, name, text, amount, own } = eventText(ev, t, locale);
                return (
                  <li key={i} className="flex min-h-[52px] items-center gap-3 py-2">
                    <Icon size={18} aria-hidden className={cx('shrink-0', tone)} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold text-fg">{name.replace('.WA', '')}</span>
                      <span className="block text-ui text-dim">{text}</span>
                    </span>
                    <span className="shrink-0 text-right text-ui">
                      <span className="block font-semibold text-fg">{dayLabel(ev.date)}</span>
                      {amount && <span className={cx('block tabular-nums text-dim', own && hide)}>{amount}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
            )}</Fold>
          ) : eventsLoading || !asked
            ? <div className="grid gap-3 p-4" aria-busy="true"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
            : <p className="px-4 py-5 text-ui text-dim">{t('today_ahead_empty')}</p>}
        </Card>
      </div>

      {changes && <AllChanges rows={rows} money={money} hide={hide} onOpen={setStock} onClose={() => setChanges(false)} />}
      {stock && <StockDetailModal item={livePosition(stock, positions)} onClose={() => setStock(null)} />}
    </div>
  );
}
