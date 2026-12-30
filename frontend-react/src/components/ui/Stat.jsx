import { cx } from './cx.js';
import Badge from './Badge.jsx';

// Kafelek z liczbą: etykieta, wartość, zmiana, podpis. Klikalny, gdy ma
// onClick (wtedy to <button> — dostępny z klawiatury).
//   hero      — wyróżniony kafelek (delikatny gradient akcentu)
//   spark     — mały wykres obok wartości; na telefonie ukryty, bo w
//               kafelku szerokim na 170 px zasłaniał podpis
//   blur      — tryb prywatności: rozmywa kwotę i zmianę
//   blurHint  — tryb prywatności: rozmywa też podpis (gdy są w nim kwoty)
//   hintTone  — 'warn' dla podpisów-ostrzeżeń (np. nieaktualny kurs walut)
//   footer    — dodatkowa linia na dole
//   action    — przycisk w rogu zamiast ikony (np. „i” z wyjaśnieniem)
//   extra     — drugi znacznik obok zmiany (np. stopa roczna przy zysku)
export default function Stat({
  label, value, delta, deltaTone = 'neutral', extra, hint, hintTone, icon: Icon,
  tone, spark, hero = false, blur = false, blurHint = false, onClick, className, footer, action,
}) {
  const Tag = onClick ? 'button' : 'div';
  // Długa kwota w wąskim kafelku łamała się w środku liczby: czcionka maleje do jego szerokości.
  const fit = typeof value === 'string' && value.length > 6 ? { fontSize: `clamp(12px, ${Math.floor(165 / value.length)}cqi, var(--stat-size))` } : undefined;
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cx(
        'flex min-w-0 flex-col gap-2 rounded-card border p-4 text-left shadow-card',
        hero
          ? 'border-[color-mix(in_oklab,var(--accent),transparent_65%)] bg-[linear-gradient(160deg,color-mix(in_oklab,var(--accent),transparent_90%),var(--panel)_60%)]'
          : 'border-line bg-panel',
        onClick && 'transition hover:border-line-strong hover:brightness-[1.04]',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-label font-semibold uppercase text-faint">{label}</span>
        {/* Sama ikona, bez ramki — cztery obramowane kwadraty w rzędzie
            odciągały wzrok od liczb. */}
        {action ?? (Icon && <Icon size={15} aria-hidden className="shrink-0 text-faint" />)}
      </div>
      <div className="flex items-end justify-between gap-3 [--stat-size:21px] [container-type:inline-size] sm:[--stat-size:var(--fs-kpi)]">
        <div style={fit} className={cx('min-w-0 max-w-full break-words text-[21px]', spark && 'shrink-0', 'font-semibold leading-tight tracking-tight sm:text-kpi', tone === 'up' ? 'text-up' : tone === 'down' ? 'text-down' : tone === 'warn' ? 'text-warn' : 'text-fg', blur && 'privacy-blur')}>
          {value}
        </div>
        {/* W wąskim kafelku ustępuje wykresik, a nie kwota. */}
        {spark && <div className="mb-1 hidden min-w-0 justify-end overflow-hidden sm:flex">{spark}</div>}
      </div>
      {(delta != null || extra || hint) && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-dim">
          {delta != null && <Badge tone={deltaTone} className={blur ? 'privacy-blur' : undefined}>{delta}</Badge>}
          {extra}
          {hint && <span className={cx('min-w-0', hintTone === 'warn' && 'text-warn', blurHint && 'privacy-blur')}>{hint}</span>}
        </div>
      )}
      {footer}
    </Tag>
  );
}
