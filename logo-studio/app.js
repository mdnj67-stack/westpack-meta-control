// Logo studio - the page. The store's own photo of the chosen box, bag or gift box, with Westpack's demo print taken
// out and the customer's name or logo pressed in, in the chosen foil, at the size and place the logo module allows.
// Every choice offered is one the store's logo module offers for that product (data/catalogue.json, built from it),
// so what is shown can be produced. Ordering happens on the product page, in that module.
import "./rules.js";
import { createStage } from "./photo-stage.js";
import { FONTS, loadFonts, textMask, readFile, imageMask } from "./print.js";

const R = globalThis.WestpackLogoRules;
const HERE = new URL(".", import.meta.url).href.replace(/\/$/, "");
const SITE = new URL("..", import.meta.url).href.replace(/\/$/, "");

const T = {
  brand: "Logo studio",
  namePh: "Skriv jeres navn …", stamp: "Præg", upload: "Upload logo", uploaded: "Jeres logo",
  invert: "Byt om", removeLogo: "Brug navn i stedet",
  collection: "Se hele kollektionen", collectionTitle: "Jeres logo på hele kollektionen", collectionSub: "Klik på en æske for at vælge den.", close: "Luk",
  save: "Gem billede", share: "Kopiér link", copied: "Link kopieret",
  step1: "Vælg emballage", sizeColour: "Størrelse og farve", printCard: "Trykket", orderCard: "Bestil",
  all: "Alle", boxes: "Smykkeæsker", gifts: "Gaveæsker", bags: "Bæreposer",
  size: "Størrelse", colour: "Farve", placement: "Placering", foil: "Folie", logoSize: "Logostørrelse",
  limits: (max) => `maks. ${max}`,
  mapHint: "Træk logoet for at flytte det inden for trykfeltet.", centre: "Centrér",
  standIn: (d) => `Fotoet viser ${d}. Tryk, folie og mål følger den valgte vare.`,
  groups: { Metallisk: "Metallisk", Blank: "Blank", Mat: "Mat" },
  notes: {
    colours: (n, foil) => `Logoet har ${n} farver. Foliepræg er én farve, så det hele trykkes i ${foil.toLowerCase()}.`,
    gradient: () => "Dele af logoet er bløde: farveovergange, skygger eller foto. Folie trykker kun skarpe flader, så her ser du den skarpe udgave.",
    line: (v, g) => `Den tyndeste streg er ca. ${fmt(v, 2)} mm i denne størrelse. Foliepræg kræver typisk mindst ${fmt(g, 1)} mm, så gør logoet større, eller lad vores grafikere se på det.`,
    gap: (v, g) => `Det mindste mellemrum er ca. ${fmt(v, 2)} mm. Under ${fmt(g, 1)} mm kan folien lukke det til.`,
    proof: "Vores grafikere tjekker hvert logo og retter det gratis, hvis det ikke kan trykkes pænt. I får en digital korrektur før produktion.",
    guide: "Stregtykkelserne er almindelige retningslinjer for foliepræg.",
  },
  product: "Vare", printed: "Tryk", logoPrint: "Logotryk", free: "Gratis", perPiece: (p) => `${fmt(p, 2)} kr. pr. stk. pr. tryk`,
  production: "Produktionstid", minQty: "Mindste antal", withLogo: (n) => `${n} stk. med logo`,
  priceAt: (n) => `pr. stk. ved ${n} stk.`, priceDown: (p, n) => `Ned til ${fmt(p, 2)} kr. ved ${fmt(n, 0)} stk.`,
  cta: "Gå til varen og bestil", ctaNote: "På varesiden lægger I logoet i logomodulet og vælger den samme folie og placering.",
  privateNote: "Et uploadet logo bliver på jeres enhed og sendes ingen steder.",
  unreadable: "Filen kunne ikke læses. Prøv en PNG, JPG eller SVG.",
  loading: "Gør studiet klar …",
  construction: { lidbase: "Låg og bund", round: "Rund", hinged: "Med hængsel", book: "Magnetlåg", drawer: "Skuffe", bag: "Bærepose", tent: "Med satinbånd" },
  defaultName: "Dit navn",
};
const fmt = (v, d) => Number(v).toLocaleString("da-DK", { minimumFractionDigits: d, maximumFractionDigits: d });
const ICON = {
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V4.5M7.5 9 12 4.5 16.5 9M4.5 14.5v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3"/></svg>',
  grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3.5" y="3.5" width="7" height="7" rx="1"/><rect x="13.5" y="3.5" width="7" height="7" rx="1"/><rect x="3.5" y="13.5" width="7" height="7" rx="1"/><rect x="13.5" y="13.5" width="7" height="7" rx="1"/></svg>',
  save: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19h14"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4 21 19H3z"/><path d="M12 10v4M12 16.5v.5"/></svg>',
};

function el(tag, attrs = {}, kids = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "html") n.innerHTML = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "style" && typeof v === "object") Object.assign(n.style, v);
    else n.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of [].concat(kids)) if (c != null && c !== false) n.append(c.nodeType ? c : document.createTextNode(String(c)));
  return n;
}
const pressed = (b) => (b ? "true" : "false");
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const imgUrl = (u, s = 300) => (u ? `${u}${u.includes("?") ? "&" : "?"}width=${s}&height=${s}` : "");
function categoryOf(fam) {
  if (fam.construction === "bag") return "bags";
  if (fam.name === "Monaco ECO" || /gaveæske/i.test(fam.name)) return "gifts";
  return "boxes";
}
function shortName(model) {
  let n = model.name;
  if (n.toLowerCase().startsWith(model.family.toLowerCase())) n = n.slice(model.family.length);
  n = n.replace(/^[\s,]+/, "");
  return n.charAt(0).toUpperCase() + n.slice(1);
}
const lightness = (hex) => { const h = String(hex || "#888888").replace("#", ""); const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };

function readHash() {
  try { const m = location.hash.match(/ls=([^&]+)/); return m ? JSON.parse(decodeURIComponent(escape(atob(m[1])))) : {}; } catch { return {}; }
}
function writeHash(s) {
  const data = { f: s.family, m: s.modelId, s: s.sku, p: s.printKey, c: s.foil, t: s.mode === "text" ? s.text : undefined, n: s.font, w: s.width ? Math.round(s.width * 10) / 10 : undefined, o: s.offset.map((v) => Math.round(v * 10) / 10) };
  try { history.replaceState(null, "", `${location.pathname}${location.search}#ls=${btoa(unescape(encodeURIComponent(JSON.stringify(data))))}`); } catch { /* the address is a convenience */ }
}

async function main() {
  const host = document.getElementById("westpack-logo-studio") || document.querySelector("[data-westpack-logo-studio]");
  if (!host || host.dataset.ready) return;
  host.dataset.ready = "1";
  host.classList.add("wpls");
  host.innerHTML = "";
  // the hero runs the full width of the window, without the scrollbar (100vw would include it and scroll sideways)
  const bleed = () => host.style.setProperty("--ls-vw", `${document.documentElement.clientWidth}px`);
  bleed();
  addEventListener("resize", bleed);
  const loading = el("div", { class: "ls-boot" }, [el("div", { class: "ls-boot-mark" }, T.brand), el("div", {}, T.loading)]);
  host.append(loading);

  let catalogue, photos;
  try {
    [catalogue, photos] = await Promise.all([
      fetch(`${HERE}/data/catalogue.json`, { mode: "cors" }).then((r) => r.json()),
      fetch(`${HERE}/data/photos.json`, { mode: "cors" }).then((r) => r.json()),
    ]);
  } catch {
    loading.lastChild.textContent = "Studiet kunne ikke hentes. Prøv igen om lidt.";
    return;
  }
  catalogue.models = catalogue.models.filter((m) => R.offered(m.name));
  const models = new Map(catalogue.models.map((m) => [m.id, m]));
  const foils = catalogue.foils;
  // a family is in the photo studio when at least one of its products has a measured photo
  const familyPhotos = new Map();
  for (const m of catalogue.models) for (const v of m.variants) for (const e of photos[v.sku] || []) {
    if (!familyPhotos.has(m.family)) familyPhotos.set(m.family, []);
    familyPhotos.get(m.family).push({ ...e, sku: v.sku, model: m });
  }
  for (const f of catalogue.families) f.models = f.models.filter((id) => models.has(id));
  catalogue.families = catalogue.families.filter((f) => f.models.length && familyPhotos.has(f.name));
  loadFonts(SITE);

  // ---- layout ----
  const stageHost = el("div", { class: "ls-stage" });
  const title = el("div", { class: "ls-title" });
  const standIn = el("div", { class: "ls-standin", hidden: true });
  const tools = el("div", { class: "ls-tools" });
  const rail = el("div", { class: "ls-rail", role: "group", "aria-label": T.foil });
  const composer = el("div", { class: "ls-composer" });
  const hero = el("section", { class: "ls-hero" }, [stageHost, el("div", { class: "ls-top" }, [el("div", { class: "ls-brand" }, T.brand), title, standIn]), tools, rail, composer]);
  const familiesSec = el("section", { class: "ls-families-sec" });
  const sizeCard = el("section", { class: "ls-card" });
  const printCard = el("section", { class: "ls-card" });
  const orderCard = el("section", { class: "ls-card ls-order" });
  const details = el("div", { class: "ls-details" }, [sizeCard, printCard, orderCard]);
  const collection = el("div", { class: "ls-collection", hidden: true, role: "dialog", "aria-modal": "true", "aria-label": T.collectionTitle });
  host.replaceChildren(hero, familiesSec, details, collection);
  const stage = createStage(stageHost, { base: SITE });

  // ---- state ----
  const h = readHash();
  const s = {
    category: "all",
    family: h.f && catalogue.families.find((f) => f.name === h.f) ? h.f : catalogue.families[0].name,
    modelId: null, sku: null, printKey: null, foil: null,
    mode: "text", text: typeof h.t === "string" ? h.t : T.defaultName, font: FONTS[h.n] ? h.n : "classic",
    upload: null, invert: false, width: Number(h.w) || null, offset: Array.isArray(h.o) ? h.o : [0, 0],
    logo: null, maskUrl: null, allSizes: false,
  };
  const fam = () => catalogue.families.find((f) => f.name === s.family);
  const model = () => models.get(s.modelId);
  const variant = () => model().variants.find((v) => v.sku === s.sku) || model().variants[0];
  const print = () => model().prints.find((p) => p.key === s.printKey) || model().prints[0];
  function pickModel(id, keep = {}) {
    const m = models.get(id) || models.get(fam().models[0]);
    s.modelId = m.id;
    const v = m.variants.find((x) => x.sku === keep.sku) || m.variants.find((x) => (photos[x.sku] || []).length) || m.variants[0];
    s.sku = v.sku;
    const p = m.prints.find((x) => x.key === keep.printKey) || m.prints.find((x) => x.placement === keep.placement) || m.prints.find((x) => x.placement === "OUTSIDE_LID") || m.prints.find((x) => x.placement === "FRONTSIDE") || m.prints[0];
    s.printKey = p.key;
    if (!m.foils.includes(s.foil)) s.foil = m.foils.find((c) => /^GOLD/.test(c)) || m.foils[0];
  }
  {
    const f = fam();
    // a family opens on the size that has a photo
    const withPhoto = f.models.find((id) => models.get(id).variants.some((v) => (photos[v.sku] || []).length));
    pickModel(h.m && f.models.includes(h.m) ? h.m : withPhoto || f.models[0], { sku: h.s, printKey: h.p });
    if (h.c && model().foils.includes(h.c)) s.foil = h.c;
  }
  // the photo for what is chosen: its own if measured, else the family's photo of the same placement
  function photoFor() {
    const p = print();
    const own = (photos[s.sku] || []).find((e) => e.placement === p.placement);
    if (own) return { entry: own, standIn: null };
    // no photo of its own: the closest one there is - the same colour in another size, then the same size in another
    // colour, then any of the family's photos with this print placement (labelled either way)
    const list = familyPhotos.get(s.family) || [];
    const placed = list.filter((e) => e.placement === p.placement);
    const pool = placed.length ? placed : list;
    const label = variant().label;
    const labelOf = (e) => (e.model.variants.find((x) => x.sku === e.sku) || {}).label;
    const same = pool.find((e) => labelOf(e) === label) || pool.find((e) => e.model.id === s.modelId) || pool[0];
    if (!same) return { entry: null, standIn: null };
    const v = same.model.variants.find((x) => x.sku === same.sku);
    return { entry: same, standIn: `${shortName(same.model).toLowerCase()} i ${v.desc.split("/")[0].trim().toLowerCase()}` };
  }

  // ---- the print ----
  async function makeLogo() {
    await loadFonts(SITE);
    if (s.mode === "upload" && s.upload) s.logo = imageMask(s.upload, { invert: s.invert });
    else s.logo = textMask(s.text || T.defaultName, s.font);
    s.maskUrl = s.logo ? s.logo.mask.toDataURL() : null;
    fitWidth();
  }
  function fitWidth() {
    if (!s.logo) return;
    const p = print();
    const f = R.fitLogo(s.logo.aspect, p, model().minCliche);
    // the studio opens on a generous print, three quarters of the largest the module allows
    const start = Math.min(f.maxWidth, Math.max(f.width, f.maxWidth * 0.75));
    s.width = s.width ? R.clampWidth(s.width, s.logo.aspect, p, model().minCliche) : start;
    s.offset = R.clampOffset(s.offset, [s.width, s.width / s.logo.aspect], p);
  }
  const foilInfo = (code) => { const f = foils[code] || {}; return { code, label: f.label || code, group: f.group || "", swatch: f.swatch, draw: R.foilOf(code, f.group, f.hex) }; };
  let current = null;
  function printOnPhoto() {
    if (!s.logo || !current || !current.entry) return null;
    const p = print();
    // the photo may show another size of the family: the print keeps its share of the face
    const k = current.entry.face[0] / p.face[0];
    return { maskUrl: s.maskUrl, size: [s.width * k, (s.width / s.logo.aspect) * k], offset: [s.offset[0] * k, s.offset[1] * k], foil: foilInfo(s.foil) };
  }
  async function showProduct({ stamp = "full" } = {}) {
    const next = photoFor();
    const changed = !current || !next.entry || !current.entry || next.entry.p !== current.entry.p;
    current = next;
    standIn.hidden = !next.standIn;
    standIn.textContent = next.standIn ? T.standIn(next.standIn) : "";
    renderTitle();
    if (!next.entry) return;
    if (changed) {
      hero.classList.add("is-switching");
      const ok = await stage.setPhoto(next.entry);
      hero.classList.remove("is-switching");
      if (!ok) return;
    }
    stage.setPrint(printOnPhoto());
    if (stamp) stage.stamp({ quick: stamp === "quick" });
  }
  const restamp = debounce(() => { stage.setPrint(printOnPhoto()); stage.stamp({ quick: true }); }, 650);

  // ---- hero chrome ----
  function renderTitle() {
    const m = model(), v = variant();
    title.replaceChildren(el("div", { class: "ls-fam" }, m.family), el("div", { class: "ls-var" }, `${shortName(m)} · ${v.desc.split("/")[0].trim()}`));
  }
  function renderTools() {
    tools.replaceChildren(
      el("button", { class: "ls-pill", type: "button", onclick: openCollection, html: `${ICON.grid}<span>${T.collection}</span>` }),
      el("button", { class: "ls-iconbtn", type: "button", title: T.save, "aria-label": T.save, html: ICON.save, onclick: saveImage }),
    );
  }
  function renderRail() {
    const m = model();
    const order = ["Metallisk", "Blank", "Mat"];
    const codes = m.foils.slice().sort((a, b) => order.indexOf((foils[a] || {}).group) - order.indexOf((foils[b] || {}).group));
    rail.replaceChildren(...codes.map((code) => {
      const f = foils[code] || {};
      return el("button", { class: "ls-coin", type: "button", title: `${f.label} · ${T.groups[f.group] || f.group}`, "aria-label": `${f.label}, ${f.group}`, "aria-pressed": pressed(code === s.foil),
        onclick: () => { s.foil = code; renderRail(); renderPrint(); renderOrder(); stage.setPrint(printOnPhoto()); stage.stamp({ quick: true }); writeHash(s); },
      }, el("span", { style: { backgroundColor: f.hex || "#bbb", backgroundImage: f.swatch ? `url("${f.swatch}")` : "none" } }));
    }));
  }
  function renderComposer() {
    const input = el("input", { class: "ls-name", type: "text", value: s.mode === "text" ? s.text : "", maxlength: 40, placeholder: T.namePh, "aria-label": T.namePh, autocomplete: "organization", disabled: s.mode === "upload" });
    input.addEventListener("input", async () => { s.mode = "text"; s.text = input.value; await makeLogo(); renderPrint(); renderOrder(); restamp(); writeHash(s); });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { stage.stamp(); } });
    const fonts = el("div", { class: "ls-fonts", role: "group", "aria-label": "Skrifttype" }, Object.entries(FONTS).map(([k, f]) => el("button", {
      class: "ls-font", type: "button", title: f.label, "aria-pressed": pressed(s.mode === "text" && s.font === k),
      onclick: async () => { s.mode = "text"; s.font = k; await makeLogo(); renderComposer(); renderPrint(); stage.setPrint(printOnPhoto()); stage.stamp({ quick: true }); writeHash(s); },
    }, el("b", { style: { fontFamily: `"${f.family}", serif`, fontWeight: f.weight } }, "Aa"))));
    const file = el("input", { type: "file", accept: "image/png,image/jpeg,image/svg+xml,image/webp", hidden: true });
    const take = async (f) => {
      if (!f) return;
      try { s.upload = await readFile(f); s.mode = "upload"; s.invert = false; s.width = null; s.offset = [0, 0]; await makeLogo(); renderComposer(); renderPrint(); renderOrder(); stage.setPrint(printOnPhoto()); stage.stamp(); }
      catch { alert(T.unreadable); }
    };
    file.addEventListener("change", () => take(file.files[0]));
    const up = s.mode === "upload" && s.upload
      ? el("div", { class: "ls-upchip" }, [
        el("span", {}, T.uploaded),
        el("button", { type: "button", onclick: async () => { s.invert = !s.invert; await makeLogo(); renderPrint(); stage.setPrint(printOnPhoto()); stage.stamp({ quick: true }); } }, T.invert),
        el("button", { type: "button", onclick: async () => { s.mode = "text"; s.width = null; await makeLogo(); renderComposer(); renderPrint(); stage.setPrint(printOnPhoto()); stage.stamp({ quick: true }); } }, T.removeLogo),
      ])
      : el("button", { class: "ls-upload", type: "button", title: T.upload, "aria-label": T.upload, html: `${ICON.upload}<span>${T.upload}</span>`, onclick: () => file.click() });
    composer.replaceChildren(input, fonts, up, file, el("button", { class: "ls-stampbtn", type: "button", onclick: () => stage.stamp() }, T.stamp));
    composer.ondragover = (e) => { e.preventDefault(); composer.classList.add("is-over"); };
    composer.ondragleave = () => composer.classList.remove("is-over");
    composer.ondrop = (e) => { e.preventDefault(); composer.classList.remove("is-over"); take(e.dataTransfer.files[0]); };
  }
  async function saveImage() {
    const c = await stage.composite();
    if (!c) return;
    const a = el("a", { href: c.toDataURL("image/jpeg", 0.92), download: `westpack-${model().family.toLowerCase().replace(/\s+/g, "-")}-logo.jpg` });
    document.body.append(a); a.click(); a.remove();
  }

  // ---- families ----
  function renderFamilies() {
    const filter = el("div", { class: "ls-filter", role: "group" }, ["all", "boxes", "gifts", "bags"].map((k) => el("button", {
      type: "button", "aria-pressed": pressed(s.category === k), onclick: () => { s.category = k; renderFamilies(); },
    }, T[k])));
    const list = catalogue.families.filter((f) => s.category === "all" || categoryOf(f) === s.category);
    const strip = el("div", { class: "ls-famstrip" }, list.map((f) => {
      const e = familyPhotos.get(f.name)[0];
      return el("button", { class: "ls-famcard", type: "button", "aria-pressed": pressed(f.name === s.family),
        onclick: () => chooseFamily(f.name),
      }, [el("span", { class: "ls-famimg" }, el("img", { src: imgUrl(`https://westpack.b-cdn.net/media/catalog/product/${e.p}`, 360), alt: "", loading: "lazy" })), el("b", {}, f.name), el("small", {}, T.construction[f.construction] || "")]);
    }));
    familiesSec.replaceChildren(el("div", { class: "ls-sechead" }, [el("div", { class: "ls-h", role: "heading", "aria-level": "2" }, T.step1), filter]), strip);
    const sel = strip.querySelector('[aria-pressed="true"]');
    if (sel) requestAnimationFrame(() => { strip.scrollLeft = Math.max(0, sel.offsetLeft - strip.clientWidth / 2 + sel.clientWidth / 2); });
  }
  async function chooseFamily(name, { stamp = "full" } = {}) {
    if (name === s.family && current) return;
    const keepPlacement = print().placement;
    s.family = name; s.allSizes = false; s.width = null; s.offset = [0, 0];
    const f = fam();
    const withPhoto = f.models.find((id) => models.get(id).variants.some((v) => (photos[v.sku] || []).length));
    pickModel(withPhoto || f.models[0], { placement: keepPlacement });
    fitWidth();
    renderAll();
    await showProduct({ stamp });
  }

  // ---- size and colour ----
  function renderSize() {
    const m = model(), v = variant();
    const all = fam().models;
    const shown = s.allSizes || all.length <= 9 ? all : all.slice(0, 8).concat(all.indexOf(s.modelId) >= 8 ? [s.modelId] : []);
    const sizes = el("div", { class: "ls-chips" }, shown.map((id) => {
      const mm = models.get(id);
      return el("button", { class: "ls-chip", type: "button", "aria-pressed": pressed(id === s.modelId),
        onclick: async () => { pickModel(id, { placement: print().placement }); s.width = null; fitWidth(); renderAll(); await showProduct({ stamp: "quick" }); },
      }, [shortName(mm), el("small", {}, `${mm.dims.join(" × ")} mm`)]);
    }));
    const swatches = el("div", { class: "ls-swatches" }, m.variants.map((x) => el("button", {
      class: "ls-swatch", type: "button", title: x.desc, "aria-label": x.desc, "aria-pressed": pressed(x.sku === s.sku),
      onclick: async () => { s.sku = x.sku; renderAll(); await showProduct({ stamp: "quick" }); },
    }, el("span", { style: { backgroundColor: x.colour || x.outside || "#999" } }))));
    sizeCard.replaceChildren(
      el("div", { class: "ls-h", role: "heading", "aria-level": "2" }, T.sizeColour),
      el("div", { class: "ls-label" }, [T.size, el("span", {}, `${m.dims.join(" × ")} mm`)]), sizes,
      shown.length < all.length ? el("button", { class: "ls-link ls-more", type: "button", onclick: () => { s.allSizes = true; renderSize(); } }, `Vis alle ${all.length} størrelser`) : null,
      el("div", { class: "ls-label" }, [T.colour, el("span", {}, v.desc)]), swatches,
    );
  }

  // ---- the print ----
  function renderPrint() {
    const m = model(), p = print();
    const chosen = foilInfo(s.foil);
    const placements = el("div", { class: "ls-chips" }, m.prints.map((x) => el("button", {
      class: "ls-chip", type: "button", "aria-pressed": pressed(x.key === s.printKey),
      onclick: async () => { s.printKey = x.key; s.width = null; s.offset = [0, 0]; fitWidth(); renderPrint(); renderOrder(); await showProduct({ stamp: "quick" }); writeHash(s); },
    }, [x.label, el("small", {}, `maks. ${x.max[0]} × ${x.max[1]} mm`)])));
    const logo = s.logo;
    const fit = logo ? R.fitLogo(logo.aspect, p, m.minCliche) : null;
    const readout = el("div", { class: "ls-mm" }, logo ? `${fmt(s.width, 0)} × ${fmt(s.width / logo.aspect, 0)} mm` : "");
    const range = el("input", { class: "ls-range", type: "range", min: fit ? Math.floor(fit.minWidth) : 5, max: fit ? Math.floor(fit.maxWidth) : 70, step: 1, value: Math.round(s.width || 0), "aria-label": T.logoSize });
    range.addEventListener("input", () => {
      s.width = R.clampWidth(Number(range.value), logo.aspect, p, m.minCliche);
      s.offset = R.clampOffset(s.offset, [s.width, s.width / logo.aspect], p);
      readout.textContent = `${fmt(s.width, 0)} × ${fmt(s.width / logo.aspect, 0)} mm`;
      stage.setPrint(printOnPhoto()); drawMap(); renderNotes(); renderOrder();
    });
    range.addEventListener("change", () => writeHash(s));
    const map = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    map.setAttribute("viewBox", `0 0 ${p.face[0]} ${p.face[1]}`);
    map.setAttribute("role", "img");
    map.setAttribute("aria-label", T.mapHint);
    function drawMap() {
      const [fw, fh] = p.face, [mw, mh] = p.max;
      const surface = variant().colour || "#333333";
      const ink = lightness(surface) > 0.55 ? "#1b1b1a" : "#ffffff";
      let image = "";
      if (logo) {
        const c = document.createElement("canvas");
        c.width = Math.min(600, logo.mask.width); c.height = Math.max(1, Math.round(c.width / logo.aspect));
        const ctx = c.getContext("2d");
        ctx.drawImage(logo.mask, 0, 0, c.width, c.height);
        ctx.globalCompositeOperation = "source-in";
        ctx.fillStyle = chosen.draw.finish === "deboss" || chosen.draw.finish === "clear" ? ink : chosen.draw.hex || "#c29d2a";
        ctx.fillRect(0, 0, c.width, c.height);
        const w = s.width, hh = s.width / logo.aspect;
        image = `<image href="${c.toDataURL()}" x="${fw / 2 + s.offset[0] - w / 2}" y="${fh / 2 + s.offset[1] - hh / 2}" width="${w}" height="${hh}" preserveAspectRatio="none"/>`;
      }
      map.innerHTML = `<rect width="${fw}" height="${fh}" rx="${Math.min(fw, fh) * 0.04}" fill="${surface}"/><rect x="${(fw - mw) / 2}" y="${(fh - mh) / 2}" width="${mw}" height="${mh}" fill="none" stroke="${ink}" stroke-opacity="0.55" stroke-width="${Math.max(0.4, fw / 180)}" stroke-dasharray="${fw / 60} ${fw / 80}"/>${image}`;
    }
    drawMap();
    if (!m.lock) {
      let drag = null;
      map.addEventListener("pointerdown", (e) => { if (!logo) return; map.setPointerCapture(e.pointerId); const r = map.getBoundingClientRect(); drag = { x: e.clientX, y: e.clientY, k: p.face[0] / r.width, o: s.offset.slice() }; });
      map.addEventListener("pointermove", (e) => { if (!drag) return; s.offset = R.clampOffset([drag.o[0] + (e.clientX - drag.x) * drag.k, drag.o[1] + (e.clientY - drag.y) * drag.k], [s.width, s.width / logo.aspect], p); drawMap(); stage.setPrint(printOnPhoto()); });
      map.addEventListener("pointerup", () => { drag = null; writeHash(s); });
    }
    const notes = el("div", { class: "ls-notes", "aria-live": "polite" });
    function renderNotes() {
      if (!logo) { notes.replaceChildren(); return; }
      const issues = R.preflight(logo.measure, s.width, chosen.draw.finish, { source: logo.source });
      const list = issues.map((i) => el("div", { class: `ls-note${i.level === "warn" ? " is-warn" : ""}` }, [el("span", { html: i.level === "warn" ? ICON.warn : ICON.info }),
        el("span", {}, i.id === "colours" ? T.notes.colours(i.value, chosen.label) : i.id === "gradient" ? T.notes.gradient() : i.id === "line" ? T.notes.line(i.value, i.guide) : T.notes.gap(i.value, i.guide))]));
      list.push(el("div", { class: "ls-note" }, [el("span", { html: ICON.info }), el("span", {}, issues.some((i) => i.id === "line" || i.id === "gap") ? `${T.notes.proof} ${T.notes.guide}` : T.notes.proof)]));
      notes.replaceChildren(...list);
    }
    renderNotes();
    printCard.replaceChildren(
      el("div", { class: "ls-h", role: "heading", "aria-level": "2" }, T.printCard),
      el("div", { class: "ls-label" }, T.placement), placements,
      el("div", { class: "ls-label" }, [T.foil, el("span", {}, `${chosen.label} · ${T.groups[chosen.group] || chosen.group}`)]),
      el("div", { class: "ls-label" }, [T.logoSize, el("span", {}, T.limits(`${p.max[0]} × ${p.max[1]} mm`))]),
      el("div", { class: "ls-size" }, [range, readout]),
      el("div", { class: "ls-map" }, [map, el("div", {}, [el("p", {}, T.mapHint), m.lock ? null : el("button", { class: "ls-link", type: "button", onclick: () => { s.offset = [0, 0]; drawMap(); stage.setPrint(printOnPhoto()); writeHash(s); } }, T.centre)])]),
      notes,
      el("p", { class: "ls-fine" }, T.privateNote),
    );
  }

  // ---- order ----
  function renderOrder() {
    const m = model(), v = variant(), p = print(), f = foilInfo(s.foil);
    const tiers = m.tiers || [];
    const first = tiers[0], last = tiers[tiers.length - 1];
    const rows = [
      [T.product, `${m.family} · ${shortName(m)}`],
      [T.colour, v.desc],
      [T.printed, `${f.label} (${(T.groups[f.group] || f.group).toLowerCase()}), ${p.label.toLowerCase()}`],
      [T.logoSize, s.logo ? `${fmt(s.width, 0)} × ${fmt(s.width / s.logo.aspect, 0)} mm` : "–"],
      [T.logoPrint, (m.freePrints || 0) >= 1 ? T.free : p.price != null ? T.perPiece(p.price) : "–"],
      m.delivery && m.delivery.newLogo ? [T.production, `${m.delivery.newLogo.replace(" - ", "–")} med nyt logo`] : null,
      m.startQty ? [T.minQty, T.withLogo(m.startQty)] : null,
    ].filter(Boolean);
    const price = first ? el("div", { class: "ls-price" }, [el("b", {}, `${fmt(first[1], 2)} kr.`), el("span", {}, T.priceAt(first[0])), last && last !== first ? el("small", {}, T.priceDown(last[1], last[0])) : null]) : null;
    const share = el("button", { type: "button", onclick: async () => { writeHash(s); try { await navigator.clipboard.writeText(location.href); share.textContent = T.copied; setTimeout(() => { share.textContent = T.share; }, 1800); } catch { /* the address bar holds it */ } } }, T.share);
    orderCard.replaceChildren(
      el("div", { class: "ls-h", role: "heading", "aria-level": "2" }, T.orderCard),
      el("dl", { class: "ls-sum" }, rows.flatMap(([k, val]) => [el("dt", {}, k), el("dd", {}, val)])),
      price,
      el("a", { class: "ls-cta", href: v.url, target: location.hostname.endsWith("westpack.com") ? null : "_blank", rel: "noopener" }, T.cta),
      el("p", { class: "ls-fine" }, T.ctaNote),
      el("div", { class: "ls-secondary" }, [el("button", { type: "button", onclick: saveImage }, T.save), share]),
    );
  }

  // ---- the whole collection with the customer's logo ----
  async function openCollection() {
    collection.hidden = false;
    document.documentElement.classList.add("ls-noscroll");
    const grid = el("div", { class: "ls-colgrid" });
    collection.replaceChildren(el("div", { class: "ls-colhead" }, [
      el("div", {}, [el("div", { class: "ls-h", role: "heading", "aria-level": "2" }, T.collectionTitle), el("p", {}, T.collectionSub)]),
      el("button", { class: "ls-pill", type: "button", onclick: closeCollection }, T.close),
    ]), grid);
    const cards = catalogue.families.map((f) => {
      const e = familyPhotos.get(f.name).find((x) => x.placement !== "INSIDE_LID") || familyPhotos.get(f.name)[0];
      const box = el("div", { class: "ls-colstage" });
      const card = el("button", { class: "ls-colcard", type: "button", onclick: () => { closeCollection(); chooseFamily(f.name, { stamp: "quick" }); } }, [box, el("b", {}, f.name)]);
      grid.append(card);
      return { f, e, box };
    });
    // one after another, each pressed as it arrives
    let i = 0;
    for (const c of cards) {
      if (collection.hidden) return;
      const st = createStage(c.box, { base: SITE });
      const m = c.e.model;
      const p = m.prints.find((x) => x.placement === c.e.placement) || m.prints[0];
      const fit = s.logo ? R.fitLogo(s.logo.aspect, p, m.minCliche) : null;
      const w = fit ? Math.min(fit.maxWidth, Math.max(fit.width, fit.maxWidth * 0.75)) : 30;
      const k = c.e.face[0] / p.face[0];
      const code = m.foils.includes(s.foil) ? s.foil : m.foils.find((x) => /^GOLD/.test(x)) || m.foils[0];
      st.setPhoto({ ...c.e, w: 700 }).then((ok) => {
        if (!ok || !s.logo) return;
        st.setPrint({ maskUrl: s.maskUrl, size: [w * k, (w / s.logo.aspect) * k], offset: [0, 0], foil: foilInfo(code) });
        setTimeout(() => st.stamp({ quick: true }), 80 * i++);
      }).catch(() => c.box.classList.add("is-failed"));
    }
  }
  function closeCollection() { collection.hidden = true; document.documentElement.classList.remove("ls-noscroll"); }
  collection.addEventListener("keydown", (e) => { if (e.key === "Escape") closeCollection(); });

  function renderAll() { renderTitle(); renderTools(); renderRail(); renderComposer(); renderFamilies(); renderSize(); renderPrint(); renderOrder(); writeHash(s); }

  // ---- start ----
  await makeLogo();
  renderAll();
  loading.remove();
  await showProduct({ stamp: "full" });
  // for checks: the stage and state, never used by the page itself
  window.__wpls = { stage, state: s, catalogue, photos, models, showProduct, chooseFamily, makeLogo, rerender: renderAll, printOnPhoto };
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", main);
else main();
