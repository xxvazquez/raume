// Registers the service worker for offline support, self-updating and PWA
// installability on Android/Chrome (and, at the bottom, asks for persistent storage).
// Split out from app.js so the main app logic stays untouched by this. iOS Safari ignores service-worker-based install
// prompts but still benefits from the offline caching once a page is
// visited, and "Add to Home Screen" there is driven by the manifest +
// apple-touch-icon/meta tags in index.html instead.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('sw.js').then(watchForUpdates).catch(function () {
      // Offline support is a progressive enhancement -- if registration
      // fails (unsupported browser, blocked, etc.) the site still works.
    });
  });
}

// Updating itself. A home-screen app can stay open in memory for days, so a
// new deploy only reached me through pull-to-refresh. Now each time the app
// comes back on screen it asks for a newer sw.js; the new worker takes over
// on its own (skipWaiting + claim), and the page reloads into it -- but only
// right after coming back and only at rest: never mid-review, mid-game or
// mid-puzzle, in the note editor, with a sheet open, a field focused or a
// search typed (a reload would drop it). Otherwise it waits for the next
// return. Pull-to-refresh stays as the manual way. RaumeStudy.appUpdate
// holds the at-rest check and the reload, so the smoke test can drive both.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.appUpdate = {
  atRest: function () {
    var b = document.body;
    if (!b) return false;
    if (b.querySelector('#flashcardsPage:not([hidden]) :is(.fc-review-card, .fc-session-done, #fcXwBack)')) return false;
    if (b.querySelector('#notesPage:not([hidden]) .rw-editor')) return false;
    var dialogs = b.querySelectorAll('[role="dialog"], [role="alertdialog"]');
    for (var i = 0; i < dialogs.length; i++) {
      if (!dialogs[i].closest('[hidden]') && dialogs[i].getClientRects().length) return false;
    }
    // A search kept on any page, the one on screen or one left behind it.
    var searches = b.querySelectorAll('input[type="search"]');
    for (var j = 0; j < searches.length; j++) if (searches[j].value.trim()) return false;
    var a = document.activeElement;
    if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return false;
    return true;
  },
  reload: function () { window.location.reload(); }
};
function watchForUpdates(reg) {
  var sw = navigator.serviceWorker;
  // The very first install also fires controllerchange; that page already
  // runs the newest code, so only a worker replacing another counts.
  var hadController = !!sw.controller;
  var pending = false;
  var returnedAt = Date.now();
  var RETURN_WINDOW_MS = 15000;

  function tryReload() {
    if (!pending || document.hidden) return;
    var app = window.RaumeStudy.appUpdate;
    if (Date.now() - returnedAt > RETURN_WINDOW_MS || !app.atRest()) return;
    pending = false;
    app.reload();
  }
  sw.addEventListener('controllerchange', function () {
    if (!hadController) { hadController = true; return; }
    pending = true;
    tryReload();
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    returnedAt = Date.now();
    if (pending) tryReload();
    else reg.update().catch(function () {});
  });
}

// Everything a guest has -- and a signed-in reader's not-yet-synced changes --
// lives in this site's storage. Ask the browser to keep it rather than clear
// it when the device runs low on space (granted silently to an installed
// app in Chrome and Safari; elsewhere it may simply be declined).
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persisted().then(function (kept) {
    if (!kept) return navigator.storage.persist();
  }).catch(function () {});
}
