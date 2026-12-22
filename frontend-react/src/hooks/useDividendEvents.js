import { useState, useEffect, useCallback } from 'react';
import { lsSet } from '../utils/safeStorage.js';
import { localDate } from '../utils/localDate.js';

const STORAGE_KEY = 'myfund_manual_dividends';

// Odczytaj ręczne dywidendy z localStorage
function loadManual() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
  } catch {
    return [];
  }
}

// Zapisz ręczne dywidendy do localStorage
function saveManual(list) {
  try {
    lsSet(STORAGE_KEY, JSON.stringify(list));
  } catch {}
}

// Skonwertuj ręczny wpis na format zdarzenia kalendarza (ex-date = główna data)
function toCalendarEvent(div) {
  return {
    date:     div.exDate,
    type:     'DIV',
    symbol:   div.symbol,
    amount:   div.amount,
    currency: div.currency,
    payDate:  div.payDate,
    note:     div.note,
    isManual: true,
    id:       div.id,
  };
}

// Ogłoszone dywidendy z serwera (GPW i USA)
async function fetchAutoUpcoming(symbols) {
  if (!symbols.length) return [];
  try {
    const res = await fetch(
      `/api/dividends/upcoming?symbols=${encodeURIComponent(symbols.join(','))}`,
      // Pierwsze pytanie dnia o duży portfel trwa kilkanaście sekund.
      { signal: AbortSignal.timeout(45000), }
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return data.map(d => ({
      date:     d.exDate,
      type:     'DIV',
      symbol:   d.symbol,
      amount:   d.amount,
      amountApprox: d.amountApprox,
      proposed: d.proposed,
      currency: d.currency ?? 'USD',
      payDate:  d.payDate,
      isManual: false,
    }));
  } catch (err) {
    console.warn('[dividends] auto fetch failed:', err.message);
    return [];
  }
}

/**
 * Hook łączący ręczne dywidendy (localStorage) z ogłoszonymi przez spółki.
 * @param {string[]} portfolioSymbols - wszystkie symbole z portfela
 * @returns {{ manualDividends, autoEvents, allCalendarEvents, loading,
 *             addDividend, editDividend, deleteDividend }}
 */
export default function useDividendEvents(portfolioSymbols = []) {
  const [manualDividends, setManualDividends] = useState(loadManual);
  const [autoEvents, setAutoEvents]           = useState([]);
  const [loading, setLoading]                 = useState(false);

  // Pobierz auto-dywidendy przy zmianie portfela. Klucz tekstowy, bo tablica
  // symboli przychodzi nowa przy każdym renderze rodzica.
  const symbolsKey = portfolioSymbols.join(',');
  useEffect(() => {
    if (!symbolsKey) { setAutoEvents([]); return; }

    let cancelled = false;
    setLoading(true);
    fetchAutoUpcoming(symbolsKey.split(',')).then(evs => {
      if (!cancelled) { setAutoEvents(evs); setLoading(false); }
    });
    return () => { cancelled = true; };
  }, [symbolsKey]);

  // Dodaj nową dywidendę ręczną
  const addDividend = useCallback((div) => {
    const entry = { ...div, id: Date.now().toString(), addedAt: localDate(), isManual: true };
    setManualDividends(prev => {
      const updated = [...prev, entry];
      saveManual(updated);
      return updated;
    });
  }, []);

  // Edytuj istniejącą dywidendę ręczną
  const editDividend = useCallback((id, changes) => {
    setManualDividends(prev => {
      const updated = prev.map(d => d.id === id ? { ...d, ...changes } : d);
      saveManual(updated);
      return updated;
    });
  }, []);

  // Usuń ręczną dywidendę
  const deleteDividend = useCallback((id) => {
    setManualDividends(prev => {
      const updated = prev.filter(d => d.id !== id);
      saveManual(updated);
      return updated;
    });
  }, []);

  // Wszystkie zdarzenia kalendarza: ręczne (exDate) i ogłoszone
  const allCalendarEvents = [
    ...manualDividends.map(toCalendarEvent),
    ...autoEvents,
  ].sort((a, b) => a.date.localeCompare(b.date));

  return { manualDividends, autoEvents, allCalendarEvents, loading, addDividend, editDividend, deleteDividend };
}
