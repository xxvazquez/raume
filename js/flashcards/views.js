// Flashcards -- the Library tab (key "manage"), Settings and Help (RaumeStudy.flashcards.views).
//
// Manage: browse every vocab entry by category > table, add / pause / restore
// individually or a whole table at once. Settings: Study Directions, the FSRS
// knobs, and the daily new-card cap. Help: the reference card.
// Nothing here deletes a card or its history -- pause only archives.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.flashcards = window.RaumeStudy.flashcards || {};
window.RaumeStudy.flashcards.views = (function () {
  "use strict";

  var fc = window.RaumeStudy.flashcards;
  var store = fc.store, vidx = fc.vocabIndex, dataOps = fc.dataOps, dashboard = fc.dashboard, sched = fc.scheduling;
  var esc = window.RaumeStudy.shared.escapeHtml;

  var getCache = store.getCache, hasActiveSession = store.hasActiveSession, isTablePaused = store.isTablePaused;
  var setTablePaused = dataOps.setTablePaused;
  var DIRECTIONS = store.DIRECTIONS, DIRECTION_LABEL = store.DIRECTION_LABEL;
  var getVocabIndex = vidx.getVocabIndex;
  var addVocab = dataOps.addVocab, archiveVocab = dataOps.archiveVocab;
  var withTimeout = dataOps.withTimeout;
  var addVocabs = dataOps.addVocabs, archiveVocabs = dataOps.archiveVocabs;
  var refreshData = dataOps.refreshData;
  var saveFsrsSettings = dataOps.saveFsrsSettings, saveQueueSettings = dataOps.saveQueueSettings, saveDirectionSettings = dataOps.saveDirectionSettings;
  var getKanaFsrs = dataOps.getKanaFsrs, saveKanaFsrs = dataOps.saveKanaFsrs;
  var invalidateInsights = dashboard.invalidateInsights;

  // The app shell / tab routing live in the bootstrap module -- reached lazily
  // so this file does not depend on its load order.
  function rerender() { window.RaumeStudy.flashcards.render(); }

  var manageFilter = "all"; // all | mine | archived
  var manageExpandedTables = {}; // tableId -> true; session-only UI state, collapsed (absent) by default
  // Same chevron used for every other collapse/expand control in the app
  // (sidebar groups, Overview rows) -- kept here rather than exported from
  // the vocab modules since it's a tiny, self-contained bit of markup.
  var CHEVRON_ICON = window.RaumeStudy.shared.chevron("down");

  // The per-table Manage actions. Each carries a full label ("Pause table")
  // and a short one ("Pause") -- a phone shows the short word, never a bare
  // icon (no hover there to explain one), and it still leaves the table
  // name room. The icon stays in the markup for anything that wants it.
  var SVG_OPEN = '<svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  var TABLE_ACTIONS = {
    "add-table": {
      label: "Add table", short: "Add",
      title: "Adds every word in this table to your flashcards (skips any row you’ve hidden on the vocabulary page)",
      icon: SVG_OPEN + '<path d="M9 4v10M4 9h10"/></svg>'
    },
    "remove-table": {
      label: "Pause table", short: "Pause",
      title: "Pause the whole table — its cards keep every bit of their progress and drop out of review until you resume it",
      icon: SVG_OPEN + '<path d="M6 4v10M12 4v10"/></svg>'
    },
    "resume-table": {
      label: "Resume table", short: "Resume",
      title: "Resume this table — every card picks up its own progress exactly where it left off",
      icon: SVG_OPEN + '<path d="M3 9a6 6 0 1 1 1.8 4.3M3 13V9h4"/></svg>'
    },
    "restore-table": {
      label: "Restore table", short: "Restore",
      title: "Un-pause every individually paused word in this table, progress intact",
      icon: SVG_OPEN + '<path d="M3 9a6 6 0 1 1 1.8 4.3M3 13V9h4"/></svg>'
    }
  };
  function tableActionBtn(action, tableId) {
    var a = TABLE_ACTIONS[action];
    return '<button type="button" class="fc-btn fc-btn-tableaction" data-table-action="' + action +
      '" data-table-id="' + tableId + '" title="' + esc(a.title) + '" aria-label="' + esc(a.label) + '">' +
      '<span class="fc-btn-ic" aria-hidden="true">' + a.icon + '</span>' +
      '<span class="fc-btn-tx">' + a.label + '</span>' +
      '<span class="fc-btn-tx-short" aria-hidden="true">' + a.short + '</span></button>';
  }

  // Same iOS list as the masthead Help page: a small grey header over a
  // white card of two-line rows -- the term, then one short plain line -- so
  // the screen scans instead of reading as paragraphs.
  function renderHelp(panel) {
    panel.innerHTML =
      '<h3 class="help-head">Adding &amp; pausing</h3>' +
      '<ul class="help-rows help-card">' +
      '<li><span class="help-term">Add</span><span class="help-desc">A whole table from Library, or single words from Library or a search result.</span></li>' +
      '<li><span class="help-term">Pause</span><span class="help-desc">Stops reviews but keeps all progress. Paused words collect under Archived.</span></li>' +
      '<li><span class="help-term">Pause table</span><span class="help-desc">Under My flashcards, the whole table sleeps; Resume brings every card back as it was.</span></li>' +
      '<li><span class="help-term">Undo</span><span class="help-desc">Right after a pause, Undo at the bottom takes it back.</span></li>' +
      '<li><span class="help-term">Swipe a word</span><span class="help-desc">On a phone, swipe a Library word left to Pause, Add or Restore it.</span></li>' +
      '<li><span class="help-term">Nothing is deleted</span><span class="help-desc">Scheduling and review history are kept for good.</span></li>' +
      '<li><span class="help-term">Your own words</span><span class="help-desc">Add them in Customize › My words, then study them like any other.</span></li>' +
      '</ul>' +
      '<h3 class="help-head">Library icons</h3>' +
      '<ul class="help-rows help-card fc-help-status">' +
      '<li><span class="fc-status fc-status-none">' + STATUS_META.none.glyph + '</span> Not added</li>' +
      '<li><span class="fc-status fc-status-active">' + STATUS_META.active.glyph + '</span> In flashcards</li>' +
      '<li><span class="fc-status fc-status-due">' + STATUS_META.due.glyph + '</span> Due for review now</li>' +
      '<li><span class="fc-status fc-status-archived">' + STATUS_META.archived.glyph + '</span> Paused</li>' +
      '</ul>' +
      '<h3 class="help-head">Reviewing</h3>' +
      '<ul class="help-rows help-card">' +
      '<li><span class="help-term">Checking</span><span class="help-desc">Type the answer, then Return or ↑. Leave it blank to just see the answer. It shows in a grey box, ✓ or ✕ and what I typed under it.</span></li>' +
      '<li><span class="help-term"><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd></span><span class="help-desc">Again, Hard, Good, Easy — tap one or press its number. Return takes the highlighted one: Good when right, Again when wrong (kana go by reading speed). Again comes back later in the session.</span></li>' +
      '<li><span class="help-term">‹ Review, End session</span><span class="help-desc">Both stop early (End session is in ⋯); every rating is already saved.</span></li>' +
      '<li><span class="help-term">Several meanings</span><span class="help-desc">Any one counts, or several together: grandfather, old man.</span></li>' +
      '<li><span class="help-term">A word in two tables</span><span class="help-desc">A class table’s copy of a word takes raume’s meanings too, and the other way round.</span></li>' +
      '<li><span class="help-term">Plurals</span><span class="help-desc">Don’t matter, and nor does a or the: grape for grapes, bananas for banana.</span></li>' +
      '<li><span class="help-term">Grey note</span><span class="help-desc">A hint like “before a noun” — type just the meaning.</span></li>' +
      '<li><span class="help-term">Wrong language</span><span class="help-desc">Romaji on an English card (or the reverse) isn’t marked wrong — type the other one.</span></li>' +
      '<li><span class="help-term">Typo</span><span class="help-desc">One letter off in the English (bannana) gets one more go before it’s marked.</span></li>' +
      '<li><span class="help-term">Another word</span><span class="help-desc">A different word for the same English (kantan for “easy”) isn’t marked wrong — try again.</span></li>' +
      '<li><span class="help-term">Same sound</span><span class="help-desc">Romaji like atsui can be several words — any of their meanings counts.</span></li>' +
      '<li><span class="help-term">Audio</span><span class="help-desc">Plays when the answer shows; the speaker plays it again.</span></li>' +
      '<li><span class="help-term">Picture</span><span class="help-desc">A word with a drawing shows it with the answer.</span></li>' +
      '<li><span class="help-term">Kanji cards</span><span class="help-desc">Its meaning, and any one reading — yama or san.</span></li>' +
      '<li><span class="help-term">New words</span><span class="help-desc">Each starts on its meaning; its other cards follow once I’ve seen it.</span></li>' +
      '<li><span class="help-term">Study directions</span><span class="help-desc">Settings switches each kind of card on or off, grouped by what the card shows — progress is kept.</span></li>' +
      '<li><span class="help-term">Romaji on a tap</span><span class="help-desc">After the answer, tap the Japanese word for its romaji.</span></li>' +
      '<li><span class="help-term">Answer in kana</span><span class="help-desc">Say it in romaji takes kana: romaji I type turns into kana.</span></li>' +
      '<li><span class="help-term">Time per card</span><span class="help-desc">Off until I set it: a line under the toolbar runs down, then the answer shows as a miss. Time per kana does the same for kana.</span></li>' +
      (window.RaumeStudy.flashcards.appBadge && window.RaumeStudy.flashcards.appBadge.supported
        ? '<li><span class="help-term">Badge</span><span class="help-desc">Settings › App icon puts the number of cards to study on raume’s icon.</span></li>' : '') +
      '<li><span class="help-term">Writing</span><span class="help-desc">Off until you turn it on: write the word stroke by stroke, in kana (みず) or with its kanji (水).</span></li>' +
      '<li><span class="help-term">Verb forms</span><span class="help-desc">Off until you turn them on: type a verb’s polite form (〜ません, 〜ました, て-form) or plain form (〜ない, 〜た) in romaji.</span></li>' +
      '</ul>' +
      '<h3 class="help-head">Dashboard</h3>' +
      '<ul class="help-rows help-card">' +
      '<li><span class="help-term">Rings</span><span class="help-desc">Review: today’s due cards done. Learn: new cards, of your daily number. Play: one game or puzzle.</span></li>' +
      '<li><span class="help-term">Study now</span><span class="help-desc">Starts today’s due reviews and new cards; the number is how many.</span></li>' +
      '<li><span class="help-term">Study from</span><span class="help-desc">All flashcards, one JLPT level’s words or several together (N5 + N4), the words not on the JLPT lists, or one table. Study now follows it; the rings still count everything.</span></li>' +
      '<li><span class="help-term">Streak</span><span class="help-desc">Days in a row you studied: a review, kana, or a finished puzzle or game. The dots are this week.</span></li>' +
      '<li><span class="help-term">Missed today</span><span class="help-desc">Words you missed, most-missed first — tap one to practise it.</span></li>' +
      '<li><span class="help-term">Leeches</span><span class="help-desc">Words forgotten 8+ times after learning. Pause, or Keep studying.</span></li>' +
      '<li><span class="help-term">Stats</span><span class="help-desc">Everything else: your progress, awards and every chart.</span></li>' +
      '</ul>' +
      '<h3 class="help-head">Stats</h3>' +
      '<ul class="help-rows help-card">' +
      '<li><span class="help-term">Awards</span><span class="help-desc">Grey ones show how far along you are; tap one for what it’s for.</span></li>' +
      '<li><span class="help-term">Highlights</span><span class="help-desc">A line only when there’s news, like a new best Match pace.</span></li>' +
      '<li><span class="help-term">Due next 7 days</span><span class="help-desc">Cards coming due each day; overdue counts as today.</span></li>' +
      '<li><span class="help-term">Trends</span><span class="help-desc">Your last 90 days against your year; it appears after 120 days of study.</span></li>' +
      '<li><span class="help-term">Puzzles · Games</span><span class="help-desc">Solved or played, this week, the latest three and See stats.</span></li>' +
      '<li><span class="help-term">Words to review</span><span class="help-desc">Words you often miss, as a table to sort and print; ⋯ hides a column.</span></li>' +
      '</ul>' +
      '<h3 class="help-head">Kana</h3>' +
      '<ul class="help-rows help-card">' +
      '<li><span class="help-term">Chart</span><span class="help-desc">The gojūon, vowels across, consonants down. Each kana\'s ring is how it stands: full known, half learning, broken tricky, empty new.</span></li>' +
      '<li><span class="help-term">Groups</span><span class="help-desc">Gojūon, dakuten, handakuten, yōon (combinations, きゃ) and sokuon (small っ), for each script. Katakana adds chōon (long vowels, ー) and foreign sounds (ファ, ティ). Each row shows a few of its kana under its name.</span></li>' +
      '<li><span class="help-term">Answering</span><span class="help-desc">See a kana, type its reading in romaji. A miss shows the kana I read beside it.</span></li>' +
      '<li><span class="help-term">Speed</span><span class="help-desc">The time to answer shows after a right one. Read on sight, Return takes Easy; steady, Good; slow, Hard.</span></li>' +
      '<li><span class="help-term">Progress</span><span class="help-desc">At the foot of the tab: each script practised, my reading speed and the kana still slow, as on the Dashboard.</span></li>' +
      '<li><span class="help-term">Schedule</span><span class="help-desc">Its own FSRS schedule and settings, separate from word cards. A new kana comes back once more the same day, then days apart.</span></li>' +
      '</ul>' +
      '<h3 class="help-head">Puzzles</h3>' +
      '<ul class="help-rows help-card">' +
      '<li><span class="help-term">Setup</span><span class="help-desc">Pick the puzzle, where the words come from, their JLPT level, the script and how many, then Start. ‹ goes back.</span></li>' +
      '<li><span class="help-term">Words from</span><span class="help-desc">Your flashcards (leaning toward words you’re still learning), or as many tables as you like. Each new puzzle or game avoids the last two’s words.</span></li>' +
      '<li><span class="help-term">JLPT level</span><span class="help-desc">All, or tick one level or several (N5 + N4, or Not on the lists) to play only their words.</span></li>' +
      '<li><span class="help-term">Layout</span><span class="help-desc">A crossword’s clues numbered beside the grid, or each in a square before its answer (Arrows).</span></li>' +
      '<li><span class="help-term">Solving</span><span class="help-desc">Tap a square or clue and type; tap a crossing square again to switch direction. Right squares turn teal and lock.</span></li>' +
      '<li><span class="help-term">Hint</span><span class="help-desc">Fills the square you’re on, or the next wrong one. In a word search, shows a word.</span></li>' +
      '<li><span class="help-term">Check</span><span class="help-desc">Marks wrong squares and says how many are left.</span></li>' +
      '<li><span class="help-term">Solved</span><span class="help-desc">The time, the words and any hints, then New puzzle or Stats. The grid stays to look over.</span></li>' +
      '<li><span class="help-term">How to play</span><span class="help-desc">On the setup screen and in ⋯: each puzzle and game’s rules, step by step, with a drawing of each move.</span></li>' +
      '<li><span class="help-term">⋯ menu</span><span class="help-desc">New puzzle, How to play, Reveal, Clear, Save as PDF, Stats.</span></li>' +
      '<li><span class="help-term">Notes</span><span class="help-desc">On a wide window, a scratch pad beside the grid.</span></li>' +
      '<li><span class="help-term">Word search</span><span class="help-desc">Type the reading beside a word first, if it helps. Drag across a word, or tap its first and last letter. Any direction, backwards too.</span></li>' +
      '</ul>' +
      '<h3 class="help-head">Games</h3>' +
      '<ul class="help-rows help-card">' +
      '<li><span class="help-term">Setup</span><span class="help-desc">Pick the game and its words, as for Puzzles, then Start. ⏸ pauses; ⋯ has New game and Restart.</span></li>' +
      '<li><span class="help-term">Match</span><span class="help-desc">Tap a word, then its meaning, against the clock. A wrong pair adds a second.</span></li>' +
      '<li><span class="help-term">Pace medal</span><span class="help-desc">Match’s end card: gold under 2s a pair, silver under 3s, bronze under 4s.</span></li>' +
      '<li><span class="help-term">Listening</span><span class="help-desc">Tap ▶ to hear a word, then pick its meaning.</span></li>' +
      '<li><span class="help-term">Sentences</span><span class="help-desc">Build: tap the pieces into order. Particles: fill each circle. Verb form: pick the verb’s form. Meaning: pick the English.</span></li>' +
      '<li><span class="help-term">Word chain</span><span class="help-desc">Type a word starting with the kana the last one ends on; romaji turns into kana. ⓘ has the rules.</span></li>' +
      '<li><span class="help-term">Progress line</span><span class="help-desc">Under the toolbar, a segment a question (a pair in Match): teal when right first time, apricot when missed.</span></li>' +
      '<li><span class="help-term">Stats</span><span class="help-desc">On the setup screen or ⋯, for puzzles too: bests, a trend, and your tricky words — Practise these plays just them.</span></li>' +
      '</ul>' +
      '<h3 class="help-head">Syncing</h3>' +
      '<ul class="help-rows help-card">' +
      '<li><span class="help-term">Signed in</span><span class="help-desc">Saved on this device first, then synced to your account.</span></li>' +
      '<li><span class="help-term">Preferences</span><span class="help-desc">Answer in kana, Time per card, Study from, Options and game setups follow the account; the newer change wins.</span></li>' +
      '<li><span class="help-term">Offline</span><span class="help-desc">Everything keeps working; changes sync on their own when you’re back.</span></li>' +
      '<li><span class="help-term">Status</span><span class="help-desc"><em>Syncing…</em>, <em>Offline</em>, or <em>couldn’t sync</em> with Sync now to retry.</span></li>' +
      '<li><span class="help-term">What’s pending?</span><span class="help-desc">Lists exactly what hasn’t reached your account yet.</span></li>' +
      '<li><span class="help-term">Signing out</span><span class="help-desc">Anything not yet synced stays on this device and syncs the next time you sign in here.</span></li>' +
      '<li><span class="help-term">Guest</span><span class="help-desc">Starts with Fruits added; everything stays in this browser.</span></li>' +
      '<li><span class="help-term">Back up</span><span class="help-desc">Settings › Back up &amp; restore saves everything to one file — notes too when signed in.</span></li>' +
      '<li><span class="help-term">Restore</span><span class="help-desc">Signed in, it adds back what the account is missing; as a guest, it replaces this browser’s data.</span></li>' +
      '</ul>';
  }

  // --- Manage: browse every vocab entry, add / pause / restore ---
  function cardsForVocab(vocabId) {
    return Object.keys(getCache().cards).map(function (id) { return getCache().cards[id]; }).filter(function (c) { return c.vocabId === vocabId; });
  }
  function vocabState(vocabId) {
    var cards = cardsForVocab(vocabId);
    if (!cards.length) return "none";
    if (cards.some(function (c) { return c.active; })) return "active";
    return "archived";
  }
  // A finer status for the Manage list's per-row indicator: like vocabState
  // but splitting "active" into whether anything is actually due right now.
  function vocabStatus(vocabId) {
    var state = vocabState(vocabId);
    if (state !== "active") return state; // none | archived
    var now = new Date();
    var due = cardsForVocab(vocabId).some(function (c) {
      return c.active && sched.isReady(c, now);
    });
    return due ? "due" : "active";
  }
  var STATUS_META = {
    none: { glyph: "○", label: "Not added" },
    active: { glyph: "●", label: "In flashcards" },
    due: { glyph: "◷", label: "Due for review" },
    archived: { glyph: "◌", label: "Paused" }
  };
  function statusIndicatorHtml(vocabId, tablePaused) {
    var s = vocabStatus(vocabId);
    // A word that's in my deck but its whole table is paused reads as
    // dormant, not "in flashcards" -- but a word never added still reads as
    // "not added" (○), so I can tell progress from a clean slate.
    if (tablePaused && s !== "none") s = "archived";
    var m = STATUS_META[s] || STATUS_META.none;
    return '<span class="fc-status fc-status-' + s + '" aria-label="' + esc(m.label) + '">' + m.glyph + '</span>';
  }

  // Rows currently hidden via the vocabulary page's Hide row are read
  // straight from that page's own DOM (hidden/shown by class -- see
  // js/vocab/interactions.js) so a bulk table-add here matches the same one
  // on the vocabulary page exactly, regardless of which page happens to be
  // open right now. A table never opened is built first (render.js
  // ensureRows) -- it has no hidden rows, but no rows at all until then.
  function visibleVocabIdsForTable(tableId) {
    var section = document.querySelector('.table-section[data-table="' + tableId + '"]');
    if (!section) return [];
    if (window.RaumeStudy.vocab.ensureRows) window.RaumeStudy.vocab.ensureRows(section);
    return [].slice.call(section.querySelectorAll("tbody tr:not(.row-hidden)"))
      .map(function (tr) { return tr.dataset.vocabId; }).filter(Boolean);
  }

  function renderManage(panel) {
    var index = getVocabIndex();
    var leechIds = {};
    sched.leechWords().forEach(function (w) { leechIds[w.vocabId] = true; });
    var ids = Object.keys(index);
    var filtered = ids.filter(function (id) {
      // A table paused as a unit is dormant -- it only appears under "All
      // vocabulary" (with a Resume table action), never in "My flashcards" or
      // "Archived". Individually paused words still show under "Archived".
      if (isTablePaused(index[id].tableId)) return manageFilter === "all";
      var state = vocabState(id);
      if (manageFilter === "mine") return state === "active";
      if (manageFilter === "archived") return state === "archived";
      return true;
    });
    // Category > table, the same grouping the vocabulary page itself uses --
    // tables are the natural unit to add/remove in bulk, not a flat word list.
    var byCategory = {};
    filtered.forEach(function (id) {
      var entry = index[id];
      var cat = entry.category || "Tables";
      byCategory[cat] = byCategory[cat] || {};
      var tables = byCategory[cat];
      var key = entry.tableId;
      (tables[key] = tables[key] || { title: entry.tableTitle, ids: [] }).ids.push(id);
    });
    var V = window.RaumeStudy.vocab;
    var catNames = V.orderedCategoryNames(Object.keys(byCategory), "vocabulary").filter(function (c) { return c !== "N5 Kanji"; })
      .concat(Object.keys(byCategory).indexOf("N5 Kanji") !== -1 ? ["N5 Kanji"] : []);

    var html = '<div class="seg fc-manage-filters">' +
      [["all", "All vocabulary"], ["mine", "My flashcards"], ["archived", "Archived"]].map(function (f) {
        return '<button type="button" data-filter="' + f[0] + '" class="' + (manageFilter === f[0] ? "active" : "") + '">' + f[1] + "</button>";
      }).join("") + "</div>";

    if (!catNames.length) {
      html += '<div class="fc-manage-list"><div class="fc-empty">Nothing here yet.</div></div>';
    } else {
      catNames.forEach(function (cat) {
        // The same order as the reference page (render.js orderTables).
        var tableIds = V.orderTables(cat, Object.keys(byCategory[cat]).map(function (k) {
          return { id: /^\d+$/.test(k) ? Number(k) : k, title: byCategory[cat][k].title };
        })).map(function (t) { return String(t.id); });
        // The header counts the tables under it, as on the Vocabulary page;
        // each table row already says its words ("N / M").
        html += '<details open class="fc-manage-group"><summary class="fc-manage-group-title">' + window.RaumeStudy.vocab.categoryHeaderHtml(cat, tableIds.length) + "</summary>";
        // Bulk add for the whole category -- the "no way to add more than one
        // table at once" gap. Only worth showing when more than one table
        // still has words left to add. It's the card's last row, an iOS
        // action row in the tint, not a button floating on the ground.
        var catAddRow = "";
        if (manageFilter === "all") {
          var partialTables = tableIds.filter(function (k) {
            if (isTablePaused(k)) return false; // resume it before bulk-adding
            var t = byCategory[cat][k];
            return t.ids.filter(function (id) { return vocabState(id) === "active"; }).length < t.ids.length;
          });
          if (partialTables.length > 1) {
            catAddRow = '<div class="fc-manage-table fc-manage-cat-row">' +
              '<button type="button" class="fc-manage-cat-add" data-cat-action="add-cat" data-cat="' + esc(cat) + '" title="Adds every word from every table in this category (skips rows you’ve hidden on the vocabulary page)">Add all ' + partialTables.length + ' remaining tables</button></div>';
          }
        }
        tableIds.forEach(function (tableId) {
          var table = byCategory[cat][tableId];
          var tablePaused = isTablePaused(tableId);
          var addedCount = table.ids.filter(function (id) { return vocabState(id) === "active"; }).length;
          // Collapsed by default -- with 14 tables and a few hundred words,
          // showing every row of every table at once makes this an
          // enormous scroll for what's usually just a couple of clicks on
          // "Add table". A row list is only worth expanding when actually
          // picking through individual words, so that's opt-in per table.
          var expanded = !!manageExpandedTables[tableId];
          // Show the same custom name and icon the reader set on the vocabulary
          // page / Customize page, so a table reads identically in both places.
          var vocabNs = window.RaumeStudy.vocab;
          var displayTitle = vocabNs.tableTitle ? vocabNs.tableTitle(tableId, table.title) : table.title;
          var iconHtml = (vocabNs.tableIconValue && vocabNs.tableIconValue(tableId) && vocabNs.tableIconGlyph)
            ? '<span class="fc-manage-table-icon">' + vocabNs.tableIconGlyph(tableId) + "</span>" : "";
          // A fully-added table is the one thing this list exists to surface at
          // a glance -- flagged so the count can pick up the section accent
          // instead of reading identically to an untouched table's "0 / N".
          var tableDone = table.ids.length > 0 && addedCount === table.ids.length;
          var progressHtml = tablePaused
            ? '<span class="fc-manage-table-progress fc-manage-table-dormant">Paused</span>'
            : '<span class="fc-manage-table-progress' + (tableDone ? " fc-manage-progress-done" : "") + '" aria-label="' + addedCount + " of " + table.ids.length + ' added">' + addedCount + " / " + table.ids.length + "</span>";
          var tileKey = vocabNs.tableTile ? vocabNs.tableTile(tableId, cat) : "";
          html += '<div class="fc-manage-table' + (expanded ? "" : " fc-manage-table-collapsed") + (tablePaused ? " fc-manage-table-paused" : "") + '"' +
            (tileKey ? ' data-tile="' + tileKey + '"' : "") + '>' +
            '<div class="fc-manage-table-head">' +
            // The disclosure chevron trails the row (after the actions), as
            // on the reference pages and everywhere else in iOS.
            '<button type="button" class="fc-manage-table-toggle" data-table-id="' + tableId + '" aria-expanded="' + expanded + '" aria-label="' + (expanded ? "Collapse" : "Expand") + " " + esc(displayTitle) + '">' + CHEVRON_ICON + "</button>" +
            // Title over its count, iOS list-row style: the name gets the whole
            // width (and may wrap) instead of being cut off beside "0 / 19".
            '<span class="fc-manage-table-label">' + iconHtml + '<span class="fc-manage-table-text"><span class="fc-manage-table-title">' + esc(displayTitle) + '</span>' +
            progressHtml + "</span></span>";
          // Table-level actions per filter. A paused table (only ever shown
          // under "all") gets just Resume. Otherwise "all" is for adding: Add
          // table until it's full, then nothing -- never Pause in Add's place,
          // where a second tap would pause what I just added. "My
          // flashcards" gets Pause table; "Archived" gets Restore table
          // (un-pause the words paused one at a time).
          if (tablePaused) {
            html += '<div class="fc-manage-table-actions">' + tableActionBtn("resume-table", tableId) + "</div>";
          } else if (manageFilter === "all") {
            if (addedCount < table.ids.length) html += '<div class="fc-manage-table-actions">' + tableActionBtn("add-table", tableId) + "</div>";
          } else if (manageFilter === "mine" && addedCount) {
            html += '<div class="fc-manage-table-actions">' + tableActionBtn("remove-table", tableId) + "</div>";
          } else if (manageFilter === "archived") {
            html += '<div class="fc-manage-table-actions">' + tableActionBtn("restore-table", tableId) + "</div>";
          }
          html += "</div><div class=\"fc-manage-list\">";
          table.ids.forEach(function (id) {
            var entry = index[id];
            var state = vocabState(id);
            // Kanji with their furigana, as everywhere; the line is set tall
            // enough for it in every row (site.css), so the status dots and
            // buttons still line up. Romaji right after it, small; the
            // English on the line below.
            html += '<div class="fc-manage-row">' +
              statusIndicatorHtml(id, tablePaused) +
              '<span class="fc-manage-word">' +
              '<span class="fc-jp" lang="ja">' + entry.jpInlineHtml + "</span>" +
              '<span class="fc-ro">' + esc(entry.romajiDisplay) + "</span>" +
              '<span class="fc-en">' + esc(entry.englishFull) + "</span>" +
              (entry.romajiUsable ? "" : '<span class="fc-tag">EN only</span>') +
              (leechIds[id] ? '<span class="fc-tag fc-tag-leech" title="You keep forgetting this word — consider pausing it">Leech</span>' : "") +
              "</span>" +
              // No per-word action while the whole table is paused -- resume it first.
              '<span class="fc-actions">' + (tablePaused ? "" : manageActionsFor(id, state)) + "</span></div>";
          });
          html += "</div></div>";
        });
        html += catAddRow + "</details>";
      });
    }
    panel.innerHTML = html;

    panel.querySelectorAll(".fc-manage-filters button").forEach(function (btn) {
      btn.addEventListener("click", function () { manageFilter = btn.dataset.filter; rerender(); });
    });
    bindManageActionButtons(panel);
    panel.querySelectorAll("[data-table-action]").forEach(function (btn) {
      btn.addEventListener("click", function () { runTableAction(btn.dataset.tableAction, btn.dataset.tableId, btn); });
    });
    panel.querySelectorAll("[data-cat-action]").forEach(function (btn) {
      btn.addEventListener("click", function () { runCategoryAdd(btn.dataset.cat, btn); });
    });
    // The whole row opens its table, as an iOS disclosure row does -- not
    // just the small chevron. Its own buttons (Add / Pause…) still act.
    panel.querySelectorAll(".fc-manage-table-head").forEach(function (head) {
      var btn = head.querySelector(".fc-manage-table-toggle");
      if (!btn) return;
      head.addEventListener("click", function (e) {
        var hit = e.target.closest("button, a, input");
        if (hit && hit !== btn) return;
        var id = btn.dataset.tableId;
        manageExpandedTables[id] = !manageExpandedTables[id];
        rerender();
      });
    });
  }
  // The per-word Manage actions. Same icon + label shape as the table-level
  // actions (TABLE_ACTIONS): CSS ghosts "Add" at rest and drops all three
  // labels to icon-only on a narrow screen, so a long list of untouched rows
  // stays quiet instead of a ladder of buttons. Pause / Restore only archive
  // (active = false) -- nothing here ever deletes a card or its history.
  var VOCAB_ACTIONS = {
    add: {
      label: "Add",
      title: "Add this word to your flashcards",
      icon: SVG_OPEN + '<path d="M9 4v10M4 9h10"/></svg>'
    },
    remove: {
      label: "Pause",
      title: "Keeps its progress — add it back anytime to pick up where you left off",
      icon: SVG_OPEN + '<path d="M6 4v10M12 4v10"/></svg>'
    },
    restore: {
      label: "Restore",
      title: "Resumes reviewing this word with its previous progress intact",
      icon: SVG_OPEN + '<path d="M3 9a6 6 0 1 1 1.8 4.3M3 13V9h4"/></svg>'
    }
  };
  function vocabActionBtn(action, vocabId) {
    var a = VOCAB_ACTIONS[action];
    return '<button type="button" class="fc-btn fc-btn-vocabaction" data-action="' + action +
      '" data-vocab-id="' + esc(vocabId) + '" title="' + esc(a.title) + '" aria-label="' + esc(a.label) + '">' +
      '<span class="fc-btn-ic" aria-hidden="true">' + a.icon + '</span>' +
      '<span class="fc-btn-tx">' + a.label + '</span></button>';
  }
  function manageActionsFor(vocabId, state) {
    if (state === "active") return vocabActionBtn("remove", vocabId);
    if (state === "archived") return vocabActionBtn("restore", vocabId);
    return vocabActionBtn("add", vocabId);
  }
  function bindManageActionButtons(scope) {
    scope.querySelectorAll("[data-action]").forEach(function (btn) {
      btn.addEventListener("click", function () { runVocabAction(btn.dataset.action, btn.dataset.vocabId, btn); });
    });
  }
  // The tap shows at once ("Adding…", disabled) -- signed in, the change
  // waits on the account, and a button that sat unchanged read as "nothing
  // happened". Every account round-trip is capped (dataOps.withTimeout, 20s),
  // so a stalled connection ends in a clear message instead of silence.
  var VOCAB_ACTION_PENDING = { add: "Adding…", remove: "Pausing…", restore: "Restoring…" };
  async function runVocabAction(action, vocabId, btn) {
    var label = btn && btn.querySelector(".fc-btn-tx");
    var originalLabel = label ? label.textContent : "";
    if (btn) btn.disabled = true;
    if (label) label.textContent = VOCAB_ACTION_PENDING[action] || "Working…";
    try {
      var change = action === "remove" ? archiveVocab(vocabId) : addVocab(vocabId);
      await withTimeout(change, "update");
      await withTimeout(refreshData(), "refresh");
      invalidateInsights();
      rerender();
      refreshRowToggleButtons();
      // A pause is one tap from the Library or a search result -- easy to
      // make by mistake, so it offers Undo (the same as Restore).
      if (action === "remove") {
        window.RaumeStudy.shared.undoToast({
          message: "Word paused",
          onUndo: function () { return runVocabAction("restore", vocabId); }
        });
      }
    } catch (e) {
      if (btn) btn.disabled = false;
      if (label) label.textContent = originalLabel;
      window.RaumeStudy.shared.failNotice("Couldn’t update flashcards", e);
    }
  }
  // Swipe a Library word left for its button's action (Pause, Restore or
  // Add) -- see shared.swipeRows. A word in a paused table has no button,
  // so no swipe either.
  var SWIPE_LABEL = { remove: "Pause", restore: "Restore", add: "Add" };
  window.RaumeStudy.shared.swipeRows({
    rows: "#fcPanelManage .fc-manage-row",
    action: function (row) {
      var btn = row.querySelector(".fc-btn-vocabaction:not(:disabled)");
      if (!btn) return null;
      return { label: SWIPE_LABEL[btn.dataset.action] || btn.textContent, tone: btn.dataset.action === "remove" ? "pause" : "", button: btn };
    }
  });

  // Table-level actions -- the default way to manage a deck, per table:
  //  - Add table    : add every (non-hidden) word to flashcards
  //  - Pause table   : mark the whole table dormant -- an overlay, the cards
  //                    keep their own state (js/flashcards/data-ops setTablePaused)
  //  - Resume table  : lift that overlay
  //  - Restore table : un-archive the words paused one at a time (Archived view)
  // Nothing here ever hard-deletes.
  var TABLE_ACTION_PENDING = { "add-table": "Adding…", "remove-table": "Pausing…", "resume-table": "Resuming…", "restore-table": "Restoring…" };
  async function runTableAction(action, tableId, btn) {
    var index = getVocabIndex();
    var allIds = Object.keys(index).filter(function (id) { return String(index[id].tableId) === String(tableId); });
    var originalText = btn.textContent;
    btn.disabled = true;
    btn.textContent = TABLE_ACTION_PENDING[action] || "Working…";
    try {
      if (action === "add-table") {
        var visible = visibleVocabIdsForTable(tableId);
        var targetIds = visible.length ? visible.filter(function (id) { return allIds.indexOf(id) !== -1; }) : allIds;
        await withTimeout(addVocabs(targetIds), "update");
      } else if (action === "remove-table") {
        await withTimeout(setTablePaused(tableId, true), "update");
      } else if (action === "resume-table") {
        await withTimeout(setTablePaused(tableId, false), "update");
      } else if (action === "restore-table") {
        await withTimeout(addVocabs(allIds.filter(function (id) { return vocabState(id) === "archived"; })), "update");
      }
      // Pause / Resume is an overlay on this device, queued for the account
      // -- it works offline, so there's nothing to fetch back.
      if (action !== "remove-table" && action !== "resume-table") await withTimeout(refreshData(), "refresh");
      invalidateInsights();
      rerender();
      refreshRowToggleButtons();
      if (action === "remove-table") {
        window.RaumeStudy.shared.undoToast({
          message: "Table paused",
          onUndo: async function () {
            await withTimeout(setTablePaused(tableId, false), "update");
            invalidateInsights();
            rerender();
            refreshRowToggleButtons();
          }
        });
      }
    } catch (e) {
      btn.textContent = originalText;
      btn.disabled = false;
      window.RaumeStudy.shared.failNotice("Couldn’t update flashcards", e);
    }
  }
  // Category-wide "Add all": every not-yet-active word across every table in
  // the category, skipping rows hidden on the vocabulary page (same rule as
  // "Add table"). Nothing to pause/restore at this level -- that stays per
  // table where the intent is unambiguous.
  async function runCategoryAdd(cat, btn) {
    var index = getVocabIndex();
    var tableIds = {};
    Object.keys(index).forEach(function (id) { if ((index[id].category || "Tables") === cat) tableIds[index[id].tableId] = true; });
    var targetIds = [];
    Object.keys(tableIds).forEach(function (tid) {
      var allIds = Object.keys(index).filter(function (id) { return String(index[id].tableId) === String(tid); });
      var visible = visibleVocabIdsForTable(tid);
      var ids = visible.length ? visible.filter(function (id) { return allIds.indexOf(id) !== -1; }) : allIds;
      ids.forEach(function (id) { if (vocabState(id) !== "active") targetIds.push(id); });
    });
    if (!targetIds.length) return;
    var originalText = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Adding…";
    try {
      await addVocabs(targetIds);
      await refreshData();
      invalidateInsights();
      rerender();
      refreshRowToggleButtons();
    } catch (e) {
      btn.textContent = originalText;
      btn.disabled = false;
      window.RaumeStudy.shared.failNotice("Couldn’t update flashcards", e);
    }
  }

  // --- Settings ---
  // Settings follows iOS Settings: a grey group header, a white card of 44px
  // rows (label left, value or control right), and a short grey footnote
  // under the card -- instead of a paragraph under every field. Changes save
  // as I make them; there's no Save button, same as iOS.
  // A pushed Settings screen, like iOS's own sub-screens, has no row tiles:
  // the group header already names each card.
  // A number is a pop-up row, as iOS Settings has it: the value and ⌃⌄,
  // a native select laid invisibly over the row opening the system picker.
  // A typed field gave no sign it could be changed at all.
  var UPDOWN = window.RaumeStudy.shared.chevron("updown", "fc-xw-updown");
  var PICK_STEPS = {
    retention: [70, 75, 80, 85, 88, 90, 92, 95, 97, 99],
    interval: [30, 90, 180, 365, 730, 1825, 3650, 36500],
    perDay: [0, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200],
    seconds: [0, 10, 15, 20, 30]
  };
  function pickLabel(kind, v) {
    v = Number(v);
    if (kind === "retention") return v + "%";
    if (kind === "seconds") return v ? v + " seconds" : "Off";
    if (kind !== "interval") return String(v);
    if (v >= 36500) return "No limit";
    if (v % 365 === 0) return v / 365 + (v === 365 ? " year" : " years");
    if (v === 30) return "1 month";
    if (v % 30 === 0 || v === 180 || v === 90) return Math.round(v / 30) + " months";
    return v + " days";
  }
  function setPick(id, label, value, kind) {
    var steps = PICK_STEPS[kind].slice();
    // A value set before these steps existed (or synced from elsewhere)
    // stays choosable rather than snapping to its neighbour.
    if (steps.indexOf(Number(value)) < 0) steps = steps.concat(Number(value)).sort(function (a, b) { return a - b; });
    return '<label class="set-row set-pick"><span class="set-label">' + esc(label) + '</span>' +
      '<span class="fc-xw-menu-val"><span class="set-pick-val">' + esc(pickLabel(kind, value)) + "</span>" + UPDOWN + "</span>" +
      '<select class="fc-xw-pick-select set-pick-select" id="' + id + '" data-kind="' + kind + '" aria-label="' + esc(label) + '">' +
      steps.map(function (v) { return '<option value="' + v + '"' + (v === Number(value) ? " selected" : "") + ">" + esc(pickLabel(kind, v)) + "</option>"; }).join("") +
      "</select></label>";
  }
  function setSwitch(id, label, on) {
    return '<label class="set-row"><span class="set-label">' + esc(label) + '</span>' +
      '<input type="checkbox" switch class="set-switch" id="' + id + '"' + (on ? " checked" : "") + "></label>";
  }
  // A group's explainer waits behind an ⓘ on its header (the Dashboard's
  // retention ⓘ, same look) instead of standing under the card.
  var INFO_GLYPH = '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="9" r="7"/><path d="M9 8.2v4.3"/><circle cx="9" cy="5.6" r=".4" fill="currentColor"/></svg>';
  var setFootN = 0;
  function setGroup(head, rowsHtml, foot) {
    var id = "fcSetFoot" + (++setFootN);
    return '<h3 class="help-head set-head">' + head +
      (foot ? '<button type="button" class="fc-stat-info set-info" aria-expanded="false" aria-controls="' + id + '" aria-label="About ' + head + '">' + INFO_GLYPH + "</button>" : "") +
      '</h3><div class="help-card set-card">' + rowsHtml + "</div>" +
      (foot ? '<p class="set-foot" id="' + id + '" hidden>' + foot + "</p>" : "");
  }
  // The app-icon badge (bootstrap.js S.appBadge): only where the browser can
  // show one. A per-device choice, so it isn't one of the synced settings.
  function appBadgeGroupHtml() {
    var badge = window.RaumeStudy.flashcards.appBadge;
    if (!badge || !badge.supported) return "";
    return setGroup("App icon", setSwitch("fcAppBadge", "Badge", badge.isOn()),
      "The number on raume’s icon: the cards Study now and Kana hold. It recounts whenever raume is open. On iPhone it needs notifications allowed — you’re asked when you turn it on.");
  }
  // Study directions as iOS Settings would put them: grouped by what the
  // card shows, one line per row named for what I do, a switch. What needs
  // saying waits behind its group's ⓘ, once. [header, [[direction, name]], ⓘ]
  var DIRECTION_GROUPS = [
    ["Japanese word", [["jp-en", "Meaning"], ["jp-ro", "Reading"]],
      "Study now only deals the cards switched on here. Switching one off keeps its cards and progress."],
    ["Romaji", [["ro-en", "Meaning"]], ""],
    ["English meaning", [["en-ro", "Say it in romaji"], ["en-wr", "Write it in kana"], ["en-wk", "Write it in kanji"]],
      "Write it in kana and Write it in kanji are drawn by hand on a pad, stroke by stroke. Only words with stroke data for every character."],
    ["Verbs", [["jp-vf", "Polite forms"], ["jp-vn", "Plain forms"]],
      "One card per verb, a different form each review, typed in romaji. Polite: たべません, たべました, たべて. Plain: たべない, たべた."]
  ];
  function directionRowHtml(r, s) {
    var d = r[0];
    var on = store.isOptInDirection(d) ? s.enabled_directions[d] === true : s.enabled_directions[d] !== false;
    return '<label class="set-row set-dir"><span class="set-label">' + esc(r[1]) + "</span>" +
      '<input type="checkbox" switch class="set-switch fc-dir-checkbox" data-direction="' + d + '"' + (on ? " checked" : "") + "></label>";
  }
  function renderSettings(panel) {
    var s = getCache().settings;
    var k = getKanaFsrs();
    panel.innerHTML =
      DIRECTION_GROUPS.map(function (g) {
        return setGroup(g[0], g[1].map(function (r) { return directionRowHtml(r, s); }).join(""), g[2]);
      }).join("") +
      '<div class="fc-auth-error" id="fcDirError" hidden>At least one direction has to stay on.</div>' +
      setGroup("Answers", setSwitch("fcAnswerKana", "Answer in kana", store.answerInKana()) +
        setPick("fcCardSeconds", "Time per card", store.cardSeconds(), "seconds") +
        setPick("fcKanaSeconds", "Time per kana", store.kanaSeconds(), "seconds"),
        "Answer in kana: Say it in romaji cards take the reading in kana, typed in romaji that turns into kana as I go, or on a Japanese keyboard. Time per card: a line under the toolbar runs down, and at the end the answer shows and counts as a miss. Cards written by hand get three times as long. It waits while raume is in the background.") +
      setGroup("Word cards",
        setPick("fcRetention", "Desired retention", Math.round(s.fsrs_request_retention * 100), "retention") +
        setPick("fcMaxInterval", "Maximum interval", s.fsrs_maximum_interval, "interval") +
        setPick("fcNewPerDay", "New cards per day", s.queue_new_cards_per_day, "perDay") +
        setSwitch("fcFuzz", "Fuzz intervals", s.fsrs_enable_fuzz),
        "FSRS-6 brings a card back when your recall is expected to fall to this level — 90% is its default. Maximum interval caps how far ahead a card can go. Fuzz spreads out cards added on the same day.") +
      setGroup("Kana cards",
        setPick("fcKanaRetention", "Desired retention", Math.round(k.fsrs_request_retention * 100), "retention") +
        setPick("fcKanaMaxInterval", "Maximum interval", k.fsrs_maximum_interval, "interval") +
        setPick("fcKanaNewPerDay", "New kana per day", k.new_per_day, "perDay") +
        setSwitch("fcKanaFuzz", "Fuzz intervals", k.fsrs_enable_fuzz),
        "Its own schedule, separate from word cards.") +
      appBadgeGroupHtml() +
      '<p class="set-status" id="fcSettingsSaved" role="status" aria-live="polite"></p>' +
      backupSectionHtml();
    wireBackup();
    panel.querySelectorAll(".set-info").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var foot = document.getElementById(btn.getAttribute("aria-controls"));
        var open = btn.getAttribute("aria-expanded") !== "true";
        btn.setAttribute("aria-expanded", String(open));
        if (foot) foot.hidden = !open;
      });
    });

    // Every setting is written to the local cache before the remote call even
    // goes out (see saveFsrsSettings/saveDirectionSettings), so a failed sync
    // never loses the change -- this just makes sure a failure is reported
    // instead of vanishing as an unhandled rejection, like add/remove/delete.
    function reportSettingsError(e) {
      window.RaumeStudy.shared.failNotice("Saved on this device, but couldn’t sync", e);
    }
    // Saves run one after another, so two quick edits can't race each other.
    var saving = Promise.resolve();
    async function saveAll(changed) {
      var enabledMap = {};
      panel.querySelectorAll(".fc-dir-checkbox").forEach(function (cb) { enabledMap[cb.dataset.direction] = cb.checked; });
      if (!DIRECTIONS.some(function (d) { return enabledMap[d]; })) {
        // The last direction can't be turned off: put its tick back.
        if (changed && changed.classList.contains("fc-dir-checkbox")) changed.checked = true;
        document.getElementById("fcDirError").hidden = false;
        return;
      }
      document.getElementById("fcDirError").hidden = true;

      var retention = Math.min(0.99, Math.max(0.7, Number(document.getElementById("fcRetention").value) / 100));
      var maxInterval = Math.min(36500, Math.max(1, Number(document.getElementById("fcMaxInterval").value)));
      var newPerDay = Math.max(0, Number(document.getElementById("fcNewPerDay").value));
      try {
        await saveDirectionSettings(enabledMap);
        await saveFsrsSettings({
          fsrs_request_retention: retention,
          fsrs_maximum_interval: maxInterval,
          fsrs_enable_fuzz: document.getElementById("fcFuzz").checked
        });
        await saveQueueSettings({ queue_new_cards_per_day: newPerDay });
        // The Kana trainer's own knobs (saveKanaFsrs re-sanitises, so read it
        // back for the clamped values).
        await saveKanaFsrs({
          fsrs_request_retention: Number(document.getElementById("fcKanaRetention").value) / 100,
          fsrs_maximum_interval: Number(document.getElementById("fcKanaMaxInterval").value),
          fsrs_enable_fuzz: document.getElementById("fcKanaFuzz").checked,
          new_per_day: Number(document.getElementById("fcKanaNewPerDay").value)
        });
        var note = document.getElementById("fcSettingsSaved");
        if (note) note.textContent = "Saved";
      } catch (e) {
        reportSettingsError(e);
      }
    }
    // A number saves when I leave its field (or press Return); a tick or
    // switch saves at once. Settings in the Back up card aren't settings.
    panel.addEventListener("change", function (e) {
      if (!e.target.closest(".set-card")) return;
      var target = e.target;
      if (target.id === "fcAppBadge") {
        var wanted = target.checked;
        window.RaumeStudy.flashcards.appBadge.setOn(wanted).then(function (on) {
          target.checked = on;
          var note = document.getElementById("fcSettingsSaved");
          // Refused: the iPhone only shows it once notifications are allowed.
          if (note) note.textContent = wanted && !on ? "Allow notifications for raume in iPhone Settings to show the badge." : "Saved";
        });
        return;
      }
      if (target.id === "fcCardSeconds" || target.id === "fcKanaSeconds") {
        target.closest(".set-pick").querySelector(".set-pick-val").textContent = pickLabel("seconds", target.value);
        if (target.id === "fcCardSeconds") store.setCardSeconds(target.value); else store.setKanaSeconds(target.value);
        var savedT = document.getElementById("fcSettingsSaved");
        if (savedT) savedT.textContent = "Saved";
        return;
      }
      if (target.id === "fcAnswerKana") {
        store.setAnswerInKana(target.checked);
        var saved = document.getElementById("fcSettingsSaved");
        if (saved) saved.textContent = "Saved";
        return;
      }
      if (target.classList.contains("set-pick-select")) {
        target.closest(".set-pick").querySelector(".set-pick-val").textContent = pickLabel(target.dataset.kind, target.value);
      }
      saving = saving.then(function () { return saveAll(target); });
    });
  }
  // --- Back up & restore ---
  // Guest mode: this browser is the only copy, and a restore replaces it.
  // Signed in: the account is the only copy (the free Supabase plan keeps no
  // backups), and a restore merges into it. One file format for both.
  function lastBackupText(iso) {
    if (!iso) return "Never";
    var then = new Date(iso); then.setHours(0, 0, 0, 0);
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var days = Math.round((today - then) / 86400000);
    return days <= 0 ? "Today" : days === 1 ? "Yesterday" : days + " days ago";
  }
  function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }
  function fileSize(bytes) {
    return bytes < 1024 * 1024 ? Math.max(1, Math.round(bytes / 1024)) + " KB" : (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }
  function backupSectionHtml() {
    var backup = window.RaumeStudy.flashcards.backup;
    if (!backup || !backup.available()) return "";
    var foot = backup.mode() === "account"
      ? "Your account is the only full copy of your notes, flashcards and progress. A backup saves all of it to one file; restoring adds back whatever the account is missing and never deletes or replaces newer work. The Save row shows when this device last made one."
      : "This device is the only copy of your flashcards, Kana progress, table customisations and your own words. Restoring replaces what's here with the file. The Save row shows when this device last made one.";
    // The explainer sits behind the header's ⓘ like every other Settings card.
    return '<h3 class="help-head set-head">Back up &amp; restore' +
      '<button type="button" class="fc-stat-info set-info" aria-expanded="false" aria-controls="fcBackupFoot" aria-label="About Back up &amp; restore">' + INFO_GLYPH + '</button></h3>' +
      '<div class="help-card set-card-actions">' +
      '<button type="button" class="set-row set-action set-action-value" id="fcBackupExport"><span>Save a backup…</span>' +
      '<span class="set-value" id="fcBackupLast">' + esc(lastBackupText(backup.lastBackupAt())) + '</span></button>' +
      '<button type="button" class="set-row set-action set-action-value" id="fcBackupImport"><span>Restore from a file…</span>' +
      '<span class="set-value" id="fcBackupBusy"></span></button>' +
      '<input type="file" id="fcBackupFile" accept="application/json,.json" hidden></div>' +
      '<p class="set-foot" id="fcBackupFoot" hidden>' + esc(foot) + '</p>' +
      '<div class="fc-auth-error" id="fcBackupError" role="alert" hidden></div>';
  }
  function wireBackup() {
    var backup = window.RaumeStudy.flashcards.backup;
    var exportBtn = document.getElementById("fcBackupExport");
    if (!backup || !exportBtn) return;
    var importBtn = document.getElementById("fcBackupImport");
    var fileInput = document.getElementById("fcBackupFile");
    var errorBox = document.getElementById("fcBackupError");
    var lastEl = document.getElementById("fcBackupLast");
    var busyEl = document.getElementById("fcBackupBusy");
    var account = backup.mode() === "account";
    function showError(msg) { errorBox.textContent = msg; errorBox.hidden = !msg; }
    // While an account backup or restore runs, both rows wait; the row at
    // work says so in its value.
    function busy(el, text) {
      exportBtn.disabled = importBtn.disabled = !!text;
      if (el === lastEl) lastEl.textContent = text || lastBackupText(backup.lastBackupAt());
      else busyEl.textContent = text || "";
    }
    function saved(result) { busy(lastEl, ""); return result; }
    function failed(e) { busy(lastEl, ""); showError("Couldn't create the backup file — " + ((e && e.message) || "try again.")); }
    exportBtn.addEventListener("click", function () {
      showError("");
      if (!account) {
        try { backup.downloadBackup().then(saved, failed); } catch (e) { failed(e); }
        return;
      }
      busy(lastEl, "Preparing…");
      backup.prepareAccountBackup().then(function (json) {
        if (!backup.needsShareTap(json)) return backup.saveText(json).then(saved);
        // The share sheet needs a tap of its own once the file is ready.
        busy(lastEl, "");
        window.RaumeStudy.shared.confirmSheet({
          title: "Your backup is ready",
          message: fileSize(new Blob([json]).size) + ". Save it to Files or iCloud Drive.",
          confirm: "Save…",
          safe: true,
          onConfirm: function () { backup.saveText(json).then(saved, failed); }
        });
      }).catch(failed);
    });
    importBtn.addEventListener("click", function () { showError(""); fileInput.click(); });
    fileInput.addEventListener("change", function () {
      var file = fileInput.files && fileInput.files[0];
      fileInput.value = "";
      if (!file) return;
      showError("");
      file.text().then(function (text) {
        var parsed = backup.parseBackup(text);
        if (!parsed.ok) { showError(parsed.error); return; }
        if (account && parsed.kind !== "account") { showError("That backup was made without an account. Sign out to restore it on this device."); return; }
        if (!account && parsed.kind === "account") { showError("That backup is of an account. Sign in to restore it."); return; }
        var sm = parsed.summary;
        var when = sm.exportedAt && !isNaN(Date.parse(sm.exportedAt)) ? " from " + new Date(sm.exportedAt).toLocaleDateString() : "";
        var parts = [sm.words + " word" + (sm.words === 1 ? "" : "s") + " in flashcards (" + plural(sm.cards, "card") + ")"];
        if (sm.reviews) parts.push(plural(sm.reviews, "review"));
        if (sm.kanaCards) parts.push(plural(sm.kanaCards, "Kana card"));
        if (sm.notes) parts.push(plural(sm.notes, "note"));
        if (sm.customWords) parts.push(sm.customWords + " of your own word" + (sm.customWords === 1 ? "" : "s"));
        if (sm.editedWords) parts.push(plural(sm.editedWords, "edited word"));
        if (sm.customisedTables) parts.push(plural(sm.customisedTables, "customised table"));
        if (sm.knownKanji) parts.push(sm.knownKanji + " marked known");
        if (sm.puzzleGames) parts.push(plural(sm.puzzleGames, "puzzle game"));
        if (account) {
          window.RaumeStudy.shared.confirmSheet({
            title: "Restore the backup" + when + "?",
            message: "It holds " + parts.join(", ") + ". Your account gets back whatever it's missing; nothing newer is replaced and nothing is deleted.",
            confirm: "Restore",
            safe: true,
            onConfirm: function () {
              busy(busyEl, "Restoring…");
              backup.restoreAccount(parsed.backup).then(function () { window.location.reload(); }, function (e) {
                busy(busyEl, "");
                showError("The restore stopped part way — " + ((e && e.message) || "check the connection") + ". Nothing was deleted; restore the same file again to finish.");
              });
            }
          });
          return;
        }
        window.RaumeStudy.shared.confirmSheet({
          title: "Restore the backup" + when + "?",
          message: "It holds " + parts.join(", ") + ". This replaces everything Practice has on this device — anything since the backup is lost.",
          confirm: "Restore",
          onConfirm: function () {
            var applied = backup.applyBackup(parsed.backup);
            if (!applied.ok) { showError(applied.error); return; }
            window.location.reload();
          }
        });
      }, function () { showError("Couldn't read that file."); });
    });
  }

  // -----------------------------------------------------------------------
  // Row-level "add to flashcards" toggle. js/vocab/render.js draws a
  // .fc-toggle-btn on each reference row but CSS shows it only while a search
  // is running (body.is-searching) -- a permanent per-row icon was redundant
  // with this module's Manage tab and just took up space. Its + / check state
  // is refreshed here when a search starts and after every add/pause.
  // -----------------------------------------------------------------------
  function refreshRowToggleButtons() {
    refreshToggleButtonsIn(document);
    // The mode's cards just changed, so which words are mastered may have too.
    if (window.RaumeStudy.vocab.refreshKnownRows) window.RaumeStudy.vocab.refreshKnownRows();
  }
  // A table built later (js/vocab/render.js ensureRows) gets its toggles' state then.
  if (window.RaumeStudy.vocab.onRowsBuilt) window.RaumeStudy.vocab.onRowsBuilt(function (section) { refreshToggleButtonsIn(section); });
  function refreshToggleButtonsIn(root) {
    root.querySelectorAll(".fc-toggle-btn").forEach(function (btn) {
      var state = vocabState(btn.dataset.vocabId);
      var added = state === "active";
      btn.classList.toggle("fc-added", added);
      btn.setAttribute("aria-pressed", String(added));
      btn.title = added ? "Pause (keeps its progress — add it back anytime)" : "Add to flashcards";
      btn.setAttribute("aria-label", btn.title);
    });
  }
  document.addEventListener("click", function (event) {
    var btn = event.target.closest && event.target.closest(".fc-toggle-btn");
    if (!btn) return;
    event.stopPropagation();
    if (!hasActiveSession()) {
      if (window.RaumeStudy.vocab.showFlashcardsPage) window.RaumeStudy.vocab.showFlashcardsPage();
      return;
    }
    var vocabId = btn.dataset.vocabId;
    var state = vocabState(vocabId);
    runVocabAction(state === "active" ? "remove" : (state === "archived" ? "restore" : "add"), vocabId);
  });

  // "Add table to flashcards" -- the common case (add everything at once)
  // instead of requiring one click per word. Skips rows currently hidden in
  // that table (the vocabulary page's Hide row) -- if I've already
  // hidden a row because I know it, a bulk add shouldn't pull it back in.
  document.addEventListener("click", async function (event) {
    var btn = event.target.closest && event.target.closest(".fc-add-table-btn");
    if (!btn || btn.disabled) return;
    event.stopPropagation();
    if (!hasActiveSession()) {
      if (window.RaumeStudy.vocab.showFlashcardsPage) window.RaumeStudy.vocab.showFlashcardsPage();
      return;
    }
    var vocabIds = visibleVocabIdsForTable(btn.dataset.table);
    if (!vocabIds.length) return;
    var originalText = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Adding…";
    try {
      await addVocabs(vocabIds);
      await refreshData();
      invalidateInsights();
      refreshRowToggleButtons();
      var activeTab = window.RaumeStudy.flashcards.getActiveTab();
      if (activeTab === "dashboard" || activeTab === "manage") rerender();
      btn.textContent = "Added " + vocabIds.length + " word" + (vocabIds.length === 1 ? "" : "s");
      setTimeout(function () { btn.textContent = originalText; btn.disabled = false; }, 2000);
    } catch (e) {
      btn.textContent = originalText;
      btn.disabled = false;
      window.RaumeStudy.shared.failNotice("Couldn’t add this table to flashcards", e);
    }
  });

  // Study on a Vocabulary table's screen: the words its filter and
  // search show join my flashcards if they aren't in yet (a paused word stays
  // paused), then Practice opens on a round of them.
  document.addEventListener("click", async function (event) {
    var btn = event.target.closest && event.target.closest(".tscreen-study");
    if (!btn || btn.disabled) return;
    var V = window.RaumeStudy.vocab;
    if (!hasActiveSession()) { V.showFlashcardsPage(); return; }
    var section = btn.closest(".table-section");
    var ids = section && V.screenStudyIds ? V.screenStudyIds(section) : [];
    if (!ids.length) return;
    var fresh = ids.filter(function (id) { return vocabState(id) === "none"; });
    btn.disabled = true;
    btn.classList.add("is-busy");
    try {
      if (fresh.length) await addWords(fresh);
      V.showFlashcardsPage();
      if (!dashboard.startSessionForWords(ids)) rerender();
    } catch (e) {
      window.RaumeStudy.shared.failNotice("Couldn’t start studying this table", e);
    } finally {
      btn.classList.remove("is-busy");
      btn.disabled = false;
    }
  });

  // Kept on the namespace root too, so dashboard.js (which redraws the
  // "Words to Review" table) can refresh the row toggles without importing
  // this whole module.
  window.RaumeStudy.flashcards.refreshRowToggleButtons = refreshRowToggleButtons;

  // Adds a batch of words from outside Practice (a lesson note's words,
  // js/notes.js) and refreshes everything that shows them -- the same steps as
  // Add table above, minus the button.
  async function addWords(vocabIds) {
    if (!hasActiveSession() || !vocabIds.length) return 0;
    await addVocabs(vocabIds);
    await refreshData();
    invalidateInsights();
    refreshRowToggleButtons();
    var activeTab = window.RaumeStudy.flashcards.getActiveTab();
    if (activeTab === "dashboard" || activeTab === "manage") rerender();
    return vocabIds.length;
  }
  return {
    renderManage: renderManage, renderSettings: renderSettings, renderHelp: renderHelp,
    refreshRowToggleButtons: refreshRowToggleButtons, addWords: addWords, vocabState: vocabState
  };
})();
