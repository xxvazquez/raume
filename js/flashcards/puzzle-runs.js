// Every finished game (Match, Listening, Numbers, Word chain, Sentences, and the
// retired Pictures, Kana tiles, Odd one out and Speed sort), every
// crossword, arroword and word search solved and every Quiz round -- for
// the Dashboard's Puzzles and Games cards (counts, day streaks, games per
// day) and the Stats screens. A Quiz round ("quiz": n questions, right on
// their first try, missed words) counts only in Quiz stats, never in a
// puzzle or game number. Practice only -- nothing here touches FSRS. One record per game:
//   { id, at: ISO time, mode: "match" | "listening" | "numbers" | "pictures" | "kanatiles" | "oddone" | "speedsort" | "wordchain" | "sentences" |
//     "crossword" | "arroword" | "wordsearch", n: pairs / questions / words, ms: time
//     taken, miss: wrong pairs (Match), right: correct answers (Listening),
//     help: letters / words revealed (grids; hints in typed Word chain), setup: source|script|count
//     (for comparing like with like), splits: time at each round's end
//     (Match, for the live split against my best), missed: vocab ids
//     the game caught me on -- a wrong pair, a wrong answer, a word or
//     letter revealed, a square Check marked wrong (for Tricky words),
//     ended: true for a Match / Listening game stopped early -- only its
//     finished rounds / answered words, so it counts everywhere except
//     personal bests; sizes: that Match game's round sizes }
// Reset stats for one style adds a marker record { mode, reset: true }
// rather than only deleting: the log syncs by union, so a plain delete
// would come straight back from another device. Everything of that style
// up to its latest marker is left out of every number. Removing one game
// works the same way: a marker { mode: "removed", removes: <its id> } that
// every device obeys, the game dropped from each log the marker reaches. Its
// mode is none a game has, so a copy of raume from before markers existed
// skips it instead of counting a 0-second game.
// localStorage is the immediate source of truth (capped at MAX, newest
// kept, plus any older game still holding a record); while signed in each new game is pushed best-effort as its own
// stat_records row (js/flashcards/data-ops.js + bootstrap.js) and merged
// back on sign-in -- union by id, so no device's games are lost.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.flashcards = window.RaumeStudy.flashcards || {};
window.RaumeStudy.flashcards.puzzleRuns = (function () {
  "use strict";

  var KEY = "raume-puzzle-runs";
  // Days are study days, 4am to 4am, as the rest of Practice counts them.
  var studyDate = window.RaumeStudy.flashcards.store.studyDate;
  var MAX = 500;
  var MODES = ["match", "listening", "numbers", "pictures", "kanatiles", "oddone", "speedsort", "wordchain", "sentences", "crossword", "arroword", "wordsearch", "quiz"];
  var cache = null;
  var listeners = [];
  var remotePush = null;

  function clean(arr) {
    if (!Array.isArray(arr)) return [];
    return arr.filter(function (r) {
      return r && typeof r.id === "string" && typeof r.at === "string" &&
        (MODES.indexOf(r.mode) !== -1 || (r.mode === "removed" && typeof r.removes === "string")) &&
        typeof r.n === "number" && typeof r.ms === "number";
    });
  }
  // Over MAX, the oldest go -- except a game that still holds a record
  // (a personal best, a style's best, Match's fastest round of a size) or
  // a style's latest reset marker. A record only ever goes by being beaten
  // or reset, never because newer games pushed it out.
  function capped(arr) {
    arr = dropRemoved(arr);
    arr.sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; });
    if (arr.length <= MAX) return arr;
    var keep = recordHolders(arr), cut = arr.length - MAX;
    return arr.slice(0, cut).filter(function (r) { return keep[r.id]; }).concat(arr.slice(cut));
  }
  function recordHolders(arr) {
    var resetAt = {}, marker = {}, top = {}, keep = {};
    arr.forEach(function (r) {
      if (r.reset && (!resetAt[r.mode] || r.at > resetAt[r.mode])) { resetAt[r.mode] = r.at; marker[r.mode] = r.id; }
    });
    function hold(key, r, wins) { if (!top[key] || wins(r, top[key])) top[key] = r; }
    arr.forEach(function (r) {
      if (r.removes) keep[r.id] = true;   // never cut: the game would come back
      if (r.reset || r.removes || (resetAt[r.mode] && r.at <= resetAt[r.mode])) return;
      hold("style|" + r.mode, r, function (a, b) { return better(a.mode, measure(a), measure(b)); });
      if (r.setup && !r.ended) hold("setup|" + r.mode + "|" + r.setup, r, beats);
      if (r.mode === "match") {
        matchRoundTimes([r]).forEach(function (t) {
          var key = "round|" + t.pairs;
          if (!top[key] || t.ms < top[key].ms) top[key] = { id: r.id, ms: t.ms };
        });
      }
    });
    Object.keys(top).forEach(function (k) { keep[top[k].id] = true; });
    Object.keys(marker).forEach(function (m) { keep[marker[m]] = true; });
    return keep;
  }
  // A game a removal marker names leaves the log, the marker stays.
  function dropRemoved(arr) {
    var gone = {};
    arr.forEach(function (r) { if (typeof r.removes === "string") gone[r.removes] = true; });
    return arr.filter(function (r) { return !gone[r.id]; });
  }
  // A reset or removal marker: a record, never a game played.
  function isMarker(r) { return !!(r && (r.reset || r.removes)); }
  function load() {
    if (cache) return cache;
    try { cache = capped(clean(JSON.parse(window.localStorage.getItem(KEY)))); } catch (e) { cache = []; }
    return cache;
  }
  function persistLocal() {
    window.RaumeStudy.shared.keep(KEY, JSON.stringify(cache));
  }
  window.RaumeStudy.shared.onOtherWindow(KEY, function () { cache = null; });
  function announce() { listeners.forEach(function (fn) { try { fn(); } catch (e) {} }); }
  function all() { return load().slice(); }
  // The style a run counts under: an arroword is Crossword's Arrows
  // layout, so its runs are Crossword's (logged as "arroword" all along).
  function styleOf(mode) { return mode === "arroword" ? "crossword" : mode; }
  // Every counted game: markers out, and a style's games before its last
  // reset out. `mode` (optional) narrows to one style.
  function live(mode) {
    var runs = load(), resetAt = {};
    if (mode) mode = styleOf(mode);
    runs.forEach(function (r) { var s = styleOf(r.mode); if (r.reset && (!resetAt[s] || r.at > resetAt[s])) resetAt[s] = r.at; });
    return runs.filter(function (r) {
      var s = styleOf(r.mode);
      return !isMarker(r) && (!mode || s === mode) && !(resetAt[s] && r.at <= resetAt[s]);
    });
  }

  // When a style's stats were last reset ("" never) -- Quiz's Earlier
  // answers start after it too.
  function resetAt(mode) {
    var at = "";
    load().forEach(function (r) { if (r.reset && styleOf(r.mode) === mode && r.at > at) at = r.at; });
    return at;
  }

  function newId() {
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }
  function record(run) {
    var r = { id: newId(), at: new Date().toISOString(), mode: run.mode, n: run.n, ms: Math.round(run.ms) };
    if (run.setup) r.setup = run.setup;
    if (run.ended) r.ended = true;
    if (run.missed && run.missed.length) {
      var seen = {};
      r.missed = run.missed.map(String).filter(function (id) { return !seen[id] && (seen[id] = true); }).slice(0, 40);
    }
    if (run.mode === "match") {
      r.miss = run.miss || 0;
      if (run.splits && run.splits.length) r.splits = run.splits.map(Math.round);
      if (run.sizes && run.sizes.length) r.sizes = run.sizes.slice();
    }
    else if (isScored(run.mode)) {
      r.right = run.right || 0;
      // Typed Word chain's hints, kept only when there were some.
      if (run.help) r.help = run.help;
    }
    else r.help = run.help || 0;
    save(load().concat([r]));
    // A finished puzzle or game is a study day for the one streak; one
    // ended early isn't.
    var ops = window.RaumeStudy.flashcards.dataOps;
    if (!r.ended && ops && ops.recordStudyActivity) ops.recordStudyActivity(new Date());
    return r;
  }
  function save(arr) {
    cache = capped(arr);
    persistLocal();
    announce();
    if (remotePush) { try { remotePush(all()); } catch (e) {} }
  }
  // Clears one style's numbers: its games go, a marker stays (see top).
  function reset(mode) {
    if (MODES.indexOf(mode) === -1) return;
    mode = styleOf(mode);
    save(load().filter(function (r) { return styleOf(r.mode) !== mode; })
      .concat([{ id: newId(), at: new Date().toISOString(), mode: mode, n: 0, ms: 0, reset: true }]));
  }

  // Removes the games with these ids (games only, not markers), for good
  // on every device; how many were removed.
  function remove(ids) {
    var have = {}, now = new Date().toISOString();
    load().forEach(function (r) { have[r.id] = r; });
    var markers = (ids || []).filter(function (id) { return have[id] && !isMarker(have[id]); }).map(function (id) {
      return { id: newId(), at: now, mode: "removed", n: 0, ms: 0, removes: id };
    });
    if (markers.length) save(load().concat(markers));
    return markers.length;
  }

  function applyRemote(arr) {
    var remote = clean(arr), byId = {};
    load().concat(remote).forEach(function (r) { byId[r.id] = r; });
    var merged = capped(Object.keys(byId).map(function (id) { return byId[id]; }));
    var remoteIds = {};
    remote.forEach(function (r) { remoteIds[r.id] = true; });
    var addsToRemote = merged.some(function (r) { return !remoteIds[r.id]; });
    // A marker that arrives with its game leaving keeps the count the same.
    var localIds = {};
    load().forEach(function (r) { localIds[r.id] = true; });
    if (merged.length !== load().length || merged.some(function (r) { return !localIds[r.id]; })) { cache = merged; persistLocal(); announce(); }
    if (addsToRemote && remotePush) { try { remotePush(all()); } catch (e) {} }
  }

  // The Dashboard's numbers, off the whole local log -- or `kind`
  // ("puzzles" / "games") for one card's share of it.
  function summary(now, kind) {
    var runs = live().filter(function (r) { return r.mode !== "quiz" && (!kind || (kind === "games") === isGameMode(r.mode)); });
    var today = studyDate(now);
    today.setHours(0, 0, 0, 0);
    var days = [], dayIndex = {};
    for (var i = 6; i >= 0; i--) {
      var d = new Date(today); d.setDate(d.getDate() - i);
      dayIndex[d.toDateString()] = days.length;
      days.push({ label: i === 0 ? "Today" : window.RaumeStudy.shared.dateText(d, { weekday: "short" }).slice(0, 2), count: 0 });
    }
    var ls = { games: 0, right: 0, asked: 0 }, mt = { games: 0, pairs: 0, ms: 0, bestPace: null, misses: 0 }, solved = 0;
    runs.forEach(function (r) {
      var idx = dayIndex[studyDate(r.at).toDateString()];
      if (idx !== undefined) days[idx].count++;
      if (r.mode === "listening") { ls.games++; ls.right += r.right || 0; ls.asked += r.n; }
      else if (isGameMode(r.mode) && r.mode !== "match") { /* a game, counted in total only */ }
      else if (r.mode !== "match") solved++;
      else if (r.n) {
        mt.games++; mt.pairs += r.n; mt.ms += r.ms; mt.misses += r.miss || 0;
        var pace = r.ms / r.n;
        if (mt.bestPace === null || pace < mt.bestPace) mt.bestPace = pace;
      }
    });
    return {
      total: runs.length, days: days, listening: ls, match: mt, solved: solved, streak: streaks(runs, now).current,
      recent: runs.slice(-4).reverse()
    };
  }

  // --- Stats (js/flashcards/puzzle-stats.js) ---
  var GAME_MODES = ["match", "listening", "numbers", "pictures", "kanatiles", "oddone", "speedsort", "wordchain", "sentences"];
  // Games scored right / asked (the rest are timed).
  function isScored(mode) { return mode === "listening" || mode === "numbers" || mode === "pictures" || mode === "kanatiles" || mode === "oddone" || mode === "speedsort" || mode === "wordchain" || mode === "sentences" || mode === "quiz"; }
  function isGameMode(mode) { return GAME_MODES.indexOf(mode) !== -1; }
  function dayKey(d) { return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate(); }
  // Days in a row with at least one game: the run ending today (or
  // yesterday -- today isn't over), and the longest ever.
  function streaks(runs, now) {
    var days = {};
    runs.forEach(function (r) { days[dayKey(studyDate(r.at))] = true; });
    var sorted = Object.keys(days).map(function (k) { var p = k.split("-"); return new Date(+p[0], p[1] - 1, +p[2]); })
      .sort(function (a, b) { return a - b; });
    var longest = 0, runLen = 0, prev = null;
    sorted.forEach(function (d) {
      runLen = prev && Math.round((d - prev) / 864e5) === 1 ? runLen + 1 : 1;
      if (runLen > longest) longest = runLen;
      prev = d;
    });
    var day = studyDate(now); day.setHours(0, 0, 0, 0);
    if (!days[dayKey(day)]) day.setDate(day.getDate() - 1);
    var current = 0;
    while (days[dayKey(day)]) { current++; day.setDate(day.getDate() - 1); }
    return { current: current, longest: longest };
  }
  // A game's one comparable number, whatever its size: seconds per pair
  // (Match), share right (Listening), seconds per word (grids).
  function measure(r) {
    if (isScored(r.mode)) return r.n ? (r.right || 0) / r.n : 0;
    return r.n ? r.ms / r.n / 1000 : 0;
  }
  // Match's rounds: even groups of at most 6 pairs (crosswords.js
  // matchRounds -- this file loads first, so the rule is repeated here).
  function roundSizes(n) {
    var count = Math.ceil(n / 6), sizes = [];
    for (var i = 0; i < count; i++) sizes.push(Math.floor(n / count) + (i < n % count ? 1 : 0));
    return sizes;
  }
  // Every Match round ever cleared: its time (the gap between splits) and
  // how many pairs it had -- a 5-pair round only races other 5-pair rounds.
  function matchRoundTimes(runs) {
    var out = [];
    runs.forEach(function (r) {
      if (!r.splits || !r.splits.length) return;
      var sizes = r.sizes || roundSizes(r.n);
      if (sizes.length !== r.splits.length) return;
      r.splits.forEach(function (at, i) { out.push({ ms: at - (i ? r.splits[i - 1] : 0), pairs: sizes[i], at: r.at }); });
    });
    return out;
  }
  // The fastest round of `pairs` pairs so far (any size when omitted).
  function bestRound(pairs) {
    var best = null;
    matchRoundTimes(live("match")).forEach(function (t) {
      if ((pairs == null || t.pairs === pairs) && (!best || t.ms < best.ms)) best = t;
    });
    return best;
  }
  function higherIsBetter(mode) { return isScored(mode); }
  function better(mode, a, b) { return higherIsBetter(mode) ? a > b : a < b; }
  // A personal best: the fastest whole game, or for a scored style the most
  // right, then the fastest.
  function beats(r, top) {
    var a = higherIsBetter(r.mode) ? (r.right || 0) : -r.ms, b = higherIsBetter(r.mode) ? (top.right || 0) : -top.ms;
    return a > b || (a === b && r.ms < top.ms);
  }
  function average(xs) { return xs.reduce(function (a, b) { return a + b; }, 0) / (xs.length || 1); }
  function styleStats(mode, now) {
    var runs = live(mode);
    var st = {
      mode: mode, played: runs.length, totalMs: 0, streak: streaks(runs, now), words: 0, help: 0, misses: 0, right: 0,
      best: null, trend: [], change: null, bests: []
    };
    var bySetup = {};
    runs.forEach(function (r) {
      st.totalMs += r.ms; st.words += r.n; st.help += r.help || 0; st.misses += r.miss || 0; st.right += r.right || 0;
      var m = measure(r);
      if (st.best === null || better(mode, m, st.best)) st.best = m;
      // Each layout keeps its own bests: an arroword's key says Arrows.
      var key = r.setup ? r.setup + (r.mode === "arroword" ? "|arrows" : "") : "";
      (bySetup[key] = bySetup[key] || []).push(r);
    });
    if (mode === "match") st.bestRound = bestRound();
    st.trend = runs.slice(-30).map(function (r) { return { at: r.at, value: measure(r) }; });
    // "Faster / more accurate than my first 10": only once there are 20
    // games, so the two tens don't overlap, and only when it's true.
    if (runs.length >= 20) {
      var first = average(runs.slice(0, 10).map(measure)), last = average(runs.slice(-10).map(measure));
      if (better(mode, last, first)) st.change = higherIsBetter(mode) ? last - first : (first - last) / first;
    }
    // Personal bests, one per setup (source · script · count) -- the
    // fastest time, or for Listening the most right, then the fastest.
    st.bests = Object.keys(bySetup).filter(Boolean).map(function (key) {
      var list = bySetup[key], whole = list.filter(function (r) { return !r.ended; }), top = whole[0];
      if (!top) return null;
      whole.forEach(function (r) { if (beats(r, top)) top = r; });
      return { setup: key, best: top, runs: list.slice().reverse() };
    }).filter(Boolean).sort(function (a, b) { return a.best.at < b.best.at ? 1 : -1; });
    return st;
  }
  // The words that trip me up most, across every puzzle and game -- or,
  // `mode` "quiz", across Quiz rounds: each vocab id and how many games
  // it was missed in -- twice or more unless `min` says otherwise
  // (Practise these tops up with words missed once).
  function trickyWords(limit, min, mode) {
    var counts = {}, last = {};
    live().forEach(function (r) {
      if ((r.mode === "quiz") !== (mode === "quiz")) return;
      (r.missed || []).forEach(function (id) { counts[id] = (counts[id] || 0) + 1; last[id] = r.at; });
    });
    return Object.keys(counts).filter(function (id) { return counts[id] >= (min || 2); })
      .sort(function (a, b) { return counts[b] - counts[a] || (last[a] < last[b] ? 1 : -1); })
      .slice(0, limit || 12)
      .map(function (id) { return { id: id, count: counts[id] }; });
  }

  function onChange(fn) { listeners.push(fn); }
  function setRemotePush(fn) { remotePush = fn; }

  return {
    record: record, all: all, live: live, reset: reset, remove: remove, isMarker: isMarker, resetAt: resetAt, summary: summary,
    styleStats: styleStats, styleOf: styleOf, trickyWords: trickyWords, bestRound: bestRound, isGameMode: isGameMode, isScored: isScored, sanitize: function (arr) { return capped(clean(arr)); },
    applyRemote: applyRemote, onChange: onChange, setRemotePush: setRemotePush,
    STORAGE_KEY: KEY, MAX: MAX
  };
})();
