// src/pages/Transactions.jsx
import { useMemo, useState } from 'react';
import { ShoppingCart, HandCoins, Coins, Wallet, Download, Upload, Plus, ArrowLeftRight, Info, Trash2, TriangleAlert, Tag, Ellipsis, History } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { usePrivacy } from '../context/PrivacyContext';
import { useLanguage, useT } from '../context/LanguageContext';
import TickerLogo from '../components/shared/TickerLogo';
import EtfBadge from '../components/shared/EtfBadge.jsx';
import { PageSkeleton } from '../components/RouteFallback';
import { Badge, Button, Callout, Card, EmptyState, IconButton, Stat, Table, Tabs, TabPanel, Menu, SegmentedControl } from '../components/ui';
import { cx } from '../components/ui/cx.js';
import ConfirmModal from '../components/ConfirmModal';
import { useToast } from '../context/ToastContext';
import { isCfd, normalizeType, txShown, last30Totals } from '../utils/transactions.js';
import { exportTransactions } from '../utils/exporters.js';
import { positionMismatches } from '../utils/ledger.js';
import AddTransactionModal from './transactions/AddTransactionModal.jsx';
import ChangeLogModal from '../components/ChangeLogModal';
import { currencyLabel, isAggregateView } from '../utils/portfolioView.js';
import useQuickAction from '../hooks/useQuickAction.js';
import { allLabels } from '../utils/labels.js';
import LabelsModal from './transactions/LabelsModal.jsx';
import DividendGroups from './transactions/DividendGroups.jsx';

const TYPE_TONE = { BUY: 'up', SELL: 'down', DIV: 'info', CASH: 'warn' };
const TYPE_LABEL = { BUY: 'type_buy', SELL: 'type_sell', DIV: 'type_div', CASH: 'type_cash', SPLIT: 'tx_type_split' };

function fmtDate(d, locale) {
  if (!d) return '—';
  const dt = new Date(d);
  return isNaN(dt) ? d : dt.toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' });
}
function fmt(n, decimals, locale) {
  if (n == null || isNaN(n)) return '—';
  return n.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

export default function Transactions() {
  const { transactions = [], portfolio = [], loading, addTransaction, deleteTransaction, setTransactionLabels, activePortfolioId, displayCurrency, fxRates, canWrite, shared, activePortfolio } = useApp();
  const { isPrivate } = usePrivacy();
  const { locale } = useLanguage();
  const t = useT();
  const [filter, setFilter] = useState('all');
  const [divView, setDivView] = useState('companies');
  // true albo wstępne wypełnienie formularza (uzupełnianie historii).
  const [showLog, setShowLog] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [confirmDel, setConfirmDel] = useState(null);
  const { showToast } = useToast();
  const quickAction = useQuickAction();
  const [label, setLabel] = useState('');
  const [labelTarget, setLabelTarget] = useState(null);
  const labels = useMemo(() => allLabels(transactions), [transactions]);
  const activeLabel = labels.includes(label) ? label : '';

  const currLabel = displayCurrency === 'PLN' ? 'zł' : displayCurrency;
  const stats = useMemo(() => last30Totals(transactions, fxRates, displayCurrency), [transactions, fxRates, displayCurrency]);

  const counts = useMemo(() => {
    const c = { BUY: 0, SELL: 0, DIV: 0, CASH: 0 };
    for (const tx of transactions) { const k = normalizeType(tx.type); if (k in c) c[k]++; }
    return c;
  }, [transactions]);

  // Najnowsze na górze, także w obrębie dnia (dopisywane są na końcu listy); brak daty na końcu.
  const sorted = useMemo(() => {
    const base = transactions.filter(tx => (filter === 'all' || normalizeType(tx.type) === filter)
      && (!activeLabel || (tx.labels ?? []).includes(activeLabel)));
    return base.reverse().sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  }, [transactions, filter, activeLabel]);

  // W widoku „Wszystkie" pozycje różnych portfeli są zsumowane — porównanie
  // ma sens tylko dla jednego portfela.
  const mismatches = useMemo(
    () => (canWrite ? positionMismatches(transactions, portfolio) : []),
    [canWrite, transactions, portfolio],
  );

  if (loading && !transactions.length) return <PageSkeleton />;

  const tabs = [
    { value: 'all', label: t('nav_all'), count: transactions.length },
    { value: 'BUY', label: t('type_buy'), count: counts.BUY },
    { value: 'SELL', label: t('type_sell'), count: counts.SELL },
    { value: 'DIV', label: t('nav_dividends'), count: counts.DIV },
    { value: 'CASH', label: t('type_cash'), count: counts.CASH },
  ];

  const blur = isPrivate ? 'privacy-blur' : undefined;
  // CFD: kurs to punkty, nie kwota; przy zamknięciu liczy się jego wynik.
  const cfdQuote = tx => isCfd(tx) && normalizeType(tx.type) !== 'CASH';
  const shown = tx => {
    const v = txShown(tx);
    return v == null ? '—' : `${cfdQuote(tx) && v > 0 ? '+' : ''}${fmt(v, 2, locale)} ${currencyLabel(tx.currency ?? '')}`;
  };
  const columns = [
    {
      key: 'date', header: t('col_date'), sortable: true, firstDir: 'desc',
      render: tx => <span className="text-small text-dim">{fmtDate(tx.date, locale)}</span>,
    },
    {
      key: 'type', header: t('col_type'), sortable: true, value: tx => normalizeType(tx.type),
      render: tx => {
        const k = normalizeType(tx.type);
        return <Badge tone={TYPE_TONE[k] ?? 'neutral'}>{TYPE_LABEL[k] ? t(TYPE_LABEL[k]) : k}</Badge>;
      },
    },
    {
      key: 'symbol', header: t('col_symbol'), sortable: true, mobile: 'title',
      render: tx => (
        <span className="flex min-w-0 items-center gap-2">
          {tx.symbol
            ? <TickerLogo symbol={tx.symbol} />
            : <span className="ticker-logo" aria-hidden><Wallet size={14} /></span>}
          <span className="text-ui font-semibold text-fg">{tx.symbol || (normalizeType(tx.type) === 'CASH' ? t('type_cash') : '—')}</span>
          {isCfd(tx) ? <Badge>CFD</Badge> : tx.symbol && <EtfBadge symbol={tx.symbol} name={tx.name} />}
          {tx.name && tx.name !== tx.symbol && <span className="truncate text-tiny font-normal text-faint">{tx.name}</span>}
          {isAggregateView(activePortfolioId) && tx._portfolioName && <Badge>{tx._portfolioName}</Badge>}
        </span>
      ),
    },
    {
      key: 'qty', header: t('qty_short'), align: 'right', sortable: true, firstDir: 'desc',
      render: tx => (tx.ratio > 0 ? `×${fmt(tx.ratio, tx.ratio % 1 === 0 ? 0 : 4, locale)}` : tx.qty != null ? <span className={blur}>{fmt(tx.qty, tx.qty % 1 === 0 ? 0 : 4, locale)}</span> : '—'),
    },
    {
      key: 'price', header: t('price_label'), align: 'right',
      render: tx => <span className={`text-dim ${blur ?? ''}`}>{tx.price != null ? `${fmt(tx.price, 2, locale)} ${cfdQuote(tx) ? '' : currencyLabel(tx.currency ?? '')}` : '—'}</span>,
    },
    {
      // Kwota w walucie transakcji, ale sortowanie po wartości w PLN —
      // inaczej 100 $ stało obok 100 zł jak równa kwota.
      key: 'value', header: t('col_value'), align: 'right', sortable: true, firstDir: 'desc', mobile: 'aside',
      value: tx => (txShown(tx) ?? 0) * (fxRates[tx.currency] ?? 1),
      render: tx => <span className={`font-semibold ${blur ?? ''}`}>{shown(tx)}</span>,
    },
    {
      key: 'note', header: t('col_note'),
      render: tx => (
        <span className="flex flex-wrap items-center gap-1 text-tiny text-faint">
          {(tx.labels ?? []).map(l => <Badge key={l} tone="info">{l}</Badge>)}
          {tx.note || (tx.labels?.length ? '' : '—')}
        </span>
      ),
    },
    ...(canWrite ? [{
      key: 'actions', header: <span className="sr-only">{t('delete')}</span>, align: 'right',
      render: tx => tx.id && (
        <span className="inline-flex gap-1">
          <IconButton size="sm" icon={Tag} label={t('lbl_edit_title')} onClick={() => setLabelTarget(tx)} />
          <IconButton size="sm" icon={Trash2} label={t('delete')} onClick={() => setConfirmDel(tx)} />
        </span>
      ),
    }] : []),
  ];

  const rowMenu = tx => canWrite && tx.id && (
    <Menu
      align="right"
      label={t('tx_actions')}
      items={[
        { label: t('lbl_edit_title'), icon: Tag, onSelect: () => setLabelTarget(tx) },
        { label: t('delete'), icon: Trash2, danger: true, onSelect: () => setConfirmDel(tx) },
      ]}
      trigger={<IconButton icon={Ellipsis} size="sm" label={`${t('tx_actions')}: ${tx.symbol || t('type_cash')} ${fmtDate(tx.date, locale)}`} className="-mr-2" />}
    />
  );

  // Telefon: transakcja w dwóch wierszach (wcześniej ~145 px z pustą „Notatką”).
  const mobileRow = tx => {
    const k = normalizeType(tx.type);
    const cur = currencyLabel(tx.currency ?? '');
    const detail = tx.ratio > 0 ? `×${fmtQty(tx.ratio)}` : tx.symbol && tx.qty != null && tx.price != null ? `${fmtQty(tx.qty)} × ${fmt(tx.price, 2, locale)}${cfdQuote(tx) ? '' : ` ${cur}`}` : null;
    return (
      <div className="flex items-center gap-3">
        {tx.symbol ? <TickerLogo symbol={tx.symbol} size={36} /> : <span className="ticker-logo" aria-hidden><Wallet size={15} /></span>}
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="truncate text-[15px] font-semibold text-fg">{tx.symbol || t('type_cash')}</span>
            {tx.symbol && !isCfd(tx) && <EtfBadge symbol={tx.symbol} name={tx.name} />}
            <Badge tone={TYPE_TONE[k] ?? 'neutral'}>{TYPE_LABEL[k] ? t(TYPE_LABEL[k]) : k}</Badge>
          </div>
          <div className="text-small text-dim">{fmtDate(tx.date, locale)}</div>
          {(tx.note || tx.labels?.length > 0 || (isAggregateView(activePortfolioId) && tx._portfolioName)) && (
            <div className="mt-0.5 flex flex-wrap items-center gap-1 text-tiny text-faint">
              {isAggregateView(activePortfolioId) && tx._portfolioName && <Badge>{tx._portfolioName}</Badge>}
              {(tx.labels ?? []).map(l => <Badge key={l} tone="info">{l}</Badge>)}
              {tx.note}
            </div>
          )}
        </div>
        <span className={cx('shrink-0 text-right tabular-nums', blur)}>
          <span className="block text-[15px] font-semibold text-fg">{shown(tx)}</span>
          {detail && <span className="block text-small text-dim">{detail}</span>}
        </span>
        {rowMenu(tx)}
      </div>
    );
  };

  const fmtQty = n => fmt(n, n % 1 === 0 ? 0 : 4, locale);
  // Brakujący zakup albo sprzedaż — tylko do historii, pozycja bez zmian.
  const fillHistory = m => setShowAdd({
    type: m.portfolio > m.history ? 'BUY' : 'SELL',
    symbol: m.symbol,
    qty: String(+Math.abs(m.portfolio - m.history).toFixed(8)),
    price: m.portfolio > m.history && m.avgPrice != null ? String(m.avgPrice) : '',
    currency: m.currency || 'PLN',
    positions: false,
    cash: false,
  });

  const empty = (
    <EmptyState
      icon={ArrowLeftRight}
      title={filter === 'all' ? t('tx_empty_title') : t('tx_empty_filtered')}
      description={filter === 'all' ? t('tx_empty_hint') : undefined}
      action={filter === 'all' && canWrite && (
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="primary" icon={Upload} onClick={() => quickAction('import')}>{t('imp_title')}</Button>
          <Button icon={Plus} onClick={() => setShowAdd(true)}>{t('add_transaction_title')}</Button>
        </div>
      )}
    />
  );

  return (
    <div className="space-y-4">
      {/* Bez ruchu w ostatnich 30 dniach cztery zera nic nie mówią. */}
      {(stats.buy || stats.sell || stats.div || stats.cash) !== 0 && (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat blur={isPrivate} icon={ShoppingCart} label={t('buys_30d')} value={`${fmt(stats.buy, 2, locale)} ${currLabel}`} />
        <Stat blur={isPrivate} icon={HandCoins} label={t('sells_30d')} value={`${fmt(stats.sell, 2, locale)} ${currLabel}`} />
        <Stat blur={isPrivate} icon={Coins} label={t('divs_30d')} value={`${fmt(stats.div, 2, locale)} ${currLabel}`} />
        <Stat blur={isPrivate} icon={Wallet} label={t('cash_30d')} value={`${fmt(stats.cash, 2, locale)} ${currLabel}`} />
      </div>
      )}

      {/* W widoku „Wszystkie" zapis i tak jest zablokowany (AppContext) —
          wcześniej użytkownik dowiadywał się o tym dopiero po wypełnieniu
          formularza. */}
      {!canWrite && !shared && <Callout tone="info" icon={Info}>{t('tx_pick_portfolio')}</Callout>}

      {mismatches.length > 0 && (
        <Callout tone="warn" icon={TriangleAlert} title={t('tx_mismatch_title')}>
          <p>{t('tx_mismatch_desc')}</p>
          <ul className="mt-2 divide-y divide-line">
            {mismatches.map(m => (
              <li key={m.symbol} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span>
                  <span className="font-semibold text-fg">{m.symbol}</span>
                  <span className="ml-2 text-faint">{t('tx_mismatch_row').replace('{h}', fmtQty(m.history)).replace('{p}', fmtQty(m.portfolio))}</span>
                </span>
                <Button size="sm" onClick={() => fillHistory(m)}>{t('tx_mismatch_fix')}</Button>
              </li>
            ))}
          </ul>
        </Callout>
      )}

      <Card
        title={`${t('transactions_label')} · ${sorted.length}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {activePortfolio && <Button size="sm" icon={History} onClick={() => setShowLog(true)}>{t('chg_title')}</Button>}
            <Button size="sm" icon={Download} disabled={!sorted.length} onClick={() => exportTransactions(sorted, t, 'csv')}>{t('tx_export_csv')}</Button>
            <Button size="sm" icon={Upload} disabled={!canWrite} title={canWrite ? undefined : t('tx_pick_portfolio')} onClick={() => quickAction('import')}>{t('imp_title')}</Button>
            <Button size="sm" variant="primary" icon={Plus} disabled={!canWrite} title={canWrite ? undefined : t('tx_pick_portfolio')} onClick={() => setShowAdd(true)}>{t('add')}</Button>
          </div>
        }
      >
        <div className="px-4 pt-2">
          <Tabs id="tx" tabs={tabs} value={filter} onChange={setFilter} />
          {labels.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-2" role="group" aria-label={t('lbl_filter')}>
              <Tag size={13} aria-hidden className="text-faint" />
              {labels.map(l => (
                <Button key={l} size="sm" variant={activeLabel === l ? 'primary' : 'secondary'} aria-pressed={activeLabel === l} onClick={() => setLabel(activeLabel === l ? '' : l)}>{l}</Button>
              ))}
            </div>
          )}
        </div>
        <TabPanel tabsId="tx" value={filter}>
        {filter === 'DIV' && sorted.length > 0 && (
          <div className="px-4 py-3">
            <SegmentedControl aria-label={t('tx_div_view')} value={divView} onChange={setDivView} options={[{ value: 'companies', label: t('div_tab_companies') }, { value: 'all', label: t('div_tab_history') }]} />
          </div>
        )}
        {filter === 'DIV' && divView === 'companies' && sorted.length > 0
          ? <DividendGroups dividends={sorted} fxRates={fxRates} displayCurrency={displayCurrency} blur={blur} rowMenu={rowMenu} />
          : <Table
          columns={columns}
          rows={sorted}
          rowKey={tx => tx.id ?? `${tx.date}|${tx.type}|${tx.symbol}|${tx.qty}|${tx.price}`}
          defaultSort={{ key: 'date', dir: 'desc' }}
          pageSize={50}
          mobileRow={mobileRow}
          empty={empty}
        />}
        </TabPanel>
      </Card>

      {showLog && <ChangeLogModal portfolio={activePortfolio} onClose={() => setShowLog(false)} />}
      {showAdd && (
        <AddTransactionModal
          initial={showAdd === true ? null : showAdd}
          onSave={addTransaction}
          onClose={() => setShowAdd(false)}
        />
      )}
      {confirmDel && (
        <ConfirmModal
          message={t('tx_delete_confirm')
            .replace('{type}', (TYPE_LABEL[normalizeType(confirmDel.type)] ? t(TYPE_LABEL[normalizeType(confirmDel.type)]) : confirmDel.type).toLowerCase())
            .replace('{symbol}', confirmDel.symbol || t('type_cash'))
            .replace('{date}', fmtDate(confirmDel.date, locale))}
          detail={confirmDel.effect ? t('tx_delete_reverts') : t('tx_delete_history_only')}
          confirmLabel={t('delete_btn')}
          onConfirm={() => { const id = confirmDel.id; setConfirmDel(null); deleteTransaction(id).catch(e => showToast(e.message, { type: 'error' })); }}
          onCancel={() => setConfirmDel(null)}
        />
      )}
      {labelTarget && (
        <LabelsModal
          tx={labelTarget}
          known={labels}
          onSave={(next, whole) => setTransactionLabels(
            whole ? transactions.filter(x => x.symbol === labelTarget.symbol && x.id).map(x => x.id) : [labelTarget.id],
            next,
          )}
          onClose={() => setLabelTarget(null)}
        />
      )}
    </div>
  );
}
