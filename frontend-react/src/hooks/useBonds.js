import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { outsideRows } from '../utils/outsideAssets.js';
import { lsSet } from '../utils/safeStorage.js';
import { useApp } from '../context/AppContext';
import { fetchBondIndexes, valueBond } from '../services/bondService';
import { assetClasses } from '../utils/assetClasses.js';

// Inflacja i stopa NBP do wyceny; null do czasu wczytania.
export function useBondIndexes(bonds = []) {
  const [indexes, setIndexes] = useState(null);
  useEffect(() => {
    if (!bonds.length) return;
    let cancelled = false;
    fetchBondIndexes(bonds).then(r => { if (!cancelled) setIndexes(r); });
    return () => { cancelled = true; };
  }, [bonds]);
  return indexes;
}

// Obligacje z bieżącą wartością w złotych (z narosłymi odsetkami). Do czasu
// wczytania wskaźników pusto, żeby suma nie skakała między wyceną bez nich a z nimi.
export function useValuedBonds(bonds = []) {
  const indexes = useBondIndexes(bonds);
  return useMemo(() => (indexes ? bonds.map(b => ({ ...b, valuePLN: valueBond(b, indexes).totalValue })) : []), [bonds, indexes]);
}

// Cały majątek w podziale na klasy (utils/assetClasses.js); positions — wycenione.
export function useAssetClasses(positions) {
  const { bonds, cash, otherAssets, fxRates } = useApp();
  const valued = useValuedBonds(bonds);
  return useMemo(
    () => assetClasses({ positions, bonds: valued, cash, otherAssets, fxRates }),
    [positions, valued, cash, otherAssets, fxRates],
  );
}

// Obligacje, PPK, lokaty… — reszta majątku poza dziennymi zapisami wartości,
// które obejmują akcje i gotówkę. input idzie do utils/outsideAssets.js.
export function useOutside() {
  const { bonds, otherAssets, fxRates } = useApp();
  const indexes = useBondIndexes(bonds);
  return useMemo(() => {
    const input = { bonds, otherAssets, indexes, fxRates };
    const rows = outsideRows(input);
    return { input, rows, value: rows.reduce((s, r) => s + r.valuePLN, 0) };
  }, [bonds, otherAssets, indexes, fxRates]);
}

// Historia i Raporty: cały majątek albo same akcje i gotówka — jeden wybór dla obu.
// Powiadomienie o wyniku otwiera je z ?scope=all|listed: te same kwoty co w nim,
// czyli ten zakres (tylko tym razem, bez zmiany zapisanego) i wszystkie portfele.
const SCOPE_KEY = 'myfund_wealth_scope';
export function useWealthScope() {
  const [scope, setScope] = useState(() => { try { return localStorage.getItem(SCOPE_KEY) === 'listed' ? 'listed' : 'all'; } catch { return 'all'; } });
  const { portfolios, activePortfolioId, switchPortfolio } = useApp();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const linked = new URLSearchParams(search).get('scope');
  useEffect(() => {
    if (!linked || !portfolios.length) return;
    setScope(linked === 'listed' ? 'listed' : 'all');
    if (portfolios.length > 1 || portfolios[0].id !== activePortfolioId) switchPortfolio('all');
    const rest = new URLSearchParams(search);
    rest.delete('scope');
    navigate({ pathname, search: rest.toString() }, { replace: true });
  }, [linked, portfolios]); // eslint-disable-line react-hooks/exhaustive-deps
  return [scope, v => { lsSet(SCOPE_KEY, v); setScope(v); }];
}
