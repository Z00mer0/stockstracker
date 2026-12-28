import { useState } from 'react';
import { Eye } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useT } from '../context/LanguageContext';
import ConfirmModal from './ConfirmModal';
import { restartWizard } from './SetupWizard.jsx';
import { Button, Callout, useToast } from './ui';

// Portfel z przykładu (powitanie) — widać, że to nie prawdziwe pieniądze, i jednym ruchem
// przechodzi się do własnego. Konto demo ma te same dane, ale jest przykładem w całości.
const isDemo = () => { try { return localStorage.getItem('myfund_demo') === '1'; } catch { return false; } };
const EXAMPLE_ID = /^demo-/;

export default function ExampleBanner() {
  const t = useT();
  const { showToast } = useToast();
  const { transactions, portfolios, activePortfolio, shared, deletePortfolio } = useApp();
  const [confirm, setConfirm] = useState(false);
  // W widoku „Wszystkie” zmyślone kwoty wchodzą do sumy, więc przypominamy także tam.
  const sample = shared || isDemo() ? null : transactions.find(x => EXAMPLE_ID.test(x.id));
  const target = sample && (activePortfolio ?? portfolios.find(p => p.id === sample._portfolioId));
  if (!target) return null;
  async function remove() {
    setConfirm(false);
    try { await deletePortfolio(target.id); if (portfolios.length === 1) restartWizard(); }
    catch (e) { showToast(e.response?.data?.error ?? e.message, { type: 'error' }); }
  }
  return (
    <>
      <Callout tone="info" icon={Eye} title={t(activePortfolio ? 'ex_title' : 'ex_title_all')} className="mb-4" action={<Button size="sm" variant="primary" onClick={() => setConfirm(true)}>{t('ex_start')}</Button>}>{t(activePortfolio ? 'ex_desc' : 'ex_desc_all').replace('{name}', target.name)}</Callout>
      {confirm && <ConfirmModal message={t('ex_confirm')} detail={t('ex_confirm_desc').replace('{name}', target.name)} confirmLabel={t('ex_start')} danger={false} onConfirm={remove} onCancel={() => setConfirm(false)} />}
    </>
  );
}
