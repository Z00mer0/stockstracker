import { describe, expect, it } from 'vitest';
import { applyImport, changedSinceImport, openingBuys, planImport, suggestApply, undoPoint } from './importApply.js';
import { revertTransaction, positionMismatches } from './ledger.js';
import { simulate } from './rebuildHistory.js';
import { dedupeAgainstExisting } from './brokerDedupe.js';

let n = 0;
const tx = (type, symbol, qty, price, date, x = {}) => ({ id: `t${++n}`, type, symbol, qty, price, currency: 'PLN', date, ...x });
const cash = (amount, date, x) => tx('CASH', '', null, amount, date, x);
const short = h => h.map(x => [x.symbol, +x.qty.toFixed(6), +x.avgPrice.toFixed(4)]);
const rates = { USD: 4, EUR: 4.5 };
const rate = c => rates[c] ?? 1;

describe('applyImport', () => {
  it('wpłata, zakupy z prowizją, sprzedaż, dywidenda po podatku', () => {
    const r = applyImport({}, [
      cash(10000, '2024-01-02'), tx('BUY', 'PKO.WA', 100, 40, '2024-01-03', { fee: 10 }), tx('BUY', 'PKO.WA', 50, 46, '2024-02-01'),
      tx('SELL', 'PKO.WA', 30, 50, '2024-03-01', { fee: 5 }), tx('DIV', 'PKO.WA', 120, 2, '2024-04-01', { tax: 45.6 }),
    ]);
    // średnia: (4000 + 10 + 2300) / 150
    expect(short(r.holdings)).toEqual([['PKO.WA', 120, 42.0667]]);
    expect(r.cash.PLN).toBeCloseTo(10000 - 4010 - 2300 + 1495 + 194.4, 6);
    expect(r.short).toEqual([]);
    expect(r.deposits).toEqual({});
  });

  it('wpłata zapisana w pliku pod zakupem z tego samego dnia: gotówka co do grosza', () => {
    const r = applyImport({}, [tx('BUY', 'PKO.WA', 10, 100, '2024-01-02'), cash(1500, '2024-01-02')]);
    expect(r.cash).toEqual({ PLN: 500 });
    expect(r.deposits).toEqual({});
  });

  it('plik bez wpłat: brakująca kwota to wpłata, gotówka nie schodzi poniżej zera', () => {
    const r = applyImport({}, [tx('BUY', 'PKO.WA', 10, 100, '2024-01-02'), tx('SELL', 'PKO.WA', 4, 120, '2024-02-02'), tx('BUY', 'PZU.WA', 5, 60, '2024-03-02')]);
    expect(r.cash.PLN).toBeCloseTo(480 - 300, 6);
    expect(r.deposits).toEqual({ PLN: 1000 });
  });

  it('zakup w dolarach z rachunku w złotych zdejmuje złotówki po kursie z dnia', () => {
    const r = applyImport({}, [cash(5000, '2024-01-02'), tx('BUY', 'AAPL', 5, 200, '2024-01-03', { currency: 'USD' })], c => (c === 'USD' ? 3.9 : 1));
    expect(r.cash).toEqual({ PLN: 5000 - 3900 });
    expect(r.converted).toBe(true);
    // usunięcie transakcji oddaje złotówki, nie dolary
    const back = revertTransaction(r, r.txs[1], r.txs);
    expect(back.cash.PLN).toBeCloseTo(5000, 6);
    expect(back.cash.USD ?? 0).toBeCloseTo(0, 6);
    expect(back.holdings).toEqual([]);
  });

  it('sprzedaż akcji kupionych przed okresem z pliku nie przerywa importu', () => {
    const r = applyImport({}, [tx('SELL', 'CDR.WA', 20, 150, '2024-01-02'), tx('BUY', 'CDR.WA', 5, 140, '2024-02-02'), tx('SELL', 'PKO.WA', 10, 40, '2024-02-03'), tx('BUY', 'PKO.WA', 4, 38, '2024-01-15')]);
    expect(short(r.holdings)).toEqual([['CDR.WA', 5, 140]]);
    expect(r.short).toEqual([{ symbol: 'CDR.WA', qty: 20 }, { symbol: 'PKO.WA', qty: 6 }]);
  });

  it('sprzedaż stojąca w pliku przed zakupem z tego samego dnia', () => {
    const r = applyImport({}, [tx('SELL', 'PKO.WA', 10, 41, '2024-01-02'), tx('BUY', 'PKO.WA', 10, 40, '2024-01-02')]);
    expect([r.holdings, r.short]).toEqual([[], []]);
  });

  it('split z historii, ta sama spółka pod innym zapisem, ING z GPW i z USA osobno', () => {
    const r = applyImport({}, [
      tx('BUY', 'NVDA', 10, 1000, '2024-01-02', { currency: 'USD' }), { ...tx('SPLIT', 'NVDA', null, null, '2024-06-10'), ratio: 10 }, tx('SELL', 'NVDA', 40, 120, '2024-07-01', { currency: 'USD' }),
      tx('BUY', 'PKO.PL', 1, 40, '2024-01-02'), tx('BUY', 'PKO.WA', 1, 50, '2024-01-03'),
      tx('BUY', 'ING.WA', 1, 200, '2024-01-02'), tx('BUY', 'ING', 2, 15, '2024-01-03', { currency: 'USD' }),
    ]);
    expect(short(r.holdings)).toEqual([['NVDA', 60, 100], ['PKO.PL', 2, 45], ['ING.WA', 1, 200], ['ING', 2, 15]]);
  });

  it('usunięcie każdej transakcji po kolei wraca do pustego portfela', () => {
    const r = applyImport({}, [
      cash(4000, '2024-01-02'), tx('BUY', 'AAPL', 3, 200, '2024-01-03', { currency: 'USD', fee: 1 }), tx('BUY', 'PKO.WA', 100, 40, '2024-01-03'), tx('SELL', 'PKO.WA', 40, 45, '2024-02-01'), cash(-500, '2024-02-02'),
    ], rate);
    let state = r, left = [...r.txs];
    for (const t of [...r.txs].reverse()) { state = revertTransaction(state, t, left); left = left.filter(x => x !== t); }
    expect(state.holdings).toEqual([]);
    for (const v of Object.values(state.cash)) expect(v).toBeCloseTo(0, 6);
  });

  it('minus sprzed importu zostaje, nowy się nie robi', () => {
    expect(applyImport({ cash: { PLN: -50 } }, [tx('BUY', 'PKO.WA', 1, 100, '2024-01-02')]).cash).toEqual({ PLN: -50 });
  });

  it('gotówka po imporcie = gotówka z odtworzonej historii (wykres nie ma skoku na końcu)', () => {
    let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let k = 0; k < 40; k++) {
      const txs = [], syms = [['PKO.WA', 'PLN'], ['AAPL', 'USD'], ['SAP.DE', 'EUR'], ['CDR.WA', 'PLN']];
      for (let i = 0; i < 60; i++) {
        const date = new Date(Date.UTC(2023, 0, 1 + Math.floor(rnd() * 500))).toISOString().slice(0, 10), [s, c] = syms[Math.floor(rnd() * 4)], u = rnd();
        if (u < .2) txs.push(cash(Math.round(rnd() * 5000), date, { currency: rnd() < .7 ? 'PLN' : 'USD' }));
        else if (u < .3) txs.push(tx('DIV', s, null, 10 + rnd() * 50, date, { currency: c, tax: 2 }));
        else txs.push(tx(u < .7 ? 'BUY' : 'SELL', s, 1 + Math.floor(rnd() * 9), 20 + rnd() * 200, date, { currency: c, fee: 1 }));
      }
      const day = (c, d) => rate(c) * (c === 'PLN' ? 1 : 1 + (Date.parse(d) / 864e5 % 100) / 1000);
      const r = applyImport({}, txs, day), sim = simulate(txs, ['2025-01-01'], { price: () => 0, rate: day })['2025-01-01'];
      const total = Object.entries(r.cash).reduce((s, [c, v]) => s + v * day(c, '2025-01-01'), 0);
      expect(total).toBeCloseTo(sim.total, 2);
      expect(Math.min(...Object.values(r.cash))).toBeGreaterThanOrEqual(-1e-6);
    }
  });
});

describe('planImport', () => {
  const file = [cash(5000, '2024-01-02'), tx('BUY', 'PKO.WA', 100, 40, '2024-01-03')];

  it('pusty portfel: pozycje i gotówka od razu', () => {
    const p = planImport({}, { incoming: file, importId: 'imp_1' });
    expect([short(p.holdings), p.cash, p.added]).toEqual([[['PKO.WA', 100, 40]], { PLN: 1000 }, 2]);
    expect(p.transactions.every(t => t.importId === 'imp_1' && t.effect)).toBe(true);
  });

  it('historia wczytana kiedyś bez pozycji: ten sam plik drugi raz uzupełnia portfel', () => {
    const p = planImport({ transactions: file }, { incoming: dedupeAgainstExisting(file, file) });
    expect([short(p.holdings), p.cash, p.added, p.transactions.length]).toEqual([[['PKO.WA', 100, 40]], { PLN: 1000 }, 0, 2]);
  });

  it('sama historia: pozycje i gotówka bez zmian', () => {
    const p = planImport({ holdings: [{ symbol: 'PKO.WA', qty: 100, avgPrice: 40, currency: 'PLN' }], cash: { PLN: 7 } }, { incoming: file, apply: false });
    expect([p.holdings.length, p.cash, p.transactions.length]).toEqual([1, { PLN: 7 }, 2]);
  });

  it('XTB: zakup sprzed okresu eksportu dochodzi z Open Positions z datą i ceną', () => {
    const incoming = [cash(1000, '2025-01-02'), tx('BUY', 'AAPL', 1, 220, '2025-02-01', { currency: 'USD', cashAmount: -900, cashCurrency: 'PLN' })];
    const lots = [{ symbol: 'AAPL', qty: 1, avgPrice: 220, currency: 'USD', date: '2025-02-01' }, { symbol: 'AAPL', qty: 3, avgPrice: 150, currency: 'USD', date: '2023-05-05' }];
    const p = planImport({}, { incoming, lots });
    expect(short(p.holdings)).toEqual([['AAPL', 4, 167.5]]);
    expect(p.cash).toEqual({ PLN: 100 });
    expect([p.diffs, p.added]).toEqual([[], 3]);
    expect(positionMismatches(p.transactions, p.holdings)).toEqual([]);
  });

  it('XTB: gdy zakupów nie da się odtworzyć, pusty portfel dostaje ilości z XTB, a pełny — tylko różnice', () => {
    const lots = [{ symbol: 'PKO.WA', qty: 10, avgPrice: 40, currency: 'PLN', date: '2025-01-02' }], incoming = [tx('BUY', 'PKO.WA', 12, 40, '2025-01-02')];
    expect(planImport({}, { incoming, lots }).holdings[0].qty).toBe(10);
    const p = planImport({ holdings: [{ symbol: 'CDR.WA', qty: 1, avgPrice: 1, currency: 'PLN' }], transactions: [tx('BUY', 'CDR.WA', 1, 1, '2024-01-01')] }, { incoming, lots });
    expect(p.holdings.find(h => h.symbol === 'PKO.WA').qty).toBe(12);
    expect(p.diffs.map(d => [d.symbol, d.appQty, d.brokerQty])).toEqual([['CDR.WA', 1, 0], ['PKO.WA', 12, 10]]);
  });

  it('lista pozycji: nowy portfel, aktualizacja i zastąpienie; ponowny plik nie dubluje historii', () => {
    const lots = [{ symbol: 'PKO.WA', qty: 6, avgPrice: 40, currency: 'PLN', date: '2024-01-02' }, { symbol: 'PKO.WA', qty: 4, avgPrice: 50, currency: 'PLN', date: '2024-02-02' }];
    const first = planImport({}, { lots, positionsOnly: true });
    expect([short(first.holdings), first.transactions.length]).toEqual([[['PKO.WA', 10, 44]], 2]);
    expect(positionMismatches(first.transactions, first.holdings)).toEqual([]);
    const again = planImport(first, { lots, positionsOnly: true });
    expect([short(again.holdings), again.transactions.length, again.added]).toEqual([[['PKO.WA', 10, 44]], 2, 0]);
    const other = { holdings: [{ symbol: 'CDR.WA', qty: 2, avgPrice: 200, currency: 'PLN' }] };
    expect(planImport(other, { lots, positionsOnly: true }).holdings.map(h => h.symbol)).toEqual(['CDR.WA', 'PKO.WA']);
    expect(planImport(other, { lots, positionsOnly: true, replace: true }).holdings.map(h => h.symbol)).toEqual(['PKO.WA']);
  });
});

describe('suggestApply', () => {
  const buy = tx('BUY', 'PKO.WA', 100, 40, '2024-01-03'), held = [{ symbol: 'PKO.WA', qty: 100, avgPrice: 40, currency: 'PLN' }];
  it('pusty — tak; kolejny wyciąg — tak; objaśnienie ręcznych pozycji — nie', () => {
    expect(suggestApply({}, [buy])).toBe(true);
    expect(suggestApply({ transactions: [buy], holdings: held }, [tx('BUY', 'PKO.WA', 5, 45, '2024-05-01')])).toBe(true);
    expect(suggestApply({ holdings: held }, [buy])).toBe(false);
    expect(suggestApply({ holdings: held }, [tx('BUY', 'PKO.WA', 60, 40, '2024-01-03')])).toBe(false);       // tylko część historii
    expect(suggestApply({ holdings: held }, [tx('BUY', 'CDR.WA', 1, 200, '2024-01-03')])).toBe(true);         // nowa spółka
    // historia z luką: wyciąg z następnego miesiąca zmienia pozycje, wcześniejszy tylko ją uzupełnia
    const gap = { transactions: [tx('BUY', 'PKO.WA', 40, 45, '2025-01-03')], holdings: held };
    expect(suggestApply(gap, [tx('BUY', 'PKO.WA', 10, 60, '2025-06-01')])).toBe(true);
    expect(suggestApply(gap, [tx('BUY', 'PKO.WA', 60, 38, '2024-01-03')])).toBe(false);
  });
});

describe('Closed Positions razem z Cash Operations', () => {
  it('zakup sprzed okresu, sprzedaż w okresie: dwa zakupy tej samej spółki wchodzą oba', () => {
    const c = { fromClosedPosition: true };
    const batch = openingBuys([
      tx('SELL', 'AAPL', 2, 210, '2025-03-01', { currency: 'USD' }), tx('SELL', 'AAPL', 3, 215, '2025-04-01', { currency: 'USD' }),
      tx('BUY', 'AAPL', 2, 150, '2023-01-02', { currency: 'USD', ...c }), tx('BUY', 'AAPL', 3, 160, '2023-02-02', { currency: 'USD', ...c }),
    ]);
    const r = applyImport({}, batch, rate);
    expect([r.holdings, r.short]).toEqual([[], []]);
    expect(positionMismatches(batch, [])).toEqual([]);
  });
  it('same Closed Positions: do historii, bez wpływu na pozycje i gotówkę', () => {
    const c = { fromClosedPosition: true, currency: 'USD' };
    const batch = openingBuys([tx('BUY', 'AAPL', 2, 150, '2023-01-02', c), tx('SELL', 'AAPL', 2, 210, '2025-03-01', c)]);
    expect(batch.every(t => t.fromClosedPosition)).toBe(true);
    const r = applyImport({}, batch);
    expect([r.holdings, r.cash]).toEqual([[], {}]);
    // spółka trzymana już przed importem: ten zakup jest w niej uwzględniony
    expect(applyImport({ holdings: [{ symbol: 'AAPL', qty: 10, avgPrice: 100, currency: 'USD' }] }, [batch[0]]).holdings[0]).toMatchObject({ qty: 10, avgPrice: 100 });
  });
});

describe('cofnięcie importu', () => {
  it('wykrywa późniejsze zmiany', () => {
    const p = planImport({}, { incoming: [tx('BUY', 'PKO.WA', 100, 40, '2024-01-03')] }), point = undoPoint({ transactions: [], holdings: [], cash: {} }, p);
    expect(changedSinceImport(point, p)).toBe(false);
    expect(changedSinceImport(point, { ...p, cash: { PLN: 5 } })).toBe(true);
    expect(changedSinceImport(point, { ...p, holdings: [] })).toBe(true);
    expect(changedSinceImport({ holdings: [], cash: {} }, p)).toBe(false);     // dawny import, bez skrótu
  });
});

describe('dedupeAgainstExisting po zmianie tickera', () => {
  it('ten sam plik po poprawieniu tickera w portfelu się nie dubluje, inne spółki wchodzą', () => {
    const existing = [tx('BUY', 'VUAA.DE', 3, 90.5, '2024-01-03', { currency: 'EUR' }), tx('BUY', 'PKO.WA', 3, 40, '2024-01-04')];
    const file = [tx('BUY', 'VUAA', 3, 90.5, '2024-01-03', { currency: 'EUR' }), tx('BUY', 'PKO.WA', 3, 40, '2024-01-04'), tx('BUY', 'PZU.WA', 3, 40, '2024-01-04')];
    expect(dedupeAgainstExisting(file, existing).map(t => t.symbol)).toEqual(['PZU.WA']);
  });
});
