import { useState } from 'react';
import { ChevronRight, Eye, PencilLine, Upload } from 'lucide-react';
import { lsSet } from '../utils/safeStorage.js';
import { useApp } from '../context/AppContext';
import { useT } from '../context/LanguageContext';
import useQuickAction from '../hooks/useQuickAction.js';
import { Button, Modal } from './ui';

const WIZARD_KEY = 'myfund_wizard_done';

export function shouldShowWizard({ portfolio, transactions, portfolios, bonds, otherAssets }) {
  if (localStorage.getItem(WIZARD_KEY)) return false;
  return portfolios.length <= 1 && ![portfolio, transactions, bonds, otherAssets].some(list => list?.length);
}

// Czy powitanie jest jeszcze przed użytkownikiem — okno „Nowy portfel" czeka
// na jego koniec (wcześniej oba otwierały się naraz, jedno na drugim).
export function wizardPending() {
  try { return !localStorage.getItem(WIZARD_KEY); } catch { return false; }
}
export const WIZARD_DONE_EVENT = 'myfund-wizard-done';
export const WIZARD_RESTART_EVENT = 'myfund-wizard-restart';
export function restartWizard() {
  try { localStorage.removeItem(WIZARD_KEY); } catch { /* bez pamięci */ }
  window.dispatchEvent(new Event(WIZARD_RESTART_EVENT));
}

const CHOICES = [{ key: 'import', icon: Upload }, { key: 'add', icon: PencilLine }, { key: 'example', icon: Eye }];

// Pierwsze wejście: od czego zacząć. Portfel powstaje potem, w oknie „Nowy portfel” (Layout).
export default function SetupWizard({ onDone }) {
  const t = useT();
  const { createExample } = useApp();
  const quickAction = useQuickAction();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function finish() {
    lsSet(WIZARD_KEY, '1');
    window.dispatchEvent(new Event(WIZARD_DONE_EVENT));
    onDone();
  }
  async function choose(key) {
    if (key !== 'example') { finish(); quickAction(key); return; }
    setBusy(true); setError('');
    try { await createExample(t('ex_name')); finish(); } catch { setError(t('ex_failed')); setBusy(false); }
  }

  return (
    <Modal size="md" title={t('wiz_welcome')} description={t('wiz_welcome_sub')} onClose={finish} footer={<Button variant="ghost" disabled={busy} onClick={finish}>{t('wiz_skip')}</Button>}>
      <div className="grid gap-2.5">
        {CHOICES.map(({ key, icon: Icon }) => (
          <button
            key={key} type="button" disabled={busy} onClick={() => choose(key)}
            className="flex w-full items-center gap-3 rounded-card-sm border border-line bg-panel-2 px-4 py-3 text-left transition hover:border-line-strong disabled:opacity-60"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-card-sm border border-line bg-panel text-accent-text"><Icon size={19} aria-hidden /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold text-fg">{t(`wiz_${key}`)}</span>
              <span className="block text-small text-dim">{t(`wiz_${key}_desc`)}</span>
            </span>
            <ChevronRight size={17} aria-hidden className="shrink-0 text-faint" />
          </button>
        ))}
        {error && <p role="alert" className="text-small text-down">{error}</p>}
      </div>
    </Modal>
  );
}
