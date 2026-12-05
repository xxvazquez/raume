// The Journal (RaumeStudy.journal) -- my diary in Japanese, a day at a
// time. It lives inside Notes (#notes/journal, one past day at
// #notes/journal-YYYY-MM-DD); js/notes.js hands the page over when the
// route asks for it.
//
// I write it myself. A day is four optional sections (Morning, Meals, Day,
// Evening), each a list of sentences I typed. On today's page each
// section asks one question about it in Japanese, the way a teacher
// sets a diary: 何時におきましたか。 -- answered about my own day, the
// question already showing the form (～ました). A different question each
// day; they step down as the diary grows (one fact, then two joined with
// ～て / ～から, then only "write about this morning"), so the help fades
// as I stop needing it.
//
// Help only when I ask: Hint opens a sheet with how to answer the question,
// raume's words by English or romaji (tapping one writes it in) and the
// diary's handful of patterns. Tapping a sentence explains it: its words,
// particles, verb and adjective forms, and the two slips a beginner makes
// most (さむいでした, 今日に).
//
// Words raume knows get their readings; 漢字(かんじ) sets one by hand; a
// kanji nobody gave a reading to stays without one rather than a guess.
// Saved as written: each sentence keeps its final Japanese (raume's segment
// format), its English and the word notes it was explained with. Nothing is
// read again from the tables later, so an old entry reads exactly as it did
// even after a table row changes. A word's vocab id is only a link (Words
// in this entry, Add to Practice).
//
// Storage: this device first (localStorage, one record per day, per
// account or the guest), so writing works offline. Signed in, each changed
// day is upserted to Supabase `journal_entries` (supabase/schema.sql) a
// moment after the last edit, and days changed elsewhere come down when the
// page opens or the connection returns. The server's clock stamps each save
// (a trigger); the newer version of a day wins, and a day edited offline
// keeps its changes until they're up.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.journal = (function () {
  "use strict";
  var R = window.RaumeStudy;
  var shared = R.shared;
  var esc = shared.escapeHtml;
  var fc = R.flashcards || {};
  var dataOps = fc.dataOps;
  var vidx = fc.vocabIndex;

  // ---------------------------------------------------------------------
  // Segments: raume's { kanji, reading } / { text } / { p } pieces
  // ---------------------------------------------------------------------
  function row(id) { return vidx && vidx.getRawVocabRow ? vidx.getRawVocabRow(id) : null; }
  function segsOf(r) { return r ? (r.type === "verb-pair" ? r.forms[0].jp : r.jp) || [] : []; }
  function copy(x) { return JSON.parse(JSON.stringify(x)); }
  function plainOf(segs) { return (segs || []).map(function (s) { return s.kanji || s.text || s.p || ""; }).join(""); }
  function readingOf(segs) { return (segs || []).map(function (s) { return s.kanji ? (s.reading || s.kanji) : (s.text || s.p || ""); }).join(""); }
  function T(text) { return { text: text }; }
  function P(p) { return { p: p }; }
  // Neighbouring plain text joins up, so a sentence stays a few pieces.
  function tidy(segs) {
    var out = [];
    segs.forEach(function (s) {
      if (s.text === "") return;
      var last = out[out.length - 1];
      if (s.text != null && last && last.text != null && !last.kanji && !last.p) last.text += s.text;
      else out.push(copy(s));
    });
    return out;
  }
  function jpHtml(segs) {
    return (segs || []).map(function (s) {
      if (s.p) return '<span class="particle">' + esc(s.p) + "</span>";
      if (s.kanji) {
        return s.reading ? "<ruby>" + esc(s.kanji) + "<rt>" + esc(s.reading) + "</rt></ruby>"
          : '<span class="jr-noread">' + esc(s.kanji) + "</span>";
      }
      return esc(s.text || "");
    }).join("");
  }
  var PARTICLE_ROMAJI = { "は": "wa", "へ": "e", "を": "o" };
  function romajiOf(segs) {
    var kr = R.kanaRomaji;
    if (!kr) return "";
    var parts = [], run = "";
    function flush() { if (run) parts.push(kr.toRomaji(run)); run = ""; }
    (segs || []).forEach(function (s) {
      if (s.p) { flush(); parts.push(PARTICLE_ROMAJI[s.p] || kr.toRomaji(s.p)); }
      else if (s.kanji) run += s.reading || "…";
      else run += s.text || "";
    });
    flush();
    var out = parts.join(" ").replace(/([a-z])(deshita|desu)\b/g, "$1 $2").replace(/([a-z])(janakatta)/g, "$1 $2").replace(/。/g, ". ").replace(/、/g, ", ").replace(/[？?]/g, "? ").replace(/[！!]/g, "! ")
      .replace(/\s+([.,?!])/g, "$1").replace(/\s+/g, " ").trim();
    return out.charAt(0).toUpperCase() + out.slice(1);
  }
  function meaningOf(r) { return String(r && r.english || "").split(",")[0].trim(); }

  // ---------------------------------------------------------------------
  // Conjugation
  // ---------------------------------------------------------------------
  var CLASS_NAME = { godan: "u-verb", ichidan: "ru-verb", irregular: "irregular verb" };
  var VERB_FORM = { past: 1, pastNeg: 2, te: 6 };
  var FORM_NOTE = {
    past: "polite past: ～ました",
    pastNeg: "polite past negative: ～ませんでした",
    te: "て-form: joins this action to the next"
  };
  function verbForm(id, which) {
    var r = row(id);
    var forms = r && vidx.verbFormsOf ? vidx.verbFormsOf(r, plainOf, readingOf) : null;
    if (!forms) return null;
    return { jp: copy(forms[VERB_FORM[which]].jp), note: FORM_NOTE[which] };
  }
  // An い-adjective's past drops い for かった (いい is irregular: よかった);
  // a な-adjective or a noun takes でした. Polite either way (です).
  function statePast(id, neg) {
    var r = row(id);
    if (!r) return null;
    var segs = copy(segsOf(r)), last = segs[segs.length - 1];
    if (r.adj === "i") {
      if (!last || last.kanji || !/い$/.test(last.text || "")) return null;
      var irregular = /いい$/.test(last.text);
      last.text = irregular ? last.text.slice(0, -2) + "よ" : last.text.slice(0, -1);
      segs.push(T(neg ? "くなかったです" : "かったです"));
      return {
        jp: tidy(segs),
        note: (irregular ? "いい is irregular: よ" + (neg ? "くなかった" : "かった") : "い-adjective past" + (neg ? " negative" : "") + ": drop い, add " + (neg ? "くなかった" : "かった")) + " (です keeps it polite)"
      };
    }
    segs.push(T(neg ? "じゃなかったです" : "でした"));
    return {
      jp: tidy(segs),
      note: (r.adj === "na" ? "な-adjective" : "noun") + (neg ? " + じゃなかったです: wasn't" : " + でした: the past of です")
    };
  }

  // ---------------------------------------------------------------------
  // The day's questions and the diary's patterns
  // ---------------------------------------------------------------------
  // Written with every reading in brackets, 漢字(かんじ), and raume's N5
  // kanji only (anything past them in kana, as a textbook would). ＿ is the
  // part of the answer that's mine; " / " separates two ways to answer.
  // lv: 1 one fact, 2 two joined or a reason, 3 open.
  var SECTIONS = [
    { key: "morning", label: "Morning" },
    { key: "meals", label: "Meals" },
    { key: "day", label: "Day" },
    { key: "evening", label: "Evening" }
  ];
  var QUESTIONS = {
    morning: [
      { lv: 1, jp: "何(なん)時(じ)におきましたか。", en: "What time did you get up?", a: "＿時(じ)におきました。", n: "に after a clock time: at." },
      { lv: 1, jp: "けさ、何(なに)を食(た)べましたか。", en: "What did you eat this morning?", a: "＿を食(た)べました。", n: "を marks what I ate." },
      { lv: 1, jp: "けさ、何(なに)を飲(の)みましたか。", en: "What did you drink this morning?", a: "＿を飲(の)みました。", n: "を marks what I drank." },
      { lv: 1, jp: "何(なん)時(じ)にうちを出(で)ましたか。", en: "What time did you leave home?", a: "＿時(じ)にうちを出(で)ました。", n: "出る takes を: the place I left." },
      { lv: 1, jp: "ゆうべはよくねましたか。", en: "Did you sleep well last night?", a: "はい、よくねました。 / いいえ、あまりねませんでした。", n: "あまり + ～ませんでした: not much." },
      { lv: 1, jp: "けさ、シャワーをあびましたか。", en: "Did you shower this morning?", a: "はい、あびました。 / いいえ、あびませんでした。", n: "～ませんでした: didn’t." },
      { lv: 2, jp: "おきて、何(なに)をしましたか。", en: "What did you do after you got up?", a: "おきて、＿ました。", n: "～て、: first this, and then that." },
      { lv: 2, jp: "けさはねむかったですか。", en: "Were you sleepy this morning?", a: "はい、ねむかったです。 / いいえ、ねむくなかったです。", n: "ねむい → ねむかったです, never ねむいでした." },
      { lv: 2, jp: "何(なに)をしてから、うちを出(で)ましたか。", en: "What did you do before you left home?", a: "＿てから、うちを出(で)ました。", n: "～てから: after doing." },
      { lv: 3, jp: "けさのことを書(か)いてください。", en: "Write about this morning.", a: "", n: "When, what, and how it was." }
    ],
    meals: [
      { lv: 1, jp: "ひるごはんに何(なに)を食(た)べましたか。", en: "What did you have for lunch?", a: "ひるごはんに＿を食(た)べました。", n: "を marks what I ate." },
      { lv: 1, jp: "どこで食(た)べましたか。", en: "Where did you eat?", a: "＿で食(た)べました。", n: "で marks where something happens." },
      { lv: 1, jp: "だれと食(た)べましたか。", en: "Who did you eat with?", a: "＿と食(た)べました。 / 一人(ひとり)で食(た)べました。", n: "と: with someone. 一人で: by myself." },
      { lv: 1, jp: "ばんごはんに何(なに)を食(た)べましたか。", en: "What did you have for dinner?", a: "ばんごはんに＿を食(た)べました。", n: "を marks what I ate." },
      { lv: 1, jp: "今日(きょう)、コーヒーを飲(の)みましたか。", en: "Did you drink coffee today?", a: "はい、飲(の)みました。 / いいえ、飲(の)みませんでした。", n: "～ませんでした: didn’t." },
      { lv: 2, jp: "何(なに)を食(た)べましたか。おいしかったですか。", en: "What did you eat? Was it good?", a: "＿を食(た)べました。とてもおいしかったです。", n: "おいしい → おいしかったです." },
      { lv: 2, jp: "ばんごはんをつくりましたか。何(なに)をつくりましたか。", en: "Did you cook dinner? What did you make?", a: "はい、＿をつくりました。 / いいえ、つくりませんでした。", n: "を marks what I made." },
      { lv: 2, jp: "今日(きょう)、何(なに)が食(た)べたかったですか。", en: "What did you want to eat today?", a: "＿が食(た)べたかったです。", n: "ます-stem + たかったです: wanted to." },
      { lv: 3, jp: "今日(きょう)のごはんのことを書(か)いてください。", en: "Write about today’s meals.", a: "", n: "What, where, with whom, and how it was." }
    ],
    day: [
      { lv: 1, jp: "今日(きょう)はどんな天(てん)気(き)でしたか。", en: "What was the weather like today?", a: "＿でした。", n: "A noun + でした: 雨でした, はれでした." },
      { lv: 1, jp: "今日(きょう)、どこへ行(い)きましたか。", en: "Where did you go today?", a: "＿へ行(い)きました。", n: "へ: where I went to." },
      { lv: 1, jp: "何(なに)で行(い)きましたか。", en: "How did you get there?", a: "＿で行(い)きました。 / あるいて行(い)きました。", n: "で: by (電車で, バスで)." },
      { lv: 1, jp: "今日(きょう)、だれに会(あ)いましたか。", en: "Who did you meet today?", a: "＿に会(あ)いました。", n: "会う takes に, not を." },
      { lv: 1, jp: "今日(きょう)、何(なに)を買(か)いましたか。", en: "What did you buy today?", a: "＿を買(か)いました。", n: "を marks what I bought." },
      { lv: 1, jp: "何(なん)時(じ)から何(なん)時(じ)まで、しごとをしましたか。", en: "From what time until what time did you work?", a: "＿時(じ)から＿時(じ)まで、しごとをしました。", n: "から … まで: from … until." },
      { lv: 2, jp: "今日(きょう)は、さむかったですか。", en: "Was it cold today?", a: "はい、さむかったです。 / いいえ、さむくなかったです。", n: "さむい → さむかったです, never さむいでした." },
      { lv: 2, jp: "どこへ何(なに)をしに行(い)きましたか。", en: "Where did you go, and what for?", a: "＿へ＿を＿に行(い)きました。", n: "ます-stem + に行きました: went to do it (買います → 買いに)." },
      { lv: 2, jp: "どこへ行(い)って、何(なに)をしましたか。", en: "Where did you go, and what did you do?", a: "＿へ行(い)って、＿ました。", n: "～て、: first this, and then that." },
      { lv: 2, jp: "今日(きょう)は何(なに)がたのしかったですか。", en: "What was fun today?", a: "＿がたのしかったです。", n: "たのしい → たのしかったです." },
      { lv: 2, jp: "今日(きょう)はいそがしかったですか。どうしてですか。", en: "Were you busy today? Why?", a: "＿から、いそがしかったです。", n: "～から、: the reason first, then what it caused." },
      { lv: 3, jp: "今日(きょう)の午(ご)後(ご)のことを書(か)いてください。", en: "Write about this afternoon.", a: "", n: "Where I went, what I did, and how it was." }
    ],
    evening: [
      { lv: 1, jp: "何(なん)時(じ)にうちへかえりましたか。", en: "What time did you get home?", a: "＿時(じ)にうちへかえりました。", n: "に after a clock time: at." },
      { lv: 1, jp: "ばんごはんの後(あと)で、何(なに)をしましたか。", en: "What did you do after dinner?", a: "ばんごはんの後(あと)で、＿をしました。", n: "A noun + の後で: after." },
      { lv: 1, jp: "今日(きょう)、本(ほん)を読(よ)みましたか。", en: "Did you read today?", a: "はい、読(よ)みました。 / いいえ、読(よ)みませんでした。", n: "～ませんでした: didn’t." },
      { lv: 1, jp: "今日(きょう)、日(に)本(ほん)語(ご)をべんきょうしましたか。", en: "Did you study Japanese today?", a: "はい、べんきょうしました。 / いいえ、べんきょうしませんでした。", n: "～ませんでした: didn’t." },
      { lv: 1, jp: "何(なん)時(じ)にねますか。", en: "What time will you go to bed?", a: "＿時(じ)にねます。", n: "～ます for what’s still ahead tonight." },
      { lv: 2, jp: "ねる前(まえ)に、何(なに)をしますか。", en: "What do you do before bed?", a: "ねる前(まえ)に、＿ます。", n: "Dictionary form + 前に: before doing." },
      { lv: 2, jp: "今日(きょう)はつかれましたか。どうしてですか。", en: "Are you tired today? Why?", a: "＿から、つかれました。", n: "～から、: the reason first, then what it caused." },
      { lv: 2, jp: "今日(きょう)はどんな日(ひ)でしたか。", en: "What kind of day was it?", a: "＿日(ひ)でした。", n: "いい日でした. A な-adjective keeps な before a noun: たいへんな日." },
      { lv: 3, jp: "こんばんのことを書(か)いてください。", en: "Write about this evening.", a: "", n: "What I did, and how I feel." }
    ]
  };
  // What a beginner's diary keeps reaching for. Shown in the Hint sheet;
  // k is extra English the search finds a pattern by.
  var PATTERNS = [
    { jp: "7時(じ)におきました。", en: "I got up at 7.", n: "に after a clock time: at. Not after 今日, 毎日 or きのう.", k: "at time o'clock when" },
    { jp: "7時(じ)半(はん)にねました。", en: "I went to bed at half past 7.", n: "半: half past.", k: "half past thirty" },
    { jp: "スーパーへ行(い)きました。", en: "I went to the supermarket.", n: "へ (or に): where I went.", k: "go went to" },
    { jp: "スーパーへぎゅうにゅうを買(か)いに行(い)きました。", en: "I went to the supermarket to buy milk.", n: "ます-stem + に行きました: went to do it (買います → 買いに).", k: "to buy shop shopping go to do in order to went for" },
    { jp: "電(でん)車(しゃ)で行(い)きました。", en: "I went by train.", n: "で: by (a way of going).", k: "by train bus car bike how" },
    { jp: "うちでばんごはんを食(た)べました。", en: "I had dinner at home.", n: "で: where something happens.", k: "at in where place home" },
    { jp: "友(とも)だちと話(はな)しました。", en: "I talked with a friend.", n: "と: with someone.", k: "with together friend" },
    { jp: "一(ひと)人(り)で食(た)べました。", en: "I ate by myself.", n: "一人で: alone.", k: "alone myself by myself" },
    { jp: "パンを食(た)べました。", en: "I ate bread.", n: "を: what I ate, drank, bought or saw.", k: "ate drank bought saw what object" },
    { jp: "友(とも)だちに会(あ)いました。", en: "I met a friend.", n: "会う takes に, not を.", k: "met meet saw someone" },
    { jp: "食(た)べませんでした。", en: "I didn’t eat.", n: "～ませんでした: didn’t.", k: "didn't not no negative" },
    { jp: "おきて、シャワーをあびました。", en: "I got up and took a shower.", n: "～て、: first this, and then that.", k: "and then after that" },
    { jp: "ごはんを食(た)べてから、出(で)かけました。", en: "After eating, I went out.", n: "～てから: after doing.", k: "after" },
    { jp: "ばんごはんの後(あと)で、テレビを見(み)ました。", en: "After dinner I watched TV.", n: "A noun + の後で: after.", k: "after" },
    { jp: "ねる前(まえ)に、本(ほん)を読(よ)みました。", en: "Before bed I read a book.", n: "Dictionary form + 前に: before doing.", k: "before" },
    { jp: "雨(あめ)でしたから、うちにいました。", en: "It was raining, so I stayed home.", n: "～から、: the reason comes first. For two actions in a row it’s ～て.", k: "because so reason why" },
    { jp: "9時(じ)から5時(じ)まで、しごとをしました。", en: "I worked from 9 to 5.", n: "から … まで: from … until.", k: "from until till work" },
    { jp: "さむかったです。", en: "It was cold.", n: "い-adjective past: drop い, add かったです. Never さむいでした. いい → よかったです.", k: "was cold hot adjective past good" },
    { jp: "ねむくなかったです。", en: "I wasn’t sleepy.", n: "い-adjective: drop い, add くなかったです.", k: "wasn't not negative adjective" },
    { jp: "しずかでした。", en: "It was quiet.", n: "A な-adjective or a noun + でした (雨でした).", k: "was quiet weather rain" },
    { jp: "ねたかったです。", en: "I wanted to sleep.", n: "ます-stem + たかったです: wanted to.", k: "want wanted wish" },
    { jp: "とてもたのしかったです。", en: "It was a lot of fun.", n: "とても: very.", k: "very really fun" }
  ];
  // 漢字(よみ) → segments, for the questions and patterns above.
  var BRACKETED = /([㐀-鿿豈-﫿々〆ヶ]+)\(([ぁ-ゟ゠-ヿー]+)\)/g;
  function J(str) {
    var out = [], last = 0, m;
    BRACKETED.lastIndex = 0;
    while ((m = BRACKETED.exec(str))) {
      if (m.index > last) out.push(T(str.slice(last, m.index)));
      out.push({ kanji: m[1], reading: m[2] });
      last = m.index + m[0].length;
    }
    if (last < str.length) out.push(T(str.slice(last)));
    return out;
  }
  // How far along the diary is: days written so far, not counting today.
  function level() {
    var b = load(), today = isoToday();
    var n = Object.keys(b.days).filter(function (k) { return k !== today && b.days[k].s.length; }).length;
    return n >= 30 ? 3 : n >= 10 ? 2 : 1;
  }
  // The day's question for a section: the same all day, a different one the
  // next (counted from the date), from this level and the one before it.
  function questionFor(d, key) {
    var lv = level(), pool = QUESTIONS[key].filter(function (q) { return q.lv === lv || q.lv === lv - 1; });
    var date = dateOf(d.day), n = date ? Math.round(date.getTime() / 864e5) : 0;
    var skip = d.q && d.q[key] || 0;
    return pool[(n + sectionIndex(key) * 3 + skip) % pool.length];
  }

  // ---------------------------------------------------------------------
  // My own Japanese: readings and word notes for what I typed
  // ---------------------------------------------------------------------
  var KANJI = /[㐀-鿿豈-﫿々〆ヶ]/;
  var MANUAL = /([㐀-鿿豈-﫿々〆ヶ]+)[(（]([ぁ-ゟ゠-ヿー]+)[)）]/g;
  var wordMap = null, longestKey = 1, verbStems = [];
  // A word goes in under its kanji and under its kana, so さむい finds 寒い
  // (kept as I wrote it -- kana stays kana).
  function addForm(map, segs, info) {
    putForm(map, segs, info);
    var kana = readingOf(segs);
    if (kana !== plainOf(segs)) putForm(map, [T(kana)], info);
  }
  function putForm(map, segs, info) {
    var key = plainOf(segs);
    if (!key || /[〜~]/.test(key)) return;
    if (!KANJI.test(key) && key.length < 2) return;   // a lone kana is never a word here
    if (map[key] && map[key].id) return;              // the first table to have it wins
    map[key] = Object.assign({ segs: segs }, info);
    if (key.length > longestKey) longestKey = key.length;
  }
  function buildWordMap() {
    var map = {};
    verbStems = [];
    (R.data && R.data.vocabularyTables || []).forEach(function (t) {
      if (t.tableClass === "vocab-kanji" || t.tableClass === "vocab-sentences") return;
      t.rows.forEach(function (r) {
        if (!r.id) return;
        if (r.type === "verb-pair") {
          var forms = vidx.verbFormsOf ? vidx.verbFormsOf(r, plainOf, readingOf) : null;
          var base = { t: "verb", id: r.id, base: r.forms[0].jp, en: r.english, cls: CLASS_NAME[r.verbClass] || "" };
          addForm(map, r.forms[0].jp, Object.assign({ note: "dictionary form" }, base));
          addForm(map, r.forms[1].jp, Object.assign({ note: "polite: ～ます" }, base));
          var stem = plainOf(r.forms[1].jp).replace(/ます$/, "");
          if (stem.length > 1 || KANJI.test(stem)) verbStems.push(stem);
          (forms || []).forEach(function (f) { addForm(map, f.jp, Object.assign({ note: f.label }, base)); });
          return;
        }
        if (!r.jp) return;
        addForm(map, r.jp, { t: r.adj ? "adj" : "word", id: r.id, en: r.english, enNote: r.enNote || "", cls: r.adj ? r.adj + "-adjective" : "" });
        if (r.adj === "i") {
          [false, true].forEach(function (neg) {
            var f = statePast(r.id, neg);
            if (f) addForm(map, f.jp, { t: "adj", id: r.id, base: r.jp, en: r.english, cls: "i-adjective", note: f.note });
          });
        }
      });
    });
    return map;
  }
  // Which particles the Particles table explains, for a particle in my own
  // sentence (its general meaning only -- this sentence's role isn't known).
  function particleMeaning(p) {
    var t = (R.data && R.data.vocabularyTables || []).filter(function (x) { return x.title === "Particles"; })[0];
    var r = t && t.rows.filter(function (x) { return plainOf(x.jp) === p; })[0];
    return r ? p + ": usually " + r.english : "";
  }
  // を is only ever a particle. The others count as one only straight after
  // a noun raume knows (今日は, 7時に) -- elsewhere they may be part of a word.
  var AFTER_NOUN = "はがにでともへの";
  // です and its past are never で + a verb (雨でした).
  var COPULA = ["じゃありませんでした", "じゃなかったです", "じゃありません", "じゃないです", "でした", "です"];
  function segmentText(str, manual) {
    if (!wordMap) wordMap = buildWordMap();
    var segs = [], parts = [], i = 0, afterNoun = false;
    while (i < str.length) {
      var m = manual[i];
      if (m) { segs.push({ kanji: m.kanji, reading: m.reading, m: 1 }); i += m.kanji.length; afterNoun = false; continue; }
      var cop = COPULA.filter(function (c) { return str.substr(i, c.length) === c; })[0];
      if (cop && !overlapsManual(manual, i, cop.length)) { segs.push(T(cop)); i += cop.length; afterNoun = false; continue; }
      var hit = null, len;
      for (len = Math.min(longestKey, str.length - i); len > 0; len--) {
        var key = str.substr(i, len);
        if (wordMap[key] && !overlapsManual(manual, i, len)) { hit = wordMap[key]; break; }
      }
      if (hit) {
        segs = segs.concat(copy(hit.segs));
        parts.push(Object.assign({}, hit, { jp: copy(hit.segs), segs: undefined }));
        i += len;
        afterNoun = hit.t === "word";
        continue;
      }
      var ch = str.charAt(i);
      if (ch === "を" || (afterNoun && AFTER_NOUN.indexOf(ch) !== -1)) {
        segs.push(P(ch));
        if (!parts.some(function (p) { return p.t === "particle" && p.jp[0].p === ch; })) {
          var note = particleMeaning(ch);
          if (note) parts.push({ t: "particle", jp: [P(ch)], note: note });
        }
      } else if (KANJI.test(ch)) segs.push({ kanji: ch, reading: "" });
      else segs.push(T(ch));
      afterNoun = false;
      i++;
    }
    return { segs: tidy(segs), parts: parts };
  }
  function overlapsManual(manual, at, len) {
    for (var k = at; k < at + len; k++) if (manual[k]) return true;
    return false;
  }
  // The typed text, with 漢字(よみ) taken out: the plain sentence, plus each
  // hand-set reading by where its kanji starts.
  function readManual(input) {
    var manual = {}, plain = "", last = 0, m;
    MANUAL.lastIndex = 0;
    while ((m = MANUAL.exec(input))) {
      plain += input.slice(last, m.index);
      manual[plain.length] = { kanji: m[1], reading: m[2] };
      plain += m[1];
      last = m.index + m[0].length;
    }
    return { plain: plain + input.slice(last), manual: manual };
  }
  // The sentence as I edit it: its plain text, with a reading I set by hand
  // written out again (漢字(よみ)) so it can be corrected; every other reading
  // stays with its kanji unless I change that stretch (resegment).
  function editableText(segs) {
    return segs.map(function (s) {
      if (s.p) return s.p;
      if (!s.kanji) return s.text || "";
      return s.m && s.reading ? s.kanji + "(" + s.reading + ")" : s.kanji;
    }).join("");
  }
  // An edit keeps whatever it didn't touch: the old pieces before and after
  // the changed stretch stay exactly as they were (readings, particles);
  // only the stretch I changed is read again.
  function resegment(oldSegs, input) {
    var mr = readManual(input), str = mr.plain, old = oldSegs || [];
    var oldStr = plainOf(old), shift = str.length - oldStr.length;
    var pre = 0;
    while (pre < str.length && pre < oldStr.length && str[pre] === oldStr[pre]) pre++;
    var suf = 0;
    while (suf < str.length - pre && suf < oldStr.length - pre && str[str.length - 1 - suf] === oldStr[oldStr.length - 1 - suf]) suf++;
    // A hand-set reading in the new text claims its kanji, so the old piece
    // under it is read again; so is everything in the stretch I changed.
    var manualAt = Object.keys(mr.manual).map(Number);
    function claimed(from, to) {
      return manualAt.some(function (k) { return k < to && k + mr.manual[k].kanji.length > from; });
    }
    var kept = [], pos = 0;
    old.forEach(function (s) {
      var n = (s.kanji || s.text || s.p || "").length, from = pos, to = pos + n;
      pos = to;
      var at = to <= pre ? from : from >= oldStr.length - suf ? from + shift : -1;
      if (at !== -1 && !claimed(at, at + n)) kept.push({ s: s, from: at, to: at + n });
    });
    var segs = [], parts = [], cursor = 0;
    function readGap(to) {
      if (to <= cursor) return;
      var manual = {};
      manualAt.forEach(function (k) { if (k >= cursor && k < to) manual[k - cursor] = mr.manual[k]; });
      var r = segmentText(str.slice(cursor, to), manual);
      segs = segs.concat(r.segs);
      parts = parts.concat(r.parts);
    }
    kept.forEach(function (k) {
      if (k.from < cursor) return;
      readGap(k.from);
      segs.push(copy(k.s));
      cursor = k.to;
    });
    readGap(str.length);
    return { segs: tidy(segs), parts: parts };
  }
  // The kanji in a sentence that have no reading yet.
  function unread(segs) {
    return segs.filter(function (s) { return s.kanji && !s.reading; }).map(function (s) { return s.kanji; });
  }
  // Notes kept from the old sentence where the word is still in it, plus
  // notes for words found in what changed; then the sentence's grammar
  // read again from the whole of it.
  function mergedParts(oldParts, newParts, segs) {
    var text = plainOf(segs), out = [], seen = {};
    function key(p) { return p.t + ":" + plainOf(p.jp); }
    (oldParts || []).concat(newParts || []).forEach(function (p) {
      if (p.t === "grammar" || p.t === "slip") return;
      var k = key(p);
      if (seen[k] || text.indexOf(plainOf(p.jp)) === -1) return;
      seen[k] = 1;
      out.push(p);
    });
    return out.concat(grammarOf(text, out));
  }
  // The joins and forms a diary sentence leans on, and the two slips a
  // beginner makes most -- each said once, in words.
  var NO_NI = /(今日|きょう|毎日|まいにち|きのう|あした|けさ|こんばん|今週|こんしゅう|先週|せんしゅう|毎週|まいしゅう)に(?!は|も)/;
  function goesToDo(text) {
    if (!wordMap) wordMap = buildWordMap();
    return verbStems.some(function (st) { return ["に行", "にいき", "に来", "にき"].some(function (go) { return text.indexOf(st + go) !== -1; }); });
  }
  function grammarOf(text, parts) {
    var out = [];
    function g(jp, note) { out.push({ t: "grammar", jp: [T(jp)], note: note }); }
    if (parts.some(function (p) { return p.t === "verb" && p.note === "て-form"; }) && /[てで]から/.test(text)) g("～てから", "after doing: the first action, then the next");
    else if (parts.some(function (p) { return p.t === "verb" && p.note === "て-form"; }) && /[てで]、/.test(text)) g("～て、", "joins two actions in order: first this, and then that");
    if (/から.*まで/.test(text)) g("～から～まで", "from … until");
    else if (/から、/.test(text) && !/[てで]から、/.test(text)) g("～から、", "because: the reason comes first, then what it caused");
    if (goesToDo(text)) g("～に行きました", "ます-stem + に: went to do it (買います → 買いに)");
    if (/たかった/.test(text)) g("～たかったです", "ます-stem + たかったです: wanted to");
    parts.forEach(function (p) {
      if (p.t !== "adj" || p.cls !== "i-adjective" || p.base) return;
      var w = plainOf(p.jp);
      if (!/い$/.test(w) || text.indexOf(w + "でした") === -1) return;
      var past = /いい$/.test(w) ? w.slice(0, -2) + "よかったです" : w.slice(0, -1) + "かったです";
      out.push({ t: "slip", jp: [T(w + "でした")], fix: past, note: "an い-adjective makes its own past: " + past + ". でした follows a noun or a な-adjective." });
    });
    var m = NO_NI.exec(text);
    if (m) out.push({ t: "slip", jp: [T(m[1] + "に")], fix: m[1], note: m[1] + " takes no に. に goes after a clock time or a date (7時に)." });
    return out;
  }

  // ---------------------------------------------------------------------
  // Storage: this device first, then the account
  // ---------------------------------------------------------------------
  function user() { return dataOps && dataOps.currentUser ? dataOps.currentUser() : null; }
  function client() { return dataOps && dataOps.getClient ? dataOps.getClient() : null; }
  function storeKey() { var u = user(); return "raume-journal-v1:" + (u ? u.id : "guest"); }
  var book = null, bookKey = null;
  function load() {
    var k = storeKey();
    if (book && bookKey === k) return book;
    bookKey = k;
    try { book = JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { book = null; }
    if (!book || typeof book !== "object" || !book.days) book = { days: {}, pulled: null };
    return book;
  }
  function persist() {
    try { localStorage.setItem(bookKey, JSON.stringify(book)); } catch (e) {}
  }
  function dayOf(iso) {
    var b = load();
    return b.days[iso] || { day: iso, s: [], at: null, server: null, dirty: false, rev: 0 };
  }
  function saveDay(d) {
    var b = load();
    d.at = new Date().toISOString();
    d.dirty = true;
    d.rev = (d.rev || 0) + 1;
    b.days[d.day] = d;
    persist();
    schedulePush();
  }
  var pushTimer = null, syncing = null, changed = false;
  function schedulePush() {
    if (!user()) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(sync, 1200);
  }
  function online() { return typeof navigator === "undefined" || navigator.onLine !== false; }
  // Down, then up. A day changed here and not yet saved to the account
  // (dirty) is never overwritten by an older copy from the server.
  function sync() {
    var u = user(), c = client();
    if (!u || !c || !online()) return Promise.resolve(false);
    if (syncing) return syncing;
    var b = load(), key = bookKey;
    syncing = pull(c, u, b).then(function () { return push(c, u, b); }).then(function () {
      syncing = null;
      if (bookKey === key) persist();
      return changed && bookKey === key;
    }, function (err) {
      syncing = null;
      if (bookKey === key) persist();
      console.warn("Journal: couldn't sync", err);
      return false;
    });
    return syncing;
  }
  var PAGE = 500;
  function pull(c, u, b) {
    var since = b.pulled, newest = since;
    changed = false;
    function page(from) {
      var q = c.from("journal_entries").select("day,body,updated_at").eq("user_id", u.id);
      if (since) q = q.gt("updated_at", since);
      return q.order("day").range(from, from + PAGE - 1).then(function (res) {
        if (res.error) throw res.error;
        (res.data || []).forEach(function (r) {
          if (!newest || r.updated_at > newest) newest = r.updated_at;
          changed = true;
          var local = b.days[r.day];
          var take = !local || !local.dirty
            // edited here and there: the later edit wins
            || (local.server !== r.updated_at && r.updated_at > local.at);
          if (take) b.days[r.day] = { day: r.day, s: (r.body && r.body.s) || [], at: r.updated_at, server: r.updated_at, dirty: false, rev: local ? local.rev : 0 };
        });
        if (res.data && res.data.length === PAGE) return page(from + PAGE);
        b.pulled = newest;
      });
    }
    return page(0);
  }
  function push(c, u, b) {
    var dirty = Object.keys(b.days).filter(function (k) { return b.days[k].dirty; });
    return dirty.reduce(function (p, k) {
      return p.then(function () {
        var d = b.days[k], rev = d.rev;
        return c.from("journal_entries").upsert({ user_id: u.id, day: d.day, body: { v: 1, s: d.s } }, { onConflict: "user_id,day" })
          .select("updated_at").single().then(function (res) {
            if (res.error) throw res.error;
            var now = b.days[k];
            now.server = res.data.updated_at;
            if (now.rev === rev) { now.dirty = false; now.at = res.data.updated_at; }
          });
      });
    }, Promise.resolve());
  }

  // ---------------------------------------------------------------------
  // Dates
  // ---------------------------------------------------------------------
  function isoToday() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function dateOf(iso) { var m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(iso || ""); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
  function longDate(iso) {
    var d = dateOf(iso);
    if (!d) return "";
    var o = { weekday: "long", day: "numeric", month: "long" };
    if (d.getFullYear() !== new Date().getFullYear()) o.year = "numeric";
    return d.toLocaleDateString("en-GB", o);
  }
  var WEEKDAY_JP = ["日", "月", "火", "水", "木", "金", "土"];
  function jpDate(iso) {
    var d = dateOf(iso);
    return d ? (d.getMonth() + 1) + "月" + d.getDate() + "日（" + WEEKDAY_JP[d.getDay()] + "）" : "";
  }
  function monthLabel(iso) { var d = dateOf(iso); return d ? d.toLocaleDateString("en-GB", { month: "long", year: "numeric" }) : ""; }

  // ---------------------------------------------------------------------
  // The page
  // ---------------------------------------------------------------------
  var hostEl = null, shownDay = null, wordsOpen = false, pushed = false;
  var BACK = '<svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.5 3.5 6 9l5.5 5.5"/></svg>';
  var SEND = '<svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14.5v-11M4.5 8 9 3.5 13.5 8"/></svg>';
  function chevron() { return shared.chevron ? shared.chevron("right", "jr-chev") : "›"; }
  function speaker(reading) { return R.vocab && R.vocab.speakButtonHtml ? R.vocab.speakButtonHtml(reading) : ""; }

  // What I'm writing but haven't added yet, kept on this device so leaving
  // the page (or the app) never loses it.
  var DRAFT_KEY = "raume-journal-drafts";
  function drafts() { try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || "{}") || {}; } catch (e) { return {}; } }
  function draftKey(key) { return shownDay + ":" + key; }
  function setDraft(key, text) {
    var all = drafts();
    if (text) all[draftKey(key)] = text; else delete all[draftKey(key)];
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(all)); } catch (e) { /* storage full: the field still has it */ }
  }

  function slipsOf(s) { return (s.parts || []).filter(function (p) { return p.t === "slip"; }); }
  function sentenceHtml(s) {
    var slips = slipsOf(s);
    return '<li><button type="button" class="jr-sent" data-sent="' + esc(s.id) + '">' +
      '<span class="jr-jp" lang="ja">' + jpHtml(s.jp) + "</span>" +
      (s.en ? '<span class="jr-en">' + esc(s.en) + "</span>" : "") +
      (slips.length ? '<span class="jr-check">Check: ' + esc(slips.map(function (p) { return plainOf(p.jp); }).join("、")) + "</span>" : "") +
      "</button></li>";
  }
  function questionHtml(q) {
    return '<li class="jr-q"><p class="jr-q-label">Today’s question</p><p class="jr-q-jp" lang="ja">' + jpHtml(J(q.jp)) + '</p><p class="jr-en">' + esc(q.en) + "</p></li>";
  }
  function writeHtml(sec, placeholder) {
    var text = drafts()[draftKey(sec.key)] || "";
    return '<li class="jr-write"><textarea class="jr-field" lang="ja" rows="1" data-write="' + sec.key + '"' +
      ' placeholder="' + esc(placeholder) + '" aria-label="' + esc("Write about " + sec.label.toLowerCase()) + '"' +
      ' autocapitalize="off" autocorrect="off" spellcheck="false">' + esc(text) + "</textarea>" +
      '<button type="button" class="jr-hint-btn" data-hint="' + sec.key + '">Hint</button>' +
      '<button type="button" class="jr-send" data-add="' + sec.key + '" aria-label="Add sentence"' + (text.trim() ? "" : " disabled") + ">" + SEND + "</button></li>";
  }
  // Today, every section asks its question at the top, over what I've
  // written; a past day just has its writing.
  function sectionHtml(d, sec) {
    var list = d.s.filter(function (s) { return s.sec === sec.key; });
    var q = pushed ? null : questionFor(d, sec.key);
    return '<section class="jr-sec" data-sec="' + sec.key + '">' +
      '<h2 class="help-head jr-sec-head">' + esc(sec.label) + "</h2>" +
      '<ul class="jr-card">' + (q ? questionHtml(q) : "") + list.map(sentenceHtml).join("") +
      writeHtml(sec, q ? "Answer in Japanese" : list.length ? "Add a sentence" : "Write in Japanese") + "</ul></section>";
  }
  function entryWords(d) {
    var seen = {}, out = [];
    d.s.forEach(function (s) {
      (s.parts || []).forEach(function (p) {
        if (!p.id || p.t === "particle" || seen[p.id] || !row(p.id)) return;
        seen[p.id] = 1;
        out.push(p);
      });
    });
    return out;
  }
  function wordState(id) { return fc.vocabState ? fc.vocabState(id) : "none"; }
  var STATE_LABEL = { none: "New", active: "In Practice", archived: "Paused" };
  function wordsHtml(d) {
    var words = entryWords(d);
    if (!words.length) return "";
    var fresh = words.filter(function (p) { return wordState(p.id) === "none"; });
    return '<section class="jr-words">' +
      '<button type="button" class="jr-words-head" aria-expanded="' + wordsOpen + '" aria-controls="jrWordsList">' +
      '<span class="jr-words-title">Words in this entry</span><span class="jr-words-count">' + words.length + "</span>" + chevron() + "</button>" +
      '<div id="jrWordsList"' + (wordsOpen ? "" : " hidden") + '><ul class="jr-card jr-word-list">' + words.map(function (p) {
        var st = wordState(p.id);
        return '<li class="jr-word"><span class="jr-word-jp" lang="ja">' + jpHtml(p.base || p.jp) + "</span>" +
          '<span class="jr-word-en">' + esc(meaningOf({ english: p.en })) + "</span>" +
          '<span class="jr-word-st' + (st === "none" ? " jr-new" : "") + '">' + esc(STATE_LABEL[st] || "") + "</span></li>";
      }).join("") + "</ul>" +
      (fresh.length ? '<button type="button" class="fc-btn fc-btn-primary jr-add-words" data-add-words>Add ' + fresh.length + " new word" + (fresh.length === 1 ? "" : "s") + " to Practice</button>" : "") +
      '<p class="jr-flash" role="status" hidden></p></div></section>';
  }
  function entryHtml(d) {
    var reading = d.s.map(function (s) { return readingOf(s.jp); }).join("");
    return '<div class="jr-date"><div><p class="jr-date-jp" lang="ja">' + esc(jpDate(d.day)) + "</p>" +
      '<p class="jr-date-en">' + esc(longDate(d.day)) + "</p></div>" + (reading ? speaker(reading) : "") + "</div>" +
      SECTIONS.map(function (sec) { return sectionHtml(d, sec); }).join("") + wordsHtml(d);
  }
  function historyHtml() {
    var b = load(), today = isoToday();
    var days = Object.keys(b.days).filter(function (k) { return k !== today && b.days[k].s.length; }).sort().reverse();
    if (!days.length) return "";
    var months = [], by = {};
    days.forEach(function (k) { var m = k.slice(0, 7); if (!by[m]) { by[m] = []; months.push(m); } by[m].push(k); });
    var total = Object.keys(b.days).filter(function (k) { return b.days[k].s.length; }).length;
    return '<div class="jr-history"><p class="jr-count">' + total + " entr" + (total === 1 ? "y" : "ies") + "</p>" + months.map(function (m) {
      return '<h2 class="help-head notes-group-head">' + esc(monthLabel(m + "-01")) + "</h2>" +
        '<ul class="notes-card">' + by[m].map(function (k) {
          var first = b.days[k].s[0];
          return '<li><button type="button" class="jr-day" data-day="' + k + '"><span class="jr-day-tx">' +
            '<span class="jr-day-title">' + esc(longDate(k)) + "</span>" +
            '<span class="jr-day-sub" lang="ja">' + esc(plainOf(first.jp)) + "</span></span>" + chevron() + "</button></li>";
        }).join("") + "</ul>";
    }).join("") + "</div>";
  }
  function segHtml() {
    return '<div class="seg fc-tabs jr-seg" role="tablist" aria-label="Notes or Journal">' +
      '<button type="button" class="fc-tab" role="tab" aria-selected="false" data-notes-seg="lessons">Lessons</button>' +
      '<button type="button" class="fc-tab active" role="tab" aria-selected="true" data-notes-seg="journal">Journal</button></div>';
  }
  function pageHtml() {
    var d = dayOf(shownDay);
    if (pushed) {
      return '<div class="notes-nav"><button type="button" class="fc-back" id="jrBack">' + BACK + "Journal</button></div>" +
        '<div class="jr-entry">' + entryHtml(d) + "</div>";
    }
    return '<div class="fc-titlebar notes-titlebar"><h1>Notes</h1></div><div class="notes-toolbar">' + segHtml() + "</div>" +
      '<div class="jr-entry">' + entryHtml(d) + "</div>" + historyHtml();
  }
  // host: #notesPage. day: an ISO date for a past day (a pushed screen), or
  // null for today.
  function render(host, opts) {
    opts = opts || {};
    hostEl = host;
    var wasDay = shownDay;
    pushed = !!opts.day;
    shownDay = opts.day || isoToday();
    if (wasDay !== shownDay) wordsOpen = false;
    load();
    host.classList.add("journal-on");
    host.classList.toggle("notes-reading", pushed);
    host.innerHTML = '<div class="notes-wrap jr-wrap">' + pageHtml() + "</div>";
    fitFields();
    if (!wired) { wire(host); wired = true; }
    sync().then(function (fresh) { if (fresh && isShown()) refresh(); });
  }
  function isShown() { return hostEl && hostEl.classList.contains("journal-on") && !hostEl.hidden; }
  // Redraws in place, keeping the scroll, the field I was typing in and
  // where the caret was. Never while the keyboard is still converting: a
  // redraw then throws the half-typed kana away (a sync landing mid-word
  // split it), so it waits for the conversion to finish.
  var composing = false, refreshLater = false;
  function refresh(focusKey) {
    if (!isShown()) return;
    if (composing) { refreshLater = true; return; }
    var y = window.scrollY, active = document.activeElement;
    var keep = focusKey || (active && active.dataset && active.dataset.write);
    var caret = !focusKey && keep ? [active.selectionStart, active.selectionEnd] : null;
    hostEl.innerHTML = '<div class="notes-wrap jr-wrap">' + pageHtml() + "</div>";
    fitFields();
    window.scrollTo(0, y);
    var f = keep && hostEl.querySelector('[data-write="' + keep + '"]');
    if (!f) return;
    f.focus({ preventScroll: true });
    if (caret && caret[1] <= f.value.length) f.setSelectionRange(caret[0], caret[1]);
    else f.setSelectionRange(f.value.length, f.value.length);
  }
  // A field grows with what I write instead of scrolling inside itself.
  function fit(f) {
    f.rows = 1;
    while (f.scrollHeight > f.clientHeight + 1 && f.rows < 12) f.rows++;
  }
  function fitFields() { if (hostEl) Array.prototype.forEach.call(hostEl.querySelectorAll(".jr-field"), fit); }
  function leave(host) { if (host) host.classList.remove("journal-on"); }

  function findSentence(id) {
    var d = dayOf(shownDay);
    for (var i = 0; i < d.s.length; i++) if (d.s[i].id === id) return { d: d, i: i, s: d.s[i] };
    return null;
  }
  function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function sectionIndex(key) { for (var i = 0; i < SECTIONS.length; i++) if (SECTIONS[i].key === key) return i; return 0; }
  // My Japanese, read into a sentence: readings for the words raume knows,
  // a 。 if I left it off, and its notes written down now.
  function sentenceFrom(input, old) {
    var text = String(input || "").replace(/\s*\n\s*/g, "").trim();
    if (!text) return null;
    var r = resegment(old ? old.jp : [], text), segs = r.segs;
    if (!/[。！？!?]$/.test(plainOf(segs))) segs = tidy(segs.concat([T("。")]));
    return { jp: segs, parts: mergedParts(old && old.parts, r.parts, segs) };
  }
  // Several sentences typed at once become several rows; a new line ends
  // one too.
  function splitSentences(text) {
    return (String(text).match(/[^。！？!?\n]+[。！？!?]*/g) || []).map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function addWritten(key) {
    var f = hostEl && hostEl.querySelector('[data-write="' + key + '"]');
    if (!f || !f.value.trim()) return;
    var d = dayOf(shownDay), at = 0;
    d.s.forEach(function (x, i) { if (sectionIndex(x.sec) <= sectionIndex(key)) at = i + 1; });
    var added = splitSentences(f.value).map(function (t) {
      var s = sentenceFrom(t);
      return s && Object.assign({ id: newId(), sec: key, how: "own", en: "" }, s);
    }).filter(Boolean);
    if (!added.length) return;
    d.s.splice.apply(d.s, [at, 0].concat(added));
    saveDay(d);
    setDraft(key, "");
    refresh(key);
  }

  // ---------------------------------------------------------------------
  // Sheets: the kanji sheet's card (bottom sheet on a phone)
  // ---------------------------------------------------------------------
  var sheet = null;
  function openSheet(html, cls) {
    closeSheet();
    var scrim = document.createElement("div");
    scrim.className = "kanji-scrim jr-scrim";
    var el = document.createElement("div");
    el.className = "kanji-sheet jr-sheet" + (cls ? " " + cls : "");
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.innerHTML = '<div class="ks-grab" aria-hidden="true"></div>' + html;
    document.body.appendChild(scrim);
    document.body.appendChild(el);
    sheet = { el: el, scrim: scrim, opener: document.activeElement };
    scrim.addEventListener("click", closeSheet);
    el.addEventListener("click", onSheetClick);
    el.addEventListener("input", onSheetInput);
    el.addEventListener("submit", function (e) { e.preventDefault(); });
    document.addEventListener("keydown", onKey);
    var focus = el.querySelector("[autofocus]");
    if (focus) focus.focus({ preventScroll: true });
    return el;
  }
  function closeSheet(keepFocus) {
    if (!sheet) return;
    document.removeEventListener("keydown", onKey);
    sheet.el.remove();
    sheet.scrim.remove();
    var o = sheet.opener;
    sheet = null;
    hint = null;
    if (!keepFocus && o && o.focus && document.contains(o)) o.focus({ preventScroll: true });
  }
  function onKey(e) { if (e.key === "Escape") closeSheet(); }
  function topBar(left, title, right) {
    return '<div class="we-top">' + left + '<p class="we-title">' + esc(title) + "</p>" + right + "</div>";
  }

  // Hint: only when I ask. How to answer today's question, raume's words by
  // English or romaji (a tap writes one in where I was typing), and the
  // diary's patterns.
  var hint = null, allWords = null;
  function wordList() {
    if (allWords) return allWords;
    allWords = [];
    (R.data && R.data.vocabularyTables || []).forEach(function (t) {
      if (t.tableClass === "vocab-kanji" || t.tableClass === "vocab-sentences") return;
      t.rows.forEach(function (r) { if (r.id && (r.jp || r.forms)) allWords.push(r); });
    });
    return allWords;
  }
  function openHint(key) {
    var f = hostEl.querySelector('[data-write="' + key + '"]');
    hint = { key: key, at: f ? [f.selectionStart, f.selectionEnd] : null, q: "" };
    var sec = SECTIONS[sectionIndex(key)];
    openSheet(topBar('<span aria-hidden="true"></span>', "Hint · " + sec.label, '<button type="button" class="we-save" data-close>Done</button>') +
      '<div class="jr-hint-q"></div>' +
      '<label class="search-box jr-pick-search"><input type="search" data-hint-q placeholder="Search English or romaji" aria-label="Search words and patterns" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false"></label>' +
      '<div class="jr-hint-list"></div>', "word-edit-sheet jr-hint-sheet");
    drawHint();
  }
  function hintQuestion() {
    return pushed ? null : questionFor(dayOf(shownDay), hint.key);
  }
  function drawHint() {
    if (!sheet || !hint) return;
    var q = hintQuestion(), box = sheet.el.querySelector(".jr-hint-q");
    box.innerHTML = q ? '<p class="ks-group-head">Today’s question</p><div class="ks-card">' +
      '<div class="jr-big"><p class="jr-q-jp" lang="ja">' + jpHtml(J(q.jp)) + '</p><p class="jr-en">' + esc(q.en) + "</p></div>" +
      (q.a ? '<div class="ks-row ks-row-sub jr-part"><span class="ks-label">How to answer</span>' + q.a.split(" / ").map(function (a) {
        return '<span class="jr-frame" lang="ja">' + jpHtml(J(a)) + "</span>";
      }).join("") + '<span class="ks-sub">' + esc(q.n) + "</span></div>"
        : '<div class="ks-row ks-row-sub jr-part"><span class="ks-sub">' + esc(q.n) + "</span></div>") +
      '<button type="button" class="ks-row jr-act" data-another>Another question</button></div>' : "";
    drawHintList();
  }
  function fold(s) { var kr = R.kanaRomaji; return kr && kr.foldRomaji ? kr.foldRomaji(s) : String(s).toLowerCase(); }
  // A word whose meaning is the search scores highest, then one whose
  // meaning starts with it, then romaji that starts with it ("shop" finds
  // 店 before しょっぱい).
  function wordScore(r, q) {
    var en = String(r.english || "").toLowerCase(), ro = fold(r.romaji || (r.forms && r.forms[0].romaji) || ""), fq = fold(q);
    var jp = segsOf(r), kana = readingOf(jp), plain = plainOf(jp);
    var meanings = en.split(",").map(function (x) { return x.replace(/\(.*?\)/g, "").replace(/^to /, "").trim(); });
    if (meanings.indexOf(q.replace(/^to /, "")) !== -1 || ro === fq || kana === q || plain === q) return 3;
    if (new RegExp("\\b" + q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).test(en) || kana.indexOf(q) === 0) return 2;
    if (ro.indexOf(fq) === 0 || (q.length > 2 && (en.indexOf(q) !== -1 || ro.indexOf(fq) !== -1))) return 1;
    return 0;
  }
  function drawHintList() {
    var box = sheet.el.querySelector(".jr-hint-list"), q = hint.q.trim().toLowerCase();
    var pats = PATTERNS.filter(function (p) { return !q || (p.en + " " + p.k).toLowerCase().indexOf(q) !== -1; });
    var words = !q ? [] : wordList().map(function (r) { return { r: r, n: wordScore(r, q) }; })
      .filter(function (x) { return x.n; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 20);
    var html = "";
    if (words.length) html += '<p class="ks-group-head">Words</p><div class="ks-card">' + words.map(function (x) { return hintWordHtml(x.r); }).join("") + "</div>";
    if (pats.length) html += '<p class="ks-group-head">' + (q ? "Patterns" : "Diary patterns") + '</p><div class="ks-card">' + pats.map(function (p) {
      return '<div class="ks-row ks-row-sub jr-part"><span class="jr-part-jp" lang="ja">' + jpHtml(J(p.jp)) + "</span>" +
        '<span class="ks-val">' + esc(p.en) + '</span><span class="ks-sub">' + esc(p.n) + "</span></div>";
    }).join("") + "</div>";
    if (!html) html = '<p class="jr-pick-empty">Nothing matches.</p>';
    box.innerHTML = html;
  }
  // A word row writes its dictionary form in; a verb or an い-adjective
  // also offers the forms a diary uses.
  function hintWordHtml(r) {
    var base = segsOf(r), forms = [];
    if (r.type === "verb-pair") {
      var vf = vidx.verbFormsOf ? vidx.verbFormsOf(r, plainOf, readingOf) : null;
      if (vf) forms = [vf[1], vf[2], vf[6]].map(function (f) { return { jp: f.jp, label: f.label }; });
    } else if (r.adj === "i") {
      [false, true].forEach(function (neg) { var f = statePast(r.id, neg); if (f) forms.push({ jp: f.jp, label: neg ? "wasn’t" : "past" }); });
    }
    return '<div class="ks-row ks-row-sub jr-hint-word">' +
      '<button type="button" class="jr-insert jr-insert-word" data-insert="' + esc(plainOf(base)) + '"><span class="jr-part-jp" lang="ja">' + jpHtml(base) + "</span>" +
      '<span class="ks-val">' + esc(meaningOf(r)) + (r.enNote ? ' <span class="jr-part-note">' + esc(r.enNote) + "</span>" : "") + "</span></button>" +
      (forms.length ? '<span class="jr-forms">' + forms.map(function (f) {
        return '<button type="button" class="jr-insert jr-form" data-insert="' + esc(plainOf(f.jp)) + '" aria-label="' + esc(plainOf(f.jp) + ", " + f.label) + '">' +
          '<span lang="ja">' + esc(plainOf(f.jp)) + '</span><span class="jr-form-label">' + esc(f.label) + "</span></button>";
      }).join("") + "</span>" : "") + "</div>";
  }
  // Writes the word where my cursor was and puts me back in the field.
  function insert(text) {
    var key = hint.key, at = hint.at;
    closeSheet(true);
    var f = hostEl.querySelector('[data-write="' + key + '"]');
    if (!f) return;
    var a = at ? at[0] : f.value.length, b = at ? at[1] : f.value.length;
    f.value = f.value.slice(0, a) + text + f.value.slice(b);
    f.focus({ preventScroll: true });
    f.setSelectionRange(a + text.length, a + text.length);
    onWrite(f);
  }
  function anotherQuestion() {
    var d = dayOf(shownDay);
    d.q = d.q || {};
    d.q[hint.key] = (d.q[hint.key] || 0) + 1;
    saveDay(d);
    refresh();
    drawHint();
  }

  // Tapping a sentence: what's in it, word by word.
  function openSentence(id) {
    var f = findSentence(id);
    if (!f) return;
    var s = f.s;
    var of = function (t) { return (s.parts || []).filter(function (p) { return t(p.t); }); };
    var words = of(function (t) { return t !== "particle" && t !== "grammar" && t !== "slip"; });
    var particles = of(function (t) { return t === "particle"; });
    var grammar = of(function (t) { return t === "grammar"; });
    var slips = of(function (t) { return t === "slip"; });
    var missing = unread(s.jp);
    var html = topBar('<button type="button" class="we-cancel" data-close>Close</button>', "Sentence",
      '<button type="button" class="we-save" data-edit="' + esc(s.id) + '">Edit</button>') +
      '<div class="ks-card jr-big"><div class="jr-big-top"><p class="jr-jp" lang="ja">' + jpHtml(s.jp) + "</p>" + speaker(readingOf(s.jp)) + "</div>" +
      '<p class="jr-ro">' + esc(romajiOf(s.jp)) + "</p>" + (s.en ? '<p class="jr-en">' + esc(s.en) + "</p>" : "") + "</div>" +
      (slips.length ? '<p class="ks-group-head">Check</p><div class="ks-card">' + slips.map(function (p) {
        return '<div class="ks-row ks-row-sub jr-part"><span class="jr-part-jp jr-slip" lang="ja">✕ ' + esc(plainOf(p.jp)) + '</span><span class="jr-part-jp jr-fix" lang="ja">✓ ' + esc(p.fix) + '</span><span class="ks-sub">' + esc(p.note) + "</span></div>";
      }).join("") + "</div>" : "") +
      (missing.length ? '<p class="jr-warn">No reading for ' + esc(missing.join("、")) + " yet: Edit, then write it as " + esc(missing[0]) + "(よみ).</p>" : "") +
      (words.length ? '<p class="ks-group-head">Words</p><div class="ks-card">' + words.map(partRowHtml).join("") + "</div>" : "") +
      (particles.length ? '<p class="ks-group-head">Particles</p><div class="ks-card">' + particles.map(partRowHtml).join("") + "</div>" : "") +
      (grammar.length ? '<p class="ks-group-head">Grammar</p><div class="ks-card">' + grammar.map(partRowHtml).join("") + "</div>" : "") +
      '<div class="ks-card jr-actions"><button type="button" class="ks-row jr-act jr-delete" data-delete="' + esc(s.id) + '">Delete sentence</button></div>';
    openSheet(html, "jr-sent-sheet");
  }
  function partRowHtml(p) {
    var head = jpHtml(p.jp), sub = [];
    if (p.t === "verb" || p.t === "adj") {
      if (p.base && plainOf(p.base) !== plainOf(p.jp)) sub.push(plainOf(p.base) + " → " + p.note);
      else if (p.note) sub.push(p.note);
      if (p.cls) sub.push(p.cls);
    } else if (p.note) sub.push(p.t === "particle" ? p.note.replace(/^[ぁ-ゟ]+:\s*/, "") : p.note);
    var en = p.t === "particle" || p.t === "grammar" ? "" : p.en;
    return '<div class="ks-row ks-row-sub jr-part"><span class="jr-part-jp" lang="ja">' + head + "</span>" +
      (en ? '<span class="ks-val">' + esc(en) + (p.enNote ? ' <span class="jr-part-note">' + esc(p.enNote) + "</span>" : "") + "</span>" : "") +
      (sub.length ? '<span class="ks-sub">' + esc(sub.join(" · ")) + "</span>" : "") + "</div>";
  }
  function remove(id) {
    var f = findSentence(id);
    if (!f) return;
    var gone = f.d.s.splice(f.i, 1)[0], at = f.i;
    saveDay(f.d);
    closeSheet();
    refresh();
    if (shared.undoToast) shared.undoToast({ message: "Sentence deleted", onUndo: function () {
      var d = dayOf(shownDay);
      d.s.splice(Math.min(at, d.s.length), 0, gone);
      saveDay(d);
      refresh();
    } });
  }

  // The editor: a sentence changed by hand, and its English.
  var editing = null;
  function openEditor(id) {
    var f = findSentence(id);
    if (!f) return;
    editing = { id: id, old: f.s };
    openSheet(topBar('<button type="button" class="we-cancel" data-close>Cancel</button>', "Edit sentence",
      '<button type="button" class="we-save" data-edit-save>Save</button>') +
      '<form class="we-form" novalidate><div class="ks-card">' +
      '<label class="ks-row we-row jr-text-row"><span class="ks-label">Japanese</span><textarea class="we-input jr-text" lang="ja" rows="2" data-jp autofocus autocapitalize="off" autocorrect="off" spellcheck="false">' + esc(editableText(f.s.jp)) + "</textarea></label>" +
      '<label class="ks-row we-row"><span class="ks-label">English</span><input class="we-input" data-en value="' + esc(f.s.en || "") + '" placeholder="Optional" autocomplete="off"></label>' +
      '</div><p class="jr-hint">A reading for a kanji: 漢字(かんじ)</p>' +
      '<div class="ks-card jr-preview"><p class="jr-jp" lang="ja" data-preview></p></div>' +
      '<p class="jr-warn" data-unread hidden></p></form>', "word-edit-sheet jr-edit-sheet");
    previewEdit();
  }
  function editResult() {
    var ta = sheet && sheet.el.querySelector("[data-jp]");
    return ta ? sentenceFrom(ta.value, editing.old) : null;
  }
  function previewEdit() {
    if (!sheet) return;
    var r = editResult(), box = sheet.el.querySelector("[data-preview]"), warn = sheet.el.querySelector("[data-unread]");
    box.innerHTML = r ? jpHtml(r.jp) : "";
    var missing = r ? unread(r.jp) : [];
    warn.hidden = !missing.length;
    if (missing.length) warn.textContent = "No reading for " + missing.join("、") + ": write " + missing[0] + "(よみ) to add one, or leave it.";
  }
  function saveEdit() {
    var r = editResult(), f = findSentence(editing.id);
    if (!f) { closeSheet(); return; }
    if (!r) { editing = null; remove(f.s.id); return; }
    var en = (sheet.el.querySelector("[data-en]").value || "").trim();
    var same = JSON.stringify(f.s.jp) === JSON.stringify(r.jp);
    if (!same || (f.s.en || "") !== en) {
      f.d.s[f.i] = { id: f.s.id, sec: f.s.sec, how: "own", jp: r.jp, en: en, parts: same ? f.s.parts : r.parts };
      saveDay(f.d);
    }
    editing = null;
    closeSheet();
    refresh();
  }

  function onSheetInput(e) {
    var t = e.target;
    if (t.matches("[data-jp]")) { previewEdit(); return; }
    if (t.matches("[data-hint-q]") && hint) { hint.q = t.value; drawHintList(); }
  }
  function onSheetClick(e) {
    var t = e.target, el;
    if (!t.closest) return;
    if (t.closest("[data-close]")) { editing = null; closeSheet(); return; }
    if (t.closest("[data-edit-save]")) { if (editing) saveEdit(); return; }
    if ((el = t.closest("[data-edit]"))) { openEditor(el.dataset.edit); return; }
    if ((el = t.closest("[data-delete]"))) { remove(el.dataset.delete); return; }
    if ((el = t.closest("[data-insert]")) && hint) { insert(el.dataset.insert); return; }
    if (t.closest("[data-another]") && hint) { anotherQuestion(); return; }
  }

  // ---------------------------------------------------------------------
  // Wiring
  // ---------------------------------------------------------------------
  var wired = false, fromList = false;
  function onWrite(f) {
    fit(f);
    setDraft(f.dataset.write, f.value);
    var send = f.parentNode.querySelector("[data-add]");
    if (send) send.disabled = !f.value.trim();
  }
  function wire(host) {
    host.addEventListener("input", function (e) { if (isShown() && e.target.matches && e.target.matches("[data-write]")) onWrite(e.target); });
    host.addEventListener("compositionstart", function () { composing = true; });
    host.addEventListener("compositionend", function () {
      composing = false;
      if (refreshLater) { refreshLater = false; setTimeout(refresh, 0); }
    });
    // Return is a new line, as in Messages, so a long answer can run over
    // several; the send button adds it, or ⌘Return on a keyboard -- never
    // while the keyboard is still choosing kanji (Return confirms that).
    host.addEventListener("keydown", function (e) {
      if (!isShown() || e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || composing || e.isComposing || e.keyCode === 229) return;
      if (!e.target.matches || !e.target.matches("[data-write]")) return;
      e.preventDefault();
      addWritten(e.target.dataset.write);
    });
    host.addEventListener("click", function (e) {
      if (!isShown()) return;
      var t = e.target, el;
      if (!t.closest) return;
      if ((el = t.closest("[data-add]"))) { addWritten(el.dataset.add); return; }
      if ((el = t.closest("[data-hint]"))) { openHint(el.dataset.hint); return; }
      if ((el = t.closest(".jr-sent"))) { openSentence(el.dataset.sent); return; }
      if ((el = t.closest(".jr-day"))) { fromList = true; if (R.vocab && R.vocab.showNotesPage) R.vocab.showNotesPage({ noteId: "journal-" + el.dataset.day }); return; }
      if (t.closest("#jrBack")) {
        if (fromList) { fromList = false; history.back(); }
        else if (R.vocab && R.vocab.showNotesPage) R.vocab.showNotesPage({ noteId: "journal" });
        return;
      }
      if ((el = t.closest(".jr-words-head"))) {
        wordsOpen = !wordsOpen;
        el.setAttribute("aria-expanded", String(wordsOpen));
        var list = host.querySelector("#jrWordsList");
        if (list) list.hidden = !wordsOpen;
        return;
      }
      if ((el = t.closest("[data-add-words]"))) { addWords(el); return; }
    });
  }
  function addWords(btn) {
    var fresh = entryWords(dayOf(shownDay)).map(function (p) { return p.id; }).filter(function (id) { return wordState(id) === "none"; });
    var line = hostEl.querySelector(".jr-flash");
    btn.disabled = true;
    Promise.resolve(fc.addWords ? fc.addWords(fresh) : 0).then(function (n) {
      refresh();
      var l = hostEl.querySelector(".jr-flash");
      if (l) { l.hidden = false; l.textContent = n ? "Added " + n + " word" + (n === 1 ? "" : "s") + " to Practice. They come up in Study now." : "Couldn’t add them here."; }
    }, function (err) {
      btn.disabled = false;
      if (line) { line.hidden = false; line.textContent = "Couldn’t add the words — " + ((err && err.message) || "check the connection."); }
    });
  }

  if (dataOps && dataOps.onAuthChange) {
    dataOps.onAuthChange(function () { book = null; bookKey = null; if (isShown()) refresh(); sync().then(function (fresh) { if (fresh && isShown()) refresh(); }); });
  }
  window.addEventListener("online", function () { sync().then(function (fresh) { if (fresh && isShown()) refresh(); }); });

  return {
    render: render,
    leave: leave,
    // Typed Japanese read the Journal's way: raume's words with their
    // readings (a note written in Notes takes its furigana from here).
    segments: function (str) { return segmentText(String(str || ""), {}).segs; },
    __testHooks: {
      J: J, QUESTIONS: QUESTIONS, PATTERNS: PATTERNS, questionFor: questionFor, sentenceFrom: sentenceFrom, splitSentences: splitSentences, refresh: refresh,
      resegment: resegment, editableText: editableText, statePast: statePast, verbForm: verbForm,
      romajiOf: romajiOf, plainOf: plainOf, readingOf: readingOf, mergedParts: mergedParts, unread: unread,
      pull: pull, push: push, storeKey: storeKey, reset: function () { book = null; bookKey = null; wordMap = null; }
    }
  };
})();
