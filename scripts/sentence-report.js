// The Sentences table's content report (docs/sentence-checks.md): how many
// sentences hold each status, what's stale, and what a person still has to
// look at. It only reads -- evidence is written by hand.
//
//   node scripts/sentence-report.js            the report
//   node scripts/sentence-report.js --tatoeba  plus source candidates, from the
//                                              exports in private-notes/tatoeba/
const fs = require("fs");
const path = require("path");
const C = require("./sentence-checks.js");

const ROOT = path.join(__dirname, "..");
const R = C.loadApp();
const rows = R.data.vocabularyTables.filter(t => t.tableClass === "vocab-sentences").flatMap(t => t.rows);
const byId = Object.fromEntries(rows.map(r => [r.id, r]));
const points = Object.fromEntries(R.data.grammar.points.map(p => [p.id, p]));
const ctx = { K: C.loadKanaRomaji(), points };
const evidence = C.loadEvidence();
const stale = new Set(C.staleEvidence(evidence, byId));
const holds = (id, kind) => !!(evidence[id] && evidence[id][kind]) && !stale.has(id + " " + kind);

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
  const questions = rows.map(r => [r.id, C.levelQuestion(r, R)]).filter(x => x[1]);
  list("Level to review", questions.filter(x => !C.LEVEL_SETTLED[x[0]]).map(x => x[0] + " " + C.plainOf(byId[x[0]]) + " -- " + x[1]));
  list("Level settled by hand", questions.filter(x => C.LEVEL_SETTLED[x[0]]).map(x => x[0] + " " + C.plainOf(byId[x[0]]) + " -- " + C.LEVEL_SETTLED[x[0]]));
  list("Assessed, with something unresolved", rows.filter(r => holds(r.id, "assessed")).map(r => {
    const x = evidence[r.id].assessed;
    return r.id + " " + C.plainOf(r) + " -- " + C.CHECKLIST.filter(c => x.results[c] !== "pass").map(c => c + " " + x.results[c]).join(", ") + ". " + x.notes;
  }));
  list("Not reviewed here yet", rows.filter(r => !holds(r.id, "reviewed")).map(r => r.id));
  list("No recording of its own (not a content fault)", rows.filter(r => R.shared.speech.hasClip(R.vocab && R.vocab.jpSpokenOf ? R.vocab.jpSpokenOf(r.jp) : C.readingOf(r)) !== true && R.shared.speech.hasClip(C.plainOf(r)) !== true).map(r => r.id));
  if (process.argv.includes("--tatoeba")) {
    const c = tatoebaCandidates();
    if (c) list("Tatoeba candidates, not recorded", c);
    else console.log("\nTatoeba: no exports in private-notes/tatoeba/.");
  }
});
