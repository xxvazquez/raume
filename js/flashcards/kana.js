// Flashcards -- the Kana tab (RaumeStudy.flashcards.kana).
//
// A hiragana / katakana reading trainer that sits alongside the vocabulary
// flashcards: pick which kana groups to drill (gojuon, dakuten, combos, per
// script -- see kana-data.js), then review them one at a time by typing the
// answer. Every kana + direction is its own FSRS-6 card, scheduled with the
// same vendored scheduler the vocabulary cards use.
//
// Storage mirrors the vocab flashcards: guest mode keeps its record in one
// local key; signed in, Supabase (kana_cards / kana_review_logs) is
// authoritative and the local cache is a read-through copy plus an offline
// review outbox. The cache itself lives in store.js (getKanaCache); the
// remote/sync plumbing in data-ops.js. This file is the Kana tab's UI and
// review flow.
//
// Directions: kana -> type the romaji, and romaji -> type the kana. Both are
// typed and graded the same way; which directions are in the queue is a
// per-tab toggle on the group picker, and both are on by default.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.flashcards = window.RaumeStudy.flashcards || {};
window.RaumeStudy.flashcards.kana = (function () {
  "use strict";

  var S = window.RaumeStudy.flashcards;
  var kanaData = S.kanaData;
  var sched = S.scheduling;
  var store = S.store;
  var dataOps = S.dataOps;
  var esc = window.RaumeStudy.shared.escapeHtml;

  var getScheduler = sched.getScheduler, previewRatings = sched.previewRatings;
  var applyRating = sched.applyRating, shuffle = sched.shuffle;
  var RATING_NAMES = store.RATING_NAMES, localDateStr = store.studyDateStr, uuid = store.uuid;

  // FSRS knobs live in the kana cache's `fsrs` blob -- tuned in the Settings
  // tab, synced via the kana_fsrs column, independent of the vocab cards'
  // knobs. fsrs() hands the shared scheduler wrapper the object it wants;
  // newPerDay() is the daily new-card cap.
  function fsrs() { return load().fsrs || store.defaultKanaFsrs(); }
  function newPerDay() { return fsrs().new_per_day; }
  // One direction: see the kana, type its romaji. (Romaji -> kana was
  // dropped -- typing kana needs a kana keyboard, and reading romaji back
  // isn't recall. Its old |r2k cards stay in storage, just never dealt.)
  var DIR = "k2r";

  // Reading speed. A kana I recognise on sight is learned; one I have to
  // work out is still being learned, even when the answer comes out right.
  // So the time from the kana appearing to Check picks which rating Return
  // takes: fast is Easy, steady is Good, slow is Hard (wrong is always
  // Again), and every button stays one tap away. The marks are a teacher's:
  // about a second to see the kana plus typing time per romaji letter (a
  // phone keyboard included), so きゃ and きって get longer than あ. A card left
  // in the background, or open past MAX_MS, has no time and stays on Good.
  var FAST_S = 1.2, FAST_PER_LETTER = 0.3, SLOW_S = 3, SLOW_PER_LETTER = 0.6, MAX_MS = 30000;
  function speedRating(item, ms) {
    var n = item.romaji.length, s = ms / 1000;
    if (s <= FAST_S + FAST_PER_LETTER * n) return "Easy";
    return s <= SLOW_S + SLOW_PER_LETTER * n ? "Good" : "Hard";
  }
  function median(list) {
    var a = list.slice().sort(function (x, y) { return x - y; }), m = a.length >> 1;
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }
  function secondsLabel(ms) { return (ms / 1000).toFixed(1) + " s"; }

  // -----------------------------------------------------------------------
  // Store access -- the cache lives in store.js (guest vs signed-in keys,
  // validation, the same-pageview in-memory fallback). load() hands back the
  // live object; mutate it in place then save().
  // -----------------------------------------------------------------------
  function load() { return store.getKanaCache(); }
  function save() { store.saveKanaCache(); }
  function signedIn() { return !!(dataOps && dataOps.currentUser && dataOps.currentUser()); }
  // Push the group picker state up so it follows the account
  // (best-effort, exactly like the vocabulary table icons).
  function pushPrefs() {
    if (!signedIn()) return;
    dataOps.saveKanaPrefsRemote({ groups: load().groups.slice() }).catch(function () {});
  }

  function cardKey(item, dir) { return item.id + "|" + dir; }
  function newCard(now) {
    return {
      state: 0, due: now.toISOString(), stability: 0, difficulty: 0,
      scheduled_days: 0, reps: 0, lapses: 0, learning_steps: 0, last_review: null
    };
  }
  function kanaStudiedToday(now) {
    var cards = load().cards, today = localDateStr(now);
    return Object.keys(cards).some(function (k) { return cards[k].last_review && localDateStr(new Date(cards[k].last_review)) === today; });
  }
  function todayNew(s, now) {
    return s.day && s.day.date === localDateStr(now) ? s.day.count : 0;
  }
  function thisDay(s, now) {
    var today = localDateStr(now);
    if (!s.day || s.day.date !== today) s.day = { date: today, count: 0, extra: 0 };
    return s.day;
  }
  function bumpNew(s, now) { thisDay(s, now).count++; }
  // Pairs (kana-data PAIRS_*) are an exercise of their own with their own
  // pace: PAIR_NEW_PER_DAY new pair cards a study day, never out of New kana
  // a day and never more through Learn more -- a few contrasts a day, as a
  // teacher drills them. Counted from the cards themselves, so two windows,
  // a reload and another device all see the same day: a card met here
  // carries `introduced`, one from the account its row's `created_at`.
  var PAIR_NEW_PER_DAY = 5;
  function pairsMetToday(s, now) {
    var today = localDateStr(now);
    return Object.keys(s.cards).filter(function (k) {
      var c = s.cards[k], t = /^pair-/.test(k) && (c.introduced || c.created_at);
      return !!t && localDateStr(new Date(t)) === today;
    }).length;
  }
  function pairAllowance(s, now) { return Math.max(0, PAIR_NEW_PER_DAY - pairsMetToday(s, now)); }
  // Learn more: past the day's new kana, a tap adds LEARN_MORE new ones to
  // today's allowance, today only -- a row of the chart's worth, as a
  // teacher adds one. The setting stays the everyday pace.
  var LEARN_MORE = 5;
  function todayExtra(s, now) { return s.day && s.day.date === localDateStr(now) ? s.day.extra || 0 : 0; }
  function allowance(s, now) { return Math.max(0, newPerDay() + todayExtra(s, now) - todayNew(s, now)); }
  // Nothing left today, yet kana in my groups not started.
  function canLearnMore(now) {
    var s = load();
    return !buildQueue(now).length && studyUnits().some(function (u) { return !u.item.pair && !s.cards[cardKey(u.item, u.dir)]; });
  }
  function learnMore() {
    var now = new Date(), s = load(), d = thisDay(s, now);
    d.extra = Math.max(d.extra || 0, d.count - newPerDay()) + LEARN_MORE;
    save();
    startSession();
  }
  function learnMoreHtml(id) {
    return '<button type="button" class="fc-btn fc-btn-primary fc-btn-block fc-home-go" id="' + id + '">Learn ' + LEARN_MORE + " more</button>";
  }

  // -----------------------------------------------------------------------
  // Groups + queue
  // -----------------------------------------------------------------------
  function selectedGroupIds() { return load().groups.slice(); }
  function setGroup(id, on) {
    if (!kanaData.isGroupId(id)) return;
    var s = load();
    var i = s.groups.indexOf(id);
    if (on && i === -1) s.groups.push(id);
    else if (!on && i !== -1) s.groups.splice(i, 1);
    else return;
    save();
    pushPrefs();
  }
  function selectedItems() { return kanaData.itemsFor(selectedGroupIds()); }

  // Every selected kana -- the unit the queue and the progress line count.
  // `dir` rides along so each card is keyed <itemId>|k2r, as it always was.
  // A kana marked Known by hand (a tap in the chart) sits out, kept as it
  // was, until the mark comes off -- as a marked word does.
  function studyUnits() {
    return selectedItems().filter(function (it) { return !markedKnown(it); }).map(function (it) { return { item: it, dir: DIR }; });
  }
  function markedKnown(it) { var kk = window.RaumeStudy.knownKanji; return !!(kk && kk.isKnown(it.id)); }

  // Ready by the vocab queue's rule: learning steps a short way ahead,
  // reviews all of the day they fall due.
  function dueState(card, now) { return sched.isReady(card, now); }
  // Deal units out round-robin by kana, so an item's two directions never land
  // back to back (the vocab queue's spaceByVocab, scoped to one kana).
  function spaceByItem(units) {
    var groups = {}, order = [];
    units.forEach(function (u) {
      if (!groups[u.item.id]) { groups[u.item.id] = []; order.push(u.item.id); }
      groups[u.item.id].push(u);
    });
    var out = [], dealt = true;
    while (dealt) {
      dealt = false;
      for (var i = 0; i < order.length; i++) {
        if (groups[order[i]].length) { out.push(groups[order[i]].shift()); dealt = true; }
      }
    }
    return out;
  }
  // The queue: every selected unit whose card is due (learning steps count a
  // short way ahead, like the vocab queue), plus that day's remaining new
  // allowance, shuffled together then spaced by kana. A pair's two cards
  // ask the same contrast, so one of them a session, and not the one whose
  // twin was answered today unless it's in its learning steps (the word
  // cards' one direction a day, scheduling holdSiblings); new pair cards
  // come from their own allowance.
  function buildQueue(now) {
    var s = load(), units = studyUnits();
    var due = [], unseen = [], unseenPairs = [], taken = {}, today = localDateStr(now);
    units.forEach(function (u) {
      var c = s.cards[cardKey(u.item, u.dir)];
      if (!c) (u.item.pair ? unseenPairs : unseen).push(u);
      else if (dueState(c, now)) due.push(u);
    });
    var learning = function (u) { var c = s.cards[cardKey(u.item, u.dir)]; return !!c && (c.state === 1 || c.state === 3); };
    var twinToday = function (u) {
      var t = s.cards[u.item.twinId + "|" + u.dir];
      return !!(t && t.last_review && localDateStr(new Date(t.last_review)) === today);
    };
    var onePerPair = function (u) {
      if (!u.item.pair) return true;
      if (taken[u.item.pair] || (!learning(u) && twinToday(u))) return false;
      return (taken[u.item.pair] = true);
    };
    due = shuffle(due);
    due = due.filter(function (u) { return u.item.pair && learning(u); }).concat(due.filter(function (u) { return !(u.item.pair && learning(u)); }))
      .filter(onePerPair);
    var freshPairs = shuffle(unseenPairs).filter(onePerPair).slice(0, pairAllowance(s, now));
    return spaceByItem(shuffle(due.concat(shuffle(unseen).slice(0, allowance(s, now)), freshPairs)));
  }
  // For the overview summary line.
  function progress(now) {
    var s = load(), units = studyUnits();
    var started = 0, dueNow = 0;
    units.forEach(function (u) {
      var c = s.cards[cardKey(u.item, u.dir)];
      if (!c) return;
      started++;
      if (dueState(c, now)) dueNow++;
    });
    return { total: units.length, started: started, due: dueNow, unseen: units.length - started };
  }

  // -----------------------------------------------------------------------
  // Review session
  // -----------------------------------------------------------------------
  var session = null;
  function rerender() { S.render(); }
  function clearSession() { session = null; }


  function startSession() {
    // A pair card listens only with both words' recordings: know which
    // there are before the first one shows.
    var speech = window.RaumeStudy.shared.speech;
    if (speech.hasClip("あ") === null && selectedGroupIds().some(function (g) { return /^pair-/.test(g); })) {
      speech.audioReady().then(startSession);
      return;
    }
    var queue = buildQueue(new Date());
    // A pair card's two recordings, fetched now so it still plays offline
    // (speech.prefetch; nothing waits on it).
    var clips = [];
    queue.forEach(function (u) { if (u.item && u.item.pair) clips.push(u.item.spoken, u.item.twin.spoken); });
    if (clips.length) speech.prefetch(clips);
    session = { queue: queue, index: 0, checked: false, correct: null, userAnswer: "", preview: null, reviewedCount: 0, correctCount: 0, seen: {}, words: [], missed: {}, done: false, startedAt: Date.now(), times: [] };
    rerender();
  }
  function endSession() {
    if (!session) return;
    if (!session.reviewedCount) { session = null; rerender(); return; }
    session.done = true;
    rerender();
  }

  // A reading trainer's own answer check. The vocabulary cards deliberately
  // let vowel length slide ("koohii" == "kōhī"), but here typing "ii" for い
  // has to be wrong -- a short vowel is not a long vowel. So instead of
  // collapsing long vowels we canonicalise their *length*: a macron expands
  // to its doubled vowel (ō -> "oo"), and a kana long o written おう (which
  // the reading layer romanises as "ou") counts the same as "oo" / "ō".
  // "o" and "oo" stay distinct. The si/ti/sya-style alternates in
  // kana-data.js are orthography, not vowels, and pass straight through.
  function normalizeKana(v) {
    return window.RaumeStudy.kanaRomaji.foldWidth(v).trim().toLowerCase()
      .replace(/[āâ]/g, "aa").replace(/[īî]/g, "ii").replace(/[ūû]/g, "uu")
      .replace(/[ēê]/g, "ee").replace(/[ōô]/g, "oo")
      .replace(/ou/g, "oo");
  }
  // A sokuon word is spelt out like a word card's answer, so it takes the
  // same keyboard spellings (zassi, tyotto, macchi) -- foldRomaji, keeping
  // vowel length.
  function checkKana(item, input) {
    var n = normalizeKana(input);
    if (item.answers.some(function (a) { return normalizeKana(a) === n; })) return true;
    var fold = window.RaumeStudy.kanaRomaji.foldRomaji;
    return !!item.word && item.answers.some(function (a) { return fold(a, true) === fold(String(input == null ? "" : input).trim(), true); });
  }

  // What I typed, read back as kana in the prompt's script (ru -> る, or ル
  // on a katakana card); "" unless it spells only kana and isn't the prompt.
  function typedKana(typed, item) {
    var kr = window.RaumeStudy.kanaRomaji;
    var k = kr.toKana(kr.foldWidth(String(typed || "")).trim().toLowerCase(), true);
    if (!k || !Array.prototype.every.call(k, kr.isKana)) return "";
    if (item.script === "katakana") k = window.RaumeStudy.shared.toKatakana(k);
    return k === item.kana ? "" : k;
  }

  // Grade what was typed and move to the checked state. Both directions have a
  // text answer now; only the grader and the prompt differ.
  function submitCheck() {
    if (!session || session.checked) return;
    var unit = session.queue[session.index];
    if (!unit) return;
    var input = document.getElementById("fcKanaInput");
    if (!input) return;
    session.userAnswer = input.value;
    session.correct = checkKana(unit.item, input.value);
    session.checked = true;
    var ms = session.shownAt != null && !session.timeVoid ? Date.now() - session.shownAt : null;
    session.answerMs = ms != null && ms <= MAX_MS ? ms : null;
    session.pick = !session.correct ? "Again" : session.answerMs != null ? speedRating(unit.item, session.answerMs) : "Good";
    var base = load().cards[cardKey(unit.item, unit.dir)] || newCard(new Date());
    session.preview = previewRatings(getScheduler(fsrs()), base, new Date());
    // Update in place so the answer field keeps focus (a phone keyboard stays
    // open); full render only if the shell is gone.
    if (!syncReviewCard()) rerender();
  }

  // Settings › Time per kana ran out: the same reveal as a miss, Again
  // picked, as a word card does (dashboard.js timeUp).
  function timeUp() {
    if (!session || session.checked || !currentUnit()) return;
    var unit = session.queue[session.index];
    var input = document.getElementById("fcKanaInput");
    session.userAnswer = input ? input.value : "";
    session.correct = false;
    session.timedOut = true;
    session.checked = true;
    session.answerMs = null;
    session.pick = "Again";
    var base = load().cards[cardKey(unit.item, unit.dir)] || newCard(new Date());
    session.preview = previewRatings(getScheduler(fsrs()), base, new Date());
    if (!syncReviewCard()) rerender();
  }

  // A pair card: tap the word I heard -- or, without both recordings, the
  // word the English names. Right takes Good, a miss Again: with two to
  // choose from, a quick tap is no proof of reading speed.
  function pairListens(item) {
    var sp = window.RaumeStudy.shared.speech;
    return sp.hasClip(item.spoken) === true && sp.hasClip(item.twin.spoken) === true;
  }
  function choosePair(kana) {
    var unit = currentUnit();
    if (!session || session.checked || !unit || !unit.item.pair) return;
    session.choice = session.userAnswer = kana;
    session.correct = kana === unit.item.kana;
    session.checked = true;
    session.answerMs = null;
    session.pick = session.correct ? "Good" : "Again";
    var base = load().cards[cardKey(unit.item, unit.dir)] || newCard(new Date());
    session.preview = previewRatings(getScheduler(fsrs()), base, new Date());
    if (!syncReviewCard()) rerender();
  }
  function playPair(spoken) {
    window.RaumeStudy.shared.speech.speak(spoken, function () {
      var hint = document.querySelector("#fcPanelKana .fc-listen-prompt .fc-ls-hint");
      if (hint) hint.textContent = "Couldn’t play it · tap to try again";
    });
  }

  // Rating commits the review and moves straight on -- no separate "next"
  // step, same as the vocabulary review flow. `ratingKey` is the lowercase
  // data-rating ("again" … "easy").
  function rate(ratingKey) {
    if (!session || !session.checked) return;
    var ratingName = ratingKey.charAt(0).toUpperCase() + ratingKey.slice(1);
    if (RATING_NAMES.indexOf(ratingName) === -1) return;
    var unit = session.queue[session.index];
    if (!unit) return;
    var now = new Date();
    var s = load();
    var key = cardKey(unit.item, unit.dir);
    var prev = s.cards[key];
    var base = prev || newCard(now);
    var res = applyRating(getScheduler(fsrs()), base, now, ratingName);
    var card = res.card;
    if (prev && prev.id) card.id = prev.id; // keep the server row id across reviews
    // A proven recall, or an Again that ends one -- the word cards' rule
    // (scheduling noteRecall), keyed by the kana and direction.
    sched.noteRecall(s, key, prev ? sched.fsrsRowFields(prev) : null, RATING_NAMES.indexOf(ratingName) + 1, now);
    s.cards[key] = card;
    // When a pair card was met stays with it through every review.
    if (unit.item.pair) {
      if (!prev) card.introduced = now.toISOString();
      else if (prev.introduced) card.introduced = prev.introduced;
      if (prev && prev.created_at) card.created_at = prev.created_at;
    }
    if (!prev && !unit.item.pair) bumpNew(s, now);
    // A right answer's time joins the kana's last three (the Dashboard's
    // reading speed), whichever rating I took.
    if (session.correct === true && session.answerMs != null && !unit.item.pair) {
      s.times = s.times || {};
      s.times[unit.item.id] = (s.times[unit.item.id] || []).concat(Math.round(session.answerMs)).slice(-3);
      session.times.push(session.answerMs);
    }
    // Signed in: queue the review for Supabase (guest mode keeps no outbox --
    // its local cache is the record). Same offline-safe pattern as the vocab
    // cards: apply locally now, sync when we can.
    if (signedIn()) {
      s.logsOutbox = s.logsOutbox || [];
      s.logsOutbox.push({
        clientReviewId: uuid(), kanaId: unit.item.id, direction: unit.dir,
        // A right answer's reading time rides on its review row (answer_ms).
        answerMs: session.correct === true && session.answerMs != null ? Math.round(session.answerMs) : null,
        baseReps: (prev && prev.reps) || 0, resultCard: card, logFields: res.log
      });
    }
    save();
    if (signedIn()) dataOps.syncKanaOutbox();
    // A kana review is a study day for the one streak.
    dataOps.recordStudyActivity(now);
    session.reviewedCount++;
    if (session.correct === true) session.correctCount++;
    session.seen[key] = true;
    // The wrap-up's tiles: each kana once, missed when any of its cards was.
    if (!(unit.item.id in session.missed)) { session.words.push(unit.item); session.missed[unit.item.id] = false; }
    if (session.correct !== true) session.missed[unit.item.id] = true;
    if (sched.backInSession(card, now)) sched.requeueMissed(session.queue, session.index, unit);
    session.index++;
    session.checked = false;
    session.correct = null;
    session.userAnswer = "";
    session.preview = null;
    session.answerMs = null;
    session.pick = null;
    session.choice = null;
    session.timedOut = false;
    // Advance in place where we can (keeps the answer field + a phone keyboard
    // alive); full render for the wrap-up at the end of the queue.
    if (session.done || session.index >= session.queue.length || !advanceReviewCard()) rerender();
  }

  // -----------------------------------------------------------------------
  // Rendering
  // -----------------------------------------------------------------------
  function renderKana(panel) {
    if (!panel) return;
    if (session && (session.done || session.index >= session.queue.length)) renderDone(panel);
    else if (session) renderReview(panel);
    else renderOverview(panel);
  }

  // A group's checkmark row in the Groups sheet -- the Tables sheet's row
  // and tick: its name over a short sample of its kana, the count as the
  // value, the tick while chosen.
  function groupRowHtml(g, on) {
    return '<li><button type="button" class="tpick-row" data-group="' + g.id + '" aria-pressed="' + on + '">' +
      '<span class="tpick-name">' + esc(g.label) + '<span class="fc-kana-group-pv" lang="ja">' + esc(g.sample) + "</span></span>" +
      '<span class="list-value">' + g.count + '</span><span class="tpick-check">' + (on ? window.RaumeStudy.shared.CHECK_GLYPH : "") + "</span></button></li>";
  }
  // The gojūon chart: vowels across, consonants down, each kana inside the
  // ring of how it stands (the word rows' ring: full teal known, half teal
  // learning, broken honey tricky, the bare track new) -- か sits where k
  // meets a, and what I know shows at a glance. One script at a time.
  var chartScript = "hiragana";
  var CHART_ROWS = ["", "k", "s", "t", "n", "h", "m", "y", "r", "w", ""];
  var CHART_GAPS = { 7: [1, 3], 9: [1, 2, 3], 10: [1, 2, 3, 4] };
  function chartHtml(script) {
    var items = kanaData.allItems()[script === "hiragana" ? "hira-gojuon" : "kata-gojuon"];
    var cards = load().cards, at = 0;
    var html = '<div class="fc-kgrid">' +
      '<span class="fc-kgrid-h"></span>' + ["a", "i", "u", "e", "o"].map(function (v) { return '<span class="fc-kgrid-h">' + v + "</span>"; }).join("");
    CHART_ROWS.forEach(function (c, r) {
      html += '<span class="fc-kgrid-h">' + c + "</span>";
      for (var col = 0; col < 5; col++) {
        if ((CHART_GAPS[r] || []).indexOf(col) !== -1) { html += "<span></span>"; continue; }
        var it = items[at++], s = itemState(it, cards);
        html += '<button type="button" class="fc-kgrid-k fc-kgrid-' + s + '" data-kana-id="' + esc(it.id) + '" lang="ja" aria-label="' + esc(it.kana + " " + it.romaji + ", " + s) + '">' + esc(it.kana) + "</button>";
      }
    });
    return html + "</div>";
  }
  // The Groups row's value: the chosen groups by name while they fit
  // ("Hiragana gojūon, dakuten", "All hiragana"), a count past that.
  // The picker's headers: each script's groups, then the pairs.
  var GROUP_HEADS = [["hiragana", "Hiragana"], ["katakana", "Katakana"], ["pairs", "Pairs"]];
  function groupsValue(selected) {
    if (!selected.length) return "None";
    var parts = [], groups = kanaData.groups();
    var scripts = GROUP_HEADS.filter(function (s) {
      return groups.some(function (g) { return g.script === s[0] && selected.indexOf(g.id) !== -1; });
    });
    // Every kana group: "All kana", then the pairs if any.
    if (groups.every(function (g) { return g.script === "pairs" || selected.indexOf(g.id) !== -1; })) {
      parts.push("All kana");
      scripts = scripts.filter(function (s) { return s[0] === "pairs"; });
    }
    scripts.forEach(function (s) {
      var mine = groups.filter(function (g) { return g.script === s[0]; });
      var on = mine.filter(function (g) { return selected.indexOf(g.id) !== -1; });
      // A pair group's name already says what it is: "Long vowel pairs".
      parts.push(on.length === mine.length ? "All " + s[1].toLowerCase()
        : s[0] === "pairs" ? on.map(function (g) { return g.label; }).join(", ")
        : s[1] + " " + on.map(function (g) { return g.label.toLowerCase(); }).join(", "));
    });
    var text = parts.join(", ");
    return text.length <= 28 ? text : selected.length + " groups";
  }
  // The Groups sheet: every group as a checkmark row under its script's
  // header, Done to close. A tick counts at once (the card behind recounts),
  // as a setting does; it opens scrolled to the first ticked row.
  function groupsSheetBody() {
    var selected = selectedGroupIds(), groups = kanaData.groups();
    return GROUP_HEADS.map(function (sc) {
      return '<h3 class="tpick-cat">' + sc[1] + '</h3><ul class="tpick-list">' +
        groups.filter(function (g) { return g.script === sc[0]; })
          .map(function (g) { return groupRowHtml(g, selected.indexOf(g.id) !== -1); }).join("") + "</ul>";
    }).join("");
  }
  function openGroupsSheet() {
    var s = window.RaumeStudy.shared.openSheet({ className: "tpick fc-kana-sheet", replace: ".fc-kana-sheet", bodyClass: "tpick-open",
      html: '<div class="tpick-scrim"></div>' +
        '<div class="tpick-sheet" role="dialog" aria-modal="true" aria-labelledby="fcKanaGroupsTitle" tabindex="-1">' +
        '<div class="tpick-head"><span></span><h2 class="tpick-title" id="fcKanaGroupsTitle">Groups</h2></div>' +
        '<div class="tpick-body">' + groupsSheetBody() + "</div></div>" });
    var root = s.host, body = root.querySelector(".tpick-body");
    body.addEventListener("click", function (e) {
      var row = e.target.closest && e.target.closest(".tpick-row");
      if (!row) return;
      setGroup(row.dataset.group, row.getAttribute("aria-pressed") !== "true");
      rerender();
      // Redraw in place: the list keeps its scroll and the tapped row stays put.
      var y = body.scrollTop;
      body.innerHTML = groupsSheetBody();
      body.scrollTop = y;
    });
    var first = root.querySelector('.tpick-row[aria-pressed="true"]');
    if (first) body.scrollTop = Math.max(0, first.getBoundingClientRect().top - body.getBoundingClientRect().top - 48);
    root.querySelector(".tpick-sheet").focus({ preventScroll: true });
  }
  // Practised: each script's basic kana practised as the row's value, its
  // bar under -- a row each. Nothing until a kana is practised.
  function practisedHtml(b, bar) {
    if (!b.started) return "";
    return '<h3 class="list-head">Practised</h3><div class="list fc-kana-stats">' +
      [["hiragana", "Hiragana"], ["katakana", "Katakana"]].map(function (s) {
        var p = scriptProgress(s[0]);
        return '<div class="list-row fc-kana-stat-row"><span>' + s[1] + "</span>" +
          '<span class="list-value">' + p.started + " of " + p.total + "</span>" +
          bar(p.started, p.total, s[1] + ": " + p.started + " of " + p.total + " practised") + "</div>";
      }).join("") + "</div>";
  }
  // Reading speed: the typical time a kana takes, then the ones still slow,
  // slowest first, on their own line at reading size. Once a kana is timed.
  function speedHtml() {
    var sp = speed();
    if (!sp) return "";
    return '<h3 class="list-head">Reading speed</h3><div class="list fc-kana-stats">' +
      '<div class="list-row"><span>Typical time</span><span class="list-value">' + (sp.ms / 1000).toFixed(1) + " s a kana</span></div>" +
      '<div class="list-row fc-kana-stat-row"><span>Still slow</span><span class="list-value">' +
      (sp.slow.length ? sp.slow.length : "None of " + sp.timed) + "</span>" +
      (sp.slow.length ? '<span class="fc-kana-slow" lang="ja">' + sp.slow.map(function (it) { return esc(it.kana); }).join(" ") + "</span>" : "") +
      "</div></div>";
  }
  var INFO_GLYPH = '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="9" r="7"/><path d="M9 8.2v4.3"/><circle cx="9" cy="5.6" r=".4" fill="currentColor"/></svg>';
  function renderOverview(panel) {
    var selected = selectedGroupIds();
    var b = basicProgress();
    var queued = buildQueue(new Date()).length, canStudy = queued > 0, more = !canStudy && canLearnMore(new Date());
    var dash = S.dashboard;
    var bar = dash && dash.progressBarHtml ? dash.progressBarHtml : function () { return ""; };
    // With nothing to study, a grey note says why.
    var note = canStudy ? "" : !selected.length ? "Choose a group to study" : "All done · more tomorrow";

    // The study card, built from the Dashboard cards' parts: the Kana title
    // tile, the count with Start beside it, then the Groups
    // row that sets what it holds.
    panel.innerHTML =
      '<div class="fc-viz-card fc-kana-now" data-tile="orange">' +
      (dash && dash.vizTitle ? dash.vizTitle("Kana") : "") +
      (note ? '<p class="fc-home-sub fc-today-note" id="fcKanaSummary">' + esc(note) + "</p>" : "") +
      '<div class="fc-word-figures fc-kana-figures"><span class="fc-home-num">' + queued + '</span><span class="fc-home-sub">kana to study</span></div>' +
      // As on today's words: Start, or Continue once a kana's been reviewed
      // today, and only with kana to study.
      (canStudy ? '<button type="button" class="fc-btn fc-btn-primary fc-btn-block fc-home-go" id="fcKanaStart">' +
        esc(dash && dash.goLabel ? dash.goLabel(kanaStudiedToday(new Date())) : "Start") + "</button>" : more ? learnMoreHtml("fcKanaLearnMore") : "") +
      '<button type="button" class="list-row set-push fc-kana-groups-row" id="fcKanaGroups" aria-haspopup="dialog"><span>Groups</span>' +
      '<span class="list-value" id="fcKanaGroupsValue">' + esc(groupsValue(selected)) + "</span>" + window.RaumeStudy.shared.chevron("right", "list-chev") + "</button>" +
      "</div>" +
      '<h3 class="list-head set-head">Progress<button type="button" class="fc-stat-info set-info" aria-expanded="false" aria-controls="fcKanaLegend" aria-label="About Progress">' + INFO_GLYPH + "</button></h3>" +
      '<p class="set-foot fc-kana-legend" id="fcKanaLegend" hidden>Each kana sits in a ring: full when known, half while learning, broken when tricky, empty when new.</p>' +
      '<div class="seg fc-kana-chart-seg" role="group" aria-label="Chart">' +
      [["hiragana", "Hiragana"], ["katakana", "Katakana"]].map(function (o) {
        return '<button type="button" data-script="' + o[0] + '" aria-pressed="' + (chartScript === o[0]) + '">' + o[1] + "</button>";
      }).join("") + "</div>" +
      '<div class="fc-kana-card fc-kana-chart-card">' + chartHtml(chartScript) + "</div>" +
      practisedHtml(b, bar) + speedHtml();

    document.getElementById("fcKanaGroups").addEventListener("click", openGroupsSheet);
    var info = panel.querySelector(".set-info");
    info.addEventListener("click", function () {
      var open = info.getAttribute("aria-expanded") !== "true";
      info.setAttribute("aria-expanded", String(open));
      document.getElementById("fcKanaLegend").hidden = !open;
    });
    panel.querySelectorAll(".fc-kana-chart-seg button").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (chartScript === btn.dataset.script) return;
        chartScript = btn.dataset.script;
        panel.querySelectorAll(".fc-kana-chart-seg button").forEach(function (o) { o.setAttribute("aria-pressed", String(o === btn)); });
        panel.querySelector(".fc-kana-chart-card").innerHTML = chartHtml(chartScript);
      });
    });
    // A tap on a kana: the word rows' menu, to mark it Known by hand.
    panel.querySelector(".fc-kana-chart-card").addEventListener("click", function (e) {
      var k = e.target.closest && e.target.closest(".fc-kgrid-k");
      var vocab = window.RaumeStudy.vocab, kk = window.RaumeStudy.knownKanji;
      if (!k || !vocab || !vocab.openActionMenu || !kk) return;
      var it = itemById(k.dataset.kanaId);
      if (!it) return;
      vocab.openActionMenu({
        anchor: k, label: "Kana actions", items: [vocab.knownMenuItem(kk.isKnown(it.id))],
        preview: '<div class="row-menu-jp" lang="ja">' + esc(it.kana) + '</div><div class="row-menu-ro">' + esc(it.romaji) + "</div>",
        onPick: function () { kk.setKnown(it.id, !kk.isKnown(it.id)); }
      });
    });
    var start = document.getElementById("fcKanaStart");
    if (start) start.addEventListener("click", startSession);
    var learn = document.getElementById("fcKanaLearnMore");
    if (learn) learn.addEventListener("click", learnMore);
  }

  function ratingRowHtml(missed) {
    return '<div class="fc-rating-row' + (missed ? " fc-rating-row-missed" : "") + '">' +
      RATING_NAMES.map(function (name) {
        var pr = session.preview[name];
        return '<button type="button" class="fc-rating-btn' + (name === session.pick ? " fc-rating-pick" : "") + '" data-rating="' + name.toLowerCase() + '">' +
          '<span class="fc-rating-name">' + name +
          '</span><span class="fc-rating-interval">' + pr.intervalLabel + "</span></button>";
      }).join("") + "</div>";
  }

  function currentUnit() {
    var unit = session && session.queue[session.index];
    return unit && unit.item ? unit : null;
  }

  // The review card is a persistent shell (progress line, prompt, answer field,
  // an aria-live result region) built once per full render; check and rate then
  // update it in place via syncReviewCard(). Rebuilding it with innerHTML each
  // step -- what this used to do -- destroys the focused <input>, which on a
  // phone closes the on-screen keyboard for every card and won't reopen (a
  // programmatic focus with no user gesture is ignored). Same fix as the
  // vocabulary review card (js/flashcards/dashboard.js).
  function renderReview(panel) {
    if (!currentUnit()) { renderDone(panel); return; }
    panel.innerHTML =
      window.RaumeStudy.shared.studyBarHtml("Kana") +
      '<div class="fc-review-card">' +
      '<progress class="fc-progress" aria-label="Session progress" max="1" value="0"></progress>' +
      '<div class="fc-prompt"></div>' +
      // Enter (or a phone keyboard's return) checks, and so does the arrow
      // at the line's end -- same as the word card (js/flashcards/
      // dashboard.js). The placeholder alone (Romaji) says what to type.
      '<form class="fc-answer-form" id="fcKanaForm">' +
      '<input id="fcKanaInput" type="text" placeholder="Romaji" enterkeyhint="go" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">' +
      window.RaumeStudy.shared.CHECK_BUTTON_HTML +
      '</form>' +
      '<div class="fc-review-dynamic" aria-live="polite"></div>' +
      "</div>";

    window.RaumeStudy.shared.bindStudyBar(panel, endSession);
    var form = document.getElementById("fcKanaForm");
    if (form) form.addEventListener("submit", function (e) { e.preventDefault(); submitCheck(); });
    window.RaumeStudy.shared.keepFieldFocus(form);

    syncReviewCard();
    var input = document.getElementById("fcKanaInput");
    if (input && !session.checked) input.focus({ preventScroll: true });
  }

  // Reflect the current session state onto the live review-card shell. Returns
  // false when the shell isn't in the DOM (caller should full-render instead).
  function syncReviewCard() {
    var shell = document.querySelector("#fcPanelKana .fc-review-card");
    var unit = currentUnit();
    if (!shell || !unit) return false;
    var item = unit.item;
    var wordCls = item.word ? " fc-prompt-kana-word" : "";

    var progressEl = shell.parentNode.querySelector(".fc-review-progress");
    if (progressEl) progressEl.textContent = (session.index + 1) + " / " + session.queue.length;
    var bar = shell.querySelector(".fc-progress");
    if (bar) { bar.max = session.queue.length; bar.value = session.index; }
    var formEl = shell.querySelector("#fcKanaForm");
    if (formEl) formEl.hidden = !!item.pair;
    if (item.pair) return syncPairCard(shell, unit);
    var promptEl = shell.querySelector(".fc-prompt");
    promptEl.className = "fc-prompt fc-prompt-kana" + wordCls;
    promptEl.setAttribute("lang", "ja");
    promptEl.textContent = item.kana;
    var missedKana = session.checked && !session.correct ? typedKana(session.userAnswer, item) : "";
    // A miss sets the kana I read beside the one shown, at the same size,
    // each with its romaji under it -- ろ ro | る ru -- so a look-alike pair
    // is compared where the eye already is. Only when what I typed spells
    // whole kana (a slip like "rx" has nothing to show).
    if (missedKana) {
      promptEl.innerHTML = '<span class="fc-kana-pair">' +
        '<span class="fc-kana-cell">' + esc(item.kana) + '<span class="fc-kana-cap" lang="en">' + esc(item.romaji) + "</span></span>" +
        '<span class="fc-kana-cell fc-kana-mine">' + esc(missedKana) + '<span class="fc-kana-cap" lang="en">' + esc(session.userAnswer.trim().toLowerCase()) + "</span></span></span>";
    }

    var input = shell.querySelector("#fcKanaInput");
    // Name the field with its prompt, so a screen-reader user dropped onto it
    // between cards knows what to type without hunting for the visual label.
    input.setAttribute("aria-label", "Type the romaji reading for " + item.kana);
    input.value = session.userAnswer || "";

    var form = shell.querySelector("#fcKanaForm");
    var dyn = shell.querySelector(".fc-review-dynamic");

    var timer = window.RaumeStudy.shared.cardTimer;
    if (session.checked) timer.stop();
    else timer.start(shell.parentNode.querySelector(".fc-card-timer"), "kana:" + session.startedAt + ":" + session.index, store.kanaSeconds() * 1000, timeUp);
    if (!session.checked) {
      // The clock starts once per card, when its kana first shows.
      if (session.timedIndex !== session.index) { session.timedIndex = session.index; session.shownAt = Date.now(); session.timeVoid = document.hidden; }
      input.classList.remove("fc-answer-locked");
      if (form) form.classList.remove("fc-answer-form-checked");
      dyn.innerHTML = "";
      return true;
    }

    // Checked: the field collapses -- the "You wrote" line below now carries
    // what I typed -- but stays in the DOM and focused, so a phone's
    // on-screen keyboard doesn't drop between cards.
    input.classList.add("fc-answer-locked");
    if (form) form.classList.add("fc-answer-form-checked");
    var expected = item.romaji;
    var typedRaw = session.userAnswer && session.userAnswer.trim() ? session.userAnswer : "";
    // The same reveal as a word card (shared.answerStageHtml): the romaji in
    // the well, a sokuon word's meaning under it, then the verdict line.
    var wellHtml = '<div class="fc-stage-expected">' + esc(expected) + "</div>" +
      (item.english ? '<div class="fc-stage-meaning">' + esc(item.english) + "</div>" : "");
    dyn.innerHTML =
      '<div class="fc-review-verdict ' + (session.correct ? "fc-verdict-ok" : "fc-verdict-bad") + '" tabindex="-1">' +
      window.RaumeStudy.shared.answerStageHtml(session.correct ? "ok" : session.timedOut ? "time" : "bad", wellHtml,
        // A right kana was typed as the well shows it: only its time follows the ✓.
        (session.timedOut ? "Time’s up" + (typedRaw ? " · " + window.RaumeStudy.shared.youWroteHtml(esc(typedRaw.trim())) : "") : session.correct ? "" : window.RaumeStudy.shared.youWroteHtml(esc(typedRaw.trim()))) +
        (session.correct && session.answerMs != null ? '<span class="fc-stage-time">' + secondsLabel(session.answerMs) + "</span>" : "")) +
      ratingRowHtml(session.correct === false) +
      "</div>";

    var resultEl = dyn.querySelector(".fc-review-verdict");
    if (resultEl) resultEl.setAttribute("aria-label",
      (session.correct ? "Correct" + (session.answerMs != null ? " in " + secondsLabel(session.answerMs) : "") + "." : session.timedOut ? "Time’s up." : "Not quite.") +
      (session.correct ? "" : " You typed " + (session.userAnswer && session.userAnswer.trim() ? session.userAnswer : "nothing") + ".") +
      " Answer: " + expected + "." + (item.english ? " English: " + item.english + "." : ""));
    dyn.querySelectorAll(".fc-rating-btn").forEach(function (btn) {
      btn.addEventListener("click", function () { rate(btn.dataset.rating); });
    });
    window.RaumeStudy.shared.showAboveKeyboard(dyn.querySelector(".fc-rating-row"));
    return true;
  }

  // A pair card in the same shell: the ask (Listening's speaker, or the
  // English), then the two words as Listening's choice tiles, sides drawn
  // afresh each time a card shows. Answered, each tile adds its meaning
  // (and plays its word on a tap, to hear the two side by side), the right
  // one ✓ and a wrong pick ✕ in place, then the reveal and the ratings.
  function syncPairCard(shell, unit) {
    var item = unit.item, promptEl = shell.querySelector(".fc-prompt"), dyn = shell.querySelector(".fc-review-dynamic");
    var timer = window.RaumeStudy.shared.cardTimer;
    var firstShow = session.pairAt !== session.index;
    if (firstShow) {
      session.pairAt = session.index;
      session.pairListen = pairListens(item);
      session.pairFlip = Math.random() < 0.5;
      session.heard = false;
    }
    var listen = session.pairListen, words = session.pairFlip ? [item.twin, item] : [item, item.twin];
    if (session.checked) timer.stop();
    else timer.start(shell.parentNode.querySelector(".fc-card-timer"), "kana:" + session.startedAt + ":" + session.index, store.kanaSeconds() * 1000, timeUp);
    // Built when the card first shows, or again after a full render.
    if (firstShow || !dyn.querySelector(".fc-pair-choices")) {
      promptEl.className = "fc-prompt fc-prompt-pair";
      promptEl.removeAttribute("lang");
      promptEl.innerHTML = listen
        ? '<div class="fc-ls-card fc-listen-prompt"><button type="button" class="fc-ls-play" aria-label="Play it">' + window.RaumeStudy.shared.LISTEN_ICON + "</button>" +
          '<p class="fc-ls-hint">Tap to listen</p></div>'
        : window.RaumeStudy.shared.englishHtml(item.english) + (item.note ? '<span class="fc-prompt-note">' + esc(item.note) + "</span>" : "");
      var play = promptEl.querySelector(".fc-ls-play");
      if (play) play.addEventListener("click", function () {
        if (!session.heard) {
          session.heard = true;
          promptEl.querySelector(".fc-ls-hint").textContent = "Tap to hear it again";
          play.setAttribute("aria-label", "Play it again");
        }
        playPair(item.spoken);
      });
      dyn.innerHTML = '<div class="fc-ls-choices fc-pair-choices">' + words.map(function (w) {
        return '<button type="button" class="fc-mt-tile fc-ls-choice fc-ls-heard fc-pair-choice" data-kana="' + esc(w.kana) + '">' +
          '<span class="fc-pair-kana" lang="ja">' + esc(w.kana) + "</span></button>";
      }).join("") + '</div><div class="fc-pair-result"></div>';
      dyn.querySelectorAll(".fc-pair-choice").forEach(function (btn, i) {
        btn.addEventListener("click", function () {
          if (!session.checked) { choosePair(btn.dataset.kana); return; }
          if (listen) playPair(words[i].spoken);
        });
      });
      // After the first card, straight to the sound, as a sound card does.
      if (listen && firstShow && session.index > 0) play.click();
    }
    var result = dyn.querySelector(".fc-pair-result");
    if (!session.checked) { result.innerHTML = ""; return true; }

    var tiles = dyn.querySelectorAll(".fc-pair-choice"), rightBtn = null, pickedBtn = null;
    if (tiles[0].hasAttribute("data-done")) return true;
    tiles.forEach(function (btn, i) {
      var w = words[i];
      btn.dataset.done = "";
      btn.insertAdjacentHTML("beforeend", '<span class="fc-ls-choice-en">' + window.RaumeStudy.shared.englishHtml(w.english) + "</span>");
      btn.setAttribute("aria-label", w.kana + ", " + w.english + (listen ? ". Play it" : ""));
      if (w === item) { btn.classList.add("fc-mt-right"); rightBtn = btn; }
      if (w.kana === session.choice) pickedBtn = btn;
    });
    if (pickedBtn && pickedBtn !== rightBtn) pickedBtn.classList.add("fc-mt-wrong");
    window.RaumeStudy.shared.answerFeel(rightBtn, pickedBtn);
    // The word's reading in the well, as a sokuon word's card shows it.
    result.innerHTML = '<div class="fc-review-verdict ' + (session.correct ? "fc-verdict-ok" : "fc-verdict-bad") + '" tabindex="-1">' +
      window.RaumeStudy.shared.answerStageHtml(session.correct ? "ok" : session.timedOut ? "time" : "bad",
        '<div class="fc-stage-expected">' + esc(item.romaji) + "</div>", session.timedOut ? "Time’s up" : "") +
      ratingRowHtml(session.correct === false) + "</div>";
    result.querySelector(".fc-review-verdict").setAttribute("aria-label", (session.correct ? "Correct." : session.timedOut ? "Time’s up." : "Not quite.") +
      " Answer: " + item.kana + ", " + item.romaji + ", " + item.english + ".");
    result.querySelectorAll(".fc-rating-btn").forEach(function (btn) {
      btn.addEventListener("click", function () { rate(btn.dataset.rating); });
    });
    return true;
  }

  // Next card in place (keeping the answer field + its focus, so a phone
  // keyboard survives). False if the queue is spent / no live shell.
  function advanceReviewCard() {
    if (session.index >= session.queue.length || !currentUnit()) return false;
    if (!syncReviewCard()) return false;
    var input = document.getElementById("fcKanaInput");
    if (input) input.focus({ preventScroll: true }); // within the rating click / keydown, so mobile honours it
    return true;
  }

  // The wrap-up: the same card as a word session's (shared.sessionSummaryHtml)
  // -- the kana I got right out of those I studied, each kana a tile, the
  // missed ones first.
  function renderDone(panel) {
    var reviewed = session.reviewedCount, items = session.words || [];
    var moreReady = buildQueue(new Date()).some(function (u) { return !session.seen[cardKey(u.item, u.dir)]; });
    panel.innerHTML = window.RaumeStudy.shared.sessionSummaryHtml({
      doneId: "fcKanaBack",
      noun: "kana",
      sub: session.done && reviewed ? "Ended early" : "",
      stats: reviewed ? [{ tile: "blue", glyph: "time", value: Math.max(1, Math.round((Date.now() - session.startedAt) / 60000)) + " min", label: reviewed + (reviewed === 1 ? " card" : " cards") }]
        .concat(session.times.length ? [{ tile: "teal", glyph: "speed", value: secondsLabel(median(session.times)), label: "a kana" }] : []) : [],
      items: items.map(function (it) { return { html: esc(it.kana), missed: session.missed[it.id] }; }),
      primaryHtml: moreReady ? '<button type="button" class="fc-btn fc-btn-primary fc-btn-block" id="fcKanaMore">Keep going</button>'
        : canLearnMore(new Date()) ? learnMoreHtml("fcKanaLearnMore") : ""
    });
    window.RaumeStudy.shared.fitSummaryTiles(panel);
    // Same innerHTML-drops-focus problem as the review card: move focus to the
    // wrap-up heading so the outcome is read and a keyboard user stays in the panel.
    var doneTitle = panel.querySelector(".fc-session-done-title");
    if (doneTitle) doneTitle.focus();
    document.getElementById("fcKanaBack").addEventListener("click", function () { session = null; rerender(); });
    var more = document.getElementById("fcKanaMore");
    if (more) more.addEventListener("click", startSession);
    var learn = document.getElementById("fcKanaLearnMore");
    if (learn) learn.addEventListener("click", learnMore);
  }

  // Review keyboard shortcuts, mirroring the vocabulary review flow: Enter /
  // Space check (Space passes through while the field is focused), then Enter
  // takes the highlighted rating (by reading speed when right, Again when
  // wrong) and 1-4
  // pick any. Only fires on the Kana tab with a live session.
  document.addEventListener("keydown", function (event) {
    if (!session || document.body.dataset.activePage !== "flashcards") return;
    if (S.getActiveTab && S.getActiveTab() !== "kana") return;
    // Same guard as the word review: an IME, a chord, or a key meant for
    // another focused control is left alone.
    if (event.isComposing || event.keyCode === 229 || event.metaKey || event.ctrlKey || event.altKey) return;
    var focused = document.activeElement;
    if (focused && focused.id !== "fcKanaInput" && focused.id !== "fcKanaBack" && !focused.classList.contains("fc-rating-btn")
        && !focused.classList.contains("fc-ls-choice") && !focused.classList.contains("fc-ls-play")
        && focused.matches && focused.matches("button, a[href], input, select, textarea, [contenteditable], [role=button], [role=menuitem]")) return;
    // A held key repeats: it must not check a card and rate it in one press.
    if (event.repeat && (event.key === "Enter" || (session.checked && /^[1-4]$/.test(event.key)))) { event.preventDefault(); return; }
    var isSubmitKey = event.key === "Enter" || event.key === " ";

    var back = document.getElementById("fcKanaBack");
    if (back) { if (isSubmitKey) { event.preventDefault(); back.click(); } return; }

    var typing = document.activeElement === document.getElementById("fcKanaInput");
    // A pair card: 1 or 2 picks the word on the left or right, Space plays
    // it again.
    var unit = currentUnit();
    if (!session.checked && unit && unit.item.pair) {
      var pickAt = ["1", "2"].indexOf(event.key);
      var target = pickAt !== -1 ? document.querySelectorAll("#fcPanelKana .fc-pair-choice")[pickAt]
        : event.key === " " ? document.querySelector("#fcPanelKana .fc-ls-play") : null;
      if (target) { event.preventDefault(); target.click(); }
      return;
    }
    if (!session.checked) {
      // Enter always checks (not left to the form's implicit submission, which
      // some browsers don't fire from a focused field); Space only when the
      // field isn't focused.
      if (event.key === "Enter" || (event.key === " " && !typing)) { event.preventDefault(); submitCheck(); }
      return;
    }
    var idx = event.key === "Enter" ? Math.max(0, RATING_NAMES.indexOf(session.pick)) : ["1", "2", "3", "4"].indexOf(event.key);
    if (idx === -1) return;
    event.preventDefault();
    var btn = document.querySelector('#fcPanelKana .fc-rating-btn[data-rating="' + RATING_NAMES[idx].toLowerCase() + '"]');
    if (btn) btn.click();
  });

  // Leaving the app mid-card stops that card's clock for good: the time it
  // shows would be the time away, not the reading.
  document.addEventListener("visibilitychange", function () {
    if (document.hidden && session && !session.checked) session.timeVoid = true;
  });

  // The Dashboard's Kana card: the chosen groups' progress and what a
  // session would hold right now.
  function summary(now) {
    var p = progress(now || new Date());
    p.toStudy = buildQueue(now || new Date()).length;
    return p;
  }
  // One script's basic kana (every group but the sokuon / chōon words and the
  // foreign sounds), chosen or not: how many I've practised at least once --
  // in either direction, so a kana met in the old romaji -> kana drill still
  // counts (Stats' Kana practised) -- and how each
  // stands, by the reference tables' own known / tricky / learning rules
  // (kana -> romaji decides known when it exists, as a word's meaning card
  // does, and needs a proven recall as a word's skill does).
  function itemState(it, cards) {
    var state = window.RaumeStudy.vocab && window.RaumeStudy.vocab.cardState;
    if (markedKnown(it)) return "known";
    var read = cards[cardKey(it, "k2r")], write = cards[cardKey(it, "r2k")];
    if (!read && !write) return "new";
    if (!state) return "learning";
    var proven = (load().proven || {}).ids || {};
    var s = state(read || write, !!proven[cardKey(it, read ? "k2r" : "r2k")]);
    if (s !== "known" && [read, write].some(function (c) { return c && state(c) === "tricky"; })) s = "tricky";
    return s === "new" ? "learning" : s;
  }
  function itemById(id) {
    var all = kanaData.allItems(), found = null;
    Object.keys(all).some(function (g) { return all[g].some(function (it) { return it.id === id && (found = it); }); });
    return found;
  }
  // A mark made or taken off redraws the Kana tab where it shows.
  if (window.RaumeStudy.knownKanji) window.RaumeStudy.knownKanji.onChange(function () {
    if (!session && document.querySelector("#fcPanelKana .fc-kgrid")) rerender();
  });
  function scriptProgress(script) {
    var cards = load().cards, all = kanaData.allItems();
    var p = { started: 0, total: 0, known: 0, tricky: 0, learning: 0 };
    Object.keys(all).forEach(function (g) {
      all[g].forEach(function (it) {
        if (it.script !== script || it.word || it.extra) return;
        p.total++;
        var s = itemState(it, cards);
        if (s === "new") return;
        p.started++;
        p[s]++;
      });
    });
    return p;
  }
  // Reading speed, for the Dashboard's Kana card and the Kana tab: each
  // timed kana's usual time (the median of its last three right answers),
  // the typical one across them, and the kana still slow by the same marks
  // the ratings use, slowest first.
  function speed() {
    var times = load().times || {}, all = kanaData.allItems(), per = [], seen = {};
    Object.keys(all).forEach(function (g) {
      all[g].forEach(function (it) {
        var t = times[it.id];
        if (seen[it.id] || it.pair || !Array.isArray(t) || !t.length) return;
        seen[it.id] = true;
        per.push({ item: it, ms: median(t) });
      });
    });
    if (!per.length) return null;
    return {
      ms: median(per.map(function (p) { return p.ms; })), timed: per.length,
      slow: per.filter(function (p) { return speedRating(p.item, p.ms) === "Hard"; })
        .sort(function (a, b) { return b.ms - a.ms; }).map(function (p) { return p.item; })
    };
  }
  // Both scripts' basic kana together: the Kana tab's Practised rows show
  // each script, Stats' Kana practised the two together.
  function basicProgress() {
    var h = scriptProgress("hiragana"), k = scriptProgress("katakana"), p = {};
    Object.keys(h).forEach(function (key) { p[key] = h[key] + k[key]; });
    return p;
  }
  return {
    renderKana: renderKana, clearSession: clearSession, summary: summary,
    toStudyCount: function (now) { return buildQueue(now || new Date()).length; }, scriptProgress: scriptProgress, basicProgress: basicProgress, speed: speed,
    // Local dates of each kana card's latest review: the Dashboard's week
    // dots count them as study days.
    studyDays: function () {
      var cards = load().cards;
      return Object.keys(cards).map(function (k) { return cards[k].last_review; }).filter(Boolean)
        .map(function (t) { return localDateStr(new Date(t)); });
    },
    // pure hooks for scripts/smoke-test.js
    __testHooks: {
      checkKana: checkKana, buildQueue: buildQueue, speedRating: speedRating, PAIR_NEW_PER_DAY: PAIR_NEW_PER_DAY,
      setGroup: setGroup
    }
  };
})();
