import { useT } from '../context/LanguageContext';

export const TERMS_URL = '/regulamin.html';

// „Akceptuję regulamin i politykę prywatności” z linkami. Regulaminu bez wersji jeszcze nie ma na
// stronie (widzą to tylko testerzy płatności), więc zamiast linku jest dopisek.
export default function TermsText({ version }) {
  const t = useT();
  const link = (href, text) => <a href={href} target="_blank" rel="noopener" className="font-medium text-accent-text underline">{text}</a>;
  return (
    <>
      {t('terms_accept')} {version ? link(TERMS_URL, t('terms_doc')) : `${t('terms_doc')} ${t('terms_draft')}`} {t('terms_and')} {link('/polityka-prywatnosci.html', t('terms_privacy'))}.
    </>
  );
}
