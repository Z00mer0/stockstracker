// Data „dziś” w strefie czasowej użytkownika (RRRR-MM-DD).
// new Date().toISOString() daje datę w UTC — w Polsce między północą a 1:00
// (latem 2:00) to jeszcze „wczoraj”: transakcja dodana o 0:30 dostawała
// wczorajszą datę, a 1. dnia miesiąca raport brał poprzedni miesiąc.
export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Data transakcji: klucz komunikatu błędu albo null. Wyczyszczone pole daje pusty
// tekst, a niedokończony rok „0026-12-30” — oba zapisywały wpis bez prawdziwej daty.
export function tradeDateError(date) {
  if (!(date >= '1970')) return 'err_enter_date';
  return date > localDate() ? 'err_future_date' : null;
}

export const localMonth = (d = new Date()) => localDate(d).slice(0, 7);
