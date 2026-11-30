/**
 * New Year sale - its own experience (2026-11-27, the user: "Tilmeld dig og få besked når nytårsudsalget starter direkte
 * i din indbakke ... sådan 10. dec agtigt" and "jeg ville have en specifik og separat").
 *
 * One promise, said plainly: get told when the New Year sale starts, straight to your inbox. The card holds that
 * sentence, the email field, the button and the store's own consent sentence - nothing before the email.
 *
 * A card, not a dialog (2026-11-30, "den her pop up virker meget stor ... knapt så intrusive"): bottom left on a
 * computer, at the foot of a phone's view, the store usable around it (`modal: false`, the shell's non-modal card),
 * under the store's cookie button and lifted clear of it.
 *
 * On brand (2026-11-30, "kan vi visuelt gøre det mere on brand"): Westpack's own web shop, read off the live store -
 * white, the store's own Inter (its files, self-hosted as the fallback: "Vi skal sikre os at vi bruge samme skriftype"),
 * near-black bold headings, the store's red #D10A11 and its logo as it is.
 *
 * With some life (2026-11-30, "den blender nærmest ind med sitet. VI skal lige give den lidt mere spræld, men fint med
 * logo og sådan"), and then New Year rather than Christmas ("kan vi give den lidt mere nytårs vibe"): the band is a
 * midnight sky with a warm glow of the store's red from below, stars that twinkle and fireworks - a rocket's trail rising
 * and bursting in gold, red and white - with the logo on a white tab in it so it stands as it is; a seal in gold foil
 * stamped over the band's edge, a ring of sparkler sparks round it, and as it lands a pop of confetti.
 *
 * The seal is a clock at five to midnight, not the year (the user, 2026-11-30: "et badge kunne være fint, men at der
 * står 2027 syntes jeg er skod"): New Year's Eve's last minutes, and the card's promise - you will be told when it
 * starts - without a word to translate. A red second hand ticks on a computer; at the signup the hands go to twelve
 * and the seal strikes.
 *
 * Closed without an answer, the card leaves a teaser in the corner (2026-11-30, "en teaser som ligger dernede i hjørnet
 * hvis man lukker pop-uppen"): a small midnight tab with the seal and the peek line, one tap back to the card, an x to
 * end it. The shell decides when (rules.teaserAllowed); this file only gives it the seal. The form stays calm and white; the red button glints now and then. On a phone the fireworks go off once as
 * the card arrives and the sky then stands still.
 *
 * Never "exclusive", "first", "before anyone" or "early access": the sale is on the store for everyone; the email only
 * says when it starts (the user, 2026-11-27). It runs until 3 January (rules.inSeason): once the sale has started,
 * "when it starts" is no longer true, so a store left on it gets Logo studio by itself.
 */
(function () {
  const CHECK = '<svg viewBox="0 0 48 48" width="40" height="40" aria-hidden="true"><circle cx="24" cy="24" r="22" fill="none" stroke="currentColor" stroke-width="2.5" opacity=".3"/><path class="ny-check-path" d="M14 25l7 7 13-15" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  // fireworks in the midnight band, placed by hand: [left %, top %, size px, colour, cycle s, delay s]
  const FIREWORKS = {
    desktop: [[40, 40, 66, "gold", 4.4, 0.35], [57, 34, 52, "red", 4.4, 1.2], [70, 46, 60, "white", 4.4, 2.1], [48, 30, 44, "red", 4.4, 3.1]],
    phone: [[42, 42, 56, "gold", 3, 0.35], [58, 36, 46, "red", 3, 0.9], [69, 48, 52, "white", 3, 1.45]],
  };
  // stars: [left %, top %, delay s]
  const STARS = [[33, 22, 0], [45, 70, 1.3], [52, 16, 0.6], [63, 64, 2], [76, 20, 1], [86, 76, 2.6], [38, 52, 1.8]];
  // the pop of confetti as the seal lands: [angle deg, distance px, colour, shape]
  const POP = Array.from({ length: 16 }, (_, i) => [i * 22.5 + ((i * 7) % 11), 46 + ((i * 13) % 5) * 9, ["gold", "red", "gold", "white", "deep"][i % 5], i % 3 ? "strip" : "dot"]);

  // the seal's clock face, pressed into the foil: eleven marks and a star at twelve, hands at five to midnight
  const CLOCK = (() => {
    const at = (r, deg) => [24 + r * Math.sin(deg * Math.PI / 180), 24 - r * Math.cos(deg * Math.PI / 180)].map((v) => v.toFixed(2));
    const marks = Array.from({ length: 11 }, (_, i) => {
      const deg = (i + 1) * 30, major = (i + 1) % 3 === 0;
      const [x1, y1] = at(major ? 16.8 : 18.4, deg), [x2, y2] = at(20.4, deg);
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke-width="${major ? 1.9 : 1.1}"/>`;
    }).join("");
    // a four-point star where twelve would be, centred 18.6 above the middle (where the marks sit)
    const star = Array.from({ length: 8 }, (_, i) => { const [x, y] = at(i % 2 ? 0.95 : 2.9, i * 45); return `${x},${(Number(y) - 18.6).toFixed(2)}`; }).join(" ");
    return `<svg class="ny-clock" viewBox="0 0 48 48" aria-hidden="true"><g class="ny-clock-marks" stroke="currentColor" stroke-linecap="round">${marks}</g>` +
      `<polygon class="ny-clock-star" points="${star}" fill="currentColor"/>` +
      `<g class="ny-hand ny-hand-hour"><line x1="24" y1="26.6" x2="24" y2="13.6" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/></g>` +
      `<g class="ny-hand ny-hand-min"><line x1="24" y1="27.2" x2="24" y2="7.6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></g>` +
      `<g class="ny-hand ny-hand-sec"><line x1="24" y1="29.6" x2="24" y2="6.8" stroke-width="1" stroke-linecap="round"/></g>` +
      `<circle cx="24" cy="24" r="2.1" fill="currentColor"/><circle class="ny-clock-pin" cx="24" cy="24" r="0.85"/></svg>`;
  })();

  // ---- midnight: the store goes dark for a moment and fireworks write the store's logo across it ----
  // (the user, 2026-11-30: "kan vi gøre noget sygt"). Only after a signup Klaviyo has accepted, never before; it lies
  // under the card and over the store with pointer-events: none, so nothing on the page is in its way; it runs once,
  // ~3.9 s, and removes itself; reduced motion gets none of it. One rocket rises from the seal, bursts, and the sparks
  // fly out and settle into the logo - the mark in the store's red, the name in white gold - hold, and fall as glitter.
  // The logo is the store's own (assets/brand/westpack-logo.svg), its paths copied here: a canvas may not read an
  // image from another site, and these paths need no request at all.
  const LOGO = { w: 91, h: 47, paths: [
    {"red":true,"d":"M84.28 0.04H53.58L49.21 13.54L43.24 0H25.65L21.1 14.97L14.78 0H0L10 24H31.72L34.6 15.92L38.54 24H60.18L61.78 18.99C61.78 18.99 80.65 19 82.57 19C85.45 18.99 90.99 16.74 90.99 9.52C90.99 2.3 86.89 0.06 84.28 0.04ZM75.82 10.9C74.3 10.9 64.33 10.89 64.33 10.89L65.55 7.08C65.55 7.08 74.78 7.05 75.78 7.08C76.78 7.11 78.99 6.94 79.05 8.96C79.1 10.65 77.35 10.9 75.82 10.9Z"},
    {"red":false,"d":"M2.21 32L5.03 43.33L8.43 32H10.62L14.01 43.36L16.85 32H19.09L15.14 45.95H13L9.54 34.39L6.05 45.95H3.92L0 32H2.21Z"},
    {"red":false,"d":"M27.1 36.06C27.83 36.39 28.37 36.84 28.75 37.37C29.12 37.88 29.36 38.48 29.49 39.16C29.59 39.63 29.65 40.37 29.65 41.39H21.69C21.72 42.42 21.98 43.26 22.47 43.89C22.95 44.51 23.71 44.83 24.73 44.83C25.68 44.83 26.43 44.53 27.01 43.93C27.32 43.59 27.54 43.18 27.68 42.73H29.49C29.44 43.1 29.28 43.53 29.02 43.98C28.74 44.44 28.45 44.81 28.11 45.11C27.55 45.62 26.88 45.96 26.05 46.13C25.61 46.23 25.12 46.28 24.56 46.28C23.21 46.28 22.07 45.82 21.12 44.9C20.18 43.98 19.72 42.69 19.72 41.04C19.72 39.39 20.19 38.08 21.14 37.06C22.08 36.04 23.33 35.53 24.86 35.53C25.63 35.53 26.38 35.71 27.1 36.04V36.06ZM27.76 40.03C27.69 39.29 27.52 38.7 27.24 38.26C26.74 37.43 25.91 37.03 24.74 37.03C23.9 37.03 23.21 37.31 22.64 37.88C22.08 38.44 21.77 39.16 21.75 40.03H27.77H27.76Z"},
    {"red":false,"d":"M33.08 42.76C33.14 43.33 33.29 43.76 33.55 44.07C34.02 44.62 34.84 44.9 36 44.9C36.7 44.9 37.31 44.77 37.83 44.48C38.36 44.21 38.63 43.78 38.63 43.21C38.63 42.78 38.42 42.44 37.99 42.22C37.73 42.08 37.19 41.92 36.4 41.73L34.92 41.38C33.98 41.17 33.28 40.92 32.83 40.66C32.02 40.2 31.62 39.56 31.62 38.74C31.62 37.78 32 37 32.75 36.41C33.51 35.81 34.52 35.52 35.8 35.52C37.47 35.52 38.67 35.97 39.41 36.86C39.87 37.43 40.1 38.05 40.08 38.71H38.34C38.31 38.32 38.15 37.98 37.89 37.66C37.46 37.22 36.71 36.99 35.64 36.99C34.93 36.99 34.39 37.12 34.02 37.36C33.66 37.6 33.48 37.93 33.48 38.34C33.48 38.78 33.71 39.13 34.19 39.4C34.48 39.56 34.88 39.69 35.42 39.81L36.66 40.08C38 40.38 38.9 40.67 39.36 40.95C40.08 41.38 40.44 42.07 40.44 43.01C40.44 43.95 40.06 44.7 39.31 45.35C38.57 46.01 37.43 46.34 35.9 46.34C34.26 46.34 33.09 45.99 32.4 45.31C31.71 44.62 31.35 43.77 31.3 42.76H33.07H33.08Z"},
    {"red":false,"d":"M42.81 32.92H44.68V35.77H46.42V37.16H44.68V43.82C44.68 44.17 44.81 44.41 45.07 44.53C45.21 44.6 45.44 44.64 45.78 44.64C45.87 44.64 45.96 44.64 46.07 44.64C46.17 44.64 46.28 44.62 46.42 44.6V45.96C46.22 46.01 45.99 46.06 45.76 46.09C45.54 46.11 45.29 46.12 45.02 46.12C44.16 46.12 43.58 45.91 43.27 45.51C42.96 45.1 42.81 44.57 42.81 43.92V37.16H41.33V35.77H42.81V32.92Z"},
    {"red":false,"d":"M48.09 35.82H49.89V37.18C50.26 36.72 50.67 36.36 51.1 36.1C51.72 35.72 52.46 35.53 53.3 35.53C54.54 35.53 55.6 35.98 56.47 36.86C57.34 37.75 57.77 39.01 57.77 40.65C57.77 42.87 57.14 44.46 55.89 45.41C55.1 46.01 54.18 46.31 53.12 46.31C52.29 46.31 51.59 46.14 51.04 45.8C50.71 45.62 50.34 45.29 49.93 44.83V50.01H48.09V35.82ZM55.02 43.81C55.6 43.14 55.88 42.14 55.88 40.81C55.88 39.99 55.76 39.3 55.51 38.72C55.02 37.6 54.15 37.04 52.87 37.04C51.6 37.04 50.72 37.63 50.24 38.81C49.99 39.44 49.87 40.24 49.87 41.22C49.87 42.01 49.99 42.68 50.24 43.23C50.72 44.28 51.6 44.8 52.87 44.8C53.73 44.8 54.45 44.47 55.02 43.8"},
    {"red":false,"d":"M65.74 39.8C66.16 39.75 66.44 39.58 66.59 39.31C66.67 39.16 66.71 38.94 66.71 38.65C66.71 38.07 66.48 37.64 66.04 37.38C65.6 37.12 64.95 36.98 64.12 36.98C63.16 36.98 62.48 37.23 62.09 37.71C61.86 37.98 61.72 38.38 61.64 38.91H59.93C59.96 37.65 60.4 36.77 61.24 36.28C62.08 35.79 63.06 35.53 64.16 35.53C65.44 35.53 66.49 35.76 67.29 36.22C68.09 36.67 68.49 37.39 68.49 38.35V44.2C68.49 44.39 68.53 44.53 68.6 44.63C68.68 44.74 68.85 44.79 69.1 44.79C69.18 44.79 69.27 44.79 69.38 44.77C69.48 44.77 69.58 44.75 69.71 44.73V45.99C69.41 46.07 69.2 46.12 69.06 46.13C68.91 46.15 68.7 46.16 68.44 46.16C67.81 46.16 67.35 45.95 67.07 45.53C66.92 45.32 66.81 45 66.75 44.59C66.37 45.05 65.83 45.45 65.13 45.8C64.43 46.14 63.65 46.3 62.81 46.3C61.8 46.3 60.97 46.01 60.32 45.44C59.68 44.86 59.36 44.15 59.36 43.29C59.36 42.34 59.67 41.62 60.31 41.09C60.95 40.58 61.78 40.25 62.8 40.14L65.74 39.79V39.8ZM61.86 44.42C62.25 44.71 62.71 44.85 63.24 44.85C63.89 44.85 64.51 44.7 65.11 44.42C66.14 43.95 66.65 43.19 66.65 42.15V40.78C66.43 40.91 66.14 41.02 65.78 41.11C65.43 41.2 65.09 41.27 64.75 41.3L63.63 41.44C62.96 41.52 62.46 41.66 62.13 41.83C61.56 42.13 61.27 42.6 61.27 43.26C61.27 43.74 61.47 44.13 61.85 44.42"},
    {"red":false,"d":"M78.75 36.32C79.52 36.87 79.99 37.83 80.15 39.2H78.36C78.25 38.57 78.01 38.05 77.62 37.64C77.23 37.23 76.6 37.02 75.74 37.02C74.57 37.02 73.72 37.55 73.22 38.61C72.89 39.3 72.73 40.15 72.73 41.16C72.73 42.17 72.97 43.03 73.43 43.73C73.89 44.42 74.63 44.77 75.62 44.77C76.38 44.77 76.99 44.55 77.44 44.11C77.88 43.68 78.19 43.08 78.36 42.33H80.15C79.94 43.68 79.43 44.67 78.61 45.3C77.79 45.92 76.75 46.24 75.47 46.24C74.04 46.24 72.89 45.75 72.05 44.78C71.2 43.82 70.77 42.6 70.77 41.14C70.77 39.36 71.23 37.97 72.18 36.97C73.11 35.98 74.3 35.48 75.74 35.48C76.98 35.48 77.98 35.76 78.75 36.31"},
    {"red":false,"d":"M81.93 32H83.7V40.09L88.42 35.77H90.76L86.56 39.55L91 45.95H88.65L85.21 40.77L83.7 42.13V45.95H81.93V32Z"},
  ] };
  const FINALE_MS = 3900;

  function logoPoints(width, phone) {
    const scale = width / LOGO.w, height = Math.ceil(LOGO.h * scale);
    const c = document.createElement("canvas");
    c.width = Math.ceil(width); c.height = height;
    const g = c.getContext("2d");
    if (!g || typeof Path2D !== "function") return { points: [], width, height };
    g.scale(scale, scale);
    const out = [];
    for (const [red, step] of [[true, phone ? 5.4 : 6.6], [false, phone ? 3.4 : 4.2]]) {
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.scale(scale, scale);
      for (const p of LOGO.paths) if (p.red === red) g.fill(new Path2D(p.d));
      const px = g.getImageData(0, 0, c.width, c.height).data;
      // a staggered grid reads as a pattern of sparks rather than a screen of dots
      for (let y = step / 2, row = 0; y < c.height; y += step * 0.87, row++) {
        for (let x = (row % 2 ? step / 2 : 0) + step / 4; x < c.width; x += step) {
          if (px[(Math.floor(y) * c.width + Math.floor(x)) * 4 + 3] > 140) out.push({ x, y, red });
        }
      }
    }
    return { points: out, width, height };
  }

  function sprite(colour, size) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d");
    const r = size / 2, grad = g.createRadialGradient(r, r, 0, r, r, r);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.22, colour);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad; g.fillRect(0, 0, size, size);
    return c;
  }

  function finale(ctx, from) {
    const host = ctx.dialog;
    if (!host || !host.parentNode) return () => {};
    const phone = ctx.device !== "desktop";
    const vw = window.innerWidth, vh = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const canvas = document.createElement("canvas");
    canvas.className = "ny-finale";
    canvas.setAttribute("aria-hidden", "true");
    canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
    const g = canvas.getContext("2d");
    if (!g) return () => {};
    host.parentNode.insertBefore(canvas, host);
    g.scale(dpr, dpr);

    // where the logo is written: over the store's middle on a computer; above the card on a phone
    const logoW = phone ? Math.min(vw * 0.8, 360) : Math.min(vw * 0.44, 600);
    const L = logoPoints(logoW, phone);
    const cx = vw / 2, cy = phone ? Math.max(L.height / 2 + 24, vh * 0.25) : vh * 0.38;
    const ox = cx - L.width / 2, oy = cy - L.height / 2;
    const cap = phone ? 760 : 1400;
    let pts = L.points || [];
    if (pts.length > cap) pts = pts.filter((p, i) => (i * 7919) % pts.length < cap);
    const SPR = { red: sprite("rgba(255,52,58,0.95)", 24), gold: sprite("rgba(255,214,130,0.95)", 24), white: sprite("rgba(255,246,222,0.95)", 24) };
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const reach = logoW * 0.62;
    const sparks = pts.map((p) => {
      const a = rnd() * Math.PI * 2, r = reach * (0.45 + rnd() * 0.75);
      return {
        tx: ox + p.x, ty: oy + p.y, mx: cx + Math.cos(a) * r, my: cy + Math.sin(a) * r * 0.8,
        delay: rnd() * 140, phase: rnd() * 6.3, fall: rnd() * 420, vx: (rnd() - 0.5) * 0.06, size: (phone ? (p.red ? 6.5 : 5.5) : (p.red ? 9 : 8)) + rnd() * (phone ? 2.5 : 4),
        img: p.red ? (rnd() < 0.12 ? SPR.gold : SPR.red) : (rnd() < 0.3 ? SPR.gold : SPR.white),
      };
    });
    // two rings either side while the logo stands, in gold and white
    const rings = [[cx - L.width * 0.62, cy - L.height * 0.35, 1900, SPR.gold], [cx + L.width * 0.62, cy - L.height * 0.2, 2250, SPR.white]]
      .flatMap(([x, y, at, img]) => Array.from({ length: phone ? 26 : 40 }, (_, i) => {
        const a = (i / (phone ? 26 : 40)) * Math.PI * 2 + rnd() * 0.1, v = (phone ? 0.11 : 0.15) * (0.85 + rnd() * 0.3);
        return { x, y, at, img, vx: Math.cos(a) * v, vy: Math.sin(a) * v };
      }));
    const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
    const t0 = performance.now();
    let raf = 0, gone = false;
    const end = () => { if (gone) return; gone = true; cancelAnimationFrame(raf); canvas.remove(); };
    const ROCKET = [120, 720], BURST = 720, SETTLE = 930, HOLD = 1650, FALL = 2550;
    const draw = (img, x, y, s, alpha) => { if (alpha <= 0.01) return; g.globalAlpha = Math.min(1, alpha); g.drawImage(img, x - s / 2, y - s / 2, s, s); };

    function frame(now) {
      const t = now - t0;
      g.globalCompositeOperation = "source-over";
      g.clearRect(0, 0, vw, vh);
      // the night falls over the store, stays while the logo stands, and lifts
      const night = t < 350 ? t / 350 : t < 2900 ? 1 : Math.max(0, 1 - (t - 2900) / 1000);
      g.globalAlpha = 1;
      g.fillStyle = `rgba(6, 9, 24, ${(0.72 * night).toFixed(3)})`;
      g.fillRect(0, 0, vw, vh);
      g.globalCompositeOperation = "lighter";
      // the rocket: from the seal to the middle of where the logo will stand, with a short trail
      if (t >= ROCKET[0] && t < ROCKET[1] + 120) {
        for (let k = 0; k < 9; k++) {
          const u = Math.min(1, Math.max(0, (t - ROCKET[0] - k * 16) / (ROCKET[1] - ROCKET[0])));
          const e = 1 - Math.pow(1 - u, 2);
          draw(SPR.gold, from.x + (cx - from.x) * e, from.y + (cy - from.y) * e, 12 - k, (1 - k / 9) * (t < ROCKET[1] ? 1 : 1 - (t - ROCKET[1]) / 120));
        }
      }
      // the flash of the burst
      if (t >= BURST && t < BURST + 360) draw(SPR.white, cx, cy, logoW * 0.9 * (0.4 + (t - BURST) / 600), 0.55 * (1 - (t - BURST) / 360));
      if (t >= BURST) {
        for (const s of sparks) {
          let x, y, a = 1, size = s.size;
          const u = Math.min(1, Math.max(0, (t - BURST - s.delay) / SETTLE));
          if (t < HOLD + s.delay) {
            // out to the burst and back into the logo, along one smooth curve
            const e = ease(u), q = 1 - e;
            x = q * q * cx + 2 * q * e * s.mx + e * e * s.tx;
            y = q * q * cy + 2 * q * e * s.my + e * e * s.ty;
            size *= 0.7 + 0.5 * (1 - Math.abs(0.5 - u) * 2);
          } else if (t < FALL + s.fall) {
            x = s.tx; y = s.ty;
            a = 0.72 + 0.28 * Math.sin(t * 0.018 + s.phase);
          } else {
            const f = t - FALL - s.fall;
            x = s.tx + s.vx * f; y = s.ty + 0.00042 * f * f + 0.02 * f;
            a = Math.max(0, 1 - f / 1050) * (0.6 + 0.4 * Math.sin(t * 0.03 + s.phase));
            size *= Math.max(0.35, 1 - f / 1400);
          }
          draw(s.img, x, y, size, a);
        }
        for (const r of rings) {
          if (t < r.at) continue;
          const f = t - r.at;
          if (f > 1150) continue;
          draw(r.img, r.x + r.vx * f, r.y + r.vy * f + 0.00012 * f * f, 9 * (1 - f / 1500), 1 - f / 1150);
        }
      }
      g.globalAlpha = 1;
      if (t < FINALE_MS) raf = requestAnimationFrame(frame); else end();
    }
    raf = requestAnimationFrame(frame);
    setTimeout(end, FINALE_MS + 400);
    return end;
  }

  function mount(stage, ctx) {
    const { el, copy, shell } = ctx;
    const phone = ctx.device !== "desktop";

    // the field and the button stacked: a card this narrow has no room for both on one line
    const form = ctx.signupForm({ compact: true, onSuccess: () => done() });
    form.input.setAttribute("enterkeyhint", "send");

    const band = el("div", { class: "ny-band" }, [
      el("span", { class: "ny-band-sky", "aria-hidden": "true" }, [
        ...STARS.map(([x, y, delay]) => el("span", { class: "ny-star", style: `--x:${x}%;--y:${y}%;--delay:${delay}s` })),
        // each firework: the rocket's trail rising to its point, then a burst and an inner ring of glitter
        ...FIREWORKS[phone ? "phone" : "desktop"].map(([x, y, size, colour, cycle, delay]) =>
          el("span", { class: `ny-fw is-${colour}`, style: `--x:${x}%;--y:${y}%;--s:${size}px;--d:${cycle}s;--delay:${delay}s` }, [el("i")])),
      ]),
      // the store's own logo, as its header draws it, on a white tab so it stands as it is
      el("span", { class: "ny-logo-tab" }, [el("img", { class: "ny-logo", src: ctx.asset("brand/westpack-logo.svg"), alt: "", width: "91", height: "50", decoding: "async" })]),
    ]);
    const seal = el("span", { class: "ny-seal", "aria-hidden": "true" }, [
      el("span", { class: "ny-pop" }, POP.map(([angle, dist, colour, shape]) =>
        el("span", { class: `ny-bit is-${colour} is-${shape}`, style: `--dx:${(Math.cos(angle * Math.PI / 180) * dist).toFixed(1)}px;--dy:${(Math.sin(angle * Math.PI / 180) * dist).toFixed(1)}px;--turn:${angle * 2}deg` }))),
      el("span", { class: "ny-seal-sparks" }),
      // the countdown: a ring of light that fills as the address is typed
      el("span", { class: "ny-seal-count" }),
      el("span", { class: "ny-seal-ring" }),
      el("span", { class: "ny-seal-face" }, [ctx.svg(CLOCK)]),
    ]);
    const ask = el("div", { class: "ny-ask" }, [
      el("p", { class: "ny-kicker", text: shell.dialogLabel }),
      // a dash stays with the word before it, so no line starts with one
      el("h2", { class: `wps-title ny-title${copy.title.length > 78 ? " is-long" : ""}`, text: copy.title.replace(/ ([–—]) /g, " $1 ") }),
      phone ? null : el("p", { class: "ny-proof", text: copy.proof }),
      el("div", { class: "ny-form" }, [form.form]),
    ]);
    const doneView = el("div", { class: "ny-done", hidden: true, tabindex: "-1" }, [
      el("span", { class: "ny-check" }, [ctx.svg(CHECK)]),
      el("div", { class: "ny-done-text" }, [
        el("h2", { class: "wps-title ny-done-title", text: copy.successTitle }),
        el("p", { class: "ny-done-line", text: copy.done }),
      ]),
    ]);
    const card = el("div", { class: "ny" }, [band, seal, el("div", { class: "ny-body" }, [ask, doneView])]);
    stage.appendChild(card);

    // the clock counts down as the address is typed: a ring of light round the seal fills clockwise with every letter,
    // and the minute hand ticks a whole minute at a time from five to midnight to one minute to - the signup is what
    // strikes twelve. (A hand moving a degree a letter was there and nobody saw it: the user, 2026-11-30, "Der sker ikke
    // noget med uret når jeg skriver".)
    const hands = { min: seal.querySelector(".ny-hand-min"), hour: seal.querySelector(".ny-hand-hour") };
    const WHOLE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[^\s@.]{2,}$/;
    form.input.addEventListener("input", () => {
      const v = form.input.value.trim();
      const whole = WHOLE.test(v);
      const p = whole ? 1 : Math.min(0.9, v.length / 22);
      const minute = whole ? 4 : Math.min(3, Math.floor(p * 4.2));
      seal.classList.toggle("is-counting", v.length > 0);
      seal.classList.toggle("is-ready", whole);
      seal.style.setProperty("--p", p.toFixed(3));
      if (hands.min) hands.min.style.transform = `rotate(${-30 + 6 * minute}deg)`;
      if (hands.hour) hands.hour.style.transform = `rotate(${(-2.5 + 0.5 * minute).toFixed(1)}deg)`;
    });
    let stopFinale = () => {};

    function done() {
      card.classList.add("is-done");
      ask.hidden = true;
      doneView.hidden = false;
      doneView.focus({ preventScroll: true });
      // midnight: the hands go to twelve (the class rule takes over from the typed countdown)
      for (const h of Object.values(hands)) if (h) h.style.transform = "";
      seal.classList.remove("is-counting", "is-ready");
      if (!ctx.reducedMotion) {
        const r = seal.getBoundingClientRect();
        stopFinale = finale(ctx, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
      }
      // a card that has said thank you steps aside by itself
      setTimeout(() => ctx.close("done"), 7000);
    }

    // a card takes no focus when it arrives (the shell leaves focus where the visitor had it)
    return { initialFocus: null, destroy: () => stopFinale() };
  }

  // the teaser left in the corner when the card is closed (rules.teaserAllowed): the seal, small, with its clock
  function teaserVisual(ctx) {
    const { el } = ctx;
    return el("span", { class: "ny-tseal" }, [el("span", { class: "ny-seal-sparks" }), el("span", { class: "ny-seal-ring" }), el("span", { class: "ny-seal-face" }, [ctx.svg(CLOCK)])]);
  }

  window.WestpackSignup.registerConcept("new-year-sale", { mount, teaserVisual, modal: false });
})();
