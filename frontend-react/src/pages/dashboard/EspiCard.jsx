import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useLanguage, useT } from '../../context/LanguageContext';
import TickerLogo from '../../components/shared/TickerLogo';
import { Badge, Card } from '../../components/ui';
import { SENTIMENT_TONE, gpwSymbols, loadReports, reportTitle } from '../../services/reportService.js';

const ROWS = 4;
const REFRESH_MS = 5 * 60 * 1000;
const day = d => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' });

// Komunikaty spółek z portfela z dziś i wczoraj. Gdy nic nie ogłoszono, karty nie ma.
export default function EspiCard({ positions }) {
  const t = useT();
  const { locale } = useLanguage();
  const navigate = useNavigate();
  const symbols = gpwSymbols(positions.filter(p => p.qty > 0)).sort().join(',');
  const [data, setData] = useState({ symbols: '', items: [] });

  useEffect(() => {
    if (!symbols) return undefined;
    let live = true;
    const load = () => !document.hidden && loadReports(`?recent=1&symbols=${encodeURIComponent(symbols)}`).then(d => live && setData({ symbols, items: d.items }), () => {});
    load();
    const id = setInterval(load, REFRESH_MS);
    return () => { live = false; clearInterval(id); };
  }, [symbols]);

  const items = data.symbols === symbols ? data.items : [];
  if (!items.length) return null;
  const when = at => {
    const d = new Date(at);
    return `${t(day(d) === day(new Date()) ? 'today' : 'rep_yesterday')} ${d.toLocaleTimeString(locale, { timeZone: 'Europe/Warsaw', hour: '2-digit', minute: '2-digit' })}`;
  };
  return (
    <Card
      className="mb-4"
      title={t('nav_espi')}
      actions={(
        <button type="button" onClick={() => navigate('/espi')} className="-my-2 flex min-h-11 items-center gap-0.5 text-[14px] font-semibold text-accent-text">
          {t('dash_all')} <ChevronRight size={16} aria-hidden />
        </button>
      )}
    >
      <ul className="divide-y divide-line px-4 py-1">
        {items.slice(0, ROWS).map(r => (
          <li key={r.id}>
            <button type="button" onClick={() => navigate('/espi')} className="flex min-h-[60px] w-full items-center gap-3 py-2 text-left">
              <TickerLogo symbol={r.symbol} size={38} />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-[15px] font-semibold leading-snug text-fg">{reportTitle(r, t)}</span>
                <span className="block truncate text-ui text-dim">{r.symbol.replace('.WA', '')} · {when(r.at)}</span>
              </span>
              {r.sentiment && <Badge tone={SENTIMENT_TONE[r.sentiment]}>{t(`sentiment_${r.sentiment}`)}</Badge>}
            </button>
          </li>
        ))}
      </ul>
      {items.length > ROWS && <p className="border-t border-line px-4 py-2.5 text-small text-faint">{t('rep_more').replace('{n}', items.length - ROWS)}</p>}
    </Card>
  );
}
