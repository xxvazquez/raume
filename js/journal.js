// The Journal (RaumeStudy.journal) -- my diary in Japanese, a day at a
// time. It lives inside Notes (#notes/journal, one past day at
// #notes/journal-YYYY-MM-DD); js/notes.js hands the page over when the
// route asks for it.
//
// I write it myself. Today's page asks a few questions in Japanese, the
// way a teacher sets a diary -- 何時(なんじ)に起(お)きましたか。 -- each over
// the sentences I wrote for it and a field to write in, the question
// already showing the form the answer takes (～ました). The questions come
// from a bank of a few hundred, each practising one N5 pattern; a day deals
// five, I choose how many of them to show (1-5), and one doesn't come back
// for weeks. Tapping a sentence explains it: its words, particles, verb and
// adjective forms, and the two slips a beginner makes most (さむいでした,
// 今日に).
//
// Words raume knows get their readings; 漢字(かんじ) sets one by hand; a
// kanji nobody gave a reading to stays without one rather than a guess.
// Saved as written: each sentence keeps its final Japanese (raume's segment
// format), its English and the word notes it was explained with. Nothing is
// read again from the tables later, so an old entry reads exactly as it did
// even after a table row changes. A word's vocab id is only a link.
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
  // Furigana set as the tables set it (render.js jpGroupedHtml, the W3C's
  // Japanese layout rules): each word's reading centred over it. A bare
  // kanji or an older note's unread text breaks the run and is drawn on
  // its own.
  // `closed`: more follows on the line (another phrase), so a long reading
  // leaves room after its word instead of hanging into the next one.
  // `lead`: what comes just before a phrase on its line -- true, kana (a
  // reading may hang over them); false, a kanji (it may not); left out,
  // the line's start, with room to hang into.
  function jpHtml(segs, closed, lead) {
    var out = "", run = [], first = true;
    function flush() {
      if (!run.length) return;
      var V = R.vocab, o = closed ? { plain: true, endRoom: 0 } : { plain: true };
      o.startRoom = first && lead != null ? (lead ? 1 : 0) : first ? 'x' : 0;
      first = false;
      out += V && V.jpGroupedHtml ? '<span class="jpword">' + V.jpGroupedHtml(run, o).replace(/ data-r="[^"]*"/g, "") + "</span>"
        : run.map(oneHtml).join("");
      run = [];
    }
    (segs || []).forEach(function (s) {
      if ((s.kanji && !s.reading) || /[㐀-鿿]/.test(s.text || "")) { flush(); first = false; out += oneHtml(s); }
      else run.push(s);
    });
    flush();
    return out;
  }
  function rubyOf(kanji, reading) { return R.vocab.plainRuby(esc(kanji), esc(reading), ' class="furigana"'); }
  function oneHtml(s) {
    if (s.p) return '<span class="particle">' + esc(s.p) + "</span>";
    if (s.kanji) {
      return s.reading ? rubyOf(s.kanji, s.reading)
        : '<span class="jr-noread">' + esc(s.kanji) + "</span>";
    }
    if (/[㐀-鿿]/.test(s.text || "")) return textHtml(s.text);
    var finals = R.vocab && R.vocab.finalParticles;
    return finals ? finals(s.text || "").map(function (x) { return x.p ? oneHtml(x) : esc(x.text); }).join("") : esc(s.text || "");
  }
  // Every kanji shows its reading, in notes and checks too: the notes below
  // write theirs as 漢字(よみ); a word an older entry saved bare is read the
  // Journal's way, and old template wording gets its readings back.
  var OLD_NOTES = [["買います → 買いに", "買(か)います → 買(か)いに"], ["(7時に)", "(7時(じ)に)"], ["～に行きました", "～に行(い)きました"]];
  var MARKED = /([㐀-鿿豈-﫿々〆ヶ]+)\(([ぁ-ゟ゠-ヿー]+)\)/g;
  function textHtml(str) {
    str = String(str || "");
    OLD_NOTES.forEach(function (o) { str = str.split(o[0]).join(o[1]); });
    var out = "", last = 0, m;
    MARKED.lastIndex = 0;
    while ((m = MARKED.exec(str))) {
      out += bareHtml(str.slice(last, m.index)) + rubyOf(m[1], m[2]);
      last = m.index + m[0].length;
    }
    return out + bareHtml(str.slice(last));
  }
  function bareHtml(t) {
    if (!/[㐀-鿿]/.test(t)) return esc(t);
    return segmentText(t, {}).segs.map(function (x) {
      return x.kanji ? (x.reading ? rubyOf(x.kanji, x.reading) : esc(x.kanji)) : esc(x.text || x.p || "");
    }).join("");
  }
  function markupOf(segs) {
    return (segs || []).map(function (x) { return x.kanji ? x.kanji + (x.reading ? "(" + x.reading + ")" : "") : (x.text || x.p || ""); }).join("");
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

  // ---------------------------------------------------------------------
  // Conjugation
  // ---------------------------------------------------------------------
  var CLASS_NAME = { godan: "u-verb", ichidan: "ru-verb", irregular: "irregular verb" };
  // ---------------------------------------------------------------------
  // The day's questions
  // ---------------------------------------------------------------------
  // Written as a native writes them, with every reading in brackets,
  // 漢字(かんじ), and every particle in braces, {は} -- JLPT N5 grammar
  // and words only, but for 得意 and 苦手 (上手 of myself sounds like a boast)
  // and 体の調子.
  // The questions, by the N5 pattern each one practises (its key) and a
  // topic: "topic|question|English". The question shows the form its
  // answer takes (～ましたか → ～ました), and opens a small story -- what
  // and then what, where, with whom, how it was, why -- so the answer
  // takes three sentences or more, never one fact. A question's id is its pattern and
  // place (past12), and an answer saved under it keeps the question's text,
  // so add only at the end of a list; never reorder or delete.
  var BANK = {
    past: [
      "am|今朝(けさ){は}何時(なんじ){に}起(お)きました{か}。起(お)きて{から}、何(なに){を}しました{か}。|What time did you get up this morning? What did you do after you got up?",
      "am|今朝(けさ)、何(なに){を}食(た)べました{か}。誰(だれ){が}作(つく)りました{か}。どうでした{か}。|What did you eat this morning? Who made it? How was it?",
      "am|今朝(けさ)、何(なに){を}飲(の)みました{か}。どこ{で}、誰(だれ){と}飲(の)みました{か}。|What did you drink this morning? Where, and who with?",
      "am|何時(なんじ){に}家(いえ){を}出(で)ました{か}。どこ{へ}、何(なに){で}行(い)きました{か}。|What time did you leave home? Where did you go, and how?",
      "am|今朝(けさ)、起(お)きた時(とき)、どうでした{か}。眠(ねむ)かったです{か}、元気(げんき)でした{か}。どうしてです{か}。|How did you feel when you got up this morning? Sleepy or full of energy? Why?",
      "am|今朝(けさ){は}何時(なんじ){に}、どこ{で}朝(あさ)ご飯(はん){を}食(た)べました{か}。誰(だれ){と}食(た)べました{か}。何(なに){を}話(はな)しました{か}。|What time and where did you have breakfast this morning? Who with? What did you talk about?",
      "am|今朝(けさ)、何(なに){を}読(よ)みました{か}。どんな話(はなし)でした{か}。どうでした{か}。|What did you read this morning? What was it about? How was it?",
      "am|今日(きょう){は}どんな服(ふく){を}着(き)ました{か}。何色(なにいろ)でした{か}。どうしてその服(ふく){を}着(き)ました{か}。|What clothes did you wear today? What colour were they? Why did you wear them?",
      "am|今朝(けさ)、誰(だれ){と}話(はな)しました{か}。何(なに){を}話(はな)しました{か}。どうでした{か}。|Who did you talk to this morning? What about? How was it?",
      "food|昼(ひる)ご飯(はん){に}何(なに){を}食(た)べました{か}。どこ{で}、誰(だれ){と}食(た)べました{か}。どうでした{か}。|What did you have for lunch? Where, and who with? How was it?",
      "food|晩(ばん)ご飯(はん){に}何(なに){を}食(た)べました{か}。誰(だれ){が}作(つく)りました{か}。どんな味(あじ)でした{か}。|What did you have for dinner? Who made it? How did it taste?",
      "food|どこ{で}昼(ひる)ご飯(はん){を}食(た)べました{か}。どんな所(ところ)でした{か}。また行(い)きたいです{か}。どうしてです{か}。|Where did you have lunch? What was the place like? Would you go again? Why?",
      "food|誰(だれ){と}晩(ばん)ご飯(はん){を}食(た)べました{か}。何(なに){を}話(はな)しました{か}。どんな晩(ばん)ご飯(はん)でした{か}。|Who did you have dinner with? What did you talk about? What was dinner like?",
      "food|今日(きょう)、どこ{で}晩(ばん)ご飯(はん){を}食(た)べました{か}。どうしてそこ{で}食(た)べました{か}。何(なに){が}おいしかったです{か}。|Where did you have dinner today? Why there? What was good?",
      "food|今日(きょう)、何(なに){を}作(つく)りました{か}。どうやって作(つく)りました{か}。誰(だれ){と}食(た)べました{か}。|What did you make today? How did you make it? Who did you eat it with?",
      "food|今日(きょう)、どんな果物(くだもの){を}食(た)べました{か}。どこ{で}買(か)いました{か}。どうでした{か}。|What fruit did you eat today? Where did you buy it? How was it?",
      "food|今日(きょう)、どんな野菜(やさい){を}食(た)べました{か}。どんな料理(りょうり){に}入(はい)っていました{か}。どうでした{か}。|What vegetables did you eat today? What dish were they in? How was it?",
      "food|今日(きょう){は}何(なに){を}飲(の)みました{か}。いつ、どこ{で}飲(の)みました{か}。どれ{が}一番(いちばん)おいしかったです{か}。|What did you drink today? When and where? Which was the best?",
      "food|今日(きょう)、どんなお菓子(かし){を}食(た)べました{か}。いつ食(た)べました{か}。どんな味(あじ)でした{か}。|What sweets did you eat today? When? How did they taste?",
      "out|今日(きょう)、どこ{へ}行(い)きました{か}。そこ{で}何(なに){を}しました{か}。どうでした{か}。|Where did you go today? What did you do there? How was it?",
      "out|今日(きょう){は}何(なに){に}乗(の)って、どこ{へ}行(い)きました{か}。乗(の)っている時(とき)、何(なに){を}しました{か}。|What did you travel on today, and where did you go? What did you do on the way?",
      "out|今日(きょう){は}何(なに){で}出(で)かけました{か}。どこ{へ}行(い)きました{か}。何分(なんぷん){ぐらい}かかりました{か}。|How did you get about today? Where did you go? About how many minutes did it take?",
      "out|今日(きょう)、何(なに){を}買(か)いました{か}。どこ{で}買(か)いました{か}。どうしてそれ{を}買(か)いました{か}。|What did you buy today? Where? Why did you buy it?",
      "out|今日(きょう)、誰(だれ){に}会(あ)いました{か}。どこ{で}会(あ)いました{か}。何(なに){を}話(はな)しました{か}。|Who did you meet today? Where? What did you talk about?",
      "out|今日(きょう){は}どの{ぐらい}歩(ある)きました{か}。どこ{を}歩(ある)きました{か}。何(なに){を}見(み)ました{か}。|How far did you walk today? Where did you walk? What did you see?",
      "out|何時(なんじ){に}家(いえ){へ}帰(かえ)りました{か}。それ{まで}、どこ{で}何(なに){を}していました{か}。|What time did you get home? Until then, where were you and what were you doing?",
      "out|今日(きょう){は}外(そと){で}何(なに){を}しました{か}。誰(だれ){と}しました{か}。天気(てんき){は}どうでした{か}。|What did you do outside today? Who with? What was the weather like?",
      "work|今日(きょう){は}どんな仕事(しごと){を}しました{か}。誰(だれ){と}しました{か}。何(なに){が}大変(たいへん)でした{か}。|What work did you do today? Who with? What was hard?",
      "work|今日(きょう)、日本語(にほんご){の}勉強(べんきょう){で}何(なに){を}しました{か}。どんな言葉(ことば){を}覚(おぼ)えました{か}。|What did you do in your Japanese study today? What words did you learn?",
      "work|今日(きょう)、何(なに){を}勉強(べんきょう)しました{か}。どこ{で}、何時間(なんじかん)勉強(べんきょう)しました{か}。何(なに){が}難(むずか)しかったです{か}。|What did you study today? Where, and for how many hours? What was hard?",
      "work|今日(きょう)、誰(だれ){に}メール{を}書(か)きました{か}。どんなこと{を}書(か)きました{か}。|Who did you write emails to today? What did you write about?",
      "work|今日(きょう)、誰(だれ){に}電話(でんわ){を}かけました{か}。どうしてかけました{か}。何(なに){を}話(はな)しました{か}。|Who did you phone today? Why? What did you talk about?",
      "work|今日(きょう)、どんな漢字(かんじ){を}書(か)きました{か}。その漢字(かんじ){で}どんな言葉(ことば){を}書(か)きました{か}。|Which kanji did you write today? What words did you write with them?",
      "work|今日(きょう)、日本語(にほんご){で}何(なに){を}読(よ)みました{か}。どんな話(はなし)でした{か}。どんな言葉(ことば){が}難(むずか)しかったです{か}。|What did you read in Japanese today? What was it about? Which words were hard?",
      "home|今日(きょう)、家(いえ){で}何(なに){を}しました{か}。誰(だれ){と}いました{か}。何(なに){が}楽(たの)しかったです{か}。|What did you do at home today? Who were you with? What was fun?",
      "home|今週(こんしゅう){は}いつ洗濯(せんたく){を}しました{か}。掃除(そうじ){や}料理(りょうり){は}いつしました{か}。|When did you do the washing this week? When did you clean and cook?",
      "home|今日(きょう){は}何時(なんじ){に}お風呂(ふろ){に}入(はい)りました{か}。お風呂(ふろ){の}前(まえ){と}後(あと){に}、何(なに){を}しました{か}。|What time did you have your bath today? What did you do before and after it?",
      "home|今日(きょう)、テレビ{で}何(なに){を}見(み)ました{か}。どんな話(はなし)でした{か}。どうでした{か}。|What did you watch on TV today? What was it about? How was it?",
      "home|今日(きょう)、どんな本(ほん){を}読(よ)みました{か}。その本(ほん){は}どうです{か}。どうしてです{か}。|What book did you read today? What do you think of it? Why?",
      "home|今日(きょう)、どんな音楽(おんがく){を}聞(き)きました{か}。いつ、どこ{で}聞(き)きました{か}。一番(いちばん)好(す)きな歌(うた){は}何(なん)でした{か}。|What music did you listen to today? When and where? Which song did you like best?",
      "home|今日(きょう){の}晩(ばん)ご飯(はん){は}、誰(だれ){が}作(つく)りました{か}。何(なに){を}作(つく)りました{か}。どうでした{か}。|Who made dinner today? What did they make? How was it?",
      "people|今日(きょう)、誰(だれ){に}メッセージ{を}送(おく)りました{か}。何(なに){を}書(か)きました{か}。その人(ひと){は}何(なん){と}言(い)いました{か}。|Who did you send a message to today? What did you write? What did they say?",
      "people|今日(きょう)、家族(かぞく){と}何(なに){を}話(はな)しました{か}。いつ、どこ{で}話(はな)しました{か}。|What did you talk about with your family today? When and where?",
      "people|先週(せんしゅう)、誰(だれ){に}会(あ)って、何(なに){を}しました{か}。どうでした{か}。|Who did you see last week, and what did you do? How was it?",
      "people|この前(まえ){の}誕生日(たんじょうび){に}、何(なに){を}もらいました{か}。誰(だれ){に}もらいました{か}。その日(ひ){は}何(なに){を}しました{か}。|What did you get for your last birthday? Who from? What did you do that day?",
      "people|この前(まえ)、誰(だれ){に}何(なに){を}あげました{か}。どうしてです{か}。その人(ひと){は}何(なん){と}言(い)いました{か}。|Who did you last give something to, and what was it? Why? What did they say?",
      "people|今日(きょう)、誰(だれ){に}「ありがとう」{と}言(い)いました{か}。どうしてです{か}。|Who did you say “thank you” to today? Why?",
      "free|今日(きょう)、外(そと){で}何(なに){を}見(み)ました{か}。どこ{で}見(み)ました{か}。どうでした{か}。|What did you see when you were out today? Where? What was it like?",
      "free|今日(きょう){は}何(なに){を}して遊(あそ)びました{か}。誰(だれ){と}遊(あそ)びました{か}。何(なに){が}楽(たの)しかったです{か}。|What did you do for fun today? Who with? What was fun?",
      "free|今日(きょう)、何(なん){の}写真(しゃしん){を}撮(と)りました{か}。どこ{で}撮(と)りました{か}。どうして撮(と)りました{か}。|What did you take photos of today? Where? Why?",
      "free|今日(きょう)、何(なに){を}習(なら)いました{か}。誰(だれ){に}習(なら)いました{か}。どうでした{か}。|What did you learn today? Who from? How was it?",
      "free|週末(しゅうまつ){は}何(なに){を}しました{か}。どこ{へ}行(い)きました{か}。何(なに){が}一番(いちばん)楽(たの)しかったです{か}。|What did you do at the weekend? Where did you go? What was the most fun?",
      "free|先週(せんしゅう){の}日曜日(にちようび){に}何(なに){を}しました{か}。誰(だれ){と}いました{か}。どんな日(ひ)でした{か}。|What did you do last Sunday? Who were you with? What kind of day was it?",
      "free|昨日(きのう){の}夜(よる)、何(なに){を}しました{か}。誰(だれ){と}いました{か}。どうでした{か}。|What did you do last night? Who were you with? How was it?",
      "free|先週(せんしゅう){の}週末(しゅうまつ){は}、どこ{へ}行(い)きました{か}。誰(だれ){と}行(い)きました{か}。そこ{で}何(なに){を}しました{か}。|Where did you go last weekend? Who with? What did you do there?",
      "weather|今日(きょう){の}夜(よる)、外(そと){は}どうでした{か}。暑(あつ)かったです{か}、寒(さむ)かったです{か}。どんな服(ふく){を}着(き)ていました{か}。|What was it like outside this evening? Hot or cold? What were you wearing?",
      "body|今日(きょう){は}何(なに){を}して休(やす)みました{か}。どこ{で}、どの{ぐらい}休(やす)みました{か}。|What did you do to rest today? Where, and for how long?",
      "body|今日(きょう)、体(からだ){の}調子(ちょうし){は}どうでした{か}。どうしてです{か}。|How did you feel today? Why?",
      "time|昨日(きのう){は}何時(なんじ){に}寝(ね)ました{か}。寝(ね)る前(まえ){に}何(なに){を}しました{か}。今朝(けさ){は}どうでした{か}。|What time did you go to bed last night? What did you do before bed? How were you this morning?",
      "time|今日(きょう)、何時(なんじ){に}昼(ひる)ご飯(はん){を}食(た)べました{か}。昼(ひる)ご飯(はん){の}前(まえ){と}後(あと){に}、何(なに){を}しました{か}。|What time did you have lunch today? What did you do before and after it?"
    ],
    habit: [
      "am|毎朝(まいあさ)、何時(なんじ){に}起(お)きます{か}。起(お)きて{から}、まず何(なに){を}します{か}。|What time do you get up every morning? What do you do first?",
      "am|朝(あさ)ご飯(はん){は}いつも何(なに){を}食(た)べます{か}。誰(だれ){が}作(つく)ります{か}。どこ{で}食(た)べます{か}。|What do you usually have for breakfast? Who makes it? Where do you eat it?",
      "am|毎朝(まいあさ)、何(なに){を}飲(の)みます{か}。いつ、どこ{で}飲(の)みます{か}。どうしてそれ{が}好(す)きです{か}。|What do you drink every morning? When and where? Why do you like it?",
      "am|朝(あさ){は}いつも何(なに){を}します{か}。何(なに){が}一番(いちばん)大変(たいへん)です{か}。|What do you usually do in the morning? What's the hardest part?",
      "am|毎朝(まいあさ)、何時(なんじ){に}家(いえ){を}出(で)ます{か}。どこ{へ}、何(なに){で}行(い)きます{か}。何分(なんぷん){ぐらい}かかります{か}。|What time do you leave home each morning? Where do you go, and how? About how many minutes does it take?",
      "food|昼(ひる)ご飯(はん){は}いつもどこ{で}食(た)べます{か}。誰(だれ){と}食(た)べます{か}。よく何(なに){を}食(た)べます{か}。|Where do you usually have lunch? Who with? What do you often eat?",
      "food|よくどんな料理(りょうり){を}作(つく)ります{か}。どうやって作(つく)ります{か}。誰(だれ){と}食(た)べます{か}。|What do you often cook? How do you make it? Who do you eat it with?",
      "food|晩(ばん)ご飯(はん){は}いつも何時(なんじ)ごろ食(た)べます{か}。誰(だれ){と}、どこ{で}食(た)べます{か}。|About what time do you usually have dinner? Who with, and where?",
      "food|外(そと){で}食(た)べる時(とき)、どこ{へ}行(い)きます{か}。どんな店(みせ)です{か}。いつも何(なに){を}食(た)べます{か}。|When you eat out, where do you go? What kind of place is it? What do you usually have?",
      "food|どんな果物(くだもの){を}よく食(た)べます{か}。どこ{で}買(か)います{か}。どうして好(す)きです{か}。|What fruit do you often eat? Where do you buy it? Why do you like it?",
      "food|どんな時(とき){に}お酒(さけ){を}飲(の)みます{か}。誰(だれ){と}飲(の)みます{か}。どんなお酒(さけ){が}好(す)きです{か}。|When do you drink alcohol? Who with? What kind do you like?",
      "out|いつも何(なに){で}出(で)かけます{か}。どうしてです{か}。どこ{へ}よく行(い)きます{か}。|How do you usually get about? Why? Where do you often go?",
      "out|どこ{で}よく買(か)い物(もの){を}します{か}。そこ{で}何(なに){を}買(か)います{か}。どうしてその店(みせ){が}いいです{か}。|Where do you often go shopping? What do you buy there? Why that shop?",
      "out|週末(しゅうまつ){は}よくどこ{へ}行(い)きます{か}。誰(だれ){と}行(い)きます{か}。そこ{で}何(なに){を}します{か}。|Where do you often go at weekends? Who with? What do you do there?",
      "out|よくどの公園(こうえん){へ}行(い)きます{か}。そこ{で}何(なに){を}します{か}。誰(だれ){と}行(い)きます{か}。|Which park do you often go to? What do you do there? Who do you go with?",
      "out|喫茶店(きっさてん){で}{は}、いつも何(なに){を}飲(の)みます{か}。どんな店(みせ){が}好(す)きです{か}。そこ{で}何(なに){を}します{か}。|What do you usually drink at a café? What kind of café do you like? What do you do there?",
      "out|どんな時(とき){に}図書館(としょかん){へ}行(い)きます{か}。そこ{で}何(なに){を}します{か}。どんな本(ほん){を}借(か)ります{か}。|When do you go to the library? What do you do there? What books do you borrow?",
      "work|毎日(まいにち)、日本語(にほんご){を}どの{ぐらい}勉強(べんきょう)します{か}。いつ、どうやって勉強(べんきょう)します{か}。|How long do you study Japanese each day? When, and how?",
      "work|いつもどこ{で}勉強(べんきょう)します{か}。どんな所(ところ)です{か}。どうしてそこ{が}いいです{か}。|Where do you usually study? What is it like? Why is it a good place?",
      "home|毎晩(まいばん)、何時(なんじ){に}寝(ね)ます{か}。何時間(なんじかん){ぐらい}寝(ね)ます{か}。朝(あさ){は}どうです{か}。|What time do you go to bed every night? About how many hours do you sleep? How are you in the morning?",
      "home|夜(よる){は}何時(なんじ)ごろお風呂(ふろ){に}入(はい)ります{か}。お風呂(ふろ){は}好(す)きです{か}。どうしてです{か}。|About what time do you have your bath in the evening? Do you like baths? Why?",
      "home|よくテレビ{で}何(なに){を}見(み)ます{か}。いつ、誰(だれ){と}見(み)ます{か}。どうして好(す)きです{か}。|What do you often watch on TV? When, and who with? Why do you like it?",
      "home|夜(よる){は}いつも何(なに){を}します{か}。誰(だれ){と}います{か}。何(なに){が}一番(いちばん)楽(たの)しいです{か}。|What do you usually do in the evening? Who are you with? What do you enjoy most?",
      "home|いつ洗濯(せんたく){を}します{か}。掃除(そうじ){は}誰(だれ){が}します{か}。家(いえ){の}仕事(しごと){で}、何(なに){が}一番(いちばん)嫌(きら)いです{か}。|When do you do the laundry? Who does the cleaning? Which housework do you dislike most?",
      "people|いつ家族(かぞく){に}電話(でんわ){を}かけます{か}。誰(だれ){と}よく話(はな)します{か}。どんなこと{を}話(はな)します{か}。|When do you phone your family? Who do you talk to most? What do you talk about?",
      "people|週末(しゅうまつ){は}よく誰(だれ){と}会(あ)います{か}。どこ{で}会(あ)います{か}。一緒(いっしょ){に}何(なに){を}します{か}。|Who do you often see at weekends? Where do you meet? What do you do together?",
      "people|友達(ともだち){と}よくどこ{へ}出(で)かけます{か}。そこ{で}何(なに){を}します{か}。どうしてそこ{が}好(す)きです{か}。|Where do you often go with friends? What do you do there? Why do you like it?",
      "people|家族(かぞく){の}中(なか){で}、誰(だれ){と}一番(いちばん)よく話(はな)します{か}。いつ話(はな)します{か}。どんなこと{を}話(はな)します{か}。|Who in your family do you talk to most? When? What do you talk about?",
      "free|休(やす)み{の}日(ひ){は}、朝(あさ)何(なに){を}します{か}。午後(ごご){は}どうです{か}。夜(よる){は}どうです{か}。|On your days off, what do you do in the morning? And the afternoon? And the evening?",
      "free|いつ音楽(おんがく){を}聞(き)きます{か}。どんな音楽(おんがく)です{か}。誰(だれ){の}歌(うた){が}好(す)きです{か}。|When do you listen to music? What kind? Whose songs do you like?",
      "free|いつ、どこ{で}本(ほん){を}読(よ)みます{か}。どんな本(ほん){が}好(す)きです{か}。今(いま)、何(なに){を}読(よ)んでいます{か}。|When and where do you read? What kind of books do you like? What are you reading now?",
      "free|どんな写真(しゃしん){を}よく撮(と)ります{か}。何(なに){で}撮(と)ります{か}。一番(いちばん)好(す)きな写真(しゃしん){は}どんな写真(しゃしん)です{か}。|What kind of photos do you often take? What with? What is your favourite photo like?",
      "free|よくどこ{を}散歩(さんぽ)します{か}。いつ、誰(だれ){と}します{か}。そこ{に}何(なに){が}あります{か}。|Where do you often go for walks? When, and who with? What is there?",
      "free|どんなスポーツ{を}よくします{か}。いつ、どこ{で}します{か}。どうして好(す)きです{か}。|What sport do you often play? When and where? Why do you like it?",
      "weather|雨(あめ){の}日(ひ){は}何(なに){を}します{か}。家(いえ){に}います{か}、出(で)かけます{か}。どうしてです{か}。|What do you do on rainy days? Do you stay in or go out? Why?",
      "weather|寒(さむ)い日(ひ){は}何(なに){を}飲(の)みます{か}。何(なに){を}着(き)ます{か}。何(なに){を}します{か}。|What do you drink on cold days? What do you wear? What do you do?"
    ],
    adjPast: [
      "am|今朝(けさ){の}天気(てんき){は}どうでした{か}。何(なに){を}着(き)て出(で)かけました{か}。午後(ごご){は}どうなりました{か}。|What was the weather like this morning? What did you wear to go out? How did it change in the afternoon?",
      "am|朝(あさ)ご飯(はん){は}何(なん)でした{か}。おいしかったです{か}。どうしてです{か}。|What was breakfast? Was it good? Why?",
      "weather|今日(きょう){は}どの{ぐらい}寒(さむ)かったです{か}。何(なに){を}着(き)ました{か}。外(そと){で}何(なに){を}しました{か}。|How cold was it today? What did you wear? What did you do outside?",
      "weather|今日(きょう){は}朝(あさ){と}夜(よる){と}、どちら{が}寒(さむ)かったです{か}。昼(ひる){は}どうでした{か}。|Which was colder today, the morning or the evening? What was midday like?",
      "weather|今日(きょう){の}空(そら){は}、どんな色(いろ)でした{か}。朝(あさ){と}夕方(ゆうがた){は}どう違(ちが)いました{か}。|What colour was the sky today? How was it different in the morning and the evening?",
      "weather|今週(こんしゅう){は}、どんな天気(てんき)でした{か}。どの日(ひ){が}一番(いちばん)よかったです{か}。その日(ひ){は}何(なに){を}しました{か}。|What was the weather like this week? Which day was best? What did you do that day?",
      "weather|昨日(きのう){は}どんな天気(てんき)でした{か}。外(そと){へ}出(で)ました{か}。何(なに){を}しました{か}。|What was the weather like yesterday? Did you go out? What did you do?",
      "weather|今日(きょう){は}どんな天気(てんき)でした{か}。昨日(きのう){より}暑(あつ)かったです{か}、寒(さむ)かったです{か}。どんな服(ふく){を}着(き)ました{か}。|What was the weather like today? Was it hotter or colder than yesterday? What did you wear?",
      "work|今日(きょう){は}どの{ぐらい}忙(いそが)しかったです{か}。何(なに){を}しました{か}。何(なに){が}一番(いちばん)大変(たいへん)でした{か}。|How busy were you today? What did you do? What was hardest?",
      "work|今日(きょう){の}仕事(しごと){は}どうでした{か}。何(なに){を}しました{か}。何(なに){が}よかったです{か}。|How was work today? What did you do? What went well?",
      "work|今日(きょう){の}日本語(にほんご){の}勉強(べんきょう){で}、何(なに){が}難(むずか)しかったです{か}。どうしてです{か}。何(なに){が}やさしかったです{か}。|What was hard in your Japanese study today? Why? What was easy?",
      "work|今日(きょう)、いつ暇(ひま)でした{か}。何(なに){を}しました{か}。どうでした{か}。|When were you free today? What did you do? How was it?",
      "food|昼(ひる)ご飯(はん){は}どうでした{か}。何(なに){を}食(た)べました{か}。誰(だれ){と}食(た)べました{か}。|How was lunch? What did you have? Who with?",
      "food|この前(まえ)行(い)ったレストラン{は}、どうでした{か}。何(なに){を}食(た)べました{か}。また行(い)きたいです{か}。どうしてです{か}。|How was the restaurant you last went to? What did you eat? Would you go again? Why?",
      "food|今日(きょう)食(た)べた物(もの){で}、何(なに){が}一番(いちばん)おいしかったです{か}。どこ{で}食(た)べました{か}。どんな味(あじ)でした{か}。|Of what you ate today, what was best? Where did you eat it? How did it taste?",
      "out|今日(きょう)行(い)った店(みせ){は}どうでした{か}。何(なに){が}ありました{か}。何(なに){を}買(か)いました{か}。|How was the shop you went to today? What did it have? What did you buy?",
      "out|今日(きょう){の}電車(でんしゃ){は}どうでした{か}。人(ひと){が}多(おお)かったです{か}。電車(でんしゃ){の}中(なか){で}何(なに){を}しました{か}。|How was the train today? Was it crowded? What did you do on the train?",
      "out|今日(きょう)買(か)った物(もの){は}、いくらでした{か}。高(たか)かったです{か}、安(やす)かったです{か}。どうしてそれ{に}しました{か}。|How much was what you bought today? Was it expensive or cheap? Why did you choose it?",
      "free|週末(しゅうまつ){は}何(なに){が}楽(たの)しかったです{か}。誰(だれ){と}いました{か}。何(なに){が}大変(たいへん)でした{か}。|What was fun at the weekend? Who were you with? What was hard?",
      "free|今日(きょう){は}何(なに){が}楽(たの)しかったです{か}。どうしてです{か}。明日(あした){は}何(なに){を}したいです{か}。|What was fun today? Why? What do you want to do tomorrow?",
      "free|この前(まえ)見(み)た映画(えいが){は}、どうでした{か}。どんな話(はなし)でした{か}。誰(だれ){と}見(み)ました{か}。|How was the last film you saw? What was it about? Who did you see it with?",
      "people|今日(きょう)会(あ)った人(ひと){は}、どんな人(ひと)でした{か}。どこ{で}会(あ)いました{か}。何(なに){を}話(はな)しました{か}。|What was the person you met today like? Where did you meet? What did you talk about?",
      "home|今日(きょう)、一番(いちばん)うれしかったこと{は}何(なん)です{か}。どうしてです{か}。誰(だれ){に}話(はな)しました{か}。|What made you happiest today? Why? Who did you tell?",
      "home|今日(きょう){は}どんな日(ひ)でした{か}。朝(あさ){から}夜(よる){まで}、何(なに){を}しました{か}。|What kind of day was it? What did you do from morning to night?",
      "home|今日(きょう){は}何(なに){が}大変(たいへん)でした{か}。どうしてです{か}。その後(あと)、何(なに){を}しました{か}。|What was hard today? Why? What did you do after that?",
      "time|今日(きょう){の}午前(ごぜん){は}、どうでした{か}。何(なに){を}しました{か}。午後(ごご){は}どうでした{か}。|How was this morning? What did you do? How was the afternoon?",
      "free|今日(きょう)、何(なに){が}一番(いちばん)面白(おもしろ)かったです{か}。どうしてです{か}。誰(だれ){と}いました{か}。|What was the most interesting thing today? Why? Who were you with?",
      "time|去年(きょねん){の}冬(ふゆ){は}、どうでした{か}。どこ{に}いました{か}。何(なに){を}しました{か}。|How was last winter? Where were you? What did you do?",
      "time|去年(きょねん){の}夏(なつ){は}どうでした{か}。どこ{へ}行(い)きました{か}。何(なに){が}一番(いちばん)楽(たの)しかったです{か}。|How was last summer? Where did you go? What was the most fun?"
    ],
    adj: [
      "home|家(いえ){の}中(なか){で}、どの部屋(へや){が}一番(いちばん)好(す)きです{か}。どんな部屋(へや)です{か}。そこ{で}何(なに){を}します{か}。|Which room in your home do you like best? What is it like? What do you do there?",
      "home|家(いえ){の}近(ちか)く{は}どんな所(ところ)です{か}。何(なに){が}あります{か}。静(しず)かです{か}、にぎやかです{か}。|What is it like near your home? What is there? Is it quiet or lively?",
      "home|家(いえ){の}近(ちか)く{の}駅(えき){は}、どんな駅(えき)です{か}。家(いえ){から}どの{ぐらい}かかります{か}。いつ使(つか)います{か}。|What is the station near your home like? How long does it take from home? When do you use it?",
      "out|住(す)んでいる町(まち){は}どんな町(まち)です{か}。人(ひと){は}多(おお)いです{か}。何(なに){が}有名(ゆうめい)です{か}。|What is the town you live in like? Are there many people? What is it known for?",
      "out|町(まち){で}一番(いちばん)高(たか)い建物(たてもの){は}何(なん)です{か}。どこ{に}あります{か}。どんな建物(たてもの)です{か}。|What is the tallest building in your town? Where is it? What is it like?",
      "work|日本語(にほんご){の}勉強(べんきょう){は}、どうです{か}。何(なに){が}面白(おもしろ)いです{か}。何(なに){が}難(むずか)しいです{か}。|How is your Japanese study going? What's interesting? What's hard?",
      "work|仕事(しごと){は}どうです{か}。何(なに){が}面白(おもしろ)いです{か}。何(なに){が}大変(たいへん)です{か}。|How is work? What do you find interesting about it? What's hard?",
      "work|会社(かいしゃ){や}学校(がっこう){は}、どんな所(ところ)です{か}。どこ{に}あります{か}。どんな人(ひと){が}います{か}。|What is your workplace or school like? Where is it? What are the people like?",
      "people|家族(かぞく){は}、どんな人(ひと)たちです{か}。誰(だれ){が}一番(いちばん)面白(おもしろ)いです{か}。どうしてです{か}。|What are your family like? Who is the funniest? Why?",
      "people|友達(ともだち){は}どんな人(ひと)です{か}。いつ、どこ{で}会(あ)います{か}。何(なに){を}話(はな)します{か}。|What is your friend like? When and where do you meet? What do you talk about?",
      "people|日本語(にほんご){の}先生(せんせい){は}どんな人(ひと)です{か}。クラス{は}どうです{か}。何(なに){が}好(す)きです{か}。|What is your Japanese teacher like? How is the class? What do you like about it?",
      "weather|今(いま)、外(そと){は}どうです{か}。暑(あつ)いです{か}、寒(さむ)いです{か}。外(そと){へ}出(で)たいです{か}。どうしてです{か}。|What is it like outside now? Hot or cold? Do you want to go out? Why?",
      "weather|今(いま)、どんな天気(てんき)です{か}。朝(あさ){は}どうでした{か}。明日(あした){は}どうでしょう{か}。|What's the weather like now? What was it like this morning? What will it be like tomorrow?",
      "weather|この町(まち){の}冬(ふゆ){は}、どうです{か}。何月(なんがつ){が}一番(いちばん)寒(さむ)いです{か}。冬(ふゆ){は}何(なに){を}します{か}。|What are winters like in this town? Which month is coldest? What do you do in winter?",
      "time|今(いま)、何時(なんじ)です{か}。今日(きょう){は}これから何(なに){を}します{か}。|What time is it now? What else will you do today?",
      "time|今日(きょう){は}何月(なんがつ)何日(なんにち)です{か}。どんな日(ひ)です{か}。|What's the date today? What kind of day is it?",
      "time|今日(きょう){は}何曜日(なんようび)です{か}。この曜日(ようび){は}、いつも何(なに){を}します{か}。|What day is it today? What do you usually do on this day?",
      "body|いつも何時(なんじ)ごろ眠(ねむ)くなります{か}。その時(とき)、何(なに){を}しています{か}。眠(ねむ)い時(とき)、どうします{か}。|About what time do you usually get sleepy? What are you doing then? What do you do when you're sleepy?",
      "free|今(いま)、何(なに){が}一番(いちばん)楽(たの)しいです{か}。どうしてです{か}。いつ、誰(だれ){と}します{か}。|What's the most fun thing for you right now? Why? When, and who with?"
    ],
    like: [
      "food|どんな食(た)べ物(もの){が}好(す)きです{か}。よく作(つく)ります{か}、買(か)います{か}。誰(だれ){と}食(た)べます{か}。|What kind of food do you like? Do you usually make it or buy it? Who do you eat it with?",
      "food|好(す)きな飲(の)み物(もの){は}何(なん)です{か}。いつ飲(の)みます{か}。どうして好(す)きです{か}。|What's your favourite drink? When do you drink it? Why do you like it?",
      "food|どんな甘(あま)い物(もの){が}好(す)きです{か}。どこ{で}買(か)います{か}。一番(いちばん)好(す)きな店(みせ){は}どこです{か}。|What sweet things do you like? Where do you buy them? Which shop is your favourite?",
      "food|日本(にほん){の}料理(りょうり){で}、何(なに){が}一番(いちばん)好(す)きです{か}。どんな料理(りょうり)です{か}。どこ{で}食(た)べました{か}。|Which Japanese dish do you like best? What is it like? Where did you have it?",
      "free|どんな音楽(おんがく){が}好(す)きです{か}。誰(だれ){の}歌(うた){を}よく聞(き)きます{か}。どうして好(す)きです{か}。|What kind of music do you like? Whose songs do you often listen to? Why do you like them?",
      "free|好(す)きな映画(えいが){は}何(なん)です{か}。どんな話(はなし)です{か}。どうして好(す)きです{か}。|What's your favourite film? What is it about? Why do you like it?",
      "free|好(す)きなスポーツ{は}何(なん)です{か}。見(み)るの{が}好(す)きです{か}、するの{が}好(す)きです{か}。どうしてです{か}。|What's your favourite sport? Do you like watching it or playing it? Why?",
      "free|好(す)きな歌(うた){は}何(なん)です{か}。誰(だれ){が}歌(うた)っています{か}。いつよく聞(き)きます{か}。|What's your favourite song? Who sings it? When do you often listen to it?",
      "free|どんな料理(りょうり){が}得意(とくい)です{か}。誰(だれ){に}習(なら)いました{か}。誰(だれ){に}作(つく)ります{か}。|What dishes are you good at? Who taught you? Who do you make them for?",
      "people|家族(かぞく){の}中(なか){で}、誰(だれ){が}一番(いちばん)料理(りょうり){が}上手(じょうず)です{か}。どんな料理(りょうり){を}作(つく)ります{か}。何(なに){が}一番(いちばん)おいしいです{か}。|Who is the best cook in your family? What do they make? What's the most delicious?",
      "free|何(なに){が}得意(とくい)です{か}。何(なに){が}苦手(にがて)です{か}。どうしてです{か}。|What are you good at? What are you bad at? Why?",
      "weather|どの季節(きせつ){が}一番(いちばん)好(す)きです{か}。どうしてです{か}。その季節(きせつ){に}何(なに){を}します{か}。|Which season do you like best? Why? What do you do in that season?",
      "weather|雨(あめ){の}日(ひ){と}晴(は)れ{の}日(ひ){と}、どちら{が}好(す)きです{か}。どうしてです{か}。|Which do you prefer, rainy days or sunny days? Why?",
      "weather|冬(ふゆ){は}何(なに){を}するの{が}好(す)きです{か}。どこ{で}、誰(だれ){と}します{か}。|What do you like doing in winter? Where, and who with?",
      "out|好(す)きな店(みせ){は}どこです{か}。どんな店(みせ)です{か}。そこ{で}よく何(なに){を}買(か)います{か}。|Which shop is your favourite? What is it like? What do you often buy there?",
      "out|好(す)きな町(まち){は}どこです{か}。どんな町(まち)です{か}。どうして好(す)きです{か}。|What's your favourite town? What is it like? Why do you like it?",
      "people|どんな人(ひと){が}好(す)きです{か}。どうしてです{か}。|What kind of people do you like? Why?",
      "home|好(す)きな色(いろ){は}何色(なにいろ)です{か}。その色(いろ){の}どんな物(もの){を}持(も)っています{か}。どうしてその色(いろ){が}好(す)きです{か}。|What's your favourite colour? What things do you have in that colour? Why do you like it?",
      "work|日本語(にほんご){の}勉強(べんきょう){で}、何(なに){が}一番(いちばん)好(す)きです{か}。どうしてです{か}。毎日(まいにち)どの{ぐらい}します{か}。|What do you like best about studying Japanese? Why? How much do you do each day?",
      "work|好(す)きな漢字(かんじ){は}何(なん)です{か}。どうしてです{か}。|What's your favourite kanji? Why?",
      "am|朝(あさ)、何(なに){を}するの{が}好(す)きです{か}。どうしてです{か}。何時(なんじ)ごろします{か}。|What do you like doing in the morning? Why? About what time do you do it?",
      "time|一週間(いっしゅうかん){で}何曜日(なんようび){が}一番(いちばん)好(す)きです{か}。その日(ひ){は}何(なに){を}します{か}。どうして好(す)きです{か}。|Which day of the week do you like best? What do you do that day? Why do you like it?"
    ],
    want: [
      "food|今(いま)、何(なに){が}食(た)べたいです{か}。どうしてです{か}。どこ{で}食(た)べたいです{か}。|What do you want to eat now? Why? Where would you like to eat it?",
      "food|明日(あした)、何(なに){を}作(つく)りたいです{か}。誰(だれ){と}食(た)べたいです{か}。何(なに){を}買(か)います{か}。|What do you want to make tomorrow? Who do you want to eat it with? What will you buy?",
      "food|日本(にほん){で}何(なに){を}食(た)べたいです{か}。どこ{で}食(た)べたいです{か}。どうしてです{か}。|What do you want to eat in Japan? Where? Why?",
      "food|今日(きょう)、何(なに){が}飲(の)みたかったです{か}。どうしてです{か}。何(なに){を}飲(の)みました{か}。|What did you want to drink today? Why? What did you drink?",
      "out|週末(しゅうまつ)、どこ{へ}行(い)きたいです{か}。誰(だれ){と}行(い)きたいです{か}。そこ{で}何(なに){を}したいです{か}。|Where do you want to go at the weekend? Who with? What do you want to do there?",
      "out|日本(にほん){の}どこ{へ}行(い)きたいです{か}。どうしてです{か}。そこ{で}何(なに){を}したいです{か}。|Where in Japan do you want to go? Why? What do you want to do there?",
      "out|今(いま)、何(なに){が}買(か)いたいです{か}。どうしてです{か}。どこ{で}買(か)いたいです{か}。|What do you want to buy now? Why? Where would you buy it?",
      "out|どこ{に}住(す)みたいです{か}。どんな所(ところ)です{か}。どうしてそこ{に}住(す)みたいです{か}。|Where do you want to live? What is it like? Why do you want to live there?",
      "free|明日(あした)、何(なに){を}したいです{か}。誰(だれ){と}したいです{か}。どうしてです{か}。|What do you want to do tomorrow? Who with? Why?",
      "free|次(つぎ){の}休(やす)み{に}何(なに){を}したいです{か}。どこ{へ}行(い)きたいです{か}。誰(だれ){と}行(い)きたいです{か}。|What do you want to do on your next day off? Where do you want to go? Who with?",
      "free|どんな映画(えいが){が}見(み)たいです{か}。どうしてです{か}。誰(だれ){と}見(み)たいです{か}。|What kind of film do you want to see? Why? Who do you want to see it with?",
      "free|何(なに){を}習(なら)いたいです{か}。どうしてです{か}。どこ{で}習(なら)いたいです{か}。|What do you want to learn? Why? Where would you learn it?",
      "free|どんな本(ほん){を}読(よ)みたいです{か}。どうしてです{か}。いつ読(よ)みたいです{か}。|What kind of book do you want to read? Why? When would you read it?",
      "free|今(いま)、一番(いちばん)したいこと{は}何(なん)です{か}。どうしてです{か}。いつできます{か}。|What do you most want to do now? Why? When can you do it?",
      "people|誰(だれ){に}会(あ)いたいです{か}。どうしてです{か}。会(あ)って、何(なに){を}したいです{か}。|Who do you want to see? Why? What do you want to do together?",
      "people|誰(だれ){と}話(はな)したいです{か}。何(なに){を}話(はな)したいです{か}。どうしてです{か}。|Who do you want to talk to? What about? Why?",
      "people|日本(にほん){の}人(ひと){と}何(なに){を}話(はな)したいです{か}。どうしてです{か}。どこ{で}会(あ)いたいです{か}。|What do you want to talk about with Japanese people? Why? Where would you like to meet them?",
      "work|日本語(にほんご){で}何(なに){が}したいです{か}。どうしてです{か}。どこ{で}日本語(にほんご){を}使(つか)いたいです{か}。|What do you want to do in Japanese? Why? Where do you want to use it?",
      "work|どんな仕事(しごと){が}したいです{か}。どうしてです{か}。どこ{で}したいです{か}。|What kind of work do you want to do? Why? Where?",
      "home|今晩(こんばん)、何時(なんじ){に}寝(ね)たいです{か}。寝(ね)る前(まえ){に}何(なに){を}したいです{か}。明日(あした){の}朝(あさ){は}何時(なんじ){に}起(お)きます{か}。|What time do you want to go to bed tonight? What do you want to do before bed? What time will you get up tomorrow?",
      "home|今(いま)、何(なに){が}したいです{か}。どうしてです{か}。誰(だれ){と}したいです{か}。|What do you want to do now? Why? Who with?",
      "home|今日(きょう)、本当(ほんとう){は}何(なに){が}したかったです{か}。でも、何(なに){を}しました{か}。どうしてです{か}。|What did you really want to do today? What did you do instead? Why?",
      "weather|暑(あつ)い日(ひ){は}何(なに){が}飲(の)みたいです{か}。何(なに){が}したいです{か}。どこ{へ}行(い)きたいです{か}。|What do you want to drink on hot days? What do you want to do? Where do you want to go?",
      "body|今(いま)、どこ{で}休(やす)みたいです{か}。どうしてです{か}。そこ{で}何(なに){を}したいです{か}。|Where do you want to rest now? Why? What would you do there?",
      "am|明日(あした){の}朝(あさ)、何(なに){が}食(た)べたいです{か}。誰(だれ){が}作(つく)ります{か}。何時(なんじ){に}食(た)べたいです{か}。|What do you want for breakfast tomorrow? Who will make it? What time do you want to eat?",
      "am|明日(あした){は}何時(なんじ){に}起(お)きたいです{か}。どうしてです{か}。起(お)きて{から}、何(なに){を}したいです{か}。|What time do you want to get up tomorrow? Why? What do you want to do after you get up?"
    ],
    hoshii: [
      "out|今(いま)、何(なに){が}欲(ほ)しいです{か}。どうしてです{か}。いくら{ぐらい}です{か}。|What would you like to have now? Why? About how much is it?",
      "out|誕生日(たんじょうび){に}何(なに){が}欲(ほ)しいです{か}。どうしてです{か}。その日(ひ){は}誰(だれ){と}何(なに){を}したいです{か}。|What do you want for your birthday? Why? What do you want to do that day, and who with?",
      "home|どんな部屋(へや){が}欲(ほ)しいです{か}。部屋(へや){に}何(なに){が}欲(ほ)しいです{か}。どうしてです{か}。|What kind of room would you like? What would you like in it? Why?",
      "home|今(いま)、どんな服(ふく){が}欲(ほ)しいです{か}。何色(なにいろ){が}いいです{か}。いつ着(き)たいです{か}。|What clothes would you like now? What colour? When would you wear them?",
      "free|今(いま)、どんな本(ほん){が}欲(ほ)しいです{か}。どうしてです{か}。どこ{で}読(よ)みたいです{か}。|What book would you like now? Why? Where would you read it?",
      "time|子(こ)ども{の}時(とき)、何(なに){が}欲(ほ)しかったです{か}。どうしてです{か}。今(いま){は}何(なに){が}欲(ほ)しいです{か}。|What did you want as a child? Why? What would you like now?",
      "free|時間(じかん){と}お金(かね){と}、今(いま)どちら{が}もっと欲(ほ)しいです{か}。どうしてです{か}。|Which would you like more of now, time or money? Why?",
      "food|今(いま)、どんな飲(の)み物(もの){が}欲(ほ)しいです{か}。どうしてです{か}。どこ{で}飲(の)みたいです{か}。|What kind of drink would you like now? Why? Where would you like to drink it?"
    ],
    te: [
      "am|起(お)きて、まず何(なに){を}しました{か}。それから、何(なに){を}しました{か}。何時(なんじ){に}家(いえ){を}出(で)ました{か}。|What did you do first after you got up? What did you do next? What time did you leave home?",
      "am|朝(あさ)、顔(かお){を}洗(あら)って、何(なに){を}しました{か}。それから、何(なに){を}食(た)べました{か}。|In the morning, after washing your face, what did you do? What did you eat after that?",
      "out|家(いえ){を}出(で)て、どこ{へ}行(い)きました{か}。そこ{で}何(なに){を}しました{か}。何時(なんじ){に}帰(かえ)りました{か}。|After you left home, where did you go? What did you do there? What time did you get back?",
      "out|今日(きょう)、どこ{へ}行(い)って、何(なに){を}しました{か}。どうでした{か}。|Where did you go today, and what did you do? How was it?",
      "out|今日(きょう){は}、どうやって駅(えき){まで}行(い)きました{か}。何分(なんぷん)かかりました{か}。駅(えき){から}どこ{へ}行(い)きました{か}。|How did you get to the station today? How many minutes did it take? Where did you go from the station?",
      "out|電車(でんしゃ){を}降(お)りて、どこ{へ}行(い)きました{か}。そこ{は}どんな所(ところ)でした{か}。|Where did you go after you got off the train? What was it like there?",
      "food|晩(ばん)ご飯(はん){を}作(つく)って、誰(だれ){と}食(た)べました{か}。何(なに){を}作(つく)りました{か}。どうでした{か}。|After you made dinner, who did you eat it with? What did you make? How was it?",
      "food|何(なに){を}買(か)って、何(なに){を}作(つく)りました{か}。誰(だれ){と}食(た)べました{か}。|What did you buy, and what did you make? Who did you eat it with?",
      "home|家(いえ){へ}帰(かえ)って、まず何(なに){を}しました{か}。それから、何(なに){を}しました{か}。|What did you do first when you got home? What did you do after that?",
      "home|今朝(けさ)、何(なに){を}着(き)て出(で)かけました{か}。どこ{へ}行(い)きました{か}。その服(ふく){は}どうでした{か}。|What did you wear when you went out this morning? Where did you go? How were those clothes?",
      "people|友達(ともだち){に}会(あ)って、何(なに){を}しました{か}。どこ{で}会(あ)いました{か}。何(なに){を}話(はな)しました{か}。|What did you do when you met your friend? Where did you meet? What did you talk about?",
      "people|今日(きょう)、誰(だれ){と}会(あ)って、何(なに){を}話(はな)しました{か}。どうでした{か}。|Who did you see today, and what did you talk about? How was it?",
      "free|週末(しゅうまつ)、どこ{へ}行(い)って、何(なに){を}見(み)ました{か}。誰(だれ){と}行(い)きました{か}。|At the weekend, where did you go and what did you see? Who with?",
      "free|昨日(きのう){の}夜(よる){は}何(なに){を}して、何時(なんじ){に}寝(ね)ました{か}。今朝(けさ){は}どうでした{か}。|What did you do last night, and what time did you go to bed? How were you this morning?"
    ],
    tekara: [
      "am|朝(あさ)ご飯(はん){を}食(た)べて{から}、何(なに){を}しました{か}。どこ{へ}行(い)きました{か}。|What did you do after breakfast? Where did you go?",
      "am|何(なに){を}して{から}、家(いえ){を}出(で)ました{か}。家(いえ){を}出(で)て{から}、どこ{へ}行(い)きました{か}。|What did you do before you left home? Where did you go after you left?",
      "home|家(いえ){へ}帰(かえ)って{から}、何(なに){を}しました{か}。誰(だれ){と}話(はな)しました{か}。|What did you do after you got home? Who did you talk to?",
      "work|仕事(しごと){が}終(お)わって{から}、どこ{へ}行(い)きました{か}。そこ{で}何(なに){を}しました{か}。|Where did you go after work? What did you do there?",
      "home|お風呂(ふろ){に}入(はい)って{から}、何(なに){を}しました{か}。何時(なんじ)ごろ寝(ね)ます{か}。|What did you do after your bath? About what time will you go to bed?",
      "work|日本語(にほんご){を}勉強(べんきょう)して{から}、何(なに){を}しました{か}。今日(きょう){は}何(なに){を}勉強(べんきょう)しました{か}。|What did you do after studying Japanese? What did you study today?",
      "people|友達(ともだち){と}会(あ)って{から}、どこ{へ}行(い)きました{か}。何(なに){を}しました{か}。|Where did you go after meeting your friend? What did you do?",
      "home|今晩(こんばん)、何(なに){を}して{から}寝(ね)ます{か}。明日(あした){は}何(なに){を}します{か}。|What will you do before you go to bed tonight? What will you do tomorrow?"
    ],
    mae: [
      "home|寝(ね)る前(まえ){に}、何(なに){を}します{か}。どうしてです{か}。何時(なんじ){に}寝(ね)ます{か}。|What do you do before bed? Why? What time do you go to bed?",
      "home|毎晩(まいばん)、寝(ね)る前(まえ){に}何(なに){を}飲(の)みます{か}。どうしてです{か}。|What do you drink before bed each night? Why?",
      "am|家(いえ){を}出(で)る前(まえ){に}、何(なに){を}しました{か}。何時(なんじ){に}出(で)ました{か}。どこ{へ}行(い)きました{か}。|What did you do before you left home? What time did you leave? Where did you go?",
      "food|晩(ばん)ご飯(はん){の}前(まえ){に}、何(なに){を}しました{か}。誰(だれ){が}晩(ばん)ご飯(はん){を}作(つく)りました{か}。|What did you do before dinner? Who made dinner?",
      "food|ご飯(はん){を}食(た)べる前(まえ){に}、いつも何(なに){を}します{か}。何(なん){と}言(い)います{か}。どうしてです{か}。|What do you always do before you eat? What do you say? Why?",
      "work|仕事(しごと){の}前(まえ){に}、何(なに){を}します{か}。何時(なんじ){に}仕事(しごと){が}始(はじ)まります{か}。|What do you do before work? What time does work start?",
      "work|日本語(にほんご){を}勉強(べんきょう)する前(まえ){に}、何(なに){を}します{か}。どこ{で}勉強(べんきょう)します{か}。|What do you do before studying Japanese? Where do you study?",
      "out|出(で)かける前(まえ){に}、かばん{に}何(なに){を}入(い)れます{か}。どうしてです{か}。|What do you put in your bag before you go out? Why?",
      "people|友達(ともだち){に}会(あ)う前(まえ){に}、何(なに){を}しました{か}。どこ{で}会(あ)いました{か}。|What did you do before meeting your friend? Where did you meet?",
      "time|三年前(さんねんまえ)、どこ{に}住(す)んでいました{か}。どんな所(ところ)でした{か}。何(なに){を}していました{か}。|Where did you live three years ago? What was it like? What were you doing?",
      "time|十年前(じゅうねんまえ)、何(なに){を}していました{か}。どこ{に}住(す)んでいました{か}。どんな毎日(まいにち)でした{か}。|What were you doing ten years ago? Where did you live? What were your days like?"
    ],
    ato: [
      "home|晩(ばん)ご飯(はん){の}後(あと){で}、何(なに){を}しました{か}。誰(だれ){と}いました{か}。|What did you do after dinner? Who were you with?",
      "food|昼(ひる)ご飯(はん){の}後(あと){で}、何(なに){を}しました{か}。どこ{に}いました{か}。|What did you do after lunch? Where were you?",
      "work|仕事(しごと){の}後(あと){で}、何(なに){を}しました{か}。どこ{へ}行(い)きました{か}。どうでした{か}。|What did you do after work? Where did you go? How was it?",
      "work|日本語(にほんご){の}クラス{の}後(あと){で}、何(なに){を}します{か}。誰(だれ){と}話(はな)します{か}。|What do you do after Japanese class? Who do you talk to?",
      "food|ご飯(はん){の}後(あと){で}、何(なに){を}飲(の)みます{か}。どうしてです{か}。|What do you drink after a meal? Why?",
      "am|朝(あさ)ご飯(はん){の}後(あと){で}、いつも何(なに){を}します{か}。何時(なんじ){に}家(いえ){を}出(で)ます{か}。|What do you usually do after breakfast? What time do you leave home?",
      "out|買(か)い物(もの){の}後(あと){で}、いつも何(なに){を}します{か}。どこ{で}休(やす)みます{か}。|What do you usually do after shopping? Where do you rest?",
      "home|お風呂(ふろ){の}後(あと){で}、何(なに){を}飲(の)みます{か}。それから、何(なに){を}します{か}。|What do you drink after your bath? What do you do after that?"
    ],
    because: [
      "work|今日(きょう){は}忙(いそが)しかったです{か}。どうしてです{か}。何(なに){を}しました{か}。|Were you busy today? Why? What did you do?",
      "body|今日(きょう){は}疲(つか)れました{か}。どうしてです{か}。今晩(こんばん){は}何(なに){を}します{か}。|Are you tired today? Why? What will you do this evening?",
      "work|どうして日本語(にほんご){を}勉強(べんきょう)しています{か}。いつ始(はじ)めました{か}。|Why are you studying Japanese? When did you start?",
      "food|好(す)きな食(た)べ物(もの){は}何(なん)です{か}。どうして好(す)きです{か}。|What's your favourite food? Why do you like it?",
      "weather|どの季節(きせつ){が}嫌(きら)いです{か}。どうしてです{か}。|Which season do you dislike? Why?",
      "out|今日(きょう){は}どこ{へ}出(で)かけました{か}。どうしてです{か}。誰(だれ){と}行(い)きました{か}。|Where did you go today? Why? Who with?",
      "people|今日(きょう)、誰(だれ){に}会(あ)いたかったです{か}。どうしてです{か}。|Who did you want to see today? Why?",
      "home|今日(きょう){は}早(はや)く寝(ね)ます{か}、遅(おそ)く寝(ね)ます{か}。どうしてです{か}。|Are you going to bed early or late today? Why?",
      "am|今朝(けさ){は}、どうしてその時間(じかん){に}起(お)きました{か}。いつも何時(なんじ){に}起(お)きます{か}。|Why did you get up at that time this morning? What time do you usually get up?",
      "time|一週間(いっしゅうかん){で}何曜日(なんようび){が}一番(いちばん)忙(いそが)しいです{か}。どうしてです{か}。|Which day of the week is your busiest? Why?",
      "free|今(いま)、どこ{へ}一番(いちばん)行(い)きたいです{か}。どうしてです{か}。|Where do you most want to go now? Why?",
      "food|嫌(きら)いな食(た)べ物(もの){は}何(なん)です{か}。どうしてです{か}。|What food do you dislike? Why?",
      "work|日本語(にほんご){で}何(なに){が}一番(いちばん)難(むずか)しいです{か}。どうしてです{か}。|What's the hardest thing about Japanese? Why?"
    ],
    toDo: [
      "out|今日(きょう)、どこ{へ}何(なに){を}し{に}行(い)きました{か}。誰(だれ){と}行(い)きました{か}。|Where did you go today, and what for? Who with?",
      "out|スーパー{へ}、よく何(なに){を}買(か)い{に}行(い)きます{か}。どのスーパー{が}好(す)きです{か}。どうしてです{か}。|What do you often go to the supermarket to buy? Which supermarket do you like? Why?",
      "out|週末(しゅうまつ)、何(なに){を}し{に}出(で)かけました{か}。どこ{へ}行(い)きました{か}。どうでした{か}。|What did you go out to do at the weekend? Where did you go? How was it?",
      "food|今週(こんしゅう)、何(なに){を}食(た)べ{に}行(い)きたいです{か}。どこ{へ}行(い)きたいです{か}。誰(だれ){と}行(い)きたいです{か}。|What do you want to go and eat this week? Where? Who with?",
      "free|公園(こうえん){へ}何(なに){を}し{に}行(い)きます{か}。誰(だれ){と}行(い)きます{か}。|What do you go to the park for? Who do you go with?",
      "free|日本(にほん){へ}何(なに){を}し{に}行(い)きたいです{か}。いつ行(い)きたいです{か}。誰(だれ){と}行(い)きたいです{か}。|What do you want to go to Japan for? When? Who with?",
      "people|週末(しゅうまつ)、誰(だれ){の}家(いえ){へ}遊(あそ)び{に}行(い)きたいです{か}。そこ{で}何(なに){を}したいです{か}。|Whose home would you like to visit at the weekend? What would you like to do there?",
      "work|図書館(としょかん){へ}何(なに){を}し{に}行(い)きます{か}。どの{ぐらい}そこ{に}います{か}。|What do you go to the library for? How long do you stay?",
      "people|次(つぎ){の}休(やす)み{に}、誰(だれ){に}会(あ)い{に}行(い)きたいです{か}。どうしてです{か}。会(あ)って、何(なに){を}したいです{か}。|Who would you like to go and see on your next day off? Why? What would you do together?",
      "weather|天気(てんき){が}いい日(ひ){は}、どこ{へ}遊(あそ)び{に}行(い)きます{か}。誰(だれ){と}行(い)きます{か}。そこ{で}何(なに){を}します{か}。|On a fine day, where do you go to have fun? Who with? What do you do there?"
    ],
    exist: [
      "home|部屋(へや){に}何(なに){が}あります{か}。一番(いちばん)好(す)きな物(もの){は}何(なん)です{か}。どうしてです{か}。|What is there in your room? What do you like best in it? Why?",
      "home|机(つくえ){の}上(うえ){に}何(なに){が}あります{か}。机(つくえ){で}何(なに){を}します{か}。|What is on your desk? What do you do at it?",
      "home|家(いえ){の}近(ちか)く{に}何(なに){が}あります{か}。よくどこ{へ}行(い)きます{か}。どうしてです{か}。|What is there near your home? Where do you often go? Why?",
      "home|台所(だいどころ){に}何(なに){が}あります{か}。台所(だいどころ){で}よく何(なに){を}作(つく)ります{か}。|What is there in your kitchen? What do you often make there?",
      "people|兄弟(きょうだい){は}何人(なんにん)います{か}。どんな人(ひと)です{か}。|How many brothers and sisters do you have? What are they like?",
      "people|どんな友達(ともだち){が}います{か}。どこ{に}住(す)んでいます{か}。一緒(いっしょ){に}何(なに){を}します{か}。|What are your friends like? Where do they live? What do you do together?",
      "people|今(いま)、家(いえ){に}誰(だれ){が}います{か}。その人(ひと){は}何(なに){を}しています{か}。|Who is at home now? What are they doing?",
      "out|駅(えき){の}近(ちか)く{に}どんな店(みせ){が}あります{か}。どの店(みせ){へ}よく行(い)きます{か}。そこ{で}何(なに){を}買(か)います{か}。|What kind of shops are near the station? Which do you often go to? What do you buy there?",
      "out|この町(まち){には}、どんな所(ところ){が}あります{か}。どこ{が}一番(いちばん)好(す)きです{か}。どうしてです{か}。|What places are there in this town? Which do you like best? Why?",
      "work|日本語(にほんご){の}クラス{は}何曜日(なんようび){に}あります{か}。どこ{で}あります{か}。クラス{で}何(なに){を}します{か}。|What day is your Japanese class? Where is it? What do you do in class?",
      "work|今週(こんしゅう){は}、どんな宿題(しゅくだい){が}あります{か}。いつします{か}。何(なに){が}難(むずか)しいです{か}。|What homework do you have this week? When will you do it? What's hard?",
      "work|明日(あした){は}何時(なんじ){から}何時(なんじ){まで}仕事(しごと){が}あります{か}。仕事(しごと){の}後(あと){で}何(なに){を}します{か}。|What hours are you working tomorrow? What will you do after work?",
      "time|今週(こんしゅう){は}、何曜日(なんようび){に}時間(じかん){が}あります{か}。その日(ひ){に}何(なに){を}したいです{か}。|Which days do you have free time this week? What do you want to do then?",
      "food|今(いま)、家(いえ){に}どんな食(た)べ物(もの){が}あります{か}。それ{で}何(なに){を}作(つく)ります{か}。|What food is there at home now? What will you make with it?",
      "free|今日(きょう)、どんないいこと{が}ありました{か}。誰(だれ){と}いました{か}。どうでした{か}。|What good things happened today? Who were you with? How did it feel?"
    ],
    count: [
      "food|今日(きょう)、コーヒー{を}何杯(なんばい)飲(の)みました{か}。いつ、どこ{で}飲(の)みました{か}。|How many cups of coffee did you drink today? When and where?",
      "food|今日(きょう)、水(みず){を}何杯(なんばい)飲(の)みました{か}。いつ飲(の)みました{か}。いつも{は}どの{ぐらい}飲(の)みます{か}。|How many glasses of water did you drink today? When? How much do you usually drink?",
      "food|今週(こんしゅう){は}何回(なんかい)料理(りょうり){を}しました{か}。何(なに){を}作(つく)りました{か}。|How many times did you cook this week? What did you make?",
      "food|一日(いちにち){に}何回(なんかい)ご飯(はん){を}食(た)べます{か}。何時(なんじ){に}食(た)べます{か}。どのご飯(はん){が}一番(いちばん)好(す)きです{か}。|How many meals a day do you eat? At what times? Which meal do you like best?",
      "food|昼(ひる)ご飯(はん){は}いくらでした{か}。何(なに){を}食(た)べました{か}。高(たか)かったです{か}、安(やす)かったです{か}。|How much was lunch? What did you have? Was it expensive or cheap?",
      "out|今日(きょう)、いくら使(つか)いました{か}。何(なに){に}使(つか)いました{か}。|How much did you spend today? What on?",
      "out|家(いえ){から}駅(えき){まで}何分(なんぷん){ぐらい}かかります{か}。何(なに){で}行(い)きます{か}。どんな道(みち)です{か}。|About how many minutes is it from your home to the station? How do you get there? What is the way like?",
      "out|今日(きょう)、外(そと){に}何時間(なんじかん)いました{か}。どこ{に}いました{か}。何(なに){を}しました{か}。|How many hours were you outside today? Where were you? What did you do?",
      "work|今日(きょう)、何時間(なんじかん)仕事(しごと){を}しました{か}。何(なに){を}しました{か}。どうでした{か}。|How many hours did you work today? What did you do? How was it?",
      "work|今日(きょう)、何分(なんぷん)日本語(にほんご){を}勉強(べんきょう)しました{か}。何(なに){を}勉強(べんきょう)しました{か}。|How many minutes did you study Japanese today? What did you study?",
      "work|今日(きょう)、漢字(かんじ){を}いくつ書(か)きました{か}。どの漢字(かんじ){が}難(むずか)しかったです{か}。どうしてです{か}。|How many kanji did you write today? Which was hard? Why?",
      "work|一週間(いっしゅうかん){に}何回(なんかい)日本語(にほんご){の}クラス{が}あります{か}。クラス{は}何時間(なんじかん)です{か}。クラス{で}何(なに){が}一番(いちばん)楽(たの)しいです{か}。|How many Japanese classes do you have a week? How many hours is a class? What do you enjoy most in class?",
      "home|昨日(きのう){は}何時間(なんじかん)寝(ね)ました{か}。何時(なんじ){に}起(お)きました{か}。今日(きょう){は}どうでした{か}。|How many hours did you sleep last night? What time did you get up? How was today?",
      "home|家(いえ){に}部屋(へや){が}いくつあります{か}。どんな部屋(へや){が}あります{か}。どの部屋(へや){に}よくいます{か}。|How many rooms are there in your home? What rooms are they? Which one are you in most?",
      "home|一週間(いっしゅうかん){に}何回(なんかい)部屋(へや){を}掃除(そうじ)します{か}。何曜日(なんようび){に}します{か}。掃除(そうじ){の}後(あと){で}何(なに){を}します{か}。|How many times a week do you clean your room? On which days? What do you do afterwards?",
      "home|家(いえ){に}本(ほん){が}何冊(なんさつ){ぐらい}あります{か}。どんな本(ほん){が}多(おお)いです{か}。どの本(ほん){が}一番(いちばん)好(す)きです{か}。|About how many books are there in your home? What kind are most of them? Which is your favourite?",
      "people|家族(かぞく){は}何人(なんにん)です{か}。誰(だれ){が}います{か}。みんな、どこ{に}住(す)んでいます{か}。|How many people are in your family? Who are they? Where do they all live?",
      "people|今日(きょう)、何人(なんにん){と}話(はな)しました{か}。誰(だれ){と}、何(なに){を}話(はな)しました{か}。|How many people did you talk to today? Who, and what about?",
      "people|日本語(にほんご){の}クラス{に}学生(がくせい){が}何人(なんにん)います{か}。どんな人(ひと){が}います{か}。誰(だれ){と}よく話(はな)します{か}。|How many students are in your Japanese class? What are they like? Who do you often talk to?",
      "time|何年(なんねん)日本語(にほんご){を}勉強(べんきょう)しています{か}。どこ{で}始(はじ)めました{か}。何(なに){が}一番(いちばん)上手(じょうず){に}なりました{か}。|How many years have you been studying Japanese? Where did you start? What have you got best at?",
      "free|一(いっ)か月(げつ){に}何回(なんかい)映画(えいが){を}見(み)ます{か}。どこ{で}見(み)ます{か}。誰(だれ){と}見(み)ます{か}。|How many times a month do you watch a film? Where? Who with?"
    ],
    compare: [
      "food|肉(にく){と}魚(さかな){と}、どちら{が}好(す)きです{か}。どうしてです{か}。|Which do you prefer, meat or fish? Why?",
      "food|コーヒー{と}お茶(ちゃ){と}、どちら{を}よく飲(の)みます{か}。どうしてです{か}。いつ飲(の)みます{か}。|Which do you drink more, coffee or tea? Why? When do you drink it?",
      "home|犬(いぬ){と}猫(ねこ){と}、どちら{が}好(す)きです{か}。どうしてです{か}。|Which do you prefer, dogs or cats? Why?",
      "weather|夏(なつ){と}冬(ふゆ){と}、どちら{が}好(す)きです{か}。どうしてです{か}。|Which do you prefer, summer or winter? Why?",
      "weather|今日(きょう){と}昨日(きのう){と}、どちら{が}いい天気(てんき)でした{か}。どう違(ちが)いました{か}。どちら{の}日(ひ){に}外(そと){へ}出(で)ました{か}。|Which day had better weather, today or yesterday? How were they different? Which day did you go out?",
      "work|ひらがな{と}カタカナ{と}、どちら{が}難(むずか)しいです{か}。どうしてです{か}。|Which is harder, hiragana or katakana? Why?",
      "out|電車(でんしゃ){と}バス{と}、どちら{に}よく乗(の)ります{か}。どうしてです{か}。どこ{へ}行(い)きます{か}。|Which do you take more, the train or the bus? Why? Where do you go?",
      "free|本(ほん){と}映画(えいが){と}、どちら{が}好(す)きです{か}。どうしてです{か}。|Which do you prefer, books or films? Why?",
      "am|朝(あさ){と}夜(よる){と}、どちら{が}好(す)きです{か}。どうしてです{か}。|Which do you prefer, mornings or evenings? Why?",
      "time|一年(いちねん){で}何月(なんがつ){が}一番(いちばん)好(す)きです{か}。どうしてです{か}。その月(つき){に}何(なに){を}します{か}。|Which month of the year do you like best? Why? What do you do that month?",
      "people|家族(かぞく){の}中(なか){で}、誰(だれ){が}一番(いちばん)背(せ){が}高(たか)いです{か}。誰(だれ){が}一番(いちばん)若(わか)いです{か}。その人(ひと){は}何(なに){を}しています{か}。|Who is the tallest in your family? Who is the youngest? What do they do?",
      "out|この町(まち){で}一番(いちばん)好(す)きな所(ところ){は}どこです{か}。どうしてです{か}。そこ{で}何(なに){を}します{か}。|What's your favourite place in this town? Why? What do you do there?"
    ],
    toki: [
      "body|疲(つか)れた時(とき)、何(なに){を}します{か}。何(なに){を}飲(の)みます{か}。どうしてです{か}。|What do you do when you're tired? What do you drink? Why?",
      "time|子(こ)ども{の}時(とき)、何(なに){が}好(す)きでした{か}。どうしてです{か}。今(いま){は}どうです{か}。|What did you like as a child? Why? How about now?",
      "time|子(こ)ども{の}時(とき)、どこ{に}住(す)んでいました{か}。どんな所(ところ)でした{か}。誰(だれ){と}住(す)んでいました{か}。|Where did you live as a child? What was it like? Who did you live with?",
      "time|子(こ)ども{の}時(とき)、よく何(なに){を}して遊(あそ)びました{か}。誰(だれ){と}遊(あそ)びました{か}。どこ{で}遊(あそ)びました{か}。|What did you often play as a child? Who with? Where?",
      "weather|暑(あつ)い時(とき)、何(なに){を}食(た)べます{か}。何(なに){を}します{か}。どこ{へ}行(い)きます{か}。|What do you eat when it's hot? What do you do? Where do you go?",
      "body|風邪(かぜ){を}ひいた時(とき)、何(なに){を}食(た)べます{か}。何(なに){を}飲(の)みます{か}。誰(だれ){に}電話(でんわ){を}かけます{か}。|What do you eat when you have a cold? What do you drink? Who do you phone?",
      "free|暇(ひま)な時(とき)、何(なに){を}します{か}。誰(だれ){と}します{か}。どうしてです{か}。|What do you do when you have free time? Who with? Why?",
      "time|学生(がくせい){の}時(とき)、何(なに){を}勉強(べんきょう)しました{か}。どこ{で}勉強(べんきょう)しました{か}。何(なに){が}好(す)きでした{か}。|What did you study as a student? Where? What did you like?",
      "work|日本語(にほんご){が}わからない時(とき)、どうします{か}。誰(だれ){に}聞(き)きます{か}。何(なに){を}見(み)ます{か}。|What do you do when you don't understand some Japanese? Who do you ask? What do you look at?"
    ],
    already: [
      "home|もう晩(ばん)ご飯(はん){を}食(た)べました{か}。何(なに){を}食(た)べました{か}。|Have you had dinner yet? What did you have?",
      "home|もうお風呂(ふろ){に}入(はい)りました{か}。この後(あと)、何(なに){を}します{か}。|Have you had your bath yet? What will you do after this?",
      "work|今日(きょう){の}勉強(べんきょう){は}もう終(お)わりました{か}。明日(あした){は}何(なに){を}します{か}。|Have you finished today's study yet? What will you do tomorrow?",
      "out|今週(こんしゅう){の}買(か)い物(もの){は}もうしました{か}。何(なに){を}買(か)いました{か}。|Have you done this week's shopping yet? What did you buy?",
      "home|今週(こんしゅう){は}もう部屋(へや){を}掃除(そうじ)しました{か}。どこ{を}掃除(そうじ)しました{か}。|Have you cleaned your room yet this week? Which parts did you clean?",
      "people|今週(こんしゅう)、もう家族(かぞく){に}電話(でんわ){を}かけました{か}。何(なに){を}話(はな)しました{か}。|Have you phoned your family yet this week? What did you talk about?",
      "am|今朝(けさ){は}もう外(そと){へ}出(で)ました{か}。どこ{へ}行(い)きました{か}。|Have you been out yet this morning? Where did you go?"
    ],
    become: [
      "weather|寒(さむ)くなって、何(なに){を}買(か)いました{か}。どこ{で}買(か)いました{か}。今(いま)、何(なに){を}着(き)ています{か}。|Now that it's got cold, what have you bought? Where? What are you wearing now?",
      "weather|今日(きょう){は}何時(なんじ)ごろ暗(くら)くなりました{か}。その時(とき)、どこ{で}何(なに){を}していました{か}。|About what time did it get dark today? Where were you then, and what were you doing?",
      "work|日本語(にほんご){は}、前(まえ){より}何(なに){が}上手(じょうず){に}なりました{か}。どうしてです{か}。これから何(なに){が}上手(じょうず){に}なりたいです{か}。|What has got better in your Japanese? Why? What do you want to get better at next?",
      "work|日本語(にほんご){の}勉強(べんきょう){は}、前(まえ){と}どう違(ちが)います{か}。今(いま){は}何(なに){が}できます{か}。|How is studying Japanese different from before? What can you do now?",
      "home|掃除(そうじ){を}して、部屋(へや){は}どうなりました{か}。どこ{を}掃除(そうじ)しました{か}。誰(だれ){と}しました{か}。|How did your room look after cleaning? Where did you clean? Who with?",
      "time|子(こ)ども{の}時(とき)、何(なに){に}なりたかったです{か}。どうしてです{か}。今(いま){は}何(なに){を}しています{か}。|What did you want to be as a child? Why? What do you do now?"
    ],
    plan: [
      "time|明日(あした){は}何時(なんじ){に}起(お)きます{か}。起(お)きて{から}、何(なに){を}します{か}。|What time will you get up tomorrow? What will you do after you get up?",
      "time|明日(あした)、午前(ごぜん){は}何(なに){を}します{か}。午後(ごご){は}どうです{か}。夜(よる){は}どうです{か}。|What will you do tomorrow morning? And the afternoon? And the evening?",
      "out|明日(あした)、どこ{へ}行(い)きます{か}。何(なに){で}行(い)きます{か}。そこ{で}何(なに){を}します{か}。|Where will you go tomorrow? How? What will you do there?",
      "free|今週(こんしゅう){の}週末(しゅうまつ)、何(なに){を}します{か}。誰(だれ){と}します{か}。どうしてです{か}。|What will you do this weekend? Who with? Why?",
      "people|明日(あした)、誰(だれ){に}会(あ)います{か}。どこ{で}会(あ)います{か}。何(なに){を}します{か}。|Who will you see tomorrow? Where? What will you do?",
      "food|明日(あした){の}昼(ひる)ご飯(はん){は}何(なに){を}食(た)べます{か}。どこ{で}、誰(だれ){と}食(た)べます{か}。|What will you have for lunch tomorrow? Where, and who with?",
      "home|今晩(こんばん)、何時(なんじ){に}寝(ね)ます{か}。寝(ね)る前(まえ){に}何(なに){を}します{か}。明日(あした){は}何時(なんじ){に}起(お)きます{か}。|What time will you go to bed tonight? What will you do before bed? What time will you get up tomorrow?",
      "work|明日(あした)、何(なに){を}勉強(べんきょう)します{か}。どこ{で}、どの{ぐらい}します{か}。|What will you study tomorrow? Where, and for how long?",
      "weather|明日(あした){は}、どんな天気(てんき)でしょう{か}。何(なに){を}着(き)ます{か}。何(なに){を}します{か}。|What will the weather be like tomorrow? What will you wear? What will you do?",
      "out|来週(らいしゅう){は}、どこ{へ}出(で)かけます{か}。誰(だれ){と}行(い)きます{か}。そこ{で}何(なに){を}します{か}。|Where are you going next week? Who with? What will you do there?"
    ],
    now: [
      "home|どこ{に}住(す)んでいます{か}。どんな所(ところ)です{か}。何年(なんねん)住(す)んでいます{か}。|Where do you live? What is it like? How many years have you lived there?",
      "home|誰(だれ){と}住(す)んでいます{か}。どんな人(ひと)です{か}。一緒(いっしょ){に}何(なに){を}します{か}。|Who do you live with? What are they like? What do you do together?",
      "home|今(いま)、何(なに){を}着(き)ています{か}。何色(なにいろ)です{か}。どこ{で}買(か)いました{か}。|What are you wearing now? What colour is it? Where did you buy it?",
      "home|今(いま)、何(なに){を}しています{か}。どこ{に}います{か}。誰(だれ){と}います{か}。|What are you doing now? Where are you? Who are you with?",
      "people|今(いま)、家族(かぞく){は}何(なに){を}しています{か}。みんな、どこ{に}います{か}。|What is your family doing now? Where is everyone?",
      "home|今(いま)、何(なに){を}聞(き)いています{か}。誰(だれ){の}歌(うた)です{か}。どうしてそれ{を}聞(き)いています{か}。|What are you listening to now? Whose song is it? Why are you listening to it?",
      "food|お腹(なか){が}空(す)いている時(とき)、何(なに){を}食(た)べます{か}。どこ{で}食(た)べます{か}。誰(だれ){が}作(つく)ります{か}。|What do you eat when you're hungry? Where? Who makes it?",
      "food|今週(こんしゅう){は}、毎日(まいにち)何(なに){を}食(た)べています{か}。どうしてです{か}。誰(だれ){が}作(つく)っています{か}。|What have you been eating each day this week? Why? Who has been cooking?",
      "people|日本語(にほんご){を}話(はな)す人(ひと){を}、誰(だれ)か知(し)っています{か}。どんな人(ひと)です{か}。|Do you know anyone who speaks Japanese? What are they like?",
      "work|どんな仕事(しごと){を}しています{か}。どこ{で}しています{か}。どんなこと{が}大変(たいへん)です{か}。|What kind of work do you do? Where? What's hard about it?",
      "work|どこ{で}日本語(にほんご){を}勉強(べんきょう)しています{か}。どうしてそこ{で}勉強(べんきょう)しています{か}。|Where are you studying Japanese? Why there?",
      "work|今(いま)、どんな本(ほん){を}読(よ)んでいます{か}。どんな話(はなし)です{か}。どうです{か}。|What book are you reading at the moment? What is it about? How are you finding it?",
      "work|今週(こんしゅう)、何(なに){を}勉強(べんきょう)しています{か}。何(なに){が}難(むずか)しいです{か}。|What are you studying this week? What's hard?",
      "free|今(いま)、どんな音楽(おんがく){を}よく聞(き)いています{か}。誰(だれ){の}歌(うた)です{か}。どうして好(す)きです{か}。|What music are you listening to these days? Whose songs? Why do you like them?",
      "free|いつも、どんなかばん{を}持(も)っています{か}。いつ買(か)いました{か}。どうしてそのかばん{が}好(す)きです{か}。|What kind of bag do you usually carry? When did you buy it? Why do you like it?",
      "home|今(いま)、どこ{に}座(すわ)っています{か}。そこ{は}どんな所(ところ)です{か}。そこ{で}何(なに){を}しています{か}。|Where are you sitting now? What is it like there? What are you doing there?",
      "out|かばん{に}何(なに){が}入(はい)っています{か}。どうしてです{か}。一番(いちばん)大切(たいせつ)な物(もの){は}何(なん)です{か}。|What's in your bag? Why? What's the most important thing in it?",
      "time|今日(きょう){の}三時(さんじ)ごろ、何(なに){を}していました{か}。どこ{に}いました{か}。誰(だれ){と}いました{か}。|What were you doing around three today? Where were you? Who with?",
      "time|昨日(きのう){の}今(いま)ごろ、何(なに){を}していました{か}。それから、何(なに){を}しました{か}。|What were you doing this time yesterday? What did you do after that?"
    ],
    open: [
      "am|今朝(けさ){の}こと{を}書(か)いてください。何時(なんじ){に}起(お)きて、何(なに){を}しました{か}。|Write about this morning. What time did you get up, and what did you do?",
      "food|今日(きょう){の}ご飯(はん){の}こと{を}書(か)いてください。いつ、どこ{で}、何(なに){を}食(た)べました{か}。|Write about today's meals. When, where and what did you eat?",
      "out|今日(きょう){の}午後(ごご){の}こと{を}書(か)いてください。どこ{で}、誰(だれ){と}、何(なに){を}しました{か}。|Write about this afternoon. Where, who with and what did you do?",
      "home|今晩(こんばん){の}こと{を}書(か)いてください。何(なに){を}しました{か}。どうでした{か}。|Write about this evening. What did you do? How was it?",
      "people|家族(かぞく){の}こと{を}書(か)いてください。誰(だれ){が}います{か}。どんな人(ひと)たちです{か}。|Write about your family. Who is in it? What are they like?",
      "people|友達(ともだち){の}こと{を}書(か)いてください。名前(なまえ){は}何(なん)です{か}。どんな人(ひと)です{か}。|Write about a friend. What's their name? What are they like?",
      "home|住(す)んでいる部屋(へや){の}こと{を}書(か)いてください。どんな部屋(へや)です{か}。何(なに){が}あります{か}。|Write about the room you live in. What is it like? What is in it?",
      "out|住(す)んでいる町(まち){の}こと{を}書(か)いてください。どこ{に}あります{か}。どんな町(まち)です{か}。|Write about the town you live in. Where is it? What is it like?",
      "weather|今日(きょう){の}天気(てんき){の}こと{を}書(か)いてください。朝(あさ){と}夜(よる){は}どうでした{か}。|Write about today's weather. What was it like in the morning and in the evening?",
      "food|好(す)きな食(た)べ物(もの){の}こと{を}書(か)いてください。どんな味(あじ)です{か}。いつ食(た)べます{か}。|Write about a food you like. How does it taste? When do you eat it?",
      "free|週末(しゅうまつ){の}こと{を}書(か)いてください。どこ{へ}行(い)って、何(なに){を}しました{か}。|Write about the weekend. Where did you go, and what did you do?",
      "work|今日(きょう){の}仕事(しごと){の}こと{を}書(か)いてください。何(なに){を}しました{か}。どうでした{か}。|Write about today's work. What did you do? How was it?",
      "work|日本語(にほんご){の}勉強(べんきょう){の}こと{を}書(か)いてください。いつ、どこ{で}、どうやって勉強(べんきょう)します{か}。|Write about studying Japanese. When, where and how do you study?",
      "time|子(こ)ども{の}時(とき){の}こと{を}書(か)いてください。どこ{に}住(す)んでいました{か}。何(なに){を}して遊(あそ)びました{か}。|Write about when you were a child. Where did you live? What did you play?",
      "time|明日(あした){の}こと{を}書(か)いてください。何(なに){を}します{か}。誰(だれ){に}会(あ)います{か}。|Write about tomorrow. What will you do? Who will you see?",
      "time|今週(こんしゅう){の}こと{を}書(か)いてください。何(なに){が}楽(たの)しかったです{か}。何(なに){が}大変(たいへん)でした{か}。|Write about this week. What was fun? What was hard?",
      "free|好(す)きな季節(きせつ){の}こと{を}書(か)いてください。どうして好(す)きです{か}。その季節(きせつ){に}何(なに){を}します{か}。|Write about your favourite season. Why do you like it? What do you do then?"
    ]
  };
  var QUESTIONS = [], QMAP = {};
  Object.keys(BANK).forEach(function (g) {
    BANK[g].forEach(function (line, i) {
      var f = line.split("|"), q = { id: g + (i + 1), g: g, t: f[0], jp: f[1], en: f[2] };
      QUESTIONS.push(q);
      QMAP[q.id] = q;
    });
  });
  // 漢字(よみ) → segments, for the questions above; {は} marks a particle.
  var BRACKETED = /([㐀-鿿豈-﫿々〆ヶ]+)\(([ぁ-ゟ゠-ヿー]+)\)|\{([^}]+)\}/g;
  function J(str) {
    var out = [], last = 0, m;
    BRACKETED.lastIndex = 0;
    while ((m = BRACKETED.exec(str))) {
      if (m.index > last) out.push(T(str.slice(last, m.index)));
      out.push(m[3] ? P(m[3]) : { kanji: m[1], reading: m[2] });
      last = m.index + m[0].length;
    }
    if (last < str.length) out.push(T(str.slice(last)));
    return out;
  }
  // Each day deals PER_DAY questions from one fixed order of the whole
  // bank (shuffled once, laid out so a day's questions differ in pattern
  // and, where it can, topic), a day's block after the last, round and
  // round: a question comes back only after the whole bank has (76 days),
  // every device deals the same, and nothing needs storing. The count
  // setting shows 1-5 of the day's questions, starting one further on
  // each time round, so with fewer than five a day every question still
  // gets its turn.
  var PER_DAY = 5, COUNT_KEY = "raume-journal-count", DEFAULT_COUNT = 3;
  function rng(seed) {
    return function () {
      seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  var deck = null;
  function deckOrder() {
    if (deck) return deck;
    var rand = rng(2026), pool = QUESTIONS.slice();
    for (var i = pool.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)), x = pool[i]; pool[i] = pool[j]; pool[j] = x; }
    function fits(day, q, topic) { return day.every(function (d) { return d.g !== q.g && (!topic || d.t !== q.t); }); }
    deck = [];
    while (pool.length) {
      var day = deck.slice(deck.length - deck.length % PER_DAY), pick = -1, k;
      for (k = 0; k < pool.length && pick < 0; k++) if (fits(day, pool[k], true)) pick = k;
      for (k = 0; k < pool.length && pick < 0; k++) if (fits(day, pool[k], false)) pick = k;
      deck.push(pool.splice(Math.max(pick, 0), 1)[0]);
    }
    return deck;
  }
  // The day's questions, in the order they're shown.
  function dealt(iso) {
    var m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(iso || "");
    var n = m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5 : 0;
    var days = Math.floor(QUESTIONS.length / PER_DAY), at = (n % days) * PER_DAY, turn = Math.floor(n / days);
    var block = deckOrder().slice(at, at + PER_DAY);
    return block.slice(turn % PER_DAY).concat(block.slice(0, turn % PER_DAY));
  }
  function count() {
    var n = 0;
    try { n = parseInt(localStorage.getItem(COUNT_KEY), 10); } catch (e) {}
    return n >= 1 && n <= PER_DAY ? n : DEFAULT_COUNT;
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
    // 毎年 is read two ways (まいとし / まいねん): the first is the one shown,
    // and either one finds it.
    var ways = Math.max.apply(null, segs.map(function (s) { return (s.reading || "").split(" / ").length; }));
    if (ways > 1) {
      for (var n = 0; n < ways; n++) addForm(map, segs.map(function (s) { return s.reading ? { kanji: s.kanji, reading: s.reading.split(" / ")[n] || s.reading.split(" / ")[0] } : s; }), info);
      return;
    }
    var kana = readingOf(segs), written = plainOf(segs);
    putForm(map, segs, Object.assign({ w: written }, info));
    if (kana !== written) putForm(map, tidy(segs.map(function (s) { return s.p ? P(s.p) : T(s.reading || s.text); })), Object.assign({ w: written, wr: markupOf(segs) }, info));
  }
  // The first table to have a word wins, but an expression of its own beats
  // a verb's form: いただきます before a meal isn't いただく, すみません isn't
  // 住みません. Words that only sound the same (はし: 箸, 橋) are kept side by
  // side, since kana can't say which.
  function putForm(map, segs, info) {
    var key = plainOf(segs);
    if (!key || /[〜~]/.test(key)) return;
    if (!KANJI.test(key) && key.length < 2) return;   // a lone kana is never a word here
    var entry = Object.assign({ segs: segs }, info), had = map[key];
    if (key.length > longestKey) longestKey = key.length;
    if (!had) { map[key] = entry; return; }
    if (had.id === info.id) return;
    // 何人 is far more often "how many people" than a nationality.
    if (key === "何人" && readingOf(segs) === "なんにん") { map[key] = entry; return; }
    // 雨が降ります is ふります, 電車を降ります おります: the sentence says which.
    if (/^降/.test(key) && KANJI.test(key) && readingOf(segs) !== readingOf(had.segs)) had.falls = entry;
    // 一日に三回 is いちにち, a day; 12月一日 the 1st.
    if (key === "一日" && readingOf(segs) === "いちにち") had.span = entry;
    function formOf(x) { return (x.t === "verb" || x.t === "adj") && x.note && x.note !== "dictionary form"; }
    function expression(x) { return x.t === "word" && x.w === key; }
    if (formOf(had) && (expression(info) || (had.w === info.w && !formOf(info)))) { map[key] = entry; return; }
    if (KANJI.test(key) || had.w === info.w || (expression(had) && formOf(info))) return;
    if ([had].concat(had.also || []).some(function (h) { return h.w === info.w || (h.t === info.t && shared.shareMeaning(h.en, info.en)); })) return;
    had.also = (had.also || []).concat([entry]);
  }
  // The verb endings a diary leans on that the tables don't list, each after
  // the ます-stem.
  var STEM_ENDINGS = [["たい", "want to: ～たい"], ["たかった", "wanted to: ～たかった"], ["たくない", "don't want to: ～たくない"],
    ["ましょう", "let's: ～ましょう"]];
  // ...and after the plain negative, its い dropped.
  var NAI_ENDINGS = [["くて", "て-form of the negative: ～なくて"], ["ければなりません", "must: ～なければなりません"], ["ければならない", "must: ～なければならない"]];
  function buildWordMap() {
    var map = {};
    verbStems = [];
    (R.data && R.data.vocabularyTables || []).forEach(function (t) {
      if (t.tableClass === "vocab-kanji" || t.tableClass === "vocab-sentences") return;
      var fn = t.title === "Particles";
      t.rows.forEach(function (r) {
        if (!r.id) return;
        if (r.type === "verb-pair") {
          var forms = vidx.verbFormsOf ? vidx.verbFormsOf(r, plainOf, readingOf) : null;
          var base = { t: "verb", id: r.id, base: r.forms[0].jp, en: r.english, cls: CLASS_NAME[r.verbClass] || "" };
          addForm(map, r.forms[0].jp, Object.assign({ note: "dictionary form" }, base));
          addForm(map, r.forms[1].jp, Object.assign({ note: "polite: ～ます" }, base));
          (forms || []).forEach(function (f) {
            addForm(map, f.jp, Object.assign({ note: f.label }, base));
            if (f.label !== "plain negative" || plainOf(f.jp) === "ない") return;
            var no = tidy(f.jp), tail = no[no.length - 1].text.slice(0, -1);
            NAI_ENDINGS.forEach(function (e) { addForm(map, no.slice(0, -1).concat([T(tail + e[0])]), Object.assign({ note: e[1] }, base)); });
          });
          var masu = r.forms[1].jp, end = masu[masu.length - 1];
          if (!end || !/ます$/.test(end.text || "")) return;
          var stem = tidy(masu.slice(0, -1).concat([T(end.text.slice(0, -2))])), word = plainOf(stem);
          if (word.length > 1 || KANJI.test(word)) verbStems.push(word);
          STEM_ENDINGS.forEach(function (e) { addForm(map, tidy(stem.concat([T(e[0])])), Object.assign({ note: e[1] }, base)); });
          addForm(map, stem, Object.assign({ note: "ます-stem, before に: to go and do it", stem: 1 }, base));
          return;
        }
        if (!r.jp) return;
        addForm(map, r.jp, { t: r.adj ? "adj" : "word", id: r.id, en: r.english, enNote: r.enNote || "", cls: r.adj ? r.adj + "-adjective" : "", fn: fn });
        (vidx.adjFormsOf ? vidx.adjFormsOf(r) : []).forEach(function (f) {
          var info = { t: "adj", id: r.id, base: r.jp, en: r.english, cls: "i-adjective", note: f.label };
          addForm(map, f.jp, info);
          if (/(ない|かった)$/.test(f.ending)) addForm(map, f.jp.concat([T("です")]), Object.assign({}, info, { note: f.label + " (です keeps it polite)" }));
        });
      });
    });
    // Names and words the tables leave out, read but given no note.
    NAMES.forEach(function (n) {
      var segs = J(n);
      [segs, [T(readingOf(segs))]].forEach(function (x) {
        var key = plainOf(x);
        if (!map[key]) map[key] = { segs: x, t: "word", name: true };
        longestKey = Math.max(longestKey, key.length);
      });
    });
    return map;
  }
  var NAMES = ["東京(とうきょう)", "京都(きょうと)", "大阪(おおさか)", "富士山(ふじさん)", "木下(きのした)", "山川(やまかわ)", "中山(なかやま)", "田中(たなか)", "山田(やまだ)", "鈴木(すずき)", "佐藤(さとう)",
    "千葉(ちば)", "横浜(よこはま)", "神戸(こうべ)", "名古屋(なごや)", "広島(ひろしま)", "奈良(なら)", "札幌(さっぽろ)", "福岡(ふくおか)", "沖縄(おきなわ)", "北海道(ほっかいどう)", "年中(ねんじゅう)", "万年筆(まんねんひつ)",
    "会計(かいけい)", "助(たす)かる", "助(たす)かった", "助(たす)かって", "助(たす)かります", "助(たす)かりました", "調子(ちょうし)"];
  // Which particles the Particles table explains, for a particle in my own
  // sentence (its general meaning only -- this sentence's role isn't known).
  function particleMeaning(p) {
    var t = (R.data && R.data.vocabularyTables || []).filter(function (x) { return x.title === "Particles"; })[0];
    var r = t && t.rows.filter(function (x) { return plainOf(x.jp) === p; })[0];
    return r ? p + ": usually " + r.english : "";
  }
  // ---------------------------------------------------------------------
  // Where one word ends and the next begins
  // ---------------------------------------------------------------------
  // The whole sentence is split at once: every way of cutting it is given a
  // cost, and the cheapest wins -- few words, no kana left over, particles
  // where a particle can stand. So さむかったね is さむかった + ね, never さ +
  // むかった, and まいとしは never finds いと inside it. What the split can't
  // account for stays plain text, and a word beside such leftovers gets no
  // note: no note beats a wrong one.
  var KANA = /[ぁ-ゖー]/, KATAKANA = /[ァ-ヺー]/;
  var AFTER_NOUN = "はがにでともへの";       // marked as particles after a noun
  var SMALL = "はがをにでともへのかやねよな";  // one kana that can stand alone
  var LEFTOVER = 3;                          // a character no word explains
  // Endings and little words no table lists: kept as plain text.
  var COPULA = ["じゃありませんでした", "じゃなかったです", "じゃありません", "じゃないです", "じゃなかった", "じゃない", "でしょう", "でした", "です", "だった", "だ"];
  var TAILS = { さん: 1, たち: 1, ちゃん: 1, くん: 1, ごろ: 1, けど: 1, って: 1 };
  var NAMED = /^(?:さん|たち|ちゃん|くん|ごろ)$/;       // ...the ones a noun ends on
  // 待って + る; 作って + みました is trying it, never seeing.
  var TE_TAILS = ["ました", "ます", "ない", "る", "た", "みました", "みます", "みません", "みましょう", "みる", "みて", "みた"];
  // A number and its counter typed in kana, にまい or さんぜんはっぴゃくえん.
  var NUMBER = /^((?:いち|いっ|に|さん|よん|よ|ご|ろく|ろっ|なな|しち|はち|はっ|きゅう|じゅう|じゅっ|ひゃく|ひゃっ|びゃく|ぴゃく|せん|ぜん|まん|なん)+)(?:まい|だい|さつ|[ほぼぽ]ん|[ひびぴ]き|[ばぱ]い|[かが]い|ばん|さい|えん|[ふぷ]ん|じかん|ねん(?:かん|せい)?|にん|かげつ|しゅうかん|びょう)/;
  // ...and in kanji or digits, 三階 or 3本, read by shared.js's counters.
  var COUNTED = new RegExp("^([一二三四五六七八九十百千万]+|[0-9０-９]+|何)(" + shared.speech.counters.slice().sort(function (a, b) { return b.length - a.length; }).join("|") + ")");
  var ALL_NUMBER = /^[一二三四五六七八九十百千万]{2,}/;
  var DIGITS = /[一二三四五六七八九十百千万何0-9０-９]/;
  // Straight after a number these count or date, read another way: 三年 is
  // さんねん, never さん + とし (but 毎日本を読む is 毎日 + 本); 中 and 間 do after
  // any kanji (午前中, 一時間).
  function counting(key, before) {
    return /^[年人日月分本]$/.test(key) ? DIGITS.test(before) : /^[中間]$/.test(key) && KANJI.test(before);
  }
  // 何 is なん before these (何ですか, 何の, 何と言う).
  var NAN = /^(?:で(?:す|し)|だ|の|と(?:言|い|読|よ|書))/;

  // The words an entry can be here: a bare ます-stem only before に + go.
  var TO_GO = /^に(?:行|来|い[かきくこっ]|き[たてま]|くる)/;
  function wordsHere(hit, after) {
    var go = TO_GO.test(after);
    return [hit].concat(hit.also || []).filter(function (h) { return go || !h.stem; });
  }
  // What a kanji raume has no one reading for is here: 中 (仕事中 ちゅう,
  // 今日中 じゅう), 方 after の or a plain form (魚の方が is ほう, but この方
  // かた), 一日 as a length of time.
  function readHere(str, i) {
    var before = str.slice(0, i), after = str.slice(i + 1), ch = str.charAt(i);
    if (ch === "中" && KANJI.test(str.charAt(i - 1)) && !KANJI.test(after.charAt(0))) return /(?:今日|明日|一日|年|日本|世界|家|町|国)$/.test(before) ? "じゅう" : "ちゅう";
    if (ch === "間" && /[日年分秒週]$/.test(before)) return "かん";
    if (ch === "方" && /^[がはをにで]/.test(after) && /[のいたる]$/.test(before) && !/[こそあど]の$/.test(before)) return "ほう";
    return "";
  }
  var SPAN = /^一日(?:中|に(?:何|[一二三四五六七八九十0-9０-９])|で(?!す|し))/;
  function countPiece(str, i) {
    var rest = str.slice(i, i + 14), m = COUNTED.exec(rest), read;
    if (DIGITS.test(str.charAt(i - 1))) return null;
    // 10日: as the date over the page has it, とおか; 1日 is the 1st only in a date.
    var day = /^([0-9０-９]{1,2})日/.exec(rest), d = day && +shared.composeText(day[1]).replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
    if (d && d < 32) return { len: day[0].length, segs: [T(day[1]), { kanji: "日", reading: d === 1 && /月$/.test(str.slice(0, i)) ? "ついたち" : KA_DAYS.indexOf(d) >= 0 ? "か" : "にち" }] };
    if (m && (read = shared.speech.countKana(m[1], m[2]))) {
      var number = /[0-9０-９]/.test(m[1]) ? T(m[1]) : { kanji: m[1], reading: read.n };
      return { len: m[0].length, segs: [number, { kanji: m[2], reading: read.c }] };
    }
    if ((m = ALL_NUMBER.exec(rest)) && (read = shared.speech.countKana(m[0], ""))) return { len: m[0].length, segs: [{ kanji: m[0], reading: read.n }] };
    return null;
  }
  // Two-kana words so common that they count as a longer one does.
  var COMMON = /^(?:[こそあど]の|いつ|なに|どこ|だれ|とき|こと|もの)$/;
  // 自転車できた is で + 来た, not できた.
  var RIDE = /(?:じてんしゃ|でんしゃ|ちかてつ|しんかんせん|ひこうき|くるま|ふね|バス|タクシー|バイク|自転車|電車|地下鉄|新幹線|飛行機|車|船)$/;
  // Every piece that could start at `i`: { len, kind, cost },
  // with the `hit` it is a word of, or what marks it out (tail, te, ch).
  function piecesAt(str, i, manual) {
    if (manual[i]) return [{ len: manual[i].kanji.length, kind: "word", cost: 0, manual: manual[i] }];
    var ch = str.charAt(i), out = [], len, rest = str.slice(i, i + 12), m;
    var count = countPiece(str, i);
    if (count && !overlapsManual(manual, i, count.len)) out.push({ len: count.len, kind: "word", cost: 1.05, segs: count.segs });
    if (!count && !KANA.test(ch) && !KATAKANA.test(ch) && !KANJI.test(ch)) return [{ len: 1, kind: "stop", cost: 0 }];
    function add(p) { if (!overlapsManual(manual, i, p.len)) out.push(p); }
    for (len = Math.min(longestKey, str.length - i); len > 0; len--) {
      var key = str.substr(i, len), hit = wordMap[key] && wordsHere(wordMap[key], str.slice(i + len, i + len + 4))[0];
      if (!hit) continue;
      // Never half of a longer katakana word (バス in バスケット).
      if (KATAKANA.test(ch) && KATAKANA.test(str.charAt(i - 1)) && ch !== "ー") continue;
      if (/[ァ-ヺー]$/.test(key) && KATAKANA.test(str.charAt(i + len))) continue;
      if (counting(key, str.charAt(i - 1))) continue;
      // A greeting stands alone: こんばんは何を is 今晩は.
      if (/^こん(?:ばん|にち)は$/.test(key) && /^[ぁ-ゖ㐀-鿿ァ-ヺ]/.test(str.slice(i + len))) continue;
      // 何ですか, never なんで + すか.
      if (key === "なんで" && /^(?:す|し)/.test(str.slice(i + len))) continue;
      // 友達にあいました is に + 会いました; 似合う follows が, は, も or よく.
      if (/^にあ/.test(key) && !/(?:^|[がはも、。！？\s]|よく|とても|すごく)$/.test(str.slice(0, i))) continue;
      if (/^でき/.test(key) && RIDE.test(str.slice(Math.max(0, i - 7), i))) continue;
      add({ len: len, hit: hit, kind: kindOf(hit, key), cost: hit.fn ? 0.6 : !KANJI.test(key) && len === 2 && !COMMON.test(key) ? 1.4 : 1 });
    }
    COPULA.forEach(function (c) { if (rest.indexOf(c) === 0) add({ len: c.length, kind: "copula", cost: 0.5 }); });
    Object.keys(TAILS).forEach(function (c) { if (rest.indexOf(c) === 0) add({ len: c.length, kind: "tail", cost: 0.5, tail: 1 }); });
    TE_TAILS.forEach(function (c) { if (rest.indexOf(c) === 0) add({ len: c.length, kind: "verb", cost: 0.3, te: 1 }); });
    if ((m = NUMBER.exec(rest))) add({ len: m[0].length, kind: "word", cost: m[1].length > 3 ? 1 : 1.6, count: true });
    // 晴れの日と, not 晴れの人.
    if (ch === "ひ" && /(?:あめ|はれ|ゆき|やすみ)の$/.test(str.slice(0, i))) add({ len: 1, kind: "word", cost: 0.5 });
    if ((m = readHere(str, i))) add({ len: 1, kind: "word", cost: 0.9, segs: [{ kanji: ch, reading: m }] });
    if (SMALL.indexOf(ch) !== -1) add({ len: 1, kind: "small", cost: 0.4, ch: ch });
    if (ch === "お" || ch === "ご") add({ len: 1, kind: "honour", cost: 0.6 });
    if (KATAKANA.test(ch) && !KATAKANA.test(str.charAt(i - 1))) add({ len: /^[ァ-ヺー]+/.exec(str.slice(i))[0].length, kind: "name", cost: 1.5 });
    out.push({ len: 1, kind: KANJI.test(ch) ? "kanji" : "left", cost: LEFTOVER });
    return out;
  }
  function kindOf(hit, key) {
    if (hit.fn) return "small";
    if (hit.t === "word") return "word";
    if (hit.t === "adj") return "adj";
    if (/て-form/.test(hit.note) && /[てで]$/.test(key)) return "te";
    return /(?:ます|ました|ません|でした|ましょう)$/.test(key) ? "polite" : "verb";
  }
  // What it costs for one piece to follow another; null when it can't.
  function joinCost(prev, p) {
    var k = p.kind, after = prev.kind;
    if (p.te) return after === "te" ? 0 : null;
    if (after === "honour") return k === "word" || k === "polite" || k === "adj" || k === "verb" ? 0 : null;
    // この, その, どんな want a thing next, never a particle.
    if (prev.hit && (k === "small" || k === "copula") && /^(?:[こそあど]の|[こそあど]んな)$/.test(plainOf(prev.hit.segs))) return 1.5;
    if (p.tail) return after === "stop" || after === "small" ? null : 0;
    if (k === "small") return after === "stop" || after === "left" || (after === "small" && (p.ch === "な" || (p.ch === "と" && prev.ch === "の"))) ? 1.5 : after === "small" || after === "kanji" ? 0.4 : after === "word" || after === "name" ? 0 : 0.2;
    // を + a word with no particle is how many: ビールをにほん is 二本.
    if (p.count && prev.ch === "を") return -1;
    if (k === "copula") return after === "stop" ? 0.5 : after === "te" ? null : 0;
    if (k === "left" || k === "kanji" || k === "stop") return 0;
    // Kana right after a kanji raume can't read is that word's own ending.
    if (after === "kanji" && p.hit && KANA.test(plainOf(p.hit.segs).charAt(0))) return 1;
    if (after === "polite" || after === "copula") return 0.8;
    // A plain verb runs into a noun (食べるもの), hardly into another verb.
    if (after === "verb" && !prev.te && (k === "verb" || k === "te" || k === "polite")) return 1;
    return after === "word" && k === "word" ? 0.2 : 0;
  }
  // The cheapest split. Of two equal ones the longer word comes first (一日 +
  // 本, not 一 + 日本); `other` settles it the other way, so a word only one of
  // them holds can go without a note.
  function bestSplit(str, pieces, other) {
    var at = [], i, k;
    for (i = 0; i <= str.length; i++) at.push({});
    at[0].stop = { cost: 0, p: { kind: "stop" } };
    for (i = 0; i < str.length; i++) {
      var states = at[i];
      for (k in states) pieces[i].forEach(function (p) {
        var join = joinCost(states[k].p, p);
        if (join == null) return;
        var cost = states[k].cost + p.cost + join, to = at[i + p.len], old = to[p.kind];
        if (!old || cost < old.cost - 1e-6 || (!other && cost < old.cost + 1e-6)) to[p.kind] = { cost: cost, p: p, from: states[k], at: i };
      });
    }
    var end = null, out = [];
    for (k in at[str.length]) if (!end || at[str.length][k].cost < end.cost - 1e-6) end = at[str.length][k];
    for (; end && end.from; end = end.from) out.unshift({ at: end.at, p: end.p });
    return out;
  }
  // Whether a word typed in kana can be trusted to be that word: nothing
  // unexplained touches it, and it isn't one of two short words run together
  // (やま + かわ is as likely a name, とう + きょう a place), unless the first
  // is one that does lead another (この, もう, いま).
  var LEADS = /^(?:この|その|あの|どの|もう|いま|また|まだ|よく|すぐ|あと|ほか|まず|きょう|けさ|みな|つぎ|なに|なん|いつ|どう|でも|いい|はい|ええ|うん|ごご|[こそあど]んな)$/;
  function sure(str, path, n) {
    var x = path[n];
    if (KANJI.test(textOf(x)) || KATAKANA.test(textOf(x).charAt(0))) return true;
    function textOf(y) { return str.substr(y.at, y.p.len); }
    function leftover(y) { return y && (y.p.kind === "left" || y.p.kind === "kanji"); }
    function runTogether(a, b) {
      if (a && b && textOf(a) === textOf(b)) return true;
      if (!a || !b || !a.p.hit || !b.p.hit || KANJI.test(textOf(a) + textOf(b)) || LEADS.test(textOf(a)) || textOf(b) === "はん") return false;
      return (a.p.kind === "word" && b.p.kind === "word" && Math.min(a.p.len, b.p.len) === 2 && a.p.len + b.p.len < 6) ||
        (a.p.kind === "verb" && /^(?:verb|te|polite)$/.test(b.p.kind));
    }
    return !leftover(path[n - 1]) && !leftover(path[n + 1]) && !runTogether(path[n - 1], x) && !runTogether(x, path[n + 1]);
  }
  // Which of the words that sound alike it can be here: を and は follow a
  // thing, never a verb, and a sentence doesn't end on を + a thing.
  function readings(hit, prev, after) {
    var all = wordsHere(hit, after);
    function keep(test) { var some = all.filter(test); if (some.length) all = some; }
    if (/^を(?:ひ|引)/.test(after)) keep(function (h) { return h.w === "風邪"; });
    if (/^[をは]/.test(after)) keep(function (h) { return h.t !== "verb"; });
    else if (prev === "を" && (!after || /^[、。！？!?]/.test(after))) keep(function (h) { return h.t === "verb"; });
    // ...and へ / に + いきます is going, not living.
    if (/[へに]/.test(prev)) keep(function (h) { return !h.base || plainOf(h.base) !== "生きる"; });
    return all;
  }
  // `found` says where each noted word stands, for the smoke test.
  function segmentText(str, manual) {
    if (!wordMap) wordMap = buildWordMap();
    if (!str) return { segs: [], parts: [], found: [] };
    var pieces = [], i;
    for (i = 0; i < str.length; i++) pieces.push(piecesAt(str, i, manual));
    var path = bestSplit(str, pieces), other = {};
    bestSplit(str, pieces, true).forEach(function (x, n, all) { if (x.p.hit && sure(str, all, n)) other[x.at + ":" + x.p.len] = true; });
    var segs = [], parts = [], found = [];
    path.forEach(function (x, n) {
      var p = x.p, text = str.substr(x.at, p.len), prev = path[n - 1], hit = p.hit, before = str.slice(0, x.at);
      if (p.segs) { segs = segs.concat(copy(p.segs)); return; }
      if (hit && hit.falls && /[雨雪][^。！？!?]*$/.test(before)) hit = hit.falls;
      if (hit && hit.span && SPAN.test(str.slice(x.at)) && !/月$/.test(before)) hit = hit.span;
      if (p.manual) { segs.push({ kanji: p.manual.kanji, reading: p.manual.reading, m: 1 }); return; }
      if (hit) {
        var jp = text === "何" && NAN.test(str.slice(x.at + 1)) ? [{ kanji: "何", reading: "なん" }] : hit.segs;
        segs = segs.concat(copy(jp));
        if (hit.name || !other[x.at + ":" + p.len] || !sure(str, path, n)) return;
        var all = hit === wordMap[text] || !KANJI.test(text) ? readings(wordMap[text], str.charAt(x.at - 1), str.slice(x.at + p.len)) : [hit];
        // 風邪をひく is neither pulling nor playing.
        if (/(?:かぜ|風邪)を$/.test(before) && all[0].base && plainOf(all[0].base) === "引く") all = [Object.assign({}, all[0], { en: "to catch (a cold)" })];
        if (all.length > 3) return;
        found.push({ at: x.at, len: p.len, ids: all.map(function (h) { return h.id; }) });
        all.forEach(function (h) {
          var part = Object.assign({}, h, { jp: copy(jp) });
          // Two words that sound alike: each says how it's written.
          if (all.length > 1) part.note = [h.wr || h.w, h.note].filter(Boolean).join(" · ");
          ["segs", "also", "w", "wr", "fn", "stem"].forEach(function (key) { delete part[key]; });
          parts.push(part);
        });
        return;
      }
      if (text === "を" || (p.kind === "small" && AFTER_NOUN.indexOf(text) !== -1 && prev && (prev.p.kind === "name" || NAMED.test(prev.p.tail && str.substr(prev.at, prev.p.len)) || (prev.p.kind === "word" && (prev.p.hit || prev.p.segs))))) {
        segs.push(P(text));
        if (!parts.some(function (q) { return q.t === "particle" && q.jp[0].p === text; })) {
          var note = particleMeaning(text);
          if (note) parts.push({ t: "particle", jp: [P(text)], note: note });
        }
      } else if (p.kind === "kanji") segs.push({ kanji: text, reading: "" });
      else segs.push(T(text));
    });
    return { segs: tidy(segs), parts: parts, found: found };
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
    // Words that sound alike share their kana, not their id.
    function key(p) { return p.t + ":" + plainOf(p.jp) + ":" + (p.id || ""); }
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
  var NO_NI_READ = { "今日": "今日(きょう)", "昨日": "昨日(きのう)", "明日": "明日(あした)", "今朝": "今朝(けさ)", "今晩": "今晩(こんばん)", "毎日": "毎日(まいにち)", "毎朝": "毎朝(まいあさ)", "毎晩": "毎晩(まいばん)",
    "今週": "今週(こんしゅう)", "先週": "先週(せんしゅう)", "来週": "来週(らいしゅう)", "毎週": "毎週(まいしゅう)" };
  // に after these words is a slip, unless the verb right after it is one that
  // takes に whatever the noun: 今日になる, 明日にする, 今週に入る, 昨日に比べて,
  // 昨日に続いて, 今日に限って, 明日に延ばす / 変える / 決める / 間に合う.
  var TAKES_NI = "な(?:る|っ|り|ら|れ)|す(?:る|れば)|し(?:ま|た|て|よう|ない|なかった)|入(?:る|っ|り|ら|れ)|はい(?:る|っ|り|ら|れ)|比べ|くらべ|続[いくきけ]|つづ[いくきけ]|限[らりるっ]|かぎ[らりるっ]|" +
    "延[ばび]|のば[しすさ]|変え|決め|きめ|間に合|まにあ";
  var NO_NI = new RegExp("(今日|きょう|昨日|きのう|明日|あした|今朝|けさ|今晩|こんばん|毎日|まいにち|毎朝|まいあさ|毎晩|まいばん|今週|こんしゅう|先週|せんしゅう|来週|らいしゅう|毎週|まいしゅう)に(?!は|も|" + TAKES_NI + ")");
  // The longest word I have a note for that ends right at `at`.
  function wordBefore(text, at, parts) {
    var before = text.slice(0, at), best = null;
    parts.forEach(function (p) {
      if (!/^(?:verb|adj|word)$/.test(p.t)) return;
      var w = plainOf(p.jp);
      if (w && before.slice(-w.length) === w && (!best || w.length > best.w.length)) best = { w: w, p: p };
    });
    return best;
  }
  function isTe(hit) { return !!hit && hit.p.t === "verb" && /て-form$/.test(hit.p.note); }
  // から after a finished clause (疲れたから, 雨ですから) gives a reason; after a
  // noun (九時から, 友達から) it's "from". "" where it can't be told, and then
  // nothing is said: それから is "then", だから at the start "so".
  function beforeKara(text, at, parts) {
    var before = text.slice(0, at);
    if (/(?:それ|これ|(?:^|[。、！？!?])だ)$/.test(before)) return "";
    var hit = wordBefore(text, at, parts), noun = hit && (hit.p.t === "word" || hit.p.cls === "na-adjective");
    var end = /(?:です|でした|ます|ました|ません|でしょう|だった|だ|ない|なかった|たい|たかった)$/.exec(before);
    if (end && !(noun && hit.w.length >= end[0].length)) return "clause";
    if (noun) return "noun";
    if (hit) return isTe(hit) || /て-form|^ます-stem/.test(hit.p.note) ? "" : "clause";
    return KANJI.test(before.slice(-1)) || KATAKANA.test(before.slice(-1)) || /(?:[0-9０-９]|さん|ちゃん|くん)$/.test(before) ? "noun" : "";
  }
  // Verbs that happen to me rather than being done: before て、 they are
  // nearly always the reason (疲れて、早く寝ました).
  var REASON_VERBS = ["疲れる", "困る", "驚く", "びっくりする", "降る", "ある", "できる", "出来る", "わかる", "分かる", "遅れる", "なる"];
  // Compounds built on a て-form, which join nothing: 昨日に比べて.
  var TE_PARTICLE = /に(?:比べ|くらべ|よっ|とっ|つい|対し|関し|つれ)て$/;
  function goesToDo(text) {
    if (!wordMap) wordMap = buildWordMap();
    return verbStems.some(function (st) { return ["に行", "にいき", "に来", "にき"].some(function (go) { return text.indexOf(st + go) !== -1; }); });
  }
  function joinsOf(text, parts) {
    var out = [], m, find;
    function g(jp, note) {
      if (!out.some(function (o) { return o.note === note; })) out.push({ t: "grammar", jp: J(jp), note: note });
    }
    if (parts.some(function (p) { return p.t === "verb" && /て-form$/.test(p.note); }) && /[てで]から/.test(text)) g("～てから", "after doing: the first action, then the next");
    find = /[てで]、/g;
    while ((m = find.exec(text))) {
      var te = wordBefore(text, m.index + 1, parts);
      if (!isTe(te) || TE_PARTICLE.test(text.slice(0, m.index + 1))) continue;
      if (REASON_VERBS.indexOf(plainOf(te.p.base || te.p.jp)) !== -1) g("～て、", "and so: the first part is usually the reason for the second");
      else g("～て、", "and then: one action, then the next. Before a feeling or a result it can be the reason: and so");
    }
    find = /から/g;
    while ((m = find.exec(text))) {
      var after = text.slice(m.index + 2), kind = beforeKara(text, m.index, parts);
      if (kind === "noun" && /まで(?!に)/.test(after)) g("～から～まで", "from … until");
      else if (kind === "noun" && /^、/.test(after)) g("～から", "from: where or when it starts, or who it comes from");
      else if (kind === "clause" && /^、/.test(after)) g("～から、", "because: the reason comes first, then what it caused");
    }
    if (goesToDo(text)) g("～に行(い)く / 来(く)る", "ます-stem + に: to go or come to do it (買(か)います → 買(か)いに)");
    if (/たかった/.test(text)) g("～たかったです", "ます-stem + たかったです: wanted to");
    return out;
  }
  function slipNotes(text, parts) {
    var out = [];
    parts.forEach(function (p) {
      var w = plainOf(p.jp);
      if ((p.t !== "adj" && p.t !== "verb") || text.indexOf(w + "でした") === -1) return;
      if (/かった$/.test(w)) {
        out.push({ t: "slip", jp: tidy(copy(p.jp).concat(T("でした"))), fix: w + "です", fixJp: tidy(copy(p.jp).concat(T("です"))),
          note: "～かった is already the past: only です goes after it." });
        return;
      }
      if (p.t !== "adj" || p.cls !== "i-adjective" || p.base || !/い$/.test(w)) return;
      var past = vidx.adjStem(w) + "かったです";
      var fixJp = copy(p.jp), end = fixJp[fixJp.length - 1];
      if (end && end.text) end.text = vidx.adjStem(end.text) + "かったです";
      else fixJp = [T(past)];
      out.push({ t: "slip", jp: tidy(copy(p.jp).concat(T("でした"))), fix: past, fixJp: tidy(fixJp),
        note: "an い-adjective makes its own past: " + markupOf(fixJp) + ". でした follows a noun or a な-adjective." });
    });
    var m = NO_NI.exec(text);
    if (m) {
      var word = J(NO_NI_READ[m[1]] || m[1]);
      out.push({ t: "slip", jp: tidy(word.concat(T("に"))), fix: m[1], fixJp: word,
        note: markupOf(word) + " takes no に. に goes after a clock time or a date (7時(じ)に)." });
    }
    return out;
  }
  function grammarOf(text, parts) { return joinsOf(text, parts).concat(slipNotes(text, parts)); }
  // A saved sentence's joins and slips are read again each time it's shown,
  // so one written before a rule was put right reads right too; what is
  // saved never changes for it.
  function wordParts(s) { return (s.parts || []).filter(function (p) { return p.t !== "grammar" && p.t !== "slip"; }); }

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
    // A day saved before days were joined: what's here is what the account has.
    Object.keys(book.days).forEach(function (d) { var x = book.days[d]; if (!x.base && !x.dirty && x.server) x.base = stamps(x.s); });
    return book;
  }
  function persist() { if (book && bookKey) shared.keep(bookKey, JSON.stringify(book)); }
  // A day edited in two places (two devices, or two windows) is joined
  // sentence by sentence, never one whole day over the other. `base` holds
  // a stamp of each sentence as the account last had it, so a sentence I
  // deleted isn't brought back and one changed only there is taken; changed
  // in both, both stay.
  function stampOf(v) {
    function sorted(x) { // the account gives an object's keys back in its own order
      if (Array.isArray(x)) return x.map(sorted);
      if (!x || typeof x !== "object") return x;
      var o = {};
      Object.keys(x).sort().forEach(function (k) { o[k] = sorted(x[k]); });
      return o;
    }
    var str = JSON.stringify(sorted(v)), h = 5381;
    for (var i = 0; i < str.length; i++) h = (h * 33 ^ str.charCodeAt(i)) >>> 0;
    return h.toString(36) + "." + str.length;
  }
  function idOf(s) { return s.id || stampOf(s); }
  function stamps(list) { var o = {}; list.forEach(function (s) { o[idOf(s)] = stampOf(s); }); return o; }
  function joinDay(mine, theirs, base) {
    base = base || {};
    var there = {}, here = {}, out = [];
    theirs.forEach(function (s) { there[idOf(s)] = s; });
    mine.forEach(function (s) {
      var k = idOf(s), t = there[k], was = base[k], now = stampOf(s);
      here[k] = true;
      if (!t) { if (was !== now) out.push(s); return; } // unchanged here, deleted there
      var other = stampOf(t);
      if (now === was && other !== now) out.push(t);
      else {
        out.push(s);
        if (other !== now && other !== was) out.push(Object.assign({}, t, { id: newId() }));
      }
    });
    theirs.forEach(function (t, i) {
      var k = idOf(t);
      if (here[k] || base[k] === stampOf(t)) return; // deleted here
      var at = out.length;
      for (var p = i - 1; p >= 0; p--) {
        var prev = out.map(idOf).indexOf(idOf(theirs[p]));
        if (prev !== -1) { at = prev + 1; break; }
      }
      out.splice(at, 0, t);
    });
    return out;
  }
  // A backup's day beside the account's: the sentences it lacks, put back in
  // place; one it has, however changed since, stays as it is.
  function addMissing(have, file) {
    var byId = {};
    have.forEach(function (s) { byId[idOf(s)] = s; });
    return joinDay(have, file.map(function (s) { return byId[idOf(s)] || s; }), {});
  }
  function pending() {
    if (!user()) return 0;
    var b = load();
    return Object.keys(b.days).filter(function (k) { return b.days[k].dirty; }).length;
  }
  function tellSync() { if (dataOps && dataOps.syncChanged) dataOps.syncChanged(); }
  // Another window wrote in the Journal: its days join this one's.
  window.addEventListener("storage", function (e) {
    if (!book || e.key !== bookKey || !e.newValue) return;
    var other = null;
    try { other = JSON.parse(e.newValue); } catch (err) {}
    if (!other || !other.days) return;
    Object.keys(other.days).forEach(function (k) {
      var o = other.days[k], d = book.days[k];
      if (!d || !d.dirty) book.days[k] = o;
      else if (o.dirty && stampOf(o.s) !== stampOf(d.s)) { d.s = joinDay(d.s, o.s, d.base); d.rev = (d.rev || 0) + 1; }
      // A window that synced the day after joining it knows the account's
      // newer copy; the next pull brings it here the same way.
    });
    if (isShown()) refresh();
  });
  // A guest's days from a backup file: only days and sentences it can draw.
  function cleanGuest(raw) {
    var out = {};
    Object.keys((raw && raw.days) || {}).forEach(function (k) {
      var d = raw.days[k];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !d || !Array.isArray(d.s)) return;
      var s = d.s.filter(function (x) { return x && typeof x === "object" && Array.isArray(x.jp); });
      if (s.length) out[k] = { day: k, s: s, at: typeof d.at === "string" ? d.at : null, server: null, dirty: true, rev: 0 };
    });
    return Object.keys(out).length ? { days: out, pulled: null } : null;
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
    tellSync();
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
  // (dirty) is joined with the account's copy, never replaced by it.
  function sync() {
    var u = user(), c = client();
    if (!u || !c || !online()) return Promise.resolve(false);
    if (syncing) return syncing;
    var b = load(), key = bookKey;
    syncing = pull(c, u, b).then(function () { return push(c, u, b); }).then(function () {
      syncing = null;
      if (bookKey === key) persist();
      tellSync();
      return changed && bookKey === key;
    }, function (err) {
      syncing = null;
      if (bookKey === key) persist();
      tellSync();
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
          takeDay(b, r);
        });
        if (res.data && res.data.length === PAGE) return page(from + PAGE);
        b.pulled = newest;
      });
    }
    return page(0);
  }
  // The account's copy of a day into this device's.
  function takeDay(b, r) {
    var local = b.days[r.day], theirs = (r.body && r.body.s) || [];
    if (local && local.dirty) {
      if (local.server === r.updated_at) return; // what this edit was made on
      var joined = joinDay(local.s, theirs, local.base);
      local.s = joined; local.server = r.updated_at; local.base = stamps(theirs); local.rev = (local.rev || 0) + 1;
      local.dirty = stampOf(joined) !== stampOf(theirs);
      return;
    }
    b.days[r.day] = { day: r.day, s: theirs, base: stamps(theirs), at: r.updated_at, server: r.updated_at, dirty: false, rev: local ? local.rev : 0 };
  }
  // Each day goes up only over the copy it was made on. Where another device
  // got there first (or a reply was lost and the copy there is mine), the
  // account's is read, joined, and sent once more.
  function push(c, u, b, again) {
    var moved = [], dirty = Object.keys(b.days).filter(function (k) { return b.days[k].dirty; });
    return dirty.reduce(function (p, k) {
      return p.then(function () {
        var d = b.days[k], rev = d.rev, sentStamps = stamps(d.s), t = c.from("journal_entries"), body = { v: 1, s: d.s };
        var q = d.server ? t.update({ body: body }).eq("user_id", u.id).eq("day", k).eq("updated_at", d.server)
          : t.insert({ user_id: u.id, day: k, body: body });
        return q.select("updated_at").then(function (res) {
          if (res.error && res.error.code !== "23505") throw res.error;
          var saved = !res.error && res.data && res.data[0];
          if (!saved) { moved.push(k); return; }
          var now = b.days[k];
          now.server = saved.updated_at;
          now.base = sentStamps;
          if (now.rev === rev) { now.dirty = false; now.at = saved.updated_at; }
        });
      });
    }, Promise.resolve()).then(function () {
      if (!moved.length || again) return;
      return c.from("journal_entries").select("day,body,updated_at").eq("user_id", u.id).in("day", moved).then(function (res) {
        if (res.error) throw res.error;
        var have = {};
        (res.data || []).forEach(function (r) { have[r.day] = true; takeDay(b, r); });
        moved.forEach(function (k) { if (!have[k]) b.days[k].server = null; }); // gone from the account: sent anew
        changed = true;
        return push(c, u, b, true);
      });
    });
  }

  // ---------------------------------------------------------------------
  // Dates
  // ---------------------------------------------------------------------
  function isoToday() { return shared.isoDay(new Date()); }
  var dateOf = shared.dateOf;
  function longDate(iso) {
    var d = dateOf(iso);
    if (!d) return "";
    var o = { weekday: "long", day: "numeric", month: "long" };
    if (d.getFullYear() !== new Date().getFullYear()) o.year = "numeric";
    return shared.dateText(d, o);
  }
  var WEEKDAY_JP = ["日", "月", "火", "水", "木", "金", "土"];
  // 12月7日（月）: each kanji carries its reading, the numbers stay bare --
  // 月 がつ, 日 にち, or か for the days read ふつか…とおか, 14, 20 and 24
  // (1日 is ついたち), and the weekday's kanji.
  var KA_DAYS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 14, 20, 24];
  var WEEKDAY_READ = ["にち", "げつ", "か", "すい", "もく", "きん", "ど"];
  function jpDate(iso) {
    var d = dateOf(iso);
    if (!d) return [];
    var day = d.getDate();
    return [T(String(d.getMonth() + 1)), { kanji: "月", reading: "がつ" },
      T(String(day)), { kanji: "日", reading: day === 1 ? "ついたち" : KA_DAYS.indexOf(day) >= 0 ? "か" : "にち" },
      T("（"), { kanji: WEEKDAY_JP[d.getDay()], reading: WEEKDAY_READ[d.getDay()] }, T("）")];
  }
  function monthLabel(iso) { var d = dateOf(iso); return d ? shared.dateText(d, { month: "long", year: "numeric" }) : ""; }

  // ---------------------------------------------------------------------
  // The page
  // ---------------------------------------------------------------------
  var hostEl = null, shownDay = null, pushed = false;
  var BACK = '<svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.5 3.5 6 9l5.5 5.5"/></svg>';
  var SEND = shared.SEND_ICON;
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
    shared.keep(DRAFT_KEY, JSON.stringify(all));
  }

  function slipsOf(s) { return slipNotes(plainOf(s.jp), wordParts(s)); }
  function sentenceHtml(s) {
    var slips = slipsOf(s);
    return '<li><button type="button" class="jr-sent" data-sent="' + esc(s.id) + '">' +
      '<span class="jr-jp" lang="ja">' + jpHtml(s.jp) + "</span>" +
      (slips.length ? '<span class="jr-check">Check: ' + slips.map(function (p) { return jpHtml(p.jp); }).join("、") + "</span>" : "") +
      "</button></li>";
  }
  // A question's English starts covered, as in a note, so I read the
  // Japanese first; a tap shows that line until the app is closed.
  var shownEnglish = {};
  // A question wraps as a teacher writes it on the board (render.js
  // phraseSegments): between phrases -- after a particle or 、 -- never
  // inside a word, and each new sentence after 。？！ on a line of its own.
  function phrasedHtml(segs) {
    var out = [], cur = [];
    function cut(sep) { if (cur.length) { out.push(cur, sep); cur = []; } }
    segs.forEach(function (s, i) {
      if (s.text) {
        var parts = s.text.match(/[^、。？！]+[、。？！]*|[、。？！]+/g) || [s.text];
        parts.forEach(function (t, k) {
          cur.push(T(t));
          if (k < parts.length - 1 || segs[i + 1]) {
            if (/[。？！]$/.test(t)) cut("u");
            else if (/、$/.test(t)) cut("w");
          }
        });
      } else {
        cur.push(s);
        var next = segs[i + 1];
        if (s.p && next && !next.p && !/^[、。？！]/.test(next.text || "")) cut("w");
      }
    });
    if (cur.length) out.push(cur);
    return out.map(function (x, i) {
      var prev = out[i - 1] === "w" && out[i - 2], last = prev && prev[prev.length - 1];
      return x === "u" ? '<br class="jp-utt">' : x === "w" ? "<wbr>" : '<span class="jp-phrase">' + jpHtml(tidy(x), out[i + 1] === "w", last ? !last.kanji : undefined) + "</span>";
    }).join("");
  }
  // Each sentence of a question sits over its own English, as my sentences
  // do, each line covered on its own (the bank's Japanese and English
  // always have as many sentences; if not, the English stays one block).
  function questionLines(q) {
    var jp = phrasedHtml(J(q.jp)).split('<br class="jp-utt">');
    var en = q.en.replace(/([.?!])\s+/g, "$1\n").split("\n");
    if (jp.length !== en.length) { jp = [jp.join('<br class="jp-utt">')]; en = [q.en]; }
    var said = q.jp.match(/[^。]+。?/g) || [];
    return jp.map(function (line, i) { return { jp: line, en: en[i], why: WHY.test(jp.length === 1 ? q.jp : said[i]) }; });
  }
  // どうして～ますか is right but a little stiff: said to someone, it usually
  // ends in んですか. どうしてですか on its own is said as it is.
  var WHY = /どうして(?!です)/, WHY_NOTE = "In conversation, often どうして～んですか.";
  function questionHtml(q) {
    return '<li class="jr-q">' + questionLines(q).map(function (l, i) {
      var line = l.jp;
      var key = q.id + ":" + i;
      return '<div class="jr-q-line"><p class="jr-q-jp" lang="ja">' + line + '</p><p class="jr-en' + (shownEnglish[key] ? "" : " jr-cover") + '" data-q="' + esc(key) + '">' + esc(l.en) + (l.why ? ' <span class="jr-part-note">' + WHY_NOTE + "</span>" : "") + "</p></div>";
    }).join("") + "</li>";
  }
  function writeHtml(g) {
    var text = drafts()[draftKey(g.key)] || "";
    var placeholder = g.s.length ? "Add a sentence" : g.q ? "Answer in Japanese" : "Write in Japanese";
    return '<li class="jr-write"><textarea class="jr-field" lang="ja" rows="1" data-write="' + esc(g.key) + '"' +
      ' placeholder="' + placeholder + '" aria-label="' + (g.q ? "Answer" : "Write in Japanese") + '"' +
      ' autocapitalize="off" autocorrect="off" spellcheck="false">' + esc(text) + "</textarea>" +
      '<button type="button" class="jr-send" data-add="' + esc(g.key) + '" aria-label="Add sentence"' + (text.trim() ? "" : " disabled") + ">" + SEND + "</button></li>";
  }
  // A sentence answers a question (q, with the question's text saved beside
  // it, so an old entry reads as it was written) or, in a day written before
  // the questions, belongs to one of the old sections (sec). Either way it's
  // one card per group, the question at its top.
  function groupKey(s) { return s.q || s.sec || ""; }
  function savedQuestion(s) {
    var q = QMAP[s.q] || {};
    return { id: s.q, jp: s.qjp || q.jp || "", en: s.qen || q.en || "" };
  }
  // Today: the first `count` questions of the day's deal, plus any other one
  // of them already answered (the count lowered after writing).
  function todaysQuestions(d) {
    var answered = {}, n = count();
    d.s.forEach(function (s) { if (s.q) answered[s.q] = s; });
    var shown = dealt(d.day).filter(function (q, i) { return i < n || answered[q.id]; });
    Object.keys(answered).forEach(function (id) {
      if (!shown.some(function (q) { return q.id === id; })) shown.push(savedQuestion(answered[id]));
    });
    return shown;
  }
  function groupsOf(d) {
    var groups = [], byKey = {};
    function group(key, q) {
      if (!byKey[key]) { byKey[key] = { key: key, q: q, s: [] }; groups.push(byKey[key]); }
      return byKey[key];
    }
    if (!pushed) {
      d.s.forEach(function (s) { if (!s.q) group(groupKey(s), null); });
      todaysQuestions(d).forEach(function (q) { group(q.id, q); });
    }
    d.s.forEach(function (s) { group(groupKey(s), s.q ? savedQuestion(s) : null).s.push(s); });
    if (!groups.length) group("", null);
    return groups;
  }
  function groupHtml(g) {
    return '<ul class="jr-card" data-group="' + esc(g.key) + '">' + (g.q && g.q.jp ? questionHtml(g.q) : "") +
      g.s.map(sentenceHtml).join("") + writeHtml(g) + "</ul>";
  }
  // The day heads the entry as its own card: the row tile with the day's
  // number, the date in Japanese over the English.
  function entryHtml(d) {
    return '<div class="jr-date"><span class="list-tile jr-date-tile" aria-hidden="true">' + Number(d.day.slice(8)) + "</span>" +
      '<div><p class="jr-date-jp" lang="ja">' + jpHtml(jpDate(d.day)) + "</p>" +
      '<p class="jr-date-en">' + esc(longDate(d.day)) + "</p></div></div>" +
      groupsOf(d).map(groupHtml).join("");
  }
  // The days I wrote, oldest first, today left out (it's the Journal's
  // own page).
  function pastDays() {
    var b = load(), today = isoToday();
    return Object.keys(b.days).filter(function (k) { return k !== today && b.days[k].s.length; }).sort();
  }
  // ‹ › on a past day: the day I wrote before it and after it; past the
  // newest, › goes on to today.
  function stepsHtml() {
    var days = pastDays(), i = days.indexOf(shownDay);
    var prev = i > 0 ? days[i - 1] : i < 0 ? days.filter(function (k) { return k < shownDay; }).pop() : null;
    var chev = shared.chevron;
    return '<div class="jr-steps">' +
      '<button type="button" class="ks-step" data-jr-step="' + (prev || "") + '" aria-label="Previous day"' + (prev ? "" : " disabled") + ">" + chev("left") + "</button>" +
      '<button type="button" class="ks-step" data-jr-step="next" aria-label="Next day">' + chev("right") + "</button></div>";
  }
  function nextDay() {
    var days = pastDays();
    for (var i = 0; i < days.length; i++) if (days[i] > shownDay) return days[i];
    return null;
  }
  function historyHtml() {
    var b = load();
    var days = pastDays().reverse();
    if (!days.length) return "";
    var months = [], by = {};
    days.forEach(function (k) { var m = k.slice(0, 7); if (!by[m]) { by[m] = []; months.push(m); } by[m].push(k); });
    var total = Object.keys(b.days).filter(function (k) { return b.days[k].s.length; }).length;
    return '<div class="jr-history"><p class="jr-count">' + total + " entr" + (total === 1 ? "y" : "ies") + "</p>" + months.map(function (m) {
      return '<h2 class="help-head notes-group-head">' + esc(monthLabel(m + "-01")) + "</h2>" +
        '<ul class="notes-card">' + by[m].map(function (k) {
          return '<li><button type="button" class="jr-day" data-day="' + k + '">' +
            '<span class="jr-day-title">' + esc(longDate(k)) + "</span>" + chevron() + "</button></li>";
        }).join("") + "</ul>";
    }).join("") + "</div>";
  }
  // Notes | Journal | Books | Links: Library's one segmented control, drawn
  // here for the Journal and by notes.js for the others.
  function segHtml(on) {
    on = on || "journal";
    return '<div class="seg fc-tabs jr-seg" role="tablist" aria-label="Notes, Journal, Books or Links">' +
      [["notes", "Notes"], ["journal", "Journal"], ["books", "Books"], ["links", "Links"]].map(function (t) {
        return '<button type="button" class="fc-tab' + (t[0] === on ? " active" : "") + '" role="tab" aria-selected="' + (t[0] === on) + '" data-notes-seg="' + t[0] + '">' + t[1] + "</button>";
      }).join("") + "</div>";
  }
  // How many questions a day: the toolbar's ⋯ menu, raume's own (a grey
  // header over ticked rows, as a note's Mark as), synced like my other
  // preferences.
  var MENU_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="4" cy="9" r="1.45"/><circle cx="9" cy="9" r="1.45"/><circle cx="14" cy="9" r="1.45"/></svg>';
  var CHECK_ICON = window.RaumeStudy.shared.CHECK_GLYPH;
  function countHtml() {
    var n = count(), items = "";
    for (var i = 1; i <= PER_DAY; i++) {
      items += '<button type="button" class="filter-menu-item" role="menuitemradio" aria-checked="' + (i === n) + '" data-jr-count="' + i + '">' +
        '<span class="menu-item-check">' + CHECK_ICON + '</span><span class="menu-item-tx">' + i + " question" + (i === 1 ? "" : "s") + "</span></button>";
    }
    return menuHtml(printItemHtml() + '<p class="notes-menu-head" role="presentation">Questions a day</p>' + items);
  }
  function menuHtml(items) {
    return '<div class="section-menu notes-menu jr-menu"><button type="button" class="section-menu-btn" aria-haspopup="true" aria-expanded="false" aria-label="Journal options">' + MENU_ICON + "</button>" +
      '<div class="section-menu-list" role="menu" hidden>' + items + "</div></div>";
  }
  // Print…, on today's ⋯ and a past day's: the note menu's own row.
  var PRINT_ICON = '<svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 6V2.5h8V6"/><rect x="2.5" y="6" width="13" height="7" rx="1.2"/><path d="M5 11.5h8V15.5H5Z"/></svg>';
  function printItemHtml() {
    return '<button type="button" class="notes-menu-item" role="menuitem" data-jr-print><span class="menu-item-ic" aria-hidden="true">' + PRINT_ICON + '</span><span class="menu-item-tx">Print…</span></button>';
  }
  function pageHtml() {
    var d = dayOf(shownDay);
    if (pushed) {
      return '<div class="notes-nav"><button type="button" class="fc-back" id="jrBack">' + BACK + "Journal</button>" +
        '<div class="notes-tools">' + stepsHtml() + menuHtml(printItemHtml()) + "</div></div>" +
        '<div class="jr-entry">' + entryHtml(d) + "</div>";
    }
    return '<div class="fc-titlebar notes-titlebar"><h1>Library</h1></div><div class="notes-toolbar">' + segHtml() + countHtml() + "</div>" +
      '<div class="jr-entry">' + entryHtml(d) + "</div>" + historyHtml();
  }
  // host: #notesPage. day: an ISO date for a past day (a pushed screen), or
  // null for today.
  function render(host, opts) {
    opts = opts || {};
    hostEl = host;
    pushed = !!opts.day;
    shownDay = opts.day || isoToday();
    load();
    host.classList.add("journal-on");
    host.classList.toggle("notes-reading", pushed);
    host.innerHTML = '<div class="notes-wrap jr-wrap">' + pageHtml() + "</div>";
    drawn();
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
    drawn();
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
  // After each draw: the fields fit what I wrote, and the questions' words
  // are underlined, a tap opening each (notes.js linkWords and popover; my
  // own sentences stay plain).
  function drawn() {
    fitFields();
    var notes = window.RaumeStudy.notes;
    if (notes && notes.linkWordsIn) notes.linkWordsIn(hostEl.querySelectorAll(".jr-q-jp"));
  }
  function fitFields() { if (hostEl) Array.prototype.forEach.call(hostEl.querySelectorAll(".jr-field"), fit); }
  function leave(host) { if (host) host.classList.remove("journal-on"); }

  function findSentence(id) {
    var d = dayOf(shownDay);
    for (var i = 0; i < d.s.length; i++) if (d.s[i].id === id) return { d: d, i: i, s: d.s[i] };
    return null;
  }
  function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  // My Japanese, read into a sentence: readings for the words raume knows,
  // a 。 if I left it off, and its notes written down now.
  function sentenceFrom(input, old) {
    var text = shared.composeText(input).replace(/\s*\n\s*/g, "").trim();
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
    var d = dayOf(shownDay), groups = groupsOf(d), at = 0;
    var keys = groups.map(function (g) { return g.key; }), ki = keys.indexOf(key), g = groups[ki];
    if (!g) return;
    // After the group's last sentence, or where its card sits.
    d.s.forEach(function (x, i) { if (keys.indexOf(groupKey(x)) <= ki) at = i + 1; });
    var of = g.q ? { q: g.q.id, qjp: g.q.jp, qen: g.q.en } : key ? { sec: key } : {};
    var added = splitSentences(f.value).map(function (t) {
      var s = sentenceFrom(t);
      return s && Object.assign({ id: newId() }, of, { how: "own", en: "" }, s);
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
    var s = window.RaumeStudy.shared.openSheet({ className: "jr-host",
      html: '<div class="kanji-scrim jr-scrim"></div><div class="kanji-sheet jr-sheet' + (cls ? " " + cls : "") + '" role="dialog" aria-modal="true">' +
        '<div class="ks-grab" aria-hidden="true"></div>' + html + "</div>",
      onClose: function () { sheet = null; } });
    var el = s.host.querySelector(".jr-sheet");
    sheet = { el: el, close: s.close };
    el.addEventListener("click", onSheetClick);
    el.addEventListener("input", onSheetInput);
    el.addEventListener("submit", function (e) { e.preventDefault(); });
    var focus = el.querySelector("[autofocus]");
    if (focus) focus.focus({ preventScroll: true });
    return el;
  }
  function closeSheet() {
    if (sheet) sheet.close();
  }
  function topBar(left, title, right) {
    return '<div class="we-top">' + left + '<p class="we-title">' + esc(title) + "</p>" + right + "</div>";
  }

  // Tapping a sentence: what's in it, word by word.
  function openSentence(id) {
    var f = findSentence(id);
    if (!f) return;
    var s = f.s;
    var known = wordParts(s);
    var words = known.filter(function (p) { return p.t !== "particle"; });
    var particles = known.filter(function (p) { return p.t === "particle"; });
    var grammar = joinsOf(plainOf(s.jp), known);
    var slips = slipsOf(s);
    var missing = unread(s.jp);
    var html = topBar("<span></span>", "Sentence",
      '<button type="button" class="we-save" data-edit="' + esc(s.id) + '">Edit</button>') +
      '<div class="ks-card jr-big"><div class="jr-big-top"><p class="jr-jp" lang="ja">' + jpHtml(s.jp) + "</p>" + speaker(readingOf(s.jp)) + "</div>" +
      '<p class="jr-ro">' + esc(romajiOf(s.jp)) + "</p>" + (s.en ? '<p class="jr-en">' + esc(s.en) + "</p>" : "") + "</div>" +
      (slips.length ? '<p class="ks-group-head">Check</p><div class="ks-card">' + slips.map(function (p) {
        return '<div class="ks-row ks-row-sub jr-part"><span class="jr-part-jp jr-slip" lang="ja">✕ ' + jpHtml(p.jp) + '</span><span class="jr-part-jp jr-fix" lang="ja">✓ ' + (p.fixJp ? jpHtml(p.fixJp) : textHtml(p.fix)) + '</span><span class="ks-sub">' + textHtml(p.note) + "</span></div>";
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
      if (p.base && plainOf(p.base) !== plainOf(p.jp)) sub.push(markupOf(p.base) + " → " + p.note);
      else if (p.note) sub.push(p.note);
      if (p.cls) sub.push(p.cls);
    } else if (p.note) sub.push(p.t === "particle" ? p.note.replace(/^[ぁ-ゟ]+:\s*/, "") : p.note);
    var en = p.t === "particle" || p.t === "grammar" ? "" : p.en;
    return '<div class="ks-row ks-row-sub jr-part"><span class="jr-part-jp" lang="ja">' + head + "</span>" +
      (en ? '<span class="ks-val">' + esc(en) + (p.enNote ? ' <span class="jr-part-note">' + esc(p.enNote) + "</span>" : "") + "</span>" : "") +
      (sub.length ? '<span class="ks-sub">' + textHtml(sub.join(" · ")) + "</span>" : "") + "</div>";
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
      f.d.s[f.i] = Object.assign({}, f.s, { how: "own", jp: r.jp, en: en, parts: same ? f.s.parts : r.parts });
      saveDay(f.d);
    }
    editing = null;
    closeSheet();
    refresh();
  }

  function onSheetInput(e) {
    var t = e.target;
    if (t.matches("[data-jp]")) previewEdit();
  }
  function onSheetClick(e) {
    var t = e.target, el;
    if (!t.closest) return;
    if (t.closest("[data-close]")) { editing = null; closeSheet(); return; }
    if (t.closest("[data-edit-save]")) { if (editing) saveEdit(); return; }
    if ((el = t.closest("[data-edit]"))) { openEditor(el.dataset.edit); return; }
    if ((el = t.closest("[data-delete]"))) { remove(el.dataset.delete); return; }
    if ((el = t.closest("[data-print-mode]"))) { printMode = el.dataset.printMode; printSummary(); return; }
    if (t.closest("[data-print-go]")) { if (printMode === "sheet") printSheet(); else printRange(); return; }
  }

  // ---------------------------------------------------------------------
  // Print: ⋯ › Print… -- To Write In (the day's questions, each over ruled
  // lines to answer on by hand) or What I Wrote (the day on screen, or a
  // run of days, From / To), on A4 the way a written note prints: the
  // logo, a title over the dates, then each day with its questions and
  // what I wrote under them. White paper and hairlines only.
  // ---------------------------------------------------------------------
  var printMode = "sheet", SHEET_LINES = 6;
  var UPDOWN = shared.chevron ? shared.chevron("updown", "fc-xw-updown") : "";
  function shortDate(iso) { var d = dateOf(iso); return d ? shared.dateText(d, { day: "numeric", month: "short", year: "numeric" }) : ""; }
  function fullDate(iso) { var d = dateOf(iso); return d ? shared.dateText(d, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : ""; }
  function writtenDays(from, to) {
    var b = load();
    return Object.keys(b.days).filter(function (k) {
      return b.days[k].s.length && (!from || (k >= from && k <= to));
    }).sort();
  }
  function printSpan() {
    var v = function (k) { return sheet.el.querySelector('[data-jr-range="' + k + '"]').value; };
    var a = v("from"), z = v("to");
    return a <= z ? [a, z] : [z, a];
  }
  function openPrint() {
    var days = writtenDays();
    if (days.indexOf(shownDay) < 0) days.push(shownDay);
    days.sort().reverse();
    function pick(key, label) {
      return '<label class="set-row set-pick"><span class="set-label">' + label + "</span>" +
        '<span class="fc-xw-menu-val"><span class="set-pick-val">' + esc(shortDate(shownDay)) + "</span>" + UPDOWN + "</span>" +
        '<select class="fc-xw-pick-select" data-jr-range="' + key + '" aria-label="' + label + '">' + days.map(function (d) {
          return '<option value="' + d + '"' + (d === shownDay ? " selected" : "") + ">" + esc(shortDate(d)) + "</option>";
        }).join("") + "</select></label>";
    }
    printMode = sheetQuestions().length ? "sheet" : "wrote";
    var el = openSheet(topBar('<button type="button" class="we-cancel" data-close>Cancel</button>', "Print",
      '<button type="button" class="we-save" data-print-go>Print</button>') +
      '<div class="seg fc-tabs jr-print-seg" role="tablist" aria-label="What to print">' +
      '<button type="button" class="fc-tab" role="tab" data-print-mode="sheet">To Write In</button>' +
      '<button type="button" class="fc-tab" role="tab" data-print-mode="wrote">What I Wrote</button></div>' +
      '<div class="set-card" data-print-range>' + pick("from", "From") + pick("to", "To") + "</div>" +
      '<p class="jr-hint" data-print-sum></p>', "jr-print-sheet");
    el.addEventListener("change", printSummary);
    printSummary();
  }
  function printSummary() {
    if (!sheet) return;
    Array.prototype.forEach.call(sheet.el.querySelectorAll("[data-jr-range]"), function (sel) {
      sel.parentNode.querySelector(".set-pick-val").textContent = shortDate(sel.value);
    });
    Array.prototype.forEach.call(sheet.el.querySelectorAll("[data-print-mode]"), function (b) {
      var on = b.dataset.printMode === printMode;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on);
    });
    sheet.el.querySelector("[data-print-range]").hidden = printMode === "sheet";
    var n, sum;
    if (printMode === "sheet") {
      n = sheetQuestions().length;
      sum = n ? n + " question" + (n === 1 ? "" : "s") + " with lines to write on, on A4." : "No questions on this day.";
    } else {
      var span = printSpan();
      n = writtenDays(span[0], span[1]).length;
      sum = n ? n + " day" + (n === 1 ? "" : "s") + " with writing, on A4." : "Nothing written on these days yet.";
    }
    sheet.el.querySelector("[data-print-sum]").textContent = sum;
    sheet.el.querySelector("[data-print-go]").disabled = !n;
  }
  // The day on screen's questions, each with what I've written to it.
  function sheetQuestions() {
    return groupsOf(dayOf(shownDay)).filter(function (g) { return g.q && g.q.jp; });
  }
  // A question's sentences, each over its English, as on screen.
  function printQuestionHtml(q) {
    return questionLines(q).map(function (l) {
      return '<h3 lang="ja">' + l.jp + '</h3><p class="jr-print-en">' + esc(l.en) + "</p>";
    }).join("");
  }
  function printBox(dateLine, body) {
    var main = document.getElementById("main") || document.body, old = document.querySelector(".jr-print");
    if (old) old.remove();
    var box = document.createElement("div");
    box.className = "jr-print";
    box.setAttribute("aria-hidden", "true");
    box.innerHTML = '<div class="fc-titlebar fc-titlebar-pushed notes-titlebar"><h1>Journal</h1></div>' +
      '<p class="notes-reader-date">' + esc(dateLine) + "</p>" + '<article class="rw">' + body + "</article>";
    var lockup = main.querySelector(".print-lockup");
    main.insertBefore(box, lockup ? lockup.nextSibling : main.firstChild);
    document.body.classList.add("jr-printing");
    window.print();
  }
  // To Write In: each question over what I've written and then ruled lines,
  // SHEET_LINES in all, so there's room to answer by hand.
  function printSheet() {
    var groups = sheetQuestions();
    if (!groups.length) return;
    closeSheet();
    printBox(fullDate(shownDay), '<h2 lang="ja">' + jpHtml(jpDate(shownDay)) + "</h2>" + groups.map(function (g) {
      var blank = Math.max(2, SHEET_LINES - g.s.length), lines = "";
      for (var i = 0; i < blank; i++) lines += "<span></span>";
      return '<section class="jr-print-q">' + printQuestionHtml(g.q) + g.s.map(function (s) {
        return '<p class="jr-print-ans"><span lang="ja">' + jpHtml(s.jp) + "</span></p>";
      }).join("") + '<div class="jr-print-lines">' + lines + "</div></section>";
    }).join(""));
  }
  function printRange() {
    var span = printSpan(), days = writtenDays(span[0], span[1]);
    if (!days.length) return;
    closeSheet();
    var b = load();
    printBox(days.length === 1 ? fullDate(days[0]) : shortDate(days[0]) + " – " + shortDate(days[days.length - 1]), days.map(function (day) {
        var d = b.days[day], groups = [], byKey = {};
        d.s.forEach(function (s) {
          var k = groupKey(s);
          if (!byKey[k]) { byKey[k] = { q: s.q ? savedQuestion(s) : null, s: [] }; groups.push(byKey[k]); }
          byKey[k].s.push(s);
        });
        return '<h2 lang="ja">' + jpHtml(jpDate(day)) + "</h2>" + (days.length > 1 ? '<p class="jr-print-en">' + esc(fullDate(day)) + "</p>" : "") +
          groups.map(function (g) {
            return (g.q && g.q.jp ? '<h3 lang="ja">' + jpHtml(J(g.q.jp)) + '</h3><p class="jr-print-en">' + esc(g.q.en) + "</p>" : "") +
              g.s.map(function (s) {
                return '<p class="jr-print-ans"><span lang="ja">' + jpHtml(s.jp) + "</span>" + (s.en ? '<span class="jr-print-en">' + esc(s.en) + "</span>" : "") + "</p>";
              }).join("");
          }).join("");
      }).join(""));
  }
  window.addEventListener("afterprint", function () {
    document.body.classList.remove("jr-printing");
    var box = document.querySelector(".jr-print");
    if (box) box.remove();
  });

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
      if ((el = t.closest(".jr-q .jr-cover"))) { el.classList.remove("jr-cover"); shownEnglish[el.dataset.q] = 1; return; }
      if (t.closest("[data-jr-print]")) {
        var menu = t.closest(".section-menu");
        menu.querySelector(".section-menu-list").hidden = true;
        menu.querySelector(".section-menu-btn").setAttribute("aria-expanded", "false");
        openPrint();
        return;
      }
      if ((el = t.closest("[data-jr-count]"))) {
        try { localStorage.setItem(COUNT_KEY, el.dataset.jrCount); } catch (err) {}
        refresh();
        return;
      }
      if ((el = t.closest(".jr-sent"))) { openSentence(el.dataset.sent); return; }
      if ((el = t.closest(".jr-day"))) { fromList = true; if (R.vocab && R.vocab.showNotesPage) R.vocab.showNotesPage({ noteId: "journal-" + el.dataset.day }); return; }
      if (t.closest("#jrBack")) { backToList(); return; }
      // A step swaps the day in place, so Back still returns to the list.
      if ((el = t.closest("[data-jr-step]"))) {
        var to = el.dataset.jrStep === "next" ? nextDay() : el.dataset.jrStep;
        if (!to) { backToList(); return; }
        try { history.replaceState(null, "", "#notes/journal-" + to); } catch (err) { /* the page still changes */ }
        if (R.notes) R.notes.render(host, { noteId: "journal-" + to });
        window.scrollTo({ top: 0 });
        return;
      }
    });
  }
  function backToList() {
    if (fromList) { fromList = false; history.back(); }
    else if (R.vocab && R.vocab.showNotesPage) R.vocab.showNotesPage({ noteId: "journal" });
  }
  // Signed out (or another account in): this account's days leave the
  // device, but not one that never reached the account -- it waits, under
  // that account's id, as a note does (notes.js deviceClear).
  function deviceClear(uid, all) {
    var key = "raume-journal-v1:" + uid, kept = {}, had = null;
    try { had = JSON.parse(localStorage.getItem(key) || "null"); } catch (e) {}
    Object.keys((had && had.days) || {}).forEach(function (d) { if (!all && had.days[d].dirty) kept[d] = had.days[d]; });
    shared.keep(key, Object.keys(kept).length ? JSON.stringify({ days: kept, pulled: null }) : null);
  }
  var lastUid = null;
  if (dataOps && dataOps.onAuthChange) {
    dataOps.onAuthChange(function () {
      var uid = user() ? user().id : null;
      if (lastUid && lastUid !== uid) deviceClear(lastUid);
      lastUid = uid;
      book = null; bookKey = null;
      if (isShown()) refresh();
      sync().then(function (fresh) { if (fresh && isShown()) refresh(); });
    });
  }
  // The count changed on another device.
  document.addEventListener("raume:prefs-applied", function () { if (isShown()) refresh(); });
  window.addEventListener("online", function () { sync().then(function (fresh) { if (fresh && isShown()) refresh(); }); });

  return {
    render: render,
    leave: leave,
    segHtml: segHtml,
    pending: pending,
    forget: deviceClear,
    sync: function () { return sync().then(function (fresh) { if (fresh && isShown()) refresh(); }); },
    GUEST_KEY: "raume-journal-v1:guest",
    cleanGuest: cleanGuest,
    addMissing: addMissing,
    // 漢字(よみ) and {は} drawn as the questions are: a book's phrase.
    markupHtml: function (str, lead) { return jpHtml(tidy(J(str)), false, lead); },
    // Typed Japanese read the Journal's way: raume's words with their
    // readings (a note written in Notes takes its furigana from here).
    segments: function (str) { return segmentText(String(str || ""), {}).segs; },
    __testHooks: {
      foundIn: function (str) { return segmentText(str, {}).found; },
      J: J, jpDate: jpDate, jpHtml: jpHtml, phrasedHtml: phrasedHtml, textHtml: textHtml, QUESTIONS: QUESTIONS, questionHtml: questionHtml, dealt: dealt, sentenceFrom: sentenceFrom, refresh: refresh,
      resegment: resegment, editableText: editableText,
      plainOf: plainOf, unread: unread,
      joinDay: joinDay, stamps: stamps,
      pull: pull, push: push, storeKey: storeKey, reset: function () { book = null; bookKey = null; wordMap = null; }
    }
  };
})();
