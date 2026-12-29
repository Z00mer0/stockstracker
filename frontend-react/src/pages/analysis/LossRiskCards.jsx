import { useEffect, useMemo, useState } from 'react';
import { History, SlidersHorizontal } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useLanguage, useT } from '../../context/LanguageContext';
import { usePrivacy } from '../../context/PrivacyContext';
import { Button, Callout, Card, Stat, Table } from '../../components/ui';
import { cx } from '../../components/ui/cx.js';
import { formatDate } from '../../utils/format.js';
import { cryptoQuoteCurrency } from '../../utils/crypto.js';
import { loadMany, loadSeries, loadWig } from '../../services/chartSeries.js';
import { EPISODES, changeBetween, customShock, ratioSeries, riskShares, simulateReturns, stressEpisode, tailRisk } from '../../utils/portfolioRisk.js';

const fxSymbol = ccy => `${ccy}PLN=X`;
// Kurs waluty c do waluty portfela; null — ta sama waluta. Notowania mamy do
// złotego, więc dla innej waluty portfela dzielimy jeden kurs przez drugi.
// Bez notowań waluty też null: pozycja liczy się wtedy bez ruchu kursu.
const relFx = (fx, c, base) => {
  if (c === base) return null;
  const out = ratioSeries(c === 'PLN' ? null : fx[fxSymbol(c)] ?? [], base === 'PLN' ? null : fx[fxSymbol(base)] ?? []);
  return out.length ? out : null;
};
// Waluta notowań: krypto zapisane w złotych i tak ma wykres w dolarach.
const quoteCcy = p => (p.sector === 'Cryptocurrency' ? cryptoQuoteCurrency(p.symbol) ?? 'USD' : p.currency);
const isPl = p => p.symbol.endsWith('.WA');

// Portfel z gotówką: wartości w PLN i waluty, których kursy do złotego są potrzebne.
function useBook(positions) {
  const { cash, fxRates, displayCurrency: base } = useApp();
  return useMemo(() => {
    const cashRows = Object.entries(cash ?? {})
      .map(([ccy, a]) => ({ ccy, value: (a || 0) * (fxRates[ccy] ?? 1) }))
      .filter(c => c.value > 0);
    const total = positions.reduce((s, p) => s + p.valuePLN, 0) + cashRows.reduce((s, c) => s + c.value, 0);
    const currencies = [...new Set([...positions.map(quoteCcy), ...cashRows.map(c => c.ccy), base])].filter(c => c && c !== 'PLN').sort();
    return { cashRows, total, currencies, base };
  }, [positions, cash, fxRates, base]);
}

function useFormat() {
  const { locale } = useLanguage();
  const { isPrivate } = usePrivacy();
  const { displayCurrency, fxRates } = useApp();
  const dispFx = fxRates[displayCurrency] ?? 1;
  return {
    locale,
    blur: isPrivate ? 'privacy-blur' : undefined,
    isPrivate,
    money: v => `${v < 0 ? '−' : ''}${Math.abs(v / dispFx).toLocaleString(locale, { maximumFractionDigits: 0 })} ${displayCurrency === 'PLN' ? 'zł' : displayCurrency}`,
    pct: (v, d = 1) => `${v < 0 ? '−' : ''}${Math.abs(v * 100).toLocaleString(locale, { minimumFractionDigits: d, maximumFractionDigits: d })}%`,
  };
}

// Ile można stracić w zły dzień i miesiąc (VaR metodą historyczną) i które
// pozycje najbardziej do tego dokładają. charts: { SYMBOL: punkty z 5 lat }.
export function LossRiskCard({ positions, charts }) {
  const t = useT();
  const { money, pct, blur, isPrivate, locale } = useFormat();
  const { cashRows, total, currencies, base } = useBook(positions);
  const ccyKey = currencies.join(',');
  const [fx, setFx] = useState(null);
  useEffect(() => {
    let cancelled = false;
    setFx(null);
    loadMany((ccyKey ? ccyKey.split(',') : []).map(fxSymbol), '5y').then(r => { if (!cancelled) setFx(r); });
    return () => { cancelled = true; };
  }, [ccyKey]);

  const sim = useMemo(() => {
    if (!charts || !fx) return null;
    const assets = positions.filter(p => charts[p.symbol]).map(p => ({
      symbol: p.symbol, value: p.valuePLN, points: charts[p.symbol], fx: relFx(fx, quoteCcy(p), base),
    }));
    // Gotówka w obcej walucie zmienia wartość razem z kursem.
    for (const c of cashRows) {
      const points = relFx(fx, c.ccy, base);
      if (points?.length) assets.push({ symbol: `${t('dash_cash')} ${c.ccy}`, value: c.value, points });
    }
    return simulateReturns(assets, total);
  }, [charts, fx, positions, cashRows, total, base, t]);
  const tail = useMemo(() => (sim ? tailRisk(sim.days) : null), [sim]);
  const shares = useMemo(() => (sim ? riskShares(sim).slice(0, 8) : []), [sim]);

  const stat = (label, hint, v) => (
    <Stat blur={isPrivate} label={t(label)} value={v == null ? '—' : money(-v * total)} hint={v == null ? t('risk_need_year') : `${pct(-v)} · ${t(hint)}`} />
  );
  const max = Math.max(...shares.flatMap(s => [s.risk, s.weight]), 0.01);
  return (
    <Card collapsible collapseKey="loss" title={t('loss_title')}>
      <div className="grid gap-4 p-4">
        <p className="text-small text-dim">{t('loss_desc')}</p>
        {!sim ? <p className="text-small text-faint">{t('loading')}</p> : !tail ? <p className="text-small text-faint">{t('loss_no_data')}</p> : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {stat('loss_day', 'loss_day_hint', tail.var95)}
              {stat('loss_rare', 'loss_rare_hint', tail.var99)}
              {stat('loss_tail', 'loss_tail_hint', tail.es95)}
              {stat('loss_month', 'loss_month_hint', tail.month95)}
            </div>
            <p className="text-small text-dim">
              {t('loss_worst').replace('{date}', formatDate(tail.worst.date, locale))}{' '}
              <b className="font-semibold text-down">{pct(-tail.worst.loss)}</b>
              <span className={cx('text-faint', blur)}> ({money(-tail.worst.loss * total)})</span>
            </p>
            {shares.length > 1 && (
              <div>
                <h4 className="text-body font-semibold text-fg">{t('risk_src_title')}</h4>
                <p className="mb-3 mt-0.5 text-small text-dim">{t('risk_src_desc')}</p>
                <ul className="grid gap-2.5">
                  {shares.map(s => (
                    <li key={s.symbol} className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-3 text-small">
                      <span className="truncate font-semibold text-fg">{s.symbol.replace('.WA', '')}</span>
                      <span className="grid gap-1" aria-hidden>
                        <span className={cx('h-2 rounded-full', s.risk > s.weight * 1.25 ? 'bg-warn' : 'bg-accent')} style={{ width: `${Math.max(1, Math.max(0, s.risk) / max * 100)}%` }} />
                        <span className="h-1 rounded-full bg-line-strong" style={{ width: `${s.weight / max * 100}%` }} />
                      </span>
                      <span className="text-right tabular-nums text-dim"><b className="font-semibold text-fg">{pct(s.risk, 0)}</b> / {pct(s.weight, 0)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-tiny leading-relaxed text-faint">
              {t('loss_note').replace('{n}', tail.n).replace('{from}', formatDate(tail.from, locale)).replace('{cov}', pct(sim.covered / total, 0))}
            </p>
          </>
        )}
      </div>
    </Card>
  );
}

const CLAMP = { min: -60, max: 40 };

// Dawne kryzysy na dzisiejszym składzie i własny scenariusz.
export function StressCard({ positions }) {
  const t = useT();
  const { money, pct, blur } = useFormat();
  const { cashRows, total, currencies, base } = useBook(positions);
  const [state, setState] = useState(null);     // null | 'loading' | 'error' | wyniki
  const [shock, setShock] = useState({ dPl: -20, dForeign: -20, dFx: 0 });
  // Inny skład — wyniki trzeba policzyć ponownie.
  const key = positions.map(p => `${p.symbol}:${Math.round(p.valuePLN)}`).join('|');
  useEffect(() => { setState(null); }, [key]);

  async function run() {
    setState('loading');
    const [own, fx, spx, wig] = await Promise.all([
      loadMany(positions.map(p => p.symbol), 'max', '1wk'),
      loadMany(currencies.map(fxSymbol), 'max', '1wk'),
      loadSeries('^GSPC', 'max', '1wk').catch(() => []),
      loadWig().catch(() => []),
    ]);
    const assets = positions.map(p => ({
      symbol: p.symbol, value: p.valuePLN, points: own[p.symbol] ?? [], proxy: isPl(p) ? wig : spx,
      fx: relFx(fx, quoteCcy(p), base),
    }));
    for (const c of cashRows) if (c.ccy !== base) assets.push({ symbol: c.ccy, value: c.value, points: relFx(fx, c.ccy, base), proxy: null });
    const rows = EPISODES.flatMap(ep => {
      // gotówka bez kursu z tamtych lat — bez zmian, nie psuje wyniku
      const usable = assets.filter(a => a.proxy !== null || changeBetween(a.points, ep.from, ep.to) != null);
      const r = stressEpisode(usable, ep);
      return r ? [{ ...ep, ...r, share: r.pln / total, spx: changeBetween(spx, ep.from, ep.to), wig: changeBetween(wig, ep.from, ep.to) }] : [];
    });
    setState(rows.length ? rows : 'error');
  }

  const foreignCash = cashRows.filter(c => c.ccy !== base).reduce((s, c) => s + c.value, 0);
  const pl = positions.filter(isPl).reduce((s, p) => s + p.valuePLN, 0);
  const foreign = positions.filter(p => !isPl(p)).reduce((s, p) => s + p.valuePLN, 0);
  const inFx = p => quoteCcy(p) !== base;
  const fxValue = positions.filter(inFx).reduce((s, p) => s + p.valuePLN, 0) + foreignCash;
  const own = customShock(positions.map(p => ({ value: p.valuePLN, pl: isPl(p), fx: inFx(p) })), foreignCash, { dPl: shock.dPl / 100, dForeign: shock.dForeign / 100, dFx: shock.dFx / 100 });
  const tone = v => (v >= 0 ? 'text-up' : 'text-down');
  const signedPct = v => (v == null ? '—' : `${v > 0 ? '+' : ''}${pct(v)}`);

  return (
    <Card collapsible collapseKey="stress" title={t('stress_title')}>
      <div className="grid gap-4 p-4">
        <p className="text-small text-dim">{t('stress_desc')}</p>
        {!Array.isArray(state) && (
          <div>
            <Button icon={History} variant="primary" loading={state === 'loading'} onClick={run}>{t('stress_run')}</Button>
            {state === 'error' && <Callout tone="warn" className="mt-3">{t('stress_error')}</Callout>}
          </div>
        )}
      </div>
      {Array.isArray(state) && (
        <>
          <Table
            columns={[
              { key: 'name', header: t('stress_col_event'), mobile: 'title', render: r => (
                <span>
                  <span className="block font-semibold text-fg">{t(`stress_${r.id}`)}</span>
                  <span className="block text-small font-normal text-faint">{t(`stress_${r.id}_when`)}</span>
                </span>
              ) },
              { key: 'share', header: t('stress_col_you'), align: 'right', mobile: 'aside', render: r => (
                <span className={tone(r.pln)}>
                  <span className="block font-semibold">{signedPct(r.share)}</span>
                  <span className={cx('block text-small font-normal', blur)}>{money(r.pln)}</span>
                </span>
              ) },
              { key: 'spx', header: 'S&P 500', align: 'right', render: r => signedPct(r.spx) },
              { key: 'wig', header: 'WIG', align: 'right', render: r => signedPct(r.wig) },
              { key: 'worst', header: t('stress_col_worst'), align: 'right', render: r => (r.parts[0] ? `${r.parts[0].symbol.replace('.WA', '')} ${signedPct(r.parts[0].change)}` : '—') },
              { key: 'proxy', header: t('stress_col_proxy'), align: 'right', render: r => (r.proxiedShare > 0 ? pct(r.proxiedShare, 0) : '—') },
            ]}
            rows={state}
            rowKey={r => r.id}
            mobileRow={r => (
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-semibold text-fg">{t(`stress_${r.id}`)}</div>
                  <div className="text-small text-faint">{t(`stress_${r.id}_when`)}</div>
                  <div className="mt-1 text-small text-dim">S&P 500 {signedPct(r.spx)} · WIG {signedPct(r.wig)}</div>
                  {r.parts[0] && <div className="text-small text-dim">{t('stress_col_worst')}: {r.parts[0].symbol.replace('.WA', '')} {signedPct(r.parts[0].change)}</div>}
                  {r.proxiedShare > 0 && <div className="text-small text-faint">{t('stress_col_proxy')}: {pct(r.proxiedShare, 0)}</div>}
                </div>
                <div className={cx('shrink-0 text-right tabular-nums', tone(r.pln))}>
                  <div className="text-[17px] font-semibold">{signedPct(r.share)}</div>
                  <div className={cx('text-small', blur)}>{money(r.pln)}</div>
                </div>
              </div>
            )}
          />
          <p className="px-4 pb-4 pt-2 text-tiny leading-relaxed text-faint">{t('stress_note')}</p>
        </>
      )}
      <div className="grid gap-4 border-t border-line p-4">
        <h4 className="flex items-center gap-2 text-body font-semibold text-fg"><SlidersHorizontal size={16} aria-hidden className="text-dim" />{t('shock_title')}</h4>
        <div className="grid gap-4 sm:grid-cols-3">
          {[['dPl', 'shock_pl', pl], ['dForeign', 'shock_foreign', foreign], ['dFx', 'shock_fx', fxValue]].map(([k, label, value]) => (
            <label key={k} className={cx('grid gap-1.5', !(value > 0) && 'opacity-50')}>
              <span className="flex justify-between gap-2 text-small text-dim">{t(label).replace('{cur}', base)}<b className="tabular-nums text-fg">{shock[k] > 0 ? '+' : ''}{shock[k]}%</b></span>
              <input type="range" min={CLAMP.min} max={CLAMP.max} step="5" disabled={!(value > 0)} value={shock[k]} className="w-full accent-[var(--accent)]"
                onChange={e => setShock(s => ({ ...s, [k]: Number(e.target.value) }))} />
            </label>
          ))}
        </div>
        <p className="text-body text-dim" data-testid="shock-result">
          {t('shock_result')} <b className={cx('text-[20px] tabular-nums', tone(own))}>{signedPct(total > 0 ? own / total : 0)}</b>{' '}
          <span className={cx('tabular-nums', tone(own), blur)}>({money(own)})</span>
        </p>
      </div>
    </Card>
  );
}
