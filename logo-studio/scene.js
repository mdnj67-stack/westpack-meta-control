// Logo studio - the 3D scene: every product built from its own measurements (mm), its material read from its own
// description, the print laid on the placement the logo module names, in the foil chosen, and the product set on a
// table. One unit is one millimetre.
//
// The scene renders on demand: only while something moves (the camera settling, the lid opening, the light sweeping
// across the foil). At rest it draws nothing, so a phone does no work while the visitor reads.
import * as THREE from "./vendor/three.module.min.js";
import { OrbitControls } from "./vendor/OrbitControls.js";
import { RoomEnvironment } from "./vendor/RoomEnvironment.js";
import { RoundedBoxGeometry } from "./vendor/RoundedBoxGeometry.js";
import { bumpFor, woodMap, tableMaps } from "./textures.js";

const PI = Math.PI;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function rbox(w, h, d, r, seg = 4) {
  const rr = Math.max(0.02, Math.min(r, w / 2 - 0.05, h / 2 - 0.05, d / 2 - 0.05));
  return new RoundedBoxGeometry(w, h, d, seg, rr);
}
function planShape(w, d, r, chamfer) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -d / 2;
  r = Math.max(0.05, Math.min(r, w / 2 - 0.01, d / 2 - 0.01));
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  if (chamfer) s.lineTo(x + w, y + r); else s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + d - r);
  if (chamfer) s.lineTo(x + w - r, y + d); else s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  s.lineTo(x + r, y + d);
  if (chamfer) s.lineTo(x, y + d - r); else s.quadraticCurveTo(x, y + d, x, y + d - r);
  s.lineTo(x, y + r);
  if (chamfer) s.lineTo(x + r, y); else s.quadraticCurveTo(x, y, x + r, y);
  return s;
}
function slab(w, d, h, r, chamfer) {
  const g = new THREE.ExtrudeGeometry(planShape(w, d, r, chamfer), { depth: h, bevelEnabled: false, curveSegments: 10 });
  g.rotateX(-PI / 2);
  g.translate(0, -h / 2, 0);
  return g;
}
function shade(hex, k) {
  const c = new THREE.Color(hex);
  return c.multiplyScalar(k);
}
const lum = (hex) => { const c = new THREE.Color(hex); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; };

// ---- materials ----
// A surface as rules.surfaceOf reads it: kind (board, leather, velour, wood, plastic, kraft, softtouch), finish,
// texture (linen, structured), pearl, glitter, metal, transparent; the colour is the store's own surface colour.
function surfaceMaterial(s, hex, size) {
  const kind = s.kind || "board";
  const p = { color: new THREE.Color(hex), roughness: 0.82, metalness: 0, envMapIntensity: 0.85 };
  let bump = "paper", bumpScale = 0.25, tile = 18;
  if (kind === "leather") { p.roughness = 0.52; p.clearcoat = 0.25; p.clearcoatRoughness = 0.5; bump = "leather"; bumpScale = 0.9; tile = 30; }
  else if (kind === "velour") { p.roughness = 1; p.sheen = 0.8; p.sheenRoughness = 0.5; p.sheenColor = new THREE.Color(hex).lerp(new THREE.Color("#ffffff"), 0.18); bump = "velour"; bumpScale = 0.5; tile = 12; p.envMapIntensity = 0.5; }
  else if (kind === "wood") { p.map = woodMap(hex); p.color = new THREE.Color("#ffffff"); p.roughness = s.finish === "gloss" ? 0.18 : 0.55; p.clearcoat = s.finish === "gloss" ? 1 : 0.3; p.clearcoatRoughness = s.finish === "gloss" ? 0.06 : 0.4; bump = "structured"; bumpScale = 0.1; tile = 90; }
  else if (kind === "plastic") { p.roughness = s.finish === "gloss" ? 0.12 : 0.55; p.clearcoat = s.finish === "gloss" ? 1 : 0; p.clearcoatRoughness = 0.05; bump = s.glitter ? "glitter" : "paper"; bumpScale = s.glitter ? 0.6 : 0.03; tile = s.glitter ? 14 : 30; }
  else if (kind === "kraft") { p.roughness = 0.9; bump = "kraft"; bumpScale = 0.6; tile = 60; }
  else if (kind === "softtouch") { p.roughness = 0.72; p.sheen = 0.25; p.sheenRoughness = 0.7; p.sheenColor = new THREE.Color(hex).lerp(new THREE.Color("#ffffff"), 0.08); bumpScale = 0.12; }
  if (s.texture === "linen") { bump = "linen"; bumpScale = 0.7; tile = 22; }
  else if (s.texture === "structured") { bump = "structured"; bumpScale = 0.55; tile = 26; }
  if (s.pearl) { p.iridescence = 0.55; p.iridescenceIOR = 1.35; p.roughness = 0.45; p.sheen = 0.5; p.sheenColor = new THREE.Color("#fff6ea"); }
  if (s.metal) { p.metalness = 0.65; p.roughness = 0.38; p.color = new THREE.Color(s.metal === "gold" ? "#d4b26a" : "#c9cacc"); }
  if (s.glitter) { p.metalness = 0.25; }
  if (p.clearcoat >= 0.9) p.envMapIntensity = 2.4;
  if (kind === "leather") p.envMapIntensity = 1.3;
  if (s.transparent) { p.transmission = 1; p.thickness = 0.8; p.ior = 1.5; p.roughness = 0.04; p.color = new THREE.Color("#ffffff"); p.clearcoat = 1; p.envMapIntensity = 2.6; }
  const b = bumpFor(bump).clone();
  b.needsUpdate = true;
  b.repeat.set(Math.max(1, size / tile), Math.max(1, size / tile));
  p.bumpMap = b;
  p.bumpScale = bumpScale;
  if (p.map) { p.map = p.map.clone(); p.map.needsUpdate = true; p.map.repeat.set(Math.max(1, size / 90), Math.max(1, size / 90)); }
  const m = new THREE.MeshPhysicalMaterial(p);
  m.userData.kind = kind;
  return m;
}
const rimMaterial = (rim) => new THREE.MeshPhysicalMaterial({ color: rim === "silver" ? "#d8d9dc" : "#d9b45a", metalness: 1, roughness: 0.22, envMapIntensity: 3.6 });

// ---- the products ----
// Each builder returns { root, anchors: { lidTop, lidInside, front, back }, setOpen(t), openable, size }.
// An anchor is an Object3D at the centre of the face, local +Z out of the face, local +Y the face's "up" as a
// person reads a print on it. The print is a plane in that frame.
function anchorAt(parent, pos, rotate) {
  const a = new THREE.Object3D();
  a.position.copy(pos);
  rotate(a);
  parent.add(a);
  return a;
}
const TOP = (a) => { a.rotation.set(-PI / 2, 0, 0); };
const UNDER = (a) => { a.rotation.set(PI / 2, 0, 0); };
const FRONT = () => {};
const BACK = (a) => { a.rotation.set(0, PI, 0); };

function insertMesh(w, d, insertHex, insertSurface, kind, name) {
  const g = new THREE.Group();
  const mat = surfaceMaterial(insertSurface || { kind: kind || "board" }, insertHex, Math.max(w, d));
  const pad = new THREE.Mesh(rbox(w, 2.4, d, 1, 3), mat);
  pad.position.y = 1.2;
  pad.receiveShadow = true;
  g.add(pad);
  // a ring box has slits in its insert; wedding-ring boxes two
  const rings = /vielsesring/i.test(name) ? 2 : /\bring\b|til ring/i.test(name) ? 1 : 0;
  for (let i = 0; i < rings; i++) {
    const slit = new THREE.Mesh(new THREE.BoxGeometry(w * 0.62, 0.6, 1.1), new THREE.MeshStandardMaterial({ color: shade(insertHex, 0.25), roughness: 1 }));
    slit.position.set(0, 2.2, rings === 2 ? (i - 0.5) * d * 0.32 : 0);
    g.add(slit);
  }
  return g;
}

// a hollow lid or tray of thin plates: top (or bottom) and four walls, so its inside is a real surface
function shell(w, h, d, t, r, mat, { open = "bottom" } = {}) {
  const g = new THREE.Group();
  const add = (pw, ph, pd, x, y, z) => { const p = new THREE.Mesh(rbox(pw, ph, pd, Math.min(r, t / 2)), mat); p.position.set(x, y, z); p.castShadow = p.receiveShadow = true; g.add(p); return p; };
  const capY = open === "bottom" ? h / 2 - t / 2 : -h / 2 + t / 2;
  const cap = add(w, t, d, 0, capY, 0);
  add(w, h, t, 0, 0, d / 2 - t / 2);
  add(w, h, t, 0, 0, -d / 2 + t / 2);
  add(t, h, d - 2 * t, -w / 2 + t / 2, 0, 0);
  add(t, h, d - 2 * t, w / 2 - t / 2, 0, 0);
  g.userData.cap = cap;
  return g;
}

function buildLidBase(m, v, mat) {
  const [w, d, h] = [m.dims[0], m.dims[1], m.dims[2]];
  const st = m.style || {};
  const lidH = Math.max(4, h * (st.lidShare || 0.42));
  const r = st.radius ?? 0.8;
  const t = 1.2;
  const root = new THREE.Group();
  const outerHex = v.outside || mat.outer.colour || "#888888";
  const lidMat = surfaceMaterial(mat.outer, mat.outer.transparent ? "#ffffff" : outerHex, Math.max(w, d));
  const baseSurface = mat.base || (mat.outer.transparent ? { kind: "plastic", finish: "matt" } : mat.outer);
  const baseHex = mat.base ? (mat.base.colour || "#f3f3f1") : mat.outer.transparent ? "#f3f3f1" : outerHex;
  const baseMat = surfaceMaterial(baseSurface, baseHex, Math.max(w, d));
  const inset = 1.6;
  const base = shell(w - inset, h - 1, d - inset, t, r, baseMat, { open: "top" });
  base.position.y = (h - 1) / 2;
  root.add(base);
  const ins = insertMesh(w - inset - 2 * t - 0.4, d - inset - 2 * t - 0.4, v.inside || (mat.insert && mat.insert.colour) || "#1c1c1d", mat.insert, null, m.name);
  ins.position.y = h - 1 - 2.4 - 2.2;
  root.add(ins);
  // the insert rests on a block that fills the tray below it
  const fillBlock = new THREE.Mesh(new THREE.BoxGeometry(w - inset - 2 * t - 0.2, Math.max(1, h - 1 - 2.4 - 2.2 - t), d - inset - 2 * t - 0.2), new THREE.MeshStandardMaterial({ color: "#111111", roughness: 1 }));
  fillBlock.position.y = t + Math.max(1, h - 1 - 2.4 - 2.2 - t) / 2;
  root.add(fillBlock);
  // the lid hangs from a pivot at the back edge, so opening leans it back against the box as the product photos show
  const pivot = new THREE.Group();
  pivot.position.set(0, h, -d / 2);
  root.add(pivot);
  const lid = shell(w, lidH, d, t, r, lidMat, { open: "bottom" });
  lid.position.set(0, -lidH / 2, d / 2);
  pivot.add(lid);
  const anchors = {
    lidTop: anchorAt(lid, new THREE.Vector3(0, lidH / 2 + 0.04, 0), TOP),
    lidInside: anchorAt(lid, new THREE.Vector3(0, lidH / 2 - t - 0.04, 0), UNDER),
  };
  return {
    root, anchors, openable: true, size: [w, h, d],
    setOpen(tt) {
      const e = ease(tt);
      pivot.position.y = h + e * 2;
      pivot.position.z = -d / 2 - e * 3;
      pivot.rotation.x = -e * 1.9;
    },
  };
}

function buildRound(m, v, mat) {
  const [w, d, h] = [m.dims[0], m.dims[1], m.dims[2]];
  const R = Math.min(w, d) / 2;
  const st = m.style || {};
  const lidH = Math.max(4, h * (st.lidShare || 0.45));
  const root = new THREE.Group();
  const outer = surfaceMaterial(mat.outer, v.outside || "#888888", 2 * R);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(R - 0.8, R - 0.8, h - 1, 96), outer);
  base.position.y = (h - 1) / 2;
  base.castShadow = base.receiveShadow = true;
  root.add(base);
  const insMat = surfaceMaterial(mat.insert || { kind: "board" }, v.inside || "#1c1c1d", 2 * R);
  const ins = new THREE.Mesh(new THREE.CylinderGeometry(R - 3, R - 3, 2.4, 96), insMat);
  ins.position.y = h - 2.6;
  root.add(ins);
  const pivot = new THREE.Group();
  pivot.position.set(0, h, -R);
  root.add(pivot);
  const lid = new THREE.Group();
  lid.position.set(0, -lidH / 2, R);
  pivot.add(lid);
  // a lid with a softly rounded top edge: a lathe of its profile
  const rr = Math.min(st.radius ?? 1, lidH / 3);
  const prof = [new THREE.Vector2(0, lidH / 2), new THREE.Vector2(R - rr, lidH / 2)];
  for (let i = 1; i <= 6; i++) { const a = (i / 6) * (PI / 2); prof.push(new THREE.Vector2(R - rr + Math.sin(a) * rr, lidH / 2 - rr + Math.cos(a) * rr)); }
  prof.push(new THREE.Vector2(R, -lidH / 2), new THREE.Vector2(R - 1, -lidH / 2), new THREE.Vector2(0, -lidH / 2));
  const lidMesh = new THREE.Mesh(new THREE.LatheGeometry(prof, 96), outer);
  lidMesh.castShadow = lidMesh.receiveShadow = true;
  lid.add(lidMesh);
  const anchors = {
    lidTop: anchorAt(lid, new THREE.Vector3(0, lidH / 2 + 0.04, 0), TOP),
    lidInside: anchorAt(lid, new THREE.Vector3(0, -lidH / 2 - 0.04, 0), UNDER),
  };
  return {
    root, anchors, openable: true, size: [2 * R, h, 2 * R],
    setOpen(t) { const e = ease(t); pivot.position.y = h + e * 2; pivot.position.z = -R - e * 3; pivot.rotation.x = -e * 1.9; },
  };
}

// One piece with the lid on a hinge at the back. Its rounded or bevelled profile comes from one rounded block per
// half, each twice its height and cut at the seam by a clipping plane: the base keeps its lower half, the lid its
// upper half, and the cut faces show the wall from the inside (double-sided), as a real box's walls do.
function buildHinged(m, v, mat) {
  const [w, d, h] = [m.dims[0], m.dims[1], m.dims[2]];
  const st = m.style || {};
  const seg = st.bevel ? 1 : 5;
  const rad = st.bevel || st.radius || 1.2;
  const lidH = h * (st.lidShare || 0.45);
  const baseH = h - lidH;
  const wall = Math.max(2.2, Math.min(5, rad * 0.6 + 1.6));
  const root = new THREE.Group();
  const outerHex = v.outside || mat.outer.colour || "#1c1c1d";
  const lidMat = surfaceMaterial(mat.outer, outerHex, Math.max(w, d));
  const baseMat = mat.base ? surfaceMaterial(mat.base, mat.base.colour || "#1c1c1d", Math.max(w, d)) : surfaceMaterial(mat.outer, outerHex, Math.max(w, d));
  lidMat.side = baseMat.side = THREE.DoubleSide;
  const SEAM = 0.35;
  const baseClip = new THREE.Plane(new THREE.Vector3(0, -1, 0), baseH - SEAM);
  const lidClip = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  baseMat.clippingPlanes = [baseClip];
  lidMat.clippingPlanes = [lidClip];
  baseMat.clipShadows = lidMat.clipShadows = true;
  const base = new THREE.Mesh(rbox(w, baseH * 2, d, rad, seg), baseMat);
  base.position.y = baseH;
  base.castShadow = base.receiveShadow = true;
  root.add(base);
  const gasket = new THREE.Mesh(slab(w - 0.8, d - 0.8, SEAM * 2, Math.max(0.2, rad - 0.4), !!st.bevel), new THREE.MeshStandardMaterial({ color: "#0c0c0c", roughness: 1 }));
  gasket.position.y = baseH;
  root.add(gasket);
  const insertHex = (mat.insert && mat.insert.colour) || v.inside || "#1c1c1d";
  const insertSurface = mat.insert && mat.insert.kind !== "foam" ? mat.insert : mat.insert || { kind: "velour" };
  const ins = insertMesh(w - 2 * wall, d - 2 * wall, insertHex, insertSurface, "velour", m.name);
  ins.position.y = baseH - 2.6;
  root.add(ins);
  const pivot = new THREE.Group();
  pivot.position.set(0, baseH, -d / 2 + wall / 2);
  root.add(pivot);
  const lid = new THREE.Group();
  lid.position.set(0, 0, d / 2 - wall / 2);
  pivot.add(lid);
  const lidBlock = new THREE.Mesh(rbox(w, lidH * 2, d, rad, seg), lidMat);
  lidBlock.castShadow = lidBlock.receiveShadow = true;
  lid.add(lidBlock);
  // the lid's inside: a lining of the insert's material, just above the seam
  const liningSurface = insertSurface.kind === "foam" ? { kind: "velour" } : insertSurface;
  const lining = new THREE.Mesh(new THREE.PlaneGeometry(w - 2 * wall, d - 2 * wall), surfaceMaterial(liningSurface, insertHex, Math.max(w, d)));
  lining.rotation.x = PI / 2;
  lining.position.y = 0.5;
  lid.add(lining);
  // a metal rim round the seam (Torino's gold edge, Bombay's, Verona's)
  if (mat.rim) {
    const rm = rimMaterial(mat.rim);
    const bh = Math.max(0.9, Math.min(1.6, h * 0.05));
    const bar = (bw, bd, x, z) => { const b = new THREE.Mesh(rbox(bw, bh, bd, 0.2, 2), rm); b.position.set(x, SEAM + bh / 2 + 0.2, z); lid.add(b); };
    const run = Math.max(2, rad * (st.bevel ? 1.2 : 1));
    bar(w - 2 * run, 0.5, 0, d / 2 + 0.12);
    bar(w - 2 * run, 0.5, 0, -d / 2 - 0.12);
    bar(0.5, d - 2 * run, w / 2 + 0.12, 0);
    bar(0.5, d - 2 * run, -w / 2 - 0.12, 0);
  }
  const anchors = {
    lidTop: anchorAt(lid, new THREE.Vector3(0, lidH + 0.04, 0), TOP),
    lidInside: anchorAt(lid, new THREE.Vector3(0, 0.56, 0), UNDER),
  };
  const n = new THREE.Vector3(), p = new THREE.Vector3();
  return {
    root, anchors, openable: true, size: [w, h, d],
    setOpen(tt) { pivot.rotation.x = -ease(tt) * 1.83; },
    // the lid's cut follows the lid as it opens
    update() {
      lid.updateWorldMatrix(true, false);
      n.set(0, 1, 0).transformDirection(lid.matrixWorld);
      p.set(0, SEAM, 0).applyMatrix4(lid.matrixWorld);
      lidClip.setFromNormalAndCoplanarPoint(n, p);
      root.updateWorldMatrix(true, false);
      n.set(0, -1, 0).transformDirection(root.matrixWorld);
      p.set(0, baseH - SEAM, 0).applyMatrix4(root.matrixWorld);
      baseClip.setFromNormalAndCoplanarPoint(n, p);
    },
  };
}

function buildBook(m, v, mat) {
  const [w, d, h] = [m.dims[0], m.dims[1], m.dims[2]];
  const r = (m.style && m.style.radius) ?? 0.8;
  const t = Math.max(1.6, Math.min(2.4, h * 0.06));
  const root = new THREE.Group();
  const outer = surfaceMaterial(mat.outer, v.outside || "#1c1c1d", Math.max(w, d));
  const base = new THREE.Mesh(rbox(w - 1.2, h - t, d - t - 0.6, r), outer);
  base.position.set(0, (h - t) / 2, -(t + 0.6) / 2);
  base.castShadow = base.receiveShadow = true;
  root.add(base);
  const insertHex = v.inside || (mat.insert && mat.insert.colour) || shade(v.outside || "#555", 0.9).getStyle();
  const ins = insertMesh(w - 6, d - t - 6, insertHex, mat.insert, "board", m.name);
  ins.position.set(0, h - t - 2.4, -(t + 0.6) / 2);
  root.add(ins);
  // the flap: the top and the front in one piece, hinged at the back top edge, and the back panel it hangs from
  const back = new THREE.Mesh(rbox(w, h, t, r), outer);
  back.position.set(0, h / 2, -d / 2 + t / 2);
  back.castShadow = true;
  root.add(back);
  const pivot = new THREE.Group();
  pivot.position.set(0, h, -d / 2);
  root.add(pivot);
  const top = new THREE.Mesh(rbox(w, t, d, r), outer);
  top.position.set(0, -t / 2, d / 2);
  top.castShadow = top.receiveShadow = true;
  pivot.add(top);
  const front = new THREE.Mesh(rbox(w, h - t, t, r), outer);
  front.position.set(0, -t - (h - t) / 2, d - t / 2);
  front.castShadow = true;
  pivot.add(front);
  const lining = new THREE.Mesh(new THREE.PlaneGeometry(w - 4, d - 4), surfaceMaterial(mat.outer, "#" + shade(v.outside || "#555555", 0.9).getHexString(), Math.max(w, d)));
  lining.rotation.x = PI / 2;
  lining.position.set(0, -t - 0.04, d / 2);
  pivot.add(lining);
  const anchors = {
    lidTop: anchorAt(pivot, new THREE.Vector3(0, 0.04, d / 2), TOP),
    lidInside: anchorAt(pivot, new THREE.Vector3(0, -t - 0.1, d / 2), UNDER),
    front: anchorAt(pivot, new THREE.Vector3(0, -t - (h - t) / 2, d + 0.04), FRONT),
  };
  return { root, anchors, openable: true, size: [w, h, d], setOpen(tt) { pivot.rotation.x = -ease(tt) * 1.95; } };
}

function buildDrawer(m, v, mat) {
  const [w, d, h] = [m.dims[0], m.dims[1], m.dims[2]];
  const r = (m.style && m.style.radius) ?? 0.8;
  const t = 1.4;
  const root = new THREE.Group();
  const outer = surfaceMaterial(mat.outer, v.outside || "#888888", Math.max(w, d));
  const plate = (pw, ph, pd, x, y, z) => { const p = new THREE.Mesh(rbox(pw, ph, pd, r), outer); p.position.set(x, y, z); p.castShadow = p.receiveShadow = true; root.add(p); return p; };
  const topPlate = plate(w, t, d, 0, h - t / 2, 0);
  plate(w, t, d, 0, t / 2, 0);
  plate(t, h - 2 * t, d, -w / 2 + t / 2, h / 2, 0);
  plate(t, h - 2 * t, d, w / 2 - t / 2, h / 2, 0);
  // the tray
  const tray = new THREE.Group();
  root.add(tray);
  const trayW = w - 2 * t - 0.6, trayH = h - 2 * t - 0.6, trayD = d - 1;
  const trayMat = surfaceMaterial(mat.outer, "#" + shade(v.outside || "#888888", 0.94).getHexString(), Math.max(w, d));
  const trayBlock = new THREE.Mesh(rbox(trayW, trayH, trayD, r), trayMat);
  trayBlock.position.set(0, t + 0.3 + trayH / 2, 0);
  trayBlock.castShadow = trayBlock.receiveShadow = true;
  tray.add(trayBlock);
  const ins = insertMesh(trayW - 4, trayD - 4, v.inside || (mat.insert && mat.insert.colour) || "#1c1c1d", mat.insert, null, m.name);
  ins.position.y = t + 0.3 + trayH - 2.2;
  tray.add(ins);
  if (m.style && m.style.tab) {
    const tab = new THREE.Mesh(new THREE.BoxGeometry(Math.min(14, w * 0.18), 0.5, 7), new THREE.MeshPhysicalMaterial({ color: shade(v.outside || "#888888", 0.8), roughness: 0.6, sheen: 0.6 }));
    tab.position.set(0, t + 0.3 + trayH * 0.45, trayD / 2 + 3.2);
    tab.rotation.x = -0.25;
    tray.add(tab);
  }
  const anchors = { lidTop: anchorAt(topPlate, new THREE.Vector3(0, t / 2 + 0.04, 0), TOP) };
  return { root, anchors, openable: true, size: [w, h, d], setOpen(tt) { tray.position.z = ease(tt) * d * 0.62; } };
}

function buildBag(m, v, mat) {
  // a carrier bag's measures: width, height, gusset (the store gives 200 x 150 x 70 for the small one)
  const [w, H, g] = [m.dims[0], m.dims[1], m.dims[2]];
  const root = new THREE.Group();
  const paper = surfaceMaterial(mat.outer, v.outside || mat.outer.colour || "#1c1c1d", Math.max(w, H));
  const inside = new THREE.MeshPhysicalMaterial({ color: shade(v.outside || "#1c1c1d", 0.55), roughness: 0.95, side: THREE.DoubleSide });
  const t = 0.5;
  const panel = (pw, ph, x, y, z, ry) => {
    const p = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, t), paper);
    p.position.set(x, y, z);
    p.rotation.y = ry || 0;
    p.castShadow = p.receiveShadow = true;
    root.add(p);
    return p;
  };
  panel(w, H, 0, H / 2, g / 2);
  panel(w, H, 0, H / 2, -g / 2);
  // the gussets fold in a little at the middle, as a standing bag's sides do: each half runs from the front or back
  // edge to a crease set in from the side
  const f = g * 0.12;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const ax = sx * w / 2, az = sz * g / 2, bx = sx * (w / 2 - f), bz = 0;
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
    panel(len, H, (ax + bx) / 2, H / 2, (az + bz) / 2, Math.atan2(-dz, dx));
  }
  const bottom = new THREE.Mesh(new THREE.BoxGeometry(w, t, g), paper);
  bottom.position.y = t / 2;
  root.add(bottom);
  // the inside, darker, seen from above
  const lining = new THREE.Mesh(new THREE.BoxGeometry(w - 1.2, 0.2, g - 1.2), inside);
  lining.position.y = H - 30;
  root.add(lining);
  const rimBand = new THREE.Mesh(new THREE.BoxGeometry(w - 1.2, 30, g - 1.2), inside);
  rimBand.position.y = H - 15;
  rimBand.material = new THREE.MeshPhysicalMaterial({ color: shade(v.outside || "#1c1c1d", 0.5), roughness: 0.95, side: THREE.BackSide });
  root.add(rimBand);
  // woven handles, one on each side
  const handleHex = (mat.handle && mat.handle.colour) || v.outside || "#1c1c1d";
  const handleMat = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(handleHex), roughness: 0.85, bumpMap: bumpFor("woven"), bumpScale: 0.6 });
  const span = Math.min(w * 0.42, 110) / 2, rise = Math.min(H * 0.55, 150);
  for (const sz of [-1, 1]) {
    const z = sz * (g / 2 + 0.6);
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-span, H - 22, z), new THREE.Vector3(-span * 1.05, H + rise * 0.55, z + sz * 2),
      new THREE.Vector3(0, H + rise, z + sz * 3), new THREE.Vector3(span * 1.05, H + rise * 0.55, z + sz * 2), new THREE.Vector3(span, H - 22, z),
    ]);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 80, Math.max(2.2, Math.min(4, w / 60)), 12, false), handleMat);
    tube.castShadow = true;
    root.add(tube);
    for (const sx of [-1, 1]) {
      const hole = new THREE.Mesh(new THREE.CircleGeometry(3.6, 24), new THREE.MeshBasicMaterial({ color: "#0d0d0d" }));
      hole.position.set(sx * span, H - 22, sz * (g / 2 + 0.3));
      if (sz < 0) hole.rotation.y = PI;
      root.add(hole);
    }
  }
  const anchors = {
    front: anchorAt(root, new THREE.Vector3(0, H / 2, g / 2 + t / 2 + 0.04), FRONT),
    back: anchorAt(root, new THREE.Vector3(0, H / 2, -g / 2 - t / 2 - 0.04), BACK),
  };
  return { root, anchors, openable: false, size: [w, H + rise, g] };
}

// a flat ribbon along a curve, its width along a given axis
function ribbonGeometry(curve, width, axis, segs = 64) {
  const pos = [], idx = [], uv = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = curve.getPoint(t), tan = curve.getTangent(t);
    const side = axis.clone().sub(tan.clone().multiplyScalar(axis.dot(tan))).normalize().multiplyScalar(width / 2);
    pos.push(p.x - side.x, p.y - side.y, p.z - side.z, p.x + side.x, p.y + side.y, p.z + side.z);
    uv.push(t, 0, t, 1);
    if (i < segs) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function buildTent(m, v, mat) {
  // Monaco: a flat-bottomed tent. dims = width, face height, depth at the base (160 x 110 x 90 for the small one):
  // the front and back faces are face-height long and meet in a ridge, where the ribbon is tied.
  const [w, faceH, dep] = [m.dims[0], m.dims[1], m.dims[2]];
  const half = dep / 2;
  const ridge = Math.sqrt(Math.max(1, faceH * faceH - half * half));
  const tilt = Math.atan2(half, ridge);
  const root = new THREE.Group();
  const board = surfaceMaterial(mat.outer, v.outside || "#e8dcc6", Math.max(w, faceH));
  const t = 0.8;
  const faces = [];
  for (const sz of [1, -1]) {
    const f = new THREE.Mesh(rbox(w, faceH, t, 0.4, 2), board);
    f.position.set(0, ridge / 2, sz * half / 2);
    f.rotation.x = -sz * tilt;
    f.castShadow = f.receiveShadow = true;
    root.add(f);
    faces.push(f);
  }
  const tri = new THREE.Shape([new THREE.Vector2(-half, 0), new THREE.Vector2(half, 0), new THREE.Vector2(0, ridge)]);
  for (const sx of [-1, 1]) {
    const s = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: t, bevelEnabled: false }), board);
    s.rotation.y = PI / 2;
    s.position.x = sx > 0 ? w / 2 - t : -w / 2;
    s.castShadow = s.receiveShadow = true;
    root.add(s);
  }
  // the ribbon: through the ridge, a bow on top and two tails down the faces
  const ribbonHex = (mat.ribbon && mat.ribbon.colour) || "#1c1c1d";
  const satin = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(ribbonHex), roughness: 0.5, sheen: 0.3, sheenRoughness: 0.45, sheenColor: new THREE.Color(ribbonHex).lerp(new THREE.Color("#ffffff"), 0.2), side: THREE.DoubleSide, clearcoat: 0.2, envMapIntensity: 0.7 });
  const rw = Math.max(7, Math.min(14, w / 14));
  const top = ridge + 1;
  const L = w * 0.17, depth = Math.max(4, rw * 0.6);
  const loop = (sx) => new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, top, depth * 0.3), new THREE.Vector3(sx * L * 0.45, top + L * 0.32, depth), new THREE.Vector3(sx * L, top + L * 0.18, 0),
    new THREE.Vector3(sx * L * 0.45, top + L * 0.3, -depth), new THREE.Vector3(0, top, -depth * 0.3),
  ], true);
  for (const sx of [-1, 1]) {
    const geo = ribbonGeometry(loop(sx), rw, new THREE.Vector3(0, 1, 0.25), 90);
    const l = new THREE.Mesh(geo, satin);
    l.castShadow = true;
    root.add(l);
  }
  // the tails run down the slope of the face, just proud of it: point = ridge + slope * t
  const onFace = (sx, sz, t, out) => new THREE.Vector3(sx, top - 1 - t * ridge, sz * (t * half + out));
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const tail = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, top, 0), onFace(sx * w * 0.07, sz, 0.08, 1.6), onFace(sx * w * 0.2, sz, 0.24, 1.6), onFace(sx * w * 0.3, sz, 0.36, 1.4),
    ]);
    const geo = ribbonGeometry(tail, rw, new THREE.Vector3(1, 0, 0), 60);
    const tm = new THREE.Mesh(geo, satin);
    tm.castShadow = true;
    root.add(tm);
  }
  const knot = new THREE.Mesh(new THREE.SphereGeometry(rw * 0.55, 20, 14), satin);
  knot.scale.set(1, 0.7, 0.8);
  knot.position.y = top;
  root.add(knot);
  const anchors = {
    front: anchorAt(faces[0], new THREE.Vector3(0, 0, t / 2 + 0.04), FRONT),
    back: anchorAt(faces[1], new THREE.Vector3(0, 0, -t / 2 - 0.04), BACK),
  };
  return { root, anchors, openable: false, size: [w * 1.05, ridge + w * 0.12, dep] };
}

const BUILDERS = { lidbase: buildLidBase, round: buildRound, hinged: buildHinged, book: buildBook, drawer: buildDrawer, bag: buildBag, tent: buildTent };
const SURFACE_OF = { OUTSIDE_LID: "lidTop", INSIDE_LID: "lidInside", FRONTSIDE: "front", BACKSIDE: "back" };

// ---- the print ----
// mask: a canvas, white where the cliché prints, transparent elsewhere; normal: the same mask turned into a normal
// map of the print pressed into the surface (hot foil is stamped with heat and pressure, so its edges sink in).
function foilMaterial(foil, surfaceHex, mask, normal, surfaceBump) {
  const alphaMap = new THREE.CanvasTexture(mask);
  alphaMap.anisotropy = 8;
  const normalMap = normal ? new THREE.CanvasTexture(normal) : null;
  const base = { alphaMap, transparent: true, alphaTest: 0.35, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 };
  if (normalMap) { base.normalMap = normalMap; base.normalScale = new THREE.Vector2(0.9, 0.9); }
  const d = foil.draw || {};
  let m;
  if (d.finish === "metallic") {
    // metal's colour is its reflection: the body tone pulled towards the light tone the swatch photos show
    const c = new THREE.Color(d.tones[1]).lerp(new THREE.Color(d.tones[2]), 0.45);
    m = new THREE.MeshPhysicalMaterial({ ...base, color: c, metalness: 1, roughness: 0.22, envMapIntensity: 4.2 });
  } else if (d.finish === "gloss") {
    m = new THREE.MeshPhysicalMaterial({ ...base, color: new THREE.Color(d.hex || "#161616"), metalness: 0, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 3 });
  } else if (d.finish === "clear") {
    m = new THREE.MeshPhysicalMaterial({ ...base, color: shade(surfaceHex, 0.9), roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 3.5 });
  } else if (d.finish === "deboss") {
    m = new THREE.MeshPhysicalMaterial({ ...base, color: shade(surfaceHex, 0.72), roughness: 0.9, envMapIntensity: 0.85 });
    if (base.normalMap) m.normalScale = new THREE.Vector2(1.6, 1.6);
  } else {
    m = new THREE.MeshPhysicalMaterial({ ...base, color: new THREE.Color(d.hex || "#141414"), roughness: 0.78, envMapIntensity: 1.1 });
  }
  // the board's own texture shows through the foil where it is pressed in
  if (surfaceBump && !m.normalMap) { m.bumpMap = surfaceBump; m.bumpScale = 0.2; }
  return m;
}

// ---- the sets ----
const SETS = {
  // calibrated 2026-12-11 so a lid top renders at the colour read off its packshot (within ~2 %)
  studio: { label: "Studie", table: null, background: "#ecebe8", exposure: 1.0, key: [0.55, 2.2, 0.75], keyIntensity: 0.85, env: 0.27 },
  marble: { label: "Marmor", table: "marble", exposure: 1.0, key: [-0.7, 2.0, 0.6], keyIntensity: 0.95, env: 0.27 },
  linen: { label: "Hør", table: "linen", exposure: 1.0, key: [0.9, 1.8, 0.5], keyIntensity: 0.9, env: 0.25 },
  oak: { label: "Egetræ", table: "oak", exposure: 1.0, key: [-0.8, 1.9, 0.8], keyIntensity: 0.9, env: 0.26 },
  slate: { label: "Skifer", table: "slate", exposure: 1.0, key: [1.0, 1.1, -0.6], keyIntensity: 1.3, env: 0.2 },
};

// a radial fade, so a table ends softly in the background instead of at an edge
let fade = null;
function fadeMap() {
  if (fade) return fade;
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(128, 128, 30, 128, 128, 128);
  g.addColorStop(0, "#fff"); g.addColorStop(0.55, "#fff"); g.addColorStop(1, "#000");
  ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
  fade = new THREE.CanvasTexture(c);
  return fade;
}

export function createScene(canvas, { onFrame } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, alpha: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;
  renderer.localClippingEnabled = true;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const softbox = (w, h, x, y, z, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m); };
  softbox(18, 7, 0, 10, -9, 12);
  softbox(10, 5, -9, 9, -3, 6);
  softbox(12, 5, 0, 9, 9, 5);
  softbox(6, 10, 11, 6, 2, 4);
  const envTex = pmrem.fromScene(room, 0.035).texture;
  scene.environment = envTex;
  scene.background = new THREE.Color("#ecebe8");

  const camera = new THREE.PerspectiveCamera(28, 1, 1, 20000);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.maxPolarAngle = PI * 0.48;
  controls.minPolarAngle = 0.05;
  controls.rotateSpeed = 0.7;

  const key = new THREE.DirectionalLight("#ffffff", 2);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.radius = 14;
  key.shadow.blurSamples = 20;
  key.shadow.bias = -0.0006;
  scene.add(key, key.target);
  const fill = new THREE.HemisphereLight("#ffffff", "#d9d4cc", 0.12);
  scene.add(fill);
  // the light that sweeps across the print and follows the pointer: what makes foil look like foil
  const glint = new THREE.PointLight("#ffffff", 0, 0, 1.6);
  scene.add(glint);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.22 }));
  ground.rotation.x = -PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  const table = new THREE.Mesh(new THREE.CircleGeometry(1, 96), new THREE.MeshPhysicalMaterial({ color: "#ffffff" }));
  table.rotation.x = -PI / 2;
  table.receiveShadow = true;
  table.visible = false;
  scene.add(table);

  const state = { view: "angle", product: null, built: null, model: null, variant: null, print: null, printMesh: null, open: 0, openTarget: 0, set: "studio", glintT: -1, pointer: null, radius: 100 };
  let raf = 0, last = 0, settle = 0;

  const box3 = new THREE.Box3(), sphere = new THREE.Sphere();
  function frameCamera(view) {
    const b = state.built;
    if (!b) return;
    if (view) state.view = view;
    view = state.view;
    // measure the product as it will stand: opened if it is opening
    const was = state.open;
    if (b.setOpen) b.setOpen(state.openTarget);
    b.root.updateMatrixWorld(true);
    box3.setFromObject(b.root);
    if (b.setOpen) b.setOpen(was);
    box3.getBoundingSphere(sphere);
    const r = Math.max(30, sphere.radius);
    state.radius = r;
    const h = box3.max.y;
    const target = sphere.center.clone();
    target.y = Math.max(h * 0.3, target.y * 0.92);
    const fit = camera.aspect < 1 ? 1 / camera.aspect : 1;
    // a narrow stage (a phone) keeps a margin round the product for the tool buttons
    const narrow = (canvas.clientWidth || 800) < 560 ? 1.3 : 1;
    const dist = (r / Math.tan((camera.fov * PI) / 360)) * 1.12 * Math.min(1.7, fit) * narrow;
    const dir = view === "front" ? new THREE.Vector3(0, 0.28, 1) : view === "top" ? new THREE.Vector3(0, 1, 0.12) : view === "back" ? new THREE.Vector3(0.15, 0.3, -1) : view === "open" ? new THREE.Vector3(0.45, 0.75, 1) : new THREE.Vector3(0.62, 0.62, 1);
    dir.normalize();
    controls.target.copy(target);
    camera.position.copy(target).add(dir.multiplyScalar(dist));
    camera.near = dist / 50;
    camera.far = dist * 40;
    camera.updateProjectionMatrix();
    controls.minDistance = dist * 0.45;
    controls.maxDistance = dist * 2.4;
    controls.update();
    // lights and ground scale with the product
    const s = SETS[state.set];
    key.position.set(s.key[0] * dist, s.key[1] * dist, s.key[2] * dist);
    key.target.position.copy(target);
    const sh = key.shadow.camera;
    sh.left = -r * 2; sh.right = r * 2; sh.top = r * 2; sh.bottom = -r * 2; sh.near = dist * 0.1; sh.far = dist * 4;
    sh.updateProjectionMatrix();
    ground.scale.set(r * 12, r * 12, 1);
    table.scale.set(r * 9, r * 9, 1);
    if (scene.fog) { scene.fog.near = dist * 1.4; scene.fog.far = dist * 4.5; }
    glint.distance = 0;
    wake(1200);
  }

  function setSet(name) {
    const s = SETS[name] || SETS.studio;
    state.set = SETS[name] ? name : "studio";
    renderer.toneMappingExposure = s.exposure;
    key.intensity = s.keyIntensity;
    scene.environmentIntensity = s.env;
    if (s.table) {
      const t = tableMaps(s.table);
      table.material.dispose();
      const map = t.map.clone();
      map.needsUpdate = true;
      map.repeat.set(3, 3);
      table.material = new THREE.MeshPhysicalMaterial({ map, roughness: t.roughness, color: "#ffffff", envMapIntensity: 0.6, alphaMap: fadeMap(), transparent: true });
      table.visible = true;
      ground.visible = false;
      scene.background = new THREE.Color(t.background);
      scene.fog = new THREE.Fog(t.background, state.radius * 6, state.radius * 14);
    } else {
      table.visible = false;
      ground.visible = true;
      scene.background = new THREE.Color(s.background);
      scene.fog = null;
    }
    frameCamera();
  }

  function clearProduct() {
    if (!state.built) return;
    scene.remove(state.built.root);
    state.built.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    state.built = null;
    state.printMesh = null;
  }

  function setProduct(model, variant) {
    clearProduct();
    state.model = model;
    state.variant = variant;
    const build = BUILDERS[model.construction] || buildLidBase;
    const mat = variant.material || { outer: { kind: "board" } };
    state.built = build(model, variant, mat);
    state.built.root.traverse((o) => { if (o.isMesh) { o.castShadow = o.castShadow || false; } });
    scene.add(state.built.root);
    state.open = state.openTarget = 0;
    if (state.built.setOpen) state.built.setOpen(0);
    if (state.print) applyPrint(state.print);
    frameCamera();
  }

  function applyPrint(print) {
    state.print = print;
    const b = state.built;
    if (!b) return;
    if (state.printMesh) { state.printMesh.parent.remove(state.printMesh); state.printMesh.geometry.dispose(); state.printMesh.material.dispose(); state.printMesh = null; }
    if (!print || !print.mask) { wake(200); return; }
    const anchor = b.anchors[SURFACE_OF[print.placement] || "lidTop"] || b.anchors.lidTop || b.anchors.front;
    if (!anchor) return;
    const surfaceHex = print.surfaceHex || (state.variant && state.variant.outside) || "#555555";
    const mat = foilMaterial(print.foil, surfaceHex, print.mask, print.normal, null);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(print.size[0], print.size[1]), mat);
    mesh.position.set(print.offset[0], -print.offset[1], 0);
    mesh.receiveShadow = true;
    anchor.add(mesh);
    state.printMesh = mesh;
    wake(300);
  }

  function setOpen(open) {
    state.openTarget = open ? 1 : 0;
    wake(1600);
  }

  // the light sweeps once across the print when it changes, and follows the pointer over the stage
  function sweep() {
    state.glintT = 0;
    wake(1800);
  }
  function placeGlint(nx, ny) {
    const b = state.built;
    if (!b) return;
    const r = state.radius;
    const camRight = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const camUp = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const p = controls.target.clone().add(camRight.multiplyScalar(nx * r * 2.2)).add(camUp.multiplyScalar(ny * r * 1.6 + r * 1.2));
    p.add(camera.position.clone().sub(controls.target).normalize().multiplyScalar(r * 1.2));
    glint.position.copy(p);
    glint.intensity = r * r * 3.2;
  }
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const rect = canvas.getBoundingClientRect();
    state.pointer = [((e.clientX - rect.left) / rect.width) * 2 - 1, -(((e.clientY - rect.top) / rect.height) * 2 - 1)];
    if (state.glintT < 0) { placeGlint(state.pointer[0], state.pointer[1]); wake(60); }
  });
  canvas.addEventListener("pointerleave", () => { state.pointer = null; glint.intensity = 0; wake(60); });
  controls.addEventListener("change", () => wake(300));
  controls.addEventListener("start", () => wake(2000));

  function resize() {
    const w = canvas.clientWidth || 800, h = canvas.clientHeight || 600;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    wake(60);
  }

  function tick(now) {
    raf = 0;
    const dt = last ? Math.min(64, now - last) : 16;
    last = now;
    controls.update();
    if (state.built && state.built.setOpen && Math.abs(state.open - state.openTarget) > 0.001) {
      state.open += Math.sign(state.openTarget - state.open) * Math.min(Math.abs(state.openTarget - state.open), dt / 900);
      state.built.setOpen(state.open);
    }
    if (state.built && state.built.update) state.built.update();
    if (state.glintT >= 0) {
      state.glintT += dt / 1500;
      if (state.glintT >= 1) { state.glintT = -1; if (state.pointer) placeGlint(state.pointer[0], state.pointer[1]); else glint.intensity = 0; }
      else placeGlint(-1.2 + 2.4 * ease(state.glintT), 0.4 - 0.3 * state.glintT);
    }
    renderer.render(scene, camera);
    if (onFrame) onFrame();
    if (now < settle || Math.abs(state.open - state.openTarget) > 0.001 || state.glintT >= 0) raf = requestAnimationFrame(tick);
    else last = 0;
  }
  function wake(ms) {
    settle = Math.max(settle, performance.now() + (ms || 200));
    if (!raf) raf = requestAnimationFrame(tick);
  }

  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();
  setSet("studio");

  return {
    THREE, renderer, scene, camera, controls,
    setProduct, applyPrint, setOpen, setSet, sweep, frameCamera, resize,
    lights: { key, fill, get env() { return scene.environmentIntensity; }, set env(v) { scene.environmentIntensity = v; } },
    get openable() { return !!(state.built && state.built.openable); },
    get isOpen() { return state.openTarget === 1; },
    sets: Object.fromEntries(Object.entries(SETS).map(([k, v]) => [k, v.label])),
    snapshot(type = "image/jpeg") { renderer.render(scene, camera); return canvas.toDataURL(type, 0.92); },
    // for tests: render now, without waiting for the next frame
    renderNow() { controls.update(); if (state.built && state.built.update) state.built.update(); renderer.render(scene, camera); },
    finishMotion() { state.open = state.openTarget; if (state.built && state.built.setOpen) state.built.setOpen(state.open); state.glintT = -1; glint.intensity = 0; },
    dispose() { ro.disconnect(); cancelAnimationFrame(raf); controls.dispose(); renderer.dispose(); pmrem.dispose(); },
  };
}
