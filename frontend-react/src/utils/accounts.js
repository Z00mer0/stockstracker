// Typy kont i to, co z nich wynika dla podatku. Jedno miejsce, bo lista
// „IKE/IKZE” była powtórzona w ośmiu plikach.
export const ACCOUNT_TYPES = ['', 'IKE', 'IKZE', 'OIPE', 'OKI'];

// Bez 19% od zysków i dywidend, poza PIT-38. OKI (od 2027) ma zamiast tego
// podatek od wartości aktywów — utils/okiAccount.js.
export const isBelkaFree = type => ACCOUNT_TYPES.includes(type) && type !== '';

// Typ konta, z którego pochodzi transakcja albo pozycja. W widoku „Wszystkie” i w grupach
// każda należy do swojego portfela (_portfolioId): dywidenda z IKE nie ma 19%, choć obok jest zwykłe konto.
export const accountTypeOf = (row, portfolios, active) =>
  (row._portfolioId ? portfolios.find(p => p.id === row._portfolioId) : active)?.accountType;

// Roczne limity wpłat (PLN), z obwieszczeń ministra na bazie prognozowanego
// przeciętnego wynagrodzenia: IKE i OIPE 3× (limity są osobne), IKZE 1,2×, IKZE dla działalności 1,8×.
// 2027: M.P. 2026 poz. 1081 i 1062 (10 033 zł). Serwer: IKE_LIMITS w server.py.
const THREE_WAGES = { 2024: 23472, 2025: 26019, 2026: 28260, 2027: 30099 };
export const CONTRIBUTION_LIMITS = {
  IKE:       THREE_WAGES,
  OIPE:      THREE_WAGES,
  IKZE:      { 2024: 9388.80,  2025: 10407.60, 2026: 11304, 2027: 12039.60 },
  IKZE_SELF: { 2024: 14083.20, 2025: 15611.40, 2026: 16956, 2027: 18059.40 },
};
