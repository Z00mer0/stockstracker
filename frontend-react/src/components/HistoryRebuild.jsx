import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { History as HistoryIcon, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { useLanguage, useT } from '../context/LanguageContext';
import { rebuildHistory } from '../services/historyRebuild.js';
import { historyKey, rebuildStatus, withoutRebuilt } from '../utils/rebuildHistory.js';
import { lsSet } from '../utils/safeStorage.js';
import { localDate } from '../utils/localDate.js';
import { Button, Callout, IconButton } from './ui';

const OFF = id => `myfund_history_off:${id}`;
const isOff = id => { try { return localStorage.getItem(OFF(id)) === '1'; } catch { return false; } };
const tried = new Set();      // automatycznie najwyżej raz na ten sam stan transakcji

// Jedno przeliczanie na całą aplikację: trwa dalej po przejściu na inną stronę, a każda pokazuje ten sam postęp.
let job = { progress: null, failed: false };      // progress: { done, total }
const listeners = new Set();
const setJob = next => { job = { ...job, ...next }; listeners.forEach(f => f()); };
const subscribe = f => { listeners.add(f); return () => listeners.delete(f); };
const useJob = () => useSyncExternalStore(subscribe, () => job);

function useTargets() {
  const { historyTargets, rewritePortfolio, fxRates } = useApp();
  const today = localDate();
  const list = useMemo(() => historyTargets.map(x => ({ ...x, st: rebuildStatus(x.data, today) })).filter(x => x.st), [historyTargets, today]);
  async function run(targets) {
    if (job.progress) return;
    setJob({ failed: false, progress: { done: 0, total: 0 } });
    try {
      for (const x of targets) {
        tried.add(`${x.id}|${historyKey(x.data.transactions, x.st.until)}`);
        await rebuildHistory(x.id, { rewritePortfolio, fxRates, onProgress: (done, total) => setJob({ progress: { done, total } }) });
      }
    } catch { setJob({ failed: true }); } finally { setJob({ progress: null }); }
  }
  return { list, run, rewritePortfolio };
}

// Nowe konto i zmiana dawnych transakcji: samo, na każdej stronie (Layout).
export function HistoryAutoRebuild() {
  const { list, run } = useTargets();
  const { progress } = useJob();
  const auto = progress ? [] : list.filter(x => !x.st.blocked.length && !isOff(x.id) && (x.st.stale || (x.st.fresh && !x.st.done)) && !tried.has(`${x.id}|${historyKey(x.data.transactions, x.st.until)}`));
  const autoKey = auto.map(x => `${x.id}|${historyKey(x.data.transactions, x.st.until)}`).join();
  useEffect(() => {
    if (!autoKey) return undefined;
    const timer = setTimeout(() => run(auto), 2500);      // kilka transakcji dodawanych jedna po drugiej — jedno przeliczenie
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoKey]);
  return null;
}

// Wykres od pierwszej transakcji: postęp, a na koncie z własną historią przycisk. full: strona Historia, także z opisem odtworzonej części;
// compact: Portfel, na który trafia się prosto z importu — tylko konto, które wykresu jeszcze nie ma.
export default function HistoryRebuild({ full = false, compact = false }) {
  const t = useT();
  const { locale } = useLanguage();
  const { list: all, run, rewritePortfolio } = useTargets();
  const list = compact ? all.filter(x => x.st.fresh) : all;
  const { progress, failed } = useJob();
  const [, redraw] = useState(0);
  const date = iso => new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });

  const todo = list.filter(x => !x.st.done && !x.st.blocked.length && (full || !isOff(x.id)));
  // Nowe konto bez wykresu: powiedzmy wprost, czego brakuje, na każdej stronie z wykresem.
  const blocked = list.filter(x => !x.st.done && x.st.blocked.length && (full || x.st.fresh));
  const done = full ? list.filter(x => x.st.done) : [];

  if (progress) {
    return (
      <Callout tone="info" icon={HistoryIcon} title={t('hr_running')}>
        {progress.total > 0 && progress.done < progress.total ? t('hr_progress').replace('{done}', progress.done).replace('{total}', progress.total) : t('hr_calculating')}
      </Callout>
    );
  }
  return (
    <>
      {todo.length > 0 && (
        <Callout tone={failed ? 'warn' : 'info'} icon={HistoryIcon} title={t('hr_title').replace('{date}', date(todo.reduce((m, x) => (x.st.from < m ? x.st.from : m), todo[0].st.from)))}>
          <p>{t(failed ? 'hr_failed' : 'hr_desc')}</p>
          <div className="mt-3 flex items-center gap-2">
            <Button size="sm" variant="primary" onClick={() => { todo.forEach(x => { try { localStorage.removeItem(OFF(x.id)); } catch { /* bez pamięci */ } }); run(todo); }}>{t(failed ? 'hr_retry' : 'hr_run')}</Button>
            {!full && <IconButton icon={X} label={t('close_btn')} onClick={() => { todo.forEach(x => lsSet(OFF(x.id), '1')); redraw(n => n + 1); }} />}
          </div>
        </Callout>
      )}
      {blocked.map(x => (
        <Callout key={x.id} tone="warn" icon={HistoryIcon} title={t('hr_blocked').replace('{name}', x.name)}>
          <p>{t('hr_blocked_desc').replace('{list}', x.st.blocked.slice(0, 8).join(', ') + (x.st.blocked.length > 8 ? '…' : ''))}</p>
          <Link to="/transactions" className="mt-2 inline-block font-medium text-accent-text">{t('hr_blocked_link')}</Link>
        </Callout>
      ))}
      {done.length > 0 && (
        <details className="text-small text-faint">
          <summary className="cursor-pointer">{t('hr_done_short')} <span className="font-medium text-accent-text">{t('hr_details')}</span></summary>
          <div className="mt-2 grid gap-2">
            {done.map(({ id, name, st, data: { historyMeta: meta } }) => (
              <p key={id} className="text-small text-faint">
                {t('hr_done').replace('{name}', name).replace('{from}', date(meta.from)).replace('{until}', date(meta.until))}
                {meta.approx?.length > 0 && ` ${t('hr_approx').replace('{list}', meta.approx.join(', '))}`}
                {st.rough.length > 0 && ` ${t('hr_rough').replace('{list}', st.rough.join(', '))}`}{' '}
                <button type="button" className="font-medium text-accent-text" onClick={() => { lsSet(OFF(id), '1'); rewritePortfolio(id, withoutRebuilt).catch(() => setJob({ failed: true })); }}>{t('hr_remove')}</button>
              </p>
            ))}
          </div>
        </details>
      )}
    </>
  );
}
