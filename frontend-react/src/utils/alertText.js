import { formatNumber } from './format.js';

// Warunek alertu słowami (Alerty, Dziś).
export function alertCondition(a, t) {
  if (a.kind === 'dailyChange') return `${a.type === 'above' ? '↑' : '↓'} ${a.targetPercent}% ${t('alerts_today')}`;
  if (a.kind === 'fromCost') return `${a.type === 'above' ? '↑ +' : '↓ −'}${a.targetPercent}% ${t('alerts_from_cost')}`;
  if (a.kind === 'week52') return a.type === 'above' ? `52W ↑ (${t('alert_new_high')})` : `52W ↓ (${t('alert_new_low')})`;
  return `${a.type === 'above' ? `↑ ${t('alerts_above')}` : `↓ ${t('alerts_below')}`} ${a.targetPrice != null ? formatNumber(a.targetPrice, 2) : ''}`;
}
