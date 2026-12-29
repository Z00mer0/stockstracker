// Strona już widać: resztę zrzutów pobierz od razu, żeby przy szybkim przewijaniu nie było pustych ramek.
addEventListener('load', () => { for (const img of document.images) img.loading = 'eager'; });
