const $ = (s, r = document) => r.querySelector(s);
const app = $("#app"), dlg = $("#dlg");
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (n) => String(n).padStart(3, "0");
const plural = (n) => `${n} pizza${n > 1 ? "s" : ""}`;
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* stockage plein ou bloqué */ } };

let cat = load("catalog", null), vapidKey = load("vapid", ""), cart = load("cart", []), mine = load("mine", []), token = load("token", "");
let custom = {}, hotOil = false, chefNote = "", who = load("who", ""), timer, leave;

async function api(action, data = {}) {
  if (!window.PIZZA_API) throw new Error("Les commandes ne sont pas encore ouvertes");
  let r, j;
  try {
    r = await fetch(window.PIZZA_API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...data }) });
    j = await r.json();
  } catch { throw new Error("Pas de connexion. Réessaie."); }
  if (!r.ok) {
    if (r.status === 401 && data.token) { token = ""; save("token", ""); if (/^#\/(admin|ecran)/.test(location.hash)) route(); }
    throw Object.assign(new Error(j.error || "Petit problème. Réessaie."), { status: r.status });
  }
  return j;
}
function toast(t) { const e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove("on"), 3200); }
// Bloque le bouton pendant l'action et affiche l'erreur s'il y en a une.
async function busy(btn, fn) { if (btn) btn.disabled = true; try { return await fn(); } catch (e) { toast(e.message); } finally { if (btn) btn.disabled = false; } }
function modal(html) { dlg.innerHTML = html; dlg.showModal(); }
dlg.addEventListener("click", (e) => { if (e.target === dlg || e.target.closest("[data-close]")) dlg.close(); });
function every(ms, fn) { clearInterval(timer); timer = setInterval(() => document.hidden || fn(), ms); }

/* ---------- Notifications iPhone ---------- */
const standalone = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const canPush = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const installHelp = () => modal(`<div class="stack"><h2>Mettre l’icône sur l’iPhone</h2><ol class="items"><li>Ouvre ce site dans <b>Safari</b>.</li><li>Touche <b>Partager</b> (le carré avec la flèche vers le haut).</li><li>Choisis <b>Sur l’écran d’accueil</b>, puis <b>Ajouter</b>.</li><li>Ouvre le site avec la nouvelle icône pizza et active les notifications.</li></ol><p class="mute small">Il faut iOS 16.4 ou plus récent pour les notifications.</p><button class="btn" data-close>J’ai compris</button></div>`);
async function enablePush(kind, extra = {}) {
  if (isIOS && !standalone) return installHelp();
  if (!canPush) throw new Error("Ce téléphone n’accepte pas les notifications. Mets iOS à jour.");
  if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications refusées. Autorise-les dans Réglages > Notifications.");
  const reg = await navigator.serviceWorker.ready;
  const raw = atob(vapidKey.replace(/-/g, "+").replace(/_/g, "/")), key = Uint8Array.from(raw, (c) => c.charCodeAt(0));
  let sub = await reg.pushManager.getSubscription();
  const old = sub?.options?.applicationServerKey;
  if (old && String(new Uint8Array(old)) !== String(key)) { await sub.unsubscribe(); sub = null; }
  sub ||= await Promise.race([reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }), new Promise((_, no) => setTimeout(() => no(new Error("L’activation prend trop de temps. Réessaie.")), 20000))]);
  await api("subscribe", { kind, sub: sub.toJSON(), ...extra });
  save(`push-${kind}`, extra.orderId || true);
  toast("Notifications activées");
  return true;
}
async function disablePush(kind) {
  const sub = canPush && (await (await navigator.serviceWorker.ready).pushManager.getSubscription());
  if (sub) await api("unsubscribe", { kind, endpoint: sub.endpoint });
  save(`push-${kind}`, false);
}

/* ---------- Dessin de la pizza ---------- */
const SHAPES = {
  mozzarella: () => `<path d="M-13-3C-12-12 2-13 9-8S15 8 5 11-14 7-13-3Z" fill="#fff6e3" stroke="#ecd9b4"/>`,
  champignons: () => `<path d="M-11 0C-11-13 11-13 11 0L4 1 5 10H-5L-4 1Z" fill="#e9d8c0" stroke="#a88a68" stroke-width="1.5"/>`,
  olives: () => `<circle r="6" fill="none" stroke="#2d2a33" stroke-width="5"/>`,
  legumes: () => `<path d="M-13 5Q0-14 13 5" fill="none" stroke="#e8a013" stroke-width="5" stroke-linecap="round"/><path d="M-8 10Q0 0 8 10" fill="none" stroke="#3f9142" stroke-width="4" stroke-linecap="round"/>`,
  roquette: () => `<path d="M0 15V-4M0 8-8 3M0 6 8 0M0-1-6-6M0-2 5-9M0-4V-14" stroke="#3d7d34" stroke-width="4" stroke-linecap="round" fill="none"/>`,
  aubergine: () => `<ellipse rx="14" ry="11" fill="#e8d6a8" stroke="#4b2352" stroke-width="3.5"/><path d="M-5-2h2M3 2h2M0-4h1M-2 4h1" stroke="#a78d55" stroke-width="2"/>`,
  basilic: () => `<path d="M0-15C13-8 11 9 0 15-11 9-13-8 0-15Z" fill="#2f8f3f"/><path d="M0-10V11" stroke="#1d6a2b" stroke-width="1.5"/>`,
  origan: () => `<path d="M-8-3l3 2M2-8l3 1M6 4l-3 2M-4 7l2-3M-1 0l2 1" stroke="#50692c" stroke-width="3" stroke-linecap="round"/>`,
  oeuf: () => `<ellipse rx="17" ry="14" fill="#fffdf6" stroke="#e8dcc4"/><circle r="7" fill="#f6a81c"/>`,
  thon: () => `<path d="M-11 3C-9-8 7-9 11-2 9 8-6 10-11 3Z" fill="#efc9b4" stroke="#a0644c" stroke-width="1.5"/>`,
  saumon: () => `<path d="M-14-5Q0-13 13-6L11 7Q-2 2-12 9Z" fill="#ff9a62" stroke="#ffd9bd" stroke-width="1.5" stroke-linejoin="round"/><path d="M-7-6-6 3M0-8 1 1M7-7 7 3" stroke="#ffe3cf" stroke-width="2" stroke-linecap="round"/>`,
  oignons: () => `<path d="M-12 6A12 12 0 0 1 12 6M-7 7A7 7 0 0 1 7 7" fill="none" stroke="#dc8fc4" stroke-width="3.5" stroke-linecap="round"/>`,
  poivrons: () => `<path d="M-13 6Q-10-10 1-9T13 5" fill="none" stroke="#2f7d32" stroke-width="7" stroke-linecap="round"/><path d="M-11 4Q-8-7 1-7" fill="none" stroke="#7cc05a" stroke-width="2" stroke-linecap="round"/>`,
  chevre: () => `<circle r="13" fill="#fffdf8" stroke="#d9cdb4" stroke-width="3"/><path d="M-5-3l3 1M2 4l3-1M3-5l2 1" stroke="#e3dac6" stroke-width="2" stroke-linecap="round"/>`,
  parmesan: () => `<path d="M-14 4-4-8 13-5 6 7Z" fill="#f4d67a" stroke="#d2a63c" stroke-width="1.5" stroke-linejoin="round"/><path d="M-7 2 5-3" stroke="#e2bb55" stroke-width="1.5"/>`,
  gorgonzola: () => `<path d="M-12-6 8-11 13 6-7 11Z" fill="#f7f2df" stroke="#d5cba8" stroke-width="1.5" stroke-linejoin="round"/><path d="M-7-3l5 3-2 5M3-6l1 5 5 2M2 6l3-2" stroke="#4f7f92" stroke-width="2.5" stroke-linecap="round" fill="none"/>`,
  huile: () => `<path d="M0-13C6-4 9 0 9 5A9 9 0 0 1-9 5C-9 0-6-4 0-13Z" fill="#e3b72f" stroke="#a98412" stroke-width="1.5"/><path d="M-4 5a4 4 0 0 0 3 4" stroke="#fbe9a0" stroke-width="2" stroke-linecap="round" fill="none"/>`,
  viande: () => `<path d="M-13-1C-12-10-3-7 3-10S14-4 12 3 3 8-3 10-14 7-13-1Z" fill="#7a4630" stroke="#4f2a1b" stroke-width="1.5"/><path d="M-7 0q4-4 8-2M0 5q4 0 6-3" stroke="#b07a5c" stroke-width="2" stroke-linecap="round" fill="none"/>`,
  tomate: () => `<circle r="12" fill="#e8543a" stroke="#ffb39c" stroke-width="2"/><path d="M0-7V7M-6-3 6 4M-6 4 6-3" stroke="#ffc9a8" stroke-width="2.5" stroke-linecap="round"/>`,
  jambon: () => `<path d="M-12-7 9-10 13 5-8 10Z" fill="#f2a3a0" stroke="#d47f7e" stroke-width="1.5" stroke-linejoin="round"/>`,
  autre: () => `<circle r="10" fill="#f0c56a" stroke="#c4923a" stroke-width="2"/>`,
};
// Trouve le dessin d'après le nom, même pour un ingrédient ajouté par Raphaël.
const LOOKS = [[/bouzelouf|viande|b(œ|oe)uf|agneau|merguez|kebab|poulet|saucisse|chorizo/i, "viande"], [/jambon|dinde|bacon|lardon/i, "jambon"], [/huile/i, "huile"], [/mozza/i, "mozzarella"], [/ch[eè]vre/i, "chevre"], [/parmesan|emmental|gruy|cheddar|fromage/i, "parmesan"], [/gorgonzola|bleu|roquefort/i, "gorgonzola"], [/champi/i, "champignons"], [/olive/i, "olives"], [/poivron|piment/i, "poivrons"], [/l[eé]gume/i, "legumes"], [/roquette|salade|[eé]pinard/i, "roquette"], [/aubergine|courgette/i, "aubergine"], [/basilic|menthe/i, "basilic"], [/origan|herbe|thym/i, "origan"], [/œuf|oeuf/i, "oeuf"], [/saumon|truite/i, "saumon"], [/thon|anchois/i, "thon"], [/oignon|ogni?on/i, "oignons"], [/tomate/i, "tomate"]];
const look = (name) => LOOKS.find(([r]) => r.test(name))?.[1] || "autre";
const icon = (name) => `<svg class="ico" viewBox="-22 -22 44 44" aria-hidden="true"><circle r="22" fill="#cf4a2c"/>${SHAPES[look(name)]()}</svg>`;
const drawMenu = (p) => drawPizza(p.desc.split(",").filter((x) => x.trim() && !/sauce/i.test(x)).map((x, i) => ({ look: look(x), q: 1, i })), !/tomate/i.test(p.desc), p.name);
const drawCustom = (fresh) => drawPizza(Object.entries(custom).map(([id, q]) => { const i = cat.ingredients.findIndex((x) => x.id === id); return { look: look(cat.ingredients[i]?.name || ""), q, i, fresh: id === fresh }; }));
// "fresh" : le seul ingrédient à animer, pour que le reste ne clignote pas.
function drawPizza(list, white, label = "Ta pizza") {
  const tops = list.map(({ look, q, i, fresh }) => {
    const shape = SHAPES[look], n = q * (look === "oeuf" ? 3 : 6);
    return `<g ${fresh ? 'class="pop"' : ""}>${Array.from({ length: n }, (_, k) => {
      const r = 28 + 94 * Math.sqrt((k + .5) / n), a = k * 2.39996 + i * 1.7;
      return `<g transform="translate(${(200 + r * Math.cos(a)).toFixed(1)} ${(200 + r * Math.sin(a)).toFixed(1)}) rotate(${(k * 77 + i * 31) % 360}) scale(1.35)">${shape()}</g>`;
    }).join("")}</g>`;
  }).join("");
  return `<svg viewBox="0 0 400 400" role="img" aria-label="${esc(label)}"><circle cx="200" cy="200" r="180" fill="#d99a52"/><circle cx="200" cy="200" r="172" fill="#ebb872"/><circle cx="200" cy="200" r="150" fill="${white ? "#f0dcae" : "#c23a22"}"/><circle cx="200" cy="200" r="138" fill="${white ? "#f8ebc8" : "#cf4a2c"}"/>${tops}</svg>`;
}

/* ---------- Pages ---------- */
const head = (t, p = "") => `<div class="head"><div class="wrap"><h1>${t}</h1>${p && `<p>${p}</p>`}</div></div>`;
const closed = () => (cat.open ? "" : `<p class="warn" style="margin-bottom:18px">Les commandes sont fermées pour le moment. Reviens plus tard !</p>`);

// La pizza du menu qui a exactement la même recette (une dose de chaque), s'il y en a une.
const recipe = (names) => [...new Set(names.map((x) => x.trim().toLowerCase().replace(/œ/g, "oe").replace(/ogni?on/, "oignon").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/s$/, "")).filter(Boolean))].sort().join("|");
function twin() {
  if (Object.values(custom).some((q) => q !== 1)) return;
  const mine = recipe(["Sauce tomate", ...Object.keys(custom).map((id) => cat.ingredients.find((i) => i.id === id)?.name || "?")]);
  return (cat.pizzas || []).find((p) => p.available && recipe(p.desc.split(",")) === mine);
}
function creer() {
  app.innerHTML = head("Crée ta pizza", "Choisis tes ingrédients, commande, et suis ta pizza en direct.") + `<div class="wrap" style="padding-top:18px">${closed()}</div><div class="wrap sec split make" style="padding-top:0"><div class="stack stick studio" id="draw"></div><div class="stack"><h2>Les ingrédients</h2><div class="stack" id="ings" style="gap:8px"></div>${isIOS && !standalone ? `<div class="card stack" style="margin-top:14px"><h2>Garde l’icône sur ton iPhone</h2><p>Tu seras prévenu quand ta pizza est prête.</p><div><button class="btn" data-install>Voir comment faire</button></div></div>` : standalone && canPush && !load("push-news") ? `<div class="card stack" style="margin-top:14px"><h2>Les nouvelles</h2><p>Reçois un message quand Raphaël fait des pizzas.</p><div><button class="btn" data-news>Activer</button></div></div>` : ""}</div></div>`;
  const paint = (fresh) => {
    const n = Object.keys(custom).length, same = twin();
    $("#draw").innerHTML = `${drawCustom(fresh)}<div class="row between"><b aria-live="polite">${same ? `C’est la ${esc(same.name)}\u00a0!` : n ? `${n} garniture${n > 1 ? "s" : ""}` : "Pâte et sauce tomate"}</b><div class="row"><button class="btn alt sm" id="reset" ${n ? "" : "disabled"}>Recommencer</button><button class="btn sm" id="addc">Ajouter au panier</button></div></div>`;
    $("#ings").innerHTML = cat.ingredients.filter((i) => i.available).map((i) => { const q = custom[i.id] || 0; return `<div class="ing ${q ? "on" : ""}">${icon(i.name)}<b>${esc(i.name)}</b><div class="qty"><button data-q="${esc(i.id)}" data-d="-1" aria-label="Moins de ${esc(i.name)}" ${q ? "" : "disabled"}>−</button><output>${q}</output><button data-q="${esc(i.id)}" data-d="1" aria-label="Plus de ${esc(i.name)}" ${q > 2 ? "disabled" : ""}>+</button></div></div>`; }).join("");
  };
  for (const id in custom) if (!cat.ingredients.some((i) => i.id === id && i.available)) delete custom[id];
  paint();
  app.onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.q) {
      const id = b.dataset.q, d = b.dataset.d, q = (custom[id] || 0) + Number(d);
      if (q > 0) custom[id] = q; else delete custom[id];
      paint(d > 0 && id); $(`[data-q="${CSS.escape(id)}"][data-d="${d}"]`)?.focus({ preventScroll: true });
    } else if (b.id === "reset") { custom = {}; paint(); }
    else if (b.id === "addc" && addToCart(twin() ? { pizza: twin().id, custom: {} } : { custom: { ...custom } })) { custom = {}; paint(); }
  };
}
function menu() {
  const list = cat.pizzas || [];
  app.innerHTML = head("Le menu", "Choisis une pizza, ou crée la tienne.") + `<div class="wrap sec stack">${closed()}${list.length ? `<div class="grid">${list.map((p) => `<article class="card dish ${p.available ? "" : "off"}">${drawMenu(p)}<div class="stack" style="gap:6px"><h3>${esc(p.name)}</h3>${p.desc ? `<p class="mute small">${esc(p.desc)}</p>` : ""}<div><button class="btn sm" data-pizza="${esc(p.id)}" aria-label="Ajouter ${esc(p.name)}" ${p.available ? "" : "disabled"}>${p.available ? "Ajouter" : "Pas dispo"}</button></div></div></article>`).join("")}</div>` : `<p>Pas encore de pizza au menu.</p>`}<div><a class="btn alt" href="#/">Créer ma pizza</a></div></div>`;
  app.onclick = (e) => { const b = e.target.closest("[data-pizza]"); if (b) addToCart({ pizza: b.dataset.pizza, custom: {} }); };
}
function addToCart(it) {
  if (cart.length >= 20) return toast("20 pizzas maximum par commande"), false;
  cart.push({ note: "", ...it }); save("cart", cart); nav(); toast("Ajoutée au panier"); return true;
}
function line(it) {
  if (it.pizza) { const p = (cat.pizzas || []).find((x) => x.id === it.pizza && x.available); return p ? { name: p.name, ing: p.desc } : null; }
  const ing = Object.entries(it.custom).map(([id, q]) => { const g = cat.ingredients.find((x) => x.id === id && x.available); return g && (q > 1 ? `${g.name} ×${q}` : g.name); });
  return ing.includes(undefined) ? null : { ing: ["Sauce tomate", ...ing].join(", ") };
}
function panier() {
  const lines = cart.map(line), bad = lines.some((l) => !l);
  app.innerHTML = head("Mon panier") + (cart.length ? `<form class="wrap sec split side"><div class="stack">${lines.map((l, i) => `<article class="card stack"><div class="row between" style="flex-wrap:nowrap;align-items:start"><div><h3>${l?.name ? esc(l.name) : `Pizza ${i + 1}`}</h3><p class="mute small">${l ? esc(l.ing) : "Elle n’est plus disponible. Retire-la pour commander."}</p></div><button type="button" class="icon" data-del="${i}" aria-label="Retirer la pizza ${i + 1}">×</button></div>${l ? `<label class="small">Un mot pour cette pizza ?<input data-note="${i}" maxlength="200" value="${esc(cart[i].note)}" placeholder="Pour Léa, bien cuite…"></label>` : ""}</article>`).join("")}<div><a class="btn alt" href="#/">Ajouter une autre pizza</a></div><label>Message pour le chef (facultatif)<textarea id="chef" maxlength="500" rows="2" placeholder="Couper en 8 parts…">${esc(chefNote)}</textarea></label></div>
  <div class="card stack stick"><h2>Récapitulatif</h2><label>Ton nom (facultatif)<input id="who" maxlength="40" autocomplete="given-name" value="${esc(who)}"></label><div><b id="oil">Huile piquante ?</b><div class="seg" style="margin-top:8px" role="group" aria-labelledby="oil"><button type="button" data-oil="1" aria-pressed="${hotOil}">Oui</button><button type="button" data-oil="0" aria-pressed="${!hotOil}">Non</button></div></div><p class="total"><b>${plural(cart.length)}</b></p>${closed()}<button class="btn full" ${bad || !cat.open ? "disabled" : ""}>Valider ma commande</button><p class="mute small">Tu reçois un numéro et tu suis ta pizza en direct. Ton nom s’affiche sur ta commande et sur l’écran chez Raphaël.</p></div></form>`
    : `<div class="wrap empty"><h2>Ton panier est vide</h2><p>Crée ta pizza pour commencer.</p><a class="btn" href="#/">Créer ma pizza</a></div>`);
  app.oninput = (e) => { if (e.target.dataset.note) { cart[e.target.dataset.note].note = e.target.value; save("cart", cart); } if (e.target.id === "chef") chefNote = e.target.value; if (e.target.id === "who") { who = e.target.value; save("who", who); } };
  app.onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.del) { cart.splice(b.dataset.del, 1); save("cart", cart); nav(); panier(); }
    if (b.dataset.oil) { hotOil = b.dataset.oil === "1"; app.querySelectorAll("[data-oil]").forEach((x) => x.setAttribute("aria-pressed", x === b)); }
  };
  app.onsubmit = (e) => {
    e.preventDefault();
    busy($("form .btn"), async () => {
      // Le même identifiant est réutilisé si l'envoi échoue : jamais deux commandes.
      const body = JSON.stringify([cart, chefNote, hotOil, who]);
      let p = load("pending", null);
      if (p?.body !== body) { p = { body, id: crypto.randomUUID() }; save("pending", p); }
      const { order } = await api("order", { id: p.id, name: who, items: cart, note: chefNote, hotOil });
      remember(order); cart = []; chefNote = ""; hotOil = false; save("cart", cart); save("pending", null); nav();
      location.hash = `#/suivi/${order.id}`;
    }).then(() => { if ($("form .btn") && location.hash === "#/panier") refreshCatalog(); });
  };
}
function remember(o) { mine = [{ id: o.id, number: o.number }, ...mine.filter((m) => m.id !== o.id)].slice(0, 10); save("mine", mine); }

const LABEL = { recue: "Reçue", acceptee: "Acceptée", preparation: "En préparation", four: "Au four", prete: "Prête", terminee: "Récupérée", annulee: "Annulée" };
const SAY = { recue: "Ta commande est bien arrivée.", acceptee: "C’est bon, on s’en occupe.", preparation: "On prépare ta pizza.", four: "Ta pizza cuit en ce moment.", prete: "Elle est prête.", terminee: "Bon appétit !", annulee: "Cette commande a été annulée." };
const FLOW = ["recue", "acceptee", "preparation", "four", "prete", "terminee"];
const over = (o) => o.status === "terminee" || o.status === "annulee";
function ticket(o) {
  const at = FLOW.indexOf(o.status);
  return `<article class="ticket ${o.status}"><p class="k">Commande</p><p class="big">${num(o.number)}</p>${o.name ? `<p class="who">${esc(o.name)}</p>` : ""}${at < 0 ? "" : `<div class="bar" aria-hidden="true">${FLOW.map((_, i) => `<i class="${i < at ? "done" : i === at ? "at" : ""}"></i>`).join("")}</div>`}<div role="status"><p class="now">${o.status === "prete" ? "La pizza arrive !" : LABEL[o.status]}</p><p>${SAY[o.status]}</p></div>${at >= 0 && at < 4 && load("push-order") !== o.id ? `<button class="btn full" data-tell="${esc(o.id)}">Me prévenir à chaque étape</button>` : ""}<details data-o="${esc(o.id)}"><summary><span>${plural(o.items.length)}</span></summary>${orderItems(o)}</details></article>`;
}
// Une seule commande (#/suivi/id) ou toutes celles passées sur ce téléphone.
function suivi(id) {
  const ids = id ? [id] : mine.map((m) => m.id);
  app.innerHTML = head(id ? "Ma commande" : "Mes commandes") + `<div class="wrap sec stack" id="track"><p>${ids.length ? "Chargement…" : ""}</p></div>`;
  const none = (t) => { $("#track").innerHTML = `<div class="empty"><p>${esc(t)}</p><a class="btn" href="#/">Créer ma pizza</a></div>`; };
  if (!ids.length) return none("Tu n’as pas encore de commande.");
  const got = {}; let last = "";
  const refresh = async () => {
    let err;
    await Promise.all(ids.filter((i) => !got[i] || !over(got[i])).map(async (i) => { try { got[i] = (await api("track", { id: i })).order; } catch (e) { err = e; } }));
    const box = $("#track"), list = ids.map((i) => got[i]).filter(Boolean); if (!box) return;
    if (!list.length) { if (err) none(err.message); return; }
    const key = JSON.stringify(list.map((o) => o.id + o.status)) + load("push-order", ""); if (key === last) return; last = key;
    list.sort((a, b) => over(a) - over(b) || b.number - a.number);
    const open = [...box.querySelectorAll("details[open]")].map((d) => d.dataset.o); // on garde dépliées les commandes ouvertes
    box.innerHTML = `<div class="tickets">${list.map(ticket).join("")}</div>${id && mine.length > 1 ? `<div><a class="btn alt" href="#/suivi">Voir toutes mes commandes</a></div>` : ""}`;
    for (const d of box.querySelectorAll("details")) d.open = open.includes(d.dataset.o);
  };
  app.onclick = (e) => { const b = e.target.closest("[data-tell]"); if (b) busy(b, async () => { if (await enablePush("order", { orderId: b.dataset.tell })) refresh(); }); };
  leave = refresh; refresh(); every(10000, refresh);
}
const orderItems = (o) => `<ol class="items">${o.items.map((i) => `<li><b>${esc(i.name || i.ingredients.join(", "))}</b>${i.name && i.ingredients.length ? `<div class="small">${esc(i.ingredients.join(", "))}</div>` : ""}${i.note ? `<div>→ ${esc(i.note)}</div>` : ""}</li>`).join("")}</ol>`;

/* ---------- Admin ---------- */
function askCode(title) {
    app.innerHTML = head(title) + `<div class="wrap sec"><form class="card stack" style="max-width:420px"><label>Code à 6 chiffres<input name="code" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required autocomplete="current-password" class="pin"></label><button class="btn">Entrer</button></form></div>`;
    const pin = $(".pin"); pin.focus();
    app.oninput = () => { if (/^\d{6}$/.test(pin.value) && !$("form .btn").disabled) $("form").requestSubmit(); };
    app.onsubmit = (e) => { e.preventDefault(); busy($("form .btn"), async () => { try { token = (await api("login", { code: pin.value })).token; } catch (err) { pin.value = ""; pin.focus(); throw err; } save("token", token); route(); }); };
}
function admin(tab = "commandes", id) {
  if (!token) return askCode("Espace admin");
  const T = { commandes: "Commandes", ingredients: "Menu", reglages: "Réglages" };
  app.innerHTML = head("Admin") + `<div class="wrap sec stack" style="padding-top:18px"><div class="seg">${Object.entries(T).map(([k, v]) => `<button data-tab="${k}" aria-pressed="${k === tab}">${v}</button>`).join("")}</div><div id="pane" class="stack"><p>Chargement…</p></div></div>`;
  $(".seg").onclick = (e) => { const t = e.target.dataset.tab; if (t && t !== tab && (tab !== "ingredients" || !editing() || confirm("Quitter sans enregistrer ?"))) { draft = null; location.hash = `#/admin/${t}`; } };
  ({ commandes: adminOrders, ingredients: adminMenu, reglages: adminSettings }[tab] || adminOrders)(id);
}
let known = null, audio;
// Le navigateur n'autorise le son qu'après un appui sur la page.
for (const ev of ["pointerdown", "click", "keydown"]) document.addEventListener(ev, () => { if (token || /^#\/(admin|ecran)/.test(location.hash)) { audio ||= new (window.AudioContext || window.webkitAudioContext)(); audio.resume().then(soundHint, () => {}); } });
// Chaque note : [hauteur, départ, durée, timbre].
const chime = (t) => [[784, t, .22], [1047, t + .13, .22], [1319, t + .26, .5]];
const SOUNDS = {
  livraison: ["Livraison", [...chime(0), ...chime(.9), ...chime(1.8)]],
  cloche: ["Cloche", [[1175, 0, 1.6], [2350, 0, .8], [3290, 0, .4]]],
  dingdong: ["Ding-dong", [[880, 0, .8], [659, .45, 1.2]]],
  carillon: ["Carillon", [[1047, 0, .5], [1319, .16, .5], [1568, .32, .5], [2093, .48, 1]]],
  alarme: ["Alarme", [0, .3, .6, .9].flatMap((t) => [[880, t, .13, "square"], [660, t + .15, .13, "square"]])],
  aucun: ["Aucun son", []],
};
const DEFAULTS = { tvNew: "livraison", tvReady: "livraison", admin: "livraison" };
const soundOf = (k) => { const v = cat.sounds?.[k]; return SOUNDS[v] ? v : DEFAULTS[k]; };
// "short" : une seule fois le carillon, pour les étapes.
function play(name, short) {
  if (audio?.state !== "running") return;
  for (const [f, start, len, type = "triangle"] of short && name === "livraison" ? chime(0) : SOUNDS[name][1]) {
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + start + .02;
    o.type = type; o.frequency.value = f; g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(type === "square" ? .15 : .35, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + len);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + len + .02);
  }
}
function soundHint() { const b = $("#sound"); if (b) b.hidden = audio?.state === "running" || (soundOf("tvNew") === "aucun" && soundOf("tvReady") === "aucun"); }
function adminOrders(focus) {
  let orders = [], old = false, last = "";
  const NEXT = { recue: ["acceptee", "Accepter"], acceptee: ["preparation", "Commencer la préparation"], preparation: ["four", "Mettre au four"], four: ["prete", "Elle est prête"], prete: ["terminee", "Récupérée"] };
  const paint = () => {
    const live = orders.filter((o) => NEXT[o.status]).reverse(), done = orders.filter((o) => !NEXT[o.status]), list = old ? done : live;
    const today = orders.filter((o) => o.status !== "annulee" && new Date(o.created_at).toDateString() === new Date().toDateString());
    $("#pane").innerHTML = `${load("push-admin") ? "" : `<div class="warn row between"><span>Reçois une notification à chaque commande.</span><button class="btn sm" data-notif>Activer</button></div>`}<div class="row between"><p><b>Aujourd’hui :</b> ${today.length} commande${today.length > 1 ? "s" : ""}</p><button class="btn alt sm" data-old>${old ? `En cours (${live.length})` : `Terminées (${done.length})`}</button></div><div class="grid">${list.map((o) => `<article class="card stack order ${o.status}" id="o-${o.id}"><div class="row between"><h2>${num(o.number)}${o.name ? ` · ${esc(o.name)}` : ""}</h2><span class="tag ${o.status}">${LABEL[o.status]}</span></div><p class="mute small">${new Date(o.created_at).toLocaleString("fr-FR", { weekday: "short", hour: "2-digit", minute: "2-digit" })}</p>${orderItems(o)}${o.hot_oil ? "<p><b>Avec huile piquante</b></p>" : ""}${o.note ? `<p class="warn"><b>Message :</b> ${esc(o.note)}</p>` : ""}${NEXT[o.status] ? `<button class="btn" data-id="${o.id}" data-s="${NEXT[o.status][0]}">${NEXT[o.status][1]}</button><button class="btn alt sm" data-id="${o.id}" data-s="annulee">${o.status === "recue" ? "Refuser" : "Annuler"}</button>` : ""}</article>`).join("")}</div>${list.length ? "" : `<div class="empty"><h2>${old ? "Rien ici" : "Pas de commande en cours"}</h2><p>${old ? "" : "Les nouvelles commandes s’affichent ici toutes seules."}</p></div>`}`;
  };
  const refresh = async (force) => {
    try {
      orders = (await api("orders", { token })).orders;
      if (known) {
        const isNew = orders.some((o) => !known.has(o.id)), moved = orders.find((o) => known.has(o.id) && known.get(o.id) !== o.status);
        if (isNew) { play(soundOf("admin")); toast("Nouvelle commande !"); }
        else if (moved) { play(soundOf("admin"), true); toast(`Commande ${num(moved.number)} : ${LABEL[moved.status]}`); }
      }
      known = new Map(orders.map((o) => [o.id, o.status]));
      const k = JSON.stringify(orders.map((o) => o.id + o.status)); if ($("#pane") && (force === true || k !== last)) {
        last = k;
        const target = focus && orders.find((o) => o.id === focus); // arrivée depuis une notification
        if (target) old = !NEXT[target.status];
        paint();
        if (target) { focus = null; const el = document.getElementById(`o-${target.id}`); el.classList.add("hit"); el.scrollIntoView({ block: "center" }); }
      }
    } catch (e) { if (e.status !== 401) toast(e.message); }
  };
  $("#pane").onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if ("old" in b.dataset) { old = !old; paint(); }
    if ("notif" in b.dataset) busy(b, async () => { if (await enablePush("admin", { token })) paint(); });
    if (b.dataset.id) { if (b.dataset.s === "annulee" && !confirm("Annuler cette commande ? La personne verra qu’elle est annulée.")) return; busy(b, async () => { await api("status", { token, id: b.dataset.id, status: b.dataset.s }); await refresh(true); }); }
  };
  leave = refresh; refresh(true); every(8000, refresh);
}
let draft = null;
const editing = () => draft && JSON.stringify(draft) !== JSON.stringify(cat);
function adminMenu() {
  draft ||= structuredClone(cat); draft.pizzas ||= [];
  const parts = (g) => g.desc.split(",").map((x) => x.trim()).filter(Boolean), has = (g, n) => parts(g).some((x) => x.toLowerCase() === n.toLowerCase());
  // Met à jour le dessin et les boutons sans tout refaire, sinon un appui en cours serait perdu.
  const sync = (i) => { const g = draft.pizzas[i], box = $(`[data-mk="${i}"]`); box.querySelector(".mkd").innerHTML = drawMenu(g); box.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", has(g, c.dataset.chip))); };
  const row = (l, g, i, open) => `<details class="card" ${open === g.id ? "open" : ""}><summary><span>${esc(g.name)}${g.available ? "" : " (pas dispo)"}</span><button class="btn alt sm" data-l="${l}" data-rm="${i}" aria-label="Supprimer ${esc(g.name)}">Supprimer</button></summary><div class="stack"><label class="small">Nom<input data-l="${l}" data-i="${i}" data-p="name" value="${esc(g.name)}" maxlength="60"></label>${l === "pizzas" ? `<div class="mkp" data-mk="${i}"><div class="mkd">${drawMenu(g)}</div><b class="small">Touche les ingrédients</b><div class="chips">${["Sauce tomate", ...draft.ingredients.map((x) => x.name)].map((n) => `<button type="button" class="chip" data-chip="${esc(n)}" aria-pressed="${has(g, n)}">${esc(n)}</button>`).join("")}</div></div><label class="small">Ce qu’il y a dessus<textarea data-l="${l}" data-i="${i}" data-p="desc" maxlength="200" rows="2" placeholder="Sauce tomate, mozzarella…">${esc(g.desc)}</textarea></label>` : ""}<label class="check"><input type="checkbox" data-l="${l}" data-i="${i}" data-p="available" ${g.available ? "checked" : ""}>Disponible</label></div></details>`;
  const paint = (open) => {
    $("#pane").innerHTML = `<h2>Les pizzas</h2>${draft.pizzas.map((g, i) => row("pizzas", g, i, open)).join("")}<button class="btn alt" data-new="pizzas">Ajouter une pizza</button><h2 style="margin-top:14px">Les ingrédients</h2>${draft.ingredients.map((g, i) => row("ingredients", g, i, open)).join("")}<button class="btn alt" data-new="ingredients">Ajouter un ingrédient</button><div class="savebar"><button class="btn full" id="savec">Enregistrer</button></div>`;
  };
  paint();
  $("#pane").onchange = (e) => { const { l, i, p } = e.target.dataset; if (p) draft[l][i][p] = p === "available" ? e.target.checked : e.target.value.trim(); if (p === "desc") sync(i); if (p === "name") e.target.closest("details").querySelector("summary span").textContent = e.target.value.trim(); };
  $("#pane").onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.chip) {
      const n = b.dataset.chip, box = b.closest("[data-mk]"), i = box.dataset.mk, g = draft.pizzas[i];
      const list = has(g, n) ? parts(g).filter((x) => x.toLowerCase() !== n.toLowerCase()) : [...parts(g), parts(g).length ? n.toLowerCase() : n];
      const desc = list.map((x, k) => (k ? x : x[0].toUpperCase() + x.slice(1))).join(", ");
      if (desc.length > 200) return toast("La recette est trop longue");
      g.desc = desc; box.parentElement.querySelector("textarea").value = desc; return sync(i);
    }
    if (b.dataset.rm) {
      // Supprime tout de suite, sans toucher aux autres changements pas encore enregistrés.
      const l = b.dataset.l, g = draft[l][b.dataset.rm]; if (!confirm(`Supprimer « ${g.name} » ?`)) return;
      busy(b, async () => {
        const fresh = (await api("catalog")).catalog, rest = (fresh[l] || []).filter((x) => x.id !== g.id);
        if (rest.length !== (fresh[l] || []).length) setCatalog((await api("saveCatalog", { token, catalog: { ...fresh, [l]: rest } })).catalog);
        draft[l] = draft[l].filter((x) => x.id !== g.id); toast(l === "pizzas" ? "Pizza supprimée" : "Ingrédient supprimé"); paint();
      });
    }
    if (b.dataset.new) { const l = b.dataset.new, id = `n${Date.now().toString(36)}`; draft[l].push(l === "pizzas" ? { id, name: "Nouvelle pizza", desc: "Sauce tomate", available: true } : { id, name: "Nouvel ingrédient", available: true }); paint(id); $("details[open]").scrollIntoView({ block: "start" }); $("details[open] input").select(); }
    if (b.id === "savec") busy(b, async () => { const fresh = (await api("catalog")).catalog; setCatalog((await api("saveCatalog", { token, catalog: { ...fresh, pizzas: draft.pizzas, ingredients: draft.ingredients } })).catalog); draft = structuredClone(cat); toast("Enregistré"); paint(); });
  };
}
/* ---------- Écran télé ---------- */
const STEPS = [["Reçue", ["recue", "acceptee"]], ["En préparation", ["preparation"]], ["Au four", ["four"]], ["La pizza arrive !", ["prete"]]];
function ecran() {
  if (!token) return askCode("Écran télé");
  app.innerHTML = `<div class="tvhead"><b>Pizza Raphaël</b><span id="clock"></span><button class="btn sm" id="sound" hidden>Activer le son</button><button class="btn alt sm" id="full">Plein écran</button></div><div class="tv">${STEPS.map(([t, st]) => `<section class="${st[0]}"><h2>${t}</h2><div class="cells"></div></section>`).join("")}</div><div class="pop" id="pop" role="status"></div>`;
  const MAX = 12, seen = new Set(), was = new Map(); let first = true, turn = 0;
  const cells = (box, list) => {
    box.dataset.n = list.length > 6 ? "l" : list.length > 3 ? "m" : "s";
    box.innerHTML = list.slice(0, MAX).map((o) => `<div class="cell ${o.status === "prete" && !first && !seen.has(o.id) ? "new" : ""}"><strong>${num(o.number)}</strong>${o.name ? `<span>${esc(o.name)}</span>` : ""}</div>`).join("") + (list.length > MAX ? `<p>+ ${list.length - MAX}</p>` : "");
  };
  let last = "";
  // Notifications sur la télé, l'une après l'autre, chacune avec son son.
  const POP = { recue: "Nouvelle commande", acceptee: "Commande acceptée", preparation: "En préparation", four: "Au four", prete: "La pizza arrive !" }, pops = []; let busyPop = false;
  const pop = () => {
    const box = $("#pop"); if (busyPop || !box || !pops.length) return; busyPop = true;
    const { o, sound, short } = pops.shift();
    box.innerHTML = `<img src="icons/icon-192.png" alt=""><div><p>${POP[o.status]}</p><strong>${num(o.number)}${o.name ? ` · ${esc(o.name)}` : ""}</strong></div>`;
    box.className = `pop on ${o.status}`; play(soundOf(sound), short);
    setTimeout(() => { box.classList.remove("on"); setTimeout(() => { busyPop = false; pop(); }, 500); }, 6000);
  };
  const refresh = async () => {
    if (!$("#clock")) return;
    $("#clock").textContent = new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    soundHint(); if (++turn % 6 === 0) refreshCatalog(); // un son changé dans l'admin arrive ici en 30 secondes
    try {
      // Les commandes oubliées de la veille ne restent pas à l'écran.
      const all = (await api("orders", { token })).orders.filter((o) => Date.now() - new Date(o.created_at) < 12 * 3600e3).reverse();
      const key = JSON.stringify(all.map((o) => [o.id, o.status])); if (key === last || !$(".tv")) return; last = key;
      const ready = all.filter((o) => o.status === "prete");
      app.querySelectorAll(".cells").forEach((box, i) => cells(box, all.filter((o) => STEPS[i][1].includes(o.status))));
      if (!first) {
        for (const o of all) {
          const before = was.get(o.id); if (before === o.status || !POP[o.status]) continue;
          for (let i = pops.length; i--;) if (pops[i].o.id === o.id) pops.splice(i, 1); // seule la dernière étape compte
          pops[o.status === "prete" ? "unshift" : "push"]({ o, sound: o.status === "prete" ? "tvReady" : "tvNew", short: Boolean(before) && o.status !== "prete" });
        }
        pop();
      }
      ready.forEach((o) => seen.add(o.id)); all.forEach((o) => was.set(o.id, o.status)); first = false;
    } catch { /* coupure : on garde l'affichage et on réessaie */ }
  };
  const awake = () => navigator.wakeLock?.request("screen").catch(() => {});
  $("#full").onclick = () => { document.documentElement.requestFullscreen?.().catch(() => {}); awake(); };
  awake(); leave = () => { awake(); refresh(); }; refresh(); every(5000, refresh);
}
function adminSettings() {
  $("#pane").innerHTML = `<div class="card stack"><h2>Commandes ${cat.open ? "ouvertes" : "fermées"}</h2><p>${cat.open ? "Tout le monde peut commander." : "Personne ne peut commander pour le moment."}</p><div><button class="btn" id="toggle">${cat.open ? "Fermer les commandes" : "Ouvrir les commandes"}</button></div></div>
  <div class="card stack"><h2>Notifications sur ce téléphone</h2><p>${load("push-admin") ? "Activées : tu es prévenu à chaque commande." : "Pas encore activées."}</p><div><button class="btn" id="notif">${load("push-admin") ? "Réactiver" : "Activer"}</button></div></div>
  <div class="card stack"><h2>Écran télé</h2><p>Affiche les numéros en préparation et les pizzas qui arrivent. Sur la télé, ouvre ce lien et tape le code :</p><p style="overflow-wrap:anywhere"><b>${esc(location.host + location.pathname)}#/ecran</b></p><div><a class="btn" href="#/ecran">Ouvrir l’écran</a></div></div>
  <div class="card stack"><h2>Les sons</h2>${[["tvNew", "Télé : commandes et étapes"], ["tvReady", "Télé : la pizza arrive"], ["admin", "Admin : commandes et étapes"]].map(([k, t]) => `<div class="son"><label>${t}<select data-son="${k}">${Object.entries(SOUNDS).map(([id, [n]]) => `<option value="${id}" ${id === soundOf(k) ? "selected" : ""}>${n}</option>`).join("")}</select></label><button class="btn alt sm" data-play="${k}" aria-label="Écouter : ${t}">Écouter</button></div>`).join("")}<p class="mute small">Le son de l’admin marche quand la page est ouverte. Téléphone verrouillé, c’est le son des notifications de l’iPhone.</p></div>
  <form class="card stack"><h2>Envoyer un message</h2><p>Il arrive en notification chez ceux qui ont dit oui.</p><label>Titre<input name="title" maxlength="60" required></label><label>Message<textarea name="body" maxlength="180" rows="3" required></textarea></label><div><button class="btn">Envoyer</button></div></form>
  <div><button class="btn alt" id="out">Se déconnecter</button></div>`;
  $("#pane").onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.play) play($(`[data-son="${b.dataset.play}"]`).value);
    if (b.id === "toggle") busy(b, async () => { const fresh = (await api("catalog")).catalog; setCatalog((await api("saveCatalog", { token, catalog: { ...fresh, open: !cat.open } })).catalog); adminSettings(); });
    if (b.id === "notif") busy(b, async () => { if (await enablePush("admin", { token })) adminSettings(); });
    if (b.id === "out") busy(b, async () => { if (load("push-admin")) await disablePush("admin"); token = ""; save("token", ""); known = null; location.hash = "#/"; });
  };
  $("#pane").onchange = (e) => {
    const k = e.target.dataset.son; if (!k) return; const v = e.target.value; play(v);
    busy(e.target, async () => { const fresh = (await api("catalog")).catalog; setCatalog((await api("saveCatalog", { token, catalog: { ...fresh, sounds: { ...DEFAULTS, ...fresh.sounds, [k]: v } } })).catalog); toast("Son enregistré"); });
  };
  $("#pane form").onsubmit = (e) => { e.preventDefault(); const f = e.target, d = Object.fromEntries(new FormData(f)); if (!confirm("Envoyer ce message à tous les abonnés ?")) return; busy($(".btn", f), async () => { const { sent } = await api("broadcast", { token, ...d }); toast(`Envoyé à ${sent} téléphone${sent > 1 ? "s" : ""}`); f.reset(); }); };
}

/* ---------- Navigation ---------- */
const ICONS = { "": "M12 5v14M5 12h14", menu: "M5 4h14v16H5zM9 9h6M9 13h6", panier: "M5 8h14l-1 12H6zM9 8a3 3 0 0 1 6 0", suivi: "M12 7v5l3 2M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18" };
function nav() {
  const cur = location.hash.split("/")[1] || "";
  $("#nav").innerHTML = [["menu", "Menu"], ["", "Créer"], ["panier", "Panier"], ["suivi", "Suivi"]].map(([k, v]) => `<a href="#/${k}" ${k === cur ? 'aria-current="page"' : ""}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[k]}"/></svg>${v}${k === "panier" && cart.length ? `<b>${cart.length}</b>` : ""}</a>`).join("");
}
function route() {
  $("#toast").classList.remove("on"); clearInterval(timer); leave = null; app.onclick = app.oninput = app.onsubmit = null; if (dlg.open) dlg.close();
  const [, page = "", arg, id] = location.hash.split("/");
  document.body.classList.toggle("tvmode", page === "ecran" && Boolean(token));
  nav(); if (page !== "admin") { draft = null; known = null; }
  if (!cat && page !== "admin") app.innerHTML = head("Pizza Raphaël") + `<div class="wrap empty"><p>${window.PIZZA_API ? "Chargement…" : "Le site ouvre bientôt."}</p></div>`;
  else if (!cat) app.innerHTML = head("Admin") + `<div class="wrap empty"><p>Chargement…</p></div>`;
  else ({ menu, panier, suivi, admin, ecran }[page] || creer)(arg, id);
  scrollTo(0, 0);
}
function setCatalog(c) { cat = c; save("catalog", c); }
async function refreshCatalog() {
  try {
    const r = await api("catalog"), changed = JSON.stringify(r.catalog) !== JSON.stringify(cat);
    vapidKey = r.vapidKey; save("vapid", vapidKey);
    if (changed) { const first = !cat; setCatalog(r.catalog); if (first || !/^#\/(admin|suivi|ecran)/.test(location.hash)) route(); }
  } catch (e) { if (!cat) app.innerHTML = head("Pizza Raphaël") + `<div class="wrap empty"><p>${esc(e.message)}</p><button class="btn" onclick="location.reload()">Réessayer</button></div>`; }
}
app.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if ("install" in b.dataset) installHelp();
  if ("news" in b.dataset) busy(b, async () => { if (await enablePush("news")) route(); });
});
$("#foot").innerHTML = `<div class="wrap"><p>© ${new Date().getFullYear()} Pizza Raphaël</p><button id="code">Code</button></div>`;
$("#code").onclick = () => { location.hash = "#/admin"; };
addEventListener("hashchange", route);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { leave?.(); refreshCatalog(); } });
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js");
  navigator.serviceWorker.addEventListener("message", (e) => { if (e.data?.go) location.hash = e.data.go; else leave?.(); });
}
route(); refreshCatalog();
