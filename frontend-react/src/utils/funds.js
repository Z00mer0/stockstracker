// Fundusz inwestycyjny (TFI): kod z Bankiera z „.TFI”, np. PCS61.TFI. Kody ze
// stooq (1048.N) zostały w starych pozycjach — nie mają już kursu, ale to wciąż
// fundusze (podatek pobiera TFI, bez wykresów i kalendarza). To samo w api/_gpwQuotes.js.
export const isFundSymbol = sym => /^(\d+\.N|[A-Z0-9]{3,10}\.TFI)$/i.test(String(sym ?? ''));
export const isRetiredFundCode = sym => /^\d+\.N$/i.test(String(sym ?? ''));
