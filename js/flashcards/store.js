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
  // jp-vf / jp-vn: a verb -> one of its forms in romaji, a different one each
  // review -- jp-vf its polite set and て-form (ません, ました, ませんでした,
  // 行って), jp-vn its plain set (ない, た, なかった). Two cards, not one, so
  // the newer plain forms keep their own schedule. Verbs only, off until
  // switched on.
  // pi-ro: Picture -> Romaji, retired with the drawings. It stays a known
  // direction so its saved cards and history load; no word offers it.
  var DIRECTIONS = ["jp-en", "jp-ro", "ro-en", "en-ro", "en-wr", "en-wk", "jp-vf", "jp-vn", "pi-ro"];
  function isWriteDirection(d) { return d === "en-wr" || d === "en-wk"; }
  // Off until switched on, and sent up apart from the rest: an account whose
  // database predates one refuses its cards, which mustn't stop a word.
  function isOptInDirection(d) { return isWriteDirection(d) || isVerbFormDirection(d) || d === "pi-ro"; }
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
  function isVerbFormDirection(d) { return d === "jp-vf" || d === "jp-vn"; }
  // Each card's name in words -- what I do with it, as Settings and the
  // review card's header read it. The card itself shows what it starts
  // from, so the two Meaning cards (from the word, from its romaji) need
  // nothing more.
  var DIRECTION_LABEL = {
    "jp-en": "Meaning",
    "jp-ro": "Reading",
    "ro-en": "Meaning",
    "en-ro": "Say it in romaji",
    "en-wr": "Write it in kana",
    "en-wk": "Write it in kanji",
    "jp-vf": "Polite form",
    "jp-vn": "Plain form",
    "pi-ro": "Name the picture"
  };
  var RATING_NAMES = ["Again", "Hard", "Good", "Easy"];
  // localStorage keys. Old "sakura-*" names (the app's former name) are moved
  // across once by js/storage-migration.js before this module loads.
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
  // time) was most of a Library render's cost. Another tab changing it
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

  // Leeches the reader chose to "Keep" (see scheduling.leechWords): vocabId ->
  // the word's lapse count at that moment. Part of the cache -- in guest mode
  // the record itself (so a backup carries it), signed in mirrored to
  // the account's stat_records by data-ops so a Keep follows the account.
  // It is only a "stop flagging this" mark and never touches a card.
  var LEGACY_LEECH_KEPT_KEY = "raume-flashcards-leech-kept-v1";
  function cleanLeechKept(raw) {
    var out = {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
    Object.keys(raw).forEach(function (id) {
      var n = Number(raw[id]);
      if (isFinite(n) && n >= 0) out[id] = Math.floor(n);
    });
    return out;
  }
  // Union of two kept-maps, the higher lapse count per word winning (the later
  // Keep -- a word is re-flagged N lapses after the count it was kept at).
  function mergeLeechKept(a, b) {
    var out = Object.assign({}, cleanLeechKept(a));
    var other = cleanLeechKept(b);
    Object.keys(other).forEach(function (id) { if (!(id in out) || other[id] > out[id]) out[id] = other[id]; });
    return out;
  }
  // The first version kept this in its own device-local localStorage key --
  // fold whatever is there into the cache once, then drop the old key.
  var legacyLeechChecked = false;
  function migrateLegacyLeechKept() {
    if (legacyLeechChecked) return;
    legacyLeechChecked = true;
    try {
      var raw = localStorage.getItem(LEGACY_LEECH_KEPT_KEY);
      if (raw === null) return;
      var c = getCache();
      c.leechKept = mergeLeechKept(c.leechKept, JSON.parse(raw));
      saveCache();
      localStorage.removeItem(LEGACY_LEECH_KEPT_KEY);
    } catch (e) {}
  }
  function getLeechKept() {
    migrateLegacyLeechKept();
    return Object.assign({}, getCache().leechKept);
  }
  function keepLeech(vocabId, lapses) {
    var c = getCache();
    var next = Object.assign({}, c.leechKept);
    next[vocabId] = Math.max(0, Math.floor(Number(lapses) || 0));
    c.leechKept = next;
    saveCache();
    return Object.assign({}, next);
  }
  function unkeepLeech(vocabId) {
    var c = getCache();
    var next = Object.assign({}, c.leechKept);
    delete next[vocabId];
    c.leechKept = next;
    saveCache();
    return Object.assign({}, next);
  }

  // The N5 journey (dashboard.js): every word ever mastered and every award
  // earned, each id -> the day it happened ("YYYY-MM-DD"). Kept so a word
  // forgotten later never takes a level back, and so an award is celebrated
  // once. Part of the cache (a guest backup carries it); signed in, mirrored
  // to the account's stat_records by data-ops.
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

  function uuid() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0, v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function localDateStr(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  // The calendar day before `d`. Not `d - 24h`: the day after clocks go
  // forward is 23 hours long, so just after midnight that lands two days back.
  function dayBefore(d) {
    var y = new Date(d.getTime());
    y.setDate(y.getDate() - 1);
    return y;
  }

  // -----------------------------------------------------------------------
  // Local cache -- versioned, validated, disposable. Never authoritative.
  // -----------------------------------------------------------------------
  function defaultSettings() {
    return {
      fsrs_request_retention: 0.9, fsrs_maximum_interval: 36500, fsrs_enable_fuzz: true,
      queue_new_cards_per_day: 20, schema_version: 1,
      current_streak: 0, longest_streak: 0, last_study_date: null,
      // Which directions actually get studied -- not an FSRS setting, and
      // independent of which cards exist: turning a direction off just
      // leaves its cards out of the queue/stats, never deletes or resets
      // them. The typed four are on by default, same as before this setting
      // existed; the two written ones are off (slow without a pen).
      enabled_directions: { "jp-en": true, "jp-ro": true, "ro-en": true, "en-ro": true, "en-wr": false, "en-wk": false, "jp-vf": false, "jp-vn": false, "pi-ro": false }
    };
  }
  function emptyCache(userId) {
    return { schemaVersion: CACHE_SCHEMA_VERSION, userId: userId || null, cards: {}, logsOutbox: [], reviewLogs: [], reviewDays: {}, settings: defaultSettings(), day: null, pausedTables: [], leechKept: {}, journey: cleanJourney(null), pendingSettings: {}, lastSyncedAt: null, twinsLinedUp: false };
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
      // Guest mode's day-by-day totals for the Dashboard's Trends, kept for a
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
      // Whole tables paused as a unit -- an overlay of table ids, not a state
      // on the cards. Their cards keep their own active/archived flag; this
      // list just holds them out of review, the stat tiles and the Manage
      // filters until the table is resumed. Synced via flashcard_settings.
      pausedTables: Array.isArray(raw.pausedTables) ? raw.pausedTables.filter(function (t) { return typeof t === "string"; }) : [],
      // Leeches marked "Keep" -- vocabId -> lapse count at the time. Synced via
      // stat_records (see js/flashcards/data-ops.js).
      leechKept: cleanLeechKept(raw.leechKept),
      // Words ever mastered and awards earned -- see cleanJourney. Synced via
      // stat_records.
      journey: cleanJourney(raw.journey),
      // flashcard_settings columns changed on this device that haven't
      // reached the account yet (column -> value); see data-ops pushSettings.
      pendingSettings: raw.pendingSettings && typeof raw.pendingSettings === "object" && !Array.isArray(raw.pendingSettings) ? raw.pendingSettings : {},
      lastSyncedAt: raw.lastSyncedAt || null,
      // Twins (one word in two tables) lined up once on the stronger copy;
      // after that on the copy reviewed last (scheduling lineUpTwins).
      twinsLinedUp: raw.twinsLinedUp === true
    };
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
    try { localStorage.setItem(key, JSON.stringify(cache)); } catch (e) {}
    announceSave();
  }
  function getCache() {
    // Re-load if the active mode changed which key we should be reading
    // (e.g. signing in after having used guest mode) rather than continuing
    // to read/write the wrong one.
    if (!cache || cacheLoadedKey !== cacheKey()) return loadCache();
    return cache;
  }
  // Paused-tables overlay (see validateCache). Table ids are compared as
  // strings -- vocabulary.js has both numeric and string ids.
  function pausedTables() { return (getCache().pausedTables || []).slice(); }
  function isTablePaused(tableId) { return (getCache().pausedTables || []).indexOf(String(tableId)) !== -1; }
  function setTablePausedLocal(tableId, paused) {
    var c = getCache();
    var id = String(tableId);
    var list = (c.pausedTables || []).filter(function (t) { return t !== id; });
    if (paused) list.push(id);
    c.pausedTables = list;
    saveCache();
    return list;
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
    try {
      if (value) localStorage.setItem(key, JSON.stringify(value)); else localStorage.removeItem(key);
    } catch (e) {}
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
  function resetCacheForUser(userId) {
    var current = (cacheLoadedKey === CACHE_KEY && cache) || validateCache(migrate(readJson(CACHE_KEY))) || inMemoryCaches[CACHE_KEY];
    if (userId && current && current.userId === userId) return;
    if (current && current.userId && hasUnsynced(current)) park(PARKED_PREFIX, current, validateCache);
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
    return { v: 1, userId: userId || null, groups: KANA_DEFAULT_GROUPS.slice(), dirs: { k2r: true, r2k: true }, fsrs: defaultKanaFsrs(), cards: {}, day: null, logsOutbox: [], times: {} };
  }
  function validateKanaCache(raw) {
    if (!raw || typeof raw !== "object" || !raw.cards || typeof raw.cards !== "object") return null;
    var d = { k2r: raw.dirs && raw.dirs.k2r === false ? false : true, r2k: raw.dirs && raw.dirs.r2k === false ? false : true };
    if (!d.k2r && !d.r2k) { d.k2r = true; d.r2k = true; } // never all-off
    return {
      v: 1, userId: raw.userId || null,
      groups: Array.isArray(raw.groups) ? raw.groups.filter(function (g) { return typeof g === "string"; }) : KANA_DEFAULT_GROUPS.slice(),
      dirs: d, fsrs: sanitizeKanaFsrs(raw.fsrs), cards: raw.cards,
      day: raw.day && typeof raw.day.date === "string" ? { date: raw.day.date, count: raw.day.count | 0 } : null,
      logsOutbox: Array.isArray(raw.logsOutbox) ? raw.logsOutbox.filter(function (e) { return e && e.clientReviewId && e.kanaId && e.direction; }) : [],
      times: raw.times && typeof raw.times === "object" && !Array.isArray(raw.times) ? raw.times : {},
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
    return kanaCache;
  }
  function saveKanaCache() {
    if (!kanaCache) return;
    var key = kanaCacheKey();
    inMemoryKanaCaches[key] = kanaCache;
    try { localStorage.setItem(key, JSON.stringify(kanaCache)); } catch (e) {}
    announceSave();
  }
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
    DIRECTIONS: DIRECTIONS, DIRECTION_LABEL: DIRECTION_LABEL, isWriteDirection: isWriteDirection, isOptInDirection: isOptInDirection, isVerbFormDirection: isVerbFormDirection, RATING_NAMES: RATING_NAMES,
    answerInKana: answerInKana, setAnswerInKana: setAnswerInKana,
    cardSeconds: cardSeconds, setCardSeconds: setCardSeconds, kanaSeconds: kanaSeconds, setKanaSeconds: setKanaSeconds,
    CACHE_SCHEMA_VERSION: CACHE_SCHEMA_VERSION,
    setStoredMode: setStoredMode,
    setSession: setSession, isGuestMode: isGuestMode, hasActiveSession: hasActiveSession,
    uuid: uuid, localDateStr: localDateStr, dayBefore: dayBefore,
    getLeechKept: getLeechKept, keepLeech: keepLeech, unkeepLeech: unkeepLeech,
    mergeLeechKept: mergeLeechKept, cleanLeechKept: cleanLeechKept,
    cleanJourney: cleanJourney, mergeJourney: mergeJourney,
    loadCache: loadCache, saveCache: saveCache, onSave: onSave, noteReviewDay: noteReviewDay, getCache: getCache, resetCacheForUser: resetCacheForUser,
    isTablePaused: isTablePaused, pausedTables: pausedTables, setTablePausedLocal: setTablePausedLocal,
    dashTables: dashTables, setDashTables: setDashTables,
    loadKanaCache: loadKanaCache, saveKanaCache: saveKanaCache, getKanaCache: getKanaCache,
    resetKanaCacheForUser: resetKanaCacheForUser,
    defaultKanaFsrs: defaultKanaFsrs, sanitizeKanaFsrs: sanitizeKanaFsrs,
    validateCache: validateCache, validateKanaCache: validateKanaCache,
    GUEST_CACHE_KEY: GUEST_CACHE_KEY, KANA_GUEST_KEY: KANA_GUEST_KEY
  };
})();
