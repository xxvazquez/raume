// Flashcards -- authentication, sync and data operations
// (RaumeStudy.flashcards.dataOps).
//
// The Supabase client + auth, the remote store (Supabase is the source of
// truth when signed in), the guest-mode local store (the cache itself is the
// record), the mode-aware entry points the rest of the UI calls, the daily
// streak, and the offline review outbox + conflict-safe sync. Nothing here
// changes storage formats or sync semantics -- it is the same code, relocated.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.flashcards = window.RaumeStudy.flashcards || {};
window.RaumeStudy.flashcards.dataOps = (function () {
  "use strict";

  var store = window.RaumeStudy.flashcards.store;
  var sched = window.RaumeStudy.flashcards.scheduling;
  var vidx = window.RaumeStudy.flashcards.vocabIndex;
  var getCache = store.getCache, saveCache = store.saveCache, resetCacheForUser = store.resetCacheForUser;
  var resetKanaCacheForUser = store.resetKanaCacheForUser;
  var isGuestMode = store.isGuestMode, uuid = store.uuid, localDateStr = store.studyDateStr, dayNumber = store.dayNumber;
  var RATING_NAMES = store.RATING_NAMES;
  var getVocabIndex = vidx.getVocabIndex, directionsForEntry = vidx.directionsForEntry;
  var fsrsRowFields = sched.fsrsRowFields, getScheduler = sched.getScheduler, applyRating = sched.applyRating;

  // -----------------------------------------------------------------------
  // Supabase client + auth
  // -----------------------------------------------------------------------
  var supabaseClient = null;
  function configured() {
    var cfg = window.RaumeStudy.config || {};
    return !!(cfg.url && cfg.anonKey);
  }
  function getClient() {
    if (supabaseClient || !configured()) return supabaseClient;
    var cfg = window.RaumeStudy.config;
    supabaseClient = window.supabase.createClient(cfg.url, cfg.anonKey, { global: { fetch: skewTolerantFetch } });
    return supabaseClient;
  }
  // Right after signing in, the database can refuse the brand-new login
  // ("JWT issued at future", PGRST303): Supabase's sign-in server clock runs
  // a second or two ahead of the database's. Every request then failed, and
  // the account opened empty until something happened to load it again.
  // Asked again a moment later the same login is accepted, so each request
  // turned away that way waits and tries again, a few times.
  var SKEW_RETRIES = 4, SKEW_WAIT_MS = 1000;
  function skewTolerantFetch(input, init) {
    var send = function () { return window.fetch(input, init); };
    function attempt(left) {
      return send().then(function (res) {
        if (res.status !== 401 || !left) return res;
        return res.clone().json().then(function (body) {
          if (!body || body.code !== "PGRST303") return res;
          return new Promise(function (go) { setTimeout(go, SKEW_WAIT_MS); }).then(function () { return attempt(left - 1); });
        }, function () { return res; });
      });
    }
    // A Request object's body can only be read once: send it as it is.
    var sent = typeof input === "string" || (input && input.href) ? attempt(SKEW_RETRIES) : send();
    return sent.then(function (res) {
      if (res.status === 401 && /\/rest\/v1\//.test(String(input && input.href || input))) checkSessionSoon();
      return res;
    });
  }

  // The login can die under the app: it expired while the tab slept and
  // couldn't be renewed, or another tab on this site signed out. The app
  // still showed me signed in and every save was turned away (401, or an
  // RLS refusal), queueing silently. A refused request now asks supabase-js
  // for the session -- it renews an expired one itself -- and retries what's
  // queued with it; with none left, `sessionLost` turns the sync chip into
  // "sign in again". Nothing is reset or dropped: the outboxes wait for the
  // same account to sign back in.
  var sessionCheck = null;
  function checkSessionSoon() {
    if (sessionCheck || !authState.session) return;
    var failedToken = authState.session.access_token;
    sessionCheck = getClient().auth.getSession().then(function (res) {
      var s = res && res.data && res.data.session;
      if (s && s.access_token !== failedToken) {
        authState.session = s;
        store.setSession(s);
        setTimeout(syncNow, 0);
      } else if (!s && !authState.sessionLost) {
        authState.sessionLost = true;
        notifyAuthChange();
        notifySyncStateChange();
      }
    }, function () {}).then(function () { sessionCheck = null; });
  }

  // `passwordRecovery` is set when the user lands here via a "reset your
  // password" email link. supabase-js detects the recovery token in the URL
  // itself (then clears it from location.hash) and, rather than a plain
  // SIGNED_IN, fires this as its own onAuthStateChange event -- the one hook
  // that tells the UI to show "set a new password" instead of the ordinary
  // signed-in shell, even though a (real, if short-lived-in-intent) session
  // now exists. Cleared once a new password is set, or the user backs out.
  var authState = { session: null, ready: false, passwordRecovery: false, sessionLost: false };
  var authListeners = [];
  function onAuthChange(fn) { authListeners.push(fn); }
  function notifyAuthChange() { authListeners.forEach(function (fn) { fn(authState); }); }

  // What the account keeps here under plain keys, which guest mode reads too.
  // `own` exists on this device alone: Journal drafts, a paused game, the
  // import's list of differences.
  var KEPT_PREFIX = "raume-kept-";
  function deviceGroups() {
    return {
      prefs: SYNCED_PREFS.concat([PREFS_META_KEY]), tables: ["raume-table-custom", TC_DIRTY_KEY], edits: ["raume-word-edits", WE_DIRTY_KEY],
      stats: ["raume-kanji-known", "raume-puzzle-runs", "raume-quiz-answers"], words: ["raume-custom-vocab-cache-v1"],
      days: ["raume-review-days"], own: ["raume-journal-drafts", "raume-games-saved", "raume-import-flags"]
    };
  }
  function readObj(k) { try { var v = JSON.parse(localStorage.getItem(k) || "null"); return v && typeof v === "object" ? v : null; } catch (e) { return null; } }
  function sizeOf(k) { return Object.keys(readObj(k) || {}).length; }
  function accountRead() { var user = currentUser(); return !!statSeen && !!user && statUser === user.id; }
  // The groups the account is known to hold in full.
  function syncedGroups() {
    var out = ["days"];
    if (!notePrefChanges().dirty) out.push("prefs");
    if (!myCvOutbox().length) out.push("words");
    // Only once the account has been read: until then a guest's names, edits
    // and games from before this sign-in may not have gone up.
    if (!accountRead()) return out;
    if (!tcDirty()) out.push("tables");
    if (!weDirty()) out.push("edits");
    if (!statsAhead(statSeen, statRows(localStats())).length) out.push("stats");
    return out;
  }
  // What signing out now would leave without a copy in the account, in words.
  function leftBehind() {
    var out = [], n = totalPending(), held = syncedGroups(), groups = deviceGroups();
    var say = function (count, one, many) { if (count) out.push(count + " " + (count === 1 ? one : many)); };
    say(n, "change not synced yet", "changes not synced yet");
    // Names and edits are in the count above, once the account has been read.
    var missing = function (g) { return held.indexOf(g) === -1 && groups[g].some(sizeOf); };
    if (accountRead() ? missing("stats") : ["tables", "edits", "stats"].some(missing)) {
      out.push(accountRead() ? "games or marks not synced yet" : "games, marks or names it may not have");
    }
    say(sizeOf("raume-journal-drafts"), "Journal draft", "Journal drafts");
    say(sizeOf("raume-games-saved"), "paused game", "paused games");
    return out;
  }
  // Sends whatever still can go before signing out, for a few seconds at most.
  function sendBeforeLeaving() {
    if (navigator.onLine === false || !currentUser()) return Promise.resolve();
    return withTimeout((accountRead() ? Promise.resolve() : fetchAllFromServer()).then(function () {
      return Promise.all([syncNow(), pushStats(localStats())]);
    }), "syncing before signing out", 6000).catch(function () {});
  }
  // Signed out: nothing of the account's stays where guest mode would show
  // it. What the account holds is removed; the rest waits under the account's
  // id until it signs in here again -- or goes too, when I chose Delete.
  // Then raume starts afresh, so nothing stays in memory either.
  // The choice is stored, so raume's other windows here follow it too.
  var DELETE_KEY = "raume-delete-on-leave";
  function setDeleteOnLeave(v) { try { if (v) localStorage.setItem(DELETE_KEY, String(Date.now())); else localStorage.removeItem(DELETE_KEY); } catch (e) {} }
  function leaveDevice(uid, held) {
    var R = window.RaumeStudy, F = R.flashcards, drop = Date.now() - Number(readPrefRaw(DELETE_KEY) || 0) < 60000, groups = deviceGroups(), values = {}, all = [];
    if (F.crosswords) F.crosswords.putAway();
    Object.keys(groups).forEach(function (g) {
      groups[g].forEach(function (k) {
        var v = readPrefRaw(k);
        if (typeof v !== "string") return;
        all.push(k);
        if (!drop && held.indexOf(g) === -1) values[k] = v;
      });
    });
    var clear = function () { all.forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} }); };
    clear();
    if (Object.keys(values).length) {
      try { localStorage.setItem(KEPT_PREFIX + uid, JSON.stringify(Object.assign({}, readObj(KEPT_PREFIX + uid), values))); }
      catch (e) { delete values[PREFS_META_KEY]; Object.keys(values).forEach(function (k) { try { localStorage.setItem(k, values[k]); } catch (e2) {} }); } // no room: in place after all
    }
    if (drop) {
      saveCvOutbox(loadCvOutbox().filter(function (e) { return e.userId && e.userId !== uid; }));
      store.forgetParked(uid);
      try { localStorage.removeItem(KEPT_PREFIX + uid); } catch (e) {}
      if (F.useCounts) F.useCounts.forget(uid);
    }
    if (R.journal) R.journal.forget(uid, drop);
    withTimeout(Promise.resolve(R.notes && R.notes.forget(uid, drop)), "clearing the notes", 3000)
      .catch(function () {}).then(function () { window.location.reload(); });
  }
  // Signed in again: what waited goes back, joined with what a guest made
  // here meanwhile, and up to the account with the next sync.
  function takeBack(uid) {
    setDeleteOnLeave(false);
    var key = KEPT_PREFIX + uid, kept = readObj(key), R = window.RaumeStudy, F = R.flashcards;
    if (!kept) return;
    var parse = function (k) { try { return JSON.parse(kept[k]); } catch (e) { return null; } };
    var put = function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} };
    var into = { "raume-table-custom": R.tableCustom, "raume-word-edits": R.wordEdits, "raume-kanji-known": R.knownKanji, "raume-puzzle-runs": F.puzzleRuns, "raume-quiz-answers": F.quiz };
    try { localStorage.removeItem(key); } catch (e) {}
    Object.keys(kept).forEach(function (k) {
      if (into[k]) into[k].applyRemote(parse(k), true);
      else if (k === "raume-journal-drafts") {
        var here = readObj(k) || {}, mine = parse(k) || {};
        Object.keys(mine).forEach(function (d) { here[d] = here[d] && here[d] !== mine[d] ? mine[d] + "\n" + here[d] : mine[d]; });
        put(k, JSON.stringify(here));
      } else if (k === "raume-games-saved") put(k, JSON.stringify(Object.assign({}, readObj(k), parse(k))));
      else put(k, kept[k]);
    });
    document.dispatchEvent(new CustomEvent("raume:prefs-applied"));
  }
  // Anything an account left here, for the sign-in screen to say so.
  function keptHere() {
    try {
      return Object.keys(localStorage).some(function (k) {
        return k.indexOf(KEPT_PREFIX) === 0 || store.isParkedKey(k) || (/^raume-journal-v1:/.test(k) && k !== "raume-journal-v1:guest");
      }) || loadCvOutbox().length > 0;
    } catch (e) { return false; }
  }

  function initAuth() {
    var client = getClient();
    if (!client) { authState.ready = true; notifyAuthChange(); return; }
    client.auth.getSession().then(function (res) {
      authState.session = res.data.session;
      store.setSession(authState.session);
      authState.ready = true;
      if (authState.session) { takeBack(authState.session.user.id); resetCacheForUser(authState.session.user.id); resetKanaCacheForUser(authState.session.user.id); }
      notifyAuthChange();
      // The login ended while raume was closed. (Offline an expired one is
      // still stored, and only waits for the connection.)
      var was = prefsMeta().user;
      if (!authState.session && was && !window.RaumeStudy.customVocab.loginStored()) { resetCacheForUser(null, true); resetKanaCacheForUser(null); leaveDevice(was, ["days"]); }
    });
    client.auth.onAuthStateChange(function (event, session) {
      var prevUserId = authState.session ? authState.session.user.id : null;
      var signedOut = !!prevUserId && !session, held = signedOut ? syncedGroups() : [];
      authState.session = session;
      store.setSession(session);
      if (event === "PASSWORD_RECOVERY") authState.passwordRecovery = true;
      var newUserId = session ? session.user.id : null;
      if (newUserId && newUserId !== prevUserId) takeBack(newUserId);
      if (newUserId !== prevUserId) { resetCacheForUser(newUserId, signedOut && held.indexOf("stats") === -1); resetKanaCacheForUser(newUserId); }
      // Signed back in after a lost login: whatever queued meanwhile goes now.
      var recovered = authState.sessionLost && !!session;
      if (session || newUserId !== prevUserId) authState.sessionLost = false;
      notifyAuthChange();
      if (recovered) setTimeout(syncNow, 0);
      if (signedOut) leaveDevice(prevUserId, held);
    });
  }
  function currentUser() { return authState.session ? authState.session.user : null; }
  function signUp(email, password) { return getClient().auth.signUp({ email: email, password: password }); }
  function signIn(email, password) { return getClient().auth.signInWithPassword({ email: email, password: password }); }
  // Offline the account can't be told, and supabase-js then keeps the login:
  // sign out of this device alone. `deleteHere`: what hasn't synced goes too.
  function signOut(deleteHere) {
    authState.passwordRecovery = false;
    setDeleteOnLeave(deleteHere === true);
    var auth = getClient().auth;
    return Promise.resolve(auth.signOut()).then(function (res) { return res && res.error ? auth.signOut({ scope: "local" }) : res; });
  }
  // The redirect target is wherever the user is standing right now (this is a
  // hash-routed static site, not a server with its own reset-password path) --
  // Supabase appends its own recovery token to it as a URL fragment, which
  // supabase-js reads and clears on the other end (see initAuth above). Must
  // also be added to the project's Authentication -> URL Configuration ->
  // Redirect URLs allowlist, or Supabase silently ignores it (docs/supabase-setup.md).
  function resetPassword(email) {
    return getClient().auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  }
  // Only valid while authState.passwordRecovery is true -- that recovery
  // session is what authorises the update without re-entering the old
  // password. Clearing the flag is the caller's job once this resolves.
  function updatePassword(newPassword) {
    return getClient().auth.updateUser({ password: newPassword });
  }
  function clearPasswordRecovery() { authState.passwordRecovery = false; }

  // -----------------------------------------------------------------------
  // Remote store (Supabase = source of truth)
  // -----------------------------------------------------------------------
  // Supabase (PostgREST) returns at most 1000 rows per request by default, so
  // a single select silently stops at 1000 -- with a big enough deck the
  // newest cards never loaded, and Add looked like it did nothing (the card
  // was saved, then missing from the reload). Every "all my rows" read pages
  // through instead: `makeQuery` builds a fresh filtered query each time,
  // ordered by id so the pages don't overlap.
  var PAGE_SIZE = 1000;
  async function fetchAllRows(makeQuery) {
    var all = [];
    for (var from = 0; ; from += PAGE_SIZE) {
      var res = await makeQuery().order("id").range(from, from + PAGE_SIZE - 1);
      if (res.error) return { data: null, error: res.error };
      all = all.concat(res.data || []);
      if (!res.data || res.data.length < PAGE_SIZE) return { data: all, error: null };
    }
  }

  // Today's reviews from every device (review_logs.state is the card's
  // state before the rating, so 0 = a new card introduced). Only an extra:
  // a failure leaves this device's own tally as it was.
  async function mergeTodayFromServer(client, user) {
    var now = new Date(), midnight = store.studyDayStart(now);
    var res = await fetchAllRows(function () {
      return client.from("review_logs").select("id,card_id,state").eq("user_id", user.id).gte("reviewed_at", midnight.toISOString());
    });
    if (res.error) { console.warn("Flashcards: couldn't read today's reviews", res.error); return; }
    var fresh = [], reviewed = [];
    res.data.forEach(function (log) { (log.state === 0 ? fresh : reviewed).push(log.card_id); });
    sched.mergeToday(now, fresh, reviewed);
    saveCache();
  }
  // A refresh reads the account in several requests, then lays them over the
  // cache. A review, a setting or a new card that reached the account while
  // it was reading has left its queue by then, so the older rows would undo
  // it here: a word just answered came back due. So every write that lands
  // is noted, and what landed since a read began is kept over what it read.
  // Nothing is read twice, however much lands meanwhile.
  var landed = { n: 0, cards: {}, kana: {}, settings: {}, own: {} };
  function noteLanded(kind, key, value) { landed[kind][key] = { n: ++landed.n, value: value }; }
  function noteSettings(patch) { Object.keys(patch).forEach(function (k) { noteLanded("settings", k, patch[k]); }); }
  function landedSince(kind, since) {
    return Object.keys(landed[kind]).filter(function (key) { return landed[kind][key].n > since; });
  }
  function settingsOver(row, since) {
    var out = Object.assign({}, row);
    landedSince("settings", since).forEach(function (k) { out[k] = landed.settings[k].value; });
    return out;
  }
  // `read` and `mine` are cards by id, as read and as this device had them.
  // Reps only grow, so a row ahead of mine was moved on by another device.
  function keepLanded(kind, since, read, mine) {
    landedSince(kind, since).forEach(function (key) {
      var card = mine[key] || landed[kind][key].value;
      if (card && (!read[key] || read[key].reps <= card.reps)) read[key] = card;
    });
  }
  function cardFromRow(row) {
    return {
      id: row.id, vocabId: row.vocab_id, direction: row.direction, active: row.active,
      state: row.state, due: row.due, stability: row.stability, difficulty: row.difficulty,
      scheduled_days: row.scheduled_days, reps: row.reps, lapses: row.lapses,
      learning_steps: row.learning_steps, last_review: row.last_review
    };
  }
  function noteNewCards(rows) { (rows || []).forEach(function (row) { noteLanded("cards", row.id, cardFromRow(row)); }); }
  async function fetchAllFromServer() {
    var client = getClient(), user = currentUser(), since = landed.n;
    var cardsRes = await fetchAllRows(function () { return client.from("flashcards").select("*").eq("user_id", user.id); });
    if (cardsRes.error) throw cardsRes.error;
    var settingsRes = await client.from("flashcard_settings").select("*").eq("user_id", user.id).maybeSingle();
    if (settingsRes.error) throw settingsRes.error;
    var settingsRow = settingsRes.data;
    if (!settingsRow) {
      var insertRes = await client.from("flashcard_settings").insert({ user_id: user.id }).select().single();
      if (insertRes.error) throw insertRes.error;
      settingsRow = insertRes.data;
    }
    var stats = await readStats(client, user);
    var c = getCache(), mine = c.cards;
    c.cards = {};
    cardsRes.data.forEach(function (row) { c.cards[row.id] = cardFromRow(row); });
    keepLanded("cards", since, c.cards, mine);
    settingsRow = settingsOver(settingsRow, since);
    // Reviews still queued in the outbox haven't reached the server yet, so
    // the rows above predate them -- put each one back on its card (in queue
    // order, only while the card is still at that review's starting reps), or
    // a word reviewed offline would come back due after a reload.
    (c.logsOutbox || []).forEach(function (entry) {
      var card = c.cards[entry.cardId];
      if (card && card.reps === entry.baseCard.reps) Object.assign(card, entry.resultCard);
    });
    c.settings = {
      fsrs_request_retention: settingsRow.fsrs_request_retention,
      fsrs_maximum_interval: settingsRow.fsrs_maximum_interval,
      fsrs_enable_fuzz: settingsRow.fsrs_enable_fuzz,
      // A project without the latest schema.sql has neither column: on, no fit.
      fsrs_fit_own: settingsRow.fsrs_fit_own !== false,
      fsrs_own_s0: sched.cleanFirstStabilities(settingsRow.fsrs_own_s0),
      queue_new_cards_per_day: settingsRow.queue_new_cards_per_day,
      schema_version: settingsRow.schema_version,
      current_streak: settingsRow.current_streak || 0,
      longest_streak: settingsRow.longest_streak || 0,
      last_study_date: settingsRow.last_study_date || null,
      // !== false rather than a plain truthy check -- an existing Supabase
      // project that hasn't re-run the latest supabase/schema.sql yet won't
      // have these columns at all, and undefined should mean "on" (today's
      // default), not "off".
      enabled_directions: {
        "jp-en": settingsRow.enabled_jp_en !== false, "jp-ro": settingsRow.enabled_jp_ro !== false,
        "ro-en": settingsRow.enabled_ro_en !== false, "en-ro": settingsRow.enabled_en_ro !== false,
        // The written ones start off -- only an explicit on counts.
        "en-wr": settingsRow.enabled_en_wr === true, "en-wk": settingsRow.enabled_en_wk === true,
        "en-sb": settingsRow.enabled_en_sb === true, "jk-ro": settingsRow.enabled_jk_ro === true, "kc-ro": settingsRow.enabled_kc_ro === true,
        "au-en": settingsRow.enabled_au_en === true, "au-ro": settingsRow.enabled_au_ro === true,
        "jp-vf": settingsRow.enabled_jp_vf === true, "jp-vn": settingsRow.enabled_jp_vn === true,
        "pi-ro": settingsRow.enabled_pi_ro === true
      }
    };
    // Tables paused before Pause was retired: the account's list and this
    // device's, for rejoinPaused to bring back. `paused_tables` is absent
    // on a project that hasn't re-run schema.sql -- treat that as [].
    var remotePaused = Array.isArray(settingsRow.paused_tables) ? settingsRow.paused_tables.map(String) : [];
    var mergedPaused = {};
    (c.pausedTables || []).forEach(function (t) { mergedPaused[t] = true; });
    remotePaused.forEach(function (t) { mergedPaused[t] = true; });
    c.pausedTables = Object.keys(mergedPaused);
    // The N5 journey (words ever mastered, awards earned; the earlier day wins):
    // union with what this device had. Whatever the account is missing goes
    // back up at the end, with the other stats (pushStats).
    c.journey = store.mergeJourney(c.journey, stats.journey);
    c.userId = user.id;
    c.lastSyncedAt = new Date().toISOString();
    saveCache();
    // Anything changed on this device that hasn't reached the account yet
    // is newer than the row just read -- put it back on top.
    applyPendingSettings(c);
    saveCache();
    await mergeTodayFromServer(client, user);
    settingsRow = settingsOver(settingsRow, since); // what landed during that read too
    // Preferences (Answer in kana, Time per card, Options...): newer key wins.
    // A project without the column yet has no `prefs` here -- skip it.
    if ("prefs" in settingsRow) syncPrefs(settingsRow.prefs);
    // Kanji marked Known (js/vocab/kanji-known.js), from their rows.
    if (window.RaumeStudy.knownKanji) window.RaumeStudy.knownKanji.applyRemote(stats.known);
    // And the reader's edits to built-in words (js/vocab/word-edits.js).
    if (window.RaumeStudy.wordEdits) window.RaumeStudy.wordEdits.applyRemote(settingsRow.word_edits || {});
    // And every finished puzzle and game (puzzle-runs.js).
    if (window.RaumeStudy.flashcards.puzzleRuns) window.RaumeStudy.flashcards.puzzleRuns.applyRemote(stats.runs);
    if (window.RaumeStudy.flashcards.quiz) window.RaumeStudy.flashcards.quiz.applyRemote(stats.quiz);
    // Every stat this device holds that the account lacks goes up now --
    // which also moves anything left only in the old blobs into rows.
    pushStats(localStats());
    // The vocabulary page's per-table icons live in this same row -- hand
    // them to their own store so a header icon set on another device shows up.
    if (window.RaumeStudy.tableCustom) {
      window.RaumeStudy.tableCustom.applyRemote(settingsRow.table_custom, tcFlag() === "1");
    }
    // The reader's own vocabulary rows/tables (js/vocab/custom-vocab.js) --
    // their own Supabase tables, not this settings row.
    if (window.RaumeStudy.customVocab) {
      var ctRes = await fetchAllRows(function () { return client.from("custom_tables").select("*").eq("user_id", user.id); });
      if (ctRes.error) throw ctRes.error;
      var crRes = await fetchAllRows(function () { return client.from("custom_rows").select("*").eq("user_id", user.id); });
      if (crRes.error) throw crRes.error;
      window.RaumeStudy.customVocab.applyRemote({
        tables: (ctRes.data || []).map(function (r) {
          return { id: r.id, title: r.title, category: r.category, sort: r.sort_index };
        }),
        rows: (crRes.data || []).map(function (r) {
          return { id: r.id, tableId: r.target_table, jp: r.jp, romaji: r.romaji, english: r.english, sort: r.sort_index, verb: r.verb, lessons: r.lessons, jlpt: r.jlpt };
        })
      }, cvPendingIds(since));
    }
    // Last, once the reader's own words are in the index too.
    await ensureWritingCards().catch(function (e) { console.warn("Flashcards: could not add writing cards", e); });
  }

  // Custom vocabulary writes -- thin inserts/deletes against the reader's own
  // custom_tables / custom_rows. Best-effort, mirroring addVocabsRemote: the
  // local cache already has the change, so a failed push just leaves a trace.
  async function customVocabAddRows(rows) {
    var client = getClient(), user = currentUser();
    if (!client || !user || !rows || !rows.length) return;
    var payload = rows.map(function (r) {
      return { id: r.id, user_id: user.id, target_table: String(r.tableId), jp: r.jp, romaji: r.romaji, english: r.english, sort_index: Math.round(r.sort || 0), verb: r.verb || null, lessons: r.lessons || null, jlpt: r.jlpt || null };
    });
    var res = await client.from("custom_rows").upsert(payload, { onConflict: "id" });
    // An account whose schema predates the verb, lessons or jlpt column
    // (supabase/schema.sql) still takes the word; what it can't hold stays
    // on this device until then.
    for (var tries = 0; res.error && tries < 3; tries++) {
      var col = ["lessons", "verb", "jlpt"].filter(function (c) { return c in payload[0] && new RegExp(c).test(res.error.message || ""); })[0];
      if (!col) break;
      console.warn("custom vocab: run supabase/schema.sql to sync " + ({ verb: "verb forms", lessons: "lessons", jlpt: "JLPT levels" })[col]);
      payload = payload.map(function (r) { var copy = Object.assign({}, r); delete copy[col]; return copy; });
      res = await client.from("custom_rows").upsert(payload, { onConflict: "id" });
    }
    if (res.error) throw res.error;
  }
  async function customVocabDeleteRows(ids) {
    var client = getClient(), user = currentUser();
    if (!client || !user || !ids || !ids.length) return;
    // The ids ride in the request's URL: a whole class table (700+ words)
    // in one .in() is a URL the server refuses (400), so 100 at a time.
    for (var i = 0; i < ids.length; i += 100) {
      var res = await client.from("custom_rows").delete().eq("user_id", user.id).in("id", ids.slice(i, i + 100));
      if (res.error) throw res.error;
    }
  }
  async function customVocabAddTable(t) {
    var client = getClient(), user = currentUser();
    if (!client || !user) return;
    var res = await client.from("custom_tables").upsert(
      { id: t.id, user_id: user.id, title: t.title, category: t.category, sort_index: Math.round(t.sort || 0) },
      { onConflict: "id" }
    );
    if (res.error) throw res.error;
  }
  async function customVocabDeleteTable(id, rowIds) {
    var client = getClient(), user = currentUser();
    if (!client || !user) return;
    if (rowIds && rowIds.length) await customVocabDeleteRows(rowIds);
    var res = await client.from("custom_tables").delete().eq("user_id", user.id).eq("id", id);
    if (res.error) throw res.error;
  }

  async function addVocabsRemote(vocabIds) {
    var client = getClient(), user = currentUser();
    var index = getVocabIndex();
    var rows = [];
    var writeRows = [];
    vocabIds.forEach(function (vocabId) {
      var entry = index[vocabId];
      if (!entry) return; // skip anything not resolvable (e.g. a stale id)
      directionsForEntry(entry).forEach(function (d) {
        (store.isOptInDirection(d) ? writeRows : rows).push({ user_id: user.id, vocab_id: vocabId, direction: d, active: true });
      });
    });
    // Writing cards go up on their own, after the rest: a project that hasn't
    // re-run supabase/schema.sql refuses the direction, and that mustn't
    // stop the word itself being added.
    if (writeRows.length) {
      var wres = await client.from("flashcards").upsert(writeRows, { onConflict: "user_id,vocab_id,direction" }).select();
      if (wres.error) console.warn("Flashcards: could not add writing cards", wres.error);
      else noteNewCards(wres.data);
    }
    if (!rows.length) return [];
    // Only user_id/vocab_id/direction/active are in the payload, so on a
    // conflict (the row already exists) Postgres's upsert only
    // touches `active` -- every FSRS field and its review history is left
    // exactly as it was. On no conflict it inserts a fresh row using the
    // table's own createEmptyCard-equivalent column defaults.
    var res = await client.from("flashcards").upsert(rows, { onConflict: "user_id,vocab_id,direction" }).select();
    if (res.error) throw res.error;
    noteNewCards(res.data);
    return res.data;
  }
  async function saveFsrsSettingsRemote(patch) {
    var client = getClient(), user = currentUser();
    var res = await client.from("flashcard_settings").update(patch).eq("user_id", user.id);
    if (res.error) throw res.error;
    noteSettings(patch);
  }
  // -----------------------------------------------------------------------
  // Settings queue. Every flashcard_settings change that has to reach the
  // account -- the study settings, the streak, paused tables, the Kana
  // picker and knobs -- is written to the cache's `pendingSettings` first
  // (column -> value) and only cleared once the account has it. Offline, or
  // signed out before it went, it simply waits: it survives a reload, is
  // parked with the account's other unsynced changes on sign-out, outranks
  // the older row on the next refresh, and shows in What's pending?.
  // -----------------------------------------------------------------------
  function pushSettings(patch) {
    if (isGuestMode()) return Promise.resolve();
    var c = getCache();
    c.pendingSettings = Object.assign({}, c.pendingSettings, patch);
    saveCache();
    notifySyncStateChange();
    return syncSettings();
  }
  function hasPendingSettings() {
    return !isGuestMode() && Object.keys(getCache().pendingSettings || {}).length > 0;
  }
  async function upsertSettings(user, patch) {
    var res = await getClient().from("flashcard_settings")
      .upsert(Object.assign({ user_id: user.id }, patch), { onConflict: "user_id" });
    if (res.error) throw res.error;
    noteSettings(patch);
  }
  // PostgREST's / Postgres's "no such column" -- a schema.sql not re-run.
  var MISSING_COLUMN = { PGRST204: true, "42703": true };
  // One push at a time, each sending the queue as it stands when it goes.
  var settingsChain = Promise.resolve();
  function syncSettings() {
    settingsChain = settingsChain.then(async function () {
      var user = currentUser(), c = getCache();
      if (isGuestMode() || !configured() || !user) return;
      var sent = Object.assign({}, c.pendingSettings);
      var keys = Object.keys(sent);
      if (!keys.length) return;
      var arrived = [];
      // This device may have been asleep while another one studied: join the
      // account's streak before writing over it. Unread, the streak waits in
      // the queue and the rest still goes.
      if ("last_study_date" in sent) {
        try {
          var row = await withTimeout(getClient().from("flashcard_settings").select("current_streak,longest_streak,last_study_date").eq("user_id", user.id).maybeSingle(), "streak read");
          if (row.error) throw row.error;
          if (getCache() !== c) return; // signed out meanwhile: it's parked
          var streak = joinStreaks(row.data || {}, c.pendingSettings);
          Object.assign(c.settings, streak);
          Object.assign(c.pendingSettings, streak);
          Object.assign(sent, streak);
          saveCache();
        } catch (e) {
          syncErrored = true;
          console.warn("Flashcards: couldn't read the account's streak, will retry", e);
          ["current_streak", "longest_streak", "last_study_date"].forEach(function (k) { delete sent[k]; });
          keys = Object.keys(sent);
          if (!keys.length) { notifySyncStateChange(); return; }
        }
      }
      try {
        await withTimeout(upsertSettings(user, sent), "settings sync");
        arrived = keys;
      } catch (e) {
        if (!e || !e.code) { // no answer from the server: keep it all queued
          syncErrored = true;
          console.warn("Flashcards: settings sync failed, will retry", e);
        } else {
          // The server turned the batch down -- most likely a column a
          // project without the latest schema.sql doesn't have. Send each
          // one alone so the rest still land; only a column the server
          // says it doesn't have is let go (it could never sync). Anything
          // else -- an expired sign-in, say -- stays queued for a retry.
          for (var i = 0; i < keys.length; i++) {
            var one = {};
            one[keys[i]] = sent[keys[i]];
            try { await withTimeout(upsertSettings(user, one), "settings sync"); arrived.push(keys[i]); }
            catch (e2) {
              if (e2 && MISSING_COLUMN[e2.code]) { console.warn("Flashcards: the account can't store " + keys[i] + "; dropping it", e2); arrived.push(keys[i]); }
              else { syncErrored = true; console.warn("Flashcards: settings sync failed, will retry", e2); break; }
            }
          }
        }
      }
      // Clear what landed -- unless it was changed again meanwhile.
      if (getCache() === c && arrived.length) {
        var next = Object.assign({}, c.pendingSettings);
        arrived.forEach(function (k) { if (JSON.stringify(next[k]) === JSON.stringify(sent[k])) delete next[k]; });
        c.pendingSettings = next;
        saveCache();
      }
      if (totalPending() === 0) syncErrored = false;
      notifySyncStateChange();
    }).catch(function (e) { console.warn("Flashcards: settings sync failed", e); });
    return settingsChain;
  }
  var DIRECTION_COLUMN = { "jp-en": "enabled_jp_en", "jp-ro": "enabled_jp_ro", "ro-en": "enabled_ro_en", "en-ro": "enabled_en_ro", "en-wr": "enabled_en_wr", "en-wk": "enabled_en_wk", "en-sb": "enabled_en_sb", "jk-ro": "enabled_jk_ro", "kc-ro": "enabled_kc_ro", "au-en": "enabled_au_en", "au-ro": "enabled_au_ro", "jp-vf": "enabled_jp_vf", "jp-vn": "enabled_jp_vn", "pi-ro": "enabled_pi_ro" };
  // Lay queued changes over the account's row just read into the cache.
  function applyPendingSettings(c) {
    var p = c.pendingSettings || {};
    ["fsrs_request_retention", "fsrs_maximum_interval", "fsrs_enable_fuzz", "fsrs_fit_own", "fsrs_own_s0", "queue_new_cards_per_day"].forEach(function (k) {
      if (k in p) c.settings[k] = p[k];
    });
    Object.keys(DIRECTION_COLUMN).forEach(function (d) {
      if (DIRECTION_COLUMN[d] in p) c.settings.enabled_directions[d] = store.isOptInDirection(d) ? p[DIRECTION_COLUMN[d]] === true : p[DIRECTION_COLUMN[d]] !== false;
    });
    if (Array.isArray(p.paused_tables)) c.pausedTables = p.paused_tables.map(String);
    // The streak is the one place the account can be ahead: another device
    // studied since. The two are joined, never one laid over the other.
    if ("last_study_date" in p) {
      var joined = joinStreaks(c.settings, p);
      Object.assign(c.settings, joined);
      c.pendingSettings = Object.assign({}, p, joined);
    }
  }
  // Two devices' streaks as one: each is a run of days ending on its last
  // study day, and runs that touch or overlap count as a single one. Apart,
  // the later run stands. The longest run is never lost. A last day past
  // tomorrow came from a wrong clock, so it doesn't count.
  function joinStreaks(a, b) {
    var limit = dayNumber(localDateStr(new Date())) + 1;
    var runs = [a, b].map(function (s) {
      var end = s.last_study_date ? dayNumber(s.last_study_date) : NaN;
      return { date: s.last_study_date, end: end, start: end - Math.max(1, s.current_streak || 0) + 1 };
    }).filter(function (r) { return r.end <= limit; }).sort(function (x, y) { return y.end - x.end; });
    var last = runs[0], before = runs[1];
    var start = before && before.end >= last.start - 1 ? Math.min(last.start, before.start) : last && last.start;
    var current = last ? last.end - start + 1 : 0;
    return {
      current_streak: current, last_study_date: last ? last.date : null,
      longest_streak: Math.max(a.longest_streak || 0, b.longest_streak || 0, current)
    };
  }

  // -----------------------------------------------------------------------
  // Preferences -- the small choices about how I study and read (Answer in
  // kana, Time per card, Study from, the reference's Options, a game's
  // setup...), synced the way iOS syncs an app's settings through iCloud:
  // each one is its own key with the time it last changed, and the newer
  // value wins key by key, so two devices changing different things never
  // undo each other. The values stay in their own localStorage keys, read
  // as they always were; this only notices a change (by comparing with the
  // last value seen), stamps it, and carries it to `flashcard_settings.prefs`
  // ({ key: { v, t } }). What belongs to the device -- the theme, the
  // badge, recent searches, drafts -- stays out.
  // -----------------------------------------------------------------------
  var SYNCED_PREFS = [
    "raume-answer-kana", "raume-card-seconds", "raume-kana-seconds", "raume-dashboard-tables",
    "raume-games-setup", "raume-jlpt-filter", "raume-show-polite", "raume-show-romaji", "raume-sentence-english",
    "raume-highlight-progress", "raume-folded-categories", "raume-kanji-write-outline", "raume-notes-study", "raume-hidden-words",
    "raume-journal-count", "raume-palette", "raume-links", "raume-book-pages", "raume-table-filters"
  ];
  var PREFS_META_KEY = "raume-prefs-meta";
  function readPrefRaw(k) { try { return localStorage.getItem(k); } catch (e) { return undefined; } }
  function prefsMeta() {
    var m = null;
    try { m = JSON.parse(localStorage.getItem(PREFS_META_KEY) || "null"); } catch (e) {}
    return m && typeof m === "object" && m.seen && m.t ? m : { user: null, seen: {}, t: {}, dirty: false };
  }
  function savePrefsMeta(m) { try { localStorage.setItem(PREFS_META_KEY, JSON.stringify(m)); } catch (e) {} }
  // Stamp whatever changed since the last look. Values a device already
  // had before it first synced (or for another account) get the oldest
  // stamp, so the account's own choices win over them -- and so does a
  // preference an update just added, or each device updating later would
  // put its "not set" over the choice already made on another.
  function notePrefChanges() {
    var m = prefsMeta(), user = currentUser(), uid = user ? user.id : null;
    var fresh = !m.init || (uid && m.user !== uid), changed = fresh;
    SYNCED_PREFS.forEach(function (k) {
      var v = readPrefRaw(k);
      if (v === undefined) return;
      if (fresh || !(k in m.seen)) {
        m.seen[k] = v;
        m.t[k] = v === null ? 0 : 1;
        changed = true;
        if (v !== null) m.dirty = true;
      } else if (m.seen[k] !== v) {
        m.seen[k] = v;
        m.t[k] = Date.now();
        m.dirty = changed = true;
      }
    });
    m.init = true;
    if (uid) m.user = uid;
    if (changed) savePrefsMeta(m);
    return m;
  }
  function prefsDirty() { return !isGuestMode() && prefsMeta().dirty === true; }
  // Lay the account's preferences over this device's, newer key by key, and
  // push back what this device has newer. `remote` is the column as read
  // (undefined: read it here). An applied value fires raume:prefs-applied
  // (Practice and the reference Options redraw); other screens read it
  // next time.
  // Pure: this device's stamps against the account's, key by key. Returns
  // what to write here (`apply`), the merged column and whether the account
  // needs it (`push`).
  function mergePrefs(m, remote) {
    if (remote === null || typeof remote !== "object" || Array.isArray(remote)) remote = {};
    var merged = {}, apply = [], push = false;
    SYNCED_PREFS.forEach(function (k) {
      var r = remote[k], lt = m.t[k] || 0;
      var rt = r && typeof r.t === "number" ? r.t : 0;
      if (r && rt > lt) {
        var v = typeof r.v === "string" ? r.v : null;
        apply.push({ k: k, v: v, t: rt });
        merged[k] = { v: v, t: rt };
      } else if (lt > 0) {
        merged[k] = { v: m.seen[k] === undefined ? null : m.seen[k], t: lt };
        if (lt > rt) push = true;
      } else if (r) {
        merged[k] = r;
      }
    });
    return { merged: merged, apply: apply, push: push };
  }
  // A backup's preferences into the account's: newer key by key. Null when
  // the file adds nothing.
  function mergePrefColumns(account, file) {
    var out = Object.assign({}, account || {}), added = false;
    SYNCED_PREFS.forEach(function (k) {
      var f = file && file[k];
      if (!f || typeof f.t !== "number" || !(typeof f.v === "string" || f.v === null)) return;
      if (out[k] && out[k].t >= f.t) return;
      out[k] = { v: f.v, t: f.t }; added = true;
    });
    return added ? out : null;
  }
  var prefsChain = Promise.resolve();
  function syncPrefs(remote) {
    prefsChain = prefsChain.then(async function () {
      var user = currentUser();
      if (isGuestMode() || !configured() || !user) return;
      var m = notePrefChanges();
      if (remote === undefined) {
        var res = await withTimeout(getClient().from("flashcard_settings").select("prefs").eq("user_id", user.id).maybeSingle(), "preferences sync");
        if (res.error) {
          if (!MISSING_COLUMN[res.error.code]) throw res.error;
          m.dirty = false; savePrefsMeta(m); // no column yet: nothing to sync to
          return;
        }
        remote = res.data && res.data.prefs;
      }
      var out = mergePrefs(m, remote), applied = false;
      out.apply.forEach(function (a) {
        try { if (a.v === null) localStorage.removeItem(a.k); else localStorage.setItem(a.k, a.v); } catch (e) { return; }
        m.seen[a.k] = a.v; m.t[a.k] = a.t; applied = true;
      });
      if (out.push) await withTimeout(upsertSettings(user, { prefs: out.merged }), "preferences sync");
      m.dirty = false;
      savePrefsMeta(m);
      if (applied) document.dispatchEvent(new CustomEvent("raume:prefs-applied"));
      notifySyncStateChange();
    }).catch(function (e) {
      if (e && MISSING_COLUMN[e.code]) { var m = prefsMeta(); m.dirty = false; savePrefsMeta(m); return; }
      syncErrored = true;
      console.warn("Flashcards: preferences sync failed, will retry", e);
      notifySyncStateChange();
    });
    return prefsChain;
  }
  function syncPrefsIfChanged() {
    if (isGuestMode() || !configured() || !currentUser()) return;
    if (notePrefChanges().dirty) syncPrefs();
  }
  // A preference changes on many screens; rather than every one calling in,
  // look every half minute, and when raume goes to the background.
  setInterval(syncPrefsIfChanged, 30000);
  document.addEventListener("visibilitychange", function () { if (document.hidden) syncPrefsIfChanged(); });

  // Vocabulary-page table icons ride along in the same settings row so they
  // sync across devices (see js/vocab/table-custom.js). The column holds every
  // table, so it's read and merged first: another device's change to another
  // table, not seen here yet, must not be written over.
  async function saveTableCustomRemote() {
    var client = getClient(), user = currentUser(), tc = window.RaumeStudy.tableCustom;
    if (!client || !user) throw new Error("not signed in");
    var res = await client.from("flashcard_settings").select("table_custom").eq("user_id", user.id).maybeSingle();
    if (res.error) throw res.error;
    var merged = tc.mergeRemote(res.data && res.data.table_custom, tcFlag() === "1");
    if (merged) await upsertSettings(user, { table_custom: merged });
  }
  // -----------------------------------------------------------------------
  // Stats as rows. The N5 journey, Known kanji and finished
  // puzzles and games are records, not settings: each entry is one row of
  // stat_records (kind, key, value), written on its own, so two devices
  // saving close together never drop each other's entries the way
  // rewriting one blob could. Each kind keeps its merge rule (statWins).
  // Until 2026-12 they were blobs in flashcard_settings; those are still
  // read, and whatever they hold that the rows lack is moved across.
  // Pushes are best-effort: a failed one (offline, or a project without
  // the table yet) is healed by the next fetchAllFromServer(), which sends
  // everything the account is missing.
  // -----------------------------------------------------------------------
  var STAT_TABLE = "stat_records";
  // Written once, never changed: a game, and the day a word was first
  // mastered or an award earned (another device's earlier day must stay).
  var STAT_ONCE = { run: true, mastered: true, award: true, quiz: true };
  var MISSING_TABLE = { PGRST205: true, "42P01": true };
  function missingTable(e) { return !!(e && MISSING_TABLE[e.code]); }
  // The account's rows as last read or written (kind + key -> value) --
  // null until this sign-in has read them: a push before that couldn't tell
  // a newer row from an older one, so it waits for the fetch.
  var statSeen = null, statUser = null, statChain = Promise.resolve();
  function statKey(r) { return r.kind + "\n" + r.key; }
  // Should `a` replace `b` (same kind and key)?
  function statWins(kind, a, b) {
    if (kind === "mastered" || kind === "award") return a < b; // the earlier day
    if (kind === "kanji") return a.t > b.t; // the newer mark
    return false; // a game is written once
  }
  // { runs, journey, known } (any of them) -> rows, each through the
  // validator its own store loads with.
  function statRows(part) {
    var rows = [], kk = window.RaumeStudy.knownKanji, pr = window.RaumeStudy.flashcards.puzzleRuns, qz = window.RaumeStudy.flashcards.quiz;
    function add(kind, map) { Object.keys(map).forEach(function (k) { rows.push({ kind: kind, key: k, value: map[k] }); }); }
    if (part.runs && pr) pr.sanitize(part.runs).forEach(function (r) { rows.push({ kind: "run", key: r.id, value: r }); });
    if (part.quiz && qz) qz.sanitize(part.quiz).forEach(function (a) { rows.push({ kind: "quiz", key: a.id, value: a }); });
    if (part.journey) { var j = store.cleanJourney(part.journey); add("mastered", j.mastered); add("award", j.awards); }
    if (part.known && kk) add("kanji", kk.sanitize(part.known));
    return rows;
  }
  function statParts(rows) {
    var p = { runs: [], quiz: [], journey: { mastered: {}, awards: {} }, known: {} };
    rows.forEach(function (r) {
      if (r.kind === "run") p.runs.push(r.value);
      else if (r.kind === "quiz") p.quiz.push(r.value);
      else if (r.kind === "mastered") p.journey.mastered[r.key] = r.value;
      else if (r.kind === "award") p.journey.awards[r.key] = r.value;
      else if (r.kind === "kanji") p.known[r.key] = r.value;
    });
    return p;
  }
  // One row per kind + key, the winner of any duplicates.
  function bestStatRows(rows) {
    var best = {};
    rows.forEach(function (r) { var k = statKey(r), b = best[k]; if (!b || statWins(r.kind, r.value, b.value)) best[k] = r; });
    return Object.keys(best).map(function (k) { return best[k]; });
  }
  // The rows of `rows` an account holding `have` (kind + key -> value)
  // still needs: ones it lacks, and newer values of the kinds that change.
  function statsAhead(have, rows) {
    return bestStatRows(rows).filter(function (r) {
      var k = statKey(r);
      return !(k in have) || (!STAT_ONCE[r.kind] && statWins(r.kind, r.value, have[k]));
    });
  }
  // Writes rows for `uid`: the once-only kinds never overwrite a row that
  // is there, the others replace it.
  async function writeStats(client, uid, rows) {
    // Quiz answers go up after the rest and on their own: an account whose
    // table predates the "quiz" kind refuses them, which mustn't stop a
    // game or an award reaching it.
    var quiz = rows.filter(function (r) { return r.kind === "quiz"; });
    if (quiz.length && quiz.length < rows.length) {
      await writeStats(client, uid, rows.filter(function (r) { return r.kind !== "quiz"; }));
      rows = quiz;
    }
    for (var i = 0; i < rows.length; i += 500) {
      var chunk = rows.slice(i, i + 500).map(function (r) { return { user_id: uid, kind: r.kind, key: r.key, value: r.value }; });
      var once = chunk.filter(function (r) { return STAT_ONCE[r.kind]; }), newer = chunk.filter(function (r) { return !STAT_ONCE[r.kind]; });
      var res;
      if (once.length) { res = await client.from(STAT_TABLE).upsert(once, { onConflict: "user_id,kind,key", ignoreDuplicates: true }); if (res.error) throw res.error; }
      if (newer.length) { res = await client.from(STAT_TABLE).upsert(newer, { onConflict: "user_id,kind,key" }); if (res.error) throw res.error; }
    }
  }
  // fetchAllFromServer: the account's rows, merged per kind -> { runs, journey, known }.
  async function readStats(client, user) {
    var res = await fetchAllRows(function () { return client.from(STAT_TABLE).select("id,kind,key,value").eq("user_id", user.id).neq("kind", "use"); });
    if (res.error && !missingTable(res.error)) throw res.error;
    var server = [];
    if (res.error) {
      console.warn("Flashcards: no stat_records table yet (re-run supabase/schema.sql); stats stay on this device", res.error);
      statSeen = null; statUser = null;
    } else {
      server = statRows(statParts(res.data || []));
      statSeen = {}; statUser = user.id;
      server.forEach(function (r) { statSeen[statKey(r)] = r.value; });
    }
    return statParts(server);
  }
  // Everything this device holds, for the push at the end of a fetch.
  function localStats() {
    var c = getCache(), kk = window.RaumeStudy.knownKanji, pr = window.RaumeStudy.flashcards.puzzleRuns, qz = window.RaumeStudy.flashcards.quiz;
    return { journey: c.journey, known: kk ? kk.getAll() : null, runs: pr ? pr.all() : null, quiz: qz ? qz.all() : null };
  }
  // Sends only what the account lacks (or holds older), one at a time.
  function pushStats(part) {
    statChain = statChain.then(async function () {
      var client = getClient(), user = currentUser();
      if (isGuestMode() || !client || !user || !statSeen || statUser !== user.id) return;
      var rows = statsAhead(statSeen, statRows(part));
      if (!rows.length) return;
      await withTimeout(writeStats(client, user.id, rows), "stats sync");
      if (statUser === user.id) rows.forEach(function (r) { statSeen[statKey(r)] = r.value; });
    }).catch(function (e) {
      console.warn("Flashcards: could not sync stats; the next refresh sends them", e);
    });
    return statChain;
  }
  function saveJourneyRemote(journey) { return pushStats({ journey: journey || {} }); }
  function saveKnownKanjiRemote(obj) { return pushStats({ known: obj || {} }); }
  function savePuzzleRunsRemote(arr) { return pushStats({ runs: arr || [] }); }
  function saveQuizRemote(arr) { return pushStats({ quiz: arr || [] }); }
  // Pause is retired: a word or table paused before then comes back into
  // review once, its FSRS state and history untouched. Overdue reviews
  // among them are spread over the next days, 20 a day, so they never land
  // as one pile. Signed in, only once the account's cards are loaded, and
  // the account first -- a failed write leaves it all for the next load.
  var REJOIN_PER_DAY = 20;
  var rejoining = false;
  async function rejoinPaused() {
    var c = getCache();
    if (c.pauseRetired || rejoining) return 0;
    var paused = {}, index = getVocabIndex();
    (c.pausedTables || []).forEach(function (t) { paused[t] = true; });
    var back = Object.keys(c.cards).map(function (id) { return c.cards[id]; }).filter(function (card) {
      var entry = index[card.vocabId];
      return !card.active || (entry && paused[String(entry.tableId)]);
    });
    var now = Date.now(), dayMs = 86400000, today = new Date();
    today.setHours(0, 0, 0, 0);
    var due = {};
    back.filter(function (card) { return card.state !== 0 && new Date(card.due).getTime() <= now; })
      .sort(function (a, b) { return new Date(a.due) - new Date(b.due); })
      .forEach(function (card, i) {
        var day = Math.floor(i / REJOIN_PER_DAY);
        if (day) due[card.id] = new Date(today.getTime() + day * dayMs + 9 * 3600000).toISOString();
      });
    rejoining = true;
    try {
      if (!isGuestMode() && back.length) {
        var client = getClient(), user = currentUser();
        if (!client || !user) return 0;
        var rows = back.map(function (card) {
          var row = { user_id: user.id, vocab_id: card.vocabId, direction: card.direction, active: true };
          if (due[card.id]) row.due = due[card.id];
          return row;
        });
        // Rows with and without a new due date go up apart: an upsert
        // payload shares one set of columns.
        var moved = rows.filter(function (r) { return r.due; }), kept = rows.filter(function (r) { return !r.due; });
        for (var i = 0; i < moved.length; i += 500) {
          var mres = await client.from("flashcards").upsert(moved.slice(i, i + 500), { onConflict: "user_id,vocab_id,direction" });
          if (mres.error) throw mres.error;
        }
        for (var j = 0; j < kept.length; j += 500) {
          var kres = await client.from("flashcards").upsert(kept.slice(j, j + 500), { onConflict: "user_id,vocab_id,direction" });
          if (kres.error) throw kres.error;
        }
      }
      if (getCache() !== c) return 0;
      back.forEach(function (card) {
        card.active = true;
        if (due[card.id]) card.due = due[card.id];
      });
      var hadTables = (c.pausedTables || []).length > 0;
      c.pausedTables = [];
      c.pauseRetired = true;
      saveCache();
      if (hadTables && !isGuestMode()) pushSettings({ paused_tables: [] });
      return back.length;
    } catch (e) {
      console.warn("Flashcards: paused words couldn't rejoin review yet, the next load retries", e);
      return 0;
    } finally {
      rejoining = false;
    }
  }

  // -----------------------------------------------------------------------
  // Guest-mode store -- the exact same operations as above, but entirely
  // local: no network, no account, nothing to set up. The cache itself
  // *is* the record here (see the store's cacheKey() picking a separate
  // localStorage key for guest mode) rather than a disposable read-through
  // copy of something else authoritative.
  // -----------------------------------------------------------------------
  function newLocalCard(vocabId, direction) {
    var id = uuid();
    return {
      id: id, vocabId: vocabId, direction: direction, active: true,
      state: 0, due: new Date().toISOString(), stability: 0, difficulty: 0,
      scheduled_days: 0, reps: 0, lapses: 0, learning_steps: 0, last_review: null
    };
  }
  function findLocalCard(c, vocabId, direction) {
    return Object.keys(c.cards).map(function (id) { return c.cards[id]; })
      .find(function (card) { return card.vocabId === vocabId && card.direction === direction; });
  }
  function addVocabsLocal(vocabIds) {
    var c = getCache();
    var index = getVocabIndex();
    vocabIds.forEach(function (vocabId) {
      var entry = index[vocabId];
      if (!entry) return;
      directionsForEntry(entry).forEach(function (d) {
        var existing = findLocalCard(c, vocabId, d);
        if (existing) existing.active = true; // restore -- FSRS state/history untouched
        else { var card = newLocalCard(vocabId, d); c.cards[card.id] = card; }
      });
    });
    saveCache();
  }
  // Written cards (kana, kanji) for every word in study that can be written
  // that way but has none yet -- words added before the direction existed.
  // Only for a direction switched on, so a deck that never writes never gets
  // them. Re-run safely any time (after switching one on, after each sign-in
  // fetch): a word that already has one is left alone.
  async function ensureWritingCards() {
    var c = getCache();
    var dirs = ["en-wr", "en-wk", "en-sb", "jk-ro", "kc-ro", "au-en", "au-ro"].filter(function (d) { return c.settings.enabled_directions[d] === true; });
    if (!dirs.length) return;
    // A listening card needs to know which words have a recording.
    if (dirs.some(store.isListenDirection)) await window.RaumeStudy.shared.speech.audioReady();
    var index = getVocabIndex(), has = {}, inStudy = {};
    Object.keys(c.cards).forEach(function (id) {
      var card = c.cards[id];
      if (store.isOptInDirection(card.direction)) has[card.vocabId + "|" + card.direction] = true;
      else if (card.active) inStudy[card.vocabId] = true;
    });
    var missing = [];
    Object.keys(inStudy).forEach(function (v) {
      dirs.forEach(function (d) {
        if (!has[v + "|" + d] && index[v] && vidx.directionsForEntry(index[v]).indexOf(d) !== -1) missing.push({ vocabId: v, direction: d });
      });
    });
    if (!missing.length) return;
    if (isGuestMode()) {
      missing.forEach(function (m) { var card = newLocalCard(m.vocabId, m.direction); c.cards[card.id] = card; });
      saveCache();
      return;
    }
    var client = getClient(), user = currentUser();
    if (!client || !user) return;
    var res = await client.from("flashcards").upsert(missing.map(function (m) {
      return { user_id: user.id, vocab_id: m.vocabId, direction: m.direction, active: true };
    }), { onConflict: "user_id,vocab_id,direction" }).select();
    if (res.error) {
      // 23514: the direction check from before writing existed.
      throw new Error(res.error.code === "23514"
        ? "writing cards need the latest supabase/schema.sql run on your Supabase project."
        : (res.error.message || "check your connection and try again."));
    }
    noteNewCards(res.data);
    if (getCache() !== c) return;
    (res.data || []).forEach(function (row) { c.cards[row.id] = cardFromRow(row); });
    saveCache();
  }
  // A first-time guest starts with one small table already added, so the
  // Dashboard, a study session and Puzzles all have something to show.
  // Only into a deck that has never held a card -- cards are never deleted,
  // so anyone who has used guest mode before is left exactly as they were.
  var STARTER_TABLE_ID = 3; // Fruits
  function seedGuestStarter() {
    if (Object.keys(getCache().cards).length) return false;
    var table = (window.RaumeStudy.data.vocabularyTables || []).find(function (t) { return t.id === STARTER_TABLE_ID; });
    if (!table) return false;
    addVocabsLocal(table.rows.map(function (row) { return row.id; }));
    return true;
  }

  // -----------------------------------------------------------------------
  // Mode-aware entry points -- everything outside this module (UI, review
  // flow, queue/stats) calls only these, never the *Remote/*Local functions
  // directly, so it doesn't need to know or care which mode is active.
  // -----------------------------------------------------------------------
  async function addVocabs(vocabIds) { return isGuestMode() ? addVocabsLocal(vocabIds) : addVocabsRemote(vocabIds); }
  async function saveFsrsSettings(patch) {
    Object.assign(getCache().settings, patch);
    saveCache();
    if (!isGuestMode()) await pushSettings(patch);
  }
  async function saveQueueSettings(patch) { return saveFsrsSettings(patch); }
  // Separate from saveFsrsSettings because the shapes differ: the cache
  // keeps enabled directions as one nested object (for easy `enabled[dir]`
  // lookups in buildQueue/computeStats), but Supabase stores them as 4 flat
  // boolean columns -- same pattern (mutate cache, persist locally always,
  // push remotely when signed in), just with that one translation. Switching
  // writing on also gives the words already in study their writing cards.
  async function saveDirectionSettings(enabledMap) {
    getCache().settings.enabled_directions = enabledMap;
    saveCache();
    if (!isGuestMode()) {
      await pushSettings({
        enabled_jp_en: enabledMap["jp-en"], enabled_jp_ro: enabledMap["jp-ro"],
        enabled_ro_en: enabledMap["ro-en"], enabled_en_ro: enabledMap["en-ro"],
        enabled_en_wr: enabledMap["en-wr"] === true, enabled_en_wk: enabledMap["en-wk"] === true,
        enabled_en_sb: enabledMap["en-sb"] === true, enabled_jk_ro: enabledMap["jk-ro"] === true, enabled_kc_ro: enabledMap["kc-ro"] === true,
        enabled_au_en: enabledMap["au-en"] === true, enabled_au_ro: enabledMap["au-ro"] === true,
        enabled_jp_vf: enabledMap["jp-vf"] === true, enabled_jp_vn: enabledMap["jp-vn"] === true,
        enabled_pi_ro: enabledMap["pi-ro"] === true
      });
    }
    await ensureWritingCards();
  }
  // Guest mode has nothing to fetch -- its cache already is the record.
  async function refreshData() { if (!isGuestMode()) await fetchAllFromServer(); }

  // -----------------------------------------------------------------------
  // Daily study streak -- a motivational counter, not an FSRS concept.
  // Computed locally (so it still counts an offline review) and sent through
  // the settings queue, so a day studied offline still reaches the account.
  // -----------------------------------------------------------------------
  function recordStudyActivity(now) {
    var s = getCache().settings;
    var today = localDateStr(now);
    var since = s.last_study_date ? dayNumber(today) - dayNumber(s.last_study_date) : NaN;
    // Already counted today -- or "tomorrow", after flying west (or on a
    // device in a later time zone): the same run, not a new one.
    if (since === 0 || since === -1) return;
    s.current_streak = since === 1 ? s.current_streak + 1 : 1;
    s.longest_streak = Math.max(s.longest_streak, s.current_streak);
    s.last_study_date = today;
    saveCache();
    pushSettings({ current_streak: s.current_streak, longest_streak: s.longest_streak, last_study_date: s.last_study_date });
  }

  // Returns true when the log is (now or already) on the server, false when the
  // card it points at no longer exists there -- an orphan review that can never
  // sync, so the caller drops it rather than wedging the whole outbox on it.
  // A review row carries answer_ms, the time to a right answer (null for
  // a miss or a card left in the background). An account that hasn't run
  // the latest schema.sql yet has no such column: the review still goes up,
  // without its time, rather than waiting forever.
  var answerMsMissing = false;
  async function insertReviewLog(table, row, answerMs) {
    var client = getClient();
    if (answerMs != null && !answerMsMissing) {
      var res = await client.from(table).insert(Object.assign({ answer_ms: Math.round(answerMs) }, row));
      if (!res.error || !MISSING_COLUMN[res.error.code]) return res;
      answerMsMissing = true;
      console.warn("Flashcards: run supabase/schema.sql to sync answer times");
    }
    return client.from(table).insert(row);
  }
  async function pushReviewLogRemote(entry) {
    var user = currentUser();
    var res = await insertReviewLog("review_logs", {
      user_id: user.id, card_id: entry.cardId, client_review_id: entry.clientReviewId,
      rating: entry.logFields.rating, state: entry.logFields.state, due: entry.logFields.due,
      stability: entry.logFields.stability, difficulty: entry.logFields.difficulty,
      scheduled_days: entry.logFields.scheduled_days, learning_steps: entry.logFields.learning_steps,
      reviewed_at: entry.logFields.review
    }, entry.answerMs);
    if (!res.error || res.error.code === "23505") return true;  // ok, or already synced
    if (res.error.code === "23503") return false;               // FK: the card is gone from the server
    throw res.error;
  }
  async function applyCardUpdateGuarded(cardId, resultCard, baseReps) {
    var client = getClient();
    var payload = fsrsRowFields(resultCard);
    payload.updated_at = new Date().toISOString();
    var res = await client.from("flashcards").update(payload).eq("id", cardId).eq("reps", baseReps).select();
    if (res.error) throw res.error;
    return res.data && res.data.length > 0;
  }
  // Twins (scheduling mirrorTwins / lineUpTwins) copied a schedule onto
  // these cards: send it to the account. Best effort, no outbox: the copy
  // is derived from the reviewed card, which syncs as any review does, so a
  // push that fails (offline) or is refused (another device moved the twin;
  // guarded on its reps, which a copy never changes) is made again by the
  // next line-up after a load.
  async function pushTwinCards(cards) {
    var client = getClient();
    if (isGuestMode() || !configured() || !currentUser() || !client) return;
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i], payload = fsrsRowFields(card);
      delete payload.reps;
      payload.updated_at = new Date().toISOString();
      try {
        var res = await client.from("flashcards").update(payload).eq("id", card.id).eq("reps", card.reps);
        if (res.error) throw res.error;
      } catch (e) {
        console.warn("Flashcards: a shared word's other copy didn't sync, the next load retries", e);
        return;
      }
    }
  }
  // Fit to my reviews (scheduling fitFirstStabilities), refitted by itself
  // once a day per device from my whole review history: the account's
  // review_logs plus the outbox signed in, the cache's reviewLogs as a guest
  // (entries from before they carried a card id are left out). The fit is a
  // synced setting, so every device schedules with the same one; it's
  // written only when it changes. Kept up to date while switched off too, so
  // switching it back on needs no wait.
  //
  // The same read of the history works out which cards have a proven recall
  // (scheduling provenFromLogs): whenever a card was reviewed somewhere else
  // since the last read -- the reviews added up no longer match. Signed in it's the whole history, so it replaces
  // the last result; a failed read changes nothing. A guest's history keeps
  // only the last 1,000 reviews, so a proof is kept until an Again ends it.
  var fitDay = null;
  // Every card's reviews added up: a review on any device raises it, and
  // nothing else changes it (twins share a schedule, never a count).
  function repsSum(c) {
    return Object.keys(c.cards).reduce(function (n, id) { return n + (c.cards[id].reps || 0); }, 0);
  }
  function provenStale(c) {
    var p = c.proven;
    return !p || !p.at || p.reps !== repsSum(c);
  }
  var proofTried = 0;   // a failed read is tried again after five minutes, not on every redraw
  async function refitFirstStabilities() {
    var today = localDateStr(new Date()), c = getCache(), fitDue = fitDay !== today;
    var proofDue = provenStale(c) && Date.now() - proofTried > 300000;
    if (!fitDue && !proofDue) return;
    if (proofDue) proofTried = Date.now();
    if (fitDue) fitDay = today;
    var logs, readAt = Date.now();
    if (isGuestMode()) {
      logs = (c.reviewLogs || []).filter(function (r) { return r.cardId && typeof r.state === "number"; })
        .map(function (r) { return { card: r.cardId, rating: r.rating, state: r.state, ts: r.ts }; });
    } else {
      var user = currentUser(), client = getClient();
      if (!configured() || !user) { fitDay = null; return; }
      var res = await fetchAllRows(function () { return client.from("review_logs").select("card_id, rating, state, reviewed_at, client_review_id").eq("user_id", user.id); });
      if (res.error) { fitDay = null; return; }
      var synced = {};
      logs = res.data.map(function (r) {
        if (r.client_review_id) synced[r.client_review_id] = true;
        return { card: r.card_id, rating: r.rating, state: r.state, ts: Date.parse(r.reviewed_at) };
      });
      (c.logsOutbox || []).forEach(function (e) {
        if (!synced[e.clientReviewId]) logs.push({ card: e.cardId, rating: e.logFields.rating, state: e.logFields.state, ts: Date.parse(e.logFields.review) });
      });
    }
    if (getCache() !== c) return; // signed in or out meanwhile
    if (proofDue) {
      var found = sched.provenFromLogs(logs), p = c.proven, ids = isGuestMode() ? Object.assign({}, p.ids) : {};
      Object.keys(found).forEach(function (id) { if (found[id]) ids[id] = true; else delete ids[id]; });
      // A review made here while the history was being read stays as it is;
      // one from before is in the history already.
      var during = {};
      Object.keys(p.live).forEach(function (id) {
        if (p.live[id] < readAt) return;
        during[id] = p.live[id];
        if (p.ids[id]) ids[id] = true; else delete ids[id];
      });
      c.proven = { at: readAt, reps: repsSum(c), ids: ids, live: during };
      proofTried = 0;   // the five-minute wait is only for a failed read
      saveCache();
    }
    if (fitDue) {
      var fit = sched.fitFirstStabilities(logs);
      if (JSON.stringify(fit) !== JSON.stringify(c.settings.fsrs_own_s0 || null)) await saveFsrsSettings({ fsrs_own_s0: fit });
    }
    return proofDue; // the words' states may have moved: redraw them
  }
  // Line twins up (see scheduling lineUpTwins), saving and pushing what
  // changed. Signed in, only once the account's cards are loaded: lining up
  // a stale copy would push stale twins.
  function lineUpTwins() {
    var c = getCache(), first = !c.twinsLinedUp;
    var changed = sched.lineUpTwins();
    if (changed.length || first) saveCache();
    if (changed.length) pushTwinCards(changed);
    return changed.length;
  }
  // A refused update isn't always another device: a request that timed out
  // on our side can still have landed, and replaying it would count one
  // review twice. The server's card is this very review when it is one rep
  // past the base and carries this review's own timestamp.
  function reviewLanded(server, baseReps, resultCard) {
    if (!server || server.reps !== baseReps + 1 || !server.last_review || !resultCard.last_review) return false;
    return new Date(server.last_review).getTime() === new Date(resultCard.last_review).getTime();
  }
  async function fetchCardById(cardId) {
    var client = getClient();
    var res = await client.from("flashcards").select("*").eq("id", cardId).maybeSingle();
    if (res.error) throw res.error;
    return res.data;
  }

  // -----------------------------------------------------------------------
  // Outbox / sync -- offline reviews computed locally, queued, then synced.
  // -----------------------------------------------------------------------
  var syncing = false, syncStartedAt = 0;

  // A connection in a half-open state can leave a fetch hanging forever -- and
  // with it `syncing` stuck true, so nothing (not even the manual "Sync now")
  // could retry. Cap every sync request; a timeout is caught like any other
  // error, so the loop stops and the `syncing` flag is released for next time.
  var SYNC_REQUEST_TIMEOUT_MS = 20000;
  var SYNC_STUCK_MS = 60000; // a run older than this is presumed wedged; ignore its flag
  function withTimeout(promise, label, ms) {
    return new Promise(function (resolve, reject) {
      var settled = false;
      var timer = setTimeout(function () {
        if (!settled) { settled = true; reject(new Error((label || "request") + " timed out")); }
      }, ms || SYNC_REQUEST_TIMEOUT_MS);
      promise.then(
        function (v) { if (!settled) { settled = true; clearTimeout(timer); resolve(v); } },
        function (e) { if (!settled) { settled = true; clearTimeout(timer); reject(e); } }
      );
    });
  }

  // A tiny observable for the UI's offline / pending-sync chip: current
  // connectivity plus how many reviews are still queued locally. Guest mode
  // has nothing to sync, so its pending count is always 0 (an offline hint
  // is still meaningful there). Fired on connectivity changes and every time
  // the outbox depth moves.
  var syncStateListeners = [];
  // Set when a sync attempt breaks with entries still queued (network error, or
  // an entry whose card isn't on the server yet); cleared once both outboxes
  // drain. Drives the chip's "couldn't sync" state + its manual retry button.
  var syncErrored = false;
  function onSyncStateChange(fn) { syncStateListeners.push(fn); }
  // The Journal and the notes keep their own queues (loaded after this file).
  function writtenPending(name) { var m = window.RaumeStudy[name]; return m && m.pending ? m.pending() : 0; }
  // A review whose Undo is still on screen (dashboard.js rate) waits in the
  // outbox until then: nothing to sync yet, so it isn't counted.
  var heldTimer = null;
  function heldReview(e) { return e.holdUntil > Date.now(); }
  function queuedReviews() { return (getCache().logsOutbox || []).filter(function (e) { return !heldReview(e); }); }
  function totalPending() {
    return isGuestMode() ? 0 : (writtenPending("journal") + writtenPending("notes") + queuedReviews().length + kanaPendingCount() + cvOutboxPending() + (tcDirty() ? 1 : 0) + (weDirty() ? 1 : 0) + (hasPendingSettings() ? 1 : 0) + (prefsDirty() ? 1 : 0));
  }
  function getSyncState() {
    var online = typeof navigator === "undefined" || navigator.onLine !== false;
    var pending = totalPending();
    var busy = syncing || kanaSyncing || cvSyncing;
    return {
      online: online, pending: pending, syncing: busy,
      // The login died under the app (checkSessionSoon): only signing in
      // again can send anything.
      signedOut: !!authState.sessionLost && !isGuestMode(),
      // Queued changes, online, not mid-attempt, and the last try failed --
      // offer a manual retry rather than waiting on the next trigger.
      stalled: pending > 0 && online && !busy && syncErrored
    };
  }
  // Itemised version of getSyncState()'s pending count, for a "what hasn't
  // synced yet" detail list. Returns raw ids/payloads only -- resolving them
  // to word text is the caller's job (bootstrap.js), since that needs
  // vocabIndex / kanaData, which this module doesn't otherwise depend on.
  function pendingItems() {
    if (isGuestMode()) return [];
    var cache = getCache();
    var out = [];
    queuedReviews().forEach(function (e) {
      var card = cache.cards[e.cardId];
      out.push({ kind: "review", vocabId: card && card.vocabId, direction: card && card.direction });
    });
    (store.getKanaCache().logsOutbox || []).forEach(function (e) {
      out.push({ kind: "kana", kanaId: e.kanaId, direction: e.direction });
    });
    myCvOutbox().forEach(function (e) {
      out.push({ kind: "cv", op: e.op, payload: e.payload });
    });
    if (tcDirty()) out.push({ kind: "table" });
    if (weDirty()) out.push({ kind: "words" });
    if (hasPendingSettings()) out.push({ kind: "settings", keys: Object.keys(cache.pendingSettings) });
    if (prefsDirty()) out.push({ kind: "prefs" });
    ["journal", "notes"].forEach(function (k) { var n = writtenPending(k); if (n) out.push({ kind: k, count: n }); });
    return out;
  }
  // Kick every outbox now -- the chip's "Sync now" button, for a queue that
  // stopped draining on its own.
  // Resolves once every try is over.
  function syncNow() {
    syncErrored = false;
    notifySyncStateChange();
    syncTableCustomIfDirty();
    syncWordEditsIfDirty();
    syncPrefsIfChanged();
    var all = [syncOutbox(), syncKanaOutbox(), syncCvOutbox(), syncSettings(), tcPushChain, wePushChain, prefsChain];
    ["journal", "notes"].forEach(function (k) { var m = window.RaumeStudy[k]; if (m && m.sync) all.push(m.sync()); });
    return Promise.all(all.map(function (p) { return Promise.resolve(p).catch(function () {}); }));
  }
  function notifySyncStateChange() {
    var st = getSyncState();
    syncStateListeners.forEach(function (fn) { try { fn(st); } catch (e) {} });
  }
  async function syncOutbox() {
    if ((syncing && Date.now() - syncStartedAt < SYNC_STUCK_MS) || !configured() || !currentUser()) return;
    syncing = true;
    syncStartedAt = Date.now();
    try {
      var c = getCache();
      while (c.logsOutbox.length) {
        var entry = c.logsOutbox[0];
        var outcome;
        // Still undoable, in this window or another: never sent before its
        // Undo has gone, so taking it back needs nothing from the account.
        // Its own window syncs it then; this is the fallback.
        if (heldReview(entry)) { clearTimeout(heldTimer); heldTimer = setTimeout(syncOutbox, entry.holdUntil - Date.now() + 50); break; }
        try {
          outcome = await withTimeout(syncOne(entry), "review sync");
        } catch (e) {
          // network/other error -- stop, leave the entry queued, flag it so the
          // chip offers a manual retry instead of just sitting on "Syncing…".
          syncErrored = true;
          console.warn("Flashcards: review sync failed, will retry", e);
          break;
        }
        if (outcome === "retry") break;
        store.dropQueued(c, entry);
        if (outcome === "done") noteLanded("cards", entry.cardId);
        saveCache();
        notifySyncStateChange();
      }
    } finally {
      syncing = false;
      if (totalPending() === 0) syncErrored = false;
      notifySyncStateChange();
    }
  }
  async function syncOne(entry) {
    var logged = await pushReviewLogRemote(entry);
    if (!logged) { // orphan review -- the card no longer exists on the server; drop it rather than wedge the queue
      console.warn("Flashcards: dropping a queued review whose card is gone from the server", entry.cardId);
      return "deleted";
    }
    var ok = await applyCardUpdateGuarded(entry.cardId, entry.resultCard, entry.baseCard.reps);
    if (ok) return "done";
    // Conflict: another device moved this card first. Recompute the rating
    // deterministically from the server's current state instead of
    // overwriting it -- the review log above already recorded what the user
    // saw at the time; this only reconciles the card's live pointer.
    var server = await fetchCardById(entry.cardId);
    if (!server) return "deleted";
    if (reviewLanded(server, entry.baseCard.reps, entry.resultCard)) return "done";
    var c = getCache();
    // Another device reviewed it after this one: replayed on top, this
    // older answer would read as a second review the same day and stretch
    // the interval twice. Its log is kept; the card stays as the newer
    // review left it.
    if (server.last_review && new Date(server.last_review) >= new Date(entry.logFields.review)) {
      if (c.cards[entry.cardId]) Object.assign(c.cards[entry.cardId], fsrsRowFields(server));
      return "done";
    }
    var scheduler = sched.wordScheduler(c.settings);
    var replayed = applyRating(scheduler, fsrsRowFields(server), new Date(entry.logFields.review), RATING_NAMES[entry.logFields.rating - 1]);
    var ok2 = await applyCardUpdateGuarded(entry.cardId, replayed.card, server.reps);
    if (!ok2) return "retry";
    entry.resultCard = replayed.card;
    // The local card still holds this device's own result -- match it to
    // what actually landed.
    if (c.cards[entry.cardId]) Object.assign(c.cards[entry.cardId], replayed.card);
    return "done";
  }
  // -----------------------------------------------------------------------
  // Custom vocabulary + table customisations: the account writes above
  // (customVocabAddRows etc., saveTableCustomRemote) used to be fire-and-
  // forget -- a failed push (offline, or any other error) just left a
  // console.warn and nothing else, so a rename or a word added while offline
  // could quietly never reach the account. These give the same retried,
  // visible treatment the review outbox above already has: a change is
  // queued (or flagged) before it is sent, folds into getSyncState()'s
  // pending count -- so the existing sync chip covers it too -- and is
  // retried on reconnect or "Sync now", surviving a reload since the
  // queue/flag is persisted, not just held in memory.
  var CV_OUTBOX_KEY = "raume-custom-vocab-outbox-v1";
  var cvUnsaved = null; // the queue, while the device refuses to store it
  function loadCvOutbox() {
    if (cvUnsaved) return cvUnsaved.slice();
    try {
      var arr = JSON.parse(window.localStorage.getItem(CV_OUTBOX_KEY) || "[]");
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  function saveCvOutbox(arr) {
    cvUnsaved = window.RaumeStudy.shared.keep(CV_OUTBOX_KEY, JSON.stringify(arr)) ? null : arr;
  }
  // Each op carries the account it belongs to, so one signed out before it
  // synced waits for that account -- never replayed into whoever signs in
  // next. (Ops queued before this had no owner; they go to the current one.)
  function queueCvOp(op, payload) {
    var q = loadCvOutbox(), user = currentUser();
    q.push({ id: uuid(), op: op, payload: payload, userId: user ? user.id : null });
    saveCvOutbox(q);
    notifySyncStateChange();
  }
  // The queue as it is now, not as it was before the send: more may have
  // joined it meanwhile. (Ops queued before this had no id.)
  function dropCvOp(entry) {
    var text = JSON.stringify(entry);
    saveCvOutbox(loadCvOutbox().filter(function (e) { return entry.id ? e.id !== entry.id : JSON.stringify(e) !== text; }));
  }
  function isMine(entry) {
    var user = currentUser();
    return !!user && (!entry.userId || entry.userId === user.id);
  }
  function myCvOutbox() { return loadCvOutbox().filter(isMine); }
  // What the account's rows may not show yet (queued, or landed since they
  // began to be read): the ids this device added and
  // the ids it deleted. customVocab.applyRemote keeps the first and leaves
  // the second out; anything else the account lacks was deleted elsewhere.
  function cvPendingIds(since) {
    var out = { added: {}, deleted: {} };
    var late = landedSince("own", since).map(function (key) { return landed.own[key].value; });
    late.concat(myCvOutbox()).forEach(function (e) {
      var p = e.payload;
      if (e.op === "addRows") (p || []).forEach(function (r) { if (r && r.id) out.added[r.id] = true; });
      else if (e.op === "addTable" && p) out.added[p.id] = true;
      else if (e.op === "deleteRows") (p || []).forEach(function (id) { out.deleted[id] = true; });
      else if (e.op === "deleteTable" && p) {
        out.deleted[p.id] = true;
        (p.rowIds || []).forEach(function (id) { out.deleted[id] = true; });
      }
    });
    return out;
  }
  function cvOutboxPending() { return isGuestMode() ? 0 : myCvOutbox().length; }
  // Every queued op replays through the exact same function a live edit
  // calls (customVocabAddRows etc. above), so a retried change can't drift
  // from what a same-session one does.
  async function runCvOp(entry) {
    if (entry.op === "addRows") await customVocabAddRows(entry.payload);
    else if (entry.op === "deleteRows") await customVocabDeleteRows(entry.payload);
    else if (entry.op === "addTable") await customVocabAddTable(entry.payload);
    else if (entry.op === "deleteTable") await customVocabDeleteTable(entry.payload.id, entry.payload.rowIds);
    noteLanded("own", landed.n, entry); // each under its own number
  }
  var cvSyncing = false;
  async function syncCvOutbox() {
    if (cvSyncing || !configured() || !currentUser()) return;
    cvSyncing = true;
    try {
      var entry;
      while ((entry = myCvOutbox()[0])) {
        try {
          await withTimeout(runCvOp(entry), "custom vocab sync");
        } catch (e) {
          syncErrored = true;
          console.warn("Flashcards: custom vocab sync failed, will retry", e);
          break;
        }
        dropCvOp(entry);
        notifySyncStateChange();
      }
    } finally {
      cvSyncing = false;
      if (totalPending() === 0) syncErrored = false;
      notifySyncStateChange();
    }
  }
  // What js/flashcards/bootstrap.js's customVocab.setRemote() ops actually
  // call: into the stored queue first, as a review does, then sent at once.
  // A send cut short -- raume closed, the signal gone -- is still there at
  // the next launch. One queue in order: an Undo puts a deleted word back
  // under its old id, so its delete must never land after the re-add.
  function sendCvOp(op, payload) { queueCvOp(op, payload); return syncCvOutbox(); }
  function customVocabAddRowsQueued(rows) { return sendCvOp("addRows", rows); }
  function customVocabDeleteRowsQueued(ids) { return sendCvOp("deleteRows", ids); }
  function customVocabAddTableQueued(t) { return sendCvOp("addTable", t); }
  function customVocabDeleteTableQueued(id, rowIds) { return sendCvOp("deleteTable", { id: id, rowIds: rowIds }); }

  // Table customisations push the whole current object every time (last-
  // edit-wins, idempotent), so there's no op log to replay -- just a dirty
  // flag that clears on a successful push and is set again on failure.
  // Persisted so "this hasn't synced yet" survives a reload, not only an
  // in-page retry.
  var TC_DIRTY_KEY = "raume-table-custom-dirty-v1";
  // "1" was written before records carried the time they changed.
  function tcFlag() {
    try { return window.localStorage.getItem(TC_DIRTY_KEY); } catch (e) { return null; }
  }
  function tcDirty() { return !!tcFlag(); }
  function setTcDirty(v) {
    try {
      if (v) window.localStorage.setItem(TC_DIRTY_KEY, "2");
      else window.localStorage.removeItem(TC_DIRTY_KEY);
    } catch (e) {}
  }
  // Pushes run one at a time and each sends the state as it is *when it goes
  // out*, not when it was queued: two quick edits (an icon, then a colour)
  // used to race as two whole-object writes, and if the older one landed
  // last the account kept a value this device had already cleared -- which
  // then came back on the next sign-in, since the account wins per table.
  // A push already waiting to go covers any edit made meanwhile.
  var tcPushChain = Promise.resolve(), tcPushWaiting = false;
  function saveTableCustomRemoteQueued() {
    if (!tcDirty()) setTcDirty(true);
    if (tcPushWaiting || !currentUser()) return tcPushChain; // (at launch it goes once the login answers)
    tcPushWaiting = true;
    tcPushChain = tcPushChain.then(async function () {
      tcPushWaiting = false;
      try {
        await withTimeout(saveTableCustomRemote(), "table customisation sync");
        if (!tcPushWaiting) setTcDirty(false); // else changed again meanwhile
      } catch (e) {
        console.warn("Flashcards: could not sync a table customisation, will retry", e);
      }
      notifySyncStateChange();
    });
    return tcPushChain;
  }
  function syncTableCustomIfDirty() {
    if (!tcDirty() || !configured() || !currentUser()) return;
    saveTableCustomRemoteQueued();
  }

  // Edits to built-in words (js/vocab/word-edits.js) go the same way: the
  // whole object each time, one push at a time, a persisted dirty flag on
  // failure. Each word carries its own timestamp, so the account merges per
  // word and a retry can never undo a newer edit from another device.
  var WE_DIRTY_KEY = "raume-word-edits-dirty-v1";
  function weDirty() {
    try { return window.localStorage.getItem(WE_DIRTY_KEY) === "1"; } catch (e) { return false; }
  }
  function setWeDirty(v) {
    try {
      if (v) window.localStorage.setItem(WE_DIRTY_KEY, "1");
      else window.localStorage.removeItem(WE_DIRTY_KEY);
    } catch (e) {}
  }
  var wePushChain = Promise.resolve(), wePushWaiting = false;
  function saveWordEditsRemoteQueued() {
    if (!weDirty()) setWeDirty(true);
    if (wePushWaiting) return wePushChain;
    wePushWaiting = true;
    wePushChain = wePushChain.then(async function () {
      wePushWaiting = false;
      var we = window.RaumeStudy.wordEdits;
      try {
        if (!getClient() || !currentUser()) throw new Error("not signed in");
        await withTimeout(saveFsrsSettingsRemote({ word_edits: we ? we.getAll() : {} }), "word edit sync");
        if (!wePushWaiting) setWeDirty(false); // else changed again meanwhile
      } catch (e) {
        console.warn("Flashcards: could not sync a word edit, will retry", e);
        setWeDirty(true);
      }
      notifySyncStateChange();
    });
    return wePushChain;
  }
  function syncWordEditsIfDirty() {
    if (!weDirty() || !configured() || !currentUser()) return;
    saveWordEditsRemoteQueued();
  }

  window.addEventListener("online", function () {
    notifySyncStateChange(); syncOutbox(); syncKanaOutbox(); syncCvOutbox(); syncTableCustomIfDirty(); syncWordEditsIfDirty(); syncSettings(); syncPrefsIfChanged();
  });
  window.addEventListener("offline", function () { notifySyncStateChange(); });
  // Back on screen with something still queued: the home-screen app can sit
  // in the background for days, and a queue that stopped on a weak signal
  // (the phone never went offline) gets no "online" event to restart it.
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && navigator.onLine !== false && !isGuestMode() && configured() && currentUser() && totalPending() > 0) syncNow();
  });

  // -----------------------------------------------------------------------
  // Kana trainer sync -- the Kana tab's parallel of everything above, one
  // step simpler: a card is born on its first review (no "add" step) and
  // there's no streak. Guest mode does nothing here; signed in, kana_cards
  // is authoritative and the local kana cache is a read-through copy plus an
  // offline review outbox, exactly like the vocab cache. The FSRS knobs are
  // per-user (Settings tab), stored in the cache's `fsrs` blob and synced
  // through the `kana_fsrs` column -- independent of the vocab cards' knobs.
  // -----------------------------------------------------------------------
  function kanaFsrs() { return store.getKanaCache().fsrs || store.defaultKanaFsrs(); }

  function kanaRowToLocal(row) {
    return {
      id: row.id, active: row.active, state: row.state, due: row.due,
      stability: row.stability, difficulty: row.difficulty, scheduled_days: row.scheduled_days,
      reps: row.reps, lapses: row.lapses, learning_steps: row.learning_steps, last_review: row.last_review,
      // When the account first had it: a pair card met today on another
      // device counts against today's new pairs (kana.js pairsMetToday).
      created_at: row.created_at
    };
  }
  async function fetchKanaFromServer() {
    if (isGuestMode() || !currentUser()) return;
    var client = getClient(), user = currentUser(), since = landed.n;
    var cardsRes = await fetchAllRows(function () { return client.from("kana_cards").select("*").eq("user_id", user.id); });
    if (cardsRes.error) throw cardsRes.error;
    var setRes = await client.from("flashcard_settings").select("kana_prefs, kana_fsrs").eq("user_id", user.id).maybeSingle();
    if (setRes.error) throw setRes.error;

    // First sign-in with nothing on the server yet -- seed it from whatever
    // this device's guest cache holds, so on-device progress isn't stranded.
    // Never overwrites an account that already has kana rows (from another
    // device): the seed upsert ignores conflicts.
    if (!cardsRes.data.length) {
      var seeded = await seedKanaFromGuest(user);
      if (seeded) cardsRes = { data: seeded };
    }

    var kc = store.getKanaCache(), mine = kc.cards;
    kc.cards = {};
    cardsRes.data.forEach(function (row) { kc.cards[row.kana_id + "|" + row.direction] = kanaRowToLocal(row); });
    keepLanded("kana", since, kc.cards, mine); // as fetchAllFromServer
    // Queued offline reviews aren't on the server yet -- reapply them, as
    // fetchAllFromServer does for the vocab cards. A card first reviewed
    // offline has no row yet, so it starts from the review's own result.
    (kc.logsOutbox || []).forEach(function (entry) {
      var key = entry.kanaId + "|" + entry.direction, card = kc.cards[key];
      if (!card && entry.baseReps === 0) kc.cards[key] = Object.assign({}, entry.resultCard);
      else if (card && card.reps === entry.baseReps) Object.assign(card, entry.resultCard);
    });
    // A picker or knob change still queued on this device is newer than
    // the row just read.
    var queued = getCache().pendingSettings || {}, kanaSet = settingsOver(setRes.data, since);
    var prefs = ("kana_prefs" in queued ? queued.kana_prefs : kanaSet.kana_prefs) || {};
    if (Array.isArray(prefs.groups)) kc.groups = prefs.groups.filter(function (g) { return typeof g === "string"; });
    if (prefs.dirs && typeof prefs.dirs === "object") {
      var d = { k2r: prefs.dirs.k2r !== false, r2k: prefs.dirs.r2k !== false };
      if (d.k2r || d.r2k) kc.dirs = d;
    }
    // FSRS knobs: an account that has never touched the Kana settings has an
    // empty {} here, so keep the defaults; otherwise take (and re-sanitise)
    // what the account holds -- the account wins, same as kana_prefs.
    var serverFsrs = "kana_fsrs" in queued ? queued.kana_fsrs : kanaSet.kana_fsrs;
    if (serverFsrs && typeof serverFsrs === "object" && Object.keys(serverFsrs).length) {
      kc.fsrs = store.sanitizeKanaFsrs(serverFsrs);
    }
    // Reading speed comes from the account's own review rows, so every
    // device shows the same: each kana's last three right-answer times.
    // Times kept on this device before the rows had them stay in front, and
    // reviews still queued here join at the end.
    var timesRes = await fetchAllRows(function () {
      return client.from("kana_review_logs").select("card_id, answer_ms, reviewed_at").eq("user_id", user.id).not("answer_ms", "is", null);
    });
    if (!timesRes.error) {
      if (!kc.legacyTimes) kc.legacyTimes = kc.times || {};
      var kanaOf = {};
      cardsRes.data.forEach(function (row) { kanaOf[row.id] = row.kana_id; });
      kc.times = buildKanaTimes(kc.legacyTimes, timesRes.data.map(function (r) {
        return { kanaId: kanaOf[r.card_id], ms: r.answer_ms, at: r.reviewed_at };
      }), kc.logsOutbox);
    } else if (!MISSING_COLUMN[timesRes.error.code]) {
      console.warn("Flashcards: could not read kana answer times", timesRes.error);
    }
    kc.userId = user.id;
    store.saveKanaCache();
  }
  function buildKanaTimes(legacy, rows, outbox) {
    var times = {};
    Object.keys(legacy || {}).forEach(function (id) { if (Array.isArray(legacy[id])) times[id] = legacy[id].slice(); });
    var add = function (id, ms) { if (id && ms > 0) times[id] = (times[id] || []).concat(Math.round(ms)); };
    rows.slice().sort(function (a, b) { return String(a.at).localeCompare(String(b.at)); })
      .forEach(function (r) { add(r.kanaId, r.ms); });
    (outbox || []).forEach(function (e) { if (e.answerMs != null) add(e.kanaId, e.answerMs); });
    Object.keys(times).forEach(function (id) { times[id] = times[id].slice(-3); });
    return times;
  }
  async function seedKanaFromGuest(user) {
    var client = getClient(), guestRaw;
    try { guestRaw = JSON.parse(localStorage.getItem("raume-kana-v1") || "null"); } catch (e) { guestRaw = null; }
    if (!guestRaw || !guestRaw.cards) return null;
    var rows = Object.keys(guestRaw.cards).map(function (key) {
      var c = guestRaw.cards[key], sep = key.lastIndexOf("|");
      var dir = sep > 0 ? key.slice(sep + 1) : "";
      if ((dir !== "k2r" && dir !== "r2k") || !c || typeof c.state !== "number" || typeof c.reps !== "number") return null;
      return {
        user_id: user.id, kana_id: key.slice(0, sep), direction: dir, active: true,
        state: c.state, due: c.due, stability: c.stability, difficulty: c.difficulty,
        scheduled_days: c.scheduled_days, reps: c.reps, lapses: c.lapses,
        learning_steps: c.learning_steps, last_review: c.last_review || null
      };
    }).filter(Boolean);
    if (!rows.length) return null;
    var res = await client.from("kana_cards").upsert(rows, { onConflict: "user_id,kana_id,direction", ignoreDuplicates: true });
    if (res.error) throw res.error;
    var all = await fetchAllRows(function () { return client.from("kana_cards").select("*").eq("user_id", user.id); });
    if (all.error) throw all.error;
    return all.data;
  }
  // Both go through the settings queue (an upsert, so it also works before
  // fetchAllFromServer has created the settings row).
  function saveKanaPrefsRemote(prefs) {
    if (isGuestMode() || !currentUser()) return Promise.resolve();
    return pushSettings({ kana_prefs: prefs || {} });
  }
  // Kana FSRS knobs: mutate the cache first, then queue the whole blob --
  // same local-first pattern as saveFsrsSettings for the vocab cards.
  function saveKanaFsrsRemote(fsrs) {
    if (isGuestMode() || !currentUser()) return Promise.resolve();
    return pushSettings({ kana_fsrs: fsrs || {} });
  }
  function getKanaFsrs() { return store.sanitizeKanaFsrs(store.getKanaCache().fsrs); }
  async function saveKanaFsrs(patch) {
    var kc = store.getKanaCache();
    kc.fsrs = store.sanitizeKanaFsrs(Object.assign({}, kc.fsrs, patch));
    store.saveKanaCache();
    if (!isGuestMode()) await saveKanaFsrsRemote(kc.fsrs);
  }

  async function syncKanaOne(entry) {
    var client = getClient(), user = currentUser();
    // A card's first review dates its row, so a card met before 4am but
    // sent later still counts on the day I met it (kana.js pairsMetToday).
    var first = entry.baseReps === 0 ? { created_at: entry.logFields.review } : {};
    var up = await client.from("kana_cards").upsert(
      Object.assign({ user_id: user.id, kana_id: entry.kanaId, direction: entry.direction }, first),
      { onConflict: "user_id,kana_id,direction", ignoreDuplicates: true });
    if (up.error) throw up.error;
    var rowRes = await client.from("kana_cards").select("id,reps")
      .eq("user_id", user.id).eq("kana_id", entry.kanaId).eq("direction", entry.direction).single();
    if (rowRes.error) throw rowRes.error;
    var row = rowRes.data;

    var log = entry.logFields;
    var logRes = await insertReviewLog("kana_review_logs", {
      user_id: user.id, card_id: row.id, client_review_id: entry.clientReviewId,
      rating: log.rating, state: log.state, due: log.due, stability: log.stability,
      difficulty: log.difficulty, scheduled_days: log.scheduled_days, learning_steps: log.learning_steps,
      reviewed_at: log.review
    }, entry.answerMs);
    if (logRes.error && logRes.error.code !== "23505") throw logRes.error; // 23505 = already synced, fine

    var payload = fsrsRowFields(entry.resultCard);
    payload.updated_at = new Date().toISOString();
    var ok = await client.from("kana_cards").update(payload).eq("id", row.id).eq("reps", entry.baseReps).select();
    if (ok.error) throw ok.error;
    if (ok.data && ok.data.length) return { done: true, cardId: row.id, card: entry.resultCard };
    // Conflict: another device moved this card first. Replay the rating on
    // the server's current state -- the log above already recorded what the
    // user saw; this only reconciles the card's live pointer.
    var serverRes = await client.from("kana_cards").select("*").eq("id", row.id).single();
    if (serverRes.error) throw serverRes.error;
    var server = serverRes.data;
    if (reviewLanded(server, entry.baseReps, entry.resultCard)) return { done: true, cardId: row.id, card: entry.resultCard };
    // A newer review from another device stands (syncOne, above).
    if (server.last_review && new Date(server.last_review) >= new Date(log.review)) return { done: true, cardId: row.id, card: fsrsRowFields(server) };
    var replay = applyRating(getScheduler(kanaFsrs()), fsrsRowFields(server), new Date(log.review), RATING_NAMES[log.rating - 1]);
    var payload2 = fsrsRowFields(replay.card);
    payload2.updated_at = new Date().toISOString();
    var ok2 = await client.from("kana_cards").update(payload2).eq("id", row.id).eq("reps", server.reps).select();
    if (ok2.error) throw ok2.error;
    if (ok2.data && ok2.data.length) return { done: true, cardId: row.id, card: replay.card };
    return { done: false };
  }
  var kanaSyncing = false, kanaSyncStartedAt = 0;
  // Kana's proven recalls (scheduling provenFromLogs), as the word cards'
  // (refitFirstStabilities): read again from the whole kana_review_logs
  // history, plus the outbox, whenever a kana was reviewed somewhere else.
  // A guest keeps no kana history, so there only reviews made from now on
  // prove anything. Resolves true when the kana's states may have moved.
  var kanaProofTried = 0;
  async function refreshKanaProven() {
    var kc = store.getKanaCache(), p = kc.proven;
    if (p && p.at && p.reps === repsSum(kc)) return false;
    if (isGuestMode()) return false;   // no history to read: only its own reviews prove
    var user = currentUser(), client = getClient();
    if (!configured() || !user || Date.now() - kanaProofTried < 300000) return false;
    kanaProofTried = Date.now();
    var readAt = Date.now();
    var res = await fetchAllRows(function () { return client.from("kana_review_logs").select("card_id, rating, state, reviewed_at, client_review_id").eq("user_id", user.id); });
    if (res.error || store.getKanaCache() !== kc) return false;
    var keyOf = {}, synced = {}, logs = [];
    Object.keys(kc.cards).forEach(function (k) { if (kc.cards[k].id) keyOf[kc.cards[k].id] = k; });
    res.data.forEach(function (r) {
      if (r.client_review_id) synced[r.client_review_id] = true;
      if (keyOf[r.card_id]) logs.push({ card: keyOf[r.card_id], rating: r.rating, state: r.state, ts: Date.parse(r.reviewed_at) });
    });
    (kc.logsOutbox || []).forEach(function (e) {
      if (!synced[e.clientReviewId]) logs.push({ card: e.kanaId + "|" + e.direction, rating: e.logFields.rating, state: e.logFields.state, ts: Date.parse(e.logFields.review) });
    });
    var found = sched.provenFromLogs(logs), ids = {}, during = {};
    Object.keys(found).forEach(function (k) { if (found[k]) ids[k] = true; });
    p = kc.proven;
    Object.keys(p.live).forEach(function (k) {
      if (p.live[k] < readAt) return;
      during[k] = p.live[k];
      if (p.ids[k]) ids[k] = true; else delete ids[k];
    });
    kc.proven = { at: readAt, reps: repsSum(kc), ids: ids, live: during };
    kanaProofTried = 0;
    store.saveKanaCache();
    return true;
  }
  async function syncKanaOutbox() {
    if ((kanaSyncing && Date.now() - kanaSyncStartedAt < SYNC_STUCK_MS) || isGuestMode() || !configured() || !currentUser()) return;
    kanaSyncing = true;
    kanaSyncStartedAt = Date.now();
    try {
      var kc = store.getKanaCache();
      while (kc.logsOutbox.length) {
        var entry = kc.logsOutbox[0], outcome;
        try { outcome = await withTimeout(syncKanaOne(entry), "kana review sync"); }
        catch (e) { // network/other error -- stop, flag for the chip's retry
          syncErrored = true;
          console.warn("Flashcards: kana review sync failed, will retry", e);
          break;
        }
        if (!outcome.done) break;
        var key = entry.kanaId + "|" + entry.direction;
        // Reconcile the local card with what actually landed (the replay path
        // can change it) and keep the server row id for the next review.
        if (kc.cards[key]) kc.cards[key] = Object.assign({}, kc.cards[key], outcome.card, { id: outcome.cardId });
        store.dropQueued(kc, entry);
        noteLanded("kana", key);
        store.saveKanaCache();
        notifySyncStateChange();
      }
    } finally {
      kanaSyncing = false;
      if (totalPending() === 0) syncErrored = false;
      notifySyncStateChange();
    }
  }
  function kanaPendingCount() {
    return isGuestMode() ? 0 : (store.getKanaCache().logsOutbox || []).length;
  }

  return {
    refitFirstStabilities: refitFirstStabilities,
    configured: configured, getClient: getClient, currentUser: currentUser,
    signUp: signUp, signIn: signIn, signOut: signOut, leftBehind: leftBehind, sendBeforeLeaving: sendBeforeLeaving, keptHere: keptHere, initAuth: initAuth,
    resetPassword: resetPassword, updatePassword: updatePassword, clearPasswordRecovery: clearPasswordRecovery,
    onAuthChange: onAuthChange, authState: authState,
    fetchAllFromServer: fetchAllFromServer, pushTwinCards: pushTwinCards, lineUpTwins: lineUpTwins,
    addVocabs: addVocabs, seedGuestStarter: seedGuestStarter,
    rejoinPaused: rejoinPaused,
    saveFsrsSettings: saveFsrsSettings, saveQueueSettings: saveQueueSettings,
    saveDirectionSettings: saveDirectionSettings, refreshData: refreshData,
    saveKnownKanjiRemote: saveKnownKanjiRemote, savePuzzleRunsRemote: savePuzzleRunsRemote, saveQuizRemote: saveQuizRemote, saveJourneyRemote: saveJourneyRemote,
    stats: { rows: statRows, parts: statParts, ahead: statsAhead, write: writeStats, read: readStats, push: pushStats, missingTable: missingTable }, saveTableCustomRemoteQueued: saveTableCustomRemoteQueued,
    syncTableCustomIfDirty: syncTableCustomIfDirty,
    saveWordEditsRemoteQueued: saveWordEditsRemoteQueued, syncWordEditsIfDirty: syncWordEditsIfDirty,
    customVocabAddRowsQueued: customVocabAddRowsQueued, customVocabDeleteRowsQueued: customVocabDeleteRowsQueued,
    customVocabAddTableQueued: customVocabAddTableQueued, customVocabDeleteTableQueued: customVocabDeleteTableQueued,
    syncCvOutbox: syncCvOutbox,
    recordStudyActivity: recordStudyActivity, pushSettings: pushSettings, joinStreaks: joinStreaks, syncOutbox: syncOutbox, syncNow: syncNow, withTimeout: withTimeout,
    fetchAllRows: fetchAllRows,
    syncChanged: notifySyncStateChange, mergePrefColumns: mergePrefColumns, onSyncStateChange: onSyncStateChange, getSyncState: getSyncState, pendingItems: pendingItems,
    fetchKanaFromServer: fetchKanaFromServer, refreshKanaProven: refreshKanaProven, saveKanaPrefsRemote: saveKanaPrefsRemote,
    getKanaFsrs: getKanaFsrs, saveKanaFsrs: saveKanaFsrs,
    syncKanaOutbox: syncKanaOutbox, kanaPendingCount: kanaPendingCount, syncSettings: syncSettings,
    SYNCED_PREFS: SYNCED_PREFS,
    mergePrefs: mergePrefs, notePrefChanges: notePrefChanges, buildKanaTimes: buildKanaTimes
  };
})();
