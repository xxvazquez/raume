// Flashcards -- a sentence built from its pieces (RaumeStudy.flashcards.sentenceCard).
//
// The pieces a Sentences row is cut into (its `tiles`), the orders a native
// speaker would accept, and a verb's other forms: shared by the Sentences
// game's Build and Verb form (crosswords.js) and the English -> sentence
// review card (en-sb, dashboard.js). On the card the bank also holds a few
// wrong pieces of the same kind -- another particle, another form of the
// verb -- so the line has to be chosen as well as ordered; nothing marks a
// piece before Check. See the load-order comment in index.html.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.flashcards = window.RaumeStudy.flashcards || {};
window.RaumeStudy.flashcards.sentenceCard = (function () {
  "use strict";

  var fc = window.RaumeStudy.flashcards;
  var esc = window.RaumeStudy.shared.escapeHtml;
  function V() { return window.RaumeStudy.vocab; }
  function rubyHtml(segs) {
    var v = V();
    return v.jpGroupedHtml ? v.jpGroupedHtml(segs, { plain: true, endRoom: 0 }) : v.jpSegmentsHtml(segs);
  }
  function segText(s) { return s.kanji || s.text || s.p || ""; }
  function segReading(segs) { return segs.map(function (s) { return s.reading || s.text || s.p || s.kanji || ""; }).join(""); }
  var shuffle = window.RaumeStudy.shared.shuffle;

  // A tile's own segments: the row's jp cut where its tiles are (no kanji
  // run ever straddles a cut), so each piece keeps its reading and particle.
  function tileSegments(row) {
    var out = [], segs = row.jp.slice(), cur = [];
    row.tiles.forEach(function (tile) {
      var need = tile.length;
      cur = [];
      while (need > 0 && segs.length) {
        var s = segs[0], text = segText(s);
        if (text.length <= need) { cur.push(s); segs.shift(); need -= text.length; }
        else if (s.kanji) return; // a reading can't be split -- unreachable for valid data
        else {
          var head = {}; head[s.p ? "p" : "text"] = text.slice(0, need);
          var tail = {}; tail[s.p ? "p" : "text"] = text.slice(need);
          cur.push(head); segs[0] = tail; need = 0;
        }
      }
      out.push(cur);
    });
    return out.length === row.tiles.length ? out : null;
  }
  // The right answers: the sentence as written, and each other order of
  // its pieces a native speaker would say too (the row's `orders`, checked
  // by hand -- 日本語を 毎日 一時間 as well as 毎日 一時間 日本語を).
  function orders(row) {
    return [row.tiles.map(function (t, i) { return i; })].concat(row.orders || []);
  }
  function answers(row) {
    return orders(row).map(function (o) { return o.map(function (i) { return row.tiles[i]; }).join(""); });
  }

  // The sentence's verb tiles as one run of segments, its closing
  // punctuation split off (it stays in the sentence, after the blank).
  var CLOSING_PUNCT = /[。、！？!?…]+$/;
  function verbSegments(s) {
    var mv = s.mainVerb, segs = [].concat.apply([], s.segs.slice(mv.tile, mv.tile + (mv.span || 1)));
    var last = segs[segs.length - 1], punct = "";
    if (last && last.text && CLOSING_PUNCT.test(last.text)) {
      punct = last.text.match(CLOSING_PUNCT)[0];
      var rest = last.text.slice(0, -punct.length);
      segs = segs.slice(0, -1).concat(rest ? [{ text: rest }] : []);
    }
    return { segs: segs, punct: punct };
  }
  // The four forms in the sentence's set, each written the way the sentence
  // writes its verb: its kanji where it has them (来 taking こ in 来ない), the
  // rest in kana. null when the sentence's form is in none of the sets.
  // `s`: { mainVerb, segs } -- segs a tile's segments each (tileSegments).
  function verbGrid(s) {
    var verb = V().rawRow(s.mainVerb.id), entry = fc.vocabIndex.getVocabIndex()[s.mainVerb.id];
    if (!verb || !entry || !entry.plainForms) return null;
    var stem = segReading(verb.forms[1].jp).replace(/ます$/, ""), dict = segReading(verb.forms[0].jp);
    var plain = entry.plainForms.map(function (f) { return f.reading; });
    var sets = [
      [stem + "ます", stem + "ません", stem + "ました", stem + "ませんでした"],
      [dict, plain[0], plain[1], plain[2]],
      [stem + "たい", stem + "たくない", stem + "たかった", stem + "たくなかった"]
    ];
    var own = verbSegments(s), said = segReading(own.segs);
    var set = sets.filter(function (x) { return x.indexOf(said) !== -1; })[0];
    if (!set) return null;
    var lastKanji = -1;
    own.segs.forEach(function (g, i) { if (g.kanji) lastKanji = i; });
    var lead = own.segs.slice(0, lastKanji + 1), leadReading = segReading(lead);
    function written(reading) {
      if (!lead.length) return [{ text: reading }];
      if (reading.indexOf(leadReading) === 0) return lead.concat(reading.length > leadReading.length ? [{ text: reading.slice(leadReading.length) }] : []);
      // One kanji whose own reading moves with the form: 来(き)ます, 来(こ)ない.
      if (lead.length === 1 && lead[0].reading.length === 1) return [{ kanji: lead[0].kanji, reading: reading.charAt(0) }, { text: reading.slice(1) }];
      return [{ text: reading }];
    }
    var choices = set.map(written);
    var stemLen = V().formStemLength(choices.map(function (c) { return c.map(segText).join(""); }));
    return { choices: choices, answer: set.indexOf(said), punct: own.punct, stem: stemLen };
  }

  // The wrong pieces: the verb in its opposite form (ます / ません, ました /
  // ませんでした -- the English already says which), and particles swapped
  // for one a beginner mixes up with them where the other is plainly wrong
  // (を for に, で for に…). Never は / が or に / へ, where
  // both can be natural, nor any `alt` the sentence takes (a spare に beside
  // 東京へ would build a right answer and mark it wrong); never a piece it
  // already has.
  var SWAP = { "を": "に", "に": "で", "で": "に", "へ": "で", "が": "に", "から": "まで", "まで": "から", "より": "から" };
  var DECOYS = 3;
  function decoys(row, segs) {
    var have = {}, out = [];
    row.tiles.forEach(function (t) { have[t] = true; });
    var alts = {};
    row.jp.forEach(function (s) { if (s.alt) alts[s.alt] = true; });
    function add(list) {
      var text = list.map(segText).join("");
      if (have[text]) return;
      have[text] = true;
      out.push(list);
    }
    var mv = row.mainVerb;
    if (mv && !(mv.span > 1)) {
      var grid = null;
      try { grid = verbGrid({ mainVerb: mv, segs: segs }); } catch (e) { grid = null; }
      if (grid) add(grid.choices[grid.answer ^ 1].concat(grid.punct ? [{ text: grid.punct }] : []));
    }
    shuffle(segs.map(function (s, i) { return i; })).forEach(function (i) {
      var s = segs[i], head = s[0];
      if (out.length >= DECOYS || !head || !head.p || !SWAP[head.p] || alts[SWAP[head.p]]) return;
      // Only a piece that is the particle alone (and its punctuation).
      if (s.slice(1).some(function (g) { return !g.text || /[^\s。、！？!?…]/.test(g.text); })) return;
      add([{ p: SWAP[head.p] }].concat(s.slice(1)));
    });
    return out;
  }

  // A piece that is only a particle (with its punctuation: か。).
  function isParticle(segs) {
    return !!segs.length && !!segs[0].p && segs.slice(1).every(function (g) { return !!g.text && !/[^\s。、！？!?…]/.test(g.text); });
  }
  // The bank: its words on one row, its particles on a row under them, so
  // the small pieces never get lost among the long ones. `order` the dealt
  // piece indexes, `html(i)` one piece.
  function bankHtml(pieces, order, html) {
    var words = order.filter(function (i) { return !isParticle(pieces[i]); }), parts = order.filter(function (i) { return isParticle(pieces[i]); });
    var row = function (list) { return list.length ? '<div class="fc-sb-bank-row">' + list.map(html).join("") + "</div>" : ""; };
    return '<div class="fc-sb-bank">' + row(words) + row(parts) + "</div>";
  }
  function tileHtml(segs, i, cls) {
    return '<button type="button" class="fc-sb-tile' + (cls || "") + '" data-t="' + i + '" lang="ja">' +
      '<span class="jpword">' + rubyHtml(segs) + "</span></button>";
  }
  // The line keeps the whole sentence's height from the start: an unseen
  // copy of it, in the right order, shares the line's grid cell, so the
  // bank never drops under my finger when what I build wraps. A wrong
  // order can wrap onto more lines than the right one, so the most lines
  // any order of these pieces can take is worked out once and held too.
  // `keep`: the line takes at most that many of the ghost's pieces (the
  // card's spare ones among them); the widest that many wrap the most, so
  // only they are kept and the rest leave the ghost before it's measured.
  function reserveLines(ghost, keep) {
    var tiles = [].slice.call(ghost.children);
    if (keep && tiles.length > keep) {
      var narrow = tiles.slice().sort(function (a, b) { return a.getBoundingClientRect().width - b.getBoundingClientRect().width; });
      narrow.slice(0, tiles.length - keep).forEach(function (t) { t.remove(); });
      tiles = [].slice.call(ghost.children);
    }
    var room = ghost.clientWidth, gap = parseFloat(getComputedStyle(ghost).columnGap) || 0;
    if (!room || !tiles.length) return;
    var widths = tiles.map(function (t) { return t.getBoundingClientRect().width; }), full = (1 << widths.length) - 1, memo = {};
    function next(x, w) { return x && x + gap + w > room ? -w : x ? x + gap + w : w; }
    // The lines after these: `x` is how far the current line has run.
    function most(mask, x) {
      if (mask === full) return 0;
      var key = mask + ":" + x;
      if (key in memo) return memo[key];
      var best = 0;
      for (var i = 0; i < widths.length; i++) {
        if (mask & (1 << i)) continue;
        var nx = next(x, widths[i]), r = (nx < 0 ? 1 : 0) + most(mask | (1 << i), Math.abs(nx));
        if (r > best) best = r;
      }
      return (memo[key] = best);
    }
    var asWritten = 1, x = 0;
    widths.forEach(function (w) { x = next(x, w); if (x < 0) { asWritten++; x = -x; } });
    var tall = tiles.reduce(function (a, b) { return b.offsetHeight > a.offsetHeight ? b : a; });
    for (var extra = 1 + most(0, 0) - asWritten; extra > 0; extra--) {
      var pad = tall.cloneNode(true);
      pad.classList.add("fc-sb-ghost-pad");
      ghost.appendChild(pad);
    }
  }

  var MARK_RIGHT = '<svg class="fc-fb-mark" viewBox="0 0 18 18" aria-hidden="true"><path pathLength="100" d="M4 9.5l3.2 3L14 5.5"/></svg>';
  var MARK_WRONG = '<svg class="fc-fb-mark" viewBox="0 0 18 18" aria-hidden="true"><path pathLength="100" d="M5.5 5.5l7 7M12.5 5.5l-7 7"/></svg>';
  var EMPTY = '<span class="fc-sb-line-empty">Tap the pieces in order</span>';

  // The review card's board. `st` lives for one card (its key), so the card
  // redrawing itself (dashboard.js syncReviewCard) keeps what I placed.
  // `pieces`: every piece's segments, the sentence's own first, then the
  // decoys; `bank` their dealt order; `placed` the pieces on the line.
  var st = null;
  function mount(host, key, row, onDone) {
    if (!st || st.key !== key) {
      var segs = tileSegments(row);
      if (!segs) return false;
      var pieces = segs.concat(decoys(row, segs)), right = answers(row);
      var own = row.tiles.map(function (t, i) { return i; }), bank = own;
      // Never dealt with the sentence's own pieces already in a right order.
      for (var tries = 0; tries < 8; tries++) {
        bank = shuffle(pieces.map(function (p, i) { return i; }));
        var seen = bank.filter(function (i) { return i < row.tiles.length; }).map(function (i) { return row.tiles[i]; }).join("");
        if (right.indexOf(seen) === -1) break;
      }
      st = { key: key, row: row, segs: segs, pieces: pieces, bank: bank, placed: [], answers: right, done: false, drawn: false };
    }
    st.onDone = onDone;
    if (st.host !== host || !host.firstChild) { st.host = host; st.drawn = false; }
    if (!st.drawn) draw();
    return true;
  }
  function textOf(i) { return st.pieces[i].map(segText).join(""); }
  function draw() {
    var h = st.host;
    h.innerHTML =
      '<div class="fc-sb-line" aria-label="My sentence"><div class="fc-sb-ghost" aria-hidden="true">' +
      st.pieces.map(function (s) { return '<span class="fc-sb-tile fc-sb-ghost-tile" lang="ja"><span class="jpword">' + rubyHtml(s) + "</span></span>"; }).join("") +
      '</div><div class="fc-sb-row"></div></div>' +
      bankHtml(st.pieces, st.bank, function (i) { return tileHtml(st.pieces[i], i); }) +
      '<div class="kw-actions fc-sc-actions"><button type="button" class="fc-btn fc-sc-reveal">Show answer</button>' +
      '<button type="button" class="fc-btn fc-btn-primary fc-btn-block fc-sc-check">Check</button></div>';
    st.drawn = true;
    h.onclick = onTap;
    reserveLines(h.querySelector(".fc-sb-ghost"), st.segs.length);
    drawLine();
    if (st.done) lock(st.marks);
  }
  function drawLine() {
    var row = st.host.querySelector(".fc-sb-row");
    row.innerHTML = st.placed.length
      ? st.placed.map(function (t, at) { return tileHtml(st.pieces[t], t, " fc-sb-placed").replace('data-t="', 'data-at="' + at + '" data-t="'); }).join("")
      : EMPTY;
    // A right line has exactly the sentence's own number of pieces: once
    // the line holds that many, the rest wait until I take one back.
    var full = st.placed.length >= st.segs.length;
    st.host.querySelectorAll(".fc-sb-bank .fc-sb-tile").forEach(function (tile) {
      tile.disabled = full || st.placed.indexOf(+tile.dataset.t) !== -1;
    });
    var check = st.host.querySelector(".fc-sc-check");
    if (check) check.disabled = !st.placed.length;
  }
  function onTap(e) {
    if (!st || st.done) return;
    if (e.target.closest(".fc-sc-reveal")) { giveUp(); return; }
    if (e.target.closest(".fc-sc-check")) { submit(); return; }
    var back = e.target.closest(".fc-sb-placed"), tile = !back && e.target.closest(".fc-sb-bank .fc-sb-tile");
    if (back) st.placed.splice(+back.dataset.at, 1);
    else if (tile && !tile.disabled) st.placed.push(+tile.dataset.t);
    else return;
    drawLine();
    // Return checks: a piece left focused would take the key instead.
    if (document.activeElement && st.host.contains(document.activeElement)) document.activeElement.blur();
  }
  // The right order closest to what I placed (the most pieces already
  // where it has them): the one each piece is marked against.
  function nearestOrder() {
    var best = null, bestHits = -1;
    orders(st.row).forEach(function (o) {
      var hits = st.placed.filter(function (t, k) { return k < o.length && textOf(t) === st.row.tiles[o[k]]; }).length;
      if (hits > bestHits) { best = o; bestHits = hits; }
    });
    return best;
  }
  // Each placed piece takes a ✓ where it stands right and a ✕ where it
  // doesn't, as a teacher marks a line; the bank and its buttons step out,
  // and the answer below shows the sentence as written.
  function lock(marks) {
    st.host.querySelectorAll(".fc-sb-row .fc-sb-placed").forEach(function (n, k) {
      var ok = marks[k];
      n.disabled = true;
      n.classList.add(ok ? "fc-sb-ok" : "fc-sb-off");
      if (!n.querySelector(".fc-fb-mark")) n.insertAdjacentHTML("beforeend", ok ? MARK_RIGHT : MARK_WRONG);
    });
    var empty = st.host.querySelector(".fc-sb-line-empty");
    if (empty) empty.closest(".fc-sb-line").hidden = true;
    st.host.querySelector(".fc-sb-bank").hidden = true;
    st.host.querySelector(".fc-sc-actions").hidden = true;
  }
  function finish(result) {
    st.done = true;
    var o = nearestOrder();
    st.marks = st.placed.map(function (t, k) { return result.right || (k < o.length && textOf(t) === st.row.tiles[o[k]]); });
    lock(st.marks);
    if (st.onDone) st.onDone(result);
  }
  // Check (or Return): right when the line reads as the sentence or one of
  // its other natural orders.
  function submit() {
    if (!st || st.done || !st.placed.length) return;
    var built = st.placed.map(textOf).join("");
    var right = st.answers.indexOf(built) !== -1;
    finish({ right: right, reordered: right && built !== st.answers[0], revealed: false });
  }
  // Show answer, or the timer running out.
  function giveUp() {
    if (!st || st.done) return;
    finish({ right: false, reordered: false, revealed: true });
  }
  function reset() { st = null; }

  return {
    tileSegments: tileSegments, orders: orders, answers: answers, verbSegments: verbSegments, verbGrid: verbGrid,
    segReading: segReading, decoys: decoys, reserveLines: reserveLines, bankHtml: bankHtml,
    mount: mount, submit: submit, giveUp: giveUp, reset: reset
  };
})();
