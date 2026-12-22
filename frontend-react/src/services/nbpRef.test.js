import { expect, it } from 'vitest';
import { parseNbpRates } from '../../../api/nbp-ref.js';

it('czyta historię stopy referencyjnej z pliku NBP', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?><stopy_procentowe_archiwum>
    <pozycje obowiazuje_od="2025-12-04"><pozycja id="ref" oprocentowanie="4,00" /><pozycja id="lom" oprocentowanie="4,50" /></pozycje>
    <pozycje obowiazuje_od="2026-03-05"><pozycja id="lom" oprocentowanie="4,25" /><pozycja oprocentowanie="3,75" id="ref" /></pozycje>
    <pozycje obowiazuje_od="1998-01-01"><pozycja id="lom" oprocentowanie="27,00" /></pozycje></stopy_procentowe_archiwum>`;
  expect(parseNbpRates(xml)).toEqual([{ date: '2025-12-04', rate: 4 }, { date: '2026-03-05', rate: 3.75 }]);
  expect(parseNbpRates('<html>awaria</html>')).toEqual([]);
});
