/**
 * Westpack Signup Lab - runtime.
 *
 * One script tag on the store loads this file. It works out the market from the store path, decides whether and
 * when this visitor may see an experience (core/rules.js), assigns one of the three experiences for the A/B test,
 * lazy-loads it, and hosts it in a shadow root so the store's CSS cannot reach in and ours cannot leak out.
 * Signups go straight to Klaviyo's client subscription API with the market's public key; tracking goes to the
 * app's funnel endpoint as counts, never as a person.
 *
 *   <script src="https://project-4fcxa.vercel.app/signup/westpack-signup.js" async></script>
 *
 * Optional data attributes (the preview uses them): data-mode="preview", data-market="<store code>",
 * data-concept="<concept id>", data-test="1" (subscribe to the TEST list), data-track="<url>",
 * data-autostart="0" (only open through WestpackSignup.open()).
 */
(function () {
  "use strict";
  if (window.WestpackSignup && window.WestpackSignup.version) return;

  // Stores the Signup Lab never runs on, whatever Control, core/markets.js or ?wps= says (the user, 2026-11-25: "luk
  // for dem"). The six stores the site gained in 2026 sit on the EUR website, whose HTML head carries the tag, but they
  // have no newsletter list or consent sentence of their own: their signup page embeds the EU account's English form.
  // The script stops here, before it reads or loads anything. Opening one means a MARKETS entry and taking it off here.
  const CLOSED_STORES = ["eur_eu_ell", "eur_eu_bgn", "eur_eu_est", "eur_eu_hrv", "eur_eu_lav", "eur_eu_lit"];
  if (CLOSED_STORES.includes(String(location.pathname).split("/").filter(Boolean)[0] || "")) return;

  const script = document.currentScript || document.querySelector('script[src*="westpack-signup.js"]');
  const BASE = new URL(".", (script && script.src) || location.href).href;
  const data = (script && script.dataset) || {};
  // ?wps=preview on any store page (or ?wps=logo-studio, pack-and-ship, new-year-sale) opens the experience at once in
  // test mode: signups go to the test list, tracking is marked test, and it works whether or not the experience is
  // live. It is how the store's tag is checked on the real store before launch.
  // ?wps=reset forgets this browser's answers (closed, subscribed, shown this session), so a tester sees it as a new visitor
  const wps = (() => { try { return new URLSearchParams(location.search).get("wps") || ""; } catch (e) { return ""; } })();
  const resetAsked = wps === "reset";
  const storePreview = resetAsked ? "" : wps;
  const OPTS = {
    mode: data.mode === "preview" ? "preview" : "live",
    market: data.market || "",
    concept: data.concept || (storePreview !== "preview" ? storePreview : ""),
    storePreview: Boolean(storePreview),
    test: data.test === "1" || data.mode === "preview" || Boolean(storePreview),
    // data-track="" switches tracking off (local tests); no attribute means the app's endpoint
    trackUrl: data.track !== undefined ? data.track : "https://project-4fcxa.vercel.app/api/signup/track",
    // what runs, from the app's Signup page; data-control="" leaves it to core/markets.js (local tests)
    controlUrl: data.control !== undefined ? data.control : new URL("../api/signup/control?action=config", BASE).href,
    autostart: data.autostart !== "0",
    // preview only: answer a signup as Klaviyo would without sending it, for screenshots and design review
    dryRun: data.mode === "preview" && data.dry === "1",
  };

  // Images are cached for 30 days (vercel.json), and a rebuilt image keeps its name, so every asset address carries
  // this version. tools/signup/build-assets.js sets it whenever it writes images.
  const ASSET_VERSION = "202610301319";
  // fonts.css changed on 2026-11-30 (the store's own Inter added); the link carries this so a year's cache cannot hide it
  const FONTS_VERSION = "20261130";

  // ---------- small utilities ----------
  const now = () => Date.now();
  const loaded = {};
  function loadScript(src) {
    if (loaded[src]) return loaded[src];
    return (loaded[src] = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src; s.async = true; s.onload = resolve; s.onerror = () => reject(new Error(`load ${src}`));
      document.head.appendChild(s);
    }));
  }
  function loadCssInto(root, href) {
    return new Promise((resolve) => {
      const l = document.createElement("link");
      l.rel = "stylesheet"; l.href = href; l.onload = resolve; l.onerror = resolve;
      root.appendChild(l);
    });
  }
  const storage = (kind) => ({
    get(key) { try { return window[kind].getItem(key); } catch (e) { return null; } },
    set(key, v) { try { window[kind].setItem(key, v); } catch (e) { /* private mode or blocked: run without memory */ } },
    remove(key) { try { window[kind].removeItem(key); } catch (e) { /* ignore */ } },
  });
  const local = storage("localStorage"), sess = storage("sessionStorage");
  function storageWorks() {
    try {
      const k = "wps:probe";
      localStorage.setItem(k, "1"); sessionStorage.setItem(k, "1");
      const ok = localStorage.getItem(k) === "1" && sessionStorage.getItem(k) === "1";
      localStorage.removeItem(k); sessionStorage.removeItem(k);
      return ok;
    } catch (e) { return false; }
  }
  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? "" : v);
    }
    for (const c of [].concat(children || [])) if (c != null) node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    return node;
  }
  const fmt = (s, vars) => String(s || "").replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] != null ? String(vars[k]) : m));
  const svg = (markup) => { const t = document.createElement("template"); t.innerHTML = markup.trim(); return t.content.firstChild; };
  const ICON_CLOSE = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

  // ---------- state ----------
  let R, M, market, COPY, concept, device, plan, reducedMotion;
  let state, root, shadow, ui = {}, mounted = null, isOpen = false, peekShown = false, exposure = null, lastFocus = null;
  let knownToKlaviyo = false, carried = false;
  const concepts = {};
  const listeners = {};
  const emit = (name, detail) => { (listeners[name] || []).forEach((fn) => { try { fn(detail); } catch (e) { /* listener error */ } }); };

  function saveState() { local.set(R.STATE_KEY, JSON.stringify(state)); }
  function session() { try { return JSON.parse(sess.get(R.SESSION_KEY) || "{}"); } catch (e) { return {}; } }
  function saveSession(s) { sess.set(R.SESSION_KEY, JSON.stringify(s)); }

  // ---------- tracking: one record per exposure, counts only ----------
  function startExposure(trigger) {
    exposure = { t0: performance.now(), trigger, steps: [], errors: [], outcome: "", closeStep: "", flushed: false };
  }
  function track(step) {
    if (!exposure) return;
    exposure.steps.push({ n: step, t: Math.round(performance.now() - exposure.t0) });
    exposure.closeStep = step;
    try { (window.dataLayer = window.dataLayer || []).push({ event: "wp_signup", wp_signup_action: step, wp_signup_concept: concept, wp_signup_market: market.market }); } catch (e) { /* no dataLayer */ }
    emit("step", { step, concept });
  }
  function flush(outcome) {
    if (!exposure || exposure.flushed) return;
    exposure.flushed = true; exposure.outcome = outcome;
    const payload = R.sanitizeTracking({
      env: OPTS.mode === "preview" ? "preview" : OPTS.test ? "test" : "live",
      market: market.market, lang: market.lang, concept, variant: concept, device, trigger: exposure.trigger,
      outcome, closeStep: exposure.closeStep, page: R.pageType(location.pathname), reduced: reducedMotion,
      ms: performance.now() - exposure.t0, steps: exposure.steps, errors: exposure.errors,
    });
    emit("flush", payload);
    if (!payload || !OPTS.trackUrl) return;
    const body = JSON.stringify(payload);
    // text/plain keeps it a simple request, so no CORS preflight and it survives the page unloading
    try {
      if (!(navigator.sendBeacon && navigator.sendBeacon(OPTS.trackUrl, new Blob([body], { type: "text/plain" })))) {
        fetch(OPTS.trackUrl, { method: "POST", body, keepalive: true, headers: { "content-type": "text/plain" }, mode: "cors" }).catch(() => {});
      }
    } catch (e) { /* tracking never breaks the experience */ }
  }

  // ---------- Klaviyo ----------
  async function post(req, timeoutMs) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl && setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await fetch(req.url, { method: "POST", headers: req.headers, body: JSON.stringify(req.body), signal: ctrl && ctrl.signal, mode: "cors" });
    } finally { if (timer) clearTimeout(timer); }
  }

  /**
   * The only place a signup happens. The visitor typed an address and pressed the signup button next to the
   * consent sentence: nothing else in any experience calls this.
   */
  async function subscribe({ email, properties, organization }) {
    const target = OPTS.test ? Object.assign({ optIn: "single" }, M.TEST_TARGET) : market;
    const opts = { market, target, email, concept, variant: concept, properties, organization, pageUrl: location.href, pageType: R.pageType(location.pathname) };
    const req = R.buildSubscription(opts);
    track("submit");
    if (OPTS.dryRun) {
      await new Promise((r) => setTimeout(r, 700));
      track("subscribed");
      emit("subscribed", { concept, market: market.market, test: true, dryRun: true, request: req });
      return { ok: true, doubleOptIn: OPTS.dryRun && data.doi === "1" };
    }
    let res = null, code = "";
    for (let attempt = 0; attempt < 2 && !res; attempt++) {
      try {
        res = await post(req, 10000);
        if (res.status >= 500) { code = `server_${res.status}`; res = null; }
      } catch (e) { code = e && e.name === "AbortError" ? "timeout" : "network"; }
      if (!res && attempt === 0) await new Promise((r) => setTimeout(r, 900));
    }
    if (res && (res.status === 202 || res.ok)) {
      state.subscribedAt = now(); saveState();
      track("subscribed");
      // a timeline event for flows and reports; a failure here does not undo the signup
      post(R.buildCompletionEvent(opts), 8000).catch(() => {});
      try { (window.dataLayer = window.dataLayer || []).push({ event: "wp_signup_subscribed", wp_signup_concept: concept, wp_signup_market: market.market }); } catch (e) { /* ignore */ }
      emit("subscribed", { concept, market: market.market, test: OPTS.test });
      return { ok: true, doubleOptIn: target.optIn === "double" };
    }
    if (res && res.status === 400) code = "rejected";
    else if (res && res.status === 429) code = "rate_limited";
    else if (res) code = code || `http_${res.status}`;
    exposure && exposure.errors.push(code || "unknown");
    track("submit_error");
    return { ok: false, code: code || "unknown" };
  }

  // ---------- the shared signup form ----------
  /**
   * Every experience gets the same form, so consent, privacy link, validation, errors and double-submit handling
   * are identical everywhere. The experience decides where it sits and what the button says.
   * o: { buttonText, invalidText, placeholder, properties(), organization(), onSuccess(result), compact }
   */
  function signupForm(o) {
    const shell = COPY.shell;
    const uid = `wps-email-${Math.random().toString(36).slice(2, 8)}`;
    const input = el("input", { id: uid, class: "wps-input", type: "email", name: "email", inputmode: "email", autocomplete: "email", autocapitalize: "off", spellcheck: "false", required: true, placeholder: o.placeholder || shell.emailPlaceholder, "aria-describedby": `${uid}-err ${uid}-consent` });
    const error = el("p", { id: `${uid}-err`, class: "wps-error", role: "alert", "aria-live": "assertive" });
    const button = el("button", { class: "wps-btn wps-btn-primary", type: "submit" }, [el("span", { class: "wps-btn-label", text: o.buttonText || shell.signup })]);
    const parts = R.consentParts(market);
    const consent = el("p", { id: `${uid}-consent`, class: "wps-consent" }, [parts.before, parts.link ? el("a", { href: market.privacyUrl, target: "_blank", rel: "noopener noreferrer", text: parts.link }) : null, parts.after]);
    const form = el("form", { class: `wps-form${o.compact ? " is-compact" : ""}`, novalidate: true }, [
      el("label", { class: "wps-label", for: uid, text: shell.emailLabel }),
      el("div", { class: "wps-field" }, [input, button]),
      error,
      consent,
    ]);
    let busy = false, touched = false;
    input.addEventListener("focus", () => { if (!touched) { touched = true; track("email_focus"); } }, { once: false });
    input.addEventListener("input", () => { if (error.textContent) { error.textContent = ""; form.classList.remove("has-error"); } });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (busy) return; // double submit
      const email = R.normaliseEmail(input.value);
      if (!R.isValidEmail(email)) {
        error.textContent = o.invalidText || shell.invalidEmail; form.classList.add("has-error");
        input.setAttribute("aria-invalid", "true"); input.focus();
        track("email_invalid");
        return;
      }
      input.removeAttribute("aria-invalid");
      busy = true; form.classList.add("is-busy"); button.disabled = true; input.readOnly = true;
      button.querySelector(".wps-btn-label").textContent = shell.sending;
      const result = await subscribe({ email, properties: o.properties ? o.properties() : {}, organization: o.organization ? o.organization() : "" });
      busy = false; form.classList.remove("is-busy"); button.disabled = false; input.readOnly = false;
      button.querySelector(".wps-btn-label").textContent = o.buttonText || shell.signup;
      if (result.ok) { form.classList.add("is-done"); o.onSuccess && o.onSuccess(result); }
      else { error.textContent = shell.networkError; form.classList.add("has-error"); }
    });
    return { form, input, button, focus: () => input.focus({ preventScroll: true }) };
  }

  // ---------- shell ----------
  function buildShell() {
    root = document.createElement("div");
    root.id = "westpack-signup";
    root.setAttribute("data-wps", "");
    // the host never takes space or clicks on the store page
    root.style.cssText = "position:fixed;inset:auto;width:0;height:0;z-index:2147483000;";
    shadow = root.attachShadow({ mode: "open" });
    document.body.appendChild(root);
    ui.wrap = el("div", { class: "wps", "data-device": device, "data-reduced": reducedMotion ? "true" : "false", "data-concept": concept, lang: market.lang });
    ui.overlay = el("div", { class: "wps-overlay", onclick: () => device === "desktop" && close("overlay") });
    ui.title = el("span", { class: "wps-visually-hidden", id: "wps-dialog-title", text: COPY.shell.dialogLabel });
    ui.close = el("button", { class: "wps-close", type: "button", "aria-label": COPY.shell.close, onclick: () => close("button") }, [svg(ICON_CLOSE)]);
    ui.grab = el("div", { class: "wps-grab", "aria-hidden": "true" });
    ui.stage = el("div", { class: "wps-stage" });
    ui.dialog = el("div", { class: "wps-dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": "wps-dialog-title", tabindex: "-1" }, [ui.title, ui.grab, ui.close, ui.stage]);
    ui.wrap.append(ui.overlay, ui.dialog);
    shadow.appendChild(ui.wrap);
    ui.dialog.addEventListener("keydown", onDialogKey);
    enableSheetDrag();
  }

  function focusables() {
    return [...ui.dialog.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter((n) => n.offsetParent !== null || n === document.activeElement);
  }
  function onDialogKey(e) {
    if (e.key === "Escape") { e.stopPropagation(); close("escape"); return; }
    // a card that leaves the store usable does not hold the keyboard either
    if (e.key !== "Tab" || nonModal) return;
    const f = focusables(); if (!f.length) return;
    const active = shadow.activeElement;
    if (e.shiftKey && (active === f[0] || !active)) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && active === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  }

  // swipe the sheet down to close it on a phone, from the grab bar or the top edge
  function enableSheetDrag() {
    let y0 = null, dy = 0;
    // only where there is a sheet to pull: a card in the middle of the view (Logo studio on a phone) has no grab bar
    const start = (e) => { if (device === "desktop" || getComputedStyle(ui.grab).display === "none") return; const t = e.touches ? e.touches[0] : e; const r = ui.dialog.getBoundingClientRect(); if (t.clientY - r.top > 44) return; y0 = t.clientY; dy = 0; ui.dialog.classList.add("is-dragging"); };
    const move = (e) => { if (y0 == null) return; const t = e.touches ? e.touches[0] : e; dy = Math.max(0, t.clientY - y0); ui.dialog.style.transform = `translateY(${dy}px)`; };
    const end = () => { if (y0 == null) return; ui.dialog.classList.remove("is-dragging"); ui.dialog.style.transform = ""; if (dy > 90) close("swipe"); y0 = null; };
    ui.dialog.addEventListener("touchstart", start, { passive: true });
    ui.dialog.addEventListener("touchmove", move, { passive: true });
    ui.dialog.addEventListener("touchend", end);
  }

  let scrollLock = null;
  function lockScroll() {
    const html = document.documentElement;
    const gap = window.innerWidth - html.clientWidth;
    scrollLock = { overflow: html.style.overflow, paddingRight: html.style.paddingRight };
    html.style.overflow = "hidden";
    if (gap > 0) html.style.paddingRight = `${gap}px`;
  }
  function unlockScroll() {
    if (!scrollLock) return;
    const html = document.documentElement;
    html.style.overflow = scrollLock.overflow; html.style.paddingRight = scrollLock.paddingRight; scrollLock = null;
  }

  async function ensureAssets() {
    const head = document.head;
    // fonts.css is cached for a year as immutable (vercel.json): bump FONTS_VERSION whenever it changes
    if (!document.querySelector('link[data-wps-fonts]')) head.appendChild(el("link", { rel: "stylesheet", href: `${BASE}assets/fonts/fonts.css?v=${FONTS_VERSION}`, "data-wps-fonts": true }));
    await Promise.all([
      loadScript(`${BASE}concepts/${concept}.js`),
      loadCssInto(shadow, `${BASE}westpack-signup.css`),
      loadCssInto(shadow, `${BASE}concepts/${concept}.css`),
    ]);
  }

  function context() {
    return {
      concept, market, lang: market.lang, device, reducedMotion, isTest: OPTS.test, isPreview: OPTS.mode === "preview",
      // standing over from the page before: the experience skips its entrance (it was already there)
      carried,
      copy: COPY[concept], shell: COPY.shell, t: fmt, el, svg,
      asset: (p) => `${BASE}assets/${p}?v=${ASSET_VERSION}`,
      track, signupForm, close, root: shadow, stage: ui.stage, dialog: ui.dialog,
      storeUrl: market.storeUrl,
    };
  }

  // ---------- peek: the small card phones and tablets get instead of an interruption ----------
  async function showPeek() {
    if (peekShown || isOpen) return;
    // an experience with a teaser has one small card, and it is the teaser (the user, 2026-11-30: "Kan de ikke være ens")
    if (R.TEASER_CONCEPTS.includes(concept)) return showTeaser(OPTS.mode === "preview" || R.peekAllowed(state, now()));
    if (!R.peekAllowed(state, now())) return;
    peekShown = true;
    if (!shadow) buildShell();
    await ensureAssets();
    const c = COPY[concept];
    const visual = concepts[concept] && concepts[concept].peekVisual ? concepts[concept].peekVisual(context()) : null;
    ui.peek = el("div", { class: "wps-peek", role: "region", "aria-label": COPY.shell.dialogLabel }, [
      el("button", { class: "wps-peek-main", type: "button", onclick: () => { hidePeek(); open("peek"); } }, [
        visual ? el("span", { class: "wps-peek-visual", "aria-hidden": "true" }, [visual]) : null,
        el("span", { class: "wps-peek-text" }, [el("span", { class: "wps-peek-line", text: c.peek }), el("span", { class: "wps-peek-cta", text: `${c.peekCta} →` })]),
      ]),
      el("button", { class: "wps-peek-x", type: "button", "aria-label": COPY.shell.peekDismiss, onclick: () => { state.peekDismissedAt = now(); saveState(); hidePeek(); track("peek_dismissed"); flush("peek_dismissed"); } }, [svg(ICON_CLOSE)]),
    ]);
    ui.wrap.appendChild(ui.peek);
    startExposure("peek");
    track("peek_shown");
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!ui.peek) return;
      ui.peek.classList.add("is-in");
      // measured once the card has arrived: during its rise the corners are still over whatever is below
      setTimeout(liftPeek, reducedMotion ? 0 : 600);
    }));
    window.addEventListener("resize", liftPeek);
  }
  function hidePeek() {
    window.removeEventListener("resize", liftPeek);
    if (!ui.peek) return;
    const p = ui.peek; ui.peek = null; p.classList.remove("is-in");
    setTimeout(() => p.remove(), reducedMotion ? 0 : 320);
  }
  // A store widget fixed above us in the page's stack (Cookie Information's #Coi-Renew sits at the bottom left of
  // every store at z-index 2147483647) must not be covered by a marketing card, and the card must not be cut by it.
  // Each corner of the card is hit-tested; where something that is not ours answers, the card rises clear of that
  // element's fixed box. Anything under us (a chat launcher at z 5000) never answers, so it is left alone.
  function liftPeek() {
    const p = ui.peek;
    if (!p || !p.classList.contains("is-in")) return;
    p.style.bottom = "";
    const r = p.getBoundingClientRect();
    let lift = 0;
    for (const [x, y] of [[r.left + 4, r.top + 4], [r.right - 4, r.top + 4], [r.left + 4, r.bottom - 4], [r.right - 4, r.bottom - 4]]) {
      const hit = document.elementFromPoint(x, y);
      if (!hit || hit === root || root.contains(hit)) continue;
      let n = hit;
      while (n && n !== document.body && getComputedStyle(n).position !== "fixed") n = n.parentElement;
      if (!n || n === document.body) continue;
      const b = n.getBoundingClientRect();
      lift = Math.max(lift, innerHeight - b.top + 8);
    }
    if (lift) p.style.bottom = `${Math.round(lift)}px`;
  }

  // ---------- teaser: the tab a closed card leaves in the corner (rules.teaserAllowed says when) ----------
  let teaserTimer = 0;
  function teaserOk() {
    return Boolean(state && market) && R.teaserAllowed(state, {
      now: now(), concept, excludedPath: R.isExcludedPath(location.pathname), emailVisit: R.isEmailVisit(location.search), identified: knownToKlaviyo,
    });
  }
  // force: the Lab's Preview shows the tab at once, without a close before it (only for an experience that has one)
  async function showTeaser(force) {
    if (ui.teaser || isOpen || !(force === true ? R.TEASER_CONCEPTS.includes(concept) : teaserOk())) return;
    if (!shadow) buildShell();
    await ensureAssets();
    if (ui.teaser || isOpen) return;
    ui.wrap.setAttribute("data-concept", concept);
    const def = concepts[concept] || {};
    const visual = def.teaserVisual ? def.teaserVisual(context()) : null;
    ui.teaser = el("div", { class: "wps-teaser", role: "region", "aria-label": COPY.shell.dialogLabel }, [
      el("button", { class: "wps-teaser-main", type: "button", onclick: () => { hideTeaser(); open("teaser"); } }, [
        visual ? el("span", { class: "wps-teaser-visual", "aria-hidden": "true" }, [visual]) : null,
        el("span", { class: "wps-teaser-line", text: COPY[concept].peek }),
      ]),
      el("button", { class: "wps-teaser-x", type: "button", "aria-label": COPY.shell.peekDismiss, onclick: dismissTeaser }, [svg(ICON_CLOSE)]),
    ]);
    ui.wrap.appendChild(ui.teaser);
    // counted once a session: a tab that stands on every page would otherwise be one record per page view
    const sn = session();
    if (!sn.teaserCounted) {
      sn.teaserCounted = true; saveSession(sn);
      if (!exposure || exposure.flushed) startExposure("teaser");
      track("teaser_shown");
    }
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!ui.teaser) return;
      ui.teaser.classList.add("is-in");
      setTimeout(liftTeaser, reducedMotion ? 0 : 500);
    }));
    // the cookie button can arrive after the tab, as it can after a card
    clearInterval(teaserTimer); teaserTimer = setInterval(liftTeaser, 1000);
    window.addEventListener("resize", liftTeaser);
    emit("teaser", { concept });
  }
  function hideTeaser() {
    clearInterval(teaserTimer); teaserTimer = 0;
    window.removeEventListener("resize", liftTeaser);
    if (!ui.teaser) return;
    const t = ui.teaser; ui.teaser = null; t.classList.remove("is-in");
    setTimeout(() => t.remove(), reducedMotion ? 0 : 320);
  }
  function dismissTeaser() {
    state.teaserDismissedAt = now(); saveState();
    if (!exposure || exposure.flushed) startExposure("teaser");
    track("teaser_dismissed");
    flush("teaser_dismissed");
    hideTeaser();
  }
  // Whatever the store keeps fixed at the foot of the view where the tab stands - the cookie button above us, or a
  // bar under us - the tab rises clear of it. The tab is a few centimetres wide and stands in the left corner, so
  // unlike a card it never has to climb over the chat bubble on the right.
  function liftTeaser() {
    const t = ui.teaser;
    if (!t || !t.classList.contains("is-in")) return;
    // its own variable: the card writes --wps-lift on the whole shell, and the tab must not inherit the card's lift
    t.style.setProperty("--wps-tlift", "0px");
    t.style.pointerEvents = "none";
    const r = t.getBoundingClientRect();
    let lift = 0;
    for (const [x, y] of [[r.left + 6, r.bottom - 6], [r.right - 6, r.bottom - 6], [r.left + 6, r.top + 6], [r.right - 6, r.top + 6]]) {
      let n = document.elementFromPoint(Math.max(0, Math.min(innerWidth - 1, x)), Math.max(0, Math.min(innerHeight - 1, y)));
      if (!n || n === root) continue;
      while (n && n !== document.body && n !== document.documentElement && !/^(fixed|sticky)$/.test(getComputedStyle(n).position)) n = n.parentElement;
      if (!n || n === document.body || n === document.documentElement) continue;
      const b = n.getBoundingClientRect();
      if (b.top > innerHeight * 0.5 && b.height < innerHeight * 0.4) lift = Math.max(lift, r.bottom - b.top + 8);
    }
    t.style.pointerEvents = "";
    if (lift > 0) t.style.setProperty("--wps-tlift", `${Math.round(lift)}px`);
  }

  // ---------- the visual viewport: where the sheet can be while a phone's keyboard is up ----------
  // A phone's keyboard shrinks the visual viewport, not the page, so a sheet pinned to the page's bottom ends up under
  // it. While open on a phone or tablet the shell writes the visual viewport's height and offset on .wps, and sets
  // is-kb while a field in the dialog has focus and the view is clearly shorter than it has been since opening. It
  // clears only when the view grows back - never on blur, because a tap on a button blurs the field first, and a
  // layout that jumped on that blur would move the button from under the finger.
  let viewportOff = null;
  function watchViewport() {
    const vv = window.visualViewport;
    if (!vv || device === "desktop" || viewportOff) return;
    let maxH = 0, width = innerWidth;
    const update = () => {
      if (innerWidth !== width) { width = innerWidth; maxH = 0; }
      maxH = Math.max(maxH, vv.height);
      ui.wrap.style.setProperty("--wps-vvh", `${vv.height}px`);
      ui.wrap.style.setProperty("--wps-vvtop", `${vv.offsetTop}px`);
      const a = shadow.activeElement;
      const typing = Boolean(a && a.tagName === "INPUT" && a.type !== "file" && ui.dialog.contains(a));
      if (typing && vv.height < maxH - 120) ui.wrap.classList.add("is-kb");
      else if (vv.height >= maxH - 60) ui.wrap.classList.remove("is-kb");
    };
    vv.addEventListener("resize", update); vv.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    ui.dialog.addEventListener("focusin", update);
    update();
    viewportOff = () => {
      vv.removeEventListener("resize", update); vv.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      ui.dialog.removeEventListener("focusin", update);
      ui.wrap.classList.remove("is-kb");
      viewportOff = null;
    };
  }

  // ---------- a card that leaves the store usable ----------
  // An experience may open as a card instead of a dialog (its definition says `modal: false`; the New Year sale since
  // 2026-11-30, the user: "den her pop up virker meget stor ... knapt så intrusive"): no dimmed overlay, no scroll
  // lock, no focus trap, and focus stays where the visitor had it - the store goes on working around it. Logo studio
  // and Pack & ship stay modal; nothing here runs for them.
  let nonModal = false;
  // The card sits at the foot of the view, below the store's things that sit above everything - above all the
  // cookie-consent button (Cookie Information's #Coi-Renew, z-index 2147483647), which must stay visible and
  // answerable - and it lifts itself clear of them. It stays on the shell's own layer (restack), so what lives under it
  // (a chat launcher at z-index 5000) is covered while the card is open, as the peek card has always done; lifting a
  // phone's full-width card over a chat bubble put it in the middle of the screen. Each bottom corner is hit-tested:
  // whatever answers there instead of the card is above it.
  function liftCard() {
    if (!isOpen || !nonModal) return;
    ui.wrap.style.setProperty("--wps-lift", "0px");
    const r = ui.dialog.getBoundingClientRect();
    let lift = 0;
    for (const [x, y] of [[r.left + 10, r.bottom - 10], [r.right - 10, r.bottom - 10], [(r.left + r.right) / 2, r.bottom - 4], [r.left + 10, r.bottom - 40], [r.right - 10, r.bottom - 40]]) {
      let n = document.elementFromPoint(Math.max(0, Math.min(innerWidth - 1, x)), Math.max(0, Math.min(innerHeight - 1, y)));
      if (!n || n === root || root.contains(n)) continue;
      while (n && n !== document.body && n !== document.documentElement && !/^(fixed|sticky)$/.test(getComputedStyle(n).position)) n = n.parentElement;
      if (!n || n === document.body || n === document.documentElement) continue;
      const b = n.getBoundingClientRect();
      // only what stands at the foot of the view; a sticky header further up is not in the way
      if (b.top > innerHeight * 0.55 && b.height < innerHeight * 0.4) lift = Math.max(lift, r.bottom - b.top + 8);
    }
    if (lift > 0) ui.wrap.style.setProperty("--wps-lift", `${Math.round(lift)}px`);
  }
  let liftTimer = 0;
  const liftSoon = () => { clearTimeout(liftTimer); liftTimer = setTimeout(liftCard, 200); };

  // ---------- open / close ----------
  let stackTimer = 0;
  // a card that leaves the store usable stays on the shell's own layer, under the cookie button (see liftCard)
  function restack() { if (isOpen) root.style.zIndex = consentBannerOpen() || nonModal ? "2147483000" : "2147483647"; }
  async function open(trigger) {
    if (isOpen) return;
    isOpen = true;
    // a card carried over from the page before (rules.eligibility, "standing") is the same card standing where it
    // stood: no entrance, and not a new view
    carried = trigger === "carried";
    if (ui.teaser) hideTeaser();
    if (!shadow) buildShell();
    if (!exposure || exposure.flushed) startExposure(trigger || "manual");
    const s = session(); s.shown = true; saveSession(s);
    if (!carried) { state.views = (state.views || 0) + 1; state.lastViewAt = now(); saveState(); }
    await ensureAssets();
    lastFocus = document.activeElement;
    ui.stage.textContent = "";
    ui.wrap.setAttribute("data-concept", concept);
    mounted = concepts[concept].mount(ui.stage, context()) || {};
    nonModal = concepts[concept].modal === false;
    ui.wrap.classList.toggle("is-nonmodal", nonModal);
    ui.dialog.setAttribute("aria-modal", nonModal ? "false" : "true");
    if (!nonModal) lockScroll();
    // a card that leaves the store usable stands on the pages that follow until the visitor closes it or signs up
    // (the user, 2026-12-10: "så man skal tage et aktivt valg omkring den"); close() takes the mark off. A dialog
    // cannot be walked away from, so it never stands. Nor does a ?wps= look on the store: the page after it is live, and
    // a tester's card must not follow them there and sign them up to the real list.
    if (nonModal && !OPTS.storePreview && OPTS.mode !== "preview") { const sn = session(); sn.standing = concept; saveSession(sn); }
    // while open nothing of the store's may sit on the sheet: the top z-index, and last in the body so that an
    // element with the same z-index (the cookie button) paints under us. Closed, the host is 0 x 0 and covers nothing.
    // A consent banner is the exception: one that arrives while the sheet is open (a ?wps= link opens it at once) must
    // be on top and answerable, so while it shows the host keeps its usual place in the stack.
    if (root.parentNode === document.body && document.body.lastElementChild !== root) document.body.appendChild(root);
    restack();
    // once a second: the stack, and for a card its lift - the store's cookie button can appear after the card has opened
    // (seen on the DE store 30/11: the card stood over it), and it must never be covered
    clearInterval(stackTimer); stackTimer = setInterval(() => { restack(); if (nonModal) liftCard(); }, 1000);
    watchViewport();
    // carried over, it is in place at once: no slide in (the class comes off once it stands, so a close still slides)
    ui.wrap.classList.toggle("is-carried", carried);
    ui.wrap.classList.add("is-open");
    // "carry", not "open": the store's dataLayer and the funnel see one opening per exposure, not one per page
    track(carried ? "carry" : "open");
    emit("open", { concept, carried });
    // focus the dialog itself, not the first field: a keyboard on a phone popping up uninvited is the opposite of
    // a gentle entrance. The experience may move focus once its own entrance is done. A card that leaves the store
    // usable takes no focus at all: the visitor may be typing in the store's own search.
    if (!nonModal) setTimeout(() => { try { (mounted.initialFocus || ui.dialog).focus({ preventScroll: true }); } catch (e) { ui.dialog.focus(); } }, reducedMotion ? 0 : 380);
    else {
      // lifted before the first paint when carried over, so it does not stand on the cookie button and then jump
      if (carried) { liftCard(); requestAnimationFrame(() => requestAnimationFrame(() => ui.wrap.classList.remove("is-carried"))); }
      else setTimeout(liftCard, reducedMotion ? 0 : 600);
      window.addEventListener("resize", liftSoon);
      window.addEventListener("scroll", liftSoon, { passive: true });
    }
  }

  function close(reason) {
    if (!isOpen) return;
    isOpen = false;
    // closed or signed up: an answer, so the card no longer stands on the next page
    const sn = session(); if (sn.standing) { delete sn.standing; saveSession(sn); }
    const subscribed = Boolean(state.subscribedAt);
    if (!subscribed && reason !== "link") { state.closes = (state.closes || 0) + 1; state.lastCloseAt = now(); state.lastCloseConcept = concept; saveState(); }
    track(`close_${reason || "button"}`);
    flush(subscribed ? "subscribed" : reason === "link" ? "link" : "closed");
    takeDown();
    // focus goes back only if it was moved here: a card took none unless the visitor clicked into it
    try { if (lastFocus && lastFocus.focus && (!nonModal || shadow.activeElement)) lastFocus.focus({ preventScroll: true }); } catch (e) { /* element gone */ }
    emit("close", { reason, subscribed });
    // a card closed without an answer may leave its teaser in the corner, once the card has gone
    if (!subscribed && reason !== "link") setTimeout(showTeaser, reducedMotion ? 0 : 460);
  }
  // the card off the page, nothing counted or remembered: close() after its bookkeeping, and a page the browser brings
  // back from its back/forward cache with a card the visitor has since answered on another page
  function takeDown() {
    isOpen = false;
    ui.wrap.classList.remove("is-open");
    unlockScroll();
    clearInterval(stackTimer); stackTimer = 0;
    if (viewportOff) viewportOff();
    window.removeEventListener("resize", liftSoon);
    window.removeEventListener("scroll", liftSoon);
    clearTimeout(liftTimer);
    setTimeout(() => {
      if (mounted && mounted.destroy) mounted.destroy(); mounted = null; ui.stage.textContent = "";
      if (!isOpen) root.style.zIndex = "2147483000";
    }, reducedMotion ? 0 : 420);
  }

  // ---------- consent banner and Klaviyo identification ----------
  function consentBannerOpen() {
    const b = document.getElementById("coiOverlay");
    if (!b) return false;
    const cs = getComputedStyle(b);
    return cs.display !== "none" && cs.visibility !== "hidden" && b.getAttribute("aria-hidden") !== "true";
  }
  function klaviyoIdentified() {
    return new Promise((resolve) => {
      const k = window.klaviyo;
      if (!k || typeof k.isIdentified !== "function") return resolve(false);
      const t = setTimeout(() => resolve(false), 1500);
      try { Promise.resolve(k.isIdentified()).then((v) => { clearTimeout(t); resolve(Boolean(v)); }, () => { clearTimeout(t); resolve(false); }); }
      catch (e) { clearTimeout(t); resolve(false); }
    });
  }

  // klaviyo.js comes with Tag Manager after the cookie banner, on 17 stores about 1.8 s into the page, while the boot
  // asks at about 0.5 s - so someone Klaviyo knows was shown the card there (found 2026-12-10). Asked again right before
  // anything is shown; on a store page that has it by then, the answer is quick.
  async function knownNow() {
    if (!knownToKlaviyo) knownToKlaviyo = await klaviyoIdentified();
    return knownToKlaviyo;
  }

  // ---------- triggers ----------
  function arm() {
    const s = session();
    s.pv = (s.pv || 0) + 1; saveSession(s);
    plan = R.triggerPlan(device, s.pv);
    if (plan.mode === "dialog") {
      const t0 = now();
      const timer = setTimeout(() => go("delay"), plan.delayMs);
      const onLeave = (e) => { if (e.clientY <= 0 && !e.relatedTarget && now() - t0 > 4000) go("exit"); };
      async function go(trigger) { clearTimeout(timer); document.removeEventListener("mouseout", onLeave); if (!isOpen && !session().shown && !(await knownNow()) && !isOpen) open(trigger); }
      if (plan.exitIntent) document.addEventListener("mouseout", onLeave);
    } else {
      let fired = false;
      const fire = async () => { if (fired) return; fired = true; window.removeEventListener("scroll", onScroll); clearTimeout(timer); if (!(await knownNow())) showPeek(); };
      const onScroll = () => { const h = document.documentElement; if ((h.scrollTop + innerHeight) / Math.max(1, h.scrollHeight) > plan.scrollRatio + 0.4 || h.scrollTop / Math.max(1, h.scrollHeight - innerHeight) > plan.scrollRatio) fire(); };
      const timer = setTimeout(fire, plan.delayMs);
      window.addEventListener("scroll", onScroll, { passive: true });
    }
  }

  // ---------- boot ----------
  // The app's control (api/signup/control.js), or null. A slow or failed read never holds the page up for long, and
  // null means the file decides, which keeps the live stores off.
  async function readControl() {
    if (!OPTS.controlUrl || typeof fetch !== "function" || typeof AbortController !== "function") return null;
    const abort = new AbortController();
    // 5 s (2.5 s until 2026-11-23): nothing is drawn while it waits and the popup waits 6 s anyway, so a slow answer
    // costs nothing, while a timed-out one switches the visitor off silently - seen once on CZ in a handful of loads
    const timer = setTimeout(() => abort.abort(), 5000);
    try {
      const res = await fetch(OPTS.controlUrl, { signal: abort.signal, credentials: "omit" });
      const json = res.ok ? await res.json() : null;
      return json && json.v === 1 ? json : null;
    } catch (e) { return null; } finally { clearTimeout(timer); }
  }

  async function boot() {
    await Promise.all([loadScript(`${BASE}core/rules.js`), loadScript(`${BASE}core/markets.js`)]);
    R = window.WestpackSignupRules; M = window.WestpackSignupMarkets;
    market = OPTS.market ? M.MARKETS[OPTS.market] : R.resolveMarket(location.pathname, M.MARKETS);
    // a staging store runs as a live one will, but nothing it collects reaches a real list or the live funnel
    const staging = (M.STAGING_HOSTS || []).includes(location.hostname);
    if (staging && market) {
      OPTS.test = true;
      const here = (u) => String(u).replace("https://www.westpack.com", location.origin);
      market = Object.assign({}, market, { storeUrl: here(market.storeUrl), privacyUrl: here(market.privacyUrl), boxesUrl: here(market.boxesUrl) });
    }
    if (resetAsked) { local.remove(R.STATE_KEY); sess.remove(R.SESSION_KEY); }
    // What runs is set on the app's Signup page. core/markets.js (LIVE, CURRENT) is the fallback when that cannot be
    // read, and it keeps the live stores off. Off, the tag does nothing but answer ?wps=preview.
    const ctl = market && OPTS.mode !== "preview" && !OPTS.storePreview ? await readControl() : null;
    const side = ctl && (staging ? ctl.staging : ctl.live);
    const on = side ? Boolean(side.on && (staging || !side.markets || side.markets[market.market] !== false)) : M.LIVE || staging;
    // an experience out of its season (the New Year sale after 3 January) gives way to the file's CURRENT
    const runs = side && R.CONCEPT_IDS.includes(side.current) && R.inSeason(side.current, new Date()) ? side.current : "";
    const weights = runs ? { [runs]: 1 } : market && market.concepts;
    if (!market || (!(on && market.enabled) && OPTS.mode !== "preview" && !OPTS.storePreview)) return;
    // A browser that refuses storage (every cookie blocked) cannot keep a close or a showing, so the card came back on
    // every page however often it was closed (found 2026-12-10). Such a visitor is left alone; a ?wps= look still opens.
    if (OPTS.mode !== "preview" && !OPTS.storePreview && !storageWorks()) return;
    state = R.parseState(local.get(R.STATE_KEY));
    reducedMotion = Boolean(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
    device = R.deviceClass(innerWidth, Boolean(window.matchMedia && matchMedia("(pointer: coarse)").matches));
    if (R.isEmailVisit(location.search)) { state.emailVisitAt = now(); saveState(); }
    const pick = R.assignConcept(state, weights, Math.random(), OPTS.concept);
    concept = pick.concept;
    if (!concept) return;
    if (pick.assigned) { state.concept = concept; state.assignedAt = now(); saveState(); }
    await loadScript(`${BASE}core/copy/${market.lang}.js`);
    COPY = window.WestpackSignupCopy[market.lang];
    emit("ready", { market: market.market, concept });
    if (OPTS.mode === "preview") return;
    if (OPTS.storePreview) {
      // straight to the experience, once the cookie banner has been answered
      while (consentBannerOpen()) await new Promise((r) => setTimeout(r, 500));
      open("preview");
      return;
    }
    if (!OPTS.autostart) return;

    const identified = await klaviyoIdentified();
    knownToKlaviyo = identified;
    const check = () => R.eligibility(state, {
      now: now(), excludedPath: R.isExcludedPath(location.pathname), emailVisit: R.isEmailVisit(location.search),
      identified, shownThisSession: Boolean(session().shown), standing: session().standing === concept, consentBannerOpen: consentBannerOpen(),
    });
    let verdict = check();
    // the cookie banner sits at the top of the page's stack; wait for the visitor's choice, then start counting
    while (!verdict.ok && verdict.retry) { await new Promise((r) => setTimeout(r, 1000)); verdict = check(); }
    emit("eligibility", verdict);
    // left open and unanswered on the page before: it is there again at once, with no delay and no entrance
    if (verdict.ok && verdict.reason === "standing") { open("carried"); return; }
    if (verdict.ok) { arm(); return; }
    // the card stays away for its cool-down; a teaser left by the last close stands in the corner meanwhile
    if (!teaserOk()) return;
    while (consentBannerOpen()) await new Promise((r) => setTimeout(r, 1000));
    setTimeout(async () => { if (!(await knownNow())) showTeaser(); }, 1500);
  }

  // Leaving the page with a standing card open hands the exposure on to the next page ("carried"); a dialog left open,
  // or a peek left showing, is abandoned. Signed up and gone before the thank-you closed itself is a signup.
  window.addEventListener("pagehide", () => {
    if (!exposure || exposure.flushed) return;
    if (isOpen && state && state.subscribedAt) return flush("subscribed");
    flush(isOpen ? (nonModal && session().standing === concept ? "carried" : "abandoned") : peekShown ? "abandoned" : "not_opened");
  });
  // back to a page the browser kept whole (back/forward cache): the card is still open, but its record was sent on the
  // way out, so it goes on as a carried record - otherwise a close or a signup made there would never be counted
  // A card the visitor closed or signed up on, on a later page, is taken down quietly: the answer was given there.
  window.addEventListener("pageshow", (e) => {
    if (!e.persisted || !isOpen) return;
    state = R.parseState(local.get(R.STATE_KEY));
    if (nonModal && (session().standing !== concept || state.subscribedAt)) { takeDown(); return; }
    if (exposure && exposure.flushed) { startExposure("carried"); track("carry"); }
  });

  window.WestpackSignup = {
    version: "1.0.0",
    registerConcept(id, def) { concepts[id] = def; },
    open(id, trigger) { if (id && R.CONCEPT_IDS.includes(id)) concept = id; return open(trigger || "manual"); },
    peek(id) { if (id && R.CONCEPT_IDS.includes(id)) concept = id; return showPeek(); },
    teaser(id) { if (id && R.CONCEPT_IDS.includes(id)) concept = id; return showTeaser(OPTS.mode === "preview"); },
    close, on(name, fn) { (listeners[name] = listeners[name] || []).push(fn); },
    reset() { local.remove("wps:v1"); sess.remove("wps:session:v1"); },
    get state() { return state; }, get market() { return market; }, get concept() { return concept; },
    ready: null,
  };
  window.WestpackSignup.ready = (document.body ? Promise.resolve() : new Promise((r) => addEventListener("DOMContentLoaded", r))).then(boot).catch((e) => { if (OPTS.mode === "preview") console.error("WestpackSignup", e); });
})();
