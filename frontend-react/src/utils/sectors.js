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
};

export const sectorLabel = (name, t) => (KEYS[name] ? t(KEYS[name]) : name);
