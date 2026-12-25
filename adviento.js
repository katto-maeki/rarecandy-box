/* Calendario de Adviento: el servidor decide fechas, sorteos y entregas (sql/adviento.sql). */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const SHEET = "img/navidad-tileset.png", SHEET_W = 416, SHEET_H = 384;
  // Recortes del tileset [x, y, ancho, alto] en píxeles originales.
  const SPRITES = {
    garland: [75, 98, 74, 13], lights: [64, 130, 48, 12], wreath: [7, 102, 18, 19],
    stocking: [50, 101, 13, 18], stocking2: [48, 129, 15, 22], tree: [214, 97, 35, 79],
    candles: [289, 298, 31, 21], candlesGold: [321, 296, 31, 23], teddy: [113, 139, 14, 19],
    nutcracker: [307, 249, 13, 38], poinsettia: [101, 327, 20, 20]
  };
  const GIFTS = [[1, 172, 14, 19], [20, 172, 9, 19], [35, 176, 10, 15], [49, 177, 13, 14], [65, 180, 15, 11],
    [1, 268, 14, 19], [20, 268, 9, 19], [35, 272, 10, 15], [49, 273, 13, 14], [65, 276, 15, 11]];
  const BIG_GIFTS = { 25: [82, 177, 21, 14], 31: [82, 273, 21, 14] };
  // Escondites de la escena (960×560): [x, y de la base, inclinación]. Alféizar, repisa, chimenea,
  // bajo el árbol, alfombra y rincones del suelo.
  const SPOTS = [[95, 220, 0], [170, 220, -4], [322, 150, 0], [366, 150, 3], [728, 166, 0], [878, 166, -3],
    [412, 372, -6], [448, 394, 4], [520, 396, -3], [556, 374, 6], [392, 414, -8], [70, 374, 0], [150, 432, 5],
    [232, 452, -5], [95, 505, -3], [205, 540, 6], [310, 488, 0], [362, 544, -6], [580, 470, 4], [640, 410, -4],
    [645, 545, 3], [525, 548, -2], [425, 540, 7], [722, 472, 5], [795, 452, -3], [878, 498, 6], [932, 376, 0],
    [935, 545, -5], [712, 380, -4]];
  // Qué número va en cada escondite (desordenado a propósito: hay que buscarlo).
  const SPOT_DAYS = [17, 4, 22, 9, 13, 28, 1, 19, 11, 6, 26, 14, 2, 24, 8, 30, 21, 5, 16, 10, 27, 3, 12, 20, 7, 29, 15, 23, 18];
  const PLACES = { 25: [490, 484, 0], 31: [800, 545, 0] };
  SPOT_DAYS.forEach((day, i) => { PLACES[day] = SPOTS[i]; });
  const POKE = "https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/pokemon/";
  const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const labels = { pending: "En revisión", approved: "Aprobado", rejected: "Corregir" };
  const HIDDEN_FEED_USERS = ["966a8f84-2440-4a40-a334-75d35764743e"];
  // Títulos de los prompts (uno por día).
  const PROMPTS = { 1: "Primera nevada", 2: "Trineo", 3: "Calcetines", 4: "Sorpresa", 5: "Carta", 6: "Ventisca", 7: "Muérdago",
    8: "Muñeco de nieve", 9: "Bolas de nieve", 10: "Chocolate caliente", 11: "Oferta", 12: "Villancicos", 13: "Taller", 14: "Pista de hielo",
    15: "Luces", 16: "Amigo secreto", 17: "Aurora", 18: "Chimenea", 19: "Disfraz", 20: "Regreso a casa", 21: "Solsticio", 22: "Envoltorio",
    23: "Galletas", 24: "Nochebuena", 25: "Navidad", 26: "Huevo misterioso", 27: "Recuerdos", 28: "Inocentes", 29: "Propósitos",
    30: "Cuenta regresiva", 31: "Fuegos artificiales" };
  const promptName = n => "Prompt " + n + (PROMPTS[n] ? " · " + PROMPTS[n] : "");

  let state = null, busy = false, pending = null, storageKey = "", chooser = null, shinyList = null;
  const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const safeURL = value => {
    try { const url = new URL(value, location.href); return ["http:", "https:"].includes(url.protocol) ? url.href : ""; } catch { return ""; }
  };
  const date = value => new Date(value).toLocaleString("es", { dateStyle: "medium", timeStyle: "short" });
  const capitalize = text => String(text).charAt(0).toUpperCase() + String(text).slice(1);

  function sprite([x, y, w, h], scale, cls = "") {
    return '<span class="px ' + cls + '" style="--x:' + x + ';--y:' + y + ';--w:' + w + ';--h:' + h + ';--s:' + scale + '"></span>';
  }
  // Pokémon con gorrito: x, y = pies en la escena; foot y hat = línea de los pies y base del gorro dentro del sprite de 96×96.
  const FRIENDS = [
    { id: 25, x: 168, y: 384, foot: 70, hat: [44, 32], tilt: -8 },
    { id: 393, x: 322, y: 428, foot: 63, hat: [46, 30], tilt: -6 },
    { id: 133, x: 655, y: 496, foot: 68, hat: [42, 38], tilt: -8 },
    { id: 155, x: 830, y: 402, foot: 65, hat: [39, 38], tilt: -14 },
    { id: 363, x: 150, y: 502, foot: 65, hat: [43, 33], tilt: -6 }
  ];
  const HAT = ["..........www.", "....kkkkkkwwww", "...krrrrrrkwww", "..krrrRrrrk...", "..krrRrrrrk...", ".krrRrrrrrrk..", ".krrrrrrrrrk..", "kwwwwwwwwwwwk.", "kwwwwwwwwwwwk.", ".kkkkkkkkkkk.."];
  const HAT_COLORS = { k: "#3b1418", r: "#d42a3a", R: "#f2606a", w: "#fff8f0" };
  function paintFriends() {
    const hat = '<svg class="friend-hat" viewBox="0 0 14 10" shape-rendering="crispEdges">' + HAT.map((row, y) => [...row].map((c, x) =>
      HAT_COLORS[c] ? '<rect x="' + x + '" y="' + y + '" width="1" height="1" fill="' + HAT_COLORS[c] + '"/>' : "").join("")).join("") + '</svg>';
    $("room-friends").innerHTML = FRIENDS.map((f, i) => '<span class="friend" style="left:' + f.x + 'px;top:' + f.y + 'px;z-index:' + f.y + ';--foot:' + f.foot +
      ';--hx:' + f.hat[0] + ';--hy:' + f.hat[1] + ';--hat-tilt:' + f.tilt + 'deg;--delay:' + (-i * 0.7) + 's"><img src="' + POKE + f.id + '.png" alt="" onerror="this.parentNode.remove()">' + hat + '</span>').join("");
  }
  function paintStaticSprites() {
    document.querySelectorAll("[data-sprite]").forEach(el => {
      const [x, y, w, h] = SPRITES[el.dataset.sprite];
      el.style.cssText += ";--x:" + x + ";--y:" + y + ";--w:" + w + ";--h:" + h;
    });
  }

  // ---------- Fechas ----------
  const iso = (m, d) => state.year + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
  const dayStatus = day => {
    const target = iso(12, day);
    return state.today < target ? "before" : state.today === target ? "today" : "after";
  };
  const todayLabel = () => {
    const [, m, d] = state.today.split("-").map(Number);
    return "Hoy: " + d + " de " + MONTHS[m - 1];
  };

  // ---------- Mensajes y pestañas ----------
  function message(text, kind = "") {
    $("event-status").className = "event-status " + kind;
    $("event-status").textContent = text;
    $("event-status").hidden = !text;
  }
  function noticeRetry() {
    message("Hay una operación sin confirmar. Recupera su resultado antes de continuar; no se repetirá el sorteo.", "error");
    const button = document.createElement("button");
    button.className = "event-button secondary";
    button.textContent = "Recuperar resultado";
    button.onclick = () => mutate(pending.action, pending.payload, true);
    $("event-status").append(button);
  }
  function tabs(id) {
    document.querySelectorAll("[data-tab]").forEach(button => {
      const active = button.dataset.tab === id;
      button.setAttribute("aria-selected", String(active));
      button.tabIndex = active ? 0 : -1;
      $("panel-" + button.dataset.tab).hidden = !active;
    });
  }
  function openDialog(id) {
    if (["prompt-dialog", "choose-dialog"].includes(id) && (!state || busy || pending)) return;
    if (id === "prompt-dialog") populatePrompt();
    $(id).querySelector(".dialog-error")?.remove();
    if (!$(id).open) $(id).showModal();
  }

  // ---------- Datos derivados ----------
  const submission = day => state.submissions.find(s => s.prompt === day);
  const gift = (day, kind = "pool") => state.gifts.find(g => g.day === day && g.kind === kind);
  // Días cuyo regalo sale de la bolsa (todos menos el 25 y el 31, que son regalos especiales para todos).
  const isPoolDay = day => state.pool_days.includes(day);

  // ---------- Prompts ----------
  function showSubmission(s) {
    const rejected = s.status === "rejected";
    $("submission-title").textContent = promptName(s.prompt) + " (" + s.format + ")";
    $("submission-status").innerHTML = escape(labels[s.status]) + ' · <a href="' + escape(safeURL(s.url)) + '" target="_blank" rel="noopener noreferrer">Ver publicación ↗</a>' +
      (s.status === "pending" && isPoolDay(s.prompt) ? "<br>Cuando se apruebe, podrás abrir el regalo " + s.prompt + "." : "");
    $("submission-note").hidden = !rejected || !s.note;
    $("submission-note-text").textContent = s.note || "";
    $("submission-help").hidden = !rejected;
    $("submission-resend").hidden = !rejected;
    $("submission-resend").dataset.prompt = s.prompt;
    openDialog("submission-dialog");
  }
  function populatePrompt(number) {
    const previous = number || Number($("prompt-number").value);
    const available = state.prompt_days.filter(n => !state.submissions.some(s => s.prompt === n && s.status !== "rejected"));
    $("prompt-number").innerHTML = available.map(n => '<option value="' + n + '">' + escape(promptName(n)) + '</option>').join("");
    if (available.includes(previous)) $("prompt-number").value = previous;
    fillSubmission();
  }
  function fillSubmission() {
    const existing = submission(Number($("prompt-number").value));
    $("prompt-url").value = existing?.url || "";
    // Cuentan los dibujos en revisión y aprobados; los rechazados liberan su lugar.
    const max = state.max_drawings, used = state.submissions.filter(s => s.format === "dibujo" && s.status !== "rejected").length;
    const full = used >= max;
    $("prompt-format").querySelector('option[value="dibujo"]').disabled = full;
    $("drawing-hint").textContent = "Dibujos usados: " + used + " de " + max + (full ? ". Ya llegaste al máximo: los demás prompts deben ser narrativa." : ".");
    $("prompt-format").value = existing?.format === "dibujo" && !full ? "dibujo" : "narrativa";
  }
  const submitOpen = () => state && state.today >= iso(12, 1) && state.today <= iso(12, 31);

  function controls() {
    const locked = busy || !!pending || !state;
    $("adviento").setAttribute("aria-busy", String(busy));
    $("register-prompt").disabled = locked || !submitOpen() ||
      state.submissions.filter(s => s.status !== "rejected").length >= state.prompt_days.length;
    $("register-prompt").title = state && !submitOpen() ? "Los prompts se registran del 1 al 31 de diciembre" : "";
    document.querySelectorAll("#prompt-form button, .review-actions button, #claim-pokemon").forEach(b => b.disabled = locked);
    if (chooser) $("claim-pokemon").disabled = locked || !document.querySelector('input[name="choose"]:checked');
    $("refresh-admin").disabled = busy;
  }

  // ---------- Escena ----------
  function giftState(day) {
    if (!isPoolDay(day)) {
      const s = dayStatus(day);
      const claimed = day === 25 ? !!gift(25, "baby") : !!gift(31, "shiny");
      const extra = day === 25 && state.approved >= 15 && !gift(25, "legendary");
      if (claimed && !extra) return "opened";
      if (s === "today") return "ready";
      return s === "before" ? "locked" : claimed ? "opened" : "expired";
    }
    if (gift(day)) return "opened";
    const s = submission(day);
    if (!s) return "empty";
    return s.status === "approved" ? "ready" : s.status;
  }
  const GIFT_TEXT = { empty: "Registrar prompt", pending: "En revisión", rejected: "Corregir", ready: "¡Ábreme!", opened: "Abierto", locked: "Se abre ese día", expired: "Ya pasó" };
  function giftFace(day, st) {
    if (st === "opened") {
      if (isPoolDay(day)) {
        const g = gift(day);
        return '<img class="gift-prize" src="' + escape(safeURL(g?.gift?.image)) + '" alt="" loading="lazy">';
      }
      const poke = day === 25 ? (gift(25, "legendary") || gift(25, "baby")) : gift(31, "shiny");
      return '<img class="gift-prize poke" src="' + escape(safeURL(poke?.pokemon?.sprite)) + '" alt="" loading="lazy">';
    }
    if (BIG_GIFTS[day]) return sprite(BIG_GIFTS[day], 4, "gift-box");
    return sprite(GIFTS[(day * 7) % GIFTS.length], 3, "gift-box");
  }
  function renderFloor() {
    $("gift-floor").innerHTML = Array.from({ length: 31 }, (_, i) => {
      const day = i + 1, st = giftState(day), special = !isPoolDay(day);
      const what = special ? "Regalo sorpresa para todos, solo el " + day + " de diciembre" : promptName(day);
      const [gx, gy, tilt] = PLACES[day];
      return '<li class="gift-slot' + (special ? " special" : "") + '" style="--gx:' + gx + ';--gy:' + gy + ';--tilt:' + tilt + 'deg"><button type="button" class="gift ' + st + '" data-day="' + day + '" aria-label="Regalo ' + day + '. ' +
        escape(what) + '. ' + GIFT_TEXT[st] + '">' + giftFace(day, st) + '<span class="gift-tag">' + day + '</span>' +
        (special && st !== "opened" ? '<span class="gift-ribbon">' + (st === "ready" ? "¡Hoy!" : "Para todos") + '</span>' : "") + '</button></li>';
    }).join("");
  }
  function renderProgress() {
    const opened = state.gifts.length;
    $("stat-registered").textContent = state.registered + "/" + state.prompt_days.length;
    $("stat-approved").textContent = state.approved;
    $("stat-opened").textContent = opened;
    const r = Math.min(state.approved, 15);
    $("legend-goal-count").textContent = r + "/15";
    $("legend-bar").setAttribute("aria-valuenow", String(r));
    $("legend-bar").querySelector("span").style.width = (r / 15 * 100) + "%";
    const s25 = dayStatus(25), hasLegend = !!gift(25, "legendary");
    // Sin decir qué hay dentro: el contenido del 25 y del 31 es sorpresa.
    $("legend-goal-text").textContent = hasLegend ? "✓ Ya abriste tu regalo extra." :
      state.approved >= 15 ? (s25 === "after" ? "Tenías 15 prompts aprobados, pero el regalo del 25 ya pasó." : s25 === "today" ? "¡Lo tienes! Abre el regalo 25 para descubrirlo." : "¡Lo tienes! El 25 te espera una sorpresa extra.") :
      s25 === "after" ? "El regalo del 25 ya pasó." : "Te faltan " + (15 - state.approved) + " prompt(s) aprobados antes de que acabe el 25 para desbloquear una sorpresa extra. Los que están en revisión todavía no cuentan.";
  }
  function render() {
    $("today-label").textContent = todayLabel();
    renderFloor();
    renderProgress();
    $("prompt-grid").innerHTML = state.prompt_days.map(n => {
      const s = submission(n);
      return '<button class="prompt-day ' + (s?.status || "") + '" data-prompt="' + n + '" aria-label="' + escape(promptName(n)) + ', ' +
        (labels[s?.status] || "Sin registrar") + '">' + n + '<em>' + escape(PROMPTS[n] || "") + '</em><small>' + (labels[s?.status] || "Registrar") + '</small></button>';
    }).join("");
    const feed = (state.feed || []).filter(f => !HIDDEN_FEED_USERS.includes(f.user_id));
    $("prompt-feed").innerHTML = feed.length ? feed.map(f => '<li><span aria-hidden="true">🎁</span><div><strong>' + escape(f.trainer_name) +
      '</strong> completó el <strong>prompt ' + f.prompt + (PROMPTS[f.prompt] ? ' · ' + escape(PROMPTS[f.prompt]) : '') + '</strong> · ' + escape(f.format) + ' · <a href="' + escape(safeURL(f.url)) +
      '" target="_blank" rel="noopener noreferrer">Ver ↗</a><small>' + escape(date(f.reviewed_at)) + '</small></div></li>').join("") :
      '<li class="prompt-feed-empty">Aún no hay prompts aprobados. ¡El primero puede ser el tuyo!</li>';
    const history = state.gifts.slice().sort((a, b) => new Date(b.opened_at) - new Date(a.opened_at));
    $("event-history").innerHTML = history.length ? history.map(g => '<div class="history-row gift-history"><img src="' +
      escape(safeURL(g.gift?.image || g.pokemon?.sprite)) + '" alt="" loading="lazy"><div>Regalo ' + g.day + ' · <strong>' +
      escape(g.gift?.name || ((g.pokemon?.nombre || "") + (g.pokemon?.isShiny ? " ✨" : ""))) + '</strong><small>' + escape(date(g.opened_at)) + '</small></div></div>').join("") :
      '<p>Aún no has abierto regalos.</p>';
    $("tab-admin").hidden = !state.admin;
    if (state.admin) renderAdmin();
    controls();
  }
  function renderAdmin() {
    $("review-list").innerHTML = state.pending.length ? state.pending.map(s => '<article class="submission-row"><div><strong>' + escape(s.trainer_name) +
      ' · ' + escape(promptName(s.prompt)) + '</strong><p>' + escape(s.format) + ' · <a target="_blank" rel="noopener noreferrer" href="' + escape(safeURL(s.url)) +
      '">Revisar publicación ↗</a></p></div><div class="review-actions"><input aria-label="Motivo si rechazas el prompt ' + s.prompt +
      '" data-note="' + s.id + '" placeholder="Motivo si rechazas" maxlength="500"><button class="event-button" data-review="' + s.id +
      '" data-decision="approved">Aprobar</button><button class="event-button secondary" data-review="' + s.id +
      '" data-decision="rejected">Rechazar</button></div></article>').join("") : '<p class="event-hint">No hay participaciones pendientes.</p>';
  }

  // ---------- Revelar regalo ----------
  function reveal(day, result) {
    const special = !isPoolDay(day);
    const box = special ? sprite(BIG_GIFTS[day], 6, "reveal-box") : sprite(GIFTS[(day * 7) % GIFTS.length], 6, "reveal-box");
    const prize = result.gift ? '<img class="reveal-prize" src="' + escape(safeURL(result.gift.image)) + '" alt="">' :
      '<img class="reveal-prize poke' + (result.pokemon?.isShiny ? " shiny" : "") + '" src="' + escape(safeURL(result.pokemon?.sprite)) + '" alt="">';
    $("reveal-title").textContent = "Regalo " + day;
    $("reveal-stage").className = "reveal-stage opening";
    $("reveal-stage").innerHTML = '<span class="reveal-glow"></span>' + box + prize;
    $("reveal-text").textContent = "";
    const text = result.gift ? "¡" + result.gift.name + "! " + (result.gift.description || "Ya está en tu mochila.") :
      "¡" + (result.pokemon?.nombre || "Tu Pokémon") + (result.pokemon?.isShiny ? " shiny" : "") + " llegó a tu caja! Nivel 1, " +
      (result.pokemon?.gender === "Sin género" ? "sin género" : result.pokemon?.gender?.toLowerCase()) + ", personalidad " + (result.pokemon?.personalidad || "al azar").toLowerCase() + ".";
    setTimeout(() => { $("reveal-stage").className = "reveal-stage opened"; $("reveal-text").textContent = text; }, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 900);
    openDialog("reveal-dialog");
  }
  function showOpened(day) {
    const g = isPoolDay(day) ? gift(day) : null;
    if (g) return reveal(day, { gift: g.gift });
    const list = day === 25 ? [gift(25, "baby"), gift(25, "legendary")].filter(Boolean) : [gift(31, "shiny")].filter(Boolean);
    if (list.length) reveal(day, { pokemon: list[list.length - 1].pokemon });
  }

  // ---------- Elegir Pokémon (25 y 31) ----------
  const CHOOSE = {
    baby: { eyebrow: "REGALO DEL 25 · PARA TODOS", title: "Elige tu Pokémon baby", intro: "Elige uno. Llega a tu caja en nivel 1, con género y personalidad al azar. Solo hoy." },
    legendary: { eyebrow: "REGALO DEL 25 · 15 PROMPTS", title: "Elige tu Pokémon legendario o mítico", intro: "¡Te lo ganaste! Elige cualquier legendario o mítico. Llega a tu caja en nivel 1, con personalidad al azar. No podrá evolucionar ni intercambiarse. Solo hoy." },
    shiny: { eyebrow: "REGALO DEL 31 · PARA TODOS", title: "Elige tu Pokémon shiny", intro: "Elige cualquier Pokémon base (sin evoluciones, legendarios, míticos, Ultraentes, Paradoja ni Pokémon de Hisui). Llega a tu caja en nivel 1, shiny, con género y personalidad al azar. Solo hoy." }
  };
  async function openChooser(kind) {
    if (!state || busy || pending) return;
    chooser = { kind, list: [] };
    const c = CHOOSE[kind];
    $("choose-eyebrow").textContent = c.eyebrow;
    $("choose-title").textContent = c.title;
    $("choose-intro").textContent = c.intro;
    $("choose-search-label").hidden = kind === "baby";
    $("choose-search").value = "";
    $("choose-status").textContent = "";
    if (kind === "shiny") {
      $("choose-grid").innerHTML = '<p class="event-hint">Cargando la Pokédex…</p>';
      openDialog("choose-dialog");
      try { shinyList = shinyList || await rpc("advent_shiny_choices"); }
      catch (error) { $("choose-grid").innerHTML = '<p class="event-hint">No se pudo cargar la lista. Cierra y vuelve a intentarlo.</p>'; console.error(error); return; }
      chooser.list = shinyList;
    } else {
      chooser.list = state.choices[kind] || [];
      openDialog("choose-dialog");
    }
    renderChoices();
  }
  function renderChoices() {
    if (!chooser) return;
    const q = $("choose-search").value.trim().toLowerCase();
    const selected = document.querySelector('input[name="choose"]:checked')?.value;
    let list = chooser.list;
    if (q) list = list.filter(p => p.name.toLowerCase().includes(q) || String(p.id) === q.replace(/^#?0*/, ""));
    if (chooser.kind === "shiny") {
      const total = list.length;
      list = list.slice(0, 60);
      $("choose-status").textContent = q ? total + " resultado(s)" + (total > 60 ? " · se muestran 60, afina la búsqueda" : "") : "Busca tu Pokémon por nombre o número.";
    }
    const shiny = chooser.kind === "shiny";
    $("choose-grid").innerHTML = list.length ? list.map(p => '<label class="ghost-option"><input type="radio" name="choose" value="' + p.id + '"' +
      (String(p.id) === selected ? " checked" : "") + '><img src="' + POKE + (shiny ? "shiny/" : "") + p.id + '.png" alt="" loading="lazy"><strong>' + escape(p.name) +
      '</strong><small>#' + String(p.id).padStart(3, "0") + '</small><span class="ghost-types">' + (p.types || []).map(t => escape(capitalize(t))).join(" · ") + '</span></label>').join("") :
      '<p class="event-hint">No hay coincidencias.</p>';
    controls();
  }

  // ---------- Servidor ----------
  async function rpc(name, args = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const { data, error } = await window.supabaseClient.rpc(name, args).abortSignal(controller.signal);
      if (error) throw error;
      return data;
    } finally { clearTimeout(timer); }
  }
  async function load(announce = true) {
    try {
      state = await rpc("advent_state");
      render();
      if (announce) message("");
      if (pending) noticeRetry();
      return true;
    } catch (error) {
      state = null;
      const missing = ["PGRST202", "42883", "42P01"].includes(error.code);
      message(missing ? "El calendario aún no está disponible. ¡Vuelve pronto!" : "No pudimos cargar tu calendario. Revisa la conexión e inténtalo de nuevo.", "error");
      const button = document.createElement("button");
      button.className = "event-button secondary"; button.textContent = "Reintentar"; button.onclick = () => load();
      $("event-status").append(button);
      console.error("Adviento:", error);
      return false;
    }
  }
  async function mutate(action, payload, retry = false) {
    if (busy || (pending && !retry)) return;
    busy = true;
    try {
      if (!retry) {
        const request = { action, payload, id: crypto.randomUUID() };
        // Se guarda ANTES de enviar: aunque se pierda la respuesta, no se vuelve a sortear.
        sessionStorage.setItem(storageKey, JSON.stringify(request));
        pending = request;
      }
      controls();
      message("Guardando…");
      const result = await rpc("advent_action", { p_action: pending.action, p_payload: pending.payload, p_request_id: pending.id });
      const done = pending;
      sessionStorage.removeItem(storageKey);
      pending = null;
      document.querySelectorAll(".event-dialog[open]").forEach(d => d.close());
      chooser = null;
      const refreshed = await load(false);
      if (refreshed) message(result.message, "success");
      if (done.action === "open" || done.action === "claim") reveal(result.day, result);
    } catch (error) {
      // Rechazos de SQL/PostgREST son definitivos; los fallos de red son inciertos.
      if (error.code && (/^[0-9A-Z]{5}$/.test(error.code) || error.code.startsWith("PGRST"))) {
        sessionStorage.removeItem(storageKey); pending = null;
        await load(false);
        message(error.message || "No se pudo completar la operación.", "error");
        const dialog = document.querySelector(".event-dialog[open]");
        if (dialog) {
          let inline = dialog.querySelector(".dialog-error");
          if (!inline) { inline = document.createElement("p"); inline.className = "dialog-error event-status error"; inline.setAttribute("role", "alert"); dialog.append(inline); }
          inline.textContent = error.message;
        }
      } else if (pending) {
        noticeRetry();
        document.querySelectorAll(".event-dialog[open]").forEach(d => d.close());
      } else message("El navegador no pudo guardar la solicitud. Permite el almacenamiento de sesión para continuar.", "error");
      console.error("Adviento:", error);
    } finally { busy = false; if (state) controls(); }
  }

  // ---------- Eventos ----------
  function clickGift(day) {
    if (!state || busy || pending) return;
    const st = giftState(day);
    if (!isPoolDay(day)) {
      if (st === "ready") {
        if (day === 31) return openChooser("shiny");
        if (!gift(25, "baby")) return openChooser("baby");
        if (state.approved >= 15 && !gift(25, "legendary")) return openChooser("legendary");
      }
      if (st === "opened") return showOpened(day);
      message((st === "locked" ? "El regalo " + day + " es una sorpresa para todos. Se abre el " + day + " de diciembre." : "El regalo " + day + " solo se podía abrir el " + day + " de diciembre.") +
        (submission(day) ? "" : " Su prompt («" + PROMPTS[day] + "») se registra en «Mis prompts»."), "");
      return;
    }
    if (st === "opened") return showOpened(day);
    if (st === "ready") return mutate("open", { day });
    const s = submission(day);
    if (s) return showSubmission(s);
    if (!submitOpen()) { message("Los prompts se registran del 1 al 31 de diciembre.", ""); return; }
    openDialog("prompt-dialog"); populatePrompt(day);
  }
  function bind() {
    document.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => tabs(b.dataset.tab));
    document.querySelector(".event-tabs").addEventListener("keydown", e => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
      const buttons = [...document.querySelectorAll("[data-tab]")].filter(b => !b.hidden);
      const i = buttons.indexOf(document.activeElement);
      const next = e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
      e.preventDefault(); buttons[next].focus(); tabs(buttons[next].dataset.tab);
    });
    document.querySelectorAll("[data-dialog]").forEach(b => b.onclick = () => openDialog(b.dataset.dialog));
    document.querySelectorAll("[data-close]").forEach(b => b.onclick = () => b.closest("dialog").close());
    $("choose-dialog").addEventListener("close", () => { chooser = null; });
    $("prompt-number").onchange = fillSubmission;
    $("submission-resend").onclick = () => {
      $("submission-dialog").close();
      openDialog("prompt-dialog"); populatePrompt(Number($("submission-resend").dataset.prompt));
    };
    $("prompt-form").onsubmit = e => {
      e.preventDefault();
      const url = safeURL($("prompt-url").value.trim());
      if (!url || !/^https?:\/\//i.test($("prompt-url").value.trim())) { $("prompt-url").setCustomValidity("Usa un enlace http o https válido."); $("prompt-url").reportValidity(); return; }
      mutate("submit", { prompt: Number($("prompt-number").value), format: $("prompt-format").value, url });
    };
    $("prompt-url").oninput = () => $("prompt-url").setCustomValidity("");
    $("choose-search").oninput = renderChoices;
    $("choose-grid").addEventListener("change", controls);
    $("choose-form").onsubmit = e => {
      e.preventDefault();
      const id = Number(document.querySelector('input[name="choose"]:checked')?.value);
      const p = chooser?.list.find(x => x.id === id);
      if (!p) { $("choose-status").textContent = "Elige primero un Pokémon."; return; }
      if (!confirm("¿Elegir a " + p.name + (chooser.kind === "shiny" ? " shiny" : "") + "? Solo puedes elegir uno y no se puede cambiar.")) return;
      mutate("claim", { kind: chooser.kind, species: p.id });
    };
    $("refresh-admin").onclick = () => load();
    $("adviento").addEventListener("click", e => {
      const g = e.target.closest("[data-day]");
      if (g) return clickGift(Number(g.dataset.day));
      const day = e.target.closest("[data-prompt]");
      if (day && state && !busy && !pending) {
        const n = Number(day.dataset.prompt), s = submission(n);
        if (s) return showSubmission(s);
        if (!submitOpen()) { message("Los prompts se registran del 1 al 31 de diciembre.", ""); return; }
        openDialog("prompt-dialog"); populatePrompt(n);
        return;
      }
      const review = e.target.closest("[data-review]");
      if (review && !review.disabled) {
        const s = state.pending.find(s => s.id === review.dataset.review);
        const note = document.querySelector('[data-note="' + s.id + '"]').value.trim();
        if (review.dataset.decision === "rejected" && !note) { message("Indica el motivo del rechazo para que el participante pueda corregirlo.", "error"); return; }
        mutate("review", { id: s.id, decision: review.dataset.decision, note });
      }
    });
  }

  // La escena mide 960 px de diseño: se escala al ancho de la tarjeta y, si quedaría demasiado
  // pequeña (móvil), se mantiene legible y se recorre deslizando.
  const ROOM_W = 960, MIN_ZOOM = 0.68, MAX_ZOOM = 1.25;
  let centered = false;
  function fitRoom() {
    const viewport = $("room-viewport"), w = viewport.clientWidth;
    if (!w) return;
    const k = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, w / ROOM_W));
    $("room").style.setProperty("--k", k);
    const scrolls = ROOM_W * k > w + 1;
    if (scrolls && !centered) { viewport.scrollLeft = (ROOM_W * k - w) / 2; centered = true; }
  }

  document.addEventListener("DOMContentLoaded", async () => {
    paintStaticSprites(); paintFriends(); bind();
    fitRoom();
    if ("ResizeObserver" in window) new ResizeObserver(fitRoom).observe($("room-viewport"));
    else addEventListener("resize", fitRoom);
    const user = await initProtectedPage();
    if (!user) return;
    storageKey = "adviento-2026-pending-" + user.id;
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) || "null");
      if (saved?.id && saved?.action && saved?.payload) pending = saved;
    } catch { /* Sin sessionStorage no se envió nada. */ }
    $("btn-menu").onclick = () => $("side-menu").classList.remove("hidden");
    $("btn-close-menu").onclick = () => $("side-menu").classList.add("hidden");
    $("side-menu").onclick = e => { if (e.target === $("side-menu")) $("side-menu").classList.add("hidden"); };
    if (typeof setupLogoutButton === "function") setupLogoutButton("btn-logout-side");
    await Promise.all([renderTrainerLabelFromGame(), load()]);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && !busy && !document.querySelector(".event-dialog[open]")) load();
    });
  });
})();
