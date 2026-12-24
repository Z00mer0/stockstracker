import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { TrendingDown, TrendingUp, Zap } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useLanguage, useT } from '../context/LanguageContext';
import { usePortfolioMetrics } from '../hooks/usePortfolioMetrics';
import { apiLoadWatchlist, loadWatchlistLocal } from '../services/watchlistService';
import { movesToday, parseBigMoves } from '../utils/bigMovesLink.js';
import { NOTIFY_THRESHOLD } from '../utils/notificationText.js';
import { formatPercent } from '../utils/format.js';
import TickerLogo from '../components/shared/TickerLogo';
import StockDetailModal from '../components/StockDetailModal';
import { EmptyState, PageHeader, Skeleton } from '../components/ui';
import { cx } from '../components/ui/cx.js';

// Spółki z portfela i watchlisty, które dziś rosną albo spadają ponad próg.
// Ze zbiorczego pusha: zmiany z chwili wysłania (zapisane w linku). Z menu: bieżące.
function MoveList({ title, icon: Icon, accent, items, locale, onOpen }) {
  if (!items.length) return null;
  return (
    <div className="card min-w-0 overflow-hidden">
      <div className={cx('flex items-center gap-2 border-b border-line px-4 py-2.5 text-small font-bold uppercase tracking-wider', accent)}>
        <Icon size={14} aria-hidden /> {title} · {items.length}
      </div>
      {items.map(m => (
        <button
          key={m.symbol}
          type="button"
          onClick={() => onOpen(m.symbol)}
          className="flex w-full items-center gap-3 border-b border-line px-4 py-2.5 text-left last:border-b-0 hover:bg-panel-hover"
        >
          <TickerLogo symbol={m.symbol} />
          <span className="min-w-0 flex-1 truncate font-semibold text-fg">{m.symbol}</span>
          <span className={cx('shrink-0 font-semibold tabular-nums', m.pct >= 0 ? 'text-up' : 'text-down')}>
            {formatPercent(m.pct, { locale })}
          </span>
        </button>
      ))}
    </div>
  );
}

function Moves({ up, down, subtitle, note, loading, empty }) {
  const t = useT();
  const { locale } = useLanguage();
  const [selected, setSelected] = useState(null);
  return (
    <div>
      <PageHeader title={t('bm_title')} subtitle={subtitle} />
      {loading ? (
        <div className="grid gap-4 md:grid-cols-2" aria-busy="true"><Skeleton className="h-48" /><Skeleton className="h-48" /></div>
      ) : !up.length && !down.length ? (
        <EmptyState icon={Zap} title={empty ?? t('bm_empty')} className="py-16" />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <MoveList title={t('bm_up')} icon={TrendingUp} accent="text-up" items={up} locale={locale} onOpen={setSelected} />
          <MoveList title={t('bm_down')} icon={TrendingDown} accent="text-down" items={down} locale={locale} onOpen={setSelected} />
        </div>
      )}
      {note && <p className="mt-3 text-small text-faint">{note}</p>}
      {selected && <StockDetailModal item={{ symbol: selected }} onClose={() => setSelected(null)} />}
    </div>
  );
}

const counts = (t, up, down) => t('bm_subtitle').replace('{up}', up.length).replace('{down}', down.length);

function LiveMoves() {
  const t = useT();
  const { portfolio, transactions, fxRates, loading: dataLoading } = useApp();
  const [watch, setWatch] = useState(null);
  useEffect(() => {
    let off = false;
    apiLoadWatchlist().then(d => (Array.isArray(d) ? d : [])).catch(loadWatchlistLocal).then(d => { if (!off) setWatch(d); });
    return () => { off = true; };
  }, []);
  const list = useMemo(() => {
    if (!watch || dataLoading) return [];
    const held = new Set(portfolio.map(p => p.symbol));
    return [...portfolio, ...watch.filter(w => w.symbol && !held.has(w.symbol)).map(w => ({ symbol: w.symbol, qty: 0, avgPrice: 0, currency: 'PLN' }))];
  }, [portfolio, watch, dataLoading]);
  const { enrichPosition, metricsLoading } = usePortfolioMetrics(list, transactions, fxRates);
  // Pobieranie rusza dopiero po pierwszym wyświetleniu listy.
  const [asked, setAsked] = useState(false);
  useEffect(() => { if (list.length) setAsked(true); }, [list]);
  const rows = useMemo(() => list.map(enrichPosition), [list, enrichPosition]);
  const { up, down, big, any } = movesToday(rows, NOTIFY_THRESHOLD);
  const loading = !watch || dataLoading || (list.length > 0 && !any && (metricsLoading || !asked));
  const pct = String(NOTIFY_THRESHOLD);
  return (
    <Moves
      up={up} down={down} loading={loading}
      subtitle={loading ? t('bm_live_sub').replace('{n}', pct) : big ? counts(t, up, down) : t('bm_none').replace('{n}', pct)}
      empty={t(list.length ? 'bm_no_session' : 'bm_no_stocks')}
      note={any ? t(big ? 'bm_live_note' : 'bm_live_note_small').replace('{n}', pct) : null}
    />
  );
}

export default function BigMoves() {
  const t = useT();
  const { locale } = useLanguage();
  const { search } = useLocation();
  const { date, up, down } = parseBigMoves(search);
  if (!up.length && !down.length) return <LiveMoves />;
  const dateLabel = date ? new Date(`${date}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'long' }) : null;
  return <Moves up={up} down={down} subtitle={[dateLabel, counts(t, up, down)].filter(Boolean).join(' · ')} note={t('bm_note')} />;
}
