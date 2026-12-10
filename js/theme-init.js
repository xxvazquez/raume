// Runs in <head>, before first paint, so the page never flashes the wrong
// theme. Two attributes on <html>: data-theme-choice is what the user picked
// ("system" | "light" | "dark"; absent storage = system), data-theme is the
// resolved light/dark that the CSS actually keys off. The rest of the theme
// logic (the toggle, live OS-change following, persistence) lives in
// js/vocab/interactions.js.
(function () {
  "use strict";
  var choice;
  try {
    choice = window.localStorage && localStorage.getItem("raume-theme");
  } catch (e) { choice = null; }
  if (choice !== "light" && choice !== "dark") choice = "system";
  var resolved = choice === "system"
    ? ((window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light")
    : choice;
  document.documentElement.setAttribute("data-theme", resolved);
  document.documentElement.setAttribute("data-theme-choice", choice);
  // The palette (Settings › Palette); none stored, or one css/site.css has
  // no values for, is Mist.
  try {
    var palette = window.localStorage && localStorage.getItem("raume-palette");
    if (palette && /^[a-z]+$/.test(palette)) document.documentElement.setAttribute("data-palette", palette);
  } catch (e) {}
  // The wide window's sidebar, hidden on this device (interactions.js has
  // the toggle) -- set here too, so it never shows for a frame first.
  try {
    if (window.localStorage && localStorage.getItem("raume-sidebar") === "hidden") document.documentElement.setAttribute("data-sidebar", "hidden");
  } catch (e) {}
})();

// iOS Safari zooms the page whenever a text field under 16px gets focus,
// which used to force every field in the app up to 16px -- bigger than the
// 14px text around it. maximum-scale=1 turns that auto-zoom off; since iOS 10
// Safari ignores it for the user's own pinch-zoom, so zooming stays
// available. Added on iOS only: elsewhere maximum-scale can block pinch-zoom,
// and nothing else auto-zooms on focus anyway.
(function () {
  "use strict";
  var ua = navigator.userAgent || "";
  var iOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (!iOS) return;
  var meta = document.querySelector('meta[name="viewport"]');
  if (meta && !/maximum-scale/.test(meta.content)) meta.content += ",maximum-scale=1";

  // Dynamic Type: the iPhone's text size. WebKit's -apple-system-body font
  // is 17px at the default size and follows the setting, so its ratio to 17
  // becomes --dt, which css/site.css scales every type token by (kept
  // between .88 and 1.35 -- the largest accessibility sizes stop there, as
  // an iOS app's bars do, so rows and controls still fit). Read off <html>
  // for a moment, then the inline font is gone again; --dt goes in a
  // constructed sheet (no style attribute -- the CSP and the markup stay
  // clean). Read again on coming back to the app, where the setting is changed.
  if (!("adoptedStyleSheets" in document) || typeof CSSStyleSheet !== "function") return;
  var sheet;
  try { sheet = new CSSStyleSheet(); } catch (e) { return; }
  document.adoptedStyleSheets = document.adoptedStyleSheets.concat([sheet]);
  function readTextSize() {
    var html = document.documentElement;
    html.style.font = "-apple-system-body";
    // Only WebKit knows the font; anywhere else (a browser that only looks
    // like an iPad) it's rejected, and the size read would be a default.
    var known = !!html.style.font;
    var px = known ? parseFloat(window.getComputedStyle(html).fontSize) : 0;
    html.removeAttribute("style");
    var dt = px > 0 ? Math.min(1.35, Math.max(0.88, px / 17)) : 1;
    sheet.replaceSync(":root { --dt: " + (Math.round(dt * 100) / 100) + "; }");
  }
  readTextSize();
  document.addEventListener("visibilitychange", function () { if (!document.hidden) readTextSize(); });
})();
