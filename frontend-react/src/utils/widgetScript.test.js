import { describe, it, expect } from 'vitest';
import { widgetScript } from './widgetScript.js';

// Atrapa API Scriptable — skrypt uruchamiany naprawdę, zbieramy wypisane teksty.
function harness({ family = 'medium', response, status = 200, fail = false, cached = null, runsInWidget = true }) {
  const texts = [];
  const files = new Map(cached ? [['/docs/myfund-widget.json', JSON.stringify(cached)]] : []);
  const requests = [];
  class Stack {
    addText(s) { texts.push(s); return {}; }
    addStack() { return new Stack(); }
    addSpacer() {}
    layoutHorizontally() {}
    layoutVertically() {}
    setPadding() {}
  }
  class ListWidget extends Stack { async presentMedium() { this.presented = true; } }
  let widget = null;
  const env = {
    Color: class { constructor(hex) { this.hex = hex; } },
    Font: { systemFont: s => s, boldSystemFont: s => s, semiboldSystemFont: s => s },
    ListWidget,
    Request: class {
      constructor(url) { this.url = url; requests.push(this); }
      async loadJSON() {
        if (fail) throw new Error('The network connection was lost.');
        this.response = { statusCode: status };
        return response;
      }
    },
    FileManager: { local: () => ({
      documentsDirectory: () => '/docs', joinPath: (a, b) => `${a}/${b}`,
      fileExists: p => files.has(p), readString: p => files.get(p), writeString: (p, s) => files.set(p, s),
    }) },
    config: { widgetFamily: family, runsInWidget },
    Script: { setWidget: w => { widget = w; }, complete: () => {} },
  };
  return { env, texts, files, requests, get widget() { return widget; } };
}

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
async function run(opts) {
  const h = harness(opts);
  const code = widgetScript({ apiBase: 'https://myfund.example', token: 'mfw_test_token_1234567890abc', appUrl: 'https://myfund.example/' });
  await new AsyncFunction(...Object.keys(h.env), code)(...Object.values(h.env));
  return h;
}

const DATA = {
  currency: 'PLN', value: 152340.5, dayChange: 1834.2, dayChangePct: 1.22, partial: false, positions: 8,
  updatedAt: '2026-12-16T14:05:00+00:00',
  movers: [{ symbol: 'CDR.WA', changePct: 4.1, change: 900 }, { symbol: 'NVDA', changePct: -2.3, change: -400 }, { symbol: 'PKO.WA', changePct: 1, change: 50 }, { symbol: 'AAPL', changePct: 0.5, change: 20 }],
};
const norm = s => s.replace(/\s/g, ' ');

describe('widgetScript (Scriptable)', () => {
  it('wysyła klucz w nagłówku i zapisuje dane do pamięci', async () => {
    const h = await run({ response: DATA });
    expect(h.requests[0].url).toBe('https://myfund.example/api/widget');
    expect(h.requests[0].headers.Authorization).toBe('Bearer mfw_test_token_1234567890abc');
    expect(h.files.get('/docs/myfund-widget.json')).toContain('152340.5');
    expect(h.widget.url).toBe('https://myfund.example/');
  });

  it('średni: wartość, zmiana dnia, 3 największe ruchy', async () => {
    const t = (await run({ response: DATA })).texts.map(norm);
    expect(t).toContain('152 341 zł');
    expect(t).toContain('+1,22%');
    expect(t).toContain('+1834 zł');
    expect(t).toContain('CDR');
    expect(t).toContain('−2,30%');
    expect(t).not.toContain('AAPL');
  });

  it('duży — 5 ruchów, mały — bez listy', async () => {
    expect((await run({ family: 'large', response: DATA })).texts).toContain('AAPL');
    expect((await run({ family: 'small', response: DATA })).texts).not.toContain('Największe ruchy');
  });

  it('ekran blokady: prostokątny, w linii, okrągły', async () => {
    expect((await run({ family: 'accessoryRectangular', response: DATA })).texts.map(norm)).toContain('+1,22% +1834 zł');
    expect((await run({ family: 'accessoryInline', response: DATA })).texts.map(norm)).toEqual(['💼 152 341 zł +1,22%']);
    expect((await run({ family: 'accessoryCircular', response: DATA })).texts).toContain('+1,22');
  });

  it('bez sieci — ostatnie dane z ostrzeżeniem', async () => {
    const t = (await run({ fail: true, cached: DATA })).texts;
    expect(t.map(norm)).toContain('152 341 zł');
    expect(t.some(s => s.startsWith('⚠︎'))).toBe(true);
  });

  it('bez sieci i bez zapisanych danych — komunikat', async () => {
    expect((await run({ fail: true })).texts).toContain('The network connection was lost.');
  });

  it('klucz nieważny — komunikat, nie stare dane', async () => {
    const t = (await run({ status: 401, response: { error: 'invalid widget key' }, cached: DATA })).texts;
    expect(t).toContain('Klucz nieważny — utwórz nowy w myfund');
    expect(t.map(norm)).not.toContain('152 341 zł');
  });

  it('w aplikacji Scriptable — podgląd średniego widgetu', async () => {
    const h = await run({ response: DATA, runsInWidget: false });
    expect(h.widget).toBeNull();
  });
});
