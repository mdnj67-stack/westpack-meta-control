// Logo studio - the photo engine: the customer's logo on the store's own product photo.
//
// Each photo in data/photos.json carries the print face's four corners (measured: the face's edges found to the pixel,
// tools/logo-studio/measure-photos.js) and the face's size in mm (the logo module's print face). From those:
//   1. Westpack's demo print is found (pixels far from the face's own colour, inside the print area) and painted out:
//      the hole is filled from the surrounding surface at two scales, and the surface's own fine texture is put back
//      on top, tile by tile, so the patch is not smooth where the board is not;
//   2. the demo print's brightness is measured before it goes: it is real foil in that light, so the customer's foil is
//      drawn exactly as bright (the Signup Lab's calibration, made automatic);
//   3. the customer's logo is laid on the face with one homography (CSS matrix3d), as layers clipped by the logo:
//      the foil, the surface's own light and texture under it, a light that sweeps and follows the pointer, and the
//      print pressed into the board.
// An uploaded logo never leaves the browser; the photo comes through /api/logo-studio/photo (CORS).

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---- homography: unit square -> quad (corners in reading order) ----
export function homography(q) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / den, h = (dx1 * dy3 - dx3 * dy1) / den;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
}
export const project = (H, u, v) => { const w = H[6] * u + H[7] * v + H[8]; return [(H[0] * u + H[1] * v + H[2]) / w, (H[3] * u + H[4] * v + H[5]) / w]; };
function invert3(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}
// CSS matrix3d that maps an element of size (w, h) onto the quad (in the container's px)
export function matrix3d(quad, w, h) {
  const H = homography(quad);
  // scale the element's px to the unit square first
  const S = [1 / w, 0, 0, 0, 1 / h, 0, 0, 0, 1];
  const M = [
    H[0] * S[0], H[1] * S[4], H[2],
    H[3] * S[0], H[4] * S[4], H[5],
    H[6] * S[0], H[7] * S[4], H[8],
  ];
  return `matrix3d(${M[0]},${M[3]},0,${M[6]},${M[1]},${M[4]},0,${M[7]},0,0,1,0,${M[2]},${M[5]},0,${M[8]})`;
}

// the print area (the module's largest logo, centred on the face) as a quad in photo px
export function printQuad(entry, W, H, size, offset) {
  const quad = entry.quad.map(([x, y]) => [x * W, y * H]);
  const Hm = homography(quad);
  const [fw, fh] = entry.face;
  const [w, h] = size, [ox, oy] = offset || [0, 0];
  const u0 = (fw / 2 + ox - w / 2) / fw, u1 = (fw / 2 + ox + w / 2) / fw, v0 = (fh / 2 + oy - h / 2) / fh, v1 = (fh / 2 + oy + h / 2) / fh;
  return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => project(Hm, u, v));
}

const photoCache = new Map();
export function photoUrl(base, p, w) { return `${base}/api/logo-studio/photo?p=${encodeURIComponent(p)}&w=${w}`; }

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("photo"));
    img.src = src;
  });
}

// ---- clean: Westpack's demo print painted out of the photo ----
export async function cleanPhoto(base, entry, width = 1400) {
  const key = `${entry.p}@${width}`;
  if (photoCache.has(key)) return photoCache.get(key);
  const job = (async () => {
    const img = await loadImage(photoUrl(base, entry.p, width));
    const W = img.naturalWidth, H = img.naturalHeight;
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const quad = entry.quad.map(([x, y]) => [x * W, y * H]);
    const Hm = homography(quad);
    // the region: the whole face but its edge - demo prints reach past the largest-logo area ("I'm" above, the
    // web address below), and the edge has its own highlights that are not print
    const inset = entry.inset ?? 0.07;
    const area = [[inset, inset], [1 - inset, inset], [1 - inset, 1 - inset], [inset, 1 - inset]].map(([u, v]) => project(Hm, u, v));
    const xs = area.map((p) => p[0]), ys = area.map((p) => p[1]);
    const pad = Math.round(W * 0.02);
    const x0 = clamp(Math.floor(Math.min(...xs)) - pad, 0, W - 1), y0 = clamp(Math.floor(Math.min(...ys)) - pad, 0, H - 1);
    const x1 = clamp(Math.ceil(Math.max(...xs)) + pad, 1, W), y1 = clamp(Math.ceil(Math.max(...ys)) + pad, 1, H);
    const rw = x1 - x0, rh = y1 - y0;
    const reg = g.getImageData(x0, y0, rw, rh);
    const d = reg.data, N = rw * rh;
    const inside = (poly, x, y) => { for (let i = 0; i < 4; i++) { const a = poly[i], b = poly[(i + 1) % 4]; if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) < 0) return false; } return true; };
    const cw = (poly) => { let s = 0; for (let i = 0; i < 4; i++) { const a = poly[i], b = poly[(i + 1) % 4]; s += (b[0] - a[0]) * (b[1] + a[1]); } return s; };
    const areaPoly = cw(area) > 0 ? area.slice().reverse() : area;
    const facePoly = cw(quad) > 0 ? quad.slice().reverse() : quad;
    // the face's own colour: the median inside the face, round the print
    const sample = [[], [], []];
    for (let y = 0; y < rh; y += 2) for (let x = 0; x < rw; x += 2) {
      if (!inside(facePoly, x + x0, y + y0)) continue;
      const i = (y * rw + x) * 4;
      sample[0].push(d[i]); sample[1].push(d[i + 1]); sample[2].push(d[i + 2]);
    }
    const med = sample.map((s) => { s.sort((a, b) => a - b); return s[s.length >> 1] || 0; });
    // distance from the face colour; the threshold follows the surface's own spread
    const dist = new Float32Array(N);
    const ds = [];
    for (let p = 0; p < N; p++) {
      const i = p * 4;
      dist[p] = Math.sqrt((d[i] - med[0]) ** 2 + (d[i + 1] - med[1]) ** 2 + (d[i + 2] - med[2]) ** 2);
      // the spread is the face's own: a region reaching past the face (a negative inset) would bring the background in
      if (p % 3 === 0 && inside(facePoly, (p % rw) + x0, ((p / rw) | 0) + y0)) ds.push(dist[p]);
    }
    ds.sort((a, b) => a - b);
    const spread = ds.length ? ds[Math.floor(ds.length * 0.5)] : 8;
    const T = Math.max(22, spread * 3.2 + 10);
    const mask = new Uint8Array(N);
    const lums = [];
    // keepDark: something dark that crosses the face and belongs to the product (Monaco's satin ribbon) is not print,
    // and neither is the sheen along its edges: the dark pixels and a margin round them are kept as they are
    const keepDark = entry.keepDark || 0;
    const keep = new Uint8Array(N);
    if (keepDark) {
      for (let p = 0; p < N; p++) { const i = p * 4; if (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2] < keepDark) keep[p] = 1; }
      const kr = Math.max(3, Math.round(W / 300));
      const k2 = new Uint8Array(N);
      for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) { if (!keep[y * rw + x]) continue; for (let dy = -kr; dy <= kr; dy++) for (let dx = -kr; dx <= kr; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < rw && yy < rh) k2[yy * rw + xx] = 1; } }
      for (let p = 0; p < N; p++) if (k2[p]) dist[p] = 0;
    }
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
      const p = y * rw + x;
      if (dist[p] > T && inside(areaPoly, x + x0, y + y0)) {
        mask[p] = 1;
        const i = p * 4;
        if (dist[p] > T * 1.4) lums.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
      }
    }
    // hysteresis: weaker pixels count where they touch the print (its anti-aliased edge, the foil's glow)
    for (let pass = 0; pass < 3; pass++) {
      for (let y = 1; y < rh - 1; y++) for (let x = 1; x < rw - 1; x++) {
        const p = y * rw + x;
        if (mask[p] || dist[p] < T * 0.5 || !inside(areaPoly, x + x0, y + y0)) continue;
        if (mask[p - 1] || mask[p + 1] || mask[p - rw] || mask[p + rw]) mask[p] = 1;
      }
    }
    // grow the mask (the print's soft edge and glow), fill pinholes
    const grow = (m, r) => { const o = new Uint8Array(N); for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) { if (!m[y * rw + x]) continue; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < rw && yy < rh && dx * dx + dy * dy <= r * r) o[yy * rw + xx] = 1; } } return o; };
    const r = Math.max(2, Math.round(W / 600));
    const M = grow(mask, r + 2);
    // ---- fill: normalised convolution at two scales ----
    const holed = new ImageData(new Uint8ClampedArray(d), rw, rh);
    // the ribbon is left out of the surface estimate too, so its dark never bleeds into the fill
    for (let p = 0; p < N; p++) if (M[p] || keep[p]) holed.data[p * 4 + 3] = 0;
    const hc = document.createElement("canvas"); hc.width = rw; hc.height = rh;
    hc.getContext("2d").putImageData(holed, 0, 0);
    const blurAt = (radius) => {
      const bc = document.createElement("canvas"); bc.width = rw; bc.height = rh;
      const bg = bc.getContext("2d", { willReadFrequently: true });
      bg.filter = `blur(${radius}px)`;
      bg.drawImage(hc, 0, 0);
      return bg.getImageData(0, 0, rw, rh).data;
    };
    const s1 = blurAt(Math.max(3, W / 250)), s2 = blurAt(Math.max(10, W / 60)), s3 = blurAt(Math.max(30, W / 22));
    // the surface's fine texture: what is left after a light blur, taken from unmasked tiles
    const fine = document.createElement("canvas"); fine.width = rw; fine.height = rh;
    const fg = fine.getContext("2d", { willReadFrequently: true });
    fg.filter = `blur(${Math.max(1.2, W / 900)}px)`;
    fg.drawImage(c, x0, y0, rw, rh, 0, 0, rw, rh);
    const smooth = fg.getImageData(0, 0, rw, rh).data;
    const T8 = 10;
    const donors = [];
    for (let ty = 0; ty + T8 <= rh; ty += T8) for (let tx = 0; tx + T8 <= rw; tx += T8) {
      let clean = true;
      for (let y = ty; y < ty + T8 && clean; y++) for (let x = tx; x < tx + T8; x++) { const p = y * rw + x; if (M[p] || !inside(facePoly, x + x0, y + y0)) { clean = false; break; } }
      if (clean) donors.push([tx, ty]);
    }
    let seed = 1;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const out = reg.data;
    // ---- the smooth part of the fill: a harmonic surface (Laplace's equation) from the hole's edge ----
    // A gloss lid carries a reflection that changes brightness across the print; an average of the surroundings leaves
    // dark and light patches there, a harmonic fill carries the gradient straight through. Boundary = the surface-only
    // blur (s1), so the edge's grain and glitter do not streak into the hole; solved coarse first, then refined.
    const field = new Float32Array(N * 3);
    for (let p = 0; p < N; p++) {
      const i = p * 4, a1 = s1[i + 3] / 255, a2 = s2[i + 3] / 255, a3 = s3[i + 3] / 255;
      const src = !M[p] || a1 > 0.35 ? s1 : a2 > 0.2 ? s2 : a3 > 0.02 ? s3 : null;
      for (let ch = 0; ch < 3; ch++) field[p * 3 + ch] = src ? src[i + ch] : med[ch];
    }
    const holes = [];
    for (let p = 0; p < N; p++) if (M[p]) holes.push(p);
    if (holes.length) {
      // coarse grid, 4 x 4 blocks
      const F4 = 4, cw = Math.ceil(rw / F4), ch4 = Math.ceil(rh / F4), CN = cw * ch4;
      const cm = new Uint8Array(CN), cf = new Float32Array(CN * 3), cn = new Float32Array(CN);
      for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
        const p = y * rw + x, q = ((y / F4) | 0) * cw + ((x / F4) | 0);
        if (M[p]) { cm[q] = 1; continue; }
        cn[q]++; for (let c3 = 0; c3 < 3; c3++) cf[q * 3 + c3] += field[p * 3 + c3];
      }
      for (let q = 0; q < CN; q++) if (cn[q]) for (let c3 = 0; c3 < 3; c3++) cf[q * 3 + c3] /= cn[q];
      // blocks that are wholly hole start from the convolution fill
      for (let y = 0; y < ch4; y++) for (let x = 0; x < cw; x++) { const q = y * cw + x; if (!cn[q]) { const p = Math.min(N - 1, (y * F4) * rw + x * F4); for (let c3 = 0; c3 < 3; c3++) cf[q * 3 + c3] = field[p * 3 + c3]; cm[q] = 1; } else if (cn[q] < F4 * F4 * 0.5) cm[q] = 1; }
      const sor = (buf, mask, w, h, list, iters) => {
        const om = 1.85;
        for (let it = 0; it < iters; it++) for (const p of list) {
          const x = p % w, y = (p / w) | 0;
          const l = x > 0 ? p - 1 : p, r = x < w - 1 ? p + 1 : p, u = y > 0 ? p - w : p, dn = y < h - 1 ? p + w : p;
          for (let c3 = 0; c3 < 3; c3++) {
            const v = (buf[l * 3 + c3] + buf[r * 3 + c3] + buf[u * 3 + c3] + buf[dn * 3 + c3]) / 4;
            buf[p * 3 + c3] += om * (v - buf[p * 3 + c3]);
          }
        }
      };
      const clist = []; for (let q = 0; q < CN; q++) if (cm[q]) clist.push(q);
      sor(cf, cm, cw, ch4, clist, 260);
      // up to full size: the coarse solution as the start inside the hole
      for (const p of holes) {
        const x = p % rw, y = (p / rw) | 0;
        const fx = Math.min(cw - 1.001, Math.max(0, x / F4 - 0.5)), fy = Math.min(ch4 - 1.001, Math.max(0, y / F4 - 0.5));
        const xi = fx | 0, yi = fy | 0, tx = fx - xi, ty = fy - yi;
        for (let c3 = 0; c3 < 3; c3++) {
          const a = cf[(yi * cw + xi) * 3 + c3], b = cf[(yi * cw + xi + 1) * 3 + c3], cc = cf[((yi + 1) * cw + xi) * 3 + c3], dd2 = cf[((yi + 1) * cw + xi + 1) * 3 + c3];
          field[p * 3 + c3] = (a * (1 - tx) + b * tx) * (1 - ty) + (cc * (1 - tx) + dd2 * tx) * ty;
        }
      }
      sor(field, M, rw, rh, holes, 90);
    }
    for (let ty = 0; ty < rh; ty += T8) for (let tx = 0; tx < rw; tx += T8) {
      let any = false;
      for (let y = ty; y < Math.min(rh, ty + T8) && !any; y++) for (let x = tx; x < Math.min(rw, tx + T8); x++) if (M[y * rw + x]) { any = true; break; }
      if (!any) continue;
      const [dx0, dy0] = donors.length ? donors[(rnd() * donors.length) | 0] : [tx, ty];
      for (let y = ty; y < Math.min(rh, ty + T8); y++) for (let x = tx; x < Math.min(rw, tx + T8); x++) {
        const p = y * rw + x;
        if (!M[p]) continue;
        const i = p * 4;
        // getImageData hands back colour already divided by alpha: a blur of the holed image read this way is the
        // normalised convolution itself (the mean of the surrounding surface); it started the harmonic fill above
        const base = [field[p * 3], field[p * 3 + 1], field[p * 3 + 2]];
        const di = ((dy0 + (y - ty)) * rw + (dx0 + (x - tx))) * 4;
        const tex = [d[di] - smooth[di], d[di + 1] - smooth[di + 1], d[di + 2] - smooth[di + 2]];
        out[i] = clamp(base[0] + tex[0], 0, 255);
        out[i + 1] = clamp(base[1] + tex[1], 0, 255);
        out[i + 2] = clamp(base[2] + tex[2], 0, 255);
      }
    }
    g.putImageData(reg, x0, y0);
    lums.sort((a, b) => a - b);
    const q = (k) => (lums.length ? lums[Math.min(lums.length - 1, Math.floor(lums.length * k))] : null);
    return { canvas: c, W, H, quad, face: med, demo: lums.length > 30 ? [q(0.1), q(0.5), q(0.9)] : null };
  })();
  photoCache.set(key, job);
  job.catch(() => photoCache.delete(key));
  return job;
}

// ---- the surface under the print, rectified: its light and grain, to lay over the foil ----
export function surfaceUnder(clean, entry, size, offset, res = 320) {
  const { canvas, W, H } = clean;
  const pq = printQuad(entry, W, H, size, offset);
  const Hm = homography(pq);
  const w = res, h = Math.max(8, Math.round(res * size[1] / size[0]));
  const out = document.createElement("canvas"); out.width = w; out.height = h;
  const src = canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const o = out.getContext("2d");
  const img = o.createImageData(w, h);
  let sum = 0;
  const L = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [px, py] = project(Hm, (x + 0.5) / w, (y + 0.5) / h);
    const xi = clamp(Math.round(px), 0, W - 1), yi = clamp(Math.round(py), 0, H - 1);
    const i = (yi * W + xi) * 4, j = (y * w + x) * 4;
    img.data[j] = src[i]; img.data[j + 1] = src[i + 1]; img.data[j + 2] = src[i + 2]; img.data[j + 3] = 255;
    L[y * w + x] = 0.2126 * src[i] + 0.7152 * src[i + 1] + 0.0722 * src[i + 2];
    sum += L[y * w + x];
  }
  o.putImageData(img, 0, 0);
  // the light map: the surface's luminance relative to its mean, as grey around 50%
  const mean = sum / (w * h) || 1;
  const lc = document.createElement("canvas"); lc.width = w; lc.height = h;
  const lg = lc.getContext("2d");
  const li = lg.createImageData(w, h);
  for (let k = 0; k < w * h; k++) { const v = clamp(128 * (L[k] / mean), 0, 255); li.data[k * 4] = li.data[k * 4 + 1] = li.data[k * 4 + 2] = v; li.data[k * 4 + 3] = 255; }
  lg.putImageData(li, 0, 0);
  return { colour: out, light: lc, mean };
}

// ---- the foil's colours, brought to the demo print's measured brightness ----
const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgbHex = (c) => "#" + c.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0")).join("");
const lumOf = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
export function foilTones(draw, demo) {
  // the metals' tones are their swatch photos' p10/p50/p90 (rules.METAL_TONES); a demo print in gold sets the exposure
  const GOLD = ["#936f18", "#c29d2a", "#e9d170"].map(hexRgb);
  let k = [1, 1, 1];
  if (demo) k = GOLD.map((t, i) => clamp(demo[i] / Math.max(1, lumOf(t)), 0.35, 1.6));
  if (draw.finish === "metallic") {
    const t = draw.tones.map(hexRgb);
    const scaled = t.map((c, i) => c.map((v) => v * k[i]));
    // light past a channel's top spills into white, as it does on bright metal
    return scaled.map((c) => { const over = clamp((Math.max(...c) - 255) / 255, 0, 1); return rgbHex(c.map((v) => Math.min(255, v) + (255 - Math.min(255, v)) * over)); });
  }
  if (draw.finish === "gloss") { const c = hexRgb(draw.hex || "#161616"); return [rgbHex(c.map((v) => v * 0.45)), rgbHex(c), rgbHex(c.map((v) => v + (255 - v) * 0.8))]; }
  if (draw.finish === "matt") { const c = hexRgb(draw.hex || "#141414"); return [rgbHex(c.map((v) => v * 0.9)), rgbHex(c), rgbHex(c.map((v) => v + (255 - v) * 0.12))]; }
  return null;
}
