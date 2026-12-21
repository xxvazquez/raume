// How I use raume: when, for how long and where. Signed in only, nothing
// shown in the app; the rows are read in a work session.
//
// One stat_records row a study day per device: kind "use", key
// "<day>|<device>", value { v, day, device, platform, rev, sessions,
// screens, controls, seconds, hours }. sessions: times raume came to the
// foreground; screens: openings by screen; controls: taps on the named
// controls below; seconds: estimated active time on each screen (it runs
// while raume is visible and stops five minutes after the last touch, key
// or scroll -- an estimate, not attention); hours: screen openings by
// local hour, "00"-"23". Only this device writes its own key, so a row is
// simply replaced with its newer total; every day stays in the account.
//
// Nothing is lost on the way: counts gather in memory, go onto the device
// a second after a change and straight away when raume goes to the
// background, then up to the account (at sign-in, on coming back, back
// online, on going to the background). Offline, they wait on the device.
// A day leaves the device only once the account is read back holding its
// latest total (`rev`), so an older upload landing late never costs the
// newer counts. Kept apart from the learning stats: their read, merge,
// backup and restore all skip kind "use".
window.RaumeStudy.useCounts = (function () {
  "use strict";
  var R = window.RaumeStudy, fc = R.flashcards, store = fc.store, ops = fc.dataOps, shared = R.shared;
  var KEY = "raume-use", IDLE_MS = 5 * 60 * 1000, SAVE_MS = 1000;

  // The controls counted: by id, by class, then by their word (or name).
  var IDS = { optionsBtn: "options", expandAllBtn: "expand all", customizeBtn: "customise", helpToggle: "help",
    accountToggle: "account", themeToggle: "theme", sidebarToggle: "sidebar" };
  var CLASSES = [["tindex-trigger", "tables"], ["jp-speak-btn", "speaker"], ["row-info-btn", "info"], ["table-study-btn", "study"]];
  var WORDS = { "Filter": "filter", "More": "more", "Table options": "more", "Print": "print", "Print this table": "print",
    "Save as PDF": "save as pdf", "Study": "study", "Continue": "continue", "Start": "start", "Keep going": "keep going",
    "Stats": "stats", "How to play": "how to play", "Hint": "hint", "Show answer": "show answer", "Undo rating": "undo rating",
    "Hide row": "hide row", "English": "english", "Report a Problem": "report a problem", "Play again": "play again",
    "New puzzle": "new puzzle", "Reveal": "reveal" };

  // Whose counts: undefined until the account answers, null signed out.
  var owner, delta = {}, saveTimer = null, screen = null, seenHash = null, lastActive = null, chain = Promise.resolve();

  function load() {
    var st = null;
    try { st = JSON.parse(window.localStorage.getItem(KEY)); } catch (e) { /* a fresh store below */ }
    if (!st || typeof st !== "object" || !st.device) st = { device: shared.uuid(), users: {} };
    if (!st.users || typeof st.users !== "object") st.users = {};
    return st;
  }
  function platform() {
    var ua = navigator.userAgent || "";
    if (/iPhone/.test(ua)) return "iphone";
    if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ipad";
    return /Macintosh/.test(ua) ? "mac" : "other";
  }
  function bump(map, name, by) { map[name] = (map[name] || 0) + by; }
  function today() {
    var d = delta[store.studyDateStr()];
    if (!d) d = delta[store.studyDateStr()] = { sessions: 0, screens: {}, controls: {}, seconds: {}, hours: {} };
    return d;
  }
  function changed() { if (!saveTimer) saveTimer = setTimeout(flush, SAVE_MS); }

  // Moves what memory holds onto the device, under its owner's days.
  function flush() {
    clearTimeout(saveTimer); saveTimer = null;
    checkScreen();
    if (owner === undefined) return;
    var d = delta, days = Object.keys(d);
    delta = {};
    if (!owner || !days.length) return;
    var st = load(), mine = st.users[owner] || (st.users[owner] = {});
    days.forEach(function (day) {
      var rec = mine[day], x = d[day];
      if (!rec) rec = mine[day] = { v: 1, day: day, device: st.device, platform: platform(), rev: 0, sessions: 0, screens: {}, controls: {}, seconds: {}, hours: {} };
      rec.sessions += x.sessions;
      ["screens", "controls", "hours"].forEach(function (k) { Object.keys(x[k]).forEach(function (n) { bump(rec[k], n, x[k][n]); }); });
      Object.keys(x.seconds).forEach(function (n) { rec.seconds[n] = Math.round(((rec.seconds[n] || 0) + x.seconds[n]) * 10) / 10; });
      rec.rev++;
    });
    // A refused write keeps the counts in memory for the next try.
    if (!shared.keep(KEY, JSON.stringify(st))) days.forEach(function (day) { if (!delta[day]) delta[day] = d[day]; else merge(delta[day], d[day]); });
  }
  function merge(into, x) {
    into.sessions += x.sessions;
    ["screens", "controls", "hours", "seconds"].forEach(function (k) { Object.keys(x[k]).forEach(function (n) { bump(into[k], n, x[k][n]); }); });
  }

  // Up to the account: each day whose total it hasn't had yet, then the
  // past days it's confirmed to hold leave the device.
  function send() {
    chain = chain.then(sendNow).catch(function (e) { console.warn("raume: use counts stay on this device until the next sync", e); });
    return chain;
  }
  async function sendNow() {
    flush();
    var uid = owner, client = ops.getClient();
    if (!uid || !client || navigator.onLine === false) return;
    var mine = load().users[uid] || {};
    var rows = Object.keys(mine).filter(function (d) { return mine[d].rev > (mine[d].sent || 0); }).map(function (d) {
      var value = Object.assign({}, mine[d]);
      delete value.sent;
      return { user_id: uid, kind: "use", key: d + "|" + value.device, value: value };
    });
    if (rows.length) {
      var res = await ops.withTimeout(client.from("stat_records").upsert(rows, { onConflict: "user_id,kind,key" }), "use counts");
      if (res.error) throw res.error;
      update(uid, function (days) {
        rows.forEach(function (r) { var rec = days[r.value.day]; if (rec && rec.device === r.value.device) rec.sent = Math.max(rec.sent || 0, r.value.rev); });
      });
    }
    var st = load(), days = st.users[uid] || {}, now = store.studyDateStr();
    var done = Object.keys(days).filter(function (d) { return d < now && days[d].sent >= days[d].rev; });
    if (!done.length) return;
    var keys = done.map(function (d) { return d + "|" + days[d].device; });
    var back = await ops.withTimeout(client.from("stat_records").select("key,value").eq("user_id", uid).eq("kind", "use").in("key", keys), "use counts check");
    if (back.error) throw back.error;
    var held = {};
    (back.data || []).forEach(function (r) { held[r.key] = r.value && r.value.rev || 0; });
    update(uid, function (days) {
      done.forEach(function (d) {
        var rec = days[d];
        if (!rec) return;
        if ((held[d + "|" + rec.device] || 0) >= rec.rev) delete days[d];
        else rec.sent = held[d + "|" + rec.device] || 0; // resent next time
      });
    });
  }
  function update(uid, fn) {
    var st = load();
    fn(st.users[uid] || (st.users[uid] = {}));
    if (!Object.keys(st.users[uid]).length) delete st.users[uid];
    shared.keep(KEY, JSON.stringify(st));
  }

  // Active time: added at each touch, key or scroll, at most five minutes
  // since the last one, to the screen on show.
  function credit() {
    var now = Date.now();
    if (lastActive !== null && screen && !document.hidden) {
      today().seconds[screen] = (today().seconds[screen] || 0) + Math.min(now - lastActive, IDLE_MS) / 1000;
      changed();
    }
    if (!document.hidden) lastActive = now;
  }
  // A screen can change its address a moment after the tap that opened it,
  // so the next touch or save looks again.
  function tick() { if (location.hash !== seenHash) checkScreen(); credit(); }

  function screenOf(hash) {
    var h = (hash || "").replace(/^#/, ""), m;
    if (/^table-/.test(h)) return "table";
    if ((m = h.match(/^(?:practice|flashcards)(?:\/(\w+))?$/))) return "practice/" + (m[1] || "dashboard");
    if (/^help(\/|$)/.test(h)) return "help";
    if (h === "customize") return "customise";
    if (h === "notes") return "notes";
    if ((m = h.match(/^notes\/(journal|books|links)/))) return m[1];
    if (/^notes\//.test(h)) return document.querySelector("#notesPage .bk-page") ? "book" : "note";
    return h === "kanji" ? "kanji" : "vocabulary";
  }
  function opened(name) {
    var d = today(), hour = new Date().getHours();
    bump(d.screens, name, 1);
    bump(d.hours, (hour < 10 ? "0" : "") + hour, 1);
    changed();
  }
  function checkScreen() {
    seenHash = location.hash;
    var name = screenOf(seenHash);
    if (name === screen) return;
    credit();
    screen = name;
    if (!document.hidden) opened(name);
  }
  function later() { setTimeout(checkScreen, 0); }

  function controlOf(el) {
    var b = el.closest && el.closest("button, a, [role=menuitem], [role=menuitemradio], [role=menuitemcheckbox]");
    if (!b) return null;
    if (b.id && IDS[b.id]) return IDS[b.id];
    for (var i = 0; i < CLASSES.length; i++) if (b.classList.contains(CLASSES[i][0])) return CLASSES[i][1];
    var word = (b.textContent || "").replace(/\s+/g, " ").trim();
    return WORDS[word] || WORDS[b.getAttribute("aria-label") || ""] || null;
  }

  document.addEventListener("click", function (e) {
    var name = controlOf(e.target);
    if (name) { bump(today().controls, name, 1); changed(); }
    later();
  }, true);
  // The search fields, and Options' own rows, by what they set.
  document.addEventListener("focusin", function (e) {
    if (e.target.matches && e.target.matches('input[type="search"]')) { bump(today().controls, "search", 1); changed(); }
  });
  document.addEventListener("change", function (e) {
    var t = e.target, name = t.closest && t.closest("#optionsSheet") && (t.dataset.col || t.name || t.id);
    if (name) { bump(today().controls, "option " + name, 1); changed(); }
  });
  ["pointerdown", "keydown", "wheel"].forEach(function (t) { document.addEventListener(t, tick, { capture: true, passive: true }); });
  document.addEventListener("scroll", tick, { capture: true, passive: true });
  document.addEventListener("keydown", later);
  window.addEventListener("popstate", later);
  window.addEventListener("hashchange", later);

  function away() {
    tick();
    lastActive = null;
    flush();
    send();
  }
  function back() {
    today().sessions++;
    lastActive = Date.now();
    seenHash = location.hash;
    screen = screenOf(seenHash);
    opened(screen);
    send();
  }
  document.addEventListener("visibilitychange", function () { if (document.hidden) away(); else back(); });
  window.addEventListener("pagehide", away);
  window.addEventListener("online", send);

  // Signed in or out: what gathered so far belongs to whoever it was.
  // A login that ends is a sign-out, even before the first answer.
  function ownerOf(a) { return a.session ? a.session.user.id : a.ready || owner ? null : undefined; }
  ops.onAuthChange(function (a) {
    var u = ownerOf(a);
    if (u === undefined) return;
    if (owner === undefined) { owner = u; flush(); send(); return; }
    if (u === owner) return;
    flush();
    owner = u;
    send();
  });
  owner = ownerOf(ops.authState);
  if (!document.hidden) back();

  return { flush: flush, send: send, screenOf: screenOf };
})();
