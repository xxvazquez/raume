// Flashcards -- Settings, Help and Study (RaumeStudy.flashcards.views).
//
// Settings: Study Directions, the FSRS knobs, and the daily new-card cap.
// Help: the reference card. Study: a table's words join my flashcards and a
// round starts -- the one way a word comes in. Nothing deletes a card or its
// history.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.flashcards = window.RaumeStudy.flashcards || {};
window.RaumeStudy.flashcards.views = (function () {
  "use strict";

  var fc = window.RaumeStudy.flashcards;
  var store = fc.store, vidx = fc.vocabIndex, dataOps = fc.dataOps, dashboard = fc.dashboard, sched = fc.scheduling;
  var esc = window.RaumeStudy.shared.escapeHtml;

  var getCache = store.getCache, hasActiveSession = store.hasActiveSession;
  var DIRECTIONS = store.DIRECTIONS, DIRECTION_LABEL = store.DIRECTION_LABEL;
  var addVocabs = dataOps.addVocabs;
  var refreshData = dataOps.refreshData;
  var saveFsrsSettings = dataOps.saveFsrsSettings, saveQueueSettings = dataOps.saveQueueSettings, saveDirectionSettings = dataOps.saveDirectionSettings;
  var getKanaFsrs = dataOps.getKanaFsrs, saveKanaFsrs = dataOps.saveKanaFsrs;
  var invalidateInsights = dashboard.invalidateInsights;

  // The app shell / tab routing live in the bootstrap module -- reached lazily
  // so this file does not depend on its load order.
  function rerender() { window.RaumeStudy.flashcards.render(); }

  // Same iOS list as the masthead Help page: a small grey header over a
  // white card of two-line rows -- the term, then one short plain line -- so
  // the screen scans instead of reading as paragraphs.
  function renderHelp(panel) {
    panel.innerHTML =
      '<h3 class="help-head">Adding words</h3>' +
      '<ul class="help-rows help-card">' +
      '<li><span class="help-term">Study</span><span class="help-desc">On a table’s screen: the words it shows join my flashcards, and a round of them starts.</span></li>' +
      '<li><span class="help-term">Kanji</span><span class="help-desc">A Kanji table’s ⋯ › Study does the same.</span></li>' +
      '<li><span class="help-term">Hide a word</span><span class="help-desc">Hold its row › Hide row: gone from the table and my flashcards. Show all brings it back, progress kept.</span></li>' +
      '<li><span class="help-term">Nothing is deleted</span><span class="help-desc">Scheduling and review history are kept for good.</span></li>' +
      '<li><span class="help-term">My own words</span><span class="help-desc">Add them in Customise › My words, then study them like any other.</span></li>' +
      '</ul>' +
      '<h3 class="help-head">Reviewing</h3>' +
      '<ul class="help-rows help-card">' +
      '<li><span class="help-term">Checking</span><span class="help-desc">Type the answer, then Return or ↑. Leave it blank to just see the answer. It shows in a grey box, ✓ or ✕ and what I typed under it.</span></li>' +
      '<li><span class="help-term"><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd></span><span class="help-desc">Again, Hard, Good, Easy — tap one or press its number. Return takes the highlighted one: Good when right, Again when wrong (kana go by reading speed). Again comes back later in the session.</span></li>' +
      '<li><span class="help-term">Several meanings</span><span class="help-desc">Any one counts, or several together: grandfather, old man.</span></li>' +
      '<li><span class="help-term">A word in two tables</span><span class="help-desc">One word when they share a meaning: either copy’s meanings count, a review moves both, and a session asks it once.</span></li>' +
      '<li><span class="help-term">Plurals</span><span class="help-desc">Don’t matter, and nor does a or the: grape for grapes, bananas for banana.</span></li>' +
      '<li><span class="help-term">Grey note</span><span class="help-desc">A hint like “before a noun” — type just the meaning.</span></li>' +
      '<li><span class="help-term">Less to type</span><span class="help-desc">Grey words in brackets, a verb’s “to” and commas are optional: go for to go, 1000000 for 1,000,000, colour or color.</span></li>' +
      '<li><span class="help-term">Wrong language</span><span class="help-desc">Romaji on an English card (or the reverse) isn’t marked wrong — type the other one.</span></li>' +
      '<li><span class="help-term">Typo</span><span class="help-desc">One letter off in the English (bannana) gets one more go before it’s marked.</span></li>' +
      '<li><span class="help-term">Another word</span><span class="help-desc">A different word for the same English (kantan for “easy”) isn’t marked wrong — try again.</span></li>' +
      '<li><span class="help-term">Same sound</span><span class="help-desc">Romaji like atsui can be several words — any of their meanings counts.</span></li>' +
      '<li><span class="help-term">Kanji cards</span><span class="help-desc">Its meaning, and any one reading — yama or san.</span></li>' +
      '<li><span class="help-term">New words</span><span class="help-desc">Each starts on its meaning; its other cards follow once I’ve seen it.</span></li>' +
      '<li><span class="help-term">Study directions</span><span class="help-desc">Settings switches each kind of card on or off, grouped by what the card shows — progress is kept.</span></li>' +
      '<li><span class="help-term">Romaji on a tap</span><span class="help-desc">After the answer, tap the Japanese word for its romaji.</span></li>' +
      '<li><span class="help-term">Answer in kana</span><span class="help-desc">Say it in romaji takes kana: romaji I type turns into kana.</span></li>' +
      '<li><span class="help-term">Time per card</span><span class="help-desc">Off until I set it: a line under the toolbar runs down, then the answer shows as a miss. Time per kana does the same for kana.</span></li>' +
      (window.RaumeStudy.flashcards.appBadge && window.RaumeStudy.flashcards.appBadge.supported
        ? '<li><span class="help-term">Badge</span><span class="help-desc">Settings › App puts the number of cards to study on raume’s icon.</span></li>' : '') +
      '<li><span class="help-term">Writing</span><span class="help-desc">Off until I turn it on: write the word stroke by stroke, in kana (みず) or with its kanji (水).</span></li>' +
      '<li><span class="help-term">Verb forms</span><span class="help-desc">Off until I turn them on: type a verb’s polite form (〜ません, 〜ました, て-form) or plain form (〜ない, 〜た) in romaji.</span></li>' +
      '</ul>' +
      '<h3 class="help-head">Dashboard</h3>' +
      '<ul class="help-rows help-card">' +
      '<li><span class="help-term">Tables</span><span class="help-desc">The pop-up beside My learning: every table, or the ones I tick (tables, JLPT levels). Every number and Continue follow it.</span></li>' +
      '<li><span class="help-term">Learned</span><span class="help-desc">Words I’ve studied at least once. A word in two tables is one word.</span></li>' +
      '<li><span class="help-term">Mastered</span><span class="help-desc">Words whose meaning I’ll likely still recall in three weeks; a miss takes one back.</span></li>' +
      '<li><span class="help-term">Still to learn</span><span class="help-desc">Words I haven’t studied yet.</span></li>' +
      '<li><span class="help-term">Today’s practice</span><span class="help-desc">Words practised today, of those due today and the day’s new words. Continue, or a tap on the card, studies the rest.</span></li>' +
      '<li><span class="help-term">Streak</span><span class="help-desc">Days in a row I studied anything — a review, kana, a puzzle or game — whatever tables are chosen.</span></li>' +
      '<li><span class="help-term">Words each day</span><span class="help-desc">This week’s bars beside last week’s, and the last 30 days as squares: each word once a day.</span></li>' +
      '<li><span class="help-term">Missed today</span><span class="help-desc">Words I missed, most-missed first — tap one to practise it.</span></li>' +
      '<li><span class="help-term">Leeches</span><span class="help-desc">Words forgotten 8+ times after learning. Hide one, or Keep studying it.</span></li>' +
      '<li><span class="help-term">Stats</span><span class="help-desc">Beside My learning: everything else — my progress, awards and every chart.</span></li>' +
      '</ul>' +
      '<h3 class="help-head">Stats</h3>' +
      '<ul class="help-rows help-card">' +
      '<li><span class="help-term">Awards</span><span class="help-desc">Grey ones show how far along I am; tap one for what it’s for. One I earned before it was retired stays, marked Retired.</span></li>' +
      '<li><span class="help-term">Highlights</span><span class="help-desc">A line only when there’s news, like a new best Match pace.</span></li>' +
      '<li><span class="help-term">Due next 7 days</span><span class="help-desc">Cards coming due each day; overdue counts as today.</span></li>' +
      '<li><span class="help-term">Trends</span><span class="help-desc">The last 90 days against the year; it appears after 120 days of study.</span></li>' +
      '<li><span class="help-term">Puzzles · Games</span><span class="help-desc">Solved or played, this week, the latest three and See stats.</span></li>' +
      '<li><span class="help-term">Words to review</span><span class="help-desc">Words I often miss, as a table to sort and print; ⋯ hides a column.</span></li>' +
      '</ul>' +
      '<h3 class="help-head">Kana</h3>' +
      '<ul class="help-rows help-card">' +
      '<li><span class="help-term">Chart</span><span class="help-desc">The gojūon, vowels across, consonants down. Each kana\'s ring is how it stands: full known, half learning, broken tricky, empty new.</span></li>' +
      '<li><span class="help-term">Groups</span><span class="help-desc">The Groups row on the Kana card opens them: gojūon, dakuten, handakuten, yōon (combinations, きゃ) and sokuon (small っ), for each script. Katakana adds chōon (long vowels, ー) and foreign sounds (ファ, ティ). Each row shows a few of its kana under its name.</span></li>' +
      '<li><span class="help-term">Speed</span><span class="help-desc">The time to answer shows after a right one. Read on sight, Return takes Easy; steady, Good; slow, Hard.</span></li>' +
      '<li><span class="help-term">Progress</span><span class="help-desc">The chart, then each script practised and my reading speed, with the kana still slow. The ⓘ names the rings.</span></li>' +
      '<li><span class="help-term">Schedule</span><span class="help-desc">Its own FSRS schedule and settings, separate from word cards. A new kana comes back once more the same day, then days apart.</span></li>' +
      '</ul>' +
      '<h3 class="help-head">Puzzles</h3>' +
      '<ul class="help-rows help-card">' +
      '<li><span class="help-term">Setup</span><span class="help-desc">Pick the puzzle, where the words come from, their JLPT level, the script and how many, then Start. ‹ goes back.</span></li>' +
      '<li><span class="help-term">Words from</span><span class="help-desc">My flashcards (leaning toward words I’m still learning), or as many tables as I like. Each new puzzle or game avoids the last two’s words.</span></li>' +
      '<li><span class="help-term">JLPT level</span><span class="help-desc">All, or tick one level or several (N5 + N4, or Not on the lists) to play only their words.</span></li>' +
      '<li><span class="help-term">Layout</span><span class="help-desc">A crossword’s clues numbered in a list, or each in a square before its answer (Arrows).</span></li>' +
      '<li><span class="help-term">Solving</span><span class="help-desc">Tap a square or clue and type; tap a crossing square again to switch direction, ‹ › for the next clue. A right square locks; a hinted one is teal.</span></li>' +
      '<li><span class="help-term">Hint</span><span class="help-desc">Fills the square I’m on, or the next wrong one. In a word search, shows a word.</span></li>' +
      '<li><span class="help-term">Solved</span><span class="help-desc">The time, the words and any hints, then New puzzle or Stats. The grid stays to look over.</span></li>' +
      '<li><span class="help-term">How to play</span><span class="help-desc">On the setup screen and in ⋯: each puzzle and game’s rules, step by step, with a diagram of each move.</span></li>' +
      '<li><span class="help-term">⋯ menu</span><span class="help-desc">New puzzle, How to play, Reveal, Clear, Save as PDF, Stats.</span></li>' +
      '<li><span class="help-term">Notes</span><span class="help-desc">On a wide window, a scratch pad beside the grid.</span></li>' +
      '<li><span class="help-term">Word search</span><span class="help-desc">With Write the Japanese first on, type each word’s Japanese beside it before hunting. Drag across a word, or tap its first and last letter. Any direction, backwards too. In Japanese, furigana sits over the kanji unless Furigana is off.</span></li>' +
      '</ul>' +
      '<h3 class="help-head">Games</h3>' +
      '<ul class="help-rows help-card">' +
      '<li><span class="help-term">Setup</span><span class="help-desc">Pick the game and its words, as for Puzzles, then Start. ⏸ pauses; ⋯ has New game and Restart.</span></li>' +
      '<li><span class="help-term">Match</span><span class="help-desc">Tap a word, then its meaning, against the clock. A wrong pair adds a second.</span></li>' +
      '<li><span class="help-term">Pace medal</span><span class="help-desc">Match’s end card: gold under 2s a pair, silver under 3s, bronze under 4s.</span></li>' +
      '<li><span class="help-term">Listening</span><span class="help-desc">Tap ▶ to hear a word, then pick its meaning. Then every choice shows its Japanese; tap one to hear it.</span></li>' +
      '<li><span class="help-term">Sentences</span><span class="help-desc">Build: tap the pieces into order. Particles: fill each circle. Verb form: pick the verb’s form; only the tinted ending changes. Meaning: pick the English.</span></li>' +
      '<li><span class="help-term">Word chain</span><span class="help-desc">Type a word starting with the kana the last one ends on; romaji turns into kana. ⓘ has the rules.</span></li>' +
      '<li><span class="help-term">Progress line</span><span class="help-desc">Under the toolbar, a segment a question (a pair in Match): teal when right first time, apricot when missed.</span></li>' +
      '<li><span class="help-term">Stats</span><span class="help-desc">On the setup screen or ⋯, for puzzles too: bests, a trend, and my tricky words — Practise these plays just them.</span></li>' +
      '</ul>' +
      '<h3 class="help-head">Syncing</h3>' +
      '<ul class="help-rows help-card">' +
      '<li><span class="help-term">Signed in</span><span class="help-desc">Saved on this device first, then synced to the account.</span></li>' +
      '<li><span class="help-term">Preferences</span><span class="help-desc">Answer in kana, Time per card, Study from, Options and game setups follow the account; the newer change wins.</span></li>' +
      '<li><span class="help-term">Offline</span><span class="help-desc">Everything keeps working; changes sync on their own when I’m back.</span></li>' +
      '<li><span class="help-term">Status</span><span class="help-desc"><em>Syncing…</em>, <em>Offline</em>, or <em>couldn’t sync</em> with Sync now to retry, or <em>signed out</em> with Sign in when the login ran out.</span></li>' +
      '<li><span class="help-term">What’s pending?</span><span class="help-desc">Lists exactly what hasn’t reached the account yet.</span></li>' +
      '<li><span class="help-term">Signing out</span><span class="help-desc">Anything not yet synced stays on this device and syncs the next time I sign in here.</span></li>' +
      '<li><span class="help-term">Back up</span><span class="help-desc">Settings › Back up &amp; restore saves everything to one file — notes too when signed in.</span></li>' +
      '<li><span class="help-term">Restore</span><span class="help-desc">Signed in, it adds back what the account is missing; as a guest, it replaces this browser’s data.</span></li>' +
      '</ul>';
  }

  // Which of a word's cards are in my flashcards: none yet, or in study.
  function cardsForVocab(vocabId) {
    return Object.keys(getCache().cards).map(function (id) { return getCache().cards[id]; }).filter(function (c) { return c.vocabId === vocabId; });
  }
  function vocabState(vocabId) {
    return cardsForVocab(vocabId).length ? "active" : "none";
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
  // The app-icon badge (bootstrap.js S.appBadge) shows only where the
  // browser can show one. A per-device choice, so it isn't one of the
  // synced settings.
  // Study directions as iOS Settings would put them: grouped by what the
  // card shows, one line per row named for what I do, a switch, and one
  // word (水, water) worked through every card as a grey example, so a row
  // says at a glance what it asks. What needs saying waits behind its
  // group's ⓘ, once. [header, [[direction, name, shown, answer]], ⓘ]
  var MIZU = "<ruby>水<rt>みず</rt></ruby>", NOMU = "<ruby>飲<rt>の</rt></ruby>む";
  var DIRECTION_GROUPS = [
    ["Shown the Japanese", [["jp-en", "Meaning", MIZU, "water"], ["jp-ro", "Reading", MIZU, "mizu"]],
      "Study now only deals the cards switched on here. Switching one off keeps its cards and progress."],
    ["Shown the romaji", [["ro-en", "Meaning", "mizu", "water"]], ""],
    ["Shown the English", [["en-ro", "Say it in romaji", "water", "mizu"], ["en-wr", "Write it in kana", "water", "みず"], ["en-wk", "Write it in kanji", "water", MIZU]],
      "Write it in kana and Write it in kanji are drawn by hand on a pad, stroke by stroke. Only words with stroke data for every character."],
    ["Shown a verb", [["jp-vf", "Polite forms", NOMU, "nomimasu"], ["jp-vn", "Plain forms", NOMU, "nomanai"]],
      "One card per verb, a different form each review, typed in romaji. Polite: 〜ません, 〜ました, 〜ませんでした, て-form. Plain: 〜ない, 〜た, 〜なかった."]
  ];
  function directionRowHtml(r, s) {
    var d = r[0];
    var on = store.isOptInDirection(d) ? s.enabled_directions[d] === true : s.enabled_directions[d] !== false;
    var answer = d === "en-ro" && store.answerInKana() ? "みず" : r[3];
    return '<label class="set-row set-dir"><span class="set-label">' + esc(r[1]) + "</span>" +
      '<span class="set-value set-ex"><span>' + r[2] + '</span><span class="set-ex-arrow">→</span><span>' + answer + "</span></span>" +
      '<input type="checkbox" switch class="set-switch fc-dir-checkbox" data-direction="' + d + '"' + (on ? " checked" : "") + "></label>";
  }
  // Settings is one short screen, as iOS Settings is: a row per kind of
  // setting with its current value, each pushing its own screen (bootstrap.js
  // SETTINGS_SCREENS, "‹ Settings" back). Every screen's rows are built each
  // time and the ones not on screen are hidden, so one save reads them all.
  var CHEVRON = window.RaumeStudy.shared.chevron("right", "set-chev");
  function pushRow(tab, label, value) {
    return '<button type="button" class="set-row set-push" data-settings-push="' + tab + '"><span>' + esc(label) + "</span>" +
      '<span class="set-value">' + esc(value) + "</span>" + CHEVRON + "</button>";
  }
  function screenHtml(name, shown, html) {
    return '<div class="set-screen" data-settings-screen="' + name + '"' + (shown ? "" : " hidden") + ">" + html + "</div>";
  }
  function scheduleValue(retention, perDay) { return Math.round(retention * 100) + "% · " + perDay + " new a day"; }
  function renderSettings(panel, tab) {
    var s = getCache().settings;
    var k = getKanaFsrs();
    var screen = tab && tab !== "settings" ? tab : "settings";
    var rows = [].concat.apply([], DIRECTION_GROUPS.map(function (g) { return g[1]; }));
    var on = rows.filter(function (r) { var d = r[0]; return store.isOptInDirection(d) ? s.enabled_directions[d] === true : s.enabled_directions[d] !== false; }).length;
    var badge = window.RaumeStudy.flashcards.appBadge, backup = window.RaumeStudy.flashcards.backup;
    var appRows = (badge && badge.supported ? setSwitch("fcAppBadge", "Badge on the app icon", badge.isOn()) : "") +
      (backup && backup.available() ? pushRow("set-backup", "Back up & restore", lastBackupText(backup.lastBackupAt())) : "");
    panel.innerHTML =
      screenHtml("settings", screen === "settings",
        setGroup("Study", pushRow("set-cards", "Card types", on + " of " + rows.length) +
          pushRow("set-answers", "Answers", (store.answerInKana() ? "Kana" : "Romaji") + " · " + (store.cardSeconds() || store.kanaSeconds() ? "timed" : "no timer"))) +
        setGroup("Scheduling", pushRow("set-words", "Word cards", scheduleValue(s.fsrs_request_retention, s.queue_new_cards_per_day)) +
          pushRow("set-kana", "Kana cards", scheduleValue(k.fsrs_request_retention, k.new_per_day)),
          "When each card comes back: FSRS-6, one schedule for word cards and its own for kana.") +
        (appRows ? setGroup("App", appRows, badge && badge.supported
          ? "Badge: the number on raume’s icon, the cards Study now and Kana hold. It recounts whenever raume is open. On iPhone it needs notifications allowed — iOS asks once, when I turn it on." : "") : "")) +
      screenHtml("set-cards", screen === "set-cards",
        DIRECTION_GROUPS.map(function (g) {
          return setGroup(g[0], g[1].map(function (r) { return directionRowHtml(r, s); }).join(""), g[2]);
        }).join("") +
        '<div class="fc-auth-error" id="fcDirError" hidden>At least one direction has to stay on.</div>') +
      screenHtml("set-answers", screen === "set-answers",
        setGroup("Typing", setSwitch("fcAnswerKana", "Answer in kana", store.answerInKana()),
          "Say it in romaji cards take the reading in kana, typed in romaji that turns into kana as I go, or on a Japanese keyboard.") +
        setGroup("Timer", setPick("fcCardSeconds", "Time per card", store.cardSeconds(), "seconds") +
          setPick("fcKanaSeconds", "Time per kana", store.kanaSeconds(), "seconds"),
          "A line under the toolbar runs down, and at the end the answer shows and counts as a miss. Cards written by hand get three times as long. It waits while raume is in the background.")) +
      screenHtml("set-words", screen === "set-words",
        setGroup("Schedule",
          setPick("fcRetention", "Desired retention", Math.round(s.fsrs_request_retention * 100), "retention") +
          setPick("fcMaxInterval", "Maximum interval", s.fsrs_maximum_interval, "interval") +
          setPick("fcNewPerDay", "New cards per day", s.queue_new_cards_per_day, "perDay") +
          setSwitch("fcFuzz", "Fuzz intervals", s.fsrs_enable_fuzz),
          "FSRS-6 brings a card back when my recall is expected to fall to this level — 90% is its default. Maximum interval caps how far ahead a card can go. Fuzz spreads out cards added on the same day.")) +
      screenHtml("set-kana", screen === "set-kana",
        setGroup("Schedule",
          setPick("fcKanaRetention", "Desired retention", Math.round(k.fsrs_request_retention * 100), "retention") +
          setPick("fcKanaMaxInterval", "Maximum interval", k.fsrs_maximum_interval, "interval") +
          setPick("fcKanaNewPerDay", "New kana per day", k.new_per_day, "perDay") +
          setSwitch("fcKanaFuzz", "Fuzz intervals", k.fsrs_enable_fuzz),
          "Its own schedule, separate from word cards.")) +
      screenHtml("set-backup", screen === "set-backup", backupSectionHtml()) +
      '<p class="set-status" id="fcSettingsSaved" role="status" aria-live="polite"></p>';
    panel.querySelectorAll("[data-settings-push]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        window.RaumeStudy.flashcards.setActiveTab(btn.dataset.settingsPush);
        window.RaumeStudy.flashcards.render();
      });
    });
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
    return '<h3 class="help-head set-head">Backup file' +
      '<button type="button" class="fc-stat-info set-info" aria-expanded="false" aria-controls="fcBackupFoot" aria-label="About Backup file">' + INFO_GLYPH + '</button></h3>' +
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

  // The reference rows' known / tricky marks follow the cards: redrawn after
  // a review, a sync or a sign-in.
  function refreshRowMarks() {
    if (window.RaumeStudy.vocab.refreshKnownRows) window.RaumeStudy.vocab.refreshKnownRows();
  }

  // Study: on a Vocabulary table's screen, the words its filter and search
  // show; in a Kanji table's ⋯, its rows. They join my flashcards if they
  // aren't in yet (a hidden word never does), then Practice opens on a
  // round of them.
  document.addEventListener("click", async function (event) {
    var btn = event.target.closest && event.target.closest(".tscreen-study, .table-study-btn");
    if (!btn || btn.disabled) return;
    var V = window.RaumeStudy.vocab, tc = window.RaumeStudy.tableCustom;
    if (!hasActiveSession()) { V.showFlashcardsPage(); return; }
    var section = btn.closest(".table-section");
    var ids = !section ? []
      : btn.classList.contains("tscreen-study") ? (V.screenStudyIds ? V.screenStudyIds(section) : [])
      : V.tableRows(section.dataset.table).map(function (r) { return r.id; })
        .filter(function (id) { return id && !(tc && tc.isWordHidden(id)); });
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
  // "Words to Review" table) can refresh the row marks without importing
  // this whole module.
  window.RaumeStudy.flashcards.refreshRowMarks = refreshRowMarks;

  // Adds a batch of words from outside Practice (a lesson note's words,
  // js/notes.js) and refreshes everything that shows them.
  async function addWords(vocabIds) {
    // A hidden word stays out until Show all, whoever asks (a note, the Journal).
    var index = fc.vocabIndex.getVocabIndex(), hidden = fc.scheduling.hiddenWordKeys(index);
    vocabIds = vocabIds.filter(function (id) { var e = index[id]; return !hidden[e ? e.wordKey : id]; });
    if (!hasActiveSession() || !vocabIds.length) return 0;
    await addVocabs(vocabIds);
    await refreshData();
    invalidateInsights();
    refreshRowMarks();
    if (window.RaumeStudy.flashcards.getActiveTab() === "dashboard") rerender();
    return vocabIds.length;
  }
  return {
    renderSettings: renderSettings, renderHelp: renderHelp,
    refreshRowMarks: refreshRowMarks, addWords: addWords, vocabState: vocabState
  };
})();
