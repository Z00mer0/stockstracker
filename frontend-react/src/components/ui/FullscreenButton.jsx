import { useContext } from 'react';
import { Maximize2 } from 'lucide-react';
import { useT } from '../../context/LanguageContext';
import IconButton from './IconButton.jsx';
import { FullscreenContext } from './fullscreen.js';

// Tylko na komputerze — na telefonie karta i tak zajmuje całą szerokość.
export default function FullscreenButton() {
  const t = useT();
  const { full, open } = useContext(FullscreenContext);
  if (full || !open) return null;
  return <IconButton icon={Maximize2} size="sm" label={t('card_fullscreen')} onClick={open} className="max-md:hidden" />;
}
