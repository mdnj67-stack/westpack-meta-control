/**
 * Logo studio - the one line the store page carries:
 *
 *   <div id="westpack-logo-studio"></div><script src="https://project-4fcxa.vercel.app/logo-studio/embed.js" async></script>
 *
 * It adds the studio's stylesheet and starts the studio from the same address it was itself loaded from, so the
 * store never needs to change when the studio does. A second copy of the line does nothing.
 */
(function () {
  if (window.__westpackLogoStudio) return;
  window.__westpackLogoStudio = true;
  var me = document.currentScript && document.currentScript.src;
  var base = me ? me.replace(/embed\.js(\?.*)?$/, "") : "https://project-4fcxa.vercel.app/logo-studio/";
  var v = "?v=20261211";
  var css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = base + "studio.css" + v;
  document.head.appendChild(css);
  var mod = document.createElement("script");
  mod.type = "module";
  mod.crossOrigin = "anonymous";
  mod.src = base + "app.js" + v;
  document.head.appendChild(mod);
})();
