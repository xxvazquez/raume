// The Sentences table's content report (docs/sentence-checks.md): how many
// sentences hold each status, what's stale, and what a person still has to
// look at. It only reads -- evidence is written by hand.
//
//   node scripts/sentence-report.js            the report
//   node scripts/sentence-report.js --tatoeba  plus source candidates, from the
//                                              exports in private-notes/tatoeba/
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");
const C = require("./sentence-checks.js");

const ROOT = path.join(__dirname, "..");
const dom = new JSDOM("<!doctype html><body></body>", { runScripts: "outside-only" });
const w = dom.window;
const manifest = fs.readFileSync(path.join(ROOT, "audio/manifest.json"), "utf8");
w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(manifest)) });
["data/vocabulary.js", "data/grammar.js", "js/config.js", "js/shared.js", "js/vocab/kana-romaji.js", "js/vocab/table-custom.js",
  "js/vocab/custom-vocab.js", "js/vocab/word-edits.js", "js/flashcards/store.js", "js/flashcards/vocab-index.js", "js/journal.js"]
  .forEach(f => w.eval(fs.readFileSync(path.join(ROOT, f), "utf8")));

const R = w.RaumeStudy;
const all = R.data.vocabularyTables.flatMap(t => t.rows), byWord = Object.fromEntries(all.map(r => [r.id, r]));
const rows = R.data.vocabularyTables.filter(t => t.tableClass === "vocab-sentences").flatMap(t => t.rows);
const byId = Object.fromEntries(rows.map(r => [r.id, r]));
const points = Object.fromEntries(R.data.grammar.points.map(p => [p.id, p]));
const ctx = { K: C.loadKanaRomaji(), points };
const evidence = C.loadEvidence();
const stale = new Set(C.staleEvidence(evidence, byId));
const holds = (id, kind) => !!(evidence[id] && evidence[id][kind]) && !stale.has(id + " " + kind);

// A level the word finder reads differently: the sentence's level is its
// hardest word's, but the finder misses forms it doesn't know (てる, だから),
// so a difference is a question for review, never a failure.
const finder = R.journal.__testHooks;
function levelQuestion(row) {
  const plain = C.plainOf(row);
  const words = finder.foundIn(plain).map(f => ({ w: plain.substr(f.at, f.len), ls: f.ids.map(id => byWord[id] && byWord[id].jlpt) }));
  const sure = words.filter(x => x.ls.length === 1 && x.ls[0]).map(x => x.ls[0]);
  const said = sure.length ? Math.min(...sure) : null;
  if (said === row.jlpt) return null;
  const hard = words.filter(x => x.ls.length === 1 && x.ls[0] && x.ls[0] < 5).map(x => x.w + " N" + x.ls[0]);
  return "N" + row.jlpt + ", its words read as " + (said ? "N" + said : "no level") + (hard.length ? " (" + hard.join(", ") + ")" : "");
}

function tatoebaCandidates() {
  const dir = path.join(ROOT, "private-notes/tatoeba");
  const file = f => path.join(dir, f);
  if (!fs.existsSync(file("jpn_sentences_detailed.tsv")) || !fs.existsSync(file("user_languages.csv"))) return null;
  const native = new Set();
  fs.readFileSync(file("user_languages.csv"), "utf8").split("\n").forEach(l => {
    const [lang, level, user] = l.split("\t");
    if (lang === "jpn" && level === "5") native.add(user);
  });
  const norm = s => s.normalize("NFKC").replace(/[\s、。．，,.!?！？…「」]/g, "");
  const end = s => s.normalize("NFKC").replace(/[。！？!?]$/, "");
  const want = {};
  rows.forEach(r => { (want[norm(C.plainOf(r))] = want[norm(C.plainOf(r))] || []).push(r); });
  const out = [];
  fs.readFileSync(file("jpn_sentences_detailed.tsv"), "utf8").split("\n").forEach(l => {
    const [id, , text, owner] = l.split("\t");
    const hit = text && want[norm(text)];
    if (!hit) return;
    hit.forEach(r => {
      if (holds(r.id, "attested")) return;
      const why = owner === "\\N" ? "orphan" : !native.has(owner) ? "owner hasn't declared native Japanese" : null;
      const exact = end(text) === end(C.plainOf(r));
      out.push(r.id + " ~ tatoeba " + id + ": " + (why ? "not eligible, " + why : !exact ? "not exact (punctuation differs), so not attested" : "eligible -- check it's approved, then record it"));
    });
  });
  return out;
}

const list = (title, items) => {
  console.log("\n" + title + " (" + items.length + ")");
  items.forEach(x => console.log("  " + x));
};

R.shared.speech.audioReady().then(() => {
  const failing = rows.map(r => [r.id, C.problems(r, ctx)]).filter(x => x[1].length).map(x => x[0] + ": " + x[1].join("; "))
    .concat(C.duplicates(rows));
  const machine = rows.length - new Set(failing.map(f => f.split(/[: ]/)[0])).size;
  const reviewed = rows.filter(r => holds(r.id, "reviewed")), attested = rows.filter(r => holds(r.id, "attested"));
  console.log("Sentences: " + rows.length);
  console.log("  Machine checked   " + machine);
  console.log("  Reviewed here     " + reviewed.length);
  console.log("  Source-attested   " + attested.length + "  (exact match, contributor declares native Japanese)");
  console.log("  Both              " + reviewed.filter(r => holds(r.id, "attested")).length);
  list("Failing a machine check", failing);
  list("Stale evidence: the sentence changed since", [...stale]);
  list("Level to review", rows.map(r => [r.id, levelQuestion(r)]).filter(x => x[1]).map(x => x[0] + " " + C.plainOf(byId[x[0]]) + " -- " + x[1]));
  list("Not reviewed here yet", rows.filter(r => !holds(r.id, "reviewed")).map(r => r.id));
  list("No recording of its own (not a content fault)", rows.filter(r => R.shared.speech.hasClip(R.vocab && R.vocab.jpSpokenOf ? R.vocab.jpSpokenOf(r.jp) : C.readingOf(r)) !== true && R.shared.speech.hasClip(C.plainOf(r)) !== true).map(r => r.id));
  if (process.argv.includes("--tatoeba")) {
    const c = tatoebaCandidates();
    if (c) list("Tatoeba candidates, not recorded", c);
    else console.log("\nTatoeba: no exports in private-notes/tatoeba/.");
  }
});
