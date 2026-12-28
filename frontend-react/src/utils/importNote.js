// Opisy z plików biur mają w sobie numery rachunków, a w przelewach bywa nazwisko. Przy wpłatach
// i wypłatach nie bierzemy ich wcale, a z pozostałych usuwamy długie numery i adresy e-mail.
export const cleanNote = text => String(text ?? '').replace(/\S+@\S+/g, '').replace(/[A-Z]{0,2}\d(?: ?\d){7,}/g, '').replace(/ {2,}/g, ' ').trim();

// Nazwa pliku z biura zawiera numer rachunku („PLN_1234567_2026…”), a okno importu trafia na zrzuty ekranu.
export const maskFileName = name => String(name ?? '').replace(/\d{5,}/g, '•••');
