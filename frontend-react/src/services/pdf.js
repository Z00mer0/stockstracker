// pdfmake (~900 KB) i czcionka z polskimi znakami — dociągane dopiero, gdy
// ktoś naprawdę robi raport.
export async function downloadPdf(doc, fileName) {
  const [pdfMod, fontMod] = await Promise.all([import('pdfmake/build/pdfmake'), import('pdfmake/build/vfs_fonts')]);
  const pdfMake = pdfMod.default ?? pdfMod;
  pdfMake.addVirtualFileSystem(fontMod.default ?? fontMod);
  await pdfMake.createPdf(doc).download(fileName);
}
