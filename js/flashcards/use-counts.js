// How I use raume: when, for how long and where. Signed in only, nothing
// shown in the app; the rows are read in a work session.
//
// One stat_records row a study day per device: kind "use", key
// "<day>|<device>", value { v, day, device, platform, rev, sessions,
// screens, controls, seconds, hourSeconds, hours }. sessions: times raume
// came to the foreground; screens: openings by screen; controls: taps on
// the named controls below; seconds: estimated active time on each screen
// (it runs while raume is visible and stops five minutes after the last
// touch, key or scroll -- an estimate, not attention); hourSeconds: the
// same time by the local hour it happened in, "00"-"23", split where it
// crosses an hour (rows from v 2; a v 1 row never had it, and never gets
// it, so a day's hours are all there or not at all); hours: screen
// openings by local hour. Only this device writes its own key, so a row
// is simply replaced with its newer total; every day stays in the account.
//
// Nothing is lost on the way: counts gather in memory, go onto the device
// a second after a change and straight away when raume goes to the
// background, then up to the account (at sign-in, on coming back, back
// online, on going to the background). Offline, they wait on the device.
// A day leaves the device only once the account is read back holding its
// latest total (`rev`), so an older upload landing late never costs the
// newer counts. Kept apart from the learning stats: their read, merge,
// backup and restore all skip kind "use".
window.RaumeStudy.flashcards.useCounts = (function () {
  "use strict";
  var R = window.RaumeStudy, fc = R.flashcards, store = fc.store, ops = fc.dataOps, shared = R.shared;
  var KEY = "raume-use", IDLE_MS = 5 * 60 * 1000, SAVE_MS = 1000;
  // Only the deployed app counts. A page from this Mac's own server
  // (localhost, 127.0.0.1) or opened as a file is development and checking,
  // not my use: it gathers and sends nothing. Rows already in the account,
  // and Stats › Usage reading them, are untouched.
  var LOCAL = location.protocol === "file:" || /^(localhost|127(\.\d+){3}|\[::1\])$|\.localhost$/.test(location.hostname);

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
    if (!d) d = delta[store.studyDateStr()] = { sessions: 0, screens: {}, controls: {}, seconds: {}, hourSeconds: {}, hours: {} };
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
    if (!owner || !days.length || LOCAL) return;
    var st = load(), mine = st.users[owner] || (st.users[owner] = {});
    days.forEach(function (day) {
      var rec = mine[day], x = d[day];
      if (!rec) rec = mine[day] = { v: 2, day: day, device: st.device, platform: platform(), rev: 0, sessions: 0, screens: {}, controls: {}, seconds: {}, hourSeconds: {}, hours: {} };
      rec.sessions += x.sessions;
      ["screens", "controls", "hours"].forEach(function (k) { Object.keys(x[k]).forEach(function (n) { bump(rec[k], n, x[k][n]); }); });
      ["seconds", "hourSeconds"].forEach(function (k) {
        if (!rec[k]) return; // a v 1 day has no hours
        Object.keys(x[k]).forEach(function (n) { rec[k][n] = Math.round(((rec[k][n] || 0) + x[k][n]) * 10) / 10; });
      });
      rec.rev++;
    });
    // A refused write keeps the counts in memory for the next try.
    if (!shared.keep(KEY, JSON.stringify(st))) days.forEach(function (day) { if (!delta[day]) delta[day] = d[day]; else merge(delta[day], d[day]); });
  }
  function merge(into, x) {
    into.sessions += x.sessions;
    ["screens", "controls", "hours", "seconds", "hourSeconds"].forEach(function (k) { Object.keys(x[k]).forEach(function (n) { bump(into[k], n, x[k][n]); }); });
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
    if (LOCAL || !uid || !client || navigator.onLine === false) return;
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
  // since the last one, to the screen on show and to the local hours that
  // stretch fell in. Going to the background counts the stretch up to it.
  function credit(leaving) {
    var now = Date.now();
    if (lastActive !== null && screen && (leaving || !document.hidden)) {
      // A clock set back adds nothing.
      var d = today(), from = lastActive, end = lastActive + Math.max(0, Math.min(now - lastActive, IDLE_MS));
      bump(d.seconds, screen, (end - from) / 1000);
      while (from < end) {
        var t = new Date(from), next = new Date(t.getFullYear(), t.getMonth(), t.getDate(), t.getHours() + 1).getTime(), to = Math.min(next, end);
        bump(d.hourSeconds, hh(t.getHours()), (to - from) / 1000);
        from = to;
      }
      changed();
    }
    if (!document.hidden) lastActive = now;
  }
  function hh(h) { return (h < 10 ? "0" : "") + h; }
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
    var d = today();
    bump(d.screens, name, 1);
    bump(d.hours, hh(new Date().getHours()), 1);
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
    if (location.hash !== seenHash) checkScreen();
    credit(true);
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

  // --- Stats › Usage (dashboard.js usageHtml) ---------------------------
  // The account's rows as last read, with this device's days the account
  // hasn't confirmed: per day and device the higher rev, so today shows
  // before it syncs and offline shows what's here.
  var fetched = null, fetching = null;
  function valid(v) { return !!v && /^\d{4}-\d\d-\d\d$/.test(v.day) && !!v.device && !!v.seconds; }
  function refresh() {
    var uid = owner, client = ops.getClient();
    if (!uid || !client || navigator.onLine === false) return Promise.resolve(false);
    if (!fetching) {
      fetching = ops.fetchAllRows(function () { return client.from("stat_records").select("key,value").eq("user_id", uid).eq("kind", "use"); })
        .then(function (res) {
          if (res.error) throw res.error;
          fetched = { uid: uid, rows: (res.data || []).map(function (r) { return r.value; }).filter(valid) };
          return true;
        })
        .catch(function (e) { console.warn("raume: couldn't read the use counts", e); return false; })
        .then(function (ok) { fetching = null; return ok; });
    }
    return fetching;
  }
  function rows() {
    flush();
    if (!owner) return [];
    var byKey = {}, mine = load().users[owner] || {};
    function put(v) { var k = v.day + "|" + v.device, b = byKey[k]; if (!b || (v.rev || 0) > (b.rev || 0)) byKey[k] = v; }
    if (fetched && fetched.uid === owner) fetched.rows.forEach(put);
    Object.keys(mine).forEach(function (d) { if (valid(mine[d])) put(mine[d]); });
    return Object.keys(byKey).map(function (k) { return byKey[k]; });
  }

  // What each name reads as on Stats. Two screens may share a name (the
  // word lists), and add up under it.
  var SCREEN_NAMES = { vocabulary: "Vocabulary", table: "A table", kanji: "Kanji", "practice/dashboard": "Flashcards",
    "practice/kana": "Kana", "practice/puzzles": "Puzzles", "practice/games": "Games", "practice/quiz": "Quiz",
    "practice/stats": "Practice Stats", "practice/settings": "Practice Settings", "practice/learned": "Word lists",
    "practice/mastered": "Word lists", notes: "Notes", note: "A note", journal: "Journal", books: "Books", book: "A book",
    links: "Links", help: "Help", customise: "Customise" };
  var MAIN_SCREENS = ["Vocabulary", "Kanji", "Flashcards", "Kana", "Puzzles", "Games", "Quiz", "Notes", "Journal", "Books", "Links", "Help", "Customise"];
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function screenName(n) { return SCREEN_NAMES[n] || cap(String(n).replace(/^practice\//, "")); }
  function controlName(n) { return /^option /.test(n) ? "Options › " + cap(n.slice(7)) : cap(n); }

  var NEED_DAYS = 7;
  function addDays(day, n) { var t = new Date(day + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }
  function weekOf(day) { var t = new Date(day + "T12:00:00Z"); return addDays(day, -((t.getUTCDay() + 6) % 7)); }
  function addMonths(ym, n) { var y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1 + n; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return y + "-" + (m < 9 ? "0" : "") + (m + 1); }
  function total(map) { var n = 0; for (var k in map) n += +map[k] || 0; return n; }
  function addUp(list, key, name) {
    var out = {};
    list.forEach(function (r) { var m = r[key] || {}; for (var k in m) { var n = name(k); out[n] = (out[n] || 0) + (+m[k] || 0); } });
    return Object.keys(out).filter(function (k) { return out[k] > 0; }).map(function (k) { return [k, out[k]]; })
      .sort(function (a, b) { return b[1] - a[1] || (a[0] < b[0] ? -1 : 1); });
  }
  function same(k) { return k; }
  // Every figure Usage shows, from one set of day totals so the day, week
  // and month views always agree. Seconds throughout; the last 30 study
  // days for when, where and most used. Hours come only from rows that
  // recorded them: a row without hourSeconds is left out, never read as
  // no time.
  function summary() {
    var all = rows(), today = store.studyDateStr(), from30 = addDays(today, -29);
    var byDay = {}, recent = all.filter(function (r) { return r.day >= from30 && r.day <= today; });
    all.forEach(function (r) {
      var s = total(r.seconds);
      if (s > 0 || total(r.screens) > 0) byDay[r.day] = (byDay[r.day] || 0) + s;
    });
    var daysUsed = Object.keys(byDay).length;
    var hours = [], hourRows = recent.filter(function (r) { return r.hourSeconds && typeof r.hourSeconds === "object"; }), hourDays = {};
    for (var h = 0; h < 24; h++) hours.push(0);
    hourRows.forEach(function (r) { hourDays[r.day] = true; for (var k in r.hourSeconds) { var i = +k; if (i >= 0 && i < 24) hours[i] += +r.hourSeconds[k] || 0; } });
    var hourTotal = total(hours), peak = null;
    if (hourTotal > 0) for (var i = 0; i < 24; i++) {
      var w = hours[i] + hours[(i + 1) % 24] + hours[(i + 2) % 24];
      if (!peak || w > peak.seconds) peak = { from: i, to: (i + 3) % 24, seconds: w, share: w / hourTotal };
    }
    function span(days) { var s = 0; days.forEach(function (d) { s += byDay[d] || 0; }); return s; }
    function range(first, n) { var out = []; for (var j = 0; j < n; j++) out.push(addDays(first, j)); return out; }
    var daily = range(addDays(today, -13), 14).map(function (d) { return { day: d, seconds: byDay[d] || 0, used: d in byDay }; });
    var week0 = weekOf(today), weekly = [], monthly = [];
    for (var wk = 7; wk >= 0; wk--) {
      var start = addDays(week0, -7 * wk), days = range(start, 7);
      weekly.push({ day: start, seconds: span(days), used: days.some(function (d) { return d in byDay; }) });
    }
    for (var mo = 5; mo >= 0; mo--) {
      var ym = addMonths(today.slice(0, 7), -mo), inMonth = Object.keys(byDay).filter(function (d) { return d.slice(0, 7) === ym; });
      monthly.push({ month: ym, seconds: span(inMonth), used: inMonth.length > 0 });
    }
    function average(list) { var u = list.filter(function (x) { return x.used; }); return u.length ? total(u.map(function (x) { return x.seconds; })) / u.length : 0; }
    var where = addUp(recent, "seconds", screenName), screens = addUp(recent, "screens", screenName);
    var opened = {};
    screens.forEach(function (s) { opened[s[0]] = true; });
    var allTime = addUp(all, "seconds", screenName);
    return {
      need: NEED_DAYS, daysUsed: daysUsed, ready: daysUsed >= NEED_DAYS,
      hours: hourTotal > 0 ? hours : null, hourDays: Object.keys(hourDays).length, peak: peak,
      daily: daily, weekly: weekly, monthly: monthly,
      average: { day: average(daily), week: average(weekly), month: average(monthly) },
      // Which device the time was on, over each view's own span.
      platforms: { day: platformsOf(all.filter(function (r) { return r.day >= daily[0].day && r.day <= today; })),
        week: platformsOf(all.filter(function (r) { return r.day >= weekly[0].day && r.day <= today; })),
        month: platformsOf(all.filter(function (r) { return r.day.slice(0, 7) >= monthly[0].month && r.day <= today; })) },
      where: where, total30: total(where.map(function (x) { return x[1]; })),
      screens: screens, controls: addUp(recent, "controls", controlName),
      notOpened: MAIN_SCREENS.filter(function (n) { return !opened[n]; }),
      soFar: { seconds: total(allTime.map(function (x) { return x[1]; })), where: allTime,
        opens: total(addUp(all, "screens", same).map(function (x) { return x[1]; })),
        taps: total(addUp(all, "controls", same).map(function (x) { return x[1]; })) }
    };
  }
  var PLATFORMS = { iphone: "iPhone", ipad: "iPad", mac: "Mac", other: "Other" };
  function platformsOf(list) {
    var by = {};
    list.forEach(function (r) { var p = PLATFORMS[r.platform] || "Other"; by[p] = (by[p] || 0) + total(r.seconds); });
    return Object.keys(by).filter(function (k) { return by[k] > 0; }).map(function (k) { return [k, by[k]]; }).sort(function (a, b) { return b[1] - a[1]; });
  }

  return { flush: flush, send: send, forget: function (uid) { update(uid, function (days) { Object.keys(days).forEach(function (d) { delete days[d]; }); }); }, screenOf: screenOf, refresh: refresh, summary: summary };
})();
