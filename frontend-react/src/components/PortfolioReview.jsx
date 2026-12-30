import { useState } from 'react';
import { Compass, RefreshCw, Sparkles, TriangleAlert } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useBilling } from '../context/BillingContext';
import { useLanguage, useT } from '../context/LanguageContext';
import { valueBond, fetchBondIndexes } from '../services/bondService';
import { AI_REVIEW_KEY, buildReviewContext, contextIn, reviewKey } from '../utils/reviewContext.js';
import { accountTypeOf } from '../utils/accounts.js';
import { rateOfTx } from '../utils/fxHistory.js';
import { useHistoricalFx } from '../hooks/useHistoricalFx.js';
import { useFundInfo } from '../hooks/useFundInfo.js';
import { Button, Callout, Card, Spinner } from './ui';
import AiText from './shared/AiText';
import ConfirmModal from './ConfirmModal';

const consented = () => { try { return localStorage.getItem(AI_REVIEW_KEY) === '1'; } catch { return false; } };

export default function PortfolioReview() {
  const {
    portfolio, bonds, otherAssets, cash, fxRates, transactions,
    activePortfolio, activePortfolioId, portfolios, displayCurrency,
  } = useApp();
  const histFx = useHistoricalFx(transactions);
  useFundInfo(transactions.map(tx => tx.symbol));   // kraj funduszu → stawka podatku od dywidend
  const { isPro, aiDone } = useBilling();
  const t = useT();
  const { locale, language } = useLanguage();

  const [text, setText]         = useState('');
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState('');
  const [meta, setMeta]         = useState(null);
  const [started, setStarted]   = useState(false);
  const [asking, setAsking]     = useState(false);

  function accept() {
    try { localStorage.setItem(AI_REVIEW_KEY, '1'); } catch { /* zapytamy następnym razem */ }
    setAsking(false);
    generate(false);
  }

  async function buildContext() {
    // Obligacje (wycena wg wskaźników; bez nich — nominał)
    let bondItems = [];
    if (bonds.length) {
      try {
        const indexes = await fetchBondIndexes(bonds);
        bondItems = bonds.map(b => { const v = valueBond(b, indexes); return { type: b.type, valuePLN: Math.round(v.totalValue), maturity: v.maturityDate }; }).filter(b => b.valuePLN > 0);
      } catch {
        bondItems = bonds.map(b => ({ type: b.type, valuePLN: (Number(b.count) || 0) * (b.nominal || 100) }));
      }
    }
    const ctx = buildReviewContext({
      portfolio, bonds: bondItems, cash, otherAssets, fxRates, transactions,
      accountType: activePortfolio?.accountType || '',
      typeOf: tx => accountTypeOf(tx, portfolios, activePortfolio),
      rateOf: tx => rateOfTx(tx, histFx, fxRates),
    });
    return ctx && contextIn({ ...ctx, currency: displayCurrency }, fxRates[displayCurrency] ?? 1);
  }

  async function generate(force = false) {
    setLoading(true); setError(''); setText(''); setMeta(null); setStarted(true);
    try {
      const ctx = await buildContext();
      if (!ctx) { setError('err_empty_portfolio'); return; }
      const resp = await fetch('/api/portfolio-review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', },
        body: JSON.stringify({ context: ctx, portfolioKey: reviewKey(activePortfolioId, displayCurrency), force, lang: language }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err.error || 'err_groq_failed');
      }
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const payload = line.slice(6);
          if (payload === '[DONE]') break;
          try {
            const parsed = JSON.parse(payload);
            if (parsed.meta) setMeta(parsed.meta);
            if (parsed.error) { setError(parsed.error); break; }
            if (parsed.text) setText(prev => prev + parsed.text);
          } catch { /* partial line */ }
        }
      }
    } catch (e) {
      setError(e.message || 'err_groq_failed');
    } finally {
      setLoading(false);
      aiDone();
    }
  }

  const errorLabel = {
    err_empty_portfolio: t('review_err_empty'),
    err_rate_limit: t('review_err_rate_limit'),
    err_ai_limit: t('err_ai_limit'),
    err_no_groq_key: t('review_err_no_key'),
  }[error] || (error ? t('review_err_failed') : '');

  return (
    <Card
      title={<span className="inline-flex items-center gap-2"><Compass size={15} aria-hidden className="text-accent-text" />{t('review_title')}</span>}
      actions={started && !loading && text
        ? isPro && <Button size="sm" icon={RefreshCw} onClick={() => generate(true)}>{t('review_regenerate')}</Button>
        : (!started || (!loading && !text)) && <Button size="sm" variant="primary" icon={Sparkles} onClick={() => (consented() ? generate(false) : setAsking(true))}>{t('review_generate')}</Button>}
    >
      <div className="grid gap-3 p-4">
        <p className="max-w-2xl text-small leading-relaxed text-faint">{t('review_intro')}</p>
        <p className="max-w-2xl text-small leading-relaxed text-faint">{t('review_data')}</p>
        {meta?.cached && meta.createdAt && (
          <p className="text-tiny text-faint">
            {t('review_cached_at')} {new Date(meta.createdAt).toLocaleDateString(locale)} · {t('review_cached_hint')}
          </p>
        )}
        {loading && !text && (
          <div className="flex items-center gap-2.5 text-small text-faint"><Spinner size="sm" /> {t('review_generating')}</div>
        )}
        {errorLabel && <Callout tone="down" icon={TriangleAlert}>{errorLabel}</Callout>}
        {text && (
          <div className="border-t border-line pt-1">
            <AiText text={text} />
            {loading && <span className="text-accent-text">▍</span>}
          </div>
        )}
      </div>
      {asking && <ConfirmModal danger={false} message={t('review_ask')} detail={t('review_data')} confirmLabel={t('review_ask_btn')} onConfirm={accept} onCancel={() => setAsking(false)} />}
    </Card>
  );
}
