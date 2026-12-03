// Writing a note in raume (RaumeStudy.noteEditor) -- the editor behind
// Notes › Add › Write a note, and Edit on a note written here.
//
// What I see while writing is the finished note: one contenteditable
// article of blocks (text, headings, lists, to-dos, toggles, quotes,
// callouts, code, dividers, pictures), formatted from a bar -- above the
// keyboard on a phone, under the top bar on an iPad -- or a "/" menu that
// narrows as I type. The browser's own editing commands do the work, so
// typing Japanese (IME composition) and undo / redo stay native.
//
// A written note is saved as a small HTML file like any other note:
// <meta name="raume-note" content="written"> and <article class="rw">.
// Its markup is only plain text formatting with classes (no style="" --
// the CSP forbids it), and both saving and reading pass it through one
// allowlist (clean), so a pasted or older file can never bring in more.
// Reading it adds what the typed text can't carry: furigana on words
// raume knows (the Journal's word map) and a speaker on each block with
// Japanese in it.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.noteEditor = (function () {
  "use strict";

  var shared = window.RaumeStudy.shared;
  var esc = shared.escapeHtml;

  // ---------------------------------------------------------------------
  // The allowlist
  // ---------------------------------------------------------------------
  var TAGS = { p: 1, h1: 1, h2: 1, h3: 1, ul: 1, ol: 1, li: 1, blockquote: 1, pre: 1, code: 1, hr: 1, br: 1,
    b: 1, strong: 1, i: 1, em: 1, u: 1, s: 1, mark: 1, span: 1, a: 1, div: 1, figure: 1, img: 1 };
  var RENAME = { strike: "s", del: "s", ins: "u", section: "div", article: "div", h4: "h3", h5: "h3", h6: "h3" };
  var DROP = /^(script|style|iframe|frame|frameset|object|embed|applet|meta|base|link|template|form|input|button|textarea|select|video|audio|source|picture|canvas|svg|math|title|head|rt|rp)$/;
  // Every class a written note may carry.
  var CLASSES = {
    "rw-todo": 1, "rw-done": 1, "rw-tg": 1, "rw-tg-h": 1, "rw-tg-b": 1, "rw-open": 1, "rw-co": 1, "rw-img": 1, "rw-sq": 1,
    "rw-hl": 1, "rw-c": 1
  };
  // Colours come from raume's tile hues only.
  var HUES = ["amber", "green", "blue", "purple", "clay"];
  var HUE_NAMES = { amber: "Yellow", green: "Green", blue: "Blue", purple: "Purple", clay: "Red" };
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
  // A written note's blocks, cleaned, from its whole HTML.
  function clean(html) {
    var doc = parse(html);
    var art = doc.querySelector("article.rw") || doc.body;
    var box = doc.createElement("div");
    while (art.firstChild) box.appendChild(art.firstChild);
    cleanTree(box);
    // Loose text and inline runs at the top level go into paragraphs.
    var p = null;
    Array.prototype.slice.call(box.childNodes).forEach(function (n) {
      var block = n.nodeType === 1 && /^(p|h1|h2|h3|ul|ol|blockquote|pre|hr|div|figure)$/.test(n.localName);
      if (block) { p = null; return; }
      if (n.nodeType === 3 && !n.textContent.trim() && !p) { n.remove(); return; }
      if (!p) { p = doc.createElement("p"); box.insertBefore(p, n); }
      p.appendChild(n);
    });
    return box;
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
  var KANJI = /[㐀-鿿豈-﫿々〆ヶ]/;
  var JAPANESE = /[぀-ヿ㐀-鿿豈-﫿々〆ヶ]/;
  var SPEAKER_ICON = '<svg viewBox="0 0 18 18" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 7v4h3l4 3V4L5 7H2Z"/><path d="M12 6.3a3 3 0 0 1 0 5.4"/><path d="M14.2 4.3a6 6 0 0 1 0 9.4"/></svg>';
  // Furigana over the kanji of words raume knows, set in the text nodes of
  // `el` (not inside code). A kanji nobody gave a reading to stays bare.
  function addFurigana(el) {
    var journal = window.RaumeStudy.journal;
    if (!journal || !journal.segments) return;
    var walker = el.ownerDocument.createTreeWalker(el, 4), texts = [], t;
    while ((t = walker.nextNode())) if (KANJI.test(t.nodeValue) && !t.parentElement.closest("code, pre")) texts.push(t);
    texts.forEach(function (node) {
      var segs = journal.segments(node.nodeValue);
      if (!segs.some(function (s) { return s.kanji && s.reading; })) return;
      var frag = el.ownerDocument.createDocumentFragment();
      segs.forEach(function (s) {
        if (s.kanji && s.reading) {
          var ruby = el.ownerDocument.createElement("ruby");
          ruby.appendChild(el.ownerDocument.createTextNode(s.kanji));
          var rt = el.ownerDocument.createElement("rt");
          rt.textContent = s.reading;
          ruby.appendChild(rt);
          frag.appendChild(ruby);
        } else frag.appendChild(el.ownerDocument.createTextNode(s.kanji || s.text || s.p || ""));
      });
      node.replaceWith(frag);
    });
  }
  // The note's blocks, drawn into `into` for reading.
  function showWritten(html, into, opts) {
    opts = opts || {};
    var box = clean(html);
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
    addFurigana(body);
    body.querySelectorAll("a[href]").forEach(function (a) { a.setAttribute("target", "_blank"); a.setAttribute("rel", "noopener noreferrer"); });
    // One speaker per block with Japanese in it, at its end.
    body.querySelectorAll("p, h1, h2, h3, li, blockquote > p, .rw-tg-h").forEach(function (b) {
      if (b.closest("pre") || b.querySelector("p, li") || !JAPANESE.test(b.textContent)) return;
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "jp-speak-btn rw-say";
      btn.setAttribute("aria-label", "Play audio");
      btn.innerHTML = SPEAKER_ICON;
      b.appendChild(btn);
    });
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
      if ((el = t.closest(".rw-say"))) { say(el.parentElement); return; }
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
  // furigana, speakers and the editor's helpers left behind.
  function serialize(root) {
    var c = root.cloneNode(true);
    c.querySelectorAll("rt").forEach(function (n) { n.remove(); });
    c.querySelectorAll("ruby").forEach(function (n) { n.replaceWith(document.createTextNode(n.textContent)); });
    c.querySelectorAll(".rw-say, .rw-empty").forEach(function (n) { n.remove(); });
    c.querySelectorAll(".rw-img-open").forEach(function (b) { b.replaceWith.apply(b, Array.prototype.slice.call(b.childNodes)); });
    c.querySelectorAll(".rw-open, .rw-img-on").forEach(function (n) { n.classList.remove("rw-open", "rw-img-on"); });
    c.querySelectorAll(".rw-pic-tools").forEach(function (n) { n.remove(); });
    cleanTree(c);
    c.normalize();
    return c.innerHTML;
  }
  function say(block) {
    var c = block.cloneNode(true);
    c.querySelectorAll("ruby").forEach(function (r) {
      var rt = r.querySelector("rt");
      r.replaceWith(document.createTextNode(rt ? rt.textContent : r.textContent));
    });
    c.querySelectorAll(".rw-say").forEach(function (n) { n.remove(); });
    var text = Array.prototype.filter.call(c.textContent, function (ch) { return JAPANESE.test(ch) || /[、。！？ー〜]/.test(ch); }).join("");
    if (text && shared.speech) shared.speech.speak(text);
  }
  function viewImage(img) {
    var host = document.createElement("div");
    host.className = "rw-viewer";
    host.setAttribute("role", "dialog");
    host.setAttribute("aria-modal", "true");
    host.setAttribute("aria-label", "Picture");
    host.innerHTML = '<button type="button" class="fc-titlebar-btn rw-viewer-done">Done</button>';
    var big = document.createElement("img");
    big.src = img.src;
    big.alt = "";
    host.appendChild(big);
    document.body.appendChild(host);
    function close() { document.removeEventListener("keydown", onKey); host.remove(); }
    function onKey(e) { if (e.key === "Escape") close(); }
    document.addEventListener("keydown", onKey);
    host.addEventListener("click", function (e) { if (e.target === host || e.target.closest(".rw-viewer-done")) close(); });
    host.querySelector(".rw-viewer-done").focus({ preventScroll: true });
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
    var h = o.html ? clean(o.html) : null;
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
      host: host, root: root, opts: o, range: null, timer: null, dirty: false,
      title: root.querySelector(".rw-title"), body: root.querySelector(".rw-edit"),
      bar: root.querySelector(".rw-bar"), panel: root.querySelector(".rw-panel"), panelKind: null
    };
    // WebKit without plaintext-only support falls back to a plain field.
    if (ed.title.contentEditable !== "plaintext-only") ed.title.contentEditable = "true";
    ed.title.textContent = o.title || "";
    if (h && h.firstChild) ed.body.appendChild(document.importNode(fragOf(h), true));
    else ed.body.innerHTML = "<p><br></p>";
    cmd("styleWithCSS", false);
    cmd("defaultParagraphSeparator", "p");
    wireEditor();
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
  function changed() {
    if (!ed) return;
    ed.dirty = true;
    clearTimeout(ed.timer);
    ed.timer = setTimeout(flush, 1500);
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
    var now = current();
    return Promise.resolve(ed.opts.onSave(now.title, now.html)).catch(function () { /* onSave says so itself */ });
  }
  function close(save) {
    if (!ed) return Promise.resolve();
    var was = ed, p = save ? flush() : Promise.resolve();
    clearTimeout(was.timer);
    document.removeEventListener("selectionchange", onSelection);
    if (window.visualViewport) { window.visualViewport.removeEventListener("resize", placeBar); window.visualViewport.removeEventListener("scroll", placeBar); }
    if (barSheet) barSheet.replaceSync("");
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
  var barSheet = null;
  function placeBar() {
    if (!ed) return;
    var vv = window.visualViewport;
    if (!vv) return;
    if (!barSheet && "adoptedStyleSheets" in document && typeof CSSStyleSheet === "function") {
      try { barSheet = new CSSStyleSheet(); document.adoptedStyleSheets = document.adoptedStyleSheets.concat([barSheet]); } catch (e) { barSheet = false; }
    }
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
      changed();
    });
    ed.body.addEventListener("keydown", onKey);
    ed.body.addEventListener("paste", onPaste);
    ed.body.addEventListener("drop", function (e) { e.preventDefault(); });
    // A to-do's tick: the box drawn in its left edge. A picture: its
    // corners (rounded or square) and Delete, over its top corner.
    ed.body.addEventListener("click", function (e) {
      var t = e.target, btn = t.closest && t.closest(".rw-pic-tools button");
      if (btn) { e.preventDefault(); picAction(btn); return; }
      var fig = t.closest && t.closest("figure.rw-img");
      picTools(fig);
      var li = t.closest && t.closest(".rw-todo > li");
      if (li && e.offsetX < 30) { li.classList.toggle("rw-done"); changed(); }
    });
    ed.body.addEventListener("mousedown", function (e) { if (e.target.closest && e.target.closest(".rw-pic-tools")) e.preventDefault(); });
    // Tapping the bar must leave the caret (and the keyboard) where it was.
    ed.bar.addEventListener("mousedown", function (e) { if (!e.target.closest("input")) e.preventDefault(); });
    ed.bar.addEventListener("click", onBar);
  }

  function onKey(e) {
    if (e.isComposing || e.keyCode === 229) return;
    if (slash && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      moveSlash(e.key === "ArrowDown" ? 1 : -1);
      return;
    }
    if (slash && e.key === "Enter") { e.preventDefault(); pickSlash(); return; }
    if (slash && e.key === "Escape") { e.preventDefault(); hidePanel(); return; }
    var mod = e.metaKey || e.ctrlKey;
    if (mod && !e.altKey) {
      var k = e.key.toLowerCase();
      if (k === "b" || k === "i" || k === "u") { e.preventDefault(); inline({ b: "bold", i: "italic", u: "underline" }[k]); return; }
      if (k === "z") { e.preventDefault(); cmd(e.shiftKey ? "redo" : "undo"); changed(); return; }
      if (k === "k") { e.preventDefault(); inline("link"); return; }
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
    if (e.key === "Backspace") {
      // Backspace at the start of a heading, quote or code turns it back into text.
      var r = liveRange(), bl = r && blockAt(r.startContainer);
      if (r && r.collapsed && bl && /^(h1|h2|h3|pre|blockquote)$/.test(bl.localName) && atStart(r, bl)) {
        e.preventDefault();
        setBlock("p");
      }
    }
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

  // A picture pasted goes in as a picture; anything else as plain text, so
  // a page copied from Safari doesn't bring its fonts and colours along.
  function onPaste(e) {
    var dt = e.clipboardData;
    if (!dt) return;
    var files = Array.prototype.filter.call(dt.files || [], function (f) { return /^image\//.test(f.type); });
    e.preventDefault();
    if (files.length) { addPictures(files); return; }
    var text = dt.getData("text/plain") || "";
    if (text) cmd("insertText", text);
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
      else if (k === "undo" || k === "redo") { cmd(k); changed(); }
      else if (k === "kbd") { ed.body.blur(); ed.title.blur(); }
      return;
    }
    if (b.dataset.block) { var bk = b.dataset.block; dropSlash(); hidePanel(); restore(); if (bk === "photo") pickPictures(); else setBlock(bk); return; }
    if (b.dataset.inline) { restore(); inline(b.dataset.inline); markBar(); return; }
    if (b.dataset.hl != null) { restore(); colour("mark", b.dataset.hl); return; }
    if (b.dataset.fg != null) { restore(); colour("span", b.dataset.fg); }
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
      HUES.map(function (h) { return '<button type="button" class="rw-sw" data-hl="' + h + '" data-c="' + h + '" aria-label="' + HUE_NAMES[h] + ' highlight"></button>'; }).join("") + "</div>" +
      '<div class="rw-swatches" role="group" aria-label="Text colour"><span class="rw-sw-label">Text</span>' +
      '<button type="button" class="rw-sw rw-sw-none rw-sw-text" data-fg="" aria-label="Default text colour">A</button>' +
      HUES.map(function (h) { return '<button type="button" class="rw-sw rw-sw-text" data-fg="' + h + '" data-c="' + h + '" aria-label="' + HUE_NAMES[h] + ' text">A</button>'; }).join("") + "</div>" +
      "</div>";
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
    var typed = pre.toString(), key = null, cut = typed.length;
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
    if (!m || closestIn("pre, code")) { if (slash) hidePanel(); return; }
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
    var bl = blockAt(r.startContainer);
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
    } else if (key === "callout") {
      wrapBlock(bl, '<div class="rw-co"><p>💡&nbsp;' + (bl && bl.localName === "p" ? bl.innerHTML.replace(/^<br>$/, "") : "") + "</p></div>", true);
    } else if (key === "toggle") {
      wrapBlock(bl, '<div class="rw-tg rw-open"><p class="rw-tg-h">' + (bl && bl.localName === "p" && bl.textContent ? bl.innerHTML : "<br>") + '</p><div class="rw-tg-b"><p><br></p></div></div>', true);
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
    close: close,
    isOpen: function () { return !!ed; },
    isWritten: isWritten,
    showWritten: showWritten,
    fileHtml: fileHtml,
    __testHooks: { clean: function (html) { return clean(html).innerHTML; }, serialize: serialize, shrink: shrink, BLOCKS: BLOCKS }
  };
})();
