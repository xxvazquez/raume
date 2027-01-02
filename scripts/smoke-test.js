// A small browser-level smoke test: loads the real index.html/app.js/vocabulary.js
// in jsdom and exercises the behaviours the static checks in validate-vocabulary.js
// can't see -- rendering, category-page navigation, search, view-mode accessible
// state, keyboard-operable toggles, and the print-selection class dance. Not a
// substitute for opening the page; a tripwire for the regressions a text diff
// wouldn't catch.
//
// Nothing here needs a network. What an account does (sync, the offline queue,
// two devices, backup) is checked in sync-test.js against an in-memory copy of
// Supabase; the live project itself needs a check by hand.
//
// Three areas, each a fresh page: reference (the tables, search, Options,
// Customise, Help), flashcards (guest mode, reviews, Dashboard,
// Kana, Settings, Help) and games (Puzzles and Games, their stats).
//   node scripts/smoke-test.js              all three, side by side
//   node scripts/smoke-test.js games        just one (or several) areas
//   node scripts/smoke-test.js --serial     all three in one page, in order
const path = require("path");
const { spawn } = require("child_process");
const fs = require("fs");
const { JSDOM, VirtualConsole, requestInterceptor } = require("jsdom");

const AREAS = ["reference", "flashcards", "games"];
const args = process.argv.slice(2);
const picked = args.filter(a => AREAS.includes(a));
const unknown = args.filter(a => a !== "--serial" && !AREAS.includes(a));
if (unknown.length) { console.error("Unknown area: " + unknown.join(", ") + " (areas: " + AREAS.join(", ") + ")"); process.exit(2); }
function want(area) { return !picked.length || picked.includes(area); }

// Practice's day runs 4am to 4am, but the checks seed their reviews, dues
// by calendar day, so a run between 11pm and 4am saw the two
// disagree and failed. Near midnight the whole run (and the areas it
// spawns, which inherit it) takes a zone where it's midday instead.
{
  const h = new Date().getHours();
  if (h >= 23 || h < 4) {
    const off = 12 - new Date().getUTCHours(); // -11..12, a whole-hour Etc zone
    process.env.TZ = "Etc/GMT" + (off >= 0 ? "-" + off : "+" + -off);
  }
}

// The page's Math.random draws from one seed, printed with the run, so a
// failure that depends on a shuffle (a sentence, a puzzle) reruns exactly:
// SMOKE_SEED=<seed> node scripts/smoke-test.js <area>. Each area draws its
// own seed unless one is given.
const SEED = /^\d+$/.test(process.env.SMOKE_SEED || "") ? +process.env.SMOKE_SEED % 4294967296 : Math.floor(Math.random() * 4294967296);
function seededRandom(seed) { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Leaves once everything printed is out: a bare process.exit cuts off what a
// pipe hasn't taken yet, which lost the failing check's name on GitHub.
function quit(code) { process.stdout.write("", () => process.stderr.write("", () => process.exit(code))); }

// No area named: run each in its own process at once, print each one's
// output whole (in order), and fail if any failed.
if (!picked.length && !args.includes("--serial")) {
  Promise.all(AREAS.map(area => new Promise(resolve => {
    const child = spawn(process.execPath, [__filename, area]);
    let out = "";
    child.stdout.on("data", d => { out += d; });
    child.stderr.on("data", d => { out += d; });
    child.on("close", code => resolve({ area, code, out }));
  }))).then(results => {
    results.forEach(r => process.stdout.write("\n=== " + r.area + " ===\n" + r.out));
    const failed = results.filter(r => r.code !== 0).map(r => r.area);
    console.log(failed.length ? "\nFailed: " + failed.join(", ") : "\nAll areas passed.");
    quit(failed.length ? 1 : 0);
  });
  return;
}

let failures = 0;
function check(label, cond, detail) {
  // A check given a function runs it -- several are written that way, and a
  // function is always truthy, so it used to pass without being called.
  if (typeof cond === "function") {
    try { cond = cond(); } catch (e) { console.error("  FAIL " + label + " (threw: " + e.message + ")"); failures++; return; }
  }
  if (cond) { console.log("  ok  " + label); }
  else { console.error("  FAIL " + label + (detail ? " -- " + detail : "")); failures++; }
}
// Flashcards' click handlers are `async function`s (they await a save/fetch
// before re-rendering) -- a plain .click() returns before that finishes, so
// asserting on the DOM right after can read a stale render. A real macrotask
// tick (not just a microtask) guarantees every pending render has landed.
function flush() { return new Promise((resolve) => setTimeout(resolve, 0)); }
// Playing a whole game waits out its "see what I got" pause after every
// answer (about a second, 10-15 times a game) -- real for a learner, dead
// time for a test that checks the game moves on, not how long it lingers.
// Inside fastGamePauses(window, ...) those pauses fire almost at once.
async function fastGamePauses(win, run) {
  const real = win.setTimeout;
  win.setTimeout = (fn, ms, ...rest) => real(fn, ms >= 300 && ms <= 5000 ? 5 : ms, ...rest);
  try { return await run(); } finally { win.setTimeout = real; }
}

// Stats' six word counts, read as I read them: each bar names its count
// ("Studied: 4 of 7"), so the checks follow what the screen says, not
// how it's built. `el` holds the bar with its name, figure and chevron.
const WORD_METRICS = ["Studied", "Mastered", "Still to learn", "Meaning", "English to romaji", "Read"];
function wordMetrics(panel) {
  const bars = [...panel.querySelectorAll('svg[role="img"][aria-label]')];
  return WORD_METRICS.map(name => {
    const bar = bars.find(b => b.getAttribute("aria-label").startsWith(name + ": "));
    const m = bar && /: (\d+) of (\d+)$/.exec(bar.getAttribute("aria-label"));
    return m ? { name, n: +m[1], of: +m[2], bar, el: bar.parentElement,
      text: bar.parentElement.textContent.replace(/,/g, "").replace(/\s+/g, " ") } : null;
  });
}
// A metric opens something when it's a button with a chevron by its name.
const opensList = m => m.el.matches("button") && [...m.el.querySelectorAll("svg")].some(s => s !== m.bar);

async function main() {
  console.log("Seed " + SEED + " (rerun: SMOKE_SEED=" + SEED + " node scripts/smoke-test.js " + (picked.length ? picked.join(" ") : "--serial") + ")");
  // The page runs on an http origin served straight from the repo, as GitHub
  // Pages serves it: on a file:// URL jsdom gives the page an opaque origin
  // where localStorage throws, which quietly turned every "is it saved?"
  // check into a skip. Anything the page fetches is read from disk; a file
  // that isn't there is a 404 and anything off-site is refused -- both are
  // recorded and fail the run at the end, as do uncaught page errors.
  const ORIGIN = "http://raume.test/";
  const root = path.resolve(".");
  const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
    ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".mp3": "audio/mpeg" };
  const pageProblems = [];
  const serveRepo = requestInterceptor(request => {
    const u = new URL(request.url);
    if (u.origin + "/" !== ORIGIN) { pageProblems.push("off-site request: " + request.url); return new Response("", { status: 404 }); }
    const file = path.join(root, decodeURIComponent(u.pathname));
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      pageProblems.push("missing resource: " + u.pathname);
      return new Response("", { status: 404 });
    }
    return new Response(fs.readFileSync(file), { headers: { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" } });
  });
  const virtualConsole = new VirtualConsole();
  virtualConsole.forwardTo(console, { jsdomErrors: "none" });
  let reloads = 0; // jsdom can't reload a page, and says so instead
  virtualConsole.on("jsdomError", e => e.type === "not-implemented" && /navigation to another Document/.test(e.message) ? reloads++ : pageProblems.push((e.type || "error") + ": " + (e.cause && e.cause.stack ? e.cause.stack.split("\n").slice(0, 3).join(" | ") : e.message)));
  const dom = new JSDOM(fs.readFileSync(path.resolve("index.html")), {
    url: ORIGIN + "index.html",
    contentType: "text/html",
    runScripts: "dangerously",
    resources: { interceptors: [serveRepo] },
    virtualConsole,
    pretendToBeVisual: true,
    // js/config.js holds whoever's real project credentials once they've
    // completed docs/supabase-setup.md -- this test needs the "not configured yet"
    // path to be reachable regardless of what's actually committed right now.
    // js/config.js only fills RaumeStudy.config in when it isn't already set
    // (its `|| ` guard), so seeding an empty one here before any script runs
    // wins without having to intercept the file load.
    beforeParse(window) {
      window.Math.random = seededRandom(SEED);
      // Every puzzle grid makes all its attempts, as on an idle machine, not
      // as many as ~150 ms allows: under load it made fewer, drew less from
      // the seed, and the rest of the run dealt differently.
      window.RaumeStudy = { config: { url: "", anonKey: "", gridEveryAttempt: true } };
      // jsdom has no Badging API: a stand-in that records what the app asks
      // for, so the app-icon badge (Settings › App) can be checked.
      window.__badgeCalls = [];
      // A device set to another language: raume's dates stay in English.
      Object.defineProperty(window.navigator, "language", { configurable: true, value: "pl-PL" });
      window.navigator.setAppBadge = n => { window.__badgeCalls.push(n); return Promise.resolve(); };
      window.navigator.clearAppBadge = () => { window.__badgeCalls.push(0); return Promise.resolve(); };
      // jsdom has no service workers: a stand-in already controlling the
      // page (an installed app), counting update checks and letting a test
      // fire controllerchange -- a new deploy taking over.
      const swListeners = {};
      window.__sw = { updates: 0, fire(type) { (swListeners[type] || []).forEach(f => f()); } };
      Object.defineProperty(window.navigator, "serviceWorker", { configurable: true, value: {
        controller: {},
        register: () => Promise.resolve({ update() { window.__sw.updates++; return Promise.resolve(); } }),
        getRegistration: () => Promise.resolve(undefined),
        addEventListener(type, f) { (swListeners[type] = swListeners[type] || []).push(f); }
      } });
    }
  });
  const { window } = dom;
  window.print = () => {}; // jsdom has no print engine
  window.scrollTo = () => {};
  window.scrollBy = () => {};
  window.HTMLElement.prototype.scrollIntoView = () => {};

  await new Promise((resolve, reject) => {
    window.addEventListener("load", resolve);
    setTimeout(() => reject(new Error("page did not finish loading (external scripts) within 5s")), 5000);
  });
  const document = window.document;
  // Kanji stroke order arrives just after the first paint, not with the page.
  await new Promise((resolve, reject) => {
    const t0 = Date.now();
    (function wait() {
      if (window.RaumeStudy.data.kanjiStrokes) return setTimeout(resolve, 0);
      if (Date.now() - t0 > 5000) return reject(new Error("kanji stroke order never loaded after first paint"));
      setTimeout(wait, 20);
    })();
  });

  // Helpers every area uses -- defined once here so an area can run alone.
  const allCssRules = (() => {
    const flat = [];
    const walk = list => { for (const r of list) { flat.push(r); if (r.cssRules) walk(r.cssRules); } };
    for (const ss of document.styleSheets) { try { walk(ss.cssRules); } catch (e) { /* cross-origin */ } }
    return flat;
  })();
  function readLocalStorage(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return undefined; } // undefined = inaccessible here, not "empty"
  }
  // Every "is it saved?" check below needs real storage; without it they'd
  // all have to pass vacuously, so stop instead.
  if (readLocalStorage("raume-flashcards-mode") === undefined) throw new Error("localStorage is not usable in this page -- the persistence checks can't run");
  // The page with no usable storage (a refused write, or a browser that
  // blocks it): every read and write throws while fn runs.
  const withoutStorage = fn => {
    const real = Object.getOwnPropertyDescriptor(window, "localStorage");
    const deny = () => { throw new window.DOMException("denied", "SecurityError"); };
    Object.defineProperty(window, "localStorage", { configurable: true, get: () => ({ getItem: deny, setItem: deny, removeItem: deny, clear: deny, key: deny, length: 0 }) });
    try { return fn(); } finally { if (real) Object.defineProperty(window, "localStorage", real); else delete window.localStorage; }
  };
  const fcOpenPushed = t => {
    const back = document.getElementById("fcBack");
    if (back) back.click();
    document.querySelector('#flashcardsPage .fc-titlebar-btn[data-tab="' + t + '"]').click();
  };
  // The Dashboard from anywhere in Practice (a screen can be two pushes
  // deep), and its Stats screen through the Stats row.
  const fcDashboard = () => {
    for (let i = 0; i < 2 && document.getElementById("fcBack"); i++) document.getElementById("fcBack").click();
    document.querySelector('.fc-tab[data-tab="dashboard"]').click();
  };
  const fcStats = () => { fcDashboard(); document.getElementById("fcDashStats").click(); };
  const kd = window.RaumeStudy.flashcards.kanaData;
  const kh = window.RaumeStudy.flashcards.kana.__testHooks;
  const gojuon = kd.itemsFor(["hira-gojuon"]);
  const gakkou = kd.itemsFor(["hira-sokuon"]).find(it => it.romaji === "gakkou");

  if (want("reference")) {
  console.log("Sentences break where a teacher would");
  (() => {
    const v = window.RaumeStudy.vocab;
    const phrases = row => {
      const html = v.phraseWrap(v.jpGroupedHtml(v.phraseSegments(row), { plain: true }));
      const box = document.createElement("div");
      box.innerHTML = html;
      box.querySelectorAll("rt, rp").forEach(n => n.remove());
      return [...box.childNodes].map(n => n.nodeName === "BR" ? "/" : n.nodeName === "WBR" ? "|" : n.textContent).join("");
    };
    const rows = window.RaumeStudy.data.vocabularyTables.flatMap(t => t.rows).filter(r => Array.isArray(r.tiles));
    const of = id => phrases(rows.find(r => r.id === id));
    check("a sentence breaks only between phrases: never before an ending, an auxiliary or after この / もう; a new utterance on its own line",
      of("v1152") === "高い！/もう少し|安いの、|ある？"
      && rows.some(r => phrases(r) === "大学で|日本語を|勉強しています。")
      && rows.some(r => phrases(r) === "もう少し|ゆっくり|話してください。")
      && rows.some(r => phrases(r) === "すみません、|このかばんは|いくらですか。"));
    // 22px on a 375px phone beside the speaker column holds 13 characters:
    // a phrase longer than 12 would overflow the line, since it never breaks.
    const long = rows.map(phrases).filter(p => p.split(/[|/]/).some(x => x.length > 12));
    check("every sentence's phrases fit a phone line (12 characters at most) -- " + (long[0] || "all fit"), long.length === 0);
  })();
  console.log("Tables build their rows on open");
  (() => {
    const v = window.RaumeStudy.vocab, input = document.getElementById("tableSearch");
    const secs = () => [...document.querySelectorAll("#vocabulary .table-section")];
    const search = q => { input.value = q; input.dispatchEvent(new window.Event("input")); };
    check("at load no table has rows yet -- each is built on its first open (every row up front was ~40k elements)",
      secs().length === 69 && !document.querySelector("#vocabulary tbody tr") && secs().every(s => s.classList.contains("rows-pending")));
    check("a search works from the data: it finds the word and builds only the tables it shows", (() => {
      search("taberu");
      const shown = secs().filter(s => !s.classList.contains("search-hidden"));
      const built = secs().filter(s => !s.classList.contains("rows-pending"));
      const hit = document.querySelector('#vocabulary tr[data-vocab-id="v0139"]:not(.search-hidden)');
      const ok = shown.length > 0 && built.length === shown.length && shown.every(s => built.includes(s))
        && !!hit && !!hit.querySelector(".search-hit") && /^\d+ matching rows? · \d+ tables?$/.test(document.getElementById("searchCount").textContent);
      search("");
      return ok;
    })());
    check("a search that finds nothing shows iOS's empty state (No Results for “zzqxv” and what to try), not \"0 matching rows · 0 tables\"; clearing it goes", (() => {
      const empty = document.getElementById("searchEmpty");
      const before = empty.hidden;
      search("zzqxv");
      const ok = before && !empty.hidden && document.getElementById("searchEmptyTitle").textContent === "No Results for “zzqxv”"
        && /romaji, kana or kanji/.test(empty.textContent) && document.getElementById("searchCount").textContent === "";
      search("");
      return ok && empty.hidden;
    })());
    check("Options › JLPT level marks a table with none of that level empty from its data, built or not", (() => {
      document.body.dataset.jlptFilter = "4";
      v.markLevelEmpty();
      const ok = secs().every(s => s.classList.contains("level-empty") === !v.tableRows(s.dataset.table).some(r => v.jlptLevel(r) === 4));
      return ok;
    })());
    const fresh = secs().find(s => s.classList.contains("rows-pending") && s.dataset.section === "vocabulary" && !s.classList.contains("level-empty"));
    const word = v.tableRows(fresh.dataset.table).find(r => r.id && r.type !== "kanji");
    window.RaumeStudy.knownKanji.setKnown(word.id, true);
    document.body.classList.add("hide-english");
    fresh.querySelector(".section-toggle").click();
    const rows = [...fresh.querySelectorAll("tbody tr")];
    check("opening a table builds its rows in order, already carrying the level filter, the known wash and hidden-column state",
      !fresh.classList.contains("rows-pending") && !fresh.classList.contains("collapsed")
      && rows.length === v.tableRows(fresh.dataset.table).length
      && rows.every((r, i) => r.dataset.vocabId === (v.tableRows(fresh.dataset.table)[i].id || "") && Number(r.dataset.originalIndex) === i)
      && rows.every(r => r.classList.contains("level-out") === (r.dataset.jlpt !== "4"))
      && fresh.querySelector('tr[data-vocab-id="' + word.id + '"]').classList.contains("known-row")
      && rows.every(r => r.cells[1].getAttribute("aria-hidden") === "true"));
    fresh.querySelector(".section-toggle").click();
    window.RaumeStudy.knownKanji.setKnown(word.id, false);
    document.body.classList.remove("hide-english");
    v.applyColVisibility();
    delete document.body.dataset.jlptFilter;
    v.markLevelEmpty();
    check("...and closing it keeps them: a table is built once", fresh.querySelectorAll("tbody tr").length === rows.length && !document.querySelector("#vocabulary .level-out, #vocabulary .level-empty"));
    check("printing builds what it prints", (() => {
      const pending = secs().find(s => s.classList.contains("rows-pending"));
      pending.querySelector(".print-one").click();
      window.dispatchEvent(new window.Event("afterprint"));
      return !pending.classList.contains("rows-pending") && pending.querySelectorAll("tbody tr[data-vocab-id]").length === v.tableRows(pending.dataset.table).length;
    })());
    // Everything below reads rows across every table.
    v.buildAllRows();
  })();
  check("table rows draw their icons as one masked <i> each, never an inline <svg> (half the page's elements were row SVGs)", (() => {
    const rows = document.querySelectorAll("#vocabulary tbody tr[data-vocab-id]");
    const ic = document.querySelectorAll("#vocabulary tbody .ic");
    const btn = document.querySelector("#vocabulary tbody .row-info-btn");
    return rows.length > 1000 && !document.querySelector("#vocabulary tbody svg") && ic.length > rows.length
      && !!btn && btn.querySelectorAll(".ic").length === 1;
  })());
  console.log("Global pull-to-refresh (touch)");
  (() => {
    function touch(type, y, opts) {
      opts = opts || {};
      const target = opts.target || document;
      const e = new window.Event(type, { bubbles: true, cancelable: true });
      e.touches = y == null ? [] : [{ clientY: y }];
      target.dispatchEvent(e);
      return e;
    }
    check("starts with no bar in the DOM -- it's created on first use, not eagerly", !document.querySelector(".pull-refresh"));
    touch("touchstart", 0);
    const tapDrift = touch("touchmove", 5); // a plain tap's incidental jitter, well under TAP_TOLERANCE
    check("a few px of drift (an ordinary tap) doesn't claim the gesture -- no bar, default not prevented, so the tap's own click still fires", !document.querySelector(".pull-refresh") && !tapDrift.defaultPrevented);
    touch("touchend", null);
    check("a gesture starting on a tappable control (the romaji reveal word) is never tracked at all -- even a big drift doesn't claim it, so the control's own tap always gets through", (() => {
      const jpword = document.querySelector(".jpword[data-romaji]");
      touch("touchstart", 0, { target: jpword });
      const bigDrift = touch("touchmove", 30, { target: jpword });
      touch("touchend", null, { target: jpword });
      return !!jpword && !document.querySelector(".pull-refresh") && !bigDrift.defaultPrevented;
    })());
    // A pull that starts inside something owning its own drag -- an open
    // sheet (fixed), the writing pad (touch-action: none), a nested
    // scroller that overflows -- belongs to that, never to the page. The
    // probes are removed straight after, so the no-[style] check below holds.
    [["an open sheet (a fixed overlay)", el => { el.style.position = "fixed"; }],
     ["the writing pad (touch-action: none)", el => { el.style.touchAction = "none"; }],
     ["a nested scroller that overflows", el => {
       el.style.overflowY = "auto";
       Object.defineProperty(el, "scrollHeight", { value: 500 });
       Object.defineProperty(el, "clientHeight", { value: 100 });
     }]].forEach(([what, setUp]) => {
      const host = document.createElement("div"), inner = document.createElement("span");
      setUp(host);
      host.appendChild(inner);
      document.body.appendChild(host);
      touch("touchstart", 0, { target: inner });
      const pull = touch("touchmove", 90, { target: inner });
      touch("touchend", null, { target: inner });
      host.remove();
      check("a pull starting inside " + what + " is left alone -- no bar, default not prevented", !document.querySelector(".pull-refresh") && !pull.defaultPrevented);
    });
    touch("touchstart", 0);
    touch("touchmove", 20);
    check("a small pull shows the bar in its neutral 'pulling' state", (() => {
      const bar = document.querySelector(".pull-refresh");
      return !!bar && bar.classList.contains("pull-refresh-pulling") && /pull to refresh/i.test(bar.textContent);
    })());
    touch("touchend", null);
    check("releasing before the threshold just snaps back, no refresh triggered", (() => {
      const bar = document.querySelector(".pull-refresh");
      return bar.className === "pull-refresh" && bar.textContent === "";
    })());
    touch("touchstart", 0);
    touch("touchmove", 80);
    touch("touchcancel", null);
    check("a pull the system cancels (touchcancel) snaps back, no refresh triggered", (() => {
      const bar = document.querySelector(".pull-refresh");
      return bar.className === "pull-refresh" && bar.textContent === "";
    })());
    touch("touchstart", 0);
    touch("touchmove", 80);
    check("pulling past the threshold switches it to 'ready to release'", (() => {
      const bar = document.querySelector(".pull-refresh");
      return bar.classList.contains("pull-refresh-ready") && /release to refresh/i.test(bar.textContent);
    })());
    const moveEvt = touch("touchmove", 80);
    check("once past threshold, the gesture is taken over (default prevented) so the page doesn't also scroll/bounce", moveEvt.defaultPrevented);
    // Cancel by dragging back up rather than releasing -- releasing while
    // "ready" would trigger the actual refresh, which the next check isn't
    // testing for and would then be blocked by (a refresh in flight ignores
    // new gestures, see js/pull-refresh.js onTouchStart).
    touch("touchmove", 0);
    touch("touchend", null);
    check("scrolled away from the top, a fresh downward drag does nothing at all", (() => {
      Object.defineProperty(window, "scrollY", { configurable: true, value: 50 });
      touch("touchstart", 0);
      touch("touchmove", 90);
      const idle = document.querySelector(".pull-refresh").className === "pull-refresh";
      Object.defineProperty(window, "scrollY", { configurable: true, value: 0 });
      touch("touchend", null);
      return idle;
    })());
    // Releasing while "ready" schedules a real window.location.reload()
    // after HOLD_MS (see js/pull-refresh.js runRefresh()) -- jsdom's
    // `resources: "usable"` makes that an actual, slow reparse-the-whole-
    // page navigation, and unlike most browser APIs jsdom's Location.reload
    // isn't writable/configurable, so it can't be stubbed out the normal
    // way. Swallowing window.setTimeout for just this one synchronous
    // dispatch -- the only thing runRefresh() schedules -- stops that timer
    // from ever being registered, without needing to touch reload() itself
    // or leave a real 500ms-plus-navigation delay sitting in this file's
    // way.
    const realSetTimeout = window.setTimeout;
    window.setTimeout = () => 0;
    touch("touchstart", 0);
    touch("touchmove", 80);
    touch("touchend", null);
    window.setTimeout = realSetTimeout;
    check("releasing while ready starts the refresh (busy, spinning)", (() => {
      const bar = document.querySelector(".pull-refresh");
      return bar.classList.contains("pull-refresh-busy") && /refreshing/i.test(bar.textContent);
    })());
    check("a new gesture is ignored while a refresh is still in flight", (() => {
      touch("touchstart", 0);
      touch("touchmove", 20);
      const bar = document.querySelector(".pull-refresh");
      return bar.classList.contains("pull-refresh-busy"); // unchanged, not "pulling"
    })());
    // pull-refresh's own state stays "busy" for the rest of this process
    // (its one timer was swallowed above, so nothing will ever move it to
    // idle) -- harmless, since nothing else in this file simulates a touch
    // gesture or queries .pull-refresh again.
  })();

  console.log("Rendering");
  const sections = document.querySelectorAll(".table-section");
  // The counts themselves are pinned by the validator; here every table and
  // row in the data renders.
  const dataTables = window.RaumeStudy.data.vocabularyTables;
  check("renders a section per table (" + dataTables.length + ")", sections.length === dataTables.length);
  const totalRows = document.querySelectorAll(".vocab tbody tr[data-vocab-id]").length;
  check("renders every vocabulary row (" + totalRows + ")", totalRows === dataTables.reduce((n, t) => n + t.rows.length, 0));
  check("a verb's panel data lists its polite and plain forms and て-form, worked out by group (行った, 泳いで, 来(こ)ない, ある → ない, いらっしゃらない)", (() => {
    const forms = id => JSON.parse(document.querySelector('tr[data-vocab-id="' + id + '"] .verb-forms-note')?.dataset.forms || "[]").map(f => f[0]);
    const iku = forms("v0141"), oyogu = forms("v0155"), kuru = forms("v0135"), taberu = forms("v0139");
    const aru = forms(window.RaumeStudy.data.vocabularyTables.flatMap(t => t.rows).find(r => r.type === "verb-pair" && r.forms[0].romaji === "aru").id);
    return iku.join() === "行きません,行きました,行きませんでした,行かない,行った,行かなかった,行って" && oyogu[6] === "泳いで" && oyogu[4] === "泳いだ"
      && kuru[6] === "来(き)て" && kuru[0] === "来(き)ません" && kuru[3] === "来(こ)ない" && kuru[4] === "来(き)た"
      && taberu.slice(3).join() === "食べない,食べた,食べなかった,食べて" && aru.slice(3, 6).join() === "ない,あった,なかった"
      && forms("v2605").join() === "いらっしゃいません,いらっしゃいました,いらっしゃいませんでした,いらっしゃらない,いらっしゃった,いらっしゃらなかった,いらっしゃって";
  })());
  check("a verb's panel sets its forms polite beside plain, a tense a row, from あります / ある down to the て-form, each form on one line with its furigana", (() => {
    const row = document.querySelector('tr[data-vocab-id="v0135"]');
    row.querySelector(".row-info-btn").click();
    const grid = document.querySelector(".word-panel .wp-forms");
    const rows = grid ? [...grid.querySelectorAll("tbody tr")].map(r => [...r.querySelectorAll("td")].map(td => (td.querySelector("rb") || {}).textContent + "|" + (td.querySelector("rt") || {}).textContent)) : [];
    const nowrap = allCssRules.some(r => r.selectorText === ".wp-form" && r.style.whiteSpace === "nowrap");
    document.body.click();
    return rows.length === 5 && rows[0].join() === "来|き,来|く" && rows[1].join() === "来|き,来|こ" && rows[4].length === 1 && nowrap;
  })());
  check("a sequence table keeps its teaching order, not A-Z by English (one, two ... ten; おととい before きのう)", (() => {
    const english = title => {
      const s = [...sections].find(x => x.querySelector(".section-title-text")?.textContent === title);
      return s ? [...s.querySelectorAll(".vocab tbody tr")].map(r => r.querySelector(".meaning-text")?.firstChild?.textContent.trim()) : [];
    };
    const counting = english("Counting Things"), days = english("Today, Yesterday & Tomorrow");
    return counting.indexOf("one") !== -1 && counting.indexOf("one") < counting.indexOf("two") && counting.indexOf("two") < counting.indexOf("eight")
      && days.indexOf("day before yesterday") < days.indexOf("yesterday") && days.indexOf("yesterday") < days.indexOf("today");
  })());
  check("a closed kanji table is closed: its grid's display never outranks .collapsed", allCssRules.some(r =>
    r.selectorText === "body:not(.is-searching) .table-section.collapsed .vocab.vocab-kanji" && r.style.display === "none"));
  check("shape views are off: every Vocabulary table opens as its plain list -- no view switch, no shape cell, no drawing in a row", (() => {
    sections.forEach(s => window.RaumeStudy.vocab.ensureRows(s));
    const vocabEl = document.getElementById("vocabulary");
    return !vocabEl.querySelector(".view-seg, .view-shape, td.shape-cell, .tp-pic, .opp-pic, .mon-pic")
      && [...sections].some(s => s.querySelector(".section-title-text")?.textContent === "Days of the Month" && s.querySelectorAll("tbody tr[data-vocab-id]").length >= 31);
  })());
  check("Verbs list group by group -- u-verbs, ru-verbs, irregular verbs, each A-Z under a header row; the English header sorts the whole table (headers hidden), and a third tap brings the groups back", (() => {
    const s = [...sections].find(x => x.querySelector(".section-title-text")?.textContent === "Verbs");
    if (!s) return false;
    window.RaumeStudy.vocab.ensureRows(s);
    const table = s.querySelector("table"), tbody = table.querySelector("tbody");
    const heads = () => [...tbody.querySelectorAll("tr.row-group-head")].filter(h => window.getComputedStyle(h).display !== "none").map(h => h.textContent);
    const firstId = () => tbody.querySelector("tr[data-vocab-id]").dataset.vocabId;
    // The first u-verb A-Z by English, from the data -- a meaning edit can move it.
    const english = id => window.RaumeStudy.data.vocabularyTables.flatMap(t => t.rows).find(r => r.id === id).english;
    const godan = window.RaumeStudy.vocab.tableRows(s.dataset.table).filter(r => r.verbClass === "godan");
    const lead = godan[0].id;
    const grouped = heads().join() === "u-verbs,ru-verbs,Irregular verbs" && !s.querySelector(".sort-button.active")
      && tbody.rows[0].matches(".row-group-head") && tbody.querySelector("tr.row-group-head:nth-child(1) + tr").dataset.vocabId === lead
      && godan.every((r, i) => !i || window.RaumeStudy.vocab.compareCellText(english(godan[i - 1].id), r.english, "asc") <= 0);
    const sort = s.querySelector('.sort-button[data-sort-col="1"]');
    sort.click();
    // Sorted, the groups mix: the order is no longer the grouped one.
    const ids = () => [...tbody.querySelectorAll("tr[data-vocab-id]")].map(r => r.dataset.vocabId).join();
    const asc = heads().length === 0 && sort.dataset.sortDir === "asc" && ids() !== window.RaumeStudy.vocab.tableRows(s.dataset.table).map(r => r.id).join();
    sort.click();
    sort.click();
    const back = heads().join() === "u-verbs,ru-verbs,Irregular verbs" && !sort.classList.contains("active") && firstId() === lead;
    return grouped && asc && back;
  })());
  check("every Vocabulary category lists its tables A-Z by title", (() => {
    const titles = cat => [...document.querySelectorAll('#vocabulary .table-section[data-category="' + cat + '"]')].map(s => s.querySelector(".section-title").textContent.trim());
    return ["Time & Calendar", "Numbers & Counting", "People & Daily Life", "Food & Kitchen"].every(cat => {
      const t = titles(cat);
      return t.length > 1 && t.join() === t.slice().sort((a, b) => a.localeCompare(b)).join();
    });
  })());
  check("the Kanji section: the N5 kanji in 7 themed tables, themes in teaching order (Numbers & Money first, not A-Z), kanji in authored order (一 first), each a tile -- the bare character over its on readings and then its kun readings, each on its own line, its first meaning under them (間 reads between, not between, interval), the full meaning kept for search and the sheet", (() => {
    const kanjiSecs = [...document.querySelectorAll('#vocabulary .table-section[data-category="N5 Kanji"]')];
    const rows = kanjiSecs.flatMap(s => [...s.querySelectorAll("tbody tr")]);
    const yama = rows.find(r => r.querySelector(".kanji-char").textContent === "山");
    const miru = rows.find(r => r.querySelector(".kanji-char").textContent === "見");
    return kanjiSecs.length === 7 && kanjiSecs.every(s => s.dataset.section === "kanji") && rows.length === window.RaumeStudy.data.vocabularyTables.filter(t => t.category === "N5 Kanji").reduce((n, t) => n + t.rows.length, 0)
      && kanjiSecs.map(s => s.querySelector(".section-title-text").textContent).join(",") === "Numbers & Money,Days & Time,People & Body,Places & Directions,Nature & Things,Verb Kanji,Adjective Kanji"
      && kanjiSecs[0].querySelector("tbody tr .kanji-char").textContent === "一"
      && rows.every(r => r.classList.contains("kanji-tile") && r.tabIndex === 0 && !r.cells[0].querySelector("ruby") && r.cells[0].querySelector(".kanji-readings.furigana"))
      && yama.querySelector(".kanji-on").textContent === "サン" && yama.querySelector(".kanji-kun").textContent === "やま"
      && rows.find(r => r.querySelector(".kanji-char").textContent === "九").querySelector(".kanji-on").textContent === "キュウ・ク"
      && yama.querySelector(".jpword").dataset.romaji === "yama / san"
      && miru.querySelector(".kanji-okuri").textContent === "る" && yama.cells[1].querySelector(".meaning-text").textContent === "mountain"
      && yama.querySelector(".kanji-gloss").textContent === "mountain"
      && rows.find(r => r.querySelector(".kanji-char").textContent === "間").querySelector(".kanji-gloss").textContent === "between"
      && rows.every(r => r.querySelector(".kanji-gloss").textContent.length > 0);
  })());
  check("a sheet opened over another (a confirm over a picker) is the only one Escape closes", (() => {
    const sh = window.RaumeStudy.shared;
    const under = sh.openSheet({ className: "smoke-under", html: "<p>under</p>" });
    const over = sh.openSheet({ className: "smoke-over", html: "<p>over</p>" });
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    const ok = !document.querySelector(".smoke-over") && !!document.querySelector(".smoke-under");
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    const both = !document.querySelector(".smoke-under");
    over.close(); under.close();
    return ok && both;
  })());
  check("tapping a kanji tile opens its sheet -- readings, strokes and radical, an example with furigana, the reader's words that use it folded away (not repeating the example), Add to flashcards -- and Escape closes it, back on the tile", (() => {
    const sheet = document.getElementById("kanjiSheet"), scrim = document.getElementById("kanjiScrim");
    const tile = [...document.querySelectorAll("#vocabulary .vocab-kanji tr.kanji-tile")].find(r => r.querySelector(".kanji-char").textContent === "新");
    // A tile is tapped where it shows: its table open on the Kanji page (a
    // hidden one can't take focus back).
    const sec = tile.closest(".table-section"), secWas = sec.className;
    sec.classList.remove("collapsed", "page-hidden");
    const closedAtStart = sheet.hidden && scrim.hidden;
    tile.querySelector(".kanji-char").click();
    const opened = !sheet.hidden && !scrim.hidden && sheet.querySelector(".ks-char").textContent === "新"
      && sheet.querySelector(".ks-meaning").textContent === "new" && /シン/.test(sheet.textContent) && /あたらしい/.test(sheet.textContent)
      && [...sheet.querySelectorAll(".ks-mono ruby")].map(r => r.textContent).join("|") === "新しん|幹かん|線せん" && sheet.querySelectorAll(".ks-words .ks-example").length >= 1 && !sheet.querySelector(".ks-words").open
      && /Strokes13/.test(sheet.textContent.replace(/\s/g, "")) && /斤おのづくり/.test(sheet.textContent.replace(/\s/g, ""))
      && [...sheet.querySelectorAll(".ks-words .ks-example-en")].some(e => e.textContent === "new")
      && ![...sheet.querySelectorAll(".ks-words .ks-example-jp")].some(e => e.textContent.includes("新幹線"))
      && !sheet.querySelector(".ks-add, .fc-toggle-btn")
      && document.activeElement === sheet.querySelector(".ks-close");
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    const focusBack = document.activeElement === tile;
    sec.className = secWas;
    return closedAtStart && opened && sheet.hidden && scrim.hidden && sheet.innerHTML === "" && focusBack;
  })());
  check("readings are one row each, Contacts-style -- the kind over the kana, its romaji beside it in the row's own spelling, a speaker that plays it as hiragana -- and tapping the row plays it too", (() => {
    const sheet = document.getElementById("kanjiSheet");
    [...document.querySelectorAll("#vocabulary .vocab-kanji tr.kanji-tile")].find(r => r.querySelector(".kanji-char").textContent === "九").click();
    const rows = [...sheet.querySelectorAll(".ks-reading")];
    const shape = rows.map(r => r.querySelector(".ks-reading-kind").textContent + ":" + r.querySelector(".ks-reading-kana").textContent + ":" + r.querySelector(".ks-reading-ro").textContent).join(",")
      === "on’yomi:キュウ:kyū,on’yomi:ク:ku,kun’yomi:ここのつ:kokonotsu";
    const btns = rows.map(r => r.querySelector(".jp-speak-btn"));
    const keyed = btns.map(b => b.dataset.jpSpeak).join(",") === "きゅう,く,ここのつ" && btns[0].getAttribute("aria-label") === "Play キュウ";
    const noRomajiRow = ![...sheet.querySelectorAll(".ks-label")].some(l => l.textContent === "Romaji");
    const speech = window.RaumeStudy.shared.speech, said = [], orig = speech.speak;
    speech.speak = t => said.push(t);
    document.body.classList.add("ja-voice-ready");
    rows[2].querySelector(".ks-reading-kana").click();
    speech.speak = orig;
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    return shape && keyed && noRomajiRow && said.join() === "ここのつ";
  })());
  check("each card has one ⓘ, on its header (Readings, Writing) -- no row ⓘs -- opening its explainer as a Help list, every kanji in it with furigana; a sorting-only radical says so under its own row; tapping elsewhere or Escape closes it, Escape again closes the sheet", (() => {
    const sheet = document.getElementById("kanjiSheet");
    const tile = [...document.querySelectorAll("#vocabulary .vocab-kanji tr.kanji-tile")].find(r => r.querySelector(".kanji-char").textContent === "九");
    tile.click();
    const infos = [...sheet.querySelectorAll(".ks-info")];
    const writing = sheet.querySelector('.ks-info[data-help="writing"]');
    writing.click();
    const pop = document.querySelector(".kanji-help-pop");
    const opened = infos.map(b => b.dataset.help).join(",") === "readings,writing" && infos.every(b => b.closest(".ks-group-head"))
      && !sheet.querySelector(".ks-row .ks-info") && !!pop
      && !pop.querySelector(".kh-title") && pop.querySelectorAll(".kh-term").length === 2
      && [...pop.querySelectorAll(".kh-term dt")].map(d => d.textContent.split(" ·")[0]).join() === "Strokes,Radical"
      && writing.getAttribute("aria-expanded") === "true"
      && /Just for sorting/.test(sheet.querySelector(".ks-row-sub .ks-sub").textContent);
    const allRuby = infos.every(b => {
      b.click();
      const p = document.querySelector(".kanji-help-pop");
      const bare = p.cloneNode(true);
      bare.querySelectorAll("ruby").forEach(r => r.remove());
      return !/[一-龯]/.test(bare.textContent);
    });
    sheet.querySelector(".ks-meaning").click();
    const tappedAway = !document.querySelector(".kanji-help-pop");
    writing.click();
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    const escPop = !document.querySelector(".kanji-help-pop") && !sheet.hidden;
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    return opened && allRuby && tappedAway && escPop && sheet.hidden;
  })());
  check("kanji stroke order is off the launch path: index.html only preloads it, and it runs after the first paint", (() => {
    const html = fs.readFileSync(path.resolve("index.html"), "utf8");
    return !/<script[^>]+kanji-strokes/.test(html) && /<link rel="preload" as="script" id="kanjiStrokesSrc"/.test(html)
      && document.querySelectorAll('script[src*="kanji-strokes"]').length === 1 && !!window.RaumeStudy.data.kanjiStrokes["休"];
  })());
  check("the N4 kanji: 10 themed tables under their own N4 Kanji header, after N5's, each row level 4, none an N5 kanji again", (() => {
    const n4 = [...document.querySelectorAll('#vocabulary .table-section[data-category="N4 Kanji"]')];
    const heads = [...document.querySelectorAll('#vocabulary .cat-heading[data-section="kanji"]')].map(h => h.dataset.category);
    const data = window.RaumeStudy.data.vocabularyTables.filter(t => t.category === "N4 Kanji").flatMap(t => t.rows);
    const n5 = new Set(window.RaumeStudy.data.vocabularyTables.filter(t => t.category === "N5 Kanji").flatMap(t => t.rows.map(r => r.jp[0].kanji)));
    return n4.length === 10 && n4.every(s => s.dataset.section === "kanji") && n4.reduce((n, sec) => n + sec.querySelectorAll("tbody tr").length, 0) === data.length
      && heads.join() === "N5 Kanji,N4 Kanji" && data.every(r => r.type === "kanji" && r.jlpt === 4 && !n5.has(r.jp[0].kanji));
  })());
  check("every kanji has its KanjiVG stroke order, as many strokes as its row says; the sheet draws them in order -- faint outline, numbered strokes -- Play starts over, and Help credits KanjiVG and its licence", (() => {
    const S = window.RaumeStudy.data.kanjiStrokes;
    const rows = window.RaumeStudy.data.vocabularyTables.filter(t => t.tableClass === "vocab-kanji").flatMap(t => t.rows);
    const allData = rows.every(r => S[r.jp[0].kanji] && S[r.jp[0].kanji].p.length === r.strokes && S[r.jp[0].kanji].n.length === r.strokes);
    const sheet = document.getElementById("kanjiSheet");
    [...document.querySelectorAll("#vocabulary .vocab-kanji tr.kanji-tile")].find(r => r.querySelector(".kanji-char").textContent === "休").click();
    const svg = sheet.querySelector(".ks-so .so-svg");
    const strokes = svg ? [...svg.querySelectorAll(".so-strokes path")] : [];
    const drawn = strokes.length === 6 && strokes.every((p, i) => p.getAttribute("pathLength") === "1" && p.classList.contains("so-" + (i + 1)))
      && svg.querySelectorAll(".so-guide path").length === 6 && [...svg.querySelectorAll(".so-nums text")].map(t => t.textContent).join("") === "123456"
      && !sheet.querySelector(".ks-credit") && /Ulrich Apel \(KanjiVG\)/.test(document.getElementById("helpPage").textContent)
      && ["http://kanjivg.tagaini.net", "http://creativecommons.org/licenses/by-sa/3.0/"].every(u => document.querySelector('#helpPage a[href="' + u + '"]'));
    sheet.querySelector(".ks-replay").click();
    const replayed = sheet.querySelector(".ks-so .so-svg") !== svg && sheet.querySelectorAll(".ks-so .so-svg").length === 1;
    window.RaumeStudy.vocab.closeKanjiSheet();
    // Reduce Motion leaves the drawing alone, or Play would show nothing.
    const still = allCssRules.filter(r => r.media && /prefers-reduced-motion:\s*reduce/.test(r.media.mediaText)).flatMap(r => [...r.cssRules]);
    const keepsDrawing = still.some(x => /:not\(\.so-s, \.so-n, \.kw-hint-stroke\)/.test(x.selectorText)) && !still.some(x => /\.so-(strokes|nums)/.test(x.selectorText));
    return allData && drawn && replayed && keepsDrawing;
  })());
  check("Write it judges strokes: every kanji's own KanjiVG strokes pass; a reversed stroke, a stroke in the wrong place and the right shape out of order fail", (() => {
    const kw = window.RaumeStudy.kanjiWrite, S = window.RaumeStudy.data.kanjiStrokes;
    const own = Object.keys(S).every(ch => S[ch].p.every(d => kw.judge(kw.parsePath(d), d).ok));
    const one = kw.parsePath(S["一"].p[0]);
    const reversed = !kw.judge(one.slice().reverse(), S["一"].p[0]).ok;
    const moved = !kw.judge(one.map(q => [q[0], q[1] - 35]), S["一"].p[0]).ok;
    const outOfOrder = !kw.judge(kw.parsePath(S["三"].p[2]), S["三"].p[0]).ok; // 三's bottom stroke drawn first
    return own && reversed && moved && outOfOrder;
  })());
  check("‹ / › in a kanji's sheet step through its table in order (counted, stopping at the ends), as do ← / → and a sideways swipe", (() => {
    const sheet = document.getElementById("kanjiSheet"), ch = () => sheet.querySelector(".ks-char").textContent;
    [...document.querySelectorAll("#vocabulary .vocab-kanji tr.kanji-tile")].find(r => r.querySelector(".kanji-char").textContent === "二").click();
    const counted = /2 of \d+/.test(sheet.querySelector(".ks-pos").textContent);
    sheet.querySelector('.ks-step[data-step="1"]').click();
    const next = ch() === "三";
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    const first = ch() === "一" && sheet.querySelector('.ks-step[data-step="-1"]').disabled;
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    const stays = ch() === "一";
    const el = sheet.querySelector(".ks-meaning"), touch = (type, x, y) => {
      const e = new window.Event(type, { bubbles: true });
      e[type === "touchend" ? "changedTouches" : "touches"] = [{ clientX: x, clientY: y }];
      el.dispatchEvent(e);
    };
    touch("touchstart", 300, 200); touch("touchend", 200, 210);
    const swiped = ch() === "二";
    window.RaumeStudy.vocab.closeKanjiSheet();
    return counted && next && first && stays && swiped;
  })());
  check("Write it opens a pad from the kanji sheet, counts strokes and misses, finishes, and Back returns to the sheet", (() => {
    const kw = window.RaumeStudy.kanjiWrite, S = window.RaumeStudy.data.kanjiStrokes;
    const sheet = document.getElementById("kanjiSheet");
    [...document.querySelectorAll("#vocabulary .vocab-kanji tr.kanji-tile")].find(r => r.querySelector(".kanji-char").textContent === "三").click();
    sheet.querySelector(".ks-write").click();
    const opened = !!sheet.querySelector(".kw-pad") && /Stroke 1 of 3/.test(sheet.querySelector(".kw-status").textContent)
      && sheet.querySelector(".kw-pad").classList.contains("kw-outline");
    kw.submit(kw.parsePath(S["三"].p[2])); // wrong stroke first
    const missed = /1 miss/.test(sheet.querySelector(".kw-status").textContent);
    S["三"].p.forEach(d => kw.submit(kw.parsePath(d)));
    const fin = sheet.querySelector(".kw-finish");
    const finished = !!fin && /3 \/ 3 strokes/.test(fin.textContent) && /1 miss/.test(fin.textContent)
      && sheet.querySelectorAll(".kw-done .kw-stroke").length === 3 && !!sheet.querySelector(".kw-next");
    sheet.querySelector(".kw-back").click();
    const back = !!sheet.querySelector(".ks-write") && !sheet.querySelector(".kw-pad");
    window.RaumeStudy.vocab.closeKanjiSheet();
    return opened && missed && finished && back && !kw.isOpen();
  })());
  check("a kanji's sheet lists the other kanji (N5, then N4) with its radical as tiles, each with its reading (none for a sorting-only radical or a hidden table), and a tile opens that kanji", (() => {
    const sheet = document.getElementById("kanjiSheet");
    const tileOf = ch => [...document.querySelectorAll("#vocabulary .vocab-kanji tr.kanji-tile")].find(r => r.querySelector(".kanji-char").textContent === ch);
    const chars = () => [...sheet.querySelectorAll(".ks-rel-tile .ks-rel-char ruby")].map(c => c.firstChild.textContent).join("");
    tileOf("話").click();
    const listed = chars() === "語言読試計" && [...sheet.querySelectorAll(".ks-rel-char rt.furigana")].every(rt => rt.textContent);
    const rel = [...sheet.querySelectorAll(".ks-rel-tile")].find(b => b.textContent.startsWith("語"));
    const sec = document.querySelector('#vocabulary .table-section[data-table="' + rel.dataset.relTable + '"]');
    rel.click();
    const opened = sheet.querySelector(".ks-char").textContent === "語" && !sheet.hidden;
    window.RaumeStudy.vocab.closeKanjiSheet();
    tileOf("五").click();
    const sortOnly = !sheet.querySelector(".ks-rel");
    window.RaumeStudy.vocab.closeKanjiSheet();
    sec.classList.add("user-hidden");
    tileOf("話").click();
    const hidden = chars() === "言読試計";
    window.RaumeStudy.vocab.closeKanjiSheet();
    sec.classList.remove("user-hidden");
    return listed && opened && sortOnly && hidden;
  })());
  check("Words with ... draws on every other table, never the kanji or sentence tables, shortest first, all of them", (() => {
    const w = window.RaumeStudy.vocab.wordsWithKanji("日", "");
    return w.length > 8 && w.every(x => x.text.includes("日")) && w.every((x, i) => !i || w[i - 1].text.length <= x.text.length)
      && window.RaumeStudy.vocab.wordsWithKanji("新", "").some(x => x.english === "new");
  })());
  check("adjective rows tint the Japanese text い-adj/な-adj, with a visually-hidden note, and only those rows do", (() => {
    const adjSection = [...document.querySelectorAll('.table-section:is([data-category="Word Types"], [data-category="Small Words"])')]
      .find(s => s.querySelector(".section-title-text").textContent === "Adjectives");
    const tagged = [...adjSection.querySelectorAll("tbody tr td.jp.adj-i, tbody tr td.jp.adj-na")];
    if (tagged.length < 30) return false;
    const labelsOk = tagged.every(td => {
      const note = td.querySelector(".visually-hidden");
      // "(い-adjective)", or with a usage note after it: "(い-adjective — …)".
      const i = td.classList.contains("adj-i") && note && /^\(い-adjective( — .+)?\)$/.test(note.textContent);
      const na = td.classList.contains("adj-na") && note && /^\(な-adjective( — .+)?\)$/.test(note.textContent);
      return i || na;
    });
    // No tag leaks onto a non-adjective row (e.g. the Verbs table).
    const verbsTagged = [...document.querySelectorAll('.table-section:is([data-category="Word Types"], [data-category="Small Words"])')]
      .find(s => s.querySelector(".section-title-text").textContent === "Verbs")
      .querySelectorAll("td.jp.adj-i, td.jp.adj-na").length > 0;
    // The tag also rides along in a plain vocabulary table: Taste & Texture's
    // い-adjectives are tagged, its mimetic descriptors (mochimochi, ...) are not.
    const taste = [...document.querySelectorAll(".table-section")]
      .find(s => s.querySelector(".section-title-text").textContent === "Taste & Texture");
    const tasteTagged = taste.querySelectorAll("td.jp.adj-i").length >= 10 && taste.querySelectorAll("td.jp.adj-na").length === 0;
    const romajiOf = r => { const w = r.querySelector(".jpword[data-romaji]"); return w ? w.dataset.romaji : ""; };
    const mochiRow = [...taste.querySelectorAll("tbody tr")].find(r => romajiOf(r) === "mochimochi");
    const mochiUntagged = mochiRow && !mochiRow.cells[0].classList.contains("adj-i") && !mochiRow.cells[0].classList.contains("adj-na");
    return labelsOk && !verbsTagged && tasteTagged && mochiUntagged;
  })());
  check("the adjective note stays out of search matches (visually-hidden text isn't in .meaning-text)", (() => {
    const input = document.getElementById("tableSearch");
    input.value = "adjective";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    // Only rows that show the word, in the meaning or its grey note, may match.
    const hits = [...document.querySelectorAll('#vocabulary tbody tr:not(.search-hidden)')];
    input.value = "";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    const shown = window.RaumeStudy.data.vocabularyTables.filter(t => t.tableClass !== "vocab-kanji").flatMap(t => t.rows)
      .filter(r => /adjective/i.test((r.english || "") + " " + (r.enNote || ""))).map(r => r.id);
    return shown.length > 0 && hits.map(r => r.dataset.vocabId).sort().join() === shown.sort().join()
      && hits.every(r => /adjective/i.test(r.querySelector(".meaning-text").textContent));
  })());
  check("a sentence row reads Japanese + English only; its pattern waits in the word's panel -- and Sentence Patterns' sentences now live in Everyday Sentences", (() => {
    const tr = document.querySelector('.table-section[data-table="62"] tbody tr[data-vocab-id="v1084"]');
    if ([...document.querySelectorAll(".section-title-text")].some(t => t.textContent === "Sentence Patterns")) return false;
    return !!tr && !tr.querySelector(".meaning-note") && !!tr.querySelector(".row-badges [data-pattern]") && !!tr.querySelector(".row-info-btn")
      // a kanji in a pattern wears its reading
      && document.querySelector('tr[data-vocab-id="v1206"] [data-pattern] .jk').textContent === "午ご前ぜん中ちゅう";
  })());
  check("every Japanese cell is marked lang=\"ja\"", [...document.querySelectorAll("td.jp")].every(td => td.getAttribute("lang") === "ja"));
  // A kanji tile has none -- its sheet carries the speaker.
  check("every Japanese cell has one speaker button per form, keyed to the kana reading (not the kanji)", [...document.querySelectorAll("tr:not(.kanji-tile) > td.jp")].every(td => {
    const forms = td.querySelectorAll(".verb-form").length || 1;
    const btns = [...td.querySelectorAll(".jp-speak-btn")];
    // The regression this guards: jpReadingOf must fall back to a segment's
    // own text when it has no kanji/reading (a plain kana or katakana
    // headword), or the speak button silently never renders for those rows.
    return btns.length === forms && btns.every(b => b.dataset.jpSpeak && !/[一-龯]/.test(b.dataset.jpSpeak));
  }));
  console.log("Particles (lavender + semibold, everywhere)");
  const particleCells = (() => {
    const t = [...document.querySelectorAll(".table-section")]
      .find(s => s.querySelector(".section-title-text").textContent === "Particles");
    return [...t.querySelectorAll("td.jp")];
  })();
  check("every Particles row renders a .particle span", particleCells.length >= 10
    && particleCells.every(td => td.querySelector("span.particle") && td.querySelector("span.particle").textContent.trim()));
  check("a particle never renders as ruby or a kana-romaji target", particleCells.every(td => !td.querySelector("ruby") && !td.querySelector(".kr")));
  check("a particle still speaks (jpReadingOf falls through to seg.p)", particleCells.every(td => {
    const b = td.querySelector(".jp-speak-btn");
    return b && b.dataset.jpSpeak && b.dataset.jpSpeak.trim();
  }));
  check("each particle carries its reading for the hover layer (は -> wa, not ha)", (() => {
    const wa = particleCells.map(td => td.querySelector(".particle")).find(p => p && p.textContent === "は");
    const e = particleCells.map(td => td.querySelector(".particle")).find(p => p && p.textContent === "へ");
    return wa && wa.dataset.r === "wa" && e && e.dataset.r === "e";
  })());
  check("a sentence's closing か / ね / よ shows as a particle (polite or plain), every sentence end in a run, and nothing else does", (() => {
    const h = window.RaumeStudy.vocab.jpSegmentsHtml;
    return /そうです<span class="particle"[^>]*>か<\/span>/.test(h([{ text: "そうですか" }]))
      && (h([{ text: "そうですか。いいですね。" }]).match(/class="particle"/g) || []).length === 2
      && !/particle/.test(h([{ text: "ありがとうございます" }])) && !/particle/.test(h([{ text: "かね" }]))
      && /かった<span class="particle"[^>]*>よ<\/span>/.test(h([{ text: "楽しかったよ。" }])) && /だ<span class="particle"[^>]*>よね<\/span>/.test(h([{ text: "そうだよね" }]))
      && !/particle/.test(h([{ text: "なんだか、" }]));
  })());

  check("section toggle is a real <button> (native keyboard activation)", document.querySelector(".section-toggle").tagName === "BUTTON");
  check("controls are siblings of the toggle, not nested inside it", !document.querySelector(".section-toggle .print-one"));
  check("every table section carries its category", [...sections].every(s => s.dataset.category));
  check("every vocab table is named for assistive tech (aria-labelledby its title)", [...document.querySelectorAll("#vocabulary table.vocab")].every(t => {
    const id = t.getAttribute("aria-labelledby");
    const label = id && document.getElementById(id);
    return label && label.classList.contains("section-title-text") && label.textContent.trim().length > 0;
  }));
  // The page's CSP is style-src 'self' with no 'unsafe-inline', so any inline
  // style="" attribute gets silently dropped by the browser (not an error) --
  // easy to introduce by accident and easy to miss without a check like this.
  check("no element relies on an inline style=\"\" attribute (blocked by CSP style-src)", document.querySelectorAll("[style]").length === 0);
  check("an icon-only control names itself (its title, taken over from the browser's tooltip, else its aria-label); a worded one and a speaker don't", (() => {
    const label = window.RaumeStudy.shared.iconLabel;
    const help = document.createElement("button");
    help.setAttribute("aria-label", "Help"); help.title = "Open Help"; help.innerHTML = "<svg></svg>";
    const speak = document.createElement("button");
    speak.setAttribute("aria-label", "Play pronunciation"); speak.className = "jp-speak-btn";
    const glyph = document.createElement("button");
    glyph.setAttribute("aria-label", "Print");
    const worded = document.createElement("button");
    worded.setAttribute("aria-label", "Options"); worded.textContent = "Options";
    return label(help) === "Open Help" && !help.hasAttribute("title") && label(help) === "Open Help"
      && label(glyph) === "Print" && label(speak) === "" && label(worded) === "";
  })());
  check("grammar badges are data for the word's panel, never painted: no colour of their own", !allCssRules.some(r => /\.(adj|verb)-badge-(i|na|godan|ichidan|irregular)\b/.test(r.selectorText || "") && r.style.color)
    && allCssRules.some(r => r.selectorText === ".meaning-cell .row-badges" && r.style.display === "none"));
  check("an error under a form is the deep apricot, light and dark, as every other error is", (() => {
    const r = allCssRules.find(x => x.selectorText === ".fc-auth-error");
    return !!r && /var\(--wrong-strong\)/.test(r.style.color);
  })());
  check("each adjective row has one badge in its English cell (not the Japanese cell's text); a plain row's badge is a static span (the pill + legend already say い/な-adjective, so a popover repeating that is redundant), only an irregular one is a clickable button carrying its reason in data-role, not a permanent footnote", (() => {
    const adjSection = [...document.querySelectorAll('.table-section:is([data-category="Word Types"], [data-category="Small Words"])')]
      .find(s => s.querySelector(".section-title-text").textContent === "Adjectives");
    const rows = [...adjSection.querySelectorAll("tbody tr")];
    const badgeOk = rows.every(r => r.cells[1].querySelectorAll(".adj-badge").length === 1 && r.cells[0].querySelectorAll(".adj-badge").length === 0
      && r.cells[1].querySelector(".adj-badge").textContent === "");
    const irr = rows.filter(r => r.cells[1].querySelector(".adj-badge-irr"));
    const plain = rows.filter(r => !r.cells[1].querySelector(".adj-badge-irr"));
    const kirei = rows.find(r => r.cells[0].textContent.includes("きれい"));
    const ii = rows.find(r => r.cells[0].querySelector(".jpword").textContent.replace(/\s/g, "") === "いい");
    return badgeOk && document.querySelectorAll(".vocab .adj-note").length === 0
      && irr.length === 11 && irr.every(r => r.cells[1].querySelector(".adj-badge-irr").tagName === "BUTTON" && /—/.test(r.cells[1].querySelector(".adj-badge-irr").dataset.role))
      && kirei.classList.contains("irregular-row") === false && kirei.cells[0].classList.contains("adj-na")
      && !!ii && ii.cells[0].classList.contains("adj-i") && !!ii.cells[1].querySelector(".adj-badge-irr")
      && plain.every(r => r.cells[1].querySelector(".adj-badge").tagName === "SPAN" && r.cells[1].querySelector(".adj-badge").dataset.role === undefined);
  })());
  check("every verb-pair row has one clickable verb-group badge in its English cell (not the Japanese cell), reading included; the twelve exceptions (look-alikes, ある, 来る) are outlined and carry their word-specific reason, every other 変格 row still explains why it's irregular (not just named), and godan/ichidan rows carry no reason at all", (() => {
    const verbsSection = [...document.querySelectorAll('.table-section:is([data-category="Word Types"], [data-category="Small Words"])')]
      .find(s => s.querySelector(".section-title-text").textContent === "Verbs");
    const rows = [...verbsSection.querySelectorAll("tbody tr[data-vocab-id]")];
    const badgeOk = rows.every(r => r.cells[1].querySelectorAll("button.verb-badge").length === 1 && r.cells[0].querySelectorAll(".verb-badge").length === 0
      && r.cells[1].querySelector(".verb-badge").textContent === "" && r.cells[1].querySelector(".verb-badge").dataset.reading);
    const irr = rows.filter(r => r.cells[1].querySelector(".verb-badge-irr"));
    const irregularClass = rows.filter(r => r.cells[1].querySelector(".verb-badge-irregular"));
    const godanIchidan = rows.filter(r => !r.cells[1].querySelector(".verb-badge-irregular"));
    const kiru = rows.find(r => r.querySelector(".jpword").dataset.romaji === "kiru");
    const kuru = rows.find(r => r.querySelector(".jpword").dataset.romaji === "kuru");
    return badgeOk && rows.length === window.RaumeStudy.data.vocabularyTables.find(t => t.title === "Verbs" && t.category === "Word Types").rows.length && document.querySelectorAll(".vocab .adj-note").length === 0
      && irr.length === 12 && irr.every(r => /—/.test(r.cells[1].querySelector(".verb-badge-irr").dataset.role))
      && !!kiru && kiru.cells[1].querySelector(".verb-badge-godan.verb-badge-irr")
      && !!kuru && kuru.cells[1].querySelector(".verb-badge-irregular.verb-badge-irr")
      && kuru.cells[1].querySelector(".verb-badge").dataset.reading === "へんかく"
      // every 変格 row explains itself, outlined or not (verbNote or the class's own genericNote)
      && irregularClass.length > 0 && irregularClass.every(r => /—/.test(r.cells[1].querySelector(".verb-badge").dataset.role))
      // godan/ichidan rows with nothing worth a second look carry no reason at all
      && godanIchidan.filter(r => !r.cells[1].querySelector(".verb-badge-irr, [data-usage]")).every(r => !/—/.test(r.cells[1].querySelector(".verb-badge").dataset.role));
  })());
  check("verbs and が-taking adjectives show the particles they take as trailing chip buttons with no caption line, and none is left blank", (() => {
    const section = (name) => [...document.querySelectorAll('.table-section:is([data-category="Word Types"], [data-category="Small Words"])')].find(s => s.querySelector(".section-title-text").textContent === name);
    const row = (sec, romaji) => [...sec.querySelectorAll("tbody tr[data-vocab-id]")].find(r => r.querySelector(".jpword").dataset.romaji === romaji);
    const chips = (r) => [...r.cells[1].querySelectorAll("button.particle-chip")].map(c => c.dataset.badge).join(",");
    const verbs = section("Verbs"), adjs = section("Adjectives");
    const eat = row(verbs, "taberu"), listen = row(verbs, "kiku"), go = row(verbs, "iku"), sleep = row(verbs, "neru"), suki = row(adjs, "suki");
    const talk = row(verbs, "hanasu"), doIt = row(verbs, "suru");
    const labelOf = (r, i) => r.cells[1].querySelectorAll("button.particle-chip")[i].getAttribute("aria-label");
    return chips(eat) === "を" && chips(listen) === "を,に" && chips(go) === "に/へ" && chips(sleep) === ""
      && chips(suki) === "が" && !!suki.cells[1].querySelector(".adj-badge-na")
      && chips(talk) === "と,に,を" && chips(doIt) === "を,に"
      && labelOf(listen, 1) === "Particle に: who you ask" && labelOf(doIt, 1) === "Particle に: what you choose"
      && document.querySelectorAll(".particle-note").length === 0
      && [...verbs.querySelectorAll("tbody tr[data-vocab-id]")].every(r => !r.cells[0].querySelector(".particle-chip"))
      // chips trail the meaning (after it in the cell), so the meaning keeps one left edge
      && [...verbs.querySelectorAll("tbody tr[data-vocab-id]")].every(r => { const c = r.cells[1].querySelector(".meaning-cell"); return !c.querySelector(".particle-chip") || c.firstElementChild.classList.contains("meaning-text"); });
  })());
  check("tapping a particle chip opens a popover with just that chip's own role, never the row's other particle too; the other chip's own tap swaps it; outside tap, Escape and Cover answers behave", (() => {
    const verbs = [...document.querySelectorAll('.table-section:is([data-category="Word Types"], [data-category="Small Words"])')].find(s => s.querySelector(".section-title-text").textContent === "Verbs");
    const listen = [...verbs.querySelectorAll("tbody tr[data-vocab-id]")].find(r => r.querySelector(".jpword").dataset.romaji === "kiku");
    const [wo, ni] = listen.querySelectorAll("button.particle-chip");
    const pop = () => document.querySelector(".role-pop");
    ni.click();
    const opened = !!pop() && /who you ask/.test(pop().textContent) && !/what you listen to/.test(pop().textContent)
      && ni.getAttribute("aria-expanded") === "true" && pop().getAttribute("aria-hidden") === "true";
    wo.click();
    const swapped = !!pop() && /what you listen to/.test(pop().textContent) && !/who you ask/.test(pop().textContent)
      && wo.getAttribute("aria-expanded") === "true" && ni.getAttribute("aria-expanded") === "false";
    document.body.click();
    const closedOutside = !pop() && wo.getAttribute("aria-expanded") === "false";
    wo.click(); document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
    const closedEsc = !pop();
    document.body.classList.add("selftest-mode"); wo.click();
    const blockedInCover = !pop();
    document.body.classList.remove("selftest-mode");
    return opened && swapped && closedOutside && closedEsc && blockedInCover;
  })());
  check("an adjective or verb badge opens the same popover mechanism, showing its own colour and (for an irregular one) its reason", (() => {
    const adjs = [...document.querySelectorAll('.table-section:is([data-category="Word Types"], [data-category="Small Words"])')].find(s => s.querySelector(".section-title-text").textContent === "Adjectives");
    const kirei = [...adjs.querySelectorAll("tbody tr")].find(r => r.cells[0].textContent.includes("きれい"));
    const badge = kirei.cells[1].querySelector("button.adj-badge");
    const pop = () => document.querySelector(".role-pop");
    badge.click();
    const opened = !!pop() && /な-adjective/.test(pop().textContent) && /Ends in い but takes な/.test(pop().textContent)
      && !!pop().querySelector(".adj-badge.adj-badge-na") && badge.getAttribute("aria-expanded") === "true";
    document.body.click();
    return opened && !pop();
  })());
  check("a row with grammar shows one quiet chevron instead of badges; it or the English opens the word's panel -- type, notes, particles, no Done -- and a tap elsewhere closes it", (() => {
    const row = [...document.querySelectorAll("#vocabulary .vocab tbody tr")].find(r => r.querySelector(".row-badges .particle-chip") && r.querySelector(".row-badges .adj-badge"));
    if (!row) return false;
    const btn = row.querySelector(".row-info-btn");
    const hiddenRule = allCssRules.find(r => r.selectorText === ".meaning-cell .row-badges" && r.style.display === "none");
    btn.click();
    const panel = document.querySelector(".word-panel");
    const particles = panel ? panel.querySelectorAll(".wp-particles dt").length : 0;
    const expanded = btn.getAttribute("aria-expanded") === "true" && row.classList.contains("wp-selected");
    const noLevel = !!panel && !/JLPT/.test(panel.textContent);
    const noDone = !panel.querySelector(".done-btn");
    document.body.click();
    const closed = !document.querySelector(".word-panel") && btn.getAttribute("aria-expanded") === "false";
    row.querySelector(".meaning-text").click();
    const byEnglish = !!document.querySelector(".word-panel");
    document.body.click();
    return !!btn && !!btn.querySelector(".ic-info") && !!hiddenRule && particles === row.querySelectorAll(".row-badges .particle-chip").length
      && expanded && noLevel && noDone && closed && byEnglish && !document.querySelector(".word-panel");
  })());
  check("a word's speaker names its accent's recording, so 箸 plays its own はし; nothing colours the kana", (() => {
    const pitch = window.RaumeStudy.data.pitch;
    return pitch.spoken("箸", "はし") === "はし|1" && pitch.spoken("犬", "いぬ") === "いぬ|0" && pitch.of("箸", "はしご") === null
      && document.querySelector('#vocabulary tr[data-vocab-id="v0291"] .jp-speak-btn').dataset.jpSpeak === "はし|1"
      && !document.getElementById("pitchToggle") && !document.querySelector("#vocabulary .ph, #vocabulary [data-pitch]");
  })());
  check("every word with a pitch accent has the recording said with it, and its drop falls inside the word", (() => {
    const pitch = window.RaumeStudy.data.pitch, clips = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, "..", "audio/manifest.json"), "utf8")));
    const hash = s => { let h = 0x811c9dc5; for (const c of "v1|" + s) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); };
    const bad = Object.entries(window.RaumeStudy.data.pitchAccents).filter(([key, accent]) => {
      const [written, reading = written] = key.split("|");
      return accent < 0 || accent > pitch.moras(reading).length || !clips.has(hash(pitch.spoken(written, reading)));
    });
    if (bad.length) console.error("  no recording for: " + bad.slice(0, 10).map(b => b[0]).join(" "));
    return !bad.length;
  })());
  check("a regular adjective's usage note (多い) keeps the plain badge and shows in its panel's Notes, the type under the word", (() => {
    const row = document.querySelector('#vocabulary tr[data-vocab-id="v0115"]');
    if (!row) return false;
    const badge = row.querySelector(".row-badges .adj-badge");
    row.querySelector(".row-info-btn").click();
    const panel = document.querySelector(".word-panel");
    const shown = !!panel && /多くの人/.test(panel.querySelector(".wp-sec").textContent) && panel.querySelector(".wp-type").textContent === "い-adjective";
    document.body.click();
    return shown && badge.tagName === "SPAN" && !badge.classList.contains("adj-badge-irr")
      && /多くの人/.test(row.cells[0].querySelector(".visually-hidden").textContent);
  })());
  check("a regular verb's usage note (遊ぶ) joins its popover line without the exception outline", (() => {
    const row = document.querySelector('#vocabulary tr[data-vocab-id="v0147"]');
    const badge = row && row.querySelector(".verb-badge");
    return !!badge && badge.hasAttribute("data-usage") && !badge.classList.contains("verb-badge-irr")
      && /テニスをする/.test(badge.dataset.role) && /u-verb/.test(badge.dataset.role);
  })());
  check("a word with nothing beyond its level gets no chevron, and its English opens nothing", (() => {
    const row = document.querySelector('#vocabulary tr[data-vocab-id="v1069"]');
    if (!row || row.dataset.jlpt !== "5" || row.querySelector(".row-info-btn")) return false;
    row.querySelector(".meaning-text").click();
    return !document.querySelector(".word-panel");
  })());
  check("Options › JLPT level ticks one level or several: only their rows show, empty tables go, Options' edge lights, and search keeps to them", (() => {
    const box = document.getElementById("levelChecks");
    if (!box) return false;
    const tick = v => box.querySelector('.opt-check[data-level="' + v + '"]').click();
    const pressed = () => [...box.querySelectorAll('.opt-check[aria-pressed="true"]')].map(b => b.dataset.level).join(",");
    const secs = () => [...document.querySelectorAll("#vocabulary .table-section")];
    const fits = (r, set) => set.indexOf(r.dataset.jlpt) !== -1;
    const startAll = pressed() === "";
    tick("4");
    const one = document.body.dataset.jlptFilter === "4" && pressed() === "4"
      && secs().every(s => s.classList.contains("level-empty") === !s.querySelector('tbody tr[data-jlpt="4"]'))
      && [...document.querySelectorAll("#vocabulary tbody tr[data-vocab-id]")].every(r => r.classList.contains("level-out") === !fits(r, ["4"]))
      && document.getElementById("optionsBtn").classList.contains("is-on");
    tick("3");
    const two = document.body.dataset.jlptFilter === "4,3" && pressed() === "4,3"
      && [...document.querySelectorAll("#vocabulary tbody tr[data-vocab-id]")].every(r => r.classList.contains("level-out") === !fits(r, ["4", "3"]))
      && secs().every(s => s.classList.contains("level-empty") === !s.querySelector('tbody tr[data-jlpt="4"], tbody tr[data-jlpt="3"]'));
    const search = document.getElementById("tableSearch");
    search.value = "to";
    search.dispatchEvent(new window.Event("input"));
    const hits = [...document.querySelectorAll("#vocabulary tbody tr:not(.search-hidden)")].filter(r => !r.closest(".table-section.search-hidden"));
    const kept = hits.length > 0 && hits.every(r => fits(r, ["4", "3"])) && hits.some(r => r.dataset.jlpt === "4");
    search.value = "";
    search.dispatchEvent(new window.Event("input"));
    tick("");
    const off = !document.body.dataset.jlptFilter && pressed() === "" && !document.querySelector("#vocabulary .level-empty, #vocabulary .level-out")
      && !document.getElementById("optionsBtn").classList.contains("is-on");
    return startAll && one && two && kept && off;
  })());
  check("Options › JLPT level and Print are one row each that push their page inside the sheet; ‹ Options goes back and the row names the choice", (() => {
    const sheet = document.getElementById("optionsSheet");
    const page = n => sheet.querySelector('.opt-page[data-page="' + n + '"]');
    const title = () => document.getElementById("optionsTitle").textContent;
    const value = () => document.getElementById("levelValue").textContent;
    const startMain = !page("main").hidden && page("level").hidden && page("print").hidden && value() === "All levels";
    sheet.querySelector('.opt-push[data-push="level"]').click();
    const onLevel = page("main").hidden && !page("level").hidden && title() === "JLPT level"
      && sheet.classList.contains("is-sub") && !document.getElementById("optionsBack").hidden;
    const box = document.getElementById("levelChecks");
    box.querySelector('.opt-check[data-level="5"]').click();
    box.querySelector('.opt-check[data-level="4"]').click();
    const two = value() === "N5, N4";
    box.querySelector('.opt-check[data-level="3"]').click();
    const three = value() === "3 levels";
    box.querySelector('.opt-check[data-level=""]').click();
    document.getElementById("optionsBack").click();
    const back = !page("main").hidden && page("level").hidden && title() === "Options" && value() === "All levels";
    sheet.querySelector('.opt-push[data-push="print"]').click();
    const onPrint = title() === "Print" && [...page("print").querySelectorAll(".print-scope")].map(b => b.textContent).join() === "This section,Whole reference";
    document.getElementById("optionsBack").click();
    return startMain && onLevel && two && three && back && onPrint && !page("main").querySelector(".opt-check, .print-scope");
  })());
  check("a sentence's panel shows its pattern (〜ことがすき), never its JLPT level", (() => {
    const row = document.querySelector('#vocabulary tr[data-vocab-id="v1229"]');
    const btn = row && row.querySelector(".row-info-btn");
    if (!btn || row.dataset.jlpt !== "4") return false;
    btn.click();
    const panel = document.querySelector(".word-panel");
    const heads = panel ? [...panel.querySelectorAll(".wp-sec-head")].map(h => h.textContent).join(",") : "";
    const ok = heads === "Pattern" && /こと/.test(panel.querySelector(".wp-sec").textContent) && !/JLPT/.test(panel.textContent);
    document.body.click();
    return ok;
  })());
  check("n0 or Options › Not on the lists finds the words the JLPT lists leave out", (() => {
    const row = document.querySelector('#vocabulary tr[data-vocab-id="v0034"]');
    if (!row || row.dataset.jlpt !== "0") return false;
    const search = document.getElementById("tableSearch");
    const shown = () => [...document.querySelectorAll("#vocabulary tbody tr:not(.search-hidden)")].filter(r => !r.closest(".table-section.search-hidden"));
    search.value = "n0";
    search.dispatchEvent(new window.Event("input"));
    const hits = shown();
    const token = hits.length > 20 && hits.every(r => r.dataset.jlpt === "0") && hits.includes(row);
    search.value = "";
    search.dispatchEvent(new window.Event("input"));
    const box = document.getElementById("levelChecks");
    box.querySelector('.opt-check[data-level="0"]').click();
    const filtered = document.body.dataset.jlptFilter === "0" && !row.classList.contains("level-out")
      && !!document.querySelector('#vocabulary tr[data-jlpt="5"].level-out');
    box.querySelector('.opt-check[data-level=""]').click();
    return token && filtered && !document.body.dataset.jlptFilter;
  })());
  check("typing n3 in search lists that level's words, alone or with more text", (() => {
    const search = document.getElementById("tableSearch");
    const shown = () => [...document.querySelectorAll("#vocabulary tbody tr:not(.search-hidden)")].filter(r => !r.closest(".table-section.search-hidden"));
    search.value = "n3";
    search.dispatchEvent(new window.Event("input"));
    const all = shown();
    const allOk = all.length > 3 && all.every(r => r.dataset.jlpt === "3");
    search.value = "n5 cat";
    search.dispatchEvent(new window.Event("input"));
    const some = shown();
    const someOk = some.length > 0 && some.every(r => r.dataset.jlpt === "5") && some.some(r => r.dataset.vocabId === "v1070");
    search.value = "";
    search.dispatchEvent(new window.Event("input"));
    return allOk && someOk;
  })());
  check("kanji tiles, with nothing to explain, get no chevron", (() => {
    const plain = [...document.querySelectorAll("#vocabulary .vocab tbody tr")].find(r => !r.querySelector(".row-badges"));
    return !!plain && !plain.querySelector(".row-info-btn");
  })());
  check("the particle chip is the app's particle colour", (() => {
    const chip = allCssRules.find(r => r.selectorText === ".particle-chip");
    return !!chip && /var\(--particle\)/.test(chip.style.color);
  })());
  check("the .particle rule is var(--particle) and semibold", (() => {
    const r = allCssRules.find(x => x.selectorText === ".particle");
    return !!r && /var\(--particle\)/.test(r.style.color) && String(r.style.fontWeight) === "600";
  })());
  check("--particle is a real colour in both themes, not left as an alias", (() => {
    const light = allCssRules.find(r => r.selectorText === ":root");
    const dark = allCssRules.find(r => r.selectorText === ':root[data-theme="dark"]');
    return /^\s*#[0-9a-f]{3,8}\s*$/i.test(light.style.getPropertyValue("--particle"))
      && /^\s*#[0-9a-f]{3,8}\s*$/i.test(dark.style.getPropertyValue("--particle"));
  })());
  check("the particle reading tooltip is wired (::after hidden by default, shown on hover)", (() => {
    // jsdom's CSSOM drops `content: attr(data-r)`, so assert on the opacity flip.
    const base = allCssRules.find(r => r.selectorText === ".particle[data-r]::after");
    const on = allCssRules.find(r => r.selectorText && /\.particle\[data-r\]:hover::after/.test(r.selectorText));
    return !!base && base.style.opacity === "0" && !!on && on.style.opacity === "1";
  })());
  check("the four section accents are spread far enough apart in hue to read as distinct identities, light and dark", (() => {
    const hexToHue = (hex) => {
      const h = hex.trim().replace("#", "");
      const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
      const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
      if (d === 0) return 0;
      let hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      return (hue * 60 + 360) % 360;
    };
    const sections = ["vocabulary", "kanji", "flashcards"];
    // The regression this guards: Vocabulary and Flashcards once sat 5° apart.
    const wellSpread = (rule) => {
      if (!rule) return false;
      const hues = sections.map(s => hexToHue(rule.style.getPropertyValue("--sec-" + s)));
      for (let i = 0; i < hues.length; i++) for (let j = i + 1; j < hues.length; j++) {
        const d = Math.abs(hues[i] - hues[j]);
        if (Math.min(d, 360 - d) < 20) return false;
      }
      return true;
    };
    const lightRoot = allCssRules.find(r => r.selectorText === ":root");
    const darkRoot = allCssRules.find(r => r.selectorText === ':root[data-theme="dark"]');
    return wellSpread(lightRoot) && wellSpread(darkRoot);
  })());
  check("a prefers-reduced-motion block neutralises animation + transitions", (() => {
    const media = allCssRules.find(r => r.media && /prefers-reduced-motion:\s*reduce/.test(r.media.mediaText));
    if (!media) return false;
    const txt = [...media.cssRules].map(r => r.cssText).join(" ");
    return /transition-duration:\s*0?\.01ms/.test(txt) && /animation-duration:\s*0?\.01ms/.test(txt);
  })());
  check("the search box uses the same outline focus ring as every other control", (() => {
    const rule = allCssRules.find(r => r.selectorText && r.selectorText.split(/\s*,\s*/).includes(".search-box:focus-within"));
    return !!rule && rule.style.outline.includes("2px") && rule.style.boxShadow === "";
  })());
  check("the table pickers render as iOS-style checkmark rows, not checkbox squares", (() => {
    const hidden = allCssRules.find(r => r.selectorText
      && /\.fc-direction-check input\[type="checkbox"\]/.test(r.selectorText)
      && r.style.position === "absolute" && r.style.opacity === "0");
    const tick = allCssRules.find(r => r.selectorText === ".fc-direction-check .tpick-check");
    return !!hidden && !!tick;
  })());
  check("the Fit to my reviews setting is a restyled (appearance:none) iOS switch, not a checkmark row", (() => {
    const rule = allCssRules.find(r => r.selectorText === ".set-switch" && r.style.appearance === "none");
    const tick = allCssRules.find(r => r.selectorText === ".set-switch:checked::after");
    return !!rule && !!tick;
  })());
  check("the review prompt is sized up from the generic .fc-prompt", (() => {
    // The rule that sets its size (another rule for it only places the speaker).
    const rule = allCssRules.find(r => r.selectorText === ".fc-review-card .fc-prompt" && r.style.fontSize);
    const root = allCssRules.find(r => r.selectorText === ":root");
    // The token, read from :root, scales with the iPhone's text size itself:
    // --game-word is calc(30px * var(--dt)).
    const size = rule && rule.style.fontSize
      .replace(/^var\((--[\w-]+)\)/, (m, name) => root ? root.style.getPropertyValue(name).trim() : m)
      .replace(/^calc\(/, "");
    return !!size && parseFloat(size) >= 24;
  })());
  check("speaker buttons stay hidden until a Japanese voice is confirmed available", (() => {
    const base = allCssRules.find(r => r.selectorText === ".jp-speak-btn");
    const revealed = allCssRules.find(r => r.selectorText === "body.ja-voice-ready .jp-speak-btn");
    return !!base && base.style.display === "none" && !!revealed && revealed.style.display === "inline-flex";
  })());
  check("speaker buttons are dropped from print, like the other row-action icons", (() => {
    const rule = allCssRules.find(r => r.selectorText
      && r.selectorText.split(",").map(s => s.trim()).includes(".jp-speak-btn")
      && r.parentRule && /print/.test((r.parentRule.media || r.parentRule.conditionText || {}).mediaText || r.parentRule.conditionText || ""));
    return !!rule && rule.style.display === "none";
  })());
  check("clicking a table row's speaker button calls speech.speak with that button's reading", (() => {
    const speech = window.RaumeStudy.shared.speech;
    const original = speech.speak;
    let got;
    speech.speak = (text) => { got = text; };
    const btn = document.querySelector(".jp-speak-btn");
    btn.click();
    speech.speak = original;
    return !!btn && got === btn.dataset.jpSpeak;
  })());
  check("category labels aren't ALL-CAPS in some places and Title Case in others", (() => {
    // the two that used to be uppercase eyebrows now match the headings
    return [".tindex-cat-name", ".help-head"].every(sel => {
      const r = allCssRules.find(x => (x.selectorText || "").split(/,\s*/).includes(sel));
      return r && r.style.textTransform !== "uppercase";
    });
  })());
  check("text fields draw their fill/border from per-theme tokens (dark stops them looking flat)", (() => {
    // The tokens are redefined under [data-theme="dark"], and the inputs point
    // at them instead of hard-coded --paper/--surface/--line.
    const darkBlock = allCssRules.find(r => r.selectorText === ':root[data-theme="dark"]'
      && r.style.getPropertyValue("--field-fill").trim() !== ""
      && r.style.getPropertyValue("--card-line").trim() !== "");
    const usesToken = (sel, varName) => {
      const r = allCssRules.find(x => x.selectorText && x.selectorText.split(/\s*,\s*/).includes(sel)
        && new RegExp("var\\(--" + varName + "\\)").test(x.style.cssText));
      return !!r;
    };
    // .fc-answer-form input is a bare underline now (the approved design),
    // no fill -- it still has to repaint for dark mode, just via the border
    // token instead of the background one. Search is white on the ground
    // (--paper, itself per-theme) with the --control-lift edge.
    return !!darkBlock && usesToken(".search-box", "paper") && usesToken(".search-box", "control-lift")
      && usesToken(".fc-answer-form input", "field-line")
      && usesToken(".fc-auth-group", "paper");
  })());
  check("all four rating buttons are tone-distinct (regression: Good and Easy used to share one colour, Hard had none)", (() => {
    const ratings = ["again", "hard", "good", "easy"];
    const styleFor = (sel) => { const r = allCssRules.find(x => x.selectorText === sel); return r && r.style; };
    // The tone lives on the rating's own label text now -- no key chip, no
    // pill, just a coloured word in an otherwise plain text-action row.
    const nameColors = ratings.map(r => styleFor('.fc-rating-btn[data-rating="' + r + '"] .fc-rating-name')?.color);
    const allSet = (arr) => arr.every(Boolean);
    const allDistinct = (arr) => new Set(arr).size === arr.length;
    return allSet(nameColors) && allDistinct(nameColors);
  })());

  console.log("Speech: pronunciation playback (Web Speech API)");
  {
    const speech = window.RaumeStudy.shared.speech;
    check("speech helpers are exposed", !!speech && typeof speech.speak === "function" && typeof speech.onJapaneseVoiceReady === "function");
    check("hasJapaneseVoice reads window.speechSynthesis live, not a cached snapshot from load", (() => {
      const original = window.speechSynthesis;
      window.speechSynthesis = { getVoices: () => [] };
      const before = speech.hasJapaneseVoice();
      window.speechSynthesis = { getVoices: () => [{ lang: "ja-JP", name: "Test JA" }] };
      const after = speech.hasJapaneseVoice();
      window.speechSynthesis = original;
      return before === false && after === true;
    })());
    check("onJapaneseVoiceReady fires immediately once a Japanese voice is already present", (() => {
      const original = window.speechSynthesis;
      window.speechSynthesis = { getVoices: () => [{ lang: "en-US" }, { lang: "ja-JP" }] };
      let fired = false;
      speech.onJapaneseVoiceReady(() => { fired = true; });
      window.speechSynthesis = original;
      return fired === true;
    })());
    check("speak() speaks the text in ja-JP with a Japanese voice, and does NOT cancel when nothing is playing (an unconditional cancel() before speak() wedges the queue in some Chromium builds)", (() => {
      const originalSynth = window.speechSynthesis;
      const originalUtterance = window.SpeechSynthesisUtterance;
      let cancelled = false, spoken = null;
      const jaVoice = { lang: "ja-JP", name: "Kyoko", localService: true };
      window.speechSynthesis = {
        speaking: false, pending: false, paused: false,
        getVoices: () => [{ lang: "en-US" }, jaVoice],
        cancel: () => { cancelled = true; },
        resume: () => {},
        speak: (u) => { spoken = u; }
      };
      window.SpeechSynthesisUtterance = function (text) { this.text = text; };
      speech.speak("チャーシュー");
      window.speechSynthesis = originalSynth;
      window.SpeechSynthesisUtterance = originalUtterance;
      return cancelled === false && !!spoken && spoken.text === "チャーシュー" && spoken.lang === "ja-JP" && spoken.voice === jaVoice;
    })());
    check("speak() DOES interrupt a still-speaking utterance so a second click doesn't queue behind the first", (() => {
      const originalSynth = window.speechSynthesis;
      const originalUtterance = window.SpeechSynthesisUtterance;
      let cancelled = false;
      window.speechSynthesis = {
        speaking: true, pending: false, paused: false,
        getVoices: () => [{ lang: "ja-JP", name: "Kyoko", localService: true }],
        cancel: () => { cancelled = true; },
        resume: () => {},
        speak: () => {}
      };
      window.SpeechSynthesisUtterance = function (text) { this.text = text; };
      speech.speak("みず");
      window.speechSynthesis = originalSynth;
      window.SpeechSynthesisUtterance = originalUtterance;
      return cancelled === true;
    })());
    check("the Japanese voice picker skips the novelty voices for a known-good one (Kyoko), not just the first in the list", (() => {
      const originalSynth = window.speechSynthesis;
      const originalUtterance = window.SpeechSynthesisUtterance;
      const kyoko = { lang: "ja-JP", name: "Kyoko", localService: true };
      let spoken = null;
      window.speechSynthesis = {
        speaking: false, pending: false, paused: false,
        // getVoices() order mirrors current macOS: novelty voices first, Kyoko buried
        getVoices: () => [
          { lang: "ja-JP", name: "Eddy (Japanese (Japan))", localService: true },
          { lang: "ja-JP", name: "Grandma (Japanese (Japan))", localService: true },
          kyoko,
          { lang: "ja-JP", name: "Rocko (Japanese (Japan))", localService: true }
        ],
        cancel: () => {}, resume: () => {}, speak: (u) => { spoken = u; }
      };
      window.SpeechSynthesisUtterance = function (text) { this.text = text; };
      speech.speak("あぶら");
      window.speechSynthesis = originalSynth;
      window.SpeechSynthesisUtterance = originalUtterance;
      return !!spoken && spoken.voice === kyoko;
    })());
    check("speak() is a no-op (never throws) with no speechSynthesis, no text, or no Utterance constructor", (() => {
      const originalSynth = window.speechSynthesis;
      const originalUtterance = window.SpeechSynthesisUtterance;
      try {
        delete window.speechSynthesis;
        speech.speak("こんにちは");
        window.speechSynthesis = { cancel() {}, speak() {}, getVoices: () => [{ lang: "ja-JP" }] };
        delete window.SpeechSynthesisUtterance;
        speech.speak("こんにちは");
        window.SpeechSynthesisUtterance = function (text) { this.text = text; };
        speech.speak("");
        return true;
      } catch (e) {
        return false;
      } finally {
        window.speechSynthesis = originalSynth;
        window.SpeechSynthesisUtterance = originalUtterance;
      }
    })());
    // A page of its own: the main one has no fetch, so no recordings' list.
    const own = new JSDOM("<!DOCTYPE html><body>", { url: "http://raume.test/", runScripts: "outside-only", pretendToBeVisual: true }).window;
    const clips = fs.readFileSync(path.resolve("audio/manifest.json"), "utf8"), made = [];
    own.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(clips)) });
    own.Audio = function () {
      const a = own.document.createElement("audio");
      a.loads = 0;
      a.play = () => Promise.resolve(); a.pause = () => {}; a.load = () => { a.loads++; };
      made.push(a);
      return a;
    };
    own.eval(fs.readFileSync(path.resolve("js/shared.js"), "utf8"));
    const sh = own.RaumeStudy.shared;
    await sh.speech.audioReady();
    check("a word's recording lets its file go once it ends or raume goes to the background, on the one element iOS unlocked", (() => {
      sh.speech.speak("みず");
      const a = made[0], playing = !!a && /^audio\/.+\.mp3$/.test(a.getAttribute("src"));
      a.dispatchEvent(new own.Event("ended"));
      const ended = !a.hasAttribute("src") && a.loads === 1;
      sh.speech.speak("みず");
      const again = a.hasAttribute("src");
      Object.defineProperty(own.document, "hidden", { configurable: true, value: true });
      own.document.dispatchEvent(new own.Event("visibilitychange"));
      return playing && ended && again && !a.hasAttribute("src") && a.loads === 2 && made.length === 1;
    })());

    console.log("What's in sight over the keyboard");
    const view = (scrollY, pageTop, offsetTop, height) => {
      Object.defineProperty(own, "scrollY", { configurable: true, value: scrollY });
      own.visualViewport = { pageTop, offsetTop, height };
      const s = sh.inSight();
      return s.top + "-" + s.bottom;
    };
    check("iOS's slide over the keyboard counts once: already in scrollY it adds nothing, outside it it moves both edges",
      view(300, 300, 300, 400) === "0-400" && view(100, 300, 200, 400) === "200-600");
    own.visualViewport = undefined;
    check("...and with no visual viewport it's the whole window", sh.inSight().top === 0 && sh.inSight().bottom === own.innerHeight);
    own.close();
  }

  console.log("Kana -> romaji reading layer (hiragana + katakana)");
  const kr = window.RaumeStudy.kanaRomaji;
  check("the converter is exposed", kr && typeof kr.toRomaji === "function");
  const cases = {
    "ケチャップ": "kechappu",   // katakana, ッ doubles the next consonant
    "マヨネーズ": "mayonēzu",   // ー -> macron
    "キャベツ": "kyabetsu",     // yoon kya
    "パーティー": "pātī",
    "だし": "dashi",            // hiragana
    "みりん": "mirin",
    "こしょう": "koshou",       // し + long ょう (no macron for hiragana う)
    "きゃ": "kya",              // hiragana yoon
    "しゅう": "shuu",
    "ちょ": "cho",
    "じゃ": "ja",
    "がっこう": "gakkou",       // hiragana sokuon っ
  };
  Object.keys(cases).forEach(k => check(`${k} -> ${cases[k]}`, kr.toRomaji(k) === cases[k]));
  // Decoration: kana in a table cell becomes hover targets, and the per-unit
  // romaji is NOT in the DOM text (so search/sort see only the kana). The
  // whole-word romaji reveal (see jpCell in js/vocab/render.js) is likewise
  // NOT in the DOM text -- it's a data-romaji attribute, not a text node --
  // so plain textContent already reflects what the cell would search/sort by.
  const plainJpText = td => { const c = td.cloneNode(true); const n = c.querySelector(".visually-hidden"); if (n) n.remove(); return c.textContent; };
  const findCell = re => [...document.querySelectorAll("#vocabulary td.jp")].find(td => td.querySelector(".kr") && re.test(plainJpText(td)));
  const kataCell = findCell(/[ァ-ヺ]/);
  const hiraCell = [...document.querySelectorAll("#vocabulary td.jp")].find(td => /^[ぁ-ゖ]+$/.test(plainJpText(td))); // a pure-hiragana headword
  check("katakana words render .kr hover targets", !!kataCell);
  check("hiragana words do not render .kr hover targets", !!hiraCell && !hiraCell.querySelector(".kr"));
  check("each .kr carries its romaji in data-r", [...kataCell.querySelectorAll(".kr")].every(s => /^[a-zāīūēō]+$/.test(s.dataset.r || "")));
  check("the per-unit kana romaji stays out of the cell's searchable text", !/[a-z]/i.test(plainJpText(kataCell)) && !/[a-z]/i.test(plainJpText(hiraCell)));
  check("the whole-word romaji reveal is still in the DOM, just set apart from the kana", !!kataCell.querySelector(".jpword[data-romaji]") && !!hiraCell.querySelector(".jpword[data-romaji]"));
  check("furigana readings are left plain (not decorated)", !document.querySelector('#vocabulary td.jp ruby .kr'));

  console.log("Table icons");
  const ic = window.RaumeStudy.icons;
  check("the icon set is exposed with grouped names", ic && ic.groups.length > 0 && ic.names.length > 120);
  check("every grouped icon name resolves to a real path", ic.groups.every(g => g.names.length > 0 && g.names.every(n => ic.has(n) && ic.render(n).indexOf("<svg") === 0)));
  check("render() emits a stroke-only inline SVG for a known name", /^<svg[^>]*stroke="currentColor"/.test(ic.render("coffee")) && ic.render("coffee").indexOf("fill=\"currentColor\"") === -1);
  check("render() emits an <img> for an uploaded data URL", /^<img /.test(ic.render("data:image/png;base64,AAAA")));
  check("render() degrades to nothing for an unknown value", ic.render("definitely-not-an-icon") === "");
  check("the icon picker module is available", !!(window.RaumeStudy.iconPicker && window.RaumeStudy.iconPicker.open));
  // Choosing an icon lives in the table's "Table options" menu now (Choose
  // icon…, not an always-visible header button) -- see render.js
  // sectionMarkup + interactions.js. The header glyph itself is decorative,
  // reusing the same .section-icon slot markup either way.
  check("every table header shows a decorative icon slot", [...document.querySelectorAll("#vocabulary .table-section")].every(s => !!s.querySelector(".section-head > .section-icon")));
  check("every table's menu offers a Choose icon item wired to the picker hook", [...document.querySelectorAll("#vocabulary .table-section")].every(s => !!s.querySelector(".section-menu-list .section-icon-btn[data-icon-for]")));
  // A Vocabulary table's screen has no Options, so its ⋯ leads with the
  // Show switches and Cover answers, each driving the Options switch.
  (() => {
    const sec = document.querySelector('#vocabulary .table-section[data-section="vocabulary"]');
    const items = [...sec.querySelectorAll(".section-menu-list .tview-item")];
    const list = items[0].parentElement;
    check("a Vocabulary table's ⋯ leads with Japanese, Furigana, Romaji, English and Cover answers",
      items.map(i => i.dataset.tview).join() === "japanese,furigana,romaji,english,cover" && list.firstElementChild === items[0]);
    check("a Kanji table's ⋯ has no such ticks (Options is on its page)", !document.querySelector('#vocabulary .table-section[data-section="kanji"] .tview-item'));
    list.parentElement.querySelector(".section-menu-btn").click();
    const jp = items[0], english = items[3], cover = items[4];
    check("opening it ticks what's showing", jp.getAttribute("aria-checked") === "true" && cover.getAttribute("aria-checked") === "false");
    jp.click();
    check("Japanese hides the column, unticks itself and flips Options' switch, the menu staying open",
      document.body.classList.contains("hide-japanese") && jp.getAttribute("aria-checked") === "false"
      && !document.querySelector('.opt-switch input[data-col="japanese"]').checked && !list.hidden);
    english.click();
    check("English can't then hide the last column", !document.body.classList.contains("hide-english") && english.getAttribute("aria-checked") === "true");
    jp.click(); cover.click();
    check("Japanese comes back, and Cover answers covers the English", !document.body.classList.contains("hide-japanese")
      && document.body.classList.contains("selftest-mode") && cover.getAttribute("aria-checked") === "true" && document.getElementById("selftestToggle").checked);
    cover.click();
    document.body.click();
    check("Cover answers turns off again and the menu closes", !document.body.classList.contains("selftest-mode") && list.hidden);
  })();
  check("every shipped table starts with a default icon from the library, drawn in the header", (() => {
    const tables = window.RaumeStudy.data.vocabularyTables;
    const V = window.RaumeStudy.vocab;
    return tables.every(t => {
      const v = V.tableIconValue(t.id);
      const slot = document.querySelector('#vocabulary .table-section[data-table="' + t.id + '"] .section-head > .section-icon');
      return !!v && ic.has(v) && !!slot && !slot.classList.contains("section-icon-empty") && !!slot.querySelector("svg");
    });
  })());
  check("a table with no icon of its own and no default keeps the quiet '+' slot", (() => {
    const V = window.RaumeStudy.vocab;
    const html = V.tableIconGlyph("no-such-table");
    return V.tableIconValue("no-such-table") === "" && /<path/.test(html) && !/<rect/.test(html) && !/stroke-dasharray/.test(html);
  })());
  check("choosing an icon updates the header and directory in place", (() => {
    const btn = document.querySelector('.section-menu-list .section-icon-btn[data-icon-for]');
    const id = btn.dataset.iconFor;
    window.RaumeStudy.tableCustom.setIcon(id, "coffee");
    const slot = btn.closest(".table-section").querySelector(".section-icon");
    const dir = document.querySelector('#tindexMenu a[data-target="' + id + '"] .tindex-icon');
    const ok = !slot.classList.contains("section-icon-empty")
      && /viewBox="0 0 24 24"/.test(slot.innerHTML) && !slot.querySelector("[stroke-dasharray]")
      && dir && /viewBox="0 0 24 24"/.test(dir.innerHTML);
    window.RaumeStudy.tableCustom.setIcon(id, ""); // reset
    return ok;
  })());
  console.log("Icons + colours for a table of your own");
  check("icons.suggest picks an icon from a table's name (plural, multi-word, unknown)", (() => {
    const sg = ic.suggest;
    return sg("Animals") === "paw" && sg("Family members") === "users" && sg("Fruits") === "apple"
      && sg("Kitchen tools") === "microwave" && sg("At the hospital") === "heart" && sg("Xyzzy") === "" && sg("") === "";
  })());
  check("a table of your own gets an icon suggested from its name, a bookmark if none fits, and the reader's pick wins", (() => {
    const V = window.RaumeStudy.vocab, tc = window.RaumeStudy.tableCustom, all = window.RaumeStudy.data.vocabularyTables;
    all.push({ id: "ct-test", title: "Animals", category: "My vocabulary", rows: [], __custom: true });
    all.push({ id: "ct-test2", title: "Xyzzy", category: "My vocabulary", rows: [], __custom: true });
    const auto = V.tableIconValue("ct-test"), fallback = V.tableIconValue("ct-test2");
    tc.setName("ct-test", "Fruit stall");
    const renamed = V.tableIconValue("ct-test");
    tc.setIcon("ct-test", "star");
    const picked = V.tableIconValue("ct-test");
    tc.clear("ct-test");
    all.splice(all.length - 2, 2);
    // The data was edited directly, not through custom-vocab (which re-renders
    // on its own) -- re-sync so the directory drops the fake tables' links.
    V.applyTableOrder();
    return auto === "paw" && fallback === "bookmark" && renamed === "apple" && picked === "star";
  })());
  check("deleting a table of your own forgets its customisation record and its place in a saved order", (() => {
    const tc = window.RaumeStudy.tableCustom;
    tc.setName("ct-gone", "Old table");
    tc.setHidden("ct-gone", true);
    tc.setTableOrder("My vocabulary", ["ct-keep", "ct-gone"]);
    tc.forget("ct-gone");
    const ok = !("ct-gone" in tc.getAll()) && tc.tableOrder("My vocabulary").join() === "ct-keep";
    tc.resetOrder();
    return ok;
  })());
  check("a table's tile colour: its category's hue, then the icon group's for your own tables, then your own pick", (() => {
    const V = window.RaumeStudy.vocab, tc = window.RaumeStudy.tableCustom, all = window.RaumeStudy.data.vocabularyTables;
    all.push({ id: "ct-test3", title: "Fruit", category: "My vocabulary", rows: [], __custom: true });
    const known = V.tableTile("3", "Food & Kitchen");
    const own = V.tableTile("ct-test3", "My vocabulary");
    tc.setColor("ct-test3", "clay");
    const picked = V.tableTile("ct-test3", "My vocabulary");
    tc.setColor("ct-test3", "not-a-colour");
    const bogus = V.tableTile("ct-test3", "My vocabulary");
    tc.clear("ct-test3");
    all.pop();
    V.applyTableOrder();
    return known === "green" && own === "green" && picked === "clay" && bogus === "green";
  })());
  check("a saved order or my own table still naming a merged category (Food & Ingredients, Kitchen & Dining) reads as Food & Kitchen", (() => {
    const tc = window.RaumeStudy.tableCustom, cv = window.RaumeStudy.customVocab;
    tc.setTableOrder("Kitchen & Dining", ["11"]);
    tc.setCategoryOrder("vocabulary", ["Kitchen & Dining", "Food & Ingredients", "World"]);
    const order = tc.tableOrder("Food & Kitchen").join(), cats = tc.categoryOrder("vocabulary").join("|");
    tc.setTableOrder("Food & Kitchen", ["4"]);
    const merged = !("Kitchen & Dining" in tc.getAll().__order.tables);
    tc.resetOrder();
    return order === "11" && cats === "Food & Kitchen|World" && merged && tc.categoryName("Food & Ingredients") === "Food & Kitchen" && tc.categoryName("World") === "World" && !!cv;
  })());
  check("picking a colour re-tints the table header in place (data-tile) and Reset returns to the automatic one", (() => {
    const tc = window.RaumeStudy.tableCustom;
    const sec = document.querySelector('#vocabulary .table-section[data-table="3"]');
    // A change can rebuild the directory, so look the link up fresh each time.
    const link = () => document.querySelector('#tindexMenu a[data-target="3"]');
    const before = sec.dataset.tile;
    tc.setColor("3", "purple");
    const during = sec.dataset.tile, linkDuring = link().dataset.tile;
    tc.setColor("3", "");
    return before === "green" && during === "purple" && linkDuring === "purple" && sec.dataset.tile === "green" && link().dataset.tile === "green";
  })());
  check("every table-index link carries the same coloured icon tile as its table", [...document.querySelectorAll("#tindexMenu a[data-target]")].every(a => {
    const sec = document.querySelector('#vocabulary .table-section[data-table="' + a.dataset.target + '"]');
    return !!a.querySelector(".tindex-icon svg") && !!a.dataset.tile && !!sec && a.dataset.tile === sec.dataset.tile;
  }));
  check("the icon picker offers an Auto pill plus one swatch per hue, and a swatch applies without closing it", (() => {
    const chosen = [];
    window.RaumeStudy.iconPicker.open("coffee", () => {}, null, { color: "", autoColor: () => "green", onColor: (k) => chosen.push(k), resettable: false });
    const root = document.querySelector(".icon-picker-root");
    const swatches = [...root.querySelectorAll(".swatch")];
    const auto = root.querySelector(".swatch-auto");
    const clay = root.querySelector('.swatch[data-color="clay"]');
    clay.click();
    const stillOpen = !root.hidden && clay.classList.contains("selected") && !auto.classList.contains("selected");
    const resetHidden = root.querySelector(".icon-picker-remove").hidden === true;
    window.RaumeStudy.iconPicker.close();
    return swatches.length === 1 + ic.colors.length && auto.classList.contains("selected") === false && chosen.join() === "clay" && stillOpen && resetHidden;
  })());
  check("sign-in merges local customisations with the account (account wins per table, local-only kept + pushed up)", (() => {
    const tc = window.RaumeStudy.tableCustom;
    const secs = [...document.querySelectorAll("#vocabulary .table-section[data-table]")];
    const a = secs[0].dataset.table, b = secs[1].dataset.table;
    tc.setIcon(a, "coffee");        // local + on the account -> account should win
    tc.setIcon(b, "leaf");          // local only -> should survive sign-in
    let pushed = null;
    tc.setRemotePush((obj) => { pushed = obj; });
    tc.applyRemote({ [a]: { icon: "star" } });
    const ok = tc.iconOf(a) === "star"
      && tc.iconOf(b) === "leaf"
      && !!(pushed && pushed[b] && pushed[b].icon === "leaf")
      && /viewBox="0 0 24 24"/.test(secs[0].querySelector(".section-icon").innerHTML);
    tc.setRemotePush(null);
    tc.clear(a); tc.clear(b);
    return ok && tc.iconOf(a) === "" && tc.iconOf(b) === "";
  })());

  console.log("Default landing page is Vocabulary");
  check("vocabulary page is visible on load", document.getElementById("vocabPage").hidden === false);
  check("flashcards page starts hidden", document.getElementById("flashcardsPage").hidden === true);
  check("the reference pages carry a real <h1> naming the active section -- shown on screen at phone width only (desktop's top nav already names it), but visually-hidden rather than display:none on desktop so it still gives a screen reader an entry point there", (() => {
    const t = document.getElementById("screenTitle");
    const base = allCssRules.find(r => r.selectorText === ".screen-title");
    return !!t && t.tagName === "H1" && t.textContent === "Vocabulary" && !!base && base.style.display !== "none" && base.style.position === "absolute" && base.style.clip === "rect(0px, 0px, 0px, 0px)";
  })());
  check("every other screen's own title is a real <h1> too (Practice, Customise, Help)", (() => {
    const flashTitle = document.querySelector(".page-flashcards h1");
    return !!flashTitle && flashTitle.textContent === "Practice"
      && document.querySelector(".page-help h1").textContent === "Help";
  })());
  check("on a phone the main nav is a glass tab bar fixed to the bottom edge, full width, the selected tab in the section tint with no highlight; desktop keeps the sticky top nav", (() => {
    const base = allCssRules.find(r => r.selectorText === ".site-nav");
    const phoneRules = allCssRules.filter(r => r.media && /max-width:\s*640px/.test(r.media.mediaText)).flatMap(r => [...r.cssRules]);
    const phone = phoneRules.some(x => x.selectorText === ".site-nav" && x.style.position === "fixed" && ["left", "right", "bottom"].every(side => parseFloat(x.style[side]) === 0) && !x.style.borderRadius)
      && phoneRules.some(x => x.selectorText === ".site-nav" && /blur/.test(x.style.backdropFilter || x.style.getPropertyValue("-webkit-backdrop-filter")))
      && phoneRules.some(x => x.selectorText === ".site-nav-link.active" && /none/.test(x.style.background));
    return !!base && base.style.position === "sticky" && !!phone
      && /viewport-fit=cover/.test(document.querySelector('meta[name="viewport"]').content);
  })());
  check("on a wide window the masthead is a sidebar anchored to the leading edge, the tabs as rows in it -- nothing floats", (() => {
    const wide = allCssRules.filter(r => r.media && /min-width:\s*900px/.test(r.media.mediaText) && /min-height:\s*501px/.test(r.media.mediaText)).flatMap(r => [...r.cssRules]);
    return wide.some(x => x.selectorText === ".site-nav" && x.style.flexDirection === "column" && x.style.boxShadow === "none")
      && wide.some(x => x.selectorText === ".masthead" && x.style.flexDirection === "column" && x.style.gridColumn === "1")
      && wide.some(x => x.selectorText === ".app-frame > .app" && x.style.gridColumn === "2");
  })());
  check("the sidebar glyph hides the sidebar and shows it again, remembered on the device", (() => {
    const t = document.getElementById("sidebarToggle"), root = document.documentElement;
    if (!t || t.getAttribute("aria-label") !== "Hide sidebar") return false;
    t.click();
    const hidden = root.getAttribute("data-sidebar") === "hidden" && t.getAttribute("aria-label") === "Show sidebar" && window.localStorage.getItem("raume-sidebar") === "hidden";
    t.click();
    return hidden && !root.hasAttribute("data-sidebar") && t.getAttribute("aria-label") === "Hide sidebar" && window.localStorage.getItem("raume-sidebar") === null;
  })());
  check("each tab carries an icon (a CSS mask on ::before), so the JS-built nav markup is unchanged", (() => {
    const phone = allCssRules.find(r => r.media && /max-width:\s*640px/.test(r.media.mediaText)
      && [...r.cssRules].some(x => x.selectorText === ".site-nav-link::before"));
    if (!phone) return false;
    const rules = [...phone.cssRules].map(x => x.selectorText || "");
    return ["vocabulary", "kanji"].every(sec => rules.some(t => t.includes('data-section="' + sec + '"') && t.includes("::before")))
      && ["notes", "flashcards"].every(pg => rules.some(t => t.includes('data-page="' + pg + '"') && t.includes("::before")))
      && document.querySelectorAll("#siteNav .site-nav-link").length === 4
      && !rules.some(t => t.includes('data-section="grammar"'));
  })());
  check("the Vocabulary nav link starts active", document.querySelector('#siteNav .site-nav-link[data-section="vocabulary"]').classList.contains("active"));
  check("only the Vocabulary section's tables are shown", [...document.querySelectorAll("#vocabulary .table-section")].every(s => s.classList.contains("page-hidden") === (s.dataset.section !== "vocabulary")));
  check("there's no Grammar section any more: its word tables are Vocabulary's Word Types and Small Words", !document.querySelector('.table-section[data-category="Grammar"], .table-section[data-section="grammar"], .site-nav-link[data-section="grammar"]')
    && ["Word Types", "Small Words"].every(c => { const t = [...document.querySelectorAll('.table-section[data-category="' + c + '"]')]; return t.length >= 3 && t.every(x => x.dataset.section === "vocabulary"); }));
  check("there's no Travel section any more", !document.querySelector('.table-section[data-category="Travel"], .table-section[data-section="travel"], .site-nav-link[data-section="travel"]'));
  check("there's no Phrases section any more", !document.querySelector('.table-section[data-category="Phrases"], .site-nav-link[data-section="phrases"]'));
  check("every other category belongs to the vocabulary section", [...document.querySelectorAll(".table-section")].filter(s => !/^N\d Kanji$/.test(s.dataset.category)).every(s => s.dataset.section === "vocabulary"));

  console.log("Vocabulary section: content-category sub-headings + table-index dropdown");
  const catHeads = [...document.querySelectorAll('#vocabulary .cat-heading[data-section="vocabulary"]')];
  check("a sub-heading per Vocabulary category (Around Town / Food & Kitchen / Numbers & Counting / People & Daily Life / Small Words / Time & Calendar / Word Types / World)", catHeads.map(h => h.dataset.category).join("|") === "Around Town|Food & Kitchen|Numbers & Counting|People & Daily Life|Small Words|Time & Calendar|Word Types|World");
  check("sub-headings are visible on the Vocabulary page", catHeads.every(h => !h.classList.contains("page-hidden")));
  check("a category header folds its group of tables away and the fold is remembered, then unfolds again", (() => {
    const h = catHeads[0], cat = h.dataset.category, btn = h.querySelector(".cat-fold");
    const tables = [...document.querySelectorAll("#vocabulary .table-section")].filter(s => s.dataset.category === cat);
    btn.click();
    const folded = h.classList.contains("cat-folded") && btn.getAttribute("aria-expanded") === "false"
      && tables.length > 0 && tables.every(s => s.classList.contains("cat-folded"))
      && JSON.parse(readLocalStorage("raume-folded-categories") || "[]").includes(cat);
    btn.click();
    return folded && !h.classList.contains("cat-folded") && btn.getAttribute("aria-expanded") === "true"
      && tables.every(s => !s.classList.contains("cat-folded")) && readLocalStorage("raume-folded-categories") === null;
  })());
  check("the reading column and its category rules share one width cap", (() => {
    const mw = el => window.getComputedStyle(el).maxWidth;
    const table = mw(document.querySelector("#vocabulary .table-section"));
    return table && table !== "none" && mw(catHeads[0]) === table;
  })());
  console.log("Options sheet (the sticky bar is just search + one Options button)");
  const optionsBtn = document.getElementById("optionsBtn");
  const optionsSheet = document.getElementById("optionsSheet");
  const optionsOn = () => optionsBtn.classList.contains("is-on");
  check("the sticky toolbar's bar holds only the search field and the Tables and Options buttons", (() => {
    const bar = document.querySelector(".vocab-toolbar .vocab-bar");
    const kids = [...bar.children].map(c => c.className.split(" ")[0]);
    const cap = bar.querySelector(":scope > .bar-capsule");
    return !!bar && kids.includes("search-box") && !!cap
      && !!cap.querySelector(":scope > #tableIndex") && !!cap.querySelector(":scope > .options-btn")
      && !bar.querySelector(".view-mode");
  })());
  check("the Options button is labelled, announces a dialog, and starts collapsed", !!optionsBtn && optionsBtn.getAttribute("aria-label") === "Options" && optionsBtn.getAttribute("aria-haspopup") === "dialog" && optionsBtn.getAttribute("aria-expanded") === "false" && optionsSheet.hidden === true);
  check("no tinted edge while everything is at its default", !optionsOn());
  check("the sheet takes focus itself (tabindex -1), so a tap on a switch row's label keeps focus inside it and doesn't close it", optionsSheet.getAttribute("tabindex") === "-1");
  check("the column switches, Cover answers, Show polite, Expand all and Print live in the sheet", (() => {
    const inSheet = sel => !!optionsSheet.querySelector(sel);
    return ["japanese", "furigana", "english"].every(k => inSheet('.opt-switch input[data-col="' + k + '"]'))
      && inSheet("#selftestToggle") && inSheet("#politeToggle") && inSheet("#expandAllBtn")
      && inSheet('.print-scope[data-scope="section"]') && inSheet('.print-scope[data-scope="all"]')
      && optionsSheet.querySelector(".expand-bar #expandAllBtn");
  })());
  optionsBtn.click();
  check("tapping Options opens the sheet, flips aria-expanded and lifts the toolbar", optionsSheet.hidden === false && optionsBtn.getAttribute("aria-expanded") === "true" && document.querySelector(".vocab-toolbar").classList.contains("options-open") && document.getElementById("optionsScrim").hidden === false);
  document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  check("Esc closes it again", optionsSheet.hidden === true && optionsBtn.getAttribute("aria-expanded") === "false" && !document.querySelector(".vocab-toolbar").classList.contains("options-open"));
  optionsBtn.click();
  document.getElementById("vocabulary").click();
  check("a click outside the sheet closes it", optionsSheet.hidden === true);
  const tindexMenu = document.getElementById("tindexMenu");
  check("the table-index dropdown menu starts closed", tindexMenu.hidden === true);
  check("its trigger reports collapsed", document.querySelector(".tindex-trigger").getAttribute("aria-expanded") === "false");
  check("the trigger is a permanent button in the sticky search bar, not a row of its own above it",
    !!document.querySelector(".vocab-toolbar .vocab-bar #tableIndex .tindex-trigger") && document.querySelector(".tindex-trigger").hidden === false);
  check("the control is named 'Jump to a table' wherever that name is fixed", (() => {
    // The visible label is dynamic (it names the table I'm on); the tooltip
    // and the landmark aria-label are the fixed identifiers and must agree.
    return document.querySelector(".tindex-trigger").title === "Jump to a table"
      && document.getElementById("tableIndex").getAttribute("aria-label") === "Jump to a table";
  })());
  const vocPanel = document.querySelector('#tableIndex .tindex-panel[data-section="vocabulary"]');
  check("the Vocabulary panel is the visible one", !!vocPanel && !vocPanel.classList.contains("page-hidden"));
  check("it links every Vocabulary table by name", (() => {
    const links = [...vocPanel.querySelectorAll('a[data-target]')];
    const tables = [...document.querySelectorAll('.table-section[data-section="vocabulary"]')];
    return links.length === tables.length && links.every(a => document.getElementById('table-' + a.dataset.target));
  })());
  check("the Vocabulary panel groups links by category (8 groups, 8 labels)", vocPanel.querySelectorAll('.tindex-cat-group').length === 8 && vocPanel.querySelectorAll('.tindex-cat').length === 8);
  check("category labels are plain text, not expand/collapse buttons", [...vocPanel.querySelectorAll('.tindex-cat')].every(c => c.tagName !== "BUTTON" && !c.hasAttribute("aria-expanded")));
  check("the Kanji panel groups its links by level, N5 then N4", (() => {
    const g = document.querySelector('#tableIndex .tindex-panel[data-section="kanji"]');
    return g && [...g.querySelectorAll('.tindex-cat-name')].map(c => c.textContent).join() === "N5 Kanji,N4 Kanji" && !g.querySelector('.tindex-list');
  })());
  check("a section with more than five tables is marked for the two-column layout", vocPanel.classList.contains("tindex-panel--wide")
    && document.querySelector('#tableIndex .tindex-panel[data-section="kanji"]').classList.contains("tindex-panel--wide") === (document.querySelectorAll('.table-section[data-section="kanji"]').length > 5));
  check("clicking the trigger opens the menu", (() => {
    document.querySelector(".tindex-trigger").click();
    return tindexMenu.hidden === false && document.querySelector(".tindex-trigger").getAttribute("aria-expanded") === "true";
  })());
  check("clicking outside closes it", (() => { document.body.click(); return tindexMenu.hidden === true; })());
  check("every table lands collapsed, nothing presumed more relevant", (() => {
    const tables = [...document.querySelectorAll('#vocabulary .table-section[data-section="vocabulary"]:not(.page-hidden)')];
    return tables.length > 1 && tables.every(s => s.classList.contains("collapsed"));
  })());

  console.log("Top navigation");
  const navLinks = [...document.querySelectorAll("#siteNav .site-nav-link")];
  check("nav is Vocabulary / Kanji / Library / Practice", navLinks.map(l => l.textContent) .join(" ") === "Vocabulary Kanji Library Practice");
  check("the two reference sections carry data-section", navLinks.slice(0, 2).map(l => l.dataset.section).join(",") === "vocabulary,kanji");
  check("last nav item is Practice, at #practice", navLinks[navLinks.length - 1].dataset.page === "flashcards" && navLinks[navLinks.length - 1].getAttribute("href") === "#practice");
  check("no category is a top-level nav item", !navLinks.some(l => l.dataset.category));

  console.log("Sections behave like separate pages");
  const kanjiNav = document.querySelector('#siteNav .site-nav-link[data-section="kanji"]');
  kanjiNav.click();
  check("only Kanji tables are shown", [...document.querySelectorAll("#vocabulary .table-section")].every(s => s.classList.contains("page-hidden") === (s.dataset.section !== "kanji")));
  check("the Kanji table-index panel is now the visible one", (() => {
    const shown = [...document.querySelectorAll('#tableIndex .tindex-panel')].filter(t => !t.classList.contains("page-hidden"));
    return shown.length === 1 && shown[0].dataset.section === "kanji";
  })());
  check("the Kanji nav link is active", kanjiNav.classList.contains("active"));
  check("the search field is named for the section: Search kanji", document.getElementById("tableSearch").getAttribute("aria-label") === "Search kanji");
  check("the Vocabulary nav link is no longer active", !document.querySelector('#siteNav .site-nav-link[data-section="vocabulary"]').classList.contains("active"));
  check("Kanji has its levels' foldable sub-headings, N5 then N4, and no Vocabulary ones", [...document.querySelectorAll('#vocabulary .cat-heading:not(.page-hidden)')].map(h => h.dataset.category).join() === "N5 Kanji,N4 Kanji");
  check("tapping the section you're on while scrolled only scrolls back to the top", (() => {
    const realTo = window.scrollTo, calls = [];
    const searchInput = document.getElementById("tableSearch");
    window.scrollTo = (o) => calls.push(o);
    Object.defineProperty(window, "scrollY", { configurable: true, value: 600 });
    if (searchInput) searchInput.value = "keep";
    kanjiNav.click();
    const kept = !searchInput || searchInput.value === "keep";
    Object.defineProperty(window, "scrollY", { configurable: true, value: 0 });
    if (searchInput) searchInput.value = "";
    window.scrollTo = realTo;
    return calls.length === 1 && calls[0].top === 0 && kept && kanjiNav.classList.contains("active");
  })());

  console.log("Reference accessibility");
  check("headings nest: a Vocabulary category is an h2 named in full on its fold button (Around Town, 4 tables -- the count itself aria-hidden), its tables h3; Kanji tables are h2", (() => {
    const cat = document.querySelector('#vocabulary .cat-heading[data-category="Around Town"]');
    const n = [...document.querySelectorAll('#vocabulary .table-section[data-category="Around Town"]')].length;
    return cat.tagName === "H2" && cat.querySelector(".cat-fold").getAttribute("aria-label") === "Around Town, " + n + " tables"
      && cat.querySelector(".cat-heading-count").getAttribute("aria-hidden") === "true"
      && [...document.querySelectorAll('#vocabulary .table-section[data-section="vocabulary"] .section-title')].every(h => h.tagName === "H3")
      && [...document.querySelectorAll('#vocabulary .table-section[data-section="kanji"] .section-title')].every(h => h.tagName === "H2");
  })());
  check("Skip to content is the page's first focusable element and moves focus to <main> without changing the route", (() => {
    const skip = document.querySelector(".skip-link"), main = document.getElementById("main");
    const first = document.querySelector("a[href], button, input, [tabindex]:not([tabindex='-1'])");
    const hash = window.location.hash;
    skip.click();
    return first === skip && skip.getAttribute("href") === "#main" && main.tagName === "MAIN" && main.getAttribute("tabindex") === "-1"
      && document.activeElement === main && window.location.hash === hash;
  })());
  check("a table title row's focus ring rings the whole row, rounded -- not a square box around the title text", (() => {
    const r = allCssRules.find(x => x.selectorText === "#vocabulary .section-toggle:focus-visible::after");
    return !!r && r.style.borderRadius === "var(--radius-button-lg)" && /var\(--ring\)/.test(r.style.boxShadow)
      && allCssRules.some(x => x.selectorText === "#vocabulary .section-toggle:focus-visible" && x.style.outlineStyle === "none");
  })());
  check("focus rings show only while tabbing on a desktop: Tab turns them on, a click off, and no focus rule draws one in any other colour", (() => {
    const root = document.documentElement, was = root.hasAttribute("data-keys");
    document.body.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
    const on = root.hasAttribute("data-keys");
    document.body.dispatchEvent(new window.Event("pointerdown", { bubbles: true }));
    const off = !root.hasAttribute("data-keys");
    if (was) root.setAttribute("data-keys", "");
    const stray = allCssRules.filter(x => /:focus/.test(x.selectorText || "") && /2px solid|0 0 0 2px/.test(x.style.outline + x.style.boxShadow) && !/--ring/.test(x.style.outline + x.style.boxShadow));
    return on && off && stray.length === 0 && allCssRules.some(x => x.selectorText === "body" && x.style.getPropertyValue("--ring").trim() === "transparent");
  })());
  check("the phone tab bar takes its own denser glass fill (--tabbar-bg), solid under Reduce Transparency", (() => {
    return allCssRules.some(x => x.selectorText === ".site-nav" && /--tabbar-bg/.test(x.style.background))
      && allCssRules.some(x => /prefers-reduced-transparency/.test((x.parentRule && x.parentRule.conditionText) || (x.parentRule && x.parentRule.media && x.parentRule.media.mediaText) || "") && x.style.getPropertyValue("--tabbar-bg").trim() === "var(--paper)");
  })());

  console.log("Romaji reveal");
  const saltRow = document.querySelector('#vocabulary .table-section:not(:is([data-category="Word Types"], [data-category="Small Words"])) tbody tr .jpword[data-romaji="shio"]').closest("tr");
  check("romaji sits behind a tap on the word itself, hidden until then", (() => {
    const jpword = saltRow.cells[0].querySelector('.jpword[data-romaji]');
    return !!jpword && !jpword.classList.contains('jp-romaji-on');
  })());
  check(".jpword[data-romaji]::after is hidden until revealed (display:none by default)", (() => {
    const r = allCssRules.find(x => x.selectorText === ".jpword[data-romaji]::after");
    return !!r && r.style.display === "none";
  })());
  check("the whole-word reveal has no :hover trigger -- click/tap only, unlike .kr/.particle below", (() => {
    return !allCssRules.some(r => r.selectorText === ".jpword[data-romaji]:hover::after" || r.selectorText === ".jpword:hover::after");
  })());
  check("a katakana's or particle's own reading shows for a mouse only -- a tap opens the word's romaji and nothing on top of it", (() => {
    const shows = allCssRules.filter(r => r.selectorText && /(\.kr|\.particle)\S*::(after|before)/.test(r.selectorText) && r.style.opacity === "1");
    return shows.length === 3 && shows.every(r => r.parentRule && r.parentRule.media && /hover:\s*hover/.test(r.parentRule.media.mediaText));
  })());
  check("every :hover rule sits behind a (hover: …) media query -- iOS leaves a tapped element stuck in :hover, so an ungated one keeps a tapped row or tab highlighted", (() => {
    // Gated = inside (hover: hover), or a (hover: none)-only query (an
    // override for touch); a list like "(hover: none), (max-width: 640px)"
    // also matches a narrow mouse window, so it doesn't count.
    const gated = r => {
      for (let p = r.parentRule; p; p = p.parentRule) {
        const m = p.media && p.media.mediaText;
        if (m && (/\(hover:\s*hover\)/.test(m) || (/\(hover:\s*none\)/.test(m) && !m.includes(",")))) return true;
      }
      return false;
    };
    const loose = allCssRules.filter(r => r.selectorText && /:hover/.test(r.selectorText) && !gated(r)).map(r => r.selectorText);
    if (loose.length) console.log("    ungated :hover:", loose.slice(0, 5).join(" | "));
    return loose.length === 0;
  })());
  check("one button per job: every primary carries the shared one-action size (fc-btn-block), every Done is the shared done-btn (a confirm sheet's Done row aside), and no selector list sizes buttons by hand", (() => {
    const jsFiles = [];
    const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f); else if (f.endsWith(".js")) jsFiles.push(f);
    });
    walk(path.resolve("js"));
    const bad = [];
    jsFiles.forEach(f => {
      const src = fs.readFileSync(f, "utf8");
      (src.match(/["'][^"'\n]*\bfc-btn-primary\b[^"'\n]*["']/g) || [])
        .filter(c => !/^["']\./.test(c) && !/\bfc-btn-block\b/.test(c)).forEach(c => bad.push(path.basename(f) + ": " + c));
      (src.match(/<button[^>]*>Done<\/button>/g) || [])
        .filter(b => !/\bdone-btn\b|\bios-confirm-cancel\b/.test(b)).forEach(b => bad.push(path.basename(f) + ": " + b));
    });
    if (bad.length) console.log("    stray buttons:", bad.slice(0, 4).join(" | "));
    const sizeRules = allCssRules.filter(r => r.selectorText && /min-height:\s*40px/.test(r.style.cssText)
      && /\.fc-btn/.test(r.selectorText) && r.selectorText.split(",").length > 2);
    return bad.length === 0 && sizeRules.length === 0
      && allCssRules.some(r => r.selectorText === ".fc-btn-block" && r.style.minHeight === "40px")
      // Every other action is the one white button: one rule, 44pt to a finger.
      && allCssRules.some(r => /^\.fc-btn, \.done-btn, \.fc-titlebar-btn, \.tpick-cancel/.test(r.selectorText || "") && /--word-fill/.test(r.style.cssText) && /--word-lift/.test(r.style.cssText))
      && allCssRules.some(r => /\.done-btn::after/.test(r.selectorText || ""));
  })());
  check("clicking the Japanese word reveals its romaji (touch path) and toggles the pinned state", (() => {
    const jpword = saltRow.querySelector('td.jp .jpword[data-romaji]');
    jpword.click();
    const opened = jpword.classList.contains('jp-romaji-on');
    jpword.click();
    return opened && !jpword.classList.contains('jp-romaji-on');
  })());
  check("Options › Show › Romaji: off by default; on shows every row's romaji, lights the button's edge and is remembered; off again restores it", (() => {
    const sw = document.getElementById("romajiToggle"), lit = () => document.getElementById("optionsBtn").classList.contains("is-on");
    const rule = allCssRules.find(r => r.selectorText === "body.show-romaji .vocab .jpword[data-romaji]:not(.jp-romaji-hit)::after");
    const offAtStart = !!sw && sw.closest("#optionsSheet") && sw.matches('input[type="checkbox"][switch].set-switch') && !sw.checked && !document.body.classList.contains("show-romaji");
    sw.click();
    const on = document.body.classList.contains("show-romaji") && sw.checked
      && lit() && readLocalStorage("raume-show-romaji") === "1";
    sw.click();
    const off = !document.body.classList.contains("show-romaji") && !lit() && readLocalStorage("raume-show-romaji") === "0";
    return offAtStart && on && off && !!rule && rule.style.display === "block";
  })());
  check("Options synced from another device apply at once (romaji, polite, JLPT level, a folded category), then back", (() => {
    const cat = catHeads[0].dataset.category, ls = window.localStorage;
    const fire = () => document.dispatchEvent(new window.CustomEvent("raume:prefs-applied"));
    ls.setItem("raume-show-romaji", "1"); ls.setItem("raume-show-polite", "1"); ls.setItem("raume-jlpt-filter", "5");
    ls.setItem("raume-folded-categories", JSON.stringify([cat])); fire();
    const on = document.body.classList.contains("show-romaji") && document.getElementById("romajiToggle").checked
      && document.body.classList.contains("show-polite") && document.body.dataset.jlptFilter === "5"
      && document.getElementById("levelValue").textContent === "N5" && catHeads[0].classList.contains("cat-folded");
    ls.setItem("raume-show-romaji", "0"); ls.setItem("raume-show-polite", "0"); ls.removeItem("raume-jlpt-filter");
    ls.removeItem("raume-folded-categories"); fire();
    return on && !document.body.classList.contains("show-romaji") && !document.body.classList.contains("show-polite")
      && !document.body.dataset.jlptFilter && !catHeads[0].classList.contains("cat-folded");
  })());
  check("a romaji-only match tints the kanji whose reading it spells, never the furigana, adds no romaji line, and clears with the query (shi -> 塩)", (() => {
    const input = document.getElementById("tableSearch");
    input.value = "shi";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    const jpword = saltRow.querySelector('.jpword[data-romaji]');
    const marks = [...jpword.querySelectorAll('rb mark.search-hit')].map(m => m.textContent);
    const hit = !saltRow.classList.contains("search-hidden") && marks.join("|") === "塩"
      && !jpword.querySelector('.jp-romaji-line') && !jpword.querySelector('rt mark');
    input.value = "";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    return hit && !jpword.querySelector('mark');
  })());
  check("a reading match tints the word as written: sukoshi -> 少し in もう少し安いの、ある？, the furigana untinted", (() => {
    const input = document.getElementById("tableSearch");
    input.value = "sukoshi";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    const row = document.querySelector('#vocabulary tr[data-vocab-id="v1152"]:not(.search-hidden)');
    const marks = row ? [...row.querySelectorAll("td.jp mark.search-hit")].map(m => m.textContent).join("") : "";
    const ok = marks === "少し" && !row.querySelector("td.jp rt mark");
    input.value = "";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    return ok;
  })());
  check("an iPhone's curly apostrophe searches like a straight one (o’clock finds the o'clock rows)", (() => {
    const input = document.getElementById("tableSearch");
    const count = q => {
      input.value = q;
      input.dispatchEvent(new window.Event("input", { bubbles: true }));
      return document.querySelectorAll('#vocabulary tbody tr:not(.search-hidden)').length;
    };
    const straight = count("o'clock"), curly = count("o’clock");
    count("");
    return straight > 0 && curly === straight;
  })());
  check("a Japanese keyboard's full-width letters search like plain ones (ｔａｂｅ finds the tabe rows)", (() => {
    const input = document.getElementById("tableSearch");
    const count = q => {
      input.value = q;
      input.dispatchEvent(new window.Event("input", { bubbles: true }));
      return document.querySelectorAll('#vocabulary tbody tr:not(.search-hidden)').length;
    };
    const plain = count("tabe"), wide = count("ｔａｂｅ");
    count("");
    return plain > 0 && wide === plain;
  })());
  check("a phone's small title bar: aria-hidden, fixed, lets taps through while clear and takes them once shown, a pushed screen's back row kept in it, and its height reserved under the sticky search bar, searching or not", (() => {
    const bar = document.getElementById("compactTitle");
    const phone = allCssRules.filter(r => r.media && /max-width: 640px/.test(r.media.mediaText)).flatMap(r => [...r.cssRules]);
    const rule = sel => phone.find(r => r.selectorText === sel);
    const base = rule(".compact-title"), root = rule(":root"), search = rule("body.is-searching");
    return !!bar && bar.getAttribute("aria-hidden") === "true"
      && !!base && base.style.position === "fixed" && base.style.pointerEvents === "none"
      && !!rule("body.title-collapsed .compact-title") && rule("body.title-collapsed .compact-title").style.pointerEvents === "auto"
      && (rule(".page > .fc-back, .page-notes .notes-nav, .page-customize > .cz-nav") || {}).style?.position === "sticky"
      && phone.some(r => r.selectorText === "body.table-screen #vocabulary .table-section.screen-open > .section-head" && r.style.position === "sticky")
      && !!root && /--compact-h/.test(root.style.getPropertyValue("--nav-h"))
      && !search
      && allCssRules.some(r => r.selectorText === ".compact-title" && !r.media && r.style.display === "none");
  })());
  check("the search field opens nothing over the page, and Return puts the keyboard away with the results left showing", (() => {
    const input = document.getElementById("tableSearch");
    input.focus();
    const bare = input.closest(".search-box").children.length === 3;
    input.value = "rice"; input.dispatchEvent(new window.Event("input", { bubbles: true }));
    input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    const done = document.activeElement !== input && document.body.classList.contains("is-searching")
      && !!document.querySelector("#vocabulary .table-section:not(.search-hidden) tbody tr:not(.search-hidden)");
    input.value = ""; input.dispatchEvent(new window.Event("input", { bubbles: true }));
    return bare && done;
  })());
  check("search finds a verb's polite form, a kanji word by its kana reading, romaji typed without long vowels or in keyboard spellings (mid-sentence too), and English only where a word starts", (() => {
    const input = document.getElementById("tableSearch");
    const firstJp = q => {
      input.value = q;
      input.dispatchEvent(new window.Event("input", { bubbles: true }));
      return [...document.querySelectorAll('#vocabulary tbody tr[data-vocab-id]:not(.search-hidden)')].map(r => {
        const c = r.querySelector("td.jp").cloneNode(true);
        c.querySelectorAll(".visually-hidden, rt, .jp-romaji-line").forEach(n => n.remove());
        return c.textContent.replace(/\s+/g, "");
      });
    };
    const polite = firstJp("tabemasu"), reading = firstJp("たべもの"), shoyu = firstJp("shoyu"), kohi = firstJp("kohi"), mittu = firstJp("mittu"), eat = firstJp("eat"), honnya = firstJp("honnya"), toukyou = firstJp("toukyou");
    firstJp("たべもの");
    const shown = [...document.querySelectorAll('#vocabulary tbody tr:not(.search-hidden)')];
    const readingTinted = shown.some(r => r.querySelector('rb mark.search-hit')) && !shown.some(r => r.querySelector('rt mark'));
    firstJp("");
    return polite.some(t => t.includes("食べます")) && reading.length === 1 && reading[0].startsWith("食べ物") && readingTinted
      && shoyu.some(t => t.startsWith("醤油")) && kohi.some(t => t.startsWith("コーヒー")) && mittu.some(t => t.startsWith("三つ"))
      && honnya.some(t => t.startsWith("本屋")) && eat.some(t => t.startsWith("食べる")) && !eat.some(t => t.startsWith("温める"))
      && toukyou.some(t => t.startsWith("来週")) && toukyou.some(t => t.startsWith("この電車"));
  })());
  check("a search pasted in split or half-width kana finds what the typed one does", (() => {
    const input = document.getElementById("tableSearch");
    const found = q => {
      input.value = q;
      input.dispatchEvent(new window.Event("input", { bubbles: true }));
      return [...document.querySelectorAll('#vocabulary tbody tr[data-vocab-id]:not(.search-hidden)')].map(r => r.dataset.vocabId).join();
    };
    const gakusei = found("がくせい"), split = found("がくせい".normalize("NFD")), pan = found("パン"), half = found("ﾊﾟﾝ");
    found("");
    return !!gakusei && split === gakusei && !!pan && half === pan;
  })());
  check("an English word that folds like romaji doesn't drag in every reading it would start: see finds 見る first and not 千 (sen); sit finds to sit down first, then only meanings with a word starting sit (situation)", (() => {
    const input = document.getElementById("tableSearch");
    const meanings = q => {
      input.value = q;
      input.dispatchEvent(new window.Event("input", { bubbles: true }));
      return [...document.querySelectorAll('#vocabulary tbody tr:not(.search-hidden) .meaning-text')].map(m => m.textContent);
    };
    const see = meanings("see"), sit = meanings("sit"), koohii = meanings("koohii");
    meanings("");
    return /^to see/.test(see[0] || "") && !see.includes("1,000") && /^to sit \(?down\)?$/.test(sit[0]) && sit.every(m => /\bsit/i.test(m)) && koohii.includes("coffee");
  })());
  check("one of a word's two readings typed whole is an exact match: yon finds 四 (yon / shi) before 羊肉 (yōniku)", (() => {
    const input = document.getElementById("tableSearch");
    input.value = "yon";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    const found = [...document.querySelectorAll('#vocabulary tbody tr:not(.search-hidden) .meaning-text')].map(m => m.textContent.trim());
    input.value = "";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    return found[0] === "four, 4" && found.indexOf("lamb, mutton") > 0;
  })());
  check("a reading split over furigana and okurigana tints the word as written (ookii -> 大きい, おお untinted)", (() => {
    const input = document.getElementById("tableSearch");
    input.value = "ookii";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    const w = document.querySelector('#vocabulary .jpword[data-romaji="ōkii"]');
    const marks = w ? [...w.querySelectorAll('mark.search-hit')].map(m => m.textContent).join("") : "";
    const rtTinted = !!(w && w.querySelector("rt mark"));
    input.value = "";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    return marks === "大きい" && !rtTinted;
  })());
  check("a doubled vowel matches the long-vowel mark: koohii tints コーヒー itself, no romaji line", (() => {
    const input = document.getElementById("tableSearch");
    input.value = "koohii";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    const w = document.querySelector('#vocabulary .jpword[data-romaji="kōhī"]');
    const units = w ? [...w.querySelectorAll('.kr')] : [];
    const ok = units.length > 0 && units.every(u => u.classList.contains("search-hit")) && !w.querySelector('.jp-romaji-line');
    input.value = "";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    return ok;
  })());
  check("a kanji found by romaji marks the reading it spells, with no extra romaji line (mizu -> みず on 水)", (() => {
    const input = document.getElementById("tableSearch");
    input.value = "mizu";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    const tile = [...document.querySelectorAll("#vocabulary .vocab-kanji tr.kanji-tile")].find(r => r.querySelector(".kanji-char").textContent === "水");
    const marks = tile ? [...tile.querySelectorAll(".kanji-readings mark.search-hit")].map(m => m.textContent) : [];
    const ok = !!tile && !tile.classList.contains("search-hidden") && marks.join("|") === "みず" && !tile.querySelector(".jp-romaji-line");
    input.value = "";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    return ok && !tile.querySelector(".kanji-readings mark");
  })());
  check("a kanji's katakana reading is found typed in hiragana, and marked as shown (えき -> エキ on 駅)", (() => {
    const input = document.getElementById("tableSearch");
    input.value = "えき";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    const tile = [...document.querySelectorAll("#vocabulary .vocab-kanji tr.kanji-tile")].find(r => r.querySelector(".kanji-char").textContent === "駅");
    const marks = tile ? [...tile.querySelectorAll(".kanji-readings mark.search-hit")].map(m => m.textContent) : [];
    const ok = !!tile && !tile.classList.contains("search-hidden") && marks.join("|") === "エキ";
    input.value = "";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    return ok;
  })());

  console.log("\"Show polite\" only appears where verb rows are actually visible");
  check("hidden on Vocabulary while Verbs is closed", (() => {
    document.querySelector('#siteNav .site-nav-link[data-section="vocabulary"]').click();
    return document.getElementById("politeToggle").closest(".opt-row").hidden === true;
  })());
  check("shown once the Verbs table is expanded", (() => {
    const verbs = [...document.querySelectorAll('#vocabulary .table-section:not(.page-hidden)')]
      .find(s => s.querySelector('.verb-form'));
    verbs.querySelector('.section-toggle').click();
    return document.getElementById("politeToggle").closest(".opt-row").hidden === false;
  })());

  console.log("Directory shows aligned counts");
  check("every table link carries an entry count", [...document.querySelectorAll('#tindexMenu .tindex-panel[data-section="vocabulary"] a[data-target]')].every(a => /^\d+$/.test(a.querySelector('.tindex-count')?.textContent || "")));
  check("category labels carry a table count", [...document.querySelectorAll('#tindexMenu .tindex-panel[data-section="vocabulary"] .tindex-cat')].every(c => /^\d+$/.test(c.querySelector('.tindex-count')?.textContent || "")));

  console.log("URL hash routing");
  window.location.hash = "#grammar";
  window.dispatchEvent(new window.Event("popstate"));
  check("#grammar, an old link, lands on Vocabulary (Grammar folded into it)", document.body.dataset.activeSection === "vocabulary");

  {
    // Grammar is a way to filter the sentences, never a list of its own.
    window.location.hash = "#grammar/want";
    window.dispatchEvent(new window.Event("popstate"));
    check("...as does a grammar point's old address, and no Grammar list is left in Vocabulary", document.body.dataset.activeSection === "vocabulary" && !document.getElementById("vocabPage").hidden
      && ![...document.querySelectorAll(".page-vocab .cat-heading-name")].some(h => h.textContent === "Grammar"));
  }
  const advId = [...document.querySelectorAll('.table-section:is([data-category="Word Types"], [data-category="Small Words"])')].find(s => s.querySelector('.section-title-text').textContent === "Adjectives").dataset.table;
  window.location.hash = "#table-" + advId;
  window.dispatchEvent(new window.Event("popstate"));
  check("#table-N reveals and expands that table", (() => {
    const s = document.querySelector('.table-section[data-table="' + advId + '"]');
    return !s.classList.contains("page-hidden") && !s.classList.contains("collapsed") && document.body.dataset.activeSection === "vocabulary";
  })());
  check("...as its own screen: only that table shows, under one toolbar row of back, name, count, the counted filter menu and Study, no search bar", (() => {
    const s = document.querySelector('.table-section[data-table="' + advId + '"]');
    const others = [...document.querySelectorAll('#vocabulary .table-section[data-section="vocabulary"]')].filter(x => x !== s);
    const box = s.querySelector(":scope > .tscreen"), head = s.querySelector(":scope > .section-head");
    return document.body.classList.contains("table-screen") && s.classList.contains("screen-open")
      && others.every(x => x.classList.contains("page-hidden")) && !!s.querySelector(".tscreen-back")
      && !!box && !!box.querySelector(".tscreen-bar") && head.querySelector(":scope > .controls > .tscreen-study").textContent === "Study"
      && /^\d+$/.test(s.querySelector('.tscreen-filter [data-sfilter="all"] .filter-menu-n').textContent)
      && s.querySelectorAll(".tscreen-filter [data-sfilter]").length === 4 && !head.querySelector("[style]")
      && /^\d+ words?/.test(head.querySelector(":scope > .tscreen-sub").textContent)
      && window.getComputedStyle(s.querySelector(".tscreen-filter")).display !== "none"
      && window.getComputedStyle(document.querySelector(".vocab-toolbar")).display === "none";
  })());
  check("its title isn't a tap target there, so nothing covers ‹", allCssRules.some(r =>
    r.selectorText === "body.table-screen #vocabulary .table-section.screen-open .section-toggle::after" && r.style.content === "none"));
  check("its New and Not known filters hide known rows, on paper too, and All brings them back", (() => {
    const s = document.querySelector('.table-section[data-table="' + advId + '"]');
    const row = s.querySelector("tbody tr[data-vocab-id]");
    row.classList.add("known-row");
    window.RaumeStudy.vocab.refreshTableScreen();
    s.querySelector('.tscreen-filter [data-sfilter="new"]').click();
    const hidden = s.dataset.stateFilter === "new" && window.getComputedStyle(row).display === "none"
      && window.RaumeStudy.vocab.screenStudyIds(s).indexOf(row.dataset.vocabId) < 0
      && s.querySelector(".tscreen-filter .options-btn").classList.contains("is-on")
      && /^New · /.test(s.querySelector(".tscreen-sub").textContent);
    s.querySelector('.tscreen-filter [data-sfilter="unknown"]').click();
    const other = s.querySelectorAll("tbody tr[data-vocab-id]")[1];
    const unknown = s.dataset.stateFilter === "unknown" && window.getComputedStyle(row).display === "none"
      && window.getComputedStyle(other).display !== "none"
      && window.RaumeStudy.vocab.screenStudyIds(s).indexOf(other.dataset.vocabId) >= 0
      && /^Not known · /.test(s.querySelector(".tscreen-sub").textContent);
    const onPaper = allCssRules.some(r => (r.selectorText || "").includes('[data-state-filter="unknown"]') && !r.parentRule);
    s.querySelector('.tscreen-filter [data-sfilter="all"]').click();
    row.classList.remove("known-row");
    window.RaumeStudy.vocab.refreshTableScreen();
    return hidden && unknown && onPaper && window.getComputedStyle(row).display !== "none";
  })());
  check("its search narrows only that table's rows, marks the hit, feeds Study, and a miss shows the empty state", (() => {
    const s = document.querySelector('.table-section[data-table="' + advId + '"]');
    const field = s.querySelector(":scope > .section-head > .tscreen-find > .tscreen-search input");
    if (!field) return false;
    const rows = [...s.querySelectorAll("tbody tr[data-vocab-id]")];
    const shown = () => rows.filter(tr => window.getComputedStyle(tr).display !== "none");
    const word = window.RaumeStudy.vocab.tableRows(advId)[0].english.split(",")[0].trim();
    field.value = word;
    window.RaumeStudy.vocab.refreshTableScreen();
    const narrowed = shown().length >= 1 && shown().length < rows.length && !!s.querySelector("tbody mark.search-hit")
      && window.RaumeStudy.vocab.screenStudyIds(s).length === shown().length && / found$/.test(s.querySelector(".tscreen-sub").textContent);
    field.value = "zzzq";
    window.RaumeStudy.vocab.refreshTableScreen();
    const none = shown().length === 0 && !document.getElementById("searchEmpty").hidden && s.querySelector(".tscreen-study").disabled;
    field.value = "";
    window.RaumeStudy.vocab.refreshTableScreen();
    return narrowed && none && shown().length === rows.length && document.getElementById("searchEmpty").hidden && !s.querySelector("tbody mark.search-hit");
  })());
  check("words carrying class lessons add a Lessons group to its filter: one lesson, several (kept when I come back), then All lessons", (() => {
    const cv = window.RaumeStudy.customVocab;
    const made = cv.addRows(advId, cv.parseImport("茄(な)子(す)\tnasu\teggplant\t1\n大(だい)根(こん)\tdaikon\tradish\t2, 3").rows);
    window.location.hash = "#vocabulary";
    window.dispatchEvent(new window.Event("popstate"));
    window.location.hash = "#table-" + advId;
    window.dispatchEvent(new window.Event("popstate"));
    const s = document.querySelector('.table-section[data-table="' + advId + '"]');
    const rows = () => [...s.querySelectorAll("tbody tr[data-vocab-id]")];
    const shown = () => rows().filter(tr => window.getComputedStyle(tr).display !== "none");
    const items = [...s.querySelectorAll(".tscreen-filter [data-lesson]")].map(b => b.querySelector(".menu-item-tx").textContent + "=" + b.lastChild.textContent);
    const group = !!s.querySelector(".tscreen-filter .lesson-menu-head") && items.join("|") === "All lessons=" + rows().length + "|Lesson 1=1|Lesson 2=1|Lesson 3=1";
    s.querySelector('.tscreen-filter [data-lesson="2"]').click();
    const one = shown().length === 1 && shown()[0].dataset.vocabId === made[1].id && window.RaumeStudy.vocab.screenStudyIds(s).join() === made[1].id
      && /^Lesson 2 · 1 word/.test(s.querySelector(".tscreen-sub").textContent) && s.querySelector(".tscreen-filter .options-btn").classList.contains("is-on")
      && s.querySelector('.tscreen-filter [data-lesson="2"]').getAttribute("aria-checked") === "true";
    s.querySelector('.tscreen-filter [data-lesson="1"]').click();
    const two = shown().length === 2 && /^Lessons 1, 2 · 2 words/.test(s.querySelector(".tscreen-sub").textContent);
    // Left and opened again, the table keeps its lessons; a visit to one
    // lesson (a Dashboard ring) shows that one and leaves them saved.
    const go = h => { window.location.hash = h; window.dispatchEvent(new window.Event("popstate")); };
    const sub = () => s.querySelector(".tscreen-sub").textContent;
    go("#vocabulary"); go("#table-" + advId);
    const kept = shown().length === 2 && /^Lessons 1, 2 · /.test(sub());
    go("#vocabulary"); window.RaumeStudy.vocab.openTableFromPractice(advId, [3]);
    const visit = /^Lesson 3 · /.test(sub());
    go("#vocabulary"); go("#table-" + advId);
    const back = /^Lessons 1, 2 · /.test(sub());
    s.querySelector('.tscreen-filter [data-lesson="all"]').click();
    const cleared = readLocalStorage("raume-table-filters") === null;
    const all = shown().length === rows().length && !s.querySelector(".tscreen-filter .options-btn").classList.contains("is-on");
    cv.deleteRows(made.map(r => r.id));
    window.RaumeStudy.vocab.refreshTableScreen();
    const fresh = document.querySelector('.table-section[data-table="' + advId + '"]');
    const gone = !fresh.querySelector(".tscreen-filter [data-lesson]") && !fresh.querySelector(".tscreen-filter .lesson-menu-head");
    return made.length === 2 && group && one && two && kept && visit && back && cleared && all && gone;
  })());
  const verbsRouteId = [...document.querySelectorAll('.table-section:is([data-category="Word Types"], [data-category="Small Words"])')].find(s => s.querySelector('.section-title-text').textContent === "Verbs").dataset.table;
  window.location.hash = "#table-" + verbsRouteId;
  window.dispatchEvent(new window.Event("popstate"));
  check("routing straight to the Verbs table reveals \"Show polite\"", document.getElementById("politeToggle").closest(".opt-row").hidden === false);
  window.location.hash = "";
  window.dispatchEvent(new window.Event("popstate"));
  check("an empty hash routes back to Vocabulary", document.body.dataset.activeSection === "vocabulary");
  check("...and leaves the table's screen: the list is whole again, every table closed", !document.body.classList.contains("table-screen")
    && ![...document.querySelectorAll('#vocabulary .table-section[data-section="vocabulary"]')].some(x => x.classList.contains("page-hidden") || x.classList.contains("screen-open") || !x.classList.contains("collapsed")));
  window.location.hash = "#travel";
  window.dispatchEvent(new window.Event("popstate"));
  check("an old #travel link lands on Vocabulary", document.body.dataset.activeSection === "vocabulary");

  console.log("Theme toggle (System / Light / Dark cycle)");
  const themeBtn = document.getElementById("themeToggle");
  const themeChoice = () => document.documentElement.getAttribute("data-theme-choice");
  const themeResolved = () => document.documentElement.getAttribute("data-theme");
  check("starts following the system (no explicit choice)", themeChoice() === "system");
  themeBtn.click();
  check("first click pins an explicit Light", themeChoice() === "light" && themeResolved() === "light");
  themeBtn.click();
  check("second click goes Dark", themeChoice() === "dark" && themeResolved() === "dark");
  themeBtn.click();
  check("third click returns to System", themeChoice() === "system");
  check("the button shows the icon for the current mode", (() => {
    const vis = (sel) => window.getComputedStyle(themeBtn.querySelector(sel)).display !== "none";
    return vis(".theme-icon-system") && !vis(".theme-icon-light") && !vis(".theme-icon-dark");
  })());

  console.log("Phone account menu (one masthead button on a phone)");
  check("on a phone every pushed screen drops the account button: a table, Help, Customise, Practice's Settings / Stats, a note", allCssRules.some(r => r.selectorText
    && r.selectorText.includes("body.table-screen .masthead")
    && r.selectorText.includes("body:has(.page:not([hidden]) > .fc-back")
    && r.selectorText.includes(".page-notes:not([hidden]) .notes-nav")
    && r.selectorText.includes(".page-customize:not([hidden]) > .cz-nav")
    && r.style.display === "none"));
  const acctMenu = document.getElementById("accountMenu");
  check("the account menu starts hidden and lists Sign in (a guest; Account once signed in) / Help / Report a Problem / Support raume + an Appearance row", !!acctMenu && acctMenu.hidden
    && [...acctMenu.querySelectorAll(".account-menu-item:not([hidden]):not([data-practice-only]):not([data-menu-appearance]):not(.account-menu-choice)")].map(b => b.textContent.replace(/[›↗]/, "").trim()).join("|") === "Sign in|Help|Report a Problem|Support raume"
    && ![...acctMenu.querySelectorAll("[data-menu-go]:not([data-menu-go=support])")].some(b => /›/.test(b.textContent))
    && acctMenu.querySelector('[data-menu-go="signout"]').hidden
    && acctMenu.querySelector('a[href="https://ko-fi.com/raume"]').rel === "noopener"
    && acctMenu.querySelectorAll("[data-theme-set]").length === 3);
  window.RaumeStudy.vocab.toggleAccountMenu();
  check("opening it marks the account button expanded", !acctMenu.hidden && document.getElementById("accountToggle").getAttribute("aria-expanded") === "true");
  const themeRow = acctMenu.querySelector("[data-theme-open]"), themeList = document.getElementById("accountMenuThemes");
  check("Appearance is one row with its value, its choices folded", !!themeRow && themeList.hidden && !acctMenu.querySelector(".seg")
    && themeRow.querySelector("[data-theme-value]").textContent === "System" && themeRow.getAttribute("aria-expanded") === "false");
  themeRow.click();
  check("tapping it opens ticked System / Light / Dark rows, System ticked", !themeList.hidden && themeRow.getAttribute("aria-expanded") === "true"
    && [...themeList.querySelectorAll('[role="menuitemradio"]')].map(b => b.textContent.trim() + ":" + b.getAttribute("aria-checked")).join("|") === "System:true|Light:false|Dark:false");
  acctMenu.querySelector('[data-theme-set="dark"]').click();
  check("a pick applies at once, ticks it, shows it as the row's value, folds the choices and leaves the menu open", themeChoice() === "dark" && !acctMenu.hidden
    && acctMenu.querySelector('[data-theme-set="dark"]').getAttribute("aria-checked") === "true"
    && themeRow.querySelector("[data-theme-value]").textContent === "Dark" && themeList.hidden);
  acctMenu.querySelector('[data-theme-set="system"]').click();
  acctMenu.querySelector('[data-menu-go="help"]').click();
  check("a page item opens that page and closes the menu", acctMenu.hidden && document.body.dataset.activePage === "help");
  window.location.hash = "";
  window.dispatchEvent(new window.Event("popstate"));

  console.log("Jumping to a table from the dropdown");
  // On Vocabulary: open the menu, jump to Verbs, menu closes.
  document.querySelector('#siteNav .site-nav-link[data-section="vocabulary"]').click();
  const verbsSec = [...document.querySelectorAll('.table-section:is([data-category="Word Types"], [data-category="Small Words"])')].find(s => s.querySelector('.section-title-text').textContent === "Verbs");
  document.querySelector(".tindex-trigger").click();
  const verbsIdxLink = document.querySelector('#tableIndex .tindex-panel[data-section="vocabulary"] a[data-target="' + verbsSec.dataset.table + '"]');
  verbsIdxLink.click();
  check("the target table is revealed and expanded", !verbsSec.classList.contains("page-hidden") && !verbsSec.classList.contains("collapsed"));
  check("its section siblings are collapsed", [...document.querySelectorAll('.table-section[data-section="vocabulary"]')].filter(s => s !== verbsSec).every(s => s.classList.contains("collapsed")));
  check("picking a table closes the menu", document.getElementById("tindexMenu").hidden === true);

  document.querySelector('#siteNav .site-nav-link[data-section="kanji"]').click();
  check("Kanji shows the kanji section's tables", [...document.querySelectorAll('.table-section[data-section="kanji"]')].every(s => !s.classList.contains("page-hidden")));
  check("Vocabulary's tables are hidden again", document.querySelector('.table-section[data-category="Word Types"]').classList.contains("page-hidden"));

  console.log("The wordmark routes back to Vocabulary");
  document.querySelector(".wordmark").click();
  check("wordmark returns to the Vocabulary section", document.body.dataset.activeSection === "vocabulary" && document.querySelector('#siteNav .site-nav-link[data-section="vocabulary"]').classList.contains("active"));

  console.log("Search reaches across every section");
  document.querySelector('#siteNav .site-nav-link[data-section="kanji"]').click();
  const input = document.getElementById("tableSearch");
  input.value = "beer";
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
  const visibleRows = [...document.querySelectorAll(".table-section:not(.search-hidden) tbody tr:not(.search-hidden)")];
  check("searching 'beer' finds the word first, then the one sentence that uses it", visibleRows.length === 2
    && visibleRows[0].closest(".table-section").dataset.table === "1" && visibleRows[1].closest(".table-section").dataset.table === "62");
  check("the match is highlighted", visibleRows[0] && !!visibleRows[0].querySelector("mark.search-hit"));
  check("the match (a Food table) is revealed even though Kanji was open", !document.querySelector('.table-section[data-table="1"]').classList.contains("page-hidden"));
  check("category sub-headings are hidden during a search", [...document.querySelectorAll("#vocabulary .cat-heading")].every(h => h.classList.contains("search-hidden")));
  check("Tables stays in the bar during a search, dimmed and disabled -- nothing in the bar moves", (() => {
    const ti = document.getElementById("tableIndex"), trig = ti.querySelector(".tindex-trigger");
    return !ti.classList.contains("search-hidden") && !!trig && trig.disabled
      && allCssRules.some(r => r.selectorText === ".tindex-trigger:disabled" && r.style.opacity);
  })());
  check("the large title and the account button aren't hidden by a search", !allCssRules.some(r => r.selectorText
    && /body\.is-searching (\.masthead|\.screen-title|\.compact-title)\b/.test(r.selectorText) && r.style.display === "none"));
  check("a result table shows no column labels, and an open table's title is a band in its tile's hue, plain on paper", (() => {
    const hide = allCssRules.find(r => r.selectorText === "body.is-searching #vocabulary .vocab thead");
    const head = allCssRules.find(r => r.selectorText === "#vocabulary .table-section:not(.collapsed) > .section-head" && r.style.background);
    const paper = allCssRules.some(r => r.selectorText === ".section-head" && r.style.background === "none" && r.style.getPropertyPriority("background") === "important");
    return !!hide && hide.style.display === "none" && !!head && /--tile.*--band-fill/.test(head.style.background) && paper;
  })());
  input.value = "";
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
  check("clearing the search enables Tables again", !document.querySelector("#tableIndex .tindex-trigger").disabled);
  // A katakana query spans several .kr units, so its highlight lands on the
  // spans (not a split <mark>); the row must still surface and clear cleanly.
  input.value = "ケチャップ";
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
  const kataRow = [...document.querySelectorAll(".table-section:not(.search-hidden) tbody tr:not(.search-hidden)")]
    .find(r => { const td = r.querySelector("td.jp"); return td && plainJpText(td) === "ケチャップ"; });
  check("a katakana search surfaces its row", !!kataRow);
  check("...with the katakana units highlighted", kataRow && kataRow.querySelectorAll("td.jp .kr.search-hit").length >= 2);
  input.value = "";
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
  check("clearing removes the katakana highlight too", !document.querySelector("td.jp .kr.search-hit"));
  check("clearing search shows every table again", document.querySelectorAll(".table-section.search-hidden").length === 0);
  check("clearing search restores the Kanji section", document.querySelector('.table-section[data-category="N5 Kanji"]').classList.contains("page-hidden") === false && document.querySelector('.table-section[data-table="1"]').classList.contains("page-hidden") === true);
  check("...and restores the category sub-headings for the active section", [...document.querySelectorAll("#vocabulary .cat-heading")].every(h => !h.classList.contains("search-hidden")));
  check("...and restores the Kanji table-index dropdown", (() => {
    const ti = document.getElementById("tableIndex");
    const shown = [...ti.querySelectorAll('.tindex-panel')].filter(t => !t.classList.contains("page-hidden"));
    return !ti.classList.contains("search-hidden") && shown.length === 1 && shown[0].dataset.section === "kanji";
  })());

  console.log("Column visibility switches (each one shows its own thing)");
  const colBtn = k => document.querySelector('.opt-switch input[data-col="' + k + '"]');
  const colHidden = k => !colBtn(k).checked;
  check("there's no Romaji switch any more -- it's not a column", !colBtn("romaji"));
  check("every column switch starts on (pressed means showing)", ["japanese", "furigana", "english"].every(k => !colHidden(k)));
  colBtn("english").click();
  check("switching a column off hides it — the switch reads off, body carries hide-english", colHidden("english") && document.body.classList.contains("hide-english"));
  check("...and the Options button's edge lights with an updated label", optionsOn() && optionsBtn.getAttribute("aria-label") === "Options (some changed)");
  check("its cells are aria-hidden and its sort control is disabled", document.querySelector(".vocab td:nth-child(2)").getAttribute("aria-hidden") === "true" && document.querySelector(".vocab th:nth-child(2) .sort-button").disabled === true);
  check("the header keeps its label -- only tbody cells go transparent (CSS), and the header itself stays out of aria-hidden (JS)", (() => {
    const th = document.querySelector(".vocab th:nth-child(2)");
    const scopedToTbody = allCssRules.some(r => r.selectorText && r.selectorText.includes("body.hide-english .vocab tbody td:nth-child(2)"));
    return th.getAttribute("aria-hidden") === null && scopedToTbody;
  })());
  check("the other column is untouched", !colHidden("japanese") && document.querySelector(".vocab td:nth-child(1)").getAttribute("aria-hidden") === null);
  colBtn("japanese").click();
  check("the last visible column can't be switched off", !colHidden("japanese") && document.querySelector(".vocab td:nth-child(1)").getAttribute("aria-hidden") === null);
  colBtn("english").click();
  check("switching it back on shows the column again, and the edge clears", !colHidden("english") && document.querySelector(".vocab td:nth-child(2)").getAttribute("aria-hidden") === null && !optionsOn());
  colBtn("furigana").click();
  check("the Furigana switch hides just the readings, not the Japanese column", colHidden("furigana") && document.querySelector(".vocab .furigana").getAttribute("aria-hidden") === "true" && document.querySelector(".vocab td:nth-child(1)").getAttribute("aria-hidden") === null);
  colBtn("furigana").click();
  check("...and shows the readings again", document.querySelector(".vocab .furigana").getAttribute("aria-hidden") === null);

  console.log("Keyboard-operable table toggle");
  document.querySelector('#siteNav .site-nav-link[data-section="vocabulary"]').click();
  const grammarSection = document.querySelector('.table-section[data-category="Word Types"]');
  const wasCollapsed = grammarSection.classList.contains("collapsed");
  grammarSection.querySelector(".section-toggle").click();
  check("clicking the toggle (the same activation a native button gets from Enter/Space) flips collapsed state", grammarSection.classList.contains("collapsed") !== wasCollapsed);
  check("aria-expanded tracks the toggle", grammarSection.querySelector(".section-toggle").getAttribute("aria-expanded") === String(!grammarSection.classList.contains("collapsed")));

  console.log("Opening or closing a table never makes a row appear or the tapped row move");
  document.querySelector('#siteNav .site-nav-link[data-section="kanji"]').click();
  const gTrigger = document.querySelector(".tindex-trigger");
  const adjSection = document.querySelector('.table-section[data-section="kanji"]:not(.collapsed)') ||
    document.querySelector('.table-section[data-section="kanji"]');
  if (!adjSection.classList.contains("collapsed")) adjSection.querySelector(".section-toggle").click(); // start from collapsed
  check("with every Kanji table collapsed the trigger still shows, labelled \"Tables\"",
    gTrigger.hidden === false && gTrigger.querySelector(".tindex-trigger-label").textContent === "Tables");
  adjSection.querySelector(".section-toggle").click();
  check("still there, unchanged, once a table opens", gTrigger.hidden === false);
  adjSection.querySelector(".section-toggle").click();
  check("and once it closes again", gTrigger.hidden === false);
  check("opening the menu lifts the sticky bar above the tab bar, closing drops it back", (() => {
    const bar = document.querySelector(".vocab-toolbar");
    gTrigger.click();
    const lifted = bar.classList.contains("tindex-open");
    gTrigger.click();
    return lifted && !bar.classList.contains("tindex-open");
  })());
  document.querySelector('#siteNav .site-nav-link[data-section="vocabulary"]').click();

  console.log("Expand all / collapse all");
  document.querySelector('#siteNav .site-nav-link[data-section="vocabulary"]').click();
  const expandAllBtn = document.getElementById("expandAllBtn");
  const allCollapsed = () => {
    const tables = [...document.querySelectorAll('#vocabulary .table-section[data-section="vocabulary"]:not(.page-hidden)')];
    return tables.length > 1 && tables.every(s => s.classList.contains("collapsed"));
  };
  check("the expand-all control starts as 'Expand all'", !!expandAllBtn && expandAllBtn.textContent === "Expand all" && expandAllBtn.getAttribute("aria-pressed") === "false");
  expandAllBtn.click();
  check("clicking it expands every visible Vocabulary table", [...document.querySelectorAll('#vocabulary .table-section[data-section="vocabulary"]:not(.page-hidden)')].every(s => !s.classList.contains("collapsed")));
  check("...the button flips to 'Collapse all' and body carries expand-all-mode", expandAllBtn.textContent === "Collapse all" && expandAllBtn.getAttribute("aria-pressed") === "true" && document.body.classList.contains("expand-all-mode"));
  expandAllBtn.click();
  check("clicking again collapses every table", allCollapsed() && !document.body.classList.contains("expand-all-mode") && expandAllBtn.textContent === "Expand all");
  check("a section keeps its own layout across navigation", (() => {
    // Vocabulary: expand all, leave to Kanji, come back -- still expanded.
    expandAllBtn.click();
    const wasExpandAll = document.body.classList.contains("expand-all-mode");
    document.querySelector('#siteNav .site-nav-link[data-section="kanji"]').click();
    // Kanji wasn't left in expand-all, so it shows its own state, not Vocabulary's.
    const grammarIndependent = !document.body.classList.contains("expand-all-mode") && expandAllBtn.textContent === "Expand all";
    document.querySelector('#siteNav .site-nav-link[data-section="vocabulary"]').click();
    const vocabRestored = document.body.classList.contains("expand-all-mode") && expandAllBtn.textContent === "Collapse all";
    expandAllBtn.click(); // reset Vocabulary to the default for later checks
    return wasExpandAll && grammarIndependent && vocabRestored;
  })());
  check("a section you've never touched still lands with every table collapsed", (() => {
    document.querySelector('#siteNav .site-nav-link[data-section="kanji"]').click();
    const t = [...document.querySelectorAll('.table-section[data-section="kanji"]:not(.page-hidden)')];
    const ok = t.length > 1 && t.every(s => s.classList.contains("collapsed"));
    document.querySelector('#siteNav .site-nav-link[data-section="vocabulary"]').click();
    return ok;
  })());
  check("a search hides Expand all and Print but keeps Customise, which drops its hairline", (() => {
    const s = document.getElementById("tableSearch");
    s.value = "water";
    s.dispatchEvent(new window.Event("input", { bubbles: true }));
    const hidden = document.getElementById("expandAllBtn").classList.contains("search-hidden")
      && document.querySelector('.opt-push[data-push="print"]').classList.contains("search-hidden")
      && !document.getElementById("customizeBtn").classList.contains("search-hidden")
      && allCssRules.some(r => r.selectorText === "body.is-searching .opt-customize" && r.style.backgroundImage === "none");
    s.value = "";
    s.dispatchEvent(new window.Event("input", { bubbles: true }));
    return hidden;
  })());

  console.log("Cover answers mode (blank the English column, tap a row to check)");
  document.querySelector('#siteNav .site-nav-link[data-section="vocabulary"]').click();
  const selftestBtn = document.getElementById("selftestToggle");
  check("the control is labelled plainly", !!selftestBtn && selftestBtn.closest(".opt-row").textContent.trim() === "Cover answers");
  check("the control starts off", !selftestBtn.checked && !document.body.classList.contains("selftest-mode"));
  const selftestHint = document.getElementById("selftestHint");
  check("the how-to hint is hidden until the mode is on", !!selftestHint && window.getComputedStyle(selftestHint).display === "none");
  selftestBtn.click();
  check("clicking it turns on the mode and lights the button", document.body.classList.contains("selftest-mode") && selftestBtn.checked);
  check("...and the hint line appears", window.getComputedStyle(selftestHint).display !== "none" && /tap a row/i.test(selftestHint.textContent));
  check("...and the Options edge lights so a covered table never looks broken", document.getElementById("optionsBtn").classList.contains("is-on"));
  const stRow = document.querySelector('#vocabulary .table-section[data-section="vocabulary"]:not(.page-hidden) tbody tr');
  stRow.cells[1].click();
  check("tapping a row reveals it", stRow.classList.contains("revealed"));
  stRow.cells[1].click();
  check("tapping again re-hides it", !stRow.classList.contains("revealed"));
  stRow.classList.add("revealed");
  selftestBtn.click();
  check("leaving the mode clears it, the hint, and every revealed row", !document.body.classList.contains("selftest-mode") && !selftestBtn.checked && window.getComputedStyle(selftestHint).display === "none" && !document.querySelector("#vocabulary .vocab tbody tr.revealed"));
  check("...and the edge clears again", !document.getElementById("optionsBtn").classList.contains("is-on"));

  console.log("A sentence's English is covered until tapped");
  {
    const row = document.querySelector('#vocabulary tr[data-vocab-id="v1229"]'), sec = row.closest(".table-section"), sw = document.getElementById("sentenceEnToggle");
    window.location.hash = "#table-" + sec.dataset.table;
    window.dispatchEvent(new window.Event("popstate"));
    const blur = allCssRules.find(r => r.selectorText && r.selectorText.includes(".vocab-sentences tr:not(.en-shown) .meaning-text") && r.style.filter === "blur(5px)");
    const covered = () => row.querySelector(".meaning-text").matches(blur.selectorText);
    const tick = sec.querySelector('.tview-item[data-tview="english"]');
    check("it starts covered, a word table's English doesn't", !!blur && !sw.checked && covered() && !document.querySelector('#vocabulary tr[data-vocab-id="v0867"] .meaning-text').matches(blur.selectorText));
    row.querySelector(".jpword").click();
    check("a tap on the Japanese leaves it covered (that's the romaji)", covered());
    document.body.click();
    row.querySelector(".meaning-text").click();
    check("a tap on the English shows it, without opening the panel; the next tap opens it", !covered() && !document.querySelector(".word-panel")
      && (row.querySelector(".meaning-text").click(), !!document.querySelector(".word-panel")));
    document.body.click();
    sec.querySelector(".section-menu-btn").click();
    check("⋯ › English starts unticked there, and ticking it shows every sentence, flips Options' switch and is kept", tick.getAttribute("aria-checked") === "false"
      && (tick.click(), tick.getAttribute("aria-checked") === "true") && sw.checked && document.body.classList.contains("show-sentence-en") && readLocalStorage("raume-sentence-english") === "1" && document.getElementById("optionsBtn").classList.contains("is-on"));
    tick.click();
    check("...and unticking covers them all again, the one I tapped too", covered() && !sw.checked && !document.getElementById("optionsBtn").classList.contains("is-on"));
    document.body.click();
    const en = document.querySelector('.opt-switch input[data-col="english"]');
    sw.click(); en.click();
    const bothOff = !sw.checked && document.body.classList.contains("hide-english");
    sw.click();
    check("English off turns the sentences' off too, and theirs on brings English back", bothOff && sw.checked && en.checked && !document.body.classList.contains("hide-english"));
    sw.click();
    row.querySelector(".meaning-text").click();
    document.querySelector('#siteNav .site-nav-link[data-section="vocabulary"]').click();
    check("leaving the table covers it for the next visit", !row.classList.contains("en-shown"));
  }

  console.log("Table directory: every table visible at once, click to jump");
  document.querySelector('#siteNav .site-nav-link[data-section="vocabulary"]').click();
  document.querySelector(".tindex-trigger").click();
  const dirPanel = document.querySelector('#tableIndex .tindex-panel[data-section="vocabulary"]');
  check("opening it lists every Vocabulary table with nothing to expand", (() => {
    const links = [...dirPanel.querySelectorAll('a[data-target]')];
    const tables = [...document.querySelectorAll('.table-section[data-section="vocabulary"]')];
    return links.length === tables.length && !dirPanel.querySelector('.collapsed');
  })());
  check("no collapsible category toggles remain", !document.querySelector('.tindex-cat[aria-expanded], button.tindex-cat'));
  const dirLink = dirPanel.querySelector('a[data-target]');
  const dirTargetId = dirLink.dataset.target;
  dirLink.click();
  check("picking a table from the directory jumps to it and closes the menu", (() => {
    const sec = document.querySelector('.table-section[data-table="' + dirTargetId + '"]');
    return document.getElementById("tindexMenu").hidden === true &&
      !sec.classList.contains("page-hidden") && !sec.classList.contains("collapsed");
  })());
  check("the mobile bottom-sheet scrim element is present", !!document.querySelector('#tableIndex .tindex-scrim'));

  console.log("Table columns");
  const countersSection = document.querySelector('.table-section[data-table="0"]');
  const headerLabels = [...countersSection.querySelectorAll("thead th")].map(th => th.textContent.replace(/[↕↓↑]/g, "").trim());
  check("columns are Japanese → English (romaji lives in the Japanese cell now)", JSON.stringify(headerLabels) === JSON.stringify(["Japanese", "English"]));

  console.log("Known words");
  (() => {
    const sec = document.querySelector('.table-section[data-table="1"]');
    const row = sec.querySelectorAll("tbody tr")[1];
    const id = row.dataset.vocabId;
    const menuAct = act => {
      row.querySelector("td:nth-child(2)").dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      const item = document.querySelector('.row-menu-item[data-act="' + act + '"]');
      const label = item ? item.textContent.trim() : "";
      if (item) item.click();
      return label;
    };
    check("a word you haven't marked (and never studied) isn't green", !row.classList.contains("known-row"));
    const label = menuAct("known");
    check("its hold menu offers Mark as known, which turns the row green -- still fully visible, announced as Known", label === "Mark as known"
      && row.classList.contains("known-row") && !row.classList.contains("row-hidden") && window.RaumeStudy.knownKanji.isKnown(id)
      && row.querySelector("td.jp").getAttribute("aria-description") === "Known");
    check("a Known / Tricky row draws no glyph over the word's ::after, so tapping it still shows the romaji",
      !allCssRules.some(r => r.selectorText && /tr\.(known|tricky)-row/.test(r.selectorText) && r.selectorText.includes("jpword::after")));
    check("Options › On the rows names Known, Tricky, Learning and Irregular, each with its swatch, then the ⋯ (one group, no Row icons group)", (() => {
      const heads = [...document.querySelectorAll("#optionsSheet .opt-head")].map(h => h.textContent);
      const g = [...document.querySelectorAll("#optionsSheet .opt-group")].find(x => (x.querySelector(".opt-head") || {}).textContent === "On the rows");
      const names = g ? [...g.querySelectorAll(".opt-legend-name")].map(n => n.textContent) : [];
      return !heads.includes("Row icons") && !heads.includes("Row colours")
        && names.join() === "Known,Tricky,Learning,Irregular,Table menu" && g.querySelectorAll(".opt-swatch").length === 4;
    })());
    const ring = sec.querySelector(":scope > .section-head > .table-ring");
    const total = window.RaumeStudy.data.vocabularyTables.find(t => String(t.id) === sec.dataset.table).rows.length;
    check("...and its table's row gets a mastery ring, named by its numbers (1 of N known), a known arc and a track -- no inline style",
      !!ring && !ring.hidden && ring.getAttribute("role") === "img" && ring.getAttribute("aria-label") === "1 of " + total + " known"
      && !!ring.querySelector(".ring-known") && !!ring.querySelector(".ring-track") && !ring.querySelector("[style]"));
    check("Highlight progress hides the rings with the washes, and print leaves them out",
      allCssRules.some(r => r.selectorText === "body.no-progress-hl #vocabulary .table-ring" && r.style.display === "none"));
    const label2 = menuAct("known");
    check("with nothing known or studied, no table shows a ring (not a page of empty ones)",
      !document.querySelector("#vocabulary .table-ring:not([hidden])"));
    check("...and Remove Known mark takes it back off", label2 === "Remove Known mark" && !row.classList.contains("known-row")
      && !row.querySelector("td.jp").hasAttribute("aria-description"));
    const hl = document.getElementById("progressHlToggle");
    hl.click();
    const off = document.body.classList.contains("no-progress-hl") && !hl.checked
      && document.getElementById("optionsBtn").classList.contains("is-on");
    hl.click();
    check("Options › Highlight progress turns the rows' state rings off and on (a tinted edge while off)", off
      && !document.body.classList.contains("no-progress-hl") && !document.getElementById("optionsBtn").classList.contains("is-on")
      && allCssRules.some(r => r.selectorText && r.selectorText.includes("body:not(.no-progress-hl)") && r.selectorText.includes("td:first-child::before"))
      && allCssRules.some(r => r.selectorText && r.selectorText.includes("tr[data-vocab-id].tricky-row") && r.style.getPropertyValue("--ring-fill")));
    const irr = document.querySelector("#vocabulary tr.irregular-row td");
    const irrRule = allCssRules.find(r => r.selectorText === ".irregular-row td");
    check("an irregular row is red text with no wash", !!irr && !!irrRule && /var\(--irregular-ink\)/.test(irrRule.style.color)
      && !allCssRules.some(r => r.selectorText === ".irregular-row td" && r.style.background));
  })();

  console.log("Hiding a row");
  const drinksSectionManage = document.querySelector('.table-section[data-table="1"]');
  const firstRow = drinksSectionManage.querySelector("tbody tr");
  const hideViaMenu = row => {
    row.querySelector("td:nth-child(2)").dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    document.querySelector('.row-menu-item[data-act="hide"]').click();
  };
  check("a mouse's right-click opens the row's actions alone, marks the row, and Escape clears both", (() => {
    const cell = firstRow.querySelector("td:nth-child(2)");
    const down = type => { const e = new window.MouseEvent("pointerdown", { bubbles: true, button: 2 }); Object.defineProperty(e, "pointerType", { value: type }); cell.dispatchEvent(e); };
    down("mouse");
    cell.dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 40 }));
    const ok = !!document.querySelector('.row-menu-at .row-menu-item[data-act="hide"]') && !document.querySelector(".row-menu-preview") && firstRow.classList.contains("row-menu-from");
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    down("touch");
    return ok && !document.querySelector(".row-menu") && !firstRow.classList.contains("row-menu-from");
  })());
  check("holding (or right-clicking) a row opens its context menu -- a preview and Copy / Hide row, no Add to flashcards -- and Hide row hides it", (() => {
    firstRow.querySelector("td:nth-child(2)").dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    const menu = document.querySelector(".row-menu");
    const acts = menu ? [...menu.querySelectorAll(".row-menu-item")].map(b => b.dataset.act) : [];
    const ok = !!menu && menu.querySelector('[role="dialog"]') && !!menu.querySelector(".row-menu-preview .jpword")
      && ["copy", "hide"].every(a => acts.includes(a)) && !acts.includes("fc") && document.activeElement === menu.querySelector(".row-menu-item")
      && document.querySelectorAll("[style]").length === 0;
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    const closed = !document.querySelector(".row-menu");
    hideViaMenu(firstRow);
    return ok && closed && !document.querySelector(".row-menu") && firstRow.classList.contains("row-hidden")
      && window.RaumeStudy.tableCustom.isWordHidden(firstRow.dataset.vocabId)
      && JSON.parse(readLocalStorage("raume-hidden-words") || "[]").includes(firstRow.dataset.vocabId);
  })());
  check("...and offers Undo, which brings it straight back", (() => {
    const toast = document.querySelector(".undo-toast");
    const ok = !!toast && toast.getAttribute("role") === "status" && /Row hidden/.test(toast.textContent);
    toast.querySelector(".undo-toast-btn").click();
    const back = !firstRow.classList.contains("row-hidden") && drinksSectionManage.querySelector(".rows-hidden-status").hidden;
    hideViaMenu(firstRow);
    return ok && back && firstRow.classList.contains("row-hidden");
  })());
  check("Edit in the hold menu changes a built-in word in place (meanings comma-separated, the note grey in the row and the preview); Restore original puts it back; a save storage refuses changes nothing", (() => {
    const row = [...drinksSectionManage.querySelectorAll("tbody tr[data-vocab-id]")].find(tr => !tr.classList.contains("row-hidden"));
    const id = row.dataset.vocabId, before = window.RaumeStudy.vocab.rawRow(id).english;
    const menuFor = () => { drinksSectionManage.querySelector('tr[data-vocab-id="' + id + '"] td:nth-child(2)').dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true })); };
    menuFor();
    document.querySelector('.row-menu-item[data-act="edit"]').click();
    const sheet = document.getElementById("kanjiSheet"), form = sheet.querySelector(".we-form");
    if (sheet.hidden || !form || sheet.querySelector(".we-restore")) return false;
    sheet.querySelector('.we-input[name="en"]').value = "edited meaning; second";
    sheet.querySelector('.we-input[name="note"]').value = "a note";
    const rowNow = () => drinksSectionManage.querySelector('tr[data-vocab-id="' + id + '"]'); // a saved edit re-renders the row
    // Storage refuses the save: the form stays open saying so, and the word
    // is left exactly as it was.
    withoutStorage(() => form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })));
    const refused = !sheet.hidden && /storage/.test(sheet.querySelector(".we-error:not([hidden])")?.textContent || "")
      && rowNow().querySelector(".meaning-text").textContent.trim() === before && !window.RaumeStudy.wordEdits.isEdited(id);
    form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    const tr = rowNow();
    const edited = sheet.hidden && tr.querySelector(".meaning-text").firstChild.textContent.trim() === "edited meaning, second"
      && tr.querySelector(".meaning-note").textContent === "a note" && window.RaumeStudy.wordEdits.isEdited(id);
    menuFor();
    const peekNote = document.querySelector(".row-menu-preview .meaning-note");
    document.querySelector('.row-menu-item[data-act="edit"]').click();
    sheet.querySelector(".we-restore").click();
    const back = drinksSectionManage.querySelector('tr[data-vocab-id="' + id + '"] .meaning-text').textContent.trim() === before
      && !window.RaumeStudy.wordEdits.isEdited(id) && sheet.hidden;
    return refused && edited && !!peekNote && back && document.querySelectorAll("[style]").length === 0;
  })());
  const status = drinksSectionManage.querySelector(".rows-hidden-status");
  check("the status line appears and reports the count", status.hidden === false && status.querySelector(".rows-hidden-count").textContent === "1 row hidden");
  status.querySelector(".show-all-rows").click();
  check("Show all restores the row, and forgets it was hidden", !firstRow.classList.contains("row-hidden")
    && !window.RaumeStudy.tableCustom.isWordHidden(firstRow.dataset.vocabId) && readLocalStorage("raume-hidden-words") === null);
  check("the status line hides again once nothing is hidden", drinksSectionManage.querySelector(".rows-hidden-status").hidden === true);
  check("hiding a word hides its copy in another table too, and Show all there brings both back", (() => {
    // Two rows in two tables made one word for the check (a class table's
    // copy shares raume's row's wordKey the same way).
    const idx = window.RaumeStudy.flashcards.vocabIndex.getVocabIndex();
    const rowOf = id => document.querySelector('#vocabulary tbody tr[data-vocab-id="' + id + '"]');
    const a = document.querySelector('#vocabulary .table-section[data-table="1"] tbody tr[data-vocab-id]').dataset.vocabId;
    const b = document.querySelector('#vocabulary .table-section[data-table="2"] tbody tr[data-vocab-id]').dataset.vocabId;
    const was = idx[b].wordKey;
    idx[b].wordKey = idx[a].wordKey;
    const tc = window.RaumeStudy.tableCustom;
    try {
      tc.setWordsHidden([a], true);
      const both = rowOf(a).classList.contains("row-hidden") && rowOf(b).classList.contains("row-hidden");
      rowOf(b).closest(".table-section").querySelector(".show-all-rows").click();
      return both && !rowOf(a).classList.contains("row-hidden") && !rowOf(b).classList.contains("row-hidden")
        && tc.hiddenWordIds().length === 0;
    } finally {
      idx[b].wordKey = was;
    }
  })());

  console.log("The printed table");
  // The reference sheet's print block (other screens, notes among them,
  // have print blocks of their own).
  const refPrintMedia = () => allCssRules.find(r => r.media && /^print$/.test(r.media.mediaText) && [...r.cssRules].some(x => x.selectorText === ".vocab td"));
  check("print gives furigana room by raising the shared first-line geometry (--row-top), not a padding that would break the one-line row", (() => {
    // Word rows keep the screen's --row-top / --l1 geometry in print so the
    // word and the English's first line stay on one line; print only grows
    // the room above that line. A uniform padding-top on .vocab td (or a
    // .vocab td.jp override) would pull the two apart.
    const printMedia = refPrintMedia();
    if (!printMedia) return false;
    const printRules = [...printMedia.cssRules];
    const screenBase = allCssRules.find(r => !((r.parentRule || {}).media) && r.selectorText === ".vocab:not(.vocab-sentences)");
    const printBase = printRules.find(r => r.selectorText === "html .vocab:not(.vocab-sentences)");
    const td = printRules.find(r => r.selectorText === ".vocab td");
    return !!screenBase && !!printBase && !!td
      // the screen value scales with the iPhone's text size: calc(13px * var(--dt))
      && parseFloat(printBase.style.getPropertyValue("--row-top")) > parseFloat(screenBase.style.getPropertyValue("--row-top").trim().replace(/^calc\(/, ""))
      && !td.style.paddingTop && !td.style.padding
      && !printRules.some(r => r.selectorText === ".vocab td.jp");
  })());
  check("print adds a vertical hairline between columns (not on screen)", (() => {
    const printMedia = refPrintMedia();
    const printRule = printMedia && [...printMedia.cssRules].find(r => r.selectorText === ".vocab :is(th, td):not(:first-child)");
    const screenRule = allCssRules.find(r => !((r.parentRule || {}).media) && r.selectorText === ".vocab :is(th, td):not(:first-child)");
    return !!printRule && parseFloat(printRule.style.borderLeft) > 0 && /solid/.test(printRule.style.borderLeft) && !screenRule;
  })());

  console.log("Print this table (icon button)");
  const printOneBtn = document.querySelector('.table-section[data-table="0"] .print-icon-btn');
  check("print-one is icon-only with an accessible label", printOneBtn.getAttribute("aria-label") === "Print this table" && printOneBtn.textContent.trim() === "");
  check("narrow screens also get a Print entry inside the overflow menu", !!document.querySelector('.table-section[data-table="0"] .section-menu-list .print-menu-item'));
  printOneBtn.click();
  check("clicking it marks body.print-only", document.body.classList.contains("print-only"));
  check("clicking it marks its own table as the print target", document.querySelector('.table-section[data-table="0"]').classList.contains("print-target"));
  check("other tables are not print targets", !document.querySelector('.table-section[data-table="1"]').classList.contains("print-target"));
  window.dispatchEvent(new window.Event("afterprint"));
  check("afterprint clears print-only", !document.body.classList.contains("print-only"));
  check("afterprint clears print-target", !document.querySelector('.table-section[data-table="0"]').classList.contains("print-target"));

  console.log("Print a whole section or the whole reference");
  document.querySelector('#siteNav .site-nav-link[data-section="kanji"]').click();
  const printSection = document.querySelector('#optionsSheet .print-scope[data-scope="section"]');
  const printAll = document.querySelector('#optionsSheet .print-scope[data-scope="all"]');
  check("the Options sheet carries Print this section / Print whole reference", !!printSection && !!printAll && !document.querySelector(".print-menu-btn"));
  document.getElementById("optionsBtn").click();
  printSection.click();
  check("\"This section\" prints every table in the active section", document.body.classList.contains("print-only") &&
    [...document.querySelectorAll('.table-section[data-section="kanji"]')].every(s => s.classList.contains("print-target")));
  check("...and no other section's tables", [...document.querySelectorAll('.table-section:not([data-section="kanji"])')].every(s => !s.classList.contains("print-target")));
  check("...even the collapsed ones in that section", [...document.querySelectorAll('.table-section[data-section="kanji"].collapsed')].length > 0 &&
    [...document.querySelectorAll('.table-section[data-section="kanji"].collapsed')].every(s => s.classList.contains("print-target")));
  check("the sheet closed itself after the pick", document.getElementById("optionsSheet").hidden === true);
  window.dispatchEvent(new window.Event("afterprint"));
  check("afterprint clears every print target", !document.body.classList.contains("print-only") && !document.querySelector(".table-section.print-target"));
  document.getElementById("optionsBtn").click();
  printAll.click();
  check("\"Whole reference\" prints every table on the page", document.body.classList.contains("print-only") &&
    [...document.querySelectorAll('#vocabulary .table-section')].every(s => s.classList.contains("print-target")));
  window.dispatchEvent(new window.Event("afterprint"));
  check("Cmd+P with every table closed prints the list of names; with one open, that table alone", (() => {
    const before = () => window.dispatchEvent(new window.Event("beforeprint")), after = () => window.dispatchEvent(new window.Event("afterprint"));
    const body = document.body, shown = [...document.querySelectorAll('.table-section[data-section="kanji"]')];
    const was = shown.map(s => s.classList.contains("collapsed"));
    // jsdom can't measure the stroke drawings a print builds: mark them built.
    const stacks = [...document.querySelectorAll(".kanji-stack:not(.has-print-so)")];
    stacks.forEach(s => s.classList.add("has-print-so"));
    shown.forEach(s => s.classList.add("collapsed"));
    before();
    const list = body.classList.contains("print-list") && !body.classList.contains("print-only");
    after();
    shown[1].classList.remove("collapsed");
    before();
    const one = body.classList.contains("print-only") && !body.classList.contains("print-list")
      && [...document.querySelectorAll(".print-target")].join() === [shown[1]].join() && shown[1].classList.contains("print-target");
    after();
    stacks.forEach(s => s.classList.remove("has-print-so"));
    shown.forEach((s, i) => s.classList.toggle("collapsed", was[i]));
    return list && one && !body.matches(".print-list, .print-only");
  })());

  console.log("Customise page (tables, my words)");
  document.querySelector('#siteNav .site-nav-link[data-section="vocabulary"]').click();
  const openCustomize = () => window.RaumeStudy.vocab.showCustomizePage();
  // Customise is pushed screens: each › row has data-go, each screen "‹ back".
  const czq = s => document.querySelector("#customizePage " + s);
  const czGo = (go, id) => czq('[data-go="' + go + '"]' + (id != null ? '[data-id="' + id + '"]' : "")).click();
  const czBack = () => czq(".cz-back").click();
  const czScreen = () => document.getElementById("customizePage").dataset.screen;
  // Open Customise afresh on its first screen, whatever is showing.
  const czOpen = () => {
    if (document.body.dataset.activePage === "customize") window.RaumeStudy.customize.open(document.getElementById("customizePage"));
    else openCustomize();
  };
  check("Customise is no masthead glyph or account-menu row: Options › Customise reaches it, and Appearance leaves the masthead for the account menu unless the sidebar holds its row",
    !document.getElementById("customizeToggle") && !document.querySelector('#accountMenu [data-menu-go="customize"]')
      && !!document.querySelector("#optionsSheet .expand-bar #customizeBtn.opt-push")
      && allCssRules.some(r => r.selectorText === ".masthead-right .theme-toggle" && r.style.display === "none")
      && allCssRules.some(r => r.selectorText === ".account-menu [data-menu-appearance]" && r.style.display === "none" && /min-width: 900px/.test((r.parentRule && r.parentRule.media && r.parentRule.media.mediaText) || "")));
  check("the Customise page starts hidden", document.getElementById("customizePage").hidden === true);
  document.getElementById("optionsBtn").click();
  document.getElementById("customizeBtn").click();
  check("Options › Customise closes the sheet and reveals the Customise page", document.getElementById("customizePage").hidden === false && document.getElementById("optionsSheet").hidden === true);
  check("...and hides the vocabulary view", document.getElementById("vocabPage").hidden === true);
  check("its own title is a real <h1>", czq(".cz-intro h1").textContent === "Customise");
  check("Customise opens like a pushed screen: \"‹ Vocabulary\" back, and the Vocabulary tab stays lit",
    document.querySelector("#customizePage > .utility-back").textContent === "Vocabulary"
      && [...document.querySelectorAll('#siteNav .site-nav-link.active')].map(a => a.dataset.section).join() === "vocabulary");
  check("it opens on one card of three › rows -- Vocabulary tables, Kanji tables, My words -- each with its count", (() => {
    const rows = [...document.querySelectorAll("#customizePage .set-card > .set-push")];
    const v = rows.map(r => r.firstChild.textContent + ":" + (r.querySelector(".set-value") || {}).textContent);
    return rows.length === 3 && /^Vocabulary tables:\d+$/.test(v[0]) && /^Kanji tables:\d+$/.test(v[1]) && /^My words:\d+$/.test(v[2])
      && Number(v[0].split(":")[1]) + Number(v[1].split(":")[1]) === 69 && rows.every(r => r.querySelector(".set-chev"));
  })());
  czGo("tables", "kanji");
  const kanjiRows = document.querySelectorAll("#customizePage .cz-row").length;
  check("a section's tables screen: \"‹ Customise\" back, its title, Edit at the back row's end",
    czq(".cz-back").textContent === "Customise" && czq(".cz-intro h1").textContent === "Kanji tables" && czq(".cz-nav .cz-edit").textContent === "Edit");
  czq(".cz-edit").click();
  check("Kanji's two levels each have a category grip in Edit, and every table its own",
    document.querySelectorAll("#customizePage .cz-group-head .cz-drag-handle").length === 2 && document.querySelectorAll("#customizePage .cz-row .cz-drag-handle").length === kanjiRows);
  czBack();
  check("Back returns to Customise's first screen, and Edit doesn't carry over", czScreen() === "root");
  czGo("tables", "vocabulary");
  const czRows = document.querySelectorAll("#customizePage .cz-row");
  check("the two sections list every one of the 69 tables", czRows.length + kanjiRows === 69);
  check("each row is a 44pt tile row (tile, name, ›) that opens its table, with no grip until Edit",
    [...czRows].every(r => r.querySelector('button.tpick-row[data-go="table"] .tpick-tile') && r.querySelector(".set-chev") && !r.querySelector(".cz-drag-handle")));
  check("the reference's categories are its grey group headers", [...document.querySelectorAll("#customizePage .cz-group > .help-head")].length > 3);
  czGo("table", "1");
  const czInput = czq(".cz-name");
  check("a table's screen: Name as a filled field on its current name, Icon and colour, Show in Vocabulary, Restore original",
    czInput.placeholder === "Drinks" && czInput.value === "Drinks" && czInput.classList.contains("cv-edit-input")
      && !!czq('.cz-icon-row[data-icon="1"] .tpick-tile') && czq(".cz-show").checked && czq(".cz-restore").disabled
      && czq(".cz-back").textContent === "Vocabulary tables" && typeof window.RaumeStudy.vocab.openTableIconPicker === "function");
  czInput.value = "My Drinks";
  czInput.dispatchEvent(new window.Event("change", { bubbles: true }));
  check("committing a custom name updates the vocabulary header in place", document.querySelector('#vocabulary .table-section[data-table="1"] .section-title-text').textContent === "My Drinks");
  check("...and the Jump to a table list", document.querySelector('#tindexMenu a[data-target="1"] .tindex-tname').textContent === "My Drinks");
  check("...and the screen's title, with Restore original now on, the field still the same node", czq(".cz-intro h1").textContent === "My Drinks"
    && czq(".cz-restore").disabled === false && czq(".cz-name") === czInput);
  czq(".cz-restore").click();
  check("Restore original puts back the shipped name everywhere", document.querySelector('#vocabulary .table-section[data-table="1"] .section-title-text').textContent === "Drinks"
    && window.RaumeStudy.tableCustom.nameOf("1") === "" && czq(".cz-name").value === "Drinks");
  check("typing the shipped name back stores no custom name", (() => {
    const f = czq(".cz-name"); f.value = "Drinks"; f.dispatchEvent(new window.Event("change", { bubbles: true }));
    return window.RaumeStudy.tableCustom.nameOf("1") === "" && !window.RaumeStudy.tableCustom.getAll()["1"];
  })());
  check("escaped text survives inside an attribute -- a name with quotes keeps all of it", (() => {
    const name = 'My "best" drinks & Tom\'s <tea>';
    const probe = document.createElement("div");
    probe.innerHTML = '<input value="' + window.RaumeStudy.shared.escapeHtml(name) + '" title=\'' + window.RaumeStudy.shared.escapeHtml(name) + "'>";
    return probe.firstChild.value === name && probe.firstChild.title === name;
  })());
  czBack();

  console.log("Customise page: reordering tables and categories");
  czq(".cz-edit").click();
  check("Edit shows the grips and reads Done (the shared Done button); rows stop opening", czq(".cz-edit").textContent === "Done" && czq(".cz-edit").classList.contains("done-btn")
    && !czq('[data-go="table"]') && document.querySelectorAll("#customizePage .cz-row .cz-drag-handle").length === czRows.length);
  const foodGroup = () => [...document.querySelectorAll("#customizePage .cz-group")].find(g => g.querySelector(".cz-group-name").textContent === "Food & Kitchen");
  // One reorder control, as in iOS edit mode: the grip, which also moves its
  // item one step on Up / Down.
  const arrowKey = (el, key) => el.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  check("Up on the first row's handle and Down on the last's change nothing", (() => {
    const before = [...foodGroup().querySelectorAll(".cz-row")].map(r => r.dataset.tableId).join();
    const rows = [...foodGroup().querySelectorAll(".cz-row")];
    arrowKey(rows[0].querySelector(".cz-drag-handle"), "ArrowUp");
    arrowKey([...foodGroup().querySelectorAll(".cz-row")].pop().querySelector(".cz-drag-handle"), "ArrowDown");
    return [...foodGroup().querySelectorAll(".cz-row")].map(r => r.dataset.tableId).join() === before && !window.RaumeStudy.tableCustom.hasCustomOrder();
  })());
  const foodIdsBefore = [...foodGroup().querySelectorAll(".cz-row")].map(r => r.dataset.tableId);
  arrowKey(foodGroup().querySelector(".cz-row .cz-drag-handle"), "ArrowDown");
  const foodIdsAfter = [...foodGroup().querySelectorAll(".cz-row")].map(r => r.dataset.tableId);
  check("moving a table down swaps it past the next one, still in Edit", foodIdsAfter[0] === foodIdsBefore[1] && foodIdsAfter[1] === foodIdsBefore[0] && czq(".cz-edit").textContent === "Done");
  check("the vocabulary section order follows in place", (() => {
    const secs = [...document.querySelectorAll('#vocabulary .table-section[data-category="Food & Kitchen"]')].map(s => s.dataset.table);
    return secs[0] === foodIdsBefore[1] && secs[1] === foodIdsBefore[0];
  })());
  check("the Jump to a table list follows too", (() => {
    const grp = [...document.querySelectorAll("#tindexMenu .tindex-cat-group")].find(g => g.querySelector(".tindex-cat-name") && g.querySelector(".tindex-cat-name").textContent === "Food & Kitchen");
    const links = [...grp.querySelectorAll("a[data-target]")].map(a => a.dataset.target);
    return links[0] === foodIdsBefore[1] && links[1] === foodIdsBefore[0];
  })());
  const vocabCats = [...document.querySelectorAll("#customizePage .cz-group-name")].map(e => e.textContent);
  const czGroup = name => [...document.querySelectorAll("#customizePage .cz-group")].find(g => g.querySelector(".cz-group-name").textContent === name);
  check("the moved row's handle keeps focus and names its new position", (() => {
    const h = document.activeElement;
    return !!h && h.classList.contains("cz-drag-handle") && h.closest(".cz-row").dataset.tableId === foodIdsBefore[0] && / 2 of \d+$/.test(h.getAttribute("aria-label"));
  })());
  arrowKey(czGroup(vocabCats[0]).querySelector(".cz-group-head .cz-drag-handle"), "ArrowDown");
  const vocabCatsAfter = [...document.querySelectorAll("#customizePage .cz-group-name")].map(e => e.textContent);
  check("moving a category down reorders the section", vocabCatsAfter[0] === vocabCats[1] && vocabCatsAfter[1] === vocabCats[0]);
  check("...and the vocabulary category headings follow", (() => {
    const heads = [...document.querySelectorAll('#vocabulary .cat-heading[data-section="vocabulary"]')].map(h => h.dataset.category);
    return heads[0] === vocabCats[1] && heads[1] === vocabCats[0];
  })());
  check("a Reset order control appears once something is reordered", !!czq(".cz-reset-order"));
  czq(".cz-reset-order").click();
  check("Reset order asks first and changes nothing on its own", !!document.getElementById("iosConfirmGo") && window.RaumeStudy.tableCustom.hasCustomOrder());
  document.getElementById("iosConfirmGo").click();
  check("Reset order clears the custom sequence and hides the control", !window.RaumeStudy.tableCustom.hasCustomOrder() && !czq(".cz-reset-order"));
  check("...and the section order returns to A-Z", (() => {
    const secs = [...document.querySelectorAll('#vocabulary .table-section[data-category="Food & Kitchen"]')].map(s => s.querySelector(".section-title-text").textContent);
    return secs[0] === "Cooking Ingredients" && secs[1] === "Drinks";
  })());

  console.log("Customise page: drag-to-reorder");
  check("every row's grip is a real button, labelled with its position", (() => {
    const handles = [...foodGroup().querySelectorAll(".cz-row .cz-drag-handle")];
    return handles.length === 10 && handles.every((h, i) => h.tagName === "BUTTON" && h.tabIndex === 0 && !h.hasAttribute("aria-hidden")
      && new RegExp("^Reorder .+, " + (i + 1) + " of 10$").test(h.getAttribute("aria-label")));
  })());
  check("a category with neighbours carries one in its header", !!czGroup(vocabCats[0]).querySelector(".cz-group-head .cz-drag-handle"));
  // getBoundingClientRect is always zeroed in jsdom, so a real drag needs its
  // own deterministic stand-in for the duration of one gesture -- every
  // sibling stacked rowHeight apart, in current DOM order.
  function withMockRects(list, rowHeight, fn) {
    const items = [...list.children];
    const originals = items.map(el => el.getBoundingClientRect);
    items.forEach((el, i) => {
      el.getBoundingClientRect = () => ({ top: i * rowHeight, bottom: (i + 1) * rowHeight, height: rowHeight, left: 0, right: 100, width: 100 });
    });
    try { fn(); } finally { items.forEach((el, i) => { el.getBoundingClientRect = originals[i]; }); }
  }
  function dragGesture(handle, fromY, toY, pointerId) {
    const base = { clientX: 10, pointerId, bubbles: true, cancelable: true };
    handle.dispatchEvent(new window.PointerEvent("pointerdown", Object.assign({}, base, { clientY: fromY })));
    document.dispatchEvent(new window.PointerEvent("pointermove", Object.assign({}, base, { clientY: toY })));
    document.dispatchEvent(new window.PointerEvent("pointerup", Object.assign({}, base, { clientY: toY })));
  }
  check("dragging the last row's grip to the top reorders it there, through the same tc().setTableOrder the arrow keys use", (() => {
    const rowsBefore = [...foodGroup().querySelectorAll(".cz-row")];
    const last = rowsBefore[rowsBefore.length - 1]; // Vegetables, A-Z last
    const handle = last.querySelector(".cz-drag-handle");
    withMockRects(foodGroup().querySelector(".cz-list"), 44, () => {
      dragGesture(handle, 9 * 44 + 22, 0, 101);
    });
    const idsAfter = [...foodGroup().querySelectorAll(".cz-row")].map(r => r.dataset.tableId);
    return idsAfter[0] === last.dataset.tableId
      && document.querySelector('#vocabulary .table-section[data-category="Food & Kitchen"]').dataset.table === last.dataset.tableId;
  })());
  check("dropping a grip back where it picked up is a no-op -- no needless re-render (the same row node is still in the document)", (() => {
    const row = foodGroup().querySelector(".cz-row");
    const handle = row.querySelector(".cz-drag-handle");
    withMockRects(foodGroup().querySelector(".cz-list"), 44, () => { dragGesture(handle, 22, 22, 102); });
    return document.contains(row);
  })());
  check("a second finger picking up a different grip mid-drag is ignored -- one drag at a time", (() => {
    const rows = [...foodGroup().querySelectorAll(".cz-row")];
    const [rowA, rowB] = rows;
    const handleA = rowA.querySelector(".cz-drag-handle");
    const handleB = rowB.querySelector(".cz-drag-handle");
    let secondIgnored;
    withMockRects(foodGroup().querySelector(".cz-list"), 44, () => {
      handleA.dispatchEvent(new window.PointerEvent("pointerdown", { clientX: 10, clientY: 22, pointerId: 201, bubbles: true, cancelable: true }));
      handleB.dispatchEvent(new window.PointerEvent("pointerdown", { clientX: 10, clientY: 66, pointerId: 202, bubbles: true, cancelable: true }));
      secondIgnored = !rowB.classList.contains("cz-dragging");
      document.dispatchEvent(new window.PointerEvent("pointerup", { clientX: 10, clientY: 22, pointerId: 201, bubbles: true, cancelable: true }));
    });
    return secondIgnored && !rowA.classList.contains("cz-dragging") && !rowB.classList.contains("cz-dragging");
  })());
  check("dragging a category's grip past a sibling reorders the section, through the same tc().setCategoryOrder the arrow keys use", (() => {
    const body = czq(".cz-section-body");
    const names = [...body.children].map(g => g.dataset.category);
    const last = body.children[body.children.length - 1];
    const handle = last.querySelector(".cz-drag-handle");
    withMockRects(body, 40, () => { dragGesture(handle, (names.length - 1) * 40 + 20, 0, 104); });
    return czq(".cz-section-body").children[0].dataset.category === last.dataset.category;
  })());
  if (window.RaumeStudy.tableCustom.hasCustomOrder()) window.RaumeStudy.tableCustom.resetOrder();
  czq(".cz-edit").click();
  check("Done ends Edit: the rows open again", czq(".cz-edit").textContent === "Edit" && !!czq('[data-go="table"]') && !czq(".cz-drag-handle"));

  console.log("Pinning a table to the top");
  document.querySelector('#siteNav .site-nav-link[data-section="vocabulary"]').click();
  {
    const secs = () => [...document.querySelectorAll('#vocabulary .table-section[data-section="vocabulary"]')];
    const order = () => secs().map(s => s.dataset.table).join();
    const before = order(), sec = secs().pop(), id = sec.dataset.table;
    const catHead = document.querySelector('#vocabulary .cat-heading[data-category="' + sec.dataset.category + '"]');
    const n = () => Number(catHead.querySelector(".cat-heading-count").textContent), was = n();
    const pinHead = () => document.querySelector('#vocabulary .cat-heading[data-category="__pinned-vocabulary"]');
    const tap = () => { const b = sec.querySelector(".pin-table-btn"); b.closest(".section-menu").querySelector(".section-menu-btn").click(); const label = b.textContent; b.click(); return label; };
    const first = tap();
    check("⋯ › Pin to top moves the table into a Pinned group above every category, in the Tables list too",
      first === "Pin to top" && pinHead() === document.getElementById("vocabulary").firstElementChild && pinHead().nextElementSibling === sec
        && !pinHead().classList.contains("page-hidden") && n() === was - 1
        && document.querySelector("#tindexMenu .tindex-cat-name").textContent === "Pinned"
        && document.querySelector("#tindexMenu a[data-target]").dataset.target === id);
    pinHead().querySelector(".cat-fold").click();
    check("...which folds its own tables only", sec.classList.contains("cat-folded") && secs().filter(s => s.classList.contains("cat-folded")).length === 1);
    pinHead().querySelector(".cat-fold").click();
    check("Unpin puts it back where it was and the Pinned group goes", tap() === "Unpin" && !pinHead() && order() === before && n() === was
      && !window.RaumeStudy.tableCustom.getAll()[id]);
  }

  console.log("Hiding a whole table from the reference");
  document.querySelector('#siteNav .site-nav-link[data-section="vocabulary"]').click();
  const hideTc = window.RaumeStudy.tableCustom;
  const hideSec = [...document.querySelectorAll('#vocabulary .table-section[data-section="vocabulary"]')].find(s => s.querySelector(".hide-table-btn"));
  const hideId = hideSec.dataset.table;
  const hideCat = hideSec.dataset.category;
  const catCountBefore = Number(document.querySelector('#vocabulary .cat-heading[data-category="' + hideCat + '"] .cat-heading-count').textContent);
  hideSec.querySelector(".section-menu-btn").click();
  hideSec.querySelector(".hide-table-btn").click();
  check("the table's ⋯ menu has Hide table, and it hides the table (stored with the other table customisations)",
    hideTc.isHidden(hideId) && hideSec.classList.contains("user-hidden") && window.getComputedStyle(hideSec).display === "none");
  check("...with Undo offered", /Table hidden/.test((document.querySelector(".undo-toast") || {}).textContent || ""));
  check("...parked after every visible table, so it never splits a group's rounded card",
    [...document.querySelectorAll("#vocabulary .table-section")].pop() === hideSec);
  check("...dropped from the Tables directory", !document.querySelector('#tindexMenu a[data-target="' + hideId + '"]'));
  check("...and its category heading counts one table fewer, its fold button named to match",
    Number(document.querySelector('#vocabulary .cat-heading[data-category="' + hideCat + '"] .cat-heading-count').textContent) === catCountBefore - 1
      && document.querySelector('#vocabulary .cat-heading[data-category="' + hideCat + '"] .cat-fold').getAttribute("aria-label") === hideCat + ", " + (catCountBefore - 1) + (catCountBefore - 1 === 1 ? " table" : " tables"));
  check("...and it never turns up in search results", (() => {
    const input = document.getElementById("tableSearch");
    const word = hideSec.querySelector("tbody tr td.en, tbody tr td:last-child").textContent.trim().split(/\s+/)[0];
    input.value = word;
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    const found = hideSec.querySelectorAll("tbody tr:not(.search-hidden)").length;
    input.value = "";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    return found === 0;
  })());
  openCustomize();
  czGo("tables", "vocabulary");
  check("Customise lists it as hidden, its row saying so", (() => {
    const row = czq('.cz-row[data-table-id="' + hideId + '"]');
    return row.classList.contains("cz-row-hidden") && row.querySelector(".set-value").textContent === "Hidden";
  })());
  czGo("table", hideId);
  check("...and its screen's Show switch is off", czq(".cz-show").checked === false);
  czq(".cz-show").click();
  check("Show brings it back: no longer hidden, back in the directory, and the stored record is cleaned up",
    !hideTc.isHidden(hideId) && !hideSec.classList.contains("user-hidden")
    && !!document.querySelector('#tindexMenu a[data-target="' + hideId + '"]') && !hideTc.getAll()[hideId]);
  check("Restore original leaves a hidden table hidden (it only resets name / icon / colour)", (() => {
    hideTc.setHidden(hideId, true); hideTc.setName(hideId, "Tmp"); hideTc.clear(hideId);
    const ok = hideTc.isHidden(hideId) && !hideTc.nameOf(hideId);
    hideTc.setHidden(hideId, false);
    return ok && !hideTc.getAll()[hideId];
  })());
  // Leaves the Customise page open, as the Custom vocabulary checks below expect.

  console.log("Custom vocabulary (your own rows / tables)");
  const cvNs = window.RaumeStudy.customVocab;
  check("RaumeStudy.customVocab is published", !!cvNs && typeof cvNs.parseFurigana === "function");
  (() => {
    const bad = 'x" data-x="1';
    const s = cvNs.sanitize({
      tables: [{ id: "ct-ok", title: "Mine" }, { id: bad, title: "Bad" }],
      rows: [{ id: "cv-ok", tableId: "ct-ok", jp: [{ text: "ねこ" }], romaji: "neko", english: "cat" },
        { id: bad, tableId: "ct-ok", jp: [{ text: "いぬ" }], romaji: "inu", english: "dog" },
        { id: "cv-two", tableId: bad, jp: [{ text: "とり" }], romaji: "tori", english: "bird" }]
    });
    check("custom words read back keep only plain ids (they go into attributes unescaped)",
      s.tables.length === 1 && s.tables[0].id === "ct-ok" && s.rows.length === 1 && s.rows[0].id === "cv-ok");
  })();
  {
    const seg = s => { const r = cvNs.parseFurigana(s); return r.error ? "ERR" : r.segments; };
    const kaeru = seg("帰(かえ)る");
    check("parseFurigana splits a kanji run + its kana tail", Array.isArray(kaeru) && kaeru.length === 2
      && kaeru[0].kanji === "帰" && kaeru[0].reading === "かえ" && kaeru[1].text === "る");
    const ocha = seg("お茶(ちゃ)");
    check("...leading kana becomes its own text segment", Array.isArray(ocha) && ocha.length === 2
      && ocha[0].text === "お" && ocha[1].kanji === "茶");
    const goma = seg("ごま油(あぶら)");
    check("...only the kanji before the ( ) carries the reading", Array.isArray(goma)
      && goma[0].text === "ごま" && goma[1].kanji === "油" && goma[1].reading === "あぶら");
    check("...each kanji takes its own reading", (() => {
      const r = seg("食(た)べ物(もの)"); return Array.isArray(r) && r.length === 3 && r[0].kanji === "食" && r[2].kanji === "物" && r[2].reading === "もの";
    })());
    check("...one reading over several kanji in ( ) is rejected", cvNs.parseFurigana("人参(にんじん)").error != null);
    check("...a whole-word reading goes in [ ] as one segment", (() => {
      const r = seg("今日[きょう]"); return Array.isArray(r) && r.length === 1 && r[0].kanji === "今日" && r[0].reading === "きょう";
    })());
    check("...a kana-only word needs no parentheses", (() => {
      const r = seg("ビール"); return Array.isArray(r) && r.length === 1 && r[0].text === "ビール";
    })());
    check("...a kanji with no reading is rejected", cvNs.parseFurigana("帰る").error != null);
    check("...text with no Japanese is rejected", cvNs.parseFurigana("hello").error != null);
  }
  {
    const res = cvNs.parseImport([
      "japanese,romaji,english",
      "人(にん)参(じん),ninjin,carrot",
      "broken row",
      "大根,daikon,radish",
      'すし,sushi,"sushi, the rice dish"'
    ].join("\n"));
    check("parseImport keeps the good rows and skips the bad", res.rows.length === 2 && res.skipped.length === 2);
    check("pasted Japanese is composed: split か + ゙ and half-width kana store as typed ones", (() => {
      const rows = cvNs.parseImport("学(がく)生(せい)\tgakusei\tstudent".normalize("NFD") + "\nﾊﾟﾝ\tpan\tbread").rows;
      return rows.length === 2 && rows[0].segments[0].reading === "がく" && rows[1].segments[0].text === "パン";
    })());
    check("dates and numbers are in English on a device in another language", (() => {
      const sh = window.RaumeStudy.shared, d = new Date(2026, 11, 15);
      return sh.LOCALE === "en-GB" && sh.dateText(d) === "15 Dec 2026" && sh.dateText(d, { weekday: "long" }) === "Tuesday"
        && sh.numberText(1234) === "1,234" && sh.isoDay(sh.dateOf("2026-12-15")) === "2026-12-15";
    })());
    check("...the header line is dropped silently", !res.skipped.some(s => /japanese/i.test(s.raw)));
    check("...each skip carries a line number and a reason", res.skipped.every(s => s.line > 0 && s.reason));
    const tabbed = cvNs.parseImport("茄(な)子(す)\tnasu\teggplant, aubergine\tsummer veg").rows;
    check("...cells pasted from a spreadsheet split on their tabs, extra columns left out",
      tabbed.length === 1 && tabbed[0].romaji === "nasu" && tabbed[0].english === "eggplant, aubergine");
    check("...an English value with a comma survives intact", res.rows.some(r => r.english === "sushi, the rice dish"));
    const twoReadings = cvNs.parseImport("九(きゅう / く)\tkyū / ku\tnine, 9").rows;
    check("...two readings in one bracket are one word, not a verb pair", twoReadings.length === 1 && !twoReadings[0].verb
      && twoReadings[0].segments[0].reading === "きゅう / く");
    check("an imported word is checked against raume's own rows: missing, spelt, translated or romanised another way", (() => {
      const notes = cvNs.compareWithBuiltIn(cvNs.parseImport(["エビ\tebi\tprawn, shrimp", "えび\tebi\tprawn, shrimp",
        "トイレ\ttoire\ttoilet, restroom", "金(きん)色(いろ)\tkin iro\tgold", "ぴえろ\tpiero\tclown", "九(きゅう / く)\tkyū / ku\tnine, 9"].join("\n")).rows);
      return notes[0].length === 0 && /raume writes it エビ/.test(notes[1]) && /English: toilet$/.test(notes[2])
        && /romaji: kin'iro/.test(notes[3]) && /not in raume/.test(notes[4]) && notes[5].length === 0;
    })());
    const withLessons = cvNs.parseImport("japanese\tromaji\tenglish\tlessons\n茄(な)子(す)\tnasu\teggplant\tL4 L2\n大(だい)根(こん)\tdaikon\tradish\t3").rows;
    check("...a fourth tab-separated column of lesson numbers files the word under them", withLessons.length === 2
      && withLessons[0].lessons.join() === "2,4" && withLessons[1].lessons.join() === "3" && !tabbed[0].lessons);
    const levelled = cvNs.parseImport("japanese,romaji,english,jlpt\n大(だい)根(こん),daikon,\"radish, daikon\",N4\n茄(な)子(す)\tnasu\taubergine\t3\tn2\nごま\tgoma\tsesame\tJLPT N3\nすし,sushi,\"sushi, rice\"\nごぼう,gobou,burdock,N7");
    check("...a last column of N5 to N1 is the word's JLPT level, beside a comma in the English or a lesson, and N7 is refused",
      levelled.rows.map(r => r.english + ":" + (r.jlpt || 0)).join("|") === "radish, daikon:4|aubergine:2|sesame:3|sushi, rice:0"
      && levelled.rows[1].lessons.join() === "3" && levelled.skipped.length === 1 && /N5 to N1/.test(levelled.skipped[0].reason));
    await new Promise(done => cvNs.loadLists(done));
    const level = line => cvNs.findLevel(cvNs.parseImport(line).rows[0]);
    check("a word raume doesn't have takes the JLPT lists' level: as written, by its reading and meaning, never by its sound alone; a typed level wins, and raume's own row counts with a particle in it",
      [level("渋(じゅう)滞(たい),juutai,congestion"), level("じゅうたい,juutai,congestion"), level("じゅうたい,juutai,zebra"), level("渋(じゅう)滞(たい),juutai,congestion,N1"), level("ぴえろ,piero,clown"), level("背(せ)が高(たか)い,se ga takai,tall")].join() === "3,3,0,1,0,5");
    {
      const veg = window.RaumeStudy.data.vocabularyTables.find(t => t.title === "Vegetables"), id = String(veg.id);
      const at = r => (veg.rows.find(x => x.id === r.id) || {}).jlpt || 0;
      const found = cvNs.addRow(id, cvNs.parseImport("渋(じゅう)滞(たい),juutai,congestion").rows[0]);
      const none = cvNs.addRow(id, cvNs.parseImport("ぴえろ,piero,clown").rows[0]), before = [at(found), at(none)].join();
      const filed = cvNs.addLessons(id, cvNs.parseImport("ぴえろ,piero,clown,N2").rows), after = at(none);
      cvNs.updateRow(none.id, { segments: none.jp, romaji: "piero", english: "a clown" });
      check("...an added word keeps its level, importing it again with one sets it, and editing its English leaves it",
        before === "3,0" && filed === 1 && after === 2 && at(none) === 2 && cvNs.customRows().find(r => r.id === found.id).jlpt === 3, [before, filed, after, at(none)].join(" | "));
      cvNs.deleteRows([found.id, none.id]);
    }
  }
  {
    const veg = window.RaumeStudy.data.vocabularyTables.find(t => t.title === "Vegetables");
    const made = cvNs.addRows(String(veg.id), cvNs.parseImport("一日[ついたち],tsuitachi,1st\n一日[いちにち],ichinichi,one day").rows);
    const red = made.map(r => !!(veg.rows.find(x => x.id === r.id) || {}).irregular);
    check("my own copy of an irregular reading is red as raume's row is (ついたち), another reading isn't", red.join() === "true,false", red.join());
    cvNs.deleteRows(made.map(r => r.id));
  }
  {
    // A class copy's ⓘ reads like raume's row: usage note, particles, い / な
    // with its note, a verb's group and note, and the grey note -- through a
    // particle too (背が高い).
    const veg = window.RaumeStudy.data.vocabularyTables.find(t => t.title === "Vegetables");
    const raume = id => window.RaumeStudy.data.vocabularyTables.reduce((f, t) => f || (t !== veg && t.rows.find(r => r.id === id)), null);
    const made = cvNs.addRows(String(veg.id), cvNs.parseImport("いくつ,ikutsu,\"how many, how old\"\n嫌(きら)い,kirai,dislike\n切(き)る / 切(き)ります,kiru / kirimasu,\"to cut, to slice\"\n背(せ)が高(たか)い,se ga takai,tall").rows);
    const fields = ["enNote", "infoNote", "particles", "adj", "adjNote", "verbClass", "verbNote"];
    const notes = r => JSON.stringify(fields.map(f => r[f] === undefined ? null : r[f]));
    const off = made.map((m, i) => [m.id, ["v0719", "v0120", "v0125", "v1484"][i]])
      .filter(([mine, theirs]) => { const copy = veg.rows.find(x => x.id === mine); return !copy || notes(copy) !== notes(raume(theirs)); })
      .map(([, theirs]) => theirs);
    check("a class copy's ⓘ takes raume's usage note, particles, い / な and its note, a verb's group and note, and 背が高い its grey note and level",
      made.length === 4 && off.length === 0 && raume("v1484").enNote === "person" && (veg.rows.find(x => x.id === made[3].id) || {}).jlpt === 5, off.join());
    cvNs.updateRow(made[3].id, cvNs.builtInAsParsed(raume("v1484")));
    const tall = cvNs.customRows().find(r => r.id === made[3].id);
    check("Use raume's keeps a word's particle (背が高い)", tall.jp.map(s => s.kanji || s.text).join("") === "背が高い", JSON.stringify(tall.jp));
    cvNs.deleteRows(made.map(r => r.id));
  }
  {
    const vegTable = window.RaumeStudy.data.vocabularyTables.find(t => t.title === "Vegetables");
    const first = cvNs.addRow(String(vegTable.id), cvNs.parseImport("茄(な)子(す)\tnasu\teggplant\t1").rows[0]);
    const again = cvNs.parseImport("茄(な)子(す)\tnaso\teggplant\t3").rows;
    const filed = cvNs.duplicatesIn(String(vegTable.id), again)[0] && cvNs.addLessons(String(vegTable.id), again);
    const row = vegTable.rows.find(r => r.id === first.id);
    check("a word already in the table is the same word by its kana, and an import gives it the new lessons too",
      filed === 1 && !!row && row.lessons.join() === "1,3" && vegTable.rows.filter(r => r.__custom && r.romaji === "nasu").length === 1);
    cvNs.deleteRow(first.id);
  }
  {
    const pairs = cvNs.parseImport("叫(さけ)ぶ / 叫(さけ)びます,sakebu / sakebimasu,to shout\nたべる / たべます,taberu / tabemasu,to eat\nたべる / たべた,taberu / tabeta,to eat").rows;
    check("a verb imports with its polite form, its group read from the pair (叫びます: u-verb)", pairs.length === 2
      && pairs[0].verb.verbClass === "godan" && pairs[0].verb.romaji === "sakebimasu" && pairs[1].verb.verbClass === "ichidan");
    const verbsTable = window.RaumeStudy.data.vocabularyTables.find(t => t.title === "Verbs" && t.category === "Word Types");
    const made = cvNs.addRow(String(verbsTable.id), pairs[0]);
    const row = verbsTable.rows.find(r => r.id === made.id);
    const vi = window.RaumeStudy.flashcards.vocabIndex, entry = vi.getVocabIndex()[made.id];
    check("...it joins the table as a verb pair with no retired Verb → form cards, and takes the meaning with or without its to",
      !!row && row.type === "verb-pair" && row.forms[1].romaji === "sakebimasu" && !!entry
      && vi.directionsForEntry(entry).indexOf("jp-vf") === -1 && vi.directionsForEntry(entry).indexOf("jp-vn") === -1
      && vi.checkAnswer(entry, "jp-en", "shout") && vi.checkAnswer(entry, "jp-en", "to shout"));
    cvNs.deleteRow(made.id);
  }
  {
    const vegTable = window.RaumeStudy.data.vocabularyTables.find(t => t.title === "Vegetables");
    const before = vegTable.rows.length;
    const parsed = cvNs.parseImport("茄(な)子(す),nasu,eggplant").rows[0];
    const made = cvNs.addRow(String(vegTable.id), parsed);
    check("addRow merges a custom row into the built-in table", vegTable.rows.length === before + 1
      && /^cv-/.test(made.id) && vegTable.rows.some(r => r.id === made.id && r.__custom));
    const idx = window.RaumeStudy.flashcards.vocabIndex.getVocabIndex();
    const entry = idx[made.id];
    check("...the flashcards index picks it up with the typed directions and kana writing, but no Kanji to romaji (its furigana gives it away)", !!entry
      && ["jp-en", "en-ro", "ro-en", "en-wr"].every(d => window.RaumeStudy.flashcards.vocabIndex.directionsForEntry(entry).indexOf(d) !== -1)
      && window.RaumeStudy.flashcards.vocabIndex.directionsForEntry(entry).indexOf("jp-ro") === -1);
    check("...answer checking accepts the romaji and the English", !!entry
      && window.RaumeStudy.flashcards.vocabIndex.checkAnswer(entry, "jp-ro", "nasu")
      && window.RaumeStudy.flashcards.vocabIndex.checkAnswer(entry, "jp-en", "eggplant"));
    check("a kanji gets its meaning, its reading and its written card, from the bare character", (() => {
      const vi = window.RaumeStudy.flashcards.vocabIndex;
      const k = Object.values(idx).find(e => e.kanji && e.jpPlain === "山");
      return !!k && vi.directionsForEntry(k).join(",") === "jp-en,kc-ro,en-wk" && !/<ruby/.test(k.jpHtml)
        && vi.checkAnswer(k, "jp-en", "mountain") && vi.writeCharsFor(k, "en-wk").join("") === "山" && !vi.writeCharsFor(k, "en-wr")
        && vi.askLabelFor("en-wk", k) === "Write the kanji" && /サン/.test(vi.promptFor(k, "en-wk").note) && /やま/.test(vi.promptFor(k, "en-wk").note);
    })());
    check("...Kanji to reading reads it in a word, as a teacher asks: its on'yomi word and kun'yomi word in turn, the kanji underlined and bare, the rest with furigana", (() => {
      const vi = window.RaumeStudy.flashcards.vocabIndex;
      const find = ch => Object.values(idx).find(e => e.kanji && e.jpPlain === ch);
      const k = find("山"), three = find("三"), nan = find("何");
      const on = vi.cardView(k, { direction: "kc-ro", reps: 0 }).entry, kun = vi.cardView(k, { direction: "kc-ro", reps: 1 }).entry;
      const mittsu = vi.cardView(three, { direction: "kc-ro", reps: 1 }).entry, nanji = vi.cardView(nan, { direction: "kc-ro", reps: 3 }).entry;
      const target = on.jpPromptHtml.match(/<span class="fc-kc-target">([^<]*)<\/span>/);
      return on.jpPlain === "富士山" && !!target && target[1] === "山" && /<rt[^>]*>ふ/.test(on.jpPromptHtml) && !/jp-speak-btn/.test(on.jpPromptHtml)
        && /<rt[^>]*>さん/.test(on.jpRevealHtml) && /jp-speak-btn/.test(on.jpRevealHtml) && on.kindName === "on’yomi" && on.askLabel === "Type the reading of 山"
        && vi.checkAnswer(on, "kc-ro", "san") && !vi.checkAnswer(on, "kc-ro", "yama") && !vi.checkAnswer(on, "kc-ro", "fujisan")
        && /another reading of 山/.test(vi.otherLanguageHint(on, "kc-ro", "yama")) && /whole word/.test(vi.otherLanguageHint(on, "kc-ro", "fujisan"))
        && !vi.otherLanguageHint(on, "kc-ro", "kawa")
        && kun.jpPlain === "山" && kun.kindName === "kun’yomi" && vi.checkAnswer(kun, "kc-ro", "yama") && !kun.wholeWordAnswers.length
        && mittsu.jpPlain === "三つ" && vi.checkAnswer(mittsu, "kc-ro", "mi")
        && nan.readingWords.length === 1 && nanji.jpPlain === "何時" && vi.checkAnswer(nanji, "kc-ro", "nan")
        && vi.cardView(k, { direction: "kc-ro", reps: 0, pick: 1 }).entry.jpPlain === "山";
    })());
    check("...every Kanji table kanji has its words, each kanji in them read and with strokes, the asked one its own", (() => {
      const kr = window.RaumeStudy.data.kanjiReadings, strokes = window.RaumeStudy.data.kanjiStrokes || {};
      const kanji = Object.values(idx).filter(e => e.kanji);
      return kanji.length >= 102 && kanji.every(e => e.readingWords.length >= 1)
        && Object.keys(kr).every(ch => kr[ch].every(w => w.jp[w.t].kanji === ch && w.r.length && ["on", "kun"].includes(w.k) && w.en
          && w.jp.every(x => x.kanji ? !!x.reading && [...x.kanji].every(c => !!strokes[c]) : !/[一-鿏]/.test(x.text))));
    })());
    check("...it renders on the vocabulary page with real furigana", (() => {
      window.RaumeStudy.vocab.buildAllRows(); // adding a word re-renders every table unbuilt
      const tr = document.querySelector('#vocabulary tr[data-vocab-id="' + made.id + '"]');
      return !!tr && !!tr.querySelector("ruby rt") && /eggplant/.test(tr.textContent);
    })());
    czOpen();
    czGo("words");
    check("My words lists the table holding my word, with its count", /1 word/.test(czq('[data-go="wtable"][data-id="' + vegTable.id + '"]').textContent));
    czGo("wtable", vegTable.id);
    check("...its screen lists the word as a row that opens its edit screen", !!czq('.cv-owned-open[data-go="word"][data-id="' + made.id + '"] .cv-owned-jp ruby'));
    check("...and its search finds it written, read in either kana, in romaji or by meaning", (() => {
      const finds = q => {
        const field = czq(".cv-owned-search");
        field.value = q;
        field.dispatchEvent(new window.Event("input", { bubbles: true }));
        return !!czq('.cv-owned-open[data-id="' + made.id + '"]');
      };
      const hits = ["茄子", "なす", "ナス", "nasu", "eggplant"].every(finds), miss = !finds("daikon");
      return finds("") && hits && miss;
    })());
    czGo("word", made.id);
    check("...whose field holds the word as I'd type it, with Delete word under it", czq(".cv-word-input").value === "茄(な)子(す), nasu, eggplant" && !!czq(".cv-del-word"));
    czq(".cv-word-input").value = "茄(な)子(す), nasu, eggplant, aubergine";
    czq(".cv-edit-save").click();
    check("Save updates the word and goes back to its table", czScreen() === "wtable" && vegTable.rows.some(r => r.id === made.id && r.english === "eggplant, aubergine"));
    {
      const before = cvNs.customRows().map(r => r.id);
      czOpen();
      czGo("words");
      czGo("import");
      {
        const box = () => czq(".cv-import-text"), info = () => czq('.info-btn[data-info="import"]');
        box().value = "ほげ,hoge";
        info().click();
        document.activeElement.blur();
        const kept = box().value, held = !window.RaumeStudy.appUpdate.atRest();
        info().click();
        czq(".cv-import-btn").click();
        check("a list typed in Import outlives the ⓘ and a failed import, and holds back an update's reload", kept === "ほげ,hoge" && held && box().value === kept, [kept, held, box().value].join(" | "));
        box().value = "";
        check("...and an emptied box stays empty", (() => { info().click(); info().click(); return box().value === ""; })());
      }
      czq(".cv-import-text").value = "えび\tebi\tprawn, shrimp\nトイレ\ttoire\ttoilet, restroom\n金(きん)色(いろ)\tkin'iro\tgold";
      czq(".cv-import-btn").click();
      const added = cvNs.customRows().filter(r => before.indexOf(r.id) === -1);
      const sheet = document.querySelector(".ios-confirm");
      check("Import adds every word but tells me in a notice which don't match raume's tables, and keeps the list on the device", added.length === 3
        && !!sheet && /2 words don’t match raume’s tables/.test(sheet.textContent)
        && JSON.parse(window.localStorage.getItem("raume-import-flags") || "[]").length === 2);
      if (sheet) document.getElementById("iosConfirmCancel").click();
      const list = () => czq(".cv-differ-list");
      check("...and lists them under Import as rows saying what differs, with Use raume's for 2 words and Keep mine as action rows",
        !!list() && list().querySelectorAll(".cv-owned-row").length === 2 && /raume writes it エビ/.test(list().textContent)
        && /raume’s English: toilet/.test(list().textContent) && /Use raume’s for 2 words/.test((czq(".cv-use-raume-all.set-action") || {}).textContent) && !!czq(".cv-keep-mine.set-action"));
      const ebi = added.find(r => r.romaji === "ebi");
      czq('.cv-differ-list [data-go="word"][data-id="' + ebi.id + '"]').click();
      check("...a flagged word's edit screen goes back to Import a list, says what differs and offers Use raume's",
        czScreen() === "word" && /Import a list/.test(czq(".cz-back").textContent) && /raume writes it エビ/.test((czq(".cv-differ-foot") || {}).textContent) && !!czq(".cv-use-raume.set-action"));
      czq(".cv-use-raume").click();
      check("...Use raume's gives the word raume's spelling, keeps it, goes back and takes it off the list",
        czScreen() === "import" && cvNs.customRows().find(r => r.id === ebi.id).jp.map(x => x.text).join("") === "エビ"
        && list().querySelectorAll(".cv-owned-row").length === 1);
      const toilet = added.find(r => r.romaji === "toire");
      czq('.cv-differ-list [data-go="word"][data-id="' + toilet.id + '"]').click();
      check("...a flagged word opens its edit screen, and saving raume's wording clears the list", (() => {
        if (czScreen() !== "word") return false;
        czq(".cv-word-input").value = "トイレ, toire, toilet";
        czq(".cv-edit-save").click();
        if (czScreen() !== "import") czBack();
        return czScreen() === "import" && !list() && !window.localStorage.getItem("raume-import-flags");
      })());
      czq(".cv-import-text").value = "茄(な)子(す)\tnasu\tegg plant";
      czq(".cv-import-btn").click();
      const odd = cvNs.customRows().filter(r => before.indexOf(r.id) === -1 && added.every(a => a.id !== r.id));
      if (document.querySelector(".ios-confirm")) document.getElementById("iosConfirmCancel").click();
      check("...Keep mine leaves a flagged word as it is and empties the list", (() => {
        if (!list() || !czq(".cv-keep-mine")) return false;
        czq(".cv-keep-mine").click();
        return !list() && !window.localStorage.getItem("raume-import-flags")
          && odd.length === 1 && cvNs.customRows().some(r => r.id === odd[0].id && r.english === "egg plant");
      })());
      cvNs.deleteRows(added.concat(odd).map(r => r.id));
      czq(".cv-import-text").value = "ぴえろ,piero,clown\nごぼう,gobou,burdock root,N2";
      czq(".cv-import-btn").click();
      if (document.querySelector(".ios-confirm")) document.getElementById("iosConfirmCancel").click();
      const bare = () => [...document.querySelectorAll("#customizePage .cv-bare-list [data-go]")];
      const clown = cvNs.customRows().find(r => r.romaji === "piero"), listed = bare().map(b => b.dataset.id).join();
      if (bare()[0]) bare()[0].click();
      const picker = czq(".cv-level"), opened = !!picker && picker.value === "0" && picker.options.length === 6;
      if (picker) { picker.value = "3"; czq(".cv-edit-save").click(); }
      check("...an imported word on no JLPT list is listed, and its edit screen's JLPT level takes it off", listed === clown.id && opened
        && czScreen() === "import" && !bare().length && cvNs.customRows().find(r => r.id === clown.id).jlpt === 3, [listed, opened, bare().length].join(" | "));
      cvNs.deleteRows(cvNs.customRows().filter(r => r.romaji === "piero" || r.romaji === "gobou").map(r => r.id));
      window.localStorage.removeItem("raume-import-flags");
    }
    czOpen();
    czGo("words");
    czGo("wtable", vegTable.id);
    const delBtn = () => document.querySelector('#customizePage .cv-del-row[data-row="' + made.id + '"]');
    check("deleting your own word happens at once with Undo (no sheet), and Undo puts it back under the same id", (() => {
      if (!delBtn()) return false;
      delBtn().click();
      const toast = document.querySelector(".undo-toast");
      const gone = !document.querySelector(".ios-confirm") && !vegTable.rows.some(r => r.id === made.id)
        && !!toast && /Word deleted/.test(toast.textContent);
      toast.querySelector(".undo-toast-btn").click();
      window.RaumeStudy.vocab.buildAllRows();
      return gone && vegTable.rows.some(r => r.id === made.id) && !!document.querySelector('#vocabulary tr[data-vocab-id="' + made.id + '"]');
    })());
    if (delBtn()) delBtn().click(); else cvNs.deleteRow(made.id);
    const sensei = cvNs.addRow(String(vegTable.id), cvNs.parseImport("先(せん)生(せい),sensei,teacher").rows[0]);
    const kana = cvNs.addRow(String(vegTable.id), cvNs.parseImport("せんせい,sensei,teacher").rows[0]);
    check("your own word takes the JLPT level of the same word in raume's tables, written alike or read alike", (() => {
      const row = id => vegTable.rows.find(r => r.id === id);
      window.RaumeStudy.vocab.buildAllRows();
      const tr = document.querySelector('#vocabulary tr[data-vocab-id="' + sensei.id + '"]');
      return row(sensei.id).jlpt === 5 && row(kana.id).jlpt === 5 && !!tr && tr.dataset.jlpt === "5"
        && window.RaumeStudy.flashcards.vocabIndex.getVocabIndex()[sensei.id].jlpt === 5 && !row(made.id);
    })());
    check("a word the table already has isn't added twice -- mine, raume's own, or a line repeated in one paste", (() => {
      const builtIn = vegTable.rows.find(r => !r.__custom && r.type === "word" && r.jp.every(s => !s.kanji || s.kanji.length === 1));
      const jp = builtIn.jp.map(s => s.kanji ? s.kanji + "(" + s.reading + ")" : s.text).join("");
      const res = cvNs.parseImport([jp + "," + builtIn.romaji + "," + builtIn.english, "せんせい,Sensei,teacher", "茄(な)子(す),nasu,eggplant", "茄(な)子(す),nasu,eggplant"].join("\n"));
      const flags = cvNs.duplicatesIn(String(vegTable.id), res.rows);
      const n = vegTable.rows.length;
      const added = cvNs.addRows(String(vegTable.id), res.rows);
      const ok = flags.join() === "true,true,false,true" && added.length === 1 && vegTable.rows.length === n + 1;
      added.forEach(r => cvNs.deleteRow(r.id));
      return ok;
    })());
    check("a homograph with another meaning is its own word, and an import's lessons reach only the one it means", (() => {
      const soba = cvNs.addRows(String(vegTable.id), cvNs.parseImport("そば\tsoba\tsoba\t1\nそば\tsoba\tbeside, near\t2").rows);
      const again = cvNs.parseImport("そば\tsoba\tnear\t5").rows;
      const filed = cvNs.duplicatesIn(String(vegTable.id), again)[0] && cvNs.addLessons(String(vegTable.id), again);
      const lessons = soba.map(r => cvNs.customRows().find(x => x.id === r.id).lessons.join()).join(" | ");
      cvNs.deleteRows(soba.map(r => r.id));
      return soba.length === 2 && filed === 1 && lessons === "1 | 2,5";
    })());
    cvNs.deleteRow(sensei.id);
    cvNs.deleteRow(kana.id);
    check("deleting it again removes it, restoring the dataset", vegTable.rows.length === before
      && !window.RaumeStudy.flashcards.vocabIndex.getVocabIndex()[made.id]);
  }
  czOpen();
  czGo("words");
  check("My words: \"‹ Customise\", Add a word and Import a list as › rows, then Words I've added as a grey group header", (() => {
    const rows = [...document.querySelectorAll("#customizePage .set-card > .set-push")].map(r => r.firstChild.textContent);
    const h = [...document.querySelectorAll("#customizePage .help-head")].find(x => /Words I/.test(x.textContent));
    return czq(".cz-back").textContent === "Customise" && rows.join() === "Add a word,Import a list" && !!h;
  })());
  check("...a guest sees no New table row (accounts only)", !czq('[data-go="new"]'));
  // Signed in (stub remote): a table just created becomes the target of
  // both Add a word and Import, so its first words land in it.
  {
    // The account's copy wins on sign-in: a table another device deleted
    // isn't sent back up from this one; an offline add still waiting here
    // stays, and a delete still waiting keeps the thing gone.
    const sent = [];
    cvNs.setRemote({ addRows(r) { sent.push(...r.map(x => x.id)); }, deleteRows() {}, addTable(t) { sent.push(t.id); }, deleteTable() {} });
    const keep = { tables: cvNs.customTables(), rows: cvNs.customRows() };
    const row = (id) => ({ id, tableId: "ct-sync", jp: [{ text: "あ" }], romaji: "a", english: "a" });
    cvNs.applyRemote({ tables: [{ id: "ct-sync", title: "Sync", category: "Small Words" }], rows: [row("cv-s1"), row("cv-s2")] });
    cvNs.applyRemote({ tables: [], rows: [] });
    const deletedElsewhere = !cvNs.customTables().some(t => t.id === "ct-sync") && !cvNs.customRows().some(r => r.tableId === "ct-sync")
      && !sent.some(id => /^(ct-sync|cv-s\d)$/.test(id));
    cvNs.applyRemote({ tables: [{ id: "ct-sync", title: "Sync", category: "Small Words" }], rows: [row("cv-s1"), row("cv-s2")] });
    cvNs.applyRemote({ tables: [], rows: [row("cv-s2")] }, { added: { "ct-sync": true, "cv-s1": true }, deleted: { "cv-s2": true } });
    const ids = cvNs.customRows().filter(r => r.tableId === "ct-sync").map(r => r.id);
    check("sign-in takes the account's copy: what another device deleted stays deleted and isn't sent back; an unsent add stays, an unsent delete stays gone",
      deletedElsewhere && cvNs.customTables().some(t => t.id === "ct-sync") && ids.join() === "cv-s1" && !sent.some(id => /^(ct-sync|cv-s\d)$/.test(id)));
    cvNs.applyRemote(keep);
  }
  cvNs.setRemote({ addRows() {}, deleteRows() {}, addTable() {}, deleteTable() {} });
  czOpen(); // reopen so it renders signed-in
  czGo("words");
  check("signed in, My words offers New table", !!czq('[data-go="new"]'));
  czGo("new");
  document.querySelector("#customizePage .cv-new-title").value = "Positions";
  check("New table's Category is a pop-up of the real places: each Vocabulary group, New category… (not Kanji, no Grammar)", (() => {
    const sel = document.querySelector("#customizePage select.cv-new-cat");
    const groups = sel ? [...sel.querySelectorAll("optgroup")].map(g => g.label) : [];
    const opts = sel ? [...sel.options].map(o => o.value) : [];
    return !!sel && groups.join() === "Vocabulary" && opts.includes("Around Town") && opts.includes("Small Words") && !opts.includes("Grammar")
      && opts.includes("__new") && !opts.includes("N5 Kanji") && sel.value === "" && !opts.includes("My vocabulary")
      && sel.closest(".cv-cat-field").nextElementSibling.hidden;
  })());
  {
    const sel = document.querySelector("#customizePage select.cv-new-cat");
    sel.value = "__new";
    sel.dispatchEvent(new window.Event("change", { bubbles: true }));
    check("...New category… opens a name field", !sel.closest(".cv-cat-field").nextElementSibling.hidden);
    sel.value = "Small Words";
    sel.dispatchEvent(new window.Event("change", { bubbles: true }));
  }
  {
    const sel = document.querySelector("#customizePage select.cv-new-cat");
    sel.value = ""; sel.dispatchEvent(new window.Event("change", { bubbles: true }));
    document.querySelector("#customizePage .cv-new-btn").click();
    check("...Create table without a category makes nothing (Choose… asks for one)", !cvNs.customTables().some(t => t.title === "Positions"));
    sel.value = "Small Words"; sel.dispatchEvent(new window.Event("change", { bubbles: true }));
  }
  document.querySelector("#customizePage .cv-new-btn").click();
  const newTable = cvNs.customTables().find(t => t.title === "Positions");
  check("...the table is filed under the picked category", !!newTable && newTable.category === "Small Words");
  check("...and its screen replaces the form: \"‹ My words\" back", czScreen() === "wtable" && czq(".cz-back").textContent === "My words");
  if (newTable) {
    const catField = () => document.querySelector('#customizePage select.cv-cat-input[data-table="' + newTable.id + '"]');
    check("your own table shows its Category, editable", !!catField() && catField().value === "Small Words");
    catField().value = "People & Daily Life";
    catField().dispatchEvent(new window.Event("change", { bubbles: true }));
    check("...changing it files the table under that category", cvNs.customTables().find(t => t.id === newTable.id).category === "People & Daily Life");
    catField().value = "__new";
    catField().dispatchEvent(new window.Event("change", { bubbles: true }));
    const nameField = catField().closest(".cv-cat-field").nextElementSibling.querySelector(".cv-cat-name");
    nameField.value = "Places";
    nameField.dispatchEvent(new window.Event("change", { bubbles: true }));
    check("...or under a new category typed in", cvNs.customTables().find(t => t.id === newTable.id).category === "Places");
    catField().value = "__new";
    catField().dispatchEvent(new window.Event("change", { bubbles: true }));
    const nameField2 = catField().closest(".cv-cat-field").nextElementSibling.querySelector(".cv-cat-name");
    const realAlert = window.alert; let alerted = false; window.alert = () => { alerted = true; };
    nameField2.value = "vocabulary";
    nameField2.dispatchEvent(new window.Event("change", { bubbles: true }));
    window.alert = realAlert;
    const notice = document.querySelector(".ios-confirm");
    check("...but not a page's own name (Vocabulary): an OK notice says so (never window.alert) and the table stays where it was", cvNs.customTables().find(t => t.id === newTable.id).category === "Places"
      && !alerted && !!notice && /name of a page/.test(notice.textContent) && !notice.querySelector("#iosConfirmGo") && notice.querySelector("#iosConfirmCancel").textContent === "OK");
    if (notice) notice.querySelector("#iosConfirmCancel").click();
    catField().value = "Small Words";
    catField().dispatchEvent(new window.Event("change", { bubbles: true }));
  }
  const tableBtn = kind => document.querySelector('#customizePage .cv-table-btn[data-kind="' + kind + '"]');
  czBack(); czGo("import");
  const importTarget = tableBtn("import").dataset.value;
  czBack(); czGo("add");
  check("creating a table opens its screen and selects it in Add a word and Import", !!newTable
    && tableBtn("add").dataset.value === newTable.id && importTarget === newTable.id
    && /Positions/.test(tableBtn("add").textContent) && tableBtn("add").getAttribute("aria-haspopup") === "dialog");
  if (newTable) {
    const sheet = () => document.querySelector(".tpick");
    const rows = () => [...document.querySelectorAll(".tpick .tpick-row")];
    const type = v => { const f = document.querySelector(".tpick-search"); f.value = v; f.dispatchEvent(new window.Event("input", { bubbles: true })); };
    document.querySelector("#customizePage .cv-add-input").value = "上(うえ), ue, above";
    tableBtn("add").click();
    check("the Table row opens a searchable table sheet", !!sheet() && sheet().querySelector('[role="dialog"][aria-modal="true"]')
      && !!document.querySelector(".tpick-search") && rows().length > 20);
    check("...my own table sits under its own category, ticked as current", (() => {
      const r = rows().find(b => b.dataset.id === newTable.id);
      const list = r && r.closest(".tpick-list");
      return !!r && list.previousElementSibling.textContent === "Small Words" && r.getAttribute("aria-current") === "true"
        && !!r.querySelector(".tpick-check");
    })());
    type("posit");
    check("...typing narrows it to matching tables", rows().length >= 1 && rows().some(b => b.dataset.id === newTable.id)
      && rows().every(b => /posit/i.test(b.textContent) || /posit/i.test(b.closest(".tpick-list").previousElementSibling.textContent)));
    type("small words");
    check("...a category name matches all its tables", rows().some(b => b.dataset.id === newTable.id) && rows().length > 1);
    type("zzzzqq");
    check("...and says so when nothing matches", rows().length === 0 && /No tables match/.test(document.querySelector(".tpick-body").textContent));
    type("");
    rows().find(b => b.dataset.id === "1").click();
    check("picking a table closes the sheet and updates only that row", !sheet() && tableBtn("add").dataset.value === "1"
      && document.querySelector("#customizePage .cv-add-input").value === "上(うえ), ue, above");
    tableBtn("add").click();
    check("...and it shows under Recent next time", document.querySelector(".tpick-cat").textContent === "Recent"
      && document.querySelector(".tpick-list .tpick-row").dataset.id === "1");
    type("positions");
    document.querySelector(".tpick-search").dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    check("Return in the search picks the first match", !sheet() && tableBtn("add").dataset.value === newTable.id);
    czBack(); czGo("import");
    tableBtn("import").click();
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    check("Escape closes the sheet without changing anything", !sheet() && tableBtn("import").dataset.value === newTable.id
      && !document.body.classList.contains("tpick-open"));
    czBack(); czGo("add");
    document.querySelector("#customizePage .cv-add-input").value = "上(うえ), ue, above";
    document.querySelector("#customizePage .cv-add-btn").click();
    check("...and a word added straight after goes into it", cvNs.customRows().some(r => r.tableId === newTable.id && r.romaji === "ue"));
    check("search shows a word once: raume's row, not its repeat in your own table, naming that table under it (Also in:)", (() => {
      window.RaumeStudy.vocab.applyTableOrder(); // as entering a page does
      const s = document.getElementById("tableSearch");
      s.value = "above"; s.dispatchEvent(new window.Event("input", { bubbles: true }));
      const own = document.getElementById("table-" + newTable.id);
      const ownRow = own && own.querySelector("tbody tr");
      const raume = document.querySelector('#vocabulary .table-section:not([data-table^="ct-"]) tr[data-vocab-id="v0485"]');
      // My table has no match left, so it isn't even built for this search.
      const ok = !!own && (!ownRow || ownRow.classList.contains("search-hidden")) && own.classList.contains("search-hidden")
        && window.RaumeStudy.vocab.tableRows(newTable.id).some(r => r.romaji === "ue")
        && !!raume && !raume.classList.contains("search-hidden");
      const also = raume && raume.querySelector(".meaning-cell .search-also");
      const named = !!also && also.textContent === " also in Positions" && !!also.closest(".meaning-text");
      s.value = ""; s.dispatchEvent(new window.Event("input", { bubbles: true }));
      return ok && named && !document.querySelector("#vocabulary .search-also");
    })());
    check("search finds a table by its name, in any case, with every word in it", (() => {
      const s = document.getElementById("tableSearch");
      s.value = "POSITIONS"; s.dispatchEvent(new window.Event("input", { bubbles: true }));
      const own = document.getElementById("table-" + newTable.id);
      const ownRow = own && own.querySelector("tbody tr");
      const ok = !!own && !own.classList.contains("search-hidden") && !!ownRow && !ownRow.classList.contains("search-hidden");
      s.value = ""; s.dispatchEvent(new window.Event("input", { bubbles: true }));
      return ok;
    })());
    cvNs.deleteTable(newTable.id);
  }
  cvNs.setRemote(null);
  // Leaving a pushed screen steps back through history, which lands a tick later.
  // Under load the history step can land well after a fixed wait: wait
  // for the page to change (2 s at most), as the Match round check does.
  const settled = async ok => { for (let t = 0; t < 100 && !ok(); t++) await new Promise(r => setTimeout(r, 20)); };
  window.RaumeStudy.vocab.leaveUtilityPage();
  await settled(() => document.getElementById("customizePage").hidden);
  check("leaving Customise returns to the vocabulary view", document.getElementById("vocabPage").hidden === false && document.getElementById("customizePage").hidden === true);

  console.log("Help page (how this works)");
  const helpBtn = document.getElementById("helpToggle");
  check("the masthead has a help button", !!helpBtn);
  check("the Help page starts hidden", document.getElementById("helpPage").hidden === true);
  helpBtn.click();
  check("clicking it reveals the Help page and hides the reference", document.getElementById("helpPage").hidden === false && document.getElementById("vocabPage").hidden === true);
  check("Help is one search over How do I… and five topic rows, then Report a Problem and About raume -- every topic hidden until its row is tapped", (() => {
    const rows = [...document.querySelectorAll('#helpPage .help-menu .list-row')].map(r => r.textContent.trim());
    const topics = [...document.querySelectorAll("#helpPage .help-topic")];
    return rows.join("|") === "How do I…|Vocabulary and Kanji|Notes, Journal, Books and Links|Reviewing|Puzzles, games and quiz|Sync and backup|Report a Problem|About raume"
      && !!document.getElementById("helpSearch") && topics.length === 7 && topics.every(s => s.hidden)
      && topics.filter(s => !s.classList.contains("help-about")).every(s => s.querySelectorAll(".help-rows > li").length >= 5);
  })());
  // Lines said twice and the 140-character limit are the validator's.
  check("every Help line is a term + one short line", (() => {
    const lis = [...document.querySelectorAll("#helpPage .help-topic .help-rows > li")];
    return lis.length > 0 && lis.every(li => li.children.length === 2 && li.querySelector(".help-term") && li.querySelector(".help-desc"));
  })());
  {
    const field = document.getElementById("helpSearch");
    field.value = "typo";
    field.dispatchEvent(new window.Event("input", { bubbles: true }));
    const hits = [...document.querySelectorAll("#helpHits > li")];
    const found = hits.length === 1 && hits[0].querySelector(".help-term").textContent === "Typo" && hits[0].querySelector(".help-hit-topic").textContent === "Reviewing"
      && document.querySelector("#helpPage .help-menu").hidden;
    field.value = "zzqx";
    field.dispatchEvent(new window.Event("input", { bubbles: true }));
    const none = !document.getElementById("helpNoHits").hidden && document.getElementById("helpHits").hidden && /No Results for “zzqx”/.test(document.getElementById("helpNoHitsTitle").textContent);
    document.getElementById("helpSearchClear").click();
    check("Search filters every topic's lines as I type, each hit naming its topic in grey; nothing found says so; clearing brings the topics back",
      found && none && !document.querySelector("#helpPage .help-menu").hidden && document.getElementById("helpHits").hidden);
  }
  document.querySelector('#helpPage [data-help-topic="notes"]').click();
  check("a topic row pushes its list under \"‹ Help\", at its own address",
    !document.querySelector('[data-help-screen="notes"]').hidden && document.querySelector('[data-help-screen="home"]').hidden
      && !document.querySelector("#helpPage .help-back").hidden && document.querySelector("#helpPage > .utility-back").hidden && window.location.hash === "#help/notes");
  document.querySelector("#helpPage .help-back").click();
  check("...and ‹ Help comes back to the topics", !document.querySelector('[data-help-screen="home"]').hidden && document.querySelector('[data-help-screen="notes"]').hidden && window.location.hash === "#help");
  check("the version line sits once, at the foot of About raume, under the logo, not under every page",
    !document.querySelector(".site-footer") && document.querySelectorAll(".help-version").length === 1
      && document.querySelector(".help-about > p:last-of-type").classList.contains("help-version") && !!document.querySelector(".help-about .brand-lockup"));
  check("About raume holds Support raume (Ko-fi, a new tab) and the licences", (() => {
    const a = document.querySelector('.help-about a[href="https://ko-fi.com/raume"]');
    return !!a && a.target === "_blank" && document.querySelectorAll(".help-about .help-out").length === 8
      && /VOICEVOX:四国しこくめたん/.test(document.querySelector(".help-about").textContent);
  })());
  check("Help keeps the tab it was opened from lit, under the same \"‹ Vocabulary\" back",
    document.querySelector("#helpPage > .utility-back").textContent === "Vocabulary"
      && [...document.querySelectorAll('#siteNav .site-nav-link.active')].map(a => a.dataset.section).join() === "vocabulary");
  check("the help button reflects the active state", helpBtn.classList.contains("active"));
  document.querySelector("#helpPage > .utility-back").click();
  await settled(() => document.getElementById("helpPage").hidden && document.body.dataset.activePage === "vocabulary");
  check("its ‹ back returns to the page it was opened from", document.getElementById("helpPage").hidden === true
    && document.getElementById("vocabPage").hidden === false && document.body.dataset.activePage === "vocabulary");
  window.location.hash = "#help";
  await settled(() => !document.getElementById("helpPage").hidden);
  check("the #help hash routes to it", document.getElementById("helpPage").hidden === false && document.body.dataset.activePage === "help");

  console.log("Report a Problem (the account menu's row, Help's card)");
  {
    const BR = window.RaumeStudy.bugReports;
    const wait = () => new Promise(r => setTimeout(r, 20));
    // This device's copy is IndexedDB in the app; here, a plain array.
    let mem = [];
    BR.__testHooks.setBackend({ get: () => Promise.resolve(JSON.parse(JSON.stringify(mem))), put: list => { mem = JSON.parse(JSON.stringify(list)); return Promise.resolve(); } });
    await wait(); // the page change to Help is seen (it names the screen I came from)
    document.querySelector("#helpPage .help-report[data-report-open]").click();
    const q = sel => document.querySelector(".br " + sel);
    check("Help's Report a Problem card opens a sheet: Where already says the screen I came from (not Help), Send dimmed until there's text, no inline styles",
      !!q(".br-sheet") && q(".br-sheet").getAttribute("role") === "dialog" && q(".br-screen").value === "Vocabulary"
      && q(".br-send").disabled && !!q(".br-file") && document.querySelectorAll(".br [style]").length === 0);
    q(".br-body").value = "The chain restarts\nwhen I come back";
    q(".br-body").dispatchEvent(new window.Event("input", { bubbles: true }));
    const enabled = !q(".br-send").disabled && q(".br-send").textContent === "Save"; // a guest's goes nowhere
    q(".br-send").click();
    await wait();
    check("Send (as a guest) keeps it on this device with where, the device line and the build, closes the sheet and offers Undo",
      enabled && !document.querySelector(".br") && /Report saved/.test((document.querySelector(".undo-toast") || {}).textContent || "")
      && mem.length === 1 && mem[0].body === "The chain restarts\nwhen I come back" && mem[0].screen === "Vocabulary" && !!mem[0].device && !mem[0].fixed && !mem[0].uid);
    check("Copy All writes the open reports as plain text, numbered, with where and when",
      /^raume problem reports \(1 open\)\n\n1\. .+ · Vocabulary\nThe chain restarts\nwhen I come back\n/.test(BR.reportsText(mem)));
    BR.open();
    await wait();
    const count = q(".br-count").textContent;
    q('[data-go="list"]').click();
    const listed = count === "1" && document.querySelectorAll(".br .br-item").length === 1 && q(".br-tick").getAttribute("aria-pressed") === "false";
    q(".br-tick").click();
    await wait();
    const movedOff = mem[0].fixed === true && !!mem[0].fixed_at && !document.querySelector(".br .br-item");
    q('[data-filter="fixed"]').click();
    check("My Reports lists it under Open; its circle marks it fixed (saved), and it moves to Fixed",
      listed && movedOff && document.querySelectorAll(".br .br-item-fixed").length === 1);
    q('[data-act="delfixed"]').click();
    document.getElementById("iosConfirmGo").click();
    await wait();
    check("Delete Fixed Reports asks first, then removes them", mem.length === 0 && !document.querySelector(".br .br-item"));
    BR.close();
    // Signing out with a report that never went up asks what to do with it.
    const ops = window.RaumeStudy.flashcards.dataOps, realUser = ops.currentUser;
    let signedOut = 0;
    const realSignOut = BR.__testHooks.setPlainSignOut(() => { signedOut++; });
    ops.currentUser = () => ({ id: "u1" });
    mem = [{ id: "w1", uid: "u1", body: "stuck", created_at: "2026-11-29T10:00:00Z" }, { id: "g1", body: "a guest's", created_at: "2026-11-28T10:00:00Z" }];
    window.RaumeStudy.flashcards.signOut();
    await wait();
    const keepBtn = document.getElementById("iosConfirmGo"), dropBtn = document.getElementById("iosConfirmOther");
    check("Sign out with an unsent report asks first: Keep Reports on This Device for Later, Delete Reports from This Device, or Cancel",
      signedOut === 0 && !!keepBtn && !!dropBtn && keepBtn.textContent === "Keep Reports on This Device for Later"
      && dropBtn.textContent === "Delete Reports from This Device" && dropBtn.classList.contains("ios-confirm-destroy")
      && /1 problem report hasn’t been sent yet/.test(document.getElementById("iosConfirmMsg").textContent));
    keepBtn.click();
    await wait();
    check("...Keep signs out and leaves the report on this device", signedOut === 1 && mem.length === 2 && !document.querySelector(".ios-confirm"));
    window.RaumeStudy.flashcards.signOut();
    await wait();
    document.getElementById("iosConfirmOther").click();
    await wait();
    check("...Delete removes only this account's unsent reports, then signs out", signedOut === 2 && mem.length === 1 && mem[0].id === "g1");
    window.RaumeStudy.flashcards.signOut();
    await wait();
    check("...with none waiting, it signs out without asking", signedOut === 3 && !document.querySelector(".ios-confirm"));
    ops.currentUser = realUser;
    BR.__testHooks.setPlainSignOut(realSignOut);
    mem = [];
    check("About raume's Privacy says where data is, who can read it and what signing out leaves, nothing behind a tap", (() => {
      const t = document.querySelector(".help-about .help-rows").textContent;
      return !document.querySelector(".help-about .set-info")
        && [/stays in this browser/, /until its data is cleared/, /Supabase project in the EU/, /Only I have access/, /isn’t end-to-end encrypted/, /unencrypted, or deleted/, /GitHub Pages/].every((r) => r.test(t));
    })());
    const toast = document.querySelector(".undo-toast");
    if (toast) toast.remove();
  }
  helpBtn.click();
  check("clicking the help button again returns to the reference", document.getElementById("vocabPage").hidden === false && document.getElementById("helpPage").hidden === true);
  window.location.hash = "";

  console.log("Notes page (the reader's own class notes)");
  const notesBtn = document.querySelector('#siteNav .site-nav-link[data-page="notes"]');
  check("Library is a nav tab (where Travel was), not a masthead glyph or account-menu row", !!notesBtn
    && !document.getElementById("notesToggle") && !document.querySelector('#accountMenu [data-menu-go="notes"]'));
  check("the Notes page starts hidden", document.getElementById("notesPage").hidden === true);
  notesBtn.click();
  check("tapping it shows Library, says #notes and marks only its tab active", document.getElementById("notesPage").hidden === false
    && document.getElementById("vocabPage").hidden === true && window.location.hash === "#notes" && notesBtn.classList.contains("active")
    && document.querySelectorAll("#siteNav .site-nav-link.active").length === 1 && document.body.dataset.activePage === "notes");
  check("signed out, it explains notes are private to an account and offers Sign in -- no Add", (() => {
    const p = document.getElementById("notesPage");
    return /private to my account/.test(p.textContent) && !!document.getElementById("notesSignIn") && !document.getElementById("notesAdd");
  })());
  check("its Notes | Journal | Books | Links sits in the list's one toolbar row, no filter or search without notes", (() => {
    const bar = document.querySelector("#notesPage .notes-toolbar");
    return !!bar && !!bar.querySelector(":scope > .jr-seg") && !bar.querySelector(".notes-filter, .notes-search")
      && !document.querySelector("#notesPage .notes-titlebar .notes-add");
  })());
  check("no inline style attribute on the Notes page", document.querySelectorAll("#notesPage [style]").length === 0);
  window.location.hash = "#notes/abc";
  await new Promise(r => setTimeout(r, 0)); // jsdom delivers popstate as its own task
  check("#notes/<id> routes to the reader with a ‹ Notes back button", document.body.dataset.activePage === "notes" && !!document.getElementById("notesBack"));
  notesBtn.click();
  check("tapping the Library tab from a note goes back to the list", window.location.hash === "#notes" && !document.getElementById("notesBack"));
  document.querySelector('#siteNav .site-nav-link[data-section="vocabulary"]').click();
  check("Vocabulary takes you back to the reference", document.getElementById("vocabPage").hidden === false && document.getElementById("notesPage").hidden === true);
  window.location.hash = "";
  (() => {
    // A note written in raume (js/note-editor.js).
    const ne = window.RaumeStudy.noteEditor;
    const body = '<p><b><mark class="rw-hl" data-c="amber" style="color:red">Asking</mark></b> 今日は高い。</p>' +
      '<ul class="rw-todo nope"><li class="rw-done">Counters</li></ul><div class="rw-tg"><p class="rw-tg-h">More</p><div class="rw-tg-b"><p>もう少し</p></div></div>' +
      '<p><a href="javascript:alert(1)" onclick="window.__ran=1">bad</a><a href="https://example.com">good</a><script>window.__ran=1</script>' +
      '<img src="https://example.com/x.png"><span data-c="pink">plain</span></p><figure class="rw-img"><img src="data:image/png;base64,iVBORw0KGgo="></figure>';
    const file = ne.fileHtml("At the shop", body);
    check("a written note is its own kind of file (raume-note: written, article.rw), never a lesson note", ne.isWritten(new window.DOMParser().parseFromString(file, "text/html"))
      && !window.RaumeStudy.notes.__testHooks.isLessonNote(new window.DOMParser().parseFromString(file, "text/html")));
    const kept = ne.__testHooks.clean(file);
    check("...cleaned to its own markup: no script, on*, style=\"\", javascript: link, outside picture or unknown class or colour", !/script|onclick|style=|javascript:|example\.com\/x|nope|data-c="pink"/.test(kept)
      && /href="https:\/\/example\.com"/.test(kept) && /<mark class="rw-hl" data-c="amber">/.test(kept) && /<img src="data:image\/png/.test(kept) && /plain/.test(kept));
    const host = document.getElementById("notesPage");
    const spot = document.createElement("p");
    host.appendChild(spot);
    const ticks = [];
    const rd = ne.showWritten(file, spot, { onTick: b => ticks.push(b) });
    check("reading it: furigana on words raume knows, no speakers, toggles closed", !!rd.querySelector("ruby rt")
      && !rd.querySelector(".jp-speak-btn") && !rd.querySelector(".rw-tg.rw-open") && !host.querySelector("[style]") && !window.__ran);
    rd.querySelector(".rw-tg-h").click();
    check("...a toggle opens on a tap", !!rd.querySelector(".rw-tg.rw-open"));
    const out = ne.__testHooks.serialize(rd);
    check("...and saves back as written: no furigana or open state", !/<rt|<ruby|rw-open/.test(out) && /今日は高い/.test(out));
    rd.remove();
    const box = document.createElement("div");
    host.appendChild(box);
    const saved = [];
    const handle = ne.open(box, { title: "At the shop", html: file, onSave: (t, h) => saved.push([t, h]) });
    const edit = box.querySelector(".rw-edit");
    check("writing: the note opens in the editor, title and blocks as saved, with its bar", ne.isOpen() && box.querySelector(".rw-title").textContent === "At the shop"
      && !!edit && !!edit.querySelector(".rw-todo .rw-done") && box.querySelectorAll(".rw-bar [data-bar]").length === 7);
    check("...every bar glyph names itself", Array.from(box.querySelectorAll(".rw-bar-btn")).every(b => b.getAttribute("aria-label")));
    edit.dispatchEvent(new window.Event("input", { bubbles: true }));
    handle.close();
    check("...Done saves the note whole, as a written-note file", saved.length === 1 && saved[0][0] === "At the shop" && ne.isWritten(new window.DOMParser().parseFromString(saved[0][1], "text/html"))
      && !ne.isOpen());
    box.remove();
    // Tables in a written note.
    const tfile = ne.fileHtml("Tables", '<ul><li>x<table style="color:red"><tr><td class="a"><p>今日</p><p>two</p></td><td>b</td></tr><tr><td>c</td></tr></table></li></ul>');
    const tkept = ne.__testHooks.clean(tfile);
    check("a table is cleaned to plain cells: moved out of its list, the first row a header, rows evened, lines as <br>, no attributes",
      /^<ul><li>x<\/li><\/ul><table><thead><tr><th>今日<br>two<\/th><th>b<\/th><\/tr><\/thead><tbody><tr><td>c<\/td><td><\/td><\/tr><\/tbody><\/table>$/.test(tkept));
    const tspot = document.createElement("p");
    host.appendChild(tspot);
    const trd = ne.showWritten(tfile, tspot);
    check("...read in a sideways-scrolling holder, with furigana", !!trd.querySelector(".rw-tbl > table th ruby rt"));
    check("...and saved without its holder", !/rw-tbl/.test(ne.__testHooks.serialize(trd)) && /<table><thead>/.test(ne.__testHooks.serialize(trd)));
    // A lesson note converted to a written one (⋯ › Convert to Written Note).
    const lesson = '<!doctype html><html><head><meta name="raume-note" content="lesson"></head><body><article class="rn">' +
      '<header class="rn-top"><p class="rn-eyebrow">Thu 26 Nov 2026</p><h1>に or で</h1><p class="rn-desc">Where things happen.</p></header>' +
      '<section class="rn-sec" data-tile="blue"><h2 class="rn-sec-head"><span class="rn-sec-num">1</span><span>Particles</span><span class="rn-sub">Grammar</span></h2>' +
      '<div class="rn-list rn-one"><div class="rn-r"><div class="rn-lead rn-em">☕</div><div class="rn-st rn-ans"><div class="rn-jp">きっさてん<span class="particle">で</span> たべます</div>' +
      '<div class="rn-ro">kissaten de tabemasu</div><div class="rn-en">I eat at a café <span class="rn-note">· where</span></div></div></div>' +
      '<div class="rn-r"><div class="rn-lead rn-em">🏫</div><div class="rn-st rn-ans"><div class="rn-jp">がっこう<span class="particle">に</span> いきます</div><div class="rn-ro">gakkō ni ikimasu</div><div class="rn-en">I go to school</div></div></div></div>' +
      '<div class="rn-tips"><div class="rn-tip"><span class="rn-dot">ー</span><div>Long vowel.<div class="rn-ex"><span class="rn-ex-jp">テーブル</span><span class="rn-ex-ro">tēburu</span><span class="rn-ex-en">table</span></div></div></div></div>' +
      '</section></article></body></html>';
    const conv = window.RaumeStudy.notes.__testHooks.writtenHtml(lesson, "Thu 26 Nov 2026");
    const cdoc = new window.DOMParser().parseFromString(conv.html, "text/html");
    check("a lesson note converts to a written one: named by its topic, sections as headings, rows as a table, particles marked, tips with their examples",
      ne.isWritten(cdoc) && conv.title === "に or で" && !cdoc.querySelector("article h1") && cdoc.querySelector("article h2").textContent === "Particles"
      && cdoc.querySelectorAll("tbody tr").length === 2 && cdoc.querySelector("th").textContent === "Japanese"
      && !!cdoc.querySelector('td b span.rw-c[data-c="blue"]') && !/kissaten|Grammar|Thu 26/.test(cdoc.body.innerHTML)
      && /tēburu/.test(cdoc.querySelector("li ul li").textContent) && !cdoc.querySelector("[class^=rn], [class*=' rn']"));
    const drawnSpot = document.createElement("div");
    document.createElement("div").appendChild(drawnSpot);
    const drawnNote = ne.showWritten(conv.html, drawnSpot);
    check("...its particles drawn in the particle colour, which is never saved into the note", !!drawnNote.querySelector("b > .rw-c.particle") && !/particle/.test(ne.cleanHtml(drawnNote.innerHTML)));
    const leadFile = ne.fileHtml("Leads", "<p><b>に · へ</b> うちに</p><p><b>に</b> じかん</p><p><b>にほん</b></p>");
    const leads = ne.showWritten(leadFile, document.createElement("div").appendChild(document.createElement("div")));
    check("...and a bold particle leading a line too, に · へ as two, never a whole word", Array.from(leads.querySelectorAll("b .particle")).map(x => x.textContent).join() === "に,へ,に"
      && !/particle/.test(ne.cleanHtml(leads.innerHTML)));
    check("...and a written note isn't converted again", window.RaumeStudy.notes.__testHooks.writtenHtml(conv.html, "x") === null);
    trd.remove();
    const fc = ne.__testHooks.fromClipboard;
    check("pasting keeps a table: copied from a page or note, or a spreadsheet's tab-separated lines", /<table><thead><tr><th>a<\/th>/.test(fc('<meta charset="utf-8"><table><tr><td style="x">a</td></tr><tr><td>b</td></tr></table>', "a\nb") || "")
      && /<th>Word<\/th><th>Meaning<\/th>.*<td>ねこ<\/td><td>cat<\/td>/.test(fc("", "Word\tMeaning\nねこ\tcat\n") || "")
      && fc("<p>hi</p>", "just text") === null);
    const tbox = document.createElement("div");
    host.appendChild(tbox);
    const th2 = ne.open(tbox, { title: "T", html: "", onSave: () => {} });
    const ted = tbox.querySelector(".rw-edit");
    ne.__testHooks.putCaret(ted.querySelector("p"));
    ne.__testHooks.setBlock("table");
    const tbl = ted.querySelector(".rw-tbl > table");
    check("writing: + › Table puts a 2-column table with a header row in, caret in its first cell, the ⋯ over it", !!tbl && tbl.rows.length === 3 && tbl.rows[0].cells.length === 2
      && tbl.rows[0].cells[0].contains(window.getSelection().getRangeAt(0).startContainer) && !tbox.querySelector(".rw-tbl-more").hidden && !!ted.lastElementChild.matches("p"));
    ne.__testHooks.putCaret(tbl.rows[1].cells[0]);
    ne.__testHooks.tableTools();
    ["row", "col"].forEach(k => ne.__testHooks.tableAction(k));
    check("...the ⋯ adds a row and a column", tbl.rows.length === 4 && Array.from(tbl.rows).every(r => r.cells.length === 3) && tbl.rows[0].cells[1].localName === "th");
    ne.__testHooks.putCaret(tbl.rows[3].cells[2]);
    ne.__testHooks.cellStep(tbl.rows[3].cells[2], 1);
    check("...Tab past the last cell adds a row", tbl.rows.length === 5);
    ne.__testHooks.putCaret(tbl.rows[4].cells[0]);
    ne.__testHooks.tableTools();
    ["delrow", "delcol"].forEach(k => ne.__testHooks.tableAction(k));
    check("...and deletes a row and a column", tbl.rows.length === 4 && tbl.rows[0].cells.length === 2);
    ne.__testHooks.tableAction("deltable");
    check("...or the whole table", !ted.querySelector("table") && tbox.querySelector(".rw-tbl-more").hidden);
    const key = (k, o) => ted.dispatchEvent(new window.KeyboardEvent("keydown", Object.assign({ key: k, bubbles: true, cancelable: true }, o || {})));
    key("z", { metaKey: true });
    check("...⌘Z brings the table back (the editor's own undo, which Safari allows)", !!ted.querySelector(".rw-tbl > table"));
    key("z", { metaKey: true, shiftKey: true });
    check("...and ⇧⌘Z takes it away again", !ted.querySelector("table"));
    const rowsOf = r => '<div class="rw-tbl"><table><thead><tr><th>a</th><th>b</th></tr></thead><tbody>' + r + "</tbody></table></div><p><br></p>";
    const noRow = "<tr><td><br></td><td><br></td></tr>";
    ted.innerHTML = rowsOf("<tr><td>x</td><td>y</td></tr>" + noRow + noRow);
    ne.__testHooks.record();
    ne.__testHooks.putCaret(ted.querySelector("tr:last-child td"));
    key("Backspace");
    check("...Backspace in an empty row takes the row out, the caret in the row above", ted.querySelectorAll("tbody tr").length === 2
      && ted.querySelectorAll("tbody tr")[1].contains(window.getSelection().getRangeAt(0).startContainer));
    ne.__testHooks.putCaret(ted.lastElementChild);
    key("Backspace");
    check("...and from the line under the table, an empty last row", ted.querySelectorAll("tbody tr").length === 1 && /y/.test(ted.textContent) && ted.lastElementChild.localName === "p");
    ted.innerHTML = rowsOf(noRow);
    ne.__testHooks.record();
    ne.__testHooks.putCaret(ted.querySelector("td"));
    key("Backspace");
    check("...but the only row under a header stays", ted.querySelectorAll("tbody tr").length === 1);
    ted.innerHTML = "<p>a</p><hr><p>b</p>";
    ne.__testHooks.record();
    ne.__testHooks.putCaret(ted.children[2]);
    key("Backspace");
    check("...Backspace at the start of a line deletes the divider before it", ted.innerHTML === "<p>a</p><p>b</p>");
    ted.innerHTML = "<p>a</p><hr>";
    const lastHr = ted.querySelector("hr");
    lastHr.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    key("Backspace");
    check("...a tapped divider goes with Backspace, the last one too", !ted.querySelector("hr") && ted.firstElementChild.textContent === "a");
    ted.innerHTML = '<p>alpha</p><div class="rw-tbl"><table><tbody><tr><td>x</td></tr></tbody></table></div><p>beta</p>';
    ne.__testHooks.record();
    const across = document.createRange();
    across.setStart(ted.firstChild.firstChild, 2);
    across.setEnd(ted.lastChild.firstChild, 2);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(across);
    key("Backspace");
    check("...a selection across a table deletes it and joins the two lines", ted.innerHTML === "<p>alta</p>");
    tbox.querySelector('[data-bar="undo"]').click();
    check("...and the bar's Undo puts it all back", /alpha/.test(ted.textContent) && !!ted.querySelector("table") && /beta/.test(ted.textContent));
    ted.innerHTML = "<p>one</p><p>two</p><p>three</p>";
    ne.__testHooks.record();
    ne.__testHooks.putCaret(ted.children[0]);
    ne.__testHooks.blockTools();
    const btools = tbox.querySelector(".rw-blk-tools"), bmenu = tbox.querySelector(".rw-blk-menu");
    check("blocks: the grip shows beside the line the caret is in", !!btools && !btools.hidden && !btools.querySelector(".rw-blk-add") && !!btools.querySelector(".rw-blk-grip[aria-label]"));
    btools.querySelector(".rw-blk-grip").click();
    const bitems = Array.from(bmenu.querySelectorAll("[data-blk]"));
    check("...tapping the grip opens Add below, Move up (off on the first line), Move down, Turn into and Delete", !bmenu.hidden
      && bitems.map(b => b.textContent).join("|") === "Add below|Move up|Move down|Turn into…|Delete" && bitems[1].disabled && !bitems[2].disabled);
    bmenu.querySelector('[data-blk="down"]').click();
    check("...Move down moves it one line", Array.from(ted.children).map(n => n.textContent).join(",") === "two,one,three" && bmenu.hidden);
    key("ArrowDown", { metaKey: true, shiftKey: true });
    check("...⇧⌘↓ moves it again", Array.from(ted.children).map(n => n.textContent).join(",") === "two,three,one");
    key("z", { metaKey: true });
    check("...and a move is one undo step", Array.from(ted.children).map(n => n.textContent).join(",") === "two,one,three");
    ne.__testHooks.putCaret(ted.children[0]);
    ne.__testHooks.blockTools();
    btools.querySelector(".rw-blk-grip").click();
    bmenu.querySelector('[data-blk="add"]').click();
    check("...Add below opens an empty line under the block, with the block list", ted.children[1].localName === "p" && !ted.children[1].textContent
      && !tbox.querySelector(".rw-panel").hidden && !!tbox.querySelector(".rw-panel [data-block]"));
    ne.__testHooks.putCaret(ted.children[0]);
    ne.__testHooks.blockTools();
    btools.querySelector(".rw-blk-grip").click();
    bmenu.querySelector('[data-blk="delete"]').click();
    check("...and Delete takes the block out", !/two/.test(ted.textContent) && /one/.test(ted.textContent));
    ted.innerHTML = "<ul><li>a</li><li>b</li></ul><p>c</p>";
    ne.__testHooks.putCaret(ted.querySelectorAll("li")[1]);
    ne.__testHooks.blockTools();
    btools.querySelector(".rw-blk-grip").click();
    bmenu.querySelector('[data-bg="green"]').click();
    check("...Row colour colours the list item I'm in, not the list", ted.querySelectorAll("li")[1].getAttribute("data-bg") === "green" && ted.querySelectorAll("[data-bg]").length === 1 && bmenu.hidden);
    const colourFile = ne.fileHtml("Rows", '<div class="rw-toc">old</div><h2>One</h2><p data-bg="blue">x</p><p data-bg="pink">y</p><h3>Two</h3><table><tr><th>a</th></tr><tr data-bg="clay"><td>b</td></tr></table>');
    const colourRead = ne.showWritten(colourFile, tbox.appendChild(document.createElement("div")));
    check("row colours keep only raume's hues, a table row's too, and the table of contents lists the headings", colourRead.querySelectorAll("[data-bg]").length === 2 && !!colourRead.querySelector('tr[data-bg="clay"]')
      && Array.from(colourRead.querySelectorAll(".rw-toc-i")).map(b => b.textContent).join() === "One,Two");
    check("...which is saved empty", /<div class="rw-toc"><\/div>/.test(ne.__testHooks.serialize(colourRead)));
    th2.close();
    tbox.remove();
  })();
  (() => {
    const nh = window.RaumeStudy.notes.__testHooks;
    const lesson = '<html><head><meta name="raume-note" content="1"><meta name="raume-note-date" content="2026-11-21">' +
      '<title>Sat, Nov 21st 2026</title><style>body{color:red}</style><script>window.__ran=1</script></head><body><article class="rn">' +
      '<section class="rn-sec" data-tile="blue" style="color:red" onclick="window.__ran=1">' +
      '<div class="rn-st rn-ans"><div class="rn-jp"><ruby>町<rt>まち</rt></ruby>です</div><div class="rn-ro">machi desu</div><div class="rn-en">It’s a town.</div></div>' +
      '<img src="x" onerror="window.__ran=1"><a href="javascript:alert(1)">link text</a><iframe src="https://example.com"></iframe>' +
      '<svg viewBox="0 0 80 50" onload="window.__ran=1"><circle class="pk-dot" cx="4" cy="4" r="2" fill="#d0584e" stroke-width="1.5"/><path d="M0 0h4" stroke="url(https://example.com/#a)"/></svg></section></article></body></html>';
    const parser0 = html => new window.DOMParser().parseFromString(html, "text/html");
    const d = nh.describeFile(lesson, "whatever.html", 0);
    check("a lesson note names itself and its date (<title>, raume-note-date)", d.title === "Sat, Nov 21st 2026" && d.date === "2026-11-21");
    check("any other file is named after the file, dated by it", (() => {
      const o = nh.describeFile("<p>hi</p>", "Week 3.html", new Date(2026, 10, 7).getTime());
      return o.title === "Week 3" && o.date === "2026-11-07";
    })());
    const kitOriginal = '<html><head><title>Japanese · Lesson 9</title><style>.page{zoom:1.32}</style></head><body>' +
      '<nav class="toolbar"><div class="tb-group"><button data-pref="romaji">Romaji</button></div></nav><main class="page">' +
      '<header class="top"><div class="eyebrow">Japanese · Lesson 9</div><h1>At the station</h1><p class="desc">Trains.</p><p class="howto">Tap to hear.</p></header>' +
      '<section class="c-pink" id="s1"><div class="sec-head"><span class="sec-num">1</span><h2>Where<span class="sub">どこ</span></h2></div>' +
      '<div class="card list qa"><div class="r"><div class="lead em">🚉</div><div class="st"><div class="jp">えき</div><div class="ro">eki</div><div class="en">station</div></div></div></div></section>' +
      '</main><script>x()</script></body></html>';
    check("an original lesson-kit page is recognised and named by its date, never a lesson number", nh.isKitOriginal(parser0(kitOriginal))
      && nh.describeFile(kitOriginal, "Japanese-Lesson-9.html", new Date(2026, 10, 12).getTime()).title === "Thu 12 Nov 2026");
    check("...and turned into a lesson note: rn classes, the section's hue (pink as clay), its head rebuilt, no toolbar, script or how-to line", (() => {
      const d = nh.fromKit(kitOriginal);
      const sec = d.querySelector("article.rn section.rn-sec");
      return !!sec && sec.getAttribute("data-tile") === "clay" && sec.querySelector(".rn-sec-head .rn-sec-num").textContent === "1"
        && sec.querySelector(".rn-sec-head .rn-sub").textContent === "どこ" && !!d.querySelector(".rn-list.rn-qa .rn-r .rn-st .rn-jp")
        && !d.querySelector(".toolbar, script, .howto, .st, .card") && !!d.querySelector(".rn-top h1");
    })());
    const parser = new window.DOMParser();
    check("only a file marked raume-note with an article.rn counts as a lesson note", nh.isLessonNote(parser.parseFromString(lesson, "text/html"))
      && !nh.isLessonNote(parser.parseFromString('<article class="rn"></article>', "text/html")));
    const host = document.getElementById("notesPage");
    const spot = document.createElement("p");
    host.appendChild(spot);
    nh.showLessonHtml(lesson, spot);
    const rn = host.querySelector(".rn");
    check("a lesson note is drawn into raume's own page as .rn, its text intact", !!rn && /machi desu/.test(rn.textContent) && !!rn.querySelector("ruby rt"));
    check("...with nothing that runs, loads or styles itself: no script, style, iframe, img, link, on* or style=\"\"", !!rn
      && !rn.querySelector("script, style, iframe, img, a") && !rn.querySelector("[style], [onclick], [onload], [onerror]")
      && !window.__ran && /link text/.test(rn.textContent));
    check("...keeping its classes, tile hue and simple drawings with their own colours, but no paint that points anywhere", !!rn && !!rn.querySelector('.rn-sec[data-tile="blue"]') && !!rn.querySelector('svg circle.pk-dot[cx][fill="#d0584e"][stroke-width]')
      && !rn.querySelector("svg path[stroke]"));
    check("a note has no speakers", !!rn && !!rn.querySelector(".rn-jp") && !rn.querySelector(".jp-speak-btn"));
    check("a note's own words stay plain, none underlined or tappable", !!rn && !rn.querySelector(".nw"));
    check("a Journal question's words that raume has are underlined -- across its spaces -- but never a particle, a clock time or a name's first kana", (() => {
      const box = document.createElement("p");
      host.appendChild(box);
      box.textContent = "わたしは 7じに おきます。しごとに いきます。ごちそうさま でした。たつおさん";
      window.RaumeStudy.notes.linkWordsIn([box]);
      const words = [...box.querySelectorAll(".nw")].map(w => w.textContent.replace(/\s+/g, ""));
      const ok = ["わたし", "おきます", "しごと", "いきます", "ごちそうさまでした"].every(w => words.includes(w))
        && !words.some(w => /^[はに]$|じ|たつ/.test(w));
      const w = [...box.querySelectorAll(".nw")].find(x => x.textContent === "しごと");
      w.click();
      const pop = document.querySelector(".nw-pop");
      const opens = !!pop && /しごと|仕し事ごと/.test(pop.textContent) && !!pop.querySelector(".nw-open[data-open][data-table]");
      document.body.click();
      const closed = !document.querySelector(".nw-pop");
      box.remove();
      return ok && opens && closed;
    })());
    check("a marked particle may end a linked word (そうですか) but never starts or sits inside one (は｜し is not はし)", (() => {
      const note = document.createElement("p");
      host.appendChild(note);
      note.innerHTML = 'そうです<span class="particle">か</span>。わたし<span class="particle">は</span>しごと';
      window.RaumeStudy.notes.linkWordsIn([note]);
      const words = [...note.querySelectorAll(".nw")].map(w => w.textContent.replace(/\s+/g, ""));
      const ok = words.includes("そうですか") && words.includes("しごと") && !words.some(w => /はし/.test(w)) && !!note.querySelector(".nw .particle");
      note.remove();
      return ok;
    })());
    check("a word is never read out of the middle of a longer one (うれしかった is うれしい, its かった not 買った), and a word whose kanji sit in an <rb> is linked once", (() => {
      const box = document.createElement("p");
      host.appendChild(box);
      box.innerHTML = 'うれしかった。<span class="jpword"><ruby><rb>寿司</rb><rt>すし</rt></ruby></span>';
      window.RaumeStudy.notes.linkWordsIn([box]);
      const links = box.querySelectorAll(".nw");
      const ok = links.length === 2 && !box.querySelector(".nw .nw") && links[0].textContent === "うれしかった" && !!links[1].querySelector("ruby");
      box.remove();
      return ok;
    })());
    check("every speaker reads a clock time, minutes and an age with the counter's own reading (7じ しちじ, 4じ よじ, 20ぷん にじゅっぷん, 18さい じゅうはっさい)", (() => {
      const box = document.createElement("article");
      box.className = "rn";
      box.innerHTML = '<div class="rn-st"><div class="rn-jp">ごご 4じ 7じはん 8じ20ぷん 18さい</div></div>';
      return window.RaumeStudy.shared.speech.readNumbers(box.querySelector(".rn-jp").textContent) === "ごご よじ しちじはん はちじにじゅっぷん じゅうはっさい"
        && window.RaumeStudy.shared.speech.readNumbers("９じ") === "くじ";
    })());
    check("a word list folds like a reference table: its heading becomes the card's title row with the count, closed", (() => {
      const spot2 = document.createElement("p");
      host.appendChild(spot2);
      nh.showLessonHtml('<html><head><meta name="raume-note" content="1"></head><body><article class="rn"><section class="rn-sec" data-tile="green">' +
        '<h3 class="rn-h3">Places</h3><div class="rn-tiles rn-c4">' +
        ["まち|machi|town", "やま|yama|mountain"].map(w => { const [jp, ro, en] = w.split("|"); return '<div class="rn-tile"><div class="rn-st rn-ans"><div class="rn-jp">' + jp + '</div><div class="rn-ro">' + ro + '</div><div class="rn-en">' + en + "</div></div></div>"; }).join("") +
        "</div></section></article></body></html>", spot2);
      const rn2 = host.querySelectorAll(".rn")[1], f = rn2 && rn2.querySelector(".rn-fold");
      const ok = !!f && !rn2.querySelector(".rn-h3") && f.querySelector(".rn-fold-title").textContent === "Places"
        && f.querySelector(".rn-fold-n").textContent === "2" && f.querySelector(".rn-fold-head").getAttribute("aria-expanded") === "false"
        && f.querySelector(".rn-fold-body").hidden && !!f.querySelector(".rn-fold-body .rn-tiles");
      if (rn2) rn2.remove();
      return ok;
    })());
    check("a heading over tips stays a heading and the tips become labelled rows, not a fold", (() => {
      const spot4 = document.createElement("p");
      host.appendChild(spot4);
      nh.showLessonHtml('<html><head><meta name="raume-note" content="1"></head><body><article class="rn"><section class="rn-sec" data-tile="blue">' +
        '<h2 class="rn-sec-head"><span class="rn-sec-num" aria-hidden="true">1</span><span>に or で</span><span class="rn-sub">where</span></h2>' +
        '<h3 class="rn-h3">Quick test</h3><div class="rn-tips"><div class="rn-tip"><span class="rn-dot">で</span><div>Doing</div></div>' +
        '<div class="rn-tip"><span class="rn-dot">に</span><div>There</div></div></div></section></article></body></html>', spot4);
      const rn4 = host.querySelectorAll(".rn")[1], h = rn4 && rn4.querySelector(".rn-sec-body > .rn-h3");
      const ok = !!h && h.textContent === "Quick test" && !rn4.querySelector(".rn-fold")
        && rn4.querySelectorAll(".rn-sec-body > .rn-lrow").length === 2 && h.nextElementSibling.classList.contains("rn-lrow");
      if (rn4) rn4.remove();
      return ok;
    })());
    check("a section reads as a page heading that folds: its kind's tile, title, \"N · kind\" under it, open to start; each idea a labelled row, a tip or warning led by its 30px picture", (() => {
      const spot3 = document.createElement("p");
      host.appendChild(spot3);
      nh.showLessonHtml('<html><head><meta name="raume-note" content="1"></head><body><article class="rn"><section class="rn-sec" data-tile="clay">' +
        '<h2 class="rn-sec-head"><span class="rn-sec-num" aria-hidden="true">1</span><span>Where is it?</span><span class="rn-sub">Watch out</span></h2>' +
        '<div class="rn-st"><div class="rn-jp">まち</div><div class="rn-ro">machi</div><div class="rn-en">town</div></div>' +
        '<div class="rn-tip"><span class="rn-dot" aria-hidden="true">!</span><div><b>Watch out:</b> Careful</div></div>' +
        '<div class="rn-tip"><span class="rn-dot" aria-hidden="true">の</span><div>links two nouns</div></div></section></article></body></html>', spot3);
      const rn3 = host.querySelectorAll(".rn")[1];
      const btn = rn3 && rn3.querySelector(".rn-sec-head .rn-sec-btn"), body = rn3 && rn3.querySelector(".rn-sec > .rn-sec-body");
      const ok = !!btn && !!btn.querySelector(".rn-tile-ic svg") && btn.querySelector(".rn-sec-title").textContent === "Where is it?"
        && btn.querySelector(".rn-sub").textContent === "1 · Watch out" && btn.getAttribute("aria-expanded") === "true"
        && btn.getAttribute("aria-controls") === body.id && !body.hidden && !!body.querySelector(".rn-st")
        && [...body.querySelectorAll(":scope > .rn-lrow > .rn-lrow-l")].map(l => l.dataset.kind + ":" + l.textContent).join("|") === "example:Example|warn:Watch out|kana:の"
        && body.querySelectorAll(":scope > .rn-lrow")[1].querySelector(".rn-lrow-c").textContent.trim() === "Careful"
        && body.querySelectorAll(".rn-lrow-lead").length === 3 && !!body.querySelector('.rn-lrow-lead[data-kind="warn"] svg path[fill]')
        && !!body.querySelector('.rn-lrow-lead[data-kind="warn"] .visually-hidden');
      if (rn3) rn3.remove();
      return ok;
    })());
    check("a tip's word-sized examples sit in columns (.rn-exs); a tip with a sentence keeps a line per example", (() => {
      const spot4 = document.createElement("p");
      host.appendChild(spot4);
      const ex = (jp, ro, en) => '<div class="rn-ex"><span class="rn-ex-jp">' + jp + '</span><span class="rn-ex-ro">' + ro + '</span><span class="rn-ex-en">' + en + '</span></div>';
      nh.showLessonHtml('<html><head><meta name="raume-note" content="1"></head><body><article class="rn"><section class="rn-sec" data-tile="clay">' +
        '<h2 class="rn-sec-head"><span class="rn-sec-num" aria-hidden="true">1</span><span>Time</span><span class="rn-sub">Grammar</span></h2>' +
        '<div class="rn-tip"><span class="rn-dot" aria-hidden="true">⏱</span><div>No particle.' + ex("せんしゅう", "senshū", "last week") + ex("きのう", "kinō", "yesterday") + ex("きょう", "kyō", "today") + '</div></div>' +
        '<div class="rn-tip"><span class="rn-dot" aria-hidden="true">+</span><div>Long.' + ex("きのう", "kinō", "yesterday") + ex("わたしは きのう ほんを よみました", "watashi wa kinō hon o yomimashita", "I read a book yesterday") + '</div></div>' +
        '</section></article></body></html>', spot4);
      const rn4 = host.querySelectorAll(".rn")[1];
      const rows = rn4 ? rn4.querySelectorAll(".rn-sec-body > .rn-lrow") : [];
      const ok = rows.length === 2 && !!rows[0].querySelector(".rn-exs") && rows[0].querySelectorAll(".rn-exs > .rn-ex").length === 3
        && !rows[1].querySelector(".rn-exs") && rows[1].querySelectorAll(".rn-ex").length === 2;
      if (rn4) rn4.remove();
      return ok;
    })());
    check("a drawn note numbers what can be edited or deleted (data-eid), so Done can save each change back to the same element", (() => {
      const jp = rn && rn.querySelector(".rn-jp"), en = rn && rn.querySelector(".rn-en"), st = rn && rn.querySelector(".rn-st");
      return !!jp && /^\d+$/.test(jp.dataset.eid || "") && /^\d+$/.test(en.dataset.eid || "") && /^\d+$/.test(st.dataset.eid || "")
        && jp.dataset.eid !== en.dataset.eid;
    })());
    check("note search finds a word by its kana, its romaji however it's spelled, and its English -- not by something it doesn't say", (() => {
      const unit = rn.querySelector(".rn-st");
      return nh.matcher("まち")(unit) && nh.matcher("machi")(unit) && nh.matcher("Town")(unit) && nh.matcher("町")(unit) && !nh.matcher("yama")(unit) && nh.matcher("") === null;
    })());
    check("tapping the Japanese opens its romaji under it and closes it again, as in the tables -- it doesn't play", (() => {
      const jp = rn && rn.querySelector(".rn-jp"), st = jp && jp.closest(".rn-st"), speech = window.RaumeStudy.shared.speech, orig = speech.speak;
      let said = null;
      speech.speak = t => { said = t; };
      try {
        const closed = !st.classList.contains("rn-ro-on") && jp.getAttribute("aria-expanded") === "false" && jp.getAttribute("role") === "button";
        jp.click();
        const open = st.classList.contains("rn-ro-on") && jp.getAttribute("aria-expanded") === "true";
        rn.click();
        return closed && open && !st.classList.contains("rn-ro-on") && said === null;
      } finally { speech.speak = orig; }
    })());
    if (rn) rn.remove();
    const plain = nh.cleanNote('<html><head><style>h2{color:red}</style><script>x()</script><meta http-equiv="refresh" content="0;url=https://example.com"></head>' +
      '<body onload="x()"><h2 style="color:blue">Hi</h2><a href="https://example.com">out</a><a href="#s2">in</a><a href="other.html">rel</a><a href="javascript:x()">js</a></body></html>');
    check("any other note keeps its own styles for the sealed frame but loses scripts, refreshes and handlers", !!plain.querySelector("head style")
      && !plain.querySelector("script, meta") && !plain.body.hasAttribute("onload") && plain.querySelector("h2").getAttribute("style") === "color:blue");
    check("...its web links open in Safari, in-note links stay, dead links read as text", (() => {
      const a = [...plain.querySelectorAll("a")];
      return a[0].target === "_blank" && /noopener/.test(a[0].rel) && a[1].target === "_self" && !a[2].hasAttribute("href") && !a[3].hasAttribute("href");
    })());
  })();

  console.log("Library › Books (graded readers)");
  await (async () => {
    const N = window.RaumeStudy.notes, H = N.__testHooks;
    window.location.hash = "#notes/books";
    await new Promise(r => setTimeout(r, 0));
    const page = document.getElementById("notesPage");
    check("Books is #notes/books, private to an account: signed out, it offers Sign in", !!page.querySelector('[data-notes-seg="books"].active') && !!page.querySelector("#notesSignIn"));
    const title = "book|1|山(やま){の}本(ほん)|The Mountain Book";
    check("a book is told from a note by its title alone", H.bookOf({ title }).level === 1 && H.bookOf({ title }).en === "The Mountain Book"
      && H.bookOf({ title: "book" }) === null && H.bookOf({ title: "Sat 21 Nov 2026" }) === null);
    const line = (at, jp, en) => '<p class="bk-s" data-at="' + at + '"><span class="bk-jp">' + jp + '</span><span class="bk-en">' + en + "</span></p>";
    const host = document.createElement("div");
    page.appendChild(host);
    H.showBookHtml(title, '<meta name="raume-note" content="book"><article class="bk"><section class="bk-page"><img src="data:image/jpeg;base64,AAAA"><img src="https://example.com/x.jpg">' +
      line("1.00-2.50", "ある日(ひ)、|山(やま){へ}|行(い)きました。", "One day, I went to the &lt;b&gt;mountain&lt;/b&gt;.") + line("3-4", "犬(いぬ){が}|招(まね)きました。それです。いただきます。", "The dog beckoned. That's it. Let's eat.") +
      '</section><section class="bk-page">' + line("bad", "寒(さむ)かったです。", "It was cold.") + '</section><ul class="bk-words"><li>招(まね)く / 招(まね)きます\tmaneku / manekimasu\tto beckon</li><li data-note="a sample">寒(さむ)がり\tsamugari\tsomeone who feels the cold</li><li>犬(いぬ)\tinu\tdog</li></ul><p class="bk-credit">A sample.</p></article><audio src="data:audio/mp4;base64,AAAA"></audio>', host);
    const s = [...host.querySelectorAll(".bk-s")];
    const bare = el => { const c = el.cloneNode(true); c.querySelectorAll("rt").forEach(r => r.remove()); return c.textContent; };
    check("it reads a page at a time: its own picture, phrases that never break inside, furigana, particles -- its own text only, nothing in it runs as markup", host.querySelectorAll(".bk-page").length === 2 && s.length === 3
      && s[0].querySelectorAll(".jp-phrase").length === 3 && host.querySelectorAll(".bk-jp ruby").length === 6 && s[0].querySelector(".particle").textContent === "へ"
      && !s[0].querySelector(".bk-en b") && host.querySelector("#bookCredit").textContent === "A sample." && host.querySelector("#bookCredit").hidden && host.querySelectorAll("[style]").length === 0
      && host.querySelectorAll("img").length === 1 && !host.querySelector("#notesEdit"));
    const pageNow = () => [...host.querySelectorAll(".bk-page")].findIndex(p => !p.hidden) + "/" + host.querySelector(".bk-count").textContent;
    const p1 = pageNow();
    const tick = host.querySelector('[data-study="bookEnglish"]');
    tick.click();
    const all = host.querySelector(".bk-english") && tick.getAttribute("aria-checked") === "true" && !tick.hidden;
    host.querySelector("#bookNext").click();
    check("‹ › turn one page at a time, stopping at the ends, and ⋯ › English stays on from page to page", p1 === "0/1 of 2" && !!all && pageNow() === "1/2 of 2"
      && host.querySelector("#bookNext").disabled && !!host.querySelector(".bk-english"));
    tick.click();
    check("an open book is never reloaded under me by an update", window.RaumeStudy.appUpdate.atRest() === false);
    host.querySelector("#bookPrev").click();
    s[0].click();
    const shown = s[0].classList.contains("bk-open") && !s[1].classList.contains("bk-open");
    s[0].click();
    check("the English is hidden until I tap its sentence, and a second tap hides it", shown && !s[0].classList.contains("bk-open") && !host.querySelector(".bk-english")
      && /\.bk-en \{ display: none;/.test(fs.readFileSync(path.resolve("css/site.css"), "utf8")));
    const words = [...host.querySelectorAll(".nw")].map(bare);
    check("raume's words are linked, never the end of another word: 山, 犬, それ in それです, but not きました in 招きました, かった in 寒かった or ある in ある日", words.includes("山") && words.includes("犬")
      && words.includes("それ") && [...host.querySelectorAll(".nw")].some(e => bare(e) === "いただきます" && e.dataset.ids === "v0810") && !words.includes("それで") && !words.includes("きました") && !words.includes("かった") && !words.includes("ある"));
    const own = [...host.querySelectorAll(".nw-own")].map(bare);
    const rows = [...host.querySelectorAll(".bk-glossary table.vocab tbody tr")];
    check("the book's words raume hasn't got are a table like any other (furigana, speaker, English, note), one raume has left out; in the story they're tappable in any form", rows.length === 2
      && rows.every(r => r.querySelector("rt.furigana") && r.querySelector(".jp-speak-btn")) && /a sample/.test(rows.map(r => r.textContent).join()) && own.join() === "招きました");
    host.querySelector(".nw-own").click();
    const pop = document.querySelector(".nw-pop");
    check("...and a tap gives the meaning, with no table to open", !!pop && /to beckon/.test(pop.textContent) && !pop.querySelector(".nw-open"));
    const goTo = host.querySelector("#bookGoTo");
    goTo.value = "1";
    goTo.dispatchEvent(new window.Event("change"));
    check("the page count goes straight to any page, and what was open over the last one closes", pageNow() === "1/2 of 2" && goTo.options.length === 2 && !document.querySelector(".nw-pop"));
    const kept = JSON.parse(window.localStorage.getItem("raume-book-pages") || "{}");
    const again = document.createElement("div");
    host.replaceWith(again);
    H.showBookHtml(title, '<article class="bk"><section class="bk-page"></section><section class="bk-page"></section></article>', again);
    const resumed = again.querySelector(".bk-count").textContent;
    again.replaceWith(host);
    check("a book opens at the page I left, a synced preference, and its first page keeps no place", JSON.stringify(kept) === '{"x":[1,2]}' && resumed === "2 of 2"
      && window.RaumeStudy.flashcards.dataOps.SYNCED_PREFS.includes("raume-book-pages")
      && (goTo.value = "0", goTo.dispatchEvent(new window.Event("change")), window.localStorage.getItem("raume-book-pages") === null), [JSON.stringify(kept), resumed].join(" | "));
    const linked = html => { const p = document.createElement("p"); p.innerHTML = window.RaumeStudy.journal.markupHtml(html); N.linkWordsIn([p]); return [...p.querySelectorAll(".nw")]; };
    check("the furigana picks the word: 家(いえ) is one word, the ぼん of 3本 no book, じゃありません not あります, and あげましょう is to give", linked("家(いえ)")[0].dataset.ids.split(" ").length === 1
      && !linked("３本(ぼん)").length && !linked("金(きん)じゃありません").length && linked("あげましょう")[0].dataset.ids === "v1724");
    const says = html => linked(html).map(bare).join();
    check("a counter's kanji is no word (4本), a word in the other kana is (ネコ, えび, ザル; never a verb's: カエル, or part of a longer one), and so is an い-adjective in any form", !linked("4本(ほん)です").length
      && says("ネコ{が}") === "ネコ" && says("えび{を}") === "えび" && says("ザル{に}") === "ザル" && !linked("カエル").length && !linked("イヌイット").length
      && says("小(ちい)さく") === "小さく" && says("寒(さむ)かった") === "寒かった");
    const ids = html => linked(html).map(w => bare(w) + ":" + w.dataset.ids).join();
    const abouts = ["6分(ぷん)くらい", "5秒(びょう)くらい", "3つくらい", "百円(えん)くらい", "2時間(じかん){ぐらい}", "２０くらい", "5秒(びょう)くらい。"].map(ids);
    check("くらい / ぐらい after a number, with or without its counter, is \"about\" (both books' lines, other counters, before punctuation)",
      abouts.join("|") === "くらい:v2533|くらい:v2533|くらい:v2533|くらい:v2533|ぐらい:v0780|くらい:v2533|くらい:v2533", abouts.join(" | "));
    const plain = ["5秒(びょう)、くらい", "どの{くらい}", "何分(なんぷん){ぐらい}", "子(こ)ども{くらい}", "くらいです", "暗(くら)い"].map(ids).join("|");
    check("anywhere else くらい stays plain, and 暗い is still its own word", !/v2533|v0780/.test(plain) && linked("暗(くら)い").length === 1, plain);
    const drain = document.createElement("div");
    host.replaceWith(drain);
    H.showBookHtml(title, '<article class="bk"><section class="bk-page">' + line("", "水(みず){を}切(き)ります。", "Drain it.") + line("", "紙(かみ){を}|切(き)ります。", "Cut the paper.") + line("", "紙(かみ)|3束(たば)", "Three bundles of paper") + line("", "めがみ{が}", "The goddess") +
      '</section><ul class="bk-words"><li>水(みず)を切(き)る / 水(みず)を切(き)ります\tmizu o kiru / mizu o kirimasu\tto drain</li><li>束(たば)\ttaba\tbundle</li><li>女(め)神(がみ)\tmegami\tgoddess</li></ul></article>', drain);
    const drained = [...drain.querySelectorAll(".bk-jp .nw")].map(bare).join(), drainOwn = [...drain.querySelectorAll(".bk-jp .nw-own")].map(bare).join();
    drain.replaceWith(host);
    check("a book's own expression is one word, particle and all, its own counter is explained, and its own word links in kana too (めがみ for 女神)", drained === "水を切ります,紙,切ります,紙,束,めがみ" && drainOwn === "水を切ります,束,めがみ", drained + " | " + drainOwn);
    check("Listen shows for a book with a recording, and each timed sentence has its own speaker", !host.querySelector("#bookListen").hidden
      && host.querySelectorAll(".bk-say").length === 2 && /media-src 'self' blob:/.test(document.querySelector('meta[http-equiv="Content-Security-Policy"]').content));
    check("a paused or finished recording is let go, and Listen goes on from its place", await (async () => {
      const real = { Audio: window.Audio, make: window.URL.createObjectURL, drop: window.URL.revokeObjectURL }, made = [];
      window.URL.createObjectURL = () => "blob:book";
      window.URL.revokeObjectURL = () => {};
      window.Audio = function (src) {
        const a = document.createElement("audio");
        let paused = true;
        a.setAttribute("src", src);
        a.loads = 0;
        Object.defineProperties(a, { paused: { get: () => paused }, readyState: { value: 1 }, currentTime: { value: 0, writable: true } });
        a.play = () => { paused = false; a.dispatchEvent(new window.Event("play")); return Promise.resolve(); };
        a.pause = () => { if (!paused) { paused = true; a.dispatchEvent(new window.Event("pause")); } };
        a.load = () => { a.loads++; };
        made.push(a);
        return a;
      };
      const gone = a => !a.hasAttribute("src") && a.loads === 1;
      try {
        H.showBookHtml(title, '<article class="bk"><section class="bk-page">' + line("1.00-2.50", "犬(いぬ)です。", "It's a dog.") + line("3-4", "山(やま)です。", "It's a mountain.") + '</section></article><audio src="data:audio/mp4;base64,AAAA"></audio>', host);
        const listen = host.querySelector("#bookListen");
        listen.click();
        const started = made.length === 1 && Math.abs(made[0].currentTime - 0.7) < 0.001 && listen.textContent === "Pause";
        made[0].currentTime = 2;
        listen.click();
        const paused = gone(made[0]) && listen.textContent === "Listen";
        listen.click();
        const resumed = made.length === 2 && made[1].currentTime === 2 && listen.textContent === "Pause";
        made[1].currentTime = 4.5;   // past the last sentence
        made[1].dispatchEvent(new window.Event("timeupdate"));
        return started && paused && resumed && gone(made[1]) && listen.textContent === "Listen";
      } finally {
        // Leaving the page closes the book, its recording's address too.
        host.remove();
        window.location.hash = "#notes";
        await new Promise(r => setTimeout(r, 0));
        window.Audio = real.Audio; window.URL.createObjectURL = real.make; window.URL.revokeObjectURL = real.drop;
      }
    })());
  })();

  console.log("Library › Links (the sites I learn from)");
  await (async () => {
    const tick = () => new Promise(r => setTimeout(r, 0));
    window.localStorage.setItem("raume-links", JSON.stringify([
      { url: "https://japanesereadingpractice.com/jlpt/n5", name: "Japanese Reading Practice", group: "Reading" },
      { url: "https://jisho.org/", name: "", group: "" }
    ]));
    window.location.hash = "#notes/links";
    await tick();
    const page = document.getElementById("notesPage");
    const links = () => [...page.querySelectorAll("#notesGroups .notes-row")];
    check("Links is #notes/links: Notes | Journal | Books | Links with + Add, links without a group first, then each group under its header", !!page.querySelector('[data-notes-seg="links"].active')
      && page.querySelectorAll("[data-notes-seg]").length === 4 && !!page.querySelector("#linksAdd")
      && [...page.querySelectorAll("#notesGroups .notes-group-head")].map(h => h.textContent).join() === "Reading"
      && links().map(a => a.querySelector(".notes-row-title").textContent).join() === "jisho.org,Japanese Reading Practice");
    check("a link leaves raume: a real link in a new tab, the outward arrow in the chevron's place, the address once when it has no name", links().every(a => a.matches("a.notes-row-out[target=_blank]") && /noopener/.test(a.rel))
      && !links()[0].querySelector(".notes-row-sub") && links()[1].querySelector(".notes-row-sub").textContent === "japanesereadingpractice.com"
      && /\.notes-row-out::after \{ -webkit-mask-image: var\(--arrow-out\)/.test(fs.readFileSync(path.resolve("css/site.css"), "utf8")));
    page.querySelector(".set-action#linksEdit").click();
    await tick();
    check("Edit Links (an action row under the list) turns each link into a row that edits, Done in + Add's place", links().every(b => b.matches("button[data-link-edit]"))
      && !!page.querySelector(".done-btn#linksEdit") && !page.querySelector("#linksAdd") && !page.querySelector(".set-action#linksEdit"));
    {
      const pick = () => document.querySelector(".ios-confirm select[data-field]");
      const row = t => links().find(b => b.querySelector(".notes-row-title").textContent === t);
      const groupOf = t => JSON.parse(window.localStorage.getItem("raume-links")).find(l => l.name === t || (!l.name && l.url.includes(t))).group;
      const save = () => document.querySelector(".ios-confirm form").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
      row("jisho.org").click();
      const offered = [...pick().options].map(o => o.textContent).join();
      pick().value = "Reading";
      save();
      const used = groupOf("jisho.org");
      row("jisho.org").click();
      const kept = pick().value;
      pick().value = pick().options[pick().options.length - 1].value;
      pick().dispatchEvent(new window.Event("change", { bubbles: true }));
      const name = pick().closest(".cv-field").nextElementSibling;
      const shown = !name.hidden;
      save();
      const waits = !!pick();
      name.querySelector("input").value = "Dictionaries";
      save();
      check("a link's category is picked from those in use, or a new one is named", offered === "None,Reading,New category…" && used === "Reading"
        && kept === "Reading" && shown && waits && !pick() && groupOf("jisho.org") === "Dictionaries", [offered, used, kept, shown, waits].join(" | "));
    }
    page.querySelector(".done-btn#linksEdit").click();
    await tick();
    const N = window.RaumeStudy.notes.__testHooks;
    check("an address may skip https://; anything that isn't a web address is refused", N.linkUrl("jisho.org") === "https://jisho.org/"
      && N.linkUrl("http://a.jp/x") === "http://a.jp/x" && N.linkUrl("javascript:alert(1)") === null && N.linkUrl("hello") === null
      && window.RaumeStudy.flashcards.dataOps.SYNCED_PREFS.includes("raume-links") && page.querySelectorAll("[style]").length === 0);
    window.localStorage.removeItem("raume-links");
  })();

  console.log("Library › Journal (my day in Japanese)");
  await (async () => {
    const J = window.RaumeStudy.journal.__testHooks, plain = J.plainOf;
    const speech = window.RaumeStudy.shared.speech, origSpeak = speech.speak;
    speech.speak = () => {};
    window.location.hash = "#notes";
    await new Promise(r => setTimeout(r, 0));
    const seg = document.querySelector('#notesPage [data-notes-seg="journal"]');
    check("Library opens on Notes, the Journal beside it, signed out too", !!seg && !!document.querySelector('#notesPage [data-notes-seg="notes"].active'));
    seg.click();
    await new Promise(r => setTimeout(r, 0));
    const page = document.getElementById("notesPage");
    window.localStorage.removeItem("raume-journal-count");
    window.RaumeStudy.journal.render(page, {});
    const cards = () => [...page.querySelectorAll(".jr-entry > .jr-card")];
    check("Journal is #notes/journal: today's date, then three question cards, each its question over a field to write in -- no sections, labels, Hint or ready-made sentences", window.location.hash === "#notes/journal"
      && page.classList.contains("journal-on") && !!page.querySelector(".jr-date-jp")
      && cards().length === 3 && cards().every(c => c.firstElementChild.matches(".jr-q") && c.querySelector(".jr-q ruby") && c.querySelector("[data-write]") && c.querySelector("[data-add]").disabled)
      && !page.querySelector(".jr-sec, .jr-q-label, [data-hint]") && !/Today’s question/.test(page.textContent)
      && !page.querySelector(".jr-sent") && !page.querySelector(".jr-words") && page.querySelectorAll("[style]").length === 0);
    check("the date's kanji all carry their readings, the numbers bare: 12月(がつ)7日(か)（月(げつ)）", (() => {
      const d = J.jpDate("2026-12-07"), html = page.querySelector(".jr-date-jp").innerHTML;
      const read = iso => J.jpDate(iso).map(x => x.kanji ? x.kanji + "(" + x.reading + ")" : x.text).join("");
      return read("2026-12-07") === "12月(がつ)7日(か)（月(げつ)）" && read("2026-11-01") === "11月(がつ)1日(ついたち)（日(にち)）"
        && read("2026-12-11") === "12月(がつ)11日(にち)（金(きん)）" && /<rt[ >]/.test(html) && !/[㐀-鿿]/.test(html.replace(/<ruby[^>]*>.*?<\/ruby>/g, ""));
    })());
    check("furigana follows the W3C's Japanese layout rules: each segment its own ruby, its reading centred, a reading over each kanji of a word that divides (郵 便 局, 大 好き), one over a word read whole (今日, 部屋), a class row's readings each over the kanji it gives them to (友 達, 教 科 書), 一番 好き two words", (() => {
      const box = document.createElement("p");
      box.innerHTML = J.jpHtml([{ kanji: "勉", reading: "べん" }, { kanji: "強", reading: "きょう" }, { text: "しました" }, { p: "か" }]);
      const r = box.querySelectorAll(".jpword ruby.rb");
      const two = document.createElement("p");
      two.innerHTML = J.jpHtml(J.J("一番(いちばん)好(す)きです{か}。"));
      const css = /ruby\.rb rt\.furigana \{\s*display: flex; justify-content: center; justify-self: center;/.test(fs.readFileSync(path.resolve("css/site.css"), "utf8"));
      const juku = (t) => { const p = document.createElement("p"); p.innerHTML = window.RaumeStudy.vocab.jpGroupedHtml(window.RaumeStudy.customVocab.parseFurigana(t).segments, { plain: true }); return [...p.querySelectorAll("ruby rb")].map(x => x.textContent).join(); };
      const set = document.createElement("p");
      set.innerHTML = window.RaumeStudy.vocab.jpGroupedHtml([{ kanji: "郵便局", reading: "ゆうびんきょく" }, { p: "は" }, { kanji: "今日", reading: "きょう" }, { kanji: "部屋", reading: "へや" }, { kanji: "大好", reading: "だいす" }, { text: "き" }, { kanji: "時間", reading: "じかん" }]);
      // a reading the file doesn't give for the word stays whole, as does every word on a wrap-up tile
      const odd = document.createElement("p");
      odd.innerHTML = window.RaumeStudy.vocab.jpGroupedHtml([{ kanji: "時間", reading: "とき" }]) + window.RaumeStudy.vocab.jpGroupedHtml([{ kanji: "郵便局", reading: "ゆうびんきょく" }], { whole: true });
      const sr = set.querySelectorAll("ruby");
      return r.length === 2 && r[0].classList.contains("lm-x") && r[0].classList.contains("jn-3") && r[1].classList.contains("jc") && r[1].classList.contains("rm-x")
        && !!box.querySelector(".jk:not(.jk-word)")
        && sr[0].classList.contains("jn-2") && sr[1].classList.contains("jc") && sr[2].classList.contains("jc") && sr[2].classList.contains("rm-1")
        && juku("友(とも)達(だち)") === "友,達" && juku("教(きょう)科(か)書(しょ)") === "教,科,書"
        && [...set.querySelectorAll("ruby")].map(x => x.textContent).join() === "郵ゆう,便びん,局きょく,今日きょう,部屋へや,大だい,好す,時じ,間かん" && set.querySelectorAll(".jk").length === 3
        && [...odd.querySelectorAll("ruby")].map(x => x.textContent).join() === "時間とき,郵便局ゆうびんきょく" && !odd.querySelector(".jk")
        && [...two.querySelectorAll("ruby rb")].map(x => x.textContent).join() === "一,番,好" && two.querySelectorAll(".jk")[0].lastChild.classList.contains("rm-0")
        && css && !!box.querySelector(".particle") && !box.querySelector("[data-r]");
    })());
    check("a grammar note's and a check's kanji carry readings too", J.textHtml("(買(か)います → 買(か)いに)").split('<rt class="furigana">').length === 3
      && J.textHtml("ます-stem + に: went to do it (買います → 買いに)").split('<rt class="furigana">').length === 3);
    check("each sentence of a question sits over its own English, covered so the Japanese is read first; a tap shows that line", (() => {
      const lines = [...page.querySelectorAll(".jr-q .jr-q-line")], en = page.querySelector(".jr-q .jr-en");
      const paired = lines.length > cards().length && lines.every(l => l.children.length === 2 && l.firstElementChild.matches(".jr-q-jp") && l.lastElementChild.matches(".jr-en.jr-cover"))
        && !page.querySelector(".jr-q-jp .jp-utt");
      en.click();
      return paired && !en.classList.contains("jr-cover") && page.querySelectorAll(".jr-q .jr-en.jr-cover").length === lines.length - 1;
    })());
    check("questions a day is raume's ⋯ menu at the toolbar row's end: a header over five ticked rows, 3 to start", (() => {
      const m = page.querySelector(".notes-toolbar > .section-menu.jr-menu");
      const items = m ? [...m.querySelectorAll(".section-menu-list > .filter-menu-item[role=menuitemradio]")] : [];
      return !!m && !!m.querySelector(".section-menu-btn[aria-label]") && m.querySelector(".notes-menu-head").textContent === "Questions a day"
        && items.length === 5 && items.filter(b => b.getAttribute("aria-checked") === "true").map(b => b.dataset.jrCount).join() === "3"
        && !page.querySelector("select, .jr-count");
    })());
    check("a question's words are linked as a note's: a tap opens the word popover with Open in Vocabulary; the fields stay plain", (() => {
      const w = page.querySelector(".jr-q-jp .nw[data-ids]");
      if (!w || page.querySelector(".jr-field .nw, [data-write] .nw")) return false;
      w.click();
      const pop = document.querySelector(".nw-pop");
      const ok = !!pop && !!pop.querySelector(".nw-open[data-open][data-table]");
      document.body.click();
      return ok && !document.querySelector(".nw-pop");
    })());
    check("a question breaks like a teacher's board: between phrases, never inside a word, each new sentence on a line of its own", (() => {
      const d = document.createElement("p");
      return J.QUESTIONS.every(q => {
        const segs = J.J(q.jp), plain = J.plainOf(segs);
        d.innerHTML = J.phrasedHtml(segs);
        d.querySelectorAll("rt").forEach(r => r.remove());
        const phrases = [...d.querySelectorAll(".jp-phrase")].map(s => s.textContent);
        return phrases.join("") === plain && phrases.every(t => t.length <= 16 && !/^[、。？！]/.test(t))
          && d.querySelectorAll("br.jp-utt").length === (plain.match(/[。？！](?!$)/g) || []).length;
      }) && page.querySelectorAll(".jr-q-jp .jp-phrase").length > cards().length;
    })());

    // The bank: hundreds of N5 questions, standard spelling, every kanji read.
    const strokes = window.RaumeStudy.data.kanjiStrokes;
    check("hundreds of questions, ids unique, every kanji with its reading and stroke data, none twice", J.QUESTIONS.length >= 300
      && new Set(J.QUESTIONS.map(q => q.id)).size === J.QUESTIONS.length && new Set(J.QUESTIONS.map(q => q.jp)).size === J.QUESTIONS.length
      && J.QUESTIONS.every(q => q.en && J.J(q.jp).every(s => !s.kanji || (s.reading && [...s.kanji].every(k => strokes[k])))
        && !/[㐀-鿿]/.test(J.J(q.jp).filter(s => !s.kanji).map(s => s.text).join(""))));
    check("a day's five questions are the same all day, each a different pattern, and change the next day", (() => {
      const a = J.dealt("2026-12-03"), b = J.dealt("2026-12-03"), c = J.dealt("2026-12-04");
      return a.length === 5 && a.map(q => q.id).join() === b.map(q => q.id).join() && new Set(a.map(q => q.g)).size === 5
        && !a.some(q => c.includes(q));
    })());
    check("no question comes back until the whole bank has gone round", (() => {
      const days = Math.floor(J.QUESTIONS.length / 5), seen = new Set();
      for (let i = 0; i < days; i++) J.dealt(new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10)).forEach(q => seen.add(q.id));
      return seen.size === days * 5;
    })());
    check("the verb forms hold for u-, ru- and irregular verbs: ました, ませんでした, て, ない, た", (() => {
      const vi = window.RaumeStudy.flashcards.vocabIndex, V = window.RaumeStudy.vocab;
      const forms = id => vi.verbFormsOf(vi.getRawVocabRow(id), plain, V.jpReadingOf).map(f => plain(f.jp)).join(" ");
      const romaji = id => vi.verbFormsOf(vi.getRawVocabRow(id), plain, V.jpReadingOf).map(f => f.romaji).join(" ");
      return forms("v0138") === "飲みません 飲みました 飲みませんでした 飲まない 飲んだ 飲まなかった 飲んで"
        && forms("v0141") === "行きません 行きました 行きませんでした 行かない 行った 行かなかった 行って"
        && forms("v0159") === "起きません 起きました 起きませんでした 起きない 起きた 起きなかった 起きて"
        && forms("v0772") === "洗濯しません 洗濯しました 洗濯しませんでした 洗濯しない 洗濯した 洗濯しなかった 洗濯して"
        && forms("v1690") === "磨きません 磨きました 磨きませんでした 磨かない 磨いた 磨かなかった 磨いて"
        && forms("v2605") === "いらっしゃいません いらっしゃいました いらっしゃいませんでした いらっしゃらない いらっしゃった いらっしゃらなかった いらっしゃって"
        && romaji("v2605") === "irasshaimasen irasshaimashita irasshaimasen deshita irassharanai irasshatta irassharanakatta irasshatte"
        && romaji("v2554") === "okonaimasen okonaimashita okonaimasen deshita okonawanai okonatta okonawanakatta okonatte";
    })());

    // My own Japanese: readings, notes, the grammar it uses and the slips.
    const own = J.resegment([], "今日は友達と公園に行きました。");
    check("my sentence: known words get their readings, を and a particle after a known noun are marked, the rest stays text", own.segs.some(s => s.kanji === "公園" && s.reading === "こうえん")
      && own.segs.filter(s => s.p).map(s => s.p).join("") === "はとに" && own.parts.some(p => p.t === "verb" && /polite past/.test(p.note)));
    const found = t => J.resegment([], t).parts.map(p => plain(p.jp) + "=" + p.en).join();
    check("a word's own row beats a verb's form (いただきます before a meal), それです is それ + です, and the こう of 行こう is no word", /^いただきます=let's eat/.test(found("いただきます。"))
      && /^それ=/.test(found("それです。")) && /^それで=/.test(found("それで、帰りました。")) && !/こう=/.test(found("行こう。")));
    check("the whole sentence decides where a word ends: さむかったね, まいとしは, きっぷをにまいかいたいです, だいがくにはいります", found("さむかったね") === "さむかった=cold" && /^まいとし=every year/.test(found("まいとしは"))
      && !/(^|,)(いか|いたい)=/.test(found("きっぷをにまいかいたいです")) && /かいたい=to buy/.test(found("きっぷをにまいかいたいです"))
      && /だいがく=university,に=[^,]*,はいります=/.test(found("らいねんのしがつからだいがくにはいります")) && !/(^|,)(からだ|いがく)=/.test(found("らいねんのしがつからだいがくにはいります")));
    check("every い-adjective in every form, かわいい as a plain one, いい its own way", window.RaumeStudy.data.vocabularyTables.flatMap(t => t.rows).filter(r => r.adj === "i").every(r => window.RaumeStudy.flashcards.vocabIndex.adjFormsOf(r).length === 5)
      && found("かわいかった") === "かわいかった=cute" && /^かっこよくない=/.test(found("かっこよくない")) && /^寒くて=cold/.test(found("寒くて、")) && /^さむくなかった=cold/.test(found("さむくなかった")));
    check("なければなりません and なくて are the verb's own, read and named, and the みる of 〜てみる is never noted as seeing", (() => {
      const read = t => J.resegment([], t).segs.map(s => s.kanji ? s.kanji + "(" + s.reading + ")" : s.text || s.p).join("");
      return read("早く起きなければなりません。") === "早(はや)く起(お)きなければなりません。" && read("来なくて、") === "来(こ)なくて、" && /薬/.test(read("薬を飲まなければならない。")) && /飲\(の\)まなければならない/.test(read("薬を飲まなければならない。"))
        && /^わからなくて=to understand/.test(found("わからなくて、")) && !/to see/.test(found("和食を作ってみました。")) && !/to see/.test(found("くつをはいてみてもいいですか。")) && /to see/.test(found("えいがをみました。"));
    })());
    const both = J.resegment([], "はしをかいました。").parts.filter(p => plain(p.jp) === "はし");
    check("kana that fits two words shows both, each with its kanji; an unknown name gets no note", both.map(p => p.note).sort().join() === "橋(はし),箸(はし)" && found("やまかわさんです") === "" && found("とうきょうです") === "");
    check("readings where a sentence turns on them: 何ですか is なん, 何を なに, 三年 is never さん + とし, 買いたい and 寒くて are read", (() => {
      const read = t => J.resegment([], t).segs.map(s => s.kanji ? s.kanji + "(" + s.reading + ")" : s.text || s.p).join("");
      return read("何ですか") === "何(なん)ですか" && read("何を買いたいですか") === "何(なに)を買(か)いたいですか" && read("寒くて") === "寒(さむ)くて" && read("毎年") === "毎年(まいとし)"
        && read("毎日本を読みます") === "毎日(まいにち)本(ほん)を読(よ)みます" && read("3月に") === "3月(がつ)に" && /本\(ほん\)/.test(read("一日本を読みました"));
    })());
    check("a number and its counter are read together, and a kanji read two ways by its sentence", (() => {
      const read = t => J.resegment([], t).segs.map(s => s.kanji ? s.kanji + "(" + s.reading + ")" : s.text || s.p).join("");
      return read("三階") === "三(さん)階(がい)" && read("3本") === "3本(ぼん)" && read("六杯") === "六(ろっ)杯(ぱい)" && read("三千八百円") === "三千八百(さんぜんはっぴゃく)円(えん)" && read("何匹") === "何(なん)匹(びき)"
        && read("二十分") === "二十分(にじゅっぷん)" && read("四年") === "四(よ)年(ねん)" && read("雪が降りました") === "雪(ゆき)が降(ふ)りました" && read("電車を降りました") === "電車(でんしゃ)を降(お)りました"
        && read("一日に何回") === "一日(いちにち)に何(なん)回(かい)" && read("12月一日です") === "12月(がつ)一日(ついたち)です" && read("午前中") === "午前(ごぜん)中(ちゅう)" && read("2026年12月17日") === "2026年(ねん)12月(がつ)17日(にち)" && read("10日") === "10日(か)" && read("9時半") === "9時(じ)半(はん)" && read("三日間") === "三日(みっか)間(かん)"
        && read("今日中") === "今日(きょう)中(じゅう)"
        && read("魚の方がいい") === "魚(さかな)の方(ほう)がいい";
    })());
    check("every sentence and question written with its kanji is read as it's meant (家 is いえ or うち)", (() => {
      const runs = segs => { const o = {}; let at = 0, start = -1, end = -1; segs.forEach(s => { const a = s.kanji || s.text || s.p || ""; if (s.kanji) { if (end !== at) start = at; o[start] = (o[start] || "") + (s.reading || "?"); end = at + a.length; } at += a.length; }); return o; };
      const all = window.RaumeStudy.data.vocabularyTables.flatMap(t => t.rows).filter(r => r.tiles && r.jp).map(r => r.jp).concat(J.QUESTIONS.map(q => J.J(q.jp)));
      return all.every(g => { const want = runs(g), got = runs(J.resegment([], plain(g)).segs); return Object.keys(got).every(k => want[k] === got[k] || (want[k] === "うち" && got[k] === "いえ")); });
    })());
    // Each table sentence typed in kana, against its own words: a word noted
    // where the sentence has another. FITS are the right word all the same:
    // spelt another way there (欲しい, 登る, 時, 物) or part of a longer piece
    // (三時半, してる, おいくつ).
    const FITS = ["ほしい", "のぼります", "のぼった", "わからなくて", "とき", "もの", "ひきました", "さんじ", "はん", "して", "いくつ"];
    const score = (() => {
      const rows = window.RaumeStudy.data.vocabularyTables.flatMap(t => t.rows), byId = Object.fromEntries(rows.map(r => [r.id, r]));
      const kanji = t => [...t].filter(c => /[㐀-鿿々]/.test(c)).join(""), out = { sentences: 0, shown: 0, wrong: 0 };
      rows.filter(r => r.tiles && r.jp).forEach(r => {
        const at = [], edges = new Set(); let kana = "", text = "";
        r.jp.forEach(s => { const a = s.kanji || s.text || s.p, b = s.reading || a; [...a].forEach((c, i) => at.push(s.kanji ? (i ? -1 : kana.length) : kana.length + i)); kana += b; text += a; });
        at.push(kana.length);
        let n = 0;
        r.tiles.forEach(t => { edges.add(at[n]); n += t.length; edges.add(at[n]); });
        [...text].forEach((c, i) => { if (/[、。！？「」…]/.test(c)) { edges.add(at[i]); edges.add(at[i + 1]); } });
        out.sentences++;
        J.foundIn(kana).forEach(w => {
          const i = at.indexOf(w.at), j = at.indexOf(w.at + w.len), here = i < 0 || j < 0 ? null : kanji(text.slice(i, j));
          out.shown++;
          if (here == null || (!here && !(edges.has(w.at) && edges.has(w.at + w.len)))
            || !w.ids.some(id => kanji(plain(byId[id].forms ? byId[id].forms[0].jp : byId[id].jp)) === here)) { if (!FITS.includes(kana.substr(w.at, w.len))) out.wrong++; }
        });
      });
      return out;
    })();
    check(`all ${score.sentences} table sentences typed in kana: ${score.shown} words noted, ${score.wrong} wrong (it was 108)`, score.sentences >= 227 && score.wrong === 0 && score.shown >= 645);
    const gram = t => (J.sentenceFrom(t).parts || []).filter(p => p.t === "grammar").map(p => plain(p.jp)).join();
    const slips = t => (J.sentenceFrom(t).parts || []).filter(p => p.t === "slip").map(p => plain(p.jp) + ">" + p.fix).join();
    check("its grammar is named: ～て、 (and then), ～てから (after), ～から、 (because), ～から～まで, ～に行く / 来る (to do), ～たかったです", gram("七時に起きて、顔を洗いました") === "～て、"
      && gram("食べてから、出かけました") === "～てから" && gram("雨でしたから、うちにいました") === "～から、" && gram("九時から五時まで、しごとをしました") === "～から～まで"
      && gram("スーパーへパンを買いに行きました") === "～に行く / 来る" && gram("スーパーに行きました") === "" && gram("ねたかったです") === "～たかったです");
    check("the two slips are caught: さむいでした (→ さむかったです, いい → よかったです) and 今日に; 七時に is fine", slips("今日はさむいでした") === "さむいでした>さむかったです"
      && slips("いいでした") === "いいでした>よかったです" && slips("今日に雨でした") === "今日に>今日" && slips("七時に起きました") === "" && slips("今日はさむかったです") === "");
    const notes = t => J.sentenceFrom(t).parts.filter(p => p.t === "grammar").map(p => p.note.split(":")[0]).join("|");
    const FROM = "from", BECAUSE = "because", RANGE = "from … until", THEN = "and then", SO = "and so";
    const noted = { "九時から、仕事をしました": FROM, "友達から、本をもらいました": FROM, "田中さんから、電話がありました": FROM, "疲れたから、九時まで寝ました": BECAUSE, "寒いから、出かけません": BECAUSE,
      "雨だから、家にいます": BECAUSE, "月曜日から金曜日まで働きます": RANGE, "だから、早く寝ました": "", "それから、寝ました": "",
      "電車で、本を読んでいました": "", "家で、テレビを見て寝ました": "", "昨日に比べて、今日は暖かいです": "", "顔を洗って、出かけました": THEN, "疲れて、早く寝ました": SO };
    const misread = Object.keys(noted).filter(t => notes(t) !== noted[t]).map(t => t + "=" + notes(t));
    check("から is from after a noun and because after a clause; ～て、 only at a real て-form, and so after one that just happens" + (misread.length ? " -- " + misread.join(" ") : ""), !misread.length);
    const RIGHT = ["今日になって、元気になりました", "今週に入って、寒くなりました", "先週に比べて、忙しかったです", "あしたになりました", "明日にします", "昨日に続いて雨です", "明日に変えました", "今日は楽しかったです", "昨日は雨でした"];
    const WRONG = { "昨日に会いました": "昨日に>昨日", "明日に行きます": "明日に>明日", "今朝に食べました": "今朝に>今朝", "毎朝に起きます": "毎朝に>毎朝", "来週に行きます": "来週に>来週", "毎日に勉強します": "毎日に>毎日",
      "昨日に仕事をしました": "昨日に>昨日", "昨日に帰りました": "昨日に>昨日", "楽しかったでした": "楽しかったでした>楽しかったです" };
    const badSlips = RIGHT.filter(slips).concat(Object.keys(WRONG).filter(t => slips(t) !== WRONG[t]).map(t => t + "=" + slips(t)));
    check("に after a day word is a slip, unless the verb takes it (今日になる, 今週に入る, 先週に比べて); ～かったでした is one too" + (badSlips.length ? " -- " + badSlips.join(" ") : ""), !badSlips.length);
    const unknown = J.resegment([], "鶏を見ました。");
    check("a kanji raume can't read gets no made-up reading, and is listed so I can add one", J.unread(unknown.segs).join() === "鶏" && unknown.segs[0].reading === "");
    const wake = J.sentenceFrom("七時に起きました");
    check("a 。 is added if I leave it off", plain(wake.jp) === "七時に起きました。");
    const manual = J.resegment(wake.jp, "七時(ななじ)に起きました。");
    check("漢字(よみ) sets a reading by hand -- and an untouched particle and reading stay as they were", manual.segs[0].reading === "ななじ" && manual.segs[0].m === 1
      && manual.segs.some(s => s.p === "に") && manual.segs.some(s => s.kanji === "起" && s.reading === "お")
      && J.editableText(manual.segs) === "七時(ななじ)に起きました。");
    const neg = J.resegment(wake.jp, "七時に起きませんでした。");
    check("changing one word keeps the rest of the sentence's pieces exactly", JSON.stringify(neg.segs.slice(0, 3)) === JSON.stringify(wake.jp.slice(0, 3))
      && plain(neg.segs) === "七時に起きませんでした。");

    // The flow on the page, signed out (this device only).
    window.localStorage.removeItem(J.storeKey());
    window.localStorage.removeItem("raume-journal-drafts");
    J.reset();
    window.RaumeStudy.journal.render(page, {});
    const [k0, k1, k2] = cards().map(c => c.dataset.group);
    const card = k => page.querySelector(`.jr-card[data-group="${k}"]`);
    let field = page.querySelector(`[data-write="${k0}"]`);
    field.value = "七時に起きました";
    field.dispatchEvent(new window.Event("input", { bubbles: true }));
    check("as I type, Add wakes up and what I wrote is kept as a draft on this device", !page.querySelector(`[data-add="${k0}"]`).disabled
      && /七時に起きました/.test(window.localStorage.getItem("raume-journal-drafts")));
    field.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    check("plain Return is a new line, not Add", !card(k0).querySelector(".jr-sent"));
    field.dispatchEvent(new window.CompositionEvent("compositionstart", { bubbles: true }));
    window.RaumeStudy.journal.__testHooks.refresh();
    check("a redraw waits while the keyboard is converting kana (the field I'm typing in stays)", page.querySelector(`[data-write="${k0}"]`) === field);
    field.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", metaKey: true, bubbles: true }));
    check("...and ⌘Return doesn't add mid-conversion either", !card(k0).querySelector(".jr-sent"));
    field.dispatchEvent(new window.CompositionEvent("compositionend", { bubbles: true }));
    field.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", metaKey: true, bubbles: true }));
    const sent = card(k0).querySelector(".jr-sent");
    check("⌘Return adds it under its question with its readings, and the field empties", !!sent && !!sent.querySelector("ruby rt")
      && card(k0).firstElementChild.classList.contains("jr-q")
      && page.querySelector(`[data-write="${k0}"]`).value === "" && !/七時/.test(window.localStorage.getItem("raume-journal-drafts")));
    const saved = JSON.parse(window.localStorage.getItem(J.storeKey()));
    const day = saved && saved.days[Object.keys(saved.days)[0]];
    check("...saved on this device straight away, as written (segments, word notes, the question as asked)", !!day && day.s.length === 1 && plain(day.s[0].jp) === "七時に起きました。" && day.dirty === true
      && day.s[0].parts.some(p => p.id === "v0159") && day.s[0].q === k0 && day.s[0].qjp === J.QUESTIONS.find(q => q.id === k0).jp && !day.s[0].sec);
    field = page.querySelector(`[data-write="${k1}"]`);
    field.value = "九時にうちへかえりました。\n本を読みました";
    field.dispatchEvent(new window.Event("input", { bubbles: true }));
    page.querySelector(`[data-add="${k1}"]`).click();
    check("two sentences written at once (one per line) become two rows", card(k1).querySelectorAll(".jr-sent").length === 2);

    // How many questions: the pull-down; an answered question never hides.
    const pick = n => page.querySelector(`[data-jr-count="${n}"]`).click();
    pick(5);
    check("choosing 5 shows five questions, kept as a synced preference", cards().length === 5 && window.localStorage.getItem("raume-journal-count") === "5"
      && window.RaumeStudy.flashcards.dataOps.SYNCED_PREFS.includes("raume-journal-count"));
    pick(1);
    check("choosing 1 shows one -- but the two I've answered stay, with what I wrote", cards().length === 2 && !!card(k0) && card(k1).querySelectorAll(".jr-sent").length === 2 && !card(k2));
    pick(3);

    // A day written before the questions: one card per old section, no question.
    const oldBook = JSON.parse(window.localStorage.getItem(J.storeKey()));
    oldBook.days["2026-11-01"] = { day: "2026-11-01", s: [
      Object.assign({ id: "o1", sec: "morning", how: "own", en: "" }, J.sentenceFrom("七時に起きました")),
      Object.assign({ id: "o2", sec: "morning", how: "own", en: "" }, J.sentenceFrom("パンを食べました")),
      Object.assign({ id: "o3", sec: "evening", how: "own", en: "" }, J.sentenceFrom("本を読みました"))], at: null, server: null, dirty: false, rev: 0 };
    window.localStorage.setItem(J.storeKey(), JSON.stringify(oldBook));
    J.reset();
    window.RaumeStudy.journal.render(page, { day: "2026-11-01" });
    check("an old entry still opens: its sentences in their sections' order, one card each, no question over them; its ⋯ holds only Print", cards().length === 2
      && cards()[0].querySelectorAll(".jr-sent").length === 2 && cards()[1].querySelectorAll(".jr-sent").length === 1 && !page.querySelector(".jr-q, [data-jr-count]")
      && page.querySelectorAll(".notes-nav .jr-menu [role=menuitem], .notes-nav .jr-menu [role=menuitemradio]").length === 1 && !!page.querySelector(".notes-nav .jr-menu [data-jr-print]"));
    oldBook.days["2026-11-05"] = { day: "2026-11-05", s: [Object.assign({ id: "o4", how: "own", en: "" }, J.sentenceFrom("本を読みました"))], at: null, server: null, dirty: false, rev: 0 };
    window.localStorage.setItem(J.storeKey(), JSON.stringify(oldBook));
    J.reset();
    window.RaumeStudy.journal.render(page, { day: "2026-11-01" });
    check("a past day steps ‹ › through the days I wrote: ‹ off on the oldest, › to the next one in place", (() => {
      const steps = page.querySelectorAll(".notes-nav .jr-steps .ks-step");
      if (steps.length !== 2 || !steps[0].disabled || steps[1].disabled) return false;
      steps[1].click();
      return /journal-2026-11-05$/.test(window.location.hash) && /5 November/.test(page.querySelector(".jr-date-en").textContent)
        && !page.querySelector(".notes-nav .jr-steps .ks-step").disabled;
    })());
    window.RaumeStudy.journal.render(page, {});
    check("past days list one date a row, nothing under it", page.querySelectorAll(".jr-history .jr-day").length >= 2
      && [...page.querySelectorAll(".jr-history .jr-day")].every(b => b.children.length === 2 && b.querySelector(".jr-day-title") && !b.querySelector("[lang=ja]")));
    delete oldBook.days["2026-11-01"];
    delete oldBook.days["2026-11-05"];
    window.localStorage.setItem(J.storeKey(), JSON.stringify(oldBook));
    J.reset();
    window.RaumeStudy.journal.render(page, {});

    // Tapping a sentence explains it.
    card(k0).querySelector(".jr-sent").click();
    const ss = document.querySelector(".jr-sent-sheet");
    check("tapping a sentence explains it: its words (起きました ← 起きる, its kanji read, polite past, ru-verb), particles, romaji, and Edit", !!ss
      && /起おきる → polite past/.test(ss.textContent) && /ru-verb/.test(ss.textContent) && /Particles/.test(ss.textContent)
      && /Shichiji ni okimashita/.test(ss.querySelector(".jr-ro").textContent) && !!ss.querySelector("[data-edit]"));
    ss.querySelector("[data-edit]").click();
    const ed = document.querySelector(".jr-edit-sheet"), edField = ed.querySelector("[data-jp]");
    check("Edit shows the sentence as plain text, without readings it already has", edField.value === "七時に起きました。");
    edField.value = "七時半に起きました。";
    edField.dispatchEvent(new window.Event("input", { bubbles: true }));
    ed.querySelector("[data-en]").value = "I got up at 7:30.";
    ed.querySelector("[data-edit-save]").click();
    const after = JSON.parse(window.localStorage.getItem(J.storeKey()));
    const s2 = after.days[Object.keys(after.days)[0]].s[0];
    check("saving an edit keeps the sentence's readings and the notes for words still in it, with my English", plain(s2.jp) === "七時半に起きました。" && s2.en === "I got up at 7:30."
      && s2.jp.some(x => x.kanji === "半" && x.reading === "はん") && s2.jp.some(x => x.kanji === "起" && x.reading === "お") && s2.parts.some(p => p.id === "v0159"));
    page.querySelector(`[data-write="${k2}"]`).value = "今日はさむいでした";
    page.querySelector(`[data-add="${k2}"]`).disabled = false;
    page.querySelector(`[data-add="${k2}"]`).click();
    const slipRow = card(k2).querySelector(".jr-sent");
    slipRow.click();
    const ck = document.querySelector(".jr-sent-sheet");
    check("a slip shows under the sentence as Check, and its sheet gives the fix with ✕ / ✓", /Check: さむいでした/.test(slipRow.textContent)
      && /✕ さむいでした/.test(ck.textContent) && /✓ さむかったです/.test(ck.textContent));
    document.querySelector(".jr-scrim").click();
    check("a question asking why with a plain ますか / ですか says, after its English, what is said aloud; どうしてですか doesn't", (() => {
      const q = J.QUESTIONS.filter(x => /どうして(?!です)/.test(x.jp)), html = id => J.questionHtml(J.QUESTIONS.find(x => x.id === id));
      return q.length === 28 && q.every(x => (J.questionHtml(x).match(/often どうして～んですか/g) || []).length === 1) && !/んですか/.test(html("past5"));
    })());
    const okiru = window.RaumeStudy.flashcards.vocabIndex.getRawVocabRow("v0159"), was = okiru.english;
    okiru.english = "CHANGED";
    window.RaumeStudy.journal.render(page, {});
    page.querySelector(".jr-sent").click();
    const kept = document.querySelector(".jr-sent-sheet").textContent;
    document.querySelector(".jr-scrim").click();
    okiru.english = was;
    check("an old entry never changes with the tables: a row's new English doesn't reach a saved sentence or its notes", !/CHANGED/.test(kept) && /to wake up/.test(kept));
    check("an entry ends on its sentences: no speaker by the date, no word list", !page.querySelector(".jr-date .jp-speak-btn") && !page.querySelector(".jr-words")
      && page.querySelector(".jr-entry").lastElementChild.classList.contains("jr-card"));
    check("⋯ › Print… starts on To Write In: today's questions, each sentence over its English, then ruled lines to answer on, never split across sheets", (() => {
      const item = page.querySelector(".notes-toolbar .jr-menu [data-jr-print]");
      if (!item) return false;
      item.click();
      const sh = document.querySelector(".jr-print-sheet");
      const ready = !!sh && sh.querySelector('[data-print-mode="sheet"]').classList.contains("active") && sh.querySelector("[data-print-range]").hidden
        && /questions? with lines/.test(sh.querySelector("[data-print-sum]").textContent);
      sh.querySelector("[data-print-go]").click();
      const box = document.querySelector("#main > .jr-print"), qs = box ? [...box.querySelectorAll(".jr-print-q")] : [];
      const laid = qs.length > 0 && qs.every(q => q.querySelector("h3 ruby, h3") && q.querySelectorAll(".jr-print-lines > span").length >= 2)
        && qs[0].querySelectorAll("h3").length === qs[0].querySelectorAll(".jr-print-en").length;
      window.dispatchEvent(new window.Event("afterprint"));
      return ready && laid && !document.querySelector(".jr-print");
    })());
    check("⋯ › Print… › What I Wrote opens From / To on the day shown; Print lays the written days out for paper, each question over what I wrote, and clears it after", (() => {
      const item = page.querySelector(".notes-toolbar .jr-menu [data-jr-print]");
      if (!item) return false;
      item.click();
      document.querySelector('.jr-print-sheet [data-print-mode="wrote"]').click();
      const sh = document.querySelector(".jr-print-sheet"), sels = sh ? [...sh.querySelectorAll("[data-jr-range]")] : [];
      const ready = sels.length === 2 && sels[0].value === sels[1].value && !sh.querySelector("[data-print-go]").disabled
        && /1 day/.test(sh.querySelector("[data-print-sum]").textContent);
      sh.querySelector("[data-print-go]").click();
      const box = document.querySelector("#main > .jr-print");
      const laid = !!box && document.body.classList.contains("jr-printing") && !document.querySelector(".jr-print-sheet")
        && !!box.querySelector(".rw h2") && !!box.querySelector(".rw h3 ruby") && box.querySelectorAll(".jr-print-ans").length > 0;
      window.dispatchEvent(new window.Event("afterprint"));
      return ready && laid && !document.querySelector(".jr-print") && !document.body.classList.contains("jr-printing");
    })());
    window.localStorage.removeItem("raume-journal-drafts");

    // Sync: what comes down. What goes up, and two devices at once, are
    // scripts/sync-test.js's.
    const fake = rows => {
      const db = { rows: rows.slice() };
      const q = { eq() { return q; }, gt(_, v) { q._gt = v; return q; }, order() { return q; },
        range() { const out = db.rows.filter(r => !q._gt || r.updated_at > q._gt); q._gt = null; return Promise.resolve({ data: out, error: null }); } };
      return { db, from() { return {
        select() { return q; }
      }; } };
    };
    const u = { id: "u1" };
    const book = { days: {
      "2026-12-01": { day: "2026-12-01", s: [{ id: "a", jp: [{ text: "local" }] }], at: "2026-12-02T09:00:00Z", server: "2026-12-01T09:00:00Z", dirty: true, rev: 1 },
      "2026-12-02": { day: "2026-12-02", s: [{ id: "b", jp: [{ text: "old" }] }], at: "2026-12-02T08:00:00Z", server: "2026-12-02T08:00:00Z", dirty: false, rev: 1 },
      "2026-11-30": { day: "2026-11-30", s: [{ id: "c", jp: [{ text: "offline" }] }], at: "2026-11-30T10:00:00Z", server: "2026-11-30T08:00:00Z", dirty: true, rev: 1 }
    }, pulled: null };
    const c = fake([
      { day: "2026-12-01", body: { s: [{ id: "a", jp: [{ text: "server, older" }] }] }, updated_at: "2026-12-01T09:00:00Z" },
      { day: "2026-12-02", body: { s: [{ id: "b", jp: [{ text: "from my phone" }] }] }, updated_at: "2026-12-02T20:00:00Z" },
      { day: "2026-11-30", body: { s: [{ id: "c", jp: [{ text: "server, newer" }] }] }, updated_at: "2026-11-30T11:00:00Z" }
    ]);
    await J.pull(c, u, book);
    check("down: a day newer on the server replaces an unchanged one; a day changed here (and not up yet) keeps my version", book.days["2026-12-02"].s[0].jp[0].text === "from my phone"
      && book.days["2026-12-01"].s[0].jp[0].text === "local" && book.pulled === "2026-12-02T20:00:00Z");
    check("...and when both changed the same sentence, both stay", book.days["2026-11-30"].s.map(s => s.jp[0].text).join("|") === "offline|server, newer" && book.days["2026-11-30"].dirty === true);
    const S = (id, t) => ({ id, jp: [{ text: t }] }), texts = l => l.map(s => s.jp[0].text).join("|");
    const baseDay = J.stamps([S("1", "a"), S("2", "b"), S("3", "c")]);
    check("a day written on two devices joins sentence by sentence: mine and theirs added, each side's change and delete kept",
      texts(J.joinDay([S("1", "a"), S("2", "b here"), S("3", "c"), S("4", "mine")], [S("1", "a there"), S("2", "b"), S("5", "theirs")], baseDay)) === "a there|b here|theirs|mine"
      && texts(J.joinDay([S("1", "a"), S("3", "c")], [S("1", "a"), S("2", "b"), S("3", "c")], baseDay)) === "a|c");
    check("the account's own order of an object's keys isn't a change",
      J.stamps([{ id: "1", jp: [{ text: "a", p: "b" }] }])["1"] === J.stamps([{ jp: [{ p: "b", text: "a" }], id: "1" }])["1"]);

    window.localStorage.removeItem(J.storeKey());
    J.reset();
    speech.speak = origSpeak;
    document.querySelector('#siteNav .site-nav-link[data-section="vocabulary"]').click();
    window.location.hash = "";
  })();

  }
  if (want("flashcards")) {
  // Tables build their rows on first open; the checks below read them.
  window.RaumeStudy.vocab.buildAllRows();
  console.log("Flashcards: page navigation");
  check("no console errors from vendor/flashcards scripts loading", true); // JSDOM.fromFile above would have rejected on a thrown top-level error
  const flashcardsLink = document.querySelector('#siteNav .site-nav-link[data-page="flashcards"]');
  check("Flashcards nav link exists", !!flashcardsLink);
  flashcardsLink.click();
  check("clicking it reveals the Practice page, and the URL says #practice", document.getElementById("flashcardsPage").hidden === false && window.location.hash === "#practice");
  check("clicking it hides the vocabulary view", document.getElementById("vocabPage").hidden === true);
  check("clicking it marks the Flashcards link active", flashcardsLink.classList.contains("active"));
  check("no vocabulary-section nav link stays active on Flashcards", !document.querySelector('#siteNav .site-nav-link[data-section].active'));
  check("without Supabase configured, it explains setup is needed", document.getElementById("flashcardsPage").textContent.includes("docs/supabase-setup.md"));
  // Password recovery needs a live Supabase project + a real inbox to
  // exercise end to end (checked by hand); this just guards the exports the
  // UI calls into from silently disappearing. Not called here -- configured()
  // is false in this harness, so getClient() returns null and .auth access
  // on it would throw.
  check("resetPassword / updatePassword / clearPasswordRecovery are exported", (() => {
    var d = window.RaumeStudy.flashcards.dataOps;
    return typeof d.resetPassword === "function" && typeof d.updatePassword === "function"
      && typeof d.clearPasswordRecovery === "function" && "passwordRecovery" in d.authState;
  })());
  document.querySelector('#siteNav .site-nav-link[data-section="vocabulary"]').click();
  check("Vocabulary still returns to the reference (unaffected by the Flashcards page)", document.getElementById("vocabPage").hidden === false);
  check("an old #flashcards link still opens Practice", (() => {
    window.location.hash = "#flashcards";
    window.dispatchEvent(new window.Event("popstate"));
    const ok = document.getElementById("flashcardsPage").hidden === false;
    document.querySelector('#siteNav .site-nav-link[data-section="vocabulary"]').click();
    return ok;
  })());

  console.log("Flashcards: no add or pause controls on the reference rows");
  const drinksSectionFc = document.querySelector('.table-section[data-table="2"]');
  const firstRowFc = drinksSectionFc.querySelector("tbody tr");
  check("every rendered row carries its permanent vocab id", /^v\d{4,}$/.test(firstRowFc.dataset.vocabId));
  check("no row carries an add-to-flashcards toggle -- Study is the one way in", !document.querySelector("#vocabulary .fc-toggle-btn"));

  console.log("Flashcards: a table's ⋯ menu");
  const fcMenuBtn = drinksSectionFc.querySelector(".section-menu-btn");
  check("secondary table actions sit behind one overflow menu button", !!fcMenuBtn && fcMenuBtn.getAttribute("aria-haspopup") === "true");
  check("the menu starts closed", drinksSectionFc.querySelector(".section-menu-list").hidden === true);
  fcMenuBtn.click();
  check("clicking the menu button opens it", drinksSectionFc.querySelector(".section-menu-list").hidden === false && fcMenuBtn.getAttribute("aria-expanded") === "true");
  check("a Vocabulary table's menu holds no Add to flashcards and no Study (its Study is on its screen)",
    !drinksSectionFc.querySelector(".section-menu-list .fc-add-table-btn, .section-menu-list .table-study-btn"));
  check("a Kanji table's menu holds Study instead",
    !!document.querySelector('#vocabulary .table-section[data-section="kanji"] .section-menu-list .table-study-btn'));
  document.body.click();
  check("clicking elsewhere dismisses the menu", drinksSectionFc.querySelector(".section-menu-list").hidden === true);
  check("no element relies on an inline style=\"\" attribute, even after rendering the new controls", document.querySelectorAll("[style]").length === 0);

  console.log("Flashcards: guest mode (no account, on-device only -- no network involved, fully testable here)");

  document.querySelector('#siteNav .site-nav-link[data-page="flashcards"]').click();
  let entryLayout = false;
  check("with sign-ups off (config.allowSignups false) the form offers Sign in only -- no Sign up link that would just error", (() => {
    // The page is seeded unconfigured (no auth form at all), so point it at a
    // placeholder project just long enough to render the form -- rendering
    // never touches the network.
    const cfg = window.RaumeStudy.config;
    cfg.url = "https://example.invalid"; cfg.anonKey = "test";
    cfg.allowSignups = false;
    window.RaumeStudy.flashcards.render();
    const off = !document.getElementById("fcAuthSwitch") && !!document.getElementById("fcEmail");
    // With an account service, signing in leads: the fields as one grouped
    // card, Sign in the filled button, guest mode a white button at the foot.
    entryLayout = !!document.querySelector(".fc-entry .fc-auth-group #fcEmail")
      && document.querySelector('#fcAuthForm button[type="submit"]').classList.contains("fc-btn-primary")
      && document.getElementById("fcUseGuest").matches(".fc-btn:not(.fc-btn-primary)");
    // Forgot password? steps in, and its ‹ Sign in steps back out.
    document.getElementById("fcForgotPassword").click();
    const reset = document.querySelector(".fc-entry .fc-back#fcAuthBack");
    entryLayout = entryLayout && !!reset && !document.getElementById("fcPassword");
    if (reset) reset.click();
    entryLayout = entryLayout && !!document.getElementById("fcPassword") && !document.getElementById("fcAuthBack");
    cfg.allowSignups = true;
    window.RaumeStudy.flashcards.render();
    const on = !!document.getElementById("fcAuthSwitch");
    cfg.url = ""; cfg.anonKey = ""; delete cfg.allowSignups;
    window.RaumeStudy.flashcards.render();
    return off && on;
  })());
  check("signed out with an account service, the entry screen leads with Sign in and keeps guest mode as a white button, and a password reset has its way back", entryLayout);
  const guestBtn = document.getElementById("fcUseGuest");
  check("a \"Continue without an account\" option is offered alongside signing in", !!guestBtn);
  // Unconfigured (as this page is), guest mode is the only way in, so its
  // button is the screen's one filled primary.
  check("the guest button is the one filled primary", guestBtn.classList.contains("fc-btn-primary"));
  guestBtn.click();
  check("choosing it goes straight to the Dashboard tab, no session needed", !!document.querySelector("#fcPanelDashboard"));
  check("the account menu labels it on-device, not signed in", document.getElementById("accountMenuStatus").textContent.includes("This device only"));
  const starterCards = Object.values(window.RaumeStudy.flashcards.store.getCache().cards);
  const fruitIds = window.RaumeStudy.data.vocabularyTables.find(t => t.id === 3).rows.map(r => r.id);
  check("a first-time guest starts with the Fruits table added, not an empty deck",
    starterCards.length > 0 && starterCards.every(c => fruitIds.includes(c.vocabId))
    && fruitIds.every(id => starterCards.some(c => c.vocabId === id)));
  check("...and only into a deck that has never held a card", window.RaumeStudy.flashcards.dataOps.seedGuestStarter() === false);
  // Clear the starter set so the checks below start from a pristine deck.
  starterCards.forEach(c => { delete window.RaumeStudy.flashcards.store.getCache().cards[c.id]; });
  window.RaumeStudy.flashcards.store.saveCache();
  window.RaumeStudy.flashcards.render();

  // A Kanji table's ⋯ › Study works for a guest too: the words join the
  // on-device deck and a round of them starts.
  console.log("Flashcards: a Kanji table's Study works in guest mode");
  document.querySelector('#siteNav .site-nav-link[data-section="kanji"]').click();
  const kebabTable = document.querySelector('#vocabulary .table-section[data-section="kanji"]');
  kebabTable.querySelector(".section-menu-btn").click();
  kebabTable.querySelector(".table-study-btn").click();
  await flush();
  const cacheAfterKebabAdd = window.RaumeStudy.flashcards.store.getCache();
  const kebabAddedIds = Object.keys(cacheAfterKebabAdd.cards);
  check("it adds the table's words with no thrown error and opens a round on Practice", kebabAddedIds.length > 0
    && document.getElementById("flashcardsPage").hidden === false && !!window.RaumeStudy.flashcards.dashboard.getSession());
  check("...a kanji's meaning card only while its reading and written cards are off, one per word in the round", (() => {
    const q = window.RaumeStudy.flashcards.dashboard.getSession().queue;
    const words = new Set(q.map(id => cacheAfterKebabAdd.cards[id].vocabId));
    return q.length > 0 && words.size === q.length && q.every(id => cacheAfterKebabAdd.cards[id].direction === "jp-en");
  })());
  // Wipe those cards back out so the checks below start from a pristine deck.
  window.RaumeStudy.flashcards.dashboard.setSession(null);
  kebabAddedIds.forEach((id) => { delete cacheAfterKebabAdd.cards[id]; });
  window.RaumeStudy.flashcards.store.saveCache();
  window.RaumeStudy.flashcards.render();
  document.querySelector('#siteNav .site-nav-link[data-page="flashcards"]').click();

  // Offline / pending-sync chip: hidden while online and clean, surfaced as a
  // live status when the connection drops (which is meaningful even in guest
  // mode, where nothing is queued), cleared again on reconnect.
  check("the sync chip is present and hidden while online, its text an aria-live region", (() => {
    const chip = document.getElementById("fcSyncChip");
    const live = chip && chip.querySelector(".fc-sync-chip-text");
    return chip && chip.hidden === true && !!live && live.getAttribute("aria-live") === "polite";
  })());
  Object.defineProperty(window.navigator, "onLine", { configurable: true, value: false });
  window.dispatchEvent(new window.Event("offline"));
  check("going offline surfaces the chip as a live status, in the attention tone", (() => {
    const chip = document.getElementById("fcSyncChip");
    return chip && chip.hidden === false && /offline/i.test(chip.textContent)
      && chip.classList.contains("fc-sync-chip-offline");
  })());
  check("the chip is styled to actually register -- a filled pill, not a hairline ghost", (() => {
    const rule = allCssRules.find(r => r.selectorText === ".fc-sync-chip-offline");
    return !!rule && /var\(--warn/.test(rule.style.background || rule.style.cssText || "");
  })());
  Object.defineProperty(window.navigator, "onLine", { configurable: true, value: true });
  window.dispatchEvent(new window.Event("online"));
  check("coming back online hides it again", document.getElementById("fcSyncChip").hidden === true);
  check("the manual retry path is wired -- syncNow is exported and the button class is styled", (() => {
    const btnRule = allCssRules.find(r => r.selectorText === ".fc-sync-now");
    return typeof window.RaumeStudy.flashcards.dataOps.syncNow === "function" && !!btnRule;
  })());
  // The "what's pending?" detail list: pendingItems() itemises the same
  // sources getSyncState() counts (guest mode has nothing to sync, so it's
  // always empty there -- the itemised version can't be exercised against a
  // real account without Supabase, same limit as the rest of this file).
  check("pendingItems is exported and empty in guest mode", (() => {
    const pendingItems = window.RaumeStudy.flashcards.dataOps.pendingItems;
    return typeof pendingItems === "function" && Array.isArray(pendingItems()) && pendingItems().length === 0;
  })());
  check("the sync detail list and its toggle are styled", (() => {
    const listRule = allCssRules.find(r => r.selectorText === ".fc-sync-detail");
    const toggleRule = allCssRules.find(r => r.selectorText === ".fc-sync-details-toggle");
    return !!listRule && !!toggleRule;
  })());
  const timeoutOk = await (async () => {
    const withTimeout = window.RaumeStudy.flashcards.dataOps.withTimeout;
    if (typeof withTimeout !== "function") return false;
    const fast = await withTimeout(Promise.resolve(7), "fast", 50);
    let timedOut = false;
    try { await withTimeout(new Promise(() => {}), "hang", 30); } catch (e) { timedOut = /timed out/.test(e.message); }
    return fast === 7 && timedOut;
  })();
  check("a hung sync request is timed out (so it can't leave the queue wedged forever)", timeoutOk);
  check("guest mode is remembered in localStorage", readLocalStorage("raume-flashcards-mode") === "guest");
  check("with nothing added yet, the Dashboard shows an empty state (not a grid of zeroes)",
    !document.querySelector(".fc-stats-grid") && /No flashcards yet/.test(document.querySelector("#fcPanelDashboard").textContent));
  check("Practice has five segments, Quiz the fifth -- no Library", [...document.querySelectorAll("#flashcardsPage .fc-tab")].map(t => t.dataset.tab).join() === "dashboard,kana,crosswords,games,quiz"
    && !document.getElementById("fcPanelManage"));

  console.log("Flashcards: adding a word, hiding it, and paused words coming back");
  const addedWordId = firstRowFc.dataset.vocabId;
  await window.RaumeStudy.flashcards.views.addWords([addedWordId]);
  await flush();
  fcStats();
  const totalTileAfter = document.querySelector("#fcPanelOverview .fc-dash-progress .fc-viz-title-note").textContent;
  fcDashboard();
  check("adding a word in guest mode updates Card progress's count with zero network calls (its two cards on by default)", totalTileAfter === "2 cards");
  check("its data actually lives in localStorage (not just in-memory)", /"active":true/.test(readLocalStorage("raume-flashcards-guest-v1") || ""));
  {
    const sched = window.RaumeStudy.flashcards.scheduling, tc = window.RaumeStudy.tableCustom;
    const inStudy = () => sched.studyableCards().some(c => c.vocabId === addedWordId);
    const was = inStudy();
    tc.setWordsHidden([addedWordId], true);
    const out = !inStudy() && Object.values(window.RaumeStudy.flashcards.store.getCache().cards).some(c => c.vocabId === addedWordId)
      && document.querySelector('#vocabulary tbody tr[data-vocab-id="' + addedWordId + '"]').classList.contains("row-hidden");
    tc.setWordsHidden([addedWordId], false);
    check("a hidden word leaves study but keeps its cards; Show all brings it back", was && out && inStudy()
      && !document.querySelector('#vocabulary tbody tr[data-vocab-id="' + addedWordId + '"]').classList.contains("row-hidden"));
  }
  // A second word, so the checks below that mark one word Known still find
  // another one to study.
  await window.RaumeStudy.flashcards.views.addWords([drinksSectionFc.querySelectorAll("tbody tr[data-vocab-id]")[1].dataset.vocabId]);
  await flush();
  check("a note or the Journal can't add a hidden word -- it stays out until Show all", await (async () => {
    const tc = window.RaumeStudy.tableCustom, id = drinksSectionFc.querySelectorAll("tbody tr[data-vocab-id]")[2].dataset.vocabId;
    tc.setWordsHidden([id], true);
    const n = await window.RaumeStudy.flashcards.views.addWords([id]);
    const none = !Object.values(window.RaumeStudy.flashcards.store.getCache().cards).some(c => c.vocabId === id);
    tc.setWordsHidden([id], false);
    return n === 0 && none;
  })());
  check("words and tables paused before Pause was retired come back into review once, overdue ones spread over the days ahead", await (async () => {
    const store = window.RaumeStudy.flashcards.store, c = store.getCache();
    const cards = Object.values(c.cards).filter(card => card.vocabId === addedWordId);
    const was = cards.map(card => ({ active: card.active, due: card.due, state: card.state }));
    const past = new Date(Date.now() - 86400000).toISOString();
    cards.forEach(card => { card.active = false; });
    // 25 overdue reviews on paused words: 20 come back today, 5 tomorrow;
    // and a new card in a paused table.
    const T = window.RaumeStudy.data.vocabularyTables;
    const fruitRow = T.find(t => t.id === 3).rows[0];
    const others = T.filter(t => t.id !== 3).flatMap(t => t.rows || []).filter(r => r.id && r.id !== addedWordId).slice(0, 25);
    others.forEach((r, i) => { c.cards["t" + i] = { id: "t" + i, vocabId: r.id, direction: "jp-en", active: false, state: 2, due: past }; });
    c.cards.tf = { id: "tf", vocabId: fruitRow.id, direction: "jp-en", active: true, state: 0, due: past };
    c.pausedTables = ["3"]; c.pauseRetired = false;
    const n = await window.RaumeStudy.flashcards.dataOps.rejoinPaused();
    const back = cards.every(card => card.active) && others.every((r, i) => c.cards["t" + i].active) && c.pausedTables.length === 0 && c.pauseRetired === true;
    const later = others.filter((r, i) => c.cards["t" + i].due !== past).length;
    const again = await window.RaumeStudy.flashcards.dataOps.rejoinPaused();
    others.forEach((r, i) => { delete c.cards["t" + i]; });
    delete c.cards.tf;
    cards.forEach((card, i) => Object.assign(card, was[i]));
    store.saveCache();
    return n === cards.length + 26 && back && later === 5 && again === 0;
  })());

  console.log("Flashcards: words you've mastered turn green on their own");
  check("a word turns green once its Japanese -> English and English -> romaji cards are held (3+ weeks and a proven recall); a mark by hand counts too, and taking it off hands the word back to its reviews", (() => {
    const c = window.RaumeStudy.flashcards.store.getCache(), cards = c.cards, kk = window.RaumeStudy.knownKanji;
    const card = Object.values(cards).find(x => x.active && x.direction === "jp-en" && !kk.isKnown(x.vocabId));
    if (!card) return false;
    const say = Object.values(cards).find(x => x.active && x.direction === "en-ro" && x.vocabId === card.vocabId);
    if (!say) return false;
    const was = { state: card.state, stability: card.stability }, sayWas = { state: say.state, stability: say.stability };
    const provenWas = JSON.stringify(c.proven);
    const row = () => document.querySelector('#vocabulary tbody tr[data-vocab-id="' + card.vocabId + '"]');
    const known = () => { window.RaumeStudy.vocab.refreshKnownRows(); return row().classList.contains("known-row"); };
    const before = !known();
    Object.assign(card, { state: 2, stability: 30 }); Object.assign(say, { state: 2, stability: 30 });
    const unproven = !known();
    c.proven.ids[card.id] = true;
    const meaningOnly = !known();
    c.proven.ids[say.id] = true;
    const after = known();
    Object.assign(card, was); Object.assign(say, sayWas);
    const reviewsOnly = !known();
    kk.setKnown(card.vocabId, true);
    const byHand = known();
    kk.setKnown(card.vocabId, false);
    const handedBack = !known();
    c.proven = JSON.parse(provenWas);
    try {
      const all = JSON.parse(window.localStorage.getItem("raume-kanji-known") || "{}");
      delete all[card.vocabId];
      window.localStorage.setItem("raume-kanji-known", JSON.stringify(all));
    } catch (e) { /* no usable localStorage here */ }
    return before && unproven && meaningOnly && after && reviewsOnly && byHand && handedBack;
  })());
  check("a word marked Known by hand leaves Study with every card, history and due dates untouched, still counted (countedCards), and un-marking it hands them straight back; a Kanji row's mark keeps its own cards", (() => {
    const F = window.RaumeStudy.flashcards, c = F.store.getCache(), kk = window.RaumeStudy.knownKanji;
    const index = F.vocabIndex.getVocabIndex(), sched = F.scheduling;
    const dealt = () => sched.studyableCards();
    const ofWord = (wk, list) => list.filter(x => index[x.vocabId] && index[x.vocabId].wordKey === wk);
    const start = dealt();
    const word = start.find(x => !index[x.vocabId].kanji && !kk.isKnown(x.vocabId) && ofWord(index[x.vocabId].wordKey, start).length >= 2);
    const kanjiId = Object.keys(index).find(id => index[id].kanji && !kk.isKnown(id));
    if (!word || !kanjiId) return false;
    const kanji = { id: "tk", vocabId: kanjiId, direction: "jp-en", active: true, state: 0, due: new Date().toISOString() };
    c.cards.tk = kanji;
    F.store.saveCache();
    const wk = index[word.vocabId].wordKey, mine = ofWord(wk, start);
    const past = new Date(Date.now() - 86400000).toISOString();
    const saved = mine.map(x => ({ due: x.due, state: x.state }));
    mine.forEach(x => { x.due = past; if (!x.state) x.state = 2; });
    const snap = () => JSON.stringify(mine.map(x => [x.id, x.due, x.state, x.stability, x.difficulty, x.reps, x.lapses]));
    const was = snap(), logs = JSON.stringify(c.reviewLogs || null);
    const inQueue = () => { const q = sched.buildQueue(); return mine.some(x => q.includes(x.id)); };
    const before = ofWord(wk, dealt()).length === mine.length;
    kk.setKnown(word.vocabId, true);
    kk.setKnown(kanji.vocabId, true);
    const out = ofWord(wk, dealt()).length === 0 && !inQueue();
    const kanjiStays = dealt().some(x => x.id === "tk");
    const counted = ofWord(wk, sched.countedCards()).length === mine.length;
    const kept = snap() === was && JSON.stringify(c.reviewLogs || null) === logs && mine.every(x => x.active);
    kk.setKnown(word.vocabId, false);
    kk.setKnown(kanji.vocabId, false);
    const back = ofWord(wk, dealt()).length === mine.length && snap() === was;
    mine.forEach((x, i) => Object.assign(x, saved[i]));
    delete c.cards.tk;
    F.store.saveCache();
    try {
      const all = JSON.parse(window.localStorage.getItem("raume-kanji-known") || "{}");
      delete all[word.vocabId]; delete all[kanjiId];
      window.localStorage.setItem("raume-kanji-known", JSON.stringify(all));
    } catch (e) { /* no usable localStorage here */ }
    return before && out && kanjiStays && counted && kept && back;
  })());
  check("a proven recall is a right answer from review a day or more after the one before: never a first Easy, a same-day repeat or one an Again has followed", (() => {
    const p = window.RaumeStudy.flashcards.scheduling.provenFromLogs, H = 3600000, t = Date.UTC(2026, 10, 1);
    const r = p([
      { card: "easy", rating: 4, state: 0, ts: t },
      { card: "ok", rating: 3, state: 0, ts: t }, { card: "ok", rating: 3, state: 2, ts: t + 25 * H },
      { card: "soon", rating: 3, state: 0, ts: t }, { card: "soon", rating: 3, state: 2, ts: t + 23 * H },
      { card: "lost", rating: 3, state: 0, ts: t }, { card: "lost", rating: 3, state: 2, ts: t + 48 * H }, { card: "lost", rating: 1, state: 2, ts: t + 200 * H },
      { card: "step", rating: 3, state: 1, ts: t }, { card: "step", rating: 3, state: 1, ts: t + 48 * H }
    ]);
    return !r.easy && r.ok === true && !r.soon && r.lost === false && !r.step;
  })());
  check("a word you keep forgetting (2 lapses) turns amber as tricky, unless it's Known", (() => {
    const cards = window.RaumeStudy.flashcards.store.getCache().cards;
    const card = Object.values(cards).find(c => c.active);
    if (!card) return false;
    const was = { lapses: card.lapses };
    const row = () => document.querySelector('#vocabulary tbody tr[data-vocab-id="' + card.vocabId + '"]');
    window.RaumeStudy.vocab.refreshKnownRows();
    const before = !row().classList.contains("tricky-row");
    card.lapses = 2;
    window.RaumeStudy.vocab.refreshKnownRows();
    const after = row().classList.contains("tricky-row");
    window.RaumeStudy.knownKanji.setKnown(card.vocabId, true);
    const knownWins = !row().classList.contains("tricky-row") && row().classList.contains("known-row");
    window.RaumeStudy.knownKanji.setKnown(card.vocabId, false);   // a marked word sits out of Study
    Object.assign(card, was);
    try {
      const all = JSON.parse(window.localStorage.getItem("raume-kanji-known") || "{}");
      delete all[card.vocabId];
      window.localStorage.setItem("raume-kanji-known", JSON.stringify(all));
    } catch (e) { /* no usable localStorage here */ }
    window.RaumeStudy.vocab.refreshKnownRows();
    return before && after && knownWins;
  })());

  check("a table's mastery ring counts its words known, tricky and still learning from the same cards", (() => {
    const cards = window.RaumeStudy.flashcards.store.getCache().cards;
    const kk = window.RaumeStudy.knownKanji;
    const card = Object.values(cards).find(c => c.active && !kk.entry(c.vocabId)); // not marked known by the checks above
    if (!card) return false;
    const table = window.RaumeStudy.data.vocabularyTables.find(t => (t.rows || []).some(r => r.id === card.vocabId));
    const ring = () => document.querySelector('#vocabulary .table-section[data-table="' + table.id + '"] > .section-head > .table-ring');
    const was = { state: card.state, stability: card.stability, reps: card.reps, lapses: card.lapses };
    Object.assign(card, { state: 1, reps: 1, lapses: 0 });
    window.RaumeStudy.vocab.refreshKnownRows();
    const learning = ring().getAttribute("aria-label");
    const node = ring().querySelector("svg");
    window.RaumeStudy.vocab.refreshKnownRows();
    const untouched = ring().querySelector("svg") === node; // same counts: not repainted
    card.lapses = 2;
    window.RaumeStudy.vocab.refreshKnownRows();
    const tricky = ring().getAttribute("aria-label");
    Object.assign(card, was);
    window.RaumeStudy.vocab.refreshKnownRows();
    return /^\d+ of \d+ known.*, 1 learning$/.test(learning) && untouched && /, 1 tricky/.test(tricky);
  })());

  console.log("Flashcards: guest-mode backup & restore");
  const backupApi = window.RaumeStudy.flashcards.backup;
  check("backup is offered in guest mode", !!backupApi && backupApi.available() === true);
  const liveCardCount = Object.keys(window.RaumeStudy.flashcards.store.getCache().cards).length;
  const builtBackup = backupApi.buildBackup();
  check("a backup carries its format + version and the guest flashcards, with no account or sync queue", builtBackup.format === "raume-backup" && builtBackup.version === 3
    && Object.keys(builtBackup.data.flashcards.cards).length === liveCardCount && builtBackup.data.flashcards.userId === null && builtBackup.data.flashcards.logsOutbox.length === 0);
  check("it names the file by date", /^raume-backup-\d{4}-\d{2}-\d{2}\.json$/.test(backupApi.fileName()));
  await (async () => {
    // Saving: iPhone hands a File to the share sheet; a cancelled sheet isn't
    // an error; desktop / Android keep the <a download>, its URL kept a while.
    const nav = window.navigator, realUA = Object.getOwnPropertyDescriptor(nav, "userAgent");
    const realCreate = window.URL.createObjectURL, realRevoke = window.URL.revokeObjectURL;
    let shared = null, clicked = null, revoked = 0, shareResult = Promise.resolve();
    nav.share = data => { shared = data; return shareResult; };
    nav.canShare = data => !!(data && data.files && data.files.length);
    window.URL.createObjectURL = () => "blob:raume-test";
    window.URL.revokeObjectURL = () => { revoked++; };
    const realClick = window.HTMLAnchorElement.prototype.click;
    window.HTMLAnchorElement.prototype.click = function () { clicked = this.download; };
    try {
      Object.defineProperty(nav, "userAgent", { configurable: true, get: () => "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)" });
      const r1 = await backupApi.downloadBackup();
      const f = shared && shared.files && shared.files[0];
      check("on an iPhone the backup goes to the share sheet as a dated .json file (Save to Files), not a download",
        r1 === "shared" && !!f && f.name === backupApi.fileName() && f.type === "application/json" && clicked === null);
      shareResult = Promise.reject(Object.assign(new Error("cancel"), { name: "AbortError" }));
      check("...and closing the share sheet without saving is no error", await backupApi.downloadBackup() === "cancelled");
      shareResult = Promise.reject(new Error("boom"));
      check("...but a share sheet that fails reaches the caller", await backupApi.downloadBackup().then(() => false, e => e.message === "boom"));
      Object.defineProperty(nav, "userAgent", { configurable: true, get: () => "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140" });
      shared = null;
      const r2 = await backupApi.downloadBackup();
      check("on desktop / Android it's a plain download, its URL not revoked straight away",
        r2 === "download" && shared === null && clicked === backupApi.fileName() && revoked === 0);
      check("a saved backup is remembered on this device for Settings' \"last backed up\"", !!backupApi.lastBackupAt() && Date.now() - Date.parse(backupApi.lastBackupAt()) < 60000);
    } finally {
      if (realUA) Object.defineProperty(nav, "userAgent", realUA); else delete nav.userAgent;
      delete nav.share; delete nav.canShare;
      // The download's URL is revoked a minute on, and jsdom has no revoke of
      // its own: a run still going by then failed on it, so one stays.
      window.URL.createObjectURL = realCreate; window.URL.revokeObjectURL = realRevoke || (() => {});
      window.HTMLAnchorElement.prototype.click = realClick;
    }
  })();
  const parsedBackup = backupApi.parseBackup(JSON.stringify(builtBackup));
  check("a backup round-trips through parse, with a summary a confirm can show", parsedBackup.ok && parsedBackup.summary.cards === liveCardCount && parsedBackup.summary.words >= 1);
  const badFile = (obj) => backupApi.parseBackup(typeof obj === "string" ? obj : JSON.stringify(obj));
  check("a file that isn't JSON is refused", badFile("not json {").ok === false);
  check("JSON that isn't a raume backup is refused", badFile({ hello: "world" }).ok === false && badFile([1, 2]).ok === false);
  check("a backup from a newer version is refused with a hint to reload", (() => { const r = badFile(Object.assign({}, builtBackup, { version: 99 })); return r.ok === false && /newer version/.test(r.error); })());
  check("a damaged flashcards section is refused rather than half-restored", badFile(Object.assign({}, builtBackup, { data: Object.assign({}, builtBackup.data, { flashcards: { nope: 1 } }) })).ok === false);
  check("invalid card records inside a section are dropped, valid ones kept", (() => {
    const tampered = JSON.parse(JSON.stringify(builtBackup));
    const firstId = Object.keys(tampered.data.flashcards.cards)[0];
    tampered.data.flashcards.cards[firstId] = { id: 5 };
    const r = backupApi.parseBackup(JSON.stringify(tampered));
    return r.ok && r.summary.cards === liveCardCount - 1;
  })());
  // Applying writes localStorage, which file:// jsdom won't allow -- swap in a
  // tiny in-memory Storage for just this block, then put the real one back.
  const realStorage = Object.getOwnPropertyDescriptor(window, "localStorage");
  const fakeMem = {};
  let failOnWriteNo = 0, writes = 0;
  const fakeStorage = {
    getItem: (k) => (k in fakeMem ? fakeMem[k] : null),
    setItem: (k, v) => { writes++; if (failOnWriteNo && writes === failOnWriteNo) throw new Error("quota"); fakeMem[k] = String(v); },
    removeItem: (k) => { delete fakeMem[k]; }
  };
  Object.defineProperty(window, "localStorage", { value: fakeStorage, configurable: true });
  try {
    fakeMem["raume-table-custom"] = JSON.stringify({ "1": { name: "Old" } });
    fakeMem["raume-flashcards-guest-v1"] = "OLD-FLASHCARDS";
    const applied = backupApi.applyBackup(parsedBackup.backup);
    check("applying a backup writes the guest flashcards + kana caches", applied.ok && Object.keys(JSON.parse(fakeMem["raume-flashcards-guest-v1"]).cards).length === liveCardCount && !!fakeMem["raume-kana-v1"]);
    check("...and clears a section the backup didn't have (restore replaces, it doesn't merge)", fakeMem["raume-table-custom"] === undefined);
    fakeMem["raume-table-custom"] = JSON.stringify({ "1": { name: "Old" } });
    fakeMem["raume-flashcards-guest-v1"] = "OLD-FLASHCARDS";
    writes = 0; failOnWriteNo = 2; // fail on the second write (the kana cache)
    const failed = backupApi.applyBackup(parsedBackup.backup);
    check("a write that fails part-way rolls every section back and says nothing was changed", failed.ok === false && /Nothing was changed/.test(failed.error)
      && fakeMem["raume-flashcards-guest-v1"] === "OLD-FLASHCARDS" && fakeMem["raume-table-custom"] === JSON.stringify({ "1": { name: "Old" } }));
    failOnWriteNo = 0;
    const withExtras = JSON.parse(JSON.stringify(builtBackup));
    withExtras.data.knownKanji = { v0901: { k: 1, t: 1 }, v0902: { k: 0, t: 2 }, junk: 5 };
    withExtras.data.puzzleRuns = [{ id: "a", at: "2026-09-01T00:00:00Z", mode: "match", n: 10, ms: 20000, miss: 1 }, { id: "b" }];
    const px = backupApi.parseBackup(JSON.stringify(withExtras));
    backupApi.applyBackup(px.backup);
    check("a backup carries Known kanji and puzzle games, cleaned, and counts them",
      px.ok && px.summary.knownKanji === 1 && px.summary.puzzleGames === 1
      && Object.keys(JSON.parse(fakeMem["raume-kanji-known"])).length === 2 && JSON.parse(fakeMem["raume-puzzle-runs"]).length === 1);
    fakeMem["raume-kanji-known"] = "KEEP";
    const older = JSON.parse(JSON.stringify(builtBackup));
    delete older.data.knownKanji; delete older.data.puzzleRuns;
    backupApi.applyBackup(backupApi.parseBackup(JSON.stringify(older)).backup);
    check("...and a backup from before them leaves the device's own untouched", fakeMem["raume-kanji-known"] === "KEEP");
    const withPrefs = JSON.parse(JSON.stringify(builtBackup));
    withPrefs.data.prefs = { "raume-hidden-words": '{"v0001":1}', "raume-answer-kana": 5, "not-a-pref": "x" };
    fakeMem["raume-jlpt-filter"] = "5"; fakeMem["raume-answer-kana"] = "1";
    backupApi.applyBackup(backupApi.parseBackup(JSON.stringify(withPrefs)).backup);
    check("a backup carries the synced preferences (hidden words): its own written as they are, the rest cleared, junk ignored",
      "raume-hidden-words" in builtBackup.data.prefs && fakeMem["raume-hidden-words"] === '{"v0001":1}'
      && fakeMem["raume-jlpt-filter"] === undefined && fakeMem["raume-answer-kana"] === undefined && fakeMem["not-a-pref"] === undefined);
    fakeMem["raume-jlpt-filter"] = "4";
    delete older.data.prefs;
    backupApi.applyBackup(backupApi.parseBackup(JSON.stringify(older)).backup);
    check("...and a backup from before them leaves the device's preferences alone", fakeMem["raume-jlpt-filter"] === "4");
  } finally {
    if (realStorage) Object.defineProperty(window, "localStorage", realStorage); else delete window.localStorage;
  }
  await (async () => {
    // Signed in: the account's rows out to a file and merged back in, against
    // an in-memory stand-in for the Supabase client (the harness has no live
    // project). Only the query shapes backup.js uses.
    function fakeSupabase(db) {
      let n = 0;
      return { from(table) {
        const st = { filters: [], op: "select", cols: "*", ret: "*", rows: null, patch: null, opts: null, single: false, range: null };
        const api = {
          select(cols) { if (st.op === "select") st.cols = cols || "*"; else st.ret = cols || "*"; return api; },
          eq(c, v) { st.filters.push(r => r[c] === v); return api; },
          neq(c, v) { st.filters.push(r => r[c] !== v); return api; },
          in(c, arr) { st.filters.push(r => arr.includes(r[c])); return api; },
          order() { return api; },
          range(a, b) { st.range = [a, b]; return api; },
          maybeSingle() { st.single = true; return api; },
          insert(rows) { st.op = "insert"; st.rows = [].concat(rows); return api; },
          upsert(rows, o) { st.op = "upsert"; st.rows = [].concat(rows); st.opts = o; return api; },
          update(p) { st.op = "update"; st.patch = p; return api; },
          then(ok, bad) { return Promise.resolve().then(run).then(ok, bad); }
        };
        function proj(r, cols) {
          if (cols === "*") return Object.assign({}, r);
          const o = {}; cols.split(",").forEach(c => { if (c in r) o[c] = r[c]; }); return o;
        }
        function run() {
          const all = db[table] || (db[table] = []), hit = r => st.filters.every(f => f(r));
          if (st.op === "select") {
            let out = all.filter(hit);
            if (st.range) out = out.slice(st.range[0], st.range[1] + 1);
            out = out.map(r => proj(r, st.cols));
            return { data: st.single ? out[0] || null : out, error: null };
          }
          if (st.op === "update") { const rows = all.filter(hit); rows.forEach(r => Object.assign(r, st.patch)); return { data: rows.map(r => proj(r, st.ret)), error: null }; }
          const made = [];
          for (const row of st.rows) {
            const r = Object.assign({}, row);
            if (r.id && all.some(x => x.id === r.id)) {
              if (st.op === "upsert" && st.opts.ignoreDuplicates) continue;
              return { data: null, error: { code: "23505", message: "duplicate id" } };
            }
            if (st.op === "upsert") {
              const keys = st.opts.onConflict.split(",");
              const same = all.find(x => keys.every(k => x[k] === r[k]));
              if (same) { if (!st.opts.ignoreDuplicates) { Object.assign(same, r); made.push(same); } continue; }
            }
            if (!r.id) r.id = table + "-new-" + (++n);
            all.push(r); made.push(r);
          }
          return { data: made.map(r => proj(r, st.ret)), error: null };
        }
        return api;
      } };
    }
    const ops = window.RaumeStudy.flashcards.dataOps;
    const real = { getClient: ops.getClient, currentUser: ops.currentUser };
    const card = (id, uid, vocab, reps, extra) => Object.assign({ id, user_id: uid, vocab_id: vocab, direction: "jp-en", active: true, state: reps ? 2 : 0, due: "2026-12-01T00:00:00Z", stability: reps, difficulty: 5, scheduled_days: reps, reps, lapses: 0, learning_steps: 0, last_review: null }, extra);
    const log = (id, uid, cardId, crid) => ({ id, user_id: uid, card_id: cardId, client_review_id: crid, rating: 3, state: 2, reviewed_at: "2026-11-20T10:00:00Z" });
    const dbA = {
      flashcards: [card("a1", "u1", "v0001", 3), card("a2", "u1", "v0002", 1), card("a3", "u1", "v0003", 2, { active: false }), card("x1", "u2", "v0001", 9)],
      review_logs: [log("l1", "u1", "a1", "r1"), log("l2", "u1", "a1", "r2"), log("l3", "u1", "a2", "r3"), log("l4", "u1", "a3", "r4"), log("lx", "u2", "x1", "rx")],
      kana_cards: [{ id: "k1", user_id: "u1", kana_id: "a", direction: "k2r", active: true, state: 2, reps: 4 }],
      kana_review_logs: [log("kl1", "u1", "k1", "kr1")],
      flashcard_settings: [{ user_id: "u1", fsrs_request_retention: 0.85, paused_tables: ["t1"], longest_streak: 12, puzzle_runs: [], kana_prefs: { groups: ["a"] }, journey: { mastered: { v0002: "2026-11-02" }, awards: {} } }],
      stat_records: [
        { id: "s1", user_id: "u1", kind: "run", key: "g1", value: { id: "g1", at: "2026-11-20T10:00:00.000Z", mode: "match", n: 5, ms: 20000, miss: 0 } },
        { id: "s2", user_id: "u1", kind: "kanji", key: "v0500", value: { k: 1, t: 200 } },
        { id: "s3", user_id: "u1", kind: "mastered", key: "v0001", value: "2026-11-01" },
        { id: "sx", user_id: "u2", kind: "keep", key: "v0009", value: 3 }
      ],
      custom_tables: [{ id: "ct-1", user_id: "u1", title: "Mine", category: "My vocabulary", sort_index: 0 }],
      custom_rows: [{ id: "cr-1", user_id: "u1", target_table: "ct-1", jp: [["ねこ"]], romaji: "neko", english: "cat", sort_index: 0 }],
      notes: [
        { id: "n1", user_id: "u1", title: "Lesson 1", note_date: "2026-11-01", html: "<p>old</p>", size: 10, updated_at: "2026-11-01T00:00:00Z" },
        { id: "n2", user_id: "u1", title: "Lesson 2", note_date: "2026-11-08", html: "<p>two</p>", size: 10, updated_at: "2026-11-08T00:00:00Z" },
        { id: "nx", user_id: "u2", title: "Someone else", note_date: "2026-11-08", html: "<p>x</p>", size: 8, updated_at: "2026-11-08T00:00:00Z" }
      ]
    };
    try {
      ops.getClient = () => fakeSupabase(dbA); ops.currentUser = () => ({ id: "u1" });
      const json = await backupApi.prepareAccountBackup();
      const file = JSON.parse(json);
      check("an account backup holds every row the account owns -- cards, every review, Kana, settings, custom words, every note -- and no one else's",
        file.format === "raume-backup" && file.version === 3 && !file.data && file.account.flashcards.length === 3 && file.account.reviewLogs.length === 4
        && file.account.kanaCards.length === 1 && file.account.kanaReviewLogs.length === 1 && file.account.settings.fsrs_request_retention === 0.85
        && file.account.customTables.length === 1 && file.account.customRows.length === 1 && file.account.notes.length === 2
        && file.account.notes.every(n => n.html) && file.account.statRecords.length === 3 && !json.includes('"user_id"'));
      const parsedAcc = backupApi.parseBackup(json);
      check("...and parses as an account backup with a summary for the confirm",
        parsedAcc.ok && parsedAcc.kind === "account" && parsedAcc.summary.words === 3 && parsedAcc.summary.cards === 3 && parsedAcc.summary.reviews === 4 && parsedAcc.summary.notes === 2);
      check("a guest backup parses as a device one", backupApi.parseBackup(JSON.stringify(builtBackup)).kind === "device");
      check("a damaged account section is refused", backupApi.parseBackup(JSON.stringify({ format: "raume-backup", version: 2, account: { flashcards: "nope" } })).ok === false);

      // Into an account that moved on in places and lost things in others.
      const dbB = {
        flashcards: [card("b1", "u9", "v0001", 5), card("b2", "u9", "v0002", 0), card("b9", "u9", "v0099", 1)],
        review_logs: [log("m1", "u9", "b1", "r1"), log("m9", "u9", "b9", "r9")],
        kana_cards: [], kana_review_logs: [],
        flashcard_settings: [{ user_id: "u9", fsrs_request_retention: 0.9, paused_tables: ["t2"], longest_streak: 4, puzzle_runs: [], kana_prefs: {} }],
        stat_records: [
          { id: "t1", user_id: "u9", kind: "kanji", key: "v0500", value: { k: 0, t: 100 } },
          { id: "t2", user_id: "u9", kind: "mastered", key: "v0001", value: "2026-11-05" }
        ],
        custom_tables: [], custom_rows: [],
        notes: [{ id: "n1", user_id: "u9", title: "Lesson 1", note_date: "2026-11-01", html: "<p>edited later</p>", size: 20, updated_at: "2026-11-20T00:00:00Z" }]
      };
      ops.getClient = () => fakeSupabase(dbB); ops.currentUser = () => ({ id: "u9" });
      await backupApi.restoreAccount(parsedAcc.backup);
      const fc = id => dbB.flashcards.find(c => c.vocab_id === id);
      check("restoring adds the cards the account lost, moves a card on only when the file has more reviews, and keeps a newer one",
        dbB.flashcards.length === 4 && fc("v0003").user_id === "u9" && fc("v0003").reps === 2 && fc("v0002").reps === 1 && fc("v0001").reps === 5 && fc("v0099").reps === 1);
      check("...adds each missing review once, on the account's own card ids",
        dbB.review_logs.length === 5 && dbB.review_logs.filter(l => l.client_review_id === "r1").length === 1
        && dbB.review_logs.find(l => l.client_review_id === "r3").card_id === "b2" && dbB.review_logs.find(l => l.client_review_id === "r4").card_id === fc("v0003").id);
      check("...brings back Kana cards with their reviews, custom tables and words",
        dbB.kana_cards.length === 1 && dbB.kana_review_logs.length === 1 && dbB.kana_review_logs[0].card_id === dbB.kana_cards[0].id
        && dbB.custom_tables.length === 1 && dbB.custom_rows.length === 1 && dbB.custom_rows[0].user_id === "u9");
      const setB = dbB.flashcard_settings[0];
      check("...keeps the account's own settings while its lists gain what the file adds -- but no paused tables (Pause is retired)",
        setB.fsrs_request_retention === 0.9 && setB.paused_tables.join() === "t2" && setB.longest_streak === 12 && setB.kana_prefs.groups[0] === "a");
      check("...and a card paused in the file comes back in review", fc("v0003").active === true);
      check("...adds a lost note and never replaces a newer one",
        dbB.notes.length === 2 && dbB.notes.find(n => n.id === "n1").html === "<p>edited later</p>" && dbB.notes.find(n => n.id === "n2").user_id === "u9");
      const stat = (kind, key) => dbB.stat_records.find(r => r.kind === kind && r.key === key);
      check("...stats come back as one row each: a lost game and an old file's journey blob added, a newer Known mark replacing an older one, a first-mastered day kept",
        dbB.stat_records.length === 4 && stat("run", "g1").user_id === "u9" && stat("mastered", "v0002").value === "2026-11-02"
        && stat("kanji", "v0500").value.t === 200 && stat("mastered", "v0001").value === "2026-11-05" && !stat("keep", "v0009")
        && !setB.journey);
      check("the sync's stat diff sends only what the account lacks or holds older (stat rows, not blobs)", (() => {
        const st = ops.stats, have = { "run\ng1": {}, "kanji\nv0500": { k: 1, t: 200 } };
        const ahead = st.ahead(have, st.rows({ runs: [stat("run", "g1").value], known: { v0500: { k: 0, t: 300 }, v0600: { k: 1, t: 50 } } }));
        return ahead.map(r => r.kind + ":" + r.key).sort().join() === "kanji:v0500,kanji:v0600";
      })());
      const snapshot = JSON.stringify(dbB);
      await backupApi.restoreAccount(parsedAcc.backup);
      check("restoring the same file again changes nothing", JSON.stringify(dbB) === snapshot);
    } finally {
      ops.getClient = real.getClient; ops.currentUser = real.currentUser;
    }
  })();
  // Settings and Help open like a pushed screen from the title bar; Back
  // returns to the segment I came from.
  check("the Flashcards sub-tabs are five segments -- Settings and Help moved to the title bar",
    [...document.querySelectorAll("#flashcardsPage .fc-tab")].map(b => b.textContent).join("|") === "Dashboard|Kana|Puzzles|Games|Quiz"
    && [...document.querySelectorAll("#flashcardsPage .fc-titlebar-actions .fc-titlebar-btn")].map(b => b.textContent).join("|") === "Settings|Help");
  document.querySelector('.fc-tab[data-tab="kana"]').click();
  const kanaHash = window.location.hash;
  fcOpenPushed("settings");
  const settingsHash = window.location.hash;
  check("Settings opens as a pushed screen: its own title, a Back button, no segmented control",
    document.querySelector("#flashcardsPage .fc-titlebar h1").textContent === "Settings"
    && !!document.getElementById("fcBack") && !document.querySelector("#flashcardsPage .fc-tabs"));
  check("Settings offers Save a backup / Restore in guest mode", !!document.getElementById("fcBackupExport") && !!document.getElementById("fcBackupImport") && !!document.getElementById("fcBackupFile"));
  check("...the Save row's value says when this device last saved one", document.getElementById("fcBackupLast").textContent === "Today");
  check("...with its explainer behind the header's ⓘ, not a standing footnote", document.getElementById("fcBackupFoot").hidden === true
    && document.querySelector('.set-info[aria-controls="fcBackupFoot"]') !== null);
  {
    const fileInput = document.getElementById("fcBackupFile");
    const cardsBefore = JSON.stringify(window.RaumeStudy.flashcards.store.getCache().cards);
    Object.defineProperty(fileInput, "files", { configurable: true, value: [{ text: () => Promise.resolve(JSON.stringify(builtBackup)) }] });
    fileInput.dispatchEvent(new window.Event("change"));
    await flush();
    check("choosing a backup asks with the iOS action sheet (what it holds, a red Restore) -- Cancel changes nothing", (() => {
      const sheet = document.querySelector(".ios-confirm");
      const ok = !!sheet && /Restore the backup/.test(sheet.querySelector(".ios-confirm-title").textContent) && /It holds/.test(sheet.textContent)
        && document.getElementById("iosConfirmGo").textContent === "Restore" && document.getElementById("iosConfirmGo").classList.contains("ios-confirm-destroy");
      if (sheet) document.getElementById("iosConfirmCancel").click();
      return ok && !document.querySelector(".ios-confirm") && JSON.stringify(window.RaumeStudy.flashcards.store.getCache().cards) === cardsBefore;
    })());
    delete fileInput.files;
  }
  document.getElementById("fcBack").click();
  check("Back returns to the segment you came from", document.querySelector("#flashcardsPage .fc-tab.active").dataset.tab === "kana");
  check("each segment has its own address: Kana is #practice/kana, Settings #practice/settings, #practice/games opens Games, the Dashboard is plain #practice", (() => {
    const lengthBefore = window.history.length;
    window.location.hash = "#practice/games";
    window.dispatchEvent(new window.Event("popstate"));
    const games = document.querySelector("#flashcardsPage .fc-tab.active").dataset.tab === "games";
    document.querySelector('.fc-tab[data-tab="dashboard"]').click();
    const dashHash = window.location.hash;
    document.querySelector('.fc-tab[data-tab="kana"]').click();
    return kanaHash === "#practice/kana" && settingsHash === "#practice/settings" && games && dashHash === "#practice"
      && window.location.hash === "#practice/kana" && window.history.length === lengthBefore + 1;
  })());
  fcStats();

  await flush(); // let the async weekly-activity load resolve and re-render
  check("the card-progress breakdown labels all three states", (() => {
    const legend = document.querySelector("#fcPanelOverview .fc-breakdown-legend");
    return legend && /New/.test(legend.textContent) && /Learning/.test(legend.textContent) && /Review/.test(legend.textContent);
  })());
  check("reviews in the last 7 days: with no reviews there's no card at all; otherwise today's column (only) is marked", (() => {
    const cols = document.querySelectorAll("#fcPanelOverview .fc-week-col");
    const card = [...document.querySelectorAll("#fcPanelOverview .fc-viz-card")].find(c => /Reviews last 7 days/.test(c.textContent));
    if (!card) return cols.length === 0;
    if (cols.length !== 7) return false;
    return cols[6].classList.contains("fc-week-col-today")
      && [...cols].slice(0, 6).every(c => !c.classList.contains("fc-week-col-today"));
  })());
  check("with only new cards there's no Due next 7 days card -- an empty chart is no news", (() => {
    return ![...document.querySelectorAll("#fcPanelOverview .fc-viz-card")].some(c => /Due next 7 days/.test(c.textContent));
  })());
  check("due forecast buckets cards by day: overdue folds into Today, later days and beyond 7 days are counted apart", (() => {
    const dash = window.RaumeStudy.flashcards.dashboard;
    const cards = window.RaumeStudy.flashcards.scheduling.studyableCards().slice(0, 4);
    if (cards.length < 4) return false;
    const saved = cards.map(c => ({ state: c.state, due: c.due }));
    const at = (daysAhead) => { const d = new Date(); d.setDate(d.getDate() + daysAhead); d.setHours(12, 0, 0, 0); return d.toISOString(); };
    try {
      cards[0].state = 2; cards[0].due = at(-3);  // overdue -> Today
      cards[1].state = 2; cards[1].due = at(0);   // due today
      cards[2].state = 2; cards[2].due = at(2);   // two days out
      cards[3].state = 2; cards[3].due = at(30);  // beyond the window
      const f = dash.dueForecast(new Date());
      const chartHtml = (() => { window.RaumeStudy.flashcards.render(); return document.querySelector("#fcPanelOverview .fc-due-chart"); })();
      return f.days.length === 7 && f.days[0].label === "Today" && f.days[0].count === 2 && f.days[2].count === 1 && f.total === 3 && f.later === 1
        && !!chartHtml && chartHtml.querySelectorAll(".fc-due-col").length === 7 && chartHtml.querySelector(".fc-due-col-today") === chartHtml.querySelector(".fc-due-col")
        && /1 more is due after that/.test(chartHtml.parentElement.textContent);
    } finally {
      cards.forEach((c, i) => { c.state = saved[i].state; c.due = saved[i].due; });
      window.RaumeStudy.flashcards.render();
    }
  })());

  fcDashboard();
  console.log("Flashcards: Dashboard with cards but no review history");
  {
    const dashPanel = document.getElementById("fcPanelDashboard"), dash = dashPanel.textContent;
    check("the Dashboard: the table pop-up and Stats, today's words, a ring a table, the streak -- the counts and charts are on Stats", (() => {
      const btn = document.getElementById("fcDashStats"), home = dashPanel.querySelector(".fc-home");
      return !!home && [...home.children].map(e => e.className.split(" ").pop()).filter(x => x !== "fc-trings-seg").join("|") === "fc-home-head|fc-home-today-go|fc-viz-card|fc-home-run"
        && !!btn && btn.closest(".fc-home-head") === home.firstElementChild && btn.classList.contains("fc-plain") && btn.textContent.trim() === "Stats"
        && !dashPanel.querySelector(".fc-home-words, .fc-home-split, .fc-home-month, .fc-dash-stats") && !/Details/.test(dash);
    })());
    check("each ring: the table's icon in its Vocabulary ring, its name, and one grey line", (() => {
      const rings = [...dashPanel.querySelectorAll(".fc-trings .fc-tring")];
      return rings.length > 0 && rings.every(r => r.querySelector(".table-ring[role=img] svg .ring-track") && r.querySelector(".list-tile[data-tile] svg")
        && r.querySelector(".fc-tring-name").textContent && /^(\d+ due today|\d+ of \d+|\d+ new)$/.test(r.querySelector(".fc-tring-sub").textContent));
    })());
    check("with nothing missed today there's no card for it -- no empty card", !dashPanel.querySelector(".fc-dash-today") && !/Missed today/.test(dash));
    check("Continue is the Dashboard's one filled button", document.querySelectorAll("#fcPanelDashboard .fc-btn-primary").length === 1
      && !!document.querySelector("#fcPanelDashboard .fc-home-today #fcStudyNow.fc-btn-primary")
      && document.getElementById("fcStudyNow").textContent === (/^0\b/.test(document.querySelector("#fcPanelDashboard .fc-today-num").textContent) ? "Start" : "Continue"));
    check("today's words: practised of the day's, a segment a word, no guess at the minutes", (() => {
      const card = dashPanel.querySelector(".fc-home-today"), bar = card && card.querySelector("[role=img]");
      const m = bar && /^(\d+) of (\d+) practised today/.exec(bar.getAttribute("aria-label"));
      return !!m && card.querySelector(".fc-today-num").textContent === m[1] + " / " + m[2]
        && (+m[2] > 44 ? bar.matches("svg.fc-bar") : bar.querySelectorAll("i").length === +m[2] && bar.querySelectorAll(".fc-done-seg-left").length === m[2] - m[1])
        && !card.querySelector(".fc-today-note") && !/ min/.test(card.textContent)
        && document.querySelectorAll("#fcPanelDashboard [style]").length === 0;
    })());
    check("...and a tap anywhere on it is Continue", (() => {
      const card = dashPanel.querySelector(".fc-home-today"), btn = document.getElementById("fcStudyNow");
      // Caught on the way down, so no session starts here.
      let hit = false; const h = e => { if (e.target === btn) { hit = true; e.stopPropagation(); } };
      dashPanel.addEventListener("click", h, true);
      card.querySelector(".fc-today-num").click();
      dashPanel.removeEventListener("click", h, true);
      return hit && card.classList.contains("fc-home-today-go");
    })());
    check("the streak in one row: the days, then this week as seven squares", (() => {
      const r = dashPanel.querySelector(".fc-home-run");
      return !!r && /^\d+ days?$/.test(r.querySelector(".fc-viz-title").textContent) && r.querySelectorAll(".fc-home-day .fc-home-sq[aria-label]").length === 7;
    })());
    check("the streak's yesterday is the calendar day before, even just after a clock change (not now minus 24 hours)", (() => {
      const st = window.RaumeStudy.flashcards.store;
      const since = (to, from) => st.dayNumber(st.localDateStr(to)) - st.dayNumber(from);
      return since(new Date(2026, 2, 9, 0, 30), "2026-03-08") === 1
        && since(new Date(2026, 2, 30, 0, 30), "2026-03-29") === 1
        && since(new Date(2026, 0, 1, 12), "2025-12-31") === 1;
    })());
    check("the dashboard is capped, not run to the full sheet -- Practice sits in the one shared column every page uses", (() => {
      const root = allCssRules.find(r => r.selectorText === ":root" && r.style.getPropertyValue("--column-w"));
      const pad = allCssRules.find(r => r.selectorText && r.selectorText.split(",").map(x => x.trim()).includes("#flashcardsPage")
        && /--column-w/.test(r.style.paddingLeft));
      return !!root && parseInt(root.style.getPropertyValue("--column-w"), 10) > 0 && !!pad;
    })());
    document.getElementById("fcDashStats").click();
    const statsText = document.getElementById("fcPanelOverview").textContent;
    const statsPanel = document.getElementById("fcPanelOverview");
    // jsdom does no layout, so this reads the rules that make the grid and
    // checks Stats' own markup sits where they apply.
    check("Stats' grid: figures on one 12-col grid past 620px (four a row); cards pair two to a row once the Stats column (fc-board) is 680px, their figures then six of the twelve each", (() => {
      const inside = (cond, sel) => {
        const block = allCssRules.find(cond);
        const r = block && [...block.cssRules].find(x => x.selectorText && x.selectorText.split(",").map(t => t.trim()).includes(sel));
        return r && r.style;
      };
      const wide = r => r.media && /min-width:\s*620px/.test(r.media.mediaText) && [...r.cssRules].some(x => x.selectorText === ".fc-stats-grid");
      const board = r => r.conditionText && /^fc-board\s*\(min-width:\s*680px\)/.test(r.conditionText);
      const figures = inside(wide, ".fc-stats-grid"), tile = inside(wide, ".fc-stat-tile");
      const pair = inside(board, ".fc-viz-grid"), half = inside(board, ".fc-viz-card:not(.fc-viz-wide) .fc-pz-stats .fc-stat-tile");
      const holder = allCssRules.find(r => r.selectorText === ".fc-dash-progress" && /fc-board\s*\/\s*inline-size/.test(r.style.getPropertyValue("container")));
      const grid = statsPanel.querySelector(".fc-dash-progress > .fc-viz-grid");
      return !!(figures && /repeat\(\s*12\s*,/.test(figures.gridTemplateColumns) && tile && /span 3/.test(tile.gridColumn)
        && pair && /repeat\(\s*2\s*,/.test(pair.gridTemplateColumns) && half && /span 6/.test(half.gridColumn)
        && holder && grid && grid.querySelector(".fc-viz-card")
        // the cards pair by the column, never by the window's 620px
        && !inside(wide, ".fc-viz-grid"));
    })());
    check("Stats names the tables over their word counts", [...statsPanel.querySelectorAll(".fc-dash-head")].map(h => h.textContent).join("|") === "Words · All my tables|Details");
    check("Words: three word counts -- Studied, Mastered, Still to learn -- of one total, Studied + Still to learn making it, each showing its figure and bar; then Meaning, English to romaji, Read as their own group after them", (() => {
      const m = wordMetrics(statsPanel);
      if (m.some(x => !x)) return false;
      const [studied, mastered, left] = m, counts = m.slice(0, 3), skills = m.slice(3);
      const group = xs => xs.every(x => x.el.parentElement === xs[0].el.parentElement) ? xs[0].el.parentElement : null;
      const g1 = group(counts), g2 = group(skills);
      return m.every(x => x.text.includes(x.name) && x.text.includes(x.n + " of " + x.of + (x.of === 1 ? " word" : " words")) && x.n <= x.of)
        && counts.every(x => x.of === studied.of) && studied.n + left.n === studied.of && mastered.n <= studied.n
        && !!g1 && !!g2 && g1 !== g2 && !!(g1.compareDocumentPosition(g2) & 4);
    })());
    check("the streak: days in a row, my longest run, this week as seven squares, the last 30 days", (() => {
      const s = statsPanel.querySelector(".fc-home-streak");
      return !!s && /^\d+$/.test(s.querySelector(".fc-home-num").textContent) && /days? in a row/.test(s.textContent)
        && /Longest run: \d+ days?/.test(s.textContent) && s.querySelectorAll(".fc-home-day").length === 7
        && /\d+ of the last 30 days practised/.test(s.textContent) && !s.querySelector(".fc-viz-title-note");
    })());
    check("words practised each day: this week beside last, one image, a legend carrying both weeks' totals", (() => {
      const c = statsPanel.querySelector(".fc-home-chart");
      return !!c && !!c.querySelector("svg.fc-home-bars[role=img]") && c.querySelectorAll(".fc-home-letters li").length === 7
        && /^Last week \d+\|This week \d+$/.test([...c.querySelectorAll(".fc-home-legend li")].map(l => l.textContent).join("|"));
    })());
    check("the last 30 days: thirty squares in steps, a Fewer / More key on the title's row", (() => {
      const m = statsPanel.querySelector(".fc-home-month");
      return !!m && m.querySelectorAll(".fc-home-grid .fc-home-cell").length === 30 && /^Last 30 days\d+ words?$/.test(m.querySelector(".fc-viz-title").textContent)
        && /Fewer.*More/.test(m.querySelector(".fc-home-month-head > .fc-home-scale").textContent);
    })());
    // What I practised, read with a finished crossword and an ended Quiz round
    // added for one render: the ended round is no day, as for the streak.
    const withRuns = read => {
      const pr = window.RaumeStudy.flashcards.puzzleRuns, realAll = pr.all, at = new Date().toISOString();
      pr.all = () => realAll().concat([{ id: "t1", at, mode: "crossword", n: 5, ms: 1000 }, { id: "t2", at, mode: "quiz", n: 5, ms: 1000, ended: true }]);
      try { fcStats(); return read(document.getElementById("fcPanelOverview")); } finally { pr.all = realAll; fcStats(); }
    };
    check("What I practised: no card while none of the last 30 days was practised", /(^|\D)0 of the last 30 days practised/.test(statsPanel.textContent)
      ? !statsPanel.querySelector(".fc-practice-card") : !!statsPanel.querySelector(".fc-practice-card"));
    check("What I practised: under the last 30 days, each Practice tab's days of the streak's in the tabs' order, a bar each", withRuns(p => {
      const c = p.querySelector(".fc-practice-card");
      const total = +/(\d+) of the last 30 days practised/.exec(p.querySelector(".fc-home-streak").textContent)[1];
      const rows = c ? [...c.querySelectorAll(".fc-kj-row")].map(r => r.textContent) : [];
      const n = name => +/(\d+) of/.exec(rows.find(r => r.indexOf(name) === 0))[1];
      return !!c && p.querySelector(".fc-home-month").nextElementSibling === c && /^What I practised/.test(c.querySelector(".fc-viz-title").textContent)
        && rows.map(r => r.replace(/\d.*$/, "")).join("|") === "Flashcards|Kana|Puzzles|Games|Quiz"
        && rows.every(r => { const m = /(\d+) of (\d+) days?$/.exec(r); return m && +m[2] === total && +m[1] <= total; })
        && n("Puzzles") >= 1 && n("Quiz") === 0 && c.querySelectorAll("svg.fc-bar[role=img]").length === 5
        && /Not played in 30 days: .*Word search/.test(c.textContent) && !/Not played[^.]*Crossword/.test(c.textContent);
    }));
    check("a removed game's marker, or a reset's, is no day practised and no game played, where a finished game is one", (() => {
      const pr = window.RaumeStudy.flashcards.puzzleRuns, realAll = pr.all;
      // Two past days: one with nothing on it, one a Quiz round was played.
      const [at, quizAt] = [9, 10].map(n => new Date(Date.now() - n * 86400000).toISOString());
      const quiz = { id: "m0", at: quizAt, mode: "quiz", n: 5, ms: 1000 };
      const seen = extra => {
        pr.all = () => realAll().concat([quiz], extra);
        fcStats();
        const p = document.getElementById("fcPanelOverview"), c = p.querySelector(".fc-practice-card");
        return { days: +/(\d+) of the last 30 days practised/.exec(p.textContent)[1], card: c ? c.textContent : "" };
      };
      try {
        const none = seen([]);
        const marked = seen([at, quizAt].flatMap((day, i) => [{ id: "r" + i, at: day, mode: "removed", n: 0, ms: 0, removes: "gone" }, { id: "s" + i, at: day, mode: "crossword", n: 0, ms: 0, reset: true }]));
        const played = seen([{ id: "m3", at, mode: "crossword", n: 5, ms: 1000 }]);
        return marked.days === none.days && marked.card === none.card && played.days === none.days + 1;
      } finally { pr.all = realAll; fcStats(); }
    })());
    check("the Stats row pushes the Stats screen, its ‹ reading Practice", window.RaumeStudy.flashcards.getActiveTab() === "overview"
      && document.querySelector("#flashcardsPage .fc-titlebar-pushed h1").textContent === "Stats" && /Practice/.test(document.getElementById("fcBack").textContent)
      && document.querySelectorAll("#fcPanelOverview [style]").length === 0);
    check("a zero-review week shows no Reviews last 7 days card, not a bare axis", !/Reviews last 7 days/.test(statsText));
    check("Retention's pending value is a grey \"--\", as iOS shows a missing figure", (() => {
      const tile = [...document.querySelectorAll("#fcPanelOverview .fc-stat-tile")]
        .find(t => /^Retention/.test(t.querySelector(".fc-stat-label").textContent));
      const val = tile && tile.querySelector(".fc-stat-value").textContent;
      return tile && tile.classList.contains("fc-stat-tile-pending") && val === "--";
    })());
    check("the Stats screen's stat row keeps three plain tiles, no streak among them", (() => {
      const tiles = [...document.querySelectorAll("#fcPanelOverview .fc-dash-stats .fc-stat-tile")];
      return tiles.length === 3 && !tiles.some(t => /Day streak/.test(t.textContent)) && !tiles.some(t => t.classList.contains("fc-stat-attention"));
    })());
    document.getElementById("fcBack").click();
    check("Back returns to the Dashboard", window.RaumeStudy.flashcards.getActiveTab() === "dashboard" && !!document.getElementById("fcDashStats"));
  }

  console.log("Flashcards: the Dashboard's tables");
  {
    const fcNs = window.RaumeStudy.flashcards, sched = fcNs.scheduling, st = fcNs.store;
    // Two tables sharing a word: the same word (reading and writing) in both.
    const idx = fcNs.vocabIndex.getVocabIndex(), byKey = {};
    const plainWord = e => !e.kanji && !/[?!。？！]/.test(e.jpPlain || "") && !/\s/.test(e.jpPlain || "");
    Object.keys(idx).forEach(id => { const e = idx[id]; if (plainWord(e)) (byKey[e.wordKey] = byKey[e.wordKey] || []).push(id); });
    // The shipped tables repeat no word (my class tables do): make one, a
    // second table's word read as the first's -- a class table's copy.
    const firstIn = t => Object.keys(idx).find(id => String(idx[id].tableId) === t && plainWord(idx[id]));
    const tids = [...new Set(Object.keys(idx).map(id => String(idx[id].tableId)))];
    const pair = [firstIn(tids[1]), firstIn(tids[2])];
    const twinKey = idx[pair[1]].wordKey;
    delete byKey[twinKey];
    idx[pair[1]].wordKey = idx[pair[0]].wordKey;
    byKey[idx[pair[0]].wordKey] = pair.slice();
    const tA = String(idx[pair[0]].tableId), tB = String(idx[pair[1]].tableId);
    const othersOf = (t, n) => Object.keys(idx).filter(id => String(idx[id].tableId) === t && plainWord(idx[id]) && byKey[idx[id].wordKey].length === 1).slice(0, n);
    await fcNs.dataOps.addVocabs(pair.concat(othersOf(tA, 2), othersOf(tB, 2), ["v0001", "v0708"]));
    fcNs.render();
    await flush();
    // Stats' word counts, for the tables the Dashboard's pop-up chose.
    const onStats = read => { fcStats(); const v = read(document.getElementById("fcPanelOverview")); fcDashboard(); return v; };
    const total = () => onStats(p => wordMetrics(p)[0].of);
    const wordsHead = () => onStats(p => p.querySelector(".fc-dash-head").textContent);
    const ringTables = () => [...document.querySelectorAll("#fcPanelDashboard [data-ring-table]")].map(r => r.dataset.ringTable);
    const sentences = new Set(window.RaumeStudy.data.vocabularyTables.filter(t => t.tableClass === "vocab-sentences").map(t => String(t.id)));
    const counted = e => !e.kanji && !sentences.has(String(e.tableId));
    const keysIn = scope => {
      const test = sched.scopeTest(scope), keys = {};
      sched.studyableCards().forEach(c => { const e = idx[c.vocabId]; if (test(e) && counted(e)) keys[e.wordKey] = true; });
      return keys;
    };
    const openSheet = () => { document.getElementById("fcDashTables").click(); return document.querySelector(".tpick"); };
    const tick = id => document.querySelector('.tpick .tpick-row[data-id="' + id + '"]').click();
    const done = async () => { document.querySelector(".tpick .tpick-done").click(); await flush(); };
    check("the pop-up reads All tables, Stats' words All my tables", st.dashTables().length === 0
      && /All tables/.test(document.getElementById("fcDashTables").textContent)
      && wordsHead() === "Words · All my tables");
    let sheet = openSheet();
    check("it opens the table sheet: All tables ticked on top, a row per table with cards, Done", !!sheet && !!sheet.querySelector(".tpick-done")
      && sheet.querySelector('.tpick-row[data-id=""]').getAttribute("aria-pressed") === "true"
      && sched.studyTables().every(t => !!sheet.querySelector('.tpick-row[data-id="' + t.id + '"]')));
    tick(tA);
    await done();
    const nameA = window.RaumeStudy.tableCustom.nameOf(tA) || idx[pair[0]].tableTitle;
    const queue = sched.buildQueue(new Date()), cards = st.getCache().cards;
    check("one table: kept, named on the pop-up and over Stats' words, its ring alone, Continue studies it alone", st.dashTables().join() === tA
      && document.getElementById("fcDashTables").textContent.indexOf(nameA) !== -1
      && wordsHead() === "Words · " + nameA && ringTables().join() === tA
      && queue.length > 0 && queue.every(id => String(idx[cards[id].vocabId].tableId) === tA));
    const nA = total();
    check("...and the word counts are that table's words", nA === Object.keys(keysIn([tA])).length);
    sheet = openSheet(); tick(tB); await done();
    const nB = Object.keys(keysIn([tB])).length;
    check("two tables sharing a word count it once", st.dashTables().length === 2 && total() === nA + nB - 1
      && ringTables().sort().join() === [tA, tB].map(String).sort().join()
      && /2 tables/.test(document.getElementById("fcDashTables").textContent));
    check("a table I share a word with marks it mastered in both, studied or not", (() => {
      const ids = st.getCache().proven.ids, was = JSON.stringify(ids);
      try {
        ids.share1 = ids.share2 = true;
        const m = sched.masteredVocab([{ id: "share1", vocabId: pair[0], direction: "jp-en", active: true, state: 2, stability: 30 },
          { id: "share2", vocabId: pair[0], direction: "en-ro", active: true, state: 2, stability: 30 }]);
        return m[pair[0]] === true && m[pair[1]] === true;
      } finally { st.getCache().proven.ids = JSON.parse(was); }
    })());
    check("mastered needs English to romaji held whether it's switched on or off; other card types change nothing", (() => {
      const c = st.getCache(), dirs = c.settings.enabled_directions, was = dirs["en-ro"], idsWas = JSON.stringify(c.proven.ids);
      const card = (d, s) => ({ id: "m-" + d + s, vocabId: pair[0], direction: d, active: true, state: s ? 2 : 0, stability: s || 0 });
      const young = [card("jp-en", 30), card("en-ro", 0)], both = [card("jp-en", 30), card("en-ro", 25)];
      young.concat(both).forEach(x => { c.proven.ids[x.id] = true; });
      try {
        dirs["en-ro"] = true;
        const on = [!sched.masteredVocab(young)[pair[0]], sched.masteredVocab(both)[pair[0]] === true,
          sched.masteredVocab(both.concat([card("jp-ro", 0), card("ro-en", 0)]))[pair[0]] === true];
        dirs["en-ro"] = false;
        return on.every(Boolean) && !sched.masteredVocab(young)[pair[0]] && sched.masteredVocab(both)[pair[0]] === true;
      } finally { dirs["en-ro"] = was; c.proven.ids = JSON.parse(idsWas); }
    })());
    sheet = openSheet(); tick(tA); tick(tB); await done();
    check("unticking the last is All again, and All counts the shared word once too", st.dashTables().length === 0
      && total() === Object.keys(keysIn([])).length
      && total() < new Set(sched.studyableCards().filter(c => counted(idx[c.vocabId])).map(c => c.vocabId)).size);
    sheet = openSheet();
    sched.studyTables().forEach(t => tick(t.id));
    await done();
    check("ticking every table is All", st.dashTables().length === 0);
    st.setDashTables(["no-such-table"]);
    check("a table with nothing in study drops out, and with none left it's every table", sched.studyScope().length === 0);
    st.setDashTables([]);
    await fcNs.dataOps.addVocabs(["v1406"]); // すごい, an N4 word beside the N5 counters
    fcNs.render();
    await flush();
    sheet = openSheet();
    check("the sheet offers each JLPT level my cards span, under JLPT level", !!sheet.querySelector('.tpick-row[data-id="jlpt:4"]')
      && !!sheet.querySelector('.tpick-row[data-id="jlpt:5"]') && [...sheet.querySelectorAll(".tpick-cat")].some(h => h.textContent === "JLPT level"));
    tick("jlpt:4"); await done();
    const lvQueue = sched.buildQueue(new Date()), lvCards = st.getCache().cards;
    check("...and N4 words builds Continue from N4 words alone", sched.studyScope().join() === "jlpt:4"
      && /N4 words/.test(document.getElementById("fcDashTables").textContent)
      && lvQueue.length > 0 && lvQueue.every(id => idx[lvCards[id].vocabId].jlpt === 4));
    check("...and each ring holds its table's N4 words, not the whole table", (() => {
      const rings = [...document.querySelectorAll("#fcPanelDashboard [data-ring-table]")];
      return rings.length > 0 && rings.every(r => +/of (\d+) known/.exec(r.querySelector(".table-ring").getAttribute("aria-label"))[1]
        === Object.values(idx).filter(e => String(e.tableId) === r.dataset.ringTable && e.jlpt === 4).length);
    })());
    {
      // Several picked read as what they are: "2 JLPT levels", "1 table, 1 JLPT level".
      const label = () => document.getElementById("fcDashTables").textContent;
      st.setDashTables(["jlpt:5", "jlpt:4"]); fcNs.render();
      const levels = label();
      st.setDashTables([tA, "jlpt:4"]); fcNs.render();
      const mixed = label();
      // A level whose words sit in one table and a class table's copy of them:
      // each table gets its ring, the copies' too.
      const was = [idx[pair[0]].jlpt, idx[pair[1]].jlpt];
      idx[pair[0]].jlpt = idx[pair[1]].jlpt = 3;
      st.setDashTables(["jlpt:3"]); fcNs.render();
      const rings = ringTables();
      idx[pair[0]].jlpt = was[0]; idx[pair[1]].jlpt = was[1];
      st.setDashTables(["jlpt:4"]); fcNs.render();
      check("the pop-up names several picks by kind (2 JLPT levels; 1 table, 1 JLPT level), and a table holding only a level's copies gets its ring",
        /2 JLPT levels/.test(levels) && /1 table, 1 JLPT level/.test(mixed) && rings.includes(tA) && rings.includes(tB),
        [levels, mixed, rings.join()].join(" | "));
    }
    check("the streak counts every table, and says so while tables are chosen", onStats(p => /Counts every table/.test(p.querySelector(".fc-home-streak").textContent)));
    check("...and so does What I practised", (() => {
      const pr = fcNs.puzzleRuns, realAll = pr.all;
      pr.all = () => realAll().concat([{ id: "t1", at: new Date().toISOString(), mode: "crossword", n: 5, ms: 1000 }]);
      try { return onStats(p => /Counts every table/.test(p.querySelector(".fc-practice-card .fc-viz-title").textContent)); } finally { pr.all = realAll; }
    })());
    st.setDashTables([]);
    {
      // A class table's lessons: two of tA's studied words in lessons 1 and 2.
      const tAt = window.RaumeStudy.data.vocabularyTables.find(t => String(t.id) === tA);
      const inStudy = new Set(sched.studyableCards().map(c => c.vocabId));
      const [r1, r2] = tAt.rows.filter(r => inStudy.has(r.id));
      r1.lessons = [1]; r2.lessons = [2];
      fcNs.render(); await flush();
      sheet = openSheet();
      check("the sheet lists a class table's lessons under Lessons", !!sheet.querySelector('.tpick-row[data-id="lesson:' + tA + ':1"]')
        && !!sheet.querySelector('.tpick-row[data-id="lesson:' + tA + ':2"]') && [...sheet.querySelectorAll(".tpick-cat")].some(h => h.textContent === "Lessons"));
      tick(tA); tick("lesson:" + tA + ":1");
      check("...ticking a lesson unticks its whole table", sheet.querySelector('.tpick-row[data-id="' + tA + '"]').getAttribute("aria-pressed") === "false");
      await done();
      const lq = sched.buildQueue(new Date()), lc = st.getCache().cards;
      check("...and one lesson picked: named on the pop-up, its ring alone, Continue studies its words alone", st.dashTables().join() === "lesson:" + tA + ":1"
        && /Lesson 1/.test(document.getElementById("fcDashTables").textContent)
        && [...document.querySelectorAll("#fcPanelDashboard [data-ring-lesson]")].map(r => r.dataset.ringLesson).join() === "1"
        && lq.length > 0 && lq.every(id => lc[id].vocabId === r1.id));
      sheet = openSheet(); tick("lesson:" + tA + ":2"); await done();
      check("...two lessons read as one name", /Lessons 1, 2/.test(document.getElementById("fcDashTables").textContent));
      delete r1.lessons; delete r2.lessons;
      st.setDashTables([]);
    }
    window.localStorage.setItem("raume-flashcards-study-from", "jlpt:5,4");
    window.localStorage.removeItem("raume-dashboard-tables");
    check("an older Study from pick moves across once", st.dashTables().join() === "jlpt:5,jlpt:4" && window.localStorage.getItem("raume-flashcards-study-from") === null);
    st.setDashTables([]);
    {
      // One word in two tables shares one schedule.
      const cs = st.getCache().cards, jp = v => Object.values(cs).find(c => c.vocabId === v && c.direction === "jp-en");
      const a = jp(pair[0]), b = jp(pair[1]), keep = [Object.assign({}, a), Object.assign({}, b)], firstFlag = st.getCache().twinsLinedUp;
      check("a shared word is dealt once per direction, whichever table it's in", (() => {
        const mine = sched.scopedCards().filter(c => pair.includes(c.vocabId));
        return mine.length > 0 && new Set(mine.map(c => c.direction)).size === mine.length && mine.every(c => c.vocabId === mine[0].vocabId);
      })());
      const reviewed = sched.applyRating(sched.getScheduler(st.getCache().settings), sched.fsrsRowFields(a), new Date(), "Good");
      Object.assign(a, reviewed.card);
      const mirrored = sched.mirrorTwins(a);
      check("reviewing it in one table gives its copy in the other the same schedule, its own review count kept", mirrored.length === 1 && mirrored[0] === b
        && b.due === a.due && b.stability === a.stability && b.state === a.state && b.last_review === a.last_review && b.reps === keep[1].reps);
      const t0 = Date.now();
      Object.assign(a, { state: 2, stability: 40, due: new Date(t0 + 40 * 864e5).toISOString(), last_review: new Date(t0 - 5 * 864e5).toISOString() });
      Object.assign(b, { state: 1, stability: 1, due: new Date(t0).toISOString(), last_review: new Date(t0 - 864e5).toISOString() });
      st.getCache().twinsLinedUp = false;
      sched.lineUpTwins();
      check("copies studied apart line up once on the stronger one, not the newer", b.stability === 40 && b.state === 2 && st.getCache().twinsLinedUp === true);
      const fc7 = window.RaumeStudy.flashcards.dashboard.dueForecast(new Date()), tally = sched.computeStats(new Date());
      check("Due next 7 days counts a word in two tables once, as Card progress does", fc7.total + fc7.later === tally.learningCount + tally.reviewCount && fc7.total + fc7.later < sched.studyableCards().filter(c => c.state !== 0).length);
      Object.assign(b, { state: 3, stability: 2, lapses: 1, last_review: new Date(t0).toISOString() });
      sched.lineUpTwins();
      check("...after that on the copy reviewed last (a miss on another device reaches both)", a.state === 3 && a.stability === 2 && a.lapses === 1);
      Object.assign(a, keep[0]); Object.assign(b, keep[1]);
      st.getCache().twinsLinedUp = firstFlag;
      st.saveCache();
    }
    idx[pair[1]].wordKey = twinKey;
    fcNs.render();
    await flush();
  }

  console.log("Flashcards: review session bookends");
  // A new word only offers its Japanese -> English card at first, so make
  // sure the session holds more than one card to advance through.
  await window.RaumeStudy.flashcards.dataOps.addVocabs(["v0820", "v0821"]);
  window.RaumeStudy.flashcards.render();
  await flush();
  console.log("Flashcards: updating itself");
  // A real reload would reparse the page under the test: record it instead
  // (kept for the rest of the run, since an update may still be waiting).
  const appUpdate = window.RaumeStudy.appUpdate;
  const reloads = [];
  appUpdate.reload = () => reloads.push(1);
  const comeBack = () => document.dispatchEvent(new window.Event("visibilitychange"));
  const deploy = () => window.__sw.fire("controllerchange");
  {
    const before = window.__sw.updates;
    comeBack();
    check("coming back to the app asks for a newer version", window.__sw.updates === before + 1);
    check("the Dashboard is at rest", appUpdate.atRest());
    deploy();
    check("a new version taking over right after coming back reloads the page at rest", reloads.length === 1);
    const field = document.createElement("input");
    document.getElementById("fcPanelDashboard").appendChild(field);
    field.focus();
    comeBack();
    deploy();
    check("...but not while a field is focused: it waits", reloads.length === 1 && !appUpdate.atRest());
    field.blur();
    field.remove();
    comeBack();
    check("...and reloads on the next return, at rest again", reloads.length === 2);
    const search = document.getElementById("tableSearch");
    search.value = "tea";
    check("a search left typed, even on another page, is not at rest (a reload would drop it)", !appUpdate.atRest());
    search.value = "";
    const sheet = document.getElementById("kanjiSheet");
    sheet.hidden = false;
    sheet.getClientRects = () => [{}];
    check("an open sheet is not at rest", !appUpdate.atRest());
    sheet.hidden = true;
    delete sheet.getClientRects;
    check("a closed one is", appUpdate.atRest());
  }
  document.getElementById("fcStudyNow").click();
  check("Study now opens a review card", !!document.querySelector(".fc-review-card"));
  comeBack();
  deploy();
  check("a new version never reloads mid-review", reloads.length === 2 && !appUpdate.atRest());
  check("the review is a focus mode: one toolbar row (‹ Review, the count, ⋯ with End session and Help), no direction label", (() => {
    const bar = document.querySelector("#fcPanelDashboard > .fc-study-bar");
    const items = bar ? [...bar.querySelectorAll(".fc-xw-menu-item:not([hidden])")].map(b => b.textContent.trim()) : [];
    return !!bar && bar.querySelector(".fc-xw-title-text").textContent === "Review"
      && /^\d+ \/ \d+$/.test(bar.querySelector(".fc-review-progress").textContent)
      && items.join("|") === "End session|Help" && !document.querySelector(".fc-review-meta");
  })());
  await (async () => {
    const count = document.querySelector("#fcPanelDashboard .fc-review-progress").textContent;
    document.querySelector('#fcPanelDashboard .fc-study-bar [data-study="help"]').click();
    const onHelp = document.body.dataset.activePage === "help" && !document.querySelector('[data-help-screen="reviewing"]').hidden;
    document.querySelector("#helpPage .help-back").click();
    const backLabel = document.querySelector("#helpPage > .utility-back").textContent;
    document.querySelector("#helpPage > .utility-back").click();
    await new Promise(r => setTimeout(r, 50));
    const back = document.querySelector("#fcPanelDashboard .fc-review-progress");
    check("⋯ › Help opens raume's one Help at Reviewing mid-review, and its ‹ Practice comes back to the same card",
      onHelp && backLabel === "Practice" && document.body.dataset.activePage === "flashcards" && !!back && back.textContent === count);
  })();
  {
    // Settings › Time per card: off by default (no line), on it hangs a
    // line under the toolbar, and running out reveals the card as a miss
    // with Again picked. The clock is shortened here, not waited out.
    const fc = window.RaumeStudy.flashcards, sh = window.RaumeStudy.shared, timer = () => document.querySelector("#fcPanelDashboard .fc-study-bar > .fc-card-timer");
    check("Time per card is off by default: the toolbar's timer line stays hidden", fc.store.cardSeconds() === 0 && !!timer() && timer().hidden);
    const realStart = sh.cardTimer.start;
    let asked = 0, expired;
    const ranOut = new Promise(r => { expired = r; });
    sh.cardTimer.start = (host, key, ms, done) => { asked = ms; return realStart(host, key, ms ? 300 : 0, () => { done(); expired(); }); };
    fc.store.setCardSeconds(15);
    try {
      fc.render();
      const shown = !timer().hidden;
      document.getElementById("fcAnswerInput").value = "zz";
      // Wait for the shortened clock to run out, not a guessed time; 3s is
      // only a ceiling, so a timer that never ends fails rather than hangs.
      await Promise.race([ranOut, new Promise(r => setTimeout(r, 3000))]);
      const typed = document.querySelector("#fcPanelDashboard .fc-stage-typed");
      check("Time per card runs a line under the toolbar, and running out shows the answer as a miss, Again picked, what I typed kept", shown
        && (asked === 15000 || asked === 45000) && timer().hidden
        && !!typed && /^Time’s up · You wrote/.test(typed.textContent.trim())
        && !!document.querySelector('#fcPanelDashboard .fc-rating-pick[data-rating="again"]')
        && document.querySelectorAll('#fcPanelDashboard .fc-rating-pick').length === 1);
    } finally {
      sh.cardTimer.start = realStart;
      fc.store.setCardSeconds(0);
      sh.cardTimer.stop();
      const ses = fc.dashboard.getSession();
      Object.assign(ses, { checked: false, correct: null, timedOut: false, userAnswer: "", hint: "", write: null });
      fc.render();
    }
  }
  check("a session's card starts at the top: the panel keeps its height but centres nothing, the wrap-up included", (() => {
    // Stylesheet rules (jsdom has no layout), media queries included.
    const flat = [];
    const walk = list => { for (const r of list) { flat.push(r); if (r.cssRules) walk(r.cssRules); } };
    for (const ss of document.styleSheets) { try { walk(ss.cssRules); } catch (e) { /* cross-origin */ } }
    const rules = flat.filter(r => r.selectorText && r.selectorText.startsWith(".fc-tabpanel") && /:has\(> \.fc-(review-card|session-done)\)/.test(r.selectorText));
    return rules.some(r => /vh/.test(r.style.minHeight)) && rules.every(r => r.style.justifyContent !== "center");
  })());
  const answerInput = document.getElementById("fcAnswerInput");
  check("the answer field is named with its prompt for a screen reader", (() => {
    const al = answerInput.getAttribute("aria-label") || "";
    // The prompt's text without its furigana (<rt>) or speaker -- the label
    // names the word itself.
    const promptEl = document.querySelector(".fc-prompt");
    const bare = promptEl ? promptEl.cloneNode(true) : null;
    if (bare) bare.querySelectorAll("rt, rp, .jp-speak-btn, .fc-prompt-note").forEach(n => n.remove());
    const promptText = (bare && bare.textContent) || "x";
    return /^(Type the English meaning|Type the romaji reading): /.test(al) && al.indexOf(promptText.trim()) !== -1;
  })());
  answerInput.value = "definitely-not-right";
  check("Enter on a focused ‹ Review, or while an IME composes, doesn't check the card", (() => {
    document.querySelector("#fcPanelDashboard .fc-study-bar .fc-xw-title").focus();
    const k1 = new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    document.dispatchEvent(k1);
    answerInput.focus();
    const k2 = new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, isComposing: true });
    document.dispatchEvent(k2);
    return !k1.defaultPrevented && !k2.defaultPrevented && document.querySelectorAll(".fc-rating-btn").length === 0;
  })());
  answerInput.focus();
  // Enter from the focused field must check -- it's wired explicitly, not left
  // to the form's implicit submission (which some browsers won't fire here).
  document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  check("pressing Enter in the answer field checks and reveals the four rating buttons", document.querySelectorAll(".fc-rating-btn").length === 4);
  check("Return still held down doesn't rate the card it has just checked", (() => {
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, repeat: true }));
    return document.querySelectorAll(".fc-rating-btn").length === 4 && document.getElementById("fcAnswerInput") === answerInput;
  })());
  check("checking updates the card in place -- same <input> node, focus kept (a phone keyboard stays up)", () =>
    document.getElementById("fcAnswerInput") === answerInput
    && document.activeElement === answerInput
    && answerInput.classList.contains("fc-answer-locked"));
  check("the answer line ends in a labelled Check arrow that submits the field's form", () => {
    const b = document.querySelector("#fcAnswerForm .fc-check-btn");
    return !!b && b.type === "submit" && b.getAttribute("aria-label") === "Check answer";
  });
  check("the result drops into an aria-live region, so it's announced without moving focus off the field", () => {
    const dyn = document.querySelector(".fc-review-dynamic");
    return !!dyn && dyn.getAttribute("aria-live") === "polite" && dyn.contains(document.querySelector(".fc-review-verdict"));
  });
  check("the checked result is focusable and announces the outcome plus the answer", (() => {
    const res = document.querySelector(".fc-review-verdict");
    const al = res && res.getAttribute("aria-label") || "";
    return !!res && res.getAttribute("tabindex") === "-1"
      && /^(Correct|Almost|Not quite)\./.test(al) && /Answer: .+\.$/.test(al);
  })());
  check("the reveal doesn't repeat the prompt -- the original above is still there", (() => {
    return document.querySelectorAll(".fc-review-card .fc-prompt-small").length === 0
      && document.querySelectorAll(".fc-review-card .fc-prompt").length === 1;
  })());
  check("the reveal puts the word in one grey well, never repeating the prompt -- Japanese -> English: the English answer, the romaji under the prompt on a tap; Japanese -> Romaji: the romaji and its meaning; a romaji or English prompt: the Japanese with furigana, the English only under a romaji prompt, the romaji on a tap under an English one", (() => {
    const direction = ((document.querySelector(".fc-review-card") || {}).dataset || {}).direction || "";
    const well = document.querySelector(".fc-stage .fc-answer-well");
    if (!well || !well.textContent.trim()) return false;
    const prompt = document.querySelector(".fc-prompt").textContent.trim();
    if (direction === "jp-en") {
      const readingEl = document.querySelector(".fc-prompt-reading");
      const promptEl = document.querySelector(".fc-prompt");
      if (!well.querySelector(".fc-stage-expected") || well.querySelector(".fc-stage-meaning")) return false;
      if (promptEl.getAttribute("role") !== "button") return readingEl.hidden || !!readingEl.textContent.trim();
      if (!readingEl.hidden || !readingEl.textContent.trim()) return false;
      promptEl.click();
      const shown = !readingEl.hidden && promptEl.getAttribute("aria-expanded") === "true";
      promptEl.click();
      return shown && readingEl.hidden;
    }
    if (direction === "jp-ro" || direction === "jp-vf" || direction === "jp-vn") {
      return !!well.querySelector(".fc-stage-expected") && !!well.querySelector(".fc-stage-meaning");
    }
    const jp = well.querySelector('.fc-answer-jp[lang="ja"]');
    if (!jp || (/[\u4e00-\u9faf]/.test(jp.textContent) && !jp.querySelector("ruby rt"))) return false;
    const english = well.querySelector(".fc-stage-meaning");
    if (direction === "ro-en") return !!english && !!english.textContent.trim();
    if (english || well.textContent.includes(prompt)) return false;
    const ro = well.querySelector(".fc-answer-romaji");
    if (!ro) return true;
    if (!ro.hidden) return false;
    jp.click();
    const opened = !ro.hidden && jp.getAttribute("aria-expanded") === "true";
    jp.click();
    return opened && ro.hidden;
  })());
  check("every long vowel can be typed doubled (aa ii uu ee oo, or ou) for its macron, and a wrong answer's letter marks treat them as the same sound", (() => {
    const vi = window.RaumeStudy.flashcards.vocabIndex;
    const cook = Object.values(vi.getVocabIndex()).find(e => e.romajiDisplay === "ryōri suru / ryōri shimasu");
    const fake = { romajiUsable: true, romajiAnswers: ["kādo", "ōkii", "sūji", "onēsan", "okāsan"].map(r => vi.normalizeAnswer(r, true)) };
    const accepted = ["kaado", "ookii", "suuji", "oneesan", "okaasan", "oukii"].every(t => fake.romajiAnswers.indexOf(vi.normalizeAnswer(t, true)) !== -1);
    const cmp = vi.answerCompareHtml(cook, "en-ro", "ryoori shimasi");
    return accepted && cmp.near && (cmp.youHtml.match(/<mark/g) || []).length === 1 && /<mark[^>]*>i<\/mark>$/.test(cmp.youHtml);
  })());
  check("a noun + suru verb accepts the optional を typed in (ryoori o shimasu / wo suru), and a plain verb doesn't take a stray o", (() => {
    const vi = window.RaumeStudy.flashcards.vocabIndex;
    const entries = Object.values(vi.getVocabIndex());
    const cook = entries.find(e => e.romajiDisplay === "ryōri suru / ryōri shimasu");
    const plain = entries.find(e => /^\S+ \/ \S+$/.test(e.romajiDisplay || "") && e.romajiUsable);
    return !!cook && !!plain
      && vi.checkAnswer(cook, "en-ro", "ryoori o shimasu") && vi.checkAnswer(cook, "en-ro", "ryōri wo suru")
      && vi.checkAnswer(cook, "en-ro", "ryouri shimasu")
      && !vi.checkAnswer(plain, "en-ro", "o " + plain.romajiDisplay.split(" / ")[0]);
  })());
  check("an English accent doesn't matter (cafe answers 喫茶店's café), but a romaji macron still does", (() => {
    const vi = window.RaumeStudy.flashcards.vocabIndex, idx = vi.getVocabIndex();
    const cafe = idx.v0809, granny = Object.values(idx).find(e => e.romajiDisplay === "obāsan");
    return !!cafe && vi.checkAnswer(cafe, "jp-en", "cafe") && vi.checkAnswer(cafe, "jp-en", "café")
      && (!granny || !vi.checkAnswer(granny, "jp-ro", "obasan"));
  })());
  check("an American word or spelling answers its British meaning, and a row's accept list counts; neither answers another word, and only the British shows", (() => {
    const vi = window.RaumeStudy.flashcards.vocabIndex, all = Object.values(vi.getVocabIndex());
    const right = { "film": "movie", "lift": "elevator", "autumn": "fall", "trousers": "pants", "rubbish": "garbage", "cinema": "movie theater",
      "petrol station": "gas station", "petrol": "gas", "football": "soccer", "to apologise": "apologize", "to remember, to memorise": "to memorize",
      "jewellery, accessory": "jewelry", "to line up, to queue": "wait in line", "(my) mother": "mom", "summer holidays": "summer vacation",
      "Where's the toilet?": "Where's the bathroom?", "primary school pupil": "elementary school student",
      "big": "large", "thick": "fat", "to meet": "to see", "to begin": "start", "difficult": "hard", "to take": "to bathe", "over there": "over there", "underwear": "pants",
      "to be visible, to look like": "can see", "to visit, to ask": "to hear", "Thanks. That was a big help!": "Thanks. You saved me!" };
    const wrong = { "to raise, to lift": "elevator", "trousers": "underpants", "gas": "gasoline", "hard": "difficult", "small": "large",
      "to go up, to rise": "fall", "student": "pupil", "to open": "start", "four, 4": "for", "beside, near": "noodles", "soba": "near",
      "The library is on the third floor of this building.": "The library is on the second floor of this building." };
    const failed = [[right, true], [wrong, false]].flatMap(([cases, want]) => Object.entries(cases).filter(([shown, typed]) => {
      const cards = all.filter(e => e.englishDisplay === shown);
      return !cards.length || (want ? !cards.some(e => vi.checkAnswer(e, "jp-en", typed)) : cards.some(e => vi.checkAnswer(e, "jp-en", typed)));
    }).map(([shown, typed]) => shown + " / " + typed));
    // A hidden meaning never makes another word "mean this too": かたい on difficult is wrong, not asked again.
    const katai = all.find(e => e.englishDisplay === "hard" && e.romajiUsable), muzu = all.find(e => e.englishDisplay === "difficult" && e.romajiUsable);
    if (!katai || !muzu || vi.otherWordHint(muzu, "en-ro", katai.romajiAnswers[0])) failed.push("otherWordHint: katai on difficult");
    if (failed.length) console.log("  wrong verdict: " + failed.join("; "));
    return !failed.length && all.every(e => !/\b(movie|elevator|apartment)\b/.test(e.englishDisplay));
  })());
  check("another standard reading counts when I type the reading (asu on 明日), in romaji or kana, for that word alone and never where the sound is given", (() => {
    const fc = window.RaumeStudy.flashcards, vi = fc.vocabIndex, idx = vi.getVocabIndex(), all = Object.values(idx);
    const rows = window.RaumeStudy.data.vocabularyTables.flatMap(t => t.rows).filter(r => r.alsoRead);
    const failed = [];
    rows.forEach(r => r.alsoRead.forEach(kana => {
      const e = idx[r.id], ro = window.RaumeStudy.kanaRomaji.toRomaji(kana);
      if (!["en-ro", "jk-ro"].every(d => vi.checkAnswer(e, d, ro) && vi.checkAnswer(e, d, e.romajiDisplay))) failed.push(r.id + " refuses " + ro);
      if (vi.checkAnswer(e, "jp-ro", ro) || vi.checkAnswer(e, "au-ro", ro)) failed.push(r.id + " takes " + ro + " where it's shown or heard");
      fc.store.setAnswerInKana(true);
      try { if (!vi.checkAnswer(e, "en-ro", kana)) failed.push(r.id + " refuses " + kana); } finally { fc.store.setAnswerInKana(false); }
      all.forEach(o => { if (o.jpPlain !== e.jpPlain && vi.checkAnswer(o, "en-ro", ro)) failed.push(o.vocabId + " takes " + ro); });
    }));
    if (failed.length) console.log("  wrong verdict: " + failed.join("; "));
    return rows.length >= 20 && !failed.length && !vi.checkAnswer(idx.v0608, "en-ro", "kyō") && !vi.checkAnswer(idx.v1698, "en-ro", "shichinin");
  })());
  check("a date answers as a day or a length of time (2nd, the second day, two days), never another date's", (() => {
    const vi = window.RaumeStudy.flashcards.vocabIndex, idx = vi.getVocabIndex(), says = (id, a) => vi.checkAnswer(idx[id], "jp-en", a);
    return ["2nd", "the second day", "two days", "2 days"].every(a => says("v0574", a)) && ["21st", "twenty-one days", "21 days"].every(a => says("v0593", a))
      && !says("v0574", "three days") && !says("v0593", "twenty days") && !says("v0583", "one day");
  })());
  check("a number counts spelled out or in digits (eleven / 11 on 十一, a thousand / 1,000 on 千, ten thousand / 10000 on 万), and this one still answers this one", (() => {
    const vi = window.RaumeStudy.flashcards.vocabIndex, idx = vi.getVocabIndex();
    const all = Object.values(idx), kore = all.find(e => /\bthis one\b/.test(e.english || ""));
    return !!idx.v0173 && vi.checkAnswer(idx.v0173, "jp-en", "eleven") && vi.checkAnswer(idx.v0173, "jp-en", "11")
      && vi.checkAnswer(idx.v0199, "jp-en", "a thousand") && vi.checkAnswer(idx.v0199, "jp-en", "one thousand") && vi.checkAnswer(idx.v0199, "jp-en", "1,000")
      && vi.checkAnswer(idx.v0923, "jp-en", "10000") && vi.checkAnswer(idx.v0923, "jp-en", "ten thousand")
      && !vi.checkAnswer(idx.v0173, "jp-en", "twelve")
      && (!kore || vi.checkAnswer(kore, "jp-en", "this one"));
  })());
  check("English to kana: English → Romaji takes the reading in kana, typed straight or turned from romaji, and reveals it in kana; Japanese → Romaji stays romaji", (() => {
    const fc = window.RaumeStudy.flashcards, vi = fc.vocabIndex;
    const entries = Object.values(vi.getVocabIndex());
    const coffee = entries.find(e => e.jpReading === "コーヒー");
    const tshirt = entries.find(e => e.jpReading === "Tシャツ");
    const cook = entries.find(e => e.romajiDisplay === "ryōri suru / ryōri shimasu");
    const kanjiOf = ch => entries.find(e => e.kanji && e.jpPlain === ch);
    const big = vi.cardView(kanjiOf("大"), { direction: "kc-ro", reps: 1 }).entry, uni = vi.cardView(kanjiOf("大"), { direction: "kc-ro", reps: 0 }).entry;
    const mittsu = vi.cardView(kanjiOf("三"), { direction: "kc-ro", reps: 1 }).entry;
    fc.store.setAnswerInKana(true);
    try {
      return !!coffee && !!cook && !!tshirt
        && vi.answerPlaceholderFor("en-ro") === "Kana" && vi.answerPlaceholderFor("jp-ro") === "Romaji" && vi.answerPlaceholderFor("kc-ro") === "Kana"
        && vi.checkAnswer(coffee, "en-ro", "コーヒー") && vi.checkAnswer(coffee, "en-ro", "こーひー")
        && vi.checkAnswer(coffee, "en-ro", "ko-hi-") && !vi.checkAnswer(coffee, "en-ro", "こひ")
        && vi.checkAnswer(cook, "en-ro", "りょうり します")
        && vi.expectedDisplayFor(coffee, "en-ro") === "コーヒー"
        // A reading with a letter in it is right as it's shown, or typed.
        && ["Tシャツ", "tshatsu", "tしゃつ", "ti-shatsu"].every(t => vi.checkAnswer(tshirt, "en-ro", t)) && !vi.checkAnswer(tshirt, "en-ro", "シャツ")
        && vi.typedKana("konnnichiha") === "こんにちは"
        // A katakana word is typed in katakana; a mixed or hiragana one isn't.
        && vi.isKatakanaTarget(coffee, "en-ro") && !vi.isKatakanaTarget(coffee, "jp-en") && !vi.isKatakanaTarget(cook, "en-ro")
        && !vi.isKatakanaTarget({ jpReading: "けしゴム" }, "en-ro")
        // Kanji to reading checks kana as kana: おう is no spelling of 大きい's おお.
        && big.jpPlain === "大きい" && vi.checkAnswer(big, "kc-ro", "おお") && vi.checkAnswer(big, "kc-ro", "オオ") && !vi.checkAnswer(big, "kc-ro", "おう")
        && uni.jpPlain === "大学" && vi.checkAnswer(uni, "kc-ro", "ダイ") && !vi.checkAnswer(uni, "kc-ro", "たい")
        && vi.checkAnswer(mittsu, "kc-ro", "みっ") && vi.checkAnswer(mittsu, "kc-ro", "み") && !vi.checkAnswer(mittsu, "kc-ro", "みつ");
    } finally { fc.store.setAnswerInKana(false); }
  })());
  check("every word takes its own answer, typed as the card shows it, in every typed direction, romaji and kana alike", (() => {
    const fc = window.RaumeStudy.flashcards, vi = fc.vocabIndex, bad = [];
    const entries = Object.values(vi.getVocabIndex());
    try {
      for (const kana of [false, true]) {
        fc.store.setAnswerInKana(kana);
        for (const e of entries) {
          for (const d of vi.directionsForEntry(e).filter(x => /^(jp-en|en-ro|ro-en|jk-ro|kc-ro|au-en|au-ro)$/.test(x))) {
            // Kanji to reading takes its two words in turn.
            for (const v of d === "kc-ro" ? [0, 1].map(reps => vi.cardView(e, { direction: d, reps }).entry) : [e]) {
              const shown = vi.expectedDisplayFor(v, d);
              if (!shown || !vi.checkAnswer(v, d, shown)) bad.push([e.vocabId, d, kana ? "kana" : "romaji", shown].join(" "));
            }
          }
        }
      }
    } finally { fc.store.setAnswerInKana(false); }
    if (bad.length) console.error("  own answer refused (" + bad.length + "): " + bad.slice(0, 12).join(" | "));
    return entries.length > 2000 && !bad.length;
  })());
  check("today's reviews from another device fold into this one's tally: one shared new-card allowance, a card introduced and reviewed counted once", (() => {
    const fc = window.RaumeStudy.flashcards, c = fc.store.getCache(), saved = c.day ? JSON.parse(JSON.stringify(c.day)) : null;
    const now = new Date();
    try {
      c.day = { date: fc.store.localDateStr(now), count: 1, fresh: ["a"], reviewed: ["b"] };
      fc.scheduling.mergeToday(now, ["a", "c", "d"], ["c", "b", "e"]);
      const d = fc.scheduling.todayDay(now);
      return fc.scheduling.todayNewCount(now) === 3 && d.fresh.join() === "a,c,d" && d.reviewed.join() === "b,e";
    } finally { c.day = saved; }
  })());
  check("English typed without its apostrophes or hyphens counts (1 oclock, deep fry, stirfry), but not a different number", (() => {
    const vi = window.RaumeStudy.flashcards.vocabIndex;
    const idx = vi.getVocabIndex();
    const deepFry = Object.values(idx).find(e => e.englishDisplay === "to deep-fry"), stirFry = Object.values(idx).find(e => e.englishDisplay === "to stir-fry");
    return vi.checkAnswer(idx.v0635, "jp-en", "1 oclock") && !vi.checkAnswer(idx.v0635, "jp-en", "2 oclock")
      && !!deepFry && vi.checkAnswer(deepFry, "jp-en", "deep fry") && !!stirFry && vi.checkAnswer(stirFry, "jp-en", "stirfry");
  })());
  check("an English meaning's ~ placeholder is never typed (that ~ = that, ~ language = language)", (() => {
    const vi = window.RaumeStudy.flashcards.vocabIndex;
    return vi.normalizeAnswer("that ~", false) === "that" && vi.normalizeAnswer("〜 language", false) === "language"
      && vi.normalizeAnswer("that ~ (over there)", false) === "that over there";
  })());
  check("any one meaning of a comma list counts (long, thin items), but a number's comma and a sentence's don't split", (() => {
    const vi = window.RaumeStudy.flashcards.vocabIndex;
    const idx = vi.getVocabIndex();
    const thousand = Object.values(idx).find(e => e.englishDisplay === "one thousand, 1,000");
    const iceCream = Object.values(idx).find(e => e.englishDisplay === "ice cream");
    return vi.checkAnswer(idx.v0003, "jp-en", "long") && vi.checkAnswer(idx.v0003, "jp-en", "thin items")
      && vi.checkAnswer(idx.v0003, "jp-en", "long, thin items")
      && !!thousand && !vi.checkAnswer(thousand, "jp-en", "1") && vi.checkAnswer(thousand, "jp-en", "1,000")
      && !!iceCream && !vi.checkAnswer(iceCream, "jp-en", "ice") && vi.checkAnswer(iceCream, "jp-en", "Ice Cream");
  })());
  check("ん typed nn before a vowel or y counts (honnya, kinnyoubi), and the apostrophe-free spelling still does", (() => {
    const vi = window.RaumeStudy.flashcards.vocabIndex;
    const idx = vi.getVocabIndex();
    return vi.checkAnswer(idx.v0900, "jp-ro", "honnya")
      && vi.checkAnswer(idx.v0556, "jp-ro", "kinnyoubi") && vi.checkAnswer(idx.v0900, "jp-ro", "honya")
      && vi.checkAnswer(idx.v0900, "jp-ro", "hon'ya");
  })());
  check("a Japanese keyboard's spellings count (mittu, sasimi, houtyou, huraipan, tempura) and は / へ / を typed ha / he / wo, but a missing っ still doesn't", (() => {
    const vi = window.RaumeStudy.flashcards.vocabIndex;
    const idx = vi.getVocabIndex();
    return vi.checkAnswer(idx.v0711, "jp-ro", "mittu") && vi.checkAnswer(idx.v0094, "jp-ro", "sasimi")
      && vi.checkAnswer(idx.v0050, "jp-ro", "houtyou") && vi.checkAnswer(idx.v0048, "jp-ro", "huraipan")
      && vi.checkAnswer(idx.v0080, "jp-ro", "tempura") && vi.checkAnswer(idx.v0029, "jp-ro", "syouyu")
      && vi.checkAnswer(idx.v0081, "jp-ro", "gyuudonn")
      && vi.checkAnswer(idx.v0229, "jp-ro", "wo") && vi.checkAnswer(idx.v0227, "jp-ro", "ha") && vi.checkAnswer(idx.v0235, "jp-ro", "he")
      && vi.checkAnswer(idx.v0229, "jp-ro", "o") && !vi.checkAnswer(idx.v0229, "jp-ro", "ha")
      && !vi.checkAnswer(idx.v0711, "jp-ro", "mitsu");
  })());
  check("an English answer doesn't need its notes: parentheses and '...' are optional, the full wording still counts", (() => {
    const vi = window.RaumeStudy.flashcards.vocabIndex;
    const idx = vi.getVocabIndex();
    const dono = Object.values(idx).find(e => e.vocabId === "v0825");
    return !!dono && vi.checkAnswer(dono, "jp-en", "which") && vi.checkAnswer(dono, "jp-en", "which before a noun")
      && vi.checkAnswer(idx.v0509, "jp-en", "hot") && vi.checkAnswer(idx.v0509, "jp-en", "hot (weather)")
      && !vi.checkAnswer(idx.v0509, "jp-en", "weather");
  })());
  check("several right answers typed together count (grandfather, old man / yon / shi), and each reading of a two-reading word counts alone", (() => {
    const vi = window.RaumeStudy.flashcards.vocabIndex;
    const idx = vi.getVocabIndex();
    return vi.checkAnswer(idx.v0856, "jp-en", "grandfather, old man") && vi.checkAnswer(idx.v0856, "jp-en", "old man or grandfather")
      && !vi.checkAnswer(idx.v0856, "jp-en", "grandfather, cat")
      && vi.checkAnswer(idx.v0166, "jp-ro", "yon") && vi.checkAnswer(idx.v0166, "jp-ro", "shi") && vi.checkAnswer(idx.v0166, "jp-ro", "yon / shi")
      && vi.checkAnswer(idx.v0622, "jp-ro", "mainen")
      // "or" is an answer of its own for か, so typing the whole meaning still counts.
      && vi.checkAnswer(idx.v0775, "jp-en", "question marker / or");
  })());
  check("a meaning's note is its own field: shown in grey right after the English in the table (dropping whole under it only when it doesn't fit), never required in an answer", (() => {
    const cell = document.querySelector('tr[data-vocab-id="v0825"] .meaning-text');
    const note = cell && cell.querySelector(".meaning-note");
    const vi = window.RaumeStudy.flashcards.vocabIndex;
    const e = vi.getVocabIndex().v0825;
    const inline = allCssRules.some(r => r.selectorText === ".meaning-note" && r.style.display === "inline-block");
    return !!note && inline && note.textContent === "before a noun" && cell.firstChild.textContent.trim() === "which"
      && e.englishNote === "before a noun" && e.englishFull === "which (before a noun)"
      && window.RaumeStudy.shared.englishHtml(e.englishFull, e.englishNote) === 'which <span class="en-paren">before a noun</span>'
      && window.RaumeStudy.shared.englishHtml("one pair (of shoes)", "") === 'one pair <span class="en-paren">(of shoes)</span>'
      && vi.promptFor(e, "en-ro").note === "" && vi.promptFor(vi.getVocabIndex().v0833, "en-ro").note === "over there"
      && /車/.test(e.exampleHtml) && /くるま/.test(e.exampleHtml) && !/car/.test(e.exampleHtml)
      && /which car$/.test(document.querySelector('tr[data-vocab-id="v0825"] [data-note]').textContent)
      && vi.checkAnswer(e, "jp-en", "which") && !vi.checkAnswer(e, "jp-en", "before a noun");
  })());
  check("a Romaji -> English card accepts any same-spelled word's meaning (atsui: 暑い / 熱い / 厚い), but no other direction does", (() => {
    const vi = window.RaumeStudy.flashcards.vocabIndex;
    const idx = vi.getVocabIndex();
    const weather = idx.v0509, touch = idx.v0318;
    return !!weather && !!touch && weather.homophoneIds.length === 2
      && vi.homophonesOf(weather).some(h => h === touch)
      && vi.checkAnswer(weather, "ro-en", "hot to the touch") && vi.checkAnswer(weather, "ro-en", "thick (flat things)")
      && !vi.checkAnswer(weather, "jp-en", "hot to the touch")
      && !vi.checkAnswer(weather, "ro-en", "cold (weather)")
      && idx.v0111.homophoneIds.length === 0;
  })());
  check("a session deals one card per word per round, reshuffling each round -- never the same word order twice in a row, never a word back to back", (() => {
    const sched = window.RaumeStudy.flashcards.scheduling;
    const cards = [];
    for (let w = 0; w < 6; w++) for (let d = 0; d < 4; d++) cards.push({ vocabId: "w" + w, d });
    let reordered = false;
    for (let run = 0; run < 20; run++) {
      const ids = sched.spaceByVocab(cards.slice()).map(c => c.vocabId);
      if (ids.length !== 24) return false;
      for (let i = 1; i < ids.length; i++) if (ids[i] === ids[i - 1]) return false;
      const rounds = [0, 6, 12, 18].map(i => ids.slice(i, i + 6));
      if (rounds.some(r => new Set(r).size !== 6)) return false;
      if (rounds.some((r, i) => i && r.join() !== rounds[i - 1].join())) reordered = true;
    }
    return reordered;
  })());
  check("the Japanese line on a Romaji/English-prompt reveal carries furigana, not plain kanji", (() => {
    const vi = window.RaumeStudy.flashcards.vocabIndex;
    const entry = Object.values(vi.getVocabIndex()).find(e => / \/ /.test(e.jpPlain) && /[\u4e00-\u9faf]/.test(e.jpPlain));
    const ctx = entry && vi.contextDisplayFor(entry, "ro-en");
    return !!ctx && ctx.value === entry.jpPlain && /<rt[ >]/.test(ctx.html);
  })());
  check("the verdict is an icon-only badge, not a text word -- feedback stays out of the way", (() => {
    const badge = document.querySelector(".fc-stage-typed .fc-verdict-badge");
    // jsdom doesn't reliably resolve a var()-bearing computed style through a
    // shorthand property, so (as elsewhere in this file) check the declared
    // rule itself rather than getComputedStyle.
    const rule = allCssRules.find(r => r.selectorText === ".fc-verdict-badge");
    return !!badge && badge.textContent.trim() === "" && !!badge.querySelector("svg")
      && !!rule && parseFloat(rule.style.width) <= 30;
  })());
  check("every rating button carries the data-rating the tone-coding CSS keys off", (() => {
    const got = [...document.querySelectorAll('.fc-rating-btn')].map(b => b.dataset.rating);
    return JSON.stringify(got) === JSON.stringify(["again", "hard", "good", "easy"]);
  })());
  check("the rating row has no separate key-hint chip -- the label text itself carries the colour now", (() => {
    return document.querySelectorAll(".fc-rating-key").length === 0;
  })());
  check("what you typed shows as a quiet secondary line below the big answer, never struck through", (() => {
    const typedEl = document.querySelector(".fc-stage-typed");
    return !!typedEl && /you wrote/i.test(typedEl.textContent) && !typedEl.querySelector("s");
  })());
  check("a wrong answer marks only the letters that differ, not the whole word", (() => {
    // "definitely-not-right" is wrong regardless of direction, so .fc-stage
    // should always be there; whether it carries <mark>s depends on whether this
    // session's card landed on a romaji-target direction (jp-ro/en-ro) -- English
    // targets accept multiple synonyms, so those show the two words plain, no marks.
    const compare = document.querySelector(".fc-stage");
    if (!compare) return false;
    const marks = compare.querySelectorAll("mark.fc-diff-you, mark.fc-diff-co");
    if (!marks.length) return true;
    const totalLetters = compare.textContent.replace(/[\s→]/g, "").length;
    return marks.length < totalLetters;
  })());
  check("a wrong verb-pair answer reveals both forms, marks only on the closest one", (() => {
    const vi = window.RaumeStudy.flashcards.vocabIndex;
    const drink = vi.getVocabIndex().v0138;
    const far = drink && vi.answerCompareHtml(drink, "en-ro", "nemasu");
    const near = drink && vi.answerCompareHtml(drink, "en-ro", "nomimasi");
    const text = (h) => h.replace(/<[^>]+>/g, "");
    return !!far && text(far.correctHtml) === "nomu / nomimasu"
      && text(near.correctHtml) === "nomu / nomimasu" && /^nomu \/ nomimas<mark/.test(near.correctHtml);
  })());
  const queueTotalOf = () => Number((/\/ (\d+)/.exec(document.querySelector(".fc-review-progress").textContent) || [])[1]);
  const queueTotalBeforeAgain = queueTotalOf();
  check("a wrong answer highlights Again as Return's rating", !!document.querySelector(".fc-rating-row-missed"));
  answerInput.focus();
  // Return after the check takes the highlighted rating (Again here, the
  // answer was wrong) -- a phone's letter keyboard has no 1-4.
  document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  await flush();
  check("Return after a wrong answer rates Again, which puts the card back later in the same session -- the queue grows by one", queueTotalOf() === queueTotalBeforeAgain + 1);
  check("a review card is ready all of its due day; a learning step only 20 minutes ahead", (() => {
    const sched = window.RaumeStudy.flashcards.scheduling;
    const morning = new Date(2026, 10, 27, 8, 0), evening = new Date(2026, 10, 27, 21, 0), tomorrow = new Date(2026, 10, 28, 8, 0);
    return sched.isReady({ state: 2, due: evening.toISOString() }, morning)
      && !sched.isReady({ state: 2, due: tomorrow.toISOString() }, evening)
      && !sched.isReady({ state: 1, due: evening.toISOString() }, morning)
      && sched.isReady({ state: 3, due: new Date(morning.getTime() + 10 * 60000).toISOString() }, morning)
      && !sched.isReady({ state: 0, due: morning.toISOString() }, evening);
  })());
  {
    const sched = window.RaumeStudy.flashcards.scheduling, settings = Object.assign({}, window.RaumeStudy.flashcards.store.getCache().settings, { fsrs_request_retention: 0.9, fsrs_own_s0: null });
    const words = sched.wordScheduler(settings), plain = sched.getScheduler(settings), now = new Date(), soon = new Date(now.getTime() + 60000), days = (c) => (new Date(c.due) - now) / 864e5;
    const blank = { state: 0, due: now.toISOString(), stability: 0, difficulty: 0, scheduled_days: 0, reps: 0, lapses: 0, learning_steps: 0, last_review: null };
    const rate = (s, card, at, name) => sched.applyRating(s, card, at, name), json = JSON.stringify;
    const good = rate(words, blank, now, "Good");
    check("a new word rated Good the first time leaves the session for review, due in 2 days, as strong as two Goods a minute apart made it", (() => {
      const two = rate(plain, rate(plain, blank, now, "Good").card, soon, "Good").card;
      return good.card.state === 2 && days(good.card) === 2 && good.card.scheduled_days === 2 && good.card.reps === 1 && good.card.lapses === 0
        && good.log.state === 0 && good.log.rating === 3 && !sched.backInSession(good.card, now)
        && good.card.stability === two.stability && Math.abs(good.card.difficulty - two.difficulty) < 0.01 && two.scheduled_days === 2;
    })());
    check("...a missed or Hard new word comes back in the session, and one right answer sends it to the next day", ["Again", "Hard"].every(first => {
      const a = rate(words, blank, now, first).card, b = rate(words, a, soon, "Good").card, again = rate(words, a, soon, "Again").card;
      return a.state === 1 && sched.backInSession(a, now) && b.state === 2 && Math.round(days(b)) === 1 && !sched.backInSession(b, soon)
        && again.state === 1 && sched.backInSession(again, soon);
    }));
    const due = Object.assign({}, blank, { state: 2, stability: 10, difficulty: 5, scheduled_days: 10, reps: 3, last_review: new Date(now - 10 * 864e5).toISOString() });
    check("...Easy, a due card and a forgotten one are scheduled as FSRS does by default, whatever the rating", (() => {
      const again = rate(plain, due, now, "Again").card;
      return json(rate(words, blank, now, "Easy")) === json(rate(plain, blank, now, "Easy"))
        && [due, again].every(card => ["Again", "Hard", "Good", "Easy"].every(n => json(rate(words, card, soon, n)) === json(rate(plain, card, soon, n))));
    })());
    check("...a word saved on a second step leaves with a right answer, and stays when missed", (() => {
      const step = rate(plain, blank, now, "Good").card;
      const missed = rate(words, step, soon, "Again").card;
      return step.learning_steps === 1 && missed.state === 1 && sched.backInSession(missed, soon) && rate(words, step, soon, "Good").card.state === 2;
    })());
    check("...the rating buttons show what each rating does, and kana keep their step", (() => {
      const p = sched.previewRatings(words, blank, now), k = sched.previewRatings(plain, blank, now);
      return p.Good.intervalLabel === "2d" && json(p.Good.card) === json(good.card) && k.Good.intervalLabel === "10m"
        && p.Again.intervalLabel === "10m" && p.Hard.intervalLabel === "15m" && json(p.Easy) === json(k.Easy);
    })());
  }
  {
    const sched = window.RaumeStudy.flashcards.scheduling, NAMES = ["Again", "Hard", "Good", "Easy"];
    const plain = sched.getScheduler({ fsrs_request_retention: 0.9, fsrs_maximum_interval: 36500, fsrs_enable_fuzz: false });
    const blank = { state: 0, due: new Date(2026, 0, 5, 12).toISOString(), stability: 0, difficulty: 0, scheduled_days: 0, reps: 0, lapses: 0, learning_steps: 0, last_review: null };
    check("scheduling gives the strength and difficulty of fsrs-rs, the official FSRS-6, over a run of every rating, same-day and late reviews", (() => {
      // [rating, days since the last review, stability, difficulty], from fsrs-rs's next_states.
      const run = [[3, 0, 2.3065, 2.1181], [3, 2, 10.9643, 2.1112], [1, 9, 1.5052, 7.3922], [3, 0, 1.5396, 7.3801], [3, 1, 3.562, 7.3679], [2, 3, 6.5554, 8.2379], [4, 8, 21.9042, 7.6344], [3, 40, 57.319, 7.622]];
      let card = blank, day = 5;
      return run.every(([g, t, s, d]) => {
        day += t;
        card = sched.applyRating(plain, card, new Date(2026, 0, day, 12), NAMES[g - 1]).card;
        return Math.abs(card.stability - s) < 0.001 && Math.abs(card.difficulty - d) < 0.001;
      });
    })());
    check("the days between two reviews are study days, whatever the hour or time zone: 1:30am then that morning is a day, 9am then 1:30am the same one; the log keeps the real last review", (() => {
      const at = (d, h, m) => new Date(2026, 0, d, h, m || 0), base = Object.assign({}, blank, { state: 2, stability: 5, difficulty: 5, scheduled_days: 1, reps: 4 });
      const s = (from, to) => sched.applyRating(plain, Object.assign({}, base, { last_review: from.toISOString() }), to, "Good");
      const day = s(at(5, 12), at(6, 12)).card.stability, same = s(at(5, 12), at(5, 13)).card.stability;
      return day > same + 1
        && [[at(6, 1, 30), at(6, 9)], [at(5, 23), at(6, 8)], [at(5, 5), at(7, 3)]].every(([a, b]) => s(a, b).card.stability === day)
        && s(at(5, 9), at(6, 1, 30)).card.stability === same
        && s(at(6, 1, 30), at(6, 9)).log.due === at(6, 1, 30).toISOString();
    })());
  }
  check("a card back in the session comes 7 to 25 cards later at random (near the end of a shorter queue), never beside the neighbour it just had, but the last card never repeats straight after itself", (() => {
    const sched = window.RaumeStudy.flashcards.scheduling;
    const last = ["a", "b"];
    const back = (text) => { const q = text.split(""); return sched.requeueMissed(q, 0, "a") && q.length === text.length + 1 ? q.indexOf("a", 1) : -1; };
    const long = [], short = [];
    for (let i = 0; i < 200; i++) { long.push(back("abcdefghijklmnopqrstuvwxyzABCDEFGHIJ")); short.push(back("abcdefg")); }
    return long.every(n => n >= 8 && n <= 26) && new Set(long).size > 8
      && short.every(n => n >= 5 && n <= 7) && new Set(short).size > 1
      && Array.from({ length: 200 }, () => { const q = "abcdefghijaklmnop".split(""); sched.requeueMissed(q, 1, "b"); return q.join(""); }).every(t => !/ab/.test(t.slice(2)))
      && !sched.requeueMissed(last, 1, "b") && last.join("") === "ab";
  })());
  check("rating advances in place -- the answer field survives to the next card, ratings + lock cleared", () =>
    document.getElementById("fcAnswerInput") === answerInput
    && document.querySelectorAll(".fc-rating-btn").length === 0
    && !answerInput.classList.contains("fc-answer-locked")
    && answerInput.value === ""
    && /\b2 \/ /.test(document.querySelector(".fc-review-progress").textContent));
  // A mis-tapped rating: Undo takes it back (guest; signed in: sync-test.js).
  await (async () => {
    const fcx = window.RaumeStudy.flashcards, c = fcx.store.getCache(), sess = fcx.dashboard.getSession();
    const id = sess.queue[sess.index], row = () => JSON.stringify(fcx.scheduling.fsrsRowFields(c.cards[id]));
    const before = { row: row(), logs: c.reviewLogs.length, days: JSON.stringify(c.reviewDays), day: JSON.stringify(c.day), index: sess.index };
    document.getElementById("fcAnswerInput").value = "definitely-not-right";
    document.getElementById("fcAnswerForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    const progress = document.querySelector(".fc-review-progress").textContent;
    document.querySelector('.fc-rating-btn[data-rating="good"]').click();
    await flush();
    const undoItem = document.querySelector('#fcPanelDashboard .fc-study-bar [data-study="undo"]');
    check("a rating puts Undo rating in the ⋯ menu, nothing floating, and the review is saved at once", !!undoItem && !undoItem.hidden && !document.querySelector(".undo-toast") && c.reviewLogs.length === before.logs + 1 && row() !== before.row);
    undoItem.click();
    await flush();
    check("guest: Undo takes the rating back -- the card, the history, today's lists and the day's totals as they were", row() === before.row
      && c.reviewLogs.length === before.logs && JSON.stringify(c.reviewDays) === before.days && JSON.stringify(c.day) === before.day && document.querySelector('#fcPanelDashboard [data-study="undo"]').hidden);
    check("...and the same card is back, answered, its four ratings ready", fcx.dashboard.getSession().index === before.index
      && document.querySelectorAll(".fc-rating-btn").length === 4 && document.querySelector(".fc-review-progress").textContent === progress);
  })();
  document.querySelector("#fcPanelDashboard .fc-study-bar .fc-xw-title").click();
  const doneText = (document.querySelector(".fc-session-done") || {}).textContent || "";
  check("ending mid-session shows a wrap-up, not a blank panel", /Ended early/.test(doneText));
  check("the wrap-up heading takes focus so it isn't lost to the body", (() => {
    const t = document.querySelector(".fc-session-done-title");
    return !!t && t.getAttribute("tabindex") === "-1";
  })());
  check("the wrap-up counts words, not cards: its title is the words right of the tiles shown, each word one tile, missed ones first", (() => {
    const done = document.querySelector(".fc-session-done");
    const tiles = [...done.querySelectorAll(".fc-done-tile")];
    const m = /^(\d+) \/ (\d+)$/.exec(done.querySelector(".fc-session-done-title").textContent);
    const missed = done.querySelectorAll(".fc-done-tile-missed").length;
    const firstRight = tiles.findIndex(t => !t.classList.contains("fc-done-tile-missed"));
    return !!m && +m[2] === tiles.length && +m[1] === tiles.length - missed
      && (firstRight === -1 || tiles.slice(firstRight).every(t => !t.classList.contains("fc-done-tile-missed")))
      && done.querySelectorAll(".fc-done-bar i").length === tiles.length
      && /\d+ min/.test(done.querySelector(".fc-done-stats").textContent);
  })());
  check("a wrap-up tile knows its word's width for fitting it to the columns: its text, or a longer reading; a verb by its dictionary form alone", (() => {
    const box = document.createElement("div");
    box.innerHTML = window.RaumeStudy.shared.sessionSummaryHtml({ doneId: "x", noun: "words", items: [
      { html: '<span class="jpword"><ruby>桃<rt>もも</rt></ruby></span>' },
      { html: '<span class="jpword">勉強する</span><span class="fc-jp-slash"> / </span><span class="jpword">勉強します</span>' },
      { html: '<span class="jpword">オレンジジュース</span>' },
      { html: '<span class="jpword"><span class="jp-phrase">すみません、</span><wbr><span class="jp-phrase">わかりません。</span></span>' }] });
    const t = [...box.querySelectorAll(".fc-done-tile")].map(e => e.getAttribute("data-em"));
    return t.join("|") === "1.18|4|8|13"
      && !/勉強します|fc-jp-slash/.test(box.innerHTML)
      && allCssRules.some(r => r.selectorText === ".fc-done-jp" && r.style.wordBreak === "keep-all");
  })());
  check("a wrap-up tile is the word alone: no romaji, nothing to tap", (() => {
    const done = document.querySelector(".fc-session-done");
    return !done.querySelector("button.fc-done-tile, .fc-done-ro");
  })());
  check("the wrap-up has Done at its top right and Keep going (cards left) as its one button, no ring, no inline styles", (() => {
    const done = document.querySelector(".fc-session-done");
    const btns = [...done.querySelectorAll(".fc-cta-row .fc-btn")];
    return !!done.querySelector(".fc-done-top #fcBackToDashboard") && !done.querySelector(".fc-home-ring")
      && btns.map(b => b.textContent).join("|") === "Keep going" && btns[0].classList.contains("fc-btn-primary")
      && document.querySelectorAll(".fc-session-done [style]").length === 0;
  })());
  check("with no cards left the wrap-up offers Play a game, until a game is finished today: one ended early, a removed game's marker or a reset's isn't one", (() => {
    const F = window.RaumeStudy.flashcards, pr = F.puzzleRuns, realAll = pr.all, sess = F.dashboard.getSession(), seen = sess.seen;
    const at = new Date().toISOString();
    const offers = runs => {
      pr.all = () => runs;
      F.render();
      return [...document.querySelectorAll(".fc-session-done .fc-cta-row .fc-btn")].map(b => b.textContent).join("|");
    };
    sess.seen = Object.fromEntries(Object.keys(F.store.getCache().cards).map(id => [id, true]));
    try {
      return offers([]) === "Play a game"
        && [{ mode: "removed", removes: "gone" }, { mode: "match", reset: true }, { mode: "match", n: 4, ended: true }]
          .every((r, i) => offers([Object.assign({ id: "p" + i, at, n: 0, ms: 0 }, r)]) === "Play a game")
        && offers([{ id: "p9", at, mode: "match", n: 4, ms: 9000 }]) === "";
    } finally { pr.all = realAll; sess.seen = seen; F.render(); }
  })());
  document.getElementById("fcBackToDashboard").click();
  check("Done leaves the session for the dashboard", !document.querySelector(".fc-session-done") && !!document.querySelector("#fcPanelDashboard .fc-home"));
  await flush(); // the dashboard's async insight + weekly-activity loads
  check("a review just done shows on Stats' week beside last and the Stats screen's weekly bar", (() => {
    // Regression guard for the offline-history merge refactor: the review
    // computation (loadReviewInsights / loadWeeklyActivity) must still count a
    // review the moment it lands. Guest here; the signed-in outbox path adds to
    // the same computation and needs live verification.
    fcStats();
    const line = document.querySelector("#fcPanelOverview .fc-home-key-this").textContent;
    const thisWeek = parseInt((/This week (\d+)/.exec(line) || [])[1], 10) || 0;
    const cols = document.querySelectorAll("#fcPanelOverview .fc-week-col");
    const todayCount = parseInt((cols[cols.length - 1].querySelector(".fc-week-count") || {}).textContent, 10) || 0;
    fcDashboard();
    return thisWeek >= 1 && todayCount >= 1;
  })());

  console.log("Flashcards: English -> Writing cards");
  {
    const fcx = window.RaumeStudy.flashcards, kw = window.RaumeStudy.kanjiWrite, K = window.RaumeStudy.data.kanaStrokes;
    const c = fcx.store.getCache();
    const saved = { settings: JSON.parse(JSON.stringify(c.settings)), cards: JSON.parse(JSON.stringify(c.cards)), reviewLogs: c.reviewLogs.slice(), day: c.day };
    check("every kana's own KanjiVG strokes pass the judge, ー and small kana included", Object.keys(K).length === 177
      && Object.keys(K).every(ch => K[ch].p.every(d => kw.judge(kw.parsePath(d), d).ok)));
    const idx = fcx.vocabIndex.getVocabIndex();
    const byEn = en => Object.values(idx).find(e => e.englishDisplay === en && !e.kanji);
    check("a word is written as its reading: kanji as their furigana, loanwords in katakana; counters, kanji rows and two-reading words can't be",
      byEn("water").writeChars.join("") === "みず" && byEn("beer").writeChars.join("") === "ビール"
      && Object.values(idx).filter(e => e.kanji).every(e => !e.writeChars)
      && Object.values(idx).filter(e => /^~/.test(e.romajiDisplay)).every(e => !e.writeChars)
      && fcx.vocabIndex.directionsForEntry(byEn("water")).indexOf("en-wr") !== -1
      && Object.values(idx).filter(e => e.kanji).every(e => fcx.vocabIndex.directionsForEntry(e).indexOf("en-wr") === -1));
    check("...and with its kanji only when it has some: 水, not ビール; every kanji the vocabulary uses has strokes",
      byEn("water").writeKanjiChars.join("") === "水" && byEn("beer").writeKanjiChars === null
      && fcx.vocabIndex.directionsForEntry(byEn("water")).indexOf("en-wk") !== -1 && fcx.vocabIndex.directionsForEntry(byEn("beer")).indexOf("en-wk") === -1
      && Object.values(idx).filter(e => !e.kanji && /[一-鿏々]/.test(e.jpPlain)).every(e => [...e.jpPlain].every(ch => !/[一-鿏々]/.test(ch) || !!window.RaumeStudy.data.kanjiStrokes[ch])));
    await fcx.dataOps.addVocabs(["v0015"]);
    Object.keys(c.cards).forEach(id => { if (c.cards[id].direction === "en-wr" && c.cards[id].vocabId === "v0015") delete c.cards[id]; });
    check("Romaji to English starts off in a new deck; the other typed ones on", (() => {
      const d = fcx.store.defaultSettings().enabled_directions;
      return d["ro-en"] === false && d["jp-en"] === true && d["en-ro"] === true && d["jp-ro"] === true && d["kc-ro"] === false;
    })());
    check("writing is off by default", saved.settings.enabled_directions["en-wr"] === false && saved.settings.enabled_directions["en-wk"] === false);
    const stateOf = x => [x.state, x.stability, x.reps, x.due, x.active].join("|"), stateBefore = {};
    Object.values(c.cards).forEach(x => { stateBefore[x.id] = stateOf(x); });
    await fcx.dataOps.saveDirectionSettings({ "jp-en": false, "jp-ro": false, "ro-en": false, "en-ro": false, "en-wr": true, "en-wk": false });
    const wr = Object.values(c.cards).filter(x => x.vocabId === "v0015" && x.direction === "en-wr");
    check("switching it on gives words already in study their writing card, once", wr.length === 1 && wr[0].active);
    await fcx.dataOps.saveDirectionSettings(c.settings.enabled_directions);
    check("...and switching it on again adds no second one", Object.values(c.cards).filter(x => x.vocabId === "v0015" && x.direction === "en-wr").length === 1);
    check("switching directions off and back on leaves every saved card's state as it was", Object.keys(stateBefore).length > 0
      && Object.keys(stateBefore).every(id => c.cards[id] && stateOf(c.cards[id]) === stateBefore[id]));
    const go = document.createElement("button");
    go.dataset.reviewVocab = "v0015";
    document.body.appendChild(go);
    go.click();
    const host = document.querySelector(".fc-write-host");
    check("the card asks for the English, written: the field hides and the pad shows one square per kana", !!host && !host.hidden
      && document.getElementById("fcAnswerForm").hidden && document.querySelector(".fc-prompt").textContent === "water"
      && host.querySelectorAll(".fcw-slot").length === 2 && !!host.querySelector(".fcw-pad")
      && /^1 of 2/.test(host.querySelector(".fcw-status").textContent) && document.querySelectorAll(".fc-rating-btn").length === 0
      && document.querySelector(".fc-review-ask").textContent === "Write it in kana");
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    check("Enter doesn't check a writing card -- only the pad does", document.querySelectorAll(".fc-rating-btn").length === 0);
    fcx.writeCard.submit(kw.parsePath(K["み"].p[1])); // み's second stroke first
    check("a stroke out of order counts a miss", /1 miss/.test(host.querySelector(".fcw-status").textContent));
    K["み"].p.forEach(d => fcx.writeCard.submit(kw.parsePath(d)));
    check("finishing a kana fills its square and moves the pad to the next", host.querySelector(".fcw-slot").textContent === "み"
      && host.querySelector(".fcw-slot-now") === host.querySelectorAll(".fcw-slot")[1] && /^2 of 2/.test(host.querySelector(".fcw-status").textContent)
      && host.querySelectorAll(".kw-done path").length === 0);
    host.querySelector(".fcw-undo").click();
    check("Undo steps back into the previous kana", host.querySelector(".fcw-slot").textContent === "" && /^1 of 2/.test(host.querySelector(".fcw-status").textContent)
      && host.querySelectorAll(".kw-done path").length === K["み"].p.length - 1);
    fcx.writeCard.submit(kw.parsePath(K["み"].p[K["み"].p.length - 1]));
    K["ず"].p.forEach(d => fcx.writeCard.submit(kw.parsePath(d)));
    const dyn = document.querySelector(".fc-review-dynamic");
    check("the last stroke checks the card: the kana as the answer, the misses, the word as written, the four ratings",
      document.querySelectorAll(".fc-rating-btn").length === 4 && dyn.querySelector(".fc-stage-expected").textContent === "みず"
      && /Written · 1 miss/.test(dyn.textContent) && !!dyn.querySelector(".fc-verdict-badge-almost")
      && /水/.test(dyn.querySelector(".fc-stage-meaning").textContent) && host.hidden);
    check("written with a miss highlights Hard, the one pick", !!dyn.querySelector('.fc-rating-pick[data-rating="hard"]') && dyn.querySelectorAll(".fc-rating-pick").length === 1);
    const logsBefore = (c.reviewLogs || []).length;
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    check("...and Return rates it Hard, finishing the review like any card", !!document.querySelector(".fc-session-done")
      && Object.values(c.cards).find(x => x.vocabId === "v0015" && x.direction === "en-wr").reps === 1
      && c.reviewLogs.length === logsBefore + 1 && c.reviewLogs[c.reviewLogs.length - 1].rating === 2);
    document.getElementById("fcBackToDashboard").click();
    go.click();
    document.querySelector(".fcw-reveal").click();
    check("Show answer gives the answer and counts as not recalled", /Not written/.test(document.querySelector(".fc-review-dynamic").textContent)
      && !!document.querySelector(".fc-rating-row-missed") && document.querySelector(".fc-stage-expected").textContent === "みず"
      && !!document.querySelector('.fc-rating-pick[data-rating="again"]'));
    document.querySelector("#fcPanelDashboard .fc-study-bar .fc-xw-title").click();
    if (document.getElementById("fcBackToDashboard")) document.getElementById("fcBackToDashboard").click();
    await fcx.dataOps.saveDirectionSettings({ "jp-en": false, "jp-ro": false, "ro-en": false, "en-ro": false, "en-wr": false, "en-wk": true });
    check("switching the kanji one on gives the word its own card", Object.values(c.cards).filter(x => x.vocabId === "v0015" && x.direction === "en-wk").length === 1);
    go.click();
    const kHost = document.querySelector(".fc-write-host");
    check("the kanji card asks for the word as written: one square for 水", kHost.querySelectorAll(".fcw-slot").length === 1
      && document.querySelector(".fc-review-ask").textContent === "Write it in kanji");
    window.RaumeStudy.data.kanjiStrokes["水"].p.forEach(d => fcx.writeCard.submit(kw.parsePath(d)));
    const kDyn = document.querySelector(".fc-review-dynamic");
    check("...and its reveal gives the reading under it", kDyn.querySelector(".fc-stage-expected").textContent === "水"
      && /Written cleanly/.test(kDyn.textContent) && /みず/.test(kDyn.querySelector(".fc-answer-well .fc-stage-meaning").textContent)
      && !!kDyn.querySelector('.fc-rating-pick[data-rating="good"]'));
    document.querySelector("#fcPanelDashboard .fc-study-bar .fc-xw-title").click();
    if (document.getElementById("fcBackToDashboard")) document.getElementById("fcBackToDashboard").click();
    go.remove();
    c.settings = saved.settings; c.cards = saved.cards; c.reviewLogs = saved.reviewLogs; c.day = saved.day;
    fcx.store.saveCache();
    window.RaumeStudy.flashcards.render();
    await flush();
  }

  console.log("Flashcards: English -> sentence cards build the sentence from its pieces");
  {
    const fcx = window.RaumeStudy.flashcards, c = fcx.store.getCache();
    const saved = { settings: JSON.parse(JSON.stringify(c.settings)), cards: JSON.parse(JSON.stringify(c.cards)), reviewLogs: c.reviewLogs.slice(), day: c.day };
    const idx = fcx.vocabIndex.getVocabIndex(), sent = idx.v1125;
    check("a sentence with its pieces intact offers English -> sentence; a word never does", fcx.vocabIndex.directionsForEntry(sent).indexOf("en-sb") !== -1
      && fcx.vocabIndex.directionsForEntry(idx.v0015).indexOf("en-sb") === -1 && saved.settings.enabled_directions["en-sb"] === false);
    const row = window.RaumeStudy.vocab.rawRow("v1125"), segs = fcx.sentenceCard.tileSegments(row);
    const plainOf = list => list.map(g => g.kanji || g.text || g.p || "").join("");
    const decoys = fcx.sentenceCard.decoys(row, segs).map(plainOf);
    check("its spare pieces are the verb's opposite form and a swapped particle, never one of its own", decoys.indexOf("飲みません。") !== -1
      && decoys.indexOf("に") !== -1 && decoys.every(d => row.tiles.indexOf(d) === -1));
    // A spare に beside 東京へ would build 東京に 行きます, right, and mark it wrong.
    check("...nor a particle the sentence also takes in a blank", window.RaumeStudy.data.vocabularyTables.flatMap(t => t.rows)
      .filter(r => r.tiles && r.jp.some(s => s.alt)).every(r => {
        const alts = r.jp.filter(s => s.alt).map(s => s.alt), own = fcx.sentenceCard.tileSegments(r);
        return !own || fcx.sentenceCard.decoys(r, own).every(d => alts.indexOf(plainOf(d).replace(/[、。]/g, "")) === -1);
      }));
    await fcx.dataOps.addVocabs(["v0015"]);
    const queueKey = () => fcx.scheduling.buildQueue(new Date()).slice().sort().join(","); // dealt shuffled
    const before = queueKey();
    await fcx.dataOps.saveDirectionSettings(Object.assign({}, c.settings.enabled_directions, { "en-sb": true }));
    check("switching it on leaves a word-only deck's queue as it was", queueKey() === before
      && !Object.values(c.cards).some(x => x.direction === "en-sb"));
    await fcx.dataOps.addVocabs(["v1125"]);
    await fcx.dataOps.saveDirectionSettings({ "jp-en": false, "jp-ro": false, "ro-en": false, "en-ro": false, "en-sb": true });
    check("a sentence in study gets its card", Object.values(c.cards).filter(x => x.vocabId === "v1125" && x.direction === "en-sb").length === 1);
    const go = document.createElement("button");
    go.dataset.reviewVocab = "v1125";
    document.body.appendChild(go);
    go.click();
    const host = document.querySelector(".fc-build-host");
    const tileText = b => { const k = b.querySelector(".jpword").cloneNode(true); k.querySelectorAll("rt").forEach(r => r.remove()); return k.textContent; };
    const tap = t => [...document.querySelectorAll(".fc-build-host .fc-sb-bank .fc-sb-tile")].find(b => tileText(b) === t && !b.disabled).click();
    check("the card shows the English and the pieces, no Japanese in the prompt and no field", !!host && !host.hidden
      && document.getElementById("fcAnswerForm").hidden && document.querySelector(".fc-prompt").textContent === "I drink coffee every day."
      && !/[ぁ-んァ-ン一-鿏]/.test(document.querySelector(".fc-prompt").textContent)
      && host.querySelectorAll(".fc-sb-bank .fc-sb-tile").length === row.tiles.length + decoys.length
      && [...host.querySelectorAll(".fc-sb-bank-row")].map(r => r.querySelectorAll(".particle").length === r.children.length).join() === "false,true"
      && document.querySelector(".fc-review-ask").textContent === "Build the sentence" && host.querySelector(".fc-sc-check").disabled);
    tap("毎日、"); tap("コーヒー"); tap("に"); tap("飲みます。");
    check("nothing is marked while I build", !host.querySelector(".fc-sb-ok, .fc-sb-off") && document.querySelectorAll(".fc-rating-btn").length === 0);
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    const dyn = document.querySelector(".fc-review-dynamic");
    check("Return checks: the wrong particle is marked, the sentence shows, Again is the pick", host.querySelectorAll(".fc-sb-off").length === 1
      && tileText(host.querySelector(".fc-sb-off")) === "に" && /Not quite/.test(dyn.textContent)
      && /コーヒー/.test(dyn.querySelector(".fc-answer-sentence").textContent) && host.querySelector(".fc-sb-bank").hidden
      && !!dyn.querySelector('.fc-rating-pick[data-rating="again"]'));
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    const card = () => Object.values(c.cards).find(x => x.vocabId === "v1125" && x.direction === "en-sb");
    check("...and rates it like any card", !!document.querySelector(".fc-session-done") && card().reps === 1
      && c.reviewLogs[c.reviewLogs.length - 1].rating === 1);
    document.getElementById("fcBackToDashboard").click();
    go.click();
    const h2 = document.querySelector(".fc-build-host");
    tap("毎日、"); tap("コーヒー"); tap("を"); tap("飲みます。");
    h2.querySelector(".fc-sc-check").click();
    check("a right build rates Good", /Built right/.test(document.querySelector(".fc-review-dynamic").textContent)
      && h2.querySelectorAll(".fc-sb-ok").length === 4 && !!document.querySelector('.fc-rating-pick[data-rating="good"]'));
    document.querySelector("#fcPanelDashboard .fc-study-bar .fc-xw-title").click();
    if (document.getElementById("fcBackToDashboard")) document.getElementById("fcBackToDashboard").click();
    const other = window.RaumeStudy.vocab.rawRow("v1107");
    check("another natural order counts as right", fcx.sentenceCard.answers(other).indexOf([2, 3, 0, 1, 4, 5, 6].map(i => other.tiles[i]).join("")) !== -1);
    go.remove();
    c.settings = saved.settings; c.cards = saved.cards; c.reviewLogs = saved.reviewLogs; c.day = saved.day;
    fcx.store.saveCache();
    window.RaumeStudy.flashcards.render();
    await flush();
  }

  console.log("Flashcards: Kanji -> reading cards ask a word bare, once its kanji are known");
  {
    const fcx = window.RaumeStudy.flashcards, c = fcx.store.getCache(), kk = window.RaumeStudy.knownKanji;
    const saved = { settings: JSON.parse(JSON.stringify(c.settings)), cards: JSON.parse(JSON.stringify(c.cards)), reviewLogs: c.reviewLogs.slice(), day: c.day, known: kk.getAll() };
    const idx = fcx.vocabIndex.getVocabIndex(), dirs = e => fcx.vocabIndex.directionsForEntry(e);
    // 今日 needs 今 (v0939) and 日 (v0925); 猫 has no Kanji row; 山 (v0976) is a Kanji row.
    check("a word whose kanji all have Kanji rows offers Kanji -> reading; a kana word, a kanji outside them, a Kanji row and a sentence don't",
      dirs(idx.v0607).indexOf("jk-ro") !== -1 && dirs(idx.v0139).indexOf("jk-ro") !== -1 && dirs(idx.v1070).indexOf("jk-ro") === -1
      && dirs(idx.v0976).join() === "jp-en,kc-ro,en-wk" && dirs(idx.v1125).indexOf("jk-ro") === -1 && saved.settings.enabled_directions["jk-ro"] === false);
    kk.setKnown("v0939", false); kk.setKnown("v0925", false);
    await fcx.dataOps.addVocabs(["v0607", "v1070"]);
    await fcx.dataOps.saveDirectionSettings({ "jp-en": false, "jp-ro": false, "ro-en": false, "en-ro": false, "jk-ro": true });
    const card = () => Object.values(c.cards).find(x => x.vocabId === "v0607" && x.direction === "jk-ro");
    const dealt = () => fcx.scheduling.studyableCards().some(x => x.id === card().id);
    check("switched on, a word in study gets its card, but it sits out while a kanji isn't known", !!card() && !dealt()
      && !Object.values(c.cards).some(x => x.vocabId === "v1070" && x.direction === "jk-ro"));
    kk.setKnown("v0939", true);
    check("...one of two kanji known isn't enough", !dealt());
    kk.setKnown("v0925", true);
    check("...both known, it deals", dealt());
    const go = document.createElement("button");
    go.dataset.reviewVocab = "v0607";
    document.body.appendChild(go);
    go.click();
    const prompt = () => document.querySelector(".fc-prompt");
    check("the prompt is the word bare -- no furigana, no speaker, no romaji -- with its English under it",
      !prompt().querySelector("rt, .jp-speak-btn") && /^今日/.test(prompt().textContent) && !/kyo/i.test(prompt().textContent)
      && prompt().querySelector(".fc-prompt-note").textContent === idx.v0607.englishDisplay
      && document.getElementById("fcAnswerInput").placeholder === "Romaji");
    document.getElementById("fcAnswerInput").value = "kyou";
    document.getElementById("fcAnswerForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    check("checked: right, the furigana and speaker come back, the reading in the well", /きょう/.test(prompt().querySelector("rt") ? prompt().querySelector("rt").textContent : "")
      && !!prompt().querySelector(".jp-speak-btn") && !!document.querySelector(".fc-verdict-ok")
      && /kyō/.test(document.querySelector(".fc-stage-expected").textContent));
    document.querySelector('.fc-rating-btn[data-rating="good"]').click();
    const reps = card().reps;
    kk.setKnown("v0925", false);
    check("un-marking a kanji sits the card out, its history kept", !dealt() && reps === 1 && !!card()
      && c.reviewLogs.some(l => l.card_id === card().id || l.cardId === card().id));
    check("other cards keep their furigana: a word's Japanese -> English prompt", /<rt/.test(fcx.vocabIndex.promptFor(idx.v0607, "jp-en").html));
    if (document.getElementById("fcBackToDashboard")) document.getElementById("fcBackToDashboard").click();
    go.remove();
    Object.keys(kk.getAll()).forEach(id => { if (!(id in saved.known)) kk.setKnown(id, false); });
    Object.keys(saved.known).forEach(id => kk.setKnown(id, !!saved.known[id].k));
    c.settings = saved.settings; c.cards = saved.cards; c.reviewLogs = saved.reviewLogs; c.day = saved.day;
    fcx.store.saveCache();
    window.RaumeStudy.flashcards.render();
    await flush();
  }

  console.log("Flashcards: listening cards play the word and show nothing written until checked");
  {
    const fcx = window.RaumeStudy.flashcards, c = fcx.store.getCache(), vidx = fcx.vocabIndex;
    const saved = { settings: JSON.parse(JSON.stringify(c.settings)), cards: JSON.parse(JSON.stringify(c.cards)), reviewLogs: c.reviewLogs.slice(), day: c.day };
    // jsdom has no fetch, so no recordings' list: every word but one made-up
    // sound has a recording here.
    const speech = window.RaumeStudy.shared.speech, realHasClip = speech.hasClip;
    await speech.audioReady();
    check("the recordings' list loads once: with none to read, no word has a recording", realHasClip("たべる") === false);
    speech.hasClip = t => !!t && t !== "ぞぞぞぞ";
    const idx = vidx.getVocabIndex(), ids = Object.keys(idx);
    const word = ids.find(id => vidx.listenReady(idx[id], "au-en") && !idx[id].homophoneIds.length && idx[id].englishDisplay.length > 3);
    const sent = ids.find(id => vidx.listenReady(idx[id], "au-ro") && /\s/.test(idx[id].romajiDisplay));
    const silent = Object.create(idx[word]);
    silent.jpSpoken = "ぞぞぞぞ";
    const dirs = id => vidx.directionsForEntry(idx[id]);
    check("a recorded word offers Sound -> English, a recorded Sentences row Sound -> romaji; neither the other, and none without a recording; both start off",
      !!word && !!sent && dirs(word).indexOf("au-en") !== -1 && dirs(word).indexOf("au-ro") === -1
      && dirs(sent).indexOf("au-ro") !== -1 && dirs(sent).indexOf("au-en") === -1
      && vidx.directionsForEntry(silent).indexOf("au-en") === -1 && !vidx.listenReady(silent, "au-en")
      && saved.settings.enabled_directions["au-en"] === false && saved.settings.enabled_directions["au-ro"] === false);
    await fcx.dataOps.addVocabs([word, sent]);
    await fcx.dataOps.saveDirectionSettings({ "jp-en": false, "jp-ro": false, "ro-en": false, "en-ro": false, "au-en": true, "au-ro": true });
    const cardOf = (v, d) => Object.values(c.cards).find(x => x.vocabId === v && x.direction === d);
    check("switched on, the words in study get their listening cards", !!cardOf(word, "au-en") && !!cardOf(sent, "au-ro"));
    const go = document.createElement("button");
    document.body.appendChild(go);
    const review = async (v, answer) => {
      go.dataset.reviewVocab = v;
      go.click();
      await flush();
      const shell = document.querySelector(".fc-review-card"), input = document.getElementById("fcAnswerInput"), e = idx[v];
      const said = [shell.textContent, input.getAttribute("aria-label"), input.placeholder, input.value].join(" ").toLowerCase();
      const before = {
        bare: !!shell.querySelector(".fc-prompt .fc-ls-play") && !shell.querySelector("ruby, rt, .jp-speak-btn, .set-tile, [data-tile]")
          && [e.jpPlain, e.jpReading, e.romajiDisplay, e.englishDisplay, e.tableTitle].every(t => !t || said.indexOf(String(t).toLowerCase()) === -1),
        placeholder: input.placeholder
      };
      input.value = answer;
      document.getElementById("fcAnswerForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
      return before;
    };
    // A session's sound cards fetch their recordings as it starts; the card
    // never waits for them (a download that never ends here).
    const realPrefetch = speech.prefetch, asked = [];
    speech.prefetch = texts => { asked.push(texts); return new Promise(() => {}); };
    let b = await review(word, idx[word].englishDisplay.split(",")[0]);
    speech.prefetch = realPrefetch;
    check("starting a session fetches its sound card's recording once, and the card shows without waiting for it",
      asked.length === 1 && asked[0].length === 1 && asked[0][0] === (idx[word].jpSpoken || idx[word].jpReading) && b.bare);
    const jpShown = () => document.querySelector(".fc-review-dynamic .fc-answer-jp");
    check("Sound -> English: before Check the card holds only the speaker and the field -- no Japanese, kana, romaji, English, table name or tile", b.bare && b.placeholder === "English");
    check("...checked right, the reveal shows the word with its furigana and its English, the speaker still there",
      !!document.querySelector(".fc-verdict-ok") && jpShown() && jpShown().textContent.indexOf(idx[word].jpPlain.charAt(0)) !== -1
      && document.querySelector(".fc-review-dynamic .fc-stage-meaning").textContent.indexOf(idx[word].englishDisplay.split(",")[0]) !== -1
      && !!document.querySelector(".fc-prompt .fc-ls-play"));
    check("...and a recording that can't play says so on the card, never the device's voice", (() => {
      const sp = window.RaumeStudy.shared.speech, real = sp.speak, hint = () => document.querySelector(".fc-prompt .fc-ls-hint").textContent;
      sp.speak = (t, failed) => failed();
      document.querySelector(".fc-prompt .fc-ls-play").click();
      const said = hint();
      sp.speak = real;
      return /Couldn’t play it/.test(said);
    })());
    document.querySelector('.fc-rating-btn[data-rating="good"]').click();
    check("...and rates as any card", cardOf(word, "au-en").reps === 1);
    if (document.getElementById("fcBackToDashboard")) document.getElementById("fcBackToDashboard").click();
    b = await review(sent, idx[sent].romajiDisplay.replace(/\s+/g, ""));
    check("Sound -> romaji: a sentence's dictation shows nothing written either; its romaji typed without spaces is right, the sentence and its English revealed",
      b.bare && b.placeholder === "Romaji" && !!document.querySelector(".fc-verdict-ok") && !!jpShown()
      && document.querySelectorAll(".fc-review-dynamic .fc-stage-meaning").length >= 2);
    document.querySelector('.fc-rating-btn[data-rating="good"]').click();
    if (document.getElementById("fcBackToDashboard")) document.getElementById("fcBackToDashboard").click();
    go.remove();
    speech.hasClip = realHasClip;
    c.settings = saved.settings; c.cards = saved.cards; c.reviewLogs = saved.reviewLogs; c.day = saved.day;
    fcx.store.saveCache();
    window.RaumeStudy.flashcards.render();
    await flush();
  }

  console.log("Flashcards: the daily new-card allowance holds across sessions, not just one queue build");
  {
    // The regression this guards: buildQueue used to hand out up to
    // queue_new_cards_per_day fresh cards on every call with no memory of
    // cards already introduced earlier the same day -- so three short
    // sessions in a day gave three times the configured allowance. Exercise
    // it directly against the real cache/scheduler rather than the UI, and
    // restore whatever was there before so later checks in this file are
    // unaffected.
    const fcStore = window.RaumeStudy.flashcards.store;
    const fcSched = window.RaumeStudy.flashcards.scheduling;
    const c = fcStore.getCache();
    const saved = { settings: c.settings, day: c.day, cards: c.cards };
    c.settings = Object.assign({}, c.settings, { queue_new_cards_per_day: 2 });
    c.day = null;
    c.cards = {};
    const capIdx = window.RaumeStudy.flashcards.vocabIndex.getVocabIndex(), capKeys = {};
    const capWords = Object.keys(capIdx).filter(v => !capKeys[capIdx[v].wordKey] && (capKeys[capIdx[v].wordKey] = true)).slice(0, 5);
    for (let i = 0; i < 5; i++) {
      const id = "dailycap-test-" + i;
      c.cards[id] = { id, vocabId: capWords[i], direction: "jp-en", active: true, state: 0, due: new Date().toISOString(), stability: 0, difficulty: 0, scheduled_days: 0, reps: 0, lapses: 0, learning_steps: 0, last_review: null };
    }
    fcStore.saveCache();
    const now = new Date();
    const q1 = fcSched.buildQueue(now);
    check("a fresh day's queue offers exactly the configured allowance of new cards", q1.length === 2);
    const farFuture = new Date(now.getTime() + 365 * 86400000).toISOString();
    q1.forEach((id) => {
      const card = fcStore.getCache().cards[id];
      card.state = 2; card.due = farFuture; // out of the ready-to-study window, isolating just the new-card allowance
      fcSched.bumpNewToday(now);
    });
    fcStore.saveCache();
    check("a second session the same day offers zero more new cards once the allowance is used",
      fcSched.buildQueue(now).length === 0);
    const tomorrow = new Date(now.getTime() + 86400000);
    check("the allowance resets on a new study day", fcSched.buildQueue(tomorrow).length === 2);
    check("the study day runs 4am to 4am: 1.30am is still the evening before, a review due that evening waits until 4am", (() => {
      const at = (d, h, m) => new Date(2026, 11, d, h, m || 0);
      const card = { state: 2, due: at(13, 21).toISOString() };
      return fcStore.studyDateStr(at(13, 1, 30)) === "2026-12-12" && fcStore.studyDateStr(at(13, 4)) === "2026-12-13"
        && fcStore.studyDayStart(at(13, 1, 30)).getTime() === at(12, 4).getTime()
        && !fcSched.isReady(card, at(13, 1, 30)) && fcSched.isReady(card, at(13, 4, 30)) && fcSched.isReady(card, at(14, 3, 59));
    })());
    // A new word is introduced Japanese -> English first; its other
    // directions wait until it has been seen once.
    c.day = null;
    c.cards = {};
    ["jp-en", "en-ro", "jp-ro", "ro-en"].forEach((d) => {
      c.cards["intro-" + d] = { id: "intro-" + d, vocabId: "v0033", direction: d, active: true, state: 0, due: now.toISOString(), stability: 0, difficulty: 0, scheduled_days: 0, reps: 0, lapses: 0, learning_steps: 0, last_review: null };
    });
    c.settings = Object.assign({}, saved.settings, { queue_new_cards_per_day: 10, enabled_directions: { "jp-en": true, "jp-ro": true, "ro-en": true, "en-ro": true } });
    fcStore.saveCache();
    const introQ = fcSched.buildQueue(now);
    c.cards["intro-jp-en"].state = 1; c.cards["intro-jp-en"].due = farFuture;
    fcSched.bumpNewToday(now, "intro-jp-en");
    const sameDayQ = fcSched.buildQueue(now);
    const nextDayQ = fcSched.buildQueue(tomorrow);
    check("a new word's first card is Japanese -> English; its other directions wait for another day, then join one a day, English -> romaji next",
      introQ.length === 1 && introQ[0] === "intro-jp-en" && sameDayQ.length === 0 && nextDayQ.join() === "intro-en-ro");
    // A word's due directions never meet in one day: one is dealt (the
    // most overdue), the rest wait for tomorrow once it's reviewed, and a
    // card held two days comes back regardless.
    c.day = null;
    const ago = (d) => new Date(now.getTime() - d * 86400000).toISOString();
    // A vocabulary word's Japanese -> romaji card stays saved, most overdue
    // of all, and is never dealt.
    [["jp-en", 0], ["en-ro", 1], ["jp-ro", 3], ["ro-en", 0]].forEach(([d, late]) => {
      Object.assign(c.cards["intro-" + d], { state: 2, due: ago(late), stability: 5, reps: 3, last_review: ago(late + 5) });
    });
    const dueQ = fcSched.buildQueue(now);
    fcSched.markReviewedToday(now, dueQ[0]);
    c.cards[dueQ[0]].due = farFuture;
    const heldQ = fcSched.buildQueue(now), heldCounts = [fcSched.readyToStudy(now).length, fcSched.introducibleCount(now)];
    c.cards["intro-ro-en"].due = ago(2);
    const lateQ = fcSched.buildQueue(now);
    check("a word's due directions: one a session (the most overdue), the rest held until tomorrow, a card two days late held too",
      dueQ.join() === "intro-en-ro" && heldQ.length === 0 && heldCounts.join() === "0,0"
      && lateQ.length === 0 && fcSched.readyToStudy(tomorrow).length === 1);
    check("a vocabulary word's saved Japanese -> romaji card stays in the cache, history and all, but is never dealt or counted",
      c.cards["intro-jp-ro"].reps === 3 && [dueQ, heldQ, lateQ, fcSched.buildQueue(tomorrow)].every(q => q.indexOf("intro-jp-ro") === -1)
      && fcSched.studyableCards().every(x => x.id !== "intro-jp-ro"));
    c.settings = saved.settings; c.day = saved.day; c.cards = saved.cards;
    fcStore.saveCache();
  }

  console.log("Flashcards: a backlog after a break comes in shuffled rounds, the weakest cards first in, new words paused");
  {
    const fcStore = window.RaumeStudy.flashcards.store, fcSched = window.RaumeStudy.flashcards.scheduling;
    const fcDash = window.RaumeStudy.flashcards.dashboard;
    const c = fcStore.getCache(), saved = { settings: c.settings, day: c.day, cards: c.cards };
    const idx = window.RaumeStudy.flashcards.vocabIndex.getVocabIndex(), seen = {};
    const words = Object.keys(idx).filter(v => !seen[idx[v].wordKey] && (seen[idx[v].wordKey] = true)).slice(0, 140);
    const now = new Date(), day = 86400000, ago = (d) => new Date(now.getTime() - d * day).toISOString();
    const far = new Date(now.getTime() + 365 * day).toISOString();
    const card = (id, vocabId, direction, extra) => Object.assign({ id, vocabId, direction, active: true, state: 2, due: ago(0),
      stability: 10, difficulty: 5, scheduled_days: 10, reps: 3, lapses: 0, learning_steps: 0, last_review: ago(10) }, extra);
    c.settings = Object.assign({}, saved.settings, { queue_new_cards_per_day: 10, enabled_directions: { "jp-en": true, "en-ro": true } });
    // An ordinary day: due today and one day late, a held sibling, new words.
    c.day = null; c.cards = {};
    c.cards.n0 = card("n0", words[0], "jp-en", { due: ago(1) });
    c.cards.n1 = card("n1", words[1], "jp-en");
    c.cards.n2 = card("n2", words[2], "jp-en", { due: ago(1) }); c.cards.n2b = card("n2b", words[2], "en-ro");
    c.cards.f0 = card("f0", words[3], "jp-en", { state: 0, reps: 0, stability: 0, last_review: null });
    fcStore.saveCache();
    const normalQ = fcSched.buildQueue(now);
    check("an ordinary day is no backlog and deals as before: every ready card (one direction a word) plus the new allowance, no round",
      !fcSched.inBacklog(now) && normalQ.slice().sort().join() === "f0,n0,n1,n2" && fcDash.studyNowCount(now) === 4);
    // A break: 130 words two to six days overdue at different strengths,
    // one card on a learning step, a word with two overdue directions and
    // a new word.
    c.day = null; c.cards = {};
    for (let i = 0; i < 130; i++) {
      const s = 1 + (i * 7) % 60, late = 2 + i % 5;
      c.cards["b" + i] = card("b" + i, words[i], "jp-en", { stability: s, scheduled_days: Math.round(s), due: ago(late), last_review: ago(late + s) });
    }
    c.cards.step = card("step", words[130], "jp-en", { state: 1, stability: 1, reps: 1, due: new Date(now.getTime() - 60000).toISOString(), last_review: ago(0.01) });
    c.cards.sibA = card("sibA", words[131], "jp-en", { stability: 0.5, due: ago(3), last_review: ago(3.5) });
    c.cards.sibB = card("sibB", words[131], "en-ro", { stability: 0.5, due: ago(6), last_review: ago(6.5) });
    c.cards.fresh = card("fresh", words[132], "jp-en", { state: 0, reps: 0, stability: 0, last_review: null });
    fcStore.saveCache();
    const scheduler = fcSched.getScheduler(c.settings), R = (id) => scheduler.retrievability(c.cards[id], now);
    const round = fcSched.buildQueue(now), strongest = Math.max(...round.filter(id => id !== "step").map(R));
    check("a review two or more study days overdue is a backlog", fcSched.inBacklog(now));
    check("a backlog's round is " + fcSched.BACKLOG_ROUND + " cards: the learning steps and the reviews least likely remembered",
      round.length === fcSched.BACKLOG_ROUND && round.indexOf("step") !== -1
      && Object.keys(c.cards).filter(id => /^b/.test(id) && round.indexOf(id) === -1).every(id => R(id) >= strongest));
    const again = fcSched.buildQueue(now);
    check("a backlog's round is shuffled: started again it holds the same cards in another order, not weakest first",
      again.slice().sort().join() === round.slice().sort().join() && again.join() !== round.join()
      && round.filter(id => id !== "step").some((id, i, a) => i > 0 && R(a[i - 1]) > R(id)));
    check("in a backlog a word's overdue directions come one a day, the most overdue first",
      round.indexOf("sibB") !== -1 && round.indexOf("sibA") === -1);
    check("in a backlog new words wait: none in the round, none counted, the Dashboard counts the round",
      round.indexOf("fresh") === -1 && fcSched.readyToStudy(now).length === fcSched.BACKLOG_ROUND && fcDash.studyNowCount(now) === fcSched.BACKLOG_ROUND);
    // Done with the round: Keep going builds the next one from what's left.
    round.forEach((id) => { Object.assign(c.cards[id], { state: 2, due: far, last_review: now.toISOString() }); fcSched.markReviewedToday(now, id); });
    fcStore.saveCache();
    const next = fcSched.buildQueue(now);
    check("after a round, Keep going deals the rest of the pile (32 here), none from the round before, still no new words",
      next.length === 32 && next.every(id => round.indexOf(id) === -1) && next.indexOf("fresh") === -1 && next.indexOf("sibA") === -1);
    next.forEach((id) => { Object.assign(c.cards[id], { due: far, last_review: now.toISOString() }); fcSched.markReviewedToday(now, id); });
    fcStore.saveCache();
    check("once the pile is done new words come back the same day, though a word's other overdue direction is held for tomorrow",
      !fcSched.inBacklog(now) && fcSched.buildQueue(now).join() === "fresh" && fcDash.studyNowCount(now) === 1);
    // One word overdue both ways, and nothing else late.
    const plus = (d) => new Date(now.getTime() + d * day);
    c.day = null; c.cards = {};
    c.cards.sibA = card("sibA", words[131], "jp-en", { due: ago(9), last_review: ago(19) });
    c.cards.sibB = card("sibB", words[131], "en-ro", { due: ago(14), last_review: ago(24) });
    c.cards.fresh = card("fresh", words[132], "jp-en", { state: 0, reps: 0, stability: 0, last_review: null });
    fcStore.saveCache();
    const note = () => { const d = window.document.createElement("div"); fcDash.renderDashboard(d, fcSched.computeStats(now)); const p = d.querySelector(".fc-today-row .fc-home-sub"); return p ? p.textContent : ""; };
    check("a word overdue both ways: its later-due direction waits for tomorrow, the review comes first and the Dashboard says new words come after",
      fcSched.inBacklog(now) && fcSched.buildQueue(now).join() === "sibB" && /then new words/.test(note()), note());
    c.settings.queue_new_cards_per_day = 0;
    check("...and says nothing of new words when today allows none", !/new words/.test(note()), note());
    c.settings.queue_new_cards_per_day = 10;
    Object.assign(c.cards.sibB, { due: far, last_review: now.toISOString() }); fcSched.markReviewedToday(now, "sibB");
    fcStore.saveCache();
    check("...its review done, the held direction stays out of today and the new word is dealt",
      !fcSched.inBacklog(now) && fcSched.buildQueue(now).join() === "fresh" && !/new words/.test(note()), note());
    check("...and the next day the held direction is late again and comes before new words",
      fcSched.inBacklog(plus(1)) && fcSched.buildQueue(plus(1)).join() === "sibA");
    c.settings = saved.settings; c.day = saved.day; c.cards = saved.cards;
    fcStore.saveCache();
  }

  console.log("Flashcards: new cards come from the lessons I'm studying, then N5, then N4, then the rest");
  {
    const F = window.RaumeStudy.flashcards, fcStore = F.store, fcSched = F.scheduling;
    const c = fcStore.getCache(), saved = { settings: c.settings, day: c.day, cards: c.cards, scope: fcStore.dashTables() };
    const idx = F.vocabIndex.getVocabIndex(), taken = {};
    const pick = (test) => { const v = Object.keys(idx).find(id => !taken[idx[id].wordKey] && test(idx[id])); taken[idx[v].wordKey] = true; return v; };
    // Three class words in one table: lesson 1 (no level), lessons 2 and 3 (N5), lesson 3 (N4).
    const tbl = window.RaumeStudy.data.vocabularyTables.find(t => !t.tableClass && ["5", "4", ""].every(lv =>
      (t.rows || []).some(r => idx[r.id] && String(idx[r.id].jlpt || "") === lv)));
    const inT = (e) => String(e.tableId) === String(tbl.id);
    const l1 = pick(e => inT(e) && !e.jlpt), l2 = pick(e => inT(e) && e.jlpt === 5), l3 = pick(e => inT(e) && e.jlpt === 4);
    const n5 = pick(e => !inT(e) && e.jlpt === 5), n5b = pick(e => !inT(e) && e.jlpt === 5), n4 = pick(e => !inT(e) && e.jlpt === 4), rest = pick(e => !inT(e) && !e.jlpt);
    const rowOf = (v) => tbl.rows.find(x => x.id === v);
    const tagged = [[rowOf(l1), [1]], [rowOf(l2), [2, 3]], [rowOf(l3), [3]]], before = tagged.map(([r]) => r.lessons);
    tagged.forEach(([r, ls]) => { r.lessons = ls; });
    c.settings = Object.assign({}, saved.settings, { queue_new_cards_per_day: 4, enabled_directions: { "jp-en": true } });
    c.day = null; c.cards = {};
    [l1, l2, l3, n5, n5b, n4, rest].forEach((v) => {
      c.cards["o-" + v] = { id: "o-" + v, vocabId: v, direction: "jp-en", active: true, state: 0, due: new Date(0).toISOString(), stability: 0, difficulty: 0, scheduled_days: 0, reps: 0, lapses: 0, learning_steps: 0, last_review: null };
    });
    fcStore.saveCache();
    const start = fcStore.studyDayStart(new Date()), now = new Date(start.getTime() + 3600000), late = new Date(start.getTime() + 23 * 3600000);
    const all = Object.keys(c.cards).map(id => c.cards[id]);
    const order = (at) => fcSched.newInOrder(all, at || now).map(x => x.vocabId);
    const same = (a, b) => a.slice().sort().join() === b.slice().sort().join();
    const levels = ["jlpt:5", "jlpt:4", "jlpt:0"];

    fcStore.setDashTables([]);
    let o = order();
    check("no lessons picked: a class word is just its level -- N5, then N4, then the rest",
      same(o.slice(0, 3), [l2, n5, n5b]) && same(o.slice(3, 5), [l3, n4]) && same(o.slice(5), [l1, rest]));
    fcStore.setDashTables([tbl.id]);
    check("...picking the whole class table studies all its lessons, in lesson order", (() => { o = order(); return o[0] === l1 && o[1] === l2 && o[2] === l3; })());
    fcStore.setDashTables(["lesson:" + tbl.id + ":1", "lesson:" + tbl.id + ":2", "lesson:" + tbl.id + ":3"].concat(levels));
    o = order();
    check("lessons picked: their words first in lesson order, then N5, then N4, then the rest",
      o[0] === l1 && o[1] === l2 && o[2] === l3 && same(o.slice(3, 5), [n5, n5b]) && o[5] === n4 && o[6] === rest);
    fcStore.setDashTables(["lesson:" + tbl.id + ":3"].concat(levels));
    o = order();
    check("...only the picked lessons count: lesson 1 left out falls back to the rest, a word in two lessons ranks by the picked one",
      same(o.slice(0, 2), [l2, l3]) && same(o.slice(2, 4), [n5, n5b]) && o[4] === n4 && same(o.slice(5), [l1, rest]));
    fcStore.setDashTables(["lesson:" + tbl.id + ":1", "lesson:" + tbl.id + ":2", "lesson:" + tbl.id + ":3"].concat(levels));
    check("inside a step the mix holds all study day, whatever order the cards come in",
      order(late).join() === order(now).join() && fcSched.newInOrder(all.slice().reverse(), now).map(x => x.vocabId).join() === order(now).join());
    const fresh = (at) => Object.values(F.dashboard.todayPractice(at).due);
    const queue = (at) => fcSched.buildQueue(at).map(id => c.cards[id].vocabId);
    check("the Dashboard's words and Study's new cards are the same, first in that order, morning and night",
      [now, late].every(at => same(fresh(at), order(at).slice(0, 4)) && same(queue(at), order(at).slice(0, 4))));
    // Two new cards already met today (elsewhere): the allowance left takes the next two; a due review keeps its place.
    const due = pick(e => !inT(e) && e.jlpt === 5), met = ["x-met1", "x-met2"];
    met.forEach((id) => fcSched.bumpNewToday(now, id));
    c.cards["o-" + due] = Object.assign({}, c.cards["o-" + n5], { id: "o-" + due, vocabId: due, state: 2, stability: 5, difficulty: 5, reps: 3, last_review: new Date(start.getTime() - 5 * 86400000).toISOString(), due: new Date(start.getTime() - 86400000).toISOString() });
    fcStore.saveCache();
    const q2 = queue(now);
    check("...New cards a day already half used: the next two in that order, the due review beside them",
      q2.length === 3 && q2.includes(due) && same(q2.filter(v => v !== due), [l1, l2]) && same(fresh(now), [due, l1, l2]));
    tagged.forEach(([r], i) => { if (before[i] === undefined) delete r.lessons; else r.lessons = before[i]; });
    fcStore.setDashTables(saved.scope);
    c.settings = saved.settings; c.day = saved.day; c.cards = saved.cards;
    fcStore.saveCache();
  }

  console.log("Flashcards: words waiting outside the Dashboard's tables");
  {
    const F = window.RaumeStudy.flashcards, fcStore = F.store, fcSched = F.scheduling, c = fcStore.getCache();
    const saved = { settings: c.settings, day: c.day, cards: c.cards, scope: fcStore.dashTables() };
    const idx = F.vocabIndex.getVocabIndex(), now = new Date(), day = 86400000;
    // Words only one table has, from three tables; the first holds the lessons.
    const copies = {}, byTable = {};
    Object.keys(idx).forEach(id => { copies[idx[id].wordKey] = (copies[idx[id].wordKey] || 0) + 1; });
    Object.keys(idx).forEach(id => { if (copies[idx[id].wordKey] === 1 && !idx[id].kanji) (byTable[idx[id].tableId] = byTable[idx[id].tableId] || []).push(id); });
    const [A, B, C] = Object.keys(byTable).filter(t => byTable[t].length >= 8);
    const a = byTable[A], b = byTable[B], other = byTable[C];
    const put = (vocabId, state, dueDays, direction) => {
      const dir = direction || "jp-en", id = "w-" + vocabId + dir;
      c.cards[id] = { id, vocabId, direction: dir, active: true, state, due: new Date(now.getTime() + dueDays * day).toISOString(), stability: state ? 3 : 0, difficulty: state ? 5 : 0,
        scheduled_days: 0, reps: state ? 2 : 0, lapses: 0, learning_steps: 0, last_review: state ? new Date(now.getTime() - 9 * day).toISOString() : null };
      return id;
    };
    const reset = () => { c.cards = {}; c.day = null; put(a[0], 2, 30); };
    const count = () => { fcStore.saveCache(); return fcSched.readyOutside(now); };
    c.settings = Object.assign({}, saved.settings, { enabled_directions: { "jp-en": true, "en-ro": true, "ro-en": false } });
    fcStore.setDashTables([A]);

    reset(); put(b[0], 1, -3); put(b[1], 3, 0); put(b[2], 2, 0); put(b[3], 2, -6); put(b[4], 2, 5);
    check("outside: learning, relearning, due and overdue words count; one due later doesn't", count() === 4, count());
    put(b[2], 2, -1, "en-ro");
    check("...a word with two cards waiting counts once", count() === 4, count());
    reset(); put(b[0], 0, -1); put(b[1], 2, -1, "ro-en");
    check("...a new word and a card type switched off don't count", count() === 0, count());
    reset(); put(b[0], 2, -1); const done = put(b[1], 2, 8); put(b[1], 2, -1, "en-ro"); put(b[2], 1, 0);
    fcSched.markReviewedToday(now, done); fcSched.markReviewedToday(now, "w-" + b[2] + "jp-en");
    check("...nor a word already reviewed today, its other card due or its step running", count() === 1, count());

    // A copy of an inside word, and a word in two outside tables.
    const keys = [b[0], other[1]].map(id => [id, idx[id].wordKey]);
    idx[b[0]].wordKey = idx[a[0]].wordKey; idx[other[1]].wordKey = idx[b[1]].wordKey;
    reset(); put(b[0], 2, -1); put(b[1], 2, -1); put(other[1], 2, -1);
    check("...a copy of a word the tables hold isn't outside them; a word in two outside tables counts once", count() === 1, count());
    keys.forEach(([id, k]) => { idx[id].wordKey = k; });

    // A backlog inside: the late cards past the round stay inside.
    reset();
    const pile = Object.keys(idx).filter(id => copies[idx[id].wordKey] === 1 && !idx[id].kanji && ![B, C].includes(String(idx[id].tableId))).slice(0, 130);
    pile.forEach(id => put(id, 2, -5)); put(b[0], 2, -1);
    fcStore.setDashTables([...new Set(pile.map(id => String(idx[id].tableId)))]);
    check("...late cards waiting for the next round are still inside", count() === 1 && fcSched.inBacklog(now) && fcSched.readyToStudy(now).length === fcSched.BACKLOG_ROUND, count());

    // Every lesson of a class table, beside words it doesn't hold; then all.
    const tbl = window.RaumeStudy.data.vocabularyTables.find(t => String(t.id) === A), rows = tbl.rows.filter(r => a.slice(0, 2).includes(r.id)), had = rows.map(r => r.lessons);
    rows.forEach((r, i) => { r.lessons = [i + 1]; });
    reset(); put(a[0], 2, -1); put(a[1], 2, -1); put(b[0], 2, -1);
    fcStore.setDashTables(["lesson:" + A + ":1"]);
    const one = count();
    fcStore.setDashTables(["lesson:" + A + ":1", "lesson:" + A + ":2"]);
    const every = count();
    F.setActiveTab("dashboard"); F.render();
    const line = () => document.querySelector("#fcPanelDashboard .fc-home-today .fc-today-outside");
    const bar = () => document.querySelector("#fcPanelDashboard .fc-today-num").textContent;
    check("another lesson is outside; with every lesson picked, words in no lesson still are", one === 2 && every === 1, one + " | " + every);
    check("the Today card says so while Continue still has words, its own count untouched", !!line() && line().textContent === "1 more due outside this selection"
      && !!document.getElementById("fcStudyNow") && bar() === "0 / 2", line() && line().textContent + " | " + bar());
    line().click();
    check("...and it isn't a button: a tap on it starts nothing", !!line() && !line().closest("button") && !document.getElementById("fcAnswerInput"));
    fcSched.markReviewedToday(now, "w-" + b[0] + "jp-en"); fcStore.saveCache(); F.render();
    check("...gone once that word is reviewed", !line());
    c.day = null; fcStore.setDashTables([]); F.render();
    check("All tables: nothing is outside, no line", count() === 0 && !line() && bar() === "0 / 3", bar());

    rows.forEach((r, i) => { if (had[i] === undefined) delete r.lessons; else r.lessons = had[i]; });
    fcStore.setDashTables(saved.scope);
    c.settings = saved.settings; c.day = saved.day; c.cards = saved.cards;
    fcStore.saveCache();
  }

  console.log("Flashcards: Today's practice counts words from a seeded deck");
  {
    const F = window.RaumeStudy.flashcards, fcStore = F.store, fcSched = F.scheduling;
    const c = fcStore.getCache();
    const saved = { settings: c.settings, day: c.day, cards: c.cards };
    const now = new Date();
    const far = new Date(now.getTime() + 30 * 86400000).toISOString();
    const idx = F.vocabIndex.getVocabIndex(), byKey = {};
    const sentences = new Set(window.RaumeStudy.data.vocabularyTables.filter(t => t.tableClass === "vocab-sentences").map(t => String(t.id)));
    const ok = id => !idx[id].kanji && !sentences.has(String(idx[id].tableId)) && !/\s/.test(idx[id].jpPlain || "");
    Object.keys(idx).forEach(id => { if (ok(id)) (byKey[idx[id].wordKey] = byKey[idx[id].wordKey] || []).push(id); });
    const words = Object.values(byKey).filter(ids => ids.length === 1).map(ids => ids[0]);
    const singles = words.slice(0, 6);
    const twin = [words[6], words.find(id => String(idx[id].tableId) !== String(idx[words[6]].tableId))];
    const twinKey = idx[twin[1]].wordKey;
    idx[twin[1]].wordKey = idx[twin[0]].wordKey; // a class table's copy of the word
    const card = (id, vocabId, state, due, stability) => ({ id, vocabId, direction: "jp-en", active: true, state, due, stability: stability || (state ? 3 : 0), difficulty: 5,
      scheduled_days: 0, reps: state ? 2 : 0, lapses: 0, learning_steps: 0, last_review: state ? now.toISOString() : null });
    c.settings = Object.assign({}, c.settings, { queue_new_cards_per_day: 4 });
    c.cards = {};
    // W1 practised today and mastered; W2 practised today in one table, its
    // copy in the other still due until the two line up (one word, one
    // schedule: practised); W3, W4 due; W5-W7 new.
    [card("r0", singles[0], 2, far, 30), card("r1", twin[0], 2, far), card("r1b", twin[1], 2, now.toISOString()),
      card("d0", singles[1], 2, now.toISOString()), card("d1", singles[2], 2, now.toISOString()),
      card("n0", singles[3], 0, now.toISOString()), card("n1", singles[4], 0, now.toISOString()), card("n2", singles[5], 0, now.toISOString())]
      .forEach(k => { c.cards[k.id] = k; });
    // W1's saying card too, both with a proven recall: mastered.
    c.cards.r0s = Object.assign(card("r0s", singles[0], 2, far, 30), { direction: "en-ro" });
    const provenWas = c.proven;
    c.proven = { at: now.getTime(), ids: { r0: true, r0s: true }, live: {} };
    c.day = null;
    fcSched.markReviewedToday(now, "r0"); fcSched.markReviewedToday(now, "r1");
    fcStore.saveCache();
    fcStore.setDashTables([]);
    F.setActiveTab("dashboard");
    F.render();
    const label = (document.querySelector("#fcPanelDashboard .fc-home-today .fc-done-bar") || { getAttribute: () => "" }).getAttribute("aria-label");
    const ringsDue = [...document.querySelectorAll("#fcPanelDashboard .fc-tring-sub")].reduce((n, e) => n + (parseInt((/^(\d+) due today/.exec(e.textContent) || [])[1], 10) || 0), 0);
    const goes = !!document.getElementById("fcStudyNow");
    fcStats();
    const metrics = wordMetrics(document.getElementById("fcPanelOverview")), nums = metrics.map(m => m ? m.n : NaN);
    check("the day counts words, the rings the five still to do by table: two practised, five still due -- a word practised in one table is practised in both", /^2 of 7 practised today(, \d missed)?$/.test(label) // the deck's earlier reviews are shuffled: one may have been a miss
      && ringsDue === 5 && goes && c.cards.r1b.due === far);
    check("Studied, Mastered, Still to learn count each word once, of seven; Meaning and English to romaji held by the mastered word", nums.slice(0, 5).join() === "4,1,3,1,1"
      && !!metrics[0] && metrics[0].of === 7 && metrics[0].text.includes("4 of 7 words"));
    {
      const metric = i => wordMetrics(document.getElementById("fcPanelOverview"))[i];
      const open = i => { metric(i).el.click(); return [...document.querySelectorAll("#fcWordList tbody tr[data-vocab-id]")]; };
      const cards = [0, 1, 2].map(i => opensList(metric(i)) ? "opens" : "-").join();
      const learned = open(0), title = document.querySelector("#flashcardsPage .fc-titlebar-pushed h1").textContent;
      const line = document.querySelector(".fc-wordlist-head").textContent, hash = window.location.hash;
      const rings = learned.filter(r => r.classList.contains("known-row")).length;
      document.getElementById("fcBack").click();
      const mastered = open(1).map(r => r.dataset.vocabId);
      document.getElementById("fcBack").click();
      check("Studied and Mastered open their words in raume's table, each word once; Still to learn opens nothing",
        cards === "opens,opens,-" && title === "Studied" && learned.length === 4 && rings === 1 && /^4 words/.test(line) && /Print$/.test(line)
        && hash === "#practice/learned" && mastered.join() === singles[0] && F.getActiveTab() === "overview", [cards, title, learned.length, rings, line, hash, mastered].join(" | "));
    }
    fcDashboard();
    {
      // One table alone whose words have lessons: a ring a lesson, opening
      // the table with that lesson ticked; ‹ comes back here.
      const id = String(idx[singles[0]].tableId), t = window.RaumeStudy.data.vocabularyTables.find(x => String(x.id) === id);
      const had = t.rows.map(r => r.lessons);
      t.rows.forEach((r, i) => { r.lessons = [i % 2 ? 4 : 2]; });
      fcStore.setDashTables([id]);
      F.render();
      const rings = [...document.querySelectorAll("#fcPanelDashboard .fc-tring")], names = rings.map(r => r.querySelector(".fc-tring-name").textContent).join();
      rings[1].click();
      const sec = document.querySelector('#vocabulary .table-section[data-table="' + id + '"]');
      const open = sec.classList.contains("screen-open") && sec.dataset.lessons === "4", back = sec.querySelector(".tscreen-back");
      const says = back.getAttribute("aria-label");
      back.click();
      for (let i = 0; i < 40 && document.body.dataset.activePage !== "flashcards"; i++) await new Promise(r => setTimeout(r, 25));
      check("my class table alone: a ring a lesson, opening that lesson's words, ‹ back to Practice", names === "Lesson 2,Lesson 4" && open && says === "Practice"
        && document.body.dataset.activePage === "flashcards" && F.getActiveTab() === "dashboard", [names, open, says, document.body.dataset.activePage].join(" | "));
      t.rows.forEach((r, i) => { if (had[i]) r.lessons = had[i]; else delete r.lessons; });
      fcStore.setDashTables([]);
    }
    Object.keys(c.cards).forEach(id => { c.cards[id].state = 2; c.cards[id].due = far; });
    F.render();
    check("nothing due: All done, more tomorrow, the same figures and bar, and no Continue",
      document.querySelector("#fcPanelDashboard .fc-today-note").textContent === "All done · more tomorrow"
      && !!document.querySelector("#fcPanelDashboard .fc-today-num") && !document.getElementById("fcStudyNow")
      && !document.querySelector("#fcPanelDashboard .fc-home-today-go"));
    {
      const logs = (c.reviewLogs || []).slice(), days = JSON.parse(JSON.stringify(c.reviewDays || {}));
      const last = Object.values(c.cards).find(x => x.direction === "jp-en" && F.scheduling.studyableCards().includes(x));
      last.due = new Date(now.getTime() - 3600000).toISOString(); c.day = null;
      F.render();
      document.getElementById("fcStudyNow").click();
      document.getElementById("fcAnswerInput").value = idx[last.vocabId].englishAnswers[0];
      document.getElementById("fcAnswerForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
      document.querySelector('.fc-rating-btn[data-rating="good"]').click();
      const done = document.querySelector(".fc-session-done");
      check("the day's last word done: the wrap-up says All done for today", !!done && /All done for today/.test(done.textContent), done && done.textContent);
      document.getElementById("fcBackToDashboard").click();
      c.reviewLogs = logs; c.reviewDays = days;
    }
    idx[twin[1]].wordKey = twinKey;
    c.settings = saved.settings; c.day = saved.day; c.cards = saved.cards; c.proven = provenWas;
    fcStore.saveCache();
    F.render();
  }

  console.log("Flashcards: the N5 journey");
  {
    // The last check's rating can still be undone, and the journey waits
    // for it (dashboard.js noteJourney): it goes ahead first.
    window.dispatchEvent(new window.Event("pagehide"));
    const F = window.RaumeStudy.flashcards;
    const fcStore = F.store;
    const c = fcStore.getCache();
    const saved = { cards: c.cards, journey: c.journey, settings: c.settings };
    const now = new Date();
    const far = new Date(now.getTime() + 40 * 86400000).toISOString();
    const vocabIds = [];
    window.RaumeStudy.data.vocabularyTables.forEach(t => t.rows.forEach(r => { if (r.id && vocabIds.length < 30) vocabIds.push(r.id); }));
    c.cards = {};
    const provenWas = c.proven;
    c.proven = { at: now.getTime(), ids: {}, live: {} };
    vocabIds.forEach((v, i) => {
      c.cards["jr" + i] = { id: "jr" + i, vocabId: v, direction: "jp-en", active: true, state: 2, due: far,
        stability: i < 26 ? 30 : 4, difficulty: 5, scheduled_days: 30, reps: 4, lapses: 0, learning_steps: 0, last_review: now.toISOString() };
      // Said as well, each with a proven recall: mastered.
      c.cards["js" + i] = Object.assign({}, c.cards["jr" + i], { id: "js" + i, direction: "en-ro" });
      c.proven.ids["jr" + i] = c.proven.ids["js" + i] = true;
    });
    c.journey = fcStore.cleanJourney(null);
    c.settings = Object.assign({}, c.settings, { current_streak: 0, longest_streak: 0, last_study_date: null });
    fcStore.saveCache();
    F.setActiveTab("overview");
    F.render();
    const panel = document.getElementById("fcPanelOverview");
    const journey = panel.querySelector(".fc-dash-stats.fc-journey");
    check("the journey card: Kana (of all 208 basic kana) / Kanji / Words, information only (no way in), and the three tiles -- no invented Level",
      !!journey && !journey.querySelector(".fc-journey-level") && !/Level/.test(journey.textContent)
      && [...journey.querySelectorAll(".fc-journey-lbl")].map(l => l.textContent).join("|") === "Kana practised|Kanji known|Words mastered"
      && /^26\/30$/.test(journey.querySelectorAll(".fc-journey-val")[2].textContent)
      && /\/208$/.test(journey.querySelectorAll(".fc-journey-val")[0].textContent)
      && !journey.querySelector(".fc-journey-col button, [data-dash-go]") && journey.querySelector(".fc-journey-col").tagName === "DIV"
      && [...journey.querySelectorAll(".fc-stat-label")].map(l => (l.textContent.trim().match(/^[A-Z][a-z]+/) || [""])[0]).join("|") === "Reviews|Retention|Recall");
    const kanaScripts = [...panel.querySelectorAll(".fc-dash-kana .fc-kana-script")];
    const kanaOf = s => Number((s.querySelector(".fc-kj-count").textContent.match(/of (\d+)/) || [])[1]);
    check("the Kana card splits the same 208 basic kana into Hiragana and Katakana, each with its bar, under what's to study now on its title row (not the Journey's total again); Kanji's count on its title row too",
      kanaScripts.map(s => s.querySelector(".fc-jlpt-name").textContent).join() === "Hiragana,Katakana"
      && kanaOf(kanaScripts[0]) + kanaOf(kanaScripts[1]) === 208 && kanaScripts.every(s => s.querySelector(".fc-progress, [role=progressbar], .fc-bar"))
      && /to study now$/.test(panel.querySelector(".fc-dash-kana > .fc-card-head > .fc-kj-count").textContent)
      && panel.querySelector(".fc-dash-kana").matches('button[data-dash-go="kana"]') && !panel.querySelector(".fc-dash-kana .fc-btn")
      && (!panel.querySelector(".fc-kanji-card") || /^\d+ of \d+ known$/.test(panel.querySelector(".fc-kanji-card > .fc-card-head > .fc-kj-count").textContent)));
    // JLPT levels: words only, each once. A class-table copy of a word (same
    // reading and meaning, its own id) and a sentence add nothing.
    const n5Total = () => {
      const lv = [...document.querySelectorAll("#fcPanelOverview .fc-jlpt-card .fc-jlpt-level")].find(l => l.querySelector(".fc-jlpt-name").textContent === "N5");
      return lv ? Number(lv.querySelector(".fc-kj-count").textContent.match(/of (\d+)/)[1]) : NaN;
    };
    const n5Rows = window.RaumeStudy.data.vocabularyTables
      .filter(t => t.tableClass !== "vocab-kanji" && t.tableClass !== "vocab-sentences")
      .reduce((n, t) => n + t.rows.filter(r => r.id && r.jlpt === 5).length, 0);
    const before = n5Total();
    const orig = window.RaumeStudy.data.vocabularyTables.find(t => !t.tableClass).rows.find(r => r.jlpt === 5 && r.type === "word");
    window.RaumeStudy.data.vocabularyTables.push({ id: "smoke-dupe", title: "Smoke", rows: [
      Object.assign({}, orig, { id: "smoke-dupe-1", english: "smoke, " + orig.english }),
      { id: "smoke-dupe-2", jlpt: 5, type: "word", jp: [{ text: "みずをください。" }], romaji: "mizu o kudasai.", english: "Water, please." }
    ] });
    F.vocabIndex.resetIndex();
    F.render();
    const after = n5Total();
    window.RaumeStudy.data.vocabularyTables.pop();
    F.vocabIndex.resetIndex();
    F.render();
    check("JLPT levels counts each N5 word once and no sentences (" + before + " of " + n5Rows + " N5 rows; a copy and a sentence add none: " + after + ")",
      before > 0 && before <= n5Rows && after === before);
    {
      // 暑い and 熱い read the same and both mean "hot", but are two words:
      // moving 熱い up to N4 takes exactly one from N5.
      const rowOf = id => window.RaumeStudy.data.vocabularyTables.reduce((f, t) => f || t.rows.find(r => r.id === id), null);
      const hot = rowOf("v0318"), weather = rowOf("v0509");
      hot.jlpt = 4;
      F.vocabIndex.resetIndex();
      F.render();
      const moved = n5Total();
      hot.jlpt = 5;
      F.vocabIndex.resetIndex();
      F.render();
      check("JLPT levels counts 暑い and 熱い as two words: one moved to N4 leaves N5 one short (" + before + " -> " + moved + ")",
        weather.jlpt === 5 && moved === before - 1 && n5Total() === before);
    }
    {
      const tc = window.RaumeStudy.tableCustom, V = window.RaumeStudy.vocab;
      const home = window.RaumeStudy.data.vocabularyTables.find(t => t.rows.includes(orig));
      const ringTotal = () => V.tableProgress[String(home.id)].total;
      const dashTotal = () => { fcDashboard(); const r = document.querySelector('#fcPanelDashboard [data-ring-table="' + home.id + '"] .table-ring');
        const n = Number(r.getAttribute("aria-label").match(/of (\d+) known/)[1]); F.setActiveTab("overview"); F.render(); return n; };
      V.refreshKnownRows();
      const was = [n5Total(), ringTotal(), dashTotal()];
      tc.setWordsHidden([orig.id], true); F.render();
      const out = [n5Total(), ringTotal(), dashTotal()];
      tc.setWordsHidden([orig.id], false); F.render();
      const back = [n5Total(), ringTotal(), dashTotal()];
      check("a hidden word leaves JLPT levels, its table's ring and the Dashboard's; Show all counts it again",
        out.every((n, i) => n === was[i] - 1) && back.join() === was.join(), [was, out, back].join(" | "));
    }
    const today = fcStore.localDateStr(now);
    check("a word mastered is noted in the synced journey, dated today, and Stats has no awards",
      Object.keys(c.journey.mastered).length === 26 && Object.values(c.journey.mastered).every(d => d === today)
      && !panel.querySelector(".fc-dash-awards, .fc-award") && !/Award/.test(panel.textContent));
    // Forget every mastered word: the record holds.
    Object.keys(c.cards).forEach(id => { c.cards[id].stability = 2; });
    fcStore.saveCache();
    F.render();
    check("forgetting words keeps the journey's record -- it counts words ever mastered",
      Object.keys(c.journey.mastered).length === 26
      && /^0\/30$/.test(document.querySelectorAll("#fcPanelOverview .fc-journey-val")[2].textContent));
    check("the journey merges as a union, the earlier day winning, old awards kept, and a backup keeps it", (() => {
      const m = fcStore.mergeJourney({ mastered: { a: "2026-02-01" }, awards: { x: "2026-03-01", bad: 7 } }, { mastered: { a: "2026-01-01", b: "2026-05-05" }, awards: { x: "2026-04-01" } });
      c.journey.awards["reviews-100"] = "2026-01-02";
      const kept = fcStore.validateCache(JSON.parse(JSON.stringify(c)));
      return m.mastered.a === "2026-01-01" && m.mastered.b === "2026-05-05" && m.awards.x === "2026-03-01" && !("bad" in m.awards)
        && !!kept && Object.keys(kept.journey.mastered).length === 26 && kept.journey.awards["reviews-100"] === "2026-01-02";
    })());
    c.cards = saved.cards; c.journey = saved.journey; c.settings = saved.settings; c.proven = provenWas;
    fcStore.saveCache();
    F.setActiveTab("dashboard");
    F.render();
  }

  console.log("Flashcards: Retention colours the tile only once it's meaningfully under target");
  {
    // Give a few cards enough review history to be scored, but stale enough
    // (long overdue against a low stability) that FSRS predicts poor recall --
    // forces stats.estimatedRetention well under the 0.9 default target.
    const fcStore = window.RaumeStudy.flashcards.store;
    const c = fcStore.getCache();
    const saved = { cards: c.cards };
    c.cards = {};
    for (let i = 0; i < 6; i++) {
      const id = "retention-test-" + i;
      c.cards[id] = {
        id, vocabId: "v0001", direction: "jp-en", active: true, state: 2,
        due: new Date(Date.now() - 30 * 86400000).toISOString(),
        stability: 1, difficulty: 5, scheduled_days: 5, reps: 3, lapses: 0, learning_steps: 0,
        last_review: new Date(Date.now() - 35 * 86400000).toISOString()
      };
    }
    fcStore.saveCache();
    window.RaumeStudy.flashcards.setActiveTab("overview");
    window.RaumeStudy.flashcards.render();
    check("a retention well under target gets the amber attention tile, not the plain quiet rule", (() => {
      const tiles = [...document.querySelectorAll("#fcPanelOverview .fc-stat-tile")];
      const tile = tiles.find(t => /^Retention/.test(t.querySelector(".fc-stat-label").textContent));
      return !!tile && tile.classList.contains("fc-stat-attention") && !tile.classList.contains("fc-stat-tile-pending");
    })());
    check("...and says so beyond the colour: a down arrow, words for VoiceOver, and the target in its ⓘ", (() => {
      const tile = [...document.querySelectorAll("#fcPanelOverview .fc-stat-tile")].find(t => /^Retention/.test(t.querySelector(".fc-stat-label").textContent));
      const note = document.getElementById("fcRetentionNote");
      return !!tile && !!tile.querySelector(".fc-stat-value .fc-stat-below")
        && /below my 90% target/.test(tile.querySelector(".fc-stat-value .visually-hidden")?.textContent || "")
        && !!note && /below my 90% target/.test(note.textContent);
    })());
    check("what Retention means waits behind its ⓘ, shown only on tap", (() => {
      const info = document.querySelector("#fcPanelOverview .fc-stat-info");
      const note = document.getElementById("fcRetentionNote");
      if (!info || !note || !note.hidden) return false;
      info.click();
      const shown = !note.hidden && info.getAttribute("aria-expanded") === "true";
      info.click();
      return shown && note.hidden;
    })());
    // Measured recall beside the forecast: the last 30 days' reviews of
    // cards in review, from the day totals.
    const savedDays = c.reviewDays, dayKey = (n) => fcStore.localDateStr(new Date(Date.now() - n * 86400000));
    const recallTile = () => [...document.querySelectorAll("#fcPanelOverview .fc-stat-tile")].find(t => /^Recall/.test(t.querySelector(".fc-stat-label").textContent));
    c.reviewDays = { [dayKey(0)]: [12, 10, 9], [dayKey(5)]: [15, 10, 10], [dayKey(40)]: [99, 99, 0] };
    window.RaumeStudy.flashcards.render();
    const pend = recallTile();
    check("Recall sits beside Retention as the third tile: \"--\" under 50 reviews, its count always, days past 30 left out",
      !!pend && pend.classList.contains("fc-stat-tile-pending") && pend.querySelector(".fc-stat-value").textContent === "--"
      && /Recall · 20 reviews/.test(pend.textContent) && document.querySelectorAll("#fcPanelOverview .fc-journey-stats .fc-stat-tile").length === 3);
    c.reviewDays = { [dayKey(0)]: [40, 30, 29], [dayKey(29)]: [30, 30, 28] };
    window.RaumeStudy.flashcards.render();
    const shown = recallTile();
    check("...a measured rate from 50, and well above target the ⓘ says the gaps could be longer",
      !!shown && !shown.classList.contains("fc-stat-tile-pending") && shown.querySelector(".fc-stat-value").textContent === "95%"
      && /Recall · 60 reviews/.test(shown.textContent) && /could be longer/.test(document.getElementById("fcRetentionNote").textContent));
    c.reviewDays = savedDays;
    c.cards = saved.cards;
    fcStore.saveCache();
    window.RaumeStudy.flashcards.setActiveTab("dashboard");
    window.RaumeStudy.flashcards.render();
  }

  console.log("Flashcards: a restored session keeps its own cache; unsynced changes are never dropped");
  {
    const fcStore = window.RaumeStudy.flashcards.store;
    const guestBefore = JSON.stringify(fcStore.getCache());
    const kanaGuestBefore = JSON.stringify(fcStore.getKanaCache());
    fcStore.setSession({ user: { id: "user-a" } });
    fcStore.resetCacheForUser("user-a");
    fcStore.resetKanaCacheForUser("user-a");
    const c = fcStore.getCache();
    c.cards = { x: { id: "x", vocabId: "v0001", direction: "jp-en", state: 2, due: new Date().toISOString(), reps: 3 } };
    c.logsOutbox = [{ clientReviewId: "r1", cardId: "x" }];
    c.pendingSettings = { fsrs_request_retention: 0.85 };
    fcStore.saveCache();
    const kc = fcStore.getKanaCache();
    kc.logsOutbox = [{ clientReviewId: "k1", kanaId: "hira:あ", direction: "k2r" }];
    fcStore.saveKanaCache();
    fcStore.resetCacheForUser("user-a");
    const kept = Object.keys(fcStore.getCache().cards).length === 1 && fcStore.getCache().logsOutbox.length === 1;
    // Signed out (by hand, or the session ending on its own): the queue is
    // parked under the account, the guest record untouched.
    fcStore.setSession(null);
    fcStore.resetCacheForUser(null);
    fcStore.resetKanaCacheForUser(null);
    const guestSafe = JSON.stringify(fcStore.getCache()) === guestBefore && JSON.stringify(fcStore.getKanaCache()) === kanaGuestBefore;
    // Someone else signs in: starts empty, never sees (or sends) user-a's queue.
    fcStore.setSession({ user: { id: "user-b" } });
    fcStore.resetCacheForUser("user-b");
    fcStore.resetKanaCacheForUser("user-b");
    const otherEmpty = fcStore.getCache().userId === "user-b" && fcStore.getCache().logsOutbox.length === 0
      && Object.keys(fcStore.getCache().pendingSettings).length === 0 && fcStore.getKanaCache().logsOutbox.length === 0;
    // user-a back: the parked queue is theirs again, ready to sync.
    fcStore.setSession({ user: { id: "user-a" } });
    fcStore.resetCacheForUser("user-a");
    fcStore.resetKanaCacheForUser("user-a");
    const back = fcStore.getCache().logsOutbox.length === 1 && fcStore.getCache().pendingSettings.fsrs_request_retention === 0.85
      && fcStore.getKanaCache().logsOutbox.length === 1;
    // Parked once only: signing out with nothing queued leaves nothing behind.
    fcStore.getCache().logsOutbox = []; fcStore.getCache().pendingSettings = {}; fcStore.saveCache();
    fcStore.getKanaCache().logsOutbox = []; fcStore.saveKanaCache();
    fcStore.setSession(null);
    fcStore.resetCacheForUser(null);
    fcStore.resetKanaCacheForUser(null);
    fcStore.setSession({ user: { id: "user-a" } });
    fcStore.resetCacheForUser("user-a");
    const nothingLeft = fcStore.getCache().logsOutbox.length === 0 && Object.keys(fcStore.getCache().cards).length === 0;
    // The streak across devices, and across midnight.
    {
      const ops = window.RaumeStudy.flashcards.dataOps, day = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return d; };
      const run = (last, current, longest) => ({ last_study_date: last === null ? null : fcStore.localDateStr(day(last)), current_streak: current, longest_streak: longest });
      const join = (a, b) => { const x = ops.joinStreaks(a, b), y = ops.joinStreaks(b, a); return JSON.stringify(x) === JSON.stringify(y) ? x.current_streak + "/" + x.longest_streak : "order matters"; };
      check("two devices' streaks join: an old one never lowers either number, touching or overlapping runs are one, runs apart keep the later", () =>
        join(run(-1, 7, 12), run(0, 1, 5)) === "8/12" && join(run(0, 3, 3), run(-3, 10, 10)) === "13/13" && join(run(0, 4, 4), run(0, 9, 9)) === "9/9"
        && join(run(0, 1, 1), run(-5, 6, 6)) === "1/6" && join(run(0, 2, 2), run(null, 0, 0)) === "2/2" && join(run(400, 3, 3), run(0, 2, 2)) === "2/3");
      const record = (last, current) => { Object.assign(fcStore.getCache().settings, run(last, current, 9)); ops.recordStudyActivity(day(0)); const s = fcStore.getCache().settings; return s.current_streak + " " + (s.last_study_date === fcStore.localDateStr(day(0))); };
      check("a study day counts once: the next day adds one, a missed day starts again, a day west of the date line changes nothing", () =>
        record(0, 4) === "4 true" && record(-1, 4) === "5 true" && record(-2, 4) === "1 true" && record(1, 4) === "4 false");
      // The push itself, against an account another device moved on.
      const cfg = window.RaumeStudy.config, lib = window.supabase;
      const account = Object.assign({ user_id: "user-a" }, run(-1, 7, 12)), sent = [];
      let down = false;
      const gone = { error: { message: "offline" }, data: null };
      window.RaumeStudy.config = { url: "https://example.test", anonKey: "x" };
      let auth = null, lost = false, wrapFetch = null;
      window.supabase = { createClient: () => ({ auth: { getSession: () => lost ? Promise.resolve({ data: { session: null } }) : new Promise(() => {}), onAuthStateChange: cb => { auth = cb; } }, from: table => {
        // Only the settings row answers; every other read comes back an error.
        const q = { then: (ok, bad) => Promise.resolve(gone).then(ok, bad) };
        ["select", "eq", "gte", "in", "order", "range", "single", "insert", "update", "delete"].forEach(m => { q[m] = () => q; });
        const settings = table === "flashcard_settings";
        q.maybeSingle = async () => down || !settings ? gone : { data: Object.assign({}, account), error: null };
        // Only streaks are counted: the half-minute preference save can land
        // in here on a slow run.
        q.upsert = patch => settings && !down ? ("current_streak" in patch && sent.push(patch), Object.assign(account, patch), Promise.resolve({ error: null })) : q;
        return q;
      } }) };
      const fakeClient = window.supabase.createClient;
      // The app's own fetch wrapper, kept to send it a refused request.
      window.supabase.createClient = (u, k, o) => { wrapFetch = o && o.global && o.global.fetch; return fakeClient(); };
      const warn = window.console.warn, error = window.console.error, realFetch = window.fetch;
      try {
        fcStore.getCache().pendingSettings = {}; fcStore.saveCache(); // what the days above queued
        ops.initAuth();
        window.console.warn = window.console.error = () => {}; // the account's other tables aren't there to read
        auth("SIGNED_IN", { user: { id: "user-a" } });
        await flush(); await flush();
        const c2 = fcStore.getCache();
        Object.assign(c2.settings, run(-6, 5, 5)); c2.pendingSettings = {};
        down = true;
        ops.recordStudyActivity(day(0));
        await flush(); await flush();
        const waited = sent.length === 0 && c2.pendingSettings.current_streak === 1 && account.longest_streak === 12;
        // The sync chip shows only trouble: the failed push above says so with
        // Sync now; the retry on its way and the sync that lands show nothing.
        const chip = () => document.getElementById("fcSyncChip"), chipText = () => chip().hidden ? "" : chip().querySelector(".fc-sync-chip-text").textContent;
        const syncBtn = () => chip().querySelector(".fc-sync-now");
        const stalled = chipText(), stalledBtn = syncBtn() ? syncBtn().textContent : "";
        down = false;
        if (syncBtn()) syncBtn().click();
        const inFlight = chipText();
        for (let t = 0; t < 50 && Object.keys(c2.pendingSettings).length; t++) await new Promise(r => setTimeout(r, 20));
        check("a device that slept joins the account's streak instead of overwriting it; unread, its streak waits in the queue",
          waited && account.current_streak === 8 && account.longest_streak === 12 && c2.settings.current_streak === 8 && Object.keys(c2.pendingSettings).length === 0);
        check("a sync that fails shows the chip with Sync now; the retry on its way and the sync that lands hide it",
          /^\d+ changes? couldn.t sync$/.test(stalled) && stalledBtn === "Sync now" && inFlight === "" && chipText() === "" && !syncBtn(),
          [stalled, stalledBtn, inFlight, chipText()].join(" | "));
        // The login dies under the app: a refused request finds no session,
        // the chip turns to Sign in and its button opens the sign-in sheet;
        // signing back in hides it.
        lost = true;
        window.fetch = () => Promise.resolve({ status: 401, clone: () => ({ json: () => Promise.resolve({}) }) });
        await wrapFetch("https://example.test/rest/v1/flashcard_settings");
        await flush(); await flush();
        const outText = chipText(), outBtn = syncBtn() ? syncBtn().textContent : "";
        if (syncBtn()) syncBtn().click();
        const sheet = document.querySelector(".tpick.fc-auth .fc-auth-sheet");
        if (sheet) document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        window.fetch = realFetch; lost = false;
        auth("SIGNED_IN", { user: { id: "user-a" } });
        await flush();
        check("a lost login turns the chip to Sign in, which opens the sign-in sheet; signing back in hides it",
          /signed out|Signed out/.test(outText) && outBtn === "Sign in" && !!sheet && chipText() === "",
          [outText, outBtn, !!sheet, chipText()].join(" | "));
      } finally {
        Object.assign(fcStore.getCache().settings, run(null, 0, 0)); fcStore.getCache().pendingSettings = {}; fcStore.saveCache();
        auth("SIGNED_OUT", null);
        window.console.warn = warn; window.console.error = error; window.fetch = realFetch;
        window.RaumeStudy.config = cfg; window.supabase = lib;
      }
    }
    check("the same account coming back keeps its cards and offline outbox", kept);
    check("signing out leaves the guest record alone", guestSafe);
    check("another account starts empty, without the signed-out account's queue", otherEmpty);
    check("signing back in to the same account restores its parked reviews and settings", back && nothingLeft);
    fcStore.setSession(null);
    fcStore.resetCacheForUser(null);
    fcStore.resetKanaCacheForUser(null);
    window.RaumeStudy.flashcards.render();
  }

  console.log("Flashcards: table edits made offline outrank the account's older copy");
  {
    const tc = window.RaumeStudy.tableCustom;
    const before = JSON.stringify(tc.getAll());
    tc.setName(3, "Offline name");
    tc.applyRemote({ "3": { name: "Account name" }, "4": { name: "Other device" } }, true);
    const localWon = tc.nameOf(3) === "Offline name" && tc.nameOf(4) === "Other device";
    tc.applyRemote({ "3": { name: "Account name" } });
    check("unsynced local table edits win the merge; otherwise the account wins", localWon && tc.nameOf(3) === "Account name");
    tc.forget(3); tc.forget(4);
    const prior = JSON.parse(before);
    [3, 4].forEach(id => { if (prior[id] && prior[id].name) tc.setName(id, prior[id].name); });
  }

  console.log("Flashcards: Kana tab");
  check("the kana tables expose the named groups per script with counts", (() => {
    const g = kd.groups();
    return g.length === 14 && g.filter(x => x.script === "hiragana").length === 5
      && g.find(x => x.id === "kata-choon").count === 8
      && g.find(x => x.id === "kata-foreign").count === 14
      && g.find(x => x.id === "hira-gojuon").count === 46
      && g.find(x => x.id === "hira-yoon").count === 33
      && g.find(x => x.id === "kata-dakuten").count === 20
      && g.find(x => x.id === "hira-handakuten").count === 5
      && g.find(x => x.label === "Yōon");
  })());
  const shiItem = kd.itemsFor(["hira-gojuon"]).find(it => it.kana === "し");
  check("a kana item carries its romaji derived from the reading layer", !!shiItem && shiItem.romaji === "shi");
  check("a kana is known once held, as a word's skill: three weeks' stability and a proven recall -- never a first Easy, a same-day repeat or one an Again has followed", (() => {
    const F = window.RaumeStudy.flashcards, kst = F.store, sched = F.scheduling, kc = kst.getKanaCache();
    const was = { cards: kc.cards, proven: kc.proven }, key = shiItem.id + "|k2r", D = 86400000, t = Date.now() - 60 * D;
    const known = () => F.kana.scriptProgress("hiragana").known;
    try {
      kc.cards = {}; kc.proven = { at: 0, reps: -1, ids: {}, live: {} };
      const fresh = { state: 0, stability: 0, last_review: null };
      sched.noteRecall(kc, key, fresh, 4, new Date(t));                   // a first Easy
      kc.cards[key] = { state: 2, stability: 74, reps: 1, lapses: 0, difficulty: 2, last_review: new Date(t).toISOString() };
      const easy = !kc.proven.ids[key] && known() === 0;
      sched.noteRecall(kc, key, kc.cards[key], 3, new Date(t + 23 * 3600000));   // right again, under a day later
      const soon = !kc.proven.ids[key];
      sched.noteRecall(kc, key, kc.cards[key], 3, new Date(t + 2 * D));    // right again, two days later
      const proved = kc.proven.ids[key] === true && known() === 1;
      kc.cards[key].last_review = new Date(t + 2 * D).toISOString();
      sched.noteRecall(kc, key, kc.cards[key], 1, new Date(t + 3 * D));    // then Again
      const lost = !kc.proven.ids[key] && known() === 0;
      return easy && soon && proved && lost;
    } finally { kc.cards = was.cards; kc.proven = was.proven; kst.saveKanaCache(); }
  })());
  check("checking accepts the Hepburn spelling and a common alternate, rejects a wrong one",
    kh.checkKana(shiItem, "shi") && kh.checkKana(shiItem, " SI ") && !kh.checkKana(shiItem, "chi"));
  // Vowel length matters in a reading trainer: unlike the vocab cards, "ii"
  // is not "i". Macron <-> doubled vowel both ways; おう long o accepts
  // ou / oo / ō; but a short vowel never matches a long one.
  const iItem = gojuon.find(it => it.kana === "い");
  const oItem = gojuon.find(it => it.kana === "お");
  check("a short vowel is not a long vowel (い rejects \"ii\", お rejects \"oo\")",
    kh.checkKana(iItem, "i") && !kh.checkKana(iItem, "ii")
    && kh.checkKana(oItem, "o") && !kh.checkKana(oItem, "oo"));
  check("がっこう accepts gakkou / gakkoo / gakkō, rejects gakko",
    !!gakkou && kh.checkKana(gakkou, "gakkou") && kh.checkKana(gakkou, "gakkoo")
    && kh.checkKana(gakkou, "gakkō") && !kh.checkKana(gakkou, "gakko"));
  const sakka = kd.itemsFor(["kata-sokuon"]).find(it => /kk[aā]+$/.test(it.romaji));
  check("a macron long vowel (サッカー) accepts the doubled-vowel typing, rejects the short one",
    !!sakka && kh.checkKana(sakka, "sakkaa") && !kh.checkKana(sakka, "sakka"));
  const zasshi = kd.itemsFor(["hira-sokuon"]).find(it => it.kana === "ざっし");
  const matchi = kd.itemsFor(["kata-sokuon"]).find(it => it.kana === "マッチ");
  check("a sokuon word takes a keyboard's spellings, as word cards do (zassi, macchi), but still needs its small tsu",
    !!zasshi && !!matchi && kh.checkKana(zasshi, "zassi") && kh.checkKana(matchi, "macchi") && kh.checkKana(matchi, "matchi")
    && !kh.checkKana(zasshi, "zasi") && !kh.checkKana(matchi, "machi"));
  const sokuon = kd.itemsFor(["hira-sokuon"]);
  check("sokuon is drilled as short doubled-consonant words, each with its English", sokuon.concat(kd.itemsFor(["kata-sokuon"])).every(it => it.word && it.kana.length > 1 && /[a-z]/.test(it.romaji) && /^[a-z]/.test(it.english)));
  const kohi = kd.itemsFor(["kata-choon"]).find(it => it.kana === "コーヒー");
  check("chōon is drilled in words: コーヒー reads kōhī, takes koohii, rejects kohi",
    !!kohi && kohi.word && kohi.english === "coffee" && kohi.romaji === "kōhī"
    && kh.checkKana(kohi, "koohii") && !kh.checkKana(kohi, "kohi"));
  const foreign = kd.itemsFor(["kata-foreign"]);
  check("foreign sounds read as single syllables (ファ fa, ティ ti, ヴォ vo) and stay out of the basic katakana count",
    foreign.find(it => it.kana === "ファ").romaji === "fa" && foreign.find(it => it.kana === "ティ").romaji === "ti"
    && foreign.find(it => it.kana === "ヴォ").romaji === "vo" && foreign.every(it => it.extra && !it.word)
    && window.RaumeStudy.flashcards.kana.scriptProgress("katakana").total === 104);

  document.querySelector('.fc-tab[data-tab="kana"]').click();
  check("the Kana tab opens on its study card: the count, Start (or Continue) and a Groups row naming the group",
    !!document.querySelector("#fcPanelKana .fc-kana-now .fc-viz-title") && /^\d+$/.test(document.querySelector("#fcPanelKana .fc-kana-now .fc-home-num").textContent)
    && /^(Start|Continue)$/.test((document.getElementById("fcKanaStart") || {}).textContent) && document.getElementById("fcKanaGroupsValue").textContent === "Hiragana gojūon"
    && !document.querySelector("#fcPanelKana .tpick-row"));
  const kanaSheetCb = g => document.querySelector('.fc-kana-sheet .tpick-row[data-group="' + g + '"]');
  const kanaOn = g => kanaSheetCb(g).getAttribute("aria-pressed") === "true";
  document.getElementById("fcKanaGroups").click();
  check("Groups opens a sheet of the 14 groups under Hiragana, Katakana and Pairs", document.querySelectorAll(".fc-kana-sheet .tpick-row").length === 14
    && [...document.querySelectorAll(".fc-kana-sheet .tpick-cat")].map(h => h.textContent).join() === "Hiragana,Katakana,Pairs"
    && !kanaOn("pair-sokuon") && !kanaOn("pair-long"));
  check("hiragana gojūon is on by default, ticked with the Tables sheet's tick", kanaOn("hira-gojuon") && !!kanaSheetCb("hira-gojuon").querySelector(".tpick-check svg")
    && !kanaSheetCb("hira-dakuten").querySelector(".tpick-check svg"));
  {
    const kgrid = () => [...document.querySelectorAll("#fcPanelKana .fc-kgrid-k")];
    const k0 = kgrid();
    check("the Kana tab shows the hiragana gojūon chart, every kana new",
      k0.length === 46 && k0[0].textContent === "あ" && k0[45].textContent === "ん" && k0.every(k => k.classList.contains("fc-kgrid-new")));
    check("each group row previews its kana", kanaSheetCb("hira-gojuon").querySelector(".fc-kana-group-pv").textContent === "あ か さ た な"
    && kanaSheetCb("kata-yoon").querySelector(".fc-kana-group-pv").textContent === "キャ シュ チョ");
  check("every group's sample is made of that group's own kana", (() => {
    const kd = window.RaumeStudy.flashcards.kanaData, all = kd.allItems();
    return kd.groups().every(g => g.sample && g.sample.split(" ").every(k => all[g.id].some(it => it.kana === k)));
  })());
    document.querySelector('#fcPanelKana .fc-kana-chart-seg button[data-script="katakana"]').click();
    check("no Practised or Reading speed list before any kana is practised", !document.querySelector("#fcPanelKana .fc-kana-stats"));
    check("Progress's ⓘ holds the ring legend, hidden until tapped", (() => {
      const info = document.querySelector('#fcPanelKana .set-info[aria-label="About Progress"]'), legend = document.getElementById("fcKanaLegend");
      if (!info || !legend || !legend.hidden) return false;
      info.click();
      const shown = !legend.hidden && /full when known/.test(legend.textContent);
      info.click();
      return shown;
    })());
    check("the chart's segment switches it to katakana", kgrid()[0].textContent === "ア" && kgrid().length === 46);
    document.querySelector('#fcPanelKana .fc-kana-chart-seg button[data-script="hiragana"]').click();
    check("a tap on a chart kana opens the word rows' menu; Mark as known rings it known and keeps it out of the drill, and the mark comes off", (() => {
      const kana = window.RaumeStudy.flashcards.kana, kk = window.RaumeStudy.knownKanji, id = "hira-gojuon:あ";
      const total0 = kana.summary().total, inQueue = () => kana.summary().total === total0;
      const before = total0 > 0;
      kgrid()[0].click();
      const item = document.querySelector('.row-menu .row-menu-item[data-act="known"]');
      const menuOk = !!item && item.textContent === "Mark as known" && document.querySelector(".row-menu .row-menu-jp").textContent === "あ";
      item.click();
      const marked = kk.isKnown(id) && !document.querySelector(".row-menu") && kgrid()[0].classList.contains("fc-kgrid-known") && !inQueue();
      kgrid()[0].click();
      const off = document.querySelector('.row-menu .row-menu-item[data-act="known"]');
      const offOk = !!off && off.textContent === "Remove Known mark";
      off.click();
      return before && menuOk && marked && offOk && !kk.isKnown(id) && kgrid()[0].classList.contains("fc-kgrid-new") && inQueue();
    })());
  }
  // A tick re-renders the card behind the sheet, which stays open.
  kanaSheetCb("hira-gojuon").click();
  check("clearing every group hides Start and says why", !document.getElementById("fcKanaStart")
    && /choose a group/i.test(document.getElementById("fcKanaSummary").textContent) && document.getElementById("fcKanaGroupsValue").textContent === "None");
  kanaSheetCb("hira-dakuten").click();
  check("the Groups row names the groups ticked", document.getElementById("fcKanaGroupsValue").textContent === "Hiragana dakuten");
  kanaSheetCb("hira-dakuten").click();
  kanaSheetCb("hira-gojuon").click();
  check("re-selecting a group brings Start back, the note gone", !!document.getElementById("fcKanaStart") && kanaOn("hira-gojuon")
    && !document.getElementById("fcKanaSummary"));
  document.querySelector(".fc-kana-sheet .tpick-scrim").click();
  check("a tap outside closes the Groups sheet, which saves as I tick", !document.querySelector(".fc-kana-sheet"));
  check("the group choice is saved to its own key", /hira-gojuon/.test(readLocalStorage("raume-kana-v1") || ""));
  {
    // The day's new kana used up, nothing due: Learn 5 more instead of Start.
    const kst = window.RaumeStudy.flashcards.store, kc = kst.getKanaCache(), was = kc.day;
    kc.day = { date: kst.studyDateStr(new Date()), count: kc.fsrs.new_per_day, extra: 0 };
    window.RaumeStudy.flashcards.render();
    const learn = document.getElementById("fcKanaLearnMore");
    check("with the day's kana done, the card offers Learn 5 more in Start's place", !document.getElementById("fcKanaStart")
      && !!learn && learn.textContent === "Learn 5 more" && /All done/.test(document.getElementById("fcKanaSummary").textContent));
    learn.click();
    check("...which opens a drill of five new kana, for today only", !!document.querySelector("#fcPanelKana .fc-review-card .fc-prompt-kana")
      && kc.day.extra === 5);
    window.RaumeStudy.flashcards.kana.clearSession();
    kc.day = was;
    window.RaumeStudy.flashcards.render();
  }

  // --- Pairs: っ and long vowels told apart. ---
  await (async () => {
    const F = window.RaumeStudy.flashcards, kd = F.kanaData, kst = F.store, kc = kst.getKanaCache(), hooks = F.kana.__testHooks;
    const speech = window.RaumeStudy.shared.speech, realHasClip = speech.hasClip, realRandom = window.Math.random, realSpeak = speech.speak;
    // The recordings as the deploy lists them (this page loads none).
    const clips = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, "..", "audio/manifest.json"), "utf8")));
    const clipHash = t => { let h = 0x811c9dc5; for (const c of "v1|" + t) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); };
    const hasClip = t => clips.has(clipHash(t));
    const v = window.RaumeStudy.vocab, all = kd.allItems(), pairs = all["pair-sokuon"].concat(all["pair-long"]);
    const rowOf = id => { for (const t of window.RaumeStudy.data.vocabularyTables) { const r = t.rows.find(x => x.id === id); if (r) return r; } return null; };
    const fold = k => window.RaumeStudy.shared.toHiragana(k);
    // Told apart only by っ or a long vowel: the same kana once those are taken out.
    const bare = k => { const h = fold(k).replace(/[っー]/g, ""); return h.replace(/([あいうえお])(?=\1)|(?<=[おこそとのほもよろごぞどぼぽょ])う|(?<=[えけせてねへめれげぜでべぺ])い/g, "").replace(/(?<=[かさたなはまやらわがざだばぱゃ])あ|(?<=[きしちにひみりぎじぢびぴ])い|(?<=[くすつぬふむゆるぐずづぶぷゅ])う|(?<=[けせてねへめれげぜでべぺ])え|(?<=[こそとのほもよろごぞどぼぽょ])お/g, ""); };
    check("pairs: 22 pairs in two groups, two cards each, every word a raume row read as its kana, its twin the other card",
      all["pair-sokuon"].length === 8 && all["pair-long"].length === 36 && kd.groups().find(g => g.id === "pair-long").count === 18
      && new Set(pairs.map(it => it.id)).size === 44 && pairs.every(it => {
        const r = rowOf(it.vocabId), twin = pairs.find(x => x.id === it.twinId);
        const forms = r ? (r.jp ? [r.jp] : r.forms.map(f => f.jp)) : [];
        return forms.some(jp => v.jpReadingOf(jp) === it.kana) && it.english === r.english && twin && twin.twinId === it.id && twin.pair === it.pair
          && twin.kana === it.twin.kana && it.kana !== twin.kana && it.script === "pairs" && it.word;
      }));
    check("...each pair differs only by っ or a long vowel", pairs.every(it => bare(it.kana) === bare(it.twin.kana)));
    check("...every word plays its own recording: said as the kana shown, and the manifest has it",
      pairs.every(it => it.spoken.split("|")[0] === it.kana && hasClip(it.spoken)));

    const was = { cards: kc.cards, day: kc.day, groups: kc.groups, times: kc.times, proven: kc.proven };
    const now = new Date(), today = kst.studyDateStr(now), hira = F.kana.scriptProgress("hiragana");
    try {
      // New pair cards come from their own allowance, never New kana a day.
      kc.cards = {}; kc.times = {}; kc.groups = ["hira-gojuon", "pair-long", "pair-sokuon"];
      kc.day = { date: today, count: kc.fsrs.new_per_day, extra: 0 };
      let q = hooks.buildQueue(now);
      check("pairs have their own daily new cards: dealt with the day's new kana spent, and no more than that limit",
        q.length === hooks.PAIR_NEW_PER_DAY && q.every(u => u.item.pair));
      check("...one card of a pair a session", new Set(q.map(u => u.item.pair)).size === q.length);
      // Five pair cards met today -- here, or on another device (its row's created_at).
      const metAt = (key, field, t) => { kc.cards[key] = { state: 1, stability: 1, difficulty: 5, reps: 1, lapses: 0, scheduled_days: 0, learning_steps: 1, due: new Date(+now + 864e5).toISOString(), last_review: t, [field]: t }; };
      const others = pairs.filter((it, i) => i % 2 === 0).slice(0, 5);
      const freshAt = t => hooks.buildQueue(t).filter(u => u.item.pair && !kst.getKanaCache().cards[u.item.id + "|k2r"]).length;
      others.forEach((it, i) => metAt(it.id + "|k2r", i < 3 ? "introduced" : "created_at", now.toISOString()));
      check("...and none once five are met today, here or on another device", freshAt(now) === 0);
      // The study day starts at 4am: at 3:30 the evening's five still count; the next study day they don't.
      const start = kst.studyDayStart(now);
      kc.cards = {};
      others.forEach(it => metAt(it.id + "|k2r", "introduced", new Date(+start + 18 * 3600e3).toISOString()));
      check("...counted by the 4am study day, not the calendar day",
        freshAt(new Date(+start + 23.5 * 3600e3)) === 0 && freshAt(new Date(+start + 24.5 * 3600e3)) === hooks.PAIR_NEW_PER_DAY);
      kc.cards = {}; kc.day = { date: today, count: 0, extra: 0 };
      check("...while the new kana still come from theirs", hooks.buildQueue(now).filter(u => !u.item.pair).length === kc.fsrs.new_per_day);
      // A pair's twin answered today waits for tomorrow, unless it's in its learning steps.
      const [a, b] = [all["pair-long"][0], all["pair-long"][1]], D = 86400000;
      kc.groups = ["pair-long"];
      kc.cards = {
        [a.id + "|k2r"]: { state: 2, stability: 10, difficulty: 5, reps: 3, lapses: 0, scheduled_days: 10, learning_steps: 0, due: new Date(+now + 10 * D).toISOString(), last_review: now.toISOString() },
        [b.id + "|k2r"]: { state: 2, stability: 10, difficulty: 5, reps: 3, lapses: 0, scheduled_days: 10, learning_steps: 0, due: new Date(now - D).toISOString(), last_review: new Date(now - 11 * D).toISOString() }
      };
      check("...a card whose twin was answered today waits", !hooks.buildQueue(now).some(u => u.item.pair === a.pair));
      kc.cards[b.id + "|k2r"].state = 3;
      check("...unless it's relearning", hooks.buildQueue(now).filter(u => u.item.pair === a.pair).map(u => u.item.id).join() === b.id);

      // The card: listen, two words, nothing written about the answer.
      kc.cards = {}; kc.day = { date: today, count: 3, extra: 0 }; kc.groups = ["pair-long"];
      const kanaNums = () => JSON.stringify([F.kana.scriptProgress("hiragana"), F.kana.scriptProgress("katakana"), F.kana.speed()]);
      const nums0 = kanaNums(), said = [];
      speech.speak = t => said.push(t);
      speech.hasClip = hasClip;
      const pane = () => document.getElementById("fcPanelKana"), prompt = () => pane().querySelector(".fc-prompt");
      const tiles = () => [...pane().querySelectorAll(".fc-pair-choice")];
      // Start, play it, and find the word heard and where it sits.
      const open = async (r) => {
        window.Math.random = () => r;
        F.kana.clearSession(); kst.saveKanaCache(); F.render();
        document.getElementById("fcKanaStart").click(); await flush();
        const shownText = prompt().textContent;
        pane().querySelector(".fc-ls-play").click();
        const word = pairs.find(it => it.spoken === said[said.length - 1] && tiles().some(t => t.dataset.kana === it.kana));
        return { word, at: tiles().findIndex(t => t.dataset.kana === word.kana), shownText };
      };
      const realPrefetch = speech.prefetch, fetchedAtStart = [];
      speech.prefetch = texts => { fetchedAtStart.push(texts); return new Promise(() => {}); };
      const one = await open(0.9);
      speech.prefetch = realPrefetch;
      check("starting pairs fetches each pair card's two recordings, without waiting for them",
        fetchedAtStart.length === 1 && fetchedAtStart[0].length >= 2 && fetchedAtStart[0].indexOf(one.word.spoken) !== -1
        && fetchedAtStart[0].indexOf(one.word.twin.spoken) !== -1 && tiles().length === 2);
      check("a pair card plays its word and shows it and its twin as tiles, the form hidden, nothing of the answer written",
        !!one.word && tiles().length === 2 && tiles().some(t => t.dataset.kana === one.word.twin.kana) && document.getElementById("fcKanaForm").hidden
        && !/[ぁ-んァ-ン]/.test(one.shownText) && !tiles().some(t => t.querySelector(".fc-ls-choice-en")));
      const two = await open(0.1);
      check("...which side the heard word takes is drawn afresh each time", one.at === 0 && two.at === 1);
      // Tap the other word: Again, both marked, both meanings shown.
      const word = two.word, wrongTile = tiles().find(t => t.dataset.kana !== word.kana), rightTile = tiles().find(t => t.dataset.kana === word.kana);
      document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "1", bubbles: true, cancelable: true }));
      check("tapping (or pressing 1 for) the other word: it ✕, the heard one ✓, both with their English, Again picked",
        wrongTile.classList.contains("fc-mt-wrong") && rightTile.classList.contains("fc-mt-right") && tiles().every(t => !!t.querySelector(".fc-ls-choice-en"))
        && !!wrongTile.querySelector(".fc-fb-mark") && pane().querySelector(".fc-rating-pick").dataset.rating === "again"
        && pane().querySelector(".fc-stage-expected").textContent === word.romaji);
      pane().querySelector('.fc-rating-btn[data-rating="again"]').click();
      check("rating a new pair card counts it among the day's pairs, never the day's new kana, and keeps no reading time",
        kc.cards[word.id + "|k2r"].introduced === kc.cards[word.id + "|k2r"].last_review && kc.day.count === 3 && !kc.times[word.id]);
      check("...pair cards stay out of the kana counts and reading speed", kanaNums() === nums0);
      window.Math.random = realRandom;
      F.kana.clearSession();
      // No recordings: the English names the word to pick.
      speech.hasClip = () => false;
      kc.cards = {}; kc.day = { date: today, count: 0, extra: 0 };
      F.render(); document.getElementById("fcKanaStart").click(); await flush();
      const vt = tiles().map(t => t.dataset.kana), vw = pairs.find(it => vt.includes(it.kana) && prompt().textContent.indexOf(it.english) === 0);
      check("without both recordings the card asks by meaning: the English, no speaker, no kana in the prompt",
        !pane().querySelector(".fc-ls-play") && !!vw && vt.includes(vw.twin.kana) && !/[ぁ-んァ-ン]/.test(pane().querySelector(".fc-prompt").textContent));
      tiles().find(t => t.dataset.kana === vw.kana).click();
      check("...the right word: ✓ and Good picked", tiles().find(t => t.dataset.kana === vw.kana).classList.contains("fc-mt-right")
        && !pane().querySelector(".fc-mt-wrong") && pane().querySelector(".fc-rating-pick").dataset.rating === "good");
      F.kana.clearSession();
      // A pair card met yesterday, in its learning steps: a review today keeps the day it was met.
      const yday = new Date(+now - 864e5).toISOString();
      kc.cards = {}; kc.day = { date: today, count: 0, extra: 0 };
      pairs.forEach(it => { metAt(it.id + "|k2r", "introduced", yday); Object.assign(kc.cards[it.id + "|k2r"], { created_at: yday, due: yday }); });
      kst.saveKanaCache(); F.render(); document.getElementById("fcKanaStart").click(); await flush();
      tiles()[0].click(); pane().querySelector(".fc-rating-pick").click();
      const again = Object.keys(kc.cards).filter(k => kc.cards[k].last_review !== yday);
      check("...a later review keeps when the card was met, so it never frees a new pair",
        again.length === 1 && kc.cards[again[0]].introduced === yday && kc.cards[again[0]].created_at === yday);
      F.kana.clearSession();
      // Met today, then a reload: the day's new pairs stay spent.
      kc.cards = {};
      others.forEach(it => metAt(it.id + "|k2r", "introduced", now.toISOString()));
      kst.saveKanaCache(); kst.loadKanaCache();
      check("...and a reload keeps the day's five new pairs spent", kst.getKanaCache() !== kc && freshAt(now) === 0);
    } finally {
      speech.hasClip = realHasClip; speech.speak = realSpeak; window.Math.random = realRandom;
      Object.assign(kst.getKanaCache(), was);
      kst.saveKanaCache();
      F.render();
    }
  })();

  check("the picker has no direction choice -- kana -> romaji is the only drill",
    !document.querySelector("#fcPanelKana .fc-kana-dir-cb") && !/Romaji → kana/.test(document.getElementById("fcPanelKana").textContent));

  // --- kana -> romaji: the typed drill. ---
  document.getElementById("fcKanaStart").click();
  check("Study now opens a kana review card", !!document.querySelector("#fcPanelKana .fc-review-card .fc-prompt-kana"));
  const kanaGlyph = document.querySelector("#fcPanelKana .fc-prompt-kana").textContent;
  const kanaInput = document.getElementById("fcKanaInput");
  check("the kana answer field is named with its prompt for a screen reader",
    (kanaInput.getAttribute("aria-label") || "").indexOf(kanaGlyph) !== -1);
  kanaInput.value = window.RaumeStudy.kanaRomaji.toRomaji(kanaGlyph);
  kanaInput.focus();
  document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  check("a correct reading is marked correct with four FSRS-timed ratings", (() => {
    const p = document.getElementById("fcPanelKana");
    return !!p.querySelector(".fc-verdict-ok") && p.querySelectorAll(".fc-rating-btn").length === 4
      && [...p.querySelectorAll(".fc-rating-interval")].every(e => e.textContent.length > 0);
  })());
  check("the checked kana result is focusable and announces the outcome", (() => {
    const res = document.querySelector("#fcPanelKana .fc-review-verdict");
    return !!res && res.getAttribute("tabindex") === "-1" && /^(Correct( in [\d.]+ s)?|Not quite)\./.test(res.getAttribute("aria-label") || "");
  })());
  check("checking updates the kana card in place -- same <input> node, focus kept", () =>
    document.getElementById("fcKanaInput") === kanaInput
    && document.activeElement === kanaInput
    && document.querySelector("#fcPanelKana .fc-review-dynamic")?.getAttribute("aria-live") === "polite");
  check("a right kana read on sight shows its time and highlights Easy for Return", (() => {
    const p = document.getElementById("fcPanelKana"), picks = p.querySelectorAll(".fc-rating-pick");
    return /^\d+\.\d s$/.test(p.querySelector(".fc-stage-time")?.textContent || "")
      && picks.length === 1 && picks[0].dataset.rating === "easy";
  })());
  check("reading speed sets the rating: fast Easy, steady Good, slow Hard, longer readings get more time", (() => {
    const r = window.RaumeStudy.flashcards.kana.__testHooks.speedRating, a = { romaji: "a" }, kitte = { romaji: "kitte" };
    return r(a, 1000) === "Easy" && r(a, 2500) === "Good" && r(a, 4000) === "Hard"
      && r(kitte, 2500) === "Easy" && r(kitte, 5500) === "Good" && r(kitte, 7000) === "Hard";
  })());
  // Return after a right answer takes the highlighted rating.
  document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  check("Return after a right answer rates it and advances to the next card", /2 \/ /.test(document.querySelector("#fcPanelKana .fc-review-progress").textContent));
  check("rating advances the kana card in place too -- the answer field survives", () =>
    document.getElementById("fcKanaInput") === kanaInput
    && document.querySelectorAll("#fcPanelKana .fc-rating-btn").length === 0
    && !kanaInput.classList.contains("fc-answer-locked"));
  check("a right answer's time is kept for the kana's reading speed", (() => {
    const sp = window.RaumeStudy.flashcards.kana.speed();
    return !!sp && sp.timed >= 1 && sp.ms >= 0 && Array.isArray(sp.slow);
  })());
  check("a miss sets the kana I read beside the one shown, each with its romaji", (() => {
    const shown = document.querySelector("#fcPanelKana .fc-prompt-kana").textContent;
    const typed = shown === "ぬ" ? "ne" : "nu";
    kanaInput.value = typed;
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    const cells = document.querySelectorAll("#fcPanelKana .fc-prompt-kana .fc-kana-cell");
    return !!document.querySelector("#fcPanelKana .fc-verdict-bad") && cells.length === 2
      && cells[0].firstChild.textContent === shown
      && cells[1].classList.contains("fc-kana-mine") && cells[1].textContent === (typed === "nu" ? "ぬnu" : "ねne");
  })());
  check("the reviewed kana is now an FSRS card in local storage", /"reps":1/.test(readLocalStorage("raume-kana-v1") || ""));
  document.querySelector("#fcPanelKana .fc-study-bar .fc-xw-title").click();
  check("ending shows a wrap-up: kana right of kana studied, each kana a tile", (() => {
    const done = document.querySelector("#fcPanelKana .fc-session-done");
    const m = done && /^(\d+) \/ (\d+)$/.exec(done.querySelector(".fc-session-done-title").textContent);
    return !!m && +m[2] === done.querySelectorAll(".fc-done-tile").length;
  })());
  document.getElementById("fcKanaBack").click();

  check("Done returns to the study card", !!document.querySelector("#fcPanelKana .fc-kana-now") && !!document.getElementById("fcKanaGroups"));
  check("the chart rings the kana just practised", !!document.querySelector("#fcPanelKana .fc-kgrid-k:not(.fc-kgrid-new)"));
  check("the Kana tab lists each script practised and reading speed", (() => {
    const heads = [...document.querySelectorAll("#fcPanelKana .list-head")].map(h => h.textContent);
    const lists = document.querySelectorAll("#fcPanelKana .fc-kana-stats");
    return heads.join() === "Progress,Practised,Reading speed" && lists.length === 2
      && [...lists[0].querySelectorAll(".list-row")].every(r => /^\d+ of 104$/.test(r.querySelector(".list-value").textContent) && !!r.querySelector(".fc-bar"))
      && /^\d+\.\d s a kana$/.test(lists[1].querySelector(".list-value").textContent);
  })());

  // Guest mode keeps no sync outbox -- its local kana cache is the record,
  // exactly like the guest vocab cache. (The signed-in path -- kana_cards /
  // kana_review_logs, the offline outbox -- needs a live Supabase project and
  // is covered by the manual checklist in docs/supabase-setup.md.)
  const kanaStore = window.RaumeStudy.flashcards.store;
  const kanaDataOps = window.RaumeStudy.flashcards.dataOps;
  check("the kana cache is exposed from the store, guest key, no queued reviews", (() => {
    const kc = kanaStore.getKanaCache();
    return !!kc && Array.isArray(kc.logsOutbox) && kc.logsOutbox.length === 0
      && kanaDataOps.kanaPendingCount() === 0;
  })());
  // The signed-in key exists (the sign-in/out checks above reset it to an
  // empty account cache), but no reviewed card may ever land in it.
  check("guest reviews land in raume-kana-v1, never a signed-in cache key",
    /"reps":1/.test(readLocalStorage("raume-kana-v1") || "")
    && Object.keys((JSON.parse(readLocalStorage("raume-kana-cache-v1") || "{}").cards) || {}).length === 0);

  }
  if (want("games")) {
  if (!want("flashcards")) {
    // Alone, this area starts where the flashcards area leaves the page:
    // on Practice, in guest mode (with its starter deck).
    document.querySelector('#siteNav .site-nav-link[data-page="flashcards"]').click();
    await flush();
    document.getElementById("fcUseGuest").click();
    await flush();
  }
  console.log("Flashcards: Crosswords (Puzzles) tab");
  const xw = window.RaumeStudy.flashcards.crosswords.__testHooks;
  // A game word with its romaji still covered (spokenWordHtml): tap to see it.
  const roCovered = el => !!el.querySelector(".fc-ro-cell[aria-expanded=\"false\"] .fc-ro-hid");
  // Each tab opens on its setup screen: xwSetup goes back to it from play,
  // xwStart presses Start (when there are words enough). xwPick changes one
  // setting there and starts again.
  const xwPanel = () => document.querySelector("#flashcardsPage .fc-tabpanel:not([hidden])");
  const xwSetup = () => { const back = xwPanel().querySelector("#fcXwBack"); if (back) back.click(); };
  const xwStart = () => { const go = xwPanel().querySelector("#fcGsStart"); if (go && !go.disabled) go.click(); };
  const xwPick = (name, value) => {
    xwSetup();
    if (name === "mode") {
      const radio = xwPanel().querySelector('.fc-gs-radio[value="' + value + '"]');
      radio.checked = true;
      radio.dispatchEvent(new window.Event("change", { bubbles: true }));
    } else {
      // The row opens its menu; the option picks and closes it.
      xwPanel().querySelector('.fc-gs-pick[data-pick="' + name + '"]').click();
      xwPanel().querySelector('.fc-gs-opt[data-pick="' + name + '"][data-value="' + value + '"]').click();
    }
    xwStart();
  };
  // Words from is a checklist sheet: tick / untick one row ("flashcards" or
  // a table id), or set the whole pick (["id", ...] or "flashcards") and tap outside.
  const xwTick = (key, on) => {
    const cb = xwPanel().querySelector(key === "flashcards" ? '#fcXwTablePicker input[data-source="flashcards"]' : '#fcXwTablePicker input[data-table-id="' + key + '"]');
    cb.checked = on;
    cb.dispatchEvent(new window.Event("change", { bubbles: true }));
  };
  const xwSource = pick => {
    xwSetup();
    xwPanel().querySelector("#fcXwSource").click();
    if (pick === "flashcards") xwTick("flashcards", true);
    else {
      pick.forEach(id => xwTick(String(id), true));
      xw.state.tables.map(String).filter(id => !pick.map(String).includes(id)).forEach(id => xwTick(id, false));
    }
    xwPanel().querySelector(".fc-xw-scrim").click();
    xwStart();
  };
  check("the tab reads \"Puzzles\", not the internal \"crosswords\" key", document.querySelector('.fc-tab[data-tab="crosswords"]').textContent.trim() === "Puzzles");
  check("hiragana <-> katakana conversion is offset-based and round-trips (the long vowel mark ー is untouched)",
    xw.toKatakana("さくら") === "サクラ" && xw.toHiragana("サクラ") === "さくら"
    && xw.toHiragana("コーヒー") === "こーひー" && xw.scriptedAnswer("さくら", "katakana") === "サクラ"
    && xw.scriptedAnswer("さくら", "native") === "さくら");
  check("romaji folding takes the first alternative, drops a counter's ~, spells long vowels out (never drops them), and strips everything but a-z",
    xw.foldRomajiForGrid("kōhī") === "koohii" && xw.foldRomajiForGrid("kaeru / kaerimasu") === "kaeru"
    && xw.foldRomajiForGrid("~hon") === "hon" && xw.foldRomajiForGrid("O-namae wa?") === "onamaewa"
    && xw.foldRomajiForGrid("budō", "ぶどう") === "budou" && xw.foldRomajiForGrid("kōhī", "コーヒー") === "koohii"
    && xw.foldRomajiForGrid("ōkii", "おおきい") === "ookii" && xw.foldRomajiForGrid("wa", "は") === "wa");
  // Sentence tables (Everyday Sentences is the largest) give no grid words.
  check("given a whole pool and a size, the builder swaps in words that cross until it reaches that size -- not a pre-picked handful that mostly doesn't", (() => {
    const biggest = window.RaumeStudy.data.vocabularyTables.filter(t => t.tableClass !== "vocab-sentences").sort((a, b) => b.rows.length - a.rows.length)[0];
    const pool = xw.tableWordPool([biggest.id]).filter(w => w.romaji).map(w => ({ id: w.id, clue: w.clue, answer: w.romaji }));
    if (pool.length < 30) return false; // the largest table should comfortably clear this
    return [0, 1, 2].every(() => xw.buildGrid(pool, false, 12).placements.length === 12);
  })());
  check("a clue that gives its answer away is dropped: the answer written in the clue, or a loanword whose English is the word",
    xw.isGiveaway("さけ", "sake", "Japanese sake") && xw.isGiveaway("コーラ", "kora", "cola")
    && xw.isGiveaway("コーヒー", "kohi", "coffee") && xw.isGiveaway("ジュース", "jusu", "juice")
    && xw.isGiveaway("ビール", "biru", "beer") && xw.isGiveaway("フォーク", "foku", "fork") && xw.isGiveaway("ソース", "sosu", "sauce")
    && xw.isGiveaway("トイレットペーパー", "toirettopepa", "toilet paper") && !xw.isGiveaway("キャベツ", "kyabetsu", "cabbage")
    && !xw.isGiveaway("こうちゃ", "kocha", "black tea") && !xw.isGiveaway("みず", "mizu", "water")
    && !xw.isGiveaway("ナイフ", "naifu", "fork"));
  check("the word pool only ever offers pure kana, 2-10 characters, one entry per word", (() => {
    const biggest = window.RaumeStudy.data.vocabularyTables.filter(t => t.tableClass !== "vocab-sentences").sort((a, b) => b.rows.length - a.rows.length)[0];
    const pool = xw.tableWordPool([biggest.id]);
    const seen = new Set(), index = window.RaumeStudy.flashcards.vocabIndex.getVocabIndex();
    return pool.length > 0 && pool.every(w => {
      const key = w.answer + "|" + index[w.id].jpPlain;
      if (seen.has(key)) return false;
      seen.add(key);
      return /^[ぁ-ゖァ-ー]+$/.test(w.answer) && w.answer.length >= 2 && w.answer.length <= 10;
    });
  })());

  check("Flashcards-sourced games lean toward words you're still learning: new words come up clearly more often than long-held ones", (() => {
    const cards = window.RaumeStudy.flashcards.store.getCache().cards;
    const saved = Object.assign({}, cards);
    Object.keys(cards).forEach(k => { delete cards[k]; });
    // The longest table of plain words -- verbs have no single written form,
    // so a Match in the written script can't use them.
    const biggest = window.RaumeStudy.data.vocabularyTables.filter(t => t.tableClass !== "vocab-sentences" && t.rows.every(r => r.type === "word")).sort((a, b) => b.rows.length - a.rows.length)[0];
    const ids = xw.tableWordPool([biggest.id]).slice(0, 20).map(w => w.id);
    ids.forEach((id, i) => {
      cards[id + ":jp-en"] = { id: id + ":jp-en", vocabId: id, direction: "jp-en", active: true,
        state: i < 10 ? 0 : 2, stability: i < 10 ? 0 : 60 };
      // Made with every word, but its type is off: it must not count.
      cards[id + ":en-wr"] = { id: id + ":en-wr", vocabId: id, direction: "en-wr", active: true, state: 0, stability: 0 };
    });
    const pool = xw.flashcardsWordPool();
    const weightsOk = pool.length === 20 && pool.every(w => w.weight === (ids.indexOf(w.id) < 10 ? 3 : 1));
    let fresh = 0, mastered = 0;
    for (let n = 0; n < 400; n++) xw.weightedOrder(pool).slice(0, 5).forEach(w => { if (w.weight === 3) fresh++; else mastered++; });
    // ...and the weights survive into what the game builders are given.
    const st = xw.state, was = { source: st.source, mode: st.mode, script: st.script, size: st.size, puzzle: st.puzzle, poolCount: st.poolCount, notes: st.notes };
    Object.assign(st, { source: "flashcards", mode: "match", script: "native", size: 20 });
    xw.generate();
    const carried = st.puzzle.placements.length > 0 && st.puzzle.placements.every(w => w.weight === 3 || w.weight === 1);
    Object.assign(st, was);
    Object.keys(cards).forEach(k => { delete cards[k]; });
    Object.assign(cards, saved);
    const tableUnweighted = xw.tableWordPool([biggest.id]).every(w => w.weight === undefined);
    return weightsOk && carried && fresh > mastered * 2 && mastered > 100 && tableUnweighted;
  })());
  check("known words come last in every puzzle and word game: none while the others can fill it, then only as many as are missing", (() => {
    const st = xw.state, sched = window.RaumeStudy.flashcards.scheduling, real = sched.masteredVocab;
    const was = { source: st.source, tables: st.tables, lessons: st.lessons, mode: st.mode, script: st.script, size: st.size, puzzle: st.puzzle, poolCount: st.poolCount, started: st.started, levels: st.levels };
    const roomy = window.RaumeStudy.data.vocabularyTables.filter(t => t.tableClass !== "vocab-kanji" && t.tableClass !== "vocab-sentences")
      .map(t => ({ id: t.id, words: xw.tableWordPool([t.id]).filter(w => /^[ぁ-ゖー]+$/.test(w.answer)) }))
      .sort((a, b) => b.words.length - a.words.length)[0];
    const learning = new Set(roomy.words.slice(0, 25).map(w => w.id));
    sched.masteredVocab = () => Object.fromEntries(xw.tableWordPool([roomy.id]).filter(w => !learning.has(w.id)).map(w => [w.id, true]));
    Object.assign(st, { source: "table", tables: [roomy.id], lessons: {}, script: "hiragana", levels: [], started: false });
    const knownIn = (mode, size) => {
      Object.assign(st, { mode, size }); xw.generate();
      return [st.puzzle.placements.filter(w => !learning.has(w.id)).length, st.puzzle.placements.length];
    };
    const none = ["crossword", "arroword", "wordsearch", "match", "listening"].map(m => knownIn(m, 10));
    const some = ["wordsearch", "match"].map(m => knownIn(m, 30));
    st.mode = "wordchain"; xw.generate();
    const start = learning.has(st.puzzle.start.id);
    sched.masteredVocab = real;
    Object.assign(st, was);
    const ok = roomy.words.length >= 35 && start && none.every(r => r[0] === 0 && r[1] === 10) && some.every(r => r[1] === 30 && r[0] >= 5 && r[0] <= 8);
    if (!ok) console.log("known last:", roomy.words.length, start, JSON.stringify(none), JSON.stringify(some));
    return ok;
  })());
  check("each new puzzle is a fresh pick: the last puzzle's words sit out (whatever the style) while the pool has others, and setup's recounts don't count as played", (() => {
    const st = xw.state, was = { source: st.source, tables: st.tables, mode: st.mode, script: st.script, size: st.size, puzzle: st.puzzle, poolCount: st.poolCount, started: st.started, levels: st.levels };
    const roomy = (window.RaumeStudy.data.vocabularyTables || []).filter(t => t.tableClass !== "vocab-kanji")
      .map(t => ({ t, n: xw.tableWordPool([t.id]).filter(w => /^[ぁ-ゖー]+$/.test(w.answer)).length }))
      .sort((a, b) => b.n - a.n)[0];
    Object.assign(st, { source: "table", tables: [roomy.t.id], script: "hiragana", size: 10, levels: [], started: true });
    const ids = () => st.puzzle.placements.map(w => w.id);
    let shared = 0;
    const modes = ["crossword", "wordsearch", "arroword", "wordsearch", "crossword", "wordsearch"];
    st.mode = modes[0]; xw.generate();
    let last = ids();
    modes.slice(1).forEach(m => { st.mode = m; xw.generate(); const now = ids(); shared += now.filter(id => last.includes(id)).length; last = now; });
    // A setup recount (not started) leaves the last played words in place.
    st.started = false; xw.generate(); st.started = true; xw.generate();
    const afterSetup = ids().filter(id => last.includes(id)).length;
    Object.assign(st, was);
    return roomy.n >= 30 && shared <= 5 && afterSetup <= 2;
  })());

  // Three short words, each sharing a letter directly with the longest (so
  // every one connects to the backbone regardless of placement order) --
  // enough to check the grid builder never corrupts a letter at a crossing.
  const xwWords = [
    { id: "w1", answer: "さくら", clue: "cherry blossom" },
    { id: "w2", answer: "くも", clue: "cloud" },
    { id: "w3", answer: "そら", clue: "sky" }
  ];
  function readPlacement(built, p) {
    const dr = p.dir === "down" ? 1 : 0, dc = p.dir === "across" ? 1 : 0;
    let out = "";
    for (let i = 0; i < p.answer.length; i++) out += built.grid[(p.row + dr * i) + "," + (p.col + dc * i)];
    return out;
  }
  const xwGrid = xw.buildGrid(xwWords, false);
  check("all three words connect into one grid (each shares a letter with the longest)", xwGrid.placements.length === 3);
  check("every placed word reads back off the grid exactly as its own answer -- a crossing never corrupts a letter",
    xwGrid.placements.every(p => readPlacement(xwGrid, p) === p.answer));
  check("crossword mode numbers every word's own start cell", xwGrid.placements.every(p => typeof p.number === "number" && p.number >= 1));
  // さん is the start of さんびゃく: it may only cross it, never lie along it
  // (that gave two Down clues one start square).
  const xwPrefix = [
    { id: "p1", clue: "300", answer: "SANBYAKU" }, { id: "p2", clue: "3", answer: "SAN" },
    { id: "p3", clue: "hundred", answer: "HYAKU" }, { id: "p4", clue: "new", answer: "ATARASHII" }
  ];
  check("a word never shares squares with another word running the same way (no word inside another)", [0, 1, 2, 3, 4, 5, 6, 7].every(() => {
    return [false, true].every(arro => {
      const seen = {};
      return xw.buildGrid(xwPrefix, arro).placements.every(p => {
        const dr = p.dir === "down" ? 1 : 0, dc = p.dir === "across" ? 1 : 0;
        for (let i = 0; i < p.answer.length; i++) {
          const k = p.dir + ":" + (p.row + dr * i) + "," + (p.col + dc * i);
          if (seen[k]) return false;
          seen[k] = true;
        }
        return true;
      });
    });
  }));
  const xwArro = xw.buildGrid(xwWords, true);
  check("arroword mode reserves a clue cell right before every word -- never a letter, never shared", (() => {
    return xwArro.placements.every(p => {
      const dr = p.dir === "down" ? 1 : 0, dc = p.dir === "across" ? 1 : 0;
      const k = (p.row - dr) + "," + (p.col - dc);
      return xwArro.clueCells[k] && xwArro.clueCells[k].clue === p.clue && xwArro.grid[k] === undefined;
    });
  })());

  // Too few words: no grid, a line saying why. ビール/コーヒー/コーラ/ジュース
  // are all loanwords whose English is the answer, so they don't count.
  const xwCache = window.RaumeStudy.flashcards.store.getCache();
  const xwCardsBefore = Object.keys(xwCache.cards);
  const xwActiveBefore = Object.keys(xwCache.cards).filter(id => xwCache.cards[id].active);
  xwActiveBefore.forEach(id => { xwCache.cards[id].active = false; });
  await window.RaumeStudy.flashcards.dataOps.addVocabs(["v0007", "v0009", "v0010", "v0012"]);
  xw.state.puzzle = null;
  window.RaumeStudy.flashcards.render();
  document.querySelector('.fc-tab[data-tab="crosswords"]').click();
  check("with fewer than 6 usable words the setup screen says why and Start stays off -- never a tiny grid",
    !document.querySelector("#fcPanelCrosswords .fc-xw-grid")
    && /at least 6 usable words/.test(document.querySelector("#fcPanelCrosswords .fc-gs-why").textContent)
    && document.getElementById("fcGsStart").disabled);
  xwActiveBefore.forEach(id => { xwCache.cards[id].active = true; });

  // Guaranteed pool for the UI checks below, independent of whatever earlier
  // sections left active -- every word of the Vegetables table (plenty of
  // kana-only readings that cross in romaji).
  // Snapshot first and restore after: a later section (guest-mode's
  // in-memory fallback) asserts an exact "Total cards" count from the
  // earlier fixture, so these extra cards can't be left in the deck.
  const xwVeg = window.RaumeStudy.data.vocabularyTables.find(t => t.title === "Vegetables");
  await window.RaumeStudy.flashcards.dataOps.addVocabs(xw.tableWordPool([xwVeg.id]).map(w => w.id));
  xw.state.puzzle = null;
  window.RaumeStudy.flashcards.render();
  document.querySelector('.fc-tab[data-tab="crosswords"]').click();
  check("the tab opens on its setup screen: the puzzles as checkmark rows, then Words from / Script / Word count, then Start and Stats -- no grid yet", (() => {
    const panel = document.getElementById("fcPanelCrosswords");
    const modes = [...panel.querySelectorAll(".fc-gs-radio")];
    const rows = [...panel.querySelectorAll(".fc-gs-words .fc-gs-pick .set-label")].map(l => l.textContent);
    return !panel.querySelector(".fc-xw-grid") && !panel.querySelector(".fc-xw-actions")
      && modes.map(r => r.value).join() === "crossword,wordsearch" && modes[0].checked
      && rows.join("|") === "Words from|JLPT level|Script|Word count|Layout"
      && panel.querySelector('.fc-gs-opt[data-pick="layout"][aria-checked="true"]').dataset.value === "numbered"
      && panel.querySelector("#fcXwSource .fc-xw-menu-val").textContent === "Flashcards"
      && panel.querySelector('.fc-gs-opt[data-pick="script"][aria-checked="true"]').dataset.value === "hiragana"
      && !document.getElementById("fcGsStart").disabled && !!document.getElementById("fcGsStats");
  })());
  check("the setup is one pattern: one-line style rows, the chosen one's options under its name, How to play › and Stats › as push rows, then Start alone", (() => {
    const panel = document.getElementById("fcPanelCrosswords");
    const heads = [...panel.querySelectorAll(".help-head")].map(h => h.textContent).join("|");
    const pushes = [...panel.querySelectorAll(".fc-gs-more > .set-push")].map(b => b.id + (b.querySelector(".set-chev") ? ">" : "")).join("|");
    const row = [...panel.querySelectorAll(".fc-gs-go > button")].map(b => b.id).join("|");
    return heads === "Puzzle|Crossword" && pushes === "fcGsHowto>|fcGsStats>" && row === "fcGsStart"
      && panel.querySelector(".fc-gs-more").nextElementSibling.classList.contains("fc-gs-go") && !panel.querySelector(".fc-gs-mode .help-desc");
  })());
  check("Words from, Script and Word count are one kind of row -- the value and ⌃⌄ -- and Script / Word count open the same glass menu of checkmark rows: a tap picks and closes it, Escape closes it", (() => {
    const panel = document.getElementById("fcPanelCrosswords");
    const rows = [...panel.querySelectorAll(".fc-gs-words .fc-gs-pick")];
    const same = rows.length === 5 && rows.every(r => r.tagName === "BUTTON" && r.querySelector(".fc-xw-updown") && !r.querySelector("select, .fc-xw-row-chev"));
    const row = panel.querySelector('.fc-gs-pick[data-pick="size"]'), menu = document.getElementById("fcGsMenu-size");
    row.click();
    const opened = !menu.hidden && row.getAttribute("aria-expanded") === "true" && menu.classList.contains("fc-xw-sheet")
      && document.activeElement === menu.querySelector('[aria-checked="true"]')
      && [...menu.querySelectorAll(".fc-gs-opt")].map(o => o.textContent).join("|") === "10 words|15 words|20 words|30 words|40 words";
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    const esc = menu.hidden && document.activeElement === row;
    const before = xw.state.size;
    row.click();
    document.querySelector('#fcGsMenu-size .fc-gs-opt[data-value="20"]').click();
    const picked = xw.state.size === 20 && document.getElementById("fcGsMenu-size").hidden
      && document.querySelector('#fcPanelCrosswords .fc-gs-pick[data-pick="size"] .fc-xw-menu-val').textContent.indexOf("20 words") === 0;
    document.querySelector('#fcPanelCrosswords .fc-gs-pick[data-pick="size"]').click();
    document.querySelector('#fcGsMenu-size .fc-gs-opt[data-value="' + before + '"]').click();
    return same && opened && esc && picked && xw.state.size === before;
  })());
  check("the Sentences game keeps to the JLPT levels ticked", (() => {
    const st = xw.state, keep = { levels: st.levels, exercise: st.exercise, register: st.register, source: st.source };
    Object.assign(st, { levels: [], exercise: "meaning", register: "both", source: "flashcards" });
    const all = xw.sentencePool();
    st.levels = ["4"];
    const n4 = xw.sentencePool();
    const idx = window.RaumeStudy.flashcards.vocabIndex.getVocabIndex();
    Object.assign(st, keep);
    return all.length > n4.length && n4.length > 0 && n4.every(x => idx[x.id].jlpt === 4);
  })());
  check("JLPT level ticks one level or several -- the menu stays open between ticks -- and All puts every word back", (() => {
    const idx = window.RaumeStudy.flashcards.vocabIndex.getVocabIndex();
    const menu = () => document.getElementById("fcGsMenu-levels");
    const tick = v => menu().querySelector('.fc-gs-opt[data-value="' + v + '"]').click();
    const all = xw.wordPool().length;
    document.querySelector('#fcPanelCrosswords .fc-gs-pick[data-pick="levels"]').click();
    tick("5");
    const n5 = xw.wordPool();
    const one = xw.state.levels.join() === "5" && n5.length > 0 && n5.every(w => idx[w.id].jlpt === 5) && !menu().hidden;
    tick("4");
    const both = xw.wordPool();
    const two = xw.state.levels.join() === "5,4" && both.length > n5.length && both.every(w => idx[w.id].jlpt === 5 || idx[w.id].jlpt === 4)
      && !menu().hidden && menu().querySelectorAll('[role="menuitemcheckbox"][aria-checked="true"]').length === 2
      && document.querySelector('#fcPanelCrosswords .fc-gs-pick[data-pick="levels"] .fc-xw-menu-val').textContent.indexOf("N5 + N4") === 0;
    tick("");
    const cleared = !xw.state.levels.length && xw.wordPool().length === all
      && menu().querySelector('.fc-gs-opt[data-value=""]').getAttribute("aria-checked") === "true";
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    return one && two && cleared && menu().hidden;
  })());
  // The checks below type letters, so they play a romaji grid.
  xwPick("script", "romaji");
  check("the Puzzles tab renders a puzzle once there are enough flashcard words -- never fewer than 6 of them",
    !!document.querySelector("#fcPanelCrosswords .fc-xw-grid") && xw.state.puzzle.placements.length >= 6);
  check("no element relies on an inline style=\"\" attribute here either (blocked by CSP style-src)", document.querySelectorAll("#fcPanelCrosswords [style]").length === 0);
  check("a fresh puzzle's cells are live, empty text inputs -- a fill-in grid, not a picture of one",
    [...document.querySelectorAll("#fcPanelCrosswords .fc-xw-cell-input")].every(i => i.tagName === "INPUT" && i.value === ""));
  check("in play the puzzle is a focus mode, as a review is: the masthead, tabs and Practice title bar step out while the ‹ name button is on screen", allCssRules.some(r => r.selectorText
    && r.selectorText.includes("#fcXwBack") && r.selectorText.includes(".masthead") && r.selectorText.includes(".site-nav") && r.selectorText.includes(".fc-tabs") && r.style.display === "none"));
  check("one toolbar row: ‹ and the puzzle's name (back to setup), then the words-filled count, Hint and Check as plain tint words, and ⋯ -- no row of setting pills, New puzzle only in ⋯; the progress line under it", (() => {
    const bar = document.querySelector("#fcPanelCrosswords .fc-xw-actions");
    const title = bar.querySelector(".fc-xw-title");
    const hint = document.getElementById("fcXwHint");
    return !!title && title.id === "fcXwBack" && title.tagName === "BUTTON" && title.querySelector(".fc-xw-title-text").textContent === "Crossword"
      && !bar.querySelector("select")
      && !document.querySelector("#fcPanelCrosswords .fc-xw-picks, #fcPanelCrosswords .fc-xw-chip")
      && hint && !hint.closest(".section-menu") && hint.textContent.trim() === "Hint" && hint.title === "Reveal a letter"
      && hint.nextElementSibling === document.getElementById("fcXwCheck")
      && hint.previousElementSibling === document.getElementById("fcXwCount")
      && document.getElementById("fcXwCount").textContent === "0 / " + xw.state.puzzle.placements.length
      && [hint, document.getElementById("fcXwCheck")].every(b => b.classList.contains("done-btn") && !b.classList.contains("fc-btn") && !b.querySelector("svg"))
      && !document.getElementById("fcXwNew") && !!document.querySelector("#fcPanelCrosswords .fc-xw-prog .fc-mt-seg")
      && !document.getElementById("fcXwTip");
  })());
  check("⋯ holds New puzzle (a phone's way to it), How to play, Reveal puzzle, Clear answers, Save as PDF, Stats -- the settings stay on the setup screen", (() => {
    const menu = document.querySelector("#fcPanelCrosswords .fc-xw-menu");
    const items = [...menu.querySelectorAll(".fc-xw-menu-item")].map(b => b.textContent.trim());
    return items.join("|") === "New puzzle|How to play|Reveal puzzle|Clear answers|Save as PDF|Stats"
      && !menu.querySelector("select, #fcXwSource") && menu.querySelector(".section-menu-list").hidden;
  })());
  check("the clue line shows the list's first clue from the start, number and arrow first, with ‹ › stepping on to the next -- ⋯ › How to play opens the illustrated sheet, Escape closes it", (() => {
    const bar = document.querySelector("#fcPanelCrosswords .fc-xw-current");
    const rows = [...document.querySelectorAll("#fcPanelCrosswords .fc-xw-cluerows li")];
    const label = () => bar.querySelector(".fc-xw-current-label").textContent;
    const first = rows[0];
    if (bar.hidden || !bar.querySelector(".fc-xw-current-clue") || bar.querySelector(".fc-xw-current-clue").textContent !== first.querySelector(".fc-xw-cl-text").textContent
      || label() !== first.querySelector("b").textContent + " " + (first.dataset.dir === "down" ? "↓" : "→")
      || bar.querySelectorAll(".fc-xw-cur-step").length !== 2 || document.querySelector(".htp-host")) return false;
    bar.querySelector('.fc-xw-cur-step[data-step="1"]').click();
    const stepped = rows[1].classList.contains("fc-xw-clue-active") && document.activeElement.dataset.r === rows[1].dataset.start.split(",")[0]
      && label().indexOf(rows[1].querySelector("b").textContent + " ") === 0;
    if (!stepped) return false;
    document.getElementById("fcXwHowto").click();
    const sheet = document.querySelector(".htp-host [role=dialog]");
    const opened = !!sheet && /Crossword/.test(sheet.querySelector(".htp-name").textContent)
      && sheet.querySelectorAll(".htp-step").length === 3 && sheet.querySelectorAll(".htp-step .htp-ill .htp-sq").length > 0
      && document.activeElement === sheet && !sheet.querySelector("button");
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
    return opened && !document.querySelector(".htp-host");
  })());
  check("How to play covers every puzzle and game, each Sentences exercise: two or three steps, each a drawing with a title and one line", (() => {
    const htp = window.RaumeStudy.flashcards.howToPlay, box = document.createElement("div");
    const cases = [["crossword"], ["arroword"], ["wordsearch"], ["match"], ["listening"], ["numbers"], ["wordchain"],
      ["sentences", { exercise: "build" }], ["sentences", { exercise: "particles" }], ["sentences", { exercise: "verbform" }], ["sentences", { exercise: "meaning" }]];
    return cases.every(([m, o]) => {
      box.innerHTML = htp.sheetHtml(m, o);
      const st = [...box.querySelectorAll(".htp-step")];
      return st.length >= 2 && st.length <= 3 && st.every(s => s.querySelector(".htp-ill").children.length && s.querySelector(".htp-step-title").textContent && s.querySelector(".htp-step-desc").textContent)
        && !box.querySelector("[style]");
    });
  })());
  check("a Romaji puzzle's cells skip the Japanese IME hint",
    xw.state.script === "romaji"
    && !document.querySelector('#fcPanelCrosswords .fc-xw-cell-input[lang="ja"]'));
  document.getElementById("fcXwReveal").click();
  check("...and its cells actually hold romaji letters, not kana, until you switch scripts",
    [...document.querySelectorAll("#fcPanelCrosswords .fc-xw-cell-input")].every(i => /^[a-z]$/.test(i.value)));

  document.getElementById("fcXwReset").click();
  const firstInput = document.querySelector("#fcPanelCrosswords .fc-xw-cell-input");
  firstInput.value = "x";
  firstInput.dispatchEvent(new window.Event("input", { bubbles: true }));
  document.getElementById("fcXwCheck").click();
  check("Check marks a wrong letter without touching cells that are still empty", (() => {
    const cells = [...document.querySelectorAll("#fcPanelCrosswords .fc-xw-cell-letter")];
    return firstInput.closest(".fc-xw-cell").classList.contains("fc-xw-cell-wrong")
      && cells.filter(c => c.classList.contains("fc-xw-cell-correct") || c.classList.contains("fc-xw-cell-wrong")).length === 1;
  })());
  document.getElementById("fcXwReveal").click();
  check("Reveal fills every cell with its correct letter and marks it right, every word filled: the bar counts them all and every clue row has its dot",
    [...document.querySelectorAll("#fcPanelCrosswords .fc-xw-cell-input")].every(i => i.value.length === 1 && i.closest(".fc-xw-cell").classList.contains("fc-xw-cell-correct"))
    && document.getElementById("fcXwCount").textContent === xw.state.puzzle.placements.length + " / " + xw.state.puzzle.placements.length
    && [...document.querySelectorAll("#fcPanelCrosswords .fc-xw-cluerows li")].every(li => li.classList.contains("fc-xw-clue-filled"))
    && document.querySelectorAll("#fcPanelCrosswords .fc-xw-prog .fc-xw-seg-on").length === xw.state.puzzle.placements.length);
  check("...and every word is done: each square in the right wash, each clue row's dot a ✓",
    [...document.querySelectorAll("#fcPanelCrosswords .fc-xw-cell-letter")].every(c => c.classList.contains("fc-xw-cell-done"))
    && [...document.querySelectorAll("#fcPanelCrosswords .fc-xw-cluerows li")].every(li => li.classList.contains("fc-xw-clue-right") && !!li.querySelector(".fc-xw-cl-tick svg")));
  const xwAnswers = {};
  document.querySelectorAll("#fcPanelCrosswords .fc-xw-cell-input").forEach(i => { xwAnswers[i.dataset.r + "," + i.dataset.c] = i.value; });

  document.getElementById("fcXwReset").click();
  check("Reset clears every typed letter and verdict but keeps the same grid to try again", (() => {
    const cells = [...document.querySelectorAll("#fcPanelCrosswords .fc-xw-cell-letter")];
    return cells.every(c => c.querySelector(".fc-xw-cell-input").value === ""
      && !c.classList.contains("fc-xw-cell-correct") && !c.classList.contains("fc-xw-cell-wrong"));
  })());
  check("...and no word stays done", !document.querySelector("#fcPanelCrosswords .fc-xw-cell-done, #fcPanelCrosswords .fc-xw-clue-right"));
  {
    // One word typed right turns done as a whole; its last square wrong, it doesn't.
    const pl = xw.state.puzzle.placements.slice().sort((a, b) => a.answer.length - b.answer.length)[0];
    const dr = pl.dir === "down" ? 1 : 0, dc = pl.dir === "across" ? 1 : 0;
    const keys = [...Array(pl.answer.length)].map((_, i) => (pl.row + dr * i) + "," + (pl.col + dc * i));
    const inputAt = k => document.querySelector('#fcPanelCrosswords .fc-xw-cell-input[data-r="' + k.split(",")[0] + '"][data-c="' + k.split(",")[1] + '"]');
    const li = document.querySelector('#fcPanelCrosswords .fc-xw-cluerows li[data-start="' + pl.row + "," + pl.col + '"][data-dir="' + pl.dir + '"]');
    const type = (k, v) => { const el = inputAt(k); el.value = v; el.dispatchEvent(new window.Event("input", { bubbles: true })); };
    keys.slice(0, -1).forEach(k => type(k, xwAnswers[k]));
    type(keys[keys.length - 1], xwAnswers[keys[keys.length - 1]] === "z" ? "y" : "z");
    await new Promise(r => setTimeout(r, 60));
    check("a word filled with one square wrong is filled, not done, and none of its squares shows right",
      li.classList.contains("fc-xw-clue-filled") && !li.classList.contains("fc-xw-clue-right")
      && keys.every(k => !inputAt(k).closest(".fc-xw-cell").classList.contains("fc-xw-cell-done")));
    type(keys[keys.length - 1], xwAnswers[keys[keys.length - 1]]);
    await new Promise(r => setTimeout(r, 60));
    check("...and fixing that square marks the whole word done, its clue row's ✓ in the dot's place",
      li.classList.contains("fc-xw-clue-right") && keys.every(k => inputAt(k).closest(".fc-xw-cell").classList.contains("fc-xw-cell-done"))
      && [...document.querySelectorAll("#fcPanelCrosswords .fc-xw-cluerows li.fc-xw-clue-right")].length >= 1);
    document.getElementById("fcXwReset").click();
  }
  document.getElementById("fcXwHint").click();
  check("Hint reveals exactly one cell -- a nudge, not the full solution Reveal gives -- in the hint's teal, which a typed letter never wears", (() => {
    const cells = [...document.querySelectorAll("#fcPanelCrosswords .fc-xw-cell-letter")];
    const filled = cells.filter(c => c.querySelector(".fc-xw-cell-input").value !== "");
    return filled.length === 1 && filled[0].classList.contains("fc-xw-cell-correct") && filled[0].classList.contains("fc-xw-cell-hinted")
      && cells.filter(c => c.classList.contains("fc-xw-cell-hinted")).length === 1;
  })());
  check("a right square is locked: typing over it or Backspace never changes it, and Check always says what it found", (() => {
    const right = [...document.querySelectorAll("#fcPanelCrosswords .fc-xw-cell-input")].find(i => i.value !== "");
    const was = right.value;
    right.focus();
    right.dispatchEvent(new window.InputEvent("beforeinput", { inputType: "insertText", data: "q", bubbles: true, cancelable: true }));
    right.focus();
    right.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }));
    right.focus();
    right.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
    document.getElementById("fcXwCheck").click();
    const said = document.querySelector("#fcPanelCrosswords .fc-xw-current").textContent;
    return right.value === was && right.closest(".fc-xw-cell").classList.contains("fc-xw-cell-correct")
      && /^Check/.test(said) && /to go/.test(said);
  })());
  check("Save as PDF packs its pages into a real PDF (one A4 page per image, landscape when wider)", (() => {
    const pdf = window.RaumeStudy.flashcards.puzzlePdf;
    const blob = pdf.pdfFromJpegs([{ bytes: new Uint8Array([255, 216, 255, 217]), width: 1680, height: 2376 }, { bytes: new Uint8Array([255, 216, 255, 217]), width: 2376, height: 1680 }]);
    return blob.type === "application/pdf" && blob.size > 400;
  })());
  check("a crossword solved by hand goes to the Dashboard's log once and ends on the finish card (time, Solved, New puzzle + Stats, the clue bar and Check stood down); a revealed one ends on a Revealed card, Hint and Check stood down, and is never logged", (() => {
    const runs = window.RaumeStudy.flashcards.puzzleRuns;
    const before = runs.all().filter(r => r.mode === "crossword").length;
    // Same grid, a fresh attempt: a redraw keeps a puzzle in play, so the
    // grid comes back as a copy (a new puzzle to the panel).
    const fresh = () => { xw.state.puzzle = Object.assign({}, xw.state.puzzle); window.RaumeStudy.flashcards.render(); };
    fresh();
    const fill = () => document.querySelectorAll("#fcPanelCrosswords .fc-xw-cell-input").forEach(i => { i.value = xwAnswers[i.dataset.r + "," + i.dataset.c]; });
    fill();
    document.getElementById("fcXwCheck").click();
    document.getElementById("fcXwCheck").click();
    const after = runs.all().filter(r => r.mode === "crossword");
    const card = document.querySelector("#fcPanelCrosswords .fc-xw-done");
    const cardOk = !!card && card.nextElementSibling.matches(".fc-done-more") && card.nextElementSibling.nextElementSibling.classList.contains("fc-xw-puzzle")
      && /^\d+:\d\d\.\d$/.test(card.querySelector(".fc-mt-done-time").textContent)
      && /^Solved · \d+ words · no hints$/.test(card.querySelector(".fc-mt-done-meta").textContent)
      && card.querySelector(".fc-btn-primary").textContent === "New puzzle" && !card.querySelector("#fcDoneStats") && !!card.nextElementSibling.querySelector(".set-push#fcDoneStats")
      && document.querySelector("#fcPanelCrosswords .fc-xw-current").hidden && document.getElementById("fcXwCheck").disabled
      && document.querySelectorAll("#fcPanelCrosswords .fc-xw-done").length === 1;
    fresh();
    document.getElementById("fcXwReveal").click();
    document.getElementById("fcXwCheck").click();
    const last = after[after.length - 1];
    const shown = document.querySelector("#fcPanelCrosswords .fc-xw-done");
    return after.length === before + 1 && last.help === 0 && last.n > 0 && cardOk
      && !!shown && /^Revealed · \d+ words$/.test(shown.querySelector(".fc-mt-done-meta").textContent)
      && document.getElementById("fcXwHint").disabled && document.getElementById("fcXwCheck").disabled
      && runs.all().filter(r => r.mode === "crossword").length === before + 1;
  })());

  // Clear answers on a finished puzzle plays the same grid again: no card,
  // every square empty, Hint and Check back.
  document.getElementById("fcXwReset").click();
  check("Clear answers on a revealed crossword starts the same grid over, the card gone and Hint and Check back", !document.querySelector("#fcPanelCrosswords .fc-xw-done")
    && [...document.querySelectorAll("#fcPanelCrosswords .fc-xw-cell-input")].every(i => i.value === "" && xwAnswers[i.dataset.r + "," + i.dataset.c])
    && !document.getElementById("fcXwHint").disabled && !document.getElementById("fcXwCheck").disabled);
  check("tapping a clue in the list tints it, spells it out in the clue bar, and typing then runs along that word's own direction", (() => {
    const li = document.querySelector('#fcPanelCrosswords .fc-xw-cluerows li[data-dir="down"]')
      || document.querySelector("#fcPanelCrosswords .fc-xw-cluerows li");
    const [r, c] = li.dataset.start.split(",").map(Number);
    li.click();
    const start = document.activeElement;
    const bar = document.querySelector("#fcPanelCrosswords .fc-xw-current");
    const ok = start.dataset.r === String(r) && start.dataset.c === String(c)
      && li.classList.contains("fc-xw-clue-active") && !bar.hidden
      && bar.querySelector(".fc-xw-current-clue").textContent === li.querySelector(".fc-xw-cl-text").textContent;
    start.value = "a";
    start.dispatchEvent(new window.Event("input", { bubbles: true }));
    const next = document.activeElement;
    const down = li.dataset.dir === "down";
    return ok && next.dataset.r === String(down ? r + 1 : r) && next.dataset.c === String(down ? c : c + 1);
  })());
  check("a square that already holds a letter takes the next one typed in its place (beforeinput), then focus moves on", (() => {
    const li = document.querySelector('#fcPanelCrosswords .fc-xw-cluerows li[data-dir="across"]')
      || document.querySelector("#fcPanelCrosswords .fc-xw-cluerows li");
    li.click();
    const start = document.activeElement;
    start.value = "q";
    const ev = new window.InputEvent("beforeinput", { data: "z", inputType: "insertText", bubbles: true, cancelable: true });
    start.dispatchEvent(ev);
    return ev.defaultPrevented && start.value === "z" && document.activeElement !== start;
  })());
  document.getElementById("fcXwReset").click();

  xwPick("layout", "arrows");
  check("Layout › Arrows is the same Crossword row, its title still Crossword, and logs as an arroword", xw.state.mode === "arroword"
    && document.querySelector("#fcPanelCrosswords .fc-xw-title-text").textContent === "Crossword"
    && window.RaumeStudy.flashcards.puzzleRuns.styleOf("arroword") === "crossword");
  check("switching Layout to Arrows puts the clues in squares inside the grid, with an arrow-led list (for a phone) in reading order, no numbers", (() => {
    const rows = [...document.querySelectorAll("#fcPanelCrosswords .fc-xw-clues-arroword li")];
    const p = window.RaumeStudy.flashcards.crosswords.__testHooks.state.puzzle;
    return !!document.querySelector("#fcPanelCrosswords .fc-xw-cell-clue") && rows.length === p.placements.length
      && rows.every(li => !li.querySelector("b") && !li.hasAttribute("value") && li.dataset.start)
      && rows.filter(li => li.querySelector(".fc-xw-cl-arrow").textContent).map(li => li.querySelector(".fc-xw-cl-arrow").textContent).join("") ===
        (p.placements.some(x => x.dir === "across") ? "→" : "") + (p.placements.some(x => x.dir === "down") ? "↓" : "");
  })());
  check("a fresh Arrows puzzle's cells are empty again -- switching style starts a new grid", [...document.querySelectorAll("#fcPanelCrosswords .fc-xw-cell-input")].every(i => i.value === ""));
  check("an arroword clue cell is keyboard-reachable and knows which cell its word starts at", (() => {
    const cc = document.querySelector("#fcPanelCrosswords .fc-xw-cell-clue");
    return cc.getAttribute("tabindex") === "0" && /^\d+,\d+$/.test(cc.dataset.start);
  })());
  check("an arroword too narrow for 11px clue text goes compact (arrows alone, the list shown), and a long clue keeps a shorter form for its square", (() => {
    const pz = document.querySelector("#fcPanelCrosswords .fc-xw-puzzle-arroword");
    const cols = Number(pz.dataset.cols);
    Object.defineProperty(pz, "clientWidth", { configurable: true, get: () => cols * 30 });
    window.dispatchEvent(new window.Event("resize"));
    const compact = pz.classList.contains("fc-xw-puzzle-compact");
    // Roomy in height too: a wide window sizes the squares from its height,
    // and a tall grid in jsdom's 768px could fall under the threshold.
    const innerH = Object.getOwnPropertyDescriptor(window, "innerHeight");
    Object.defineProperty(window, "innerHeight", { configurable: true, get: () => 4000 });
    Object.defineProperty(pz, "clientWidth", { configurable: true, get: () => cols * 56 + 400 });
    window.dispatchEvent(new window.Event("resize"));
    const roomy = !pz.classList.contains("fc-xw-puzzle-compact");
    delete pz.clientWidth;
    if (innerH) Object.defineProperty(window, "innerHeight", innerH); else delete window.innerHeight;
    window.dispatchEvent(new window.Event("resize"));
    const rules = allCssRules.map(r => r.selectorText || "");
    const css = rules.includes(".fc-xw-puzzle-compact .fc-xw-cluetext") && rules.includes(".fc-xw-play.fc-xw-puzzle-arroword:not(.fc-xw-puzzle-compact) .fc-xw-clues")
      && rules.includes(".fc-xw-puzzle-arroword .fc-xw-cluetext-full");
    const short = [...pz.querySelectorAll(".fc-xw-cluetext-short")].every(s => {
      const full = s.previousElementSibling;
      return full && full.classList.contains("fc-xw-cluetext-full") && s.textContent.length < full.textContent.length;
    });
    return cols > 0 && compact && roomy && css && short;
  })());
  check("tapping a clue focuses that word's first cell", (() => {
    const cc = document.querySelector("#fcPanelCrosswords .fc-xw-cell-clue");
    const [r, c] = cc.dataset.start.split(",");
    cc.click();
    const target = document.querySelector('#fcPanelCrosswords .fc-xw-cell-input[data-r="' + r + '"][data-c="' + c + '"]');
    return document.activeElement === target;
  })());

  check("a vocabulary table's own word pool works independent of flashcards status, given several table ids", (() => {
    const counters = window.RaumeStudy.data.vocabularyTables.find(t => t.title === "Counters");
    const drinks = window.RaumeStudy.data.vocabularyTables.find(t => t.title === "Drinks");
    const pool = xw.tableWordPool([counters.id, drinks.id]);
    return pool.length > 0 && pool.every(w => /^[ぁ-ゖァ-ー]+$/.test(w.answer) && w.answer.length >= 2 && w.answer.length <= 10);
  })());

  const xwDefaultTable = window.RaumeStudy.data.vocabularyTables.find(t => t.tableClass !== "vocab-kanji" && xw.tableWordPool([t.id]).length >= 10);
  xwSetup();
  document.querySelector("#fcPanelCrosswords #fcXwSource").click();
  check("the setup screen's Words from opens one checklist sheet -- Flashcards ticked on top, then a checkmark row per table grouped by category", (() => {
    const sheet = document.getElementById("fcXwSheet"), picker = document.getElementById("fcXwTablePicker");
    const fc = picker.querySelector('input[data-source="flashcards"]');
    return !sheet.hidden && !document.querySelector("#fcPanelCrosswords .fc-xw-grid")
      && !!fc && fc.checked && picker.querySelectorAll("input[data-table-id]").length === window.RaumeStudy.data.vocabularyTables.filter(t => t.tableClass !== "vocab-kanji").length
      && picker.querySelectorAll(".fc-xw-table-cat").length > 1 && fc.closest("label").classList.contains("fc-direction-check");
  })());
  xwTick(xwDefaultTable.id, true);
  check("ticking a table switches from Flashcards to that table; the sheet stays open, the row names it and Start is ready", (() => {
    const fc = document.querySelector('#fcXwTablePicker input[data-source="flashcards"]');
    return xw.state.source === "table" && xw.state.tables.map(String).join() === String(xwDefaultTable.id) && !fc.checked
      && !document.getElementById("fcXwSheet").hidden && !document.getElementById("fcGsStart").disabled
      && document.querySelector("#fcPanelCrosswords #fcXwSource .fc-xw-menu-val").textContent === xwDefaultTable.title;
  })());

  const xwOtherTable = window.RaumeStudy.data.vocabularyTables.find(t => t !== xwDefaultTable && t.tableClass !== "vocab-kanji" && xw.tableWordPool([t.id]).filter(w => w.romaji).length >= 20);
  xwTick(xwOtherTable.id, true);
  check("ticking a second table adds it alongside the first -- several tables feed one puzzle", (() => {
    return xw.state.tables.length === 2 && !document.getElementById("fcXwSheet").hidden
      && document.querySelector("#fcPanelCrosswords #fcXwSource .fc-xw-menu-val").textContent.includes(xwOtherTable.title);
  })());
  xwTick(xwDefaultTable.id, false);
  check("unticking a table drops it, leaving the other one active", (() => {
    return xw.state.tables.length === 1 && String(xw.state.tables[0]) === String(xwOtherTable.id)
      && !document.querySelector("#fcPanelCrosswords #fcXwSource .fc-xw-menu-val").textContent.includes(xwDefaultTable.title);
  })());
  check("a ticked table ends in raume's one checkmark, an unticked one has none", (() => {
    const row = id => document.querySelector('#fcXwTablePicker input[data-table-id="' + id + '"]').closest("label");
    return !!row(xwOtherTable.id).querySelector(".tpick-check svg") && !row(xwDefaultTable.id).querySelector(".tpick-check");
  })());
  check("the sheet's search narrows the list to matching tables (a category with none hides), a tick keeps the list where it was scrolled and the search as typed, and Escape clears the search before it closes the sheet", (() => {
    const field = document.getElementById("fcXwSearch");
    const visible = () => [...document.querySelectorAll("#fcXwTablePicker .fc-xw-table-check")].filter(l => !l.closest("[hidden]"));
    const all = visible().length;
    field.value = xwDefaultTable.title.slice(0, 5);
    field.dispatchEvent(new window.Event("input", { bubbles: true }));
    const narrowed = visible().length < all && visible().some(l => l.textContent === xwDefaultTable.title)
      && visible().every(l => l.textContent.toLowerCase().includes(field.value.toLowerCase()) || l.closest(".fc-xw-table-cat").querySelector(".fc-xw-table-cat-name").textContent.toLowerCase().includes(field.value.toLowerCase()));
    field.value = "zzzz";
    field.dispatchEvent(new window.Event("input", { bubbles: true }));
    const none = !visible().length && !document.querySelector("#fcXwTablePicker .fc-xw-table-none").hidden;
    field.value = "";
    field.dispatchEvent(new window.Event("input", { bubbles: true }));
    const list = document.getElementById("fcXwTablePicker");
    list.scrollTop = 120;
    const top = list.scrollTop;
    field.value = xwDefaultTable.title.slice(0, 5);
    field.dispatchEvent(new window.Event("input", { bubbles: true }));
    xwTick(xwDefaultTable.id, true);
    const kept = document.getElementById("fcXwSearch").value === xwDefaultTable.title.slice(0, 5) && visible().length < all
      && document.activeElement === document.querySelector('#fcXwTablePicker input[data-table-id="' + xwDefaultTable.id + '"]');
    xwTick(xwDefaultTable.id, false);
    document.getElementById("fcXwSearch").focus();
    document.getElementById("fcXwSearch").dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    const cleared = document.getElementById("fcXwSearch").value === "" && visible().length === all && !document.getElementById("fcXwSheet").hidden;
    document.getElementById("fcXwSearch").value = "";
    const list2 = document.getElementById("fcXwTablePicker");
    list2.scrollTop = top;
    xwTick(xwOtherTable.id, true);
    const scrolled = document.getElementById("fcXwTablePicker").scrollTop === top;
    return narrowed && none && kept && cleared && scrolled;
  })());
  check("the sheet's Reset clears every ticked table in one go -- back to Flashcards, the sheet still open and Reset dimmed until a table is ticked again", (() => {
    xwTick(xwDefaultTable.id, true);
    const ready = xw.state.tables.length === 2 && !document.getElementById("fcXwTablesReset").disabled;
    document.getElementById("fcXwTablesReset").click();
    const reset = xw.state.source === "flashcards" && !xw.state.tables.length && !document.getElementById("fcXwSheet").hidden
      && document.querySelector('#fcXwTablePicker input[data-source="flashcards"]').checked && document.getElementById("fcXwTablesReset").disabled
      && !document.querySelector("#fcXwTablePicker input[data-table-id]:checked");
    xwTick(xwOtherTable.id, true);
    return ready && reset && !document.getElementById("fcXwTablesReset").disabled;
  })());
  document.querySelector("#fcPanelCrosswords .fc-xw-scrim").click();
  check("a tap outside closes the sheet", document.getElementById("fcXwSheet").hidden && !xw.state.tablesOpen);
  xwStart();
  check("Start builds from that table; the printed sheet is headed by the puzzle style, with its source, word count and script on a quiet line under it",
    !!document.querySelector("#fcPanelCrosswords .fc-xw-grid")
    && /^(Crossword|Arroword)$/.test(document.querySelector("#fcPanelCrosswords .fc-xw-print-title").textContent)
    && /^.+ · \d+ words · (Romaji|Japanese|Hiragana|Katakana)$/.test(document.querySelector("#fcPanelCrosswords .fc-xw-print-meta").textContent)
    && document.querySelector("#fcPanelCrosswords .fc-xw-print-meta").textContent.includes(xwOtherTable.title));
  check("unticking the last table goes back to Flashcards; ticking Flashcards clears the tables", (() => {
    xwSource([xwDefaultTable.id]);
    xwSetup();
    document.querySelector("#fcPanelCrosswords #fcXwSource").click();
    xwTick(xwDefaultTable.id, false);
    const back = xw.state.source === "flashcards" && !xw.state.tables.length;
    xwTick(xwOtherTable.id, true);
    xwTick("flashcards", true);
    const cleared = xw.state.source === "flashcards" && !xw.state.tables.length;
    document.querySelector("#fcPanelCrosswords .fc-xw-scrim").click();
    xwSource([xwOtherTable.id]);
    return back && cleared && xw.state.source === "table" && xw.state.tables.map(String).join() === String(xwOtherTable.id);
  })());
  check("Katakana and Hiragana puzzles only use words really written that way -- never a word forced into the other script", (() => {
    xwPick("script", "katakana");
    const k = xw.state.puzzle.placements.every(p => /^[ァ-ヶー]+$/.test(p.answer));
    xwPick("script", "hiragana");
    const h = xw.state.puzzle.placements.every(p => /^[ぁ-ゖー]+$/.test(p.answer));
    xwPick("script", "romaji");
    return k && h;
  })());
  // A set hiragana grid, so the words a check types are always there.
  const xwSetGrid = () => {
    const grid = {}, numbers = {};
    const placements = [["しんぶん", 0, 0, "across", 1], ["しまうま", 0, 0, "down", 1], ["ぶたにく", 0, 2, "down", 2],
      ["くつした", 3, 2, "across", 3], ["たまご", 3, 5, "down", 4], ["いぬ", 5, 0, "across", 5], ["ごみ", 5, 5, "across", 6]].map(([answer, row, col, dir, number], i) => {
      [...answer].forEach((ch, n) => { grid[dir === "down" ? (row + n) + "," + col : row + "," + (col + n)] = ch; });
      numbers[row + "," + col] = number;
      return { id: "set" + i, clue: "word " + i, answer, row, col, dir, number };
    });
    xw.state.puzzle = { placements, rows: 6, cols: 7, grid, clueCells: {}, numbers };
    window.RaumeStudy.flashcards.crosswords.renderCrosswords(document.getElementById("fcPanelCrosswords"));
  };
  check("a kana grid takes romaji from a keyboard: \"ka\" fills か and turns green, the next square takes focus; arrows move", (() => {
    xwPick("script", "hiragana");
    const kr = window.RaumeStudy.kanaRomaji;
    // いぬ: no other word crosses its first square, where typing would follow
    // the grid's current direction and an arrow across it would turn that.
    xwSetGrid();
    const pl = xw.state.puzzle.placements.find(p => p.answer === "いぬ");
    const at = (r, c) => document.querySelector('#fcPanelCrosswords .fc-xw-cell-input[data-r="' + r + '"][data-c="' + c + '"]');
    const first = at(pl.row, pl.col);
    first.focus();
    const key = k => document.activeElement.dispatchEvent(new window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
    kr.toRomaji(pl.answer[0]).split("").forEach(key);
    const typed = first.value === pl.answer[0] && first.closest(".fc-xw-cell").classList.contains("fc-xw-cell-correct")
      && document.activeElement === (pl.dir === "down" ? at(pl.row + 1, pl.col) : at(pl.row, pl.col + 1));
    key("x"); // half a syllable waits in its square, plain
    const waiting = document.activeElement.value === "x" && !document.activeElement.closest(".fc-xw-cell").classList.contains("fc-xw-cell-correct");
    key("Backspace");
    first.focus();
    key(pl.dir === "down" ? "ArrowDown" : "ArrowRight");
    const moved = document.activeElement !== first;
    // Hint fills the square I'm on even when it holds a wrong kana.
    first.value = "ぬ" === pl.answer[0] ? "ね" : "ぬ";
    first.dispatchEvent(new window.Event("input", { bubbles: true }));
    first.focus();
    document.getElementById("fcXwHint").click();
    const hinted = first.value === pl.answer[0] && first.closest(".fc-xw-cell").classList.contains("fc-xw-cell-correct");
    xwPick("script", "romaji");
    return typed && waiting && moved && hinted;
  })());
  check("a word's last n, still waiting in its square, is ん once Check is pressed or the keyboard is put away, and never marked wrong", await (async () => {
    xwPick("script", "hiragana");
    xwSetGrid();
    const last = () => document.querySelector('#fcPanelCrosswords .fc-xw-cell-input[data-r="0"][data-c="3"]');
    const typeN = () => {
      last().focus();
      last().dispatchEvent(new window.KeyboardEvent("keydown", { key: "n", bubbles: true, cancelable: true }));
      return last().value === "n";
    };
    const right = () => last().value === "ん" && !last().closest(".fc-xw-cell").classList.contains("fc-xw-cell-wrong");
    const waiting = typeN();
    document.getElementById("fcXwCheck").click();
    const checked = right();
    xwSetGrid();
    const again = typeN();
    last().blur();
    await flush();
    const left = right();
    xwPick("script", "romaji");
    return waiting && checked && again && left;
  })());
  check("a word search hides every answer in a square of letters, filled only with the answers' own letters, in all directions", (() => {
    const pool = xw.tableWordPool([xwOtherTable.id]).filter(w => w.romaji && w.romaji.length >= 3).map(w => ({ id: w.id, clue: w.clue, answer: w.romaji }));
    let slanted = 0, backwards = 0;
    for (let n = 0; n < 5; n++) {
      const p = xw.buildWordSearch(pool, 15);
      if (p.rows !== p.cols || p.letters.length !== p.rows || p.placements.length < 6) return false;
      const own = new Set(p.placements.flatMap(pl => [...pl.answer]));
      if (!p.letters.every(row => row.length === p.cols && row.every(ch => own.has(ch)))) return false;
      const spelled = p.placements.every(pl => [...pl.answer].every((ch, i) => p.letters[pl.row + pl.dr * i][pl.col + pl.dc * i] === ch));
      if (!spelled) return false;
      slanted += p.placements.filter(pl => pl.dr && pl.dc).length;
      backwards += p.placements.filter(pl => pl.dr < 0 || pl.dc < 0).length;
    }
    return slanted > 0 && backwards > 0;
  })());
  xwPick("mode", "wordsearch");
  const wsCell = (r, c) => document.querySelector('#fcPanelCrosswords .fc-ws-cell[data-r="' + r + '"][data-c="' + c + '"]');
  const wsKey = (el, key) => el.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true }));
  const wsCount = () => document.getElementById("fcWsCount").textContent;
  check("Word search shows plain letters and a clue-only list A–Z under the grid, a found count where Check was, and word-sized ⋯ actions", (() => {
    const p = xw.state.puzzle;
    const items = [...document.querySelectorAll("#fcPanelCrosswords .fc-ws-list li")];
    const clues = items.map(li => {
      const clue = li.querySelector(".fc-ws-clue").cloneNode(true);
      clue.querySelectorAll(".en-paren").forEach(x => x.remove());
      return clue.textContent.trim();
    });
    if (clues.join("|") !== clues.slice().sort((a, b) => a.localeCompare(b)).join("|")) return false;
    return !!document.querySelector("#fcPanelCrosswords .fc-ws-grid") && !document.querySelector("#fcPanelCrosswords .fc-xw-cell-input")
      && !document.getElementById("fcXwCheck") && wsCount() === "0 / " + p.placements.length
      && items.length === p.placements.length && items.every(li => li.querySelector(".fc-ws-answer").hidden)
      && document.getElementById("fcXwHint").title === "Reveal a word"
      && document.querySelector("#fcPanelCrosswords .fc-xw-print-title").textContent === "Word search"
      && document.querySelectorAll("#fcPanelCrosswords [style]").length === 0;
  })());
  check("a word search is the English alone by default -- no field to write the Japanese, no notes pad; setup's Write the Japanese first switch, off, brings the fields", (() => {
    if (document.querySelector("#fcPanelCrosswords .fc-ws-note") || document.getElementById("fcXwNotes") || xw.state.wsWrite) return false;
    const puzzle = xw.state.puzzle;
    xwSetup();
    const sw = xwPanel().querySelector("#fcGsWsWrite");
    if (!sw || sw.checked || !sw.closest(".set-row") || !/Write the Japanese first/.test(sw.closest(".set-row").textContent)) return false;
    sw.checked = true;
    sw.dispatchEvent(new window.Event("change", { bubbles: true }));
    xwStart();
    xw.state.puzzle = puzzle;
    window.RaumeStudy.flashcards.crosswords.renderCrosswords(document.getElementById("fcPanelCrosswords"));
    return xw.state.wsWrite && /"wsWrite":true/.test(window.localStorage.getItem("raume-games-setup") || "")
      && document.querySelectorAll("#fcPanelCrosswords .fc-ws-note").length === puzzle.placements.length;
  })());
  check("with it on, each word has its field, kept across a re-render of the same puzzle and blank with a new one", (() => {
    const field = () => document.querySelector('#fcPanelCrosswords .fc-ws-list li[data-i="0"] .fc-ws-note');
    if (document.getElementById("fcXwNotes") || !field()
      || document.querySelectorAll("#fcPanelCrosswords .fc-ws-note").length !== xw.state.puzzle.placements.length) return false;
    field().value = "みず";
    field().dispatchEvent(new window.Event("input"));
    window.RaumeStudy.flashcards.crosswords.renderCrosswords(document.getElementById("fcPanelCrosswords"));
    const kept = field().value === "みず";
    const puzzle = xw.state.puzzle;
    document.getElementById("fcXwNewMenu").click();
    const blank = field().value === "";
    xw.state.puzzle = puzzle;
    window.RaumeStudy.flashcards.crosswords.renderCrosswords(document.getElementById("fcPanelCrosswords"));
    return kept && blank;
  })());
  check("picking a word's last letter then its first (Enter on each) marks it found -- either way round", (() => {
    const pl = xw.state.puzzle.placements[0];
    const end = wsCell(pl.row + pl.dr * (pl.length - 1), pl.col + pl.dc * (pl.length - 1));
    end.focus(); wsKey(end, "Enter"); wsKey(wsCell(pl.row, pl.col), "Enter");
    const li = document.querySelector('#fcPanelCrosswords .fc-ws-list li[data-i="0"]');
    return wsCount().startsWith("1 /") && li.classList.contains("fc-ws-done") && !li.querySelector(".fc-ws-answer").hidden
      && document.querySelectorAll("#fcPanelCrosswords .fc-ws-found").length === 1;
  })());
  check("a line that spells no answer marks nothing", (() => {
    const pl = xw.state.puzzle.placements[1];
    wsKey(wsCell(pl.row, pl.col), "Enter");
    wsKey(wsCell(pl.row + pl.dr * (pl.length - 2), pl.col + pl.dc * (pl.length - 2)), "Enter");
    return wsCount().startsWith("1 /") || xw.state.puzzle.placements.some((q, i) => i > 0 && q.length === pl.length - 1);
  })());
  document.getElementById("fcXwHint").click();
  check("Reveal a word marks the next unfound word", wsCount().startsWith("2 /"));
  document.getElementById("fcXwReset").click();
  check("Clear found words starts the same grid over", wsCount().startsWith("0 /") && !document.querySelector("#fcPanelCrosswords .fc-ws-found"));
  document.getElementById("fcXwReveal").click();
  check("Reveal puzzle marks every word", wsCount() === xw.state.puzzle.placements.length + " / " + xw.state.puzzle.placements.length
    && document.getElementById("fcWsCount").classList.contains("fc-ws-count-done") && document.querySelectorAll("#fcPanelCrosswords .fc-ws-found").length === xw.state.puzzle.placements.length);
  check("a revealed word search ends on a Revealed card, never logged; finding every word by hand ends on the finish card, Hint stood down", (() => {
    const shown = document.querySelector("#fcPanelCrosswords .fc-xw-done");
    const revealed = !!shown && /^Revealed · \d+ words?$/.test(shown.querySelector(".fc-mt-done-meta").textContent) && document.getElementById("fcXwHint").disabled;
    xw.state.puzzle = Object.assign({}, xw.state.puzzle);
    window.RaumeStudy.flashcards.render();
    xw.state.puzzle.placements.forEach(pl => {
      const first = wsCell(pl.row, pl.col);
      first.focus(); wsKey(first, "Enter");
      wsKey(wsCell(pl.row + pl.dr * (pl.length - 1), pl.col + pl.dc * (pl.length - 1)), "Enter");
    });
    const card = document.querySelector("#fcPanelCrosswords .fc-xw-done");
    return revealed && !!card && /^Solved · \d+ words? · no hints$/.test(card.querySelector(".fc-mt-done-meta").textContent)
      && document.getElementById("fcXwHint").disabled;
  })());

  check("Match splits its words into even rounds of at most 6 pairs", (() => {
    const same = (a, b) => a.join() === b.join();
    const forty = xw.matchRounds(40);
    return same(xw.matchRounds(10), [5, 5]) && same(xw.matchRounds(15), [5, 5, 5]) && same(xw.matchRounds(6), [6])
      && forty.reduce((a, b) => a + b, 0) === 40 && forty.every(n => n <= 6 && n >= 5);
  })());
  check("Puzzles offers only the grid styles; Match and Listening live in their own Games tab, which opens on its own setup screen, every style marked by its own hue tile", (() => {
    const opts = sel => [...document.querySelectorAll(sel + " .fc-gs-radio")].map(o => o.value).join("|");
    const tiled = sel => { const rows = [...document.querySelectorAll(sel + " .fc-gs-mode")], hues = rows.map(r => (r.querySelector(".set-tile[data-tile] svg") || {}).parentNode); return rows.length > 0 && hues.every(Boolean) && new Set(hues.map(t => t.dataset.tile)).size === rows.length; };
    xwSetup();
    const puzzles = opts("#fcPanelCrosswords"), puzzlesTiled = tiled("#fcPanelCrosswords");
    xwStart();
    document.querySelector('.fc-tab[data-tab="games"]').click();
    return puzzles === "crossword|wordsearch" && opts("#fcPanelGames") === "match|listening|numbers|wordchain|sentences"
      && xw.state === xw.states.games && xw.state.mode === "match" && !document.querySelector("#fcPanelGames .fc-mt-tile")
      && document.querySelector("#fcPanelGames .fc-gs-mode").textContent === "Match"
      && puzzlesTiled && tiled("#fcPanelGames");
  })());
  xwStart();
  const mtTile = (side, i) => document.querySelector('#fcPanelGames .fc-mt-tile[data-side="' + side + '"][data-i="' + i + '"]');
  const mtClock = () => document.getElementById("fcMtClock").textContent;
  check("Match lays a round out as two columns of tiles, a clock where Check was, the progress line a segment a pair (a group a round), and only New game / How to play / Restart / Stats in the ⋯ menu", (() => {
    const p = xw.state.puzzle;
    const clues = p.placements.map(w => w.clue.toLowerCase());
    return document.querySelectorAll("#fcPanelGames .fc-mt-tile").length === p.rounds[0].length * 2
      && !document.getElementById("fcXwCheck") && !document.getElementById("fcXwHint") && mtClock() === "0:00.0"
      && !!document.querySelector("#fcPanelGames .fc-xw-actions #fcMtClock") && !document.querySelector("#fcPanelGames .fc-mt-hud")
      && document.querySelectorAll("#fcGameProg .fc-mt-prog-round").length === p.rounds.length
      && document.querySelectorAll("#fcGameProg .fc-mt-seg").length === p.placements.length
      && [...document.querySelectorAll("#fcPanelGames .fc-xw-menu-item")].map(b => b.textContent).join("|") === "New game|How to play|Restart|Stats"
      && new Set(clues).size === clues.length
      && document.querySelectorAll("#fcPanelGames [style]").length === 0;
  })());
  check("a wrong pair adds a second and clears nothing", (() => {
    mtTile("l", 0).click(); mtTile("r", 1).click();
    return mtClock() >= "0:01.0" && !mtTile("l", 0).disabled && mtTile("l", 0).classList.contains("fc-mt-wrong");
  })());
  check("a right pair -- either side first -- clears both tiles in place; missed before, its segment fills apricot", (() => {
    mtTile("r", 0).click(); mtTile("l", 0).click();
    return mtTile("l", 0).disabled && mtTile("r", 0).disabled && mtTile("r", 0).classList.contains("fc-mt-right")
      && document.querySelector("#fcGameProg .fc-mt-seg").classList.contains("fc-done-seg-missed");
  })());
  let mtBreakSeen = null;
  for (let round = 0; round < xw.state.puzzle.rounds.length; round++) {
    for (let i = 0; i < xw.state.puzzle.rounds[round].length; i++) {
      if (!mtTile("l", i).disabled) { mtTile("l", i).click(); mtTile("r", i).click(); }
    }
    // Wait for the round break (or the finish card), not a fixed time --
    // under CPU load the 350ms round change can run late.
    for (let waited = 0; waited < 5000; waited += 25) {
      if (document.querySelector("#fcPanelGames .fc-mt-done")) break;
      await new Promise(r => setTimeout(r, 25));
    }
    const brk = document.querySelector("#fcPanelGames .fc-mt-break");
    if (brk) {
      const c1 = mtClock();
      await new Promise(r => setTimeout(r, 250));
      if (!mtBreakSeen) {
        const rv = document.querySelector("#fcPanelGames .fc-mt-review");
        mtBreakSeen = { text: brk.textContent, still: mtClock() === c1, pauseOff: document.getElementById("fcMtPause").disabled,
          recap: !!rv && !!rv.querySelector(".fc-ls-missed-word .fc-ro-cell .fc-ls-written") && [...rv.querySelectorAll("li")].every(li => roCovered(li)) };
      }
      document.getElementById("fcMtNextRound").click();
    }
  }
  if (xw.state.puzzle.rounds.length > 1) {
    check("between rounds a break card says how the round went, the clock stopped and ⏸ dimmed, until Next round; the round's words under it, romaji covered until tapped",
      !!mtBreakSeen && /Round 1 of \d+ done/.test(mtBreakSeen.text) && /1 miss/.test(mtBreakSeen.text) && mtBreakSeen.still && mtBreakSeen.pauseOff && mtBreakSeen.recap);
  }
  check("clearing every round ends on the time, New best and the miss count, and the best time is read back from the log", (() => {
    const done = document.querySelector("#fcPanelGames .fc-mt-done");
    const last = window.RaumeStudy.flashcards.puzzleRuns.live("match").pop();
    return !!done && /New best/.test(done.querySelector(".fc-mt-badge").textContent)
      && /^\d+ pairs · 1 miss$/.test(done.querySelector(".fc-mt-delta").textContent)
      && xw.bestTime(last.setup) === last.ms;
  })());
  check("the finish card rings your pace per pair in its medal's colour and names the next tier", (() => {
    const done = document.querySelector("#fcPanelGames .fc-mt-done");
    const pace = done.querySelector(".fc-mt-pace");
    const run = window.RaumeStudy.flashcards.puzzleRuns.live("match").pop();
    const per = run.ms / run.n / 1000;
    const tier = per < 2 ? "gold" : per < 3 ? "silver" : per < 4 ? "bronze" : "none";
    return !!pace && pace.classList.contains("fc-mt-tier-" + tier) && !!pace.querySelector(".fc-mt-ring-arc[pathLength]")
      && pace.querySelector(".fc-mt-ring-num").textContent === per.toFixed(1) + "s"
      && /under \d\.\ds a pair|The fastest tier/.test(pace.querySelector(".fc-mt-tier-next").textContent);
  })());
  check("the finished Match is logged with its setup and both words of the wrong pair as missed, and its card offers Stats beside Play again", (() => {
    const last = window.RaumeStudy.flashcards.puzzleRuns.live("match").pop();
    const r0 = xw.state.puzzle.rounds[0];
    return last.setup === "flashcards|native|" + xw.state.puzzle.placements.length
      && last.missed.length === 2 && last.missed.includes(r0[0].id) && last.missed.includes(r0[1].id)
      && !!document.querySelector("#fcPanelGames .fc-mt-done + .fc-done-more #fcDoneStats");
  })());
  document.getElementById("fcXwReset").click();
  check("Restart plays the same words again from zero", mtClock() === "0:00.0" && !document.querySelector("#fcPanelGames .fc-mt-done")
    && document.querySelectorAll("#fcPanelGames .fc-mt-tile:not([disabled])").length === xw.state.puzzle.rounds[0].length * 2);
  await (async () => {
    const rounds = xw.state.puzzle.rounds;
    const split = document.getElementById("fcMtSplit");
    const hiddenAtStart = !!split && split.hidden;
    for (let i = 0; i < rounds[0].length; i++) { mtTile("l", i).click(); mtTile("r", i).click(); }
    check("after a round, a split chip beside the clock says how far ahead of or behind your best you are",
      hiddenAtStart && (rounds.length < 2 || (!split.hidden && /^[−+]\d+\.\ds$/.test(split.textContent)
        && /fc-mt-split-(ahead|behind)/.test(split.className))));
    document.getElementById("fcXwReset").click();
  })();

  check("Match stats keep the fastest round -- its time and how many pairs it had", (() => {
    const best = window.RaumeStudy.flashcards.puzzleRuns.bestRound();
    return !!best && best.ms > 0 && best.pairs >= 5 && best.pairs <= 6;
  })());
  await (async () => {
    const pauseBtn = document.getElementById("fcMtPause");
    const offBefore = pauseBtn.disabled;
    document.dispatchEvent(new window.Event("visibilitychange"));
    pauseBtn.click();
    check("before the first tap there is nothing to pause: ⏸ is dimmed and leaving brings no Paused card",
      offBefore && !document.querySelector("#fcPanelGames .fc-mt-pause"));
    mtTile("l", 0).click(); mtTile("r", 0).click();
    await new Promise(r => setTimeout(r, 120));
    document.getElementById("fcMtPause").click();
    const board = document.querySelector("#fcPanelGames .fc-mt");
    const c1 = mtClock();
    await new Promise(r => setTimeout(r, 250));
    check("⏸ stops the clock and covers the tiles with a Paused card: Resume, Restart, End game",
      mtClock() === c1 && board.classList.contains("fc-mt-paused") && !!board.querySelector(".fc-mt-pause")
      && window.getComputedStyle(board.querySelector(".fc-mt-cols")).display === "none"
      && !!document.getElementById("fcPauseResume") && !!document.getElementById("fcPauseRestart") && !!document.getElementById("fcPauseEnd"));
    const pb = document.getElementById("fcMtPause");
    check("paused, the toolbar's ⏸ turns ▶ (Resume), live, and tapping it resumes", pb.getAttribute("aria-label") === "Resume" && !pb.disabled
      && (() => { pb.click(); const ok = !board.classList.contains("fc-mt-paused") && pb.getAttribute("aria-label") === "Pause"; pb.click(); return ok && board.classList.contains("fc-mt-paused"); })());
    document.getElementById("fcPauseResume").click();
    check("Resume brings the same board back, the pair already cleared still cleared",
      !board.classList.contains("fc-mt-paused") && !board.querySelector(".fc-mt-pause") && mtTile("l", 0).disabled);
    const before = window.RaumeStudy.flashcards.puzzleRuns.live("match").length;
    document.getElementById("fcMtPause").click();
    document.getElementById("fcPauseEnd").click();
    const done = document.querySelector("#fcPanelGames .fc-mt-done");
    check("End game before any round is finished shows what you played and logs nothing",
      !!done && /Ended after 0 of \d+ round/.test(done.textContent) && /nothing is counted/.test(done.textContent)
      && window.RaumeStudy.flashcards.puzzleRuns.live("match").length === before && !!document.getElementById("fcDoneStats"));
    document.getElementById("fcXwReset").click();
    if (xw.state.puzzle.rounds.length > 1) {
      const pr = window.RaumeStudy.flashcards.puzzleRuns, r0 = xw.state.puzzle.rounds[0];
      const bestsBefore = JSON.stringify(pr.styleStats("match").bests.map(b => [b.setup, b.best.id]));
      for (let i = 0; i < r0.length; i++) { mtTile("l", i).click(); mtTile("r", i).click(); }
      for (let waited = 0; waited < 5000 && !document.querySelector("#fcPanelGames .fc-mt-break"); waited += 25) await new Promise(r => setTimeout(r, 25));
      // End from the round break: ⏸ is dimmed there, so end straight from a fresh pause of round 2.
      document.getElementById("fcMtNextRound").click();
      document.getElementById("fcMtPause").click();
      document.getElementById("fcPauseEnd").click();
      const last = pr.live("match").pop();
      const card = document.querySelector("#fcPanelGames .fc-mt-done").textContent;
      check("End game after finished rounds counts those rounds (pairs, time, fastest round) as an ended game -- never a best",
        last.ended === true && last.n === r0.length && last.splits.length === 1 && last.sizes.join() === String(r0.length)
        && /Ended after 1 of/.test(card) && new RegExp("The " + r0.length + " pairs I finished count").test(card)
        && JSON.stringify(pr.styleStats("match").bests.map(b => [b.setup, b.best.id])) === bestsBefore);
      document.getElementById("fcXwReset").click();
    }
  })();

  const xwIndex = window.RaumeStudy.flashcards.vocabIndex.getVocabIndex();
  const writtenOf = id => String(xwIndex[id].jpPlain || xwIndex[id].jpReading).replace(/^〜/, "");
  xwPick("script", "native");
  check("Japanese in Match is the word as written -- kanji and all, not its reading", (() => {
    const ps = xw.state.puzzle.placements;
    return ps.length >= 6 && ps.every(w => w.answer === writtenOf(w.id))
      && document.querySelector('#fcPanelGames .fc-mt-tile[data-side="l"]').getAttribute("lang") === "ja";
  })());
  document.querySelector('.fc-tab[data-tab="crosswords"]').click();
  xwPick("script", "native");
  xwPick("mode", "wordsearch");
  check("...and in a word search, leaving out one-kanji words, a found word's kanji under their furigana (no brackets), and the grid's kanji read too -- 銀行 split into ぎん, こう; a word read whole (今日) left bare", (() => {
    const ps = xw.state.puzzle.placements;
    const kanjiItem = ps.findIndex(w => /[一-龯]/.test(w.answer));
    const answer = kanjiItem === -1 ? null : document.querySelector('#fcPanelCrosswords .fc-ws-list li[data-i="' + kanjiItem + '"] .fc-ws-answer');
    const grid = document.querySelector("#fcPanelCrosswords .fc-ws-grid");
    const kanjiCells = [...grid.querySelectorAll(".fc-ws-cell")].filter(c => /[一-龯]/.test(c.firstChild ? c.firstChild.textContent : ""));
    const split = window.RaumeStudy.data.splitReading;
    return ps.every(w => w.answer === writtenOf(w.id) && w.answer.length >= 2)
      && (!answer || (!!answer.querySelector("ruby rt") && !answer.textContent.includes("（")))
      && xw.state.wsFurigana && grid.classList.contains("fc-ws-furigana")
      && (!kanjiCells.length || kanjiCells.some(c => c.querySelector(".fc-ws-rt")))
      && (split("銀行", "ぎんこう") || []).join() === "ぎん,こう" && split("今日", "きょう") === null
      && document.querySelectorAll("#fcPanelCrosswords [style]").length === 0;
  })());
  xwPick("mode", "crossword");
  check("back from Word search, Crossword keeps the layout I picked (Arrows)", xw.state.mode === "arroword" && xw.state.layout === "arrows");
  xwPick("layout", "numbered");
  check("a crossword doesn't offer Japanese (a square can't take a whole kanji) -- it plays in Hiragana, keeping Japanese as my pick for Word search", (() => {
    xwSetup();
    const opts = [...document.querySelectorAll('#fcPanelCrosswords .fc-gs-opt[data-pick="script"]')].map(o => o.dataset.value);
    const ticked = document.querySelector('#fcPanelCrosswords .fc-gs-opt[data-pick="script"][aria-checked="true"]');
    xwStart();
    return xw.state.script === "native" && !!ticked && ticked.dataset.value === "hiragana"
      && opts.indexOf("native") === -1 && opts.indexOf("hiragana") !== -1
      && xw.state.puzzle.placements.every(p => /^[ぁ-ゖー]+$/.test(p.answer));
  })());
  xwPick("script", "romaji");

  // Listening: speech can't run in jsdom, so speak() is stubbed to record
  // what it was asked to say; the choice logic is what's tested.
  const speech = window.RaumeStudy.shared.speech, realSpeak = speech.speak, spoken = [];
  speech.speak = t => spoken.push(t);
  const meanings = c => c.toLowerCase().split(/,\s+(?![^(]*\))/).map(m => m.replace(/^to\s+/, "").trim());
  const sharesMeaning = (a, b) => meanings(a.clue).some(m => meanings(b.clue).includes(m));
  check("Listening questions: the right word plus 3 wrong choices, never two sharing a meaning, from the same table first", (() => {
    const pool = xw.tableWordPool(xw.state.tables.length ? xw.state.tables : [1]);
    const p = xw.buildListening(pool, 10);
    return p.questions.length === Math.min(10, pool.length) && p.questions.every(q => {
      const clash = q.choices.some((a, i) => q.choices.some((b, j) => i < j && sharesMeaning(a, b)));
      // Another table's word only once the same table has no fitting one left.
      const spare = pool.some(w => w.tableId === q.word.tableId && q.choices.indexOf(w) === -1 && !q.choices.some(c => sharesMeaning(c, w)));
      return q.choices.length === 4 && q.choices.indexOf(q.word) !== -1 && !clash
        && (!spare || q.choices.every(c => c.tableId === q.word.tableId));
    });
  })());
  check("Listening never pairs やさしい (easy) with かんたん (easy, simple), and Match never puts two words sharing a meaning in one round", (() => {
    const pool = xw.tableWordPool([6]);
    const yasashii = pool.find(w => w.answer === "やさしい"), kantan = pool.find(w => w.answer === "かんたん");
    const p = xw.buildListening(pool, pool.length);
    // Rounds are random, so build many: one twin pair left for the last
    // open seat used to slip through now and then.
    const matches = Array.from({ length: 60 }, () => xw.buildMatch(pool, pool.length));
    return !!yasashii && !!kantan && p.questions.every(q => !(q.choices.includes(yasashii) && q.choices.includes(kantan)))
      && matches.every(m => m.placements.length === pool.length && [].concat(...m.rounds).length === pool.length
        && m.rounds.every(r => !r.some((a, i) => r.some((b, j) => i < j && sharesMeaning(a, b)))));
  })());
  check("two words that only share a reading both play: 切る and 着る", (() => {
    const kiru = xw.tableWordPool([7]).filter(w => w.answer === "きる");
    return kiru.length === 2 && kiru[0].clue !== kiru[1].clue;
  })());
  document.body.classList.remove("ja-voice-ready");
  document.querySelector('.fc-tab[data-tab="games"]').click();
  xwPick("mode", "listening");
  check("with no Japanese voice or recorded audio, Listening says so instead of a silent game", /no Japanese voice/.test(document.querySelector("#fcPanelGames .fc-ls").textContent)
    && !document.querySelector("#fcPanelGames .fc-ls-choice"));
  check("Listening's setup has no Script row -- you hear the word", (() => {
    xwSetup();
    const none = !document.querySelector('#fcPanelGames [data-pick="script"]') && !!document.querySelector('#fcPanelGames [data-pick="size"]');
    xwStart();
    return none;
  })());
  check("Word count offers All words for Listening but stops at 100 for Match, and All drops to 100 on switching to Match", (() => {
    xwSetup();
    const opt = v => !!document.querySelector('#fcGsMenu-size .fc-gs-opt[data-value="' + v + '"]');
    const before = xw.state.size;
    const lsAll = opt(9999);
    xw.state.size = 9999;
    const radio = v => { const r = document.querySelector('#fcPanelGames .fc-gs-radio[value="' + v + '"]'); r.checked = true; r.dispatchEvent(new window.Event("change", { bubbles: true })); };
    radio("match");
    const mt = !opt(9999) && opt(100) && xw.state.size === 100;
    radio("listening");
    xw.state.size = before;
    xwStart();
    return lsAll && mt;
  })());
  document.body.classList.add("ja-voice-ready");
  document.getElementById("fcLsRetry").click();
  const lsQ = () => xw.state.puzzle.questions;
  const lsChoices = () => [...document.querySelectorAll("#fcPanelGames .fc-ls-choice")];
  const lsCount = () => document.getElementById("fcLsCount").textContent;
  check("Listening: a big ▶, four English choices, no Script row, a question counter and only New game / How to play / Restart / Stats in the ⋯ menu", (() => {
    return !!document.querySelector("#fcPanelGames .fc-ls-play") && lsChoices().length === 4
      && !document.querySelector('#fcPanelGames [data-pick="script"]') && lsCount() === "1 / " + lsQ().length
      && [...document.querySelectorAll("#fcPanelGames .fc-xw-menu-item")].map(b => b.textContent).join("|") === "New game|How to play|Restart|Stats"
      && document.querySelector("#fcPanelGames .fc-ls-word").hidden
      && document.querySelectorAll("#fcPanelGames [style]").length === 0;
  })());
  check("▶ says the word -- the exact reading the speaker buttons play", (() => {
    document.querySelector("#fcPanelGames .fc-ls-play").click();
    return spoken[spoken.length - 1] === lsQ()[0].word.speak && !!lsQ()[0].word.speak;
  })());
  check("a wrong pick: ✕ on it, ✓ on the right one, the word shown as written, and it waits for Next", (() => {
    const q = lsQ()[0];
    const wrong = lsChoices()[q.choices.findIndex(c => c !== q.word)];
    wrong.click();
    const right = lsChoices()[q.choices.indexOf(q.word)];
    const word = document.querySelector("#fcPanelGames .fc-ls-word");
    // the word as written, its furigana left out (a kanji word's <rt>s sit in its text)
    const bare = word.cloneNode(true);
    bare.querySelectorAll("rt").forEach(rt => rt.remove());
    return wrong.classList.contains("fc-mt-wrong") && right.classList.contains("fc-mt-right") && lsChoices().every(b => b.hasAttribute("data-done"))
      && !word.hidden && bare.textContent.includes(String(xwIndex[q.word.id].jpPlain || q.word.answer).replace(/^〜/, ""))
      && !document.querySelector("#fcPanelGames .fc-ls-next").hidden && roCovered(word);
  })());
  check("the answer's romaji shows only when I tap the word, and hides on a second tap", (() => {
    const cell = document.querySelector("#fcPanelGames .fc-ls-word .fc-ro-cell");
    cell.click();
    const shown = cell.getAttribute("aria-expanded") === "true" && cell.querySelector(".fc-ro-hid").textContent.trim() !== "";
    cell.click();
    return shown && roCovered(document.querySelector("#fcPanelGames .fc-ls-word"));
  })());
  // A word's clue as a game shows it: its note grey, without brackets.
  const clueShown = w => {
    const note = window.RaumeStudy.flashcards.vocabIndex.getVocabIndex()[w.id].englishNote;
    return note ? w.clue.replace(" (" + note + ")", " " + note) : w.clue;
  };
  check("answer feel: a drawn ✕ on the wrong pick, a ✓ and a ring on the right one, the first segment of the progress line apricot", (() => {
    const q = lsQ()[0];
    const right = lsChoices()[q.choices.indexOf(q.word)];
    const wrong = document.querySelector("#fcPanelGames .fc-mt-wrong");
    return right.classList.contains("fc-fb") && right.classList.contains("fc-fb-ring") && !!right.querySelector(".fc-fb-mark")
      && wrong.classList.contains("fc-fb") && !!wrong.querySelector(".fc-fb-mark") && right.querySelector(".fc-ls-choice-en").textContent === clueShown(q.word)
      && !document.getElementById("fcStreak") && document.querySelectorAll("#fcGameProg .fc-mt-seg").length === lsQ().length
      && document.querySelector("#fcGameProg .fc-mt-seg").classList.contains("fc-done-seg-missed");
  })());
  check("once answered, every choice shows its Japanese under its English and plays it on a tap, staying in place", (() => {
    const q = lsQ()[0], tiles = lsChoices(), other = tiles.find(b => !b.classList.contains("fc-mt-right") && !b.classList.contains("fc-mt-wrong"));
    const c = q.choices[+other.dataset.i], top = other.offsetTop;
    other.click();
    return tiles.every(b => b.querySelector(".fc-ls-choice-en + .fc-ls-choice-jp .fc-ls-choice-say"))
      && spoken[spoken.length - 1] === c.speak && !other.classList.contains("fc-mt-wrong") && other.offsetTop === top
      && !document.querySelector("#fcPanelGames .fc-ls-next").hidden;
  })());
  document.querySelector("#fcPanelGames .fc-ls-next").click();
  check("Next moves on and says the next word, the counter's number rolling up", lsCount() === "2 / " + lsQ().length && spoken[spoken.length - 1] === lsQ()[1].word.speak
    && !!document.querySelector("#fcLsCount .fc-fb-roll"));
  {
    const ids = lsQ().map(q => q.word.id).join();
    xwSetup();
    const kept = JSON.parse(window.localStorage.getItem("raume-games-saved") || "{}").listening;
    check("‹ back keeps the unfinished game on this device: the setup offers Resume beside New game, and one grey line says how far it got",
      !!kept && kept.progress.marks.length === 1 && !!xwPanel().querySelector("#fcGsStart[data-resume]") && !!xwPanel().querySelector("#fcGsNew")
      && /^Unfinished game from .+ · 0 of 1 right so far$/.test(xwPanel().querySelector("#fcGsSaved").textContent));
    xwStart();
    check("Resume picks up at the same question with the same words, the first segment still apricot",
      lsCount() === "2 / " + lsQ().length && lsQ().map(q => q.word.id).join() === ids
      && document.querySelector("#fcGameProg .fc-mt-seg").classList.contains("fc-done-seg-missed")
      && lsQ()[1].choices.includes(lsQ()[1].word));
  }
  await fastGamePauses(window, async () => { for (let i = 1; i < lsQ().length; i++) {
    const q = lsQ()[i];
    lsChoices()[q.choices.indexOf(q.word)].click();
    if (i === 1) {
      const pick = lsChoices()[q.choices.indexOf(q.word)];
      check("a right pick springs, gets its ✓, and fills the next segment teal",
        pick.classList.contains("fc-fb-press") && !!pick.querySelector(".fc-fb-mark")
        && document.querySelectorAll("#fcGameProg .fc-mt-seg")[1].classList.contains("fc-done-seg-right")
        && document.getElementById("fcGameProg").getAttribute("aria-valuenow") === "2");
    }
    if (i === 5) {
      check("the line fills a segment a question, in order: one apricot, then five teal", document.querySelectorAll("#fcGameProg .fc-done-seg-missed").length === 1
        && document.querySelectorAll("#fcGameProg .fc-done-seg-right").length === 5
        && !(document.querySelectorAll("#fcGameProg .fc-mt-seg")[6]?.className || "").includes("fc-done-seg"));
    }
    for (let waited = 0; waited < 5000; waited += 25) {
      if (document.querySelector("#fcPanelGames .fc-mt-done") || lsCount().startsWith((i + 2) + " /")) break;
      await new Promise(r => setTimeout(r, 25));
    }
  } });
  check("a finished Listening game keeps the word you got wrong as missed", (() => {
    const last = window.RaumeStudy.flashcards.puzzleRuns.live("listening").pop();
    return !!last && last.missed.join() === String(lsQ()[0].word.id) && /\|\d+$/.test(last.setup);
  })());
  check("a right pick moves on by itself; the end card scores it and the list under it has the missed word with a speaker to hear it again", (() => {
    const done = document.querySelector("#fcPanelGames .fc-mt-done");
    // The missed words sit under the result card and its Stats row, in their own list card.
    const missed = done ? [...document.querySelectorAll("#fcPanelGames .fc-mt-done + .fc-done-more + .help-head + .fc-ls-missed li")] : [];
    if (!done || missed.length !== 1) return false;
    const n = lsQ().length;
    missed[0].querySelector(".fc-ls-say").click();
    return done.querySelector(".fc-mt-done-time").textContent === (n - 1) + " / " + n
      && missed[0].textContent.includes(clueShown(lsQ()[0].word)) && spoken[spoken.length - 1] === lsQ()[0].word.speak;
  })());
  document.getElementById("fcXwReset").click();
  check("Restart asks the same questions again from the first", lsCount() === "1 / " + lsQ().length && lsChoices().length === 4 && !document.querySelector("#fcPanelGames .fc-mt-done"));
  check("Listening pauses too: the choices hidden behind the Paused card, End game shows the score so far and logs nothing", (() => {
    const before = window.RaumeStudy.flashcards.puzzleRuns.live("listening").length;
    document.getElementById("fcMtPause").click();
    const board = document.querySelector("#fcPanelGames .fc-ls");
    const paused = board.classList.contains("fc-mt-paused") && !!board.querySelector(".fc-mt-pause");
    document.getElementById("fcPauseEnd").click();
    const done = document.querySelector("#fcPanelGames .fc-mt-done");
    const ok = paused && !!done && /Ended after 0 of \d+ words/.test(done.textContent) && /nothing is counted/.test(done.textContent)
      && window.RaumeStudy.flashcards.puzzleRuns.live("listening").length === before;
    document.getElementById("fcXwReset").click();
    return ok;
  })());

  console.log("Flashcards: Numbers");
  const nums = window.RaumeStudy.data.numberQuestions, num = id => nums.find(q => q.id === "n-" + id);
  check("every number question is asked once, sounds like no other, and fills each blank with digits (only an hour's minutes may be empty)", (() => {
    const uniq = k => new Set(nums.map(k)).size === nums.length;
    return nums.length > 900 && uniq(q => q.id) && uniq(q => q.say)
      && nums.every(q => q.a.every((v, i) => /^\d+$/.test(v) || (q.kind === "time" && i === 1 && v === "")) && /^[ぁ-んゼロ、]+$/.test(q.say));
  })());
  check("the irregular readings are right", Object.entries({
    "price-300": "さんびゃくえん", "price-600": "ろっぴゃくえん", "price-800": "はっぴゃくえん", "price-3800": "さんぜんはっぴゃくえん", "price-8300": "はっせんさんびゃくえん", "price-10000": "いちまんえん",
    "time-4-": "よじ", "time-7-30": "しちじはん", "time-9-10": "くじじゅっぷん",
    "day-20": "はつか", "date-4-20": "しがつはつか", "date-7-8": "しちがつようか", "date-9-1": "くがつついたち", "date-1-14": "いちがつじゅうよっか", "date-12-24": "じゅうにがつにじゅうよっか", "date-2-29": "にがつにじゅうくにち",
    "age-1": "いっさい", "age-18": "じゅうはっさい", "age-20": "はたち", "age-30": "さんじゅっさい", "people-1": "ひとり", "people-2": "ふたり", "people-4": "よにん", "people-14": "じゅうよにん",
    "number-12": "じゅうに", "number-15": "じゅうご", "phone-07007927524": "ゼロななゼロの、ゼロななきゅうにいの、ななごおにいよん"
  }).every(([id, say]) => num(id) && num(id).say === say));
  const realHasClip = speech.hasClip;
  speech.hasClip = () => false;
  xwPick("mode", "numbers");
  xwSetup();
  check("with no recordings Numbers can't start, and never falls back on the device's voice", document.getElementById("fcGsStart").disabled
    && /recordings only/.test(document.querySelector("#fcPanelGames .fc-gs-why").textContent));
  speech.hasClip = t => nums.some(q => q.say === t && q.kind !== "phone");
  check("Kind lists only what has recordings, with no Words from or JLPT level", (() => {
    xwPick("mode", "numbers");
    xwSetup();
    const kinds = [...document.querySelectorAll('#fcGsMenu-numbers .fc-gs-opt')].map(o => o.dataset.value).join("|");
    return kinds === "all|number|price|time|date|people" && !document.querySelector("#fcPanelGames #fcXwSource") && !document.querySelector('#fcPanelGames [data-pick="levels"]');
  })());
  check("a mixed round takes each kind in turn", (() => {
    const p = xw.buildNumbers(xw.numberPool("all"), 14), by = {};
    p.questions.forEach(q => { by[q.kind] = (by[q.kind] || 0) + 1; });
    return p.questions.length === 14 && Object.keys(by).length === 7 && Object.values(by).every(n => n === 2);
  })());
  check("an answer is its digits: 05 minutes is 5, the hour alone is :00, a phone number keeps every 0", xw.numberRight(num("time-4-5"), ["4", "05"])
    && xw.numberRight(num("time-4-"), ["04", "00"]) && !xw.numberRight(num("time-4-5"), ["4", ""]) && !xw.numberRight(num("date-7-8"), ["7", "4"])
    && !xw.numberRight({ kind: "phone", a: ["07001372459"] }, ["7001372459"]));
  xwPick("numbers", "date");
  xw.state.puzzle.questions.splice(0, 2, num("date-7-8"), num("date-4-20"));
  document.getElementById("fcXwReset").click();
  const nmKey = k => document.querySelector('#fcPanelGames .fc-nm-key[data-k="' + k + '"]');
  const nmText = () => document.querySelector("#fcPanelGames .fc-nm-answers").textContent.replace(/\u200b/g, "");
  const nmGo = () => document.querySelector("#fcPanelGames .fc-nm-go");
  check("a date types as 7月8日, 月 going on to the day and delete stepping back, and Check waits for both", (() => {
    const empty = nmGo().disabled && nmText() === "月日";
    nmKey("next").click();
    nmKey(7).click(); nmKey("next").click();
    const half = nmGo().disabled && nmText() === "7月日";
    nmKey(4).click(); nmKey("del").click(); nmKey("del").click(); nmKey("del").click();
    const back = nmText() === "月日";
    [7, "next", 4].forEach(k => nmKey(k).click());
    document.querySelector("#fcPanelGames .fc-ls-play").click();
    return empty && half && back && nmText() === "7月4日" && !nmGo().disabled && spoken[spoken.length - 1] === "しちがつようか"
      && document.querySelectorAll("#fcPanelGames [style]").length === 0;
  })());
  check("a wrong one keeps my answer beside the right one, shows the reading and waits for Next", (() => {
    nmGo().click();
    const bad = document.querySelector("#fcPanelGames .fc-nm-answer.fc-mt-wrong"), ok = document.querySelector("#fcPanelGames .fc-nm-answer.fc-mt-right");
    const word = document.querySelector("#fcPanelGames .fc-ls-word");
    return bad.textContent === "7月4日" && ok.textContent === "7月8日" && !word.hidden && /しちがつ ようか/.test(word.textContent)
      && nmGo().textContent === "Next" && nmKey(1).disabled && document.querySelectorAll("#fcGameProg .fc-done-seg-missed").length === 1;
  })());
  check("from a keyboard: Return goes on, digits type, Space is 月, Backspace deletes and Return checks", (() => {
    const key = k => document.dispatchEvent(new window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
    key("Enter");
    const second = document.getElementById("fcLsCount").textContent.startsWith("2 /") && spoken[spoken.length - 1] === "しがつはつか";
    ["4", " ", "2", "1", "Backspace", "0"].forEach(key);
    const typed = nmText() === "4月20日";
    key("Enter");
    return second && typed && document.querySelectorAll("#fcPanelGames .fc-nm-answer").length === 1 && !!document.querySelector("#fcPanelGames .fc-nm-answer.fc-mt-right");
  })());
  check("a recording that can't play says so on the card, never the device's voice", (() => {
    const stub = speech.speak;
    speech.speak = (t, failed) => failed();
    document.getElementById("fcXwReset").click();
    document.querySelector("#fcPanelGames .fc-ls-play").click();
    speech.speak = stub;
    const said = /Couldn’t play it/.test(document.querySelector("#fcPanelGames .fc-ls-hint").textContent);
    document.querySelector("#fcPanelGames .fc-ls-play").click();
    return said && /tap to hear it again/.test(document.querySelector("#fcPanelGames .fc-ls-hint").textContent);
  })());
  check("paused, keys never reach the number behind the card, and Return resumes", (() => {
    const key = k => document.dispatchEvent(new window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
    ["7", " ", "4"].forEach(key);
    document.getElementById("fcMtPause").click();
    ["1", "Backspace"].forEach(key);
    const kept = nmText() === "7月4日";
    key("Enter");
    return kept && !document.querySelector("#fcPanelGames .fc-mt-pause") && nmGo().textContent === "Check" && nmText() === "7月4日";
  })());
  check("a round left part-way resumes at its next number, the miss still marked", (() => {
    nmGo().click();
    const kind = xw.state.numbers;
    xwSetup();
    const resume = [...document.querySelectorAll("#fcPanelGames .fc-btn")].find(b => b.textContent === "Resume");
    resume.click();
    return xw.state.numbers === kind && document.getElementById("fcLsCount").textContent.startsWith("2 /") && nmText() === "月日"
      && document.querySelectorAll("#fcGameProg .fc-done-seg-missed").length === 1 && nmKey("next") !== null;
  })());
  check("End game logs it as Numbers, its misses kept out of Tricky words", (() => {
    document.getElementById("fcMtPause").click();
    document.getElementById("fcPauseEnd").click();
    const run = window.RaumeStudy.flashcards.puzzleRuns.live("numbers").pop();
    return run.n === 1 && run.right === 0 && run.ended && /^numbers\|date\|/.test(run.setup) && !(run.missed || []).length;
  })());
  speech.hasClip = realHasClip;
  xwPick("mode", "listening");
  speech.speak = realSpeak;

  console.log("Flashcards: Sentences");
  check("every Everyday Sentence cuts into its pieces cleanly (each with its own furigana and particles); one- and two-piece sentences sit out", (() => {
    const rows = window.RaumeStudy.data.vocabularyTables.flatMap(t => t.rows).filter(r => r.tiles);
    const plain = segs => segs.map(s => s.kanji || s.text || s.p).join("");
    const cut = rows.every(r => { const segs = xw.tileSegments(r); return !!segs && segs.every((s, i) => plain(s) === r.tiles[i]); });
    return rows.length >= 200 && cut;
  })());
  xwPick("mode", "sentences");
  check("Sentences' setup: Exercise, Register, JLPT level and Sentence count, no Words from or Script; Register narrows the pool to polite or casual", (() => {
    xwSetup();
    const panel = document.querySelector("#fcPanelGames");
    const rows = [...panel.querySelectorAll(".fc-gs-pick")].map(b => b.dataset.pick || b.id).join("|");
    const exercises = [...panel.querySelectorAll('.fc-gs-opt[data-pick="exercise"]')].map(o => o.textContent).join("|");
    const label = panel.querySelector('.fc-gs-pick[data-pick="size"] .set-label').textContent;
    const byId = id => window.RaumeStudy.vocab.rawRow(id);
    const regs = {};
    ["polite", "casual", "both"].forEach(r => { xw.state.register = r; regs[r] = xw.sentencePool(); });
    xw.state.register = "both";
    return rows === "exercise|register|levels|size" && exercises === "Build|Particles|Verb form|Meaning" && label === "Sentence count" && !panel.querySelector("#fcXwSource")
      && regs.polite.every(s => byId(s.id).enNote !== "casual") && regs.casual.every(s => byId(s.id).enNote === "casual")
      && regs.both.length === regs.polite.length + regs.casual.length && regs.both.every(s => s.tiles.length >= 3);
  })());
  xwStart();
  const sbQ = () => document.querySelector("#fcPanelGames .fc-sb-clue").textContent;
  const sbCur = () => xw.state.puzzle.questions.find(q => q.word.clue === sbQ());
  const sbTap = i => document.querySelector('#fcPanelGames .fc-sb-bank .fc-sb-tile[data-t="' + i + '"]').click();
  check("a Sentences question: the English, an empty line, the sentence's own pieces (furigana on kanji, particles marked), a counter", (() => {
    const q = sbCur();
    const bank = [...document.querySelectorAll("#fcPanelGames .fc-sb-bank .fc-sb-tile")];
    const kanjiTile = q.word.segs.findIndex(s => s.some(x => x.kanji)), pTile = q.word.segs.findIndex(s => s.some(x => x.p));
    return !!q && bank.length === q.word.tiles.length && !!document.querySelector("#fcPanelGames .fc-sb-line-empty")
      && (kanjiTile === -1 || !!document.querySelector('#fcPanelGames .fc-sb-bank .fc-sb-tile[data-t="' + kanjiTile + '"] rt'))
      && (pTile === -1 || !!document.querySelector('#fcPanelGames .fc-sb-bank .fc-sb-tile[data-t="' + pTile + '"] .particle'))
      && document.getElementById("fcLsCount").textContent === "1 / " + xw.state.puzzle.questions.length
      && q.order.map(i => q.word.tiles[i]).join("") !== q.word.answer
      && document.querySelectorAll("#fcPanelGames .fc-sb-ghost[aria-hidden=true] .fc-sb-ghost-tile").length >= q.word.tiles.length
      && document.querySelectorAll("#fcPanelGames [style]").length === 0;
  })());
  const sbFirst = sbCur();
  check("tapping a placed piece sends just that one back to the bank", (() => {
    sbTap(0); sbTap(1);
    document.querySelector('#fcPanelGames .fc-sb-placed[data-at="0"]').click();
    const placed = [...document.querySelectorAll("#fcPanelGames .fc-sb-placed")].map(t => +t.dataset.t);
    const ok = placed.join() === "1" && !document.querySelector('#fcPanelGames .fc-sb-bank .fc-sb-tile[data-t="0"]').disabled;
    document.querySelector("#fcPanelGames .fc-sb-placed").click();
    return ok && !document.querySelector("#fcPanelGames .fc-sb-placed");
  })());
  // The line as it reads once its pieces have settled: each placed piece
  // by its flex-order class.
  const sbSettled = () => [...document.querySelectorAll("#fcPanelGames .fc-sb-row .fc-sb-placed")]
    .map(t => ({ k: +(t.className.match(/fc-sb-o(\d+)/) || [0, 0])[1], text: sbCur() ? sbCur().word.tiles[+t.dataset.t] : "" }))
    .sort((a, b) => a.k - b.k).map(x => x.text).join("");
  // The line marks against, and settles into, the accepted order closest to
  // what was placed -- not always the first one.
  const sbNear = (w, placed) => {
    let near = null, nearHits = -1;
    w.orders.forEach(o => {
      const hits = placed.filter((t, k) => w.tiles[t] === w.tiles[o[k]]).length;
      if (hits > nearHits) { near = o; nearHits = hits; }
    });
    return near;
  };
  // In another order than the table's, the sentence as written shows too, so
  // the romaji under it matches; in the table's own, never the Japanese again.
  const sbWritten = (w, order) => !!document.querySelector("#fcPanelGames .fc-sb-answer .fc-sb-answer-head") === (order.map(i => w.tiles[i]).join("") !== w.answer);
  check("a wrong order: each piece takes ✓ or ✕ where it stood, the line slides into the right order in place, only the romaji follows, Next waits -- and it comes back at the end", (() => {
    const rev = [...sbFirst.word.tiles.keys()].reverse();
    rev.forEach(sbTap);
    const tiles = sbFirst.word.tiles, near = sbNear(sbFirst.word, rev);
    const ans = document.querySelector("#fcPanelGames .fc-sb-answer");
    const pieces = [...document.querySelectorAll("#fcPanelGames .fc-sb-row .fc-sb-placed")];
    const marks = pieces.every((t, k) => {
      const ok = tiles[rev[k]] === tiles[near[k]];
      return t.classList.contains(ok ? "fc-sb-ok" : "fc-sb-off") && !!t.querySelector(".fc-fb-mark");
    });
    const ok = document.querySelector("#fcPanelGames .fc-sb-line").classList.contains("fc-sb-wrong")
      && pieces.length === sbFirst.word.tiles.length && marks && pieces.some(t => t.classList.contains("fc-sb-off"))
      && sbSettled() === near.map(i => tiles[i]).join("") && sbWritten(sbFirst.word, near)
      && !ans.hidden && ans.textContent.includes(sbFirst.word.romaji) && !document.querySelector("#fcPanelGames .fc-ls-next").hidden
      && [...document.querySelectorAll("#fcPanelGames .fc-sb-bank .fc-sb-tile")].every(t => t.disabled);
    document.querySelector("#fcPanelGames .fc-ls-next").click();
    return ok && sbQ() !== sbFirst.word.clue;
  })());
  const sbSegs = () => [document.querySelectorAll("#fcGameProg .fc-mt-seg").length, document.querySelectorAll('#fcGameProg [class*="fc-done-seg"]').length];
  check("a miss's second go is one more in the count and on the line, so the line only fills on the last answer", (() => {
    const n = xw.state.puzzle.questions.length;
    return document.getElementById("fcLsCount").textContent === "2 / " + (n + 1) && sbSegs().join() === (n + 1) + ",1";
  })());
  check("the right order washes the line sage; under it only the romaji (the line is the sentence), with Next", (() => {
    const w = sbCur().word;
    w.tiles.forEach((t, i) => sbTap(i));
    const ans = document.querySelector("#fcPanelGames .fc-sb-answer");
    const ok = document.querySelector("#fcPanelGames .fc-sb-line").classList.contains("fc-sb-right")
      && [...document.querySelectorAll("#fcPanelGames .fc-sb-row .fc-sb-placed")].every(t => t.classList.contains("fc-sb-ok") && t.querySelector(".fc-fb-mark"))
      && !ans.hidden && ans.textContent.includes(w.romaji) && !ans.querySelector(".fc-sb-whole");
    document.querySelector("#fcPanelGames .fc-ls-next").click();
    return ok;
  })());
  let sbRevealOk = null, sbLeft = null;
  for (let k = 0; k < 80 && !document.querySelector("#fcPanelGames .fc-mt-done"); k++) {
    const w = sbCur().word;
    // The missed sentence's second go: one piece, then Show answer.
    if (w.id === sbFirst.word.id && sbRevealOk === null) {
      const first = sbCur().order[0];
      sbTap(first);
      sbLeft = sbSegs();
      document.querySelector("#fcPanelGames .fc-sb-reveal").click();
      const given = document.querySelectorAll("#fcPanelGames .fc-sb-row .fc-sb-given").length;
      sbRevealOk = sbSettled() === sbNear(w, [first]).map(i => w.tiles[i]).join("") && sbWritten(w, sbNear(w, [first])) && given === w.tiles.length - 1
        && document.querySelectorAll("#fcPanelGames .fc-sb-row .fc-fb-mark").length === 1;
    } else w.tiles.forEach((t, i) => sbTap(i));
    document.querySelector("#fcPanelGames .fc-ls-next").click();
  }
  check("the line still has a segment to fill at the missed sentence's second go", !!sbLeft && sbLeft[1] === sbLeft[0] - 1);
  check("Show answer on Build: the pieces I placed are marked, the rest arrive in the line, all in the right order", sbRevealOk === true);
  check("the end scores first-time sentences, lists the one to build again, and logs a sentences game", (() => {
    const done = document.querySelector("#fcPanelGames .fc-mt-done");
    const n = xw.state.puzzle.questions.length;
    const last = window.RaumeStudy.flashcards.puzzleRuns.live("sentences").pop();
    const list = [...document.querySelectorAll("#fcPanelGames .fc-ls-missed li")].map(li => li.textContent).join("|");
    return !!done && done.querySelector(".fc-mt-done-time").textContent === (n - 1) + " / " + n && list.includes(sbFirst.word.clue)
      && !!last && last.right === n - 1 && last.n === n && last.missed.join() === sbFirst.word.id && last.setup === "sentences|both|" + n;
  })());
  console.log("Flashcards: Sentences › Particles");
  check("Particles blanks the grammar particles and a question's closing か, never よ / ね / な", (() => {
    const pb = jp => xw.particleBlanks(jp).map(i => jp[i].p).join("");
    return pb([{ text: "わたし" }, { p: "は" }, { text: "学生です" }, { p: "か" }, { text: "。" }]) === "はか"
      && pb([{ text: "いい" }, { p: "ね" }, { text: "。" }]) === "" && pb([{ text: "これ" }, { p: "か" }, { text: "それ" }]) === ""
      && pb([{ text: "パン" }, { p: "を" }, { text: "食べる" }, { p: "よ" }]) === "を";
  })());
  check("a blank the English can't decide takes either particle (日本語が／は わかりません, 駅に／で 止まります), marked on just those sentences; elsewhere only the sentence's own particle (何が, never 何は)", (() => {
    const rows = window.RaumeStudy.data.vocabularyTables.flatMap(t => t.rows);
    const seg = (id, p) => rows.find(r => r.id === id).jp.find(s => s.p === p);
    const both = seg("v1115", "が"), q = seg("v1273", "が");
    const marked = rows.filter(r => Array.isArray(r.jp) && r.jp.some(s => s.alt)).map(r => r.id).sort().join();
    return xw.particleOk(both, "が") && xw.particleOk(both, "は") && !xw.particleOk(both, "を") && !xw.particleOk(both, null)
      && xw.particleOk(q, "が") && !xw.particleOk(q, "は")
      && marked === "v1112,v1115,v1124,v1126,v1140,v1163,v1166,v1170,v1175,v1179,v1186,v1187,v1203,v1208,v1209,v1213,v1217,v1237,v1238,v1241,v1242,v1259,v1264,v1277";
  })());
  xwPick("exercise", "particles");
  check("the Exercise row picks Particles: only sentences with a blank play, each offering six particles in one fixed order, its own among them", (() => {
    const order = ["は", "が", "を", "に", "で", "へ", "と", "も", "の", "から", "まで", "より", "か"];
    const qs = xw.state.puzzle.questions;
    return xw.state.exercise === "particles" && qs.length > 0 && qs.every(q => q.word.blanks.length > 0
      && q.choices.length >= 6 && q.word.blanks.every(i => q.choices.includes(q.word.jp[i].p))
      && q.choices.every((c, i) => !i || order.indexOf(q.choices[i - 1]) < order.indexOf(c)));
  })());
  // The board checks play pinned sentences, never a random first pick:
  // v2736 has two blanks (を, が), v2733 one (を), every blank with what it
  // does. (One of two blanks with a role captions it under its circle, as
  // a one-blank sentence does: v2729 broke the check that way.) A game needs
  // six, so the first id plays with the five after it in its table, and
  // the shuffle's first draw goes to it, whatever its weight.
  const spSaved = { source: xw.state.source, ids: xw.state.trickyIds };
  const spPlay = first => {
    const rows = window.RaumeStudy.data.vocabularyTables.flatMap(t => t.rows), at = rows.findIndex(r => r.id === first);
    xwSetup();
    xw.state.source = "tricky";
    xw.state.trickyIds = rows.slice(at, at + 6).map(r => r.id);
    const realRandom = window.Math.random;
    let draws = 0;
    window.Math.random = () => draws++ ? 1e-6 : 1 - 1e-9;
    try { xwStart(); } finally { window.Math.random = realRandom; }
  };
  spPlay("v2736");
  const spCur = () => xw.state.puzzle.questions.find(q => q.word.clue === document.querySelector("#fcPanelGames .fc-sb-clue").textContent);
  const spPick = p => [...document.querySelectorAll("#fcPanelGames .fc-sp-choice")].find(b => b.dataset.p === p).click();
  check("a Particles question: the English, the sentence with a circle per blank (the first outlined as next), and the six choices", (() => {
    const q = spCur();
    const blanks = document.querySelectorAll("#fcPanelGames .fc-sp-blank");
    return !!q && blanks.length === q.word.blanks.length && blanks[0].classList.contains("fc-sp-next")
      && document.querySelectorAll("#fcPanelGames .fc-sp-choice").length === q.choices.length
      && document.querySelectorAll("#fcPanelGames [style]").length === 0;
  })());
  const spFirst = spCur();
  // A wrong particle on the first blank, the rest right: the board as marked.
  const spWrongBoard = q => {
    const right = q.word.blanks.map(i => q.word.jp[i].p);
    // one every blank rejects -- a は / が blank takes either
    const wrong = q.choices.find(c => q.word.blanks.every(i => !xw.particleOk(q.word.jp[i], c)));
    if (!wrong) return false;
    spPick(wrong);
    if (right.length > 1) {
      document.querySelector('#fcPanelGames .fc-sp-blank[data-b="0"]').click(); // clears it again
      if (document.querySelector('#fcPanelGames .fc-sp-blank[data-b="0"]').textContent) return false;
      spPick(wrong);
    }
    right.slice(1).forEach(spPick);
    const first = document.querySelector('#fcPanelGames .fc-sp-blank[data-b="0"]');
    const ans = document.querySelector("#fcPanelGames .fc-sb-answer");
    const ok = first.classList.contains("fc-sp-right") && first.querySelector(".fc-sp-got").textContent === right[0]
      && first.querySelector(".fc-sp-was").textContent === wrong
      && document.querySelector("#fcPanelGames .fc-sb-card").classList.contains("fc-sb-card-wrong") && !!document.querySelector("#fcPanelGames .fc-sb-card > .fc-fb-mark")
      && !ans.hidden && !ans.querySelector(".fc-sb-answer-head") && !!ans.querySelector(".fc-sb-romaji")
      && (right.length === 1
        ? !ans.querySelector(".fc-ss-why") && !!first.querySelector(".fc-sp-role") && document.querySelector("#fcPanelGames .fc-sp-line").classList.contains("fc-sp-roomy")
        : ans.querySelectorAll(".fc-ss-why").length === 1 && ans.querySelector(".fc-ss-why .particle").textContent === right[0] && !document.querySelector("#fcPanelGames .fc-sp-role"))
      && !document.querySelector("#fcPanelGames .fc-ls-next").hidden;
    document.querySelector("#fcPanelGames .fc-ls-next").click();
    return ok;
  };
  check("a wrong particle: its blank takes the right one in green, my pick struck through under it, no second copy of the sentence, what each particle does (captioned under each circle up to three blanks when they fit -- jsdom measures none, so two or more fall back -- else one line), Next waits; it comes back at the end", spFirst.word.id === "v2736" && spFirst.word.blanks.length === 2 && spWrongBoard(spFirst));
  for (let k = 0; k < 80 && !document.querySelector("#fcPanelGames .fc-mt-done"); k++) {
    const q = spCur();
    q.word.blanks.forEach(i => spPick(q.word.jp[i].p));
    document.querySelector("#fcPanelGames .fc-ls-next").click();
  }
  check("...and the Particles game logs with its own setup, so its bests never mix with Build's", (() => {
    const n = xw.state.puzzle.questions.length;
    const last = window.RaumeStudy.flashcards.puzzleRuns.live("sentences").pop();
    return !!document.querySelector("#fcPanelGames .fc-mt-done") && !!last && last.right === n - 1
      && last.setup === "sentences|both|" + n + "|particles" && last.missed.join() === spFirst.word.id;
  })());
  spPlay("v2733");
  const spOne = spCur();
  check("...and with one blank, its role is captioned under the circle instead", spOne.word.id === "v2733" && spOne.word.blanks.length === 1 && spWrongBoard(spOne));
  for (let k = 0; k < 20 && !document.querySelector("#fcPanelGames .fc-mt-done"); k++) {
    const q = spCur();
    q.word.blanks.forEach(i => spPick(q.word.jp[i].p));
    document.querySelector("#fcPanelGames .fc-ls-next").click();
  }
  xw.state.source = spSaved.source; xw.state.trickyIds = spSaved.ids;
  console.log("Flashcards: Sentences › Verb form");
  xwPick("exercise", "verbform");
  check("every sentence that marks its main verb plays in Verb form: its own form sits in a 2 × 2 of that verb's set, written as the sentence writes it", (() => {
    const marked = window.RaumeStudy.data.vocabularyTables.flatMap(t => t.rows).filter(r => r.mainVerb).length;
    const pool = xw.sentencePool();
    const w = segs => segs.map(g => g.kanji ? g.kanji + "(" + g.reading + ")" : g.text).join("");
    const kuru = pool.find(x => x.id === "v1298"), iku = pool.find(x => x.id === "v1216"), tai = pool.find(x => x.id === "v1247");
    return pool.length === marked && pool.every(x => x.grid.choices.length === 4 && new Set(x.grid.choices.map(w)).size === 4)
      && w(kuru.grid.choices[0]) === "来(く)る" && w(kuru.grid.choices[1]) === "来(こ)ない" && kuru.grid.answer === 1
      && iku.grid.answer === 3 && w(iku.grid.choices[3]) === "行(い)きませんでした"
      && w(tai.grid.choices[0]) === "行(い)きたい" && w(tai.grid.choices[1]) === "行(い)きたくない";
  })());
  check("a set of forms splits into its shared stem and the ending that changes: 書き | ます…, 書 | く…, する whole", (() => {
    const len = window.RaumeStudy.vocab.formStemLength;
    return len(["書きます", "書きません", "書きました", "書きませんでした"]) === 2 && len(["書く", "書かない", "書いた", "書かなかった"]) === 1
      && len(["来(く)る", "来(こ)ない", "来(き)た", "来(こ)なかった"]) === 1 && len(["行きたい", "行きたくない", "行きたかった", "行きたくなかった"]) === 2
      && len(["する", "しない", "した", "しなかった"]) === 0;
  })());
  xwStart();
  const vfCur = () => xw.state.puzzle.questions.find(q => q.word.clue === document.querySelector("#fcPanelGames .fc-sb-clue").textContent);
  const vfFirst = vfCur();
  check("a Verb form question: the sentence with its verb a blank, and the four forms as Listening's 2 × 2 choices", (() => {
    return !!vfFirst && document.querySelectorAll("#fcPanelGames .fc-vf-blank").length === 1
      && document.querySelectorAll("#fcPanelGames .fc-ls-choices .fc-vf-choice").length === 4
      && [...document.querySelectorAll("#fcPanelGames .fc-vf-axis")].map(a => a.textContent).join() === "Do,Don’t,Now,Past"
      && [...document.querySelectorAll("#fcPanelGames .fc-vf-choice")].every(b => b.querySelector(".vf-stem + .vf-end"))
      && document.querySelectorAll("#fcPanelGames [style]").length === 0;
  })());
  check("a wrong form: ✕ on yours, ✓ on the right one, which fills the blank; the romaji and Next follow", (() => {
    const wrong = (vfFirst.grid.answer + 1) % 4;
    document.querySelector('#fcPanelGames .fc-vf-choice[data-i="' + wrong + '"]').click();
    const ok = document.querySelector('#fcPanelGames .fc-vf-choice[data-i="' + wrong + '"]').classList.contains("fc-mt-wrong")
      && document.querySelector('#fcPanelGames .fc-vf-choice[data-i="' + vfFirst.grid.answer + '"]').classList.contains("fc-mt-right")
      && document.querySelector("#fcPanelGames .fc-vf-blank").classList.contains("fc-sp-right")
      && document.querySelector("#fcPanelGames .fc-sb-answer").textContent.includes(vfFirst.word.romaji)
      && !document.querySelector("#fcPanelGames .fc-ls-next").hidden;
    document.querySelector("#fcPanelGames .fc-ls-next").click();
    return ok;
  })());
  for (let k = 0; k < 80 && !document.querySelector("#fcPanelGames .fc-mt-done"); k++) {
    document.querySelector('#fcPanelGames .fc-vf-choice[data-i="' + vfCur().grid.answer + '"]').click();
    document.querySelector("#fcPanelGames .fc-ls-next").click();
  }
  check("...and a Verb form game logs under its own setup", (() => {
    const n = xw.state.puzzle.questions.length;
    const last = window.RaumeStudy.flashcards.puzzleRuns.live("sentences").pop();
    return !!document.querySelector("#fcPanelGames .fc-mt-done") && last.setup === "sentences|both|" + n + "|verbform"
      && last.right === n - 1 && last.missed.join() === vfFirst.word.id;
  })());
  console.log("Flashcards: Sentences › Meaning");
  check("Meaning's wrong choices are other sentences (either register), never the same English, and lean on look-alikes", (() => {
    const rows = window.RaumeStudy.data.vocabularyTables.flatMap(t => t.rows).filter(r => r.tiles);
    const byEn = {};
    rows.forEach(r => { byEn[r.english] = r; });
    return rows.every(r => {
      const m = xw.meaningChoices(r);
      return m.choices.length === 3 && new Set(m.choices).size === 3 && m.choices[m.answer] === r.english
        && m.choices.every(en => !!byEn[en] && (en === r.english) === (byEn[en] === r));
    });
  })());
  check("a sentence whose Japanese was edited sits out of Build and Verb form (its pieces no longer match) but still plays in Particles and Meaning", (() => {
    const st = xw.state, was = st.exercise, row = window.RaumeStudy.vocab.rawRow("v1126"), jp = row.jp;
    const has = ex => { st.exercise = ex; return xw.sentencePool().some(x => x.id === row.id); };
    row.jp = [{ text: "パン" }, { p: "は" }, { kanji: "食", reading: "た" }, { text: "べません。" }]; // as an edit leaves it
    const res = [has("build"), has("verbform"), has("particles"), has("meaning")];
    row.jp = jp;
    const back = has("build") && has("verbform");
    st.exercise = was;
    return !res[0] && !res[1] && res[2] && res[3] && back;
  })());
  xwPick("exercise", "meaning");
  xwStart();
  const mnCur = () => xw.state.puzzle.questions.find(q => q.word.id === document.querySelector("#fcPanelGames .fc-mn-card").dataset.sentence);
  const mnFirst = mnCur();
  check("a Meaning question: the Japanese with its furigana, no romaji, and three English choices stacked", (() => {
    return !!mnFirst && document.querySelectorAll("#fcPanelGames .fc-mn-choices .fc-mn-choice").length === 3
      && !document.querySelector("#fcPanelGames .fc-sb-answer") && !document.querySelector("#fcPanelGames .fc-sb-clue")
      && document.querySelectorAll("#fcPanelGames [style]").length === 0;
  })());
  check("Meaning's sentence sits in the white card every game's question has, its speaker in a column of its own beside it", (() => {
    const q = document.querySelector("#fcPanelGames .fc-mn-q");
    const say = q && q.querySelector(":scope > .fc-mn-say");
    return !!q && q.classList.contains("fc-ls-card")
      && !!q.querySelector(":scope > .fc-mn-jp") && (!say || !q.querySelector(".fc-mn-jp .fc-mn-say"));
  })());
  check("a wrong meaning: ✕ on yours, ✓ on the right one, still no romaji, one speaker only, and Next", (() => {
    const wrong = (mnFirst.meaning.answer + 1) % 3;
    document.querySelector('#fcPanelGames .fc-mn-choice[data-i="' + wrong + '"]').click();
    const ok = document.querySelector('#fcPanelGames .fc-mn-choice[data-i="' + wrong + '"]').classList.contains("fc-mt-wrong")
      && document.querySelector('#fcPanelGames .fc-mn-choice[data-i="' + mnFirst.meaning.answer + '"]').classList.contains("fc-mt-right")
      && !document.querySelector("#fcPanelGames .fc-sb-romaji")
      && document.querySelectorAll("#fcPanelGames .fc-sb-say").length <= 1 && !document.querySelector("#fcPanelGames .fc-ls-next").hidden;
    document.querySelector("#fcPanelGames .fc-ls-next").click();
    return ok;
  })());
  for (let k = 0; k < 80 && !document.querySelector("#fcPanelGames .fc-mt-done"); k++) {
    document.querySelector('#fcPanelGames .fc-mn-choice[data-i="' + mnCur().meaning.answer + '"]').click();
    document.querySelector("#fcPanelGames .fc-ls-next").click();
  }
  check("...and a Meaning game logs under its own setup", (() => {
    const n = xw.state.puzzle.questions.length;
    const last = window.RaumeStudy.flashcards.puzzleRuns.live("sentences").pop();
    return !!document.querySelector("#fcPanelGames .fc-mt-done") && last.setup === "sentences|both|" + n + "|meaning"
      && last.right === n - 1 && last.missed.join() === mnFirst.word.id;
  })());
  xwPick("exercise", "build");
  xwPick("mode", "listening");

  xwSource("flashcards");
  xwPick("mode", "listening");

  console.log("Flashcards: Word chain");
  check("Word chain reads the end of a word by the usual rules: ー doesn't count, a small ゃ counts as や, katakana reads as hiragana, a final ん carries on from the kana before it",
    xw.chainTail("コーヒー") === "ひ" && xw.chainTail("でんしゃ") === "や" && xw.chainTail("りんご") === "ご"
    && xw.chainTail("ほん") === "ほ" && xw.chainTail("ラーメン") === "め" && xw.chainHead("ビール") === "び" && xw.chainHead("ーあ") === null);
  check("romaji turns into kana like a Japanese keyboard: shi/chi/tsu/fu/ji, the kya row, っ, ん by n' / nn / n before a consonant",
    (() => {
      const k = window.RaumeStudy.kanaRomaji.toKana;
      const cases = [["shinbun", "しんぶん"], ["shimbun", "しんぶん"], ["onna", "おんな"], ["kin'en", "きんえん"], ["honn", "ほん"],
        ["matcha", "まっちゃ"], ["kitte", "きって"], ["kyou", "きょう"], ["densha", "でんしゃ"], ["tsukue", "つくえ"], ["tukue", "つくえ"],
        ["fuji", "ふじ"], ["huzi", "ふじ"], ["chichi", "ちち"], ["ko-hi-", "こーひー"], ["jagaimo", "じゃがいも"], ["zyagaimo", "じゃがいも"],
        ["SUSHI", "すし"], ["やさい", "やさい"], ["山", "山"]];
      return cases.every(([a, b]) => k(a, true) === b)
        && k("ky", false) === "ky" && k("hon", false) === "ほn" && k("konn", false) === "こnn" && k("konni", false) === "こんに";
    })());
  xwPick("mode", "wordchain");
  const wcTables = window.RaumeStudy.data.vocabularyTables.filter(t => t.tableClass !== "vocab-kanji").map(t => t.id);
  xw.state.source = "table"; xw.state.tables = wcTables.slice(); xw.state.puzzle = null;
  window.RaumeStudy.flashcards.render();
  const wcDict = xw.chainDictionary();
  check("a word ending in ん plays, carrying on from the kana before it, underlined there", (() => {
    const n = wcDict.all.find(w => /[^ぁぃぅぇぉゃゅょっ]ん$/.test(w.key) && w.written === w.answer && w.answer.length > 2);
    return !!n && n.tail === n.key.slice(-2, -1) && !wcDict.all.some(w => w.tail === "ん")
      && /<u>.<\/u>[んン]$/.test(xw.chainWordHtml(n, true));
  })());
  check("a particle is never a しりとり word (は, から, だけ), but a one-kana noun is (手)", !wcDict.all.some(w => ["は", "から", "だけ", "も"].includes(w.written))
    && wcDict.all.some(w => w.written === "手"));
  check("a Word chain hint's meanings come from the row's English, split at commas outside brackets", JSON.stringify(xw.meaningList("to eat, to have (a meal, food), meal")) === JSON.stringify(["to eat", "to have (a meal, food)", "meal"])
    && wcDict.all.some(w => w.note) && wcDict.all.some(w => xw.meaningList(w.clue).length > 1));
  const wcEl = sel => document.querySelector("#fcPanelGames " + sel);
  const wcType = text => {
    const f = wcEl(".fc-wc-field");
    f.value = text;
    f.dispatchEvent(new window.Event("input", { bubbles: true }));
  };
  const wcSubmit = () => wcEl(".fc-wc-form").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  const wcMsg = () => wcEl(".fc-wc-msg").textContent;
  // A word as written, without its furigana.
  const wcWritten = el => { const c = el.cloneNode(true); c.querySelectorAll("rt").forEach(r => r.remove()); return c.textContent; };
  check("Word chain: the first word in the trail, \"Starts with\" its last kana, a field to type in, Hint, and Skip in ⋯ -- nothing to tap instead", (() => {
    const p = xw.state.puzzle;
    const menu = [...document.querySelectorAll("#fcPanelGames .fc-xw-menu-item")].map(b => b.textContent).join("|");
    return !!p.start && wcEl(".fc-wc-kana").textContent === p.start.tail
      && document.querySelectorAll("#fcPanelGames .fc-wc-chip").length === 1 && wcEl(".fc-wc-chip-en").textContent === p.start.clue && !!wcEl(".fc-wc-field") && !!document.getElementById("fcXwHint")
      && !document.querySelector('#fcPanelGames [data-pick="script"]') && /^New game\|Skip this link\|How to play/.test(menu)
      && document.querySelectorAll("#fcPanelGames [style]").length === 0;
  })());
  check("Report a Problem's Where names the game I'm in", /Games › Word chain$/.test(window.RaumeStudy.bugReports.currentScreen()));
  // A small game we can steer: a first word whose last kana starts a word
  // written in kanji that carries on.
  const wcCarries = (w, used) => (wcDict.byHead[w.tail] || []).some(o => o.key !== w.key && !used[o.key]);
  const wcStart = wcDict.all.find(s => wcCarries(s, {})
    && (wcDict.byHead[s.tail] || []).some(o => o.key !== s.key && o.written !== o.answer && !/[んン][あいうえおやゆよアイウエオヤユヨ]/.test(o.answer)
      && wcCarries(o, { [s.key]: true })));
  xw.state.puzzle = { start: wcStart, links: 3, poolIds: {}, placements: [] };
  window.RaumeStudy.flashcards.render();
  check("typing romaji shows it as kana as you go", (() => {
    wcType("yasa");
    const ok = wcEl(".fc-wc-field").value === "やさ";
    wcType("");
    return ok;
  })());
  check("a trailing n shows as ん at once but still starts な with the next key; the ア segment types katakana", (() => {
    wcType("shinbun");
    const n = wcEl(".fc-wc-field").value === "しんぶん";
    wcType("kon");
    wcType(wcEl(".fc-wc-field").value + "a");
    const na = wcEl(".fc-wc-field").value === "こな";
    wcEl('.fc-wc-kana-btn[data-kata="1"]').click();
    wcType("ko-hi-");
    const kata = wcEl(".fc-wc-field").value === "コーヒー" && wcEl('.fc-wc-kana-btn[data-kata="1"]').getAttribute("aria-pressed") === "true";
    wcEl('.fc-wc-kana-btn[data-kata="0"]').click();
    wcType("");
    return n && na && kata && wcEl('.fc-wc-kana-btn[data-kata="0"]').getAttribute("aria-pressed") === "true";
  })());
  check("a word with the wrong first kana: \"Needs to start with …\", the field shakes", (() => {
    const wrong = wcDict.all.find(w => w.head !== wcStart.tail && /^[ぁ-ゖ]+$/.test(w.answer));
    wcType(window.RaumeStudy.kanaRomaji.toRomaji(wrong.answer));
    wcSubmit();
    return wcMsg() === "Needs to start with " + wcStart.tail && wcEl(".fc-wc-form").classList.contains("fc-wc-shake")
      && document.querySelectorAll("#fcPanelGames .fc-wc-chip").length === 1;
  })());
  check("a word that isn't in the vocabulary: \"Not one of my words\"", (() => {
    wcType(wcStart.tail + "ぬぬぬぬ");
    wcSubmit();
    return wcMsg() === "Not one of my words";
  })());
  // (Not one with ん before a vowel -- toRomaji writes きんえん as "kinen".)
  const wcNext = wcDict.byHead[wcStart.tail].find(o => o.key !== wcStart.key && o.written !== o.answer && !/[んン][あいうえおやゆよアイウエオヤユヨ]/.test(o.answer)
    && wcCarries(o, { [wcStart.key]: true }));
  check("a good word typed in romaji joins the trail as it's written (kanji with furigana) over its English, and the card says it once", (() => {
    wcType(window.RaumeStudy.kanaRomaji.toRomaji(wcNext.answer).replace(/[āīūēō]/g, v => ({ ā: "a-", ī: "i-", ū: "u-", ē: "e-", ō: "o-" })[v]));
    wcSubmit();
    const chips = document.querySelectorAll("#fcPanelGames .fc-wc-chip");
    return chips.length === 2 && wcWritten(chips[1].querySelector(".fc-wc-chip-w")) === wcNext.written
      && !!chips[1].querySelector("ruby rt.furigana") && chips[1].querySelector(".fc-wc-chip-en").textContent === wcNext.clue
      && !wcEl(".fc-wc-en") && wcMsg() === "" && wcEl(".fc-wc-kana").textContent === wcNext.tail
      && document.getElementById("fcLsCount").textContent === "2 / 3" && wcEl(".fc-wc-field").value === "";
  })());
  check("Word chain left by ‹ back resumes with the whole trail, the same last kana and the count", (() => {
    xwSetup();
    const offered = !!xwPanel().querySelector("#fcGsStart[data-resume]");
    xwStart();
    const chips = document.querySelectorAll("#fcPanelGames .fc-wc-chip");
    return offered && chips.length === 2 && wcWritten(chips[1].querySelector(".fc-wc-chip-w")) === wcNext.written
      && wcEl(".fc-wc-kana").textContent === wcNext.tail && document.getElementById("fcLsCount").textContent === "2 / 3";
  })());
  check("Hint sits beside the field (not in the toolbar): the first meaning of a word that would work, its other meanings and note when the row has them, then the word itself; a capital H in the field is Hint too; a wrong try keeps it", (() => {
    const placed = !!wcEl(".fc-wc-entry #fcXwHint") && !document.querySelector("#fcPanelGames .fc-xw-actions #fcXwHint");
    document.getElementById("fcXwHint").click();
    const m1 = wcMsg(), more = / · Hint again for more$/.test(m1);
    const first = /^Hint: [^,]+ · Hint again (for more|shows the word)$/.test(m1);
    let mid = true;
    if (more) {
      wcEl(".fc-wc-field").dispatchEvent(new window.KeyboardEvent("keydown", { key: "H", bubbles: true, cancelable: true }));
      mid = /^Hint: .+ · Hint again shows the word$/.test(wcMsg()) && wcMsg() !== m1;
    }
    document.getElementById("fcXwHint").click();
    const second = placed && mid && /^Word: .+ · .+ — type it to go on$/.test(wcMsg());
    wcType("zzz");
    wcSubmit();
    const tip = wcEl(".fc-wc-msg-tip");
    return first && second && wcMsg() !== "" && !!tip && /^Word: .+ — type it to go on$/.test(tip.textContent) && wcMsg().indexOf(tip.textContent) > 0;
  })());
  check("⋯ › Skip this link moves on with a word that works", (() => {
    document.getElementById("fcXwSkip").click();
    return document.querySelectorAll("#fcPanelGames .fc-wc-chip").length === 3 && wcMsg() === "Skipped";
  })());
  check("going to Kana and back keeps the game where it was -- the same trail, paused, and Resume carries on", (() => {
    const panel = document.getElementById("fcPanelGames");
    document.querySelector('.fc-tab[data-tab="kana"]').click();
    const away = !document.getElementById("fcPanelGames").querySelector(".fc-wc-chip");
    document.querySelector('.fc-tab[data-tab="games"]').click();
    const back = document.getElementById("fcPanelGames");
    const paused = back === panel && back.querySelector(".fc-mt-paused") !== null && !!document.getElementById("fcPauseResume");
    document.getElementById("fcPauseResume").click();
    return away && paused && document.querySelectorAll("#fcPanelGames .fc-wc-chip").length === 3
      && !document.getElementById("fcPauseResume") && document.getElementById("fcLsCount").textContent === "3 / 3";
  })());
  check("a redraw from outside the game (a sync landing, the sign-in refreshing) keeps it running where it was, the field still focused", (() => {
    const panel = document.getElementById("fcPanelGames");
    wcEl(".fc-wc-field").focus();
    window.RaumeStudy.flashcards.render();
    const back = document.getElementById("fcPanelGames");
    return back === panel && !back.querySelector(".fc-mt-paused") && document.querySelectorAll("#fcPanelGames .fc-wc-chip").length === 3
      && document.getElementById("fcLsCount").textContent === "3 / 3" && document.activeElement === wcEl(".fc-wc-field");
  })());
  await (async () => {
    const need = wcEl(".fc-wc-kana").textContent;
    const trailText = [...document.querySelectorAll("#fcPanelGames .fc-wc-chip-w")].map(wcWritten);
    const good = wcDict.byHead[need].find(o => !trailText.includes(o.written));
    wcType(good.answer);
    wcSubmit();
    for (let waited = 0; waited < 3000 && !wcEl(".fc-mt-done"); waited += 25) await new Promise(r => setTimeout(r, 25));
    const last = window.RaumeStudy.flashcards.puzzleRuns.live("wordchain").pop();
    check("the typed game ends after its links: the one clean link scored, the hinted and skipped ones missed (marked in the chain list), help logged, its own setup",
      !!wcEl(".fc-mt-done") && wcEl(".fc-mt-done-time").textContent === "1 / 3" && document.querySelectorAll("#fcPanelGames .fc-wc-chain li").length === 4
      && [...document.querySelectorAll("#fcPanelGames .fc-wc-chain-missed")].map(li => li.querySelector(".fc-wc-chain-tag").textContent).join() === "Missed,Missed"
      && !!last && last.right === 1 && last.n === 3 && last.help === 1 && last.missed.length === 2 && /\|kana\|type\|3$/.test(last.setup));
  })();
  xwSource("flashcards");
  xwPick("mode", "listening");

  console.log("Flashcards: Puzzle and game stats");
  const pr = window.RaumeStudy.flashcards.puzzleRuns;
  check("stats count each style on its own: played, a day streak, and a best measured per pair / word or as accuracy", (() => {
    const mt = pr.styleStats("match"), ls = pr.styleStats("listening");
    return mt.played === pr.live("match").length && mt.played >= 1 && mt.streak.current === 1 && mt.best > 0
      && ls.played >= 1 && ls.best > 0 && ls.best <= 1 && mt.bests.length >= 1 && mt.trend.length === Math.min(30, mt.played);
  })());
  check("trimming the log past its cap keeps old games that still hold a record and drops the rest", (() => {
    const t0 = Date.parse("2020-01-01T00:00:00Z"), at = i => new Date(t0 + i * 60000).toISOString();
    const runs = [
      { id: "pb", at: at(0), mode: "match", n: 6, ms: 5000, miss: 0, setup: "cap|romaji|6" },
      { id: "plain", at: at(1), mode: "match", n: 6, ms: 99000, miss: 0, setup: "cap|romaji|6" }
    ];
    for (let i = 0; i < pr.MAX; i++) runs.push({ id: "n" + i, at: at(2 + i), mode: "match", n: 6, ms: 20000, miss: 0, setup: "cap|romaji|6" });
    const ids = pr.sanitize(runs).map(r => r.id);
    return ids.includes("pb") && !ids.includes("plain") && ids.length === pr.MAX + 1;
  })());
  check("Tricky words are the words missed in two or more games, most-missed first", (() => {
    // The Match above missed two words once each; one more game missing
    // the first makes it tricky, the second stays out.
    const once = pr.live("match").filter(r => r.missed).pop().missed;
    const before = pr.trickyWords(50).map(w => w.id);
    pr.record({ mode: "match", n: 6, ms: 9000, miss: 1, missed: [once[0]] });
    const t = pr.trickyWords(50);
    const at = id => t.findIndex(w => w.id === id);
    return at(once[0]) !== -1 && t[at(once[0])].count >= 2
      && (at(once[1]) === -1) === !before.includes(once[1]) && t.every((w, i) => i === 0 || t[i - 1].count >= w.count);
  })());
  document.getElementById("fcXwStats").click();
  check("⋯ › Stats opens Game stats as a pushed screen: the game as a title menu (every game), the one you were on, Overview rows and a Reset row", (() => {
    const panel = document.getElementById("fcPanelStats");
    const sel = document.getElementById("fcStMode");
    const segs = [...sel.options].map(o => o.textContent);
    return !panel.hidden && document.querySelector("#flashcardsPage .fc-titlebar h1").textContent === "Game stats"
      && !!document.getElementById("fcBack") && segs.join("|") === "Match|Listening|Numbers|Word chain|Sentences"
      && sel.value === "listening" && panel.querySelector(".fc-st-modes .fc-xw-title-text").textContent === "Listening"
      && /accuracy/.test(panel.querySelector(".fc-st-hero").textContent) && /Reset Listening stats/.test(panel.textContent);
  })());
  check("Odd one out, Kana tiles and Speed sort are gone from Games, but their logged games keep their stats: in the menu while they exist, no Practise these, gone after Reset", (() => {
    const runs = window.RaumeStudy.flashcards.puzzleRuns, stats = window.RaumeStudy.flashcards.puzzleStats;
    const panel = document.getElementById("fcPanelStats");
    return [["oddone", "Odd one out"], ["kanatiles", "Kana tiles"], ["speedsort", "Speed sort"]].every(([mode, name]) => {
      const gone = ![...document.querySelectorAll("#fcPanelGames [data-mode], #fcPanelGames option")].some(o => (o.value + o.textContent).includes(mode) || (o.value + o.textContent).includes(name));
      runs.record({ mode, n: 10, ms: 30000, right: 8, setup: "flashcards|hiragana|10", missed: [] });
      stats.open("games", mode);
      const sel = document.getElementById("fcStMode");
      const listed = [...sel.options].some(o => o.value === mode) && sel.value === mode && !document.getElementById("fcStPractise");
      runs.reset(mode);
      stats.open("games", "listening");
      const after = ![...document.getElementById("fcStMode").options].some(o => o.value === mode);
      return gone && listed && after && !!panel;
    });
  })());
  (sel => { sel.value = "match"; sel.dispatchEvent(new window.Event("change")); })(document.getElementById("fcStMode"));
  check("Match stats: best pace, a trend line once there are two games, a personal best per setup that opens its history, and Tricky words with Practise these", (() => {
    const panel = document.getElementById("fcPanelStats");
    const best = panel.querySelector(".fc-st-best");
    if (!best) return false;
    best.click();
    const hist = document.querySelectorAll("#fcPanelStats .fc-st-history li").length;
    return /best per pair/.test(panel.querySelector(".fc-st-hero").textContent) && panel.querySelectorAll(".fc-st-fig").length === 3
      && !!panel.querySelector(".fc-st-chart polyline") && !!panel.querySelector(".fc-st-best .fc-st-chev")
      && panel.querySelector(".fc-st-best-title").textContent === "Flashcards"
      && /^Japanese · \d+ words · \d+ games?$/.test(panel.querySelector(".fc-st-best .fc-st-count").textContent)
      && hist >= 1 && document.querySelector("#fcPanelStats .fc-st-best").getAttribute("aria-expanded") === "true"
      && panel.querySelectorAll(".fc-word-line").length >= 1
      && document.querySelectorAll("#fcPanelStats [style]").length === 0;
  })());
  // Six missed words (not sentences), so Match's Tricky words offers Practise these.
  if (!document.getElementById("fcStPractise")) {
    pr.record({ mode: "match", n: 6, ms: 30000, miss: 6, setup: "flashcards|native|6", missed: ["v0150", "v0738", "v0525", "v0124", "v0119", "v0121"] });
    (sel => { sel.value = "match"; sel.dispatchEvent(new window.Event("change")); })(document.getElementById("fcStMode"));
  }
  const practiseBtn = document.getElementById("fcStPractise");
  if (practiseBtn) {
    practiseBtn.click();
    check("Practise these starts the style straight away (no setup) from just the missed words, on its own tab; its setup reads Tricky words", (() => {
      const ids = pr.trickyWords(20, 1).map(t => t.id);
      const playing = !!document.querySelector("#fcPanelGames .fc-mt-tile");
      xwSetup();
      const label = document.querySelector("#fcPanelGames #fcXwSource .fc-xw-menu-val").textContent;
      xwStart();
      return playing && !document.getElementById("fcPanelGames").hidden && xw.state.source === "tricky" && xw.state.mode === "match"
        && (!xw.state.puzzle.placements || xw.state.puzzle.placements.every(w => ids.includes(w.id)))
        && label === "Tricky words";
    })());
    xwSource("flashcards");
  } else {
    check("Practise these appears once six words have been missed", pr.trickyWords(20, 1).length < 6);
    document.getElementById("fcBack").click();
  }
  document.getElementById("fcXwStats").click();
  (sel => { sel.value = "match"; sel.dispatchEvent(new window.Event("change")); })(document.getElementById("fcStMode"));
  const mtBefore = pr.live("match").length;
  document.getElementById("fcStReset").click();
  check("Reset asks first, iOS-style: an action sheet with the message, a red Reset Stats and Cancel -- Cancel changes nothing", (() => {
    const sheet = document.querySelector(".ios-confirm");
    const ok = !!sheet && sheet.querySelector('[role="alertdialog"]') && /can’t be undone/.test(sheet.textContent)
      && document.getElementById("iosConfirmGo").textContent === "Reset Stats" && /Every Match game/.test(sheet.textContent) && document.activeElement === document.getElementById("iosConfirmCancel");
    document.getElementById("iosConfirmCancel").click();
    return ok && !document.querySelector(".ios-confirm") && pr.live("match").length === mtBefore && mtBefore > 0;
  })());
  document.getElementById("fcStReset").click();
  document.getElementById("iosConfirmGo").click();
  check("Reset Match stats (after a confirm) clears Match's numbers and bests but leaves Listening's -- a marker in the log keeps them cleared across a sync merge", (() => {
    const markers = pr.all().filter(r => r.reset && r.mode === "match");
    pr.applyRemote(pr.all().concat([{ id: "old-remote", at: "2020-01-01T00:00:00Z", mode: "match", n: 6, ms: 9000, miss: 0 }]));
    return pr.live("match").length === 0 && pr.live("listening").length >= 1 && markers.length === 1
      && /No Match games yet/.test(document.getElementById("fcPanelStats").textContent)
      && pr.all().filter(r => r.mode === "match" && r.setup).every(r => xw.bestTime(r.setup) === null);
  })());
  document.getElementById("fcBack").click();
  check("Back returns to Games", !document.getElementById("fcPanelGames").hidden);
  fcStats();
  check("the Stats screen has a Puzzles card and a Games card, each itself the way to its Stats (a chevron by the name, no buttons inside)", (() => {
    const p = document.querySelector("#fcPanelOverview .fc-puzzles-card"), g = document.querySelector("#fcPanelOverview .fc-games-card");
    return !!p && !!g && p.matches('button[data-dash-go="stats-puzzles"]') && g.matches('button[data-dash-go="stats-games"]')
      && !!p.querySelector(".fc-viz-title .list-chev") && !p.querySelector("button") && !g.querySelector("button")
      && /Games played/.test(g.textContent) && !/Games played/.test(p.textContent);
  })());
  check("the cards show two figures that hold for every game (count, last 7 days) and recent rows that say each fact once -- the game's name, the date under it, the result trailing", (() => {
    const g = document.querySelector("#fcPanelOverview .fc-games-card");
    const labels = [...g.querySelectorAll(".fc-stat-label")].map(l => l.textContent);
    const row = g.querySelector(".fc-pz-row");
    const name = row.querySelector(".fc-pz-what").firstChild.textContent;
    return labels.join("|") === "Games played|Last 7 days" && /^(Match|Listening|Word chain|Sentences)$/.test(name)
      && /^(\d+ \/ \d+|\d+:\d\d\.\d)$/.test(row.querySelector(".fc-pz-how").textContent)
      && !/ words?$/.test(row.querySelector(".fc-pz-when").textContent.split(" · ").pop() || "") ;
  })());
  document.querySelector("#fcPanelOverview .fc-puzzles-card").click();
  check("the Puzzles card opens Puzzle stats with its styles, Crossword holding both layouts", document.querySelector("#flashcardsPage .fc-titlebar h1").textContent === "Puzzle stats"
    && [...document.getElementById("fcStMode").options].map(o => o.textContent).join("|") === "Crossword|Word search");
  document.getElementById("fcBack").click();
  check("Back from Puzzle stats returns to the Stats screen", document.querySelector("#flashcardsPage .fc-titlebar h1").textContent === "Stats"
    && /Practice/.test(document.getElementById("fcBack").textContent));
  fcDashboard();
  document.querySelector('.fc-tab[data-tab="crosswords"]').click();

  xwSource("flashcards");
  xwSetup();
  check("switching back to Flashcards empties the table pick", xw.state.tables.length === 0
    && document.querySelector("#fcPanelCrosswords #fcXwSource .fc-xw-menu-val").textContent === "Flashcards");
  check("on a keyboard the arrows move between a game's tiles, 1-4 picks a Listening choice and Enter goes to the next question", (() => {
    document.querySelector('.fc-tab[data-tab="games"]').click();
    xwPick("mode", "listening");
    const key = k => document.dispatchEvent(new window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
    document.activeElement.blur();
    key("ArrowDown");
    const first = document.activeElement;
    key("ArrowDown");
    const moved = document.activeElement !== first && document.activeElement.closest("#fcPanelGames .fc-ls");
    // a wrong choice, so Next waits (a right one moves on by itself)
    const right = xw.state.puzzle.questions[0].word.clue;
    key(String([...document.querySelectorAll("#fcPanelGames .fc-ls-choice")].findIndex(c => c.textContent !== right) + 1));
    const answered = !document.querySelector("#fcPanelGames .fc-ls-next").hidden;
    key("Enter");
    const next = document.getElementById("fcLsCount").textContent.startsWith("2 /");
    xwSetup();
    document.querySelector('.fc-tab[data-tab="crosswords"]').click();
    return !!first && first.tagName === "BUTTON" && !!moved && answered && next;
  })());

  // Quiz: a setup of four rows, a round on the review card with Next for
  // the ratings, Return as Next, a miss back once, every answer saved.
  console.log("Games: Quiz");
  {
    const F = window.RaumeStudy.flashcards, qz = F.quiz, xwh = F.crosswords.__testHooks;
    document.querySelector('.fc-tab[data-tab="quiz"]').click();
    const qp = () => document.getElementById("fcPanelQuiz"), panel = qp();
    const rows = [...panel.querySelectorAll(".fc-gs-words .set-row")].map(r => r.textContent.replace(/\s+/g, " ").trim());
    const pick = xwh.quizPick();
    check("Quiz's setup: Words from, Card types, Words and Questions, then Start", rows.length === 4
      && /^Words from/.test(rows[0]) && rows[1] === "Card types" + qz.enabledDirections().length + " on"
      && rows[2] === "Words" + pick.words && rows[3] === "Questions" + pick.questions.length
      && pick.questions.length >= pick.words && pick.words > 0 && !document.getElementById("fcQuizStart").disabled
      && panel.querySelectorAll("[style]").length === 0, rows.join(" | "));
    check("a class table's lessons read as a teacher writes them",
      xwh.lessonsText(["2"]) === "lesson 2" && xwh.lessonsText(["1", "2"]) === "lessons 1, 2"
      && xwh.lessonsText(["3", "1", "2"]) === "lessons 1–3" && xwh.lessonsText(["1", "3", "4", "5"]) === "lessons 1, 3–5");
    {
      // A table whose words carry lessons: ticked, it lists them; one lesson
      // ticked narrows the words and names it in Words from.
      const t = window.RaumeStudy.data.vocabularyTables.find(x => String(x.id) === "3");
      const had = t.rows.map(r => r.lessons);
      t.rows.forEach((r, i) => { r.lessons = [i % 2 ? 4 : 2]; });
      document.getElementById("fcXwSource").click();
      const cb = qp().querySelector('#fcXwTablePicker input[data-table-id="' + t.id + '"]');
      cb.checked = true; cb.dispatchEvent(new window.Event("change", { bubbles: true }));
      const lessons = [...qp().querySelectorAll('#fcXwTablePicker input[data-lesson-table="' + t.id + '"]')].map(x => x.dataset.lesson).join();
      const all = xwh.quizPick().words;
      const l4 = qp().querySelector('#fcXwTablePicker input[data-lesson="4"]');
      l4.checked = true; l4.dispatchEvent(new window.Event("change", { bubbles: true }));
      const four = xwh.quizPick().words, label = qp().querySelector("#fcXwSource .set-pick-val").textContent;
      check("Words from lists a class table's lessons under it, and a lesson narrows the words", lessons === "2,4" && four > 0 && four < all
        && label.endsWith(" · lesson 4"), [lessons, all, four, label].join(" | "));
      t.rows.forEach((r, i) => { if (had[i]) r.lessons = had[i]; else delete r.lessons; });
      document.getElementById("fcXwTablesReset").click();
      qp().querySelector(".fc-xw-scrim").click();
    }
    const before = qz.all().length;
    document.getElementById("fcQuizStart").click();
    const ses = F.dashboard.getSession();
    const total = ses && ses.queue.length;
    check("Start opens a round on the review card, one question each", !!ses && !!ses.quiz && total === xwh.quizPick().questions.length
      && /1 \/ /.test(document.querySelector("#fcPanelDashboard .fc-study-bar").textContent));
    const field = document.getElementById("fcAnswerInput");
    field.value = "definitely-not-right";
    field.focus();
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    check("a checked answer shows Next, no ratings, and is saved at once", !!document.querySelector(".fc-quiz-next") && !document.querySelector(".fc-rating-btn")
      && qz.all().length === before + 1 && qz.all()[qz.all().length - 1].r === 0);
    const firstCard = ses.quiz.cards[ses.queue[0]];
    const q0Word = () => firstCard.vocabId;
    const earlier = qz.earlierHtml(firstCard.vocabId, qz.all()[qz.all().length - 1].id);
    qz.record(firstCard.vocabId, firstCard.direction, true);
    const withPast = qz.earlierHtml(firstCard.vocabId, "none");
    check("Earlier answers leaves out the answer just given, and counts the rest", earlier === "" && /Earlier answers/.test(withPast)
      && /1 of 2/.test(withPast) && (withPast.match(/fc-done-seg/g) || []).length === 2);
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    const after = F.dashboard.getSession();
    check("Return is Next, and a miss comes back once at the end", after.index === 1 && after.queue.length === total + 1
      && after.queue[total] === ses.queue[0] && !after.checked);
    document.querySelector("#fcPanelDashboard .fc-study-bar .fc-xw-title").click();
    const done = document.querySelector(".fc-session-done");
    check("leaving early shows the wrap-up, which Done closes back to Quiz", !!done && /0 \/ 1/.test(done.textContent.replace(/\s+/g, " ")));
    [...done.querySelectorAll("button")].find(b => b.textContent.trim() === "Done").click();
    check("...the Quiz setup again", F.getActiveTab() === "quiz" && !F.dashboard.getSession() && !!document.getElementById("fcQuizStart"));
    const lastRun = () => F.puzzleRuns.live("quiz").slice(-1)[0];
    check("a round left early is logged as ended, its first try scored", !!lastRun() && lastRun().ended === true && lastRun().n === 1 && lastRun().right === 0);
    {
      // A whole round of one question, missed then right: scored on its
      // first try, its word missed, a study day -- and never a game's number.
      const gamesBefore = F.puzzleRuns.summary(new Date()).total, trickyBefore = JSON.stringify(F.puzzleRuns.trickyWords(50, 1));
      const q = xwh.quizPick().questions[0];
      F.dashboard.startQuiz([q], "tables:3||jp-en");
      const answer = v => {
        document.getElementById("fcAnswerInput").value = v;
        document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
        document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      };
      answer("definitely-not-right");
      const e = F.vocabIndex.getVocabIndex()[q.vocabId];
      answer(q.direction === "jp-en" ? e.englishFull.split(",")[0].replace(/\(.*?\)/g, "").trim() : e.romaji);
      const r = lastRun();
      check("a finished round is logged once: first tries, the missed word, its setup", !!document.querySelector(".fc-session-done") && !r.ended && r.n === 1 && r.right === 0
        && r.setup === "tables:3||jp-en" && r.missed.join() === String(q.vocabId) && F.puzzleRuns.live("quiz").length === 2
        && F.quiz.all().slice(-2).map(a => (a.t || 0) + ":" + a.r).join() === "0:0,1:1", JSON.stringify(r));
      check("...and stays out of the puzzles' and games' numbers and Tricky words", F.puzzleRuns.summary(new Date()).total === gamesBefore
        && JSON.stringify(F.puzzleRuns.trickyWords(50, 1)) === trickyBefore && F.puzzleRuns.trickyWords(50, 1, "quiz").some(t => t.id === String(q.vocabId)));
      [...document.querySelectorAll(".fc-session-done button")].find(b => b.textContent.trim() === "Done").click();
    }
    {
      // Stats beside Start: Quiz stats, the games' screen without a style
      // to pick, By card type after Overview.
      const stats = document.getElementById("fcQuizStats");
      check("the Quiz setup has Stats › as a push row over Start, as the games' setup", !!stats && stats.classList.contains("set-push") && !!stats.querySelector(".set-chev")
        && stats.closest(".fc-gs-more").nextElementSibling.querySelector("#fcQuizStart") !== null);
      stats.click();
      const panel = document.getElementById("fcPanelStats"), heads = [...panel.querySelectorAll(".help-head")].map(h => h.textContent).join("|");
      check("Quiz stats: accuracy, rounds and days streak, then Overview, By card type, the rounds' trend, Best rounds, Tricky words and Reset",
        document.querySelector("#flashcardsPage .fc-titlebar h1").textContent === "Quiz stats" && !panel.querySelector("#fcStMode")
        && [...panel.querySelectorAll(".fc-st-fig-lbl")].map(l => l.textContent).join().replace(/,days? /, ",days ") === "accuracy,rounds,days streak" && /Questions answered/.test(panel.textContent) && /Longest streak/.test(panel.textContent)
        && /^Overview\|By card type\|Last 2 rounds\|Best rounds\|Tricky words$/.test(heads) && panel.querySelectorAll(".fc-quiz-row").length > 0
        && /Reset Quiz stats/.test(panel.textContent) && panel.querySelectorAll("[style]").length === 0, heads);
      document.getElementById("fcStReset").click();
      document.getElementById("iosConfirmGo").click();
      check("Reset Quiz stats starts Quiz's numbers and Earlier answers afresh", !F.puzzleRuns.live("quiz").length && F.quiz.earlierHtml(q0Word(), "x") === ""
        && /No Quiz rounds yet/.test(document.getElementById("fcPanelStats").textContent));
      document.getElementById("fcBack").click();
    }
  }

  // Undo the cards added above -- this section's only job was guaranteeing
  // a pool for the UI checks, not permanently growing the deck.
  Object.keys(xwCache.cards).forEach(function (id) { if (xwCardsBefore.indexOf(id) === -1) delete xwCache.cards[id]; });
  window.RaumeStudy.flashcards.store.saveCache();
  window.RaumeStudy.flashcards.render();

  check("one streak: a finished game is a study day, one ended early or removed isn't (last: the two runs stay)", (() => {
    const F = window.RaumeStudy.flashcards, set = F.store.getCache().settings;
    const saved = { c: set.current_streak, l: set.longest_streak, d: set.last_study_date };
    set.last_study_date = null; set.current_streak = 0;
    F.puzzleRuns.record({ mode: "match", n: 4, ms: 9000, ended: true });
    const afterEnded = set.last_study_date;
    F.puzzleRuns.record({ mode: "match", n: 4, ms: 9000, ended: true });
    const last = F.puzzleRuns.all().filter(r => r.mode === "match" && r.ended).pop();
    const removed = F.puzzleRuns.remove([last.id]) === 1 && set.last_study_date === null;
    F.puzzleRuns.record({ mode: "match", n: 4, ms: 9000 });
    const ok = afterEnded === null && removed && set.last_study_date === F.store.localDateStr(new Date()) && set.current_streak === 1;
    set.current_streak = saved.c; set.longest_streak = saved.l; set.last_study_date = saved.d;
    return ok;
  })());
  }
  if (want("flashcards")) {
  await (async () => {
    const was = window.matchMedia;
    window.matchMedia = q => Object.assign({}, was ? was.call(window, q) : {}, { matches: /max-width: 640px/.test(q), addEventListener() {}, removeEventListener() {} });
    const htp = () => document.querySelector(".htp-host .htp-sheet");
    const swipe = async (el, dy) => {
      [["touchstart", 100], ["touchmove", 100 + dy / 2], ["touchmove", 100 + dy], ["touchend", 100 + dy]].forEach(([type, y]) => {
        const e = new window.Event(type, { bubbles: true, cancelable: true });
        e.touches = type === "touchend" ? [] : [{ clientX: 50, clientY: y }];
        e.changedTouches = [{ clientX: 50, clientY: y }];
        el.dispatchEvent(e);
      });
      await new Promise(r => setTimeout(r, 320));
    };
    window.RaumeStudy.flashcards.howToPlay.open("match", {});
    Object.defineProperty(htp(), "offsetHeight", { value: 300 });
    const list = htp().querySelector(".htp-group");
    await swipe(list, -200);
    const up = !!htp();
    Object.defineProperty(list, "scrollTop", { value: 40, configurable: true });
    await swipe(list, 200);
    const scrolled = !!htp();
    delete list.scrollTop;
    await swipe(list, 200);
    const closed = !htp();
    window.RaumeStudy.shared.confirmSheet({ title: "Delete?", message: "Gone for good.", confirm: "Delete", onConfirm() {} });
    const ask = document.querySelector(".ios-confirm-sheet");
    await swipe(ask, 400);
    const asks = ask.isConnected;
    document.querySelector(".ios-confirm-scrim").click();
    document.querySelector("#vocabulary .vocab-kanji tr.kanji-tile").click();
    const kanji = document.getElementById("kanjiSheet");
    Object.defineProperty(kanji, "offsetHeight", { value: 300, configurable: true });
    Object.defineProperty(kanji, "scrollTop", { value: 40, configurable: true });
    await swipe(kanji.querySelector(".ks-card"), 200);
    const reads = !kanji.hidden;
    await swipe(kanji.querySelector(".ks-top"), 200);
    const pinned = kanji.hidden;
    delete kanji.offsetHeight; delete kanji.scrollTop;
    window.matchMedia = was;
    check("a swipe down closes a phone's bottom sheet, but never while its list is scrolled, and never a confirmation", up && scrolled && closed && asks, [up, scrolled, closed, asks].join());
    check("a scrolled kanji's sheet scrolls under a swipe on its words, and closes from its pinned top row", reads && pinned, [reads, pinned].join());
  })();
  check("Words you've added rows swipe like Mail: vertical scrolling stays the browser's, and each swipe is a row's own button", (() => {
    const pan = allCssRules.find(r => r.selectorText === "#customizePage .cv-owned-row");
    const action = allCssRules.find(r => r.selectorText === ".swipe-action");
    return typeof window.RaumeStudy.shared.swipeRows === "function"
      && !!pan && pan.style.touchAction === "pan-y" && !!action && action.style.position === "absolute";
  })());
  console.log("Flashcards: day totals");
  await (async () => {
    const fcNs = window.RaumeStudy.flashcards, c = fcNs.store.getCache();
    const saved = JSON.stringify(c.reviewDays || {});
    const today = fcNs.store.localDateStr(new Date());
    check("each guest review adds to today's totals", (c.reviewDays[today] || [0])[0] > 0);
    // However long the history, Stats shows no Trends and no Words to review.
    for (let i = 0; i < 200; i++) {
      const d = new Date(); d.setDate(d.getDate() - i);
      c.reviewDays[fcNs.store.localDateStr(d)] = [20, 10, 9];
    }
    fcStats(); await flush();
    const stats = document.getElementById("fcPanelOverview").textContent;
    check("Stats measures recall from them, and has no Trends or Words to review", /90%Recall · 300 reviews/.test(stats.replace(/\s+/g, " ").replace(/ ?Recall/g, "Recall")) && !/Trends|Words to review/i.test(stats));
    c.reviewDays = JSON.parse(saved);
    fcNs.render(); await flush();
    fcDashboard();
  })();

  console.log("Flashcards: Settings tab");
  check("opening a pushed screen is a push transition and Back a pop (where the browser has View Transitions)", (() => {
    const kinds = [];
    if (document.getElementById("fcBack")) document.getElementById("fcBack").click();
    document.startViewTransition = update => {
      kinds.push(document.documentElement.dataset.vt);
      update();
      return { finished: Promise.resolve() };
    };
    try {
      fcOpenPushed("settings");
      const pushed = !document.getElementById("fcPanelSettings").hidden;
      document.getElementById("fcBack").click();
      return pushed && kinds.join(",") === "push,pop" && document.getElementById("fcPanelSettings").hidden;
    } finally { delete document.startViewTransition; }
  })());
  fcOpenPushed("settings");
  check("Settings card titles are sentence case, like the Help tab's", (() => {
    const titles = [...document.querySelectorAll("#fcPanelSettings .help-head")].map(h => h.textContent.trim());
    // no title has a Title-Cased second word (acronyms like FSRS and the
    // languages' names are fine)
    return titles.length >= 3 && titles.every(t => !/ (?!English|Japanese)[A-Z][a-z]/.test(t));
  })());
  check("Settings is one short screen: Study (Card types, Timer), Scheduling (a recall target each for words and kana, Fit to my reviews) and App, each \u203a row with its value pushing its own screen", (() => {
    const top = document.querySelector('#fcPanelSettings [data-settings-screen="settings"]');
    const shown = [...document.querySelectorAll("#fcPanelSettings [data-settings-screen]")].filter(s => !s.hidden);
    const heads = [...top.querySelectorAll(".set-head")].map(h => h.textContent.trim());
    const pushes = [...top.querySelectorAll("[data-settings-push]")];
    return shown.length === 1 && shown[0] === top && heads.slice(0, 3).join("|") === "Study|Scheduling|App"
      && pushes.map(b => b.querySelector("span").textContent).join("|") === "Card types|Timer|Palette|Back up & restore"
      && pushes.every(b => b.querySelector(".set-value").textContent.trim() && b.querySelector(".set-chev"))
      && /^\d+ of 11$/.test(pushes[0].querySelector(".set-value").textContent)
      && [...top.querySelectorAll(".set-card")[1].querySelectorAll(".set-label")].map(l => l.textContent).join("|") === "Word recall target|Kana recall target|Fit to my reviews"
      && !/Longest gap|Spread out/.test(document.getElementById("fcPanelSettings").textContent);
  })());
  check("a Settings row pushes its screen under \u2039 Settings, and Back returns to the list", (() => {
    document.querySelector('#fcPanelSettings [data-settings-push="set-answers"]').click();
    const screen = document.querySelector('#fcPanelSettings [data-settings-screen="set-answers"]');
    const ok = !screen.hidden && document.querySelector('#fcPanelSettings [data-settings-screen="settings"]').hidden
      && document.querySelector("#flashcardsPage .fc-titlebar h1").textContent === "Timer"
      && /Settings/.test(document.getElementById("fcBack").textContent) && !!screen.querySelector("#fcCardSeconds");
    document.getElementById("fcBack").click();
    return ok && !document.querySelector('#fcPanelSettings [data-settings-screen="settings"]').hidden
      && document.querySelector("#flashcardsPage .fc-titlebar h1").textContent === "Settings";
  })());
  check("Settings \u203a Palette lists Mist and five more with their colours; a pick applies at once, is kept as a synced preference, and Mist is no key at all", (() => {
    const html = document.documentElement, sheet = () => document.querySelector('#fcPanelSettings [data-settings-screen="set-palette"]');
    const value = () => document.querySelector('#fcPanelSettings [data-settings-push="set-palette"] .set-value').textContent;
    document.querySelector('#fcPanelSettings [data-settings-push="set-palette"]').click();
    const radios = [...sheet().querySelectorAll('input[name="fcPalette"]')];
    const pick = id => { const r = radios.find(x => x.value === id); r.checked = true; r.dispatchEvent(new window.Event("change", { bubbles: true })); };
    const start = radios.map(r => r.value).join() === "mist,washi,sakura,matcha,indigo,sumi" && radios[0].checked && value() === "Mist" && !html.hasAttribute("data-palette");
    pick("washi");
    const washi = html.getAttribute("data-palette") === "washi" && window.localStorage.getItem("raume-palette") === "washi" && value() === "Washi";
    // Another device's pick arrives; then one this version doesn't know.
    window.localStorage.setItem("raume-palette", "matcha");
    document.dispatchEvent(new window.CustomEvent("raume:prefs-applied"));
    const synced = html.getAttribute("data-palette") === "matcha";
    window.localStorage.setItem("raume-palette", "neon");
    document.dispatchEvent(new window.CustomEvent("raume:prefs-applied"));
    const unknown = !html.hasAttribute("data-palette");
    window.RaumeStudy.vocab.palette.set("mist");
    const mist = window.localStorage.getItem("raume-palette") === null;
    document.getElementById("fcBack").click();
    return start && washi && synced && unknown && mist && window.RaumeStudy.flashcards.dataOps.SYNCED_PREFS.includes("raume-palette");
  })());
  check("a preference an update adds is stamped oldest on a device that has never seen it, so another device's pick wins; a pick made here after that is newest", (() => {
    const ops = window.RaumeStudy.flashcards.dataOps, KEY = "raume-prefs-meta", before = window.localStorage.getItem(KEY);
    ops.notePrefChanges();
    const meta = JSON.parse(window.localStorage.getItem(KEY));
    delete meta.seen["raume-palette"]; delete meta.t["raume-palette"];
    window.localStorage.setItem(KEY, JSON.stringify(meta));
    const m = ops.notePrefChanges();
    const taken = ops.mergePrefs(m, { "raume-palette": { v: "washi", t: 5 } }).apply.some(a => a.k === "raume-palette" && a.v === "washi");
    window.RaumeStudy.vocab.palette.set("sakura");
    const mine = ops.notePrefChanges().t["raume-palette"] > 5;
    window.RaumeStudy.vocab.palette.set("mist");
    if (before === null) window.localStorage.removeItem(KEY); else window.localStorage.setItem(KEY, before);
    return m.t["raume-palette"] === 0 && taken && mine;
  })());
  check("every palette gives a value to the same tokens, all of them Mist's too, and Mist's swatch matches its sections", (() => {
    const names = r => [...r.style].filter(n => n.startsWith("--")).sort();
    const blocks = ["washi", "sakura", "matcha", "indigo", "sumi"].map(p => allCssRules.find(r => (r.selectorText || "").includes('.pal-swatch[data-palette="' + p + '"]')));
    const roots = allCssRules.filter(r => r.selectorText === ":root" && !(r.parentRule && r.parentRule.media));
    const mist = n => roots.map(r => r.style.getPropertyValue(n).trim()).find(Boolean);
    const swatch = allCssRules.find(r => r.selectorText === '.pal-swatch[data-palette="mist"]');
    return blocks.every(Boolean) && names(blocks[0]).length > 35 && blocks.every(b => names(b).join() === names(blocks[0]).join())
      && names(blocks[0]).every(mist) && names(swatch).length === 4 && names(swatch).every(n => swatch.style.getPropertyValue(n).trim() === mist(n));
  })());
  check("Fit to my reviews: too little history keeps the defaults; a fast learner's first gaps come out longer, furigana-copy reviews are left out, and the switch decides", await (async () => {
    const fcNs = window.RaumeStudy.flashcards, sc = fcNs.scheduling, W = sc.DEFAULT_W;
    // Simulated: every card answered Good, then asked again 2-3 days later,
    // remembered as a learner whose Good lasts 7 days would (deterministic).
    const decay = W[20], factor = Math.pow(0.9, -1 / decay) - 1, recall = (t, s) => Math.pow(1 + factor * t / s, -decay);
    const logs = n => {
      const out = [];
      for (let i = 0; i < n; i++) {
        const t = 2 + (i % 2), t0 = Date.UTC(2026, 0, 1) + i * 3600e3, card = "fit-" + i;
        out.push({ card, rating: 3, state: 0, ts: t0 }, { card, rating: 3, state: 1, ts: t0 + 600e3 },
          { card, rating: ((i * 0.6180339) % 1) < recall(t, 7) ? 3 : 1, state: 2, ts: t0 + t * 86400e3 });
      }
      return out;
    };
    const few = sc.fitFirstStabilities(logs(sc.FIT_MIN_CARDS - 1)), fit = sc.fitFirstStabilities(logs(600));
    // Easy passes of a vocabulary word's Japanese -> romaji (its furigana
    // shows the answer) are left out of the fit.
    const cache = fcNs.store.getCache(), copyIds = [];
    const vocabRow = Object.values(fcNs.vocabIndex.getVocabIndex()).find(e => !e.kanji && e.romajiUsable);
    const copied = logs(600).concat(Array.from({ length: 300 }, (_, i) => {
      const id = "fit-copy-" + i, t0 = Date.UTC(2026, 0, 1) + i * 3600e3;
      copyIds.push(id);
      cache.cards[id] = { id, vocabId: vocabRow.vocabId, direction: "jp-ro", active: true, state: 2, stability: 1 };
      return [{ card: id, rating: 4, state: 0, ts: t0 }, { card: id, rating: 4, state: 2, ts: t0 + 30 * 86400e3 }];
    }).flat());
    const fitCopied = sc.fitFirstStabilities(copied);
    copyIds.forEach(id => delete cache.cards[id]);
    const base = { fsrs_request_retention: 0.9, fsrs_maximum_interval: 36500, fsrs_enable_fuzz: false };
    const gap = settings => {
      const S = sc.getScheduler(settings), F = window.FSRS;
      let c = F.createEmptyCard(new Date("2026-01-01")), now = new Date(c.due);
      c = S.next(c, now, F.Rating.Good).card; now = new Date(c.due);
      c = S.next(c, now, F.Rating.Good).card;
      return Math.round((new Date(c.due) - now) / 86400e3);
    };
    const own = Object.assign({ fsrs_own_s0: fit }, base);
    // The switch in Settings › Scheduling saves fsrs_fit_own.
    const sw = document.getElementById("fcFitOwn"), was = fcNs.store.getCache().settings.fsrs_fit_own;
    const shown = !!sw && sw.checked === (was !== false) && /Fit to my reviewsSets a new word’s first gaps/.test(sw.closest(".set-card").nextElementSibling.textContent);
    sw.checked = false; sw.dispatchEvent(new window.Event("change", { bubbles: true }));
    await new Promise(r => setTimeout(r, 50));
    const off = fcNs.store.getCache().settings.fsrs_fit_own === false;
    sw.checked = true; sw.dispatchEvent(new window.Event("change", { bubbles: true }));
    await new Promise(r => setTimeout(r, 50));
    return few === null && Array.isArray(fit) && JSON.stringify(fitCopied) === JSON.stringify(fit) && fit[2] > 5 && fit[2] < 9.5 && fit[0] <= fit[1] && fit[1] <= fit[2] && fit[2] <= fit[3]
      && gap(base) === 2 && gap(own) > 4 && gap(Object.assign({ fsrs_fit_own: false }, own)) === 2
      && shown && off && fcNs.store.getCache().settings.fsrs_fit_own === true;
  })());
  check("Settings › App has a Badge switch, off by default, counting what Study now and Kana hold", await (async () => {
    const fcNs = window.RaumeStudy.flashcards, sw = document.getElementById("fcAppBadge");
    const now = new Date();
    const counts = fcNs.appBadge.count(now) === fcNs.dashboard.studyNowCount(now) + fcNs.kana.toStudyCount(now);
    if (!sw || sw.checked || !counts || !/^App/.test(sw.closest(".set-card").previousElementSibling.textContent)) return false;
    window.__badgeCalls.length = 0;
    const on = await fcNs.appBadge.setOn(true);
    const set = window.__badgeCalls.slice(-1)[0] === fcNs.appBadge.count(new Date());
    await fcNs.appBadge.setOn(false);
    return on && set && window.__badgeCalls.slice(-1)[0] === 0;
  })());
  check("Help and Settings hold a readable measure, not the full sheet: the shared column is at most 800px", (() => {
    const root = allCssRules.find(r => r.selectorText === ":root" && r.style.getPropertyValue("--column-w"));
    const w = root && parseInt(root.style.getPropertyValue("--column-w"), 10);
    return w > 0 && w <= 800;
  })());
  check("Settings is iOS rows: label left, value right, each card's explainer behind an ⓘ on its header -- hidden until tapped", (() => {
    const row = document.getElementById("fcRetention").closest(".set-row");
    const info = document.querySelector("#fcPanelSettings .set-info");
    const foot = info && document.getElementById(info.getAttribute("aria-controls"));
    if (!row || !foot || !foot.hidden) return false;
    info.click();
    const shown = !foot.hidden;
    info.click();
    return window.getComputedStyle(row).justifyContent === "space-between"
      && !document.querySelector("#fcPanelSettings .fc-settings-help")
      && document.querySelectorAll("#fcPanelSettings .set-info").length >= 3 && shown && foot.hidden;
  })());
  const dirChecks = [...document.querySelectorAll(".fc-dir-checkbox")];
  check("all 10 studyable directions are offered as a setting, English → romaji answered two ways", dirChecks.length === 11);
  check("Card types name each card on one row, what I see → what I answer -- in five groups by how I answer, a named switch each", (() => {
    const heads = [...document.querySelectorAll('#fcPanelSettings [data-settings-screen="set-cards"] .set-head')].map(h => h.textContent.trim());
    const rows = [...document.querySelectorAll("#fcPanelSettings .set-dir")];
    const name = r => r.querySelector("span").textContent;
    const jpEn = rows.find(r => r.querySelector('[data-direction="jp-en"]')), enRo = rows.find(r => r.querySelector('[data-direction="en-ro"]'));
    return ["Typed", "Written by hand", "Sentences", "Listening"].every((h, i) => heads[i] === h) && heads.length === 4
      && rows.length === 11 && name(rows.find(r => r.querySelector('[data-direction="kc-ro"]'))) === "Kanji to reading" && name(rows.find(r => r.querySelector('[data-direction="jk-ro"]'))) === "Word in kanji to reading" && !rows.some(r => r.querySelector('[data-direction="jp-ro"], [data-direction="jp-vf"], [data-direction="jp-vn"]')) && rows.every(r => name(r) && r.querySelector("input.set-switch.fc-dir-checkbox[aria-label]"))
      && name(jpEn) === "Japanese to English"
      && name(enRo) === "English to romaji" && enRo.querySelector("input").getAttribute("aria-label") === "English to romaji";
  })());
  check("two typed ones are on by default; English to kana, Romaji to English, Word in kanji to reading, Kanji to reading, the two written ones, sentences and listening off", dirChecks.every(cb => cb.checked === (!cb.dataset.kana && !/^en-w|^en-sb$|^jk-ro$|^kc-ro$|^au-(en|ro)$|^ro-en$/.test(cb.dataset.direction))));
  const fcChange = el => el.dispatchEvent(new window.Event("change", { bubbles: true }));
  check("English to kana is English to romaji typed in kana: its row sits under it, and switching one on switches the other off", await (async () => {
    const roBox = () => document.querySelector('.fc-dir-checkbox[data-direction="en-ro"]:not([data-kana])');
    const kanaBox = () => document.querySelector('.fc-dir-checkbox[data-direction="en-ro"][data-kana]');
    const kanaRow = kanaBox().closest(".set-dir");
    const placed = kanaRow.previousElementSibling === roBox().closest(".set-dir") && kanaRow.querySelector("span").textContent === "English to kana";
    kanaBox().checked = true; fcChange(kanaBox()); await flush();
    const toKana = !roBox().checked && window.RaumeStudy.flashcards.store.answerInKana() && window.RaumeStudy.flashcards.store.getCache().settings.enabled_directions["en-ro"] !== false;
    window.RaumeStudy.flashcards.render();   // drawn again, as on opening Settings: still on
    const kept = kanaBox().checked && !roBox().checked;
    roBox().checked = true; fcChange(roBox()); await flush();
    const back = !kanaBox().checked && !window.RaumeStudy.flashcards.store.answerInKana();
    return placed && toKana && kept && back && !document.getElementById("fcAnswerKana");
  })());
  for (const cb of [...document.querySelectorAll(".fc-dir-checkbox")].filter(x => x.checked)) { cb.checked = false; fcChange(cb); await flush(); }
  check("the last direction can't be turned off: its tick comes back with a note",
    document.getElementById("fcDirError").hidden === false
    && [...document.querySelectorAll(".fc-dir-checkbox")].filter(cb => cb.checked).length === 1);
  for (const cb of [...document.querySelectorAll(".fc-dir-checkbox")]) { if (!cb.checked && !cb.dataset.kana && !/^en-w/.test(cb.dataset.direction)) { cb.checked = true; fcChange(cb); await flush(); } }
  document.querySelector('.fc-dir-checkbox[data-direction="ro-en"]').checked = false;
  fcChange(document.querySelector('.fc-dir-checkbox[data-direction="ro-en"]'));
  await flush();
  check("a saved change is announced to a screen reader", document.getElementById("fcSettingsSaved").textContent === "Saved");
  fcOpenPushed("settings");
  const roEnBox = document.querySelector('.fc-dir-checkbox[data-direction="ro-en"]');
  check("turning off just one direction is remembered", !roEnBox.checked && document.querySelector('.fc-dir-checkbox[data-direction="jp-en"]').checked);
  roEnBox.checked = true;
  fcChange(roEnBox); // leave every direction enabled again for later checks
  await flush();
  check("every setting keeps what I set once Settings is drawn again, then goes back", await (async () => {
    const list = () => [...document.querySelectorAll("#fcPanelSettings :is(input.set-switch, select)")];
    // The card types have their own checks above (one is always left on).
    const names = list().filter(el => el.id && !el.disabled).map(el => el.id), bad = [];
    const value = el => el.type === "checkbox" ? el.checked : el.value;
    const put = async (id, v) => {
      const el = document.getElementById(id);
      if (el.type === "checkbox") el.checked = v; else el.value = v;
      fcChange(el); await flush();
      window.RaumeStudy.flashcards.render(); await flush();
      return document.getElementById(id);
    };
    for (const id of names) {
      const el = document.getElementById(id);
      if (!el) continue;
      const was = value(el);
      const others = el.type === "checkbox" ? [!was] : [el.options[0].value, el.options[el.options.length - 1].value].filter(v => v !== was);
      for (const v of others.concat([was])) {
        const now = await put(id, v);
        if (!now || value(now) !== v) { bad.push(id + "=" + v); break; }
      }
    }
    if (bad.length) console.error("  settings not kept: " + bad.join(", "));
    return names.length > 5 && !bad.length;
  })());

  // The Kana trainer's own FSRS knobs, in the same tab.
  fcOpenPushed("settings");
  check("Settings has the Kana trainer's own recall target and new-a-day, defaulting to 90% and 15", (() => {
    return ["fcKanaRetention", "fcKanaNewPerDay"].every(id => !!document.getElementById(id))
      && document.getElementById("fcKanaRetention").value === "90"
      && document.getElementById("fcKanaNewPerDay").value === "15";
  })());
  check("Settings › Timer has Time per card and Time per kana pop-ups (Off, 10-30 seconds), saved on this device", (() => {
    const card = document.getElementById("fcCardSeconds"), kanaSel = document.getElementById("fcKanaSeconds");
    if (!card || !kanaSel) return false;
    const opts = [...card.options].map(o => o.textContent).join("|");
    card.value = "20";
    fcChange(card);
    const ok = opts === "Off|10 seconds|15 seconds|20 seconds|30 seconds" && readLocalStorage("raume-card-seconds") === "20"
      && card.closest(".set-pick").querySelector(".set-pick-val").textContent === "20 seconds"
      && kanaSel.closest(".set-pick").querySelector(".set-pick-val").textContent === "Off";
    card.value = "0";
    fcChange(card);
    return ok && readLocalStorage("raume-card-seconds") === null;
  })());
  check("preferences merge key by key: the newer change wins each one, so two devices changing different things keep both", (() => {
    const ops = window.RaumeStudy.flashcards.dataOps;
    const here = { seen: { "raume-card-seconds": "20", "raume-answer-kana": "1" }, t: { "raume-card-seconds": 500, "raume-answer-kana": 100 } };
    const account = { "raume-card-seconds": { v: "10", t: 300 }, "raume-answer-kana": { v: null, t: 200 }, "raume-show-romaji": { v: "1", t: 50 }, "raume-theme": { v: "dark", t: 900 } };
    const out = ops.mergePrefs(here, account);
    return out.push === true
      && out.merged["raume-card-seconds"].v === "20" && out.merged["raume-answer-kana"].v === null
      && out.apply.map(a => a.k).sort().join() === "raume-answer-kana,raume-show-romaji"
      && !("raume-theme" in out.merged)
      && ops.mergePrefs({ seen: {}, t: {} }, account).push === false;
  })());
  check("a preference changed on this device is stamped newer; what it had before its first sync is stamped oldest, so the account's wins", (() => {
    const ops = window.RaumeStudy.flashcards.dataOps, keep = readLocalStorage("raume-prefs-meta");
    try {
      window.localStorage.removeItem("raume-prefs-meta");
      window.localStorage.setItem("raume-show-romaji", "1");
      const first = ops.notePrefChanges();
      window.localStorage.setItem("raume-card-seconds", "15");
      const next = ops.notePrefChanges();
      return first.t["raume-show-romaji"] === 1 && next.t["raume-card-seconds"] > 1000 && next.seen["raume-card-seconds"] === "15" && next.dirty === true;
    } finally {
      window.localStorage.removeItem("raume-card-seconds");
      window.localStorage.removeItem("raume-show-romaji");
      if (keep == null) window.localStorage.removeItem("raume-prefs-meta"); else window.localStorage.setItem("raume-prefs-meta", keep);
    }
  })());
  check("kana reading speed comes from the review rows: this device's older times first, then the rows by date, then queued reviews, last three each", (() => {
    const t = window.RaumeStudy.flashcards.dataOps.buildKanaTimes(
      { a: [900] },
      [{ kanaId: "a", ms: 700, at: "2026-12-02T00:00:00Z" }, { kanaId: "a", ms: 600, at: "2026-12-01T00:00:00Z" }, { kanaId: "b", ms: 400, at: "2026-12-01T00:00:00Z" }],
      [{ kanaId: "a", answerMs: 500 }, { kanaId: "b", answerMs: null }]);
    return t.a.join() === "600,700,500" && t.b.join() === "400";
  })());
  check("Settings numbers are pop-up rows (value + ⌃⌄ over a native picker), not bare typed fields", (() => {
    const sel = document.getElementById("fcKanaRetention");
    const row = sel && sel.closest(".set-pick");
    return sel.tagName === "SELECT" && !!row && !!row.querySelector(".fc-xw-updown")
      && !document.querySelector("#fcPanelSettings input[type=number]")
      && row.querySelector(".set-pick-val").textContent === "90%";
  })());
  // A longest gap and a spread saved earlier have no row: a save must carry
  // them through, words and kana, and the scheduler must still read them.
  const schedNs = window.RaumeStudy.flashcards, wordSet = schedNs.store.getCache().settings;
  const keptSched = { max: wordSet.fsrs_maximum_interval, fuzz: wordSet.fsrs_enable_fuzz };
  Object.assign(wordSet, { fsrs_maximum_interval: 730, fsrs_enable_fuzz: false });
  await schedNs.dataOps.saveKanaFsrs({ fsrs_maximum_interval: 365, fsrs_enable_fuzz: false });
  document.getElementById("fcRetention").value = "92";
  document.getElementById("fcKanaRetention").value = "85";
  document.getElementById("fcKanaNewPerDay").value = "5";
  fcChange(document.getElementById("fcKanaRetention"));
  await flush();
  check("picking a value updates the row's shown value", document.getElementById("fcKanaRetention").closest(".set-pick").querySelector(".set-pick-val").textContent === "85%");
  check("the kana knobs persist to the kana cache, independent of the vocab knobs", (() => {
    const f = (JSON.parse(readLocalStorage("raume-kana-v1") || "{}").fsrs) || {};
    return f.fsrs_request_retention === 0.85 && f.new_per_day === 5;
  })());
  check("a Settings save leaves the saved longest gap and spread as they were, and the scheduler still reads them", (() => {
    const w = schedNs.store.getCache().settings, k = schedNs.dataOps.getKanaFsrs();
    const p = s => schedNs.scheduling.getScheduler(s).parameters;
    return w.fsrs_request_retention === 0.92 && w.fsrs_maximum_interval === 730 && w.fsrs_enable_fuzz === false
      && k.fsrs_maximum_interval === 365 && k.fsrs_enable_fuzz === false
      && p(w).maximum_interval === 730 && p(w).enable_fuzz === false && p(w).request_retention === 0.92
      && p(k).maximum_interval === 365 && p(k).enable_fuzz === false;
  })());
  Object.assign(wordSet, { fsrs_maximum_interval: keptSched.max, fsrs_enable_fuzz: keptSched.fuzz });
  await schedNs.dataOps.saveKanaFsrs({ fsrs_maximum_interval: 36500, fsrs_enable_fuzz: true });
  fcOpenPushed("settings");
  check("the saved kana values come back in the pickers", document.getElementById("fcKanaRetention").value === "85");
  check("the Kana queue honours the new per-day cap", (() => {
    kh.setGroup("hira-gojuon", true);
    const q = kh.buildQueue(new Date());
    return q.length > 0 && q.length <= 8; // 5 new + any leftover due/learning, vs 90+ uncapped
  })());
  document.getElementById("fcKanaRetention").value = "90";
  document.getElementById("fcKanaNewPerDay").value = "15";
  document.getElementById("fcRetention").value = "90";
  fcChange(document.getElementById("fcKanaNewPerDay")); // restore defaults for later checks
  await flush();

  console.log("Flashcards: Help");
  check("Practice has no second Help screen, and raume's Help names no Practice › Library, Pause or Archived -- Study adds words, Hide row keeps one out", (() => {
    const text = document.getElementById("helpPage").textContent;
    return !document.getElementById("fcPanelHelp") && !/Practice › Library|Pause|Archived|Add to flashcards/.test(text) && /Study/.test(text) && /Hide row/.test(text);
  })());
  check("a word list's table (Stats' Learned, Mastered) has Print and nothing to customise", (() => {
    const row = window.RaumeStudy.data.vocabularyTables[0].rows.find(r => r.id), wrap = document.createElement("div");
    wrap.innerHTML = window.RaumeStudy.vocab.buildVocabSection({ id: "words-learned", title: "Learned words", rows: [row], controls: { print: true } });
    return !!wrap.querySelector(".print-one") && !wrap.querySelector(".section-icon, .section-icon-btn, .section-menu")
      && typeof window.RaumeStudy.vocab.applyColVisibility === "function";
  })());

  check("on Practice the account menu's Practice settings opens Settings (a phone's title bar keeps no buttons)", (() => {
    document.getElementById("accountToggle").click();
    document.querySelector('#accountMenu [data-menu-go="practice-settings"]').click();
    const ok = !document.getElementById("fcPanelSettings").hidden && document.getElementById("accountMenu").hidden;
    if (document.getElementById("fcBack")) document.getElementById("fcBack").click();
    return ok;
  })());
  await (async () => {
    const rules = [...document.styleSheets].flatMap(sh => { try { return [...sh.cssRules]; } catch (e) { return []; } })
      .filter(r => r.media && /min-width: 900px\) and \(min-height: 501px/.test(r.media.mediaText)).flatMap(r => [...r.cssRules]);
    const hides = rules.some(r => r.selectorText === ".fc-titlebar-actions" && r.style.display === "none");
    const keeps = rules.some(r => r.selectorText === ".account-menu [data-phone-only][data-practice-only]" && r.style.display === "flex");
    const atReviewing = () => document.body.dataset.activePage === "help" && !document.querySelector('[data-help-screen="reviewing"]').hidden;
    const leave = async () => { window.RaumeStudy.vocab.leaveUtilityPage(); await new Promise(r => setTimeout(r, 50)); return document.body.dataset.activePage === "flashcards"; };
    document.getElementById("helpToggle").click();
    const glyph = atReviewing() && await leave();
    check("with the sidebar, Practice's title bar drops Settings / Help: the masthead Help glyph opens raume's Help at Reviewing, and the menu keeps Practice settings",
      hides && keeps && glyph);
    document.getElementById("accountToggle").click();
    document.querySelector('#accountMenu [data-menu-go="help"]').click();
    const menu = atReviewing() && document.getElementById("accountMenu").hidden && await leave();
    document.querySelector('#flashcardsPage .fc-titlebar-btn[data-tab="help"]').click();
    const titlebar = atReviewing() && await leave();
    check("on Practice the account menu's Help and the title bar's Help open the same Help, at Reviewing", menu && titlebar);
  })();
  const guestDeck = String(window.RaumeStudy.flashcards.scheduling.studyableCards().length);
  document.getElementById("accountToggle").click();
  const goAccountBtn = document.querySelector('#accountMenu [data-menu-go="account"]');
  check("the account button opens its menu at any width, and a guest's Account row reads Sign in", !document.getElementById("accountMenu").hidden
    && !!goAccountBtn && /^Sign in/.test(goAccountBtn.textContent));
  check("set up for accounts, a guest's Sign in opens a Sign In sheet over the screen they're on, with Cancel -- guest mode untouched", (() => {
    const cfg = window.RaumeStudy.config;
    cfg.url = "https://example.invalid"; cfg.anonKey = "test";
    const page = document.body.dataset.activePage;
    goAccountBtn.click();
    const sheet = document.querySelector(".fc-auth-sheet");
    const shown = !!sheet && document.body.dataset.activePage === page && /Sign In/.test(sheet.querySelector(".tpick-title").textContent)
      && !!sheet.querySelector("#fcEmail") && !!sheet.querySelector("#fcPassword") && readLocalStorage("raume-flashcards-mode") === "guest"
      && sheet.querySelectorAll("[style]").length === 0;
    document.getElementById("fcAuthCancel").click();
    const cancelled = !document.querySelector(".fc-auth-sheet") && readLocalStorage("raume-flashcards-mode") === "guest" && !document.body.classList.contains("tpick-open");
    cfg.url = ""; cfg.anonKey = "";
    document.getElementById("accountToggle").click();
    return shown && cancelled;
  })());
  goAccountBtn.click();
  check("without an account service set up, Sign in returns to the entry choice instead (it says what's missing)", !document.querySelector(".fc-stats-grid") && !!document.getElementById("fcUseGuest"));
  check("...forgets the guest *preference*...", readLocalStorage("raume-flashcards-mode") !== "guest");
  check("...but never touches the guest data itself", /"active":true/.test(readLocalStorage("raume-flashcards-guest-v1") || ""));
  // Picking guest again finds the same deck it left.
  document.getElementById("fcUseGuest").click();
  fcStats(); // the last screen left open was Help
  const totalTileAgain = document.querySelector("#fcPanelOverview .fc-dash-progress .fc-viz-title-note").textContent.replace(/ cards?$/, "");
  fcDashboard();
  check("...so choosing guest again picks the same deck back up", totalTileAgain === guestDeck && +guestDeck > 0);
  document.querySelector('#siteNav .site-nav-link[data-section="vocabulary"]').click();

  console.log("Flashcards: answer checking and vocab index (pure-logic hooks)");
  const fc = window.RaumeStudy.flashcards.__testHooks;
  check("test hooks are exposed", !!fc);
  check("normalizeAnswer trims/collapses/lowercases", fc.normalizeAnswer("  Hot   Water  ", false) === "hot water");
  check("normalizeAnswer spells a macron as its doubled vowel for romaji", fc.normalizeAnswer("Kōhī", true) === "koohii");
  check("a long vowel can be typed any way, but not left out: obasan isn't obāsan, kohi isn't kōhī -- and the wrong answer marks the missing length", (() => {
    const idx = fc.getVocabIndex();
    const grandma = Object.values(idx).find(e => e.romajiDisplay === "obāsan");
    const vi = window.RaumeStudy.flashcards.vocabIndex;
    const cmp = vi.answerCompareHtml(grandma, "en-ro", "obasan");
    return !!grandma && fc.checkAnswer(grandma, "en-ro", "obaasan") && !fc.checkAnswer(grandma, "en-ro", "obasan")
      && fc.normalizeAnswer("kohi", true) !== fc.normalizeAnswer("kōhī", true)
      && (cmp.youHtml.match(/<mark/g) || []).length === 1;
  })());
  check("romaji answer-checking takes any spelling of a long vowel (can't type macrons)",
    fc.normalizeAnswer("koohii", true) === fc.normalizeAnswer("Kōhī", true)
    && fc.normalizeAnswer("kouhii", true) === fc.normalizeAnswer("Kōhī", true)
    && fc.normalizeAnswer("satou", true) === fc.normalizeAnswer("satō", true)
    && fc.normalizeAnswer("gakkou", true) === fc.normalizeAnswer("gakkō", true));
  check("normalizeAnswer strips a leading ~ for romaji (counters)", fc.normalizeAnswer("~ko", true) === "ko");
  check("romaji ignores apostrophes, hyphens and word breaks: hon'ya / honya / hon’ya, shabu-shabu / shabu shabu", (() => {
    const idx = fc.getVocabIndex();
    const honya = Object.values(idx).find(e => e.romajiDisplay === "hon'ya");
    const shabu = Object.values(idx).find(e => e.romajiDisplay === "shabu-shabu");
    return !!honya && !!shabu && ["hon'ya", "honya", "hon’ya", "Hon ya"].every(t => fc.checkAnswer(honya, "en-ro", t))
      && ["shabu-shabu", "shabu shabu", "shabushabu"].every(t => fc.checkAnswer(shabu, "en-ro", t))
      && !fc.checkAnswer(honya, "en-ro", "hanya");
  })());
  check("full-width letters from a Japanese keyboard are a right romaji answer (ｓｕｓｈｉ)", (() => {
    const e = Object.values(fc.getVocabIndex()).find(x => x.romajiUsable && (x.romajiAnswers || []).some(a => /^[a-z]{4,}$/.test(a)));
    const plain = e && e.romajiAnswers.find(a => /^[a-z]{4,}$/.test(a));
    const wide = plain && plain.replace(/[a-z]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xfee0));
    return !!e && fc.checkAnswer(e, "en-ro", plain) && fc.checkAnswer(e, "en-ro", wide)
      && !fc.checkAnswer(e, "en-ro", wide.slice(1));
  })());
  check("an iPhone's curly apostrophe is a right English answer (1 o’clock)", (() => {
    const e = Object.values(fc.getVocabIndex()).find(x => /^1 o'clock/.test(x.englishDisplay || ""));
    return !!e && fc.checkAnswer(e, "jp-en", "1 o’clock") && fc.checkAnswer(e, "jp-en", "1 o'clock");
  })());
  check("normalizeAnswer drops sentence punctuation so a phrase answer is typeable", (() => {
    return fc.normalizeAnswer("Onamae wa?", true) === fc.normalizeAnswer("onamae wa", true)
      && fc.normalizeAnswer("What is your name?", false) === fc.normalizeAnswer("what is your name", false);
  })());
  const vocabIndex = fc.getVocabIndex();
  const beerEntry = Object.values(vocabIndex).find(e => e.englishDisplay === "beer");
  check("vocab index resolves a known entry by content", !!beerEntry);
  check("checkAnswer accepts an exact (normalized) match", fc.checkAnswer(beerEntry, "jp-en", "  BEER "));
  check("checkAnswer rejects a clearly wrong answer", !fc.checkAnswer(beerEntry, "jp-en", "wine"));
  check("the right answer in the other language gets a hint, not a grade", (() => {
    const kaeru = Object.values(vocabIndex).find(e => e.romajiDisplay === "kaeru / kaerimasu");
    return !!kaeru
      && /reading/.test(fc.otherLanguageHint(kaeru, "jp-en", "kaeru / kaerimasu"))
      && /reading/.test(fc.otherLanguageHint(kaeru, "jp-en", "Kaeru"))
      && /meaning/.test(fc.otherLanguageHint(kaeru, "jp-ro", "go home"))
      && fc.otherLanguageHint(kaeru, "jp-en", "leave") === ""
      && fc.otherLanguageHint(kaeru, "jp-ro", "kaeri") === "";
  })());
  check("another word that fits the English prompt gets a hint, not a grade (easy: kantan)", (() => {
    const easy = Object.values(vocabIndex).find(e => e.englishDisplay === "easy" && e.romajiDisplay === "yasashii");
    return !!easy && !fc.checkAnswer(easy, "en-ro", "kantan")
      && /another one/.test(fc.otherWordHint(easy, "en-ro", "kantan"))
      && fc.otherWordHint(easy, "en-ro", "takai") === ""
      && fc.otherWordHint(easy, "jp-ro", "kantan") === "";
  })());
  check("an article in front of a meaning another word shares still counts (a teacher on 先生, which きょうし also means)", (() => {
    const sensei = Object.values(vocabIndex).find(e => e.englishDisplay === "teacher" && e.romajiDisplay === "sensei");
    return !!sensei && fc.checkAnswer(sensei, "jp-en", "a teacher") && fc.checkAnswer(sensei, "jp-en", "the teacher")
      && fc.checkAnswer(sensei, "jp-en", "teacher") && !fc.checkAnswer(sensei, "jp-en", "a student");
  })());
  check("one letter off on an English answer gets a spelling hint, not a grade (bannana, strawbery)", (() => {
    const banana = Object.values(vocabIndex).find(e => e.englishDisplay === "banana");
    const berry = Object.values(vocabIndex).find(e => e.englishDisplay === "strawberry");
    const ok = s => /spelling/.test(s);
    return !!banana && !!berry && !fc.checkAnswer(banana, "jp-en", "bannana")
      && ok(fc.spellingHint(banana, "jp-en", "bannana")) && ok(fc.spellingHint(banana, "ro-en", "banan"))
      && ok(fc.spellingHint(banana, "jp-en", "bnaana")) && ok(fc.spellingHint(berry, "jp-en", "strawbery"))
      && fc.spellingHint(banana, "jp-en", "banana") === ""
      && fc.spellingHint(banana, "jp-en", "bnnaa") === ""
      && fc.spellingHint(banana, "jp-ro", "bannana") === "";
  })());
  check("no spelling hint when the typo is a word itself, has a number, or the word is short (horse, 25 minutes, mlik)", (() => {
    const all = Object.values(vocabIndex);
    const house = all.find(e => e.englishAnswers.indexOf("house") !== -1);
    const twenty = all.find(e => e.englishAnswers.indexOf("20 minutes") !== -1);
    const milk = all.find(e => e.englishAnswers.indexOf("milk") !== -1);
    return !!house && all.some(e => e.englishAnswers.indexOf("horse") !== -1) && !!twenty && !!milk
      && fc.spellingHint(house, "jp-en", "horse") === "" && /spelling/.test(fc.spellingHint(house, "jp-en", "huose"))
      && fc.spellingHint(twenty, "jp-en", "25 minutes") === ""
      && fc.spellingHint(milk, "jp-en", "mlik") === "";
  })());
  const listenEntry = Object.values(vocabIndex).find(e => e.englishDisplay === "to hear, to listen, to ask");
  check("multi-answer English fields accept any listed alternative", !!listenEntry && fc.checkAnswer(listenEntry, "jp-en", "listen") && fc.checkAnswer(listenEntry, "jp-en", "ask"));
  check("multi-answer English fields still reject an unlisted word", !fc.checkAnswer(listenEntry, "jp-en", "speak"));
  const numberEntry = Object.values(vocabIndex).find(e => e.englishDisplay === "zero, 0" && e.jpPlain === "零");
  check("the Numbers table now carries real romaji (not kana), so the row is romaji-usable", !!numberEntry && numberEntry.romajiUsable === true);
  check("...so the typed directions are offered for it, English to romaji second, no Kanji to romaji", JSON.stringify(fc.directionsForEntry(numberEntry).filter(d => !/^(en-w|pi-)/.test(d))) === JSON.stringify(["jp-en", "en-ro", "ro-en"]));
  check("Verb to polite form and Verb to plain form are retired: a verb offers neither, and its saved cards are never dealt", (() => {
    const dirs = fc.directionsForEntry(Object.values(vocabIndex).find(e => e.romajiDisplay === "iku / ikimasu"));
    const st = window.RaumeStudy.flashcards.store;
    return dirs.indexOf("jp-vf") === -1 && dirs.indexOf("jp-vn") === -1 && dirs.indexOf("jp-ro") === -1
      && ["jp-vf", "jp-vn", "jp-ro", "pi-ro"].every(st.isRetiredDirection) && !st.isRetiredDirection("jk-ro") && !st.isRetiredDirection("kc-ro");
  })());
  check("a kana word offers the typed three, kana writing (no kanji to write), never a retired picture card", JSON.stringify(fc.directionsForEntry(beerEntry)) === JSON.stringify(["jp-en", "en-ro", "ro-en", "en-wr"]));
  check("the jp-en/jp-ro prompt for a word entry carries a speaker button keyed to its reading", (() => {
    const prompt = fc.promptFor(beerEntry, "jp-en");
    return prompt.lang === "ja" && /class="jp-speak-btn" data-jp-speak="[^"]+"/.test(prompt.html);
  })());
  const particleEntry = Object.values(vocabIndex).find(e => e.englishDisplay === "topic, contrast");
  check("a particle entry's flashcard prompt carries the .particle span", () =>
    !!particleEntry && /<span class="particle"[^>]*>は<\/span>/.test(fc.promptFor(particleEntry, "jp-en").html));
  check("a lone particle は is spoken \"wa\" (prompt, reveal and table row) while 歯 (は, tooth) stays \"ha\"", (() => {
    const tooth = Object.values(vocabIndex).find(e => e.vocabId === "v0867");
    const row = document.querySelector('#vocabulary tr[data-vocab-id="v0227"] .jp-speak-btn');
    return !!particleEntry && !!tooth && !!row
      && /data-jp-speak="わ"/.test(fc.promptFor(particleEntry, "jp-en").html) && particleEntry.jpSpoken === "わ"
      && particleEntry.jpReading === "は" && row.dataset.jpSpeak === "わ"
      && tooth.jpSpoken.split("|")[0] === "は" && /data-jp-speak="は[|"]/.test(fc.promptFor(tooth, "jp-en").html);
  })());
  const verbPairEntry = Object.values(vocabIndex).find(e => (e.romajiDisplay || "").includes(" / "));
  check("a verb-pair entry's prompt carries one speaker button per form (plain and polite)", (() => {
    if (!verbPairEntry) return false;
    const html = fc.promptFor(verbPairEntry, "jp-en").html;
    const matches = [...html.matchAll(/class="jp-speak-btn" data-jp-speak="([^"]+)"/g)].map(m => m[1]);
    return matches.length === 2 && matches[0] !== matches[1] && matches.every(Boolean);
  })());

  }
  console.log("Page health");
  if (want("flashcards")) check("the test's one sign-out reloads raume, and nothing else does", reloads === 1, String(reloads));
  check("no uncaught page errors, missing resources or off-site requests" + (pageProblems.length ? ":\n      " + pageProblems.join("\n      ") : ""), pageProblems.length === 0);
  console.log(failures === 0 ? "\nSmoke test passed." : "\n" + failures + " smoke test check(s) failed (seed " + SEED + ").");
  quit(failures === 0 ? 0 : 1);
}

if (picked.length || args.includes("--serial")) main().catch(err => { console.error(err); process.exit(1); });
