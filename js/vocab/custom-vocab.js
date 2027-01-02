// Custom vocabulary -- the reader's own words and tables, layered over the
// Git-only dataset the same way js/vocab/table-custom.js layers icons/names.
//
// Two ways in: a single row added to any table, or a whole table of my own
// (signed-in only). Bulk import parses a paste / CSV in the format
//   japanese(furigana),romaji,english
// where every kanji carries its own reading in ( ) straight after it --
// "帰(かえ)る", "お茶(ちゃ)", "食(た)べ物(もの)", "人(にん)参(じん)" -- so
// each reading sits over exactly its kanji. A word read only as a whole
// (今日, 大人, 一人) takes its reading in [ ] after all its kanji: "今日[きょう]".
// A verb can come with its polite form, both columns split by " / ":
//   帰(かえ)る / 帰(かえ)ります,kaeru / kaerimasu,to go home
// Pasted from a spreadsheet (tab-separated), a fourth column may name the
// class lessons a word belongs to -- "3", "2, 4", "L2 L4" -- which a table's
// screen can then filter by (interactions.js).
// Any line may end in a JLPT level, N5 to N1, as its last column. Without one
// the word takes raume's own level, else the JLPT word lists' (findLevel).
//
// Storage: Supabase is authoritative. Signed in, localStorage is only a
// read-through cache of the custom_tables / custom_rows tables; as a guest the
// localStorage key IS the record (rows only -- no custom tables without an
// account). Guest rows migrate up to the account on first sign-in, like guest
// flashcard progress. The dataset in data/vocabulary.js is never touched; a
// custom row is merged into RaumeStudy.data.vocabularyTables at render time as
// an ordinary type:"word" row with a "cv-"-prefixed permanent id, so every
// downstream feature (search, print, furigana, speech, flashcards, FSRS) sees
// it as just another word. See the load-order comment in index.html.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.customVocab = (function () {
  "use strict";

  var GUEST_KEY = "raume-custom-vocab-guest-v1";
  var CACHE_KEY = "raume-custom-vocab-cache-v1";
  // Only for a stored table that somehow has no category -- every table is
  // filed under a category its owner picked.
  var DEFAULT_CATEGORY = "Other";

  // A kanji (CJK ideograph) plus the iteration marks that behave like one
  // inside a word (時々 -> ときどき is a single run).
  var IDEOGRAPH = /[々-〇一-鿿豈-﫿]/;
  var KANA_ONLY = /^[぀-ヿーｦ-ﾟ]+$/;
  var JP_SCRIPT = /[぀-ヿ㐀-䶿一-鿿豈-﫿ｦ-ﾟ々-〇]/;

  var cache = null;
  var loadedKey = null;
  var listeners = [];
  // Set by the flashcards bootstrap once auth resolves: { addRows, deleteRows,
  // addTable, deleteTable } -> thin Supabase writes. Non-null means signed in.
  var remote = null;

  function isSignedIn() { return !!remote; }
  // Signed in as far as this device knows: its login is still stored, though
  // the account hasn't answered yet (launch, or offline with a login to
  // renew). supabase-js keeps it under this name and removes it on sign-out.
  // Without this my own tables were missing at launch until the sync landed.
  function loginStored() {
    var url = (window.RaumeStudy.config || {}).url, m = /^https?:\/\/([^.\/:]+)/.exec(url || "");
    try { return !!m && !!window.localStorage.getItem("sb-" + m[1] + "-auth-token"); } catch (e) { return false; }
  }
  var fromAccount = loginStored(); // which copy is in use; setRemote settles it
  function key() { return fromAccount ? CACHE_KEY : GUEST_KEY; }

  function blank() { return { tables: [], rows: [] }; }

  function cleanSegments(segs) {
    return (Array.isArray(segs) ? segs : []).map(function (s) {
      if (s && typeof s.kanji === "string" && typeof s.reading === "string") return { kanji: s.kanji, reading: s.reading };
      if (s && typeof s.text === "string") return { text: s.text };
      if (s && typeof s.p === "string") return { text: s.p }; // a particle marked in raume's row: plain text in mine
      return null;
    }).filter(Boolean);
  }
  // The class lessons a word of my own was taught in: whole numbers 1-99,
  // each once, in order -- or none at all.
  function cleanLessons(v) {
    if (!Array.isArray(v)) return null;
    var seen = {}, out = [];
    v.forEach(function (n) {
      n = Number(n);
      if (n >= 1 && n <= 99 && Math.floor(n) === n && !seen[n]) { seen[n] = true; out.push(n); }
    });
    return out.length ? out.sort(function (a, b) { return a - b; }) : null;
  }
  // A JLPT level, 5 (N5) to 1 (N1); anything else is 0, none.
  function cleanLevel(v) { v = Number(v); return v >= 1 && v <= 5 && Math.floor(v) === v ? v : 0; }
  // A verb of my own carries its polite form too, like the built-in verbs:
  // verb = { jp: the -masu form's segments, romaji, verbClass }.
  var VERB_CLASSES = { godan: 1, ichidan: 1, irregular: 1 };
  function cleanVerb(v) {
    if (!v || typeof v !== "object" || !VERB_CLASSES[v.verbClass]) return null;
    var jp = cleanSegments(v.jp), romaji = String(v.romaji || "").trim();
    return jp.length && romaji ? { jp: jp, romaji: romaji, verbClass: v.verbClass } : null;
  }

  // A category merged away since the table was made reads as its new name.
  function renamedCategory(name) {
    var tc = window.RaumeStudy.tableCustom;
    return tc && tc.categoryName ? tc.categoryName(name) : name;
  }
  // Ids go into attributes and selectors unescaped (data-table="…",
  // href="#table-…"), so one read back from storage, the account or a
  // restored file must be a plain id: raume's own ("fruit", "ct-<uuid>").
  var SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;
  function sanitize(obj) {
    if (!obj || typeof obj !== "object") return blank();
    var tables = (Array.isArray(obj.tables) ? obj.tables : []).filter(function (t) {
      return t && typeof t.id === "string" && SAFE_ID.test(t.id) && typeof t.title === "string";
    }).map(function (t) {
      return {
        id: t.id,
        title: String(t.title).slice(0, 60),
        category: (typeof t.category === "string" && t.category.trim()) ? renamedCategory(t.category.trim().slice(0, 60)) : DEFAULT_CATEGORY,
        sort: Number(t.sort) || 0
      };
    });
    var rows = (Array.isArray(obj.rows) ? obj.rows : []).filter(function (r) {
      return r && typeof r.id === "string" && SAFE_ID.test(r.id) && typeof r.tableId === "string" && SAFE_ID.test(r.tableId) &&
        Array.isArray(r.jp) && typeof r.romaji === "string" && typeof r.english === "string";
    }).map(function (r) {
      var row = { id: r.id, tableId: r.tableId, jp: cleanSegments(r.jp), romaji: String(r.romaji), english: String(r.english), sort: Number(r.sort) || 0 };
      var verb = cleanVerb(r.verb);
      if (verb) row.verb = verb;
      var lessons = cleanLessons(r.lessons);
      if (lessons) row.lessons = lessons;
      var level = cleanLevel(r.jlpt);
      if (level) row.jlpt = level;
      return row;
    }).filter(function (r) { return r.jp.length && r.romaji && r.english; });
    return { tables: tables, rows: rows };
  }
  function load() {
    var k = key();
    if (cache && loadedKey === k) return cache;
    try {
      var raw = window.localStorage.getItem(k);
      cache = sanitize(raw ? JSON.parse(raw) : null);
    } catch (e) { cache = blank(); }
    loadedKey = k;
    return cache;
  }
  function readGuest() {
    try { return sanitize(JSON.parse(window.localStorage.getItem(GUEST_KEY) || "null")); }
    catch (e) { return blank(); }
  }
  // The guest words each account has already taken in (id lists by user id):
  // one the account lacks after that was deleted, here or on another device,
  // so it isn't sent again. The guest's own copy stays as it is.
  var MOVED_KEY = "raume-custom-vocab-moved-v1";
  function movedGuests() {
    try { return JSON.parse(window.localStorage.getItem(MOVED_KEY)) || {}; } catch (e) { return {}; }
  }
  function userId() {
    var fc = window.RaumeStudy.flashcards, ops = fc && fc.dataOps, u = ops && ops.currentUser && ops.currentUser();
    return u ? u.id : null;
  }
  function persist() {
    window.RaumeStudy.shared.keep(key(), JSON.stringify(load()));
  }
  [GUEST_KEY, CACHE_KEY].forEach(function (k) {
    window.RaumeStudy.shared.onOtherWindow(k, function () { if (loadedKey === k) { cache = null; loadedKey = null; refreshApp(); } });
  });
  function announce() { listeners.forEach(function (fn) { try { fn(); } catch (e) {} }); }
  function onChange(fn) { if (typeof fn === "function") listeners.push(fn); }

  var uuid = window.RaumeStudy.shared.uuid;

  // ---- parsing ----------------------------------------------------------

  // "帰(かえ)る" -> [{kanji:"帰",reading:"かえ"},{text:"る"}]; "今日[きょう]"
  // -> [{kanji:"今日",reading:"きょう"}].
  // Returns { segments } or { error: "<why>" }.
  function parseFurigana(input) {
    var str = window.RaumeStudy.shared.composeText(input).trim().replace(/（/g, "(").replace(/）/g, ")")
      .replace(/［/g, "[").replace(/］/g, "]");
    if (!str) return { error: "no Japanese given" };
    var segments = [], buf = "", i = 0;
    function flush() { if (buf) { segments.push({ text: buf }); buf = ""; } }
    while (i < str.length) {
      var ch = str[i];
      if (IDEOGRAPH.test(ch)) {
        var run = "";
        while (i < str.length && IDEOGRAPH.test(str[i])) { run += str[i]; i++; }
        var open = str[i], shut = open === "[" ? "]" : ")";
        if (open !== "(" && open !== "[") {
          return { error: run.length > 1
            ? 'each kanji needs its own reading in ( ): ' + run.split("").join("(…)") + "(…)"
            : 'kanji "' + run + '" needs its reading in ( ) right after it' };
        }
        if (open === "(" && run.length > 1) {
          return { error: 'each kanji needs its own reading in ( ): ' + run.split("").join("(…)") +
            '(…) -- or [ ] for a word read only as a whole' };
        }
        var close = str.indexOf(shut, i + 1);
        if (close === -1) return { error: "unclosed " + open + " " + shut + ' after "' + run + '"' };
        var reading = str.slice(i + 1, close).trim();
        // Two readings ("よん / し") are one cell: each side must be kana.
        if (!reading || !reading.split(/\s*[\/／]\s*/).every(function (r) { return KANA_ONLY.test(r); })) return { error: 'the reading for "' + run + '" must be kana' };
        flush();
        segments.push({ kanji: run, reading: reading });
        i = close + 1;
      } else if (ch === "(" || ch === "[") {
        return { error: ch + (ch === "(" ? " )" : " ]") + " reading with no kanji before it" };
      } else {
        buf += ch; i++;
      }
    }
    flush();
    if (!segments.length) return { error: "no Japanese given" };
    var joined = segments.map(function (s) { return s.kanji || s.text; }).join("");
    if (!JP_SCRIPT.test(joined)) return { error: "no Japanese script -- did you paste the columns in the right order?" };
    return { segments: segments };
  }

  // "食(た)べる / 食(た)べます" with "taberu / tabemasu": a verb and its polite
  // form. Its group follows from the pair -- する / 来る are irregular, a る
  // verb whose ます form just swaps the る is a ru-verb, the rest u-verbs
  // (帰る -> 帰ります says u-verb, which the plain form alone can't).
  function plainOf(segs) { return segs.map(function (s) { return s.kanji || s.text || s.p || ""; }).join(""); }
  function verbClassOf(plain, polite) {
    if ((/する$/.test(plain) && /します$/.test(polite)) ||
        (/(くる|来る)$/.test(plain) && /(きます|来ます)$/.test(polite))) return "irregular";
    if (/る$/.test(plain) && polite === plain.slice(0, -1) + "ます") return "ichidan";
    return "godan";
  }
  function parseVerbPair(jpText, roText) {
    var jps = jpText.split(/\s*[\/／]\s*/), ros = roText.split(/\s*\/\s*/);
    if (jps.length !== 2 || ros.length !== 2) return null;
    var a = parseFurigana(jps[0]), b = parseFurigana(jps[1]);
    if (a.error) return a;
    if (b.error) return b;
    if (!/ます$/.test(plainOf(b.segments)) || !/masu$/i.test(ros[1])) return { error: "a verb pair is its plain form, then its ます form" };
    return { segments: a.segments, romaji: ros[0], verb: { jp: b.segments, romaji: ros[1], verbClass: verbClassOf(plainOf(a.segments), plainOf(b.segments)) } };
  }

  // "3", "2, 4", "L2 L4", "Lesson 3" -> [2, 4]; anything else (a note in
  // that column) -> null.
  function lessonsOf(cell) {
    if (!/^(lessons?|l)?\s*\d+(\s*[,;\/&\s]\s*(l|lesson)?\s*\d+)*$/i.test(String(cell || "").trim())) return null;
    return cleanLessons(String(cell).match(/\d+/g));
  }
  function isRomajiUsable(s) {
    var fc = window.RaumeStudy.flashcards;
    var fn = fc && fc.vocabIndex && fc.vocabIndex.isRomajiUsable;
    return fn ? fn(s) : !/[぀-ヿ㐀-鿿]/.test(String(s || ""));
  }
  function stripQuotes(s) {
    s = String(s == null ? "" : s).trim();
    if (s.length >= 2 && s.charAt(0) === '"' && s.charAt(s.length - 1) === '"') s = s.slice(1, -1).replace(/""/g, '"');
    return s.trim();
  }

  // A paste / CSV, one record per non-blank line, three columns:
  // japanese(furigana),romaji,english. English may contain commas, so only the
  // first two commas split -- romaji and the furigana field never carry one.
  // A line with tabs in it (cells copied from a spreadsheet) splits on its
  // tabs instead, and there a fourth cell of lesson numbers ("3", "2, 4",
  // "L2 L4") files the word under those lessons. A last column of N5 … N1
  // is the word's JLPT level, whichever way the line is split.
  // Returns { rows:[{segments,romaji,english,lessons?,jlpt?}], skipped:[{line,raw,reason}] }.
  var LEVEL_CELL = /^"?\s*(?:JLPT\s*)?N\s?(\d)\s*"?$/i;
  function parseImport(text) {
    var out = { rows: [], skipped: [] };
    window.RaumeStudy.shared.composeText(text).split(/\r?\n/).forEach(function (raw, idx) {
      var line = raw.trim();
      if (!line) return;
      var sep = line.indexOf("\t") !== -1 ? "\t" : ",";
      var c1 = line.indexOf(sep);
      var c2 = c1 === -1 ? -1 : line.indexOf(sep, c1 + 1);
      if (c1 === -1 || c2 === -1) {
        out.skipped.push({ line: idx + 1, raw: line, reason: "needs three columns, separated by commas" });
        return;
      }
      var jp = stripQuotes(line.slice(0, c1));
      var ro = stripQuotes(line.slice(c1 + 1, c2));
      var cells = line.slice(c2 + 1).split(sep === "\t" ? "\t" : /,(?=[^,]*$)/); // a comma line: all but its last column, then that
      var level = null;
      cells = cells.filter(function (cell, i) {
        var m = i > 0 && LEVEL_CELL.exec(cell.trim());
        if (m && !level) level = m;
        return !m;
      });
      if (sep === ",") cells = [cells.join(",")];
      var en = stripQuotes(cells[0]); // a spreadsheet's further columns aren't the English
      var lessons = sep === "\t" ? lessonsOf(stripQuotes(cells[1] || "")) : null;
      if (jp.toLowerCase() === "japanese" && ro.toLowerCase() === "romaji" && /^english(,|$)/i.test(en)) return;
      if (!jp || !ro || !en) {
        out.skipped.push({ line: idx + 1, raw: line, reason: "a column is empty" });
        return;
      }
      if (level && !cleanLevel(level[1])) {
        out.skipped.push({ line: idx + 1, raw: line, reason: "the JLPT level goes from N5 to N1" });
        return;
      }
      // A slash outside the brackets splits a verb pair; one inside them
      // is two readings of one word (九(きゅう / く)).
      var pair = /[\/／]/.test(jp.replace(/[(（\[［][^)）\]］]*[)）\]］]/g, "")) ? parseVerbPair(jp, ro) : null;
      var fp = pair || parseFurigana(jp);
      if (fp.error) { out.skipped.push({ line: idx + 1, raw: line, reason: fp.error }); return; }
      if (!isRomajiUsable(ro)) {
        out.skipped.push({ line: idx + 1, raw: line, reason: "the romaji column has Japanese characters in it" });
        return;
      }
      var parsed = { segments: fp.segments, romaji: pair ? pair.romaji : ro, english: en, line: idx + 1, raw: line };
      if (pair) parsed.verb = pair.verb;
      if (lessons) parsed.lessons = lessons;
      if (level) parsed.jlpt = cleanLevel(level[1]);
      out.rows.push(parsed);
    });
    return out;
  }

  // ---- JLPT levels of words raume doesn't have ---------------------------

  // data/jlpt-words.js (N5 to N1, ~300 KB) is fetched only once Customise
  // needs it, never at launch. `done` runs at once when it's here, and after
  // a failed load too: the word just stays without a level until next time.
  var listsAsked = null;
  function loadLists(done) {
    if (window.RaumeStudy.data.jlptWords) { done(); return; }
    if (listsAsked) { listsAsked.push(done); return; }
    var src = document.querySelector('meta[name="raume-jlpt-words"]');
    if (!src) { done(); return; }
    listsAsked = [done];
    var script = document.createElement("script");
    script.src = src.getAttribute("content");
    script.onload = script.onerror = function () {
      var waiting = listsAsked;
      listsAsked = null;
      waiting.forEach(function (fn) { fn(); });
    };
    document.body.appendChild(script);
  }
  var listIndex = null;
  function wordLists() {
    var lists = window.RaumeStudy.data.jlptWords;
    if (listIndex || !lists) return listIndex;
    var fold = window.RaumeStudy.shared.foldScript;
    listIndex = { byWord: {}, byReading: {} };
    [5, 4, 3, 2, 1].forEach(function (n) {
      lists[n].split("\n").forEach(function (line) {
        var c = line.split("|"), hit = { level: n, written: c[0], english: c[2] };
        var written = fold(c[0]), read = fold(c[1] || c[0]), k = written + "|" + read;
        (listIndex.byWord[k] = listIndex.byWord[k] || []).push(hit);
        (listIndex.byReading[read] = listIndex.byReading[read] || []).push(hit);
      });
    });
    return listIndex;
  }
  // The lists' level for a word: written and read the same, else read the
  // same with a meaning in common (おいしい for 美味しい; never by sound
  // alone: イカ is not 以下). A word in kana needs the meaning either way.
  // The easiest level wins. 掃除する and お天気 are also looked up without
  // their する and お / ご.
  function listLevel(jp, english) {
    var ix = wordLists();
    if (!ix) return 0;
    var share = window.RaumeStudy.shared.shareMeaning, fold = window.RaumeStudy.shared.foldScript;
    function easiest(hits) { return hits.reduce(function (n, h) { return Math.max(n, h.level); }, 0); }
    function look(written, read) {
      var same = ix.byWord[written + "|" + read] || [];
      var meant = same.concat(ix.byReading[read] || []).filter(function (h) { return share(h.english, english); });
      return easiest(meant) || (written !== read ? easiest(same) : 0);
    }
    var bare = function (s) { return fold(s).replace(/[〜～~。]/g, ""); };
    var w = bare(plainOf(jp || [])), r = bare(readingOf(jp || []));
    if (!w) return 0;
    var level = look(w, r);
    if (!level && /.する$/.test(w)) level = look(w.slice(0, -2), r.slice(0, -2));
    if (!level && /^[おご御]./.test(w)) level = look(w.slice(1), r.slice(1));
    return level;
  }
  // The level a word gets: the one given with it, else the same word's in
  // raume's tables, else the lists'. 0 when none has it.
  function findLevel(parsed) {
    var data = window.RaumeStudy.data;
    return cleanLevel(parsed.jlpt) || builtInLevels((data && data.vocabularyTables) || [])(parsed.segments, parsed.english) ||
      listLevel(parsed.segments, parsed.english);
  }
  // Gives the lists' level to my words that have none yet (all of them, or
  // `only` these rows), and returns the ones it changed. raume's own level
  // is never copied onto a word: it's read from raume's row each time.
  function levelRows(only) {
    if (!wordLists()) return [];
    var bare = {}, data = window.RaumeStudy.data;
    ((data && data.vocabularyTables) || []).forEach(function (t) {
      t.rows.forEach(function (r) { if (r.__custom && !r.jlpt) bare[r.id] = true; });
    });
    return (only || load().rows).filter(function (r) {
      var level = bare[r.id] && !looksLikeSentence(r.jp) && listLevel(r.jp, r.english);
      if (level) r.jlpt = level;
      return !!level;
    });
  }
  function fillLevels() {
    var changed = levelRows();
    if (!changed.length) return 0;
    persist();
    refreshApp();
    if (remote) { try { remote.addRows(changed); } catch (e) { console.warn("custom vocab: row sync failed", e); } }
    return changed.length;
  }

  // ---- dataset merge ---------------------------------------------------

  function bySort(a, b) { return (a.sort || 0) - (b.sort || 0); }
  function tableExists(tableId) {
    tableId = String(tableId);
    var data = window.RaumeStudy.data && window.RaumeStudy.data.vocabularyTables;
    var inData = !!data && data.some(function (t) { return !t.__custom && String(t.id) === tableId; });
    return inData || load().tables.some(function (t) { return t.id === tableId; });
  }

  // A table of my own has no way to say up front "this is going to be
  // whole sentences, not headwords" (unlike the built-in Phrases table,
  // which is simply authored with tableClass: "vocab-sentences"). Guess it
  // instead from what actually ended up in it -- a real sentence runs past
  // the longest built-in headwords (よろしくおねがいします is 11) and/or
  // carries 。/、, which no built-in word ever does. The whole table goes
  // stacked only when most of its rows are sentences: a word table with a
  // few greetings or phrases in it stays a word table, laid out exactly like
  // the built-in ones (Greetings holds よろしくおねがいします as a word row).
  var SENTENCE_PUNCTUATION = /[。、]/;
  function looksLikeSentence(jp) {
    var text = (jp || []).map(function (s) { return s.kanji || s.text || ""; }).join("");
    return text.length > 11 || SENTENCE_PUNCTUATION.test(text);
  }

  // Merge every custom table + row into RaumeStudy.data.vocabularyTables in
  // place. Idempotent -- strips whatever it injected last time first (marked
  // __custom), so it's safe to call on every change and after every sync.
  // A word of my own takes the JLPT level of the same word in raume's
  // tables -- written the same (先生), or, failing that, read the same when
  // that reading has one level only (せんせい). Every class word is also in
  // raume's own tables, so a class table is levelled like the rest; a word
  // raume doesn't have stays unlevelled, as its own unlisted words do.
  function builtInLevels(all) {
    var byText = {}, byReading = {}, senses = {};
    // The same writing twice keeps its easier level; a reading shared by
    // words of different levels (はし) is no answer at all.
    function note(map, k, n, ambiguousToZero) {
      if (!k) return;
      if (!(k in map)) map[k] = n;
      else if (map[k] !== n) map[k] = ambiguousToZero ? 0 : Math.max(map[k], n);
    }
    all.forEach(function (t) {
      if (t.__custom) return;
      t.rows.forEach(function (row) {
        var n = Number(row.jlpt);
        if (row.__custom || row.type === "kanji") return;
        var jp = row.type === "verb-pair" && row.forms ? row.forms[0].jp : row.jp;
        var k = plainOf(jp || []) + "|" + readingOf(jp || []);
        (senses[k] = senses[k] || []).push({ english: row.english, level: n >= 1 && n <= 5 ? n : 0 });
        if (!(n >= 1 && n <= 5)) return;
        note(byText, plainOf(jp || []), n, false);
        note(byReading, readingOf(jp || []), n, true);
      });
    });
    return function (jp, english) {
      // A homograph (そば) takes the level of the raume word it means.
      var same = (senses[plainOf(jp || []) + "|" + readingOf(jp || [])] || []).filter(function (s) {
        return window.RaumeStudy.shared.shareMeaning(s.english, english);
      });
      if (same.length) return same[0].level;
      var text = plainOf(jp || []);
      if (byText[text]) return byText[text];
      return byReading[readingOf(jp || [])] || 0;
    };
  }
  // A class word that is also one of raume's (written and read the same,
  // with a meaning in common) takes that row's grey note ("romantic", "near
  // you") and its red for an irregular reading (ついたち): the class copy
  // reads like raume's, and the meaning stays what I'd type. A homograph
  // with another meaning (そば "beside" beside the noodles) takes none.
  var TWIN_FIELDS = ["enNote", "infoNote", "particles", "adj", "adjNote", "example"];
  function builtInTwins(all) {
    var byWord = {};
    all.forEach(function (t) {
      if (t.__custom) return;
      t.rows.forEach(function (row) {
        if (row.__custom || row.type === "kanji") return;
        var jp = row.type === "verb-pair" && row.forms ? row.forms[0].jp : row.jp;
        var k = plainOf(jp || []) + "|" + readingOf(jp || []);
        (byWord[k] = byWord[k] || []).push(row);
      });
    });
    return function (jp, english) {
      return (byWord[plainOf(jp || []) + "|" + readingOf(jp || [])] || []).filter(function (row) {
        return window.RaumeStudy.shared.shareMeaning(row.english, english);
      });
    };
  }
  function readingOf(segs) { return segs.map(function (s) { return s.reading || s.text || s.p || ""; }).join(""); }
  function applyToDataset() {
    var data = window.RaumeStudy.data;
    if (!data || !Array.isArray(data.vocabularyTables)) return;
    var all = data.vocabularyTables;
    for (var i = all.length - 1; i >= 0; i--) {
      if (all[i].__custom) { all.splice(i, 1); continue; }
      if (all[i].__hasCustomRows) {
        all[i].rows = all[i].rows.filter(function (r) { return !r.__custom; });
        delete all[i].__hasCustomRows;
      }
    }
    var c = load();
    var levelOf = builtInLevels(all), twinsOf = builtInTwins(all);
    var customById = {};
    c.tables.slice().sort(bySort).forEach(function (t) {
      var obj = { id: t.id, title: t.title, category: t.category || DEFAULT_CATEGORY, rows: [], __custom: true };
      customById[t.id] = obj;
      all.push(obj);
    });
    c.rows.slice().sort(bySort).forEach(function (r) {
      var target = customById[r.tableId];
      if (!target) {
        var hit = all.filter(function (t) { return !t.__custom && String(t.id) === String(r.tableId); });
        target = hit[0];
      }
      if (!target) return; // stale target table -- drop quietly
      // A verb becomes a verb pair like the built-in ones (both forms in the
      // table, its group, the Verb -> conjugated form cards); it keeps jp / romaji
      // for the lists that show one line per word.
      var row = r.verb
        ? { id: r.id, type: "verb-pair", forms: [{ jp: r.jp, romaji: r.romaji }, { jp: r.verb.jp, romaji: r.verb.romaji }],
            verbClass: r.verb.verbClass, jp: r.jp, romaji: r.romaji, english: r.english, __custom: true }
        : { id: r.id, type: "word", jp: r.jp, romaji: r.romaji, english: r.english, __custom: true };
      if (r.lessons) row.lessons = r.lessons.slice();
      var lv = r.jlpt || levelOf(r.jp, r.english);
      if (lv) row.jlpt = lv;
      var twins = twinsOf(r.jp, r.english);
      if (twins.length) {
        // The ⓘ reads like raume's too: its usage note, particles, い / な
        // and a verb's note. Only what the twin has; nothing in its place.
        var twin = twins[0];
        TWIN_FIELDS.forEach(function (f) { if (twin[f] != null) row[f] = twin[f]; });
        if (row.type === "verb-pair" && twin.type === "verb-pair") {
          if (twin.verbClass) row.verbClass = twin.verbClass;
          if (twin.verbNote) row.verbNote = twin.verbNote;
        }
      }
      if (twins.some(function (t) { return t.irregular; })) row.irregular = true;
      target.rows.push(row);
      if (!target.__custom) target.__hasCustomRows = true;
    });
    Object.keys(customById).forEach(function (id) {
      var t = customById[id];
      var n = t.rows.filter(function (r) { return looksLikeSentence(r.jp); }).length;
      if (n * 2 > t.rows.length) t.tableClass = "vocab-sentences";
    });
  }

  // Push the dataset change through to everything that already rendered.
  var undrawn = false; // the dataset moved on without a redraw (setRemote)
  function refreshApp() {
    undrawn = false;
    applyToDataset();
    var fc = window.RaumeStudy.flashcards;
    if (fc && fc.vocabIndex && fc.vocabIndex.resetIndex) fc.vocabIndex.resetIndex();
    var v = window.RaumeStudy.vocab;
    if (v && v.renderAllTables) v.renderAllTables();
    announce();
  }

  // ---- mutations ------------------------------------------------------

  // A monotonic sort key: milliseconds since epoch with a per-call counter in
  // the low digits, so rows added in the same millisecond (a bulk import) keep
  // a stable order that survives a round-trip through the integer sort_index
  // column and a re-fetch with no explicit ORDER BY.
  var sortSeq = 0;
  function nextSort() { return Date.now() * 1000 + (sortSeq++ % 1000); }

  function toRow(parsed, tableId) {
    var row = {
      id: "cv-" + uuid(), tableId: String(tableId),
      jp: cleanSegments(parsed.segments), romaji: String(parsed.romaji || "").trim(),
      english: String(parsed.english || "").trim(), sort: nextSort()
    };
    var verb = cleanVerb(parsed.verb);
    if (verb) row.verb = verb;
    var lessons = cleanLessons(parsed.lessons);
    if (lessons) row.lessons = lessons;
    if (cleanLevel(parsed.jlpt)) row.jlpt = cleanLevel(parsed.jlpt);
    return row;
  }

  // A word is the same word when it's written the same and read the same
  // (先生 and せんせい stay two words). Built-in rows count too: the dataset
  // table already holds them beside my own. "Read" is its kana, not its
  // romaji, so kōkō and koukou are one word -- and えび is エビ.
  function wordKey(jp, romaji) {
    var fold = window.RaumeStudy.shared.foldScript;
    var plain = fold((jp || []).map(function (seg) { return seg.kanji || seg.text || seg.p || ""; }).join(""));
    var kana = fold((jp || []).map(function (seg) { return seg.reading || seg.text || seg.p || ""; }).join(""));
    return plain + "|" + (kana || String(romaji || "").toLowerCase().replace(/\s+/g, ""));
  }
  function rowKey(r) {
    var f = r.jp ? r : (r.forms && r.forms[0]) || {};
    return wordKey(f.jp, f.romaji);
  }
  // A class table copies raume's own rows, spelled and translated the same,
  // so the two count as one word. One list of differences per parsed row
  // (empty when it matches): a word raume's tables don't have, or have
  // written, translated or romanised another way. Flagged, never refused --
  // the fix belongs in whichever copy is wrong.
  function foldRomaji(s) {
    return String(s || "").trim().toLowerCase().replace(/ā/g, "aa").replace(/ī/g, "ii").replace(/ū/g, "uu")
      .replace(/ē/g, "ee").replace(/ō/g, "ou");
  }
  function builtInIndex() {
    var fold = window.RaumeStudy.shared.foldScript, byWord = {}, bySound = {};
    var data = window.RaumeStudy.data;
    ((data && data.vocabularyTables) || []).forEach(function (t) {
      (t.rows || []).forEach(function (r) {
        if (r.__custom || r.type === "kanji") return;
        var f = r.jp ? r : (r.forms && r.forms[0]) || {};
        var e = { row: r, plain: (f.jp || []).map(function (x) { return x.kanji || x.text || x.p || ""; }).join(""), romaji: r.jp ? r.romaji : r.forms.map(function (x) { return x.romaji; }).join(" / ") };
        (byWord[rowKey(r)] = byWord[rowKey(r)] || []).push(e);
        var sound = fold(readingOf(f.jp || []));
        (bySound[sound] = bySound[sound] || []).push(e);
      });
    });
    return { byWord: byWord, bySound: bySound };
  }
  // raume's row as one of mine: its spelling, romaji and English, for
  // Customise's "Use raume's" on a word that doesn't match.
  function builtInAsParsed(r) {
    var out = !r.forms ? { segments: r.jp, romaji: r.romaji, english: r.english }
      : { segments: r.forms[0].jp, romaji: r.forms[0].romaji, english: r.english,
          verb: { jp: r.forms[1].jp, romaji: r.forms[1].romaji, verbClass: r.verbClass } };
    if (r.jlpt) out.jlpt = 0; // none of its own: raume's shows through
    return out;
  }
  function compareWithBuiltIn(parsedList) {
    var shared = window.RaumeStudy.shared, ix = builtInIndex();
    return (parsedList || []).map(function (p) {
      if (!p || !p.segments) return [];
      var plain = plainOf(p.segments);
      var romaji = p.verb ? p.romaji + " / " + p.verb.romaji : p.romaji;
      var twins = ix.byWord[wordKey(p.segments, p.romaji)] || [];
      if (!twins.length) {
        var alike = (ix.bySound[shared.foldScript(readingOf(p.segments))] || []).filter(function (e) { return shared.shareMeaning(e.row.english, p.english); });
        var miss = [alike.length ? "raume writes it " + alike.map(function (e) { return e.plain; }).join(" or ") : "not in raume’s tables"];
        if (alike.length === 1) miss.twin = alike[0].row;
        return miss;
      }
      // A homograph (そば the noodles, そば beside) is the copy sharing a meaning.
      var twin = twins.filter(function (e) { return shared.shareMeaning(e.row.english, p.english); })[0] || (twins.length === 1 ? twins[0] : null);
      if (!twin) return ["meaning differs from raume’s: " + twins.map(function (e) { return e.row.english; }).join(" or ")];
      var out = [];
      out.twin = twin.row;
      if (twin.plain !== plain) out.push("raume writes it " + twin.plain);
      if (String(p.english).trim() !== twin.row.english) out.push("raume’s English: " + twin.row.english);
      if (foldRomaji(romaji) !== foldRomaji(twin.romaji)) out.push("raume’s romaji: " + twin.romaji);
      if (p.jlpt && twin.row.jlpt && p.jlpt !== twin.row.jlpt) out.push("raume’s JLPT level: N" + twin.row.jlpt);
      return out;
    });
  }

  // Written and read the same, two words are one only when they share a
  // meaning (そば the noodles, そば beside).
  function sameMeaning(a, b) {
    return String(a || "").trim() === String(b || "").trim() || window.RaumeStudy.shared.shareMeaning(a, b);
  }
  // One flag per parsed row: already in the table, or earlier in the list.
  function duplicatesIn(tableId, parsedList) {
    var seen = {};
    var data = window.RaumeStudy.data;
    ((data && data.vocabularyTables) || []).forEach(function (t) {
      if (String(t.id) !== String(tableId)) return;
      (t.rows || []).forEach(function (r) { var k = rowKey(r); (seen[k] = seen[k] || []).push(r.english); });
    });
    return (parsedList || []).map(function (p) {
      var k = p && wordKey(p.segments, p.romaji);
      if (!k || (seen[k] || []).some(function (en) { return sameMeaning(en, p.english); })) return true;
      (seen[k] = seen[k] || []).push(p.english);
      return false;
    });
  }

  // parsedList: [{segments, romaji, english}] from parseFurigana / parseImport.
  // A word the table already has is left out.
  function addRows(tableId, parsedList) {
    if (!tableExists(tableId)) throw new Error("That table no longer exists.");
    var list = (parsedList || []).filter(function (p) { return p && p.segments && p.romaji && p.english; });
    var dupe = duplicatesIn(tableId, list);
    list = list.filter(function (p, i) { return !dupe[i]; });
    if (!list.length) return [];
    var made = list.map(function (p) { return toRow(p, tableId); });
    load().rows = load().rows.concat(made);
    applyToDataset();
    levelRows(made);
    persist();
    refreshApp();
    if (remote) { try { remote.addRows(made); } catch (e) { console.warn("custom vocab: row sync failed", e); } }
    return made;
  }
  function addRow(tableId, parsed) { return addRows(tableId, [parsed])[0]; }
  // An import that names lessons or a JLPT level for words the table already
  // has gives them to those words too (the lessons join any they had, the
  // level replaces one). Only my own rows carry them. Returns how many words
  // changed.
  function addLessons(tableId, parsedList) {
    var byKey = {};
    (parsedList || []).forEach(function (p) {
      var ls = p && cleanLessons(p.lessons), level = p && cleanLevel(p.jlpt);
      if (!ls && !level) return;
      var k = wordKey(p.segments, p.romaji);
      (byKey[k] = byKey[k] || []).push({ english: p.english, lessons: ls || [], level: level });
    });
    var changed = load().rows.filter(function (r) {
      var given = r.tableId === String(tableId) && byKey[wordKey(r.jp, r.romaji)];
      given = (given || []).filter(function (g) { return sameMeaning(g.english, r.english); });
      if (!given.length) return false;
      var next = cleanLessons(given.reduce(function (all, g) { return all.concat(g.lessons); }, r.lessons || []));
      var level = given.reduce(function (n, g) { return g.level || n; }, 0);
      var same = (next || []).join() === (r.lessons || []).join() && (!level || level === r.jlpt);
      if (next) r.lessons = next;
      if (level) r.jlpt = level;
      return !same;
    });
    if (!changed.length) return 0;
    persist();
    refreshApp();
    if (remote) { try { remote.addRows(changed); } catch (e) { console.warn("custom vocab: row sync failed", e); } }
    return changed.length;
  }

  // A category is a group inside a section, so it needs a name and can't
  // take a section's own -- a "Vocabulary" group on the Vocabulary page
  // reads as two names for one idea.
  var SECTION_NAMES = { vocabulary: 1, grammar: 0, kanji: 1, "n5 kanji": 1, notes: 1, practice: 1 };
  function cleanCategory(category) {
    var c = String(category || "").trim().slice(0, 60);
    if (!c) throw new Error("Choose a category for this table.");
    if (SECTION_NAMES[c.toLowerCase()]) throw new Error("“" + c + "” is the name of a page. Give the category another name.");
    return c;
  }

  function createTable(title, category) {
    if (!isSignedIn()) throw new Error("Sign in on the Practice page to create your own tables.");
    var t = {
      id: "ct-" + uuid(),
      title: String(title || "").trim().slice(0, 60) || "Untitled table",
      category: cleanCategory(category),
      sort: nextSort()
    };
    load().tables.push(t);
    persist();
    refreshApp();
    if (remote) { try { remote.addTable(t); } catch (e) { console.warn("custom vocab: table sync failed", e); } }
    return t;
  }

  // File one of the reader's own tables under another category -- an
  // existing one (it joins that group) or a new name. Blank = the default.
  function setTableCategory(id, category) {
    var t = load().tables.filter(function (x) { return x.id === id; })[0];
    if (!t) throw new Error("That table no longer exists.");
    var next = cleanCategory(category);
    if (next === t.category) return t;
    t.category = next;
    persist();
    refreshApp();
    if (remote) { try { remote.addTable(t); } catch (e) { console.warn("custom vocab: table sync failed", e); } }
    return t;
  }

  // parsed: {segments, romaji, english} from parseFurigana / parseImport --
  // same shape addRow takes, replacing the row's content in place (its id,
  // table, and sort position are untouched). A `jlpt` sets its level, 0
  // clears it; without one a changed word is looked up again.
  function updateRow(id, parsed) {
    var row = load().rows.filter(function (r) { return r.id === id; })[0];
    if (!row) throw new Error("That word no longer exists.");
    var was = wordKey(row.jp, row.romaji), level = cleanLevel(row.jlpt);
    row.jp = cleanSegments(parsed.segments);
    row.romaji = String(parsed.romaji || "").trim();
    row.english = String(parsed.english || "").trim();
    var verb = cleanVerb(parsed.verb);
    if (verb) row.verb = verb; else delete row.verb;
    if (parsed.jlpt != null) level = cleanLevel(parsed.jlpt);
    else if (wordKey(row.jp, row.romaji) !== was) {
      delete row.jlpt;
      applyToDataset();
      if (findLevel({ segments: row.jp, english: row.english })) level = 0;
    }
    if (level) row.jlpt = level; else { delete row.jlpt; applyToDataset(); levelRows([row]); }
    persist();
    refreshApp();
    if (remote) { try { remote.addRows([row]); } catch (e) { console.warn("custom vocab: row sync failed", e); } }
    return row;
  }

  function deleteRows(ids) {
    var set = {};
    (ids || []).forEach(function (id) { set[id] = true; });
    var c = load();
    c.rows = c.rows.filter(function (r) { return !set[r.id]; });
    persist();
    refreshApp();
    if (remote && ids && ids.length) { try { remote.deleteRows(ids); } catch (e) { console.warn("custom vocab: delete sync failed", e); } }
  }
  function deleteRow(id) { return deleteRows([id]); }
  // Undo a delete: the same rows back under their own ids and places, so
  // any flashcards made from them (kept by id, never deleted with the word)
  // pick up exactly where they were. A row whose table has gone stays gone.
  function restoreRows(rows) {
    var c = load(), have = {};
    c.rows.forEach(function (r) { have[r.id] = true; });
    var back = (rows || []).filter(function (r) { return r && !have[r.id] && tableExists(r.tableId); });
    if (!back.length) return [];
    c.rows = c.rows.concat(back);
    persist();
    refreshApp();
    if (remote) { try { remote.addRows(back); } catch (e) { console.warn("custom vocab: row sync failed", e); } }
    return back;
  }

  function deleteTable(id) {
    var c = load();
    var rowIds = c.rows.filter(function (r) { return r.tableId === id; }).map(function (r) { return r.id; });
    c.tables = c.tables.filter(function (t) { return t.id !== id; });
    c.rows = c.rows.filter(function (r) { return r.tableId !== id; });
    persist();
    // Its name / icon / colour / order go with it (synced like any edit).
    if (window.RaumeStudy.tableCustom && window.RaumeStudy.tableCustom.forget) window.RaumeStudy.tableCustom.forget(id);
    refreshApp();
    if (remote) { try { remote.deleteTable(id, rowIds); } catch (e) { console.warn("custom vocab: delete sync failed", e); } }
  }

  // ---- sync ----------------------------------------------------------

  function setRemote(ops) {
    var was = fromAccount;
    remote = ops || null;
    fromAccount = !!remote;
    if (was === fromAccount) return;
    var had = cache;
    cache = null; loadedKey = null;
    // Signed out: the account's tables leave the page now, if it had any.
    // Signing in draws once, when the account's copy lands (applyRemote).
    if (!was) { applyToDataset(); undrawn = true; }
    else if (!had || !sameContent(had, load())) refreshApp();
    else applyToDataset();
  }
  // The same tables and words, whatever order they came in.
  function sameContent(a, b) {
    function text(c) {
      var byId = function (x, y) { return x.id < y.id ? -1 : x.id > y.id ? 1 : 0; };
      c = sanitize(c);
      return JSON.stringify([c.tables.sort(byId), c.rows.sort(byId)]);
    }
    return text(a) === text(b);
  }

  // The account's rows/tables just came back from Supabase. Remote wins, but
  // anything held only locally -- guest rows added before sign-in, or a row
  // whose insert didn't reach the server yet (offline) -- is kept and pushed
  // back up, the same union-and-reconcile the paused-tables list uses.
  // Only what this device still owes the account survives, though: its
  // copy of anything else the account lacks was deleted on another device,
  // and sending that back up brought a deleted table back with every word.
  // pending (data-ops.js cvPendingIds): { added, deleted } -- ids this
  // device added or deleted that haven't reached the account yet (queued
  // offline, or on their way). An add stays here (its queued op still sends
  // it); a delete keeps the thing gone until it lands.
  function applyRemote(obj, pending) {
    var owed = (pending && pending.added) || {}, gone = (pending && pending.deleted) || {};
    var remoteData = sanitize(obj);
    remoteData.rows = remoteData.rows.filter(function (r) { return !gone[r.id]; });
    remoteData.tables = remoteData.tables.filter(function (t) { return !gone[t.id]; });
    var haveRow = {}, haveTable = {};
    remoteData.rows.forEach(function (r) { haveRow[r.id] = true; });
    remoteData.tables.forEach(function (t) { haveTable[t.id] = true; });
    var mine = isSignedIn() ? load() : { tables: [], rows: [] };
    var extraRows = [], guestRows = [];
    // An owed row or table is this device's newer copy: an edit to one the
    // account already has replaces the account's older one, or the edit
    // vanished until its queued send landed.
    var owedRows = mine.rows.filter(function (r) { return owed[r.id]; });
    var owedById = {};
    owedRows.forEach(function (r) { owedById[r.id] = r; });
    remoteData.rows = remoteData.rows.map(function (r) { return owedById[r.id] || r; });
    owedRows.forEach(function (r) { if (!haveRow[r.id]) { haveRow[r.id] = true; extraRows.push(r); } });
    var guests = readGuest().rows, uid = userId(), moved = movedGuests(), taken = (uid && moved[uid]) || [];
    guests.forEach(function (r) {
      if (!haveRow[r.id] && !gone[r.id] && taken.indexOf(r.id) === -1) { haveRow[r.id] = true; guestRows.push(r); }
    });
    var owedTables = mine.tables.filter(function (t) { return owed[t.id]; });
    owedTables.forEach(function (t) { owedById[t.id] = t; });
    remoteData.tables = remoteData.tables.map(function (t) { return owedById[t.id] || t; });
    var extraTables = owedTables.filter(function (t) { return !haveTable[t.id]; });
    var next = { tables: remoteData.tables.concat(extraTables), rows: remoteData.rows.concat(extraRows, guestRows) };
    // Nothing new, as on most launches: what's on the page stays untouched.
    if (undrawn || !isSignedIn() || !sameContent(mine, next)) {
      fromAccount = true;
      cache = next;
      loadedKey = CACHE_KEY;
      persist();
      refreshApp();
    }
    // Guest words move into the account here; owed ones are already queued.
    if (remote && guestRows.length) { try { remote.addRows(guestRows); } catch (e) { return; } }
    var now = taken.concat(guests.map(function (r) { return r.id; }).filter(function (id) { return taken.indexOf(id) === -1; }));
    if (remote && uid && now.length > taken.length) {
      moved[uid] = now;
      window.RaumeStudy.shared.keep(MOVED_KEY, JSON.stringify(moved));
    }
  }

  // ---- reads for the UI --------------------------------------------

  function customTables() { return load().tables.slice().sort(bySort); }
  function customRows() { return load().rows.slice().sort(bySort); }

  return {
    parseFurigana: parseFurigana, parseImport: parseImport,
    applyToDataset: applyToDataset,
    loadLists: loadLists, findLevel: findLevel, fillLevels: fillLevels, isSentence: looksLikeSentence,
    addRow: addRow, addRows: addRows, addLessons: addLessons, duplicatesIn: duplicatesIn, compareWithBuiltIn: compareWithBuiltIn, builtInAsParsed: builtInAsParsed, updateRow: updateRow,
    createTable: createTable, setTableCategory: setTableCategory,
    deleteRow: deleteRow, deleteRows: deleteRows, restoreRows: restoreRows, deleteTable: deleteTable,
    setRemote: setRemote, applyRemote: applyRemote, onChange: onChange,
    isSignedIn: isSignedIn, loginStored: loginStored,
    customTables: customTables, customRows: customRows,
    sanitize: sanitize, GUEST_KEY: GUEST_KEY
  };
})();
