import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { fixedBottom, viewportGap } from '../hooks/useViewportReset.js';

// Diagnostyka ekranu (iPhone, PWA): wymiary okna i sześć znaczników przypiętych
// do dołu różnymi metodami. Ze zrzutu ekranu widać, która metoda sięga
// prawdziwego dołu — tego błędu iOS nie da się odtworzyć w przeglądarce
// na komputerze. Ustawienia → Konto → Diagnostyka ekranu.
const MARKERS = [
  { id: 'A', color: '#ef4444', label: 'fixed bottom:0', style: { position: 'fixed', bottom: 0 } },
  { id: 'B', color: '#22c55e', label: 'fixed top=ekran', style: s => ({ position: 'fixed', top: s - 22 }) },
  { id: 'C', color: '#3b82f6', label: 'absolute top=ekran', style: s => ({ position: 'absolute', top: s - 22 }) },
  { id: 'D', color: '#eab308', label: '100lvh', style: { position: 'fixed', top: 'calc(100lvh - 22px)' } },
  { id: 'E', color: '#a855f7', label: '100dvh', style: { position: 'fixed', top: 'calc(100dvh - 22px)' } },
  { id: 'F', color: '#06b6d4', label: '100vh', style: { position: 'fixed', top: 'calc(100vh - 22px)' } },
];
// Bez position: fixed — w samym dokumencie (<html>) i w <body>. Tak chcemy
// przypiąć dolny pasek, jeśli iOS rysuje zwykłą treść poniżej zgłoszonego okna.
const DOC_MARKERS = [
  { id: 'G', color: '#f97316', label: 'absolute w <html>', parent: () => document.documentElement },
  { id: 'H', color: '#84cc16', label: 'absolute w <body>', parent: () => document.body },
];
const ALL = MARKERS.length + DOC_MARKERS.length;

function measure() {
  const probe = css => {
    const el = document.createElement('div');
    el.style.cssText = `position:fixed;left:0;top:0;width:1px;visibility:hidden;${css}`;
    document.body.appendChild(el);
    const r = el.getBoundingClientRect();
    const { paddingTop: pt, paddingBottom: pb } = getComputedStyle(el);
    el.remove();
    return { h: Math.round(r.height), pt, pb };
  };
  const safe = probe('height:0;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)');
  const vv = window.visualViewport;
  const ua = navigator.userAgent.match(/OS (\d+[_\d]*)/)?.[1]?.replace(/_/g, '.') ?? '';
  return {
    inner: `${window.innerWidth}×${window.innerHeight}`,
    outerH: window.outerHeight,
    screen: `${screen.width}×${screen.height}`,
    client: `${document.documentElement.clientWidth}×${document.documentElement.clientHeight}`,
    vv: vv ? `${Math.round(vv.width)}×${Math.round(vv.height)} @${Math.round(vv.offsetTop)}` : '—',
    vh: probe('height:100vh').h, dvh: probe('height:100dvh').h, lvh: probe('height:100lvh').h, svh: probe('height:100svh').h,
    safeTop: safe.pt, safeBottom: safe.pb,
    standalone: `${navigator.standalone === true} / ${window.matchMedia('(display-mode: standalone)').matches}`,
    fixedBottom: fixedBottom(),
    docH: document.documentElement.scrollHeight,
    gap: viewportGap(fixedBottom()),
    dpr: window.devicePixelRatio,
    ios: ua,
    scrollY: window.scrollY,
  };
}

export default function ViewportDiag({ onClose }) {
  const [m, setM] = useState(measure);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const upd = () => setM(measure());
    window.addEventListener('resize', upd);
    window.visualViewport?.addEventListener('resize', upd);
    return () => { window.removeEventListener('resize', upd); window.visualViewport?.removeEventListener('resize', upd); };
  }, []);
  // wysokość ekranu w bieżącej orientacji (iOS podaje screen zawsze pionowo)
  const screenH = window.innerHeight > window.innerWidth ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
  const text = Object.entries(m).map(([k, v]) => `${k}: ${v}`).join('\n');
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); } catch { /* brak schowka */ }
  };
  return createPortal(
    <div role="dialog" aria-label="Diagnostyka ekranu" style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(8,10,16,0.92)', color: '#fff', fontSize: 13 }}>
      <div style={{ padding: 'calc(env(safe-area-inset-top) + 12px) 16px 0', fontFamily: 'ui-monospace, Menlo, monospace', whiteSpace: 'pre-wrap', lineHeight: 1.45 }}>
        {text}
        <div style={{ display: 'flex', gap: 8, marginTop: 12, fontFamily: 'Inter, sans-serif' }}>
          <button type="button" onClick={copy} style={{ padding: '8px 14px', borderRadius: 8, background: '#4f46e5', color: '#fff' }}>{copied ? 'Skopiowano' : 'Kopiuj'}</button>
          <button type="button" onClick={onClose} style={{ padding: '8px 14px', borderRadius: 8, background: '#374151', color: '#fff' }}>Zamknij</button>
        </div>
        <p style={{ marginTop: 10, fontFamily: 'Inter, sans-serif', color: '#cbd5e1' }}>
          Zrób zrzut ekranu z tym widokiem. Kolorowe paski na dole: każdy przypięty inną metodą — liczy się, które dotykają samego dołu ekranu (G i H najważniejsze).
        </p>
      </div>
      {MARKERS.map((mk, i) => {
        const st = typeof mk.style === 'function' ? mk.style(screenH) : mk.style;
        return (
          <div key={mk.id} data-marker={mk.id} style={{
            ...st, left: `${(i * 100) / ALL}%`, width: `${100 / ALL}%`, height: 22,
            background: mk.color, color: '#000', fontWeight: 700, fontSize: 11, textAlign: 'center', lineHeight: '22px', zIndex: 10000,
          }}>{mk.id}</div>
        );
      })}
      <div style={{ position: 'fixed', left: 0, right: 0, bottom: 120, textAlign: 'center', fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 11, color: '#cbd5e1' }}>
        {[...MARKERS, ...DOC_MARKERS].map(mk => `${mk.id}: ${mk.label}`).join('  ·  ')}
      </div>
      {DOC_MARKERS.map((mk, j) => createPortal(
        <div key={mk.id} data-marker={mk.id} style={{
          position: 'absolute', top: screenH - 22, left: `${((MARKERS.length + j) * 100) / ALL}%`, width: `${100 / ALL}%`, height: 22,
          background: mk.color, color: '#000', fontWeight: 700, fontSize: 11, textAlign: 'center', lineHeight: '22px', zIndex: 10001,
        }}>{mk.id}</div>,
        mk.parent(),
        mk.id,
      ))}
    </div>,
    document.body,
  );
}
