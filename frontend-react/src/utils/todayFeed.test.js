import { describe, expect, it } from 'vitest';
import { buildFeed, dayContributions, moveReason, visit } from './todayFeed.js';

const NOW = Date.parse('2026-12-29T18:00:00Z');      // wtorek, 19:00 w Warszawie
const news = (symbol, publishedAt, sentiment, summary = 'Coś się stało') => ({ symbol, publishedAt, sentiment, summary, title: 't', source: 'Reuters', url: `https://x/${symbol}/${publishedAt}` });

describe('dayContributions', () => {
  it('sumuje spółkę z kilku portfeli, pomija sprzedane i bez notowania z dziś', () => {
    const rows = dayContributions([
      { symbol: 'PKO.WA', qty: 1, valuePLN: 110, dailyChg: 10 }, { symbol: 'PKO.WA', qty: 2, valuePLN: 220, dailyChg: 10 },
      { symbol: 'CDR.WA', qty: 1, valuePLN: 90, dailyChg: -10 }, { symbol: 'ALE.WA', qty: 1, valuePLN: 50, dailyChg: null },
      { symbol: 'KGH.WA', qty: 0, valuePLN: 0, dailyChg: 5 },
    ]);
    expect(rows.map(r => [r.symbol, Math.round(r.pln)])).toEqual([['PKO.WA', 30], ['CDR.WA', -10]]);
  });
});

describe('buildFeed', () => {
  it('jedna lista od najnowszych, bez powtórzonych raportów i bez starszych niż tydzień', () => {
    const feed = buildFeed({
      reports: [{ symbol: 'PKO.WA', at: '2026-12-29T10:00:00+01:00', text: 'Raport', url: 'https://gpw/1' }],
      news: [
        { ...news('PKO.WA', '2026-12-29T09:00:00+00:00'), source: 'ESPI', url: 'https://gpw/1' },
        { ...news('PKO.WA', '2026-12-27T09:00:00+00:00'), source: 'ESPI', url: 'https://gpw/2' },
        news('AAPL', '2026-12-29T15:00:00+00:00'), news('AAPL', '2026-12-20T15:00:00+00:00'),
      ],
      analysts: [{ symbol: 'NVDA', at: '2026-12-28T15:00:00+00:00', text: 'x' }],
      alerts: [{ id: 'q', symbol: 'CDR.WA', at: '2026-12-29T16:00:00+00:00', text: 'y' }],
    }, NOW);
    expect(feed.map(i => `${i.kind} ${i.symbol}`)).toEqual(['alert CDR.WA', 'news AAPL', 'report PKO.WA', 'analyst NVDA', 'report PKO.WA']);
  });
});

describe('moveReason', () => {
  const pick = (move, list, now = NOW) => moveReason(move, buildFeed({ news: list }, now), now);
  it('wiadomość zgodna z ruchem jest możliwym powodem, neutralna tylko informacją', () => {
    const list = [news('AAPL', '2026-12-29T15:00:00Z', 'neutral', 'zebranie'), news('AAPL', '2026-12-29T12:00:00Z', 'positive', 'dobre wyniki')];
    expect(pick({ symbol: 'AAPL', pct: 4 }, list)).toMatchObject({ text: 'dobre wyniki', likely: true });
    expect(pick({ symbol: 'AAPL', pct: -4 }, list)).toMatchObject({ text: 'zebranie', likely: false });
  });
  it('nie podaje wiadomości przeciwnej do ruchu, o innej spółce ani sprzed poprzedniego zamknięcia', () => {
    expect(pick({ symbol: 'AAPL', pct: -4 }, [news('AAPL', '2026-12-29T12:00:00Z', 'positive')])).toBeNull();
    expect(pick({ symbol: 'MSFT', pct: 4 }, [news('AAPL', '2026-12-29T12:00:00Z', 'positive')])).toBeNull();
    expect(pick({ symbol: 'AAPL', pct: 4 }, [news('AAPL', '2026-12-28T15:00:00Z', 'positive')])).toBeNull();
    expect(pick({ symbol: 'AAPL', pct: 4 }, [news('AAPL', '2026-12-28T17:00:00Z', 'positive')])).not.toBeNull();
  });
  it('w poniedziałek liczy się cały weekend', () => {
    const monday = Date.parse('2026-12-21T10:00:00Z');
    expect(pick({ symbol: 'AAPL', pct: 4 }, [news('AAPL', '2026-12-18T20:00:00Z', 'positive')], monday)).not.toBeNull();
  });
});

describe('visit', () => {
  it('pierwsza wizyta, powrót po chwili i następnego dnia', () => {
    expect(visit(null, 1000)).toEqual({ last: 1000, prev: null });
    expect(visit({ last: NOW - 60000, prev: 5 }, NOW)).toEqual({ last: NOW, prev: 5 });
    expect(visit({ last: NOW - 86400000, prev: 5 }, NOW)).toEqual({ last: NOW, prev: NOW - 86400000 });
  });
});
