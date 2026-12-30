// src/pages/Watchlist.jsx
import { useEffect, useRef, useState } from 'react';
import { Bell, BellOff, BellRing, Ellipsis, Eye, Plus, Search, Trash2 } from 'lucide-react';
import { isAuthed } from '../utils/auth.js';
import { useApp } from '../context/AppContext';
import { usePull } from '../hooks/useRefresh.js';
import { fetchYahooBatch } from '../hooks/usePortfolioMetrics';
import { useLanguage, useT } from '../context/LanguageContext';
import { usePrivacy } from '../context/PrivacyContext';
import { useToast } from '../context/ToastContext';
import StockDetailModal from '../components/StockDetailModal';
import Chip from '../components/shared/Chip';
import TickerLogo from '../components/shared/TickerLogo';
import EtfBadge from '../components/shared/EtfBadge.jsx';
import PushToggle from '../components/PushToggle';
import AlertModal from '../components/AlertModal';
import { Badge, Button, Card, EmptyState, IconButton, Input, Menu, Skeleton, Spinner, Table } from '../components/ui';
import { cx } from '../components/ui/cx.js';
import {
  apiLoadWatchlist, apiSaveWatchlist, loadWatchlistLocal, saveWatchlistLocal,
  addAlertToItems, removeAlertFromItems,
} from '../services/watchlistService';
import { formatNumber, formatPercent } from '../utils/format.js';
import { yahooSymbol } from '../utils/crypto.js';
import { currencyLabel } from '../utils/portfolioView.js';
import { fromQuote } from '../utils/quoteCurrency.js';

async function fetchLivePrice(sym) {
  try {
    // Krypto tylko z Yahoo — pod samym „BTC” Finnhub ma fundusz giełdowy.
    const q = yahooSymbol(sym) !== sym ? null
      : await fetch(`/api/finnhub/v1/quote?symbol=${sym}`, { signal: AbortSignal.timeout(8000) }).then(r => r.json());
    if (q?.c > 0) return { price: q.c, dailyChg: q.dp ?? null };
  } catch { /* dalej Yahoo */ }
  try {
    const yfUrl = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol(sym))}?interval=1d&range=2d`;
    const json = await fetch(`/api/proxy?url=${encodeURIComponent(yfUrl)}`, { signal: AbortSignal.timeout(8000) }).then(r => r.json());
    const meta = json?.chart?.result?.[0]?.meta;
    if (meta?.regularMarketPrice) {
      const prev = meta.chartPreviousClose ?? meta.previousClose ?? null;
      return { price: fromQuote(meta.regularMarketPrice, meta.currency).price, dailyChg: prev ? ((meta.regularMarketPrice - prev) / prev) * 100 : null };
    }
  } catch { /* brak ceny */ }
  return null;
}

// Wszystkie spółki jednym zapytaniem (z nazwą, walutą i zakresem roku); pojedynczo tylko te bez odpowiedzi.
async function fetchPrices(symbols) {
  const batch = await fetchYahooBatch(symbols);
  const found = await Promise.all(symbols.map(async sym => [sym, batch[sym]?.price ? batch[sym] : await fetchLivePrice(sym)]));
  return Object.fromEntries(found.filter(([, q]) => q));
}

// Gdzie kurs jest między najniższą a najwyższą ceną z 52 tygodni.
function YearRange({ low, high, price, money }) {
  const t = useT();
  if (!(high > low) || !(price > 0)) return null;
  const pos = Math.min(100, Math.max(0, ((price - low) / (high - low)) * 100));
  return (
    <span className="mt-2 flex items-center gap-2 text-tiny tabular-nums text-faint">
      <span>{t('watch_year')}</span><span>{money(low)}</span>
      <span aria-hidden className="relative h-1 flex-1 rounded-full bg-line-strong">
        <span className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent" style={{ left: `${pos}%` }} />
      </span>
      <span>{money(high)}</span>
    </span>
  );
}

const genId = () => Math.random().toString(36).slice(2, 10);

function alertLabel(a, t) {
  const base = a.kind === 'dailyChange'
    ? `${a.type === 'above' ? '↑' : '↓'}${a.targetPercent}% ${t('alerts_today')}`
    : a.kind === 'fromCost' ? `${a.type === 'above' ? '+' : '−'}${a.targetPercent}% ${t('alerts_from_cost')}`
    : a.kind === 'week52' ? `52W ${a.type === 'above' ? '↑' : '↓'}` : `${a.type === 'above' ? '↑' : '↓'} ${a.targetPrice != null ? formatNumber(a.targetPrice, 2) : ''}`;
  return base + (a.mode === 'rearm' ? ' ↻' : a.mode === 'repeat' ? ' ⟳' : '');
}

export default function Watchlist() {
  const { portfolio, watchlistMigrationPending } = useApp();
  const { locale } = useLanguage();
  // Kursy w formacie języka aplikacji (48,00 zamiast 48.00) — jak na pozostałych stronach.
  const money = v => v.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const t = useT();
  const { isPrivate } = usePrivacy();
  const { showToast } = useToast();
  const [watchItems, setWatchItems] = useState([]);
  const [selectedItem, setSelectedItem] = useState(null);
  const [alertTarget, setAlertTarget] = useState(null);
  const [livePrices, setLivePrices] = useState({});
  const [loading, setLoading] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const [inputTicker, setInputTicker] = useState('');
  const [justAdded, setJustAdded] = useState(null);   // na górze, bo zwinięta lista ukryłaby ją na końcu
  const [adding, setAdding] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [showSug, setShowSug] = useState(false);
  const sugRef = useRef(null);
  const justPicked = useRef(false);

  useEffect(() => {
    if (justPicked.current) { justPicked.current = false; return; }
    if (inputTicker.trim().length < 2) { setSuggestions([]); setShowSug(false); return; }
    const id = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(inputTicker.trim())}`);
        if (!res.ok) return;
        const { results } = await res.json();
        setSuggestions(results ?? []);
        setShowSug((results ?? []).length > 0);
      } catch { /* bez podpowiedzi */ }
    }, 300);
    return () => clearTimeout(id);
  }, [inputTicker]);

  useEffect(() => {
    const onDown = e => { if (sugRef.current && !sugRef.current.contains(e.target)) setShowSug(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  useEffect(() => {
    if (isAuthed()) {
      apiLoadWatchlist()
        .then(data => setWatchItems(Array.isArray(data) ? data : loadWatchlistLocal()))
        .catch(() => setWatchItems(loadWatchlistLocal()))
        .finally(() => setInitialized(true));
    } else {
      setWatchItems(loadWatchlistLocal());
      setInitialized(true);
    }
  }, []);

  // Po dokończeniu migracji z localStorage przeładuj z serwera — inaczej
  // pierwszy zapis nadpisałby zmigrowane alerty stanem sprzed migracji.
  useEffect(() => {
    if (watchlistMigrationPending || !initialized || !isAuthed()) return;
    apiLoadWatchlist().then(data => { if (Array.isArray(data)) setWatchItems(data); }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchlistMigrationPending]);

  useEffect(() => {
    if (!initialized || watchlistMigrationPending) return;
    saveWatchlistLocal(watchItems);
    if (isAuthed()) apiSaveWatchlist(watchItems).catch(() => showToast(t('alerts_save_error_generic'), { type: 'error' }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchItems, initialized, watchlistMigrationPending]);

  // Kursy przy zmianie zestawu spółek (nie przy edycji notatki czy alertu).
  // Sama liczba nie wystarczała — zamiana jednej spółki na inną zostawiała
  // nową bez kursu.
  const watchSymbolsKey = [...new Set(watchItems.map(w => w.symbol))].join(',');
  const loadPrices = () => fetchPrices(watchSymbolsKey.split(',').filter(Boolean));
  useEffect(() => {
    if (!watchSymbolsKey) return;
    setLoading(true);
    loadPrices().then(setLivePrices).finally(() => setLoading(false));
  }, [watchSymbolsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  usePull(() => loadPrices().then(prices => setLivePrices(prev => ({ ...prev, ...prices }))));

  async function addWatchItem() {
    const sym = inputTicker.trim().toUpperCase();
    if (!sym) return;
    setShowSug(false);
    const existing = watchItems.find(w => w.symbol === sym);
    if (existing) { setInputTicker(''); setAlertTarget(existing); return; }
    setAdding(true);
    const id = genId();
    setWatchItems(prev => [...prev, { id, symbol: sym, name: sym, alerts: [] }]);
    setJustAdded(id);
    setInputTicker('');
    const live = (await fetchPrices([sym]))[sym];
    if (live) {
      setLivePrices(prev => ({ ...prev, [sym]: live }));
      // Kolumna „Cena dodania" była zawsze pusta — cena z chwili dodania
      // była pobierana, ale nigdzie nie zapisywana.
      setWatchItems(prev => prev.map(w => (w.id === id ? { ...w, addedPrice: live.price } : w)));
    }
    setAdding(false);
  }

  function pickSuggestion(s) {
    justPicked.current = true;
    setInputTicker(s.symbol);
    setSuggestions([]);
    setShowSug(false);
  }

  // Usunięcie jednym kliknięciem bez potwierdzenia — więc z „Cofnij".
  function withUndo(next, message) {
    const prev = watchItems;
    setWatchItems(next);
    showToast(message, { type: 'success', action: { label: t('undo'), onClick: () => setWatchItems(prev) } });
  }

  const nameOf = w => (w.name && w.name !== w.symbol ? w.name : livePrices[w.symbol]?.name);
  const priceOf = w => `${money(livePrices[w.symbol].price)} ${currencyLabel(w.currency ?? livePrices[w.symbol].quoteCcy ?? '')}`;
  const removeAlert = (w, a) => withUndo(removeAlertFromItems(watchItems, w.id, a.id), t('alerts_removed').replace('{sym}', w.symbol));
  const removeItem = w => withUndo(watchItems.filter(x => x.id !== w.id), t('watch_removed').replace('{sym}', w.symbol));

  // Telefon: nazwa, kurs, zmiana i zakres roku; alerty i usuwanie w menu ⋯.
  const mobileRow = w => {
    const live = livePrices[w.symbol], alerts = w.alerts ?? [], active = alerts.filter(a => !a.triggered);
    return (
      <div className="flex items-center gap-3">
        <TickerLogo symbol={w.symbol} size={40} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 text-[15px] font-semibold text-fg">{w.symbol.replace('.WA', '')}<EtfBadge symbol={w.symbol} name={w.name} type={live?.type} /></span>
              {nameOf(w) && <span className="block truncate text-small text-dim">{nameOf(w)}</span>}
            </span>
            <span className="shrink-0 text-right">
              <span className="block text-[15px] font-semibold tabular-nums text-fg">{live ? priceOf(w) : loading ? '…' : '—'}</span>
              {live?.dailyChg != null && <span className={cx('block text-ui font-medium tabular-nums', live.dailyChg > 0 ? 'text-up' : live.dailyChg < 0 ? 'text-down' : 'text-dim')}>{formatPercent(live.dailyChg, { locale })}</span>}
            </span>
          </div>
          {live && <YearRange low={live.low52} high={live.high52} price={live.price} money={money} />}
          {alerts.length > 0 && (
            <span className="mt-2 flex flex-wrap items-center gap-1.5 text-small text-dim">
              <Bell size={13} aria-hidden />
              {active.map(a => <Badge key={a.id} tone="info">{alertLabel(a, t)}</Badge>)}
              {alerts.length > active.length && <span>{t('watch_alerts_done').replace('{n}', alerts.length - active.length)}</span>}
            </span>
          )}
        </div>
        {/* Menu jest w portalu, ale zdarzenia i tak dochodzą do wiersza, który otwiera spółkę. */}
        <span onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
          <Menu
            align="right" width={248}
            label={t('pf_row_actions').replace('{symbol}', w.symbol)}
            items={[
              { label: t('watch_set_alert'), icon: Bell, onSelect: () => setAlertTarget(w) },
              ...alerts.map(a => ({ label: `${t('alerts_delete')}: ${alertLabel(a, t)}`, icon: BellOff, onSelect: () => removeAlert(w, a) })),
              { separator: true },
              { label: t('watch_remove'), icon: Trash2, danger: true, onSelect: () => removeItem(w) },
            ]}
            trigger={<IconButton icon={Ellipsis} size="sm" label={t('pf_row_actions').replace('{symbol}', w.symbol)} className="-mr-2" />}
          />
        </span>
      </div>
    );
  };

  const columns = [
    {
      key: 'symbol', header: t('col_symbol'), mobile: 'title',
      render: w => (
        <span className="flex min-w-0 items-center gap-2">
          <TickerLogo symbol={w.symbol} />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 font-semibold text-fg">{w.symbol}<EtfBadge symbol={w.symbol} name={w.name} type={livePrices[w.symbol]?.type} /></span>
            {nameOf(w) && <span className="block max-w-[260px] truncate text-tiny text-faint">{nameOf(w)}</span>}
          </span>
        </span>
      ),
    },
    watchItems.some(w => w.addedPrice != null) && { key: 'addedPrice', header: t('col_added_price'), align: 'right', render: w => <span className="text-dim">{w.addedPrice != null ? `${money(w.addedPrice)} ${w.currency ?? ''}` : '—'}</span> },
    {
      key: 'price', header: t('col_price'), align: 'right', mobile: 'aside',
      render: w => {
        const live = livePrices[w.symbol];
        return loading && !live ? <span className="text-faint">…</span> : live ? <span className="font-semibold">{priceOf(w)}</span> : <span className="text-faint">—</span>;
      },
    },
    { key: 'day', header: t('col_day'), align: 'right', render: w => (livePrices[w.symbol]?.dailyChg != null ? <Chip value={livePrices[w.symbol].dailyChg} /> : <span className="text-faint">—</span>) },
    watchItems.some(w => w.note) && { key: 'note', header: t('col_note'), render: w => <span className="text-faint">{w.note || '—'}</span> },
    {
      key: 'alerts', header: t('nav_alerts'), align: 'right',
      render: w => (
        <span className="inline-flex flex-wrap items-center justify-end gap-1" onClick={e => e.stopPropagation()}>
          {(w.alerts ?? []).map(a => (
            <button
              key={a.id} type="button"
              onClick={() => removeAlert(w, a)}
              title={`${t(`alert_mode_${a.mode || 'once'}_hint`)} — ${t('click_to_remove')}`}
              className={cx('rounded-full px-2 py-0.5 text-tiny font-semibold', a.triggered ? 'bg-warn-soft text-warn line-through' : a.type === 'above' ? 'bg-up-soft text-up' : 'bg-down-soft text-down')}
            >
              {alertLabel(a, t)}
            </button>
          ))}
          <IconButton size="sm" icon={(w.alerts ?? []).length ? BellRing : Bell} label={`${t('watch_set_alert')} — ${w.symbol}`} onClick={() => setAlertTarget(w)} className={(w.alerts ?? []).length ? 'text-warn' : undefined} />
          <IconButton size="sm" icon={Trash2} label={`${t('watch_remove')} — ${w.symbol}`} onClick={() => removeItem(w)} className="hover:text-down" />
        </span>
      ),
    },
  ].filter(Boolean);

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <div ref={sugRef} className="relative w-full sm:max-w-80">
            <Input
              icon={Search}
              aria-label={t('col_symbol')}
              placeholder={t('watch_add')}
              value={inputTicker}
              onChange={e => { setInputTicker(e.target.value); setShowSug(true); }}
              onFocus={() => suggestions.length > 0 && setShowSug(true)}
              onKeyDown={e => e.key === 'Enter' && addWatchItem()}
              autoComplete="off"
            />
            {showSug && suggestions.length > 0 && (
              <ul className="ui-menu absolute inset-x-0 top-full z-[200] mt-1 max-h-64 overflow-y-auto rounded-card-sm border border-line bg-panel py-1 shadow-pop">
                {suggestions.map(s => (
                  <li key={s.symbol}>
                    <button type="button" onMouseDown={() => pickSuggestion(s)} className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-panel-hover">
                      <span className="min-w-[72px] text-small font-bold text-accent-text">{s.symbol}</span>
                      <span className="flex-1 truncate text-small text-dim">{s.name}</span>
                      {s.exchange && <span className="shrink-0 text-tiny text-faint">{s.exchange}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {(inputTicker.trim() || adding) && <Button variant="primary" icon={Plus} loading={adding} onClick={addWatchItem}>{t('add')}</Button>}
          {loading && <Spinner size="sm" label={t('loading_quotes')} />}
        </div>
        <Table
          columns={columns}
          rows={[...watchItems.filter(w => w.id === justAdded), ...watchItems.filter(w => w.id !== justAdded)]}
          foldId="watched"
          rowKey={w => w.id ?? w.symbol}
          mobileRow={mobileRow}
          onRowClick={w => setSelectedItem({ symbol: w.symbol, name: w.name })}
          empty={!initialized ? (
            <div className="grid gap-3 p-4" role="status" aria-label={t('loading')}>{[0, 1, 2].map(i => <Skeleton key={i} className="h-10 w-full" />)}</div>
          ) : <EmptyState icon={Eye} title={t('watch_empty_title')} description={t('watched_synced')} />}
        />
        {watchItems.length > 0 && <div className="flex justify-end border-t border-line px-4 py-2.5"><PushToggle /></div>}
      </Card>

      {portfolio.length > 0 && (
        <Card collapsible collapseKey="owned" title={t('owned_companies')} fullTitle={t('owned_companies')}>
          <Table
            columns={[
              { key: 'symbol', header: t('col_symbol'), mobile: 'title', render: p => <span className="flex items-center gap-2"><TickerLogo symbol={p.symbol} /><span className="font-semibold text-fg">{p.symbol}</span><EtfBadge symbol={p.symbol} name={p.name} /></span> },
              { key: 'qty', header: t('col_qty'), align: 'right', render: p => <span className={isPrivate ? 'privacy-blur' : undefined}>{p.qty?.toLocaleString(locale) ?? '—'}</span> },
              { key: 'avgPrice', header: t('col_avg_price_short'), align: 'right', mobile: 'aside', render: p => <span className={cx('text-dim', isPrivate && 'privacy-blur')}>{p.avgPrice != null ? money(p.avgPrice) : '—'} {p.currency}</span> },
            ]}
            rows={portfolio}
            rowKey={p => p.id ?? p.symbol}
            onRowClick={setSelectedItem}
            foldId="owned"
          />
        </Card>
      )}

      {alertTarget && (
        <AlertModal
          symbol={alertTarget.symbol}
          currency={alertTarget.currency}
          livePrice={livePrices[alertTarget.symbol]}
          fallbackPrice={alertTarget.addedPrice}
          onClose={() => setAlertTarget(null)}
          onSave={alert => { setWatchItems(prev => addAlertToItems(prev, alertTarget.symbol, alert)); setAlertTarget(null); }}
        />
      )}
      {selectedItem && (
        <StockDetailModal item={selectedItem} onClose={() => setSelectedItem(null)} />
      )}
    </div>
  );
}
