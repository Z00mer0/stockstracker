import { useEffect, useState } from 'react';
import { useLanguage, useT } from '../context/LanguageContext';
import { usePrivacy } from '../context/PrivacyContext';
import { api } from '../hooks/useApi';
import { describeEdit, describeItem } from '../utils/changeLog.js';
import { Badge, Button, Modal, Skeleton } from './ui';

const PAGE = 50;
const TONE = { add: 'up', remove: 'down', edit: 'info' };

// Historia zmian portfela: kto, kiedy i co dodał, poprawił albo usunął.
export default function ChangeLogModal({ portfolio, onClose }) {
  const t = useT();
  const { locale } = useLanguage();
  const { isPrivate } = usePrivacy();
  const [rows, setRows] = useState(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState(false);
  const load = before => api.get(`/api/portfolios/${portfolio.id}/changes${before ? `?before=${before}` : ''}`)
    .then(r => { setRows(prev => [...(before ? prev : []), ...r.data]); setMore(r.data.length === PAGE); })
    .catch(() => setError(true));
  useEffect(() => { load(); }, [portfolio.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Modal size="md" title={`${t('chg_title')}: ${portfolio.name}`} description={t('chg_desc')} onClose={onClose}
      footer={<Button variant="ghost" onClick={onClose}>{t('close_btn')}</Button>}>
      {error && <p role="alert" className="text-small text-down">{t('chg_err')}</p>}
      {!rows && !error && <Skeleton className="h-24" />}
      {rows?.length === 0 && <p className="text-ui text-faint">{t('chg_empty')}</p>}
      <ol className="divide-y divide-line">
        {rows?.map(r => (
          <li key={r.id} className="grid gap-1.5 py-3 first:pt-0">
            <p className="text-small text-dim">
              <span className="font-semibold text-fg">{r.who}</span> · {new Date(r.at).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })}
            </p>
            <ul className={`grid gap-1.5 ${isPrivate ? 'privacy-blur' : ''}`}>
              {r.items.map((it, i) => (
                <li key={i} className="flex items-start gap-2 text-ui text-fg">
                  <Badge tone={TONE[it.op]}>{t(`chg_op_${it.op}`)}</Badge>
                  <span className="min-w-0">
                    {describeItem(it, t, locale)}
                    {it.op === 'edit' && <span className="block text-small text-faint">{describeEdit(it, t, locale)}</span>}
                  </span>
                </li>
              ))}
            </ul>
            {r.more > 0 && <p className="text-small text-faint">{t('chg_more').replace('{n}', r.more)}</p>}
          </li>
        ))}
      </ol>
      {more && <Button className="mt-3" onClick={() => load(rows.at(-1).id)}>{t('chg_older')}</Button>}
    </Modal>
  );
}
