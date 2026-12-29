import { useEffect, useState } from 'react';
import { useT, useLanguage } from '../context/LanguageContext';
import { authHeader } from '../utils/auth.js';
import { etfInfo } from '../utils/etf.js';
import { fundInfo, loadFundInfo } from '../services/fundInfo.js';
import { lacksHoldings, countryName, factsOf, fromCard, fromHoldings, loadEtfFacts } from '../utils/etfFacts.js';
import { formatDate, formatLarge, formatNumber } from '../utils/format.js';
import { currencyLabel } from '../utils/portfolioView.js';
import { sectorLabel } from '../utils/sectors.js';
import { EmptyState, Spinner, Stat } from './ui';
import { PieChart } from 'lucide-react';

const ASSET_COLOR = { stock: '#4f8cff', bond: '#9ca3af', commodity: '#eab308', crypto: '#f97316', cash: '#34d399', other: '#a1a1aa' };

function Section({ title, children }) {
  return (
    <section>
      <h3 className="mb-2 text-label font-semibold uppercase text-faint">{title}</h3>
      {children}
    </section>
  );
}

function Bars({ rows, pct }) {
  const max = Math.max(...rows.map(r => r.w));
  return (
    <ul className="grid gap-1.5">
      {rows.map(r => (
        <li key={r.key} className="grid grid-cols-[minmax(0,1fr)_72px_50px] items-center gap-2 text-small">
          <span className="truncate text-dim">{r.label}</span>
          <span className="h-1.5 overflow-hidden rounded-full bg-panel-2"><span className="block h-full rounded-full bg-info" style={{ width: `${(r.w / max) * 100}%` }} /></span>
          <span className="text-right font-semibold tabular-nums text-fg">{pct(r.w)}</span>
        </li>
      ))}
    </ul>
  );
}

// Karta funduszu: ile kosztuje i w co inwestuje. Zastępuje przy ETF-ach zakładki spółki
// (wskaźniki, finanse, AI), które dla funduszu nie mają sensu.
export default function EtfTab({ symbol, name, type, valueDisp = null, currency }) {
  const t = useT();
  const { locale } = useLanguage();
  const [facts, setFacts] = useState(undefined);      // undefined — wczytuje się, null — brak danych

  useEffect(() => {
    let cancelled = false;
    setFacts(undefined);
    (async () => {
      const [all] = await Promise.all([loadEtfFacts().catch(() => null), loadFundInfo([symbol]).catch(() => {})]);
      const own = factsOf(all, symbol), listed = fromCard(fundInfo(symbol));
      const card = own ? { country: listed?.country, ...own } : listed;
      if (own ? !lacksHoldings(own) : card?.top || card?.sectors || card?.maturity) return card;
      // Skład z Yahoo potrafi iść długo albo wcale — rejestr pokazujemy od razu.
      if (card && !cancelled) setFacts({ ...card, more: true });
      const yahoo = await fetch(`/api/etf-holdings?symbols=${encodeURIComponent(symbol)}`, { headers: authHeader(), signal: AbortSignal.timeout(25000) })
        .then(r => (r.ok ? r.json() : {})).then(d => fromHoldings(d?.[symbol])).catch(() => null);
      return card ? { ...yahoo, ...card, more: true, src: yahoo ? `${card.src}, ${yahoo.src}` : card.src } : yahoo;
    })().then(f => { if (!cancelled) setFacts(f ?? null); });
    return () => { cancelled = true; };
  }, [symbol]);

  if (facts === undefined) return <div className="grid place-items-center py-16"><Spinner size="sm" label={t('loading')} /></div>;
  const group = etfInfo(symbol, name, type)?.sector;
  if (!facts) return <EmptyState icon={PieChart} title={t('etf_no_data')} description={`${group ? `${t('etf_group')}: ${sectorLabel(group, t)}. ` : ''}${t('etf_no_data_hint')}`} />;

  const pct = (v, d = 1) => `${formatNumber(v, d, locale)}%`;
  const ter = facts.ter != null ? pct(facts.ter, Math.abs(facts.ter - Math.round(facts.ter * 100) / 100) > 1e-6 ? 4 : 2) : '—';
  const yearly = facts.ter > 0 && valueDisp > 0 ? valueDisp * facts.ter / 100 : null;
  const bars = (o, label) => Object.entries(o).map(([key, w]) => ({ key, w, label: key === 'Other' ? t('etf_rest') : label(key) }));
  const years = k => k.replace(/ Years$/, '').replace(/^(\d+)\+$/, `${t('etf_over')} $1`).replace(' - ', '–');
  const details = [
    facts.idx && [t('etf_index'), facts.idx],
    group && [t('etf_group'), sectorLabel(group, t)],
    facts.rep && [t('etf_replication'), t(`etf_rep_${facts.rep}`)],
    facts.lev && [t('etf_leverage'), facts.lev < 0 ? t('etf_inverse') : `${facts.lev}×`],
    facts.count && [t('etf_count'), facts.count.toLocaleString(locale)],
    facts.aum && [t('etf_aum'), `${formatLarge(facts.aum[0], 1, locale)} ${currencyLabel(facts.aum[1])}`],
    facts.start && [t('etf_start'), formatDate(facts.start, locale)],
    facts.country && [t('etf_country'), countryName(facts.country, locale)],
    facts.isin && ['ISIN', facts.isin],
  ].filter(Boolean);
  const assets = Object.entries(facts.assets ?? {});
  const topList = facts.top && <Section title={t('etf_top')}><Bars rows={facts.top.map((h, i) => ({ key: i, w: h.w, label: h.n }))} pct={v => pct(v, 2)} /></Section>;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <div className="grid grid-cols-2 gap-3">
        <Stat label={t('etf_ter')} value={ter} hint={yearly != null ? <span className="privacy-blur">{t('etf_ter_yearly').replace('{v}', `${formatNumber(yearly, yearly < 100 ? 2 : 0, locale)} ${currencyLabel(currency)}`)}</span> : t('etf_ter_hint')} />
        <Stat label={t('etf_dividends')} value={facts.acc == null ? '—' : t(facts.acc ? 'etf_acc' : 'etf_dist')} hint={facts.acc == null ? undefined : t(facts.acc ? 'etf_acc_hint' : 'etf_dist_hint')} />
      </div>

      {assets.length > 0 && (
        <Section title={t('etf_assets')}>
          <div className="flex h-2.5 overflow-hidden rounded-full bg-panel-2">
            {assets.map(([k, w]) => <span key={k} style={{ width: `${w}%`, background: ASSET_COLOR[k] }} />)}
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-small text-dim">
            {assets.map(([k, w]) => (
              <li key={k} className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-[2px]" style={{ background: ASSET_COLOR[k] }} aria-hidden />{t(`etf_asset_${k}`)} <b className="tabular-nums text-fg">{pct(w)}</b>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {(facts.sectors || facts.countries || facts.maturity || facts.top) && (
        <div className="grid items-start gap-5 md:grid-cols-2 md:gap-x-7">
          <div className="grid gap-5">
            {facts.sectors && <Section title={t('etf_sectors')}><Bars rows={bars(facts.sectors, k => sectorLabel(k, t))} pct={pct} /></Section>}
            {facts.maturity && <Section title={t('etf_maturity')}><Bars rows={bars(facts.maturity, years)} pct={pct} /></Section>}
            {facts.countries && topList && <Section title={t('etf_countries')}><Bars rows={bars(facts.countries, k => countryName(k, locale))} pct={pct} /></Section>}
          </div>
          {topList ?? (facts.countries && <Section title={t('etf_countries')}><Bars rows={bars(facts.countries, k => countryName(k, locale))} pct={pct} /></Section>)}
        </div>
      )}

      {details.length > 0 && (
        <Section title={t('etf_about')}>
          <dl className="grid gap-x-6 sm:grid-cols-2">
            {details.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 border-b border-line py-1.5 text-small">
                <dt className="shrink-0 text-faint">{k}</dt><dd className="text-right font-medium text-fg">{v}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}
      <p className="text-tiny leading-relaxed text-faint">{t('etf_source').replace('{src}', facts.src)}{facts.asOf ? ` ${t('etf_as_of').replace('{date}', formatDate(facts.asOf, locale))}` : ''}
        {facts.of && <> {t('etf_same_index').replace('{f}', facts.of)}</>}
        {facts.more && <> {t('etf_partial')} <a href={`https://atlasetf.pl/etf-details/${facts.isin}`} target="_blank" rel="noopener noreferrer" className="underline">{t('etf_atlas')}</a></>}
      </p>
    </div>
  );
}
