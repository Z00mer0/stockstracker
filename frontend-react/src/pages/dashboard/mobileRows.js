import { localDate } from '../../utils/localDate.js';

// Kilka spółek na Start: „Dziś” — największe ruchy dnia, „Zysk” — największe
// wyniki. W obu niezależnie od znaku, żeby strata nie chowała się pod
// zyskami. Bez danych (weekend, brak ceny) — na końcu, według wartości.
export function topRows(positions, view, n) {
  const size = p => { const v = view === 'today' ? p.dailyChg : p.plPLN; return v == null ? -1 : Math.abs(v); };
  return [...positions].sort((a, b) => size(b) - size(a) || (b.valuePLN ?? 0) - (a.valuePLN ?? 0)).slice(0, n);
}

export const daysUntil = (date, today = localDate()) =>
  Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000);
