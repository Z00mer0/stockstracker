import { CalendarX2 } from 'lucide-react';
import { useLanguage, useT } from '../context/LanguageContext';
import { sessionNotice } from '../utils/marketCalendar.js';
import { Callout } from './ui';

// „Jutro (24.12): GPW zamknięta, USA do 19:00” — dzień przed i w dniu, w którym któraś giełda nie działa.
// Po jednej linijce na dzień: Start na telefonie ma się mieścić w dwóch ekranach.
export default function SessionNotice({ className }) {
  const t = useT();
  const { locale } = useLanguage();
  const days = sessionNotice(new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' }));
  if (!days.length) return null;
  const date = (iso, opts) => new Date(`${iso}T12:00:00`).toLocaleDateString(locale, opts);
  const next = iso => date(iso, { weekday: 'short', day: 'numeric', month: 'long' });
  const status = n => (!n.gpw && !n.us ? t('ses_both_closed')
    : `${t(n.gpw ? 'ses_gpw_open' : 'ses_gpw_closed')}, ${t(!n.us ? 'ses_us_closed' : n.early ? 'ses_us_early' : 'ses_us_open')}`);
  const gpw = days.findLast(n => !n.gpw)?.nextGpw;
  const us = days.findLast(n => !n.us)?.nextUs;
  const after = gpw && gpw === us ? `${t('ses_next')}: ${next(gpw)}`
    : [gpw && `${t('ses_next_gpw')}: ${next(gpw)}`, us && `${t('ses_next_us')}: ${next(us)}`].filter(Boolean).join(' · ');
  return (
    <Callout icon={CalendarX2} className={className}>
      {days.map(n => (
        <p key={n.date} className="font-semibold text-fg">
          {t(n.tomorrow ? 'ses_tomorrow' : 'ses_today')} ({date(n.date, { day: '2-digit', month: '2-digit' })}): {status(n)}
        </p>
      ))}
      {after && <p>{after}</p>}
    </Callout>
  );
}
