import pl from '../translations/pl';

// Angielski doładowywany na żądanie — w paczce startowej były oba języki
// (~110 kB tekstu), a prawie wszyscy używają polskiego. Polski zostaje
// zawsze: jest też zapasem dla brakujących kluczy.
let en = null;
export function loadEnglish() {
  return en ? Promise.resolve(en) : import('../translations/en').then(m => (en = m.default));
}
export function dictFor(lang) {
  return lang === 'en' && en ? en : pl;
}
export { pl };

// Tłumaczenie poza komponentami (klasy, kod sieciowy) — język z tego samego
// klucza, który zapisuje LanguageProvider.
export function tStatic(key) {
  let lang = 'pl';
  try { lang = localStorage.getItem('myfund_language') || 'pl'; } catch { /* brak dostępu */ }
  return dictFor(lang)[key] ?? pl[key] ?? key;
}
