import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Hourglass, Info, Lightbulb, PartyPopper, Sprout, TriangleAlert } from 'lucide-react';
import { useBilling } from '../../context/BillingContext';
import { usePrivacy } from '../../context/PrivacyContext';
import { useLanguage, useT } from '../../context/LanguageContext';
import { useApp } from '../../context/AppContext';
import { Badge, Button, Callout, Card, EmptyState, Fold, Input, SegmentedControl, Stat } from '../../components/ui';
import { cx } from '../../components/ui/cx.js';
import TickerLogo from '../../components/shared/TickerLogo.jsx';
import { ProHint } from '../../components/ProGate.jsx';
import YearEndBanner from '../../components/YearEndBanner.jsx';
import { usePit38, loadPit38Basis } from '../../hooks/usePit38.js';
import { usePriorLosses } from '../../hooks/usePriorLosses.js';
import { fetchFxRates } from '../../hooks/useFxBreakdown.js';
import { lastSellDate } from '../../utils/taxHarvest.js';
import { filingYear, lossSaving, lossesFor, optimizerPlan, withLots } from '../../utils/taxOptimizer.js';
import { isCryptoSymbol } from '../../utils/crypto.js';
import { isFundSymbol } from '../../utils/funds.js';
import { localDate } from '../../utils/localDate.js';
import PriorLossesCard from './PriorLossesCard.jsx';
import { isBelkaFree } from '../../utils/accounts.js';
import OkiAccountCard from '../../components/OkiAccountCard.jsx';

// Optymalizator podatku od zysków kapitałowych (PIT-38, akcje): zaznaczasz
// pozycje do sprzedaży (całe, część FIFO albo wskazane zakupy) i widzisz
// podatek roku po takiej sprzedaży, razem ze stratami z lat ubiegłych.
// Wynik pozycji tak jak w PIT-38: koszt po kursach NBP z dnia przed zakupem,
// przychód po ostatnim kursie NBP (utils/taxOptimizer.js).

export default function TaxTab({ enriched, accountType }) {
  const { isPro } = useBilling();
  const t = useT();
  const { locale } = useLanguage();
  const { isPrivate } = usePrivacy();
  const { portfolios, holdingsByPortfolio } = useApp();
  const today = localDate();
  const year = Number(today.slice(0, 4));
  const basis = loadPit38Basis();
  const { forYear, years, loading: pitLoading } = usePit38(basis);
  const pit = useMemo(() => forYear(year), [forYear, year]);
  const { stored, loading: lossesLoading, save: saveLosses } = usePriorLosses();

  // Pozycje opodatkowane w PIT-38: bez IKE/IKZE, kryptowalut (osobna część)
  // i funduszy TFI (podatek pobiera fundusz).
  const taxFreeIds = useMemo(() => new Set(portfolios.filter(p => isBelkaFree(p.accountType)).map(p => p.id)), [portfolios]);
  // W widoku zbiorczym `enriched` łączy tę samą spółkę z kilku portfeli —
  // podatek liczymy osobno dla każdego rachunku (pozycje z holdingsByPortfolio,
  // cena z połączonej pozycji).
  const taxable = useMemo(() => {
    const bySymbol = new Map(enriched.map(p => [p.symbol, p]));
    const list = holdingsByPortfolio
      ? holdingsByPortfolio.map(h => ({ ...h, price: bySymbol.get(h.symbol)?.price ?? null, ccyMismatch: bySymbol.get(h.symbol)?.ccyMismatch }))
      : enriched;
    return list.filter(p => p.qty > 0 && p.assetType !== 'crypto' && !isCryptoSymbol(p.symbol)
      && !isFundSymbol(p.symbol) && !taxFreeIds.has(p._portfolioId));
  }, [enriched, holdingsByPortfolio, taxFreeIds]);

  // Kurs NBP do sprzedaży dziś: ostatnia opublikowana tabela.
  const ccys = [...new Set(taxable.map(p => p.currency || 'PLN').filter(c => c !== 'PLN'))].sort().join(',');
  const [saleRates, setSaleRates] = useState({});
  useEffect(() => {
    let cancelled = false;
    const list = ccys ? ccys.split(',') : [];
    Promise.all(list.map(c => fetchFxRates(c, [today]).then(r => [c, r[today] ?? null])))
      .then(parts => { if (!cancelled) setSaleRates(Object.fromEntries(parts)); });
    return () => { cancelled = true; };
  }, [ccys, today]);

  const positions = useMemo(() => withLots(taxable.map(p => {
    const ccy = p.currency || 'PLN';
    return {
      key: `${p._portfolioId ?? ''}|${p.symbol}`,
      portfolioId: p._portfolioId ?? '',
      portfolioName: p._portfolioName ?? '',
      symbol: p.symbol,
      name: p.name || p.symbol,
      currency: ccy,
      qty: p.qty,
      avgPrice: p.avgPrice,
      // Notowanie w innej walucie niż pozycja — ceny nie da się porównać.
      price: p.ccyMismatch ? null : p.price,
      rate: ccy === 'PLN' ? 1 : saleRates[ccy] ?? null,
      sellBy: lastSellDate(p.symbol, ccy, year, basis),
    };
  }), pit.openLots), [taxable, saleRates, pit.openLots, year, basis]);

  // Do końca kwietnia przed nami jest jeszcze zeznanie za poprzedni rok: wpisuje się stan sprzed niego,
  // a to, co ono odliczy, zdejmujemy tu sami.
  const filing = filingYear(today);
  const { losses, toEdit } = useMemo(() => {
    const ctx = { stored, today, incomes: Object.fromEntries(years.map(y => [y, forYear(y).totals.income])) };
    const all = lossesFor(year, ctx);
    return { losses: all, toEdit: [...(lossesFor(filing, ctx) ?? []).filter(l => l.year < filing), ...all.filter(l => l.year >= filing)] };
  }, [years, forYear, year, filing, stored, today]);

  const [selection, setSelection] = useState({});
  const [expanded, setExpanded] = useState(() => new Set());
  const plan = useMemo(
    () => optimizerPlan({ realized: pit.totals.income, year, losses, positions, selection }),
    [pit.totals.income, year, losses, positions, selection],
  );
  const losers = plan.rows.filter(r => r.full.result != null && r.full.result < 0).sort((a, b) => a.full.result - b.full.result);
  const winners = plan.rows.filter(r => !(r.full.result != null && r.full.result < 0)).sort((a, b) => (b.full.result ?? 0) - (a.full.result ?? 0));
  const [side, setSide] = useState(null);
  const shown = (side ?? (losers.length ? 'losses' : 'gains')) === 'losses' ? losers : winners;
  const exact = !pitLoading && pit.totals.missingRates === 0;

  const fmt = (v, d = 2) => (v == null || Number.isNaN(v) ? '—' : v.toLocaleString(locale, { minimumFractionDigits: d, maximumFractionDigits: d }));
  const signed = (v, d = 2) => (v == null ? '—' : `${v < 0 ? '−' : v > 0 && d === 0 ? '+' : ''}${fmt(Math.abs(v), d)} zł`);
  const fmtDate = (iso, withYear = true) => new Date(`${iso.slice(0, 10)}T12:00:00`)
    .toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(withYear && { year: 'numeric' }) });
  const blur = isPrivate ? 'privacy-blur' : undefined;

  if (isBelkaFree(accountType)) {
    return (
      <div className="space-y-4">
        <OkiAccountCard positions={enriched} />
        <EmptyState icon={PartyPopper} title={t('tax_opt_title')} description={t('tax_opt_ike_note').replace('{type}', accountType)} />
      </div>
    );
  }

  const priorLosses = (
    <PriorLossesCard
      year={year} filing={filing} fromHistory={!stored} loading={lossesLoading} losses={losses} toEdit={toEdit}
      items={plan.after.items} onSave={list => saveLosses(list, filing)}
    />
  );
  const disclaimer = <p className="rounded-card-sm border border-line bg-panel-2 px-4 py-3 text-tiny leading-relaxed text-faint">{t('txo_disclaimer')}</p>;

  // Plan Darmowy: ile da się zaoszczędzić; które pozycje i ile sprzedać — w Pro.
  if (!isPro) {
    const saving = lossSaving({ realized: pit.totals.income, year, losses, positions, today });
    const unpriced = positions.some(p => p.price == null || p.rate == null);
    const amount = v => (lossesLoading || pitLoading ? '…' : `${exact ? '' : '≈ '}${fmt(v, 0)} zł`);
    return (
      <div className="space-y-4">
        <YearEndBanner />
        <Card collapsible collapseKey="txo" title={t('txo_title')}>
          <div className="grid gap-3 px-4 pb-4 pt-1">
            <div className="grid grid-cols-2 gap-3">
              <Stat blur={isPrivate} label={t('txo_tax_year').replace('{year}', year)} value={amount(plan.now.tax)} />
              <Stat blur={isPrivate} label={t('txo_free_saving')} value={amount(saving)} tone={saving > 0 ? 'up' : undefined} />
            </div>
            <p className="text-small text-dim">{t(saving > 0 ? 'txo_free_how' : 'txo_free_zero')}{unpriced && ` ${t('txo_free_unpriced')}`}</p>
            <ProHint>{t('pro_f_tax_hint')}</ProHint>
          </div>
        </Card>
        {priorLosses}
        {disclaimer}
      </div>
    );
  }

  const toggle = key => setSelection(s => {
    const next = { ...s };
    if (next[key]) delete next[key];
    else next[key] = { qty: positions.find(p => p.key === key)?.qty ?? 0 };
    return next;
  });
  const setSel = (key, sel) => setSelection(s => ({ ...s, [key]: sel }));
  const toggleOpen = key => setExpanded(e => {
    const n = new Set(e);
    if (n.has(key)) n.delete(key); else n.add(key);
    return n;
  });

  const maxBar = Math.max(1, Math.abs(pit.totals.income), Math.abs(plan.selected), plan.after.deduction, plan.after.base);
  const bars = [
    { label: t('txo_bar_realized'), value: pit.totals.income, tone: 'bg-dim', strong: true },
    { label: t('txo_bar_selected'), value: plan.selected, tone: plan.selected < 0 ? 'bg-up' : 'bg-down' },
    { label: t('txo_bar_losses'), value: -plan.after.deduction, tone: 'bg-up', pending: lossesLoading },
    { label: t('txo_bar_base'), value: plan.after.base, tone: 'bg-fg', strong: true, whole: true, pending: lossesLoading },
    { label: t('txo_bar_tax'), value: plan.after.tax, tone: 'bg-warn', strong: true, whole: true, pending: lossesLoading },
  ];
  const expiring = plan.after.items.filter(i => i.lastYear);
  const oneTime = plan.after.items.filter(i => i.usesOneTime);
  const posKey = { one: 'txo_selected_one', few: 'txo_selected_few' }[new Intl.PluralRules(locale).select(plan.count)] ?? 'txo_selected_many';

  return (
    <div className="space-y-4">
      <YearEndBanner />

      <Card collapsible collapseKey="txo" title={t('txo_title')}>
        <div className="space-y-4 px-4 pb-4 pt-1">
          <p className="text-small text-dim">{t('txo_intro')}</p>
          <div className="rounded-card-sm border border-line bg-panel-2 p-4">
            <p className="text-small text-dim">{t('txo_tax_year').replace('{year}', year)}</p>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className={cx('text-[28px] font-bold leading-tight text-fg', blur)} data-testid="txo-tax">
                {lossesLoading ? '…' : `${exact ? '' : '≈ '}${fmt(plan.after.tax, 0)} zł`}
              </span>
              {plan.count > 0 && plan.taxDelta !== 0 && (
                <Badge tone={plan.taxDelta < 0 ? 'up' : 'down'} className={blur}>
                  {t('txo_vs_now').replace('{v}', signed(plan.taxDelta, 0))}
                </Badge>
              )}
            </div>
            <dl className="mt-4 space-y-2.5">
              {bars.map(b => (
                <div key={b.label} className="grid grid-cols-[minmax(0,9.5rem)_1fr_auto] items-center gap-3 max-sm:grid-cols-[minmax(0,1fr)_auto]">
                  <dt className={cx('text-small', b.strong ? 'font-semibold text-fg' : 'text-dim')}>{b.label}</dt>
                  <div className="h-2 rounded-full bg-line max-sm:col-span-2 max-sm:row-start-2" aria-hidden>
                    <div className={cx('h-2 rounded-full', b.tone)} style={{ width: `${Math.min(100, (Math.abs(b.value) / maxBar) * 100)}%` }} />
                  </div>
                  <dd className={cx('text-right text-small tabular-nums', b.strong ? 'font-semibold text-fg' : 'text-dim', blur)}>
                    {b.pending ? '…' : b.whole ? `${fmt(b.value, 0)} zł` : signed(b.value)}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <p className="text-small text-faint">
            {exact ? t('tax_pit38_basis') : t('tax_pit38_approx')}{' '}
            <Link to="/closed" className="font-semibold text-accent-text hover:underline">{t('tax_pit38_link')}</Link>
          </p>

          {expiring.map(i => (
            <Callout key={i.year} tone="warn" icon={Hourglass}>
              {t('txo_expiring').replace('{amount}', fmt(i.remaining, 0)).replace('{year}', i.year).replace('{now}', year)}
              {i.expiring > 0.5 && ` ${t('txo_expiring_lost').replace('{amount}', fmt(i.expiring, 0))}`}
            </Callout>
          ))}
          {oneTime.length > 0 && (
            <Callout tone="info" icon={Info}>
              {t('txo_one_time').replace('{years}', oneTime.map(i => i.year).join(', '))}
            </Callout>
          )}
          {plan.newLoss > 0 && (
            <Callout tone="info" icon={Info}>{t('txo_new_loss').replace('{amount}', fmt(plan.newLoss, 0))}</Callout>
          )}
          {plan.count > 0 && plan.taxDelta < 0 && (
            <Callout tone="up" icon={Lightbulb}>{t('txo_rebuy')}</Callout>
          )}
        </div>
      </Card>

      <Card collapsible collapseKey="txo_positions"
        title={t('txo_positions')}
        fullTitle={t('txo_positions')}
        actions={(
          <SegmentedControl
            aria-label={t('txo_positions')}
            value={side ?? (losers.length ? 'losses' : 'gains')}
            onChange={setSide}
            options={[
              { value: 'losses', label: `${t('txo_tab_losses')} (${losers.length})` },
              { value: 'gains', label: `${t('txo_tab_gains')} (${winners.length})` },
            ]}
          />
        )}
      >
        {shown.length === 0 ? (
          <EmptyState icon={Sprout} title={side === 'gains' ? t('txo_no_gains') : t('tax_opt_no_losses')} className="py-8" />
        ) : (
          <div>
            <div className="hidden grid-cols-[2rem_1fr_7rem_8rem_7rem] gap-3 border-b border-line px-4 py-2 text-tiny font-semibold uppercase tracking-wide text-faint sm:grid">
              <span />
              <span>{t('txo_col_instrument')}</span>
              <span className="text-right">{t('txo_col_value')}</span>
              <span className="text-right">{t('txo_col_result')}</span>
              <span className="text-right">{t('txo_col_tax')}</span>
            </div>
            <Fold id="tax_positions" total={shown.length}>{folded => (
            <ul>
              {/* Zaznaczone zostają widoczne — liczą się do sumy pod listą. */}
              {(folded ? shown.filter((r, i) => i < 10 || selection[r.key]) : shown).map(r => (
                <PositionRow
                  key={r.key} r={r} t={t} fmt={fmt} signed={signed} fmtDate={fmtDate} blur={blur} today={today}
                  checked={!!selection[r.key]} open={expanded.has(r.key)}
                  onToggle={() => toggle(r.key)} onOpen={() => toggleOpen(r.key)} onSel={sel => setSel(r.key, sel)}
                  sel={selection[r.key]}
                />
              ))}
            </ul>
            )}</Fold>
            {plan.count > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-line px-4 py-3 text-small font-semibold text-fg">
                <span>{t(posKey).replace('{n}', plan.count)}</span>
                <span className="flex gap-4 tabular-nums">
                  <span className={cx(plan.selected < 0 ? 'text-down' : 'text-up', blur)}>{signed(plan.selected)}</span>
                  <span className={cx(plan.taxDelta < 0 ? 'text-up' : plan.taxDelta > 0 ? 'text-down' : 'text-dim', blur)} data-testid="txo-delta">
                    {signed(plan.taxDelta, 0)}
                  </span>
                </span>
              </div>
            )}
          </div>
        )}
      </Card>

      {priorLosses}
      {disclaimer}
    </div>
  );
}

function PositionRow({ r, t, fmt, signed, fmtDate, blur, today, checked, open, onToggle, onOpen, onSel, sel }) {
  const lotsMode = !!sel?.lots;
  const sale = r.sale ?? r.full;
  const partial = checked && sale.qty < r.qty - 1e-9;
  const late = r.sellBy && r.sellBy < today;
  const qtyStr = q => String(+q.toFixed(6)).replace('.', ',');
  return (
    <li className="border-b border-line last:border-b-0">
      <div className="grid grid-cols-[2rem_1fr_auto] items-center gap-x-3 gap-y-1 px-4 py-3 sm:grid-cols-[2rem_1fr_7rem_8rem_7rem]">
        <label className="-m-1 grid min-h-11 cursor-pointer place-items-center justify-start p-1">
          <input
            type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={checked} onChange={onToggle}
            aria-label={t('txo_select').replace('{symbol}', r.symbol)}
          />
        </label>
        <button type="button" onClick={onOpen} aria-expanded={open} className="flex min-w-0 items-center gap-2 text-left"
          aria-label={t('txo_details').replace('{symbol}', r.symbol)}>
          <ChevronRight size={15} aria-hidden className={cx('shrink-0 text-faint transition', open && 'rotate-90')} />
          <TickerLogo symbol={r.symbol} size={30} />
          <span className="min-w-0">
            <span className="block truncate font-semibold text-fg">{r.name}</span>
            <span className="block truncate text-small text-faint">
              {[r.name !== r.symbol && r.symbol, r.portfolioName].filter(Boolean).join(' · ')}
              {r.sellBy && <>{(r.name !== r.symbol || r.portfolioName) && ' · '}{late ? t('tax_opt_next_year') : t('txo_sell_by').replace('{date}', fmtDate(r.sellBy, false))}</>}
            </span>
          </span>
        </button>
        <span className={cx('hidden text-right tabular-nums text-fg sm:block', blur)}>{sale.value == null ? '—' : `${fmt(sale.value)} zł`}</span>
        <span className={cx('text-right tabular-nums max-sm:col-start-2 max-sm:row-start-2 max-sm:text-left max-sm:text-small', (sale.result ?? 0) < 0 ? 'text-down' : 'text-up', blur)}>
          {sale.approx || r.rate == null ? '≈ ' : ''}{signed(sale.result)}
          {partial && <span className="block text-tiny text-faint">{t('txo_partial').replace('{q}', qtyStr(sale.qty)).replace('{all}', qtyStr(r.qty))}</span>}
        </span>
        <span className={cx('text-right font-semibold tabular-nums max-sm:col-start-3 max-sm:row-span-2 max-sm:row-start-1',
          r.taxDelta < 0 ? 'text-up' : r.taxDelta > 0 ? 'text-down' : 'text-faint', !checked && 'opacity-60', blur)}>
          {r.taxDelta == null ? '—' : signed(r.taxDelta, 0)}
        </span>
      </div>

      {open && (
        <div className="space-y-3 bg-panel-2 px-4 py-3 sm:pl-14">
          {r.price == null && <Callout tone="warn" icon={TriangleAlert}>{t('txo_no_price')}</Callout>}
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-small text-dim">
              <span className="mb-1 block">{t('txo_qty')}</span>
              <div className={cx('w-32', blur, 'focus-within:!filter-none')}><Input
                type="number" inputMode="decimal" min="0" max={r.qty} step="any"
                disabled={lotsMode}
                value={checked && !lotsMode ? sel.qty : r.qty}
                onChange={e => onSel({ qty: Math.min(r.qty, Math.max(0, Number(e.target.value) || 0)) })}
                aria-label={t('txo_qty_for').replace('{symbol}', r.symbol)}
              /></div>
            </label>
            <span className="pb-2 text-small text-faint"><span className={blur}>{t('txo_of').replace('{all}', qtyStr(r.qty))}</span> · FIFO</span>
            {r.lots.length > 1 && (
              <Button size="sm" variant="secondary" onClick={() => onSel(lotsMode
                ? { qty: r.qty }
                : { lots: Object.fromEntries(r.lots.map(l => [l.id, l.qty])) })}>
                {lotsMode ? t('txo_use_fifo') : t('txo_pick_lots')}
              </Button>
            )}
          </div>
          <ul className="divide-y divide-line rounded-card-sm border border-line bg-panel">
            {r.lots.map(l => {
              const picked = lotsMode ? (sel.lots[l.id] ?? 0) : null;
              return (
                <li key={l.id} className="flex items-center gap-3 px-3 py-2 text-small">
                  {lotsMode && (
                    <input
                      type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={picked > 0}
                      onChange={e => onSel({ lots: { ...sel.lots, [l.id]: e.target.checked ? l.qty : 0 } })}
                      aria-label={t('txo_lot_select').replace('{date}', l.date ? fmtDate(l.date) : '—')}
                    />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block text-fg">{l.date ? t('txo_lot').replace('{date}', fmtDate(l.date)) : t('txo_lot_unknown')}</span>
                    <span className={cx('block text-small text-faint', blur)}>
                      {qtyStr(l.qty)} × {fmt(l.price)} {r.currency}{r.currency !== 'PLN' && l.rate ? ` · NBP ${l.rate.toFixed(4).replace('.', ',')}` : ''}
                    </span>
                  </span>
                  <span className={cx('tabular-nums', (l.result ?? 0) < 0 ? 'text-down' : 'text-up', blur)}>{l.approx ? '≈ ' : ''}{signed(l.result)}</span>
                </li>
              );
            })}
          </ul>
          {lotsMode && <p className="text-small text-faint">{t('txo_lots_note')}</p>}
        </div>
      )}
    </li>
  );
}
