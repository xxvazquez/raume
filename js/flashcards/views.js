// Flashcards -- Settings and Study (RaumeStudy.flashcards.views).
//
// Settings: Study Directions, the FSRS knobs, and the daily new-card cap.
// Study: a table's words join my flashcards and a
// round starts -- the one way a word comes in. Nothing deletes a card or its
// history.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.flashcards = window.RaumeStudy.flashcards || {};
window.RaumeStudy.flashcards.views = (function () {
  "use strict";

  var fc = window.RaumeStudy.flashcards;
  var store = fc.store, dataOps = fc.dataOps, dashboard = fc.dashboard;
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
  // A note is one sentence, or a list of [setting, what it does] drawn as
  // Help draws its rows -- the name on its own line, a short grey line
  // under it -- so a screen of settings never explains itself in one block.
  function footHtml(foot) {
    if (typeof foot === "string") return foot;
    return foot.map(function (f) {
      return '<span class="set-foot-item"><span class="set-foot-term">' + f[0] + "</span>" + f[1] + "</span>";
    }).join("");
  }
  function setGroup(head, rowsHtml, foot) {
    var id = "fcSetFoot" + (++setFootN);
    return '<h3 class="help-head set-head">' + head +
      (foot ? '<button type="button" class="fc-stat-info set-info" aria-expanded="false" aria-controls="' + id + '" aria-label="About ' + head + '">' + INFO_GLYPH + "</button>" : "") +
      '</h3><div class="help-card set-card">' + rowsHtml + "</div>" +
      (foot ? '<p class="set-foot" id="' + id + '" hidden>' + footHtml(foot) + "</p>" : "");
  }
  // The app-icon badge (bootstrap.js S.appBadge) shows only where the
  // browser can show one. A per-device choice, so it isn't one of the
  // synced settings.
  // Card types: each row draws the card itself with one example word, the
  // way How to play draws a game (its chips and arrow) -- what I see → what
  // I answer -- since names like "Type the meaning" left me guessing which
  // side was which. Grouped by how I answer; what needs saying waits behind
  // its group's ⓘ, once. [header, [[direction, from, to, name]], ⓘ]
  var EX_JP = "<ruby>食<rt>た</rt></ruby>べる";
  var DIRECTION_GROUPS = [
    ["Typed", [["jp-en", EX_JP, "to eat"], ["jp-ro", EX_JP, "taberu"], ["ro-en", "taberu", "to eat"], ["en-ro", "to eat", "taberu"]],
      [["On", "Study now deals only the cards switched on here."], ["Off", "Keeps the cards and their progress for later."],
        ["In kana", "Type readings in kana (Typing & timer) has to eat → taberu take たべる."]]],
    ["Written by hand", [["en-wr", "to eat", "たべる"], ["en-wk", "to eat", EX_JP]],
      [["On a pad", "Drawn stroke by stroke."], ["Which words", "Only those with strokes for every character."]]],
    ["Verb forms", [["jp-vf", EX_JP, "tabemasen"], ["jp-vn", EX_JP, "tabenai"]],
      [["One card per verb", "A different form each review, typed in romaji."], ["Polite", "〜ません, 〜ました, 〜ませんでした, て-form."], ["Plain", "〜ない, 〜た, 〜なかった."]]]
  ];
  // A side in Japanese carries lang="ja" (and its furigana); the rest is
  // romaji or English.
  function dirChip(t) {
    var jp = /[\u3040-\u30ff\u4e00-\u9fff]/.test(t);
    return '<span class="htp-chip"' + (jp ? ' lang="ja"' : "") + ">" + (jp ? t : esc(t)) + "</span>";
  }
  function directionRowHtml(r, s) {
    var d = r[0];
    var on = store.isOptInDirection(d) ? s.enabled_directions[d] === true : s.enabled_directions[d] !== false;
    return '<label class="set-row set-dir"><span class="htp-row set-dir-card">' + dirChip(r[1]) +
      '<span class="htp-arrow" aria-hidden="true">→</span>' + dirChip(r[2]) + "</span>" +
      '<input type="checkbox" switch class="set-switch fc-dir-checkbox" data-direction="' + d + '" aria-label="' + esc(DIRECTION_LABEL[d]) + '"' + (on ? " checked" : "") + "></label>";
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
  // Palette: a row each, as a setup screen lists its games -- the tile is the
  // palette's four section colours, a tick on the one in use.
  function paletteGroupHtml() {
    var pal = window.RaumeStudy.vocab.palette, now = pal.get();
    return setGroup("Light mode", pal.list.map(function (p) {
      return '<label class="set-row set-row-tiled fc-gs-mode"><input type="radio" class="fc-gs-radio" name="fcPalette" value="' + p[0] + '"' + (p[0] === now ? " checked" : "") + ">" +
        '<span class="list-tile pal-swatch" data-palette="' + p[0] + '" aria-hidden="true"></span>' +
        '<span class="fc-gs-mode-tx"><span class="fc-gs-mode-name">' + esc(p[1]) + '</span><span class="help-desc">' + esc(p[2]) + "</span></span>" +
        '<span class="fc-gs-check">' + window.RaumeStudy.shared.CHECK_GLYPH + "</span></label>";
    }).join(""), [["In dark mode", "Dark looks the same whichever palette is picked."],
      ["On paper", "Printed pages keep their own plain colours."]]);
  }
  function paletteName() {
    var pal = window.RaumeStudy.vocab.palette, now = pal.get();
    return pal.list.filter(function (p) { return p[0] === now; })[0][1];
  }
  function screenHtml(name, shown, html) {
    return '<div class="set-screen" data-settings-screen="' + name + '"' + (shown ? "" : " hidden") + ">" + html + "</div>";
  }
  // Fit to my reviews, in words: what it does, and the first gaps it gives
  // a new word now (FSRS's first stability per answer, in days).
  function fitNote(s) {
    var sched = window.RaumeStudy.flashcards.scheduling, own = sched.cleanFirstStabilities(s.fsrs_own_s0);
    var w = own || sched.DEFAULT_W.slice(0, 4);
    var days = function (x) { return x < 1 ? "under a day" : (Math.round(x * 10) / 10).toLocaleString() + (x === 1 ? " day" : " days"); };
    return [["Fit to my reviews", "Sets a new word’s first gaps from my own reviews, once " + sched.FIT_MIN_CARDS +
      " words have had a review a day or more later. Off, or until then, FSRS’s defaults."],
      [own && s.fsrs_fit_own !== false ? "First gaps now (mine)" : "First gaps now (FSRS’s defaults)",
        "Again " + days(w[0]) + " · Hard " + days(w[1]) + " · Good " + days(w[2]) + " · Easy " + days(w[3])]];
  }
  var SCHEDULE_FOOT = [
    ["Recall target", "A card comes back when the chance I still remember it falls to this. 90% is the default; higher means more reviews."],
    ["Longest gap", "The furthest ahead a card can go."],
    ["Spread out reviews", "Moves each review a day or so, so words learned together don’t all come back on one day."]];
  function scheduleValue(retention) { return Math.round(retention * 100) + "% recall"; }
  function renderSettings(panel, tab) {
    var s = getCache().settings;
    var k = getKanaFsrs();
    var screen = tab && tab !== "settings" ? tab : "settings";
    var rows = [].concat.apply([], DIRECTION_GROUPS.map(function (g) { return g[1]; }));
    var on = rows.filter(function (r) { var d = r[0]; return store.isOptInDirection(d) ? s.enabled_directions[d] === true : s.enabled_directions[d] !== false; }).length;
    var badge = window.RaumeStudy.flashcards.appBadge, backup = window.RaumeStudy.flashcards.backup;
    var appRows = pushRow("set-palette", "Palette", paletteName()) + (badge && badge.supported ? setSwitch("fcAppBadge", "Badge on the app icon", badge.isOn()) : "") +
      (backup && backup.available() ? pushRow("set-backup", "Back up & restore", lastBackupText(backup.lastBackupAt())) : "");
    panel.innerHTML =
      screenHtml("settings", screen === "settings",
        // What I change most sits here, its value in plain words; the
        // FSRS knobs stay one push away under Scheduling.
        setGroup("Study", pushRow("set-cards", "Card types", on + " of " + rows.length) +
          pushRow("set-answers", "Typing & timer", (store.answerInKana() ? "Kana" : "Romaji") + " · " + (store.cardSeconds() ? store.cardSeconds() + " seconds" : "no timer")) +
          setPick("fcNewPerDay", "New words a day", s.queue_new_cards_per_day, "perDay") +
          setPick("fcKanaNewPerDay", "New kana a day", k.new_per_day, "perDay")) +
        setGroup("Scheduling", pushRow("set-words", "Word cards", scheduleValue(s.fsrs_request_retention)) +
          pushRow("set-kana", "Kana cards", scheduleValue(k.fsrs_request_retention)),
          "When each card comes back: FSRS-6, one schedule for word cards and its own for kana.") +
        setGroup("App", appRows, badge && badge.supported
          ? [["Badge", "The number on raume’s icon: the cards Study now and Kana hold, recounted whenever raume is open."],
            ["On iPhone", "Needs notifications allowed; iOS asks once, when I turn it on."]] : "")) +
      screenHtml("set-cards", screen === "set-cards",
        DIRECTION_GROUPS.map(function (g) {
          return setGroup(g[0], g[1].map(function (r) { return directionRowHtml(r, s); }).join(""), g[2]);
        }).join("") +
        '<div class="fc-auth-error" id="fcDirError" hidden>At least one direction has to stay on.</div>') +
      screenHtml("set-answers", screen === "set-answers",
        setGroup("Typing", setSwitch("fcAnswerKana", "Type readings in kana", store.answerInKana()),
          [["Type readings in kana", "Cards that ask for a reading take kana: to eat → たべる, not taberu."],
            ["Typing", "Romaji turns into kana as I type, or I use a Japanese keyboard."]]) +
        setGroup("Timer", setPick("fcCardSeconds", "Time per card", store.cardSeconds(), "seconds") +
          setPick("fcKanaSeconds", "Time per kana", store.kanaSeconds(), "seconds"),
          [["Time per card", "A line under the toolbar runs down; at the end the answer shows and counts as a miss."],
            ["Written by hand", "Three times as long."], ["In the background", "The clock waits."]])) +
      screenHtml("set-words", screen === "set-words",
        setGroup("Schedule",
          setPick("fcRetention", "Recall target", Math.round(s.fsrs_request_retention * 100), "retention") +
          setPick("fcMaxInterval", "Longest gap", s.fsrs_maximum_interval, "interval") +
          setSwitch("fcFuzz", "Spread out reviews", s.fsrs_enable_fuzz) +
          setSwitch("fcFitOwn", "Fit to my reviews", s.fsrs_fit_own !== false),
          SCHEDULE_FOOT.concat(fitNote(s)))) +
      screenHtml("set-kana", screen === "set-kana",
        setGroup("Schedule",
          setPick("fcKanaRetention", "Recall target", Math.round(k.fsrs_request_retention * 100), "retention") +
          setPick("fcKanaMaxInterval", "Longest gap", k.fsrs_maximum_interval, "interval") +
          setSwitch("fcKanaFuzz", "Spread out reviews", k.fsrs_enable_fuzz),
          [["Kana", "Their own schedule, apart from word cards."]].concat(SCHEDULE_FOOT))) +
      screenHtml("set-palette", screen === "set-palette", paletteGroupHtml()) +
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
          fsrs_enable_fuzz: document.getElementById("fcFuzz").checked,
          fsrs_fit_own: document.getElementById("fcFitOwn").checked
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
      if (target.name === "fcPalette") {
        window.RaumeStudy.vocab.palette.set(target.value);
        panel.querySelector('[data-settings-push="set-palette"] .set-value').textContent = paletteName();
        return;
      }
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
    renderSettings: renderSettings,
    refreshRowMarks: refreshRowMarks, addWords: addWords, vocabState: vocabState
  };
})();
