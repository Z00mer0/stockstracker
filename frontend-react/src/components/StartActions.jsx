import { Plus, Upload } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useT } from '../context/LanguageContext';
import useQuickAction from '../hooks/useQuickAction.js';
import { Button } from './ui';

// Wyjście z pustego ekranu: te same dwa przyciski wszędzie tam, gdzie brakuje danych portfela.
export default function StartActions() {
  const t = useT();
  const { viewOnly } = useApp();
  const quickAction = useQuickAction();
  if (viewOnly) return null;
  return (
    <div className="flex flex-wrap justify-center gap-2">
      <Button variant="primary" icon={Upload} onClick={() => quickAction('import')}>{t('imp_title')}</Button>
      <Button icon={Plus} onClick={() => quickAction('add')}>{t('pf_add_first')}</Button>
    </div>
  );
}
