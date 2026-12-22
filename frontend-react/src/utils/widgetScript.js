// Skrypt widgetu na iPhone'a dla aplikacji Scriptable (App Store, za darmo).
// Użytkownik wkleja go w Scriptable i dodaje widget „Scriptable” na ekranie
// głównym albo blokady. Dane: GET /api/widget z kluczem tylko do odczytu
// (Ustawienia → Konto → Widget na iPhone'a). Portfel: pole „Parameter”
// w edycji widgetu (nazwa portfela), a bez niego — wybrany przy tworzeniu
// skryptu albo wszystkie. Gdy serwer śpi albo nie ma sieci — ostatnie dane.
export function widgetScript({ apiBase, token, appUrl, portfolio = '' }) {
  return `// Zyskomierz — widget portfela (Scriptable)
// Klucz tylko do odczytu: Ustawienia → Konto → Widget na iPhone'a.
// Nowy klucz albo wyłączenie widgetu w Zyskomierzu unieważnia ten skrypt.
// Inny portfel w jednym z widgetów: Edytuj widżet → Parameter → nazwa portfela.
const API = ${JSON.stringify(`${apiBase}/api/widget`)};
const TOKEN = ${JSON.stringify(token)};
const APP_URL = ${JSON.stringify(appUrl)};
const DEFAULT_PORTFOLIO = ${JSON.stringify(portfolio)}; // "" — wszystkie portfele
const HIDE_VALUE = false; // true — bez kwot, tylko zmiany w %

const PORTFOLIO = String((typeof args !== 'undefined' && args.widgetParameter) || DEFAULT_PORTFOLIO || '').trim();
const C = {
  bg: new Color('#0f1420'), fg: new Color('#e5e7eb'), dim: new Color('#9ca3af'),
  up: new Color('#34d399'), down: new Color('#f87171'), accent: new Color('#818cf8'),
};
const fm = FileManager.local();
const CACHE = fm.joinPath(fm.documentsDirectory(), \`myfund-widget\${PORTFOLIO ? '-' + PORTFOLIO.replace(/[^\\w-]+/g, '_') : ''}.json\`);

const nf = (v, d = 0) => new Intl.NumberFormat('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
const sign = v => (v > 0 ? '+' : v < 0 ? '−' : '');
const pct = (v, d = 2) => (v == null ? '—' : \`\${sign(v)}\${nf(Math.abs(v), d)}%\`);
const pln = v => (HIDE_VALUE ? '••••' : \`\${v < 0 ? '−' : ''}\${nf(Math.abs(v), 0)} zł\`);
const spln = v => (HIDE_VALUE ? '' : \`\${sign(v)}\${nf(Math.abs(v), 0)} zł\`);
const gainText = g => (g ? \`\${HIDE_VALUE ? '' : spln(g.gain) + ' '}(\${pct(g.pct, 1)})\`.trim() : '—');
const tone = v => (v > 0 ? C.up : v < 0 ? C.down : C.dim);
const time = iso => { const d = new Date(iso); return \`\${String(d.getHours()).padStart(2, '0')}:\${String(d.getMinutes()).padStart(2, '0')}\`; };
const short = sym => String(sym).replace(/\\.WA$/, '');

async function load() {
  try {
    const r = new Request(API + (PORTFOLIO ? \`?portfolio=\${encodeURIComponent(PORTFOLIO)}\` : ''));
    r.headers = { Authorization: \`Bearer \${TOKEN}\` };
    r.timeoutInterval = 25;
    const d = await r.loadJSON();
    const code = r.response && r.response.statusCode;
    if (code === 401) throw new Error('Klucz nieważny — utwórz nowy w Zyskomierzu');
    if (code === 404) throw new Error(\`\${(d && d.error) || 'Nie ma takiego portfela'} — sprawdź Parameter\`);
    if (code !== 200) throw new Error((d && d.error) || \`HTTP \${code}\`);
    fm.writeString(CACHE, JSON.stringify(d));
    return { d, cached: false };
  } catch (e) {
    const msg = String((e && e.message) || e);
    const fatal = msg.startsWith('Klucz') || msg.includes('Parameter');
    if (!fatal && fm.fileExists(CACHE)) return { d: JSON.parse(fm.readString(CACHE)), cached: true };
    return { error: msg };
  }
}

function text(stack, s, size, color, weight = 'regular') {
  const t = stack.addText(s);
  t.font = weight === 'bold' ? Font.boldSystemFont(size) : weight === 'semibold' ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  t.textColor = color;
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.6;
  return t;
}

// Linia wartości portfela (wykres 30 dni) z kropką na końcu.
function spark(stack, values, w, h) {
  if (!values || values.length < 2) return;
  const color = values[values.length - 1] >= values[0] ? C.up : C.down;
  const dc = new DrawContext();
  dc.size = new Size(w, h);
  dc.opaque = false;
  dc.respectScreenScale = true;
  const min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
  const pts = values.map((v, i) => new Point(3 + (i / (values.length - 1)) * (w - 8), h - 4 - ((v - min) / span) * (h - 8)));
  const path = new Path();
  path.addLines(pts);
  dc.addPath(path);
  dc.setStrokeColor(color);
  dc.setLineWidth(2);
  dc.strokePath();
  const end = pts[pts.length - 1];
  dc.setFillColor(color);
  dc.fillEllipse(new Rect(end.x - 3, end.y - 3, 6, 6));
  const img = stack.addImage(dc.getImage());
  img.imageSize = new Size(w, h);
}

function marketLine(d) {
  const m = (d.market || []).map(x => (x.key === 'USD/PLN' ? \`USD \${nf(x.price, 2)}\` : \`\${x.key} \${pct(x.delta, 1)}\`));
  return m.join(' · ');
}

function moverLine(stack, m, size, width) {
  const line = stack.addStack();
  line.layoutHorizontally();
  line.size = new Size(width, 0);   // stała szerokość: kwota przy prawej krawędzi
  text(line, \`\${m.change > 0 ? '▲' : '▼'} \${short(m.symbol)}\`, size, C.fg, 'semibold');
  line.addSpacer();
  text(line, HIDE_VALUE ? pct(m.changePct) : spln(m.change), size, tone(m.change), 'semibold');
}

function header(stack, d, size) {
  text(stack, d.portfolio ? \`Zyskomierz · \${d.portfolio.name}\` : 'Zyskomierz', size, C.accent, 'semibold');
}

function build({ d, cached, error }) {
  const fam = config.widgetFamily || 'medium';
  const w = new ListWidget();
  w.url = APP_URL;
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  const lock = fam.startsWith('accessory');
  if (!lock) { w.backgroundColor = C.bg; w.setPadding(14, 14, 12, 14); }

  if (error || !d) {
    if (fam === 'accessoryInline') { text(w, 'Zyskomierz: brak danych', 12, C.fg); return w; }
    text(w, 'Zyskomierz', lock ? 11 : 13, lock ? C.fg : C.accent, 'semibold');
    const t = text(w, error || 'Brak danych', lock ? 11 : 12, lock ? C.fg : C.dim);
    t.lineLimit = 3;
    return w;
  }

  const stamp = \`\${cached ? '⚠︎ ' : ''}\${time(d.updatedAt)}\${d.partial ? ' · ≈' : ''}\`;
  const ch30 = d.change30;
  const ch30Label = ch30 ? \`\${ch30.raw ? 'wartość ' : ''}30 dni \${pct(ch30.pct, 1)}\` : '';

  if (fam === 'accessoryInline') {
    text(w, \`💼 \${HIDE_VALUE ? '' : pln(d.value) + ' '}\${pct(d.dayChangePct)}\`, 12, C.fg);
    return w;
  }
  if (fam === 'accessoryCircular') {
    w.addSpacer();
    const s = w.addStack(); s.addSpacer(); text(s, pct(d.dayChangePct).replace('%', ''), 13, C.fg, 'bold'); s.addSpacer();
    const s2 = w.addStack(); s2.addSpacer(); text(s2, '% dziś', 9, C.fg); s2.addSpacer();
    w.addSpacer();
    return w;
  }
  if (fam === 'accessoryRectangular') {
    text(w, d.portfolio ? d.portfolio.name : 'Zyskomierz', 11, C.fg, 'semibold');
    text(w, pln(d.value), 15, C.fg, 'bold');
    text(w, \`\${pct(d.dayChangePct)} \${spln(d.dayChange)}\`.trim(), 11, C.fg);
    return w;
  }

  const gainers = d.gainers || [], losers = d.losers || [];

  if (fam === 'small') {
    header(w, d, 11);
    w.addSpacer(2);
    text(w, pln(d.value), 20, C.fg, 'bold');
    text(w, \`\${pct(d.dayChangePct)} \${spln(d.dayChange)}\`.trim(), 12, tone(d.dayChangePct), 'semibold');
    w.addSpacer(6);
    spark(w, d.chart, 130, 30);
    if (ch30Label) text(w, ch30Label, 10, tone(ch30.pct));
    if (d.totalGain) text(w, \`Zysk \${pct(d.totalGain.pct, 1)}\`, 10, tone(d.totalGain.gain));
    w.addSpacer();
    text(w, stamp, 9, C.dim);
    return w;
  }

  if (fam === 'medium') {
    const top = w.addStack();
    top.layoutHorizontally();
    const left = top.addStack();
    left.layoutVertically();
    header(left, d, 11);
    left.addSpacer(2);
    text(left, pln(d.value), 24, C.fg, 'bold');
    text(left, \`\${pct(d.dayChangePct)} \${spln(d.dayChange)}\`.trim(), 12, tone(d.dayChangePct), 'semibold');
    if (d.totalGain) text(left, \`Zysk \${gainText(d.totalGain)}\`, 10, tone(d.totalGain.gain));
    top.addSpacer(10);
    const right = top.addStack();
    right.layoutVertically();
    spark(right, d.chart, 140, 44);
    if (ch30Label) text(right, ch30Label, 10, tone(ch30.pct));
    w.addSpacer(6);
    const mv = w.addStack();
    mv.layoutHorizontally();
    const g = gainers[0], l = losers[0];
    if (g) { const a = mv.addStack(); moverLine(a, g, 11, 148); }
    if (g && l) mv.addSpacer(12);
    if (l) { const b = mv.addStack(); moverLine(b, l, 11, 148); }
    if (!g && !l) text(mv, 'Dziś bez zmian', 11, C.dim);
    w.addSpacer();
    text(w, [marketLine(d), stamp].filter(Boolean).join(' · '), 9, C.dim);
    return w;
  }

  // large
  header(w, d, 12);
  w.addSpacer(2);
  text(w, pln(d.value), 28, C.fg, 'bold');
  text(w, \`\${pct(d.dayChangePct)} \${spln(d.dayChange)} dziś\`.replace('  ', ' '), 13, tone(d.dayChangePct), 'semibold');
  w.addSpacer(8);
  spark(w, d.chart, 300, 96);
  if (ch30Label) text(w, ch30Label, 10, tone(ch30.pct));
  w.addSpacer(8);
  const gl = w.addStack();
  gl.layoutHorizontally();
  const g1 = gl.addStack(); g1.layoutVertically();
  text(g1, 'Zysk całkowity', 10, C.dim);
  text(g1, gainText(d.totalGain), 12, d.totalGain ? tone(d.totalGain.gain) : C.dim, 'semibold');
  gl.addSpacer();
  const g2 = gl.addStack(); g2.layoutVertically();
  text(g2, 'Od początku roku', 10, C.dim);
  text(g2, gainText(d.ytd), 12, d.ytd ? tone(d.ytd.gain) : C.dim, 'semibold');
  w.addSpacer(8);
  const cols = w.addStack();
  cols.layoutHorizontally();
  const up = cols.addStack(); up.layoutVertically();
  text(up, 'Zarobiło dziś', 10, C.dim);
  if (!gainers.length) text(up, '—', 11, C.dim);
  for (const m of gainers) moverLine(up, m, 11, 140);
  cols.addSpacer(16);
  const dn = cols.addStack(); dn.layoutVertically();
  text(dn, 'Straciło dziś', 10, C.dim);
  if (!losers.length) text(dn, '—', 11, C.dim);
  for (const m of losers) moverLine(dn, m, 11, 140);
  w.addSpacer();
  const ml = marketLine(d);
  if (ml) text(w, ml, 10, C.dim);
  text(w, stamp, 9, C.dim);
  return w;
}

const widget = build(await load());
if (config.runsInWidget) Script.setWidget(widget);
else await widget.presentMedium();
Script.complete();
`;
}
