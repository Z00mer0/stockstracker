import { useT } from '../context/LanguageContext';
import { SegmentedControl } from './ui';

// Wybór zakresu na Historii i w Raportach (useWealthScope). fixed — czy w majątku
// są aktywa bez znanej historii; wtedy mówimy, że procenty liczą się bez nich.
export default function WealthScope({ scope, onChange, fixed }) {
  const t = useT();
  return (
    <div className="grid justify-items-start gap-1.5">
      <SegmentedControl
        aria-label={t('scope_label')}
        options={[{ value: 'all', label: t('wdg_amount_all') }, { value: 'listed', label: t('wdg_amount_listed') }]}
        value={scope}
        onChange={onChange}
      />
      {scope === 'all' && fixed && <p className="text-small text-faint">{t('scope_fixed')}</p>}
    </div>
  );
}
