// Logo studio - the stage: a product photo with the customer's logo pressed into it, in foil.
// DOM and CSS only (no WebGL): the cleaned photo is a canvas; the print is a stack of layers, each clipped by the logo
// (CSS mask), laid onto the face with one matrix3d. The light that sweeps across the foil is a moving gradient, so the
// animation costs the GPU a composite, not the CPU a repaint.
import { cleanPhoto, printQuad, matrix3d, surfaceUnder, foilTones, homography, project } from "./photo-engine.js";

const UNIT = 10; // design px per mm inside the print plane

function el(tag, cls, style) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (style) Object.assign(n.style, style);
  return n;
}

export function createStage(host, { base }) {
  host.classList.add("ps");
  const frame = el("div", "ps-frame");
  const photo = el("canvas", "ps-photo");
  const plane = el("div", "ps-plane");
  const die = el("div", "ps-die");
  die.append(el("i"), el("b"));
  const flash = el("div", "ps-flash");
  const sparks = el("canvas", "ps-sparks");
  frame.append(photo, plane, die, flash, sparks);
  host.append(frame);
  const state = { entry: null, clean: null, print: null, layers: null, light: [0.3, 0.2], token: 0 };

  function maskCss(url) { return { maskImage: `url(${url})`, WebkitMaskImage: `url(${url})`, maskSize: "100% 100%", WebkitMaskSize: "100% 100%", maskRepeat: "no-repeat", WebkitMaskRepeat: "no-repeat" }; }

  // the photo fills the frame the way object-fit: contain would; the frame keeps its aspect
  function layout() {
    if (!state.clean) return;
    const { W, H } = state.clean;
    const fw = frame.clientWidth, fh = frame.clientHeight;
    const k = Math.min(fw / W, fh / H);
    const w = W * k, h = H * k, x = (fw - w) / 2, y = (fh - h) / 2;
    Object.assign(photo.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    state.view = { k, x, y };
    placePrint();
  }

  function placePrint() {
    const p = state.print, e = state.entry, c = state.clean;
    if (!p || !e || !c || !state.view) { plane.style.display = "none"; return; }
    const { k, x, y } = state.view;
    const quad = printQuad(e, c.W, c.H, p.size, p.offset).map(([qx, qy]) => [x + qx * k, y + qy * k]);
    const w = p.size[0] * UNIT, h = p.size[1] * UNIT;
    Object.assign(plane.style, { display: "block", width: `${w}px`, height: `${h}px`, transform: matrix3d(quad, w, h) });
    Object.assign(die.style, { width: `${w}px`, height: `${h}px` });
    state.quad = quad;
    state.planeSize = [w, h];
  }

  // the layers of one print: shadow and highlight of the pressed edge, the foil, the surface's light over it,
  // a sweeping glint
  function buildLayers() {
    const p = state.print, c = state.clean, e = state.entry;
    plane.replaceChildren();
    if (!p || !c) return;
    const url = p.maskUrl;
    const draw = p.foil.draw;
    const tones = foilTones(draw, c.demo);
    const sur = surfaceUnder(c, e, p.size, p.offset);
    const surUrl = sur.colour.toDataURL("image/jpeg", 0.9), lightUrl = sur.light.toDataURL("image/png");
    const fill = (extra) => Object.assign(el("div", "ps-layer"), {}), L = [];
    const mk = (cls, style) => { const n = el("div", `ps-layer ${cls}`, { ...maskCss(url), ...style }); plane.append(n); L.push(n); return n; };
    const off = Math.max(1.2, UNIT * 0.08);
    // pressed in: a shade on the side away from the light and a catch of light on the other
    mk("ps-press-dark", { background: "rgba(0,0,0,0.55)", transform: `translate(${off}px, ${off}px)`, filter: "blur(0.6px)" });
    mk("ps-press-light", { background: "rgba(255,255,255,0.18)", transform: `translate(${-off}px, ${-off}px)`, filter: "blur(0.6px)" });
    if (draw.finish === "deboss") {
      // blind print: the board itself, a little darker where it is pressed
      mk("ps-surface", { backgroundImage: `url(${surUrl})`, backgroundSize: "100% 100%", filter: "brightness(0.82) contrast(1.05)" });
    } else if (draw.finish === "clear") {
      mk("ps-surface", { backgroundImage: `url(${surUrl})`, backgroundSize: "100% 100%", filter: "brightness(0.9) saturate(0.9)" });
      mk("ps-glaze", { background: "linear-gradient(115deg, rgba(255,255,255,0) 35%, rgba(255,255,255,0.35) 48%, rgba(255,255,255,0) 60%)", backgroundSize: "300% 100%" });
    } else {
      const [t0, t1, t2] = tones;
      const metal = draw.finish === "metallic";
      const gloss = draw.finish === "gloss";
      // the foil: for metal, bands of reflection across the print; for gloss, a dark mirror; for matt, pigment
      const bg = metal
        ? `linear-gradient(100deg, ${t0} 0%, ${t1} 18%, ${t2} 30%, ${t1} 42%, ${t0} 55%, ${t1} 68%, ${t2} 80%, ${t1} 92%, ${t0} 100%)`
        : gloss ? `linear-gradient(100deg, ${t0} 0%, ${t1} 40%, ${t0} 60%, ${t1} 100%)` : t1;
      mk("ps-foil", { background: bg, backgroundSize: metal ? "260% 100%" : "100% 100%" });
      // the surface's own light and grain, carried into the foil
      mk("ps-light", { backgroundImage: `url(${lightUrl})`, backgroundSize: "100% 100%", mixBlendMode: metal ? "overlay" : "soft-light", opacity: metal ? 0.85 : 0.9 });
      if (!metal && !gloss) mk("ps-grain", { backgroundImage: `url(${surUrl})`, backgroundSize: "100% 100%", mixBlendMode: "luminosity", opacity: 0.12 });
      // the glint: a narrow band of light that moves with the light
      mk("ps-glint", {
        background: metal || gloss ? "linear-gradient(105deg, rgba(255,255,255,0) 40%, rgba(255,250,235,0.95) 50%, rgba(255,255,255,0) 60%)" : "linear-gradient(105deg, rgba(255,255,255,0) 40%, rgba(255,255,255,0.18) 50%, rgba(255,255,255,0) 60%)",
        backgroundSize: "300% 100%", mixBlendMode: metal || gloss ? "screen" : "soft-light", opacity: metal ? 0.75 : gloss ? 0.6 : 1,
      });
    }
    state.layers = L;
    setLight(state.light[0], state.light[1]);
  }

  // light position: x, y in -1..1 over the stage; moves the metal bands and the glint
  function setLight(x, y) {
    state.light = [x, y];
    if (!state.layers) return;
    for (const n of state.layers) {
      if (n.classList.contains("ps-glint") || n.classList.contains("ps-glaze")) n.style.backgroundPosition = `${50 - x * 60}% 50%`;
      if (n.classList.contains("ps-foil")) n.style.backgroundPosition = `${50 + x * 35 + y * 15}% 50%`;
    }
  }

  async function setPhoto(entry) {
    const token = ++state.token;
    state.entry = entry;
    host.classList.add("is-loading");
    const clean = await cleanPhoto(base, entry, entry.w || 1400);
    if (token !== state.token) return false;
    state.clean = clean;
    photo.width = clean.W; photo.height = clean.H;
    photo.getContext("2d").drawImage(clean.canvas, 0, 0);
    host.classList.remove("is-loading");
    layout();
    buildLayers();
    return true;
  }

  function setPrint(print) {
    state.print = print;
    placePrint();
    buildLayers();
  }

  // a hot die comes down on the face, the foil appears where it pressed, the die lifts
  function stamp({ quick = false } = {}) {
    if (!state.quad || !state.print) return;
    const [w, h] = state.planeSize;
    const t = quick ? 0.6 : 1;
    die.style.transform = plane.style.transform;
    die.style.setProperty("--mask", `url(${state.print.maskUrl})`);
    host.classList.remove("is-stamping"); void host.offsetWidth; host.classList.add("is-stamping");
    host.style.setProperty("--stamp-ms", `${Math.round(1500 * t)}ms`);
    // sparks where it touched
    const fx = sparks.getContext("2d");
    sparks.width = frame.clientWidth; sparks.height = frame.clientHeight;
    const cx = state.quad.reduce((s, p) => s + p[0], 0) / 4, cy = state.quad.reduce((s, p) => s + p[1], 0) / 4;
    const span = Math.hypot(state.quad[1][0] - state.quad[0][0], state.quad[1][1] - state.quad[0][1]);
    const parts = Array.from({ length: quick ? 40 : 90 }, () => {
      const a = Math.random() * Math.PI * 2, s = (0.4 + Math.random()) * span * 0.012;
      return { x: cx + (Math.random() - 0.5) * span * 0.8, y: cy + (Math.random() - 0.5) * span * 0.25, vx: Math.cos(a) * s, vy: Math.sin(a) * s - span * 0.006, life: 1, r: 0.6 + Math.random() * 1.6 };
    });
    const start = performance.now() + 520 * t;
    const tick = (now) => {
      if (now < start) { requestAnimationFrame(tick); return; }
      fx.clearRect(0, 0, sparks.width, sparks.height);
      let alive = 0;
      for (const p of parts) {
        if (p.life <= 0) continue;
        alive++;
        p.x += p.vx; p.y += p.vy; p.vy += span * 0.0006; p.life -= 0.018;
        fx.globalAlpha = Math.max(0, p.life);
        fx.fillStyle = p.life > 0.6 ? "#fff6d8" : "#e7b84a";
        fx.beginPath(); fx.arc(p.x, p.y, p.r, 0, Math.PI * 2); fx.fill();
      }
      if (alive) requestAnimationFrame(tick); else fx.clearRect(0, 0, sparks.width, sparks.height);
    };
    requestAnimationFrame(tick);
    // the light sweeps once the die has gone
    setTimeout(() => sweep(), 1000 * t);
  }

  let sweepRaf = 0;
  function sweep() {
    cancelAnimationFrame(sweepRaf);
    const t0 = performance.now();
    const run = (now) => {
      const k = Math.min(1, (now - t0) / 1400);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      setLight(-1.1 + 2.2 * e, 0.1);
      if (k < 1) sweepRaf = requestAnimationFrame(run);
    };
    sweepRaf = requestAnimationFrame(run);
  }

  frame.addEventListener("pointermove", (ev) => {
    if (ev.pointerType !== "mouse") return;
    const r = frame.getBoundingClientRect();
    setLight(((ev.clientX - r.left) / r.width) * 2 - 1, ((ev.clientY - r.top) / r.height) * 2 - 1);
  });
  new ResizeObserver(layout).observe(frame);

  // "save image": the cleaned photo with the print drawn into it - the foil rendered flat (its colours, the surface's
  // light over it) and warped onto the face through the same homography, triangle by triangle
  async function composite() {
    const c = state.clean, p = state.print, e = state.entry;
    if (!c) return null;
    const out = document.createElement("canvas"); out.width = c.W; out.height = c.H;
    const g = out.getContext("2d");
    g.drawImage(c.canvas, 0, 0);
    if (!p) return out;
    const mask = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = p.maskUrl; });
    const w = Math.max(64, Math.round(p.size[0] * 24)), h = Math.max(16, Math.round(p.size[1] * 24));
    const flat = document.createElement("canvas"); flat.width = w; flat.height = h;
    const f = flat.getContext("2d");
    const draw = p.foil.draw, tones = foilTones(draw, c.demo);
    if (tones) {
      const gr = f.createLinearGradient(0, 0, w, h * 0.2);
      if (draw.finish === "metallic") [[0, 0], [0.18, 1], [0.3, 2], [0.42, 1], [0.55, 0], [0.68, 1], [0.8, 2], [0.92, 1], [1, 0]].forEach(([o, k]) => gr.addColorStop(o, tones[k]));
      else { gr.addColorStop(0, tones[0]); gr.addColorStop(0.5, tones[1]); gr.addColorStop(1, tones[0]); }
      f.fillStyle = gr;
      f.fillRect(0, 0, w, h);
      const sur = surfaceUnder(c, e, p.size, p.offset, 240);
      f.globalCompositeOperation = draw.finish === "metallic" ? "overlay" : "soft-light";
      f.globalAlpha = 0.8;
      f.drawImage(sur.light, 0, 0, w, h);
      f.globalAlpha = 1;
    } else {
      const sur = surfaceUnder(c, e, p.size, p.offset, 240);
      f.filter = draw.finish === "deboss" ? "brightness(0.82)" : "brightness(0.9)";
      f.drawImage(sur.colour, 0, 0, w, h);
      f.filter = "none";
    }
    f.globalCompositeOperation = "destination-in";
    f.drawImage(mask, 0, 0, w, h);
    // warp: a 16 x 16 grid of affine triangles
    const quad = printQuad(e, c.W, c.H, p.size, p.offset);
    const Hm = homography(quad);
    const N = 16;
    const tri = (s0, s1, s2, d0, d1, d2) => {
      g.save();
      g.beginPath(); g.moveTo(d0[0], d0[1]); g.lineTo(d1[0], d1[1]); g.lineTo(d2[0], d2[1]); g.closePath();
      // grow the clip a hair so neighbouring triangles leave no seam
      g.clip();
      const den = s0[0] * (s1[1] - s2[1]) + s1[0] * (s2[1] - s0[1]) + s2[0] * (s0[1] - s1[1]);
      const a = (d0[0] * (s1[1] - s2[1]) + d1[0] * (s2[1] - s0[1]) + d2[0] * (s0[1] - s1[1])) / den;
      const b = (d0[1] * (s1[1] - s2[1]) + d1[1] * (s2[1] - s0[1]) + d2[1] * (s0[1] - s1[1])) / den;
      const cc = (d0[0] * (s2[0] - s1[0]) + d1[0] * (s0[0] - s2[0]) + d2[0] * (s1[0] - s0[0])) / den;
      const dd = (d0[1] * (s2[0] - s1[0]) + d1[1] * (s0[0] - s2[0]) + d2[1] * (s1[0] - s0[0])) / den;
      const ee = (d0[0] * (s1[0] * s2[1] - s2[0] * s1[1]) + d1[0] * (s2[0] * s0[1] - s0[0] * s2[1]) + d2[0] * (s0[0] * s1[1] - s1[0] * s0[1])) / den;
      const ff = (d0[1] * (s1[0] * s2[1] - s2[0] * s1[1]) + d1[1] * (s2[0] * s0[1] - s0[0] * s2[1]) + d2[1] * (s0[0] * s1[1] - s1[0] * s0[1])) / den;
      g.setTransform(a, b, cc, dd, ee, ff);
      g.drawImage(flat, 0, 0);
      g.restore();
    };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const u0 = i / N, u1 = (i + 1) / N, v0 = j / N, v1 = (j + 1) / N;
      const S = (u, v) => [u * w, v * h], D = (u, v) => project(Hm, u, v);
      tri(S(u0, v0), S(u1, v0), S(u1, v1), D(u0, v0), D(u1, v0), D(u1, v1));
      tri(S(u0, v0), S(u1, v1), S(u0, v1), D(u0, v0), D(u1, v1), D(u0, v1));
    }
    return out;
  }

  return {
    setPhoto, setPrint, stamp, sweep, setLight, layout, composite,
    get clean() { return state.clean; },
  };
}
