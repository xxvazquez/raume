"""Building blocks for lesson notes that raume draws as its own screens.

A lesson file imports this kit, builds its sections from these components
and calls render(). The result is one HTML file to add on the Notes screen
(Notes › Add): plain markup in rn-* classes with no styles or scripts of its
own -- raume supplies the look (css/site.css, .rn), dark mode, the study
controls (Quiz, English / Furigana), tap-for-romaji, tap-to-reveal and
the speakers (js/notes.js). Opened anywhere else it is readable, unstyled.

Every note has the same shape, so lessons read alike side by side:

- Sections come in one fixed order, each kind in its own colour and named
  in its header: Grammar, Conversation, Vocabulary, Practice, Watch out,
  Reference (OUTLINE). section() takes the kind; render() puts the sections
  in that order and numbers them.
- Japanese is written the way raume's own words are: furigana as
  漢字(かんじ) right after the kanji, particles in square brackets --
  わたし[は] がくせいです -- drawn bold blue, as everywhere in raume.
  r() and p() do the same inside an f-string.
- render() checks the Japanese before it writes anything: every kanji in a
  Japanese line has furigana, and every romaji line spells its Japanese
  (particles as wa / e / o, long vowels as ō or ou). It stops with a list of
  what to fix. stack(..., check=False) skips one line on purpose.
- A class note -- render(..., source="class") -- has no word
  lists: the lesson's words go in words(), and render() writes them to a
  .csv beside the note for that class's vocabulary table (Customize ›
  Import a list). See words().

Notes are Japanese and English only -- never Polish: class material that
arrives with Polish glosses or translations keeps just the English.

House rules. Every note follows these, so notes read the same and stay
easy to review. render() stops on the ones marked (checked):

1. One note per lesson, named by its date, built with this kit only --
   no hand-written HTML, styles or one-off layouts. Missing a layout?
   Add one shared component here.
2. Sections only in OUTLINE order. Drills that practise one pattern sit
   under that pattern's Grammar section. Standalone exercises (a test,
   translations, a reading) go in Practice, and mistakes worth
   remembering go in Watch out.
3. A note teaches patterns, rules and exercises. Words go to the class
   table through words() (checked), not into the note. That includes
   time, numbers and counters, which are vocabulary.
4. Say each thing once. A word is listed once (checked). A rule is
   stated where it's taught, and its wrong-vs-right example lives in
   Watch out, not in both places. Drop any list that repeats another
   list, any tip that only restates the rows above it, and any example
   whose meaning doesn't match the rule it sits under. Across notes,
   repeating a rule is fine: class notes are for revision.
5. No arrows (→ ⇒ ->) anywhere in a note (checked). Before/after and
   pairs are two columns, laid out as iOS would: lst(..., head=["Polite",
   "Casual"]), each row one pair. Short pairs stay two columns on a phone
   too (PAIR_CHARS): space a long phrase as a textbook does so it fits.
6. Visual first: a leading picture on rows where one helps the eye
   (greetings, Q&A drills, objects) -- raume's own drawings (PICS), never
   an emoji (checked); a short label where a time or kind matters,
   coloured highlights (hl) on the part that changes. Missing a picture?
   Draw it into PICS in the same style.
7. A tip is a short rule plus examples, one per line, never Japanese run
   into the sentence. No empty tips: a tip with nothing to add is cut.
8. Japanese: furigana on every kanji (checked), raume's N5 kanji only,
   other words in kana (checked), particles marked, words spaced as a
   textbook spaces them, the same spelling everywhere in the note (one
   word in kana throughout, not kana in one line and kanji in the next).
9. Romaji: Hepburn, spelling the Japanese (checked). A sentence (its
   Japanese ends in 。) starts with a capital and ends with a full stop
   or question mark (checked); a word or phrase is lower case. Names
   are capitalised.
10. English translates what the Japanese says, no more. A word's
    meanings are separated by commas, never " / " or ";" (checked);
    a verb reads "to ...".
11. Accurate: decide Japanese as a native teacher would. Fix a line
    that isn't natural Japanese rather than copying it, and say so
    when handing the note over.
12. Before replacing a note in the app, carry any edits made there in
    the app back into the lesson file first.

Lesson files hold the reader's own notes, so they never go in the repo:
keep them in private-notes/ (gitignored) or anywhere outside it.

    python3 private-notes/2026-11-24.py
"""
import datetime
import html
import html.parser
import pathlib
import re
import unicodedata

# Section colours: raume's tile hues. ("pink" maps to clay -- raume has no pink.)
HUES = {"blue", "green", "orange", "purple", "teal", "indigo", "amber", "clay", "slate"}
ALIASES = {"pink": "clay"}

# The order every note's sections come in, each kind's name and colour.
OUTLINE = [
    ("grammar", "Grammar", "blue"),
    ("conversation", "Conversation", "teal"),
    ("vocabulary", "Vocabulary", "green"),
    ("practice", "Practice", "orange"),
    ("watch", "Watch out", "clay"),
    ("reference", "Reference", "slate"),
]
KINDS = {k: (name, hue) for k, name, hue in OUTLINE}

KANJI = "\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff々〆ヶ"
_KANJI_RE = re.compile(f"[{KANJI}]")
_FURIGANA_RE = re.compile(f"([{KANJI}]+)[(（]([぀-ゟ゠-ヿー]+)[)）]")
_PARTICLE_RE = re.compile(r"\[([ぁ-ゖ]{1,3})\]")


def r(kanji, kana):
    """Kanji with furigana."""
    return f"<ruby>{kanji}<rt>{kana}</rt></ruby>"


def p(kana):
    """A particle: bold blue, read as a particle (は = wa)."""
    return f'<span class="particle">{kana}</span>'


def jp_markup(s):
    """漢字(かんじ) -> furigana, [は] -> a particle."""
    s = _FURIGANA_RE.sub(lambda m: r(m.group(1), m.group(2)), s)
    return _PARTICLE_RE.sub(lambda m: p(m.group(1)), s)


def az_key(romaji):
    return unicodedata.normalize("NFD", romaji).encode("ascii", "ignore").decode().lower()


def hl(t):
    """Highlights the part that matters, in the section's colour."""
    return f'<b class="rn-hl">{t}</b>'


def ok(t):
    return f'<span class="rn-ok">{t} ✓</span>'


def wrong(t):
    return f'<span class="rn-x">{t} ✗</span>'


_ENTITY_RE = re.compile(r"&(?!#?\w+;)")
_LT_RE = re.compile(r"<(?![A-Za-z/!])")


def _text(s):
    """Lets a stray & or < in plain text through without breaking the page."""
    s = str(s)
    return _LT_RE.sub("&lt;", _ENTITY_RE.sub("&amp;", s))


# ── checking the Japanese ───────────────────────────────────
_ROMA = dict(zip(
    "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわゐゑをん"
    "がぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽぁぃぅぇぉゔ",
    "a i u e o ka ki ku ke ko sa shi su se so ta chi tsu te to na ni nu ne no ha hi fu he ho "
    "ma mi mu me mo ya yu yo ra ri ru re ro wa i e o n "
    "ga gi gu ge go za ji zu ze zo da ji zu de do ba bi bu be bo pa pi pu pe po a i u e o vu".split()))
_PAIRS = {
    "うぃ": "wi", "うぇ": "we", "うぉ": "wo", "ゔぁ": "va", "ゔぃ": "vi", "ゔぇ": "ve", "ゔぉ": "vo",
    "しぇ": "she", "じぇ": "je", "ちぇ": "che", "てぃ": "ti", "でぃ": "di", "とぅ": "tu", "どぅ": "du",
    "ふぁ": "fa", "ふぃ": "fi", "ふぇ": "fe", "ふぉ": "fo", "つぁ": "tsa",
}
for _k, _stem in zip("きぎしじちぢにひびぴみり", "ky gy sh j ch j ny hy by py my ry".split()):
    for _small, _v in zip("ゃゅょ", "auo"):
        _PAIRS[_k + _small] = _stem + _v
_PARTICLE_SAYS = {"は": "wa", "へ": "e", "を": "o"}


def kana_romaji(s):
    """Hepburn romaji for kana. \x01 marks a particle は / へ / を."""
    s = unicodedata.normalize("NFKC", s)
    s = "".join(chr(ord(c) - 0x60) if "ァ" <= c <= "ヶ" else c for c in s)
    out, i, double = [], 0, False
    while i < len(s):
        c = s[i]
        if c == "\x01" and i + 1 < len(s):
            syl = _PARTICLE_SAYS.get(s[i + 1], _ROMA.get(s[i + 1], ""))
            i += 2
        elif s[i:i + 2] in _PAIRS:
            syl, i = _PAIRS[s[i:i + 2]], i + 2
        elif c in _ROMA:
            syl, i = _ROMA[c], i + 1
        elif c == "っ":
            double, i = True, i + 1
            continue
        elif c == "ー":
            prev = "".join(out)
            syl, i = (prev[-1] if prev and prev[-1] in "aeiou" else ""), i + 1
        elif c.isascii() and c.isalnum():
            syl, i = c.lower(), i + 1
        else:
            i += 1
            continue
        if double and syl:
            syl = ("t" if syl.startswith("ch") else syl[0]) + syl
        double = False
        out.append(syl)
    return "".join(out)


def _same_spelling(a):
    """Folds the ways one word can be spelt: ō / oo / ou, shimbun / shinbun."""
    a = unicodedata.normalize("NFKD", a.lower())
    out = []
    for ch in a:
        if ch in "\u0304\u0302" and out:
            out.append(out[-1])
        elif not unicodedata.combining(ch):
            out.append(ch)
    a = re.sub(r"[^a-z0-9]", "", "".join(out))
    a = a.replace("tch", "cch").replace("ou", "o")
    a = re.sub(r"m(?=[bmp])", "n", a)
    return re.sub(r"([aeiou])\1+", r"\1", a)


class _Reading(html.parser.HTMLParser):
    """A Japanese line's reading (furigana for kanji, particles marked) and
    any kanji left without furigana."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out, self.bare, self.stack = [], [], []
        self.base, self.rt = [], []

    def _in(self, what):
        return any(what in f for f in self.stack)

    def handle_starttag(self, tag, attrs):
        cls = dict(attrs).get("class") or ""
        flags = {tag}
        if tag == "span" and "particle" in cls.split():
            flags.add("particle")
        if tag == "ruby":
            self.base, self.rt = [], []
        self.stack.append(flags)

    def handle_endtag(self, tag):
        while self.stack:
            flags = self.stack.pop()
            if tag in flags:
                break
        if tag == "ruby":
            self.out.append("".join(self.rt) or "".join(self.base))

    def handle_data(self, data):
        if self._in("rp"):
            return
        if self._in("rt"):
            self.rt.append(data)
        elif self._in("ruby"):
            self.base.append(data)
        else:
            self.bare.extend(_KANJI_RE.findall(data))
            if self._in("particle"):
                data = "".join("\x01" + c for c in data)
            self.out.append(data)


_problems = []

# raume's 102 N5 kanji (the N5 Kanji tables in data/vocabulary.js): a lesson
# note uses only these; a word with any other kanji is written in kana, as a
# beginner textbook does (じてんしゃ, まち, しずか).
_N5 = set(re.findall(r'"type":"kanji","jp":\[\{"kanji":"(.)"',
                     (pathlib.Path(__file__).resolve().parents[1] / "data" / "vocabulary.js").read_text(encoding="utf-8")))


def _check(jp, ro):
    rd = _Reading()
    rd.feed(jp)
    rd.close()
    plain = re.sub(r"<[^>]+>", "", jp)
    if rd.bare:
        _problems.append(f"no furigana on {''.join(dict.fromkeys(rd.bare))}: {plain}")
    beyond = [c for c in dict.fromkeys(_KANJI_RE.findall(re.sub(r"<rt>.*?</rt>", "", jp))) if _N5 and c not in _N5]
    if beyond:
        _problems.append(f"{''.join(beyond)} isn't one of raume's N5 kanji -- write the word in kana: {plain}")
    ro_plain = html.unescape(re.sub(r"<[^>]+>", "", ro or "")).strip()
    if ro_plain and plain.strip().endswith("。"):
        if ro_plain[0].isalpha() and not ro_plain[0].isupper() or not ro_plain.endswith((".", "?", "!")):
            _problems.append(f"a sentence's romaji starts with a capital and ends with a full stop: {plain} -> {ro_plain!r}")
    if ro and not rd.bare:
        said = kana_romaji("".join(rd.out))
        if _same_spelling(said) != _same_spelling(html.unescape(re.sub(r"<[^>]+>", "", ro))):
            _problems.append(f"romaji doesn't match: {plain} -> {ro!r} (the Japanese says {said!r})")


# ── components ──────────────────────────────────────────────
def stack(jp, ro, en, tag=None, ans=False, check=True):
    """Japanese / romaji / English. ans=True marks it as something Quiz covers;
    check=False leaves this line out of render()'s Japanese check."""
    if not str(jp).strip():
        _problems.append(f"a line with no Japanese ({en!r}) -- use blank() for a cell that has none")
    jp = jp_markup(jp)
    if check:
        _check(jp, ro)
    # tag: what the line is for ("leaving home") -- grey on the English line,
    # never a header over the Japanese (it would sit lower than its partner).
    note = ("· " if en else "") + _text(tag) if tag else ""
    en = _text(en) + (" " if en and tag else "") + (f'<span class="rn-note">{note}</span>' if tag else "")
    cls = "rn-st rn-ans" if ans else "rn-st"
    return (f'<div class="{cls}"><div class="rn-jp" lang="ja">{jp}</div>'
            f'<div class="rn-ro">{_text(ro)}</div><div class="rn-en">{en}</div></div>')


# A pair of Japanese words fits two columns even on a phone; a sentence
# doesn't. A two-column list whose Japanese is all short -- at most 8
# characters between spaces -- is marked rn-pairs and stays side by side
# there (the Japanese wraps at its spaces). Space a longer phrase as a
# textbook does (ありがとう ございます) to keep its list in pairs.
PAIR_CHARS = 8


def _short_pairs(rows):
    for _, cells in rows:
        if len(cells) != 2:
            return False
        for c in cells:
            for jp in re.findall(r'<div class="rn-jp"[^>]*>(.*?)</div>', c):
                plain = html.unescape(re.sub(r"<[^>]+>", "", re.sub(r"<rt>.*?</rt>", "", jp)))
                if any(len(w) > PAIR_CHARS for w in re.split(r"\s+", plain.replace(" ✗", "").replace(" ✓", ""))):
                    return False
    return True


def lst(rows, cols="qa", head=None, lead="em"):
    """rows: [(lead, [cell, ...])]. cols 'qa' = question + answer, 'one' = one column.
    lead: 'em' (a picture: a PICS name, or a short glyph -- a particle,
    a kana), 'num' (a numbered dot) or 'lbl' (a short label). Prefer 'em':
    its 30px column is the one raume leads tips in too, so a section's
    text starts on one edge; 'lbl' sets a wider one, only for a
    word that is the point and has no picture."""
    h = ""
    if head:
        h = '<div class="rn-r rn-hdr"><div></div>' + "".join(f"<div>{x}</div>" for x in head) + "</div>"
    out = []
    for l, cells in rows:
        cells = list(cells)
        if cols == "one" and len(cells) != 1:
            _problems.append(f"a one-column list row holds one line -- give {l!r}'s second line a row of its own")
        # Quiz covers the Japanese I should produce: the answer column, or
        # every cell of a one-column list.
        if cols == "qa" and lead != "lbl":
            cells[-1] = cells[-1].replace('class="rn-st"', 'class="rn-st rn-ans"', 1)
        elif cols == "one":
            cells = [c.replace('class="rn-st"', 'class="rn-st rn-ans"', 1) for c in cells]
        kind = "pic" if lead == "em" and l in PICS else lead
        if kind == "em" and len(re.sub(r"<[^>]+>|\s", "", l)) > 1:
            kind = "em rn-em-long"
        out.append(f'<div class="rn-r"><div class="rn-lead rn-{kind}">{pic(l) if kind == "pic" else l}</div>' + "".join(cells) + "</div>")
    extra = " rn-labelled" if lead == "lbl" else ""
    if cols == "qa" and _short_pairs(rows):
        extra += " rn-pairs"
    return f'<div class="rn-list rn-{cols}{extra}">{h}{"".join(out)}</div>'


# Each word is listed once per note: a class note is for reviewing at a
# glance, so a word list that repeats another one (the same adjectives again
# as opposite pairs) is noise. render() stops on a repeat.
_listed = {}


def _note_listed(jp, where):
    for word in re.split(r"\s*[↔⇔→/／・]\s*", _text(re.sub(r"<[^>]+>", "", jp_markup(jp)))):
        word = re.sub(r"[（(][^)）]*[)）]|\s", "", word)
        if not word:
            continue
        if word in _listed and _listed[word] != where:
            _problems.append(f"{word} is listed twice (in “{_listed[word]}” and “{where}”) -- list each word once")
        _listed.setdefault(word, where)


def tiles(items, n=4, az=False):
    """items: [(icon or '', jp, romaji, english)]: a word list, drawn as one
    card with a row per word. n (2, 3 or 4) is no longer used for layout and
    is only checked. az=True sorts by romaji."""
    if n not in (2, 3, 4):
        raise ValueError(f"tiles: n is 2, 3 or 4, not {n!r}")
    if az:
        items = sorted(items, key=lambda it: az_key(it[2]))
    where = re.sub(r"<[^>]+>", "", items[0][1]) if items else ""
    _tiles_used.append(where)
    for it in items:
        _note_listed(it[1], f"the list starting {where}")
    out = []
    for it in items:
        icon = f'<div class="rn-ic" aria-hidden="true">{it[0]}</div>' if it[0] else ""
        out.append(f'<div class="rn-tile">{icon}{stack(*it[1:], ans=True)}</div>')
    return f'<div class="rn-tiles rn-c{n}">' + "".join(out) + "</div>"


# A class note (Class) holds the lesson -- patterns, rules, practice
# -- and no word lists: its words go to that class's vocabulary table.
# words() takes them without drawing anything, and render(source=...) writes
# them to <date>.<source>.csv in raume's Import a list format
# (japanese(furigana),romaji,english), to import into the reader's own table
# for that class. A class table gets every word of the lesson, even ones
# raume's own tables already have -- it is the list of what that class
# taught. A word already sent by an earlier note of the same class is left
# out.
SOURCES = ("class",)
_words = []
_tiles_used = []


def words(items):
    """items: [(jp, romaji, english)] -- the lesson's vocabulary, one word
    each, Japanese written as in a word list (漢字(かんじ), no particles).
    Nothing shows in the note."""
    for jp, ro, en in items:
        _check(jp_markup(jp), ro)
        _note_listed(jp, "the lesson's words")
        if re.search(r"\s|\[|[,，]", jp) or re.search(f"(?<![{KANJI}])[(（]", jp):
            _problems.append(f"{jp}: a word for its table is one word -- no spaces, particles or (な)")
        if re.search(r" / |;", en):
            _problems.append(f"{jp}: separate meanings with commas, not “ / ” or “;”: {en!r}")
        _words.append((jp.replace("（", "(").replace("）", ")"), ro.lower(), en.replace(" · ", ", ")))


def _write_words(out_html, date, source):
    out_dir = pathlib.Path(out_html).parent
    sent = set()
    for f in out_dir.glob(f"*.{source}.csv"):
        if f.name.split(".")[0] < date:
            sent.update(line.split(",")[0] for line in f.read_text(encoding="utf-8").splitlines()[1:])
    rows = []
    for jp, ro, en in _words:
        if jp in sent:
            continue
        rows.append(f"{jp},{ro},{en}")
    out = out_dir / f"{pathlib.Path(out_html).stem}.{source}.csv"
    out.write_text("japanese,romaji,english\n" + "".join(x + "\n" for x in rows), encoding="utf-8")
    print(f"{len(rows)} of {len(_words)} words -> {out.name}")


def tip(mark, text, ex=None, check=True):
    """A tip: `mark` leads it -- "+" (a tip), "!" (watch out), a number,
    the kana or letter it's about, or a PICS name; `text` is the rule, short; `ex` its examples, one per line --
    (jp, romaji, english) tuples (checked like any Japanese line; romaji or
    english may be "") or ready markup such as ok() / wrong(). Keep the
    Japanese out of `text` and in `ex`, so a tip reads rule first, then a
    line per example, never one run-on sentence. check=False leaves the
    examples out of render()'s Japanese check (digits: 7じ = shichiji)."""
    lines = ""
    for e in ex or []:
        if isinstance(e, str):
            lines += f'<div class="rn-ex">{e}</div>'
            continue
        jp, ro, en = e
        jp = jp_markup(jp)
        # "ひと → ひとたち" / "hito → hitotachi": each side checked on its own.
        jps, ros = jp.split("→"), ro.split("→") if ro else []
        for i, part in enumerate(jps if check else []):
            _check(part.strip(), ros[i].strip() if len(ros) == len(jps) else "")
        lines += (f'<div class="rn-ex"><span class="rn-ex-jp" lang="ja">{jp}</span>'
                  + (f'<span class="rn-ex-ro">{_text(ro)}</span>' if ro else "")
                  + (f'<span class="rn-ex-en">{_text(en)}</span>' if en else "") + "</div>")
    mark = pic(mark) if mark in PICS else mark
    return f'<div class="rn-tip"><span class="rn-dot" aria-hidden="true">{mark}</span><div>{text}{lines}</div></div>'


def tips(*items):
    return '<div class="rn-tips">' + "".join(items) + "</div>"


def two(*blocks, flush=False):
    """Two blocks side by side (stacked on a phone)."""
    return f'<div class="rn-two{" rn-flush" if flush else ""}">' + "".join(blocks) + "</div>"


def formula(lines):
    """lines: (label, jp, romaji, english). The older (label, jp, "romaji ·
    english") still works -- raume splits it onto two lines."""
    rows = ""
    for line in lines:
        lab, jp, ro = line[:3]
        en = line[3] if len(line) > 3 else ""
        rows += (f'<div class="rn-fl"><span class="rn-lab">{lab}</span><div><div class="rn-fj" lang="ja">{jp_markup(jp)}</div>'
                 f'<div class="rn-fr">{_text(ro)}</div>' + (f'<div class="rn-fe">{_text(en)}</div>' if en else "") + "</div></div>")
    return f'<div class="rn-formula">{rows}</div>'


def kinds(*cards):
    """Side-by-side explainer cards: (title, subtitle, jp, romaji, english)."""
    return two(*(
        f'<div class="rn-card rn-pad"><div class="rn-kind">{t}</div><div class="rn-kind-sub">{sub}</div>{stack(jp, ro, en)}</div>'
        for t, sub, jp, ro, en in cards
    ))


def slot(t):
    return f'<span class="rn-slot">{t}</span>'


def blank(text):
    """A list cell with no Japanese -- a short grey note such as "no では
    form" -- so a list never holds an empty Japanese line."""
    return f'<div class="rn-st rn-st-none"><div class="rn-en">{_text(text)}</div></div>'


def cols2(block):
    """A long one-column list in two columns on a wide screen."""
    return f'<div class="rn-cols2">{block}</div>'


def h3(t):
    return f'<h3 class="rn-h3">{t}</h3>'


def section(kind, title, sub, body):
    """One section of the note. kind is where it goes in the note and its
    colour (OUTLINE): grammar, conversation, vocabulary, practice, watch or
    reference. render() orders and numbers them."""
    if kind not in KINDS:
        raise ValueError(f"unknown section kind {kind!r} -- one of: {', '.join(KINDS)}")
    return (kind, title, sub, body)


def _section_html(n, kind, title, sub, body):
    name, color = KINDS[kind]
    sub = f"{name} · {sub}" if sub else name
    return (f'<section class="rn-sec" data-tile="{color}"><h2 class="rn-sec-head">'
            f'<span class="rn-sec-num" aria-hidden="true">{n}</span><span>{title}</span>'
            f'<span class="rn-sub">{sub}</span></h2>{body}</section>')


# ── position pictograms ─────────────────────────────────────
def _cube(x=24, y=16, s=22, d=7):
    return (f'<path class="pk" d="M{x} {y} L{x+d} {y-d} L{x+s+d} {y-d} L{x+s+d} {y+s-d} L{x+s} {y+s} Z"/>'
            f'<rect class="pk" x="{x}" y="{y}" width="{s}" height="{s}"/>'
            f'<path class="pk-line" d="M{x+s} {y} L{x+s+d} {y-d}"/>')


def _dot(cx, cy, rr=4.2):
    return f'<circle class="pk-dot" cx="{cx}" cy="{cy}" r="{rr}"/>'


def _sq(x, y, s=18, on=False):
    return f'<rect class="{"pk-on" if on else "pk"}" x="{x}" y="{y}" width="{s}" height="{s}" rx="1.5"/>'


def _svg(inner):
    return f'<svg viewBox="0 0 80 50" width="80" height="50" aria-hidden="true">{inner}</svg>'


PICT = {
    "ue": _svg(_cube(28, 22) + _dot(42, 9)),
    "shita": _svg(_cube(28, 14) + _dot(39, 45)),
    "naka": _svg(_cube(28, 18) + _dot(39, 29)),
    "soto": _svg('<rect class="pk-dash" x="18" y="12" width="34" height="30" rx="2"/>' + _dot(64, 27)),
    "mae": _svg(_cube(30, 16) + _dot(32, 38, 6)),
    "ushiro": _svg(_dot(55, 12, 6) + _cube(28, 20)),
    "migi": _svg(_cube(22, 18) + _dot(66, 29)),
    "hidari": _svg(_cube(38, 18) + _dot(14, 29)),
    "tonari": _svg(_sq(16, 16) + _sq(44, 16, on=True)),
    "yoko": _svg(_sq(22, 16) + _dot(50, 25)),
    "aida": _svg(_sq(8, 16) + _sq(54, 16) + _dot(40, 25)),
    "chikaku": _svg('<circle class="pk-halo" cx="40" cy="25" r="21"/>' + _sq(31, 16) + _dot(56, 16)),
}


# ── pictures ───────────────────────────────────────────────
# A list row leads with one of raume's own drawings, never an emoji: the
# Pictures game's style (data/pictures.js) -- flat soft fills on a 100-unit
# square, a hairline only on white shapes, a faint ground shadow; raume
# puts them on the same pale ground square. lst() draws any lead named
# here; render() stops on an emoji.
_S = '<ellipse cx="50" cy="86" rx="28" ry="4" opacity=".08"/>'
_W = ' fill="#fff" stroke="#e3dccf" stroke-width="1.5"'
_SKIN, _SKIN2, _HAIR = "#f2c9a5", "#e6b48e", "#5a4034"
PICS = {
    "ball": _S + f'<circle cx="50" cy="54" r="28"{_W}/>'
            '<path d="M50 45l8.6 6.2-3.3 10.1H44.7l-3.3-10.1Z" fill="#3a3d42"/>'
            '<path d="M50 45V33M58.6 51.2l11-3.6M55.3 61.3l6.8 9.4M44.7 61.3l-6.8 9.4M41.4 51.2l-11-3.6" stroke="#3a3d42" stroke-width="1.6"/>'
            '<path d="M45 28.5c3-1 7-1 10 0l-1.5 5h-7ZM72.5 43c1.5 3 2.5 7 2.3 10.5l-5.3-1.3-1.2-6.5ZM63 76c-3 2-6.5 3.5-10 4l.8-5 5.6-2.4ZM37 76c3 2 6.5 3.5 10 4l-.8-5-5.6-2.4ZM27.5 43c-1.5 3-2.5 7-2.3 10.5l5.3-1.3 1.2-6.5Z" fill="#3a3d42"/>',
    "books": _S + '<rect x="22" y="38" width="13" height="46" rx="2" fill="#7093be"/><rect x="36" y="30" width="11" height="54" rx="2" fill="#d0584e"/>'
             '<rect x="48" y="42" width="13" height="42" rx="2" fill="#7aa860"/>'
             '<rect x="63" y="36" width="12" height="47" rx="2" fill="#e3b53a" transform="rotate(14 69 83)"/>'
             '<path d="M22 46h13M22 76h13M36 38h11M36 76h11M48 50h13M48 76h13" stroke="#fff" stroke-opacity=".5" stroke-width="2"/>',
    "plate": _S + f'<circle cx="50" cy="56" r="22"{_W}/><circle cx="50" cy="56" r="14" fill="none" stroke="#e3dccf" stroke-width="1.5"/>'
             '<path d="M14 30v12M18 30v12M22 30v12M14 42c0 4 8 4 8 0" stroke="#a39d92" stroke-width="2" fill="none" stroke-linecap="round"/>'
             '<rect x="16.3" y="44" width="3.4" height="38" rx="1.7" fill="#a39d92"/>'
             '<path d="M84 28c-5 4-7 14-6 24h6Z" fill="#c9c3b9"/><rect x="78.2" y="50" width="3.6" height="32" rx="1.8" fill="#a39d92"/>',
    "hearts": _S + '<path d="M46 80C27 67 18 57 18 45c0-8 6-14 13.5-14 6.5 0 11 3.8 14.5 9.5 3.5-5.7 8-9.5 14.5-9.5C68 31 74 37 74 45c0 12-9 22-28 35Z" fill="#d0584e"/>'
              '<path d="M30 42c1-3 3-5 6-5.5" stroke="#fff" stroke-opacity=".4" stroke-width="3" fill="none" stroke-linecap="round"/>'
              '<path d="M72 44c-8-5.6-12-10-12-15 0-3.4 2.6-6 5.7-6 2.7 0 4.6 1.6 6.3 4 1.6-2.4 3.5-4 6.2-4 3.2 0 5.8 2.6 5.8 6 0 5-4 9.4-12 15Z" fill="#f08a5d"/>',
    "coffee": _S + '<path d="M40 30c-3-4 3-6 0-10M50 30c-3-4 3-6 0-10M60 30c-3-4 3-6 0-10" stroke="#a39d92" stroke-width="2" fill="none" stroke-linecap="round"/>'
              f'<ellipse cx="48" cy="76" rx="28" ry="5"{_W}/><path d="M66 46c9 0 10 14-2 14" stroke="#e3dccf" stroke-width="4" fill="none"/>'
              f'<path d="M30 42h36v16c0 10-8 16-18 16s-18-6-18-16Z"{_W}/><ellipse cx="48" cy="42" rx="18" ry="4" fill="#7a4a30"/>',
    "mother": f'<path d="M33 44c0-14 7-22 17-22s17 8 17 22v20c-6 3-28 3-34 0Z" fill="{_HAIR}"/>'
              '<path d="M22 86c0-14 12-22 28-22s28 8 28 22Z" fill="#d0584e"/>'
              f'<path d="M44 52h12v12c0 4-12 4-12 0Z" fill="{_SKIN2}"/><ellipse cx="50" cy="42" rx="12" ry="13" fill="{_SKIN}"/>'
              f'<path d="M37 41c1-10 7-15 13-15s12 5 13 14c-7-1-12-4-15-9-3 5-6 8-11 10Z" fill="{_HAIR}"/>'
              '<circle cx="45.5" cy="44" r="1.4" fill="#4a3a33"/><circle cx="54.5" cy="44" r="1.4" fill="#4a3a33"/>'
              '<path d="M47 49.5c2 1.5 4 1.5 6 0" stroke="#c0705a" stroke-width="1.4" fill="none" stroke-linecap="round"/>'
              '<path d="M40 74l10 6 10-6" stroke="#fff" stroke-opacity=".5" stroke-width="2" fill="none" stroke-linecap="round"/>',
    "newspaper": _S + f'<rect x="20" y="24" width="60" height="58" rx="3"{_W}/><rect x="26" y="30" width="48" height="7" rx="1.5" fill="#3a3d42"/>'
                 '<rect x="26" y="42" width="20" height="16" rx="1.5" fill="#a9bfdc"/><path d="M26 55l7-6 5 4 4-3 4 3" stroke="#7093be" stroke-width="1.5" fill="none"/>'
                 '<path d="M51 44h23M51 49h23M51 54h18M26 64h48M26 69h48M26 74h36" stroke="#c9c3b9" stroke-width="2" stroke-linecap="round"/>',
    "tv": _S + '<path d="M50 30L38 16M50 30l12-14" stroke="#4a4f57" stroke-width="2.5" stroke-linecap="round"/>'
          '<rect x="16" y="30" width="68" height="44" rx="7" fill="#4a4f57"/><rect x="22" y="35" width="56" height="34" rx="4" fill="#7fb2d6"/>'
          '<path d="M22 60l14-10 10 7 12-12 20 15v5c0 2-2 4-4 4H26c-2 0-4-2-4-4Z" fill="#7aa860"/><circle cx="66" cy="44" r="4" fill="#f0c94b"/>'
          '<path d="M38 74l-4 8M62 74l4 8" stroke="#4a4f57" stroke-width="3" stroke-linecap="round"/>',
    "cap": _S + '<path d="M30 46v15c0 6 9 11 20 11s20-5 20-11V46l-20 8Z" fill="#4a4f57"/>'
           '<path d="M50 24l38 15-38 15-38-15Z" fill="#3a3d42"/>'
           '<path d="M50 39l26 4v20" stroke="#e3b53a" stroke-width="2" fill="none" stroke-linecap="round"/>'
           '<path d="M73 62h6l1 10h-8Z" fill="#e3b53a"/><circle cx="50" cy="39" r="2.4" fill="#e3b53a"/>',
    "friends": _S + f'<rect x="27" y="61" width="5" height="22" rx="2.5" fill="#4a4f57"/><rect x="35" y="61" width="5" height="22" rx="2.5" fill="#4a4f57"/>'
               f'<rect x="60" y="61" width="5" height="22" rx="2.5" fill="#4a4f57"/><rect x="68" y="61" width="5" height="22" rx="2.5" fill="#4a4f57"/>'
               '<rect x="24" y="40" width="19" height="27" rx="8" fill="#7093be"/><path d="M57 67l4-27h11l4 27Z" fill="#7aa860"/>'
               '<path d="M42 50l8 6 8-6" stroke="#e6b48e" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>'
               f'<circle cx="33.5" cy="30" r="8.5" fill="{_SKIN}"/><path d="M25 29c0-6 4-9.5 8.5-9.5S42 23 42 29c-4 0-8-2-9-5-1.5 3-4 5-8 5Z" fill="{_HAIR}"/>'
               f'<path d="M57 34c0-9 4-14.5 9.5-14.5S76 25 76 34v6h-19Z" fill="#3e3130"/><circle cx="66.5" cy="30" r="8.5" fill="{_SKIN}"/>'
               '<path d="M58 28c1-5 4-8 8.5-8s7.5 3 8.5 8c-6 0-10-2-12-5-1 3-3 5-5 5Z" fill="#3e3130"/>',
    "book": _S + '<path d="M14 36v44c13-3 26-2 36 3 10-5 23-6 36-3V36Z" fill="#7093be"/>'
            f'<path d="M50 32c-10-6-22-7-32-3v46c10-3 22-2 32 4Z"{_W}/><path d="M50 32c10-6 22-7 32-3v46c-10-3-22-2-32 4Z"{_W}/>'
            '<path d="M24 40c7-2 14-1 20 1M24 48c7-2 14-1 20 1M24 56c7-2 14-1 20 1M24 64c7-2 14-1 20 1M56 41c6-2 13-3 20-1M56 49c6-2 13-3 20-1M56 57c6-2 13-3 20-1M56 65c6-2 13-3 20-1" stroke="#c9c3b9" stroke-width="1.6" fill="none" stroke-linecap="round"/>',
    "bento": _S + '<rect x="16" y="32" width="68" height="50" rx="8" fill="#c9473f"/><rect x="21" y="37" width="58" height="40" rx="4" fill="#5c3a32"/>'
             f'<rect x="24" y="40" width="28" height="34" rx="3"{_W}/><circle cx="38" cy="57" r="4.5" fill="#d0584e"/>'
             '<rect x="55" y="40" width="21" height="16" rx="3" fill="#f0c94b"/><path d="M60 40v16M66 40v16M71 40v16" stroke="#e3b53a" stroke-width="1.2"/>'
             '<rect x="55" y="58" width="21" height="16" rx="3" fill="#7aa860"/><circle cx="61" cy="64" r="3.5" fill="#ee8a35"/><circle cx="69" cy="68" r="3" fill="#ee8a35"/>',
    "house": _S + '<rect x="62" y="28" width="8" height="16" rx="1" fill="#a9453e"/>'
             '<rect x="26" y="46" width="48" height="38" fill="#f1e4cf"/>'
             '<path d="M18 50l32-26 32 26" fill="#d0584e" stroke="#d0584e" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/>'
             '<rect x="44" y="62" width="12" height="22" rx="2" fill="#b9805a"/><circle cx="53" cy="74" r="1.2" fill="#f0c94b"/>'
             '<rect x="31" y="56" width="9" height="9" rx="1.5" fill="#a9bfdc"/><rect x="60" y="56" width="9" height="9" rx="1.5" fill="#a9bfdc"/>',
    "door": _S + '<rect x="28" y="14" width="44" height="72" rx="3" fill="#8a6a50"/><rect x="32" y="18" width="36" height="68" fill="#fbecc0"/>'
            '<path d="M60 86c0-6 4-10 8-12v12Z" fill="#7aa860"/><circle cx="58" cy="34" r="6" fill="#f0c94b"/>'
            '<path d="M32 18l22 6v58l-22 4Z" fill="#b9805a"/><path d="M36 28l14 4v18l-14-2ZM36 56l14 1v18l-14 3Z" fill="#a46e4a"/>'
            '<circle cx="49" cy="54" r="2" fill="#e3b53a"/>',
    "meal": _S + '<path d="M22 52h56c0 14-12 24-28 24S22 66 22 52Z" fill="#7093be"/>'
            f'<path d="M24 52c2-10 14-16 26-16s24 6 26 16Z"{_W}/><path d="M30 64h40" stroke="#a9bfdc" stroke-width="2" stroke-linecap="round"/>'
            '<rect x="40" y="75" width="20" height="5" rx="2" fill="#5f80a8"/>'
            '<path d="M44 34l38-14M46 38l38-12" stroke="#b9805a" stroke-width="3" stroke-linecap="round"/>',
    "sunrise": '<path d="M50 30V20M30 38l-7-7M70 38l7-7M22 56H12M78 56h10" stroke="#f0b43a" stroke-width="3" stroke-linecap="round"/>'
               '<circle cx="50" cy="58" r="20" fill="#f0b43a"/>'
               '<path d="M10 58h80v20c0 4-3 6-6 6H16c-3 0-6-2-6-6Z" fill="#7fb2d6"/>'
               '<path d="M24 66h16M48 66h22M32 74h20M60 74h14" stroke="#fff" stroke-opacity=".6" stroke-width="2.4" stroke-linecap="round"/>',
    "thanks": f'<path d="M49 20c-5 0-8 4-8 10v28L30 72h19Z" fill="{_SKIN}"/><path d="M51 20c5 0 8 4 8 10v28l11 14H51Z" fill="{_SKIN2}"/>'
              '<path d="M28 70h21v16H25ZM51 70h21l3 16H51Z" fill="#7093be"/><path d="M51 70v16" stroke="#5f80a8" stroke-width="1.5"/>'
              '<path d="M30 28l-6-4M27 40h-7M70 28l6-4M73 40h7" stroke="#e3b53a" stroke-width="2.6" stroke-linecap="round"/>',
    "moon": '<path d="M56 18a32 32 0 1 0 26 50A26 26 0 0 1 56 18Z" fill="#f0c94b"/>'
            '<circle cx="40" cy="44" r="3" fill="#e3b53a"/><circle cx="50" cy="62" r="4" fill="#e3b53a"/><circle cx="34" cy="62" r="2" fill="#e3b53a"/>'
            '<path d="M78 22l1.6 4 4 1.6-4 1.6-1.6 4-1.6-4-4-1.6 4-1.6ZM84 46l1.2 3 3 1.2-3 1.2-1.2 3-1.2-3-3-1.2 3-1.2Z" fill="#e3b53a"/>',
    "sorry": _S + '<path d="M60 52v30M68 52v30" stroke="#4a4f57" stroke-width="8" stroke-linecap="round"/>'
             '<path d="M64 48H36" stroke="#7093be" stroke-width="18" stroke-linecap="round"/>'
             f'<path d="M40 52v16" stroke="{_SKIN2}" stroke-width="5" stroke-linecap="round"/>'
             f'<circle cx="23" cy="55" r="9" fill="{_SKIN}"/><path d="M14 54c0-6 4-10 9-10 4 0 7 2 8 5-6 0-11 2-17 5Z" fill="{_HAIR}"/>'
             '<path d="M14 30c-2.4 3.4-3.6 5.6-3.6 7.6a3.6 3.6 0 0 0 7.2 0c0-2-1.2-4.2-3.6-7.6Z" fill="#7fb2d6"/>',
    "breakfast": _S + '<path d="M68 54h22" stroke="#2f3338" stroke-width="7" stroke-linecap="round"/>'
                 '<circle cx="42" cy="54" r="28" fill="#4a4f57"/><circle cx="42" cy="54" r="23" fill="#5b616a"/>'
                 '<path d="M28 50c0-10 8-16 16-14 6-3 14 1 16 8 4 6 2 14-4 18-6 6-16 6-22 2-6-2-7-8-6-14Z" fill="#fff"/>'
                 '<circle cx="44" cy="52" r="7" fill="#f0b43a"/><circle cx="41.5" cy="49.5" r="2" fill="#fff" opacity=".5"/>',
    "schoolbag": _S + '<path d="M40 30c0-7 20-7 20 0" stroke="#8f302c" stroke-width="3.5" fill="none" stroke-linecap="round"/>'
                 '<rect x="24" y="30" width="52" height="54" rx="10" fill="#c9473f"/>'
                 '<path d="M24 42c0-8 6-13 13-13h26c7 0 13 5 13 13v16H24Z" fill="#a83a35"/>'
                 '<rect x="45" y="52" width="10" height="10" rx="2.5" fill="#e3b53a"/>'
                 '<path d="M30 70h40" stroke="#fff" stroke-opacity=".35" stroke-width="2.4" stroke-linecap="round"/>',
    "france": _S + '<path d="M24 16v68" stroke="#a39d92" stroke-width="3" stroke-linecap="round"/>'
              '<path d="M26 22h17v36H26Z" fill="#3d5f9e"/>' + f'<path d="M43 22h17v36H43Z"{_W}/>' + '<path d="M60 22h18v36H60Z" fill="#d0584e"/>',
    "headphones": _S + '<path d="M24 60V48c0-16 12-26 26-26s26 10 26 26v12" stroke="#4a4f57" stroke-width="6" fill="none" stroke-linecap="round"/>'
                  '<rect x="16" y="52" width="16" height="26" rx="7" fill="#7093be"/><rect x="68" y="52" width="16" height="26" rx="7" fill="#7093be"/>'
                  '<rect x="28" y="56" width="6" height="18" rx="3" fill="#4a4f57"/><rect x="66" y="56" width="6" height="18" rx="3" fill="#4a4f57"/>'
                  '<path d="M47 70V54l11-3v15" stroke="#7aa860" stroke-width="2.4" fill="none" stroke-linejoin="round"/>'
                  '<circle cx="44" cy="70" r="3.6" fill="#7aa860"/><circle cx="55" cy="66" r="3.6" fill="#7aa860"/>',
    "sleep": _S + '<rect x="16" y="40" width="7" height="44" rx="2.5" fill="#a06c48"/><rect x="16" y="58" width="70" height="14" rx="3" fill="#b9805a"/>'
             '<path d="M80 72v12" stroke="#a06c48" stroke-width="5" stroke-linecap="round"/>'
             f'<ellipse cx="34" cy="54" rx="10" ry="5.5"{_W}/><circle cx="35" cy="47" r="7" fill="{_SKIN}"/>'
             f'<path d="M28 46c0-5 3-8 7-8 3 0 5 2 6 4-4 0-8 2-10 6Z" fill="{_HAIR}"/>'
             '<path d="M33 48h3" stroke="#4a3a33" stroke-width="1.4" stroke-linecap="round"/>'
             '<path d="M42 48h40c3 0 4 2 4 5v5H42Z" fill="#7093be"/>'
             '<path d="M56 24h9l-9 10h9M70 14h6l-6 7h6" stroke="#7093be" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
    "clock": _S + '<circle cx="31" cy="32" r="9" fill="#e3b53a"/><circle cx="69" cy="32" r="9" fill="#e3b53a"/>'
             '<path d="M36 76l-6 8M64 76l6 8" stroke="#a9453e" stroke-width="4.5" stroke-linecap="round"/>'
             f'<circle cx="50" cy="56" r="26" fill="#d0584e"/><circle cx="50" cy="56" r="20"{_W}/>'
             '<path d="M50 40v3M66 56h-3M50 72v-3M34 56h3" stroke="#a39d92" stroke-width="2" stroke-linecap="round"/>'
             '<path d="M50 56V45M50 56l8 5" stroke="#3a3d42" stroke-width="2.6" stroke-linecap="round"/><circle cx="50" cy="56" r="2" fill="#3a3d42"/>',
    "game": _S + '<path d="M30 40h40c10 0 16 8 17 20l1 10c1 7-6 11-11 6l-8-8H31l-8 8c-5 5-12 1-11-6l1-10c1-12 7-20 17-20Z" fill="#6c4b8c"/>'
            '<path d="M30 49v12M24 55h12" stroke="#fff" stroke-width="4" stroke-linecap="round"/>'
            '<circle cx="66" cy="51" r="3.6" fill="#f0c94b"/><circle cx="74" cy="58" r="3.6" fill="#7aa860"/><circle cx="58" cy="58" r="3.6" fill="#d0584e"/>',
    "briefcase": _S + '<path d="M40 34v-5c0-3 2-5 5-5h10c3 0 5 2 5 5v5" stroke="#6b4e2e" stroke-width="4" fill="none"/>'
                 '<rect x="18" y="34" width="64" height="48" rx="6" fill="#9b6b45"/><path d="M18 52h64" stroke="#7f5535" stroke-width="2"/>'
                 '<rect x="45" y="48" width="10" height="9" rx="2" fill="#e3b53a"/>',
    "school": _S + '<rect x="18" y="44" width="64" height="40" fill="#f1e4cf"/><rect x="38" y="28" width="24" height="56" fill="#e8d8bd"/>'
              '<path d="M34 30l16-12 16 12" fill="#7093be" stroke="#7093be" stroke-width="5" stroke-linejoin="round"/>'
              '<circle cx="50" cy="36" r="5" fill="#fff" stroke="#a39d92" stroke-width="1.5"/><path d="M50 33v3h2" stroke="#3a3d42" stroke-width="1.2" fill="none"/>'
              '<rect x="44" y="66" width="12" height="18" rx="1.5" fill="#7093be"/>'
              '<g fill="#a9bfdc"><rect x="22" y="50" width="10" height="9" rx="1.5"/><rect x="22" y="66" width="10" height="9" rx="1.5"/>'
              '<rect x="68" y="50" width="10" height="9" rx="1.5"/><rect x="68" y="66" width="10" height="9" rx="1.5"/><rect x="44" y="48" width="12" height="9" rx="1.5"/></g>',
    "tvfriend": _S + '<path d="M50 30L38 16M50 30l12-14" stroke="#4a4f57" stroke-width="2.5" stroke-linecap="round"/>'
                '<rect x="16" y="30" width="68" height="44" rx="7" fill="#4a4f57"/><rect x="22" y="35" width="56" height="34" rx="4" fill="#a9bfdc"/>'
                f'<path d="M36 69c0-8 6-12 14-12s14 4 14 12Z" fill="#7aa860"/><circle cx="50" cy="49" r="7" fill="{_SKIN}"/>'
                f'<path d="M43 48c0-5 3-8 7-8s7 3 7 8c-4 0-7-2-8-4-1 2-3 4-6 4Z" fill="{_HAIR}"/>'
                '<path d="M38 74l-4 8M62 74l4 8" stroke="#4a4f57" stroke-width="3" stroke-linecap="round"/>',
    "wave": f'<path d="M36 84V56l-8-14c-2-4 3-7 6-4l8 12V24c0-4 7-4 7 0v22-28c0-4 7-4 7 0v28-24c0-4 7-4 7 0v26-18c0-4 7-4 7 0v34c0 14-8 24-20 24Z" fill="{_SKIN}"/>'
            '<path d="M18 30c-3 4-4 9-3 14M24 24c-4 3-6 7-6 12M82 30c3 4 4 9 3 14M76 24c4 3 6 7 6 12" stroke="#7093be" stroke-width="3" fill="none" stroke-linecap="round"/>',
    "shop": _S + '<rect x="18" y="40" width="64" height="44" fill="#f1e4cf"/>'
            '<path d="M14 30h72l-2 14H16Z" fill="#7aa860"/><path d="M26 30l-2 14M38 30l-1 14M50 30v14M62 30l1 14M74 30l2 14" stroke="#fff" stroke-opacity=".6" stroke-width="3"/>'
            '<path d="M16 44c0 4 3 6 6 6s6-2 6-6c0 4 3 6 6 6s6-2 6-6c0 4 3 6 6 6s6-2 6-6c0 4 3 6 6 6s6-2 6-6c0 4 3 6 6 6s6-2 6-6" fill="#5f9a4f"/>'
            '<rect x="26" y="56" width="22" height="16" rx="2" fill="#a9bfdc"/><rect x="56" y="56" width="16" height="28" rx="2" fill="#b9805a"/>'
            '<circle cx="69" cy="70" r="1.3" fill="#f0c94b"/>',
    "calendar": _S + f'<rect x="20" y="24" width="60" height="58" rx="7"{_W}/><path d="M20 31c0-4 3-7 7-7h46c4 0 7 3 7 7v9H20Z" fill="#d0584e"/>'
                '<path d="M34 18v12M66 18v12" stroke="#7a5638" stroke-width="4" stroke-linecap="round"/>'
                '<g fill="#d9d3c8"><rect x="28" y="48" width="9" height="8" rx="2"/><rect x="45.5" y="48" width="9" height="8" rx="2"/><rect x="63" y="48" width="9" height="8" rx="2"/>'
                '<rect x="28" y="62" width="9" height="8" rx="2"/><rect x="63" y="62" width="9" height="8" rx="2"/></g><rect x="45.5" y="62" width="9" height="8" rx="2" fill="#7093be"/>',
}
# How often (always .. never): five bars, the first n filled, like a signal.
for _n in range(6):
    PICS[f"often{_n}"] = "".join(
        f'<rect x="{18 + i * 14}" y="{70 - i * 11}" width="10" height="{14 + i * 11}" rx="3" fill="{"#7aa860" if i < _n else "#d9d3c8"}"/>'
        for i in range(5))


def pic(name):
    """One of PICS as a drawing, sized by the page."""
    return f'<svg viewBox="0 0 100 100" aria-hidden="true">{PICS[name]}</svg>'


# (Not ✓ / ✗: ok() and wrong() mark answers with them.)
_EMOJI_RE = re.compile("[\U0001F000-\U0001FAFF\u2600-\u2712\u2714-\u2716\u2718-\u27BF\u231A\u231B\u23E9-\u23FF\u2B50\u2B55\uFE0F]")


# ── page ────────────────────────────────────────────────────
def lesson_name(date):
    """2026-11-21 -> "Sat 21 Nov 2026": what a lesson note is called (the
    app shows it as the device writes dates, never "21st")."""
    d = datetime.date.fromisoformat(date)
    return f"{d:%a} {d.day} {d:%b} {d.year}"


def render(out_html, date, title, desc, sections, eyebrow=None, source=None):
    """date: the lesson's date, YYYY-MM-DD -- the Notes list is ordered by it.
    The note is named by its date ("Sat 21 Nov 2026", or `eyebrow` if
    given): that is its title in raume and its row in the list; `title` is
    the lesson's topic, the heading over the description. sections: from
    section(), in any order -- they're put in OUTLINE order and numbered.
    source: "class" for a class note -- its words() go to the
    class's table file (see words()) and it may not have word lists.
    Nothing is written while the Japanese check has problems."""
    if source is not None and source not in SOURCES:
        raise ValueError(f"render: source is one of {SOURCES} or None, not {source!r}")
    if source:
        _problems.extend(f"the word list starting {w} -- a class note has no word lists: move it into words()"
                         for w in _tiles_used)
    elif _words:
        _problems.append("words() goes in a class note: render(..., source=\"class\")")
    if _problems:
        raise SystemExit("Fix these before the note is written:\n" + "\n".join("  - " + x for x in _problems))
    order = {k: i for i, (k, _, _) in enumerate(OUTLINE)}
    sections = sorted(sections, key=lambda s: order[s[0]])
    body = "".join(_section_html(i + 1, *s) for i, s in enumerate(sections))
    arrows = re.findall(r"[^<>]{0,30}(?:→|⇒|-&gt;|->)[^<>]{0,30}", re.sub(r"<[^>]+>", " ", body + desc + title))
    if arrows:
        raise SystemExit("Fix these before the note is written:\n" + "\n".join(
            f"  - no arrows in a note -- lay a pair out as two columns: …{a.strip()}…" for a in arrows))
    emoji = re.findall(r"[^<>]{0,20}" + _EMOJI_RE.pattern + r"+[^<>]{0,20}", re.sub(r"<[^>]+>", " ", body + desc + title))
    if emoji:
        raise SystemExit("Fix these before the note is written:\n" + "\n".join(
            f"  - no emoji in a note -- lead with one of raume's drawings (PICS): …{e.strip()}…" for e in emoji))
    eyebrow = eyebrow or lesson_name(date)
    name = eyebrow
    page = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="raume-note" content="1">
<meta name="raume-note-date" content="{date}">
<title>{html.escape(html.unescape(name), quote=False)}</title>
</head>
<body>
<article class="rn">
<header class="rn-top"><p class="rn-eyebrow">{eyebrow}</p><h1>{title}</h1><p class="rn-desc">{desc}</p></header>
{body}
</article>
</body>
</html>
"""
    pathlib.Path(out_html).write_text(page, encoding="utf-8")
    if source:
        _write_words(out_html, date, source)
    return page
