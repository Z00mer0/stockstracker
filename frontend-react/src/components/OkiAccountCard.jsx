import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { useLanguage, useT } from '../context/LanguageContext';
import { usePrivacy } from '../context/PrivacyContext';
import { Card, Stat } from './ui';
import { okiAssetTax, qualifiedShare, yearAverage } from '../utils/okiAccount.js';
import { OKI_LIMIT } from '../utils/okiCalc.js';
import { localDate } from '../utils/localDate.js';

// Konto OKI: szacowany podatek od wartości aktywów za bieżący rok.
// positions: pozycje z wyceną (valuePLN).
export default function OkiAccountCard({ positions }) {
  const { activePortfolio, snapshots, cash, fxRates } = useApp();
  const t = useT();
  const { locale } = useLanguage();
  const { isPrivate } = usePrivacy();
  const today = localDate();
  const year = Number(today.slice(0, 4));
  const share = useMemo(() => qualifiedShare(positions, cash, fxRates), [positions, cash, fxRates]);
  const avg = useMemo(() => yearAverage(snapshots, year, today), [snapshots, year, today]);
  if (activePortfolio?.accountType !== 'OKI') return null;

  const zl = v => `${v.toLocaleString(locale, { maximumFractionDigits: 0 })} zł`;
  const pct = v => `${(v * 100).toLocaleString(locale, { maximumFractionDigits: 0 })}%`;
  return (
    <Card title={t('oki_acc_title').replace('{year}', year)}>
      <div className="grid gap-3 p-4">
        {year < 2027 ? (
          <p className="text-small text-dim">{t('oki_acc_soon')}</p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat blur={isPrivate} label={t('oki_acc_avg')} value={avg ? zl(avg.mean) : '—'} hint={avg ? t('oki_acc_days').replace('{n}', avg.days) : undefined} />
            <Stat label={t('oki_acc_share')} value={share == null ? '—' : pct(share)} hint={t('oki_acc_share_hint')} />
            <Stat className="col-span-2 sm:col-span-1" blur={isPrivate} label={t('oki_acc_tax')} tone={avg && share != null && okiAssetTax(avg.mean, share) > 0.5 ? 'warn' : undefined}
              value={avg && share != null ? `≈ ${zl(okiAssetTax(avg.mean, share))}` : '—'} hint={t('oki_acc_tax_hint')} />
          </div>
        )}
        <p className="text-tiny leading-relaxed text-faint">
          {t('oki_acc_note').replace('{limit}', zl(OKI_LIMIT))}{' '}
          <Link to="/oki" className="font-semibold text-accent-text hover:underline">{t('oki_acc_calc')}</Link>
        </p>
      </div>
    </Card>
  );
}
