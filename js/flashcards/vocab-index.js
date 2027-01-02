// Flashcards -- vocabulary index (RaumeStudy.flashcards.vocabIndex).
//
// Turns RaumeStudy.data.vocabularyTables into a lookup keyed by each row's
// permanent id: display markup, the study directions it supports, and the
// normalised accepted answers for checking, plus the letter-level diff used
// to mark a wrong romaji answer against the closest accepted spelling. Pure
// -- reads the dataset live, never copies content anywhere. This is what
// scripts/smoke-test.js exercises through the flashcards test hooks.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.flashcards = window.RaumeStudy.flashcards || {};
window.RaumeStudy.flashcards.vocabIndex = (function () {
  "use strict";

  var store = window.RaumeStudy.flashcards.store;
  var DIRECTIONS = store.DIRECTIONS;
  var isWriteDirection = store.isWriteDirection;

  var JAPANESE_SCRIPT = /[ぁ-ゖァ-ヺ一-鿏々〆ヵヶ]/;

  function isRomajiUsable(str) {
    return !JAPANESE_SCRIPT.test(String(str || ""));
  }

  function foldMacrons(s) {
    return s
      .replace(/[āâ]/g, "a").replace(/[īî]/g, "i").replace(/[ūû]/g, "u")
      .replace(/[ēê]/g, "e").replace(/[ōô]/g, "o");
  }

  // One long-vowel spelling to another ("ou"/"oo" -> "o", any doubled
  // vowel -> single) -- for keying the units of the wrong-answer diff
  // (romajiUnits). The answer check itself keeps the length (normalizeAnswer).
  function foldLongVowels(v) {
    return v.replace(/ou/g, "o").replace(/([aiueo])\1+/g, "$1");
  }

  // A number reads the same spelled out or in digits: "eleven" is 11,
  // "one thousand" / "a thousand" 1,000 (its comma is already gone), "twenty
  // years old" 20 years old. Both sides of the check fold, so "this one"
  // still matches "this one".
  var NUMBER_WORDS = {
    zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
    ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
    seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
    sixty: 60, seventy: 70, eighty: 80, ninety: 90
  };
  var NUMBER_SCALES = { hundred: 100, thousand: 1000, million: 1000000 };
  function numberWordValue(t) {
    if (t in NUMBER_WORDS || t in NUMBER_SCALES) return t;
    // twenty-one
    var parts = t.split("-");
    return parts.length === 2 && NUMBER_WORDS[parts[0]] >= 20 && NUMBER_WORDS[parts[0]] % 10 === 0
      && NUMBER_WORDS[parts[1]] > 0 && NUMBER_WORDS[parts[1]] < 10 ? parts : null;
  }
  function numbersAsDigits(v) {
    if (!/[a-z]/.test(v)) return v;
    var words = v.split(" "), out = [], i = 0;
    while (i < words.length) {
      var j = i, total = 0, current = 0, any = false;
      while (j < words.length) {
        var w = words[j], next = words[j + 1];
        // "a hundred", "a thousand"; "one hundred and five"
        if ((w === "a" && next in NUMBER_SCALES) || (w === "and" && any && next && numberWordValue(next))) { j++; continue; }
        var val = numberWordValue(w);
        if (!val) break;
        if (Array.isArray(val)) current += NUMBER_WORDS[val[0]] + NUMBER_WORDS[val[1]];
        else if (val in NUMBER_WORDS) current += NUMBER_WORDS[val];
        else if (NUMBER_SCALES[val] === 100) current = (current || 1) * 100;
        else { total += (current || 1) * NUMBER_SCALES[val]; current = 0; }
        any = true; j++;
      }
      if (any) { out.push(String(total + current)); i = j; }
      else { out.push(words[i]); i++; }
    }
    return out.join(" ");
  }

  // One spelling for both sides of the Atlantic. Every rule is a word list or
  // an ending that only these words have: "four", "hour" and "promise" stay.
  var SPELLINGS = [
    [/\b(col|flav|fav|neighb|hon|harb|sav|hum|rum|od|lab|behavi|vap)our/g, "$1or"],
    [/\b(kilo|centi|milli)?(cent|met|theat|lit)re(s?)\b/g, "$1$2er$3"],
    [/\b(apolog|memor|organ|recogn|real|special|hospital|critic|summar|util|emphas)is(e[ds]?|ing|ation)\b/g, "$1iz$2"],
    [/\b(travel|cancel)l(er|ing|ed)/g, "$1$2"],
    [/\bjewellery\b/g, "jewelry"], [/\bprogramme(s?)\b/g, "program$1"], [/\bpractis(e[ds]?|ing)\b/g, "practic$1"],
    [/\blicence/g, "license"], [/\bgrey/g, "gray"], [/\btyre/g, "tire"], [/\bpyjamas\b/g, "pajamas"],
    [/\bmoustache/g, "mustache"], [/\byoghurt/g, "yogurt"], [/\bdoughnut/g, "donut"], [/\bok\b/g, "okay"]
  ];
  function americanSpelling(v) {
    SPELLINGS.forEach(function (s) { v = v.replace(s[0], s[1]); });
    return v;
  }

  // A British word and what else it's called, American first: "movie" answers
  // film. The British one is always what's shown. Whole words only, and a
  // verb has its own list, so "elevator" never answers "to lift". Left out on
  // purpose: a word that is another thing to a British reader (first floor,
  // vest).
  var ALSO_CALLED = {
    "film": ["movie"], "cinema": ["movie theater"], "autumn": ["fall"], "flat": ["apartment"],
    "block of flats": ["apartment building", "apartment block"], "lift": ["elevator"], "lorry": ["truck"],
    "car park": ["parking lot"], "petrol": ["gasoline", "gas"], "petrol station": ["gas station"],
    "trousers": ["pants"], "trainers": ["sneakers"], "tracksuit": ["sweatsuit"], "jumper": ["sweater"],
    "biscuit": ["cookie"], "sweets": ["candy"], "boiled sweet": ["hard candy"], "chips": ["fries"], "aubergine": ["eggplant"],
    "courgette": ["zucchini"], "prawn": ["shrimp"], "spring onion": ["green onion", "scallion"], "sweetcorn": ["corn"],
    "minced meat": ["ground meat"], "rubbish": ["trash", "garbage"], "holiday": ["vacation"], "holidays": ["vacation"],
    "football": ["soccer"], "underground": ["subway"], "tram": ["streetcar"], "bicycle": ["bike"],
    "plane": ["airplane"], "aeroplane": ["airplane"], "crossroads": ["intersection"], "junction": ["intersection"],
    "till": ["cash register", "register"], "postbox": ["mailbox"], "mobile phone": ["cell phone"],
    "primary school": ["elementary school"], "primary school pupil": ["elementary school student"], "university": ["college"], "pupil": ["student"], "hob": ["stovetop"],
    "parcel": ["package"], "maths": ["math"], "mum": ["mom"], "shop": ["store"], "shop assistant": ["store clerk", "salesperson"],
    "sofa": ["couch"], "swimsuit": ["bathing suit"], "toilet": ["bathroom", "restroom"], "drink-driving": ["drunk driving"],
    "postgraduate student": ["graduate student", "grad student"], "graduate school": ["grad school"],
    "first-year student": ["freshman"], "timetable": ["schedule"], "cupboard": ["cabinet"]
  };
  var VERB_ALSO_CALLED = {
    "to queue": ["to wait in line", "to stand in line"], "to phone": ["to call"], "to tidy up": ["to clean up"],
    "to go round": ["to go around"]
  };
  function alsoCalledPattern(words) {
    return new RegExp("\\b(?:" + Object.keys(words).sort(function (a, b) { return b.length - a.length; }).join("|") + ")\\b", "g");
  }
  var ALSO_PATTERN = alsoCalledPattern(ALSO_CALLED), VERB_ALSO_PATTERN = alsoCalledPattern(VERB_ALSO_CALLED);
  // A normalised meaning -> its other wordings. In a verb's meaning only the
  // words after the verb are things ("to take the lift").
  function alsoCalled(v) {
    var out = [];
    function swap(pattern, words, from) {
      v.replace(pattern, function (word, at) {
        if (at < from) return word;
        words[word].forEach(function (w) {
          var before = v.slice(0, at);
          if (/^[aeiou]/.test(w)) before = before.replace(/\ba $/, "an ");
          else before = before.replace(/\ban $/, "a ");
          out.push(normalizeAnswer(before + w + v.slice(at + word.length), false));
        });
        return word;
      });
    }
    var verb = /^to \S+ ?/.exec(v);
    swap(ALSO_PATTERN, ALSO_CALLED, verb ? verb[0].length : 0);
    if (verb) swap(VERB_ALSO_PATTERN, VERB_ALSO_CALLED, 0);
    return out;
  }

  function normalizeAnswer(s, romaji) {
    // An iPhone keyboard types a curly apostrophe (o’clock) -- the same mark.
    var v = window.RaumeStudy.kanaRomaji.foldWidth(s).replace(/[‘’ʼ`´]/g, "'").trim().replace(/\s+/g, " ").toLowerCase();
    // Sentence punctuation isn't meaningful for matching -- a phrase card whose
    // answer is "Onamae wa?" / "What is your name?" has to accept the same
    // words typed without the mark. Kept for the expected-answer *display*
    // (that reads the raw field), stripped only here for the comparison.
    v = v.replace(/[?!.,;:…。、！？「」『』（）()]/g, "").replace(/\s+/g, " ").trim();
    // The ~ in an English meaning marks where the word goes ("that ~",
    // "~ language") -- a placeholder to read, never to type.
    if (!romaji) v = v.replace(/[~〜～]/g, " ").replace(/\s+/g, " ").trim();
    // An English accent is spelling, not meaning: "cafe" is café. (Romaji
    // keeps its macrons -- there they're the long vowel.)
    // British and American spellings are one word: colour / color.
    if (!romaji) v = americanSpelling(v);
    if (!romaji) v = numbersAsDigits(v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC"));
    if (romaji) {
      // Apostrophes, hyphens and word breaks are spelling conventions, not
      // the reading: kin'en / kinen, shabu-shabu / shabu shabu all count.
      // (Dropped before the vowel folds, so a break never changes them.)
      // Spellings fold the same way search does (kanaRomaji.foldRomaji):
      // mittu, tempura, koohii / kouhii / kōhī all count -- but a long vowel
      // has to be there (keepLength): obasan is not obāsan.
      v = window.RaumeStudy.kanaRomaji.foldRomaji(v, true).replace(/^~/, "");
    }
    return v;
  }

  // An English answer's notes are there to read, not to type: "which ...
  // (before a noun)" also accepts plain "which", "hot (weather)" plain
  // "hot". The full wording (parentheses dropped) still counts too.
  // `also`, when given, collects the other wordings ("movie" for film), each
  // with its "to" dropped too; a whole list ("to raise, to lift") gives none,
  // its parts do.
  function englishAnswerVariants(alt, also) {
    var full = normalizeAnswer(alt, false);
    var bare = normalizeAnswer(alt.replace(/[（(][^)）]*[)）]/g, " ").replace(/\.\.\.|…/g, " "), false);
    var out = bare && bare !== full ? [full, bare] : [full];
    if (also) out.forEach(function (v) { alsoCalled(v).forEach(function (w) { also.push(w, w.replace(/^to /, "")); }); });
    // A verb's "to" is there to read: "to eat" also takes plain "eat".
    out.slice().forEach(function (v) {
      var noTo = v.replace(/^to /, "");
      if (noTo && out.indexOf(noTo) === -1) out.push(noTo);
    });
    return out;
  }

  function splitAlternatives(s) {
    return String(s || "").split(" / ").map(function (x) { return x.trim(); }).filter(Boolean);
  }
  // A list of meanings ("job, work", "he; boyfriend") reads as a list, so
  // any one of them is a right answer, like a " / " alternative. Only a
  // comma or semicolon followed by a space and outside brackets splits --
  // "1,000" and "(a, b)" stay whole -- and never in a sentence, where
  // "Yes, please" is one answer.
  function splitMeaningList(s) {
    var parts = [], depth = 0, from = 0;
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (ch === "(" || ch === "（") depth++;
      else if ((ch === ")" || ch === "）") && depth) depth--;
      else if (!depth && (ch === "," || ch === ";") && /\s/.test(s.charAt(i + 1))) {
        parts.push(s.slice(from, i)); from = i + 1;
      }
    }
    parts.push(s.slice(from));
    parts = parts.map(function (x) { return x.trim(); }).filter(Boolean);
    return parts.length > 1 ? parts : [];
  }

  function jpPlainOf(segments) {
    return segments.map(function (seg) { return seg.kanji ? seg.kanji : (seg.text || seg.p || ""); }).join("");
  }

  // What the two English -> Japanese written cards ask for, one character
  // per pad, from a verb pair's plain form:
  //   kana  (en-wr) the reading -- kanji as their furigana, loanwords in katakana
  //   kanji (en-wk) the word as it's written, kanji and all -- only for a
  //         word with kanji in it (otherwise it's the kana card again)
  // A Kanji row takes the kanji card only: the character itself.
  // null when it can't be written that way -- a counter's 〜,
  // two readings, a character without stroke data (data/kana-strokes.js,
  // data/kanji-strokes.js), or anything longer than a short phrase.
  var WRITE_MAX = 12;
  var KANJI_CHAR = /[一-鿏々]/;
  function writeCharsOf(entry, row, withKanji) {
    var data = window.RaumeStudy.data, kana = data.kanaStrokes || {}, kanji = data.kanjiStrokes || {};
    // A Kanji row is written as itself, from its meaning and readings.
    if (entry.kanji) return withKanji && kanji[row.jp[0].kanji] ? [row.jp[0].kanji] : null;
    var jp = (row.type === "verb-pair" ? row.forms[0].jp : row.jp) || [];
    var text = withKanji ? jpPlainOf(jp) : (window.RaumeStudy.vocab.jpReadingOf || function () { return ""; })(jp);
    var chars = Array.from(String(text).replace(/\s+/g, ""));
    if (!chars.length || chars.length > WRITE_MAX) return null;
    if (withKanji && !chars.some(function (ch) { return KANJI_CHAR.test(ch); })) return null;
    return chars.every(function (ch) { return !!kana[ch] || (withKanji && !!kanji[ch]); }) ? chars : null;
  }
  function writeCharsFor(entry, direction) {
    return direction === "en-wk" ? entry.writeKanjiChars : direction === "en-wr" ? entry.writeChars : null;
  }

  // A verb's forms (the Journal's and notes' verb rows, the Sentences game's
  // Verb form), each written with furigana, its kana reading (what plays), and
  // its romaji. All come from the polite form -- swap the ます, or turn the
  // stem into the て-form by the verb's group -- so the kanji keep their
  // reading as written (来ます -> 来(き)て). The same rules as the forms in a
  // verb's ⓘ (js/vocab/render.js verbForms).
  // The plain set too: ない by group (書か-ない, 買わ-ない, 来(こ)ない, ある ->
  // ない), the plain past from the て-form (行った), なかった from ない.
  var VF_LABELS = ["polite negative", "polite past", "polite past negative", "plain negative", "plain past", "plain past negative", "て-form"];
  var A_KANA = { "い": "わ", "き": "か", "ぎ": "が", "し": "さ", "ち": "た", "に": "な", "び": "ば", "み": "ま", "り": "ら" };
  function aRomaji(stem) {
    if (/shi$/.test(stem)) return stem.slice(0, -3) + "sa";
    if (/chi$/.test(stem)) return stem.slice(0, -3) + "ta";
    if (/[aiueoāīūēō]i$/.test(stem)) return stem.slice(0, -1) + "wa";
    return /i$/.test(stem) ? stem.slice(0, -1) + "a" : null;
  }
  var TE_KANA = { "い": "って", "ち": "って", "り": "って", "み": "んで", "び": "んで", "に": "んで", "き": "いて", "ぎ": "いで", "し": "して" };
  function teRomaji(stem, iku) {
    if (iku) return stem.slice(0, -2) + "tte";
    var m;
    if ((m = /^(.*)chi$/.exec(stem))) return m[1] + "tte";
    if ((m = /^(.*)shi$/.exec(stem))) return stem + "te";
    if ((m = /^(.*)ri$/.exec(stem))) return m[1] + "tte";
    if ((m = /^(.*)[mbn]i$/.exec(stem))) return m[1] + "nde";
    if ((m = /^(.*)ki$/.exec(stem))) return m[1] + "ite";
    if ((m = /^(.*)gi$/.exec(stem))) return m[1] + "ide";
    if ((m = /^(.*[aiueoāīūēō])i$/.exec(stem))) return m[1] + "tte";
    return null;
  }
  // An い-adjective's stem: い goes (寒), and いい goes its own way (よ),
  // in 格好いい and 頭がいい too -- but かわいい is a plain one.
  function adjStem(text) {
    if (!/い$/.test(text || "")) return null;
    return /(^|[^わ])いい$/.test(text) ? text.slice(0, -2) + "よ" : text.slice(0, -1);
  }
  // ...and its forms as segments, each named; [] for any other word.
  var ADJ_ENDINGS = [["く", "く-form"], ["くて", "て-form"], ["くない", "negative"], ["かった", "past"], ["くなかった", "past negative"]];
  function adjFormsOf(row) {
    var jp = row && row.adj === "i" ? row.jp : null, end = jp && jp[jp.length - 1];
    var stem = end && !end.kanji ? adjStem(end.text) : null;
    if (stem == null) return [];
    var irregular = /よ$/.test(stem) && /いい$/.test(end.text);
    return ADJ_ENDINGS.map(function (e) {
      return { jp: jp.slice(0, -1).concat([{ text: stem + e[0] }]), ending: e[0],
        label: (irregular ? "いい is irregular: よ" + e[0] : "い-adjective " + e[1] + ": drop い, add " + e[0]) };
    });
  }
  function verbFormsOf(row, jpHtmlFn, jpReadingFn) {
    var polite = row.forms[1];
    if (!polite || !/masu$/.test(polite.romaji) || !row.verbClass) return null;
    var last = polite.jp[polite.jp.length - 1];
    if (!last || last.kanji || !/ます$/.test(last.text || "")) return null;
    var godan = row.verbClass === "godan";
    var iku = godan && polite.jp.some(function (g) { return g.kanji === "行" && g.reading === "い"; });
    var stemJp = polite.jp.slice(0, -1).concat((last.text || "").length > 2 ? [{ text: last.text.slice(0, -2) }] : []);
    var stemRo = polite.romaji.slice(0, -4);
    var stemKana = jpReadingFn(polite.jp).replace(/ます$/, "");
    var teKana, teRo;
    if (!godan) { teKana = stemKana + "て"; teRo = stemRo + "te"; }
    else if (iku) { teKana = stemKana.slice(0, -1) + "って"; teRo = teRomaji(stemRo, true); }
    else if (TE_KANA[stemKana.slice(-1)]) { teKana = stemKana.slice(0, -1) + TE_KANA[stemKana.slice(-1)]; teRo = teRomaji(stemRo, false); }
    if (!teKana || !teRo) return null;
    // The て-form's written word: a ru / irregular verb keeps its stem; a
    // u-verb swaps the stem's last kana (書き -> 書い + て).
    function written(tail, dropLast) {
      var segs = stemJp.slice();
      if (dropLast) {
        var end = segs[segs.length - 1];
        if (!end || end.kanji || !end.text) return null;
        segs = segs.slice(0, -1).concat(end.text.length > 1 ? [{ text: end.text.slice(0, -1) }] : []);
      }
      return segs.concat([{ text: tail }]);
    }
    var teTail = !godan ? "て" : iku ? "って" : TE_KANA[stemKana.slice(-1)];
    var teJp = written(teTail, godan);
    if (!teJp) return null;
    var naiJp, naiKana, naiRo;
    if (row.verbClass === "ichidan" || (row.verbClass === "irregular" && /し$/.test(stemKana))) {
      naiJp = written("ない"); naiKana = stemKana + "ない"; naiRo = stemRo + "nai";
    } else if (row.verbClass === "irregular") {
      // 来る: its き becomes こ, in the reading over 来 or the kana itself.
      var end = stemJp[stemJp.length - 1];
      if (!end || !/き$/.test(end.kanji ? end.reading : end.text) || !/ki$/.test(stemRo)) return null;
      var ko = end.kanji ? { kanji: end.kanji, reading: end.reading.slice(0, -1) + "こ" } : { text: end.text.slice(0, -1) + "こ" };
      naiJp = stemJp.slice(0, -1).concat([ko, { text: "ない" }]);
      naiKana = stemKana.slice(0, -1) + "こない"; naiRo = stemRo.slice(0, -2) + "konai";
    } else if (jpReadingFn(row.forms[0].jp) === "ある") {
      naiJp = [{ text: "ない" }]; naiKana = "ない"; naiRo = "nai";
    } else {
      // Four polite verbs say い for り before ます only: いらっしゃらない.
      var ru = /い$/.test(stemKana) && /る$/.test(jpReadingFn(row.forms[0].jp));
      var a = ru ? "ら" : A_KANA[stemKana.slice(-1)], aRo = ru ? stemRo.slice(0, -1) + "ra" : aRomaji(stemRo);
      if (!a || !aRo) return null;
      naiJp = written(a + "ない", true); naiKana = stemKana.slice(0, -1) + a + "ない"; naiRo = aRo + "nai";
    }
    if (!naiJp) return null;
    var past = function (s) { return s.replace(/て$/, "た").replace(/で$/, "だ"); };
    var taJp = teJp.slice(0, -1).concat([{ text: past(teJp[teJp.length - 1].text) }]);
    var nakattaJp = naiJp.slice(0, -1).concat([{ text: naiJp[naiJp.length - 1].text.replace(/い$/, "かった") }]);
    var parts = [
      [written("ません"), stemKana + "ません", stemRo + "masen"],
      [written("ました"), stemKana + "ました", stemRo + "mashita"],
      [written("ませんでした"), stemKana + "ませんでした", stemRo + "masen deshita"],
      [naiJp, naiKana, naiRo],
      [taJp, past(teKana), teRo.replace(/te$/, "ta").replace(/de$/, "da")],
      [nakattaJp, naiKana.replace(/い$/, "かった"), naiRo.replace(/nai$/, "nakatta")],
      [teJp, teKana, teRo]
    ];
    return parts.map(function (p, i) {
      return { label: VF_LABELS[i], html: jpHtmlFn(p[0]), plain: jpPlainOf(p[0]), reading: p[1], romaji: p[2], jp: p[0] };
    });
  }
  // What a card shows and accepts this review: a word in kanji shows its
  // word bare, a kanji's reading card one of its words (kanjiWordView);
  // any other card is itself.
  function cardView(entry, card) {
    if (card && card.direction === "jk-ro" && entry.readPlain) return { entry: readingView(entry), direction: "jk-ro" };
    if (card && card.direction === "kc-ro" && entry.readingWords && entry.readingWords.length) return { entry: kanjiWordView(entry, card), direction: "kc-ro" };
    return { entry: entry, direction: card ? card.direction : "" };
  }

  // Kanji to reading (kc-ro): a kanji is read as a teacher asks it, in a
  // word and never alone -- a word from data/kanji-readings.js, written as
  // usual with the kanji asked underlined and bare (the JLPT's reading
  // question), the other kanji keeping their furigana, the English under
  // it. Its on'yomi word and its kun'yomi word take turns, review by review
  // (its review count picks); a kanji a beginner reads one way only has one
  // word. The reading it has in that word answers it, in romaji or kana (a
  // small っ at its end may be left off: みっ in 三つ).
  var KIND_NAME = { on: "on’yomi", kun: "kun’yomi" };
  function kanjiWordView(entry, card) {
    var words = entry.readingWords, w = words[(card.pick != null ? card.pick : card.reps || 0) % words.length];
    var v = window.RaumeStudy.vocab, kr = window.RaumeStudy.kanaRomaji;
    var html = function (segs) { return segs.length ? v.jpGroupedHtml(segs, { plain: true }) : ""; };
    var ch = w.jp[w.t].kanji, before = w.jp.slice(0, w.t), after = w.jp.slice(w.t + 1);
    var hint = '<span class="fc-prompt-note" lang="en">' + window.RaumeStudy.shared.englishHtml(w.en) + "</span>";
    var spoken = v.jpSpokenOf(w.jp);
    var view = Object.create(entry);
    view.readingKind = w.k;
    view.kanjiChar = ch;
    view.askLabel = "Type the reading of " + ch;
    view.jpPromptHtml = '<span class="jpword">' + html(before) + '<span class="fc-kc-target">' + esc(ch) + "</span>" + html(after) + "</span>" + hint;
    view.jpRevealHtml = '<span class="fc-prompt-word"><span class="jpword">' + html(before) + '<span class="fc-kc-target">' + html([w.jp[w.t]]) + "</span>" + html(after) + "</span>" +
      v.speakButtonHtml(spoken) + "</span>" + hint;
    view.jpInlineHtml = '<span class="jpword">' + html(w.jp) + "</span>";
    view.jpPlain = w.jp.map(function (x) { return x.kanji || x.text || ""; }).join("");
    var answersOf = function (rs) {
      return rs.reduce(function (all, r) {
        [r, r.replace(/っ$/, "")].filter(function (f, i, a) { return f && a.indexOf(f) === i; }).forEach(function (f) {
          all = all.concat(kr.romajiSpellings(kr.toRomaji(f)).map(function (x) { return normalizeAnswer(x, true); }));
        });
        return all;
      }, []);
    };
    view.romajiAnswerDisplays = w.r.map(function (r) { return kr.toRomaji(r); });
    view.romajiDisplay = view.romajiAnswerDisplays.join(", ");
    view.romajiAnswers = answersOf(w.r);
    // Typed in kana, the kana themselves answer -- おうきい is no spelling
    // of おおきい, though both romanise as ōkii.
    view.kanaAnswers = w.r.reduce(function (all, r) { return all.concat([r, r.replace(/っ$/, "")]); }, []);
    view.jpReading = w.r[0];
    view.jpSpoken = spoken;
    view.kindName = KIND_NAME[w.k];
    // Read again, not graded: the whole word's reading typed for the
    // kanji's, or another of the kanji's readings.
    var hira = function (r) { return window.RaumeStudy.shared.toHiragana(r).split(".")[0]; };
    var others = (entry.kanjiReadings.on || []).concat(entry.kanjiReadings.kun || []).map(hira)
      .concat(words.reduce(function (all, x) { return all.concat(x.r); }, []))
      .filter(function (r) { return w.r.indexOf(r) === -1; });
    view.wholeWordAnswers = w.jp.length > 1 ? answersOf([v.jpReadingOf(w.jp)]) : [];
    view.otherReadingAnswers = answersOf(others).filter(function (a) { return view.romajiAnswers.indexOf(a) === -1; });
    view.wholeWordHint = "That’s the whole word — type only " + ch + "’s reading.";
    view.otherReadingHint = "That’s another reading of " + ch + " — read it as it is in this word.";
    return view;
  }
  // A kanji's readings in kana as its tile sets them -- on in katakana, kun
  // in hiragana, its okurigana in brackets, ・ between -- for the written
  // card's prompt and a reading card's answer.
  function kanjiReadingsText(entry) {
    var r = entry.kanjiReadings || {};
    return (r.on || []).concat(r.kun || []).map(function (x) { return String(x).replace(".", "（") + (x.indexOf(".") !== -1 ? "）" : ""); }).join("・");
  }

  // Kanji -> reading: the prompt is the word bare -- no furigana, no
  // speaker (either would say the reading) -- with its English under it, so
  // two words sharing the kanji stay apart. Checked, the prompt takes its
  // furigana and speaker back (dashboard.js, jpRevealHtml). A verb asks for
  // its dictionary form only.
  function readingView(entry) {
    var view = Object.create(entry);
    var hint = '<span class="fc-prompt-note" lang="en">' + window.RaumeStudy.shared.englishHtml(entry.englishDisplay) + "</span>";
    view.jpPromptHtml = '<span class="jpword">' + esc(entry.readPlain) + "</span>" + hint;
    view.jpRevealHtml = '<span class="fc-prompt-word">' + entry.readHtml + entry.readSpeak + "</span>" + hint;
    view.askLabel = "Type its reading";
    view.jpPlain = entry.readPlain;
    view.jpInlineHtml = entry.readHtml;
    if (entry.readRomaji) {
      view.romajiDisplay = entry.readRomaji;
      view.romajiAnswerDisplays = [entry.readRomaji];
      view.romajiAnswers = window.RaumeStudy.kanaRomaji.romajiSpellings(entry.readRomaji).map(function (v) { return normalizeAnswer(v, true); });
    }
    return view;
  }

  var vocabIndex = null, kanjiRowIds = {};
  function buildVocabIndex() {
    var index = {};
    (window.RaumeStudy.data.vocabularyTables || []).forEach(function (table) {
      table.rows.forEach(function (row) {
        if (!row.id) return;
        var entry = { vocabId: row.id, category: table.category || "", tableTitle: table.title, tableId: table.id, jlpt: Number(row.jlpt) || 0 };
        // Furigana set as the tables set it: consecutive kanji share one
        // reading (音楽 under おんがく, never 音 楽 prised apart).
        var jpHtmlFn = window.RaumeStudy.vocab.jpGroupedHtml ? function (segs) { return window.RaumeStudy.vocab.jpGroupedHtml(segs, { plain: true }); }
          : window.RaumeStudy.vocab.jpSegmentsHtml || function () { return ""; };
        var jpReadingFn = window.RaumeStudy.vocab.jpReadingOf || function () { return ""; };
        var jpSpokenFn = window.RaumeStudy.vocab.jpSpokenOf || jpReadingFn;
        var speakBtnFn = window.RaumeStudy.vocab.speakButtonHtml || function () { return ""; };
        // A sentence breaks between phrases as in the tables (render.js
        // phraseSegments + phraseWrap), never inside a word.
        var phraseHtml = function (r) {
          var v = window.RaumeStudy.vocab;
          return (r.tiles || r.pattern) && v.phraseSegments && v.phraseWrap ? v.phraseWrap(jpHtmlFn(v.phraseSegments(r))) : jpHtmlFn(r.jp);
        };
        if (row.type === "verb-pair") {
          entry.jpHtml = row.forms.map(function (f) {
            return '<div class="verb-form"><span class="jpword">' + jpHtmlFn(f.jp) + "</span></div>";
          }).join("");
          // Same forms on one line ("plain / polite"), for compact lists.
          entry.jpInlineHtml = row.forms.map(function (f) {
            return '<span class="jpword">' + jpHtmlFn(f.jp) + "</span>";
          }).join('<span class="fc-jp-slash"> / </span>');
          entry.jpPlain = row.forms.map(function (f) { return jpPlainOf(f.jp); }).join(" / ");
          // Only the review card's prompt gets a speaker button (the
          // "Missed today" tile above reuses jpHtml/jpInlineHtml as
          // plain display). Both forms always show here, one line, slash-
          // separated like jpInlineHtml above -- deliberately NOT gated by
          // body.show-polite (that toggle is a Vocabulary-page-only
          // reference control): both casual and polite are accepted answers
          // for every verb-pair card today, so the prompt should show both,
          // regardless of what the reference page's toggle is set to.
          // Each form and its speaker are one unit: a line breaks between
          // the forms, never inside one (勉強しま / す).
          entry.jpPromptHtml = row.forms.map(function (f) {
            return '<span class="fc-jp-form"><span class="jpword">' + jpHtmlFn(f.jp) + "</span>" + speakBtnFn(jpSpokenFn(f.jp)) + "</span>";
          }).join('<span class="fc-jp-slash"> / </span>');
          // The dictionary (plain) form's reading, regardless of which form
          // show-polite currently displays -- good enough for the reveal's
          // autoplay without tracking that toggle's state here too.
          entry.jpReading = jpReadingFn(row.forms[0].jp);
          entry.jpSpoken = jpSpokenFn(row.forms[0].jp);
          entry.romajiDisplay = row.forms.map(function (f) { return f.romaji; }).join(" / ");
          entry.romajiUsable = row.forms.every(function (f) { return isRomajiUsable(f.romaji); });
          entry.romajiAnswers = entry.romajiUsable
            ? row.forms.map(function (f) { return normalizeAnswer(f.romaji, true); })
            : [];
          // Also accept both forms typed together, the way the app itself
          // displays them everywhere (romajiDisplay/jpInlineHtml): either
          // slash style, either order -- someone typing what they see on
          // screen shouldn't be marked wrong for including both forms.
          if (entry.romajiUsable && row.forms.length > 1) {
            var romajiForms = row.forms.map(function (f) { return f.romaji; });
            var reversedForms = romajiForms.slice().reverse();
            [romajiForms.join(" / "), romajiForms.join("/"),
              reversedForms.join(" / "), reversedForms.join("/")].forEach(function (combo) {
              var norm = normalizeAnswer(combo, true);
              if (entry.romajiAnswers.indexOf(norm) === -1) entry.romajiAnswers.push(norm);
            });
          }
          // A noun + suru verb takes an optional を: 料理をします is as right
          // as 料理します, so "ryouri o shimasu" (or "wo") counts too.
          if (entry.romajiUsable) {
            row.forms.forEach(function (f) {
              var m = /^(.+) (suru|shimasu)$/.exec(f.romaji);
              if (!m) return;
              ["o", "wo"].forEach(function (particle) {
                var norm = normalizeAnswer(m[1] + " " + particle + " " + m[2], true);
                if (entry.romajiAnswers.indexOf(norm) === -1) entry.romajiAnswers.push(norm);
              });
            });
          }
          // Un-normalised romaji, same order/length as romajiAnswers -- lets
          // the wrong-answer diff show "kaerimasu", not the folded form used
          // for matching.
          entry.romajiAnswerDisplays = entry.romajiUsable
            ? row.forms.map(function (f) { return f.romaji; })
            : [];
          var allForms = entry.romajiUsable ? verbFormsOf(row, jpHtmlFn, jpReadingFn) : null;
          entry.plainForms = allForms ? allForms.slice(3, 6) : null;
        } else {
          // A kanji row's prompt is the bare character, as the Kanji tables
          // draw it.
          entry.kanji = row.type === "kanji";
          if (entry.kanji) {
            entry.kanjiReadings = { on: row.on || [], kun: row.kun || [] };
            entry.readingWords = (window.RaumeStudy.data.kanjiReadings || {})[row.jp[0].kanji] || [];
          }
          entry.jpHtml = entry.kanji
            ? '<span class="jpword">' + String(row.jp[0].kanji).replace(/[&<>"]/g, "") + "</span>"
            : '<span class="jpword">' + phraseHtml(row) + "</span>";
          entry.jpInlineHtml = entry.jpHtml;
          entry.jpPlain = jpPlainOf(row.jp);
          entry.jpPromptHtml = entry.jpHtml + speakBtnFn(jpSpokenFn(row.jp));
          entry.jpReading = jpReadingFn(row.jp);
          entry.jpSpoken = jpSpokenFn(row.jp);
          entry.romajiDisplay = row.romaji;
          entry.romajiUsable = isRomajiUsable(row.romaji);
          // Two readings ("yon / shi", "maitoshi / mainen") are two right
          // answers, each one on its own -- like a verb pair's two forms.
          var romajiAlts = entry.romajiUsable ? splitAlternatives(row.romaji) : [];
          // kin'en also typed kinnen, as a Japanese keyboard spells it.
          entry.romajiAnswers = romajiAlts.reduce(function (all, r) {
            return all.concat(window.RaumeStudy.kanaRomaji.romajiSpellings(r).map(function (v) { return normalizeAnswer(v, true); }));
          }, []);
          // The particles は / へ / を are said wa / e / o but typed ha / he /
          // wo on a Japanese keyboard -- the kana's own spelling counts too.
          var particleKana = row.jp.length === 1 && row.jp[0].p;
          var KANA_SPELLING = { "は": "ha", "へ": "he", "を": "wo" };
          if (entry.romajiUsable && KANA_SPELLING[particleKana]) entry.romajiAnswers.push(KANA_SPELLING[particleKana]);
          entry.romajiAnswerDisplays = romajiAlts;
        }
        // Another standard reading of the same written word (あす for 明日,
        // えがく for 描く): right when typed, never shown. Kept apart from
        // romajiAnswers, so it's no hint on another word and no answer to
        // what I heard.
        entry.alsoReadAnswers = (row.alsoRead || []).reduce(function (all, kana) {
          var kr = window.RaumeStudy.kanaRomaji;
          return all.concat(kr.romajiSpellings(kr.toRomaji(kana)).map(function (v) { return normalizeAnswer(v, true); }));
        }, []);
        entry.writeChars = writeCharsOf(entry, row, false);
        entry.writeKanjiChars = writeCharsOf(entry, row, true);
        // Kanji -> reading (jk-ro): the word as written, bare, its reading
        // typed -- a verb by its dictionary form. Only a word with kanji
        // (not a Kanji row, not a sentence); which kanji it needs Known is
        // readKanji, narrowed below to words whose every kanji has a row.
        var readJp = (row.type === "verb-pair" ? row.forms[0].jp : row.jp) || [];
        var readPlain = jpPlainOf(readJp);
        entry.readKanji = entry.kanji || !entry.romajiUsable || table.tableClass === "vocab-sentences" ? []
          : (readPlain.match(/[一-鿏]/g) || []).filter(function (ch, i, all) { return all.indexOf(ch) === i; });
        if (entry.readKanji.length) {
          entry.readPlain = readPlain;
          entry.readHtml = '<span class="jpword">' + jpHtmlFn(readJp) + "</span>";
          entry.readSpeak = speakBtnFn(jpSpokenFn(readJp));
          entry.readRomaji = row.type === "verb-pair" ? row.forms[0].romaji : "";
        }
        entry.englishDisplay = row.english;
        // The meaning's note ("before a noun") is shown, never required --
        // though typing it along with the answer still counts.
        entry.englishNote = row.enNote || "";
        // A word's example (あの車) follows its answer on a card, in Japanese
        // only; a Kanji row's own example stays in its sheet. It shows what
        // "before a noun" says, so the card's note leaves that out.
        entry.exampleHtml = !entry.kanji && row.example ? '<span class="jpword">' + jpHtmlFn(row.example.jp) + "</span>" : "";
        entry.cardNote = entry.exampleHtml ? entry.englishNote.replace(/(^|, )before a noun$/, "") : entry.englishNote;
        entry.englishFull = row.english + (row.enNote ? " (" + row.enNote + ")" : "");
        var sentence = table.tableClass === "vocab-sentences" || /[?!]|\.(\s|$)/.test(row.english);
        entry.isSentence = sentence;
        // A Sentences row whose pieces still spell it (an edited sentence's
        // no longer do) can be built from them: English -> sentence (en-sb).
        entry.buildable = table.tableClass === "vocab-sentences" && Array.isArray(row.tiles) && row.tiles.length >= 3 &&
          row.tiles.join("") === jpPlainOf(row.jp);
        // shownAnswers is what the row itself says, before the other
        // wordings join: which other word means this too is judged from it
        // alone (otherWordHint).
        var also = [];
        entry.shownAnswers = splitAlternatives(row.english).reduce(function (all, a) {
          var parts = sentence ? [] : splitMeaningList(a), list = englishAnswerVariants(a, parts.length ? null : also);
          if (row.enNote) list.push(normalizeAnswer(a + " " + row.enNote, false));
          parts.forEach(function (part) { list = list.concat(englishAnswerVariants(part, also)); });
          return all.concat(list);
        }, []);
        entry.englishAnswers = entry.shownAnswers.concat(also);
        // A meaning that's right but not shown ("large" on 大きい).
        (row.accept || []).forEach(function (a) { entry.englishAnswers = entry.englishAnswers.concat(englishAnswerVariants(a)); });
        index[row.id] = entry;
      });
    });
    // Words spelled the same in romaji (atsui: 暑い / 熱い / 厚い). A Romaji ->
    // English card shows only that spelling, so it can't say which of them
    // it means -- each entry knows its namesakes, and any of their meanings
    // is a right answer there.
    // One word in two tables (a class table repeats raume's own rows, with
    // the class's wording: "meal, cooked rice" beside "(cooked) rice, meal")
    // is still one word -- any meaning either copy gives is right on both.
    // Copies match on what they say, not how they were typed: hiragana or
    // katakana (えび, エビ), spaces, romaji spelling (kin iro, kin'iro).
    var foldScript = window.RaumeStudy.shared.foldScript;
    var byWord = {};
    Object.keys(index).forEach(function (id) {
      var e = index[id];
      if (e.kanji || !e.jpPlain) return;
      var key = foldScript(e.jpPlain) + "|" + foldScript(e.jpReading);
      (byWord[key] = byWord[key] || []).push(e);
    });
    // Copies are one word only when they share a meaning: そば the noodles
    // and そば "beside" are two words that happen to look alike, each with
    // its own answers and its own place in the counts (wordSense).
    var shareMeaning = window.RaumeStudy.shared.shareMeaning;
    Object.keys(byWord).forEach(function (key) {
      var copies = byWord[key];
      if (copies.length < 2) return;
      var senses = [];
      copies.forEach(function (e) {
        var merged = [e];
        senses = senses.filter(function (g) {
          var same = g.some(function (o) { return shareMeaning(o.englishDisplay, e.englishDisplay); });
          if (same) merged = merged.concat(g);
          return !same;
        });
        senses.push(merged);
      });
      senses.forEach(function (g, i) {
        if (senses.length > 1 && i > 0) g.forEach(function (e) { e.wordSense = g[0].vocabId; });
        if (g.length < 2) return;
        var all = g.reduce(function (list, e) {
          e.englishAnswers.forEach(function (a) { if (list.indexOf(a) === -1) list.push(a); });
          return list;
        }, []);
        var reads = g.reduce(function (list, e) { return list.concat(e.alsoReadAnswers || []); }, []);
        g.forEach(function (e) { e.englishAnswers = all.slice(); if (reads.length) e.alsoReadAnswers = reads.slice(); });
      });
    });
    // The word a row is, wherever it's listed: its reading and its written
    // form (the puzzles' key), so 雨 in Weather and in a class table are one
    // word, while 箸 / 橋 (same reading) stay two. A kanji row is only itself.
    Object.keys(index).forEach(function (id) {
      var e = index[id];
      e.wordKey = e.kanji || !e.jpPlain ? "#" + id
        : foldScript(String(e.jpReading || "").replace(/^〜/, "")) + "|" + foldScript(e.jpPlain) + (e.wordSense ? "#" + e.wordSense : "");
    });
    var bySound = {};
    Object.keys(index).forEach(function (id) {
      var e = index[id];
      if (!e.romajiUsable) return;
      var key = String(e.romajiDisplay).trim().toLowerCase();
      (bySound[key] = bySound[key] || []).push(id);
    });
    // Each kanji's own row(s) in the Kanji tables -- what Mark as known
    // marks. A word with a kanji no Kanji table has never gets jk-ro.
    var byKanji = {};
    Object.keys(index).forEach(function (id) {
      var e = index[id];
      if (e.kanji && e.jpPlain) (byKanji[e.jpPlain] = byKanji[e.jpPlain] || []).push(id);
    });
    kanjiRowIds = byKanji;
    Object.keys(index).forEach(function (id) {
      var e = index[id];
      if (e.readKanji.length && !e.readKanji.every(function (ch) { return byKanji[ch]; })) e.readKanji = [];
    });
    Object.keys(index).forEach(function (id) {
      var e = index[id];
      var group = e.romajiUsable ? bySound[String(e.romajiDisplay).trim().toLowerCase()] : null;
      e.homophoneIds = group ? group.filter(function (other) { return other !== id; }) : [];
    });
    return index;
  }
  function getVocabIndex() {
    if (!vocabIndex) { vocabIndex = buildVocabIndex(); englishOwners = null; }
    return vocabIndex;
  }
  // Every exact English answer -> the entries it belongs to, so a loose
  // match (below) never accepts a word that is another entry's own meaning.
  var englishOwners = null;
  function ownersOf(norm) {
    if (!englishOwners) {
      englishOwners = {};
      var index = getVocabIndex();
      Object.keys(index).forEach(function (id) {
        index[id].englishAnswers.forEach(function (a) {
          var list = englishOwners[a] || (englishOwners[a] = []);
          if (list.indexOf(id) === -1) list.push(id);
        });
      });
    }
    return englishOwners[norm] || [];
  }
  // Drop the cached index + raw-row map so the next read rebuilds from the
  // live dataset -- called after custom vocab is added or synced in
  // (js/vocab/custom-vocab.js merges its rows straight into
  // RaumeStudy.data.vocabularyTables, which this index is built from).
  function resetIndex() { vocabIndex = null; rawRowById = null; englishOwners = null; }
  // A kanji is studied from the character, for its meaning and its
  // readings (kanjiReadingView), and written from its meaning and readings.
  // Romaji -> kanji would be a vocabulary card, and "san" alone can't say
  // which kanji it means.
  // The written directions only for a word that can be written that way
  // (writeCharsOf).
  // A Kanji -> reading card deals only while every kanji in its word is
  // marked Known (knownKanji, read live -- un-marking one sits the card out).
  function readingReady(entry) {
    var kk = window.RaumeStudy.knownKanji;
    getVocabIndex();
    return !!(kk && entry && entry.readKanji && entry.readKanji.length) && entry.readKanji.every(function (ch) {
      return (kanjiRowIds[ch] || []).some(function (id) { return kk.isKnown(id); });
    });
  }
  // A listening card is only for a word with its own recording -- the
  // device's voice is no ear training: Sound -> English for a word, Sound
  // -> romaji for a Sentences row (as en-sb). False until the recordings'
  // list has loaded (data-ops.js waits for it before adding cards).
  function listenReady(entry, direction) {
    if (!entry || !entry.romajiUsable || entry.kanji) return false;
    if (direction === "au-ro" ? !entry.buildable : entry.isSentence) return false;
    return window.RaumeStudy.shared.speech.hasClip(entry.jpSpoken || entry.jpReading) === true;
  }
  function directionsForEntry(entry) {
    // A kanji: its meaning, its readings, and writing it.
    if (entry.kanji) return ["jp-en"].concat(entry.readingWords.length ? ["kc-ro"] : [], entry.writeKanjiChars ? ["en-wk"] : []);
    if (!entry.romajiUsable) return ["jp-en"];
    return DIRECTIONS.filter(function (d) {
      // Kanji to reading is a Kanji row's.
      if (store.isRetiredDirection(d) || d === "kc-ro") return false;
      if (d === "en-sb") return !!entry.buildable;
      if (d === "jk-ro") return !!(entry.readKanji && entry.readKanji.length);
      if (d === "au-en" || d === "au-ro") return listenReady(entry, d);
      return !isWriteDirection(d) || !!writeCharsFor(entry, d);
    });
  }

  // Asks for the meaning in English (the rest ask for romaji, kana or a
  // drawing).
  function asksEnglish(d) { return d === "jp-en" || d === "ro-en" || d === "au-en"; }
  function promptFor(entry, direction) {
    // Listen first: nothing written, only the sound (dashboard.js).
    if (direction === "au-en" || direction === "au-ro") return { listen: true };
    if (direction === "jp-en" || direction === "jp-ro" || direction === "jk-ro" || direction === "kc-ro") return { html: entry.jpPromptHtml, lang: "ja" };
    if (direction === "ro-en") return { text: entry.romajiDisplay };
    // A kanji to write: its meaning, its readings under it, as a kanji
    // workbook asks.
    if (direction === "en-wk" && entry.kanji) return { text: entry.englishDisplay, note: kanjiReadingsText(entry), noteLang: "ja" };
    return { text: entry.englishDisplay, note: entry.cardNote }; // en-ro, en-sb, en-wr, en-wk
  }
  function askLabelFor(direction, entry) {
    if (direction === "au-en") return "Listen, then type its meaning";
    if (direction === "au-ro") return "Listen, then type it in romaji";
    if (entry && entry.askLabel) return entry.askLabel;
    if (direction === "en-wr") return "Write it in kana";
    if (direction === "en-wk") return entry && entry.kanji ? "Write the kanji" : "Write it in kanji";
    if (direction === "en-sb") return "Build the sentence";
    return asksEnglish(direction) ? "Type the English meaning" : "Type the romaji reading";
  }
  // Same "which language" cue as the label above the prompt, but repeated
  // right inside the input itself -- the label can be easy to skim past,
  // and this is exactly where my eyes are when I start typing.
  // Answer in kana (store.answerInKana): an English → Romaji card takes the
  // reading in kana. Romaji typed into it turns into kana as I go
  // (kanaRomaji.toKana, as a Japanese keyboard does), or a Japanese keyboard
  // types kana straight in, and so do both reading cards (Word in kanji,
  // Kanji to reading: their prompt has none).
  function isKanaTarget(direction) {
    return (direction === "en-ro" || direction === "jk-ro" || direction === "kc-ro") && window.RaumeStudy.flashcards.store.answerInKana();
  }
  // Whatever's in the field as kana: romaji left in it converted, finished.
  function typedKana(input) {
    var s = String(input == null ? "" : input).trim();
    return /[a-z]/i.test(s) ? window.RaumeStudy.kanaRomaji.toKana(s.replace(/\s+/g, ""), true) : s;
  }
  // A word written only in katakana (コーヒー) is typed in katakana too; a
  // mixed one (けしゴム) stays in hiragana, or the script would give it away.
  function isKatakanaTarget(entry, direction) {
    return isKanaTarget(direction) && /^[\u30a1-\u30f6ー・\s]+$/.test(entry.jpReading || entry.jpPlain || "");
  }
  function foldKana(s) { return window.RaumeStudy.shared.foldKana(s); }
  function answerPlaceholderFor(direction) {
    if (isKanaTarget(direction)) return "Kana";
    return asksEnglish(direction) ? "English" : "Romaji";
  }
  function expectedDisplayFor(entry, direction) {
    if (isWriteDirection(direction)) return (writeCharsFor(entry, direction) || []).join("");
    if (isKanaTarget(direction)) return entry.jpReading || entry.jpPlain;
    return asksEnglish(direction) ? entry.englishDisplay : entry.romajiDisplay;
  }
  // One extra field for the answer reveal, beyond the one actually tested --
  // so a review reinforces the whole word, not just the half I typed.
  // Whichever of Japanese/romaji/English isn't already on screen as the
  // prompt: jp-en and jp-ro both prompt with Japanese, so they add the other
  // of {romaji, English}; ro-en and en-ro both prompt with something already
  // covering half the word, so they add Japanese -- never English for en-ro,
  // since English is already the prompt there.
  function contextDisplayFor(entry, direction) {
    // Written with its kanji: the reading is what's left to show.
    // A kanji's readings are its prompt already: nothing more to show.
    if (direction === "en-wk") return { label: "Reading", value: entry.kanji ? "" : entry.jpReading };
    if (direction === "jp-en") return { label: "Romaji", value: entry.romajiDisplay };
    if (direction === "jp-ro") return { label: "English", value: entry.englishFull };
    if (direction === "jk-ro") return { label: "Japanese", value: entry.jpPlain, html: entry.jpInlineHtml };
    // Written in kana: the kana answer sits right above, so the kanji go
    // bare -- furigana there would only say it twice.
    if (direction === "en-wr") return { label: "Japanese", value: entry.jpPlain };
    // ro-en, en-ro. Japanese always carries its furigana -- `html` is the
    // ruby markup to show, `value` the plain text for comparisons and labels.
    return { label: "Japanese", value: entry.jpPlain, html: entry.jpInlineHtml };
  }
  // English with its apostrophes, hyphens and spaces left out -- a phone
  // keyboard buries ' and -, so "oclock" is o'clock and "tshirt" T-shirt.
  function squashEnglish(s) { return s.replace(/['\s-]/g, ""); }
  // "grape", "bananas" and "a banana" count (shared.singularEnglish).
  var ARTICLE = window.RaumeStudy.shared.ENGLISH_ARTICLE;
  function looseEnglish(s) { return squashEnglish(window.RaumeStudy.shared.singularEnglish(s)); }
  // `selfId` is the entry being answered: a typed word that is some other
  // entry's own meaning ("glass" on めがね "glasses", "sweet" on おかし
  // "sweets", "new" on ニュース "news") is that word, not a plural slip.
  function englishMatches(answers, norm, selfId) {
    var squashed = squashEnglish(norm);
    if (answers.some(function (a) { return a === norm || (squashed && squashEnglish(a) === squashed); })) return true;
    // "a teacher" on 先生: the word under the article is this card's own,
    // even when another card (きょうし) means it too.
    var bare = norm.replace(ARTICLE, "");
    if (bare !== norm && answers.indexOf(bare) !== -1) return true;
    var elsewhere = function (t) { return ownersOf(t).some(function (id) { return id !== selfId; }); };
    if (!squashed || elsewhere(norm) || elsewhere(norm.replace(ARTICLE, ""))) return false;
    var loose = looseEnglish(norm);
    return answers.some(function (a) { return looseEnglish(a) === loose; });
  }
  function isRomajiDirection(d) { return d === "jp-ro" || d === "en-ro" || d === "jk-ro" || d === "kc-ro" || d === "au-ro"; }
  function checkAnswer(entry, direction, input) {
    if (isKanaTarget(direction)) {
      // Right when it spells the reading -- or sounds like one of the card's
      // romaji answers (こうひい for コーヒー, another form of the word).
      var kana = typedKana(input);
      if (!kana) return false;
      // The reading goes through the same conversion, so one written with a
      // letter (Tシャツ) is right typed as it's shown, or tshatsu.
      if (foldKana(kana) === foldKana(typedKana(entry.jpReading))) return true;
      if (/[a-z]/i.test(kana)) return false;
      if (direction === "kc-ro" && entry.kanaAnswers) return entry.kanaAnswers.some(function (r) { return foldKana(r) === foldKana(kana); });
      input = window.RaumeStudy.kanaRomaji.toRomaji(kana);
    }
    var isRomajiTarget = isRomajiDirection(direction);
    var norm = normalizeAnswer(input, isRomajiTarget);
    var answers = isRomajiTarget ? entry.romajiAnswers : entry.englishAnswers;
    // Only where I give the reading myself, from the English or the bare word.
    if ((direction === "en-ro" || direction === "jk-ro") && entry.alsoReadAnswers) answers = answers.concat(entry.alsoReadAnswers);
    if (isRomajiTarget ? answers.indexOf(norm) !== -1 : englishMatches(answers, norm, entry.vocabId)) return true;
    // A dictation is heard, not read: where its words break is no part of it.
    if (direction === "au-ro" && answers.some(function (a) { return a.replace(/\s/g, "") === norm.replace(/\s/g, ""); })) return true;
    if (allAlternativesTyped(answers, input, isRomajiTarget, entry.vocabId)) return true;
    // "atsui" alone could be any of its namesakes -- their meanings count too.
    return (direction === "ro-en" || direction === "au-en") && homophonesOf(entry).some(function (h) {
      return englishMatches(h.englishAnswers, norm, h.vocabId);
    });
  }
  // Several right answers typed together -- "grandfather, old man",
  // "yon / shi", "this or this one" -- count when every one of them is right.
  // "or" is tried apart from the marks, since it can be an answer itself
  // (か: "question marker / or").
  function allAlternativesTyped(answers, input, romaji, selfId) {
    return [/\s*(?:\/|,|;)\s*/, /\s*(?:\/|,|;|\bor\b)\s*/i].some(function (sep) {
      var parts = String(input == null ? "" : input).split(sep)
        .map(function (p) { return normalizeAnswer(p, romaji); }).filter(Boolean);
      return parts.length > 1 && parts.every(function (p) {
        return romaji ? answers.indexOf(p) !== -1 : englishMatches(answers, p, selfId);
      });
    });
  }
  // The other entries sharing this one's romaji spelling (see buildVocabIndex).
  function homophonesOf(entry) {
    var index = getVocabIndex();
    return (entry.homophoneIds || []).map(function (id) { return index[id]; }).filter(Boolean);
  }
  // A wrong answer that is really the right answer in the other language --
  // the romaji typed on a card that asks for the English, or the English on
  // one that asks for the romaji. Both card kinds can show the same kanji, so
  // this is a mix-up about the question, not a lapse in memory: the review
  // says which one it wants and lets me answer again instead of grading it.
  function otherLanguageHint(entry, direction, input) {
    var isRomajiTarget = isRomajiDirection(direction);
    if (direction === "kc-ro" && entry.otherReadingAnswers) {
      var typed = normalizeAnswer(isKanaTarget(direction) ? window.RaumeStudy.kanaRomaji.toRomaji(typedKana(input)) : input, true);
      if (entry.wholeWordAnswers.indexOf(typed) !== -1) return entry.wholeWordHint;
      if (entry.otherReadingAnswers.indexOf(typed) !== -1) return entry.otherReadingHint;
    }
    if (isKanaTarget(direction)) {
      return entry.englishAnswers.indexOf(normalizeAnswer(input, false)) !== -1
        ? "That’s the meaning — type the reading in kana." : "";
    }
    if (isRomajiTarget) {
      return entry.englishAnswers.indexOf(normalizeAnswer(input, false)) !== -1
        ? "That’s the meaning — type the romaji reading." : "";
    }
    return entry.romajiUsable && entry.romajiAnswers.indexOf(normalizeAnswer(input, true)) !== -1
      ? "That’s the reading — type the English meaning." : "";
  }
  // An English prompt can't always say which word it wants: "easy" is
  // やさしい and かんたん, "go out" でかける and でる. Typing the other one
  // is knowing the language, not a lapse -- it gets a hint and another go,
  // like the wrong-language case above.
  function otherWordHint(entry, direction, input) {
    if (direction !== "en-ro") return "";
    if (isKanaTarget(direction)) input = window.RaumeStudy.kanaRomaji.toRomaji(typedKana(input));
    var norm = normalizeAnswer(input, true);
    if (!norm) return "";
    var index = getVocabIndex();
    var shared = Object.keys(index).some(function (id) {
      var other = index[id];
      if (other === entry || other.kanji || !other.romajiUsable || other.romajiAnswers.indexOf(norm) === -1) return false;
      // Only meanings both rows show: "hard" answers 難しい and かたい, yet
      // かたい is no word for "difficult".
      return other.shownAnswers.some(function (a) { return entry.shownAnswers.indexOf(a) !== -1; });
    });
    return shared ? "That word means this too — this card wants another one." : "";
  }

  // One slip of a finger on an English answer -- a letter extra, missing,
  // wrong or two swapped ("bannana", "strawbery", "techaer") -- on a meaning
  // of five letters or more is a typo, not a lapse: a hint and one more go,
  // like the cases above. Never when what I typed is some word's own
  // meaning ("horse" on "house" is the wrong word), never with a number in
  // it ("25 minutes" for "20 minutes" is a wrong number), and short words
  // are too close to each other to guess at ("cat", "car").
  function withinOneEdit(a, b) {
    if (a === b || Math.abs(a.length - b.length) > 1) return false;
    var i = 0;
    while (i < a.length && i < b.length && a.charAt(i) === b.charAt(i)) i++;
    if (a.length === b.length) {
      return a.slice(i + 1) === b.slice(i + 1)
        || (a.charAt(i) === b.charAt(i + 1) && a.charAt(i + 1) === b.charAt(i) && a.slice(i + 2) === b.slice(i + 2));
    }
    return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
  }
  function spellingHint(entry, direction, input) {
    if (!asksEnglish(direction)) return "";
    var norm = normalizeAnswer(input, false);
    if (!norm || /\d/.test(norm) || ownersOf(norm).length) return "";
    var typed = squashEnglish(norm.replace(/^to /, ""));
    return entry.englishAnswers.some(function (a) {
      var target = squashEnglish(a.replace(/^to /, ""));
      return target.length >= 5 && withinOneEdit(typed, target);
    }) ? "Check the spelling — one letter is off." : "";
  }

  var esc = window.RaumeStudy.shared.escapeHtml;

  // Character-level alignment (Levenshtein) between what was typed and a
  // target string -- returns one array of {you, co, bad} pairs, always the
  // same length as the longer side (a null on one side renders as nothing,
  // not a gap character), so a wrong-answer reveal can mark just the letters
  // that differ instead of re-showing the whole word as an error.
  //
  // It compares sounds, not raw letters: a long vowel is one unit however
  // it's spelled (ō, oo, ou -- likewise aa/ā, ii/ī, uu/ū, ee/ē), so "ryoori"
  // against "ryōri" lines up clean; a long vowel typed short ("obasan" for
  // obāsan) is a different unit, and marked, as the answer check counts it.
  var ROMAJI_UNIT = /[āâ]|a{2,}|[īî]|i{2,}|[ūû]|u{2,}|[ēê]|e{2,}|[ōô]|o{2,}|ou|[\s\S]/g;
  function romajiUnits(s) {
    return (s.match(ROMAJI_UNIT) || []).map(function (text) {
      var v = foldLongVowels(foldMacrons(text));
      return { text: text, key: text.length > 1 || text !== v ? v + ":" : v };
    });
  }
  function alignChars(target, typed) {
    var ua = romajiUnits(typed), ub = romajiUnits(target);
    var a = ua.map(function (u) { return u.text; }), b = ub.map(function (u) { return u.text; });
    var ka = ua.map(function (u) { return u.key; }), kb = ub.map(function (u) { return u.key; });
    var n = a.length, m = b.length;
    var dp = [], i, j;
    for (i = 0; i <= n; i++) { dp.push(new Array(m + 1).fill(0)); dp[i][0] = i; }
    for (j = 0; j <= m; j++) dp[0][j] = j;
    for (i = 1; i <= n; i++) {
      for (j = 1; j <= m; j++) {
        dp[i][j] = ka[i - 1] === kb[j - 1] ? dp[i - 1][j - 1] : 1 + Math.min(dp[i - 1][j - 1], dp[i - 1][j], dp[i][j - 1]);
      }
    }
    i = n; j = m;
    var pairs = [];
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && ka[i - 1] === kb[j - 1]) { pairs.unshift({ you: a[i - 1], co: b[j - 1], bad: false }); i--; j--; }
      else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) { pairs.unshift({ you: a[i - 1], co: b[j - 1], bad: true }); i--; j--; }
      else if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) { pairs.unshift({ you: a[i - 1], co: null, bad: true }); i--; }
      else { pairs.unshift({ you: null, co: b[j - 1], bad: true }); j--; }
    }
    return { pairs: pairs, distance: dp[n][m] };
  }
  function wordDiffHtml(pairs, side) {
    return pairs.map(function (p) {
      var ch = p[side];
      if (ch == null) return "";
      if (!p.bad) return esc(ch);
      return '<mark class="fc-diff-' + (side === "you" ? "you" : "co") + '">' + esc(ch) + "</mark>";
    }).join("");
  }
  // Verb-pairs accept two independent romaji forms -- diff against whichever
  // one the typed answer is actually closest to, so a near-miss on the
  // polite form doesn't get compared against the casual one. Returns its index.
  function closestRomajiIndex(entry, typedNormalized) {
    var displays = entry.romajiAnswerDisplays || [];
    var best = 0, bestDist = Infinity;
    if (displays.length < 2) return 0;
    displays.forEach(function (disp, idx) {
      var norm = entry.romajiAnswers[idx] || normalizeAnswer(disp, true);
      var dist = alignChars(norm, typedNormalized).distance;
      if (dist < bestDist) { bestDist = dist; best = idx; }
    });
    return best;
  }
  // Builds the wrong-answer "you wrote / correct" comparison for the review
  // card's reveal. Romaji targets get a real letter-level diff (a fair,
  // single-spelling comparison); English targets accept several synonyms, so
  // diffing characters against just one of them isn't fair -- those show the
  // two words plain, no marks.
  function answerCompareHtml(entry, direction, typedRaw) {
    var isRomajiTarget = isRomajiDirection(direction);
    var typed = String(typedRaw == null ? "" : typedRaw).trim();
    // Kana: the reading and what you wrote, side by side -- a letter diff
    // is a romaji thing.
    if (isKanaTarget(direction)) {
      return { youHtml: esc(typedKana(typed) || "(nothing)"), correctHtml: esc(entry.jpReading || entry.jpPlain), note: "", near: false };
    }
    if (!isRomajiTarget) {
      return { youHtml: esc(typed || "(nothing)"), correctHtml: esc(entry.englishDisplay), note: "", near: false };
    }
    var displays = (entry.romajiAnswerDisplays || []).length ? entry.romajiAnswerDisplays : [entry.romajiDisplay];
    var closest = closestRomajiIndex(entry, normalizeAnswer(typed, true));
    var correctDisplay = displays[closest];
    var aligned = alignChars(String(correctDisplay || "").toLowerCase(), typed.toLowerCase());
    var pairs = aligned.pairs;
    var bad = pairs.filter(function (p) { return p.bad; });
    // Only the clean single-substitution case gets a note spelling it out --
    // "N letters off" for anything messier wasn't telling me anything the
    // marked letters above it don't already show, so it's left blank instead.
    var note = "";
    if (bad.length === 1 && bad[0].you != null && bad[0].co != null) {
      note = "1 letter off &middot; <b>" + esc(bad[0].you) + "</b> should be <b>" + esc(bad[0].co) + "</b>";
    } else if (bad.length === 1 && bad[0].you == null && bad[0].co != null) {
      note = "1 letter missing &middot; <b>" + esc(bad[0].co) + "</b>";
    } else if (bad.length === 1 && bad[0].co == null && bad[0].you != null) {
      note = "1 extra letter &middot; <b>" + esc(bad[0].you) + "</b>";
    }
    // A different word altogether lights up every letter, which is noise, not
    // help -- only mark the letters when it's a slip of a couple of them.
    var marked = bad.length <= 2;
    return {
      youHtml: typed ? (marked ? wordDiffHtml(pairs, "you") : esc(typed)) : "(nothing)",
      // Every accepted form shows ("nomu / nomimasu"), the marks only on
      // the one compared against.
      correctHtml: displays.map(function (disp, idx) {
        return idx === closest && marked ? wordDiffHtml(pairs, "co") : esc(String(disp || ""));
      }).join(" / "),
      note: note,
      // Exactly one letter wrong / missing / extra: a typo, not a different word.
      near: !!typed && bad.length === 1
    };
  }

  var rawRowById = null;
  // A built-in word as a tile shows it -- a game's, the session wrap-up's:
  // its first form, without a leading 〜, its furigana set to end with the
  // word (endRoom 0), so a reading wider than the last kanji (ゆうびんきょく
  // over 郵便局) counts in the word's width and centres with it. Plain kana:
  // a tile is no place for the tap-a-kana romaji. Null for a custom row.
  // `whole`: the word under one reading, as the session wrap-up's tiles keep it.
  function wordTileHtml(vocabId, whole) {
    var row = getRawVocabRow(vocabId), V = window.RaumeStudy.vocab;
    var segs = row && (row.jp || (row.forms && row.forms[0] && row.forms[0].jp));
    if (!Array.isArray(segs) || !V || !V.jpGroupedHtml) return null;
    segs = segs.map(function (g, i) { return i === 0 && g.text && g.text.charAt(0) === "〜" ? { text: g.text.slice(1) } : g; })
      .filter(function (g) { return g.wbr || g.kanji || g.p || g.text; });
    return '<span class="jpword">' + V.jpGroupedHtml(segs, { plain: true, endRoom: 0, whole: !!whole }) + "</span>";
  }
  function getRawVocabRow(vocabId) {
    if (!rawRowById) {
      rawRowById = {};
      (window.RaumeStudy.data.vocabularyTables || []).forEach(function (t) {
        t.rows.forEach(function (r) { if (r.id) rawRowById[r.id] = r; });
      });
    }
    return rawRowById[vocabId] || null;
  }

  // A word on one line of a short list (Missed today, the Stats' Tricky
  // words): the word, its meaning from a shared column, how many times
  // it was missed. A verb shows its dictionary form only, as on the wrap-up's
  // tiles; one too long for its column (a sentence) stacks, as the sentence
  // tables do.
  function wordLineHtml(entry, count) {
    var sh = window.RaumeStudy.shared;
    var first = function (s) { return String(s || "").split(" / ")[0]; };
    var jp = String(entry.jpInlineHtml || sh.escapeHtml(entry.jpReading || entry.jpPlain)).split('<span class="fc-jp-slash">')[0];
    return '<span class="fc-word-line-jp' + (first(entry.jpPlain).length > 8 ? " fc-word-line-long" : "") + '" lang="ja">' + jp + "</span>" +
      '<span class="fc-word-line-en">' +
      (entry.romajiDisplay ? '<span class="fc-word-line-ro">' + sh.escapeHtml(first(entry.romajiDisplay)) + " · </span>" : "") +
      sh.englishHtml(entry.englishFull || entry.englishDisplay, entry.englishNote) + "</span>" +
      '<span class="fc-word-line-n">' + count + "×</span>";
  }
  return {
    wordLineHtml: wordLineHtml, kanjiReadingsText: kanjiReadingsText, KIND_NAME: KIND_NAME,
    getVocabIndex: getVocabIndex, resetIndex: resetIndex, directionsForEntry: directionsForEntry, writeCharsFor: writeCharsFor,
    promptFor: promptFor, askLabelFor: askLabelFor, answerPlaceholderFor: answerPlaceholderFor,
    isKanaTarget: isKanaTarget, isKatakanaTarget: isKatakanaTarget, typedKana: typedKana, readingReady: readingReady, listenReady: listenReady,
    expectedDisplayFor: expectedDisplayFor, contextDisplayFor: contextDisplayFor, checkAnswer: checkAnswer,
    otherLanguageHint: otherLanguageHint, otherWordHint: otherWordHint, spellingHint: spellingHint, homophonesOf: homophonesOf, cardView: cardView,
    answerCompareHtml: answerCompareHtml,
    normalizeAnswer: normalizeAnswer, isRomajiUsable: isRomajiUsable,
    getRawVocabRow: getRawVocabRow, wordTileHtml: wordTileHtml,
    // The Journal (js/journal.js) conjugates its sentences' verbs with the
    // same forms the verb cards ask.
    verbFormsOf: verbFormsOf,
    adjFormsOf: adjFormsOf,
    adjStem: adjStem
  };
})();
