// Service-worker offline test.
//
// jsdom has no Service Worker implementation, so this drives sw.js directly in
// a hand-rolled Worker global scope (fake `self` + Cache API, filesystem-backed
// `fetch`). It verifies the guarantee the PWA relies on:
//
//   fresh install -> SW precaches the versioned first-party shell
//   -> go offline -> the reference page and the Flashcards path still load
//   -> a redeploy (new ?v=) drops the old cache and does NOT serve it stale
//   -> with per-file content hashes stamped (scripts/stamp-asset-versions.js),
//      a redeploy downloads only the files that changed.
//
// No network; jsdom only for the page side of a session's recordings. Direct file:// use does not involve a
// service worker at all and is verified separately (manually, in a browser).
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const ORIGIN = "https://raume.test";
const SCOPE = ORIGIN + "/";
const SW_SOURCE = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");

let failures = 0;
function check(label, cond) {
  if (cond) console.log("  ok  " + label);
  else { console.error("  FAIL " + label); failures++; }
}

function resolveUrl(u) { return new URL(u, SCOPE).href; }

// Map an absolute request URL back to a file on disk (query string ignored for
// resolution only -- the cache still keys on the full URL). "/" -> index.html.
function fileFor(absUrl) {
  const p = new URL(absUrl).pathname.replace(/^\//, "");
  return path.join(ROOT, p === "" ? "index.html" : p);
}

// --- Fake Response -------------------------------------------------------
function makeResponse(body, ok) {
  return {
    ok: ok !== false,
    _body: body,
    clone() { return makeResponse(body, ok); },
    async text() { return body; },
  };
}

// --- Fake fetch (offline flag flips it to reject) -----------------------
let online = true;
// A connection that never answers (weak signal): requests just hang.
let hanging = false;
let fetched = [];
const audioFetches = [];
// Files whose bytes a test pretends changed: served with this suffix.
const edited = new Set();
async function fakeFetch(input) {
  const url = typeof input === "string" ? resolveUrl(input) : input.url;
  if (!online) throw new Error("offline");
  if (hanging) return new Promise(() => {});
  fetched.push(url);
  const file = fileFor(url);
  // Pronunciation clips are real Responses (the worker slices byte ranges
  // out of them); asking for a range here would be a 206 the Cache API
  // refuses, so the worker must never send one.
  if (/\/audio\/.+\.mp3$/.test(url)) {
    audioFetches.push({ url, range: input && input.headers && input.headers.get ? input.headers.get("range") : null });
    return fs.existsSync(file) ? new Response(fs.readFileSync(file), { status: 200, headers: { "Content-Type": "audio/mpeg" } }) : new Response("", { status: 404 });
  }
  if (!fs.existsSync(file)) return makeResponse("", false);
  const body = fs.readFileSync(file, "utf8");
  return makeResponse(edited.has(path.relative(ROOT, file)) ? body + "\n// edited" : body, true);
}

// --- Fake Cache API ----------------------------------------------------
function keyOf(reqOrUrl) {
  const raw = typeof reqOrUrl === "string" ? reqOrUrl : reqOrUrl.url;
  return resolveUrl(raw);
}
class FakeCache {
  constructor() { this.entries = new Map(); }
  async addAll(urls) {
    for (const u of urls) {
      const res = await fakeFetch(u);
      if (!res.ok) throw new Error("addAll: request failed for " + u);
      this.entries.set(keyOf(u), res);
    }
  }
  async add(u) { await this.addAll([u]); }
  async put(req, res) { this.entries.set(keyOf(req), res); }
  async match(req) { return this.entries.get(keyOf(req)); }
}
class FakeCacheStorage {
  constructor() { this.caches = new Map(); }
  async open(name) {
    if (!this.caches.has(name)) this.caches.set(name, new FakeCache());
    return this.caches.get(name);
  }
  async keys() { return [...this.caches.keys()]; }
  async delete(name) { return this.caches.delete(name); }
  async match(req) {
    for (const cache of this.caches.values()) {
      const hit = await cache.match(req);
      if (hit) return hit;
    }
    return undefined;
  }
}

// --- Load sw.js into a fresh worker scope, sharing one CacheStorage ----
function loadServiceWorker(version, cacheStorage, source) {
  const listeners = {};
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: () => Promise.resolve(),
    clients: { claim: () => Promise.resolve() },
  };
  // Timers run at most 50ms here, so the page-load timeout doesn't slow the test.
  const sandbox = { self, caches: cacheStorage, fetch: fakeFetch, URL, Promise, console, Response,
    setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 50)), clearTimeout };
  vm.runInNewContext((source || SW_SOURCE).replace(/__CACHEBUST__/g, version), sandbox);

  function dispatch(type, event) {
    const fn = listeners[type];
    if (!fn) return event;
    fn(event);
    return event;
  }
  return {
    async install() {
      const waits = [];
      dispatch("install", { waitUntil: (p) => waits.push(p) });
      await Promise.all(waits);
    },
    async activate() {
      const waits = [];
      dispatch("activate", { waitUntil: (p) => waits.push(p) });
      await Promise.all(waits);
    },
    // Resolves to the served Response, or undefined if the SW either didn't
    // call respondWith or the response it produced rejected (e.g. a cache
    // miss while offline).
    async handleFetch(request) {
      let responded;
      dispatch("fetch", { request, respondWith: (p) => { responded = p; }, waitUntil: () => {} });
      if (responded === undefined) return undefined;
      try { return await responded; } catch (e) { return undefined; }
    },
  };
}

function navRequest() { return { url: SCOPE, mode: "navigate", method: "GET" }; }
function assetRequest(pathWithQuery) { return { url: resolveUrl(pathWithQuery), mode: "cors", method: "GET" }; }

// The versioned first-party shell, exactly as index.html requests it.
const REFERENCE_SHELL = [
  "js/theme-init.js",
  "css/site.css",
  "data/vocabulary.js",
  "data/grammar.js",
  "data/kanji-strokes.js",
  "data/kana-strokes.js",
  "data/word-readings.js",
  "data/kanji-readings.js",
  "data/pitch-accents.js",
  "data/numbers.js",
  "data/jlpt-words.js",
  "audio/manifest.json",
  "js/config.js",
  "js/shared.js",
  "js/pull-refresh.js",
  "js/vocab/kana-romaji.js",
  "js/vocab/icons.js",
  "js/vocab/table-custom.js",
  "js/vocab/kanji-known.js",
  "js/vocab/icon-picker.js",
  "js/vocab/custom-vocab.js",
  "js/vocab/word-edits.js",
  "js/vocab/render.js",
  "js/vocab/interactions.js",
  "js/vocab/kanji-write.js",
  "js/vocab/customize.js",
  "js/sw-register.js",
  "vendor/ts-fsrs.js",
  "vendor/supabase.js",
];
const FLASHCARDS_SHELL = ["js/flashcards/store.js", "js/flashcards/vocab-index.js", "js/flashcards/scheduling.js", "js/flashcards/data-ops.js", "js/flashcards/backup.js", "js/flashcards/puzzle-runs.js", "js/flashcards/write-card.js", "js/flashcards/sentence-card.js", "js/flashcards/quiz.js", "js/flashcards/use-counts.js", "js/flashcards/dashboard.js", "js/flashcards/views.js", "js/flashcards/kana-data.js", "js/flashcards/kana.js", "js/flashcards/how-to-play.js", "js/flashcards/crosswords.js", "js/flashcards/puzzle-pdf.js", "js/flashcards/puzzle-stats.js", "js/flashcards/bootstrap.js"];
// The Notes screen and Report a Problem (load last, beside the reference shell).
const NOTES_SHELL = ["js/journal.js", "js/note-editor.js", "js/notes.js", "js/bug-reports.js"];

async function main() {
  const V1 = "sha-one-0000000000000000000000000000000000";
  const storage = new FakeCacheStorage();

  console.log("The deploy ships everything the worker precaches");
  {
    // pages.yml copies only a fixed list of top-level files and folders into
    // the site; anything the worker precaches outside it would 404 live only.
    const workflow = fs.readFileSync(path.join(ROOT, ".github/workflows/pages.yml"), "utf8");
    const cp = workflow.match(/cp -R ([\s\S]*?) _site\//);
    const shipped = new Set(cp ? cp[1].replace(/\\\n/g, " ").split(/\s+/).filter(Boolean) : []);
    const listed = name => { const m = SW_SOURCE.match(new RegExp("const " + name + " = \\[([\\s\\S]*?)\\];")); return m ? m[1].match(/'[^']*'/g).map(q => q.slice(1, -1)) : []; };
    const tops = [...new Set(listed("UNVERSIONED").concat(listed("VERSIONED")).filter(u => u !== "./").map(u => u.split("/")[0]))];
    const missing = tops.filter(t => !shipped.has(t));
    check("the deploy copies every top-level file and folder in UNVERSIONED and VERSIONED" + (missing.length ? " (missing: " + missing.join(", ") + ")" : ""),
      tops.length > 5 && shipped.size > 5 && !missing.length);
  }

  console.log("Fresh install precaches the versioned shell");
  const sw1 = loadServiceWorker(V1, storage);
  await sw1.install();
  await sw1.activate();

  const cacheNames = await storage.keys();
  check("exactly one cache, named for this version", cacheNames.length === 1 && cacheNames[0] === "raume-" + V1);
  const cache = await storage.open("raume-" + V1);
  check("index.html is precached (unversioned key)", cache.entries.has(resolveUrl("index.html")));
  check("root navigation target is precached", cache.entries.has(resolveUrl("./")));
  check("every maskable/app icon is precached", ["icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-192.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png"].every((i) => cache.entries.has(resolveUrl(i))));
  check("the dedicated favicon is precached (not the master art)", cache.entries.has(resolveUrl("favicon.png")) && !cache.entries.has(resolveUrl("brand/logo.png")));
  check("manifest is precached", cache.entries.has(resolveUrl("manifest.webmanifest")));
  check("the self-hosted Inter font is precached (bare URL)", cache.entries.has(resolveUrl("fonts/InterVariable.woff2")));
  check("the raume logo, light, dark and for print, is precached (bare URL)", ["icons/logo-horizontal.png", "icons/logo-horizontal-dark.png", "icons/logo-vertical.png", "icons/logo-vertical-dark.png", "icons/logo-print.svg"].every((i) => cache.entries.has(resolveUrl(i))));
  REFERENCE_SHELL.concat(FLASHCARDS_SHELL, NOTES_SHELL).forEach((p) => {
    check("precached under its exact ?v= URL: " + p, cache.entries.has(resolveUrl(p + "?v=" + V1)));
    check("NOT precached under a bare (unversioned) URL: " + p, !cache.entries.has(resolveUrl(p)));
  });

  console.log("Offline: the reference page loads from cache");
  online = false;
  const navRes = await sw1.handleFetch(navRequest());
  check("navigation falls back to the cached shell", navRes && (await navRes.text()).includes("<title>raume</title>"));
  online = true; hanging = true;
  const slowNav = await sw1.handleFetch(navRequest());
  hanging = false; online = false;
  check("a network that never answers still opens the cached shell", slowNav && (await slowNav.text()).includes("<title>raume</title>"));
  for (const p of REFERENCE_SHELL) {
    const res = await sw1.handleFetch(assetRequest(p + "?v=" + V1));
    check("offline hit for reference asset: " + p, !!res && typeof (await res.text()) === "string");
  }

  check("the Notes frame page is precached (unversioned key)", cache.entries.has(resolveUrl("notes-frame.html")));
  const frameNav = await sw1.handleFetch({ url: resolveUrl("notes-frame.html"), mode: "navigate", method: "GET" });
  check("offline, the Notes frame opens as itself, never the app shell", !!frameNav && (await frameNav.text()).includes("notes-frame-base"));
  for (const p of NOTES_SHELL) {
    const res = await sw1.handleFetch(assetRequest(p + "?v=" + V1));
    check("offline hit for notes asset: " + p, !!res && (await res.text()).length > 0);
  }

  console.log("Offline: the Flashcards path loads from cache");
  for (const p of FLASHCARDS_SHELL) {
    const res = await sw1.handleFetch(assetRequest(p + "?v=" + V1));
    check("offline hit for flashcards asset: " + p, !!res && (await res.text()).length > 0);
  }

  console.log("Redeploy: new version replaces the old cache, no stale hits");
  online = true;
  const V2 = "sha-two-1111111111111111111111111111111111";
  const sw2 = loadServiceWorker(V2, storage);
  await sw2.install();
  await sw2.activate();
  const namesAfter = await storage.keys();
  check("old deploy's cache is deleted on activate", namesAfter.length === 1 && namesAfter[0] === "raume-" + V2);
  check("new cache holds the new versioned URLs", (await storage.open("raume-" + V2)).entries.has(resolveUrl("js/vocab/render.js?v=" + V2)));

  online = false;
  const staleRes = await sw2.handleFetch(assetRequest("js/vocab/render.js?v=" + V1));
  check("a request for the PREVIOUS ?v= URL misses (no ignoreSearch staleness)", staleRes === undefined);
  const freshRes = await sw2.handleFetch(assetRequest("js/vocab/render.js?v=" + V2));
  check("a request for the CURRENT ?v= URL still hits offline", !!freshRes);

  console.log("Per-file hashes: a redeploy downloads only what changed");
  online = true;
  const { stamp } = require("./stamp-asset-versions.js");
  const INDEX_SOURCE = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const readAsset = (p) => (edited.has(p) ? fs.readFileSync(path.join(ROOT, p), "utf8") + "\n// edited" : fs.readFileSync(path.join(ROOT, p)));
  const deployA = stamp(INDEX_SOURCE, SW_SOURCE, readAsset);
  const pageUrls = (html) => [...html.matchAll(/(?:src|href|content)="([^"]+\?v=[^"]+)"/g)].map((m) => m[1]);
  check("every asset URL the stamped page requests carries a content hash, none the token", pageUrls(deployA.html).length === REFERENCE_SHELL.length + FLASHCARDS_SHELL.length + NOTES_SHELL.length
    && pageUrls(deployA.html).every((u) => /\?v=[0-9a-f]{12}$/.test(u)));
  const H1 = "sha-hash-a000000000000000000000000000000000";
  const swA = loadServiceWorker(H1, storage, deployA.sw);
  await swA.install();
  await swA.activate();
  const cacheA = await storage.open("raume-" + H1);
  check("the worker precaches exactly the URLs the stamped page requests", pageUrls(deployA.html).every((u) => cacheA.entries.has(resolveUrl(u))));

  edited.add("js/vocab/render.js");
  const deployB = stamp(INDEX_SOURCE, SW_SOURCE, readAsset);
  check("editing one file changes only its URL", deployB.versions["js/vocab/render.js"] !== deployA.versions["js/vocab/render.js"]
    && Object.keys(deployA.versions).filter((p) => deployA.versions[p] !== deployB.versions[p]).length === 1);
  fetched = [];
  const H2 = "sha-hash-b111111111111111111111111111111111";
  const swB = loadServiceWorker(H2, storage, deployB.sw);
  await swB.install();
  await swB.activate();
  const versionedFetches = fetched.filter((u) => /\?v=/.test(u));
  check("the next install downloads only the changed file", versionedFetches.length === 1 && versionedFetches[0] === resolveUrl("js/vocab/render.js?v=" + deployB.versions["js/vocab/render.js"]));
  check("...the page itself is always fetched fresh", fetched.includes(resolveUrl("index.html")));
  check("...and the fonts come over from the previous cache", !fetched.includes(resolveUrl("fonts/InterVariable.woff2")));
  const cacheB = await storage.open("raume-" + H2);
  check("the new cache still holds every URL the new page requests", pageUrls(deployB.html).every((u) => cacheB.entries.has(resolveUrl(u))));
  online = false;
  const editedRes = await swB.handleFetch(assetRequest("js/vocab/render.js?v=" + deployB.versions["js/vocab/render.js"]));
  check("offline, the changed file is served in its new version", !!editedRes && (await editedRes.text()).endsWith("// edited"));
  check("the previous deploy's cache is gone", (await storage.keys()).length === 1);

  console.log("Pronunciation clips: cached whole, served by byte range");
  online = true;
  const audioStorage = new FakeCacheStorage();
  const swAudio = loadServiceWorker(V2, audioStorage);
  const clip = fs.readdirSync(path.join(ROOT, "audio")).find((f) => f.endsWith(".mp3"));
  const clipBytes = fs.readFileSync(path.join(ROOT, "audio", clip));
  const audioReq = (name, range) => ({ url: resolveUrl("audio/" + name), method: "GET", mode: "no-cors", headers: new Headers(range ? { Range: range } : {}) });
  const first = await swAudio.handleFetch(audioReq(clip, "bytes=0-"));
  check("a player's range request is answered 206 with the whole clip", !!first && first.status === 206
    && first.headers.get("Content-Range") === "bytes 0-" + (clipBytes.length - 1) + "/" + clipBytes.length
    && Buffer.from(await first.arrayBuffer()).equals(clipBytes));
  check("...fetched from the network without a Range header (a 206 can't be cached)", audioFetches.length === 1 && !audioFetches[0].range);
  await new Promise((r) => setTimeout(r, 0));
  check("...and cached whole in the audio cache", !!(await (await audioStorage.open("raume-audio-v1")).match(resolveUrl("audio/" + clip))));
  online = false;
  const part = await swAudio.handleFetch(audioReq(clip, "bytes=2-9"));
  check("offline, a later range is cut from the cached clip", !!part && part.status === 206
    && Buffer.from(await part.arrayBuffer()).equals(clipBytes.subarray(2, 10)));
  const whole = await swAudio.handleFetch(audioReq(clip));
  check("...and a plain request gets the whole clip", !!whole && whole.status === 200);
  online = true;
  const missing = await swAudio.handleFetch(audioReq("nope-not-a-clip.mp3", "bytes=0-"));
  await new Promise((r) => setTimeout(r, 0));
  check("a missing clip passes its 404 through and is never cached", !!missing && missing.status === 404
    && !(await (await audioStorage.open("raume-audio-v1")).match(resolveUrl("audio/nope-not-a-clip.mp3"))));

  await sessionRecordings(V2);

  console.log(failures === 0 ? "\nService-worker test passed." : "\n" + failures + " service-worker check(s) failed.");
  process.exit(failures === 0 ? 0 : 1);
}

// A session's recordings (shared.js speech.prefetch): the page fetches the
// clips its sound cards need into the worker's audio cache as it starts,
// and the worker then plays them with no network. The page runs in jsdom
// with this file's fake network and the worker's own CacheStorage.
async function sessionRecordings(V2) {
  console.log("A session's recordings: fetched at its start, then played offline");
  const { JSDOM } = require("jsdom");
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "audio/manifest.json"), "utf8"));
  const clipHash = (t) => { let h = 0x811c9dc5; for (const c of "v1|" + t) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); };
  const words = ["みず", "ねこ", "いぬ", "たべる", "のむ", "ごはん", "おちゃ", "さかな", "やさい", "にく"]
    .filter((t) => manifest.indexOf(clipHash(t)) !== -1 && fs.existsSync(path.join(ROOT, "audio", clipHash(t) + ".mp3")));
  const storage = new FakeCacheStorage();
  const sw = loadServiceWorker(V2, storage);
  const dead = new Set(), lost = new Set();
  let pageClipFetches = [];
  const dom = new JSDOM("<!DOCTYPE html><html><head></head><body></body></html>", { url: SCOPE + "index.html", runScripts: "outside-only", pretendToBeVisual: true });
  const win = dom.window;
  win.RaumeStudy = { config: { url: "", anonKey: "" } };
  win.caches = storage;
  win.fetch = async (u, opts) => {
    const url = new URL(u, SCOPE).href;
    if (/manifest\.json$/.test(url)) return { ok: true, status: 200, json: async () => manifest };
    const name = url.split("/").pop().replace(".mp3", "");
    pageClipFetches.push(name);
    // A stalled request: only its abort ends it, as a real fetch's does.
    if (lost.has(name)) return new Promise((res, rej) => opts.signal.addEventListener("abort", () => rej(new Error("aborted"))));
    if (dead.has(name)) throw new Error("network error");
    return fakeFetch(url);
  };
  win.eval(fs.readFileSync(path.join(ROOT, "js/shared.js"), "utf8"));
  const speech = win.RaumeStudy.shared.speech;
  const audio = await storage.open("raume-audio-v1");
  const inCache = async (t) => !!(await audio.match(resolveUrl("audio/" + clipHash(t) + ".mp3")));

  check("enough recorded words to test with", words.length >= 5);
  const [a, b, c, d, e] = words;
  online = true;
  let r = await speech.prefetch([a, b, a, "ぞぞぞぞ", ""]);
  check("only this session's clips are fetched, each once; a word with no recording is skipped",
    r.wanted === 2 && r.fetched === 2 && r.failed === 0 && pageClipFetches.length === 2
    && pageClipFetches.indexOf(clipHash(a)) !== -1 && pageClipFetches.indexOf(clipHash(c)) === -1);
  check("...and both are now in the worker's audio cache", (await inCache(a)) && (await inCache(b)) && !(await inCache(c)));

  pageClipFetches = [];
  r = await speech.prefetch([a, b, c]);
  check("a clip already cached is reused, never downloaded again", r.cached === 2 && r.fetched === 1 && pageClipFetches.length === 1 && pageClipFetches[0] === clipHash(c));

  pageClipFetches = [];
  dead.add(clipHash(d));
  r = await speech.prefetch([d, e, "ぞぞぞぞ"]);
  check("a failed download is let go: the rest still arrive, nothing broken is cached", r.failed === 1 && r.fetched === 1 && !(await inCache(d)) && (await inCache(e)));
  dead.clear();
  r = await speech.prefetch([d]);
  check("...and the next session tries it again", r.fetched === 1 && (await inCache(d)));

  // A request that never answers is given up after its time-out (shortened
  // here), and the session's other clips still come in.
  const realTimeout = win.setTimeout;
  win.setTimeout = (fn, ms) => realTimeout(fn, ms === 20000 ? 5 : ms);
  const more = words.slice(5);
  if (more.length) {
    lost.add(clipHash(more[0]));
    r = await speech.prefetch(more);
    check("a stalled download times out without holding up the others", r.failed === 1 && r.fetched === more.length - 1);
    lost.clear();
  }
  win.setTimeout = realTimeout;

  pageClipFetches = [];
  Object.defineProperty(win.navigator, "onLine", { configurable: true, get: () => false });
  const unfetched = more[0] || "ぞぞぞぞ";
  r = await speech.prefetch([a, unfetched]);
  check("offline, cached clips count as ready and nothing is requested", pageClipFetches.length === 0 && r.cached === 1);
  delete win.navigator.onLine;

  online = false;
  audioFetches.length = 0;
  const offline = await sw.handleFetch({ url: resolveUrl("audio/" + clipHash(b) + ".mp3"), method: "GET", mode: "no-cors", headers: new Headers({ Range: "bytes=0-" }) });
  const bytes = fs.readFileSync(path.join(ROOT, "audio", clipHash(b) + ".mp3"));
  check("offline, the worker plays a prefetched clip from its cache, by byte range, without the network",
    !!offline && offline.status === 206 && audioFetches.length === 0 && Buffer.from(await offline.arrayBuffer()).equals(bytes));
  online = true;
  const swSource = fs.readFileSync(path.join(ROOT, "js/shared.js"), "utf8");
  check("the page and the worker name the same audio cache", /var AUDIO_CACHE = "raume-audio-v1"/.test(swSource) && /const AUDIO_CACHE = 'raume-audio-v1'/.test(SW_SOURCE));
  win.close();
}

main().catch((err) => { console.error(err); process.exit(1); });
