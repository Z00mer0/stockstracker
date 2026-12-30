// Przyciski okresów: klucze są polskie („1T”, „1R”) i tak są zapisywane; po angielsku zmienia się tylko podpis.
const EN = { '1T': '1W', '1R': '1Y' };
export const periodOptions = (keys, locale) => keys.map(value => ({ value, label: locale === 'pl-PL' ? value : EN[value] ?? value }));
