// The sentence content checks (scripts/sentence-checks.js) catch what they
// claim to, on rows made wrong on purpose, and the evidence file holds only
// provenance that still fits its sentences.
const vm = require("vm");
const fs = require("fs");
const C = require("./sentence-checks.js");

let failed = 0;
const check = (name, ok) => { console.log((ok ? "ok   " : "FAIL ") + name); if (!ok) failed++; };

const box = { window: {} };
vm.runInNewContext(fs.readFileSync("data/vocabulary.js", "utf8"), box);
vm.runInNewContext(fs.readFileSync("data/grammar.js", "utf8"), box);
const D = box.window.RaumeStudy.data;
const rows = D.vocabularyTables.filter(t => t.tableClass === "vocab-sentences").flatMap(t => t.rows);
const byId = Object.fromEntries(rows.map(r => [r.id, r]));
const ctx = { K: C.loadKanaRomaji(), points: Object.fromEntries(D.grammar.points.map(p => [p.id, p])) };
const copy = o => JSON.parse(JSON.stringify(o));
const with_ = (id, change) => { const r = copy(byId[id]); change(r); return C.problems(r, ctx); };
const has = (list, text) => list.some(p => p.includes(text));

check("every sentence passes as it is", rows.every(r => C.problems(r, ctx).length === 0) && C.duplicates(rows).length === 0);
check("romaji that says another sound fails", has(with_("v1106", r => { r.romaji = "Oshigoto wa nani desu ka."; }), "romaji"));
const longRow = rows.find(r => /ō/.test(r.romaji));
check("...and a short vowel for a long one", C.romajiProblem(Object.assign(copy(longRow), { romaji: longRow.romaji.replace("ō", "o") }), ctx.K) !== null);
check("は, へ and を read wa, e and o (には too)", C.romajiProblem(byId.v1277, ctx.K) === null && C.romajiProblem(byId.v1106, ctx.K) === null);
check("a particle tile left unmarked fails", has(with_("v1106", r => { r.jp = r.jp.map(s => s.p === "は" ? { text: "は" } : s); }), "particle は"));
check("に in 一緒に and 本当に isn't a particle", C.particleProblems(byId.v1230).length === 0 && C.particleProblems(byId.v1271).length === 0);
check("romaji ending otherwise than the Japanese fails", has(with_("v1106", r => { r.romaji = r.romaji.replace(/\.$/, "?"); }), "romaji doesn't end"));
check("a Japanese question with no English question mark fails", has(with_("v1201", r => { r.english = r.english.replace(/\?$/, "."); }), "question"));
check("tiles that don't spell the sentence fail", has(with_("v1106", r => { r.tiles = r.tiles.slice(1); }), "tiles"));
check("a sentence's grammar point never sets its level: N5 words under an N4 point pass", !with_("v1106", r => { r.grammar = D.grammar.points.find(p => p.level === 4).id; }).length);
check("the same Japanese twice is a duplicate, whatever its punctuation", C.duplicates([byId.v1106, Object.assign(copy(byId.v1106), { id: "v9999", english: "Another." })]).length === 1);

const ev = C.loadEvidence();
check("the evidence file has nothing it may not keep, and none is stale", C.evidenceProblems(ev, byId).length === 0 && C.staleEvidence(ev, byId).length === 0);
check("...and no Japanese: a source's sentence is never copied", !/[ぁ-ゖァ-ヺ一-龯]/.test(fs.readFileSync(C.EVIDENCE_FILE, "utf8")));
const edited = Object.assign({}, byId, { v1106: Object.assign(copy(byId.v1106), { english: "What is your job?" }) });
const one = { v1106: { reviewed: { date: "2026-12-18", fingerprint: C.fingerprint(byId.v1106, "reviewed"), checklist: C.CHECKLIST.slice(), notes: "" } } };
check("editing a sentence makes its review stale", C.staleEvidence(one, byId).length === 0 && C.staleEvidence(one, edited).join() === "v1106 reviewed");
const att = id => copy(ev[id] ? ev[id].attested : Object.values(ev)[0].attested);
const bad = (change, text) => { const a = att("v1106"); change(a); return has(C.evidenceProblems({ v1106: { attested: a } }, byId), text); };
check("an attestation keeping the source's text is refused", bad(a => { a.text = "x"; }, "may not keep"));
check("...one whose owner isn't level 5 is refused", bad(a => { a.ownerLevel = 4; }, "native"));
check("...one from an unapproved sentence is refused", bad(a => { a.approved = false; }, "approved"));
check("...and anything but an exact match is refused", bad(a => { a.match = "one-swap"; }, "exact"));
check("a review missing a checklist item is refused", has(C.evidenceProblems({ v1106: { reviewed: Object.assign({}, one.v1106.reviewed, { checklist: C.CHECKLIST.slice(1) }) } }, byId), "checklist"));
const assessed = (change, extra) => {
  const x = { date: "2026-12-18", fingerprint: C.fingerprint(byId.v1106, "assessed"), results: Object.fromEntries(C.CHECKLIST.map((c, i) => [c, i ? "pass" : "fail"])), notes: "Open." };
  change(x);
  return C.evidenceProblems({ v1106: Object.assign({ assessed: x }, extra) }, byId);
};
check("an assessment with an item failed is kept, apart from reviews", assessed(() => {}).length === 0);
check("...one that skips an item, passes them all or sits beside a review is refused", has(assessed(x => { delete x.results["natural-words"]; }), "whole checklist") &&
  has(assessed(x => { x.results["grammar-fits-point"] = "pass"; }), "belongs in reviewed") && has(assessed(() => {}, one.v1106), "keep one"));

// Levels: a sentence is its hardest word's level. The 27 set right on
// 2026-12-18 read so, and every level settled by hand is still one the word
// finder reads otherwise (else its note is stale).
const R = C.loadApp();
const appRows = Object.fromEntries(R.data.vocabularyTables.flatMap(t => t.rows).map(r => [r.id, r]));
const fixed = "v1108 v1110 v1137 v1199 v1227 v1232 v1242 v1246 v1291 v1292 v1296 v1299 v1114 v1131 v1146 v1147 v1152 v1160 v1173 v1177 v1201 v1202 v1206 v1225 v1268 v1290 v1298".split(" ");
check("the 27 corrected sentences take their hardest word's level", fixed.every(id => C.levelQuestion(appRows[id], R) === null));
check("...an N4 word makes a sentence N4, and N4 grammar alone doesn't", appRows.v1108.jlpt === 4 && appRows.v1201.jlpt === 5);
check("every level settled by hand is one the word finder still reads otherwise", Object.keys(C.LEVEL_SETTLED).every(id => C.levelQuestion(appRows[id], R) !== null));

console.log(failed ? failed + " sentence check(s) failed." : "Sentence checks test passed.");
process.exit(failed ? 1 : 0);
