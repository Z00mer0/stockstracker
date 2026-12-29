import { createContext } from 'react';

// Karta z `fullTitle` otwiera swoją treść w oknie na cały ekran.
// full — czy treść jest właśnie w tym oknie; open — otwarcie okna.
export const FullscreenContext = createContext({ full: false, open: null });
