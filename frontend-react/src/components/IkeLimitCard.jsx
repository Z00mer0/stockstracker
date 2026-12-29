import { useApp } from '../context/AppContext';
import { useT, useLanguage } from '../context/LanguageContext';
import { CONTRIBUTION_LIMITS } from '../utils/accounts.js';

export default function IkeLimitCard() {
  const { activePortfolio, transactions, fxRates } = useApp();
  const t = useT();
  const { locale } = useLanguage();

  const type = activePortfolio?.accountType;
  if (!CONTRIBUTION_LIMITS[type]) return null;

  const year = new Date().getFullYear();
  const limit = CONTRIBUTION_LIMITS[type]?.[year];
  const selfLimit = type === 'IKZE' ? CONTRIBUTION_LIMITS.IKZE_SELF?.[year] : null;

  const paid = transactions.filter(tx => tx.type === 'CASH' && !tx.kind && (tx.price ?? 0) > 0);
  const none = !paid.length && transactions.some(tx => tx.type === 'BUY');
  const deposits = paid
    .filter(tx => String(tx.date ?? '').startsWith(String(year)))
    .reduce((s, tx) => s + tx.price * (fxRates[tx.currency] ?? 1), 0);

  const fmt = n => n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pct = limit ? Math.min((deposits / limit) * 100, 100) : 0;
  const over = limit != null && deposits > limit;

  return (
    <div className="card" style={{ padding: '16px 20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{
            fontSize: 12, fontWeight: 700, letterSpacing: '0.08em',
            padding: '3px 10px', borderRadius: 6,
            background: 'var(--up-soft)', color: 'var(--up)', border: '1px solid var(--accent)',
          }}>{type}</span>
          <span style={{ fontWeight: 600, fontSize: 13, color: 'var(--text)' }}>
            {t('ike_limit_title')} {year}
          </span>
        </div>
        <span className="mono" style={{ fontSize: 13, color: over ? 'var(--down)' : 'var(--text)' }}>
          <span className="privacy-blur">{fmt(deposits)} zł</span>{limit != null && <span style={{ color: 'var(--text-faint)' }}> / {fmt(limit)} zł</span>}
        </span>
      </div>
      {limit != null && (
        <div style={{ marginTop: 10, height: 8, borderRadius: 99, background: 'var(--panel-2)', overflow: 'hidden' }}>
          <div style={{
            width: `${pct}%`, height: '100%', borderRadius: 99,
            background: over ? 'var(--down)' : 'var(--accent)',
            transition: 'width 0.6s ease',
          }} />
        </div>
      )}
      <p style={{ fontSize: 12, color: over ? 'var(--down)' : 'var(--text-faint)', marginTop: 8, marginBottom: 0 }}>
        {t(over ? 'ike_limit_over' : none ? 'ike_limit_none' : 'ike_limit_note')}
        {selfLimit != null && ` ${t('ikze_self_note')} ${fmt(selfLimit)} zł.`}
      </p>
    </div>
  );
}
