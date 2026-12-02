// Deploy-time: drop the comments from css/site.css.
//
// Run by .github/workflows/pages.yml before stamp-asset-versions.js (so the
// stamped hash is the served file's). The source keeps every comment; the
// deployed copy loses them -- over a quarter of the file, about half of it
// gzipped, and all of it parsed before the first paint. A checkout is never
// touched (the workflow runs this on its own fresh clone).
//
//   node scripts/strip-css-comments.js        strips css/site.css in place
const fs = require("fs");
const path = require("path");

// Pure: CSS source -> the same CSS without /* comments */. Quoted strings are
// copied as they are, so a "/*" inside one stays; lines a comment leaves
// empty go too.
function strip(css) {
  let out = "";
  for (let i = 0; i < css.length; ) {
    const ch = css[i];
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== ch) j += css[j] === "\\" ? 2 : 1;
      out += css.slice(i, j + 1);
      i = j + 1;
    } else if (ch === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      if (end === -1) throw new Error("unclosed comment at " + i);
      i = end + 2;
    } else {
      out += ch;
      i++;
    }
  }
  return out.replace(/[ \t]+$/gm, "").replace(/\n{2,}/g, "\n");
}

module.exports = { strip };

if (require.main === module) {
  const file = path.resolve(__dirname, "..", "css/site.css");
  const before = fs.readFileSync(file, "utf8");
  const after = strip(before);
  fs.writeFileSync(file, after);
  console.log("css/site.css: " + before.length + " -> " + after.length + " bytes.");
}
