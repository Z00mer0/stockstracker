// Skrypt widgetu na iPhone'a dla aplikacji Scriptable (App Store, za darmo).
// Użytkownik wkleja go w Scriptable i dodaje widget „Scriptable” na ekranie
// głównym albo blokady. Dane: GET /api/widget z kluczem tylko do odczytu
// (Ustawienia → Konto → Widget na iPhone'a). Gdy serwer śpi albo nie ma
// sieci — ostatnie zapisane dane z godziną.
export function widgetScript({ apiBase, token, appUrl }) {
  return `// myfund — widget portfela (Scriptable)
// Klucz tylko do odczytu: Ustawienia → Konto → Widget na iPhone'a.
// Nowy klucz albo wyłączenie widgetu w myfund unieważnia ten skrypt.
const API = ${JSON.stringify(`${apiBase}/api/widget`)};
const TOKEN = ${JSON.stringify(token)};
const APP_URL = ${JSON.stringify(appUrl)};
const HIDE_VALUE = false; // true — bez kwot, tylko zmiany w %

const C = {
  bg: new Color('#0f1420'), fg: new Color('#e5e7eb'), dim: new Color('#9ca3af'),
  up: new Color('#34d399'), down: new Color('#f87171'), accent: new Color('#818cf8'),
};
const fm = FileManager.local();
const CACHE = fm.joinPath(fm.documentsDirectory(), 'myfund-widget.json');

const nf = (v, d = 0) => new Intl.NumberFormat('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
const pct = v => (v == null ? '—' : \`\${v > 0 ? '+' : v < 0 ? '−' : ''}\${nf(Math.abs(v), 2)}%\`);
const pln = (v, d = 0) => (HIDE_VALUE ? '••••' : \`\${v < 0 ? '−' : ''}\${nf(Math.abs(v), d)} zł\`);
const signedPln = v => (HIDE_VALUE ? '' : \`\${v > 0 ? '+' : v < 0 ? '−' : ''}\${nf(Math.abs(v), 0)} zł\`);
const tone = v => (v > 0 ? C.up : v < 0 ? C.down : C.dim);
const time = iso => { const d = new Date(iso); return \`\${String(d.getHours()).padStart(2, '0')}:\${String(d.getMinutes()).padStart(2, '0')}\`; };

async function load() {
  try {
    const r = new Request(API);
    r.headers = { Authorization: \`Bearer \${TOKEN}\` };
    r.timeoutInterval = 25;
    const d = await r.loadJSON();
    const code = r.response && r.response.statusCode;
    if (code !== 200) throw new Error(code === 401 ? 'Klucz nieważny — utwórz nowy w myfund' : (d && d.error) || \`HTTP \${code}\`);
    fm.writeString(CACHE, JSON.stringify(d));
    return { d, cached: false };
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (!msg.startsWith('Klucz') && fm.fileExists(CACHE)) return { d: JSON.parse(fm.readString(CACHE)), cached: true };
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

function build({ d, cached, error }) {
  const fam = config.widgetFamily || 'medium';
  const w = new ListWidget();
  w.url = APP_URL;
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  const lock = fam.startsWith('accessory');
  if (!lock) { w.backgroundColor = C.bg; w.setPadding(14, 14, 14, 14); }

  if (error || !d) {
    if (fam === 'accessoryInline') { text(w, 'myfund: brak danych', 12, C.fg); return w; }
    text(w, 'myfund', lock ? 11 : 13, lock ? C.fg : C.accent, 'semibold');
    text(w, error || 'Brak danych', lock ? 11 : 12, lock ? C.fg : C.dim);
    return w;
  }

  const stamp = \`\${cached ? '⚠︎ ' : ''}\${time(d.updatedAt)}\${d.partial ? ' · ≈' : ''}\`;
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
    text(w, 'myfund', 11, C.fg, 'semibold');
    text(w, pln(d.value), 15, C.fg, 'bold');
    text(w, \`\${pct(d.dayChangePct)} \${signedPln(d.dayChange)}\`.trim(), 11, C.fg);
    return w;
  }

  const row = w.addStack();
  row.layoutHorizontally();
  const left = row.addStack();
  left.layoutVertically();
  text(left, 'myfund', 12, C.accent, 'semibold');
  left.addSpacer(4);
  text(left, pln(d.value), fam === 'small' ? 22 : 26, C.fg, 'bold');
  text(left, pct(d.dayChangePct), 15, tone(d.dayChangePct), 'semibold');
  if (!HIDE_VALUE) text(left, signedPln(d.dayChange), 12, tone(d.dayChange));
  left.addSpacer();
  text(left, stamp, 10, C.dim);

  if (fam !== 'small') {
    row.addSpacer(14);
    const right = row.addStack();
    right.layoutVertically();
    text(right, 'Największe ruchy', 11, C.dim, 'semibold');
    right.addSpacer(4);
    const n = fam === 'large' ? 5 : 3;
    const movers = (d.movers || []).slice(0, n);
    if (!movers.length) text(right, 'brak notowań', 11, C.dim);
    for (const m of movers) {
      const line = right.addStack();
      line.layoutHorizontally();
      text(line, m.symbol.replace(/\\.WA$/, ''), 12, C.fg, 'semibold');
      line.addSpacer();
      text(line, pct(m.changePct), 12, tone(m.changePct), 'semibold');
      right.addSpacer(3);
    }
    right.addSpacer();
  }
  return w;
}

const widget = build(await load());
if (config.runsInWidget) Script.setWidget(widget);
else await widget.presentMedium();
Script.complete();
`;
}
