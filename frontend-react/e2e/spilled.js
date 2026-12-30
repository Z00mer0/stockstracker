// Zwraca listę miejsc, w których treść wychodzi poza ekran, kartę albo przycisk.
export const spilled = () => {
  const out = [], texts = [], W = document.documentElement.clientWidth, seen = new Set();
  const cs = e => getComputedStyle(e);
  const scrollX = e => { for (let a = e; a && a !== document.body; a = a.parentElement) { const o = cs(a).overflowX; if ((o === 'auto' || o === 'scroll') && a.scrollWidth > a.clientWidth + 1 && !a.matches('main')) return true; } return false; };
  const floating = e => { for (let a = e; a && a !== document.body && a.getAttribute('role') !== 'dialog'; a = a.parentElement) if (/sticky|fixed/.test(cs(a).position)) return true; return false; };
  const name = e => (e.closest('article,.card,section,[role=dialog],button,a')?.innerText || e.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 45);
  const add = (kind, e, px) => { const k = kind + name(e); if (seen.has(k)) return; seen.add(k); out.push(`${kind} +${Math.round(px)}px <${e.tagName.toLowerCase()}> „${(e.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 40)}” w: ${name(e)}`); };
  const root = [...document.querySelectorAll('[role=dialog]')].pop() || document.querySelector('main') || document.body;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const e = n.parentElement;
    if (!n.textContent.trim() || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || e.closest('option,select,.sr-only,svg,[role=tooltip]')) continue;
    const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect();
    if (b.width < 2 || b.height < 2) continue;
    let ell = null; for (let a = e; a && a !== root; a = a.parentElement) { if (cs(a).textOverflow === 'ellipsis' && cs(a).overflowX !== 'visible') { ell = a; break; } if (cs(a).webkitLineClamp !== 'none') { ell = a; break; } }
    const right = ell ? Math.min(b.right, ell.getBoundingClientRect().right) : b.right;
    // Widoczna część napisu — do szukania napisów, które na siebie nachodzą.
    if (!floating(e)) {
      const q = ell?.getBoundingClientRect();
      for (const l of r.getClientRects()) if (l.width > 1 && (!q || l.top < q.bottom - 2)) texts.push({ e, l: l.left, r: q ? Math.min(l.right, q.right) : l.right, t: l.top, b: l.bottom });
    }
    // Kwota za „…” albo złamana w środku liczby jest nieczytelna.
    // Skrócony symbol (ETFBM40T…) jest w porządku.
    if (ell && /(^|[^A-Z\d])\d/.test(n.textContent) && ell.scrollWidth > ell.clientWidth + 1 && cs(ell).webkitLineClamp === 'none' && !ell.closest('header')) add('UCIĘTA LICZBA', ell, ell.scrollWidth - ell.clientWidth);
    for (const m of n.textContent.matchAll(/\d[\d\u00a0\u202f.,]*\d/g)) {
      r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
      if (new Set([...r.getClientRects()].filter(q => q.width > 0).map(q => Math.round(q.top))).size > 1) add('ZŁAMANA LICZBA', e, 0);
    }
    if (scrollX(e)) continue;
    if (right > W + 1) { add('EKRAN', e, right - W); continue; }
    if (b.left < -1 && !ell) { add('LEWA', e, -b.left); continue; }
    const box = e.closest('button,article,.card,[role=dialog]');
    if (box && !ell) { const q = box.getBoundingClientRect(); if (b.right > q.right + 1) add('KARTA', e, b.right - q.right); }
    if (!ell) for (let a = e; a && a !== root; a = a.parentElement) { const o = cs(a); if (o.overflowX === 'hidden' || o.overflowX === 'clip') { const q = a.getBoundingClientRect(); if (b.right > q.right + 1.5 && q.width > 0) add('UCIĘTE', e, b.right - q.right); break; } }
  }
  texts.sort((a, b) => a.t - b.t);
  for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length && texts[j].t < texts[i].b; j++) {
    const a = texts[i], b = texts[j], x = Math.min(a.r, b.r) - Math.max(a.l, b.l);
    if (a.e !== b.e && x > 1 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 5) add('NACHODZI', a.e, x);
  }
  // Podpisy osi wykresów: na siebie ani na styk.
  for (const svg of root.querySelectorAll('svg')) {
    const labels = [...svg.querySelectorAll('text')].filter(x => x.checkVisibility()).map(e => ({ e, q: e.getBoundingClientRect() })).filter(x => x.q.width > 1);
    labels.forEach((a, i) => labels.slice(i + 1).forEach(b => {
      if (Math.min(a.q.right, b.q.right) - Math.max(a.q.left, b.q.left) > -3 && Math.min(a.q.bottom, b.q.bottom) - Math.max(a.q.top, b.q.top) > 5) out.push(`WYKRES +0px „${a.e.textContent}” i „${b.e.textContent}”`);
    }));
  }
  for (const e of root.querySelectorAll('.card,article,button,input,select,table,section,ul')) {
    const b = e.getBoundingClientRect(); if (b.width < 2 || !e.checkVisibility() || scrollX(e.parentElement)) continue;
    if (b.right > W + 1) add('PUDŁO', e, b.right - W);
  }
  // Nazwa portfela w liście może mieć „…”, wybór filtra nie.
  const pen = document.createElement('canvas').getContext('2d');
  for (const e of root.querySelectorAll('select')) {
    if (!e.checkVisibility() || !e.selectedOptions[0]) continue;
    const o = cs(e); pen.font = `${o.fontWeight} ${o.fontSize} ${o.fontFamily}`;
    const over = pen.measureText(e.selectedOptions[0].text).width - (e.clientWidth - parseFloat(o.paddingLeft) - parseFloat(o.paddingRight));
    if (over > 1 && !e.selectedOptions[0].text.startsWith('Emerytura')) out.push(`LISTA +${Math.round(over)}px „${e.selectedOptions[0].text}”`);
  }
  return out;
};
