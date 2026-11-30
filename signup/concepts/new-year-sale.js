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
 * logo og sådan"): a festive band in the store's red across the top, the logo on a white tab in it so it stands as it
 * is, gold and white confetti and small sparkles in the band and a sheen passing across it; a seal in gold foil with
 * the coming year stamped over the band's edge, and as it lands a pop of confetti from it. The form stays calm and
 * white; the red button glints now and then. On a phone the band and the pop stay, the drifting and the sheen do not.
 *
 * Never "exclusive", "first", "before anyone" or "early access": the sale is on the store for everyone; the email only
 * says when it starts (the user, 2026-11-27). It runs until 3 January (rules.inSeason): once the sale has started,
 * "when it starts" is no longer true, so a store left on it gets Logo studio by itself.
 */
(function () {
  const CHECK = '<svg viewBox="0 0 48 48" width="40" height="40" aria-hidden="true"><circle cx="24" cy="24" r="22" fill="none" stroke="currentColor" stroke-width="2.5" opacity=".3"/><path class="ny-check-path" d="M14 25l7 7 13-15" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ENVELOPE = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="3" y="5.5" width="18" height="13" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4 7.5l8 6 8-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  // confetti drifting in the red band, placed by hand: [left %, top %, colour, shape, turn deg, delay s]
  const BAND = [[34, 18, "gold", "strip", 24, 0], [42, 70, "white", "dot", 0, 0.8], [50, 26, "gold", "dot", 0, 1.6], [57, 64, "white", "strip", -32, 0.4],
    [63, 14, "gold", "strip", 62, 1.2], [46, 44, "deep", "strip", -14, 2], [38, 82, "gold", "strip", 40, 2.4], [55, 86, "white", "dot", 0, 1]];
  // small sparkles in the band: [left %, top %, size px, delay s]
  const SPARKS = [[30, 30, 10, 0], [61, 72, 8, 1.1], [48, 12, 7, 2.2]];
  // the pop of confetti as the seal lands: [angle deg, distance px, colour, shape]
  const POP = Array.from({ length: 16 }, (_, i) => [i * 22.5 + ((i * 7) % 11), 46 + ((i * 13) % 5) * 9, ["gold", "red", "gold", "white", "deep"][i % 5], i % 3 ? "strip" : "dot"]);
  // the celebration after a signup, across the card: [left %, delay s, fall s, colour, shape, sway px]
  const SHOWER = Array.from({ length: 22 }, (_, i) => [
    (i * 37 + 9) % 100, ((i * 7) % 10) / 24, 1.5 + ((i * 13) % 8) / 10, ["red", "gold", "ink", "red", "gold"][i % 5], i % 3 ? "strip" : "dot", ((i % 7) - 3) * 7,
  ]);

  // the coming New Year: in November and December the next one, in January this one
  function comingYear(now) { return now.getMonth() >= 10 ? now.getFullYear() + 1 : now.getFullYear(); }

  function mount(stage, ctx) {
    const { el, copy, shell } = ctx;
    const phone = ctx.device !== "desktop";

    // the field and the button stacked: a card this narrow has no room for both on one line
    const form = ctx.signupForm({ compact: true, onSuccess: () => done() });
    form.input.setAttribute("enterkeyhint", "send");

    const band = el("div", { class: "ny-band" }, [
      el("span", { class: "ny-band-sky", "aria-hidden": "true" }, [
        ...BAND.map(([x, y, colour, shape, turn, delay]) => el("span", { class: `ny-fleck is-${colour} is-${shape}`, style: `--x:${x}%;--y:${y}%;--turn:${turn}deg;--delay:${delay}s` })),
        ...SPARKS.map(([x, y, s, delay]) => el("span", { class: "ny-spark", style: `--x:${x}%;--y:${y}%;--s:${s}px;--delay:${delay}s` })),
        el("span", { class: "ny-sheen" }),
      ]),
      // the store's own logo, as its header draws it, on a white tab so it stands as it is
      el("span", { class: "ny-logo-tab" }, [el("img", { class: "ny-logo", src: ctx.asset("brand/westpack-logo.svg"), alt: "", width: "91", height: "50", decoding: "async" })]),
    ]);
    const seal = el("span", { class: "ny-seal", "aria-hidden": "true" }, [
      el("span", { class: "ny-pop" }, POP.map(([angle, dist, colour, shape]) =>
        el("span", { class: `ny-bit is-${colour} is-${shape}`, style: `--dx:${(Math.cos(angle * Math.PI / 180) * dist).toFixed(1)}px;--dy:${(Math.sin(angle * Math.PI / 180) * dist).toFixed(1)}px;--turn:${angle * 2}deg` }))),
      el("span", { class: "ny-seal-ring" }),
      el("span", { class: "ny-seal-face" }, [el("span", { class: "ny-seal-star", text: "✦" }), el("span", { class: "ny-seal-year", text: String(comingYear(new Date())) })]),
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

    function done() {
      card.classList.add("is-done");
      ask.hidden = true;
      doneView.hidden = false;
      doneView.focus({ preventScroll: true });
      if (ctx.reducedMotion) return;
      const shower = el("div", { class: "ny-shower", "aria-hidden": "true" }, (phone ? SHOWER.filter((s, i) => i % 2 === 0) : SHOWER).map(([x, delay, d, colour, shape, sway]) =>
        el("span", { class: `ny-drop is-${colour} is-${shape}`, style: `--x:${x}%;--delay:${delay}s;--d:${d}s;--sway:${sway}px` }, [el("i")])));
      card.appendChild(shower);
      setTimeout(() => shower.remove(), 3600);
      // a card that has said thank you steps aside by itself
      setTimeout(() => ctx.close("done"), 7000);
    }

    // a card takes no focus when it arrives (the shell leaves focus where the visitor had it)
    return { initialFocus: null };
  }

  function peekVisual(ctx) {
    return ctx.el("span", { class: "ny-peek-mail" }, [ctx.svg(ENVELOPE)]);
  }

  window.WestpackSignup.registerConcept("new-year-sale", { mount, peekVisual, modal: false });
})();
