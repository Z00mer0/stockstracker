import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { History, LogOut, UsersRound } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { usePrivacy } from '../context/PrivacyContext';
import { useLanguage, useT } from '../context/LanguageContext';
import { Badge, Card, EmptyState, IconButton, Stat, Table, useToast } from '../components/ui';
import ConfirmModal from '../components/ConfirmModal';
import ChangeLogModal from '../components/ChangeLogModal';
import { formatDate, formatNumber, formatPercent } from '../utils/format.js';

// Portfele, do których ktoś dał mi dostęp — dla doradcy lista klientów.
export default function Clients() {
  const t = useT();
  const { locale } = useLanguage();
  const { isPrivate } = usePrivacy();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { sharedPortfolios: rows, refreshShared, switchPortfolio, leavePortfolio, fxRates } = useApp();
  const [log, setLog] = useState(null);
  const [leaving, setLeaving] = useState(null);
  useEffect(() => { refreshShared(); }, [refreshShared]);

  if (!rows.length) return <Card><EmptyState icon={UsersRound} title={t('cli_empty')} description={t('cli_empty_hint')} className="py-16" /></Card>;

  const blur = isPrivate ? 'privacy-blur' : undefined;
  const money = (v, cur) => (v == null ? '—' : `${formatNumber(v / (fxRates[cur] ?? 1), 0, locale)} ${cur === 'PLN' ? 'zł' : cur}`);
  const pct = v => (v == null ? '—' : formatPercent(v, { locale, decimals: 1 }));
  const tone = v => (v == null ? 'text-faint' : v >= 0 ? 'text-up' : 'text-down');
  const open = p => { switchPortfolio(p.id); navigate('/'); };
  const total = rows.reduce((s, r) => s + (r.value ?? 0), 0);
  const role = r => <Badge tone={r.role === 'editor' ? 'info' : 'neutral'}>{t(`acc_role_${r.role}`)}</Badge>;
  const actions = r => (
    <span className="inline-flex gap-1" onClick={e => e.stopPropagation()}>
      <IconButton icon={History} size="sm" label={`${t('chg_title')}: ${r.name}`} onClick={() => setLog(r)} />
      <IconButton icon={LogOut} size="sm" label={`${t('cli_leave')}: ${r.name}`} onClick={() => setLeaving(r)} />
    </span>
  );
  const name = r => (
    <span className="block min-w-0">
      <span className="block truncate font-semibold text-fg">{r.owner}</span>
      <span className="block truncate text-small font-normal text-dim">{[r.name, r.accountType].filter(Boolean).join(' · ')}</span>
    </span>
  );

  const columns = [
    { key: 'owner', header: t('cli_owner'), mobile: 'title', render: name },
    { key: 'role', header: t('cli_role'), render: role },
    { key: 'value', header: t('col_value'), align: 'right', mobile: 'aside', render: r => <span className={blur}>{money(r.value, r.currency)}</span> },
    { key: 'pct30', header: t('cli_30d'), align: 'right', render: r => <span className={`tabular-nums ${tone(r.pct30)}`}>{pct(r.pct30)}</span> },
    { key: 'lastChange', header: t('cli_last_change'), render: r => <span className="text-small text-dim">{formatDate(r.lastChange, locale)}</span> },
    { key: 'actions', header: '', align: 'right', render: actions },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Stat label={t('cli_count')} value={rows.length} />
        <Stat blur={isPrivate} label={t('cli_total')} value={money(total, 'PLN')} />
      </div>
      <Card title={t('nav_clients')}>
        <Table
          columns={columns} rows={rows} rowKey={r => r.id} onRowClick={open}
          mobileRow={r => (
            <div className="grid gap-1.5">
              <div className="flex items-start justify-between gap-3">
                {name(r)}
                <span className="shrink-0 text-right">
                  <span className={`block font-semibold tabular-nums text-fg ${blur ?? ''}`}>{money(r.value, r.currency)}</span>
                  <span className={`block text-small tabular-nums ${tone(r.pct30)}`}>{pct(r.pct30)} · {t('cli_30d')}</span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">{role(r)}{actions(r)}</div>
            </div>
          )}
        />
        <p className="px-4 pb-4 pt-2 text-small text-faint">{t('cli_footnote')}</p>
      </Card>
      {log && <ChangeLogModal portfolio={log} onClose={() => setLog(null)} />}
      {leaving && (
        <ConfirmModal
          message={t('cli_leave_confirm').replace('{name}', leaving.name)}
          detail={t('cli_leave_detail')}
          confirmLabel={t('cli_leave')}
          onConfirm={() => { const p = leaving; setLeaving(null); leavePortfolio(p.id).catch(() => showToast(t('save_error'), { type: 'error' })); }}
          onCancel={() => setLeaving(null)}
        />
      )}
    </div>
  );
}
