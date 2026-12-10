import { Fragment } from 'react';
import { parseAiText } from '../../utils/aiText.js';

// Pogrubienie (**…**) i kursywa (*…*) w tekście od AI.
function Inline({ text }) {
  return text.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g).map((part, i) => {
    if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={i} className="font-semibold text-fg">{part.slice(2, -2)}</strong>;
    if (/^\*[^*]+\*$/.test(part)) return <em key={i}>{part.slice(1, -1)}</em>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

// Tekst od AI do czytania na telefonie: sekcje z wyraźnymi nagłówkami, punkty
// z wcięciem, tabele jako lista wierszy (pierwsza kolumna = tytuł, reszta
// „nagłówek: wartość”) — szeroka tabela nie mieści się na 390 px.
export default function AiText({ text }) {
  const blocks = parseAiText(text);
  return (
    <div className="space-y-2.5 text-[13px] leading-relaxed text-dim">
      {blocks.map((b, i) => {
        if (b.type === 'h') {
          return <h3 key={i} className="!mt-5 border-l-2 border-accent pl-2.5 text-[12px] font-bold uppercase tracking-wide text-fg first:!mt-0">{b.text.replace(/\*/g, '')}</h3>;
        }
        if (b.type === 'ul') {
          return (
            <ul key={i} className="space-y-1.5">
              {b.items.map((it, j) => (
                <li key={j} className="relative pl-4 before:absolute before:left-1 before:top-[0.6em] before:h-1.5 before:w-1.5 before:rounded-full before:bg-faint">
                  <Inline text={it} />
                </li>
              ))}
            </ul>
          );
        }
        if (b.type === 'table') {
          return (
            <div key={i} className="divide-y divide-line overflow-hidden rounded-card-sm border border-line">
              {b.rows.map((row, j) => (
                <div key={j} className="px-3 py-2">
                  <div className="font-semibold text-fg"><Inline text={row[0] || ''} /></div>
                  <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px]">
                    {row.slice(1).map((c, k) => c && c !== '–' && c !== '-' && (
                      <span key={k}><span className="text-faint">{b.head[k + 1]}: </span><Inline text={c} /></span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          );
        }
        return <p key={i}><Inline text={b.text} /></p>;
      })}
    </div>
  );
}
