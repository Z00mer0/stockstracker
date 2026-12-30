import { formatNumber } from '../utils/format.js';
import { dcfColor, dcfNoteKey } from './KeyStatsTab';
import { useState, useEffect } from 'react';
import { useBilling } from '../context/BillingContext';
import { useLanguage, useT } from '../context/LanguageContext';
import AiText from './shared/AiText';
import ProfileSource from './shared/ProfileSource';

function fmt(val, decimals = 2, locale = 'pl-PL') {
  if (val == null || !isFinite(val)) return '—';
  return val.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function UpsideCard({ label, value, upside, note, range, color = upside >= 0 ? 'var(--up)' : 'var(--down)' }) {
  const { locale } = useLanguage();
  if (upside == null) return null;
  return (
    <div style={{
      background: 'var(--panel-2)',
      borderRadius: 8,
      padding: '10px 14px',
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 8,
    }}>
      <div>
        <div style={{ fontSize: 12, color: 'var(--text-faint)', marginBottom: 2 }}>{label}</div>
        {note && <div style={{ fontSize: 12, color: 'var(--text-faint)' }}>{note}</div>}
        {range && <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 2 }}>{range}</div>}
      </div>
      <div style={{ textAlign: 'right' }}>
        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', fontFamily: 'var(--font-mono)' }}>
          {fmt(value, 2, locale)}
        </div>
        <div style={{ fontSize: 12, color, fontWeight: 500 }}>
          {upside >= 0 ? '+' : ''}{formatNumber(upside, 1, locale)}% {upside >= 0 ? '▲' : '▼'}
        </div>
      </div>
    </div>
  );
}

export default function SummaryTab({ symbol, livePrice, name }) {
  const { isPro, aiDone } = useBilling();
  const t = useT();
  const { locale, language } = useLanguage();
  const [raw, setRaw] = useState(null);
  const [summary, setSummary] = useState(null);
  const [profile, setProfile] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState(null);

  useEffect(() => {
    if (!symbol) return;
    setRaw(null);
    fetch(`/api/financials/keystats?symbol=${encodeURIComponent(symbol)}`, {
      })
      .then(r => r.json())
      .then(json => setRaw(json.error ? null : json))
      .catch(() => {});
  }, [symbol]);

  // Inna spółka albo język: podsumowanie do pobrania od nowa.
  useEffect(() => { setSummary(null); setSummaryError(null); }, [symbol, language]);

  // force: „Odśwież” — bez niego serwer oddawał zapisane podsumowanie (cache 7 dni).
  // Nazwa i kurs: bez nich AI zgadywało, czym jest spółka, i myliło wycenę z kursem.
  function fetchSummary(force = false) {
    setSummaryLoading(true);
    setSummaryError(null);
    const qs = new URLSearchParams({ symbol, lang: language, ...(name ? { name } : {}), ...(livePrice ? { price: String(livePrice) } : {}), ...(force ? { force: '1' } : {}) });
    fetch(`/api/financials/summary?${qs}`, {
      })
      .then(r => r.json())
      .then(json => {
        if (json.summary) { setSummary(json.summary); setProfile(json.profile); }
        else setSummaryError(json.error === 'err_ai_limit' ? t('err_ai_limit') : json.error || t('fin_summary_missing'));
      })
      .catch(() => setSummaryError(t('connection_error')))
      .finally(() => { setSummaryLoading(false); aiDone(); });
  }

  const dcfUpside = livePrice && raw?.dcfFairValue
    ? ((raw.dcfFairValue - livePrice) / livePrice) * 100 : null;
  const analystUpside = livePrice && raw?.targetMeanPrice
    ? ((raw.targetMeanPrice - livePrice) / livePrice) * 100 : null;

  return (
    <div style={{ padding: '12px 20px 20px' }}>

      {(dcfUpside != null || analystUpside != null || raw?.financial) && (
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-faint)', letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 8 }}>
            {t('ks_valuation')}
          </div>
          <UpsideCard
            label={t('ks_dcf_value')}
            value={raw?.dcfFairValue}
            upside={dcfUpside}
            color={dcfUpside != null ? dcfColor(livePrice, raw) : undefined}
            note={t(dcfNoteKey(raw))}
            range={raw?.dcfLow != null ? `${t('ks_dcf_range')}: ${fmt(raw.dcfLow, 2, locale)} – ${fmt(raw.dcfHigh, 2, locale)}` : null}
          />
          <UpsideCard
            label={t('ks_analyst_target')}
            value={raw?.targetMeanPrice}
            upside={analystUpside}
          />
          {raw?.financial && <p className="mt-2 text-tiny text-faint">{t('ks_dcf_financial')}</p>}
        </div>
      )}

      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-faint)', letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 8 }}>
        {t('sum_title')}
      </div>

      {summary ? (
        <div>
          <AiText text={summary} />
          <ProfileSource profile={profile} />
          {isPro && <span
            style={{ display: 'inline-block', marginLeft: 8, fontSize: 12, color: 'var(--text-faint)', cursor: 'pointer', textDecoration: 'underline' }}
            onClick={() => fetchSummary(true)}
          >
            {t('ai_refresh')}
          </span>}
        </div>
      ) : (
        <div>
          <button
            onClick={() => fetchSummary()}
            disabled={summaryLoading}
            style={{
              fontSize: 12, padding: '6px 14px', borderRadius: 6,
              background: 'var(--accent)', color: '#fff', border: 'none',
              cursor: summaryLoading ? 'default' : 'pointer',
              opacity: summaryLoading ? 0.6 : 1,
            }}
          >
            {summaryLoading ? t('sum_generating') : t('sum_generate')}
          </button>
          {summaryError && (
            <div style={{ fontSize: 12, color: 'var(--down)', marginTop: 6 }}>{summaryError}</div>
          )}
          {!summaryError && (
            <div style={{ fontSize: 12, color: 'var(--text-faint)', marginTop: 6 }}>
              {t('sum_cache')}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
