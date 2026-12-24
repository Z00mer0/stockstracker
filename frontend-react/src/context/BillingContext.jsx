import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../hooks/useApi.js';

// Plan konta (billing.py). Poza testerami płatności serwer odpowiada { enabled: false }:
// wszystko jest odblokowane i nic o planach nie widać. Tak samo, zanim serwer odpowie i przy awarii.
const BillingContext = createContext({ enabled: false, isPro: true, loading: false });

export function BillingProvider({ children }) {
  const [data, setData] = useState(null);
  const refresh = useCallback(sync => api.get(`/api/billing${sync ? '?sync=1' : ''}`).then(r => { setData(r.data); return r.data; }), []);
  useEffect(() => {
    // Powrót z płatności: stan prosto ze Stripe, bez czekania na webhook.
    const back = new URLSearchParams(window.location.search).get('billing') === 'success';
    refresh(back).catch(() => setData({ enabled: false }));
  }, [refresh]);
  const value = useMemo(() => ({ ...data, enabled: !!data?.enabled, isPro: !data?.enabled || data.plan === 'pro', loading: !data, refresh, setData }), [data, refresh]);
  return <BillingContext.Provider value={value}>{children}</BillingContext.Provider>;
}

export const useBilling = () => useContext(BillingContext);
