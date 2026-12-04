// admin-logros.js - Pestaña "Logros" del panel de admin. Requiere logros.js y admin.js.

(() => {
    const $id = id => document.getElementById(id);
    let results = null; // [{ name, ids:Set, fresh:Set }]
    let mode = "players";
    let loading = false;

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    async function refresh() {
        if (loading) return;
        loading = true;
        $id("btn-ach-refresh").disabled = true;
        $id("ach-list").textContent = "Calculando logros...";
        try {
            const data = await Logros.load();
            results = allPlayers.filter(p => data.has(p.id)).map(p => {
                const r = data.get(p.id);
                return { name: p.trainer_name || "Sin Nombre", ids: new Set(r.ids), fresh: new Set(r.fresh) };
            });
            render();
        } catch (e) {
            console.error("Error al calcular los logros:", e);
            $id("ach-list").textContent = `No se pudieron calcular los logros: ${e.message}`;
        } finally {
            loading = false;
            $id("btn-ach-refresh").disabled = false;
        }
    }

    function dropdown(title, badge) {
        const details = el("details", "admin-poke-dropdown ach-item");
        const summary = el("summary");
        summary.append(el("span", "", title), el("strong", "", badge));
        details.appendChild(summary);
        return details;
    }

    function renderPlayers(list, term) {
        const total = Logros.GOALS.length;
        results.filter(r => r.name.toLowerCase().includes(term))
            .sort((a, b) => b.ids.size - a.ids.size || a.name.localeCompare(b.name))
            .forEach(r => {
                const box = dropdown(r.name, `${r.ids.size} / ${total}${r.fresh.size ? ` (${r.fresh.size} este bimestre)` : ""}`);
                if (r.ids.size === 0) box.appendChild(el("p", "ach-empty", "Todavía no tiene logros."));
                Logros.GROUPS.forEach(g => {
                    const won = g.goals.filter(x => r.ids.has(x.id));
                    if (won.length === 0) return;
                    const row = el("div", "ach-group");
                    row.appendChild(el("strong", "", g.name));
                    won.forEach(x => row.appendChild(el("span", r.fresh.has(x.id) ? "ach-chip ach-new" : "ach-chip", x.label)));
                    box.appendChild(row);
                });
                list.appendChild(box);
            });
    }

    function renderGoals(list, term) {
        Logros.GROUPS.forEach(g => {
            const goals = g.goals.filter(x => `${g.name} ${x.label}`.toLowerCase().includes(term));
            if (goals.length === 0) return;
            list.appendChild(el("h4", "ach-title", g.name));
            goals.forEach(x => {
                const who = results.filter(r => r.ids.has(x.id));
                const box = dropdown(x.label, `${who.length} de ${results.length}`);
                const row = el("div", "ach-group");
                if (who.length === 0) row.appendChild(el("span", "ach-empty", "Nadie lo tiene todavía."));
                who.forEach(r => row.appendChild(el("span", r.fresh.has(x.id) ? "ach-chip ach-new" : "ach-chip", r.name)));
                box.appendChild(row);
                list.appendChild(box);
            });
        });
    }

    function render() {
        if (!results) return;
        const list = $id("ach-list");
        const term = $id("ach-search").value.toLowerCase().trim();
        list.textContent = "";
        if (mode === "players") renderPlayers(list, term); else renderGoals(list, term);
        if (!list.childElementCount) list.textContent = "Sin resultados.";
    }

    document.addEventListener("DOMContentLoaded", () => {
        document.querySelector('[data-admin-tab="achievements"]').addEventListener("click", () => { if (!results) refresh(); });
        $id("btn-ach-refresh").addEventListener("click", refresh);
        $id("ach-search").addEventListener("input", render);
        $id("ach-mode").addEventListener("change", e => {
            mode = e.target.value;
            $id("ach-search").value = "";
            $id("ach-search").placeholder = mode === "players" ? "Buscar participante..." : "Buscar logro...";
            render();
        });
    });
})();
