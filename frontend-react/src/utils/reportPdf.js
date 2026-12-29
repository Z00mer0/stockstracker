// Raport PDF: opis dokumentu dla pdfmake z gotowych liczb. Czysta funkcja —
// zbieranie danych jest w components/PdfReportModal.jsx.
const C = { text: '#111827', dim: '#5b6475', line: '#e2e6ee', panel: '#f5f6fa', accent: '#4f46e5', up: '#047857', down: '#c81e1e' };
const PAGE_W = 515;   // A4 minus marginesy 40

const tone = v => (v == null || v === 0 ? C.text : v > 0 ? C.up : C.down);

// Wykres wartości i kapitału jako SVG (wektor, ostry w druku).
export function chartSvg(points, w = PAGE_W, h = 150) {
  const vals = points.flatMap(p => [p.value, p.capital]).filter(v => v != null);
  const min = Math.min(...vals), max = Math.max(...vals), span = max - min || 1;
  const x = i => (i / Math.max(1, points.length - 1)) * w;
  const y = v => h - 6 - ((v - min) / span) * (h - 12);
  const path = key => points.map((p, i) => (p[key] == null ? null : `${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`)).filter(Boolean).join(' L');
  const line = path('value'), capital = path('capital');
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`
    + [0, 0.5, 1].map(f => `<path d="M0,${(6 + f * (h - 12)).toFixed(1)} L${w},${(6 + f * (h - 12)).toFixed(1)}" stroke="${C.line}" stroke-width="0.7" fill="none"/>`).join('')
    + `<path d="M${line} L${w},${h} L0,${h} Z" fill="${C.accent}" fill-opacity="0.08"/>`
    + (capital ? `<path d="M${capital}" stroke="${C.dim}" stroke-width="1" stroke-dasharray="4 3" fill="none"/>` : '')
    + `<path d="M${line}" stroke="${C.accent}" stroke-width="1.8" fill="none"/></svg>`;
}

const layout = {
  hLineWidth: (i, node) => (i === 0 || i === node.table.body.length ? 0 : 0.5),
  vLineWidth: () => 0,
  hLineColor: () => C.line,
  paddingTop: () => 5, paddingBottom: () => 5, paddingLeft: () => 4, paddingRight: () => 4,
};
const right = (text, extra) => ({ text, alignment: 'right', ...extra });

// leftCols — ile pierwszych kolumn wyrównać do lewej.
function table(headers, rows, widths, leftCols = 1) {
  return {
    layout,
    table: {
      headerRows: 1, widths, dontBreakRows: true,
      body: [headers.map((h, i) => ({ text: h, style: 'th', alignment: i < leftCols ? 'left' : 'right' })), ...rows],
    },
  };
}

function kpis(items) {
  return {
    layout: { hLineWidth: () => 0, vLineWidth: () => 0, fillColor: () => C.panel, paddingTop: () => 9, paddingBottom: () => 9, paddingLeft: () => 11, paddingRight: () => 6 },
    table: {
      widths: items.map(() => '*'),
      body: [items.map(i => ({ stack: [{ text: i.label, style: 'label' }, { text: i.value, style: 'kpi', color: i.color ?? C.text }, ...(i.hint ? [{ text: i.hint, style: 'small' }] : [])] }))],
    },
  };
}

// d — dane: { title, preparedFor, logo, portfolioName, periodLabel, range, generated,
//   report, bench, risk, history, months, positions, groups, outsideNote, transactions }
// Składniki portfela są dzisiejsze (nie z końca okresu) — nagłówek podaje datę.
// f — formatery { money, pct, num, date }; hideAmounts — tylko procenty.
export function buildReportDoc(d, { t, f, hideAmounts = false }) {
  const amount = (v, sign) => (v == null ? '—' : f.money(v, sign));
  const qty = v => f.num(v, v % 1 === 0 ? 0 : 4);
  const { report } = d;
  const content = [];
  const section = (key, node) => content.push({ text: t(key).replace('{date}', d.generated), style: 'h2' }, node);

  content.push({
    columns: [
      { width: '*', stack: [
        { text: d.title, style: 'h1' },
        { text: [d.portfolioName, d.periodLabel].filter(Boolean).join(' · '), style: 'lead' },
        ...(d.preparedFor ? [{ text: `${t('pdf_for')} ${d.preparedFor}`, style: 'small' }] : []),
        { text: `${d.range} · ${t('pdf_generated')} ${d.generated}`, style: 'small' },
      ] },
      ...(d.logo ? [{ width: 120, image: d.logo, fit: [120, 48], alignment: 'right' }] : []),
    ],
    margin: [0, 0, 0, 16],
  });

  content.push(kpis([
    { label: t('pdf_return'), value: f.pct(report.pct), color: tone(report.pct) },
    ...(hideAmounts ? [] : [
      { label: t('report_result'), value: amount(report.result, true), color: tone(report.result) },
      { label: t('report_end_value'), value: amount(report.endValue), hint: `${t('report_start')}: ${amount(report.startValue)}` },
      { label: t('report_flows'), value: report.net ? amount(report.flows, true) : '—' },
    ]),
  ]));
  if (!hideAmounts) {
    content.push({
      text: [`${t('report_dividends')}: ${amount(report.dividends)}`, `${t('report_realized')}: ${amount(report.realized, true)}`,
        t('report_activity_line').replace('{buys}', report.buys).replace('{sells}', report.sells).replace('{fees}', amount(report.fees))].join('  ·  '),
      style: 'small', margin: [0, 7, 0, 0],
    });
  }

  if (d.history.length >= 2) {
    section('pdf_chart', { svg: chartSvg(d.history), width: PAGE_W });
    content.push({
      columns: [
        { text: f.date(d.history[0].date), style: 'small' },
        { text: `${t('legend_portfolio_value')} — ${t('legend_invested')} - - -`, style: 'small', alignment: 'center' },
        { text: f.date(d.history.at(-1).date), style: 'small', alignment: 'right' },
      ],
      margin: [0, 4, 0, 0],
    });
  }

  section('pdf_compare', {
    columnGap: 18,
    columns: [
      table([t('report_vs_market'), t('pdf_return')], [
        [t('report_portfolio'), report.pct], [`WIG20 ${t('bench_tr_short')}`, d.bench.wig20], [`S&P 500 ${t('bench_tr_short')}`, d.bench.sp500],
      ].map(([name, v]) => [name, right(f.pct(v), { color: tone(v), bold: true })]), ['*', 'auto']),
      table([t('risk_section'), ''], [
        [t('volatility_label'), right(d.risk.vol == null ? '—' : f.pct(d.risk.vol, false))],
        [t('max_drawdown_label'), right(d.risk.mdd == null ? '—' : f.pct(-d.risk.mdd))],
        [t('sharpe_label'), right(d.risk.sharpe == null ? '—' : f.num(d.risk.sharpe, 2))],
      ], ['*', 'auto']),
    ],
  });

  if (d.months.length > 1) {
    section('pdf_months', table(
      [t('report_kind_month'), t('pdf_return'), ...(hideAmounts ? [] : [t('report_result'), t('report_end_value')])],
      d.months.map(m => [m.label, right(f.pct(m.pct), { color: tone(m.pct) }), ...(hideAmounts ? [] : [right(amount(m.result, true), { color: tone(m.result) }), right(amount(m.value))])]),
      ['*', 75, ...(hideAmounts ? [] : [85, 90])],
    ));
  }

  if (d.positions.length) {
    section('pdf_positions', table(
      [t('col_symbol'), ...(hideAmounts ? [] : [t('col_qty')]), t('price_label'), ...(hideAmounts ? [] : [t('col_value')]), t('col_share'), t('col_pl_pct_short')],
      d.positions.map(p => [
        { stack: [{ text: p.symbol, bold: true }, ...(p.name && p.name !== p.symbol ? [{ text: p.name, style: 'small' }] : [])] },
        ...(hideAmounts ? [] : [right(p.cash ? '—' : qty(p.qty))]),
        right(p.price == null ? '—' : `${f.num(p.price, 2)} ${p.currency}`),
        ...(hideAmounts ? [] : [right(amount(p.value))]),
        right(f.pct(p.share, false)),
        right(p.gainPct == null ? '—' : f.pct(p.gainPct), { color: tone(p.gainPct) }),
      ]),
      ['*', ...(hideAmounts ? [] : [55]), 75, ...(hideAmounts ? [] : [75]), 45, 65],
    ));
    if (d.outsideNote) content.push({ text: t('pdf_outside_note'), style: 'small', margin: [0, 6, 0, 0] });
    section('pdf_allocation', {
      columnGap: 18,
      columns: d.groups.map(g => table([t(g.title), t('col_share')], g.rows.map(r => [r.name, right(f.pct(r.share, false))]), ['*', 'auto'])),
    });
  }

  if (d.transactions.length) {
    section('pdf_transactions', table(
      [t('col_date'), t('col_type'), t('col_symbol'), ...(hideAmounts ? [] : [t('col_qty')]), t('price_label'), ...(hideAmounts ? [] : [t('col_value')])],
      d.transactions.map(x => [
        f.date(x.date), x.type, { text: x.symbol || '—', bold: true },
        ...(hideAmounts ? [] : [right(x.trade ? qty(x.qty) : '—')]),
        right(x.trade ? `${f.num(x.price, 2)} ${x.currency}` : '—'),
        ...(hideAmounts ? [] : [right(x.amount == null ? '—' : `${f.num(x.amount, 2)} ${x.currency}`)]),
      ]),
      [70, 70, '*', ...(hideAmounts ? [] : [60]), 80, ...(hideAmounts ? [] : [95])],
      3,
    ));
  }

  content.push({ text: t('pdf_disclaimer'), style: 'small', margin: [0, 18, 0, 0] });

  return {
    pageSize: 'A4',
    pageMargins: [40, 40, 40, 46],
    info: { title: `${d.title} — ${d.periodLabel}` },
    content,
    footer: (page, pages) => ({
      margin: [40, 14, 40, 0], columns: [{ text: `${d.title} · ${d.periodLabel}`, style: 'small' }, { text: `${page} / ${pages}`, style: 'small', alignment: 'right' }],
    }),
    // Nagłówek sekcji nie zostaje sam na dole strony.
    pageBreakBefore: node => node.style === 'h2' && node.startPosition?.top > 700,
    defaultStyle: { fontSize: 9, color: C.text, lineHeight: 1.15 },
    styles: {
      h1: { fontSize: 20, bold: true },
      h2: { fontSize: 12, bold: true, margin: [0, 18, 0, 7] },
      lead: { fontSize: 11, color: C.dim, margin: [0, 3, 0, 5] },
      kpi: { fontSize: 14, bold: true, margin: [0, 2, 0, 1] },
      label: { fontSize: 8, color: C.dim },
      small: { fontSize: 8, color: C.dim },
      th: { fontSize: 8, color: C.dim, bold: true },
    },
  };
}
