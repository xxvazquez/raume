// Flashcards -- FSRS-6 scheduling + review queue/stats
// (RaumeStudy.flashcards.scheduling).
//
// A thin wrapper over the vendored ts-fsrs (window.FSRS): builds a scheduler
// from the user's settings, previews/applies ratings, converts between the
// library's card/log shapes and what the cache/Supabase store, and derives the
// study queue and the Dashboard's aggregate stats. The trained algorithm and
// its weights are never touched -- only the knobs ts-fsrs itself exposes.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.flashcards = window.RaumeStudy.flashcards || {};
window.RaumeStudy.flashcards.scheduling = (function () {
  "use strict";

  var store = window.RaumeStudy.flashcards.store;
  var getCache = store.getCache, localDateStr = store.studyDateStr;
  var RATING_NAMES = store.RATING_NAMES;
  var vidx = window.RaumeStudy.flashcards.vocabIndex;

  // Word cards run on FSRS-6's default weights, except the first four --
  // a new card's first stability after Again / Hard / Good / Easy -- when
  // Fit to my reviews is on and a fit exists (fitFirstStabilities below).
  // Kana settings have neither, so kana stay on the defaults.
  function getScheduler(settings, more) {
    var opts = Object.assign({
      request_retention: settings.fsrs_request_retention,
      maximum_interval: settings.fsrs_maximum_interval,
      enable_fuzz: settings.fsrs_enable_fuzz
    }, more);
    var own = settings.fsrs_fit_own !== false && cleanFirstStabilities(settings.fsrs_own_s0);
    if (own) opts.w = own.concat(DEFAULT_W.slice(4));
    return window.FSRS.fsrs(window.FSRS.generatorParameters(opts));
  }
  // What word cards are rated with: one 10-minute step, where FSRS's default
  // is two. A new word leaves the session with its first right answer, right
  // away or after a miss, as a known word that was missed does: a second
  // right answer minutes later adds little next to the next day's review.
  // Kana rate with getScheduler, and keep both steps.
  function wordScheduler(settings) {
    return getScheduler(settings, { learning_steps: ["10m"] });
  }

  // -----------------------------------------------------------------------
  // Fit to my reviews: the first stage of the official FSRS-6 optimizer
  // (fsrs-rs parameter_initialization.rs, "pretrain"), ported line for line.
  // Copyright (c) 2023, Open Spaced Repetition; BSD-3-Clause, in
  // vendor/fsrs-rs.LICENSE.txt.
  // It fits only how long a new card lasts after its first answer -- w[0..3]
  // -- from each card's first review a day or more later; the other 17
  // weights need the full optimizer and stay the defaults. With little
  // history the official rules keep it at the defaults: fewer than 8
  // long-term reviews, or no first-review bucket left once the sparse ones
  // are dropped, gives null (defaults). Each fitted value is also pulled
  // towards its default (an |s - default| / 16 prior), so it moves away only
  // as far as the reviews say.
  // -----------------------------------------------------------------------
  var DEFAULT_W = window.FSRS.default_w.slice();
  var S_MIN = 0.001, INIT_S_MAX = 100; // ts-fsrs's bounds for w[0..3]
  // raume's own guard, on top of fsrs-rs's 8 reviews: a fit is used only
  // once 150 cards have had their first review a day or more later. Fitted
  // from simulated learners, 50 such cards put a Good start anywhere from
  // half to almost four times its true value (10th-90th percentile); from
  // 150, within about 1.7 times. Fewer: the defaults.
  var FIT_MIN_CARDS = 150;
  function cleanFirstStabilities(v) {
    if (!Array.isArray(v) || v.length !== 4 || !v.every(function (x) { return typeof x === "number" && isFinite(x); })) return null;
    return v.map(function (x) { return Math.min(INIT_S_MAX, Math.max(S_MIN, x)); });
  }
  // FSRS-6's forgetting-curve slope and curvature in s (fsrs-rs
  // loss_derivatives), the default decay w[20].
  function lossDerivatives(data, s) {
    var decay = DEFAULT_W[20], factor = Math.pow(0.9, -1 / decay) - 1, slope = 0, curvature = 0;
    data.forEach(function (d) {
      var c = d.t * factor, p = Math.pow(1 + c / s, -decay), b = decay * c / (s * (s + c)), a = (p - d.y) / (1 - p);
      slope += d.n * a * b;
      curvature += d.n * ((1 - d.y) * p * Math.pow(b / (1 - p), 2) - a * b * (1 / s + 1 / (s + c)));
    });
    return [slope, curvature];
  }
  // Minimises the log loss + |s - default| / 16 on [S_MIN, INIT_S_MAX]:
  // Newton steps kept inside a shrinking bracket (fsrs-rs initial_stability).
  function initialStability(data, def) {
    var slope0 = lossDerivatives(data, def)[0];
    if (Math.abs(slope0) <= 1 / 16) return def;
    var low = slope0 > 0 ? S_MIN : def, high = slope0 > 0 ? def : INIT_S_MAX, prior = slope0 > 0 ? -1 / 16 : 1 / 16;
    var edge = slope0 > 0 ? low : high, edgeSlope = lossDerivatives(data, edge)[0] + prior;
    if ((slope0 > 0 && edgeSlope >= 0) || (slope0 < 0 && edgeSlope <= 0)) return edge;
    var s = def, f32 = Math.fround;
    for (var i = 0; i < 80; i++) {
      var dv = lossDerivatives(data, s), sl = dv[0] + prior;
      if (sl > 0) high = s; else low = s;
      if (f32(low) === f32(high)) break;
      var newton = s - sl / dv[1];
      var next = dv[1] > 0 && newton > low && newton < high ? newton : (low + high) / 2;
      if (f32(next) === f32(s)) return next;
      s = next;
    }
    return (low + high) / 2;
  }
  // Fills the ratings with no data from the ones that have some, and keeps
  // Again <= Hard <= Good <= Easy (fsrs-rs smooth_and_fill).
  function smoothAndFill(st, count) {
    var changed = true;
    while (changed) {
      changed = false;
      [[1, 2], [2, 3], [3, 4], [1, 3], [2, 4], [1, 4]].forEach(function (pr) {
        var a = pr[0], b = pr[1];
        if (st[a] != null && st[b] != null && st[a] > st[b]) {
          if (count[a] > count[b]) st[b] = st[a]; else st[a] = st[b];
          changed = true;
        }
      });
    }
    var w1 = 0.41, w2 = 0.54, r = [null, st[1], st[2], st[3], st[4]], has = [1, 2, 3, 4].filter(function (k) { return r[k] != null; });
    var pw = Math.pow, k1 = w1 / (w1 + w2 - w1 * w2), k2 = w2 / (w1 + w2 - w1 * w2);
    if (has.length === 1) {
      var f = r[has[0]] / DEFAULT_W[has[0] - 1];
      r = [null].concat(DEFAULT_W.slice(0, 4).map(function (x) { return x * f; }).sort(function (x, y) { return x - y; }));
    } else if (has.length === 2) {
      var key = has.join("");
      if (key === "34") { r[2] = pw(r[3], 1 / (1 - w2)) * pw(r[4], 1 - 1 / (1 - w2)); r[1] = pw(r[2], 1 / w1) * pw(r[3], 1 - 1 / w1); }
      else if (key === "24") { r[3] = pw(r[2], 1 - w2) * pw(r[4], w2); r[1] = pw(r[2], 1 / w1) * pw(r[3], 1 - 1 / w1); }
      else if (key === "23") { r[4] = pw(r[2], 1 - 1 / w2) * pw(r[3], 1 / w2); r[1] = pw(r[2], 1 / w1) * pw(r[3], 1 - 1 / w1); }
      else if (key === "14") { r[2] = pw(r[1], k1) * pw(r[4], 1 - k1); r[3] = pw(r[1], 1 - k2) * pw(r[4], k2); }
      else if (key === "13") { r[2] = pw(r[1], w1) * pw(r[3], 1 - w1); r[4] = pw(r[2], 1 - 1 / w2) * pw(r[3], 1 / w2); }
      else if (key === "12") { r[3] = pw(r[1], 1 - 1 / (1 - w1)) * pw(r[2], 1 / (1 - w1)); r[4] = pw(r[2], 1 - 1 / w2) * pw(r[3], 1 / w2); }
    } else if (has.length === 3) {
      if (r[1] == null) r[1] = pw(r[2], 1 / w1) * pw(r[3], 1 - 1 / w1);
      else if (r[2] == null) r[2] = pw(r[1], w1) * pw(r[3], 1 - w1);
      else if (r[3] == null) r[3] = pw(r[2], 1 - w2) * pw(r[4], w2);
      else r[4] = pw(r[2], 1 - 1 / w2) * pw(r[3], 1 / w2);
    }
    return r.slice(1).map(function (x) { return Math.round(Math.min(INIT_S_MAX, Math.max(S_MIN, x)) * 10000) / 10000; });
  }
  // `logs`: every review I've logged, { card, rating, state, ts } (state is
  // the card's before the review). A card counts from its first review as
  // new; one whose history starts later is left out. Returns the four first
  // stabilities in days, or null for "not enough history: the defaults".
  // Reviews of cards that don't test recall (testsRecall) are left out:
  // their easy passes would lengthen every card's first gaps.
  function fitFirstStabilities(logs) {
    var byCard = {}, recalls = logTestsRecall();
    logs.forEach(function (l) { if (l && l.card && l.rating >= 1 && l.rating <= 4 && isFinite(l.ts) && recalls(l.card)) (byCard[l.card] = byCard[l.card] || []).push(l); });
    var firsts = [], longTerm = [];   // longTerm: every review a day or more after the one before
    Object.keys(byCard).forEach(function (id) {
      var h = byCard[id].sort(function (a, b) { return a.ts - b.ts; });
      if (h[0].state !== 0) return;
      var first = null;
      for (var i = 1; i < h.length; i++) {
        var dt = studyDaysBetween(new Date(h[i - 1].ts), new Date(h[i].ts));
        if (!dt) continue;
        if (!first) first = { card: id, rating: h[0].rating, t: dt, recalled: h[i].rating > 1 };
        longTerm.push({ card: id, passed: h[i].rating > 1 });
      }
      if (first) firsts.push(first);
    });
    // Sparse and very long first intervals are dropped (fsrs-rs
    // outlier_bucket_decisions): per first answer, the least-used interval
    // buckets until about 20 reviews (or 5%) are gone, then any bucket under
    // 6 reviews or past 100 days (365 after Easy).
    var buckets = {}, totals = {}, removedN = {}, dropped = {};
    firsts.forEach(function (f) {
      var k = f.rating + "|" + f.t;
      (buckets[k] = buckets[k] || { rating: f.rating, t: f.t, n: 0 }).n++;
      totals[f.rating] = (totals[f.rating] || 0) + 1;
    });
    Object.keys(buckets).map(function (k) { return buckets[k]; })
      .sort(function (a, b) { return a.rating - b.rating || a.n - b.n || a.t - b.t; })
      .forEach(function (b) {
        var r = b.rating, drop;
        if ((removedN[r] || 0) + b.n < Math.max(20, Math.floor(totals[r] / 20))) { removedN[r] = (removedN[r] || 0) + b.n; drop = true; }
        else drop = b.n < 6 || b.t > (r !== 4 ? 100 : 365);
        if (drop) dropped[r + "|" + b.t] = true;
      });
    var out = {}, kept = firsts.filter(function (f) { var d = dropped[f.rating + "|" + f.t]; if (d) out[f.card] = true; return !d; });
    var items = longTerm.filter(function (l) { return !out[l.card]; });
    if (items.length < 8 || kept.length < FIT_MIN_CARDS) return null;
    var avg = items.filter(function (l) { return l.passed; }).length / items.length;
    var groups = {}, count = {}, st = {};
    kept.forEach(function (f) {
      var g = groups[f.rating] = groups[f.rating] || {};
      var d = g[f.t] = g[f.t] || { t: f.t, ok: 0, n: 0 };
      d.n++; if (f.recalled) d.ok++;
      count[f.rating] = (count[f.rating] || 0) + 1;
    });
    Object.keys(groups).forEach(function (r) {
      // Laplace smoothing towards my average recall, as fsrs-rs does.
      var data = Object.keys(groups[r]).map(function (t) { var d = groups[r][t]; return { t: d.t, n: d.n, y: (d.ok + avg) / (d.n + 1) }; });
      st[r] = initialStability(data, DEFAULT_W[r - 1]);
    });
    return smoothAndFill(st, count);
  }

  function formatInterval(now, due) {
    var ms = new Date(due).getTime() - now.getTime();
    if (ms <= 0) return "now";
    var mins = ms / 60000;
    if (mins < 1) return "<1m";
    if (mins < 60) return Math.round(mins) + "m";
    var hours = mins / 60;
    if (hours < 24) return Math.round(hours) + "h";
    var days = hours / 24;
    if (days < 30) return Math.round(days) + "d";
    var months = days / 30.44;
    if (months < 12) return Math.round(months) + "mo";
    return (days / 365.25).toFixed(1) + "y";
  }
  // Study days between two moments (4am to 4am, this device's time).
  function studyDaysBetween(from, to) {
    return Math.max(0, store.dayNumber(localDateStr(to)) - store.dayNumber(localDateStr(from)));
  }
  // ts-fsrs counts the days since the last review by the UTC date, which turns
  // at 1am or 2am in Warsaw and at 9am in Tokyo: a review the next morning
  // could read as the same day's. So it's handed a last review a whole number
  // of study days before `now`.
  function cardToFsrsInput(card, now) {
    return {
      due: card.due, stability: card.stability, difficulty: card.difficulty,
      scheduled_days: card.scheduled_days, learning_steps: card.learning_steps,
      reps: card.reps, lapses: card.lapses, state: card.state,
      last_review: card.last_review ? new Date(now.getTime() - studyDaysBetween(new Date(card.last_review), now) * 86400000) : undefined
    };
  }
  function fsrsCardToStorage(c) {
    return {
      due: c.due instanceof Date ? c.due.toISOString() : c.due,
      stability: c.stability, difficulty: c.difficulty, scheduled_days: c.scheduled_days,
      learning_steps: c.learning_steps, reps: c.reps, lapses: c.lapses, state: c.state,
      last_review: c.last_review ? (c.last_review instanceof Date ? c.last_review.toISOString() : c.last_review) : null
    };
  }
  function fsrsLogToStorage(l) {
    return {
      rating: l.rating, state: l.state,
      due: l.due instanceof Date ? l.due.toISOString() : l.due,
      stability: l.stability, difficulty: l.difficulty, scheduled_days: l.scheduled_days,
      learning_steps: l.learning_steps,
      review: l.review instanceof Date ? l.review.toISOString() : l.review
    };
  }

  function previewRatings(scheduler, card, now) {
    var out = {};
    RATING_NAMES.forEach(function (name) {
      var item = applyRating(scheduler, card, now, name);
      out[name] = { card: item.card, log: item.log, intervalLabel: formatInterval(now, item.card.due) };
    });
    return out;
  }
  function applyRating(scheduler, card, now, ratingName) {
    var input = cardToFsrsInput(card, now);
    // A card saved on a step this scheduler doesn't have is on its last one:
    // past the end, even Again would graduate it.
    if (input.state === 1) input.learning_steps = Math.min(input.learning_steps, scheduler.parameters.learning_steps.length - 1);
    var result = scheduler.next(input, now, window.FSRS.Rating[ratingName]);
    var log = fsrsLogToStorage(result.log);
    log.due = card.last_review || log.due;   // ts-fsrs logs the last review here: the real one
    return { card: fsrsCardToStorage(result.card), log: log };
  }
  function retrievabilityOf(scheduler, card, now) {
    if (!card.reps) return null;
    return scheduler.retrievability(cardToFsrsInput(card, now), now);
  }

  // The FSRS scheduling columns of a card, for a Supabase flashcards row.
  function fsrsRowFields(card) {
    return {
      state: card.state, due: card.due, stability: card.stability, difficulty: card.difficulty,
      scheduled_days: card.scheduled_days, reps: card.reps, lapses: card.lapses,
      learning_steps: card.learning_steps, last_review: card.last_review
    };
  }

  // -----------------------------------------------------------------------
  // Queue selection + stats
  // -----------------------------------------------------------------------
  function activeCards() {
    var c = getCache();
    return Object.keys(c.cards).map(function (id) { return c.cards[id]; }).filter(function (card) { return card.active; });
  }
  // Cards in a direction switched off in Settings (Study Directions), or of
  // a hidden word (its row's Hide row -- both copies of a word in two
  // tables), are left exactly as they are -- state, history, everything --
  // just excluded from what gets studied or counted. Switching the
  // direction back on / Show all picks them back up with nothing lost.
  function hiddenWordKeys(index) {
    var tc = window.RaumeStudy.tableCustom, keys = {};
    if (!tc || !tc.hiddenWordIds) return keys;
    tc.hiddenWordIds().forEach(function (id) { var e = index[id]; keys[e ? e.wordKey : id] = true; });
    return keys;
  }
  function isWordOut(entry, hidden) { return !!hidden[entry.wordKey]; }
  // Vocabulary words marked Known by hand, by wordKey: every card of theirs
  // sits out (history and due dates kept) until the mark comes off. A Kanji
  // row's mark only says I can read it -- its own cards stay, and it still
  // lets words' reading cards deal (vidx.readingReady).
  function markedWordKeys(index) {
    var kk = window.RaumeStudy.knownKanji, keys = {};
    if (!kk || !kk.markedIds) return keys;
    kk.markedIds().forEach(function (id) { var e = index[id]; if (e && !e.kanji) keys[e.wordKey] = true; });
    return keys;
  }
  // One Dashboard draw asks for these a dozen times over; with thousands of
  // cards that was most of the draw. Kept until the task ends, a save, or
  // a change to what it depends on (the deck, the index, the directions,
  // the hidden words) -- whichever comes first.
  var studyMemo = null;
  store.onSave(function () { studyMemo = null; });
  // Marking a kanji Known (or not) changes which Kanji -> reading cards deal,
  // and marking a word takes its cards out or hands them back.
  if (window.RaumeStudy.knownKanji) window.RaumeStudy.knownKanji.onChange(function () { studyMemo = null; });
  // ...and the recordings' list arriving, which listening cards deal.
  window.RaumeStudy.shared.speech.audioReady().then(function () { studyMemo = null; });
  function studyableCards() {
    var c = getCache(), index = vidx.getVocabIndex(), tc = window.RaumeStudy.tableCustom;
    var key = JSON.stringify(c.settings.enabled_directions) + "|" + (tc && tc.hiddenWordIds ? tc.hiddenWordIds().join(",") : "");
    if (studyMemo && studyMemo.cache === c && studyMemo.index === index && studyMemo.key === key) return studyMemo.cards.slice();
    var cards = studyableCardsNow(c, index);
    if (!studyMemo) Promise.resolve().then(function () { studyMemo = null; });
    studyMemo = { cache: c, index: index, key: key, cards: cards };
    return cards.slice();
  }
  // Counting what I know (Stats, the journey, a session's "mastered"): the
  // cards in study plus those of words marked Known by hand, which sit out
  // of the deal but are still mine. Never used to deal.
  function countedCards() { return studyableCardsNow(getCache(), vidx.getVocabIndex(), true); }
  function studyableCardsNow(c, index, keepMarked) {
    var enabled = c.settings.enabled_directions;
    var hidden = hiddenWordKeys(index), marked = markedWordKeys(index);
    return activeCards().filter(function (card) {
      if (enabled[card.direction] === false) return false;
      // An opt-in direction (writing, listening) counts only when switched
      // on -- settings saved before it existed don't mention it at all.
      if (store.isOptInDirection(card.direction) && enabled[card.direction] !== true) return false;
      // A card whose word left the dataset (a removed table, or a custom
      // word not loaded yet) has nothing to show -- skip it, don't jam the queue.
      var entry = index[card.vocabId];
      // A written card whose word can no longer be written that way (its
      // reading changed) has nothing to ask either.
      if (entry && store.isWriteDirection(card.direction) && !vidx.writeCharsFor(entry, card.direction)) return false;
      // ...nor a sentence card whose row can no longer be cut into its pieces.
      if (entry && card.direction === "en-sb" && !entry.buildable) return false;
      // ...nor a Kanji -> reading card while one of its kanji isn't marked
      // Known: it sits out, history kept, until the kanji is known again.
      if (entry && card.direction === "jk-ro" && !vidx.readingReady(entry)) return false;
      // ...nor a kanji's reading card without its words (data/kanji-readings.js).
      if (entry && card.direction === "kc-ro" && !(entry.readingWords || []).length) return false;
      // ...nor a listening card without its word's recording.
      if (entry && store.isListenDirection(card.direction) && !vidx.listenReady(entry, card.direction)) return false;
      // ...nor a retired card (store.isRetiredDirection): kept, never dealt.
      if (store.isRetiredDirection(card.direction)) return false;
      // ...nor a vocabulary word marked Known by hand.
      if (!keepMarked && entry && !entry.kanji && marked[entry.wordKey]) return false;
      return !!entry && !isWordOut(entry, hidden);
    });
  }
  // A vocabulary word's Japanese -> romaji prompt carries its furigana, so
  // typing the romaji only copies what's on screen. A Kanji table row's
  // prompt is the bare kanji: there it's a real reading test. Every other
  // card tests recall. Used by the deal, Fit to my reviews and Recall.
  function testsRecall(card, entry) {
    return !(card && card.direction === "jp-ro" && entry && !entry.kanji);
  }
  // The same, by a review log's card id (a card no longer in the deck counts).
  function logTestsRecall() {
    var cards = (getCache() || {}).cards || {}, index = vidx.getVocabIndex();
    return function (id) { var card = cards[id]; return !card || testsRecall(card, index[card.vocabId]); };
  }
  // The Dashboard's tables (store.dashTables): the tables with cards in
  // study, and the cards its numbers and Continue draw on -- the chosen
  // tables' and levels' together, or every one's. A choice whose table has
  // nothing left in study (deleted, every word hidden) drops out,
  // and with none left it reads as every table, so Continue never goes
  // quiet over a stale pick.
  function studyTables() {
    var index = vidx.getVocabIndex(), has = {};
    studyableCards().forEach(function (card) { has[String(index[card.vocabId].tableId)] = true; });
    return (window.RaumeStudy.data.vocabularyTables || []).filter(function (t) { return has[String(t.id)]; })
      .map(function (t) { return { id: String(t.id), title: t.title, category: t.category || "" }; });
  }
  // Or JLPT levels' words, across every table: the levels my cards in
  // study have, easiest first.
  function studyLevels() {
    var index = vidx.getVocabIndex(), has = {};
    studyableCards().forEach(function (card) { has[index[card.vocabId].jlpt || 0] = true; });
    return [5, 4, 3, 2, 1, 0].filter(function (n) { return has[n]; });   // 0: not on the JLPT lists
  }
  // "jlpt:4" -> 4; null for a table id.
  function scopeLevel(id) {
    var m = /^jlpt:([0-5])$/.exec(id || "");
    return m ? Number(m[1]) : null;
  }
  // Or some lessons of a class table ("lesson:12:2"): the table's words
  // that lesson holds, as its Filter picks them. -> { table: "12", n: "2" }.
  function scopeLesson(id) {
    var m = /^lesson:(.+):([^:]+)$/.exec(id || "");
    return m ? { table: m[1], n: m[2] } : null;
  }
  function rowLessons(tableId) {
    var t = (window.RaumeStudy.data.vocabularyTables || []).filter(function (x) { return String(x.id) === tableId; })[0];
    var out = {};
    (t ? t.rows : []).forEach(function (r) { (r.lessons || []).forEach(function (n) { (out[n] = out[n] || []).push(r.id); }); });
    return out;
  }
  // A class table's lessons that have words in study, in number order.
  function studyLessons(tableId) {
    var index = vidx.getVocabIndex(), has = {}, by = rowLessons(String(tableId));
    studyableCards().forEach(function (card) { has[card.vocabId] = true; });
    return Object.keys(by).filter(function (n) { return by[n].some(function (id) { return has[id] && index[id]; }); })
      .sort(function (a, b) { return Number(a) - Number(b); });
  }
  function studyScope() {
    var tables = studyTables().map(function (t) { return t.id; }), levels = studyLevels();
    return store.dashTables().filter(function (id) {
      var lv = scopeLevel(id), ls = scopeLesson(id);
      return lv != null ? levels.indexOf(lv) !== -1 : ls ? studyLessons(ls.table).indexOf(ls.n) !== -1 : tables.indexOf(id) !== -1;
    });
  }
  // A test for one vocab entry: is it in the Dashboard's tables?
  function scopeTest(scope) {
    var ids = scope || studyScope();
    if (!ids.length) return function () { return true; };
    var tables = {}, levels = {}, rows = {};
    ids.forEach(function (id) {
      var lv = scopeLevel(id), ls = scopeLesson(id);
      if (lv != null) levels[lv] = true;
      else if (ls) (rowLessons(ls.table)[ls.n] || []).forEach(function (r) { rows[r] = true; });
      else tables[id] = true;
    });
    return function (entry) { return !!entry && (tables[String(entry.tableId)] || levels[entry.jlpt || 0] || rows[entry.vocabId]) === true; };
  }
  // `counted`: with the marked words' cards too (countedCards), for counts.
  function scopedCards(counted) {
    var cards = counted ? countedCards() : studyableCards(), ids = studyScope();
    if (!ids.length) return onePerWord(cards);
    var index = vidx.getVocabIndex(), inScope = scopeTest(ids);
    return onePerWord(cards.filter(function (card) { return inScope(index[card.vocabId]); }));
  }
  // -----------------------------------------------------------------------
  // Twins: one word in two tables (a class table's copy, the same wordKey)
  // is one word to learn, so its cards in the same direction share one
  // schedule. A review of either is copied onto the other, and the queue and
  // the counts take one of them. Each copy keeps its own review count
  // (`reps`): it's what the account's update is guarded on, and the Reviews
  // total counts what was really reviewed.
  // -----------------------------------------------------------------------
  var TWIN_FIELDS = ["state", "due", "stability", "difficulty", "scheduled_days", "learning_steps", "lapses", "last_review"];
  function twinKey(card, index) {
    var e = index[card.vocabId];
    return e ? e.wordKey + "|" + card.direction : null;
  }
  // One card per word and direction. A word's cards come from one copy
  // (the first met), so its directions still meet in order (introducible);
  // another copy fills in only a direction that copy lacks.
  function onePerWord(cards) {
    var index = vidx.getVocabIndex(), lead = {}, covered = {};
    cards.forEach(function (card) {
      var e = index[card.vocabId];
      if (!e) return;
      if (!lead[e.wordKey]) lead[e.wordKey] = card.vocabId;
      if (lead[e.wordKey] === card.vocabId) covered[twinKey(card, index)] = true;
    });
    return cards.filter(function (card) {
      var e = index[card.vocabId];
      if (!e || lead[e.wordKey] === card.vocabId) return true;
      var k = twinKey(card, index);
      if (covered[k]) return false;
      return (covered[k] = true);
    });
  }
  function sameSchedule(a, b) {
    return TWIN_FIELDS.every(function (f) { return (a[f] == null ? null : a[f]) === (b[f] == null ? null : b[f]); });
  }
  function copySchedule(from, to) {
    TWIN_FIELDS.forEach(function (f) { to[f] = from[f] == null ? null : from[f]; });
  }
  function reviewedAt(card) { return card.last_review ? new Date(card.last_review).getTime() : 0; }
  // Every active card's twins, by word and direction, two or more only.
  function twinGroups() {
    var cards = getCache().cards, index = vidx.getVocabIndex(), groups = {};
    Object.keys(cards).forEach(function (id) {
      var card = cards[id];
      if (!card.active) return;
      var k = twinKey(card, index);
      if (k) (groups[k] = groups[k] || []).push(card);
    });
    return Object.keys(groups).map(function (k) { return groups[k]; }).filter(function (g) { return g.length > 1; });
  }
  // A card just reviewed: its twins take its schedule. Returns the cards
  // changed. `keep`, if given, sees each twin before it changes (a rating's
  // Undo puts them back).
  function mirrorTwins(card, keep) {
    var index = vidx.getVocabIndex(), k = twinKey(card, index), cards = getCache().cards, out = [];
    if (!k) return out;
    Object.keys(cards).forEach(function (id) {
      var t = cards[id];
      if (t === card || !t.active || twinKey(t, index) !== k || sameSchedule(t, card)) return;
      if (keep) keep(t);
      copySchedule(card, t);
      out.push(t);
    });
    return out;
  }
  // Twins that drifted apart -- studied separately before they were linked,
  // a table added later (its copy new), a review from another device whose
  // twin update didn't land -- line up on the copy reviewed last. The very
  // first time, studied separately, they line up on the stronger copy
  // (higher stability), so a word I already know isn't sent back by a newer
  // copy that's still being learned. Every review stays in the log.
  // Returns the cards changed.
  function lineUpTwins() {
    var c = getCache(), first = !c.twinsLinedUp, out = [];
    twinGroups().forEach(function (group) {
      var lead = null;
      group.forEach(function (card) {
        if (!card.last_review || card.state === 0) return;
        if (!lead) { lead = card; return; }
        var a = first ? (card.stability || 0) - (lead.stability || 0) : reviewedAt(card) - reviewedAt(lead);
        var b = first ? reviewedAt(card) - reviewedAt(lead) : (card.stability || 0) - (lead.stability || 0);
        if (a > 0 || (a === 0 && b > 0)) lead = card;
      });
      if (!lead) return;
      group.forEach(function (card) {
        if (card === lead || sameSchedule(card, lead)) return;
        copySchedule(lead, card);
        out.push(card);
      });
    });
    c.twinsLinedUp = true;
    return out;
  }
  // Mastery, one rule everywhere (the tables' rows and rings, the
  // Dashboard, Stats, the journey). A word has up to three skills, each
  // tested by its own card: Meaning (Japanese -> English), English to romaji
  // (or kana) and Read (the bare kanji to its reading: a word's
  // jk-ro, a Kanji row's kc-ro). A skill is held when its card is in review
  // with a stability of three weeks or more -- FSRS: likely still recalled
  // after 21 days -- and has a proven recall (below). Known needs Meaning
  // and English to romaji held, whichever card types are switched on; a row raume can't
  // ask to say (a Kanji row, a row whose romaji is still kana) needs
  // Meaning alone. Read never counts towards Known. A word in two tables
  // holds a skill when either copy does.
  var MASTERED_DAYS = 21, DAY_MS = 86400000;
  // A proven recall: answered Hard, Good or Easy while the card was already
  // in review, a day or more (by the clock) after the answer before it, with
  // no Again since. A first answer, a learning or relearning step and a
  // same-day repeat never prove anything, so no first Easy masters a card,
  // whatever stability it was given. Worked out from the whole review
  // history (data-ops refreshProvenRecalls) and kept up to date as I review
  // (noteRecall); the cache's `proven` holds the card ids.
  function provenFromLogs(logs) {
    var byCard = {}, out = {};
    logs.forEach(function (l) { if (l && l.card && isFinite(l.ts)) (byCard[l.card] = byCard[l.card] || []).push(l); });
    Object.keys(byCard).forEach(function (id) {
      var prev = null, v;
      byCard[id].sort(function (a, b) { return a.ts - b.ts; }).forEach(function (l) {
        if (l.rating === 1) v = false;
        else if (l.rating >= 2 && l.rating <= 4 && l.state === 2 && prev !== null && l.ts - prev >= DAY_MS) v = true;
        prev = l.ts;
      });
      if (v !== undefined) out[id] = v;
    });
    return out;
  }
  function provenIds() { var c = getCache(); return (c && c.proven && c.proven.ids) || {}; }
  // One review, as it happens: `before` is the card's schedule before it.
  function noteRecall(c, cardId, before, rating, now) {
    if (!c.proven) c.proven = { at: 0, reps: -1, ids: {}, live: {} };
    var last = before && before.last_review ? Date.parse(before.last_review) : NaN;
    if (rating === 1) delete c.proven.ids[cardId];
    else if (before && before.state === 2 && now.getTime() - last >= DAY_MS) c.proven.ids[cardId] = true;
    c.proven.live[cardId] = Date.now();   // when, by this device's clock (data-ops reads around it)
    if (c.proven.reps >= 0) c.proven.reps++;   // this review is accounted for (data-ops provenStale)
  }
  function skillHeld(card, proven) {
    return !!(card && card.active && card.state === 2 && (card.stability || 0) >= MASTERED_DAYS && (proven || provenIds())[card.id]);
  }
  // Which card tests each skill of a row, or null where raume asks none.
  function skillDirections(entry) {
    return {
      meaning: "jp-en",
      say: entry.kanji || !entry.romajiUsable ? null : "en-ro",
      read: entry.kanji ? (entry.readingWords && entry.readingWords.length ? "kc-ro" : null) : (entry.readKanji && entry.readKanji.length ? "jk-ro" : null)
    };
  }
  // The skills held and asked, by word (wordKey), from the given cards --
  // every active card, dealt or not: switching a card type off or
  // un-marking a kanji only stops the dealing, never what's been learned.
  function wordSkills(cards) {
    var out = { meaning: {}, say: {}, read: {}, sayAsked: {}, readAsked: {} };
    if (!cards) return out;
    var index = vidx.getVocabIndex(), proven = provenIds();
    var list = Array.isArray(cards) ? cards : Object.keys(cards).map(function (k) { return cards[k]; });
    list.forEach(function (c) {
      var e = c && c.active && index[c.vocabId];
      if (!e || !skillHeld(c, proven)) return;
      var d = skillDirections(e);
      ["meaning", "say", "read"].forEach(function (k) { if (d[k] === c.direction) out[k][e.wordKey] = true; });
    });
    Object.keys(index).forEach(function (id) {
      var e = index[id], d = skillDirections(e);
      if (d.say) out.sayAsked[e.wordKey] = true;
      if (d.read) out.readAsked[e.wordKey] = true;
    });
    return out;
  }
  // Known by hand: a row I marked Known (its hold menu, a kanji's sheet --
  // RaumeStudy.knownKanji), by word. A mark is Known whatever the cards say
  // and adds nothing to Meaning, English to romaji or Read; while marked, a vocabulary
  // word's cards sit out (markedWordKeys), and un-marking hands them back.
  // A kanji's mark never makes a word written with it Known.
  function handKnown() {
    var kk = window.RaumeStudy.knownKanji, index = vidx.getVocabIndex(), out = {};
    if (!kk || !kk.markedIds) return out;
    kk.markedIds().forEach(function (id) { if (index[id]) out[index[id].wordKey] = true; });
    return out;
  }
  // Known: the vocab ids, as a set -- a word's copies in every table, studied
  // or not. `hand` (optional, an object) gets the ones Known only by a mark.
  function masteredVocab(cards, hand) {
    var out = {}, s = wordSkills(cards), marked = handKnown(), index = vidx.getVocabIndex();
    Object.keys(index).forEach(function (id) {
      var k = index[id].wordKey, earned = s.meaning[k] && (s.say[k] || !s.sayAsked[k]);
      if (!earned && !marked[k]) return;
      out[id] = true;
      if (!earned && hand) hand[id] = true;
    });
    return out;
  }
  var shuffle = window.RaumeStudy.shared.shuffle;
  // Spread a word's own cards apart: with 4 directions per word, a flat
  // shuffle still routinely lands "English meaning of X" right next to
  // "romaji of X". Deal the cards out in rounds by word instead -- one card
  // per word per round -- so a word's directions sit about a round apart.
  // Each round is reshuffled: dealing every round in the same word order
  // replayed the session's first stretch (A, B, C, … then A, B, C, … again)
  // and made it feel like the same few words every time. A word never
  // straddles two rounds back to back.
  function spaceByVocab(cards) {
    var groups = {}, order = [];
    cards.forEach(function (card) {
      if (!groups[card.vocabId]) { groups[card.vocabId] = []; order.push(card.vocabId); }
      groups[card.vocabId].push(card);
    });
    var out = [], last = null;
    while (order.length) {
      var round = shuffle(order.slice());
      if (round.length > 1 && round[0] === last) {
        var t = round[0]; round[0] = round[round.length - 1]; round[round.length - 1] = t;
      }
      round.forEach(function (id) { out.push(groups[id].shift()); last = id; });
      order = order.filter(function (id) { return groups[id].length; });
    }
    return out;
  }
  // A learning/relearning step is meant to come back in minutes -- making
  // someone sit out a 10-minute step before they can finish a session is
  // silly, so those count as "ready" a short way ahead of their due time
  // (Anki calls this the learn-ahead limit). A review card's interval is in
  // days, so it is ready all of the day it falls due, not only from the
  // hour of yesterday's review -- otherwise a card reviewed at 9pm isn't
  // back until 9pm, and a morning session can't clear what the Dashboard
  // counts as due today.
  var LEARN_AHEAD_MS = 20 * 60 * 1000;
  function endOfDay(now) {
    var d = store.studyDayStart(now); d.setDate(d.getDate() + 1);
    return new Date(d.getTime() - 1);
  }
  function isReady(card, now) {
    if (!card || card.state === 0) return false;
    var t = (now || new Date()).getTime(), due = new Date(card.due).getTime();
    if (card.state === 1 || card.state === 3) return due <= t + LEARN_AHEAD_MS;
    return due <= endOfDay(now).getTime();
  }
  // One direction of a word a day. Seeing 食べる -> "to eat" makes "to eat"
  // -> taberu a few minutes later an echo, not a recall: a retrieval at a
  // short lag strengthens memory less (Pyc & Rawson 2009), yet FSRS would
  // log it as a full success and stretch the interval. So once any
  // direction of a word has been reviewed today, its other review and new
  // cards wait until tomorrow, as Anki buries siblings; with none reviewed
  // yet, a session deals the word's most overdue direction only. A card on
  // a learning step is the same card mid-lesson and always comes back. On
  // a day of ordinary study a held card loses a day at most; after a break
  // the rule still holds, so a word's overdue directions come back one a
  // day, most overdue first (a long pile is a backlog, below).
  // By word, so one word in two tables is one word here too.
  function wordKeyOf(card, index) {
    var e = index[card.vocabId];
    return e ? e.wordKey : card.vocabId;
  }
  // The words I've already reviewed today (any direction, any device --
  // the account's log is merged into the day's tracker).
  function touchedToday(now, index) {
    var day = todayDay(now), cards = getCache().cards, out = {};
    day.fresh.concat(day.reviewed).forEach(function (id) { if (cards[id]) out[wordKeyOf(cards[id], index)] = true; });
    return out;
  }
  function overdueDays(card, now) {
    var start = store.studyDayStart(now), due = store.studyDayStart(card.due);
    return Math.round((start - due) / 86400000);
  }
  function holdSiblings(ready, now, index) {
    var touched = touchedToday(now, index), out = [], best = {};
    var heldBack = function (card) { return card.state === 2; };
    ready.forEach(function (card) {
      if (heldBack(card)) return;
      out.push(card);
      touched[wordKeyOf(card, index)] = true;
    });
    ready.forEach(function (card) {
      var wk = wordKeyOf(card, index);
      if (!heldBack(card) || touched[wk]) return;
      if (!best[wk] || new Date(card.due) < new Date(best[wk].due)) best[wk] = card;
    });
    Object.keys(best).forEach(function (wk) { out.push(best[wk]); });
    return out;
  }
  function readyIn(cards, now) {
    return holdSiblings(cards.filter(function (card) { return isReady(card, now); }), now, vidx.getVocabIndex());
  }
  // A backlog: a review card two or more study days overdue. Ordinary
  // study never leaves one (a sibling held for a day is one day late), so
  // it only comes from days away. While there is one, Study deals rounds
  // of BACKLOG_ROUND cards -- the learning steps and the reviews least
  // likely to be remembered, mixed -- and new words wait until it's gone. In
  // simulations of a long break, least-likely-first forgot fewer of the
  // pile's cards than most-likely-first and cost nothing later; holding new
  // words is what lets the pile shrink at all, as they bring most of the
  // next weeks' reviews. FSRS itself is untouched: a late review is
  // scheduled by its real elapsed time, as always.
  // 100 is a first fixed size, not a best one: well above an ordinary
  // day's ~70 reviews, so one round a day clears a pile, and about a
  // quarter of an hour at my pace. Revisit it if ordinary days grow well
  // past that.
  var BACKLOG_OVERDUE_DAYS = 2, BACKLOG_ROUND = 100;
  function backlogIn(ready, now) {
    return ready.some(function (card) { return card.state === 2 && overdueDays(card, now) >= BACKLOG_OVERDUE_DAYS; });
  }
  // Over every ready card, held siblings too: one waiting for tomorrow is
  // still part of the pile.
  function inBacklog(now) {
    now = now || new Date();
    return backlogIn(scopedCards().filter(function (card) { return isReady(card, now); }), now);
  }
  // readyIn, plus whether those cards are a backlog.
  function readyAndBacklog(cards, now) {
    var all = cards.filter(function (card) { return isReady(card, now); });
    return { ready: holdSiblings(all, now, vidx.getVocabIndex()), backlog: backlogIn(all, now) };
  }
  // The ready cards a session deals: all of them, or in a backlog the next
  // round. Being least likely remembered decides which cards are in the
  // round, never their order: sorting by it dealt the weakest first, so every
  // session opened on the same words in the same sequence. The round is
  // shuffled instead.
  function roundOf(ready, now) {
    var scheduler = getScheduler(getCache().settings), r = {};
    var steps = ready.filter(function (card) { return card.state !== 2; });
    var reviews = ready.filter(function (card) { return card.state === 2; });
    reviews.forEach(function (card) { r[card.id] = retrievabilityOf(scheduler, card, now); });
    reviews.sort(function (a, b) { return (r[a.id] || 0) - (r[b.id] || 0) || new Date(a.due) - new Date(b.due); });
    return spaceByVocab(shuffle(steps.concat(reviews.slice(0, Math.max(0, BACKLOG_ROUND - steps.length)))));
  }
  function readyToStudy(now) {
    now = now || new Date();
    var rb = readyAndBacklog(scopedCards(), now);
    return rb.backlog ? roundOf(rb.ready, now) : rb.ready;
  }
  // The words with a card ready now that the Dashboard's tables leave out:
  // due, or part-way through learning. By word, so one the tables hold
  // through another copy isn't outside them, and one I've already reviewed
  // today is done for the day. Only a count: Continue never deals these.
  function readyOutside(now) {
    now = now || new Date();
    if (!studyScope().length) return 0;
    var index = vidx.getVocabIndex(), skip = touchedToday(now, index), out = {};
    scopedCards().forEach(function (card) { skip[wordKeyOf(card, index)] = true; });
    studyableCards().forEach(function (card) {
      var wk = wordKeyOf(card, index);
      if (!skip[wk] && isReady(card, now)) out[wk] = true;
    });
    return Object.keys(out).length;
  }
  // A card still on a learning step after its rating (Again, or Hard on a new
  // card) comes back later in the same session, as the step intends, rather
  // than waiting for the next one: REQUEUE_MIN to REQUEUE_MAX cards on, at
  // random (near the end, in a short queue), so it's recalled after other
  // words rather than echoed back. The range is wide, and a card never lands
  // beside the neighbour it just had, so missed words don't come round in the
  // order they were missed, each giving away the next.
  // The session's last card has nothing to wait behind: asked again at
  // once, it's only an echo of the answer just seen, so it waits for the
  // next session instead (ready there, its step still minutes away).
  var REQUEUE_MIN = 7, REQUEUE_MAX = 25;
  function backInSession(card, now) {
    return !!card && (card.state === 1 || card.state === 3) && isReady(card, now);
  }
  function requeueMissed(queue, index, item) {
    var left = queue.length - index - 1;
    if (left <= 0) return false;
    var before = queue[index - 1], after = queue[index + 1], first = index + 1, slots = [];
    for (var n = Math.min(REQUEUE_MIN, Math.ceil(left * 0.6)); n <= Math.min(REQUEUE_MAX, left); n++) slots.push(first + n);
    var apart = slots.filter(function (at) { return queue[at - 1] !== before && queue[at] !== after; });
    if (apart.length) slots = apart;
    queue.splice(slots[Math.floor(Math.random() * slots.length)], 0, item);
    return true;
  }
  // New cards introduced today, across every session -- not just the one
  // being built right now. Without this, "New cards a day" only capped a
  // single queue build: study three short sessions in a day instead of one
  // and I'd get three times the configured new-card allowance. Same
  // {date, count} tracker as the Kana trainer (js/flashcards/kana.js
  // todayNew/bumpNew), reset the first time a new day sees a bump.
  // It also keeps which cards were introduced (`fresh`) and which were
  // reviewed (`reviewed`, cards already past new) today, by id -- the
  // Dashboard's Today's practice counts off them.
  function todayNewCount(now) {
    var day = getCache().day;
    return day && day.date === localDateStr(now) ? day.count : 0;
  }
  function today(now) {
    var c = getCache(), date = localDateStr(now);
    if (!c.day || c.day.date !== date) c.day = { date: date, count: 0, fresh: [], reviewed: [] };
    return c.day;
  }
  function bumpNewToday(now, cardId) {
    var day = today(now);
    day.count++;
    if (cardId && day.fresh.indexOf(cardId) === -1) day.fresh.push(cardId);
  }
  function markReviewedToday(now, cardId) {
    var day = today(now);
    if (day.fresh.indexOf(cardId) === -1 && day.reviewed.indexOf(cardId) === -1) day.reviewed.push(cardId);
  }
  // Whether a card is in today's lists, and taking it out again: a
  // rating's Undo leaves today as it was before the rating.
  function todayMarks(now, cardId) {
    var day = todayDay(now);
    return { fresh: day.fresh.indexOf(cardId) !== -1, reviewed: day.reviewed.indexOf(cardId) !== -1 };
  }
  function unmarkToday(now, cardId, before, wasNew) {
    var day = getCache().day;
    if (!day || day.date !== localDateStr(now)) return;
    if (wasNew && day.count > 0) day.count--;
    if (!before.fresh) day.fresh = day.fresh.filter(function (id) { return id !== cardId; });
    if (!before.reviewed) day.reviewed = day.reviewed.filter(function (id) { return id !== cardId; });
  }
  // Today's tracker is kept per device; signed in, the account's own review
  // log says what every device studied today. Folded in (union) so two
  // devices share one daily new-card allowance and one Today's practice.
  function mergeToday(now, freshIds, reviewedIds) {
    var day = today(now);
    freshIds.forEach(function (id) { if (day.fresh.indexOf(id) === -1) day.fresh.push(id); });
    reviewedIds.forEach(function (id) {
      if (day.fresh.indexOf(id) === -1 && day.reviewed.indexOf(id) === -1) day.reviewed.push(id);
    });
    day.reviewed = day.reviewed.filter(function (id) { return day.fresh.indexOf(id) === -1; });
    day.count = Math.max(day.count, day.fresh.length);
  }
  // Today's tracker, read-only: an empty one before anything's studied.
  function todayDay(now) {
    var day = getCache().day;
    return day && day.date === localDateStr(now) ? day : { date: localDateStr(now), count: 0, fresh: [], reviewed: [] };
  }
  // What's studied in a session is: every card that's ready (readyToStudy)
  // plus whatever's left of that day's allowance of brand-new cards. These
  // used to be kept in strict learning -> review -> new order, which meant
  // the same due cards led every single session -- it never *felt* random
  // even though each bucket was shuffled. Now the whole lot is pooled and
  // shuffled together, so the order is genuinely different every day
  // regardless of what's due or what was just added. It's still spaced by
  // word afterwards (so the same word's other directions never land back
  // to back).
  // A new word is met Japanese -> English first: recognising it comes before
  // producing it. A word's new cards join one a day, in DIRECTIONS order
  // (Japanese -> English unless that's switched off), and never on a day
  // the word is already reviewed or has a card ready (holdSiblings above).
  // `ready`: readyIn(cards, now), when the caller has it already.
  function introducible(cards, now, ready) {
    now = now || new Date();
    var index = vidx.getVocabIndex(), order = store.DIRECTIONS;
    var busy = touchedToday(now, index), first = {};
    (ready || readyIn(cards, now)).forEach(function (card) { busy[wordKeyOf(card, index)] = true; });
    cards.forEach(function (card) {
      if (card.state !== 0) return;
      var wk = wordKeyOf(card, index);
      if (busy[wk]) return;
      if (!first[wk] || order.indexOf(card.direction) < order.indexOf(first[wk].direction)) first[wk] = card;
    });
    return Object.keys(first).map(function (wk) { return first[wk]; });
  }
  // Which new cards come first: the class lessons I'm studying, lesson by
  // lesson, then N5, then N4, then the rest -- what a class teaches first,
  // then what the next exam asks. A lesson counts only while the Dashboard's
  // tables pick it (a lesson, or its whole class table); with none picked a
  // class word is just its level, never ahead for good. A word ranks by its
  // earliest picked lesson, in whichever table its card sits (by wordKey).
  // Inside a step the order is shuffled once a study day (a hash of the day
  // and the card), so it changes daily but the Dashboard and Study pick the
  // same words.
  function lessonRanks(index, scope) {
    var picked = {}, out = {};
    scope.forEach(function (id) {
      var ls = scopeLesson(id);
      if (ls) (picked[ls.table] = picked[ls.table] || {})[Number(ls.n)] = true;
      else if (scopeLevel(id) == null) picked[id] = true;   // a whole table: all its lessons
    });
    (window.RaumeStudy.data.vocabularyTables || []).forEach(function (t) {
      var on = picked[String(t.id)];
      if (!on) return;
      (t.rows || []).forEach(function (r) {
        var e = r.lessons && index[r.id];
        if (!e) return;
        r.lessons.map(Number).forEach(function (n) {
          if ((on === true || on[n]) && !(out[e.wordKey] <= n)) out[e.wordKey] = n;
        });
      });
    });
    return out;
  }
  function dayHash(text) {
    var h = 2166136261;
    for (var i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function newInOrder(cards, now) {
    var index = vidx.getVocabIndex(), lessons = lessonRanks(index, studyScope()), day = localDateStr(now || new Date());
    var rank = function (card) {
      var e = index[card.vocabId] || {}, n = lessons[e.wordKey];
      if (n != null) return n;
      return e.jlpt === 5 ? 1e6 : e.jlpt === 4 ? 1e6 + 1 : 1e6 + 2;
    };
    return cards.map(function (card) { return { card: card, rank: rank(card), mix: dayHash(day + "|" + card.id) }; })
      .sort(function (a, b) { return a.rank - b.rank || a.mix - b.mix; })
      .map(function (x) { return x.card; });
  }
  // How many new cards could be introduced right now (see introducible) --
  // what the Dashboard counts, so its numbers match what Study now holds.
  function introducibleCount(now) { return introducible(scopedCards(), now).length; }
  // In a backlog: the next round, as readyToStudy deals it, and no new
  // cards; Keep going at its end builds the round after.
  function buildQueue(now) {
    now = now || new Date();
    var c = getCache(), cards = scopedCards(), rb = readyAndBacklog(cards, now), ready = rb.ready;
    if (rb.backlog) return roundOf(ready, now).map(function (card) { return card.id; });
    var allowance = Math.max(0, c.settings.queue_new_cards_per_day - todayNewCount(now));
    var fresh = newInOrder(introducible(cards, now, ready), now).slice(0, allowance);
    return spaceByVocab(shuffle(ready.concat(fresh)))
      .map(function (card) { return card.id; });
  }
  // A round of chosen words (a table's Study, a word from Missed today):
  // the same rules as a session -- their ready cards and each word's next
  // new direction, never all its directions at once -- without the daily
  // new-card cap, since I picked these words. With nothing ready or new, a
  // practice round, one card a word: its weakest studied card (the one due
  // first), or its first new direction when none is studied yet.
  function queueForWords(vocabIds, now) {
    now = now || new Date();
    var want = {}, index = vidx.getVocabIndex(), order = store.DIRECTIONS;
    vocabIds.forEach(function (id) { want[id] = true; });
    var cards = onePerWord(studyableCards().filter(function (card) { return want[card.vocabId]; }));
    var ready = readyIn(cards, now), pick = ready.concat(introducible(cards, now, ready));
    if (!pick.length) {
      var best = {};
      var better = function (a, b) {
        if ((a.state === 0) !== (b.state === 0)) return b.state === 0;
        return a.state === 0 ? order.indexOf(a.direction) < order.indexOf(b.direction) : new Date(a.due) < new Date(b.due);
      };
      cards.forEach(function (card) {
        var wk = wordKeyOf(card, index);
        if (!best[wk] || better(card, best[wk])) best[wk] = card;
      });
      pick = Object.keys(best).map(function (wk) { return best[wk]; });
    }
    return spaceByVocab(shuffle(pick)).map(function (card) { return card.id; });
  }
  function computeStats(now) {
    var cards = onePerWord(studyableCards());
    var newCount = 0, learningCount = 0, reviewCount = 0, dueCount = 0;
    var retSum = 0, retN = 0;
    var scheduler = getScheduler(getCache().settings);
    cards.forEach(function (card) {
      if (card.state === 0) newCount++;
      else if (card.state === 1 || card.state === 3) learningCount++;
      else reviewCount++;
      if (isReady(card, now)) dueCount++;
      var r = retrievabilityOf(scheduler, card, now);
      if (r != null) { retSum += r; retN++; }
    });
    var reviewsCompleted = 0;
    // Reviews completed is a lifetime count derived from each card's own
    // `reps` (ts-fsrs increments it once per review) rather than a separate
    // counter -- one less piece of state that could drift out of sync.
    Object.keys(getCache().cards).forEach(function (id) { reviewsCompleted += getCache().cards[id].reps || 0; });
    return {
      total: cards.length, newCount: newCount, learningCount: learningCount, reviewCount: reviewCount,
      dueCount: dueCount, reviewsCompleted: reviewsCompleted,
      // Below a handful of reviewed cards the average is almost pure noise
      // (one card at 100% reads as "100% retention"), so hold it back until
      // there's enough to mean something.
      estimatedRetention: retN >= 5 ? retSum / retN : null
    };
  }

  return {
    getScheduler: getScheduler, wordScheduler: wordScheduler, fitFirstStabilities: fitFirstStabilities, cleanFirstStabilities: cleanFirstStabilities, FIT_MIN_CARDS: FIT_MIN_CARDS, DEFAULT_W: DEFAULT_W, previewRatings: previewRatings, applyRating: applyRating,
    fsrsRowFields: fsrsRowFields,
    studyableCards: studyableCards, onePerWord: onePerWord,
    hiddenWordKeys: hiddenWordKeys, markedWordKeys: markedWordKeys, studyTables: studyTables, studyLevels: studyLevels, scopeLevel: scopeLevel, scopeLesson: scopeLesson, studyLessons: studyLessons, studyScope: studyScope, scopeTest: scopeTest, scopedCards: scopedCards, countedCards: countedCards,
    masteredVocab: masteredVocab, wordSkills: wordSkills, skillDirections: skillDirections, provenFromLogs: provenFromLogs, noteRecall: noteRecall, introducible: introducible, newInOrder: newInOrder,
    mirrorTwins: mirrorTwins, lineUpTwins: lineUpTwins,
    shuffle: shuffle, spaceByVocab: spaceByVocab,
    isReady: isReady, requeueMissed: requeueMissed, backInSession: backInSession, testsRecall: testsRecall, logTestsRecall: logTestsRecall, MASTERED_DAYS: MASTERED_DAYS,
    readyToStudy: readyToStudy, readyOutside: readyOutside, inBacklog: inBacklog, BACKLOG_ROUND: BACKLOG_ROUND, buildQueue: buildQueue, queueForWords: queueForWords, introducibleCount: introducibleCount, computeStats: computeStats,
    todayNewCount: todayNewCount, bumpNewToday: bumpNewToday, markReviewedToday: markReviewedToday, todayDay: todayDay, todayMarks: todayMarks, unmarkToday: unmarkToday,
    mergeToday: mergeToday
  };
})();
