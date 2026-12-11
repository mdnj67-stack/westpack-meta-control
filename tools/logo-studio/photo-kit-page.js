// Browser side of tools/logo-studio/photo-kit.js, loaded after measure-photos-page.js (window.refine, H_from, H_apply).
// Everything that needs pixels: contact sheets, the product's silhouette on the white studio background, the match
// of a gallery photo to the family's reference shot, the transfer of the reference's face onto it, its validation,
// and the review sheets. No libraries: the maths is written out here.
(function () {
  const K = (window.KIT = {});
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  K.load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error(`image ${src}`)); i.src = src; });

  // ---- contact sheet: numbered tiles ----
  K.sheet = async function (title, items, { tile = 240, cols = 6 } = {}) {
    const imgs = await Promise.all(items.map((it) => K.load(it.src).catch(() => null)));
    const rows = Math.ceil(items.length / cols) || 1;
    const c = document.createElement("canvas");
    c.width = cols * tile; c.height = rows * (tile + 18) + 26;
    const g = c.getContext("2d");
    g.fillStyle = "#777"; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = "#fff"; g.font = "bold 16px Arial"; g.fillText(title, 6, 18);
    items.forEach((it, i) => {
      const x = (i % cols) * tile, y = 26 + Math.floor(i / cols) * (tile + 18);
      g.fillStyle = "#fff"; g.fillRect(x + 1, y, tile - 2, tile);
      const im = imgs[i];
      if (im) { const k = Math.min((tile - 2) / im.naturalWidth, tile / im.naturalHeight); const w = im.naturalWidth * k, h = im.naturalHeight * k; g.drawImage(im, x + 1 + (tile - 2 - w) / 2, y + (tile - h) / 2, w, h); }
      g.fillStyle = it.colour || "#000"; g.fillRect(x + 1, y, 28, 20);
      g.fillStyle = "#fff"; g.font = "bold 14px Arial"; g.fillText(String(i + 1), x + 6, y + 15);
      g.fillStyle = "#fff"; g.font = "12px Arial"; g.fillText((it.label || "").slice(0, 38), x + 4, y + tile + 13);
    });
    return c.toDataURL("image/png");
  };

  // ---- pixels ----
  function pixels(img, S) {
    const k = S / Math.max(img.naturalWidth, img.naturalHeight);
    const W = Math.round(img.naturalWidth * k), H = Math.round(img.naturalHeight * k);
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0, W, H);
    return { W, H, d: g.getImageData(0, 0, W, H).data, c, g };
  }

  // ---- the silhouette: everything that is not the white studio background ----
  // The background is the border's own colour (studio white, sometimes light grey, sometimes a gradient), so a pixel
  // is product where it is far from the background estimated along its own row and column ends. Holes are filled
  // (a white insert inside the box is product) and only the largest component is kept (dust, shadow specks).
  K.silhouette = function (img, S = 360) {
    const { W, H, d } = pixels(img, S);
    const lum = (i) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    // background: the brightest common colour along the border
    const border = [];
    for (let x = 0; x < W; x++) { border.push(x * 4, ((H - 1) * W + x) * 4); }
    for (let y = 0; y < H; y++) { border.push((y * W) * 4, (y * W + W - 1) * 4); }
    const bl = border.map(lum).sort((a, b) => a - b);
    const bg = bl[Math.floor(bl.length * 0.8)];
    const N = W * H, m = new Uint8Array(N);
    for (let p = 0; p < N; p++) {
      const i = p * 4;
      const sat = Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
      if (bg - lum(i) > 14 || sat > 22) m[p] = 1;
    }
    // close small gaps (a white box's edge against white), then fill holes from the border
    const dil = (src, r) => { const o = new Uint8Array(N); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (!src[y * W + x]) continue; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H) o[yy * W + xx] = 1; } } return o; };
    const ero = (src, r) => { const inv = new Uint8Array(N); for (let p = 0; p < N; p++) inv[p] = src[p] ? 0 : 1; const o = dil(inv, r); for (let p = 0; p < N; p++) o[p] = o[p] ? 0 : 1; return o; };
    let s = ero(dil(m, 2), 2);
    // fill holes: background = reachable from the border through non-product
    const out = new Uint8Array(N).fill(1), st = [];
    const push = (p) => { if (out[p] && !s[p]) { out[p] = 0; st.push(p); } };
    for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
    for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
    while (st.length) { const p = st.pop(), x = p % W, y = (p / W) | 0; if (x > 0) push(p - 1); if (x < W - 1) push(p + 1); if (y > 0) push(p - W); if (y < H - 1) push(p + W); }
    // largest component
    const lab = new Int32Array(N); let best = 0, bestN = 0, n = 0;
    for (let p0 = 0; p0 < N; p0++) {
      if (!out[p0] || lab[p0]) continue;
      n++; let cnt = 0; st.push(p0); lab[p0] = n;
      while (st.length) { const p = st.pop(), x = p % W, y = (p / W) | 0; cnt++; for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1]) if (q >= 0 && out[q] && !lab[q]) { lab[q] = n; st.push(q); } }
      if (cnt > bestN) { bestN = cnt; best = n; }
    }
    for (let p = 0; p < N; p++) out[p] = lab[p] === best ? 1 : 0;
    let x0 = W, y0 = H, x1 = 0, y1 = 0, sx = 0, sy = 0, cnt = 0, edge = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (out[y * W + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); sx += x; sy += y; cnt++; if (x === 0 || y === 0 || x === W - 1 || y === H - 1) edge++; }
    return { W, H, m: out, area: cnt / N, bbox: [x0 / W, y0 / H, (x1 + 1) / W, (y1 + 1) / H], centroid: [sx / cnt / W, sy / cnt / H], touches: edge / (2 * (W + H)), bg };
  };

  // ---- comparing two silhouettes: the affine (scale + shift, then a small refinement of a full affine) that lays one
  // onto the other best, and the overlap it reaches (IoU). Both are first brought to the same bounding box, then the
  // six parameters are refined by a coordinate search on the overlap itself. ----
  function sampleAt(s, x, y) { // x, y in 0..1 of s
    const xi = Math.floor(x * s.W), yi = Math.floor(y * s.H);
    if (xi < 0 || yi < 0 || xi >= s.W || yi >= s.H) return 0;
    return s.m[yi * s.W + xi];
  }
  // A maps candidate coords (0..1) -> reference coords (0..1): [a, b, c, d, e, f] with x' = a x + b y + c, y' = d x + e y + f
  // the overlap is counted over the candidate's pixels; the reference's own area comes in through the affine's area
  // scale, so a reference shrunk inside a candidate that fills the frame (a close-up) is not a perfect match
  function iou(ref, cand, A, step = 2) {
    let inter = 0, ca = 0, n = 0;
    for (let y = 0; y < cand.H; y += step) for (let x = 0; x < cand.W; x += step) {
      const u = (x + 0.5) / cand.W, v = (y + 0.5) / cand.H;
      const a = cand.m[y * cand.W + x];
      const b = sampleAt(ref, A[0] * u + A[1] * v + A[2], A[3] * u + A[4] * v + A[5]);
      n++; if (a) ca++; if (a && b) inter++;
    }
    const det = Math.abs(A[0] * A[4] - A[1] * A[3]) || 1e-9;
    const ra = (ref.area / det) * n; // the reference's silhouette, in candidate samples
    const uni = ca + ra - inter;
    return uni > 0 ? inter / uni : 0;
  }
  K.align = function (ref, cand, { free = true } = {}) {
    // start: bounding box to bounding box (the same crop gives the identity)
    const [rx0, ry0, rx1, ry1] = ref.bbox, [cx0, cy0, cx1, cy1] = cand.bbox;
    const sx = (rx1 - rx0) / Math.max(1e-3, cx1 - cx0), sy = (ry1 - ry0) / Math.max(1e-3, cy1 - cy0);
    const starts = [[1, 0, 0, 0, 1, 0], [sx, 0, rx0 - sx * cx0, 0, sy, ry0 - sy * cy0], [Math.sqrt(sx * sy), 0, rx0 - Math.sqrt(sx * sy) * cx0, 0, Math.sqrt(sx * sy), ry0 - Math.sqrt(sx * sy) * cy0]];
    let best = null;
    for (const s0 of starts) { const v = iou(ref, cand, s0, 3); if (!best || v > best.v) best = { A: s0.slice(), v }; }
    let A = best.A, v = best.v;
    const params = free ? [0, 1, 2, 3, 4, 5] : [0, 2, 4, 5];
    for (const step of [0.04, 0.02, 0.01, 0.005, 0.0025]) {
      let improved = true, guard = 0;
      while (improved && guard++ < 30) {
        improved = false;
        for (const k of params) for (const sgn of [1, -1]) {
          const B = A.slice(); B[k] += sgn * step;
          if (!free && k === 0) B[4] = B[4] + sgn * step; // uniform scale when not free
          const w = iou(ref, cand, B, step > 0.01 ? 3 : 2);
          if (w > v + 1e-4) { A = B; v = w; improved = true; }
        }
      }
    }
    return { A, iou: iou(ref, cand, A, 1) };
  };

  // the reference's face corners carried into the candidate: invert A (candidate -> reference)
  K.invertAffine = function (A) {
    const [a, b, c, d, e, f] = A, det = a * e - b * d;
    return [e / det, -b / det, (b * f - c * e) / det, -d / det, a / det, (c * d - a * f) / det];
  };
  K.applyAffine = (A, [x, y]) => [A[0] * x + A[1] * y + A[2], A[3] * x + A[4] * y + A[5]];

  // ---- the face read from the photo: inside the quad, the demo print is what differs from the face's own colour ----
  // Returns where the print sits on the face (centre and extent in face units), how much of the largest print area
  // it covers, the edge strengths along the four sides, and whether the corners are on the photo.
  K.inspectFace = function (img, quad, opts) {
    const S = 900;
    const { W, H, d } = pixels(img, S);
    const q = quad.map(([x, y]) => [x * W, y * H]);
    const Hm = window.H_from(q);
    const n = 120;
    const lum = new Float32Array(n * n), col = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const [x, y] = window.H_apply(Hm, (i + 0.5) / n, (j + 0.5) / n);
      const xi = clamp(Math.round(x), 0, W - 1), yi = clamp(Math.round(y), 0, H - 1), k = (yi * W + xi) * 4;
      col.push([d[k], d[k + 1], d[k + 2]]);
      lum[j * n + i] = 0.2126 * d[k] + 0.7152 * d[k + 1] + 0.0722 * d[k + 2];
    }
    // face colour: median over the face's inner ring (0.08..0.92), where there is no print
    const med = [0, 1, 2].map((ch) => { const a = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const u = i / n, v = j / n; if (u < 0.08 || u > 0.92 || v < 0.08 || v > 0.92) continue; a.push(col[j * n + i][ch]); } a.sort((x, y) => x - y); return a[a.length >> 1]; });
    const dist = col.map((c) => Math.hypot(c[0] - med[0], c[1] - med[1], c[2] - med[2]));
    const inner = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const u = i / n, v = j / n; if (u > 0.08 && u < 0.92 && v > 0.08 && v < 0.92) inner.push(dist[j * n + i]); }
    inner.sort((a, b) => a - b);
    const spread = inner[inner.length >> 1];
    const T = Math.max(22, spread * 3.2 + 10);
    let cnt = 0, su = 0, sv = 0, u0 = 1, u1 = 0, v0 = 1, v1 = 0, inMax = 0;
    const [fw, fh] = opts.face, [mw, mh] = opts.max;
    const mu0 = (fw - mw) / 2 / fw, mv0 = (fh - mh) / 2 / fh;
    const us = [], vs = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n, v = (j + 0.5) / n;
      if (u < 0.07 || u > 0.93 || v < 0.07 || v > 0.93) continue;
      if (dist[j * n + i] <= T) continue;
      cnt++; su += u; sv += v; us.push(u); vs.push(v);
      if (u >= mu0 && u <= 1 - mu0 && v >= mv0 && v <= 1 - mv0) inMax++;
    }
    us.sort((a, b) => a - b); vs.sort((a, b) => a - b);
    const pct = (a, k) => (a.length ? a[Math.min(a.length - 1, Math.floor(a.length * k))] : null);
    // edge strength along each side: the step across the edge at the quad, compared with a step a little inside
    const lumAt = (x, y) => { const xi = clamp(Math.round(x), 0, W - 1), yi = clamp(Math.round(y), 0, H - 1), k = (yi * W + xi) * 4; return 0.2126 * d[k] + 0.7152 * d[k + 1] + 0.0722 * d[k + 2]; };
    const edges = [];
    const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
    for (let e = 0; e < 4; e++) {
      const P = q[e], Q = q[(e + 1) % 4];
      const len = Math.hypot(Q[0] - P[0], Q[1] - P[1]);
      let nx = -(Q[1] - P[1]) / len, ny = (Q[0] - P[0]) / len;
      if ((cx - (P[0] + Q[0]) / 2) * nx + (cy - (P[1] + Q[1]) / 2) * ny < 0) { nx = -nx; ny = -ny; }
      const g = [];
      for (let t = 0.15; t <= 0.85; t += 0.05) {
        const x = P[0] + (Q[0] - P[0]) * t, y = P[1] + (Q[1] - P[1]) * t;
        if (x < 3 || y < 3 || x > W - 4 || y > H - 4) continue;
        g.push(Math.abs(lumAt(x + 2 * nx, y + 2 * ny) - lumAt(x - 2 * nx, y - 2 * ny)));
      }
      g.sort((a, b) => a - b);
      edges.push(g.length ? Math.round(g[g.length >> 1]) : null);
    }
    const onPhoto = quad.map(([x, y]) => x >= -0.03 && x <= 1.03 && y >= -0.03 && y <= 1.03);
    return {
      share: cnt / (n * n * 0.86 * 0.86),
      centre: cnt ? [su / cnt, sv / cnt] : null,
      extent: cnt ? [pct(us, 0.03), pct(vs, 0.03), pct(us, 0.97), pct(vs, 0.97)] : null,
      inMax: cnt ? inMax / cnt : 0,
      edges, onPhoto, face: med, spread: Math.round(spread),
    };
  };

  // ---- the print's own shape, in face units, normalised to its bounding box: a 24 x 24 density grid. The same demo
  // print on another colour or size of the series gives nearly the same grid; turned half a turn it does not, which
  // is how a face carried on upside down is caught. ----
  K.printShape = function (img, quad, opts, debug) {
    const S = 900;
    const { W, H, c: cv } = pixels(img, S);
    // a light blur first: the board's own grain (linen, kraft fibres) is finer than any stroke of the print
    const bc = document.createElement("canvas"); bc.width = W; bc.height = H;
    const bg2 = bc.getContext("2d", { willReadFrequently: true });
    bg2.filter = "blur(1.2px)"; bg2.drawImage(cv, 0, 0); bg2.filter = "none";
    const d = bg2.getImageData(0, 0, W, H).data;
    const Hm = window.H_from(quad.map(([x, y]) => [x * W, y * H]));
    const n = 160, N = n * n, col = new Float32Array(N * 3);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const [x, y] = window.H_apply(Hm, (i + 0.5) / n, (j + 0.5) / n);
      const xi = clamp(Math.round(x), 0, W - 1), yi = clamp(Math.round(y), 0, H - 1), k = (yi * W + xi) * 4, p = j * n + i;
      col[p * 3] = d[k]; col[p * 3 + 1] = d[k + 1]; col[p * 3 + 2] = d[k + 2];
    }
    const inRing = (p) => { const u = (p % n) / n, v = ((p / n) | 0) / n; return u > 0.08 && u < 0.92 && v > 0.08 && v < 0.92; };
    // the local surface colour: a wide box mean that leaves out what already stands out (the light falls off across a
    // face, so one median colour for the whole face reads the far corner of a white lid as print)
    const boxMean = (w) => {
      const R = 14, out = new Float32Array(N * 3);
      const integ = new Float64Array((n + 1) * (n + 1) * 4);
      const I = (x, y, c) => integ[((y * (n + 1)) + x) * 4 + c];
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const p = y * n + x, base = (((y + 1) * (n + 1)) + x + 1) * 4;
        const vals = [col[p * 3] * w[p], col[p * 3 + 1] * w[p], col[p * 3 + 2] * w[p], w[p]];
        for (let c = 0; c < 4; c++) integ[base + c] = vals[c] + I(x, y + 1, c) + I(x + 1, y, c) - I(x, y, c);
      }
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const x0 = Math.max(0, x - R), x1 = Math.min(n, x + R + 1), y0 = Math.max(0, y - R), y1 = Math.min(n, y + R + 1);
        const sum = (c) => I(x1, y1, c) - I(x0, y1, c) - I(x1, y0, c) + I(x0, y0, c);
        const ww = Math.max(1e-6, sum(3));
        for (let c = 0; c < 3; c++) out[(y * n + x) * 3 + c] = sum(c) / ww;
      }
      return out;
    };
    let w = new Float32Array(N).fill(1);
    let bgc = boxMean(w);
    const dist = new Float32Array(N);
    const distOf = () => { for (let p = 0; p < N; p++) dist[p] = Math.hypot(col[p * 3] - bgc[p * 3], col[p * 3 + 1] - bgc[p * 3 + 1], col[p * 3 + 2] - bgc[p * 3 + 2]); };
    distOf();
    const ringVals = () => { const a = []; for (let p = 0; p < N; p++) if (inRing(p)) a.push(dist[p]); return a.sort((x, y) => x - y); };
    let rv = ringVals();
    for (let p = 0; p < N; p++) if (dist[p] > Math.max(12, rv[rv.length >> 1] * 3)) w[p] = 0;
    bgc = boxMean(w); distOf(); rv = ringVals();
    // threshold: Otsu on the distances, never below the surface's own spread
    const med = rv[rv.length >> 1], top = rv[Math.floor(rv.length * 0.995)] || 1;
    const bins = 64, hist = new Float64Array(bins);
    for (const v of rv) hist[Math.min(bins - 1, Math.floor((v / top) * bins))]++;
    let sum = 0; for (let i = 0; i < bins; i++) sum += i * hist[i];
    let wB = 0, sB = 0, best = 0, bt = 0;
    for (let i = 0; i < bins; i++) { wB += hist[i]; if (!wB) continue; const wF = rv.length - wB; if (!wF) break; sB += i * hist[i]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2; if (v > best) { best = v; bt = i; } }
    const T = Math.max(10, med * 3 + 4, ((bt + 1) / bins) * top);
    const pts = [];
    const mask = new Uint8Array(N);
    for (let p = 0; p < N; p++) if (inRing(p) && dist[p] > T) { mask[p] = 1; pts.push([((p % n) + 0.5) / n, (((p / n) | 0) + 0.5) / n]); }
    let dbg = null;
    if (debug) {
      const dc = document.createElement("canvas"); dc.width = n; dc.height = n;
      const dg = dc.getContext("2d"), id = dg.createImageData(n, n);
      for (let p = 0; p < N; p++) { const v = mask[p] ? 255 : Math.min(200, dist[p] * 4); id.data[p * 4] = v; id.data[p * 4 + 1] = mask[p] ? 230 : v; id.data[p * 4 + 2] = mask[p] ? 0 : v; id.data[p * 4 + 3] = 255; }
      dg.putImageData(id, 0, 0); dbg = dc.toDataURL("image/png");
    }
    // the continuous map: how far each part of the face stands out from its surroundings, 40 x 40 over the face,
    // scaled by its own top - the comparison below needs no threshold, so a faint print on grey board counts as
    // much as gold on black
    const C = 40, map = new Float32Array(C * C), cnt = new Float32Array(C * C);
    const cap = rv[Math.floor(rv.length * 0.995)] || 1;
    for (let p = 0; p < N; p++) { if (!inRing(p)) continue; const gx = Math.floor(((p % n) / n) * C), gy = Math.floor((((p / n) | 0) / n) * C); map[gy * C + gx] += Math.min(1, Math.max(0, dist[p] - med) / Math.max(1, cap - med)); cnt[gy * C + gx]++; }
    for (let k = 0; k < C * C; k++) map[k] = cnt[k] ? map[k] / cnt[k] : -1;
    if (pts.length < 40) return { count: pts.length, T, dbg, map: Array.from(map) };
    const us = pts.map((p) => p[0]).sort((a, b) => a - b), vs = pts.map((p) => p[1]).sort((a, b) => a - b);
    const q = (a, k) => a[Math.min(a.length - 1, Math.floor(a.length * k))];
    const box = [q(us, 0.02), q(vs, 0.02), q(us, 0.98), q(vs, 0.98)];
    const G = 16, grid = new Float32Array(G * G);
    for (const [u, v] of pts) {
      const gx = Math.floor(((u - box[0]) / Math.max(1e-3, box[2] - box[0])) * G), gy = Math.floor(((v - box[1]) / Math.max(1e-3, box[3] - box[1])) * G);
      if (gx >= 0 && gy >= 0 && gx < G && gy < G) grid[gy * G + gx]++;
    }
    // soften by one cell, so a print a cell off does not read as another print
    const soft = new Float32Array(G * G);
    for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) { let s = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < G && yy < G) s += grid[yy * G + xx] * (dx || dy ? 0.5 : 1); } soft[y * G + x] = s; }
    const [fw, fh] = opts.face;
    let mu = 0, mv = 0; for (const [u, v] of pts) { mu += u; mv += v; } mu /= pts.length; mv /= pts.length;
    let cuu = 0, cvv = 0, cuv = 0; for (const [u, v] of pts) { const a = (u - mu) * fw, b = (v - mv) * fh; cuu += a * a; cvv += b * b; cuv += a * b; }
    const fc = [0, 1, 2].map((c) => { const a = []; for (let p = 0; p < N; p++) if (inRing(p) && !mask[p]) a.push(col[p * 3 + c]); a.sort((x, y) => x - y); return a[a.length >> 1]; });
    return { count: pts.length, share: pts.length / rv.length, centre: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], mass: [mu, mv], box, grid: Array.from(soft), angle: (0.5 * Math.atan2(2 * cuv, cuu - cvv) * 180) / Math.PI, elong: Math.sqrt((cuu + 1e-6) / (cvv + 1e-6)), face: fc, T, dbg, map: Array.from(map) };
  };
  // the reference's map against a candidate's: the best correlation over scale (the print may take another share of
  // another size's face) and shift, as is and turned half a turn
  // ax, ay: the reference's face over the candidate's, per axis (mm), so a print of the same size and shape on a face
  // of another proportion lines up; sc is then the print's size against the reference's
  K.mapCorr = function (ref, cand, flip, ax = 1, ay = 1) {
    const C = 40;
    const at = (m, u, v) => { if (flip) { u = 1 - u; v = 1 - v; } const x = Math.floor(u * C), y = Math.floor(v * C); if (x < 0 || y < 0 || x >= C || y >= C) return -1; return m[y * C + x]; };
    const cells = [];
    for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) if (ref[y * C + x] >= 0) cells.push([(x + 0.5) / C, (y + 0.5) / C, ref[y * C + x]]);
    const corrAt = (sc, du, dv) => {
      let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
      for (const [u, v, a] of cells) {
        const b = at(cand, (u - 0.5) * sc * ax + 0.5 + du, (v - 0.5) * sc * ay + 0.5 + dv);
        if (b < 0) continue;
        n++; sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
      }
      if (n < cells.length * 0.5) return -1;
      const cov = sab / n - (sa / n) * (sb / n), va = saa / n - (sa / n) ** 2, vb = sbb / n - (sb / n) ** 2;
      return cov / Math.sqrt(va * vb + 1e-12);
    };
    let best = { c: -1, sc: 1, du: 0, dv: 0 };
    for (let sc = 0.45; sc <= 1.81; sc += 0.05) for (let du = -0.1; du <= 0.101; du += 0.025) for (let dv = -0.1; dv <= 0.101; dv += 0.025) {
      const c = corrAt(sc, du, dv); if (c > best.c) best = { c, sc, du, dv };
    }
    // a finer look round the best
    const b0 = { ...best };
    for (let sc = b0.sc - 0.04; sc <= b0.sc + 0.041; sc += 0.02) for (let du = b0.du - 0.02; du <= b0.du + 0.021; du += 0.01) for (let dv = b0.dv - 0.02; dv <= b0.dv + 0.021; dv += 0.01) {
      const c = corrAt(sc, du, dv); if (c > best.c) best = { c, sc, du, dv };
    }
    return best;
  };
  K.shapeCorr = function (a, b, flip) {
    const G = Math.round(Math.sqrt(a.length)), n = G * G;
    const B = flip ? b.map((_, i) => b[n - 1 - i]) : b;
    let ma = 0, mb = 0; for (let i = 0; i < n; i++) { ma += a[i]; mb += B[i]; } ma /= n; mb /= n;
    let sab = 0, saa = 0, sbb = 0; for (let i = 0; i < n; i++) { const x = a[i] - ma, y = B[i] - mb; sab += x * y; saa += x * x; sbb += y * y; }
    return sab / Math.sqrt(saa * sbb + 1e-9);
  };

  // ---- the convex hull of a silhouette (in units of the photo's longer side), and the corners it shares with the
  // face: a face corner that is a corner of the product's outline (the far corners of a lid seen from above) is found
  // again in another photo as the outline's extreme point in the same direction. ----
  K.hull = function (s) {
    const M = Math.max(s.W, s.H), pts = [];
    for (let y = 0; y < s.H; y++) {
      let a = -1, b = -1;
      for (let x = 0; x < s.W; x++) if (s.m[y * s.W + x]) { if (a < 0) a = x; b = x; }
      if (a >= 0) { pts.push([a / M, (y + 0.5) / M], [(b + 1) / M, (y + 0.5) / M]); }
    }
    pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    const v = lo.slice(0, -1).concat(up.slice(0, -1));
    let a2 = 0; for (let i = 0; i < v.length; i++) { const p = v[i], q = v[(i + 1) % v.length]; a2 += p[0] * q[1] - q[0] * p[1]; }
    // solidity: how much of its hull the outline fills. A closed box fills it; a lid lifted off an open box does not
    const solidity = (s.area * (s.W / M) * (s.H / M)) / Math.max(1e-6, Math.abs(a2) / 2);
    return { M, sx: s.W / M, sy: s.H / M, v, solidity };
  };
  const support = (h, th) => { const dx = Math.cos(th), dy = Math.sin(th); let best = -1e9, bp = null; for (const p of h.v) { const t = p[0] * dx + p[1] * dy; if (t > best) { best = t; bp = p; } } return { t: best, p: bp }; };
  // the directions in which a face corner is the outline's extreme point: the middle of that arc, or null
  K.cornerDirection = function (h, c) {
    const gaps = [];
    for (let k = 0; k < 360; k++) { const th = (k * Math.PI) / 180; const s = support(h, th); gaps.push(s.t - (c[0] * Math.cos(th) + c[1] * Math.sin(th))); }
    const min = Math.min(...gaps);
    if (min > 0.02) return null;
    // the directions in which the corner is (nearly) the extreme point; a corner beyond the outline (a bevelled lid
    // edge, a photo that cuts the box) is extreme over a wide arc, and its middle is still the corner's direction
    const ok = gaps.map((g) => g <= Math.max(min, 0) + 0.006);
    // the arc may wrap round 0
    let sx = 0, sy = 0, cnt = 0;
    ok.forEach((f, k) => { if (f) { sx += Math.cos((k * Math.PI) / 180); sy += Math.sin((k * Math.PI) / 180); cnt++; } });
    if (cnt > 150) return null; // extreme in half the directions: not a corner
    const th = Math.atan2(sy, sx);
    // a face corner sits on the outline; a measured corner a little beyond it is the bevel of the lid's edge, carried
    // as it is, but one far beyond it is a measurement that followed a faint edge out, and is not carried
    const sp = support(h, th).p, off = [c[0] - sp[0], c[1] - sp[1]];
    const len = Math.hypot(off[0], off[1]);
    return { th, span: cnt, offset: len > 0.006 ? [0, 0] : off, beyond: +len.toFixed(4) };
  };
  // least squares affine from point pairs (>= 3)
  K.fitAffine = function (src, dst) {
    const n = src.length;
    const ata = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], bx = [0, 0, 0], by = [0, 0, 0];
    for (let i = 0; i < n; i++) { const r = [src[i][0], src[i][1], 1]; for (let a = 0; a < 3; a++) { for (let b = 0; b < 3; b++) ata[a][b] += r[a] * r[b]; bx[a] += r[a] * dst[i][0]; by[a] += r[a] * dst[i][1]; } }
    const solve = (A, b) => { const m = A.map((r, i) => [...r, b[i]]); for (let i = 0; i < 3; i++) { let p = i; for (let k = i + 1; k < 3; k++) if (Math.abs(m[k][i]) > Math.abs(m[p][i])) p = k; [m[i], m[p]] = [m[p], m[i]]; for (let k = 0; k < 3; k++) if (k !== i) { const f = m[k][i] / m[i][i]; for (let j = i; j < 4; j++) m[k][j] -= f * m[i][j]; } } return m.map((r, i) => r[3] / r[i]); };
    const X = solve(ata, bx), Y = solve(ata, by);
    return [X[0], X[1], X[2], Y[0], Y[1], Y[2]];
  };

  // ---- one family run: the reference measured once ----
  K.setReference = async function (ref) {
    const img = await K.load(ref.src);
    const sil = K.silhouette(img);
    const hull = K.hull(sil);
    const M = hull.M;
    // corners in hull units (photo fractions -> longer-side units)
    const cq = ref.quad.map(([x, y]) => [x * hull.sx, y * hull.sy]);
    const dirs = cq.map((c) => K.cornerDirection(hull, c));
    const shape = K.printShape(img, ref.quad, ref, true);
    K.ref = { ...ref, sil, hull, dirs, shape, M };
    // how alike the print is to itself turned half a turn: a nearly symmetric print cannot tell a turned face
    shape.selfFlip = shape.map ? K.mapCorr(shape.map, shape.map, true).c : null;
    return { dirs: dirs.map((d) => d && { th: Math.round((d.th * 180) / Math.PI), span: d.span, beyond: d.beyond }), shape: { ...shape, grid: undefined }, sil: { area: sil.area, bbox: sil.bbox, touches: sil.touches } };
  };

  // how alike a gallery photo's outline is to the reference's
  K.match = async function (src) {
    const img = await K.load(src);
    const sil = K.silhouette(img);
    const al = K.align(K.ref.sil, sil);
    return { iou: al.iou, A: al.A, area: sil.area, touches: sil.touches };
  };

  // the reference face carried onto a photo, refined, and read
  K.transfer = async function (src, opts) {
    const ref = K.ref;
    const img = await K.load(src);
    const sil = K.silhouette(img);
    const hull = K.hull(sil);
    const al = K.align(ref.sil, sil);
    const Ainv = K.invertAffine(al.A); // reference -> candidate, in photo fractions
    const byAffine = ref.quad.map((c) => K.applyAffine(Ainv, c));
    // corners that are corners of the outline: found again as extreme points
    const scale = Math.sqrt(Math.abs(Ainv[0] * Ainv[4] - Ainv[1] * Ainv[3]));
    const pairs = [], hullQuad = [null, null, null, null];
    ref.dirs.forEach((dd, i) => {
      if (!dd) return;
      const s = support(hull, dd.th), sr = support(ref.hull, dd.th);
      const c = [s.p[0] + dd.offset[0] * scale, s.p[1] + dd.offset[1] * scale];
      hullQuad[i] = [c[0] / hull.sx, c[1] / hull.sy];
      pairs.push([[(sr.p[0] + dd.offset[0]) / ref.hull.sx, (sr.p[1] + dd.offset[1]) / ref.hull.sy], hullQuad[i]]);
    });
    let rough = byAffine, method = "affine";
    if (pairs.length >= 3) {
      const A = K.fitAffine(pairs.map((p) => p[0]), pairs.map((p) => p[1]));
      rough = ref.quad.map((c, i) => hullQuad[i] || K.applyAffine(A, c));
      method = `outline ${pairs.length}`;
    }
    const agree = Math.max(...rough.map((c, i) => Math.hypot(c[0] - byAffine[i][0], c[1] - byAffine[i][1])));
    const m = await K.measureFace(src, img, rough, opts);
    return { ...m, method, iou: al.iou, agree, outline: hullQuad.map((c) => !!c && pairs.length >= 3), solidity: hull.solidity, refSolidity: ref.hull.solidity, touches: sil.touches, refTouches: ref.sil.touches };
  };

  // rough corners (fractions of the photo) -> the face refined and read: the strongest step across each edge, three
  // times (wide, then narrow), then the demo print on the face against the reference's (K.ref, when set)
  K.measureFace = async function (src, img, rough, opts) {
    img = img || (await K.load(src));
    const ro = { face: opts.face, max: opts.max, collinear: true, baseline: opts.baseline || 3 };
    const r1 = await window.refine(src, rough.map(([x, y]) => [x * 100, y * 100]), { ...ro, search: opts.search || 3 });
    const r1b = await window.refine(src, r1.quad.map(([x, y]) => [x * 100, y * 100]), { ...ro, search: 1.5 });
    const r2 = await window.refine(src, r1b.quad.map(([x, y]) => [x * 100, y * 100]), { ...ro, search: 1 });
    const quad = r2.quad;
    const moved = Math.max(...quad.map((c, i) => Math.hypot(c[0] - rough[i][0], c[1] - rough[i][1])));
    const settle = Math.max(...quad.map((c, i) => Math.hypot(c[0] - r1b.quad[i][0], c[1] - r1b.quad[i][1])));
    const shape = K.printShape(img, quad, opts, opts.debug);
    const refMap = K.ref && K.ref.shape && K.ref.shape.map;
    const ax = K.ref ? K.ref.face[0] / opts.face[0] : 1, ay = K.ref ? K.ref.face[1] / opts.face[1] : 1;
    const mc = refMap && shape.map ? K.mapCorr(refMap, shape.map, false, ax, ay) : null;
    const mf = refMap && shape.map ? K.mapCorr(refMap, shape.map, true, ax, ay) : null;
    const insp = K.inspectFace(img, quad, opts);
    return {
      quad, rough, moved, settle, iou: 1,
      edges: r2.report.map((e) => ({ s: e.strength, kept: !!e.kept, weak: !!e.weak })),
      print: { share: shape.count >= 40 ? shape.share : 0, centre: shape.centre, box: shape.box, selfFlip: K.ref && K.ref.shape ? K.ref.shape.selfFlip : null, corr: mc ? mc.c : null, corrFlip: mf ? mf.c : null, scale: mc && mc.sc, shift: mc && [mc.du, mc.dv] },
      dbg: shape.dbg, printFace: shape.face, face: insp.face, onPhoto: insp.onPhoto,
    };
  };

  // ---- review: the photo with the face grid and the largest print area (yellow) ----
  K.review = async function (src, quad, opts) {
    const img = await K.load(src);
    const S = opts.size || 700;
    const { W, H, c, g } = pixels(img, S);
    const q = quad.map(([x, y]) => [x * W, y * H]);
    const Hm = window.H_from(q);
    g.strokeStyle = "rgba(0,229,255,0.85)"; g.lineWidth = 1.2;
    for (let i = 0; i <= 8; i++) {
      g.beginPath(); for (let j = 0; j <= 20; j++) { const p = window.H_apply(Hm, i / 8, j / 20); j ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); } g.stroke();
      g.beginPath(); for (let j = 0; j <= 20; j++) { const p = window.H_apply(Hm, j / 20, i / 8); j ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); } g.stroke();
    }
    const [fw, fh] = opts.face, [mw, mh] = opts.max;
    const u0 = (fw - mw) / 2 / fw, v0 = (fh - mh) / 2 / fh, u1 = 1 - u0, v1 = 1 - v0;
    g.strokeStyle = "#ffe600"; g.lineWidth = 3; g.beginPath();
    [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].forEach(([u, v], i) => { const p = window.H_apply(Hm, u, v); i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }); g.closePath(); g.stroke();
    g.fillStyle = "#ff0060"; g.font = "bold 13px Arial";
    q.forEach((p, i) => { g.fillRect(p[0] - 4, p[1] - 4, 8, 8); g.fillText(String(i), p[0] + 6, p[1] - 6); });
    // the first edge (the one the print's letters face) in red
    g.strokeStyle = "#ff0060"; g.lineWidth = 3; g.beginPath(); g.moveTo(q[0][0], q[0][1]); g.lineTo(q[1][0], q[1][1]); g.stroke();
    const status = opts.status || "";
    g.fillStyle = status === "ok" ? "#0a8a2a" : status === "doubtful" ? "#c98a1b" : status === "failed" ? "#c0141b" : "#333";
    g.fillRect(0, H - 40, W, 40);
    g.fillStyle = "#fff"; g.font = "bold 14px Arial"; g.fillText(`${opts.title || ""}  ${status}`, 6, H - 23);
    g.font = "12px Arial"; g.fillText((opts.note || "").slice(0, 110), 6, H - 7);
    return c.toDataURL("image/jpeg", 0.88);
  };

  // ---- the 5 % grid, for reading rough corners by eye ----
  K.grid = async function (src) {
    const img = await K.load(src);
    const { W, H, c, g } = pixels(img, 1000);
    g.font = "10px Arial";
    for (let k = 0; k <= 20; k++) {
      const x = (k / 20) * W, y = (k / 20) * H;
      g.strokeStyle = k % 2 ? "rgba(255,0,96,0.35)" : "rgba(255,0,96,0.75)"; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke();
      g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
      if (k % 2 === 0) { g.fillStyle = "#ff0060"; g.fillText(String(k * 5), x + 2, 10); g.fillText(String(k * 5), 2, y - 2); }
    }
    return c.toDataURL("image/png");
  };
})();
