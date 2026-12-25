import { useState } from 'react';
import { Check, FlaskConical, Minus } from 'lucide-react';
import { api } from '../../hooks/useApi.js';
import { useBilling } from '../../context/BillingContext';
import { useLanguage, useT } from '../../context/LanguageContext';
import { Badge, Button, Callout, Card, SegmentedControl } from '../../components/ui';
import TermsText from '../../components/TermsText.jsx';
import { Row, Note } from './common.jsx';
import WithdrawModal, { Receipt, money } from './WithdrawModal.jsx';

const FREE = ['plan_f_portfolio', 'plan_f_quotes', 'plan_f_history', 'plan_f_dividends', 'plan_f_import'];
const PRO = ['pro_f_pit', 'pro_f_tax', 'pro_f_report', 'pro_f_ai', 'pro_f_espi'];

// Plan i abonament (Stripe, tryb testowy). Zakup i anulowanie odbywają się na stronach Stripe.
export default function PlanSection() {
  const t = useT();
  const { locale } = useLanguage();
  const { plan, source, trialEndsAt, status, interval, periodEnd, cancelAtEnd, hasCustomer, prices, ready, termsVersion, withdrawUntil, withdrawal, refresh, setData } = useBilling();
  const [period, setPeriod] = useState('year');
  const [busy, setBusy] = useState('');
  const [terms, setTerms] = useState(false);
  const [startNow, setStartNow] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [msg, setMsg] = useState(() => (new URLSearchParams(window.location.search).get('billing') === 'cancel' ? { tone: 'info', key: 'plan_cancelled' } : null));

  const zl = grosze => money(grosze, locale);
  const date = iso => new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
  const paid = source === 'paid';
  const saving = Math.round((1 - prices.year / (prices.month * 12)) * 100);
  const price = p => t(p === 'year' ? 'plan_price_year' : 'plan_price_month').replace('{price}', zl(prices[p]));
  const line = paid
    ? t(status === 'past_due' ? 'plan_past_due' : cancelAtEnd ? 'plan_ends' : 'plan_renews').replace('{date}', periodEnd ? date(periodEnd) : '—')
    : source === 'trial' ? t('plan_trial').replace('{date}', date(trialEndsAt)) : t('plan_free_now');

  async function run(name, request) {
    setBusy(name); setMsg(null);
    try { await request(); } catch (e) {
      const code = e.response?.data?.error;
      if (code === 'already_active') refresh(true).catch(() => {});
      setMsg({ tone: 'err', key: code === 'stripe_missing' ? 'plan_err_key' : code === 'already_active' ? 'plan_err_active' : 'plan_err' });
    } finally { setBusy(''); }
  }
  const go = (name, path, body) => run(name, async () => { window.location.assign((await api.post(path, body)).data.url); });
  const trial = restart => run('trial', async () => setData((await api.post('/api/billing/trial', { restart })).data));

  return (
    <div className="space-y-4">
      <Callout tone="warn" icon={FlaskConical} title={t('plan_test_title')}>{t('plan_test_note')}</Callout>

      <Card title={t('plan_yours')} actions={<Badge tone={plan === 'pro' ? 'up' : 'neutral'}>{plan === 'pro' ? 'Pro' : t('plan_free')}</Badge>}>
        <div className="grid gap-3 p-4">
          <p className="text-ui text-dim">{line}</p>
          {paid && interval && <Row label={t('plan_price')} value={price(interval)} />}
          {hasCustomer && (
            <div>
              <Button loading={busy === 'portal'} onClick={() => go('portal', '/api/billing/portal', {})}>{t('plan_manage')}</Button>
              <p className="mt-2 text-small text-faint">{t('plan_manage_hint')}</p>
            </div>
          )}
          {withdrawUntil && (
            <div className="border-t border-line pt-3">
              <Button onClick={() => setWithdrawing(true)}>{t('wd_open')}</Button>
              <p className="mt-2 text-small text-faint">{t('wd_open_hint').replace('{date}', date(withdrawUntil))}</p>
            </div>
          )}
        </div>
      </Card>

      <Card title={t('plan_compare')}>
        <table className="w-full text-ui">
          <thead><tr className="border-b border-line text-small text-dim">
            <th className="px-4 py-2 text-left font-medium">{t('plan_feature')}</th><th className="w-24 py-2 font-medium">{t('plan_free')}</th><th className="w-20 py-2 pr-2 font-medium">Pro</th>
          </tr></thead>
          <tbody>
            {[...FREE, ...PRO].map(f => (
              <tr key={f} className="border-b border-line last:border-b-0">
                <td className="px-4 py-2.5 text-fg">{t(f)}</td>
                <td className="text-center">{FREE.includes(f) ? <Check size={16} className="inline text-up" aria-label={t('plan_included')} /> : <Minus size={16} className="inline text-faint" aria-label={t('plan_not_included')} />}</td>
                <td className="pr-2 text-center"><Check size={16} className="inline text-up" aria-label={t('plan_included')} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {!paid && (
        <Card title={t('plan_buy')}>
          <div className="grid gap-3 p-4">
            <SegmentedControl
              block aria-label={t('plan_period')} value={period} onChange={setPeriod}
              options={[{ value: 'year', label: t('plan_year') }, { value: 'month', label: t('plan_month') }]}
            />
            <p className="text-[24px] font-bold text-fg">{price(period)}</p>
            {period === 'year' && <p className="text-small text-up">{t('plan_saving').replace('{pct}', saving).replace('{price}', zl(prices.year / 12))}</p>}
            <p className="text-small text-dim">{t(period === 'year' ? 'plan_terms_year' : 'plan_terms_month').replace('{price}', zl(prices[period]))}</p>
            {[[terms, setTerms, <TermsText key="t" version={termsVersion} />], [startNow, setStartNow, t('plan_start_now')]].map(([on, set, label], i) => (
              <label key={i} className="flex cursor-pointer items-start gap-3 text-small text-dim">
                <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--accent)]" checked={on} onChange={e => set(e.target.checked)} />
                <span>{label}</span>
              </label>
            ))}
            <Button variant="primary" disabled={!terms || !startNow} loading={busy === 'buy'} onClick={() => go('buy', '/api/billing/checkout', { interval: period, terms, startNow })}>{t('plan_order')}</Button>
            {!ready && <p className="text-small text-warn">{t('plan_err_key')}</p>}
          </div>
        </Card>
      )}
      {msg && <Note tone={msg.tone}>{t(msg.key)}</Note>}
      {withdrawal && !withdrawing && <Card title={t('wd_receipt')}><div className="p-4"><Receipt r={withdrawal} /></div></Card>}
      {withdrawing && <WithdrawModal until={withdrawUntil} onClose={() => { setWithdrawing(false); refresh().catch(() => {}); }} />}

      {!paid && (
        <Card title={t('plan_tester')}>
          <div className="flex flex-wrap gap-2 p-4">
            <Button loading={busy === 'trial'} onClick={() => trial(source !== 'trial')}>{t(source === 'trial' ? 'plan_tester_end' : 'plan_tester_restart')}</Button>
          </div>
        </Card>
      )}
    </div>
  );
}
