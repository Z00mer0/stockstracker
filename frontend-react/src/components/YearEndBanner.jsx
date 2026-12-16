import { Link } from 'react-router-dom';
import { CalendarClock } from 'lucide-react';
import { useLanguage, useT } from '../context/LanguageContext';
import { Callout } from './ui';
import { localDate } from '../utils/localDate.js';
import { daysLeft, yearEnd } from '../utils/taxOptimizer.js';
import { lastSellDate } from '../utils/taxHarvest.js';

// Od listopada: ile dni zostało na sprzedaż, która rozliczy się jeszcze w tym
// roku — osobno GPW (T+2) i USA (T+1), z dzisiejszym dniem włącznie. link — do optymalizatora.
export default function YearEndBanner({ link = false }) {
  const t = useT();
  const { locale } = useLanguage();
  const today = localDate();
  const ye = yearEnd(today);
  if (!ye) return null;
  const fmt = iso => new Date(`${iso}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  const gpw = lastSellDate('PKO.WA', 'PLN', ye.year);
  const us = lastSellDate('AAPL', 'USD', ye.year);
  const left = { gpw: daysLeft(today, gpw), us: daysLeft(today, us) };
  const label = n => {
    if (n <= 0) return t('txo_ye_closed');
    if (n === 1) return t('txo_ye_last_day');
    const key = { one: 'txo_ye_day_one', few: 'txo_ye_day_few' }[new Intl.PluralRules(locale).select(n)] ?? 'txo_ye_day_many';
    return t(key).replace('{n}', n);
  };
  const late = !left.gpw && !left.us;
  const soon = Math.min(...[left.gpw, left.us].filter(n => n > 0), Infinity) <= 14;
  return (
    <Callout
      tone={soon || late ? 'warn' : 'info'}
      icon={CalendarClock}
      title={t('txo_ye_title').replace('{year}', ye.year).replace('{gpw}', label(left.gpw)).replace('{us}', label(left.us))}
    >
      {late ? t('txo_ye_late') : t('txo_ye_body').replace('{gpw}', fmt(gpw)).replace('{us}', fmt(us))}
      {link && (
        <Link to="/analysis?tab=tax" className="mt-1 block font-semibold text-accent-text hover:underline">{t('txo_ye_open')} →</Link>
      )}
    </Callout>
  );
}
