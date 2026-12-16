#!/usr/bin/env node
// Checks an import file (japanese, romaji, english[, lessons][, N5] -- tabs or
// commas, as Customise › Import takes it) against raume's own tables, the
// same way the import does: every word should be there, written,
// translated and romanised the same, so a class table's copy and raume's
// row stay one word. Lists each difference and exits 1 if there are any.
//   node scripts/check-import.js my-words.tsv
const fs = require("fs");
const path = require("path");
const { JSDOM, VirtualConsole, requestInterceptor } = require("jsdom");

const file = process.argv[2];
if (!file) { console.error("Usage: node scripts/check-import.js <file>"); process.exit(2); }
const text = fs.readFileSync(file, "utf8");

const ORIGIN = "http://raume.test/";
const root = path.resolve(__dirname, "..");
const serve = requestInterceptor(request => {
  const u = new URL(request.url);
  const f = path.join(root, decodeURIComponent(u.pathname));
  if (u.origin + "/" !== ORIGIN || !f.startsWith(root + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return new Response("", { status: 404 });
  const type = { ".js": "text/javascript", ".css": "text/css", ".json": "application/json" }[path.extname(f)] || "application/octet-stream";
  return new Response(fs.readFileSync(f), { headers: { "Content-Type": type } });
});
const dom = new JSDOM(fs.readFileSync(path.join(root, "index.html")), {
  url: ORIGIN + "index.html", runScripts: "dangerously", pretendToBeVisual: true,
  resources: { interceptors: [serve] }, virtualConsole: new VirtualConsole(),
  beforeParse(window) { window.RaumeStudy = { config: { url: "", anonKey: "" } }; }
});
dom.window.addEventListener("load", () => {
  const cv = dom.window.RaumeStudy.customVocab;
  const res = cv.parseImport(text);
  let problems = 0;
  res.skipped.forEach(s => { problems++; console.log("line " + s.line + ": skipped -- " + s.reason + "\n  " + s.raw); });
  cv.compareWithBuiltIn(res.rows).forEach((notes, i) => {
    if (!notes.length) return;
    problems++;
    console.log("line " + res.rows[i].line + ": " + notes.join("; ") + "\n  " + res.rows[i].raw);
  });
  console.log(res.rows.length + " words read, " + problems + (problems === 1 ? " to fix." : " to fix."));
  process.exit(problems ? 1 : 0);
});
