import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Info, TriangleAlert } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useLanguage, useT } from '../context/LanguageContext';
import { Callout, Card, Field, Input, SegmentedControl } from '../components/ui';
import { cx } from '../components/ui/cx.js';
import { qualifiedShare } from '../utils/okiAccount.js';
import { compareAccounts, IKE_AGE, IKZE_AGE } from '../utils/accountCompare.js';

// Te same wpłaty na zwykłym koncie, IKE, IKZE i OKI: ile zostaje na rękę i jaki jest haczyk.
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, parseFloat(String(v).replace(',', '.')) || 0));

export default function AccountCompare() {
  const t = useT();
  const { locale } = useLanguage();
  const { portfolio, fxRates } = useApp();
  const [age, setAge] = useState('35');
  const [payoutAge, setPayoutAge] = useState('65');
  const [monthly, setMonthly] = useState('500');
  const [returnPct, setReturnPct] = useState('7');
  const [pit, setPit] = useState('0.12');
  const [where, setWhere] = useState(null);
  // Domyślnie tak, jak w obecnym portfelu.
  const own = qualifiedShare(portfolio.map(p => ({ symbol: p.symbol, currency: p.currency, valuePLN: p.qty * p.avgPrice * (fxRates[p.currency] ?? 1) })));
  const place = where ?? (own == null || own > 0.75 ? '1' : own < 0.25 ? '0' : '0.5');

  const now = clamp(age, 16, 90);
  const { years, paid, accounts } = useMemo(() => compareAccounts({
    age: now, payoutAge: clamp(payoutAge, now + 1, 100), monthly: clamp(monthly, 0, 1e6), returnPct: clamp(returnPct, -20, 30),
    pit: Number(pit), qualified: Number(place), year: Math.max(2027, new Date().getFullYear()),
  }), [now, payoutAge, monthly, returnPct, pit, place]);

  const zl = v => `${Math.round(v).toLocaleString(locale)} zł`;
  const best = accounts[0];
  const plural = { one: 'cmp_year_one', few: 'cmp_year_few' }[new Intl.PluralRules(locale).select(years)] ?? 'cmp_year_many';
  const fill = (key, values) => Object.entries(values).reduce((s, [k, v]) => s.replace(`{${k}}`, v), t(key));

  // Najważniejsza zasada każdego konta przy podanych liczbach.
  const facts = a => ({
    regular: [t('cmp_regular_tax'), t('cmp_regular_free')],
    ike: [a.free ? t('cmp_ike_ok') : fill('cmp_ike_early', { age: IKE_AGE }), fill('cmp_limit', { limit: zl(a.limit) })],
    ikze: [
      a.refund > 0 ? fill('cmp_ikze_refund', { refund: zl(a.refund) }) : t('cmp_ikze_no_refund'),
      a.free ? t('cmp_ikze_ok') : fill('cmp_ikze_early', { age: IKZE_AGE }),
      fill('cmp_limit', { limit: zl(a.limit) }),
    ],
    oki: [a.tax >= 1 ? fill('cmp_oki_tax', { tax: zl(a.tax) }) : t('cmp_oki_no_tax'), t(place === '1' ? 'cmp_oki_pl' : 'cmp_oki_foreign'), t('cmp_oki_free')],
  }[a.key]);

  return (
    <div className="grid max-w-4xl gap-4">
      <Card title={t('cmp_inputs')}>
        <div className="grid gap-4 p-4">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Field label={t('cmp_monthly')}><Input inputMode="decimal" suffix="zł" value={monthly} onChange={e => setMonthly(e.target.value)} /></Field>
            <Field label={t('cmp_return')}><Input inputMode="decimal" suffix="%" value={returnPct} onChange={e => setReturnPct(e.target.value)} /></Field>
            <Field label={t('cmp_age')}><Input inputMode="numeric" suffix={t('oki_years')} value={age} onChange={e => setAge(e.target.value)} /></Field>
            <Field label={t('cmp_payout_age')}><Input inputMode="numeric" suffix={t('oki_years')} value={payoutAge} onChange={e => setPayoutAge(e.target.value)} /></Field>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="grid content-start gap-1.5">
              <span className="text-label font-semibold uppercase text-dim">{t('cmp_pit')}</span>
              <SegmentedControl block aria-label={t('cmp_pit')} value={pit} onChange={setPit}
                options={[{ value: '0.12', label: '12%' }, { value: '0.32', label: '32%' }, { value: '0.19', label: t('cmp_pit_flat') }, { value: '0', label: t('cmp_pit_none') }]} />
              <span className="text-small text-faint">{t('cmp_pit_hint')}</span>
            </div>
            <div className="grid content-start gap-1.5">
              <span className="text-label font-semibold uppercase text-dim">{t('cmp_where')}</span>
              <SegmentedControl block aria-label={t('cmp_where')} value={place} onChange={setWhere}
                options={[{ value: '1', label: t('cmp_where_pl') }, { value: '0.5', label: t('cmp_where_half') }, { value: '0', label: t('cmp_where_foreign') }]} />
              <span className="text-small text-faint">{t('cmp_where_hint')}</span>
            </div>
          </div>
        </div>
      </Card>

      <Card title={t('cmp_result')}>
        <div className="grid gap-4 p-4">
          <p className="text-ui text-dim">
            {fill('cmp_headline', { years: `${years} ${t(plural)}`, paid: zl(paid) })}{' '}
            <b className="text-fg">{fill('cmp_best', { account: t(`cmp_name_${best.key}`), net: zl(best.net) })}</b>
            {best.gain >= 1 && ` ${fill('cmp_best_gain', { gain: zl(best.gain) })}`}
          </p>
          <ul className="grid gap-3 md:grid-cols-2">
            {accounts.map((a, i) => (
              <li key={a.key} data-account={a.key} className={cx('grid content-start gap-2 rounded-card-sm border p-4', i === 0 && best.gain >= 1 ? 'border-accent bg-panel-2' : 'border-line')}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-bold text-fg">{t(`cmp_name_${a.key}`)}</span>
                  <span className="text-lg font-bold tabular-nums text-fg">{zl(a.net)}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-line" aria-hidden>
                  <div className={cx('h-full rounded-full', i === 0 ? 'bg-accent' : 'bg-faint')} style={{ width: `${best.net > 0 ? Math.max(0, a.net / best.net * 100) : 0}%` }} />
                </div>
                {a.key !== 'regular' && Math.abs(a.gain) >= 1 && (
                  <p className={cx('text-small font-semibold', a.gain > 0 ? 'text-up' : 'text-down')}>
                    {fill(a.gain > 0 ? 'cmp_more' : 'cmp_less', { gain: zl(Math.abs(a.gain)) })}
                  </p>
                )}
                <ul className="grid gap-1 text-small text-dim">
                  {!a.free && <li className="flex gap-2 font-semibold text-warn"><TriangleAlert size={14} aria-hidden className="mt-0.5 shrink-0" />{t('cmp_early')}</li>}
                  {facts(a).map(f => <li key={f} className="flex gap-2"><Check size={14} aria-hidden className="mt-0.5 shrink-0 text-faint" />{f}</li>)}
                  {a.over >= 1 && <li className="flex gap-2"><Info size={14} aria-hidden className="mt-0.5 shrink-0 text-faint" />{fill('cmp_over', { over: zl(a.over) })}</li>}
                </ul>
              </li>
            ))}
          </ul>
          <Callout icon={Info} title={t('cmp_all_title')}>{t('cmp_all')}</Callout>
          <p className="text-small leading-relaxed text-faint">
            {t('cmp_note')}{' '}<Link to="/oki" className="font-semibold text-accent-text hover:underline">{t('cmp_oki_link')}</Link>
          </p>
        </div>
      </Card>
    </div>
  );
}
