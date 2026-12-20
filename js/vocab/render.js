// Vocabulary page -- rendering half of RaumeStudy.vocab.
//
// Builds every vocabulary table (grouped section -> category -> table) and the
// top navigation from RaumeStudy.data, and owns per-table sorting.
// Runs its render synchronously at load (same lifecycle as the old
// js/app.js); a table's rows wait until it first opens (ensureRows). The interaction
// half -- navigation, search, event wiring -- lives in js/vocab/interactions.js
// and augments the same RaumeStudy.vocab object. See the load-order comment in
// index.html.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.vocab = window.RaumeStudy.vocab || {};

/* Per-table sorting: numbers, weekdays, and months sort naturally; everything else falls back to locale order. */
(function(){
  var vocab = window.RaumeStudy.vocab;
  const DAYS = {
    monday:0,tuesday:1,wednesday:2,thursday:3,friday:4,saturday:5,sunday:6,
    mon:0,tue:1,wed:2,thu:3,fri:4,sat:5,sun:6,
    '月曜日':0,'火曜日':1,'水曜日':2,'木曜日':3,'金曜日':4,'土曜日':5,'日曜日':6
  };
  const MONTHS = {
    january:0,february:1,march:2,april:3,may:4,june:5,july:6,august:7,september:8,october:9,november:10,december:11,
    jan:0,feb:1,mar:2,apr:3,jun:5,jul:6,aug:7,sep:8,oct:9,nov:10,dec:11,
    '一月':0,'二月':1,'三月':2,'四月':3,'五月':4,'六月':5,'七月':6,'八月':7,'九月':8,'十月':9,'十一月':10,'十二月':11
  };
  function val(cell){
    // Prefer the cell's own .meaning-text span so a sort key never picks up
    // an adjacent icon's label or the adj pill.
    var t = cell && cell.querySelector('.meaning-text');
    var note = t && t.querySelector('.meaning-note');
    var text = ((t || cell)?.textContent || '');
    return (note ? text.slice(0, text.length - note.textContent.length) : text).trim();
  }
  function key(v){
    v=v.toLowerCase().replace(/\s+/g,' ').trim();
    // Leading number, allowing thousands separators ("1,000", "300,000") so
    // the Numbers table sorts 0 → 1,000,000 rather than lexically by first digit.
    const n=v.match(/^[\d,]*\d(?:\.\d+)?/);
    if(n) return [0,Number(n[0].replace(/,/g,''))];
    if(v in DAYS) return [1,DAYS[v]];
    if(v in MONTHS) return [2,MONTHS[v]];
    return [3,v];
  }
  // One collator for every comparison: localeCompare with options builds a
  // new one per call, which made sorting every table at launch slow.
  const COLLATOR=new Intl.Collator(window.RaumeStudy.shared.LOCALE,{numeric:true,sensitivity:'base'});
  function cmp(a,b,dir){
    const x=key(a),y=key(b);
    let c;
    if(x[0]!==y[0]) c=x[0]-y[0];
    else if(typeof x[1]==='number' && typeof y[1]==='number') c=x[1]-y[1];
    else c=COLLATOR.compare(String(x[1]),String(y[1]));
    return dir==='desc' ? -c : c;
  }
  // Shared with renderTable() (a separate IIFE below, run right after this one)
  // so the default a-z-by-English ordering the tables render in uses the exact
  // same comparison as the column sort buttons -- weekdays/months/numbers and
  // all -- rather than a second, subtly different sort.
  vocab.compareCellText = cmp;
  vocab.sortRows=(rows,col,dir)=>rows.sort((a,b)=>cmp(val(a.cells[col]),val(b.cells[col]),dir));
  // The sort icon is one static up/down chevron pair (SORT_ICON, below); which
  // half lights up follows data-sort-dir in css/site.css: asc = lower chevron
  // (A-Z, numbers low-to-high), desc = upper (Z-A), neither = both dim.
  vocab.sortTableFromButton=function(button){
    const table=button.closest('table');
    const tbody=table?.querySelector('tbody');
    if(!tbody) return;
    const col=Number(button.dataset.sortCol);
    // A table in groups (render.js groupBy) goes asc, desc, then back to
    // its groups -- the order it was built in, headers and all.
    const grouped=!!tbody.querySelector('.row-group-head');
    if(grouped && button.dataset.sortDir==='desc'){
      vocab.unsortTable(table);
      return;
    }
    const dir=button.dataset.sortDir==='asc' ? 'desc' : 'asc';
    vocab.sortRows([...tbody.querySelectorAll('tr:not(.row-group-head)')],col,dir).forEach(r=>tbody.appendChild(r));
    table.querySelectorAll('.sort-button').forEach(b=>{
      b.classList.remove('active');
      b.dataset.sortDir='';
    });
    button.classList.add('active');
    button.dataset.sortDir=dir;
    table.classList.toggle('is-sorted', grouped);
  };
  // Back to the order the rows were built in, no column sorted.
  vocab.unsortTable=function(table){
    const tbody=table.querySelector('tbody');
    [...tbody.rows].sort((a,b)=>Number(a.dataset.originalIndex)-Number(b.dataset.originalIndex)).forEach(r=>tbody.appendChild(r));
    table.querySelectorAll('.sort-button').forEach(b=>{
      b.classList.remove('active');
      b.dataset.sortDir='';
    });
    table.classList.remove('is-sorted');
  };
})();

/* Render the vocabulary tables from structured data (data/vocabulary.js) --
   the markup for a table/row is written once here instead of being baked,
   repeated, and hand-edited once per row in the data file. */
(function () {
  var vocab = window.RaumeStudy.vocab;
  var esc = window.RaumeStudy.shared.escapeHtml;
  // Exposed so js/flashcards/vocab-index.js can render the exact same furigana markup
  // for a vocab entry's Japanese prompt instead of duplicating this logic.
  vocab.jpSegmentsHtml = jpSegments;
  vocab.jpGroupedHtml = function (segments, opts) { return jpGroupedSegments(segments, opts); };
  // And js/flashcards/crosswords.js's Sentences, so a sentence there wraps
  // between phrases as it does in the tables.
  vocab.phraseSegments = phraseSegments;
  vocab.phraseWrap = phraseWrap;
  vocab.phraseJoins = phraseJoins;
  vocab.utteranceEnds = utteranceEnds;
  // A kana-only reading, for feeding the Web Speech API -- reconstructed from
  // each segment's reading where there is one (a kanji segment), or its own
  // text otherwise (already kana/katakana). Kept separate from jpPlainOf
  // (js/flashcards/vocab-index.js), which keeps the kanji: speech synthesis
  // reads kanji unreliably (an ambiguous character can be mis-read), so the
  // spoken form always uses the reading instead.
  function jpReadingOf(segments) {
    return segments.map(function (seg) { return seg.reading || seg.kanji || seg.text || seg.p; }).join('');
  }
  vocab.jpReadingOf = jpReadingOf;
  // A shape-view tile's word with its reading over its kanji only (お湯:
  // ゆ over 湯, not おゆ over the whole word): each run of kanji carries its
  // reading in data-rd, drawn above it by CSS (.tile-rk::before), so the
  // word's text stays the word. The tile's reading line above stays as the
  // room it's drawn in.
  function tileWord(segments) {
    var out = [], run = null;
    segments.forEach(function (seg) {
      if (seg.kanji) {
        if (run) { run.kanji += seg.kanji; run.reading += seg.reading || ''; }
        else out.push(run = { kanji: seg.kanji, reading: seg.reading || '' });
      } else { run = null; out.push(esc(seg.text || seg.p || '')); }
    });
    return out.map(function (x) {
      if (typeof x === 'string') return x;
      return x.reading && x.reading !== x.kanji ? '<span class="tile-rk" data-rd="' + esc(x.reading) + '">' + esc(x.kanji) + '</span>' : esc(x.kanji);
    }).join('');
  }
  // What a speaker says. Same as the reading, except a particle standing on
  // its own: written は / へ, it's said "wa" / "e" -- and a lone kana can't
  // tell it apart from 歯 (は, tooth), so it's decided here, from the row's
  // particle segment, never from the text. Inside a phrase the voice already
  // reads its particles right. A word whose pitch accent is known says so
  // too (はし|1, data/pitch-accents.js), so 箸 and 橋 each play their own
  // recording. scripts/generate-audio.js mirrors this.
  var SPOKEN_PARTICLE = { 'は': 'わ', 'へ': 'え' };
  function jpSpokenOf(segments) {
    if (segments && segments.length === 1 && SPOKEN_PARTICLE[segments[0].p]) return SPOKEN_PARTICLE[segments[0].p];
    return window.RaumeStudy.data.pitch.spoken(jpWrittenOf(segments), jpReadingOf(segments));
  }
  function jpWrittenOf(segments) {
    return segments.map(function (seg) { return seg.kanji || seg.text || seg.p || ''; }).join('');
  }
  vocab.jpSpokenOf = jpSpokenOf;
  // decorateKana: wrap katakana in hover/tap romaji targets (see
  // js/vocab/kana-romaji.js). On for the vocabulary tables; off for flashcard
  // prompts (passed straight through), where it would spoil a romaji answer.
  // How each grammatical particle is actually read -- は as "wa", へ as "e",
  // を as "o" -- which a plain kana->romaji pass gets wrong (it'd give "ha").
  // Shown on hover/tap via the .particle[data-r] layer (css/site.css).
  var PARTICLE_ROMAJI = {
    'は': 'wa', 'が': 'ga', 'を': 'o', 'に': 'ni', 'へ': 'e', 'で': 'de',
    'と': 'to', 'から': 'kara', 'まで': 'made', 'の': 'no', 'も': 'mo',
    'か': 'ka', 'ね': 'ne', 'よ': 'yo', 'よね': 'yo ne', 'や': 'ya', 'わ': 'wa', 'ぞ': 'zo', 'な': 'na'
  };
  // A { p: "は" } segment is a grammatical particle -- rendered as its own
  // highlighted span (css/site.css .particle), never kana-decorated: it's a
  // grammar cue, not a reading aid. Particles are marked explicitly in
  // data/vocabulary.js, so the highlight is always accurate.
  function jpSegments(segments, decorateKana) {
    var plain = decorateKana && window.RaumeStudy.kanaRomaji
      ? function (t) { return window.RaumeStudy.kanaRomaji.decorate(t); }
      : esc;
    return segments.map(function (seg) {
      if (seg.wbr) return seg.utt ? '<wbr data-u>' : '<wbr>';
      if (seg.p) {
        var pr = seg.r || PARTICLE_ROMAJI[seg.p] || '';
        return '<span class="particle"' + (pr ? ' data-r="' + esc(pr) + '"' : '') + '>' + esc(seg.p) + '</span>';
      }
      // kg: one reading shared by several kanji (弁護士 over べんごし) --
      // css/site.css spreads it across the whole run on a review card.
      if (seg.kanji) return '<ruby' + (seg.kanji.length > 1 ? ' class="kg"' : '') + '><rb class="jpmain">' + esc(seg.kanji) + '</rb><rt class="furigana">' + esc(seg.reading) + '</rt></ruby>';
      // A set phrase stored as plain text (そうですか, いいですね, a class
      // row) still shows its closing か / ね / よ as the particle it is.
      var parts = finalParticles(seg.text || '');
      return parts.length === 1 ? plain(seg.text) : parts.map(function (x) { return x.p ? jpSegments([x]) : plain(x.text); }).join('');
    }).join('');
  }
  // Plain text → text and { p } pieces, each sentence-ending particle its
  // own: か after a です / ます form, ね / よ / よね after that or a plain
  // ending (楽しかったよ, そうだね, 行かないね). Not か after だ / ない:
  // なんだか is a word.
  var FINAL_PARTICLE = /(です|ます|ません|でした|ました|ましょう|でしょう|かった|だ|ない)(か|よね|よ|ね)(?=[。？！?!、\s]|$)/g;
  function finalParticles(text) {
    var out = [], last = 0, m;
    FINAL_PARTICLE.lastIndex = 0;
    while ((m = FINAL_PARTICLE.exec(text))) {
      if (m[2] === "か" && /^(かった|だ|ない)$/.test(m[1])) continue;
      var at = m.index + m[1].length;
      out.push({ text: text.slice(last, at) }, { p: m[2] });
      last = at + m[2].length;
    }
    out.push({ text: text.slice(last) });
    return out.filter(function (x) { return x.p || x.text; });
  }
  vocab.finalParticles = finalParticles;
  // Furigana follows the W3C's Requirements for Japanese Text Layout (JLReq,
  // after JIS X 4051), as printed books set it, in every table, game and
  // note alike: each segment is its own ruby (a word read whole, or one
  // kanji), its reading centred over it; a reading longer than its kanji
  // may hang over the kana beside it by up to half a character, never over
  // another kanji or its reading, and what it can't hang becomes space
  // beside the kanji, so two readings never touch (一番 好き, not いちばんす
  // over 一番好). A word of several kanji whose reading divides between them
  // (data/word-readings.js) is set kanji by kanji, as textbooks set it: each
  // kanji keeps its own reading over it (郵 ゆう 便 びん 局 きょく), the
  // word's whole reading kept as stored. Inside it a long reading may reach
  // over the next kanji as far as that one's own reading leaves room. A word
  // read only as a whole (今日 きょう, 部屋 へや), or one the file doesn't
  // split, keeps one reading centred over it, and no word joins its
  // neighbour. A word written a reading per kanji (教(きょう)科(か)書(しょ),
  // a class row or a typed answer) keeps its own convention: each kanji its
  // reading while every one fits in two kana (友 達), else the run takes one
  // reading centred over it, JLReq's group ruby. Each ruby is tagged with its
  // counts as classes (no inline style under the CSP) -- rt-N (reading
  // length), kb-N (kanji count), lm-N / rm-N (plain kana before / after it,
  // rm-x = free room to the end), jn-N (the next kanji's reading, inside a
  // split word) and jc (it follows one) -- and css/site.css does the
  // arithmetic in em, at every size. A split word is held in a .jk.jk-word,
  // so it never breaks across a line.
  // `opts`: plain -- kana without the reading layer; endRoom -- the room
  // after the last kana (a game tile or a blank ends there; a table cell
  // doesn't); startRoom -- the room before the first kana, as endRoom (it
  // follows endRoom when not given; 'x' frees it). With neither, a word starting its cell
  // may hang its reading into the space before it, so a column of words
  // keeps one leading edge. whole -- every word under one reading (the
  // session wrap-up's tiles).
  var RT_MAX = 12, KB_MAX = 8, RM_MAX = 8, JN_MAX = 6;
  function jpGroupedSegments(segments, opts) {
    opts = opts || {};
    var groups = [], split = window.RaumeStudy.data.splitReading;
    function lone(seg) { return !!(seg && seg.kanji && !seg.wbr && seg.reading && seg.kanji.length === 1); }
    segments.forEach(function (seg, i) {
      var parts = !opts.whole && seg.kanji && !seg.wbr && seg.reading && seg.kanji.length > 1 ? split(seg.kanji, seg.reading) : null;
      if (parts) {
        Array.from(seg.kanji).forEach(function (k, n) {
          groups.push({ kanji: k, reading: parts[n], jk: true, first: !n, last: n === parts.length - 1 });
        });
        return;
      }
      if (!seg.kanji || seg.wbr) { groups.push(seg); return; }
      var g = { kanji: seg.kanji, reading: seg.reading }, prev = groups[groups.length - 1];
      if (prev && prev.jukugo && lone(seg)) {
        prev.kanji += g.kanji; prev.reading += g.reading; prev.parts.push(g);
        return;
      }
      if (lone(seg) && lone(segments[i + 1]) && !lone(segments[i - 1])) g = { kanji: g.kanji, reading: g.reading, jukugo: true, parts: [g] };
      groups.push(g);
    });
    // A run whose readings all fit (two kana at most) goes back to one ruby
    // per kanji, each reading over its own kanji.
    groups = groups.reduce(function (out, g) {
      if (g.jukugo && g.parts.every(function (x) { return x.reading.length <= 2; })) return out.concat(g.parts);
      out.push(g.jukugo ? { kanji: g.kanji, reading: g.reading } : g);
      return out;
    }, []);
    function kana(g) { return g.wbr ? 0 : String(g.text || g.p || '').length; }
    function roomAfter(i) {
      var chars = 0;
      for (var j = i + 1; j < groups.length; j++) {
        if (groups[j].kanji) return String(Math.min(RM_MAX, chars));
        chars += kana(groups[j]);
      }
      return opts.endRoom == null ? 'x' : String(Math.min(RM_MAX, chars + opts.endRoom));
    }
    function roomBefore(i) {
      var chars = 0;
      for (var j = i - 1; j >= 0 && !groups[j].kanji; j--) chars += kana(groups[j]);
      if (j >= 0) return String(Math.min(RM_MAX, chars));
      var start = opts.startRoom != null ? opts.startRoom : opts.endRoom;
      return start == null || start === 'x' ? 'x' : String(Math.min(RM_MAX, chars + start));
    }
    return groups.map(function (seg, i) {
      if (seg.wbr) return seg.utt ? '<wbr data-u>' : '<wbr>';
      if (!seg.kanji) return jpSegments([seg], !opts.plain);
      var cls = 'rb rt-' + Math.min(RT_MAX, seg.reading.length) + ' kb-' + Math.min(KB_MAX, seg.kanji.length) +
        (seg.jk && !seg.first ? ' jc' : ' lm-' + roomBefore(i)) +
        (seg.jk && !seg.last ? ' jn-' + Math.min(JN_MAX, groups[i + 1].reading.length) : ' rm-' + roomAfter(i));
      return (seg.jk && seg.first ? '<span class="jk jk-word">' : '') +
        '<ruby class="' + cls + '"><rb class="jpmain">' + esc(seg.kanji) +
        '</rb><rt class="furigana">' + esc(seg.reading) + '</rt></ruby>' + (seg.jk && seg.last ? '</span>' : '');
    }).join('');
  }
  // Hidden by default (css/site.css) until js/shared.js confirms the browser
  // actually has a Japanese voice installed -- see RaumeStudy.shared.speech.
  var SPEAKER_ICON = '<i class="ic ic-speak" aria-hidden="true"></i>';
  function speakButton(reading) {
    if (!reading) return '';
    return '<button type="button" class="jp-speak-btn" data-jp-speak="' + esc(reading) + '" aria-label="Play pronunciation">' + SPEAKER_ICON + '</button>';
  }
  vocab.speakButtonHtml = speakButton;
  // Romaji lives here now instead of its own column (see docs/architecture.md
  // -- the reference table is Japanese+English, two columns): hover the word
  // itself (desktop) or tap it (touch) to see its romaji as a caption line
  // underneath, the same reveal-on-demand idiom the per-kana reading layer
  // (js/vocab/kana-romaji.js, .kr) already uses -- no separate icon/button;
  // every word has a reading, so there's nothing for an icon to distinguish.
  // data-romaji feeds css/site.css's `content: attr(...)`, so the reading
  // never enters the DOM's textContent (search/sort read the cell expecting
  // kana/kanji only -- see js/vocab/interactions.js infoFor) while still
  // being readable straight off the attribute for search.
  function romajiAttr(romaji) {
    return romaji ? ' data-romaji="' + esc(romaji) + '"' : '';
  }
  // romaji is optional: sentence and word rows alike now pass their romaji
  // through here so the reveal lives on the word itself, in the same cell,
  // regardless of table type.
  // い/な-adjective rows carry a small capsule badge in the trailing cluster
  // beside the row icons -- like a dictionary's part-of-speech tag, and out of
  // the narrow Japanese column -- a tinted い or な (the glyph is drawn by CSS
  // from data-badge, so it never lands in the cell's text, search or speech).
  // The glyph alone already says "い-adjective" / "な-adjective", so a plain row's badge
  // is a static span -- a popover repeating that would say nothing new. Only
  // an irregular one (a な-adjective that ends in い, or いい's odd
  // conjugation) becomes a real button, opening the same small popover a
  // particle chip does (js/vocab/interactions.js openPop) to give the reason.
  function adjClass(adj) {
    return adj === 'i' ? ' adj-i' : adj === 'na' ? ' adj-na' : '';
  }
  function adjBadge(row) {
    if (row.adj !== 'i' && row.adj !== 'na') return '';
    var na = row.adj === 'na';
    var glyph = na ? 'な' : 'い';
    // row.usageNote: a regular adjective with a usage trap (多い never goes
    // right before a noun) -- still a static badge, but the word's panel reads
    // the note off it.
    if (!row.adjNote) {
      return '<span class="adj-badge ' + (na ? 'adj-badge-na' : 'adj-badge-i') + '" data-badge="' + glyph + '"' +
        (row.usageNote ? ' data-usage="' + esc(glyph + '-adjective — ' + row.usageNote) + '"' : '') + ' aria-hidden="true"></span>';
    }
    var role = glyph + '-adjective — ' + row.adjNote;
    return '<button type="button" class="adj-badge ' + (na ? 'adj-badge-na' : 'adj-badge-i') + ' adj-badge-irr' +
      '" data-badge="' + glyph + '" data-role="' + esc(role) + '" aria-label="' + esc(role) + '" aria-expanded="false"></button>';
  }
  function adjNote(row) {
    if (row.adj !== 'i' && row.adj !== 'na') return '';
    return '<span class="visually-hidden">(' + (row.adj === 'na' ? 'な-adjective' : 'い-adjective') +
      (row.usageNote ? ' — ' + esc(row.usageNote) : '') + ')</span>';
  }
  // Same idea as the adjective badge above, for a verb-pair's group: 五段
  // (godan/u-verb), 一段 (ichidan/ru-verb) or 変格 (irregular: する/来る).
  // Every verb-pair carries one; row.verbNote marks the handful worth a
  // second look -- 切る/帰る (五段 despite looking 一段) and 来る (its kanji
  // reading itself changes) -- with the outline treatment. 五段/一段/変格 are
  // kanji, unreadable at a glance to someone who doesn't read kanji, so the
  // popover (not the 20px tile) spells the reading out as "変格 (へんかく)"
  // (data-reading, read by js/vocab/interactions.js openPop) -- real ruby
  // furigana renders too small there to read.
  var VERB_CLASS_META = {
    // The label is English only: the badge already shows the kanji and the
    // popover its reading (ごだん), so "godan" in romaji would say it a third time.
    godan: { badge: '五段', reading: 'ごだん', label: 'u-verb' },
    ichidan: { badge: '一段', reading: 'いちだん', label: 'ru-verb' },
    // genericNote fills in for the rows verbNote leaves unexplained (する and
    // its compounds) -- without it "irregular verb" alone says nothing about
    // what that means. 来る overrides it with its own, more specific note.
    irregular: { badge: '変格', reading: 'へんかく', label: 'irregular verb', genericNote: "doesn't follow the u-verb / ru-verb rules -- する becomes します, not a predictable change, so its forms are memorised" }
  };
  function verbBadge(row) {
    var meta = VERB_CLASS_META[row.verbClass];
    if (!meta) return '';
    var note = row.verbNote || meta.genericNote;
    // row.usageNote: a usage trap on an otherwise regular verb (遊ぶ isn't for
    // sports) -- added to the popover line, no outline.
    var role = meta.label + (note ? ' — ' + note : '') + (row.usageNote ? ' — ' + row.usageNote : '');
    return '<button type="button" class="verb-badge verb-badge-' + row.verbClass + (row.verbNote ? ' verb-badge-irr' : '') +
      '"' + (row.usageNote ? ' data-usage=""' : '') + ' data-badge="' + meta.badge + '" data-reading="' + meta.reading + '" data-role="' + esc(role) +
      '" aria-label="' + esc(meta.reading + ' — ' + role) + '" aria-expanded="false"></button>';
  }
  // The forms an N5 learner meets next, worked out from the polite form so the
  // kanji stay exactly as written (来ます -> 来ません; 来 keeps its き):
  // ません / ました / ませんでした swap the ます, and the て-form follows the
  // verb's group -- a ru-verb or irregular verb adds て to the stem, a u-verb
  // changes by its last sound (い・ち・り -> って, み・び・に -> んで,
  // き -> いて, ぎ -> いで, し -> して), and 行く is the one exception (行って).
  // The plain (casual) set follows from the same stem: ない adds to a
  // ru-verb's stem, a u-verb's last sound moves to the あ row (書き -> 書か,
  // and い -> わ: 買い -> 買わ), する verbs give しない and 来る gives 来(こ)ない;
  // ある is the one u-verb exception (ない). The plain past is the て-form
  // with た / だ (行った, 泳いだ), and なかった is ない's past. Four polite
  // verbs say い for り before ます only (いらっしゃいます, いらっしゃらない).
  // Shown in the word's panel, polite beside plain.
  var TE_GODAN = { 'い': 'って', 'ち': 'って', 'り': 'って', 'み': 'んで', 'び': 'んで', 'に': 'んで', 'き': 'いて', 'ぎ': 'いで', 'し': 'して' };
  var A_ROW = { 'い': 'わ', 'き': 'か', 'ぎ': 'が', 'し': 'さ', 'ち': 'た', 'に': 'な', 'び': 'ば', 'み': 'ま', 'り': 'ら' };
  function verbForms(row) {
    var polite = row.forms && row.forms[1];
    if (!polite || !row.verbClass) return null;
    // A kanji read differently from the dictionary form (来る く -> 来ます き)
    // carries its reading, or 来て would read as くて.
    var plainReading = {};
    (row.forms[0].jp || []).forEach(function (g) { if (g.kanji) plainReading[g.kanji] = g.reading; });
    var word = polite.jp.map(function (g) {
      if (g.kanji) return g.kanji + (plainReading[g.kanji] && plainReading[g.kanji] !== g.reading ? '(' + g.reading + ')' : '');
      return g.text || g.p || '';
    }).join('');
    if (!/ます$/.test(word)) return null;
    var stem = word.slice(0, -2), te;
    if (row.verbClass !== 'godan') te = stem + 'て';
    else if (/行き$/.test(stem)) te = stem.slice(0, -1) + 'って';
    else if (TE_GODAN[stem.slice(-1)]) te = stem.slice(0, -1) + TE_GODAN[stem.slice(-1)];
    else return null;
    var nai;
    if (row.verbClass === 'ichidan' || (row.verbClass === 'irregular' && /し$/.test(stem))) nai = stem + 'ない';
    else if (row.verbClass === 'irregular') nai = stem.replace(/来\(き\)$/, '来(こ)').replace(/き$/, 'こ') + 'ない';
    else if (jpPlain(row.forms[0].jp) === 'ある') nai = 'ない';
    else if (/い$/.test(stem) && /る$/.test(jpPlain(row.forms[0].jp))) nai = stem.slice(0, -1) + 'らない';
    else if (A_ROW[stem.slice(-1)]) nai = stem.slice(0, -1) + A_ROW[stem.slice(-1)] + 'ない';
    else return null;
    return [[stem + 'ません', 'polite negative'], [stem + 'ました', 'polite past'], [stem + 'ませんでした', 'polite past negative'],
      [nai, 'plain negative'], [te.replace(/て$/, 'た').replace(/で$/, 'だ'), 'plain past'], [nai.slice(0, -1) + 'かった', 'plain past negative'],
      [te, 'て-form']];
  }
  vocab.verbForms = verbForms;
  // How much of a set of verb forms is the stem they share, in written
  // characters (書き in 書きます / 書きません…, 書 in 書く / 書かない…;
  // a hand reading like 来(こ) doesn't count). What follows is the
  // ending: drawn in the tint (.vf-end) wherever forms sit side by side --
  // the word's panel and the Verb form game -- so the change stands out.
  // A polite or たい set's endings all start with the same kana (ま, た),
  // so their shared start would run one kana too far (書きま): there the
  // ending is cut off whole.
  var SET_ENDING = /(?:ませんでした|ません|ました|ます|たくなかった|たくない|たかった|たい)$/;
  function formStemLength(words) {
    words = words.map(function (w) { return String(w).replace(/\([^)]*\)/g, ''); });
    if (words.length && words.every(function (w) { return SET_ENDING.test(w); })) {
      return Math.min.apply(null, words.map(function (w) { return w.length - w.match(SET_ENDING)[0].length; }));
    }
    var a = words[0] || '', n = a.length;
    words.forEach(function (w) { var i = 0; while (i < n && w.charAt(i) === a.charAt(i)) i++; n = i; });
    return n;
  }
  vocab.formStemLength = formStemLength;
  function verbFormsNote(row) {
    var forms = verbForms(row);
    // data-now: the polite and plain present (あります / ある), the forms
    // table's first row -- verbForms itself starts at the negative.
    var now = forms && [forms[0][0].replace(/ません$/, 'ます'), jpPlain(row.forms[0].jp)];
    return forms ? '<span class="verb-forms-note" data-forms="' + esc(JSON.stringify(forms)) + '" data-now="' + esc(JSON.stringify(now)) + '"><span class="visually-hidden">' +
      esc(forms.map(function (f) { return f[1] + ': ' + f[0]; }).join(', ')) + '</span></span>' : '';
  }
  function verbNote(row) {
    var meta = VERB_CLASS_META[row.verbClass];
    if (!meta) return '';
    return '<span class="visually-hidden">(' + meta.label + ')</span>';
  }
  // A sentence wraps where a Japanese teacher would break it on the board:
  // between 文節 (phrases), never inside one (あ / る？, べんきょうして /
  // います). A row's tiles are finer than that (Build deals them one by
  // one), so a tile joins the phrase before it when it can't start one:
  // a particle, an ending (です, だ, じゃ…, ください, ございます, ごろ, ない,
  // なかった, でしょう), a verb's する after its noun (べんきょう + します),
  // います / いる after a て-form, and anything after この / その / あの /
  // どの / どんな / もう or a month / 午前 / 午後 (このかばんは, もう少し,
  // 七月八日). After ！ ？ 。 mid-sentence a new utterance starts on its
  // own line (高い！ / もう少し安いの、ある？). The reference smoke test
  // holds every sentence to this and to a phone line's width.
  var PHRASE_ENDING = /^(?:です|でした|でしょう|だ(?:った)?(?=$|[よね。、！？!?])|じゃ|ありません|ございます|ください|ごろ|ない|なかった|に$|前$|し(?:て|ます|ました|ない|た))/;
  var PHRASE_AFTER_TE = /^(?:い(?:ます|ました|る|た)|ください)/;
  var PHRASE_LEAD = /^(?:この|その|あの|どの|こんな|そんな|あんな|どんな|もう|午前|午後|[一二三四五六七八九十]+月)$/;
  var UTTERANCE_END = /[！？。!?]$/;
  function phraseJoins(prev, tile) {
    return PHRASE_ENDING.test(tile) || PHRASE_LEAD.test(prev) || (/[てで]$/.test(prev) && PHRASE_AFTER_TE.test(tile));
  }
  function utteranceEnds(prev) { return UTTERANCE_END.test(prev); }
  // A sentence without tiles breaks after a particle or 、.
  function phraseSegments(row) {
    var segs = row.jp, cuts = {}, at = 0, starts = {};
    segs.forEach(function (seg) { if (seg.p) starts[at] = true; at += String(seg.text || seg.p || seg.kanji || '').length; });
    if (row.tiles) {
      at = 0;
      row.tiles.forEach(function (tile, i) {
        var prev = row.tiles[i - 1];
        if (i && utteranceEnds(prev)) cuts[at] = 'u';
        else if (i && !starts[at] && !phraseJoins(prev, tile)) cuts[at] = true;
        at += tile.length;
      });
    } else {
      at = 0;
      segs.forEach(function (seg, i) {
        var str = String(seg.text || seg.p || seg.kanji || '');
        if (seg.text) for (var k = 0; k < str.length - 1; k++) if (str[k] === '、') cuts[at + k + 1] = true;
        at += str.length;
        if ((seg.p || /、$/.test(str)) && segs[i + 1] && !segs[i + 1].p) cuts[at] = true;
      });
    }
    var out = [];
    at = 0;
    segs.forEach(function (seg) {
      var str = String(seg.text || seg.p || seg.kanji || ''), from = 0;
      if (at && cuts[at]) out.push(cuts[at] === 'u' ? { wbr: true, utt: true } : { wbr: true });
      if (seg.text) {
        for (var k = 1; k < str.length; k++) if (cuts[at + k]) { out.push({ text: str.slice(from, k) }, cuts[at + k] === 'u' ? { wbr: true, utt: true } : { wbr: true }); from = k; }
        out.push(from ? { text: str.slice(from) } : seg);
      } else out.push(seg);
      at += str.length;
    });
    return out;
  }
  // Each phrase of a { wbr }-marked sentence held whole in a no-wrap span:
  // a <wbr> alone still lets a line break beside a kanji's furigana
  // (と言 / います), since a ruby is a break point of its own.
  // A new utterance's marker (<wbr data-u>) becomes a line break.
  function phraseWrap(html) {
    return html.indexOf('<wbr') === -1 ? html
      : '<span class="jp-phrase">' + html.replace(/<wbr data-u>/g, '</span><br class="jp-utt"><span class="jp-phrase">')
        .split('<wbr>').join('</span><wbr><span class="jp-phrase">') + '</span>';
  }
  function jpCell(row, romaji) {
    // Particles carry their own { p: … } segment now (jpSegments emits the
    // .particle span), so a standalone-particle row needs no special case.
    var segs = row.tiles || row.pattern ? phraseSegments(row) : row.jp;
    var inner = '<span class="jpword"' + romajiAttr(romaji) + '>' + phraseWrap(jpGroupedSegments(segs)) + '</span>';
    // .jp-line pins the speaker button to the cell's right edge regardless of
    // word length -- see css/site.css for why (same fix as .meaning-cell's
    // row-actions cluster, mirrored to the other side).
    return '<td class="jp' + adjClass(row.adj) + '" lang="ja"><div class="jp-line">' + inner + speakButton(jpSpokenOf(row.jp)) + '</div>' + adjNote(row) + '</td>';
  }
  // The main study areas. The kanji (N5 Kanji, N4 Kanji) are promoted out
  // of the general vocabulary list into their own top-level section; everything else --
  // the word types and small words a Grammar section used to hold included
  // -- lives under Vocabulary, grouped by its category.
  var KANJI_CATEGORY = /^N(\d) Kanji$/;
  function isKanjiCategory(category) { return KANJI_CATEGORY.test(category || ''); }
  function sectionOf(category) {
    if (isKanjiCategory(category)) return 'kanji';
    return 'vocabulary';
  }
  vocab.isKanjiCategory = isKanjiCategory;
  var SECTION_ORDER = ['vocabulary', 'kanji'];
  vocab.sectionOf = sectionOf;
  // Wrapped in its own cluster so it can sit as a fixed-width flex item
  // pinned to the Meaning cell's right edge (see css/site.css), instead of
  // flowing inline after the text at a position that drifts with its length.
  // A row with grammar to explain (verb group, adjective type, the particles
  // it takes, its forms, a sentence's pattern, a phrase it lives in) gets one
  // quiet ⓘ, iOS's detail button: it opens the word's panel in place
  // (js/vocab/interactions.js openWordPanel), where a › would promise a
  // pushed screen. The English beside it opens the panel too. A row with
  // nothing more to say gets no control at all -- the JLPT level alone
  // isn't worth one.
  var INFO_ICON = '<i class="ic ic-info" aria-hidden="true"></i>';
  function rowInfoButton() {
    return '<button type="button" class="row-info-btn" aria-label="Details" aria-expanded="false">' + INFO_ICON + '</button>';
  }
  function hasDetails(badges) {
    return /data-(badge|pattern|note|forms)=/.test(badges || '');
  }
  // Hide row lives in the row's hold menu (js/vocab/interactions.js), as
  // iOS keeps an occasional action in a context menu: an eye on every row
  // crowded the ⓘ under 44pt and took width from the English.
  function rowActions(vocabId, hasInfo) {
    return '<span class="row-actions">' + (hasInfo ? rowInfoButton() : '') + '</span>';
  }
  // The flex row lives on a <div> wrapper, not the <td> itself -- table-layout:
  // fixed's column-width percentages stop being respected on a cell whose own
  // display is overridden to flex (the browser no longer sizes it as a table
  // cell), so the <td> stays a plain cell and only its content wrapper flexes.
  // badges: small capsules in a trailing cluster beside the row icons (an
  // adjective's い/な, a verb's 五段/一段/変格, the particles a word takes) --
  // trailing, not leading, so the meaning text shares one left edge on every
  // row. Built by the helpers below and sits outside .meaning-text, so it
  // stays out of sorting and search; anything a badge needs to explain opens
  // in a popover on click (js/vocab/interactions.js), not a permanent line
  // under the meaning.
  // The badges stay in the row (hidden -- .row-badges) as the data the word
  // panel reads, and still reach a screen reader through their labels.
  // row.enNote is context for the meaning ("before a noun"), set apart under
  // it in small grey -- read, never typed as part of a flashcard answer.
  function meaningCell(english, vocabId, badges, note, lead, tail) {
    return '<td><div class="meaning-cell">' + (lead || '') + '<span class="meaning-text">' + window.RaumeStudy.shared.englishHtml(english) +
      (note ? ' <span class="meaning-note">' + esc(note) + '</span>' : '') + '</span>' + (tail || '') +
      (badges ? '<span class="row-badges">' + badges + '</span>' : '') + rowActions(vocabId, hasDetails(badges)) + '</div></td>';
  }
  // The particles a verb (or a な-adjective like 好き) takes -- row.particles is
  // [{ p: 'を', role: 'what you eat' }]. Each is a small lavender chip (the app's
  // particle colour, semibold) beside the row icons, drawn from data-badge like the
  // adjective badge. Each is a real button: tapping (or clicking, or hovering
  // with a mouse) opens a small popover with what the particle marks
  // (js/vocab/interactions.js), so the row stays one clean line; the role is
  // also the button's accessible name for screen readers.
  function tight(p) { return String(p).replace(/\s+/g, ''); }   // "に / へ" -> "に/へ" on the chip
  function particleChips(row) {
    return (row.particles || []).map(function (q) {
      return '<button type="button" class="particle-chip" data-badge="' + esc(tight(q.p)) + '" data-role="' + esc(q.role) + '" aria-label="' + esc('Particle ' + q.p + ': ' + q.role) + '" aria-expanded="false"></button>';
    }).join('');
  }
  // Word rows and sentence rows (a custom table of my own sentences) share
  // this -- both render as Japanese (with a romaji reveal next to the speaker
  // button) + English, two columns, no separate Romaji column.
  function wordRow(row, view) {
    var openTag = '<tr data-vocab-id="' + esc(row.id || '') + '"' + jlptAttr(row) + (row.irregular ? ' class="irregular-row">' : '>');
    return openTag + jpCell(row, row.romaji) + meaningCell(row.english, row.id, adjBadge(row) + particleChips(row) + patternBadge(row) + infoNote(row) + levelNote(row), row.enNote) +
      (view === 'calendar' ? calendarCell(row) : view === 'months' ? monthsCell(row) : view === 'counters' ? countersCell(row) : view === 'clock' ? clockCell(row) : view === 'minutes' ? minutesCell(row) : view === 'kosoado' ? kosoadoCell(row) : view === 'directions' ? directionsCell(row) : view === 'family' ? familyCell(row) : view === 'opposites' ? oppositesCell(row) : view === 'day' ? dayCell(row) : view === 'weeks' ? weeksCell(row) : '') + '</tr>';
  }
  // A table with view: "calendar" (Days of the Month) can show its rows as
  // a calendar grid instead of the list. Each row carries one extra cell,
  // shown only in that view (css/site.css .view-shape): the date, then the
  // reading over the kanji on a line of its own -- a <ruby> would spread
  // 二十八日 out to the width of にじゅうはちにち -- and the romaji, which a
  // tap shows (and plays the word). Same <tr>, so hiding a row, the level
  // filter, the row washes and the hold menu all carry over. A row whose
  // English isn't a date (何日) has no cell and stays in the list only.
  // Any shape view's cell is a td.shape-cell, its tappable parts .shape-btn
  // (css/site.css .view-shape; js/vocab/interactions.js).
  function calendarCell(row) {
    var day = parseInt(row.english, 10);
    if (!day) return '';
    var writing = row.jp.map(function (s) { return s.kanji || s.text || ''; }).join('');
    var reading = jpReadingOf(row.jp);
    return '<td class="shape-cell cal-day"><button type="button" class="shape-btn cal-day-btn" data-jp-speak="' + esc(jpSpokenOf(row.jp)) + '" aria-label="' + esc(row.english + ', ' + reading) + '">' +
      '<span class="cal-num">' + day + '</span>' +
      '<span class="cal-rd" lang="ja">' + esc(reading) + '</span>' +
      '<span class="cal-jp" lang="ja">' + esc(writing) + '</span>' +
      '<span class="shape-ans"><span class="cal-ro">' + esc(row.romaji || '') + '</span></span></button></td>';
  }
  // A table with view: "months" (Months of the Year) shows the year as
  // calendar tiles: its English name where the calendar has its date, then the reading over the kanji and the tapped romaji, irregular
  // months (しがつ, しちがつ, くがつ) red. 何月 has no month and stays in
  // the list only.
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function monthsCell(row) {
    if (MONTHS.indexOf(row.english) === -1) return '';
    var writing = row.jp.map(function (s) { return s.kanji || s.text || ''; }).join('');
    var reading = jpReadingOf(row.jp);
    return '<td class="shape-cell cal-day"><button type="button" class="shape-btn cal-day-btn" data-jp-speak="' + esc(jpSpokenOf(row.jp)) + '" aria-label="' + esc(row.english + ', ' + reading) + '">' +
      '<span class="cal-num cal-month">' + esc(row.english) + '</span>' +
      '<span class="cal-rd" lang="ja">' + esc(reading) + '</span>' +
      '<span class="cal-jp" lang="ja">' + esc(writing) + '</span>' +
      '<span class="shape-ans"><span class="cal-ro">' + esc(row.romaji || '') + '</span></span></button></td>';
  }
  // A table with view: "counters" (Counters) shows each counter as a card:
  // its kanji, reading and meaning, 何〜 trailing, then 1-10 as tiles of
  // number, reading and kanji, laid out the same in every card so 1, 6, 8
  // and 10 line up down the page. Only the sound change is red -- the っぽ
  // of いっぽん, the ぼ of さんぼん -- found by setting each form beside the
  // plain number + counter (いち + ほん): whatever the two don't share at
  // either end. The forms are the row's `counts` (1-10, then 何), written
  // out rather than derived, so each is the one a textbook teaches; a row
  // without them (皿, 切れ: N3, not drilled past two) stays in the list.
  var COUNT_NUMS = ['いち', 'に', 'さん', 'よん', 'ご', 'ろく', 'なな', 'はち', 'きゅう', 'じゅう', 'なん'];
  var COUNT_KANJI = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '何'];
  function countChange(form, plain, cls) {
    var p = 0, s = 0;
    while (p < form.length && p < plain.length && form[p] === plain[p]) p++;
    while (s < form.length - p && s < plain.length - p && form[form.length - 1 - s] === plain[plain.length - 1 - s]) s++;
    if (p === form.length && p === plain.length) return esc(form);
    // A sound dropped rather than changed (よじ for よんじ): mark the one before it.
    if (p + s >= form.length) p = Math.max(0, form.length - s - 1);
    return esc(form.slice(0, p)) + '<b class="' + (cls || 'ctr-chg') + '">' + esc(form.slice(p, form.length - s)) + '</b>' + esc(form.slice(form.length - s));
  }
  // Hepburn as the rows spell it: きゅう is kyū, not kyuu.
  function countRomaji(form) {
    var kr = window.RaumeStudy.kanaRomaji;
    return kr ? kr.toRomaji(form).replace(/uu/g, 'ū').replace(/ou|oo/g, 'ō') : '';
  }
  function countersCell(row) {
    if (!Array.isArray(row.counts) || row.counts.length !== 11) return '';
    var segs = row.jp.filter(function (s) { return s.text !== '〜'; });
    var writing = segs.map(function (s) { return s.kanji || s.text || ''; }).join('');
    var base = jpReadingOf(segs);
    function tile(i, cls) {
      var form = row.counts[i];
      return '<button type="button" class="shape-btn ' + cls + '" data-jp-speak="' + esc(form) + '" aria-label="' +
        esc((i === 10 ? 'How many' : String(i + 1)) + ', ' + form) + '">' +
        (i === 10 ? '' : '<span class="ctr-num">' + (i + 1) + '</span>') +
        '<span class="ctr-rd" lang="ja">' + countChange(form, COUNT_NUMS[i] + base) + '</span>' +
        '<span class="ctr-jp" lang="ja">' + esc(COUNT_KANJI[i] + writing) + '</span>' +
        '<span class="shape-ans"><span class="ctr-ro">' + esc(countRomaji(form)) + '</span></span></button>';
    }
    var tiles = '';
    for (var i = 0; i < 10; i++) tiles += tile(i, 'ctr-n');
    return '<td class="shape-cell ctr-card"><div class="ctr-head">' +
      '<span class="ctr-k" lang="ja">' + esc(writing) + '</span><span class="ctr-base" lang="ja">' + esc(base) + '</span>' +
      '<span class="ctr-en">' + esc(row.english) + (row.enNote ? ' <span class="ctr-note">' + esc(row.enNote) + '</span>' : '') + '</span>' +
      tile(10, 'ctr-q') + '</div>' +
      '<div class="ctr-grid">' + tiles + '</div></td>';
  }
  // A table with view: "clock" (Hours) shows its hours round a clock face,
  // each where it sits on a real dial (.clk-p1 ... .clk-p12), its reading
  // over the kanji, 何時 at the centre. Only the sound that breaks the
  // pattern is red, found as a counter's is (countChange): the よ of よじ,
  // the く of くじ. The face's hands are the tbody's ::before (minute, on
  // data-minute) and ::after (hour, on data-hour); the clock opens on the
  // time it is now, to the five minutes, and a tapped hour turns it to its
  // o'clock (interactions.js). 時間 and 〜ごろ stay in the list.
  var CLOCK_ONES = ['', 'いち', 'に', 'さん', 'よん', 'ご', 'ろく', 'なな', 'はち', 'きゅう'];
  function clockNumber(n) {
    return n < 10 ? CLOCK_ONES[n] : (n >= 20 ? CLOCK_ONES[Math.floor(n / 10)] : '') + 'じゅう' + CLOCK_ONES[n % 10];
  }
  function clockCell(row) {
    var writing = row.jp.map(function (s) { return s.kanji || s.text || ''; }).join('');
    var reading = jpReadingOf(row.jp);
    var h = /^(\d+) o'clock$/.exec(row.english), hour = h ? parseInt(h[1], 10) : 0;
    var hub = writing === '何時';
    var place, attr, rd, label = row.english;
    if (hub) {
      place = 'clk-hub'; attr = ''; label = 'What time';
      rd = countChange(reading, 'なんじ', 'clk-chg');
    } else if (hour >= 1 && hour <= 12) {
      place = 'clk-p' + hour; attr = ' data-hour="' + hour + '"';
      rd = countChange(reading, clockNumber(hour) + 'じ', 'clk-chg');
    } else return '';
    return '<td class="shape-cell clk-cell ' + place + '">' +
      '<button type="button" class="shape-btn clk-btn"' + attr +
      ' data-jp-speak="' + esc(jpSpokenOf(row.jp)) + '" aria-label="' + esc(label + ', ' + reading) + '">' +
      '<span class="clk-rd" lang="ja">' + rd + '</span>' +
      '<span class="clk-jp" lang="ja">' + esc(writing) + '</span>' +
      '<span class="shape-ans"><span class="clk-ro">' + esc(row.romaji || '') + '</span></span></button></td>';
  }
  // A clock's hands on the time it is now, to the five minutes.
  function clockNow() {
    var now = new Date(), m = now.getMinutes() - now.getMinutes() % 5;
    return ' data-hour="' + (now.getHours() % 12 || 12) + '"' + (m ? ' data-minute="' + m + '"' : '');
  }
  // A table with view: "kosoado" (This, That & Over There) shows its words
  // as the grid they are: a column per distance -- こ near me, そ near you,
  // あ over there -- and a row per job (a thing, before a noun, a place, a
  // way or the polite word), read off the word itself (こ + れ). Each column
  // has a table-tile hue, on its glyph over the column and on the first
  // sound of every word in it, so the one sound that changes across a row
  // is the one in colour. The column heads ride on the first row's cells and
  // the row labels on the こ column's, both hung outside the tile in the
  // grid's top band and first column (css/site.css .ksd-*, which draws the
  // glyphs as masks: a row never carries an inline <svg>); a track joins
  // the three glyphs, near to far. A word that isn't in the pattern stays
  // in the list.
  var KSD_COLS = { 'こ': [1, 'teal', 'near me'], 'そ': [2, 'indigo', 'near you'], 'あ': [3, 'clay', 'over there'] };
  var KSD_ROWS = { 'れ': [1, 'thing'], 'の': [2, 'before a noun'], 'こ': [3, 'place'], 'そこ': [3, 'place'], 'ちら': [4, 'way, polite'] };
  function kosoadoCell(row) {
    var word = row.jp.map(function (s) { return s.kanji || s.text || ''; }).join('');
    var first = word.charAt(0), col = KSD_COLS[first], job = KSD_ROWS[word.slice(1)];
    if (!col || !job) return '';
    var head = job[0] === 1 ? '<span class="ksd-head" aria-hidden="true"><span class="ksd-ic"></span>' +
      '<span class="ksd-kana" lang="ja">' + esc(first) + '</span><span class="ksd-sub">' + col[2] + '</span></span>' : '';
    var label = col[0] === 1 ? '<span class="ksd-lab" aria-hidden="true">' + job[1] + '</span>' : '';
    return '<td class="shape-cell ksd-cell ksd-c' + col[0] + ' ksd-r' + job[0] + '" data-tile="' + col[1] + '">' + head + label +
      '<button type="button" class="shape-btn ksd-btn" data-jp-speak="' + esc(jpSpokenOf(row.jp)) + '" aria-label="' +
      esc(row.english + (row.enNote ? ', ' + row.enNote : '') + ', ' + word) + '">' +
      '<span class="ksd-jp" lang="ja"><span class="ksd-k">' + esc(first) + '</span>' + esc(word.slice(1)) + '</span>' +
      '<span class="shape-ans"><span class="ksd-ro">' + esc(row.romaji || '') + '</span>' + '<span class="shape-en">' + esc(row.english) + (row.enNote ? '<span class="shape-en-note">' + esc(row.enNote) + '</span>' : '') + '</span></span></button></td>';
  }
  // A table with view: "directions" (Directions & Position) shows each
  // position word as a picture -- a box and a dot where the word puts it,
  // the pictures the older lesson notes used -- over
  // its reading and kanji, in pairs that belong together (上 下, 中 外 ...),
  // and the four directions as a compass round a needle pointing north.
  // The pictures were CSS masks keyed by the word's romaji (.dir-ue ...),
  // retired with the drawings: the view needs new ones before it comes back.
  var DIR_POS = ['ue', 'shita', 'naka', 'soto', 'mae', 'ushiro', 'hidari', 'migi', 'yoko', 'tonari', 'aida', 'mannaka', 'chikaku', 'muko'];
  var DIR_COMPASS = ['kita', 'nishi', 'higashi', 'minami'];
  function directionsCell(row) {
    var key = (row.romaji || '').replace(/ō/g, 'o');
    var pos = DIR_POS.indexOf(key), compass = DIR_COMPASS.indexOf(key) >= 0;
    if (pos < 0 && !compass) return '';
    var reading = jpReadingOf(row.jp);
    return '<td class="shape-cell dir-cell ' + (compass ? 'dir-cmp' : 'dir-pos dir-o' + (pos + 1)) + ' dir-' + key + '">' +
      '<button type="button" class="shape-btn dir-btn" data-jp-speak="' + esc(jpSpokenOf(row.jp)) + '" aria-label="' +
      esc(row.english + (row.enNote ? ', ' + row.enNote : '') + ', ' + reading) + '">' +
      (compass ? '' : '<span class="dir-pic" aria-hidden="true"></span>') +
      '<span class="dir-rd" lang="ja"></span>' +
      '<span class="dir-jp" lang="ja">' + tileWord(row.jp) + '</span>' +
      '<span class="shape-ans"><span class="dir-ro">' + esc(row.romaji || '') + '</span>' + '<span class="shape-en">' + esc(row.english) + (row.enNote ? '<span class="shape-en-note">' + esc(row.enNote) + '</span>' : '') + '</span></span></button></td>';
  }
  // A table with view: "family" (Family) shows its words as the family:
  // a card per generation -- grandparents, parents with uncle and aunt,
  // brothers and sisters, children -- each person a drawing (css/site.css
  // .fam-p-*, raume's picture style) over the word, and the group words
  // (家族, 両親 and おや, 兄弟, 子ども) as the cards' header lines. My family |
  // Someone's family (data-fam on the section, interactions.js) shows one
  // side at a time: 父 and お父さん share a place, and the polite お / さん
  // is tinted. A person with only one side here (おじいさん, むすめ) shows a
  // dash on the other. A word that isn't in the family stays in the list.
  var FAM_PEOPLE = {
    '父': ['fa', 'mine', 'father'], 'お父さん': ['fa', 'theirs', 'father'], '母': ['mo', 'mine', 'mother'], 'お母さん': ['mo', 'theirs', 'mother'],
    '兄': ['ob', 'mine', 'older brother'], 'お兄さん': ['ob', 'theirs', 'older brother'], '姉': ['os', 'mine', 'older sister'], 'お姉さん': ['os', 'theirs', 'older sister'],
    '弟': ['yb', 'mine', 'younger brother'], '弟さん': ['yb', 'theirs', 'younger brother'], '妹': ['ys', 'mine', 'younger sister'], '妹さん': ['ys', 'theirs', 'younger sister'],
    'おじいさん': ['gf', 'theirs', 'grandfather', 1], 'おばあさん': ['gm', 'theirs', 'grandmother', 1], 'おじさん': ['un', 'theirs', 'uncle', 1],
    'おばさん': ['au', 'theirs', 'aunt', 1], '娘': ['da', 'mine', 'daughter', 1]
  };
  var FAM_HEADS = { '家族': ['family', 'Family'], '両親': ['parents', 'Parents'], '親': ['oya', ''], '兄弟': ['siblings', 'Brothers and sisters'], '子ども': ['children', 'Children'] };
  function familyCell(row) {
    var word = row.jp.map(function (s) { return s.kanji || s.text || ''; }).join('');
    var reading = jpReadingOf(row.jp), person = FAM_PEOPLE[word], head = FAM_HEADS[word];
    if (!person && !head) return '';
    var speak = ' data-jp-speak="' + esc(jpSpokenOf(row.jp)) + '" aria-label="' + esc(row.english + ', ' + reading) + '"';
    var ro = '<span class="shape-ans"><span class="fam-ro">' + esc(row.romaji || '') + '</span></span>';
    if (head) {
      return '<td class="shape-cell fam-head fam-h-' + head[0] + '"><button type="button" class="shape-btn fam-hbtn"' + speak + '>' +
        (head[1] ? '<span class="fam-gen">' + head[1] + '</span>' : '') +
        '<span class="fam-hw" lang="ja">' + esc(word) + '</span>' + (reading !== word ? '<span class="fam-hrd" lang="ja">' + esc(reading) + '</span>' : '') +
        (head[1] ? '' : '<span class="fam-gen">parent</span>') + ro + '</button></td>';
    }
    var marked = person[1] === 'theirs'
      ? tileWord(row.jp).replace(/^お/, '<span class="fam-k">お</span>').replace(/さん$/, '<span class="fam-k">さん</span>') : tileWord(row.jp);
    return '<td class="shape-cell fam-person fam-at-' + person[0] + ' fam-' + person[1] + (person[3] ? ' fam-solo' : '') + '">' +
      '<button type="button" class="shape-btn fam-btn"' + speak + '>' +
      '<span class="fam-pic fam-p-' + person[0] + '" aria-hidden="true"></span>' +
      '<span class="fam-word"><span class="fam-rd" lang="ja"></span>' +
      '<span class="fam-jp" lang="ja">' + marked + '</span></span><span class="fam-none" aria-hidden="true">–</span>' +
      '<span class="fam-en">' + person[2] + '</span>' + ro + '</button></td>';
  }
  // A table with view: "opposites" (Adjectives) shows its words as
  // opposites: each group on a row of its own, the reading over the word
  // and its English. A word with two
  // opposites sits between them (安い 高い 低い). Then "On their own" (the
  // colours, drawn, then the rest, A-Z) -- a header that is the tbody's ::before,
  // so no row is added. The order is CSS (.opp-o*), the list keeps its own.
  var OPP_DRAWN = [['v0111', 'v0112'], ['v0115', 'v0116'], ['v0662', 'v0663'], ['v0670', 'v0671'], ['v0114', 'v0113', 'v0691'],
    ['v0117', 'v0118'], ['v0509', 'v0510'], ['v0692', 'v0693'], ['v0511', 'v0512', 'v0672'], ['v0668', 'v0669'], ['v0518', 'v0519'],
    ['v0522', 'v0673'], ['v0695', 'v0696'], ['v0675', 'v0676'], ['v0529', 'v0677'], ['v0119', 'v0120'], ['v0678', 'v0679'],
    ['v0121', 'v0122'], ['v0513', 'v0514', 'v0515'], ['v0664', 'v0516', 'v0528'], ['v0524', 'v0523', 'v0700'], ['v0525', 'v0667', 'v0666'],
    ['v0517', 'v0685'], ['v1484', 'v1485'], ['v0702', 'v0703'], ['v0665', 'v1013'], ['v0681', 'v1424'], ['v1487', 'v1488'], ['v0526', 'v0687']];
  var OPP_COLOURS = ['v0704', 'v0705', 'v0706', 'v0707'];
  var oppPlace = null;
  function oppositesPlace(id) {
    if (!oppPlace) {
      oppPlace = {};
      var n = 0;
      var put = function (group, kind) {
        group.forEach(function (gid, i) { oppPlace[gid] = { o: ++n, kind: kind, first: i === 0 }; });
      };
      OPP_DRAWN.forEach(function (g) { put(g, 'opp-' + g.length); });
      n++;   // "On their own"
      OPP_COLOURS.forEach(function (gid) { oppPlace[gid] = { o: ++n, kind: 'opp-2', first: false }; });
    }
    return oppPlace[id] || { o: 0, kind: 'opp-solo', first: false };
  }
  function oppositesCell(row) {
    var place = oppositesPlace(row.id);
    var reading = jpReadingOf(row.jp);
    return '<td class="shape-cell opp-cell ' + place.kind + (place.o ? ' opp-o' + place.o : '') + (place.first ? ' opp-first' : '') + '">' +
      '<button type="button" class="shape-btn opp-btn" data-jp-speak="' + esc(jpSpokenOf(row.jp)) + '" aria-label="' + esc(row.english + ', ' + reading) + '">' +
      '<span class="opp-rd" lang="ja"></span>' +
      '<span class="opp-jp" lang="ja">' + tileWord(row.jp) + '</span>' +
      '<span class="opp-en">' + esc(row.english) + '</span>' +
      '<span class="shape-ans"><span class="opp-ro">' + esc(row.romaji || '') + '</span></span></button></td>';
  }
  // A table with view: "day" (Time of Day) shows the day as it goes by:
  // a strip of sky, dawn to night (css/site.css, the tbody's ::before), one
  // column per part of it -- 朝, 昼, 夕方, 晩, 夜 -- and that part's words
  // stacked in its column, so 朝 今朝 毎朝 and 晩 今晩 毎晩 read down as
  // the pattern they are (今 / 毎 tinted). 午前 and 午後 are the axis under
  // the sky; 今 is a pin over the part of the day it is now (data-now on
  // the tbody, set when the table is built), with a line down the sky. Each
  // tile shows its first meaning; a tap plays it, as in every grid, so it
  // carries no speaker. A word that isn't in the day stays in the list.
  var DAY_PLACES = { '朝': [1, 1], '昼': [2, 1], '夕方': [3, 1], '晩': [4, 1], '夜': [5, 1],
    '今朝': [1, 2], '今晩': [4, 2], 'ゆうべ': [5, 2], '毎朝': [1, 3], '毎晩': [4, 3] };
  function dayCell(row) {
    var word = row.jp.map(function (s) { return s.kanji || s.text || ''; }).join('');
    var reading = jpReadingOf(row.jp), place = DAY_PLACES[word];
    var cls = place ? 'day-c' + place[0] + ' day-r' + place[1] : word === '今' ? 'day-now' : word === '午前' ? 'day-am' : word === '午後' ? 'day-pm' : '';
    if (!cls) return '';
    var meaning = String(row.english).split(',')[0];
    var btn = '<button type="button" class="shape-btn day-btn" data-jp-speak="' + esc(jpSpokenOf(row.jp)) + '" aria-label="' + esc(row.english + ', ' + reading) + '">';
    var ro = '<span class="shape-ans"><span class="day-ro">' + esc(row.romaji || '') + '</span></span>';
    if (!place) {
      return '<td class="shape-cell day-cell ' + cls + '">' + btn +
        '<span class="day-aw" lang="ja">' + esc(word) + '</span><span class="day-ard" lang="ja">' + esc(reading) + '</span>' +
        '<span class="day-aen">' + esc(meaning) + '</span>' + ro + '</button></td>';
    }
    var written = place[1] > 1 && /^[今毎]/.test(word) ? '<span class="day-k">' + esc(word.charAt(0)) + '</span>' + esc(word.slice(1)) : esc(word);
    return '<td class="shape-cell day-cell ' + cls + '">' + btn +
      '<span class="day-rd" lang="ja">' + (reading !== word ? esc(reading) : '') + '</span>' +
      '<span class="day-jp" lang="ja">' + written + '</span>' +
      '<span class="day-en">' + esc(meaning) + (row.enNote ? ' <span class="day-note">' + esc(row.enNote) + '</span>' : '') + '</span>' + ro + '</button></td>';
  }
  // The part of the day it is now: 朝 4-9, 昼 10-15, 夕方 16-17, 晩 18-21, 夜 22-3.
  function dayNow() {
    var h = new Date().getHours();
    return ' data-now="' + (h >= 4 && h < 10 ? 1 : h >= 10 && h < 16 ? 2 : h >= 16 && h < 18 ? 3 : h >= 18 && h < 22 ? 4 : 5) + '"';
  }
  // A table with view: "weeks" (Weeks, Months & Years) shows time going
  // by, top to bottom: a column each for week, month and year (a drawing
  // over each), a row each for before last, last, this (now), next and
  // after next, then every. A word sits where it belongs in time; the
  // prefix that makes the pattern is tinted (先, 今, 来, 再来, 毎) and the
  // words that break it (去年, 今年, 一昨年) aren't. The time labels hang off
  // the row's first tile into the 52px first column and the column heads
  // off the this-row's tiles into the top band (css/site.css .tl-*), so no
  // row is added. The tiles are Time of Day's (.day-*). A word that isn't
  // a point in time (しゅうまつ, 一週間) stays in the list.
  var TL_PLACES = {
    '先週': [1, 2, 1], '今週': [1, 3, 1], '来週': [1, 4, 1], '再来週': [1, 5, 2], '毎週': [1, 6, 1],
    '先月': [2, 2, 1], '今月': [2, 3, 1], '来月': [2, 4, 1], '毎月': [2, 6, 1],
    '一昨年': [3, 1, 0], '去年': [3, 2, 0], '今年': [3, 3, 0], '来年': [3, 4, 1], '再来年': [3, 5, 2], '毎年': [3, 6, 1]
  };
  var TL_TIMES = ['before last', 'last', 'this · now', 'next', 'after next', 'every'];
  var TL_HEADS = ['week', 'month', 'year'];
  var TL_FIRST = { 1: '一昨年', 2: '先週', 3: '今週', 4: '来週', 5: '再来週', 6: '毎週' };
  function weeksCell(row) {
    var word = row.jp.map(function (s) { return s.kanji || s.text || ''; }).join('');
    var place = TL_PLACES[word];
    if (!place) return '';
    var reading = jpReadingOf(row.jp);
    var written = place[2] ? '<span class="day-k">' + esc(word.slice(0, place[2])) + '</span>' + esc(word.slice(place[2])) : esc(word);
    var label = TL_FIRST[place[1]] === word ? '<span class="tl-lab tl-lab' + place[1] + '" aria-hidden="true">' + TL_TIMES[place[1] - 1] + '</span>' : '';
    var head = place[1] === 3 ? '<span class="tl-head tl-head' + place[0] + '" aria-hidden="true"><span class="tl-pic"></span>' + TL_HEADS[place[0] - 1] + '</span>' : '';
    return '<td class="shape-cell tl-cell tl-c' + place[0] + ' tl-r' + place[1] + '">' + label + head +
      '<button type="button" class="shape-btn day-btn tl-btn" data-jp-speak="' + esc(jpSpokenOf(row.jp)) + '" aria-label="' + esc(row.english + ', ' + reading) + '">' +
      '<span class="day-rd" lang="ja">' + esc(reading).replace(/ \/ /g, '<br>') + '</span>' +
      '<span class="day-jp" lang="ja">' + written + '</span>' +
      '<span class="day-en">' + esc(String(row.english).split(',')[0]) + '</span>' +
      '<span class="shape-ans"><span class="day-ro">' + esc(row.romaji || '') + '</span></span></button></td>';
  }
  // A table with view: "minutes" (Minutes) shows each minute as a tile in
  // two groups -- 1 to 10, then every five minutes -- its picture a small
  // clock with the minutes filled in as a slice (css/site.css .min-p*, a
  // CSS background), then the reading over the kanji, only the sound that
  // breaks the pattern red (いっぷん, にじゅっぷん; countChange), and its
  // first meaning. 半 sits after 三十分 with half a clock, 何分 after 十分
  // with a question. Each tile's place is its slot (.min-s1 ...); the two
  // group headings are the tbody's ::before / ::after, so no row is added.
  var MIN_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, '何分', 15, 20, 25, 30, '半', 35, 40, 45, 50, 55];
  function minutesCell(row) {
    var writing = row.jp.map(function (s) { return s.kanji || s.text || ''; }).join('');
    var m = /^(\d+) minutes?$/.exec(row.english), minute = m ? parseInt(m[1], 10) : 0;
    var key = writing === '何分' || writing === '半' ? writing : minute, slot = MIN_SLOTS.indexOf(key) + 1;
    if (!slot) return '';
    var reading = jpReadingOf(row.jp);
    var rd = key === '半' ? esc(reading) : countChange(reading, (key === '何分' ? 'なん' : clockNumber(minute)) + 'ふん', 'min-chg');
    return '<td class="shape-cell min-cell min-s' + slot + '"><button type="button" class="shape-btn min-btn" data-jp-speak="' + esc(jpSpokenOf(row.jp)) +
      '" aria-label="' + esc(row.english + ', ' + reading) + '">' +
      '<span class="min-pic min-p' + (key === '何分' ? 'q' : key === '半' ? 'half' : minute) + '" aria-hidden="true"></span>' +
      '<span class="min-rd" lang="ja">' + rd + '</span><span class="min-jp" lang="ja">' + esc(writing) + '</span>' +
      '<span class="min-en">' + esc(String(row.english).split(',')[0]) + '</span>' +
      '<span class="shape-ans"><span class="min-ro">' + esc(row.romaji || '') + '</span></span></button></td>';
  }
  // Shape views are switched off for now: every table opens as its plain
  // list. Their drawings are retired, so the ones that leaned on them
  // (Directions, Family, Minutes, Time of Day, Weeks) would need rework. The views' code below
  // is kept as it was, so turning this back on brings them all back.
  var SHAPE_VIEWS_ON = false;
  function viewOf(t) { return SHAPE_VIEWS_ON && t ? t.view : undefined; }
  // The segment that turns each shape view on, beside List.
  var SHAPE_VIEWS = { calendar: 'Calendar', months: 'Year', counters: 'Grid', clock: 'Clock', kosoado: 'Grid', directions: 'Pictures', family: 'Family', opposites: 'Opposites', day: 'Day', weeks: 'Timeline', minutes: 'Clock' };
  // Which view a shape-view table opens in, per device (raume-table-views:
  // { tableId: "list" }); its shape unless I last chose the list.
  var VIEWS_KEY = 'raume-table-views';
  function storedViews() {
    try { return JSON.parse(localStorage.getItem(VIEWS_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  vocab.tableViewIsShape = function (id) { return storedViews()[id] !== 'list'; };
  vocab.storeTableView = function (id, view) {
    var all = storedViews();
    if (view === 'list') all[id] = 'list'; else delete all[id];
    try { localStorage.setItem(VIEWS_KEY, JSON.stringify(all)); } catch (e) { /* private mode: this session only */ }
  };
  // row.jlpt -- the word's JLPT level (5 = N5 ... 1 = N1), from the widely
  // used Tanos / Waller lists, with an N5 class's own basics (greetings,
  // counters, numbers, dates) counted as N5. A word the lists leave out
  // (most foods, city names) is 0 -- "not on the JLPT lists", said as
  // plainly as a level, never left blank or guessed. On the row it's data
  // for the Level filter and the search's "n4" / "n0" -- never shown on
  // the row or in its panel.
  function jlptLevel(row) {
    var n = Number(row && row.jlpt);
    return n >= 1 && n <= 5 ? n : 0;
  }
  vocab.jlptLevel = jlptLevel;
  function jlptAttr(row) {
    return ' data-jlpt="' + jlptLevel(row) + '"';
  }
  function levelNote(row) {
    var n = jlptLevel(row);
    return '<span class="level-note" data-level="' + n + '"><span class="visually-hidden">(' + (n ? 'JLPT N' + n : 'not on the JLPT lists') + ')</span></span>';
  }
  // row.pattern -- the grammar a sentence row shows ("な-adjective
  // + な + noun"). An explanation, so it waits in the word's panel with the
  // other grammar notes instead of crowding the English under the sentence.
  // Its kanji carry their reading as an infoNote's do; the panel copies the
  // line's markup.
  function patternBadge(row) {
    return row.pattern ? '<span class="pattern-note" data-pattern=""><span class="visually-hidden">' + withFurigana(row.pattern) + '</span></span>' : '';
  }
  // row.infoNote -- a phrase the word lives in (のどがかわく: to get
  // thirsty), or a kanji's other word. It's Japanese, so it never sits in
  // the English column: one plain line in the word's panel (and under a
  // kanji's meaning in its sheet). Every kanji in it carries its reading as
  // {足|た}りる, shown as furigana (withFurigana); the panel copies the line's
  // markup from the hidden span.
  function infoNote(row) {
    return row.infoNote ? '<span class="info-note" data-note=""><span class="visually-hidden">' + withFurigana(row.infoNote) + '</span></span>' : '';
  }
  // forms[0] is the plain/dictionary form, forms[1] the polite (-masu) form --
  // tag each so CSS can tint the two consistently down the Japanese column
  // (each form carries its own speaker + romaji reveal).
  var VERB_FORM_CLASS = ['verb-form-plain', 'verb-form-polite'];
  function verbPairRow(row, view) {
    var jp = row.forms.map(function (f, fi) { return '<div class="verb-form ' + (VERB_FORM_CLASS[fi] || '') + '"><div class="jp-line"><span class="jpword"' + romajiAttr(f.romaji) + '>' + jpGroupedSegments(f.jp) + '</span>' + speakButton(jpSpokenOf(f.jp)) + '</div></div>'; }).join('') + verbNote(row);
    return '<tr data-vocab-id="' + esc(row.id || '') + '"' + jlptAttr(row) + '><td class="jp" lang="ja">' + jp + '</td>' + meaningCell(row.english, row.id, verbBadge(row) + particleChips(row) + verbFormsNote(row) + infoNote(row) + levelNote(row), row.enNote) + '</tr>';
  }
  // A kanji row (the Kanji section): drawn as a tile in a grid -- the
  // character large, its readings and first meaning small under it
  // (css/site.css .vocab-kanji).
  // It stays a real table row so search, hide, print and the Tables
  // directory treat it like any other; its readings ride along hidden, with
  // the .furigana class so search counts them as readings. Tapping the tile
  // opens the detail sheet (kanjiSheetHtml below, js/vocab/interactions.js).
  function kanjiReadingHtml(r) {
    var dot = r.indexOf('.');
    return dot === -1 ? esc(r) : esc(r.slice(0, dot)) + '<span class="kanji-okuri">' + esc(r.slice(dot + 1)) + '</span>';
  }
  // A tile's gloss: the first meaning only ("between, interval" -> "between"),
  // so every tile keeps one short line; a comma inside brackets isn't a split.
  function firstMeaning(english) {
    var depth = 0, s = String(english || '');
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (c === '(') depth++;
      else if (c === ')') depth = Math.max(0, depth - 1);
      else if (c === ',' && !depth) return s.slice(0, i);
    }
    return s;
  }
  function kanjiRow(row) {
    var ch = row.jp[0].kanji;
    // On readings on one line, kun on the next, ・ between readings in a
    // group -- so ジュウ and とお never read as one word. Each reading is
    // one unbreakable piece: a narrow tile wraps between readings, never
    // inside one (すくな / い).
    var sep = '<span class="kanji-sep">・</span>';
    var piece = function (r) { return '<span class="kanji-r">' + kanjiReadingHtml(r) + '</span>'; };
    var on = (row.on || []).map(piece).join(sep), kun = (row.kun || []).map(piece).join(sep);
    var readings = (on ? '<span class="kanji-on">' + on + '</span>' : '') + (kun ? '<span class="kanji-kun">' + kun + '</span>' : '');
    var known = window.RaumeStudy.knownKanji && window.RaumeStudy.knownKanji.isKnown(row.id);
    // Paper has no sheet to tap, so a printed tile also carries what a
    // teacher's kanji handout does: the example word, read and translated,
    // under the meaning (stroke order and count are drawn in at print,
    // printKanjiStrokes).
    var example = row.example ? '<span class="kanji-print-ex"><span class="kanji-print-ex-jp" lang="ja">' + monoRubyHtml(row.example.jp) +
      '</span><span class="kanji-print-ex-en">' + esc(row.example.english) + '</span></span>' : '';
    return '<tr data-vocab-id="' + esc(row.id || '') + '"' + jlptAttr(row) + ' class="kanji-tile' + (known ? ' kanji-known' : '') + '" tabindex="0" aria-haspopup="dialog">' +
      '<td class="jp" lang="ja"><div class="kanji-stack"><span class="jpword kanji-char"' + romajiAttr(row.romaji) + '>' + esc(ch) + '</span>' +
      '<span class="kanji-readings furigana">' + readings + '</span></div></td>' +
      meaningCell(row.english, row.id, '', '', '<span class="kanji-gloss">' + esc(firstMeaning(row.english)) + '</span>', example) + '</tr>';
  }
  function knownButtonHtml(id) {
    var known = window.RaumeStudy.knownKanji && window.RaumeStudy.knownKanji.isKnown(id);
    return '<button type="button" class="ks-known" data-vocab-id="' + esc(id) + '" aria-pressed="' + !!known + '">' +
      '<span class="ks-known-off">Mark as known</span><span class="ks-known-on">' + window.RaumeStudy.shared.CHECK_GLYPH + 'Known</span></button>';
  }
  function rawRow(vocabId) {
    var tables = window.RaumeStudy.data.vocabularyTables || [];
    for (var i = 0; i < tables.length; i++) {
      for (var j = 0; j < tables[i].rows.length; j++) if (tables[i].rows[j].id === vocabId) return tables[i].rows[j];
    }
    return null;
  }
  vocab.rawRow = rawRow;
  // Words in the other tables written with this kanji -- how an N5 kanji
  // actually sticks: through words the reader already knows. Shortest first
  // (the plainest words), every one of them, the sheet's example left out.
  function wordsWithKanji(ch, skipText) {
    var seen = {}, out = [];
    seen[skipText] = true;
    (window.RaumeStudy.data.vocabularyTables || []).forEach(function (t) {
      if (t.tableClass === 'vocab-kanji' || t.tableClass === 'vocab-sentences') return;
      t.rows.forEach(function (row) {
        var jp = row.type === 'verb-pair' ? row.forms[0].jp : row.jp;
        var text = jp ? jpPlain(jp) : '';
        if (text.indexOf(ch) === -1 || seen[text]) return;
        seen[text] = true;
        out.push({ jp: jp, text: text, english: row.english });
      });
    });
    return out.sort(function (a, b) { return a.text.length - b.text.length; });
  }
  function jpPlain(segments) {
    return segments.map(function (seg) { return seg.kanji || seg.text || seg.p || ''; }).join('');
  }
  vocab.wordsWithKanji = wordsWithKanji;
  var CLOSE_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4.5 4.5l9 9M13.5 4.5l-9 9"/></svg>';
  // What an N5 learner hasn't met yet, said the way a teacher would -- one
  // explainer per card, behind the ⓘ on its header (the Settings cards'
  // convention: a row ⓘ in iOS means "details of this item", never "what
  // does this label mean"). Each is an iOS Help list: a term, then one short
  // line -- no title, the header it hangs from already names it
  // (kanjiHelpHtml; js/vocab/interactions.js places the popover). Every
  // kanji in them carries furigana: {漢字|かんじ}.
  var KANJI_HELP = {
    readings: { label: 'Readings', items: [
      ['On’yomi · {音読|おんよ}み', 'From Chinese, in katakana. Mostly in longer words: {富士山|ふじさん}.'],
      ['Kun’yomi · {訓読|くんよ}み', 'The Japanese word, in hiragana: {山|やま}.'],
      ['Okurigana · {送|おく}り{仮名|がな}', 'The lighter kana after a kanji: {見|み}る.'],
      ['Flashcards', 'Any one reading is right.']] },
    writing: { label: 'Writing', items: [
      ['Strokes', 'Top to bottom, left to right, across before down: {十|じゅう}.'],
      ['Radical · {部首|ぶしゅ}', 'The part a dictionary files it under: {亻|にんべん} in {休|やす}む.']] }
  };
  function withFurigana(text) {
    return esc(text).replace(/\{([^|}]+)\|([^}]+)\}/g, function (m, kanji, reading) { return plainRuby(kanji, reading); });
  }
  // A word's furigana as bare rubies, for running text (notes, Help): a
  // reading over each kanji, or one over a word read whole. Takes escaped
  // text; rtAttr goes on each <rt>.
  function plainRuby(kanji, reading, rtAttr) {
    var parts = window.RaumeStudy.data.splitReading(kanji, reading);
    var html = (parts ? Array.from(kanji) : [kanji]).map(function (k, i) {
      return '<ruby>' + k + '<rt' + (rtAttr || '') + '>' + (parts ? parts[i] : reading) + '</rt></ruby>';
    }).join('');
    return parts ? '<span class="jk jk-word">' + html + '</span>' : html;
  }
  vocab.plainRuby = plainRuby;
  function kanjiHelpHtml(vocabId, key) {
    var h = KANJI_HELP[key];
    if (!rawRow(vocabId) || !h) return '';
    return '<dl class="kh-terms" aria-label="' + h.label + '">' + h.items.map(function (p) {
      return '<div class="kh-term"><dt>' + withFurigana(p[0]) + '</dt><dd>' + withFurigana(p[1]) + '</dd></div>';
    }).join('') + '</dl>';
  }
  vocab.kanjiHelpHtml = kanjiHelpHtml;
  function cardHead(key) {
    var label = KANJI_HELP[key].label;
    return '<h3 class="ks-group-head">' + label + '<button type="button" class="ks-info" data-help="' + key +
      '" aria-expanded="false" aria-label="About ' + label.toLowerCase() + '">' + INFO_ICON + '</button></h3>';
  }
  // Each reading's romaji, in the row's own spelling (jū, not juu): the
  // reading is converted, then matched to the authored list by sound.
  function readingRomaji(row, reading) {
    var kr = window.RaumeStudy.kanaRomaji;
    var raw = kr ? kr.toRomaji(reading.replace('.', '')) : '';
    var key = function (r) {
      return String(r).toLowerCase().replace(/[āâ]/g, 'aa').replace(/[īî]/g, 'ii').replace(/[ūû]/g, 'uu')
        .replace(/[ēê]/g, 'ee').replace(/[ōô]/g, 'oo').replace(/ou/g, 'oo');
    };
    var authored = String(row.romaji || '').split(' / ');
    for (var i = 0; i < authored.length; i++) if (key(authored[i]) === key(raw)) return authored[i];
    return raw;
  }
  // One row per reading, the way Contacts lists phone numbers: a small grey
  // kind over the kana, its romaji beside it, and the speaker every word row
  // has -- so a tap always says which reading it plays. Spoken as hiragana
  // (ジュウ -> じゅう), the spelling the prerendered clips are keyed by.
  function kanjiReadingRowHtml(row, kind, reading) {
    var plain = reading.replace('.', '');
    var spoken = window.RaumeStudy.shared.toHiragana(plain);
    return '<div class="ks-row ks-reading"><span class="ks-reading-main"><span class="ks-reading-kind">' +
      (kind === 'on' ? 'on’yomi' : 'kun’yomi') + '</span><span class="ks-reading-val"><span class="ks-reading-kana" lang="ja">' +
      kanjiReadingHtml(reading) + '</span><span class="ks-reading-ro">' + esc(readingRomaji(row, reading)) + '</span></span></span>' +
      '<button type="button" class="jp-speak-btn" data-jp-speak="' + esc(spoken) + '" aria-label="' + esc('Play ' + plain) + '">' + SPEAKER_ICON + '</button></div>';
  }
  // A Writing row: label left, value right; the radical row adds a grey line
  // about *this* kanji's radical when there's something to say.
  function kanjiWritingRowHtml(row, key) {
    var ch = row.jp[0].kanji, rad = row.radical, val, sub = '';
    if (key === 'strokes') val = String(row.strokes);
    else if (rad.r === ch) { val = 'It’s one itself'; sub = 'You’ll spot it inside other kanji.'; }
    else {
      val = '<span class="ks-rad" lang="ja">' + esc(rad.r) + '</span> <span lang="ja">' + esc(rad.name) + '</span> · ' + esc(rad.en);
      if (rad.sortOnly) sub = 'Just for sorting — no need to learn it.';
    }
    var rel = key === 'radical' && !rad.sortOnly ? kanjiSharingPart(row) : [];
    if (rel.length && !sub) sub = 'Other kanji with it:';
    return '<div class="ks-row' + (sub ? ' ks-row-sub' : '') + '"><span class="ks-label">' + (key === 'strokes' ? 'Strokes' : 'Radical') +
      '</span><span class="ks-val">' + val + '</span>' + (sub ? '<span class="ks-sub">' + sub + '</span>' : '') +
      (rel.length ? '<span class="fc-done-tiles ks-rel">' + rel.map(function (k) {
        var r = k.row;
        return '<button type="button" class="fc-done-tile ks-rel-tile" data-rel-id="' + esc(r.id) + '" data-rel-table="' + esc(k.table) + '"><span class="ks-rel-char" lang="ja"><ruby>' +
          esc(r.jp[0].kanji) + '<rt class="furigana">' + esc(r.jp[0].reading) + '</rt></ruby></span><span class="ks-rel-en">' + esc(firstMeaning(r.english)) + '</span></button>';
      }).join('') + '</span>' : '') + '</div>';
  }
  // The other kanji (N5 and N4) filed under the same part -- the way a teacher
  // groups 語 言 話 読 on the board -- in table order. A radical that's
  // only there for sorting (五 under 二) links nothing, and a hidden
  // table's kanji stay out, since a tap opens the kanji's own tile.
  function kanjiSharingPart(row) {
    var out = [];
    (window.RaumeStudy.data.vocabularyTables || []).forEach(function (t) {
      if (t.tableClass !== 'vocab-kanji' || !document.querySelector('#vocabulary .table-section:not(.user-hidden)[data-table="' + t.id + '"]')) return;
      t.rows.forEach(function (r) {
        if (r.id !== row.id && r.radical && !r.radical.sortOnly && r.radical.r === row.radical.r) out.push({ row: r, table: t.id });
      });
    });
    return out;
  }
  // Stroke order, drawn one stroke at a time (css/site.css .so-*): the
  // kanji's outline faint underneath, each stroke drawn in order over it
  // (pathLength=1 lets CSS animate any stroke the same way, no measuring),
  // its number appearing as it starts. Data: data/kanji-strokes.js (KanjiVG).
  function kanjiStrokesHtml(ch) {
    var k = (window.RaumeStudy.data.kanjiStrokes || {})[ch];
    if (!k) return '';
    var guide = '', strokes = '', nums = '';
    k.p.forEach(function (d, i) {
      var n = Math.min(i + 1, 20);
      guide += '<path d="' + esc(d) + '"/>';
      strokes += '<path class="so-s so-' + n + '" pathLength="1" d="' + esc(d) + '"/>';
      nums += '<text class="so-n so-' + n + '" x="' + k.n[i][0] + '" y="' + k.n[i][1] + '">' + (i + 1) + '</text>';
    });
    return '<svg class="so-svg" viewBox="0 0 109 109" role="img" aria-label="' + esc('Stroke order, ' + k.p.length + ' strokes') + '">' +
      '<g class="so-guide">' + guide + '</g><g class="so-strokes">' + strokes + '</g><g class="so-nums">' + nums + '</g></svg>';
  }
  // A teacher's handout reads each kanji of a word on its own -- きょ over
  // 去, ねん over 年 -- so a kanji's example word, printed and in its sheet,
  // shows which reading belongs to which kanji (the tables' shared reading
  // would hide it). A word read only as a whole (二人, ふたり) keeps one
  // reading over all of it.
  function monoRubyHtml(segments) {
    return segments.map(function (seg) {
      return seg.kanji ? '<ruby><rb>' + esc(seg.kanji) + '</rb><rt class="furigana">' + esc(seg.reading) + '</rt></ruby>'
        : esc(seg.text || seg.p || '');
    }).join('');
  }
  // A stroke's number goes beside it, never on or touching a line: from
  // KanjiVG's spot it moves out in widening rings to the nearest place that
  // keeps clear of every stroke (sampled along each path), of the numbers
  // already placed and of the drawing's edge. A dense kanji (場, 験) has no
  // such place for every number at full size, so all of its numbers step
  // down together until each one fits, close by first (SO_FITS: size, reach).
  var SO_CLEAR = 2.3;
  var SO_FITS = [[11, 16], [10, 16], [9, 16], [8, 16], [11, 22], [10, 22], [9, 22], [8, 22], [7, 22]];
  function fitStrokeNumbers(pts, k, vx, vy, size, reach) {
    var placed = [];
    for (var i = 0; i < k.n.length; i++) {
      var hw = 0.31 * size * String(i + 1).length, hh = 0.37 * size;
      var ox = k.n[i][0] + hw, oy = k.n[i][1] - hh, best = null;
      for (var r = 0; r <= reach && !best; r++) {
        for (var a = 0; a < (r ? 24 : 1) && !best; a++) {
          var cx = ox + r * Math.cos(a * Math.PI / 12), cy = oy + r * Math.sin(a * Math.PI / 12);
          if (cx - hw < vx + 1 || cx + hw > vx + 108 || cy - hh < vy + 1 || cy + hh > vy + 108) continue;
          var hit = placed.some(function (o) {
            return Math.abs(o.x - cx) < o.hw + hw + 1 && Math.abs(o.y - cy) < o.hh + hh + 0.6;
          });
          for (var j = 0; j < pts.length && !hit; j += 2) {
            var dx = Math.max(0, Math.abs(pts[j] - cx) - hw), dy = Math.max(0, Math.abs(pts[j + 1] - cy) - hh);
            hit = dx * dx + dy * dy < SO_CLEAR * SO_CLEAR;
          }
          if (!hit) best = { x: cx, y: cy, hw: hw, hh: hh };
        }
      }
      if (!best) return null;
      placed.push(best);
    }
    return placed;
  }
  // The numbers' group, or nothing: a kanji with no room for them prints
  // whole and unnumbered rather than with a number over a stroke.
  function strokeNumbersHtml(probe, k, vx, vy) {
    var pts = [], placed = null, size = 0;
    probe.querySelectorAll('path').forEach(function (el) {
      var len = el.getTotalLength(), steps = Math.ceil(len / 0.8);
      for (var t = 0; t <= steps; t++) { var q = el.getPointAtLength(len * t / steps); pts.push(q.x, q.y); }
    });
    for (var f = 0; f < SO_FITS.length && !placed; f++) {
      size = SO_FITS[f][0];
      placed = fitStrokeNumbers(pts, k, vx, vy, size, SO_FITS[f][1]);
    }
    return placed ? '<g class="kp-n" font-size="' + size + '">' + placed.map(function (o, i) {
      return '<text x="' + o.x.toFixed(1) + '" y="' + o.y.toFixed(1) + '">' + (i + 1) + '</text>';
    }).join('') + '</g>' : '';
  }
  // A printed tile draws its character as a teacher's handout does: every
  // stroke in ink with its number where it starts, and the stroke count
  // under the readings (KanjiVG's, so every kanji has one). Built only when printing
  // (247 tiles of paths the screen never shows), once per tile.
  function printKanjiStrokes() {
    var data = window.RaumeStudy.data.kanjiStrokes;
    var stacks = document.querySelectorAll('.vocab-kanji tr.kanji-tile .kanji-stack:not(.has-print-so)');
    if (!data || !stacks.length) return;
    // KanjiVG sits each glyph where a font would, often off-centre in its
    // box (十 leans left, 一 rides high); a tile centres it on its own
    // strokes, at the one scale every kanji shares. Measured in one
    // off-screen SVG, since a print-only drawing has no box on screen.
    var probe = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    probe.setAttribute('class', 'kanji-so-probe');
    document.body.appendChild(probe);
    stacks.forEach(function (stack) {
      var charEl = stack.querySelector('.kanji-char'), k = charEl && data[charEl.textContent];
      if (!k) return;
      var paths = k.p.map(function (d) { return '<path d="' + esc(d) + '"/>'; }).join('');
      probe.innerHTML = paths;
      var b = probe.getBBox();
      var x = b.width ? +(b.x + b.width / 2 - 54.5).toFixed(1) : 0, y = b.height ? +(b.y + b.height / 2 - 54.5).toFixed(1) : 0;
      var nums = strokeNumbersHtml(probe, k, x, y);
      stack.insertAdjacentHTML('afterbegin', '<svg class="kanji-print-so" viewBox="' + x + ' ' + y + ' 109 109" aria-hidden="true"><g class="kp-s">' + paths + '</g>' + nums + '</svg>');
      stack.insertAdjacentHTML('beforeend', '<span class="kanji-print-count">' + k.p.length + (k.p.length === 1 ? ' stroke' : ' strokes') + '</span>');
      stack.classList.add('has-print-so');
    });
    probe.remove();
  }
  window.addEventListener('beforeprint', printKanjiStrokes);

  // The kanji detail sheet: the character and its meaning, then iOS-style
  // grouped cards -- its readings (one row each: on in katakana, kun in
  // hiragana with the okurigana lighter, romaji beside, a speaker), how it's
  // written (its stroke order drawn, strokes, its radical) -- each card with
  // one ⓘ explainer on its header -- an example word with furigana, and the reader's words that
  // use it (wordsWithKanji, folded away until asked for).
  function kanjiSheetHtml(vocabId) {
    var row = rawRow(vocabId);
    if (!row || row.type !== 'kanji') return '';
    var ch = row.jp[0].kanji;
    // The example reads kanji by kanji, as on paper (monoRubyHtml); the
    // words from my tables keep the tables' shared readings.
    var wordRowHtml = function (jp, english, mono) {
      return '<div class="ks-row ks-example"><span class="' + (mono ? 'ks-example-jp ks-mono' : 'jpword ks-example-jp') + '" lang="ja">' + (mono ? monoRubyHtml(jp) : jpGroupedSegments(jp)) +
        '</span><span class="ks-example-en">' + esc(english) + '</span></div>';
    };
    var drawing = kanjiStrokesHtml(ch);
    var writing = row.strokes || row.radical || drawing
      ? cardHead('writing') + '<div class="ks-card">' +
        (drawing ? '<div class="ks-row ks-so"><div class="ks-so-box">' + drawing + '</div>' +
          '<div class="ks-so-actions"><button type="button" class="ks-replay">Replay</button>' +
          (window.RaumeStudy.kanjiWrite ? '<button type="button" class="ks-write">Write it</button>' : '') + '</div></div>' : '') +
        (row.strokes ? kanjiWritingRowHtml(row, 'strokes') : '') + (row.radical ? kanjiWritingRowHtml(row, 'radical') : '') + '</div>'
      : '';
    var example = row.example
      ? '<h3 class="ks-group-head">Example</h3><div class="ks-card">' + wordRowHtml(row.example.jp, row.example.english, true) + '</div>'
      : '';
    var words = wordsWithKanji(ch, row.example ? jpPlain(row.example.jp) : '');
    var wordsHtml = words.length
      ? '<h3 class="ks-group-head">In your tables</h3><details class="ks-card ks-words"><summary class="ks-row"><span class="ks-label">Words with <span lang="ja">' + esc(ch) + '</span></span>' +
        '<span class="ks-val">' + words.length + '</span><span class="ks-chev">' + CHEVRON_ICON + '</span></summary>' +
        words.map(function (w) { return wordRowHtml(w.jp, w.english); }).join('') + '</details>'
      : '';
    return '<div class="ks-grab" aria-hidden="true"></div>' +
      '<div class="ks-top"><span class="ks-char" lang="ja">' + esc(ch) + '</span>' +
      '<div class="ks-title"><h2 class="ks-meaning" id="kanjiSheetTitle">' + esc(row.english) + '</h2>' +
      (row.enNote ? '<p class="ks-note">' + esc(row.enNote) + '</p>' : row.infoNote ? '<p class="ks-note" lang="ja">' + withFurigana(row.infoNote) + '</p>' : '') + knownButtonHtml(row.id) + '</div>' +
      speakButton(jpSpokenOf(row.jp)) +
      '<button type="button" class="ks-close" aria-label="Close">' + CLOSE_ICON + '</button></div>' +
      cardHead('readings') + '<div class="ks-card">' +
      (row.on || []).map(function (r) { return kanjiReadingRowHtml(row, 'on', r); }).join('') +
      (row.kun || []).map(function (r) { return kanjiReadingRowHtml(row, 'kun', r); }).join('') + '</div>' +
      writing + example + wordsHtml;
  }
  vocab.kanjiSheetHtml = kanjiSheetHtml;
  // isDefault marks the column the table renders sorted by (English) -- it
  // starts active and sorted A-Z; the others start neutral.
  function sortHeader(label, col, isDefault) {
    return '<th>' + label + '<button type="button" class="sort-button' + (isDefault ? ' active' : '') +
      '" data-sort-col="' + col + '" data-sort-dir="' + (isDefault ? 'asc' : '') +
      '" aria-label="Sort ' + esc(label) + '">' + SORT_ICON + '</button></th>';
  }
  var SORT_ICON = '<svg viewBox="0 0 10 14" width="9" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="sc-up" d="M2 5.2 5 2.2l3 3"/><path class="sc-down" d="M2 8.8l3 3 3-3"/></svg>';
  var PRINT_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 6V2.5h8V6"/><rect x="2.5" y="6" width="13" height="7" rx="1.2"/><path d="M5 11.5h8V15.5H5Z"/></svg>';
  var MENU_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="4" cy="9" r="1.45"/><circle cx="9" cy="9" r="1.45"/><circle cx="14" cy="9" r="1.45"/></svg>';
  var CHOOSE_ICON_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="3.5" width="13" height="11" rx="1.5"/><circle cx="6.5" cy="7" r="1.2"/><path d="M15 11.5 11.5 8 5 14"/></svg>';
  var HIDE_TABLE_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 9c1.8-3.2 4.5-4.8 7-4.8s5.2 1.6 7 4.8c-1.8 3.2-4.5 4.8-7 4.8S3.8 12.2 2 9Z"/><circle cx="9" cy="9" r="2"/><path d="M3.5 3.5l11 11"/></svg>';
  var PIN_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 2.5h5M7.2 2.5v4.7L4.8 10v1.2h8.4V10l-2.4-2.8V2.5M9 11.2v4.3"/></svg>';
  var STUDY_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="5.5" width="10" height="9" rx="1.5"/><path d="M5.5 3h8.5a1.5 1.5 0 0 1 1.5 1.5V11"/></svg>';
  function menuItemHtml(icon, label) {
    return '<span class="menu-item-ic" aria-hidden="true">' + icon + '</span><span class="menu-item-tx">' + label + '</span>';
  }
  function byEnglish(a, b) {
    return vocab.compareCellText(String(a.english || ''), String(b.english || ''), 'asc');
  }
  function rowsHtmlFor(rows, view, groupBy) {
    var group = null;
    return rows.map(function (row) {
      var head = '';
      if (groupBy && row[groupBy] !== group) { group = row[groupBy]; head = groupHeadHtml(groupBy, group); }
      return head + (row.type === 'verb-pair' ? verbPairRow(row, view) : row.type === 'kanji' ? kanjiRow(row) : wordRow(row, view));
    }).join('\n    ');
  }
  // A table with groupBy (Verbs: "verbClass") lists its rows group by group
  // -- u-verbs, ru-verbs, irregular verbs, each A-Z -- under an iOS list
  // header row (.row-group-head). Sorting by a column sorts the whole table
  // and hides the headers; a third tap on the column brings the groups back
  // (sortTableFromButton). Only the table's display: ids, cards and the
  // order Library and games use don't change.
  var GROUPS = { verbClass: [['godan', 'u-verbs'], ['ichidan', 'ru-verbs'], ['irregular', 'Irregular verbs']] };
  function groupRank(groupBy, value) {
    var list = GROUPS[groupBy] || [];
    for (var i = 0; i < list.length; i++) if (list[i][0] === value) return i;
    return list.length;
  }
  function groupHeadHtml(groupBy, value) {
    var g = (GROUPS[groupBy] || [])[groupRank(groupBy, value)];
    return g ? '<tr class="row-group-head"><th colspan="2" scope="rowgroup">' + esc(g[1]) + '</th></tr>\n    ' : '';
  }
  // One row's <tr>, for repainting a row in place after its word is edited.
  // `section` (optional) is the table it sits in, for a shape view's cell.
  vocab.rowHtml = function (row, section) {
    var t = section && tableById[section.dataset.table];
    return rowsHtmlFor([row], viewOf(t));
  };
  var CHECK_ICON = window.RaumeStudy.shared.CHECK_GLYPH;
  // Shared table-section markup -- every vocabulary table on the page goes
  // through here so it's structurally identical: same columns, sort controls,
  // print button, furigana markup, and every feature that keys off
  // `.table-section` / `.vocab` (search, print, column visibility, row hiding).
  function sectionMarkup(o) {
    var controls = o.controls || {};
    var hTag = o.section === 'vocabulary' ? 'h3' : 'h2';
    var ctrlParts =['<span class="rows-hidden-status" hidden><span class="rows-hidden-count"></span> · <button type="button" class="show-all-rows">Show all</button></span>'];
    // Secondary actions collapse into a quiet overflow menu so only its icon
    // sits next to the title. Print is a standalone icon on desktop, but on
    // narrow screens the full title takes priority, so print folds into the
    // menu there too (the .print-menu-item copy, CSS-toggled by width) and the
    // standalone icon is hidden.
    var menuItems = [];
    // A Vocabulary table's own screen has no Options (the reference bar steps
    // out there), so its ⋯ leads with Options' Show switches and Cover
    // answers -- a blank-answer sheet to print is set up without going back.
    // Each tick drives the Options switch it names (interactions.js), so the
    // two never disagree.
    if (controls.addTable && o.section === 'vocabulary') {
      [['japanese', 'Japanese'], ['furigana', 'Furigana'], ['romaji', 'Romaji'], ['english', 'English'], ['cover', 'Cover answers']].forEach(function (v) {
        menuItems.push('<button type="button" class="notes-check-item tview-item" role="menuitemcheckbox" aria-checked="false" data-tview="' + v[0] + '">' +
          '<span class="menu-item-check">' + CHECK_ICON + '</span><span class="menu-item-tx">' + v[1] + '</span></button>');
      });
    }
    // Choose icon lives in the menu, not as its own always-visible button on
    // the header, so normal browsing stays clean -- only a table I can
    // actually customise (controls.addTable, i.e. a real table, never a
    // synthetic one like Stats' Studied list) gets it. Reuses
    // .section-icon-btn so the existing delegated click handler
    // (interactions.js) needs no logic change to open the picker from here.
    if (controls.addTable) menuItems.push('<button type="button" class="section-icon-btn" role="menuitem" data-icon-for="' + o.id + '">' + menuItemHtml(CHOOSE_ICON_ICON, 'Choose icon…') + '</button>');
    // A Kanji table has no screen of its own, so its Study lives here; a
    // Vocabulary table's is on its toolbar.
    if (controls.addTable && o.section !== 'vocabulary') menuItems.push('<button type="button" class="table-study-btn" role="menuitem">' + menuItemHtml(STUDY_ICON, 'Study') + '</button>');
    // Pin to top: the table moves into its section's Pinned group. Reads
    // Unpin once it's there (interactions.js syncTableViewItems, on opening).
    if (controls.addTable) menuItems.push('<button type="button" class="pin-table-btn" role="menuitem" data-pin-table="' + o.id + '">' + menuItemHtml(PIN_ICON, 'Pin to top') + '</button>');
    // Hide the whole table from the reference pages -- Customise lists it
    // with a Show button to bring it back.
    if (controls.addTable) menuItems.push('<button type="button" class="hide-table-btn" role="menuitem" data-hide-table="' + o.id + '">' + menuItemHtml(HIDE_TABLE_ICON, 'Hide table') + '</button>');
    // Only fold print into the menu when the menu already exists for other
    // reasons -- a table whose only control is print keeps just the icon.
    if (controls.print && menuItems.length) menuItems.push('<button type="button" class="print-one print-menu-item" role="menuitem" aria-label="Print this table">' + menuItemHtml(PRINT_ICON, 'Print') + '</button>');
    // A Vocabulary table's own screen filters its rows: All / New / Tricky
    // with their counts, one tick, and a class table's lessons
    // (interactions.js refreshTableScreen), from the shared Filter beside
    // its search. Hidden in the list.
    if (controls.addTable && o.section === 'vocabulary') {
      ctrlParts.push('<div class="section-menu bar-capsule tscreen-filter">' + window.RaumeStudy.shared.filterButtonHtml(false) +
        '<div class="section-menu-list" role="menu" hidden>' +
        [['all', 'All'], ['new', 'New'], ['tricky', 'Tricky']].map(function (f) {
          return '<button type="button" class="filter-menu-item" role="menuitemradio" aria-checked="false" data-sfilter="' + f[0] + '">' +
            '<span class="menu-item-check">' + CHECK_ICON + '</span><span class="menu-item-tx">' + f[1] + '</span><span class="filter-menu-n"></span></button>';
        }).join('') + '</div></div>');
    }
    if (menuItems.length) {
      ctrlParts.push('<div class="section-menu">' +
        '<button type="button" class="section-menu-btn" aria-haspopup="true" aria-expanded="false" aria-label="Table options">' + MENU_ICON + '</button>' +
        '<div class="section-menu-list" role="menu" hidden>' + menuItems.join('') + '</div></div>');
    }
    if (controls.print) ctrlParts.push('<button type="button" class="print-one print-icon-btn" aria-label="Print this table">' + PRINT_ICON + '</button>');
    var defaultSort = o.defaultSort !== false;
    var title = tableTitle(o.id, o.title);
    // Calendar | List (Grid | List...), as a segmented control under the
    // title of an open shape-view table (see calendarCell, countersCell,
    // clockCell, kosoadoCell, directionsCell, familyCell, weeksCell).
    // Family adds My family | Someone's family under it.
    var shape = SHAPE_VIEWS[o.view] ? o.view : '', shapeOn = !!shape && vocab.tableViewIsShape(o.id);
    var viewSeg = shape ? '<div class="seg view-seg" role="group" aria-label="View">' +
      '<button type="button" data-view="' + shape + '" aria-pressed="' + shapeOn + '">' + SHAPE_VIEWS[shape] + '</button>' +
      '<button type="button" data-view="list" aria-pressed="' + !shapeOn + '">List</button></div>' : '';
    if (shape === 'family') viewSeg += '<div class="seg fam-seg" role="group" aria-label="Whose family">' +
      '<button type="button" data-fam="mine" aria-pressed="true">My family</button>' +
      '<button type="button" data-fam="theirs" aria-pressed="false">Someone\'s family</button></div>';
    return '<section class="table-section ' + (o.sectionClass || '') + (o.collapsed ? ' collapsed' : '') + (shapeOn ? ' view-shape' : '') +
      '" data-table="' + o.id + '" data-category="' + esc(o.category || '') + '"' + (shape ? ' data-view="' + shape + '"' : '') + (shape === 'family' ? ' data-fam="mine"' : '') +
      (controls.addTable && tableTile(o.id, o.category) ? ' data-tile="' + tableTile(o.id, o.category) + '"' : '') +
      (o.section ? ' data-section="' + esc(o.section) + '"' : '') +
      ' id="table-' + o.id + '">' +
      '<div class="section-head">' +
      // A Vocabulary table's own screen leads with its way back
      // (interactions.js openTableScreen); hidden in the list.
      (controls.addTable && o.section === 'vocabulary' ? '<button type="button" class="fc-back tscreen-back" aria-label="Vocabulary">' + BACK_ICON + '</button>' : '') +
      // Decorative only -- not a control. Changing it lives in the table's
      // "Table options" menu (the Choose icon… item above) instead of an
      // always-visible button here, so it doesn't leak an editing action
      // into normal browsing. Only rendered for a real table (same
      // controls.addTable gate as the menu item) -- a synthetic table like
      // Stats' Studied list has nothing to persist an icon against.
      (controls.addTable ? tableIconSlot(o.id) : '') +
      // Under a Vocabulary category heading (an h2) a table's title is an
      // h3; Kanji has no category headings, so its are h2.
      '<' + hTag + ' class="section-title"><button type="button" class="section-toggle" aria-expanded="' + (o.collapsed ? 'false' : 'true') + '" aria-controls="vocab-' + o.id + '">' +
      '<span class="section-toggle-icon">' + CHEVRON_ICON + '</span>' +
      '<span class="section-title-text" id="secttl-' + o.id + '">' + esc(title) + '</span>' +
      '</button></' + hTag + '>' +
      (controls.addTable && o.section === 'vocabulary' ? tableRingHtml(o.id) : '') +
      '<div class="controls">' + ctrlParts.join('') + '</div></div>' + viewSeg +
      // Paper has no kanji sheet to name the two readings on a tile, so a
      // printed Kanji table says once, under its title, which is which.
      (o.tableClass === 'vocab-kanji' ? '<p class="kanji-print-key">On’yomi in katakana, as read in compounds · kun’yomi in hiragana, as read on its own</p>' : '') +
      // aria-labelledby the visible title so a screen reader announces the table
      // by name ("Cooking Ingredients, table") instead of a bare "table".
      '<table class="vocab' + (o.tableClass ? ' ' + o.tableClass : '') + '" id="vocab-' + o.id + '" aria-labelledby="secttl-' + o.id + '"><thead><tr>' +
      '<th>Japanese</th>' + sortHeader('English', 1, defaultSort) +
      '</tr></thead><tbody' + (shape === 'clock' ? clockNow() : shape === 'day' ? dayNow() : '') + '>\n    ' +
      o.rowsHtml + '\n  </tbody></table></section>';
  }
  // Mastery ring on a Vocabulary table's row: how much of the table I know,
  // like an Activity ring -- known green, then tricky amber, then the words
  // I'm still learning in a pale green, on a grey track (not studied yet).
  // The counts come from interactions.js (refreshKnownRows, the same test
  // as the row washes) into vocab.tableProgress; a re-render reuses them, so
  // building a section never recounts cards. Hidden until there's anything
  // to show (no flashcards and nothing marked known).
  var BACK_ICON = '<svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.5 3.5 6 9l5.5 5.5"/></svg>';
  var RING_R = 7.5, RING_C = 2 * Math.PI * RING_R;
  vocab.tableProgress = {};
  function ringArc(cls, from, len) {
    if (len <= 0) return '';
    return '<circle class="' + cls + '" cx="10" cy="10" r="' + RING_R + '" stroke-dasharray="' +
      (len * RING_C).toFixed(2) + ' ' + RING_C.toFixed(2) + '" stroke-dashoffset="' + (-from * RING_C).toFixed(2) + '"/>';
  }
  function ringLabel(p) {
    var parts = [p.known + ' of ' + p.total + ' known'];
    if (p.tricky) parts.push(p.tricky + ' tricky');
    if (p.learning) parts.push(p.learning + ' learning');
    return parts.join(', ');
  }
  function ringInner(p) {
    var n = p.total || 1, k = p.known / n, t = p.tricky / n, l = p.learning / n;
    return '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><g transform="rotate(-90 10 10)">' +
      '<circle class="ring-track" cx="10" cy="10" r="' + RING_R + '"/>' +
      ringArc('ring-known', 0, k) + ringArc('ring-tricky', k, t) + ringArc('ring-learning', k + t, l) +
      '</g></svg>';
  }
  vocab.ringInner = ringInner; // the Dashboard's rings, the same drawing larger
  function tableRingHtml(id) {
    var p = vocab.tableProgress[String(id)];
    return p && p.total ? '<span class="table-ring" role="img" data-key="' + [p.total, p.known, p.tricky, p.learning].join() +
      '" aria-label="' + ringLabel(p) + '">' + ringInner(p) + '</span>'
      : '<span class="table-ring" role="img" hidden></span>';
  }
  // Repaint one row's ring in place; nothing happens when its counts haven't
  // changed (a review touches one word, so most rings stay as they are).
  vocab.setTableRing = function (section, p) {
    var el = section.querySelector(':scope > .section-head > .table-ring');
    if (!el) return;
    var key = p ? [p.total, p.known, p.tricky, p.learning].join() : '';
    if (el.dataset.key === key) return;
    el.dataset.key = key;
    if (!p) { el.hidden = true; el.removeAttribute('aria-label'); el.innerHTML = ''; return; }
    el.innerHTML = ringInner(p);
    el.setAttribute('aria-label', ringLabel(p));
    el.hidden = false;
  };
  // Sentence tables (my own, see js/vocab/custom-vocab.js) keep their
  // authored order -- a run of sentences reads in the order it was written.
  // Kanji tables keep theirs too: 一 二 三 in order, not eight, five, four.
  // So does a table marked `ordered` -- a sequence taught in its own order
  // (ひとつ ふたつ みっつ, おととい きのう きょう, これ それ あれ), which
  // A-Z by English would scramble.
  function isAuthored(t) {
    return t.tableClass === 'vocab-sentences' || t.tableClass === 'vocab-kanji' || !!t.ordered;
  }
  function renderTable(t) {
    tableById[t.id] = t;
    return sectionMarkup({
      id: t.id, title: t.title, category: t.category, section: sectionOf(t.category), tableClass: t.tableClass,
      rowsHtml: '', view: viewOf(t),
      controls: { addTable: true, print: true },
      sectionClass: 'page-hidden rows-pending', collapsed: true, defaultSort: !isAuthored(t) && !t.groupBy
    });
  }
  // A table's rows are built the first time it opens -- or a search shows
  // it, or it's printed -- not at load: all ~1500 rows up front were 2 MB
  // of markup and ~40k elements on every launch, nearly all of it in
  // tables nobody opened. Until then its section is .rows-pending with an
  // empty tbody, and search, the level filter and the row washes read the
  // data (tableRows, rowSearchText) instead. Once built, a table keeps its
  // rows; renderAllTables starts every table over but the open one.
  var tableById = {}, orderCache = {}, builtHooks = [];
  var drawnRows = new WeakMap(); // tbody -> the row data it shows (patchRows)
  function tableRows(id) {
    var t = tableById[id];
    if (!t) return [];
    return orderCache[id] || (orderCache[id] = isAuthored(t) ? t.rows.slice() : t.groupBy ? t.rows.slice().sort(function (a, b) {
      return groupRank(t.groupBy, a[t.groupBy]) - groupRank(t.groupBy, b[t.groupBy]) || byEnglish(a, b);
    }) : t.rows.slice().sort(byEnglish));
  }
  vocab.tableRows = tableRows;
  // The data changed under the tables (a word edit, a sync): orders and
  // anything derived from the rows are worked out afresh.
  var dataHooks = [];
  vocab.onRowDataChange = function (fn) { dataHooks.push(fn); };
  vocab.rowDataChanged = function () {
    orderCache = {};
    dataHooks.forEach(function (fn) { fn(); });
  };
  function ensureRows(section) {
    if (!section || !section.classList.contains('rows-pending')) return false;
    section.classList.remove('rows-pending');
    var tbody = section.querySelector('tbody');
    if (!tbody) return false;
    var t = tableById[section.dataset.table];
    var rows = tableRows(section.dataset.table);
    tbody.innerHTML = rowsHtmlFor(rows, viewOf(t), t && t.groupBy);
    for (var i = 0; i < tbody.rows.length; i++) tbody.rows[i].dataset.originalIndex = i;
    drawnRows.set(tbody, rows);
    // What a row's state says about it (known / tricky wash, level filter,
    // hidden columns, its flashcard toggle) is applied by whoever owns it.
    builtHooks.forEach(function (fn) { fn(section); });
    return true;
  }
  vocab.ensureRows = ensureRows;
  // The open table catches up with its data in place: a word that reads the
  // same keeps its row, only new, changed and gone ones are touched, in the
  // order the table is sorted now.
  function patchRows(section) {
    var table = section.querySelector('table.vocab'), tbody = table.querySelector('tbody');
    var t = tableById[section.dataset.table], view = viewOf(t), rows = tableRows(section.dataset.table);
    var was = {}, have = {}, heads = {}, group = null, list = [];
    (drawnRows.get(tbody) || []).forEach(function (r) { was[r.id] = r; });
    Array.prototype.forEach.call(tbody.rows, function (tr) {
      if (tr.dataset.vocabId) have[tr.dataset.vocabId] = tr;
      else heads[tr.textContent] = tr;
    });
    function build(html) {
      var tmp = document.createElement('tbody');
      tmp.innerHTML = html;
      return tmp.firstElementChild;
    }
    rows.forEach(function (row) {
      if (t.groupBy && row[t.groupBy] !== group) {
        group = row[t.groupBy];
        var head = build(groupHeadHtml(t.groupBy, group));
        if (head) list.push(heads[head.textContent] || head);
      }
      var old = have[row.id], before = was[row.id], html = rowsHtmlFor([row], view);
      if (old && before && (before === row || rowsHtmlFor([before], view) === html)) { list.push(old); return; }
      var tr = build(html);
      if (old) ['revealed', 'en-shown'].forEach(function (c) { tr.classList.toggle(c, old.classList.contains(c)); });
      list.push(tr);
    });
    list.forEach(function (tr, i) { tr.dataset.originalIndex = i; });
    drawnRows.set(tbody, rows);
    // Sorted by a tap: Z-A, or A-Z on a table that has its own order.
    var sort = table.querySelector('.sort-button.active');
    if (sort && (sort.dataset.sortDir === 'desc' || t.groupBy || isAuthored(t))) {
      var isHead = function (tr) { return tr.classList.contains('row-group-head'); };
      list = list.filter(isHead).concat(vocab.sortRows(list.filter(function (tr) { return !isHead(tr); }), Number(sort.dataset.sortCol), sort.dataset.sortDir));
    }
    var keep = new Set(list);
    Array.prototype.slice.call(tbody.rows).forEach(function (tr) { if (!keep.has(tr)) tr.remove(); });
    var at = tbody.firstElementChild;
    list.forEach(function (tr) {
      if (tr === at) at = at.nextElementSibling;
      else tbody.insertBefore(tr, at);
    });
    builtHooks.forEach(function (fn) { fn(section); });
  }
  vocab.onRowsBuilt = function (fn) { builtHooks.push(fn); };
  vocab.buildAllRows = function (sections) {
    Array.prototype.forEach.call(sections || document.querySelectorAll('#vocabulary .table-section.rows-pending'), ensureRows);
  };
  // What search reads off a row, from the data -- exactly the text its
  // markup shows (jpCell / verbPairRow / kanjiRow / meaningCell above):
  // kanji = the Japanese without furigana, furigana = the readings over
  // kanji, and per form that carries a romaji reveal (.jpword[data-romaji],
  // in order) its reading (kana + furigana), its writing (kana + kanji) and
  // the romaji. english is the meaning with its grey note after a space.
  function segWriting(segs) { return segs.map(function (s) { return s.kanji || s.text || s.p || ''; }).join(''); }
  function segReading(segs) { return segs.map(function (s) { return s.kanji ? s.reading || '' : s.text || s.p || ''; }).join(''); }
  function segFurigana(segs) { return segs.map(function (s) { return s.kanji ? s.reading || '' : ''; }).join(''); }
  vocab.rowSearchText = function (row) {
    var english = String(row.english || '');
    if (row.type === 'kanji') {
      var ch = row.jp[0].kanji;
      var okuri = function (r) { return String(r).replace('.', ''); };
      return {
        kanji: ch, furigana: (row.on || []).map(okuri).join('・') + (row.kun || []).map(okuri).join('・'),
        forms: row.romaji ? [{ romaji: row.romaji, reading: ch, writing: ch }] : [],
        english: english, kanjiTile: true
      };
    }
    var forms = row.type === 'verb-pair' ? row.forms : [{ jp: row.jp, romaji: row.romaji }];
    return {
      kanji: forms.map(function (f) { return segWriting(f.jp); }).join(''),
      furigana: forms.map(function (f) { return segFurigana(f.jp); }).join(''),
      forms: forms.filter(function (f) { return f.romaji; }).map(function (f) {
        return { romaji: f.romaji, reading: segReading(f.jp), writing: segWriting(f.jp) };
      }),
      english: english + (row.enNote ? ' ' + row.enNote : ''),
      kanjiTile: false
    };
  };
  // Build a standard vocabulary table section from an arbitrary set of rows
  // (raw data/vocabulary.js row objects). Stats' Studied and Mastered
  // use it so those lists are real, sortable, printable tables rather than
  // a bespoke component.
  vocab.buildVocabSection = function (config) {
    var rows = (config.rows || []).filter(Boolean);
    var ordered = rows.slice().sort(byEnglish);
    return sectionMarkup({
      id: config.id, title: config.title, category: config.category || '', tableClass: config.tableClass,
      rowsHtml: rowsHtmlFor(ordered),
      controls: config.controls || { print: true },
      sectionClass: config.sectionClass || ''
    });
  };

  var CHEVRON_ICON = window.RaumeStudy.shared.chevron("down");
  // Empty icon slot -- a quiet "+", "click to choose". A dashed square here read
  // as an unchecked checkbox, worst as a column of them on the Customise page.
  // Filled slots render the chosen icon (js/vocab/icons.js) or an uploaded
  // image instead.
  var EMPTY_ICON = '<svg class="si" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5.5v13M5.5 12h13"/></svg>';
  // Every shipped table starts with an icon so a list of tables reads as a set
  // of distinct rows rather than a wall of titles; a reader's own pick (Choose
  // icon…) always wins, and a table of their own has none until they choose one.
  var DEFAULT_TABLE_ICONS = {
    0: 'list', 1: 'coffee', 2: 'egg', 3: 'apple', 4: 'microwave', 5: 'soup',
    6: 'sparkles', 7: 'zap', 8: 'hash', 9: 'quote', 10: 'beef', 11: 'cup',
    12: 'cookie', 13: 'carrot', 14: 'signpost', 15: 'shopping-bag', 16: 'train',
    17: 'toilet', 18: 'washer', 19: 'bed', 20: 'tag', 21: 'recycle',
    22: 'utensils', 23: 'hand', 24: 'calendar', 25: 'moon', 26: 'grid',
    27: 'sun', 28: 'hourglass', 29: 'alarm', 30: 'clock', 31: 'watch',
    32: 'help', 33: 'map-pin', 34: 'users', 35: 'user', 36: 'cloud', 37: 'building',
    38: 'calculator', 39: 'cake', 40: 'wallet',
    41: 'hash', 42: 'calendar', 43: 'users', 44: 'compass', 45: 'mountain', 46: 'zap', 47: 'sparkles',
    48: 'shopping-bag', 49: 'bus', 50: 'signpost', 51: 'home', 52: 'utensils', 53: 'smile',
    54: 'box', 55: 'dice', 56: 'paw', 57: 'hand', 58: 'globe', 59: 'message', 62: 'quote',
    63: 'graduation', 64: 'briefcase', 65: 'languages', 66: 'shirt', 67: 'arrow-right', 69: 'leaf', 80: 'lightbulb', 81: 'crown',
    70: 'heart', 71: 'sun', 72: 'building', 73: 'fish', 74: 'palette', 75: 'book', 76: 'briefcase', 77: 'car',
    78: 'hammer', 79: 'lightbulb'
  };
  // The icon a table shows: the reader's pick, else the shipped default, else --
  // for a table of their own -- one suggested from its name (see icons.suggest),
  // falling back to a bookmark. A synthetic table with no name has none.
  function tableIconValue(id) {
    var tc = window.RaumeStudy.tableCustom;
    var chosen = tc ? tc.iconOf(id) : '';
    if (chosen) return chosen;
    if (DEFAULT_TABLE_ICONS[id]) return DEFAULT_TABLE_ICONS[id];
    var ic = window.RaumeStudy.icons;
    var name = tableTitle(id, dataTitleOf(id));
    return ic && name ? (ic.suggest(name) || 'bookmark') : '';
  }
  function dataTitleOf(id) {
    var all = window.RaumeStudy.data && window.RaumeStudy.data.vocabularyTables || [];
    for (var i = 0; i < all.length; i++) if (String(all[i].id) === String(id)) return all[i].title;
    return '';
  }
  vocab.tableIconValue = tableIconValue;
  // The tile colour key for a table (icons.colors): the reader's pick, else its
  // content category's hue, else the hue of its icon's group (an apple table is
  // green, a plane table teal). "" means the plain section tone.
  var CATEGORY_TILE = {
    'Food & Kitchen': 'green', 'World': 'orange', 'Numbers & Counting': 'blue',
    'Time & Calendar': 'indigo', 'Word Types': 'purple', 'Small Words': 'purple', 'Around Town': 'teal',
    'People & Daily Life': 'clay', 'N5 Kanji': 'amber', 'N4 Kanji': 'clay'
  };
  function tableTile(id, category) {
    var tc = window.RaumeStudy.tableCustom, ic = window.RaumeStudy.icons;
    var chosen = tc ? tc.colorOf(id) : '';
    if (chosen && ic && ic.hasColor(chosen)) return chosen;
    if (CATEGORY_TILE[category]) return CATEGORY_TILE[category];
    return ic ? ic.groupColor(tableIconValue(id)) : '';
  }
  vocab.tableTile = tableTile;
  // The name to show for a table: the reader's custom name (Customise page) if
  // they've set one, otherwise the name shipped in the dataset. Used everywhere
  // a table is labelled -- section header, table directory, Practice.
  function tableTitle(id, fallback) {
    var tc = window.RaumeStudy.tableCustom;
    var custom = tc ? tc.nameOf(id) : '';
    return custom || fallback || '';
  }
  vocab.tableTitle = tableTitle;
  // Just the inner glyph -- shared by the section header button and the
  // table-directory rows so a chosen icon shows everywhere the table does.
  function tableIconGlyph(id) {
    var v = tableIconValue(id);
    var svg = v && window.RaumeStudy.icons ? window.RaumeStudy.icons.render(v) : '';
    return svg || EMPTY_ICON;
  }
  function tableIconSlot(id) {
    var v = tableIconValue(id);
    return '<span class="section-icon' + (v ? '' : ' section-icon-empty') + '">' + tableIconGlyph(id) + '</span>';
  }
  vocab.tableIconGlyph = tableIconGlyph;
  // Reorder `items` to honour a reader's custom sequence: anything named in
  // `customList` comes first, in that order; everything else keeps its prior
  // (A-Z) order after them. Array.sort is stable, so the untouched tail holds.
  function applyCustomOrder(items, customList, keyFn) {
    if (!customList || !customList.length) return items;
    var pos = Object.create(null);
    customList.forEach(function (k, i) { pos[k] = i; });
    var at = function (x) { var k = keyFn(x); return k in pos ? pos[k] : Infinity; };
    return items.slice().sort(function (a, b) {
      var pa = at(a), pb = at(b);
      // Two unlisted items (both Infinity) compare equal -- never `Infinity -
      // Infinity` (NaN), which is undefined behaviour in a sort comparator.
      return pa === pb ? 0 : pa - pb;
    });
  }
  // Category names for a section, A-Z then shuffled by the reader's custom
  // category order (Customise page). `section` may be omitted (no custom order).
  // Kanji levels come in the order a learner meets them, N5 before N4.
  function orderedCategoryNames(names, section) {
    var sorted = names.slice().sort(function (a, b) {
      var ka = KANJI_CATEGORY.exec(a), kb = KANJI_CATEGORY.exec(b);
      if (ka && kb) return kb[1] - ka[1];
      return window.RaumeStudy.shared.compareText(a, b);
    });
    var tc = window.RaumeStudy.tableCustom;
    var custom = tc && section ? tc.categoryOrder(section) : null;
    return applyCustomOrder(sorted, custom, function (x) { return x; });
  }
  // Tables within a category, A-Z by (display) title then shuffled by the
  // reader's custom table order for that category. The kanji themes keep
  // their authored order (N5: numbers, time, people, places, nature, verbs,
  // adjectives) -- the order a learner meets them in.
  function orderTables(categoryName, tables) {
    var sorted = tables.slice().sort(isKanjiCategory(categoryName)
      ? function (a, b) { return a.id - b.id; }
      : function (a, b) { return window.RaumeStudy.shared.compareText(tableTitle(a.id, a.title), tableTitle(b.id, b.title)); });
    var tc = window.RaumeStudy.tableCustom;
    var custom = tc ? tc.tableOrder(categoryName) : null;
    return applyCustomOrder(sorted, custom, function (t) { return String(t.id); });
  }
  vocab.orderedCategoryNames = orderedCategoryNames;
  vocab.orderTables = orderTables;
  // Group tables by category, honouring the reader's custom category/table
  // order for `section` (falls back to A-Z). Used to lay out #vocabulary and
  // the table directory. Pinned tables leave their category for a Pinned
  // group of their own, first, in the order I pinned them; a category they
  // leave empty stays in the list with no tables, its heading hidden.
  var PINNED = '__pinned-';
  function pinnedAt(id) {
    var tc = window.RaumeStudy.tableCustom;
    return tc ? tc.pinnedAt(id) : 0;
  }
  function groupByCategory(tables, section) {
    var byName = {}, pinned = [];
    tables.forEach(function (t) {
      var name = t.category || 'Tables';
      if (!byName[name]) byName[name] = [];
      (pinnedAt(t.id) ? pinned : byName[name]).push(t);
    });
    var groups = orderedCategoryNames(Object.keys(byName), section).map(function (name) {
      return { name: name, label: name, tables: orderTables(name, byName[name]) };
    });
    if (pinned.length) {
      pinned.sort(function (a, b) { return pinnedAt(a.id) - pinnedAt(b.id); });
      groups.unshift({ name: PINNED + section, label: 'Pinned', tables: pinned });
    }
    return groups;
  }
  // The heading a table sits under: its category, or Pinned.
  vocab.groupOf = function (section) {
    return pinnedAt(section.dataset.table) ? PINNED + section.dataset.section : section.dataset.category || '';
  };
  // The four-item top navigation: the two reference sections, Library and
  // Practice. Fixed -- it never changes with the data.
  function renderNav() {
    return '<a class="site-nav-link" href="#vocabulary" data-section="vocabulary">Vocabulary</a>' +
      '<a class="site-nav-link" href="#kanji" data-section="kanji">Kanji</a>' +
      '<a class="site-nav-link" href="#notes" data-page="notes">Library</a>' +
      '<a class="site-nav-link" href="#practice" data-page="flashcards">Practice</a>';
  }
  // The internal table index: a visual directory that stands in for a
  // redundant page heading. Closed, it's one small control (showing the
  // table I'm currently on); open, it lays out the whole active section
  // at once -- every category, every table, nothing to expand -- linked to
  // #table-N. One panel per section; showSection reveals the active one.
  // Panels with more than a handful of tables are marked --wide so CSS flows
  // them into two columns.
  function renderTableIndex(tables) {
    var bySection = { vocabulary: [], kanji: [] };
    tables.forEach(function (t) { bySection[sectionOf(t.category)].push(t); });
    var panels = SECTION_ORDER.map(function (sec) {
      var groups = groupByCategory(bySection[sec], sec).filter(function (g) { return g.tables.length; });
      var multiCat = groups.length > 1;
      var wide = bySection[sec].length > 5;
      var body = groups.map(function (g) {
        var links = g.tables.map(function (t) {
          var tile = tableTile(t.id, t.category);
          return '<a href="#table-' + t.id + '" data-target="' + t.id + '"' + (tile ? ' data-tile="' + tile + '"' : '') + ' role="menuitem">' +
            '<span class="tindex-count" title="' + t.rows.length + ' entries">' + t.rows.length + '</span>' +
            (tableIconValue(t.id) ? '<span class="tindex-icon">' + tableIconGlyph(t.id) + '</span>' : '') +
            '<span class="tindex-tname">' + esc(tableTitle(t.id, t.title)) + '</span></a>';
        }).join('');
        // Multi-category sections (Vocabulary) get a quiet, non-interactive
        // category label above each group; a single-category section is a
        // plain list that flows freely across the columns.
        if (multiCat) {
          return '<div class="tindex-cat-group">' +
            '<p class="tindex-cat">' +
            '<span class="tindex-count" title="' + g.tables.length + ' tables">' + g.tables.length + '</span>' +
            '<span class="tindex-cat-name">' + esc(g.label) + '</span></p>' +
            '<div class="tindex-cat-items">' + links + '</div></div>';
        }
        return '<div class="tindex-list">' + links + '</div>';
      }).join('');
      return '<div class="tindex-panel' + (sec === 'vocabulary' ? '' : ' page-hidden') +
        (wide ? ' tindex-panel--wide' : '') +
        '" data-section="' + sec + '" role="menu">' + body + '</div>';
    }).join('');
    // A permanent button in the sticky search bar (not a row of its own that
    // came and went as tables opened, shoving the page down): the word
    // "Tables", as an iOS text bar button.
    return '<button type="button" class="tindex-trigger"' + (document.body.classList.contains('is-searching') ? ' disabled' : '') + ' aria-haspopup="true" aria-expanded="false" aria-controls="tindexMenu" title="Jump to a table">' +
      '<span class="tindex-trigger-label">Tables</span></button>' +
      '<div class="tindex-menu" id="tindexMenu" hidden>' +
      // Decorative only -- a native bottom-sheet grab handle, shown by CSS
      // only in the mobile bottom-sheet layout (desktop's dropdown has
      // nothing to grab).
      '<div class="tindex-grab" aria-hidden="true"></div>' + panels + '</div>' +
      '<div class="tindex-scrim"></div>';
  }
  // A Vocabulary category's name as its fold button reads it.
  function catLabel(name, n) { return name + ', ' + n + (n === 1 ? ' table' : ' tables'); }
  // The header folds its whole group away (interactions.js applyCategoryFolds)
  // -- the chevron at its trailing edge, as in an iOS sidebar section.
  function catHeadingHtml(g, sec) {
    return '<h2 class="cat-heading page-hidden" data-section="' + sec + '" data-category="' + esc(g.name) + '">' +
      // Named in full on the button ("Around Town, 8 tables"): a count
      // span's own aria-label isn't read, so the heading ran together
      // as "Around Town8".
      '<button type="button" class="cat-fold" aria-expanded="true" aria-label="' + esc(catLabel(g.label, g.tables.length)) + '">' +
      '<span class="cat-heading-name">' + esc(g.label) + '</span>' +
      '<span class="cat-heading-count' + (g.tables.length === 1 ? ' is-one' : '') + '" aria-hidden="true">' + g.tables.length + '</span>' +
      '<span class="cat-fold-icon">' + CHEVRON_ICON + '</span></button></h2>';
  }
  // Assemble #vocabulary: every table, grouped section -> category -> table
  // (categories and tables alphabetical). A section of several categories
  // (Vocabulary; Kanji, N5 then N4) carries a quiet, foldable category
  // sub-heading before each of its groups. Headings and sections all start
  // page-hidden; routing (interactions.js -> showSection) reveals one section
  // at a time.
  function renderAll(tables) {
    var bySection = { vocabulary: [], kanji: [] };
    tables.forEach(function (t) { bySection[sectionOf(t.category)].push(t); });
    var html = '';
    SECTION_ORDER.forEach(function (sec) {
      var groups = groupByCategory(bySection[sec], sec);
      groups.forEach(function (g) {
        if (groups.length > 1) html += catHeadingHtml(g, sec);
        g.tables.forEach(function (t) { html += renderTable(t) + '\n'; });
      });
    });
    return html;
  }

  var host = document.getElementById('vocabulary');
  var navHost = document.getElementById('siteNav');
  var indexHost = document.getElementById('tableIndex');
  var vocabularyTables = window.RaumeStudy.data.vocabularyTables;

  // Merge the reader's own rows/tables into the dataset before the first
  // render (js/vocab/custom-vocab.js, loaded just above this file). Guest
  // custom vocab is in localStorage and available synchronously; signed-in
  // custom vocab arrives later from Supabase and triggers renderAllTables()
  // below once it syncs.
  function mergeCustomVocab() {
    var cv = window.RaumeStudy.customVocab;
    if (cv && cv.applyToDataset) cv.applyToDataset();
    // ...and the reader's edits to built-in words (js/vocab/word-edits.js).
    var we = window.RaumeStudy.wordEdits;
    if (we && we.applyToDataset) we.applyToDataset();
  }
  // Puts the page's headings and sections in order round the one whose screen
  // is open, which never leaves the page: moved, it would lose its scroll,
  // and its search field the keyboard.
  function placeAround(open, els) {
    var i = els.indexOf(open);
    els.slice(0, Math.max(i, 0)).forEach(function (el) { host.insertBefore(el, open); });
    els.slice(i + 1).forEach(function (el) { host.appendChild(el); });
  }
  // A re-paint of #vocabulary from the current dataset, whenever my own words
  // change: edited here, in another window, or synced from the account. It's
  // a change of data, not a move to another page, so a table whose screen is
  // open stays as it is (filter, search, sort, scroll) and only its rows
  // catch up. Every other section is rebuilt, closed.
  function renderAllTables() {
    if (!host || !vocabularyTables) return;
    var open = vocab.openTableSection && vocab.openTableSection();
    var awaited = vocab.awaitedTable && vocab.awaitedTable();
    mergeCustomVocab();
    tableById = {};
    vocab.rowDataChanged();
    var fresh = document.createElement('div');
    fresh.innerHTML = renderAll(vocabularyTables);
    var els = Array.prototype.slice.call(fresh.children);
    var twin = open && els.filter(function (el) { return el.dataset.table === open.dataset.table && el.dataset.section === open.dataset.section; })[0];
    if (twin) {
      els[els.indexOf(twin)] = open;
      Array.prototype.slice.call(host.children).forEach(function (el) { if (el !== open) el.remove(); });
      placeAround(open, els);
    } else {
      host.textContent = '';
      els.forEach(function (el) { host.appendChild(el); });
    }
    if (indexHost) { indexHost.innerHTML = renderTableIndex(vocabularyTables); lastIndexHtml = null; }
    if (twin) {
      open.dataset.category = twin.dataset.category;
      if (twin.dataset.tile) open.dataset.tile = twin.dataset.tile; else delete open.dataset.tile;
      open.querySelector('.section-title-text').textContent = twin.querySelector('.section-title-text').textContent;
      // My table turned into a list of sentences, or back.
      var table = open.querySelector('table.vocab'), now = twin.querySelector('table.vocab');
      if (table.classList.contains('vocab-sentences') !== now.classList.contains('vocab-sentences')) {
        table.className = now.className;
        table.querySelector('thead').replaceWith(now.querySelector('thead'));
      }
      vocab.keepTableScreen(function () { patchRows(open); });
      return;
    }
    // Every freshly rendered section starts .page-hidden. If the reader is
    // currently on a vocabulary section, re-run routing to reveal it again;
    // if they're on Flashcards / Customise / Help, leave the rebuilt DOM
    // hidden -- normal routing reveals it when they navigate back.
    var active = document.body.dataset.activeSection;
    if (active && vocab.showSection) vocab.showSection(active, { fromRoute: true });
    if (awaited) vocab.openAwaitedTable(awaited);
  }
  vocab.renderAllTables = renderAllTables;

  if (host && vocabularyTables) {
    mergeCustomVocab();
    host.innerHTML = renderAll(vocabularyTables);
    if (navHost) navHost.innerHTML = renderNav();
    if (indexHost) { indexHost.innerHTML = renderTableIndex(vocabularyTables); lastIndexHtml = null; }
  }

  // Re-sequence the already-rendered #vocabulary headings/sections and rebuild
  // the table directory to match the current custom order (Customise page).
  // No re-render -- existing section nodes keep their expand/collapse state,
  // hidden rows, and sort. Called by interactions.js after an order change and
  // on section navigation.
  // A table the reader hid (Customise / the table's ⋯ menu) drops out of
  // the reference entirely: its section is marked .user-hidden and parked at
  // the very end of the page -- so it never sits between two visible rows
  // and breaks their shared rounded card -- a category whose tables are all
  // hidden loses its heading, the heading's count only counts what shows,
  // and the Tables directory leaves it out.
  function isUserHidden(id) {
    var tc = window.RaumeStudy.tableCustom;
    return !!(tc && tc.isHidden && tc.isHidden(id));
  }
  function reflowLayout() {
    if (!host || !vocabularyTables) return;
    var bySection = { vocabulary: [], kanji: [] };
    vocabularyTables.forEach(function (t) { bySection[sectionOf(t.category)].push(t); });
    var ordered = [], parked = [];
    // Headings and sections are the host's direct children -- look them up
    // from one pass over those, not an attribute query per table, which has
    // to search every row of every table.
    var sectionById = {}, headingByCat = {};
    Array.prototype.forEach.call(host.children, function (el) {
      if (el.classList.contains('table-section') && !(el.dataset.table in sectionById)) sectionById[el.dataset.table] = el;
      else if (el.classList.contains('cat-heading') && !(el.dataset.category in headingByCat)) headingByCat[el.dataset.category] = el;
    });
    SECTION_ORDER.forEach(function (sec) {
      groupByCategory(bySection[sec], sec).forEach(function (g) {
        var shown = g.tables.filter(function (t) { return !isUserHidden(t.id); }).length;
        var h = headingByCat[g.name];
        // The Pinned heading comes with its first table (and goes below).
        if (!h && shown && g.name === PINNED + sec) {
          var made = document.createElement('div');
          made.innerHTML = catHeadingHtml(g, sec);
          h = made.firstChild;
          h.classList.toggle('page-hidden', document.body.dataset.activeSection !== sec);
          h.classList.toggle('search-hidden', document.body.classList.contains('is-searching'));
        } else if (h && !shown && g.name === PINNED + sec) h = null;
        if (h) {
          h.classList.toggle('user-hidden', shown === 0);
          var count = h.querySelector('.cat-heading-count');
          if (count) { count.textContent = shown; count.classList.toggle('is-one', shown === 1); }
          var fold = h.querySelector('.cat-fold');
          if (fold) fold.setAttribute('aria-label', catLabel(g.label, shown));
          ordered.push(h);
        }
        g.tables.forEach(function (t) {
          var s = sectionById[String(t.id)];
          if (!s) return;
          var hidden = isUserHidden(t.id);
          s.classList.toggle('user-hidden', hidden);
          (hidden ? parked : ordered).push(s);
        });
      });
    });
    SECTION_ORDER.forEach(function (sec) {
      var h = headingByCat[PINNED + sec];
      if (h && ordered.indexOf(h) === -1) h.remove();
    });
    // Moving a section drags its whole table along, so only move when the
    // sequence actually changed: the wanted elements already sitting, in
    // order, at the end of the host is the common case (a hidden-table
    // toggle or rename that re-sorts nothing).
    var wanted = ordered.concat(parked), kids = host.children, offset = kids.length - wanted.length;
    var inPlace = offset >= 0 && wanted.every(function (el, i) { return kids[offset + i] === el; });
    if (!inPlace) placeAround(vocab.openTableSection && vocab.openTableSection(), wanted);
    if (indexHost) {
      var indexHtml = renderTableIndex(vocabularyTables.filter(function (t) { return !isUserHidden(t.id); }));
      // Same markup as last time -> the live directory is already right (and
      // keeps its current-table mark).
      if (indexHtml !== lastIndexHtml) { indexHost.innerHTML = indexHtml; lastIndexHtml = indexHtml; }
    }
    if (vocab.markLevelEmpty) vocab.markLevelEmpty();   // Options › JLPT level
  }
  var lastIndexHtml = null;
  vocab.reflowLayout = reflowLayout;
})();
