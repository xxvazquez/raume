const fs = require("fs");
const vm = require("vm");
const source = fs.readFileSync("data/vocabulary.js", "utf8");
const page = fs.readFileSync("index.html", "utf8");
const css = fs.readFileSync("css/site.css", "utf8");
const sandbox = { window: {} };
vm.runInNewContext(source, sandbox);
const tableList = (sandbox.window.RaumeStudy && sandbox.window.RaumeStudy.data.vocabularyTables) || [];
const tableCount = tableList.length;
const rowCount = tableList.reduce((total, t) => total + t.rows.length, 0);
const expectedTables = 69;
const expectedRows = 2682;
if (tableCount !== expectedTables || rowCount !== expectedRows) {
  console.error("Vocabulary validation failed: found " + rowCount + " rows across " + tableCount + " tables; expected " + expectedRows + " rows across " + expectedTables + " tables.");
  process.exit(1);
}
// The counts every table screen shows, pinned here so adding or removing
// rows needs only this run (the smoke test checks each renders its data).
const inCategory = c => tableList.filter(t => t.category === c);
const verbs = tableList.find(t => t.title === "Verbs" && t.category === "Word Types");
const counts = [
  ["N5 Kanji tables", inCategory("N5 Kanji").length, 7], ["N5 kanji", inCategory("N5 Kanji").reduce((n, t) => n + t.rows.length, 0), 102],
  ["N4 Kanji tables", inCategory("N4 Kanji").length, 10], ["N4 kanji", inCategory("N4 Kanji").reduce((n, t) => n + t.rows.length, 0), 145],
  ["Verbs rows", verbs ? verbs.rows.length : 0, 338]
].filter(([, found, expected]) => found !== expected);
if (counts.length) { console.error("Vocabulary validation failed: " + counts.map(([name, found, expected]) => name + " " + found + ", expected " + expected).join("; ") + "."); process.exit(1); }
// Help: every line one short line (140 characters at most, what a phone
// shows in three rows), none said twice.
{
  const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };
  const text = html => html.replace(/<[^>]*>/g, "").replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1)) : (entities[e] ?? m));
  const descs = [];
  const open = 'class="help-desc">';
  for (let i = page.indexOf(open); i !== -1; i = page.indexOf(open, i + 1)) {
    let depth = 1, j = i + open.length;
    const re = /<span\b|<\/span>/g;
    re.lastIndex = j;
    for (let m; depth && (m = re.exec(page));) { depth += m[0] === "</span>" ? -1 : 1; j = m.index; }
    descs.push(text(page.slice(i + open.length, j)));
  }
  const long = descs.filter(d => d.length > 140), twice = descs.filter((d, n) => descs.indexOf(d) !== n);
  if (!descs.length || long.length || twice.length) {
    console.error("Help validation failed: " + (!descs.length ? "no Help lines found" : (long.length ? "over 140 characters: " + long.join(" | ") : "") + (twice.length ? " said twice: " + twice.join(" | ") : "")));
    process.exit(1);
  }
  console.log("Help validation passed: " + descs.length + " lines, each 140 characters at most, none said twice.");
}
if (!page.includes('role="status"') || !page.includes('aria-live="polite"')) { console.error("Accessibility validation failed: search results must use a live status region."); process.exit(1); }
if (!page.includes('aria-label="Search vocabulary"') || !css.includes(":focus-visible")) { console.error("Accessibility validation failed: search labelling or focus styling is missing."); process.exit(1); }
if (!/function\s+sortHeader/.test(fs.readFileSync("js/vocab/render.js", "utf8"))) { console.error("Accessibility validation failed: table headings must be rendered with sort controls."); process.exit(1); }
console.log("Vocabulary and accessibility validation passed: " + rowCount + " rows across " + tableCount + " tables.");

const japanesePattern = /[ぁ-ゖァ-ヺ一-龯々〆ヵヶ〜]/;
const seenVocabulary = new Set();
const seenIds = new Set();
const idPattern = /^v\d{4,}$/;

for (const table of tableList) {
  for (const row of table.rows) {
    if (!row.id || !idPattern.test(row.id)) {
      console.error("Vocabulary id validation failed: every row needs a permanent \"vNNNN\" id (" + table.title + "): " + JSON.stringify(row));
      process.exit(1);
    }
    if (seenIds.has(row.id)) {
      console.error("Vocabulary id validation failed: duplicate id " + row.id);
      process.exit(1);
    }
    seenIds.add(row.id);
  }
}
console.log("Vocabulary id validation passed: " + seenIds.size + " unique permanent ids.");

function jpText(segments) {
  return segments.map(seg => seg.kanji ? seg.kanji + seg.reading : (seg.text || seg.p || "")).join("");
}

for (const table of tableList) {
  for (const row of table.rows) {
    if (row.type === "verb-pair") {
      if (!row.forms || row.forms.length < 2 || !row.english) {
        console.error("Vocabulary quality validation failed: verb-pair rows need at least two forms and an English meaning (" + table.title + ").");
        process.exit(1);
      }
      for (const form of row.forms) {
        const jp = jpText(form.jp);
        if (!japanesePattern.test(jp)) {
          console.error("Vocabulary quality validation failed: verb-pair form must contain Japanese script: " + jp);
          process.exit(1);
        }
        if (!jp || !form.romaji) {
          console.error("Vocabulary quality validation failed: verb-pair form is missing text (" + table.title + ").");
          process.exit(1);
        }
      }
      const key = row.forms.map(f => jpText(f.jp)).join("/") + "|" + row.english;
      if (seenVocabulary.has(key)) { console.error("Vocabulary quality validation failed: duplicate entry: " + key); process.exit(1); }
      seenVocabulary.add(key);
      continue;
    }

    // A kanji row: one character (jp holds it with the reading the speaker
    // says), its N5 on (katakana) / kun (hiragana, "." before okurigana)
    // readings, its stroke count and radical (the character, its Japanese
    // name in hiragana, an English gloss), and an optional example word.
    if (row.type === "kanji") {
      const ch = row.jp && row.jp.length === 1 ? row.jp[0].kanji : "";
      const on = row.on || [], kun = row.kun || [];
      const bad = !ch || [...ch].length !== 1 || !/[一-龯]/.test(ch) || !row.jp[0].reading || !row.romaji || !row.english
        || !Array.isArray(on) || !Array.isArray(kun) || !on.concat(kun).length
        || on.some(r => !/^[ァ-ヺー]+$/.test(r)) || kun.some(r => !/^[ぁ-ゖ]+(\.[ぁ-ゖ]+)?$/.test(r))
        || !Number.isInteger(row.strokes) || row.strokes < 1 || row.strokes > 30
        || !row.radical || !row.radical.r || !/^[ぁ-ゖ]+$/.test(row.radical.name || "") || !row.radical.en
        || (row.example && (!Array.isArray(row.example.jp) || !row.example.english || !jpText(row.example.jp).includes(ch)));
      if (bad) {
        console.error("Kanji validation failed: needs one kanji, its reading, romaji, English, katakana on / hiragana kun readings, strokes, a radical, and an example containing it (" + table.title + " " + row.id + ").");
        process.exit(1);
      }
      const key = "kanji|" + ch;
      if (seenVocabulary.has(key)) { console.error("Kanji validation failed: duplicate kanji " + ch); process.exit(1); }
      seenVocabulary.add(key);
      continue;
    }

    const jp = jpText(row.jp);
    if (!japanesePattern.test(jp)) {
      console.error("Vocabulary quality validation failed: Japanese cell must contain Japanese script: " + jp);
      process.exit(1);
    }
    if (!jp || !row.romaji || !row.english) {
      console.error("Vocabulary quality validation failed: romaji/polite form and English meaning cannot be empty (" + table.title + ").");
      process.exit(1);
    }
    const key = jp + "|" + row.english;
    if (seenVocabulary.has(key)) {
      console.error("Vocabulary quality validation failed: duplicate Japanese/meaning pair: " + key);
      process.exit(1);
    }
    seenVocabulary.add(key);
  }
}
console.log("Vocabulary quality validation passed: no empty fields, no missing Japanese script, no duplicate entries.");

// A counter's `counts` (the Counters grid, js/vocab/render.js countersCell):
// its 1-10 and 何 forms, eleven hiragana readings, each ending in the
// counter's own sound or its voiced / half-voiced form (ほん: ほん, ぼん, ぽん).
// The one counter whose 1 and 2 are words of their own: ひとり, ふたり.
const OWN_FORMS = ["ひとり", "ふたり"];
const VOICED = { か: "が", き: "ぎ", く: "ぐ", け: "げ", こ: "ご", さ: "ざ", し: "じ", す: "ず", せ: "ぜ", そ: "ぞ", た: "だ", ち: "ぢ", つ: "づ", て: "で", と: "ど", は: "ばぱ", ひ: "びぴ", ふ: "ぶぷ", へ: "べぺ", ほ: "ぼぽ" };
for (const table of tableList) {
  for (const row of table.rows) {
    if (row.counts === undefined) continue;
    const base = row.jp.filter(seg => seg.text !== "〜").map(seg => seg.reading || seg.text || "").join("");
    const tails = [base].concat([...(VOICED[base[0]] || "")].map(c => c + base.slice(1)));
    const bad = table.view !== "counters" || !Array.isArray(row.counts) || row.counts.length !== 11
      || row.counts.some(f => typeof f !== "string" || !/^[ぁ-ゖ]+$/.test(f) || !(tails.some(t => f.endsWith(t)) || (base === "にん" && OWN_FORMS.indexOf(f) !== -1)))
      || !row.counts[10].startsWith("なん");
    if (bad) {
      console.error("Counter validation failed: counts needs eleven hiragana forms (1-10, then なん…) ending in the counter's sound, in a view: \"counters\" table (" + table.title + " " + row.id + ").");
      process.exit(1);
    }
  }
}
console.log("Counter validation passed.");

// Months of the Year (js/vocab/render.js monthsCell): every English month
// name once, so no tile in the year is missing or doubled.
for (const table of tableList) {
  if (table.view !== "months") continue;
  const names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const got = table.rows.map(row => row.english).filter(e => names.includes(e));
  if (got.length !== 12 || new Set(got).size !== 12) {
    console.error("Months validation failed: " + table.title + " needs each month January-December once.");
    process.exit(1);
  }
}
console.log("Months validation passed.");

// A clock table (Hours, js/vocab/render.js clockCell): every hour from 1 to
// 12 once ("4 o'clock"), so no place on the dial is empty or doubled; and
// Minutes' slices (minutesCell): 1-10 and every five minutes to 55 once
// ("25 minutes"), plus 何分 and 半, so no tile is missing or doubled.
for (const table of tableList) {
  if (table.view !== "clock" && table.view !== "minutes") continue;
  const of = re => table.rows.map(row => (re.exec(row.english) || [])[1]).filter(Boolean).map(Number).sort((a, b) => a - b);
  const words = table.rows.map(row => row.jp.map(seg => seg.kanji || seg.text || "").join(""));
  const ok = table.view === "clock" ? of(/^(\d+) o'clock$/).join() === "1,2,3,4,5,6,7,8,9,10,11,12"
    : of(/^(\d+) minutes?$/).join() === "1,2,3,4,5,6,7,8,9,10,15,20,25,30,35,40,45,50,55" && words.filter(w => w === "何分").length === 1 && words.filter(w => w === "半").length === 1;
  if (!ok) {
    console.error("Clock validation failed: " + table.title + " needs each hour 1-12 once (\"4 o'clock\"), or for minutes 1-10 and every five to 55 once with 何分 and 半.");
    process.exit(1);
  }
}
console.log("Clock validation passed.");

// The こそあど grid (This, That & Over There, js/vocab/render.js
// kosoadoCell): こ / そ / あ, each + れ, の, こ (あ + そこ) and ちら -- all
// twelve places filled once, so the grid has no hole and no word on top of
// another.
for (const table of tableList) {
  if (table.view !== "kosoado") continue;
  const words = table.rows.map(row => row.jp.map(seg => seg.kanji || seg.text || "").join("")).sort();
  const want = ["これ", "それ", "あれ", "この", "その", "あの", "ここ", "そこ", "あそこ", "こちら", "そちら", "あちら"].sort();
  if (want.some(w => words.filter(x => x === w).length !== 1)) {
    console.error("こそあど validation failed: " + table.title + " needs これ/それ/あれ, この/その/あの, ここ/そこ/あそこ and こちら/そちら/あちら once each.");
    process.exit(1);
  }
}
console.log("こそあど validation passed.");

// Directions & Position's view (js/vocab/render.js directionsCell) is
// keyed by romaji: each of the 14 positions and 4 directions once, so no
// tile goes missing and none shows twice.
for (const table of tableList) {
  if (table.view !== "directions") continue;
  const keys = table.rows.map(row => (row.romaji || "").replace(/ō/g, "o"));
  const want = ["ue", "shita", "naka", "soto", "mae", "ushiro", "hidari", "migi", "yoko", "tonari", "aida", "mannaka", "chikaku", "muko", "kita", "nishi", "higashi", "minami"];
  const off = want.filter(k => keys.filter(x => x === k).length !== 1);
  if (off.length) {
    console.error("Directions validation failed: " + table.title + " needs one row each for " + off.join(", ") + ".");
    process.exit(1);
  }
}
console.log("Directions validation passed.");

// Family's people and group words (js/vocab/render.js familyCell) are
// keyed by the word: each once, so every person has their place and no two
// words land on one side of the same person.
for (const table of tableList) {
  if (table.view !== "family") continue;
  const words = table.rows.map(row => row.jp.map(seg => seg.kanji || seg.text || "").join(""));
  const want = ["家族", "両親", "親", "兄弟", "子ども", "父", "お父さん", "母", "お母さん", "兄", "お兄さん", "姉", "お姉さん", "弟", "弟さん", "妹", "妹さん", "おじいさん", "おばあさん", "おじさん", "おばさん", "娘"];
  const off = want.filter(w => words.filter(x => x === w).length !== 1);
  if (off.length) {
    console.error("Family validation failed: " + table.title + " needs one row each for " + off.join(", ") + ".");
    process.exit(1);
  }
}
console.log("Family validation passed.");

// Time of Day's places (js/vocab/render.js dayCell) are keyed by the word:
// each once, so every part of the day has its column and no tile is doubled.
for (const table of tableList) {
  if (table.view !== "day") continue;
  const words = table.rows.map(row => row.jp.map(seg => seg.kanji || seg.text || "").join(""));
  const want = ["朝", "昼", "夕方", "晩", "夜", "今朝", "今晩", "ゆうべ", "毎朝", "毎晩", "今", "午前", "午後"];
  const off = want.filter(w => words.filter(x => x === w).length !== 1);
  if (off.length) {
    console.error("Time of Day validation failed: " + table.title + " needs one row each for " + off.join(", ") + ".");
    process.exit(1);
  }
}
console.log("Time of Day validation passed.");

// Weeks, Months & Years' places (js/vocab/render.js weeksCell) are keyed by
// the word: each once, so every point in time has its tile and none is doubled.
for (const table of tableList) {
  if (table.view !== "weeks") continue;
  const words = table.rows.map(row => row.jp.map(seg => seg.kanji || seg.text || "").join(""));
  const want = ["先週", "今週", "来週", "再来週", "毎週", "先月", "今月", "来月", "毎月", "一昨年", "去年", "今年", "来年", "再来年", "毎年"];
  const off = want.filter(w => words.filter(x => x === w).length !== 1);
  if (off.length) {
    console.error("Weeks validation failed: " + table.title + " needs one row each for " + off.join(", ") + ".");
    process.exit(1);
  }
}
console.log("Weeks validation passed.");

// Adjective classification guard. An い-adjective (adj: "i") must end in い; a
// な-adjective (adj: "na") that *sounds* like it ends in い (きれい, 嫌い, 有名)
// and an い-adjective that conjugates oddly (いい, かっこいい → よくない) are the
// two traps, so each must carry an adjNote explaining itself (the outlined badge
// + footnote in the UI). adjNote is meaningless without an adj.
// い-adjectives that merely end in いい but conjugate regularly (かわいくない) --
// everything else ending in いい is the irregular いい family (よくない).
const REGULAR_II_ADJECTIVES = ["かわいい"];
function readingOf(row) {
  return row.jp.map(seg => seg.reading || seg.text || seg.p || "").join("").replace(/[\s\/].*$/, "");
}
for (const table of tableList) {
  for (const row of table.rows) {
    if (row.adj === undefined && row.adjNote === undefined && (row.usageNote === undefined || row.type === "verb-pair")) continue;
    const label = table.title + " " + row.id;
    if (row.adj !== "i" && row.adj !== "na") {
      console.error("Adjective validation failed: adj must be \"i\" or \"na\" (" + label + ").");
      process.exit(1);
    }
    const reading = readingOf(row);
    if (row.adj === "i" && !reading.endsWith("い")) {
      console.error("Adjective validation failed: an い-adjective's reading must end in い, got \"" + reading + "\" (" + label + ") -- is it really a な-adjective?");
      process.exit(1);
    }
    if (row.adj === "na" && reading.endsWith("い") && !row.adjNote) {
      console.error("Adjective validation failed: a な-adjective whose reading ends in い (" + reading + ", " + label + ") needs an adjNote saying it takes な.");
      process.exit(1);
    }
    if (row.adj === "i" && reading.endsWith("いい") && !REGULAR_II_ADJECTIVES.includes(reading) && !row.adjNote) {
      console.error("Adjective validation failed: an い-adjective ending in いい (" + reading + ", " + label + ") conjugates irregularly (よくない) and needs an adjNote.");
      process.exit(1);
    }
  }
}
console.log("Adjective classification validation passed: " + tableList.reduce((n, t) => n + t.rows.filter(r => r.adj).length, 0) + " adjectives, " + tableList.reduce((n, t) => n + t.rows.filter(r => r.adjNote).length, 0) + " irregular.");

// Verb classification guard, the same idea as the adjective one above but for
// every verb-pair's group: 五段 (godan), 一段 (ichidan) or 変格 (irregular:
// する/来る). Godan vs. ichidan isn't visible from spelling alone (both include
// verbs ending in -eru/-iru), but the two forms already in the data settle
// it: an ichidan verb's polite form is its plain form with the final る
// swapped for ます, nothing else touched. A godan verb ending in -eru/-iru
// (切る, 帰る) looks ichidan and would be mistaken for one, so it needs a
// verbNote explaining the exception (the outlined badge + footnote in the UI).
const IE_ROW_KANA = ["い", "き", "し", "ち", "に", "ひ", "み", "り", "ぎ", "じ", "ぢ", "び", "ぴ",
  "え", "け", "せ", "て", "ね", "へ", "め", "れ", "げ", "ぜ", "で", "べ", "ぺ"];
function verbFormReading(row, idx) {
  return row.forms[idx].jp.map(seg => seg.reading || seg.text || "").join("");
}
for (const table of tableList) {
  for (const row of table.rows) {
    if (row.type !== "verb-pair") continue;
    const label = table.title + " " + row.id;
    if (row.verbClass !== "godan" && row.verbClass !== "ichidan" && row.verbClass !== "irregular") {
      console.error("Verb validation failed: verbClass must be \"godan\", \"ichidan\" or \"irregular\" (" + label + ").");
      process.exit(1);
    }
    const plain = verbFormReading(row, 0), polite = verbFormReading(row, 1);
    if (row.verbClass === "ichidan" && (!plain.endsWith("る") || polite !== plain.slice(0, -1) + "ます")) {
      console.error("Verb validation failed: " + plain + " is marked ichidan but its polite form " + polite + " isn't " + plain.slice(0, -1) + "ます (" + label + ").");
      process.exit(1);
    }
    if (row.verbClass === "godan" && !row.verbNote && plain.endsWith("る") && IE_ROW_KANA.includes(plain[plain.length - 2])) {
      console.error("Verb validation failed: " + plain + " looks ichidan (ends -eru/-iru) but is marked godan -- needs a verbNote explaining the exception (" + label + ").");
      process.exit(1);
    }
  }
}
console.log("Verb classification validation passed: " + tableList.reduce((n, t) => n + t.rows.filter(r => r.type === "verb-pair" && r.verbClass).length, 0) + " verbs, " + tableList.reduce((n, t) => n + t.rows.filter(r => r.type === "verb-pair" && r.verbNote).length, 0) + " irregular.");

// Particle guard. Every verb row must say what particles it takes (an empty
// list is a deliberate "none": 疲れる, 寝る, 泳ぐ, 起きる) so a new verb can't
// ship unclassified; every entry is a known particle (or "に / へ" style pairs)
// with a short role. 好き / 嫌い / 上手 / 下手 must take が.
const PARTICLES = ["が", "を", "に", "へ", "で", "と", "から", "まで"];
for (const table of tableList) {
  for (const row of table.rows) {
    const label = table.title + " " + row.id;
    if (row.type === "verb-pair" && !Array.isArray(row.particles)) {
      console.error("Particle validation failed: a verb needs a `particles` list (use [] for none) (" + label + ").");
      process.exit(1);
    }
    if (row.particles === undefined) continue;
    if (!Array.isArray(row.particles)) { console.error("Particle validation failed: particles must be a list (" + label + ")."); process.exit(1); }
    for (const q of row.particles) {
      const parts = String(q.p || "").split(/\s*\/\s*/);
      if (!q.p || !parts.every(x => PARTICLES.includes(x)) || !q.role || typeof q.role !== "string") {
        console.error("Particle validation failed: each entry needs a known particle and a role, got " + JSON.stringify(q) + " (" + label + ").");
        process.exit(1);
      }
    }
    if (row.type !== "verb-pair" && !row.adj) {
      console.error("Particle validation failed: particles belong on verbs and adjectives only (" + label + ").");
      process.exit(1);
    }
  }
}
const GA_ADJECTIVES = ["すき", "きらい", "じょうず", "へた"];
for (const table of tableList) {
  for (const row of table.rows) {
    if (row.type === "verb-pair" || !row.adj) continue;
    if (GA_ADJECTIVES.includes(readingOf(row)) && !(row.particles || []).some(q => q.p === "が")) {
      console.error("Particle validation failed: " + readingOf(row) + " takes が (" + table.title + " " + row.id + ").");
      process.exit(1);
    }
  }
}
console.log("Particle validation passed: " + tableList.reduce((n, t) => n + t.rows.filter(r => r.particles && r.particles.length).length, 0) + " words take particles.");

// A sentence's mainVerb (the Sentences game's Verb form exercise): the
// tile (and, with span, the tiles after it) holding the sentence's main
// verb, and the verb-pair row it is a form of, whose kanji the tile may
// only use. (That the tile is one of the verb's forms -- the game's own
// conjugation -- is checked by the games smoke test.)
{
  const verbs = new Map();
  tableList.forEach(t => t.rows.forEach(r => { if (r.type === "verb-pair") verbs.set(r.id, r); }));
  let marked = 0;
  tableList.forEach(t => t.rows.forEach(row => {
    if (!row.mainVerb) return;
    const label = row.id + " in " + t.title, mv = row.mainVerb, span = mv.span || 1;
    if (!Array.isArray(row.tiles) || !Number.isInteger(mv.tile) || mv.tile < 0 || mv.tile + span > row.tiles.length) {
      console.error("Main verb validation failed: tile out of range (" + label + ")."); process.exit(1);
    }
    const verb = verbs.get(mv.id);
    if (!verb || !verb.verbClass) { console.error("Main verb validation failed: " + mv.id + " is not a verb (" + label + ")."); process.exit(1); }
    const text = row.tiles.slice(mv.tile, mv.tile + span).join("");
    const kanji = [...text].filter(c => /[一-鿿]/.test(c));
    const verbKanji = verb.forms.flatMap(f => f.jp).filter(s => s.kanji).map(s => s.kanji).join("");
    if (!kanji.every(c => verbKanji.includes(c))) { console.error("Main verb validation failed: kanji not in " + mv.id + " (" + label + ")."); process.exit(1); }
    marked++;
  }));
  console.log("Main verb validation passed: " + marked + " sentences mark their verb.");
}

// Every sentence carries one grammar point from data/grammar.js (the
// Sentences table's Filter and its Study), each named once in plain English.
{
  vm.runInNewContext(fs.readFileSync("data/grammar.js", "utf8"), sandbox);
  const fail = msg => { console.error("Grammar validation failed: " + msg); process.exit(1); };
  const list = sandbox.window.RaumeStudy.data.grammarPoints || [], points = list.map(g => g.id);
  if (new Set(points).size !== points.length) fail("a point is listed twice.");
  list.forEach(g => {
    if (!g.name || /[\u3040-\u30ff\u3400-\u9fff{}]/.test(g.name)) fail(g.id + "'s name isn't plain English.");
  });
  const used = new Set();
  let n = 0;
  tableList.forEach(t => t.rows.forEach(row => {
    if (t.tableClass !== "vocab-sentences") {
      if (row.grammar) fail(row.id + " is not a sentence.");
      return;
    }
    if (!points.includes(row.grammar)) fail(row.id + " has no known grammar point.");
    used.add(row.grammar);
    n++;
  }));
  console.log("Grammar validation passed: " + n + " sentences under " + used.size + " points.");
}

// The Sentences table's content checks (docs/sentence-checks.md): every
// sentence passes the machine's rules, and the evidence file keeps only
// provenance. Evidence for a sentence edited since stops counting, and is
// listed by scripts/sentence-report.js.
{
  const C = require("./sentence-checks.js");
  const fail = msg => { console.error("Sentence validation failed: " + msg); process.exit(1); };
  const rows = tableList.filter(t => t.tableClass === "vocab-sentences").flatMap(t => t.rows);
  const points = Object.fromEntries(sandbox.window.RaumeStudy.data.grammarPoints.map(p => [p.id, p]));
  const ctx = { K: C.loadKanaRomaji(), points };
  const wrong = rows.flatMap(row => C.problems(row, ctx).map(p => row.id + ": " + p)).concat(C.duplicates(rows));
  if (wrong.length) fail(wrong.join("; "));
  const byId = Object.fromEntries(rows.map(r => [r.id, r]));
  const evidence = C.loadEvidence();
  const bad = C.evidenceProblems(evidence, byId);
  if (bad.length) fail("evidence: " + bad.join("; "));
  const stale = C.staleEvidence(evidence, byId);
  console.log("Sentence validation passed: " + rows.length + " sentences machine checked, " + Object.keys(evidence).length + " with evidence" + (stale.length ? ", " + stale.length + " stale (" + stale.join(", ") + ")" : "") + ".");
}

// A row's infoNote is Japanese with English after it, so every kanji in it
// needs its furigana ({足|た}りる); and an enNote stays English.
{
  let notes = 0;
  const readings = new Set(tableList.flatMap(t => t.rows).flatMap(r => r.forms ? r.forms.map(f => f.jp) : [r.jp || []])
    .map(jp => jp.map(s => s.kanji ? s.reading : s.text || s.p || "").join("")));
  tableList.forEach(t => t.rows.forEach(row => {
    if (row.enNote && japanesePattern.test(row.enNote)) {
      console.error("Note validation failed: enNote is English only, Japanese goes in infoNote (" + row.id + ")."); process.exit(1);
    }
    // example: a phrase using the word, in its flashcard's answer and its ⓘ.
    if (row.example && row.type === "word") {
      const text = jp => jp.map(s => s.kanji || s.text || s.p || "").join("");
      if (!Array.isArray(row.example.jp) || !text(row.example.jp).includes(text(row.jp)) || row.example.jp.some(s => s.kanji ? !s.reading : /[一-鿿々]/.test(s.text || s.p || ""))
        || !row.example.english || japanesePattern.test(row.example.english)) {
        console.error("Example validation failed: a phrase with the word in it, a reading on every kanji, and its English (" + row.id + ")."); process.exit(1);
      }
    }
    // accept: other right answers, never shown.
    if (row.accept && (!Array.isArray(row.accept) || !row.accept.length
      || row.accept.some(a => typeof a !== "string" || !a.trim() || japanesePattern.test(a) || row.english.split(", ").includes(a)))) {
      console.error("Accept validation failed: a list of English meanings the row doesn't already show (" + row.id + ")."); process.exit(1);
    }
    // alsoRead: another reading of the same written word, in kana, typed only.
    if (row.alsoRead && (!(row.jp || row.forms) || !Array.isArray(row.alsoRead) || !row.alsoRead.length
      || row.alsoRead.some(k => !/^[ぁ-ゖー]+$/.test(k) || readings.has(k)))) {
      console.error("Reading validation failed: alsoRead is a list of hiragana readings no row already has (" + row.id + ")."); process.exit(1);
    }
    if (row.pattern && /[一-鿿々]/.test(row.pattern.replace(/\{[^|}]+\|[^}]+\}/g, ""))) {
      console.error("Note validation failed: a kanji in a pattern has no {kanji|reading} (" + row.id + ")."); process.exit(1);
    }
    if (!row.infoNote) return;
    if (/[一-鿿々]/.test(row.infoNote.replace(/\{[^|}]+\|[^}]+\}/g, ""))) {
      console.error("Note validation failed: a kanji in infoNote has no {kanji|reading} (" + row.id + ")."); process.exit(1);
    }
    notes++;
  }));
  console.log("Note validation passed: " + notes + " info notes, every kanji with its reading.");
}

// A kanji's sheet lists every reading raume's own words give it: a word
// reading one kanji by itself (上(あ)げる, 出(しゅっ)発) must find that
// reading on the kanji's row, sound changes allowed (voicing, a small っ at
// the end). Only readings no sheet should list are set apart.
{
  const special = { 父: ["とう"], 母: ["かあ"], 兄: ["にい"], 姉: ["ねえ"], 来: ["き", "こ"] };
  const hira = s => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
  const voiced = s => s.replace(/^[かきくけこさしすせそたちつてとはひふへほ]/, c => String.fromCharCode(c.charCodeAt(0) + 1));
  const semi = s => s.replace(/^[はひふへほ]/, c => String.fromCharCode(c.charCodeAt(0) + 2));
  const kanjiRows = {};
  for (const table of tableList) for (const row of table.rows) if (row.type === "kanji") kanjiRows[row.jp[0].kanji] = row;
  // A noun made from a verb keeps the first kana of its ending, as it is or
  // in the verb's stem: 答(こた)え from こた.える, 話(はなし) from はな.す.
  const stemKana = { う: "い", く: "き", ぐ: "ぎ", す: "し", つ: "ち", ぬ: "に", ぶ: "び", む: "み", る: "り" };
  const fits = (reading, row) => (row.on || []).concat(row.kun || []).some(r => {
    const [stem, ending] = hira(r).split(".");
    const forms = [stem].concat(ending ? [stem + ending[0], stem + (stemKana[ending[0]] || ending[0])] : []);
    return forms.some(f => [f, voiced(f), semi(f)].some(b => reading === b || (b.length > 1 && reading === b.slice(0, -1) + "っ")));
  });
  const missing = new Set();
  let checked = 0;
  for (const table of tableList) for (const row of table.rows) {
    if (row.type === "kanji") continue;
    for (const jp of [row.jp].concat((row.forms || []).map(f => f.jp))) for (const seg of jp || []) {
      const kanjiRow = seg.kanji && seg.kanji.length === 1 && kanjiRows[seg.kanji];
      if (!kanjiRow) continue;
      for (const reading of seg.reading.split(" / ")) {
        checked++;
        if (!fits(reading, kanjiRow) && !(special[seg.kanji] || []).includes(reading)) missing.add(seg.kanji + " " + reading + " (" + row.id + ")");
      }
    }
  }
  // A word of several kanji is split by data/word-readings.js, each piece a
  // reading its kanji's row lists; one read only as a whole is named there.
  vm.runInNewContext(fs.readFileSync("data/word-readings.js", "utf8"), sandbox);
  const { wordReadings, wholeReadings, splitReading } = sandbox.window.RaumeStudy.data;
  const unsplit = new Set();
  // Readings a kanji has in these words only, checked by hand and left off
  // its row.
  const onlyIn = { 立: ["りっ", "りつ"], 北: ["ほく", "ほっ"], 読: ["どく"], 四: ["よ"], 小: ["こ", "お"], 子: ["す"], 六: ["むい"], 七: ["なの"], 八: ["よう"],
    左: ["さ"], 右: ["ゆう"], 風: ["ふ"], 家: ["や"], 花: ["か"], 上: ["うわ"], 自: ["し"], 千: ["ち"], 古: ["ご"], 後: ["こう"], 間: ["げん"] };
  for (const [word, list] of Object.entries(wordReadings)) for (const split of [].concat(list)) {
    const parts = split.split(" ");
    if (parts.length !== [...word].length || parts.some(p => !p)) unsplit.add(word + " " + split);
    else [...word].forEach((k, n) => {
      if (!kanjiRows[k]) return;
      checked++;
      if (!fits(parts[n], kanjiRows[k]) && !(special[k] || []).concat(onlyIn[k] || []).includes(parts[n])) missing.add(k + " " + parts[n] + " (" + word + ")");
    });
  }
  for (const row of tableList.flatMap(t => t.rows)) {
    for (const seg of [row.jp].concat((row.forms || []).map(f => f.jp)).flat()) {
      if (!seg || !seg.kanji || [...seg.kanji].length < 2) continue;
      if (!splitReading(seg.kanji, seg.reading) && !wholeReadings.includes(seg.kanji) && !wholeReadings.includes(seg.kanji + "|" + seg.reading)) unsplit.add(seg.kanji + " " + seg.reading + " (" + row.id + ")");
    }
  }
  // A word read only as a whole is never split too.
  for (const word of wholeReadings) if (!word.includes("|") && wordReadings[word]) unsplit.add(word + " (listed whole and split)");
  if (unsplit.size) { console.error("Word reading validation failed: not split kanji by kanji in data/word-readings.js: " + [...unsplit].join(", ") + "."); process.exit(1); }
  if (missing.size) { console.error("Kanji reading validation failed: a word reads a kanji in a way its row doesn't list: " + [...missing].join(", ") + "."); process.exit(1); }
  console.log("Kanji reading validation passed: " + checked + " readings in words, each listed on its kanji.");
}
