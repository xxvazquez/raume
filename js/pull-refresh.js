// Global pull-to-refresh (touch only): pulling down at the very top of any
// page reloads it -- the same "everything's current now" a native app's
// pull-to-refresh gives me, not a background ping that leaves the page as
// it was. A plain reload already gets both halves on its own: sw.js's
// navigation handler is network-first, so it fetches whatever's actually
// deployed right now (a new git push included) instead of a cached shell;
// and that fresh page's own normal boot flow re-fetches a signed-in
// account's data from Supabase the same way every load already does. So
// this only needs to drive the gesture + a short "Refreshing…" hold, plus a
// best-effort nudge at the service worker so its own precache is current
// too (offline support for whatever just got fetched, not just this load).
//
// Only a drag on the page itself counts. One that starts inside an open
// sheet or other fixed overlay, a drawing surface (touch-action: none --
// the writing pad's downward strokes used to reload the app mid-kanji), or
// a nested area that scrolls on its own belongs to that, never to this.
window.RaumeStudy = window.RaumeStudy || {};
(function () {
  "use strict";

  var THRESHOLD = 64; // px of pull before release triggers a refresh
  var HOLD_MS = 500;  // minimum "Refreshing…" time before reload, so it never just flashes
  // A plain tap always carries a few px of incidental finger drift -- below
  // this, don't claim the gesture yet (no preventDefault, no state change).
  // Once any touchmove calls preventDefault(), most browsers drop the
  // synthetic click that would otherwise fire on touchend, so claiming the
  // gesture on the very first fractional-pixel move was silently swallowing
  // taps on anything near the top of the page (the romaji reveal button,
  // row ⓘ, etc. -- any control, not just one) while scrolled to the
  // very top, exactly where a reader is likeliest to tap right after a page
  // loads.
  var TAP_TOLERANCE = 10;

  var startY = null;
  var state = "idle"; // idle | pulling | ready | busy
  var bar = null, textEl = null;

  function ensureBar() {
    if (bar) return bar;
    bar = document.createElement("div");
    bar.className = "pull-refresh";
    bar.innerHTML =
      '<span class="pull-refresh-spinner" aria-hidden="true"></span>' +
      '<span class="pull-refresh-text" role="status" aria-live="polite"></span>';
    document.body.insertBefore(bar, document.body.firstChild);
    textEl = bar.querySelector(".pull-refresh-text");
    return bar;
  }

  function setState(next, label) {
    state = next;
    ensureBar();
    bar.className = "pull-refresh" + (next === "idle" ? "" : " pull-refresh-" + next);
    textEl.textContent = label || "";
  }

  // True when the touch starts inside something that owns its own vertical
  // drag: a fixed overlay (any open sheet, menu or scrim), an element with
  // touch-action: none, or a scroller that actually overflows.
  function insideOwnGesture(node) {
    for (var el = node; el && el.nodeType === 1 && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      var cs = window.getComputedStyle(el);
      if (cs.position === "fixed" || cs.touchAction === "none") return true;
      if ((/auto|scroll/.test(cs.overflowY) && el.scrollHeight > el.clientHeight) ||
          (/auto|scroll/.test(cs.overflowX) && el.scrollWidth > el.clientWidth)) return true;
    }
    return false;
  }

  function onTouchStart(e) {
    // Ignore a new gesture while a refresh is already in flight (busy) --
    // the page is about to reload out from under it regardless. Also never
    // track a gesture that starts on a tappable control (a button, a link,
    // a field or its label, a word that opens its romaji) --
    // TAP_TOLERANCE below still isn't enough headroom for every real
    // thumb's drift, and standalone iOS PWAs -- no browser chrome to absorb
    // the first bit of the gesture -- are worse for this than a regular
    // Safari tab. A deliberate pull essentially never starts with a finger
    // already on one of these, so refusing to track from there costs
    // nothing and guarantees this code can never compete with a tap.
    var onControl = e.target.closest && e.target.closest('button, a, input, textarea, select, label, [role="button"], .jpword[data-romaji]');
    if (onControl || window.scrollY > 0 || e.touches.length !== 1 || state === "busy" || insideOwnGesture(e.target)) {
      startY = null;
      return;
    }
    startY = e.touches[0].clientY;
  }

  function onTouchMove(e) {
    if (startY == null) return;
    var dy = e.touches[0].clientY - startY;
    if (dy <= 0 || window.scrollY > 0) {
      startY = null;
      if (state === "pulling" || state === "ready") setState("idle");
      return;
    }
    if (dy < TAP_TOLERANCE && state === "idle") return; // could still just be a tap
    // Only now is this clearly a downward pull at the top -- safe to take
    // over from the browser's own scroll/bounce for this gesture.
    e.preventDefault();
    setState(dy >= THRESHOLD ? "ready" : "pulling", dy >= THRESHOLD ? "Release to refresh" : "Pull to refresh");
  }

  function onTouchEnd() {
    if (state === "ready") runRefresh();
    else if (state === "pulling") setState("idle");
    startY = null;
  }

  // iOS cancels a touch when the system takes it over (a notification, the
  // home gesture, a call): that's never a release, so the bar just goes away.
  function onTouchCancel() {
    if (state === "pulling" || state === "ready") setState("idle");
    startY = null;
  }

  function runRefresh() {
    setState("busy", "Refreshing…");
    // Best-effort: forces the browser to re-check sw.js right now instead of
    // waiting for its normal (up to 24h) background check, so a just-pushed
    // deploy's assets are precached for offline use too, not only fetched
    // for this one load. Never blocks the reload below on it -- the
    // network-first navigation fetch gets the latest page either way.
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.getRegistration()
        .then(function (reg) { if (reg) reg.update(); })
        .catch(function () {});
    }
    setTimeout(function () { window.location.reload(); }, HOLD_MS);
  }

  document.addEventListener("touchstart", onTouchStart, { passive: true });
  document.addEventListener("touchmove", onTouchMove, { passive: false });
  document.addEventListener("touchend", onTouchEnd, { passive: true });
  document.addEventListener("touchcancel", onTouchCancel, { passive: true });
})();
