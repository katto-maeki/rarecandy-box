// theme.js - Temas de temporada
// Se carga en el <head> de cada página (justo después de base.css) para que
// el tema se aplique antes de pintar y no haya "parpadeo" del estilo normal.
//
// - Halloween se activa solo en octubre y noviembre.
// - Navidad se activa solo en diciembre; el 1 de enero la web vuelve sola a
//   su estética de siempre.
// - Interruptor manual para probar: ?tema=halloween o ?tema=navidad fuerzan
//   un tema, ?tema=normal lo apaga y ?tema=auto vuelve a decidir por fecha.
//   La elección se recuerda en este navegador.

(function () {
    const STORAGE_KEY = "rc-tema";
    const THEMES = {
        halloween: { css: "halloween.css", logo: "img/logo-halloween.png", months: [9, 10] }, // octubre-noviembre
        navidad: { css: "navidad.css", logo: null, months: [11] } // diciembre
    };

    let choice = "auto";
    try {
        const fromUrl = new URLSearchParams(location.search).get("tema");
        if (fromUrl === "normal" || THEMES[fromUrl]) {
            localStorage.setItem(STORAGE_KEY, fromUrl);
        } else if (fromUrl === "auto") {
            localStorage.removeItem(STORAGE_KEY);
        }
        choice = localStorage.getItem(STORAGE_KEY) || "auto";
    } catch (e) { /* sin storage: decidir por fecha */ }

    const month = new Date().getMonth(); // 0 = enero
    const name = choice === "auto"
        ? Object.keys(THEMES).find(key => THEMES[key].months.includes(month))
        : choice;
    const theme = THEMES[name];
    if (!theme) return;

    document.documentElement.classList.add("theme-" + name);

    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = theme.css;
    document.head.appendChild(link);

    // Logo de temporada (solo existe en la página de login)
    if (theme.logo) {
        document.addEventListener("DOMContentLoaded", () => {
            document.querySelectorAll(".logo-img").forEach(img => { img.src = theme.logo; });
        });
    }
})();
