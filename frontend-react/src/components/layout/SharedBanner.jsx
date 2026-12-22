import { UsersRound } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useT } from '../../context/LanguageContext';
import { Button } from '../ui';

// Otwarty jest portfel innej osoby — widać czyj i co wolno na każdej stronie.
export default function SharedBanner() {
  const t = useT();
  const { shared, switchPortfolio } = useApp();
  if (!shared) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card-sm border border-line bg-panel-2 px-4 py-2.5 text-ui">
      <UsersRound size={16} aria-hidden className="shrink-0 text-info" />
      <p className="min-w-0 flex-1 basis-44 text-dim">
        <span className="font-semibold text-fg">{shared.name}</span> · {shared.owner} · {t(`acc_role_${shared.role}`)}
      </p>
      <Button size="sm" onClick={() => switchPortfolio('all')}>{t('acc_back_mine')}</Button>
    </div>
  );
}
