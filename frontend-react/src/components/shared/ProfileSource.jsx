import { useT } from '../../context/LanguageContext';

// Skąd wiemy, czym zajmuje się spółka. Wikipedia wymaga podania źródła (CC BY-SA).
export default function ProfileSource({ profile }) {
  const t = useT();
  if (!profile?.url) return null;
  return (
    <p className="mt-2 text-small text-faint">
      {t('profile_source')}{' '}
      <a href={profile.url} target="_blank" rel="noopener noreferrer" className="underline">
        {profile.source === 'wikipedia' ? 'Wikipedia (CC BY-SA)' : t('profile_source_site')}
      </a>
    </p>
  );
}
