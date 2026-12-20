// Writing a note in raume (RaumeStudy.noteEditor) -- the editor behind
// Notes › Add › Write a note, and Edit on a note written here.
//
// What I see while writing is the finished note: one contenteditable
// article of blocks (text, headings, lists, to-dos, toggles, quotes,
// callouts, code, tables, dividers, pictures), formatted from a bar -- above the
// keyboard on a phone, under the top bar on an iPad -- or a "/" menu that
// narrows as I type. The browser's own editing commands do the work, so
// typing Japanese (IME composition) stays native; undo / redo is the
// editor's own (see "undo / redo").
//
// A written note is saved as a small HTML file like any other note:
// <meta name="raume-note" content="written"> and <article class="rw">.
// Its markup is only plain text formatting with classes (no style="" --
// the CSP forbids it), and both saving and reading pass it through one
// allowlist (clean), so a pasted or older file can never bring in more.
// Reading it adds what the typed text can't carry: furigana on words
// raume knows (the Journal's word map).
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.noteEditor = (function () {
  "use strict";

  var shared = window.RaumeStudy.shared;
  var esc = shared.escapeHtml;

  // ---------------------------------------------------------------------
  // The allowlist
  // ---------------------------------------------------------------------
  var TAGS = { p: 1, h1: 1, h2: 1, h3: 1, ul: 1, ol: 1, li: 1, blockquote: 1, pre: 1, code: 1, hr: 1, br: 1,
    b: 1, strong: 1, i: 1, em: 1, u: 1, s: 1, mark: 1, span: 1, a: 1, div: 1, figure: 1, img: 1,
    table: 1, thead: 1, tbody: 1, tr: 1, th: 1, td: 1 };
  var RENAME = { strike: "s", del: "s", ins: "u", section: "div", article: "div", h4: "h3", h5: "h3", h6: "h3" };
  var DROP = /^(script|style|iframe|frame|frameset|object|embed|applet|meta|base|link|template|form|input|button|textarea|select|video|audio|source|picture|canvas|svg|math|title|head|rt|rp)$/;
  // Every class a written note may carry.
  var CLASSES = {
    "rw-todo": 1, "rw-done": 1, "rw-tg": 1, "rw-tg-h": 1, "rw-tg-b": 1, "rw-open": 1, "rw-co": 1, "rw-img": 1, "rw-sq": 1,
    "rw-hl": 1, "rw-c": 1, "rw-tbl": 1, "rw-toc": 1
  };
  // What can take a row colour (data-bg, one of HUES): a line, a heading,
  // a list item, a table's row, a quote, a callout or code.
  var ROW = /^(p|h1|h2|h3|li|tr|blockquote|pre|div)$/;
  // Colours come from the chosen palette only (--nc in css/site.css).
  var HUES = ["amber", "green", "blue", "purple", "clay"];
  // Offered while writing: the palette's four sections. "clay" (its warm
  // colour, too near the Kanji one in some palettes) only shows where an
  // older note has it.
  var PICKS = ["blue", "amber", "green", "purple"];
  // Numbered, not named: each is one of the palette's own, so it changes
  // with the palette.
  function hueName(h) { return "colour " + (PICKS.indexOf(h) + 1); }
  var IMG_SRC = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/;

  function parse(html) { return new DOMParser().parseFromString(String(html || ""), "text/html"); }

  // Cleans `root`'s children in place: unknown tags unwrap (their text
  // stays), anything that runs or embeds goes, and each element keeps only
  // what the note's own markup uses.
  function cleanTree(root) {
    Array.prototype.slice.call(root.childNodes).forEach(function (n) {
      if (n.nodeType === 8) { n.remove(); return; }
      if (n.nodeType !== 1) return;
      var tag = n.localName;
      if (DROP.test(tag)) { n.remove(); return; }
      if (RENAME[tag]) {
        var r = n.ownerDocument.createElement(RENAME[tag]);
        while (n.firstChild) r.appendChild(n.firstChild);
        if (n.getAttribute("class")) r.setAttribute("class", n.getAttribute("class"));
        n.replaceWith(r);
        n = r; tag = r.localName;
      }
      if (!TAGS[tag]) {
        cleanTree(n);
        while (n.firstChild) n.parentNode.insertBefore(n.firstChild, n);
        n.remove();
        return;
      }
      var keep = {};
      if (n.getAttribute("class")) keep["class"] = n.getAttribute("class").split(/\s+/).filter(function (c) { return CLASSES[c]; }).join(" ");
      if (tag === "a") {
        var href = (n.getAttribute("href") || "").trim();
        if (/^(https?:|mailto:)/i.test(href)) keep.href = href;
      }
      if (tag === "img") {
        var src = n.getAttribute("src") || "";
        if (!IMG_SRC.test(src)) { n.remove(); return; }
        keep.src = src;
        keep.alt = "";
      }
      if ((tag === "mark" || tag === "span") && HUES.indexOf(n.getAttribute("data-c")) !== -1) keep["data-c"] = n.getAttribute("data-c");
      if (ROW.test(tag) && HUES.indexOf(n.getAttribute("data-bg")) !== -1) keep["data-bg"] = n.getAttribute("data-bg");
      // A table of contents is saved empty: it's drawn from the headings.
      if (n.classList.contains("rw-toc")) n.textContent = "";
      Array.prototype.slice.call(n.attributes).forEach(function (a) { n.removeAttribute(a.name); });
      Object.keys(keep).forEach(function (k) { if (keep[k] !== "") n.setAttribute(k, keep[k]); });
      // A colour span that lost its colour is only its text.
      if (tag === "span" && !keep["data-c"]) {
        cleanTree(n);
        while (n.firstChild) n.parentNode.insertBefore(n.firstChild, n);
        n.remove();
        return;
      }
      cleanTree(n);
    });
    return root;
  }
  // A converted lesson's particles are saved as bold blue text (notes.js
  // inl); they're drawn in the particle colour, as everywhere else. The
  // class is only drawn, never saved -- it isn't in the allowlist.
  var PARTICLE = /^(は|が|を|に|へ|で|と|も|の|や|か|ね|よ|から|まで|より|だけ|など|には|では|とは|にも|でも)$/;
  function markParticles(root) {
    root.querySelectorAll('b > .rw-c[data-c="blue"]').forEach(function (s) {
      if (PARTICLE.test(s.textContent.trim())) s.classList.add("particle");
    });
    // A bold particle on its own (に, or に · へ), leading its example's line.
    root.querySelectorAll("b, strong").forEach(function (b) {
      var parts = b.children.length ? [] : b.textContent.split(/(\s*·\s*)/);
      if (!parts.length || !parts.every(function (t, i) { return i % 2 || PARTICLE.test(t.trim()); })) return;
      b.textContent = "";
      parts.forEach(function (t, i) {
        if (i % 2) { b.appendChild(b.ownerDocument.createTextNode(t)); return; }
        var p = b.ownerDocument.createElement("span");
        p.className = "particle";
        p.textContent = t;
        b.appendChild(p);
      });
    });
    return root;
  }
  // A written note's blocks, cleaned, from its whole HTML.
  function clean(html) {
    var doc = parse(html);
    var art = doc.querySelector("article.rw") || doc.body;
    var box = doc.createElement("div");
    while (art.firstChild) box.appendChild(art.firstChild);
    cleanTree(box);
    fixTables(box);
    // Loose text and inline runs at the top level go into paragraphs.
    var p = null;
    Array.prototype.slice.call(box.childNodes).forEach(function (n) {
      var block = n.nodeType === 1 && /^(p|h1|h2|h3|ul|ol|blockquote|pre|hr|div|figure|table)$/.test(n.localName);
      if (block) { p = null; return; }
      if (n.nodeType === 3 && !n.textContent.trim() && !p) { n.remove(); return; }
      if (!p) { p = doc.createElement("p"); box.insertBefore(p, n); }
      p.appendChild(n);
    });
    return box;
  }
  // Tables: top-level blocks of plain cells, a header row first. A cell
  // holds only text and its formatting (lines break with <br>); a table
  // pasted inside a list or callout moves out after it; every row gets the
  // same number of cells. The scrolling holder (.rw-tbl) is only drawn,
  // never saved.
  var CELL_BLOCKS = /^(p|div|h1|h2|h3|blockquote|pre|figure|ul|ol|li|table|thead|tbody|tr|th|td|hr|img)$/;
  function flattenCell(cell) {
    Array.prototype.slice.call(cell.querySelectorAll("*")).reverse().forEach(function (n) {
      if (!CELL_BLOCKS.test(n.localName)) return;
      if (/^(hr|img|figure)$/.test(n.localName)) { n.remove(); return; }
      if (n.previousSibling && n.localName !== "tbody" && n.localName !== "thead" && n.localName !== "table") n.before(cell.ownerDocument.createElement("br"));
      n.replaceWith.apply(n, Array.prototype.slice.call(n.childNodes));
    });
    while (cell.firstChild && (cell.firstChild.localName === "br" || (cell.firstChild.nodeType === 3 && !cell.firstChild.nodeValue.trim()))) cell.firstChild.remove();
    while (cell.lastChild && (cell.lastChild.localName === "br" || (cell.lastChild.nodeType === 3 && !cell.lastChild.nodeValue.trim()))) cell.lastChild.remove();
  }
  function fixTables(root) {
    var doc = root.ownerDocument;
    root.querySelectorAll("div.rw-tbl").forEach(function (w) { w.replaceWith.apply(w, Array.prototype.slice.call(w.childNodes)); });
    root.querySelectorAll("table").forEach(function (t) {
      if (!root.contains(t)) return; // flattened into an outer table's cell
      t.querySelectorAll("th, td").forEach(function (c) { if (c.closest("table") === t) flattenCell(c); });
      var top = t;
      while (top.parentNode && top.parentNode !== root) top = top.parentNode;
      if (top !== t) top.after(t);
      var rows = Array.prototype.filter.call(t.querySelectorAll("tr"), function (r) { return r.querySelector("th, td"); });
      if (!rows.length) { t.remove(); return; }
      var cols = Math.max.apply(null, rows.map(function (r) { return r.querySelectorAll("th, td").length; }));
      var nt = doc.createElement("table"), head = doc.createElement("thead"), bodyEl = doc.createElement("tbody");
      rows.forEach(function (r, i) {
        var tr = doc.createElement("tr"), tag = i === 0 ? "th" : "td";
        if (r.getAttribute("data-bg")) tr.setAttribute("data-bg", r.getAttribute("data-bg"));
        var cells = Array.prototype.slice.call(r.querySelectorAll("th, td"));
        for (var k = 0; k < cols; k++) {
          var c = doc.createElement(tag);
          if (cells[k]) while (cells[k].firstChild) c.appendChild(cells[k].firstChild);
          tr.appendChild(c);
        }
        (i === 0 ? head : bodyEl).appendChild(tr);
      });
      if (!bodyEl.firstChild) bodyEl.appendChild(emptyRow(doc, cols, "td"));
      nt.appendChild(head); nt.appendChild(bodyEl);
      t.replaceWith(nt);
    });
  }
  function emptyRow(doc, cols, tag) {
    var tr = doc.createElement("tr");
    for (var k = 0; k < cols; k++) tr.appendChild(doc.createElement(tag || "td"));
    return tr;
  }
  // Drawn tables sit in a holder that scrolls sideways when they're wider
  // than the page; empty cells get a line to type on.
  function wrapTables(root, editing) {
    root.querySelectorAll("table").forEach(function (t) {
      if (!t.parentElement.classList.contains("rw-tbl")) {
        var w = t.ownerDocument.createElement("div");
        w.className = "rw-tbl";
        t.replaceWith(w);
        w.appendChild(t);
      }
      if (editing) t.querySelectorAll("th, td").forEach(function (c) { if (!c.firstChild) c.innerHTML = "<br>"; });
    });
  }
  // An element's children, moved into one fragment.
  function fragOf(el) {
    var f = el.ownerDocument.createDocumentFragment();
    while (el.firstChild) f.appendChild(el.firstChild);
    return f;
  }
  function isWritten(doc) { return !!doc.querySelector('meta[name="raume-note"][content="written"]') && !!doc.querySelector("article.rw"); }
  function fileHtml(title, bodyHtml) {
    return '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="raume-note" content="written">' +
      "<title>" + esc(title) + '</title></head><body><article class="rw">' + bodyHtml + "</article></body></html>";
  }

  // ---------------------------------------------------------------------
  // Reading a written note
  // ---------------------------------------------------------------------
  var KANA_KANJI = /[ぁ-ゖ㐀-鿿豈-﫿々〆ヶ]/;
  var JAPANESE = /[぀-ヿ㐀-鿿豈-﫿々〆ヶ]/;
  // Furigana over the kanji of words raume knows, set in the text nodes of
  // `el` (not inside code). A kanji nobody gave a reading to stays bare.
  function addFurigana(el) {
    var journal = window.RaumeStudy.journal;
    if (!journal || !journal.segments) return;
    var walker = el.ownerDocument.createTreeWalker(el, 4), texts = [], t;
    while ((t = walker.nextNode())) if (KANA_KANJI.test(t.nodeValue) && !t.parentElement.closest("code, pre")) texts.push(t);
    var finals = window.RaumeStudy.vocab && window.RaumeStudy.vocab.finalParticles;
    texts.forEach(function (node) {
      var segs = [];
      journal.segments(node.nodeValue).forEach(function (s) { segs.push.apply(segs, s.text && finals ? finals(s.text) : [s]); });
      if (!segs.some(function (s) { return (s.kanji && s.reading) || s.p; })) return;
      var frag = el.ownerDocument.createDocumentFragment();
      segs.forEach(function (s) {
        if (s.p) {
          var p = el.ownerDocument.createElement("span");
          p.className = "particle";
          p.textContent = s.p;
          frag.appendChild(p);
        } else if (s.kanji && s.reading) {
          // A reading over each kanji, one over a word read whole.
          var parts = window.RaumeStudy.data.splitReading(s.kanji, s.reading);
          (parts ? Array.from(s.kanji) : [s.kanji]).forEach(function (k, n) {
            var ruby = el.ownerDocument.createElement("ruby");
            ruby.appendChild(el.ownerDocument.createTextNode(k));
            var rt = el.ownerDocument.createElement("rt");
            rt.textContent = parts ? parts[n] : s.reading;
            ruby.appendChild(rt);
            frag.appendChild(ruby);
          });
        } else frag.appendChild(el.ownerDocument.createTextNode(s.kanji || s.text || s.p || ""));
      });
      node.replaceWith(frag);
    });
  }
  // The note's blocks, drawn into `into` for reading.
  // A note in parts (h2) reads as one card per part on the grey ground,
  // the way a lesson's sections did, so each part is a chunk I can find
  // at a glance. The cards are only drawn, never saved.
  function sectionCards(body) {
    var kids = Array.prototype.slice.call(body.childNodes);
    if (!kids.some(function (n) { return n.localName === "h2"; })) return;
    var card = null;
    kids.forEach(function (n) {
      if (n.nodeType === 3 && !n.nodeValue.trim()) { if (card) card.appendChild(n); return; }
      if (!card || n.localName === "h2") {
        card = document.createElement("section");
        card.className = "rw-sec";
        body.insertBefore(card, n);
      }
      card.appendChild(n);
    });
    body.classList.add("rw-secs");
  }
  // A Japanese -> English table (two columns, Japanese in every first
  // cell, none in the second) reads as a word list: the Japanese large,
  // its English under it in grey on a phone, beside it wider up.
  function markPairTables(body) {
    body.querySelectorAll("table").forEach(function (t) {
      var rows = t.tBodies[0] ? t.tBodies[0].rows : [];
      if (!rows.length || !t.rows[0] || t.rows[0].cells.length !== 2) return;
      var je = Array.prototype.every.call(rows, function (r) { return JAPANESE.test(r.cells[0].textContent) && !JAPANESE.test(r.cells[1].textContent); });
      if (je) { t.classList.add("rw-je"); return; }
      // Sentences on both sides (Question | Answer) are too long for two
      // columns on a phone: they stack too, each under its header's name.
      var long = Array.prototype.some.call(rows, function (r) {
        return Array.prototype.some.call(r.cells, function (c) { return (c.textContent.split("\n")[0].match(/[\u3040-\u30ff\u3400-\u9fff]/g) || []).length > 14; });
      });
      if (!long) return;
      t.classList.add("rw-stack");
      var heads = Array.prototype.map.call(t.rows[0].cells, function (h) { return h.textContent.trim(); });
      // Named once, on the first row, as a header would be.
      Array.prototype.forEach.call(rows[0].cells, function (c, i) { if (heads[i]) c.setAttribute("data-h", heads[i]); });
    });
    // A cell of Japanese with its English on the next line (a pair
    // table's "いってきます / I'm off"): that English reads as the gloss
    // -- any line with an English word, though it may quote a kana
    // (takes に or へ, rarely · 〜ません).
    body.querySelectorAll("td").forEach(function (td) {
      var br = td.querySelector(":scope > br");
      if (!br) return;
      var before = "", n;
      for (n = td.firstChild; n && n !== br; n = n.nextSibling) before += n.textContent;
      var after = [];
      for (n = br.nextSibling; n; n = n.nextSibling) after.push(n);
      var rest = after.map(function (x) { return x.textContent; }).join("");
      if (!JAPANESE.test(before) || !/[A-Za-z]{2}/.test(rest)) return;
      var gl = document.createElement("span");
      gl.className = "rw-gl";
      after.forEach(function (x) { gl.appendChild(x); });
      br.after(gl);
    });
  }
  // The table of contents (.rw-toc): the note's headings, each a row that
  // jumps to it, stepped in by level. Drawn only -- the note keeps just the
  // empty block, so it always matches the headings as they stand.
  function tocHeads(root) {
    return Array.prototype.filter.call(root.querySelectorAll("h1, h2, h3"), function (h) { return h.textContent.trim(); });
  }
  function fillToc(root) {
    var boxes = root.querySelectorAll(".rw-toc");
    if (!boxes.length) return;
    var heads = tocHeads(root), level = function (h) { return +h.localName.charAt(1); };
    var top = heads.length ? Math.min.apply(null, heads.map(level)) : 1;
    var draw = document.createElement("div");
    draw.innerHTML = '<span class="rw-toc-h">Contents</span>' + (heads.length ? "" : '<span class="rw-toc-none">Headings show here.</span>');
    heads.forEach(function (h, i) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "rw-toc-i rw-toc-" + (level(h) - top);
      b.setAttribute("data-i", i);
      var tx = document.createElement("span");
      Array.prototype.forEach.call(h.childNodes, function (n) { tx.appendChild(n.cloneNode(true)); });
      b.appendChild(tx);
      draw.appendChild(b);
    });
    boxes.forEach(function (box) {
      box.contentEditable = "false";
      if (box.innerHTML !== draw.innerHTML) box.innerHTML = draw.innerHTML;
    });
  }
  // To the heading, opening the toggle it's folded in, clear of the
  // pinned row over the note.
  function tocJump(root, i) {
    var h = tocHeads(root)[i];
    if (!h) return;
    for (var t = h.closest(".rw-tg"); t; t = t.parentElement.closest(".rw-tg")) {
      t.classList.add("rw-open");
      var th = t.querySelector(".rw-tg-h");
      if (th) th.setAttribute("aria-expanded", "true");
    }
    var nav = document.querySelector("#notesPage .notes-nav"), clear = nav ? Math.max(0, nav.getBoundingClientRect().height + (parseFloat(getComputedStyle(nav).top) || 0)) : 0;
    var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: Math.max(0, h.getBoundingClientRect().top + window.scrollY - clear - 16), behavior: still ? "auto" : "smooth" });
  }
  function showWritten(html, into, opts) {
    opts = opts || {};
    var box = markParticles(clean(html));
    var body = document.createElement("div");
    body.className = "rw rw-read";
    body.setAttribute("lang", "ja");
    body.appendChild(document.importNode(fragOf(box), true));
    if (!body.firstChild) {
      var empty = document.createElement("p");
      empty.className = "rw-empty";
      empty.textContent = "Nothing written yet.";
      body.appendChild(empty);
    }
    wrapTables(body);
    markPairTables(body);
    sectionCards(body);
    addFurigana(body);
    body.querySelectorAll("a[href]").forEach(function (a) { a.setAttribute("target", "_blank"); a.setAttribute("rel", "noopener noreferrer"); });
    fillToc(body);
    body.querySelectorAll("figure.rw-img img").forEach(function (img) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "rw-img-open";
      b.setAttribute("aria-label", "View picture");
      img.replaceWith(b);
      b.appendChild(img);
    });
    body.addEventListener("click", function (e) {
      var t = e.target, el;
      if ((el = t.closest(".rw-toc-i"))) { tocJump(body, +el.dataset.i); return; }
      if ((el = t.closest(".rw-img-open"))) { viewImage(el.querySelector("img")); return; }
      if ((el = t.closest(".rw-tg-h"))) { el.parentElement.classList.toggle("rw-open"); el.setAttribute("aria-expanded", String(el.parentElement.classList.contains("rw-open"))); return; }
      if ((el = t.closest(".rw-todo > li")) && e.offsetX < 30 && opts.onTick) {
        el.classList.toggle("rw-done");
        opts.onTick(serialize(body));
      }
    });
    body.querySelectorAll(".rw-tg-h").forEach(function (h) { h.setAttribute("role", "button"); h.setAttribute("tabindex", "0"); h.setAttribute("aria-expanded", "false"); });
    into.replaceWith(body);
    return body;
  }
  // The note's own markup back out of what's drawn (reading or editing):
  // furigana and the editor's helpers left behind.
  function serialize(root) {
    var c = root.cloneNode(true);
    c.querySelectorAll("rt").forEach(function (n) { n.remove(); });
    c.querySelectorAll("ruby").forEach(function (n) { n.replaceWith(document.createTextNode(n.textContent)); });
    c.querySelectorAll(".rw-empty").forEach(function (n) { n.remove(); });
    c.querySelectorAll(".rw-img-open, .rw-sec").forEach(function (b) { b.replaceWith.apply(b, Array.prototype.slice.call(b.childNodes)); });
    c.querySelectorAll(".rw-open, .rw-img-on, .rw-hr-on, .rw-toc-on").forEach(function (n) { n.classList.remove("rw-open", "rw-img-on", "rw-hr-on", "rw-toc-on"); });
    c.querySelectorAll(".rw-pic-tools").forEach(function (n) { n.remove(); });
    cleanTree(c);
    fixTables(c);
    c.normalize();
    return c.innerHTML;
  }
  function viewImage(img) {
    var s = shared.openSheet({ className: "rw-viewer", html: "" });
    var host = s.host;
    host.setAttribute("role", "dialog");
    host.setAttribute("aria-modal", "true");
    host.setAttribute("aria-label", "Picture");
    var big = document.createElement("img");
    big.src = img.src;
    big.alt = "";
    host.appendChild(big);
    host.addEventListener("click", s.close);
    host.tabIndex = -1;
    host.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------------
  // Pictures: shrunk on the device before they go into the note
  // ---------------------------------------------------------------------
  var MAX_SIDE = 1600;
  function shrink(file) {
    if (!/^image\//.test(file.type || "")) return Promise.reject(new Error("“" + file.name + "” isn’t a picture"));
    // Decoded without a blob: URL (the CSP's img-src allows only data:).
    var decode = typeof createImageBitmap === "function"
      ? createImageBitmap(file)
      : new Promise(function (resolve, reject) {
        var fr = new FileReader();
        fr.onload = function () { var img = new Image(); img.onload = function () { resolve(img); }; img.onerror = reject; img.src = String(fr.result); };
        fr.onerror = reject;
        fr.readAsDataURL(file);
      });
    return decode.then(function (img) {
      var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
      var k = Math.min(1, MAX_SIDE / Math.max(iw, ih));
      var w = Math.max(1, Math.round(iw * k)), h = Math.max(1, Math.round(ih * k));
      var cv = document.createElement("canvas");
      cv.width = w; cv.height = h;
      var g = cv.getContext("2d");
      g.fillStyle = "#fff";
      g.fillRect(0, 0, w, h);
      g.drawImage(img, 0, 0, w, h);
      if (img.close) img.close();
      return cv.toDataURL("image/jpeg", 0.82);
    }, function () { throw new Error("that picture couldn’t be read"); });
  }

  // ---------------------------------------------------------------------
  // The editor
  // ---------------------------------------------------------------------
  var G = function (d, w) { return '<svg viewBox="0 0 18 18" width="' + (w || 18) + '" height="' + (w || 18) + '" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + "</svg>"; };
  var ICON = {
    plus: G('<path d="M9 3.5v11M3.5 9h11"/>'),
    aa: '<span class="rw-aa" aria-hidden="true">Aa</span>',
    todo: G('<rect x="2.5" y="2.5" width="13" height="13" rx="3.5"/><path d="m5.8 9.2 2.2 2.2 4.3-4.6"/>'),
    photo: G('<rect x="2" y="3.5" width="14" height="11" rx="2.5"/><circle cx="6.3" cy="7.3" r="1.3"/><path d="m2.5 13 4-3.6 3 2.6 2.3-2 3.7 3.2"/>'),
    undo: G('<path d="M6.5 4 3 7.5 6.5 11"/><path d="M3.5 7.5h7a4 4 0 0 1 0 8H8"/>'),
    redo: G('<path d="m11.5 4 3.5 3.5-3.5 3.5"/><path d="M14.5 7.5h-7a4 4 0 0 0 0 8H10"/>'),
    kbd: G('<rect x="2" y="3" width="14" height="8.5" rx="2"/><path d="M5 6h.01M8 6h.01M11 6h.01M13 6h.01M5.5 8.6h7M7 14l2 2 2-2"/>'),
    text: '<span class="rw-ic-t" aria-hidden="true">T</span>',
    h1: '<span class="rw-ic-t" aria-hidden="true">H1</span>', h2: '<span class="rw-ic-t" aria-hidden="true">H2</span>', h3: '<span class="rw-ic-t" aria-hidden="true">H3</span>',
    ul: G('<path d="M7 5h8.5M7 9h8.5M7 13h8.5"/><circle cx="3.3" cy="5" r=".9" fill="currentColor"/><circle cx="3.3" cy="9" r=".9" fill="currentColor"/><circle cx="3.3" cy="13" r=".9" fill="currentColor"/>'),
    ol: G('<path d="M7.5 5h8M7.5 9h8M7.5 13h8M2.8 3.8h1v3M2.6 10.3c.3-.5 1.8-.6 1.8.3 0 .7-1.8 1.4-1.8 2h1.9"/>'),
    toggle: G('<path d="m3.5 4.5 3 2.5-3 2.5"/><path d="M9 7h6.5M9 12.5h6.5"/>'),
    quote: G('<path d="M4 4v10M8 6h7M8 9.5h7M8 13h4.5"/>'),
    callout: G('<rect x="2" y="3" width="14" height="12" rx="3"/><path d="M5.5 7.3h.01M8 7.3h5M5.5 10.7h7"/>'),
    code: G('<path d="m6 5-4 4 4 4M12 5l4 4-4 4"/>'),
    hr: G('<path d="M2.5 9h13"/>'),
    toc: G('<path d="M2.5 4.5h13M5.5 9h10M5.5 13.5h10"/>'),
    table: G('<rect x="2.5" y="3" width="13" height="12" rx="2.5"/><path d="M2.5 7.2h13M2.5 11.1h13M9 3v12"/>'),
    grip: G('<circle cx="6.5" cy="4.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="11.5" cy="4.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="6.5" cy="9" r="1.1" fill="currentColor" stroke="none"/><circle cx="11.5" cy="9" r="1.1" fill="currentColor" stroke="none"/><circle cx="6.5" cy="13.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="11.5" cy="13.5" r="1.1" fill="currentColor" stroke="none"/>'),
    more: G('<circle cx="4" cy="9" r="1.1" fill="currentColor" stroke="none"/><circle cx="9" cy="9" r="1.1" fill="currentColor" stroke="none"/><circle cx="14" cy="9" r="1.1" fill="currentColor" stroke="none"/>'),
    link: G('<path d="M7.6 10.4a3 3 0 0 0 4.3 0l2.2-2.2a3 3 0 0 0-4.3-4.3l-.9.9"/><path d="M10.4 7.6a3 3 0 0 0-4.3 0l-2.2 2.2a3 3 0 0 0 4.3 4.3l.9-.9"/>')
  };
  // The blocks, in the "/" menu's and + menu's order. `words` is what "/"
  // matches as I type after it.
  var BLOCKS = [
    { key: "p", label: "Text", words: "text paragraph plain" },
    { key: "h1", label: "Heading 1", words: "heading title h1 large" },
    { key: "h2", label: "Heading 2", words: "heading h2 medium" },
    { key: "h3", label: "Heading 3", words: "heading h3 small" },
    { key: "ul", label: "Bulleted list", words: "bulleted list bullet" },
    { key: "ol", label: "Numbered list", words: "numbered list ordered" },
    { key: "todo", label: "To-do list", words: "todo to-do checklist check task" },
    { key: "toggle", label: "Toggle", words: "toggle fold collapse" },
    { key: "quote", label: "Quote", words: "quote" },
    { key: "callout", label: "Callout", words: "callout tip note" },
    { key: "table", label: "Table", words: "table grid columns rows" },
    { key: "toc", label: "Table of contents", words: "table toc contents outline index" },
    { key: "code", label: "Code", words: "code" },
    { key: "hr", label: "Divider", words: "divider line rule separator" },
    { key: "photo", label: "Picture", words: "picture photo image screenshot" }
  ];
  var INLINE = [
    { key: "bold", label: "Bold", html: "<b>B</b>" },
    { key: "italic", label: "Italic", html: "<i>I</i>" },
    { key: "underline", label: "Underline", html: "<u>U</u>" },
    { key: "strikeThrough", label: "Strikethrough", html: "<s>S</s>" },
    { key: "code", label: "Inline code", html: ICON.code },
    { key: "link", label: "Link", html: ICON.link }
  ];

  var ed = null; // the open editor: { host, body, title, bar, panel, opts, range, timer, dirty }

  function cmd(name, value) { try { return document.execCommand(name, false, value == null ? null : value); } catch (e) { return false; } }

  // The selection, if it's inside the note.
  function inBody(range) { return !!range && ed && ed.body.contains(range.commonAncestorContainer); }
  function liveRange() {
    var s = window.getSelection();
    return s && s.rangeCount ? s.getRangeAt(0) : null;
  }
  function remember() { var r = liveRange(); if (inBody(r)) ed.range = r.cloneRange(); }
  function restore() {
    if (!ed) return;
    ed.body.focus({ preventScroll: true });
    if (ed.range) { var s = window.getSelection(); s.removeAllRanges(); s.addRange(ed.range); }
  }
  // The top-level block the caret is in.
  function blockAt(node) {
    while (node && node.parentNode !== ed.body) node = node.parentNode;
    return node && node.nodeType === 1 ? node : null;
  }

  function open(host, o) {
    close(false);
    var h = o.html ? markParticles(clean(o.html)) : null;
    host.innerHTML =
      '<div class="rw-editor">' +
      '<div class="rw-bar" role="toolbar" aria-label="Formatting">' +
      '<div class="rw-panel" hidden></div>' +
      '<div class="rw-bar-row">' +
      barBtn("blocks", "Insert a block", ICON.plus) + barBtn("format", "Format text", ICON.aa) + barBtn("todo", "To-do list", ICON.todo) +
      barBtn("photo", "Add a picture", ICON.photo) + barBtn("undo", "Undo", ICON.undo) + barBtn("redo", "Redo", ICON.redo) +
      barBtn("kbd", "Hide keyboard", ICON.kbd, "rw-bar-kbd") +
      "</div></div>" +
      '<div class="rw-title" contenteditable="plaintext-only" role="textbox" aria-label="Title" data-placeholder="Title" spellcheck="false" autocapitalize="sentences"></div>' +
      '<div class="rw rw-edit" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Note" spellcheck="false" autocorrect="off"></div>' +
      "</div>";
    var root = host.querySelector(".rw-editor");
    ed = {
      host: host, root: root, opts: o, range: null, timer: null, dirty: false, hist: { steps: [], at: -1 }, histTimer: null,
      title: root.querySelector(".rw-title"), body: root.querySelector(".rw-edit"),
      bar: root.querySelector(".rw-bar"), panel: root.querySelector(".rw-panel"), panelKind: null
    };
    // WebKit without plaintext-only support falls back to a plain field.
    if (ed.title.contentEditable !== "plaintext-only") ed.title.contentEditable = "true";
    ed.title.textContent = o.title || "";
    if (h && h.firstChild) ed.body.appendChild(document.importNode(fragOf(h), true));
    else ed.body.innerHTML = "<p><br></p>";
    wrapTables(ed.body, true);
    fillToc(ed.body);
    // A table, divider or picture can't be the last thing: there's always
    // a line after it to type on (and to backspace it away from).
    lineAfterSolid();
    cmd("styleWithCSS", false);
    cmd("defaultParagraphSeparator", "p");
    wireEditor();
    record();
    placeBar();
    (o.title ? ed.body : ed.title).focus({ preventScroll: true });
    if (o.title) caretToEnd();
    return { save: function () { return flush(); }, close: function () { return close(true); } };
  }
  function barBtn(key, label, icon, cls) {
    return '<button type="button" class="rw-bar-btn' + (cls ? " " + cls : "") + '" data-bar="' + key + '" aria-label="' + label + '">' + icon + "</button>";
  }
  function caretToEnd() {
    var r = document.createRange();
    r.selectNodeContents(ed.body.lastChild || ed.body);
    r.collapse(false);
    var s = window.getSelection();
    s.removeAllRanges(); s.addRange(r);
    remember();
  }

  // Changes are kept as I make them: the note saves a moment after I stop
  // typing, and again on Done.
  function changed(typing) {
    if (!ed) return;
    ed.dirty = true;
    fillToc(ed.body);
    clearTimeout(ed.timer);
    ed.timer = setTimeout(flush, 1500);
    if (typing) { clearTimeout(ed.histTimer); ed.histTimer = setTimeout(record, 500); }
    else record();
  }

  // ---- undo / redo ----
  // The editor keeps its own history: Safari won't run the browser's undo
  // from a script (the bar's buttons, a ⌘Z it has to catch), and the
  // blocks built here -- dividers, pictures, tables, toggles -- never reach
  // the browser's own stack anyway. Each step is the note as it stood plus
  // where the caret was; a burst of typing is one step.
  var HIST_MAX = 100, HIST_BYTES = 40e6;
  function caretPath(node, off) {
    var path = [];
    while (node && node !== ed.body) {
      var p = node.parentNode;
      if (!p) return null;
      path.unshift(Array.prototype.indexOf.call(p.childNodes, node));
      node = p;
    }
    return node ? { path: path, off: off } : null;
  }
  function fromPath(at) {
    var node = ed.body;
    for (var i = 0; i < at.path.length; i++) {
      var next = node.childNodes[at.path[i]];
      if (!next) return { node: node, off: node.childNodes.length };
      node = next;
    }
    return { node: node, off: Math.min(at.off, node.nodeType === 3 ? node.nodeValue.length : node.childNodes.length) };
  }
  function snapshot() {
    var r = liveRange(), sel = null;
    if (inBody(r)) sel = { a: caretPath(r.startContainer, r.startOffset), b: caretPath(r.endContainer, r.endOffset) };
    return { html: ed.body.innerHTML, sel: sel };
  }
  function record() {
    if (!ed) return;
    clearTimeout(ed.histTimer);
    ed.histTimer = null;
    var h = ed.hist, now = snapshot(), top = h.steps[h.at];
    if (top && top.html === now.html) { top.sel = now.sel || top.sel; return; }
    h.steps.length = h.at + 1;
    h.steps.push(now);
    var bytes = 0;
    h.steps.forEach(function (s) { bytes += s.html.length; });
    while (h.steps.length > 2 && (h.steps.length > HIST_MAX || bytes > HIST_BYTES)) bytes -= h.steps.shift().html.length;
    h.at = h.steps.length - 1;
  }
  function history(step) {
    if (!ed) return;
    if (ed.histTimer) record();
    var h = ed.hist, to = h.at + step;
    if (to < 0 || to >= h.steps.length) return;
    h.at = to;
    var s = h.steps[to];
    slash = null;
    hidePanel();
    picTools(null);
    ed.body.innerHTML = s.html;
    ed.body.focus({ preventScroll: true });
    if (s.sel && s.sel.a) {
      var a = fromPath(s.sel.a), b = s.sel.b ? fromPath(s.sel.b) : a, r = document.createRange();
      try { r.setStart(a.node, a.off); r.setEnd(b.node, b.off); } catch (e) { r.selectNodeContents(ed.body); r.collapse(false); }
      var sel = window.getSelection();
      sel.removeAllRanges(); sel.addRange(r);
      remember();
      var el = a.node.nodeType === 1 ? a.node : a.node.parentElement;
      if (el && el.scrollIntoView) el.scrollIntoView({ block: "nearest" });
    }
    ed.dirty = true;
    clearTimeout(ed.timer);
    ed.timer = setTimeout(flush, 1500);
    tableTools();
    blockTools();
  }
  function current() {
    tidyBody();
    return { title: ed.title.textContent.replace(/\s+/g, " ").trim() || "Untitled", html: fileHtml(ed.title.textContent.trim() || "Untitled", serialize(ed.body)) };
  }
  function flush() {
    if (!ed) return Promise.resolve();
    clearTimeout(ed.timer);
    if (!ed.dirty) return Promise.resolve();
    ed.dirty = false;
    var now = current(), was = ed;
    // Resolves false when the note was saved nowhere (onSave says so itself):
    // it's still to save, so the next pause or Done tries again.
    return Promise.resolve(ed.opts.onSave(now.title, now.html)).then(function () { return true; }, function () { was.dirty = true; return false; });
  }
  function close(save) {
    if (!ed) return Promise.resolve();
    var was = ed, p = save ? flush() : Promise.resolve();
    clearTimeout(was.timer);
    clearTimeout(was.histTimer);
    document.removeEventListener("selectionchange", onSelection);
    window.removeEventListener("resize", tableTools);
    window.removeEventListener("resize", placeBlockTools);
    if (window.visualViewport) { window.visualViewport.removeEventListener("resize", placeBar); window.visualViewport.removeEventListener("scroll", placeBar); }
    if (barSheet) barSheet.replaceSync("");
    if (tblSheet) tblSheet.replaceSync("");
    if (blkSheet) blkSheet.replaceSync("");
    if (dropSheet) dropSheet.replaceSync("");
    ed = null;
    return p;
  }
  // Things the browser's commands leave behind: a stray style="" (never
  // drawn under the CSP, but not mine to keep), an empty note with no line
  // to type on.
  function tidyBody() {
    ed.body.querySelectorAll("[style]").forEach(function (n) { n.removeAttribute("style"); });
    ed.body.querySelectorAll("font").forEach(function (n) { n.replaceWith.apply(n, Array.prototype.slice.call(n.childNodes)); });
    if (!ed.body.firstChild) ed.body.innerHTML = "<p><br></p>";
  }

  // The bar sits just above the keyboard on a phone: the visual viewport
  // says where that is (it shrinks under the keyboard; the page doesn't).
  // Positions set from script live in their own constructed sheets: the
  // CSP blocks style="".
  function newSheet() {
    if (!("adoptedStyleSheets" in document) || typeof CSSStyleSheet !== "function") return false;
    try { var sh = new CSSStyleSheet(); document.adoptedStyleSheets = document.adoptedStyleSheets.concat([sh]); return sh; } catch (e) { return false; }
  }
  var barSheet = null;
  function placeBar() {
    if (!ed) return;
    var vv = window.visualViewport;
    if (!vv) return;
    if (barSheet === null) barSheet = newSheet();
    if (!barSheet) return;
    var lift = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    barSheet.replaceSync("@media (max-width: 767px) { .rw-bar { transform: translateY(-" + lift + "px); } .rw-editor.rw-kbd-up .rw-bar { padding-bottom: 6px; } }");
    ed.root.classList.toggle("rw-kbd-up", lift > 80);
  }

  function onSelection() {
    if (!ed) return;
    remember();
    // Moving the caret only ever closes the "/" list -- it opens on typing.
    if (slash) slashCheck();
    markBar();
    tableTools();
    blockTools();
  }
  // Which formats the caret is in, shown on the format panel's buttons.
  function markBar() {
    if (!ed || ed.panelKind !== "format") return;
    ed.panel.querySelectorAll("[data-inline]").forEach(function (b) {
      var k = b.dataset.inline, on = false;
      if (k === "code") on = !!closestIn("code");
      else if (k === "link") on = !!closestIn("a");
      else { try { on = document.queryCommandState(k); } catch (e) {} }
      b.setAttribute("aria-pressed", String(!!on));
    });
  }
  function closestIn(sel) {
    var live = liveRange(), r = inBody(live) ? live : ed && ed.range;
    if (!r) return null;
    var n = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
    var hit = n && n.closest(sel);
    return hit && ed.body.contains(hit) ? hit : null;
  }

  function wireEditor() {
    document.addEventListener("selectionchange", onSelection);
    if (window.visualViewport) { window.visualViewport.addEventListener("resize", placeBar); window.visualViewport.addEventListener("scroll", placeBar); }
    ed.title.addEventListener("input", changed);
    ed.title.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); ed.body.focus(); var r = document.createRange(); r.setStart(ed.body.firstChild || ed.body, 0); r.collapse(true); var s = window.getSelection(); s.removeAllRanges(); s.addRange(r); }
    });
    ed.title.addEventListener("paste", function (e) {
      e.preventDefault();
      cmd("insertText", ((e.clipboardData && e.clipboardData.getData("text/plain")) || "").replace(/\s+/g, " "));
    });
    ed.body.addEventListener("input", function (e) {
      if (!e.isComposing) { if (!shortcut(e)) slashCheck(); }
      changed(/^(insertText|insertCompositionText|insertFromComposition|deleteContentBackward|deleteContentForward|insertReplacementText)$/.test(e.inputType));
      tableTools();
      blockTools();
    });
    // Undo from anywhere -- the iPad keyboard's key, shake to undo, the
    // Edit menu -- comes here as historyUndo / historyRedo: mine, not the
    // browser's. iOS's Return can arrive only as an input: in a cell it
    // moves down.
    ed.body.addEventListener("beforeinput", function (e) {
      if (e.inputType === "historyUndo" || e.inputType === "historyRedo") { e.preventDefault(); history(e.inputType === "historyUndo" ? -1 : 1); return; }
      if (e.isComposing || e.inputType !== "insertParagraph") return;
      var cell = closestIn("td, th");
      if (cell) { e.preventDefault(); cellBelow(cell); }
    });
    ed.body.addEventListener("keydown", onKey);
    ed.body.addEventListener("paste", onPaste);
    ed.body.addEventListener("drop", function (e) { e.preventDefault(); });
    // A to-do's tick: the box drawn in its left edge. A picture: its
    // corners (rounded or square) and Delete, over its top corner.
    ed.body.addEventListener("click", function (e) {
      var t = e.target, btn = t.closest && t.closest(".rw-pic-tools button");
      if (ed.blkMenu) ed.blkMenu.hidden = true;
      if (btn) { e.preventDefault(); picAction(btn); return; }
      var fig = t.closest && t.closest("figure.rw-img");
      picTools(fig);
      var toc = t.closest && t.closest(".rw-toc");
      if (fig || toc || t.localName === "hr") pickSolid(fig || toc || t);
      var li = t.closest && t.closest(".rw-todo > li");
      if (li && e.offsetX < 30) { li.classList.toggle("rw-done"); changed(); }
    });
    ed.body.addEventListener("mousedown", function (e) { if (e.target.closest && e.target.closest(".rw-pic-tools, .rw-toc")) e.preventDefault(); });
    // Tapping the bar must leave the caret (and the keyboard) where it was.
    ed.bar.addEventListener("mousedown", function (e) { if (!e.target.closest("input")) e.preventDefault(); });
    ed.bar.addEventListener("click", onBar);
    window.addEventListener("resize", tableTools);
    window.addEventListener("resize", placeBlockTools);
  }

  function onKey(e) {
    if (e.isComposing || e.keyCode === 229) return;
    // A key that isn't a letter closes the typing step before it.
    if (ed.histTimer && (e.key.length > 1 || e.metaKey || e.ctrlKey)) record();
    if (slash && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      moveSlash(e.key === "ArrowDown" ? 1 : -1);
      return;
    }
    if (slash && e.key === "Enter") { e.preventDefault(); pickSlash(); return; }
    if (slash && e.key === "Escape") { e.preventDefault(); hidePanel(); return; }
    if (e.key === "Escape" && ed.blkMenu && !ed.blkMenu.hidden) { e.preventDefault(); ed.blkMenu.hidden = true; return; }
    var cell = closestIn("td, th");
    if (cell) {
      // Tab and Return move between cells; Shift-Return is a new line in one.
      if (e.key === "Tab") { e.preventDefault(); cellStep(cell, e.shiftKey ? -1 : 1); return; }
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); cellBelow(cell); return; }
      if (e.key === "Enter") { e.preventDefault(); cmd("insertLineBreak"); changed(); return; }
      if (e.key === "Backspace" || e.key === "Delete") {
        var rc = liveRange();
        if (rc && rc.collapsed && !cell.textContent) { e.preventDefault(); dropEmptyRow(cell, e.key === "Backspace"); return; }
      }
    }
    var mod = e.metaKey || e.ctrlKey;
    if (mod && !e.altKey) {
      var k = e.key.toLowerCase();
      if (k === "b" || k === "i" || k === "u") { e.preventDefault(); inline({ b: "bold", i: "italic", u: "underline" }[k]); return; }
      if (k === "z" || k === "y") { e.preventDefault(); history(k === "z" && !e.shiftKey ? -1 : 1); return; }
      if (k === "k") { e.preventDefault(); inline("link"); return; }
      // ⇧⌘↑ / ⇧⌘↓ move the block I'm in, as Notion's do.
      if (e.shiftKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        var mb = blockAt(liveRange() && liveRange().startContainer);
        if (mb && (e.key === "ArrowUp" ? mb.previousElementSibling : mb.nextElementSibling)) { e.preventDefault(); moveBlock(mb, e.key === "ArrowUp" ? mb.previousElementSibling : mb.nextElementSibling && mb.nextElementSibling.nextElementSibling); }
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      var b = blockAt(liveRange() && liveRange().startContainer);
      // Enter on a toggle's heading opens a line in its body; in code it's a new line.
      if (b && b.localName === "pre") { e.preventDefault(); cmd("insertText", "\n"); return; }
      var head = closestIn(".rw-tg-h");
      if (head) {
        e.preventDefault();
        var bodyEl = head.parentElement.querySelector(".rw-tg-b") || head.parentElement.appendChild(document.createElement("div"));
        bodyEl.className = "rw-tg-b";
        var p = document.createElement("p");
        p.innerHTML = "<br>";
        bodyEl.insertBefore(p, bodyEl.firstChild);
        putCaret(p);
        changed();
        return;
      }
      // An empty line in a callout, quote or toggle steps out of it.
      var inner = closestIn(".rw-co > p, blockquote > p, .rw-tg-b > p");
      if (inner && !inner.textContent && !inner.nextElementSibling) {
        e.preventDefault();
        var box = inner.closest(".rw-co, blockquote, .rw-tg");
        if (inner.previousElementSibling) inner.remove();
        var after = document.createElement("p");
        after.innerHTML = "<br>";
        box.after(after);
        putCaret(after);
        changed();
      }
    }
    if ((e.key === "Backspace" || e.key === "Delete") && removeAround(e.key === "Backspace")) { e.preventDefault(); changed(); tableTools(); return; }
    if (e.key === "Backspace") {
      // Backspace at the start of a heading, quote or code turns it back into text.
      var r = liveRange(), bl = r && blockAt(r.startContainer);
      if (r && r.collapsed && bl && /^(h1|h2|h3|pre|blockquote)$/.test(bl.localName) && atStart(r, bl)) {
        e.preventDefault();
        setBlock("p");
      }
    }
  }
  // Deleting around the blocks the browser can't take apart -- tables,
  // dividers, pictures -- which WebKit leaves in place (a selection
  // reaching into a table only empties cells; Backspace after a divider
  // can do nothing). True when it was handled here.
  function solid(el) { return !!el && (el.localName === "hr" || el.localName === "figure" || el.classList.contains("rw-tbl") || el.classList.contains("rw-toc")); }
  function removeAround(back) {
    var r = liveRange();
    if (!inBody(r)) return false;
    if (!r.collapsed && r.startContainer === ed.body && r.endContainer === ed.body && r.endOffset === r.startOffset + 1 && solid(ed.body.childNodes[r.startOffset])) {
      // A tapped divider or picture (picked whole) goes, the caret on the
      // line that took its place.
      var picked = ed.body.childNodes[r.startOffset], next = picked.nextElementSibling, prev = picked.previousElementSibling;
      picked.remove();
      lineAfterSolid();
      var to = next && !solid(next) ? next : prev && !solid(prev) ? prev : ed.body.lastElementChild;
      putCaret(firstLine(to), to === prev);
      return true;
    }
    if (!r.collapsed) {
      var sb = blockAt(r.startContainer), eb = blockAt(r.endContainer);
      if (!sb || !eb || sb === eb) return false;
      var span = [], n = sb;
      while (n) { span.push(n); if (n === eb) break; n = n.nextElementSibling; }
      if (!span.some(solid)) return false;
      var keepS = !solid(sb), keepE = !solid(eb), after = eb.nextElementSibling;
      if (keepS) { var rs = document.createRange(); rs.setStart(r.startContainer, r.startOffset); rs.setEnd(sb, sb.childNodes.length); rs.deleteContents(); }
      if (keepE) { var re = document.createRange(); re.setStart(eb, 0); re.setEnd(r.endContainer, r.endOffset); re.deleteContents(); }
      span.slice(1, -1).forEach(function (b) { b.remove(); });
      if (!keepS) sb.remove();
      if (!keepE) eb.remove();
      var at;
      if (keepS && keepE && /^(p|h1|h2|h3)$/.test(sb.localName) && /^(p|h1|h2|h3)$/.test(eb.localName)) {
        at = document.createRange(); at.selectNodeContents(sb); at.collapse(false);
        while (eb.firstChild) sb.appendChild(eb.firstChild);
        eb.remove();
      }
      var line = keepS && sb.isConnected ? sb : keepE && eb.isConnected ? eb : null;
      if (!line) { line = document.createElement("p"); ed.body.insertBefore(line, after); }
      if (!line.textContent && !line.querySelector("br, img")) line.appendChild(document.createElement("br"));
      lineAfterSolid();
      if (at && sb.isConnected) { var s = window.getSelection(); s.removeAllRanges(); s.addRange(at); remember(); }
      else putCaret(line, line === sb);
      return true;
    }
    var bl = blockAt(r.startContainer);
    if (!bl || solid(bl) || bl.localName === "ul" || bl.localName === "ol") return false;
    if (back) {
      var prev = bl.previousElementSibling;
      if (!solid(prev) || !atStart(r, bl)) return false;
      if (prev.classList.contains("rw-tbl")) {
        // An empty last row reads as a stray line under the table: it goes
        // first, the caret staying on its line.
        var rows = prev.querySelector("table").tBodies[0].rows, lastRow = rows[rows.length - 1];
        if (rows.length > 1 && rowEmpty(lastRow)) { lastRow.remove(); putCaret(bl); return true; }
        // Into the table's last cell: a table always has a line after it,
        // so an empty one goes only when something else follows.
        if (!bl.textContent && !bl.querySelector("img") && bl.nextElementSibling) bl.remove();
        var cells = prev.querySelectorAll("td, th");
        if (cells.length) putCaret(cells[cells.length - 1], true);
        return true;
      }
      prev.remove();
      putCaret(bl);
      return true;
    }
    var next = bl.nextElementSibling;
    if (!solid(next) || next.classList.contains("rw-tbl") || !atEnd(r, bl)) return false;
    next.remove();
    return true;
  }
  // A table, divider or picture can't be the last thing in the note.
  function lineAfterSolid() {
    var last = ed.body.lastElementChild;
    if (!last || solid(last)) ed.body.insertAdjacentHTML("beforeend", "<p><br></p>");
  }
  function atEnd(r, el) {
    var post = document.createRange();
    post.selectNodeContents(el);
    post.setStart(r.endContainer, r.endOffset);
    return post.toString() === "";
  }
  function atStart(r, el) {
    var pre = document.createRange();
    pre.selectNodeContents(el);
    pre.setEnd(r.startContainer, r.startOffset);
    return pre.toString() === "";
  }
  function putCaret(el, end) {
    var r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(!end);
    if (end) r.collapse(false);
    var s = window.getSelection();
    s.removeAllRanges(); s.addRange(r);
    remember();
  }

  // A picture pasted goes in as a picture, a table as a table (from a note,
  // a web page, Numbers or a spreadsheet's tab-separated text); anything
  // else as plain text, so a page copied from Safari doesn't bring its
  // fonts and colours along.
  function onPaste(e) {
    var dt = e.clipboardData;
    if (!dt) return;
    var files = Array.prototype.filter.call(dt.files || [], function (f) { return /^image\//.test(f.type); });
    e.preventDefault();
    if (files.length) { addPictures(files); return; }
    var text = dt.getData("text/plain") || "";
    var blocks = fromClipboard(dt.getData("text/html") || "", text);
    if (blocks) {
      insertAfter(blockAt(liveRange() && liveRange().startContainer), blocks);
      wrapTables(ed.body, true);
      changed();
      tableTools();
      return;
    }
    if (closestIn("td, th")) text = text.replace(/\s*[\r\n]+\s*/g, " ");
    if (text) cmd("insertText", text);
  }
  // The blocks to paste when the clipboard holds a table, else null.
  function fromClipboard(html, text) {
    if (/<table[\s>]/i.test(html)) {
      var box = clean(html);
      if (box.querySelector("table")) return box.innerHTML;
    }
    var lines = String(text || "").replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
    if (lines.length < 2 || !lines.every(function (l) { return l.indexOf("\t") !== -1; })) return null;
    return clean("<table>" + lines.map(function (l) {
      return "<tr>" + l.split("\t").map(function (c) { return "<td>" + esc(c.trim()) + "</td>"; }).join("") + "</tr>";
    }).join("") + "</table>").innerHTML;
  }

  // ---- a block's + and grip ----
  // Beside the block the caret is in (never on every line: there's no
  // hover on a finger), in the sheet's own margin so the text keeps the
  // reading edge: the grip opens Add below (a new line under it with the
  // block list) / Move up / Move down / Turn into / Delete, and holding
  // the grip drags the block to wherever it's dropped. A finger resting on
  // the grip is the start of a drag, so it never pops its name (data-no-tip,
  // as on the writing pads).
  var blkSheet = null, dropSheet = null;
  function blockTools() {
    if (!ed) return;
    if (!ed.blkTools) {
      ed.root.insertAdjacentHTML("beforeend",
        '<div class="rw-blk-tools" hidden>' +
        '<button type="button" class="rw-blk-grip" aria-label="Move or change this block" aria-haspopup="menu" data-no-tip>' + ICON.grip + "</button></div>" +
        '<div class="rw-blk-menu" role="menu" hidden></div><div class="rw-drop" hidden></div>');
      ed.blkTools = ed.root.querySelector(".rw-blk-tools");
      ed.blkMenu = ed.root.querySelector(".rw-blk-menu");
      ed.drop = ed.root.querySelector(".rw-drop");
      [ed.blkTools, ed.blkMenu].forEach(function (el) { el.addEventListener("mousedown", function (e) { e.preventDefault(); }); });
      var grip = ed.blkTools.querySelector(".rw-blk-grip");
      grip.addEventListener("pointerdown", gripDown);
      grip.addEventListener("click", function (e) {
        // The click that ends a drag isn't a tap.
        if (Date.now() - (ed.dropped || 0) < 400) return;
        e.preventDefault();
        if (ed.blkMenu.hidden) blockMenu(); else ed.blkMenu.hidden = true;
        placeBlockTools();
      });
      ed.blkMenu.addEventListener("click", function (e) { var b = e.target.closest("[data-blk], [data-bg]"); if (!b || b.disabled) return; if (b.dataset.blk) blockAction(b.dataset.blk); else { ed.blkMenu.hidden = true; colourRows(b.dataset.bg); } });
    }
    if (ed.dragging) return;
    var live = liveRange(), r = inBody(live) ? live : null;
    var bl = r ? (r.startContainer === ed.body ? (ed.body.childNodes[r.startOffset] && ed.body.childNodes[r.startOffset].nodeType === 1 ? ed.body.childNodes[r.startOffset] : null) : blockAt(r.startContainer)) : null;
    if (bl !== ed.blk) ed.blkMenu.hidden = true;
    // A picked divider or table of contents takes the tint, as a picked
    // picture does.
    ed.body.querySelectorAll(".rw-hr-on, .rw-toc-on").forEach(function (n) { if (n !== bl) n.classList.remove("rw-hr-on", "rw-toc-on"); });
    if (bl && bl.localName === "hr") bl.classList.add("rw-hr-on");
    if (bl && bl.classList.contains("rw-toc")) bl.classList.add("rw-toc-on");
    ed.blk = bl;
    ed.blkTools.hidden = !bl;
    if (!bl) ed.blkMenu.hidden = true;
    placeBlockTools();
  }
  function placeBlockTools() {
    if (!ed || !ed.blk || !ed.blk.isConnected) return;
    if (blkSheet === null) blkSheet = newSheet();
    if (!blkSheet) return;
    var root = ed.root.getBoundingClientRect(), body = ed.body.getBoundingClientRect(), b = ed.blk.getBoundingClientRect();
    var lh = parseFloat(getComputedStyle(ed.blk).lineHeight) || 24;
    var top = Math.round(b.top - root.top + Math.min(b.height, lh) / 2 - 16);
    var left = Math.round(body.left - root.left);
    var vv = window.visualViewport, bottom = (vv ? vv.height + vv.offsetTop : window.innerHeight) - 76;
    var menuH = ed.blkMenu.hidden ? 0 : ed.blkMenu.offsetHeight || 180;
    var menuTop = root.top + top + 36 + menuH > bottom ? top - menuH - 4 : top + 36;
    blkSheet.replaceSync(".rw-blk-tools { top: " + top + "px; left: " + left + "px; } .rw-blk-menu { top: " + Math.round(menuTop) + "px; left: " + (left + 20) + "px; }");
  }
  function blockMenu() {
    var bl = ed.blk;
    var item = function (k, label, off, cls) {
      return '<button type="button" class="rw-block-item' + (cls ? " " + cls : "") + '" role="menuitem" data-blk="' + k + '"' + (off ? " disabled" : "") + ">" + label + "</button>";
    };
    ed.blkMenu.innerHTML = item("add", "Add below") + item("up", "Move up", !bl.previousElementSibling) + item("down", "Move down", !bl.nextElementSibling) +
      item("turn", "Turn into…", solid(bl)) + item("delete", "Delete", false, "rw-tbl-del") + (rowsNow().length ? rowColours("Row colour") : "");
    ed.blkMenu.hidden = false;
  }
  function blockAction(k) {
    var bl = ed.blk;
    ed.blkMenu.hidden = true;
    if (!bl || !bl.isConnected) return;
    if (k === "add") { addBelow(); return; }
    if (k === "up" || k === "down") { moveBlock(bl, k === "up" ? bl.previousElementSibling : bl.nextElementSibling && bl.nextElementSibling.nextElementSibling); return; }
    if (k === "turn") { putCaret(firstLine(bl), true); togglePanel("blocks"); return; }
    if (k === "delete") {
      var next = bl.nextElementSibling || bl.previousElementSibling;
      bl.remove();
      if (!next) { next = document.createElement("p"); next.innerHTML = "<br>"; ed.body.appendChild(next); }
      lineAfterSolid();
      putCaret(firstLine(next));
      changed();
      blockTools();
      tableTools();
    }
  }
  // ---- a row's colour ----
  // The rows the caret or selection is in: a list item, a table's row, a
  // line inside a toggle, else the whole block (a divider, picture or
  // table of contents has none).
  function rowsNow() {
    var live = liveRange(), r = inBody(live) ? live : ed.range;
    if (!r) return [];
    if (r.collapsed) { var one = rowAt(r.startContainer); return one ? [one] : []; }
    var rows = [], walker = document.createTreeWalker(ed.body, 4), n;
    while ((n = walker.nextNode())) {
      if (!r.intersectsNode(n) || !n.nodeValue.trim()) continue;
      // A selection ending right before a line (or starting right after
      // one) only touches it.
      if ((n === r.endContainer && r.endOffset === 0) || (n === r.startContainer && r.startOffset === n.nodeValue.length)) continue;
      var row = rowAt(n);
      if (row && rows.indexOf(row) === -1) rows.push(row);
    }
    return rows;
  }
  function rowAt(node) {
    var el = node.nodeType === 1 ? node : node.parentElement, bl = blockAt(node);
    if (!bl || !el) return null;
    var row = el.closest("li, tr") || el.closest(".rw-tg-h, .rw-tg-b > *") || bl;
    return row === bl && solid(bl) ? null : row;
  }
  function rowColours(label) {
    var rows = rowsNow(), on = rows.length ? rows[0].getAttribute("data-bg") || "" : null;
    var sw = function (h, label) { return '<button type="button" class="rw-sw' + (h ? "" : " rw-sw-none") + '" data-bg="' + h + '"' + (h ? ' data-c="' + h + '"' : "") + ' aria-label="' + label + '" aria-pressed="' + (on === h) + '"></button>'; };
    return '<div class="rw-swatches rw-sw-row" role="group" aria-label="Row colour"><span class="rw-sw-label">' + (label || "Row") + "</span>" + sw("", "No row colour") +
      PICKS.map(function (h) { return sw(h, "Row " + hueName(h)); }).join("") + "</div>";
  }
  function colourRows(hue) {
    var rows = rowsNow();
    if (!rows.length) { hint("Tap a line first."); return; }
    rows.forEach(function (n) { if (hue) n.setAttribute("data-bg", hue); else n.removeAttribute("data-bg"); });
    changed();
    blockTools();
  }
  // Where the caret goes in a block: its first line of text, a table's
  // first cell, or the block itself.
  function firstLine(bl) { return bl.querySelector("td, th, li, p") || bl; }
  // Moves a block before `before` (null: to the end), caret back in it.
  function moveBlock(bl, before) {
    if (before === bl || (before && before === bl.nextElementSibling)) return;
    ed.body.insertBefore(bl, before);
    lineAfterSolid();
    if (solid(bl) && !bl.classList.contains("rw-tbl")) pickSolid(bl);
    else putCaret(firstLine(bl), true);
    changed();
    blockTools();
    tableTools();
    if (bl.scrollIntoView) bl.scrollIntoView({ block: "nearest" });
  }
  // A divider or picture has no caret of its own: tapping it selects it
  // whole, so its grip shows.
  function pickSolid(bl) {
    var r = document.createRange();
    r.selectNode(bl);
    var sel = window.getSelection();
    sel.removeAllRanges(); sel.addRange(r);
    remember();
  }
  function addBelow() {
    var bl = ed.blk;
    if (!bl) return;
    var line = bl;
    if (bl.localName !== "p" || bl.textContent || bl.querySelector("img")) {
      line = document.createElement("p");
      line.innerHTML = "<br>";
      bl.after(line);
    }
    putCaret(line);
    changed();
    blockTools();
    togglePanel("blocks");
  }
  // Holding the grip: once the finger moves, the block lifts (dimmed in
  // place), a line shows where it will land, and the page scrolls near
  // the top or bottom edge. A grip that doesn't move is a tap: the menu.
  function gripDown(e) {
    if (e.button > 0 || !ed.blk) return;
    var grip = e.currentTarget, bl = ed.blk, y0 = e.clientY, target = null, scroller = null, lastY = y0;
    try { grip.setPointerCapture(e.pointerId); } catch (err) { /* older WebKit */ }
    function blocks() { return Array.prototype.filter.call(ed.body.children, function (n) { return n !== bl; }); }
    function aim(y) {
      var list = blocks(), before = null;
      for (var i = 0; i < list.length; i++) { var r = list[i].getBoundingClientRect(); if (y < r.top + r.height / 2) { before = list[i]; break; } }
      target = before;
      var root = ed.root.getBoundingClientRect(), body = ed.body.getBoundingClientRect(), at;
      if (before) at = before.getBoundingClientRect().top - 6;
      else { var last = list[list.length - 1]; at = last ? last.getBoundingClientRect().bottom + 2 : body.top; }
      if (dropSheet === null) dropSheet = newSheet();
      if (dropSheet) dropSheet.replaceSync(".rw-drop { top: " + Math.round(at - root.top) + "px; left: " + Math.round(body.left - root.left + 24) + "px; right: " + Math.round(root.right - body.right + 18) + "px; }");
    }
    function edge() {
      var vv = window.visualViewport, h = vv ? vv.height : window.innerHeight;
      return lastY < 90 ? -14 : lastY > h - 140 ? 14 : 0;
    }
    function move(ev) {
      lastY = ev.clientY;
      if (!ed.dragging) {
        if (Math.abs(ev.clientY - y0) < 6) return;
        ed.dragging = true;
        ed.blkMenu.hidden = true;
        hidePanel();
        bl.classList.add("rw-lifted");
        ed.drop.hidden = false;
        ed.root.classList.add("rw-dragging");
        scroller = setInterval(function () { var d = edge(); if (d) { window.scrollBy(0, d); aim(lastY); } }, 30);
      }
      ev.preventDefault();
      aim(ev.clientY);
    }
    function up() {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      grip.removeEventListener("pointercancel", cancel);
      clearInterval(scroller);
      if (!ed || !ed.dragging) return;
      ed.dragging = false;
      ed.dropped = Date.now();
      bl.classList.remove("rw-lifted");
      ed.drop.hidden = true;
      ed.root.classList.remove("rw-dragging");
      moveBlock(bl, target);
    }
    function cancel() { target = bl.nextElementSibling; up(); }
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", cancel);
  }

  // ---- the bar and its panels ----
  function onBar(e) {
    var b = e.target.closest("button");
    if (!b || !ed) return;
    if (b.dataset.bar) {
      var k = b.dataset.bar;
      if (k === "blocks" || k === "format") { togglePanel(k); return; }
      hidePanel();
      restore();
      if (k === "todo") setBlock("todo");
      else if (k === "photo") pickPictures();
      else if (k === "undo" || k === "redo") history(k === "undo" ? -1 : 1);
      else if (k === "kbd") { ed.body.blur(); ed.title.blur(); }
      return;
    }
    if (b.dataset.block) { var bk = b.dataset.block; dropSlash(); hidePanel(); restore(); if (bk === "photo") pickPictures(); else setBlock(bk); return; }
    if (b.dataset.inline) { restore(); inline(b.dataset.inline); markBar(); return; }
    if (b.dataset.hl != null) { restore(); colour("mark", b.dataset.hl); return; }
    if (b.dataset.fg != null) { restore(); colour("span", b.dataset.fg); return; }
    if (b.dataset.bg != null) {
      restore();
      colourRows(b.dataset.bg);
      ed.panel.querySelectorAll("[data-bg]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
    }
  }
  function togglePanel(kind) {
    if (ed.panelKind === kind) { hidePanel(); return; }
    slash = null;
    showPanel(kind, kind === "blocks" ? blocksHtml(BLOCKS) : formatHtml());
    if (kind === "format") markBar();
  }
  function showPanel(kind, html) {
    ed.panelKind = kind;
    ed.panel.innerHTML = html;
    ed.panel.hidden = false;
    ed.bar.querySelectorAll("[data-bar]").forEach(function (b) { b.setAttribute("aria-expanded", String(b.dataset.bar === kind)); });
  }
  function hidePanel() {
    if (!ed) return;
    ed.panelKind = null;
    slash = null;
    ed.panel.hidden = true;
    ed.panel.innerHTML = "";
    ed.bar.querySelectorAll("[aria-expanded]").forEach(function (b) { b.removeAttribute("aria-expanded"); });
  }
  function blocksHtml(list, on) {
    if (!list.length) return '<p class="rw-panel-none">No block by that name</p>';
    return '<div class="rw-blocks" role="menu">' + list.map(function (b, i) {
      return '<button type="button" class="rw-block-item' + (i === (on || 0) && on != null ? " rw-on" : "") + '" role="menuitem" data-block="' + b.key + '">' +
        '<span class="rw-block-ic" aria-hidden="true">' + (ICON[b.key] || ICON.text) + "</span>" + esc(b.label) + "</button>";
    }).join("") + "</div>";
  }
  function formatHtml() {
    return '<div class="rw-format">' +
      '<div class="rw-seg">' + INLINE.map(function (f) {
        return '<button type="button" class="rw-fmt" data-inline="' + f.key + '" aria-label="' + f.label + '" aria-pressed="false">' + f.html + "</button>";
      }).join("") + "</div>" +
      '<div class="rw-swatches" role="group" aria-label="Highlight"><span class="rw-sw-label">Highlight</span>' +
      '<button type="button" class="rw-sw rw-sw-none" data-hl="" aria-label="No highlight"></button>' +
      PICKS.map(function (h) { return '<button type="button" class="rw-sw" data-hl="' + h + '" data-c="' + h + '" aria-label="' + 'Highlight ' + hueName(h) + '"></button>'; }).join("") + "</div>" +
      '<div class="rw-swatches" role="group" aria-label="Text colour"><span class="rw-sw-label">Text</span>' +
      '<button type="button" class="rw-sw rw-sw-none rw-sw-text" data-fg="" aria-label="Default text colour">A</button>' +
      PICKS.map(function (h) { return '<button type="button" class="rw-sw rw-sw-text" data-fg="' + h + '" data-c="' + h + '" aria-label="' + 'Text ' + hueName(h) + '">A</button>'; }).join("") + "</div>" +
      rowColours() + "</div>";
  }

  // ---- a picture's choices ----
  function picTools(fig) {
    ed.body.querySelectorAll(".rw-pic-tools").forEach(function (n) { n.remove(); });
    ed.body.querySelectorAll(".rw-img-on").forEach(function (n) { n.classList.remove("rw-img-on"); });
    if (!fig) return;
    fig.classList.add("rw-img-on");
    var sq = fig.classList.contains("rw-sq");
    var bar = document.createElement("span");
    bar.className = "rw-pic-tools";
    bar.contentEditable = "false";
    bar.innerHTML = '<button type="button" data-pic="round" aria-pressed="' + !sq + '">Rounded</button>' +
      '<button type="button" data-pic="square" aria-pressed="' + sq + '">Square</button>' +
      '<button type="button" class="rw-pic-del" data-pic="delete" aria-label="Delete picture">' + G('<path d="M3 5h12M7 5V3.3h4V5M4.6 5l.8 10h7.2l.8-10"/>', 16) + "</button>";
    fig.appendChild(bar);
  }
  function picAction(btn) {
    var fig = btn.closest("figure.rw-img");
    if (!fig) return;
    var k = btn.dataset.pic;
    if (k === "delete") {
      var next = fig.nextElementSibling;
      fig.remove();
      if (next) putCaret(next);
    } else {
      fig.classList.toggle("rw-sq", k === "square");
      picTools(fig);
    }
    changed();
  }

  // ---- tables ----
  // Tab / Return move between cells (a row is added past the last one); a
  // ⋯ over the table's corner, while the caret is in it, adds and deletes
  // rows and columns.
  function cellStep(cell, d) {
    var table = cell.closest("table"), cells = Array.prototype.slice.call(table.querySelectorAll("th, td"));
    var next = cells[cells.indexOf(cell) + d];
    if (!next && d > 0) next = addRow(table.rows[table.rows.length - 1]).cells[0];
    if (next) caretIn(next);
    tableTools();
  }
  function cellBelow(cell) {
    var row = cell.parentElement, table = row.closest("table");
    var below = table.rows[row.rowIndex + 1] || addRow(row);
    caretIn(below.cells[Math.min(cell.cellIndex, below.cells.length - 1)]);
    tableTools();
  }
  // The caret at the end of a cell's text (at its start when it's empty).
  function caretIn(c) { putCaret(c, !!c.textContent); }
  // A row after `row` (the header's goes first in the body).
  function addRow(row) {
    var table = row.closest("table"), tr = emptyRow(document, table.rows[0].cells.length, "td");
    tr.querySelectorAll("td").forEach(function (c) { c.innerHTML = "<br>"; });
    if (row.parentElement.localName === "thead") table.tBodies[0].insertBefore(tr, table.tBodies[0].firstChild);
    else row.after(tr);
    changed();
    return tr;
  }
  function rowEmpty(row) { return !row.textContent.trim(); }
  // Backspace or Delete in a row with nothing in it takes the row out, and
  // in a table with nothing in it the table; a header, or the only row
  // under one, stays.
  function dropEmptyRow(cell, back) {
    var row = cell.parentElement, table = row.closest("table");
    if (!table.textContent.trim()) { ed.tblCell = cell; tableAction("deltable"); return; }
    if (!rowEmpty(row) || row.parentElement.localName === "thead" || table.tBodies[0].rows.length < 2) return;
    var above = table.rows[row.rowIndex - 1], below = table.rows[row.rowIndex + 1];
    row.remove();
    if (back || !below) putCaret(above.cells[above.cells.length - 1], true);
    else putCaret(below.cells[0]);
    changed();
    tableTools();
    blockTools();
  }
  var tblSheet = null;
  function tableTools() {
    if (!ed) return;
    var cell = closestIn("td, th"), wrap = cell && cell.closest(".rw-tbl");
    if (!ed.tblBtn) {
      ed.root.insertAdjacentHTML("beforeend", '<button type="button" class="rw-tbl-more" aria-label="Table options" aria-haspopup="menu" hidden>' + ICON.more + "</button>" +
        '<div class="rw-tbl-menu" role="menu" hidden></div>');
      ed.tblBtn = ed.root.querySelector(".rw-tbl-more");
      ed.tblMenu = ed.root.querySelector(".rw-tbl-menu");
      [ed.tblBtn, ed.tblMenu].forEach(function (el) { el.addEventListener("mousedown", function (e) { e.preventDefault(); }); });
      ed.tblBtn.addEventListener("click", function () { if (ed.tblMenu.hidden) tableMenu(); else ed.tblMenu.hidden = true; placeTableTools(); });
      ed.tblMenu.addEventListener("click", function (e) { var b = e.target.closest("[data-tbl]"); if (b && !b.disabled) tableAction(b.dataset.tbl); });
    }
    if (cell !== ed.tblCell) ed.tblMenu.hidden = true;
    ed.tblCell = cell;
    ed.tblBtn.hidden = !wrap;
    if (!wrap) ed.tblMenu.hidden = true;
    placeTableTools();
  }
  function placeTableTools() {
    if (!ed || !ed.tblCell || !ed.tblCell.isConnected) return;
    if (tblSheet === null) tblSheet = newSheet();
    if (!tblSheet) return;
    var root = ed.root.getBoundingClientRect(), w = ed.tblCell.closest(".rw-tbl").getBoundingClientRect();
    var top = Math.round(w.top - root.top - 16), right = Math.round(root.right - w.right + 2);
    // The menu opens under the ⋯, or over it when the keyboard and bar
    // leave no room below.
    var vv = window.visualViewport, bottom = (vv ? vv.height + vv.offsetTop : window.innerHeight) - 76;
    var menuH = ed.tblMenu.hidden ? 0 : ed.tblMenu.offsetHeight || 236;
    var menuTop = w.top - 16 + 40 + menuH > bottom ? top - menuH - 6 : top + 40;
    tblSheet.replaceSync(".rw-tbl-more { top: " + top + "px; right: " + right + "px; } .rw-tbl-menu { top: " + Math.round(menuTop) + "px; right: " + right + "px; }");
  }
  function tableMenu() {
    var cell = ed.tblCell, row = cell.parentElement, table = row.closest("table");
    var inHead = row.parentElement.localName === "thead", oneRow = table.tBodies[0].rows.length < 2, oneCol = row.cells.length < 2;
    var item = function (k, label, off, cls) {
      return '<button type="button" class="rw-block-item' + (cls ? " " + cls : "") + '" role="menuitem" data-tbl="' + k + '"' + (off ? " disabled" : "") + ">" + label + "</button>";
    };
    ed.tblMenu.innerHTML = item("row", "Add row") + item("col", "Add column") +
      item("delrow", "Delete row", inHead || oneRow) + item("delcol", "Delete column", oneCol) +
      item("deltable", "Delete table", false, "rw-tbl-del");
    ed.tblMenu.hidden = false;
  }
  function tableAction(k) {
    var cell = ed.tblCell, row = cell.parentElement, table = row.closest("table"), i = cell.cellIndex, to = null;
    ed.tblMenu.hidden = true;
    if (k === "row") to = addRow(row).cells[i];
    else if (k === "col") {
      Array.prototype.forEach.call(table.rows, function (r) {
        var c = document.createElement(r.parentElement.localName === "thead" ? "th" : "td");
        c.innerHTML = "<br>";
        r.cells[i].after(c);
      });
      to = row.cells[i + 1];
    } else if (k === "delrow") {
      var near = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      to = near.cells[i];
    } else if (k === "delcol") {
      Array.prototype.forEach.call(table.rows, function (r) { r.cells[i].remove(); });
      to = row.cells[Math.min(i, row.cells.length - 1)];
    } else if (k === "deltable") {
      var wrap = table.closest(".rw-tbl"), next = wrap.nextElementSibling;
      if (!next) { next = document.createElement("p"); next.innerHTML = "<br>"; wrap.after(next); }
      wrap.remove();
      to = next;
    }
    changed();
    if (to) caretIn(to);
    tableTools();
  }

  // ---- shortcuts ----
  // Typed at the start of a line, then a space: the line becomes that
  // block and the marker goes, as in Notion ("---" needs no space).
  var SHORTCUTS = [
    [/^#$/, "h1"], [/^##$/, "h2"], [/^###$/, "h3"], [/^[-*•]$/, "ul"], [/^1[.)]$/, "ol"],
    [/^\[\s?\]$/, "todo"], [/^>$/, "quote"], [/^```$/, "code"]
  ];
  function shortcut(e) {
    if (e.inputType !== "insertText" || !e.data) return false;
    var r = liveRange();
    if (!inBody(r) || !r.collapsed) return false;
    var bl = blockAt(r.startContainer);
    if (!bl || bl.localName !== "p") return false;
    var pre = document.createRange();
    pre.selectNodeContents(bl);
    pre.setEnd(r.startContainer, r.startOffset);
    var typed = pre.toString(), key = null;
    if (/^[ \u3000]$/.test(e.data)) {
      var mark = typed.slice(0, -1);
      SHORTCUTS.some(function (x) { if (x[0].test(mark)) { key = x[1]; return true; } return false; });
    } else if (typed === "---" || typed === "ーーー") key = "hr";
    if (!key) return false;
    var sel = window.getSelection();
    sel.removeAllRanges(); sel.addRange(pre);
    cmd("delete");
    remember();
    setBlock(key);
    return true;
  }

  // ---- "/" ----
  var slash = null; // { node, start, items, on }
  function slashCheck() {
    if (!ed) return;
    var r = liveRange();
    if (!inBody(r) || !r.collapsed || r.startContainer.nodeType !== 3) { if (slash) hidePanel(); return; }
    var text = r.startContainer.nodeValue.slice(0, r.startOffset);
    var m = /(^|\s)\/([a-z0-9-]*)$/i.exec(text);
    if (!m || closestIn("pre, code, table")) { if (slash) hidePanel(); return; }
    var q = m[2].toLowerCase();
    var items = BLOCKS.filter(function (b) { return !q || b.words.split(" ").some(function (w) { return w.indexOf(q) === 0; }) || b.label.toLowerCase().indexOf(q) === 0; });
    slash = { node: r.startContainer, start: r.startOffset - m[2].length - 1, end: r.startOffset, items: items, on: 0 };
    ed.panelKind = "slash";
    ed.panel.innerHTML = blocksHtml(items, 0);
    ed.panel.hidden = false;
  }
  function moveSlash(d) {
    if (!slash.items.length) return;
    slash.on = (slash.on + d + slash.items.length) % slash.items.length;
    ed.panel.innerHTML = blocksHtml(slash.items, slash.on);
  }
  function pickSlash() {
    var item = slash.items[slash.on];
    if (!item) { hidePanel(); return; }
    dropSlash();
    hidePanel();
    if (item.key === "photo") pickPictures(); else setBlock(item.key);
  }
  // Takes the typed "/word" out of the text.
  function dropSlash() {
    if (!slash) return;
    var s = slash;
    slash = null;
    try {
      var r = document.createRange();
      r.setStart(s.node, s.start);
      r.setEnd(s.node, Math.min(s.end, s.node.nodeValue.length));
      var sel = window.getSelection();
      sel.removeAllRanges(); sel.addRange(r);
      cmd("delete");
      remember();
    } catch (e) { /* the text changed under it */ }
  }

  // ---- blocks ----
  function setBlock(key) {
    var r = liveRange();
    if (!inBody(r)) { restore(); r = liveRange(); }
    if (!inBody(r)) return;
    // From inside a table, a new block goes on the line after it.
    var inTable = closestIn(".rw-tbl");
    if (inTable) {
      var after = inTable.nextElementSibling;
      if (!after || after.localName !== "p" || after.textContent) { after = document.createElement("p"); after.innerHTML = "<br>"; inTable.after(after); }
      putCaret(after);
      r = liveRange();
    }
    var bl = blockAt(r.startContainer), was = rowAt(r.startContainer), bg = was && was.getAttribute("data-bg");
    if (/^(p|h1|h2|h3)$/.test(key) || key === "quote" || key === "code") {
      // Out of a list first, so a heading doesn't land inside an <li>.
      if (closestIn("li")) cmd(closestIn("ol") ? "insertOrderedList" : "insertUnorderedList");
      cmd("formatBlock", "<" + ({ quote: "blockquote", code: "pre" }[key] || key) + ">");
    } else if (key === "ul" || key === "ol" || key === "todo") {
      var list = closestIn("ul, ol");
      var want = key === "ol" ? "ol" : "ul";
      if (!list || list.localName !== want) { cmd(want === "ol" ? "insertOrderedList" : "insertUnorderedList"); list = closestIn("ul, ol"); }
      else if (list.classList.contains("rw-todo") === (key === "todo")) { cmd(want === "ol" ? "insertOrderedList" : "insertUnorderedList"); list = null; }
      if (list) {
        list.classList.toggle("rw-todo", key === "todo");
        // Chrome can leave the new list inside the line it came from.
        var holder = list.parentElement;
        if (holder && holder.localName === "p") {
          var r2 = liveRange(), at = r2 && r2.startContainer, off = r2 && r2.startOffset;
          holder.after(list);
          if (!holder.textContent.trim()) holder.remove();
          if (at && list.contains(at)) { var s2 = window.getSelection(); s2.collapse(at, off); }
        }
      }
    } else if (key === "hr") {
      insertAfter(bl, "<hr>");
    } else if (key === "toc") {
      // No empty line left between it and what follows.
      var spare = insertAfter(bl, '<div class="rw-toc"></div>').nextElementSibling, below = spare.nextElementSibling;
      if (below && !spare.textContent) { spare.remove(); if (solid(below)) pickSolid(below); else putCaret(firstLine(below)); }
    } else if (key === "table") {
      var made = insertAfter(bl, "<table><thead><tr><th></th><th></th></tr></thead><tbody><tr><td></td><td></td></tr><tr><td></td><td></td></tr></tbody></table>");
      wrapTables(ed.body, true);
      putCaret(made.querySelector("th"));
      tableTools();
    } else if (key === "callout") {
      wrapBlock(bl, '<div class="rw-co"><p>💡&nbsp;' + (bl && bl.localName === "p" ? bl.innerHTML.replace(/^<br>$/, "") : "") + "</p></div>", true);
    } else if (key === "toggle") {
      wrapBlock(bl, '<div class="rw-tg rw-open"><p class="rw-tg-h">' + (bl && bl.localName === "p" && bl.textContent ? bl.innerHTML : "<br>") + '</p><div class="rw-tg-b"><p><br></p></div></div>', true);
    }
    // A coloured line keeps its colour as another kind of line.
    if (bg && /^(p|h1|h2|h3|quote|code|ul|ol|todo)$/.test(key)) {
      var now = liveRange(), row = inBody(now) && rowAt(now.startContainer);
      if (row) row.setAttribute("data-bg", bg);
    }
    changed();
  }
  // Swaps the block for `html` in one undoable step, caret at its first line.
  function wrapBlock(bl, html, end) {
    if (!bl) return;
    var r = document.createRange();
    r.selectNode(bl);
    var s = window.getSelection();
    s.removeAllRanges(); s.addRange(r);
    cmd("insertHTML", html);
    var now = blockAt(liveRange() && liveRange().startContainer) || ed.body.lastElementChild;
    var target = now && (now.querySelector("p") || now);
    var box = target && target.closest(".rw-co, .rw-tg");
    if (box) putCaret(box.querySelector("p"), end);
  }
  // A divider or picture goes in after the block I'm in (in place of it
  // when that's an empty line), with a line after it to keep writing on.
  function insertAfter(bl, html) {
    var box = document.createElement("div");
    box.innerHTML = html;
    var nodes = Array.prototype.slice.call(box.childNodes), last = nodes[nodes.length - 1];
    if (bl && bl.localName === "p" && !bl.textContent && !bl.querySelector("img")) bl.replaceWith.apply(bl, nodes);
    else if (bl) bl.after.apply(bl, nodes);
    else nodes.forEach(function (n) { ed.body.appendChild(n); });
    var next = last.nextElementSibling;
    if (!next || next.localName !== "p" || next.textContent) { next = document.createElement("p"); next.innerHTML = "<br>"; last.after(next); }
    putCaret(next);
    return last;
  }

  // ---- inline ----
  function inline(key) {
    if (key === "code") { wrapInline("code"); changed(); return; }
    if (key === "link") {
      var a = closestIn("a");
      if (a) { selectNode(a); cmd("unlink"); changed(); return; }
      var r = ed.range;
      if (!r || r.collapsed) { hint("Select the words to link first."); return; }
      var saved = r.cloneRange();
      if (ed.opts.ask) {
        ed.opts.ask({ title: "Link", label: "Web address", value: "https://", confirm: "Add Link", type: "url", onConfirm: function (v) {
          if (!/^(https?:\/\/|mailto:)/i.test(v)) v = "https://" + v.replace(/^\/+/, "");
          ed.range = saved; restore(); cmd("createLink", v); changed();
        } });
      }
      return;
    }
    cmd(key);
    changed();
  }
  function selectNode(n) {
    var r = document.createRange(); r.selectNodeContents(n);
    var s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
  }
  // Wraps the selection in <tag> -- or, inside one already, takes it off.
  function wrapInline(tag, hue) {
    var r = liveRange();
    if (!inBody(r)) return;
    var sel = tag === "mark" ? "mark" : tag === "span" ? "span[data-c]" : tag;
    // Done on the DOM itself: the browser's insertHTML rewrites inline
    // markup it doesn't know (a <mark> came back as a bare <span>).
    var on = closestIn(sel);
    if (on) {
      // Inside one already: a new colour recolours the whole run, the same
      // one (or none) takes it off.
      if (hue && on.getAttribute("data-c") !== hue) { on.setAttribute("data-c", hue); selectNode(on); return; }
      var first = on.firstChild, last = on.lastChild;
      on.replaceWith.apply(on, Array.prototype.slice.call(on.childNodes));
      if (first) { var rr = document.createRange(); rr.setStartBefore(first); rr.setEndAfter(last); var ss = window.getSelection(); ss.removeAllRanges(); ss.addRange(rr); }
      return;
    }
    if (r.collapsed) { hint("Select some words first."); return; }
    if (tag !== "code" && !hue) return;
    var el = document.createElement(tag);
    if (hue) { el.className = tag === "mark" ? "rw-hl" : "rw-c"; el.setAttribute("data-c", hue); }
    el.appendChild(r.extractContents());
    // Same kind inside it goes: one colour per run.
    el.querySelectorAll(sel).forEach(function (n) { n.replaceWith.apply(n, Array.prototype.slice.call(n.childNodes)); });
    r.insertNode(el);
    selectNode(el);
  }
  function colour(tag, hue) {
    wrapInline(tag, hue || null);
    changed();
  }
  function hint(text) { if (ed && ed.opts.say) ed.opts.say(text); }

  // ---- pictures ----
  function pickPictures() {
    var input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.multiple = true;
    input.className = "notes-file-input";
    input.addEventListener("change", function () {
      var files = Array.prototype.slice.call(input.files || []);
      input.remove();
      if (files.length) addPictures(files);
    });
    document.body.appendChild(input);
    input.click();
  }
  function addPictures(files) {
    var keep = ed;
    files.reduce(function (chain, f) {
      return chain.then(function () { return shrink(f); }).then(function (src) {
        if (ed !== keep) return;
        restore();
        var bl = blockAt(liveRange() && liveRange().startContainer);
        insertAfter(bl, '<figure class="rw-img"><img src="' + src + '" alt=""></figure>');
        changed();
      }, function (err) { hint("Couldn’t add it — " + err.message + "."); });
    }, Promise.resolve());
  }

  return {
    open: open,
    save: flush,
    close: close,
    isOpen: function () { return !!ed; },
    isWritten: isWritten,
    showWritten: showWritten,
    fileHtml: fileHtml,
    cleanHtml: function (html) { return clean(html).innerHTML; },
    caretAt: function (el) { if (ed) putCaret(firstLine(el)); },
    __testHooks: { clean: function (html) { return clean(html).innerHTML; }, serialize: serialize, fromClipboard: fromClipboard,
      setBlock: setBlock, tableAction: tableAction, tableTools: tableTools, cellStep: cellStep, putCaret: putCaret, record: record, blockTools: blockTools }
  };
})();
