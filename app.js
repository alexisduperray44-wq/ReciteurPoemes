"use strict";

/* ============================================================
   Réciteur — application de récitation (vers, citations, tirades)
   100 % client-side, stockage localStorage.
   ============================================================ */

const STORE_KEY = "reciteur.v1";

/* ---------------- État global ---------------- */
let db = loadDB();
let editingId = null;      // id du texte en cours d'édition (null = nouveau)
let session = null;        // session de récitation en cours
let currentView = "library";

/* ---------------- Persistance ---------------- */
function loadDB() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.texts)) return parsed;
    }
  } catch (e) { console.warn("loadDB:", e); }
  return { texts: [], history: [] };
}

function saveDB() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(db));
  } catch (e) {
    alert("Impossible de sauvegarder localement (navigation privée ?). Utilisez ⬇ Exporter pour sauvegarder votre base.");
  }
}

function uid(prefix) {
  return prefix + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/* ---------------- Utilitaires DOM ---------------- */
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function esc(s) {
  const div = document.createElement("div");
  div.textContent = s == null ? "" : String(s);
  return div.innerHTML;
}

function fmtDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString("fr-FR") + " " +
         d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

const STATUS_LABELS = { a_apprendre: "À apprendre", en_cours: "En cours", maitrise: "Maîtrisé" };
const MODE_LABELS = { assistance: "Assistance", test: "Test mémoire", ecrit: "Récitation écrite" };

/* ---------------- Navigation entre vues ---------------- */
function showView(name) {
  currentView = name;
  $$(".view").forEach(v => v.classList.remove("active"));
  $("#view-" + name).classList.add("active");
  $$("#tabs .tab").forEach(t => t.classList.toggle("active", t.dataset.view === name));
  if (name === "library") renderLibrary();
  if (name === "progress") renderProgress();
  if (name === "recite") renderReciteSetup();
}

$$("#tabs .tab").forEach(tab => {
  tab.addEventListener("click", () => showView(tab.dataset.view));
});

/* ============================================================
   BIBLIOTHÈQUE
   ============================================================ */
function renderLibrary() {
  const q = $("#lib-search").value.trim().toLowerCase();
  const cat = $("#lib-filter-category").value;
  const st = $("#lib-filter-status").value;

  // liste des catégories existantes
  const catsSel = $("#lib-filter-category");
  const curCat = catsSel.value;
  const cats = [...new Set(db.texts.map(t => t.category).filter(Boolean))].sort();
  catsSel.innerHTML = '<option value="">Toutes catégories</option>' +
    cats.map(c => `<option value="${esc(c)}"${c === curCat ? " selected" : ""}>${esc(c)}</option>`).join("");

  // suggestions pour le formulaire
  $("#category-suggestions").innerHTML =
    cats.map(c => `<option value="${esc(c)}">`).join("");

  const list = db.texts.filter(t => {
    if (cat && t.category !== cat) return false;
    if (st && t.status !== st) return false;
    if (q) {
      const hay = (t.title + " " + (t.author || "") + " " + t.content).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }).sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));

  const ul = $("#text-list");
  ul.innerHTML = list.map(t => `
    <li class="text-card${t.status === "maitrise" ? " status-maitrise" : ""}" data-id="${t.id}">
      <button class="card-main" data-action="recite" title="Réciter ce texte">
        <div class="meta">
          <div class="title">${esc(t.title)} <span class="cat-tag">${esc(t.category || "")}</span></div>
          ${t.author ? `<div class="author">${esc(t.author)}</div>` : ""}
        </div>
      </button>
      <select class="status-select" data-action="status" title="Changer le statut">
        ${Object.entries(STATUS_LABELS).map(([v, l]) =>
          `<option value="${v}"${t.status === v ? " selected" : ""}>${l}</option>`).join("")}
      </select>
      <div class="actions">
        <button class="icon-btn" data-action="edit" title="Modifier">✎</button>
        <button class="icon-btn del" data-action="delete" title="Supprimer">🗑</button>
      </div>
    </li>`).join("");

  $("#lib-empty").classList.toggle("hidden", list.length > 0);
}

$("#lib-search").addEventListener("input", renderLibrary);
$("#lib-filter-category").addEventListener("change", renderLibrary);
$("#lib-filter-status").addEventListener("change", renderLibrary);

$("#text-list").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const id = btn.closest(".text-card").dataset.id;
  const action = btn.dataset.action;
  if (action === "edit") openEditor(id);
  if (action === "delete") deleteText(id);
  if (action === "recite") { showView("recite"); renderReciteSetup(id); }
});

$("#text-list").addEventListener("change", (e) => {
  if (e.target.dataset.action !== "status") return;
  const id = e.target.closest(".text-card").dataset.id;
  const t = db.texts.find(x => x.id === id);
  if (t) {
    t.status = e.target.value; t.updatedAt = new Date().toISOString(); saveDB();
    e.target.closest(".text-card").classList.toggle("status-maitrise", t.status === "maitrise");
  }
});

function deleteText(id) {
  const t = db.texts.find(x => x.id === id);
  if (!t) return;
  if (window.confirm(`Supprimer « ${t.title} » ? Cette action est définitive.`)) {
    doDeleteText(id);
  }
}

function doDeleteText(id) {
  db.texts = db.texts.filter(x => x.id !== id);
  db.history = db.history.filter(h => h.textId !== id);
  saveDB();
  renderLibrary();
}

/* ---------------- Éditeur ---------------- */
function openEditor(id) {
  editingId = id || null;
  const t = id ? db.texts.find(x => x.id === id) : null;
  $("#editor-title").textContent = t ? "Modifier le texte" : "Nouveau texte";
  $("#f-title").value = t ? t.title : "";
  $("#f-author").value = t ? (t.author || "") : "";
  $("#f-category").value = t ? (t.category || "") : "";
  $("#f-status").value = t ? t.status : "a_apprendre";
  $("#f-content").value = t ? t.content : "";
  showView("editor");
  $("#f-title").focus();
}

$("#btn-add-text").addEventListener("click", () => openEditor(null));
$("#btn-cancel-edit").addEventListener("click", () => showView("library"));

$("#text-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const now = new Date().toISOString();
  const data = {
    title: $("#f-title").value.trim(),
    author: $("#f-author").value.trim(),
    category: $("#f-category").value.trim(),
    status: $("#f-status").value,
    content: $("#f-content").value.replace(/\r\n/g, "\n"),
    updatedAt: now,
  };
  if (!data.title || !data.content.trim()) return;

  if (editingId) {
    const t = db.texts.find(x => x.id === editingId);
    Object.assign(t, data);
  } else {
    db.texts.push({ id: uid("t"), createdAt: now, ...data });
  }
  saveDB();
  showView("library");
});

/* ---------------- Export / Import ---------------- */
$("#btn-export").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(db, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "reciteur-base-" + new Date().toISOString().slice(0, 10) + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

$("#file-import").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const imported = JSON.parse(await file.text());
    if (!imported || !Array.isArray(imported.texts)) throw new Error("format invalide");
    if (!confirm(`Importer ${imported.texts.length} texte(s) ? La base actuelle sera remplacée.`)) return;
    db = { texts: imported.texts, history: Array.isArray(imported.history) ? imported.history : [] };
    saveDB();
    renderLibrary();
    alert("Import réussi.");
  } catch (err) {
    alert("Import impossible : " + err.message);
  }
  e.target.value = "";
});

/* ============================================================
   IMAGE DE FOND PAR THÉMATIQUE (Unsplash, avec repli dégradé)
   ============================================================ */
// Images de fond : photos Unsplash fixes (URL stables), chargées avec crossOrigin
// pour contourner les restrictions file://. En cas d'échec (hors-ligne), un
// dégradé correspondant à la thématique prend le relais.
const THEME_RULES = [
  { re: /pr\u00e9vert|automne|feuille|feuill/i,
    img: "https://images.unsplash.com/photo-1507371341162-763b5e419408?w=1200&q=60&auto=format&fit=crop",
    grad: "linear-gradient(135deg,#8a4b2d,#c97b3f,#d9a44a)" },
  { re: /mer|marine|vague|océan|ocean|bateau|marin|navire/i,
    img: "https://images.unsplash.com/photo-1505142468610-359e7d316be0?w=1200&q=60&auto=format&fit=crop",
    grad: "linear-gradient(135deg,#1d4e6b,#3a7ca5,#7fb2c9)" },
  { re: /nuit|lune|étoile|etoile|ciel|astral|sommeil/i,
    img: "https://images.unsplash.com/photo-1419242902214-27263ed57823?w=1200&q=60&auto=format&fit=crop",
    grad: "linear-gradient(135deg,#1a1a3e,#3d3d7a,#6a6ab0)" },
  { re: /amour|amoureux|passion|coeur|cœur|baiser|beauté|beaute/i,
    img: "https://images.unsplash.com/photo-1490750967868-88aa4486c946?w=1200&q=60&auto=format&fit=crop",
    grad: "linear-gradient(135deg,#7a2d4b,#b5546e,#d98aa0)" },
  { re: /guerre|soldat|combat|mort|mortel|épée|epée|bataille/i,
    img: "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?w=1200&q=60&auto=format&fit=crop",
    grad: "linear-gradient(135deg,#2d2d34,#5a5a6e,#8a8a9e)" },
  { re: /hiver|neige|gel|froid|blanc/i,
    img: "https://images.unsplash.com/photo-1491002052546-bf38f186af56?w=1200&q=60&auto=format&fit=crop",
    grad: "linear-gradient(135deg,#4a6b8a,#8aa5bd,#c9d9e5)" },
  { re: /printemps|fleur|jardin|oiseau|chant|aube|matin/i,
    img: "https://images.unsplash.com/photo-1462275646964-a0e3386b89fa?w=1200&q=60&auto=format&fit=crop",
    grad: "linear-gradient(135deg,#4d7a3d,#7ab05a,#b5d98a)" },
  { re: /été|ete|soleil|lumière|lumiere|or/i,
    img: "https://images.unsplash.com/photo-1470252649378-9c29740c9fa8?w=1200&q=60&auto=format&fit=crop",
    grad: "linear-gradient(135deg,#a87b1f,#d9a44a,#f0d080)" },
];

function applyThemeBg(text) {
  const el = $("#theme-bg");
  if (!el) return;
  const hay = (text.title + " " + (text.author || "") + " " + (text.category || ""));
  const rule = THEME_RULES.find(r => r.re.test(hay)) || null;
  if (!rule) {
    el.style.backgroundImage = "linear-gradient(135deg,#c9b87a,#e3d9b0,#f0e8cc)";
    return;
  }
  el.style.backgroundImage = rule.grad; // dégradé visible immédiatement
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => { el.style.backgroundImage = `url("${img.src}")`; };
  img.onerror = () => { /* hors-ligne ou image indisponible : on garde le dégradé */ };
  img.src = rule.img;
}

/* ============================================================
   RÉCITATION
   ============================================================ */
function currentStartLine() {
  const el = document.querySelector("#r-start-bar .start-line.active");
  return el ? parseInt(el.dataset.i, 10) : 0;
}

function renderStartBar() {
  const bar = $("#r-start-bar");
  const t = db.texts.find(x => x.id === $("#r-text-select").value);
  if (!t) { bar.innerHTML = ""; return; }
  const lines = splitLines(t.content);
  bar.innerHTML = lines.map((line, i) =>
    `<button type="button" class="start-line${i === 0 ? " active" : ""}" data-i="${i}" title="Commencer ici : « ${esc(line)} »">${i + 1}. ${esc(line)}</button>`
  ).join("");
}

function renderReciteSetup(presetId) {
  const sel = $("#r-text-select");
  const prev = presetId || sel.value;
  sel.innerHTML = db.texts.length
    ? db.texts.slice().sort((a, b) => a.title.localeCompare(b.title, "fr"))
        .map(t => `<option value="${t.id}">${esc(t.title)}${t.author ? " — " + esc(t.author) : ""}</option>`).join("")
    : '<option value="">— aucun texte dans la bibliothèque —</option>';
  if ([...sel.options].some(o => o.value === prev)) sel.value = prev;
  $("#btn-start-session").disabled = db.texts.length === 0;
  renderStartBar();
}

$("#r-text-select").addEventListener("change", renderStartBar);

$("#r-start-bar").addEventListener("click", (e) => {
  const el = e.target.closest(".start-line");
  if (!el) return;
  $$("#r-start-bar .start-line").forEach(x => x.classList.toggle("active", x === el));
});

$("#btn-start-session").addEventListener("click", startSession);

function splitLines(content) {
  return content.split("\n").map(l => l.trim()).filter(Boolean);
}

function startSession() {
  const textId = $("#r-text-select").value;
  const t = db.texts.find(x => x.id === textId);
  if (!t) return;

  stopSpeech();
  const mode = $("#r-mode").value;
  const allLines = splitLines(t.content);
  const sl = currentStartLine();
  let lines = allLines;
  if (mode === "ecrit" && sl > 0) lines = allLines.slice(sl); // écrit : on ne récite que la partie restante
  session = {
    text: t,
    mode,
    promptWords: parseInt($("#r-prompt").value, 10),
    rate: parseFloat($("#r-rate").value),
    lines,
    idx: mode === "ecrit" ? 0 : sl,
    revealed: new Set(),   // indices des lignes révélées
    ecritRevealed: new Set(), // mode écrit : indices des lignes révélées automatiquement
    ecritScore: null,      // score du mode écrit (0-100) après comparaison
  };
  // passage initial en "en cours" si c'était à apprendre
  if (t.status === "a_apprendre") { t.status = "en_cours"; t.updatedAt = new Date().toISOString(); saveDB(); }

  applyThemeBg(t);
  const isEcrit = mode === "ecrit";
  $("#recite-setup").classList.add("hidden");
  $("#session-result").classList.add("hidden");
  $("#recite-session").classList.remove("hidden");
  $("#s-title").textContent = t.title;
  $("#s-author").textContent = t.author ? " — " + t.author : "";
  $("#r-prompt-wrap").style.display = mode === "assistance" ? "" : "none";
  $("#btn-reveal-all").classList.toggle("hidden", mode !== "test");
  $("#btn-reveal").textContent = mode === "test" ? "Révéler la ligne" : "Révéler";

  // affichage selon le mode
  $("#s-ecrit").classList.toggle("hidden", !isEcrit);
  $("#s-line-area").classList.toggle("hidden", isEcrit);
  ["btn-prev-line", "btn-next-line", "btn-reveal"].forEach(id => {
    document.getElementById(id).classList.toggle("hidden", isEcrit);
  });

  if (isEcrit) {
    $("#ecrit-input").value = "";
    $("#ecrit-diff").classList.add("hidden");
    $("#ecrit-diff").innerHTML = "";
    renderEcritOriginal();
    updateEcritProgress();
    $("#s-hint").textContent = "Récitez le texte par écrit : chaque ligne bien recopiée se révèle automatiquement au fur et à mesure ; quand toutes sont révélées, la session s'achève d'elle-même. Accents et majuscules ne comptent pas comme fautes. Touchez « Comparer » pour un bilan intermédiaire.";
  } else {
    $("#s-hint").textContent = mode === "assistance"
      ? "Complétez la ligne à voix haute, puis touchez « Révéler » pour vérifier."
      : "Récitez de mémoire. Révélez uniquement si vous bloquez.";
    const area = $("#s-line-area");
    area.dataset.noScroll = "1";
    renderSessionLine();
    delete area.dataset.noScroll;
  }
}

function renderSessionLine() {
  const area = $("#s-line-area");
  const { lines, idx, mode, promptWords, revealed } = session;
  area.innerHTML = lines.map((line, i) => {
    const isCurrent = i === idx;
    let inner;
    if (mode === "assistance") {
      const words = line.split(/\s+/);
      const n = promptWords === 0 ? 1 : Math.min(promptWords, words.length);
      const shown = words.slice(0, n).join(" ");
      const rest = words.slice(n).join(" ");
      const isRevealed = revealed.has(i);
      inner = isRevealed
        ? `<span class="prompt-part">${esc(shown)}</span> ${esc(rest)}`
        : `<span class="prompt-part">${esc(shown)}</span> <span class="hidden-part">${esc(rest)}</span>`;
      return `<div class="line${isCurrent ? " current" : ""}${isRevealed ? " revealed" : ""}" data-i="${i}">${inner}</div>`;
    } else {
      // mode test : ligne 0 toujours visible (et comptée comme révélée), les autres masquées
      const visible = i === 0 || revealed.has(i);
      if (i === 0) revealed.add(0);
      return `<div class="line${isCurrent ? " current" : ""} ${visible ? "test-revealed" : "test-hidden"}" data-i="${i}">${esc(line)}</div>`;
    }
  }).join("");

  const fill = $("#s-progress-fill");
  fill.style.width = ((idx + 1) / lines.length * 100) + "%";
  $("#btn-prev-line").disabled = idx === 0;
  $("#btn-next-line").disabled = idx >= lines.length - 1;

  const cur = area.querySelector(".current");
  if (cur && !area.dataset.noScroll) cur.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

function revealCurrent() {
  if (!session) return;
  const { idx, lines, mode, revealed } = session;
  if (idx >= lines.length) return;
  revealed.add(idx);
  // en mode assistance, on avance automatiquement après révélation
  if (mode === "assistance") {
    // on avance automatiquement après révélation ; la dernière ligne clôt la session
    if (idx < lines.length - 1) session.idx++;
  }
  renderSessionLine();
  maybeEndSession();
}

function nextLine() {
  if (!session || session.idx >= session.lines.length - 1) return;
  session.idx++;
  renderSessionLine();
  maybeEndSession();
}

function prevLine() {
  if (!session || session.idx <= 0) return;
  session.idx--;
  renderSessionLine();
}

function maybeEndSession() {
  if (!session) return;
  // fin de parcours + révélation de la ligne courante → on propose le bilan
  const atEnd = session.idx >= session.lines.length - 1;
  const curRevealed = session.revealed.has(session.idx);
  if (atEnd && curRevealed) endSession();
}

function endSession() {
  if (!session) return;
  stopSpeech();
  $("#recite-session").classList.add("hidden");
  $("#session-result").classList.remove("hidden");
  // le mode écrit est auto-évalué : « partielle » n'a pas de sens ici
  const partialPossible = session.mode !== "ecrit";
  $$("#session-result [data-success]").forEach(b => {
    if (b.dataset.success === "partial") b.classList.toggle("hidden", !partialPossible);
  });
  $("#result-heading").textContent = "Session terminée — " + session.text.title;
  let detail;
  if (session.mode === "ecrit") {
    const auto = session.ecritRevealed.size;
    detail = session.ecritScore != null
      ? `Ressemblance mesurée : ${session.ecritScore}%. (${auto}/${session.lines.length} lignes révélées automatiquement)`
      : `${auto}/${session.lines.length} ligne(s) révélée(s) automatiquement — aucune comparaison finale effectuée.`;
  } else if (session.mode === "test") {
    detail = `${session.revealed.size} ligne(s) révélée(s) sur ${session.lines.length}.`;
  } else {
    detail = "Vous avez parcouru tout le texte avec assistance.";
  }
  $("#result-detail").textContent = detail;
}

$("#btn-reveal").addEventListener("click", revealCurrent);
$("#btn-next-line").addEventListener("click", nextLine);
$("#btn-prev-line").addEventListener("click", prevLine);

/* ---------------- Mode écrit : révélation automatique + bilan ---------------- */
const ECRI_REVEAL_THRESHOLD = 0.85;

// Normalisation tolérante : casse, accents ET ponctuation ignorés.
// Une faute d'orthographe (ex. « marionette » au lieu de « marionnette »)
// ou une majuscule oubliée ne doit pas bloquer la révélation.
function normalize(s) {
  return String(s == null ? "" : s)
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // accents
    .replace(/[.,;:!?'"«»()\-–—…]/g, " ")             // ponctuation
    .replace(/\s+/g, " ").trim();
}

function lineSimilarity(o, w) {
  const O = normalize(o), W = normalize(w);
  if (!O && !W) return 1;
  if (!O || !W) return 0;
  // similarité de tokens (Jaccard) — robuste aux réordonnances mineures
  const to = new Set(O.split(" ")), tw = new Set(W.split(" "));
  let inter = 0;
  to.forEach(t => { if (tw.has(t)) inter++; });
  const union = to.size + tw.size - inter;
  return union ? inter / union : 0;
}

function ecritWrittenLines() {
  return $("#ecrit-input").value.split("\n").map(l => l.trim());
}

function renderEcritOriginal() {
  const box = $("#ecrit-original");
  box.innerHTML = session.lines.map((line, i) => {
    const revealed = session.ecritRevealed.has(i);
    return `<div class="ecrit-line ${revealed ? "ecrit-revealed" : "ecrit-hidden"}" data-i="${i}">${esc(line)}</div>`;
  }).join("");
  box.style.userSelect = "text";
}

// Défilement synchronisé textarea ↔ original + surlignage de la ligne courante.
let ecritUserScrolled = false;
let ecritUserTimer = null;

function syncEcritScroll() {
  if (!session || session.mode !== "ecrit") return;
  const ta = $("#ecrit-input");
  const box = $("#ecrit-original");
  if (!ta || !box) return;
  const val = ta.value.slice(0, ta.selectionStart ?? ta.value.length);
  const curLine = val.split("\n").length - 1; // index de la ligne du curseur
  $$("#ecrit-original .ecrit-line").forEach(el =>
    el.classList.toggle("ecrit-current", parseInt(el.dataset.i, 10) === curLine));
  if (ecritUserScrolled) return; // l'utilisateur a pris le contrôle du défilement
  const first = box.querySelector(".ecrit-line");
  if (!first) return;
  const top = first.offsetTop + curLine * first.offsetHeight;
  const target = Math.max(0, top - box.clientHeight / 3);
  if (Math.abs(box.scrollTop - target) > 4) box.scrollTop = target;
}

// Si l'utilisateur fait défiler lui-même le panneau original, on arrête le suivi ;
// il reprend après 1,5 s d'inactivité.
$("#ecrit-original").addEventListener("wheel", () => {
  ecritUserScrolled = true;
  clearTimeout(ecritUserTimer);
  ecritUserTimer = setTimeout(() => { ecritUserScrolled = false; }, 1500);
});

function updateEcritProgress() {
  const n = session.lines.length;
  const done = session.ecritRevealed.size;
  $("#s-progress-fill").style.width = (n ? done / n * 100 : 0) + "%";
}

function autoRevealEcrit() {
  if (!session || session.mode !== "ecrit") return;
  const written = ecritWrittenLines();
  const orig = session.lines;
  let changed = false;
  for (let i = 0; i < orig.length; i++) {
    if (session.ecritRevealed.has(i)) continue; // verrouillé une fois révélé
    const w = written[i];
    if (w == null || w === "") continue;        // rien écrit sur cette ligne pour l'instant
    if (lineSimilarity(orig[i], w) >= ECRI_REVEAL_THRESHOLD) {
      session.ecritRevealed.add(i);
      changed = true;
    }
  }
  if (changed) {
    renderEcritOriginal();
    updateEcritProgress();
    // toutes les lignes révélées → bilan final automatique
    if (session.ecritRevealed.size === orig.length) compareEcrit();
  }
}

function compareEcrit() {
  if (!session || session.mode !== "ecrit") return;
  const written = ecritWrittenLines();
  const orig = session.lines;

  // bilan final : tout est dévoilé
  session.lines.forEach((_, i) => session.ecritRevealed.add(i));
  renderEcritOriginal();
  updateEcritProgress();

  // alignement simple par position (lignes en face à face)
  const maxLen = Math.max(orig.length, written.length);
  let totalSim = 0, scored = 0;
  const rows = [];
  for (let i = 0; i < maxLen; i++) {
    const o = orig[i] || "", w = written[i] || "";
    if (!o && !w) continue;
    const sim = lineSimilarity(o, w);
    totalSim += sim; scored++;
    let cls, note;
    if (!w)            { cls = "diff-missing"; note = "— ligne manquante"; }
    else if (!o)       { cls = "diff-extra";   note = "(ligne en trop)"; }
    else if (sim >= 0.85) { cls = "diff-ok";     note = "✓"; }
    else if (sim >= 0.5)  { cls = "diff-close";  note = "≈ proche"; }
    else                 { cls = "diff-bad";    note = "✗ différent"; }
    rows.push(`<div class="diff-line ${cls}">
      <span class="muted small">${i + 1}. ${note}</span><br>
      <span class="orig">${esc(o || "∅")}</span><br>
      <span class="mine">${esc(w || "∅")}</span>
    </div>`);
  }
  const score = scored ? Math.round(totalSim / scored * 100) : 0;
  session.ecritScore = score;

  const diff = $("#ecrit-diff");
  diff.classList.remove("hidden");
  diff.innerHTML = `<div class="diff-score">Ressemblance globale : <strong>${score}%</strong> (${written.filter(Boolean).length}/${orig.length} lignes écrites)</div>` + rows.join("");
  diff.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

$("#ecrit-input").addEventListener("input", () => { autoRevealEcrit(); syncEcritScroll(); });
$("#ecrit-input").addEventListener("keyup", syncEcritScroll);
$("#ecrit-input").addEventListener("click", syncEcritScroll);
$("#btn-ecrit-compare").addEventListener("click", compareEcrit);
$("#btn-ecrit-clear").addEventListener("click", () => {
  $("#ecrit-input").value = "";
  $("#ecrit-diff").classList.add("hidden");
  $("#ecrit-diff").innerHTML = "";
  if (session && session.mode === "ecrit") {
    session.ecritRevealed = new Set();
    session.ecritScore = null;
    renderEcritOriginal();
    updateEcritProgress();
  }
});
$("#btn-reveal-all").addEventListener("click", () => {
  if (!session) return;
  session.lines.forEach((_, i) => session.revealed.add(i));
  renderSessionLine();
});
$("#btn-abort-session").addEventListener("click", abortSession);

function abortSession() {
  if (!session) return;
  stopSpeech();
  session = null;
  $("#recite-session").classList.add("hidden");
  $("#session-result").classList.add("hidden");
  $("#recite-setup").classList.remove("hidden");
  const bg = $("#theme-bg");
  if (bg) bg.style.backgroundImage = "";
}

/* ---------------- Résultat de session ---------------- */
$$("#session-result [data-success]").forEach(btn => {
  btn.addEventListener("click", () => {
    if (!session) return;
    const val = btn.dataset.success;
    db.history.push({
      textId: session.text.id,
      title: session.text.title,
      mode: session.mode,
      success: val === "true" ? true : val === "partial" ? "partial" : false,
      score: session.mode === "ecrit" ? session.ecritScore : undefined,
      date: new Date().toISOString(),
    });
    const t = session.text;
    t.updatedAt = new Date().toISOString();
    // règle simple : 3 succès consécutifs en mode test ou écrit → suggestion maîtrise
    if (val === "true" && (session.mode === "test" || session.mode === "ecrit") && t.status !== "maitrise") {
      const wins = consecutiveWins(t.id, "test");
      if (wins >= 3) {
        if (confirm(`3 succès consécutifs en mode ${MODE_LABELS[session.mode].toLowerCase()} ! Marquer ce texte comme « Maîtrisé » ?`)) {
          t.status = "maitrise";
        }
      }
    }
    saveDB();
    session = null;
    $("#session-result").classList.add("hidden");
    showView("progress");
  });
});

function consecutiveWins(textId, mode) {
  let n = 0;
  for (let i = db.history.length - 1; i >= 0; i--) {
    const h = db.history[i];
    if (h.textId !== textId || h.mode !== mode) break;
    if (h.success === true) n++; else break;
  }
  return n;
}

$("#btn-new-session").addEventListener("click", () => {
  $("#session-result").classList.add("hidden");
  $("#recite-setup").classList.remove("hidden");
  renderReciteSetup();
});
$("#btn-back-lib").addEventListener("click", () => showView("library"));

/* ---------------- Synthèse vocale ---------------- */
let frVoice = null;

function pickFrenchVoice() {
  const voices = speechSynthesis.getVoices();
  frVoice = voices.find(v => v.lang && v.lang.toLowerCase().startsWith("fr")) || null;
}
if ("speechSynthesis" in window) {
  pickFrenchVoice();
  speechSynthesis.onvoiceschanged = pickFrenchVoice;
}

function readLine() {
  if (!session || !("speechSynthesis" in window)) return;
  const line = session.lines[session.idx];
  if (!line) return;
  stopSpeech();
  const u = new SpeechSynthesisUtterance(line);
  u.lang = "fr-FR";
  if (frVoice) u.voice = frVoice;
  u.rate = session.rate;
  speechSynthesis.speak(u);
  $("#btn-stop-audio").classList.remove("hidden");
  u.onend = () => $("#btn-stop-audio").classList.add("hidden");
  u.onerror = () => $("#btn-stop-audio").classList.add("hidden");
}

function stopSpeech() {
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  $("#btn-stop-audio").classList.add("hidden");
}

$("#btn-read-line").addEventListener("click", readLine);
$("#btn-stop-audio").addEventListener("click", stopSpeech);

/* ---------------- Raccourcis clavier ---------------- */
document.addEventListener("keydown", (e) => {
  if (currentView !== "recite" || !session) return;
  const ae = document.activeElement;
  const tag = ae ? ae.tagName : "";
  const inField = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (ae && ae.isContentEditable);
  if (inField && !(session.mode === "ecrit" && e.ctrlKey && e.key === "Enter")) return;
  switch (e.key) {
    case "Enter":
      if (session.mode === "ecrit") { if (e.ctrlKey) { e.preventDefault(); compareEcrit(); } break; }
      e.preventDefault(); revealCurrent(); break;
    case "ArrowRight": e.preventDefault(); nextLine(); break;
    case "ArrowLeft": e.preventDefault(); prevLine(); break;
    case "t": case "T": if (session.mode === "test") { e.preventDefault(); $("#btn-reveal-all").click(); } break;
    case "l": case "L": e.preventDefault(); readLine(); break;
    case "Escape": abortSession(); break;
  }
});

/* ============================================================
   PROGRESSION
   ============================================================ */
function renderProgress() {
  const total = db.history.length;
  const ok = db.history.filter(h => h.success === true).length;
  const rate = total ? Math.round(ok / total * 100) : 0;

  const byStatus = { a_apprendre: 0, en_cours: 0, maitrise: 0 };
  db.texts.forEach(t => byStatus[t.status] = (byStatus[t.status] || 0) + 1);

  $("#stats-grid").innerHTML = `
    <div class="stat-card"><div class="num">${db.texts.length}</div><div class="lbl">textes</div></div>
    <div class="stat-card"><div class="num">${byStatus.a_apprendre}</div><div class="lbl">à apprendre</div></div>
    <div class="stat-card"><div class="num">${byStatus.en_cours}</div><div class="lbl">en cours</div></div>
    <div class="stat-card"><div class="num">${byStatus.maitrise}</div><div class="lbl">maîtrisés</div></div>
    <div class="stat-card"><div class="num">${total}</div><div class="lbl">sessions</div></div>
    <div class="stat-card"><div class="num">${rate}%</div><div class="lbl">réussite</div></div>
    <div class="stat-card"><div class="num">${streak()}</div><div class="lbl">jours consécutifs 🔥</div></div>`;

  const tbody = $("#history-table tbody");
  const hist = db.history.slice().reverse();
  tbody.innerHTML = hist.map(h => {
    const cls = h.success === true ? "res-ok" : h.success === "partial" ? "res-partial" : "res-fail";
    const lbl = h.success === true ? "✅ Réussie" : h.success === "partial" ? "◐ Partielle" : "❌ Ratée";
    const score = (h.mode === "ecrit" && h.score != null) ? ` (${h.score}%)` : "";
    return `<tr>
      <td>${fmtDate(h.date)}</td>
      <td>${esc(h.title || "?")}</td>
      <td>${MODE_LABELS[h.mode] || h.mode}${score}</td>
      <td class="${cls}">${lbl}</td>
    </tr>`;
  }).join("");
  $("#hist-empty").classList.toggle("hidden", hist.length > 0);
}

function streak() {
  const days = new Set(db.history.map(h => new Date(h.date).toDateString()));
  let n = 0;
  const d = new Date();
  if (!days.has(d.toDateString())) d.setDate(d.getDate() - 1); // aujourd'hui sans session : compter depuis hier
  while (days.has(d.toDateString())) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

/* ---------------- Service worker (PWA, HTTPS uniquement) ---------------- */
if ("serviceWorker" in navigator &&
    (location.protocol === "https:" || location.hostname === "localhost")) {
  navigator.serviceWorker.register("sw.js").catch((err) => console.warn("SW:", err));
}

/* ---------------- Init ---------------- */
showView("library");
