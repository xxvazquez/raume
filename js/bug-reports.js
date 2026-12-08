// =========================================================================
// Report a Problem (RaumeStudy.bugReports) -- the account menu's last row
// and the Help page's card. One glass sheet with three screens: a new
// report (where it happened, already filled in; what went wrong; an
// optional screenshot from Photos), My Reports (Open | Fixed, a circle to
// tick one off, Copy All to take them to wherever I fix things), and one
// report in full.
//
// Signed in, the account is where reports live (Supabase `bug_reports`,
// own rows only); one sent offline waits on this device (its id made here,
// so a retry can't send it twice) and goes up the next time the sheet
// opens or the connection comes back. As a guest they stay on this device.
// The two never mix, as everywhere else. A screenshot is shrunk to a JPEG
// of at most 1600px on its long side before it's kept anywhere.
// =========================================================================
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.bugReports = (function () {
  "use strict";

  var shared = window.RaumeStudy.shared;
  var esc = shared.escapeHtml;
  var fc = window.RaumeStudy.flashcards || {};
  var dataOps = fc.dataOps;
  var store = fc.store;

  var KEY = "raume-bug-reports";
  var SHOT_MAX = 1600, SHOT_QUALITY = 0.72;
  var LIST_COLS = "id, screen, body, device, build, has_screenshot, fixed, created_at, fixed_at";

  function user() { return dataOps && dataOps.currentUser ? dataOps.currentUser() : null; }
  function client() { return dataOps && dataOps.getClient ? dataOps.getClient() : null; }
  function timed(p, label) { return dataOps && dataOps.withTimeout ? dataOps.withTimeout(p, label, 20000) : p; }
  function newId() {
    if (store && store.uuid) return store.uuid();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0;
      return (c === "x" ? r : (r & 3 | 8)).toString(16);
    });
  }

  // ---------------------------------------------------------------------
  // This device's copy: a guest's reports, and a signed-in account's
  // reports still waiting to go up (`uid` set) -- one list. In IndexedDB
  // ("raume-bug-reports"), not localStorage: a few screenshots there would
  // eat the room the guest flashcard cache needs. localStorage only where
  // IndexedDB won't open. Reads resolve [] and writes false on failure.
  // ---------------------------------------------------------------------
  function idbBackend() {
    var dbp = new Promise(function (resolve, reject) {
      try {
        var req = window.indexedDB.open(KEY, 1);
        req.onupgradeneeded = function () { req.result.createObjectStore("kv"); };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      } catch (e) { reject(e); }
    });
    function run(mode, fn) {
      return dbp.then(function (db) {
        return new Promise(function (resolve, reject) {
          var t = db.transaction("kv", mode), out = {};
          fn(t.objectStore("kv"), out);
          t.oncomplete = function () { resolve(out.value); };
          t.onerror = t.onabort = function () { reject(t.error); };
        });
      });
    }
    return {
      get: function () { return run("readonly", function (st, out) { var r = st.get("all"); r.onsuccess = function () { out.value = r.result; }; }); },
      put: function (list) { return run("readwrite", function (st) { st.put(list, "all"); }); }
    };
  }
  var lsBackend = {
    get: function () { return Promise.resolve(JSON.parse(window.localStorage.getItem(KEY) || "[]")); },
    put: function (list) { window.localStorage.setItem(KEY, JSON.stringify(list)); return Promise.resolve(); }
  };
  var backend = null;
  function local() {
    if (!backend) backend = window.indexedDB ? idbBackend() : lsBackend;
    return backend;
  }
  function loadLocal() {
    var b = local();
    return Promise.resolve().then(b.get).catch(function () {
      if (b === lsBackend) return [];
      backend = lsBackend;
      return lsBackend.get().catch(function () { return []; });
    }).then(function (list) {
      return Array.isArray(list) ? list.filter(function (r) { return r && r.id && typeof r.body === "string"; }) : [];
    });
  }
  function saveLocal(list) {
    return Promise.resolve(list).then(local().put).then(function () { return true; }, function () { return false; });
  }

  // Where I am, in the app's own words: "Practice › Games › Word chain".
  var PAGE_NAMES = { vocabulary: "Vocabulary", kanji: "Kanji", notes: "Notes", customize: "Customise", help: "Help", flashcards: "Practice" };
  // Opened from Help, it's the screen I came from (Practice keeps its tab
  // and game in the page while hidden, so they still read).
  var cameFrom = "";
  new MutationObserver(function (list) {
    var old = list[list.length - 1].oldValue || "";
    if (document.body.dataset.activePage === "help" && old && old !== "help") cameFrom = old;
  }).observe(document.body, { attributes: true, attributeFilter: ["data-active-page"], attributeOldValue: true });
  function currentScreen() {
    var page = document.body.dataset.activePage || "";
    if (page === "help" && cameFrom) page = cameFrom;
    var parts = [PAGE_NAMES[page] || page || "raume"];
    if (page === "flashcards") {
      var pushed = document.querySelector("#flashcardsPage .fc-titlebar-pushed h1");
      var tab = document.querySelector("#flashcardsPage .fc-tab.active");
      if (pushed) parts.push(pushed.textContent.trim());
      else if (tab) parts.push(tab.textContent.trim());
      var game = document.querySelector("#flashcardsPage .fc-tabpanel:not([hidden]) .fc-xw-title-text");
      if (game) parts.push(game.textContent.trim());
    } else if (page === "notes") {
      // The Journal, or the note I have open.
      var notesHost = document.querySelector(".notes-titlebar") && document.querySelector(".notes-titlebar").parentElement;
      var note = notesHost && notesHost.querySelector(".fc-titlebar-pushed h1");
      if (notesHost && notesHost.classList.contains("journal-on")) parts.push("Journal");
      if (note && note.textContent.trim() !== parts[parts.length - 1]) parts.push(note.textContent.trim());
    }
    return parts.filter(Boolean).join(" › ");
  }
  // What helps with a layout bug: the iOS version, screen and window size,
  // home-screen app or browser, and the theme.
  function deviceLine() {
    var ua = navigator.userAgent || "";
    var ios = /OS (\d+)[_.](\d+)/.exec(ua);
    var os = ios && /iPhone|iPad|iPod/.test(ua) ? (/iPad/.test(ua) ? "iPadOS " : "iOS ") + ios[1] + "." + ios[2]
      : /Macintosh/.test(ua) ? (navigator.maxTouchPoints > 1 ? "iPadOS" : "Mac") : (navigator.platform || "");
    var standalone = window.navigator.standalone === true || (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);
    var dark = document.documentElement.dataset.theme === "dark" ||
      (!document.documentElement.dataset.theme && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    return [os, window.innerWidth + "×" + window.innerHeight, standalone ? "home-screen app" : "browser", dark ? "dark" : "light"]
      .filter(Boolean).join(" · ");
  }
  function buildLine() {
    var f = document.querySelector(".help-version");
    return f ? f.textContent.replace(/\s+/g, " ").trim() : "";
  }

  // ---------------------------------------------------------------------
  // Storage, by mode. Every call resolves { data, error }.
  // ---------------------------------------------------------------------
  function toRow(r, uid) {
    return { id: r.id, user_id: uid, screen: r.screen, body: r.body, device: r.device, build: r.build,
      screenshot: r.screenshot || null, has_screenshot: !!r.screenshot, fixed: !!r.fixed, created_at: r.created_at, fixed_at: r.fixed_at || null };
  }
  // Reports sent while offline go up now; what's still stuck stays here.
  function flushPending() {
    var u = user(), c = client();
    if (!u || !c) return Promise.resolve();
    return loadLocal().then(function (all) {
      var mine = all.filter(function (r) { return r.uid === u.id; });
      if (!mine.length) return;
      return timed(c.from("bug_reports").upsert(mine.map(function (r) { return toRow(r, u.id); }), { onConflict: "id", ignoreDuplicates: true }), "Sending reports")
        .then(function (res) {
          if (res && res.error) return;
          var sent = {};
          mine.forEach(function (r) { sent[r.id] = true; });
          return loadLocal().then(function (now) { return saveLocal(now.filter(function (r) { return !sent[r.id]; })); });
        });
    }).catch(function () {});
  }
  function listReports() {
    var u = user(), c = client();
    if (!u || !c) return loadLocal().then(function (all) { return { data: all.filter(function (r) { return !r.uid; }), error: null }; });
    var server = flushPending().then(function () {
      // Paged: a plain select stops at 1000 rows. Pages come by id, so
      // newest first is sorted here.
      return timed(dataOps.fetchAllRows(function () {
        return c.from("bug_reports").select(LIST_COLS).eq("user_id", u.id);
      }), "Loading reports");
    }).then(function (res) {
      if (res.data) res.data.sort(function (a, b) { return a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0; });
      return res;
    }, function (e) { return { data: null, error: e }; });
    return server.then(function (res) {
      return loadLocal().then(function (all) {
        var waiting = all.filter(function (r) { return r.uid === u.id; }).map(function (r) {
          return Object.assign({}, r, { has_screenshot: !!r.screenshot, waiting: true });
        });
        return { data: waiting.concat(res.error ? [] : res.data || []), error: res.error || null };
      });
    });
  }
  // Saved for sure, one way or the other: { sent: true } once it's in the
  // account, { sent: false } when it waits on this device.
  function saveReport(r) {
    var u = user(), c = client();
    function keepHere(entry, result) {
      return loadLocal().then(function (list) {
        list.unshift(entry);
        return saveLocal(list);
      }).then(function (ok) {
        if (!ok) throw new Error("this device has no room to keep it.");
        return result;
      });
    }
    if (!u || !c) return keepHere(r, { sent: false, guest: true });
    return timed(c.from("bug_reports").insert(toRow(r, u.id)), "Sending the report").then(function (res) {
      if (!res.error) return { sent: true };
      throw res.error;
    }).catch(function () {
      return keepHere(Object.assign({}, r, { uid: u.id }), { sent: false });
    });
  }
  function updateReport(r, fields) {
    var u = user(), c = client();
    return loadLocal().then(function (list) {
      var at = -1;
      list.forEach(function (x, i) { if (x.id === r.id) at = i; });
      if (at !== -1) {
        list[at] = Object.assign({}, list[at], fields);
        return saveLocal(list).then(function (ok) { if (!ok) throw new Error("couldn’t save on this device."); });
      }
      if (!u || !c) throw new Error("that report isn’t on this device.");
      return timed(c.from("bug_reports").update(fields).eq("id", r.id).eq("user_id", u.id), "Saving").then(function (res) {
        if (res.error) throw res.error;
      });
    });
  }
  function deleteReports(ids) {
    var u = user(), c = client(), gone = {};
    ids.forEach(function (id) { gone[id] = true; });
    return loadLocal().then(function (list) {
      var remote = ids.filter(function (id) { return !list.some(function (x) { return x.id === id; }); });
      return saveLocal(list.filter(function (x) { return !gone[x.id]; })).then(function () {
        if (!remote.length || !u || !c) return;
        return timed(c.from("bug_reports").delete().in("id", remote).eq("user_id", u.id), "Deleting").then(function (res) {
          if (res.error) throw res.error;
        });
      });
    });
  }
  function fetchScreenshot(r) {
    if (r.screenshot) return Promise.resolve(r.screenshot);
    var u = user(), c = client();
    if (!r.has_screenshot || !u || !c) return Promise.resolve(null);
    return timed(c.from("bug_reports").select("screenshot").eq("id", r.id).eq("user_id", u.id).maybeSingle(), "Loading the screenshot")
      .then(function (res) { return res.error || !res.data ? null : res.data.screenshot; }, function () { return null; });
  }

  // A photo from Photos, shrunk to a JPEG data URL (img-src allows data:,
  // not blob:, so it's read as a data URL first).
  function shrinkImage(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error("couldn’t read that image.")); };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error("that file isn’t an image I can read.")); };
        img.onload = function () {
          var k = Math.min(1, SHOT_MAX / Math.max(img.naturalWidth, img.naturalHeight));
          var canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
          canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
          var ctx = canvas.getContext("2d");
          if (!ctx) { resolve(reader.result); return; }
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/jpeg", SHOT_QUALITY));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // Every open report as plain text, oldest first -- for pasting into
  // wherever I work through them.
  function reportsText(list) {
    var open = list.filter(function (r) { return !r.fixed; }).slice().reverse();
    if (!open.length) return "";
    return "raume problem reports (" + open.length + " open)\n\n" + open.map(function (r, i) {
      return (i + 1) + ". " + dateLabel(r.created_at) + " · " + (r.screen || "") + "\n" + r.body.trim() + "\n" +
        [r.has_screenshot || r.screenshot ? "screenshot attached" : "", r.device, r.build].filter(Boolean).join(" · ");
    }).join("\n\n") + "\n";
  }
  function dateLabel(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return "";
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" }) +
      ", " + d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.className = "visually-hidden";
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      ta.remove();
      if (ok) resolve(); else reject(new Error("copy isn’t available here."));
    });
  }

  // ---------------------------------------------------------------------
  // The sheet -- the table picker's glass sheet (site.css .tpick), its
  // three screens swapped in place.
  // ---------------------------------------------------------------------
  var PHOTO_ICON = '<svg viewBox="0 0 18 18" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3.5" width="14" height="11" rx="2.5"/><circle cx="6.5" cy="7.5" r="1.4"/><path d="m3 13.5 4-3.6 3 2.6 2.2-1.9L15.5 13"/></svg>';
  var LIST_ICON = '<svg viewBox="0 0 18 18" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M7 5h8M7 9h8M7 13h8"/><circle cx="3.5" cy="5" r=".9" fill="currentColor" stroke="none"/><circle cx="3.5" cy="9" r=".9" fill="currentColor" stroke="none"/><circle cx="3.5" cy="13" r=".9" fill="currentColor" stroke="none"/></svg>';
  var CHEVRON = window.RaumeStudy.shared.chevron("right");
  var BACK = '<svg viewBox="0 0 10 17" width="10" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 1.5 1.5 8.5l7 7"/></svg>';
  var CHECK = '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4.5 9.5 3 3 6-7"/></svg>';

  var root = null, sheet = null, view = null, draft = null, reports = null, loadError = null, filter = "open";
  function open() {
    if (root) close();
    draft = { screen: currentScreen(), body: "", screenshot: null };
    sheet = shared.openSheet({ className: "tpick br", replace: ".tpick.br", bodyClass: "tpick-open", onClose: function () { root = sheet = null; },
      html: '<div class="tpick-scrim"></div><div class="tpick-sheet br-sheet" role="dialog" aria-modal="true" aria-labelledby="brTitle" tabindex="-1"></div>' });
    root = sheet.host;
    wire(root.querySelector(".br-sheet"));
    show("new");
    reports = null;
    load();
  }
  function close() { if (sheet) sheet.close(); }
  function load() {
    return listReports().then(function (res) {
      reports = res.data || [];
      loadError = res.error ? "Showing what’s on this device — the account didn’t answer." : null;
      if (root && view !== "new") show(view, current);
      else refreshCount();
    });
  }
  function refreshCount() {
    var el = root && root.querySelector(".br-count");
    if (el) el.textContent = reports ? String(reports.filter(function (r) { return !r.fixed; }).length) : "";
  }

  function head(title, left, right) {
    return '<div class="tpick-head">' + left + '<h2 class="tpick-title" id="brTitle">' + esc(title) + "</h2>" + (right || "<span></span>") + "</div>";
  }
  function backBtn(label, to) {
    return '<button type="button" class="tpick-cancel br-back" data-go="' + to + '">' + BACK + esc(label) + "</button>";
  }

  var current = null;
  function show(name, report) {
    view = name;
    current = report || null;
    var sheet = root.querySelector(".br-sheet");
    sheet.innerHTML = name === "new" ? newHtml() : name === "list" ? listHtml() : detailHtml(report);
    if (name === "detail" && report && (report.has_screenshot || report.screenshot)) {
      fetchScreenshot(report).then(function (src) {
        var box = root && root.querySelector(".br-shot-full");
        if (!box) return;
        box.innerHTML = src ? '<img src="' + esc(src) + '" alt="The screenshot sent with this report">' : '<p class="br-note">The screenshot didn’t load.</p>';
      });
    }
    refreshCount();
    var focus = name === "new" && !("ontouchstart" in window) ? sheet.querySelector(".br-body") : sheet;
    focus.focus({ preventScroll: true });
  }

  function newHtml() {
    var ready = !!draft.body.trim();
    return head("Report a Problem", '<button type="button" class="tpick-cancel" data-go="close">Cancel</button>',
        '<button type="button" class="tpick-cancel br-send" data-act="send"' + (ready ? "" : " disabled") + ">Send</button>") +
      '<div class="tpick-body">' +
      '<h3 class="tpick-cat">Where</h3>' +
      '<div class="tpick-list br-card"><input type="text" class="br-input br-screen" aria-label="Where it happened" value="' + esc(draft.screen) + '" autocomplete="off" spellcheck="false" enterkeyhint="next"></div>' +
      '<h3 class="tpick-cat">What happened</h3>' +
      '<div class="tpick-list br-card"><textarea class="br-input br-body" rows="5" aria-label="What happened" placeholder="What I did, what I expected, what happened instead">' + esc(draft.body) + "</textarea></div>" +
      '<ul class="tpick-list br-rows">' +
      (draft.screenshot
        ? '<li class="br-shot-row"><img class="br-thumb" src="' + esc(draft.screenshot) + '" alt="The screenshot to send">' +
          '<span class="br-row-main">Screenshot</span><button type="button" class="br-link br-danger" data-act="unshot">Remove</button></li>'
        : '<li><label class="tpick-row br-action">' + '<span class="br-glyph">' + PHOTO_ICON + "</span>Add Screenshot" +
          '<input type="file" accept="image/*" class="visually-hidden br-file"></label></li>') +
      "</ul>" +
      '<ul class="tpick-list br-rows"><li><button type="button" class="tpick-row" data-go="list"><span class="br-glyph br-glyph-ink">' + LIST_ICON + "</span>" +
      '<span class="br-row-main">My Reports</span><span class="br-value br-count"></span><span class="br-chev">' + CHEVRON + "</span></button></li></ul>" +
      '<p class="br-note br-msg" role="status" aria-live="polite"></p></div>';
  }

  function listHtml() {
    var all = reports || [];
    var shown = all.filter(function (r) { return filter === "fixed" ? !!r.fixed : !r.fixed; });
    var nOpen = all.filter(function (r) { return !r.fixed; }).length;
    var rows = shown.map(function (r) {
      var first = r.body.trim().split("\n")[0];
      return '<li class="br-item' + (r.fixed ? " br-item-fixed" : "") + '">' +
        '<button type="button" class="br-tick" data-act="tick" data-id="' + esc(r.id) + '" aria-pressed="' + !!r.fixed + '" aria-label="' + (r.fixed ? "Mark as open" : "Mark as fixed") + '">' + CHECK + "</button>" +
        '<button type="button" class="br-item-open" data-go="detail" data-id="' + esc(r.id) + '">' +
        '<span class="br-item-text"><span class="br-item-body">' + esc(first) + "</span>" +
        '<span class="br-item-meta">' + esc(r.screen || "") + " · " + esc(dateLabel(r.created_at)) + (r.waiting ? " · waiting to send" : "") + "</span></span>" +
        (r.has_screenshot || r.screenshot ? '<span class="br-glyph br-glyph-faint" role="img" aria-label="Has a screenshot">' + PHOTO_ICON + "</span>" : "") +
        '<span class="br-chev">' + CHEVRON + "</span></button></li>";
    }).join("");
    return head("My Reports", backBtn("Report", "new")) +
      '<div class="tpick-body">' +
      '<div class="seg br-seg" role="group" aria-label="Show">' +
      '<button type="button" data-filter="open" aria-pressed="' + (filter === "open") + '">Open</button>' +
      '<button type="button" data-filter="fixed" aria-pressed="' + (filter === "fixed") + '">Fixed</button></div>' +
      (loadError ? '<p class="br-note">' + esc(loadError) + "</p>" : "") +
      (reports === null ? '<p class="tpick-empty">Loading…</p>'
        : shown.length ? '<ul class="tpick-list br-items">' + rows + "</ul>"
        : '<p class="tpick-empty">' + (filter === "fixed" ? "Nothing marked fixed yet." : "No open reports.") + "</p>") +
      (filter === "open" && nOpen
        ? '<ul class="tpick-list br-rows"><li><button type="button" class="tpick-row br-action" data-act="copyall">Copy All Open Reports</button></li></ul>'
        : filter === "fixed" && shown.length
        ? '<ul class="tpick-list br-rows"><li><button type="button" class="tpick-row br-action br-danger" data-act="delfixed">Delete Fixed Reports</button></li></ul>'
        : "") +
      '<p class="br-note br-msg" role="status" aria-live="polite"></p></div>';
  }

  function detailHtml(r) {
    return head("Report", backBtn("My Reports", "list")) +
      '<div class="tpick-body">' +
      '<div class="tpick-list br-card br-full">' + esc(r.body) + "</div>" +
      '<ul class="tpick-list br-rows br-facts">' +
      '<li><span class="br-row-main">Where</span><span class="br-value">' + esc(r.screen || "") + "</span></li>" +
      '<li><span class="br-row-main">When</span><span class="br-value">' + esc(dateLabel(r.created_at)) + "</span></li>" +
      (r.device ? '<li><span class="br-row-main">Device</span><span class="br-value">' + esc(r.device) + "</span></li>" : "") +
      (r.build ? '<li><span class="br-row-main">Build</span><span class="br-value">' + esc(r.build) + "</span></li>" : "") +
      "</ul>" +
      (r.has_screenshot || r.screenshot ? '<div class="br-shot-full"><p class="br-note">Loading the screenshot…</p></div>' : "") +
      '<ul class="tpick-list br-rows">' +
      '<li><button type="button" class="tpick-row br-action" data-act="tick" data-id="' + esc(r.id) + '">' + (r.fixed ? "Mark as Open" : "Mark as Fixed") + "</button></li>" +
      '<li><button type="button" class="tpick-row br-action" data-act="copy" data-id="' + esc(r.id) + '">Copy</button></li>' +
      '<li><button type="button" class="tpick-row br-action br-danger" data-act="del" data-id="' + esc(r.id) + '">Delete Report</button></li></ul>' +
      '<p class="br-note br-msg" role="status" aria-live="polite"></p></div>';
  }

  function say(text) {
    var m = root && root.querySelector(".br-msg");
    if (m) m.textContent = text;
  }
  function byId(id) { return (reports || []).filter(function (r) { return r.id === id; })[0] || (current && current.id === id ? current : null); }

  function wire(sheet) {
    sheet.addEventListener("input", function (e) {
      if (e.target.classList.contains("br-body")) {
        draft.body = e.target.value;
        sheet.querySelector(".br-send").disabled = !draft.body.trim();
      } else if (e.target.classList.contains("br-screen")) draft.screen = e.target.value;
    });
    sheet.addEventListener("change", function (e) {
      if (!e.target.classList.contains("br-file") || !e.target.files || !e.target.files[0]) return;
      shrinkImage(e.target.files[0]).then(function (src) {
        draft.screenshot = src;
        show("new");
      }, function (err) { say("Couldn’t add it — " + err.message); });
    });
    sheet.addEventListener("click", function (e) {
      var seg = e.target.closest("[data-filter]");
      if (seg) { filter = seg.dataset.filter; show("list"); return; }
      var go = e.target.closest("[data-go]");
      if (go) {
        if (go.dataset.go === "close") close();
        else if (go.dataset.go === "detail") show("detail", byId(go.dataset.id));
        else show(go.dataset.go);
        return;
      }
      var act = e.target.closest("[data-act]");
      if (!act) return;
      var a = act.dataset.act, r = act.dataset.id ? byId(act.dataset.id) : null;
      if (a === "send") send(act);
      else if (a === "unshot") { draft.screenshot = null; show("new"); }
      else if (a === "tick" && r) tick(r);
      else if (a === "copy" && r) copyText(reportsText([Object.assign({}, r, { fixed: false })])).then(function () { say("Copied."); }, function (err) { say("Couldn’t copy — " + err.message); });
      else if (a === "copyall") copyText(reportsText(reports || [])).then(function () { say("Copied " + (reports || []).filter(function (x) { return !x.fixed; }).length + " open reports."); }, function (err) { say("Couldn’t copy — " + err.message); });
      else if (a === "del" && r) confirmDelete([r.id], "Delete this report?", "Delete Report", "detail");
      else if (a === "delfixed") {
        var fixed = (reports || []).filter(function (x) { return x.fixed; }).map(function (x) { return x.id; });
        confirmDelete(fixed, "Delete " + fixed.length + (fixed.length === 1 ? " fixed report?" : " fixed reports?"), "Delete Reports", "list");
      }
    });
  }

  function send(btn) {
    if (!draft.body.trim()) return;
    btn.disabled = true;
    say("Sending…");
    var r = { id: newId(), screen: draft.screen.trim(), body: draft.body.trim(), screenshot: draft.screenshot,
      device: deviceLine(), build: buildLine(), fixed: false, created_at: new Date().toISOString() };
    saveReport(r).then(function (res) {
      close();
      shared.undoToast({
        message: res.sent || res.guest ? "Report saved" : "Saved on this device — it sends when I’m online",
        onUndo: function () { return deleteReports([r.id]); }
      });
    }, function (err) {
      btn.disabled = false;
      say("Couldn’t save it — " + err.message);
    });
  }
  function tick(r) {
    var fixed = !r.fixed;
    var fields = { fixed: fixed, fixed_at: fixed ? new Date().toISOString() : null };
    updateReport(r, fields).then(function () {
      Object.assign(r, fields);
      if (view === "detail") show("detail", r); else show("list");
      say(fixed ? "Marked as fixed." : "Marked as open.");
    }, function (err) { say("Couldn’t save — " + ((err && err.message) || "check the connection.")); });
  }
  function confirmDelete(ids, message, confirm, from) {
    shared.confirmSheet({ message: message + " This can’t be undone.", confirm: confirm, onConfirm: function () {
      deleteReports(ids).then(function () {
        var gone = {};
        ids.forEach(function (id) { gone[id] = true; });
        reports = (reports || []).filter(function (x) { return !gone[x.id]; });
        if (root) show("list");
      }, function (err) { if (root) { show(from, current); say("Couldn’t delete — " + ((err && err.message) || "check the connection.")); } });
    } });
  }

  // The account menu's row and the Help page's card. The menu closes
  // itself on any [data-menu-go] (interactions.js); this only opens the sheet.
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest('[data-menu-go="report"], [data-report-open]');
    if (t) { e.preventDefault(); open(); }
  });
  window.addEventListener("online", function () { flushPending(); });
  if (dataOps && dataOps.onAuthChange) dataOps.onAuthChange(function () { flushPending(); });

  // Signing out with reports that never went up: they'd stay on this device,
  // out of view, until this account signs in here again. Ask first -- keep
  // them for later, or delete them from this device -- then sign out as
  // usual (which asks about unsynced changes itself). The account menu
  // calls flashcards.signOut, so this wraps it.
  var plainSignOut = fc.signOut;
  function signOutAsking() {
    var u = user();
    if (!u) return plainSignOut();
    return loadLocal().then(function (all) {
      var n = all.filter(function (r) { return r.uid === u.id; }).length;
      if (!n) return plainSignOut();
      shared.confirmSheet({
        title: "Sign out?",
        message: n + (n === 1 ? " problem report hasn’t" : " problem reports haven’t") + " been sent yet. Kept, " +
          (n === 1 ? "it goes" : "they go") + " up the next time you sign in here.",
        confirm: "Keep Reports on This Device for Later",
        safe: true,
        onConfirm: function () { plainSignOut(); },
        other: {
          confirm: "Delete Reports from This Device",
          onConfirm: function () {
            loadLocal().then(function (now) {
              return saveLocal(now.filter(function (r) { return r.uid !== u.id; }));
            }).then(function () { plainSignOut(); });
          }
        }
      });
    });
  }
  if (plainSignOut) fc.signOut = signOutAsking;

  return { open: open, close: close, currentScreen: currentScreen, reportsText: reportsText,
    // Tests plug in their own device store ({ get, put } returning promises)
    // and their own sign-out.
    __testHooks: { setBackend: function (b) { backend = b; },
      setPlainSignOut: function (f) { var old = plainSignOut; plainSignOut = f; return old; } } };
})();
