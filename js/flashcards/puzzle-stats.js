// Flashcards -- the Stats screen for Puzzles, Games and Quiz
// (RaumeStudy.flashcards.puzzleStats).
//
// A pushed screen, like Settings and Help: "Puzzle stats" (crossword --
// both layouts -- and word search) or "Game stats" (Match, Listening), a segmented
// control to pick the style, then iOS Settings groups off puzzle-runs.js --
// Overview, the trend over the last 30 games, personal bests per setup
// (tap one for its history), the words I miss most across every puzzle
// and game (with Practise these), and Reset. "Quiz stats" is the same
// screen for Quiz rounds, with no style to pick and By card type (quiz.js)
// after Overview. Practice only: nothing here touches FSRS.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.flashcards = window.RaumeStudy.flashcards || {};
window.RaumeStudy.flashcards.puzzleStats = (function () {
  "use strict";

  var S = window.RaumeStudy.flashcards;
  var esc = window.RaumeStudy.shared.escapeHtml;
  var MODES = {
    puzzles: [["crossword", "Crossword"], ["wordsearch", "Word search"]],
    games: [["match", "Match"], ["listening", "Listening"], ["numbers", "Numbers"], ["pictures", "Pictures"], ["kanatiles", "Kana tiles"], ["oddone", "Odd one out"], ["speedsort", "Speed sort"], ["wordchain", "Word chain"], ["sentences", "Sentences"]],
    quiz: [["quiz", "Quiz"]]
  };
  // A game that's gone from Games (Odd one out, Pictures with the
  // drawings, Kana tiles, Speed sort; all 2026-12) keeps its stats: it
  // stays in the menu while it has games logged, with nothing to play.
  var RETIRED = { oddone: true, pictures: true, kanatiles: true, speedsort: true };
  function modesOf(kind) {
    return MODES[kind].filter(function (m) { return !RETIRED[m[0]] || runs().live(m[0]).length; });
  }
  var SCRIPTS = { romaji: "Romaji", native: "Japanese", hiragana: "Hiragana", katakana: "Katakana", kana: "Kana", typed: "Typed",
    both: "Polite and casual", polite: "Polite", casual: "Casual" };
  var PRACTISE_WORDS = 20;
  var TITLE_CHEVRON = window.RaumeStudy.shared.chevron("down", "fc-xw-title-chev");
  var CHEVRON = window.RaumeStudy.shared.chevron("down", "fc-st-chev");
  var view = { kind: "games", mode: "match", open: null };

  function runs() { return S.puzzleRuns; }
  function modeName(mode) {
    var hit = MODES.puzzles.concat(MODES.games, MODES.quiz).filter(function (m) { return m[0] === mode; })[0];
    return hit ? hit[1] : mode;
  }
  function title() { return view.kind === "games" ? "Game stats" : view.kind === "quiz" ? "Quiz stats" : "Puzzle stats"; }
  function isQuiz() { return view.kind === "quiz"; }
  // What one of them is called: a game, a puzzle or a round.
  function unit(n) { return (isQuiz() ? "round" : view.kind === "games" ? "game" : "puzzle") + (n === 1 ? "" : "s"); }

  // Opens on a style: the one asked for, else the one I played last.
  function open(kind, mode) {
    view.kind = kind;
    mode = runs().styleOf(mode);
    var modes = modesOf(kind).map(function (m) { return m[0]; });
    if (modes.indexOf(mode) === -1) {
      var last = runs().live().filter(function (r) { return modes.indexOf(runs().styleOf(r.mode)) !== -1; }).pop();
      mode = last ? runs().styleOf(last.mode) : modes[0];
    }
    view.mode = mode;
    view.open = null;
    S.setActiveTab("stats");
    S.render(); // a push: lands at the top (bootstrap.js render)
  }

  // --- formatting ---
  function clock(ms) {
    var tenths = Math.floor(ms / 100), s = Math.floor(tenths / 10);
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0") + "." + (tenths % 10);
  }
  function duration(ms) {
    var m = Math.round(ms / 60000);
    if (m < 1) return Math.round(ms / 1000) + "s";
    return m >= 60 ? Math.floor(m / 60) + "h " + (m % 60) + "m" : m + "m";
  }
  function days(n) { return n + (n === 1 ? " day" : " days"); }
  function pct(x) { return Math.round(x * 100) + "%"; }
  // One game's headline: its time, or for Listening its score.
  function scored(mode) { return S.puzzleRuns.isScored(mode); }
  function runValue(r) { return scored(r.mode) ? (r.right || 0) + " / " + r.n : clock(r.ms); }
  function measureText(mode, v) {
    if (scored(mode)) return pct(v);
    return v.toFixed(1) + "s / " + (mode === "match" ? "pair" : "word");
  }
  function dateText(at) { return window.RaumeStudy.shared.dateText(new Date(at), { month: "short", day: "numeric" }); }
  // "flashcards|romaji|15" -> { title: "Flashcards", detail: "Romaji ·
  // 15 words" } -- a list row's title and its grey second line.
  function tableTitles(ids) {
    return (window.RaumeStudy.data.vocabularyTables || [])
      .filter(function (t) { return ids.indexOf(String(t.id)) !== -1; }).map(function (t) { return t.title; });
  }
  // A Quiz round's "tables:3,7|7:1.2.3|jp-en,en-ro" (crosswords.js
  // quizSetupKey) -> "My class · lessons 1–3" over "2 card types", as Words
  // from names the pick.
  function quizSetupParts(key) {
    var parts = String(key).split("|"), src = parts[0], dirs = (parts[2] || "").split(",").filter(Boolean).length, name;
    if (src.indexOf("tables:") === 0) {
      var ids = src.slice(7).split(","), titles = tableTitles(ids);
      var ls = (parts[1] || "").split(";").filter(Boolean).map(function (x) { return x.split(":"); });
      name = titles.length === 1 && ls.length === 1 ? titles[0] + " · " + S.crosswords.lessonsText(ls[0][1].split("."))
        : titles.length && titles.length <= 2 ? titles.join(", ") : ids.length + " tables";
    } else name = src === "tricky" ? "Tricky words" : "Flashcards";
    return { title: name, detail: dirs + (dirs === 1 ? " card type" : " card types") };
  }
  function setupParts(key) {
    if (isQuiz()) return quizSetupParts(key);
    var parts = String(key).split("|"), src = parts[0];
    if (src === "numbers") return { title: S.crosswords.numberSetName(parts[1]), detail: parts[2] + " numbers" };
    // Sentences: the exercise leads ("Particles", or Build for the keys from
    // before there was a choice).
    var name = src === "flashcards" ? "Flashcards" : src === "tricky" ? "Tricky words"
      : src === "sentences" ? (parts[3] === "particles" ? "Particles" : parts[3] === "verbform" ? "Verb form" : parts[3] === "meaning" ? "Meaning" : "Build") : "";
    if (!name && src.indexOf("tables:") === 0) {
      var ids = src.slice(7).split(","), titles = tableTitles(ids);
      name = titles.length && titles.length <= 2 ? titles.join(", ") : ids.length + " tables";
    }
    return { title: name || src, detail: (parts[3] === "arrows" ? "Arrows · " : "") + (SCRIPTS[parts[1]] || parts[1]) + " · " + parts[2] + (src === "sentences" ? " sentences" : " words") };
  }

  // --- pieces ---
  function row(label, value, extraCls) {
    return '<div class="set-row' + (extraCls ? " " + extraCls : "") + '"><span class="set-label">' + esc(label) + "</span>" +
      '<span class="set-value">' + esc(value) + "</span></div>";
  }
  function group(head, body, cls) {
    return '<h3 class="help-head">' + esc(head) + '</h3><div class="help-card set-card' + (cls ? " " + cls : "") + '">' + body + "</div>";
  }
  // The headline first, as Fitness and Game Center do: the style's own
  // measure, games played and the day streak as three big figures; the
  // rest as ordinary rows under them.
  function heroHtml(st) {
    var mode = st.mode;
    var lead = scored(mode) ? [pct(st.right / (st.words || 1)), "accuracy"]
      : [st.best.toFixed(1) + "s", mode === "match" ? "best per pair" : "best per word"];
    function cell(v, l) { return '<div class="fc-st-fig"><span class="fc-st-fig-val">' + esc(v) + '</span><span class="fc-st-fig-lbl">' + esc(l) + "</span></div>"; }
    // Quiz: first tries right, rounds, the day streak -- the games' shape.
    if (isQuiz()) lead = [pct(st.right / (st.words || 1)), "accuracy"];
    return '<div class="help-card fc-st-hero">' + cell(lead[0], lead[1]) +
      cell(String(st.played), isQuiz() ? unit(st.played) : runs().isGameMode(mode) ? "played" : "solved") +
      cell(String(st.streak.current), st.streak.current === 1 ? "day streak" : "days streak") + "</div>";
  }
  function overviewHtml(st) {
    if (isQuiz()) {
      return group("Overview", row("Questions answered", String(st.words)) + row("Time spent", duration(st.totalMs)) +
        row("Words asked", String(S.quiz.wordsAsked())) + row("Longest streak", days(st.streak.longest))) +
        group("By card type", S.quiz.statsByType());
    }
    var mode = st.mode, rows = row("Time played", duration(st.totalMs)) +
      row("Longest streak", days(st.streak.longest));
    if (mode === "match") {
      rows += (st.bestRound ? row("Fastest round", clock(st.bestRound.ms) + " · " + st.bestRound.pairs + " pairs") : "") +
        row("Pairs matched", String(st.words)) + row("Misses per game", (st.misses / st.played).toFixed(1));
    }
    else if (mode === "listening") rows += row("Words heard", String(st.words));
    else if (mode === "numbers") rows += row("Numbers heard", String(st.words));
    else if (mode === "pictures") rows += row("Pictures named", String(st.words));
    else if (mode === "kanatiles") rows += row("Words spelled", String(st.words));
    else if (mode === "sentences") rows += row("Sentences played", String(st.words));
    else if (mode === "oddone") rows += row("Sets played", String(st.words));
    else if (mode === "speedsort") rows += row("Words sorted", String(st.words));
    else if (mode === "wordchain") rows += row("Links made", String(st.words)) + (st.help ? row("Hints used", String(st.help)) : "");
    else rows += row("Words", String(st.words)) + row("Hints used", String(st.help));
    return group("Overview", rows);
  }
  // The last 30 games as one line in the accent tone, oldest to newest.
  // Better is always up: less time per pair / word, or more of them right.
  function trendHtml(st) {
    var pts = st.trend, mode = st.mode;
    if (pts.length < 2) return group("Last 30 " + unit(2), '<p class="fc-st-note">' + (isQuiz() ? "One more round to see a trend." : "Play one more to see a trend.") + "</p>");
    var vals = pts.map(function (p) { return p.value; });
    var hi = Math.max.apply(null, vals), lo = Math.min.apply(null, vals), span = hi - lo || 1;
    var W = 300, H = 88, pad = 8, step = (W - pad * 2) / (pts.length - 1);
    var up = scored(mode);
    var xy = pts.map(function (p, i) {
      var t = (p.value - lo) / span;
      return [Math.round((pad + i * step) * 10) / 10, Math.round((pad + (up ? 1 - t : t) * (H - pad * 2)) * 10) / 10];
    });
    var bestV = up ? hi : lo;
    var dots = xy.map(function (q, i) {
      return '<circle class="fc-st-hit" data-i="' + i + '" cx="' + q[0] + '" cy="' + q[1] + '" r="9"><title>' + esc(dateText(pts[i].at) + " · " + measureText(mode, pts[i].value)) + "</title></circle>";
    }).join("");
    var end = xy[xy.length - 1];
    var svg = '<svg class="fc-st-chart" viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" role="img" aria-label="' +
      esc((up ? "Accuracy" : mode === "match" ? "Seconds per pair" : "Seconds per word") + " over my last " + pts.length + " " + unit(pts.length)) + '">' +
      '<line class="fc-st-base" x1="0" y1="' + (H - 0.5) + '" x2="' + W + '" y2="' + (H - 0.5) + '"/>' +
      '<polyline points="' + xy.map(function (q) { return q.join(","); }).join(" ") + '"/>' +
      // The newest game's dot: a zero-length round-capped line, so it
      // stays round however the chart stretches to its card's width.
      '<line class="fc-st-end-ring" x1="' + end[0] + '" y1="' + end[1] + '" x2="' + end[0] + '" y2="' + end[1] + '"/>' +
      '<line class="fc-st-end" x1="' + end[0] + '" y1="' + end[1] + '" x2="' + end[0] + '" y2="' + end[1] + '"/>' + dots + "</svg>";
    var change = st.change === null ? "" : '<p class="fc-st-change">' + (up
      ? Math.round(st.change * 100) + " points more accurate than my first 10 " + unit(10)
      : Math.round(st.change * 100) + "% faster than my first 10 " + unit(10)) + "</p>";
    return group("Last " + pts.length + " " + unit(pts.length),
      '<div class="fc-st-trend">' + svg +
      // Tap a point (there's no hover on a phone) and its date and value
      // replace the best here, as Health shows a selected bar.
      '<div class="fc-st-scale"><span class="fc-st-readout" id="fcStReadout" aria-live="polite">Best ' + esc(measureText(mode, bestV)) + "</span><span>" +
      (up ? "Higher is better" : "Higher is faster") + "</span></div>" + change + "</div>");
  }
  function bestsHtml(st) {
    if (!st.bests.length) return "";
    return group(isQuiz() ? "Best rounds" : "Personal bests", st.bests.map(function (b, i) {
      var isOpen = view.open === b.setup;
      var hist = isOpen ? '<ul class="fc-st-history" id="fcStHist' + i + '">' + b.runs.slice(0, 10).map(function (r) {
        return '<li><span>' + esc(dateText(r.at)) + (r.ended ? " · ended early" : "") + "</span><span>" + esc(runValue(r)) + "</span></li>";
      }).join("") + "</ul>" : "";
      return '<button type="button" class="set-row fc-st-best" data-setup="' + esc(b.setup) + '" aria-expanded="' + isOpen + '"' +
        (isOpen ? ' aria-controls="fcStHist' + i + '"' : "") + '>' +
        // iOS subtitle cell: the source as a one-line title, the script,
        // word count and games on the grey line under it.
        '<span class="set-label"><span class="fc-st-best-title">' + esc(setupParts(b.setup).title) + "</span>" +
        '<span class="fc-st-count">' + esc(setupParts(b.setup).detail) + " · " + b.runs.length + " " + unit(b.runs.length) + "</span></span>" +
        '<span class="set-value">' + esc(runValue(b.best)) + CHEVRON + "</span></button>" + hist;
    }).join(""), "fc-st-bests");
  }
  // Practise these plays what the style can: sentences in Sentences, words
  // everywhere else (a sentence is no word to spell or match).
  function isSentence(id) {
    var row = window.RaumeStudy.vocab.rawRow && window.RaumeStudy.vocab.rawRow(id);
    return !!(row && row.tiles);
  }
  function practiseIds() {
    var index = S.vocabIndex.getVocabIndex(), want = view.mode === "sentences";
    if (isQuiz()) return runs().trickyWords(Infinity, 1, "quiz").filter(function (t) { return index[t.id]; }).slice(0, PRACTISE_WORDS).map(function (t) { return t.id; });
    return runs().trickyWords(Infinity, 1).filter(function (t) { return index[t.id] && isSentence(t.id) === want; })
      .slice(0, PRACTISE_WORDS).map(function (t) { return t.id; });
  }
  function trickyHtml() {
    var index = S.vocabIndex.getVocabIndex();
    var list = runs().trickyWords(12, 2, isQuiz() ? "quiz" : null).filter(function (t) { return index[t.id]; });
    var practise = practiseIds();
    if (!list.length) {
      return group("Tricky words", '<p class="fc-st-note">' + (isQuiz() ? "Words I miss in two or more rounds collect here."
        : "Words I miss in two or more games collect here — across every puzzle and game.") + "</p>");
    }
    var rows = list.map(function (t) {
      return '<div class="set-row fc-word-line">' + S.vocabIndex.wordLineHtml(index[t.id], t.count) + "</div>";
    }).join("");
    // The action is the card's last row, tint text -- iOS Settings' way.
    return group("Tricky words", rows +
      (isQuiz() ? '<button type="button" class="set-row set-action" id="fcStPractise">Quiz these</button>' : "") +
      (!isQuiz() && practise.length >= 6 && view.mode !== "numbers" && !RETIRED[view.mode]
        ? '<button type="button" class="set-row set-action" id="fcStPractise">Practise these in ' + esc(modeName(view.mode)) + "</button>"
        : ""));
  }

  function render(panel) {
    if (!panel) return;
    var st = runs().styleStats(view.mode, new Date());
    // Each style's own hue (its setup row's tile), as Fitness gives each
    // ring one: its headline figures and its trend line wear it.
    panel.dataset.tile = S.crosswords.modeHue(view.mode);
    panel.innerHTML =
      // Which style: a title menu, as the game screens have it -- five game
      // names were past what a phone's segmented control can hold. Quiz
      // has the one.
      (isQuiz() ? "" : '<label class="fc-xw-title fc-st-modes"><span class="fc-xw-title-text">' + esc(modeName(view.mode)) + "</span>" + TITLE_CHEVRON +
      '<select class="fc-xw-pick-select" id="fcStMode" aria-label="' + (view.kind === "games" ? "Game" : "Puzzle") + '">' +
      modesOf(view.kind).map(function (m) {
        return '<option value="' + m[0] + '"' + (m[0] === view.mode ? " selected" : "") + ">" + esc(m[1]) + "</option>";
      }).join("") + "</select></label>") +
      (st.played
        ? heroHtml(st) + overviewHtml(st) + trendHtml(st) + bestsHtml(st)
        : '<div class="help-card set-card"><p class="fc-st-note">No ' + esc(modeName(view.mode)) + (isQuiz() ? " rounds" : view.kind === "games" ? " games" : " puzzles solved") + " yet.</p></div>") +
      trickyHtml() +
      // Nothing played, nothing to reset.
      (st.played
        ? '<div class="help-card set-card fc-st-reset-card"><button type="button" class="set-row set-action fc-st-reset" id="fcStReset">Reset ' +
          esc(modeName(view.mode)) + " stats</button></div>"
        : "");

    var pickMode = document.getElementById("fcStMode");
    if (pickMode) pickMode.addEventListener("change", function () {
      view.mode = this.value; view.open = null; render(panel);
    });
    panel.querySelectorAll(".fc-st-best").forEach(function (b) {
      b.addEventListener("click", function () { view.open = view.open === b.dataset.setup ? null : b.dataset.setup; render(panel); });
    });
    var readout = document.getElementById("fcStReadout");
    panel.querySelectorAll(".fc-st-hit").forEach(function (c) {
      c.addEventListener("click", function () { readout.textContent = c.querySelector("title").textContent; });
    });
    var practise = document.getElementById("fcStPractise");
    if (practise) practise.addEventListener("click", function () {
      var ids = practiseIds();
      if (isQuiz()) { S.crosswords.quizWords(ids); return; }
      S.crosswords.playWords(view.kind, view.mode, ids);
      S.setActiveTab(view.kind === "games" ? "games" : "crosswords");
      S.render({ top: true });
    });
    var reset = document.getElementById("fcStReset");
    if (reset) reset.addEventListener("click", function () {
      var name = modeName(view.mode), mode = view.mode;
      window.RaumeStudy.shared.confirmSheet({
        message: isQuiz() ? "Every Quiz round so far is cleared from my stats, bests and Earlier answers, on every device. This can’t be undone."
          : "Every " + name + " game so far is cleared from my stats and bests, on every device. This can’t be undone.",
        confirm: "Reset Stats",
        onConfirm: function () {
          runs().reset(mode);
          // A retired game with nothing left leaves the menu: on to the first.
          if (RETIRED[mode]) { view.mode = modesOf(view.kind)[0][0]; view.open = null; }
          render(panel);
        }
      });
    });
  }

  return { open: open, render: render, title: title, view: view };
})();
