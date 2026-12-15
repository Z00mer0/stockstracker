import { Link } from 'react-router-dom';
import { CalendarClock } from 'lucide-react';
import { useLanguage, useT } from '../context/LanguageContext';
import { Callout } from './ui';
import { localDate } from '../utils/localDate.js';
import { yearEnd } from '../utils/taxOptimizer.js';
import { lastSellDate } from '../utils/taxHarvest.js';

// Od listopada: ile dni do końca roku podatkowego i do kiedy sprzedać, żeby
// sprzedaż rozliczyła się w tym roku (GPW T+2, USA T+1). link — do optymalizatora.
export default function YearEndBanner({ link = false }) {
  const t = useT();
  const { locale } = useLanguage();
  const today = localDate();
  const ye = yearEnd(today);
  if (!ye) return null;
  const fmt = iso => new Date(`${iso}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  const gpw = lastSellDate('PKO.WA', 'PLN', ye.year);
  const us = lastSellDate('AAPL', 'USD', ye.year);
  const daysKey = { one: 'txo_ye_day_one', few: 'txo_ye_day_few' }[new Intl.PluralRules(locale).select(ye.days)] ?? 'txo_ye_day_many';
  const late = gpw < today && us < today;
  return (
    <Callout
      tone={ye.days <= 14 ? 'warn' : 'info'}
      icon={CalendarClock}
      title={t('txo_ye_title').replace('{year}', ye.year).replace('{days}', t(daysKey).replace('{n}', ye.days))}
    >
      {late ? t('txo_ye_late') : t('txo_ye_body').replace('{gpw}', fmt(gpw)).replace('{us}', fmt(us))}
      {link && (
        <Link to="/analysis?tab=tax" className="mt-1 block font-semibold text-accent-text hover:underline">{t('txo_ye_open')} →</Link>
      )}
    </Callout>
  );
}
