import { useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useBilling } from '../context/BillingContext';
import { useT } from '../context/LanguageContext';
import { Button, Card, EmptyState } from './ui';

function SeePro({ onClick, ...props }) {
  const t = useT();
  const navigate = useNavigate();
  return <Button {...props} onClick={() => { onClick?.(); navigate('/settings?section=plan'); }}>{t('pro_see')}</Button>;
}

export function ProLock({ title, description, onLeave }) {
  return <EmptyState icon={Lock} title={title} description={description} action={<SeePro variant="primary" onClick={onLeave} />} />;
}

// Funkcja z planu Pro: bez planu zamiast niej karta z wyjaśnieniem. name — klucz nazwy funkcji (pro_f_*).
export default function ProGate({ name, children }) {
  const { isPro } = useBilling();
  const t = useT();
  if (isPro) return children;
  return <Card><ProLock title={t('pro_locked').replace('{name}', t(name))} description={t(`${name}_hint`)} /></Card>;
}

// Pod darmową częścią funkcji: co dokłada Pro.
export function ProHint({ children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-card-sm border border-line bg-panel-2 px-4 py-3">
      <p className="flex min-w-0 flex-1 basis-56 gap-2 text-small text-dim"><Lock size={15} className="mt-0.5 shrink-0" aria-hidden /><span>{children}</span></p>
      <SeePro size="sm" />
    </div>
  );
}

// Analiza AI: w planie Darmowym kilka różnych w miesiącu. item — ta sama nazwa co na serwerze (_ai_plan_used_up).
export function AiGate({ item, children }) {
  const { isPro, free, aiUsed } = useBilling();
  const t = useT();
  if (isPro) return children;
  const left = Math.max(0, free.ai - aiUsed.length);
  if (!left && !aiUsed.includes(item)) return <Card><ProLock title={t('ai_free_none')} description={t('ai_free_none_hint').replace('{n}', free.ai)} /></Card>;
  return (
    <>
      {children}
      <p className="px-4 py-2 text-small text-faint">{t(aiUsed.includes(item) ? 'ai_free_seen' : 'ai_free_left').replace('{left}', left).replace('{n}', free.ai)}</p>
    </>
  );
}
