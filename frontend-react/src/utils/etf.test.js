import { describe, expect, it } from 'vitest';
import { etfInfo, etfListing, isEtfGroup } from './etf.js';
import { sectorLabel } from './sectors.js';
import pl from '../translations/pl.js';

const sector = (name, symbol = 'XXXX.DE') => etfInfo(symbol, name, 'ETF')?.sector;

describe('ETF-y: nazwa i sektor', () => {
  it('popularne fundusze bez odpowiedzi ze źródła kursów', () => {
    expect(etfInfo('IUHC.L')).toEqual({ name: 'iShares S&P 500 Health Care (Acc)', sector: 'Healthcare' });
    expect(['EXUS.L', 'NQSE.DE', '2B76.DE', 'CSP1.L', 'IS3N.DE', 'ETFBM40TR.WA', 'VWCE.DE'].map(s => etfInfo(s).sector))
      .toEqual(['ETF:world', 'ETF:usa', 'Technology', 'ETF:usa', 'ETF:em', 'ETF:poland', 'ETF:world']);
  });
  it.each([
    ['iShares MSCI World Health Care Sector UCITS ETF USD (Dist)', 'Healthcare'],
    ['Xtrackers MSCI World Information Technology UCITS ETF 1C', 'Technology'],
    ['Xtrackers MSCI World ex USA UCITS ETF 1C', 'ETF:world'],
    ['Vanguard FTSE Developed Europe UCITS ETF', 'ETF:europe'],
    ['iShares Core Euro Stoxx 50 UCITS ETF', 'ETF:europe'],
    ['iShares MSCI EM Asia UCITS ETF', 'ETF:em'],
    ['Vanguard FTSE Japan UCITS ETF', 'ETF:asia'],
    ['iShares Core S&P 500 UCITS ETF USD (Acc)', 'ETF:usa'],
    ['Invesco S&P 500 Equal Weight UCITS ETF EUR Hedged', 'ETF:usa'],
    ['SPDR Dow Jones Industrial Average ETF Trust', 'ETF:usa'],
    ['Global X NASDAQ 100 Covered Call UCITS ETF', 'ETF:usa'],
    ['Amundi Global Aggregate Bond UCITS ETF', 'ETF:bonds'],
    ['Vanguard FTSE All-World High Dividend Yield UCITS ETF', 'ETF:world'],
    ['iShares Physical Gold ETC', 'ETF:commodities'],
    ['Goldman Sachs ActiveBeta US Large Cap Equity ETF', 'ETF:usa'],
    ['VanEck Gold Miners UCITS ETF', 'Basic Materials'],
    ['WisdomTree Physical Bitcoin', 'ETF:crypto'],
    ['iShares Global Water UCITS ETF', 'Utilities'],
    ['Jakiś Fundusz UCITS ETF', 'ETF:other'],
  ])('%s → %s', (name, want) => expect(sector(name)).toBe(want));
  // Prawdziwe nazwy ze źródła kursów (29.12.2026); symbol spoza listy, bez podanego rodzaju.
  it.each([
    ['iShsV-S&P 500 He.Ca.Sec.U.ETF R', 'Healthcare'], ['iShsV-S&P 500 Inf.Te.Sec.U.ETFR', 'Technology'], ['iShsV-S&P 500 Finl Sec.U.ETF  R', 'Financial Services'],
    ['iShsV-S&P 500 Energ.Sect.U.ETFR', 'Energy'], ['iShsV-S&P 500 Con.Dis.Se.U.ETFR', 'Consumer Cyclical'], ['iShsV-S&P 500 Con.Sta.Se.U.ETFR', 'Consumer Defensive'],
    ['iShsV-S&P 500 Ind.Sector.U.ETFR', 'Industrials'], ['iShsV-S&P 500 Ut.Sector U.ETF R', 'Utilities'], ['iShsV-S&P 500 Mat.Sector.U.ETFR', 'Basic Materials'],
    ['iShs V-S&P 500 Commun.S.UC.ETFR', 'Communication Services'], ['iShsII-Gl.Clean Ener.Tra.U.ETFR', 'Energy'], ['VanEck ETFs-Uran.Nuclear Tech.R', 'Energy'],
    ['iShsV-MSCI All Cnt.Wld UC.ETF R', 'ETF:world'], ['iShsIII-MSCI Wld Sm.Ca.UCI.ETFR', 'ETF:world'], ['Vang.FTSE A.-Wo.Hi.Di.Yi.U.ETFR', 'ETF:world'],
    ['iShs-iShs Cor.SP500 UCIT.ETF BR', 'ETF:usa'], ['Vanguard FTSE Dev.Europe U.ETFR', 'ETF:europe'], ['Invesco Physical Markets PLC  O', 'ETF:commodities'],
  ])('nazwa z Xetry: %s → %s', (name, want) => expect(etfInfo('ZZZZ.DE', name, name.includes('ETFs-') ? 'ETF' : null)?.sector).toBe(want));
  it('ETF z GPW spoza listy — po kodzie', () => {
    expect(etfInfo('ETFBTCPL.WA').sector).toBe('ETF:crypto');
    expect(etfInfo('ETFNOWY.WA').sector).toBe('ETF:other');
  });
  it('spółka to nie ETF', () => {
    expect(etfInfo('AAPL', 'Apple Inc.', 'EQUITY')).toBeNull();
    expect(etfInfo('GS', 'The Goldman Sachs Group, Inc.')).toBeNull();
    expect(etfInfo('XYZ.L', 'World Gold plc', 'EQUITY')).toBeNull();
    expect(etfInfo('NFLX', 'Netflix, Inc.')).toBeNull();
    expect(etfInfo(undefined)).toBeNull();
  });
  it('ticker bez giełdy → notowanie w walucie transakcji', () => {
    expect(etfListing('VUSA', 'EUR')).toBe('VUSA.DE');
    expect(etfListing('vusa', 'GBP')).toBe('VUSA.L');
    expect(etfListing('AAPL', 'USD')).toBeNull();
    expect(etfListing('SMH', 'USD')).toBeNull();        // fundusz z USA o tym samym tickerze
    expect(etfListing('VWCE.DE', 'EUR')).toBeNull();
  });
  it('każda grupa ma polską nazwę', () => {
    for (const s of ['world', 'usa', 'em', 'europe', 'poland', 'asia', 'bonds', 'commodities', 'crypto', 'other']) {
      expect(isEtfGroup(`ETF:${s}`)).toBe(true);
      expect(sectorLabel(`ETF:${s}`, k => pl[k])).toMatch(/ETF/);
    }
  });
});
