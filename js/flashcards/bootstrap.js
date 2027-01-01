// Flashcards -- bootstrap controller (RaumeStudy.flashcards, root).
//
// FSRS-6 spaced repetition on top of the existing vocabulary, split across
// js/flashcards/*.js (store -> vocab-index -> scheduling -> data-ops ->
// dashboard -> views -> this file; see the load-order comment in index.html).
// This module owns the app shell: which entry screen or tab panel is showing,
// the sign-in form, the active-tab state, and the one-time DOMContentLoaded
// init. It publishes render()/setActiveTab()/getActiveTab() for the view
// modules to call back into.
//
// Two independent ways to use Flashcards, the user's choice:
//   - Signed in: Supabase is the sole authoritative store for learning data.
//     localStorage there is only a read-through cache and an offline outbox.
//   - Guest mode: no account, no network -- localStorage *is* the record,
//     under its own separate key. Every feature works the same in both.
// No vocabulary *content* is ever stored anywhere; only each row's permanent
// id is referenced (and in guest mode it never leaves the browser at all).
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.flashcards = window.RaumeStudy.flashcards || {};
(function () {
  "use strict";

  var S = window.RaumeStudy.flashcards;
  var store = S.store, vidx = S.vocabIndex, sched = S.scheduling;
  var dataOps = S.dataOps, dashboard = S.dashboard, views = S.views, kana = S.kana, crosswords = S.crosswords;
  var esc = window.RaumeStudy.shared.escapeHtml;
  var BACK_ICON = '<svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.5 3.5 6 9l5.5 5.5"/></svg>';

  var isGuestMode = store.isGuestMode, setStoredMode = store.setStoredMode, loadCache = store.loadCache;
  var loadKanaCache = store.loadKanaCache;
  var fetchKanaFromServer = dataOps.fetchKanaFromServer, syncKanaOutbox = dataOps.syncKanaOutbox;
  var computeStats = sched.computeStats;
  var authState = dataOps.authState;
  var configured = dataOps.configured, currentUser = dataOps.currentUser;
  var signUp = dataOps.signUp, signIn = dataOps.signIn, signOut = dataOps.signOut;
  var resetPassword = dataOps.resetPassword, updatePassword = dataOps.updatePassword;
  var clearPasswordRecovery = dataOps.clearPasswordRecovery;
  var initAuth = dataOps.initAuth, onAuthChange = dataOps.onAuthChange;
  var fetchAllFromServer = dataOps.fetchAllFromServer, syncOutbox = dataOps.syncOutbox;
  var syncCvOutbox = dataOps.syncCvOutbox, syncTableCustomIfDirty = dataOps.syncTableCustomIfDirty, syncWordEditsIfDirty = dataOps.syncWordEditsIfDirty, syncSettings = dataOps.syncSettings;
  var syncNow = dataOps.syncNow, withTimeout = dataOps.withTimeout;
  var onSyncStateChange = dataOps.onSyncStateChange, getSyncState = dataOps.getSyncState;
  var getPendingItems = dataOps.pendingItems;
  var renderDashboard = dashboard.renderDashboard, invalidateInsights = dashboard.invalidateInsights;
  var renderSettings = views.renderSettings;
  var refreshRowMarks = views.refreshRowMarks;

  // -----------------------------------------------------------------------
  // App shell / tab routing
  // -----------------------------------------------------------------------
  // Each segment but the Dashboard has its own address (#practice/games), so
  // a reload -- pull to refresh -- lands back on it. Switching segments only
  // replaces the address: they're one place, not a trail for Back.
  var TAB_SLUGS = { kana: "kana", crosswords: "puzzles", games: "games", quiz: "quiz" };
  function tabFromSlug(slug) {
    for (var t in TAB_SLUGS) if (TAB_SLUGS[t] === slug) return t;
    return null;
  }
  // Settings and the Dashboard's Stats, Studied and Mastered have their own
  // address too
  // (#practice/settings), so a reload stays on them; Back from one reached
  // that way goes to the Dashboard. A puzzle's Stats keeps its segment's
  // address -- it needs the screen it came from.
  var PUSHED_SLUGS = { settings: "settings", overview: "stats", learned: "learned", mastered: "mastered" };
  function pushedFromSlug(slug) {
    for (var t in PUSHED_SLUGS) if (PUSHED_SLUGS[t] === slug) return t;
    return null;
  }
  var hashTab = (location.hash || "").match(/^#(?:practice|flashcards)\/(\w+)$/);
  var activeTab = (hashTab && (tabFromSlug(hashTab[1]) || pushedFromSlug(hashTab[1]))) || "dashboard";
  // Settings is a screen I visit, not a place I switch between -- it
  // opens like a pushed iOS screen (a Back button, its own title) instead
  // of being one more segment. Back returns to whichever of the segments I
  // came from. Help beside it is raume's one Help page (interactions.js).
  // The Dashboard's Stats screen (key "overview", dashboard.js renderStats)
  // is pushed too, from Stats in its header. Puzzle / Game stats (puzzle-stats.js,
  // key "stats") push from Puzzles, Games or the Stats screen; their title
  // names which. Studied and Mastered (renderWordList) push from the
  // Stats screen's word counts. A screen
  // pushed from another pushed screen goes back to it (backTab), as a
  // second level does in iOS; one level deep is as far as it goes.
  var PUSHED_TABS = { settings: "Settings", overview: "Stats", stats: "Stats", learned: "Studied", mastered: "Mastered" };
  // Settings' own screens, pushed from its rows (views.js renderSettings),
  // drawn in the Settings panel and kept at its address.
  var SETTINGS_SCREENS = { "set-cards": "Card types", "set-answers": "Timer", "set-palette": "Palette", "set-backup": "Back up &amp; restore" };
  Object.keys(SETTINGS_SCREENS).forEach(function (t) { PUSHED_TABS[t] = SETTINGS_SCREENS[t]; });
  function isSettingsTab(t) { return t === "settings" || !!SETTINGS_SCREENS[t]; }
  function isWordsTab(t) { return t === "learned" || t === "mastered"; }
  var lastMainTab = "dashboard", backTab = null;

  function root() { return document.getElementById("flashcardsPage"); }

  // Screen changes move the way iOS moves them: a pushed screen (Settings,
  // Stats) slides in from the right over the screen it came
  // from, Back slides it away and returns me to where I was scrolled,
  // and a review card turns into the wrap-up as a session ends. A View
  // Transition: the tab bar and top bar hold still while the page moves.
  // Where the browser has none, or Reduce Motion is on, the screen just
  // changes. Callers never scroll after render() -- a push lands at the top
  // and Back restores my place as part of the change itself; a caller
  // starting something new from a pushed screen passes { top: true }.
  // shownDepth: 0 a main tab, 1 a pushed screen, 2 one pushed from it;
  // fromY[d] is where depth d was scrolled when something pushed over it.
  var shownDepth = 0, shownDone = false, fromY = [0, 0];
  function isPushedTab(t) { return !!PUSHED_TABS[t]; }
  function render(opts) {
    var depth = isPushedTab(activeTab) && (isGuestMode() || !!authState.session) ? (backTab ? 2 : 1) : 0;
    var s = dashboard.getSession(), doneNow = !!(s && s.done);
    var kind = depth !== shownDepth ? (depth > shownDepth ? "push" : "pop") : doneNow && !shownDone ? "done" : null;
    if (kind === "push") fromY[shownDepth] = window.scrollY || 0;
    var y = kind === "push" || (opts && opts.top) ? 0 : kind === "pop" ? fromY[depth] : null;
    shownDepth = depth; shownDone = doneNow;
    function update() { renderNow(); if (y !== null) window.scrollTo(0, y); }
    var page = root(), html = document.documentElement;
    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!kind || !document.startViewTransition || !page || page.hidden || document.hidden || reduce) { update(); return; }
    html.dataset.vt = kind;
    // The change itself must never wait on the animation: if the browser
    // hasn't started it within 300ms (paused frames, a stalled tab), skip
    // it and change the screen anyway -- once.
    var changed = false;
    function changeOnce() { if (!changed) { changed = true; update(); } }
    var vt = document.startViewTransition(changeOnce);
    setTimeout(function () { if (!changed) { vt.skipTransition(); changeOnce(); } }, 300);
    vt.finished.finally(function () { delete html.dataset.vt; });
  }
  function renderNow() {
    var el = root();
    if (!el) return;
    // A password-reset email link lands here with a recovery session already
    // established (see initAuth in data-ops.js) -- show "set a new password"
    // before anything else, even ahead of guest mode, so an old link clicked
    // from a guest-mode browser still completes the reset it's for.
    if (authState.passwordRecovery) { renderPasswordRecovery(el); return; }
    // Guest mode never needs to wait on a network auth check -- it's a
    // stored on-device preference, not a session. Only fall through to
    // "is there an account session?" when guest mode hasn't been chosen.
    if (isGuestMode()) { renderShell(el); return; }
    if (!authState.ready) { el.innerHTML = "<h1>Practice</h1><p class=\"fc-lede\">Loading…</p>"; return; }
    if (authState.session) { renderShell(el); return; }
    renderEntryChoice(el);
  }

  var authMode = "signin"; // signin | signup | reset
  // The raume lockup over a sign-in, as an app's own sign-in screen: the
  // same vertical lockup, at the same size, as Help's foot.
  var LOCKUP_HTML = '<p class="brand-lockup"><img class="logo-light" src="icons/logo-vertical.png" alt="raume" width="105" height="96">' +
    '<img class="logo-dark" src="icons/logo-vertical-dark.png" alt="raume" width="105" height="96"></p>';
  var authError = "";
  var authNotice = ""; // a non-error confirmation, e.g. "check your email" -- quiet, not red
  // The fields are one inset-grouped card of 44pt rows, label left -- the
  // same shape as a Settings group.
  var EMAIL_ROW = '<div class="fc-auth-field"><label for="fcEmail">Email</label><input id="fcEmail" type="email" required autocomplete="email"></div>';
  // Resetting a password is a step in from Sign in, so its way back is the
  // ‹ every pushed screen has: over the logo here, in Cancel's place in the sheet.
  var AUTH_BACK_HTML = '<button type="button" class="fc-back" id="fcAuthBack">' + BACK_ICON + "Sign in</button>";
  function authFormHtml() {
    if (authMode === "reset") {
      // Email only -- resetPasswordForEmail doesn't need (and Supabase never
      // reveals through it) whether the address has an account at all.
      return '<form class="fc-auth" id="fcAuthForm">' +
        (authError ? '<div class="fc-auth-error">' + esc(authError) + "</div>" : "") +
        (authNotice ? '<p class="fc-note">' + esc(authNotice) + "</p>" : "") +
        '<div class="fc-auth-group">' + EMAIL_ROW + "</div>" +
        '<button type="submit" class="fc-btn fc-btn-primary fc-btn-block">Send reset link</button>' +
        "</form>";
    }
    return '<form class="fc-auth" id="fcAuthForm">' +
      (authError ? '<div class="fc-auth-error">' + esc(authError) + "</div>" : "") +
      (authNotice ? '<p class="fc-note">' + esc(authNotice) + "</p>" : "") +
      '<div class="fc-auth-group">' + EMAIL_ROW +
      '<div class="fc-auth-field"><label for="fcPassword">Password</label><input id="fcPassword" type="password" required autocomplete="' + (authMode === "signup" ? "new-password" : "current-password") + '" minlength="6"></div></div>' +
      '<button type="submit" class="fc-btn fc-btn-primary fc-btn-block">' + (authMode === "signup" ? "Sign up" : "Sign in") + "</button>" +
      (authMode === "signin" ? '<button type="button" class="fc-auth-link" id="fcForgotPassword">Forgot password?</button>' : "") +
      // Only offered while the project accepts new accounts (config.allowSignups).
      ((window.RaumeStudy.config && window.RaumeStudy.config.allowSignups) || authMode === "signup"
        ? '<div class="fc-auth-switch">' + (authMode === "signup" ? "Already have an account? " : "Need an account? ") +
          '<button type="button" id="fcAuthSwitch">' + (authMode === "signup" ? "Sign in" : "Sign up") + "</button></div>"
        : "") +
      "</form>";
  }
  // sheet: the guest's Sign In sheet (openSignInSheet below) -- it redraws
  // itself rather than the page, and guest mode is let go only once the
  // account has signed me in (a session already outranks it: isGuestMode).
  // Closed mid-request, guest mode is simply still there.
  function bindAuthForm(sheet) {
    var redraw = sheet ? renderAuthSheet : render;
    document.getElementById("fcAuthForm").addEventListener("submit", async function (event) {
      event.preventDefault();
      authError = ""; authNotice = "";
      var email = document.getElementById("fcEmail").value.trim();
      try {
        if (authMode === "reset") {
          var resetRes = await resetPassword(email);
          if (resetRes.error) throw resetRes.error;
          authNotice = "If an account exists for that email, a link to reset your password is on its way.";
          authMode = "signin";
          redraw();
          return;
        }
        var password = document.getElementById("fcPassword").value;
        var res = authMode === "signup" ? await signUp(email, password) : await signIn(email, password);
        if (res.error) throw res.error;
        if (authMode === "signup" && res.data && !res.data.session) {
          authError = "Check your email to confirm your account, then sign in.";
          authMode = "signin";
          redraw();
          return;
        }
        // A successful sign-in re-renders via onAuthChange once the session
        // lands; the sheet only has to go.
        if (sheet) { setStoredMode(null); closeAuthSheet(); invalidateInsights(); refreshRowMarks(); render(); }
      } catch (e) {
        authError = e.message || String(e);
        redraw();
      }
    });
    var switchBtn = document.getElementById("fcAuthSwitch");
    if (switchBtn) switchBtn.addEventListener("click", function () {
      authMode = authMode === "signup" ? "signin" : "signup";
      authError = ""; authNotice = "";
      redraw();
    });
    var forgotBtn = document.getElementById("fcForgotPassword");
    if (forgotBtn) forgotBtn.addEventListener("click", function () {
      authMode = "reset";
      authError = ""; authNotice = "";
      redraw();
    });
    var backBtn = document.getElementById("fcAuthBack");
    if (backBtn) backBtn.addEventListener("click", function () {
      authMode = "signin";
      authError = ""; authNotice = "";
      redraw();
    });
  }

  // Sign in from the account menu while a guest: a sheet over whatever
  // screen I'm on (the table sheet's: Cancel, title), the form in a white
  // card. Cancel leaves guest mode and its cards exactly as they were;
  // only a session landing ends it.
  var authSheet = null, authHandle = null;
  function closeAuthSheet() { if (authHandle) authHandle.close(); }
  function renderAuthSheet() {
    if (!authSheet) return;
    var title = authMode === "signup" ? "Sign Up" : authMode === "reset" ? "Reset Password" : "Sign In";
    var sheet = authSheet.querySelector(".fc-auth-sheet");
    sheet.innerHTML = '<div class="tpick-head">' +
      (authMode === "reset" ? AUTH_BACK_HTML : '<button type="button" class="tpick-cancel" id="fcAuthCancel">Cancel</button>') +
      '<h2 class="tpick-title" id="fcAuthTitle">' + title + "</h2><span></span></div>" +
      '<div class="tpick-body">' + LOCKUP_HTML + '<p class="fc-auth-lede">My cards, reviews and settings sync to my account, on every device I sign in on.</p>' +
      authFormHtml() + "</div>";
    var cancelBtn = document.getElementById("fcAuthCancel");
    if (cancelBtn) cancelBtn.addEventListener("click", closeAuthSheet);
    bindAuthForm(true);
    if (!("ontouchstart" in window)) document.getElementById("fcEmail").focus({ preventScroll: true });
  }
  function openSignInSheet() {
    closeAuthSheet();
    authMode = "signin"; authError = ""; authNotice = "";
    authHandle = window.RaumeStudy.shared.openSheet({ className: "tpick fc-auth account-tone", replace: ".tpick.fc-auth", bodyClass: "tpick-open",
      html: '<div class="tpick-scrim"></div><div class="tpick-sheet fc-auth-sheet" role="dialog" aria-modal="true" aria-labelledby="fcAuthTitle" tabindex="-1"></div>',
      onClose: function () { authSheet = authHandle = null; authMode = "signin"; authError = ""; authNotice = ""; } });
    authSheet = authHandle.host;
    renderAuthSheet();
  }

  // Landed here from a "reset your password" email link -- initAuth() (in
  // data-ops.js) already turned the token in the URL into a real session, so
  // this is just "pick a new password", not a second sign-in. Cancel signs
  // the recovery session back out rather than leaving it live unintended.
  var recoveryError = "";
  function renderPasswordRecovery(el) {
    el.innerHTML = '<div class="fc-entry"><h1 class="visually-hidden">Practice</h1>' + LOCKUP_HTML +
      '<p class="fc-lede">Choose a new password to finish signing in.</p>' +
      '<form class="fc-auth" id="fcRecoveryForm">' +
      (recoveryError ? '<div class="fc-auth-error">' + esc(recoveryError) + "</div>" : "") +
      '<div class="fc-auth-group"><div class="fc-auth-field"><label for="fcNewPassword">Password</label><input id="fcNewPassword" type="password" required autocomplete="new-password" minlength="6"></div></div>' +
      '<button type="submit" class="fc-btn fc-btn-primary fc-btn-block">Set new password</button>' +
      "</form>" +
      '<button type="button" class="fc-btn" id="fcRecoveryCancel">Cancel</button>' +
      "</div>";
    document.getElementById("fcRecoveryForm").addEventListener("submit", async function (event) {
      event.preventDefault();
      recoveryError = "";
      var newPassword = document.getElementById("fcNewPassword").value;
      try {
        var res = await updatePassword(newPassword);
        if (res.error) throw res.error;
        clearPasswordRecovery();
        render(); // now an ordinary signed-in session -> falls into renderShell
      } catch (e) {
        recoveryError = e.message || String(e);
        render();
      }
    });
    document.getElementById("fcRecoveryCancel").addEventListener("click", function () {
      recoveryError = "";
      signOut(); // also clears passwordRecovery; onAuthChange re-renders
    });
  }

  // Signing in is the usual way in, so it leads: the form, then guest mode as
  // a white button at the foot. Without an account service set up, guest mode
  // is the only way in and takes the filled button.
  function renderEntryChoice(el) {
    var ok = configured();
    el.innerHTML = '<div class="fc-entry"><h1 class="visually-hidden">Practice</h1>' +
      (ok && authMode === "reset" ? AUTH_BACK_HTML : "") + LOCKUP_HTML +
      (ok
        ? '<p class="fc-lede">Sign in to keep my cards and reviews in sync.</p>' + authFormHtml()
        : '<p class="fc-lede">Syncing needs a one-time setup — see <code>docs/supabase-setup.md</code>, then fill in <code>js/config.js</code>.</p>') +
      '<div class="fc-entry-guest">' +
      '<button type="button" class="' + (ok ? "fc-btn" : "fc-btn fc-btn-primary fc-btn-block") + '" id="fcUseGuest">Use without an account</button>' +
      '<p class="fc-note">Saved on this device only</p>' +
      (dataOps.keptHere() ? '<p class="fc-note" id="fcKeptHere">Some of the account’s data may still be in this browser, not synced yet. Signing in sends it.</p>' : "") +
      "</div></div>";
    document.getElementById("fcUseGuest").addEventListener("click", function () {
      setStoredMode("guest");
      dataOps.seedGuestStarter(); // a first-time guest starts with Fruits added, not an empty deck
      invalidateInsights();
      render();
      refreshRowMarks(); // the reference rows' known / tricky marks switch to this mode's cache too
    });
    if (configured()) bindAuthForm();
  }

  // Both flags below are only set on a *successful* fetch -- they used to be
  // set unconditionally right before the request, so a single transient
  // failure (a network blip, a momentary auth hiccup) permanently stopped
  // that data from ever loading for the rest of the browser session, with
  // nothing but a console.error to show for it. A cooldown between attempts
  // (not a straight retry-every-render) keeps a persistent failure from
  // hammering Supabase on every re-render while still recovering on its own
  // once the transient cause clears. Wrapped in the same withTimeout() the
  // outbox sync already uses, so a hung connection can't strand this in
  // "still loading" forever either.
  var initialSyncDone = false, initialSyncInFlight = false, lastInitialSyncAttempt = 0;
  var kanaSyncedFor = null, kanaSyncInFlight = false, lastKanaSyncAttempt = 0;
  var SYNC_RETRY_COOLDOWN_MS = 30000;
  function renderShell(el) {
    if (!isGuestMode() && !initialSyncDone && !initialSyncInFlight
        && Date.now() - lastInitialSyncAttempt > SYNC_RETRY_COOLDOWN_MS) {
      initialSyncInFlight = true;
      lastInitialSyncAttempt = Date.now();
      withTimeout(fetchAllFromServer(), "initial sync")
        .then(function () { initialSyncDone = true; invalidateInsights(); syncOutbox(); syncCvOutbox(); syncTableCustomIfDirty(); syncWordEditsIfDirty(); syncSettings(); render(); })
        .catch(function (e) { console.error("Flashcards: could not load from Supabase", e); render(); })
        .finally(function () { initialSyncInFlight = false; });
    }
    // Kana trainer: pull its cards + picker prefs once per signed-in user
    // (re-runs after a sign-out/in), then flush any offline reviews.
    var uid = !isGuestMode() && currentUser() ? currentUser().id : null;
    if (uid && kanaSyncedFor !== uid && !kanaSyncInFlight
        && Date.now() - lastKanaSyncAttempt > SYNC_RETRY_COOLDOWN_MS) {
      kanaSyncInFlight = true;
      lastKanaSyncAttempt = Date.now();
      withTimeout(fetchKanaFromServer(), "kana initial sync")
        .then(function () { kanaSyncedFor = uid; syncKanaOutbox(); render(); return dataOps.refreshKanaProven(); })
        .then(function (moved) { if (moved) render(); })
        .catch(function (e) { console.error("Flashcards: could not load kana progress from Supabase", e); })
        .finally(function () { kanaSyncInFlight = false; });
    }
    // One word in two tables keeps one schedule: line its copies up first
    // (signed in, once the account's cards are here).
    if (isGuestMode() || initialSyncDone) {
      dataOps.lineUpTwins();
      // Fit to my reviews once a day, and the proven recalls whenever a card
      // was reviewed elsewhere: in the background.
      dataOps.refitFirstStabilities().then(function (moved) { if (moved) { invalidateInsights(); refreshRowMarks(); render(); } }).catch(function (e) { console.warn("Flashcards: couldn't refit the first stabilities", e); });
      // The kana's too, once their cards are here (signed in: after their
      // own sync, above).
      if (isGuestMode() || kanaSyncedFor === uid) dataOps.refreshKanaProven().then(function (moved) { if (moved) render(); }).catch(function (e) { console.warn("Flashcards: couldn't read the kana history", e); });
      // Words and tables paused before Pause was retired: back in review once.
      if (!store.getCache().pauseRetired) dataOps.rejoinPaused().then(function (n) { if (n) { invalidateInsights(); render(); } });
    }
    // Practice out of sight (the app opened on Vocabulary, a sync landed
    // meanwhile): the syncing above still runs, but the screen is drawn
    // when Practice opens -- with a long history, drawing the Dashboard
    // three times at launch was most of the app's start.
    if (document.body.dataset.activePage !== "flashcards") { shellStale = true; return; }
    shellStale = false;
    var stats = computeStats(new Date());
    var pushed = activeTab === "stats" ? S.puzzleStats.title() : PUSHED_TABS[activeTab];
    if (!pushed) { lastMainTab = activeTab; backTab = null; }
    if (document.body.dataset.activePage === "flashcards") {
      var address = S.practiceHash();
      if (location.hash !== "#" + address) {
        try { history.replaceState(history.state, "", "#" + address); } catch (e) { location.replace("#" + address); }
      }
    }
    var backLabel = backTab ? PUSHED_TABS[backTab] : "Practice";
    // Five segments -- as many as an iOS segmented control holds and
    // still reads at a glance; Quiz is the fifth.
    // The tabs live in the title bar: on a phone they wrap to their own
    // full-width row under the large title; on a wider window the title is
    // visually hidden (the top bar already names the page, as on the
    // reference pages) and tabs + Settings / Help share one row.
    var tabsHtml = '<div class="seg fc-tabs" role="tablist">' +
      [["dashboard", "Dashboard"], ["kana", "Kana"], ["crosswords", "Puzzles"], ["games", "Games"], ["quiz", "Quiz"]].map(function (t) {
        return '<button type="button" class="fc-tab' + (activeTab === t[0] ? " active" : "") + '" data-tab="' + t[0] + '" role="tab" aria-selected="' + (activeTab === t[0]) + '">' + t[1] + "</button>";
      }).join("") +
      "</div>";
    var header = pushed
      ? '<button type="button" class="fc-back" id="fcBack">' + BACK_ICON + esc(backLabel) + "</button>" +
        '<div class="fc-titlebar fc-titlebar-pushed"><h1>' + pushed + "</h1></div>"
      : '<div class="fc-titlebar"><h1>Practice</h1>' +
        tabsHtml +
        '<div class="fc-titlebar-actions">' +
        '<button type="button" class="fc-titlebar-btn" data-tab="settings">Settings</button>' +
        '<button type="button" class="fc-titlebar-btn" data-tab="help">Help</button>' +
        "</div></div>";
    // A game left part-way is set aside (paused) before the panels are
    // rebuilt, and put back when its tab is shown again.
    crosswords.keep(activeTab);
    el.innerHTML =
      header +
      '<div class="fc-sync-chip" id="fcSyncChip" hidden><span class="fc-sync-chip-text" role="status" aria-live="polite"></span></div>' +
      '<ul class="fc-sync-detail" id="fcSyncDetail" hidden></ul>' +
      '<div class="fc-tabpanel"' + (activeTab === "dashboard" ? "" : " hidden") + ' id="fcPanelDashboard"></div>' +
      '<div class="fc-tabpanel"' + (activeTab === "kana" ? "" : " hidden") + ' id="fcPanelKana"></div>' +
      '<div class="fc-tabpanel"' + (activeTab === "crosswords" ? "" : " hidden") + ' id="fcPanelCrosswords"></div>' +
      '<div class="fc-tabpanel"' + (activeTab === "games" ? "" : " hidden") + ' id="fcPanelGames"></div>' +
      '<div class="fc-tabpanel"' + (activeTab === "quiz" ? "" : " hidden") + ' id="fcPanelQuiz"></div>' +
      '<div class="fc-tabpanel"' + (isSettingsTab(activeTab) ? "" : " hidden") + ' id="fcPanelSettings"></div>' +
      '<div class="fc-tabpanel"' + (activeTab === "overview" ? "" : " hidden") + ' id="fcPanelOverview"></div>' +
      '<div class="fc-tabpanel"' + (activeTab === "stats" ? "" : " hidden") + ' id="fcPanelStats"></div>' +
      '<div class="fc-tabpanel"' + (isWordsTab(activeTab) ? "" : " hidden") + ' id="fcPanelWords"></div>';

    var back = document.getElementById("fcBack");
    if (back) back.addEventListener("click", function () {
      activeTab = backTab || lastMainTab;
      backTab = null;
      render();
    });
    el.querySelectorAll(".fc-tab, .fc-titlebar-actions .fc-titlebar-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (btn.dataset.tab === activeTab && window.RaumeStudy.shared.scrollToTopFirst()) return;
        // Help is raume's one Help, opened at Reviewing (interactions.js).
        if (btn.dataset.tab === "help") { window.RaumeStudy.vocab.showHelpPage({ topic: "reviewing" }); return; }
        activeTab = btn.dataset.tab;
        dashboard.setSession(null);
        if (kana) kana.clearSession();
        render();
      });
    });

    if (activeTab === "dashboard") renderDashboard(document.getElementById("fcPanelDashboard"), stats);
    else if (activeTab === "kana") kana.renderKana(document.getElementById("fcPanelKana"));
    else if (activeTab === "crosswords") crosswords.renderCrosswords(document.getElementById("fcPanelCrosswords"));
    else if (activeTab === "games") crosswords.renderGames(document.getElementById("fcPanelGames"));
    else if (activeTab === "quiz") crosswords.renderQuiz(document.getElementById("fcPanelQuiz"));
    else if (activeTab === "overview") dashboard.renderStats(document.getElementById("fcPanelOverview"));
    else if (activeTab === "stats") S.puzzleStats.render(document.getElementById("fcPanelStats"));
    else if (isWordsTab(activeTab)) dashboard.renderWordList(document.getElementById("fcPanelWords"), activeTab);
    else renderSettings(document.getElementById("fcPanelSettings"), activeTab);

    updateSyncChip();
  }

  // Offline / pending-sync chip -- sits under the identity line, its text
  // announced via aria-live. Offline reads first (it applies in guest mode too,
  // where there's nothing queued). Otherwise it shows only when a sync has
  // stopped draining on its own: it counts everything still waiting to
  // reach the account -- reviews, custom vocabulary, and table
  // customisations all fold into the same pending count (see
  // data-ops.js getSyncState()) -- and grows a "Sync now" button. While
  // changes are simply on their way, or nothing is queued, it hides: the
  // masthead account button's dot (and its menu's line) says so. Guest mode has
  // nothing to sync to, so it stays hidden there once the offline case
  // doesn't apply.
  function changeCount(n) { return n + (n === 1 ? " change" : " changes"); }

  // Describes one queued item in plain words for the detail list below the
  // chip -- resolves ids back to word/kana text via vocabIndex / the kanaId's
  // embedded character, since dataOps.pendingItems() only hands back raw
  // ids/payloads (it doesn't depend on either lookup itself).
  var KANA_DIR_LABEL = { k2r: "Read the kana", r2k: "Write the kana" };
  function describePendingItem(item) {
    if (item.kind === "review") {
      var entry = item.vocabId && vidx.getVocabIndex()[item.vocabId];
      var word = entry ? entry.jpPlain : "A word";
      var dir = store.DIRECTION_LABEL[item.direction] || "";
      return word + (dir ? " — " + dir : "");
    }
    if (item.kind === "kana") {
      var ch = String(item.kanaId || "").split(":").pop();
      return (ch || "A kana card") + " — " + (KANA_DIR_LABEL[item.direction] || "");
    }
    if (item.kind === "cv") {
      if (item.op === "addRows") return changeCount(item.payload.length) + " to your own words";
      if (item.op === "deleteRows") return changeCount(item.payload.length) + " to your own words (removed)";
      if (item.op === "addTable") return "New table “" + item.payload.title + "”";
      if (item.op === "deleteTable") return "A table removed";
      return "A change to your own words";
    }
    if (item.kind === "settings") {
      var k = item.keys || [], parts = [];
      if (k.indexOf("last_study_date") !== -1) parts.push("Your study streak");
      if (k.indexOf("paused_tables") !== -1) parts.push("Paused tables");
      if (k.indexOf("kana_prefs") !== -1 || k.indexOf("kana_fsrs") !== -1) parts.push("Kana settings");
      if (k.some(function (x) { return /^(fsrs_|queue_|enabled_)/.test(x); })) parts.push("Study settings");
      return parts.join(", ") || "Settings";
    }
    if (item.kind === "words") return "Your word edits";
    if (item.kind === "prefs") return "Preferences";
    if (item.kind === "journal") return item.count === 1 ? "A day in the Journal" : item.count + " days in the Journal";
    if (item.kind === "notes") return item.count === 1 ? "A note" : item.count + " notes";
    return "Table icon/name changes";
  }

  // Left open across re-renders (a new sync event, a tab switch) so checking
  // "what's pending" doesn't collapse itself the moment something changes.
  var syncDetailOpen = false;
  function updateSyncChip() {
    var chip = document.getElementById("fcSyncChip");
    var detail = document.getElementById("fcSyncDetail");
    if (!chip) return;
    var st = getSyncState();
    var text = "", cls = "", showBtn = false, signIn = false;
    if (st.signedOut && st.online) {
      // The login ran out under the app: Sync now can't help, signing in can.
      text = st.pending > 0 ? changeCount(st.pending) + " waiting — signed out" : "Signed out — changes won't sync";
      cls = " fc-sync-chip-offline";
      showBtn = signIn = true;
    } else if (!st.online) {
      text = "Offline — changes are saved on this device";
      cls = " fc-sync-chip-offline";
    } else if (st.pending > 0 && st.stalled) {
      text = changeCount(st.pending) + " couldn't sync";
      cls = " fc-sync-chip-offline";
      showBtn = true;
    }
    // Only trouble shows a chip. All synced, or a change on its way (every
    // switch in Settings queues one), says nothing: the account button's
    // dot already does, and a chip appearing for that round trip pushed
    // the whole screen down under my finger.
    chip.className = "fc-sync-chip" + cls;
    chip.hidden = !text;
    var span = chip.querySelector(".fc-sync-chip-text");
    if (span) span.textContent = text;
    var btn = chip.querySelector(".fc-sync-now");
    if (showBtn && !btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.className = "fc-sync-now";
      btn.addEventListener("click", function () { if (getSyncState().signedOut) openSignInSheet(); else syncNow(); });
      chip.appendChild(btn);
    } else if (!showBtn && btn) {
      btn.remove();
    }
    if (showBtn) btn.textContent = signIn ? "Sign in" : "Sync now";

    var items = getPendingItems ? getPendingItems() : [];
    var toggle = chip.querySelector(".fc-sync-details-toggle");
    if (items.length && text) {
      if (!toggle) {
        toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "fc-sync-details-toggle";
        toggle.addEventListener("click", function () {
          syncDetailOpen = !syncDetailOpen;
          updateSyncChip();
        });
        chip.insertBefore(toggle, btn || null);
      }
      toggle.textContent = (syncDetailOpen ? "Hide" : "What's pending?");
      toggle.setAttribute("aria-expanded", String(syncDetailOpen));
    } else if (toggle) {
      toggle.remove();
      syncDetailOpen = false;
    }
    if (detail) {
      detail.hidden = !(syncDetailOpen && items.length && text);
      if (!detail.hidden) {
        detail.innerHTML = items.map(function (item) {
          return "<li>" + esc(describePendingItem(item)) + "</li>";
        }).join("");
      }
    }
  }
  onSyncStateChange(updateSyncChip);

  // While offline (or between a review and its sync) the Dashboard computes its
  // history -- "Today", the weekly chart, "Missed today" -- from the local
  // outbox (see dashboard.js). Once the outbox drains, or we reconnect with
  // nothing queued, those caches are stale: refresh them from the server.
  var lastSyncPending = null;
  onSyncStateChange(function (st) {
    var drained = st.online && st.pending === 0 && lastSyncPending !== null && lastSyncPending !== 0;
    lastSyncPending = st.pending;
    if (drained && !isGuestMode() && activeTab === "dashboard" &&
        !dashboard.getSession() && document.body.dataset.activePage === "flashcards") {
      invalidateInsights();
      render();
    }
  });

  // Called back into by the view modules (dashboard.js, views.js).
  S.render = render;
  // A render while Practice was hidden only noted it (renderShell); showing
  // the page draws it. After the caller's own work, so a Study that starts
  // a round as it opens Practice draws once, not twice.
  var shellStale = false;
  var showPage = window.RaumeStudy.vocab.showFlashcardsPage;
  window.RaumeStudy.vocab.showFlashcardsPage = function (opts) {
    showPage(opts);
    if (shellStale) Promise.resolve().then(function () {
      if (shellStale && document.body.dataset.activePage === "flashcards") render();
    });
  };
  // The account menu's Account row: a guest, or an account whose login ran
  // out, gets the Sign In sheet over the screen they're on (true: nothing
  // else to do) -- cards and queued changes stay as they are until a
  // session lands; anyone else goes to Practice.
  S.openSignIn = function () {
    if (!configured() || !(isGuestMode() || getSyncState().signedOut)) return false;
    openSignInSheet();
    return true;
  };
  // (Without an account service set up there's no sheet: a guest is taken
  // back to the entry choice, which says what's missing -- only the "use
  // guest mode" preference is forgotten, never the guest's cards.)
  S.openAccount = function () {
    if (isGuestMode()) { setStoredMode(null); invalidateInsights(); refreshRowMarks(); }
    render();
  };
  // Signing out first sends what it can. If anything would be left with no
  // copy in the account, I choose: keep it in this browser for the next
  // sign-in (out of guest mode's sight, but still readable there), or delete
  // it. A rating that could still be undone goes to the account first.
  var leaving = false;
  S.signOut = function () {
    if (leaving) return;
    leaving = true;
    var go = function () { leaving = false; signOutNow(); };
    Promise.resolve(dashboard.releaseHeld()).catch(function () {})
      .then(function () { return dataOps.leftBehind().length ? dataOps.sendBeforeLeaving() : null; }).then(go, go);
  };
  function signOutNow() {
    var left = dataOps.leftBehind();
    if (!left.length) { signOut(); return; }
    window.RaumeStudy.shared.confirmSheet({
      title: "Sign out?",
      message: "Not in the account: " + left.join(", ") + ". Kept, this stays in this browser, readable by anyone who uses it, until you sign in here again.",
      confirm: "Keep in This Browser",
      safe: true,
      onConfirm: function () { signOut(); },
      other: { confirm: "Delete and Sign Out", onConfirm: function () { signOut(true); } }
    });
  }
  // A pushed screen opened from another pushed screen remembers it for
  // Back; anything else starts from a main tab.
  S.setActiveTab = function (t) {
    backTab = isPushedTab(t) && isPushedTab(activeTab) && t !== activeTab ? activeTab : null;
    activeTab = t;
  };
  S.getActiveTab = function () { return activeTab; };
  // The page's address for the segment on screen (a pushed screen keeps its
  // segment's), and the way back to one from an address.
  S.practiceHash = function () {
    var own = PUSHED_SLUGS[activeTab] || PUSHED_SLUGS[backTab];
    var slug = own || TAB_SLUGS[PUSHED_TABS[activeTab] ? lastMainTab : activeTab];
    return slug ? "practice/" + slug : "practice";
  };
  S.showTabFromSlug = function (slug) {
    var t = tabFromSlug(slug) || pushedFromSlug(slug) || "dashboard";
    if (t === activeTab || t === backTab || (PUSHED_TABS[activeTab] && !PUSHED_SLUGS[activeTab] && !PUSHED_SLUGS[backTab] && t === lastMainTab)) return;
    activeTab = t;
    backTab = null;
    if (root()) render();
  };

  // The reader's own vocabulary (js/vocab/custom-vocab.js): while signed in,
  // Supabase is authoritative and local edits are pushed straight to the
  // custom_tables / custom_rows tables; as a guest the store stays local and
  // setRemote(null) leaves it that way. fetchAllFromServer pulls the account's
  // copy back the other way on sign-in. Re-wired on every auth change so a
  // sign-out drops back to the guest (local-only) store.
  function wireCustomVocabRemote() {
    var cv = window.RaumeStudy.customVocab;
    if (!cv) return;
    // A login still stored counts before the account answers: a word added
    // meanwhile queues for it.
    if (authState.session || cv.loginStored()) {
      // The *Queued variants try once immediately, same as before, but a
      // failure (offline, or anything else) queues the change instead of
      // just leaving a console.warn -- retried on reconnect / "Sync now",
      // and counted in getSyncState() so the sync chip reflects it too. See
      // data-ops.js's "Custom vocabulary + table customisations" section.
      cv.setRemote({
        addRows: function (rows) { dataOps.customVocabAddRowsQueued(rows); },
        deleteRows: function (ids) { dataOps.customVocabDeleteRowsQueued(ids); },
        addTable: function (t) { dataOps.customVocabAddTableQueued(t); },
        deleteTable: function (id, rowIds) { dataOps.customVocabDeleteTableQueued(id, rowIds); }
      });
    } else {
      cv.setRemote(null);
    }
  }
  wireCustomVocabRemote();

  // The masthead's account icon (index.html) is the only sign-in AND sync
  // indicator outside this page -- table renames and custom vocabulary sync
  // from the reference/Customise pages, nowhere near the Flashcards sync
  // chip, so this is the only place a reader editing there would ever see
  // "that hasn't reached my account yet". interactions.js wires its click
  // before this file loads; this is just the state (colour + label), since
  // only this module knows auth/sync state. Green dot = signed in, nothing
  // pending; amber = signed in but offline or something still queued
  // (same getSyncState() the Flashcards chip reads); no dot = guest.
  function updateAccountIndicator() {
    var btn = document.getElementById("accountToggle");
    if (!btn) return;
    var signedIn = !!authState.session;
    var st = signedIn ? getSyncState() : null;
    var lost = !!(st && st.signedOut);
    var pending = !!(st && (st.pending > 0 || !st.online || lost));
    btn.classList.toggle("masthead-account-signed-in", signedIn && !pending);
    btn.classList.toggle("masthead-account-pending", signedIn && pending);
    var label = !signedIn ? "Guest — not signed in"
      : lost ? currentUser().email + " — signed out, sign in again to sync"
      : !st.online ? "Signed in as " + currentUser().email + " — offline, changes are saved on this device"
      : pending ? "Signed in as " + currentUser().email + " — " + st.pending + (st.pending === 1 ? " change" : " changes") + " not yet synced"
      : "Signed in as " + currentUser().email + " — synced";
    btn.setAttribute("aria-label", label);
    btn.title = label;
    // The phone's account menu header says the same, in two lines.
    var name = document.getElementById("accountMenuName"), status = document.getElementById("accountMenuStatus");
    if (name) name.textContent = signedIn ? currentUser().email : "Guest";
    // Sign out lives here, under who I am and whether I'm synced.
    document.querySelectorAll("#accountMenu [data-signed-in-only]").forEach(function (el) { el.hidden = !signedIn; });
    var go = document.querySelector('#accountMenu [data-menu-go="account"]');
    if (go && go.firstChild) go.firstChild.textContent = signedIn && !lost ? "Account" : "Sign in";
    if (status) status.textContent = !signedIn ? "This device only · not backed up"
      : lost ? "Signed out · sign in again to sync"
      : !st.online ? "Offline · changes are saved on this device"
      : pending ? st.pending + (st.pending === 1 ? " change" : " changes") + " not yet synced"
      : "Synced";
  }
  updateAccountIndicator();
  onSyncStateChange(updateAccountIndicator);

  // A different account (or none) means the store just started over empty
  // (store.resetCacheForUser) -- so the deck has to be fetched again, or
  // signing back in without a reload showed an empty one.
  var syncedUserId = null;
  onAuthChange(function () {
    var uid = currentUser() ? currentUser().id : null;
    if (uid !== syncedUserId) { syncedUserId = uid; initialSyncDone = false; lastInitialSyncAttempt = 0; lastKanaSyncAttempt = 0; }
  });
  // A guest's first auth check finds what launch already drew (no
  // account, the same deck): it only wires up, without drawing it all again.
  var authShown = null;
  function authShownKey() { return isGuestMode() && !authState.session ? "guest" : null; }
  onAuthChange(function () {
    var key = authShownKey(), same = key === "guest" && authShown === "guest";
    authShown = key;
    wireCustomVocabRemote();
    if (!same) { invalidateInsights(); render(); refreshRowMarks(); }
    updateAccountIndicator();
  });

  // Vocabulary-page table icons: while signed in, a local pick is pushed to
  // the account (fetchAllFromServer pulls them back the other way on sign-in).
  if (window.RaumeStudy.tableCustom) {
    window.RaumeStudy.tableCustom.setRemotePush(function () {
      // Local pick already stuck (table-custom.js's own cache) either way.
      // *Queued flags it as waiting before it's sent and until it lands,
      // retries on reconnect / "Sync now", and counts toward getSyncState()'s
      // pending total -- see data-ops.js. A login still stored counts before
      // the account answers, as for my own words.
      if (authState.session || window.RaumeStudy.customVocab.loginStored()) dataOps.saveTableCustomRemoteQueued();
    });
  }

  if (window.RaumeStudy.knownKanji) {
    window.RaumeStudy.knownKanji.setRemotePush(function (obj) {
      if (authState.session) dataOps.saveKnownKanjiRemote(obj);
    });
  }
  // Edits to built-in words: pushed while signed in, retried if a push fails.
  if (window.RaumeStudy.wordEdits) {
    window.RaumeStudy.wordEdits.setRemotePush(function () {
      if (authState.session || window.RaumeStudy.customVocab.loginStored()) dataOps.saveWordEditsRemoteQueued();
    });
  }
  if (window.RaumeStudy.flashcards.puzzleRuns) {
    window.RaumeStudy.flashcards.puzzleRuns.setRemotePush(function (arr) {
      if (authState.session) dataOps.savePuzzleRunsRemote(arr);
    });
  }
  if (window.RaumeStudy.flashcards.quiz) {
    window.RaumeStudy.flashcards.quiz.setRemotePush(function (arr) {
      if (authState.session) dataOps.saveQuizRemote(arr);
    });
  }

  // -----------------------------------------------------------------------
  // App-icon badge, as Mail counts unread: what Study now and the Kana
  // drill hold right now, on the home-screen / dock icon. Off until turned
  // on in Settings (per device -- an iPhone needs notification permission
  // for it, asked when I turn it on). Recounted after every save, when
  // the app is left or reopened, and every few minutes while it's open;
  // a closed app can't recount, so overnight it can only read low, never
  // high. Nothing shows where the browser has no badge (the row hides).
  // -----------------------------------------------------------------------
  var BADGE_KEY = "raume-app-badge";
  var badgeSupported = typeof navigator.setAppBadge === "function";
  var ua = navigator.userAgent || "";
  var isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  function badgeOn() {
    try { return localStorage.getItem(BADGE_KEY) === "1"; } catch (e) { return false; }
  }
  function badgeCount(now) {
    if (!store.hasActiveSession()) return 0;
    var n = dashboard.studyNowCount(now);
    if (kana && kana.toStudyCount) n += kana.toStudyCount(now);
    return n;
  }
  function updateAppBadge() {
    if (!badgeSupported) return;
    var n = badgeOn() ? badgeCount(new Date()) : 0;
    (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(function () {});
  }
  var badgeQueued = null;
  function queueAppBadge() {
    if (!badgeSupported || badgeQueued) return;
    badgeQueued = setTimeout(function () { badgeQueued = null; updateAppBadge(); }, 300);
  }
  // Resolves to whether the badge is on afterwards: turning it on can be
  // refused (iPhone notification permission), and then it stays off.
  async function setBadgeOn(on) {
    if (on && isIOS && window.Notification && Notification.permission !== "granted") {
      var answer = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
      if (answer !== "granted") on = false;
    }
    try { if (on) localStorage.setItem(BADGE_KEY, "1"); else localStorage.removeItem(BADGE_KEY); } catch (e) {}
    updateAppBadge();
    return badgeOn();
  }
  S.appBadge = { supported: badgeSupported, isOn: badgeOn, setOn: setBadgeOn, count: badgeCount };
  if (badgeSupported) {
    store.onSave(queueAppBadge);
    onAuthChange(queueAppBadge);
    document.addEventListener("visibilitychange", updateAppBadge);
    setInterval(function () { if (!document.hidden) updateAppBadge(); }, 5 * 60 * 1000);
  }

  // Kanji stroke order (data/kanji-strokes.js, 394 KB) is only for the
  // writing pad and a kanji's sheet, so it isn't parsed on the launch path:
  // index.html preloads it and it runs right after the first paint (or after
  // a second, if the app opened hidden and never paints). Until then en-wk
  // cards have nothing to write, so once it lands the index rebuilds, and
  // Practice and the badge recount -- unless a review is already under way.
  var strokesAsked = false;
  function loadKanjiStrokes() {
    var link = document.getElementById("kanjiStrokesSrc");
    if (strokesAsked || !link) return;
    strokesAsked = true;
    var script = document.createElement("script");
    script.src = link.getAttribute("href");
    script.onload = function () {
      vidx.resetIndex();
      // Only written cards change with it: with both writing directions
      // off, nothing on screen or in the badge does.
      var dirs = store.getCache().settings.enabled_directions;
      if (dirs["en-wr"] !== true && dirs["en-wk"] !== true) return;
      if (!dashboard.getSession()) render();
      updateAppBadge();
    };
    document.body.appendChild(script);
  }
  // Preferences changed on another device (data-ops.js syncPrefs): redraw,
  // unless I'm mid-session.
  document.addEventListener("raume:prefs-applied", function () {
    if (!dashboard.getSession() && document.body.dataset.activePage === "flashcards") render();
  });

  document.addEventListener("DOMContentLoaded", function () {
    loadCache();
    loadKanaCache();
    initAuth();
    render();
    authShown = authShownKey();
    refreshRowMarks();
    updateAppBadge();
    requestAnimationFrame(function () { setTimeout(loadKanjiStrokes, 0); });
    setTimeout(loadKanjiStrokes, 1000);
  });

  // Pure-logic hooks for scripts/smoke-test.js -- exposes nothing sensitive
  // (no network/auth/cache access), just lets answer-checking / vocab-index
  // behaviour be tested without a live Supabase project.
  S.__testHooks = {
    normalizeAnswer: vidx.normalizeAnswer, checkAnswer: vidx.checkAnswer, otherLanguageHint: vidx.otherLanguageHint, otherWordHint: vidx.otherWordHint,
    spellingHint: vidx.spellingHint, getVocabIndex: vidx.getVocabIndex, directionsForEntry: vidx.directionsForEntry,
    promptFor: vidx.promptFor
  };
})();
