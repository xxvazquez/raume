// The Customise page (RaumeStudy.customize) -- how the tables look and my
// own words, as iOS Settings lays such things out: one card of three rows
// (Vocabulary tables, Kanji tables, My words), each a pushed screen with
// "‹ back". Reached from Options › Customise (#customize); routing and
// show/hide live in js/vocab/interactions.js.
//
// The tables screens write through RaumeStudy.tableCustom (name, icon,
// colour, order, hidden), the same per-table store the table's ⋯ menu uses,
// so a change shows on the reference pages and in Practice, and
// syncs while signed in. They never touch the dataset.
//
// My words writes through RaumeStudy.customVocab (js/vocab/custom-vocab.js)
// instead -- my own rows and tables, which that module merges into
// RaumeStudy.data.vocabularyTables at render time.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.customize = (function () {
  "use strict";

  var shared = window.RaumeStudy.shared;
  var esc = shared.escapeHtml;
  var hostEl = null;
  var wired = false;
  var pendingFocus = null;
  // The screens pushed so far, root first: { v: "root" | "tables" | "table"
  // | "words" | "add" | "import" | "new" | "wtable" | "word", id, y } -- y is
  // where the screen under it was scrolled, restored on Back.
  var stack = [{ v: "root" }];
  // The tables screens' Edit mode: the grips show, rows stop opening.
  var editing = false;
  // A one-shot status line for Add a word / Import -- survives the re-render
  // that follows the mutation, then clears.
  var cvFlash = null;
  // One-shot: the skipped lines left in the import box after a partial import.
  var cvImportLeftover = null;
  // Imported words that don't match raume's tables, by row id. Kept on the
  // device so the list outlasts a reload until each word is fixed; an id
  // whose row isn't loaded (yet) stays until it is.
  var DIFFER_KEY = "raume-import-flags";
  var cvDiffer = (function () {
    try { var a = JSON.parse(localStorage.getItem(DIFFER_KEY) || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  })();
  function saveDiffer() {
    try {
      if (cvDiffer.length) localStorage.setItem(DIFFER_KEY, JSON.stringify(cvDiffer));
      else localStorage.removeItem(DIFFER_KEY);
    } catch (e) { /* private mode: the list lasts this visit */ }
  }
  // Which table Add a word / Import put things in -- kept across renders.
  var cvTarget = { add: "", import: "" };
  // Set around a change made here, so the store's onChange doesn't re-render
  // under it (the action re-renders, or patches, itself).
  var selfMutating = false;
  var cvEditError = null;
  var cvInfoVocabOpen = false;
  var cvInfoImportOpen = false;
  // A table's word search -- kept while I'm on that table's screen.
  var wordQuery = "";

  var SECTION_LABEL = { vocabulary: "Vocabulary", kanji: "Kanji" };

  function tc() { return window.RaumeStudy.tableCustom; }
  function cv() { return window.RaumeStudy.customVocab; }
  function V() { return window.RaumeStudy.vocab; }
  function tables() { return window.RaumeStudy.data.vocabularyTables || []; }
  function top() { return stack[stack.length - 1]; }

  var CHEV = shared.chevron("right", "set-chev");
  var UPDOWN_GLYPH = shared.chevron("updown");
  // A 6-dot grip, the standard "press here to drag" glyph (iOS's edit mode).
  // Drag it, or focus it and press Up / Down to move one step: a real button
  // labelled with where the item sits ("Reorder Drinks, 2 of 7").
  var DRAG_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="6" cy="4.5" r="1.3"/><circle cx="12" cy="4.5" r="1.3"/><circle cx="6" cy="9" r="1.3"/><circle cx="12" cy="9" r="1.3"/><circle cx="6" cy="13.5" r="1.3"/><circle cx="12" cy="13.5" r="1.3"/></svg>';
  function dragHandleHtml(kind, key, label, pos, count) {
    return '<button type="button" class="cz-drag-handle" data-move="' + kind + '" data-key="' + esc(String(key)) + '"' +
      ' aria-label="Reorder ' + esc(label) + ", " + pos + " of " + count + '" aria-keyshortcuts="ArrowUp ArrowDown"' +
      ' title="Drag to reorder, or use the Up and Down arrow keys">' + DRAG_ICON + "</button>";
  }
  var INFO_ICON = '<svg viewBox="0 0 18 18" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="9" r="7"/><path d="M9 8.4v4"/><circle cx="9" cy="5.6" r="1" fill="currentColor" stroke="none"/></svg>';
  function infoButtonHtml(key, open, label) {
    return '<button type="button" class="info-btn" data-info="' + key + '" aria-expanded="' +
      (open ? "true" : "false") + '" aria-controls="info-' + key + '" aria-label="' + esc(label) + '">' + INFO_ICON + "</button>";
  }
  function infoPanelHtml(key, open, innerHtml) {
    return '<div class="info-panel" id="info-' + key + '"' + (open ? "" : " hidden") + ">" + innerHtml + "</div>";
  }

  // Section (fixed: Vocabulary / Kanji) > category (custom order, then
  // A-Z) > table (custom order, then A-Z) -- the sequence the reference
  // pages and the table directory lay out in.
  function grouped(only) {
    var bySec = { vocabulary: [], kanji: [] };
    tables().forEach(function (t) { bySec[V().sectionOf(t.category)].push(t); });
    var out = [];
    ["vocabulary", "kanji"].forEach(function (sec) {
      if (only && sec !== only) return;
      var byCat = {};
      bySec[sec].forEach(function (t) {
        var c = t.category || "Tables";
        (byCat[c] = byCat[c] || []).push(t);
      });
      var names = V().orderedCategoryNames(Object.keys(byCat), sec);
      names.forEach(function (name, i) {
        out.push({ section: sec, name: name, pos: i + 1, count: names.length, tables: V().orderTables(name, byCat[name]) });
      });
    });
    return out;
  }

  function iconSlot(id) { return V().tableIconGlyph ? V().tableIconGlyph(id) : ""; }
  function titleOfTable(t) { return V().tableTitle ? V().tableTitle(t.id, t.title) : t.title; }
  function findTable(id) {
    if (id == null || id === "") return null;
    return tables().filter(function (t) { return String(t.id) === String(id); })[0] || null;
  }
  function findRow(id) {
    var hit = null;
    tables().some(function (t) {
      (t.rows || []).some(function (r) { if (r.__custom && r.id === id) { hit = { row: r, table: t }; } return !!hit; });
      return !!hit;
    });
    return hit;
  }
  function myRows(t) { return (t.rows || []).filter(function (r) { return r.__custom; }); }
  var LIST_GLYPH = '<svg class="si" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 7h12M6 12h12M6 17h8"/></svg>';
  function tableTileHtml(t) {
    var tile = V().tableTile ? V().tableTile(t.id, t.category) : "";
    var hasIcon = V().tableIconValue ? !!V().tableIconValue(t.id) : true;
    return '<span class="tpick-tile"' + (tile ? ' data-tile="' + esc(tile) + '"' : "") + ' aria-hidden="true">' +
      (hasIcon ? iconSlot(t.id) : LIST_GLYPH) + "</span>";
  }
  var countLabel = shared.plural;

  // The reverse of parseFurigana -- segments back to the single-line
  // "japanese(furigana),romaji,english" form Add a word / Import use, so
  // editing a word starts from the text I'd type to add it.
  // A multi-kanji segment (a whole-word reading, or an older row) comes back
  // in [ ], so it parses again unchanged.
  function segmentsToText(jp) {
    return (jp || []).map(function (s) {
      if (!s.kanji) return s.text || "";
      return s.kanji + (s.kanji.length > 1 ? "[" + s.reading + "]" : "(" + s.reading + ")");
    }).join("");
  }
  function rowText(r) {
    return r.forms
      ? segmentsToText(r.forms[0].jp) + " / " + segmentsToText(r.forms[1].jp) + ", " + r.forms[0].romaji + " / " + r.forms[1].romaji + ", " + r.english
      : segmentsToText(r.jp) + ", " + r.romaji + ", " + r.english;
  }

  // ---- screen chrome ------------------------------------------------------
  // Every screen: "‹ back" (the root's leaves Customise), then its large
  // title. `trailing` sits at the back row's trailing edge (Edit / Done).
  var BACK_LABEL = { root: "Customise", words: "My words", "import": "Import a list" };
  function backLabel() {
    var under = stack[stack.length - 2];
    if (under.v === "tables") return SECTION_LABEL[under.id] + " tables";
    if (under.v === "wtable") { var t = findTable(under.id); return t ? titleOfTable(t) : "Back"; }
    return BACK_LABEL[under.v] || "Back";
  }
  var BACK_ICON = shared.BACK_ICON;
  function chromeHtml(title, opts) {
    opts = opts || {};
    var back = stack.length === 1
      ? (V().utilityBackHtml ? V().utilityBackHtml() : "")
      : '<button type="button" class="fc-back cz-back">' + BACK_ICON + esc(backLabel()) + "</button>";
    if (opts.trailing) back = '<div class="cz-nav">' + back + opts.trailing + "</div>";
    return back + '<div class="cz-intro"><h1>' + esc(title) + (opts.info || "") + "</h1>" + (opts.infoPanel || "") + "</div>";
  }
  // A row that pushes a screen (iOS Settings' › row): label, a quiet value,
  // the chevron.
  function pushRow(go, id, label, value) {
    return '<button type="button" class="set-row set-push" data-go="' + go + '"' + (id != null ? ' data-id="' + esc(String(id)) + '"' : "") + ">" +
      "<span>" + esc(label) + "</span>" + (value != null ? '<span class="set-value">' + esc(String(value)) + "</span>" : "") + CHEV + "</button>";
  }

  // ---- root ---------------------------------------------------------------
  function rootHtml() {
    var n = { vocabulary: 0, kanji: 0 }, words = 0;
    tables().forEach(function (t) {
      n[V().sectionOf(t.category)]++;
      words += myRows(t).length;
    });
    return chromeHtml("Customise") +
      '<div class="help-card set-card">' +
      pushRow("tables", "vocabulary", "Vocabulary tables", n.vocabulary) +
      pushRow("tables", "kanji", "Kanji tables", n.kanji) +
      (cv() ? pushRow("words", null, "My words", words) : "") +
      "</div>";
  }

  // ---- a section's tables -------------------------------------------------
  // The reference's own categories as grey group headers over a card of
  // 44pt rows (tile · name · "Hidden" · ›). Edit swaps each › for a grip and
  // gives a category with neighbours one in its header; Done ends it.
  function tablesHtml(sec) {
    var groups = grouped(sec);
    var hiddenOf = function (id) { return !!(tc() && tc().isHidden && tc().isHidden(id)); };
    var body = groups.map(function (g) {
      var rows = g.tables.map(function (t, i) {
        var name = titleOfTable(t);
        var inner = tableTileHtml(t) + '<span class="tpick-name">' + esc(name) + "</span>" +
          (hiddenOf(t.id) ? '<span class="set-value">Hidden</span>' : "");
        return '<li class="cz-row' + (hiddenOf(t.id) ? " cz-row-hidden" : "") + '" data-table-id="' + esc(String(t.id)) + '">' +
          (editing
            ? '<div class="tpick-row">' + inner + dragHandleHtml("table", t.id, name, i + 1, g.tables.length) + "</div>"
            : '<button type="button" class="tpick-row" data-go="table" data-id="' + esc(String(t.id)) + '">' + inner + CHEV + "</button>") +
          "</li>";
      }).join("");
      return '<section class="cz-group" data-category="' + esc(g.name) + '">' +
        '<h3 class="help-head cz-group-head"><span class="cz-group-name">' + esc(g.name) + "</span>" +
        (editing && g.count > 1 ? dragHandleHtml("category", g.name, g.name, g.pos, g.count) : "") + "</h3>" +
        '<ul class="tpick-list cz-list">' + rows + "</ul></section>";
    }).join("");
    var canResetOrder = tc() && tc().hasCustomOrder();
    return chromeHtml(SECTION_LABEL[sec] + " tables", {
      trailing: '<button type="button" class="' + (editing ? "done-btn" : "fc-titlebar-btn") + ' cz-edit" aria-pressed="' + editing + '">' + (editing ? "Done" : "Edit") + "</button>"
    }) +
      '<div class="cz-section-body" data-section="' + sec + '">' + body + "</div>" +
      // Reset order: an action row under the lists it resets, in the tint.
      (canResetOrder ? '<div class="help-card set-card-actions cz-card"><button type="button" class="set-row set-action cz-reset-order">Reset order</button></div>' : "");
  }

  // ---- one table ----------------------------------------------------------
  function tableHtml(t) {
    var custom = tc() ? tc().entry(t.id) : {};
    var named = tc() ? tc().nameOf(t.id) : "";
    var hidden = !!(tc() && tc().isHidden && tc().isHidden(t.id));
    var sec = V().sectionOf(t.category);
    return chromeHtml(titleOfTable(t)) +
      '<div class="help-card set-card">' +
      '<label class="set-row cz-name-row"><span>Name</span>' +
      '<input type="text" class="cv-edit-input cz-name" maxlength="40" autocomplete="off" data-table="' + esc(String(t.id)) + '"' +
      ' placeholder="' + esc(t.title) + '" value="' + esc(named || t.title) + '"></label>' +
      '<button type="button" class="set-row set-push cz-icon-row" data-icon="' + esc(String(t.id)) + '">' +
      "<span>Icon and colour</span>" + tableTileHtml(t) + CHEV + "</button>" +
      "</div>" +
      '<div class="help-card set-card cz-card">' +
      '<label class="set-row"><span>Show in ' + SECTION_LABEL[sec] + "</span>" +
      '<input type="checkbox" switch class="set-switch cz-show" data-table="' + esc(String(t.id)) + '"' + (hidden ? "" : " checked") + "></label>" +
      "</div>" +
      '<div class="help-card set-card-actions cz-card"><button type="button" class="set-row set-action cz-restore" data-table="' + esc(String(t.id)) + '"' +
      (custom.icon || custom.name || custom.color ? "" : " disabled") + "><span>Restore original</span></button></div>";
  }

  // ---- my words -----------------------------------------------------------
  // Tables holding words of mine (or my own empty tables), in page order.
  function myTables() {
    var out = [];
    grouped().forEach(function (g) {
      g.tables.forEach(function (t) { if (t.__custom || myRows(t).length) out.push(t); });
    });
    return out;
  }
  function wordsHtml() {
    var signedIn = !!(cv() && cv().isSignedIn());
    var mine = myTables();
    return chromeHtml("My words", {
      info: infoButtonHtml("vocab", cvInfoVocabOpen, "About my words"),
      infoPanel: infoPanelHtml("vocab", cvInfoVocabOpen,
        "<p>Words in any table, or in tables of my own." + (signedIn ? "" : " Signing in on Practice syncs them and lets me make tables.") + "</p>" +
        '<div class="help-card set-card">' + formatRow("A reading after each kanji", "お茶(ちゃ)") + formatRow("A word read as a whole", "今日[きょう]") + "</div>")
    }) +
      '<div class="help-card set-card">' +
      pushRow("add", null, "Add a word") + pushRow("import", null, "Import a list") +
      (signedIn ? pushRow("new", null, "New table") : "") + "</div>" +
      '<h3 class="help-head">Words I’ve added</h3>' +
      (mine.length
        ? '<ul class="tpick-list cv-my-tables">' + mine.map(function (t) {
            return '<li><button type="button" class="tpick-row" data-go="wtable" data-id="' + esc(String(t.id)) + '">' + tableTileHtml(t) +
              '<span class="tpick-name">' + esc(titleOfTable(t)) + '</span><span class="set-value">' + countLabel(myRows(t).length, "word", "words") + "</span>" + CHEV + "</button></li>";
          }).join("") + "</ul>"
        : '<div class="help-card set-card"><p class="fc-st-note">None yet.</p></div>');
  }

  // Table / Into table: a pop-up row (the table's tile, its name, ⌃⌄)
  // opening the searchable table sheet below.
  function targetId(kind) {
    var t = findTable(cvTarget[kind]);
    if (t) return String(t.id);
    var g = grouped()[0];
    return g && g.tables[0] ? String(g.tables[0].id) : "";
  }
  function targetButton(kind, label) {
    var t = findTable(targetId(kind));
    var name = t ? titleOfTable(t) : "No tables";
    return '<div class="cv-field"><span aria-hidden="true">' + esc(label) + "</span>" +
      '<button type="button" class="cv-table-btn" data-kind="' + kind + '" data-value="' + esc(t ? String(t.id) : "") + '"' +
      ' aria-haspopup="dialog" aria-label="' + esc(label + ": " + name) + '">' +
      (t ? tableTileHtml(t) : "") + '<span class="cv-table-name">' + esc(name) + "</span>" +
      '<span class="cv-table-chev">' + UPDOWN_GLYPH + "</span></button></div>";
  }
  function addHtml() {
    return chromeHtml("Add a word") +
      '<div class="cv-card">' + targetButton("add", "Table") +
      '<label class="cv-field"><span>Word</span>' +
      '<input type="text" class="cv-add-input" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="帰(かえ)る, kaeru, to return, N5"></label>' +
      '<div class="cv-preview" hidden></div>' +
      '<div class="cv-add-actions"><button type="button" class="fc-btn fc-btn-primary fc-btn-block cv-add-btn">Add word</button>' +
      '<span role="status" aria-live="polite">' + flashHtml("add") + "</span></div></div>";
  }
  // A label and its example, as the list's rows.
  function formatRow(label, example) {
    return '<div class="set-row cv-format-row"><span>' + label + '</span><code lang="ja">' + example + "</code></div>";
  }
  // The line format, shown rather than told: a word a row under its four
  // columns, what the row shows in grey below it.
  function formatCard(fourth, examples) {
    return '<div class="help-card set-card"><div class="set-row cv-format-cols cv-format-heads"><span>Japanese</span><span>Romaji</span><span>English</span><span>' + fourth + "</span></div>" +
      examples.map(function (e) {
        var jp = e[0].split(" / ").map(function (w) { return "<b>" + w + "</b>"; }).join(" / ");
        return '<div class="set-row cv-format-cols"><span lang="ja">' + jp + "</span><span>" + e[1] + "</span><span>" + e[2] + "</span><span>" + e[3] + "</span><small>" + e[4] + "</small></div>";
      }).join("") + "</div>";
  }
  function importFormatHtml() {
    return '<h3 class="help-head">Typed: one word per line, commas between</h3>' + formatCard("Level", [
      ["食(た)べ物(もの)", "tabemono", "food", "N5", "A reading after each kanji; the level is optional"],
      ["今日[きょう]", "kyou", "today", "", "A word read as a whole takes [ ]"],
      ["帰(かえ)る / 帰(かえ)ります", "kaeru / kaerimasu", "to return, to go home", "", "A verb can bring its polite form"]
    ]) + '<h3 class="help-head">Pasted from a spreadsheet</h3>' + formatCard("Lessons", [
      ["水(みず)", "mizu", "water", "2, 4", "Only pasted cells can bring lessons"]
    ]);
  }
  function importHtml() {
    return chromeHtml("Import a list", {
      info: infoButtonHtml("import", cvInfoImportOpen, "Import format"),
      infoPanel: infoPanelHtml("import", cvInfoImportOpen,
        importFormatHtml())
    }) +
      '<div class="cv-card">' + targetButton("import", "Into table") +
      '<textarea class="cv-import-text" rows="5" spellcheck="false" placeholder="茄(な)子(す),nasu,aubergine&#10;食(た)べ物(もの),tabemono,food,N5&#10;今日[きょう],kyou,today">' + esc(cvImportLeftover || "") + "</textarea>" +
      '<div class="cv-add-actions">' +
      '<button type="button" class="fc-btn fc-btn-primary fc-btn-block cv-import-btn">Import</button>' +
      '<label class="cv-file-btn">Choose a .csv / .txt file…<input type="file" class="cv-import-file" accept=".csv,.txt,text/csv,text/plain"></label></div>' + flashHtml("import") + "</div>" + differHtml() + unlevelledHtml();
  }
  // The flagged words still differing, checked afresh on every render: one
  // fixed here or on its edit screen drops off the list.
  function differRows() {
    if (!cv() || !cvDiffer.length) return [];
    var byId = {};
    cv().customRows().forEach(function (r) { byId[r.id] = r; });
    var rows = cvDiffer.map(function (id) { return byId[id]; }).filter(Boolean);
    var notes = cv().compareWithBuiltIn(rows.map(function (r) {
      return { segments: r.jp, romaji: r.romaji, english: r.english, verb: r.verb, jlpt: r.jlpt };
    }));
    var out = rows.map(function (r, i) { return { row: r, notes: notes[i] }; }).filter(function (d) { return d.notes.length; });
    var still = out.map(function (d) { return d.row.id; });
    // A missing row was deleted -- unless no rows have loaded yet.
    var loaded = rows.length || cv().customRows().length;
    var kept = cvDiffer.filter(function (id) { return byId[id] ? still.indexOf(id) !== -1 : !loaded; });
    if (kept.length !== cvDiffer.length) { cvDiffer = kept; saveDiffer(); }
    return out;
  }
  function wordRowHtml(r, what, cls) {
    return '<li class="cv-owned-row">' +
      '<button type="button" class="cv-owned-open" data-go="word" data-id="' + esc(r.id) + '">' +
      '<span class="cv-owned-main"><span class="cv-owned-jp jpword" lang="ja">' + V().jpGroupedHtml(r.jp || [], { plain: true }) + "</span>" +
      '<span class="cv-owned-ro">' + esc(r.romaji) + "</span></span>" +
      '<span class="cv-owned-en' + (cls ? " " + cls : "") + '">' + esc(what) + "</span>" + CHEV + "</button></li>";
  }
  // The words just imported that no list has a level for, each opening its
  // edit screen to set one; a level set there (or imported) takes the word
  // off. Sentences aren't listed.
  var cvImported = [];
  function unlevelledHtml() {
    var rows = cvImported.map(findRow).filter(function (hit) {
      return hit && !hit.row.jlpt && !cv().isSentence(hit.row.jp);
    }).map(function (hit) { return hit.row; });
    if (!rows.length) return "";
    return '<h3 class="help-head cv-bare-head">' + countLabel(rows.length, "word", "words") + " without a JLPT level</h3>" +
      '<ul class="help-card cv-owned-list cv-bare-list">' + rows.map(function (r) { return wordRowHtml(r, r.english); }).join("") + "</ul>";
  }
  // A row each, like My words: the word, its romaji and what differs; it
  // opens the edit screen, which offers Use raume's. Under the card, one
  // action row each for the whole list.
  function differHtml() {
    var list = differRows();
    if (!list.length) return "";
    var fixable = list.filter(function (d) { return d.notes.twin; }).length;
    return '<h3 class="help-head">' + countLabel(list.length, "word doesn’t", "words don’t") + " match raume’s tables</h3>" +
      '<ul class="help-card cv-owned-list cv-differ-list">' + list.map(function (d) {
        return wordRowHtml(d.row, d.notes.join("; "), "cv-differ-what");
      }).join("") + "</ul>" +
      '<div class="help-card set-card-actions cz-card">' +
      (fixable ? '<button type="button" class="set-row set-action cv-use-raume-all">Use raume’s for ' + countLabel(fixable, "word", "words") + "</button>" : "") +
      '<button type="button" class="set-row set-action cv-keep-mine">Keep mine</button></div>';
  }
  // The edit screen of a word on that list: what differs, under the field.
  function differOf(id) {
    var hit = null;
    differRows().forEach(function (d) { if (d.row.id === id) hit = d; });
    return hit;
  }
  function useRaume(ids, then) {
    var byId = {};
    differRows().forEach(function (d) { byId[d.row.id] = d; });
    quietly(function () {
      ids.forEach(function (id) {
        var d = byId[id];
        if (!d || !d.notes.twin) return;
        var fix = cv().builtInAsParsed(d.notes.twin);
        // A verb keeps its own polite form when raume's row has none.
        if (!fix.verb && d.row.verb) fix.verb = d.row.verb;
        try { cv().updateRow(id, fix); } catch (e) { shared.failNotice("Couldn’t update that word", e); }
      });
    });
    (then || render)();
  }
  // A form's action is the screen's one primary button, trailing its toolbar
  // row (as a table's screen carries Study), never a row of its own under the
  // form.
  function primaryHtml(cls, label, row) {
    return '<button type="button" class="fc-btn fc-btn-primary fc-btn-block ' + cls + '"' +
      (row ? ' data-row="' + esc(row) + '"' : "") + ">" + esc(label) + "</button>";
  }
  function newTableHtml() {
    return chromeHtml("New table", { trailing: primaryHtml("cv-new-btn", "Create table") }) +
      '<div class="cv-card">' +
      '<label class="cv-field"><span>Name</span><input type="text" class="cv-new-title" maxlength="60" autocomplete="off" placeholder="e.g. Restaurant phrases"></label>' +
      categoryFieldHtml("cv-new-cat", "") + "</div>";
  }

  // A table's words: a search field, the words as one card of rows (each
  // opens its edit screen; swipe left to delete), then -- for a table of
  // my own -- its Category and Delete table.
  // Found as the reference search finds a word: as written, by its reading
  // in either kana, by romaji however it's spelt (kohi, kōhī), by meaning.
  function wordMatcher(query) {
    var kr = window.RaumeStudy.kanaRomaji, q = kr.foldWidth(query).trim().toLowerCase();
    var kana = shared.foldKana(q), ro = kr.foldRomaji(q);
    function has(text, part) { return !!part && text.indexOf(part) !== -1; }
    return function (r) {
      if (!q || r.english.toLowerCase().indexOf(q) !== -1) return true;
      return (r.forms || [r]).some(function (f) {
        var jp = f.jp || [];
        function spelt(part) { return shared.foldKana(jp.map(function (s) { return s[part] || s.text || s.p || ""; }).join("")); }
        return has(spelt("kanji"), kana) || has(spelt("reading"), kana) || has(kr.foldRomaji(f.romaji), ro);
      });
    };
  }
  function wordRowsHtml(t) {
    var q = wordQuery.trim(), rows = myRows(t).filter(wordMatcher(wordQuery));
    if (!rows.length) return '<div class="help-card set-card"><p class="fc-st-note">' + (q ? "No matches." : "No words in this table yet.") + "</p></div>";
    return '<ul class="help-card cv-owned-list">' + rows.map(function (r) {
      return '<li class="cv-owned-row">' +
        '<button type="button" class="cv-owned-open" data-go="word" data-id="' + esc(r.id) + '">' +
        '<span class="cv-owned-main"><span class="cv-owned-jp jpword" lang="ja">' + V().jpGroupedHtml(r.jp || [], { plain: true }) +
        (r.forms ? " / " + V().jpGroupedHtml(r.forms[1].jp || [], { plain: true }) : "") + "</span>" +
        '<span class="cv-owned-ro">' + esc(r.romaji + (r.forms ? " / " + r.forms[1].romaji : "")) + "</span></span>" +
        '<span class="cv-owned-en">' + esc(r.english) + "</span>" + CHEV + "</button>" +
        // What a swipe left presses (shared.swipeRows).
        '<button type="button" class="cv-del-row" data-row="' + esc(r.id) + '" hidden>Delete</button></li>';
    }).join("") + "</ul>";
  }
  // The reference search's own magnifier (interactions.js), so every field
  // draws the same glyph.
  var SEARCH_GLYPH = '<svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M12.2 12.2 16 16"/></svg>';
  function wtableHtml(t) {
    return chromeHtml(titleOfTable(t)) +
      (myRows(t).length
        ? '<label class="tpick-search-field cz-search"><span class="tpick-search-glyph">' + SEARCH_GLYPH + "</span>" +
          '<input type="search" class="tpick-search cv-owned-search" placeholder="Search" aria-label="Search these words" autocomplete="off" spellcheck="false" value="' + esc(wordQuery) + '"></label>'
        : "") +
      '<div class="cv-owned-list-wrap">' + wordRowsHtml(t) + "</div>" +
      (t.__custom
        ? '<div class="cv-card cz-card">' + categoryFieldHtml("cv-cat-input", t.category, t.id) + "</div>" +
          '<div class="help-card set-card-actions cz-card"><button type="button" class="set-row set-action cz-danger cv-del-table" data-table="' + esc(t.id) + '">Delete table</button></div>'
        : "");
  }
  function wordHtml(hit) {
    var differ = cvDiffer.indexOf(hit.row.id) !== -1 ? differOf(hit.row.id) : null;
    var missing = !!differ && /^not in /.test(differ.notes[0]); // the whole message, not a difference
    return chromeHtml("Edit word", { trailing: primaryHtml("cv-edit-save", "Save", hit.row.id) }) +
      '<div class="cv-card">' +
      '<label class="cv-field"><span>Word</span>' +
      '<input type="text" class="cv-edit-input cv-word-input" data-row="' + esc(hit.row.id) + '" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" value="' + esc(rowText(hit.row)) + '"></label>' + levelFieldHtml(hit.row) +
      (cvEditError ? '<div class="cv-preview cv-preview-bad">' + esc(cvEditError) + "</div>" : "") + "</div>" +
      (differ ? '<p class="list-foot cv-differ-foot">' + (missing ? "" : "Doesn’t match raume’s tables: ") + '<span class="cv-differ-what">' + esc(missing ? "Not in raume’s tables" : differ.notes.join("; ")) + "</span></p>" : "") +
      '<div class="help-card set-card-actions cz-card">' +
      (differ && differ.notes.twin ? '<button type="button" class="set-row set-action cv-use-raume" data-row="' + esc(hit.row.id) + '">Use raume’s</button>' : "") +
      '<button type="button" class="set-row set-action cz-danger cv-del-word" data-row="' + esc(hit.row.id) + '">Delete word</button></div>';
  }

  // Category: where a table of mine shows up -- a pop-up row of the
  // Vocabulary categories, plus New category… which opens a name field. Not
  // the Kanji section's -- it holds kanji, not words.
  var NEW_CAT = "__new";
  function categoryNames() {
    var seen = {}, names = [];
    tables().forEach(function (t) {
      var c = t.category;
      if (c && !/^N\d Kanji$/.test(c) && !seen[c]) { seen[c] = true; names.push(c); }
    });
    return names.sort(function (a, b) { return shared.compareText(a, b); });
  }
  function categoryFieldHtml(cls, current, tableId) {
    var cur = current || "";
    var opt = function (n) { return '<option value="' + esc(n) + '"' + (n === cur ? " selected" : "") + ">" + esc(n) + "</option>"; };
    return '<label class="cv-field cv-cat-field"><span>Category</span>' +
      '<span class="cv-select"><select class="' + cls + '"' + (tableId != null ? ' data-table="' + esc(tableId) + '"' : "") + ">" +
      (cur ? "" : '<option value="" disabled selected>Choose…</option>') +
      '<optgroup label="Vocabulary">' + categoryNames().map(opt).join("") + "</optgroup>" +
      '<option value="' + NEW_CAT + '">New category…</option>' +
      '</select><span class="cv-table-chev">' + UPDOWN_GLYPH + "</span></span></label>" +
      '<label class="cv-field cv-cat-new" hidden><span>New category name</span>' +
      '<input type="text" class="cv-cat-name" maxlength="60" autocomplete="off" placeholder="e.g. At Home"' +
      (tableId != null ? ' data-table="' + esc(tableId) + '"' : "") + "></label>";
  }
  function categoryValue(select) {
    if (select.value !== NEW_CAT) return select.value;
    var name = select.closest(".cv-cat-field").nextElementSibling.querySelector(".cv-cat-name");
    return name ? name.value.trim() : "";
  }

  // ---- the table sheet ----------------------------------------------------
  // Where Add a word / Import put things: a searchable sheet -- with a
  // couple of hundred tables a native picker is too long to scroll and
  // can't be typed into. Cancel + title, a search field (a table's name or
  // its category's), Recent (the last few picked on this device), then
  // every table under its category in the reference's order.
  var RECENT_KEY = "raume-table-picker-recent";
  var RECENT_MAX = 4;
  var CHECK_GLYPH = shared.CHECK_GLYPH;
  var recent = null; // in memory too, for when storage is unavailable
  function loadRecent() {
    if (recent) return recent;
    try {
      var a = JSON.parse(window.localStorage.getItem(RECENT_KEY) || "[]");
      recent = Array.isArray(a) ? a.map(String) : [];
    } catch (e) { recent = []; }
    return recent;
  }
  function rememberRecent(id) {
    recent = [id].concat(loadRecent().filter(function (x) { return x !== id; })).slice(0, RECENT_MAX);
    try { window.localStorage.setItem(RECENT_KEY, JSON.stringify(recent)); } catch (e) {}
  }
  function pickerRowsHtml(list, selected) {
    return '<ul class="tpick-list">' + list.map(function (t) {
      var on = String(t.id) === selected;
      return '<li><button type="button" class="tpick-row" data-id="' + esc(String(t.id)) + '"' + (on ? ' aria-current="true"' : "") + ">" +
        tableTileHtml(t) + '<span class="tpick-name">' + esc(titleOfTable(t)) + "</span>" +
        (on ? '<span class="tpick-check">' + CHECK_GLYPH + '<span class="visually-hidden">Selected</span></span>' : "") +
        "</button></li>";
    }).join("") + "</ul>";
  }
  function pickerBodyHtml(query, selected) {
    var q = query.trim().toLowerCase();
    var out = "";
    if (!q) {
      var rec = loadRecent().map(findTable).filter(Boolean);
      if (rec.length) out += '<h3 class="tpick-cat">Recent</h3>' + pickerRowsHtml(rec, selected);
    }
    var any = false;
    grouped().forEach(function (g) {
      var catHit = !!q && g.name.toLowerCase().indexOf(q) !== -1;
      var list = g.tables.filter(function (t) { return !q || catHit || titleOfTable(t).toLowerCase().indexOf(q) !== -1; });
      if (!list.length) return;
      any = true;
      out += '<h3 class="tpick-cat">' + esc(g.name) + "</h3>" + pickerRowsHtml(list, selected);
    });
    if (!any) out = '<p class="tpick-empty">No tables match “' + esc(query.trim()) + "”.</p>";
    return out;
  }
  function openTablePicker(host, kind) {
    var selected = targetId(kind);
    var s = shared.openSheet({ className: "tpick", bodyClass: "tpick-open", html: '<div class="tpick-scrim"></div>' +
      '<div class="tpick-sheet" role="dialog" aria-modal="true" aria-labelledby="tpickTitle" tabindex="-1">' +
      '<div class="tpick-head"><button type="button" class="tpick-cancel">Cancel</button>' +
      '<h2 class="tpick-title" id="tpickTitle">' + (kind === "import" ? "Import into" : "Add to") + "</h2><span></span></div>" +
      '<label class="tpick-search-field"><span class="tpick-search-glyph">' + SEARCH_GLYPH + "</span>" +
      '<input type="search" class="tpick-search" placeholder="Search" aria-label="Search tables" autocomplete="off" spellcheck="false" enterkeyhint="go"></label>' +
      '<div class="tpick-body">' + pickerBodyHtml("", selected) + "</div></div>" });
    var root = s.host, close = s.close;
    var body = root.querySelector(".tpick-body");
    var search = root.querySelector(".tpick-search");
    function pick(id) {
      cvTarget[kind] = id;
      rememberRecent(id);
      // Swap just the pop-up row -- a full render() would wipe a word or a
      // list already typed beside it.
      var label = kind === "import" ? "Into table" : "Table";
      host.querySelectorAll('.cv-table-btn[data-kind="' + kind + '"]').forEach(function (b) { b.parentNode.outerHTML = targetButton(kind, label); });
      s.opener = host.querySelector('.cv-table-btn[data-kind="' + kind + '"]');
      close();
    }
    root.querySelector(".tpick-cancel").addEventListener("click", close);
    body.addEventListener("click", function (e) {
      var row = e.target.closest && e.target.closest(".tpick-row");
      if (row) pick(row.dataset.id);
    });
    search.addEventListener("input", function () { body.innerHTML = pickerBodyHtml(search.value, selected); body.scrollTop = 0; });
    // Return takes the first match, so a typed name is one keystroke away.
    search.addEventListener("keydown", function (e) {
      if (e.key !== "Enter") return;
      e.preventDefault();
      var first = body.querySelector(".tpick-row");
      if (first) pick(first.dataset.id);
    });
    // Open on the current table. A pointer device types straight away; on
    // touch the search field is one tap, so the keyboard doesn't cover the
    // list before I've seen it.
    var cur = body.querySelectorAll('.tpick-row[aria-current="true"]');
    if (cur.length && cur[cur.length - 1].scrollIntoView) cur[cur.length - 1].scrollIntoView({ block: "center" });
    if (window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches) search.focus();
    else root.querySelector(".tpick-sheet").focus({ preventScroll: true });
  }

  // The same sheet, several at once (the Dashboard's tables): All tables on
  // top, then JLPT levels, Recent and each category -- only the tables in
  // `opts.ids` -- a ✓ per chosen row, and Done to apply. Unticking the last
  // choice, or ticking every table, is All. A class table's lessons
  // (`opts.lessons`: [{ id, nums }]) sit under the levels, one row each:
  // ticking a lesson stands in for its whole table, and ticking the table
  // clears its lessons. `opts.selected`: table ids, "jlpt:N" and
  // "lesson:<table>:<n>"; `opts.onDone(list)` gets the new list ([] = All).
  function levelName(n) { return n ? "N" + n + " words" : "Words not on the JLPT lists"; }
  function multiRowHtml(id, inner, on) {
    return '<li><button type="button" class="tpick-row" data-id="' + esc(id) + '" aria-pressed="' + (on ? "true" : "false") + '">' + inner +
      (on ? '<span class="tpick-check">' + CHECK_GLYPH + "</span>" : "") + "</button></li>";
  }
  function openTablesSheet(opts) {
    var allowed = {};
    (opts.ids || []).forEach(function (id) { allowed[String(id)] = true; });
    var chosen = {};
    (opts.selected || []).forEach(function (id) { chosen[String(id)] = true; });
    var levels = opts.levels || [], lessonTables = opts.lessons || [];
    function bodyHtml(query) {
      var q = query.trim().toLowerCase(), out = "", any = false;
      var none = !Object.keys(chosen).length;
      if (!q) out += '<ul class="tpick-list tpick-all">' + multiRowHtml("", '<span class="tpick-tile" aria-hidden="true">' + LIST_GLYPH + '</span><span class="tpick-name">All tables</span>', none) + "</ul>";
      var lv = levels.filter(function (n) { return !q || levelName(n).toLowerCase().indexOf(q) !== -1; });
      if (lv.length) {
        any = true;
        out += '<h3 class="tpick-cat">JLPT level</h3><ul class="tpick-list">' + lv.map(function (n) {
          return multiRowHtml("jlpt:" + n, '<span class="tpick-tile tpick-level" aria-hidden="true">' + (n ? "N" + n : "–") + '</span><span class="tpick-name">' + esc(levelName(n)) + "</span>", chosen["jlpt:" + n]);
        }).join("") + "</ul>";
      }
      lessonTables.forEach(function (lt) {
        var t = findTable(lt.id), name = t ? titleOfTable(t) : "";
        var nums = lt.nums.filter(function (n) { return !q || ("lesson " + n).indexOf(q) !== -1 || name.toLowerCase().indexOf(q) !== -1; });
        if (!nums.length) return;
        any = true;
        out += '<h3 class="tpick-cat">' + esc(lessonTables.length > 1 ? name + " lessons" : "Lessons") + '</h3><ul class="tpick-list">' + nums.map(function (n) {
          var id = "lesson:" + lt.id + ":" + n;
          return multiRowHtml(id, '<span class="tpick-tile tpick-level" aria-hidden="true">' + esc(n) + '</span><span class="tpick-name">Lesson ' + esc(n) + "</span>", chosen[id]);
        }).join("") + "</ul>";
      });
      function rows(list) {
        return '<ul class="tpick-list">' + list.map(function (t) {
          var id = String(t.id);
          return multiRowHtml(id, tableTileHtml(t) + '<span class="tpick-name">' + esc(titleOfTable(t)) + "</span>", chosen[id]);
        }).join("") + "</ul>";
      }
      if (!q) {
        var rec = loadRecent().map(findTable).filter(function (t) { return t && allowed[String(t.id)]; });
        if (rec.length) out += '<h3 class="tpick-cat">Recent</h3>' + rows(rec);
      }
      grouped().forEach(function (g) {
        var catHit = !!q && g.name.toLowerCase().indexOf(q) !== -1;
        var list = g.tables.filter(function (t) {
          return allowed[String(t.id)] && (!q || catHit || titleOfTable(t).toLowerCase().indexOf(q) !== -1);
        });
        if (!list.length) return;
        any = true;
        out += '<h3 class="tpick-cat">' + esc(g.name) + "</h3>" + rows(list);
      });
      if (!any && q) out = '<p class="tpick-empty">No tables match “' + esc(query.trim()) + "”.</p>";
      return out;
    }
    var s = shared.openSheet({ className: "tpick", bodyClass: "tpick-open", html: '<div class="tpick-scrim"></div>' +
      '<div class="tpick-sheet" role="dialog" aria-modal="true" aria-labelledby="tpickTitle" tabindex="-1">' +
      '<div class="tpick-head"><button type="button" class="tpick-cancel">Cancel</button>' +
      '<h2 class="tpick-title" id="tpickTitle">' + esc(opts.title || "Tables") + "</h2>" +
      '<button type="button" class="tpick-cancel done-btn tpick-done">Done</button></div>' +
      '<label class="tpick-search-field"><span class="tpick-search-glyph">' + SEARCH_GLYPH + "</span>" +
      '<input type="search" class="tpick-search" placeholder="Search" aria-label="Search tables" autocomplete="off" spellcheck="false" enterkeyhint="done"></label>' +
      '<div class="tpick-body">' + bodyHtml("") + "</div></div>" });
    var root = s.host, close = s.close;
    var body = root.querySelector(".tpick-body");
    var search = root.querySelector(".tpick-search");
    function done() {
      var list = Object.keys(chosen);
      var tablesOn = list.filter(function (id) { return id.indexOf("jlpt:") !== 0 && id.indexOf("lesson:") !== 0; });
      // Every table ticked (and no level narrowing it) is All.
      if (tablesOn.length === Object.keys(allowed).length && tablesOn.length === list.length) list = [];
      tablesOn.forEach(rememberRecent);
      close();
      opts.onDone(list);
    }
    root.querySelector(".tpick-cancel").addEventListener("click", close);
    root.querySelector(".tpick-done").addEventListener("click", done);
    body.addEventListener("click", function (e) {
      var row = e.target.closest && e.target.closest(".tpick-row");
      if (!row) return;
      var id = row.dataset.id;
      if (!id) chosen = {};
      else if (chosen[id]) delete chosen[id];
      else {
        chosen[id] = true;
        // A lesson and its whole table never stand side by side.
        var m = /^lesson:(.+):[^:]+$/.exec(id);
        if (m) delete chosen[m[1]];
        else Object.keys(chosen).forEach(function (k) { if (k.indexOf("lesson:" + id + ":") === 0) delete chosen[k]; });
      }
      // Redraw in place: the list keeps its scroll and the tapped row stays put.
      var y = body.scrollTop;
      body.innerHTML = bodyHtml(search.value);
      body.scrollTop = y;
    });
    search.addEventListener("input", function () { body.innerHTML = bodyHtml(search.value); body.scrollTop = 0; });
    search.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); search.blur(); } });
    if (window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches) search.focus();
    else root.querySelector(".tpick-sheet").focus({ preventScroll: true });
  }

  // ---- navigation ---------------------------------------------------------
  function push(v, id) {
    stack.push({ v: v, id: id, y: window.scrollY || 0 });
    editing = false; cvEditError = null; cvFlash = null;
    if (v === "wtable") wordQuery = "";
    render(hostEl);
    window.scrollTo(0, 0);
  }
  function pop() {
    if (stack.length < 2) return;
    var gone = stack.pop();
    editing = false; cvEditError = null;
    render(hostEl);
    window.scrollTo(0, gone.y || 0);
  }

  // ---- drag-to-reorder ----------------------------------------------------
  // Pointer Events cover mouse, touch and pen in one path. Nothing reorders
  // in the DOM while dragging -- only a transform on the dragged item and
  // on the siblings it passes, from each one's rect taken once at
  // pointerdown (a page scroll mid-drag cancels out of the comparison). The
  // real reorder happens once, on drop, through tableCustom.
  var drag = null;
  var dragScrollFrame = null;
  var AUTOSCROLL_EDGE = 56;  // px from the viewport edge that starts auto-scroll
  var AUTOSCROLL_SPEED = 14; // px per animation frame at full deflection
  function dragTarget(handle) {
    var row = handle.closest(".cz-row");
    if (row) return { item: row, list: row.closest(".cz-list"), kind: "table" };
    var group = handle.closest(".cz-group");
    if (group) return { item: group, list: group.closest(".cz-section-body"), kind: "category" };
    return null;
  }
  function startDrag(handle, e) {
    if (drag) return; // one drag at a time
    var ctx = dragTarget(handle);
    if (!ctx || !ctx.list) return;
    var items = Array.prototype.slice.call(ctx.list.children);
    var origIndex = items.indexOf(ctx.item);
    if (origIndex < 0) return;
    var rects = items.map(function (el) {
      var r = el.getBoundingClientRect();
      return { top: r.top, height: r.height, center: r.top + r.height / 2 };
    });
    var next = rects[origIndex + 1], prev = rects[origIndex - 1];
    var slot = next ? next.top - rects[origIndex].top : (prev ? rects[origIndex].top - prev.top : rects[origIndex].height);
    drag = {
      handle: handle, item: ctx.item, list: ctx.list, kind: ctx.kind,
      items: items, rects: rects, origIndex: origIndex, newIndex: origIndex, slot: slot,
      startY: e.clientY, pointerId: e.pointerId, pointerY: e.clientY
    };
    ctx.item.classList.add("cz-dragging");
    document.body.classList.add("cz-drag-active");
    try { handle.setPointerCapture(e.pointerId); } catch (err) {}
  }
  function applyDragTransforms() {
    drag.items.forEach(function (el, i) {
      if (i === drag.origIndex) return;
      var shift = 0;
      if (drag.newIndex <= i && i < drag.origIndex) shift = drag.slot;
      else if (drag.origIndex < i && i <= drag.newIndex) shift = -drag.slot;
      el.style.transform = shift ? "translateY(" + shift + "px)" : "";
    });
  }
  function autoScrollTick() {
    if (dragScrollFrame != null || typeof window.requestAnimationFrame !== "function") return;
    dragScrollFrame = window.requestAnimationFrame(function () {
      dragScrollFrame = null;
      if (!drag) return;
      var y = drag.pointerY, h = window.innerHeight;
      if (y < AUTOSCROLL_EDGE) window.scrollBy(0, -AUTOSCROLL_SPEED * (1 - y / AUTOSCROLL_EDGE));
      else if (y > h - AUTOSCROLL_EDGE) window.scrollBy(0, AUTOSCROLL_SPEED * (1 - (h - y) / AUTOSCROLL_EDGE));
      else return;
      autoScrollTick();
    });
  }
  function updateDrag(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    drag.pointerY = e.clientY;
    var dy = e.clientY - drag.startY;
    drag.item.style.transform = "translateY(" + dy + "px)";
    var draggedCenter = drag.rects[drag.origIndex].center + dy;
    var newIndex = 0;
    drag.rects.forEach(function (r, i) { if (i !== drag.origIndex && r.center < draggedCenter) newIndex++; });
    if (newIndex !== drag.newIndex) { drag.newIndex = newIndex; applyDragTransforms(); }
    autoScrollTick();
  }
  function cssAttr(v) { return String(v).replace(/["\\]/g, "\\$&"); }
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    var d = drag; drag = null;
    if (dragScrollFrame != null) { window.cancelAnimationFrame(dragScrollFrame); dragScrollFrame = null; }
    try { d.handle.releasePointerCapture(e.pointerId); } catch (err) {}
    d.item.classList.remove("cz-dragging");
    document.body.classList.remove("cz-drag-active");
    d.items.forEach(function (el) { el.style.transform = ""; });
    if (d.newIndex === d.origIndex) return; // dropped where it started
    var order = d.items.slice();
    order.splice(d.origIndex, 1);
    order.splice(d.newIndex, 0, d.item);
    if (d.kind === "table") {
      pendingFocus = '.cz-row[data-table-id="' + cssAttr(d.item.dataset.tableId) + '"] .cz-drag-handle';
      tc().setTableOrder(d.item.closest(".cz-group").dataset.category, order.map(function (el) { return el.dataset.tableId; }));
    } else {
      pendingFocus = '.cz-group[data-category="' + cssAttr(d.item.dataset.category) + '"] .cz-drag-handle';
      tc().setCategoryOrder(d.list.dataset.section, order.map(function (el) { return el.dataset.category; }));
    }
  }
  // Up / Down on a focused grip: one step.
  function moveOne(list, item, dir) {
    var i = list.indexOf(item), j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return null;
    list.splice(i, 1);
    list.splice(j, 0, item);
    return list;
  }
  function moveTable(id, dir) {
    var t = findTable(id);
    if (!t) return;
    var cat = t.category || "Tables";
    var sameCat = tables().filter(function (x) { return (x.category || "Tables") === cat; });
    var ids = V().orderTables(cat, sameCat).map(function (x) { return String(x.id); });
    if (moveOne(ids, String(id), dir)) {
      pendingFocus = '.cz-row[data-table-id="' + cssAttr(id) + '"] .cz-drag-handle';
      tc().setTableOrder(cat, ids);
    }
  }
  function moveCategory(name, dir) {
    var sec = V().sectionOf(name);
    var names = grouped(sec).map(function (g) { return g.name; });
    if (moveOne(names, name, dir)) {
      pendingFocus = '.cz-group[data-category="' + cssAttr(name) + '"] .cz-drag-handle';
      tc().setCategoryOrder(sec, names);
    }
  }

  // ---- changes made here --------------------------------------------------
  // A change whose screen I patch (or re-render) myself, so the store's
  // onChange doesn't rebuild it mid-gesture.
  function quietly(fn) {
    selfMutating = true;
    try { fn(); } finally { selfMutating = false; }
  }
  function commitName(input) {
    var id = input.dataset.table, t = findTable(id);
    // The field starts on the current name; its shipped name (or nothing)
    // is no custom name at all.
    var name = input.value.trim() === (t ? t.title : "") ? "" : input.value;
    quietly(function () { tc().setName(id, name); });
    if (t && !input.value.trim()) input.value = t.title;
    // The title and Restore follow at once; the field keeps its focus.
    var h1 = hostEl.querySelector(".cz-intro h1");
    if (t && h1) h1.textContent = titleOfTable(t);
    var e = tc().entry(id), restore = hostEl.querySelector(".cz-restore");
    if (restore) restore.disabled = !(e.icon || e.name || e.color);
  }
  // Every word carries its JLPT level: the one typed, else looked up.
  function levelText(n) { return n ? "N" + n : "Not on the JLPT lists: end the line with N5 to N1"; }
  // The word lists, on the way as soon as a screen of my words opens. Once
  // they're here, words that had no level take theirs.
  function fillLevels() {
    cv().loadLists(function () {
      var n = 0;
      quietly(function () { n = cv().fillLevels(); });
      if (n && top().v === "wtable") render(hostEl);
      if (hostEl) updatePreview(hostEl);
    });
  }
  // JLPT level on a word's edit screen: None shows only while it has none.
  function levelFieldHtml(row) {
    var n = row.jlpt || 0;
    return '<label class="cv-field"><span>JLPT level</span><span class="cv-select"><select class="cv-level" data-was="' + n + '">' +
      (n ? "" : '<option value="0" selected>None</option>') +
      [5, 4, 3, 2, 1].map(function (l) { return '<option value="' + l + '"' + (l === n ? " selected" : "") + ">N" + l + "</option>"; }).join("") +
      '</select><span class="cv-table-chev">' + UPDOWN_GLYPH + "</span></span></label>";
  }
  function firstParsed(text) {
    var res = cv().parseImport(text);
    if (res.rows.length) return { row: res.rows[0] };
    return { error: (res.skipped[0] && res.skipped[0].reason) || "couldn’t read that line" };
  }
  function updatePreview(host) {
    var input = host.querySelector(".cv-add-input");
    var box = host.querySelector(".cv-preview");
    if (!input || !box) return;
    var val = input.value.trim();
    if (!val) { box.hidden = true; box.textContent = ""; return; }
    box.hidden = false;
    var p = firstParsed(val);
    if (p.error) { box.className = "cv-preview cv-preview-bad"; box.textContent = p.error; return; }
    box.className = "cv-preview";
    var verb = p.row.verb;
    box.innerHTML = '<span class="jpword" lang="ja">' + V().jpGroupedHtml(p.row.segments, { plain: true }) +
      (verb ? " / " + V().jpGroupedHtml(verb.jp, { plain: true }) : "") + "</span>" +
      '<span class="cv-preview-sep">·</span>' + esc(p.row.romaji + (verb ? " / " + verb.romaji : "")) +
      '<span class="cv-preview-sep">·</span>' + esc(p.row.english) +
      '<span class="cv-preview-sep">·</span>' + esc(levelText(cv().findLevel(p.row)));
  }
  function addWord(host) {
    var input = host.querySelector(".cv-add-input");
    if (!input) return;
    var p = firstParsed(input.value.trim());
    if (p.error) { cvFlash = { scope: "add", ok: false, text: p.error }; render(host); return; }
    var tableId = targetId("add");
    cvTarget.add = tableId;
    if (cv().duplicatesIn(tableId, [p.row])[0]) {
      cvFlash = { scope: "add", ok: false, text: "Already in this table." };
      render(host);
      return;
    }
    quietly(function () {
      try {
        cv().addRow(tableId, p.row);
        cvFlash = { scope: "add", ok: true, text: "Added." };
        input.value = "";
        pendingFocus = ".cv-add-input";
      } catch (err) {
        cvFlash = { scope: "add", ok: false, text: err.message || "Couldn’t add that word." };
      }
    });
    render(host);
  }
  function saveEdit(host, id) {
    var input = host.querySelector('.cv-word-input[data-row="' + id + '"]');
    if (!input) return;
    var p = firstParsed(input.value.trim());
    if (p.error) { cvEditError = p.error; render(host); return; }
    // Only a level I picked is mine; left alone, it's looked up.
    var level = host.querySelector(".cv-level");
    if (level && level.value !== level.dataset.was && p.row.jlpt == null) p.row.jlpt = Number(level.value);
    var ok = false;
    quietly(function () {
      try { cv().updateRow(id, p.row); ok = true; }
      catch (err) { cvEditError = err.message || "Couldn’t save that word."; }
    });
    if (ok) pop(); else render(host);
  }
  function deleteWord(id, thenPop) {
    var gone = cv().customRows().filter(function (r) { return r.id === id; });
    quietly(function () { cv().deleteRow(id); });
    if (thenPop) pop(); else render(hostEl);
    // One word goes at once, with Undo (as in Mail); a whole table asks first.
    shared.undoToast({ message: "Word deleted", onUndo: function () { cv().restoreRows(gone); } });
  }
  function createTable(host) {
    var title = host.querySelector(".cv-new-title");
    var catf = host.querySelector(".cv-new-cat");
    if (!title || !title.value.trim()) { if (title) title.focus(); return; }
    var name = title.value, category = catf ? categoryValue(catf) : "";
    if (catf && !category) { (catf.value === NEW_CAT ? catf.closest(".cv-cat-field").nextElementSibling.querySelector("input") : catf).focus(); return; }
    var made = null;
    quietly(function () {
      try { made = cv().createTable(name, category); }
      catch (err) { shared.notice("Couldn’t make the table", err.message); }
    });
    if (!made) return;
    // The new table is where Add a word / Import put things next, and its
    // screen replaces the form.
    cvTarget.add = cvTarget.import = made.id;
    stack.pop();
    push("wtable", made.id);
  }
  function readImportFile(host, fileInput) {
    var file = fileInput.files && fileInput.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var ta = host.querySelector(".cv-import-text");
      if (ta) ta.value = String(reader.result || "");
    };
    reader.readAsText(file);
  }
  function runImport(host) {
    var ta = host.querySelector(".cv-import-text");
    if (!ta) return;
    var res = cv().parseImport(ta.value);
    // Every word that parsed, checked against raume's own rows: a class
    // table's copy should match them (spelling, English, romaji).
    var flagged = cv().compareWithBuiltIn(res.rows).map(function (notes) { return notes.length > 0; });
    var tableId = targetId("import");
    cvTarget.import = tableId;
    var dupe = cv().duplicatesIn(tableId, res.rows);
    // A word the table has already still takes the lessons and the
    // level the list gives it.
    var known = res.rows.filter(function (r, i) { return dupe[i] && (r.lessons || r.jlpt); });
    res.rows.forEach(function (r, i) {
      if (dupe[i]) res.skipped.push({ line: r.line, raw: r.raw, reason: "already in this table", dupe: true });
    });
    var knownFlagged = res.rows.filter(function (r, i) { return dupe[i] && flagged[i]; });
    flagged = flagged.filter(function (f, i) { return !dupe[i]; });
    res.rows = res.rows.filter(function (r, i) { return !dupe[i]; });
    res.skipped.sort(function (a, b) { return a.line - b.line; });
    quietly(function () {
      var added = 0, filed = 0;
      if (res.rows.length) {
        try {
          var made = cv().addRows(tableId, res.rows);
          added = made.length;
          cvImported = made.map(function (r) { return r.id; });
          made.forEach(function (r, i) { if (flagged[i]) cvDiffer.push(r.id); });
        }
        catch (err) { cvFlash = { scope: "import", error: err.message }; return; }
      }
      if (known.length) {
        filed = cv().addLessons(tableId, known);
        var filedRaw = {};
        known.forEach(function (r) { filedRaw[r.raw] = true; });
        res.skipped = res.skipped.filter(function (s) { return !(s.dupe && filedRaw[s.raw]); });
      }
      // A word the table had already is listed too when it doesn't match.
      var keyOf = function (r) { return segmentsToText(r.jp) + "|" + r.romaji; };
      cv().customRows().forEach(function (r) {
        if (r.tableId !== tableId || cvDiffer.indexOf(r.id) !== -1) return;
        if (knownFlagged.some(function (k) {
          return segmentsToText(k.segments) + "|" + k.romaji === keyOf(r) && shared.shareMeaning(k.english, r.english);
        })) cvDiffer.push(r.id);
      });
      saveDiffer();
      cvFlash = { scope: "import", added: added, filed: filed, skipped: res.skipped };
      // Leave only the rows that need fixing in the box (not the ones the
      // table already has).
      if (added || filed || res.skipped.some(function (s) { return s.dupe; })) {
        cvImportLeftover = res.skipped.filter(function (s) { return !s.dupe; }).map(function (s) { return s.raw; }).join("\n");
      }
      pendingFocus = ".cv-import-text";
    });
    render(host);
    var n = differRows().length;
    if (n) {
      shared.notice(countLabel(n, "word doesn’t", "words don’t") + " match raume’s tables",
        "They’re added, and listed under Import with what differs. Use raume’s takes raume’s spelling, romaji, English and JLPT level; tap a word to edit it, or Keep mine to leave them as they are.");
    }
  }
  function flashHtml(scope) {
    if (!cvFlash || cvFlash.scope !== scope) return "";
    if (scope === "add") return '<span class="cv-add-msg ' + (cvFlash.ok ? "cv-add-msg-ok" : "cv-add-msg-bad") + '">' + esc(cvFlash.text) + "</span>";
    if (cvFlash.error) return '<div class="cv-import-result cv-import-result-bad">' + esc(cvFlash.error) + "</div>";
    var n = cvFlash.added, sk = cvFlash.skipped || [];
    var out = '<div class="cv-import-result"><strong>' + countLabel(n, "word", "words") + " added.</strong>";
    if (cvFlash.filed) out += " " + countLabel(cvFlash.filed, "word", "words") + " already here updated with the list’s lessons or JLPT level.";
    if (sk.length) {
      out += '<p class="cv-skip-head">' + sk.length + (sk.length === 1 ? " row skipped:" : " rows skipped:") + "</p><ul class=\"cv-skip-list\">" +
        sk.map(function (s) { return '<li><span class="cv-skip-reason">' + esc(s.reason) + '</span> <span class="cv-skip-raw">' + esc(s.raw) + "</span></li>"; }).join("") + "</ul>";
    }
    return out + "</div>";
  }

  // ---- events -------------------------------------------------------------
  // Swipe one of my words left to Delete it (shared.swipeRows).
  shared.swipeRows({
    rows: "#customizePage .cv-owned-row",
    action: function (row) {
      var btn = row.querySelector(".cv-del-row");
      return btn ? { label: "Delete", tone: "destructive", button: btn } : null;
    }
  });
  function wire(host) {
    host.addEventListener("click", function (e) {
      var t = e.target.closest ? e.target : null;
      if (!t) return;
      if (t.closest(".cz-back")) { pop(); return; }
      var go = t.closest("[data-go]");
      if (go) { push(go.dataset.go, go.dataset.id); return; }
      if (t.closest(".cz-edit")) { editing = !editing; render(host); return; }
      if (t.closest(".cz-drag-handle")) { e.preventDefault(); return; } // reorder runs off pointer events / arrow keys
      var tableBtn = t.closest(".cv-table-btn");
      if (tableBtn) { openTablePicker(host, tableBtn.dataset.kind); return; }
      var icon = t.closest(".cz-icon-row");
      if (icon && V().openTableIconPicker) { V().openTableIconPicker(icon.dataset.icon, icon); return; }
      var restore = t.closest(".cz-restore");
      if (restore && tc()) { tc().clear(restore.dataset.table); return; }
      var info = t.closest(".info-btn");
      if (info) {
        if (info.dataset.info === "vocab") cvInfoVocabOpen = !cvInfoVocabOpen;
        else cvInfoImportOpen = !cvInfoImportOpen;
        pendingFocus = '.info-btn[data-info="' + info.dataset.info + '"]';
        render(host);
        return;
      }
      // Reset order undoes every move at once, so it asks first.
      if (t.closest(".cz-reset-order") && tc()) {
        shared.confirmSheet({
          title: "Reset the order?",
          message: "Every table and category goes back to its original place. Names, icons and hidden tables stay as they are.",
          confirm: "Reset Order",
          onConfirm: function () { if (tc()) tc().resetOrder(); }
        });
        return;
      }
      if (t.closest(".cv-add-btn")) { cv().loadLists(function () { addWord(host); }); return; }
      if (t.closest(".cv-new-btn")) { createTable(host); return; }
      if (t.closest(".cv-import-btn")) { cv().loadLists(function () { runImport(host); }); return; }
      var useOne = t.closest(".cv-use-raume");
      if (useOne) { useRaume([useOne.dataset.row], pop); return; }
      if (t.closest(".cv-use-raume-all")) { useRaume(cvDiffer.slice()); return; }
      if (t.closest(".cv-keep-mine")) { cvDiffer = []; saveDiffer(); render(host); return; }
      var editSave = t.closest(".cv-edit-save");
      if (editSave) { saveEdit(host, editSave.dataset.row); return; }
      var delRow = t.closest(".cv-del-row");
      if (delRow && cv()) { deleteWord(delRow.dataset.row, false); return; }
      var delWord = t.closest(".cv-del-word");
      if (delWord && cv()) { deleteWord(delWord.dataset.row, true); return; }
      var delTable = t.closest(".cv-del-table");
      if (delTable && cv()) {
        var tableId = delTable.dataset.table;
        shared.confirmSheet({
          title: "Delete this table?",
          message: "Every word in it goes too. This can’t be undone.",
          confirm: "Delete Table",
          onConfirm: function () { quietly(function () { cv().deleteTable(tableId); }); pop(); }
        });
      }
    });
    host.addEventListener("keydown", function (e) {
      if ((e.key === "ArrowUp" || e.key === "ArrowDown") && e.target.classList.contains("cz-drag-handle")) {
        e.preventDefault();
        var step = e.key === "ArrowUp" ? -1 : 1;
        if (e.target.dataset.move === "table") moveTable(e.target.dataset.key, step);
        else moveCategory(e.target.dataset.key, step);
        return;
      }
      if (e.key !== "Enter") return;
      if (e.target.classList.contains("cz-name")) { e.preventDefault(); e.target.blur(); }
      else if (e.target.classList.contains("cv-add-input")) { e.preventDefault(); cv().loadLists(function () { addWord(host); }); }
      else if (e.target.classList.contains("cv-word-input")) { e.preventDefault(); saveEdit(host, e.target.dataset.row); }
    });
    host.addEventListener("input", function (e) {
      if (e.target.classList.contains("cv-add-input")) updatePreview(host);
      if (e.target.classList.contains("cv-owned-search")) {
        // Only the list changes, so the field keeps its focus.
        wordQuery = e.target.value;
        var wrap = host.querySelector(".cv-owned-list-wrap"), t = findTable(top().id);
        if (wrap && t) wrap.innerHTML = wordRowsHtml(t);
      }
    });
    host.addEventListener("change", function (e) {
      var el = e.target;
      // A committed rename (blur / Return) -- "change", not "input", so it
      // doesn't write (and sync) on every keystroke.
      if (el.classList.contains("cz-name")) { commitName(el); return; }
      if (el.classList.contains("cz-show") && tc()) { quietly(function () { tc().setHidden(el.dataset.table, !el.checked); }); return; }
      if (el.classList.contains("cv-import-file")) { readImportFile(host, el); return; }
      if (el.classList.contains("cv-cat-input") || el.classList.contains("cv-new-cat")) {
        var isNew = el.value === NEW_CAT;
        var nameField = el.closest(".cv-cat-field").nextElementSibling;
        nameField.hidden = !isNew;
        if (isNew) { nameField.querySelector("input").focus(); return; }
      }
      var catSel = el.classList.contains("cv-cat-input") ? el
        : el.classList.contains("cv-cat-name") && el.dataset.table
          ? el.closest(".cv-cat-new").previousElementSibling.querySelector("select") : null;
      if (catSel && cv()) {
        var catName = categoryValue(catSel);
        if (catName) { try { cv().setTableCategory(catSel.dataset.table, catName); } catch (err) { shared.notice("Couldn’t move the table", err.message); } }
      }
    });
    host.addEventListener("pointerdown", function (e) {
      var handle = e.target.closest && e.target.closest(".cz-drag-handle");
      if (!handle || (e.pointerType === "mouse" && e.button !== 0)) return;
      e.preventDefault();
      startDrag(handle, e);
    });
    document.addEventListener("pointermove", updateDrag);
    document.addEventListener("pointerup", endDrag);
    document.addEventListener("pointercancel", endDrag);
    // A change from elsewhere (the table's ⋯ menu, a sync) redraws the
    // screen I'm on -- only while Customise is showing.
    function refresh() {
      if (selfMutating || !hostEl || document.body.dataset.activePage !== "customize") return;
      render(hostEl);
    }
    if (tc()) tc().onChange(refresh);
    if (cv()) cv().onChange(refresh);
  }

  // ---- render -------------------------------------------------------------
  function screenHtml() {
    // A screen whose table or word has gone (deleted here or elsewhere)
    // steps back to the one under it.
    for (;;) {
      var s = top();
      if (s.v === "root") return rootHtml();
      if (s.v === "tables") return tablesHtml(s.id);
      if (s.v === "words" && cv()) return wordsHtml();
      if (s.v === "add" && cv()) return addHtml();
      if (s.v === "import" && cv()) return importHtml();
      if (s.v === "new" && cv()) return newTableHtml();
      var t = (s.v === "table" || s.v === "wtable") ? findTable(s.id) : null;
      if (s.v === "table" && t) return tableHtml(t);
      if (s.v === "wtable" && t && (t.__custom || myRows(t).length)) return wtableHtml(t);
      var hit = s.v === "word" && cv() ? findRow(s.id) : null;
      if (hit) return wordHtml(hit);
      stack.pop();
    }
  }
  // What I've typed and not saved outlives a redraw of the same screen (its
  // ⓘ, a sync, an error). Clearing a field first lets it go.
  var TYPED = [".cv-add-input", ".cv-import-text", ".cv-new-title", ".cv-word-input"];
  var drawn = null;
  function typedText(host) {
    return TYPED.map(function (sel) {
      var f = host.querySelector(sel);
      return f && f.value !== f.defaultValue ? { sel: sel, value: f.value } : null;
    }).filter(Boolean);
  }
  function render(host) {
    host = host || hostEl;
    if (!host) return;
    hostEl = host;
    var typed = typedText(host), was = drawn, html = screenHtml();
    drawn = top().v + "|" + (top().id || "");
    host.innerHTML = html;
    if (drawn === was) typed.forEach(function (t) {
      var f = host.querySelector(t.sel);
      if (f && !(t.sel === ".cv-import-text" && cvImportLeftover !== null)) f.value = t.value;
    });
    host.dataset.screen = top().v;
    if (cv() && /^(words|add|import|wtable|word)$/.test(top().v)) fillLevels();
    cvFlash = null; cvImportLeftover = null; // one-shot -- consumed above
    if (!wired) { wire(host); wired = true; }
    if (pendingFocus) {
      var el = host.querySelector(pendingFocus);
      if (el) el.focus({ preventScroll: true });
      pendingFocus = null;
    }
  }
  // Opening Customise starts at its first screen.
  function open(host) {
    stack = [{ v: "root" }];
    editing = false;
    render(host);
  }

  return { render: render, open: open, openTablesSheet: openTablesSheet, tableTileHtml: function (t) { return tableTileHtml(t); }, levelName: levelName };
})();
