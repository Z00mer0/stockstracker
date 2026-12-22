import { useEffect, useState } from 'react';
import { Check, Copy, History, Link2, Share2, Trash2 } from 'lucide-react';
import { useLanguage, useT } from '../context/LanguageContext';
import { api } from '../hooks/useApi';
import { formatDate } from '../utils/format.js';
import ChangeLogModal from './ChangeLogModal.jsx';
import { Button, Field, IconButton, Modal, Select } from './ui';

const ROLES = ['viewer', 'editor'];

// Kto oprócz właściciela ma dostęp do portfela: zaproszenia, role, odebranie.
export default function AccessModal({ portfolio, onClose }) {
  const t = useT();
  const { locale } = useLanguage();
  const [data, setData] = useState(null);
  const [role, setRole] = useState('viewer');
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState(false);
  const url = `/api/portfolios/${portfolio.id}/access`;
  const fail = e => setError(e.response?.status === 400 ? e.response.data.error : t('save_error'));
  const load = () => api.get(url).then(r => setData(r.data)).catch(fail);
  useEffect(() => { load(); }, [url]); // eslint-disable-line react-hooks/exhaustive-deps

  async function send(body) {
    setBusy(true); setError('');
    try {
      const r = await api.post(url, body);
      if (body.action === 'invite') { setLink(`${window.location.origin}/invite#${r.data.token}`); setCopied(false); }
      await load();
    } catch (e) { fail(e); } finally { setBusy(false); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(link); setCopied(true); } catch { /* brak schowka — link jest widoczny */ }
  }

  if (log) return <ChangeLogModal portfolio={portfolio} onClose={() => setLog(false)} />;
  const roleOptions = ROLES.map(r => <option key={r} value={r}>{t(`acc_role_${r}`)}</option>);
  return (
    <Modal size="md" title={t('acc_title').replace('{name}', portfolio.name)} description={t('acc_desc')} onClose={onClose}
      footer={<><Button variant="ghost" icon={History} onClick={() => setLog(true)}>{t('chg_title')}</Button><Button onClick={onClose}>{t('close_btn')}</Button></>}>
      <div className="grid gap-5">
        <section className="grid gap-2">
          <h3 className="text-ui font-semibold text-fg">{t('acc_people')}</h3>
          {data && !data.members.length && <p className="text-small text-faint">{t('acc_nobody')}</p>}
          {data?.members.map(m => (
            <div key={m.username} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card-sm border border-line px-3 py-2">
              <span className="min-w-0 flex-1 basis-32">
                <span className="block truncate font-semibold text-fg">{m.name}</span>
                <span className="block text-tiny text-faint">{t('acc_since').replace('{date}', formatDate(m.since, locale))}</span>
              </span>
              <Select className="w-40" aria-label={`${t('cli_role')}: ${m.name}`} value={m.role} disabled={busy} onChange={e => send({ action: 'role', username: m.username, role: e.target.value })}>{roleOptions}</Select>
              <IconButton icon={Trash2} label={`${t('acc_remove')}: ${m.name}`} disabled={busy} onClick={() => send({ action: 'remove', username: m.username })} />
            </div>
          ))}
          {data?.invites.map(i => (
            <div key={i.id} className="flex items-center gap-3 rounded-card-sm border border-dashed border-line px-3 py-2 text-small text-dim">
              <span className="min-w-0 flex-1">{t('acc_pending').replace('{role}', t(`acc_role_${i.role}`)).replace('{date}', formatDate(i.expiresAt, locale))}</span>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => send({ action: 'cancel', id: i.id })}>{t('cancel')}</Button>
            </div>
          ))}
        </section>
        <section className="grid gap-3">
          <h3 className="text-ui font-semibold text-fg">{t('acc_invite')}</h3>
          <Field label={t('cli_role')} hint={t(`acc_hint_${role}`)}>
            <Select value={role} onChange={e => setRole(e.target.value)}>{roleOptions}</Select>
          </Field>
          <Button variant="primary" icon={Link2} loading={busy} onClick={() => send({ action: 'invite', role })}>{t('acc_make_link')}</Button>
          {link && (
            <div className="grid gap-2 rounded-card-sm border border-line p-3">
              <p className="break-all font-mono text-small text-fg" data-testid="invite-link">{link}</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" icon={copied ? Check : Copy} onClick={copy}>{copied ? t('rc_copied') : t('share_copy_link')}</Button>
                {navigator.share && <Button size="sm" icon={Share2} onClick={() => navigator.share({ url: link }).catch(() => {})}>{t('share_send')}</Button>}
              </div>
              <p className="text-small text-faint">{t('acc_link_hint')}</p>
            </div>
          )}
          {error && <p role="alert" className="text-small text-down">{error}</p>}
        </section>
      </div>
    </Modal>
  );
}
