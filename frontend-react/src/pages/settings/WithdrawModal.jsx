import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { api } from '../../hooks/useApi.js';
import { useLanguage, useT } from '../../context/LanguageContext';
import { Button, Callout, Field, Input, Modal, Skeleton } from '../../components/ui';
import { Note, Row, download } from './common.jsx';

export const money = (grosze, locale) => `${(grosze / 100).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} zł`;
const daysText = (n, locale) => n.toLocaleString(locale, { style: 'unit', unit: 'day', unitDisplay: 'long' });
const at = (iso, locale) => new Date(iso).toLocaleString(locale, { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Warsaw' });

// Potwierdzenie odstąpienia: na ekranie i do pobrania. r — odpowiedź serwera (server.py, _receipt).
export function Receipt({ r }) {
  const t = useT();
  const { locale } = useLanguage();
  const rows = [
    ['wd_statement', t('wd_statement_text')], ['wd_number', r.number], ['wd_stated', at(r.statedAt, locale)],
    ...(r.concludedAt ? [['wd_concluded', at(r.concludedAt, locale)]] : []), ['wd_name', r.name], ['wd_email', r.email],
    ...(r.paid == null ? [] : [['wd_paid', money(r.paid, locale)], ['wd_used', daysText(r.days, locale)], ['wd_refund', money(r.refund, locale)]]),
  ];
  const note = t(r.done ? 'wd_done' : 'wd_waiting');
  const save = () => download(new Blob([`Zyskomierz – ${t('wd_receipt')}\n\n${rows.map(([k, v]) => `${t(k)}: ${v}`).join('\n')}\n\n${note}\n`], { type: 'text/plain;charset=utf-8' }), 'zyskomierz-odstapienie.txt');
  return (
    <div className="grid gap-3">
      <Callout tone={r.done ? 'up' : 'warn'}>{note}</Callout>
      <div>{rows.map(([k, v]) => <Row key={k} label={t(k)} value={v} />)}</div>
      <Button icon={Download} onClick={save}>{t('wd_save')}</Button>
    </div>
  );
}

// Odstąpienie od umowy w 14 dni: oświadczenie i osobne potwierdzenie. until — ostatni dzień.
export default function WithdrawModal({ until, onClose }) {
  const t = useT();
  const { locale } = useLanguage();
  const [quote, setQuote] = useState(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [state, setState] = useState('');
  const [receipt, setReceipt] = useState(null);
  useEffect(() => {
    let cancelled = false;
    api.get('/api/billing/withdraw').then(r => { if (!cancelled) setQuote(r.data); }).catch(() => { if (!cancelled) setQuote({}); });
    return () => { cancelled = true; };
  }, []);

  async function submit(e) {
    e.preventDefault();
    setState('busy');
    try {
      const { data } = await api.post('/api/billing/withdraw', { name, email });
      setReceipt(data); setState('');
    } catch (err) { setState(err.response?.data?.error === 'invalid_form' ? 'wd_err_form' : err.response?.data?.error === 'too_late' ? 'wd_err_late' : 'wd_err'); }
  }

  return (
    <Modal
      title={t(receipt ? 'wd_receipt' : 'wd_title')} onClose={onClose} dismissible={state !== 'busy'}
      footer={receipt ? <Button variant="primary" onClick={onClose}>{t('close_btn')}</Button> : (
        <><Button variant="ghost" onClick={onClose}>{t('cancel')}</Button><Button type="submit" form="wd-form" variant="danger" loading={state === 'busy'}>{t('wd_confirm')}</Button></>
      )}
    >
      {receipt ? <Receipt r={receipt} /> : (
        <form id="wd-form" onSubmit={submit} className="grid gap-4">
          <p className="text-ui text-dim">{t('wd_intro').replace('{date}', new Date(until).toLocaleDateString(locale, { day: 'numeric', month: 'long', timeZone: 'Europe/Warsaw' }))}</p>
          {!quote ? <Skeleton className="h-24 w-full" /> : quote.paid != null && (
            <div>
              <Row label={t('wd_paid')} value={money(quote.paid, locale)} />
              <Row label={t('wd_used')} value={daysText(quote.days, locale)} />
              <Row label={t('wd_refund')} value={money(quote.refund, locale)} />
            </div>
          )}
          <Field label={t('wd_name')} required><Input value={name} onChange={e => setName(e.target.value)} autoComplete="name" maxLength={120} /></Field>
          <Field label={t('wd_email')} hint={t('wd_email_hint')} required><Input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" maxLength={200} /></Field>
          <p className="text-small text-faint">{t('wd_after')}</p>
          {state && state !== 'busy' && <Note tone="err">{t(state)}</Note>}
        </form>
      )}
    </Modal>
  );
}
