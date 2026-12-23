import { CalendarX2 } from 'lucide-react';
import { useLanguage, useT } from '../context/LanguageContext';
import { sessionNotice } from '../utils/marketCalendar.js';
import { Callout } from './ui';

// „Jutro GPW zamknięta, USA do 19:00” — dzień przed i w dniu, w którym któraś giełda nie działa.
export default function SessionNotice({ className }) {
  const t = useT();
  const { locale } = useLanguage();
  const days = sessionNotice(new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' }));
  if (!days.length) return null;
  const fmt = (iso, opts) => new Date(`${iso}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'long', ...opts });
  const next = iso => fmt(iso, { weekday: 'long' });
  return (
    <Callout icon={CalendarX2} className={className}>
      <ul className="grid gap-2">
        {days.map(n => (
          <li key={n.date}>
            <span className="block font-semibold text-fg">
              {t(n.tomorrow ? 'ses_tomorrow' : 'ses_today')} ({fmt(n.date)}): {t(n.gpw ? 'ses_gpw_open' : 'ses_gpw_closed')}, {t(!n.us ? 'ses_us_closed' : n.early ? 'ses_us_early' : 'ses_us_open')}
            </span>
            {!n.gpw && !n.us && n.nextGpw === n.nextUs ? `${t('ses_next')}: ${next(n.nextGpw)}`
              : [!n.gpw && `${t('ses_next_gpw')}: ${next(n.nextGpw)}`, !n.us && `${t('ses_next_us')}: ${next(n.nextUs)}`].filter(Boolean).join(' · ')}
          </li>
        ))}
      </ul>
    </Callout>
  );
}
