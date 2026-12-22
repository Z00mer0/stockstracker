import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { UsersRound } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useT } from '../context/LanguageContext';
import { api } from '../hooks/useApi';
import { Button, Card, EmptyState } from '../components/ui';
import { PageSkeleton } from '../components/RouteFallback';

// Zaproszenie do portfela: /invite#kod. Kod jest za „#”, więc przeglądarka
// nie wysyła go w adresie — nie trafia do logów serwera.
export default function Invite() {
  const t = useT();
  const navigate = useNavigate();
  const { switchPortfolio, refreshShared } = useApp();
  const [token] = useState(() => window.location.hash.slice(1));
  const [invite, setInvite] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fail = e => setError(t({ 404: 'inv_err_expired', 409: 'inv_err_own' }[e.response?.status] ?? 'inv_err'));

  useEffect(() => {
    api.post('/api/invite/read', { token }).then(r => setInvite(r.data)).catch(fail);
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  async function accept() {
    setBusy(true);
    try {
      const { data } = await api.post('/api/invite/accept', { token });
      await refreshShared();
      switchPortfolio(data.id);
      navigate('/', { replace: true });
    } catch (e) { fail(e); setBusy(false); }
  }

  if (!invite && !error) return <PageSkeleton />;
  return (
    <Card>
      <EmptyState
        icon={UsersRound}
        className="py-16"
        title={error || t('inv_title').replace('{owner}', invite.owner).replace('{name}', invite.name)}
        description={error ? t('inv_err_hint') : t(`inv_desc_${invite.role}`)}
        action={(
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant={error ? 'primary' : 'ghost'} onClick={() => navigate('/', { replace: true })}>{t(error ? 'inv_home' : 'inv_decline')}</Button>
            {!error && <Button variant="primary" loading={busy} onClick={accept}>{t('inv_accept')}</Button>}
          </div>
        )}
      />
    </Card>
  );
}
