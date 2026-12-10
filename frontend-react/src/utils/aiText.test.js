import { describe, it, expect } from 'vitest';
import { parseAiText } from './aiText.js';

describe('parseAiText', () => {
  it('nagłówki, akapity, punkty, linie poziome', () => {
    const b = parseAiText('### 1. TEZA\nPierwsze zdanie\ndrugie zdanie.\n\n---\n- **Punkt** jeden\n* punkt dwa\n1. punkt trzy');
    expect(b).toEqual([
      { type: 'h', text: '1. TEZA' },
      { type: 'p', text: 'Pierwsze zdanie drugie zdanie.' },
      { type: 'ul', items: ['**Punkt** jeden', 'punkt dwa', 'punkt trzy'] },
    ]);
  });
  it('tabela Markdown → wiersze z nagłówkami', () => {
    const b = parseAiText('| Kwartał | Przychód | YoY |\n|---|---|---|\n| Q3 \'26 | **1 424 mln** | +11,8 % |\n| Q2 \'26 | 1 308 mln | – |');
    expect(b).toEqual([{ type: 'table', head: ['Kwartał', 'Przychód', 'YoY'], rows: [["Q3 '26", '**1 424 mln**', '+11,8 %'], ["Q2 '26", '1 308 mln', '–']] }]);
  });
  it('<br> w punkcie dzieli na kilka punktów, HTML znika', () => {
    const b = parseAiText('- **Trend** rośnie. <br>- **Marże** 30-43 %. <br>- koniec');
    expect(b).toEqual([{ type: 'ul', items: ['**Trend** rośnie.', '**Marże** 30-43 %.', 'koniec'] }]);
  });
  it('pogrubiona linia jako nagłówek', () => {
    expect(parseAiText('**Wnioski:**\ntekst')).toEqual([{ type: 'h', text: 'Wnioski' }, { type: 'p', text: 'tekst' }]);
  });
});
