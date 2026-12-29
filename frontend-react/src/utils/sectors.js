// Nazwy sektorów (Yahoo) w języku aplikacji — jedno miejsce dla Dashboardu,
// Portfela i Analizy. Nieznany sektor zostaje bez zmian.
const KEYS = {
  'Technology': 'sector_Technology',
  'Financial Services': 'sector_FinancialServices',
  'Healthcare': 'sector_Healthcare',
  'Consumer Cyclical': 'sector_ConsumerCyclical',
  'Consumer Defensive': 'sector_ConsumerDefensive',
  'Industrials': 'sector_Industrials',
  'Basic Materials': 'sector_BasicMaterials',
  'Energy': 'sector_Energy',
  'Utilities': 'sector_Utilities',
  'Real Estate': 'sector_RealEstate',
  'Communication Services': 'sector_CommunicationServices',
  'Cryptocurrency': 'sector_Cryptocurrency',
  'Inne': 'sector_Other',
  // Szerokie ETF-y (utils/etf.js) — rynek zamiast sektora.
  'ETF:world': 'sector_etf_world',
  'ETF:usa': 'sector_etf_usa',
  'ETF:em': 'sector_etf_em',
  'ETF:europe': 'sector_etf_europe',
  'ETF:poland': 'sector_etf_poland',
  'ETF:asia': 'sector_etf_asia',
  'ETF:bonds': 'sector_etf_bonds',
  'ETF:commodities': 'sector_etf_commodities',
  'ETF:crypto': 'sector_etf_crypto',
  'ETF:other': 'sector_etf_other',
};

export const sectorLabel = (name, t) => (KEYS[name] ? t(KEYS[name]) : name);
