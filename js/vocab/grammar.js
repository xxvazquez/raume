// The grammar reference (RaumeStudy.grammar): Vocabulary's Grammar group,
// one row a level; a level's screen (#grammar/n5), its points grouped by kind
// in the textbook's order; and a point's screen (#grammar/<id>), its sentences
// as the Sentences table draws them. The curriculum is data/grammar.js; this
// file only draws it. A point shows a card for each thing written about it
// (how it's made, what it means, mistakes, what it's mixed up with, related
// points) and nothing in its place until then; a point with no sentences yet
// says so. Points are never ringed: sentence cards aren't grammar learnt.
// The Journal's questions are counted under the point they practise.
window.RaumeStudy.grammar = (function () {
  var R = window.RaumeStudy, shared = R.shared, vocab = R.vocab, esc = shared.escapeHtml;
  var G = (R.data && R.data.grammar) || { groups: [], points: [] };
  var LEVELS = [5, 4];
  var byId = {};
  G.points.forEach(function (p) { byId[p.id] = p; });
  var CHEV = shared.chevron("right", "list-chev");
  var TILE = '<span class="list-tile" data-tile="purple" aria-hidden="true">' + (R.icons ? R.icons.render("languages") : "") + "</span>";

  // A pattern's markup: 漢字(よみ) with its furigana, {は} a particle.
  var MARK = /([㐀-鿿々]+)\(([぀-ヿ]+)\)|\{([^}]+)\}/g;
  function segments(str) {
    var out = [], last = 0, m;
    MARK.lastIndex = 0;
    while ((m = MARK.exec(str))) {
      if (m.index > last) out.push({ text: str.slice(last, m.index) });
      out.push(m[3] ? { p: m[3] } : { kanji: m[1], reading: m[2] });
      last = m.index + m[0].length;
    }
    if (last < str.length) out.push({ text: str.slice(last) });
    return out;
  }
  // Each form holds together: a long pattern wraps at its commas, never
  // inside 〜てくれる.
  var JP = /[\u3040-\u30ff\u3400-\u9fff々〜]/;
  function markupHtml(str) {
    return String(str || "").split(/(, |: )/).map(function (part) {
      var html = vocab.jpGroupedHtml(segments(part), { plain: true });
      return JP.test(part) ? '<span class="g-nowrap">' + html + "</span>" : html;
    }).join("");
  }
  // As written (上, 下), and as read (うえ, した), for search and labels.
  function plainText(str) { return String(str || "").replace(MARK, function (m, k, r, p) { return p || k; }); }
  function readText(str) { return String(str || "").replace(MARK, function (m, k, r, p) { return p || r; }); }

  function sentenceTables() {
    return ((R.data && R.data.vocabularyTables) || []).filter(function (t) { return t.tableClass === "vocab-sentences"; });
  }
  // A point's sentences, in the Sentences table's order, with my word edits.
  function sentencesOf(id) {
    var out = [];
    sentenceTables().forEach(function (t) {
      vocab.tableRows(t.id).forEach(function (r) { if (r.grammar === id) out.push(r); });
    });
    return out;
  }
  function sentenceCounts() {
    var n = {};
    sentenceTables().forEach(function (t) {
      vocab.tableRows(t.id).forEach(function (r) { if (r.grammar) n[r.grammar] = (n[r.grammar] || 0) + 1; });
    });
    return n;
  }
  function journalCount(p) {
    var j = R.journal && R.journal.patternCounts ? R.journal.patternCounts() : {};
    return (p.journal || []).reduce(function (s, k) { return s + (j[k] || 0); }, 0);
  }
  // A level's points, group by group, each group in the book's lesson order
  // (a point the book's notes don't number goes last).
  function grouped(level) {
    return G.groups.map(function (g) {
      var list = G.points.filter(function (p) { return p.level === level && p.group === g.id; });
      list = list.map(function (p, i) { return { p: p, i: i }; }).sort(function (a, b) {
        var la = a.p.lessons ? a.p.lessons[0] : 99, lb = b.p.lessons ? b.p.lessons[0] : 99;
        return la - lb || a.i - b.i;
      }).map(function (x) { return x.p; });
      return { group: g, points: list };
    }).filter(function (x) { return x.points.length; });
  }
  function levelPoints(level) { return G.points.filter(function (p) { return p.level === level; }); }
  function levelName(level) { return "N" + level + " grammar"; }

  function pointRow(p, value, label) {
    return '<button type="button" class="list-row set-push" data-grammar="' + esc(p.id) + '"><span class="set-label">' + esc(p.name) + "</span>" +
      '<span class="list-value"' + (label ? ' aria-label="' + esc(label) + '"' : "") + ">" + esc(value) + "</span>" + CHEV + "</button>";
  }

  // --- Vocabulary's Grammar group ------------------------------------------
  // A category header like its neighbours (it folds the same way), then one
  // row a level.
  function renderHome() {
    var host = document.getElementById("grammarHome");
    if (!host) return;
    host.innerHTML = '<h2 class="cat-heading" data-section="vocabulary" data-category="Grammar">' +
      '<button type="button" class="cat-fold" aria-expanded="true" aria-label="Grammar, ' + LEVELS.length + ' levels">' +
      '<span class="cat-heading-name">Grammar</span><span class="cat-heading-count is-levels" aria-hidden="true">' + LEVELS.length + "</span>" +
      '<span class="cat-fold-icon">' + shared.chevron("down") + "</span></button></h2>" +
      '<div class="list">' + LEVELS.map(function (l) {
        var n = levelPoints(l).length;
        return '<button type="button" class="list-row list-row-tiled set-push" data-grammar-level="' + l + '"><span class="set-label">' + TILE + levelName(l) + "</span>" +
          '<span class="list-value">' + shared.plural(n, "point") + "</span>" + CHEV + "</button>";
      }).join("") + "</div>";
  }

  // --- A level's screen and a point's ---------------------------------------
  // The toolbar is a table screen's (css/site.css shares its rule): ‹ alone,
  // the name over its grey line, Study last.
  function headHtml(back, title, sub, ids) {
    return '<div class="section-head">' +
      '<button type="button" class="fc-back tscreen-back gscreen-back" aria-label="' + esc(back) + '">' + vocab.BACK_ICON + "</button>" +
      // Not an h1: the phone's compact title bar would take it for a large title and fold it away.
      '<h2 class="section-title"><span class="section-title-text">' + title + "</span></h2>" +
      '<p class="tscreen-sub">' + esc(sub) + "</p>" +
      '<div class="controls">' + (ids.length ? '<button type="button" class="fc-btn fc-btn-primary fc-btn-block tscreen-study" data-ids="' + esc(ids.join(" ")) + '">Study</button>' : "") + "</div></div>";
  }
  function levelHtml(level) {
    var counts = sentenceCounts(), pts = levelPoints(level), ids = [], total = 0;
    pts.forEach(function (p) { total += counts[p.id] || 0; sentencesOf(p.id).forEach(function (r) { ids.push(r.id); }); });
    return headHtml("Vocabulary", levelName(level), shared.plural(pts.length, "point") + " · " + shared.plural(total, "sentence"), ids) +
      '<div class="gscreen-body">' + grouped(level).map(function (x) {
        return '<h2 class="list-head">' + esc(x.group.label) + '</h2><div class="list">' + x.points.map(function (p) {
          var n = counts[p.id] || 0;
          return pointRow(p, String(n), shared.plural(n, "sentence"));
        }).join("") + "</div>";
      }).join("") +
      '<p class="list-foot">Levels follow a textbook’s order: there’s no official JLPT grammar list.</p></div>';
  }
  // The cards written for a point, each only once it has something in it.
  function card(head, rows) {
    return rows.length ? '<h2 class="list-head">' + head + '</h2><div class="list gscreen-card">' + rows.join("") + "</div>" : "";
  }
  function line(main, sub, lang) {
    return '<div class="list-row gscreen-line"><div><div' + (lang ? ' lang="ja"' : "") + ">" + main + "</div>" + (sub ? '<div class="gscreen-sub">' + sub + "</div>" : "") + "</div></div>";
  }
  function linkRows(list) {
    return list.filter(function (x) { return byId[x.id]; }).map(function (x) {
      var p = byId[x.id];
      return '<button type="button" class="list-row set-push gscreen-link" data-grammar="' + esc(p.id) + '"><span class="set-label"><span>' + esc(p.name) + "</span>" +
        (x.note ? '<span class="gscreen-sub">' + esc(x.note) + "</span>" : "") + "</span>" + (p.level !== 5 ? '<span class="list-value">N' + p.level + "</span>" : "") + CHEV + "</button>";
    });
  }
  function pointHtml(p) {
    var rows = sentencesOf(p.id), n = rows.length, q = journalCount(p);
    var html = headHtml(levelName(p.level), esc(p.name), "N" + p.level + " · " + (n ? shared.plural(n, "sentence") : "no sentences yet"),
      rows.map(function (r) { return r.id; })) + '<div class="gscreen-body">';
    // The pattern itself, in Japanese, first: the name above stays plain English.
    if (p.pattern) html += '<h2 class="list-head">Pattern</h2><div class="list"><div class="list-row gscreen-pattern" lang="ja"><span>' + markupHtml(p.pattern) + "</span></div></div>";
    html += card("How it’s made", (p.formation || []).map(function (f) { return line(markupHtml(f.jp), esc(f.form), true); }));
    html += card("What it means", (p.meaning || []).map(function (m) { return line(markupHtml(m.term), esc(m.note)); }));
    html += card("Common mistakes", (p.mistakes || []).map(function (m) {
      return line('<span class="gscreen-wrong">' + shared.MARK_WRONG + " " + markupHtml(m.wrong) + '</span><br><span class="gscreen-right">' + shared.MARK_RIGHT + " " + markupHtml(m.right) + "</span>", esc(m.note || ""), true);
    }));
    html += card("Don’t mix up", linkRows(p.confused || []));
    html += n ? '<h2 class="list-head">Sentences</h2><div class="word-table">' + vocab.buildVocabSection({ id: "grammar-" + p.id, title: p.name, rows: rows, tableClass: "vocab-sentences", controls: {}, keepOrder: true }) + "</div>"
      : '<div class="notes-empty gscreen-empty"><p class="notes-empty-title">No Sentences Yet</p><p class="notes-empty-sub">This point’s example sentences are still to be written.</p></div>';
    if (q) html += '<p class="list-foot">The Journal asks ' + shared.plural(q, "question") + " on this point.</p>";
    html += card("Related", linkRows((p.related || []).map(function (id) { return { id: id }; })));
    return html + "</div>";
  }

  // route: "n5" / "n4", or a point's id.
  var current = null;
  function render(route) {
    var page = document.getElementById("grammarPage");
    if (!page) return false;
    var lv = /^n([45])$/.exec(route || ""), p = byId[route];
    if (!lv && !p) return false;
    current = route;
    page.innerHTML = '<div class="gscreen">' + (lv ? levelHtml(+lv[1]) : pointHtml(p)) + "</div>";
    return true;
  }
  function parentOf(route) {
    var p = byId[route];
    return p ? "grammar/n" + p.level : "vocabulary";
  }

  // Where each screen was scrolled, so Back lands where I left it.
  var scrollAt = {};
  function here() { return (location.hash || "").replace(/^#/, "") || "vocabulary"; }
  function open(route) {
    var from = here();
    scrollAt[from] = window.scrollY || 0;
    vocab.showGrammarPage({ route: route, from: from });
  }
  function back() {
    var st = history.state, to = st && st.grammar ? st.from : parentOf(current);
    var y = scrollAt[to] || 0;
    var restore = function () { requestAnimationFrame(function () { window.scrollTo(0, y); }); };
    // Pushed from within raume: a real Back. Reached by its address: up a level.
    if (st && st.grammar) {
      var once = function () { window.removeEventListener("popstate", once); restore(); };
      window.addEventListener("popstate", once);
      history.back();
      return;
    }
    try { history.replaceState(null, "", "#" + to); } catch (e) { /* the route below still runs */ }
    vocab.routeFromHash();
    restore();
  }

  // --- Search -------------------------------------------------------------
  // A point is found by its name (as written or as read), its pattern notes
  // and anything written about it. Fills #grammarResults; returns the count.
  function haystack(p) {
    var parts = [p.name, plainText(p.pattern), readText(p.pattern)];
    sentencesOf(p.id).forEach(function (r) { if (r.pattern) parts.push(r.pattern); });
    (p.formation || []).forEach(function (f) { parts.push(f.form, plainText(f.jp), readText(f.jp)); });
    (p.meaning || []).forEach(function (m) { parts.push(plainText(m.term), m.note); });
    return shared.foldScript(parts.join(" \n ").toLowerCase());
  }
  function search(mq, levels) {
    var host = document.getElementById("grammarResults");
    var words = String(mq || "").toLowerCase().split(/\s+/).map(shared.foldScript).filter(Boolean);
    var hits = !words.length ? [] : G.points.filter(function (p) {
      if (levels && levels.length && levels.indexOf(String(p.level)) === -1) return false;
      var h = haystack(p);
      return words.every(function (w) { return h.indexOf(w) !== -1; });
    });
    // A name that matches comes before a pattern note that does.
    var named = function (p) { var n = shared.foldScript((p.name + " " + plainText(p.pattern) + " " + readText(p.pattern)).toLowerCase()); return words.every(function (w) { return n.indexOf(w) !== -1; }) ? 0 : 1; };
    hits = hits.map(function (p, i) { return { p: p, i: i, r: named(p) }; }).sort(function (a, b) { return a.r - b.r || a.i - b.i; }).map(function (x) { return x.p; });
    if (host) {
      host.hidden = !hits.length;
      host.innerHTML = hits.length ? '<h2 class="list-head">Grammar</h2><div class="list">' + hits.map(function (p) { return pointRow(p, "N" + p.level); }).join("") + "</div>" : "";
    }
    return hits.length;
  }

  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-grammar], [data-grammar-level], .gscreen-back");
    if (!t) return;
    if (t.classList.contains("gscreen-back")) { back(); return; }
    open(t.dataset.grammarLevel ? "n" + t.dataset.grammarLevel : t.dataset.grammar);
  });

  renderHome();
  // A point's sentence rows are copies of the Sentences table's: once its
  // screen is left they go, so search, rings and print only ever meet one.
  var pageEl = document.getElementById("grammarPage");
  if (pageEl && window.MutationObserver) new MutationObserver(function () {
    if (pageEl.hidden && pageEl.firstChild) pageEl.textContent = "";
  }).observe(pageEl, { attributes: true, attributeFilter: ["hidden"] });
  return {
    points: function () { return G.points.slice(); },
    point: function (id) { return byId[id] || null; },
    sentencesOf: sentencesOf,
    journalCount: function (id) { return byId[id] ? journalCount(byId[id]) : 0; },
    patternHtml: markupHtml,
    render: render,
    renderHome: renderHome,
    open: open,
    search: search,
    current: function () { return current; }
  };
})();
