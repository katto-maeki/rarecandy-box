// admin-bimestre.js - Cierre de bimestre desde el panel de admin (uno o varios usuarios).
// Aplica las mismas reglas que "Cerrar Bimestre" en trainer.js:
//   ahorros = ahorros + ingreso - gastado; ingreso y gastado vuelven a 0.
// Usa constantes y helpers de admin.js, que debe cargarse antes.

(() => {
    const $id = id => document.getElementById(id);
    const RECENT_CLOSE_DAYS = 30; // Aviso si el usuario cerró hace poco.
    let rows = [];      // { id, name, eco, recent, status } por usuario
    let running = false;

    const num = v => Number(v) || 0;
    const money = v => `₽${num(v).toLocaleString()}`;
    const validDate = v => {
        const d = v ? new Date(v) : null;
        return d && !Number.isNaN(d.getTime()) ? d : null;
    };
    const balanceOf = eco => num(eco.savings) + num(eco.biIncome) - num(eco.spent);
    const getChecks = () => Array.from(document.querySelectorAll("#bim-list input[type=checkbox]"));
    const getSelectedIds = () => getChecks().filter(c => c.checked && !c.disabled).map(c => c.value);

    // Lanza el error de Supabase en vez de ignorarlo.
    async function run(query) {
        const res = await query;
        if (res.error) throw res.error;
        return res;
    }

    // ---------- Ventana ----------
    async function openBimestreModal(preselectedId) {
        if (running) return;
        rows = [];
        $id("bim-search").value = preselectedId ? (allPlayers.find(p => p.id === preselectedId)?.trainer_name || "") : "";
        $id("bim-result").textContent = "";
        $id("bim-list").textContent = "Cargando usuarios...";
        updateSummary();
        openModal("modal-bimestre");

        try {
            const { data } = await run(window.supabaseClient.from(TRAINER_TABLE).select("user_id, inventory"));
            const inventories = new Map(data.map(r => [r.user_id, r.inventory]));
            rows = allPlayers.map(p => {
                const inv = inventories.get(p.id);
                const eco = inv ? (inv.economy || {}) : null;
                const last = validDate(eco?.lastClosedAt);
                return {
                    id: p.id,
                    name: p.trainer_name || "Sin Nombre",
                    eco,
                    last,
                    recent: !!last && Date.now() - last.getTime() < RECENT_CLOSE_DAYS * 86400000
                };
            });
            renderRows(preselectedId);
        } catch (e) {
            console.error("Error al cargar los inventarios:", e);
            $id("bim-list").textContent = `No se pudo cargar la lista: ${e.message}`;
        }
    }

    function renderRows(preselectedId) {
        const list = $id("bim-list");
        list.textContent = "";
        rows.forEach(r => {
            const label = document.createElement("label");
            label.className = "bim-row";
            label.dataset.id = r.id;

            const check = document.createElement("input");
            check.type = "checkbox";
            check.value = r.id;
            check.disabled = !r.eco;
            check.checked = !!r.eco && r.id === preselectedId;
            check.addEventListener("change", updateSummary);

            const info = document.createElement("span");
            info.className = "bim-row-info";
            const name = document.createElement("strong");
            name.textContent = r.name;
            const last = document.createElement("small");
            last.textContent = !r.eco ? "Sin inventario"
                : r.last ? `Último cierre: ${r.last.toLocaleDateString("es-ES")}${r.recent ? " (reciente)" : ""}`
                : "Nunca ha cerrado";
            last.classList.toggle("bim-recent", r.recent);
            info.append(name, last);

            const status = document.createElement("span");
            status.className = "bim-row-status";
            if (r.eco) {
                status.textContent = money(balanceOf(r.eco));
                status.title = `Ahorro ${money(r.eco.savings)} + Ingreso ${money(r.eco.biIncome)} - Gastado ${money(r.eco.spent)}`;
            }
            label.append(check, info, status);
            list.appendChild(label);
        });
        filterRows();
        updateSummary();
    }

    function filterRows() {
        const term = $id("bim-search").value.toLowerCase().trim();
        document.querySelectorAll("#bim-list .bim-row").forEach(el => {
            const r = rows.find(x => x.id === el.dataset.id);
            el.classList.toggle("hidden", !r.name.toLowerCase().includes(term));
        });
    }

    // Marca los visibles, salvo quienes cerraron hace poco (se pueden marcar a mano).
    function setVisibleChecked(checked) {
        getChecks().forEach(c => {
            if (c.disabled || c.closest(".bim-row").classList.contains("hidden")) return;
            if (checked && rows.find(r => r.id === c.value)?.recent) return;
            c.checked = checked;
        });
        updateSummary();
    }

    function updateSummary() {
        const n = getSelectedIds().length;
        $id("bim-count").textContent = `${n} seleccionado${n === 1 ? "" : "s"}`;
        $id("btn-bim-confirm").disabled = running || n === 0;
    }

    // ---------- Cierre ----------
    async function buildSummary(userId, inv, closedAt) {
        const eco = inv.economy;
        const cutoff = validDate(eco.lastClosedAt);
        const db = window.supabaseClient;

        let logQuery = db.from("trainer_log").select("activity_type").eq("user_id", userId).neq("activity_type", "bimonthly_close");
        let hatchQuery = db.from("trainer_incubations").select("*", { count: "exact", head: true }).eq("user_id", userId).eq("hatched", true);
        if (cutoff) {
            logQuery = logQuery.gte("created_at", cutoff.toISOString());
            hatchQuery = hatchQuery.gte("hatch_date", cutoff.toISOString());
        }
        const [{ data: game }, { data: logs }, { count: hatched }, logros] = await Promise.all([
            run(db.from(GAME_TABLE).select("box_data, party_data").eq("id", userId).maybeSingle()),
            run(logQuery),
            run(hatchQuery),
            Logros.load(userId)
        ]);
        const achievements = logros.get(userId) || { ids: [], freshText: "Ningún logro nuevo" };

        const pokemon = [];
        if (Array.isArray(game?.party_data)) pokemon.push(...game.party_data);
        if (Array.isArray(game?.box_data?.boxes)) game.box_data.boxes.forEach(b => { if (Array.isArray(b)) pokemon.push(...b); });

        const types = {};
        pokemon.forEach(p => {
            if (!p || !Array.isArray(p.tipos) || !p.tipos[0]) return;
            if (cutoff) {
                const registered = validDate(p.registrationDate);
                if (!registered || registered < cutoff) return;
            }
            const t = p.tipos[0].toLowerCase().trim();
            types[t] = (types[t] || 0) + 1;
        });

        const activities = {};
        logs.forEach(l => {
            const t = l.activity_type || "otros";
            activities[t] = (activities[t] || 0) + 1;
        });

        const items = Object.entries({ ...(inv.items || {}), ...(inv.balls || {}) }).filter(([, n]) => n > 0);
        const savings = balanceOf(eco);
        return {
            displayTitle: `Cierre de Bimestre (Ahorros acumulados: ${money(savings)})`,
            income: num(eco.biIncome),
            savings,
            types: Object.entries(types).map(([t, n]) => `Tipo ${t.charAt(0).toUpperCase() + t.slice(1)} (+${n})`).join(", ") || "Ningún Pokémon registrado",
            activities: Object.entries(activities).map(([a, n]) => `${ACTIVITY_TYPE_INFO[a]?.label || a} (+${n})`).join(", ") || "No se registraron actividades",
            items: items.map(([k, n]) => `${LABELS[k] || k} (${n})`).join(", ") || "Mochila vacía",
            hatched: hatched || 0,
            achievements: achievements.freshText,
            achievementIds: achievements.ids,
            closedByAdmin: true,
            closedAt
        };
    }

    async function readInventory(userId) {
        const { data } = await run(window.supabaseClient.from(TRAINER_TABLE).select("inventory").eq("user_id", userId).maybeSingle());
        if (!data?.inventory) throw new Error("no tiene inventario");
        return { ...data.inventory, economy: data.inventory.economy || {} };
    }

    async function closeUserPeriod(userId, shownLastClosedAt) {
        const db = window.supabaseClient;
        const closedAt = new Date().toISOString();
        const before = await readInventory(userId);
        if ((before.economy.lastClosedAt || null) !== (shownLastClosedAt || null)) {
            throw new Error("ya se cerró mientras tenías esta ventana abierta");
        }
        const summary = await buildSummary(userId, before, closedAt);

        // Primero el registro: si la base de datos lo rechaza, el dinero no se toca.
        const { data: log } = await run(db.from("trainer_log").insert({
            user_id: userId,
            activity_type: "bimonthly_close",
            activity_name: JSON.stringify(summary),
            money_reward: 0,
            xp_reward: 0
        }).select("id").single());

        try {
            // Se relee justo antes de guardar para no pisar una compra o recompensa de último momento.
            const inv = await readInventory(userId);
            if (["savings", "biIncome", "spent"].some(k => num(inv.economy[k]) !== num(before.economy[k])) ||
                (inv.economy.lastClosedAt || null) !== (before.economy.lastClosedAt || null)) {
                throw new Error("su saldo cambió durante el cierre; inténtalo de nuevo");
            }
            inv.economy = { ...inv.economy, savings: summary.savings, biIncome: 0, spent: 0, lastClosedAt: closedAt };
            const { data: saved } = await run(db.from(TRAINER_TABLE)
                .update({ inventory: inv, updated_at: closedAt }).eq("user_id", userId).select("user_id"));
            if (!saved?.length) throw new Error("sin permiso para guardar su inventario");
        } catch (e) {
            const { data: undone, error } = await db.from("trainer_log").delete().eq("id", log.id).select("id");
            if (error || !undone?.length) {
                throw new Error(`${e.message}. Además quedó un registro de cierre que no se pudo borrar (id ${log.id})`);
            }
            throw e;
        }
        return closedAt;
    }

    async function confirmClose() {
        const ids = getSelectedIds();
        if (running || ids.length === 0) return;

        const chosen = rows.filter(r => ids.includes(r.id));
        const recent = chosen.filter(r => r.recent).map(r => r.name);
        const who = chosen.length === 1 ? chosen[0].name : `${chosen.length} usuarios`;
        if (!confirm(`¿Cerrar el bimestre de ${who}?\n\nSu saldo pasará a ahorros, y su ingreso y gastado volverán a 0. No se puede deshacer.` +
            (recent.length ? `\n\nOJO: ya cerraron hace menos de ${RECENT_CLOSE_DAYS} días: ${recent.join(", ")}.` : ""))) return;

        running = true;
        $id("btn-bim-cancel").disabled = true;
        getChecks().forEach(c => { c.disabled = true; });
        updateSummary();

        let ok = 0;
        const failed = [];
        for (const r of chosen) {
            $id("bim-result").textContent = `Cerrando ${ok + failed.length + 1} de ${chosen.length}: ${r.name}...`;
            const check = getChecks().find(c => c.value === r.id);
            const status = check.closest(".bim-row").querySelector(".bim-row-status");
            try {
                const closedAt = await closeUserPeriod(r.id, r.eco.lastClosedAt);
                r.eco.lastClosedAt = closedAt;
                r.recent = true;
                ok++;
                check.checked = false;
                status.textContent = "✅ Cerrado";
            } catch (e) {
                console.error(`Error al cerrar el bimestre de ${r.name}:`, e);
                failed.push(`${r.name}: ${e.message}`);
                status.textContent = "❌ Error";
                status.title = e.message;
            }
        }

        // Los que fallaron quedan marcados para reintentar; los cerrados, bloqueados.
        running = false;
        $id("btn-bim-cancel").disabled = false;
        getChecks().forEach(c => {
            const r = rows.find(x => x.id === c.value);
            c.disabled = !r.eco || c.closest(".bim-row").querySelector(".bim-row-status").textContent.startsWith("✅");
        });
        updateSummary();
        $id("bim-result").textContent = `Cerrados: ${ok} de ${chosen.length}.` + (failed.length ? `\nCon error:\n${failed.join("\n")}` : "");

        // Refresca la ficha abierta sin perder la selección de la lista.
        if (selectedPlayerFullData && ids.includes(selectedPlayerFullData.id)) {
            await selectPlayer(selectedPlayerFullData.id, document.querySelector(".player-row.active"));
        }
    }

    document.addEventListener("DOMContentLoaded", () => {
        $id("btn-bim-all").addEventListener("click", () => openBimestreModal(null));
        $id("btn-bim-one").addEventListener("click", () => { if (selectedPlayerFullData) openBimestreModal(selectedPlayerFullData.id); });
        $id("btn-bim-cancel").addEventListener("click", () => closeModal("modal-bimestre"));
        $id("btn-bim-confirm").addEventListener("click", confirmClose);
        $id("btn-bim-check").addEventListener("click", () => { if (!running) setVisibleChecked(true); });
        $id("btn-bim-uncheck").addEventListener("click", () => { if (!running) setVisibleChecked(false); });
        $id("bim-search").addEventListener("input", filterRows);
    });
})();
