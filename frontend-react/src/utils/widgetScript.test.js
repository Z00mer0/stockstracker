import { describe, it, expect } from 'vitest';
import { widgetScript } from './widgetScript.js';

// Atrapa API Scriptable — skrypt uruchamiany naprawdę, zbieramy teksty i rysunki.
function harness({ family = 'medium', response, status = 200, fail = false, cached = null, cacheName = 'myfund-widget.json', runsInWidget = true, parameter = null }) {
  const texts = [];
  const images = [];
  const strokes = [];
  const files = new Map(cached ? [[`/docs/${cacheName}`, JSON.stringify(cached)]] : []);
  const requests = [];
  class Stack {
    addText(s) { texts.push(s); return {}; }
    addStack() { return new Stack(); }
    addImage(img) { images.push(img); return {}; }
    addSpacer() {}
    layoutHorizontally() {}
    layoutVertically() {}
    setPadding() {}
  }
  class ListWidget extends Stack { async presentMedium() { this.presented = true; } }
  class DrawContext {
    addPath(p) { this.path = p; }
    setStrokeColor(c) { this.color = c; }
    setLineWidth() {}
    strokePath() { strokes.push({ points: this.path.points, color: this.color.hex }); }
    setFillColor() {}
    fillEllipse() {}
    getImage() { return { drawn: true }; }
  }
  let widget = null;
  const env = {
    Color: class { constructor(hex) { this.hex = hex; } },
    Font: { systemFont: s => s, boldSystemFont: s => s, semiboldSystemFont: s => s },
    ListWidget,
    DrawContext,
    Path: class { addLines(p) { this.points = p; } },
    Point: class { constructor(x, y) { this.x = x; this.y = y; } },
    Size: class { constructor(w, h) { this.w = w; this.h = h; } },
    Rect: class { constructor(x, y, w, h) { Object.assign(this, { x, y, w, h }); } },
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
    args: { widgetParameter: parameter },
    Script: { setWidget: w => { widget = w; }, complete: () => {} },
  };
  return { env, texts, images, strokes, files, requests, get widget() { return widget; } };
}

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
async function run(opts, gen = {}) {
  const h = harness(opts);
  const code = widgetScript({ apiBase: 'https://myfund.example', token: 'mfw_test_token_1234567890abc', appUrl: 'https://myfund.example/', ...gen });
  await new AsyncFunction(...Object.keys(h.env), code)(...Object.values(h.env));
  return h;
}

const DATA = {
  currency: 'PLN', value: 217341.2, dayChange: -1680.4, dayChangePct: -0.77, partial: false, positions: 8,
  updatedAt: '2026-12-16T23:52:00+00:00',
  movers: [{ symbol: 'CRWV', changePct: 14.35, change: 310 }],
  gainers: [{ symbol: 'NVDA', changePct: 3.41, change: 840 }, { symbol: 'CRWV', changePct: 14.35, change: 310 }, { symbol: 'ALAB', changePct: 10.44, change: 120 }],
  losers: [{ symbol: 'CDR.WA', changePct: -4.2, change: -1250 }, { symbol: 'PKO.WA', changePct: -2.1, change: -420 }],
  chart: [208000, 210500, 209000, 214000, 219000, 217341.2],
  change30: { gain: 8800, pct: 4.2 },
  totalGain: { gain: 32410, pct: 17.5 },
  ytd: { gain: 12080, pct: 5.9 },
  market: [{ key: 'WIG20', price: 2900, delta: 0.4 }, { key: 'S&P 500', price: 6800, delta: 0.62 }, { key: 'USD/PLN', price: 3.6213, delta: -0.1 }],
  portfolio: { id: 'p1', name: 'XTB' },
  portfolios: [{ id: 'p1', name: 'XTB' }, { id: 'p2', name: 'IKE' }],
};
const norm = s => s.replace(/\s/g, ' ');
const all = h => h.texts.map(norm);

describe('widgetScript (Scriptable)', () => {
  it('klucz w nagłówku; bez parametru — wszystkie portfele; dane zapisane', async () => {
    const h = await run({ response: DATA });
    expect(h.requests[0].url).toBe('https://myfund.example/api/widget');
    expect(h.requests[0].headers.Authorization).toBe('Bearer mfw_test_token_1234567890abc');
    expect(h.files.get('/docs/myfund-widget.json')).toContain('217341.2');
    expect(h.widget.url).toBe('https://myfund.example/');
  });

  it('portfel: Parameter widgetu ma pierwszeństwo przed wybranym w Ustawieniach', async () => {
    expect((await run({ response: DATA }, { portfolio: 'p1' })).requests[0].url).toBe('https://myfund.example/api/widget?portfolio=p1');
    const h = await run({ response: DATA, parameter: 'IKE mBank' }, { portfolio: 'p1' });
    expect(h.requests[0].url).toBe('https://myfund.example/api/widget?portfolio=IKE%20mBank');
    expect([...h.files.keys()]).toEqual(['/docs/myfund-widget-IKE_mBank.json']);
  });

  it('średni: nazwa portfela, wartość, dzień, zysk, wykres 30 dni, zarobiło/straciło, rynek', async () => {
    const h = await run({ response: DATA });
    const t = all(h);
    expect(t).toContain('Zyskomierz · XTB');
    expect(t).toContain('217 341 zł');
    expect(t).toContain('−0,77% −1680 zł');
    expect(t).toContain('Zysk +32 410 zł (+17,5%)');
    expect(t).toContain('30 dni +4,2%');
    expect(t).toContain('▲ NVDA');
    expect(t).toContain('+840 zł');
    expect(t).toContain('▼ CDR');
    expect(t).toContain('−1250 zł');
    expect(t.some(s => s.startsWith('WIG20 +0,4% · S&P 500 +0,6% · USD 3,62 · '))).toBe(true);
    // wykres: tyle punktów, ile wartości; zielony, bo 30 dni na plusie
    expect(h.strokes).toHaveLength(1);
    expect(h.strokes[0].points).toHaveLength(6);
    expect(h.strokes[0].color).toBe('#34d399');
  });

  it('duży: zysk całkowity i od początku roku, po 3 zarobiło / straciło', async () => {
    const t = all(await run({ family: 'large', response: DATA }));
    expect(t).toContain('Zysk całkowity');
    expect(t).toContain('+12 080 zł (+5,9%)');
    expect(t).toContain('Zarobiło dziś');
    expect(t).toContain('Straciło dziś');
    expect(t).toContain('▲ ALAB');
    expect(t).toContain('▼ PKO');
  });

  it('mały: wartość, dzień i wykres', async () => {
    const h = await run({ family: 'small', response: DATA });
    expect(all(h)).toContain('217 341 zł');
    expect(h.strokes).toHaveLength(1);
    expect(all(h)).not.toContain('Zarobiło dziś');
  });

  it('spadek w 30 dni — czerwony wykres; zmiana wartości bez kapitału opisana jako „wartość”', async () => {
    const h = await run({ response: { ...DATA, chart: [230000, 217341], change30: { gain: -12659, pct: -5.5, raw: true } } });
    expect(h.strokes[0].color).toBe('#f87171');
    expect(all(h)).toContain('wartość 30 dni −5,5%');
  });

  it('brak historii i zysków — bez wykresu i bez pustych napisów', async () => {
    const h = await run({ response: { ...DATA, chart: [], change30: null, totalGain: null, ytd: null, gainers: [], losers: [], market: [] } });
    expect(h.strokes).toHaveLength(0);
    expect(all(h)).toContain('Dziś bez zmian');
    expect(all(h).some(s => /^Zysk\b/.test(s))).toBe(false);
  });

  it('ekran blokady: prostokątny, w linii, okrągły', async () => {
    expect(all(await run({ family: 'accessoryRectangular', response: DATA }))).toEqual(['XTB', '217 341 zł', '−0,77% −1680 zł']);
    expect(all(await run({ family: 'accessoryInline', response: DATA }))).toEqual(['💼 217 341 zł −0,77%']);
    expect((await run({ family: 'accessoryCircular', response: DATA })).texts).toContain('−0,77');
  });

  it('HIDE_VALUE: bez kwot', async () => {
    const h = harness({ response: DATA });
    const code = widgetScript({ apiBase: 'https://x', token: 'mfw_x', appUrl: 'https://x/' }).replace('const HIDE_VALUE = false', 'const HIDE_VALUE = true');
    await new AsyncFunction(...Object.keys(h.env), code)(...Object.values(h.env));
    expect(h.texts.join(' ')).not.toMatch(/\d zł/);
    expect(all(h)).toContain('••••');
  });

  it('bez sieci — ostatnie dane z ostrzeżeniem; bez zapisanych — komunikat', async () => {
    const t = (await run({ fail: true, cached: DATA })).texts;
    expect(t.map(norm)).toContain('217 341 zł');
    expect(t.some(s => s.includes('⚠︎'))).toBe(true);
    expect((await run({ fail: true })).texts).toContain('The network connection was lost.');
  });

  it('klucz nieważny albo zły portfel — komunikat, nie stare dane', async () => {
    const t = (await run({ status: 401, response: { error: 'invalid widget key' }, cached: DATA })).texts;
    expect(t).toContain('Klucz nieważny — utwórz nowy w Zyskomierzu');
    expect(t.map(norm)).not.toContain('217 341 zł');
    const t2 = (await run({ status: 404, response: { error: 'Nie ma portfela „Revolut”' }, parameter: 'Revolut' })).texts;
    expect(t2).toContain('Nie ma portfela „Revolut” — sprawdź Parameter');
  });

  it('w aplikacji Scriptable — podgląd średniego widgetu', async () => {
    const h = await run({ response: DATA, runsInWidget: false });
    expect(h.widget).toBeNull();
  });
});
