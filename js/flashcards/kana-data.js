// Flashcards -- built-in kana tables for the Kana trainer
// (RaumeStudy.flashcards.kanaData).
//
// The hiragana / katakana a learner drills, by the names the kana are actually
// taught under: gojūon (the base syllabary), dakuten (voiced), handakuten
// (the ° mark), yōon (small-ya combinations), and sokuon (the small tsu that
// doubles a consonant -- practised in short example words, since it has no
// reading on its own). Five concepts, per script, plus two katakana-only
// ones: chōon (the long-vowel mark ー, also drilled in short words) and the
// foreign sounds loanwords need (ファ, ティ, ヴァ ...). Data only -- no state,
// no storage, no DOM.
//
// Romaji is derived from js/vocab/kana-romaji.js (the site's one kana->romaji
// source) so the trainer and the page's reading layer can never disagree.
// A few well-known alternate spellings are also accepted on top of the
// Hepburn the trainer shows: si/ti/tu/hu and the sya/tya/zya yōon forms
// (nihon-shiki / wāpuro), plus "wo" for を and "nn" for ん.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.flashcards = window.RaumeStudy.flashcards || {};
window.RaumeStudy.flashcards.kanaData = (function () {
  "use strict";

  function kr() { return window.RaumeStudy.kanaRomaji; }

  // Hiragana sources; katakana groups reuse these, converted char-by-char.
  var GOJUON = [
    "あ", "い", "う", "え", "お", "か", "き", "く", "け", "こ",
    "さ", "し", "す", "せ", "そ", "た", "ち", "つ", "て", "と",
    "な", "に", "ぬ", "ね", "の", "は", "ひ", "ふ", "へ", "ほ",
    "ま", "み", "む", "め", "も", "や", "ゆ", "よ",
    "ら", "り", "る", "れ", "ろ", "わ", "を", "ん"
  ];
  var DAKUTEN = [
    "が", "ぎ", "ぐ", "げ", "ご", "ざ", "じ", "ず", "ぜ", "ぞ",
    "だ", "ぢ", "づ", "で", "ど", "ば", "び", "ぶ", "べ", "ぼ"
  ];
  var HANDAKUTEN = ["ぱ", "ぴ", "ぷ", "ぺ", "ぽ"];
  var YOON = [
    "きゃ", "きゅ", "きょ", "しゃ", "しゅ", "しょ", "ちゃ", "ちゅ", "ちょ",
    "にゃ", "にゅ", "にょ", "ひゃ", "ひゅ", "ひょ", "みゃ", "みゅ", "みょ",
    "りゃ", "りゅ", "りょ", "ぎゃ", "ぎゅ", "ぎょ", "じゃ", "じゅ", "じょ",
    "びゃ", "びゅ", "びょ", "ぴゃ", "ぴゅ", "ぴょ"
  ];
  // Sokuon has no reading alone -- drill it in short words where the っ / ッ
  // doubles the next consonant. These are already in their final script;
  // each carries its meaning, shown once answered (a word is never left
  // without its English).
  var SOKUON_HIRA = ["きって", "がっこう", "ざっし", "きっぷ", "けっこん", "ちょっと", "いっぱい", "しゅっぱつ"];
  var SOKUON_KATA = ["コップ", "ベッド", "サッカー", "マッチ", "スリッパ", "バッグ", "チケット", "ネックレス"];
  // Chōon: ー lengthens the vowel before it, so it too is drilled in words.
  var CHOON_KATA = ["コーヒー", "ケーキ", "スーパー", "ノート", "テーブル", "ゲーム", "ボールペン", "パーティー"];
  // Katakana-only combinations for sounds Japanese doesn't have.
  var FOREIGN_KATA = [
    "ヴァ", "ヴィ", "ヴ", "ヴェ", "ヴォ", "ファ", "フィ", "フェ", "フォ",
    "ティ", "ディ", "シェ", "ジェ", "チェ"
  ];
  var WORD_ENGLISH = {
    "きって": "stamp", "がっこう": "school", "ざっし": "magazine", "きっぷ": "ticket",
    "けっこん": "marriage", "ちょっと": "a little", "いっぱい": "full, a lot", "しゅっぱつ": "departure",
    "コップ": "cup, glass", "ベッド": "bed", "サッカー": "football", "マッチ": "match",
    "スリッパ": "slippers", "バッグ": "bag", "チケット": "ticket", "ネックレス": "necklace",
    "コーヒー": "coffee", "ケーキ": "cake", "スーパー": "supermarket", "ノート": "notebook",
    "テーブル": "table", "ゲーム": "game", "ボールペン": "ballpoint pen", "パーティー": "party"
  };

  // Pairs: two real words told apart only by a small っ or a long vowel, as
  // a teacher drills them once っ and ー are known (きて / きって). Each word
  // is a raume row (its id), so its meaning and recording are the tables'
  // own; the kana picks the row's form (います is いる's polite form). Every
  // word is N5 or N4 but クッキー (on no list), each with a recording in
  // which the long word is spoken longer than its twin, the silence round it
  // not counted, and a っ word holds its stop longer (よっか / ようか are
  // three beats each). Left out: もと / もっと (元 is N3), and pairs whose
  // recordings say both words the same length -- も / もう, え / ええ (a
  // lone え is drawn out) and いえ / いいえ (いいえ is said quicker) -- or
  // too nearly so to hear for sure: すき / スキー, for now. おかし / おかしい
  // and ほし / ほしい differ less than the rest; still to be checked by ear.
  var PAIRS_SOKUON = [
    ["v1850", "さき", "v1768", "さっき"], ["v0440", "おと", "v2432", "おっと"],
    ["v0580", "ようか", "v0576", "よっか"], ["v1614", "くうき", "v1713", "クッキー"]
  ];
  var PAIRS_LONG = [
    ["v0859", "おばさん", "v0857", "おばあさん"], ["v0858", "おじさん", "v0856", "おじいさん"],
    ["v0834", "ここ", "v1310", "こうこう"], ["v1071", "とり", "v1616", "とおり"],
    ["v0747", "とる", "v2336", "とおる"], ["v1607", "ゆめ", "v0527", "ゆうめい"],
    ["v0735", "います", "v0749", "いいます"], ["v0638", "よじ", "v1889", "ようじ"],
    ["v1603", "ほし", "v0699", "ほしい"], ["v0079", "おかし", "v2390", "おかしい"],
    ["v0833", "あの", "v1401", "あのう"], ["v2511", "うん", "v1974", "うーん"],
    ["v2651", "ばい", "v2523", "ばあい"], ["v1445", "ビル", "v0007", "ビール"],
    ["v1611", "ちず", "v0239", "チーズ"], ["v1846", "かど", "v1556", "カード"],
    ["v2513", "こと", "v1674", "コート"], ["v1303", "かれ", "v0073", "カレー"]
  ];

  // Extra accepted spellings, keyed by the Hepburn romaji the trainer shows.
  var ALT_BY_ROMAJI = {
    shi: ["si"], chi: ["ti"], tsu: ["tu"], fu: ["hu"], ji: ["zi", "di"], zu: ["du"],
    sha: ["sya"], shu: ["syu"], sho: ["syo"], cha: ["tya"], chu: ["tyu"], cho: ["tyo"],
    ja: ["zya", "jya"], ju: ["zyu", "jyu"], jo: ["zyo", "jyo"]
  };
  // Keyed by the kana glyph itself (either script).
  var ALT_BY_KANA = { "を": ["wo"], "ヲ": ["wo"], "ん": ["nn"], "ン": ["nn"] };

  var GROUP_DEFS = [
    { id: "hira-gojuon", script: "hiragana", label: "Gojūon", src: GOJUON, sample: "あ か さ た な" },
    { id: "hira-dakuten", script: "hiragana", label: "Dakuten", src: DAKUTEN, sample: "が ざ だ ば" },
    { id: "hira-handakuten", script: "hiragana", label: "Handakuten", src: HANDAKUTEN, sample: "ぱ ぴ ぷ ぺ ぽ" },
    { id: "hira-yoon", script: "hiragana", label: "Yōon", src: YOON, sample: "きゃ しゅ ちょ" },
    { id: "hira-sokuon", script: "hiragana", label: "Sokuon", src: SOKUON_HIRA, words: true, sample: "きって がっこう" },
    { id: "kata-gojuon", script: "katakana", label: "Gojūon", src: GOJUON, kata: true, sample: "ア カ サ タ ナ" },
    { id: "kata-dakuten", script: "katakana", label: "Dakuten", src: DAKUTEN, kata: true, sample: "ガ ザ ダ バ" },
    { id: "kata-handakuten", script: "katakana", label: "Handakuten", src: HANDAKUTEN, kata: true, sample: "パ ピ プ ペ ポ" },
    { id: "kata-yoon", script: "katakana", label: "Yōon", src: YOON, kata: true, sample: "キャ シュ チョ" },
    { id: "kata-sokuon", script: "katakana", label: "Sokuon", src: SOKUON_KATA, words: true, sample: "コップ ベッド" },
    { id: "kata-choon", script: "katakana", label: "Chōon", src: CHOON_KATA, words: true, sample: "コーヒー ケーキ" },
    { id: "kata-foreign", script: "katakana", label: "Foreign sounds", src: FOREIGN_KATA, extra: true, sample: "ファ ティ ヴァ" },
    { id: "pair-sokuon", script: "pairs", label: "Small っ pairs", pairs: PAIRS_SOKUON, sample: "さき さっき" },
    { id: "pair-long", script: "pairs", label: "Long vowel pairs", pairs: PAIRS_LONG, sample: "ビル ビール" }
  ];
  var DEFAULT_GROUPS = ["hira-gojuon"];

  var toKata = window.RaumeStudy.shared.toKatakana;
  function uniq(arr) {
    var seen = Object.create(null), out = [];
    arr.forEach(function (x) { if (x && !seen[x]) { seen[x] = 1; out.push(x); } });
    return out;
  }

  // One drill item: a kana glyph (or short sokuon word), its shown romaji, and
  // every spelling that counts as correct. `id` is stable (group + glyph) so a
  // stored FSRS card keeps tracking the same kana across reloads.
  function buildItem(entry, def) {
    var kana = def.words ? entry : (def.kata ? toKata(entry) : entry);
    var romaji = kr().toRomaji(kana);
    var answers = def.words
      ? [romaji]
      : uniq([romaji].concat(ALT_BY_ROMAJI[romaji] || []).concat(ALT_BY_KANA[kana] || []));
    return { id: def.id + ":" + kana, kana: kana, romaji: romaji, answers: answers, script: def.script, groupId: def.id, word: !!def.words, extra: !!def.extra, english: def.words ? WORD_ENGLISH[kana] || "" : "" };
  }

  // A pair's word: the row's form read as `kana`, its meaning and what its
  // speaker plays. Kept out of the kana counts and reading speed (pair).
  function rowOf(id) {
    var tables = window.RaumeStudy.data.vocabularyTables || [];
    for (var i = 0; i < tables.length; i++) {
      var r = (tables[i].rows || []).filter(function (x) { return x.id === id; })[0];
      if (r) return r;
    }
    return null;
  }
  function pairWord(id, kana) {
    var v = window.RaumeStudy.vocab, r = rowOf(id);
    var jp = r && (r.jp ? [r.jp] : (r.forms || []).map(function (f) { return f.jp; })).filter(function (s) { return s && v.jpReadingOf(s) === kana; })[0];
    return jp ? { vocabId: id, kana: kana, english: r.english, note: r.enNote || "", spoken: v.jpSpokenOf(jp) } : null;
  }
  function pairItems(def) {
    var out = [];
    def.pairs.forEach(function (p) {
      var a = pairWord(p[0], p[1]), b = pairWord(p[2], p[3]), key = def.id + ":" + p[1] + "/" + p[3];
      if (!a || !b) return;   // a row gone from the tables: the pair waits for it
      [[a, b], [b, a]].forEach(function (w) {
        out.push({ id: def.id + ":" + w[0].kana, kana: w[0].kana, romaji: kr().toRomaji(w[0].kana), answers: [kr().toRomaji(w[0].kana)],
          script: def.script, groupId: def.id, word: true, pair: key, twinId: def.id + ":" + w[1].kana,
          english: w[0].english, note: w[0].note, spoken: w[0].spoken, vocabId: w[0].vocabId,
          twin: { kana: w[1].kana, english: w[1].english, note: w[1].note, spoken: w[1].spoken } });
      });
    });
    return out;
  }

  var itemCache = null;
  function allItems() {
    if (!itemCache) {
      itemCache = {};
      GROUP_DEFS.forEach(function (def) {
        itemCache[def.id] = def.pairs ? pairItems(def) : def.src.map(function (e) { return buildItem(e, def); });
      });
    }
    return itemCache;
  }

  // Group metadata for the picker (id, label, script, how many items, and
  // a sample a teacher would write to show what the group is: one kana from
  // each gojūon row, each dakuten row, three different yōon rows, words
  // where the group is a sound inside a word).
  function groups() {
    var byId = allItems();
    return GROUP_DEFS.map(function (def) {
      // A pair group counts its pairs, two cards each.
      return { id: def.id, label: def.label, script: def.script, count: byId[def.id].length / (def.pairs ? 2 : 1), sample: def.sample };
    });
  }
  // The items across a set of group ids, in group order, de-duped by id.
  function itemsFor(groupIds) {
    var byId = allItems(), seen = Object.create(null), out = [];
    GROUP_DEFS.forEach(function (def) {
      if (groupIds.indexOf(def.id) === -1) return;
      byId[def.id].forEach(function (item) { if (!seen[item.id]) { seen[item.id] = 1; out.push(item); } });
    });
    return out;
  }
  function isGroupId(id) { return GROUP_DEFS.some(function (d) { return d.id === id; }); }

  return {
    groups: groups, itemsFor: itemsFor, allItems: allItems,
    isGroupId: isGroupId, DEFAULT_GROUPS: DEFAULT_GROUPS
  };
})();
