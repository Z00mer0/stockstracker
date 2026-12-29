import { describe, it, expect } from 'vitest';
import { anySessionOpen, easterSunday, holidays, isTradingDay, marketOf, isTodaysSession, isQuoteStale, isEarlyClose, sessionNotice } from './marketCalendar.js';

describe('marketCalendar', () => {
  it('Wielkanoc', () => {
    expect(easterSunday(2024).toISOString().slice(0, 10)).toBe('2024-03-31');
    expect(easterSunday(2025).toISOString().slice(0, 10)).toBe('2025-04-20');
    expect(easterSunday(2026).toISOString().slice(0, 10)).toBe('2026-04-05');
  });

  it('GPW 2026: Wielki Piątek, Boże Ciało, Wigilia i Sylwester zamknięte', () => {
    const h = holidays(2026, 'GPW');
    for (const d of ['2026-01-01', '2026-01-06', '2026-04-03', '2026-04-06', '2026-05-01', '2026-06-04', '2026-11-11', '2026-12-24', '2026-12-31']) {
      expect(h.has(d)).toBe(true);
    }
    expect(isTradingDay('2026-04-07', 'GPW')).toBe(true);
    expect(isTradingDay('2026-10-24', 'GPW')).toBe(false);   // sobota
  });

  it('NYSE: święta ruchome i przesunięte', () => {
    const h = holidays(2026, 'NYSE');
    for (const d of ['2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25']) {
      expect(h.has(d)).toBe(true);
    }
    // 2022: Nowy Rok w sobotę — 31.12.2021 normalny dzień sesyjny
    expect(holidays(2022, 'NYSE').has('2021-12-31')).toBe(false);
    expect(isTradingDay('2021-12-31', 'NYSE')).toBe(true);
    expect(isTradingDay('2026-11-11', 'NYSE')).toBe(true);
  });

  // Listy ogłoszone przez londyńską giełdę.
  it('LSE 2025–2027', () => {
    expect([...holidays(2025, 'LSE')]).toEqual(['2025-01-01', '2025-04-18', '2025-04-21', '2025-05-05', '2025-05-26', '2025-08-25', '2025-12-25', '2025-12-26']);
    expect([...holidays(2026, 'LSE')]).toEqual(['2026-01-01', '2026-04-03', '2026-04-06', '2026-05-04', '2026-05-25', '2026-08-31', '2026-12-25', '2026-12-28']);
    expect([...holidays(2027, 'LSE')]).toEqual(['2027-01-01', '2027-03-26', '2027-03-29', '2027-05-03', '2027-05-31', '2027-08-30', '2027-12-27', '2027-12-28']);
    expect([...holidays(2022, 'LSE')].slice(-2)).toEqual(['2022-12-26', '2022-12-27']);
  });

  it('giełda spółki', () => {
    expect(marketOf('PKO.WA', 'PLN')).toBe('GPW');
    expect(marketOf('AAPL', 'USD')).toBe('NYSE');
    expect(marketOf('SAP.DE', 'EUR')).toBeNull();
  });

  it('notowanie z dzisiejszej sesji w strefie giełdy', () => {
    const now = new Date('2026-10-26T07:00:00Z');                  // pon. 8:00 w Warszawie, przed otwarciem
    const friday = Date.parse('2026-10-23T15:00:00Z') / 1000;
    expect(isTodaysSession(friday, 'Europe/Warsaw', now)).toBe(false);
    expect(isTodaysSession(Date.parse('2026-10-26T06:30:00Z') / 1000, 'Europe/Warsaw', now)).toBe(true);
    // 23:30 ET w niedzielę to już poniedziałek w Warszawie, ale nie w Nowym Jorku
    expect(isTodaysSession(friday, 'America/New_York', new Date('2026-10-26T03:30:00Z'))).toBe(false);
  });

  it('dni bez sesji: dziś i jutro', () => {
    const [today, tomorrow, ...rest] = sessionNotice('2026-12-24');
    expect(today).toMatchObject({ date: '2026-12-24', tomorrow: false, gpw: false, us: true, early: true, nextGpw: '2026-12-28' });
    expect(tomorrow).toMatchObject({ date: '2026-12-25', tomorrow: true, gpw: false, us: false, nextGpw: '2026-12-28', nextUs: '2026-12-28' });
    expect(rest).toEqual([]);
    expect(sessionNotice('2026-12-25')).toHaveLength(1);              // jutro sobota — zwykły weekend
    expect(sessionNotice('2026-12-21')).toEqual([]);
    expect(sessionNotice('2027-01-05')).toMatchObject([{ date: '2027-01-06', tomorrow: true, gpw: false, us: true, early: false }]);
  });

  it('czy trwa sesja którejś z giełd tych spółek', () => {
    const at = (iso, ...symbols) => anySessionOpen(symbols, new Date(iso));
    expect(at('2026-12-28T10:00:00Z', 'PKO.WA', 'AAPL')).toBe(true);        // 11:00: GPW
    expect(at('2026-12-28T10:00:00Z', 'AAPL')).toBe(false);
    expect(at('2026-12-28T15:00:00Z', 'AAPL')).toBe(true);                  // 10:00 w Nowym Jorku
    expect(at('2026-12-28T21:10:00Z', 'AAPL')).toBe(true);                  // 10 minut po zamknięciu: opóźnione notowania
    expect(at('2026-12-28T21:30:00Z', 'AAPL', 'PKO.WA', 'ASML.AS')).toBe(false);
    expect(at('2026-12-24T18:30:00Z', 'AAPL')).toBe(false);                 // Wigilia: sesja do 13:00
    expect(at('2026-12-28T16:20:00Z', 'ASML.AS')).toBe(true);
    expect(at('2026-12-26T12:00:00Z', 'AAPL', 'PKO.WA', 'ASML.AS')).toBe(false);
  });

  it('krótsze sesje w USA', () => {
    expect(['2026-11-27', '2026-12-24', '2025-07-03'].every(isEarlyClose)).toBe(true);
    expect(['2026-07-03', '2027-12-24', '2026-12-23', '2026-11-26'].some(isEarlyClose)).toBe(false);
  });

  it('notowanie sprzed ponad 10 dni', () => {
    const now = Date.parse('2026-11-02T12:00:00Z');
    expect(isQuoteStale(Date.parse('2026-10-30T15:00:00Z') / 1000, now)).toBe(false);   // piątek → poniedziałek
    expect(isQuoteStale(Date.parse('2026-10-20T15:00:00Z') / 1000, now)).toBe(true);
    expect(isQuoteStale(null, now)).toBe(false);
  });
});
