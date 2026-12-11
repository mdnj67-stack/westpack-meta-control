// Logo studio - procedural textures for board, linen, leather, velour, wood, kraft, glitter and the tables the
// product stands on. Drawn once on canvas and cached; no image files to load, so the page stays light and every
// colour of every product gets its surface at once.
import * as THREE from "./vendor/three.module.min.js";

const cache = new Map();
function canvas(size) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  return c;
}
// a small deterministic random, so a texture is the same on every load
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
// value noise, tileable
function noiseField(size, cells, seed) {
  const r = rng(seed);
  const g = Array.from({ length: cells * cells }, () => r());
  const at = (x, y) => g[((y % cells + cells) % cells) * cells + ((x % cells + cells) % cells)];
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells, fy = (y / size) * cells;
      const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
      const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
      out[y * size + x] = a + (b - a) * sy;
    }
  }
  return out;
}
function fbm(size, base, octaves, seed) {
  const out = new Float32Array(size * size);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    const f = noiseField(size, base * 2 ** o, seed + o * 31);
    for (let i = 0; i < out.length; i++) out[i] += f[i] * amp;
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}
function toCanvas(size, fn) {
  const c = canvas(size);
  const ctx = c.getContext("2d");
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [r, g, b, a] = fn(x, y, y * size + x);
    const i = (y * size + x) * 4;
    img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = a == null ? 255 : a;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}
function tex(c, { srgb = false, repeat = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
function once(key, make) {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}

// ---- height maps for surfaces (used as bumpMap; mid grey = flat) ----
export function bumpFor(kind) {
  return once(`bump:${kind}`, () => {
    const S = 512;
    if (kind === "linen") {
      const n = fbm(S, 64, 2, 7);
      return tex(toCanvas(S, (x, y, i) => {
        const wx = Math.sin((x / S) * Math.PI * 2 * 96) * 0.5 + 0.5;
        const wy = Math.sin((y / S) * Math.PI * 2 * 96) * 0.5 + 0.5;
        const thread = (x + y) % 2 ? wx : wy;
        const v = 110 + thread * 70 + (n[i] - 0.5) * 60;
        return [v, v, v];
      }));
    }
    if (kind === "structured") {
      const n = fbm(S, 24, 4, 11);
      return tex(toCanvas(S, (x, y, i) => { const v = 128 + (n[i] - 0.5) * 170; return [v, v, v]; }));
    }
    if (kind === "leather") {
      // pebbled grain: cells from a jittered grid
      const r = rng(5), cells = 40, pts = [];
      for (let gy = 0; gy < cells; gy++) for (let gx = 0; gx < cells; gx++) pts.push([(gx + r()) / cells, (gy + r()) / cells]);
      const n = fbm(S, 32, 2, 3);
      return tex(toCanvas(S, (x, y, i) => {
        const u = x / S, v = y / S;
        const gx = Math.floor(u * cells), gy = Math.floor(v * cells);
        let d1 = 9, d2 = 9;
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
          const cx = (gx + ox + cells) % cells, cy = (gy + oy + cells) % cells;
          const p = pts[cy * cells + cx];
          let dx = p[0] + (gx + ox - ((gx + ox + cells) % cells)) / cells - u, dy = p[1] + (gy + oy - ((gy + oy + cells) % cells)) / cells - v;
          const d = Math.hypot(dx, dy);
          if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
        }
        const ridge = Math.min(1, (d2 - d1) * cells * 1.4);
        const val = 70 + ridge * 120 + (n[i] - 0.5) * 30;
        return [val, val, val];
      }));
    }
    if (kind === "velour") {
      const n = fbm(S, 128, 2, 17);
      return tex(toCanvas(S, (x, y, i) => { const v = 128 + (n[i] - 0.5) * 90; return [v, v, v]; }));
    }
    if (kind === "kraft") {
      const n = fbm(S, 16, 5, 23), r = rng(29);
      const c = toCanvas(S, (x, y, i) => { const v = 128 + (n[i] - 0.5) * 90; return [v, v, v]; });
      const ctx = c.getContext("2d");
      ctx.globalAlpha = 0.18;
      for (let k = 0; k < 900; k++) {
        const x = r() * S, y = r() * S, a = r() * Math.PI, l = 4 + r() * 14;
        ctx.strokeStyle = r() > 0.5 ? "#fff" : "#000";
        ctx.lineWidth = 0.6;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
      }
      return tex(c);
    }
    if (kind === "glitter") {
      const r = rng(41);
      const c = toCanvas(S, () => [128, 128, 128]);
      const ctx = c.getContext("2d");
      for (let k = 0; k < 2600; k++) { const v = r() > 0.5 ? 255 : 0; ctx.fillStyle = `rgb(${v},${v},${v})`; ctx.fillRect(r() * S, r() * S, 1.6, 1.6); }
      return tex(c);
    }
    if (kind === "woven") {
      return tex(toCanvas(S, (x, y) => {
        const a = Math.sin(((x + y) / S) * Math.PI * 2 * 40), b = Math.sin(((x - y) / S) * Math.PI * 2 * 40);
        const v = 128 + (x % 32 < 16 ? a : b) * 60;
        return [v, v, v];
      }));
    }
    // paper: a fine tooth
    const n = fbm(S, 96, 3, 13);
    return tex(toCanvas(S, (x, y, i) => { const v = 128 + (n[i] - 0.5) * 60; return [v, v, v]; }));
  });
}

// ---- colour maps that carry pattern: wood grain, kraft fibres ----
export function woodMap(hex) {
  return once(`wood:${hex}`, () => {
    const S = 512, base = new THREE.Color(hex);
    const n = fbm(S, 8, 4, 61);
    return tex(toCanvas(S, (x, y, i) => {
      const ring = Math.sin((y / S) * Math.PI * 2 * 18 + n[i] * 9) * 0.5 + 0.5;
      const k = 0.78 + ring * 0.3;
      return [base.r * 255 * k, base.g * 255 * k, base.b * 255 * k].map((v) => Math.min(255, v));
    }), { srgb: true });
  });
}

// ---- the tables the product stands on ----
export function tableMaps(kind) {
  return once(`table:${kind}`, () => {
    const S = 1024;
    if (kind === "marble") {
      // soft grey veins in warm white: a turbulent field folded through a sine, its thin troughs blurred into veins
      const n = fbm(S, 3, 6, 71), m = fbm(S, 12, 4, 73), q = fbm(S, 48, 2, 77);
      const color = toCanvas(S, (x, y, i) => {
        const u = x / S, v = y / S;
        const t = Math.abs(Math.sin((u * 2.2 + v * 1.1) * Math.PI * 2 + n[i] * 7.5));
        const vein = Math.pow(1 - t, 9) * 0.55 + Math.pow(1 - Math.abs(Math.sin((u * 5 - v * 3) * Math.PI * 2 + m[i] * 10)), 22) * 0.25;
        const cloud = (m[i] - 0.5) * 9 + (q[i] - 0.5) * 4;
        const base = 238 + cloud;
        const d = vein * 70;
        return [base - d * 0.95, base - d * 0.97 - 1, base - d - 3];
      });
      const ctx = color.getContext("2d");
      ctx.filter = "blur(0.8px)";
      ctx.drawImage(color, 0, 0);
      return { map: tex(color, { srgb: true }), roughness: 0.18, repeat: 1, colour: "#ece9e4", background: "#e7e4df" };
    }
    if (kind === "linen") {
      const n = fbm(S, 48, 3, 79);
      const color = toCanvas(S, (x, y, i) => {
        const wx = Math.sin((x / S) * Math.PI * 2 * 220) * 0.5 + 0.5, wy = Math.sin((y / S) * Math.PI * 2 * 220) * 0.5 + 0.5;
        const v = 196 + (wx * wy) * 22 + (n[i] - 0.5) * 26;
        return [v + 10, v + 4, v - 8];
      });
      return { map: tex(color, { srgb: true }), roughness: 0.95, repeat: 1, colour: "#d9cfc0", background: "#ddd4c7" };
    }
    if (kind === "oak") {
      // light oak planks: straight grain along the plank, a little noise in it, each plank its own shade
      const n = fbm(S, 6, 4, 83), m = fbm(S, 96, 2, 87), r = rng(89);
      const planks = 5, shades = Array.from({ length: planks }, () => 0.92 + r() * 0.14);
      const color = toCanvas(S, (x, y, i) => {
        const p = Math.floor((y / S) * planks);
        const local = (y / S) * planks - p;
        const grain = Math.sin((local * 38 + n[i] * 3.2 + p * 7) * Math.PI) * 0.5 + 0.5;
        const streak = (m[i] - 0.5) * 0.12;
        const seam = local < 0.012 || local > 0.988 ? 0.78 : 1;
        const k = (0.9 + grain * 0.1 + streak) * shades[p] * seam;
        return [204 * k, 170 * k, 128 * k];
      });
      return { map: tex(color, { srgb: true }), roughness: 0.5, repeat: 1, colour: "#c9a77c", background: "#d8cbb8" };
    }
    if (kind === "slate") {
      const n = fbm(S, 6, 6, 91);
      const color = toCanvas(S, (x, y, i) => { const v = 44 + (n[i] - 0.5) * 22; return [v, v + 1, v + 3]; });
      return { map: tex(color, { srgb: true }), roughness: 0.6, repeat: 1, colour: "#2d2e31", background: "#25262a" };
    }
    return null;
  });
}
