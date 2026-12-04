// logros.js - Catálogo y cálculo automático de logros. Lo usan trainer.js y el panel de admin.
// Los logros son acumulados. En cada cierre de bimestre se guardan los que ya se tienen,
// así no se pierden aunque después se libere o intercambie un Pokémon.

(() => {
  const PAGE = 1000; // Supabase entrega como máximo 1000 filas por consulta.
  const REGIONS = ["Kanto", "Johto", "Hoenn", "Sinnoh", "Unova", "Kalos", "Alola", "Galar", "Paldea"];
  const REGION_LAST_DEX = [151, 251, 386, 493, 649, 721, 809, 898, 1025];
  const TYPES_EN = {
    normal: "normal", fire: "fuego", water: "agua", grass: "planta", electric: "electrico", ice: "hielo",
    fighting: "lucha", poison: "veneno", ground: "tierra", flying: "volador", psychic: "psiquico", bug: "bicho",
    rock: "roca", ghost: "fantasma", dragon: "dragon", dark: "siniestro", steel: "acero", fairy: "hada"
  };
  const ALL_TYPES = Object.values(TYPES_EN);

  // ---------- Catálogo ----------
  const steps = (key, metric, amounts, text) => amounts.map(n => ({ id: `${key}-${n}`, label: text(n), metric, need: n }));
  const typeGoal = (label, key) => ({ id: `tipo-${key}-10`, label: `10 Pokémon de tipo ${label}`, metric: `type:${key}`, need: 10 });
  const regionGoal = (region, n) => ({ id: `region-${region.toLowerCase()}-${n}`, label: `${n} Pokémon de ${region}`, metric: `region:${region}`, need: n });

  const GROUPS = [
    { name: "💰 Dinero", goals: steps("gasto", "spent", [1000, 2000, 5000, 10000, 20000], n => `Gasta ₽${n.toLocaleString("es-ES", { useGrouping: "always" })}`) },
    { name: "🥚 Eclosión", goals: steps("eclosion", "hatched", [1, 3, 5, 10], n => `Eclosiona ${n}`) },
    { name: "✨ Pokémon shiny", goals: steps("shiny", "shiny", [1, 3, 5, 10], n => `Obtén ${n} shiny`) },
    { name: "💥 Evolución", goals: steps("evolucion", "evolved", [1, 3, 5, 10, 15], n => `Evoluciona ${n}`) },
    { name: "📘 Pokédex comunitaria", goals: steps("pokedex", "pokedex", [1, 3, 5, 10, 15], n => `Registra ${n} en la Pokédex`) },
    { name: "🎨 Pokémon por tipo", goals: [
      ["normal", "normal"], ["hierro", "acero"], ["fantasma", "fantasma"], ["psíquico", "psiquico"], ["siniestro", "siniestro"],
      ["planta", "planta"], ["fuego", "fuego"], ["hada", "hada"], ["dragón", "dragon"], ["veneno", "veneno"], ["tierra", "tierra"],
      ["hielo", "hielo"], ["agua", "agua"], ["bicho", "bicho"], ["eléctrico", "electrico"],
      ["lucha", "lucha"], ["roca", "roca"], ["volador", "volador"]
    ].map(([label, key]) => typeGoal(label, key)) },
    { name: "🗺️ Pokémon por región", goals: REGIONS.flatMap(r => [regionGoal(r, 10), regionGoal(r, 15)]) },
    { name: "⭐ Singulares", goals: [
      { id: "cada-region", label: "1 Pokémon de cada región", metric: "regionsOwned", need: REGIONS.length },
      { id: "cada-tipo", label: "1 Pokémon de cada tipo", metric: "typesOwned", need: ALL_TYPES.length },
      ...steps("pokewords", "pokewords", [5, 10], n => `Registra ${n} Pokéwords`),
      ...steps("quest", "quest", [10], n => `Registra ${n} Quest`)
    ] },
    { name: "🤝 Intercambios", goals: [{ id: "primer-intercambio", label: "Primer intercambio", metric: "trades", need: 1 }] },
    { name: "🦴 Fósiles", goals: [{ id: "primer-fosil", label: "Primer fósil reanimado", metric: "fossils", need: 1 }] }
  ];
  const GOALS = GROUPS.flatMap(g => g.goals);
  const LABEL_BY_ID = new Map(GOALS.map(g => [g.id, g.label]));

  // ---------- Pokémon ----------
  const validDate = v => {
    const d = v ? new Date(v) : null;
    return d && !Number.isNaN(d.getTime()) ? d : null;
  };
  const normType = t => {
    const s = String(t || "").toLowerCase().trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return TYPES_EN[s] || s;
  };

  function ownedPokemon(game) {
    const list = [];
    if (Array.isArray(game?.party_data)) list.push(...game.party_data);
    (game?.box_data?.boxes || []).forEach(b => { if (Array.isArray(b)) list.push(...b); });
    return list.filter(p => p && typeof p === "object");
  }

  // Las formas especiales usan ids desde 10001: se busca el número de su especie base por nombre.
  let speciesPromise = null;
  function loadSpecies() {
    speciesPromise ||= fetch("https://pokeapi.co/api/v2/pokemon-species?limit=2000")
      .then(r => { if (!r.ok) throw new Error("PokeAPI no respondió"); return r.json(); })
      .then(d => new Map(d.results.map(s => [s.name, Number(s.url.split("/").filter(Boolean).pop())])))
      .catch(e => { speciesPromise = null; throw e; });
    return speciesPromise;
  }
  const pokeName = p => String(p.nombre || "").toLowerCase().trim().replace(/ /g, "-");
  function dexOf(p, species) {
    const id = Number(p.id) || 0;
    if (id > 0 && id < 10000) return id;
    const parts = pokeName(p).split("-");
    while (parts.length) {
      const found = species?.get(parts.join("-"));
      if (found) return found;
      parts.pop();
    }
    return 0;
  }
  function regionOf(p, dex) {
    const form = pokeName(p).match(/-(alola|galar|hisui|paldea)(-|$)/);
    if (form) return form[1].charAt(0).toUpperCase() + form[1].slice(1);
    if (!dex || (dex >= 899 && dex <= 905)) return null; // 899-905 son de Hisui.
    return REGIONS[REGION_LAST_DEX.findIndex(last => dex <= last)] || null;
  }

  // ---------- Cálculo ----------
  // Con "cutoff" solo se cuenta lo anterior a esa fecha; lo que no tiene fecha se toma como anterior.
  function computeIds(src, species, cutoff) {
    const inTime = v => {
      const d = validDate(v);
      return !cutoff || !d || d < cutoff;
    };
    const logs = src.logs.filter(l => inTime(l.created_at));
    const count = type => logs.filter(l => l.activity_type === type).length;
    const m = {
      spent: logs.reduce((sum, l) => {
        const money = Number(l.money_reward) || 0;
        return sum + (l.activity_type === "purchase" ? Math.abs(money) : Math.max(0, -money));
      }, 0),
      // El registro o la tabla de incubaciones, lo que tenga más (hay huevos antiguos sin registro).
      hatched: Math.max(count("hatch"), src.eggs.filter(e => inTime(e.hatch_date)).length),
      evolved: count("evolution"),
      pokedex: src.discoveries.filter(d => inTime(d.created_at)).length,
      pokewords: count("pokewords"),
      quest: count("quest"),
      trades: logs.filter(l => l.activity_type === "trade" && (l.activity_name || "").startsWith("Intercambió exitosamente")).length,
      // Aún no existe la opción de revivir fósiles: se contará cuando se registre con este tipo.
      fossils: count("fossil_revive"),
      shiny: 0
    };
    const types = new Set(), regions = new Set();
    const add = key => { m[key] = (m[key] || 0) + 1; };

    src.pokemon.filter(p => inTime(p.registrationDate)).forEach(p => {
      if (p.isShiny) m.shiny++;
      new Set((Array.isArray(p.tipos) ? p.tipos : []).map(normType)).forEach(t => {
        add(`type:${t}`);
        if (ALL_TYPES.includes(t)) types.add(t);
      });
      const dex = dexOf(p, species);
      const region = regionOf(p, dex);
      if (region) {
        add(`region:${region}`);
        if (REGIONS.includes(region)) regions.add(region);
      }
    });
    m.typesOwned = types.size;
    m.regionsOwned = regions.size;
    return GOALS.filter(g => (m[g.metric] || 0) >= g.need).map(g => g.id);
  }

  function evaluate(src, species) {
    // Logros guardados en cierres anteriores.
    const saved = new Set();
    let hasSaved = false;
    src.logs.forEach(l => {
      if (l.activity_type !== "bimonthly_close") return;
      try {
        const ids = JSON.parse(l.activity_name).achievementIds;
        if (Array.isArray(ids)) { hasSaved = true; ids.forEach(id => saved.add(id)); }
      } catch (e) { /* cierre antiguo en texto plano */ }
    });

    const all = new Set([...saved, ...computeIds(src, species, null)]);
    // Sin logros guardados todavía, se reconstruye por fechas lo que había en el último cierre.
    let before = saved;
    if (!hasSaved && src.cutoff) before = new Set(computeIds(src, species, src.cutoff));

    const ordered = GOALS.filter(g => all.has(g.id)).map(g => g.id);
    const fresh = ordered.filter(id => !before.has(id));
    return { ids: ordered, fresh, freshText: fresh.map(id => LABEL_BY_ID.get(id)).join(", ") || "Ningún logro nuevo" };
  }

  // ---------- Lectura ----------
  async function readAll(build) {
    const rows = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await build().range(from, from + PAGE - 1);
      if (error) throw error;
      rows.push(...(data || []));
      if (!data || data.length < PAGE) return rows;
    }
  }

  // Sin userId calcula los logros de todos. Devuelve Map(id -> { ids, fresh, freshText }).
  async function load(userId) {
    const db = window.supabaseClient;
    const forUser = (q, col) => (userId ? q.eq(col, userId) : q);
    const [games, inventories, logs, eggs, discoveries] = await Promise.all([
      readAll(() => forUser(db.from("user_game_data").select("id, trainer_name, box_data, party_data"), "id").order("id")),
      readAll(() => forUser(db.from("trainer_inventory").select("user_id, inventory"), "user_id").order("user_id")),
      readAll(() => forUser(db.from("trainer_log").select("id, user_id, activity_type, activity_name, money_reward, created_at"), "user_id").order("id")),
      readAll(() => forUser(db.from("trainer_incubations").select("id, user_id, hatch_date").eq("hatched", true), "user_id").order("id")),
      // Sin filtrar por usuario: los registros antiguos solo tienen el nombre.
      readAll(() => db.from("sorelle_discoveries").select("*").order("pokedex_id").order("trainer_name").order("user_id"))
    ]);

    const sources = new Map(games.map(g => [g.id, { name: g.trainer_name, pokemon: ownedPokemon(g), logs: [], eggs: [], discoveries: [], cutoff: null }]));
    const idByName = new Map(games.filter(g => g.trainer_name).map(g => [g.trainer_name, g.id]));
    inventories.forEach(r => { const s = sources.get(r.user_id); if (s) s.cutoff = validDate(r.inventory?.economy?.lastClosedAt); });
    logs.forEach(l => sources.get(l.user_id)?.logs.push(l));
    eggs.forEach(e => sources.get(e.user_id)?.eggs.push(e));
    discoveries.forEach(d => sources.get(d.user_id || idByName.get(d.trainer_name))?.discoveries.push(d));

    const needsSpecies = [...sources.values()].some(s => s.pokemon.some(p => !(Number(p.id) > 0 && Number(p.id) < 10000)));
    const species = needsSpecies ? await loadSpecies() : null;
    return new Map([...sources].map(([id, src]) => [id, evaluate(src, species)]));
  }

  window.Logros = { GROUPS, GOALS, LABEL_BY_ID, load };
})();
