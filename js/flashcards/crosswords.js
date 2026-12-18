// Flashcards -- the Puzzles and Games tabs (RaumeStudy.flashcards.crosswords):
// Puzzles holds the crossword, arroword and word search, Games holds Match
// and Listening; one module draws both, each tab with its own settings.
//
// A printable crossword / arroword generator, built from either of two word
// sources: whatever's currently in flashcards (every added word, minus
// individually paused words and whole paused tables -- the same "in my
// deck" set vocabState() in views.js reads), or a single vocabulary table
// picked straight from the reference data, flashcards status aside -- for a
// themed puzzle ("Numbers", "Drinks"...) without first adding the table to
// flashcards. Each answer is the word's own kana reading, reconstructed from
// its furigana exactly like the pronunciation layer does (js/vocab/render.js's
// jpReadingOf) -- except the Japanese script in Match and Word search, which
// uses the word as written, kanji and all (see writtenForm). English meanings
// are the clues.
//
// Two layouts share one grid builder: a classic crossword (numbered
// across/down clue list) or an arroword (the clue sits in a cell right
// before the answer starts, an arrow pointing into it -- no separate list).
// A third style, the word search, has its own builder (see "Word search"
// below): the answers hidden in a block of letters, found by dragging.
// A fourth, Match (see "Match" below), is a timed game: tap each reading and
// then its English, a few pairs a round.
// Every crossword square is a live text field, so it plays on screen as well as
// printing as a worksheet. Nothing here is scheduled or scored for FSRS --
// regenerating is free; the only thing kept is Match's best time.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.flashcards = window.RaumeStudy.flashcards || {};
window.RaumeStudy.flashcards.crosswords = (function () {
  "use strict";

  var S = window.RaumeStudy.flashcards;
  var store = S.store;
  var esc = window.RaumeStudy.shared.escapeHtml;
  // A meaning as raume shows it everywhere: optional words in brackets grey.
  var enHtml = window.RaumeStudy.shared.englishHtml;

  var KANA_ONLY = /^[ぁ-ゖァ-ー]+$/;
  var MIN_LEN = 2, MAX_LEN = 10;
  // A grid with fewer crossing words than this isn't a puzzle -- below it
  // the tab says why instead of showing one.
  var MIN_WORDS = 6;
  var EYE_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 9S4.5 3.5 9 3.5 16.5 9 16.5 9 13.5 14.5 9 14.5 1.5 9 1.5 9Z"/><circle cx="9" cy="9" r="2.3"/></svg>';
  // Two bars: pause. A bare 32px glyph beside the clock, like ⋯.
  // Paused, the pause glyph becomes play (css/site.css, by the board's
  // fc-mt-paused), the way a player's button does.
  var PAUSE_ICON = '<svg class="pi-pause" viewBox="0 0 18 18" width="16" height="16" fill="currentColor" aria-hidden="true"><rect x="4.5" y="3.5" width="3" height="11" rx="1"/><rect x="10.5" y="3.5" width="3" height="11" rx="1"/></svg>' +
    '<svg class="pi-play" viewBox="0 0 18 18" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M5.5 3.9v10.2a1 1 0 0 0 1.5.86l8.3-5.1a1 1 0 0 0 0-1.72L7 3.04a1 1 0 0 0-1.5.86z"/></svg>';
  var RESET_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 9A5.5 5.5 0 1 1 12.9 5.1"/><path d="M14.5 3v4h-4"/></svg>';
  // Same ⋯ glyph as a reference table's overflow menu (js/vocab/render.js's
  // MENU_ICON) -- the menu itself reuses that one's markup, so the delegated
  // open/close/Escape handling in js/vocab/interactions.js covers it too.
  // Three rising bars: the Stats screen.
  var SKIP_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4.5 9.5 9 4 13.5M10 4.5 15.5 9 10 13.5"/></svg>';
  var STAR_ICON = '<svg viewBox="0 0 18 18" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 2.5l2 4.3 4.6.5-3.4 3.1 1 4.6L9 12.6 4.8 15l1-4.6-3.4-3.1 4.6-.5z"/></svg>';
  var STATS_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M4 15V10M9 15V4M14 15V7.5"/></svg>';
  var MENU_ICON = window.RaumeStudy.shared.MENU_ICON;
  // Same ⓘ glyph as a reference row's grammar notes (js/vocab/render.js's
  // INFO_ICON), at the ⋯ menu's size.
  var INFO_ICON = '<svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="9" cy="9" r="7"/><path d="M9 8.2v4.4" stroke-linecap="round"/><circle cx="9" cy="5.7" r=".9" fill="currentColor" stroke="none"/></svg>';

  function vocabIndex() { return S.vocabIndex.getVocabIndex(); }
  // A word's Japanese as a game shows it: kanji always with their furigana
  // (the tables' ruby), kana and romaji as they are. `text` is what the
  // game has for the word; only its own written form gets the ruby.
  // A verb's row holds both forms ("帰る / 帰ります"): a game plays the
  // first, so only its ruby is taken.
  function firstForm(plain) { return String(plain || "").split(" / ")[0].replace(/^〜/, "").trim(); }
  // Furigana set as the tables set it (render.js jpGroupedHtml, the W3C's
  // Japanese layout rules): each word's reading centred over it. A game's
  // Japanese ends at its tile, blank or card edge, so no room past the end.
  function rubyHtml(segs) {
    var V = window.RaumeStudy.vocab;
    return V.jpGroupedHtml ? V.jpGroupedHtml(segs, { plain: true, endRoom: 0 }) : V.jpSegmentsHtml(segs);
  }
  // A word's own segments (a verb's dictionary form), its leading 〜 off --
  // only while they still spell `text` (an edited word keeps the index's).
  function wordRubyHtml(id, text) {
    var html = S.vocabIndex.wordTileHtml(id);
    return html && html.replace(/<rt[^>]*>[\s\S]*?<\/rt>/g, "").replace(/<[^>]+>/g, "") === text ? html : null;
  }
  function jpShownHtml(id, text) {
    var e = vocabIndex()[id];
    if (!e || e.kanji || !e.jpInlineHtml || !/[一-龯々]/.test(text) || firstForm(e.jpPlain) !== text) return esc(text);
    return wordRubyHtml(id, text) || e.jpInlineHtml.split('<span class="fc-jp-slash">')[0].replace(/^(<span class="jpword">)〜/, "$1");
  }

  // -----------------------------------------------------------------------
  // Word pool
  // -----------------------------------------------------------------------
  // A grid-safe romaji spelling for beginners: the first alternative only
  // (a verb-pair's "kaeru / kaerimasu"), a counter's leading ~ dropped like
  // the kana reading, macrons folded to plain vowels (ō -> o -- a puzzle
  // cell can't ask for a macron), lowercased, spaces/punctuation stripped
  // so it reads as one unbroken word on the grid, matching how a kana
  // answer never has spaces either.
  // A long vowel is spelled out, never dropped: budō is "budou", kōhī
  // "koohii" (ō -> o would make ぶどう read ぶど). Spelled from the kana
  // reading where that agrees with the stored romaji (so おう is "ou", おお
  // "oo", ー a doubled vowel); otherwise -- a particle read differently from
  // its kana, は as wa -- from the romaji, each macron doubled.
  function foldRomajiForGrid(s, reading) {
    var kr = window.RaumeStudy.kanaRomaji;
    var first = String(s || "").split(" / ")[0].replace(/^~/, "");
    function spell(t) {
      return String(t || "").toLowerCase()
        .replace(/[āâ]/g, "aa").replace(/[īî]/g, "ii").replace(/[ūû]/g, "uu").replace(/[ēê]/g, "ee").replace(/[ōô]/g, "oo")
        .replace(/[^a-z]/g, "");
    }
    if (reading) {
      var fromKana = spell(kr.toRomaji(String(reading).replace(/^〜/, "")));
      if (fromKana && kr.foldRomaji(fromKana) === kr.foldRomaji(first)) return fromKana;
    }
    return spell(first);
  }
  // A clue that hands over its own answer isn't a clue: "Japanese sake" for
  // *sake*, or a loanword whose English is the word itself (cola -> コーラ,
  // coffee -> コーヒー). The second is caught by comparing consonant
  // skeletons -- English spelling folded the way katakana borrows it (c ->
  // k/s, l -> r, f/ph -> h, v -> b...), vowels and doubles dropped -- so
  // "kora"/"cola" and "koohii"/"coffee" both collapse to the same letters.
  // `dropR` models the other way katakana borrows a closing r: sometimes
  // sounded (beer -> bīru), sometimes not (fork -> fōku, butter -> batā) --
  // an English clue is compared both ways.
  function consonantSkeleton(s, english, dropR) {
    s = String(s || "").toLowerCase().replace(/[^a-z]/g, "");
    if (english) {
      if (dropR) s = s.replace(/r(?![aeiouy])/g, "");
      s = s.replace(/^kn/, "n").replace(/ph/g, "f").replace(/tch/g, "ch").replace(/th/g, "s").replace(/ck/g, "k")
        .replace(/c(?=[eiy])/g, "s").replace(/g(?=[eiy])/g, "j").replace(/ch/g, "C").replace(/c/g, "k").replace(/q/g, "k")
        .replace(/x/g, "ks").replace(/l/g, "r").replace(/v/g, "b").replace(/([aeiou])w/g, "$1");
    } else {
      s = s.replace(/([^aeiou])y/g, "$1"); // menyū, kyabetsu: y only palatalises
    }
    s = s.replace(/sh/g, "s").replace(/ch/g, "C").replace(/ts/g, "s").replace(/z/g, "s").replace(/f/g, "h");
    return s.replace(/[aeiou]/g, "").replace(/(.)\1+/g, "$1");
  }
  function isGiveaway(reading, romaji, clue) {
    if (!romaji) return false;
    var clueLetters = clue.toLowerCase().replace(/[^a-z]/g, "");
    if (romaji.length >= 3 && clueLetters.indexOf(romaji) !== -1) return true;
    if (!/^[ァ-ー]+$/.test(reading)) return false; // only a loanword can echo its English
    var sk = consonantSkeleton(romaji, false);
    // Same skeleton, or the English running on past it (toilet -> トイレ),
    // word by word or for the clue as one run (toilet paper).
    return !!sk && clue.split(/[\s,/()-]+/).concat([clue]).some(function (w) {
      if (w.length < 3) return false;
      return [false, true].some(function (dropR) {
        var ew = consonantSkeleton(w, true, dropR);
        return !!ew && (ew === sk || (sk.length >= 2 && ew.indexOf(sk) === 0));
      });
    });
  }
  // Turns a list of vocab-index entries into puzzle words: kana reading
  // only, giveaways dropped, trimmed to a usable grid length (a counter's leading 〜 is
  // stripped, same as the romaji answers), one entry per word. Each word
  // also carries a romaji spelling when the vocab index considers the row's
  // own romaji field usable (isRomajiUsable) -- null otherwise, which Romaji
  // mode filters out rather than showing a broken answer.
  function poolFromEntries(entries) {
    var seen = {}, pool = [];
    entries.forEach(function (entry) {
      // A single kanji isn't a word to spell out -- its words are in the
      // vocabulary tables already.
      if (!entry || entry.kanji) return;
      var reading = String(entry.jpReading || "").replace(/^〜/, "").trim();
      if (reading.length < MIN_LEN || reading.length > MAX_LEN) return;
      if (!KANA_ONLY.test(reading)) return;
      // One entry per word (vocab-index wordKey): the same word in two
      // tables (雨 in Weather and a class table) plays once, but two words
      // that only share a reading (切る, 着る) or a spelling (そば the
      // noodles, そば beside) are both words -- a game that shows or plays
      // the kana alone sorts them out itself (generate()).
      var wordKey = entry.wordKey || reading + "|" + String(entry.jpPlain || "");
      if (seen[wordKey]) return;
      seen[wordKey] = true;
      var clue = String(entry.englishDisplay || "").split(" / ")[0].trim();
      if (!clue) return;
      if (entry.englishNote) clue += " (" + entry.englishNote + ")";
      if (isGiveaway(reading, foldRomajiForGrid(entry.romajiDisplay, reading), clue)) return;
      var romaji = entry.romajiUsable ? foldRomajiForGrid(entry.romajiDisplay, reading) : "";
      if (romaji.length < MIN_LEN + 1 || romaji.length > MAX_LEN * 2) romaji = "";
      // tableId: Listening draws its wrong choices from the same table first;
      // speak: the exact reading the speaker buttons play (it keys the
      // prerendered clip), 〜 and all.
      // romajiShown: the romaji as the tables print it (ōi, not the typeable
      // grid spelling ooi) -- for the games I tap rather than type.
      var shownRomaji = romaji ? String(entry.romajiDisplay).split(" / ")[0].replace(/^~/, "").trim() : "";
      pool.push({ id: entry.vocabId, answer: reading, clue: clue, romaji: romaji || null, romajiShown: shownRomaji || null, tableId: entry.tableId, speak: entry.jpSpoken || entry.jpReading });
    });
    return pool;
  }
  // Source 1: every word currently added and not dormant (paused itself, or
  // its whole table paused) -- read straight off the cards, same "active"
  // flag scheduling.js's activeCards() checks.
  // Each word also gets a `weight` from its weakest active card, so games
  // lean toward what I'm still learning: new / learning / relearning 3,
  // review under three weeks' stability 2, mastered 1 -- plus 1 for a
  // Tricky word. Mastered words still come up, about one pick in six.
  function cardWeight(card) {
    if (card.state !== 2) return 3;
    return (card.stability || 0) < window.RaumeStudy.flashcards.scheduling.MASTERED_DAYS ? 2 : 1;
  }
  function flashcardsWordPool() {
    var index = vocabIndex();
    var cards = store.getCache().cards;
    var weights = {};
    Object.keys(cards).forEach(function (key) {
      var card = cards[key];
      if (card.active) weights[card.vocabId] = Math.max(weights[card.vocabId] || 0, cardWeight(card));
    });
    var runs = window.RaumeStudy.flashcards.puzzleRuns;
    if (runs) runs.trickyWords(Infinity).forEach(function (t) { if (weights[t.id]) weights[t.id] += 1; });
    var hidden = window.RaumeStudy.flashcards.scheduling.hiddenWordKeys(index);
    var entries = Object.keys(weights)
      .map(function (id) { return index[id]; })
      .filter(function (entry) { return entry && !hidden[entry.wordKey]; });
    return poolFromEntries(entries).map(function (w) { w.weight = weights[w.id]; return w; });
  }
  // Source 2: every word across one or more vocabulary tables (but a
  // hidden one), regardless of flashcards status -- a themed puzzle doesn't need the tables added
  // first, and mixing a few ("Numbers" + "Time") is a bigger, richer pool.
  function tableWordPool(tableIds, lessons) {
    return poolFromEntries(tableEntries(tableIds, lessons));
  }
  // The words of these tables, hidden words out -- of a class table only
  // the ticked lessons' when any are (`lessons`: table id -> lessons).
  function tableEntries(tableIds, lessons) {
    var ids = (tableIds || []).map(String);
    var index = vocabIndex(), hidden = window.RaumeStudy.flashcards.scheduling.hiddenWordKeys(index), taught = {};
    ids.forEach(function (id) {
      var want = lessons && lessons[id];
      if (want && want.length) taught[id] = lessonWords(id, want);
    });
    return Object.keys(index)
      .map(function (id) { return index[id]; })
      .filter(function (entry) {
        var t = String(entry.tableId);
        return ids.indexOf(t) !== -1 && !hidden[entry.wordKey] && (!taught[t] || taught[t][entry.vocabId]);
      });
  }
  // A class table's lessons (its rows' `lessons`, custom-vocab.js), in
  // number order; none for any other table.
  function tableRows(id) {
    var t = (window.RaumeStudy.data.vocabularyTables || []).filter(function (x) { return String(x.id) === String(id); })[0];
    return t ? t.rows || [] : [];
  }
  function tableLessons(id) {
    var seen = {};
    tableRows(id).forEach(function (r) { (r.lessons || []).forEach(function (n) { seen[String(n)] = true; }); });
    return Object.keys(seen).sort(function (a, b) { return a - b; });
  }
  // The ids of a table's words taught in any of `want`.
  function lessonWords(id, want) {
    var out = {};
    tableRows(id).forEach(function (r) {
      if ((r.lessons || []).some(function (n) { return want.indexOf(String(n)) !== -1; })) out[String(r.id)] = true;
    });
    return out;
  }
  // "lesson 2", "lessons 1–3", "lessons 1, 3–5".
  function lessonsText(list) {
    var nums = list.map(Number).sort(function (a, b) { return a - b; }), parts = [];
    for (var i = 0; i < nums.length; i++) {
      var j = i;
      while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
      parts.push(j > i + 1 ? nums[i] + "–" + nums[j] : j === i + 1 ? nums[i] + ", " + nums[j] : String(nums[i]));
      i = j;
    }
    return (nums.length === 1 ? "lesson " : "lessons ") + parts.join(", ");
  }
  // Source 3: a fixed list -- the Stats screen's Tricky words, whatever
  // table or flashcard status they have.
  function idsWordPool(ids) {
    var index = vocabIndex();
    return poolFromEntries((ids || []).map(function (id) { return index[id]; }).filter(Boolean));
  }
  // JLPT level narrows either source to the levels ticked (the vocab
  // index's jlpt) -- one or several, N5 + N4 say; none ticked is All.
  // Stats' Tricky words is a fixed list and plays whole.
  function wordPool() {
    if (state.source === "tricky") return idsWordPool(state.trickyIds);
    var pool = state.source === "table" ? tableWordPool(state.tables, state.lessons) : flashcardsWordPool();
    if (!state.levels.length) return pool;
    var index = vocabIndex(), want = {};
    state.levels.forEach(function (v) { want[v] = true; });
    return pool.filter(function (w) { return index[w.id] && want[String(index[w.id].jlpt || 0)]; });
  }
  // The Kanji tables hold single characters, not words to play with.
  function vocabTables() {
    return (window.RaumeStudy.data.vocabularyTables || []).filter(function (t) { return t.tableClass !== "vocab-kanji"; });
  }

  var toHiragana = window.RaumeStudy.shared.toHiragana, toKatakana = window.RaumeStudy.shared.toKatakana;
  function scriptedAnswer(answer, script) {
    if (script === "hiragana") return toHiragana(answer);
    if (script === "katakana") return toKatakana(answer);
    return answer; // native: whichever script the word is actually written in
  }

  var shuffle = window.RaumeStudy.shared.shuffle;
  // The pool in a random order that favours heavier words (Efraimidis-
  // Spirakis keys, no repeats); unweighted words -- table and Tricky-words
  // sources -- come out as a plain shuffle.
  function weightedOrder(arr, weightOf) {
    weightOf = weightOf || function (w) { return w.weight || 1; };
    return arr.map(function (w) { return { w: w, k: Math.pow(Math.random(), 1 / weightOf(w)) }; })
      .sort(function (a, b) { return b.k - a.k; })
      .map(function (x) { return x.w; });
  }
  // Each new puzzle or game is a fresh pick: the words of the last two I
  // played (any style -- switching from crossword to word search counts)
  // sink to a tenth of their weight, so they come back only when the pool
  // has nothing else left to fill the size. The mix stays the same --
  // learning, Tricky and new words still lead, within whatever Words from
  // allows. Only puzzles actually started count: the setup screen
  // regenerates on every change just to count the pool.
  var RECENT_PLAYS = 2, RECENT_WEIGHT = 0.1, recentPlays = [];
  function sinkRecent(list) {
    list.forEach(function (w) {
      if (recentPlays.some(function (ids) { return ids[w.id]; })) w.weight = (w.weight || 1) * RECENT_WEIGHT;
    });
    return list;
  }
  function rememberPlayed(puzzle) {
    var ids = {};
    (puzzle.placements || []).concat(puzzle.start ? [puzzle.start] : []).forEach(function (w) { ids[w.id] = true; });
    recentPlays.unshift(ids);
    recentPlays.length = Math.min(recentPlays.length, RECENT_PLAYS);
  }

  // -----------------------------------------------------------------------
  // Grid construction -- shared by both layouts. Longest word first (a
  // solid backbone), then every other word tries to cross an already-placed
  // letter: same character, perpendicular direction, and no cell it touches
  // (before, after, or alongside) is already taken. A word that can't cross
  // anything already on the grid is left out rather than dropped in
  // disconnected -- every generated puzzle is one connected piece, like a
  // real crossword. In arroword mode the cell immediately before a word's
  // first letter is reserved for its clue (never a letter, never shared
  // with another word's clue), folded into the same placement check.
  // -----------------------------------------------------------------------
  // `words` is every candidate (the whole eligible pool, not a pre-picked
  // handful) and `limit` how many to place: a word that can't cross gets
  // swapped for the next one that can, so the grid reaches the size asked
  // for instead of stopping at whatever happened to share a letter. Several
  // attempts, each with a fresh shuffle, keep whichever placed the most
  // (ties broken by the denser grid -- fewer empty squares). Cheap at this
  // scale -- a few hundred short words at most.
  function buildGrid(words, arroword, limit) {
    if (!words.length) return { placements: [], rows: 0, cols: 0, grid: {}, clueCells: {}, numbers: {} };
    limit = limit || words.length;
    // Up to 16 attempts, but never much past ~150ms in all -- a 40-word grid
    // from a big pool still answers New puzzle at once on a phone.
    var ATTEMPTS = 16, BUDGET_MS = 150, started = Date.now();
    var best = null;
    for (var a = 0; a < ATTEMPTS && (a < 2 || Date.now() - started < BUDGET_MS); a++) {
      var attempt = buildGridOnce(words, arroword, limit);
      if (!best || attempt.placements.length > best.placements.length ||
        (attempt.placements.length === best.placements.length && density(attempt) > density(best))) {
        best = attempt;
      }
    }
    return best;
  }
  function density(p) { return Object.keys(p.grid).length / (p.rows * p.cols); }

  function buildGridOnce(words, arroword, limit) {
    // Shuffled, with the longest of the first `limit` moved to the front as
    // the backbone -- the rest stay in random order, so a big pool doesn't
    // always yield the same handful of long words.
    var list = weightedOrder(words);
    var head = list.slice(0, limit), longest = 0;
    head.forEach(function (w, i) { if (w.answer.length > head[longest].answer.length) longest = i; });
    list.unshift(list.splice(longest, 1)[0]);
    var grid = {}, clueCells = {}, placements = [];
    // Which directions already run through each square: a word may only
    // share a square with a word going the other way, never lie along one
    // (さん inside さんびゃく would give two clues one start square).
    var dirsAt = {};
    function key(r, c) { return r + "," + c; }

    // Returns the number of crossing letters (>=1) if `answer` fits at
    // (row, col) in `dir`, or -1 if it doesn't.
    function fits(answer, row, col, dir) {
      var dr = dir === "down" ? 1 : 0, dc = dir === "across" ? 1 : 0;
      var len = answer.length;
      var beforeKey = key(row - dr, col - dc), afterKey = key(row + dr * len, col + dc * len);
      if (grid[beforeKey] !== undefined || clueCells[beforeKey]) return -1;
      if (grid[afterKey] !== undefined || clueCells[afterKey]) return -1;
      var crosses = 0;
      for (var i = 0; i < len; i++) {
        var r = row + dr * i, c = col + dc * i, k = key(r, c);
        if (clueCells[k]) return -1;
        var existing = grid[k];
        if (existing !== undefined) {
          if (existing !== answer[i] || dirsAt[k][dir]) return -1;
          crosses++;
        } else if (grid[key(r + dc, c + dr)] !== undefined || grid[key(r - dc, c - dr)] !== undefined) {
          return -1; // would run flush alongside another word with no crossing
        }
      }
      return crosses;
    }

    function place(word, row, col, dir) {
      var dr = dir === "down" ? 1 : 0, dc = dir === "across" ? 1 : 0;
      for (var i = 0; i < word.answer.length; i++) {
        var k = key(row + dr * i, col + dc * i);
        grid[k] = word.answer[i];
        (dirsAt[k] = dirsAt[k] || {})[dir] = true;
      }
      if (arroword) clueCells[key(row - dr, col - dc)] = { dir: dir, clue: word.clue };
      placements.push({ id: word.id, clue: word.clue, answer: word.answer, row: row, col: col, dir: dir });
    }

    // The bounding box so far -- every placement is scored against it, so
    // the grid grows as a compact block instead of sprawling in one
    // direction and leaving most of its squares empty.
    var box = { r0: 0, r1: 0, c0: 0, c1: 0 };
    function grow(answer, row, col, dir) {
      var r1 = dir === "down" ? row + answer.length - 1 : row, c1 = dir === "across" ? col + answer.length - 1 : col;
      if (arroword) { if (dir === "down") row--; else col--; }
      return { r0: Math.min(box.r0, row), r1: Math.max(box.r1, r1), c0: Math.min(box.c0, col), c1: Math.max(box.c1, c1) };
    }

    place(list[0], 0, 0, "across");
    box = grow(list[0].answer, 0, 0, "across");

    // Grow one word at a time: of the words not yet on the grid (a sample
    // of them, from a big pool), place whichever has the best legal spot --
    // one that crosses the most letters and grows the box the least,
    // leaning towards a slightly wide rectangle (it sits beside or above its
    // clues, on screen and on paper). Every word must cross the grid, so it
    // stays one connected piece; stop when nothing left can.
    var byLetter = {};
    function indexCells(answer, row, col, dir) {
      for (var i = 0; i < answer.length; i++) {
        var r = dir === "down" ? row + i : row, c = dir === "across" ? col + i : col;
        (byLetter[answer[i]] = byLetter[answer[i]] || []).push([r, c]);
      }
    }
    indexCells(list[0].answer, 0, 0, "across");
    function bestSpot(word) {
      var best = null, seen = {};
      var h = box.r1 - box.r0 + 1, w = box.c1 - box.c0 + 1;
      for (var i = 0; i < word.answer.length; i++) {
        var hits = byLetter[word.answer[i]] || [];
        for (var g = 0; g < hits.length; g++) {
          var gr = hits[g][0], gc = hits[g][1];
          var candidates = [["across", gr, gc - i], ["down", gr - i, gc]];
          for (var ci = 0; ci < candidates.length; ci++) {
            var cand = candidates[ci], ck = cand.join();
            if (seen[ck]) continue;
            seen[ck] = true;
            var crosses = fits(word.answer, cand[1], cand[2], cand[0]);
            if (crosses <= 0) continue;
            var nb = grow(word.answer, cand[1], cand[2], cand[0]);
            var nh = nb.r1 - nb.r0 + 1, nw = nb.c1 - nb.c0 + 1;
            var score = crosses * 4 - ((nh + nw) - (h + w)) * 2 - Math.abs(nw - nh * 1.25) * 0.5 + Math.random() * 0.5;
            if (!best || score > best.score) best = { row: cand[1], col: cand[2], dir: cand[0], score: score, box: nb };
          }
        }
      }
      return best;
    }
    var remaining = list.slice(1);
    var SAMPLE = 12;
    while (remaining.length && placements.length < limit) {
      var pick = null, pickIdx = -1;
      for (var wi = 0; wi < remaining.length && wi < SAMPLE; wi++) {
        var spot = bestSpot(remaining[wi]);
        if (spot && (!pick || spot.score > pick.score)) { pick = spot; pickIdx = wi; }
      }
      if (!pick) {
        // Nothing in the sample fits -- drop it and try the next batch.
        if (remaining.length <= SAMPLE) break;
        remaining = remaining.slice(SAMPLE);
        continue;
      }
      var word = remaining.splice(pickIdx, 1)[0];
      place(word, pick.row, pick.col, pick.dir);
      indexCells(word.answer, pick.row, pick.col, pick.dir);
      box = pick.box;
    }

    var keys = Object.keys(grid).concat(Object.keys(clueCells));
    var rs = keys.map(function (k) { return +k.split(",")[0]; });
    var cs = keys.map(function (k) { return +k.split(",")[1]; });
    var minR = Math.min.apply(null, rs), minC = Math.min.apply(null, cs);
    var maxR = Math.max.apply(null, rs), maxC = Math.max.apply(null, cs);
    var normGrid = {}, normClue = {};
    Object.keys(grid).forEach(function (k) {
      var p = k.split(","); normGrid[(+p[0] - minR) + "," + (+p[1] - minC)] = grid[k];
    });
    Object.keys(clueCells).forEach(function (k) {
      var p = k.split(","); normClue[(+p[0] - minR) + "," + (+p[1] - minC)] = clueCells[k];
    });
    placements.forEach(function (p) { p.row -= minR; p.col -= minC; });
    // A clue cell knows its own word's start cell (post-normalisation), so
    // tapping it can jump straight to that word's first input.
    placements.forEach(function (p) {
      var dr = p.dir === "down" ? 1 : 0, dc = p.dir === "across" ? 1 : 0;
      var ck = normClue[(p.row - dr) + "," + (p.col - dc)];
      if (ck) ck.start = p.row + "," + p.col;
    });

    // Numbering, row-major over each word's own start cell -- shared when an
    // across and a down word both start on the same square.
    var numbers = {}, next = 1;
    placements.slice().sort(function (a, b) { return a.row - b.row || a.col - b.col; }).forEach(function (p) {
      var k = p.row + "," + p.col;
      if (!numbers[k]) numbers[k] = next++;
    });
    placements.forEach(function (p) { p.number = numbers[p.row + "," + p.col]; });

    return { placements: placements, grid: normGrid, clueCells: normClue, numbers: numbers, rows: maxR - minR + 1, cols: maxC - minC + 1 };
  }

  // Every cell key ("r,c") a normalised placement occupies, in order.
  function cellsForPlacement(pl) {
    var dr = pl.dir === "down" ? 1 : 0, dc = pl.dir === "across" ? 1 : 0, out = [];
    for (var i = 0; i < pl.answer.length; i++) out.push((pl.row + dr * i) + "," + (pl.col + dc * i));
    return out;
  }

  // -----------------------------------------------------------------------
  // Word search -- the third style. Same word pool and scripts, but the
  // answers hide in a square block of letters instead of crossing on an
  // open grid. An easy word search teaches nothing, so every choice here
  // leans hard: the list gives only the English clue (I have to know the
  // reading to look for it), words run in all eight directions -- backwards
  // and diagonally too -- each word prefers the spot where it shares the
  // most letters with words already down (a dense tangle, not ten tidy
  // lines), and the leftover squares are filled from the answers' own
  // letters, so no stray alphabet makes the real words stand out.
  // -----------------------------------------------------------------------
  var WS_DIRS = [[0, 1], [1, 0], [1, 1], [-1, 1], [0, -1], [-1, 0], [-1, -1], [1, -1]];
  function buildWordSearch(words, limit) {
    if (!words.length) return { placements: [], rows: 0, cols: 0, letters: [] };
    limit = limit || words.length;
    var target = Math.min(limit, words.length);
    // Sized so an average pick of answers would all but fill the square --
    // overlaps free a little room back, the filler takes the rest. Grown a
    // square at a time only if even the best attempt couldn't fit every word.
    var avg = words.reduce(function (n, w) { return n + Array.from(w.answer).length; }, 0) / words.length;
    var longest = words.reduce(function (n, w) { return Math.max(n, Array.from(w.answer).length); }, 0);
    var side = Math.max(Math.min(longest, 8), Math.ceil(Math.sqrt(target * avg / 0.95)));
    var best = null;
    for (var grow = 0; grow < 4; grow++, side++) {
      for (var a = 0; a < 8; a++) {
        var attempt = buildWordSearchOnce(words, target, side);
        if (!best || attempt.placements.length > best.placements.length ||
          (attempt.placements.length === best.placements.length && attempt.overlaps > best.overlaps)) best = attempt;
      }
      if (best.placements.length >= target) break;
    }
    return best;
  }
  function buildWordSearchOnce(words, target, side) {
    var cells = [], placements = [], overlaps = 0;
    for (var r = 0; r < side; r++) cells.push(new Array(side).fill(null));
    function spotScore(answer, row, col, d) {
      var shared = 0;
      for (var i = 0; i < answer.length; i++) {
        var rr = row + d[0] * i, cc = col + d[1] * i;
        if (rr < 0 || cc < 0 || rr >= side || cc >= side) return -1;
        var have = cells[rr][cc];
        if (have !== null && have !== answer[i]) return -1;
        if (have !== null) shared++;
      }
      // A word lying wholly on letters already down isn't hidden anywhere of its own.
      return shared === answer.length ? -1 : shared;
    }
    weightedOrder(words).some(function (w) {
      if (placements.length >= target) return true;
      var answer = Array.from(w.answer), bestSpot = null, bestScore = -1;
      for (var r = 0; r < side; r++) {
        for (var c = 0; c < side; c++) {
          for (var k = 0; k < WS_DIRS.length; k++) {
            var shared = spotScore(answer, r, c, WS_DIRS[k]);
            if (shared < 0) continue;
            // Shared letters count most; a slant or backwards run gets a
            // nudge over plain across/down; the random share keeps equally
            // good spots from always landing in the same corner.
            var hard = k >= 2 ? 0.6 : 0;
            var score = shared * 2 + hard + Math.random() * 1.2;
            if (score > bestScore) { bestScore = score; bestSpot = { row: r, col: c, d: WS_DIRS[k], shared: shared }; }
          }
        }
      }
      if (!bestSpot) return false;
      answer.forEach(function (ch, i) { cells[bestSpot.row + bestSpot.d[0] * i][bestSpot.col + bestSpot.d[1] * i] = ch; });
      overlaps += bestSpot.shared;
      placements.push({ id: w.id, clue: w.clue, answer: w.answer, row: bestSpot.row, col: bestSpot.col, dr: bestSpot.d[0], dc: bestSpot.d[1], length: answer.length });
      return false;
    });
    var pool = [];
    placements.forEach(function (p) { pool.push.apply(pool, Array.from(p.answer)); });
    for (var fr = 0; fr < side; fr++) {
      for (var fc = 0; fc < side; fc++) {
        if (cells[fr][fc] === null) cells[fr][fc] = pool[Math.floor(Math.random() * pool.length)] || "";
      }
    }
    // A–Z by the word itself: "(Japanese) pear" files under p.
    function az(clue) { return clue.replace(/\([^)]*\)/g, "").trim(); }
    placements.sort(function (a, b) { return az(a.clue).localeCompare(az(b.clue)); });
    return { placements: placements, rows: side, cols: side, letters: cells, overlaps: overlaps };
  }

  // Furigana over a word search's kanji, one reading a square (the grid
  // can't share one across squares, as the tables do). A compound's reading
  // is mostly stored whole (紅茶 こうちゃ), so it's split by the readings its
  // kanji have on their own elsewhere in raume (紅 こう, 茶 ちゃ), allowing
  // for rendaku (か → が) and a small っ. A kanji with no reading of its own
  // takes the piece that has an on-reading's shape (医者: い, しゃ), as does
  // a known one none of whose readings fit (銀行: こう), but only a piece of
  // two kana or more -- and the split must be the only one. The readings
  // learnt that way feed the next round, until nothing changes. A word read
  // as a whole (今日 きょう, 大人 おとな) or that won't split leaves its
  // squares bare; a spare square's kanji takes the reading it has in a
  // hidden word, so it never gives a word away.
  var READ_WHOLE = ["今日", "昨日", "明日", "一昨日", "明後日", "今朝", "今年", "一昨年", "大人", "一人", "二人", "時計", "眼鏡", "果物",
    "上手", "下手", "土産", "八百屋", "二十歳", "一日", "二日", "三日", "四日", "五日", "六日", "七日", "八日", "九日", "十日", "二十日", "七夕",
    // and one the rule splits wrong: 植木 is 植(うえ)木(き), not う|えき.
    "植木鉢"];
  var VOICED = { か: "が", き: "ぎ", く: "ぐ", け: "げ", こ: "ご", さ: "ざ", し: "じ", す: "ず", せ: "ぜ", そ: "ぞ", た: "だ", ち: "ぢ", つ: "づ", て: "で", と: "ど", は: "ば", ひ: "び", ふ: "ぶ", へ: "べ", ほ: "ぼ" };
  var HALF_VOICED = { は: "ぱ", ひ: "ぴ", ふ: "ぷ", へ: "ぺ", ほ: "ぽ" };
  var ON_SHAPE = /^[^ぁぃぅぇぉゃゅょっんー][ゃゅょ]?[んういくきつちっー]?$/;
  var kanjiReadings = null;
  function splitWith(known, kanji, reading) {
    var chars = Array.from(kanji), found = {}, count = 0;
    function forms(r, i) {
      var out = [r], h = r.charAt(0);
      if (i > 0 && VOICED[h]) out.push(VOICED[h] + r.slice(1));
      if (i > 0 && HALF_VOICED[h]) out.push(HALF_VOICED[h] + r.slice(1));
      if (i < chars.length - 1) out.slice().forEach(function (v) { if (v.length > 1 && /[つくちき]$/.test(v)) out.push(v.slice(0, -1) + "っ"); });
      return out;
    }
    function go(i, rest, acc) {
      if (count > 1) return;
      if (i === chars.length) { if (!rest && !found[acc.join("|")]) { found[acc.join("|")] = acc; count++; } return; }
      var own = Object.keys(known[chars[i]] || {}), hit = false;
      own.forEach(function (o) {
        forms(o, i).forEach(function (v) { if (rest.indexOf(v) === 0) { hit = true; go(i + 1, rest.slice(v.length), acc.concat(v)); } });
      });
      if (hit) return;
      for (var len = own.length ? 2 : 1; len <= Math.min(4, rest.length); len++) {
        if (ON_SHAPE.test(rest.slice(0, len))) go(i + 1, rest.slice(len), acc.concat(rest.slice(0, len)));
      }
    }
    go(0, reading, []);
    return count === 1 ? found[Object.keys(found)[0]] : null;
  }
  function knownReadings() {
    if (kanjiReadings) return kanjiReadings;
    var known = {}, groups = [];
    function add(k, r) { (known[k] = known[k] || {})[r] = true; }
    // A Kanji table's row stores its headword word as the reading (長
    // ながい, 見 みる) -- the word, not what the kanji reads -- so it's skipped.
    (window.RaumeStudy.data.vocabularyTables || []).forEach(function (t) {
      (t.rows || []).forEach(function (r) {
        if (r.type === "kanji") return;
        [r.jp].concat((r.forms || []).map(function (f) { return f.jp; })).forEach(function (segs) {
          (segs || []).forEach(function (g) {
            if (!g.kanji || !g.reading) return;
            if (Array.from(g.kanji).length === 1) add(g.kanji, g.reading);
            else if (READ_WHOLE.indexOf(g.kanji) === -1) groups.push(g);
          });
        });
      });
    });
    for (var round = 0, changed = true; changed && round < 6; round++) {
      changed = false;
      groups.forEach(function (g) {
        var parts = splitWith(known, g.kanji, g.reading);
        if (parts) Array.from(g.kanji).forEach(function (k, i) { if (!(known[k] && known[k][parts[i]])) { add(k, parts[i]); changed = true; } });
      });
    }
    kanjiReadings = known;
    return known;
  }
  function splitReading(kanji, reading) {
    return READ_WHOLE.indexOf(kanji) === -1 ? splitWith(knownReadings(), kanji, reading) : null;
  }
  // Each character's reading in a word's written form (null for kana), from
  // its row -- only while the row still spells it (an edited word has none).
  function charReadings(id, answer) {
    var row = rawRow(id), segs = row && (row.jp || (row.forms && row.forms[0] && row.forms[0].jp));
    var n = Array.from(answer).length, out = new Array(n).fill(null), plain = "";
    if (!Array.isArray(segs)) return out;
    segs.forEach(function (g, i) {
      var text = g.kanji || g.p || g.text || "";
      if (i === 0) text = text.replace(/^〜/, "");
      var at = Array.from(plain).length, parts = g.kanji && g.reading ? (Array.from(g.kanji).length === 1 ? [g.reading] : splitReading(g.kanji, g.reading)) : null;
      if (parts) parts.forEach(function (r, k) { if (at + k < n) out[at + k] = r; });
      plain += text;
    });
    return plain === answer ? out : new Array(n).fill(null);
  }
  function wordSearchReadings(p) {
    var at = {}, inWord = {}, byKanji = {};
    p.placements.forEach(function (pl) {
      var rs = charReadings(pl.id, pl.answer);
      Array.from(pl.answer).forEach(function (ch, i) {
        var key = (pl.row + pl.dr * i) + ":" + (pl.col + pl.dc * i);
        inWord[key] = true;
        if (!rs[i]) return;
        if (!at[key]) at[key] = rs[i];
        if (!byKanji[ch]) byKanji[ch] = rs[i];
      });
    });
    return function (r, c, ch) { var key = r + ":" + c; return inWord[key] ? at[key] || null : byKanji[ch] || null; };
  }

  // Letters are plain text in rows, not inputs -- nothing is typed here. The
  // found-word capsules are lines in one SVG under the letters, drawn in
  // cell units (viewBox = the grid), so they need no inline style at all.
  function wordSearchGridHtml(p, romajiMode, furigana) {
    var readingAt = furigana && !romajiMode ? wordSearchReadings(p) : null;
    var rows = p.letters.map(function (row, r) {
      return '<div class="fc-ws-row" role="row">' + row.map(function (ch, c) {
        var rt = readingAt && readingAt(r, c, ch);
        return '<span class="fc-ws-cell" role="gridcell" tabindex="' + (r === 0 && c === 0 ? "0" : "-1") + '" data-r="' + r + '" data-c="' + c + '">' +
          esc(ch) + (rt ? '<span class="fc-ws-rt furigana' + (rt.length > 2 ? " fc-ws-rt-" + Math.min(rt.length, 4) : "") + '" aria-hidden="true">' + esc(rt) + "</span>" : "") + "</span>";
      }).join("") + "</div>";
    }).join("");
    // Past ten columns the letters step down a size, so a big grid still
    // reads as letters rather than a solid block.
    return '<div class="fc-ws-grid' + (romajiMode ? " fc-ws-romaji" : "") + (p.cols > 10 ? " fc-ws-dense" : "") + (readingAt ? " fc-ws-furigana" : "") + '" role="grid" aria-label="Word search"' + (romajiMode ? "" : ' lang="ja"') + ">" +
      '<svg class="fc-ws-marks" viewBox="0 0 ' + p.cols + " " + p.rows + '" preserveAspectRatio="none" aria-hidden="true"></svg>' +
      rows + "</div>";
  }
  var TICK_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5l3.2 3.2L14 5.8"/></svg>';
  function wordSearchListHtml(p, notes, write) {
    return '<div class="fc-xw-clues fc-ws-list"><div class="fc-xw-cluegroup"><h4 class="fc-xw-cluehead">Find the Japanese for</h4><ol class="fc-xw-cluerows">' +
      p.placements.map(function (pl, i) {
        // A word found in kanji shows how it's read, furigana over it.
        // iOS list row: the English leading, then (Write the Japanese first)
        // a field for the word I'm hunting for (kana or romaji, typed before
        // I look); once found, the Japanese takes the field's place, a
        // checkmark after it.
        return '<li data-i="' + i + '"><span class="fc-ws-clue">' + enHtml(pl.clue) + "</span>" +
          (write ? '<input type="text" class="fc-ws-note" data-i="' + i + '" value="' + esc(notes[i] || "") + '"' +
            ' aria-label="My guess for ' + esc(pl.clue) + '" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" enterkeyhint="done">' : "") +
          '<span class="fc-ws-answer"' + (/^[a-z]/.test(pl.answer) ? "" : ' lang="ja"') + " hidden>" + jpShownHtml(pl.id, pl.answer) + "</span>" +
          '<span class="fc-ws-tick">' + TICK_ICON + "</span></li>";
      }).join("") + "</ol></div></div>";
  }

  // Marking a word: drag from its first letter to its last, or tap the two
  // ends one after the other (Enter / Space on a focused letter does the
  // same, arrow keys move). The line snaps to the nearest of the eight
  // directions while dragging; a line that spells an unfound answer, either
  // way round, marks it found. Matched on the letters, not on where the
  // builder put the word -- if the filler happens to spell an answer again
  // elsewhere, finding that copy counts too.
  function wireWordSearch(gridEl, listEl, countEl, p, onAllFound) {
    var SVGNS = "http://www.w3.org/2000/svg";
    var svg = gridEl.querySelector(".fc-ws-marks");
    var found = p.placements.map(function () { return false; });
    var anchor = null, dragStart = null, dragEnd = null, moved = false, dragLine = null;

    function cellEl(r, c) { return gridEl.querySelector('.fc-ws-cell[data-r="' + r + '"][data-c="' + c + '"]'); }
    function pos(el) { return [+el.dataset.r, +el.dataset.c]; }
    function makeLine(cls, a, b) {
      var line = document.createElementNS(SVGNS, "line");
      line.setAttribute("class", cls);
      line.setAttribute("stroke-width", "0.74");
      line.setAttribute("stroke-linecap", "round");
      setLine(line, a, b);
      svg.appendChild(line);
      return line;
    }
    function setLine(line, a, b) {
      line.setAttribute("x1", a[1] + 0.5); line.setAttribute("y1", a[0] + 0.5);
      line.setAttribute("x2", b[1] + 0.5); line.setAttribute("y2", b[0] + 0.5);
    }
    // The end of a straight line from `a` toward `b`: the nearest of the
    // eight directions, as far as the pointer reaches, clipped to the grid.
    function snap(a, b) {
      var dr = b[0] - a[0], dc = b[1] - a[1];
      if (!dr && !dc) return a;
      var oct = ((Math.round(Math.atan2(dr, dc) / (Math.PI / 4)) % 8) + 8) % 8;
      var d = [[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]][oct];
      var n = d[0] && d[1] ? Math.max(Math.abs(dr), Math.abs(dc)) : Math.abs(d[0] ? dr : dc);
      while (n > 0) {
        var r = a[0] + d[0] * n, c = a[1] + d[1] * n;
        if (r >= 0 && c >= 0 && r < p.rows && c < p.cols) return [r, c];
        n--;
      }
      return a;
    }
    function spell(a, b) {
      var n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
      var sr = Math.sign(b[0] - a[0]), sc = Math.sign(b[1] - a[1]), out = "";
      for (var i = 0; i <= n; i++) out += p.letters[a[0] + sr * i][a[1] + sc * i];
      return out;
    }
    function updateCount() {
      var n = found.filter(Boolean).length;
      // "3 / 15", like Listening's counter -- short enough to sit where
      // Check does on a phone; the words are for a screen reader.
      countEl.textContent = n + " / " + found.length;
      countEl.setAttribute("aria-label", n === found.length ? "All " + n + " words found" : n + " of " + found.length + " words found");
      countEl.classList.toggle("fc-ws-count-done", n === found.length);
      if (n === found.length && onAllFound) onAllFound();
    }
    function markFound(i, a, b) {
      found[i] = true;
      makeLine("fc-ws-found", a, b);
      var li = listEl.querySelector('li[data-i="' + i + '"]');
      li.classList.add("fc-ws-done");
      li.querySelector(".fc-ws-answer").hidden = false;
      updateCount();
    }
    function placementEnds(pl) { return [[pl.row, pl.col], [pl.row + pl.dr * (pl.length - 1), pl.col + pl.dc * (pl.length - 1)]]; }
    function tryLine(a, b) {
      if (a[0] === b[0] && a[1] === b[1]) return false;
      var text = spell(a, b), back = Array.from(text).reverse().join("");
      var i = p.placements.findIndex(function (pl, j) { return !found[j] && (pl.answer === text || pl.answer === back); });
      if (i === -1) return false;
      markFound(i, a, b);
      return true;
    }
    function setAnchor(a) {
      gridEl.querySelectorAll(".fc-ws-anchor").forEach(function (el) { el.classList.remove("fc-ws-anchor"); });
      anchor = a;
      if (a) cellEl(a[0], a[1]).classList.add("fc-ws-anchor");
    }
    function clearDrag() {
      if (dragLine) dragLine.remove();
      dragLine = null; dragStart = dragEnd = null; moved = false;
    }
    // One tap (or Enter): the first sets the start, the second -- anywhere
    // on a straight line from it -- tries that word; the same letter again
    // lets go of the start.
    function tap(at) {
      if (!anchor) { setAnchor(at); return; }
      var from = anchor;
      setAnchor(null);
      if (from[0] === at[0] && from[1] === at[1]) return;
      var end = snap(from, at);
      if (!tryLine(from, end)) flashMiss();
    }
    function flashMiss() {
      gridEl.classList.remove("fc-ws-miss");
      void gridEl.offsetWidth;
      gridEl.classList.add("fc-ws-miss");
    }

    gridEl.addEventListener("pointerdown", function (e) {
      var cell = e.target.closest(".fc-ws-cell");
      if (!cell || e.button > 0) return;
      e.preventDefault();
      cell.focus({ preventScroll: true });
      dragStart = dragEnd = pos(cell);
      moved = false;
      try { gridEl.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events have no capturable pointer */ }
    });
    gridEl.addEventListener("pointermove", function (e) {
      if (!dragStart || !document.elementFromPoint) return;
      var under = document.elementFromPoint(e.clientX, e.clientY);
      var cell = under && under.closest && under.closest(".fc-ws-cell");
      if (!cell || !gridEl.contains(cell)) return;
      var end = snap(dragStart, pos(cell));
      if (end[0] === dragStart[0] && end[1] === dragStart[1] && !moved) return;
      moved = true;
      setAnchor(null);
      dragEnd = end;
      if (!dragLine) dragLine = makeLine("fc-ws-drag", dragStart, dragEnd);
      else setLine(dragLine, dragStart, dragEnd);
    });
    gridEl.addEventListener("pointerup", function () {
      if (!dragStart) return;
      var a = dragStart, b = dragEnd, wasDrag = moved;
      clearDrag();
      if (wasDrag) { if (!tryLine(a, b)) flashMiss(); }
      else tap(a);
    });
    gridEl.addEventListener("pointercancel", clearDrag);
    gridEl.addEventListener("keydown", function (e) {
      var cell = e.target.closest(".fc-ws-cell");
      if (!cell) return;
      var at = pos(cell), move = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
      if (move) {
        var next = cellEl(at[0] + move[0], at[1] + move[1]);
        if (next) { e.preventDefault(); cell.tabIndex = -1; next.tabIndex = 0; next.focus(); }
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        tap(at);
      } else if (e.key === "Escape") setAnchor(null);
    });
    gridEl.addEventListener("focusin", function (e) {
      var cell = e.target.closest(".fc-ws-cell");
      if (!cell) return;
      gridEl.querySelectorAll('.fc-ws-cell[tabindex="0"]').forEach(function (el) { if (el !== cell) el.tabIndex = -1; });
      cell.tabIndex = 0;
    });

    updateCount();
    return {
      // Returns the word it revealed (or null when all are found).
      revealOne: function () {
        var i = found.indexOf(false);
        if (i === -1) return null;
        var ends = placementEnds(p.placements[i]);
        markFound(i, ends[0], ends[1]);
        return p.placements[i];
      },
      revealAll: function () {
        found.forEach(function (f, i) { if (!f) { var ends = placementEnds(p.placements[i]); markFound(i, ends[0], ends[1]); } });
      },
      reset: function () {
        found = found.map(function () { return false; });
        svg.querySelectorAll(".fc-ws-found").forEach(function (l) { l.remove(); });
        listEl.querySelectorAll("li").forEach(function (li) { li.classList.remove("fc-ws-done"); li.querySelector(".fc-ws-answer").hidden = true; });
        setAnchor(null);
        updateCount();
      }
    };
  }

  // -----------------------------------------------------------------------
  // Match -- a timed pairs game. The words split into even rounds of at
  // most MATCH_ROUND pairs (10 -> 5+5, 15 -> 5+5+5), so a round fits a
  // phone without scrolling; each round lays the readings out in one column
  // and the English in the other, each shuffled on its own. Tap a tile and
  // then its partner, from either side: a right pair clears (its tiles keep
  // their place, so nothing under my finger moves), a wrong one costs a
  // second. The clock starts on the first tap, not on render. The best time
  // per word set (source + script + pair count) comes from the game log --
  // practice only, never an FSRS review.
  // -----------------------------------------------------------------------
  var MATCH_ROUND = 6;
  var MATCH_PENALTY_MS = 1000;
  function matchRounds(n) {
    var count = Math.ceil(n / MATCH_ROUND), sizes = [];
    for (var i = 0; i < count; i++) sizes.push(Math.floor(n / count) + (i < n % count ? 1 : 0));
    return sizes;
  }
  // A clue's meanings, to tell two words apart: "easy, simple" and "easy"
  // (かんたん, やさしい) share one, so neither can stand beside the other as
  // a choice. A note stays part of its meaning -- "that (near you, before
  // a noun)" is not "that, that one (near you)" -- and "1,000" has no space
  // after its comma, so it stays whole.
  function meaningSet(clue) {
    var out = {};
    String(clue).toLowerCase().split(/,\s+(?![^(]*\))/).forEach(function (m) {
      m = m.replace(/^to\s+/, "").trim();
      if (m) out[m] = true;
    });
    return out;
  }
  function meaningsOverlap(a, b) {
    var A = meaningSet(a), B = meaningSet(b);
    return Object.keys(A).some(function (k) { return B[k]; });
  }
  // Two words that share a meaning never sit in the same round: with both
  // on the board, either Japanese fits either English.
  function buildMatch(words, limit) {
    var picked = weightedOrder(words).slice(0, limit);
    var sizes = matchRounds(picked.length), rounds = sizes.map(function () { return []; });
    function clashes(r, w, skip) { return r.some(function (o) { return o !== skip && meaningsOverlap(o.clue, w.clue); }); }
    picked.forEach(function (w) {
      function open(r, i) { return r.length < sizes[i]; }
      var at = rounds.findIndex(function (r, i) { return open(r, i) && !clashes(r, w); });
      if (at !== -1) { rounds[at].push(w); return; }
      // The last open seat is beside its twin: trade places with a word in
      // another round that sits fine in the open one.
      var free = rounds.findIndex(open);
      var swapped = rounds.some(function (r, j) {
        if (j === free) return false;
        return r.some(function (o, k) {
          if (clashes(r, w, o) || clashes(rounds[free], o)) return false;
          r[k] = w; rounds[free].push(o);
          return true;
        });
      });
      if (!swapped) rounds[free].push(w);
    });
    return { placements: picked, rounds: rounds };
  }
  function formatClock(ms) {
    var tenths = Math.floor(ms / 100), s = Math.floor(tenths / 10);
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0") + "." + (tenths % 10);
  }
  // A game's setup -- source, script and word count -- so a best or a
  // history only ever compares like with like.
  function setupKey(n, script) {
    var src = state.source === "table" ? "tables:" + state.tables.map(String).sort().join(",") : state.source;
    return src + "|" + (script || playScript()) + "|" + n;
  }
  function matchBestKey(p) { return setupKey(p.placements.length); }
  // The fastest whole game logged on these words (a game ended early never
  // counts), or null. A puzzle's best is one solved without a hint.
  function bestTime(key, mode) {
    var runs = window.RaumeStudy.flashcards.puzzleRuns, best = null;
    (runs ? runs.live(mode || "match") : []).forEach(function (r) {
      if (r.setup === key && !r.ended && !r.help && (!mode || r.mode === mode) && (best === null || r.ms < best)) best = r.ms;
    });
    return best;
  }
  // Every finished Match / Listening game goes to the Dashboard's log. The
  // awards it earns wait in newAwards for its finish card (doneActionsHtml).
  var newAwards = [];
  function recordRun(run) {
    // A game finished or ended is no longer one to resume.
    if (run && isGame(run.mode)) writeSaved(run.mode, null);
    var runs = window.RaumeStudy.flashcards.puzzleRuns;
    if (!runs) return null;
    var logged = null;
    newAwards = window.RaumeStudy.flashcards.dashboard.awardsEarnedBy(function () { logged = runs.record(run); });
    return logged;
  }
  function ordinal(n) {
    var t = n % 100, u = n % 10;
    return n + (t >= 11 && t <= 13 ? "th" : u === 1 ? "st" : u === 2 ? "nd" : u === 3 ? "rd" : "th");
  }
  // Under a finished scored game: this game's accuracy
  // beside my average over every game of that style so far.
  function accuracyStatsHtml(mode, right, n, run) {
    var runs = window.RaumeStudy.flashcards.puzzleRuns;
    var all = runs ? runs.live(mode) : [];
    if (run && !all.some(function (r) { return r.id === run.id; })) all.push(run);
    var asked = 0, got = 0;
    all.forEach(function (r) { asked += r.n; got += r.right || 0; });
    return '<div class="fc-mt-stats"><div class="fc-mt-stat"><span class="fc-mt-stat-val">' + Math.round(right / n * 100) + '%</span><span class="fc-mt-stat-lbl">this game</span></div>' +
      (all.length > 1 ? '<div class="fc-mt-stat"><span class="fc-mt-stat-val">' + Math.round(got / asked * 100) + '%</span><span class="fc-mt-stat-lbl">over ' + all.length + " games</span></div>" : "") +
      "</div>";
  }
  // Pace medals, per pair: gold under 2s, silver under 3s, bronze under 4s
  // -- each tier's hue from the --tile family (amber / slate / clay).
  var PACE_TIERS = [["gold", "Gold", 2], ["silver", "Silver", 3], ["bronze", "Bronze", 4]];
  function paceTier(perPair) {
    var at = -1;
    PACE_TIERS.forEach(function (t, i) { if (at === -1 && perPair < t[2]) at = i; });
    if (at === -1) at = PACE_TIERS.length;
    var tier = PACE_TIERS[at], up = PACE_TIERS[at - 1];
    return { key: tier ? tier[0] : "none", name: tier ? tier[1] + " pace" : "",
      next: up ? up[1] + " is under " + up[2].toFixed(1) + "s a pair" : tier ? "The fastest tier" : "Bronze is under " + PACE_TIERS[2][2].toFixed(1) + "s a pair" };
  }
  // The finish card's middle: my pace per pair inside a ring that draws
  // closed in the tier's hue, the tier named under it.
  function paceRingHtml(perPair) {
    var t = paceTier(perPair);
    return '<div class="fc-mt-pace fc-mt-tier-' + t.key + '">' +
      '<div class="fc-mt-ring"><svg viewBox="0 0 120 120" width="120" height="120" aria-hidden="true">' +
      '<circle class="fc-mt-ring-track" cx="60" cy="60" r="50"/>' +
      '<circle class="fc-mt-ring-arc" cx="60" cy="60" r="50" pathLength="100" transform="rotate(-90 60 60)"/></svg>' +
      '<p class="fc-mt-ring-val"><span class="fc-mt-ring-num">' + perPair.toFixed(1) + 's</span><span class="fc-mt-ring-lbl">a pair</span></p></div>' +
      (t.name ? '<p class="fc-mt-tier-name">' + t.name + "</p>" : "") +
      '<p class="fc-mt-tier-next">' + t.next + "</p></div>";
  }
  // Under it: the last ten runs on these words as a sparkline that draws
  // itself (higher = faster), this run the dot, and where it ranks.
  function matchHistoryHtml(key, total, run) {
    var runs = window.RaumeStudy.flashcards.puzzleRuns;
    var same = runs ? runs.live("match").filter(function (r) { return r.setup === key && !r.ended; }) : [];
    if (run && !same.some(function (r) { return r.id === run.id; })) same.push(run);
    if (same.length < 2) return "";
    var rank = 1 + same.filter(function (r) { return r.ms < total; }).length;
    var last = same.slice(-10);
    var max = Math.max.apply(null, last.map(function (r) { return r.ms; }));
    var min = Math.min.apply(null, last.map(function (r) { return r.ms; }));
    var span = Math.max(1, max - min), w = 300, h = 40, step = w / (last.length - 1);
    var pts = last.map(function (r, i) { return [Math.round(i * step * 10) / 10, Math.round((5 + (r.ms - min) / span * (h - 10)) * 10) / 10]; });
    var end = pts[pts.length - 1];
    return '<div class="fc-mt-history"><p class="fc-mt-history-head"><span>Last ' + last.length + " games</span>" +
      "<span>My " + (rank === 1 ? "fastest" : ordinal(rank) + " fastest") + " of " + same.length + "</span></p>" +
      '<svg class="fc-mt-spark" viewBox="-6 0 312 40" role="img" aria-label="My last ' + last.length + ' times on these words">' +
      '<polyline pathLength="100" points="' + pts.map(function (q) { return q.join(","); }).join(" ") + '"/>' +
      '<circle cx="' + end[0] + '" cy="' + end[1] + '" r="4.5"/></svg></div>';
  }
  // The finish time counts up to itself (~700ms, easing out); the final
  // value is in the markup from the start, and reduced motion (or a page
  // that can't animate) just keeps it.
  function countUpClock(el, ms) {
    if (!el || !window.requestAnimationFrame || !window.matchMedia || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var t0 = null;
    function step(now) {
      if (!el.isConnected) return;
      if (t0 === null) t0 = now;
      var p = Math.min((now - t0) / 700, 1);
      el.textContent = formatClock(ms * (1 - Math.pow(1 - p, 3)));
      if (p < 1) window.requestAnimationFrame(step);
    }
    window.requestAnimationFrame(step);
  }
  // Answer feel, shared by the pick-one games (Listening and
  // Sentences' choices): the right tile washes teal from the middle out and
  // a ✓ draws itself in its corner -- with a small springy press if it was
  // my pick, or a teal ring if I picked another; a wrong pick washes
  // apricot with a shake and a ✕. Colours and marks come from the existing
  // fc-mt-right / fc-mt-wrong classes; this adds only the motion.
  var MARK_RIGHT = '<svg class="fc-fb-mark" viewBox="0 0 18 18" aria-hidden="true"><path pathLength="100" d="M4 9.5l3.2 3L14 5.5"/></svg>';
  var MARK_WRONG = '<svg class="fc-fb-mark" viewBox="0 0 18 18" aria-hidden="true"><path pathLength="100" d="M5.5 5.5l7 7M12.5 5.5l-7 7"/></svg>';
  function answerFeel(rightBtn, pickedBtn) {
    if (rightBtn) {
      rightBtn.classList.add("fc-fb", pickedBtn === rightBtn ? "fc-fb-press" : "fc-fb-ring");
      rightBtn.insertAdjacentHTML("beforeend", MARK_RIGHT);
    }
    if (pickedBtn && pickedBtn !== rightBtn) {
      pickedBtn.classList.add("fc-fb");
      pickedBtn.insertAdjacentHTML("beforeend", MARK_WRONG);
    }
  }
  // The question counter's number rolls up when it changes.
  function setCount(countEl, n, total) {
    var prev = countEl.querySelector(".fc-fb-num");
    var same = prev && prev.textContent === String(n);
    countEl.innerHTML = '<span class="fc-fb-num' + (prev && !same ? " fc-fb-roll" : "") + '">' + n + "</span> / " + total;
  }
  // Every game's progress line, under its toolbar beside the count (or
  // Match's clock): a segment a question -- a pair in Match, its rounds
  // set apart by a wider gap -- filling as I go, teal for one right first
  // time and apricot for a miss, the wrap-up bar's colours. The one place
  // a game shows how far along I am; the finish card lists each ✓ / ✕.
  var PROG_HTML = '<div class="fc-mt-prog" id="fcGameProg" role="progressbar" aria-label="Progress" aria-valuemin="0"></div>';
  function progressLine(rounds) {
    var at = 0, total = rounds.reduce(function (sum, n) { return sum + n; }, 0), marks = [];
    function el() { return document.getElementById("fcGameProg"); }
    return {
      // What's marked so far (true right, false missed), for a saved game;
      // replay() draws it back.
      list: function () { return marks.slice(); },
      replay: function (list) { var self = this; (list || []).forEach(function (m) { self.mark(m); }); },
      reset: function () {
        var box = el();
        at = 0; marks = [];
        if (!box) return;
        // Past 30 the gaps close, so a long game is still one bar.
        box.classList.toggle("fc-mt-prog-dense", total > 30);
        box.innerHTML = rounds.map(function (n) {
          var segs = "";
          for (var i = 0; i < n; i++) segs += '<i class="fc-mt-seg"></i>';
          return '<span class="fc-mt-prog-round">' + segs + "</span>";
        }).join("");
        box.setAttribute("aria-valuemax", total);
        box.setAttribute("aria-valuenow", 0);
      },
      mark: function (right) {
        var box = el(), seg = box && box.querySelectorAll(".fc-mt-seg")[at];
        marks.push(!!right);
        if (!seg) return;
        at++;
        seg.classList.add(right ? "fc-done-seg-right" : "fc-done-seg-missed");
        box.setAttribute("aria-valuenow", at);
      }
    };
  }
  // The words to go over again, under the result card as Word chain's
  // chain is: a list header (no colon) over an inset-grouped white card --
  // never rows crammed into the result card.
  function missedListHtml(title, rows) {
    return rows.length ? '<h3 class="help-head fc-wc-chain-head">' + esc(title) + '</h3><ul class="fc-ls-missed">' + rows.join("") + "</ul>" : "";
  }
  // A finished game's one action: Play again (New puzzle for a puzzle) with
  // new words. Stats is a push row in its own card right under the result,
  // as on the setup screen -- never a second button beside the action. Any
  // award the game just earned stands above it, shown this once.
  function doneActionsHtml(againId, label) {
    var earned = window.RaumeStudy.flashcards.dashboard.newAwardsHtml(newAwards);
    newAwards = [];
    return earned + '<div class="fc-mt-done-actions"><button type="button" class="fc-btn fc-btn-primary fc-btn-block" id="' + againId + '">' + (label || "Play again") + "</button></div>";
  }
  function bindDoneActions(againId) {
    var again = document.getElementById(againId);
    again.addEventListener("click", function () { generate(); rerender(); });
    again.closest(".fc-mt-done").insertAdjacentHTML("afterend", '<div class="help-card set-card fc-done-more">' +
      '<button type="button" class="set-row set-push" id="fcDoneStats"><span>Stats</span>' + ROW_CHEVRON + "</button></div>");
    document.getElementById("fcDoneStats").addEventListener("click", openStats);
  }
  function openStats() {
    var stats = window.RaumeStudy.flashcards.puzzleStats;
    if (stats) stats.open(state.kind, state.mode);
  }
  var matchTimer = null;
  function stopMatchTimer() { if (matchTimer) { clearInterval(matchTimer); matchTimer = null; } }

  // The split chip: at each round's end, how far ahead of (−) or behind (+)
  // my best run on these same words I was at that point -- a speedrun
  // split. Only once a best with splits exists; the clock itself never
  // jumps or grows.
  function bestSplits(key, rounds) {
    var runs = window.RaumeStudy.flashcards.puzzleRuns;
    var best = null;
    (runs ? runs.live("match") : []).forEach(function (r) {
      if (r.setup === key && !r.ended && r.splits && r.splits.length === rounds && (!best || r.ms < best.ms)) best = r;
    });
    return best ? best.splits : null;
  }
  // The pause card: the finish card's white panel, kept small -- the
  // toolbar already shows the count or clock -- so it's the word, one
  // quiet line, and Resume with Restart / End game beside it in one row.
  function pauseCardHtml(line) {
    return '<div class="fc-mt-done fc-mt-pause" role="dialog" aria-label="Paused">' +
      '<p class="fc-mt-pause-title">Paused</p>' +
      (line ? '<p class="fc-mt-done-meta">' + esc(line) + "</p>" : "") +
      '<div class="fc-mt-done-actions"><button type="button" class="fc-btn fc-btn-primary fc-btn-block" id="fcPauseResume">Resume</button>' +
      '<button type="button" class="fc-btn" id="fcPauseRestart">Restart</button>' +
      '<button type="button" class="fc-btn" id="fcPauseEnd">End game</button></div></div>';
  }
  // Pausing covers the board (no studying the tiles on a stopped clock)
  // and brings the card; Resume takes it away with the board as it was.
  // The toolbar's button, now play, resumes as well (pauseLabel).
  function showPauseCard(boardEl, line, handlers) {
    boardEl.classList.add("fc-mt-paused");
    boardEl.insertAdjacentHTML("beforeend", pauseCardHtml(line));
    pauseLabel(true);
    [["fcPauseResume", handlers.resume], ["fcPauseRestart", handlers.restart], ["fcPauseEnd", handlers.end]].forEach(function (b) {
      document.getElementById(b[0]).addEventListener("click", function () { pauseLabel(false); b[1](); });
    });
  }
  function pauseLabel(paused) {
    var pb = document.getElementById("fcMtPause");
    if (!pb) return;
    pb.setAttribute("aria-label", paused ? "Resume" : "Pause");
    if (paused) pb.disabled = false;
  }
  // A tap on the play glyph is Resume; the game's own pause handler never sees it.
  document.addEventListener("click", function (e) {
    var pb = e.target.closest && e.target.closest("#fcMtPause"), resume = pb && document.getElementById("fcPauseResume");
    if (!resume) return;
    e.stopImmediatePropagation();
    resume.click();
  }, true);
  function hidePauseCard(boardEl) {
    pauseLabel(false);
    boardEl.classList.remove("fc-mt-paused");
    var card = boardEl.querySelector(".fc-mt-pause");
    if (card) card.remove();
  }
  // Leaving the app mid-game (another tab, the home screen) pauses it, as
  // an iOS game does; `activeGame` is whichever game is on screen.
  var activeGame = null;
  document.addEventListener("visibilitychange", function () {
    if (document.hidden && activeGame && activeGame.pause) activeGame.pause();
    if (document.hidden) saveGame();
  });
  window.addEventListener("pagehide", function () { saveGame(); });
  // So does going to Vocabulary, Kanji or another page: Practice stays in
  // the page, hidden, and the clock would otherwise run on.
  new MutationObserver(function () {
    if (document.body.dataset.activePage !== "flashcards" && activeGame && activeGame.pause) { activeGame.pause(); saveGame(); }
  }).observe(document.body, { attributes: true, attributeFilter: ["data-active-page"] });

  // A game left part-way -- the app closed, another page, ‹ back to the
  // setup -- is kept on this device, one per game (never synced: it's a
  // moment, not a record): its settings, its words and how far I got, at
  // the last question (Match: the start of the round I was in). The setup
  // screen then offers Resume beside New game; finishing or ending it, or
  // starting a new one, lets it go.
  var SAVED_KEY = "raume-games-saved";
  function savedAll() {
    try { return JSON.parse(localStorage.getItem(SAVED_KEY)) || {}; } catch (e) { return {}; }
  }
  function savedGame(mode) {
    var g = savedAll()[mode];
    return g && g.v === 1 && g.puzzle && g.progress ? g : null;
  }
  // A kept game's progress, handed once to the game being drawn.
  function takeSaved() {
    var saved = state.savedProgress || null;
    state.savedProgress = null;
    return saved;
  }
  // A kept puzzle comes back from JSON as copies: what a game matches by
  // sameness (Listening's answer among its choices, Word chain's first
  // word in the dictionary) is linked up again.
  function relinkSaved(mode, p) {
    if (mode === "listening") p.questions.forEach(function (q) { q.word = q.choices.filter(function (c) { return c.id === q.word.id; })[0] || q.word; });
    if (mode === "wordchain" && p.start) p.start = chainDictionary().byId[p.start.id] || p.start;
    return p;
  }
  function resumeSaved() {
    var g = savedGame(state.mode);
    if (!g) return;
    SETUP_FIELDS.forEach(function (f) { if (f in g.settings) state[f] = g.settings[f]; });
    saveSetup();
    generate();
    state.puzzle = relinkSaved(state.mode, g.puzzle);
    state.savedProgress = g.progress;
    state.started = true;
    rerender();
  }
  function writeSaved(mode, entry) {
    var all = savedAll();
    if (entry) all[mode] = entry; else if (all[mode]) delete all[mode]; else return;
    try { localStorage.setItem(SAVED_KEY, JSON.stringify(all)); } catch (e) { /* full or blocked: nothing kept */ }
  }
  // The game on screen, as it stands; nothing answered yet (or done) clears
  // what was kept for it.
  function saveGame() {
    var g = activeGame;
    if (!g || !g.snapshot || !g.mode) return;
    var progress = g.snapshot();
    writeSaved(g.mode, progress ? { v: 1, at: Date.now(), settings: g.settings, puzzle: g.puzzle, progress: progress } : null);
  }
  // The api a game hands back, with what saving it needs.
  function gameApi(api, mode, p) {
    var settings = {};
    SETUP_FIELDS.forEach(function (f) { settings[f] = state[f]; });
    api.mode = mode; api.puzzle = p; api.settings = settings;
    activeGame = api;
    return api;
  }

  // Listening and Sentences share one frame around
  // their questions: a clock that leaves out the time on the pause card,
  // the pause card itself, End game (what I answered counts, logged as
  // ended, so never a best -- see Match's) and Restart. Each game hands it
  // what differs: o = { mode, total, unit ("word" / "sentence"), verb
  // ("answered" / "finished"), againId, setup(), at(), score(), answered(),
  // missedIds(), reset() -- clears the game's own state and draws its first
  // question }.
  function quizShell(boardEl, countEl, o) {
    var startedAt, pausedMs, pausedAt, waiting;
    var sh = { done: false, game: 0 };
    function pauseButton(on) { var pb = document.getElementById("fcMtPause"); if (pb) pb.disabled = !on; }
    // Time played: the pause card's time left out.
    function ms() { return (pausedAt || Date.now()) - startedAt - pausedMs; }
    // A step that comes due while paused (the next question after a right
    // answer) waits for Resume; one from a game since restarted is dropped.
    sh.when = function (thisGame, fn) {
      if (thisGame !== sh.game || !boardEl.isConnected) return;
      if (pausedAt !== null) waiting = fn; else fn();
    };
    sh.pause = function () {
      if (sh.done || pausedAt !== null || !boardEl.isConnected) return;
      pausedAt = Date.now();
      showPauseCard(boardEl, o.score() + " right so far", {
        resume: function () {
          pausedMs += Date.now() - pausedAt; pausedAt = null; hidePauseCard(boardEl);
          var fn = waiting; waiting = null;
          if (fn) fn();
        },
        restart: sh.restart,
        end: sh.endEarly
      });
    };
    sh.endEarly = function () {
      sh.done = true;
      pauseButton(false);
      var answered = o.answered(), score = o.score();
      function units(n) { return " " + o.unit + (n === 1 ? "" : "s"); }
      if (answered) recordRun({ mode: o.mode, n: answered, ms: ms(), right: score, setup: o.setup(), missed: o.missedIds(), ended: true });
      countEl.classList.add("fc-ws-count-done");
      boardEl.classList.remove("fc-mt-paused");
      boardEl.innerHTML = '<div class="fc-mt-done" role="status">' +
        '<p class="fc-mt-done-time">' + score + " / " + answered + "</p>" +
        '<p class="fc-mt-done-meta">Ended after ' + answered + " of " + o.total + units(2) + "</p>" +
        '<p class="fc-mt-done-note">' + (answered ? "The " + answered + units(answered) + " I " + o.verb + (answered === 1 ? " counts" : " count") + " in my stats."
          : "No " + o.unit + " " + o.verb + ", so nothing is counted.") + "</p>" +
        doneActionsHtml(o.againId) + "</div>";
      bindDoneActions(o.againId);
    };
    // The last question done: the game's time, for its finish card.
    sh.finish = function () {
      sh.done = true;
      pauseButton(false);
      countEl.classList.add("fc-ws-count-done");
      return ms();
    };
    // `saved`: a kept game's progress (o.snapshot()'s), its time banked.
    sh.restart = function (saved) {
      sh.game++;
      hidePauseCard(boardEl);
      startedAt = Date.now() - (saved && saved.ms || 0); pausedMs = 0; pausedAt = null; waiting = null; sh.done = false;
      pauseButton(true);
      countEl.classList.remove("fc-ws-count-done");
      o.reset(saved && saved.ms != null ? saved : null);
    };
    sh.api = function (p) {
      return gameApi({ restart: function () { sh.restart(); }, pause: sh.pause, snapshot: function () {
        var snap = sh.done ? null : o.snapshot();
        if (snap) snap.ms = ms();
        return snap;
      } }, o.mode, p);
    };
    return sh;
  }

  var REVIEW_RIGHT = '<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M4.5 9.5l3 2.8 6-6.6"/></svg>';
  var REVIEW_MISS = '<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M5.5 5.5l7 7M12.5 5.5l-7 7"/></svg>';
  // Under a round break or the finish card: that round's (or game's)
  // pairs as the missed-words card the other games use, every pair this
  // time -- the ones I missed first, an apricot ✕ on them, a teal ✓ on the
  // rest, the word and its meaning on one line each side.
  function matchReviewHtml(title, words, missedIds) {
    var miss = words.filter(function (w) { return missedIds[w.id]; });
    var rows = miss.concat(words.filter(function (w) { return !missedIds[w.id]; })).map(function (w) {
      var m = !!missedIds[w.id];
      return '<li class="fc-mt-rv' + (m ? " fc-mt-rv-miss" : "") + '"><span class="fc-mt-rv-mark" role="img" aria-label="' + (m ? "Missed" : "Right") + '">' +
        (m ? REVIEW_MISS : REVIEW_RIGHT) + '</span><span class="fc-ls-missed-word">' + spokenWordHtml(w) + '</span><span class="fc-ls-missed-en">' + enHtml(w.clue) + "</span></li>";
    });
    return '<h3 class="help-head fc-wc-chain-head">' + esc(title) + '</h3><ul class="fc-ls-missed fc-mt-review">' + rows.join("") + "</ul>";
  }
  // A right pair's join: a beat for the ✓ to draw, then 240ms (under the
  // ~250ms a clock tap can spare) to meet halfway and fade.
  var MATCH_JOIN_DELAY = 160, MATCH_JOIN_MS = 400;
  function joinPair(pair) {
    var a = pair[0].getBoundingClientRect(), b = pair[1].getBoundingClientRect();
    var dx = (b.left + b.width / 2 - a.left - a.width / 2) / 2, dy = (b.top + b.height / 2 - a.top - a.height / 2) / 2;
    var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    pair.forEach(function (t, i) {
      if (typeof t.animate !== "function") return;
      var s = i ? -1 : 1, to = still ? "none" : "translate(" + s * dx + "px, " + s * dy + "px) scale(.92)";
      t.animate([{ transform: "none", opacity: 1 }, { transform: to, opacity: 0 }],
        { duration: MATCH_JOIN_MS - MATCH_JOIN_DELAY, delay: MATCH_JOIN_DELAY, easing: "cubic-bezier(.4, 0, 1, 1)", fill: "forwards" });
    });
  }
  function wireMatch(boardEl, clockEl, p, romajiMode, saved) {
    // The clock only runs while I play: `acc` holds the time banked
    // before the last stop, `runAt` when it last started (null = stopped
    // -- before the first tap, during a round break, paused, finished).
    var round, acc, runAt, started, penalty, misses, roundMisses, selected, left, game = 0, splits, pb, missedIds, phase;
    // Where the round on screen began, for a kept game: it comes back at
    // that round's start, its time and misses as they were then.
    var roundStart = null;
    var splitEl = document.getElementById("fcMtSplit");
    var prog = progressLine(p.rounds.map(function (words) { return words.length; }));
    function showSplit(i, at) {
      if (!splitEl || !pb || pb[i] == null) return;
      var d = at - pb[i], ahead = d <= 0;
      splitEl.textContent = (ahead ? "−" : "+") + (Math.abs(d) / 1000).toFixed(1) + "s";
      splitEl.className = "fc-mt-split " + (ahead ? "fc-mt-split-ahead" : "fc-mt-split-behind");
      splitEl.setAttribute("aria-label", (Math.abs(d) / 1000).toFixed(1) + " seconds " + (ahead ? "ahead of" : "behind") + " my best");
      splitEl.hidden = false;
    }
    // Pause only means something mid-round: dimmed on a break, at the end,
    // and before the first tap (no clock running, nothing to pause).
    function setPhase(ph) {
      phase = ph;
      var btn = document.getElementById("fcMtPause");
      if (btn) btn.disabled = ph !== "play" || !started;
    }
    function elapsed() { return acc + (runAt === null ? 0 : Date.now() - runAt) + penalty; }
    function run() {
      if (runAt !== null) return;
      runAt = Date.now();
      if (!matchTimer) matchTimer = setInterval(tick, 100);
    }
    function halt() {
      if (runAt !== null) { acc += Date.now() - runAt; runAt = null; }
      stopMatchTimer();
      tick();
    }
    function tick() {
      if (!clockEl.isConnected) { stopMatchTimer(); return; }
      clockEl.textContent = formatClock(elapsed());
    }
    // The word is the tile's lead (kana and kanji, or romaji in its place),
    // the English beside it at the game answer size in a softer ink.
    function tileHtml(side, i, text, id) {
      var jp = side === "l" && !romajiMode;
      return '<button type="button" class="fc-mt-tile' + (jp ? " fc-mt-jp" : side === "l" ? " fc-mt-ro" : " fc-mt-en") + '" data-side="' + side + '" data-i="' + i + '" aria-pressed="false"' +
        (jp ? ' lang="ja"' : "") + ">" + (jp ? jpShownHtml(id, text) : side === "r" ? enHtml(text) : esc(text)) + "</button>";
    }
    function renderRound() {
      var words = p.rounds[round];
      roundStart = { round: round, acc: acc, penalty: penalty, misses: misses, missedIds: Object.assign({}, missedIds),
        splits: splits.slice(), marks: prog.list() };
      var order = words.map(function (w, i) { return i; });
      left = words.length;
      selected = null;
      roundMisses = 0;
      setPhase("play");
      boardEl.innerHTML =
        '<div class="fc-mt-cols fc-mt-enter" data-rows="' + words.length + '">' +
        '<div class="fc-mt-col">' + shuffle(order).map(function (i) { return tileHtml("l", i, words[i].answer, words[i].id); }).join("") + "</div>" +
        '<div class="fc-mt-col">' + shuffle(order).map(function (i) { return tileHtml("r", i, words[i].clue); }).join("") + "</div>" +
        "</div>";
      // The tiles rise in row by row; the class goes once they're in (or on
      // the first tap), so a miss's nudge never replays the entrance.
      var cols = boardEl.firstChild, thisGame = game;
      setTimeout(function () { if (thisGame === game) cols.classList.remove("fc-mt-enter"); }, 600);
    }
    // Between rounds: a breather, Duolingo-style, the clock stopped -- how
    // that round went and where I stand against my best so far.
    function roundBreak() {
      setPhase("break");
      var at = splits[round], prev = round ? splits[round - 1] : 0;
      var vs = pb && pb[round] != null ? pb[round] - at : null;
      // Fastest round yet (against rounds of the same size, from games
      // already finished) earns its own line.
      var runs = window.RaumeStudy.flashcards.puzzleRuns;
      var prevBest = runs ? runs.bestRound(p.rounds[round].length) : null;
      var fastest = prevBest && at - prev < prevBest.ms;
      boardEl.innerHTML = '<div class="fc-mt-done fc-mt-break" role="status">' +
        '<p class="fc-mt-pause-title">Round ' + (round + 1) + " of " + p.rounds.length + " done</p>" +
        '<p class="fc-mt-done-time">' + formatClock(at - prev) + "</p>" +
        '<p class="fc-mt-done-meta">' + (roundMisses ? roundMisses + (roundMisses === 1 ? " miss" : " misses") : "No misses") +
        (vs === null ? "" : " · " + (Math.abs(vs) / 1000).toFixed(1) + "s " + (vs >= 0 ? "ahead of" : "behind") + " my best") + "</p>" +
        (fastest ? '<p class="fc-mt-best-round">My fastest round yet</p>' : "") +
        '<div class="fc-mt-done-actions"><button type="button" class="fc-btn fc-btn-primary fc-btn-block" id="fcMtNextRound">Next round</button></div></div>' +
        matchReviewHtml("This round", p.rounds[round], missedIds);
      var next = document.getElementById("fcMtNextRound");
      next.addEventListener("click", function () { round++; renderRound(); run(); });
      next.focus({ preventScroll: true });
    }
    function pause() {
      if (phase !== "play" || !started || !boardEl.isConnected) return;
      setPhase("paused");
      halt();
      select(null);
      showPauseCard(boardEl,
        p.rounds.length > 1 ? "Round " + (round + 1) + " of " + p.rounds.length : "", {
        resume: function () { hidePauseCard(boardEl); setPhase("play"); run(); },
        restart: restart,
        end: endEarly
      });
    }
    // Stopped before the last round: the rounds I finished count -- their
    // pairs, time, misses, their place in Fastest round -- logged as ended,
    // so they never set a best time (that takes the whole game).
    function endEarly() {
      setPhase("done");
      halt();
      var total = elapsed(), done = splits.length;
      var sizes = p.rounds.slice(0, done).map(function (r) { return r.length; });
      var pairs = sizes.reduce(function (a, b) { return a + b; }, 0);
      if (done) recordRun({ mode: "match", n: pairs, ms: splits[done - 1], miss: misses, setup: matchBestKey(p),
        splits: splits, sizes: sizes, missed: Object.keys(missedIds), ended: true });
      if (splitEl) splitEl.hidden = true;
      clockEl.classList.add("fc-ws-count-done");
      boardEl.classList.remove("fc-mt-paused");
      boardEl.innerHTML = '<div class="fc-mt-done" role="status">' +
        '<p class="fc-mt-done-time">' + formatClock(total) + "</p>" +
        '<p class="fc-mt-done-meta">Ended after ' + done + " of " + p.rounds.length + (p.rounds.length === 1 ? " round" : " rounds") +
        " · " + (misses === 1 ? "1 miss" : misses + " misses") + "</p>" +
        '<p class="fc-mt-done-note">' + (done ? "The " + pairs + " pairs I finished count in my stats; a best time needs the whole game."
          : "No round finished, so nothing is counted.") + "</p>" +
        doneActionsHtml("fcMtAgain") + "</div>";
      bindDoneActions("fcMtAgain");
    }
    function finish() {
      setPhase("done");
      halt();
      var total = splits.length ? splits[splits.length - 1] : elapsed();
      if (splitEl) splitEl.hidden = true;
      clockEl.textContent = formatClock(total);
      clockEl.classList.add("fc-ws-count-done");
      var key = matchBestKey(p), best = bestTime(key);
      var isBest = typeof best !== "number" || total < best;
      var run = recordRun({ mode: "match", n: p.placements.length, ms: total, miss: misses, setup: key, splits: splits, missed: Object.keys(missedIds) });
      var pairs = p.placements.length;
      var missText = misses === 0 ? "no misses" : misses + (misses === 1 ? " miss" : " misses");
      var delta = typeof best !== "number" ? ""
        : isBest ? ((best - total) / 1000).toFixed(1) + "s faster than before · "
        : ((total - best) / 1000).toFixed(1) + "s off my best · ";
      boardEl.innerHTML = '<div class="fc-mt-done fc-mt-finish" role="status">' +
        '<p class="fc-mt-done-time">' + formatClock(total) + "</p>" +
        (isBest ? '<p class="fc-mt-badge">' + STAR_ICON + "New best</p>" : "") +
        '<p class="fc-mt-done-meta fc-mt-delta">' + delta + pairs + " pairs · " + missText + "</p>" +
        paceRingHtml(total / pairs / 1000) +
        matchHistoryHtml(key, total, run) +
        doneActionsHtml("fcMtAgain") + "</div>" +
        matchReviewHtml("This game", p.placements, missedIds);
      countUpClock(boardEl.querySelector(".fc-mt-done-time"), total);
      bindDoneActions("fcMtAgain");
    }
    function select(tile) {
      if (selected) selected.setAttribute("aria-pressed", "false");
      selected = tile;
      if (tile) tile.setAttribute("aria-pressed", "true");
    }
    boardEl.addEventListener("click", function (e) {
      var tile = e.target.closest(".fc-mt-tile");
      if (!tile || tile.disabled || phase !== "play") return;
      tile.parentNode.parentNode.classList.remove("fc-mt-enter");
      if (!started) { started = true; setPhase("play"); }
      if (runAt === null) run();
      // Nothing picked yet, or another tile on the same side: (re)pick it.
      // Tapping the picked tile again lets it go.
      if (!selected || selected.dataset.side === tile.dataset.side) {
        select(selected === tile ? null : tile);
        return;
      }
      var a = selected, pair = [a, tile], thisGame = game;
      select(null);
      if (a.dataset.i === tile.dataset.i) {
        // Teal and a ✓ on both, then the two draw together -- each halfway
        // to the other -- and fade as one, the edge riding with them; their
        // places are kept, so nothing under my finger moves.
        pair.forEach(function (t) { t.classList.add("fc-mt-right"); t.disabled = true; t.insertAdjacentHTML("beforeend", MARK_RIGHT); });
        joinPair(pair);
        setTimeout(function () { pair.forEach(function (t) { t.classList.add("fc-mt-gone"); }); }, MATCH_JOIN_MS);
        prog.mark(!missedIds[p.rounds[round][+a.dataset.i].id]);
        if (--left) return;
        // The round's split is when its last pair cleared, not after the
        // short pause before the next round appears.
        var at = elapsed();
        splits.push(at);
        halt();
        setPhase("between");
        if (round + 1 < p.rounds.length) showSplit(round, at);
        setTimeout(function () {
          if (thisGame !== game || !boardEl.isConnected) return;
          if (round + 1 < p.rounds.length) roundBreak(); else finish();
        }, 520);
      } else {
        penalty += MATCH_PENALTY_MS;
        misses++;
        roundMisses++;
        // Both words of a wrong pair count as missed: the reading I
        // didn't know, and the meaning I took it for.
        pair.forEach(function (t) { missedIds[p.rounds[round][+t.dataset.i].id] = true; });
        tick();
        // Apricot and a ✕ on both, the one answer shake, then they let go.
        var unmark = function (t) { t.classList.remove("fc-mt-wrong"); t.querySelectorAll(".fc-fb-mark").forEach(function (m) { m.remove(); }); };
        pair.forEach(function (t) { unmark(t); void t.offsetWidth; t.classList.add("fc-mt-wrong"); t.insertAdjacentHTML("beforeend", MARK_WRONG); });
        setTimeout(function () { pair.forEach(unmark); }, 450);
      }
    });
    // Same words, reshuffled, clock back to zero.
    // `from`: a kept game -- its round from the top, the clock where that
    // round began (it runs again at my first tap).
    function restart(from) {
      stopMatchTimer();
      game++;
      hidePauseCard(boardEl);
      round = 0; acc = 0; runAt = null; started = false; penalty = 0; misses = 0; splits = []; missedIds = {};
      pb = bestSplits(matchBestKey(p), p.rounds.length);
      prog.reset();
      if (from) {
        round = from.round; acc = from.acc; penalty = from.penalty; misses = from.misses;
        missedIds = from.missedIds || {}; splits = from.splits || [];
        prog.replay(from.marks);
      }
      if (splitEl) splitEl.hidden = true;
      clockEl.textContent = formatClock(elapsed());
      clockEl.classList.remove("fc-ws-count-done");
      renderRound();
    }
    restart(saved);
    return gameApi({ restart: function () { restart(); }, pause: pause, snapshot: function () {
      if (phase === "done" || !roundStart || (!roundStart.round && !started)) return null;
      // On a break the next round is where it carries on.
      if (phase === "break" || phase === "between") {
        if (round + 1 >= p.rounds.length) return null;
        return { round: round + 1, acc: acc, penalty: penalty, misses: misses, missedIds: Object.assign({}, missedIds), splits: splits.slice(), marks: prog.list() };
      }
      return roundStart;
    } }, "match", p);
  }

  // -----------------------------------------------------------------------
  // Listening -- the app says a word (RaumeStudy.shared.speech: the same
  // prerendered clip or Japanese voice the speaker buttons use) and I pick
  // its English from four. Nothing written shows until I answer; then the
  // word appears as written, with its kana and romaji, so the sound gets
  // tied to the word. A right answer moves on by itself; a wrong one waits
  // for Next. Practice only, like Match -- never an FSRS review.
  // -----------------------------------------------------------------------
  var LISTEN_CHOICES = 4;
  // Each question's wrong choices: other words from the same table first
  // (a clue from another topic is too easy to rule out), never two with the
  // same meaning (meaningsOverlap) -- the choices would be a coin toss.
  function buildListening(words, limit) {
    var picked = weightedOrder(words).slice(0, limit);
    var questions = picked.map(function (w) {
      var others = shuffle(words.filter(function (o) { return o.id !== w.id; }));
      var sameTable = others.filter(function (o) { return o.tableId === w.tableId; });
      var rest = others.filter(function (o) { return o.tableId !== w.tableId; });
      var wrong = [];
      sameTable.concat(rest).some(function (o) {
        if ([w].concat(wrong).some(function (c) { return meaningsOverlap(c.clue, o.clue); })) return false;
        wrong.push(o);
        return wrong.length === LISTEN_CHOICES - 1;
      });
      return { word: w, choices: shuffle([w].concat(wrong)) };
    });
    return { placements: picked, questions: questions };
  }
  // Listening's button: the tables' speaker glyph, drawn large (shared.js).
  var LISTEN_ICON = window.RaumeStudy.shared.LISTEN_ICON;
  var SPEAKER_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 7v4h3l4 3V4L5 7H2Z"/><path d="M12 6.3a3 3 0 0 1 0 5.4"/><path d="M14.2 4.3a6 6 0 0 1 0 9.4"/></svg>';
  function speakWord(w) { window.RaumeStudy.shared.speech.speak(w.speak || w.answer); }
  // Sound comes from a prerendered clip or the device's Japanese voice;
  // js/shared.js marks the page once either is confirmed.
  function canSpeak() { return document.body.classList.contains("ja-voice-ready"); }
  // The word as written, its kana and its romaji -- shown once answered.
  function spokenWordHtml(w) {
    var entry = vocabIndex()[w.id] || {};
    var written = firstForm(entry.jpPlain || w.answer);
    var romaji = String(entry.romajiDisplay || "").split(" / ")[0];
    var ruby = jpShownHtml(w.id, written);
    // With furigana over the kanji, the kana line under it would say it twice.
    // The romaji stays covered until I tap the word (its room kept, so the
    // row never grows), as Cover answers reveals a table cell: these games
    // train reading the kana.
    var kana = written !== w.answer && ruby === esc(written) ? esc(w.answer) : "";
    return '<button type="button" class="fc-ro-cell" aria-expanded="false" aria-label="' + esc(written) + ', show its romaji">' +
      '<span class="fc-ls-written" lang="ja">' + ruby + "</span>" +
      '<span class="fc-ls-sub">' + (kana ? '<span lang="ja">' + kana + "</span>" : "") + '<span class="fc-ro-hid">' + (kana ? " · " : "") + esc(romaji) + "</span></span></button>";
  }
  // Tap a word to show its romaji, again to cover it.
  document.addEventListener("click", function (e) {
    var cell = e.target.closest && e.target.closest(".fc-ro-cell");
    if (!cell) return;
    var shown = cell.getAttribute("aria-expanded") !== "true";
    cell.setAttribute("aria-expanded", String(shown));
    cell.setAttribute("aria-label", cell.getAttribute("aria-label").replace(/, (show|hide) its romaji$/, shown ? ", hide its romaji" : ", show its romaji"));
  });
  function wireListening(boardEl, countEl, p, saved) {
    var at, score, missed, played, prog = progressLine([p.questions.length]);
    function count() { setCount(countEl, Math.min(at + 1, p.questions.length), p.questions.length); }
    function renderQuestion() {
      var q = p.questions[at];
      count();
      // One row: the speaker and beside it "Tap to listen", then the
      // word in the same place once answered -- the card keeps its height,
      // so the choices under it never move and no empty room waits for it.
      boardEl.innerHTML =
        '<div class="fc-ls-card fc-ls-listen">' +
        '<button type="button" class="fc-ls-play" aria-label="' + (played ? "Play the word again" : "Play the word") + '">' + LISTEN_ICON + "</button>" +
        '<div class="fc-ls-side"><p class="fc-ls-hint">' + (played ? "Tap to hear it again" : "Tap to listen") + "</p>" +
        '<p class="fc-ls-word" aria-live="polite" hidden></p></div></div>' +
        '<div class="fc-ls-choices">' + q.choices.map(function (c, i) {
          return '<button type="button" class="fc-mt-tile fc-ls-choice fc-ls-heard" data-i="' + i + '"><span class="fc-ls-choice-en">' + enHtml(c.clue) + "</span></button>";
        }).join("") + "</div>" +
        '<div class="fc-ls-next-row"><button type="button" class="fc-btn fc-btn-primary fc-btn-block fc-ls-next" hidden>Next</button></div>';
    }
    // Once answered, every choice shows its Japanese (furigana, no romaji)
    // under its English and plays its word on a tap, so a miss becomes two
    // sounds to compare. The tile is tall enough for it from the start: no
    // choice moves.
    function choiceWordHtml(w) {
      var entry = vocabIndex()[w.id] || {};
      return '<span class="fc-ls-choice-jp fc-mt-jp" lang="ja">' + jpShownHtml(w.id, firstForm(entry.jpPlain || w.answer)) +
        (canSpeak() ? '<span class="fc-ls-choice-say">' + SPEAKER_ICON + "</span>" : "") + "</span>";
    }
    function next() {
      at++;
      if (at >= p.questions.length) { finish(); return; }
      renderQuestion();
      // Straight on to the next sound. A browser that wants a fresh tap for
      // audio just stays quiet here -- the ▶ is right there.
      speakWord(p.questions[at].word);
    }
    function answer(btn) {
      var q = p.questions[at], chosen = q.choices[+btn.dataset.i], right = chosen === q.word, thisGame = sh.game, rightBtn = null;
      boardEl.querySelectorAll(".fc-ls-choice").forEach(function (b) {
        var c = q.choices[+b.dataset.i];
        b.dataset.done = "";
        b.insertAdjacentHTML("beforeend", choiceWordHtml(c));
        b.setAttribute("aria-label", b.querySelector(".fc-ls-choice-en").textContent + ", " + firstForm((vocabIndex()[c.id] || {}).jpPlain || c.answer) + (canSpeak() ? ". Play it" : ""));
        if (c === q.word) { b.classList.add("fc-mt-right"); rightBtn = b; }
      });
      if (!right) btn.classList.add("fc-mt-wrong");
      answerFeel(rightBtn, btn);
      prog.mark(right);
      var word = boardEl.querySelector(".fc-ls-word");
      word.innerHTML = spokenWordHtml(q.word);
      word.hidden = false;
      boardEl.querySelector(".fc-ls-hint").hidden = true;
      if (right) {
        score++;
        // Paused in the moment before it moves on: it moves on at Resume.
        setTimeout(function () { sh.when(thisGame, next); }, 1100);
      } else {
        missed.push(q.word);
        var nextBtn = boardEl.querySelector(".fc-ls-next");
        nextBtn.hidden = false;
        nextBtn.focus({ preventScroll: true });
      }
    }
    function finish() {
      var run = recordRun({ mode: "listening", n: p.questions.length, ms: sh.finish(), right: score,
        setup: setupKey(p.questions.length), missed: missed.map(function (w) { return w.id; }) });
      countEl.textContent = score + " / " + p.questions.length;
      boardEl.innerHTML = '<div class="fc-mt-done" role="status">' +
        '<p class="fc-mt-done-time">' + score + " / " + p.questions.length + "</p>" +
        accuracyStatsHtml("listening", score, p.questions.length, run) +
        (missed.length ? "" : '<p class="fc-mt-done-meta">Every word right</p>') +
        doneActionsHtml("fcLsAgain") + "</div>" +
        missedListHtml("Words to listen to again", missed.map(function (w, i) {
          return '<li><button type="button" class="fc-ls-say" data-m="' + i + '" aria-label="Play">' + SPEAKER_ICON + "</button>" +
            '<span class="fc-ls-missed-word">' + spokenWordHtml(w) + '</span><span class="fc-ls-missed-en">' + enHtml(w.clue) + "</span></li>";
        }));
      bindDoneActions("fcLsAgain");
    }
    boardEl.addEventListener("click", function (e) {
      if (e.target.closest(".fc-ls-play")) {
        speakWord(p.questions[at].word);
        if (!played) {
          played = true;
          boardEl.querySelector(".fc-ls-hint").textContent = "Tap to hear it again";
          boardEl.querySelector(".fc-ls-play").setAttribute("aria-label", "Play the word again");
        }
        return;
      }
      var choice = e.target.closest(".fc-ls-choice");
      if (choice && choice.hasAttribute("data-done")) { if (canSpeak()) speakWord(p.questions[at].choices[+choice.dataset.i]); return; }
      if (choice) { answer(choice); return; }
      if (e.target.closest(".fc-ls-next")) { next(); return; }
      var say = e.target.closest(".fc-ls-say");
      if (say) speakWord(missed[+say.dataset.m]);
    });
    // Same words, same questions, from the top -- or from where a kept
    // game stopped.
    function reset(saved) {
      at = 0; score = 0; missed = []; played = false;
      prog.reset();
      if (saved) {
        at = saved.at; score = saved.score;
        missed = saved.missed.map(function (i) { return p.questions[i].word; });
        prog.replay(saved.marks);
      }
      renderQuestion();
    }
    // Kept at the next question: one answered counts as done.
    function snapshot() {
      var done = at + (boardEl.querySelector(".fc-ls-choice[data-done]") ? 1 : 0);
      if (!done || done >= p.questions.length) return null;
      return { at: done, score: score, marks: prog.list(),
        missed: missed.map(function (w) { return p.questions.map(function (q) { return q.word; }).indexOf(w); }) };
    }
    var sh = quizShell(boardEl, countEl, { mode: "listening", snapshot: snapshot, total: p.questions.length, unit: "word", verb: "answered", againId: "fcLsAgain",
      setup: function () { return setupKey(p.questions.length); }, at: function () { return at; }, score: function () { return score; },
      answered: function () { return at + (boardEl.querySelector(".fc-ls-choice[data-done]") ? 1 : 0); }, missedIds: function () { return missed.map(function (w) { return w.id; }); }, reset: reset });
    sh.restart(saved);
    return sh.api(p);
  }

  // -----------------------------------------------------------------------
  // Numbers -- hear a price, a time, a date, an age or a phone number and
  // type its digits (data/numbers.js). Only a question with its own
  // recording is ever asked: the device's voice is no ear training. A
  // number pad of raume's tiles types it -- no keyboard comes up over the
  // answer -- with 月 / 時 on it when there are two blanks to fill. Checked,
  // the reading shows on the card; a miss keeps my answer beside the right
  // one and waits for Next. Practice only, like Listening.
  // -----------------------------------------------------------------------
  // What each kind is called and the units its digits stand before.
  var NUMBER_KINDS = {
    number: ["Number", [""]], price: ["Price", ["円"]], time: ["Time", ["時", "分"]], day: ["Day of the month", ["日"]],
    date: ["Date", ["月", "日"]], phone: ["Phone number", [""]], age: ["Age", ["歳"]], people: ["People", ["人"]]
  };
  // The setup's Kind row: each choice and the kinds it asks.
  var NUMBER_SETS = [["all", "All", Object.keys(NUMBER_KINDS)], ["number", "Plain numbers", ["number"]], ["price", "Prices", ["price"]],
    ["time", "Times", ["time"]], ["date", "Dates", ["day", "date"]], ["phone", "Phone numbers", ["phone"]], ["people", "Ages and people", ["age", "people"]]];
  var NUMBERS_MAX = 100;
  // The questions of one choice that have a recording.
  function numberPool(set) {
    var kinds = NUMBER_SETS.filter(function (o) { return o[0] === set; })[0][2], speech = window.RaumeStudy.shared.speech;
    return (window.RaumeStudy.data.numberQuestions || []).filter(function (q) { return kinds.indexOf(q.kind) !== -1 && speech.hasClip(q.say); })
      .map(function (q) { return { id: q.id, kind: q.kind, a: q.a, r: q.r, say: q.say }; });
  }
  // Only the choices with enough recorded to play. One picked on a device
  // that has them shows as All where they aren't there yet.
  function numberSetOpts() {
    return NUMBER_SETS.filter(function (o) { return o[0] === "all" || numberPool(o[0]).length >= MIN_WORDS; });
  }
  function numberSet() {
    return numberSetOpts().some(function (o) { return o[0] === state.numbers; }) ? state.numbers : "all";
  }
  // The kinds take turns, so 366 dates never crowd out 20 counts of people.
  function buildNumbers(pool, limit) {
    var byKind = {}, picked = [];
    weightedOrder(pool).forEach(function (q) { (byKind[q.kind] = byKind[q.kind] || []).push(q); });
    while (picked.length < Math.min(limit, pool.length)) {
      shuffle(Object.keys(byKind)).forEach(function (k) { if (byKind[k].length && picked.length < limit) picked.push(byKind[k].shift()); });
    }
    return { placements: picked, questions: picked };
  }
  // Two answers are one when their digits are: 05 minutes is 5, and the
  // hour alone is also :00. A phone number keeps its every 0.
  function numberRight(q, typed) {
    function plain(v) { return q.kind === "phone" ? v : String(v || "").replace(/^0+(?=\d)/, ""); }
    return q.a.every(function (v, i) {
      var t = plain(typed[i]);
      return t === plain(v) || (q.kind === "time" && i === 1 && v === "" && t === "0");
    });
  }
  // The digits as they're written: 3,800円, 7月8日, 4時30分, 090-0137-2459.
  // `at` is the blank being typed, which gets the caret. 分 waits until
  // there are minutes: よじ is just 4時.
  function numberHtml(q, typed, at) {
    return NUMBER_KINDS[q.kind][1].map(function (unit, i) {
      var v = typed[i] || "";
      if (q.kind === "time" && i === 1 && !v) return at === 1 ? CARET : "";
      var shown = q.kind === "phone" ? [v.slice(0, 3), v.slice(3, 7), v.slice(7)].filter(Boolean).join("-")
        : q.kind === "price" || q.kind === "number" ? v.replace(/\B(?=(\d{3})+$)/g, ",") : v;
      return "<span>" + shown + "</span>" + (at === i ? CARET : "") + (unit ? '<span class="fc-nm-unit" lang="ja">' + unit + "</span>" : "");
    }).join("");
  }
  var CARET = '<span class="fc-nm-caret" aria-hidden="true"></span>';
  var DELETE_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5.5h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9L3 12z"/><path d="m11.5 9.5 5 5M16.5 9.5l-5 5"/></svg>';
  // How it's read, each piece whole on its line. A phone number's hyphen is
  // said の, a particle like any other.
  function numberReadingHtml(q) {
    return '<span class="fc-ls-written" lang="ja">' + q.r.map(function (piece, i) {
      return '<span class="jp-phrase">' + esc(piece) + (q.kind === "phone" && i < q.r.length - 1 ? '<span class="particle">の</span>' : "") + "</span>";
    }).join(" ") + "</span>";
  }
  function wireNumbers(boardEl, countEl, p, saved) {
    var at, score, missed, played, typed, blank, answered, prog = progressLine([p.questions.length]);
    function q() { return p.questions[at]; }
    // Offline, a recording not fetched yet can't play: the card says so, and
    // the device's voice never steps in.
    function say(item) {
      window.RaumeStudy.shared.speech.speak(item.say, function () {
        var hint = boardEl.querySelector(".fc-ls-hint");
        if (hint && item === q()) hint.textContent = "Couldn’t play it · tap to try again";
      });
    }
    function renderQuestion() {
      typed = q().a.map(function () { return ""; }); blank = 0; answered = false;
      var units = NUMBER_KINDS[q().kind][1];
      function key(k, label, cls, more) {
        return '<button type="button" class="fc-mt-tile fc-nm-key' + (cls || "") + '" data-k="' + k + '"' + (more || "") + ">" + label + "</button>";
      }
      setCount(countEl, at + 1, p.questions.length);
      boardEl.innerHTML =
        '<div class="fc-ls-card fc-ls-listen">' +
        '<button type="button" class="fc-ls-play" aria-label="' + (played ? "Play the number again" : "Play the number") + '">' + LISTEN_ICON + "</button>" +
        '<div class="fc-ls-side"><p class="fc-ls-hint">' + hintText() + "</p>" +
        '<p class="fc-ls-word" aria-live="polite" hidden></p></div></div>' +
        '<div class="fc-nm-answers"></div>' +
        '<div class="fc-nm-keys">' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (n) { return key(n, n); }).join("") +
        (units.length > 1 ? key("next", units[0], " fc-nm-key-jp", ' lang="ja" aria-label="' + (units[0] === "月" ? "Month typed, on to the day" : "Hour typed, on to the minutes") + '"') : "<span></span>") +
        key(0, 0) + key("del", DELETE_ICON, "", ' aria-label="Delete"') + "</div>" +
        '<div class="fc-ls-next-row"><button type="button" class="fc-btn fc-btn-primary fc-btn-block fc-nm-go">Check</button></div>';
      showTyped();
      // The next one is fetched while I answer, so it starts at once.
      if (p.questions[at + 1]) window.RaumeStudy.shared.speech.preload(p.questions[at + 1].say);
    }
    function hintText() { return NUMBER_KINDS[q().kind][0] + " · " + (played ? "tap to hear it again" : "tap to listen"); }
    // Every blank filled; minutes may stay empty.
    function ready() { return typed.every(function (v, i) { return v !== "" || (q().kind === "time" && i === 1); }); }
    function showTyped() {
      boardEl.querySelector(".fc-nm-answers").innerHTML = '<div class="fc-nm-answer" role="status">' + numberHtml(q(), typed, blank) + "</div>";
      boardEl.querySelector(".fc-nm-go").disabled = !ready();
    }
    function press(k) {
      if (answered) return;
      var max = q().kind === "phone" ? 11 : typed.length > 1 ? 2 : 6;
      if (k === "del") {
        if (typed[blank]) typed[blank] = typed[blank].slice(0, -1);
        else if (blank) blank--;
      } else if (k === "next") {
        if (typed[blank] && blank < typed.length - 1) blank++;
      } else if (typed[blank].length < max) typed[blank] += k;
      showTyped();
    }
    function check() {
      if (!ready()) return;
      var item = q(), right = numberRight(item, typed), thisGame = sh.game, long = item.kind === "phone" ? " fc-nm-long" : "";
      answered = true;
      function box(v, cls) { return '<div class="fc-nm-answer fc-mt-tile ' + cls + long + '">' + numberHtml(item, v) + "</div>"; }
      var answers = boardEl.querySelector(".fc-nm-answers");
      answers.classList.toggle("fc-nm-pair", !right);
      answers.innerHTML = (right ? "" : box(typed, "fc-mt-wrong")) + box(item.a, "fc-mt-right");
      var rightBox = answers.querySelector(".fc-mt-right");
      answerFeel(rightBox, right ? rightBox : answers.querySelector(".fc-mt-wrong"));
      prog.mark(right);
      boardEl.querySelectorAll(".fc-nm-key").forEach(function (b) { b.disabled = true; });
      var word = boardEl.querySelector(".fc-ls-word"), go = boardEl.querySelector(".fc-nm-go");
      word.innerHTML = numberReadingHtml(item) + (long ? "" : '<span class="fc-ls-sub">' + NUMBER_KINDS[item.kind][0] + "</span>");
      word.classList.toggle("fc-nm-said-long", !!long);
      word.hidden = false;
      boardEl.querySelector(".fc-ls-hint").hidden = true;
      if (right) {
        score++;
        go.disabled = true;
        setTimeout(function () { sh.when(thisGame, next); }, 1100);
      } else {
        missed.push(item);
        go.textContent = "Next";
        go.focus({ preventScroll: true });
      }
    }
    function next() {
      at++;
      if (at >= p.questions.length) { finish(); return; }
      renderQuestion();
      say(q());
    }
    function finish() {
      // No `missed` in the log: that list is vocab ids, for Tricky words.
      var run = recordRun({ mode: "numbers", n: p.questions.length, ms: sh.finish(), right: score, setup: numbersKey(p), missed: [] });
      countEl.textContent = score + " / " + p.questions.length;
      boardEl.innerHTML = '<div class="fc-mt-done" role="status">' +
        '<p class="fc-mt-done-time">' + score + " / " + p.questions.length + "</p>" +
        accuracyStatsHtml("numbers", score, p.questions.length, run) +
        (missed.length ? "" : '<p class="fc-mt-done-meta">Every number right</p>') +
        doneActionsHtml("fcNmAgain") + "</div>" +
        missedListHtml("Numbers to listen to again", missed.map(function (item, i) {
          return '<li><button type="button" class="fc-ls-say" data-m="' + i + '" aria-label="Play">' + SPEAKER_ICON + "</button>" +
            '<span class="fc-ls-missed-word">' + numberReadingHtml(item) + '</span><span class="fc-ls-missed-en fc-nm-missed">' + numberHtml(item, item.a) + "</span></li>";
        }));
      bindDoneActions("fcNmAgain");
    }
    boardEl.addEventListener("click", function (e) {
      if (e.target.closest(".fc-ls-play")) {
        played = true;
        boardEl.querySelector(".fc-ls-hint").textContent = hintText();
        boardEl.querySelector(".fc-ls-play").setAttribute("aria-label", "Play the number again");
        say(q());
        return;
      }
      var key = e.target.closest(".fc-nm-key");
      if (key) { press(key.dataset.k); return; }
      if (e.target.closest(".fc-nm-go")) { if (answered) next(); else check(); return; }
      var again = e.target.closest(".fc-ls-say");
      if (again) say(missed[+again.dataset.m]);
    });
    function reset(saved) {
      at = 0; score = 0; missed = []; played = false;
      prog.reset();
      if (saved) {
        at = saved.at; score = saved.score;
        missed = saved.missed.map(function (i) { return p.questions[i]; });
        prog.replay(saved.marks);
      }
      renderQuestion();
    }
    function done() { return at + (answered ? 1 : 0); }
    function snapshot() {
      if (!done() || done() >= p.questions.length) return null;
      return { at: done(), score: score, marks: prog.list(), missed: missed.map(function (item) { return p.questions.indexOf(item); }) };
    }
    var sh = quizShell(boardEl, countEl, { mode: "numbers", snapshot: snapshot, total: p.questions.length, unit: "number", verb: "answered", againId: "fcNmAgain",
      setup: function () { return numbersKey(p); }, at: function () { return at; }, score: function () { return score; },
      answered: done, missedIds: function () { return []; }, reset: reset });
    sh.restart(saved);
    return sh.api(p);
  }
  // Its best is kept per Kind and count ("numbers|date|10").
  function numbersKey(p) { return "numbers|" + numberSet() + "|" + p.questions.length; }

  // -----------------------------------------------------------------------
  // Sentences -- build a sentence. The English on top; under it the line
  // I build, and a bank of the sentence's own pieces (row.tiles in
  // data/vocabulary.js), shuffled, each with its furigana and its particles
  // lavender. Tap pieces in order; tap a placed one to send it back. The last
  // piece placed checks the order: each piece takes a ✓ where it stands
  // right or a ✕ where it doesn't, then a wrong line slides into the right
  // order in place; its romaji and ▶ follow, and Next waits -- a sentence
  // is worth a look. The line holds the whole sentence's height from the
  // deal, so the bank under it never moves. A miss (or Show answer) brings it back once at the end of the
  // round. A sentence of one or two pieces is left out
  // (no order to find). Practice only -- never an FSRS review.
  // The Particles exercise asks the same sentences another way: the
  // Japanese with each particle a blank, and six particle buttons (its own
  // and common wrong ones, always in one order) -- the blanks fill left to
  // right, a filled one taps clear, and the last one filled marks each
  // blank. Only the particles a rule decides are blanks: case particles and
  // a question's closing か, never よ / ね / な / けど (tone, not grammar).
  // The Verb form exercise blanks the sentence's main verb (row.mainVerb,
  // marked by hand in data/vocabulary.js) and offers four forms of that same
  // verb as a 2 × 2 grid -- present and past down, affirmative and negative
  // across, always in that place: ます / ません / ました / ませんでした, or the
  // plain る / ない / た / なかった, or たい / たくない / たかった / たくなかった
  // -- whichever set the sentence's own form is in. Every choice is real
  // Japanese; only the English (tense, "not", "want") tells them apart.
  // The Meaning exercise turns it round: the Japanese (▶ to hear it, its
  // romaji kept back until I answer) and three English sentences stacked
  // full width. The two wrong ones are the sentences that look most like
  // it -- the same words, the same pattern, a question among questions, a
  // negative among negatives -- so the Japanese has to be read; never one
  // that means the same. The same register is preferred, not required: the
  // casual set alone is too small to find look-alikes in, and the English
  // doesn't show the register anyway.
  // -----------------------------------------------------------------------
  var REGISTER_OPTS = [["both", "Polite and casual"], ["polite", "Polite"], ["casual", "Casual"]];
  var EXERCISE_OPTS = [["build", "Build"], ["particles", "Particles"], ["verbform", "Verb form"], ["meaning", "Meaning"]];
  var MEANING_CHOICES = 3;
  // What two sentences share, for the look-alikes: their content pieces
  // (not a lone particle, です or punctuation), their kanji, the pattern's
  // headline, and whether each asks or says no.
  var LIGHT_TILE = /^(は|が|を|に|で|へ|と|も|の|か|よ|ね|な|です|だ|ます)$/;
  function sentenceFeatures(row) {
    var pieces = {}, kanji = {};
    row.tiles.forEach(function (t) {
      var bare = t.replace(/[。、！？!?…「」]/g, "");
      if (bare && !LIGHT_TILE.test(bare)) pieces[bare] = true;
    });
    row.jp.forEach(function (s) { if (s.kanji) Array.from(s.kanji).forEach(function (c) { kanji[c] = true; }); });
    var en = String(row.english);
    return {
      pieces: pieces, kanji: kanji, pattern: String(row.pattern || "").split(":")[0].trim(),
      ask: /\?\s*$/.test(en), no: /n't\b|\bnot\b|\bno\b|\bnobody\b|\bnothing\b|\bnever\b/i.test(en),
      words: en.toLowerCase().replace(/[^a-z' ]/g, " ").split(/\s+/).filter(Boolean)
    };
  }
  function overlap(a, b) { return Object.keys(a).filter(function (k) { return b[k]; }).length; }
  // Too close in meaning to be a wrong answer: the same words, near enough.
  function sameMeaning(a, b) {
    var A = {}, B = {};
    a.words.forEach(function (w) { A[w] = true; });
    b.words.forEach(function (w) { B[w] = true; });
    var shared = overlap(A, B), all = Object.keys(A).length + Object.keys(B).length - shared;
    return !all || shared / all >= 0.7;
  }
  function meaningChoices(row) {
    var casual = row.enNote === "casual", me = sentenceFeatures(row);
    var scored = [];
    (window.RaumeStudy.data.vocabularyTables || []).forEach(function (t) {
      t.rows.forEach(function (other) {
        if (other === row || !Array.isArray(other.tiles)) return;
        var f = sentenceFeatures(other);
        if (other.english === row.english || sameMeaning(me, f)) return;
        var score = 3 * overlap(me.pieces, f.pieces) + overlap(me.kanji, f.kanji) +
          (me.pattern && me.pattern === f.pattern ? 2 : 0) + (me.ask === f.ask ? 1 : 0) + (me.no === f.no ? 1 : 0) +
          ((other.enNote === "casual") === casual ? 1 : 0) + Math.random();
        scored.push({ en: other.english, score: score, f: f });
      });
    });
    scored.sort(function (a, b) { return b.score - a.score; });
    // From the closest six, two that don't mean the same as each other.
    var picked = [];
    shuffle(scored.slice(0, 6)).some(function (c) {
      if (!picked.some(function (p) { return sameMeaning(p.f, c.f); })) picked.push(c);
      return picked.length === MEANING_CHOICES - 1;
    });
    var choices = shuffle(picked.map(function (c) { return c.en; }).concat([row.english]));
    return { choices: choices, answer: choices.indexOf(row.english) };
  }
  var VERB_GRID_LABELS = ["present", "present negative", "past", "past negative"];
  // A sentence's pieces, its right orders and its verb's other forms are
  // shared with the English -> sentence review card (sentence-card.js).
  var SC = S.sentenceCard;
  var verbGrid = SC.verbGrid, tileSegments = SC.tileSegments, buildOrders = SC.orders, buildAnswers = SC.answers;
  var SENTENCE_MIN_TILES = 3;
  // The buttons' fixed order, and the ones a wrong choice is drawn from.
  var PARTICLE_ORDER = ["は", "が", "を", "に", "で", "へ", "と", "も", "の", "から", "まで", "より", "か"];
  var PARTICLE_COMMON = ["は", "が", "を", "に", "で", "と", "の", "も"];
  var PARTICLE_CHOICES = 6;
  // Which of a row's jp segments are blanks: a particle in PARTICLE_ORDER,
  // か only where it closes the sentence (nothing but punctuation after it).
  // A blank's particle, or its `alt` where both are natural Japanese for the
  // English (日本語が／は わかりません): a は / が the sentence alone can't
  // decide is never marked wrong.
  // What a blank's particle does in its sentence: its `why`, set by hand
  // per sentence in data/vocabulary.js (a word's particles[].role is per
  // word, not per sentence), or `altWhy` when the circle holds its `alt`.
  // A blank with none gets no note.
  var PARTICLE_WHY = {
    topic: "the topic", contrast: "the topic, set against others", subj: "the subject",
    obj: "what the verb acts on", gaobj: "what's liked, wanted, known or done well", exist: "what there is",
    time: "the time it happens", dest: "where to", dir: "toward", at: "where it is", onto: "where it's put",
    into: "what I get on", choice: "the choice", source: "who it's from", purpose: "what I go to do",
    place: "where it happens", means: "by what means", among: "the group chosen from", when: "when it happens",
    enough: "that will do", cause: "the cause", teform: "and (joins two descriptions)", adv: "makes 先 \u201cfirst\u201d",
    from: "the starting point", until: "until, as far as", because: "the reason", route: "the way along",
    and: "and", with: "together with", quote: "the words said or read", also: "also", neg: "with a negative: not any",
    permit: "with いい: it's all right to", forbid: "with いけない: not allowed", of: "joins two nouns",
    one: "the one (a thing)", casualq: "a casual question", q: "a question", than: "than", but: "but",
    soft: "but, softening what follows"
  };
  function particleOk(seg, got) { return !!got && (got === seg.p || got === seg.alt); }
  function particleBlanks(jp) {
    var out = [];
    jp.forEach(function (s, i) {
      if (!s.p || PARTICLE_ORDER.indexOf(s.p) === -1) return;
      if (s.p === "か") {
        var rest = jp.slice(i + 1).map(function (x) { return x.kanji || x.text || x.p || ""; }).join("");
        if (!/^[。？！?!\s]*$/.test(rest)) return;
      }
      out.push(i);
    });
    return out;
  }
  function sentencePool() {
    var tricky = {};
    var runs = window.RaumeStudy.flashcards.puzzleRuns;
    if (runs) runs.trickyWords(Infinity, 1).forEach(function (t) { tricky[t.id] = true; });
    var only = state.source === "tricky" ? state.trickyIds || [] : null;
    var out = [];
    (window.RaumeStudy.data.vocabularyTables || []).forEach(function (t) {
      t.rows.forEach(function (row) {
        if (!Array.isArray(row.tiles)) return;
        // A sentence whose Japanese the reader edited (js/vocab/word-edits.js)
        // no longer matches its pieces: it sits out of Build and Verb form,
        // which deal them, and still plays where only the sentence counts.
        var intact = row.tiles.join("") === row.jp.map(function (g) { return g.kanji || g.text || g.p || ""; }).join("");
        if (!intact && (state.exercise === "build" || state.exercise === "verbform")) return;
        var blanks = particleBlanks(row.jp);
        if (state.exercise === "particles" ? !blanks.length : state.exercise === "verbform" ? !row.mainVerb
          : state.exercise === "build" && row.tiles.length < SENTENCE_MIN_TILES) return;
        if (only && only.indexOf(row.id) === -1) return;
        // JLPT level: a sentence's is its grammar's or its hardest word's.
        if (!only && state.levels.length && state.levels.indexOf(String(row.jlpt || 0)) === -1) return;
        var casual = row.enNote === "casual";
        if ((state.register === "polite" && casual) || (state.register === "casual" && !casual)) return;
        // Only Build and Verb form deal the pieces.
        var segs = intact ? tileSegments(row) : null;
        if (!segs && (state.exercise === "build" || state.exercise === "verbform")) return;
        var V = window.RaumeStudy.vocab;
        out.push({
          id: row.id, clue: row.english, tiles: row.tiles, segs: segs, answer: row.tiles.join(""), answers: buildAnswers(row), orders: buildOrders(row), blanks: blanks, mainVerb: row.mainVerb || null,
          romaji: row.romaji, jp: row.jp, speak: (V.jpSpokenOf || V.jpReadingOf)(row.jp), tableId: t.id, weight: tricky[row.id] ? 2 : 1
        });
      });
    });
    if (state.exercise === "verbform") out = out.filter(function (s) { return (s.grid = verbGrid(s)); });
    return out;
  }
  function buildSentences(pool, limit) {
    var picked = weightedOrder(pool).slice(0, limit);
    return {
      placements: picked,
      questions: picked.map(function (s) {
        if (state.exercise === "verbform") return { word: s, grid: s.grid };
        if (state.exercise === "meaning") return { word: s, meaning: meaningChoices(window.RaumeStudy.vocab.rawRow(s.id)) };
        if (state.exercise === "particles") {
          var want = [];
          s.blanks.forEach(function (i) { if (want.indexOf(s.jp[i].p) === -1) want.push(s.jp[i].p); });
          var choices = want.concat(shuffle(PARTICLE_COMMON.filter(function (x) { return want.indexOf(x) === -1; })))
            .slice(0, Math.max(PARTICLE_CHOICES, want.length));
          choices.sort(function (a, b) { return PARTICLE_ORDER.indexOf(a) - PARTICLE_ORDER.indexOf(b); });
          return { word: s, choices: choices };
        }
        var order = s.tiles.map(function (t, i) { return i; });
        // Never dealt already in a right order (the same text counts).
        for (var tries = 0; tries < 8; tries++) {
          order = shuffle(order);
          if (s.answers.indexOf(order.map(function (i) { return s.tiles[i]; }).join("")) === -1) break;
        }
        return { word: s, order: order };
      })
    };
  }
  // The sentence with a <wbr> between its pieces: it wraps between phrases,
  // never inside a word (食 / べに), as the sentence tables do. A sentence
  // the reader edited no longer matches its pieces and wraps as it can.
  function phrased(s) { return s.segs ? window.RaumeStudy.vocab.phraseSegments({ jp: s.jp, tiles: s.tiles }) : s.jp; }
  // Each phrase then held whole (render.js), so no break slips in beside
  // a kanji's furigana either (土よう / 日).
  function phraseWrap(html) { return window.RaumeStudy.vocab.phraseWrap(html); }
  // `bare`: the Japanese alone, when the romaji and ▶ follow it anyway.
  function sentenceHtml(s, bare) {
    return '<span class="fc-sb-whole jpword" lang="ja">' + phraseWrap(rubyHtml(phrased(s))) + "</span>" +
      (bare ? "" : '<span class="fc-sb-romaji">' + esc(s.romaji) + "</span>");
  }
  function wireSentences(boardEl, countEl, p, saved) {
    // `queue`: the questions still to go -- a missed sentence goes back on
    // the end, once. `placed`: the bank indexes on the line, in order.
    var queue, at, score, missed, retried, placed, locked;
    var total = p.questions.length, prog = progressLine([total]);
    var CAPTION_MAX = 3, captioned = false;
    var particles = state.exercise === "particles", verbform = state.exercise === "verbform", meaning = state.exercise === "meaning", exercise = state.exercise;
    // Particles: `filled` holds each blank's choice (null while empty).
    var filled;
    function count() { setCount(countEl, Math.min(at + 1, total), total); }
    function q() { return queue[0]; }
    function tileHtml(cur, i, cls) {
      return '<button type="button" class="fc-sb-tile' + (cls || "") + '" data-t="' + i + '" lang="ja">' +
        '<span class="jpword">' + rubyHtml(cur.word.segs[i]) + "</span></button>";
    }
    // The sentence with its blanks: each a circle, as a Japanese worksheet
    // marks a particle to fill in, holding my choice; the one to fill next
    // is outlined in the tint. Once marked, every blank holds the right
    // particle in green -- the answer where the question was -- and a wrong
    // pick stays in front of it, small and struck through in apricot, as a
    // teacher's red pen leaves the mistake beside the fix.
    function blankLineHtml(cur, marked) {
      var next = filled.indexOf(null), held = "";
      var LEADING_PUNCT = /^[。、！？!?…」]+/;
      // A particle is never split, so it is still the row's own segment.
      var segs = phrased(cur.word), out = [], run = [];
      // The words between two blanks are set as one run, so a reading can
      // run on over the kana after its kanji (rubyHtml); a blank ends a run.
      function flush() { if (run.length) out.push(rubyHtml(run)); run = []; }
      segs.forEach(function (s, k) {
        if (s.wbr) { run.push(s); return; }
        var i = cur.word.jp.indexOf(s), b = i === -1 ? -1 : cur.word.blanks.indexOf(i);
        if (b === -1) {
          // Punctuation the blank before it already took.
          if (held && s.text) { var rest = s.text.slice(held.length); held = ""; if (rest) run.push({ text: rest }); return; }
          run.push(s);
          return;
        }
        flush();
        var got = filled[b], ok = marked && particleOk(s, got), cls = "fc-sp-blank" + (got ? " fc-sp-filled" : "");
        if (marked) cls += " fc-sp-right fc-ans-in";
        else if (b === next) cls += " fc-sp-next";
        var shown = marked && !ok ? s.p : got;
        // A 。 after the circle holds on to it: a line never starts with it.
        var after = segs[k + 1], punct = after && after.text ? (after.text.match(LEADING_PUNCT) || [""])[0] : "";
        held = punct;
        var role = marked && cur.word.blanks.length <= CAPTION_MAX ? PARTICLE_WHY[blankRole(cur, b).why] : "";
        var btn = '<button type="button" class="' + cls + '" data-b="' + b + '" aria-label="' +
          (marked ? "Blank " + (b + 1) + ": " + shown + (ok ? "" : got ? ", not " + got : ", the answer") + (role ? ", " + role : "") : got ? "Blank " + (b + 1) + ": " + got : "Blank " + (b + 1) + ", empty") + '"' + (marked ? " disabled" : "") + ">" +
          (marked && !ok && got ? '<s class="fc-sp-was">' + esc(got) + "</s>" : "") +
          '<span class="fc-sp-got">' + esc(shown || "") + "</span>" +
          (role ? '<span class="fc-sp-role" aria-hidden="true">' + esc(role) + "</span>" : "") + "</button>";
        out.push(punct ? '<span class="fc-sp-tail">' + btn + esc(punct) + "</span>" : btn);
      });
      flush();
      return phraseWrap(out.join(""));
    }
    // Once marked, a sentence of up to CAPTION_MAX blanks captions each
    // circle with what its particle does, in the room its line kept for
    // it from the start (.fc-sp-roomy) -- so nothing moves. Two captions
    // that would meet, or one past the line's edge, fall back to the one
    // line under the choices (particleWhyHtml).
    function drawBlanks(marked) {
      var line = boardEl.querySelector(".fc-sp-line");
      line.innerHTML = blankLineHtml(q(), marked);
      captioned = false;
      var caps = line.querySelectorAll(".fc-sp-role");
      if (!caps.length) return;
      // offset* ignore the circles' pop-in scale; the line is their offsetParent.
      var boxes = Array.prototype.map.call(caps, function (c) {
        var b = c.parentNode, w = c.offsetWidth, mid = b.offsetLeft + b.offsetWidth / 2;
        return { top: b.offsetTop, left: mid - w / 2, right: mid + w / 2 };
      });
      var fits = boxes.every(function (x, k) {
        return x.left >= 0 && x.right <= line.clientWidth && boxes.slice(k + 1).every(function (y) {
          return y.top !== x.top || y.left >= x.right + 6 || y.right <= x.left - 6;
        });
      });
      if (fits) captioned = true;
      else Array.prototype.forEach.call(caps, function (c) { c.remove(); });
    }
    function renderParticles(cur) {
      filled = cur.word.blanks.map(function () { return null; });
      captioned = false;
      boardEl.innerHTML =
        '<div class="fc-ls-card fc-sb-card">' +
        '<p class="fc-sb-clue">' + enHtml(cur.word.clue) + "</p>" +
        '<p class="fc-sp-line jpword' + (cur.word.blanks.length <= CAPTION_MAX ? " fc-sp-roomy" : "") + '" lang="ja" aria-label="The sentence, with its particles blank">' + blankLineHtml(cur, false) + "</p></div>" +
        '<div class="fc-sp-choices" role="group" aria-label="Particles">' + cur.choices.map(function (c) {
          return '<button type="button" class="fc-sb-tile fc-sp-choice" data-p="' + esc(c) + '" lang="ja">' + esc(c) + "</button>";
        }).join("") + "</div>" +
        '<div class="fc-ls-next-row fc-next-stack">' + answerSlotHtml(cur) + '<button type="button" class="fc-btn fc-kt-reveal fc-sb-reveal">Show answer</button>' +
        '<button type="button" class="fc-btn fc-btn-primary fc-btn-block fc-ls-next" hidden>Next</button></div>';
    }
    function checkParticles() {
      var cur = q();
      var right = cur.word.blanks.every(function (i, b) { return particleOk(cur.word.jp[i], filled[b]); });
      drawBlanks(true);
      if (right) {
        if (!retried[cur.word.id]) prog.mark(true);
        if (!retried[cur.word.id]) score++;
        showWhole(true);
        return;
      }
      miss();
    }
    // Verb form: the sentence with its verb a wide blank (filled with the
    // right form once answered), and the 2 × 2 grid of forms under the card.
    function verbLineHtml(cur, filledWith) {
      var mv = cur.word.mainVerb, span = mv.span || 1, out = [], run = [];
      // As in Particles: the words around the blank are each one run.
      function flush() { if (run.length) out.push(rubyHtml(run)); run = []; }
      cur.word.segs.forEach(function (segs, i) {
        // A line may break between phrases only, as in the tables
        // (render.js phraseSegments): never before a particle or an ending.
        var tiles = cur.word.tiles, utt = i && window.RaumeStudy.vocab.utteranceEnds(tiles[i - 1]);
        var wbr = utt || (i && !(segs[0] && segs[0].p) && !window.RaumeStudy.vocab.phraseJoins(tiles[i - 1], tiles[i]));
        if (i < mv.tile || i >= mv.tile + span) { if (wbr) run.push(utt ? { wbr: true, utt: true } : { wbr: true }); run = run.concat(segs); return; }
        if (i > mv.tile) return;
        flush();
        // The closing 。 holds on to the verb: a line never starts with it.
        out.push((utt ? "<wbr data-u>" : wbr ? "<wbr>" : "") + '<span class="fc-sp-tail"><span class="fc-sp-blank fc-vf-blank' + (filledWith ? " fc-sp-right fc-ans-in" : " fc-sp-next") + '" aria-label="' + (filledWith ? "The verb" : "Blank: the verb") + '">' +
          (filledWith ? rubyHtml(filledWith) : "") + "</span>" + esc(cur.grid.punct) + "</span>");
      });
      flush();
      return phraseWrap(out.join(""));
    }
    // A form as its stem in ink and its ending in the tint (.vf-end, as
    // in the word's panel): only the ending changes across the grid.
    function formChoiceHtml(segs, stem) {
      var lead = [], end = [], at = 0;
      segs.forEach(function (g) {
        var w = g.kanji || g.text || "";
        if (at + w.length <= stem || g.kanji) lead.push(g);
        else if (at >= stem) end.push(g);
        else { lead.push({ text: w.slice(0, stem - at) }); end.push({ text: w.slice(stem - at) }); }
        at += w.length;
      });
      return '<span class="vf-stem">' + rubyHtml(lead) + "</span>" + (end.length ? '<span class="vf-end">' + rubyHtml(end) + "</span>" : "");
    }
    function renderVerbForm(cur) {
      boardEl.innerHTML =
        '<div class="fc-ls-card fc-sb-card">' +
        '<p class="fc-sb-clue">' + enHtml(cur.word.clue) + "</p>" +
        '<p class="fc-sp-line jpword" lang="ja" aria-label="The sentence, with its verb blank">' + verbLineHtml(cur, null) + "</p></div>" +
        // The grid's two axes named in grey: do / don't across, now / past down.
        '<div class="fc-ls-choices fc-vf-grid" role="group" aria-label="Forms of the verb">' +
        '<span aria-hidden="true"></span><span class="fc-vf-axis fc-vf-axis-col" aria-hidden="true">Do</span><span class="fc-vf-axis fc-vf-axis-col" aria-hidden="true">Don’t</span>' +
        cur.grid.choices.map(function (segs, i) {
          return (i % 2 ? "" : '<span class="fc-vf-axis" aria-hidden="true">' + (i ? "Past" : "Now") + "</span>") +
            '<button type="button" class="fc-mt-tile fc-ls-choice fc-vf-choice" data-i="' + i + '" lang="ja" aria-label="' +
            esc(segs.map(function (g) { return g.kanji || g.text; }).join("") + ", " + VERB_GRID_LABELS[i]) + '">' +
            '<span class="jpword">' + formChoiceHtml(segs, cur.grid.stem) + "</span></button>";
        }).join("") + "</div>" +
        '<div class="fc-ls-next-row fc-next-stack">' + answerSlotHtml(cur) + '<button type="button" class="fc-btn fc-kt-reveal fc-sb-reveal">Show answer</button>' +
        '<button type="button" class="fc-btn fc-btn-primary fc-btn-block fc-ls-next" hidden>Next</button></div>';
    }
    function answerVerbForm(btn) {
      var cur = q(), right = btn ? +btn.dataset.i === cur.grid.answer : false, rightBtn = null;
      boardEl.querySelectorAll(".fc-vf-choice").forEach(function (b) {
        b.disabled = true;
        if (+b.dataset.i === cur.grid.answer) { b.classList.add("fc-mt-right"); rightBtn = b; }
      });
      if (btn && !right) btn.classList.add("fc-mt-wrong");
      answerFeel(rightBtn, btn);
      boardEl.querySelector(".fc-sp-line").innerHTML = verbLineHtml(cur, cur.grid.choices[cur.grid.answer]);
      if (right) {
        if (!retried[cur.word.id]) prog.mark(true);
        if (!retried[cur.word.id]) score++;
        showWhole(true);
        return;
      }
      miss();
    }
    // Meaning: the sentence in the white card every game's question sits
    // in, its speaker in a column of its own beside the first line; three
    // English choices under it, marked as Listening's are. No romaji, before or after: the furigana already give
    // every reading in kana.
    function renderMeaning(cur) {
      boardEl.innerHTML =
        '<div class="fc-ls-card fc-mn-q fc-mn-card" data-sentence="' + esc(cur.word.id) + '">' +
        '<p class="fc-sb-whole fc-mn-jp jpword" lang="ja">' + phraseWrap(rubyHtml(phrased(cur.word))) + "</p>" +
        (canSpeak() ? '<button type="button" class="fc-kt-say fc-sb-say fc-mn-say" aria-label="Hear it">' + SPEAKER_ICON + "</button>" : "") +
        "</div>" +
        '<div class="fc-ls-choices fc-mn-choices" role="group" aria-label="What it means">' + cur.meaning.choices.map(function (en, i) {
          return '<button type="button" class="fc-mt-tile fc-ls-choice fc-mn-choice" data-i="' + i + '">' + enHtml(en) + "</button>";
        }).join("") + "</div>" +
        '<div class="fc-ls-next-row"><button type="button" class="fc-btn fc-kt-reveal fc-sb-reveal">Show answer</button>' +
        '<button type="button" class="fc-btn fc-btn-primary fc-btn-block fc-ls-next" hidden>Next</button></div>';
    }
    function answerMeaning(btn) {
      var cur = q(), right = btn ? +btn.dataset.i === cur.meaning.answer : false, rightBtn = null;
      boardEl.querySelectorAll(".fc-mn-choice").forEach(function (b) {
        b.disabled = true;
        if (+b.dataset.i === cur.meaning.answer) { b.classList.add("fc-mt-right"); rightBtn = b; }
      });
      if (btn && !right) btn.classList.add("fc-mt-wrong");
      answerFeel(rightBtn, btn);
      if (right) {
        if (!retried[cur.word.id]) prog.mark(true);
        if (!retried[cur.word.id]) score++;
        showWhole(true);
        return;
      }
      miss();
    }
    function render() {
      var cur = q();
      count();
      placed = [];
      locked = false;
      if (particles) { renderParticles(cur); return; }
      if (meaning) { renderMeaning(cur); return; }
      if (verbform) { renderVerbForm(cur); return; }
      boardEl.innerHTML =
        '<div class="fc-ls-card fc-sb-card">' +
        '<p class="fc-sb-clue">' + enHtml(cur.word.clue) + "</p>" +
        '<div class="fc-sb-line" aria-label="My sentence"><div class="fc-sb-ghost" aria-hidden="true">' +
        cur.word.tiles.map(function (t, i) { return '<span class="fc-sb-tile fc-sb-ghost-tile" lang="ja"><span class="jpword">' + rubyHtml(cur.word.segs[i]) + "</span></span>"; }).join("") +
        '</div><div class="fc-sb-row"><span class="fc-sb-line-empty">Tap the pieces in order</span></div></div></div>' +
        SC.bankHtml(cur.word.segs, cur.order, function (i) { return tileHtml(cur, i); }) +
        '<div class="fc-ls-next-row fc-next-stack">' + answerSlotHtml(cur) + '<button type="button" class="fc-btn fc-kt-reveal fc-sb-reveal">Show answer</button>' +
        '<button type="button" class="fc-btn fc-btn-primary fc-btn-block fc-ls-next" hidden>Next</button></div>';
      reserveLines();
    }
    // The line keeps the whole sentence's height from the start, wrapped
    // as any order of the pieces could (sentence-card.js reserveLines).
    function reserveLines() { SC.reserveLines(boardEl.querySelector(".fc-sb-ghost")); }
    function drawLine() {
      var cur = q(), line = boardEl.querySelector(".fc-sb-row");
      line.innerHTML = placed.length
        ? placed.map(function (t, at) { return tileHtml(cur, t, " fc-sb-placed").replace('data-t="', 'data-at="' + at + '" data-t="'); }).join("")
        : '<span class="fc-sb-line-empty">Tap the pieces in order</span>';
      boardEl.querySelectorAll(".fc-sb-bank .fc-sb-tile").forEach(function (tile) {
        tile.disabled = placed.indexOf(+tile.dataset.t) !== -1;
      });
    }
    // The romaji and ▶ under the sentence (Meaning's card has had its ▶
    // from the start).
    // What blank b's particle does: the particle the circle shows (mine
    // where it was right, a は / が blank's `alt` included, else the
    // sentence's own) and its PARTICLE_WHY line, or none.
    function blankRole(cur, b) {
      var seg = cur.word.jp[cur.word.blanks[b]], p = particleOk(seg, filled[b]) ? filled[b] : seg.p;
      return { p: p, why: p === seg.p ? seg.why : seg.altWhy };
    }
    // Particles' rows on why, when the roles aren't captioned under their
    // circles: each blank's particle and what it does, one row each -- the
    // same dt/dd grid as a word panel's Particles section (.wp-particles).
    function particleWhyHtml(cur) {
      if (captioned) return "";
      var seen = {}, rows = [];
      cur.word.blanks.forEach(function (i, b) {
        var r = blankRole(cur, b), p = r.p, what = PARTICLE_WHY[r.why], key = p + r.why;
        if (!what || seen[key]) return;
        seen[key] = true;
        rows.push('<div><dt class="particle" lang="ja">' + esc(p) + "</dt><dd>" + esc(what) + "</dd></div>");
      });
      return rows.length ? '<dl class="fc-ss-why fc-ss-en-shown">' + rows.join("") + "</dl>" : "";
    }
    function romajiSayHtml(cur) {
      return '<span class="fc-sb-romaji">' + esc(cur.word.romaji) + "</span>" +
        (canSpeak() && !meaning ? '<button type="button" class="fc-kt-say fc-sb-say" aria-label="Hear it">' + SPEAKER_ICON + "</button>" : "");
    }
    // The romaji and ▶ an answer adds: under the choices, over Next, in
    // Build, Particles and Verb form (so nothing above them moves and the
    // card keeps no empty room). Meaning has none: its card already reads
    // as the whole sentence, furigana and all.
    function answerSlotHtml(cur) {
      return '<p class="fc-sb-answer" aria-live="polite" hidden>' + romajiSayHtml(cur).replace("<button ", '<button tabindex="-1" ') + "</p>";
    }
    // `reordered`: right, in another natural order than the table's -- the
    // table's order then shows too, so the romaji under it matches.
    function showWhole(right, reordered) {
      var cur = q();
      locked = true;
      var ans = boardEl.querySelector(".fc-sb-answer");
      // Whenever the line above already reads as the whole sentence -- a
      // right answer, Particles' and Verb form's filled blanks, a wrong
      // Build once its pieces have slid into order -- only the romaji and ▶
      // follow, never the Japanese again. Meaning adds nothing.
      if (ans) {
        ans.innerHTML = (reordered ? '<span class="fc-sb-answer-head">Also right, as written</span>' + sentenceHtml(cur.word, true) : "") + romajiSayHtml(cur) +
          (particles ? particleWhyHtml(cur) : "");
        ans.hidden = false;
      }
      boardEl.querySelectorAll(".fc-sb-tile").forEach(function (t) { t.disabled = true; });
      boardEl.querySelectorAll(".fc-vf-choice, .fc-mn-choice").forEach(function (b) { b.disabled = true; });
      // The card the answer filled in takes its state, as an answered
      // tile does: a teal or apricot edge and a ✓ or ✕ in its corner.
      if (particles || verbform) {
        boardEl.querySelector(".fc-sp-line").classList.add(right ? "fc-sb-right" : "fc-sb-wrong");
        var card = boardEl.querySelector(".fc-sb-card");
        card.classList.add(right ? "fc-sb-card-right" : "fc-sb-card-wrong");
        card.insertAdjacentHTML("beforeend", right ? MARK_RIGHT : MARK_WRONG);
      }
      boardEl.querySelector(".fc-sb-reveal").hidden = true;
      var nextBtn = boardEl.querySelector(".fc-ls-next");
      nextBtn.hidden = false;
      nextBtn.focus({ preventScroll: true });
    }
    // The right order closest to what I placed (the most pieces already
    // where it has them): the one the line marks against and slides into.
    function nearestOrder() {
      var cur = q(), best = null, bestHits = -1;
      cur.word.orders.forEach(function (o) {
        var hits = placed.filter(function (t, k) { return cur.word.tiles[t] === cur.word.tiles[o[k]]; }).length;
        if (hits > bestHits) { best = o; bestHits = hits; }
      });
      return best;
    }
    // Each placed piece takes a ✓ where it stands right and a ✕ where it
    // doesn't, as a teacher marks a line. Then, a beat later, every piece
    // slides to its place in the same line (a flex order, so nothing is
    // re-inserted and the marks don't draw again); a piece I never placed
    // (Show answer) pops in at its own place. The ✕ stays on what I had
    // wrong -- the red pen beside the fix.
    function settle(order) {
      var cur = q(), row = boardEl.querySelector(".fc-sb-row");
      var nodes = [].slice.call(row.querySelectorAll(".fc-sb-placed")), at = [], used = [];
      nodes.forEach(function (n, k) {
        var ok = k < order.length && cur.word.tiles[+n.dataset.t] === cur.word.tiles[order[k]];
        n.classList.add(ok ? "fc-sb-ok" : "fc-sb-off");
        n.insertAdjacentHTML("beforeend", ok ? MARK_RIGHT : MARK_WRONG);
        if (ok) { at[k] = n; used.push(n); }
      });
      var spare = cur.word.tiles.map(function (t, i) { return i; }).filter(function (i) { return placed.indexOf(i) === -1; });
      var empty = row.querySelector(".fc-sb-line-empty");
      if (empty) empty.remove();
      order.forEach(function (want, k) {
        if (at[k]) return;
        var text = cur.word.tiles[want], n = nodes.filter(function (m) { return used.indexOf(m) === -1 && cur.word.tiles[+m.dataset.t] === text; })[0];
        if (!n) {
          var i = spare.filter(function (s) { return cur.word.tiles[s] === text; })[0];
          spare.splice(spare.indexOf(i), 1);
          row.insertAdjacentHTML("beforeend", tileHtml(cur, i, " fc-sb-placed fc-sb-given"));
          n = row.lastElementChild;
        }
        at[k] = n; used.push(n);
      });
      var before = nodes.map(function (n) { return n.getBoundingClientRect(); });
      at.forEach(function (n, k) { n.classList.add("fc-sb-o" + k); });
      var css = getComputedStyle(document.documentElement);
      var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      nodes.forEach(function (n, k) {
        var a = n.getBoundingClientRect(), dx = before[k].left - a.left, dy = before[k].top - a.top;
        if (still || typeof n.animate !== "function" || (!dx && !dy)) return;
        n.animate([{ transform: "translate(" + dx + "px, " + dy + "px)" }, { transform: "none" }], {
          duration: parseFloat(css.getPropertyValue("--dur-push")) * 1000,
          delay: (parseFloat(css.getPropertyValue("--dur-slow")) + parseFloat(css.getPropertyValue("--dur-quick"))) * 1000,
          easing: css.getPropertyValue("--ease-decel").trim() || "ease-out", fill: "backwards"
        });
      });
    }
    function check() {
      var cur = q(), built = placed.map(function (t) { return cur.word.tiles[t]; }).join("");
      var right = cur.word.answers.indexOf(built) !== -1;
      var line = boardEl.querySelector(".fc-sb-line");
      if (right) {
        if (!retried[cur.word.id]) prog.mark(true);
        line.classList.add("fc-sb-right");
        settle(placed);
        if (!retried[cur.word.id]) score++;
        showWhole(true, built !== cur.word.answer);
        return;
      }
      line.classList.add("fc-sb-wrong");
      settle(nearestOrder());
      miss();
    }
    // A miss, built or asked for: the sentence comes back once at the end.
    function miss() {
      var cur = q();
      if (!retried[cur.word.id]) {
        prog.mark(false);
        missed.push(cur.word);
        retried[cur.word.id] = true;
        queue.push(cur);
      }
      showWhole(false);
    }
    function next() {
      queue.shift();
      at++;
      if (!queue.length) { finish(); return; }
      render();
    }
    boardEl.addEventListener("click", function (e) {
      if (sh.done) return;
      if (e.target.closest(".fc-ls-next")) { next(); return; }
      if (e.target.closest(".fc-sb-say")) { speakWord(q().word); return; }
      if (locked) return;
      if (e.target.closest(".fc-sb-reveal")) {
        if (verbform) { answerVerbForm(null); return; }
        if (meaning) { answerMeaning(null); return; }
        if (particles) drawBlanks(true);
        else settle(nearestOrder());
        miss();
        return;
      }
      if (meaning) {
        var en = e.target.closest(".fc-mn-choice");
        if (en && !en.disabled) answerMeaning(en);
        return;
      }
      if (verbform) {
        var form = e.target.closest(".fc-vf-choice");
        if (form && !form.disabled) answerVerbForm(form);
        return;
      }
      if (particles) {
        var blank = e.target.closest(".fc-sp-blank");
        if (blank) { filled[+blank.dataset.b] = null; drawBlanks(false); return; }
        var choice = e.target.closest(".fc-sp-choice");
        var at0 = filled.indexOf(null);
        if (choice && at0 !== -1) {
          filled[at0] = choice.dataset.p;
          drawBlanks(false);
          if (filled.indexOf(null) === -1) checkParticles();
        }
        return;
      }
      var back = e.target.closest(".fc-sb-placed");
      if (back) { placed.splice(+back.dataset.at, 1); drawLine(); return; }
      var tile = e.target.closest(".fc-sb-bank .fc-sb-tile");
      if (tile && !tile.disabled) {
        placed.push(+tile.dataset.t);
        drawLine();
        if (placed.length === q().word.tiles.length) check();
      }
    });
    function setup() { return "sentences|" + state.register + "|" + total + (exercise === "build" ? "" : "|" + exercise); }
    function finish() {
      var run = recordRun({ mode: "sentences", n: total, ms: sh.finish(), right: score,
        setup: setup(), missed: missed.map(function (s) { return s.id; }) });
      countEl.textContent = score + " / " + total;
      boardEl.innerHTML = '<div class="fc-mt-done" role="status">' +
        '<p class="fc-mt-done-time">' + score + " / " + total + "</p>" +
        accuracyStatsHtml("sentences", score, total, run) +
        (missed.length ? "" : '<p class="fc-mt-done-meta">Every sentence right first time</p>') +
        doneActionsHtml("fcSbAgain") + "</div>" +
        missedListHtml(particles || verbform || meaning ? "Sentences to try again" : "Sentences to build again", missed.map(function (s) {
          return '<li class="fc-sb-missed">' + sentenceHtml(s) + '<span class="fc-ls-missed-en">' + enHtml(s.clue) + "</span></li>";
        }));
      bindDoneActions("fcSbAgain");
    }
    function reset(saved) {
      queue = p.questions.slice(); at = 0; score = 0; missed = []; retried = {};
      prog.reset();
      if (saved) {
        queue = saved.queue.map(function (i) { return p.questions[i]; });
        at = saved.at; score = saved.score;
        missed = saved.missed.map(function (i) { return p.questions[i].word; });
        saved.retried.forEach(function (i) { retried[p.questions[i].word.id] = true; });
        prog.replay(saved.marks);
      }
      render();
    }
    // Kept at the next sentence: an answered one is done (a miss already
    // queued at the end).
    function snapshot() {
      var rest = locked ? queue.slice(1) : queue, idx = function (cur) { return p.questions.indexOf(cur); };
      var words = p.questions.map(function (cur) { return cur.word; });
      if (!rest.length || (!at && !locked)) return null;
      return { queue: rest.map(idx), at: at + (locked ? 1 : 0), score: score, marks: prog.list(),
        missed: missed.map(function (w) { return words.indexOf(w); }),
        retried: p.questions.map(function (cur, i) { return retried[cur.word.id] ? i : -1; }).filter(function (i) { return i >= 0; }) };
    }
    var sh = quizShell(boardEl, countEl, { mode: "sentences", snapshot: snapshot, total: total, unit: "sentence", verb: "finished", againId: "fcSbAgain",
      setup: setup, at: function () { return at; }, score: function () { return score; },
      answered: function () { return Math.min(at + (locked ? 1 : 0), total); }, missedIds: function () { return missed.map(function (w) { return w.id; }); }, reset: reset });
    sh.restart(saved);
    return sh.api(p);
  }

  // A table's name (my own, if I renamed it) and category.
  function tableInfo(id) {
    var t = (window.RaumeStudy.data.vocabularyTables || []).filter(function (x) { return String(x.id) === String(id); })[0];
    var custom = window.RaumeStudy.tableCustom && window.RaumeStudy.tableCustom.nameOf(id);
    return { name: custom || (t && t.title) || "another table", category: (t && t.category) || "" };
  }

  // A word's raw row in data/vocabulary.js (its adj, verbClass, forms).
  function rawRow(id) { return S.vocabIndex.getRawVocabRow ? S.vocabIndex.getRawVocabRow(id) : null; }

  // -----------------------------------------------------------------------
  // Word chain (しりとり) -- each word starts with the kana the one before
  // it ends on, and I type it: recall, not recognition. Romaji turns into
  // kana as I go (kanaRomaji.toKana, a Japanese keyboard's romaji input);
  // kana or kanji from a real Japanese keyboard work too. Any word in the
  // whole vocabulary counts, matched on its reading (katakana folded to
  // hiragana, ー read as the vowel it lengthens, so koohii is コーヒー) --
  // a small Words from pool rarely has a word for every kana; Words from
  // still picks the first word and the hints. The usual children's-game
  // rules: a final ー doesn't count (コーヒー ends on ひ), a final small
  // ゃゅょ counts as its big kana (でんしゃ ends on や), dakuten matter (か
  // is not が). In real しりとり a word ending in ん loses; here it carries
  // on from the kana before the ん (きっさてん → て), since about one word
  // in six ends on ん and recalling one shouldn't count as a miss. A link
  // is right made with no miss; a wrong try, a Hint or a Skip makes it
  // missed. Practice only.
  // -----------------------------------------------------------------------
  var CHAIN_MIN = 5;
  var SMALL_KANA = { "ぁ": "あ", "ぃ": "い", "ぅ": "う", "ぇ": "え", "ぉ": "お", "ゃ": "や", "ゅ": "ゆ", "ょ": "よ", "ゎ": "わ", "ゕ": "か", "ゖ": "け" };
  var VOWEL_ROWS = { "あ": "あかさたなはまやらわがざだばぱ", "い": "いきしちにひみりぎじぢびぴ", "う": "うくすつぬふむゆるぐずづぶぷ",
    "え": "えけせてねへめれげぜでべぺ", "お": "おこそとのほもよろをごぞどぼぽ" };
  function chainHead(reading) {
    var c = toHiragana(reading).charAt(0);
    return !c || SMALL_KANA[c] || c === "ー" || c === "ん" || c === "っ" ? null : c;
  }
  function chainTail(reading) {
    var h = toHiragana(reading).replace(/[ーん]+$/, "");
    var c = h.charAt(h.length - 1);
    return !c || c === "っ" ? null : SMALL_KANA[c] || c;
  }
  // A reading as one comparable key: hiragana, ー spelled out as its vowel.
  function chainKey(s) {
    var h = toHiragana(String(s || "")), out = "";
    for (var i = 0; i < h.length; i++) {
      var c = h[i];
      if (c !== "ー") { out += c; continue; }
      var prev = out.charAt(out.length - 1);
      prev = SMALL_KANA[prev] || prev;
      out += Object.keys(VOWEL_ROWS).filter(function (v) { return VOWEL_ROWS[v].indexOf(prev) !== -1; })[0] || "";
    }
    return out;
  }
  // Every word a typed link can be, by key, by written form and by first
  // kana; rebuilt whenever the vocabulary index is.
  var chainDict = null;
  function chainDictionary() {
    var index = vocabIndex();
    if (chainDict && chainDict.index === index) return chainDict;
    var d = { index: index, all: [], byKey: {}, byWritten: {}, byHead: {}, byId: {} };
    Object.keys(index).forEach(function (id) {
      var e = index[id];
      if (!e || e.kanji) return;
      // A particle (は, から, だけ) isn't a word to play in しりとり.
      var raw = rawRow(id);
      if (raw && Array.isArray(raw.jp) && raw.jp.length && raw.jp.every(function (s) { return s.p; })) return;
      var reading = String(e.jpReading || "").replace(/^〜/, "").trim();
      if (!KANA_ONLY.test(reading)) return;
      var head = chainHead(reading), tail = chainTail(reading);
      var clue = String(e.englishDisplay || "").split(" / ")[0].trim();
      if (!head || !tail || !clue) return;
      var written = firstForm(e.jpPlain);
      if (!/^[ぁ-ゖァ-ヶー一-龯々]+$/.test(written)) written = reading;
      var key = chainKey(reading);
      if ((d.byKey[key] || []).some(function (o) { return o.written === written; })) return;
      var w = { id: e.vocabId, answer: reading, written: written, clue: clue, note: String(e.englishNote || "").trim(), head: head, tail: tail, key: key, speak: e.jpSpoken || e.jpReading };
      d.all.push(w);
      d.byId[w.id] = w;
      (d.byKey[key] = d.byKey[key] || []).push(w);
      if (!d.byWritten[written]) d.byWritten[written] = w;
      (d.byHead[head] = d.byHead[head] || []).push(w);
    });
    chainDict = d;
    return d;
  }
  // A word that can carry on: something unused starts where it ends (else
  // the chain would be stuck after it).
  function canFollow(d, w, used) {
    return (d.byHead[w.tail] || []).some(function (o) { return o.key !== w.key && !used[o.key]; });
  }
  function buildTypedChain(pool, limit) {
    var d = chainDictionary(), none = {}, weights = {};
    pool.forEach(function (w) { weights[w.id] = w.weight || 1; });
    var starts = weightedOrder(pool.map(function (w) { return d.byId[w.id]; }).filter(function (w) { return w && canFollow(d, w, none); }),
      function (w) { return weights[w.id]; });
    if (!starts.length) return { start: null, placements: [] };
    var poolIds = {};
    pool.forEach(function (w) { poolIds[w.id] = true; });
    return { start: starts[0], links: Math.min(limit, Math.max(CHAIN_MIN, pool.length)), poolIds: poolIds, placements: [] };
  }
  // A chain word as it's written, kanji with their furigana, the kana the
  // chain runs on underlined: its first (where it carries on from the word
  // before) and the one it ends on (a final ん or ー skipped) -- in the
  // reading when that's furigana.
  function chainWordHtml(w, first) {
    var entry = vocabIndex()[w.id] || {};
    var box = document.createElement("span");
    box.innerHTML = w.written !== w.answer && entry.jpInlineHtml ? jpShownHtml(w.id, w.written) : esc(w.written);
    var kana = [];
    (function walk(el) {
      Array.prototype.forEach.call(el.childNodes, function (n) {
        if (n.nodeType === 3) Array.from(n.data).forEach(function (c, i) { if (/[ぁ-ゖァ-ヺー]/.test(c)) kana.push({ node: n, at: i, c: c }); });
        else if (n.nodeType === 1 && n.tagName !== "RB") walk(n);
      });
    })(box);
    var ends = kana.filter(function (k) { return k.c !== "ー"; });
    while (ends.length > 1 && /[んン]/.test(ends[ends.length - 1].c)) ends.pop();
    var marks = [];
    if (!first && ends.length) marks.push(ends[0]);
    if (ends.length && ends[ends.length - 1] !== marks[0]) marks.push(ends[ends.length - 1]);
    // Later one first, so the earlier one's offset still holds.
    marks.reverse().forEach(function (k) {
      var mid = k.node.splitText(k.at);
      mid.splitText(1);
      var u = document.createElement("u");
      mid.parentNode.replaceChild(u, mid);
      u.appendChild(mid);
    });
    return box.innerHTML.replace(/^〜/, "");
  }
  // One chip of the trail: the word (see chainWordHtml) over its English.
  function chainChipHtml(w, first, isNew) {
    return '<span class="fc-wc-chip' + (isNew ? " fc-wc-chip-new" : "") + '">' +
      '<span class="fc-wc-chip-w" lang="ja">' + chainWordHtml(w, first) + "</span>" +
      '<span class="fc-wc-chip-en">' + enHtml(w.clue) + "</span></span>";
  }
  // A row's meanings, one by one: its English split at the commas between
  // them, never at one inside brackets ("one pair (of shoes, socks)").
  function meaningList(english) {
    var out = [], depth = 0, cur = "";
    Array.from(String(english || "")).forEach(function (c) {
      if (c === "(" || c === "（") depth++;
      if (c === ")" || c === "）") depth = Math.max(0, depth - 1);
      if ((c === "," || c === "，") && !depth) { out.push(cur); cur = ""; } else cur += c;
    });
    out.push(cur);
    return out.map(function (m) { return m.trim(); }).filter(Boolean);
  }
  // H anywhere else on the game (not in a field or a menu): the one
  // listener, for whichever chain is on screen.
  var chainHintKeyWired = false;
  function wireChainHintKey() {
    if (chainHintKeyWired) return;
    chainHintKeyWired = true;
    document.addEventListener("keydown", function (e) {
      var panel = currentPanel;
      if ((e.key !== "h" && e.key !== "H") || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      if (!panel || !panel.isConnected || panel.closest("[hidden]") || !state || !state.started || state.mode !== "wordchain" || !activeGame || !activeGame.hint) return;
      var f = document.activeElement;
      if (f && (/^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName) || f.isContentEditable || (f.closest && f.closest(".section-menu, [role=dialog]")))) return;
      e.preventDefault();
      activeGame.hint();
    });
  }
  var WC_RULES = "A particle (は, から) is not a word here. A word ending in ー counts its kana before it (コーヒー → ひ), a final small ゃゅょ counts as its big kana (でんしゃ → や), and か is not が. In real しりとり a word ending in ん loses; here it carries on from the kana before it (きっさてん → て).";
  function wireTypedChain(boardEl, countEl, p, saved) {
    var d = chainDictionary(), kr = window.RaumeStudy.kanaRomaji;
    var at, trail, used, score, missed, help, linkMissed, hinted, game = 0, startedAt, pausedMs, pausedAt, done, locked;
    var total = p.links, prog = progressLine([total]);
    var field, msg, needEl, trailEl, kata = false, pendN = "", shownN = "", hintHtml = "";
    function last() { return trail[trail.length - 1]; }
    function count() { setCount(countEl, Math.min(at + 1, total), total); }
    function render() {
      boardEl.innerHTML =
        '<div class="fc-wc-trail" aria-label="The chain so far">' + trail.map(function (w, i) { return chainChipHtml(w, !i, false); }).join("") + "</div>" +
        '<div class="fc-ls-card fc-ss-card fc-wc-need">' +
        '<button type="button" class="fc-wc-info" aria-label="Word chain rules" aria-expanded="false">' + INFO_ICON + "</button>" +
        '<p class="fc-xw-tip-pop fc-wc-rules" role="note" hidden>' + WC_RULES + "</p>" +
        '<p class="fc-ss-count">Starts with</p><p class="fc-wc-kana" lang="ja"></p></div>' +
        '<div class="fc-wc-entry"><form class="fc-wc-form" autocomplete="off"><input class="fc-wc-field" type="text" lang="ja" aria-label="The next word, in romaji or kana"' +
        ' autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go">' +
        '<span class="seg fc-wc-script" role="group" aria-label="Type in">' +
        '<button type="button" class="fc-wc-kana-btn" data-kata="0" lang="ja" aria-label="Hiragana" aria-pressed="' + !kata + '">あ</button>' +
        '<button type="button" class="fc-wc-kana-btn" data-kata="1" lang="ja" aria-label="Katakana" aria-pressed="' + kata + '">ア</button></span>' +
        '<button type="submit" class="fc-wc-go" aria-label="Answer">' + window.RaumeStudy.shared.SEND_ICON + "</button></form>" +
        '<button type="button" class="done-btn fc-xw-word fc-wc-hint" id="fcXwHint" title="A word that would work (H)">Hint</button></div>' +
        '<p class="fc-wc-msg" aria-live="polite"></p>';
      field = boardEl.querySelector(".fc-wc-field");
      msg = boardEl.querySelector(".fc-wc-msg");
      needEl = boardEl.querySelector(".fc-wc-kana");
      trailEl = boardEl.querySelector(".fc-wc-trail");
      showNeed();
    }
    function showNeed() {
      var w = last();
      count();
      // The word the kana comes from is the trail's last chip (its last
      // kana underlined, its English under it), scrolled into view.
      needEl.textContent = w.tail;
      trailEl.scrollLeft = trailEl.scrollWidth;
    }
    // The line under the field: what just happened, then a hint on its
    // own line, which stays until the link is made -- a wrong try never
    // takes it away.
    function say(text, cls) {
      msg.className = "fc-wc-msg" + (cls ? " " + cls : "");
      msg.innerHTML = text + (hintHtml ? '<span class="fc-wc-msg-tip">' + hintHtml + "</span>" : "");
    }
    function typedKana(final) { return kr.toKana(field.value.trim(), final); }
    function miss(text) {
      say(text, "fc-wc-msg-bad");
      linkMissed = true;
      var form = field.parentNode;
      form.classList.remove("fc-wc-shake");
      void form.offsetWidth;
      form.classList.add("fc-wc-shake");
    }
    // Answer with what's typed: its reading, or a written form typed with
    // a Japanese keyboard's own conversion. The trail shows the word as
    // it's written (kanji and all).
    function answer() {
      if (locked || done) return;
      var need = last().tail, typed = field.value.trim();
      if (!typed) return;
      var kana = typedKana(true);
      var list = d.byWritten[typed] ? [d.byWritten[typed]] : (d.byKey[chainKey(kana)] || []);
      var head = list.length ? list[0].head : chainHead(kana);
      if (head !== need) { miss("Needs to start with <span lang=\"ja\">" + esc(need) + "</span>"); return; }
      if (!list.length) { miss("Not one of my words"); return; }
      var word = list.filter(function (w) { return !used[w.key]; })[0] || list[0];
      if (used[word.key]) { miss("Already in the chain"); return; }
      if (at + 1 < total && !canFollow(d, word, used)) {
        miss("No word starts with <span lang=\"ja\">" + esc(word.tail) + "</span> after it — try another"); return;
      }
      link(word, false);
    }
    function link(word, skipped) {
      used[word.key] = true;
      trail.push(word);
      trailEl.insertAdjacentHTML("beforeend", chainChipHtml(word, false, true));
      at++;
      if (!linkMissed && !skipped) score++;
      else missed.push(word);
      prog.mark(!linkMissed && !skipped);
      hintHtml = "";
      // The card under the trail now shows the word and its English; the
      // line only says when it was a skip.
      say(skipped ? "Skipped" : "");
      linkMissed = false; hinted = null; hintStep = 0;
      field.value = "";
      var stuck = !(d.byHead[word.tail] || []).some(function (o) { return !used[o.key]; });
      if (at >= total || stuck) {
        locked = true;
        var thisGame = game;
        setTimeout(function () { if (thisGame === game && boardEl.isConnected) finish(); }, 900);
        return;
      }
      showNeed();
      field.focus({ preventScroll: true });
    }
    // One word that would carry on, Words from's first.
    function validWord() {
      var need = last().tail, rest = at + 1 < total;
      var ok = (d.byHead[need] || []).filter(function (w) { return !used[w.key]; });
      var going = ok.filter(function (w) { return !rest || canFollow(d, w, used); });
      if (going.length) ok = going;
      var mine = ok.filter(function (w) { return p.poolIds[w.id]; });
      return shuffle(mine.length ? mine : ok)[0] || null;
    }
    // Hint in steps, on the same button: the English of a word that would
    // work (its first meaning), then its other meanings and its grey note
    // -- other ways into the same word, all from the row itself, a step
    // only a row with more to say gets -- then the word itself to type in.
    // One help either way -- the link is already a miss.
    var hintStep = 0;
    function hint() {
      if (locked || done || pausedAt !== null) return;
      var more = hinted ? meaningList(hinted.clue).slice(1) : [];
      if (!hinted) {
        hinted = validWord();
        if (!hinted) return;
        help++;
        linkMissed = true;
        hintStep = 1;
        var all = meaningList(hinted.clue), extra = all.length > 1 || hinted.note;
        hintHtml = '<span class="fc-wc-msg-hint">Hint: ' + esc(all[0] || hinted.clue) + '</span> <span class="fc-wc-msg-more">· Hint again ' +
          (extra ? "for more" : "shows the word") + "</span>";
      } else if (hintStep === 1 && (more.length || hinted.note)) {
        hintStep = 2;
        hintHtml = '<span class="fc-wc-msg-hint">Hint: ' + esc(meaningList(hinted.clue)[0]) +
          (more.length ? " · also " + esc(more.join(", ")) : "") + "</span>" +
          (hinted.note ? ' <span class="fc-wc-msg-note">' + esc(hinted.note) + "</span>" : "") +
          ' <span class="fc-wc-msg-more">· Hint again shows the word</span>';
      } else {
        hintStep = 3;
        hintHtml = '<span class="fc-wc-msg-hint">Word: <span lang="ja">' + jpShownHtml(hinted.id, hinted.written) + "</span>" +
          " · " + esc(hinted.clue) + '</span> <span class="fc-wc-msg-more">— type it to go on</span>';
      }
      say("");
      field.focus({ preventScroll: true });
    }
    function skip() {
      if (locked || done || pausedAt !== null) return;
      var w = hinted || validWord();
      if (w) link(w, true);
    }
    // Romaji at the end of the field turns into kana as it's typed, in the
    // script the あ | ア switch picks. A trailing n shows as ん at once
    // (the field never holds a stray letter) but is still an n to the next
    // key, so "na" after it reads な.
    boardEl.addEventListener("input", function (e) {
      if (!e.target.classList.contains("fc-wc-field") || e.isComposing) return;
      var v = field.value;
      if (pendN && v.length > shownN.length && v.indexOf(shownN) === 0) v = shownN.slice(0, -1) + pendN + v.slice(shownN.length);
      pendN = shownN = "";
      var m = /^(.*?)([a-zA-Z'-]*)$/.exec(v), conv = kr.toKana(m[2], false), tail = /n+$/.exec(conv);
      if (tail) { pendN = tail[0]; conv = conv.slice(0, -pendN.length) + "ん"; }
      if (kata) conv = toKatakana(conv);
      conv = m[1] + conv;
      if (pendN) shownN = conv;
      if (conv !== field.value) field.value = conv;
    });
    boardEl.addEventListener("click", function (e) {
      if (e.target.closest(".fc-wc-hint")) { hint(); return; }
      var b = e.target.closest(".fc-wc-kana-btn");
      if (!b) return;
      kata = b.getAttribute("data-kata") === "1";
      boardEl.querySelectorAll(".fc-wc-kana-btn").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      field.focus({ preventScroll: true });
    });
    // On a phone the keyboard takes half the screen, and iOS scrolls only
    // as far as the field -- slicing through the large title. While I type,
    // the game's toolbar row goes to the top instead, under the compact
    // title, with the trail, the card and the field below it, clear of the
    // keyboard. The board gets the room to scroll that far (fc-wc-typing),
    // all of it behind the keyboard.
    var phone = window.matchMedia && window.matchMedia("(max-width: 640px) and (pointer: coarse)");
    var typingOff = null;
    function toolbarToTop() {
      var bar = boardEl.parentNode && boardEl.parentNode.querySelector(".fc-xw-actions");
      if (bar && boardEl.classList.contains("fc-wc-typing")) bar.scrollIntoView({ block: "start" });
    }
    boardEl.addEventListener("focusin", function (e) {
      if (!e.target.classList.contains("fc-wc-field") || !phone || !phone.matches) return;
      clearTimeout(typingOff);
      if (boardEl.classList.contains("fc-wc-typing")) return;
      boardEl.classList.add("fc-wc-typing");
      requestAnimationFrame(toolbarToTop);
      // Once more when the keyboard has finished rising: iOS may have
      // scrolled after me.
      var vv = window.visualViewport;
      if (vv) {
        var settle = function () { vv.removeEventListener("resize", settle); toolbarToTop(); };
        vv.addEventListener("resize", settle);
        setTimeout(function () { vv.removeEventListener("resize", settle); }, 1000);
      }
    });
    // Hint and the script switch hand focus straight back: only a blur
    // that lasts gives the room back.
    boardEl.addEventListener("focusout", function (e) {
      if (!e.target.classList.contains("fc-wc-field")) return;
      clearTimeout(typingOff);
      typingOff = setTimeout(function () {
        if (!field || document.activeElement !== field) boardEl.classList.remove("fc-wc-typing");
      }, 300);
    });
    // Keep the keyboard up while switching script or taking a hint.
    boardEl.addEventListener("mousedown", function (e) { if (e.target.closest(".fc-wc-kana-btn, .fc-wc-hint")) e.preventDefault(); });
    // H for Hint from a keyboard -- a capital H while typing in the field,
    // where a small h is romaji.
    boardEl.addEventListener("keydown", function (e) {
      if (e.key === "H" && !e.metaKey && !e.ctrlKey && !e.altKey && e.target === field && !e.isComposing) { e.preventDefault(); hint(); }
    });
    wireChainHintKey();
    boardEl.addEventListener("submit", function (e) { e.preventDefault(); answer(); field.focus({ preventScroll: true }); });
    boardEl.addEventListener("click", function (e) {
      var info = e.target.closest(".fc-wc-info"), pop = boardEl.querySelector(".fc-wc-rules");
      if (info) { pop.hidden = !pop.hidden; info.setAttribute("aria-expanded", String(!pop.hidden)); return; }
      if (pop && !pop.hidden) { pop.hidden = true; boardEl.querySelector(".fc-wc-info").setAttribute("aria-expanded", "false"); }
    });
    function setup() { return setupKey(total, "kana|type"); }
    // The finished chain, under the result card: an iOS inset-grouped
    // list, one row per word in order -- a tile saying how the link went
    // (start / right / missed: glyph and colour), the word with its furigana
    // over its romaji, the English trailing.
    var WC_TILE = {
      start: ["slate", "First word", '<path d="M5 15V3.5M5 4h8.5l-2 3 2 3H5"/>'],
      right: ["green", "Right", '<path d="m4 9.5 3.2 3.2L14 5.5"/>'],
      missed: ["amber", "Missed", '<path d="M9 4v6.5"/><path d="M9 14h.01"/>']
    };
    function chainLineHtml() {
      return '<h3 class="help-head fc-wc-chain-head">My chain</h3><ol class="fc-wc-chain">' + trail.map(function (w, i) {
        var how = i === 0 ? "start" : missed.indexOf(w) >= 0 ? "missed" : "right", t = WC_TILE[how], entry = vocabIndex()[w.id] || {};
        return '<li class="fc-wc-chain-' + how + '"><span class="set-tile fc-wc-chain-tile" data-tile="' + t[0] + '">' +
          '<svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + t[2] + "</svg>" +
          '<span class="visually-hidden fc-wc-chain-tag">' + t[1] + "</span></span>" +
          '<span class="fc-wc-chain-word"><span class="fc-wc-chain-jp" lang="ja">' + chainWordHtml(w, i === 0) + "</span>" +
          '<span class="fc-wc-chain-ro">' + esc(String(entry.romajiDisplay || "").split(" / ")[0]) + "</span></span>" +
          '<span class="fc-wc-chain-en">' + enHtml(w.clue) + "</span></li>";
      }).join("") + "</ol>";
    }
    function finish() {
      done = true;
      document.getElementById("fcMtPause").disabled = true;
      var run = recordRun({ mode: "wordchain", n: at, ms: Date.now() - startedAt - pausedMs, right: score, help: help,
        setup: setup(), missed: missed.map(function (w) { return w.id; }) });
      countEl.textContent = score + " / " + at;
      countEl.classList.add("fc-ws-count-done");
      boardEl.innerHTML = '<div class="fc-mt-done" role="status">' +
        '<p class="fc-mt-done-time">' + score + " / " + at + "</p>" +
        accuracyStatsHtml("wordchain", score, at, run) + doneActionsHtml("fcWcAgain") + "</div>" + chainLineHtml();
      bindDoneActions("fcWcAgain");
    }
    function pause() {
      if (done || pausedAt !== null || !boardEl.isConnected) return;
      pausedAt = Date.now();
      showPauseCard(boardEl, score + " right so far", {
        resume: function () { pausedMs += Date.now() - pausedAt; pausedAt = null; hidePauseCard(boardEl); if (field) field.focus({ preventScroll: true }); },
        restart: restart,
        end: endEarly
      });
    }
    // Stopped part-way: the links I made count (see Listening's).
    function endEarly() {
      done = true;
      document.getElementById("fcMtPause").disabled = true;
      if (at) recordRun({ mode: "wordchain", n: at, ms: (pausedAt || Date.now()) - startedAt - pausedMs, right: score, help: help,
        setup: setup(), missed: missed.map(function (w) { return w.id; }), ended: true });
      countEl.classList.add("fc-ws-count-done");
      boardEl.classList.remove("fc-mt-paused");
      boardEl.innerHTML = '<div class="fc-mt-done" role="status">' +
        '<p class="fc-mt-done-time">' + score + " / " + at + "</p>" +
        '<p class="fc-mt-done-meta">Ended after ' + at + " of " + total + " links</p>" +
        '<p class="fc-mt-done-note">' + (at ? "The " + at + (at === 1 ? " link" : " links") + " I made" + (at === 1 ? " counts" : " count") + " in my stats."
          : "No link made, so nothing is counted.") + "</p>" +
        doneActionsHtml("fcWcAgain") + "</div>";
      bindDoneActions("fcWcAgain");
    }
    // The same first word, from the top -- or, for a kept game, its chain
    // so far (`from`).
    function restart(from) {
      game++;
      hidePauseCard(boardEl);
      at = 0; trail = [p.start]; used = {}; used[p.start.key] = true; score = 0; missed = []; help = 0;
      linkMissed = false; hinted = null; hintStep = 0; hintHtml = ""; startedAt = Date.now(); pausedMs = 0; pausedAt = null; done = false; locked = false;
      prog.reset();
      if (from) {
        trail = from.trail.map(function (id) { return d.byId[id]; }).filter(Boolean);
        if (trail[0] !== p.start) trail = [p.start];
        trail.forEach(function (w) { used[w.key] = true; });
        at = trail.length - 1; score = from.score; help = from.help;
        missed = from.missed.map(function (id) { return d.byId[id]; }).filter(Boolean);
        startedAt = Date.now() - from.ms;
        prog.replay(from.marks);
      }
      var pb = document.getElementById("fcMtPause");
      if (pb) pb.disabled = false;
      countEl.classList.remove("fc-ws-count-done");
      render();
    }
    restart(saved);
    return gameApi({ restart: function () { restart(); }, pause: pause, hint: hint, skip: skip, snapshot: function () {
      if (done || locked || !at) return null;
      return { trail: trail.map(function (w) { return w.id; }), missed: missed.map(function (w) { return w.id; }), score: score, help: help,
        marks: prog.list(), ms: (pausedAt || Date.now()) - startedAt - pausedMs };
    } }, "wordchain", p);
  }

  // -----------------------------------------------------------------------
  // State + rendering. Purely a play/print utility -- nothing here persists
  // across a reload; regenerating is free. What's typed into the grid lives
  // only in the live <input> elements, not in this state object -- every
  // path that changes state.puzzle (New puzzle, or a control) tears the grid
  // down and rebuilds it anyway, so there's nothing to carry over.
  // -----------------------------------------------------------------------
  // Games start on Japanese -- each word as it's written, furigana over any
  // kanji -- so a round reads the real script and romaji stays the crutch
  // one tap away. Puzzles start on Hiragana: a romaji grid practises
  // spelling romaji, not Japanese. A grid needs one script for its words to
  // cross, so バナナ reads ばなな there, as in a Japanese puzzle book's
  // all-kana grid. A choice I've made is remembered over either default.
  // Puzzles (grids to solve) and Games (timed / scored rounds) are two
  // tabs drawn by this one module, each keeping its own settings and its
  // current puzzle or game; `state` is whichever tab is showing.
  //
  // Each tab opens on its setup screen -- which puzzle or game, the words,
  // the script, how many -- and play starts with Start (`started`). The
  // choices are remembered on this device for next time (SETUP_KEY); the
  // puzzle itself still isn't.
  var SETUP_KEY = "raume-games-setup";
  var SETUP_FIELDS = ["mode", "source", "tables", "lessons", "levels", "script", "size", "register", "exercise", "layout", "wsWrite", "wsFurigana", "numbers"];
  var LEVEL_OPTS = [["", "All"], ["5", "N5"], ["4", "N4"], ["3", "N3"], ["2", "N2"], ["1", "N1"], ["0", "Not on the lists"]];
  // The ticked levels, easiest first; every level ticked is the same as All.
  function cleanLevels(list) {
    var on = {};
    (Array.isArray(list) ? list : []).forEach(function (v) { if (/^[0-5]$/.test(String(v))) on[String(v)] = true; });
    var out = ["5", "4", "3", "2", "1", "0"].filter(function (v) { return on[v]; });
    return out.length === 6 ? [] : out;
  }
  function levelsLabel() {
    return state.levels.length ? state.levels.map(function (v) { return v === "0" ? "Not on the lists" : "N" + v; }).join(" + ") : "All";
  }
  function loadSetup(kind) {
    try { return (JSON.parse(localStorage.getItem(SETUP_KEY)) || {})[kind] || {}; } catch (e) { return {}; }
  }
  function saveSetup() {
    try {
      var all = JSON.parse(localStorage.getItem(SETUP_KEY)) || {}, mine = {};
      SETUP_FIELDS.forEach(function (k) { mine[k] = state[k]; });
      if (mine.source === "tricky") { mine.source = "flashcards"; mine.tables = []; mine.lessons = {}; } // a one-off from Stats
      all[state.kind] = mine;
      localStorage.setItem(SETUP_KEY, JSON.stringify(all));
    } catch (e) { /* private mode: just not remembered */ }
  }
  function freshState(kind) {
    var st = { kind: kind, source: "flashcards", tables: [], levels: [], tablesOpen: false, mode: kind === "games" ? "match" : "crossword",
      script: kind === "games" ? "native" : "hiragana", size: 15, register: "both", exercise: "build", numbers: "all", puzzle: null, poolCount: 0, notes: "", wsNotes: {}, started: false };
    var saved = loadSetup(kind);
    var modes = MODE_OPTS.map(function (o) { return o[0]; });
    if (modes.indexOf(saved.mode) !== -1 && (PUZZLE_MODES.indexOf(saved.mode) !== -1) === (kind === "puzzles")) st.mode = saved.mode;
    if (saved.source === "table" && Array.isArray(saved.tables) && saved.tables.length) { st.source = "table"; st.tables = saved.tables.map(String); }
    st.lessons = {};
    if (saved.lessons && typeof saved.lessons === "object") st.tables.forEach(function (id) {
      var ls = Array.isArray(saved.lessons[id]) ? saved.lessons[id].map(String).filter(function (n) { return /^\d{1,2}$/.test(n); }) : [];
      if (ls.length) st.lessons[id] = ls;
    });
    st.levels = cleanLevels(Array.isArray(saved.levels) ? saved.levels : saved.level ? [saved.level] : []);
    if (SCRIPT_OPTS.some(function (o) { return o[0] === saved.script; })) st.script = saved.script;
    if (typeof saved.size === "number" && saved.size > 0) st.size = saved.size;
    if (REGISTER_OPTS.some(function (o) { return o[0] === saved.register; })) st.register = saved.register;
    if (EXERCISE_OPTS.some(function (o) { return o[0] === saved.exercise; })) st.exercise = saved.exercise;
    if (NUMBER_SETS.some(function (o) { return o[0] === saved.numbers; })) st.numbers = saved.numbers;
    st.wsWrite = saved.wsWrite === true;
    st.wsFurigana = saved.wsFurigana !== false;
    st.layout = st.mode === "arroword" || (st.mode !== "crossword" && saved.layout === "arrows") ? "arrows" : "numbered";
    st.size = Math.min(st.size, sizeMax(st.mode));
    return st;
  }
  // Filled in at the end of this file: MODE_OPTS and SCRIPT_OPTS come later.
  var states = {};
  var state = null;
  var currentPanel = null;
  // The puzzle currentPanel was built for (null on the setup screen).
  var panelPuzzle = null;

  // A redraw this file asks for (New puzzle, a setting, Start) builds the
  // tab afresh; any other -- a sync landing, the sign-in refreshing as I
  // come back to the app -- keeps the puzzle or game on screen (keep()).
  var ownRedraw = false;
  function rerender() { ownRedraw = true; S.render(); }

  // "Japanese" is the word as it's written -- kanji and all (水, 食べる,
  // ビール) -- in Match and Word search. A crossword square would need a
  // whole kanji typed through the keyboard's conversion, and words rarely
  // share one to cross on, so the grid styles offer the kana scripts only.
  // null when the row has no clean written form to show.
  function isGridMode() { return state.mode === "crossword" || state.mode === "arroword"; }

  // A word search stacks its list under the grid at every width, the words
  // A–Z in as many columns as fit, up to three, reading down each column
  // (fitWordList): a column needs WS_COL, or WS_COL_FIELD while each word
  // carries its field.
  var WS_COL = 200, WS_COL_FIELD = 300;
  // A crossword's grid is sized from the room it really has, never past it
  // (fitGrid): a landscape window puts it in a column beside the clues and
  // fills that column's height; a portrait one fills the width up to 58% of
  // the screen's height, the lists in two columns under it; a phone fills
  // the width, one list under it. The squares stop at GRID_MAX (a short
  // grid on a big screen) and shrink to GRID_MIN before the grid scrolls
  // sideways. An arroword square under ARROW_MIN can't hold 11px clue text:
  // it shows its arrow alone, and the clues are listed under the grid.
  var GRID_MAX = 96, GRID_MIN = 22, ARROW_MIN = 50, LIST_MIN = 300;
  // The sizes go into one constructed sheet, so nothing carries a style=""
  // attribute (CSP); without one the CSS's own 40px squares stand.
  var gridSheet = null;
  function sizeSheet(css) {
    if (gridSheet === null) {
      gridSheet = false;
      if ("adoptedStyleSheets" in document && typeof CSSStyleSheet === "function") {
        try { gridSheet = new CSSStyleSheet(); document.adoptedStyleSheets = document.adoptedStyleSheets.concat([gridSheet]); } catch (e) { gridSheet = false; }
      }
    }
    if (gridSheet) gridSheet.replaceSync(css);
  }
  function fitGrid(el) {
    var rows = Number(el.dataset.rows), cols = Number(el.dataset.cols), w = el.clientWidth;
    var wide = w > 640 && window.innerWidth > window.innerHeight, tall = w > 640 && !wide;
    el.classList.toggle("fc-xw-wide", wide);
    el.classList.toggle("fc-xw-tall", tall);
    // An arroword's clue line sits over its notes beside the grid on a
    // landscape window (it has no list there), over the grid otherwise.
    var line = el.querySelector(".fc-xw-current"), main = el.querySelector(".fc-xw-main"), side = el.querySelector(".fc-xw-side");
    if (el.classList.contains("fc-xw-puzzle-arroword") && line) {
      var home = wide ? side : main;
      if (line.parentNode !== home) home.insertBefore(line, home.firstChild);
    }
    // The puzzle runs to the foot of the screen: the lists scroll inside
    // what's left, and the keyboard only ever covers them.
    var top = el.getBoundingClientRect().top + window.scrollY;
    var height = Math.max(320, window.innerHeight - top - (wide ? 24 : 16));
    // Landscape: the grid's column is 1.6 to the clues' 1, and may take more
    // of the width (the clues keep LIST_MIN) where the screen's height lets
    // the squares grow -- no empty band under a grid that could be bigger.
    var colW = wide ? w - 32 - LIST_MIN : w, lineH = wide && line && line.parentNode === main ? line.offsetHeight + 10 : 0, cell;
    function sizes() {
      cell = Math.floor((colW - 1 - cols) / cols);
      if (wide) cell = Math.min(cell, Math.floor((height - lineH - 1 - rows) / rows));
      else if (tall) cell = Math.min(cell, Math.floor((window.innerHeight * 0.58 - 1 - rows) / rows));
      cell = Math.max(GRID_MIN, Math.min(GRID_MAX, cell));
      // The clue number keeps to its corner and the kana steps down clear
      // of it in a small square.
      var num = cell >= 44 ? 12 : cell >= 36 ? 10 : 8;
      var gridCol = Math.max(Math.floor((w - 32) * 1.6 / 2.6), cell * cols + cols + 1);
      return ".fc-xw-play { --xw-col: " + gridCol + "px; --xw-cell: " + cell + "px; --xw-kana: " + Math.max(11, Math.round(cell * 0.44)) + "px; --xw-num: " + num + "px; --xw-drop: " +
        (cell >= 60 ? 0 : Math.round(cell * 0.14)) + "px; --xw-h: " + Math.floor(height) + "px; }";
    }
    sizeSheet(sizes());
    // The page's own padding under the puzzle comes off, so the screen
    // never scrolls by a sliver.
    var spare = document.documentElement.scrollHeight - window.innerHeight;
    if (spare > 0 && spare < 120 && height - spare >= 320) { height -= spare; sizeSheet(sizes()); }
    if (el.classList.contains("fc-xw-puzzle-arroword")) el.classList.toggle("fc-xw-puzzle-compact", cell < ARROW_MIN);
  }
  function fitPuzzle() {
    var el = document.querySelector(".fc-xw-puzzle-ws, .fc-xw-play");
    if (!el || !el.clientWidth) return;
    if (el.classList.contains("fc-xw-play")) fitGrid(el);
    else fitWordList(el);
  }
  function fitWordList(el) {
    var ol = el.querySelector(".fc-ws-list .fc-xw-cluerows");
    if (!ol || !ol.clientWidth) return;
    var n = ol.children.length, min = ol.querySelector(".fc-ws-note") ? WS_COL_FIELD : WS_COL;
    var cols = Math.max(1, Math.min(3, n, Math.floor(ol.clientWidth / min))), rows = Math.ceil(n / cols);
    // A column's first word draws no hairline over it.
    sizeSheet(".fc-ws-list .fc-xw-cluerows { grid-template-columns: repeat(" + cols + ", minmax(0, 1fr)); grid-template-rows: repeat(" + rows + ", auto); grid-auto-flow: column; }" +
      " .fc-ws-list .fc-xw-cluerows li:nth-child(" + rows + "n + 1)::before { content: none; }");
  }
  window.addEventListener("resize", fitPuzzle);
  // The script a round is played in. A grid square can't hold a written
  // word, so a grid falls back to Hiragana -- for that round only:
  // state.script stays my own pick, so Match keeps it afterwards.
  function playScript() {
    return state.script === "native" && isGridMode() ? "hiragana" : state.script;
  }
  function scriptOpts() {
    return isGridMode() ? SCRIPT_OPTS.filter(function (o) { return o[0] !== "native"; }) : SCRIPT_OPTS;
  }
  function writtenForm(w) {
    var entry = vocabIndex()[w.id];
    var written = firstForm((entry && entry.jpPlain) || w.answer);
    return /^[ぁ-ゖァ-ヶー一-龯々]+$/.test(written) ? written : null;
  }

  function generate() {
    if (state.kind === "quiz") return; // Quiz builds its questions on Start
    buildPuzzle();
    if (state.started && state.puzzle) rememberPlayed(state.puzzle);
  }
  function buildPuzzle() {
    // The notes pad and a word search's readings belong to one puzzle: a
    // new one starts them blank.
    state.notes = "";
    state.wsNotes = {};
    // Sentences plays the sentence tables, not the word pool.
    if (state.mode === "sentences") {
      var sentences = sinkRecent(sentencePool());
      state.poolCount = sentences.length;
      state.puzzle = buildSentences(sentences, state.size);
      return;
    }
    // Numbers plays its own list, not my words.
    if (state.mode === "numbers") {
      var numbers = sinkRecent(numberPool(numberSet()));
      state.poolCount = numbers.length;
      state.puzzle = buildNumbers(numbers, state.size);
      return;
    }
    var script = playScript();
    // First pick of "A table": the first one with enough words for a real
    // grid (the very first table can be a handful of counters).
    if (state.source === "table" && !state.tables.length) {
      var tables = vocabTables();
      var roomy = tables.filter(function (t) { return tableWordPool([t.id]).length >= MIN_WORDS * 2; })[0] || tables[0];
      if (roomy) state.tables = [roomy.id];
    }
    var pool = sinkRecent(wordPool());
    // Listening: I hear the word, so the script doesn't narrow anything --
    // every word in the pool, deduped on the English (a question can't have
    // two right answers) and on the sound (きる is 切る or 着る -- only one
    // of them plays).
    if (state.mode === "listening") {
      var seenEn = {}, seenSound = {};
      var heard = pool.filter(function (w) {
        var key = w.clue.toLowerCase();
        if (seenEn[key] || seenSound[w.answer]) return false;
        seenEn[key] = seenSound[w.answer] = true;
        return true;
      });
      state.poolCount = heard.length;
      state.puzzle = buildListening(heard, state.size);
      return;
    }
    // Word chain plays on the reading, whatever the Script -- the chain is
    // in the kana.
    if (state.mode === "wordchain") {
      state.poolCount = pool.length;
      state.puzzle = buildTypedChain(pool, state.size);
      return;
    }
    // Romaji mode only offers words with a usable romaji spelling (a
    // verb-pair's casual/polite split, say, still isn't one) -- filtered
    // before picking, not after, so "Words" still means what it says.
    // Hiragana / Katakana mean words that are really written that way --
    // native words (their reading is hiragana, whether or not the word has
    // kanji) or loanwords (katakana) -- never a word forced into the other
    // script (ビール as びーる, 水 as ミズ), which just teaches a spelling
    // nobody uses.
    var eligible = pool.filter(function (w) {
      if (script === "romaji") return !!w.romaji;
      if (script === "hiragana") return /^[ぁ-ゖー]+$/.test(w.answer);
      if (script === "katakana") return /^[ァ-ヶー]+$/.test(w.answer);
      return !!writtenForm(w);
    });
    // Every eligible word is a candidate; the builder places up to Words of
    // them. Deduped again on the final answer -- folding to one script or to
    // romaji can make two readings spell the same.
    var seen = {};
    var shown = eligible.map(function (w) {
      // Tapped games show the romaji as written (ōi); a grid or a typed
      // answer needs the plain-letter spelling (ooi).
      var tapped = state.mode === "match";
      var answer = script === "romaji" ? (tapped && w.romajiShown ? w.romajiShown : w.romaji)
        : script === "native" ? writtenForm(w)
        : scriptedAnswer(w.answer, script);
      return { id: w.id, clue: w.clue, answer: answer, tableId: w.tableId, weight: w.weight };
    });
    var candidates = shown.filter(function (w) { if (seen[w.answer]) return false; seen[w.answer] = true; return true; });
    // A two-letter romaji word turns up by chance all over a word search's
    // filler -- finding "ki" there is luck, not recall.
    if (state.mode === "wordsearch" && script === "romaji") candidates = candidates.filter(function (w) { return w.answer.length >= 3; });
    // Likewise a one-kanji word (水) is a single square to spot.
    if (state.mode === "wordsearch" && script === "native") candidates = candidates.filter(function (w) { return w.answer.length >= 2; });
    // Match shows clues side by side: two words that share a meaning
    // would be a coin toss, so keep only the first of them.
    if (state.mode === "match") {
      var seenClue = {};
      candidates = candidates.filter(function (w) {
        var key = w.clue.toLowerCase();
        if (seenClue[key]) return false;
        seenClue[key] = true;
        return true;
      });
    }
    state.poolCount = candidates.length;
    state.puzzle = state.mode === "wordsearch" ? buildWordSearch(candidates, state.size)
      : state.mode === "match" ? buildMatch(candidates, state.size)
      : buildGrid(candidates, state.mode === "arroword", state.size);
  }

  // Crossword is one puzzle in two layouts: numbered clues beside the grid
  // ("crossword") or each clue in a square before its answer, with an arrow
  // ("arroword", still the mode inside -- the builder, the PDF and every
  // logged run go by it). Setup shows one Crossword row and a Layout row.
  var MODE_OPTS = [["crossword", "Crossword"], ["arroword", "Crossword"], ["wordsearch", "Word search"], ["match", "Match"], ["listening", "Listening"], ["numbers", "Numbers"], ["wordchain", "Word chain"], ["sentences", "Sentences"]];
  var PUZZLE_MODES = ["crossword", "arroword", "wordsearch"];
  var LAYOUT_OPTS = [["numbered", "Numbered"], ["arrows", "Arrows"]];
  function gridModeFor(layout) { return layout === "arrows" ? "arroword" : "crossword"; }
  function modeOpts() {
    return MODE_OPTS.filter(function (o) { return o[0] !== "arroword" && (PUZZLE_MODES.indexOf(o[0]) !== -1) === (state.kind === "puzzles"); });
  }
  var SCRIPT_OPTS = [["romaji", "Romaji"], ["native", "Japanese"], ["hiragana", "Hiragana"], ["katakana", "Katakana"]];
  // A grid stops fitting (and building fast) past 40 words. Match stops at
  // 100 (17 rounds): *All* made a 154-round game nobody finishes. The other
  // games are just longer runs, so they go up to the whole pool.
  var GRID_MAX_WORDS = 40, MATCH_MAX_WORDS = 100;
  var ALL_WORDS = 9999;
  var GRID_SIZE_OPTS = [10, 15, 20, 30, 40];
  var GAME_SIZE_OPTS = [10, 15, 20, 30, 40, 60, 80, 100, ALL_WORDS];
  function isGame(mode) { return mode === "match" || mode === "listening" || mode === "numbers" || mode === "wordchain" || mode === "sentences"; }
  // Each written out as the row reads it ("15 words", "All words").
  // Sentences counts sentences, not words.
  function unitWord(n) { return (state.mode === "sentences" ? "sentence" : state.mode === "numbers" ? "number" : "word") + (n === 1 ? "" : "s"); }
  function sizeMax(mode) { return !isGame(mode) ? GRID_MAX_WORDS : mode === "match" ? MATCH_MAX_WORDS : mode === "numbers" ? NUMBERS_MAX : ALL_WORDS; }
  function sizeOpts() {
    var max = sizeMax(state.mode);
    return (isGame(state.mode) ? GAME_SIZE_OPTS : GRID_SIZE_OPTS).filter(function (n) { return n <= max; }).map(function (n) {
      return [String(n), n === ALL_WORDS ? "All " + unitWord(2) : n + " " + unitWord(n)];
    });
  }
  // The count the game will really have: never more than the pool holds.
  function sizeLabel() {
    var n = Math.min(state.size, state.poolCount || state.size);
    if (state.size === ALL_WORDS) return "All " + n + " " + unitWord(2);
    return n + " " + unitWord(n);
  }

  // A native <select> laid invisibly over a control, so a tap opens the
  // platform's own picker (the wheel/menu on iOS). 16px so iOS never zooms.
  var UPDOWN_ICON = window.RaumeStudy.shared.chevron("updown", "fc-xw-updown");
  // The toolbar's title: the puzzle or game I'm on, as an iOS title
  // menu ("Word search ⌄") -- the one setting I switch often.
  // In play it leads back to the setup screen, ‹ and the name, as an iOS
  // back button -- a different game or other words start from there.
  var BACK_ICON = window.RaumeStudy.shared.BACK_ICON;
  function titleMenuHtml() {
    return '<button type="button" class="fc-xw-title" id="fcXwBack" aria-label="' + esc(optionLabel(MODE_OPTS, state.mode)) + ' — back to the ' + (state.kind === "games" ? "game" : "puzzle") + ' setup">' +
      BACK_ICON + '<span class="fc-xw-title-text">' + esc(optionLabel(MODE_OPTS, state.mode)) + "</span></button>";
  }
  function selectedTables() {
    var ids = state.tables.map(String);
    return vocabTables().filter(function (t) { return ids.indexOf(String(t.id)) !== -1; });
  }
  function tablesSummary() {
    var titles = selectedTables().map(function (t) { return tableInfo(t.id).name; });
    if (!titles.length) return "Choose tables";
    // A class table alone, some of its lessons ticked: which ones.
    var only = titles.length === 1 && state.lessons[String(selectedTables()[0].id)];
    if (only && only.length) return titles[0] + " · " + lessonsText(only);
    if (titles.length <= 2) return titles.join(", ");
    return titles.length + " tables";
  }
  // Checkmark rows grouped by category -- a grey header over a white card
  // each, as the Options sheet groups its rows -- not a giant segmented control --
  // more than one table can feed a single puzzle (mix "Numbers" + "Time"
  // for a bigger pool). The Words from sheet.
  function tableChecklistHtml() {
    var byCategory = {};
    vocabTables().forEach(function (t) {
      var cat = t.category || "Tables";
      (byCategory[cat] = byCategory[cat] || []).push(t);
    });
    var cats = Object.keys(byCategory).sort(function (a, b) { return window.RaumeStudy.shared.compareText(a, b); });
    var selected = state.source === "table" ? state.tables.map(String) : [];
    // A ticked row ends in raume's one checkmark, as the Tables sheet's do.
    function tick(on) { return on ? '<span class="tpick-check">' + window.RaumeStudy.shared.CHECK_GLYPH + "</span>" : ""; }
    // Where the words come from: my flashcards (or, after Stats' Practise
    // these, my tricky words) on top, then any number of tables.
    var top = '<div class="fc-xw-table-cat"><div class="fc-xw-table-list">' +
      '<label class="fc-direction-check fc-xw-table-check"><input type="checkbox" data-source="flashcards"' + (state.source === "flashcards" ? " checked" : "") + ">Flashcards" + tick(state.source === "flashcards") + "</label>" +
      (state.source === "tricky" ? '<label class="fc-direction-check fc-xw-table-check"><input type="checkbox" data-source="tricky" checked>Tricky words' + tick(true) + "</label>" : "") +
      "</div></div>";
    var groups = top + cats.map(function (cat) {
      var items = byCategory[cat].slice().sort(function (a, b) { return window.RaumeStudy.shared.compareText(a.title, b.title); })
        .map(function (t) {
          var on = selected.indexOf(String(t.id)) !== -1;
          // A ticked class table lists its lessons under it, indented: none
          // ticked is every lesson, as its Filter's are.
          var picked = state.lessons[String(t.id)] || [];
          var lessons = on ? tableLessons(t.id).map(function (n) {
            var lon = picked.indexOf(n) !== -1;
            return '<label class="fc-direction-check fc-xw-table-check fc-xw-lesson-check"><input type="checkbox" data-lesson-table="' + t.id + '" data-lesson="' + n + '"' + (lon ? " checked" : "") + ">Lesson " + n + tick(lon) + "</label>";
          }).join("") : "";
          return '<label class="fc-direction-check fc-xw-table-check"><input type="checkbox" data-table-id="' + t.id + '"' + (on ? " checked" : "") + ">" + esc(tableInfo(t.id).name) + tick(on) + "</label>" + lessons;
        }).join("");
      return '<div class="fc-xw-table-cat"><div class="fc-xw-table-cat-name">' + esc(cat) + '</div><div class="fc-xw-table-list">' + items + "</div></div>";
    }).join("");
    return '<div class="fc-xw-table-picker" id="fcXwTablePicker">' + groups +
      '<p class="fc-xw-table-none" hidden>No tables match.</p></div>';
  }
  // Words from: a row that opens the checklist -- Flashcards, or any
  // number of tables ticked at once (Mail's mailbox picker, not a menu of
  // one); the row names what's picked. A search field over the list
  // narrows 30-odd tables to the one I'm after.
  function sourceLabel() {
    return state.source === "table" ? tablesSummary() : state.source === "tricky" ? "Tricky words" : "Flashcards";
  }
  var SEARCH_ICON = '<svg class="fc-xw-search-glyph" viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="5"/><path d="m12 12 3.5 3.5"/></svg>';
  function tablesSheetHtml() {
    return '<div class="fc-xw-scrim"' + (state.tablesOpen ? "" : " hidden") + "></div>" +
      '<div class="fc-xw-sheet" id="fcXwSheet" role="dialog" aria-label="Words from"' + (state.tablesOpen ? "" : " hidden") + ">" +
      // Reset, trailing the title: every ticked table cleared in one go, back to
      // Flashcards (dimmed when that's already all there is).
      '<div class="fc-xw-sheet-head"><h4 class="fc-xw-sheet-title">Words from</h4>' +
      '<button type="button" class="done-btn fc-xw-sheet-reset" id="fcXwTablesReset"' + (state.source === "flashcards" ? " disabled" : "") + ">Reset</button></div>" +
      '<label class="fc-xw-search">' + SEARCH_ICON + '<input type="search" id="fcXwSearch" placeholder="Search" aria-label="Search tables" autocomplete="off"></label>' +
      tableChecklistHtml() + "</div>";
  }
  // The setup screen, as an iOS game's: which one (one-line checkmark rows,
  // a tile and a name -- How to play says how each plays), then the words --
  // where from, the script, how many -- as Settings value rows, How to play
  // and Stats as push rows, then Start.
  // Each style's tile, as iOS Settings marks a row: a white glyph on the
  // style's own hue -- the same hue its Stats wear -- so a game reads at a
  // glance before its name does.
  var MODE_TILES = {
    crossword: ["blue", '<rect x="3" y="3" width="12" height="12" rx="1.8"/><path d="M3 7h12M3 11h12M7 3v12M11 3v12"/><path d="M11 3h4v4h-4z" fill="currentColor"/>'],
    wordsearch: ["teal", '<circle cx="8" cy="8" r="5"/><path d="m11.8 11.8 3.7 3.7M5.8 8h4.4"/>'],
    match: ["purple", '<rect x="2" y="4" width="5.5" height="10" rx="1.5"/><rect x="10.5" y="4" width="5.5" height="10" rx="1.5"/><path d="M7.5 9h3"/>'],
    listening: ["orange", '<path d="M2.5 7v4h3l4 3V4l-4 3z"/><path d="M12 6.5a3.5 3.5 0 0 1 0 5M14.2 4.5a6.4 6.4 0 0 1 0 9"/>'],
    numbers: ["green", '<path d="M7 3.5 5.5 14.5M12.5 3.5 11 14.5M3.5 7h12M2.5 11h12"/>'],
    // retired with the drawings; its logged games keep their Stats hue
    pictures: ["teal", '<rect x="2.5" y="3.5" width="13" height="11" rx="2"/><circle cx="6.5" cy="7.3" r="1.3"/><path d="m2.5 13 4-3.8 3 2.8 2.2-2 3.8 3.5"/>'],
    wordchain: ["slate", '<path d="M7.3 10.7l3.4-3.4"/><path d="M8.6 5.4l1.3-1.3a2.9 2.9 0 0 1 4.1 4.1l-1.3 1.3M9.4 12.6l-1.3 1.3a2.9 2.9 0 0 1-4.1-4.1l1.3-1.3"/>'],
    sentences: ["blue", '<path d="M4 3.5h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H8.5l-3.5 2.5v-2.5H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2z"/><path d="M5.5 7h7M5.5 9.5h4.5"/>'],
    // Quiz has no setup tile; its Stats wear this hue.
    quiz: ["green", ""]
  };
  function modeTile(mode) {
    var t = MODE_TILES[mode];
    return t ? '<span class="set-tile" data-tile="' + t[0] + '"><svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + t[1] + "</svg></span>" : "";
  }
  var CHECK_ICON = '<span class="fc-gs-check">' + window.RaumeStudy.shared.CHECK_GLYPH + "</span>";
  // Script, Word count, Sort by: the same row as Words from -- the value
  // and ⌃⌄ -- opening the same glass menu of checkmark rows; a tap picks
  // and closes it. The menus sit after the card (it clips), each anchored
  // under its own row (.fc-gs-menu-at-N, N = the row's place).
  function setupPickHtml(name, label, shown) {
    return '<button type="button" class="set-row fc-gs-pick" data-pick="' + name + '" aria-haspopup="menu" aria-expanded="false" aria-controls="fcGsMenu-' + name + '">' +
      '<span class="set-label">' + esc(label) + '</span><span class="fc-xw-menu-val"><span class="set-pick-val">' + esc(shown) + "</span>" + UPDOWN_ICON + "</span></button>";
  }
  function setupMenuHtml(name, label, options, current, at) {
    return '<div class="fc-xw-sheet fc-gs-menu fc-gs-menu-at-' + at + '" id="fcGsMenu-' + name + '" role="menu" aria-label="' + esc(label) + '" hidden>' +
      '<div class="fc-xw-sheet-head fc-gs-menu-head"><h4 class="fc-xw-sheet-title">' + esc(label) + "</h4></div>" +
      options.map(function (o) {
        var val = Array.isArray(o) ? o[0] : String(o);
        // JLPT level ticks several: each level its own checkbox, All the
        // empty list.
        var multi = Array.isArray(current);
        var on = multi ? (val ? current.indexOf(val) !== -1 : !current.length) : String(current) === val;
        return '<button type="button" class="fc-gs-opt" role="' + (multi ? "menuitemcheckbox" : "menuitemradio") + '" aria-checked="' + on + '" data-pick="' + name + '" data-value="' + esc(val) + '">' +
          '<span class="fc-gs-opt-tx">' + esc(Array.isArray(o) ? o[1] : String(o)) + "</span>" + CHECK_ICON + "</button>";
      }).join("") + "</div>";
  }
  // The kept game in one grey line: how far it got and when.
  function savedLine(g) {
    var pr = g.progress, n = (pr.marks || []).length, right = (pr.marks || []).filter(Boolean).length;
    var when = new Date(g.at), today = new Date().toDateString() === when.toDateString();
    var time = window.RaumeStudy.shared.timeText(when);
    return "Unfinished game from " + (today ? time : window.RaumeStudy.shared.dateText(when, { day: "numeric", month: "short" }) + ", " + time) +
      " · " + right + " of " + n + " right so far";
  }
  function setupHtml() {
    var games = state.kind === "games";
    var saved = games ? savedGame(state.mode) : null;
    var short = state.poolCount < MIN_WORDS;
    var why = state.source === "table" && !state.tables.length ? "Choose a table to play with."
      : "This needs at least " + MIN_WORDS + " usable words" + (state.poolCount ? " — these have " + state.poolCount : "") +
        ". Tick more tables under Words from" + (state.source === "table" ? "" : ", or add words to my flashcards") + ".";
    // [key, label, shown value, options] per row under Words from.
    var picks = [], sentences = state.mode === "sentences", numbers = state.mode === "numbers", noWords = sentences || numbers;
    if (sentences) {
      short = state.poolCount < MIN_WORDS;
      why = "There aren’t enough " + (state.register === "both" ? "" : optionLabel(REGISTER_OPTS, state.register).toLowerCase() + " ") + (state.levels.length ? levelsLabel() + " " : "") + "sentences to play — pick another Register" + (state.levels.length ? " or JLPT level" : "") + ".";
      picks.push(["exercise", "Exercise", optionLabel(EXERCISE_OPTS, state.exercise), EXERCISE_OPTS]);
      picks.push(["register", "Register", optionLabel(REGISTER_OPTS, state.register), REGISTER_OPTS]);
      if (state.source !== "tricky") picks.push(["levels", "JLPT level", levelsLabel(), LEVEL_OPTS]);
    }
    else if (numbers) {
      why = "Numbers plays recordings only. They load the first time I’m online — try again in a moment.";
      picks.push(["numbers", "Kind", optionLabel(NUMBER_SETS, numberSet()), numberSetOpts()]);
    }
    else {
      // JLPT level: right under Words from, the other half of "which words".
      if (state.source !== "tricky") picks.push(["levels", "JLPT level", levelsLabel(), LEVEL_OPTS]);
      if (state.levels.length && state.source !== "tricky" && state.poolCount < MIN_WORDS) {
        why = "There aren’t enough " + levelsLabel() + " words here" + (state.poolCount ? " — these have " + state.poolCount : "") +
          ". Tick another JLPT level or All, or more tables under Words from.";
      }
      if (state.mode !== "listening" && state.mode !== "wordchain") picks.push(["script", "Script", optionLabel(SCRIPT_OPTS, playScript()), scriptOpts()]);
    }
    picks.push(["size", sentences ? "Sentence count" : numbers ? "Number count" : "Word count", sizeLabel(), sizeOpts()]);
    if (isGridMode()) picks.push(["layout", "Layout", optionLabel(LAYOUT_OPTS, state.layout), LAYOUT_OPTS]);
    // One column: the styles, then this one's own options card under its
    // name, How to play and Stats as push rows in a card of their own, then
    // Start (or Resume) alone, the screen's one button.
    var modeName = modeOpts().filter(function (o) { return o[0] === state.mode || (o[0] === "crossword" && state.mode === "arroword"); })[0];
    return '<div class="fc-gs"><div class="fc-gs-col">' +
      '<h3 class="help-head set-head">' + (games ? "Game" : "Puzzle") + "</h3>" +
      '<div class="help-card set-card fc-gs-modes" role="radiogroup" aria-label="' + (games ? "Game" : "Puzzle") + '">' +
      modeOpts().map(function (o) {
        var on = o[0] === state.mode || (o[0] === "crossword" && state.mode === "arroword");
        return '<label class="set-row set-row-tiled fc-gs-mode"><input type="radio" class="fc-gs-radio" name="fcGsMode" value="' + o[0] + '"' + (on ? " checked" : "") + ">" +
          modeTile(o[0]) + '<span class="fc-gs-mode-name">' + esc(o[1]) + "</span>" + CHECK_ICON + "</label>";
      }).join("") + "</div></div>" +
      // Sentences and Numbers have no Words from: they play their own lists.
      '<div class="fc-gs-col"><h3 class="help-head set-head">' + esc(modeName ? modeName[1] : "Options") + "</h3>" +
      '<div class="fc-gs-words"><div class="help-card set-card">' +
      (noWords ? "" : '<button type="button" class="set-row fc-gs-pick fc-gs-src" id="fcXwSource" aria-haspopup="dialog" aria-expanded="' + !!state.tablesOpen + '" aria-controls="fcXwSheet">' +
        '<span class="set-label">Words from</span><span class="fc-xw-menu-val"><span class="set-pick-val">' + esc(sourceLabel()) + "</span>" + UPDOWN_ICON + "</span></button>") +
      picks.map(function (p) { return setupPickHtml(p[0], p[1], p[2]); }).join("") +
      // A word search can ask for each word's Japanese before I hunt for it:
      // recall first, then the search. Off, the list is the English alone.
      (state.mode === "wordsearch" ? '<label class="set-row"><span class="set-label">Write the Japanese first</span>' +
        '<input type="checkbox" switch class="set-switch" id="fcGsWsWrite"' + (state.wsWrite ? " checked" : "") + "></label>" : "") +
      // In Japanese, the grid's kanji carry furigana unless I turn it off.
      (state.mode === "wordsearch" && playScript() === "native" ? '<label class="set-row"><span class="set-label">Furigana</span>' +
        '<input type="checkbox" switch class="set-switch" id="fcGsWsFurigana"' + (state.wsFurigana ? " checked" : "") + "></label>" : "") +
      "</div>" + (noWords ? "" : tablesSheetHtml()) +
      picks.map(function (p, i) { return setupMenuHtml(p[0], p[1], p[3], p[0] === "script" ? playScript() : p[0] === "numbers" ? numberSet() : state[p[0]], i + (noWords ? 0 : 1)); }).join("") + "</div>" +
      (short ? '<p class="set-foot fc-gs-why">' + esc(why) + "</p>" : "") +
      '<div class="help-card set-card fc-gs-more">' +
        '<button type="button" class="set-row set-push" id="fcGsHowto" aria-haspopup="dialog"><span>How to play</span>' + ROW_CHEVRON + "</button>" +
        '<button type="button" class="set-row set-push" id="fcGsStats"><span>Stats</span>' + ROW_CHEVRON + "</button></div>" +
      '<div class="fc-gs-go">' + (saved
        ? '<button type="button" class="fc-btn fc-btn-primary fc-btn-block fc-gs-start" id="fcGsStart" data-resume aria-describedby="fcGsSaved">Resume</button>' +
          '<button type="button" class="done-btn fc-plain" id="fcGsNew"' + (short ? " disabled" : "") + ">New game</button>"
        : '<button type="button" class="fc-btn fc-btn-primary fc-btn-block fc-gs-start" id="fcGsStart"' + (short ? " disabled" : "") + ">Start</button>") +
      "</div>" +
      (saved ? '<p class="set-foot fc-gs-saved" id="fcGsSaved">' + esc(savedLine(saved)) + "</p>" : "") +
      "</div></div>";
  }
  function renderSetup(panel) {
    if (!state.puzzle) generate();
    panel.innerHTML = setupHtml();
    bindControls(panel);
    panel.querySelectorAll(".fc-gs-radio").forEach(function (r) {
      r.addEventListener("change", function () {
        // Stats' Practise these list is sentences for Sentences and words for
        // the rest: crossing between them, it can't follow -- back to
        // Flashcards, where Words from can change it again.
        if (state.source === "tricky" && (state.mode === "sentences") !== (r.value === "sentences")) { state.source = "flashcards"; state.tables = []; }
        state.mode = r.value === "crossword" ? gridModeFor(state.layout) : r.value;
        state.size = Math.min(state.size, sizeMax(state.mode));
        saveSetup();
        generate();
        rerender();
        var again = currentPanel && currentPanel.querySelector('.fc-gs-radio[value="' + r.value + '"]');
        if (again) again.focus({ preventScroll: true });
      });
    });
    var wsWrite = document.getElementById("fcGsWsWrite");
    if (wsWrite) wsWrite.addEventListener("change", function () { state.wsWrite = wsWrite.checked; saveSetup(); });
    var wsFurigana = document.getElementById("fcGsWsFurigana");
    if (wsFurigana) wsFurigana.addEventListener("change", function () { state.wsFurigana = wsFurigana.checked; saveSetup(); });
    // Start, or with a kept game Resume -- New game then lets the kept one
    // go and starts afresh.
    var resume = !!document.querySelector(".fc-gs-start[data-resume]");
    function start() {
      state.started = true;
      generate();
      rerender();
    }
    document.getElementById("fcGsStart").addEventListener("click", resume ? resumeSaved : start);
    var fresh = document.getElementById("fcGsNew");
    if (fresh) fresh.addEventListener("click", function () { writeSaved(state.mode, null); start(); });
    document.getElementById("fcGsStats").addEventListener("click", openStats);
    document.getElementById("fcGsHowto").addEventListener("click", openHowTo);
  }
  // Practice › Quiz: the setup alone -- Words from (this file's picker, a
  // class table's lessons with it), Card types (Settings' switches, the
  // one place for both), how many words and questions that makes, Start.
  // The round itself is the review card's (dashboard.js startQuiz).
  function quizPick() {
    var index = vocabIndex(), entries;
    if (state.source === "table") entries = tableEntries(state.tables, state.lessons);
    else {
      var cards = store.getCache().cards, ids = {};
      Object.keys(cards).forEach(function (k) { if (cards[k].active) ids[cards[k].vocabId] = true; });
      entries = Object.keys(ids).map(function (id) { return index[id]; }).filter(Boolean);
    }
    return window.RaumeStudy.flashcards.quiz.questionsFor(entries);
  }
  var ROW_CHEVRON = window.RaumeStudy.shared.chevron("right", "set-chev");
  // What a round was asked from, for its best (puzzle-stats.js reads it
  // back): "flashcards" or "tables:ids", the ticked lessons ("id:1.2;…"),
  // and the card types on.
  function quizSetupKey(source, tables, lessons) {
    var ids = (tables || []).map(String).sort(function (a, b) { return a - b; });
    var ls = ids.filter(function (id) { return lessons && lessons[id] && lessons[id].length; })
      .map(function (id) { return id + ":" + lessons[id].slice().sort(function (a, b) { return a - b; }).join("."); }).join(";");
    return (source === "table" && ids.length ? "tables:" + ids.join(",") : source === "tricky" ? "tricky" : "flashcards") + "|" + ls + "|" +
      window.RaumeStudy.flashcards.quiz.enabledDirections().join(",");
  }
  // Quiz stats' Quiz these: a round of just these words.
  function quizWords(ids) {
    var index = vocabIndex();
    var pick = window.RaumeStudy.flashcards.quiz.questionsFor(ids.map(function (id) { return index[id]; }).filter(Boolean));
    return window.RaumeStudy.flashcards.dashboard.startQuiz(pick.questions, quizSetupKey("tricky"));
  }
  function quizSetupHtml(pick) {
    var on = window.RaumeStudy.flashcards.quiz.enabledDirections().length;
    var none = !pick.questions.length;
    var why = state.source === "table" && !state.tables.length ? "Choose a table to quiz from."
      : !on ? "Switch on a card type to quiz in."
      : "These words have no questions in the card types switched on — tick more tables, or switch on another card type.";
    return '<div class="fc-gs fc-quiz-setup"><div class="fc-gs-col"><h3 class="help-head set-head">Quiz</h3>' +
      '<div class="fc-gs-words"><div class="help-card set-card">' +
      '<button type="button" class="set-row fc-gs-pick fc-gs-src" id="fcXwSource" aria-haspopup="dialog" aria-expanded="' + !!state.tablesOpen + '" aria-controls="fcXwSheet">' +
        '<span class="set-label">Words from</span><span class="fc-xw-menu-val"><span class="set-pick-val">' + esc(sourceLabel()) + "</span>" + UPDOWN_ICON + "</span></button>" +
      '<button type="button" class="set-row set-push" id="fcQuizCards"><span>Card types</span><span class="set-value">' + on + " on</span>" + ROW_CHEVRON + "</button>" +
      '<div class="set-row"><span class="set-label">Words</span><span class="set-value">' + pick.words + "</span></div>" +
      '<div class="set-row"><span class="set-label">Questions</span><span class="set-value">' + pick.questions.length + "</span></div>" +
      "</div>" + tablesSheetHtml() + "</div>" +
      (none ? '<p class="set-foot fc-gs-why">' + esc(why) + "</p>" : "") +
      '<div class="help-card set-card fc-gs-more"><button type="button" class="set-row set-push" id="fcQuizStats"><span>Stats</span>' + ROW_CHEVRON + "</button></div>" +
      '<div class="fc-gs-go"><button type="button" class="fc-btn fc-btn-primary fc-btn-block fc-gs-start" id="fcQuizStart"' + (none ? " disabled" : "") + ">Start</button></div>" +
      "</div></div>";
  }
  function renderQuizSetup(panel) {
    var pick = quizPick();
    panel.innerHTML = quizSetupHtml(pick);
    bindControls(panel);
    document.getElementById("fcQuizCards").addEventListener("click", function () {
      S.setActiveTab("set-cards");
      S.render();
    });
    document.getElementById("fcQuizStart").addEventListener("click", function () {
      window.RaumeStudy.flashcards.dashboard.startQuiz(pick.questions, quizSetupKey(state.source, state.tables, state.lessons));
    });
    document.getElementById("fcQuizStats").addEventListener("click", function () {
      window.RaumeStudy.flashcards.puzzleStats.open("quiz", "quiz");
    });
  }
  function backToSetup() {
    saveGame();
    state.started = false;
    stopMatchTimer();
    activeGame = null;
    rerender();
  }

  function arrowIcon(dir) {
    return dir === "down"
      ? '<svg class="fc-xw-arrow-svg" width="9" height="9" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3v11M4.5 10l4.5 4.5L13.5 10"/></svg>'
      : '<svg class="fc-xw-arrow-svg" width="9" height="9" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9h11M10 4.5l4.5 4.5-4.5 4.5"/></svg>';
  }

  // No inline style="" here -- the app's CSP (style-src 'self', no
  // unsafe-inline) silently drops inline styles, so a dynamic grid can't be
  // positioned with style="grid-row/grid-column" the way a build-tooled app
  // might. Instead every cell, including the empty ones, is emitted in
  // row-major order inside its own row -- plain flex rows read that DOM
  // order directly, no per-cell coordinates needed in CSS at all.
  //
  // Every letter cell is a live <input> -- this is a fill-in puzzle, not a
  // picture of one: tap a cell (or a clue) and type the kana straight in,
  // same as any iOS word-game grid.
  function gridHtml(p, arroword, romajiMode) {
    var langAttr = romajiMode ? "" : ' lang="ja"';
    var rows = [];
    for (var r = 0; r < p.rows; r++) {
      var cells = [];
      for (var c = 0; c < p.cols; c++) {
        var k = r + "," + c;
        if (p.grid[k] !== undefined) {
          var num = !arroword && p.numbers[k] ? '<span class="fc-xw-num">' + p.numbers[k] + "</span>" : "";
          cells.push('<div class="fc-xw-cell fc-xw-cell-letter">' + num +
            '<input class="fc-xw-cell-input" type="text" inputmode="text"' + langAttr + ' autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" data-r="' + r + '" data-c="' + c + '" aria-label="Row ' + (r + 1) + ", column " + (c + 1) + '">' +
            "</div>");
        } else if (p.clueCells[k]) {
          var cc = p.clueCells[k];
          cells.push('<div class="fc-xw-cell fc-xw-cell-clue fc-xw-clue-' + cc.dir + '" data-start="' + cc.start + '" data-dir="' + cc.dir + '" role="button" tabindex="0">' +
            arrowIcon(cc.dir) + clueTextHtml(cc.clue) + "</div>");
        } else {
          cells.push('<div class="fc-xw-cell fc-xw-cell-blank" aria-hidden="true"></div>');
        }
      }
      rows.push('<div class="fc-xw-row">' + cells.join("") + "</div>");
    }
    return rows.join("");
  }

  // An on-screen square holds about three short lines: a longer clue drops
  // its bracketed words (optional ones -- "skin" for "skin (chicken skin on
  // a yakitori menu; also peel)"), then keeps its first meanings ("thin,
  // mild" for "thin, mild, light in flavor"); anything still too long ends
  // in an ellipsis. The whole clue is in print, the clue line and the phone's
  // list.
  var SQUARE_CLUE = 22;
  function squareClue(clue) {
    if (clue.length <= SQUARE_CLUE) return clue;
    var bare = clue.replace(/\s*\([^)]*\)/g, "").trim() || clue;
    if (bare.length <= SQUARE_CLUE) return bare;
    var parts = bare.split(", "), out = parts[0];
    for (var i = 1; i < parts.length && (out + ", " + parts[i]).length <= SQUARE_CLUE; i++) out += ", " + parts[i];
    return out;
  }
  function clueTextHtml(clue) {
    var short = squareClue(clue);
    if (short === clue) return '<span class="fc-xw-cluetext">' + enHtml(clue) + "</span>";
    return '<span class="fc-xw-cluetext fc-xw-cluetext-full">' + enHtml(clue) + "</span>" +
      '<span class="fc-xw-cluetext fc-xw-cluetext-short">' + esc(short) + "</span>";
  }

  // A scratch pad under the clue list on an iPad or a wider window --
  // readings, guesses, kana while solving. Kept for the puzzle it was
  // written on (across tab switches), blank again with the next one; a
  // phone has no room for it.
  function notesHtml() {
    return '<div class="fc-xw-notes"><h4 class="fc-xw-cluehead"><label for="fcXwNotes">Notes</label></h4>' +
      '<textarea id="fcXwNotes" class="fc-xw-notes-pad" placeholder="Readings, guesses, kana…" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea></div>';
  }

  // The clues as one white list, → words then ↓ words, each row its
  // number (a crossword's), the clue on one line and a dot once every square
  // of its word has a letter. The arrow sits in a narrow gutter on its
  // group's first row, never a row of its own; a full-width line starts the
  // ↓ group. Two lists, so a portrait iPad can set them side by side. An
  // arroword's clues live in their squares; its list is for a grid whose
  // squares are too small to hold them (they show the arrow alone).
  function cluesInOrder(p, arroword) {
    var order = arroword
      ? function (a, b) { return a.row - b.row || a.col - b.col; }
      : function (a, b) { return a.number - b.number; };
    return ["across", "down"].map(function (d) {
      return p.placements.filter(function (pl) { return pl.dir === d; }).sort(order);
    });
  }
  function dirArrow(dir) { return dir === "down" ? "↓" : "→"; }
  function clueListHtml(p, arroword) {
    var groups = cluesInOrder(p, arroword);
    return '<div class="fc-xw-clues' + (arroword ? " fc-xw-clues-arroword" : "") + '">' + groups.map(function (items, g) {
      if (!items.length) return "";
      return '<ol class="fc-xw-cluerows fc-xw-cl-' + (g ? "down" : "across") + '">' + items.map(function (pl, i) {
        return "<li" + (arroword ? "" : ' value="' + pl.number + '"') + ' data-start="' + pl.row + "," + pl.col + '" data-dir="' + pl.dir + '" role="button" tabindex="0">' +
          '<span class="fc-xw-cl-arrow" aria-hidden="true">' + (i ? "" : dirArrow(pl.dir)) + "</span>" +
          (arroword ? "" : "<b>" + pl.number + "</b>") + '<span class="fc-xw-cl-text">' + enHtml(pl.clue) + '</span><i class="fc-xw-cl-dot" aria-hidden="true"></i><span class="fc-ws-tick fc-xw-cl-tick">' + TICK_ICON + "</span></li>";
      }).join("") + "</ol>";
    }).join("") + "</div>";
  }
  // The clue I'm on, straight over the grid: its number and arrow in the
  // tint, the clue, and ‹ › stepping to the previous and next clue. A tap on
  // the clue goes to its word.
  var CHEV_PREV = '<svg width="10" height="16" viewBox="0 0 10 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 2l-6 6 6 6"/></svg>';
  var CHEV_NEXT = '<svg width="10" height="16" viewBox="0 0 10 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 2l6 6-6 6"/></svg>';
  function clueLineHtml() {
    return '<div class="fc-xw-current"><button type="button" class="fc-xw-cur-main" aria-live="polite"></button>' +
      '<button type="button" class="fc-xw-cur-step" data-step="-1" aria-label="Previous clue">' + CHEV_PREV + "</button>" +
      '<button type="button" class="fc-xw-cur-step" data-step="1" aria-label="Next clue">' + CHEV_NEXT + "</button></div>";
  }

  // -----------------------------------------------------------------------
  // Interactivity: typing, auto-advance, arrow-key/backspace navigation,
  // tap-a-clue-to-jump, the current word highlighted while its cell is
  // focused (its clue tinted in the list and spelled out in the clue line
  // above the grid), Check (marks right/wrong without giving anything away)
  // and Reveal (fills the solution in). All of this mutates the live grid
  // DOM directly rather than going through rerender()/innerHTML -- a full
  // re-render on every keystroke would drop focus and, on a phone, close
  // the keyboard (the exact problem the review card's "persistent shell"
  // already solves elsewhere in Flashcards -- see js/flashcards/kana.js).
  //
  // Typing runs along one direction at a time, like any crossword app: the
  // direction of the clue I tapped, of the only word through a cell, or --
  // where an across and a down word cross -- whichever I was already
  // going; tapping that crossing cell again flips it.
  //
  // On a hardware keyboard a kana grid takes romaji, the way a Japanese
  // keyboard does: "ka" fills か, "kya" きゃ across two squares, "nn" ん --
  // no Japanese input method needed. The half-typed syllable waits in its
  // square until it makes a kana. A square locks once it holds the right
  // kana or letter (a wrong one stays plain until Check; only a hinted
  // letter is teal), and the last right square finishes the puzzle
  // (`onSolved`). `onFill` hears every change, for the filled-words count.
  // -----------------------------------------------------------------------
  function wireGrid(gridEl, cluesEl, currentEl, p, arroword, script, onSolved, onFill) {
    var dir = "across", lastInput = null, kr = window.RaumeStudy.kanaRomaji;
    var kanaGrid = script !== "romaji";
    // Every clue in the list's order, for the clue line's ‹ ›; the line
    // shows the first until a square is picked.
    var clueOrder = [].concat.apply([], cluesInOrder(p, arroword)), curPl = clueOrder[0] || null;
    var lineText = currentEl && currentEl.querySelector(".fc-xw-cur-main");
    function showLine(label, text) {
      if (lineText) lineText.innerHTML = '<span class="fc-xw-current-label">' + esc(label) + "</span>" + '<span class="fc-xw-current-clue">' + esc(text) + "</span>";
    }
    function lineLabel(pl) { return (arroword ? "" : pl.number + " ") + dirArrow(pl.dir); }
    if (curPl) showLine(lineLabel(curPl), curPl.clue);
    var pend = null; // { input, buf }: romaji typed into a kana square, not yet a kana
    function inputAt(r, c) {
      return gridEl.querySelector('.fc-xw-cell-input[data-r="' + r + '"][data-c="' + c + '"]');
    }
    function step(input, sign) {
      var r = +input.dataset.r, c = +input.dataset.c;
      return dir === "down" ? inputAt(r + sign, c) : inputAt(r, c + sign);
    }
    // Moving to a square never lets the browser scroll for it: WebKit
    // re-centres every newly focused field above the keyboard, so the page
    // lurched on each letter. Instead the page moves only when the square
    // (with the clue line, where both fit) is actually out of sight.
    function go(el) {
      if (!el) return;
      el.focus({ preventScroll: true });
      reveal(el);
    }
    function reveal(el) {
      var wrap = el.closest(".fc-xw-gridwrap"), cell = el.closest(".fc-xw-cell");
      if (wrap && wrap.scrollWidth > wrap.clientWidth) {
        var w = wrap.getBoundingClientRect(), r0 = cell.getBoundingClientRect();
        if (r0.left < w.left) wrap.scrollLeft -= w.left - r0.left + 8;
        else if (r0.right > w.right) wrap.scrollLeft += r0.right - w.right + 8;
      }
      var vv = window.visualViewport, r = cell.getBoundingClientRect();
      var top = (vv ? vv.offsetTop : 0) + 12, bottom = (vv ? vv.offsetTop + vv.height : window.innerHeight) - 12;
      // The pinned top bar (wide window) and, keyboard down, the floating
      // tab bar (phone) cover the page's edges.
      var head = document.querySelector(".masthead"), bar = document.querySelector(".site-nav");
      if (head && getComputedStyle(head).position === "sticky") top = Math.max(top, head.getBoundingClientRect().bottom + 12);
      if (vv && vv.height > window.innerHeight - 100 && bar && getComputedStyle(bar).position === "fixed") bottom = Math.min(bottom, bar.getBoundingClientRect().top - 8);
      var upTo = currentEl ? Math.min(currentEl.getBoundingClientRect().top, r.top) : r.top;
      if (r.bottom - upTo <= bottom - top) upTo = Math.max(upTo, r.bottom - (bottom - top));
      else upTo = r.top;
      var dy = upTo < top ? upTo - top : r.bottom > bottom ? r.bottom - bottom : 0;
      if (dy) window.scrollBy(0, dy);
    }
    function placementsAt(key) {
      return p.placements.filter(function (pl) { return cellsForPlacement(pl).indexOf(key) !== -1; });
    }
    function activePlacement(input) {
      var here = placementsAt(input.dataset.r + "," + input.dataset.c);
      return here.filter(function (pl) { return pl.dir === dir; })[0] || here[0] || null;
    }
    function clearWordHighlight() {
      gridEl.querySelectorAll(".fc-xw-cell-active-word").forEach(function (el) { el.classList.remove("fc-xw-cell-active-word"); });
      if (cluesEl) cluesEl.querySelectorAll(".fc-xw-clue-active").forEach(function (el) { el.classList.remove("fc-xw-clue-active"); });
    }
    function setActive(input) {
      if (pend && pend.input !== input) settle();
      lastInput = input;
      clearWordHighlight();
      var pl = activePlacement(input);
      if (!pl) return;
      dir = pl.dir;
      cellsForPlacement(pl).forEach(function (k) {
        var parts = k.split(","), el = inputAt(parts[0], parts[1]);
        if (el) el.closest(".fc-xw-cell").classList.add("fc-xw-cell-active-word");
      });
      var li = cluesEl && cluesEl.querySelector('[data-start="' + pl.row + "," + pl.col + '"][data-dir="' + pl.dir + '"]');
      if (li) {
        li.classList.add("fc-xw-clue-active");
        // The list scrolls inside its own card: bring the row into it.
        [li.closest(".fc-xw-cluerows"), li.closest(".fc-xw-clues")].forEach(function (b) {
          if (!b || b.scrollHeight <= b.clientHeight) return;
          var r = li.getBoundingClientRect(), br = b.getBoundingClientRect();
          if (r.top < br.top) b.scrollTop -= br.top - r.top;
          else if (r.bottom > br.bottom) b.scrollTop += r.bottom - br.bottom;
        });
      }
      curPl = pl;
      showLine(lineLabel(pl), pl.clue);
    }
    function focusAt(key, d) {
      var parts = key.split(","), el = inputAt(parts[0], parts[1]);
      if (!el) return;
      if (d) dir = d;
      if (document.activeElement === el) setActive(el); // focusin won't fire again
      go(el);
    }
    function clearVerdict(input) {
      input.closest(".fc-xw-cell").classList.remove("fc-xw-cell-correct", "fc-xw-cell-wrong");
      if (onFill) onFill();
    }
    function rightAt(input) { return input.value === p.grid[input.dataset.r + "," + input.dataset.c]; }
    // A right square is done: it can't be typed over or deleted, and typing
    // runs on past it to the next open square of the word.
    function locked(input) { return input.closest(".fc-xw-cell").classList.contains("fc-xw-cell-correct"); }
    function openFrom(input) { while (input && locked(input)) input = step(input, 1); return input; }
    // Green as soon as it's right; the whole grid right is the solve.
    function verdict(input) {
      clearVerdict(input);
      if (onFill) onFill();
      if (!input.value || !rightAt(input)) return;
      input.closest(".fc-xw-cell").classList.add("fc-xw-cell-correct");
      if (onSolved && [].every.call(gridEl.querySelectorAll(".fc-xw-cell-input"), rightAt)) onSolved();
    }
    function kanaFor(s) { return script === "katakana" ? toKatakana(s) : toHiragana(s); }
    // Feed romaji into the square I'm on: each finished kana fills a
    // square and moves along the word; what's left (k, ky, n) waits.
    function feedRomaji(input, buf) {
      var out = kr.toKana(buf, false), kana = out.replace(/[a-z'\-]+$/, ""), rest = out.slice(kana.length);
      var at = input;
      Array.from(kana).forEach(function (ch, i) {
        if (i && at) at = openFrom(step(at, 1)) || null;
        if (!at) return;
        at.value = kanaFor(ch);
        verdict(at);
      });
      if (!at) { pend = null; return; }
      var next = kana && rest ? openFrom(step(at, 1)) : at;
      if (rest && next) {
        if (next !== at) { pend = null; go(next); }
        next.value = rest;
        clearVerdict(next);
        pend = { input: next, buf: rest };
        // "nn" waits in case a vowel makes it ん + な..., but in a word's
        // last square nothing can follow, so it's ん now (and can solve).
        if (/^nn$/i.test(rest) && !openFrom(step(next, 1))) settle();
      } else {
        pend = null;
        if (kana) go(openFrom(step(at, 1)) || at);
      }
    }
    // Typing into a right square goes to the next open one instead; null
    // when the word has none left.
    function redirect(input) {
      var to = openFrom(input);
      if (to && to !== input) go(to);
      return to;
    }
    // Leaving a square with romaji still waiting in it: finish it (a lone n
    // is ん), or clear it when it can't make a kana.
    function settle() {
      var p0 = pend; pend = null;
      if (!p0 || !p0.input.isConnected) return;
      var kana = kr.toKana(p0.buf, true);
      p0.input.value = /^[^a-z'\-]$/.test(kana) ? kanaFor(kana) : "";
      verdict(p0.input);
    }

    gridEl.addEventListener("focusin", function (e) {
      var input = e.target.closest(".fc-xw-cell-input");
      if (input) setActive(input);
    });
    // Leaving the grid entirely (Print, a control, another tab) drops the
    // highlight rather than leaving a stale tinted word on the page; the
    // clue line keeps showing the last clue, so it doesn't flicker.
    gridEl.addEventListener("focusout", function () {
      window.setTimeout(function () { if (!gridEl.contains(document.activeElement)) clearWordHighlight(); }, 0);
    });
    // A second tap on the cell I'm already in flips direction, when an
    // across and a down word both run through it.
    gridEl.addEventListener("pointerdown", function (e) {
      var input = e.target.closest(".fc-xw-cell-input");
      if (!input || document.activeElement !== input) return;
      if (placementsAt(input.dataset.r + "," + input.dataset.c).length < 2) return;
      dir = dir === "across" ? "down" : "across";
      setActive(input);
    });

    // Typing goes through beforeinput rather than the field's own editing:
    // a square that already holds a letter (a crossing word's, a wrong
    // guess) takes the new one in its place wherever the caret sits, which
    // a one-character field can't do on its own -- and select() to make
    // room doesn't work on iPhone, so filled squares used to swallow keys.
    //
    // IME composition (a Japanese keyboard's romaji or flick input) can't be
    // cancelled and fires several "input" events before the kana is
    // committed -- auto-advancing mid-composition would fling focus to the
    // next square before the reader is done. Wait for compositionend and
    // take what it committed (several kana run on along the word).
    var composing = false;
    gridEl.addEventListener("compositionstart", function () { composing = true; });
    gridEl.addEventListener("compositionend", function (e) {
      composing = false;
      var input = e.target.closest(".fc-xw-cell-input");
      if (input) typeText(input, e.data || input.value.slice(-1));
    });
    gridEl.addEventListener("beforeinput", function (e) {
      var input = e.target.closest(".fc-xw-cell-input");
      if (input && locked(input) && /^delete/.test(e.inputType || "")) { e.preventDefault(); return; }
      if (!input || composing || e.isComposing || e.inputType !== "insertText" || !e.data) return;
      e.preventDefault();
      typeText(input, e.data);
    });
    // Anything that still edits the field itself (autofill, a deletion,
    // a keyboard without beforeinput): keep its last character.
    gridEl.addEventListener("input", function (e) {
      var input = e.target.closest(".fc-xw-cell-input");
      if (!input || composing || e.isComposing || /Composition/.test(e.inputType || "")) return;
      var v = input.value;
      if (!v && locked(input)) { input.value = p.grid[input.dataset.r + "," + input.dataset.c]; return; }
      if (!v) { clearVerdict(input); if (pend && pend.input === input) pend = null; return; }
      typeText(input, kanaGrid && /[a-z]/i.test(v) ? v.replace(/[^a-z'\-]/gi, "").slice(-1) : v.slice(-1));
    });

    // The keyboard coming up (or the window resizing) can leave the square
    // I'm on, or its clue, under it: once it settles, bring them back.
    var vvTimer = null;
    function onViewport() {
      if (!gridEl.isConnected) { window.visualViewport.removeEventListener("resize", onViewport); return; }
      window.clearTimeout(vvTimer);
      vvTimer = window.setTimeout(function () {
        var a = document.activeElement;
        if (a && gridEl.contains(a) && a.classList.contains("fc-xw-cell-input")) reveal(a);
      }, 150);
    }
    if (window.visualViewport) window.visualViewport.addEventListener("resize", onViewport);

    function typeText(input, text) {
      // An IME or the field itself may already have changed a right square.
      if (locked(input)) input.value = p.grid[input.dataset.r + "," + input.dataset.c];
      input = redirect(input);
      if (!input) return;
      clearVerdict(input);
      text = text.replace(/\s+/g, "").toLowerCase();
      // Romaji into a kana square from a keyboard that skipped keydown
      // (iPhone's software keyboard sends some letters only as input).
      if (kanaGrid && /[a-z]/.test(text)) {
        var buf = (pend && pend.input === input ? pend.buf : "") + text.replace(/[^a-z'\-]/g, "");
        input.value = "";
        feedRomaji(input, buf);
        return;
      }
      if (!text) return;
      if (pend && pend.input === input) pend = null;
      // Several characters at once (a committed run of kana, a predictive
      // suggestion) fill the word's squares in turn.
      var chars = Array.from(text), at = input;
      for (var i = 0; i < chars.length && at; i++) {
        if (i) at = openFrom(step(at, 1));
        if (!at) break;
        at.value = kanaGrid ? kanaFor(chars[i]) : chars[i];
        verdict(at);
        input = at;
      }
      // Letter cells in a line are always one word (fits() never lets two
      // words run end to end), so the next cell along is still this word.
      go(openFrom(step(input, 1)));
    }

    // The nearest square in a direction, past clue and blank squares.
    function inputToward(input, dr, dc) {
      var r = +input.dataset.r + dr, c = +input.dataset.c + dc;
      for (; r >= 0 && c >= 0 && r < p.rows && c < p.cols; r += dr, c += dc) {
        var el = inputAt(r, c);
        if (el) return el;
      }
      return null;
    }
    // Tab / Shift-Tab: the next / previous word, in clue order.
    function wordStep(input, sign) {
      var list = p.placements.slice().sort(function (a, b) {
        return a.dir === b.dir ? a.row - b.row || a.col - b.col : a.dir === "across" ? -1 : 1;
      });
      var i = list.indexOf(activePlacement(input));
      var pl = list[(i + sign + list.length) % list.length];
      focusAt(pl.row + "," + pl.col, pl.dir);
    }
    gridEl.addEventListener("keydown", function (e) {
      var input = e.target.closest(".fc-xw-cell-input");
      if (!input || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (kanaGrid && /^[a-zA-Z'\-]$/.test(e.key)) {
        e.preventDefault();
        input = redirect(input);
        if (!input) return;
        var buf = (pend && pend.input === input ? pend.buf : "") + e.key.toLowerCase();
        input.value = "";
        feedRomaji(input, buf);
        return;
      }
      if (e.key === "Backspace" && pend && pend.input === input) {
        e.preventDefault();
        pend.buf = pend.buf.slice(0, -1);
        input.value = pend.buf;
        if (!pend.buf) pend = null;
        return;
      }
      // Backspace on a right square just steps back; it never clears one.
      if (e.key === "Backspace" && (!input.value || locked(input))) {
        var prev = step(input, -1);
        e.preventDefault();
        if (prev && !locked(prev)) { prev.value = ""; clearVerdict(prev); }
        if (prev) go(prev);
        return;
      }
      if (e.key === "Delete") { e.preventDefault(); if (!locked(input)) { input.value = ""; clearVerdict(input); } return; }
      if (e.key === "Tab") { e.preventDefault(); wordStep(input, e.shiftKey ? -1 : 1); return; }
      // Space flips direction where two words cross.
      if (e.key === " ") {
        e.preventDefault();
        if (placementsAt(input.dataset.r + "," + input.dataset.c).length > 1) { dir = dir === "across" ? "down" : "across"; setActive(input); }
        return;
      }
      var move = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[e.key];
      if (move) {
        e.preventDefault();
        // An arrow across the way I'm typing turns first, where a word
        // runs that way, as crossword apps do; the next press moves.
        var want = move[0] ? "down" : "across";
        if (want !== dir && placementsAt(input.dataset.r + "," + input.dataset.c).some(function (pl) { return pl.dir === want; })) {
          dir = want; setActive(input); return;
        }
        var t = inputToward(input, move[0], move[1]);
        if (t) { dir = want; go(t); }
      }
    });

    function bindJump(el) {
      el.addEventListener("click", function () { focusAt(el.dataset.start, el.dataset.dir); });
      el.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); focusAt(el.dataset.start, el.dataset.dir); } });
    }
    gridEl.querySelectorAll(".fc-xw-cell-clue[data-start]").forEach(bindJump);
    if (cluesEl) cluesEl.querySelectorAll("[data-start]").forEach(bindJump);
    // The clue line: its clue goes to that word, ‹ › to the one before or
    // after it. A tap there never takes focus from the square I'm in, so a
    // phone's keyboard stays up.
    function goClue(pl) { if (pl) focusAt(pl.row + "," + pl.col, pl.dir); }
    if (currentEl) {
      currentEl.addEventListener("mousedown", function (e) { if (e.target.closest("button")) e.preventDefault(); });
      lineText.addEventListener("click", function () { goClue(curPl); });
      currentEl.querySelectorAll(".fc-xw-cur-step").forEach(function (b) {
        b.addEventListener("click", function () {
          var i = clueOrder.indexOf(curPl), n = clueOrder.length;
          goClue(clueOrder[((i === -1 ? 0 : i) + Number(b.dataset.step) + n) % n]);
        });
      });
    }

    return {
      // The cell the reader was last in -- a toolbar/menu tap has taken focus
      // by the time Hint runs, so it can't just read document.activeElement.
      lastInput: function () { return lastInput; },
      // After a hint, on to the next square of the word.
      after: function (input) { pend = null; verdict(input); go(openFrom(step(input, 1)) || input); },
      // Check's answer, in the clue line until the next square is tapped.
      say: showLine,
      activeCells: function () {
        var pl = lastInput && activePlacement(lastInput);
        return pl ? cellsForPlacement(pl) : [];
      }
    };
  }

  // True when every square is filled in and right -- the puzzle is solved.
  // `wrong` (optional) collects the "r,c" of every square marked wrong.
  function checkGrid(gridEl, p, wrong) {
    var all = true;
    gridEl.querySelectorAll(".fc-xw-cell-input").forEach(function (input) {
      var v = input.value.trim();
      var cell = input.closest(".fc-xw-cell");
      cell.classList.remove("fc-xw-cell-correct", "fc-xw-cell-wrong");
      if (!v) { all = false; return; }
      var correct = p.grid[input.dataset.r + "," + input.dataset.c];
      cell.classList.add(v === correct ? "fc-xw-cell-correct" : "fc-xw-cell-wrong");
      if (v !== correct) { all = false; if (wrong) wrong.push(input.dataset.r + "," + input.dataset.c); }
    });
    return all;
  }
  function revealGrid(gridEl, p) {
    gridEl.querySelectorAll(".fc-xw-cell-input").forEach(function (input) {
      var right = p.grid[input.dataset.r + "," + input.dataset.c], cell = input.closest(".fc-xw-cell");
      // What I typed right stays mine; the rest reads as given, as a hint does.
      if (input.value !== right) cell.classList.add("fc-xw-cell-hinted");
      input.value = right;
      cell.classList.remove("fc-xw-cell-wrong");
      cell.classList.add("fc-xw-cell-correct");
    });
  }
  // One cell at a time, not the whole solution: the square I'm on unless
  // it's already right (empty or wrong alike), else the next not-right
  // square of that word, else the first in reading order.
  function hintGrid(gridEl, p, nav) {
    function inputFor(k) { var parts = k.split(","); return gridEl.querySelector('.fc-xw-cell-input[data-r="' + parts[0] + '"][data-c="' + parts[1] + '"]'); }
    function open(el) { return el && el.value !== p.grid[el.dataset.r + "," + el.dataset.c]; }
    var last = nav.lastInput();
    var target = open(last) ? last : null;
    if (!target) target = nav.activeCells().map(inputFor).filter(open)[0] || null;
    if (!target) target = [].filter.call(gridEl.querySelectorAll(".fc-xw-cell-input"), open)[0] || null;
    if (!target) return null; // every cell already right
    target.value = p.grid[target.dataset.r + "," + target.dataset.c];
    var cell = target.closest(".fc-xw-cell");
    cell.classList.remove("fc-xw-cell-wrong");
    cell.classList.add("fc-xw-cell-correct", "fc-xw-cell-hinted");
    nav.after(target);
    return target.dataset.r + "," + target.dataset.c;
  }
  // Clears every typed letter and verdict but keeps the same grid -- for
  // trying the same puzzle again, as opposed to New puzzle's fresh layout.
  function resetGridInputs(gridEl) {
    gridEl.querySelectorAll(".fc-xw-cell-input").forEach(function (input) {
      input.value = "";
      input.closest(".fc-xw-cell").classList.remove("fc-xw-cell-correct", "fc-xw-cell-wrong", "fc-xw-cell-hinted");
    });
  }

  // The toolbar: one row, as an iOS game screen has it. Leading, the title
  // menu (the puzzle or game); trailing, what I use mid-play -- a puzzle's
  // count, Hint and Check, a game's Hint, pause and count or clock -- and ⋯.
  // Everything else is in ⋯: New puzzle (a game's its own button too on a
  // wide window), How to play, Reveal / Clear / Save as PDF, and Stats.
  var NEW_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4v10M4 9h10"/></svg>';
  // A page with a folded corner and a down arrow: a file I keep.
  var PDF_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.5 2H5a1.5 1.5 0 0 0-1.5 1.5v11A1.5 1.5 0 0 0 5 16h8a1.5 1.5 0 0 0 1.5-1.5V6Z"/><path d="M10.5 2v4h4"/><path d="M9 8.5v4.5M7 11l2 2 2-2"/></svg>';
  var MENU_ACTIONS = [["howto", "How to play", INFO_ICON], ["reveal", "Reveal puzzle", EYE_ICON], ["reset", "Clear answers", RESET_ICON], ["print", "Save as PDF", PDF_ICON], ["stats", "Stats", STATS_ICON]];
  // A word search has no letters to type, so its Hint reveals a whole word.
  var WS_MENU_LABELS = { reset: "Clear found words" };
  // Match has nothing to reveal or print mid-game (a reveal would make the
  // clock meaningless): just a new game, or the same words again.
  var MT_MENU_LABELS = { howto: "How to play", reset: "Restart", stats: "Stats" };
  function optionLabel(opts, value) {
    var hit = opts.filter(function (o) { return String(Array.isArray(o) ? o[0] : o) === String(value); })[0];
    return hit ? (Array.isArray(hit) ? hit[1] : String(hit)) : "";
  }
  // How to play: the illustrated sheet (js/flashcards/how-to-play.js) for
  // this style -- a Sentences exercise its own.
  function openHowTo() {
    if (S.howToPlay) S.howToPlay.open(state.mode, { exercise: state.exercise });
  }
  function menuItemHtml(a, label) {
    return '<button type="button" class="fc-xw-menu-item" role="menuitem" id="fcXw' + a[0].charAt(0).toUpperCase() + a[0].slice(1) + '" data-action="' + a[0] + '">' +
      '<span class="menu-item-ic" aria-hidden="true">' + a[2] + '</span><span class="menu-item-tx">' + label + "</span></button>";
  }
  // `bare`: no puzzle to play (too few words) -- the title and a ⋯ of
  // settings + Stats, so the fix is still at hand.
  function toolbarHtml(bare) {
    var ws = state.mode === "wordsearch", ls = isGame(state.mode) && state.mode !== "match";
    // Listening and Sentences are games like Match: the same short menu,
    // a counter instead of Check.
    var mt = isGame(state.mode);
    var labels = mt ? MT_MENU_LABELS : ws ? WS_MENU_LABELS : {};
    var actions = bare ? MENU_ACTIONS.filter(function (a) { return a[0] === "stats"; })
      : mt ? MENU_ACTIONS.filter(function (a) { return MT_MENU_LABELS[a[0]]; }) : MENU_ACTIONS;
    var newLabel = mt ? "New game" : "New puzzle";
    // Word chain: Skip -- give up on this link -- first in ⋯ (its Hint
    // sits beside the field, where I'm typing).
    var typed = !bare && state.mode === "wordchain";
    if (typed) actions = [["skip", "Skip this link", SKIP_ICON]].concat(actions);
    // A puzzle's bar: how many words have a letter in every square (a word
    // search's: found), then Hint and Check as white buttons --
    // New puzzle (a game's New game) is in ⋯ at every size.
    if (!bare && !mt) {
      return '<div class="fc-xw-actions">' + titleMenuHtml() +
        '<div class="fc-xw-actions-end">' +
        '<span class="fc-ws-count" id="' + (ws ? "fcWsCount" : "fcXwCount") + '" aria-live="polite"></span>' +
        '<button type="button" class="done-btn fc-xw-word" id="fcXwHint" title="' + (ws ? "Reveal a word" : "Reveal a letter") + '">Hint</button>' +
        (ws ? "" : '<button type="button" class="done-btn fc-xw-word" id="fcXwCheck">Check</button>') +
        '<div class="section-menu fc-xw-menu">' +
        '<button type="button" class="section-menu-btn" aria-haspopup="true" aria-expanded="false" aria-label="More">' + MENU_ICON + "</button>" +
        '<div class="section-menu-list fc-xw-menu-list" role="menu" hidden>' +
        menuItemHtml(["newMenu", "", NEW_ICON], newLabel) +
        actions.map(function (a) { return menuItemHtml(a, labels[a[0]] || a[1]); }).join("") +
        "</div></div></div></div>";
    }
    return '<div class="fc-xw-actions">' + titleMenuHtml() +
      '<div class="fc-xw-actions-end">' +
      (bare ? "" : '<button type="button" class="fc-mt-pause-btn" id="fcMtPause" aria-label="Pause">' + PAUSE_ICON + "</button>" +
        (ls ? '<span class="fc-ws-count" id="fcLsCount" aria-label="Question"></span>'
          : '<span class="fc-mt-split" id="fcMtSplit" aria-live="polite" hidden></span><span class="fc-ws-count fc-mt-clock" id="fcMtClock" role="timer" aria-label="Time"></span>')) +
      '<div class="section-menu fc-xw-menu">' +
      '<button type="button" class="section-menu-btn" aria-haspopup="true" aria-expanded="false" aria-label="More">' + MENU_ICON + "</button>" +
      '<div class="section-menu-list fc-xw-menu-list" role="menu" hidden>' +
      (bare ? "" : menuItemHtml(["newMenu", "", NEW_ICON], newLabel)) +
      actions.map(function (a) { return menuItemHtml(a, labels[a[0]] || a[1]); }).join("") +
      "</div></div>" +
      "</div></div>";
  }


  // Wiring shared by the empty-state and full-puzzle renders below -- every
  // control has to work even when the current source/table pick has
  // nothing yet to build a grid from.
  // The setup rows' menus: one open at a time -- Words from's checklist
  // (state.tablesOpen, kept across the re-render each tick does) or a
  // single-choice menu (openPick, gone with the re-render a pick does).
  // Opening one lands focus on what's picked; closing goes back to its row.
  var openPick = null, tablesQuery = "";
  // A menu that won't fit under its row opens over it instead, as an iOS
  // popover flips -- scrolling the page to show it moved the setup up, and
  // it dropped back down when the menu closed. A phone's is a bottom sheet.
  function placeMenu(menu, row) {
    menu.classList.remove("fc-gs-menu-up");
    if (!row || !window.matchMedia || window.matchMedia("(max-width: 640px)").matches) return;
    var m = menu.getBoundingClientRect(), r = row.getBoundingClientRect();
    if (m.bottom > window.innerHeight && r.top - m.height - 8 >= 0) menu.classList.add("fc-gs-menu-up");
  }
  function setTablesOpen(panel, open) {
    if (open) closePick(panel, false);
    state.tablesOpen = open;
    var sheet = panel.querySelector("#fcXwSheet"), scrim = panel.querySelector(".fc-xw-scrim"), src = panel.querySelector("#fcXwSource");
    if (!sheet) return;
    sheet.hidden = !open;
    if (scrim) scrim.hidden = !open;
    if (src) src.setAttribute("aria-expanded", String(open));
    // Focus never scrolls anything by itself (preventScroll): the list is
    // brought to the ticked row by hand, so the sheet and the page stay put.
    if (open) {
      placeMenu(sheet, src);
      if (sheet.scrollIntoView) sheet.scrollIntoView({ block: "nearest" });
      var list = sheet.querySelector("#fcXwTablePicker"), first = list && list.querySelector("input:checked");
      if (first) {
        var row = first.closest("label") || first;
        list.scrollTop = Math.max(0, row.offsetTop - list.offsetTop - (list.clientHeight - row.offsetHeight) / 2);
        first.focus({ preventScroll: true });
      }
    } else {
      filterTables(panel, "");
      if (src) src.focus({ preventScroll: true });
    }
  }
  function openPickMenu(panel, name) {
    if (state.tablesOpen) setTablesOpen(panel, false);
    closePick(panel, false);
    var menu = panel.querySelector("#fcGsMenu-" + name), row = panel.querySelector('.fc-gs-pick[data-pick="' + name + '"]');
    if (!menu) return;
    openPick = name;
    menu.hidden = false;
    var scrim = panel.querySelector(".fc-xw-scrim");
    if (scrim) scrim.hidden = false;
    if (row) row.setAttribute("aria-expanded", "true");
    placeMenu(menu, row);
    if (menu.scrollIntoView) menu.scrollIntoView({ block: "nearest" });
    (menu.querySelector('[aria-checked="true"]') || menu.querySelector(".fc-gs-opt")).focus({ preventScroll: true });
  }
  function closePick(panel, refocus) {
    if (!openPick) return;
    var name = openPick;
    openPick = null;
    var menu = panel.querySelector("#fcGsMenu-" + name), row = panel.querySelector('.fc-gs-pick[data-pick="' + name + '"]');
    var scrim = panel.querySelector(".fc-xw-scrim");
    if (menu) menu.hidden = true;
    if (scrim && !state.tablesOpen) scrim.hidden = true;
    if (row) { row.setAttribute("aria-expanded", "false"); if (refocus) row.focus({ preventScroll: true }); }
  }
  // Search narrows the checklist as I type: a table shows when its name
  // (or its category's) has the words; a category with none left hides.
  function filterTables(panel, query) {
    tablesQuery = query;
    var picker = panel.querySelector("#fcXwTablePicker"), field = panel.querySelector("#fcXwSearch");
    if (!picker) return;
    if (field && field.value !== query) field.value = query;
    var q = query.trim().toLowerCase(), any = false;
    picker.querySelectorAll(".fc-xw-table-cat").forEach(function (cat) {
      var name = cat.querySelector(".fc-xw-table-cat-name"), catHit = !!(q && name && name.textContent.toLowerCase().indexOf(q) !== -1), shown = 0;
      cat.querySelectorAll(".fc-xw-table-check").forEach(function (row) {
        var hit = !q || catHit || row.textContent.toLowerCase().indexOf(q) !== -1;
        row.hidden = !hit;
        if (hit) shown++;
      });
      cat.hidden = !shown;
      if (shown) any = true;
    });
    var none = picker.querySelector(".fc-xw-table-none");
    if (none) none.hidden = any;
  }
  // Wired once per panel: outside clicks and Escape close the sheet.
  var optionsDocWired = false;
  function wireOptionsDismiss() {
    if (optionsDocWired) return;
    optionsDocWired = true;
    document.addEventListener("click", function (e) {
      // A control inside the sheet can re-render the panel before this runs,
      // detaching the clicked node -- that was a click inside, not outside.
      if (!e.target.isConnected || !currentPanel) return;
      var panel = currentPanel;
      if (openPick) {
        var menu = panel.querySelector("#fcGsMenu-" + openPick);
        if (menu && !menu.contains(e.target) && !(e.target.closest && e.target.closest('.fc-gs-pick[data-pick="' + openPick + '"]'))) closePick(panel, false);
      }
      if (!state.tablesOpen) return;
      var box = panel.querySelector("#fcXwSheet");
      if (!box || box.contains(e.target) || (e.target.closest && e.target.closest("#fcXwSource"))) return;
      setTablesOpen(panel, false);
    });
    document.addEventListener("keydown", function (e) {
      var panel = currentPanel;
      if (!panel || (!state.tablesOpen && !openPick)) return;
      if (e.key === "Escape") {
        // Escape in a search with words in it clears them first.
        if (e.target.id === "fcXwSearch" && e.target.value) { filterTables(panel, ""); return; }
        if (openPick) closePick(panel, true); else setTablesOpen(panel, false);
        return;
      }
      // Up / down walk the open menu's rows, as a native menu's.
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      var box = panel.querySelector(openPick ? "#fcGsMenu-" + openPick : "#fcXwSheet");
      if (!box) return;
      var items = [].filter.call(box.querySelectorAll(".fc-gs-opt, #fcXwSearch, #fcXwTablePicker input"), function (el) { return !el.closest("[hidden]"); });
      var at = items.indexOf(document.activeElement);
      if (!items.length) return;
      e.preventDefault();
      items[Math.max(0, Math.min(items.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))].focus();
    });
  }
  // Games from a keyboard: the arrows move between the board's tiles and
  // choices by where they sit on screen (Match's two columns, Sentences'
  // rows), Enter or Space picks, 1-9 picks a choice
  // by number, and Enter goes on when there's a Next / Play again to press.
  // A puzzle grid and a word search have their own arrow keys; a typed
  // field keeps its keys.
  var boardKeysWired = false;
  function wireBoardKeys() {
    if (boardKeysWired) return;
    boardKeysWired = true;
    function seen(el) { return !el.disabled && !el.closest("[hidden]") && el.getAttribute("aria-hidden") !== "true"; }
    document.addEventListener("keydown", function (e) {
      var panel = currentPanel;
      if (!panel || !state || !state.started || !isGame(state.mode) || state.mode === "wordchain" || panel.closest("[hidden]") || !panel.isConnected) return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      var focus = document.activeElement;
      if (focus && (/^(INPUT|TEXTAREA|SELECT)$/.test(focus.tagName) || focus.isContentEditable)) return;
      if (focus && focus.closest && focus.closest(".section-menu, .fc-xw-actions")) return;
      var board = panel.querySelector(".fc-mt, .fc-ls");
      if (!board) return;
      // Paused, only the pause card takes keys, never the game behind it.
      board = board.querySelector(".fc-mt-pause") || board;
      var items = [].filter.call(board.querySelectorAll("button"), seen);
      if (!items.length) return;
      var go = [].filter.call(board.querySelectorAll(".fc-ls-next, .fc-btn-primary"), seen)[0];
      // Numbers: the digits type, Backspace deletes, and Space (or : or .)
      // goes on to the day or the minutes, as 月 / 時 does -- / is the app's
      // own key for search.
      var pad = /^\d$/.test(e.key) ? e.key : e.key === "Backspace" ? "del" : /^[ :.]$/.test(e.key) ? "next" : "";
      var padKey = pad && board.querySelector('.fc-nm-key[data-k="' + pad + '"]');
      if (padKey && seen(padKey)) { e.preventDefault(); padKey.click(); return; }
      // Once Next (or Next round, Play again, Resume) shows, the choices are
      // done with: Enter presses it wherever focus is.
      if ((e.key === "Enter" || e.key === " ") && go) { e.preventDefault(); go.click(); return; }
      if (/^[1-9]$/.test(e.key)) {
        var choices = [].filter.call(board.querySelectorAll(".fc-ls-choice"), seen);
        var pick = choices[+e.key - 1];
        if (pick) { e.preventDefault(); pick.click(); }
        return;
      }
      var dir = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
      if (!dir) return;
      e.preventDefault();
      var at = items.indexOf(focus);
      if (at === -1) { (board.querySelector('[aria-pressed="true"]') || items.filter(function (el) { return !el.classList.contains("fc-ls-play"); })[0] || items[0]).focus(); return; }
      var r0 = focus.getBoundingClientRect();
      var cx = r0.left + r0.width / 2, cy = r0.top + r0.height / 2, best = null, bestScore = Infinity;
      items.forEach(function (el) {
        if (el === focus) return;
        var r = el.getBoundingClientRect();
        var dx = r.left + r.width / 2 - cx, dy = r.top + r.height / 2 - cy;
        var along = dx * dir[0] + dy * dir[1], across = Math.abs(dir[0] ? dy : dx);
        if (along <= 1) return;
        var score = along + across * 2;
        if (score < bestScore) { bestScore = score; best = el; }
      });
      // No layout to measure (nothing laid out yet): reading order.
      if (!r0.width && !r0.height) best = items[at + (dir[0] + dir[1] > 0 ? 1 : -1)] || null;
      if (best) best.focus();
    });
  }
  function bindControls(panel) {
    wireOptionsDismiss();
    wireBoardKeys();
    // Its own listener: iOS can skip a tap on a bare div that only the document hears.
    var scrim = panel.querySelector(".fc-xw-scrim");
    if (scrim) scrim.addEventListener("click", function () { closePick(panel, false); if (state.tablesOpen) setTablesOpen(panel, false); });
    var reset = panel.querySelector("#fcXwTablesReset");
    if (reset) reset.addEventListener("click", function () {
      state.source = "flashcards"; state.tables = []; state.lessons = {};
      saveSetup();
      generate();
      rerender();
      var f = currentPanel && currentPanel.querySelector('#fcXwTablePicker input[data-source="flashcards"]');
      if (f) f.focus({ preventScroll: true });
    });
    openPick = null;
    panel.querySelectorAll(".fc-gs-pick[data-pick]").forEach(function (row) {
      row.addEventListener("click", function () {
        if (openPick === row.dataset.pick) closePick(panel, false); else openPickMenu(panel, row.dataset.pick);
      });
    });
    panel.querySelectorAll(".fc-gs-opt").forEach(function (opt) {
      opt.addEventListener("click", function () {
        var key = opt.dataset.pick;
        if (key === "levels") {
          // A tick toggles that level and the menu stays open for the next
          // one, as an iOS multi-select menu does; All clears them.
          var v = opt.dataset.value, has = state.levels.indexOf(v) !== -1;
          state.levels = cleanLevels(!v ? [] : has ? state.levels.filter(function (x) { return x !== v; }) : state.levels.concat(v));
          openPick = null;
          saveSetup();
          generate();
          rerender();
          if (currentPanel) {
            openPickMenu(currentPanel, "levels");
            var same = currentPanel.querySelector('#fcGsMenu-levels .fc-gs-opt[data-value="' + v + '"]');
            if (same) same.focus({ preventScroll: true });
          }
          return;
        }
        openPick = null;
        state[key] = key === "size" ? parseInt(opt.dataset.value, 10) : opt.dataset.value;
        if (key === "layout") state.mode = gridModeFor(state.layout);
        saveSetup();
        generate();
        rerender();
        var again = currentPanel && currentPanel.querySelector('.fc-gs-pick[data-pick="' + key + '"]');
        if (again) again.focus({ preventScroll: true });
      });
    });
    var src = panel.querySelector("#fcXwSource");
    if (src) src.addEventListener("click", function () { setTablesOpen(panel, !state.tablesOpen); });
    var search = panel.querySelector("#fcXwSearch");
    if (search) {
      search.addEventListener("input", function () { filterTables(panel, search.value); });
      if (state.tablesOpen && tablesQuery) filterTables(panel, tablesQuery);
    }
    var back = panel.querySelector("#fcXwBack");
    if (back) back.addEventListener("click", backToSetup);
    // Ticking a table switches to tables and adds it; Flashcards (or
    // Tricky words) and tables don't mix -- ticking Flashcards clears the
    // tables, unticking the last table goes back to Flashcards. The game
    // rebuilds as I tick; the sheet stays open until Done.
    panel.querySelectorAll("#fcXwTablePicker input[type=checkbox]").forEach(function (cb) {
      cb.addEventListener("change", function () {
        if (cb.dataset.source) {
          if (!cb.checked) { cb.checked = true; return; }
          state.source = cb.dataset.source; state.tables = []; state.lessons = {};
        } else if (cb.dataset.lesson) {
          var lt = cb.dataset.lessonTable, had = state.lessons[lt] || [];
          state.lessons[lt] = cb.checked ? had.concat(cb.dataset.lesson) : had.filter(function (n) { return n !== cb.dataset.lesson; });
          if (!state.lessons[lt].length) delete state.lessons[lt];
        } else {
          var id = cb.dataset.tableId;
          if (state.source !== "table") { state.source = "table"; state.tables = []; state.lessons = {}; }
          var i = state.tables.map(String).indexOf(id);
          if (cb.checked && i === -1) state.tables.push(id);
          else if (!cb.checked && i !== -1) { state.tables.splice(i, 1); delete state.lessons[id]; }
          if (!state.tables.length) state.source = "flashcards";
        }
        // The tick re-renders the setup (the row's value, Start); keep the
        // list where it was scrolled and focus on the row just ticked.
        var list = panel.querySelector("#fcXwTablePicker"), top = list ? list.scrollTop : 0;
        var key = cb.dataset.source ? '[data-source="' + cb.dataset.source + '"]'
          : cb.dataset.lesson ? '[data-lesson-table="' + cb.dataset.lessonTable + '"][data-lesson="' + cb.dataset.lesson + '"]'
          : '[data-table-id="' + cb.dataset.tableId + '"]';
        saveSetup();
        generate();
        rerender();
        var again = currentPanel && currentPanel.querySelector("#fcXwTablePicker");
        if (!again) return;
        again.scrollTop = top;
        var row = again.querySelector("input" + key);
        if (row) row.focus({ preventScroll: true });
      });
    });
  }

  // Every Practice redraw rebuilds every panel. A puzzle or game part-way
  // through isn't thrown away: its panel -- the board, what's typed, the
  // clock -- is set aside and put back in place of the fresh one. Going
  // to another tab pauses it first, and it comes back with that tab; a
  // redraw of the same tab from outside puts it straight back, still
  // running, the field I was typing in still focused. `keep` gets the tab
  // about to show; this file's own redraws (rerender) start afresh.
  var keptPanels = {};
  function keep(nextTab) {
    var own = ownRedraw;
    ownRedraw = false;
    var panel = currentPanel;
    if (!panel || !panel.isConnected || !state || !state.started || !state.puzzle || panelPuzzle !== state.puzzle) return;
    var kind = state === states.games ? "games" : "puzzles";
    var staying = nextTab === (kind === "games" ? "games" : "crosswords");
    if (staying && own) return;
    if (!staying && activeGame && activeGame.pause) { activeGame.pause(); saveGame(); }
    var focused = staying && panel.contains(document.activeElement) ? document.activeElement : null;
    keptPanels[kind] = { panel: panel, puzzle: state.puzzle, game: activeGame, focused: focused };
  }
  function renderCrosswords(panel) { renderTab(panel, "puzzles"); }
  function renderGames(panel) { renderTab(panel, "games"); }
  function renderQuiz(panel) { renderTab(panel, "quiz"); }
  function renderTab(panel, kind) {
    if (!panel) return;
    state = states[kind];
    if (kind === "quiz") {
      stopMatchTimer();
      activeGame = null;
      currentPanel = panel;
      panelPuzzle = null;
      renderQuizSetup(panel);
      return;
    }
    var kept = keptPanels[kind];
    delete keptPanels[kind];
    if (kept && state.started && kept.puzzle === state.puzzle) {
      panel.replaceWith(kept.panel);
      currentPanel = kept.panel;
      panelPuzzle = kept.puzzle;
      activeGame = kept.game;
      if (kept.focused && kept.focused.isConnected) kept.focused.focus({ preventScroll: true });
      return;
    }
    stopMatchTimer();
    activeGame = null;
    currentPanel = panel;
    panelPuzzle = null;
    // Below MIN_WORDS there's no real puzzle to show -- iOS's empty-state
    // view instead of a two-word grid: what's missing, one grey line on
    // why, and the way forward (Choose tables opens Words from on the setup
    // screen; Try again deals the same words again where luck is the issue).
    function notEnough(title, msg, canRetry) {
      var pick = state.mode !== "sentences" && state.mode !== "numbers";
      panel.innerHTML = toolbarHtml(true) + '<div class="fc-empty fc-xw-empty"><p class="fc-empty-title">' + title + "</p>" +
        '<p class="fc-empty-sub">' + msg + "</p>" +
        (pick ? '<button type="button" class="fc-btn fc-btn-primary fc-btn-block" id="fcXwChoose">Choose tables</button>' : "") +
        (canRetry ? '<button type="button" class="fc-btn" id="fcXwRetry">Try again</button>' : "") + "</div>";
      bindControls(panel);
      bindMenu(panel, {});
      var retry = document.getElementById("fcXwRetry"), choose = document.getElementById("fcXwChoose");
      if (retry) retry.addEventListener("click", function () { generate(); rerender(); });
      if (choose) choose.addEventListener("click", function () { backToSetup(); setTablesOpen(currentPanel, true); });
    }
    if (!state.started) { renderSetup(panel); return; }
    if (state.mode === "numbers" && state.puzzle && state.poolCount < MIN_WORDS) {
      notEnough("No recordings yet", "They load the first time I’m online — try again in a moment.", true);
      return;
    }
    var orFlashcards = state.source === "flashcards" ? " Choose tables, or add words to flashcards." : "";
    if (!state.puzzle) generate();
    if (state.poolCount < MIN_WORDS) {
      if (state.source === "table" && !state.tables.length) notEnough("No tables chosen", "Choose a table to build a puzzle from.", false);
      else notEnough("Not enough words", "A puzzle needs at least " + MIN_WORDS + " usable words" + (state.poolCount ? " — this has " + state.poolCount : "") + "." + orFlashcards, false);
      return;
    }
    var p = state.puzzle;
    panelPuzzle = p;
    if (state.mode === "wordchain" && !p.start) {
      notEnough("No chain to start", "None of these words can start a chain — each ends on a kana no other word starts with.", false);
      return;
    }
    if (p.placements.length < MIN_WORDS && state.mode !== "wordchain") {
      notEnough("Not enough crossings", "These words don’t cross each other enough to make a puzzle." + orFlashcards, true);
      return;
    }
    var arroword = state.mode === "arroword";
    var wordsearch = state.mode === "wordsearch";
    var romajiMode = playScript() === "romaji";
    var placedCount = p.placements.length;
    var wanted = Math.min(state.size, state.poolCount);
    // Only worth a line when the grid came up short -- a full puzzle
    // speaks for itself.
    var footnote = placedCount < wanted ? placedCount + " of " + wanted + " words fit — New puzzle tries another mix." : "";
    var titleLabel = state.source === "table" ? tablesSummary() : "Flashcards";
    var printTitle = optionLabel(MODE_OPTS, state.mode);
    var scriptLabel = SCRIPT_OPTS.filter(function (o) { return o[0] === playScript(); })[0][1];
    var printMeta = titleLabel + " · " + placedCount + " words · " + scriptLabel;

    if (state.mode === "listening") {
      panel.innerHTML = toolbarHtml() + PROG_HTML + '<div class="fc-ls"></div>';
      bindControls(panel);
      var board = panel.querySelector(".fc-ls");
      // No sound at all -- say so plainly rather than show a silent game.
      if (!canSpeak()) {
        board.innerHTML = '<p class="fc-xw-footnote">Listening needs sound, and this device has no Japanese voice. ' +
          "The app’s recorded words load the first time I’m online — try again in a moment.</p>" +
          '<div class="fc-xw-actions"><button type="button" class="fc-btn" id="fcLsRetry">Try again</button></div>';
        document.getElementById("fcLsRetry").addEventListener("click", rerender);
        document.getElementById("fcMtPause").hidden = true;
        bindMenu(panel, { reset: rerender });
        return;
      }
      var listen = wireListening(board, document.getElementById("fcLsCount"), p, takeSaved());
      document.getElementById("fcMtPause").addEventListener("click", listen.pause);
      bindMenu(panel, { reset: listen.restart });
      return;
    }
    if (state.mode === "numbers") {
      panel.innerHTML = toolbarHtml() + PROG_HTML + '<div class="fc-ls fc-nm"></div>';
      bindControls(panel);
      var numbers = wireNumbers(panel.querySelector(".fc-nm"), document.getElementById("fcLsCount"), p, takeSaved());
      document.getElementById("fcMtPause").addEventListener("click", numbers.pause);
      bindMenu(panel, { reset: numbers.restart });
      return;
    }
    if (state.mode === "wordchain") {
      panel.innerHTML = toolbarHtml() + PROG_HTML + '<div class="fc-ls fc-wc"></div>';
      bindControls(panel);
      var chain = wireTypedChain(panel.querySelector(".fc-wc"), document.getElementById("fcLsCount"), p, takeSaved());
      document.getElementById("fcMtPause").addEventListener("click", chain.pause);
      bindMenu(panel, { reset: chain.restart, skip: chain.skip });
      return;
    }
    if (state.mode === "sentences") {
      panel.innerHTML = toolbarHtml() + PROG_HTML + '<div class="fc-ls fc-sb"></div>';
      bindControls(panel);
      var build = wireSentences(panel.querySelector(".fc-sb"), document.getElementById("fcLsCount"), p, takeSaved());
      document.getElementById("fcMtPause").addEventListener("click", build.pause);
      bindMenu(panel, { reset: build.restart });
      return;
    }
    if (state.mode === "match") {
      panel.innerHTML = toolbarHtml() + PROG_HTML + '<div class="fc-mt-game"><div class="fc-mt"></div></div>';
      bindControls(panel);
      var game = wireMatch(panel.querySelector(".fc-mt"), document.getElementById("fcMtClock"), p, romajiMode, takeSaved());
      document.getElementById("fcMtPause").addEventListener("click", game.pause);
      bindMenu(panel, { reset: game.restart });
      return;
    }

    // Toolbar and its progress line, then the puzzle. A crossword: the clue
    // line over the grid, the clue list and Notes beside it on a landscape
    // window, under it otherwise (fitGrid). A word search: the grid, its
    // list beside it where there's room.
    var head = '<header class="fc-xw-print-head"><h2 class="fc-xw-print-title">' + esc(printTitle) + "</h2>" +
      '<p class="fc-xw-print-meta">' + esc(printMeta) + "</p></header>";
    panel.innerHTML =
      toolbarHtml() + (wordsearch ? "" : PROG_HTML.replace('class="fc-mt-prog"', 'class="fc-mt-prog fc-mt-prog-dense fc-xw-prog"')) +
      (footnote ? '<p class="fc-xw-footnote">' + esc(footnote) + "</p>" : "") +
      (wordsearch
        ? '<div class="fc-xw-puzzle print-target fc-xw-puzzle-ws">' + head +
          '<div class="fc-xw-main"><div class="fc-xw-gridwrap">' + wordSearchGridHtml(p, romajiMode, state.wsFurigana) + "</div></div>" +
          '<div class="fc-xw-side">' + wordSearchListHtml(p, state.wsNotes, state.wsWrite) + "</div></div>"
        : '<div class="fc-xw-puzzle fc-xw-play print-target' + (arroword ? " fc-xw-puzzle-arroword" : "") + '" data-rows="' + p.rows + '" data-cols="' + p.cols + '">' + head +
          '<div class="fc-xw-main">' + clueLineHtml() +
          '<div class="fc-xw-gridwrap"><div class="fc-xw-grid">' + gridHtml(p, arroword, romajiMode) + "</div></div></div>" +
          '<div class="fc-xw-side">' + clueListHtml(p, arroword) + notesHtml() + "</div></div>");

    fitPuzzle();
    bindControls(panel);
    var notes = document.getElementById("fcXwNotes");
    if (notes) {
      // The pad grows with its text rather than scrolling inside itself:
      // a line more each time it overflows (rows, as CSP allows no inline
      // height).
      var fitNotes = function () {
        notes.rows = 3;
        while (notes.scrollHeight > notes.clientHeight && notes.rows < 100) notes.rows++;
      };
      notes.value = state.notes;
      fitNotes();
      notes.addEventListener("input", function () { state.notes = notes.value; fitNotes(); });
    }
    panel.querySelectorAll(".fc-ws-note").forEach(function (field) {
      field.addEventListener("input", function () { state.wsNotes[field.dataset.i] = field.value; });
      field.addEventListener("keydown", function (e) { if (e.key === "Enter") field.blur(); });
    });
    // A solved grid or word search goes to the Dashboard's log, once per
    // puzzle: the time from when it appeared and how many letters / words
    // were revealed. Revealing the whole puzzle means it wasn't solved.
    var solve = { start: Date.now(), help: 0, done: false, missed: {} };
    // A word I needed a letter of, or got a square of wrong, is missed.
    function missCells(keys) {
      p.placements.forEach(function (pl) {
        var cells = cellsForPlacement(pl);
        if (keys.some(function (k) { return cells.indexOf(k) !== -1; })) solve.missed[pl.id] = true;
      });
    }
    // `pieces` is what a hint reveals one of (words in a word search,
    // squares in a grid): all of them revealed isn't solving it either.
    function solved(n, pieces) {
      if (solve.done) return;
      solve.done = true;
      var ms = Date.now() - solve.start, key = setupKey(p.placements.length);
      var counted = solve.help < pieces, best = bestTime(key, state.mode);
      if (counted) recordRun({ mode: state.mode, n: n, ms: ms, help: solve.help, setup: key, missed: Object.keys(solve.missed) });
      showSolved(ms, counted, counted && !solve.help && (best === null || ms < best)); // a first time is a best, as in Match
    }
    // Reveal puzzle ends it too: the same finish card, never counted, so
    // Hint and Check don't sit there live over a filled-in grid.
    function revealed(fill) {
      if (solve.done) return;
      solve.done = true; // first, so filling the last word doesn't count as solving
      fill();
      showSolved(Date.now() - solve.start, false, false, true);
    }
    // Clear answers on a finished puzzle plays the same grid again from
    // the start: a fresh clock, no card, Hint and Check back.
    function clearFinished() {
      if (!solve.done) return false;
      rerender();
      return true;
    }
    // Solved: the game's finish card -- the time, the words and the help
    // I needed, New puzzle and Stats -- where the clue line was, the solved
    // grid left under it to look over. Hint and Check have nothing left
    // to do.
    function showSolved(ms, counted, isBest, gaveUp) {
      var n = p.placements.length, h = solve.help;
      var helpText = !h ? "no hints" : h + (wordsearch ? (h === 1 ? " word" : " words") : (h === 1 ? " letter" : " letters")) + " revealed";
      var current = panel.querySelector(".fc-xw-current");
      if (current) current.hidden = true;
      ["fcXwHint", "fcXwCheck"].forEach(function (id) { var b = document.getElementById(id); if (b) b.disabled = true; });
      // After the keystroke that solved it has moved on to its next square,
      // so the grid is left without a focused word (and a phone's keyboard
      // goes down).
      window.setTimeout(function () { if (document.activeElement && panel.contains(document.activeElement)) document.activeElement.blur(); }, 0);
      var card = document.createElement("div");
      card.className = "fc-mt-done fc-mt-finish fc-xw-done";
      card.setAttribute("role", "status");
      card.innerHTML = '<p class="fc-mt-done-time">' + formatClock(ms) + "</p>" +
        (isBest ? '<p class="fc-mt-badge">' + STAR_ICON + "New best</p>" : "") +
        '<p class="fc-mt-done-meta">' + (gaveUp ? "Revealed" : "Solved") + " · " + n + (n === 1 ? " word" : " words") + (gaveUp ? "" : " · " + helpText) + "</p>" +
        (counted ? "" : '<p class="fc-mt-done-note">Every ' + (wordsearch ? "word" : "square") + " was revealed, so it isn’t counted.</p>") +
        doneActionsHtml("fcXwAgain", "New puzzle");
      panel.querySelector(".fc-xw-puzzle").before(card);
      fitPuzzle();
      countUpClock(card.querySelector(".fc-mt-done-time"), ms);
      bindDoneActions("fcXwAgain");
      card.scrollIntoView({ block: "nearest" });
    }
    // Save as PDF: the sheet drawn by puzzle-pdf.js, answer key last.
    function savePdf() {
      var pdf = window.RaumeStudy.flashcards.puzzlePdf;
      if (!pdf) return;
      var wsAnswers = wordsearch ? p.placements.map(function (pl) {
        var entry = vocabIndex()[pl.id];
        var reading = entry ? String(entry.jpReading || "").replace(/^〜/, "").trim() : "";
        return /[一-龯々]/.test(pl.answer) && reading ? pl.answer + "（" + reading + "）" : pl.answer;
      }) : null;
      pdf.save({ mode: state.mode, puzzle: p, title: printTitle, meta: printMeta, wsAnswers: wsAnswers },
        "raume-" + state.mode + "-" + window.RaumeStudy.flashcards.store.localDateStr(new Date()) + ".pdf")
        .catch(function (e) { console.error("Puzzles: could not make the PDF", e); });
    }
    if (wordsearch) {
      var ws = wireWordSearch(panel.querySelector(".fc-ws-grid"), panel.querySelector(".fc-ws-list"), document.getElementById("fcWsCount"), p,
        function () { solved(p.placements.length, p.placements.length); });
      bindMenu(panel, {
        hint: function () { solve.help++; var pl = ws.revealOne(); if (pl) solve.missed[pl.id] = true; },
        reveal: function () { revealed(ws.revealAll); },
        reset: function () { if (!clearFinished()) ws.reset(); },
        print: savePdf
      });
      return;
    }
    var gridEl = panel.querySelector(".fc-xw-grid"), cluesEl = panel.querySelector(".fc-xw-clues");
    // Words filled in: every square has a letter, right or not (a romaji
    // syllable still waiting for its kana isn't one yet) -- the bar's count,
    // its progress line, and a quiet row with a dot in the list. Counted
    // after the keystroke settles, once however many squares it filled.
    // A word with every square right is done: its squares take the right
    // wash and its row a ✓ in the dot's place. Only a whole word shows,
    // so no single square gives itself away; a square shared with a done
    // word is right already, and locked. Worked out from the squares every
    // time, so Hint, Reveal, Clear and a fix after Check all agree.
    var kanaGrid = playScript() !== "romaji", fillQueued = false, segs = null;
    function countFilled() {
      fillQueued = false;
      if (!gridEl.isConnected) return;
      var n = 0, done = {};
      p.placements.forEach(function (pl) {
        var keys = cellsForPlacement(pl), els = keys.map(function (k) {
          var parts = k.split(",");
          return gridEl.querySelector('.fc-xw-cell-input[data-r="' + parts[0] + '"][data-c="' + parts[1] + '"]');
        });
        var full = els.every(function (el) { return el && el.value && !(kanaGrid && /[a-z]/i.test(el.value)); });
        var right = full && els.every(function (el, i) { return el.value === p.grid[keys[i]]; });
        if (full) n++;
        if (right) keys.forEach(function (k) { done[k] = true; });
        var li = cluesEl && cluesEl.querySelector('[data-start="' + pl.row + "," + pl.col + '"][data-dir="' + pl.dir + '"]');
        if (li) { li.classList.toggle("fc-xw-clue-filled", full); li.classList.toggle("fc-xw-clue-right", right); }
      });
      gridEl.querySelectorAll(".fc-xw-cell-input").forEach(function (el) {
        el.closest(".fc-xw-cell").classList.toggle("fc-xw-cell-done", !!done[el.dataset.r + "," + el.dataset.c]);
      });
      var count = document.getElementById("fcXwCount");
      if (count) count.textContent = n + " / " + p.placements.length;
      var prog = document.getElementById("fcGameProg");
      if (prog) {
        if (!segs) {
          prog.innerHTML = '<span class="fc-mt-prog-round">' + p.placements.map(function () { return '<i class="fc-mt-seg"></i>'; }).join("") + "</span>";
          prog.setAttribute("aria-valuemax", p.placements.length);
          segs = prog.querySelectorAll(".fc-mt-seg");
        }
        [].forEach.call(segs, function (seg, i) { seg.classList.toggle("fc-xw-seg-on", i < n); });
        prog.setAttribute("aria-valuenow", n);
      }
    }
    function queueFilled() {
      if (fillQueued) return;
      fillQueued = true;
      if (window.requestAnimationFrame) window.requestAnimationFrame(countFilled); else window.setTimeout(countFilled, 0);
    }
    var nav = wireGrid(gridEl, cluesEl, panel.querySelector(".fc-xw-current"), p, arroword, playScript(),
      function () { solved(p.placements.length, gridEl.querySelectorAll(".fc-xw-cell-input").length); }, queueFilled);
    countFilled();

    document.getElementById("fcXwCheck").addEventListener("click", function () {
      var wrong = [];
      var all = checkGrid(gridEl, p, wrong);
      missCells(wrong);
      // Right squares already show as they're typed, so Check always says
      // what it found -- otherwise a grid with no mistakes looked unchanged.
      var empty = [].filter.call(gridEl.querySelectorAll(".fc-xw-cell-input"), function (i) { return !i.value.trim(); }).length;
      var cells = gridEl.querySelectorAll(".fc-xw-cell-input").length;
      var left = empty ? empty + (empty === 1 ? " square" : " squares") + " to go" : "";
      nav.say("Check", all ? "✓ Solved"
        : empty === cells ? "Nothing typed yet"
        : wrong.length ? "✕ " + wrong.length + " wrong" + (left ? " · " + left : "")
        : "✓ All right so far · " + left);
      if (all) solved(p.placements.length, gridEl.querySelectorAll(".fc-xw-cell-input").length);
    });
    bindMenu(panel, {
      hint: function () { solve.help++; var k = hintGrid(gridEl, p, nav); if (k) missCells([k]); },
      reveal: function () { revealed(function () { revealGrid(gridEl, p); countFilled(); }); },
      reset: function () { if (!clearFinished()) { resetGridInputs(gridEl); countFilled(); } },
      print: savePdf
    });
  }

  // The ⋯ menu's items: New puzzle and Print are the same for every style,
  // the reveal / clear actions come from the style's own wiring.
  function bindMenu(panel, actions) {
    actions.newMenu = function () { generate(); rerender(); };
    actions.stats = openStats;
    actions.howto = openHowTo;
    var hint = panel.querySelector("#fcXwHint");
    if (hint && actions.hint) hint.addEventListener("click", actions.hint);
    var menu = panel.querySelector(".fc-xw-menu");
    menu.querySelectorAll(".fc-xw-menu-item").forEach(function (item) {
      item.addEventListener("click", function () {
        // The shared handler in interactions.js opens/closes on the ⋯ button
        // and outside taps; a chosen item closes it here.
        menu.querySelector(".section-menu-list").hidden = true;
        menu.querySelector(".section-menu-btn").setAttribute("aria-expanded", "false");
        actions[item.dataset.action]();
      });
    });
  }

  // Stats' "Practise these": the chosen style, from just these words.
  function playWords(kind, mode, ids) {
    var st = states[kind];
    st.mode = mode; st.source = "tricky"; st.trickyIds = ids.slice(); st.tables = []; st.lessons = {}; st.tablesOpen = false;
    st.puzzle = null; st.started = true;
    state = st;
    generate();
  }

  states.puzzles = freshState("puzzles");
  states.games = freshState("games");
  // The list of recordings can land after Games' setup is on screen.
  window.RaumeStudy.shared.speech.audioReady().then(function () {
    if (states.games.mode !== "numbers" || states.games.started) return;
    states.games.puzzle = null;
    if (state === states.games && currentPanel && currentPanel.isConnected) rerender();
  });
  states.quiz = freshState("quiz");
  state = states.puzzles;

  return {
    playWords: playWords,
    keep: keep,
    renderCrosswords: renderCrosswords,
    renderGames: renderGames,
    renderQuiz: renderQuiz,
    quizWords: quizWords,
    lessonsText: lessonsText,
    // a Numbers best's Kind, named as the setup does
    numberSetName: function (set) { return set === "all" ? "All kinds" : optionLabel(NUMBER_SETS, set); },
    // each style's hue, for its Stats (puzzle-stats.js)
    modeHue: function (mode) { return MODE_TILES[mode] ? MODE_TILES[mode][0] : ""; },
    // pure hooks for scripts/smoke-test.js
    __testHooks: {
      wordPool: wordPool, flashcardsWordPool: flashcardsWordPool, tableWordPool: tableWordPool, quizPick: quizPick, lessonsText: lessonsText, weightedOrder: weightedOrder, generate: generate,
      buildGrid: buildGrid, buildWordSearch: buildWordSearch, buildMatch: buildMatch, buildListening: buildListening, numberPool: numberPool, buildNumbers: buildNumbers, numberRight: numberRight, sentencePool: sentencePool, particleBlanks: particleBlanks, particleOk: particleOk, meaningChoices: meaningChoices, tileSegments: tileSegments, chainDictionary: chainDictionary, meaningList: meaningList, chainHead: chainHead, chainTail: chainTail, chainWordHtml: chainWordHtml, matchRounds: matchRounds, bestTime: bestTime, toHiragana: toHiragana, toKatakana: toKatakana, scriptedAnswer: scriptedAnswer,
      foldRomajiForGrid: foldRomajiForGrid, isGiveaway: isGiveaway, splitReading: splitReading,
      // the tab showing (or last shown): Puzzles' or Games' settings
      get state() { return state; }, states: states
    }
  };
})();
