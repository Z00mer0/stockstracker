// Tekst od modelu AI (Markdown w różnej formie) → bloki do wyświetlenia.
// gpt-oss chętnie pisze tabele, <br>, linie „---” i kursywę — wcześniej
// pokazywały się dosłownie, a szerokie tabele były nieczytelne na telefonie.

const cells = line => line.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
const isTableSep = line => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);

export function cleanInline(text) {
  return text
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseAiText(text) {
  const lines = String(text || '').replace(/\r/g, '').replace(/<br\s*\/?>\s*(?=[-*•]\s)/gi, '\n').split('\n');
  const blocks = [];
  let para = [];
  const flush = () => {
    if (para.length) blocks.push({ type: 'p', text: cleanInline(para.join(' ')) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (!t) { flush(); continue; }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) { flush(); continue; }
    const h = t.match(/^#{1,6}\s+(.*)$/) || t.match(/^\*\*([^*]+)\*\*:?$/);
    if (h) { flush(); blocks.push({ type: 'h', text: cleanInline(h[1].replace(/\*\*/g, '')).replace(/:$/, '') }); continue; }
    if (t.startsWith('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      flush();
      const head = cells(t).map(cleanInline);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith('|')) { rows.push(cells(lines[i]).map(cleanInline)); i++; }
      i--;
      blocks.push({ type: 'table', head, rows });
      continue;
    }
    const li = t.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (li) {
      flush();
      // „<br>- …” w jednej linii to kilka punktów.
      for (const part of li[1].split(/<br\s*\/?>\s*[-*•]?\s*/i)) {
        const text = cleanInline(part);
        if (!text) continue;
        const last = blocks[blocks.length - 1];
        if (last?.type === 'ul') last.items.push(text); else blocks.push({ type: 'ul', items: [text] });
      }
      continue;
    }
    para.push(t);
  }
  flush();
  return blocks;
}
