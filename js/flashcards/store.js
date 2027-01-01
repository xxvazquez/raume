// Flashcards -- state & storage (RaumeStudy.flashcards.store).
//
// The versioned, validated, disposable local cache plus the guest-vs-signed-in
// mode preference. In guest mode this cache *is* the record (its own
// localStorage key); signed in it is only a read-through copy of Supabase plus
// an offline outbox. Also holds the small shared vocabulary of the feature
// (direction ids/labels, rating names) and two persistence helpers (uuid,
// localDateStr). See the load-order comment in index.html.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.flashcards = window.RaumeStudy.flashcards || {};
window.RaumeStudy.flashcards.store = (function () {
  "use strict";

  // en-wr / en-wk: English -> the word handwritten on a pad
  // (js/flashcards/write-card.js), in kana or as it's written with its
  // kanji -- each off until switched on in Settings.
  // The order is the order a word's new cards join, one a day: meaning,
  // then saying it (English -> romaji), then the rest.
  // en-sb: English -> the sentence, built from its own tiles and a few
  // wrong ones (js/flashcards/sentence-card.js) -- only for a Sentences row
  // whose tiles still spell it; off until switched on, and never needed for
  // a word to count as mastered.
  // jk-ro: a word's kanji -> its reading, the word shown without furigana
  // -- only once every kanji in it is marked Known (vocab-index.js
  // readingReady, checked at the deal), off until switched on, never needed
  // for mastered.
  // au-en / au-ro: listen first -- the word's recording plays and nothing
  // written shows until I answer: its meaning (au-en, words) or the
  // sentence in romaji (au-ro, dictation, Sentences rows as en-sb). Only
  // for a row with its own recording (vocab-index.js listenReady); off
  // until switched on, never needed for mastered.
  // kc-ro: a Kanji row's kanji -> its reading in a word, as a teacher asks
  // it: the word bare (data/kanji-readings.js), its on'yomi word and its
  // kun'yomi word in turn (vocab-index.js kanjiReadingView). Off until
  // switched on, never needed for mastered.
  // Retired: pi-ro (Picture -> Romaji, with the drawings), jp-ro (Kanji ->
  // romaji, any one of a lone kanji's readings) and jp-vf / jp-vn (Verb ->
  // its polite / plain form). They stay known directions so their saved cards
  // and history load; no word offers them and none is dealt.
  var DIRECTIONS = ["jp-en", "en-ro", "jp-ro", "ro-en", "en-sb", "jk-ro", "kc-ro", "au-en", "au-ro", "en-wr", "en-wk", "jp-vf", "jp-vn", "pi-ro"];
  function isWriteDirection(d) { return d === "en-wr" || d === "en-wk"; }
  function isListenDirection(d) { return d === "au-en" || d === "au-ro"; }
  // Off until switched on, and sent up apart from the rest: an account whose
  // database predates one refuses its cards, which mustn't stop a word.
  function isOptInDirection(d) { return isWriteDirection(d) || isListenDirection(d) || d === "en-sb" || d === "jk-ro" || d === "kc-ro"; }
  var RETIRED = { "jp-ro": true, "jp-vf": true, "jp-vn": true, "pi-ro": true };
  function isRetiredDirection(d) { return RETIRED[d] === true; }
  // Settings › Answer in kana: English → Romaji cards are answered in kana
  // instead. Kept in localStorage and synced with the account's other
  // preferences (data-ops.js syncPrefs); in memory too, for when
  // localStorage can't be used.
  var ANSWER_KANA_KEY = "raume-answer-kana", answerKanaMem = null;
  function answerInKana() {
    try { return localStorage.getItem(ANSWER_KANA_KEY) === "1"; } catch (e) { return !!answerKanaMem; }
  }
  function setAnswerInKana(on) {
    answerKanaMem = !!on;
    try { if (on) localStorage.setItem(ANSWER_KANA_KEY, "1"); else localStorage.removeItem(ANSWER_KANA_KEY); } catch (e) {}
  }
  // Settings › Time per card / Time per kana: seconds to answer before the
  // card reveals itself as a miss, 0 for no clock. Synced like Answer in
  // kana.
  var SECONDS_STEPS = [0, 10, 15, 20, 30], secondsMem = {};
  function readSeconds(key) {
    var v = 0;
    try { v = Number(localStorage.getItem(key)) || 0; } catch (e) { v = secondsMem[key] || 0; }
    return SECONDS_STEPS.indexOf(v) >= 0 ? v : 0;
  }
  function writeSeconds(key, v) {
    v = SECONDS_STEPS.indexOf(Number(v)) >= 0 ? Number(v) : 0;
    secondsMem[key] = v;
    try { if (v) localStorage.setItem(key, String(v)); else localStorage.removeItem(key); } catch (e) {}
  }
  function cardSeconds() { return readSeconds("raume-card-seconds"); }
  function setCardSeconds(v) { writeSeconds("raume-card-seconds", v); }
  function kanaSeconds() { return readSeconds("raume-kana-seconds"); }
  function setKanaSeconds(v) { writeSeconds("raume-kana-seconds", v); }
  // Each card's name in words: what it shows to what I answer, as the
  // sync list names it (Settings names its row with it). A written or sentence card's instruction above its pad or pieces is vocab-index.js askLabelFor.
  var DIRECTION_LABEL = {
    "jp-en": "Japanese to English",
    "jp-ro": "Kanji to romaji",
    "ro-en": "Romaji to English",
    "en-ro": "English to romaji",
    "en-wr": "English to kana by hand",
    "en-wk": "English to kanji by hand",
    "en-sb": "English to Japanese sentence",
    "jk-ro": "Word in kanji to reading",
    "kc-ro": "Kanji to reading",
    "au-en": "Sound to English",
    "au-ro": "Sound to romaji",
    "jp-vf": "Verb to polite form",
    "jp-vn": "Verb to plain form",
    "pi-ro": "Name the picture"
  };
  var RATING_NAMES = ["Again", "Hard", "Good", "Easy"];
  // localStorage keys.
  var CACHE_KEY = "raume-flashcards-cache-v1";
  var GUEST_CACHE_KEY = "raume-flashcards-guest-v1";
  var MODE_KEY = "raume-flashcards-mode";
  var CACHE_SCHEMA_VERSION = 1;

  // Two ways to use Flashcards: signed in (Supabase is authoritative) or
  // entirely on-device ("guest" mode -- localStorage only, no account, no
  // network, nothing to set up). Guest mode is a stored preference, not a
  // session -- it's guest mode whenever there's no active Supabase session and
  // the user has previously chosen it. The active session is pushed in here by
  // the auth layer (data-ops) via setSession().
  //
  // inMemoryMode is a same-pageview fallback for when localStorage itself
  // is unavailable (private browsing in some browsers throws on any access,
  // rather than just declining to persist) -- without it, choosing "guest
  // mode" would silently fail to take effect at all rather than just fail
  // to be *remembered* next visit.
  //
  // The mode is read from storage once and then kept here: getCache() asks
  // for it on every call -- once per word while a list renders -- and a
  // storage read each time (or, where storage throws, a thrown error each
  // time) was most of a long list render's cost. Another tab changing it
  // arrives as a "storage" event.
  var inMemoryMode = null, modeLoaded = false;
  var currentSession = null;
  function setSession(session) { currentSession = session; }
  function getStoredMode() {
    if (!modeLoaded) {
      try { inMemoryMode = localStorage.getItem(MODE_KEY); } catch (e) {}
      modeLoaded = true;
    }
    return inMemoryMode;
  }
  function setStoredMode(m) {
    inMemoryMode = m; modeLoaded = true;
    try { if (m) localStorage.setItem(MODE_KEY, m); else localStorage.removeItem(MODE_KEY); } catch (e) {}
  }
  window.addEventListener("storage", function (e) {
    if (e.key === MODE_KEY || e.key === null) modeLoaded = false;
  });
  function isGuestMode() { return !currentSession && getStoredMode() === "guest"; }
  function hasActiveSession() { return isGuestMode() || !!currentSession; }

  // The N5 journey (dashboard.js): every word ever mastered, id -> the day
  // it happened ("YYYY-MM-DD"), and the awards earned while raume had them,
  // kept as the record they are. Part of the cache (a guest backup carries
  // it); signed in, mirrored to the account's stat_records by data-ops.
  var DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
  function cleanDayMap(raw) {
    var out = {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
    Object.keys(raw).forEach(function (id) { if (typeof raw[id] === "string" && DAY_RE.test(raw[id])) out[id] = raw[id]; });
    return out;
  }
  function cleanJourney(raw) {
    var j = raw && typeof raw === "object" ? raw : {};
    return { mastered: cleanDayMap(j.mastered), awards: cleanDayMap(j.awards) };
  }
  // Union of two journeys, the earlier day per id winning.
  function mergeJourney(a, b) {
    var x = cleanJourney(a), y = cleanJourney(b);
    ["mastered", "awards"].forEach(function (k) {
      Object.keys(y[k]).forEach(function (id) { if (!(id in x[k]) || y[k][id] < x[k][id]) x[k][id] = y[k][id]; });
    });
    return x;
  }

  var uuid = window.RaumeStudy.shared.uuid;

  var localDateStr = window.RaumeStudy.shared.isoDay;
  // The study day starts at 4am, not midnight, as Anki's does: a session
  // that runs past midnight still counts as that evening's, so its held
  // directions, new-card allowance, streak and "today" don't turn over
  // mid-session. Every "today" in Practice goes through these three.
  // studyDate: a Date whose calendar day is the study day of `t`.
  var DAY_START_H = 4;
  function studyDate(t) {
    var ms = t == null ? Date.now() : t instanceof Date ? t.getTime() : new Date(t).getTime();
    return new Date(ms - DAY_START_H * 3600000);
  }
  function studyDateStr(t) { return localDateStr(studyDate(t)); }
  // When the study day holding `t` began (4am, local).
  function studyDayStart(t) { var d = studyDate(t); d.setHours(DAY_START_H, 0, 0, 0); return d; }
  // A local date ("2026-12-11") as a count of days, to subtract two of them.
  // Never two clock times 24h apart: the day clocks go forward has 23.
  function dayNumber(dateStr) { return Date.parse(dateStr + "T00:00:00Z") / 864e5; }

  // -----------------------------------------------------------------------
  // Local cache -- versioned, validated, disposable. Never authoritative.
  // -----------------------------------------------------------------------
  function defaultSettings() {
    return {
      fsrs_request_retention: 0.9, fsrs_maximum_interval: 36500, fsrs_enable_fuzz: true,
      queue_new_cards_per_day: 20, schema_version: 1,
      // Fit to my reviews (scheduling getScheduler): on unless switched
      // off; fsrs_own_s0 is the fit itself, four first stabilities in days,
      // null until there's enough history.
      fsrs_fit_own: true, fsrs_own_s0: null,
      current_streak: 0, longest_streak: 0, last_study_date: null,
      // Which directions actually get studied -- not an FSRS setting, and
      // independent of which cards exist: turning a direction off just
      // leaves its cards out of the queue/stats, never deletes or resets
      // them. Three typed ones are on by default; Romaji -> English is off
      // (the meaning is already tested from the Japanese), and the two
      // written ones too (slow without a pen).
      enabled_directions: { "jp-en": true, "jp-ro": true, "ro-en": false, "en-ro": true, "en-wr": false, "en-wk": false, "en-sb": false, "jk-ro": false, "kc-ro": false, "au-en": false, "au-ro": false, "jp-vf": false, "jp-vn": false, "pi-ro": false }
    };
  }
  function emptyCache(userId) {
    return { schemaVersion: CACHE_SCHEMA_VERSION, userId: userId || null, cards: {}, logsOutbox: [], reviewLogs: [], reviewDays: {}, settings: defaultSettings(), day: null, pausedTables: [], journey: cleanJourney(null), pendingSettings: {}, lastSyncedAt: null, twinsLinedUp: false, pauseRetired: false, proven: cleanProven(null), undone: {} };
  }
  function isValidCardRecord(c) {
    return c && typeof c.id === "string" && typeof c.vocabId === "string" && DIRECTIONS.indexOf(c.direction) !== -1 &&
      typeof c.state === "number" && typeof c.due === "string" && typeof c.reps === "number";
  }
  function idList(v) {
    return Array.isArray(v) ? v.filter(function (x) { return typeof x === "string"; }) : [];
  }
  function validateCache(raw) {
    if (!raw || typeof raw !== "object") return null;
    if (typeof raw.schemaVersion !== "number") return null;
    if (!raw.cards || typeof raw.cards !== "object") return null;
    if (!Array.isArray(raw.logsOutbox)) return null;
    var cards = {};
    Object.keys(raw.cards).forEach(function (id) {
      if (isValidCardRecord(raw.cards[id])) cards[id] = raw.cards[id];
    });
    return {
      schemaVersion: raw.schemaVersion, userId: raw.userId || null, cards: cards,
      logsOutbox: raw.logsOutbox.filter(function (e) { return e && e.clientReviewId && e.cardId; }),
      // Only ever used in guest mode (signed-in mode reads its history from
      // Supabase's review_logs instead) -- one entry per review, carrying the
      // day plus (for the Dashboard's mistake insights) a timestamp, the
      // vocab id, the rating and whether the typed answer was wrong. Capped so
      // it can't grow forever; older {date}-only entries are still valid.
      reviewLogs: Array.isArray(raw.reviewLogs) ? raw.reviewLogs.filter(function (e) { return e && typeof e.date === "string"; }).slice(-1000) : [],
      // Guest mode's day-by-day totals for Stats' measured recall, kept for a
      // year and a bit (reviewLogs above is capped by count, which a busy
      // learner fills in weeks): { "2026-10-16": [reviews, of cards already
      // in review, of those remembered] }. An older cache starts from its
      // reviewLogs -- the day's count only, nothing invented for the rest.
      reviewDays: cleanReviewDays(raw.reviewDays, raw.reviewLogs),
      settings: mergeSettings(raw.settings),
      // New cards introduced today, so the daily allowance holds across
      // multiple sessions in one day, not just within a single queue build --
      // same {date, count} shape as the Kana trainer's identical tracker
      // (js/flashcards/kana.js). Device-local only, like Kana's: not synced
      // to Supabase, so two devices studied the same day each get their own
      // allowance -- a pre-existing limitation this shares with Kana, not a
      // new one.
      // `fresh` / `reviewed`: the card ids introduced / reviewed that day
      // (the Dashboard's rings).
      day: raw.day && typeof raw.day.date === "string" ? { date: raw.day.date, count: raw.day.count | 0,
        fresh: idList(raw.day.fresh), reviewed: idList(raw.day.reviewed) } : null,
      // Tables paused as a unit back when Pause existed -- read once by
      // data-ops rejoinPaused, which brings them back into review and
      // empties the list. Pause is gone; nothing adds to it any more.
      pausedTables: Array.isArray(raw.pausedTables) ? raw.pausedTables.filter(function (t) { return typeof t === "string"; }) : [],
      // Words ever mastered and awards earned -- see cleanJourney. Synced via
      // stat_records.
      journey: cleanJourney(raw.journey),
      // flashcard_settings columns changed on this device that haven't
      // reached the account yet (column -> value); see data-ops pushSettings.
      pendingSettings: raw.pendingSettings && typeof raw.pendingSettings === "object" && !Array.isArray(raw.pendingSettings) ? raw.pendingSettings : {},
      lastSyncedAt: raw.lastSyncedAt || null,
      // Twins (one word in two tables) lined up once on the stronger copy;
      // after that on the copy reviewed last (scheduling lineUpTwins).
      twinsLinedUp: raw.twinsLinedUp === true,
      // Paused words and tables brought back into review (rejoinPaused).
      pauseRetired: raw.pauseRetired === true,
      // The cards with a proven recall (scheduling provenFromLogs), worked out
      // from the review history -- a copy kept on the device, never synced.
      proven: cleanProven(raw.proven),
      // Ratings taken back with Undo, for a day (see noteUndone).
      undone: cleanUndone(raw.undone)
    };
  }
  // A rating taken back with Undo (dashboard.js undoRating), by its review's
  // id: the card and its twins as they were before it, what it set them to
  // (`at`, `reps`), its guest log's time and today's lists before it.
  // Another window that already took the rating in puts it back too when
  // the two join (applyUndone), so neither the review nor its schedule
  // returns. Kept a day: by then every window has joined.
  var UNDONE_KEPT_MS = 86400000;
  function cleanUndone(raw) {
    var out = {}, now = Date.now();
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      Object.keys(raw).forEach(function (k) {
        var u = raw[k];
        if (u && typeof u.card === "string" && u.back && typeof u.back === "object" && u.marks && now - (u.t || 0) < UNDONE_KEPT_MS) out[k] = u;
      });
    }
    return out;
  }
  function putBack(card, back) {
    Object.keys(card).forEach(function (k) { if (!(k in back)) delete card[k]; });
    Object.assign(card, back);
  }
  function noteUndone(c, key, u) {
    c.undone = cleanUndone(c.undone);
    u.t = Date.now();
    c.undone[key] = u;
    sent[key] = true;
  }
  function applyUndone(c) {
    Object.keys(c.undone || {}).forEach(function (key) {
      var u = c.undone[key], card = c.cards[u.card];
      c.logsOutbox = c.logsOutbox.filter(function (e) { return e.clientReviewId !== key; });
      if (u.ts) c.reviewLogs = c.reviewLogs.filter(function (r) { return !(r.ts === u.ts && r.cardId === u.card); });
      if (card && card.last_review === u.at && card.reps === u.reps) putBack(card, u.back);
      (u.twins || []).forEach(function (tw) {
        var t = c.cards[tw.id];
        if (t && t.last_review === u.at) putBack(t, tw.back);
      });
      // Out of today's lists again, unless it has been reviewed since.
      if (card && card.reps === u.back.reps && c.day && c.day.date === u.date) {
        if (!u.marks.fresh) c.day.fresh = c.day.fresh.filter(function (id) { return id !== u.card; });
        if (!u.marks.reviewed) c.day.reviewed = c.day.reviewed.filter(function (id) { return id !== u.card; });
      }
    });
  }
  // `ids`: the proven cards; `at`: when the whole history was last read;
  // `reps`: every card's reviews added up then, plus each made here since
  // (another device's review shows as a different sum); `live`: cards
  // reviewed on this device since, with when.
  function cleanProven(p) {
    function set(o, ok) {
      var out = {};
      if (o && typeof o === "object") Object.keys(o).forEach(function (k) { if (ok(o[k])) out[k] = o[k]; });
      return out;
    }
    return { at: p && typeof p.at === "number" ? p.at : 0, reps: p && typeof p.reps === "number" ? p.reps : -1, ids: set(p && p.ids, function (v) { return v === true; }),
      live: set(p && p.live, function (v) { return typeof v === "number"; }) };
  }
  // Object.assign is shallow, which would let a stored settings blob missing
  // (or only partially specifying) enabled_directions silently wipe out the
  // rest of that nested object's defaults -- merge it one level deeper so an
  // older cache (from before this setting existed) still comes back with
  // every direction enabled, not undefined/missing ones treated as off.
  function mergeSettings(raw) {
    var merged = Object.assign(defaultSettings(), raw && typeof raw === "object" ? raw : {});
    merged.enabled_directions = Object.assign({}, defaultSettings().enabled_directions, (raw && raw.enabled_directions) || {});
    return merged;
  }
  // Slot for future cache-shape upgrades -- a no-op today, kept so a v2
  // change has somewhere to live instead of a rewrite.
  function migrate(raw) {
    if (!raw || raw.schemaVersion === CACHE_SCHEMA_VERSION) return raw;
    return raw; // no migrations defined yet
  }

  // Guest mode and signed-in mode keep entirely separate caches (different
  // localStorage keys) so switching between them never overwrites or mixes
  // the other's data -- both are simply preserved, whichever I come back to.
  function cacheKey() { return isGuestMode() ? GUEST_CACHE_KEY : CACHE_KEY; }
  var cache = null;
  var cacheLoadedKey = null;
  // Same reasoning as inMemoryMode above: if localStorage itself is
  // unavailable, saveCache() below still keeps a same-pageview copy here so
  // that switching modes and back within one visit doesn't discard data
  // that was already added -- without this, loadCache() would rebuild an
  // empty cache from scratch every time the active key changes, even though
  // nothing was actually lost, just never persisted anywhere to read back.
  var inMemoryCaches = {};
  // ---------------------------------------------------------------------
  // raume open in two windows. Each holds its whole cache in memory and
  // saves it whole, so the second to save used to throw away the first
  // one's queued reviews. Every save now leaves a stamp beside the cache; a
  // save that finds a stamp it didn't write takes in what the other window
  // did first. Reviews are joined by id -- sending one twice is safe (the
  // account keeps a review once, and a card moves only from the reps the
  // review started at), losing one isn't. A setting or a day's count takes
  // whichever side changed since this window last saved.
  // ---------------------------------------------------------------------
  var STAMP = "-rev", lastStamp = {}, atLastSave = {}, sent = {};
  function readStamp(key) { try { return localStorage.getItem(key + STAMP); } catch (e) { return null; } }
  function sides(c) {
    return JSON.parse(JSON.stringify({ settings: c.settings || null, reviewDays: c.reviewDays || null, day: c.day || null,
      groups: c.groups || null, dirs: c.dirs || null, fsrs: c.fsrs || null }));
  }
  function settled(key, c) { lastStamp[key] = readStamp(key); atLastSave[key] = sides(c); }
  // On this device and out of the queue: never taken back in from a window
  // that still has it.
  function dropQueued(c, entry) {
    sent[entry.clientReviewId] = true;
    c.logsOutbox = c.logsOutbox.filter(function (e) { return e.clientReviewId !== entry.clientReviewId; });
  }
  function isAhead(a, b) {
    if ((a.reps || 0) !== (b.reps || 0)) return (a.reps || 0) > (b.reps || 0);
    return (Date.parse(a.last_review) || 0) > (Date.parse(b.last_review) || 0);
  }
  function changedHere(a, base) { return JSON.stringify(a) !== JSON.stringify(base); }
  function joinMap(mine, theirs, base) {
    if (!mine || !theirs) return mine || theirs;
    Object.keys(theirs).forEach(function (k) { if (!changedHere(mine[k], base && base[k])) mine[k] = theirs[k]; });
    return mine;
  }
  function added(a, b, base) { return Math.max(a || 0, b || 0, (a || 0) + (b || 0) - (base || 0)); }
  function joinIds(a, b) { return (a || []).concat((b || []).filter(function (x) { return (a || []).indexOf(x) === -1; })); }
  function joinDay(a, b, base) {
    if (!a || !b) return a || b;
    if (a.date !== b.date) return a.date > b.date ? a : b;
    var d = Object.assign({}, a, { count: added(a.count, b.count, base && base.date === a.date ? base.count : 0) });
    if (a.fresh || b.fresh) { d.fresh = joinIds(a.fresh, b.fresh); d.reviewed = joinIds(a.reviewed, b.reviewed); }
    return d;
  }
  // Proven recalls: the newer read of the whole history, then each window's
  // own reviews since on top of it.
  function joinProven(a, b) {
    a = a || cleanProven(null); b = b || cleanProven(null);
    var older = b.at > a.at ? a : b, newer = older === a ? b : a;
    var out = { at: newer.at, reps: -1, ids: Object.assign({}, newer.ids), live: Object.assign({}, newer.live) };   // reps: joinCaches
    // Per card, the window that reviewed it last has the say.
    Object.keys(older.live).forEach(function (id) {
      if (newer.live[id] >= older.live[id]) return;
      out.live[id] = older.live[id];
      if (older.ids[id]) out.ids[id] = true; else delete out.ids[id];
    });
    return out;
  }
  // `c` is changed in place: a session and a sync under way hold on to it.
  function joinCaches(c, other, base) {
    base = base || {};
    // Both windows up to date with their own cards: the joined ones are too.
    function repsOf(cards) { return Object.keys(cards).reduce(function (n, id) { return n + (cards[id].reps || 0); }, 0); }
    var fresh = !!(c.proven && other.proven && c.proven.reps === repsOf(c.cards) && other.proven.reps === repsOf(other.cards));
    Object.keys(other.cards).forEach(function (id) {
      if (!c.cards[id]) c.cards[id] = other.cards[id];
      else if (isAhead(other.cards[id], c.cards[id])) Object.assign(c.cards[id], other.cards[id]);
    });
    c.logsOutbox = mergeOutboxes(c.logsOutbox, other.logsOutbox)
      .filter(function (e) { return !sent[e.clientReviewId]; })
      .map(function (e, i) { return { e: e, i: i, t: Date.parse(e.logFields && e.logFields.review) || 0 }; })
      .sort(function (a, b) { return a.t - b.t || a.i - b.i; })
      .map(function (x) { return x.e; });
    c.day = joinDay(c.day, other.day, base.day);
    if (other.settings) { // the word cards
      var dirs = joinMap(c.settings.enabled_directions, other.settings.enabled_directions, base.settings && base.settings.enabled_directions);
      joinMap(c.settings, other.settings, base.settings);
      c.settings.enabled_directions = dirs;
      c.pendingSettings = Object.assign({}, other.pendingSettings, c.pendingSettings);
      c.journey = mergeJourney(c.journey, other.journey);
      joinBoth();
      var have = {};
      function logKey(r) { return r.ts + "|" + (r.cardId || r.vocabId || r.date); }
      c.reviewLogs.forEach(function (r) { have[logKey(r)] = true; });
      c.reviewLogs = c.reviewLogs.concat(other.reviewLogs.filter(function (r) { return r.ts && !have[logKey(r)]; }))
        .sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); }).slice(-1000);
      c.undone = cleanUndone(Object.assign({}, other.undone, c.undone));
      applyUndone(c);
      Object.keys(other.reviewDays).forEach(function (d) {
        var a = c.reviewDays[d], b = other.reviewDays[d], was = (base.reviewDays && base.reviewDays[d]) || [];
        c.reviewDays[d] = a ? b.map(function (n, i) { return added(a[i], n, was[i]); }) : b;
      });
    } else { // the Kana trainer
      ["groups", "dirs", "fsrs"].forEach(function (k) { if (!changedHere(c[k], base[k])) c[k] = other[k]; });
      c.times = Object.assign({}, other.times, c.times);
      joinBoth();
    }
    function joinBoth() {
      c.proven = joinProven(c.proven, other.proven);
      if (fresh) c.proven.reps = repsOf(c.cards);
    }
  }
  function takeOtherWindow(key, c, validate) {
    var stamp = readStamp(key);
    if (!c || stamp === null || stamp === lastStamp[key]) return false;
    var other = null;
    try { other = validate(JSON.parse(localStorage.getItem(key))); } catch (e) {}
    lastStamp[key] = stamp;
    if (!other || (other.userId || null) !== (c.userId || null)) return false;
    joinCaches(c, other, atLastSave[key]);
    return true;
  }
  // Signed in, a card never studied can always be read from the account
  // again; a queued review can't. So when the device has no room for the
  // whole cache, it keeps everything but those.
  function studiedOnly(c) {
    var cards = {};
    Object.keys(c.cards).forEach(function (id) { if (c.cards[id].reps) cards[id] = c.cards[id]; });
    return Object.assign({}, c, { cards: cards });
  }
  function saveWhole(key, c, canTrim) {
    var keep = window.RaumeStudy.shared.keep;
    if (!keep(key, JSON.stringify(c), canTrim ? function () { return JSON.stringify(studiedOnly(c)); } : null)) return;
    keep(key + STAMP, uuid());
    settled(key, c);
  }
  function loadCache() {
    var key = cacheKey();
    try {
      var raw = window.localStorage && localStorage.getItem(key);
      var parsed = raw ? JSON.parse(raw) : null;
      var validated = validateCache(migrate(parsed));
      cache = validated || inMemoryCaches[key] || emptyCache();
    } catch (e) {
      cache = inMemoryCaches[key] || emptyCache();
    }
    cacheLoadedKey = key;
    settled(key, cache);
    return cache;
  }
  // Told after every save of either deck (a rating, a sync, an add or
  // pause) -- the app-icon badge (bootstrap.js) recounts off it.
  var saveListeners = [];
  function onSave(fn) { saveListeners.push(fn); }
  function announceSave() { saveListeners.forEach(function (fn) { try { fn(); } catch (e) {} }); }
  var REVIEW_DAYS_KEPT = 400;
  function cleanReviewDays(raw, logs) {
    var out = {};
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      Object.keys(raw).forEach(function (d) {
        var v = raw[d];
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Array.isArray(v) && v.length === 3 && v.every(function (n) { return typeof n === "number" && n >= 0; })) out[d] = v.slice();
      });
    } else if (Array.isArray(logs)) {
      logs.forEach(function (e) {
        if (!e || typeof e.date !== "string") return;
        (out[e.date] || (out[e.date] = [0, 0, 0]))[0]++;
      });
    }
    var keys = Object.keys(out).sort();
    keys.slice(0, Math.max(0, keys.length - REVIEW_DAYS_KEPT)).forEach(function (d) { delete out[d]; });
    return out;
  }
  // One review into guest mode's day totals (see validateCache).
  function noteReviewDay(c, dateStr, wasReview, remembered) {
    if (!c.reviewDays) c.reviewDays = {};
    var v = c.reviewDays[dateStr] || (c.reviewDays[dateStr] = [0, 0, 0]);
    v[0]++;
    if (wasReview) { v[1]++; if (remembered) v[2]++; }
    var keys = Object.keys(c.reviewDays);
    if (keys.length > REVIEW_DAYS_KEPT) delete c.reviewDays[keys.sort()[0]];
  }
  function saveCache() {
    if (!cache) return; // just reset for a new account -- nothing loaded to save
    var key = cacheKey();
    inMemoryCaches[key] = cache;
    takeOtherWindow(key, cache, validateCache);
    saveWhole(key, cache, !isGuestMode());
    announceSave();
  }
  function getCache() {
    // Re-load if the active mode changed which key we should be reading
    // (e.g. signing in after having used guest mode) rather than continuing
    // to read/write the wrong one.
    if (!cache || cacheLoadedKey !== cacheKey()) return loadCache();
    return cache;
  }
  // The Dashboard's tables: what its numbers count and Continue studies --
  // table ids and JLPT levels ("jlpt:5"), together; an empty list is every
  // table. Kept beside, not in, the card cache, so it never touches a card;
  // it follows the account with the other preferences (data-ops.js
  // syncPrefs). The older single Study from pick ("12", "jlpt:5,4") moves
  // across once. Held in memory too, for a visit where storage is blocked.
  var DASH_TABLES_KEY = "raume-dashboard-tables", OLD_STUDY_FROM_KEY = "raume-flashcards-study-from", dashTablesMem = [];
  function dashTables() {
    try {
      var raw = localStorage.getItem(DASH_TABLES_KEY);
      if (raw == null) {
        var old = localStorage.getItem(OLD_STUDY_FROM_KEY);
        if (old == null) return dashTablesMem.slice();
        var m = /^jlpt:(.+)$/.exec(old);
        setDashTables(m ? m[1].split(",").map(function (n) { return "jlpt:" + n; }) : [old]);
        localStorage.removeItem(OLD_STUDY_FROM_KEY);
        return dashTablesMem.slice();
      }
      var list = JSON.parse(raw);
      return Array.isArray(list) ? list.map(String) : [];
    } catch (e) { return dashTablesMem.slice(); }
  }
  function setDashTables(list) {
    dashTablesMem = (list || []).map(String).filter(function (id, i, a) { return id && a.indexOf(id) === i; });
    try {
      if (!dashTablesMem.length) localStorage.removeItem(DASH_TABLES_KEY);
      else localStorage.setItem(DASH_TABLES_KEY, JSON.stringify(dashTablesMem));
    } catch (e) {}
  }
  // Only a *different* user (or none) starts from empty. The same account
  // coming back -- every page load restores its session -- keeps its
  // cached cards and offline outbox, so the dashboard isn't "No flashcards
  // yet" until the server answers, works offline after a reload, and a
  // review queued offline survives the reload to sync later.
  //
  // Anything the outgoing account hasn't synced yet is never thrown away:
  // signing out (or the session ending on its own -- a password change, a
  // sign-out everywhere -- even mid-flight back online) parks that cache
  // under the account's id, out of sight of whoever uses the device next,
  // and signing back in to the same account picks it up and syncs it.
  var PARKED_PREFIX = "raume-flashcards-parked-";
  var KANA_PARKED_PREFIX = "raume-kana-parked-";
  // Reset/park touch only the signed-in copy -- never the guest record, even
  // when "use guest mode" is still the stored preference as a session ends.
  // Where storage is unavailable, a same-pageview copy (like the caches').
  var inMemoryJson = {};
  function readJson(key) {
    try { var raw = localStorage.getItem(key); if (raw) return JSON.parse(raw); } catch (e) {}
    return inMemoryJson[key] ? JSON.parse(inMemoryJson[key]) : null;
  }
  function writeJson(key, value) {
    if (value) inMemoryJson[key] = JSON.stringify(value); else delete inMemoryJson[key];
    window.RaumeStudy.shared.keep(key, value ? JSON.stringify(value) : null);
  }
  function hasUnsynced(c) {
    return !!(c && ((c.logsOutbox && c.logsOutbox.length) || (c.pendingSettings && Object.keys(c.pendingSettings).length)));
  }
  // Two parked copies of one account (parked, never signed back in here,
  // parked again) -- keep every queued review once, the newer settings.
  function mergeOutboxes(a, b) {
    var seen = {}, out = [];
    (a || []).concat(b || []).forEach(function (e) {
      if (e && e.clientReviewId && !seen[e.clientReviewId]) { seen[e.clientReviewId] = true; out.push(e); }
    });
    return out;
  }
  function park(prefix, outgoing, validate) {
    var key = prefix + outgoing.userId;
    var earlier = validate(readJson(key));
    if (earlier) {
      outgoing.logsOutbox = mergeOutboxes(earlier.logsOutbox, outgoing.logsOutbox);
      if (earlier.pendingSettings) outgoing.pendingSettings = Object.assign({}, earlier.pendingSettings, outgoing.pendingSettings);
    }
    writeJson(key, outgoing);
  }
  function unpark(prefix, userId, validate) {
    if (!userId) return null;
    var parked = validate(readJson(prefix + userId));
    writeJson(prefix + userId, null);
    return parked && parked.userId === userId ? parked : null;
  }
  function forgetParked(userId) { [PARKED_PREFIX, KANA_PARKED_PREFIX].forEach(function (p) { writeJson(p + userId, null); }); }
  function isParkedKey(k) { return k.indexOf(PARKED_PREFIX) === 0 || k.indexOf(KANA_PARKED_PREFIX) === 0; }
  // `alsoPark`: the account may not have all of this cache's journey yet.
  function resetCacheForUser(userId, alsoPark) {
    var current = (cacheLoadedKey === CACHE_KEY && cache) || validateCache(migrate(readJson(CACHE_KEY))) || inMemoryCaches[CACHE_KEY];
    if (userId && current && current.userId === userId) return;
    if (current && current.userId && (alsoPark || hasUnsynced(current))) park(PARKED_PREFIX, current, validateCache);
    var next = unpark(PARKED_PREFIX, userId, validateCache) || emptyCache(userId);
    inMemoryCaches[CACHE_KEY] = next;
    writeJson(CACHE_KEY, next);
    cache = null; // getCache() reloads whichever copy the mode now reads
  }

  // -----------------------------------------------------------------------
  // Kana trainer cache -- the "Kana" tab's own store, the exact same
  // guest-vs-signed-in split as the vocab cache above but a much smaller
  // shape (no FSRS settings, no streak). Guest mode keeps its record under
  // the original single key; signed in this is a read-through copy of the
  // kana_cards table plus its own offline review outbox. The card values are
  // keyed "<kanaId>|<direction>" and carry the FSRS fields plus, when signed
  // in, the server row's `id` (for the review-log foreign key). `times` holds
  // each kana's last three right-answer times in ms, by kana id: reading
  // speed, kept on this device only (the kana_cards rows have no place for
  // it, and a refresh from the account leaves it alone).
  // -----------------------------------------------------------------------
  var KANA_GUEST_KEY = "raume-kana-v1";
  var KANA_CACHE_KEY = "raume-kana-cache-v1";
  var KANA_DEFAULT_GROUPS = ["hira-gojuon"]; // mirrors kanaData.DEFAULT_GROUPS
  // FSRS knobs for the Kana trainer -- the library defaults (same as a fresh
  // vocab-flashcards account), but tuned independently in the Settings tab and
  // synced through the `kana_fsrs` column, so the two trainers never share a
  // retention target. `new_per_day` is pacing, not an FSRS setting, but it
  // rides in the same blob.
  function defaultKanaFsrs() {
    return { fsrs_request_retention: 0.9, fsrs_maximum_interval: 36500, fsrs_enable_fuzz: true, new_per_day: 15 };
  }
  function sanitizeKanaFsrs(raw) {
    var d = defaultKanaFsrs();
    if (!raw || typeof raw !== "object") return d;
    var ret = Number(raw.fsrs_request_retention), maxI = Number(raw.fsrs_maximum_interval), npd = Number(raw.new_per_day);
    return {
      fsrs_request_retention: ret >= 0.7 && ret <= 0.99 ? ret : d.fsrs_request_retention,
      fsrs_maximum_interval: maxI >= 1 && maxI <= 36500 ? Math.round(maxI) : d.fsrs_maximum_interval,
      fsrs_enable_fuzz: typeof raw.fsrs_enable_fuzz === "boolean" ? raw.fsrs_enable_fuzz : d.fsrs_enable_fuzz,
      new_per_day: npd >= 0 && npd <= 1000 ? Math.round(npd) : d.new_per_day
    };
  }
  function emptyKanaCache(userId) {
    return { v: 1, userId: userId || null, groups: KANA_DEFAULT_GROUPS.slice(), dirs: { k2r: true, r2k: true }, fsrs: defaultKanaFsrs(), cards: {}, day: null, logsOutbox: [], times: {}, proven: cleanProven(null) };
  }
  function validateKanaCache(raw) {
    if (!raw || typeof raw !== "object" || !raw.cards || typeof raw.cards !== "object") return null;
    var d = { k2r: raw.dirs && raw.dirs.k2r === false ? false : true, r2k: raw.dirs && raw.dirs.r2k === false ? false : true };
    if (!d.k2r && !d.r2k) { d.k2r = true; d.r2k = true; } // never all-off
    return {
      v: 1, userId: raw.userId || null,
      groups: Array.isArray(raw.groups) ? raw.groups.filter(function (g) { return typeof g === "string"; }) : KANA_DEFAULT_GROUPS.slice(),
      dirs: d, fsrs: sanitizeKanaFsrs(raw.fsrs), cards: raw.cards,
      day: raw.day && typeof raw.day.date === "string" ? { date: raw.day.date, count: raw.day.count | 0, extra: raw.day.extra | 0 } : null,
      logsOutbox: Array.isArray(raw.logsOutbox) ? raw.logsOutbox.filter(function (e) { return e && e.clientReviewId && e.kanaId && e.direction; }) : [],
      times: raw.times && typeof raw.times === "object" && !Array.isArray(raw.times) ? raw.times : {},
      // The kana with a proven recall, keyed "kana id|direction" -- as the
      // word cards' (cleanProven).
      proven: cleanProven(raw.proven),
      // Signed in: the times this device kept before review rows carried
      // them (data-ops.js fetchKanaFromServer), set aside once.
      legacyTimes: raw.legacyTimes && typeof raw.legacyTimes === "object" && !Array.isArray(raw.legacyTimes) ? raw.legacyTimes : null
    };
  }
  function kanaCacheKey() { return isGuestMode() ? KANA_GUEST_KEY : KANA_CACHE_KEY; }
  var kanaCache = null;
  var kanaCacheLoadedKey = null;
  var inMemoryKanaCaches = {};
  function loadKanaCache() {
    var key = kanaCacheKey();
    try {
      var raw = window.localStorage && localStorage.getItem(key);
      var validated = validateKanaCache(raw ? JSON.parse(raw) : null);
      kanaCache = validated || inMemoryKanaCaches[key] || emptyKanaCache();
    } catch (e) {
      kanaCache = inMemoryKanaCaches[key] || emptyKanaCache();
    }
    kanaCacheLoadedKey = key;
    settled(key, kanaCache);
    return kanaCache;
  }
  function saveKanaCache() {
    if (!kanaCache) return;
    var key = kanaCacheKey();
    inMemoryKanaCaches[key] = kanaCache;
    takeOtherWindow(key, kanaCache, validateKanaCache);
    saveWhole(key, kanaCache, false);
    announceSave();
  }
  // The other window saved: take its reviews in now rather than at this
  // one's next save, so the counts on screen next are right.
  window.addEventListener("storage", function (e) {
    if (cache && e.key === cacheLoadedKey + STAMP && takeOtherWindow(cacheLoadedKey, cache, validateCache)) announceSave();
    if (kanaCache && e.key === kanaCacheLoadedKey + STAMP && takeOtherWindow(kanaCacheLoadedKey, kanaCache, validateKanaCache)) announceSave();
  });
  function getKanaCache() {
    if (!kanaCache || kanaCacheLoadedKey !== kanaCacheKey()) return loadKanaCache();
    return kanaCache;
  }
  // Same account: keep it; anything unsynced is parked, not dropped (see
  // resetCacheForUser).
  function resetKanaCacheForUser(userId) {
    var current = (kanaCacheLoadedKey === KANA_CACHE_KEY && kanaCache) || validateKanaCache(readJson(KANA_CACHE_KEY)) || inMemoryKanaCaches[KANA_CACHE_KEY];
    if (userId && current && current.userId === userId) return;
    if (current && current.userId && current.logsOutbox.length) park(KANA_PARKED_PREFIX, current, validateKanaCache);
    var next = unpark(KANA_PARKED_PREFIX, userId, validateKanaCache) || emptyKanaCache(userId);
    inMemoryKanaCaches[KANA_CACHE_KEY] = next;
    writeJson(KANA_CACHE_KEY, next);
    kanaCache = null;
  }

  return {
    DIRECTIONS: DIRECTIONS, DIRECTION_LABEL: DIRECTION_LABEL, isWriteDirection: isWriteDirection, isListenDirection: isListenDirection, isOptInDirection: isOptInDirection, isRetiredDirection: isRetiredDirection, RATING_NAMES: RATING_NAMES,
    answerInKana: answerInKana, setAnswerInKana: setAnswerInKana,
    cardSeconds: cardSeconds, setCardSeconds: setCardSeconds, kanaSeconds: kanaSeconds, setKanaSeconds: setKanaSeconds,
    setStoredMode: setStoredMode,
    setSession: setSession, isGuestMode: isGuestMode, hasActiveSession: hasActiveSession,
    uuid: uuid, localDateStr: localDateStr, dayNumber: dayNumber, studyDate: studyDate, studyDateStr: studyDateStr, studyDayStart: studyDayStart,
    cleanJourney: cleanJourney, mergeJourney: mergeJourney,
    defaultSettings: defaultSettings, loadCache: loadCache, saveCache: saveCache, dropQueued: dropQueued, noteUndone: noteUndone, putBack: putBack, STAMP: STAMP, onSave: onSave, noteReviewDay: noteReviewDay, getCache: getCache, resetCacheForUser: resetCacheForUser, forgetParked: forgetParked, isParkedKey: isParkedKey,
    dashTables: dashTables, setDashTables: setDashTables,
    loadKanaCache: loadKanaCache, saveKanaCache: saveKanaCache, getKanaCache: getKanaCache,
    resetKanaCacheForUser: resetKanaCacheForUser,
    defaultKanaFsrs: defaultKanaFsrs, sanitizeKanaFsrs: sanitizeKanaFsrs,
    validateCache: validateCache, validateKanaCache: validateKanaCache,
    GUEST_CACHE_KEY: GUEST_CACHE_KEY, KANA_GUEST_KEY: KANA_GUEST_KEY
  };
})();
