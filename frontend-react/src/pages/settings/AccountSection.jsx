import { parseLabels } from '../../utils/labels.js';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { RefreshCw, LogOut, KeyRound, Download, Upload, Copy, Check, ShieldCheck, ShieldOff, Smartphone, Trash2, Plus, UserPlus, Pencil } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useBilling } from '../../context/BillingContext';
import { useLanguage, useT } from '../../context/LanguageContext';
import { api } from '../../hooks/useApi';
import { Button, Card, Field, IconButton, Input, Modal, SegmentedControl, Select, useToast } from '../../components/ui';
import { ACCOUNT_TYPES } from '../../utils/accounts.js';
import { Row, Note, download } from './common.jsx';
import AccessModal from '../../components/AccessModal';
import ConfirmModal from '../../components/ConfirmModal';
import RenamePortfolioModal from '../../components/RenamePortfolioModal';
import { buildBackup, parseBackup } from '../../utils/backup.js';
import { localDate } from '../../utils/localDate.js';
import { claimPush } from '../../utils/pushSubscription.js';
import { passkeySupported, registerPasskey, isCancel } from '../../services/passkey.js';

function AccountCard() {
  const t = useT();
  const { displayName, logout, refresh } = useApp();
  const { language, setLanguage } = useLanguage();
  return (
    <Card title={t('account')}>
      <div className="px-4 pb-4">
        <Row label={t('logged_in_as')} value={displayName || '—'} />
        <Row label={t('language_section')}>
          <SegmentedControl
            options={[{ value: 'pl', label: 'Polski' }, { value: 'en', label: 'English' }]}
            value={language}
            onChange={setLanguage}
          />
        </Row>
        <Row label={t('auth_privacy')}>
          <a href="/polityka-prywatnosci.html" target="_blank" rel="noopener" className="text-ui font-medium text-accent-text">{t('privacy_updated')}</a>
        </Row>
        <div className="flex flex-wrap gap-2 pt-4">
          <Button variant="primary" size="sm" icon={RefreshCw} onClick={refresh}>{t('refresh_data')}</Button>
          <Button size="sm" icon={LogOut} onClick={logout}>{t('logout').replace(/\s*→$/, '')}</Button>
        </div>
      </div>
    </Card>
  );
}

// Adres e-mail do logowania i odzyskiwania hasła. Zapisuje się dopiero po wpisaniu kodu z wiadomości.
function EmailCard() {
  const t = useT();
  const { language } = useLanguage();
  const [state, setState] = useState(null);      // { enabled, email }
  const [form, setForm] = useState({ email: '', password: '', code: '' });
  const [sentTo, setSentTo] = useState(null);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);
  useEffect(() => { api.get('/api/email').then(r => setState(r.data)).catch(() => {}); }, []);
  if (!state?.enabled) return null;
  const set = field => e => setForm(f => ({ ...f, [field]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError(null); setDone(false); setLoading(true);
    const email = form.email.trim().toLowerCase();
    try {
      if (!sentTo) {
        await api.post('/api/email/code', { kind: 'link', email, password: form.password, lang: language });
        setSentTo(email);
      } else {
        const { data } = await api.post('/api/email/link', { email: sentTo, code: form.code });
        setState(s => ({ ...s, email: data.email })); setSentTo(null); setForm({ email: '', password: '', code: '' }); setDone(true);
      }
    } catch (err) { setError(err.response?.data?.error ?? t('auth_mail_err')); } finally { setLoading(false); }
  }

  return (
    <Card title={t('auth_email_label')}>
      <form onSubmit={submit} className="grid gap-3 p-4 sm:max-w-sm">
        <p className="text-small text-dim">{state.email ? t('email_current').replace('{email}', state.email) : t('email_none')}</p>
        {sentTo ? (
          <>
            <Note tone="info">{t('auth_mail_sent').replace('{email}', sentTo)}</Note>
            <Field label={t('auth_mail_code_label')}><Input value={form.code} onChange={set('code')} inputMode="numeric" autoComplete="one-time-code" /></Field>
          </>
        ) : (
          <>
            <Field label={t(state.email ? 'email_new' : 'auth_email_label')}><Input type="email" autoComplete="email" value={form.email} onChange={set('email')} /></Field>
            <Field label={t('current_password')}><Input type="password" autoComplete="current-password" value={form.password} onChange={set('password')} /></Field>
          </>
        )}
        <Note tone="err">{error}</Note>
        <Note tone="ok">{done && t('email_saved')}</Note>
        <div className="flex gap-2">
          <Button type="submit" variant="primary" loading={loading} disabled={sentTo ? !form.code : !form.email || !form.password}>{t(sentTo ? 'email_confirm' : 'auth_mail_send')}</Button>
          {sentTo && <Button variant="ghost" onClick={() => { setSentTo(null); setError(null); }}>{t('auth_mail_change')}</Button>}
        </div>
      </form>
    </Card>
  );
}

function ChangePasswordCard() {
  const t = useT();
  const [form, setForm] = useState({ current: '', next: '', next2: '' });
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);
  const incomplete = !form.current || !form.next || !form.next2;

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null); setSuccess(false);
    if (form.next !== form.next2) { setError(t('passwords_mismatch')); return; }
    setLoading(true);
    try {
      await api.post('/api/change-password', { current_password: form.current, new_password: form.next });
      claimPush().catch(() => {});       // zmiana hasła odpina powiadomienia od wszystkich urządzeń
      setSuccess(true);
      setForm({ current: '', next: '', next2: '' });
    } catch (err) {
      setError(err.response?.data?.error ?? t('password_error'));
    } finally { setLoading(false); }
  }

  return (
    <Card title={t('change_password')}>
      <form onSubmit={handleSubmit} className="grid gap-3 p-4 sm:max-w-sm">
        {[[t('current_password'), 'current', 'current-password'], [t('new_password'), 'next', 'new-password'], [t('repeat_new_password'), 'next2', 'new-password']].map(([label, field, ac]) => (
          <Field key={field} label={label}>
            <Input type="password" autoComplete={ac} value={form[field]} onChange={e => setForm(f => ({ ...f, [field]: e.target.value }))} />
          </Field>
        ))}
        <Note tone="err">{error}</Note>
        <Note tone="ok">{success && t('password_changed')}</Note>
        <Button type="submit" variant="primary" icon={KeyRound} loading={loading} disabled={incomplete} className="justify-self-start">
          {t('change_password_btn')}
        </Button>
      </form>
    </Card>
  );
}

// Logowanie dwuetapowe (TOTP). Włączanie: serwer daje sekret, użytkownik
// dodaje go w aplikacji (kod QR albo link na telefonie) i potwierdza pierwszym
// kodem. Wyłączanie wymaga hasła i kodu (albo kodu odzyskiwania).
// Klucze dostępu: logowanie Face ID / Touch ID bez hasła (WebAuthn).
function PasskeyCard() {
  const t = useT();
  const { locale } = useLanguage();
  const [keys, setKeys] = useState(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);
  const [loading, setLoading] = useState(false);
  const supported = passkeySupported();
  const load = () => api.get('/api/passkeys').then(r => setKeys(r.data)).catch(() => setKeys([]));
  useEffect(() => { load(); }, []);

  async function add(e) {
    e.preventDefault();
    setError(null); setDone(null); setLoading(true);
    try {
      await registerPasskey(password);
      setPassword('');
      setDone(t('pk_added'));
      load();
    } catch (err) {
      if (!isCancel(err)) setError(err.response?.data?.error ?? t('pk_add_err'));
    } finally { setLoading(false); }
  }
  async function remove(id) {
    setError(null); setDone(null);
    try { await api.post('/api/passkey/delete', { id }); load(); } catch (err) { setError(err.response?.data?.error ?? t('pk_add_err')); }
  }
  const fmtDate = iso => (iso ? new Date(iso).toLocaleDateString(locale) : '—');

  return (
    <Card title={t('pk_title')}>
      <div className="grid gap-3 p-4">
        <p className="text-small text-dim">{t('pk_sub')}</p>
        {keys?.length > 0 && (
          <ul className="divide-y divide-line rounded-card-sm border border-line">
            {keys.map(k => (
              <li key={k.id} className="flex items-center gap-3 px-3 py-2">
                <Smartphone size={16} aria-hidden className="shrink-0 text-faint" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-small font-semibold text-fg">{k.name}</div>
                  <div className="text-tiny text-faint">{t('pk_added_on').replace('{date}', fmtDate(k.createdAt))}{k.lastUsed ? ` · ${t('pk_last_used').replace('{date}', fmtDate(k.lastUsed))}` : ''}</div>
                </div>
                <Button size="sm" variant="ghost" icon={Trash2} aria-label={t('pk_remove').replace('{name}', k.name)} onClick={() => remove(k.id)} />
              </li>
            ))}
          </ul>
        )}
        {supported
          ? (
            <form onSubmit={add} className="grid gap-3 sm:max-w-sm">
              <Field label={t('current_password')}>
                <Input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />
              </Field>
              <Button type="submit" variant="primary" icon={Plus} loading={loading} disabled={!password} className="justify-self-start">{t('pk_add')}</Button>
            </form>
          )
          : <p className="text-small text-faint">{t('pk_unsupported')}</p>}
        <Note tone="err">{error}</Note>
        <Note tone="ok">{done}</Note>
      </div>
    </Card>
  );
}

function TwoFactorCard() {
  const t = useT();
  const [enabled, setEnabled] = useState(null);      // null = ładowanie
  const [setup, setSetup] = useState(null);           // { secret, uri, qr }
  const [disabling, setDisabling] = useState(false);
  const [form, setForm] = useState({ code: '', password: '' });
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api.get('/api/2fa').then(r => setEnabled(!!r.data.enabled)).catch(() => setEnabled(false));
  }, []);

  const set = field => e => setForm(f => ({ ...f, [field]: e.target.value }));
  const fail = err => setError(err.response?.data?.error ?? t('tfa_error'));
  const reset = () => { setForm({ code: '', password: '' }); setError(null); };

  async function start() {
    reset(); setDone(null); setLoading(true);
    try {
      const { data } = await api.post('/api/2fa/setup', {});
      const qr = await QRCode.toDataURL(data.uri, { margin: 1, width: 192 });
      setSetup({ ...data, qr });
    } catch (err) { fail(err); } finally { setLoading(false); }
  }
  async function confirm(e) {
    e.preventDefault(); setError(null); setLoading(true);
    try {
      await api.post('/api/2fa/enable', { code: form.code.trim(), password: form.password });
      setSetup(null); setEnabled(true); reset(); setDone(t('tfa_enabled_ok'));
    } catch (err) { fail(err); } finally { setLoading(false); }
  }
  async function disable(e) {
    e.preventDefault(); setError(null); setLoading(true);
    try {
      await api.post('/api/2fa/disable', { password: form.password, code: form.code.trim() });
      setDisabling(false); setEnabled(false); reset(); setDone(t('tfa_disabled_ok'));
    } catch (err) { fail(err); } finally { setLoading(false); }
  }
  async function copySecret() {
    try {
      await navigator.clipboard.writeText(setup.secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* schowek niedostępny */ }
  }

  const codeField = (
    <Field label={t('tfa_code_label')}>
      <Input inputMode="numeric" autoComplete="one-time-code" placeholder="123 456" value={form.code} onChange={set('code')} />
    </Field>
  );

  return (
    <Card title={t('tfa_title')}>
      <div className="grid gap-3 p-4">
        <p className="text-small text-dim">{t('tfa_sub')}</p>
        {enabled != null && (
          <p className={`text-small font-semibold ${enabled ? 'text-up' : 'text-faint'}`}>
            {enabled ? t('tfa_status_on') : t('tfa_status_off')}
          </p>
        )}

        {setup && (
          <form onSubmit={confirm} className="grid gap-3 sm:max-w-sm">
            <p className="text-small text-dim">{t('tfa_step_scan')}</p>
            <img src={setup.qr} alt={t('tfa_qr_alt')} width={192} height={192} className="rounded-card-sm bg-white p-1" />
            <a href={setup.uri} className="text-small font-semibold text-accent-text sm:hidden">{t('tfa_open_app')}</a>
            <div>
              <p className="text-small text-faint">{t('tfa_manual')}</p>
              <div className="mt-1 flex items-center gap-2">
                <span className="select-all break-all font-mono text-ui text-fg">{setup.secret.match(/.{1,4}/g).join(' ')}</span>
                <Button size="sm" variant="ghost" icon={copied ? Check : Copy} onClick={copySecret}>{copied ? t('rc_copied') : t('rc_copy')}</Button>
              </div>
            </div>
            <p className="text-small text-dim">{t('tfa_step_code')}</p>
            {codeField}
            <Field label={t('current_password')}>
              <Input type="password" autoComplete="current-password" value={form.password} onChange={set('password')} />
            </Field>
            <Note tone="err">{error}</Note>
            <div className="flex gap-2">
              <Button type="submit" variant="primary" icon={ShieldCheck} loading={loading} disabled={!form.code.trim() || !form.password}>{t('tfa_confirm')}</Button>
              <Button variant="ghost" onClick={() => { setSetup(null); reset(); }}>{t('cancel')}</Button>
            </div>
          </form>
        )}

        {disabling && (
          <form onSubmit={disable} className="grid gap-3 sm:max-w-sm">
            <Field label={t('current_password')}>
              <Input type="password" autoComplete="current-password" value={form.password} onChange={set('password')} />
            </Field>
            {codeField}
            <p className="text-small text-faint">{t('tfa_disable_hint')}</p>
            <Note tone="err">{error}</Note>
            <div className="flex gap-2">
              <Button type="submit" variant="danger" icon={ShieldOff} loading={loading} disabled={!form.password || !form.code.trim()}>{t('tfa_disable')}</Button>
              <Button variant="ghost" onClick={() => { setDisabling(false); reset(); }}>{t('cancel')}</Button>
            </div>
          </form>
        )}

        <Note tone="ok">{done}</Note>
        {enabled === true && <p className="text-small text-warn">{t('tfa_keep_codes')}</p>}
        {!setup && !disabling && enabled != null && (
          <>
            {!enabled && <Note tone="err">{error}</Note>}
            {enabled
              ? <Button icon={ShieldOff} onClick={() => { reset(); setDone(null); setDisabling(true); }} className="justify-self-start">{t('tfa_disable')}</Button>
              : <Button variant="primary" icon={Smartphone} loading={loading} onClick={start} className="justify-self-start">{t('tfa_enable')}</Button>}
          </>
        )}
      </div>
    </Card>
  );
}

function RecoveryCodesCard() {
  const t = useT();
  const [codes, setCodes] = useState(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  async function generate(e) {
    e.preventDefault();
    setError(null); setLoading(true);
    try {
      const res = await api.post('/api/recovery-codes', { password });
      setCodes(res.data.codes);
      setPassword('');
    } catch (err) {
      setError(err.response?.data?.error ?? t('rc_error'));
    } finally { setLoading(false); }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* schowek niedostępny */ }
  }

  return (
    <Card title={t('rc_title')}>
      <div className="grid gap-3 p-4">
        <p className="text-small text-dim">{t('rc_sub')}</p>
        <p className="text-small text-warn">{t('rc_regen_warn')}</p>
        {codes && (
          <>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2">
              {codes.map(c => (
                <span key={c} className="select-all rounded-card-sm border border-line bg-panel-2 px-1.5 py-2 text-center font-mono text-ui text-fg">{c}</span>
              ))}
            </div>
            <div className="flex gap-2">
              <Button size="sm" icon={Download} onClick={() => download(new Blob([`Zyskomierz — ${t('rc_title')}\n\n${codes.join('\n')}\n`], { type: 'text/plain' }), 'myfund-recovery-codes.txt')}>{t('rc_download')}</Button>
              <Button size="sm" icon={copied ? Check : Copy} onClick={copy}>{copied ? t('rc_copied') : t('rc_copy')}</Button>
            </div>
          </>
        )}
        <form onSubmit={generate} className="grid gap-3 sm:max-w-sm">
          <Field label={t('current_password')}>
            <Input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />
          </Field>
          <Note tone="err">{error}</Note>
          <Button type="submit" variant="primary" icon={ShieldCheck} loading={loading} disabled={!password} className="justify-self-start">{t('rc_generate')}</Button>
        </form>
      </div>
    </Card>
  );
}

function ExportDataCard() {
  const t = useT();
  const { restorePortfolios, portfolios } = useApp();
  const { isPro, free } = useBilling();
  const [error, setError] = useState(null);
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [pending, setPending] = useState(null);
  const fileRef = useRef(null);

  // Każdy portfel osobno (utils/backup.js) — widok „Wszystkie" miał już
  // zsumowane pozycje i gotówkę, więc z niego nie dało się nic odtworzyć.
  async function exportAll() {
    setError(null); setInfo(null); setLoading(true);
    try {
      const list = (await api.get('/api/portfolios')).data;
      const datas = await Promise.all(list.map(p => api.get(`/api/portfolios/${p.id}/data`).then(r => r.data)));
      const payload = buildBackup(list, Object.fromEntries(list.map((p, i) => [p.id, datas[i]])));
      download(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), `zyskomierz-export-${localDate()}.json`);
    } catch {
      setError(t('export_error'));
    } finally { setLoading(false); }
  }

  function readFile(file) {
    if (!file) return;
    setError(null); setInfo(null);
    file.text()
      .then(text => {
        const entries = parseBackup(JSON.parse(text), t('restore_combined_name'));
        if (!isPro && portfolios.length + entries.length > free.portfolios) {
          setError(t('restore_plan_limit').replace('{n}', entries.length).replace('{max}', free.portfolios));
        } else setPending(entries);
      })
      .catch(() => setError(t('restore_bad_file')))
      .finally(() => { if (fileRef.current) fileRef.current.value = ''; });
  }

  async function restore() {
    const entries = pending;
    setPending(null); setRestoring(true);
    try {
      const n = await restorePortfolios(entries);
      setInfo(t('restore_done').replace('{n}', n));
    } catch (e) {
      setError(`${t('restore_error')} ${e.message ?? ''}`.trim());
    } finally { setRestoring(false); }
  }

  return (
    <Card title={t('export_title')}>
      <div className="grid gap-3 p-4">
        <p className="text-small text-dim">{t('export_desc')}</p>
        <p className="text-small text-dim">{t('restore_desc')}</p>
        <Note tone="err">{error}</Note>
        {info && <p role="status" className="text-small text-up">{info}</p>}
        <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={e => readFile(e.target.files[0])} />
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon={Download} loading={loading} onClick={exportAll}>{t('export_btn')}</Button>
          <Button icon={Upload} loading={restoring} onClick={() => fileRef.current?.click()}>{t('restore_btn')}</Button>
        </div>
      </div>
      {pending && (
        <ConfirmModal
          danger={false}
          message={t('restore_confirm').replace('{n}', pending.length)}
          detail={`${pending.map(p => p.name).join(', ')}. ${t('restore_confirm_detail')}`}
          confirmLabel={t('restore_btn')}
          onConfirm={restore}
          onCancel={() => setPending(null)}
        />
      )}
    </Card>
  );
}

// Usunięcie portfela razem z jego pozycjami, transakcjami i historią.
// Ostatniego portfela usunąć się nie da (serwer też tego pilnuje).
function PortfoliosCard() {
  const t = useT();
  const { portfolios, deletePortfolio, updatePortfolio, refresh } = useApp();
  const { showToast } = useToast();
  const [target, setTarget] = useState(null);
  const [access, setAccess] = useState(null);
  const [renaming, setRenaming] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  const last = portfolios.length <= 1;

  async function remove() {
    const p = target;
    setTarget(null); setError(null); setBusy(p.id);
    try {
      await deletePortfolio(p.id);
      refresh();
    } catch (e) {
      setError(e.response?.data?.error ?? e.message);
    } finally { setBusy(null); }
  }

  // Typ konta decyduje o podatku (PIT-38, optymalizator, dywidendy) —
  // poprawka, gdy portfel założono z niewłaściwym typem.
  async function changeType(p, accountType) {
    setError(null); setBusy(p.id);
    try {
      await updatePortfolio(p.id, p.name, p.currency, accountType);
      refresh();
      showToast(t('pfl_type_saved').replace('{name}', p.name).replace('{type}', accountType || t('account_type_standard')), { type: 'success' });
    } catch (e) {
      setError(e.response?.data?.error ?? e.message);
    } finally { setBusy(null); }
  }

  return (
    <Card title={t('pfl_manage_title')}>
      <div className="grid gap-2 p-4">
        <Note tone="err">{error}</Note>
        {portfolios.map(p => (
          <div key={p.id} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-card-sm border border-line px-3 py-2">
            <span className="flex min-w-0 flex-1 basis-full items-center gap-1 text-fg sm:basis-0">
              <span className="truncate">{p.name}</span>
              <IconButton icon={Pencil} size="sm" label={`${t('pfl_rename')}: ${p.name}`} onClick={() => setRenaming(p)} />
            </span>
            <span className="shrink-0 text-small text-faint max-sm:flex-1">{p.currency}</span>
            <Select
              aria-label={t('pfl_type_for').replace('{name}', p.name)}
              className="w-28 shrink-0"
              value={p.accountType || p.account_type || ''}
              disabled={busy === p.id}
              onChange={e => changeType(p, e.target.value)}
            >
              {ACCOUNT_TYPES.map(at => <option key={at} value={at}>{at || t('account_type_standard')}</option>)}
            </Select>
            <Button size="sm" icon={UserPlus} aria-label={`${t('acc_btn')}: ${p.name}`} onClick={() => setAccess(p)}>{t('acc_btn')}</Button>
            <Button
              size="sm" variant="danger" icon={Trash2}
              loading={busy === p.id}
              disabled={last}
              title={last ? t('pfl_delete_last') : undefined}
              onClick={() => setTarget(p)}
            >
              {t('delete')}
            </Button>
          </div>
        ))}
        {last && <p className="text-small text-faint">{t('pfl_delete_last')}</p>}
        <p className="text-small text-faint">{t('pfl_type_hint')}</p>
      </div>
      {renaming && <RenamePortfolioModal portfolio={renaming} onClose={() => setRenaming(null)} />}
      {access && <AccessModal portfolio={access} onClose={() => setAccess(null)} />}
      {target && (
        <ConfirmModal
          message={t('pfl_delete_confirm').replace('{name}', target.name)}
          detail={t('pfl_delete_detail')}
          confirmLabel={t('pfl_delete_btn')}
          onConfirm={remove}
          onCancel={() => setTarget(null)}
        />
      )}
    </Card>
  );
}

// Grupy portfeli: własny widok z kilku portfeli (np. „Emerytura” = IKE +
// zwykły rachunek) — w przełączniku portfeli pod „Wszystkie”.
function GroupModal({ initial, portfolios, onSave, onClose }) {
  const t = useT();
  const [name, setName] = useState(initial?.name ?? '');
  const [ids, setIds] = useState(new Set(initial?.portfolioIds ?? []));
  const [labels, setLabels] = useState((initial?.labels ?? []).join(', '));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const toggle = id => setIds(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  async function save() {
    if (!name.trim()) { setError(t('group_err_name')); return; }
    if (ids.size < 1) { setError(t('group_err_pick')); return; }
    setSaving(true);
    try {
      await onSave({ id: initial?.id ?? Math.random().toString(36).slice(2, 10), name: name.trim(), portfolioIds: portfolios.filter(p => ids.has(p.id)).map(p => p.id), labels: parseLabels(labels) });
      onClose();
    } catch (e) { setError(e.response?.data?.error ?? e.message); } finally { setSaving(false); }
  }
  return (
    <Modal size="sm" title={initial ? t('group_edit') : t('group_new')} onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>{t('cancel')}</Button><Button variant="primary" loading={saving} onClick={save}>{t('save_btn')}</Button></>}>
      <form className="grid gap-4" onSubmit={e => { e.preventDefault(); save(); }}>
        <Field label={t('group_name')}><Input value={name} onChange={e => setName(e.target.value)} placeholder={t('group_name_ph')} /></Field>
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-label font-semibold uppercase text-dim">{t('group_portfolios')}</legend>
          {portfolios.map(p => (
            <label key={p.id} className="flex cursor-pointer items-center gap-3 text-ui text-fg">
              <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={ids.has(p.id)} onChange={() => toggle(p.id)} />
              <span className="flex-1">{p.name}</span>
              <span className="text-small text-faint">{[p.currency, p.accountType || p.account_type].filter(Boolean).join(' · ')}</span>
            </label>
          ))}
        </fieldset>
        <Field label={t('group_labels')} hint={t('group_labels_hint')}>
          <Input value={labels} onChange={e => setLabels(e.target.value)} placeholder={t('lbl_ph')} />
        </Field>
        <Note tone="err">{error}</Note>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function GroupsCard() {
  const t = useT();
  const { portfolios, groups = [], saveGroups } = useApp();
  const [edit, setEdit] = useState(null);
  const [del, setDel] = useState(null);
  const upsert = g => saveGroups(groups.some(x => x.id === g.id) ? groups.map(x => (x.id === g.id ? g : x)) : [...groups, g]);
  if (portfolios.length < 2) return null;
  const nameOf = id => portfolios.find(p => p.id === id)?.name;
  return (
    <Card title={t('groups_title')} actions={<Button size="sm" icon={Plus} onClick={() => setEdit({})}>{t('group_new')}</Button>}>
      <div className="grid gap-2 p-4">
        <p className="text-small text-dim">{t('groups_desc')}</p>
        {groups.map(g => (
          <div key={g.id} className="flex items-center gap-3 rounded-card-sm border border-line px-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-fg">{g.name}</span>
              <span className="block truncate text-small text-faint">{g.portfolioIds.map(nameOf).filter(Boolean).join(' + ')}{g.labels?.length ? ` · ${t('lbl_field').toLowerCase()}: ${g.labels.join(', ')}` : ''}</span>
            </span>
            <Button size="sm" variant="ghost" onClick={() => setEdit(g)}>{t('edit')}</Button>
            <Button size="sm" variant="danger" icon={Trash2} onClick={() => setDel(g)}>{t('delete')}</Button>
          </div>
        ))}
      </div>
      {edit && <GroupModal initial={edit.id ? edit : null} portfolios={portfolios} onSave={upsert} onClose={() => setEdit(null)} />}
      {del && <ConfirmModal message={t('group_delete_confirm').replace('{name}', del.name)} detail={t('group_delete_detail')} onConfirm={() => { const g = del; setDel(null); saveGroups(groups.filter(x => x.id !== g.id)); }} onCancel={() => setDel(null)} />}
    </Card>
  );
}

// Usunięcie konta ze wszystkimi danymi (/api/account/delete): hasło i potwierdzenie.
function DeleteAccountCard() {
  const t = useT();
  const { logout } = useApp();
  const { showToast } = useToast();
  const [password, setPassword] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  async function remove() {
    setConfirming(false); setError(null); setLoading(true);
    try {
      await api.post('/api/account/delete', { password });
      logout();
      try { localStorage.clear(); } catch { /* pamięć przeglądarki niedostępna */ }
      showToast(t('acd_done'), { type: 'success' });
    } catch (err) {
      setError(err.response?.data?.error ?? t('acd_err'));
      setLoading(false);
    }
  }

  return (
    <Card title={t('acd_title')}>
      <form onSubmit={e => { e.preventDefault(); setConfirming(true); }} className="grid gap-3 p-4">
        <p className="text-small text-dim">{t('acd_desc')}</p>
        <Field label={t('current_password')} className="sm:max-w-sm">
          <Input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />
        </Field>
        <Note tone="err">{error}</Note>
        <Button type="submit" variant="danger" icon={Trash2} loading={loading} disabled={!password} className="justify-self-start">{t('acd_btn')}</Button>
      </form>
      {confirming && <ConfirmModal message={t('acd_confirm')} detail={t('acd_confirm_detail')} confirmLabel={t('acd_confirm_btn')} onConfirm={remove} onCancel={() => setConfirming(false)} />}
    </Card>
  );
}

const ViewportDiag = lazy(() => import('../../components/ViewportDiag.jsx'));

// Widget na iPhone'a przez Scriptable: klucz tylko do odczytu (/api/widget-token)
// i gotowy skrypt z nim (utils/widgetScript.js). Klucz widać tylko raz.
function WidgetCard() {
  const t = useT();
  const { locale } = useLanguage();
  const { portfolios } = useApp();
  const [state, setState] = useState(null);      // { enabled, createdAt, lastUsed }
  const [token, setToken] = useState('');        // tylko zaraz po utworzeniu
  const [pf, setPf] = useState('');              // domyślny portfel widgetu ('' — wszystkie)
  const [script, setScript] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const [error, setError] = useState(null);
  const load = () => api.get('/api/widget-token').then(r => setState(r.data)).catch(() => setState({ enabled: false }));
  useEffect(() => { load(); }, []);
  const fmt = iso => (iso ? new Date(iso).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

  async function create() {
    setBusy(true); setError(null); setCopied(false);
    try {
      const r = await api.post('/api/widget-token', { action: 'create' });
      setToken(r.data.token);
      await load();
    } catch (e) {
      setError(e.response?.data?.error ?? e.message);
    } finally { setBusy(false); }
  }
  async function disable() {
    setConfirmOff(false); setBusy(true); setError(null);
    try {
      await api.post('/api/widget-token', { action: 'delete' });
      setToken('');
      await load();
    } catch (e) {
      setError(e.response?.data?.error ?? e.message);
    } finally { setBusy(false); }
  }
  // Zapisane na koncie, więc działa bez wklejania skryptu od nowa.
  async function setWhole(value) {
    const wholeWealth = value === 'all';
    setError(null); setState(s => ({ ...s, wholeWealth }));
    try { await api.post('/api/widget-token', { action: 'options', wholeWealth }); }
    catch { setError(t('save_error')); load(); }
  }
  // Skrypt z kluczem i wybranym portfelem — zmiana portfela go przelicza.
  useEffect(() => {
    if (!token) { setScript(''); return; }
    let cancelled = false;
    import('../../utils/widgetScript.js').then(({ widgetScript }) => {
      if (cancelled) return;
      const origin = window.location.origin;
      setScript(widgetScript({ apiBase: import.meta.env.VITE_API_URL || origin, token, appUrl: `${origin}/`, portfolio: pf }));
      setCopied(false);
    });
    return () => { cancelled = true; };
  }, [token, pf]);

  async function copy() {
    try { await navigator.clipboard.writeText(script); setCopied(true); } catch { setError(t('wdg_copy_failed')); }
  }

  return (
    <Card title={t('wdg_title')}>
      <div className="grid gap-3 p-4">
        <p className="text-small text-dim">{t('wdg_desc')}</p>
        <Note tone="err">{error}</Note>
        {portfolios.length > 1 && (
          <Field label={t('wdg_portfolio')} hint={t('wdg_portfolio_hint').replace('{names}', portfolios.map(p => `„${p.name}”`).join(', '))}>
            <Select value={pf} onChange={e => setPf(e.target.value)} aria-label={t('wdg_portfolio')}>
              <option value="">{t('wdg_portfolio_all')}</option>
              {portfolios.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
        )}
        {state?.enabled && (
          <div className="grid gap-2">
            <p className="text-label font-semibold uppercase text-dim">{t('wdg_amount')}</p>
            <SegmentedControl
              aria-label={t('wdg_amount')}
              options={[{ value: 'listed', label: t('wdg_amount_listed') }, { value: 'all', label: t('wdg_amount_all') }]}
              value={state.wholeWealth ? 'all' : 'listed'}
              onChange={setWhole}
            />
            <p className="text-small text-faint">{t('wdg_amount_hint')}</p>
          </div>
        )}
        {state?.enabled && !script && (
          <p className="text-small text-fg">{t('wdg_enabled').replace('{created}', fmt(state.createdAt)).replace('{used}', fmt(state.lastUsed))}</p>
        )}
        {script && (
          <div className="grid gap-2">
            <p className="text-small font-semibold text-warn">{t('wdg_once')}</p>
            <textarea readOnly value={script} aria-label={t('wdg_script')} rows={6}
              className="w-full rounded-card-sm border border-line bg-panel-2 p-2 font-mono text-tiny text-fg"
              onFocus={e => e.target.select()} />
            <div><Button size="sm" variant="primary" icon={copied ? Check : Copy} onClick={copy}>{copied ? t('wdg_copied') : t('wdg_copy')}</Button></div>
            <ol className="list-decimal space-y-1 pl-5 text-small text-dim">
              {['wdg_step1', 'wdg_step2', 'wdg_step3', 'wdg_step4'].map(k => <li key={k}>{t(k)}</li>)}
            </ol>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={state?.enabled ? 'secondary' : 'primary'} loading={busy} disabled={!state} onClick={create}>
            {state?.enabled ? t('wdg_new_key') : t('wdg_create')}
          </Button>
          {state?.enabled && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmOff(true)}>{t('wdg_disable')}</Button>}
        </div>
        {state?.enabled && <p className="text-small text-faint">{t('wdg_new_key_hint')}</p>}
      </div>
      {confirmOff && (
        <ConfirmModal message={t('wdg_disable_confirm')} confirmLabel={t('wdg_disable')} onConfirm={disable} onCancel={() => setConfirmOff(false)} />
      )}
    </Card>
  );
}

// Diagnostyka ekranu — do zgłaszania problemów z układem na iPhonie (PWA).
function ViewportDiagCard() {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <Card title={t('diag_title')}>
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <p className="min-w-0 flex-1 text-small text-dim">{t('diag_desc')}</p>
        <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>{t('diag_open')}</Button>
      </div>
      {open && <Suspense fallback={null}><ViewportDiag onClose={() => setOpen(false)} /></Suspense>}
    </Card>
  );
}

export default function AccountSection() {
  return (
    <div className="space-y-4">
      <AccountCard />
      <EmailCard />
      <ChangePasswordCard />
      <PasskeyCard />
      <TwoFactorCard />
      <RecoveryCodesCard />
      <ExportDataCard />
      <PortfoliosCard />
      <GroupsCard />
      <WidgetCard />
      {localStorage.getItem('myfund_demo') !== '1' && <DeleteAccountCard />}
      <ViewportDiagCard />
    </div>
  );
}
