// Quiz (Practice › Quiz): every word of the tables I pick, asked once per
// card type switched on, with no scheduling at all -- the flashcard review
// card (dashboard.js, session.quiz) asks and checks, and Next goes on.
// This file holds what's Quiz's own: the questions a pick makes, and every
// answer ever given, for the card's Earlier answers.
//
// An answer is a record, written once: { id, at: ISO time, v: vocab id,
// d: direction, r: 1 right | 0 wrong }. localStorage is the immediate
// source of truth; while signed in each is also its own stat_records row
// (kind "quiz", data-ops.js), merged back on sign-in by id, so no
// device's answers are lost. Nothing here touches cards, review logs or
// FSRS.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.flashcards = window.RaumeStudy.flashcards || {};
window.RaumeStudy.flashcards.quiz = (function () {
  "use strict";

  var fc = window.RaumeStudy.flashcards, store = fc.store, vidx = fc.vocabIndex;
  var esc = window.RaumeStudy.shared.escapeHtml;
  var KEY = "raume-quiz-answers";
  var cache = null, remotePush = null;

  function clean(arr) {
    if (!Array.isArray(arr)) return [];
    return arr.filter(function (a) {
      return a && typeof a.id === "string" && typeof a.at === "string" && typeof a.v === "string" &&
        store.DIRECTIONS.indexOf(a.d) !== -1 && (a.r === 0 || a.r === 1);
    });
  }
  function byTime(a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; }
  function load() {
    if (cache) return cache;
    try { cache = clean(JSON.parse(localStorage.getItem(KEY))).sort(byTime); } catch (e) { cache = []; }
    return cache;
  }
  function persist() {
    window.RaumeStudy.shared.keep(KEY, JSON.stringify(cache));
    if (remotePush) { try { remotePush(all()); } catch (e) {} }
  }
  window.RaumeStudy.shared.onOtherWindow(KEY, function () { cache = null; });
  function all() { return load().slice(); }
  // One answer, saved the moment it's checked: stopping part-way loses
  // nothing. `again`: a missed question's second go in the same round
  // (t: 1) -- the word's history shows it, a score never counts it.
  function record(vocabId, direction, right, again) {
    var a = { id: Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10), at: new Date().toISOString(),
      v: String(vocabId), d: direction, r: right ? 1 : 0 };
    if (again) a.t = 1;
    load().push(a);
    persist();
    return a;
  }
  // Another device's answers: union by id.
  function applyRemote(arr) {
    var have = {}, added = false;
    load().forEach(function (a) { have[a.id] = true; });
    clean(arr).forEach(function (a) { if (!have[a.id]) { cache.push(a); have[a.id] = true; added = true; } });
    if (!added) return;
    cache.sort(byTime);
    window.RaumeStudy.shared.keep(KEY, JSON.stringify(cache));
  }
  function setRemotePush(fn) { remotePush = fn; }

  // The card types switched on in Settings › Card types -- Quiz follows
  // them, so there's one place for both.
  function enabledDirections() {
    var on = store.getCache().settings.enabled_directions || {};
    return store.DIRECTIONS.filter(function (d) {
      if (store.isRetiredDirection(d)) return false;
      return store.isOptInDirection(d) ? on[d] === true : on[d] !== false;
    });
  }
  // The questions for these vocab entries: each word once per card type
  // on that it can be asked in (the same test as a flashcard's), one entry
  // per word (vocab-index wordKey) and hidden words left out.
  // -> { questions: [{ vocabId, direction }], words: n }
  function questionsFor(entries) {
    var dirs = enabledDirections(), index = vidx.getVocabIndex();
    var hidden = fc.scheduling.hiddenWordKeys(index), seen = {}, out = [], words = 0;
    entries.forEach(function (e) {
      if (!e || hidden[e.wordKey] || seen[e.wordKey]) return;
      seen[e.wordKey] = true;
      var can = vidx.directionsForEntry(e).filter(function (d) {
        if (dirs.indexOf(d) === -1) return false;
        if (d === "jk-ro") return vidx.readingReady(e);
        return true;
      });
      if (can.length) words++;
      can.forEach(function (d) { out.push({ vocabId: e.vocabId, direction: d }); });
    });
    return { questions: out, words: words };
  }

  // Earlier answers, under the card once it's checked: a row per card type
  // this word has been asked in, its tries in order as a bar (the
  // wrap-up's segments, the last 10) and how many were right. The answer
  // just given isn't counted -- the verdict already shows it. Empty when
  // the word has none.
  var SHOWN = 10;
  // The answers that count: those since Quiz stats were last reset
  // (puzzle-runs.js keeps the marker), `vocabId` narrowing to one word.
  function counted(vocabId, skipId) {
    var runs = fc.puzzleRuns, since = runs ? runs.resetAt("quiz") : "";
    return load().filter(function (a) {
      return a.at > since && a.id !== skipId && (vocabId == null || a.v === String(vocabId));
    });
  }
  // A row per card type, in Settings' order: its name, the last tries as
  // the wrap-up's segments and `value(right, tries)` -- one row for
  // Earlier answers and Quiz stats' By card type alike.
  function typeRowsHtml(answers, value) {
    var per = {}, order = [];
    answers.forEach(function (a) {
      if (!per[a.d]) { per[a.d] = []; order.push(a.d); }
      per[a.d].push(a.r);
    });
    order.sort(function (a, b) { return store.DIRECTIONS.indexOf(a) - store.DIRECTIONS.indexOf(b); });
    return order.map(function (d) {
      var tries = per[d], right = tries.filter(Boolean).length, last = tries.slice(-SHOWN), v = value(right, tries.length);
      return '<div class="list-row fc-quiz-row"><span class="fc-quiz-type">' + esc(store.DIRECTION_LABEL[d]) + "</span>" +
        '<span class="fc-done-bar fc-quiz-bar" aria-hidden="true">' + last.map(function (r) {
          return '<i class="fc-done-seg-' + (r ? "right" : "missed") + '"></i>';
        }).join("") + "</span>" +
        '<span class="list-value fc-quiz-count" aria-label="' + right + " of " + tries.length + ' right">' + v + "</span></div>";
    }).join("");
  }
  function earlierHtml(vocabId, skipId) {
    var rows = typeRowsHtml(counted(vocabId, skipId), function (right, n) { return right + " of " + n; });
    return rows ? '<h3 class="list-head">Earlier answers</h3><div class="list">' + rows + "</div>" : "";
  }
  // Quiz stats: By card type's rows (% right of first tries, as the
  // rounds score) and how many words were asked.
  function statsByType() {
    return typeRowsHtml(counted().filter(function (a) { return !a.t; }), function (right, n) { return Math.round(right / n * 100) + "%"; });
  }
  function wordsAsked() {
    var seen = {};
    counted().forEach(function (a) { seen[a.v] = true; });
    return Object.keys(seen).length;
  }

  return {
    record: record, all: all, applyRemote: applyRemote, setRemotePush: setRemotePush, sanitize: clean,
    enabledDirections: enabledDirections, questionsFor: questionsFor, earlierHtml: earlierHtml,
    statsByType: statsByType, wordsAsked: wordsAsked,
    STORAGE_KEY: KEY
  };
})();
