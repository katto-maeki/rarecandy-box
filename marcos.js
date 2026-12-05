/* Marcos de perfil: el servidor decide cuáles ganó cada jugador (sql/marcos.sql). */
window.ProfileFrames = (() => {
  const CATALOG = {
    bruja: { name: "Sombrero de bruja", event: "Promptober" },
    corona: { name: "Corona navideña", event: "Adviento" }
  };
  // Si falla, las fotos se ven sin marco y el resto de la página sigue funcionando.
  async function load() {
    try {
      const { data, error } = await window.supabaseClient.rpc("frames_state");
      if (error) throw error;
      return { ok: true, owned: data?.owned || [], frames: data?.frames || {} };
    } catch (error) {
      console.warn("Marcos no disponibles:", error);
      return { ok: false, owned: [], frames: {} };
    }
  }
  // Envuelve una foto con el marco. Se puede repetir: quita el anterior primero.
  function apply(img, frame, mini = true) {
    if (!img) return;
    const old = img.parentElement?.classList.contains("framed") ? img.parentElement : null;
    if (old) { old.before(img); old.remove(); }
    if (!CATALOG[frame]) return;
    const box = document.createElement("span");
    box.className = "framed framed-" + frame;
    box.title = "Marco: " + CATALOG[frame].name;
    img.before(box);
    const deco = document.createElement("img");
    deco.className = "frame-deco";
    deco.alt = "";
    deco.src = "img/marco-" + frame + (mini ? "-mini" : "") + ".png";
    deco.onerror = () => deco.remove();
    box.append(img, deco);
  }
  function renderPicker(container, owned, selected) {
    const option = (id, label, hint) => '<label class="frame-option"><input type="radio" name="profile-frame" value="' + id + '"' + (id === selected ? " checked" : "") + '>' +
      (id ? '<img src="img/marco-' + id + '.png" alt="">' : '<span class="frame-none" aria-hidden="true">—</span>') + '<span>' + label + '</span><small>' + hint + '</small></label>';
    container.innerHTML = option("", "Ninguno", "Sin marco") +
      owned.filter(id => CATALOG[id]).map(id => option(id, CATALOG[id].name, CATALOG[id].event)).join("") +
      (owned.length ? "" : '<p class="frame-empty">Aún no tienes marcos. Se ganan con un prompt aprobado en los eventos.</p>');
  }
  async function select(frame) {
    const { error } = await window.supabaseClient.rpc("frames_select", { p_frame: frame || null });
    if (error) throw error;
  }
  return { load, apply, renderPicker, select };
})();
