// Logo studio - the print: a typed name or an uploaded logo made into what a hot-foil cliché can be.
//
// A cliché prints one colour with hard edges. So whatever comes in leaves here as a mask: white where foil goes,
// transparent elsewhere, cropped to the logo. An uploaded file is read on the visitor's own device and never sent
// anywhere. Beside the mask come the measurements the preflight needs: how many colours the original had, how much of
// it was soft (gradients, shadows, photos), and the thinnest line and smallest gap, in pixels of the mask.

export const FONTS = {
  classic: { label: "Klassisk", family: "WPLS Fraunces", weight: 600, upper: true, spacing: 0.08, url: "fraunces-normal-400_700-latin" },
  modern: { label: "Moderne", family: "WPLS Jost", weight: 500, upper: true, spacing: 0.16, url: "jost-normal-400_600-latin" },
  script: { label: "Script", family: "WPLS Pinyon Script", weight: 400, upper: false, spacing: 0, url: "pinyon-script-normal-400-latin" },
  serif: { label: "Elegant", family: "WPLS Instrument Serif", weight: 400, upper: false, spacing: 0.01, url: "instrument-serif-normal-400-latin" },
};

let fontsReady = null;
export function loadFonts(base) {
  if (fontsReady) return fontsReady;
  const faces = Object.values(FONTS).flatMap((f) => [
    new FontFace(f.family, `url(${base}/signup/assets/fonts/${f.url}.woff2) format("woff2")`, { weight: f.family.includes("Fraunces") ? "400 700" : f.family.includes("Jost") ? "400 600" : "400" }),
    new FontFace(f.family, `url(${base}/signup/assets/fonts/${f.url}-ext.woff2) format("woff2")`, { weight: f.family.includes("Fraunces") ? "400 700" : f.family.includes("Jost") ? "400 600" : "400", unicodeRange: "U+0100-024F, U+1E00-1EFF, U+20A0-20CF" }),
  ]);
  fontsReady = Promise.all(faces.map((f) => f.load().then((ff) => { document.fonts.add(ff); }).catch(() => null)));
  return fontsReady;
}

function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

// crop a mask canvas to what it draws, with a small margin
function crop(src, margin = 4) {
  const ctx = src.getContext("2d", { willReadFrequently: true });
  const { width: W, height: H } = src;
  const d = ctx.getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  x0 = Math.max(0, x0 - margin); y0 = Math.max(0, y0 - margin); x1 = Math.min(W - 1, x1 + margin); y1 = Math.min(H - 1, y1 + margin);
  const out = canvas(x1 - x0 + 1, y1 - y0 + 1);
  out.getContext("2d").drawImage(src, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

// ---- a typed name ----
export function textMask(text, fontKey = "classic", lines = 1) {
  const f = FONTS[fontKey] || FONTS.classic;
  const value = (f.upper ? String(text).toLocaleUpperCase("da-DK") : String(text)).trim();
  if (!value) return null;
  const size = 220;
  const rows = lines > 1 ? value.split(/\n/) : [value.replace(/\n/g, " ")];
  const probe = canvas(10, 10).getContext("2d");
  probe.font = `${f.weight} ${size}px "${f.family}", serif`;
  const spacing = f.spacing * size;
  const widthOf = (s) => [...s].reduce((acc, ch) => acc + probe.measureText(ch).width + spacing, -spacing);
  const W = Math.max(...rows.map(widthOf)) + size;
  const lineH = size * 1.18;
  const c = canvas(W, lineH * rows.length + size * 0.6);
  const ctx = c.getContext("2d");
  ctx.font = probe.font;
  ctx.fillStyle = "#fff";
  ctx.textBaseline = "alphabetic";
  rows.forEach((row, i) => {
    let x = (W - widthOf(row)) / 2;
    const y = size * 0.3 + lineH * i + size * 0.92;
    if (!spacing) { ctx.fillText(row, x, y); return; }
    for (const ch of row) { ctx.fillText(ch, x, y); x += ctx.measureText(ch).width + spacing; }
  });
  const mask = crop(c, 6);
  if (!mask) return null;
  return finish(mask, { colours: 1, gradientShare: 0, source: "text" });
}

// ---- an uploaded logo ----
export function readFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { resolve(img); setTimeout(() => URL.revokeObjectURL(url), 1000); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("unreadable")); };
    img.src = url;
  });
}

// Which pixels are the logo: if the file has transparency, the opaque ones; otherwise those far from the background
// colour (the median of the border), split by Otsu's threshold. invert swaps logo and background.
export function imageMask(img, { invert = false } = {}) {
  const maxSide = 1400;
  const k = Math.min(1, maxSide / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
  const W = Math.max(1, Math.round((img.naturalWidth || img.width) * k)), H = Math.max(1, Math.round((img.naturalHeight || img.height) * k));
  const src = canvas(W, H);
  const sctx = src.getContext("2d", { willReadFrequently: true });
  sctx.drawImage(img, 0, 0, W, H);
  const d = sctx.getImageData(0, 0, W, H).data;
  const N = W * H;
  let transparent = 0;
  for (let i = 0; i < N; i++) if (d[i * 4 + 3] < 128) transparent++;
  const useAlpha = transparent > N * 0.02;
  const score = new Float32Array(N);
  let bg = [255, 255, 255];
  if (useAlpha) {
    for (let i = 0; i < N; i++) score[i] = d[i * 4 + 3] / 255;
  } else {
    const border = [];
    for (let x = 0; x < W; x++) { border.push(x, (H - 1) * W + x); }
    for (let y = 0; y < H; y++) { border.push(y * W, y * W + W - 1); }
    const med = (ch) => { const v = border.map((i) => d[i * 4 + ch]).sort((a, b) => a - b); return v[v.length >> 1]; };
    bg = [med(0), med(1), med(2)];
    for (let i = 0; i < N; i++) {
      const dr = d[i * 4] - bg[0], dg = d[i * 4 + 1] - bg[1], db = d[i * 4 + 2] - bg[2];
      score[i] = Math.min(1, Math.sqrt(dr * dr + dg * dg + db * db) / 255);
    }
  }
  // Otsu on the score
  const hist = new Array(64).fill(0);
  for (let i = 0; i < N; i++) hist[Math.min(63, Math.floor(score[i] * 64))]++;
  let sum = 0;
  for (let i = 0; i < 64; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, thr = 16;
  for (let i = 0; i < 64; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = N - wB;
    if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; thr = i; }
  }
  const t = Math.max(0.12, Math.min(0.75, (thr + 0.5) / 64));
  // colours and softness of the original, counted on the logo's own pixels
  const buckets = new Map();
  let fg = 0, soft = 0;
  for (let i = 0; i < N; i++) {
    const on = score[i] >= t;
    if (on) {
      fg++;
      const key = (d[i * 4] >> 5) + "," + (d[i * 4 + 1] >> 5) + "," + (d[i * 4 + 2] >> 5);
      buckets.set(key, (buckets.get(key) || 0) + 1);
    }
    if (score[i] > t * 0.35 && score[i] < Math.min(0.98, t + (1 - t) * 0.55)) soft++;
  }
  const colours = [...buckets.values()].filter((n) => n > fg * 0.04).length || 1;
  // the edge of any shape is soft for a pixel or two; a gradient or a photo is soft across its area
  const out = canvas(W, H);
  const octx = out.getContext("2d");
  const o = octx.createImageData(W, H);
  for (let i = 0; i < N; i++) {
    let on = score[i] >= t;
    if (invert) on = !on;
    o.data[i * 4] = o.data[i * 4 + 1] = o.data[i * 4 + 2] = 255;
    o.data[i * 4 + 3] = on ? 255 : 0;
  }
  octx.putImageData(o, 0, 0);
  const mask = crop(out, 6);
  if (!mask) return null;
  const edgeEstimate = 2 * (W + H) * 2;
  const gradientShare = Math.max(0, (soft - edgeEstimate) / Math.max(1, fg));
  return finish(mask, { colours, gradientShare, source: "upload", usedAlpha: useAlpha });
}

// ---- measurements: thinnest line and smallest gap ----
// A chamfer distance transform inside the logo gives each pixel its distance to the nearest edge; the ridge of that
// field is half a line's width. The same outside the logo, inside its outline, gives the gaps. The 2nd percentile is
// taken rather than the minimum, so a single stray pixel does not decide.
function distance(on, W, H) {
  const INF = 1e9, D = new Float32Array(W * H);
  for (let i = 0; i < D.length; i++) D[i] = on[i] ? INF : 0;
  const a = 1, b = 1.4142;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!D[i]) continue;
    let v = D[i];
    if (x > 0) v = Math.min(v, D[i - 1] + a);
    if (y > 0) { v = Math.min(v, D[i - W] + a); if (x > 0) v = Math.min(v, D[i - W - 1] + b); if (x < W - 1) v = Math.min(v, D[i - W + 1] + b); }
    D[i] = v;
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const i = y * W + x;
    if (!D[i]) continue;
    let v = D[i];
    if (x < W - 1) v = Math.min(v, D[i + 1] + a);
    if (y < H - 1) { v = Math.min(v, D[i + W] + a); if (x < W - 1) v = Math.min(v, D[i + W + 1] + b); if (x > 0) v = Math.min(v, D[i + W - 1] + b); }
    D[i] = v;
  }
  return D;
}
function ridgeWidths(D, region, W, H, maxV = 1e8) {
  // ridge pixels: at least as far from the edge as all eight neighbours, so the medial axis of a stroke counts but
  // the short branches it sends into corners (where the distance falls to 1) do not
  const vals = [];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (!region[i]) continue;
    const v = D[i];
    if (v >= maxV) continue;
    if (v >= D[i - 1] && v >= D[i + 1] && v >= D[i - W] && v >= D[i + W] && v >= D[i - W - 1] && v >= D[i - W + 1] && v >= D[i + W - 1] && v >= D[i + W + 1]) vals.push(v);
  }
  if (!vals.length) return null;
  vals.sort((p, q) => p - q);
  return Math.max(1, 2 * vals[Math.floor(vals.length * 0.08)] - 1);
}
export function measure(mask) {
  const S = 600;
  const k = S / mask.width;
  const W = S, H = Math.max(4, Math.round(mask.height * k));
  const c = canvas(W, H);
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(mask, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  const on = new Uint8Array(W * H), off = new Uint8Array(W * H);
  for (let i = 0; i < on.length; i++) { on[i] = d[i * 4 + 3] > 127 ? 1 : 0; off[i] = 1 - on[i]; }
  // lines: the distance inside the logo to its edge
  const line = ridgeWidths(distance(on, W, H), on, W, H);
  // gaps: the distance from the background to the logo; a ridge there lies midway between two parts of the logo (a
  // counter, the space between two letters). Wide open background is not a gap, so only ridges closer than 30 px.
  const gap = ridgeWidths(distance(off, W, H), off, W, H, 30);
  return { widthPx: W, thinnestLinePx: line, smallestGapPx: gap };
}

// ---- the normal map of a print pressed into the surface ----
export function normalMap(mask) {
  const S = Math.min(1024, mask.width);
  const k = S / mask.width;
  const W = S, H = Math.max(2, Math.round(mask.height * k));
  const c = canvas(W, H);
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.filter = "blur(1.6px)";
  ctx.drawImage(mask, 0, 0, W, H);
  ctx.filter = "none";
  const d = ctx.getImageData(0, 0, W, H).data;
  const h = (x, y) => d[((Math.max(0, Math.min(H - 1, y)) * W) + Math.max(0, Math.min(W - 1, x))) * 4 + 3] / 255;
  const out = ctx.createImageData(W, H);
  const strength = 2.2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    // pressed in: the print is lower than the board, so the slope is inverted
    const dx = (h(x + 1, y) - h(x - 1, y)) * -strength, dy = (h(x, y + 1) - h(x, y - 1)) * strength;
    const len = Math.sqrt(dx * dx + dy * dy + 1);
    const i = (y * W + x) * 4;
    out.data[i] = ((dx / len) * 0.5 + 0.5) * 255;
    out.data[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
    out.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
    out.data[i + 3] = 255;
  }
  const n = canvas(W, H);
  n.getContext("2d").putImageData(out, 0, 0);
  return n;
}

function finish(mask, info) {
  const m = measure(mask);
  return { mask, normal: normalMap(mask), aspect: mask.width / mask.height, measure: { ...m, colours: info.colours, gradientShare: info.gradientShare }, source: info.source };
}
