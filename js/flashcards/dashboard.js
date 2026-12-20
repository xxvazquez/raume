// Flashcards -- Dashboard tab + the study session it launches
// (RaumeStudy.flashcards.dashboard).
//
// Renders the Dashboard (today's words, a ring per table, the streak, "Missed
// today") and its Stats screen (word counts, charts), derives the
// review-history insights those cards need, and runs the review session flow
// (queue -> prompt -> check -> rate) that "Study now" and "Missed today" start.
// Session state, the insight caches and the two are one cluster because they
// share `session`, invalidate together and re-render through each other.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.flashcards = window.RaumeStudy.flashcards || {};
window.RaumeStudy.flashcards.dashboard = (function () {
  "use strict";

  var fc = window.RaumeStudy.flashcards;
  var store = fc.store, sched = fc.scheduling, vidx = fc.vocabIndex, dataOps = fc.dataOps;
  var esc = window.RaumeStudy.shared.escapeHtml;
  var dateText = window.RaumeStudy.shared.dateText, numberText = window.RaumeStudy.shared.numberText;
  var speech = window.RaumeStudy.shared.speech;

  var getCache = store.getCache, localDateStr = store.studyDateStr, isGuestMode = store.isGuestMode;
  var uuid = store.uuid, RATING_NAMES = store.RATING_NAMES, DIRECTION_LABEL = store.DIRECTION_LABEL;
  var studyableCards = sched.studyableCards, buildQueue = sched.buildQueue;
  var readyToStudy = sched.readyToStudy;
  var todayNewCount = sched.todayNewCount, bumpNewToday = sched.bumpNewToday;
  var previewRatings = sched.previewRatings, wordScheduler = sched.wordScheduler, applyRating = sched.applyRating, fsrsRowFields = sched.fsrsRowFields;
  var getVocabIndex = vidx.getVocabIndex, promptFor = vidx.promptFor, askLabelFor = vidx.askLabelFor;
  var answerPlaceholderFor = vidx.answerPlaceholderFor, expectedDisplayFor = vidx.expectedDisplayFor;
  var contextDisplayFor = vidx.contextDisplayFor, homophonesOf = vidx.homophonesOf;
  var checkAnswer = vidx.checkAnswer, otherLanguageHint = vidx.otherLanguageHint, otherWordHint = vidx.otherWordHint, getRawVocabRow = vidx.getRawVocabRow;
  var answerCompareHtml = vidx.answerCompareHtml;
  var writeCard = fc.writeCard, sentenceCard = fc.sentenceCard;
  var getClient = dataOps.getClient, currentUser = dataOps.currentUser;
  var recordStudyActivity = dataOps.recordStudyActivity, syncOutbox = dataOps.syncOutbox;

  // The app shell / tab routing live in the bootstrap module -- reached lazily
  // so this file does not depend on its load order.
  function rerender() { window.RaumeStudy.flashcards.render(); }

  var session = null; // review session state
  function getSession() { return session; }
  function setSession(v) { session = v; }

  // The Dashboard is a snapshot -- if I sit on it while a learning step's
  // due time passes, "Study now" should light up on its own rather than
  // staying dead until I navigate. A slow poll re-renders only when the
  // ready-to-study count actually changes, so it's a no-op almost always.
  var dashboardTimer = null;
  var lastWaiting = "";
  // What the Dashboard shows as waiting, inside its tables and outside them.
  function waitingNow(now) { return readyToStudy(now).length + "|" + sched.readyOutside(now); }
  function stopDashboardPoll() { if (dashboardTimer) { clearInterval(dashboardTimer); dashboardTimer = null; } }
  function startDashboardPoll() {
    stopDashboardPoll();
    dashboardTimer = setInterval(function () {
      if (session || document.body.dataset.activePage !== "flashcards" ||
          window.RaumeStudy.flashcards.getActiveTab() !== "dashboard") {
        stopDashboardPoll();
        return;
      }
      if (waitingNow(new Date()) !== lastWaiting) rerender();
    }, 60000);
  }

  // New cards a session can introduce now: a new word's later directions
  // join one a day, so this is fewer than stats.newCount. None while I'm
  // catching up on a backlog (scheduling.inBacklog).
  function newInSessionCount(now) {
    if (sched.inBacklog(now)) return 0;
    var perDay = getCache().settings.queue_new_cards_per_day;
    return Math.min(sched.introducibleCount(now), Math.max(0, perDay - todayNewCount(now)));
  }
  // What Study now holds: cards ready to review plus the day's new ones --
  // the number beside the button, and the app-icon badge's word share.
  function studyNowCount(now) { return readyToStudy(now).length + newInSessionCount(now); }

  // Nothing added yet -- a dashboard of zeroes and empty charts tells a new
  // user nothing. Show only what to do next: add some vocabulary.
  function renderEmptyDashboard(panel) {
    panel.innerHTML =
      // raume's one empty state (.fc-empty): a large grey glyph, a title,
      // one grey line, the action.
      '<div class="fc-empty fc-dash-empty">' +
      '<span class="help-tile" aria-hidden="true"><svg viewBox="0 0 18 18" width="48" height="48" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round">' + STAT_GLYPH_PATHS["Total cards"] + "</svg></span>" +
      '<h3 class="fc-empty-title">No flashcards yet</h3>' +
      '<p class="fc-empty-sub">Open a vocabulary table and tap Study: its words come here.</p>' +
      '<button type="button" class="fc-btn fc-btn-primary fc-btn-block" id="fcEmptyBrowse">Browse vocabulary</button>' +
      "</div>" +
      // Puzzles work without flashcards (Tables as the source), so their
      // games still get their card.
      '<div class="fc-viz-grid fc-dash-empty-puzzles">' + kanaCardHtml(new Date()) + puzzlesCardHtml(new Date()) + gamesCardHtml(new Date()) + kanjiCardHtml() + "</div>";
    bindDashGo(panel);
    var browse = document.getElementById("fcEmptyBrowse");
    if (browse) browse.addEventListener("click", function () {
      var v = window.RaumeStudy.vocab;
      if (v && v.showSection) v.showSection("vocabulary");
    });
  }

  // Kick off the two slow reads both screens draw from (the week's reviews
  // for the streak and charts, the review insights for Missed today); each
  // rerenders once it lands.
  // A read that lands after invalidateInsights() has started a newer one
  // (the first sync finishing, a review) is dropped: it was made from the
  // older cache, and landing last it would overwrite the fresh result.
  function loadDashData() {
    var gen = dashGen;
    function current() { return gen === dashGen; }
    if (weeklyActivity === null && !weeklyActivityLoading) {
      weeklyActivityLoading = true;
      loadWeeklyActivity().catch(function () { return []; }).then(function (days) {
        if (!current()) return;
        weeklyActivity = days; weeklyOwner = eventsOwner(); weeklyActivityLoading = false; rerender();
      });
    }
    if (reviewInsights === null && !reviewInsightsLoading) {
      reviewInsightsLoading = true;
      loadReviewInsights().catch(function () { return { events: null, insights: emptyInsights() }; }).then(function (r) {
        if (!current()) return;
        reviewEvents = r.events; eventsLoadedOwner = eventsOwner(); reviewInsights = r.insights; reviewInsightsLoading = false;
        saveReviewDays(r.events);
        rerender();
      });
    }
  }
  // The Dashboard: the table pop-up and Stats over today's words with
  // Continue, a ring for each table (or each lesson of my class table), the
  // streak -- then the words missed today, if any. The word counts, the
  // charts and everything else are on Stats (renderStats below).
  function renderDashboard(panel, stats) {
    stopDashboardPoll();
    if (session) { renderReview(panel); return; }
    if (stats.total === 0) { renderEmptyDashboard(panel); return; }
    var now = new Date();
    loadDashData();
    noteJourney(now, stats); // dates words mastered and awards earned today
    var scope = sched.studyScope();
    var today = todayPractice(now);
    var missed = reviewInsights && reviewInsights.recentMistakes.length
      ? '<div class="fc-viz-card fc-viz-wide">' + vizTitle("Missed today") + missedTodayHtml() + "</div>" : "";
    var tables = sched.studyTables().length, levels = sched.studyLevels().length, lessons = lessonTables().length;
    panel.innerHTML =
      '<div class="fc-home">' +
      // Nothing to choose between with one table, one level and no lessons: its name.
      '<div class="fc-home-head">' + (tables > 1 || levels > 1 || lessons ? scopeButtonHtml(scope)
        : '<h2 class="fc-home-title">' + esc(scopeNames([sched.studyTables()[0].id])[0]) + "</h2>") +
      '<button type="button" class="done-btn fc-plain" id="fcDashStats">Stats</button></div>' +
      todayCardHtml(now, today) +
      ringsHtml(scope, today) +
      runHtml(now, practisedDays(now)) +
      // Nothing missed today: no card at all -- an empty card
      // saying so is a row of space for no news.
      (missed ? '<div class="fc-viz-grid fc-dash-today">' + missed + "</div>" : "") +
      "</div>";
    var btn = document.getElementById("fcStudyNow");
    if (btn) btn.addEventListener("click", startSession);
    // The whole card of today's words is a bigger target for Continue.
    var todayCard = btn && btn.closest(".fc-home-today");
    if (todayCard) todayCard.addEventListener("click", function (e) { if (!btn.contains(e.target) && !e.target.closest(".fc-today-outside")) btn.click(); });
    var pick = document.getElementById("fcDashTables");
    if (pick) pick.addEventListener("click", openScopeSheet);
    document.getElementById("fcDashStats").addEventListener("click", function () { pushScreen("overview"); });
    bindRings(panel);
    lastWaiting = waitingNow(now);
    startDashboardPoll();
  }
  function pushScreen(tab) { window.RaumeStudy.flashcards.setActiveTab(tab); rerender(); }
  // The Stats screen (pushed from the Dashboard header's Stats): the journey
  // (Kana / Kanji / Words and the stat tiles), the awards, a Highlights row
  // when there's news, the words of the Dashboard's tables (Studied,
  // Mastered, Still to learn, the streak beside the words practised each
  // day, the last 30 days), then every chart and card.
  function renderStats(panel) {
    if (!panel) return;
    var now = new Date(), stats = sched.computeStats(now);
    loadDashData();
    // Before FSRS has enough reviews to forecast, the value slot shows "--"
    // in grey, as Health and Fitness show a missing figure: words at the
    // number size read as a value, and a sentence broke the tiles' baseline.
    var retentionPending = stats.estimatedRetention == null;
    var retentionText = retentionPending ? "--" : Math.round(stats.estimatedRetention * 100) + "%";
    var settings = getCache().settings;
    // A couple of points under target is normal noise, not a real dip -- only
    // flag it once it's meaningfully below what Settings asks FSRS to aim for,
    // so the tile isn't flickering colour over nothing.
    var retentionLow = !retentionPending && stats.estimatedRetention < settings.fsrs_request_retention - 0.02;
    var retentionTarget = Math.round(settings.fsrs_request_retention * 100);
    var forecast = dueForecast(now);
    var jn = noteJourney(now, stats);
    // Beside the forecast, what I really recalled (measuredRecall): "--"
    // until there are enough reviews to mean something, the count always.
    var recall = measuredRecall(now), recallPending = !recall || recall.n < RECALL_MIN;
    var recallText = recallPending ? "--" : Math.round(recall.ok / recall.n * 100) + "%";
    var recallHigh = !recallPending && Math.round(recall.ok / recall.n * 100) >= retentionTarget + 5;
    var tilesHtml = '<div class="fc-stats-grid fc-journey-stats">' +
      statTile(numberText(stats.total), "Total cards") +
      statTile(numberText(stats.reviewsCompleted), "Reviews") +
      statTile(retentionText, "Retention", retentionLow ? "attention" : null, retentionPending, true,
        retentionLow ? "below my " + retentionTarget + "% target" : "") +
      statTile(recallText, "Recall · " + plural(recall ? recall.n : 0, "review"), null, recallPending) +
      "</div>" +
      '<p class="fc-note fc-retention-note" id="fcRetentionNote" hidden>Retention is FSRS’s forecast of how likely I am to recall my reviewed cards. Recall is measured: of the last ' + RECALL_DAYS +
        " days’ reviews of cards already in review, the share I remembered" + (recallPending ? ", shown from " + RECALL_MIN + " reviews" : "") + "." +
        (retentionLow ? " The forecast is below my " + retentionTarget + "% target (Settings › Word recall target)." : "") +
        (recallHigh ? " Recall is well above my " + retentionTarget + "% target, so the gaps between reviews could be longer." : "") + "</p>";
    var weekShown = !shownWeekly() || shownWeekly().some(function (d) { return d.count; });
    panel.innerHTML =
      journeyHtml(jn.journey, now, tilesHtml) +
      awardsCardHtml(jn.journey, jn.vals) +
      highlightHtml(now) +
      wordsHtml(now) +
      '<h3 class="fc-dash-head">Details</h3>' +
      '<div class="fc-dash-progress">' +
      '<div class="fc-viz-grid">' +
      '<div class="fc-viz-card fc-viz-wide">' + vizTitle("Card progress") + stateBreakdownChart(stats) + "</div>" +
      // A chart with nothing in it is a card of "no news": it waits until
      // there's a review in the last week, or a card scheduled, to show.
      (!weekShown ? ""
        : '<div class="fc-viz-card">' + vizTitle("Reviews last 7 days") + (shownWeekly() ? weeklyActivityChart(shownWeekly()) : '<p class="fc-note">Loading…</p>') + "</div>") +
      // Alone on its row, the forecast takes the whole of it.
      (forecast.total || forecast.later ? '<div class="fc-viz-card' + (weekShown ? "" : " fc-viz-wide") + '">' + vizTitle("Due next 7 days") + dueForecastHtml(forecast) + "</div>" : "") +
      kanaCardHtml(now) +
      puzzlesCardHtml(now) +
      gamesCardHtml(now) +
      kanjiCardHtml() +
      jlptCardHtml() +
      "</div>" +
      "</div>";
    bindDashGo(panel);
    panel.querySelectorAll("[data-word-list]").forEach(function (card) {
      card.addEventListener("click", function () { pushScreen(card.dataset.wordList); });
    });
    var info = panel.querySelector(".fc-stat-info"), note = document.getElementById("fcRetentionNote");
    if (info && note) info.addEventListener("click", function () {
      var open = info.getAttribute("aria-expanded") !== "true";
      info.setAttribute("aria-expanded", String(open));
      note.hidden = !open;
    });
  }
  // Each card's title leads with an iOS-style tile -- a white glyph on its
  // own hue (the table rows' --tile palette), as Health and Settings mark
  // their categories. Kana and Kanji wear a character, not a drawing.
  var TITLE_TILES = {
    "Card progress": ["slate", '<rect x="5.5" y="3" width="10" height="12.5" rx="1.8"/><path d="M3 5.5v9.2c0 1 .8 1.8 1.8 1.8h7.7"/>'],
    "Reviews last 7 days": ["blue", '<path d="M4 15V9M9 15V4M14 15v-4"/>'],
    "Due next 7 days": ["indigo", '<rect x="3" y="4" width="12" height="11" rx="2"/><path d="M3 8h12M6.5 2.5v3M11.5 2.5v3"/>'],
    "Kana": ["orange", "あ"],
    "Puzzles": ["teal", '<rect x="3" y="3" width="12" height="12" rx="1.5"/><path d="M3 9h12M9 3v12"/>'],
    "Games": ["purple", '<rect x="3" y="3" width="5" height="5" rx="1"/><rect x="10" y="3" width="5" height="5" rx="1"/><rect x="3" y="10" width="5" height="5" rx="1"/><rect x="10" y="10" width="5" height="5" rx="1"/>'],
    "Kanji": ["amber", "字"],
    "JLPT levels": ["green", '<path d="M3 15h4v-4h4V7h4V3"/>'],
    "Awards": ["amber", '<circle cx="9" cy="7" r="4.5"/><path d="M6.6 10.8 5.5 16 9 14.2l3.5 1.8-1.1-5.2"/>'],
    "Missed today": ["clay", '<circle cx="9" cy="9" r="6.5"/><path d="M6.8 6.8l4.4 4.4M11.2 6.8l-4.4 4.4"/>'],
    "Studied": ["blue", '<path d="M4 9.5l3.2 3.2L14 5.8"/>'],
    "Mastered": ["teal", '<path d="M9 2.5l2 4.3 4.6.5-3.4 3.1 1 4.6L9 12.6 4.8 15l1-4.6-3.4-3.1 4.6-.5z"/>'],
    "Still to learn": ["slate", '<circle cx="9" cy="9" r="6.5"/><path d="M9 5.5V9l2.5 1.5"/>'],
    "Meaning": ["indigo", '<path d="M2.5 4.5c2.2-.9 4.4-.7 6.5.8 2.1-1.5 4.3-1.7 6.5-.8v10c-2.2-.9-4.4-.7-6.5.8-2.1-1.5-4.3-1.7-6.5-.8z"/><path d="M9 5.3v10"/>'],
    "Say": ["purple", '<path d="M3 7v4h2.8L10 14.5v-11L5.8 7z"/><path d="M12.6 6.4a3.6 3.6 0 0 1 0 5.2"/>'],
    "Read": ["green", "読"],
    "Streak": ["orange", '<path d="M9 16c2.8 0 4.5-1.9 4.5-4.3 0-2.9-2.4-4.3-3.2-7.2-.9 1.6-1.3 2.6-1.3 3.9-.9-.6-1.4-1.4-1.6-2.4C6 7.4 4.5 9.2 4.5 11.7 4.5 14.1 6.2 16 9 16Z"/>'],
    "Words practised each day": ["purple", '<path d="M4 15V10M9 15V4M14 15V7.5"/>'],
    "Last 30 days": ["purple", '<rect x="3" y="4" width="12" height="11" rx="2"/><path d="M3 8h12M6.5 2.5v3M11.5 2.5v3"/>'],
  };
  // `extra`: trailing words on the title row (the streak's "Counts every
  // table"). `text`: the words to show instead of the card's own name.
  function vizTitle(name, extra, chev, text) {
    var t = TITLE_TILES[name];
    var mark = !t ? "" : t[1].charAt(0) === "<"
      ? '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + t[1] + "</svg>"
      : '<span lang="ja" aria-hidden="true">' + t[1] + "</span>";
    return '<h3 class="fc-viz-title">' + (t ? '<span class="fc-title-tile" data-tile="' + t[0] + '">' + mark + "</span>" : "") + esc(text || name) + (chev || "") +
      (extra ? '<span class="fc-viz-title-note">' + esc(extra) + "</span>" : "") + "</h3>";
  }
  // A small glyph before each stat's label, as iOS Health marks its
  // summary cards -- in the stat's own hue (the streak's flame orange).
  var STAT_GLYPH_PATHS = {
    "Day streak": '<path d="M9 16c2.8 0 4.5-1.9 4.5-4.3 0-2.9-2.4-4.3-3.2-7.2-.9 1.6-1.3 2.6-1.3 3.9-.9-.6-1.4-1.4-1.6-2.4C6 7.4 4.5 9.2 4.5 11.7 4.5 14.1 6.2 16 9 16Z"/>',
    "Total cards": '<rect x="5.5" y="3" width="10" height="12.5" rx="1.8"/><path d="M3 5.5v9.2c0 1 .8 1.8 1.8 1.8h7.7"/>',
    "Reviews": '<circle cx="9" cy="9" r="6.5"/><path d="M6.2 9.2l2 2 3.8-4.1"/>',
    "Games played": '<rect x="3" y="3" width="5" height="5" rx="1"/><rect x="10" y="3" width="5" height="5" rx="1"/><rect x="3" y="10" width="5" height="5" rx="1"/><rect x="10" y="10" width="5" height="5" rx="1"/>',
    "Puzzles solved": '<rect x="3" y="3" width="12" height="12" rx="1.5"/><path d="M3 9h12M9 3v12"/>',
    "This week": '<rect x="3" y="4" width="12" height="11" rx="1.8"/><path d="M3 7.5h12M6.5 2.5v3M11.5 2.5v3"/>',
    "Retention": '<circle cx="9" cy="9" r="6.5"/><circle cx="9" cy="9" r="3.4"/><circle cx="9" cy="9" r=".6" fill="currentColor"/>',
    "Recall": '<path d="M4 9.5l3.2 3.2L14 5.8"/>'
  };
  var INFO_GLYPH = '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="9" r="7"/><path d="M9 8.2v4.3"/><circle cx="9" cy="5.6" r=".4" fill="currentColor"/></svg>';
  // `info`: an ⓘ after the label that shows the tile's explainer
  // (#fcRetentionNote) -- hidden until asked for, never a standing footnote.
  var STAT_HUES = {
    "Day streak": "orange", "Total cards": "blue", "Reviews": "green", "Retention": "indigo", "Recall": "teal",
    "Games played": "purple", "Puzzles solved": "teal", "This week": "amber"
  };
  // `below`: why a figure is flagged ("below my 90% target") -- a down
  // arrow beside it and the words for VoiceOver, so the state never rests
  // on the apricot alone.
  var BELOW_ARROW = '<svg class="fc-stat-below" viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3.5v11M4.5 10l4.5 4.5 4.5-4.5"/></svg>';
  function statTile(value, label, variant, pending, info, below) {
    var cls = (variant ? " fc-stat-" + variant : "") + (pending ? " fc-stat-tile-pending" : "");
    var key = label.split(" · ")[0]; // "Recall · 120 reviews" wears Recall's glyph
    var glyph = STAT_GLYPH_PATHS[key]
      ? '<svg class="fc-stat-glyph"' + (STAT_HUES[key] ? ' data-tile="' + STAT_HUES[key] + '"' : "") + ' viewBox="0 0 18 18" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + STAT_GLYPH_PATHS[key] + "</svg>"
      : "";
    var infoBtn = info ? '<button type="button" class="fc-stat-info" aria-expanded="false" aria-controls="fcRetentionNote" aria-label="What is ' + esc(label) + '?">' + INFO_GLYPH + "</button>" : "";
    // The ⓘ rides on the label's last word, so a label that wraps keeps it
    // beside "retention" instead of stranded at the tile's far edge.
    var text = esc(label);
    if (infoBtn) {
      var cut = text.lastIndexOf(" ") + 1;
      text = text.slice(0, cut) + '<span class="fc-stat-label-end">' + text.slice(cut) + infoBtn + "</span>";
    }
    var valueHtml = below ? BELOW_ARROW + esc(value) + '<span class="visually-hidden"> (' + esc(below) + ")</span>" : esc(value);
    return '<div class="fc-stat-tile' + cls + '"><span class="fc-stat-value">' + valueHtml + '</span><span class="fc-stat-label">' + glyph + '<span class="fc-stat-label-text">' + text + "</span></span></div>";
  }

  // --- Dashboard: Today's progress, Next review, Missed today ---

  // The one progress bar (Today, Kana, Kanji): a 6px teal fill on a faint
  // track, its corners clipped by the svg's --bar-radius (rx on a stretched
  // viewBox would smear sideways) -- tokens --bar-h / --bar-track / --bar-fill.
  function progressBarHtml(done, total, label) {
    var pct = total > 0 ? Math.min(100, Math.round(done / total * 1000) / 10) : (done > 0 ? 100 : 0);
    return '<svg class="fc-bar" viewBox="0 0 100 6" preserveAspectRatio="none" role="img" aria-label="' + esc(label) + '">' +
      '<rect class="fc-bar-track" x="0" y="0" width="100" height="6"></rect>' +
      (pct > 0 ? '<rect class="fc-bar-fill" x="0" y="0" width="' + Math.max(pct, 3) + '" height="6"></rect>' : "") + "</svg>";
  }
  // --- Dashboard: today's words, the rings, and Stats' word counts --------
  // Words, not cards, from the tables the pop-up chose (all of them by
  // default). One word in two tables is one word in every count
  // (vocab-index.js wordKey); a ring is its table's, so a shared word shows
  // in both. Kanji rows (Mark as known counts those) and Sentences stay out
  // of Stats' three word counts.
  function sentenceTables() {
    var out = {};
    (window.RaumeStudy.data.vocabularyTables || []).forEach(function (t) {
      if (t.tableClass === "vocab-sentences") out[String(t.id)] = true;
    });
    return out;
  }
  // A word is studied, or mastered, wherever it was studied: its copies in
  // other tables count too. Meaning, Say and Read: the words holding that
  // skill (scheduling wordSkills), of the words it's asked of.
  function wordCounts() {
    var l = wordLists();
    return { total: l.total, learned: l.learned.length, mastered: l.mastered.length, byHand: l.byHand, skills: l.skills };
  }
  // The words behind the counts, one vocab id each: of a word's copies in
  // the chosen tables, the furthest along, so its ring says what its list
  // does.
  function wordLists() {
    var index = getVocabIndex(), sentences = sentenceTables();
    // Every active card, dealt or not: a card type switched off keeps what
    // it taught.
    var cards = getCache().cards, hand = {}, mastered = sched.masteredVocab(cards, hand), skills = sched.wordSkills(cards);
    var studied = {}, studiedId = {}, masteredKey = {}, words = {};
    Object.keys(cards).forEach(function (id) {
      var c = cards[id], e = c.active && index[c.vocabId];
      if (!e) return;
      if (c.state !== 0) studied[e.wordKey] = studiedId[c.vocabId] = true;
      if (mastered[c.vocabId]) masteredKey[e.wordKey] = true;
    });
    function along(id) { return mastered[id] ? 2 : studiedId[id] ? 1 : 0; }
    sched.scopedCards().forEach(function (c) {
      var e = index[c.vocabId], k = e.wordKey;
      if (e.kanji || sentences[String(e.tableId)]) return;
      if (!words[k] || along(c.vocabId) > along(words[k])) words[k] = c.vocabId;
    });
    var out = { total: 0, learned: [], mastered: [], byHand: 0, skills: { meaning: [0, 0], say: [0, 0], read: [0, 0] } };
    Object.keys(words).forEach(function (k) {
      out.total++;
      if (studied[k]) out.learned.push(words[k]);
      if (masteredKey[k]) { out.mastered.push(words[k]); if (hand[words[k]]) out.byHand++; }
      [["meaning", true], ["say", skills.sayAsked[k]], ["read", skills.readAsked[k]]].forEach(function (x) {
        if (!x[1]) return;
        out.skills[x[0]][1]++;
        if (skills[x[0]][k]) out.skills[x[0]][0]++;
      });
    });
    return out;
  }
  // Today's practice, by word: still due (cards ready now -- in a backlog,
  // the round Study deals -- plus the new words today's allowance still
  // deals) and practised today (in these
  // tables, and not due again). `cards`: what Continue holds; `due` and
  // `done`: a vocab id for each word.
  function todayPractice(now) {
    var index = getVocabIndex(), c = getCache(), inScope = sched.scopeTest();
    var due = {}, ready = readyToStudy(now);
    ready.forEach(function (card) { due[index[card.vocabId].wordKey] = card.vocabId; });
    var allowance = newInSessionCount(now), fresh = {};
    sched.newInOrder(sched.introducible(sched.scopedCards(), now, ready), now).forEach(function (card) {
      var e = index[card.vocabId];
      if (!due[e.wordKey] && !fresh[e.wordKey]) fresh[e.wordKey] = card.vocabId;
    });
    Object.keys(fresh).slice(0, allowance).forEach(function (k) { due[k] = fresh[k]; });
    // Practised through either copy: one in these tables is enough.
    var done = {}, day = sched.todayDay(now), here = {};
    sched.scopedCards().forEach(function (card) { here[index[card.vocabId].wordKey] = true; });
    day.fresh.concat(day.reviewed).forEach(function (id) {
      var card = c.cards[id], e = card && index[card.vocabId];
      if (e && (inScope(e) || here[e.wordKey]) && !due[e.wordKey]) done[e.wordKey] = card.vocabId;
    });
    return { due: due, done: done, practised: Object.keys(done).length,
      total: Object.keys(due).length + Object.keys(done).length, cards: ready.length + allowance, backlog: sched.inBacklog(now) };
  }
  function wordsDue(now) { return Object.keys(todayPractice(now).due).length; }
  // The words I've missed today, by word.
  function missedWords(now) {
    var index = getVocabIndex(), start = store.studyDayStart(now), out = {};
    (shownEvents() || []).forEach(function (e) {
      if (e.wrong && e.ts >= start.getTime() && index[e.vocabId]) out[index[e.vocabId].wordKey] = true;
    });
    return out;
  }
  // The words practised each day in these tables, each word once a day.
  function wordsByDay(inScope) {
    var index = getVocabIndex(), days = {}, out = {};
    (shownEvents() || []).forEach(function (e) {
      var en = e.vocabId && index[e.vocabId];
      if (!en || !inScope(en)) return;
      var d = localDateStr(new Date(e.ts));
      (days[d] = days[d] || {})[en.wordKey] = true;
    });
    Object.keys(days).forEach(function (d) { out[d] = Object.keys(days[d]).length; });
    return out;
  }
  // Every day I practised anything (the streak's days, never filtered):
  // flashcard reviews, kana, a finished puzzle or game.
  function practisedDays(now) {
    var out = {}, events = shownEvents();
    if (events) events.forEach(function (e) { out[localDateStr(new Date(e.ts))] = true; });
    else cachedReviewDays().forEach(function (d) { out[d] = true; });
    studyDaysBeyondReviews().forEach(function (d) { out[d] = true; });
    // The streak's own days, whatever else is known of them: a kana card
    // remembers only its latest review, so an earlier kana-only day would
    // drop out of the squares while the streak still counted it.
    var last = getCache().settings.last_study_date;
    for (var i = 0, n = liveStreak(now); i < n; i++) out[localDateStr(dayAt(new Date(last + "T12:00:00"), -i))] = true;
    return out;
  }
  // How many of the last 30 days, today included, are among them.
  function daysOfLast30(now, days) {
    var n = 0;
    for (var j = 0; j < 30; j++) if (days[localDateStr(dayAt(now, -j))]) n++;
    return n;
  }
  function dayAt(now, offset) { var d = store.studyDate(now); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + offset); return d; }
  function weekStartDate(now) { var d = dayAt(now, 0); d.setDate(d.getDate() - ((d.getDay() - weekStart() + 7) % 7)); return d; }
  var plural = window.RaumeStudy.shared.plural;

  // What the pop-up and Stats' Words header call the chosen tables.
  function scopeNames(scope) {
    var tc = window.RaumeStudy.tableCustom, cz = window.RaumeStudy.customize;
    var byId = {};
    sched.studyTables().forEach(function (t) { byId[t.id] = t; });
    function tableName(id) { return (tc && tc.nameOf(id)) || (byId[id] ? byId[id].title : id); }
    // One table's lessons read as one name: "Class · Lessons 1, 2".
    var lessonsOf = {}, out = [];
    scope.forEach(function (id) {
      var ls = sched.scopeLesson(id);
      if (ls) (lessonsOf[ls.table] = lessonsOf[ls.table] || []).push(ls.n);
    });
    scope.forEach(function (id) {
      var lv = sched.scopeLevel(id), ls = sched.scopeLesson(id);
      if (lv != null) out.push(cz && cz.levelName ? cz.levelName(lv) : "N" + lv + " words");
      else if (!ls) out.push(tableName(id));
      else if (lessonsOf[ls.table]) {
        var ns = lessonsOf[ls.table];
        out.push(tableName(ls.table) + " · " + (ns.length === 1 ? "Lesson " : "Lessons ") + ns.join(", "));
        delete lessonsOf[ls.table];
      }
    });
    return out;
  }
  // The class tables in study whose words carry lessons, for the pop-up.
  function lessonTables() {
    return sched.studyTables().map(function (t) { return { id: t.id, nums: sched.studyLessons(t.id) }; })
      .filter(function (t) { return t.nums.length; });
  }
  var LIST_TILE_GLYPH = '<svg class="si" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 7h12M6 12h12M6 17h8"/></svg>';
  var UPDOWN_GLYPH = window.RaumeStudy.shared.chevron("updown");
  // Several picked: "2 tables", "2 JLPT levels", "1 table, 2 JLPT levels";
  // a table's lessons count as that table.
  function scopeCount(scope) {
    var levels = scope.filter(function (id) { return sched.scopeLevel(id) != null; }).length, tables = scopeNames(scope).length - levels;
    return [tables && plural(tables, "table"), levels && plural(levels, "JLPT level")].filter(Boolean).join(", ");
  }
  function scopeButtonHtml(scope) {
    var names = scopeNames(scope), cz = window.RaumeStudy.customize;
    var ls = sched.scopeLesson(scope[0]), oneId = names.length === 1 && sched.scopeLevel(scope[0]) == null ? (ls ? ls.table : scope[0]) : null;
    var one = oneId ? (window.RaumeStudy.data.vocabularyTables || []).filter(function (t) { return String(t.id) === oneId; })[0] : null;
    var label = !scope.length ? "All tables" : names.length === 1 ? names[0] : scopeCount(scope);
    var tile = one && cz && cz.tableTileHtml ? cz.tableTileHtml(one) : '<span class="tpick-tile" aria-hidden="true">' + LIST_TILE_GLYPH + "</span>";
    return '<button type="button" class="cv-table-btn fc-home-tables" id="fcDashTables" aria-haspopup="dialog" aria-label="' + esc("Tables: " + label) + '">' +
      tile + '<span class="cv-table-name">' + esc(label) + '</span><span class="cv-table-chev">' + UPDOWN_GLYPH + "</span></button>";
  }
  function scopeText(scope) {
    var names = scopeNames(scope);
    return !scope.length ? "All my tables" : names.length < 3 ? names.join(", ") : scopeCount(scope);
  }
  function openScopeSheet() {
    var cz = window.RaumeStudy.customize;
    if (!cz || !cz.openTablesSheet) return;
    var levels = sched.studyLevels();
    cz.openTablesSheet({
      title: "Tables",
      ids: sched.studyTables().map(function (t) { return t.id; }),
      levels: levels.length > 1 ? levels : [],
      lessons: lessonTables(),
      selected: sched.studyScope(),
      onDone: function (list) { store.setDashTables(list); rerender(); }
    });
  }

  // Stats, Words: a word count -- tile and name, the number in its hue, "of 480
  // words" and a thin bar of its share. Studied and Mastered open the words
  // they count (renderWordList): the whole card is the button, a chevron by
  // its name says so, and at 0 there's nothing to open.
  // Under them, a row for each skill: how many words hold it, of the words
  // it's asked of (Read: words with kanji). Mastered is Meaning and Say.
  var WORD_STATS = [["learned", "Studied"], ["mastered", "Mastered"], ["left", "Still to learn"]];
  var SKILL_STATS = [["meaning", "Meaning"], ["say", "Say"], ["read", "Read"]];
  // `note`: Mastered's words marked Known by hand, apart from those earned,
  // on its title line.
  function wordStatHtml(k, n, total, note) {
    var opens = n > 0 && (k[0] === "learned" || k[0] === "mastered"), tag = opens ? "button" : "div";
    return "<" + tag + (opens ? ' type="button" data-word-list="' + k[0] + '"' : "") +
      ' class="fc-viz-card fc-word-stat" data-tile="' + TITLE_TILES[k[1]][0] + '">' +
      vizTitle(k[1], note || "", opens ? window.RaumeStudy.shared.chevron("right", "list-chev") : "") +
      '<div class="fc-word-figures"><span class="fc-home-num">' + n + '</span><span class="fc-home-sub">of ' + plural(total, "word") + "</span></div>" +
      progressBarHtml(n, total, k[1] + ": " + n + " of " + total) + "</" + tag + ">";
  }
  // The Studied and Mastered screens (pushed from their cards): every word
  // the count holds, in raume's own table, A-Z. One line over it: the tables
  // it follows, how many words, and Print, which prints it as any table.
  function renderWordList(panel, which) {
    if (!panel) return;
    var ids = wordLists()[which], V = window.RaumeStudy.vocab;
    var rows = ids.map(getRawVocabRow).filter(Boolean);
    var name = WORD_STATS.filter(function (k) { return k[0] === which; })[0][1];
    if (!rows.length) { panel.innerHTML = '<p class="fc-note">No words here yet.</p>'; return; }
    panel.innerHTML = '<div class="fc-wordlist-head"><p class="fc-home-sub">' + esc(plural(rows.length, "word") + " · " + scopeText(sched.studyScope())) + "</p>" +
      '<button type="button" class="done-btn fc-plain" id="fcWordsPrint">Print</button></div>' +
      '<div id="fcWordList">' + V.buildVocabSection({ id: "words-" + which, title: name + " words", rows: rows, controls: { print: true } }) + "</div>";
    var host = document.getElementById("fcWordList");
    V.refreshKnownRows(host);
    if (V.applyColVisibility) V.applyColVisibility();
    document.getElementById("fcWordsPrint").addEventListener("click", function () { host.querySelector(".print-one").click(); });
  }
  // Today's words: practised of the day's, Continue beside them, and the
  // wrap-up's bar under both -- a segment a word, missed then right, the
  // rest still to come. More words than segments fit (TODAY_SEGMENTS at
  // 375px): one bar with the same shares. Nothing due, the grey note takes
  // Continue's place. Last, a grey line for the words waiting outside the
  // chosen tables: only said, so it isn't part of the card's tap.
  var TODAY_SEGMENTS = 44;
  // A study card's one button: Start until I've practised that day, then
  // Continue -- one rule for today's words and Kana.
  function goLabel(started) { return started ? "Continue" : "Start"; }
  function todayCardHtml(now, t) {
    var missed = missedWords(now), bad = Object.keys(t.done).filter(function (k) { return missed[k]; }).length;
    var label = t.practised + " of " + t.total + " practised today" + (bad ? ", " + bad + " missed" : "");
    var segs = [], bar = "";
    for (var i = 0; i < t.total && t.total <= TODAY_SEGMENTS; i++) {
      segs.push('<i class="' + (i < bad ? "fc-done-seg-missed" : i < t.practised ? "fc-done-seg-right" : "fc-done-seg-left") + '"></i>');
    }
    if (segs.length) bar = '<div class="fc-done-bar" role="img" aria-label="' + esc(label) + '">' + segs.join("") + "</div>";
    else if (t.total) {
      var part = function (cls, from, n) { return n ? '<rect class="' + cls + '" x="' + (from / t.total * 100) + '" y="0" width="' + (n / t.total * 100) + '" height="6"></rect>' : ""; };
      bar = '<svg class="fc-bar" viewBox="0 0 100 6" preserveAspectRatio="none" role="img" aria-label="' + esc(label) + '"><rect class="fc-bar-track" x="0" y="0" width="100" height="6"></rect>' +
        part("fc-done-seg-missed", 0, bad) + part("fc-done-seg-right", bad, t.practised - bad) + "</svg>";
    }
    var outside = sched.readyOutside(now);
    return '<div class="fc-viz-card fc-home-today' + (t.cards > 0 ? " fc-home-today-go" : "") + '">' +
      '<div class="fc-today-row"><div><p class="fc-today-num">' + t.practised + (t.total ? '<span class="fc-done-of"> / ' + t.total + "</span>" : "") +
      '</p><p class="fc-home-sub">' + (t.total === 1 ? "word" : "words") + " today" + (t.backlog ? " · new words paused" : "") + "</p></div>" +
      (t.cards > 0 ? '<button type="button" class="fc-btn fc-btn-primary fc-btn-block fc-home-go" id="fcStudyNow">' + goLabel(t.practised > 0) + "</button>" :
        '<p class="fc-home-sub fc-today-note">' + (t.total ? "All done · more tomorrow" : "Nothing due · more tomorrow") + "</p>") +
      "</div>" + bar +
      (outside ? '<p class="fc-home-sub fc-today-outside">' + outside + " more due outside this selection</p>" : "") + "</div>";
  }
  // The rings: each table its icon inside the ring its Vocabulary row wears,
  // larger, with how many of its words are still to practise today; my class
  // table alone, a ring a lesson. Tables keep Vocabulary's own order, so each
  // has its place. Past RINGS_MAX tables, Today | All: today's alone, or
  // every one. A word in two tables, or two lessons, is to do in both rings,
  // so they can add up to more than the day's words.
  var RINGS_MAX = 9, ringsAll = false;
  function orderedStudyTables() {
    var V = window.RaumeStudy.vocab, has = {}, by = { vocabulary: {}, kanji: {} }, out = [];
    sched.studyTables().forEach(function (t) { has[t.id] = true; });
    (window.RaumeStudy.data.vocabularyTables || []).forEach(function (t) {
      if (!has[String(t.id)]) return;
      var g = by[V.sectionOf(t.category)], c = t.category || "Tables";
      (g[c] = g[c] || []).push(t);
    });
    Object.keys(by).forEach(function (sec) {
      V.orderedCategoryNames(Object.keys(by[sec]), sec).forEach(function (c) { out = out.concat(V.orderTables(c, by[sec][c])); });
    });
    return out;
  }
  function tableRings(scope, today) {
    var V = window.RaumeStudy.vocab, index = getVocabIndex(), state = V.wordStateTest(), isHidden = V.hiddenWordTest();
    var inTables = {}, levels = false, due = today.due, done = today.done;
    scope.forEach(function (id) {
      var ls = sched.scopeLesson(id);
      if (ls) inTables[ls.table] = true;
      else if (sched.scopeLevel(id) == null) inTables[id] = true;
      else levels = true;
    });
    var tables = orderedStudyTables();
    // With levels chosen, a ring holds the chosen words, not the whole table;
    // every copy's table gets one, so a table of copies isn't left out.
    var inScope = sched.scopeTest(scope);
    if (levels) studyableCards().forEach(function (c) { var e = index[c.vocabId]; if (inScope(e)) inTables[String(e.tableId)] = true; });
    if (scope.length) tables = tables.filter(function (t) { return inTables[String(t.id)]; });
    function ring(t, rows, lesson) {
      var p = { total: 0, known: 0, tricky: 0, learning: 0, "new": 0, due: 0, today: false };
      rows.forEach(function (r) {
        var e = index[r.id];
        if (!e || !inScope(e) || isHidden(r.id)) return;
        p.total++; p[state(r.id)]++;
        if (due[e.wordKey]) p.due++;
        if (due[e.wordKey] || done[e.wordKey]) p.today = true;
      });
      return { table: t, lesson: lesson, p: p };
    }
    var one = tables.length === 1 && !levels ? tables[0] : null, lessons = {}, rest = [];
    if (one) one.rows.forEach(function (r) {
      if (!r.lessons || !r.lessons.length) { rest.push(r); return; }
      r.lessons.forEach(function (n) { (lessons[n] = lessons[n] || []).push(r); });
    });
    // Lessons picked: their rings alone, not one for every lesson a picked
    // word also sits in.
    var picked = one ? scope.map(sched.scopeLesson).filter(function (l) { return l && l.table === String(one.id); }).map(function (l) { return Number(l.n); }) : [];
    var nums = Object.keys(lessons).map(Number).filter(function (n) { return !picked.length || picked.indexOf(n) !== -1; }).sort(function (a, b) { return a - b; });
    if (!nums.length) return tables.map(function (t) { return ring(t, t.rows, null); });
    // Words of no lesson get a ring once there's something to show in it.
    var other = ring(one, rest, 0), inPlay = !picked.length && (other.p.today || other.p["new"] < other.p.total);
    return nums.map(function (n) { return ring(one, lessons[n], n); }).concat(inPlay ? [other] : [])
      .filter(function (r) { return r.p.total; });   // a lesson all hidden has none
  }
  function ringHtml(r) {
    var V = window.RaumeStudy.vocab, tc = window.RaumeStudy.tableCustom, t = r.table, p = r.p, studied = p.total - p["new"];
    var name = r.lesson ? "Lesson " + r.lesson : r.lesson === 0 ? "No lesson" : V.tableTitle(t.id, t.title);
    var sub = p.due ? p.due + " due today" : studied ? studied + " of " + p.total : p.total + " new";
    // Nothing to open: a table left out of the reference, or the words of no
    // lesson, which Filter can't pick out.
    var opens = r.lesson !== 0 && !(tc && tc.isHidden(t.id)), tag = opens ? "button" : "div";
    return "<li><" + tag + (opens ? ' type="button" data-ring-table="' + esc(String(t.id)) + '"' + (r.lesson ? ' data-ring-lesson="' + r.lesson + '"' : "") : "") + ' class="fc-tring">' +
      '<span class="fc-tring-face"><span class="table-ring" role="img" aria-label="' + esc(p.known + " of " + p.total + " known, " + p.tricky + " tricky, " + p.learning + " learning") + '">' + V.ringInner(p) + "</span>" +
      '<span class="list-tile" data-tile="' + esc(V.tableTile(t.id, t.category)) + '" aria-hidden="true">' +
      (r.lesson ? '<span class="fc-tring-n">' + r.lesson + "</span>" : '<span class="fc-tring-icon">' + (V.tableIconValue(t.id) ? V.tableIconGlyph(t.id) : LIST_TILE_GLYPH) + "</span>") + "</span></span>" +
      '<span class="fc-tring-name">' + esc(name) + '</span><span class="fc-tring-sub">' + sub + "</span></" + tag + "></li>";
  }
  function ringsHtml(scope, today) {
    var rings = tableRings(scope, today), now = rings.filter(function (r) { return r.p.today; });
    var split = rings.length > RINGS_MAX && now.length && now.length < rings.length;
    var shown = split && !ringsAll ? now : rings;
    return (split ? '<div class="seg fc-trings-seg" role="group" aria-label="Tables shown">' + [["today", "Today"], ["all", "All"]].map(function (o) {
      return '<button type="button" data-rings="' + o[0] + '" aria-pressed="' + ((o[0] === "all") === ringsAll) + '">' + o[1] + "</button>";
    }).join("") + "</div>" : "") +
      '<div class="fc-viz-card"><ul class="fc-trings' + (shown.length > 6 ? " fc-trings-many" : "") + '">' + shown.map(ringHtml).join("") + "</ul></div>";
  }
  function bindRings(panel) {
    panel.querySelectorAll("[data-rings]").forEach(function (b) {
      b.addEventListener("click", function () { ringsAll = b.dataset.rings === "all"; rerender(); });
    });
    panel.querySelectorAll("[data-ring-table]").forEach(function (b) {
      b.addEventListener("click", function () {
        window.RaumeStudy.vocab.openTableFromPractice(b.dataset.ringTable, b.dataset.ringLesson ? [Number(b.dataset.ringLesson)] : null);
      });
    });
  }
  // Stats, Words: the counts, the streak beside the week and the last 30
  // days, for the tables the Dashboard's pop-up chose, named in the header.
  function wordsHtml(now) {
    var scope = sched.studyScope(), words = wordCounts(), counts = wordsByDay(sched.scopeTest(scope));
    if (!words.total) return "";
    return '<h3 class="fc-dash-head">Words · ' + esc(scopeText(scope)) + '</h3><div class="fc-home">' +
      '<div class="fc-home-words">' +
      wordStatHtml(WORD_STATS[0], words.learned, words.total) +
      wordStatHtml(WORD_STATS[1], words.mastered, words.total, words.byHand ? words.byHand + " by hand" : "") +
      wordStatHtml(WORD_STATS[2], words.total - words.learned, words.total) + "</div>" +
      '<div class="fc-home-words">' + SKILL_STATS.map(function (k) { return wordStatHtml(k, words.skills[k[0]][0], words.skills[k[0]][1]); }).join("") + "</div>" +
      '<div class="fc-viz-card fc-home-split">' + streakHtml(now, practisedDays(now), scope.length > 0) + weekBarsHtml(now, counts) + "</div>" +
      monthHtml(now, counts) + "</div>";
  }
  // This week as seven day squares, today outlined until I've practised.
  function weekSquaresHtml(now, days, letters) {
    var todayStr = localDateStr(now), start = weekStartDate(now), squares = [];
    for (var i = 0; i < 7; i++) {
      var d = new Date(start); d.setDate(start.getDate() + i);
      var key = localDateStr(d);
      var state = key > todayStr ? "future" : days[key] ? "done" : key === todayStr ? "today" : "missed";
      squares.push('<li class="fc-home-day fc-home-day-' + state + '"><span class="fc-home-sq" role="img" aria-label="' +
        esc(dateText(d, { weekday: "long" }) + ": " + (state === "done" ? "practised" : state === "future" ? "still to come" : state === "today" ? "not yet" : "not practised")) + '"></span>' +
        (letters ? '<span class="fc-home-letter" aria-hidden="true">' + esc(dateText(d, { weekday: "narrow" })) + "</span>" : "") + "</li>");
    }
    return '<ol class="fc-home-week" aria-label="This week">' + squares.join("") + "</ol>";
  }
  // The Dashboard's streak: one row, the days in a row and this week. Every
  // table counts; its longest run and the last 30 days are on Stats.
  function runHtml(now, days) {
    return '<div class="fc-viz-card fc-home-run" data-tile="orange">' + vizTitle("Streak", "", "", plural(liveStreak(now), "day")) + weekSquaresHtml(now, days) + "</div>";
  }
  // Stats, Words, left half: the streak -- days in a row, my longest run,
  // this week's squares and the last 30 days. Every table counts: a day is
  // a day.
  function streakHtml(now, days, filtered) {
    var settings = getCache().settings, streak = liveStreak(now), best = Math.max(settings.longest_streak || 0, streak), last30 = daysOfLast30(now, days);
    return '<div class="fc-home-half fc-home-streak" data-tile="orange">' + vizTitle("Streak", filtered ? "Counts every table" : "") +
      '<p class="fc-home-figure"><span class="fc-home-num">' + streak + '</span><span class="fc-home-unit">' + (streak === 1 ? "day" : "days") + " in a row</span></p>" +
      '<p class="fc-home-sub">Longest run: ' + plural(best, "day") + "</p>" +
      weekSquaresHtml(now, days, true) +
      '<p class="fc-home-sub">' + last30 + " of the last 30 days practised</p></div>";
  }
  // Right half: words practised each day, last week's bar beside this
  // week's -- the same days, the same count. The bars stretch to the
  // height the streak beside them takes, never taller; the legend carries
  // each week's total.
  function weekBarsHtml(now, counts) {
    var start = weekStartDate(now), todayStr = localDateStr(now);
    var cols = [], max = 1, sums = [0, 0];
    for (var i = 0; i < 7; i++) {
      var d = new Date(start); d.setDate(start.getDate() + i);
      var prev = new Date(d); prev.setDate(d.getDate() - 7);
      var key = localDateStr(d);
      var a = counts[localDateStr(prev)] || 0, b = key > todayStr ? null : (counts[key] || 0);
      sums[0] += a; sums[1] += b || 0;
      max = Math.max(max, a, b || 0);
      cols.push({ a: a, b: b, letter: dateText(d, { weekday: "narrow" }), name: dateText(d, { weekday: "long" }) });
    }
    var H = 84, bars = cols.map(function (c, i) {
      var x = i * 40 + 6;
      var bar = function (v, dx, cls) {
        var h = v ? Math.max(3, Math.round(v / max * H)) : 0;
        return h ? '<rect class="' + cls + '" x="' + (x + dx) + '" y="' + (H - h) + '" width="13" height="' + h + '" rx="2"/>' : "";
      };
      return bar(c.a, 0, "fc-home-bar-last") + (c.b == null ? "" : bar(c.b, 15, "fc-home-bar-this"));
    }).join("");
    var label = cols.map(function (c) { return c.name + ": " + c.a + " last week" + (c.b == null ? "" : ", " + c.b + " this week"); }).join("; ");
    return '<div class="fc-home-half fc-home-chart">' + vizTitle("Words practised each day") +
      '<div class="fc-home-bars-wrap"><svg class="fc-home-bars" viewBox="0 0 280 ' + H + '" preserveAspectRatio="none" role="img" aria-label="' + esc(label) + '">' +
      '<line class="fc-home-base" x1="0" y1="' + (H - 0.5) + '" x2="280" y2="' + (H - 0.5) + '" vector-effect="non-scaling-stroke"/>' + bars + "</svg></div>" +
      '<ol class="fc-home-letters" aria-hidden="true">' + cols.map(function (c) { return "<li>" + esc(c.letter) + "</li>"; }).join("") + "</ol>" +
      '<ul class="fc-home-legend"><li class="fc-home-key-last">Last week ' + sums[0] + '</li><li class="fc-home-key-this">This week ' + sums[1] + "</li></ul></div>";
  }
  // Under them: the last 30 days, a square a day in four steps of lilac; the
  // scale shares the title's row.
  function monthHtml(now, counts) {
    var max = 0, total = 0, cells = [];
    for (var i = 29; i >= 0; i--) {
      var d = dayAt(now, -i), n = counts[localDateStr(d)] || 0;
      max = Math.max(max, n); total += n;
      cells.push({ d: d, n: n });
    }
    return '<div class="fc-viz-card fc-home-month">' +
      '<div class="fc-home-month-head">' + vizTitle("Last 30 days", plural(total, "word")) +
      '<p class="fc-home-scale" aria-hidden="true">Fewer<span class="fc-home-cell" data-level="1"></span><span class="fc-home-cell" data-level="2"></span>' +
      '<span class="fc-home-cell" data-level="3"></span><span class="fc-home-cell" data-level="4"></span>More</p></div>' +
      '<ol class="fc-home-grid">' + cells.map(function (c) {
        var lv = c.n && max ? Math.min(4, Math.ceil(c.n / max * 4)) : 0;
        return '<li class="fc-home-cell" data-level="' + lv + '" role="img" aria-label="' +
          esc(dateText(c.d, { weekday: "short", month: "short", day: "numeric" }) + ": " + plural(c.n, "word")) + '"></li>';
      }).join("") + "</ol></div>";
  }

  // The streak: days in a row, as data-ops recordStudyActivity keeps it.
  // The week starts where the locale's does (Monday when it can't say).
  function weekStart() {
    try {
      var loc = new Intl.Locale(navigator.language || "en");
      var info = loc.getWeekInfo ? loc.getWeekInfo() : loc.weekInfo;
      if (info && info.firstDay) return info.firstDay % 7;
    } catch (e) { /* older engines */ }
    return 1;
  }
  // The streak as it stands today: a run that ended before yesterday is 0,
  // not the number it reached.
  function liveStreak(now) {
    var s = getCache().settings, last = s.last_study_date;
    var since = last ? store.dayNumber(localDateStr(now)) - store.dayNumber(last) : NaN;
    return since >= -1 && since <= 1 ? (s.current_streak || 0) : 0;
  }
  // Days with a finished puzzle or game, or a kana review (each kana card's
  // latest -- its history lives on the account) -- the study days the
  // review log doesn't hold.
  function studyDaysBeyondReviews() {
    var days = [], F = window.RaumeStudy.flashcards;
    if (F.puzzleRuns) F.puzzleRuns.all().forEach(function (r) { if (!r.ended) days.push(localDateStr(new Date(r.at))); });
    if (F.kana && F.kana.studyDays) days = days.concat(F.kana.studyDays());
    return days;
  }

  // --- Dashboard: the N5 journey, awards and highlights -------------------
  // Where I stand in Kana, Kanji and Words; the awards to collect (each
  // celebrated once: its id is noted the day it's earned); and one
  // Highlights row only when there's real news. All derived from what the
  // app already keeps, except the journey record (getCache().journey: every
  // word ever mastered, so forgetting one never takes a word award back).
  // The kanji (the vocab-kanji tables) and how many are marked Known; with
  // a level, only that level's (the kanji awards are the N5 set's).
  function kanjiCounts(level) {
    var kk = window.RaumeStudy.knownKanji;
    if (!kk) return null;
    var ids = [];
    (window.RaumeStudy.data.vocabularyTables || []).forEach(function (t) {
      if (t.tableClass === "vocab-kanji") t.rows.forEach(function (r) { if (r.id && (!level || r.jlpt === level)) ids.push(r.id); });
    });
    if (!ids.length) return null;
    return { known: ids.filter(function (id) { return kk.isKnown(id); }).length, total: ids.length };
  }
  // Each award: id, kind (the Awards screen's group), the value it's judged
  // on, its goal ("all" = that value's own total), name, what it's for, hue
  // and glyph (an AWARD_GLYPHS key, or a character). A retired award
  // (RETIRED_AWARDS) is never earned again, but one already earned stays on
  // the shelf as earned, marked Retired -- a record never quietly goes.
  var AWARD_GLYPHS = {
    streak: '<path d="M9 16c2.8 0 4.5-1.9 4.5-4.3 0-2.9-2.4-4.3-3.2-7.2-.9 1.6-1.3 2.6-1.3 3.9-.9-.6-1.4-1.4-1.6-2.4C6 7.4 4.5 9.2 4.5 11.7 4.5 14.1 6.2 16 9 16Z"/>',
    reviews: '<circle cx="9" cy="9" r="6.5"/><path d="M6.2 9.2l2 2 3.8-4.1"/>',
    words: '<path d="M9 2.5l2 4.3 4.6.5-3.4 3.1 1 4.6L9 12.6 4.8 15l1-4.6-3.4-3.1 4.6-.5z"/>',
    puzzles: '<rect x="3" y="3" width="12" height="12" rx="1.5"/><path d="M3 9h12M9 3v12"/>',
    games: '<rect x="3" y="3" width="5" height="5" rx="1"/><rect x="10" y="3" width="5" height="5" rx="1"/><rect x="3" y="10" width="5" height="5" rx="1"/><rect x="10" y="10" width="5" height="5" rx="1"/>',
    pace: '<path d="M10 2.5 4.5 10H9l-1 5.5L13.5 8H9z"/>',
    ear: '<path d="M3.5 7v4h2.8L10 14V4L6.3 7z"/><path d="M12.4 6.6a3.4 3.4 0 0 1 0 4.8M14.3 4.8a6 6 0 0 1 0 8.4"/>',
    table: '<rect x="3" y="3.5" width="12" height="11" rx="1.5"/><path d="M3 7.5h12M3 11h12M7.5 7.5v7"/>',
    recall: '<circle cx="9" cy="9" r="6.5"/><circle cx="9" cy="9" r="3.2"/><circle cx="9" cy="9" r=".7" fill="currentColor"/>',
    days: '<rect x="3" y="4" width="12" height="11" rx="1.5"/><path d="M3 7.5h12M6.2 2.5V5M11.8 2.5V5M6.5 11.2l1.7 1.6 3.2-3.2"/>',
    tamed: '<path d="M9 2.5 14.5 4.5v4.2c0 3.3-2.3 5.6-5.5 6.8-3.2-1.2-5.5-3.5-5.5-6.8V4.5z"/><path d="M6.5 8.8l1.8 1.8 3.3-3.5"/>',
    chain: '<path d="M7.6 10.4a2.8 2.8 0 0 0 4 0l2.2-2.2a2.8 2.8 0 0 0-4-4l-.9.9"/><path d="M10.4 7.6a2.8 2.8 0 0 0-4 0L4.2 9.8a2.8 2.8 0 0 0 4 4l.9-.9"/>',
    quiz: '<path d="M6.2 6.6a2.8 2.8 0 1 1 4.3 2.4c-1 .6-1.5 1.1-1.5 2.2"/><path d="M9 14.3h.01"/>',
    awards: '<circle cx="9" cy="7" r="4.5"/><path d="M6.6 10.8 5.5 16 9 14.2l3.5 1.8-1.1-5.2"/>'
  };
  function A(id, kind, metric, goal, name, what, hue, glyph) {
    return { id: id, kind: kind, metric: metric, goal: goal, name: name, what: what, hue: hue, glyph: glyph };
  }
  var AWARDS = [
    A("streak-3", "streak", "streak", 3, "3-day streak", "Study three days in a row.", "orange", "streak"),
    A("streak-7", "streak", "streak", 7, "7-day streak", "Study seven days in a row.", "orange", "streak"),
    A("streak-14", "streak", "streak", 14, "14-day streak", "Study 14 days in a row.", "orange", "streak"),
    A("streak-30", "streak", "streak", 30, "30-day streak", "Study 30 days in a row.", "orange", "streak"),
    A("streak-60", "streak", "streak", 60, "60-day streak", "Study 60 days in a row.", "orange", "streak"),
    A("streak-100", "streak", "streak", 100, "100-day streak", "Study 100 days in a row.", "orange", "streak"),
    A("streak-365", "streak", "streak", 365, "A year in a row", "Study 365 days in a row.", "orange", "streak"),
    A("days-20", "streak", "days", 20, "20 days in a month", "Study on 20 of the last 30 days — in any order, so a missed day is fine.", "orange", "days"),
    A("reviews-100", "reviews", "reviews", 100, "100 reviews", "Complete 100 flashcard reviews.", "blue", "reviews"),
    A("reviews-1000", "reviews", "reviews", 1000, "1,000 reviews", "Complete 1,000 flashcard reviews.", "blue", "reviews"),
    A("reviews-5000", "reviews", "reviews", 5000, "5,000 reviews", "Complete 5,000 flashcard reviews.", "blue", "reviews"),
    A("reviews-10000", "reviews", "reviews", 10000, "10,000 reviews", "Complete 10,000 flashcard reviews.", "blue", "reviews"),
    A("reviews-25000", "reviews", "reviews", 25000, "25,000 reviews", "Complete 25,000 flashcard reviews.", "blue", "reviews"),
    A("recall-90", "reviews", "recall", 1, "Steady recall", "Remember 90% of the cards already in review over the last 30 days, across 100 such reviews or more.", "indigo", "recall"),
    A("words-10", "words", "words", 10, "10 words mastered", "Master ten words in flashcards — Meaning and Say each held. Words marked Known by hand don’t count.", "green", "words"),
    A("words-25", "words", "words", 25, "25 words mastered", "Master 25 words.", "green", "words"),
    A("words-100", "words", "words", 100, "100 words mastered", "Master 100 words.", "green", "words"),
    A("words-300", "words", "words", 300, "300 words mastered", "Master 300 words.", "green", "words"),
    A("words-500", "words", "words", 500, "500 words mastered", "Master 500 words.", "green", "words"),
    A("words-1000", "words", "words", 1000, "1,000 words mastered", "Master 1,000 words.", "green", "words"),
    A("words-n5", "words", "n5", "all", "Every N5 word", "Master every N5 word in the Vocabulary tables in flashcards.", "green", "words"),
    A("tamed-10", "words", "tamed", 10, "10 hard words won", "Master ten words I had forgotten twice or more.", "indigo", "tamed"),
    A("tamed-50", "words", "tamed", 50, "50 hard words won", "Master 50 words I had forgotten twice or more.", "indigo", "tamed"),
    A("tables-1", "words", "tables", 1, "A table known", "Master every word in one Vocabulary table in flashcards. Words marked Known by hand don’t count.", "green", "table"),
    A("tables-5", "words", "tables", 5, "5 tables known", "Master every word in five Vocabulary tables.", "green", "table"),
    A("tables-15", "words", "tables", 15, "15 tables known", "Master every word in 15 Vocabulary tables.", "green", "table"),
    A("tables-30", "words", "tables", 30, "30 tables known", "Master every word in 30 Vocabulary tables.", "green", "table"),
    A("lessons-1", "words", "lessons", 1, "A lesson known", "Master every word of one lesson in a class table, in flashcards.", "teal", "table"),
    A("lessons-3", "words", "lessons", 3, "3 lessons known", "Master every word of three lessons.", "teal", "table"),
    A("kana-hiragana", "kana", "hiragana", "all", "Hiragana", "Study every hiragana at least once in Kana — gojūon, dakuten, handakuten and yōon.", "orange", "あ"),
    A("kana-katakana", "kana", "katakana", "all", "Katakana", "Study every katakana at least once in Kana — gojūon, dakuten, handakuten and yōon.", "orange", "ア"),
    A("kana-hiragana-known", "kana", "hiraganaKnown", "all", "Hiragana by heart", "Know every hiragana — each remembered three weeks, and right again a day or more after the answer before.", "orange", "あ"),
    A("kana-katakana-known", "kana", "katakanaKnown", "all", "Katakana by heart", "Know every katakana — each remembered three weeks, and right again a day or more after the answer before.", "orange", "ア"),
    A("kanji-25", "kanji", "kanji", 25, "25 kanji known", "Mark 25 N5 kanji as Known in the Kanji section.", "amber", "字"),
    A("kanji-50", "kanji", "kanji", 50, "50 kanji known", "Mark 50 N5 kanji as Known.", "amber", "字"),
    A("kanji-all", "kanji", "kanji", "all", "Every N5 kanji", "Mark every N5 kanji as Known.", "amber", "字"),
    A("kanji-n4-25", "kanji", "kanjiN4", 25, "25 N4 kanji known", "Mark 25 N4 kanji as Known.", "clay", "字"),
    A("kanji-n4-all", "kanji", "kanjiN4", "all", "Every N4 kanji", "Mark every N4 kanji as Known.", "clay", "字"),
    A("written-25", "kanji", "written", 25, "25 kanji written", "Write 25 N5 kanji from memory — each in a word on an English → Japanese (kanji) card, learnt.", "amber", "書"),
    A("written-all", "kanji", "written", "all", "Every N5 kanji written", "Write every N5 kanji from memory on English → Japanese (kanji) cards.", "amber", "書"),
    A("puzzles-1", "puzzles", "puzzles", 1, "First puzzle", "Solve a crossword or word search.", "teal", "puzzles"),
    A("puzzles-10", "puzzles", "puzzles", 10, "10 puzzles", "Solve ten puzzles.", "teal", "puzzles"),
    A("puzzles-50", "puzzles", "puzzles", 50, "50 puzzles", "Solve 50 puzzles.", "teal", "puzzles"),
    A("puzzles-100", "puzzles", "puzzles", 100, "100 puzzles", "Solve 100 puzzles.", "teal", "puzzles"),
    A("unaided-1", "puzzles", "unaided", 1, "No hints", "Solve a puzzle of eight words or more without a hint.", "indigo", "puzzles"),
    A("unaided-10", "puzzles", "unaided", 10, "10 without hints", "Solve ten puzzles of eight words or more without a hint.", "indigo", "puzzles"),
    A("games-1", "games", "games", 1, "First game", "Finish a game.", "purple", "games"),
    A("games-10", "games", "games", 10, "10 games", "Finish ten games.", "purple", "games"),
    A("games-50", "games", "games", 50, "50 games", "Finish 50 games.", "purple", "games"),
    A("games-100", "games", "games", 100, "100 games", "Finish 100 games.", "purple", "games"),
    A("games-four", "games", "gameKinds", 4, "Four games", "Finish Match, Listening, Word chain and Sentences at least once each.", "purple", "games"),
    A("games-pace", "games", "pace", 1, "Quick hands", "Finish a whole Match game at under two seconds a pair.", "indigo", "pace"),
    A("games-ear", "games", "ear", 1, "Perfect ear", "Get every word right in a whole Listening game.", "blue", "ear"),
    A("games-chain", "games", "chain", 1, "Unbroken chain", "Get every word right in a whole Word chain of ten or more, without a hint.", "teal", "chain"),
    A("games-sentences", "games", "sentences", 1, "Perfect sentences", "Get every sentence right in a whole Sentences game of ten or more.", "green", "reviews"),
    A("quiz-10", "quiz", "quizzes", 10, "10 quizzes", "Finish ten Quiz rounds.", "blue", "quiz"),
    A("quiz-perfect", "quiz", "quizPerfect", 1, "Full marks", "Get every question right first time in a Quiz of 20 or more.", "indigo", "recall")
  ];
  var RETIRED_AWARDS = { "puzzles-1": true, "games-1": true };
  var AWARD_KINDS = [["streak", "Streaks"], ["reviews", "Reviews"], ["words", "Words"], ["kana", "Kana"], ["kanji", "Kanji"], ["puzzles", "Puzzles"], ["games", "Games"], ["quiz", "Quiz"]];
  // What each award is judged on. Puzzles and games count from the whole log
  // (all(), not live()), so Reset stats never takes an award back; a game
  // ended early doesn't count. null = can't be judged here (hidden).
  function awardValues(now, stats, ever) {
    var pr = fc.puzzleRuns, kana = fc.kana && fc.kana.scriptProgress ? fc.kana : null, kj = kanjiCounts(5);
    var logged = pr ? pr.all().filter(function (r) { return !r.reset && !r.ended; }) : [];
    var runs = logged.filter(function (r) { return r.mode !== "quiz"; }), quizzes = logged.filter(function (r) { return r.mode === "quiz"; });
    var earned = earnedTest(), kn4 = kanjiCounts(4), n5 = (jlptCounts(earned) || []).filter(function (c) { return c.level === 5; })[0];
    // A whole round of one mode, at least `min` long, with nothing wrong.
    function flawless(mode, min) {
      return pr ? (logged.some(function (r) { return r.mode === mode && r.n >= min && r.right === r.n && !r.help; }) ? 1 : 0) : null;
    }
    var games = runs.filter(function (r) { return pr.isGameMode(r.mode); }), written = kanjiWritten();
    var hira = kana ? kana.scriptProgress("hiragana") : null, kata = kana ? kana.scriptProgress("katakana") : null;
    return {
      streak: Math.max(getCache().settings.longest_streak || 0, liveStreak(now)),
      reviews: stats.reviewsCompleted || 0, words: ever,
      hiragana: hira ? hira.started : null, hiraganaTotal: hira ? hira.total : 0,
      katakana: kata ? kata.started : null, katakanaTotal: kata ? kata.total : 0,
      kanji: kj ? kj.known : null, kanjiTotal: kj ? kj.total : 0,
      puzzles: pr ? runs.length - games.length : null, games: pr ? games.length : null,
      pace: pr ? (games.some(function (r) { return r.mode === "match" && r.n > 0 && r.ms / r.n < 2000; }) ? 1 : 0) : null,
      ear: flawless("listening", 1), chain: flawless("wordchain", 10), sentences: flawless("sentences", 10), quizPerfect: flawless("quiz", 20),
      gameKinds: pr ? ["match", "listening", "wordchain", "sentences"].filter(function (m) { return games.some(function (r) { return r.mode === m; }); }).length : null,
      unaided: pr ? runs.filter(function (r) { return !pr.isGameMode(r.mode) && r.n >= 8 && !r.help; }).length : null,
      quizzes: pr ? quizzes.length : null,
      days: daysOfLast30(now, practisedDays(now)), tamed: wordsTamed(), lessons: lessonsKnown(earned),
      n5: n5 ? n5.known : null, n5Total: n5 ? n5.total : 0,
      kanjiN4: kn4 ? kn4.known : null, kanjiN4Total: kn4 ? kn4.total : 0,
      hiraganaKnown: hira ? hira.known : null, hiraganaKnownTotal: hira ? hira.total : 0,
      katakanaKnown: kata ? kata.known : null, katakanaKnownTotal: kata ? kata.total : 0,
      tables: tablesKnown(earned), recall: recallHeld(now) ? 1 : 0,
      written: written ? written.n : null, writtenTotal: written ? written.total : 0
    };
  }
  // The awards count only what my reviews proved (masteredWords(true)): a
  // mark by hand makes a word Known on its row and ring, but it can come
  // off again, and an award never does. One vocab id -> true test.
  function earnedTest() {
    var hand = {}, m = sched.masteredVocab(getCache().cards, hand);
    return function (id) { return !!m[id] && !hand[id]; };
  }
  // Vocabulary tables with every word proved -- the rings' tables and rows
  // (js/vocab/interactions.js refreshTableRings), counted by `earned`.
  function tablesKnown(earned) {
    var V = window.RaumeStudy.vocab, p = V && V.tableProgress;
    if (!p) return null;
    var isHidden = V.hiddenWordTest();
    return (window.RaumeStudy.data.vocabularyTables || []).filter(function (t) {
      if (!p[String(t.id)]) return false;
      var rows = (t.rows || []).filter(function (r) { return r && r.id && !isHidden(r.id); });
      return rows.length > 0 && rows.every(function (r) { return earned(r.id); });
    }).length;
  }
  // Hard words won: mastered now, though a card of the word was forgotten
  // twice or more on the way.
  function wordsTamed() {
    var mastered = masteredWords(true);
    return wordTotal(studyableCards().filter(function (c) { return mastered[c.vocabId] && (c.lapses || 0) >= 2; })
      .map(function (c) { return c.vocabId; }));
  }
  // Lessons with every word proved (`earned`), as the Dashboard's lesson
  // rings group them. null (no award shown) without a class table in study.
  function lessonsKnown(earned) {
    var V = window.RaumeStudy.vocab;
    if (!V || !V.wordStateTest) return null;
    var by = {}, index = getVocabIndex(), isHidden = V.hiddenWordTest();
    orderedStudyTables().forEach(function (t) {
      t.rows.forEach(function (r) {
        if (!r.lessons || !r.lessons.length || !index[r.id] || isHidden(r.id)) return;
        var known = earned(r.id);
        r.lessons.forEach(function (n) { var k = t.id + "|" + n; by[k] = by[k] !== false && known; });
      });
    });
    var all = Object.keys(by);
    return all.length ? all.filter(function (k) { return by[k]; }).length : null;
  }
  // Recall held: of the reviews of cards already in review over the last 30
  // days (the day totals), 90% or more remembered, from 100 or more.
  // Read only once they're loaded -- never a fetch just for this.
  function recallHeld(now) {
    var days = isGuestMode() ? getCache().reviewDays : dayTotalsKey === totalsKey() ? dayTotals : null;
    if (!days) return false;
    var rv = 0, ok = 0;
    for (var i = 0; i < 30; i++) {
      var d = new Date(now); d.setDate(d.getDate() - i);
      var v = days[localDateStr(d)];
      if (v) { rv += v[1] || 0; ok += v[2] || 0; }
    }
    return rv >= 100 && ok / rv >= 0.9;
  }
  // N5 kanji written from memory: each one in a word whose English ->
  // Japanese (kanji) card has been learnt (in review now, or relearning
  // after it was).
  function kanjiWritten() {
    var n5 = {}, total = 0, seen = {}, n = 0, index = getVocabIndex();
    (window.RaumeStudy.data.vocabularyTables || []).forEach(function (t) {
      if (t.tableClass === "vocab-kanji") t.rows.forEach(function (r) { var ch = r.jp[0].kanji; if (r.jlpt === 5 && !n5[ch]) { n5[ch] = true; total++; } });
    });
    if (!total) return null;
    var cards = getCache().cards;
    Object.keys(cards).forEach(function (k) {
      var c = cards[k], e = c && c.direction === "en-wk" && (c.state === 2 || c.state === 3) && index[c.vocabId];
      (e && e.writeKanjiChars || []).forEach(function (ch) { if (n5[ch] && !seen[ch]) { seen[ch] = true; n++; } });
    });
    return { n: n, total: total };
  }
  function awardGoal(a, vals) { return a.goal === "all" ? vals[a.metric + "Total"] : a.goal; }
  // A retired award shows only once earned; any other, once it can be judged.
  function awardShown(a, vals, j) {
    return RETIRED_AWARDS[a.id] ? !!(j && j.awards[a.id]) : vals[a.metric] != null && awardGoal(a, vals) > 0;
  }
  // Notes words newly mastered and awards newly earned (today's date) into
  // the journey, saving -- and pushing to the account -- only on a change.
  function noteJourney(now, stats) {
    var c = getCache();
    if (!c.journey) c.journey = store.cleanJourney(null);
    var j = c.journey, today = localDateStr(now), changed = false;
    // A rating that can still be undone mustn't leave a word mastered or an
    // award behind: noted once it's released (releaseHeld).
    if (held) return { journey: j, vals: awardValues(now, stats, wordTotal(Object.keys(j.mastered))) };
    Object.keys(masteredWords(true)).forEach(function (v) { if (!j.mastered[v]) { j.mastered[v] = today; changed = true; } });
    var vals = awardValues(now, stats, wordTotal(Object.keys(j.mastered)));
    AWARDS.forEach(function (a) {
      if (!j.awards[a.id] && !RETIRED_AWARDS[a.id] && awardShown(a, vals) && vals[a.metric] >= awardGoal(a, vals)) { j.awards[a.id] = today; changed = true; }
    });
    if (changed) {
      store.saveCache();
      if (!isGuestMode() && dataOps.saveJourneyRemote) dataOps.saveJourneyRemote(j);
    }
    return { journey: j, vals: vals };
  }
  // The awards a finished game or puzzle earned: `log` notes it, with the
  // journey brought up to date just before, so an award due already is
  // never put down to it.
  function awardsEarnedBy(log) {
    if (!store.hasActiveSession()) { log(); return []; }
    var now = new Date(), before = Object.assign({}, noteJourney(now, sched.computeStats(now)).journey.awards);
    log();
    var after = noteJourney(now, sched.computeStats(now)).journey.awards;
    return AWARDS.filter(function (a) { return after[a.id] && !before[a.id]; });
  }
  // Them on the finish card: each medal with its name and what it's for.
  function newAwardsHtml(list) {
    if (!list.length) return "";
    return '<div class="fc-new-awards"><p class="fc-mt-done-meta">' + (list.length === 1 ? "New award" : "New awards") + "</p><ul>" +
      list.map(function (a) {
        return "<li>" + medalHtml(a, {}, true, false) + '<span class="fc-new-award-text"><span class="fc-new-award-name">' + esc(a.name) +
          '</span><span class="fc-new-award-what">' + esc(a.what) + "</span></span></li>";
      }).join("") + "</ul></div>";
  }
  function glyphHtml(g, size) {
    var paths = AWARD_GLYPHS[g] || (g && g.charAt(0) === "<" ? g : null);
    return paths
      ? '<svg viewBox="0 0 18 18" width="' + size + '" height="' + size + '" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + "</svg>"
      : '<span lang="ja" aria-hidden="true">' + esc(g) + "</span>";
  }
  // A medal, Fitness-style: a round face in the award's hue with a white
  // glyph once earned; locked, a grey face inside a thin ring of its
  // progress (an SVG attribute, never a style).
  function medalHtml(a, vals, earned, big) {
    var share = earned ? 1 : Math.min((vals[a.metric] || 0) / awardGoal(a, vals), 1);
    var ring = earned ? "" : '<svg class="fc-medal-ring" viewBox="0 0 52 52" aria-hidden="true"><circle class="fc-medal-ring-track" cx="26" cy="26" r="24.5"/>' +
      (share > 0 ? '<circle class="fc-medal-ring-arc" cx="26" cy="26" r="24.5" pathLength="100" stroke-dasharray="' + Math.max(Math.round(share * 1000) / 10, 2) + ' 100" transform="rotate(-90 26 26)"/>' : "") + "</svg>";
    return '<span class="fc-medal' + (earned ? "" : " fc-medal-locked") + (big ? " fc-medal-big" : "") + '" data-tile="' + a.hue + '">' + ring +
      '<span class="fc-medal-face">' + glyphHtml(a.glyph, big ? 34 : 20) + "</span></span>";
  }
  function awardProgress(a, vals) {
    var goal = awardGoal(a, vals);
    return goal === 1 ? "Not yet" : numberText(Math.min(vals[a.metric] || 0, goal)) + "/" + numberText(goal);
  }
  function dayText(day, opts) {
    var p = day.split("-");
    return dateText(new Date(+p[0], p[1] - 1, +p[2]), opts || { day: "numeric", month: "long", year: "numeric" });
  }
  function awardHtml(a, j, vals) {
    var earned = j.awards[a.id], retired = RETIRED_AWARDS[a.id];
    return '<li><button type="button" class="fc-award" data-award="' + a.id + '" aria-label="' +
      esc(a.name + (earned ? ", earned " + dayText(earned) + (retired ? ", retired" : "") : ", " + awardProgress(a, vals).replace("/", " of "))) + '">' +
      medalHtml(a, vals, earned, false) + '<span class="fc-award-name" aria-hidden="true">' + esc(a.name) + "</span>" +
      (earned && !retired ? "" : '<span class="fc-award-cap" aria-hidden="true">' + esc(retired ? "Retired" : awardProgress(a, vals)) + "</span>") + "</button></li>";
  }
  // Stats shows six: the three newest earned, then the three locked ones
  // nearest done, so there's always a next one in sight. Short of either,
  // the other fills the row.
  function dashAwards(j, vals) {
    var shown = AWARDS.filter(function (a) { return !RETIRED_AWARDS[a.id] && awardShown(a, vals, j); });
    var earned = shown.filter(function (a) { return j.awards[a.id]; })
      .sort(function (a, b) { return j.awards[a.id] < j.awards[b.id] ? 1 : j.awards[a.id] > j.awards[b.id] ? -1 : AWARDS.indexOf(b) - AWARDS.indexOf(a); });
    var share = function (a) { return (vals[a.metric] || 0) / awardGoal(a, vals); };
    var locked = shown.filter(function (a) { return !j.awards[a.id]; }).sort(function (a, b) { return share(b) - share(a); });
    var next = Math.min(locked.length, Math.max(3, 6 - earned.length));
    return earned.slice(0, 6 - next).concat(locked.slice(0, next));
  }
  function awardsCardHtml(j, vals) {
    return '<div class="fc-viz-card fc-dash-awards"><div class="fc-awards-head">' + vizTitle("Awards") +
      '<button type="button" class="fc-pz-link" id="fcAwardsAll">Show all</button></div>' +
      '<ul class="fc-awards-grid">' + dashAwards(j, vals).map(function (a) { return awardHtml(a, j, vals); }).join("") + "</ul></div>";
  }
  // Kana / Kanji / Words -- each a way into its place -- then the three
  // stat tiles under a hairline. Real counts only: the "Level N" that used
  // to head it was points made up from words mastered, which the Words
  // column (and the word awards) already count.
  function journeyHtml(j, now, tilesHtml) {
    var kj = kanjiCounts();
    var inDeck = {};
    studyableCards().forEach(function (c) { inDeck[c.vocabId] = true; });
    var cols = [];
    // Every basic kana, hiragana and katakana -- not just the groups ticked on
    // the Kana tab, so unticking one never shrinks what I've done (the same
    // count as the Hiragana / Katakana awards).
    var kanaAll = fc.kana && fc.kana.basicProgress ? fc.kana.basicProgress() : null;
    if (kanaAll) cols.push(["kana", "Kana practised", kanaAll.started, kanaAll.total]);
    if (kj) cols.push(["kanji", "Kanji known", kj.known, kj.total]);
    cols.push(["vocabulary", "Words mastered", wordTotal(Object.keys(masteredWords())), wordTotal(Object.keys(inDeck))]);
    return '<div class="fc-dash-stats fc-journey">' +
      '<div class="fc-journey-cols">' + cols.map(function (c) {
        return '<button type="button" class="fc-journey-col" data-dash-go="' + c[0] + '"><span class="fc-journey-val">' + c[2] +
          '<span class="fc-journey-of">/' + c[3] + '</span></span><span class="fc-journey-lbl">' + c[1] + "</span></button>";
      }).join("") + "</div>" + tilesHtml + "</div>";
  }
  // One Highlights row, only for real news: the last 7 days' reviews up 15% or
  // more on the 7 before (at least ten in each), else a new best Match pace
  // in them. Never a "fewer" line; nothing to say, no card.
  function highlightHtml(now) {
    var news = null, day = 86400000;
    var start = store.studyDayStart(now);
    var weekFrom = start.getTime() - 6 * day, lastFrom = weekFrom - 7 * day;
    var events = shownEvents();
    if (events) {
      var thisWk = 0, lastWk = 0;
      events.forEach(function (e) { if (e.ts >= weekFrom) thisWk++; else if (e.ts >= lastFrom) lastWk++; });
      if (thisWk >= 10 && lastWk >= 10 && thisWk >= lastWk * 1.15) {
        news = ["up", thisWk + " reviews in the last 7 days — " + Math.round((thisWk / lastWk - 1) * 100) + "% more than the 7 before"];
      }
    }
    if (!news && fc.puzzleRuns) {
      var best = function (runs) { return runs.reduce(function (m, r) { return Math.min(m, r.ms / r.n); }, Infinity); };
      var match = fc.puzzleRuns.live("match").filter(function (r) { return !r.ended && r.n > 0; });
      var mine = best(match.filter(function (r) { return Date.parse(r.at) >= weekFrom; }));
      var before = best(match.filter(function (r) { return Date.parse(r.at) < weekFrom; }));
      if (mine < before && before < Infinity) news = ["pace", "New best Match pace — " + (mine / 1000).toFixed(1) + "s a pair"];
    }
    return news ? '<h3 class="fc-dash-head">Highlights</h3><div class="set-card fc-dash-highlight">' + newsRowHtml(news[0], news[1]) + "</div>" : "";
  }
  // The Awards screen (pushed from Show all): how many earned, then every
  // award by kind.
  function renderAwards(panel) {
    if (!panel) return;
    var now = new Date(), n = noteJourney(now, sched.computeStats(now)), j = n.journey, vals = n.vals;
    var shown = AWARDS.filter(function (a) { return awardShown(a, vals, j); });
    var got = shown.filter(function (a) { return j.awards[a.id]; }).length;
    panel.innerHTML = '<p class="fc-awards-count">' + got + " of " + shown.length + " earned</p>" +
      AWARD_KINDS.map(function (k) {
        var list = shown.filter(function (a) { return a.kind === k[0]; });
        return list.length ? '<h3 class="help-head">' + esc(k[1]) + '</h3><div class="help-card fc-awards-group"><ul class="fc-awards-grid">' +
          list.map(function (a) { return awardHtml(a, j, vals); }).join("") + "</ul></div>" : "";
      }).join("");
  }
  // Tapping a medal: a sheet with it large, its name, what it's for and the
  // day it was earned (or how far along). A tap on the dimmed page or
  // Escape closes it; focus goes back to the medal.
  function openMedalSheet(id) {
    var a = AWARDS.filter(function (x) { return x.id === id; })[0];
    if (!a) return;
    var now = new Date(), n = noteJourney(now, sched.computeStats(now)), earned = n.journey.awards[id];
    var s = window.RaumeStudy.shared.openSheet({ className: "ios-confirm fc-medal-host", replace: ".fc-medal-host",
      html: '<div class="ios-confirm-scrim"></div>' +
      '<div class="ios-confirm-sheet" role="dialog" aria-modal="true" aria-labelledby="fcMedalName" tabindex="-1">' +
      '<div class="ios-confirm-group fc-medal-sheet">' + medalHtml(a, n.vals, earned, true) +
      '<p class="fc-medal-name" id="fcMedalName">' + esc(a.name) + "</p>" +
      '<p class="fc-medal-what">' + esc(a.what) + "</p>" +
      '<p class="fc-medal-when">' + esc(earned ? "Earned " + dayText(earned) + (RETIRED_AWARDS[id] ? " · Retired, no longer awarded" : "") : awardGoal(a, n.vals) === 1 ? "Not earned yet" : awardProgress(a, n.vals) + " so far") + "</p></div></div>" });
    s.host.querySelector(".ios-confirm-sheet").focus({ preventScroll: true });
  }
  document.addEventListener("click", function (event) {
    var medal = event.target.closest && event.target.closest("[data-award]");
    if (medal) { openMedalSheet(medal.dataset.award); return; }
    if (event.target.closest && event.target.closest("#fcAwardsAll")) {
      window.RaumeStudy.flashcards.setActiveTab("awards");
      rerender(); // a push: lands at the top (bootstrap.js render)
    }
  });

  // "Missed today" -- a calm shortlist of words to revisit. One line per word:
  // the Japanese, its meaning and a compact "N×" badge (the title says today).
  // The whole row is the control (tap to practise that word now); no per-row
  // buttons.
  function missedTodayHtml() {
    if (!reviewInsights) return '<p class="fc-note">Loading…</p>';
    var list = reviewInsights.recentMistakes;
    var idx = getVocabIndex();
    return '<ul class="fc-missed-list">' + list.map(function (m) {
      var e = idx[m.vocabId];
      if (!e) return "";
      return '<li><button type="button" class="fc-word-line" data-review-vocab="' + esc(m.vocabId) + '">' +
        vidx.wordLineHtml(e, m.count) + "</button></li>";
    }).join("") + "</ul>";
  }

  // Card-state breakdown -- a single stacked bar (New/Learning/Review) as a
  // light-to-dark slate ramp (see --fc-state-* / .fc-seg-* in site.css):
  // an ordinal progression, so a sequential ramp reads better than three
  // similar tones. SVG attributes (not style="") so the computed widths
  // don't run into the page's CSP.
  function stateBreakdownChart(stats) {
    var segs = [
      { n: stats.newCount, cls: "fc-seg-new", label: "New" },
      { n: stats.learningCount, cls: "fc-seg-learning", label: "Learning" },
      { n: stats.reviewCount, cls: "fc-seg-review", label: "Review" }
    ];
    var total = Math.max(1, stats.newCount + stats.learningCount + stats.reviewCount);
    var w = 400, x = 0, rects = "";
    segs.forEach(function (s) {
      var sw = (s.n / total) * w;
      if (s.n > 0) rects += '<rect class="' + s.cls + '" x="' + x.toFixed(1) + '" y="0" width="' + sw.toFixed(1) + '" height="16"></rect>';
      x += sw;
    });
    var legend = segs.map(function (s) {
      return '<span class="fc-legend-item"><span class="fc-legend-dot ' + s.cls + '"></span>' + esc(s.label) + " " + s.n + "</span>";
    }).join("");
    return '<div class="fc-breakdown-bar-wrap"><svg viewBox="0 0 ' + w + ' 16" preserveAspectRatio="none" class="fc-breakdown-bar" role="img" aria-label="Card progress breakdown">' + rects + "</svg></div>" +
      '<div class="fc-breakdown-legend">' + legend + "</div>";
  }

  var weeklyActivity = null; // null = not fetched yet, [] = fetched, empty
  var weeklyActivityLoading = false;

  // -----------------------------------------------------------------------
  // Review insights (Dashboard): reviewed-today count and "Missed today".
  // All derived from actual review history -- the guest cache's reviewLogs
  // or Supabase's review_logs -- never estimated. `reviewEvents` caches the
  // raw per-review list so the two derived views recompute cheaply (e.g.
  // when pausing a word changes which entries still count as active).
  // -----------------------------------------------------------------------
  var reviewInsights = null;
  var reviewInsightsLoading = false;
  var reviewEvents = null; // [{ vocabId, wrong, ts }]
  function emptyInsights() { return { reviewedToday: 0, recentMistakes: [] }; }
  // Drops every cached derived-history view. Callers always want the weekly
  // chart refreshed alongside the insights (sign-in, mode switch, a new
  // review, the outbox draining), so both are cleared together.
  var dashGen = 0;
  // While a fresh read is on its way, the screen keeps drawing the last one
  // (the same account's only): emptied, the streak's days and the week's
  // chart blinked out and back after every review and sync.
  // Each is tagged with whose it was when it landed.
  var staleEvents = null, staleWeekly = null, eventsLoadedOwner = null, weeklyOwner = null, staleEventsOwner = null, staleWeeklyOwner = null;
  function eventsOwner() { var u = currentUser(); return isGuestMode() ? "guest" : u ? u.id : ""; }
  function shownEvents() { return reviewEvents || (staleEventsOwner === eventsOwner() ? staleEvents : null); }
  function shownWeekly() { return weeklyActivity || (staleWeeklyOwner === eventsOwner() ? staleWeekly : null); }
  // The days I reviewed in the last five weeks, kept on the device per
  // account, so the streak's first draw on opening the app is already right
  // rather than filling a day in once the history lands.
  var REVIEW_DAYS_KEY = "raume-review-days";
  function cachedReviewDays() {
    try {
      var o = JSON.parse(localStorage.getItem(REVIEW_DAYS_KEY) || "null");
      return o && o.owner === eventsOwner() && Array.isArray(o.days) ? o.days : [];
    } catch (e) { return []; }
  }
  function saveReviewDays(events) {
    if (!events) return;
    var from = localDateStr(dayAt(new Date(), -35)), days = {};
    events.forEach(function (e) { var d = localDateStr(new Date(e.ts)); if (d >= from) days[d] = true; });
    try { localStorage.setItem(REVIEW_DAYS_KEY, JSON.stringify({ owner: eventsOwner(), days: Object.keys(days) })); } catch (e) { /* storage full: the history still draws once it lands */ }
  }
  function invalidateInsights() {
    dashGen++;
    if (reviewEvents) { staleEvents = reviewEvents; staleEventsOwner = eventsLoadedOwner; }
    if (weeklyActivity) { staleWeekly = weeklyActivity; staleWeeklyOwner = weeklyOwner; }
    reviewInsights = null; reviewEvents = null; reviewInsightsLoading = false;
    weeklyActivity = null; weeklyActivityLoading = false;
  }

  // Reviews still sitting in the local outbox -- signed in, done but not yet on
  // the server -- as the same {vocabId, wrong, ts} shape fetchReviewEvents
  // returns. Folded into every derived view so a review shows on the dashboard
  // the moment it's rated and keeps showing while offline, instead of the
  // panels reading as zero until the next successful sync. `syncedIds` skips
  // any entry the server already has (the rare log-inserted-then-card-retry
  // overlap).
  function outboxReviewEvents(syncedIds) {
    if (isGuestMode()) return [];
    var cards = getCache().cards;
    return (getCache().logsOutbox || []).reduce(function (out, e) {
      if (syncedIds && syncedIds[e.clientReviewId]) return out;
      var card = cards[e.cardId];
      out.push({
        vocabId: card ? card.vocabId : null,
        wrong: e.logFields.rating === 1,
        ts: Date.parse(e.logFields.review) || Date.now()
      });
      return out;
    }, []);
  }

  function computeInsights(events) {
    var todayStr = localDateStr(new Date());
    var agg = {};
    var reviewedToday = 0;
    events.forEach(function (e) {
      if (!e.vocabId) return;
      var a = agg[e.vocabId] || (agg[e.vocabId] = { todayMistakes: 0, lastMistakeTs: 0 });
      var isToday = localDateStr(new Date(e.ts)) === todayStr;
      if (isToday) reviewedToday++;
      if (e.wrong) {
        if (e.ts > a.lastMistakeTs) a.lastMistakeTs = e.ts;
        if (isToday) a.todayMistakes++;
      }
    });
    // Missed today: whatever was missed today, most-missed first.
    var recentMistakes = Object.keys(agg)
      .filter(function (v) { return agg[v].todayMistakes >= 1; })
      .map(function (v) { return { vocabId: v, count: agg[v].todayMistakes, lastTs: agg[v].lastMistakeTs }; })
      .sort(function (a, b) { return b.count - a.count || b.lastTs - a.lastTs; })
      .slice(0, 6);
    return { reviewedToday: reviewedToday, recentMistakes: recentMistakes };
  }
  async function fetchReviewEvents() {
    if (isGuestMode()) {
      return getCache().reviewLogs.map(function (r) {
        return {
          vocabId: r.vocabId || null,
          wrong: r.wrong === true || r.rating === 1,
          ts: typeof r.ts === "number" ? r.ts : (Date.parse(r.date + "T12:00:00") || Date.now())
        };
      });
    }
    var events = [];
    var synced = {};
    try {
      var client = getClient(), user = currentUser();
      var since = new Date(); since.setDate(since.getDate() - 120);
      var res = await dataOps.fetchAllRows(function () {
        return client.from("review_logs").select("card_id, rating, reviewed_at, client_review_id").eq("user_id", user.id).gte("reviewed_at", since.toISOString());
      });
      if (res.error) throw res.error;
      var cards = getCache().cards;
      events = res.data.map(function (row) {
        if (row.client_review_id) synced[row.client_review_id] = true;
        var card = cards[row.card_id];
        return { vocabId: card ? card.vocabId : null, wrong: row.rating === 1, ts: new Date(row.reviewed_at).getTime() };
      });
    } catch (e) {
      // Offline or a transient failure -- fall back to just the local outbox
      // below, so recent reviews still show rather than the dashboard reading
      // as empty. The bootstrap re-fetches once the outbox drains.
      events = [];
    }
    return events.concat(outboxReviewEvents(synced));
  }
  async function loadReviewInsights() {
    var events = reviewEvents || await fetchReviewEvents();
    return { events: events, insights: computeInsights(events) };
  }
  function last7DaysFromCounts(counts) {
    var days = [];
    for (var i = 6; i >= 0; i--) {
      var d = new Date(); d.setDate(d.getDate() - i);
      var key = localDateStr(d);
      days.push({ date: key, label: i === 0 ? "Today" : dateText(d, { weekday: "short" }).slice(0, 2), count: counts[key] || 0 });
    }
    return days;
  }
  async function loadWeeklyActivity() {
    var counts = {};
    if (isGuestMode()) {
      getCache().reviewLogs.forEach(function (r) { counts[r.date] = (counts[r.date] || 0) + 1; });
      return last7DaysFromCounts(counts);
    }
    var synced = {};
    try {
      var client = getClient(), user = currentUser();
      var since = store.studyDayStart(); since.setDate(since.getDate() - 6);
      var res = await dataOps.fetchAllRows(function () { return client.from("review_logs").select("reviewed_at, client_review_id").eq("user_id", user.id).gte("reviewed_at", since.toISOString()); });
      if (res.error) throw res.error;
      res.data.forEach(function (row) {
        if (row.client_review_id) synced[row.client_review_id] = true;
        var key = localDateStr(new Date(row.reviewed_at));
        counts[key] = (counts[key] || 0) + 1;
      });
    } catch (e) {
      // Offline / transient -- show at least what's still queued locally
      // rather than an empty week. Re-fetched when the outbox drains.
    }
    outboxReviewEvents(synced).forEach(function (e) {
      var key = localDateStr(new Date(e.ts));
      counts[key] = (counts[key] || 0) + 1;
    });
    return last7DaysFromCounts(counts);
  }

  // -----------------------------------------------------------------------
  // Day totals for measured recall (and the recall awards): { date:
  // [reviews, of cards in review, remembered] } over the last RECALL_DAYS.
  // Guest mode keeps them in the cache (store.noteReviewDay); signed in,
  // they're counted from review_logs, fetched once a day.
  // -----------------------------------------------------------------------
  var RECALL_DAYS = 30, RECALL_MIN = 50;
  var dayTotals = null, dayTotalsKey = null, dayTotalsLoading = false; // dayTotals false = couldn't load
  function totalsKey() {
    var user = currentUser();
    return (user ? user.id : "") + "|" + localDateStr(new Date());
  }
  async function loadDayTotals() {
    var days = {};
    var add = function (ts, state, rating) {
      var v = days[localDateStr(new Date(ts))] || (days[localDateStr(new Date(ts))] = [0, 0, 0]);
      v[0]++;
      if (state === 2) { v[1]++; if (rating > 1) v[2]++; }
    };
    var client = getClient(), user = currentUser();
    var since = store.studyDayStart(); since.setDate(since.getDate() - (RECALL_DAYS - 1));
    var res = await dataOps.fetchAllRows(function () { return client.from("review_logs").select("card_id, rating, state, reviewed_at, client_review_id").eq("user_id", user.id).gte("reviewed_at", since.toISOString()); });
    if (res.error) throw res.error;
    var synced = {}, recalls = sched.logTestsRecall();
    res.data.forEach(function (row) {
      if (row.client_review_id) synced[row.client_review_id] = true;
      add(row.reviewed_at, recalls(row.card_id) ? row.state : -1, row.rating);
    });
    (getCache().logsOutbox || []).forEach(function (e) {
      if (!synced[e.clientReviewId]) add(e.logFields.review, recalls(e.cardId) ? e.logFields.state : -1, e.logFields.rating);
    });
    return days;
  }
  // Guest: straight from the cache. Signed in: the fetched days, or null
  // while they load (the tile reads "--", then fills in).
  function currentDayTotals() {
    if (isGuestMode()) return getCache().reviewDays || {};
    var key = totalsKey();
    if (dayTotalsKey !== key && !dayTotalsLoading) {
      dayTotalsLoading = true;
      loadDayTotals().then(function (d) { dayTotals = d; }, function () { dayTotals = false; })
        .then(function () { dayTotalsKey = key; dayTotalsLoading = false; rerender(); });
    }
    return dayTotalsKey === key ? dayTotals : null;
  }
  // Measured recall, as Anki's true retention: of the last RECALL_DAYS
  // days' reviews of cards already in review (a review log's state is the
  // card's before the review), the share passed (Hard, Good or Easy). The
  // same day totals as above. Held back under RECALL_MIN: at 50 reviews a 90% rate is still only good to about 8
  // points either way. null while the signed-in history loads.
  function measuredRecall(now) {
    var days = currentDayTotals();
    if (!days) return null;
    var out = { n: 0, ok: 0 };
    for (var i = 0; i < RECALL_DAYS; i++) {
      var v = days[localDateStr(dayAt(now, -i))];
      if (v) { out.n += v[1]; out.ok += v[2]; }
    }
    return out;
  }
  // Labels are plain HTML, not SVG <text> -- an SVG scales *everything*
  // inside it, text included, to fill its container (that's what stretched
  // a 9px label into something enormous on a narrow phone screen where the
  // chart is much wider, relative to its own coordinate system, than it is
  // on desktop). Keeping the bar's geometry as a tiny per-bar SVG (pure
  // shapes, no text) still gets CSP-safe proportional heights without
  // inline style="", but the count/day labels now size the same predictable
  // way as every other piece of text on the page.
  function weeklyActivityChart(days, ariaLabel, noneText) {
    var max = Math.max(1, Math.max.apply(null, days.map(function (d) { return d.count; })));
    var cols = days.map(function (d, i) {
      // A day with no reviews is a flat 2-unit baseline (reads as "nothing
      // here", not a stunted bar), and its count label is dropped so the row
      // isn't a wall of zeroes.
      var barH = d.count ? Math.max(8, Math.round((d.count / max) * 100)) : 2;
      var barCls = d.count ? "fc-week-bar" : "fc-week-bar fc-week-bar-empty";
      // The last column is today (see last7DaysFromCounts) -- CSS gives it the
      // full section tone so the current day reads first.
      var colCls = i === days.length - 1 ? "fc-week-col fc-week-col-today" : "fc-week-col";
      return '<div class="' + colCls + '">' +
        '<span class="fc-week-count">' + (d.count || "") + "</span>" +
        '<svg viewBox="0 0 10 100" preserveAspectRatio="none" class="fc-week-barsvg" aria-hidden="true">' +
        '<rect class="' + barCls + '" x="0" y="' + (100 - barH) + '" width="10" height="' + barH + '"></rect></svg>' +
        '<span class="fc-week-label">' + esc(d.label) + "</span></div>";
    }).join("");
    // A week with no reviews at all: one line instead of an empty chart --
    // seven flat baselines under a tall blank space read as broken.
    var noneYet = days.every(function (d) { return !d.count; });
    if (noneYet) return '<p class="fc-note fc-week-none">' + esc(noneText || "No reviews in the last 7 days.") + "</p>";
    return '<div class="fc-week-chart" role="img" aria-label="' + esc(ariaLabel || "Reviews per day over the last 7 days") + '">' + cols + "</div>";
  }

  // --- Dashboard: Puzzles and Games ---
  // Finished puzzles and games (puzzle-runs.js), one card each. Practice
  // only -- none of it feeds FSRS or the tiles above.
  function clock(ms) {
    var tenths = Math.floor(ms / 100), s = Math.floor(tenths / 10);
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0") + "." + (tenths % 10);
  }
  var MODE_NAMES = { match: "Match", listening: "Listening", numbers: "Numbers", pictures: "Pictures", kanatiles: "Kana tiles", oddone: "Odd one out", speedsort: "Speed sort", wordchain: "Word chain", sentences: "Sentences", crossword: "Crossword", arroword: "Crossword", wordsearch: "Word search" };
  // A recent game as an iOS subtitle cell: its name, the date and what's
  // not in the result on the grey line, the result trailing -- each fact
  // once ("9 / 10" already says ten words).
  function runRowHtml(r) {
    var scored = window.RaumeStudy.flashcards.puzzleRuns.isScored(r.mode);
    var detail = r.mode === "speedsort" ? clock(r.ms)
      : r.mode === "match" ? r.n + " pairs · " + (r.miss ? r.miss + (r.miss === 1 ? " miss" : " misses") : "no misses")
      : scored ? ""
      : r.n + " words · " + (r.help ? r.help + (r.help === 1 ? " hint" : " hints") : "no hints");
    var when = dateText(new Date(r.at), { month: "short", day: "numeric" });
    var sub = [when, detail, r.ended ? "ended early" : ""].filter(Boolean).join(" · ");
    var result = scored ? (r.right || 0) + " / " + r.n : clock(r.ms);
    return '<li class="fc-pz-row"><span class="fc-pz-what">' + esc(MODE_NAMES[r.mode] || r.mode) + '<span class="fc-pz-when">' + esc(sub) + "</span></span>" +
      '<span class="fc-pz-how">' + esc(result) + "</span></li>";
  }

  // Play (white) and See stats (plain) at the foot of each card -- See
  // stats only once there's something to see.
  function pzActionsHtml(kind, empty) {
    return '<div class="fc-pz-actions"><button type="button" class="fc-btn fc-btn-primary fc-btn-block" data-dash-go="' + kind + '">' + (kind === "games" ? "Play a game" : "Play a puzzle") + "</button>" +
      (empty ? "" : '<button type="button" class="fc-pz-link" data-dash-go="stats-' + kind + '">See stats</button>') + "</div>";
  }
  // How many in the last seven days (today included).
  function weekCount(sum) { return sum.days.reduce(function (n, d) { return n + d.count; }, 0); }
  // Puzzles: grids and word searches solved, and the last few.
  function puzzlesCardHtml(now) {
    var runs = window.RaumeStudy.flashcards.puzzleRuns;
    if (!runs) return "";
    var sum = runs.summary(now, "puzzles");
    var head = '<div class="fc-viz-card fc-viz-wide fc-puzzles-card">' + vizTitle("Puzzles");
    // Nothing solved yet: one line and the way in, not a card of zeroes.
    if (!sum.total) return head + '<div class="fc-pz-empty"><p class="fc-note">No puzzles solved yet.</p>' + pzActionsHtml("puzzles", true) + "</div></div>";
    return head + '<div class="fc-stats-grid fc-pz-stats">' + statTile(sum.total, "Puzzles solved") + statTile(weekCount(sum), "Last 7 days") + "</div>" +
      '<h4 class="fc-pz-sub">Recent puzzles</h4><ul class="fc-pz-list">' + sum.recent.slice(0, 3).map(runRowHtml).join("") + "</ul>" +
      pzActionsHtml("puzzles") + "</div>";
  }
  // Games: Match and Listening -- how many and when, how well I hear
  // words, how fast I match them, and the last few.
  function gamesCardHtml(now) {
    var runs = window.RaumeStudy.flashcards.puzzleRuns;
    if (!runs) return "";
    var sum = runs.summary(now, "games");
    var head = '<div class="fc-viz-card fc-viz-wide fc-games-card">' + vizTitle("Games");
    if (!sum.total) return head + '<div class="fc-pz-empty"><p class="fc-note">No games yet.</p>' + pzActionsHtml("games", true) + "</div></div>";
    // Two figures that hold for every game; each game's own measure
    // (accuracy, pace, fastest round) lives in its Stats. No streak of its
    // own: a finished game counts toward the one study streak up top.
    var tiles = statTile(sum.total, "Games played") + statTile(weekCount(sum), "Last 7 days");
    return head + '<div class="fc-stats-grid fc-pz-stats">' + tiles + "</div>" +
      '<h4 class="fc-pz-sub">Games last 7 days</h4>' +
      weeklyActivityChart(sum.days, "Games per day over the last 7 days", "No games in the last 7 days.") +
      '<h4 class="fc-pz-sub">Recent games</h4><ul class="fc-pz-list">' + sum.recent.slice(0, 3).map(runRowHtml).join("") + "</ul>" +
      pzActionsHtml("games") + "</div>";
  }

  // --- Dashboard: Kanji ---
  // How many of the kanji I've marked Known (js/vocab/kanji-known.js),
  // as a count and a teal bar -- the tiles' own colour.
  function kanjiCardHtml() {
    var kj = kanjiCounts();
    if (!kj) return "";
    var known = kj.known, total = kj.total;
    return '<div class="fc-viz-card fc-viz-wide fc-kanji-card">' + vizTitle("Kanji") +
      '<div class="fc-kj-row"><span class="fc-kj-count"><b>' + known + "</b> of " + total + " known</span>" +
      '<button type="button" class="fc-btn fc-btn-primary fc-btn-block" data-dash-go="kanji">' + (known ? "Open Kanji" : "Mark kanji you know") + "</button></div>" +
      progressBarHtml(known, total, known + " of " + total + " kanji known") + "</div>";
  }
  // --- Dashboard: JLPT levels ---
  // Each level's words in the reference and how many of them are Known --
  // the same Known as the green row wash (marked by me, or every card of
  // the word remembered three weeks or more). A level the reference has no
  // words for doesn't show; the card waits for a first known word.
  // Words only, each counted once: sentences stay out, and a word that sits
  // in several tables (水 in Drinks and in a class table) is one word by the
  // wordKey everything else in Practice counts by, so 暑い and 熱い stay two.
  // A copy written in kana (みず) joins the word it reads as when they share
  // a meaning. Known when any of its rows is. A hidden word is out of the
  // tables, so out of these counts too, until Show all.
  var SENTENCE_MARKS = /[。、？！?!]/;
  // `known`: a test to count by instead of Known (the awards' earned one).
  function jlptCounts(known) {
    var v = window.RaumeStudy.vocab, shareMeaning = window.RaumeStudy.shared.shareMeaning;
    if (!v || !v.knownWordTest) return null;
    var index = getVocabIndex(), isKnown = known || v.knownWordTest(), isHidden = v.hiddenWordTest(), words = {}, byReading = {};
    (window.RaumeStudy.data.vocabularyTables || []).forEach(function (t) {
      // The Kanji card counts kanji; sentences aren't words.
      if (t.tableClass === "vocab-kanji" || t.tableClass === "vocab-sentences") return;
      t.rows.forEach(function (r) {
        var e = index[r.id];
        if (!e || SENTENCE_MARKS.test(e.jpPlain) || isHidden(r.id)) return;
        var k = e.wordKey, w = words[k];
        if (!w) {
          var parts = k.split("#")[0].split("|");
          w = words[k] = { level: 0, known: false, kana: parts[0] === parts[1], english: e.englishDisplay };
          (byReading[parts[0]] = byReading[parts[0]] || []).push(k);
        }
        if (!w.level) w.level = e.jlpt;   // 0: not on the JLPT lists
        if (!w.known && isKnown(r.id)) w.known = true;
      });
    });
    Object.keys(byReading).forEach(function (reading) {
      var keys = byReading[reading];
      if (keys.length < 2) return;
      keys.forEach(function (k) {
        var w = words[k];
        if (!w.kana) return;
        var twin = keys.filter(function (o) { return o !== k && words[o] && shareMeaning(words[o].english, w.english); })[0];
        if (!twin) return;
        words[twin].level = words[twin].level || w.level;
        words[twin].known = words[twin].known || w.known;
        delete words[k];
      });
    });
    var by = {};
    Object.keys(words).forEach(function (k) {
      var w = words[k], c = by[w.level] || (by[w.level] = { level: w.level, known: 0, total: 0 });
      c.total++;
      if (w.known) c.known++;
    });
    return [5, 4, 3, 2, 1, 0].filter(function (n) { return by[n]; }).map(function (n) { return by[n]; });
  }
  function jlptCardHtml() {
    var levels = jlptCounts();
    if (!levels || !levels.some(function (c) { return c.known; })) return "";
    return '<div class="fc-viz-card fc-viz-wide fc-jlpt-card">' + vizTitle("JLPT levels") +
      levels.map(function (c) {
        var name = c.level ? "N" + c.level : "Not on the lists";
        return '<div class="fc-jlpt-level"><div class="fc-kj-row"><span class="fc-jlpt-name">' + name + "</span>" +
          '<span class="fc-kj-count"><b>' + c.known + "</b> of " + c.total + " known</span></div>" +
          progressBarHtml(c.known, c.total, name + ": " + c.known + " of " + c.total + " words known") + "</div>";
      }).join("") + "</div>";
  }
  // --- Dashboard: Kana ---
  // The Journey card already gives every basic kana practised, so this card
  // says what it can't: how many a session of the chosen groups would hold
  // now, then Hiragana and Katakana each with its own teal bar (side by
  // side on a wide window) -- the same basic kana as the Kana practised
  // figure and the Hiragana / Katakana awards. Last, reading speed once a
  // kana has been timed: the typical time to read one, and the kana still
  // slow, slowest first, so I see which ones to look at.
  function kanaCardHtml(now) {
    var kana = window.RaumeStudy.flashcards.kana;
    if (!kana || !kana.summary || !kana.scriptProgress) return "";
    var toStudy = kana.summary(now).toStudy;
    var scripts = [["hiragana", "Hiragana"], ["katakana", "Katakana"]].map(function (s) {
      var p = kana.scriptProgress(s[0]);
      return { name: s[1], started: p.started, total: p.total };
    });
    if (!scripts[0].total && !scripts[1].total) return "";
    return '<div class="fc-viz-card fc-viz-wide fc-dash-kana">' + vizTitle("Kana") +
      '<div class="fc-kj-row"><span class="fc-kj-count">' +
      (toStudy ? "<b>" + toStudy + "</b> to study now" : "Nothing to study now") + "</span>" +
      // Secondary even with kana to study: Study now is the screen's one
      // filled button.
      '<button type="button" class="fc-btn fc-btn-primary fc-btn-block" data-dash-go="kana">' + (toStudy ? "Study kana" : "Open Kana") + "</button></div>" +
      kanaStatsHtml(scripts, kana) + "</div>";
  }
  // Hiragana and Katakana practised, then reading speed: the Kana card's
  // stats (the Kana tab lists the same numbers as rows, kana.js).
  function kanaStatsHtml(scripts, kana) {
    return '<div class="fc-kana-scripts">' + scripts.map(function (s) {
        return '<div class="fc-kana-script"><div class="fc-kj-row"><span class="fc-jlpt-name">' + s.name + "</span>" +
          '<span class="fc-kj-count"><b>' + s.started + "</b> of " + s.total + " practised</span></div>" +
          progressBarHtml(s.started, s.total, s.name + ": " + s.started + " of " + s.total + " practised") + "</div>";
      }).join("") + "</div>" + kanaSpeedHtml(kana.speed ? kana.speed() : null);
  }
  function kanaSpeedHtml(sp) {
    if (!sp) return "";
    var shown = sp.slow.slice(0, 12);
    return '<div class="fc-kana-speed"><div class="fc-kj-row"><span class="fc-jlpt-name">Reading speed</span>' +
      '<span class="fc-kj-count"><b>' + (sp.ms / 1000).toFixed(1) + " s</b> a kana</span></div>" +
      '<p class="fc-kana-speed-line">' + (sp.slow.length
        ? sp.slow.length + " still slow" + (sp.slow.length > shown.length ? ", the slowest:" : ":") +
          ' <span class="fc-kana-slow" lang="ja">' + shown.map(function (it) { return esc(it.kana); }).join(" ") + "</span>"
        : "None slow of the " + sp.timed + " timed") + "</p></div>";
  }
  // The Puzzles / Games / Kana / Kanji cards' buttons: to that tab, or the
  // Kanji section.
  function bindDashGo(panel) {
    panel.querySelectorAll("[data-dash-go]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var go = btn.dataset.dashGo;
        if (go.indexOf("stats-") === 0) { window.RaumeStudy.flashcards.puzzleStats.open(go.slice(6)); return; }
        var tab = { puzzles: "crosswords", games: "games", kana: "kana" }[go];
        if (tab) {
          window.RaumeStudy.flashcards.setActiveTab(tab);
          rerender();
          return;
        }
        var v = window.RaumeStudy.vocab;
        if (v && v.showSection) v.showSection(go === "vocabulary" ? "vocabulary" : "kanji");
      });
    });
  }

  // --- Dashboard: due forecast ---
  // How many cards come due on each of the next 7 days, straight off each
  // card's real FSRS `due` -- no extra state, and it already includes reviews
  // still queued offline (they're applied to the local cache immediately).
  // Goes through studyableCards(), so switched-off directions and paused
  // tables are left out, exactly as they are from the queue and the stat
  // tiles. New cards (state 0) have no schedule yet and aren't counted.
  // Overdue cards fold into "Today" -- that's when they're next asked for.
  function dueForecast(now) {
    var start = store.studyDayStart(now);
    var days = [];
    for (var i = 0; i < 7; i++) {
      var d = new Date(start); d.setDate(d.getDate() + i);
      days.push({ label: i === 0 ? "Today" : dateText(d, { weekday: "short" }).slice(0, 2), count: 0 });
    }
    var later = 0, total = 0;
    studyableCards().forEach(function (card) {
      if (card.state === 0) return;
      if (isNaN(new Date(card.due).getTime())) return;
      var due = store.studyDayStart(card.due);
      var diff = Math.round((due.getTime() - start.getTime()) / 86400000);
      if (diff < 7) { days[Math.max(0, diff)].count++; total++; }
      else later++;
    });
    return { days: days, later: later, total: total };
  }
  function dueForecastHtml(f) {
    var laterNote = f.later ? '<p class="fc-note fc-due-later">' + f.later + " more " + (f.later === 1 ? "is" : "are") + " due after that.</p>" : "";
    // Nothing in the window: one line, not a chart of seven flat baselines.
    if (!f.total) {
      return '<p class="fc-note fc-due-none">' + (f.later
        ? "Nothing due in the next 7 days."
        : "Nothing scheduled yet — once you've reviewed some cards, their next due dates show up here.") + "</p>" + laterNote;
    }
    var max = Math.max.apply(null, f.days.map(function (d) { return d.count; }));
    var cols = f.days.map(function (d, i) {
      var barH = d.count ? Math.max(8, Math.round((d.count / max) * 100)) : 2;
      var barCls = d.count ? "fc-due-bar" : "fc-due-bar fc-due-bar-empty";
      return '<div class="' + (i === 0 ? "fc-due-col fc-due-col-today" : "fc-due-col") + '">' +
        '<span class="fc-due-count">' + (d.count || "") + "</span>" +
        '<svg viewBox="0 0 10 100" preserveAspectRatio="none" class="fc-due-barsvg" aria-hidden="true">' +
        '<rect class="' + barCls + '" x="0" y="' + (100 - barH) + '" width="10" height="' + barH + '"></rect></svg>' +
        '<span class="fc-due-label">' + esc(d.label) + "</span></div>";
    }).join("");
    var summary = f.days.map(function (d) { return d.count + " " + (d.label === "Today" ? "today (including overdue)" : "on " + d.label); }).join(", ");
    return '<div class="fc-due-chart" role="img" aria-label="Cards due per day over the next 7 days: ' + esc(summary) + '">' + cols + "</div>" + laterNote;
  }

  // -----------------------------------------------------------------------
  // Review session flow
  // -----------------------------------------------------------------------
  // `quiz` (startQuiz): the round's own cards; a Quiz round has no
  // before-and-after to compare in its wrap-up.
  function newSession(queue, quiz) {
    releaseHeld(); // moved on: no Undo left floating over the first card
    var now = new Date();
    keepSoundCardClips(queue, quiz);
    return { queue: queue, index: 0, checked: false, preview: null, correct: null, quiz: quiz || null,
      reviewedCount: 0, correctCount: 0, seen: {}, words: [], missed: {}, done: false, startedAt: now.getTime(), before: quiz ? null : sessionSnapshot(now) };
  }
  // The recordings this session's sound cards play, fetched in the
  // background as it starts (speech.prefetch), so they still play offline.
  // Nothing waits on it.
  function keepSoundCardClips(queue, quiz) {
    var idx = getVocabIndex(), texts = [];
    queue.forEach(function (id) {
      var card = quiz ? quiz.cards[id] : getCache().cards[id];
      var entry = card && store.isListenDirection(card.direction) && idx[card.vocabId];
      if (entry) texts.push(entry.jpSpoken || entry.jpReading);
    });
    if (texts.length) speech.prefetch(texts);
  }
  function startSession() {
    session = newSession(buildQueue(new Date()));
    rerender();
  }
  // Practice one word now (from "Missed today"): its missed card, or its
  // weakest one (scheduling.queueForWords).
  function startSessionForVocab(vocabId) { startSessionForWords([vocabId]); }
  // Study these N, from a table's screen: their ready cards and each one's
  // next new direction -- or, when none is, a practice round
  // (scheduling.queueForWords).
  function startSessionForWords(vocabIds) {
    var ids = sched.queueForWords(vocabIds, new Date());
    if (!ids.length) return false;
    window.RaumeStudy.flashcards.setActiveTab("dashboard");
    session = newSession(ids);
    rerender();
    return true;
  }
  // Practice › Quiz's Start (crosswords.js): every question once, shuffled,
  // each a card-shaped { id, vocabId, direction, active } of its own for
  // this round only -- never a flashcard, so nothing is scheduled.
  // `setup` (crosswords.js quizSetupKey): what was picked, so a round's
  // best is only ever measured against rounds of the same pick.
  function startQuiz(questions, setup) {
    var cards = {}, ids = [];
    (questions || []).forEach(function (q) {
      var id = "quiz:" + q.vocabId + ":" + q.direction;
      if (cards[id]) return;
      // A quiz card has no reviews to take turns by: a kanji's reading card
      // picks one of its words (vocab-index.js kanjiWordView).
      cards[id] = { id: id, vocabId: String(q.vocabId), direction: q.direction, active: true, pick: Math.floor(Math.random() * 2) };
      ids.push(id);
    });
    if (!ids.length) return false;
    for (var i = ids.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1)), t = ids[i];
      ids[i] = ids[j]; ids[j] = t;
    }
    window.RaumeStudy.flashcards.setActiveTab("dashboard");
    session = newSession(ids, { cards: cards, retried: {}, setup: setup || "", asked: 0, right: 0, missed: [], logged: false });
    rerender();
    return true;
  }
  // Out of a session, back where it began: the Dashboard, or Quiz's setup.
  function leaveSession() {
    var quiz = !!(session && session.quiz);
    session = null;
    if (quiz) window.RaumeStudy.flashcards.setActiveTab("quiz");
    rerender();
  }
  // The card a queue id names: a flashcard, or a Quiz round's own.
  function sessionCard(id) { return session.quiz ? session.quiz.cards[id] : getCache().cards[id]; }
  // Leaving a session mid-way: if any cards were reviewed, show the same
  // wrap-up screen a finished session gets (progress is already saved per
  // card); if none were, just drop straight back to the Dashboard -- or a
  // Quiz to its setup.
  function endSession() {
    if (!session) return;
    if (session.quiz && session.checked) tallyQuiz(true);
    if (!session.reviewedCount) { leaveSession(); return; }
    if (session.quiz) logQuizRound(true);
    session.done = true;
    rerender();
    if (held && !held.close) releaseHeld(); // no ⋯ on the wrap-up to undo from
  }
  // Extracted so the keyboard shortcut and the form's own submit both check
  // through one path. Never rates -- only reveals the answer + rating buttons.
  function submitCheck() {
    if (!session || session.checked) return;
    var card = sessionCard(session.queue[session.index]);
    var entry = card && getVocabIndex()[card.vocabId];
    var input = document.getElementById("fcAnswerInput");
    if (card && card.direction === "en-sb") { sentenceCard.submit(); return; } // Check on the board
    if (!card || !entry || !input || store.isWriteDirection(card.direction)) return; // writing checks itself
    session.write = null;
    session.userAnswer = input.value;
    // A Verb → form card checks as a romaji card for this review's form.
    var view = vidx.cardView(entry, card), dir = view.direction;
    entry = view.entry;
    // Answer in kana: romaji still in the field (a last "n") becomes kana,
    // so "You wrote" shows what was meant.
    if (vidx.isKanaTarget(dir)) {
      var kana = vidx.typedKana(input.value);
      session.userAnswer = input.value = vidx.isKatakanaTarget(entry, dir) ? window.RaumeStudy.shared.toKatakana(kana) : kana;
    }
    session.correct = checkAnswer(entry, dir, input.value);
    // Right answer, wrong language: say which one the card wants and keep the
    // field open (text selected, ready to overtype) -- no grade, no reveal.
    // Another word that also fits the English prompt gets the same treatment.
    session.hint = session.correct ? ""
      : otherLanguageHint(entry, dir, input.value) || otherWordHint(entry, dir, input.value);
    // A typo gets one more go per card -- the same slip twice is graded.
    if (!session.correct && !session.hint && !session.spellHinted) {
      session.hint = vidx.spellingHint(entry, dir, input.value);
      session.spellHinted = !!session.hint;
    }
    if (session.hint) {
      if (!syncReviewCard()) rerender();
      input.select();
      return;
    }
    session.checked = true;
    noteAnswerMs();
    afterCheck(card);
    // Pronunciation plays automatically the moment the answer reveals --
    // every direction gets here eventually, including the two (ro-en,
    // en-ro) where the Japanese word itself only appears now, in the
    // reveal's context line, not as the prompt.
    sayAnswer({ card: card, entry: entry });
    // Update the card in place so the answer field keeps focus -- rebuilding
    // the panel here would drop focus to <body> and close a phone's on-screen
    // keyboard on every single card. Full render only if the shell is gone.
    if (!syncReviewCard()) rerender();
  }

  // Words mastered (scheduling.js masteredVocab, the one rule), of the
  // words in study -- the ids, as a set. `earned`: only those my reviews
  // proved, for the journey, whose records stay for good (a mark by hand can
  // come off again).
  function masteredWords(earned) {
    var cards = studyableCards(), inStudy = {}, out = {}, hand = {}, m = sched.masteredVocab(getCache().cards, hand);
    cards.forEach(function (c) { inStudy[c.vocabId] = true; });
    Object.keys(m).forEach(function (v) { if (inStudy[v] && !(earned && hand[v])) out[v] = true; });
    return out;
  }
  // How many words a list of vocab ids holds: a word's copies in several
  // tables are one word.
  function wordTotal(ids) {
    var index = getVocabIndex(), seen = {};
    ids.forEach(function (id) { seen[index[id] ? index[id].wordKey : id] = true; });
    return Object.keys(seen).length;
  }
  // Where the day stood when a session began, so its wrap-up can say what
  // changed: what was still due, the streak and the mastered words.
  function sessionSnapshot(now) {
    var stats = sched.computeStats(now);
    return { due: wordsDue(now), streak: liveStreak(now), mastered: masteredWords(),
      awards: Object.assign({}, noteJourney(now, stats).journey.awards) };
  }
  var NEWS_TILES = {
    streak: ["orange", '<path d="M9 16c2.8 0 4.5-1.9 4.5-4.3 0-2.9-2.4-4.3-3.2-7.2-.9 1.6-1.3 2.6-1.3 3.9-.9-.6-1.4-1.4-1.6-2.4C6 7.4 4.5 9.2 4.5 11.7 4.5 14.1 6.2 16 9 16Z"/>'],
    mastered: ["green", '<path d="M9 2.5l2 4.3 4.6.5-3.4 3.1 1 4.6L9 12.6 4.8 15l1-4.6-3.4-3.1 4.6-.5z"/>'],
    up: ["blue", '<path d="M4 15V9M9 15V4M14 15v-4"/>'],
    pace: ["indigo", '<path d="M10 2.5 4.5 10H9l-1 5.5L13.5 8H9z"/>']
  };
  // `kind`: a NEWS_TILES key, or an award's [hue, glyph].
  function newsRowHtml(kind, text) {
    var t = NEWS_TILES[kind] || kind;
    return '<div class="set-row set-row-tiled fc-done-news-row"><span class="set-label"><span class="set-tile" data-tile="' + t[0] + '">' +
      glyphHtml(t[1], 16) + "</span>" + esc(text) + "</span></div>";
  }
  // The wrap-up (shared.sessionSummaryHtml): the words I got right out of
  // the words I studied, one grey line of news (ended early, today's
  // practice done, an award), the minutes, the streak and any words mastered
  // as stat cells, then each word as a tile, the missed ones first. Keep
  // going when more cards came ready, else Play a game if I haven't played
  // one today; Done at its top right.
  // A Quiz round's wrap-up is the same card: the minutes and questions,
  // the streak and the words, and Done back to Quiz -- nothing was due and
  // nothing scheduled, so no news of either.
  function renderSessionDone(panel) {
    var reviewed = session.reviewedCount, quiz = !!session.quiz;
    // A round that ran out of questions is logged here too, should its last
    // ones have been skipped (logQuizRound runs once).
    if (quiz && !session.done) logQuizRound(false);
    var now = new Date();
    var dueAfter = quiz ? 0 : wordsDue(now), before = session.before || { due: dueAfter, streak: 0, mastered: {} };
    var playedToday = quiz || (fc.puzzleRuns ? fc.puzzleRuns.all() : []).some(function (r) {
      return !r.reset && !r.ended && r.at && localDateStr(new Date(r.at)) === localDateStr(now);
    });
    var moreReady = !quiz && buildQueue(now).some(function (id) { return !session.seen[id]; });
    var index = getVocabIndex();
    var words = (session.words || []).filter(function (vid) { return index[vid]; });
    var sub = [], stats = [];
    if (reviewed) {
      var mins = Math.max(1, Math.round((now.getTime() - (session.startedAt || now.getTime())) / 60000));
      var streak = liveStreak(now);
      if (session.done) sub.push("Ended early");
      var unit = quiz ? (reviewed === 1 ? " question" : " questions") : (reviewed === 1 ? " card" : " cards");
      stats.push({ tile: "blue", glyph: "time", value: mins + " min", label: reviewed + unit });
      if (streak) stats.push({ tile: "orange", glyph: "streak", value: streak + (streak === 1 ? " day" : " days"), label: "in a row" });
      if (!quiz) {
        var mastered = masteredWords();
        var newlyMastered = wordTotal(Object.keys(mastered).filter(function (v) { return !before.mastered[v]; }));
        // An award earned during the session is named here once, never again.
        var earned = noteJourney(now, sched.computeStats(now)).journey.awards, beforeAwards = before.awards || earned;
        if (before.due > 0 && dueAfter === 0) sub.push("All done for today");
        AWARDS.forEach(function (a) { if (earned[a.id] && !beforeAwards[a.id]) sub.push("New award: " + a.name); });
        if (newlyMastered) stats.push({ tile: "green", glyph: "mastered", value: String(newlyMastered), label: "mastered" });
      }
    }
    var primary = moreReady ? '<button type="button" class="fc-btn fc-btn-primary fc-btn-block" id="fcStudyMore">Keep going</button>'
      : reviewed && !playedToday ? '<button type="button" class="fc-btn fc-btn-primary fc-btn-block" id="fcPlayGame">Play a game</button>' : "";
    panel.innerHTML = window.RaumeStudy.shared.sessionSummaryHtml({
      doneId: "fcBackToDashboard",
      noun: "words",
      sub: sub.join(" · "),
      stats: stats,
      items: words.map(function (vid) {
        var e = index[vid];
        return { html: vidx.wordTileHtml(vid, true) || e.jpInlineHtml || esc(e.jpPlain), missed: session.missed[vid] };
      }),
      primaryHtml: primary
    });
    window.RaumeStudy.shared.fitSummaryTiles(panel);
    // Same innerHTML-drops-focus problem as the review card: move focus to the
    // wrap-up heading so the outcome is read and a keyboard user stays in the panel.
    var doneTitle = panel.querySelector(".fc-session-done-title");
    if (doneTitle) doneTitle.focus();
    document.getElementById("fcBackToDashboard").addEventListener("click", leaveSession);
    var more = document.getElementById("fcStudyMore");
    if (more) more.addEventListener("click", function () { startSession(); });
    var play = document.getElementById("fcPlayGame");
    if (play) play.addEventListener("click", function () {
      session = null;
      window.RaumeStudy.flashcards.setActiveTab("games");
      rerender();
    });
  }

  // The review card is a persistent shell (progress line, prompt, answer field,
  // an aria-live region for the result) built once per full render; check and
  // rate then update it in place via syncReviewCard(). Rebuilding it with
  // innerHTML on every state change -- what this used to do -- destroys the
  // focused <input>, which on a phone closes the on-screen keyboard for every
  // card and won't reopen (a programmatic focus with no user gesture is
  // ignored). Keeping the same node alive keeps the keyboard up.
  function currentReviewCard() {
    var card = sessionCard(session.queue[session.index]);
    var entry = card && getVocabIndex()[card.vocabId];
    if (card && store.isWriteDirection(card.direction) && entry && !vidx.writeCharsFor(entry, card.direction)) return null;
    if (card && card.direction === "en-sb" && entry && !entry.buildable) return null;
    if (card && store.isListenDirection(card.direction) && entry && !vidx.listenReady(entry, card.direction)) return null;
    return card && card.active && entry ? { card: card, entry: entry } : null;
  }
  // A written card (English -> Japanese, kana or kanji) checks itself: the pad (write-card.js) calls
  // this once the last kana is written, or Show answer is tapped. Clean or
  // with misses counts as recalled; a hint or giving up doesn't.
  function writeKey(card) { return session.startedAt + ":" + session.index + ":" + card.id; }
  // answer_ms on the review row: the time from the card showing to the
  // check, capped at five minutes (longer, I'd walked away).
  function noteAnswerMs() {
    var ms = session.shownAt != null && !session.timeVoid ? Date.now() - session.shownAt : null;
    session.answerMs = ms != null && ms <= 300000 ? Math.round(ms) : null;
  }
  // Checked: a flashcard previews its four ratings; a Quiz answer is saved
  // there and then (quiz.js), so stopping part-way loses none.
  function afterCheck(card) {
    if (!session.quiz) { session.preview = previewRatings(wordScheduler(getCache().settings), card, new Date()); return; }
    session.preview = null;
    var id = session.queue[session.index];
    session.quizAnswer = fc.quiz.record(card.vocabId, card.direction, session.correct === true,
      !!session.quiz.retried[id] && session.queue.indexOf(id) !== session.index).id;
  }
  function writeDone(result) {
    var cur = session && !session.checked && currentReviewCard();
    if (!cur || !store.isWriteDirection(cur.card.direction)) return;
    noteAnswerMs();
    session.write = result;
    session.userAnswer = "";
    session.correct = !result.revealed && !result.hints;
    session.checked = true;
    afterCheck(cur.card);
    sayAnswer(cur);
    if (!syncReviewCard()) rerender();
  }
  // A sentence card (English -> sentence) checks on its board
  // (sentence-card.js): right when the pieces read as the sentence, or as
  // another order a native speaker would say; Show answer is a miss.
  function buildDone(result) {
    var cur = session && !session.checked && currentReviewCard();
    if (!cur || cur.card.direction !== "en-sb") return;
    noteAnswerMs();
    session.build = result;
    session.userAnswer = "";
    session.correct = result.right;
    session.checked = true;
    afterCheck(cur.card);
    sayAnswer(cur);
    if (!syncReviewCard()) rerender();
  }
  // Settings › Time per card ran out: the card shows its answer as a
  // miss, Again picked, whatever was typed so far as "You wrote".
  function timeUp() {
    var cur = session && !session.checked && currentReviewCard();
    if (!cur) return;
    session.timedOut = true;
    if (store.isWriteDirection(cur.card.direction)) { writeDone({ misses: 0, hints: 0, revealed: true }); return; }
    if (cur.card.direction === "en-sb") { sentenceCard.giveUp(); return; }
    var input = document.getElementById("fcAnswerInput");
    session.userAnswer = input ? input.value : "";
    session.correct = false;
    session.hint = "";
    session.checked = true;
    afterCheck(cur.card);
    sayAnswer(cur);
    if (!syncReviewCard()) rerender();
  }
  function startCardTimer(shell, card) {
    var secs = store.cardSeconds() * (store.isWriteDirection(card.direction) || card.direction === "en-sb" ? 3 : 1);
    window.RaumeStudy.shared.cardTimer.start(shell.parentNode.querySelector(".fc-card-timer"), writeKey(card), secs * 1000, timeUp);
  }
  function renderReview(panel) {
    if (session.done || !session.queue.length || session.index >= session.queue.length) {
      renderSessionDone(panel);
      return;
    }
    if (!currentReviewCard()) { session.index++; renderReview(panel); return; }

    panel.innerHTML =
      // A focus mode's one toolbar row (shared.js studyBarHtml), then the
      // card: a thin progress bar over the prompt.
      window.RaumeStudy.shared.studyBarHtml(session.quiz ? "Quiz" : "Review") +
      '<div class="fc-review-card">' +
      '<progress class="fc-progress" aria-label="Session progress" max="1" value="0"></progress>' +
      '<div class="fc-prompt"></div>' +
      '<div class="fc-prompt-reading" hidden></div>' +
      // English -> Writing: the pad (write-card.js) in place of the field,
      // and with no field's placeholder to say it, a line saying what to
      // write (in kana / in kanji).
      '<p class="fc-review-ask" hidden></p>' +
      '<div class="fc-write-host" hidden></div>' +
      // English -> sentence: the line I build and the bank of pieces
      // (sentence-card.js), also in place of the field.
      '<div class="fc-build-host" hidden></div>' +
      // One quiet answer line is the whole "answering" screen: Enter (or a
      // phone keyboard's return) checks, and so does the arrow at its end.
      // The placeholder alone (English / Romaji) says what to type -- no
      // separate direction label needed above it.
      '<form class="fc-answer-form" id="fcAnswerForm">' +
      '<input id="fcAnswerInput" type="text" enterkeyhint="go" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">' +
      window.RaumeStudy.shared.CHECK_BUTTON_HTML +
      '</form>' +
      // aria-live so the result is announced when it drops in, without moving
      // focus off the answer field (that focus move was the mobile-keyboard bug).
      '<div class="fc-review-dynamic" aria-live="polite"></div>' +
      "</div>" +
      // A Quiz word's Earlier answers, in their own box under the card.
      (session.quiz ? '<div class="fc-quiz-earlier"></div>' : "");

    window.RaumeStudy.shared.bindStudyBar(panel, endSession, takeBack);
    var form = document.getElementById("fcAnswerForm");
    if (form) form.addEventListener("submit", function (event) { event.preventDefault(); submitCheck(); });
    window.RaumeStudy.shared.keepFieldFocus(form);

    syncReviewCard();
    var input = document.getElementById("fcAnswerInput");
    // Answer in kana: the romaji at the end of the field turns into kana as
    // it's typed, as a Japanese keyboard's romaji input does (a half-typed
    // syllable -- k, ky, a lone n -- waits for its vowel), in katakana for
    // a katakana word. A Japanese keyboard's own composing is left alone.
    if (input) input.addEventListener("input", function (e) {
      if (!input.dataset.kana || e.isComposing) return;
      var m = /^([\s\S]*?)([a-zA-Z'-]*)$/.exec(input.value), conv = window.RaumeStudy.kanaRomaji.toKana(m[2], false);
      conv = m[1] + conv;
      if (input.dataset.kana === "katakana") conv = window.RaumeStudy.shared.toKatakana(conv);
      if (conv !== input.value) input.value = conv;
    });
    if (input && !session.checked && !input.form.hidden) input.focus({ preventScroll: true });
  }

  // Reflect the current session state onto the live review-card shell. Returns
  // false when the shell isn't in the DOM (caller should full-render instead).
  function syncReviewCard() {
    var shell = document.querySelector("#fcPanelDashboard .fc-review-card");
    var cur = session && currentReviewCard();
    if (!shell || !cur) return false;
    var card = cur.card, entry = cur.entry;
    // A Kanji -> reading card shows its word bare (vocab-index.js cardView).
    var view = vidx.cardView(entry, card), dir = view.direction;
    entry = view.entry;
    var prompt = promptFor(entry, dir);
    var context = contextDisplayFor(entry, dir);

    var earlier = shell.parentNode.querySelector(".fc-quiz-earlier");
    if (earlier) earlier.innerHTML = session.checked ? fc.quiz.earlierHtml(card.vocabId, session.quizAnswer) : "";
    var progressEl = shell.parentNode.querySelector(".fc-review-progress");
    if (progressEl) progressEl.textContent = (session.index + 1) + " / " + session.queue.length;
    syncUndoItem();
    shell.dataset.direction = card.direction;
    var ask = shell.querySelector(".fc-review-ask");
    // A kanji read in a word says which kanji it asks.
    ask.hidden = !store.isWriteDirection(card.direction) && card.direction !== "en-sb" && dir !== "kc-ro";
    ask.textContent = ask.hidden ? "" : askLabelFor(card.direction, entry);
    var bar = shell.querySelector(".fc-progress");
    if (bar) { bar.max = session.queue.length; bar.value = session.index; }
    var promptEl = shell.querySelector(".fc-prompt");
    if (prompt.lang) promptEl.setAttribute("lang", "ja"); else promptEl.removeAttribute("lang");
    // No click listener wired here on purpose -- js/vocab/interactions.js
    // already binds a single document-wide delegated handler for every
    // .jp-speak-btn on the page, this card's included. A second listener
    // here used to double-fire speak() per click (this element's own
    // listener, then the same click bubbling to the document handler),
    // and the second call's cancel() -- seeing the first still in flight --
    // wedged the speech engine permanently: exactly the failure mode
    // speak()'s own comment already warns about, just self-inflicted.
    // Kanji -> reading asks with the word bare; checked, its furigana and
    // speaker come back.
    promptEl.innerHTML = prompt.listen ? listenPromptHtml()
      : ((dir === "jk-ro" || dir === "kc-ro") && session.checked && entry.jpRevealHtml) || prompt.html || window.RaumeStudy.shared.englishHtml(prompt.text) +
      (prompt.note ? '<span class="fc-prompt-note"' + (prompt.noteLang ? ' lang="' + prompt.noteLang + '"' : "") + ">" + esc(prompt.note) + "</span>" : "");

    // Once checked, a Japanese -> English card says how the word sounds
    // right under it: the romaji, or for a kanji table's bare character
    // (no furigana of its own) the kana reading. Never before Check -- it
    // would be a clue -- and never on Japanese -> Romaji, which asks for it.
    // The romaji waits for a tap of the word, as it does everywhere in
    // raume; a bare kanji's kana stays out, as furigana would.
    var readingEl = shell.querySelector(".fc-prompt-reading");
    var bareKanji = !!entry.kanji && !!entry.jpReading && entry.jpReading !== entry.jpPlain;
    var readingText = !(session.checked && prompt.lang === "ja" && dir === "jp-en") ? ""
      : entry.kanji ? (bareKanji ? entry.jpReading : "") : (entry.romajiDisplay || "");
    var romajiTap = !!readingText && !entry.kanji;
    readingEl.hidden = !readingText || romajiTap;
    readingEl.textContent = readingText;
    if (romajiTap) {
      promptEl.setAttribute("role", "button");
      promptEl.setAttribute("tabindex", "0");
      promptEl.setAttribute("aria-expanded", "false");
      var toggleReading = function () {
        readingEl.hidden = !readingEl.hidden;
        promptEl.setAttribute("aria-expanded", String(!readingEl.hidden));
      };
      // A speaker inside the prompt (a verb pair has one per form) only speaks.
      promptEl.onclick = function (e) { if (!e.target.closest(".jp-speak-btn")) toggleReading(); };
      promptEl.onkeydown = function (e) { if (e.target === promptEl && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.stopPropagation(); toggleReading(); } };
    } else {
      promptEl.removeAttribute("role");
      promptEl.removeAttribute("tabindex");
      promptEl.removeAttribute("aria-expanded");
      promptEl.onclick = promptEl.onkeydown = null;
    }
    // Listen first: the speaker plays the word, as often as I like; a press
    // leaves the answer field focused (and a phone keyboard up).
    if (prompt.listen) {
      var play = promptEl.querySelector(".fc-ls-play");
      play.addEventListener("mousedown", function (e) { e.preventDefault(); });
      play.addEventListener("click", function () { playListen(entry); });
    }

    var input = shell.querySelector("#fcAnswerInput");
    // Name the field with the prompt it belongs to, so a screen-reader user
    // dropped onto it between cards knows what they're answering.
    input.setAttribute("aria-label", askLabelFor(dir, entry) + (prompt.listen ? "" : ": " + (prompt.text || entry.jpPlain)));
    input.placeholder = answerPlaceholderFor(dir);
    // Answer in kana: the field converts romaji as I type (renderReview).
    var kanaField = vidx.isKanaTarget(dir);
    input.dataset.kana = !kanaField ? "" : vidx.isKatakanaTarget(entry, dir) ? "katakana" : "hiragana";
    if (kanaField) input.setAttribute("lang", "ja"); else input.removeAttribute("lang");
    input.value = session.userAnswer || "";
    var form = shell.querySelector("#fcAnswerForm");
    var dyn = shell.querySelector(".fc-review-dynamic");

    // A writing card has no field: hide it (dropping a phone keyboard) and
    // put the pad there instead -- until checked, when the answer below says
    // it all (the squares would only repeat it).
    var writing = store.isWriteDirection(dir), building = dir === "en-sb";
    var writeHost = shell.querySelector(".fc-write-host"), buildHost = shell.querySelector(".fc-build-host");
    if (form) form.hidden = writing || building;
    if (writeHost) {
      writeHost.hidden = !writing || session.checked;
      if (writing) {
        if (document.activeElement === input) input.blur();
        writeCard.mount(writeHost, writeKey(card), vidx.writeCharsFor(entry, dir), writeDone);
      } else {
        writeHost.innerHTML = "";
      }
    }
    // A sentence card keeps its line once checked: my pieces, marked.
    if (buildHost) {
      buildHost.hidden = !building;
      if (building) {
        if (document.activeElement === input) input.blur();
        sentenceCard.mount(buildHost, writeKey(card), window.RaumeStudy.vocab.rawRow(card.vocabId), buildDone);
      } else {
        buildHost.innerHTML = "";
      }
    }
    if (session.checked) window.RaumeStudy.shared.cardTimer.stop(); else startCardTimer(shell, card);
    // The time to a right answer, from when the card first shows; a card
    // left in the background has none (the kana drill's rule).
    if (!session.checked && session.timedIndex !== session.index) { session.timedIndex = session.index; session.shownAt = Date.now(); session.timeVoid = document.hidden; speech.preload(entry.jpSpoken || entry.jpReading);
      // A listening card plays itself -- after the first of a session, which
      // waits for a tap (iOS lets sound start only from one).
      if (prompt.listen && session.index > 0) playListen(entry);
    }
    if (writing) {
      dyn.innerHTML = session.checked ? writeVerdictHtml(entry, dir, context) + actionRowHtml() + "</div>" : "";
      wireRatings(dyn);
      return true;
    }
    if (building) {
      dyn.innerHTML = session.checked ? buildVerdictHtml(entry) + actionRowHtml() + "</div>" : "";
      wireRomajiTap(dyn);
      wireRatings(dyn);
      if (session.checked) window.RaumeStudy.shared.showAboveKeyboard(dyn.querySelector(".fc-rating-row, .fc-quiz-next-row"));
      return true;
    }

    if (!session.checked) {
      input.classList.remove("fc-answer-locked");
      if (form) form.classList.remove("fc-answer-form-checked");
      dyn.innerHTML = session.hint ? '<p class="fc-answer-hint">' + esc(session.hint) + "</p>" : "";
      return true;
    }

    // Checked: the field collapses -- the "You wrote" line below now carries
    // what I typed -- but stays in the DOM and focused, so a phone's
    // on-screen keyboard doesn't drop between cards.
    input.classList.add("fc-answer-locked");
    if (form) form.classList.add("fc-answer-form-checked");
    var expected = expectedDisplayFor(entry, dir);
    // Wrong answers get a real letter-level comparison (romaji targets) or a
    // plain typed-vs-correct pair (English targets, which accept several
    // synonyms -- diffing characters against just one of them isn't fair).
    var cmp = session.correct ? null : answerCompareHtml(entry, dir, session.userAnswer);
    var typed = (session.userAnswer || "").trim();
    var typedHtml = !typed ? "" : cmp ? cmp.youHtml : esc(typed);
    var answerHtml = cmp ? cmp.correctHtml : window.RaumeStudy.shared.englishHtml(expected);
    var englishNote = entry.englishNote ? '<div class="fc-stage-note">' + esc(entry.englishNote) + "</div>" : "";
    // The well holds the word, never what's already on screen as the prompt.
    // A Japanese prompt (jp-en) gets the answer it asked for. A romaji or English prompt
    // gets the Japanese itself, big with its furigana: the English under it
    // only when it isn't the prompt (ro-en), and on en-ro the romaji opens
    // on a tap of the word, as a lesson note's line opens it.
    var wellHtml;
    if (dir === "jp-en") {
      wellHtml = '<div class="fc-stage-expected">' + answerHtml + "</div>" + englishNote;
    } else if (dir === "kc-ro") {
      // A kanji read in a word: the reading, which kind it is, and every
      // reading the kanji has, so a review shows the whole kanji. The word,
      // now with its furigana, and its English stay in the prompt above.
      wellHtml = '<div class="fc-stage-expected">' + answerHtml + "</div>" +
        '<div class="fc-stage-note">' + esc(entry.kindName) + "</div>" +
        '<div class="fc-stage-meaning" lang="ja">' + esc(entry.kanjiChar + "　" + vidx.kanjiReadingsText(entry)) + "</div>";
    } else if (dir === "jk-ro") {
      // The prompt above now carries the furigana and the English: the well
      // holds the reading asked for.
      wellHtml = '<div class="fc-stage-expected">' + answerHtml + "</div>";
    } else if (dir === "au-ro") {
      // A dictation: the sentence as written, the romaji I was to type
      // (marked where mine differs), and what it means.
      wellHtml = '<div class="fc-answer-jp fc-answer-sentence" lang="ja">' + (entry.jpInlineHtml || esc(entry.jpPlain)) + "</div>" +
        '<div class="fc-stage-meaning">' + answerHtml + "</div>" +
        '<div class="fc-stage-meaning">' + window.RaumeStudy.shared.englishHtml(entry.englishDisplay) + "</div>" + englishNote;
    } else {
      var romaji = dir === "au-en" ? esc(entry.romajiDisplay || "") : dir !== "en-ro" ? "" : vidx.isKanaTarget(dir) ? esc(entry.romajiDisplay || "") : answerHtml;
      wellHtml = '<div class="fc-answer-jp" lang="ja"' + (romaji ? ' role="button" tabindex="0" aria-expanded="false"' : "") + ">" +
          (entry.jpInlineHtml || esc(entry.jpPlain)) + "</div>" +
        (romaji ? '<div class="fc-answer-romaji" hidden>' + romaji + "</div>" : "") +
        (dir === "ro-en" || dir === "au-en" ? '<div class="fc-stage-meaning">' + answerHtml + "</div>" + englishNote : "");
    }
    // A Romaji -> English prompt can't tell namesakes apart (any of their
    // meanings was accepted) -- so the reveal names the others, kanji first.
    // Only other words: the same word in a second table (a vocabulary row
    // and its kanji row) isn’t a namesake, and would only repeat itself.
    var seenJp = {};
    seenJp[entry.jpPlain] = true;
    var sameSound = (dir === "ro-en" || dir === "au-en" ? homophonesOf(entry) : []).filter(function (h) {
      if (seenJp[h.jpPlain]) return false;
      seenJp[h.jpPlain] = true;
      return true;
    });
    var sameSoundHtml = sameSound.length
      ? '<div class="fc-stage-meaning fc-stage-homophones"><span class="fc-answer-label">Same sound</span>' +
        sameSound.map(function (h) {
          return '<span class="fc-homophone"><span lang="ja">' + h.jpInlineHtml + "</span> " + esc(h.englishFull) + "</span>";
        }).join("") + "</div>"
      : "";
    var verdictKind = session.correct ? "ok" : session.timedOut ? "time" : cmp.near ? "almost" : "bad";
    // Typed exactly the answer the well already shows ("peach" over
    // "peach"): the ✓ says it, "You wrote" would only repeat it. On
    // English → Romaji the romaji waits behind a tap, so it stays.
    var fold = function (s) { return String(s || "").toLowerCase().replace(/\s+/g, " ").trim(); };
    // A dictation right is the romaji shown, give or take its stops and
    // capitals.
    var sameAsShown = session.correct && dir === "au-ro" || session.correct && dir !== "en-ro" && !!typed &&
      String(expected || "").split(/\s*,\s*/).concat(expected).some(function (a) { return fold(a) === fold(typed); });
    dyn.innerHTML =
      '<div class="fc-review-verdict ' + (session.correct ? "fc-verdict-ok" : "fc-verdict-bad") + '" tabindex="-1">' +
      window.RaumeStudy.shared.answerStageHtml(verdictKind, wellHtml,
        (session.timedOut ? "Time’s up" + (typedHtml ? " · " : "") : "") + (session.timedOut && !typedHtml || sameAsShown ? "" : window.RaumeStudy.shared.youWroteHtml(typedHtml)),
        (cmp && cmp.note ? '<div class="fc-diff-note">' + cmp.note + "</div>" : "") + sameSoundHtml) +
      // After a wrong (or blank) answer the honest ratings are Again / Hard,
      // so Good / Easy sit at reduced opacity -- still one click away (typos
      // happen), just not the default read.
      actionRowHtml() + "</div>";
    wireRomajiTap(dyn);

    var resultEl = dyn.querySelector(".fc-review-verdict");
    if (resultEl) resultEl.setAttribute("aria-label",
      (session.correct ? "Correct." : session.timedOut ? "Time’s up." : (cmp.near ? "Almost." : "Not quite.")) +
      (session.correct ? "" : " You typed " + (session.userAnswer && session.userAnswer.trim() ? session.userAnswer : "nothing") + ".") +
      " " + context.label + ": " + context.value + "." +
      (sameSound.length ? " Same sound: " + sameSound.map(function (h) { return h.jpPlain + ", " + h.englishFull; }).join("; ") + "." : "") +
      " Answer: " + expected + (entry.englishNote && (dir === "jp-en" || dir === "ro-en" || dir === "au-en") ? ", " + entry.englishNote : "") + ".");
    wireRatings(dyn);
    window.RaumeStudy.shared.showAboveKeyboard(dyn.querySelector(".fc-rating-row, .fc-quiz-next-row"));
    return true;
  }
  // Listen first: the card's whole prompt is Listening's speaker and its
  // hint -- nothing written about the word until it's checked.
  function listenPromptHtml() {
    return '<div class="fc-ls-card fc-listen-prompt">' +
      '<button type="button" class="fc-ls-play" aria-label="' + (session.heard ? "Play it again" : "Play it") + '">' + window.RaumeStudy.shared.LISTEN_ICON + "</button>" +
      '<p class="fc-ls-hint">' + (session.heard ? "Tap to hear it again" : "Tap to listen") + "</p></div>";
  }
  function playListen(entry) {
    if (!session.heard) {
      session.heard = true;
      listenHint("Tap to hear it again");
      var btn = document.querySelector("#fcPanelDashboard .fc-listen-prompt .fc-ls-play");
      if (btn) btn.setAttribute("aria-label", "Play it again");
    }
    speech.speak(entry.jpSpoken || entry.jpReading, function () {
      var cur = session && currentReviewCard();
      if (cur && cur.entry === entry) listenHint("Couldn’t play it · tap to try again");
    });
  }
  function listenHint(text) {
    var hint = document.querySelector("#fcPanelDashboard .fc-listen-prompt .fc-ls-hint");
    if (hint) hint.textContent = text;
  }
  // The answer said aloud once it shows. A sound card is ear training, so
  // it has only its recording, never the device's voice.
  function sayAnswer(cur) {
    speech.speak(cur.entry.jpSpoken || cur.entry.jpReading, store.isListenDirection(cur.card.direction) ? function () {} : undefined);
  }
  // The Japanese in the answer opens its romaji on a tap, as a lesson
  // note's line does.
  function wireRomajiTap(dyn) {
    var jpTap = dyn.querySelector('.fc-answer-jp[role="button"]');
    if (!jpTap) return;
    var toggleRomaji = function () {
      var line = dyn.querySelector(".fc-answer-romaji");
      line.hidden = !line.hidden;
      jpTap.setAttribute("aria-expanded", String(!line.hidden));
    };
    jpTap.addEventListener("click", toggleRomaji);
    jpTap.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleRomaji(); } });
  }
  // A built sentence's reveal: the sentence as written, big with its
  // furigana (its romaji on a tap), and how the build went -- my line
  // above it keeps my pieces, each marked.
  function buildVerdictHtml(entry) {
    var b = session.build || { right: false, revealed: true };
    var how = session.timedOut ? "Time’s up" : b.revealed ? "Not built"
      : !b.right ? "Not quite" : b.reordered ? "Right, in another order" : "Built right";
    var kind = session.timedOut ? "time" : b.right ? "ok" : "bad";
    return '<div class="fc-review-verdict ' + (b.right ? "fc-verdict-ok" : "fc-verdict-bad") + '" tabindex="-1" aria-label="' +
      esc(how + ". Answer: " + entry.jpPlain + ", " + entry.romajiDisplay + ".") + '">' +
      window.RaumeStudy.shared.answerStageHtml(kind,
        '<div class="fc-answer-jp fc-answer-sentence" lang="ja" role="button" tabindex="0" aria-expanded="false">' + (entry.jpInlineHtml || esc(entry.jpPlain)) + "</div>" +
        '<div class="fc-answer-romaji" hidden>' + esc(entry.romajiDisplay || "") + "</div>", esc(how));
  }
  // The rating a checked card suggests, highlighted and taken by Return: a
  // miss, a hint, Show answer or the timer -> Again; a word written with any
  // miss -> Hard (recalled, with effort); otherwise Good. 1-4 still pick any.
  function suggestedRating() {
    if (session.correct === false) return "Again";
    if (session.write && session.write.misses) return "Hard";
    return "Good";
  }
  function ratingRowHtml() {
    var suggested = suggestedRating();
    return '<div class="fc-rating-row' + (session.correct === false ? " fc-rating-row-missed" : "") + '">' + RATING_NAMES.map(function (name) {
      var p = session.preview[name];
      var pick = name === suggested;
      return '<button type="button" class="fc-rating-btn' + (pick ? " fc-rating-pick" : "") + '" data-rating="' + name.toLowerCase() + '"><span class="fc-rating-name">' + name + '</span><span class="fc-rating-interval">' + p.intervalLabel + "</span></button>";
    }).join("") + "</div>";
  }
  // A Quiz question has no ratings: Next, centred under the verdict (or
  // Return) goes on.
  function actionRowHtml() {
    return session.quiz ? '<div class="fc-quiz-next-row"><button type="button" class="fc-btn fc-btn-primary fc-btn-block fc-quiz-next">Next</button></div>' : ratingRowHtml();
  }
  function wireRatings(dyn) {
    dyn.querySelectorAll(".fc-rating-btn").forEach(function (btn) {
      btn.addEventListener("click", function () { rate(btn.dataset.rating); });
    });
    var next = dyn.querySelector(".fc-quiz-next");
    if (next) next.addEventListener("click", quizNext);
  }
  // The written word's reveal: what was asked for as the answer, how it
  // went, and the other spelling -- the word with its kanji under kana, the
  // reading under kanji -- when that differs.
  function writeVerdictHtml(entry, direction, context) {
    var w = session.write || { misses: 0, hints: 0, revealed: true };
    var kana = expectedDisplayFor(entry, direction);
    var how = session.timedOut ? "Time’s up" : w.revealed ? "Not written"
      : w.hints ? "Written with " + w.hints + (w.hints === 1 ? " hint" : " hints")
      : w.misses ? "Written · " + w.misses + (w.misses === 1 ? " miss" : " misses")
      : "Written cleanly";
    var kind = session.timedOut ? "time" : !session.correct ? "bad" : (w.misses ? "almost" : "ok");
    var showJp = !!context.value && context.value !== kana;
    return '<div class="fc-review-verdict ' + (session.correct ? "fc-verdict-ok" : "fc-verdict-bad") + '" tabindex="-1" aria-label="' +
      esc(how + ". Answer: " + kana + "." + (showJp ? " " + context.label + ": " + context.value + "." : "")) + '">' +
      window.RaumeStudy.shared.answerStageHtml(kind,
        '<div class="fc-stage-expected" lang="ja">' + esc(kana) + "</div>" +
        // One line: the meaning row stacks its children, and a verb's two
        // forms (食べる / 食べます) are three of them.
        (showJp ? '<div class="fc-stage-meaning" lang="ja"><span>' + (context.html || esc(context.value)) + "</span></div>" : ""), how);
  }

  // Move to the next card in place (keeping the answer field + its focus, so a
  // phone keyboard survives). Returns false if there's no live shell or the
  // queue is spent -- caller falls back to a full render / the wrap-up.
  function advanceReviewCard() {
    while (session.index < session.queue.length && !currentReviewCard()) session.index++;
    if (session.index >= session.queue.length) return false;
    if (!syncReviewCard()) return false;
    var input = document.getElementById("fcAnswerInput");
    // within the rating click / keydown, so mobile honours it; a writing card has no field
    if (input && !input.form.hidden) input.focus({ preventScroll: true });
    return true;
  }

  // Rating immediately commits the review and advances to the next card --
  // no separate "next review" confirmation screen to click through. The
  // interval each rating will produce is already shown on its own button
  // (from previewRatings, before I pick), so nothing is lost by not
  // pausing here -- and the whole session can run keyboard-only: type,
  // Enter to check, 1-4 to rate and move on, repeat.
  function rate(ratingKey) {
    var ratingName = ratingKey.charAt(0).toUpperCase() + ratingKey.slice(1);
    var ratingNum = RATING_NAMES.indexOf(ratingName) + 1; // Again = 1 … Easy = 4
    var cardId = session.queue[session.index];
    releaseHeld(); // the rating before this one can no longer be undone
    var c = getCache();
    var card = c.cards[cardId];
    var scheduler = wordScheduler(c.settings);
    var now = new Date();
    var base = fsrsRowFields(card);
    var baseReps = card.reps; // captured before mutation -- the sync guard's version number
    var wasNew = card.state === 0; // captured before mutation -- see bumpNewToday below
    var wasReview = card.state === 2; // likewise -- measured recall counts only cards already in review
    // Everything this rating changes, as it was, for its Undo.
    var h = { key: null, now: now, cardId: cardId, wasNew: wasNew, back: copy(card), twins: [],
      marks: sched.todayMarks(now, cardId), proven: {}, provenReps: c.proven ? c.proven.reps : -1,
      streak: streakOf(c.settings), session: session, place: sessionPlace(), log: null, day: null };
    var result = applyRating(scheduler, base, now, ratingName);
    Object.assign(card, result.card);
    // The same word in another table (same direction) takes this result too.
    var twins = sched.mirrorTwins(card, function (t) { h.twins.push({ id: t.id, back: copy(t) }); });
    [card].concat(twins).forEach(function (t) { h.proven[t.id] = !!(c.proven && c.proven.ids[t.id]); });
    // A proven recall, or an Again that ends one (scheduling noteRecall).
    [card].concat(twins).forEach(function (t) { sched.noteRecall(c, t.id, base, ratingNum, now); });
    // Counts against today's new-card allowance the moment a new card is
    // actually studied, not when it's merely offered -- a card queued but
    // never reached (session ended early) shouldn't use up the allowance.
    if (wasNew) bumpNewToday(now, cardId); else sched.markReviewedToday(now, cardId);
    if (isGuestMode()) {
      // No server -- keep a capped local history. Beyond the day (for the
      // weekly chart) each entry carries what the Dashboard's mistake
      // insights need: which word, the rating, and whether the typed answer
      // was wrong (rating "Again" or a failed check both count as a miss).
      c.reviewLogs.push(h.log = {
        date: localDateStr(now), ts: now.getTime(), vocabId: card.vocabId,
        // The card and its state before the review, for Fit to my reviews.
        cardId: cardId, state: base.state,
        rating: ratingNum, wrong: ratingNum === 1 || session.correct === false,
        ms: session.correct === true && session.answerMs != null ? session.answerMs : undefined
      });
      if (c.reviewLogs.length > 1000) c.reviewLogs = c.reviewLogs.slice(-1000);
      var counted = wasReview && sched.testsRecall(card, vidx.getVocabIndex()[card.vocabId]);
      h.day = { date: localDateStr(now), had: !!(c.reviewDays && c.reviewDays[localDateStr(now)]), counted: counted, remembered: ratingNum > 1 };
      store.noteReviewDay(c, h.day.date, counted, ratingNum > 1);
      h.key = "g" + now.getTime();
    } else {
      // Held back from sync while it can be undone (data-ops syncOutbox).
      c.logsOutbox.push({
        clientReviewId: h.key = uuid(), cardId: cardId, baseCard: { reps: baseReps },
        answerMs: session.correct === true ? session.answerMs : null,
        resultCard: result.card, logFields: result.log, holdUntil: now.getTime() + UNDO_MS
      });
    }
    recordStudyActivity(now);
    store.saveCache();
    // Earlier reviews go now; this one, and its twins' copy, once its Undo has gone.
    if (!isGuestMode()) syncOutbox();
    h.at = card.last_review; h.reps = card.reps; h.twinCards = twins;
    hold(h, UNDO_MS);
    // This review changed today's counts -- drop the cached weekly chart and
    // mistake insights so the Dashboard recomputes them on the next visit.
    weeklyActivity = null;
    invalidateInsights();
    session.seen[cardId] = true;
    if (sched.backInSession(card, now)) sched.requeueMissed(session.queue, session.index, cardId);
    session.reviewedCount++;
    if (session.correct === true) session.correctCount++;
    // The wrap-up's tiles: each word once, in the order I met it, missed
    // when any of its cards was.
    if (!(card.vocabId in session.missed)) { session.words.push(card.vocabId); session.missed[card.vocabId] = false; }
    if (session.correct !== true) session.missed[card.vocabId] = true;
    nextCard();
    // The session's last card: its wrap-up has no ⋯, so Undo shows there.
    if (session.index >= session.queue.length) {
      hold(h, LAST_UNDO_MS);
      h.close = window.RaumeStudy.shared.undoToast({ message: "Rated " + ratingName, onUndo: undoRating });
    }
  }
  // Undo for a mis-tapped rating: in the review's ⋯ menu (or Cmd+Z), never
  // floating over the cards. For UNDO_MS the review stays on this
  // device -- signed in, held in the outbox, so taking it back needs
  // nothing from the account. Undo puts back the card, its twins, its
  // proven recall, today's lists, the streak, the guest history and the
  // session, and shows the card again to rate. Only the last rating can be
  // undone: the next one, its time passing, the session's end or leaving
  // raume sends it.
  var UNDO_MS = 60000, LAST_UNDO_MS = 6000, held = null;
  function copy(o) { return JSON.parse(JSON.stringify(o)); }
  function streakOf(s) { return { current_streak: s.current_streak, longest_streak: s.longest_streak, last_study_date: s.last_study_date }; }
  var PLACE_KEYS = ["index", "done", "checked", "correct", "preview", "userAnswer", "hint", "spellHinted", "write", "build", "heard", "timedOut", "answerMs", "reviewedCount", "correctCount"];
  function sessionPlace() {
    var p = { queue: session.queue.slice(), seen: Object.assign({}, session.seen), words: session.words.slice(), missed: Object.assign({}, session.missed) };
    PLACE_KEYS.forEach(function (k) { p[k] = session[k]; });
    return p;
  }
  function hold(h, ms) {
    held = h;
    clearTimeout(h.timer);
    h.until = h.now.getTime() + ms;
    h.timer = setTimeout(releaseHeld, ms);
  }
  // The ⋯ menu's Undo rating: there only while this session's last rating
  // can be taken back.
  function syncUndoItem() {
    var item = document.querySelector('#fcPanelDashboard [data-study="undo"]');
    if (item) item.hidden = !(held && held.session === session);
  }
  function takeBack() {
    try { undoRating(); } catch (e) { /* too late: already saved, the item has gone */ }
  }
  // The held rating goes ahead: synced, its twins' copy sent, and a wrap-up
  // on screen drawn again so what it earned is noted (noteJourney waits).
  // Returns the sync it starts, for signing out to wait on.
  function releaseHeld() {
    var h = held, sent;
    if (!h) return;
    held = null;
    clearTimeout(h.timer);
    if (h.close) h.close();
    syncUndoItem();
    if (!isGuestMode()) {
      var c = getCache(), entry = c.logsOutbox.filter(function (e) { return e.clientReviewId === h.key; })[0];
      if (entry) { delete entry.holdUntil; store.saveCache(); }
      sent = syncOutbox();
      if (h.twinCards.length) sent = Promise.all([sent, dataOps.pushTwinCards(h.twinCards)]);
    }
    // What it earned is noted now (mid-session, the wrap-up notes it); a
    // wrap-up on screen is drawn again only to name a new award.
    var wrapUp = !!(session && session === h.session && document.querySelector(".fc-session-done"));
    if (wrapUp || !session || session.done) {
      var now = new Date(), was = Object.keys((getCache().journey || {}).awards || {}).length;
      noteJourney(now, sched.computeStats(now));
      if (wrapUp && Object.keys(getCache().journey.awards).length !== was) rerender();
    }
    return sent;
  }
  window.addEventListener("pagehide", releaseHeld);
  // An iPhone can suspend raume in the background: sent before it does.
  document.addEventListener("visibilitychange", function () { if (document.hidden) releaseHeld(); });
  // Too late (the toast held open past its time): the toast says so.
  function tooLate(h) {
    if (h) { h.close = null; releaseHeld(); }
    return new Error("it’s already saved.");
  }
  function undoRating() {
    var h = held;
    if (!h || Date.now() >= h.until) throw tooLate(h);
    var c = getCache();
    if (!isGuestMode() && !c.logsOutbox.some(function (e) { return e.clientReviewId === h.key; })) throw tooLate(h);
    held = null;
    clearTimeout(h.timer);
    var card = c.cards[h.cardId];
    if (card) store.putBack(card, h.back);
    h.twins.forEach(function (tw) { if (c.cards[tw.id]) store.putBack(c.cards[tw.id], tw.back); });
    // The proven recall as it was; stamped now, so another window that
    // took the rating in gives way to this (store joinProven).
    if (c.proven) {
      Object.keys(h.proven).forEach(function (id) {
        if (h.proven[id]) c.proven.ids[id] = true; else delete c.proven.ids[id];
        c.proven.live[id] = Date.now();
      });
      if (c.proven.reps >= 0 && h.provenReps >= 0) c.proven.reps = h.provenReps;
    }
    sched.unmarkToday(h.now, h.cardId, h.marks, h.wasNew);
    if (h.log) {
      var i = c.reviewLogs.indexOf(h.log);
      if (i !== -1) c.reviewLogs.splice(i, 1);
      var v = c.reviewDays && c.reviewDays[h.day.date];
      if (v) {
        v[0] = Math.max(0, v[0] - 1);
        if (h.day.counted) { v[1] = Math.max(0, v[1] - 1); if (h.day.remembered) v[2] = Math.max(0, v[2] - 1); }
        if (!h.day.had && !v[0]) delete c.reviewDays[h.day.date];
      }
    }
    store.noteUndone(c, h.key, { card: h.cardId, at: h.at, reps: h.reps, back: h.back, ts: h.log ? h.log.ts : 0,
      twins: h.twins, marks: h.marks, date: localDateStr(h.now) });
    c.logsOutbox = c.logsOutbox.filter(function (e) { return e.clientReviewId !== h.key; });
    // The streak, if this rating was the day's first.
    var s = c.settings, was = h.streak;
    var streakMoved = Object.keys(was).some(function (k) { return s[k] !== was[k]; });
    if (streakMoved) Object.assign(s, was);
    store.saveCache();
    if (streakMoved) dataOps.pushSettings(was);
    weeklyActivity = null;
    invalidateInsights();
    // Back to the card, answered, its ratings showing.
    if (session && session === h.session) {
      var p = h.place;
      session.queue = p.queue; session.seen = p.seen; session.words = p.words; session.missed = p.missed;
      PLACE_KEYS.forEach(function (k) { session[k] = p[k]; });
    }
    rerender();
  }
  // Quiz's Next: the answer is already saved (afterCheck). A miss comes
  // back once at the end of the round, and both tries count; a round
  // finished is a study day for the streak, as a finished game is.
  function quizNext() {
    if (!session || !session.quiz || !session.checked) return;
    tallyQuiz(false);
    if (session.index + 1 >= session.queue.length) logQuizRound(false);
    nextCard();
  }
  // The checked question into the round's counts and words -- on Next, or
  // on leaving with it checked (its answer is saved already). `leaving`:
  // a miss has no end of the round to come back at.
  function tallyQuiz(leaving) {
    var id = session.queue[session.index], card = sessionCard(id);
    session.seen[id] = true;
    session.reviewedCount++;
    if (session.correct === true) session.correctCount++;
    // A round's score is its first tries; a miss's second go is practice.
    if (!session.quiz.retried[id] || session.queue.indexOf(id) === session.index) {
      session.quiz.asked++;
      if (session.correct === true) session.quiz.right++;
    }
    if (session.correct !== true && session.quiz.missed.indexOf(card.vocabId) === -1) session.quiz.missed.push(card.vocabId);
    if (session.correct !== true && !leaving && !session.quiz.retried[id]) { session.quiz.retried[id] = true; session.queue.push(id); }
    if (!(card.vocabId in session.missed)) { session.words.push(card.vocabId); session.missed[card.vocabId] = false; }
    if (session.correct !== true) session.missed[card.vocabId] = true;
    session.checked = false;
  }
  // The round into the games' log (puzzle-runs.js, mode "quiz") once: its
  // first-try score, time and missed words, for Quiz stats. A finished
  // round is a study day there; one ended early isn't.
  function logQuizRound(ended) {
    var q = session.quiz;
    if (q.logged || !q.asked || !fc.puzzleRuns) return;
    q.logged = true;
    fc.puzzleRuns.record({ mode: "quiz", n: q.asked, right: q.right, ms: Date.now() - session.startedAt, setup: q.setup, missed: q.missed, ended: ended });
  }
  function nextCard() {
    speech.dropPending();
    session.index++;
    session.checked = false;
    session.userAnswer = "";
    session.hint = "";
    session.spellHinted = false;
    session.write = null;
    session.build = null;
    session.heard = false;
    session.timedOut = false;
    // Advance in place where we can (keeps the answer field + a phone keyboard
    // alive); full render for the wrap-up at the end of the queue.
    if (session.done || session.index >= session.queue.length || !advanceReviewCard()) rerender();
  }

  // Review keyboard shortcuts. Space / Enter check the answer (Space is left
  // alone while the answer field is focused so it can still be typed into
  // answers like "hot water"); once checked, Enter takes the highlighted
  // rating (Good when right, Again when wrong) -- a phone's return key is
  // under my thumb, its letter keyboard has no 1-4 -- and 1-4 pick any.
  // Nothing here can pick a rating before the answer has been checked, or
  // skip the check.
  document.addEventListener("keydown", function (event) {
    if (!session || document.body.dataset.activePage !== "flashcards") return;
    // A review left open under another tab mustn't take that tab's keys
    // (Word chain's field, say).
    var fc = window.RaumeStudy.flashcards;
    if (fc.getActiveTab && fc.getActiveTab() !== "dashboard") return;
    // Cmd+Z (Ctrl+Z) takes the last rating back while it can be --
    // unless I'm typing an answer, where it's the field's own undo.
    var field = document.getElementById("fcAnswerInput");
    if (held && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && (event.key || "").toLowerCase() === "z" &&
        !(document.activeElement === field && field.value)) {
      event.preventDefault();
      var undoBtn = document.querySelector(".undo-toast .undo-toast-btn");
      if (held.close && undoBtn) undoBtn.click(); else if (held.session === session) takeBack();
      return;
    }
    // An IME confirming a conversion, a shortcut chord, or a key meant for
    // another focused control (End session, the speaker, a menu) is not an
    // answer key -- swallowing it here used to check the card instead of
    // ending the session or playing the word.
    if (event.isComposing || event.keyCode === 229 || event.metaKey || event.ctrlKey || event.altKey) return;
    var focused = document.activeElement;
    if (focused && focused.id !== "fcAnswerInput" && focused.id !== "fcBackToDashboard" && !focused.classList.contains("fc-rating-btn")
        && focused.matches && focused.matches("button, a[href], input, select, textarea, [contenteditable], [role=button], [role=menuitem]")) return;
    var isSubmitKey = event.key === "Enter" || event.key === " ";

    var backBtn = document.getElementById("fcBackToDashboard");
    if (backBtn) { // session-complete screen
      if (isSubmitKey) { event.preventDefault(); backBtn.click(); }
      return;
    }
    var typing = document.activeElement === document.getElementById("fcAnswerInput");
    if (!session.checked) {
      // Enter always checks -- wired here rather than left to the form's
      // implicit submission, which some browsers don't fire from a focused
      // field. Space only checks when the field isn't focused (it's a real
      // character in answers like "hot water").
      if (event.key === "Enter" || (event.key === " " && !typing)) { event.preventDefault(); submitCheck(); }
      return;
    }
    // A Quiz question has Next, not ratings: Return goes on.
    if (session.quiz) {
      if (event.key === "Enter") { event.preventDefault(); quizNext(); }
      return;
    }
    var idx = event.key === "Enter" ? RATING_NAMES.indexOf(suggestedRating()) : ["1", "2", "3", "4"].indexOf(event.key);
    if (idx === -1) return;
    event.preventDefault();
    var btn = document.querySelector('.fc-rating-btn[data-rating="' + RATING_NAMES[idx].toLowerCase() + '"]');
    if (btn) btn.click();
  });

  // Leaving the app mid-card voids its time, as in the kana drill.
  document.addEventListener("visibilitychange", function () {
    if (document.hidden && session && !session.checked) session.timeVoid = true;
  });

  // Practice a word straight from the Dashboard's "Missed today" list.
  document.addEventListener("click", function (event) {
    var btn = event.target.closest && event.target.closest("[data-review-vocab]");
    if (!btn) return;
    startSessionForVocab(btn.dataset.reviewVocab);
  });

  return {
    renderDashboard: renderDashboard, renderStats: renderStats, renderAwards: renderAwards, renderWordList: renderWordList,
    invalidateInsights: invalidateInsights, dueForecast: dueForecast, studyNowCount: studyNowCount,
    getSession: getSession, setSession: setSession, releaseHeld: releaseHeld, startSessionForWords: startSessionForWords, startQuiz: startQuiz,
    awardsEarnedBy: awardsEarnedBy, newAwardsHtml: newAwardsHtml,
    vizTitle: vizTitle, progressBarHtml: progressBarHtml, goLabel: goLabel, todayPractice: todayPractice
  };
})();
