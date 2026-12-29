// Zrzuty niżej na stronie pobieraj po kolei, jeden po drugim: przy szybkim przewijaniu nie ma pustych ramek,
// a serwer nie dostaje kilkunastu zapytań naraz (ochrona Vercela brała to za bota).
addEventListener('load', async () => {
  for (const img of document.querySelectorAll('img[loading=lazy]')) {
    if ((img.complete && img.naturalWidth) || !img.offsetParent) continue;      // już jest albo na tym ekranie niewidoczny
    const done = new Promise(resolve => { img.onload = img.onerror = resolve; });
    img.loading = 'eager';
    await done;
  }
});
