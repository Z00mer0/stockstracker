import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useLanguage, useT } from '../../context/LanguageContext';
import { usePrivacy } from '../../context/PrivacyContext';
import { Badge, Button, Card, IconButton, Input, Select, useToast } from '../../components/ui';
import { cx } from '../../components/ui/cx.js';

// Straty z lat ubiegłych (PIT-38, 5 lat wstecz): bez wpisu — liczone
// z historii aplikacji (odliczenia po 50%); po edycji — zapisane na serwerze.
// Tu dopisuje się straty od innych brokerów i to, co już odliczono w zeznaniach.
// filing: rok najbliższego zeznania; toEdit: stan sprzed niego (losses: stan na początek roku `year`).
export default function PriorLossesCard({ year, filing, fromHistory, loading, losses, toEdit, items, onSave }) {
  const t = useT();
  const { locale } = useLanguage();
  const { isPrivate } = usePrivacy();
  const { showToast } = useToast();
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const hidden = isPrivate ? 'privacy-blur focus-within:!filter-none' : undefined;   // edytowane pole widać
  const list = losses.filter(l => year - l.year >= 1 && year - l.year <= 5);
  const fmt = v => v.toLocaleString(locale, { maximumFractionDigits: 0 });
  const takeOf = y => items.find(i => i.year === y)?.take ?? 0;
  const years = Array.from({ length: 5 + year - filing }, (_, i) => year - 1 - i);

  async function save(next) {
    setBusy(true);
    try {
      await onSave(next);
      setDraft(null);
      showToast(t('txo_losses_saved'), { type: 'success' });
    } catch {
      showToast(t('txo_losses_error'), { type: 'error' });
    } finally {
      setBusy(false);
    }
  }

  const edit = () => setDraft(toEdit.filter(l => years.includes(l.year)).map(l => ({ ...l })));
  const upd = (i, patch) => setDraft(d => d.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const free = years.find(y => !draft?.some(l => l.year === y));
  const invalid = draft?.some(l => !(l.amount > 0) || l.deducted < 0 || l.deducted > l.amount);

  return (
    <Card collapsible collapseKey="prior_losses"
      title={t('txo_losses_title')}
      actions={!draft && !loading && <Button size="sm" variant="secondary" icon={Pencil} onClick={edit}>{t('txo_losses_edit')}</Button>}
    >
      <div className="space-y-3 px-4 pb-4 pt-1">
        <p className="text-small text-dim">
          {fromHistory ? t('txo_losses_from_history') : t('txo_losses_custom')}
          {filing < year && <> {t(draft ? 'txo_losses_before_return' : 'txo_losses_after_return').replaceAll('{year}', filing)}</>}
        </p>

        {!draft && (list.length === 0 ? (
          <p className="text-small text-faint">{t('txo_losses_none')}</p>
        ) : (
          <ul className="divide-y divide-line rounded-card-sm border border-line">
            {list.map(l => {
              const left = Math.max(0, l.amount - l.deducted);
              return (
                <li key={l.year} className="flex items-center gap-3 px-3 py-2 text-small">
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 font-semibold text-fg">
                      {t('txo_loss_of').replace('{year}', l.year)}
                      {year - l.year === 5 && <Badge tone="warn">{t('txo_last_year')}</Badge>}
                    </span>
                    <span className={cx('block text-small text-faint', isPrivate && 'privacy-blur')}>
                      {t('txo_loss_line').replace('{amount}', fmt(l.amount)).replace('{deducted}', fmt(l.deducted)).replace('{left}', fmt(left))}
                    </span>
                  </span>
                  <span className={cx('text-right tabular-nums text-up', isPrivate && 'privacy-blur')}>
                    {takeOf(l.year) > 0 ? `−${fmt(takeOf(l.year))} zł` : '—'}
                  </span>
                </li>
              );
            })}
          </ul>
        ))}

        {draft && (
          <div className="space-y-2">
            {draft.map((l, i) => (
              <div key={i} className="grid grid-cols-2 gap-2 rounded-card-sm border border-line p-3 sm:grid-cols-[6rem_1fr_1fr_auto_auto] sm:items-end">
                <label className="text-small text-dim">
                  {t('txo_loss_year')}
                  <Select aria-label={t('txo_loss_year')} value={l.year} onChange={e => upd(i, { year: Number(e.target.value) })} className="mt-1">
                    {years.filter(y => y === l.year || !draft.some(d => d.year === y)).map(y => <option key={y} value={y}>{y}</option>)}
                  </Select>
                </label>
                <label className="text-small text-dim">
                  {t('txo_loss_amount')}
                  <div className={hidden}><Input type="number" inputMode="decimal" min="0" step="any" suffix="zł" className="mt-1" aria-label={t('txo_loss_amount')}
                    value={l.amount} onChange={e => upd(i, { amount: Number(e.target.value) || 0 })} /></div>
                </label>
                <label className="text-small text-dim">
                  {t('txo_loss_deducted')}
                  <div className={hidden}><Input type="number" inputMode="decimal" min="0" step="any" suffix="zł" className="mt-1" aria-label={t('txo_loss_deducted')}
                    value={l.deducted} onChange={e => upd(i, { deducted: Number(e.target.value) || 0 })} /></div>
                </label>
                <label className="col-span-2 flex items-center gap-2 text-small text-dim sm:col-span-1 sm:pb-2">
                  <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={!!l.oneTimeUsed}
                    onChange={e => upd(i, { oneTimeUsed: e.target.checked })} disabled={l.year < 2019} />
                  {t('txo_loss_one_time_used')}
                </label>
                <IconButton icon={Trash2} label={t('txo_loss_remove')} onClick={() => setDraft(d => d.filter((_, j) => j !== i))} />
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              {free && (
                <Button size="sm" variant="secondary" icon={Plus}
                  onClick={() => setDraft(d => [...d, { year: free, amount: 0, deducted: 0, oneTimeUsed: false }])}>
                  {t('txo_loss_add')}
                </Button>
              )}
              <span className="flex-1" />
              {!fromHistory && <Button size="sm" variant="ghost" disabled={busy} onClick={() => save(null)}>{t('txo_losses_reset')}</Button>}
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDraft(null)}>{t('cancel')}</Button>
              <Button size="sm" variant="primary" disabled={busy || invalid} onClick={() => save(draft)}>{t('save_btn')}</Button>
            </div>
            <p className="text-small text-faint">{t('txo_losses_help')}</p>
          </div>
        )}
      </div>
    </Card>
  );
}
