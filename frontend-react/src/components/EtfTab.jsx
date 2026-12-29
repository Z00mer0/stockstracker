import { useEffect, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useLanguage, useT } from '../context/LanguageContext';
import { loadSeries } from '../services/chartSeries.js';
import { fetchDividendHistory, withholdingRate } from '../services/dividendService.js';
import { countryName, etfPayouts, etfPolicy, etfReturns, etfWarnings } from '../utils/etfCard.js';
import { etfInfo } from '../utils/etf.js';
import { formatDate, formatNumber } from '../utils/format.js';
import { sectorLabel } from '../utils/sectors.js';
import { yahooSymbol } from '../utils/crypto.js';
import { Callout, Spinner } from './ui';

// Wiersz z krótkim wyjaśnieniem pod spodem: dymki nie działają na telefonie.
function Row({ label, value, note }) {
  return (
    <div className="border-b border-line py-2">
      <div className="flex items-baseline justify-between gap-4">
        <dt className="text-small text-dim">{label}</dt>
        <dd className="min-w-0 break-words text-right text-small font-semibold text-fg">{value}</dd>
      </div>
      {note && <dd className="mt-0.5 text-tiny leading-relaxed text-faint">{note}</dd>}
    </div>
  );
}

function Section({ title, children }) {
  return (
    <section className="ks-section mb-5">
      <h3 className="mb-1 text-label font-semibold uppercase text-faint">{title}</h3>
      {children}
    </section>
  );
}

function Bars({ rows, locale }) {
  const max = Math.max(...rows.map(r => r.pct));
  return (
    <ul className="grid gap-2 pt-1">
      {rows.map(r => (
        <li key={r.key} className="text-small">
          <span className="flex justify-between gap-3">
            <span className="min-w-0 truncate text-fg">{r.label}</span>
            <span className="tabular-nums text-dim">{formatNumber(r.pct, 1, locale)}%</span>
          </span>
          <span className="mt-1 block h-1 overflow-hidden rounded-full bg-panel-2">
            <span className="block h-full rounded-full bg-accent" style={{ width: `${(r.pct / max) * 100}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

// Pełna karta ETF-u. info — etf_data.json (może nie być: ETF-y z USA), holdings —
// skład z Yahoo; null, gdy jeszcze się pobiera, undefined, gdy go nie ma.
export default function EtfTab({ item, info, holdings, livePrice, currency, money }) {
  const t = useT();
  const { locale } = useLanguage();
  const [series, setSeries] = useState(null);
  const [payouts, setPayouts] = useState(null);
  const symbol = item.symbol;

  useEffect(() => {
    let cancelled = false;
    setSeries(null); setPayouts(null);
    loadSeries(yahooSymbol(symbol), '10y').catch(() => []).then(d => { if (!cancelled) setSeries(d); });
    fetchDividendHistory(symbol).then(d => { if (!cancelled) setPayouts(d); });
    return () => { cancelled = true; };
  }, [symbol]);

  const pct = (v, d = 2) => `${formatNumber(v, d, locale)}%`;
  const ter = info?.ter ?? holdings?.ter;
  // ETF bez giełdy w symbolu jest notowany w USA i tam ma siedzibę.
  const country = info?.country ?? (!info && !symbol.includes('.') ? 'US' : null);
  const policy = info?.etc ? null : etfPolicy(info, payouts ?? []);
  const paid = etfPayouts(payouts ?? [], livePrice);
  const { periods, drawdown } = etfReturns(series ?? []);
  const warnings = etfWarnings(info, item.name);
  const domestic = symbol.endsWith('.WA');
  const group = etfInfo(symbol, info?.name ?? item.name, 'ETF')?.sector;
  const none = <span className="font-normal text-faint">{t('etf_unknown')}</span>;

  const countryNote = info?.etc || policy?.policy === 'A' || !country ? null
    : domestic ? t('etf_tax_gpw')
      : t('etf_tax_note').replace('{rate}', formatNumber(withholdingRate(symbol, currency) * 100, 1, locale).replace(/[.,]0$/, ''));

  const sectors = Object.entries(holdings?.sectors ?? {}).sort((a, b) => b[1] - a[1]).map(([k, w]) => ({ key: k, label: sectorLabel(k, t), pct: w * 100 }));
  const top = (holdings?.holdings ?? []).map((h, i) => ({ key: `${h.symbol ?? h.name}${i}`, label: h.symbol ? `${h.name} (${h.symbol})` : h.name, pct: h.weight * 100 }));
  const topSum = top.reduce((s, h) => s + h.pct, 0);

  return (
    <div className="grid gap-3">
      {warnings.map(w => <Callout key={w} tone="warn" icon={TriangleAlert}>{t(`etf_warn_${w}`)}</Callout>)}
      <div className="ks-cols">
        <Section title={t('etf_basics')}>
          <dl>
            {!info?.etc && (
              <Row label={t('etf_income')} value={policy ? t(policy.policy === 'A' ? 'etf_acc' : 'etf_dist') : none}
                note={policy && `${t(policy.policy === 'A' ? 'etf_acc_note' : 'etf_dist_note')}${policy.source === 'history' ? ` ${t('etf_from_history')}` : ''}`} />
            )}
            <Row label={t('etf_ter')} value={ter == null ? none : pct(ter)}
              note={ter != null ? (
                <>
                  {item.valuePLN > 0 && <>{t('etf_ter_yours')} <span className="privacy-blur">{money(item.valuePLN * ter / 100)}</span>. </>}
                  {t('etf_ter_note')}
                </>
              ) : t('etf_ter_none')} />
            <Row label={t('etf_country')} value={country ? countryName(country, locale) : none} note={countryNote} />
            {info?.active && <Row label={t('etf_management')} value={t('etf_active')} note={t('etf_active_note')} />}
            {info?.replication && <Row label={t('etf_replication')} value={t(`etf_rep_${info.replication}`)} note={t(`etf_rep_${info.replication}_note`)} />}
          </dl>
        </Section>

        <Section title={t('etf_details')}>
          <dl>
            {group && <Row label={t('etf_group')} value={sectorLabel(group, t)} />}
            {(info?.family || holdings?.family) && <Row label={t('etf_issuer')} value={info?.family ?? holdings.family} />}
            {info?.aum != null && (
              <Row label={t('etf_size')} value={t('etf_size_val').replace('{v}', info.aum.toLocaleString(locale)).replace('{ccy}', info.aumCurrency)} />
            )}
            {info?.isin && <Row label="ISIN" value={info.isin} />}
            {info?.listings?.length > 1 && <Row label={t('etf_listings')} value={info.listings.filter(s => s !== symbol).join(', ')} note={t('etf_listings_note')} />}
          </dl>
        </Section>

        <Section title={t('etf_results')}>
          {series == null ? <Spinner size="sm" label={t('loading')} /> : periods.length ? (
            <dl>
              {periods.map(p => (
                <Row key={p.years} label={t(`etf_ret_${p.years}`)}
                  value={<span className={p.pct >= 0 ? 'text-up' : 'text-down'}>{p.pct >= 0 ? '+' : ''}{pct(p.pct, 1)}</span>} />
              ))}
              <Row label={t('etf_drawdown')} value={pct(drawdown, 1)} note={t('etf_results_note').replace('{ccy}', currency)} />
            </dl>
          ) : <p className="py-2 text-small text-faint">{t('etf_no_results')}</p>}
        </Section>

        {!info?.etc && policy?.policy !== 'A' && (
          <Section title={t('etf_payouts')}>
            {payouts == null ? <Spinner size="sm" label={t('loading')} /> : paid.count ? (
              <dl>
                <Row label={t('etf_yield')} value={paid.yieldPct != null ? pct(paid.yieldPct) : none} note={t('etf_yield_note')} />
                <Row label={t('etf_count')} value={paid.count} />
                <Row label={t('etf_last')} value={`${formatNumber(paid.last.amount, 4, locale)} ${currency} · ${formatDate(paid.last.date, locale)}`} />
              </dl>
            ) : <p className="py-2 text-small text-faint">{t('etf_no_payouts')}</p>}
          </Section>
        )}

        {holdings === null && <Section title={t('etf_top')}><Spinner size="sm" label={t('loading')} /></Section>}
        {top.length > 0 && (
          <Section title={t('etf_top')}>
            <Bars rows={top} locale={locale} />
            <p className="mt-2 text-tiny leading-relaxed text-faint">{t('etf_top_note').replace('{n}', top.length).replace('{pct}', formatNumber(topSum, 0, locale))}</p>
          </Section>
        )}
        {sectors.length > 0 && <Section title={t('etf_sectors')}><Bars rows={sectors} locale={locale} /></Section>}
        {holdings === undefined && !info?.etc && <Section title={t('etf_top')}><p className="py-2 text-small text-faint">{t('etf_no_holdings')}</p></Section>}
      </div>
      <p className="text-tiny leading-relaxed text-faint">
        {info ? t('etf_source').replace('{date}', formatDate(info.asOf, locale)) : t('etf_source_yahoo')}
        {info?.isin && <> <a href={`https://atlasetf.pl/etf-details/${info.isin}`} target="_blank" rel="noopener noreferrer" className="underline">{t('etf_atlas')}</a></>}
      </p>
    </div>
  );
}
