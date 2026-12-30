import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CircleCheck, ClipboardPaste, FileText, Info, RotateCcw, Scale, TriangleAlert, Undo2, Upload } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useLanguage, useT } from '../context/LanguageContext';
import { loadDayRates } from '../services/dayRates.js';
import { formatDate, formatNumber } from '../utils/format.js';
import { pickSymbol } from '../utils/csvBrokers.js';
import { dedupeAgainstExisting } from '../utils/brokerDedupe.js';
import { applyBrokerQuantities } from '../utils/brokerReconcile.js';
import { combineSheets, isEmptyPortfolio, planImport, rewriteInfo, suggestApply } from '../utils/importApply.js';
import { isPositionList, readImportFile, readTableSource } from '../utils/importFile.js';
import { incompleteHistory } from '../utils/ledger.js';
import { fromQuote, withQuoteCurrency } from '../utils/quoteCurrency.js';
import { isAggregateView } from '../utils/portfolioView.js';
import { maskFileName } from '../utils/importNote.js';
import { lsSet } from '../utils/safeStorage.js';
import { CSV_FIELDS } from '../utils/transactionsCsv.js';
import { normalizeType } from '../utils/transactions.js';
import { Badge, Button, Callout, Field, FileDrop, Input, Modal, SegmentedControl, Select, Spinner, Table } from './ui';

const FIELD_LABEL = {
  date: 'col_date', type: 'col_type', symbol: 'col_symbol', name: 'col_name', isin: 'csv_isin', qty: 'col_qty', price: 'col_price',
  total: 'col_value', currency: 'col_currency', totalCurrency: 'csv_total_currency', fee: 'fee_label', tax: 'div_tax_label', note: 'col_note', exchange: 'csv_exchange',
};
const TYPE_TONE = { BUY: 'up', SELL: 'down', DIV: 'info', CASH: 'warn' };
const TYPE_LABEL = { BUY: 'type_buy', SELL: 'type_sell', DIV: 'type_div', CASH: 'type_cash' };

// Tickery wskazane przy poprzednich importach ({ ISIN albo nazwa: symbol }).
const SYMBOLS_KEY = 'myfund_csv_symbols';
// Bez samych końcówek giełdy („.DE”), które starsza wersja przyjmowała jako ticker.
const loadSymbols = () => { try { return Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem(SYMBOLS_KEY) || '{}')).filter(([, v]) => /^[^.]/.test(v))); } catch { return {}; } };

const search = async q => {
  const r = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(8000) });
  return r.ok ? (await r.json()).results ?? [] : [];
};
// Najpierw po ISIN, potem po nazwie; pusto, gdy nic nie pasuje do waluty.
async function suggest({ isin, name, symbol, currency, suffix }) {
  for (const q of [isin, symbol, name].filter(Boolean)) {
    const found = pickSymbol(await search(q).catch(() => []), currency, suffix);
    if (found) return found;
  }
  return '';
}

// Czy symbol ma notowania i w jakiej walucie. Przy awarii — pusto, bez fałszywych ostrzeżeń.
async function quoteInfo(symbols) {
  const out = {};
  for (let i = 0; i < symbols.length; i += 40) {
    try {
      const r = await fetch(`/api/quotes?format=map&symbols=${symbols.slice(i, i + 40).map(encodeURIComponent).join(',')}`, { signal: AbortSignal.timeout(15000) });
      if (!r.ok) continue;
      for (const [s, q] of Object.entries((await r.json()).quotes ?? {})) if (q) out[s] = { missing: !!q.notFound, currency: fromQuote(1, q.quote?.currency).currency };
    } catch { /* bez sprawdzenia */ }
  }
  return out;
}

// Jedno okno dla każdego pliku: rozpoznaje, co w nim jest, i pokazuje portfel po imporcie.
export default function ImportModal({ onClose }) {
  const t = useT();
  const { locale } = useLanguage();
  const navigate = useNavigate();
  const { transactions, portfolio, cash, portfolios, activePortfolioId, switchPortfolio, loading, canWrite, shared, fxRates, importTransactions, clearBrokerImport, saveHoldings, refresh } = useApp();
  const aggregate = isAggregateView(activePortfolioId);
  const accountCurrency = (shared ?? portfolios.find(p => p.id === activePortfolioId))?.currency;

  const [files, setFiles] = useState([]);
  const [sources, setSources] = useState(null);        // null: nic nie wczytano
  const [status, setStatus] = useState('');
  const [text, setText] = useState('');
  const [mappings, setMappings] = useState({});
  const [symbols, setSymbols] = useState(loadSymbols);
  const [renames, setRenames] = useState({});
  const [quotes, setQuotes] = useState({});
  const [dayFx, setDayFx] = useState(null);
  const [opened, setOpened] = useState({});            // dopasowanie kolumn rozwinięte przez użytkownika
  const [mode, setMode] = useState(null);              // null: domyślny dla tego portfela
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(null);
  const [error, setError] = useState('');

  // Jeden portfel: nie ma z czego wybierać.
  useEffect(() => { if (aggregate && portfolios.length === 1) switchPortfolio(portfolios[0].id); }, [aggregate, portfolios]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pliki czytamy od nowa po zmianie portfela: waluta wpłat zależy od waluty rachunku.
  useEffect(() => {
    if (!files.length) return undefined;
    let cancelled = false;
    setStatus('imp_reading');
    Promise.all(files.map(f => readImportFile(f, accountCurrency, s => { if (!cancelled) setStatus(s); })))
      .then(list => { if (!cancelled) { setSources(list.flat()); setStatus(''); } });
    return () => { cancelled = true; };
  }, [files, accountCurrency]);

  function reset() { setFiles([]); setSources(null); setStatus(''); setMappings({}); setOpened({}); setRenames({}); setMode(null); setError(''); }
  function pick(list) { reset(); setFiles(list); }

  const read = useMemo(() => (sources ?? []).map((s, i) => {
    if (s.kind !== 'table') return s;
    const mapping = mappings[i] ?? s.mapping;
    return { ...s, mapping, ...readTableSource({ rows: s.rows, mapping }, symbols) };
  }), [sources, mappings, symbols]);

  // Zestawienie to stan z jednego dnia — nie miesza się z historią.
  const statement = read.find(s => s.kind === 'statement');
  const { incoming: fresh, batch, lots, duplicates: known, hasCash } = useMemo(() => {
    const rename = list => list.map(x => (renames[x.symbol] ? { ...x, symbol: renames[x.symbol] } : x));
    if (statement) return { incoming: rename(statement.transactions), batch: [], lots: [], duplicates: 0, hasCash: true };
    // Waluta kupna z notowania, nie z sufiksu (CSPX.UK jest w dolarach). Tabela podaje swoją.
    const currencies = Object.fromEntries(Object.entries(quotes).filter(([, q]) => q.currency).map(([s, q]) => [s, q.currency]));
    const own = s => (s.kind === 'table' ? s : { ...s, transactions: withQuoteCurrency(s.transactions ?? [], currencies), lots: withQuoteCurrency(s.lots ?? [], currencies) });
    const parts = read.filter(s => s.kind !== 'error').map(own);
    const batch = rename(combineSheets(parts.map(s => s.transactions ?? []), parts.flatMap(s => s.lots ?? [])));
    const fresh = dedupeAgainstExisting(batch, transactions);
    return { incoming: fresh, batch, lots: rename(parts.flatMap(s => s.lots ?? [])), duplicates: batch.length - fresh.length, hasCash: batch.some(x => x.type === 'CASH') };
  }, [read, statement, renames, quotes, transactions]);

  const positionsOnly = !statement && lots.length > 0 && !read.some(s => s.transactions?.length);
  const state = { transactions, holdings: portfolio, cash };
  const empty = isEmptyPortfolio(state);
  // Plik z XTB z całą historią może zastąpić tę w portfelu; sami proponujemy to, gdy wczytała ją starsza wersja i nic spoza pliku nie zginie.
  const rewrite = useMemo(() => rewriteInfo({ transactions, holdings: portfolio }, batch, lots), [transactions, portfolio, batch, lots]);
  const rewriteSafe = rewrite?.covers && !rewrite.gone.length && !rewrite.outside.length;
  const suggested = positionsOnly ? (empty ? 'replace' : 'update') : rewrite?.legacy && rewriteSafe ? 'rewrite' : statement || suggestApply(state, fresh) ? 'apply' : 'history';
  const chosen = mode ?? suggested;
  const incoming = chosen === 'rewrite' ? batch : fresh, duplicates = chosen === 'rewrite' ? 0 : known;
  const rate = (c, date) => (c === 'PLN' ? 1 : dayFx?.[c]?.[date] ?? fxRates[c] ?? 1);
  const options = { lots, apply: chosen !== 'history', positionsOnly, replace: chosen === 'replace', rewrite: chosen === 'rewrite', rate };
  const plan = useMemo(
    () => (canWrite && sources && !loading ? planImport(state, { ...options, incoming }) : null),
    [canWrite, sources, loading, transactions, portfolio, cash, incoming, lots, chosen, positionsOnly, dayFx, fxRates], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Zakup w walucie, której nie było na koncie: potrzebny kurs z dnia zakupu.
  const needRates = !!plan?.converted && !dayFx;
  useEffect(() => {
    if (!needRates) return undefined;
    let cancelled = false;
    const all = [...transactions, ...incoming];
    const codes = [...new Set(all.flatMap(x => [x.currency, x.cashCurrency]))].filter(c => c && c !== 'PLN');
    loadDayRates(codes, [...new Set(all.map(x => x.date))].sort()).then(fx => { if (!cancelled) setDayFx(fx); });
    return () => { cancelled = true; };
  }, [needRates]); // eslint-disable-line react-hooks/exhaustive-deps

  // Podpowiedzi tickerów z wyszukiwarki, po cztery naraz.
  const unresolved = read.flatMap(s => s.unresolved ?? []);
  const asked = useRef(new Set());
  const [suggesting, setSuggesting] = useState(0);
  const todo = unresolved.filter(u => symbols[u.key] == null && !asked.current.has(u.key));
  const todoKey = todo.map(u => u.key).join('|');
  useEffect(() => {
    const queue = [...todo];
    queue.forEach(u => asked.current.add(u.key));
    const worker = async () => {
      for (let u = queue.shift(); u; u = queue.shift()) {
        const symbol = await suggest(u);
        if (symbol) setSymbols(prev => (prev[u.key] == null ? { ...prev, [u.key]: symbol } : prev));
      }
    };
    if (!queue.length) return;
    setSuggesting(n => n + 1);
    Promise.all([1, 2, 3, 4].map(worker)).finally(() => setSuggesting(n => n - 1));
  }, [todoKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Notowania wszystkich spółek z pliku.
  const inFile = useMemo(() => [...new Set(read.flatMap(s => [...(s.transactions ?? []), ...(s.lots ?? [])]).map(x => x.symbol).filter(Boolean))].sort(), [read]);
  const checked = useRef(new Set());
  const [checking, setChecking] = useState(false);
  const toCheck = [...new Set([...inFile, ...Object.values(renames)])].filter(s => s && !checked.current.has(s));
  const checkKey = toCheck.join();
  useEffect(() => {
    if (!checkKey) return undefined;
    // Wpisywany ticker: czekamy, aż będzie cały.
    const timer = setTimeout(() => {
      toCheck.forEach(s => checked.current.add(s));
      setChecking(true);
      quoteInfo(toCheck).then(q => setQuotes(prev => ({ ...prev, ...q }))).finally(() => setChecking(false));
    }, 400);
    return () => clearTimeout(timer);
  }, [checkKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Zanim wiadomo, jakie to tickery i w jakiej walucie są notowane, zapis byłby niepełny albo w złej walucie.
  const waiting = needRates || checking || !!checkKey || suggesting > 0;
  const held = new Set(portfolio.map(h => h.symbol));
  // Do poprawienia warto dać tylko to, co zostaje w portfelu; dawno sprzedane i tak nie ma dziś kursu.
  const after = new Set((plan?.holdings ?? []).map(h => h.symbol));
  const noQuote = inFile.filter(s => quotes[s]?.missing && !held.has(s) && after.has(renames[s] || s));

  const changes = useMemo(() => {
    if (!plan) return [];
    const now = new Map(portfolio.map(h => [h.symbol, h.qty])), next = new Map(plan.holdings.map(h => [h.symbol, h]));
    return [...new Set([...next.keys(), ...now.keys()])]
      .map(s => ({ symbol: s, from: now.get(s) ?? 0, to: next.get(s)?.qty ?? 0, avgPrice: next.get(s)?.avgPrice, currency: next.get(s)?.currency }))
      .filter(c => Math.abs(c.from - c.to) > 1e-6).sort((a, b) => a.symbol.localeCompare(b.symbol));
  }, [plan, portfolio]);
  const cashNow = Object.entries(plan?.cash ?? {}).filter(([c, v]) => Math.abs(v) >= 0.005 || Math.abs(cash[c] ?? 0) >= 0.005);
  const cashMoved = cashNow.some(([c, v]) => Math.abs(v - (cash[c] ?? 0)) >= 0.005);
  const nothing = !plan?.added && !changes.length && !cashMoved;
  const usable = read.some(s => s.kind !== 'error');

  async function handleImport() {
    setSaving(true); setError('');
    try {
      const r = await importTransactions(incoming, options);
      if (unresolved.length) lsSet(SYMBOLS_KEY, JSON.stringify(Object.fromEntries(Object.entries(symbols).filter(([, v]) => /^[^.]/.test(v) && !quotes[v]?.missing))));
      setDone({ ...r, positions: plan.holdings.length, gaps: [...incompleteHistory(plan.transactions, plan.holdings)].sort(), apply: options.apply, diffs: !empty && options.apply ? plan.diffs ?? [] : [], fixed: false });
      refresh();
    } catch (e) {
      setError(e.response?.data?.error ?? e.message ?? t('save_error'));
    } finally {
      setSaving(false);
    }
  }
  async function act(work) {
    setSaving(true); setError('');
    try { await work(); } catch (e) { setError(e.response?.data?.error ?? e.message ?? t('save_error')); } finally { setSaving(false); }
  }

  const fmtQty = q => q.toLocaleString(locale, { maximumFractionDigits: 4 });
  const sourceLabel = s => (s.kind === 'xtb' ? `XTB · ${s.type === 'closed_positions' ? 'Closed Positions' : 'Cash Operations'}`
    : s.kind === 'open' ? 'XTB · Open Positions' : s.kind === 'statement' ? `${t('import_kind_statement')} XTB · ${formatDate(s.date, locale)}`
      : t(isPositionList(s.mapping) ? 'imp_kind_positions' : 'imp_kind_history'));
  const sourceCount = s => (s.lots?.length ? t('imp_n_lots').replace('{n}', s.lots.length) : t('imp_n_tx').replace('{n}', s.transactions?.length ?? 0));

  const txColumns = [
    { key: 'date', header: t('col_date'), render: r => <span className="text-small text-dim">{formatDate(r.date, locale)}</span> },
    { key: 'type', header: t('col_type'), render: r => { const k = normalizeType(r.type); return <Badge tone={TYPE_TONE[k] ?? 'neutral'}>{TYPE_LABEL[k] ? t(TYPE_LABEL[k]) : r.type}</Badge>; } },
    { key: 'symbol', header: t('col_symbol'), mobile: 'title', render: r => <span className="font-semibold">{r.symbol || t('type_cash')}</span> },
    { key: 'qty', header: t('qty_short'), align: 'right', render: r => (r.qty != null ? fmtQty(r.qty) : '—') },
    { key: 'price', header: t('price_label'), align: 'right', mobile: 'aside', render: r => `${formatNumber(r.price, 2)} ${r.currency}` },
  ];

  const setTicker = (setter, key) => e => { const v = e.target.value.toUpperCase().trim(); setter(prev => ({ ...prev, [key]: v })); };
  const tickerRow = (key, title, sub, input) => (
    <li key={key} className="flex items-center gap-3">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-ui text-fg">{title}</span>
        <span className="block truncate text-tiny text-faint">{sub}</span>
      </span>
      <div className="w-32 shrink-0">{input}</div>
    </li>
  );

  if (done) {
    return (
      <Modal
        size="md" title={t('imp_done_title')} onClose={onClose}
        footer={<>
          <Button variant="ghost" icon={Undo2} loading={saving} onClick={() => act(async () => { await clearBrokerImport(done.importId); refresh(); setDone(null); reset(); })}>{t('imp_undo')}</Button>
          <Button variant="primary" onClick={() => { onClose(); navigate(done.apply ? '/portfolio' : '/transactions'); }}>{t(done.apply ? 'imp_show_portfolio' : 'imp_show_history')}</Button>
        </>}
      >
        <div className="grid gap-3">
          <Callout tone="up" icon={CircleCheck} title={t('imp_done').replace('{n}', done.added)}>
            {t(!done.apply ? 'imp_done_history' : done.gaps.length ? 'imp_done_gaps' : 'imp_done_apply').replace('{n}', done.positions).replace('{list}', done.gaps.slice(0, 8).join(', ') + (done.gaps.length > 8 ? '…' : ''))}
          </Callout>
          {done.diffs.length > 0 && (done.fixed ? <Callout tone="up" icon={CircleCheck}>{t('bi_rec_fixed')}</Callout> : (
            <Callout tone="warn" icon={Scale} title={t('bi_rec_title').replace('{n}', done.diffs.length)}>
              <ul className="mt-1 grid gap-0.5 tabular-nums">
                {done.diffs.map(d => <li key={d.symbol}>{d.symbol}: {t('bi_rec_app')} {fmtQty(d.appQty)} · XTB {fmtQty(d.brokerQty)}</li>)}
              </ul>
              <p className="mt-1.5 text-tiny text-faint">{t('bi_rec_hint_after')}</p>
              <Button size="sm" variant="primary" className="mt-2" loading={saving} onClick={() => act(async () => { await saveHoldings(applyBrokerQuantities(portfolio, done.diffs)); setDone(d => ({ ...d, fixed: true })); })}>{t('bi_rec_fix')}</Button>
            </Callout>
          ))}
          {error && <p role="alert" className="text-small text-down">{error}</p>}
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      size="lg" title={t('imp_title')} onClose={onClose}
      footer={<>
        <Button variant="ghost" onClick={onClose}>{t('cancel_btn')}</Button>
        {usable && (
          <Button variant="primary" icon={Upload} loading={saving} disabled={!plan || nothing || loading || waiting || !!status} onClick={handleImport}>
            {loading ? t('bi_loading_portfolio') : plan?.added ? t('ci_import_n').replace('{n}', plan.added) : t('imp_update')}
          </Button>
        )}
      </>}
    >
      <div className="grid gap-3">
        {(!sources || status) && (
          <>
            <FileDrop multiple onFiles={pick} buttonLabel={t('imp_choose_files')} hint={t('imp_formats')} busy={!!status} busyLabel={status ? t(status) : ''} />
            {!status && (
              <>
                <div className="grid gap-1.5 text-small text-dim">
                  <p>{t('imp_supported')}</p>
                  <p>{t('imp_where')}</p>
                </div>
                <details className="rounded-card-sm border border-line px-3 py-2">
                  <summary className="cursor-pointer text-small font-semibold text-fg">{t('imp_paste_title')}</summary>
                  <p className="mt-1 text-tiny text-faint">{t('imp_paste_hint')}</p>
                  <pre className="mt-2 overflow-x-auto rounded-card-sm bg-panel-2 px-3 py-2 font-mono text-tiny text-faint">{'PKO.WA;100;31,20;PLN;2024-03-01\nAAPL;10;185,50;USD;2024-05-20'}</pre>
                  <textarea
                    aria-label={t('imp_paste_title')} value={text} onChange={e => setText(e.target.value)}
                    className="mt-2 h-24 w-full resize-y rounded-card-sm border border-line bg-panel-2 px-3 py-2 font-mono text-small text-fg hover:border-line-strong focus:border-accent focus:outline-none"
                  />
                  <Button size="sm" icon={ClipboardPaste} className="mt-2" disabled={!text.trim()} onClick={() => pick([new File([text], t('imp_pasted'))])}>{t('imp_paste_read')}</Button>
                </details>
              </>
            )}
          </>
        )}

        {sources && !status && (
          <>
            <div className="grid gap-1.5">
              {read.map((s, i) => (
                <div key={i} className="flex items-start gap-2 rounded-card-sm border border-line bg-panel-2 px-3 py-2 text-small">
                  <FileText size={14} aria-hidden className="mt-0.5 shrink-0 text-dim" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-dim">{maskFileName(s.name)}</p>
                    {s.kind === 'error'
                      ? <p role="alert" className="text-down">{t(s.error)}{s.detail ? `: ${s.detail}` : ''}</p>
                      : <p className="text-faint">{sourceLabel(s)} · {sourceCount(s)}</p>}
                    {statement && s !== statement && s.kind !== 'error' && <p className="text-warn">{t('imp_statement_alone')}</p>}
                    {(s.skippedTypes ?? s.skipped)?.length > 0 && <p className="text-warn">{t('tx_csv_skipped_types')} {(s.skippedTypes ?? s.skipped).map(x => `${x.type} (${x.n})`).join(', ')}</p>}
                    {(() => { const n = (s.skippedCount ?? 0) - (s.skippedTypes ?? []).reduce((sum, x) => sum + x.n, 0) + (s.errors?.length ?? 0); return n > 0 && <p className="text-warn">{t('imp_bad_rows').replace('{n}', n)}</p>; })()}
                    {s.noDate && <p role="alert" className="text-warn">{t('imp_no_date')}</p>}
                    {s.missing > 0 && <p className="text-warn">{t('csv_missing').replace('{n}', s.missing)}</p>}
                  </div>
                </div>
              ))}
              <Button size="sm" variant="ghost" icon={RotateCcw} className="justify-self-start" onClick={reset}>{t('tx_csv_other_file')}</Button>
            </div>

            {usable && !shared && portfolios.length > 1 && (
              <Field label={t('bi_target')} error={aggregate ? t('bi_pick_specific_portfolio') : undefined}>
                <Select value={aggregate ? '' : activePortfolioId} onChange={e => { if (e.target.value) { setMode(null); switchPortfolio(e.target.value); } }}>
                  <option value="" disabled>{t('bi_pick_placeholder')}</option>
                  {portfolios.map(p => <option key={p.id} value={p.id}>{p.name} ({p.currency})</option>)}
                </Select>
              </Field>
            )}

            {(unresolved.length > 0 || noQuote.length > 0) && (
              <section className="grid gap-2 rounded-card-sm border border-line px-3 py-3">
                <h3 className="text-small font-semibold text-fg">{t('csv_symbols_title')}</h3>
                <p className="text-tiny text-faint">{t(unresolved.length ? 'csv_symbols_hint' : 'imp_tickers_hint')}</p>
                <ul className="grid max-h-72 gap-2 overflow-y-auto">
                  {unresolved.map(u => tickerRow(u.key, u.name || u.symbol || u.isin, [u.isin, u.currency, quotes[symbols[u.key]]?.missing && t('imp_no_quote')].filter(Boolean).join(' · '), (
                    <Input aria-label={`${t('col_symbol')}: ${u.name || u.key}`} placeholder={u.symbol || t('col_symbol')} value={symbols[u.key] ?? ''} onChange={setTicker(setSymbols, u.key)} />
                  )))}
                  {noQuote.filter(s => !unresolved.some(u => symbols[u.key] === s)).map(s => tickerRow(s, s, t('imp_no_quote'), (
                    <Input aria-label={`${t('col_symbol')}: ${s}`} placeholder={s} value={renames[s] ?? ''} onChange={setTicker(setRenames, s)} />
                  )))}
                </ul>
              </section>
            )}

            {read.map((s, i) => s.kind === 'table' && (
              <details key={i} className="rounded-card-sm border border-line px-3 py-2" open={opened[i] ?? (!s.transactions.length && !s.lots.length && !s.missing)} onToggle={e => { const open = e.currentTarget.open; setOpened(o => (o[i] === open ? o : { ...o, [i]: open })); }}>
                <summary className="cursor-pointer text-small font-semibold text-fg">{t('csv_mapping_title')}{read.length > 1 ? `: ${s.name}` : ''}</summary>
                <p className="mt-1 text-tiny text-faint">{t('csv_mapping_hint')}</p>
                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {CSV_FIELDS.map(f => (
                    <Field key={f} label={t(FIELD_LABEL[f])}>
                      <Select value={s.mapping[f] ?? ''} onChange={e => setMappings(m => ({ ...m, [i]: { ...s.mapping, [f]: e.target.value === '' ? null : Number(e.target.value) } }))}>
                        <option value="">{t('csv_none')}</option>
                        {s.headers.map((h, k) => <option key={k} value={k}>{h || `#${k + 1}`}</option>)}
                      </Select>
                    </Field>
                  ))}
                </div>
              </details>
            ))}

            {usable && plan && (
              <>
                {!statement && !(empty && positionsOnly) && (incoming.length > 0 || positionsOnly || rewrite?.covers) && (
                  <div className="grid gap-1.5">
                    <SegmentedControl
                      block aria-label={t('imp_mode')} value={chosen} onChange={setMode}
                      options={positionsOnly
                        ? [{ value: 'update', label: t('ci_mode_merge') }, { value: 'replace', label: t('ci_mode_replace') }]
                        : [{ value: 'apply', label: t('imp_mode_apply') }, { value: 'history', label: t('imp_mode_history') }, ...(rewrite?.covers ? [{ value: 'rewrite', label: t('imp_mode_rewrite') }] : [])]}
                    />
                    <p className="text-tiny text-faint">{t(`imp_hint_${chosen}`)}</p>
                  </div>
                )}

                {rewrite?.legacy && chosen !== 'rewrite' && (
                  <Callout tone="info" icon={Info}>{t(rewrite.covers ? 'imp_legacy' : 'imp_legacy_short').replace('{date}', formatDate(rewrite.from, locale))}</Callout>
                )}
                {chosen === 'rewrite' && (rewrite.gone.length > 0 || rewrite.outside.length > 0) && (
                  <Callout tone="warn" icon={TriangleAlert} title={t('imp_rewrite_gone')}>
                    {rewrite.gone.length > 0 && <p>{t('imp_rewrite_positions').replace('{list}', rewrite.gone.slice(0, 8).join(', ') + (rewrite.gone.length > 8 ? '…' : ''))}</p>}
                    {rewrite.outside.length > 0 && <p>{t('imp_rewrite_tx').replace('{n}', rewrite.outside.length)} {rewrite.outside.slice(0, 5).map(x => `${x.date} ${x.symbol || t('type_cash')}`).join(', ')}{rewrite.outside.length > 5 && '…'}</p>}
                  </Callout>
                )}

                <section className="grid gap-2 rounded-card-sm border border-line px-3 py-3 tabular-nums" aria-label={t('imp_after')}>
                  <h3 className="flex flex-wrap items-center gap-2 text-small font-semibold text-fg">
                    {t('imp_after')}
                    {plan.added > 0 && <Badge tone="up">{t('imp_n_new').replace('{n}', plan.added)}</Badge>}
                    {duplicates > 0 && <Badge>{t('csv_dupes').replace('{n}', duplicates)}</Badge>}
                    {waiting && <Spinner size="sm" />}
                  </h3>
                  {needRates && <p className="text-tiny text-faint">{t('imp_rates')}</p>}
                  {nothing && <p className="text-small text-dim">{t(duplicates > 0 ? 'imp_all_known' : 'imp_nothing')}</p>}
                  {!nothing && !changes.length && <p className="text-small text-dim">{t('imp_no_position_change')}</p>}
                  {changes.length > 0 && (
                    <ul className="grid max-h-64 gap-x-4 gap-y-1 overflow-y-auto text-small sm:grid-cols-2">
                      {changes.map(c => (
                        <li key={c.symbol} className="flex items-baseline justify-between gap-2">
                          <span className="truncate font-semibold text-fg">{c.symbol}</span>
                          <span className="shrink-0 text-dim">
                            {c.from > 0 && `${fmtQty(c.from)} → `}{c.to > 0 ? `${fmtQty(c.to)} ${t('imp_pcs')}` : t('bi_position_closed')}
                            {c.to > 0 && c.from === 0 && ` · ${formatNumber(c.avgPrice, 2)} ${c.currency}`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {cashMoved && <p className="border-t border-line pt-2 text-small text-dim">{t('bi_cash')}: <span className="font-semibold text-fg">{cashNow.map(([c, v]) => `${formatNumber(v, 2)} ${c}`).join(' · ')}</span></p>}
                  {options.apply && plan.since && <p className="text-tiny text-faint">{t('imp_cash_partial').replace('{date}', formatDate(plan.since, locale))}</p>}
                  {options.apply && !positionsOnly && !plan.since && !hasCash && incoming.length > 0 && <p className="text-tiny text-faint">{t('imp_cash_guess')}</p>}
                </section>

                {options.apply && plan.short.length > 0 && (
                  <Callout tone="warn" icon={TriangleAlert} title={t('imp_short_title')}>
                    {t('imp_short').replace('{list}', plan.short.slice(0, 8).map(s => `${s.symbol} (${fmtQty(s.qty)})`).join(', ') + (plan.short.length > 8 ? '…' : ''))}
                  </Callout>
                )}
                {plan.diffs && !positionsOnly && (
                  plan.diffs.length === 0 ? <Callout tone="up" icon={Scale}>{t('bi_rec_ok').replace('{n}', new Set(lots.map(l => l.symbol)).size)}</Callout>
                    : <Callout tone="info" icon={Scale} title={t('bi_rec_title').replace('{n}', plan.diffs.length)}>{t(empty ? 'imp_rec_auto' : 'bi_rec_hint_before')}</Callout>
                )}
                {positionsOnly && read.some(s => s.kind === 'table') && <Callout tone="info" icon={Info}>{t('imp_positions_no_dates')}</Callout>}

                {incoming.length > 0 && (
                  <details className="rounded-card-sm border border-line">
                    <summary className="cursor-pointer px-3 py-2 text-small font-semibold text-fg">{t('imp_list').replace('{n}', incoming.length)}</summary>
                    <Table columns={txColumns} rows={incoming} rowKey={r => r.id} pageSize={20} />
                  </details>
                )}
              </>
            )}
          </>
        )}
        {error && <p role="alert" className="text-small text-down">{error}</p>}
      </div>
    </Modal>
  );
}
