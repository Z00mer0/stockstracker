import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, FileText, Paperclip, RefreshCw, Search, Sparkles, TriangleAlert } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useLanguage, useT } from '../context/LanguageContext';
import TickerLogo from '../components/shared/TickerLogo';
import { Badge, Button, Callout, EmptyState, Input, SegmentedControl, Select, Skeleton } from '../components/ui';
import { cx } from '../components/ui/cx.js';
import { authHeader } from '../utils/auth.js';
import { apiLoadWatchlist } from '../services/watchlistService.js';

const TONE = { positive: 'up', negative: 'down', neutral: 'neutral' };
const CATEGORIES = ['results', 'dividend', 'holders', 'capital', 'contracts', 'meeting', 'board', 'other'];
const POLL_MS = 12000, POLLS = 12;
const gpw = list => [...new Set(list.map(x => x.symbol).filter(s => s?.endsWith('.WA')))];

async function api(path) {
  const r = await fetch(`${import.meta.env.VITE_API_URL ?? ''}/api/reports${path}`, { headers: authHeader(), signal: AbortSignal.timeout(90000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

function Figure({ label, now, prev, money, t, locale }) {
  const change = now > 0 && prev > 0 ? (now / prev - 1) * 100 : null;
  return (
    <div className="min-w-0 rounded-md bg-panel-2 px-3 py-2">
      <div className="text-tiny text-dim">{label}</div>
      <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 tabular-nums">
        <span className="text-ui font-semibold text-fg">{money(now)}</span>
        {change != null && <span className={cx('text-tiny font-semibold', change >= 0 ? 'text-up' : 'text-down')}>{change >= 0 ? '+' : '−'}{Math.abs(change).toLocaleString(locale, { maximumFractionDigits: 1 })}%</span>}
      </div>
      <div className="text-tiny tabular-nums text-faint">{t('rep_prev').replace('{v}', money(prev))}</div>
    </div>
  );
}

function ReportCard({ item, onLoaded }) {
  const t = useT();
  const { locale } = useLanguage();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const money = n => `${n.toLocaleString(locale, { notation: 'compact', maximumFractionDigits: 1 })} zł`;
  const exact = f => (f.perShare ? f.v.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' zł' : money(f.v));
  const day = d => new Date(d).toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' });
  // Raport okresowy nie ma tytułu; przed wczytaniem strony wiadomo tylko, że jest bez numeru kolejnego.
  const title = item.title || (item.period ? t(`rep_${item.period}`) : t(item.number.includes('/') ? 'rep_untitled' : 'rep_periodic'));

  async function summarize() {
    setBusy(true); setFailed(false);
    try { onLoaded(await api(`/item?id=${item.id}`)); } catch { setFailed(true); } finally { setBusy(false); }
  }

  return (
    <article className="rounded-card border border-line bg-panel px-4 py-3.5 shadow-card">
      <div className="flex items-start gap-3">
        <TickerLogo symbol={item.symbol ?? item.company} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-ui font-bold text-fg">{item.symbol?.replace(/\.WA$/, '') ?? item.company}</span>
            {item.symbol && <span className="min-w-0 truncate text-tiny text-faint">{item.company}</span>}
          </div>
          <time dateTime={item.at} className="text-tiny text-faint">{new Date(item.at).toLocaleString(locale, { timeZone: 'Europe/Warsaw', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</time>
        </div>
        {item.sentiment && <Badge tone={TONE[item.sentiment]}>{t(`sentiment_${item.sentiment}`)}</Badge>}
      </div>

      <h2 className="mt-2.5 text-ui font-semibold leading-snug text-fg">{title}</h2>
      {item.period && (
        <p className="mt-0.5 text-small text-faint">
          {t(item.consolidated ? 'rep_group' : 'rep_single')}{item.span && ` · ${day(item.span[0])} – ${day(item.span[1])}`}
        </p>
      )}

      {item.key.length > 0 && (
        <div className="mt-2.5 grid grid-cols-2 gap-2 lg:grid-cols-4">
          {item.key.map(f => <Figure key={f.key} label={t(`rep_${f.key}`)} now={f.now} prev={f.prev} money={money} t={t} locale={locale} />)}
        </div>
      )}

      {item.summary && (
        <div className="mt-2.5">
          <span className="inline-flex items-center gap-1 text-tiny font-semibold text-accent-text"><Sparkles size={12} aria-hidden />{t('rep_ai')}</span>
          <p className="mt-0.5 text-ui leading-relaxed text-dim">{item.summary}</p>
        </div>
      )}
      {!item.summary && item.loaded && !item.key.length && <p className="mt-2 text-small text-faint">{t('rep_no_summary')}</p>}
      {failed && <p role="alert" className="mt-2 text-small text-down">{t('rep_error')}</p>}

      {open && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-small tabular-nums">
            <thead><tr className="border-b border-line text-left text-tiny text-faint">
              <th scope="col" className="py-1.5 pr-3 font-medium">{t('rep_item')}</th>
              <th scope="col" className="py-1.5 pr-3 text-right font-medium">{t('rep_now')}</th>
              <th scope="col" className="py-1.5 text-right font-medium">{t('rep_before')}</th>
            </tr></thead>
            <tbody>
              {item.figures.map((f, i) => (
                <tr key={i} className="border-b border-line last:border-0">
                  <th scope="row" className="py-1.5 pr-3 text-left font-normal text-dim">{f.label}</th>
                  <td className="whitespace-nowrap py-1.5 pr-3 text-right text-fg">{exact({ ...f, v: f.now })}</td>
                  <td className="whitespace-nowrap py-1.5 text-right text-faint">{exact({ ...f, v: f.prev })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-tiny text-faint">
        <Badge>{t(`rep_cat_${item.category}`)}</Badge>
        <span>{item.system} {item.number}</span>
        {item.files.length > 0 && <span title={item.files.join('\n')} className="inline-flex items-center gap-1"><Paperclip size={12} aria-hidden />{t('rep_files').replace('{n}', item.files.length)}</span>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {!item.loaded && <Button size="sm" icon={Sparkles} loading={busy} onClick={summarize}>{t('rep_summarize')}</Button>}
          {item.figures.length > 0 && <Button size="sm" aria-expanded={open} onClick={() => setOpen(o => !o)}>{t('rep_figures').replace('{n}', item.figures.length)}</Button>}
          <a href={item.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 touch:min-h-11 items-center gap-1 font-semibold text-accent-text hover:underline">{t('rep_open')}<ExternalLink size={12} aria-hidden /></a>
        </div>
      </div>
    </article>
  );
}

export default function Espi() {
  const t = useT();
  const { portfolio } = useApp();
  const mine = gpw(portfolio).join(',');
  const [scope, setScope] = useState(mine ? 'mine' : 'market');
  const [watched, setWatched] = useState(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [polls, setPolls] = useState(0);
  const [category, setCategory] = useState('');
  const [sentiment, setSentiment] = useState('');
  const [query, setQuery] = useState('');

  useEffect(() => { apiLoadWatchlist().then(l => setWatched(gpw(l).join(',')), () => setWatched('')); }, []);

  const symbols = scope === 'mine' ? mine : scope === 'watched' ? watched : '';
  const ready = scope === 'market' || !!symbols;

  const load = useCallback(async (quiet = false) => {
    if (!ready) { setData(null); return; }
    if (!quiet) { setLoading(true); setPolls(0); setData(null); }
    setError(false);
    const key = `${scope}|${symbols}`;
    try {
      const d = await api(symbols ? `?symbols=${encodeURIComponent(symbols)}` : '');
      setData({ ...d, key });
    } catch { if (!quiet) setError(true); } finally { if (!quiet) setLoading(false); }
  }, [ready, scope, symbols]);

  useEffect(() => { load(); }, [load]);

  // Streszczenia powstają na serwerze w tle — dociągamy je, aż będą wszystkie.
  useEffect(() => {
    if (!data?.pending || polls >= POLLS) return undefined;
    const id = setTimeout(() => { setPolls(n => n + 1); load(true); }, POLL_MS);
    return () => clearTimeout(id);
  }, [data, polls, load]);

  const q = query.trim().toLowerCase();
  // Odpowiedź dla poprzednio wybranych spółek nie może się pokazać pod nową zakładką.
  const current = data?.key === `${scope}|${symbols}` ? data : null;
  const items = (current?.items ?? []).filter(r => (!category || r.category === category) && (!sentiment || r.sentiment === sentiment)
    && (!q || `${r.symbol ?? ''} ${r.company} ${r.title}`.toLowerCase().includes(q)));
  const replace = row => setData(d => ({ ...d, items: d.items.map(r => (r.id === row.id ? row : r)) }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl aria-label={t('rep_scope')} value={scope} onChange={setScope} options={['mine', 'watched', 'market'].map(v => ({ value: v, label: t(`rep_${v}`) }))} />
        <Button size="sm" icon={RefreshCw} loading={loading} onClick={() => load()} className="ml-auto">{t('news_refresh')}</Button>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Input icon={Search} className="max-sm:col-span-2" aria-label={t('rep_search')} placeholder={t('rep_search')} value={query} onChange={e => setQuery(e.target.value)} />
        <Select aria-label={t('rep_category')} value={category} onChange={e => setCategory(e.target.value)}>
          <option value="">{t('rep_cat_all')}</option>
          {CATEGORIES.map(c => <option key={c} value={c}>{t(`rep_cat_${c}`)}</option>)}
        </Select>
        <Select aria-label={t('rep_sentiment')} value={sentiment} onChange={e => setSentiment(e.target.value)}>
          <option value="">{t('rep_sent_all')}</option>
          {Object.keys(TONE).map(s => <option key={s} value={s}>{t(`sentiment_${s}`)}</option>)}
        </Select>
      </div>

      {error && <Callout tone="down" icon={TriangleAlert}>{t('rep_error')}</Callout>}
      {current?.pending && polls < POLLS && <p role="status" className="text-small text-faint">{t('rep_pending')}</p>}
      {loading && (
        <div className="grid gap-2.5" aria-busy="true">
          {[0, 1, 2].map(i => <div key={i} className="grid gap-2 rounded-card border border-line bg-panel px-4 py-3.5"><Skeleton className="h-4 w-32" /><Skeleton className="h-3 w-full" /><Skeleton className="h-3 w-4/5" /></div>)}
        </div>
      )}
      {!ready && (scope !== 'watched' || watched !== null) && <EmptyState icon={FileText} title={t(scope === 'mine' ? 'rep_no_mine' : 'rep_no_watched')} />}
      {ready && current && !items.length && <EmptyState icon={FileText} title={t(current.items.length ? 'rep_empty_filter' : 'rep_empty')} />}

      <div className="grid gap-2.5">{items.map(r => <ReportCard key={r.id} item={r} onLoaded={replace} />)}</div>

      {current?.missing.length > 0 && <p className="text-small text-faint">{t('rep_missing').replace('{list}', current.missing.map(s => s.replace(/\.WA$/, '')).join(', '))}</p>}
      <p className="text-small text-faint">{t('rep_note')}</p>
    </div>
  );
}
