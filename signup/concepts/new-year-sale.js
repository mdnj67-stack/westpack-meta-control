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
 * On brand (2026-11-30, "kan vi visuelt gøre det mere on brand"): Westpack's own web shop, read off the live store - a
 * white card, Inter, near-black bold headings, the store's red (#D10A11) for the thin line along the top (the red rule
 * across the top of westpack.com), the button and nothing much else, fields bordered #E0E0E0 with 6px corners, the
 * store's own logo, and its green (#449A0F, its "✓ ready to order" ticks) for the thank-you. What makes it New Year is
 * one object: a seal in red foil - the brand's red, in the logo module's metallic red - with the coming year, stamped
 * onto the card as it arrives and glinting now and then, a few flecks of confetti beside it, and on signup the seal
 * turning over and a little confetti falling across the card.
 *
 * Never "exclusive", "first", "before anyone" or "early access": the sale is on the store for everyone; the email only
 * says when it starts (the user, 2026-11-27). It runs until 3 January (rules.inSeason): once the sale has started,
 * "when it starts" is no longer true, so a store left on it gets Logo studio by itself.
 */
(function () {
  const CHECK = '<svg viewBox="0 0 48 48" width="40" height="40" aria-hidden="true"><circle cx="24" cy="24" r="22" fill="none" stroke="currentColor" stroke-width="2.5" opacity=".3"/><path class="ny-check-path" d="M14 25l7 7 13-15" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ENVELOPE = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="3" y="5.5" width="18" height="13" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4 7.5l8 6 8-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  // flecks of confetti round the seal, placed by hand: [x px from the seal's centre, y px, colour, shape, turn deg, delay s]
  const FLECKS = [[-44, -12, "red", "strip", 28, 0], [-36, 14, "gold", "dot", 0, 0.9], [-58, 4, "ink", "dot", 0, 1.7],
    [32, -16, "gold", "strip", -38, 0.5], [-24, -22, "grey", "strip", 64, 1.3], [-66, -16, "gold", "strip", -12, 2.1]];
  // the celebration after a signup, across the card: [left %, delay s, fall s, colour, shape, sway px]
  const SHOWER = Array.from({ length: 22 }, (_, i) => [
    (i * 37 + 9) % 100, ((i * 7) % 10) / 24, 1.5 + ((i * 13) % 8) / 10, ["red", "gold", "ink", "red", "grey"][i % 5], i % 3 ? "strip" : "dot", ((i % 7) - 3) * 7,
  ]);

  // the coming New Year: in November and December the next one, in January this one
  function comingYear(now) { return now.getMonth() >= 10 ? now.getFullYear() + 1 : now.getFullYear(); }

  function mount(stage, ctx) {
    const { el, copy, shell } = ctx;
    const phone = ctx.device !== "desktop";

    // the field and the button stacked: a card this narrow has no room for both on one line
    const form = ctx.signupForm({ compact: true, onSuccess: () => done() });
    form.input.setAttribute("enterkeyhint", "send");

    const seal = el("span", { class: "ny-seal", "aria-hidden": "true" }, [
      el("span", { class: "ny-seal-ring" }),
      el("span", { class: "ny-seal-face" }, [el("span", { class: "ny-seal-star", text: "✦" }), el("span", { class: "ny-seal-year", text: String(comingYear(new Date())) })]),
    ]);
    const flecks = el("span", { class: "ny-flecks", "aria-hidden": "true" }, FLECKS.map(([x, y, colour, shape, turn, delay]) =>
      el("span", { class: `ny-fleck is-${colour} is-${shape}`, style: `--x:${x}px;--y:${y}px;--turn:${turn}deg;--delay:${delay}s` })));
    // the store's own logo, as its header draws it; the dialog's label already names Westpack's newsletter
    const head = el("div", { class: "ny-head" }, [
      el("img", { class: "ny-logo", src: ctx.asset("brand/westpack-logo.svg"), alt: "", width: "91", height: "50", decoding: "async" }),
      el("span", { class: "ny-seal-spot" }, [flecks, seal]),
    ]);
    const ask = el("div", { class: "ny-ask" }, [
      el("p", { class: "ny-kicker", text: shell.dialogLabel }),
      el("h2", { class: `wps-title ny-title${copy.title.length > 78 ? " is-long" : ""}`, text: copy.title }),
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
    const card = el("div", { class: "ny" }, [head, ask, doneView]);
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
