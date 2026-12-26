// Applies the saved display settings before first paint, so nothing flashes. A file rather than an
// inline script, which Tauri's Content-Security-Policy (script-src 'self') would block. The keys
// and allowlists match src/lib/display.ts, including migration from legacy localzerosql.theme.
(function () {
  var d = document.documentElement, s = null;
  try { s = window.localStorage; } catch (e) { s = null; }
  function g(k) { try { return s ? s.getItem(k) : null; } catch (e) { return null; } }
  var t = g("lzs:theme");
  if (!t) {
    var legacy = g("localzerosql.theme");
    if (legacy === "light" || legacy === "dark") t = legacy;
  }
  var h = g("lzs:header"), n = g("lzs:density"), z = g("lzs:text-size"), b = g("lzs:button-size");
  var prefersDark = false;
  try {
    prefersDark = !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  } catch (e) {}
  var shown = ["light", "dark", "oled", "contrast", "terminal", "paper", "fluent"].indexOf(t) >= 0 ? t : (prefersDark ? "dark" : "light");
  d.setAttribute("data-theme", shown);
  var light = shown === "light" || shown === "contrast" || shown === "paper";
  d.classList.toggle("light", light);
  d.classList.toggle("dark", !light);
  if (h === "compact") d.setAttribute("data-header", h);
  if (["compact", "cozy"].indexOf(n) >= 0) d.setAttribute("data-density", n);
  if (["75", "90", "115", "130"].indexOf(z) >= 0) d.setAttribute("data-text", z);
  if (["medium", "small"].indexOf(b) >= 0) d.setAttribute("data-buttons", b);
})();
