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
 * and the seal strikes. That is all a signup does: the fireworks over the store that used to follow it (night falling
 * over the page, the logo written in sparks) were taken out on 2026-12-10 at the user's word ("Den der animation efter
 * sign up med fyrværkeri skal vi slette"). Do not bring them back.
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
    const card = el("div", { class: ctx.carried ? "ny is-carried" : "ny" }, [band, seal, el("div", { class: "ny-body" }, [ask, doneView])]);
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

    function done() {
      card.classList.add("is-done");
      ask.hidden = true;
      doneView.hidden = false;
      doneView.focus({ preventScroll: true });
      // midnight: the hands go to twelve (the class rule takes over from the typed countdown)
      for (const h of Object.values(hands)) if (h) h.style.transform = "";
      seal.classList.remove("is-counting", "is-ready");
      // a card that has said thank you steps aside by itself
      setTimeout(() => ctx.close("done"), 7000);
    }

    // a card takes no focus when it arrives (the shell leaves focus where the visitor had it)
    return { initialFocus: null };
  }

  // the teaser left in the corner when the card is closed (rules.teaserAllowed): the seal, small, with its clock
  function teaserVisual(ctx) {
    const { el } = ctx;
    return el("span", { class: "ny-tseal" }, [el("span", { class: "ny-seal-sparks" }), el("span", { class: "ny-seal-ring" }), el("span", { class: "ny-seal-face" }, [ctx.svg(CLOCK)])]);
  }

  window.WestpackSignup.registerConcept("new-year-sale", { mount, teaserVisual, modal: false });
})();
