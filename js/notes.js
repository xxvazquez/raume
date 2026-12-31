// The Library screen (RaumeStudy.notes) -- the reader's own class notes, as
// HTML files they add, kept private to their account and listed by lesson
// date, with the Journal, Books and Links beside them. A nav tab (#notes,
// one note at #notes/<id>), where Travel was;
// routing and show/hide live in js/vocab/interactions.js.
//
// Storage: the Supabase `notes` table (supabase/schema.sql), one row per
// note holding the file's whole text, behind the same owner-only row-level
// security as everything else -- nothing is ever in Git or on the public
// site. Signed out there are no notes. Each note is also kept on the device
// (IndexedDB, per account) so the list and every note open offline; signing
// out clears that copy.
//
// Books (graded readers) are rows of the same table; see Books below.
//
// Showing a note, two ways:
// - An older lesson note (<meta name="raume-note">,
//   markup in rn-* classes, no styles or scripts of its own) is drawn by
//   raume itself -- its cards, type, dark mode -- after an allowlist pass
//   keeps only plain text markup and simple SVG. Its study controls (English
//   and Furigana in ⋯), tap-to-reveal and tap-to-hear
//   are raume's own code here.
// - Any other HTML never touches raume's page: it goes into
//   notes-frame.html inside an <iframe sandbox> with no allow-scripts, whose
//   own policy lets the note's styles work while nothing in it can run. The
//   frame grows to the note's height so the page scrolls as one.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.notes = (function () {
  "use strict";

  var shared = window.RaumeStudy.shared;
  var esc = shared.escapeHtml;
  var fc = window.RaumeStudy.flashcards || {};
  var dataOps = fc.dataOps;
  var writer = window.RaumeStudy.noteEditor;

  var MAX_BYTES = 5 * 1024 * 1024; // matches the notes_html_size check
  var STUDY_KEY = "raume-notes-study";
  // The reference tables' speaker glyph (js/vocab/render.js).
  var SPEAKER_ICON = '<svg viewBox="0 0 18 18" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 7v4h3l4 3V4L5 7H2Z"/><path d="M12 6.3a3 3 0 0 1 0 5.4"/><path d="M14.2 4.3a6 6 0 0 1 0 9.4"/></svg>';
  var META_BASE = "id,title,note_date,size,created_at,updated_at";
  // `source` (the mark: class / mine) is a later column -- an account
  // whose database hasn't had supabase/schema.sql re-run yet lacks it, and
  // the notes still load, just without marks (sourceMissing).
  var sourceMissing = false;
  function META() { return sourceMissing ? META_BASE : META_BASE + ",source"; }
  function isMissingSource(err) { return !sourceMissing && /\bsource\b/.test(String(err && err.message || "")); }

  var hostEl = null;
  var openId = null;          // the note on screen, or null for the list
  var shownId = null;         // the note the reader actually has open
  var notes = null;           // [{ id, title, note_date, size, created_at, updated_at }], null = not loaded
  var listFor = null;         // which account `notes` belongs to
  var loading = false;
  var offline = false;        // the list came from the device copy
  var loadError = "";         // why, for a device with no copy to show
  var flash = null;           // one-shot status line under the title
  var listScroll = 0;         // where the list was when a note opened
  var cameFromList = false;   // Back pops history rather than pushing #notes
  var markFilter = "";        // the Notes list's filter: "" (all) or a mark
  var listQuery = "";         // the Notes list's search
  var writing = null;         // the note open in the editor (note-editor.js), or null
  var noteQuery = "";         // the open note's search (carried in from the list's)

  var DOC_ICON = '<svg viewBox="0 0 18 18" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 1.8h6l3 3v11.4h-9z"/><path d="M10.5 1.8v3h3M6.8 9h4.4M6.8 12h4.4"/></svg>';
  var PLUS_ICON = '<svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M9 3.5v11M3.5 9h11"/></svg>';
  var BACK_ICON = '<svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.5 3.5 6 9l5.5 5.5"/></svg>';
  var SEARCH_ICON = '<svg class="search-icon" viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M12.2 12.2 16 16"/></svg>';
  var SEARCH_GLYPH = '<svg viewBox="0 0 18 18" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M12.2 12.2 16 16"/></svg>';
  var MENU_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="4" cy="9" r="1.45"/><circle cx="9" cy="9" r="1.45"/><circle cx="14" cy="9" r="1.45"/></svg>';
  var CHECK_ICON = window.RaumeStudy.shared.CHECK_GLYPH;
  var MENU_ICONS = {
    rename: '<svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12.3 3.7 14.3 5.7 6 14H4v-2z"/></svg>',
    date: '<svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="3.5" width="13" height="12" rx="2"/><path d="M2.5 7.5h13M6 2v3M12 2v3"/></svg>',
    replace: '<svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9a6 6 0 0 1 10.3-4.2L15 6.5M15 2.8v3.7h-3.7M15 9a6 6 0 0 1-10.3 4.2L3 11.5M3 15.2v-3.7h3.7"/></svg>',
    convert: '<svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 16.2H4.5V1.8h6l3 3v3"/><path d="M10.5 1.8v3h3"/><path d="M14.4 10.4l1.6 1.6-4.3 4.3H10.1v-1.6z"/></svg>',
    print: '<svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 6V2.5h8V6"/><rect x="2.5" y="6" width="13" height="7" rx="1.2"/><path d="M5 11.5h8V15.5H5Z"/></svg>',
    delete: '<svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h12M7 5V3.3h4V5M4.6 5l.8 10h7.2l.8-10M7.6 8v4.5M10.4 8v4.5"/></svg>'
  };

  // Where a note comes from, shown as its list tile: my class (a wave) or
  // my own (a panda). An older note still marked "sakura" reads as
  // unmarked; any other mark the app no longer knows reads as the class.
  var MARKS = {
    class: { label: "Class", tile: "blue", icon: '<svg viewBox="0 0 18 18" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      // A cresting wave (波) over a ripple line.
      '<path d="M2.2 12.6C2.6 7.6 6 4.4 10 4.4c3 0 5.2 1.9 5.2 4.2 0 1.6-1.2 2.7-2.6 2.7-1.2 0-2.1-.9-2.1-2 0-.9.7-1.6 1.6-1.6"/>' +
      '<path d="M1.8 15.6c1.1 0 1.1-.9 2.3-.9s1.1.9 2.3.9 1.1-.9 2.3-.9 1.1.9 2.3.9 1.1-.9 2.3-.9 1.1.9 2.3.9"/></svg>' },
    mine: { label: "Mine", tile: "slate", icon: '<svg viewBox="0 0 18 18" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="4.6" cy="5.2" r="2.1" fill="currentColor" stroke="none"/><circle cx="13.4" cy="5.2" r="2.1" fill="currentColor" stroke="none"/><circle cx="9" cy="10" r="6"/><ellipse cx="6.7" cy="9.6" rx="1.3" ry="1.8" transform="rotate(25 6.7 9.6)" fill="currentColor" stroke="none"/><ellipse cx="11.3" cy="9.6" rx="1.3" ry="1.8" transform="rotate(-25 11.3 9.6)" fill="currentColor" stroke="none"/><path d="M8.2 12.6h1.6" stroke-linecap="round"/></svg>' }
  };
  var MARK_ORDER = ["class", "mine"];
  function markOf(note) { return note && MARKS[note.source] ? MARKS[note.source] : null; }

  function vocab() { return window.RaumeStudy.vocab || {}; }
  function user() { return dataOps && dataOps.currentUser ? dataOps.currentUser() : null; }
  function client() { return dataOps && dataOps.getClient ? dataOps.getClient() : null; }
  function timed(p, label) { return dataOps && dataOps.withTimeout ? dataOps.withTimeout(p, label, 20000) : p; }
  function problem(err, fallback) { return (err && err.message) || fallback || "check your connection."; }

  // ---------------------------------------------------------------------
  // The device copy (IndexedDB "raume-notes"): one record per note per
  // account -- the list's columns, plus `html` once it has been fetched.
  // Every call resolves (null / [] on failure): the copy is only ever a
  // fallback, never a reason to fail.
  // ---------------------------------------------------------------------
  var dbPromise = null;
  function db() {
    if (!dbPromise) {
      dbPromise = new Promise(function (resolve) {
        try {
          if (!window.indexedDB) return resolve(null);
          var req = window.indexedDB.open("raume-notes", 1);
          req.onupgradeneeded = function () { req.result.createObjectStore("notes", { keyPath: "key" }); };
          req.onsuccess = function () { resolve(req.result); };
          req.onerror = function () { resolve(null); };
        } catch (e) { resolve(null); }
      });
    }
    return dbPromise;
  }
  function tx(mode, fn) {
    return db().then(function (d) {
      if (!d) return null;
      return new Promise(function (resolve) {
        try {
          var t = d.transaction("notes", mode), out = { value: null };
          fn(t.objectStore("notes"), out);
          t.oncomplete = function () { resolve(out.value); };
          t.onerror = t.onabort = function () { resolve(null); };
        } catch (e) { resolve(null); }
      });
    });
  }
  function keyOf(uid, id) { return uid + ":" + id; }
  function deviceList(uid) {
    return tx("readonly", function (s, out) {
      var r = s.getAll();
      r.onsuccess = function () { out.value = (r.result || []).filter(function (n) { return n.uid === uid; }); };
    }).then(function (v) { return v || []; });
  }
  function deviceGet(uid, id) {
    return tx("readonly", function (s, out) {
      var r = s.get(keyOf(uid, id));
      r.onsuccess = function () { out.value = r.result || null; };
    });
  }
  // Resolves true once it's stored, null when the device refused.
  function devicePut(uid, rec) {
    var copy = Object.assign({}, rec, { key: keyOf(uid, rec.id), uid: uid });
    return tx("readwrite", function (s, out) { s.put(copy); out.value = true; });
  }
  function deviceDelete(uid, id) { return tx("readwrite", function (s) { s.delete(keyOf(uid, id)); }); }
  // The server's list replaces the device's: notes gone from the account go,
  // and a note whose content changed (updated_at) loses its stale html.
  function deviceSync(uid, rows) {
    return deviceList(uid).then(function (have) {
      var byId = {};
      have.forEach(function (n) { byId[n.id] = n; });
      return tx("readwrite", function (s) {
        var keep = {};
        rows.forEach(function (row) {
          keep[row.id] = true;
          var old = byId[row.id];
          var rec = Object.assign({}, row, { key: keyOf(uid, row.id), uid: uid });
          if (old && old.html != null && old.updated_at === row.updated_at) rec.html = old.html;
          // A change written offline wins until it reaches the account.
          if (old && old.pending) { rec.html = old.html; rec.title = old.title; rec.pending = true; rec.baseAt = old.baseAt; rec.sentAt = old.sentAt; }
          s.put(rec);
        });
        // Deleted on another device with a change of mine still to send: the
        // change stays, and goes up as a note of its own.
        have.forEach(function (n) { if (!keep[n.id] && !n.pending) s.delete(n.key); });
      });
    });
  }
  // Signed out: the copy goes, but not a change that never reached the
  // account -- it waits, under that account's id, for me to sign in again.
  function deviceClear(uid) {
    return deviceList(uid).then(function (have) {
      return tx("readwrite", function (s) { have.forEach(function (n) { if (!n.pending) s.delete(n.key); }); });
    });
  }

  // ---------------------------------------------------------------------
  // The account's notes
  // ---------------------------------------------------------------------
  function metaOf(n) {
    return { id: n.id, title: n.title, note_date: n.note_date, size: n.size, created_at: n.created_at, updated_at: n.updated_at, source: sourceOf(n.source) };
  }
  function sourceOf(s) { return !s || s === "sakura" ? null : MARKS[s] ? s : "class"; }
  function loadList() {
    var u = user(), c = client();
    if (!u || !c || loading) return;
    loading = true;
    var uid = u.id;
    var fetchList = function () {
      return timed(dataOps.fetchAllRows(function () { return c.from("notes").select(META()).eq("user_id", uid); }), "Loading your notes")
        .then(function (res) {
          if (res.error && isMissingSource(res.error)) { sourceMissing = true; return fetchList(); }
          if (res.error) throw res.error;
          return res.data;
        });
    };
    fetchList()
      .then(function (rows) {
        if (!user() || user().id !== uid) return;
        notes = rows; listFor = uid; offline = false;
        return deviceSync(uid, rows).then(prefetch);
      }, function (err) {
        if (!user() || user().id !== uid) return;
        return deviceList(uid).then(function (have) {
          listFor = uid; offline = true;
          notes = have.map(metaOf);
          loadError = problem(err);
        });
      })
      .then(function () { loading = false; if (!offline) sendPending(); if (!openId || shownId !== openId) rerender(); }, function () { loading = false; });
  }
  // Every note's text, fetched once into the device copy, so the whole set
  // opens offline -- one at a time, in the background.
  function prefetch() {
    var u = user();
    if (!u) return;
    var uid = u.id;
    deviceList(uid).then(function (have) {
      var missing = have.filter(function (n) { return n.html == null; });
      (function next() {
        var n = missing.shift();
        if (!n || !user() || user().id !== uid) return;
        fetchNoteHtml(n.id).then(next, function () { /* offline again: next time */ });
      })();
    });
  }
  function fetchNoteHtml(id) {
    var u = user(), c = client();
    if (!u || !c) return Promise.reject(new Error("sign in to open your notes."));
    var uid = u.id;
    return timed(c.from("notes").select(META() + ",html").eq("id", id).single(), "Loading the note").then(function (res) {
      if (res.error) throw res.error;
      return devicePut(uid, res.data).then(function () { return res.data; });
    });
  }
  // The note's text: the device copy when it's current, else the server;
  // offline, whatever copy the device has.
  function noteHtml(id) {
    var u = user();
    if (!u) return Promise.reject(new Error("sign in to open your notes."));
    var meta = findNote(id);
    return deviceGet(u.id, id).then(function (rec) {
      if (rec && rec.html != null && (!meta || meta.updated_at === rec.updated_at)) return rec;
      return fetchNoteHtml(id).catch(function (err) {
        if (rec && rec.html != null) return rec;
        throw err;
      });
    });
  }
  function findNote(id) {
    return (notes || []).filter(function (n) { return n.id === id; })[0] || null;
  }

  // ---------------------------------------------------------------------
  // Reading a file
  // ---------------------------------------------------------------------
  function readFile(file) {
    if (file.text) return file.text();
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result)); };
      r.onerror = function () { reject(r.error); };
      r.readAsText(file);
    });
  }
  function byteLength(s) {
    try { return new Blob([s]).size; } catch (e) { return s.length; }
  }
  function parse(html) { return new DOMParser().parseFromString(String(html || ""), "text/html"); }
  function metaContent(doc, name) {
    var m = doc.querySelector('meta[name="' + name + '"]');
    return m ? (m.getAttribute("content") || "").trim() : "";
  }
  // What a file is called and when its lesson was: the note's own <title>
  // and raume-note-date when it has them, else the file's name and date.
  function describeFile(html, fileName, lastModified) {
    var doc = parse(html);
    var title = (doc.title || "").trim() || String(fileName || "Untitled").replace(/\.x?html?$/i, "");
    var date = metaContent(doc, "raume-note-date");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) date = isoDate(lastModified ? new Date(lastModified) : new Date());
    // Older lesson pages are named by their date.
    if (isKitOriginal(doc)) title = lessonName(date);
    return { title: title.slice(0, 200), date: date };
  }
  var isoDate = shared.isoDay, dateOf = shared.dateOf;

  // ---------------------------------------------------------------------
  // A lesson note, drawn by raume
  // ---------------------------------------------------------------------
  // Only plain text markup and simple drawings survive; every attribute but
  // a handful goes, and so does anything that runs, loads or links.
  var KEEP_TAGS = ("article header section footer h1 h2 h3 h4 p div span b strong i em s u small sub sup mark code br " +
    "ruby rt rp ul ol li table thead tbody tr th td svg g path rect circle ellipse line polyline polygon").split(" ");
  var KEEP_ATTRS = { "class": 1, "lang": 1, "data-tile": 1, "aria-hidden": 1, "aria-label": 1, "colspan": 1, "rowspan": 1 };
  var SVG_ATTRS = ("viewbox width height d x y cx cy r rx ry x1 y1 x2 y2 points transform").split(" ");
  // A drawing's own colours (an older lesson note's pictures): plain values only, so a
  // paint can never point at anything (no url(...)).
  var SVG_PAINT = ("fill stroke stroke-width stroke-linecap stroke-linejoin opacity fill-opacity stroke-opacity fill-rule").split(" ");
  var TILES = { blue: 1, green: 1, orange: 1, purple: 1, teal: 1, indigo: 1, amber: 1, clay: 1, slate: 1 };
  function isLessonNote(doc) { return !!doc.querySelector('meta[name="raume-note"]') && !!doc.querySelector("article.rn"); }

  // The reader's lesson pages from before raume drew them (the standalone
  // lesson kit: a .toolbar of study buttons, main.page, .st stacks, its own
  // zoomed stylesheet and script). The same content in other class names:
  // turned into a lesson note here so it reads -- and studies -- like one
  // instead of sitting in the frame at its own size with dead buttons.
  var KIT_CLASSES = {
    st: "rn-st", tag: "rn-tag", jp: "rn-jp", ro: "rn-ro", en: "rn-en", card: "rn-card", pad: "rn-pad",
    list: "rn-list", qa: "rn-qa", one: "rn-one", r: "rn-r", hdr: "rn-hdr", lead: "rn-lead", em: "rn-em", num: "rn-num", lbl: "rn-lbl",
    cols2: "rn-cols2", tiles: "rn-tiles", c3: "rn-c3", c4: "rn-c4", tile: "rn-tile", ic: "rn-ic", formula: "rn-formula", fl: "rn-fl",
    lab: "rn-lab", fj: "rn-fj", fr: "rn-fr", slot: "rn-slot", two: "rn-two", kind: "rn-kind", "kind-sub": "rn-kind-sub",
    tips: "rn-tips", tip: "rn-tip", dot: "rn-dot", ok: "rn-ok", x: "rn-x", hl: "rn-hl",
    pk: "pk", "pk-line": "pk-line", "pk-on": "pk-on", "pk-dot": "pk-dot", "pk-dash": "pk-dash", "pk-halo": "pk-halo"
  };
  var KIT_HUES = { blue: "blue", green: "green", orange: "orange", purple: "purple", teal: "teal", pink: "clay" };
  function isKitOriginal(doc) {
    return !doc.querySelector("article.rn") && !!doc.querySelector("main.page .st .jp") && !!doc.querySelector(".tb-group [data-pref]");
  }
  // 2026-11-21 -> "Sat 21 Nov 2026":
  // the name a lesson note is saved under.
  var WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function lessonName(iso) {
    var d = dateOf(iso);
    return d ? WD[d.getDay()] + " " + d.getDate() + " " + MO[d.getMonth()] + " " + d.getFullYear() : "Lesson";
  }
  // Notes saved before 2026-11-26 were named "Sat, Nov 21st 2026".
  function oldLessonName(iso) {
    var d = dateOf(iso);
    if (!d) return "Lesson";
    var n = d.getDate(), m = n % 100;
    var suffix = m >= 11 && m <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" })[n % 10] || "th";
    return WD[d.getDay()] + ", " + MO[d.getMonth()] + " " + n + suffix + " " + d.getFullYear();
  }
  // A note still called by its date, under either name.
  function isLessonTitle(note) { return note.title === lessonName(note.note_date) || note.title === oldLessonName(note.note_date); }
  // What a note is shown as: one called by its date shows the date as the
  // device writes it in English, as iOS does ("Sat 21 Nov 2026", or "Sat, Nov 21, 2026"
  // on a US iPhone) -- never "21st". A name of my own shows as it is.
  function titleOf(note) {
    var b = bookOf(note);
    if (b) return b.en;
    var d = isLessonTitle(note) && dateOf(note.note_date);
    return d ? shared.dateText(d, { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : note.title;
  }
  function fromKit(doc) {
    var main = doc.querySelector("main.page");
    var top = main.querySelector(".top");
    if (top) {
      top.className = "rn-top";
      top.querySelectorAll(".howto").forEach(function (el) { el.remove(); }); // Help says it
      var eb = top.querySelector(".eyebrow"); if (eb) eb.className = "rn-eyebrow";
      var desc = top.querySelector(".desc"); if (desc) desc.className = "rn-desc";
    }
    main.querySelectorAll("section").forEach(function (sec) {
      var hue = (sec.className.match(/\bc-(\w+)/) || [])[1];
      sec.className = "rn-sec";
      if (KIT_HUES[hue]) sec.setAttribute("data-tile", KIT_HUES[hue]);
      var head = sec.querySelector(":scope > .sec-head");
      if (!head) return;
      var h2 = doc.createElement("h2");
      h2.className = "rn-sec-head";
      var num = head.querySelector(".sec-num"), title = head.querySelector("h2"), sub = title && title.querySelector(".sub");
      if (sub) sub.remove();
      h2.innerHTML = '<span class="rn-sec-num" aria-hidden="true"></span><span></span><span class="rn-sub"></span>';
      h2.children[0].textContent = num ? num.textContent : "";
      if (title) while (title.firstChild) h2.children[1].appendChild(title.firstChild);
      if (sub) while (sub.firstChild) h2.children[2].appendChild(sub.firstChild);
      head.replaceWith(h2);
    });
    main.querySelectorAll("h3").forEach(function (h) { h.className = "rn-h3"; });
    main.querySelectorAll(".list.qa").forEach(function (l) { if (l.querySelector(".lbl")) l.classList.add("rn-labelled"); });
    main.querySelectorAll("[class]").forEach(function (el) {
      if (/^rn-/.test(el.className) || el.classList.contains("rn-labelled")) {
        if (!el.classList.contains("rn-labelled")) return;
      }
      var keep = [];
      Array.prototype.forEach.call(el.classList, function (c) {
        if (/^rn-/.test(c)) keep.push(c);
        else if (KIT_CLASSES[c]) keep.push(KIT_CLASSES[c]);
      });
      el.setAttribute("class", keep.join(" "));
    });
    var article = doc.createElement("article");
    article.className = "rn";
    while (main.firstChild) article.appendChild(main.firstChild);
    doc.body.innerHTML = "";
    doc.body.appendChild(article);
    return doc;
  }
  function cleanLesson(doc) {
    var root = doc.querySelector("article.rn");
    (function walk(el) {
      Array.prototype.slice.call(el.children).forEach(function (child) {
        var tag = child.localName;
        if (KEEP_TAGS.indexOf(tag) === -1) {
          // Drop what runs or embeds outright; unwrap anything else so its text stays.
          if (/^(script|style|iframe|frame|object|embed|template|link|meta|base|form|input|button|textarea|select|img|video|audio|source|picture|canvas|foreignobject|use|image)$/i.test(tag)) { child.remove(); return; }
          walk(child);
          while (child.firstChild) child.parentNode.insertBefore(child.firstChild, child);
          child.remove();
          return;
        }
        var isSvg = child.namespaceURI === "http://www.w3.org/2000/svg";
        Array.prototype.slice.call(child.attributes).forEach(function (a) {
          var n = a.name.toLowerCase();
          var ok = KEEP_ATTRS[n] || (isSvg && (SVG_ATTRS.indexOf(n) !== -1 || (SVG_PAINT.indexOf(n) !== -1 && /^[#\w.\- ]*$/.test(a.value))));
          if (n === "data-tile" && !TILES[a.value]) ok = false;
          if (!ok) child.removeAttribute(a.name);
        });
        walk(child);
      });
    })(root);
    return root;
  }

  // ---------------------------------------------------------------------
  // A lesson note made a written note (⋯ › Convert to Written Note): the
  // same lesson in the editor's own blocks, so every part of it can be
  // changed. Sections become headings; every list and word list a table
  // (Japanese | English, or the list's own columns); tips a bulleted list;
  // explainer cards callouts; formulas a list. Particles stay marked
  // (bold blue in the file, drawn in the particle colour),
  // ✓ / ✗ their colours, a frequency meter becomes ●●●○○. Romaji goes --
  // furigana and kana carry the reading -- except beside a tip's examples,
  // which are often about the sound (テーブル tēburu). A section's
  // subtitle and the date line go too: the note's own date says it.
  // Anything the converter doesn't know keeps its text.
  // ---------------------------------------------------------------------
  function meter(svg) {
    var on = Array.prototype.filter.call(svg.querySelectorAll("rect"), function (r) { return /^#7aa860$/i.test(r.getAttribute("fill") || ""); }).length;
    var all = svg.querySelectorAll("rect").length || 5;
    return new Array(on + 1).join("●") + new Array(all - on + 1).join("○");
  }
  function inl(el) {
    if (!el) return "";
    return Array.prototype.map.call(el.childNodes, function (n) {
      if (n.nodeType === 3) return esc(n.nodeValue);
      if (n.nodeType !== 1) return "";
      var tag = n.localName, c = n.classList;
      if (tag === "rt" || tag === "rp") return "";
      if (tag === "svg") return meter(n);
      if (tag === "br") return "<br>";
      if (c.contains("particle")) return '<b><span class="rw-c" data-c="blue">' + inl(n) + "</span></b>";
      if (c.contains("rn-x")) return '<span class="rw-c" data-c="clay">' + inl(n) + "</span>";
      if (c.contains("rn-ok")) return '<span class="rw-c" data-c="green">' + inl(n) + "</span>";
      if (c.contains("rn-slot") || tag === "u") return "<u>" + inl(n) + "</u>";
      if (c.contains("rn-hl") || tag === "b" || tag === "strong") return "<b>" + inl(n) + "</b>";
      if (tag === "i" || tag === "em") return "<i>" + inl(n) + "</i>";
      if (c.contains("rn-note")) return inl(n);
      return inl(n);
    }).join("");
  }
  function trimmed(html) { return String(html).replace(/^(\s|<br>)+|(\s|<br>)+$/g, ""); }
  function leadOf(row) {
    var lead = row.querySelector(":scope > .rn-lead");
    if (!lead) return "";
    var t = trimmed(lead.classList.contains("rn-num") ? inl(lead) + "." : inl(lead));
    return t ? (/\p{Extended_Pictographic}|●|○/u.test(t) ? t : "<b>" + t + "</b>") + " " : "";
  }
  function table(head, rows) {
    return "<table><thead><tr>" + head.map(function (h) { return "<th>" + h + "</th>"; }).join("") + "</tr></thead><tbody>" +
      rows.map(function (r) { return "<tr>" + r.map(function (c) { return "<td>" + c + "</td>"; }).join("") + "</tr>"; }).join("") +
      "</tbody></table>";
  }
  function stJp(st) { return trimmed(inl(st.querySelector(".rn-jp"))); }
  function stEn(st) { return trimmed(inl(st.querySelector(".rn-en"))); }
  function stCell(st) { var jp = stJp(st), en = stEn(st); return jp && en ? jp + "<br>" + en : jp || en; }
  // A list: one stack a row reads Japanese | English; two or more give a
  // column each (under the list's own header), the English under its line.
  function listTable(list) {
    var hdr = list.querySelector(":scope > .rn-hdr");
    var rows = Array.prototype.filter.call(list.querySelectorAll(":scope > .rn-r"), function (r) { return !r.classList.contains("rn-hdr"); });
    var width = Math.max.apply(null, rows.map(function (r) { return r.querySelectorAll(":scope > .rn-st").length; }).concat([1]));
    if (width === 1 && rows.length === 1) {
      var only = rows[0].querySelector(":scope > .rn-st");
      return "<p>" + leadOf(rows[0]) + (only ? stCell(only) : "") + "</p>";
    }
    if (width === 1) {
      return table(["Japanese", "English"], rows.map(function (r) {
        var st = r.querySelector(":scope > .rn-st");
        return [leadOf(r) + (st ? stJp(st) : ""), st ? stEn(st) : ""];
      }));
    }
    var head = hdr ? Array.prototype.slice.call(hdr.children, 1).map(function (h) { return trimmed(inl(h)); }) : [];
    while (head.length < width) head.push("");
    return table(head.slice(0, width), rows.map(function (r) {
      var cells = Array.prototype.map.call(r.querySelectorAll(":scope > .rn-st"), stCell);
      while (cells.length < width) cells.push("");
      cells[0] = leadOf(r) + cells[0];
      return cells;
    }));
  }
  function tilesTable(list) {
    return table(["Japanese", "English"], Array.prototype.map.call(list.querySelectorAll(".rn-tile"), function (t) {
      var ic = t.querySelector(".rn-ic"), st = t.querySelector(".rn-st");
      return [(ic ? trimmed(inl(ic)) + " " : "") + (st ? stJp(st) : ""), st ? stEn(st) : ""];
    }));
  }
  function tipItem(tip) {
    var dot = tip.querySelector(".rn-dot, .rn-lead"), body = tip.querySelector(":scope > div:last-child");
    if (!body || body === dot) return "";
    var text = body.cloneNode(true);
    text.querySelectorAll(".rn-ex").forEach(function (x) { x.remove(); });
    var ex = Array.prototype.map.call(body.querySelectorAll(".rn-ex"), function (x) {
      var ro = x.querySelector(".rn-ex-ro"), en = trimmed(inl(x.querySelector(".rn-ex-en")));
      return "<li>" + trimmed(inl(x.querySelector(".rn-ex-jp"))) + (ro && ro.textContent.trim() ? " " + esc(ro.textContent.trim()) : "") + (en ? " · " + en : "") + "</li>";
    }).join("");
    if (ex) ex = "<ul>" + ex + "</ul>";
    var d = dot ? trimmed(inl(dot)) : "";
    return "<li>" + (d ? "<b>" + d + "</b> " : "") + trimmed(inl(text)) + ex + "</li>";
  }
  function writtenBlocks(el, out) {
    Array.prototype.forEach.call(el.children, function (n) {
      var c = n.classList, tag = n.localName;
      if (c.contains("rn-eyebrow") || tag === "h1") return;
      if (c.contains("rn-sec-head")) { out.push("<h2>" + trimmed(inl(n.children[1] || n)) + "</h2>"); return; }
      if (/^h[1-4]$/.test(tag)) { var h = trimmed(inl(n)); if (h) out.push("<" + (tag === "h4" ? "h3" : tag) + ">" + h + "</" + (tag === "h4" ? "h3" : tag) + ">"); return; }
      if (c.contains("rn-list")) { out.push(listTable(n)); return; }
      if (c.contains("rn-tiles")) { out.push(tilesTable(n)); return; }
      if (c.contains("rn-tips")) { out.push("<ul>" + Array.prototype.map.call(n.querySelectorAll(".rn-tip"), tipItem).join("") + "</ul>"); return; }
      if (c.contains("rn-tip")) { out.push("<ul>" + tipItem(n) + "</ul>"); return; }
      if (c.contains("rn-formula")) {
        out.push("<ul>" + Array.prototype.map.call(n.querySelectorAll(".rn-fl"), function (fl) {
          var lab = trimmed(inl(fl.querySelector(".rn-lab"))), fe = trimmed(inl(fl.querySelector(".rn-fe")));
          return "<li>" + (lab ? "<b>" + lab + "</b> " : "") + trimmed(inl(fl.querySelector(".rn-fj"))) + (fe ? " · " + fe : "") + "</li>";
        }).join("") + "</ul>");
        return;
      }
      if (c.contains("rn-card") && n.querySelector(".rn-kind")) {
        var sub = trimmed(inl(n.querySelector(".rn-kind-sub")));
        out.push('<div class="rw-co"><p><b>' + trimmed(inl(n.querySelector(".rn-kind"))) + "</b>" + (sub ? " · " + sub : "") + "</p>" +
          Array.prototype.map.call(n.querySelectorAll(".rn-st"), function (st) { return "<p>" + stCell(st) + "</p>"; }).join("") + "</div>");
        return;
      }
      if (c.contains("rn-st")) { var s = stCell(n); if (s) out.push("<p>" + s + "</p>"); return; }
      if (tag === "p" || !n.children.length || !n.querySelector("div, p, section, header, h1, h2, h3, h4, ul, ol, table")) {
        var t = trimmed(inl(n));
        if (t) out.push("<p>" + t + "</p>");
        return;
      }
      writtenBlocks(n, out);
    });
    return out;
  }
  // A whole note as a written one -- { title, html } -- or null when it's
  // already written. A lesson's topic (its h1) becomes the note's name, so
  // the page reads name, then where it's from and its date, then the
  // lesson; a note without one keeps its name.
  function writtenHtml(html, title) {
    var doc = parse(html);
    if (writer.isWritten(doc)) return null;
    if (isKitOriginal(doc)) fromKit(doc);
    var lesson = doc.querySelector("article.rn");
    var h1 = lesson && lesson.querySelector(".rn-top h1");
    var topic = h1 ? h1.textContent.replace(/\s+/g, " ").trim() : "";
    if (topic) title = topic.slice(0, 200);
    var body = lesson ? writtenBlocks(cleanLesson(doc), []).join("") : doc.body.innerHTML;
    return { title: title, html: writer.fileHtml(title, writer.cleanHtml(body)) };
  }
  var study = (function () {
    var d = { english: true, furigana: true };
    try { Object.assign(d, JSON.parse(localStorage.getItem(STUDY_KEY) || "{}")); } catch (e) {}
    return d;
  })();
  function saveStudy() {
    // A book opens with its English hidden, whatever I left on last time.
    var keep = Object.assign({}, study);
    delete keep.bookEnglish;
    try { localStorage.setItem(STUDY_KEY, JSON.stringify(keep)); } catch (e) {}
  }
  function applyStudy() {
    var body = hostEl && hostEl.querySelector(".rn, .bk-read");
    if (!body) return;
    body.classList.toggle("bk-english", !!study.bookEnglish);
    body.classList.toggle("rn-no-english", !study.english);
    body.classList.toggle("rn-no-furigana", !study.furigana);
    hostEl.querySelectorAll("[data-study]").forEach(function (b) { b.setAttribute("aria-checked", String(!!study[b.dataset.study])); });
  }
  function setStudy(key, on) {
    study[key] = on;
    saveStudy();
    // Changing what's hidden starts the reveal over.
    if (hostEl) hostEl.querySelectorAll(".rn-st.rn-shown").forEach(function (s) { s.classList.remove("rn-shown"); });
    applyStudy();
  }
  function hidden(el) {
    if (!el || !el.closest(".rn")) return false;
    var body = el.closest(".rn"), st = el.closest(".rn-st");
    if (st && st.classList.contains("rn-shown")) return false;
    if (el.classList.contains("rn-en")) return body.classList.contains("rn-no-english");
    return false;
  }
  // A covered item uncovers on a tap; tapping
  // the Japanese opens its romaji under it, as in the reference tables --
  // one at a time, closed by tapping it again or anywhere else.
  var romajiOpen = null;
  function setRomaji(st) {
    if (romajiOpen && romajiOpen !== st) {
      romajiOpen.classList.remove("rn-ro-on");
      var prev = romajiOpen.querySelector(".rn-jp");
      if (prev) prev.setAttribute("aria-expanded", "false");
    }
    romajiOpen = st && st !== romajiOpen ? st : null;
    if (st) {
      st.classList.toggle("rn-ro-on", romajiOpen === st);
      st.querySelector(".rn-jp").setAttribute("aria-expanded", String(romajiOpen === st));
    }
  }
  function onLessonClick(e) {
    if (e.currentTarget && e.currentTarget.classList && e.currentTarget.classList.contains("rn-editing")) {
      var del = e.target.closest(".rn-del");
      if (del) del.parentElement.classList.add("rn-deleted");
      return;
    }
    var st = e.target.closest(".rn-st");
    if (st && !st.classList.contains("rn-shown")) {
      var covered = Array.prototype.some.call(st.querySelectorAll(".rn-en"), hidden);
      if (covered) { st.classList.add("rn-shown"); return; }
    }
    var jp = e.target.closest(".rn-st .rn-jp");
    setRomaji(jp && jp.hasAttribute("aria-expanded") ? st : null);
  }
  // What a line shows, without its furigana.
  function shownText(el) {
    var clone = el.cloneNode(true);
    clone.querySelectorAll("rt, rp").forEach(function (n) { n.remove(); });
    return clone.textContent.replace(/\s+/g, " ").trim();
  }
  // Editing a lesson note changes its own HTML: every piece of text I can
  // edit, and every row I can delete, is numbered (data-eid) in the parsed
  // note before it's drawn, so Done can carry the changes back to the same
  // element and save the note whole. The numbers never reach the saved file.
  var EDIT_SEL = ".rn-jp, .rn-ro, .rn-en, .rn-fj, .rn-fr, .rn-tip > div:last-child, .rn-kind-sub, .rn-top h1, .rn-desc, .rn-tag";
  var DEL_SEL = ".rn-tile, .rn-r:not(.rn-hdr), .rn-tip, .rn-formula, .rn-card, .rn-sec > .rn-st";
  var lesson = null;
  function showLesson(doc, into) {
    var root = cleanLesson(doc);
    var seq = 0;
    root.querySelectorAll(EDIT_SEL + ", " + DEL_SEL).forEach(function (el) { el.setAttribute("data-eid", String(++seq)); });
    lesson = { doc: doc, root: root };
    var body = document.createElement("div");
    body.className = "rn";
    Array.prototype.slice.call(root.childNodes).forEach(function (n) { body.appendChild(document.importNode(n, true)); });
    // Each Japanese line opens its romaji on a tap when it has one.
    romajiOpen = null;
    body.querySelectorAll(".rn-st .rn-jp").forEach(function (jp) {
      jp.setAttribute("lang", "ja");
      // No Japanese (a form that doesn't exist, its English saying so):
      // no empty line.
      var said = shownText(jp);
      if (!said || /^[—–-]+$/.test(said)) { jp.closest(".rn-st").classList.add("rn-st-none"); jp.remove(); return; }
      var ro = jp.nextElementSibling;
      if (ro && ro.classList.contains("rn-ro") && ro.textContent.trim()) {
        jp.setAttribute("role", "button");
        jp.setAttribute("tabindex", "0");
        jp.setAttribute("aria-expanded", "false");
      }
    });
    // A list whose Japanese runs long (pairs like あかるい ↔ くらい, phrases)
    // can't share its line with the English on a phone: the whole list
    // stacks the English under the Japanese, like the sentence tables.
    body.querySelectorAll(".rn-tiles").forEach(function (list) {
      var long = Array.prototype.some.call(list.querySelectorAll(".rn-jp"), function (jp) { return shownText(jp).length > 8; });
      list.classList.toggle("rn-tiles-long", long);
      // ...and one with two pictures to a row (a pair) gives every row the
      // same wider picture column, so the words and English stay in line.
      list.classList.toggle("rn-tiles-pairs", Array.prototype.some.call(list.querySelectorAll(".rn-ic"), function (ic) { return /\s/.test(ic.textContent.trim()); }));
    });
    quietPairs(body);
    tidyExamples(body);
    splitPatterns(body);
    makeFolds(body);
    makeSections(body);
    labelRows(body);
    tipGlyphs(body);
    into.replaceWith(body);
    body.addEventListener("click", onLessonClick);
    body.addEventListener("keydown", function (e) {
      if (body.classList.contains("rn-editing")) {
        // One line each: Return leaves the line instead of breaking it.
        if (e.key === "Enter" && e.target.isContentEditable) { e.preventDefault(); e.target.blur(); }
        return;
      }
      if ((e.key === "Enter" || e.key === " ") && e.target.classList && e.target.classList.contains("rn-jp")) { e.preventDefault(); onLessonClick(e); }
    });
    applyStudy();
    var find = hostEl && hostEl.querySelector("#notesFind");
    if (find) {
      find.closest(".notes-findbar").hidden = !noteQuery;
      find.value = noteQuery;
      findInNote(noteQuery);
    }
  }

  // Each section is a card whose header band folds it, led by its kind's
  // tile; inside it, everything under a heading of its own folds too
  // (makeFolds), so the note opens as an outline.
  var CHEVRON = window.RaumeStudy.shared.chevron("right", "rn-chev");
  function glyph(d) { return '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + "</svg>"; }
  // A section's kind is its hue: Grammar, Conversation,
  // Vocabulary, Practice, Watch out, Reference.
  var KIND_GLYPH = {
    blue: glyph('<path d="M3 14.5 7 3.5l4 11M4.4 10.5h5.2M12.5 9.5c0-1.4 1-2 2-2s1.5.5 1.5 1.5v5.5M16 11.5c-2.5 0-3.5.7-3.5 1.8 0 .9.6 1.4 1.5 1.4 1.2 0 2-.9 2-2.2"/>'),
    teal: glyph('<path d="M3 4.5h12v8H8.5L5 15.5v-3H3Z"/>'),
    green: glyph('<path d="M3.5 3.5h4a2 2 0 0 1 1.5.7 2 2 0 0 1 1.5-.7h4v11h-4a1.5 1.5 0 0 0-1.5 1 1.5 1.5 0 0 0-1.5-1h-4Z"/><path d="M9 4.2v11"/>'),
    orange: glyph('<path d="M11.5 3.5 14.5 6.5 6.5 14.5H3.5v-3Z"/><path d="m10 5 3 3"/>'),
    clay: glyph('<path d="M9 2.8 16 15H2Z"/><path d="M9 7.5v3.5M9 13.2v.1"/>'),
    slate: glyph('<path d="M6.5 5h8M6.5 9h8M6.5 13h8M3.5 5h.1M3.5 9h.1M3.5 13h.1"/>')
  };
  var TIP_GLYPH = {
    "!": glyph('<path d="M9 2.8 16 15H2Z"/><path d="M9 7.5v3.5M9 13.2v.1"/>'),
    "+": glyph('<path d="M6.5 13.5h5M7 16h4M9 2.5a5 5 0 0 0-3 9c.6.5 1 1.2 1 2h4c0-.8.4-1.5 1-2a5 5 0 0 0-3-9Z"/>')
  };
  var foldSeq = 0;
  // One rule: whatever has a heading of its own inside a section -- a
  // word list, a page of practice, a dialogue -- folds under it, closed
  // until tapped; the lesson's ideas (patterns, rules, tips) always show.
  // A word list with no heading folds too, as "Words".
  function makeFolds(body) {
    var blocks = [];
    body.querySelectorAll(".rn-h3").forEach(function (h) {
      var next = h.nextElementSibling;
      // A heading over the lesson's ideas ("Quick test" over tips) stays a
      // heading: those always show, as labelled rows.
      if (next && !next.matches(".rn-h3, .rn-tips, .rn-tip, .rn-formula, .rn-two")) blocks.push({ block: next, h: h });
    });
    body.querySelectorAll(".rn-tiles").forEach(function (list) {
      var block = list.parentElement.classList.contains("rn-cols2") ? list.parentElement : list;
      if (!blocks.some(function (b) { return b.block === block; })) blocks.push({ block: block, h: null });
    });
    blocks.forEach(function (b) {
      var block = b.block, h = b.h;
      var n = block.querySelectorAll(".rn-tile, .rn-r:not(.rn-hdr)").length;
      var title = h ? h.innerHTML : "Words";
      if (h) h.remove();
      var fold = document.createElement("div");
      fold.className = "rn-fold";
      var id = "rnFold" + (++foldSeq);
      fold.innerHTML = '<button type="button" class="rn-fold-head" aria-expanded="false" aria-controls="' + id + '">' +
        '<span class="rn-fold-title">' + title + "</span>" + (n ? '<span class="rn-fold-n">' + n + "</span>" : "") + CHEVRON + "</button>" +
        '<div class="rn-fold-body" id="' + id + '" hidden></div>';
      block.parentNode.insertBefore(fold, block);
      fold.querySelector(".rn-fold-body").appendChild(block);
    });
  }
  function setFold(fold, open) {
    fold.querySelector(".rn-fold-head").setAttribute("aria-expanded", String(open));
    fold.querySelector(".rn-fold-body").hidden = !open;
  }
  // Each section: its heading becomes the fold's button -- the kind's tile,
  // the title, "1 · Grammar · …" under it, a chevron -- and the rest of it
  // goes in a body the button opens and closes. Sections start open.
  function makeSections(body) {
    body.querySelectorAll(".rn-sec").forEach(function (sec) {
      var head = sec.querySelector(".rn-sec-head");
      if (!head) return;
      var num = head.querySelector(".rn-sec-num"), sub = head.querySelector(".rn-sub");
      var titleEl = Array.prototype.filter.call(head.children, function (c) { return c !== num && c !== sub; })[0];
      var id = "rnSec" + (++foldSeq);
      var tile = sec.getAttribute("data-tile") || "blue";
      head.innerHTML = '<button type="button" class="rn-sec-btn" aria-expanded="true" aria-controls="' + id + '">' +
        '<span class="rn-tile-ic" aria-hidden="true">' + (KIND_GLYPH[tile] || KIND_GLYPH.blue) + "</span>" +
        '<span><span class="rn-sec-title">' + (titleEl ? titleEl.innerHTML : "") + "</span>" +
        '<span class="rn-sub">' + esc([num, sub].map(function (x) { return x ? x.textContent.trim() : ""; }).filter(Boolean).join(" · ")) + "</span></span>" +
        CHEVRON + "</button>";
      var inner = document.createElement("div");
      inner.className = "rn-sec-body";
      inner.id = id;
      while (head.nextSibling) inner.appendChild(head.nextSibling);
      sec.appendChild(inner);
    });
  }
  function setSec(sec, open) {
    var btn = sec.querySelector(".rn-sec-btn"), inner = sec.querySelector(".rn-sec-body");
    if (!btn || !inner) return;
    btn.setAttribute("aria-expanded", String(open));
    inner.hidden = !open;
  }
  // Inside a section card each idea is a row with its label in a column on
  // the left, as in Contacts -- Pattern, い-adjective, Watch out, Tip,
  // Example -- and a hairline under it, so it's clear where each one starts
  // and ends. Word lists and practice lists keep their own headings.
  // A tip, a warning, a note or the kana a tip is about leads its row
  // the way a list row leads -- a 30px picture or glyph in the same column
  // -- so a section's text starts on one edge; its word stays for VoiceOver.
  var LEAD_PIC = {
    tip: '<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M50 14v-6M24 25l-4-4M76 25l4-4M16 46h-6M84 46h6" stroke="#d4a35b" stroke-width="4" stroke-linecap="round"/>' +
      '<path d="M50 20c-15 0-26 11-26 25 0 9 4 15 9 20 3 3 5 7 5 11h24c0-4 2-8 5-11 5-5 9-11 9-20 0-14-11-25-26-25Z" fill="#d4a35b"/>' +
      '<path d="M38 40c1-5 5-9 10-10" stroke="#fff" stroke-opacity=".6" stroke-width="4" fill="none" stroke-linecap="round"/>' +
      '<rect x="38" y="78" width="24" height="7" rx="3" fill="#a0a2b6"/><rect x="41" y="86" width="18" height="6" rx="3" fill="#8c8ea6"/></svg>',
    warn: '<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M44 18c3-5 9-5 12 0l32 56c3 5 0 11-6 11H18c-6 0-9-6-6-11Z" fill="#e0956a"/>' +
      '<path d="M50 38v22" stroke="#fff" stroke-width="8" stroke-linecap="round"/><circle cx="50" cy="72" r="4.5" fill="#fff"/></svg>'
  };
  function lrow(label, kind, nodes, lead) {
    var row = document.createElement("div");
    row.className = "rn-lrow";
    row.innerHTML = (lead ? '<div class="rn-lrow-l rn-lrow-lead" data-kind="' + kind + '">' + lead + "</div>"
      : '<div class="rn-lrow-l" data-kind="' + kind + '">' + label + "</div>") + '<div class="rn-lrow-c"></div>';
    var c = row.lastChild;
    nodes.forEach(function (n) { c.appendChild(n); });
    return row;
  }
  function tipRow(tip) {
    var dot = tip.querySelector(".rn-dot"), mark = dot ? dot.textContent.trim() : "";
    // A tip the kit led with one of its drawings keeps it.
    var pic = dot && dot.querySelector("svg[viewBox='0 0 100 100']");
    var text = tip.lastElementChild;
    // ! is a warning, a number a numbered note, kana (or a letter: L) the
    // thing it's about; any other mark (+, ?, ☎, a picture) is a tip.
    var isKana = /^([\u3040-\u30ff\u4e00-\u9fff]{1,3}|[A-Za-z])$/.test(mark), isNum = /^\d+$/.test(mark);
    var label = mark === "!" ? "Watch out" : isNum ? "Note " + mark : isKana ? esc(mark) : "Tip";
    var kind = mark === "!" ? "warn" : isNum ? "note" : isKana ? "kana" : "tip";
    var hidden = '<span class="visually-hidden">' + label + "</span>";
    var leadHtml = kind === "kana" ? '<span lang="ja"' + (mark.length > 1 ? ' class="rn-lead-long"' : "") + ">" + esc(mark) + "</span>"
      : kind === "note" ? hidden + '<span class="rn-lead-num" aria-hidden="true">' + esc(mark) + "</span>"
      : hidden + (kind === "tip" && pic ? pic.outerHTML : LEAD_PIC[kind]);
    if (dot) dot.remove();
    // "Watch out:" said again at the start of the text goes -- the label says it.
    var lead = text && text.firstElementChild;
    if (lead && mark === "!" && /^(b|strong)$/i.test(lead.tagName) && /^watch out:?$/i.test(lead.textContent.trim()) && text.firstChild === lead) {
      lead.remove();
      text.innerHTML = text.innerHTML.replace(/^\s+/, "");
    }
    // Word-sized examples (せんしゅう · senshū · last week) sit side by side
    // in columns rather than a tall stack; sentences keep a line each.
    var exs = text ? Array.prototype.slice.call(text.querySelectorAll(":scope > .rn-ex")) : [];
    var short = exs.length > 1 && exs.every(function (ex) {
      var jp = ex.querySelector(".rn-ex-jp"), en = ex.querySelector(".rn-ex-en"), ro = ex.querySelector(".rn-ex-ro");
      return jp && jp.textContent.trim().length <= 12 && (!en || en.textContent.trim().length <= 22) && (!ro || ro.textContent.trim().length <= 22);
    });
    if (short) {
      var grid = document.createElement("div");
      grid.className = "rn-exs";
      text.insertBefore(grid, exs[0]);
      exs.forEach(function (ex) { grid.appendChild(ex); });
    }
    tip.classList.add("rn-tip-row");
    return lrow(label, kind, [tip], leadHtml);
  }
  function labelRows(body) {
    body.querySelectorAll(".rn-sec-body").forEach(function (inner) {
      // An example keeps clear of the label column only where the section
      // has labels; in one of plain lines the column was just a blank strip.
      var labels = !!inner.querySelector(".rn-formula, .rn-tip, .rn-kind");
      Array.prototype.slice.call(inner.children).forEach(function flat(b) {
        if (b.classList.contains("rn-two") || b.classList.contains("rn-tips")) {
          Array.prototype.slice.call(b.children).forEach(function (c) { inner.insertBefore(c, b); flat(c); });
          b.remove();
          return;
        }
        var row = null, spot = document.createComment("");
        inner.insertBefore(spot, b);
        if (b.classList.contains("rn-formula")) row = lrow("Pattern", "pattern", [b]);
        else if (b.classList.contains("rn-tip")) row = tipRow(b);
        else if (b.classList.contains("rn-card") && b.querySelector(".rn-kind")) {
          var k = b.querySelector(".rn-kind");
          // い-adjective → い-adj. (the textbook abbreviation): the label
          // column stays as narrow as Pattern / Tip / Watch out.
          var label = k.innerHTML.replace(/adjective\b/gi, "adj.");
          k.remove();
          row = lrow(label, "kind", [b]);
        } else if (labels && b.classList.contains("rn-st") || (b.classList.contains("rn-card") && b.querySelector(".rn-st"))) row = lrow("Example", "example", [b], '<span class="visually-hidden">Example</span>');
        if (row) inner.replaceChild(row, spot); else spot.remove();
      });
    });
  }
  // A tip's mark becomes a glyph: ! a warning (orange), + a lightbulb;
  // a number stays a number.
  function tipGlyphs(body) {
    body.querySelectorAll(".rn-dot").forEach(function (dot) {
      var mark = dot.textContent.trim();
      if (!TIP_GLYPH[mark]) return;
      dot.innerHTML = TIP_GLYPH[mark];
      dot.classList.add(mark === "!" ? "rn-dot-warn" : "rn-dot-tip");
    });
  }
  // Right / wrong examples sit on lines of their own (css), so the spacing
  // the kit put between them (a full-width space) would only add an empty line.
  function tidyExamples(body) {
    body.querySelectorAll(".rn-ok, .rn-x").forEach(function (el) {
      [el.previousSibling, el.nextSibling].forEach(function (n) {
        if (n && n.nodeType === 3 && /^[\s\u3000]*$/.test(n.data)) n.remove();
      });
    });
  }
  // A pattern's second line held "romaji · English" together; they're
  // two lines, as everywhere in raume: romaji, then English.
  function splitPatterns(body) {
    body.querySelectorAll(".rn-fr").forEach(function (fr) {
      var parts = fr.innerHTML.split(/\s+·\s+/);
      if (parts.length < 2) return;
      fr.innerHTML = parts.shift();
      var en = document.createElement("div");
      en.className = "rn-fe";
      en.innerHTML = parts.join(" · ");
      fr.parentNode.insertBefore(en, fr.nextSibling);
    });
  }
  // A pair's arrow (あかるい ↔ くらい) is quieter than the words.
  function quietPairs(body) {
    body.querySelectorAll(".rn-tile .rn-jp").forEach(function (jp) {
      Array.prototype.slice.call(jp.childNodes).forEach(function (n) {
        if (n.nodeType !== 3 || n.data.indexOf("↔") === -1) return;
        var frag = document.createDocumentFragment();
        n.data.split("↔").forEach(function (part, i) {
          if (i) { var a = document.createElement("span"); a.className = "rn-pair"; a.textContent = "↔"; frag.appendChild(a); }
          frag.appendChild(document.createTextNode(part));
        });
        jp.replaceChild(frag, n);
      });
    });
  }

  // Edit, as in iOS: the bar's Edit turns the note editable -- every line
  // of text (romaji shown), and a red ⊖ on each row to delete it -- with
  // Cancel and Done in the bar. Everything opens while editing; Done saves
  // the note to the account (and this device), Cancel puts it back.
  function editBody() { return hostEl && hostEl.querySelector(".rn"); }
  function editables(body) {
    return body.querySelectorAll(".rn-jp[data-eid], .rn-ro[data-eid], .rn-en[data-eid], .rn-fj[data-eid], .rn-fr[data-eid], .rn-fe, " +
      ".rn-kind-sub[data-eid], .rn-top h1[data-eid], .rn-desc[data-eid], .rn-tag[data-eid], .rn-tip > div[data-eid]");
  }
  function startEdit() {
    var body = editBody();
    if (!body || body.classList.contains("rn-editing")) return;
    var field = hostEl.querySelector("#notesFind");
    if (field && field.value) { field.value = ""; findInNote(""); }
    var bar = hostEl.querySelector(".notes-findbar");
    if (bar) bar.hidden = true;
    setRomaji(null);
    body.querySelectorAll(".rn-sec").forEach(function (sec) { setSec(sec, true); });
    body.querySelectorAll(".rn-fold").forEach(function (f) { setFold(f, true); });
    editables(body).forEach(function (el) {
      el.contentEditable = "plaintext-only";
      if (el.contentEditable !== "plaintext-only") el.contentEditable = "true";
      el.setAttribute("spellcheck", "false");
      el._before = el.innerHTML;
    });
    body.querySelectorAll(".rn-lrow, .rn-tile, .rn-r:not(.rn-hdr)").forEach(function (u) {
      if (u.closest(".rn-r") && u.closest(".rn-r") !== u) return;
      u.insertAdjacentHTML("beforeend", '<button type="button" class="rn-del" aria-label="Delete this row">' +
        '<svg viewBox="0 0 22 22" width="22" height="22" aria-hidden="true"><circle cx="11" cy="11" r="10" fill="currentColor"/><path d="M6.5 11h9" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg></button>');
    });
    body.classList.add("rn-editing");
    hostEl.classList.add("notes-editing");
  }
  function cleanEdited(el) {
    var c = el.cloneNode(true);
    c.querySelectorAll(".rn-pair").forEach(function (p) { p.replaceWith(document.createTextNode(p.textContent)); });
    c.querySelectorAll("[contenteditable], [data-eid]").forEach(function (n) { n.removeAttribute("contenteditable"); n.removeAttribute("data-eid"); });
    c.querySelectorAll(".rn-del").forEach(function (n) { n.remove(); });
    c.querySelectorAll(".rn-exs").forEach(function (g) { g.replaceWith.apply(g, Array.prototype.slice.call(g.childNodes)); });
    return c.innerHTML.replace(/<br\s*\/?>/gi, " ").replace(/\u00a0/g, " ");
  }
  function finishEdit(save) {
    var body = editBody(), note = findNote(openId);
    if (!body || !note || !lesson) return;
    if (!save) { rerender(); return; }
    var root = lesson.root, changed = false;
    function orig(id) { return root.querySelector('[data-eid="' + id + '"]'); }
    body.querySelectorAll(".rn-deleted").forEach(function (u) {
      var units = u.matches("[data-eid]") ? [u] : Array.prototype.slice.call(u.querySelectorAll(":scope > .rn-lrow-c > [data-eid]"));
      units.forEach(function (x) { var o = orig(x.getAttribute("data-eid")); if (o) { o.remove(); changed = true; } });
    });
    editables(body).forEach(function (el) {
      if (el.classList.contains("rn-fe") || el.closest(".rn-deleted")) return;
      var fe = el.classList.contains("rn-fr") && el.nextElementSibling && el.nextElementSibling.classList.contains("rn-fe") ? el.nextElementSibling : null;
      if (el.innerHTML === el._before && (!fe || fe.innerHTML === fe._before)) return;
      var o = orig(el.getAttribute("data-eid"));
      if (!o) return;
      o.innerHTML = cleanEdited(el) + (fe ? " · " + cleanEdited(fe) : "");
      changed = true;
    });
    if (!changed) { rerender(); return; }
    root.querySelectorAll("[data-eid]").forEach(function (n) { n.removeAttribute("data-eid"); });
    var html = "<!doctype html>\n" + lesson.doc.documentElement.outerHTML;
    var done = hostEl.querySelector("#notesDone");
    if (done) done.disabled = true;
    saveHtml(note, html).then(function () { flash = null; rerender(); }, function (err) {
      if (done) done.disabled = false;
      var f = hostEl.querySelector(".notes-flash");
      if (f) { f.hidden = false; f.className = "notes-flash notes-flash-error"; f.textContent = "Couldn’t save — " + problem(err); }
    });
  }

  // Search: the reference search's matching -- the Japanese as written,
  // its furigana readings and kana (katakana typed as hiragana too), the
  // romaji however it's spelled (kohi finds kōhī), the English.
  var toHiragana = shared.toHiragana;
  function fold(s) { var kr = window.RaumeStudy.kanaRomaji; return kr && kr.foldRomaji ? kr.foldRomaji(s) : String(s).toLowerCase(); }
  function matcher(q) {
    q = window.RaumeStudy.kanaRomaji.foldWidth(q).trim().toLowerCase();
    if (!q) return null;
    var kana = toHiragana(q), latin = /^[a-z0-9'’\-\s\u0101\u012b\u016b\u0113\u014d]+$/.test(q), qf = latin ? fold(q) : "";
    return function (el) {
      var text = shared.composeText(el.textContent).replace(/\s+/g, " ").toLowerCase();
      if (text.indexOf(q) !== -1 || toHiragana(text).indexOf(kana) !== -1) return true;
      if (!qf) return false;
      return Array.prototype.some.call(el.querySelectorAll(".rn-ro, .rn-fr"), function (r) { return fold(r.textContent).indexOf(qf) !== -1; });
    };
  }
  // What one search hit is: a word, a list row, a tip, a formula line, an
  // explainer card.
  var UNITS = ".rn-lrow, .rn-tile, .rn-r:not(.rn-hdr), .rn-tip, .rn-fl, .rn-two > .rn-card, .rn-sec > .rn-card, .rn-sec-body > .rn-card";
  function findInNote(q) {
    var body = hostEl && hostEl.querySelector(".rn");
    var box = hostEl && hostEl.querySelector(".notes-find");
    if (!body || !box) return;
    noteQuery = q;
    box.classList.toggle("has-value", !!q);
    var test = matcher(q);
    body.classList.toggle("rn-searching", !!test);
    body.querySelectorAll(".rn-miss").forEach(function (el) { el.classList.remove("rn-miss"); });
    body.querySelectorAll(".rn-fold, .rn-sec").forEach(function (f) {
      if (!test && f.dataset.wasOpen != null) { (f.classList.contains("rn-sec") ? setSec : setFold)(f, f.dataset.wasOpen === "1"); delete f.dataset.wasOpen; }
    });
    var hits = 0;
    if (test) {
      body.querySelectorAll(UNITS).forEach(function (u) {
        if (u.parentElement.closest(UNITS)) return;
        if (test(u)) hits++; else u.classList.add("rn-miss");
      });
      // Whatever has nothing left in it goes too: a list, a card, its
      // heading, a whole section.
      body.querySelectorAll(".rn-sec").forEach(function (sec) {
        var any = false;
        var inner = sec.querySelector(".rn-sec-body") || sec;
        Array.prototype.forEach.call(inner.children, function (b) {
          if (b.classList.contains("rn-sec-head") || b.classList.contains("rn-h3")) return;
          var units = b.matches(UNITS) ? [b] : Array.prototype.slice.call(b.querySelectorAll(UNITS));
          var live = units.some(function (u) { return !u.classList.contains("rn-miss") && !u.closest(".rn-miss"); });
          if (!live) b.classList.add("rn-miss");
          else {
            any = true;
            if (b.classList.contains("rn-fold")) {
              if (b.dataset.wasOpen == null) b.dataset.wasOpen = b.querySelector(".rn-fold-body").hidden ? "0" : "1";
              setFold(b, true);
            }
          }
        });
        sec.querySelectorAll(".rn-h3").forEach(function (h) {
          var next = h.nextElementSibling;
          if (!next || next.classList.contains("rn-miss")) h.classList.add("rn-miss");
        });
        if (!any) sec.classList.add("rn-miss");
        else if (inner !== sec) {
          if (sec.dataset.wasOpen == null) sec.dataset.wasOpen = inner.hidden ? "0" : "1";
          setSec(sec, true);
        }
      });
    }
    var none = hostEl.querySelector("#notesFindNone");
    if (none) none.hidden = !test || hits > 0;
  }

  // Every note's searchable pieces, from the device copy, kept until the
  // note changes: a lesson note's words, rows and tips; any other note's
  // paragraphs.
  var indexCache = {};
  function noteIndex(rec) {
    var hit = indexCache[rec.id];
    if (hit && hit.updated_at === rec.updated_at) return hit;
    var doc = parse(rec.html);
    if (isKitOriginal(doc)) fromKit(doc);
    var root = doc.querySelector("article.rn");
    var units = root ? Array.prototype.slice.call(root.querySelectorAll(UNITS)).filter(function (u) { return !u.parentElement.closest(UNITS); })
      : Array.prototype.slice.call(doc.body ? doc.body.querySelectorAll("p, li, td, h1, h2, h3, h4") : []);
    var topic = root ? topicOf(rec.html) : "";
    hit = indexCache[rec.id] = { updated_at: rec.updated_at, units: units, topic: topic };
    return hit;
  }
  // A hit as one line: its Japanese (without furigana) and English.
  function snippet(u) {
    var st = u.querySelector(".rn-st");
    var line = st ? [st.querySelector(".rn-jp"), st.querySelector(".rn-en")].filter(Boolean).map(shownText).filter(Boolean).join(" · ")
      : shownText(u);
    return line.length > 80 ? line.slice(0, 79) + "…" : line;
  }
  function searchNotes(q) {
    var res = hostEl && hostEl.querySelector("#notesResults"), groups = hostEl && hostEl.querySelector("#notesGroups");
    var box = hostEl && hostEl.querySelector(".notes-search");
    if (!res || !groups) return;
    listQuery = q;
    if (box) box.classList.toggle("has-value", !!q);
    var test = matcher(q), u = user();
    groups.hidden = !!test;
    if (!test || !u) { res.hidden = true; res.innerHTML = ""; return; }
    deviceList(u.id).then(function (have) {
      if (listQuery !== q) return;
      var byId = {};
      have.forEach(function (rec) { byId[rec.id] = rec; });
      var rows = classNotes().filter(function (n) { return !markFilter || n.source === markFilter; }).sort(byDate).map(function (n) {
        var rec = byId[n.id], idx = rec && rec.html != null ? noteIndex(rec) : { units: [], topic: "" };
        var found = idx.units.filter(test);
        var named = test({ textContent: titleOf(n) + " " + n.title + " " + idx.topic, querySelectorAll: function () { return []; } });
        return found.length || named ? { n: n, found: found, topic: idx.topic } : null;
      }).filter(Boolean);
      res.hidden = false;
      res.innerHTML = rows.length
        ? '<h2 class="help-head notes-group-head">' + (rows.length === 1 ? "1 note" : rows.length + " notes") + "</h2>" +
          '<ul class="notes-card">' + rows.map(function (r) {
            var sub = r.found.length ? snippet(r.found[0]) + (r.found.length > 1 ? " — and " + (r.found.length - 1) + " more" : "") : (r.topic || shortDate(r.n.note_date));
            return '<li><button type="button" class="notes-row" data-note="' + esc(r.n.id) + '" data-find="1">' + noteTile(r.n) +
              '<span class="notes-row-tx"><span class="notes-row-title">' + esc(titleOf(r.n)) + "</span>" +
              '<span class="notes-row-sub" lang="ja">' + esc(sub) + "</span></span></button></li>";
          }).join("") + "</ul>"
        : '<p class="notes-filter-empty">No notes have “' + esc(q.trim()) + "”.</p>";
    });
  }

  // ---------------------------------------------------------------------
  // Any other note, inside the sealed frame
  // ---------------------------------------------------------------------
  var DROP = "script, iframe, frame, frameset, object, embed, applet, meta, base, portal, link:not([rel~='stylesheet' i])";
  // Parse the note (inert: DOMParser runs nothing and loads nothing), then
  // drop everything that runs, navigates or embeds -- the frame couldn't run
  // it anyway; this keeps the copy tidy and its links sensible.
  function cleanNote(html) {
    var doc = parse(html);
    doc.querySelectorAll(DROP).forEach(function (el) { el.remove(); });
    doc.querySelectorAll("*").forEach(function (el) {
      Array.prototype.slice.call(el.attributes).forEach(function (a) {
        var n = a.name.toLowerCase();
        if (n.indexOf("on") === 0 || n === "srcdoc" || n === "formaction" || n === "action" || n === "ping") el.removeAttribute(a.name);
        else if ((n === "src" || n === "href" || n === "xlink:href") && /^\s*(javascript|vbscript):/i.test(a.value)) el.removeAttribute(a.name);
      });
    });
    // Links: within the note they scroll to the spot; out to the web they
    // open in Safari; anything else (a relative link to another file of the
    // export) has nowhere to go, so it reads as plain text.
    doc.querySelectorAll("a[href], area[href]").forEach(function (a) {
      var href = a.getAttribute("href").trim();
      if (href.charAt(0) === "#") a.setAttribute("target", "_self");
      else if (/^(https?:|mailto:|tel:)/i.test(href)) { a.setAttribute("target", "_blank"); a.setAttribute("rel", "noopener noreferrer"); }
      else a.removeAttribute("href");
    });
    return doc;
  }
  // The frame's height, drawn through one constructed sheet so nothing
  // carries a style="" attribute (as shared.js swipeRows does).
  var heightSheet = null;
  function setFrameHeight(frame, px) {
    var h = Math.max(120, Math.ceil(px));
    if (!heightSheet && "adoptedStyleSheets" in document && typeof CSSStyleSheet === "function") {
      try {
        heightSheet = new CSSStyleSheet();
        document.adoptedStyleSheets = document.adoptedStyleSheets.concat([heightSheet]);
      } catch (e) { heightSheet = null; }
    }
    if (heightSheet) heightSheet.replaceSync(".note-frame { height: " + h + "px; }");
    else frame.style.height = h + "px";
  }
  function frameDoc(frame) {
    try { return frame.contentDocument; } catch (e) { return null; }
  }
  function measure(frame) {
    var doc = frameDoc(frame);
    if (!doc || !doc.body) return;
    var b = doc.body, view = doc.defaultView || window, cs = view.getComputedStyle(b);
    var h = b.getBoundingClientRect().height + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
    setFrameHeight(frame, Math.max(h, b.scrollHeight || 0));
  }
  // Copies a cleaned note into the frame: its stylesheets into the frame's
  // <head> (beside the frame's own base styles, which every rule beats), its
  // <html> attributes and its body. Returns false when the frame can't be
  // reached (raume opened from a file, where every frame is a stranger).
  function fillFrame(frame, html) {
    var doc = frameDoc(frame);
    if (!doc || !doc.head || !doc.body) return false;
    var src = cleanNote(html);
    doc.querySelectorAll("[data-note-head]").forEach(function (el) { el.remove(); });
    src.head.querySelectorAll("style, link[rel~='stylesheet' i]").forEach(function (el) {
      var copy = doc.importNode(el, true);
      copy.setAttribute("data-note-head", "");
      doc.head.appendChild(copy);
    });
    ["lang", "dir", "class", "style"].forEach(function (n) {
      var v = src.documentElement.getAttribute(n);
      if (v != null) doc.documentElement.setAttribute(n, v);
    });
    doc.documentElement.replaceChild(doc.importNode(src.body, true), doc.body);
    // A link within the note scrolls this page (the frame never scrolls
    // itself -- it's as tall as the note).
    doc.addEventListener("click", function (e) {
      var a = e.target && e.target.closest && e.target.closest("a[href^='#'], area[href^='#']");
      if (!a) return;
      e.preventDefault();
      var id = decodeURIComponent(a.getAttribute("href").slice(1));
      var target = id ? (doc.getElementById(id) || doc.getElementsByName(id)[0]) : null;
      var offset = target ? target.getBoundingClientRect().top : 0;
      var top = frame.getBoundingClientRect().top + offset + (window.scrollY || 0) - 96;
      var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: Math.max(0, top), behavior: reduce ? "auto" : "smooth" });
    });
    var again = function () { measure(frame); };
    doc.addEventListener("load", again, true); // images, stylesheets
    if (window.ResizeObserver) {
      try { var ro = new ResizeObserver(again); ro.observe(doc.body); ro.observe(frame); } catch (e) {}
    }
    if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(again, function () {});
    again();
    return true;
  }
  function showInFrame(html, into) {
    var frame = document.createElement("iframe");
    frame.className = "note-frame";
    frame.hidden = true;
    frame.title = into.dataset.title || "Note";
    // allow-modals only so Print can open the print sheet for the frame
    // itself: with no allow-scripts, nothing in the note can ever use it.
    frame.setAttribute("sandbox", "allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-modals");
    frame.setAttribute("referrerpolicy", "no-referrer");
    frame.addEventListener("load", function () {
      if (!frame.isConnected || !/notes-frame\.html$/.test(frame.src)) return;
      frame.hidden = false; // measured as it fills, so it must be laid out
      if (fillFrame(frame, html)) { into.remove(); return; }
      frame.hidden = true;
      into.textContent = "This note opens only when raume runs from its web address, not from a file.";
    });
    into.after(frame);
    frame.src = "notes-frame.html";
  }

  // ---------------------------------------------------------------------
  // Sheets: a name, a date or a link -- Cancel, the title and its action
  // in the head as in Report a Problem, the form's own fields under it
  // ---------------------------------------------------------------------
  // o: { title, message?, label, type?, value, confirm, onConfirm(value) },
  // or o.fields for several, each with its label over it. A field with
  // options is a pop-up of them, plus None and New category….
  var NEW_OPTION = "__new__";
  function fieldSheet(o) {
    var list = o.fields || [o];
    var s = shared.openSheet({ className: "ios-confirm", html: '<div class="ios-confirm-scrim"></div>' +
      '<form class="ios-confirm-sheet" role="dialog" aria-modal="true" aria-labelledby="notesFieldTitle">' +
      '<div class="ios-confirm-group"><div class="tpick-head"><button type="button" class="tpick-cancel">Cancel</button>' +
      '<h2 class="tpick-title" id="notesFieldTitle">' + esc(o.title) + "</h2>" +
      '<button type="submit" class="tpick-cancel br-send">' + esc(o.confirm) + "</button></div>" +
      '<div class="field-sheet-body">' + (o.message ? '<p class="cv-hint">' + esc(o.message) + "</p>" : "") +
      list.map(function (f) {
        var name = o.fields ? "<span>" + esc(f.label) + "</span>" : ""; // one field is named by the title
        if (f.options) {
          return '<label class="cv-field">' + name + '<span class="cv-select"><select data-field>' +
            '<option value="">None</option>' + f.options.map(function (v) { return '<option value="' + esc(v) + '">' + esc(v) + "</option>"; }).join("") +
            '<option value="' + NEW_OPTION + '">New category…</option></select><span class="cv-table-chev">' + shared.chevron("updown") + "</span></span></label>" +
            '<label class="cv-field" hidden><span>New category name</span><input type="text" maxlength="60" autocomplete="off"></label>';
        }
        // An address types as text (inputmode url): "jisho.org" is fine here.
        return '<label class="cv-field">' + name + '<input data-field type="' + (f.type === "url" ? "text" : f.type || "text") + '" autocomplete="off"' +
          (f.optional ? "" : " required") +
          (f.type === "url" ? ' inputmode="url" autocapitalize="none" autocorrect="off" spellcheck="false"' : "") + ' aria-label="' + esc(f.label) + '"></label>';
      }).join("") +
      (o.destroy ? '<button type="button" class="fc-btn br-danger" data-field-destroy>' + esc(o.destroy.label) + "</button>" : "") +
      "</div></div></form>" });
    var host = s.host, close = s.close;
    var fields = Array.prototype.slice.call(host.querySelectorAll("[data-field]"));
    function newName(f) { return f.closest(".cv-field").nextElementSibling.querySelector("input"); }
    list.forEach(function (f, i) {
      var el = fields[i];
      el.value = f.value || "";
      if (!f.options) { el.addEventListener("input", function () { el.setCustomValidity(""); }); return; }
      el.addEventListener("change", function () {
        var input = newName(el), on = el.value === NEW_OPTION;
        input.closest(".cv-field").hidden = !on;
        input.required = on;
        if (on) input.focus({ preventScroll: true });
      });
    });
    host.querySelector(".tpick-cancel").addEventListener("click", close);
    if (o.destroy) host.querySelector("[data-field-destroy]").addEventListener("click", function () { close(); o.destroy.onConfirm(); });
    host.querySelector("form").addEventListener("submit", function (e) {
      e.preventDefault();
      var vs = fields.map(function (f) { return (f.value === NEW_OPTION ? newName(f) : f).value.trim(); });
      if (fields.some(function (f, i) { return (f.required || f.value === NEW_OPTION) && !vs[i]; })) return;
      if (o.check && !o.check(vs, fields)) return;
      close();
      if (o.fields) o.onConfirm(vs); else o.onConfirm(vs[0]);
    });
    var field = fields[0];
    field.focus({ preventScroll: true });
    if (field.select && field.type === "text" && field.value) field.select();
  }

  // ---------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------
  function pickFiles(multiple, then) {
    var input = document.createElement("input");
    input.type = "file";
    input.accept = ".html,.htm,text/html";
    input.multiple = !!multiple;
    input.className = "notes-file-input";
    input.addEventListener("change", function () {
      var files = Array.prototype.slice.call(input.files || []);
      input.remove();
      if (files.length) then(files);
    });
    document.body.appendChild(input);
    input.click();
  }
  function isHtmlFile(file) { return /\.x?html?$/i.test(file.name) || /html/.test(file.type || ""); }
  // ---------------------------------------------------------------------
  // Words in the Journal's questions and in a book that raume's tables have: a dotted
  // underline, and a tap opens the word (reading, meaning, speaker) with
  // Open in Vocabulary. A note itself stays plain: its words are never
  // underlined or tappable. Matched longest word first. Left plain: numbers, counters, clock times and dates (Numbers &
  // Counting, Days of the Month, Hours, Minutes), particles, one-kana
  // words, and words I already know (the tables' Known).
  // ---------------------------------------------------------------------
  function normWord(s) { return String(s || "").replace(/[〜~\s。．.!！?？]/g, ""); }
  var LINK_SKIP_CATEGORY = "Numbers & Counting";
  var LINK_SKIP_TABLES = { 9: true, 26: true, 30: true, 31: true }; // Particles, Days of the Month, Hours, Minutes
  var LINK_SKIP_IN = "rt, rp, a, button, code, pre, input, textarea, .nw";
  var HAS_JAPANESE = /[\u3040-\u30ff\u3400-\u9fff]/;
  var KANA_ONLY = /^[\u3040-\u30ff]+$/;
  var LINK_PARTICLE_NEXT = "はがをにでともへのやかねよ";
  // "About" after a number, with or without its counter: 6分くらい, 3つぐらい,
  // 100くらい. Anywhere else くらい stays plain (暗い, どのくらい, 子供くらい).
  var ABOUT = ["くらい", "ぐらい"];
  var AMOUNT_BEFORE = new RegExp("(?:[0-9０-９]+|(?:^|[^\u3400-\u9fff々])[一二三四五六七八九十百千万]+)(?:" +
    shared.speech.counters.concat("つ").sort(function (a, b) { return b.length - a.length; }).join("|") + ")?$");
  function aboutAt(cs, i, last, idx) {
    for (var k = 0; k < ABOUT.length; k++) {
      var form = ABOUT[k], len = form.length;
      if (idx.about && idx.about[form] && cs.substr(i, len) === form && last[i + len - 1] && AMOUNT_BEFORE.test(cs.slice(0, i))) return { len: len, ids: idx.about[form] };
    }
    return null;
  }
  function segsPlain(jp) { return (jp || []).map(function (g) { return g.kanji || g.text || g.p || ""; }).join(""); }
  function segsReading(jp) { return (jp || []).map(function (g) { return g.kanji ? (g.reading || g.kanji) : (g.text || g.p || ""); }).join(""); }
  // An い-adjective's other forms (薄く, 寒かった, よかった).
  function adjFormsOf(row) {
    var v = fc.vocabIndex;
    return v && v.adjFormsOf ? v.adjFormsOf(row).map(function (f) { return f.jp; }) : [];
  }
  function linkIndex() {
    var map = {}, longest = 0, tables = {}, reads = {}, spelt = {}, verbs = {}, particles = [], about = {};
    var tc = window.RaumeStudy.tableCustom, vidx = fc.vocabIndex || {};
    function add(form, id, reading, isSpelling) {
      form = normWord(form);
      if (!form || /[0-9０-９〜~]/.test(form) || (form.length < 2 && KANA_ONLY.test(form))) return;
      var ids = map[form] || (map[form] = []);
      if (ids.indexOf(id) === -1) ids.push(id);
      if (form.length > longest) longest = form.length;
      var key = form + "|" + id;
      (reads[key] = reads[key] || {})[shared.foldKana(reading)] = true;
      if (isSpelling) spelt[key] = true;
    }
    (window.RaumeStudy.data && window.RaumeStudy.data.vocabularyTables || []).forEach(function (t) {
      if (t.id === 9) t.rows.forEach(function (row) {
        var form = normWord(segsPlain(row.jp));
        particles.push(form);
        // くらい / ぐらい after an amount is "about": the one particle linked.
        if (ABOUT.indexOf(form) !== -1 && row.id && !(tc && tc.isHidden && tc.isHidden(t.id))) { about[form] = [row.id]; tables[row.id] = t; }
      });
      if (t.tableClass === "vocab-kanji" || t.tableClass === "vocab-sentences" || t.category === LINK_SKIP_CATEGORY || LINK_SKIP_TABLES[t.id]) return;
      if (tc && tc.isHidden && tc.isHidden(t.id)) return;
      t.rows.forEach(function (row) {
        if (!row.id) return;
        tables[row.id] = t;
        if (row.type === "verb-pair") verbs[row.id] = normWord(segsPlain(row.forms[0].jp));
        var jps = row.type === "verb-pair" ? (row.forms || []).map(function (f) { return f.jp; }) : [row.jp].concat(adjFormsOf(row).filter(function (jp) { return segsReading(jp).length > 2; }));
        if (row.type === "verb-pair" && vidx.verbFormsOf) {
          // A conjugated form needs three characters at least: した or
          // でて alone is too often the end of something else.
          (vidx.verbFormsOf(row, segsPlain, segsReading) || []).forEach(function (f) {
            if (segsReading(f.jp).length > 2) jps.push(f.jp);
          });
          // ...and "let's" (あげましょう), from the ます form.
          var masu = row.forms[1].jp, end = masu[masu.length - 1];
          if (end && /ます$/.test(end.text || "")) jps.push(masu.slice(0, -1).concat({ text: end.text.replace(/ます$/, "ましょう") }));
        }
        jps.forEach(function (jp) {
          if (!jp) return;
          var reading = segsReading(jp);
          add(segsPlain(jp), row.id, reading, true);
          add(reading, row.id, reading);
        });
      });
    });
    // A word in raume's own tables and also in one of mine (a class
    // table) is shown once, from raume's table: the class copy
    // repeats it.
    Object.keys(map).forEach(function (form) {
      var ids = map[form];
      if (ids.length < 2 || !ids.some(function (id) { return !tables[id].__custom; })) return;
      map[form] = ids.filter(function (id) { return !tables[id].__custom; });
    });
    // Kana a word is really spelt in is that word (あげます is "to give"),
    // not one written in kanji that only sounds the same (揚げます).
    Object.keys(map).forEach(function (form) {
      var own = map[form].filter(function (id) { return spelt[form + "|" + id]; });
      if (own.length) map[form] = own;
      // A word's own row beats a verb's form: いただきます isn't いただく.
      if (own.some(function (id) { return !verbs[id]; })) map[form] = own.filter(function (id) { return !verbs[id] || verbs[id] === form; });
    });
    // ...and a particle's kana is the particle: くらい (about) is not 暗い.
    particles.forEach(function (form) {
      if (map[form] && !map[form].some(function (id) { return spelt[form + "|" + id]; })) delete map[form];
    });
    return { map: map, longest: longest, tables: tables, reads: reads, verbs: verbs, about: about };
  }
  // Underlines the words of `root` (a Journal question). Each
  // element's own text and ruby are read as one line, so a word split by
  // its furigana (<ruby>高<rt>たか</rt></ruby>い) still matches; a word never
  // spans two elements.
  function linkWords(root, idx) {
    if (!root) return;
    idx = idx || linkIndex();
    if (!idx.longest) return;
    var v = vocab(), known = v.knownWordTest ? v.knownWordTest() : function () { return false; };
    var parents = [], seen = new Set();
    var walker = document.createTreeWalker(root, 4), t;
    while ((t = walker.nextNode())) {
      var par = t.parentElement;
      if (!par || seen.has(par) || !HAS_JAPANESE.test(t.nodeValue)) continue;
      if (par.closest(LINK_SKIP_IN)) continue;
      // Text inside a ruby's base (bare or in an <rb>) belongs to the
      // ruby's parent's line.
      var ruby = par.closest("ruby");
      var line = ruby ? ruby.parentElement : par;
      if (line && line.classList.contains("jk")) line = line.parentElement;
      if (!line || seen.has(line) || line.closest(LINK_SKIP_IN)) continue;
      seen.add(par); seen.add(line);
      parents.push(line);
    }
    parents.forEach(function (line) { linkLine(line, idx, known); });
  }
  // Kana spelling a word of the tables that isn't that word here: the end
  // of a word written in kanji (泣[きました] is not "came", 高[かった] not
  // "bought"), a noun running into する ([どうし]た is not 動詞), and ある
  // before a noun ("a certain": ある日, あるところ), unless a particle before
  // it makes it "there is".
  var NOUN_AFTER_ARU = /^(日|ところ|人|時|町|村|朝|晩|夜|国|男|女)/;
  function otherWord(cs, i, len, afterParticle) {
    var w = cs.substr(i, len), next = cs.substr(i + len);
    if (!KANA_ONLY.test(w)) return false;
    // じゃありません is "is not", not "there isn't".
    if (/^(ありません|ありませんでした|ない|なかった)$/.test(w) && /(じゃ|では)$/.test(cs.slice(0, i))) return true;
    if (w === "じゃあ" && /^り/.test(next)) return true;
    if (i && /[\u3400-\u9fff]/.test(cs.charAt(i - 1)) && /^(き(ます|ました|ません|ませんでした)|かった|きて|きた)$/.test(w)) return true;
    if (/し$/.test(w) && /^[たてま]/.test(next)) return true;
    // それです is それ and です, not それで; the こう of 行こう is "let's".
    if (/で$/.test(w) && /^(?:す(?![ぁ-ん])|す[かがけしねよ]|した|しょう)/.test(next)) return true;
    if (w === "こう" && i && /[\u3400-\u9fff]/.test(cs.charAt(i - 1))) return true;
    return w === "ある" && !afterParticle && NOUN_AFTER_ARU.test(next);
  }
  // A word of the tables spelt in the other kana (ネコ for 猫, えび for エビ): a
  // whole run of katakana, never a verb (カエル is no 帰る), or hiragana that
  // isn't the end of a word written in kanji. Returns the tables' spelling.
  function otherScript(cs, i, len, idx) {
    var w = cs.substr(i, len), form;
    if (/^[\u30a1-\u30ff]+$/.test(w)) {
      if (/[\u30a1-\u30fa\u30fc]/.test(cs.charAt(i - 1) + cs.charAt(i + len))) return w;
      form = shared.toHiragana(w);
    } else if (/^[\u3041-\u309fー]+$/.test(w) && !/[\u3400-\u9fff]/.test(cs.charAt(i - 1))) form = shared.toKatakana(w);
    return form && (idx.map[form] || []).some(function (id) { return !idx.verbs[id]; }) ? form : w;
  }
  function isOwn(id) { return /^book:/.test(id); }
  function linkLine(line, idx, known) {
    // The line as units -- one per character of its own text, one per
    // ruby -- read without its spaces, since a text may space its
    // phrases (ごちそうさま でした is one expression). A particle may only
    // end a word (そうですか), never start or sit inside one (は｜し is not
    // はし); any other element in the line ends a word.
    var units = [], cs = "", unitAt = [], first = [], last = [], isP = [], spaced = [], gap = false;
    // The furigana over a match names the word: 家(いえ) is not 家(うち), and
    // the ぼん of 3本 is no book. Without furigana any reading will do.
    function readAs(ids, i, len, form) {
      var us = units.slice(unitAt[i], unitAt[i + len - 1] + 1).filter(function (u) { return !u.space; });
      if (us.some(function (u) { return u.said === ""; })) return ids;
      var said = shared.foldKana(us.map(function (u) { return u.said != null ? u.said : u.particle ? u.node.textContent : u.node.nodeValue.charAt(u.at); }).join(""));
      if (/[\u3400-\u9fff]/.test(said)) return ids;
      ids = ids.filter(function (id) { return (idx.reads[form + "|" + id] || {})[said]; });
      return ids.length ? ids : null;
    }
    function push(u, text) {
      units.push(u);
      for (var k = 0; k < text.length; k++) {
        unitAt.push(units.length - 1); first.push(k === 0); last.push(k === text.length - 1); isP.push(!!u.particle); spaced.push(gap && k === 0);
      }
      cs += text;
      gap = false;
    }
    // Kanji their source reads one by one stand on their own here, so a word
    // can end on one; a word split by the tables (.jk-word) is one unit below.
    Array.prototype.forEach.call(line.querySelectorAll(".jk:not(.jk-word)"), function (w) { w.replaceWith.apply(w, Array.from(w.childNodes)); });
    Array.prototype.forEach.call(line.childNodes, function (n) {
      if (n.nodeType === 3) {
        for (var k = 0; k < n.nodeValue.length; k++) {
          if (/\s/.test(n.nodeValue.charAt(k))) { units.push({ node: n, at: k, space: true }); gap = true; }
          else push({ node: n, at: k }, n.nodeValue.charAt(k));
        }
      } else if (n.nodeType === 1 && n.tagName === "RUBY") {
        var base = Array.prototype.filter.call(n.childNodes, function (c) { return !(c.nodeType === 1 && /^(RT|RP)$/.test(c.tagName)); })
          .map(function (c) { return c.textContent; }).join("").replace(/\s+/g, "");
        push({ node: n, ruby: true, said: Array.prototype.map.call(n.querySelectorAll("rt"), function (rt) { return rt.textContent; }).join("") }, base || "\u0000");
      } else if (n.nodeType === 1 && n.classList.contains("jk-word")) {
        // A word set kanji by kanji is one unit: its kanji and its readings.
        var said = Array.prototype.map.call(n.querySelectorAll("rt"), function (rt) { return rt.textContent; }).join("");
        var bare = n.cloneNode(true);
        bare.querySelectorAll("rt").forEach(function (rt) { rt.remove(); });
        push({ node: n, ruby: true, said: said }, bare.textContent);
      } else if (n.nodeType === 1 && n.classList.contains("particle") && n.textContent) {
        push({ node: n, ruby: true, particle: true }, n.textContent);
      } else {
        push({ node: n, stop: true }, "\u0000");
      }
    });
    var hits = [], i = 0;
    while (i < cs.length) {
      var hit = null, len;
      var amount = first[i] && aboutAt(cs, i, last, idx);
      if (amount) { hit = amount.ids; len = amount.len; }
      else if (first[i]) {
        for (len = Math.min(idx.longest, cs.length - i); len > 1 || (len === 1 && !KANA_ONLY.test(cs.charAt(i))); len--) {
          if (!last[i + len - 1]) continue;
          var form = cs.substr(i, len), ids = idx.map[form];
          if (!ids && len > 1 && (form = otherScript(cs, i, len, idx)) !== cs.substr(i, len)) ids = idx.map[form].filter(function (id) { return !idx.verbs[id]; });
          // A kanji right after a number counts (4本 is no book): only a
          // book's own list explains a counter.
          if (ids && /[0-9０-９]/.test(cs.charAt(i - 1)) && !KANA_ONLY.test(cs.charAt(i))) { ids = ids.filter(isOwn); if (!ids.length) ids = null; }
          // Two kana run straight on into more kana are likely part of a
          // longer word or a name (たつ in たつおさん), unless a particle
          // follows (うちに).
          if (ids && len === 2 && KANA_ONLY.test(cs.substr(i, 2)) && /[\u3040-\u309f]/.test(cs.charAt(i + 2)) && LINK_PARTICLE_NEXT.indexOf(cs.charAt(i + 2)) === -1) ids = null;
          // Kana straight after kana is the end of a longer word (\u304b\u3063\u305f
          // in \u3046\u308c\u3057\u304b\u3063\u305f is not \u8cb7\u3063\u305f), unless a particle or a \u3066-form
          // comes before it (\u3092\u304f\u3060\u3055\u3044, \u3066\u304f\u3060\u3055\u3044).
          if (ids && KANA_ONLY.test(cs.substr(i, len)) && i && !isP[i - 1] && !spaced[i] && /[\u3040-\u309f]/.test(cs.charAt(i - 1)) && (LINK_PARTICLE_NEXT + "て").indexOf(cs.charAt(i - 1)) === -1) ids = null;
          // A book's own expression may hold a particle (水を切る, to drain).
          for (var q = i; ids && !isOwn(ids[0]) && q < i + len - 1; q++) if (isP[q]) ids = null;
          if (ids && otherWord(cs, i, len, i > 0 && isP[i - 1])) ids = null;
          if (ids) ids = readAs(ids, i, len, form);
          if (ids) { hit = ids; break; }
        }
      }
      if (!hit) { i++; continue; }
      // A word I know is passed over whole -- no smaller word inside it lights up.
      var fresh = hit.filter(function (id) { return !known(id); });
      if (fresh.length) hits.push({ from: unitAt[i], to: unitAt[i + len - 1], ids: hit });
      i += len;
    }
    // Last first: wrapping a word splits its text node, and the part left
    // behind keeps the earlier offsets.
    for (var h = hits.length - 1; h >= 0; h--) {
      var a = units[hits[h].from], b = units[hits[h].to];
      var range = document.createRange();
      if (a.ruby) range.setStartBefore(a.node); else range.setStart(a.node, a.at);
      if (b.ruby) range.setEndAfter(b.node); else range.setEnd(b.node, b.at + 1);
      var span = document.createElement("span");
      span.className = "nw" + (isOwn(hits[h].ids[0]) ? " nw-own" : "");
      span.setAttribute("role", "button");
      span.setAttribute("tabindex", "0");
      span.dataset.ids = hits[h].ids.join(" ");
      try { range.surroundContents(span); } catch (e) { /* a stray element in the way: left plain */ }
    }
  }
  // The word's popover: the tables' popover (.role-pop) under the word
  // (over it when there's no room), one entry per row it could be.
  var wordPop = null, wordPopOwner = null;
  function closeWordPop() {
    if (!wordPop) return false;
    wordPop.remove();
    wordPop = null;
    if (wordPopOwner) wordPopOwner.classList.remove("nw-on");
    wordPopOwner = null;
    return true;
  }
  function openWordPop(w) {
    var again = wordPopOwner === w;
    closeWordPop();
    if (again) return;
    var v = vocab(), idx = fc.vocabIndex || {}, tc = window.RaumeStudy.tableCustom;
    var tables = linkIndex().tables;
    var html = w.dataset.ids.split(" ").map(function (id) {
      // A word raume doesn't have comes from the book's own list, so it has no
      // table to open.
      var mine = bookWords.filter(function (w) { return w.id === id; })[0];
      var row = mine ? mine.row : idx.getRawVocabRow ? idx.getRawVocabRow(id) : null, t = tables[id];
      if (!row || !t && !mine) return "";
      var form = row.type === "verb-pair" ? row.forms[0] : row;
      var name = t && ((tc && tc.nameOf && tc.nameOf(t.id)) || t.title);
      var jp = v.jpGroupedHtml ? v.jpGroupedHtml(form.jp) : esc(segsPlain(form.jp));
      var cz = window.RaumeStudy.customize;
      var tile = t && cz && cz.tableTileHtml ? cz.tableTileHtml(t) : "";
      // The Japanese, its speaker, the meaning; the romaji only on a tap of
      // the Japanese (as in the tables); then the table it lives in, a row
      // like every table row (its tile, its name, ›), which opens it.
      return '<div class="nw-entry">' +
        '<div class="nw-word"><span class="nw-jp" lang="ja"' + (form.romaji ? ' role="button" tabindex="0"' : "") + ">" + jp + "</span>" +
        '<button type="button" class="nw-say" data-say="' + esc(v.jpSpokenOf ? v.jpSpokenOf(form.jp) : segsReading(form.jp)) + '" aria-label="Play ' + esc(segsPlain(form.jp)) + '">' + SPEAKER_ICON + "</button></div>" +
        (form.romaji ? '<div class="nw-ro">' + esc(form.romaji) + "</div>" : "") +
        '<div class="nw-en">' + esc(row.english || "") + (row.enNote ? ' <span class="nw-note">' + esc(row.enNote) + "</span>" : "") + "</div>" +
        (!t ? "" : '<button type="button" class="nw-open" data-open="' + esc(id) + '" data-table="' + esc(String(t.id)) + '" aria-label="Open in Vocabulary, ' + esc(name) + '">' + tile + '<span class="nw-table">' + esc(name) + "</span>" + CHEVRON + "</button>") + "</div>";
    }).join("");
    if (!html) return;
    wordPop = document.createElement("div");
    wordPop.className = "role-pop nw-pop";
    wordPop.setAttribute("role", "dialog");
    wordPop.setAttribute("aria-label", shownText(w));
    wordPop.innerHTML = html;
    document.body.appendChild(wordPop);
    var r = w.getBoundingClientRect();
    var pw = wordPop.offsetWidth, ph = wordPop.offsetHeight;
    var left = Math.max(8, Math.min(r.left + r.width / 2 - pw / 2, window.innerWidth - pw - 8));
    var below = r.bottom + ph + 10 <= window.innerHeight - 8 || r.top - ph - 10 < 8;
    wordPop.style.left = left + "px";
    wordPop.style.top = (below ? r.bottom + 10 : r.top - ph - 10) + "px";
    wordPop.style.setProperty("--arrow-x", (r.left + r.width / 2 - left) + "px");
    wordPop.classList.toggle("role-pop-below", below);
    w.classList.add("nw-on");
    wordPopOwner = w;
    wordPop.addEventListener("click", function (e) {
      var jpTap = e.target.closest(".nw-jp[role=button]");
      if (jpTap) { e.stopPropagation(); jpTap.closest(".nw-entry").classList.toggle("nw-ro-on"); return; }
      var say = e.target.closest(".nw-say");
      if (say) { e.stopPropagation(); if (bookAudio) bookAudio.pause(); if (shared.speech) shared.speech.speak(say.dataset.say); return; }
      var open = e.target.closest(".nw-open");
      if (!open) return;
      e.stopPropagation();
      closeWordPop();
      if (v.openWordFromNote) v.openWordFromNote(open.dataset.open, open.dataset.table);
    });
  }
  document.addEventListener("click", function (e) {
    var w = e.target && e.target.closest && e.target.closest(".nw");
    if (w && hostEl && hostEl.contains(w)) {
      // Not the line's own tap: the word answers it.
      e.stopPropagation();
      openWordPop(w);
      return;
    }
    if (wordPop && !wordPop.contains(e.target)) closeWordPop();
  }, true);
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && closeWordPop()) return;
    var w = (e.key === "Enter" || e.key === " ") && e.target && e.target.classList && e.target.classList.contains("nw") ? e.target : null;
    if (w) { e.preventDefault(); e.stopPropagation(); openWordPop(w); }
  }, true);
  document.addEventListener("scroll", function () { closeWordPop(); }, { passive: true, capture: true });
  window.addEventListener("resize", function () { closeWordPop(); });

  // A one-line status under the note's title, without redrawing the note.
  function say(text, error) {
    var line = hostEl && hostEl.querySelector(".notes-flash");
    if (!line) return;
    line.textContent = text;
    line.classList.toggle("notes-flash-error", !!error);
    line.hidden = false;
    clearTimeout(say.timer);
    say.timer = setTimeout(function () { line.hidden = true; }, 4000);
  }

  // + Add: an iOS action sheet asking where the notes come from, then the
  // file picker -- each choice is a tap, so the picker may still open from it.
  function addSheet() {
    if (sourceMissing) { pickFiles(true, function (files) { upload(files, null); }); return; }
    var s = shared.openSheet({ className: "ios-confirm", html: '<div class="ios-confirm-scrim"></div>' +
      '<div class="ios-confirm-sheet" role="dialog" aria-modal="true" aria-labelledby="notesAddTitle">' +
      '<div class="ios-confirm-group"><div class="tpick-head"><button type="button" class="tpick-cancel">Cancel</button>' +
      '<h2 class="tpick-title" id="notesAddTitle">Add</h2></div>' +
      (writer ? '<ul class="tpick-list ios-confirm-list notes-add-write"><li><button type="button" class="tpick-row" data-add-write>' +
        '<span class="notes-mark-ic" data-tile="slate" aria-hidden="true">' + MENU_ICONS.rename + "</span>Write a note</button></li></ul>" : "") +
      '<div class="ios-confirm-msg notes-add-msg">' +
      '<p class="ios-confirm-title">Add HTML files</p><p>Where are they from? You can change it later in ⋯.</p></div>' +
      '<ul class="tpick-list ios-confirm-list">' + MARK_ORDER.map(function (k) {
        return '<li><button type="button" class="tpick-row" data-add-mark="' + k + '">' +
          '<span class="notes-mark-ic" data-tile="' + MARKS[k].tile + '" aria-hidden="true">' + MARKS[k].icon + "</span>" + esc(MARKS[k].label) + "</button></li>";
      }).join("") +
      '<li><button type="button" class="tpick-row" data-add-mark="">No mark</button></li></ul></div></div>' });
    var host = s.host, close = s.close;
    host.querySelector(".tpick-cancel").addEventListener("click", close);
    var w = host.querySelector("[data-add-write]");
    if (w) w.addEventListener("click", function () { close(); newNote(); });
    host.querySelectorAll("[data-add-mark]").forEach(function (b) {
      b.addEventListener("click", function () {
        var mark = b.dataset.addMark || null;
        close();
        pickFiles(true, function (files) { upload(files, mark); });
      });
    });
    host.querySelector("[data-add-write], [data-add-mark]").focus({ preventScroll: true });
  }
  // A new note written here: made in the account straight away (so it has
  // an id to save into), marked as mine, dated today, opened in the editor.
  function newNote() {
    var u = user(), c = client();
    if (!u || !c) return;
    var uid = u.id, html = writer.fileHtml("Untitled", "");
    var row = { title: "Untitled", note_date: isoDate(new Date()), html: html, size: byteLength(html) };
    if (!sourceMissing) row.source = "mine";
    timed(c.from("notes").insert(row).select(META()).single(), "Adding a note").then(function (res) {
      if (res.error) throw res.error;
      if (!user() || user().id !== uid) return;
      notes = (notes || []).concat([res.data]);
      return devicePut(uid, Object.assign({}, res.data, { html: html })).then(function () {
        writeNext = res.data.id;
        openNote(res.data.id);
      });
    }).catch(function (err) {
      flash = { text: "Couldn’t start a note — " + problem(err), error: true };
      rerender();
    });
  }
  // ---------------------------------------------------------------------
  // Saving over another device's change. A save names the version it was
  // made on (`base`) and the account refuses it when the note has moved on
  // since: then neither edit overwrites the other -- the account's stays and
  // mine becomes a note of its own (keepBoth). A save whose reply was lost
  // did land, though, so the times I sent are kept: a note last changed at
  // one of them was last changed by me.
  // ---------------------------------------------------------------------
  var sentTimes = {}, baseOf = {}, pendingNotes = 0;
  function at(t) { return Date.parse(t) || 0; }
  function updateNote(c, id, fields, base, earlier) {
    var mine = sentTimes[id] || (sentTimes[id] = []);
    (earlier || []).forEach(function (t) { if (mine.indexOf(t) < 0) mine.push(t); });
    var stamp = new Date().toISOString(), row = Object.assign({}, fields, { updated_at: stamp });
    mine.push(stamp);
    function send(from) {
      var q = c.from("notes").update(row).eq("id", id);
      if (from) q = q.eq("updated_at", from);
      return timed(q.select(META()), "Saving the note").then(function (res) {
        if (res.error) throw res.error;
        return (res.data && res.data[0]) || null;
      });
    }
    return send(base).then(function (saved) {
      if (saved || !base) return saved;
      return timed(c.from("notes").select("updated_at").eq("id", id).maybeSingle(), "Saving the note").then(function (res) {
        if (res.error) throw res.error;
        var now = res.data && res.data.updated_at;
        return now && mine.some(function (t) { return at(t) === at(now); }) ? send(now) : null;
      });
    });
  }
  function countPending(uid) {
    return deviceList(uid).then(function (have) {
      pendingNotes = have.filter(function (r) { return r.pending && r.html != null; }).length;
      if (dataOps && dataOps.syncChanged) dataOps.syncChanged();
    });
  }
  var writeNext = null; // the note to open straight into the editor
  // Edit and Done keep my place: the first line in view under the pinned
  // rows, found again by its order in the note (reading and writing draw
  // the same lines) and scrolled back to the same height. At the top there's
  // nothing to keep.
  var PLACES = "p, h1, h2, h3, li, pre, tr, .rw-tg-h";
  var keptPlace = null; // the place to put back once the note is drawn again
  function placeNow(root) {
    if (!root || !((window.scrollY || 0) > 0)) return null;
    var pinned = Math.max.apply(null, Array.prototype.map.call(hostEl.querySelectorAll(".notes-nav"), function (el) {
      var r = el.getBoundingClientRect();
      return r.top < window.innerHeight / 2 ? r.bottom : 0;
    }).concat([0]));
    var els = root.querySelectorAll(PLACES);
    for (var i = 0; i < els.length; i++) {
      var r = els[i].getBoundingClientRect();
      if (r.height && r.top >= pinned) return { at: i, top: r.top };
    }
    return null;
  }
  function keepPlace(root, place) {
    var el = place && root && root.querySelectorAll(PLACES)[place.at];
    if (!el) return null;
    window.scrollBy({ top: el.getBoundingClientRect().top - place.top, behavior: "instant" });
    return el;
  }
  function startWriting(note, rec) {
    var status = hostEl.querySelector(".rw-read, #notesReaderStatus");
    if (!status || !writer) return;
    var place = placeNow(hostEl.querySelector(".rw-read"));
    writing = note;
    // The version these words came from, not the newest one in the list.
    baseOf[note.id] = rec.pending ? rec.baseAt : rec.updated_at;
    delete movedTo[note.id];
    hostEl.classList.add("notes-writing");
    hostEl.querySelectorAll("#notesEdit, #notesFindBtn, .notes-menu").forEach(function (el) { el.hidden = true; });
    var done = hostEl.querySelector("#notesDone");
    if (done) done.hidden = false;
    var box = document.createElement("div");
    box.className = "notes-writer";
    status.replaceWith(box);
    writer.open(box, {
      title: note.title === "Untitled" ? "" : titleOf(note), html: rec.html,
      onSave: function (title, html) { return saveWritten(note, title, html); },
      ask: fieldSheet,
      say: function (text) { say(text); }
    });
    var line = keepPlace(box.querySelector(".rw-edit"), place);
    if (line) writer.caretAt(line);
  }
  function finishWriting() {
    if (!writing) return Promise.resolve();
    // Saved nowhere (no connection and no room on the device): the editor
    // stays open with my words in it rather than closing on them.
    return writer.save().then(function (saved) {
      if (saved === false || !writing) return;
      var copy = movedTo[writing.id];
      writing = null;
      keptPlace = placeNow(hostEl && hostEl.querySelector(".rw-edit"));
      return writer.close(true).then(function () {
        if (hostEl) hostEl.classList.remove("notes-writing");
        // My words went to a note of their own: that's the one to show.
        if (copy) openNote(copy); else rerender();
      });
    });
  }
  // Saves a written note: to the account, or -- offline -- to this device,
  // marked pending, to go up once I'm back online. One at a time, each on
  // the version the one before it made. Rejects when it's saved nowhere.
  var saving = Promise.resolve(), movedTo = {}; // note id -> the copy its edits go to
  function saveWritten(note, title, html) {
    var p = saving.then(function () {
      var copy = movedTo[note.id] && findNote(movedTo[note.id]);
      return copy ? saveOne(copy, title === note.title ? copy.title : title, html) : saveOne(note, title, html);
    });
    saving = p.catch(function () {});
    return p;
  }
  function saveOne(note, title, html) {
    var u = user();
    if (!u) { say("Not saved — sign in again, and keep this note open.", true); return Promise.reject(new Error("signed out")); }
    var uid = u.id, size = byteLength(html);
    if (size > MAX_BYTES) { say("This note is over 5 MB — take a picture out to save it.", true); return Promise.reject(new Error("too big")); }
    note.title = title.slice(0, 200);
    var c = client(), base = baseOf[note.id] || note.updated_at;
    var up = c ? updateNote(c, note.id, { title: note.title, html: html, size: size }, base) : Promise.reject(new Error("offline"));
    return up.then(function (saved) {
      if (!saved) {
        return keepBoth(uid, c, Object.assign({}, note, { html: html }), " (edited copy)").then(function (copy) {
          movedTo[note.id] = copy.id;
          say("Changed on another device too, so your edit is kept as “" + copy.title + "”.");
        });
      }
      Object.assign(note, saved);
      baseOf[note.id] = saved.updated_at;
      return devicePut(uid, Object.assign({}, saved, { html: html })).then(function () { if (pendingNotes) return countPending(uid); });
    }).catch(function () {
      // baseAt: the account's version this edit was made on, so the send
      // can tell whether another device changed the note meanwhile.
      return devicePut(uid, Object.assign({}, note, { html: html, pending: true, baseAt: base, sentAt: sentTimes[note.id] })).then(function (kept) {
        if (!kept) {
          say("Not saved: no connection, and no room on this device. Keep this note open.", true);
          throw new Error("not saved");
        }
        say("Saved on this device — it goes to your account when you’re back online.");
        return countPending(uid);
      });
    });
  }
  // Changes written offline, sent up now.
  function sendPending() {
    var u = user(), c = client();
    if (!u || !c) return saving;
    var uid = u.id;
    saving = saving.then(function () { return deviceList(uid); }).then(function (have) {
      return have.filter(function (r) { return r.pending && r.html != null; }).reduce(function (chain, r) {
        return chain.then(function () {
          return updateNote(c, r.id, { title: r.title, html: r.html, size: byteLength(r.html) }, r.baseAt, r.sentAt)
            .then(function (saved) {
              if (!saved) return keepBoth(uid, c, r, " (offline copy)").then(function (copy) {
                if (writing && writing.id === r.id) movedTo[r.id] = copy.id;
                rerender();
              });
              var n = findNote(r.id);
              if (n) Object.assign(n, saved);
              baseOf[r.id] = saved.updated_at;
              return devicePut(uid, Object.assign({}, saved, { html: r.html }));
            });
        }).catch(function () { /* still offline: next time */ });
      }, Promise.resolve());
    }).then(function () { return countPending(uid); }, function () {});
    return saving;
  }
  // The note changed on another device: the account's stays as it is, and
  // this device's goes up beside it as a note of its own. Resolves the new one.
  function keepBoth(uid, c, r, mark) {
    var row = { title: r.title.slice(0, 200 - mark.length) + mark, note_date: r.note_date, html: r.html, size: byteLength(r.html) };
    if (r.source && !sourceMissing) row.source = r.source;
    return timed(c.from("notes").insert(row).select(META()).single(), "Adding a note").then(function (res) {
      if (res.error) throw res.error;
      if (notes && user() && user().id === uid) notes = notes.concat([res.data]);
      baseOf[res.data.id] = res.data.updated_at;
      return devicePut(uid, Object.assign({}, res.data, { html: r.html }))
        .then(function () { return devicePut(uid, Object.assign({}, r, { html: null, pending: false, baseAt: null, sentAt: null })); })
        .then(function () { return res.data; });
    });
  }
  function upload(files, source) {
    var u = user(), c = client();
    if (!u || !c) return;
    var uid = u.id, added = 0, problems = [];
    flash = { text: "Adding " + (files.length === 1 ? "your note" : files.length + " notes") + "…", busy: true };
    rerender();
    files.reduce(function (chain, file) {
      return chain.then(function () {
        if (!isHtmlFile(file)) { problems.push("“" + file.name + "” isn’t an HTML file"); return; }
        return readFile(file).then(function (html) {
          var size = byteLength(html);
          if (size > MAX_BYTES) { problems.push("“" + file.name + "” is over 5 MB"); return; }
          var d = describeFile(html, file.name, file.lastModified);
          var row = { title: d.title, note_date: d.date, html: html, size: size };
          if (source && !sourceMissing) row.source = source;
          return timed(c.from("notes").insert(row).select(META()).single(), "Adding a note")
            .then(function (res) {
              if (res.error) throw res.error;
              added++;
              if (user() && user().id === uid) {
                notes = (notes || []).concat([res.data]);
                return devicePut(uid, Object.assign({}, res.data, { html: html }));
              }
            });
        }).catch(function (err) { problems.push("“" + file.name + "” — " + problem(err, "couldn’t be added")); });
      });
    }, Promise.resolve()).then(function () {
      flash = problems.length
        ? { text: (added ? added + (added === 1 ? " note added. " : " notes added. ") : "") + problems.join("; ") + ".", error: true }
        : null;
      rerender();
    });
  }
  function patch(note, fields) {
    var u = user(), c = client();
    if (!u || !c) return;
    var uid = u.id;
    timed(c.from("notes").update(fields).eq("id", note.id).select(META()).single(), "Saving the note").then(function (res) {
      if (res.error) throw res.error;
      Object.assign(note, res.data);
      return deviceGet(uid, note.id).then(function (rec) { if (rec) return devicePut(uid, Object.assign(rec, res.data)); });
    }).then(function () {
      flash = null;
      // In the reader only its title and date change -- the note stays
      // where I was reading it.
      var h1 = openId === note.id && hostEl && hostEl.querySelector(".notes-titlebar h1");
      if (!h1) { rerender(); return; }
      h1.textContent = titleOf(note);
      var when = hostEl.querySelector(".notes-reader-date");
      if (when) when.innerHTML = readerMetaHtml(note);
      hostEl.querySelectorAll("[data-note-mark]").forEach(function (b) {
        b.setAttribute("aria-checked", String(b.dataset.noteMark === note.source));
      });
    }, function (err) {
      flash = { text: "Couldn’t save — " + problem(err), error: true };
      rerender();
    });
  }
  function rename(note) {
    fieldSheet({
      title: "Rename note", label: "Name", value: titleOf(note), confirm: "Rename",
      onConfirm: function (v) { if (v !== titleOf(note)) patch(note, { title: v.slice(0, 200) }); }
    });
  }
  function redate(note) {
    fieldSheet({
      title: "Lesson date", message: "Notes are listed by this date, newest first.",
      label: "Lesson date", type: "date", value: note.note_date, confirm: "Save",
      onConfirm: function (v) { if (/^\d{4}-\d{2}-\d{2}$/.test(v) && v !== note.note_date) patch(note, { note_date: v }); }
    });
  }
  // A note's new HTML, saved to the account and this device's copy.
  function saveHtml(note, html) {
    var u = user(), c = client();
    if (!u || !c) return Promise.reject(new Error("sign in to save your notes."));
    var uid = u.id, size = byteLength(html);
    if (size > MAX_BYTES) return Promise.reject(new Error("the note is over 5 MB"));
    return updateNote(c, note.id, { html: html, size: size }, note.updated_at)
      .then(function (saved) {
        if (!saved) {
          notes = null; listFor = null; // read the newer one
          loadList();
          throw new Error("it changed on another device. Open it again to see the newer one");
        }
        Object.assign(note, saved);
        return devicePut(uid, Object.assign({}, saved, { html: html }));
      });
  }
  function replace(note) {
    pickFiles(false, function (files) {
      var file = files[0], u = user(), c = client();
      if (!u || !c) return;
      (isHtmlFile(file) ? readFile(file) : Promise.reject(new Error("“" + file.name + "” isn’t an HTML file"))).then(function (html) {
        var size = byteLength(html);
        if (size > MAX_BYTES) throw new Error("“" + file.name + "” is over 5 MB");
        return saveHtml(note, html);
      }).then(function () { flash = null; rerender(); }, function (err) {
        flash = { text: "Couldn’t replace it — " + problem(err), error: true };
        rerender();
      });
    });
  }
  // Replaces the note with its written version (writtenHtml), kept under
  // the same date and mark; it opens as a written note right away.
  function convert(note) {
    shared.confirmSheet({
      title: "Convert “" + titleOf(note) + "” to a written note?",
      message: "Everything in it becomes editable. Its sections and tap-for-romaji are replaced by plain headings and tables. This can’t be undone.",
      confirm: "Convert",
      onConfirm: function () {
        noteHtml(note.id).then(function (rec) {
          var to = writtenHtml(rec.html, note.title);
          if (!to) return;
          return saveWritten(note, to.title, to.html).then(function () {
            flash = null;
            if (openId === note.id) rerender();
          });
        }).catch(function (err) {
          flash = { text: "Couldn’t convert it — " + problem(err), error: true };
          rerender();
        });
      }
    });
  }
  function remove(note) {
    shared.confirmSheet({
      title: "Delete “" + titleOf(note) + "”?",
      message: "It’s removed from your account on every device. This can’t be undone.",
      confirm: bookOf(note) ? "Delete Book" : "Delete Note",
      onConfirm: function () {
        var u = user(), c = client();
        if (!u || !c) return;
        var uid = u.id;
        timed(c.from("notes").delete().eq("id", note.id), "Deleting the note").then(function (res) {
          if (res.error) throw res.error;
          notes = (notes || []).filter(function (n) { return n.id !== note.id; });
          savePlace(note.id, 0);
          return deviceDelete(uid, note.id);
        }).then(function () {
          flash = null;
          if (openId === note.id) back(); else rerender();
        }, function (err) {
          flash = { text: "Couldn’t delete it — " + problem(err), error: true };
          rerender();
        });
      }
    });
  }
  function openNote(id) {
    listScroll = window.scrollY || 0;
    cameFromList = true;
    if (vocab().showNotesPage) vocab().showNotesPage({ noteId: id });
  }
  function back() {
    noteQuery = "";
    if (cameFromList) { cameFromList = false; history.back(); return; }
    if (vocab().showNotesPage) vocab().showNotesPage(bookOf(findNote(openId)) ? { noteId: "books" } : {});
  }

  // ---------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------
  function shortDate(iso) {
    var d = dateOf(iso);
    return d ? shared.dateText(d, { weekday: "short", day: "numeric", month: "short" }) : "";
  }
  function longDate(iso) {
    var d = dateOf(iso);
    if (!d) return "";
    var o = { weekday: "long", day: "numeric", month: "long" };
    if (d.getFullYear() !== new Date().getFullYear()) o.year = "numeric";
    return shared.dateText(d, o);
  }
  function monthLabel(iso) {
    var d = dateOf(iso);
    return d ? shared.dateText(d, { month: "long", year: "numeric" }) : "No date";
  }
  // Newest lesson first; the same day, the newest added first.
  function byDate(a, b) {
    if (a.note_date !== b.note_date) return a.note_date < b.note_date ? 1 : -1;
    return String(b.created_at).localeCompare(String(a.created_at));
  }
  function flashHtml() {
    if (offline && !flash && !loadFailed()) return '<p class="notes-flash" role="status">Offline — showing the notes saved on this device.</p>';
    if (!flash) return '<p class="notes-flash" role="status" hidden></p>';
    return '<p class="notes-flash' + (flash.error ? " notes-flash-error" : "") + '" role="status">' + esc(flash.text) + "</p>";
  }
  function emptyCard(title, sub, button, icon) {
    return '<div class="notes-empty">' +
      '<span class="help-tile" data-tile="indigo" aria-hidden="true">' + (icon || DOC_ICON) + "</span>" +
      '<p class="notes-empty-title">' + esc(title) + "</p>" +
      '<p class="notes-empty-sub">' + esc(sub) + "</p>" + (button || "") + "</div>";
  }
  // The account couldn't be read and this device holds no copy: that isn't an
  // empty list, so it says so and offers another go.
  function loadFailed() { return offline && !!notes && !notes.length; }
  function failedCard(what, icon) {
    return emptyCard("Couldn’t load my " + what, loadError,
      '<button type="button" class="fc-btn fc-btn-primary fc-btn-block" id="notesRetry">Try again</button>', icon);
  }
  // The list's one toolbar row: the segments · Search and
  // Filter by mark (the shared Filter, as on a Vocabulary table's screen)
  // · + Add. On a phone the search and Filter drop to a row of their own.
  function toolbarHtml(parts) {
    return '<div class="notes-toolbar">' + segHtml() + parts.join("") + "</div>";
  }
  function addBtnHtml() {
    return '<button type="button" class="fc-titlebar-btn notes-add" id="notesAdd" aria-label="Add notes">' + PLUS_ICON + "Add</button>";
  }
  function listHtml() {
    var u = user();
    var head = '<div class="fc-titlebar notes-titlebar"><h1>Library</h1></div>';
    if (!u) {
      var ready = !dataOps || !dataOps.authState || dataOps.authState.ready;
      if (!ready) return head + toolbarHtml([]) + flashHtml();
      return head + toolbarHtml([]) + flashHtml() + emptyCard("Class notes",
        "Sign in to keep class notes, private to my account, on every device.",
        '<button type="button" class="fc-btn fc-btn-primary fc-btn-block account-tone" id="notesSignIn">Sign in</button>');
    }
    if (!notes) return head + toolbarHtml([addBtnHtml()]) + flashHtml() + '<p class="notes-loading" role="status">Loading your notes…</p>';
    if (loadFailed()) return head + toolbarHtml([]) + flashHtml() + failedCard("notes");
    var all = classNotes();
    if (!all.length) {
      return head + toolbarHtml([addBtnHtml()]) + flashHtml() + emptyCard("No notes yet",
        "Write up a class, a handout or a summary. Only you can see them.",
        '<button type="button" class="fc-btn fc-btn-primary fc-btn-block" data-notes-add>Add notes</button>');
    }
    // Once any note is marked, the filter menu narrows the list by mark.
    var marked = all.some(function (n) { return markOf(n); });
    if (!marked) markFilter = "";
    var shown = markFilter ? all.filter(function (n) { return n.source === markFilter; }) : all;
    var filterHtml = marked
      ? '<div class="section-menu bar-capsule notes-filter">' + shared.filterButtonHtml(!!markFilter) +
        '<div class="section-menu-list" role="menu" hidden>' +
        [["", "All"]].concat(MARK_ORDER.map(function (k) { return [k, MARKS[k].label]; })).map(function (f) {
          var n = f[0] ? all.filter(function (x) { return x.source === f[0]; }).length : all.length;
          return '<button type="button" class="filter-menu-item" role="menuitemradio" aria-checked="' + (markFilter === f[0]) + '" data-note-filter="' + f[0] + '"' + (n || !f[0] ? "" : " disabled") + ">" +
            '<span class="menu-item-check">' + CHECK_ICON + '</span><span class="menu-item-tx">' + esc(f[1]) + '</span><span class="filter-menu-n">' + n + "</span></button>";
        }).join("") + "</div></div>"
      : "";
    var searchHtml = '<label class="search-box notes-search' + (listQuery ? " has-value" : "") + '">' + SEARCH_ICON +
      '<input type="search" id="notesSearch" enterkeyhint="search" placeholder="Search" aria-label="Search all notes" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" value="' + esc(listQuery) + '">' +
      '<button type="button" class="clear-search" data-clear="notesSearch" aria-label="Clear search">×</button></label>';
    head += toolbarHtml(['<div class="find-bar notes-list-find">' + searchHtml + filterHtml + "</div>", addBtnHtml()]) + flashHtml();
    // A filter with nothing in it keeps the toolbar in place; only the
    // list below it is empty, so nothing jumps.
    if (!shown.length) {
      return head + '<div id="notesResults" hidden></div><div id="notesGroups">' +
        '<p class="notes-filter-empty">' + (markFilter === "mine" ? "No notes of my own yet." : "No " + esc(MARKS[markFilter] ? MARKS[markFilter].label : "") + " notes yet.") + "</p></div>";
    }
    var months = [], byMonth = {};
    shown.slice().sort(byDate).forEach(function (n) {
      var k = String(n.note_date || "").slice(0, 7);
      if (!byMonth[k]) { byMonth[k] = []; months.push(k); }
      byMonth[k].push(n);
    });
    return head + '<div id="notesResults" hidden></div><div id="notesGroups">' + months.map(function (k) {
      var label = monthLabel(byMonth[k][0].note_date);
      return '<h2 class="help-head notes-group-head">' + esc(label) + "</h2>" +
        '<ul class="notes-card" aria-label="' + esc(label) + '">' + byMonth[k].map(function (n) {
          return '<li><button type="button" class="notes-row" data-note="' + esc(n.id) + '">' +
            noteTile(n) +
            '<span class="notes-row-tx"><span class="notes-row-title">' + esc(titleOf(n)) +
            (markOf(n) ? '<span class="visually-hidden">, ' + esc(markOf(n).label) + "</span>" : "") + "</span>" +
            // A note named by its date doesn't repeat it: its topic fills
            // this line (showTopics) once this device holds a copy.
            '<span class="notes-row-sub">' + esc(isLessonTitle(n) ? "Lesson notes" : shortDate(n.note_date)) + "</span></span></button></li>";
        }).join("") + "</ul>";
    }).join("") + "</div>";
  }
  // Notes | Journal | Books | Links: my class notes, my diary (js/journal.js,
  // which draws the control), graded readers, the sites I learn from. The
  // Journal and Links work signed out too.
  function segHtml(on) {
    var journal = window.RaumeStudy.journal;
    return journal && journal.segHtml ? journal.segHtml(on || "notes") : "";
  }
  // ---------------------------------------------------------------------
  // Books (#notes/books): graded readers kept in the account as notes are,
  // one row each, but never among them. A book is an HTML file with
  // <meta name="raume-note" content="book"> and an article.bk: a
  // section.bk-page per page (its picture, if any, an img with a JPEG data
  // URL), a p.bk-s per sentence (data-at: its start and
  // end in the recording, in seconds) holding its Japanese (.bk-jp, written
  // 漢字(よみ) and {は}, with | where a line may break) and its English
  // (.bk-en), a p.bk-credit, and an <audio> with the recording as a data
  // URL. Only its text is read; raume draws all of it. Its row's title says
  // it's a book, so the list needs nothing but the columns every note has:
  // "book|1|金(きん){の}…|The Golden…" (level, Japanese title, English).
  // ---------------------------------------------------------------------
  function bookOf(n) {
    var m = n && /^book\|(\d)\|([^|]+)\|([^|]+)$/.exec(n.title || "");
    return m ? { level: +m[1], jp: m[2], en: m[3] } : null;
  }
  function classNotes() { return (notes || []).filter(function (n) { return !bookOf(n); }); }
  function bookJp(str) {
    var J = window.RaumeStudy.journal, last = null;
    return String(str || "").split("|").map(function (p) {
      var out = '<span class="jp-phrase">' + J.markupHtml(p, last == null ? undefined : !/[㐀-鿿)]$/.test(last)) + "</span>";
      last = p;
      return out;
    }).join("<wbr>");
  }
  function bookPlain(str) { return String(str || "").replace(/\([^)]*\)|[{}|]/g, ""); }
  var BOOK_ICON = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2zM22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"/></svg>';
  var PLAY_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M5 3.4v11.2a.8.8 0 0 0 1.2.7l8.8-5.6a.8.8 0 0 0 0-1.4L6.2 2.7a.8.8 0 0 0-1.2.7z"/></svg>';
  var PAUSE_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="currentColor" aria-hidden="true"><rect x="4" y="3" width="3.4" height="12" rx="1"/><rect x="10.6" y="3" width="3.4" height="12" rx="1"/></svg>';
  function booksHtml() {
    var head = '<div class="fc-titlebar notes-titlebar"><h1>Library</h1></div><div class="notes-toolbar">' + segHtml("books") + "</div>" + flashHtml();
    if (!user()) {
      if (dataOps && dataOps.authState && !dataOps.authState.ready) return head;
      return head + emptyCard("Books", "Sign in to read my books, private to my account, on every device.",
        '<button type="button" class="fc-btn fc-btn-primary fc-btn-block account-tone" id="notesSignIn">Sign in</button>', BOOK_ICON);
    }
    if (!notes) return head + '<p class="notes-loading" role="status">Loading your books…</p>';
    if (loadFailed()) return head + failedCard("books", BOOK_ICON);
    var levels = {};
    notes.forEach(function (n) { var b = bookOf(n); if (b) (levels[b.level] = levels[b.level] || []).push({ n: n, b: b }); });
    var keys = Object.keys(levels).sort(), places = readPlaces();
    if (!keys.length) return head + emptyCard("No books yet", "Graded readers to read and listen to live here.", "", BOOK_ICON);
    return head + '<div id="notesGroups">' + keys.map(function (k) {
      return '<h2 class="help-head notes-group-head">Level ' + k + '</h2><ul class="notes-card" aria-label="Level ' + k + '">' +
        levels[k].sort(function (a, b) { return shared.compareText(a.b.en, b.b.en); }).map(function (x) {
          return '<li><button type="button" class="notes-row" data-note="' + esc(x.n.id) + '"><span class="set-tile" data-tile="indigo" aria-hidden="true">' + BOOK_ICON + "</span>" +
            '<span class="notes-row-tx"><span class="notes-row-title bk" lang="ja">' + bookJp(x.b.jp) + "</span>" +
            '<span class="notes-row-sub">' + esc(x.b.en) + "</span></span>" +
            (places[x.n.id] ? '<span class="list-value">' + (places[x.n.id][0] + 1) + " of " + places[x.n.id][1] + "</span>" : "") + "</button></li>";
        }).join("") + "</ul>";
    }).join("") + "</div>";
  }
  var INFO_GLYPH = '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="9" r="7"/><path d="M9 8.2v4.3"/><circle cx="9" cy="5.6" r=".4" fill="currentColor"/></svg>';
  function bookReaderHtml(note, b) {
    return '<div class="notes-nav"><button type="button" class="fc-back" id="notesBack">' + BACK_ICON + "Books</button>" +
      '<div class="notes-tools"><div class="section-menu notes-menu"><button type="button" class="section-menu-btn" aria-haspopup="true" aria-expanded="false" aria-label="Book options">' + MENU_ICON + "</button>" +
      '<div class="section-menu-list" role="menu" hidden>' + (checkItem("bookEnglish", "English") + checkItem("furigana", "Furigana")).replace(/ hidden>/g, ">") +
      menuItem("print", "Print") + menuItem("delete", "Delete", true) + "</div></div>" +
      // The screen's one action, last in its toolbar, as a table's Study.
      '<button type="button" class="fc-btn fc-btn-primary fc-btn-block bk-listen" id="bookListen" hidden>' + PLAY_ICON + "<span>Listen</span></button></div></div>" +
      '<div class="fc-titlebar fc-titlebar-pushed notes-titlebar bk-titlebar"><h1 class="bk" lang="ja" data-name="' + esc(bookPlain(b.jp)) + '">' + bookJp(b.jp) + "</h1></div>" +
      // The title's line holds the pages' controls and pins under the bar:
      // always in reach, in one place, over none of the text.
      '<div class="bk-line"><p class="notes-reader-date">' + esc(b.en) + '<button type="button" class="fc-stat-info set-info" id="bookInfo" aria-expanded="false" aria-controls="bookCredit" aria-label="About this book" hidden>' + INFO_GLYPH + "</button></p>" +
      '<div class="bk-turn" hidden><button type="button" class="ks-step" id="bookPrev" aria-label="Page before">' + shared.chevron("left") + "</button>" +
      '<label class="bk-goto"><span class="ks-pos bk-count" role="status"></span>' + shared.chevron("updown", "fc-xw-updown") +
      '<select class="fc-xw-pick-select" id="bookGoTo" aria-label="Go to page"></select></label>' +
      '<button type="button" class="ks-step" id="bookNext" aria-label="Next page">' + shared.chevron("right") + "</button></div></div>" +
      '<p class="bk-credit" id="bookCredit" hidden></p>' + flashHtml() +
      '<p class="notes-loading" role="status" id="notesReaderStatus">Opening…</p>';
  }
  // The book's words raume's tables don't have: ul.bk-words, a word per li
  // written as Import takes it (斧(おの), tab, ono, tab, axe; a verb as its
  // pair), data-note its grey note, data-adj "na" / "i". Checked against the
  // tables on every open, so a word added to raume since leaves the list.
  var bookWords = [];
  function readBookWords(doc) {
    var cv = window.RaumeStudy.customVocab;
    return Array.prototype.map.call(doc.querySelectorAll("article.bk > .bk-words > li"), function (li, i) {
      var w = cv && cv.parseImport(li.textContent).rows[0];
      if (!w) return null;
      var row = { type: "word", jp: w.segments, romaji: w.romaji, english: w.english, enNote: li.getAttribute("data-note") || "" };
      if (w.verb) row = { type: "verb-pair", verbClass: w.verb.verbClass, forms: [{ jp: w.segments, romaji: w.romaji }, { jp: w.verb.jp, romaji: w.verb.romaji }], english: w.english, enNote: row.enNote };
      else if (/^(na|i)$/.test(li.getAttribute("data-adj") || "")) row.adj = li.getAttribute("data-adj");
      return { id: "book:" + i, row: row };
    }).filter(function (w) { return w && !inRaume(w.row); });
  }
  // The same word in a table: written and read the same, sharing a meaning.
  // A kanji's own row is a character, not the word.
  function inRaume(row) {
    function keyOf(r) { var jp = (r.forms ? r.forms[0] : r).jp; return shared.foldKana(segsPlain(jp)) + "|" + shared.foldKana(segsReading(jp)); }
    var key = keyOf(row);
    return (window.RaumeStudy.data.vocabularyTables || []).some(function (t) {
      return t.tableClass !== "vocab-kanji" && t.tableClass !== "vocab-sentences" && t.rows.some(function (r) {
        return (r.forms || r.jp) && keyOf(r) === key && shared.shareMeaning(r.english, row.english);
      });
    });
  }
  // They're tapped in the story as raume's words are, in every form; here the
  // book's meaning goes before a table's (もう with a negative).
  function addBookWords(idx) {
    var vidx = fc.vocabIndex || {};
    bookWords.forEach(function (w) {
      var jps = w.row.forms ? w.row.forms.map(function (f) { return f.jp; }).concat((vidx.verbFormsOf(w.row, segsPlain, segsReading) || []).map(function (f) { return f.jp; }))
        : [w.row.jp].concat(adjFormsOf(w.row));
      jps.forEach(function (jp) {
        var form = normWord(segsPlain(jp)), read = {};
        read[shared.foldKana(segsReading(jp))] = true;
        idx.map[form] = [w.id];
        idx.reads[form + "|" + w.id] = read;
        if (form.length > idx.longest) idx.longest = form.length;
        // ...and in kana, as a story may write it (ぼくたち for 僕たち), unless
        // that kana is already a word of raume's.
        var kana = normWord(segsReading(jp));
        if (kana !== form && kana.length > 1 && !idx.map[kana]) {
          idx.map[kana] = [w.id];
          idx.reads[kana + "|" + w.id] = read;
          if (kana.length > idx.longest) idx.longest = kana.length;
        }
      });
    });
    return idx;
  }
  function bookWordsHtml() {
    if (!bookWords.length) return "";
    return '<h2 class="help-head">Words not in raume</h2><div class="word-table">' +
      vocab().buildVocabSection({ id: "book-words", title: "Words not in raume", rows: bookWords.map(function (w) { return w.row; }), controls: {} }) + "</div>";
  }
  function showBook(doc, into, id) {
    var body = document.createElement("div");
    body.className = "bk bk-read";
    var pages = doc.querySelectorAll("article.bk > .bk-page");
    body.innerHTML = Array.prototype.map.call(pages, function (page) {
      var pic = page.querySelector("img[src^='data:image/jpeg;base64,']");
      return '<section class="bk-page' + (pic ? " bk-has-pic" : "") + '" hidden>' + (pic ? '<img class="bk-pic" alt="" src="' + esc(pic.getAttribute("src")) + '">' : "") +
        '<div class="bk-text">' + Array.prototype.map.call(page.querySelectorAll(".bk-s"), function (s) {
        var at = /^([\d.]+)-([\d.]+)$/.exec(s.getAttribute("data-at") || ""), jp = s.querySelector(".bk-jp").textContent;
        return '<div class="bk-s" role="button" tabindex="0" aria-expanded="false"' + (at ? ' data-from="' + at[1] + '" data-to="' + at[2] + '"' : "") + ">" +
          '<div class="bk-tx"><p class="bk-jp" lang="ja">' + bookJp(jp) + "</p>" +
          '<p class="bk-en">' + esc(s.querySelector(".bk-en").textContent) + "</p></div>" +
          (at ? '<button type="button" class="nw-say bk-say" aria-label="Play this sentence">' + SPEAKER_ICON + "</button>" : "") + "</div>";
      }).join("") + "</div></section>";
    }).join("");
    into.replaceWith(body);
    var goTo = hostEl.querySelector("#bookGoTo");
    goTo.innerHTML = Array.prototype.map.call(pages, function (p, i) { return '<option value="' + i + '">Page ' + (i + 1) + "</option>"; }).join("");
    goTo.addEventListener("change", function () { this.blur(); goToPage(+this.value); });
    hostEl.querySelector(".bk-turn").hidden = !pages.length;
    bookWords = readBookWords(doc);
    // Beside the pages, not in them: a swipe here turns nothing.
    var words = document.createElement("div");
    words.className = "bk-glossary";
    words.innerHTML = bookWordsHtml();
    body.after(words);
    if (bookWords.length && vocab().applyColVisibility) vocab().applyColVisibility();
    var credit = doc.querySelector(".bk-credit");
    if (credit) {
      hostEl.querySelector("#bookCredit").textContent = credit.textContent.trim();
      hostEl.querySelector("#bookInfo").hidden = false;
    }
    var idx = addBookWords(linkIndex());
    body.querySelectorAll(".bk-jp").forEach(function (el) { linkWords(el, idx); });
    var audio = doc.querySelector("audio[src^='data:audio/']");
    bookSound = audio ? audio.getAttribute("src") : null;
    hostEl.querySelector("#bookListen").hidden = !bookSound;
    if (id !== bookId) study.bookEnglish = false;
    bookId = id;
    turnTo((readPlaces()[id] || [0])[0]);
    applyStudy();
    // A swipe turns the page too, as paper does; one starting at the very
    // edge is iOS's own.
    var x = null, y = 0;
    body.addEventListener("touchstart", function (e) { var t = e.touches[0]; x = e.touches.length === 1 && t.clientX > 30 ? t.clientX : null; y = t.clientY; }, { passive: true });
    body.addEventListener("touchend", function (e) {
      if (x == null) return;
      var dx = e.changedTouches[0].clientX - x, dy = e.changedTouches[0].clientY - y;
      x = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) turnBook(dx < 0 ? 1 : -1);
    }, { passive: true });
  }
  // The page each book is open at, { id: [page, pages] }: a synced preference,
  // so a book opens where I stopped, days later or on the other device. The
  // first page is no place at all: nothing is kept for it.
  var PLACES_KEY = "raume-book-pages";
  function readPlaces() {
    var all = null, ok = {};
    try { all = JSON.parse(localStorage.getItem(PLACES_KEY) || "{}"); } catch (e) {}
    Object.keys(all && typeof all === "object" ? all : {}).forEach(function (id) {
      var p = all[id];
      if (Array.isArray(p) && p.every(Number.isInteger) && p[0] > 0 && p[1] > p[0]) ok[id] = p;
    });
    return ok;
  }
  function savePlace(id, page, pages) {
    var all = readPlaces();
    if (page ? all[id] && all[id][0] === page && all[id][1] === pages : !all[id]) return;
    if (page) all[id] = [page, pages]; else delete all[id];
    try {
      if (Object.keys(all).length) localStorage.setItem(PLACES_KEY, JSON.stringify(all));
      else localStorage.removeItem(PLACES_KEY);
    } catch (e) {}
  }
  // One page at a time. A sentence opened by a tap is hidden again;
  // ⋯ › English stays on until the next book.
  var bookId = null, bookPage = 0;
  function bookPages() { return hostEl ? hostEl.querySelectorAll(".bk-read .bk-page") : []; }
  function turnTo(n) {
    var pages = bookPages();
    if (!pages.length) return;
    closeWordPop(); // its word is on the page I left
    bookPage = Math.max(0, Math.min(pages.length - 1, n));
    savePlace(bookId, bookPage, pages.length);
    Array.prototype.forEach.call(pages, function (p, i) { p.hidden = i !== bookPage; });
    hostEl.querySelector(".bk-count").textContent = (bookPage + 1) + " of " + pages.length;
    hostEl.querySelector("#bookGoTo").value = String(bookPage);
    hostEl.querySelector("#bookPrev").disabled = !bookPage;
    hostEl.querySelector("#bookNext").disabled = bookPage === pages.length - 1;
    hostEl.querySelectorAll(".bk-open").forEach(function (l) { l.classList.remove("bk-open"); l.setAttribute("aria-expanded", "false"); });
  }
  // By hand: the recording, if it's playing, goes on from the new page.
  function turnBook(by) { goToPage(bookPage + by); }
  function goToPage(n) {
    if (n < 0 || n >= bookPages().length) return;
    turnTo(n);
    // A new page is read from its top, right under the pinned line: the
    // arrows stay under my finger.
    var line = hostEl.querySelector(".bk-line"), top = hostEl.querySelector(".bk-read").getBoundingClientRect().top - line.getBoundingClientRect().bottom;
    if (top < 0) window.scrollTo(0, Math.max(0, (window.scrollY || 0) + top));
    if (bookAudio && !bookAudio.paused) playFromPage();
  }
  // The recording: one <audio>, made on the first tap from the book's own
  // data. The whole book plays from where it stopped, the sentence being
  // read washed, its page turned to; a sentence's speaker plays only that one.
  // Paused or finished, it's let go and only its place kept, so iOS doesn't
  // leave its player on the lock screen; the next tap makes it again.
  var bookSound = null, bookAudio = null, bookUrl = null, bookStop = 0, bookAt = 0;
  function restBook() {
    if (!bookAudio) return;
    var a = bookAudio;
    bookAt = a.currentTime;
    bookAudio = null;
    window.RaumeStudy.shared.releaseAudio(a);
  }
  function closeBook() {
    restBook();
    bookAt = 0;
    if (bookUrl) { URL.revokeObjectURL(bookUrl); bookUrl = null; }
    bookSound = null;
  }
  function bookLines() { return hostEl ? Array.prototype.slice.call(hostEl.querySelectorAll(".bk-s[data-from]")) : []; }
  function playBook(from, to) {
    if (!bookSound) return;
    if (!bookUrl) {
      var cut = bookSound.indexOf(","), bin = atob(bookSound.slice(cut + 1)), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      bookUrl = URL.createObjectURL(new Blob([bytes], { type: bookSound.slice(5, cut).split(";")[0] }));
    }
    if (!bookAudio) {
      bookAudio = new Audio(bookUrl);
      ["timeupdate", "play", "pause", "ended"].forEach(function (ev) { bookAudio.addEventListener(ev, bookTick); });
      bookAudio.addEventListener("pause", function () { if (this === bookAudio && this.paused) { restBook(); bookTick(); } });
    }
    var a = bookAudio;
    bookStop = to;
    if (a.readyState) a.currentTime = from;
    else a.addEventListener("loadedmetadata", function () { a.currentTime = from; }, { once: true });
    a.play().catch(function (err) { if (err && err.name !== "AbortError") say("Couldn’t play the recording.", true); });
  }
  function bookTick() {
    var a = bookAudio;
    if (!hostEl) return;
    // Another page took over, or the sentence (or the book) is read.
    if (a && !a.paused && (hostEl.hidden || a.currentTime >= bookStop)) a.pause();
    var on = !!a && !a.paused, lines = bookLines(), now = null;
    if (on) lines.forEach(function (l) { if (a.currentTime >= +l.dataset.from - 0.3 && a.currentTime < +l.dataset.to + 0.3) now = l; });
    lines.forEach(function (l) {
      var mine = l === now;
      if (mine && !l.classList.contains("bk-now")) keepInView(l);
      l.classList.toggle("bk-now", mine);
    });
    var btn = hostEl.querySelector("#bookListen");
    if (btn && btn.classList.contains("bk-on") !== on) {
      btn.classList.toggle("bk-on", on);
      btn.innerHTML = (on ? PAUSE_ICON : PLAY_ICON) + "<span>" + (on ? "Pause" : "Listen") + "</span>";
    }
  }
  function keepInView(l) {
    var page = Array.prototype.indexOf.call(bookPages(), l.closest(".bk-page"));
    if (page !== bookPage) turnTo(page);
    var r = l.getBoundingClientRect(), h = window.innerHeight;
    if (r.top > 110 && r.bottom < h - 110) return;
    window.scrollTo({ top: Math.max(0, (window.scrollY || 0) + r.top - h * 0.3), behavior: "smooth" });
  }
  function playFromPage() {
    var lines = bookLines(), here = bookPages()[bookPage].querySelector(".bk-s[data-from]");
    if (here) playBook(Math.max(0, +here.dataset.from - 0.3), +lines[lines.length - 1].dataset.to + 0.3);
  }
  // Listen goes on from where it was paused on this page, else from the
  // page's first sentence.
  function listenBook() {
    if (bookAudio && !bookAudio.paused) { bookAudio.pause(); return; }
    var all = bookLines(), lines = bookPages()[bookPage].querySelectorAll(".bk-s[data-from]");
    var at = bookAudio ? bookAudio.currentTime : bookAt;
    if (lines.length && at > +lines[0].dataset.from && at < +lines[lines.length - 1].dataset.to) playBook(at, +all[all.length - 1].dataset.to + 0.3);
    else playFromPage();
  }
  function tapBookLine(line, onSpeaker) {
    if (onSpeaker) { playBook(Math.max(0, +line.dataset.from - 0.15), +line.dataset.to + 0.15); return; }
    var open = line.classList.toggle("bk-open");
    line.setAttribute("aria-expanded", String(open));
  }
  function journalDay(id) {
    if (id === "journal") return "";
    var m = /^journal-(\d{4}-\d\d-\d\d)$/.exec(id || "");
    return m ? m[1] : null;
  }
  function noteTile(n) {
    return markOf(n) ? '<span class="set-tile" data-tile="' + markOf(n).tile + '" aria-hidden="true">' + markOf(n).icon + "</span>"
      : '<span class="set-tile" data-tile="indigo" aria-hidden="true">' + DOC_ICON + "</span>";
  }
  // A note named by its date says it again on the line under it -- there the
  // lesson's topic (its first heading, from the device copy) reads better,
  // the way Notes shows a preview line. Filled in once the copy answers.
  function topicOf(html) {
    var doc = parse(html);
    var h = doc.querySelector(".rn-top h1, main.page .top h1, h1");
    return h ? h.textContent.replace(/\s+/g, " ").trim() : "";
  }
  function showTopics(host) {
    var u = user();
    if (!u || !notes) return;
    deviceList(u.id).then(function (have) {
      have.forEach(function (rec) {
        var note = findNote(rec.id);
        if (!note || rec.html == null || !isLessonTitle(note)) return;
        var topic = topicOf(rec.html);
        var row = host.querySelector('.notes-row[data-note="' + rec.id + '"] .notes-row-sub');
        if (topic && row) row.textContent = topic;
      });
    });
  }
  // The date under the title -- unless the title already is it.
  function readerDate(note) { return isLessonTitle(note) ? "" : longDate(note.note_date); }
  // The line under the title: the note's mark (its glyph + name), then the
  // date unless the title already is it.
  function readerMetaHtml(note) {
    var m = markOf(note), date = readerDate(note);
    return (m ? '<span class="notes-reader-mark" data-tile="' + m.tile + '">' + m.icon + esc(m.label) + "</span>" : "") +
      (m && date ? " · " : "") + esc(date);
  }
  function menuItem(action, label, danger, lessonOnly) {
    return '<button type="button" class="notes-menu-item' + (danger ? " notes-menu-danger" : "") + '" role="menuitem" data-note-action="' + action + '"' + (lessonOnly ? " data-lesson-only hidden" : "") + ">" +
      '<span class="menu-item-ic" aria-hidden="true">' + MENU_ICONS[action] + '</span><span class="menu-item-tx">' + label + "</span></button>";
  }
  // One of the "Mark as" choices: tick leading (like the study checks), the
  // mark's glyph trailing. Choosing the ticked one again clears the mark.
  function markItem(key, note) {
    var m = MARKS[key];
    return '<button type="button" class="notes-mark-item" role="menuitemradio" aria-checked="' + (note.source === key) + '" data-note-mark="' + key + '">' +
      '<span class="menu-item-check">' + CHECK_ICON + '</span><span class="menu-item-tx">' + esc(m.label) + "</span>" +
      '<span class="notes-mark-ic" data-tile="' + m.tile + '" aria-hidden="true">' + m.icon + "</span></button>";
  }
  function checkItem(key, label) {
    return '<button type="button" class="notes-check-item" role="menuitemcheckbox" aria-checked="' + !!study[key] + '" data-study="' + key + '" hidden>' +
      '<span class="menu-item-check">' + CHECK_ICON + '</span><span class="menu-item-tx">' + label + "</span></button>";
  }
  function readerHtml(note) {
    var book = bookOf(note);
    if (book) return bookReaderHtml(note, book);
    var head = '<button type="button" class="fc-back" id="notesBack">' + BACK_ICON + "Notes</button>";
    if (!note) {
      head = '<div class="notes-nav">' + head + "</div>";
      if (loadFailed()) return head + failedCard("notes");
      return head + '<div class="fc-titlebar fc-titlebar-pushed notes-titlebar"><h1>Note</h1></div>' + flashHtml() +
        '<p class="notes-loading" role="status">' + (notes ? "This note isn’t in your account any more." : "Loading…") + "</p>";
    }
    // As in Notes, the bar holds the note's actions: back on the left; Edit,
    // Search this note and ⋯ trailing. Search shows only for a lesson note
    // (showInReader unhides it).
    return '<div class="notes-nav">' + head + '<div class="notes-tools">' +
      '<button type="button" class="fc-titlebar-btn notes-edit-btn" id="notesEdit" hidden>Edit</button>' +
      '<button type="button" class="fc-titlebar-btn notes-editing-btn" id="notesCancel" hidden>Cancel</button>' +
      '<button type="button" class="done-btn notes-editing-btn notes-done" id="notesDone" hidden>Done</button>' +
      '<button type="button" class="notes-tool" id="notesFindBtn" aria-label="Search this note" hidden>' + SEARCH_GLYPH + "</button>" +
      '<div class="section-menu notes-menu">' +
      '<button type="button" class="section-menu-btn" aria-haspopup="true" aria-expanded="false" aria-label="Note options">' + MENU_ICON + "</button>" +
      '<div class="section-menu-list" role="menu" hidden>' +
      checkItem("english", "English") + checkItem("furigana", "Furigana") +
      menuItem("print", "Print") +
      '<p class="notes-menu-head" role="presentation">Mark as</p>' +
      MARK_ORDER.map(function (k) { return markItem(k, note); }).join("") +
      menuItem("rename", "Rename") + menuItem("date", "Lesson date") + menuItem("replace", "Replace with a new file") + menuItem("convert", "Convert to Written Note", false, true) + menuItem("delete", "Delete", true) +
      "</div></div></div></div>" +
      // The title; where it's from (its mark) and its date sit in one grey
      // line under it. Renaming is ⋯ › Rename -- a pencil on the title read
      // as a second Edit beside the bar's own.
      '<div class="fc-titlebar fc-titlebar-pushed notes-titlebar"><h1>' + esc(titleOf(note)) + "</h1></div>" +
      '<p class="notes-reader-date">' + readerMetaHtml(note) + "</p>" +
      flashHtml() +
      // Search this note: dropped in under the bar by its glyph, Done puts it away.
      '<div class="notes-findbar" hidden><label class="search-box notes-find">' + SEARCH_ICON +
      '<input type="search" id="notesFind" placeholder="Search" aria-label="Search this note" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="search">' +
      '<button type="button" class="clear-search" data-clear="notesFind" aria-label="Clear search">×</button></label>' +
      '<button type="button" class="done-btn notes-find-done" id="notesFindDone">Done</button></div>' +
      '<p class="notes-filter-empty" id="notesFindNone" hidden>Nothing in this note matches.</p>' +
      '<p class="notes-loading" role="status" id="notesReaderStatus" data-title="' + esc(titleOf(note)) + '">Opening…</p>';
  }
  function showInReader(note) {
    var want = note.id;
    noteHtml(want).then(function (rec) {
      var status = document.getElementById("notesReaderStatus");
      if (openId !== want || !status) return;
      var doc = parse(rec.html);
      if (writer && writer.isWritten(doc)) {
        hostEl.querySelector("#notesEdit").hidden = false;
        if (writeNext === want) { writeNext = null; startWriting(note, rec); return; }
        writer.showWritten(rec.html, status, { onTick: function (body) { saveWritten(note, note.title, writer.fileHtml(note.title, body)).catch(function () { /* said so itself */ }); } });
        baseOf[note.id] = rec.pending ? rec.baseAt : rec.updated_at;
        delete movedTo[note.id];
        keepPlace(hostEl.querySelector(".rw-read"), keptPlace);
        keptPlace = null;
        return;
      }
      if (bookOf(note)) { showBook(doc, status, want); return; }
      if (isKitOriginal(doc)) fromKit(doc);
      if (isLessonNote(doc) || doc.querySelector("article.rn")) {
        hostEl.querySelectorAll("#notesEdit, #notesFindBtn, [data-study], [data-lesson-only]").forEach(function (el) { el.hidden = false; });
        showLesson(doc, status);
      } else {
        hostEl.querySelector('[data-note-action="convert"]').hidden = false;
        showInFrame(rec.html, status);
      }
    }, function (err) {
      var status = document.getElementById("notesReaderStatus");
      if (status && openId === want) status.textContent = "Couldn’t open this " + (bookOf(note) ? "book" : "note") + " — " + problem(err);
    });
  }

  // Print (or Save as PDF from the print sheet): a lesson or written note
  // prints from this page, whose print rules leave only the note -- every
  // section and fold open, on white A4. A note in the sealed frame prints
  // the frame's own page, the only way its own styles reach the paper.
  function printNote() {
    var frame = hostEl && hostEl.querySelector(".note-frame:not([hidden])");
    if (frame && frame.contentWindow) {
      try { frame.contentWindow.print(); return; } catch (e) { /* print the page below */ }
    }
    window.print();
  }

  function rerender() {
    if (!hostEl || hostEl.hidden) return;
    if (writing) return; // never under my typing
    // Nor under a book I'm reading: a redraw (the login renewing itself) would
    // stop the recording and close what I opened.
    if (openId && openId === shownId && bookOf(findNote(openId)) && hostEl.querySelector(".bk-read")) {
      if (flash) { say(flash.text, flash.error); flash = null; }
      return;
    }
    render(hostEl, { noteId: openId, keepScroll: true });
  }
  // host: #notesPage. opts.noteId: the note to show (else the list).
  function render(host, opts) {
    opts = opts || {};
    hostEl = host = host || hostEl;
    if (!host) return;
    var wasNote = openId;
    closeBook();
    if (writing) { writing = null; host.classList.remove("notes-writing"); writer.close(true); }
    openId = opts.noteId || null;
    if (!opts.keepScroll) keptPlace = null;
    // #notes/journal and #notes/journal-<day>: the Journal draws the page.
    var jday = journalDay(openId), journal = window.RaumeStudy.journal;
    if (jday != null && journal) {
      shownId = null;
      host.classList.remove("notes-editing");
      journal.render(host, { day: jday || null });
      if (!wired) { wire(host); wired = true; }
      return;
    }
    if (journal) journal.leave(host);
    host.classList.remove("notes-reading", "notes-editing", "notes-writing");
    if (openId === "links") {
      shownId = null;
      host.innerHTML = '<div class="notes-wrap">' + linksHtml() + "</div>";
      if (!wired) { wire(host); wired = true; }
      return;
    }
    linksEditing = false;
    var u = user();
    if (u && listFor !== u.id) { notes = null; listFor = null; }
    if (u && !notes && !loading) loadList();
    var inNote = openId && openId !== "books";
    host.classList.toggle("notes-reading", !!inNote);
    host.classList.remove("notes-editing", "notes-writing");
    if (inNote) {
      var note = findNote(openId);
      host.innerHTML = '<div class="notes-wrap">' + readerHtml(note) + "</div>";
      shownId = note ? openId : null;
      if (note) showInReader(note);
    } else {
      shownId = null;
      host.innerHTML = '<div class="notes-wrap">' + (openId ? booksHtml() : listHtml()) + "</div>";
      if (!openId) {
        showTopics(host);
        if (listQuery) searchNotes(listQuery);
      }
      // Back from a note: the list where I left it.
      if (wasNote && !opts.keepScroll) window.scrollTo(0, listScroll);
    }
    if (flash && !flash.busy) flash = null; // said once
    if (!wired) { wire(host); wired = true; }
  }

  // ---------------------------------------------------------------------
  // Links (#notes/links): the sites I learn from, kept as a synced
  // preference (raume-links), so they're on every device and signed out too.
  // ---------------------------------------------------------------------
  var LINKS_KEY = "raume-links", linksEditing = false;
  // A group's tile hue, in the order the groups first appear.
  var LINK_HUES = ["indigo", "teal", "amber", "purple", "green", "clay", "blue", "orange", "slate"];
  var GLOBE_ICON = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 4 10 15 15 0 0 1-4 10 15 15 0 0 1-4-10 15 15 0 0 1 4-10Z"/></svg>';
  function readLinks() {
    var a = null;
    try { a = JSON.parse(localStorage.getItem(LINKS_KEY) || "[]"); } catch (e) {}
    return Array.isArray(a) ? a.filter(function (l) { return l && typeof l.url === "string" && /^https?:\/\//i.test(l.url); }) : [];
  }
  function saveLinks(list) {
    shared.keep(LINKS_KEY, list.length ? JSON.stringify(list) : null);
    if (!list.length) linksEditing = false;
    rerender();
  }
  // What I typed as an address: https:// when it has no scheme; null when
  // it isn't a web address at all.
  function linkUrl(v) {
    v = String(v || "").trim();
    if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = "https://" + v;
    try {
      var u = new URL(v);
      return /^https?:$/.test(u.protocol) && /\./.test(u.hostname) ? u.href : null;
    } catch (e) { return null; }
  }
  function linkHost(url) {
    try { return new URL(url).hostname.replace(/^www\./, ""); } catch (e) { return url; }
  }
  function linksHtml() {
    var links = readLinks();
    // + Add beside the control, as on Notes; while editing, Done there.
    var tools = linksEditing
      ? '<button type="button" class="done-btn" id="linksEdit">Done</button>'
      : '<button type="button" class="fc-titlebar-btn notes-add" id="linksAdd" aria-label="Add a link">' + PLUS_ICON + "Add</button>";
    var head = '<div class="fc-titlebar notes-titlebar"><h1>Library</h1></div>' +
      '<div class="notes-toolbar">' + segHtml("links") + tools + "</div>";
    if (!links.length) {
      return head + emptyCard("No links yet", "The sites I learn from, a tap away on every device.",
        '<button type="button" class="fc-btn fc-btn-primary fc-btn-block" data-links-add>Add a link</button>', GLOBE_ICON);
    }
    // Ungrouped links first, in a card without a header; then each group
    // in the order it first appears.
    var groups = [], byGroup = {};
    links.forEach(function (l, i) {
      var g = String(l.group || "").trim();
      if (!byGroup[g]) { byGroup[g] = []; groups.push(g); }
      byGroup[g].push(i);
    });
    groups.sort(function (a, b) { return a ? (b ? 0 : 1) : -1; });
    return head + '<div id="notesGroups">' + groups.map(function (g, gi) {
      var hue = LINK_HUES[gi % LINK_HUES.length];
      return (g ? '<h2 class="help-head notes-group-head">' + esc(g) + "</h2>" : "") +
        '<ul class="notes-card"' + (g ? ' aria-label="' + esc(g) + '"' : "") + ">" + byGroup[g].map(function (i) {
          // A link with no name of its own is named by its address, once.
          var l = links[i];
          var inner = '<span class="set-tile" data-tile="' + hue + '" aria-hidden="true">' + GLOBE_ICON + "</span>" +
            '<span class="notes-row-tx"><span class="notes-row-title">' + esc(l.name || linkHost(l.url)) + "</span>" +
            (l.name ? '<span class="notes-row-sub">' + esc(linkHost(l.url)) + "</span>" : "") + "</span>";
          // Editing, a row opens its sheet (a chevron); otherwise it leaves
          // raume for the site (an outward arrow in the chevron's place).
          return "<li>" + (linksEditing
            ? '<button type="button" class="notes-row" data-link-edit="' + i + '">' + inner + "</button>"
            : '<a class="notes-row notes-row-out" data-link-open href="' + esc(l.url) + '" target="_blank" rel="noopener noreferrer">' + inner + "</a>") + "</li>";
        }).join("") + "</ul>";
    }).join("") + "</div>" +
      // Editing the list is an action on it: an action row in its own card
      // under it.
      (linksEditing ? "" : '<div class="help-card set-card links-edit-card"><button type="button" class="set-row set-action" id="linksEdit">Edit Links</button></div>');
  }
  // Add a link (i -1) or edit one: address, name, category. The name may
  // stay empty (the row shows the site's address); so may the category, one
  // already in use or a new one (kept as the link's group).
  function editLink(i) {
    var links = readLinks(), l = links[i], groups = [];
    links.forEach(function (x) {
      var g = String(x.group || "").trim();
      if (g && groups.indexOf(g) === -1) groups.push(g);
    });
    groups.sort(shared.compareText);
    fieldSheet({
      title: l ? "Edit link" : "Add a link",
      fields: [
        { label: "Address", type: "url", value: l ? l.url : "" },
        { label: "Name", value: l ? l.name : "", optional: true },
        { label: "Category", value: l ? String(l.group || "").trim() : "", options: groups }
      ],
      confirm: l ? "Save" : "Add",
      check: function (vs, fields) {
        var ok = !!linkUrl(vs[0]);
        fields[0].setCustomValidity(ok ? "" : "Type a web address, like jisho.org");
        if (!ok) fields[0].reportValidity();
        return ok;
      },
      destroy: l ? { label: "Delete Link", onConfirm: function () { links.splice(i, 1); saveLinks(links); } } : null,
      onConfirm: function (vs) {
        var rec = { url: linkUrl(vs[0]), name: vs[1].slice(0, 120), group: vs[2].slice(0, 60) };
        if (l) links[i] = rec; else links.push(rec);
        saveLinks(links);
      }
    });
  }
  document.addEventListener("raume:prefs-applied", function () { if (openId === "links" || openId === "books") rerender(); });

  var wired = false;
  function closeMenu(from) {
    var list = from.closest(".section-menu-list");
    if (!list) return;
    list.hidden = true;
    var b = list.parentElement.querySelector(".section-menu-btn");
    if (b) b.setAttribute("aria-expanded", "false");
  }
  function wire(host) {
    host.addEventListener("input", function (e) {
      if (e.target.id === "notesSearch") searchNotes(e.target.value);
      else if (e.target.id === "notesFind") findInNote(e.target.value);
    });
    host.addEventListener("click", function (e) {
      var t = e.target, el;
      if (!t || !t.closest) return;
      if ((el = t.closest("[data-link-edit]"))) { editLink(+el.dataset.linkEdit); return; }
      if (t.closest("[data-link-open]")) return; // a real link: the browser opens it
      if (t.closest("#linksAdd, [data-links-add]")) { editLink(-1); return; }
      if (t.closest("#linksEdit")) { linksEditing = !linksEditing; rerender(); return; }
      if ((el = t.closest(".notes-row"))) { noteQuery = el.dataset.find ? listQuery : ""; openNote(el.dataset.note); return; }
      if ((el = t.closest(".rn-fold-head"))) { setFold(el.parentElement, el.getAttribute("aria-expanded") !== "true"); return; }
      if ((el = t.closest(".rn-sec-btn"))) { setSec(el.closest(".rn-sec"), el.getAttribute("aria-expanded") !== "true"); return; }
      if ((el = t.closest("[data-clear]"))) {
        var field = document.getElementById(el.dataset.clear);
        if (field) { field.value = ""; field.dispatchEvent(new Event("input", { bubbles: true })); field.focus(); }
        return;
      }
      if ((el = t.closest("[data-notes-seg]"))) {
        var to = el.dataset.notesSeg;
        if (vocab().showNotesPage) vocab().showNotesPage(to === "notes" ? {} : { noteId: to });
        return;
      }
      if (host.classList.contains("journal-on")) return;
      if (t.closest("#notesAdd, [data-notes-add]")) { addSheet(); return; }
      if ((el = t.closest("[data-note-filter]"))) { if (!el.disabled) { markFilter = el.dataset.noteFilter; rerender(); } return; }
      if (t.closest("#notesBack")) { back(); return; }
      if (t.closest("#bookListen")) { listenBook(); return; }
      // One voice at a time.
      if (t.closest(".bk-glossary .jp-speak-btn") && bookAudio) bookAudio.pause();
      if (t.closest("#bookInfo")) {
        var about = hostEl.querySelector("#bookCredit");
        about.hidden = !about.hidden;
        t.closest("#bookInfo").setAttribute("aria-expanded", String(!about.hidden));
        return;
      }
      if (t.closest("#bookPrev")) { turnBook(-1); return; }
      if (t.closest("#bookNext")) { turnBook(1); return; }
      if ((el = t.closest(".bk-s"))) { tapBookLine(el, !!t.closest(".bk-say")); return; }
      if (t.closest("#notesEdit")) {
        var wn = findNote(openId);
        if (writer && wn && hostEl.querySelector(".rw-read")) { noteHtml(wn.id).then(function (rec) { startWriting(wn, rec); }); return; }
        startEdit();
        return;
      }
      if (t.closest("#notesCancel")) { finishEdit(false); return; }
      if (t.closest("#notesDone")) { if (writing) finishWriting(); else finishEdit(true); return; }
      // While editing, everything stays open.
      if (hostEl.classList.contains("notes-editing") && t.closest(".rn-sec-btn, .rn-fold-head")) return;
      if (t.closest("#notesFindBtn")) {
        var bar = hostEl.querySelector(".notes-findbar"), findField = hostEl.querySelector("#notesFind");
        if (bar) bar.hidden = false;
        if (findField) findField.focus();
        return;
      }
      if (t.closest("#notesFindDone")) {
        var fb = hostEl.querySelector(".notes-findbar"), ff = hostEl.querySelector("#notesFind");
        if (ff) ff.value = "";
        findInNote("");
        if (fb) fb.hidden = true;
        return;
      }
      if ((el = t.closest("[data-study]"))) { setStudy(el.dataset.study, !study[el.dataset.study]); return; }
      if (t.closest("#notesRetry")) { notes = null; listFor = null; rerender(); return; }
      if (t.closest("#notesSignIn")) {
        if (fc.openSignIn && fc.openSignIn()) return;
        if (vocab().showFlashcardsPage) vocab().showFlashcardsPage();
        if (fc.openAccount) fc.openAccount();
        return;
      }
      if ((el = t.closest("[data-note-mark]"))) {
        closeMenu(el);
        var marked = findNote(openId);
        if (!marked) return;
        if (sourceMissing) {
          flash = { text: "Marks need one database update: run supabase/schema.sql in Supabase, then reload.", error: true };
          rerender();
          return;
        }
        patch(marked, { source: marked.source === el.dataset.noteMark ? null : el.dataset.noteMark });
        return;
      }
      if ((el = t.closest("[data-note-action]"))) {
        closeMenu(el);
        var note = findNote(openId);
        if (!note) return;
        ({ rename: rename, date: redate, replace: replace, convert: convert, delete: remove, print: printNote })[el.dataset.noteAction](note);
      }
    });
  }

  document.addEventListener("keydown", function (e) {
    if ((e.key === "Enter" || e.key === " ") && e.target.classList && e.target.classList.contains("bk-s")) { e.preventDefault(); tapBookLine(e.target, false); }
    // Alt or ⌘ with an arrow is the browser's own Back.
    else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !e.altKey && !e.metaKey && !e.ctrlKey && hostEl && !hostEl.hidden && hostEl.querySelector(".bk-read") && !/^(SELECT|INPUT)$/.test(e.target.tagName)) turnBook(e.key === "ArrowLeft" ? -1 : 1);
  });

  // Signing in, out or across accounts: the list belongs to whoever is
  // signed in now, and the device copy of someone who signed out goes.
  var lastUid = null, clearing = Promise.resolve();
  if (dataOps && dataOps.onAuthChange) {
    dataOps.onAuthChange(function (state) {
      var uid = state.session ? state.session.user.id : null;
      if (lastUid && lastUid !== uid) { clearing = deviceClear(lastUid); pendingNotes = 0; }
      if (uid !== lastUid) { notes = null; listFor = null; offline = false; flash = null; }
      // A change left from last time goes up now, not when I next open Library.
      if (uid && uid !== lastUid) sendPending();
      lastUid = uid;
      rerender();
    });
  }
  window.addEventListener("online", function () {
    sendPending();
    if (offline) { notes = null; listFor = null; rerender(); }
  });

  return {
    render: render,
    pending: function () { return user() ? pendingNotes : 0; },
    sync: function () { return sendPending(); },
    whenCleared: function () { return clearing; },
    // The Journal underlines its questions' words the same way: each
    // element of `els`, one index for them all.
    linkWordsIn: function (els) {
      var idx = linkIndex();
      Array.prototype.forEach.call(els, function (el) { linkWords(el, idx); });
    },
    __testHooks: {
      writtenHtml: writtenHtml, linkUrl: linkUrl, bookOf: bookOf,
      // Draws a book from its HTML, as the reader does.
      showBookHtml: function (title, html, host) {
        hostEl = hostEl || host;
        var note = { id: "x", title: title };
        host.innerHTML = bookReaderHtml(note, bookOf(note));
        showBook(parse(html), host.querySelector("#notesReaderStatus"), "x");
      },
      updateNote: updateNote, saveWritten: saveWritten, sendPending: sendPending, deviceGet: deviceGet, deviceClear: deviceClear,
      setNotes: function (list) { notes = list; }, notes: function () { return notes; },
      cleanNote: cleanNote, matcher: matcher, describeFile: describeFile, isLessonNote: isLessonNote,
      isKitOriginal: isKitOriginal, fromKit: function (html) { return fromKit(parse(html)); },
      // Draws a lesson note from its HTML into a placeholder, as the reader does.
      showLessonHtml: function (html, into) { hostEl = hostEl || into.parentElement; showLesson(parse(html), into); }
    }
  };
})();
