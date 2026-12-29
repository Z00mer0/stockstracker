// ETF-y: nazwa funduszu i to, w co inwestuje. Yahoo nie podaje dla nich sektora, więc
// ETF-y trafiały do „Inne” i nie miały opisu. Fundusz branżowy dostaje swój sektor
// (np. Healthcare), a szeroki — grupę rynku („ETF:usa”), nazwaną w utils/sectors.js.

// nazwa | grupa | notowania. Lista popularnych funduszy: działa bez odpowiedzi ze źródła
// i podpowiada giełdę, gdy biuro podaje sam ticker (utils/transactionsCsv.js).
const LIST = `
Vanguard FTSE All-World (Acc)|ETF:world|VWCE.DE VWCE.MI VWRA.L VWRP.L
Vanguard FTSE All-World (Dist)|ETF:world|VGWL.DE VWRL.AS VWRL.L VWRD.L
iShares Core MSCI World (Acc)|ETF:world|EUNL.DE IWDA.AS IWDA.L SWDA.L
iShares MSCI ACWI (Acc)|ETF:world|IUSQ.DE SSAC.L ISAC.L
SPDR MSCI ACWI IMI (Acc)|ETF:world|SPYI.DE IMID.L
SPDR MSCI ACWI (Acc)|ETF:world|SPYY.DE
Xtrackers MSCI World (Acc)|ETF:world|XDWD.DE XDWD.L
Xtrackers MSCI World ex USA (Acc)|ETF:world|EXUS.L EXUS.DE EXUS.MI XMWX.L
Amundi Prime All Country World (Acc)|ETF:world|WEBN.DE
Vanguard FTSE Developed World (Acc)|ETF:world|VGVF.DE VHVG.L
iShares MSCI World Small Cap (Acc)|ETF:world|IUSN.DE WSML.L
Vanguard FTSE All-World High Dividend Yield (Dist)|ETF:world|VGWD.DE VHYL.AS VHYL.L
VanEck Morningstar Developed Markets Dividend Leaders|ETF:world|TDIV.AS
iShares MSCI World Momentum Factor (Acc)|ETF:world|IS3R.DE IWMO.L
iShares MSCI World Quality Factor (Acc)|ETF:world|IS3Q.DE IWQU.L
iShares MSCI World Value Factor (Acc)|ETF:world|IS3S.DE IWVL.L
iShares Core S&P 500 (Acc)|ETF:usa|SXR8.DE CSPX.L CSPX.AS CSP1.L
iShares Core S&P 500 (Dist)|ETF:usa|IUSA.DE IUSA.L IDUS.L
Vanguard S&P 500 (Acc)|ETF:usa|VUAA.DE VUAA.L VUAA.MI VUAG.L
Vanguard S&P 500 (Dist)|ETF:usa|VUSA.DE VUSA.AS VUSA.L VUSD.L
SPDR S&P 500 (Dist)|ETF:usa|SPY5.DE SPY5.L
SPDR S&P 500 (Acc)|ETF:usa|SPYL.DE SPYL.L
iShares Nasdaq 100 (Acc)|ETF:usa|SXRV.DE CNDX.L CNDX.AS CNX1.L
iShares Nasdaq 100 EUR Hedged (Acc)|ETF:usa|NQSE.DE
Invesco EQQQ Nasdaq-100 (Dist)|ETF:usa|EQQQ.DE EQQQ.L EQQQ.MI
Invesco EQQQ Nasdaq-100 (Acc)|ETF:usa|EQQB.DE EQAC.SW
Xtrackers Nasdaq 100 (Acc)|ETF:usa|XNAS.DE XNAS.L
iShares Core MSCI EM IMI (Acc)|ETF:em|IS3N.DE EIMI.L EMIM.L EMIM.AS
Vanguard FTSE Emerging Markets (Dist)|ETF:em|VFEM.L VFEM.DE
Xtrackers MSCI Emerging Markets (Acc)|ETF:em|XMME.DE XMME.L
iShares STOXX Europe 600 (Dist)|ETF:europe|EXSA.DE
iShares Core DAX (Acc)|ETF:europe|EXS1.DE
Vanguard FTSE Developed Europe (Dist)|ETF:europe|VGEU.DE VEUR.AS VEUR.L
iShares Core MSCI Europe (Acc)|ETF:europe|IMAE.AS
iShares Core MSCI Europe (Dist)|ETF:europe|IMEU.L
iShares MSCI Poland (Acc)|ETF:poland|SPOL.L IBCJ.DE
iShares S&P 500 Information Technology (Acc)|Technology|QDVE.DE IUIT.L
iShares S&P 500 Health Care (Acc)|Healthcare|QDVG.DE IUHC.L
iShares S&P 500 Financials (Acc)|Financial Services|QDVH.DE IUFS.L
iShares S&P 500 Energy (Acc)|Energy|QDVF.DE IUES.L
iShares S&P 500 Consumer Discretionary (Acc)|Consumer Cyclical|QDVK.DE IUCD.L
iShares S&P 500 Consumer Staples (Acc)|Consumer Defensive|2B7D.DE IUCS.L
iShares S&P 500 Industrials (Acc)|Industrials|2B7C.DE IUIS.L
iShares S&P 500 Utilities (Acc)|Utilities|2B7A.DE IUUS.L
iShares S&P 500 Materials (Acc)|Basic Materials|2B7B.DE IUMS.L
iShares S&P 500 Communication (Acc)|Communication Services|IU5C.DE IUCM.L
iShares Automation & Robotics (Acc)|Technology|2B76.DE RBOT.L
iShares Digital Security (Acc)|Technology|L0CK.DE LOCK.L
VanEck Semiconductor (Acc)|Technology|VVSM.DE SMH.L
Xtrackers Artificial Intelligence & Big Data (Acc)|Technology|XAIX.DE XAIX.L
VanEck Defense (Acc)|Industrials|DFEN.DE DFNS.L
VanEck Uranium and Nuclear Technologies (Acc)|Energy|NUKL.DE NUCL.L
iShares Global Clean Energy|Energy|IQQH.DE INRG.L
VanEck Gold Miners (Acc)|Basic Materials|G2X.DE GDX.L
iShares Physical Gold ETC|ETF:commodities|PPFB.DE SGLN.L IGLN.L
Invesco Physical Gold ETC|ETF:commodities|8PSG.DE SGLD.L SGLP.L
Xetra-Gold|ETF:commodities|4GLD.DE
WisdomTree Physical Gold|ETF:commodities|PHAU.L PHGP.L
iShares Physical Silver ETC|ETF:commodities|ISLN.L SSLN.L
iShares Core Global Aggregate Bond EUR Hedged (Acc)|ETF:bonds|EUNA.DE AGGH.AS
iShares Core Global Aggregate Bond (Dist)|ETF:bonds|AGGG.L
iShares Core Global Aggregate Bond USD Hedged (Acc)|ETF:bonds|AGGU.L
Vanguard Global Aggregate Bond EUR Hedged (Acc)|ETF:bonds|VAGF.DE
iShares $ Treasury Bond 20+yr (Dist)|ETF:bonds|IS04.DE IDTL.L
iShares $ Treasury Bond 20+yr (Acc)|ETF:bonds|DTLA.L
iShares $ Treasury Bond 0-1yr (Acc)|ETF:bonds|IB01.L
Xtrackers II EUR Overnight Rate Swap|ETF:bonds|XEON.DE XEON.MI
Beta ETF WIG20TR|ETF:poland|ETFBW20TR.WA
Beta ETF mWIG40TR|ETF:poland|ETFBM40TR.WA
Beta ETF sWIG80TR|ETF:poland|ETFBS80TR.WA
Beta ETF WIG20lev|ETF:poland|ETFBW20LV.WA
Beta ETF WIG20short|ETF:poland|ETFBW20ST.WA
Beta ETF Dywidenda Plus|ETF:poland|ETFBDIVPL.WA
Beta ETF S&P 500 PLN-Hedged|ETF:usa|ETFBSPXPL.WA
Beta ETF Nasdaq-100 PLN-Hedged|ETF:usa|ETFBNDXPL.WA
Beta ETF Obligacji 6M|ETF:bonds|ETFBCASH.WA
Beta ETF TBSP|ETF:bonds|ETFBTBSP.WA
SPDR S&P 500|ETF:usa|SPY
Vanguard S&P 500|ETF:usa|VOO
iShares Core S&P 500|ETF:usa|IVV
Vanguard Total Stock Market|ETF:usa|VTI
Invesco QQQ (Nasdaq-100)|ETF:usa|QQQ
Invesco QQQM (Nasdaq-100)|ETF:usa|QQQM
iShares Russell 2000|ETF:usa|IWM
SPDR Dow Jones Industrial Average|ETF:usa|DIA
Schwab US Dividend Equity|ETF:usa|SCHD
Vanguard High Dividend Yield|ETF:usa|VYM
JPMorgan Equity Premium Income|ETF:usa|JEPI
Vanguard Total World Stock|ETF:world|VT
Vanguard FTSE Developed Markets|ETF:world|VEA
Vanguard FTSE Emerging Markets|ETF:em|VWO
iShares MSCI Emerging Markets|ETF:em|EEM
iShares Core MSCI Emerging Markets|ETF:em|IEMG
iShares MSCI Poland|ETF:poland|EPOL
Technology Select Sector SPDR|Technology|XLK
Vanguard Information Technology|Technology|VGT
VanEck Semiconductor|Technology|SMH
iShares Semiconductor|Technology|SOXX
Financial Select Sector SPDR|Financial Services|XLF
Health Care Select Sector SPDR|Healthcare|XLV
Energy Select Sector SPDR|Energy|XLE
SPDR Gold Shares|ETF:commodities|GLD
iShares Gold Trust|ETF:commodities|IAU
iShares Silver Trust|ETF:commodities|SLV
iShares 20+ Year Treasury Bond|ETF:bonds|TLT
iShares Bitcoin Trust|ETF:crypto|IBIT
`.trim().split('\n').map(line => { const [name, sector, symbols] = line.split('|'); return { name, sector, symbols: symbols.split(' ') }; });

const KNOWN = new Map(LIST.flatMap(e => e.symbols.map(s => [s, e])));

// Pierwsze dopasowanie wygrywa: branża przed regionem („World Health Care” to zdrowie),
// Europa i rynki wschodzące przed światem („Developed Europe”), świat przed USA („World ex USA”).
// Skróty z kropkami („He.Ca.Sec.”, „MSCI Wld”) to nazwy z Xetry — tak podaje je źródło kursów.
const RULES = [
  [/bitcoin|ethereum|solana|crypto|\bbtc\b|\beth\b/, 'ETF:crypto'],
  [/miner|mining|producers/, 'Basic Materials'],
  [/\bbonds?\b|treasur|\bgilts?\b|corporate|aggregate|high yield|t-bill|\bgovt?\b|government|obligac|tbsp|money market|overnight|ultrashort|floating rate|\bcash\b(?! (cow|flow))/, 'ETF:bonds'],
  [/health|he\.ca\.|pharma|biotech|medical/, 'Healthcare'],
  [/semiconductor|software|technolog|inf\.te\.|artificial intel|art\.int|\bai\b|robot|automation|cyber|digital|cloud|blockchain|quantum|information tech|big data/, 'Technology'],
  [/oil (&|and) gas|\benergy\b|energ\.|\bener\.|\buran|nuclear|hydrogen|solar/, 'Energy'],
  [/physical (metals|markets)|\bgold\b|silver|platinum|palladium|commodit|crude|\boil\b|copper|natural gas|wheat/, 'ETF:commodities'],
  [/financials?\b|\bfinl\b|\bbanks?\b|insurance/, 'Financial Services'],
  [/real estate|\breits?\b|property/, 'Real Estate'],
  [/utilit|ut\.sector|\bwater\b/, 'Utilities'],
  [/discretionary|con\.dis|consumer cyclical|luxury|e-?commerce|retail|travel/, 'Consumer Cyclical'],
  [/staples|con\.sta|\bfood\b|agribusiness/, 'Consumer Defensive'],
  [/commun|telecom|\bmedia\b|video gam|esports/, 'Communication Services'],
  [/industrials?\b(?! average)|ind\.sector|defen[cs]e|aerospace|infrastructure/, 'Industrials'],
  [/\bmaterials\b|mat\.sector|basic resources|\bmetals?\b|lithium|battery/, 'Basic Materials'],
  [/poland|polish|polsk|wig ?\d|wig20|mwig|swig/, 'ETF:poland'],
  [/emerging|\bem\b|china|chinese|india|brazil|latin america|taiwan|korea|turkey|vietnam|asia ex/, 'ETF:em'],
  [/japan|pacific|\basia\b|australia|nikkei|topix/, 'ETF:asia'],
  [/europe|euro ?stoxx|eurozone|\bemu\b|\bdax\b|\bmdax\b|ftse 100|ftse 250|united kingdom|\buk\b|german|france|cac 40|swiss|switzerland|spain|ibex|italy|nordic/, 'ETF:europe'],
  [/\bworld\b|\bwld\b|msci wo\.|a\.-wo\.|acwi|a\.c\.w|all[- ]c(ountry|nt)|developed|\bglobal\b(?! (x|advisors))/, 'ETF:world'],
  [/\bs ?[&+]? ?p ?\d|\bspx?\b|nasdaq|\bndx\b|\busa?\b|u\.s\.|united states|russell|dow jones|north america|total stock/, 'ETF:usa'],
];
const FUND_NAME = /\bucits\b|etfr?\b|\bet[cn]\b|exchange traded|physical (metals|markets)/i;

/** Nazwa i sektor ETF-u: { name, sector } albo null, gdy to nie ETF.
 *  name, type: ze źródła kursu (longName/shortName i instrumentType). */
export function etfInfo(symbol, name = '', type = '') {
  const sym = String(symbol ?? '').toUpperCase(), known = KNOWN.get(sym);
  if (known) return { name: known.name, sector: known.sector };
  if (type !== 'ETF' && !(type !== 'EQUITY' && FUND_NAME.test(name ?? '')) && !/^ETF\w+\.WA$/.test(sym)) return null;
  const text = `${name ?? ''} ${/^ETF\w+\.WA$/.test(sym) ? gpwHint(sym) : ''}`.toLowerCase();
  return { name: name || null, sector: RULES.find(([re]) => re.test(text))?.[1] ?? 'ETF:other' };
}

// Kod ETF-u z GPW mówi, co śledzi: ETFBW20…, ETFBNDX…, ETFBTC….
const gpwHint = sym => [[/W20|M40|S80|WIG|DIVPL/, 'wig20'], [/SP5|SPX/, 's&p 500'], [/NDX|NQ/, 'nasdaq'], [/DAX/, 'dax'], [/TBSP|CASH/, 'bond'], [/BTC|ETH/, 'bitcoin'], [/GOLD|SILV/, 'gold']]
  .find(([re]) => re.test(sym.slice(3)))?.[1] ?? '';

/** Klucz danych funduszu (src/data/etfFacts.json): pierwsze notowanie z jego wiersza listy. */
export const etfKey = symbol => KNOWN.get(String(symbol ?? '').toUpperCase())?.symbols[0] ?? null;

// Fundusze z listy notowane w Europie są z Irlandii (XEON — z Luksemburga), poza tymi:
const TAXED_AT_SOURCE = new Set(['EXSA.DE', 'EXS1.DE', '4GLD.DE', 'TDIV.AS']);
/** Fundusz z kraju, który nie pobiera podatku od wypłat dla inwestorów z zagranicy. */
export const noWithholding = symbol => {
  const key = etfKey(symbol);
  return !!key && /\.(?!WA$)/.test(key) && !TAXED_AT_SOURCE.has(key);
};

/** Szeroki ETF nie jest „jednym sektorem” — bez ostrzeżeń o koncentracji. */
export const isEtfGroup = sector => String(sector ?? '').startsWith('ETF:');

/** Ticker ETF-u bez giełdy (tak podaje np. Revolut) → notowanie w walucie transakcji albo null. */
const BY_CCY = { EUR: /\.(DE|AS|MI|PA)$/, GBP: /\.L$/, USD: /\.L$/, CHF: /\.SW$/, PLN: /\.WA$/ };
export function etfListing(ticker, currency) {
  const base = String(ticker ?? '').toUpperCase();
  if (!base || base.includes('.') || KNOWN.has(base)) return null;
  return [...KNOWN.keys()].find(s => s.startsWith(`${base}.`) && BY_CCY[currency]?.test(s)) ?? null;
}
