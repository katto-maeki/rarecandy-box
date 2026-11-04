// avistamientos.js - Generador de avistamientos del Panel Admin

(function () {
    // ==========================================
    // DATOS DEL GENERADOR
    // ==========================================
    const STAGES = [
        {
            id: "base",
            weight: 65,
            level: 5,
            pokemon: [
                "Chikorita", "Cyndaquil", "Totodile", "Sentret", "Hoothoot", "Spinarak", "Chinchou",
                "Natu", "Mareep", "Marill", "Sudowoodo", "Aipom", "Sunkern", "Yanma",
                "Murkrow", "Misdreavus", "Unown", "Girafarig", "Pineco", "Dunsparce", "Gligar",
                "Qwilfish", "Shuckle", "Heracross", "Sneasel", "Swinub", "Corsola", "Remoraid",
                "Delibird", "Skarmory", "Houndour", "Phanpy", "Stantler", "Smeargle", "Miltank",
                "Larvitar"
            ]
        },
        {
            id: "media",
            weight: 22,
            level: 15,
            pokemon: [
                "Bayleef", "Quilava", "Croconaw", "Flaaffy", "Piloswine", "Pupitar"
            ]
        },
        {
            id: "final",
            weight: 8,
            level: 25,
            pokemon: [
                "Meganium", "Typhlosion", "Feraligatr", "Furret", "Noctowl", "Ariados", "Lanturn",
                "Xatu", "Ampharos", "Azumarill", "Ambipom", "Sunflora", "Yanmega", "Honchkrow",
                "Mismagius", "Farigiraf", "Forretress", "Dudunsparce", "Gliscor", "Weavile", "Mamoswine",
                "Octillery", "Houndoom", "Donphan", "Wyrdeer", "Tyranitar"
            ]
        }
    ];

    // Solo se listan las especies que no pueden ser macho y hembra.
    const FIXED_GENDERS = {
        "Miltank": "Hembra",
        "Unown": "Sin género"
    };

    const SITUATIONS = [
        "Amistad", "Curioso", "Asustado", "Herido", "Hambriento", "Sediento", "Dormido",
        "Jugando", "Entrenando", "Perdido", "Atrapado", "Escondido", "Huyendo", "Persiguiendo",
        "Protegiendo territorio", "Protegiendo alimento", "Protegiendo a otro Pokémon",
        "Buscando alimento", "Bañándose", "Tomando el sol", "Cubierto de lodo", "Travieso",
        "Territorial", "Exhausto", "Desorientado", "Observando", "Socializando"
    ];

    const LOCATIONS = [
        "Pradera", "Hierba alta", "Bosque", "Zona rocosa", "Zona árida", "Estanque", "Río",
        "Cueva", "Zona helada (profundidades de cueva)"
    ];

    const PERSONALITIES = [
        "Fuerte", "Huraño", "Valiente", "Firme", "Travieso", "Osado", "Dócil", "Relajado",
        "Agitado", "Flojo", "Miedoso", "Impaciente", "Serio", "Alegre", "Ingenuo", "Modesto",
        "Afable", "Manso", "Tímido", "Alocado", "Sereno", "Amable", "Descarado", "Cauto",
        "Excéntrico"
    ];

    const SHINY_PROBABILITY = 0.15;
    const CAPTURE_PROBABILITY = 0.5;
    const HISTORY_KEY = "rare-candy-encounter-history";
    const HISTORY_LIMIT = 100;

    // ==========================================
    // TIRADA
    // ==========================================
    function randomFraction() {
        const value = new Uint32Array(1);
        crypto.getRandomValues(value);
        return value[0] / 4294967296;
    }

    function pick(list) {
        return list[Math.floor(randomFraction() * list.length)];
    }

    function weightedPick(items) {
        const total = items.reduce((sum, item) => sum + item.weight, 0);
        let roll = randomFraction() * total;
        for (const item of items) {
            roll -= item.weight;
            if (roll < 0) return item;
        }
        return items[items.length - 1];
    }

    function generateEncounter() {
        const stage = weightedPick(STAGES);
        const pokemon = pick(stage.pokemon);
        return {
            stage,
            pokemon,
            shiny: randomFraction() < SHINY_PROBABILITY,
            situation: pick(SITUATIONS),
            location: pick(LOCATIONS),
            personality: pick(PERSONALITIES),
            gender: FIXED_GENDERS[pokemon] || pick(["Macho", "Hembra"]),
            captured: randomFraction() < CAPTURE_PROBABILITY
        };
    }

    function formatEncounter(encounter) {
        const shinyStatus = encounter.shiny ? "shiny" : "no shiny";
        const captureStatus = encounter.captured ? "Sí capturado" : "No capturado";

        return `¡${encounter.pokemon} ${shinyStatus} salvaje ha aparecido!\n\n` +
            `Situación: ${encounter.situation}\n` +
            `Ubicación: ${encounter.location}\n\n` +
            `Resumen de captura: \n\n` +
            `${captureStatus}: ${encounter.pokemon} ${shinyStatus}, nv. ${encounter.stage.level} / ${encounter.personality} / ${encounter.gender}`;
    }

    // ==========================================
    // HISTORIAL (localStorage de este navegador)
    // ==========================================
    function loadHistory() {
        try {
            const stored = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
            return Array.isArray(stored) ? stored : [];
        } catch {
            return [];
        }
    }

    function saveToHistory(text) {
        const history = loadHistory();
        history.unshift({ text, createdAt: new Date().toISOString() });
        try {
            localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, HISTORY_LIMIT)));
        } catch (e) {
            console.error("No se pudo guardar el historial:", e);
        }
        renderHistory();
    }

    function clearHistory() {
        try {
            localStorage.removeItem(HISTORY_KEY);
        } catch (e) {
            console.error("No se pudo limpiar el historial:", e);
        }
        renderHistory();
    }

    function formatHistoryDate(date) {
        return new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" }).format(new Date(date));
    }

    function renderHistory() {
        const history = loadHistory();
        const list = document.getElementById("av-history-list");

        list.replaceChildren();
        document.getElementById("av-history-empty").classList.toggle("hidden", history.length > 0);
        document.getElementById("av-clear-history").classList.toggle("hidden", history.length === 0);
        document.getElementById("av-history-count").textContent =
            history.length === 1 ? "1 avistamiento" : `${history.length} avistamientos`;

        history.forEach((entry) => {
            const item = document.createElement("article");
            item.className = "av-history-item";

            const date = document.createElement("time");
            date.dateTime = entry.createdAt;
            date.textContent = formatHistoryDate(entry.createdAt);

            const text = document.createElement("pre");
            text.textContent = entry.text;

            const copy = document.createElement("button");
            copy.type = "button";
            copy.className = "btn-secondary";
            copy.textContent = "Copiar";
            copy.addEventListener("click", async () => {
                try {
                    await navigator.clipboard.writeText(entry.text);
                    copy.textContent = "¡Copiado!";
                    setTimeout(() => { copy.textContent = "Copiar"; }, 1500);
                } catch {
                    copy.textContent = "No se pudo copiar";
                }
            });

            item.append(date, text, copy);
            list.append(item);
        });
    }

    // ==========================================
    // PESTAÑAS E INTERFAZ
    // ==========================================
    function initTabs(tabAttr, panelAttr) {
        const tabs = document.querySelectorAll(`[${tabAttr}]`);
        const panels = document.querySelectorAll(`[${panelAttr}]`);

        tabs.forEach((tab) => {
            tab.addEventListener("click", () => {
                const target = tab.getAttribute(tabAttr);
                tabs.forEach((t) => {
                    const active = t === tab;
                    t.classList.toggle("active", active);
                    t.setAttribute("aria-selected", String(active));
                });
                panels.forEach((panel) => {
                    panel.classList.toggle("hidden", panel.getAttribute(panelAttr) !== target);
                });
            });
        });
    }

    function showResult(text) {
        document.getElementById("av-empty").classList.add("hidden");
        document.getElementById("av-result").classList.remove("hidden");
        document.getElementById("av-result-text").value = text;
        document.getElementById("av-copy").textContent = "Copiar resultado";
        document.getElementById("av-copy-feedback").textContent = "";
        document.getElementById("av-generate").textContent = "Dame otro avistamiento";
    }

    async function copyResult() {
        const textarea = document.getElementById("av-result-text");
        const feedback = document.getElementById("av-copy-feedback");
        try {
            await navigator.clipboard.writeText(textarea.value);
            document.getElementById("av-copy").textContent = "¡Copiado!";
            feedback.textContent = "El avistamiento se copió al portapapeles.";
        } catch {
            textarea.focus();
            textarea.select();
            feedback.textContent = "El texto quedó seleccionado. Usa Ctrl+C o Cmd+C para copiarlo.";
        }
    }

    document.addEventListener("DOMContentLoaded", () => {
        initTabs("data-admin-tab", "data-admin-view");
        initTabs("data-av-tab", "data-av-panel");

        document.getElementById("av-pokemon-count").textContent = `${STAGES.reduce((sum, stage) => sum + stage.pokemon.length, 0)} Pokémon`;
        document.getElementById("av-shiny-chance").textContent = `${SHINY_PROBABILITY * 100}% shiny`;

        document.getElementById("av-generate").addEventListener("click", () => {
            const text = formatEncounter(generateEncounter());
            showResult(text);
            saveToHistory(text);
        });
        document.getElementById("av-copy").addEventListener("click", copyResult);
        document.getElementById("av-clear-history").addEventListener("click", clearHistory);

        renderHistory();
    });
})();
