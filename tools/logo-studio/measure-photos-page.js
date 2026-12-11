(function () {
  function homography(q) {
    // unit square (0,0),(1,0),(1,1),(0,1) -> q[0..3]
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
    const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
    const den = dx1 * dy2 - dx2 * dy1;
    const g = (dx3 * dy2 - dx2 * dy3) / den, h = (dx1 * dy3 - dx3 * dy1) / den;
    return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
  }
  const apply = (H, u, v) => { const w = H[6] * u + H[7] * v + H[8]; return [(H[0] * u + H[1] * v + H[2]) / w, (H[3] * u + H[4] * v + H[5]) / w]; };
  window.H_apply = apply; window.H_from = homography;
  window.refine = async function (src, rough, opts) {
    const img = new Image(); img.src = src; await img.decode();
    const S = 900, k = S / Math.max(img.naturalWidth, img.naturalHeight);
    const W = Math.round(img.naturalWidth * k), H = Math.round(img.naturalHeight * k);
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.filter = "blur(1.4px)"; g.drawImage(img, 0, 0, W, H); g.filter = "none";
    const d = g.getImageData(0, 0, W, H).data;
    const L = new Float32Array(W * H); for (let i = 0; i < W * H; i++) L[i] = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2];
    const at = (x, y) => { x = Math.max(1, Math.min(W - 2, x)); y = Math.max(1, Math.min(H - 2, y)); const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi; const v = (a, b) => L[b * W + a]; return v(xi, yi) * (1 - fx) * (1 - fy) + v(xi + 1, yi) * fx * (1 - fy) + v(xi, yi + 1) * (1 - fx) * fy + v(xi + 1, yi + 1) * fx * fy; };
    const q = rough.map(([x, y]) => [(x / 100) * W, (y / 100) * H]);
    const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
    const lines = [], report = [];
    for (let e = 0; e < 4; e++) {
      const P = q[e], Q = q[(e + 1) % 4];
      const len = Math.hypot(Q[0] - P[0], Q[1] - P[1]), ux = (Q[0] - P[0]) / len, uy = (Q[1] - P[1]) / len;
      let nx = -uy, ny = ux;
      if ((cx - (P[0] + Q[0]) / 2) * nx + (cy - (P[1] + Q[1]) / 2) * ny < 0) { nx = -nx; ny = -ny; } // n points inwards
      const R = (opts.search || 2.5) / 100 * S, B = opts.baseline || 1;
      const pts = []; const gs = [];
      for (let t = 0.12; t <= 0.88; t += 0.02) {
        const px = P[0] + (Q[0] - P[0]) * t, py = P[1] + (Q[1] - P[1]) * t;
        let best = -1, bs = 0;
        for (let s = -R; s <= R; s += 0.5) {
          const x = px + nx * s, y = py + ny * s;
          // the step across the edge; opts.baseline > 1 averages a few px either side, which finds a soft fold (a lid's
          // top against its own side, both black) that a one-pixel step loses in the board's grain
          let gv;
          if (B <= 1) gv = Math.abs(at(x + nx, y + ny) - at(x - nx, y - ny));
          else { let a = 0, b = 0; for (let k = 1; k <= B; k++) { a += at(x + nx * k, y + ny * k); b += at(x - nx * k, y - ny * k); } gv = Math.abs(a - b) / B; }
          if (gv > best) { best = gv; bs = s; }
        }
        if (px < 2 || py < 2 || px > W - 3 || py > H - 3) continue;
        pts.push([px + nx * bs, py + ny * bs]); gs.push(best);
      }
      gs.sort((a, b) => a - b);
      const med = gs[gs.length >> 1] || 0;
      const fit = (P2) => { const n = P2.length, mx = P2.reduce((s, p) => s + p[0], 0) / n, my = P2.reduce((s, p) => s + p[1], 0) / n; let sxx = 0, sxy = 0, syy = 0; for (const [x, y] of P2) { sxx += (x - mx) ** 2; sxy += (x - mx) * (y - my); syy += (y - my) ** 2; } const th = 0.5 * Math.atan2(2 * sxy, sxx - syy); return { mx, my, dx: Math.cos(th), dy: Math.sin(th) }; };
      const dist = (l, [x, y]) => Math.abs((x - l.mx) * l.dy - (y - l.my) * l.dx);
      let line = null;
      // an edge is taken when its step is clear (median above minStrength, 5 by default), or - with opts.collinear -
      // when a fainter step (white on white) still lines up: most points within 1.6 px of one line
      let l0 = null, inl0 = [];
      if (pts.length >= 8) {
        l0 = fit(pts); inl0 = pts.filter((p) => dist(l0, p) < 3); if (inl0.length >= 6) l0 = fit(inl0);
        inl0 = pts.filter((p) => dist(l0, p) < 1.6); if (inl0.length >= 6) l0 = fit(inl0);
      }
      const minS = opts.minStrength ?? 5;
      const weakOk = opts.collinear && l0 && med > 1.5 && inl0.length >= Math.max(8, pts.length * (opts.collinear === true ? 0.7 : opts.collinear));
      if (l0 && (med > minS || weakOk)) {
        line = l0; report.push({ edge: e, strength: Math.round(med), used: inl0.length, of: pts.length, ...(med > minS ? {} : { weak: true }) });
      } else {
        line = { mx: P[0], my: P[1], dx: ux, dy: uy }; report.push({ edge: e, strength: Math.round(med), kept: "rough" });
      }
      lines.push(line);
    }
    const X = (a, b) => { const det = a.dx * b.dy - a.dy * b.dx; const t = ((b.mx - a.mx) * b.dy - (b.my - a.my) * b.dx) / det; return [a.mx + a.dx * t, a.my + a.dy * t]; };
    // corner i is where edge i-1 meets edge i
    const quad = [0, 1, 2, 3].map((i) => X(lines[(i + 3) % 4], lines[i]));
    // overlay: refined quad, a grid on the face, the module's largest print area in yellow
    g.drawImage(img, 0, 0, W, H);
    const Hm = homography(quad);
    g.strokeStyle = "rgba(0,229,255,0.9)"; g.lineWidth = 1.5;
    for (let i = 0; i <= 8; i++) {
      g.beginPath(); for (let j = 0; j <= 20; j++) { const p = apply(Hm, i / 8, j / 20); j ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); } g.stroke();
      g.beginPath(); for (let j = 0; j <= 20; j++) { const p = apply(Hm, j / 20, i / 8); j ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); } g.stroke();
    }
    if (opts.face && opts.max) {
      const [fw, fh] = opts.face, [mw, mh] = opts.max;
      const u0 = (fw - mw) / 2 / fw, v0 = (fh - mh) / 2 / fh, u1 = 1 - u0, v1 = 1 - v0;
      g.strokeStyle = "#ffe600"; g.lineWidth = 3; g.beginPath();
      [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].forEach(([u, v], i) => { const p = apply(Hm, u, v); i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }); g.closePath(); g.stroke();
    }
    g.fillStyle = "#ff0060"; quad.forEach((p, i) => { g.fillRect(p[0] - 4, p[1] - 4, 8, 8); g.fillText(String(i), p[0] + 6, p[1] - 6); });
    return { quad: quad.map(([x, y]) => [+(x / W).toFixed(4), +(y / H).toFixed(4)]), report, overlay: c.toDataURL("image/jpeg", 0.85) };
  };
})();
