// Generates prerendered Japanese pronunciation audio for every vocabulary
// reading, via a local VOICEVOX engine (https://voicevox.hiroshiba.jp/) --
// free, no account, no API key. This never runs as part of the app or the
// Pages deploy: it's a heavy, occasional job driven by
// .github/workflows/generate-audio.yml, triggered manually from the Actions
// tab whenever data/vocabulary.js, data/kanji-readings.js, data/numbers.js or
// data/pitch-accents.js gains new/changed readings.
//
// Output: audio/<hash>.mp3 (one per unique reading) + audio/manifest.json
// (the sorted list of hashes that exist). js/shared.js computes the same
// hash at runtime and plays audio/<hash>.mp3 when the manifest lists it,
// falling back to the Web Speech API otherwise -- which is the only option
// for custom/imported vocab, since it never appears in data/vocabulary.js.
//
// AUDIO_GEN_VERSION must match the copy in js/shared.js -- bump both
// together whenever the voice or synthesis params change, so old and new
// audio never collide under the same hash.
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { execFileSync } = require("child_process");

const ENGINE_URL = process.env.VOICEVOX_URL || "http://127.0.0.1:50021";
const AUDIO_GEN_VERSION = "v1";
const AUDIO_DIR = path.join(__dirname, "..", "audio");

// Same FNV-1a used by js/shared.js -- only needs to be a stable, collision-
// unlikely filename, not cryptographically strong.
function hash(str) {
  var input = AUDIO_GEN_VERSION + "|" + str;
  var h = 0x811c9dc5;
  for (var i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

// Mirrors js/vocab/render.js's jpReadingOf -- kept independent (this script
// runs outside the browser, before any RaumeStudy namespace exists) rather
// than shared, per the project's no-modules/no-bundler constraint.
function jpReadingOf(segments) {
  return segments.map((seg) => seg.reading || seg.kanji || seg.text || seg.p || "").join("");
}

// Mirrors js/vocab/render.js's jpSpokenOf: a particle standing alone is
// said "wa" / "e", not "ha" / "he" -- decided from its particle segment, so
// 歯 (は, tooth) keeps its own reading. A word in data/pitch-accents.js
// carries its accent (はし|1), so its recording is said with it.
const SPOKEN_PARTICLE = { "は": "わ", "へ": "え" };
function jpSpokenOf(segments) {
  if (segments.length === 1 && SPOKEN_PARTICLE[segments[0].p]) return SPOKEN_PARTICLE[segments[0].p];
  return pitch.spoken(segments.map((seg) => seg.kanji || seg.text || seg.p || "").join(""), jpReadingOf(segments));
}
const pitch = (() => {
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "data", "pitch-accents.js"), "utf8"), box);
  return box.window.RaumeStudy.data.pitch;
})();

// Mirrors js/vocab/render.js's kanjiReadingRowHtml: a kanji sheet's reading
// is spoken as hiragana with its okurigana dot dropped (ジュウ -> じゅう,
// ひと.つ -> ひとつ).
function kanjiReadingSpoken(reading) {
  return reading.replace(".", "").replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

// Everything a speaker can play: each row's reading and its forms', a
// counter's 1-10 + 何 forms (the Counters grid's tiles) and a kanji's
// on / kun readings (its sheet's reading rows), plus every word in
// data/kanji-readings.js (Kanji to reading speaks its word once answered)
// and every question in data/numbers.js (the Numbers game), each said whole.
function numberQuestions() {
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "data", "numbers.js"), "utf8"), box);
  return box.window.RaumeStudy.data.numberQuestions;
}
function collectReadings() {
  const source = fs.readFileSync(path.join(__dirname, "..", "data", "vocabulary.js"), "utf8");
  const sandbox = { window: {} };
  vm.runInNewContext(source, sandbox);
  const tables = (sandbox.window.RaumeStudy && sandbox.window.RaumeStudy.data.vocabularyTables) || [];
  const readings = new Set();
  for (const table of tables) {
    for (const row of table.rows) {
      if (row.jp) readings.add(jpSpokenOf(row.jp));
      if (row.forms) for (const f of row.forms) if (f.jp) readings.add(jpSpokenOf(f.jp));
      if (row.counts) for (const c of row.counts) readings.add(c);
      for (const r of (row.on || []).concat(row.kun || [])) readings.add(kanjiReadingSpoken(r));
    }
  }
  const krSource = fs.readFileSync(path.join(__dirname, "..", "data", "kanji-readings.js"), "utf8");
  const krBox = { window: {} };
  vm.runInNewContext(krSource, krBox);
  const words = (krBox.window.RaumeStudy && krBox.window.RaumeStudy.data.kanjiReadings) || {};
  for (const ch of Object.keys(words)) for (const w of words[ch]) readings.add(jpSpokenOf(w.jp));
  for (const q of numberQuestions()) readings.add(q.say);
  readings.delete("");
  return Array.from(readings);
}

// A small, fixed sample spanning short/long readings, spoken in a handful of
// candidate voices so a person can compare them before committing to one for
// the full run. The voice list itself is asked from the running engine
// (GET /speakers) rather than hardcoded here -- style ids are stable within
// a VOICEVOX version but the id-to-character mapping lives in the compiled
// voice library, not anywhere this script can otherwise see, so guessing
// names in source would risk documenting (and crediting) the wrong one.
const PREVIEW_READINGS = ["こんにちは", "ありがとうございます", "こうちゃ", "だいがく", "いってきます"];
const PREVIEW_VOICE_COUNT = 4;

async function pickPreviewSpeakers() {
  const speakers = await fetch(ENGINE_URL + "/speakers").then((r) => r.json());
  // Every character offers several styles (Normal, Sweet, Tsundere, ...) --
  // this app wants one clear, plain reading voice, so prefer whichever style
  // is literally named "ノーマル" (Normal) and take one per character.
  const picks = [];
  for (const character of speakers) {
    const style = character.styles.find((s) => s.name === "ノーマル") || character.styles[0];
    picks.push({ id: style.id, label: character.name + " / " + style.name });
    if (picks.length >= PREVIEW_VOICE_COUNT) break;
  }
  return picks;
}

async function ask(url, body) {
  const r = await fetch(ENGINE_URL + url, body === undefined ? { method: "POST" }
    : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(url + " " + r.status);
  return r;
}

async function synthesize(spoken, speakerId) {
  const [text, accent] = spoken.split("|");
  const query = await (await ask("/audio_query?speaker=" + speakerId + "&text=" + encodeURIComponent(text))).json();
  // The voice picks its own accent, so a word with a listed one is said as
  // one phrase that drops exactly there. No drop is the last kana to the
  // engine (a word alone sounds the same either way).
  if (accent !== undefined) {
    const moras = query.accent_phrases.flatMap((p) => p.moras);
    if (moras.length !== pitch.moras(text).length) throw new Error("the voice reads " + text + " as " + moras.map((m) => m.text).join(""));
    const phrase = { moras, accent: Number(accent) || moras.length, pause_mora: null, is_interrogative: false };
    query.accent_phrases = await (await ask("/mora_data?speaker=" + speakerId, [phrase])).json();
  }
  return Buffer.from(await (await ask("/synthesis?speaker=" + speakerId, query)).arrayBuffer());
}

function wavToMp3(wavBuf, mp3Path) {
  const wavPath = mp3Path.replace(/\.mp3$/, ".wav");
  fs.writeFileSync(wavPath, wavBuf);
  execFileSync("ffmpeg", ["-y", "-i", wavPath, "-codec:a", "libmp3lame", "-qscale:a", "6", mp3Path], {
    stdio: "ignore",
  });
  fs.unlinkSync(wavPath);
}

async function runPreview() {
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  const speakers = await pickPreviewSpeakers();
  console.log("Generating preview clips: " + PREVIEW_READINGS.length + " readings x " + speakers.length + " voices.");
  for (const speaker of speakers) {
    for (const text of PREVIEW_READINGS) {
      const name = "preview-speaker" + speaker.id + "-" + hash(text) + ".mp3";
      const wavBuf = await synthesize(text, speaker.id);
      wavToMp3(wavBuf, path.join(AUDIO_DIR, name));
      console.log("  " + name + "  (" + text + ")");
    }
  }
  // Names come straight from the engine, not guessed -- this is the
  // authoritative id-to-character mapping to read before picking one for
  // "full" mode (and for the required VOICEVOX credit line in README.md).
  fs.writeFileSync(path.join(AUDIO_DIR, "PREVIEW_SPEAKERS.txt"),
    speakers.map((s) => "speaker id " + s.id + " = " + s.label).join("\n") + "\n");
  console.log("Preview done. Listen to the clips (see PREVIEW_SPEAKERS.txt for names), pick a speaker id, then re-run in \"full\" mode with that id.");
}

// The Numbers game's questions to hear before recording all of them: long
// kana with no kanji in it can come out phrased wrong. One voice, the file
// named for what it should say.
const NUMBER_SAMPLES = ["price-380", "price-600", "price-890", "price-3800", "price-8300", "price-11500", "price-88000",
  "time-4-30", "time-7-45", "time-9-10", "time-12-55", "date-4-20", "date-7-8", "date-9-1", "date-11-14", "date-12-24",
  "age-18", "age-20", "people-14", "phone-07001372459", "phone-08007146130", "phone-07007927524"];
async function runNumberSamples(speakerId) {
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  const all = numberQuestions();
  for (const name of NUMBER_SAMPLES) {
    const q = all.find((x) => x.id === "n-" + name);
    if (!q) throw new Error("no such number: " + name);
    wavToMp3(await synthesize(q.say, speakerId), path.join(AUDIO_DIR, "preview-numbers-" + name + ".mp3"));
    console.log("  " + name + "  (" + q.say + ")");
  }
  console.log("Samples done. If they sound right, run again in \"full\" mode with the same speaker id.");
}

// wordsOnly (--words) leaves the Numbers game's clips as they are: none new,
// none dropped.
async function runFull(speakerId, wordsOnly) {
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  const readings = collectReadings();
  console.log("Found " + readings.length + " unique readings. Using speaker " + speakerId + ".");

  const manifestPath = path.join(AUDIO_DIR, "manifest.json");
  const existing = new Set(fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, "utf8")) : []);

  let generated = 0;
  const keepHashes = new Set();
  const numbers = new Set(wordsOnly ? numberQuestions().map((q) => q.say) : []);
  for (const text of readings) {
    const h = hash(text);
    if (numbers.has(text) && !existing.has(h)) continue;
    keepHashes.add(h);
    const mp3Path = path.join(AUDIO_DIR, h + ".mp3");
    if (existing.has(h) && fs.existsSync(mp3Path)) continue;
    const wavBuf = await synthesize(text, speakerId);
    wavToMp3(wavBuf, mp3Path);
    generated++;
    if (generated % 25 === 0) console.log("  generated " + generated + "...");
  }

  // Drop audio for readings no longer in the vocabulary (renamed/removed rows)
  // or left over from a previous AUDIO_GEN_VERSION/speaker.
  let pruned = 0;
  for (const file of fs.readdirSync(AUDIO_DIR)) {
    if (!file.endsWith(".mp3") || file.startsWith("preview-")) continue;
    const h = file.slice(0, -4);
    if (!keepHashes.has(h)) { fs.unlinkSync(path.join(AUDIO_DIR, file)); pruned++; }
  }

  fs.writeFileSync(manifestPath, JSON.stringify(Array.from(keepHashes).sort()));
  console.log("Generated " + generated + " new/changed clips, pruned " + pruned + ", " + keepHashes.size + " total in manifest.");
}

const mode = process.argv.includes("--preview") ? "preview" : process.argv.includes("--numbers") ? "numbers" : "full";
const speakerId = Number(process.env.VOICEVOX_SPEAKER || 2);

(mode === "preview" ? runPreview() : mode === "numbers" ? runNumberSamples(speakerId) : runFull(speakerId, process.argv.includes("--words"))).catch((err) => {
  console.error(err);
  process.exit(1);
});
