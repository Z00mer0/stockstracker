import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../context/AppContext';
import { useLanguage, useT } from '../../context/LanguageContext';
import { usePrivacy } from '../../context/PrivacyContext';
import { Button, useToast } from '../../components/ui';
import { formatDate, formatNumber } from '../../utils/format.js';

// Wiersze „Do uzupełnienia”: odsetki, które wpłynęły na konto, i obligacje po terminie.
export default function BondTodos({ interest, matured }) {
  const t = useT();
  const { locale } = useLanguage();
  const { isPrivate } = usePrivacy();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { settleInterest } = useApp();
  const [busy, setBusy] = useState('');
  async function settle(book) {
    setBusy(book ? 'book' : 'skip');
    try { await settleInterest(interest, { book, note: b => t('int_note').replace('{name}', b.name) }); }
    catch (e) { showToast(e.message || t('save_error'), { type: 'error' }); }
    finally { setBusy(''); }
  }
  return (
    <>
      {interest.length > 0 && (
        <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span>
            {t('todo_interest')}{' '}
            <span className={isPrivate ? 'privacy-blur' : undefined}>
              {interest.map(i => `${i.bond.name} ${formatNumber(i.total, 2, locale)} zł`).join(', ')}
            </span>{' '}
            <span className="text-faint">({interest.flatMap(i => i.payments.map(p => formatDate(p.date, locale))).join(', ')})</span>
          </span>
          <Button size="sm" variant="primary" loading={busy === 'book'} disabled={!!busy} onClick={() => settle(true)}>{t('todo_interest_book')}</Button>
          <Button size="sm" variant="ghost" loading={busy === 'skip'} disabled={!!busy} onClick={() => settle(false)}>{t('todo_interest_skip')}</Button>
        </li>
      )}
      {matured.length > 0 && (
        <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span>{t('todo_matured').replace('{list}', matured.map(b => b.name).join(', '))}</span>
          <Button size="sm" onClick={() => navigate('/portfolio')}>{t('todo_matured_btn')}</Button>
        </li>
      )}
    </>
  );
}
