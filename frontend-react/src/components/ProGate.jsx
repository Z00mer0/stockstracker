import { useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useBilling } from '../context/BillingContext';
import { useT } from '../context/LanguageContext';
import { Button, Card, EmptyState } from './ui';

// Funkcja z planu Pro: bez planu zamiast niej karta z wyjaśnieniem. name — klucz nazwy funkcji (pro_f_*).
export default function ProGate({ name, children }) {
  const { isPro } = useBilling();
  const t = useT();
  const navigate = useNavigate();
  if (isPro) return children;
  return (
    <Card>
      <EmptyState
        icon={Lock} title={t('pro_locked').replace('{name}', t(name))} description={t(`${name}_hint`)}
        action={<Button variant="primary" onClick={() => navigate('/settings?section=plan')}>{t('pro_see')}</Button>}
      />
    </Card>
  );
}
