import { useEffect, useState } from 'react';
import { api } from '../hooks/useApi.js';
import { useT } from '../context/LanguageContext';
import TermsText from './TermsText.jsx';
import { Button, Modal } from './ui';
import { Note } from '../pages/settings/common.jsx';

// Konto założone przed regulaminem albo przed jego nową wersją: pytamy przy wejściu, aż do akceptacji.
export default function TermsPrompt() {
  const t = useT();
  const [version, setVersion] = useState(null);
  const [state, setState] = useState('');
  useEffect(() => {
    let cancelled = false;
    api.get('/api/terms').then(r => { if (!cancelled && r.data.version && !r.data.accepted) setVersion(r.data.version); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);
  if (!version) return null;
  const accept = async () => {
    setState('busy');
    try { await api.post('/api/terms', { version }); setVersion(null); } catch { setState('err'); }
  };
  return (
    <Modal
      size="sm" title={t('terms_title')} onClose={() => setVersion(null)}
      footer={<><Button variant="ghost" onClick={() => setVersion(null)}>{t('terms_later')}</Button><Button variant="primary" loading={state === 'busy'} onClick={accept}>{t('terms_yes')}</Button></>}
    >
      <div className="grid gap-3 text-ui text-dim">
        <p>{t('terms_why')}</p>
        <p><TermsText version={version} /></p>
        {state === 'err' && <Note tone="err">{t('save_error')}</Note>}
      </div>
    </Modal>
  );
}
