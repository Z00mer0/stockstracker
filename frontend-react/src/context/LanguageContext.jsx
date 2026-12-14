import { createContext, useContext, useEffect, useState } from 'react';
import { dictFor, loadEnglish, pl } from '../utils/i18n.js';
import { lsSet } from '../utils/safeStorage.js';

const LANG_KEY = 'myfund_language';
const LanguageContext = createContext(null);

export function LanguageProvider({ children }) {
  const [language, setLanguage] = useState(
    () => localStorage.getItem(LANG_KEY) || 'pl'
  );

  const locale = language === 'en' ? 'en-US' : 'pl-PL';
  // Po doładowaniu angielskiego — nowy render (wartość kontekstu się zmienia).
  const [, setLoaded] = useState(0);
  useEffect(() => {
    if (language === 'en') loadEnglish().then(() => setLoaded(n => n + 1)).catch(() => {});
  }, [language]);

  function changeLanguage(lang) {
    lsSet(LANG_KEY, lang);
    setLanguage(lang);
  }

  const toggle = () => changeLanguage(language === 'pl' ? 'en' : 'pl');

  return (
    <LanguageContext.Provider value={{ language, locale, setLanguage: changeLanguage, toggle }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}

export function useT() {
  const ctx = useLanguage();
  if (!ctx) throw new Error('useT must be used inside LanguageProvider');
  const { language } = ctx;
  const dict = dictFor(language);
  return (key) => dict[key] ?? pl[key] ?? key;
}
