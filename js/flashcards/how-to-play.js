// How to play (RaumeStudy.flashcards.howToPlay) -- every puzzle and game's
// rules as an iOS sheet: two or three steps, each a small drawing beside a
// short line, as an Apple game's "How to play" shows them. The drawings are
// built from the app's own pieces (chips, squares, the field, the Pictures
// drawings), not screenshots, so they stay sharp, keep their shape at any
// size and never go out of date with the screens they show.
// Opened from a puzzle's ⋯ › How to play and the setup screen's How to play
// row (js/flashcards/crosswords.js).
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.flashcards = window.RaumeStudy.flashcards || {};
window.RaumeStudy.flashcards.howToPlay = (function () {
  "use strict";

  var esc = window.RaumeStudy.shared.escapeHtml;

  // --- drawing pieces -----------------------------------------------------
  function ja(t) { return '<span lang="ja">' + esc(t) + "</span>"; }
  // A word or meaning on a white chip; `kind` marks it right / wrong / picked.
  function chip(t, kind, jp) {
    return '<span class="htp-chip' + (kind ? " htp-" + kind : "") + '">' + (jp === false ? esc(t) : ja(t)) + "</span>";
  }
  function en(t, kind) { return chip(t, kind, false); }
  function row(parts, cls) { return '<span class="htp-row' + (cls ? " " + cls : "") + '">' + parts.join("") + "</span>"; }
  function col(parts) { return '<span class="htp-col">' + parts.join("") + "</span>"; }
  var ARROW = '<span class="htp-arrow" aria-hidden="true">→</span>';
  // Letter squares: a string per row, "." an empty square, "#" a black one;
  // `marks` (row:col -> class) lights some.
  function grid(rows, marks) {
    marks = marks || {};
    return '<span class="htp-grid">' + rows.map(function (r, ri) {
      return '<span class="htp-grid-row">' + Array.from(r).map(function (ch, ci) {
        var m = marks[ri + ":" + ci] || "";
        return ch === "#" ? '<span class="htp-sq htp-sq-black"></span>'
          : '<span class="htp-sq' + (m ? " htp-sq-" + m : "") + '" lang="ja">' + (ch === "." ? "" : esc(ch)) + "</span>";
      }).join("") + "</span>";
    }).join("") + "</span>";
  }
  // The answer field, as the games draw it.
  function field(text, kind) {
    return '<span class="htp-field' + (kind ? " htp-field-" + kind : "") + '">' +
      (text ? '<span class="htp-field-tx">' + esc(text) + "</span>" : '<span class="htp-field-ph">Romaji or kana</span>') +
      '<span class="htp-go" aria-hidden="true">↑</span></span>';
  }
  // One of raume's own Pictures drawings (data/pictures.js).
  function pic(id, kind) {
    var pics = window.RaumeStudy.data.pictures || {}, inner = pics[id];
    if (!inner) return "";
    var box = window.RaumeStudy.shared.pictureViewBox ? window.RaumeStudy.shared.pictureViewBox(id) : "0 0 100 100";
    return '<span class="htp-pic' + (kind ? " htp-" + kind : "") + '"><svg viewBox="' + box + '" aria-hidden="true">' + inner + "</svg></span>";
  }
  var PLAY = '<span class="htp-play" aria-hidden="true"><svg viewBox="0 0 18 18" width="14" height="14"><path d="M6 4.5v9l7.5-4.5z" fill="currentColor"/></svg></span>';
  function note(t, kind) { return '<span class="htp-note' + (kind ? " htp-note-" + kind : "") + '">' + esc(t) + "</span>"; }

  // --- the steps ----------------------------------------------------------
  // [drawing, title, one line] per step.
  var STEPS = {
    crossword: function () {
      return [
        [grid(["ねこ#", "#.#", ".#."], { "0:0": "on", "0:1": "on" }), "Tap a square or a clue", "Its word lights up and its clue shows."],
        [row([field("neko"), ARROW, chip("ねこ")]), "Type the word", "Romaji turns into kana as you type. Tap a crossing square again to switch direction."],
        [grid(["ねこ#", "#.#", ".#."], { "0:0": "ok", "0:1": "ok" }), "Check", "Right squares turn green. Hint fills in one letter."]
      ];
    },
    arroword: function () {
      return [
        [row(['<span class="htp-clue">cat ▸</span>', grid(["ねこ"])]), "The clue is in a square", "Its arrow points to where the answer goes."],
        [grid(["ねこ"], { "0:0": "ok", "0:1": "ok" }), "Type the answer", "As in a crossword: tap a square, then type. Check marks the right ones."]
      ];
    },
    wordsearch: function () {
      return [
        [grid(["いぬき", "さねみ", "こしろ"], { "0:0": "on", "1:1": "on", "2:2": "on" }), "Find each word", "Words run in every direction, backwards and diagonally too."],
        [grid(["いぬき", "さねみ", "こしろ"], { "0:0": "ok", "0:1": "ok" }), "Drag across it", "Or tap its first and last letter. Found words stay marked."]
      ];
    },
    match: function () {
      return [
        [row([col([chip("ねこ", "on"), chip("いぬ")]), col([en("dog"), en("cat", "on")])]), "Tap a word, then its meaning", "Either side first. A right pair clears."],
        [row([chip("いぬ", "bad"), en("cat", "bad"), note("+1s", "bad")]), "Beat the clock", "A wrong pair adds a second to your time."]
      ];
    },
    listening: function () {
      return [
        [PLAY, "Tap ▶ to hear a word", "Play it again as often as you like."],
        [col([en("dog"), en("cat", "ok"), en("water")]), "Pick its meaning", "After you answer, you see how it’s written."]
      ];
    },
    pictures: function (o) {
      if (o.answer === "type") {
        return [
          [col([pic("v0042"), field("momo")]), "Type its word", "Romaji, kana or the word as written, then Enter."],
          [col([pic("v0042"), chip("もも"), field("momo", "ok")]), "See the answer", "The word, its romaji and its meaning show. After a miss, Enter goes on."]
        ];
      }
      return [
        [row([pic("v0042"), col([chip("りんご"), chip("もも", "ok")])]), "What’s this?", "Pick the word for the picture."],
        [col([chip("りんご"), row([pic("v0033", "ok"), pic("v0042")])]), "Find it", "Pick the picture for the word. ▶ plays it."]
      ];
    },
    kanatiles: function () {
      return [
        [col([en("cat"), row([chip("ね", "ok"), '<span class="htp-slot"></span>']), row([chip("ぬ"), chip("こ", "on"), chip("め")])]), "Tap the kana in order", "They fill the word left to right. Tap a placed one to take it back."],
        [row([chip("ぬ", "on"), chip("め", "on")]), "Watch for look-alikes", "A few tiles are kana that look like the right one."],
        [chip("Show answer", "", false), "Stuck?", "Show answer, and the word comes back at the end."]
      ];
    },
    oddone: function () {
      return [
        ['<span class="htp-four">' + chip("りんご") + chip("もも") + chip("バナナ") + chip("ねこ", "on") + "</span>", "Three belong together", "They come from one table, the fourth from another."],
        [row([chip("ねこ", "ok")]), "Tap the odd one", "The word that doesn’t belong."]
      ];
    },
    speedsort: function () {
      return [
        [col([chip("もも", "on"), row(['<span class="htp-bucket htp-on">Fruits</span>', '<span class="htp-bucket">Animals</span>'])]), "Sort each word", "Tap the bucket it belongs in, as fast as you can."],
        [row(['<span class="htp-bucket htp-bad">Animals</span>', note("+1s", "bad")]), "Mind the clock", "A wrong bucket adds a second."]
      ];
    },
    wordchain: function () {
      return [
        [row([chip("さくら"), ARROW, chip("ら…", "on")]), "Start where it ended", "The next word begins with the last word’s final kana."],
        [field("raigetsu"), "Type it", "Romaji or kana, one of your words. あ | ア picks hiragana or katakana. Hint shows one that would work."],
        [row([chip("きっさてん"), ARROW, chip("て…", "on")]), "Ends in ん?", "Carry on from the kana before it. ー counts the kana before it too (コーヒー → ひ)."]
      ];
    },
    sentences: function (o) {
      if (o.exercise === "particles") {
        return [
          [row([chip("すし"), '<span class="htp-circle htp-on"></span>', chip("たべます")]), "Fill each circle", "Pick its particle. They fill left to right; tap one to clear it."],
          [chip("Show answer", "", false), "Stuck?", "Show answer, and the sentence comes back at the end."]
        ];
      }
      if (o.exercise === "verbform") {
        return [
          [en("I didn’t eat."), "Read the English", "It says which form the sentence needs."],
          ['<span class="htp-four htp-four-sm">' + chip("ます") + chip("ません") + chip("ました") + chip("ませんでした", "ok") + "</span>",
            "Pick the verb’s form", "Present on top, past below, the negative on the right — always in the same places."]
        ];
      }
      if (o.exercise === "meaning") {
        return [
          [row([chip("すしをたべます"), PLAY]), "Read the Japanese", "▶ plays it."],
          [col([en("I eat sushi.", "ok"), en("I drink water.")]), "Pick what it means", "Its romaji shows once you answer."]
        ];
      }
      return [
        [en("I eat sushi."), "Read the English", "Then say it in Japanese, piece by piece."],
        [col([row([chip("わたしは"), chip("すしを"), '<span class="htp-slot"></span>']), row([chip("たべます", "on"), chip("のみます")])]), "Tap the pieces in order", "Tap a placed piece to take it back."],
        [chip("Show answer", "", false), "Stuck?", "Show answer, and the sentence comes back at the end."]
      ];
    }
  };
  var NAMES = { crossword: "Crossword", arroword: "Arroword", wordsearch: "Word search", match: "Match", listening: "Listening",
    pictures: "Pictures", kanatiles: "Kana tiles", oddone: "Odd one out", speedsort: "Speed sort", wordchain: "Word chain", sentences: "Sentences" };
  var EXERCISE_NAMES = { build: "Build", particles: "Particles", verbform: "Verb form", meaning: "Meaning" };

  function steps(mode, o) { return STEPS[mode] ? STEPS[mode](o || {}) : []; }
  function sheetHtml(mode, o) {
    o = o || {};
    var name = NAMES[mode] || "";
    if (mode === "sentences" && EXERCISE_NAMES[o.exercise]) name += " · " + EXERCISE_NAMES[o.exercise];
    if (mode === "pictures" && o.answer === "type") name += " · Type it";
    return '<div class="htp-head"><p class="htp-title" id="htpTitle">How to play</p><p class="htp-name">' + esc(name) + "</p></div>" +
      '<ol class="htp-steps">' + steps(mode, o).map(function (s) {
        return '<li class="htp-step"><span class="htp-ill" aria-hidden="true">' + s[0] + "</span>" +
          '<span class="htp-tx"><span class="htp-step-title">' + esc(s[1]) + '</span><span class="htp-step-desc">' + esc(s[2]) + "</span></span></li>";
      }).join("") + "</ol>";
  }

  // The sheet: a bottom sheet on a phone, a centred card on a wide window,
  // the page dimmed behind (the iOS sheet the confirmations use). Done, a tap
  // on the dimmed page or Escape closes it; focus goes back where it was.
  function open(mode, o) {
    if (!STEPS[mode]) return;
    var old = document.querySelector(".htp-host");
    if (old) old.remove();
    var opener = document.activeElement;
    var host = document.createElement("div");
    host.className = "ios-confirm htp-host";
    host.innerHTML = '<div class="ios-confirm-scrim"></div>' +
      '<div class="ios-confirm-sheet htp-sheet" role="dialog" aria-modal="true" aria-labelledby="htpTitle">' +
      '<div class="ios-confirm-group htp-group">' + sheetHtml(mode, o) + "</div>" +
      '<button type="button" class="ios-confirm-cancel" id="htpDone">Done</button></div>';
    document.body.appendChild(host);
    function close() {
      document.removeEventListener("keydown", onKey);
      host.remove();
      if (opener && opener.focus && document.contains(opener)) opener.focus({ preventScroll: true });
    }
    function onKey(e) { if (e.key === "Escape") close(); }
    document.addEventListener("keydown", onKey);
    host.querySelector(".ios-confirm-scrim").addEventListener("click", close);
    var done = host.querySelector("#htpDone");
    done.addEventListener("click", close);
    done.focus({ preventScroll: true });
  }

  return { open: open, steps: steps, sheetHtml: sheetHtml, NAMES: NAMES };
})();
