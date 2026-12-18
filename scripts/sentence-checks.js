// The Sentences table's content checks (docs/sentence-checks.md): the rules a
// machine can decide for every sentence, and the shape of the evidence file
// (docs/sentence-evidence.json) that records what only a person or a source
// can say. Shared by validate-vocabulary.js (which fails on a broken rule),
// sentence-report.js and sentence-checks-test.js. Nothing here ever writes
// evidence: Reviewed here and Source-attested are set by hand.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const EVIDENCE_FILE = path.join(ROOT, "docs", "sentence-evidence.json");

// The romaji layer's own transliterator and fold (js/vocab/kana-romaji.js),
// so the check and the app agree on what a spelling means.
function loadKanaRomaji() {
  const box = { window: { RaumeStudy: { shared: { composeText: s => s } } } };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "js/vocab/kana-romaji.js"), "utf8"), box);
  return box.window.RaumeStudy.kanaRomaji;
}

const plainOf = row => row.jp.map(s => s.kanji || s.text || s.p || "").join("");
const readingOf = row => row.jp.map(s => s.reading || s.text || s.p || "").join("");

// A particle is said, not spelt: は wa, へ e, を o -- in には, では, とは too.
const SAID = { "は": "わ", "へ": "え", "を": "お" };
function spokenKana(row) {
  return row.jp.map(s => {
    if (s.p) return s.p.slice(0, -1) + (SAID[s.p.slice(-1)] || s.p.slice(-1));
    return s.reading || s.text || "";
  }).join("").replace(/[^ぁ-ゖァ-ヺー]/g, "");
}

// The romaji says the furigana: the same sounds and the same lengths. Long
// vowels may be a macron or doubled (ō = oo = ou, ē = ee), ん before a vowel
// takes an apostrophe or not, spaces and capitals don't count.
function romajiProblem(row, K) {
  const want = K.foldRomaji(K.toRomaji(spokenKana(row)), true);
  const got = K.foldRomaji(row.romaji.replace(/[^A-Za-zāīūēōĀĪŪĒŌ'’\s-]/g, ""), true);
  return want === got ? null : "romaji doesn't say the furigana: expected " + want + ", got " + got;
}

// A tile that is one of these alone is a particle and must be marked { p }.
const PARTICLES = new Set(["は", "が", "を", "に", "で", "へ", "と", "も", "から", "まで", "より", "の", "か", "ね", "よ", "や", "には", "では", "にも", "でも", "けど"]);
// ...unless it isn't one there: に making an adverb (一緒に, 本当に), でも
// opening an utterance ("but"), から after a て-form (〜てから, the sequence
// pattern, written as one piece).
const ADVERB_NI = new Set(["一緒", "本当"]);
const PUNCT = /[、。！？…]/;
function notAParticle(core, prev) {
  if (core === "に" && ADVERB_NI.has(prev)) return true;
  if (core === "でも" && (!prev || /[。！？]$/.test(prev))) return true;
  if (core === "から" && /[てで]$/.test(prev || "")) return true;
  return false;
}
function particleProblems(row) {
  const at = [];
  row.jp.forEach(s => { for (const c of (s.kanji || s.text || s.p || "")) at.push([s, c]); });
  const out = [];
  let pos = 0;
  row.tiles.forEach((tile, i) => {
    const segs = at.slice(pos, pos + tile.length).filter(([, c]) => !PUNCT.test(c));
    pos += tile.length;
    const core = tile.replace(/[、。！？…]+$/, ""), prev = i ? row.tiles[i - 1] : "";
    if (PARTICLES.has(core) && !notAParticle(core, prev) && !segs.every(([s]) => s.p)) out.push("particle " + core + " (tile " + (i + 1) + ") isn't marked");
  });
  return out;
}

const END = { "。": ".", "！": "!", "？": "?", "…": "…" };
function formatProblems(row) {
  const jp = plainOf(row), end = jp.slice(-1), out = [];
  if (!END[end]) out.push("the Japanese doesn't end with 。！？ or …");
  if (/\s/.test(jp)) out.push("the Japanese has a space");
  if (/[!-/:-@[-`{-~]/.test(jp)) out.push("the Japanese has ASCII punctuation");
  if (END[end] && row.romaji.slice(-1) !== END[end]) out.push("the romaji doesn't end as the Japanese does (" + END[end] + ")");
  if (!/^["'A-ZĀĪŪĒŌ]/.test(row.romaji)) out.push("the romaji doesn't start with a capital");
  if (!/^["'A-Z0-9]/.test(row.english)) out.push("the English doesn't start with a capital");
  if (!/[.!?…]["']?$/.test(row.english)) out.push("the English doesn't end with . ! ? or …");
  if (end === "？" && !/\?["']?$/.test(row.english)) out.push("a question in Japanese isn't one in English");
  [["romaji", row.romaji], ["English", row.english]].forEach(([name, s]) => {
    if (/\s{2}|^\s|\s$/.test(s)) out.push("the " + name + " has a stray space");
    if (/[ぁ-ゖァ-ヺ一-龯]/.test(s)) out.push("the " + name + " has Japanese in it");
  });
  if (row.tiles.join("").replace(/\s/g, "") !== jp) out.push("the tiles don't spell the sentence");
  return out;
}

// Every rule above, for one sentence: a list of what's wrong, empty when
// it's Machine checked.
function problems(row, ctx) {
  const out = [];
  if (row.jlpt !== 5 && row.jlpt !== 4) out.push("level isn't N5 or N4");
  const point = ctx.points[row.grammar];
  if (!point) out.push("no known grammar point");
  if (!Array.isArray(row.tiles) || !row.tiles.length) return out.concat("no tiles");
  const r = romajiProblem(row, ctx.K);
  if (r) out.push(r);
  return out.concat(particleProblems(row), formatProblems(row));
}

// The same sentence twice: Japanese read without its punctuation, or the
// same English.
function duplicates(rows) {
  const out = [], seen = { jp: {}, en: {} };
  rows.forEach(row => {
    const jp = plainOf(row).replace(/[、。！？…]/g, ""), en = row.english.toLowerCase().replace(/[^a-z0-9' ]/g, "");
    if (seen.jp[jp]) out.push(row.id + " repeats " + seen.jp[jp] + "'s Japanese");
    if (seen.en[en]) out.push(row.id + " repeats " + seen.en[en] + "'s English");
    seen.jp[jp] = seen.jp[jp] || row.id;
    seen.en[en] = seen.en[en] || row.id;
  });
  return out;
}

// A fingerprint ties evidence to the sentence as it was: a review covers
// everything shown and taught (Japanese with readings and particles, romaji,
// English and its note, grammar point, level, tiles); an attestation only
// the Japanese text a source was matched on.
const sha = s => crypto.createHash("sha256").update(s).digest("hex").slice(0, 16);
function fingerprint(row, kind) {
  if (kind === "attested") return sha(plainOf(row));
  return sha(JSON.stringify([row.jp, row.romaji, row.english, row.enNote || "", row.grammar, row.jlpt, row.tiles]));
}

const CHECKLIST = ["grammar-fits-point", "natural-words", "consistent-politeness", "faithful-english", "level-right", "readings-right"];
// Assessed is the whole checklist gone through without passing: each item's
// result, and what's unresolved in the notes. It never counts as reviewed.
const RESULTS = ["pass", "fail", "unsure"];
const DATE = /^\d{4}-\d{2}-\d{2}$/, HEX = /^[0-9a-f]{16}$/;
const FIELDS = {
  reviewed: ["date", "fingerprint", "checklist", "notes"],
  assessed: ["date", "fingerprint", "results", "notes"],
  attested: ["source", "sentence", "owner", "ownerLevel", "approved", "licence", "match", "export", "checked", "fingerprint"]
};

// The evidence file's shape. Only provenance is kept: a Tatoeba sentence is
// its id, owner and licence -- never its text.
function evidenceProblems(evidence, byId) {
  const out = [];
  Object.keys(evidence).forEach(id => {
    const e = evidence[id], say = msg => out.push(id + ": " + msg);
    if (!byId[id]) { say("no such sentence"); return; }
    Object.keys(e).forEach(kind => {
      const x = e[kind];
      if (!FIELDS[kind]) { say("unknown evidence " + kind); return; }
      Object.keys(x).forEach(k => { if (!FIELDS[kind].includes(k)) say(kind + " has a field it may not keep: " + k); });
      if (!HEX.test(x.fingerprint || "")) say(kind + " has no fingerprint");
      if (kind === "reviewed") {
        if (!DATE.test(x.date || "")) say("reviewed has no date");
        if (!Array.isArray(x.checklist) || CHECKLIST.some(c => !x.checklist.includes(c)) || x.checklist.some(c => !CHECKLIST.includes(c))) say("reviewed doesn't pass the whole checklist");
      } else if (kind === "assessed") {
        const r = x.results || {};
        if (!DATE.test(x.date || "")) say("assessed has no date");
        if (CHECKLIST.some(c => !RESULTS.includes(r[c])) || Object.keys(r).some(c => !CHECKLIST.includes(c))) say("assessed doesn't answer the whole checklist");
        else if (CHECKLIST.every(c => r[c] === "pass")) say("assessed passes every item, so it belongs in reviewed");
        if (!x.notes) say("assessed doesn't say what's unresolved");
        if (e.reviewed) say("both reviewed and assessed: keep one");
      } else {
        if (x.source !== "tatoeba") say("attested names no known source");
        if (!Number.isInteger(x.sentence) || x.sentence <= 0) say("attested has no source sentence id");
        if (!x.owner || typeof x.owner !== "string") say("attested has no owner");
        if (x.ownerLevel !== 5) say("attested owner hasn't declared native Japanese (level 5)");
        if (x.approved !== true) say("attested source sentence isn't approved");
        if (!x.licence) say("attested has no licence");
        if (x.match !== "exact") say("attested match isn't exact");
        if (!DATE.test(x.export || "") || !DATE.test(x.checked || "")) say("attested has no export or checked date");
      }
    });
  });
  return out;
}

// Evidence that no longer fits its sentence: it was edited since.
function staleEvidence(evidence, byId) {
  const out = [];
  Object.keys(evidence).forEach(id => {
    if (!byId[id]) return;
    Object.keys(evidence[id]).forEach(kind => {
      if (FIELDS[kind] && evidence[id][kind].fingerprint !== fingerprint(byId[id], kind)) out.push(id + " " + kind);
    });
  });
  return out;
}

// A sentence's level is its hardest word's (its grammar doesn't count). The
// Journal's word finder reads the words; it misses numbers, unlisted words and
// some forms, so a sentence it reads otherwise is a question for a person --
// unless it's settled here, with the reason. Needs the app's own files, in
// jsdom (a dev dependency): loadApp.
const LEVEL_SETTLED = {
  v1111: "numbers and 歳 are N5; the finder doesn't read numbers",
  v1151: "numbers and 円 are N5; the finder doesn't read numbers",
  v1256: "エアコン is on no list, つける is N5",
  v1166: "〜目 (-th) is N4 in the lists; the finder misses 二つ目",
  v1295: "undecided: 助かる is N3 in the lists, with no raume row",
  v1262: "undecided: あんまり is N3 in the lists, the casual form of あまり (N5)"
};
function loadApp() {
  const { JSDOM } = require("jsdom");
  const w = new JSDOM("<!doctype html><body></body>", { runScripts: "outside-only" }).window;
  const manifest = fs.readFileSync(path.join(ROOT, "audio/manifest.json"), "utf8");
  w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(manifest)) });
  ["data/vocabulary.js", "data/grammar.js", "js/config.js", "js/shared.js", "js/vocab/kana-romaji.js", "js/vocab/table-custom.js",
    "js/vocab/custom-vocab.js", "js/vocab/word-edits.js", "js/flashcards/store.js", "js/flashcards/vocab-index.js", "js/journal.js"]
    .forEach(f => w.eval(fs.readFileSync(path.join(ROOT, f), "utf8")));
  return w.RaumeStudy;
}
function levelQuestion(row, R) {
  if (!R._byWord) R._byWord = Object.fromEntries(R.data.vocabularyTables.flatMap(t => t.rows).map(r => [r.id, r]));
  const plain = plainOf(row);
  const words = R.journal.__testHooks.foundIn(plain).map(f => ({ w: plain.substr(f.at, f.len), ls: f.ids.map(id => R._byWord[id] && R._byWord[id].jlpt) }));
  const sure = words.filter(x => x.ls.length === 1 && x.ls[0]).map(x => x.ls[0]);
  const said = sure.length ? Math.min(...sure) : null;
  if (said === row.jlpt) return null;
  const hard = words.filter(x => x.ls.length === 1 && x.ls[0] && x.ls[0] < 5).map(x => x.w + " N" + x.ls[0]);
  return "N" + row.jlpt + ", its words read as " + (said ? "N" + said : "no level") + (hard.length ? " (" + hard.join(", ") + ")" : "");
}

function loadEvidence(file) {
  return JSON.parse(fs.readFileSync(file || EVIDENCE_FILE, "utf8"));
}

module.exports = {
  loadKanaRomaji, plainOf, readingOf, spokenKana, romajiProblem, particleProblems, formatProblems, problems, duplicates,
  fingerprint, evidenceProblems, staleEvidence, loadEvidence, CHECKLIST, EVIDENCE_FILE, LEVEL_SETTLED, loadApp, levelQuestion
};
