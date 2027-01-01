// Helpers shared across more than one feature, published as RaumeStudy.shared.
// Deliberately tiny -- formatting that belongs to a single feature stays with
// that feature. See the load-order comment in index.html.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.shared = (function () {
  "use strict";

  // Escape text for safe interpolation into an HTML string (the vocab and
  // flashcards renderers both build markup as strings) -- quotes too, since
  // much of it lands in attribute values: a table named My "best" foods
  // used to end its own value="" early.
  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function uuid() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0, v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }
  // A record id that sorts by when it was made: the time in base 36, a dash,
  // eight random characters (a finished game, a Quiz answer).
  function timeId() { return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10); }
  // A shuffled copy; the list itself keeps its order.
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1)), t = a[i];
      a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  // "1 word", "3 words", "2 misses".
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many || one + "s"); }

  // Dates and numbers, written one way everywhere. raume is in English, so
  // on a device set to another language they'd read "wtorek" beside "Today":
  // the device's own English when it has one (Dec 15 on a US iPhone, 15 Dec
  // on a British one), British English otherwise.
  var LANG = (window.navigator && window.navigator.language) || "";
  var LOCALE = /^en(-[a-z]{2})?$/i.test(LANG) ? LANG : "en-GB";
  function dateText(d, opts) { return d.toLocaleDateString(LOCALE, opts || { day: "numeric", month: "short", year: "numeric" }); }
  function timeText(d) { return d.toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" }); }
  function numberText(n) { return Number(n).toLocaleString(LOCALE); }
  // Titles A-Z, in English order whatever the device's.
  function compareText(a, b) { return String(a).localeCompare(String(b), LOCALE); }
  // A calendar day as "2026-12-15", local time, and back to a Date.
  function isoDay(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function dateOf(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }

  // English with its article and plurals folded away: Japanese has neither,
  // and the meanings mix both ("grapes" but "banana"), so "a banana",
  // "bananas" and "grape" should still find or answer them. A rough
  // singular per word -- every caller folds both sides, so it only has to
  // be consistent, not correct English. Expects lower-case text.
  var ENGLISH_ARTICLE = /^(?:a|an|the) (?=\S)/;
  function singularWord(w) {
    if (w.length < 4) return w;
    if (/ies$/.test(w)) return w.slice(0, -3) + "y";
    if (/(?:ch|sh|x|ss|z)es$/.test(w) || (w.length > 5 && /oes$/.test(w))) return w.slice(0, -2);
    if (/[^siu]s$/.test(w)) return w.slice(0, -1);
    return w;
  }
  function singularEnglish(s) {
    return String(s).replace(ENGLISH_ARTICLE, "").split(" ").map(singularWord).join(" ");
  }
  // Two rows written and read the same are one word only when they share a
  // meaning: アイス "iced, ice cream" in Drinks and a class table's アイス
  // "ice cream" are one, そば the noodles and そば "beside" are two.
  function meaningsOf(english) {
    return String(english || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[（(][^)）]*[)）]/g, " ").split(/[,;]\s+/).map(function (m) {
        return singularEnglish(m.replace(/[~〜～?!.]/g, " ").replace(/\s+/g, " ").trim().replace(/^to /, ""));
      }).filter(Boolean);
  }
  // A meaning's brackets hold words I never have to type ("(cooked) rice",
  // "one pair (of shoes)"): they read in grey, like the grey note beside it.
  // Plain text closes a meaning with its note in brackets ("museum (in
  // names)"); given that note, it's drawn as the tables draw it, grey alone.
  function englishHtml(s, note) {
    var text = String(s || ""), end = note ? " (" + note + ")" : "";
    var noted = !!end && text.slice(-end.length) === end;
    return escapeHtml(noted ? text.slice(0, -end.length) : text).replace(/\(([^()]*)\)/g, '<span class="en-paren">($1)</span>') +
      (noted ? ' <span class="en-paren">' + escapeHtml(note) + "</span>" : "");
  }
  // Pasted Japanese as a keyboard types it. A Mac's file names and some PDFs
  // split が into か and its mark, and old spreadsheets hold half-width ﾊﾟﾝ:
  // they look the same and match nothing. Every field that reads Japanese
  // goes through this (foldWidth and foldScript do it for matching).
  function composeText(s) {
    return String(s == null ? "" : s).normalize("NFC").replace(/[\uff65-\uff9f]+/g, function (k) { return k.normalize("NFKC"); });
  }
  // The two kana scripts sit 0x60 apart in Unicode; ー has no hiragana form
  // and stays as it is.
  function toHiragana(s) { return String(s).replace(/[\u30a1-\u30f6]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); }); }
  function toKatakana(s) { return String(s).replace(/[\u3041-\u3096]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 0x60); }); }
  // Kana compared by sound: katakana as hiragana (a romaji keyboard types
  // hiragana), spaces and punctuation left out.
  function foldKana(s) {
    return foldScript(s).replace(/[・、。,.!?！？〜~]/g, "");
  }
  // Only the script and spacing: 〜本 (a counter) and お大事に。 (a
  // sentence) stay apart from 本 and お大事に.
  function foldScript(s) {
    return toHiragana(composeText(s)).replace(/[\s\u3000]/g, "");
  }
  function shareMeaning(a, b) {
    var mine = meaningsOf(a);
    return meaningsOf(b).some(function (m) { return mine.indexOf(m) !== -1; });
  }

  // Stops an <audio> and lets its file go, so iOS takes its player off the
  // lock screen (an element that still holds one keeps it there).
  function releaseAudio(a) {
    a.pause();
    a.removeAttribute("src");
    a.load();
  }

  // Spoken pronunciation. Prefers a prerendered native-voice clip (see
  // scripts/generate-audio.js -- VOICEVOX, generated offline, never at
  // runtime) and falls back to the browser's own Web Speech API for anything
  // without one: custom/imported vocab, or before the manifest has loaded.
  var speech = (function () {
    // Must match AUDIO_GEN_VERSION in scripts/generate-audio.js -- bump both
    // together if the voice or synthesis params ever change, so old and new
    // audio never collide under the same hash.
    var AUDIO_GEN_VERSION = "v1";
    function hash(str) {
      var input = AUDIO_GEN_VERSION + "|" + str;
      var h = 0x811c9dc5;
      for (var i = 0; i < input.length; i++) {
        h ^= input.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
      }
      return (h >>> 0).toString(36);
    }
    // null until the fetch resolves (a lookup misses harmlessly during that
    // window and falls back to Web Speech); empty Set if the manifest is
    // missing or unreachable (e.g. previewing from file://).
    var audioManifest = null, manifestLoad = null;
    // Once, however many ask: a listening card waits on it (audioReady).
    function loadAudioManifest() {
      if (!manifestLoad) manifestLoad = fetchAudioManifest();
      return manifestLoad;
    }
    function fetchAudioManifest() {
      // Guarded rather than assumed: this runs from file:// during local
      // preview and inside jsdom in scripts/smoke-test.js, where fetch of a
      // relative path can be missing or throw synchronously instead of
      // rejecting -- either way it's just "no prerendered audio available".
      if (typeof fetch !== "function") { audioManifest = new Set(); return Promise.resolve(false); }
      try {
        // The page names this deploy's list: an older saved one would miss
        // a renamed clip and leave its word to the device's voice.
        var src = document.querySelector('meta[name="raume-recordings"]');
        return fetch(src ? src.content : "audio/manifest.json")
          .then(function (r) { return r.ok ? r.json() : []; })
          .then(function (list) { audioManifest = new Set(list); return audioManifest.size > 0; })
          .catch(function () { audioManifest = new Set(); return false; });
      } catch (e) {
        audioManifest = new Set();
        return Promise.resolve(false);
      }
    }
    function getVoices() {
      return window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
    }
    function japaneseVoices() {
      return getVoices().filter(function (v) { return /^ja/i.test(v.lang); });
    }
    // Known-good Japanese system voices, most reliable first. Taking the bare
    // first `ja` voice getVoices() returns is a trap on current macOS / iOS:
    // the list often leads with the "novelty" set (Eddy, Grandma, Rocko, ...),
    // some of which are on-demand downloads that stay silent until fetched.
    // Prefer a real one by name, then any local ja-JP voice, then any local
    // voice, and only then whatever's first. Named ones must be local too: a
    // network voice (Google's in Chrome) sends the word to its server.
    var GOOD_JA_VOICE = /kyoko|otoya|o-?ren|hattori|sayaka|nanami|haruka|ayumi|ichiro|keita/i;
    function findJapaneseVoice() {
      var ja = japaneseVoices();
      if (!ja.length) return null;
      var byName = null, localJP = null, anyLocal = null;
      for (var i = 0; i < ja.length; i++) {
        var v = ja[i];
        if (!byName && v.localService && GOOD_JA_VOICE.test(v.name || "")) byName = v;
        if (!localJP && v.localService && /^ja-JP$/i.test(v.lang)) localJP = v;
        if (!anyLocal && v.localService) anyLocal = v;
      }
      return byName || localJP || anyLocal || ja[0];
    }
    function hasJapaneseVoice() { return japaneseVoices().length > 0; }
    // getVoices() is empty until the browser populates its voice list --
    // synchronous on some browsers, only ready after the async "voiceschanged"
    // event on others (notably Chrome). callback fires once a Japanese voice
    // is actually confirmed present, and never otherwise -- a caller uses this
    // to reveal a play control rather than show one that would silently do
    // nothing, or speak in the wrong voice, on a device with no ja voice.
    function onJapaneseVoiceReady(callback) {
      var synth = window.speechSynthesis;
      if (!synth) return;
      if (hasJapaneseVoice()) { callback(); return; }
      var fired = false;
      synth.addEventListener("voiceschanged", function handler() {
        if (fired || !hasJapaneseVoice()) return;
        fired = true;
        synth.removeEventListener("voiceschanged", handler);
        callback();
      });
    }
    // Kept alive outside speakWebSpeech()'s own scope on purpose: Chrome
    // garbage-collects a SpeechSynthesisUtterance that nothing still
    // references, which silently kills speech partway through (sometimes
    // before a sound is ever heard) with no error anywhere -- a long-
    // documented Chrome bug, not a Web Speech API requirement. A module-level
    // reference is the standard workaround.
    var currentUtterance = null;
    function speakWebSpeech(text) {
      var synth = window.speechSynthesis;
      if (!synth || !text || typeof SpeechSynthesisUtterance === "undefined") return;
      // はし|1, a word with its pitch accent (data/pitch-accents.js), names a
      // recording; the device's voice takes the reading alone.
      var utterance = new SpeechSynthesisUtterance(text.split("|")[0]);
      currentUtterance = utterance;
      utterance.lang = "ja-JP";
      // A mobile Japanese voice at the default rate (1) reads noticeably
      // faster than its desktop counterpart -- clear for a native ear, a
      // blur for a learner sounding out an unfamiliar word.
      utterance.rate = 0.8;
      var voice = findJapaneseVoice();
      if (voice) utterance.voice = voice;
      // No UI for either of these -- just console breadcrumbs, so a report
      // of "silent, no error visible" can actually be told apart from a real
      // engine failure (e.g. "not-allowed", "synthesis-failed") next time.
      utterance.onerror = function (e) { console.error("Speech synthesis failed:", e.error); };
      // A second, worse failure mode than an error event: on some Chrome /
      // macOS system-voice combinations, speak() neither starts nor errors
      // -- speechSynthesis.speaking just stays true forever, dead silent,
      // for *every* voice (confirmed against both a local and a network
      // voice) -- a broken speech engine, not anything this call got wrong.
      // cancel() reliably un-wedges it for the *next* click (stopAll() above
      // already does this before every speak), so this isn't a functional
      // dead-end, just silent -- this is only about making that failure
      // mode visible in the console instead of indistinguishable from
      // "nothing happened".
      var started = false;
      utterance.onstart = function () { started = true; };
      setTimeout(function () {
        if (started || utterance !== currentUtterance) return;
        console.warn("Speech synthesis produced no start/error event within 1.2s -- the browser's speech engine is likely wedged (a known Chrome/macOS issue with some system voices); quitting and reopening the browser usually clears it.");
      }, 1200);
      synth.speak(utterance);
      // Chrome can strand the engine in a paused state after an earlier
      // cancel(); a resume() when it isn't paused is a harmless no-op.
      if (synth.paused) synth.resume();
    }
    // One <audio> element for every clip, reused rather than made per word.
    // iOS only lets a page start sound from a tap -- but once an element has
    // played from one, it may play again later without another, so a word
    // that plays by itself (Listening's next word) is only allowed on the
    // element a tap already unlocked. Kept at module level, too, because an
    // element nothing references can be GC'd mid-playback on some engines.
    var player = null;
    var currentAudio = null;
    // A finished clip lets its file go: iOS keeps its player on the lock
    // screen for as long as an element holds one, playing or not. The
    // element itself stays, still unlocked by the tap that first played it.
    function restPlayer() {
      if (!player || !player.hasAttribute("src")) return;
      currentAudio = null;
      releaseAudio(player);
    }
    document.addEventListener("visibilitychange", function () { if (document.hidden) restPlayer(); });
    // The recording of a word. One with a pitch accent is named はし|1; a
    // caller that knows only the reading gets it too, when just one word is
    // read that way (はし could be 箸 or 橋, so it stays with the device).
    function clipOf(text) {
      var h = hash(text);
      if (audioManifest.has(h)) return h;
      if (text.indexOf("|") !== -1) return null;
      var found = [];
      for (var i = 0; i <= text.length; i++) if (audioManifest.has(hash(text + "|" + i))) found.push(hash(text + "|" + i));
      return found.length === 1 ? found[0] : null;
    }
    function playPrerendered(text, failed) {
      if (!audioManifest) return false;
      var h = clipOf(text);
      if (!h) return false;
      if (!player) {
        player = new Audio();
        player.addEventListener("ended", restPlayer);
      }
      var audio = player;
      // VOICEVOX's default synthesis speed reads quick and clipped for a
      // learner -- match the same 0.8 slowdown applied to the Web Speech
      // fallback below, so pronunciation sounds equally natural whichever
      // path a given word takes. Loading a new src resets playbackRate to
      // the default rate, so both are set.
      audio.defaultPlaybackRate = 0.8;
      audio.src = "audio/" + h + ".mp3";
      audio.playbackRate = 0.8;
      currentAudio = audio;
      // Falls back to Web Speech rather than staying silent if the file is
      // somehow missing/corrupt despite being listed in the manifest -- but
      // not when this clip was only cut short by the next one (AbortError),
      // which would speak a stale word over the new one.
      var src = audio.src;
      audio.play().catch(function (e) {
        if ((e && e.name === "AbortError") || currentAudio !== audio || audio.src !== src) return;
        if (failed) failed(); else speakWebSpeech(text);
      });
      return true;
    }
    // Interrupts whatever's still playing so a second click doesn't queue up
    // behind the first -- covers both paths since a click can land on either
    // one depending on whether this word has a prerendered clip.
    function stopAll() {
      if (currentAudio) { currentAudio.pause(); currentAudio = null; }
      var synth = window.speechSynthesis;
      if (synth && (synth.speaking || synth.pending)) synth.cancel();
    }
    // A digit before a kana counter (7じ, 15ふん, 18さい) is read in kana,
    // with the counter's own reading -- a voice left to read "7じ" says
    // なな, "4じ" よん; it's しちじ, よじ. Every speaker goes through
    // speak(), so a note's line and a word I typed myself both read right.
    // (No built-in row has a digit, so no prerendered clip's key changes.)
    var DIGIT = ["", "いち", "に", "さん", "よん", "ご", "ろく", "なな", "はち", "きゅう"];
    var COUNTER_ONES = {
      "じ": { 4: "よ", 7: "しち", 9: "く" },
      "がつ": { 4: "し", 7: "しち", 9: "く" },
      "ねん": { 4: "よ" },
      "ふん": { 1: "いっ", 6: "ろっ", 8: "はっ" },
      "さい": { 1: "いっ", 8: "はっ" }
    };
    function numberKana(n, counter) {
      var ones = n % 10, rest = n - ones, out = "";
      var th = Math.floor(rest / 1000) % 10, hu = Math.floor(rest / 100) % 10, te = Math.floor(rest / 10) % 10;
      if (th) out += ({ 1: "せん", 3: "さんぜん", 8: "はっせん" })[th] || DIGIT[th] + "せん";
      if (hu) out += ({ 1: "ひゃく", 3: "さんびゃく", 6: "ろっぴゃく", 8: "はっぴゃく" })[hu] || DIGIT[hu] + "ひゃく";
      if (te) out += (te === 1 ? "" : DIGIT[te]) + "じゅう";
      var key = counter === "ぷん" ? "ふん" : counter.indexOf("ねん") === 0 ? "ねん" : counter;
      var map = COUNTER_ONES[key] || {};
      if (ones) out += map[ones] || DIGIT[ones];
      // 10ぷん, 20さい: the じゅう before the counter shortens to じゅっ.
      else if (te && (key === "ふん" || key === "さい")) out = out.replace(/じゅう$/, "じゅっ");
      return out || "ゼロ";
    }
    // A written number with its counter, 三階 or 3本 -> { n: さん, c: がい }:
    // the same numbers, with the sounds each kind of counter changes. null for
    // a counter not here (dates read their 日 in journal.js).
    var COUNTER_KANA = { "回": "かい", "階": "かい", "軒": "けん", "個": "こ", "か月": "かげつ", "ヶ月": "かげつ", "週間": "しゅうかん", "歳": "さい", "冊": "さつ",
      "本": "ほん", "杯": "はい", "匹": "ひき", "分": "ふん", "枚": "まい", "台": "だい", "番": "ばん", "番目": "ばんめ", "円": "えん", "度": "ど", "秒": "びょう",
      "年": "ねん", "年間": "ねんかん", "年生": "ねんせい", "時間": "じかん", "人": "にん", "月": "がつ", "時": "じ" };
    var KANJI_NUMBER = { "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9 };
    function kanjiNumber(t) {
      t = t.replace(/[０-９]/g, function (d) { return String.fromCharCode(d.charCodeAt(0) - 0xFEE0); });
      if (/^\d+$/.test(t)) return +t;
      if (!/^[一二三四五六七八九十百千][一二三四五六七八九十百千万]*$/.test(t)) return 0;
      var total = 0, part = 0, digit = 0;
      t.split("").forEach(function (c) {
        if (KANJI_NUMBER[c]) digit = KANJI_NUMBER[c];
        else if (c === "万") { total += (part + digit || 1) * 10000; part = digit = 0; }
        else { part += (digit || 1) * { "十": 10, "百": 100, "千": 1000 }[c]; digit = 0; }
      });
      return total + part + digit;
    }
    function countKana(number, counter) {
      var c = counter ? COUNTER_KANA[counter] : "", what = number === "何", n = what ? 0 : kanjiNumber(number);
      if (c == null || (!what && (!n || n > 99999999))) return null;
      var man = Math.floor(n / 10000), low = n % 10000;
      var kana = what ? "なん" : (man ? numberKana(man, "") + "まん" : "") + (low ? numberKana(low, c.replace(/^(じ|ねん).*/, "$1")) : "");
      if (c === "にん" && n < 3 && !what) return n === 1 ? { n: "ひと", c: "り" } : { n: "ふた", c: "り" };
      if (c === "にん" && n % 10 === 4) kana = kana.replace(/よん$/, "よ");
      if (c === "じかん" && n % 10 === 7) kana = kana.replace(/しち$/, "なな");
      var h = /^[はひふほ]/.test(c), k = /^[かけこ]/.test(c), s = /^[さし]/.test(c);
      if (c === "がつ") return { n: kana, c: c };
      var short = h || k ? /(?:いち|ろく|はち|じゅう|ひゃく)$/ : s ? /(?:いち|はち|じゅう)$/ : null;
      if (short && short.test(kana) && c !== "ふん") kana = kana.replace(/[ちくう]$/, "っ");
      if (c === "ふん" && /(?:じゅう|ひゃく)$/.test(kana)) kana = kana.replace(/[うく]$/, "っ");
      if (h && /っ$/.test(kana)) c = c.replace(/^./, function (x) { return String.fromCharCode(x.charCodeAt(0) + 2); });
      else if (h && /(?:さん|せん|まん|なん)$/.test(kana)) c = c.replace(/^./, function (x) { return String.fromCharCode(x.charCodeAt(0) + (x === "ふ" ? 2 : 1)); });
      else if (c === "ふん" && /よん$/.test(kana)) c = "ぷん";
      else if ((counter === "階" || counter === "軒") && /(?:さん|なん)$/.test(kana)) c = c.replace(/^か/, "が").replace(/^け/, "げ");
      return { n: kana, c: c };
    }
    function readNumbers(text) {
      // A Japanese keyboard types full-width digits (７じ): the same numbers.
      return String(text).replace(/[０-９]/g, function (d) { return String.fromCharCode(d.charCodeAt(0) - 0xFEE0); }).replace(/(\d+)\s*(じ(?![ゃゅょ])|がつ|ねん|ふん|ぷん|さい)/g, function (m, n, c) { return numberKana(+n, c) + c; });
    }
    // `failed`: for what only its recording may say (the Numbers game) --
    // called when that can't play, instead of the device's voice.
    function speak(text, failed) {
      if (!text) return;
      text = readNumbers(text);
      stopAll();
      if (playPrerendered(text, failed)) return;
      restPlayer();
      if (failed) failed(); else speakWebSpeech(text);
    }
    // Fetches a clip ahead of the moment it plays (a review card's word while
    // I answer), so the answer's sound starts the instant it shows instead of
    // after a download -- on a weak signal that came in on the next card. The
    // service worker keeps the fetched file, so speak() finds it there.
    var preloaded = new Set();
    function preload(text) {
      if (!text || !audioManifest) return;
      var h = clipOf(readNumbers(text));
      if (!h || preloaded.has(h) || kept.has(h)) return;
      preloaded.add(h);
      try { fetch("audio/" + h + ".mp3").catch(function () { preloaded.delete(h); }); } catch (e) { preloaded.delete(h); }
    }
    // A session's recordings, fetched as it starts (prefetch), so its sound
    // cards still play when the signal goes. Kept in the service worker's
    // own audio cache (sw.js AUDIO_CACHE), which it plays them from, written
    // here as well: on a first visit no worker answers yet. Only what the
    // session asks for, and only what the cache lacks; a few at a time, so a
    // weak signal still gets the first card's word first. A request that
    // fails or stalls is let go -- that card falls back as it always did --
    // and tried again by the next session.
    var AUDIO_CACHE = "raume-audio-v1";
    var PREFETCH_AT_ONCE = 3, PREFETCH_TIMEOUT_MS = 20000;
    var kept = new Set(); // clips known to be in the cache
    function clipUrl(h) { return new URL("audio/" + h + ".mp3", document.baseURI).href; }
    function prefetch(texts) {
      var result = { wanted: 0, cached: 0, fetched: 0, failed: 0 };
      return loadAudioManifest().then(function () {
        var want = [];
        (texts || []).forEach(function (t) {
          var h = t && clipOf(readNumbers(t));
          if (h && want.indexOf(h) === -1) want.push(h);
        });
        result.wanted = want.length;
        var store = window.caches;
        if (!want.length || !store || typeof fetch !== "function") return result;
        return store.open(AUDIO_CACHE).then(function (cache) {
          return Promise.all(want.map(function (h) {
            if (kept.has(h)) return null;
            return cache.match(clipUrl(h)).then(function (hit) { if (hit) kept.add(h); return hit ? null : h; }, function () { return h; });
          })).then(function (missing) {
            missing = missing.filter(Boolean);
            result.cached = want.length - missing.length;
            var next = 0;
            function one() {
              if (next >= missing.length) return Promise.resolve();
              var h = missing[next++];
              // Offline: nothing to fetch now, the next session tries again.
              if (navigator.onLine === false) { result.failed++; return one(); }
              var ctl = typeof AbortController === "function" ? new AbortController() : null;
              var timer = setTimeout(function () { if (ctl) ctl.abort(); }, PREFETCH_TIMEOUT_MS);
              return Promise.resolve().then(function () {
                return fetch(clipUrl(h), ctl ? { signal: ctl.signal } : undefined);
              }).then(function (res) {
                if (!res || !res.ok || res.status !== 200) throw new Error("no clip");
                return cache.put(clipUrl(h), res);
              }).then(function () {
                kept.add(h);
                result.fetched++;
              }, function () { result.failed++; })
                .then(function () { clearTimeout(timer); return one(); });
            }
            var lanes = [];
            for (var i = 0; i < Math.min(PREFETCH_AT_ONCE, missing.length); i++) lanes.push(one());
            return Promise.all(lanes).then(function () { return result; });
          });
        });
      }).catch(function () { return result; });
    }
    // Whether a word has its own recording: null until the manifest has
    // loaded, then true or false. A listening card is only for a word that
    // has one -- the device's voice is no ear training.
    function hasClip(text) {
      if (!audioManifest) return null;
      return !!text && !!clipOf(readNumbers(text));
    }
    // Drops a clip that hasn't made a sound yet -- moving on to the next card
    // never lets the last answer's word start late over it. One already
    // playing finishes.
    function dropPending() {
      if (currentAudio && currentAudio.currentTime === 0 && !currentAudio.paused) { currentAudio.pause(); currentAudio = null; }
    }
    return {
      hasJapaneseVoice: hasJapaneseVoice,
      onJapaneseVoiceReady: onJapaneseVoiceReady,
      loadAudioManifest: loadAudioManifest,
      audioReady: loadAudioManifest,
      hasClip: hasClip,
      readNumbers: readNumbers,
      countKana: countKana,
      counters: Object.keys(COUNTER_KANA),
      speak: speak,
      preload: preload,
      prefetch: prefetch,
      dropPending: dropPending
    };
  })();
  // Runs once at load: as soon as pronunciation is confirmed available from
  // *either* source, mark it on the document so css/site.css can reveal
  // every speaker button at once -- one check governs the whole app instead
  // of each button re-deriving the same answer. Prerendered audio doesn't
  // depend on the device having any Japanese voice installed, so it's
  // checked independently rather than gating on Web Speech alone.
  function markSpeechReady() { document.body.classList.add("ja-voice-ready"); }
  speech.onJapaneseVoiceReady(markSpeechReady);
  speech.loadAudioManifest().then(function (hasAny) { if (hasAny) markSpeechReady(); });

  // An iOS confirmation for anything that can't be undone: an action sheet up
  // from the bottom on a phone (a centred alert on a wide window) -- an
  // optional title, the message in grey, the red destructive button, and
  // Cancel on its own (focused, so Return backs out). A tap on the dimmed
  // page, Escape or Cancel backs out; nothing happens until the red button.
  // o: { title?, message, confirm, onConfirm, safe? } -- `safe` for the rare
  // sheet whose action destroys nothing (saving a file, a merging restore):
  // its button is the tinted, semibold one instead of red. Focus goes back to whatever
  // opened it, if that's still on the page.
  // o.other: { confirm, onConfirm } -- a second, red choice under the first,
  // for the sheet that asks which of two ways to go (Sign out: keep my
  // unsent reports, or delete them).
  // With no o.confirm it is a notice (see notice() below): the message and
  // one OK in Cancel's place.
  function confirmSheet(o) {
    var cancel = function (cls) { return '<button type="button" class="' + cls + ' ios-confirm-cancel" id="iosConfirmCancel">' + (o.confirm ? "Cancel" : "OK") + "</button>"; };
    var msg = "<p>" + escapeHtml(o.message) + "</p></div>";
    // Two ways to go are long to name: rows in a white card, Cancel in the
    // head, as in Report a Problem. One action stands beside Cancel.
    var body = o.other
      ? '<div class="tpick-head">' + cancel("tpick-cancel") + '<h2 class="tpick-title">' + escapeHtml(o.title || "") + "</h2></div>" +
        '<div class="ios-confirm-msg" id="iosConfirmMsg">' + msg +
        '<ul class="tpick-list ios-confirm-list"><li><button type="button" class="tpick-row br-action' + (o.safe ? "" : " br-danger") + '" id="iosConfirmGo">' + escapeHtml(o.confirm) + "</button></li>" +
        '<li><button type="button" class="tpick-row br-action br-danger ios-confirm-destroy" id="iosConfirmOther">' + escapeHtml(o.other.confirm) + "</button></li></ul>"
      : '<div class="ios-confirm-msg" id="iosConfirmMsg">' + (o.title ? '<p class="ios-confirm-title">' + escapeHtml(o.title) + "</p>" : "") + msg +
        '<div class="ios-confirm-acts">' + cancel("fc-btn") +
        (o.confirm ? '<button type="button" class="fc-btn ' + (o.safe ? "fc-btn-primary fc-btn-block" : "ios-confirm-destroy") + '" id="iosConfirmGo">' + escapeHtml(o.confirm) + "</button>" : "") + "</div>";
    var s = openSheet({ className: "ios-confirm", html: '<div class="ios-confirm-scrim"></div>' +
      '<div class="ios-confirm-sheet" role="alertdialog" aria-modal="true" aria-labelledby="iosConfirmMsg"><div class="ios-confirm-group">' + body + "</div></div>" });
    var close = s.close;
    document.getElementById("iosConfirmCancel").addEventListener("click", close);
    if (o.confirm) document.getElementById("iosConfirmGo").addEventListener("click", function () { close(); o.onConfirm(); });
    if (o.other) document.getElementById("iosConfirmOther").addEventListener("click", function () { close(); o.other.onConfirm(); });
    document.getElementById("iosConfirmCancel").focus({ preventScroll: true });
  }

  // Every modal sheet's plumbing, written once: the host goes on the page
  // (replacing one already open of the same kind), Escape or a tap on its
  // scrim closes it, and focus goes back to whatever opened it.
  // o: { className, html, replace (selector, default the host's first
  // class), bodyClass (on <body> while open), onClose }
  // -> { host, close, opener } -- set opener to send focus somewhere else.
  // Sheets stack (a confirm over a picker): Escape closes only the top one.
  var sheetStack = [];
  // The keyboard leaves after the sheet does, and iOS may move the page
  // again as it goes, so the page is put back now and once it has settled.
  function restoreScroll(y) {
    function put() { if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y); }
    put();
    var vv = window.visualViewport;
    if (vv) {
      var done = function () { vv.removeEventListener("resize", done); put(); };
      vv.addEventListener("resize", done);
      setTimeout(function () { vv.removeEventListener("resize", done); }, 1000);
    }
  }
  function openSheet(o) {
    var sel = o.replace || "." + o.className.split(" ")[0];
    var old = document.querySelector(sel);
    if (old) { if (old.closeSheet) old.closeSheet(true); else old.remove(); }
    // Where the page was: typing in a sheet's field makes iOS scroll the
    // page to show it, and closing the sheet must put the page back.
    var s = { opener: document.activeElement, scrollY: window.scrollY };
    var host = s.host = document.createElement("div");
    host.className = o.className;
    host.innerHTML = o.html;
    document.body.appendChild(host);
    if (o.bodyClass) document.body.classList.add(o.bodyClass);
    var open = true;
    s.close = host.closeSheet = function (replaced) {
      if (!open) return;
      open = false;
      document.removeEventListener("keydown", onKey);
      var at = sheetStack.indexOf(s);
      if (at >= 0) sheetStack.splice(at, 1);
      host.remove();
      replaced = replaced === true; // a click handler passes its event
      if (o.bodyClass && !replaced) document.body.classList.remove(o.bodyClass);
      var to = s.opener;
      if (!replaced && to && to.focus && document.contains(to)) to.focus({ preventScroll: true });
      if (!replaced) restoreScroll(s.scrollY);
      if (o.onClose) o.onClose();
    };
    function onKey(e) { if (e.key === "Escape" && sheetStack[sheetStack.length - 1] === s) s.close(); }
    sheetStack.push(s);
    document.addEventListener("keydown", onKey);
    var scrim = host.querySelector(".ios-confirm-scrim, .tpick-scrim, .kanji-scrim");
    if (scrim) scrim.addEventListener("click", function () { s.close(); });
    return s;
  }

  // Something went wrong (a sync that failed, a name that isn't allowed):
  // the same sheet with what happened as its title, why in grey, and OK.
  function notice(title, message) { confirmSheet({ title: title, message: message }); }
  // The usual failed-write notice: what failed, and the reason if there is one.
  function failNotice(title, e) { notice(title, (e && e.message) || "Check your connection and try again."); }

  // Everything that matters on this device goes through here: `value` is the
  // text to store, or null to clear the key. True once it's on the device. A
  // refused write (storage full, or blocked) is never silent: a capsule says
  // so and stays until I close it or a later write of that key lands.
  // `smaller` gives a shorter text worth storing when the whole won't fit.
  var refused = {};
  function keep(key, value, smaller) {
    try {
      if (value === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, value);
    } catch (e) {
      if (smaller) return keep(key, smaller());
      console.warn("raume: couldn't save " + key + " on this device", e);
      if (!refused[key]) { refused[key] = true; storageToast(); }
      return false;
    }
    if (refused[key]) { delete refused[key]; if (!Object.keys(refused).length) closeStorageToast(); }
    return true;
  }
  function closeStorageToast() { var el = document.querySelector(".storage-toast"); if (el) el.remove(); }
  function storageToast() {
    closeStorageToast();
    var fc = window.RaumeStudy.flashcards, guest = !fc || !fc.store || fc.store.isGuestMode();
    var el = document.createElement("div");
    el.className = "undo-toast storage-toast";
    el.setAttribute("role", "alert");
    el.innerHTML = '<span class="undo-toast-msg">Not saved on this device: its storage is full or blocked. ' +
      (guest ? "Save a backup before closing raume." : "Keep raume open until it syncs.") + "</span>" +
      '<button type="button" class="fc-btn undo-toast-btn">OK</button>';
    el.querySelector("button").addEventListener("click", closeStorageToast);
    document.body.appendChild(el);
  }
  // raume open in two windows: each keeps its own copy in memory, so when the
  // other one saves `key`, `fn` drops or merges this one's. Not while this
  // window holds a change it couldn't save.
  function onOtherWindow(key, fn) {
    window.addEventListener("storage", function (e) { if (e.key === key && !refused[key]) fn(e.newValue); });
  }

  // Undo, as in Mail: a small glass capsule near the bottom after an action
  // that's easy to make by mistake -- what happened, and Undo. It stays for
  // six seconds (the clock stops while the pointer or focus is on it), a new
  // one replaces the last, and it's announced without moving focus.
  // o: { message, onUndo } -- onUndo may return a promise; a failed undo
  // says so in the same capsule instead of vanishing.
  var undoTimer = null;
  function undoToast(o) {
    var old = document.querySelector(".undo-toast:not(.storage-toast)");
    if (old) old.remove();
    clearTimeout(undoTimer);
    var el = document.createElement("div");
    el.className = "undo-toast" + (o.cls ? " " + o.cls : "");
    el.setAttribute("role", "status");
    el.innerHTML = '<span class="undo-toast-msg">' + escapeHtml(o.message) + "</span>" +
      '<button type="button" class="fc-btn undo-toast-btn">Undo</button>';
    document.body.appendChild(el);
    var held = false;
    // Over the on-screen keyboard, never behind it: a review keeps it up
    // between words, and Undo must show above it.
    var vv = window.visualViewport;
    function lift() {
      var over = vv ? window.innerHeight - (vv.offsetTop + vv.height) : 0;
      el.classList.toggle("undo-toast-kb", over > 1);
      if (over > 1) el.style.setProperty("--kb-lift", Math.round(over) + "px"); else el.removeAttribute("style");
    }
    if (vv) { lift(); vv.addEventListener("resize", lift); vv.addEventListener("scroll", lift); }
    function close() {
      clearTimeout(undoTimer);
      if (vv) { vv.removeEventListener("resize", lift); vv.removeEventListener("scroll", lift); }
      if (el.isConnected) el.remove();
    }
    function arm() { clearTimeout(undoTimer); if (!held) undoTimer = setTimeout(close, 6000); }
    function hold(on) { held = on; arm(); }
    el.addEventListener("mouseenter", function () { hold(true); });
    el.addEventListener("mouseleave", function () { hold(el.contains(document.activeElement)); });
    el.addEventListener("focusin", function () { hold(true); });
    el.addEventListener("focusout", function (e) { hold(!!(e.relatedTarget && el.contains(e.relatedTarget))); });
    var btn = el.querySelector(".undo-toast-btn");
    btn.addEventListener("click", function () {
      btn.disabled = true;
      var undone;
      try { undone = Promise.resolve(o.onUndo()); } catch (e) { undone = Promise.reject(e); }
      undone.then(close, function (e) {
        el.querySelector(".undo-toast-msg").textContent = "Couldn’t undo — " + ((e && e.message) || "check your connection.");
        btn.remove();
        held = false; arm();
      });
    });
    arm();
    return close;
  }

  // Swipe a list row left for its action, as in Mail: the row slides and the
  // action shows behind it on the right -- let go past halfway and it stays
  // open (tap the action, or anywhere else to close); a long swipe runs it
  // at once. Always the same as a button the row already shows, so the
  // swipe is only a shortcut. Touch and pen only (a mouse has the button);
  // a gesture that starts at the screen's left edge is the system's back
  // swipe, and one that goes more up/down than sideways is a scroll -- both
  // are left alone (rows are touch-action: pan-y, so scrolling never waits).
  // The slide is drawn through one constructed sheet, never a style attribute.
  // o: { rows: selector, action(row) -> { label, tone: "destructive" |
  //      "", button } or null } -- `button` is the row's own control.
  var swipeSheet = null, swipeOpen = null;
  function swipeSet(px) {
    if (!swipeSheet) return;
    swipeSheet.replaceSync(".swipe-live { transform: translateX(" + Math.round(px) + "px); }");
  }
  function swipeClose(instant) {
    var row = swipeOpen;
    swipeOpen = null;
    if (!row) return;
    row.classList.toggle("swipe-settle", !instant);
    swipeSet(0);
    setTimeout(function () {
      if (swipeOpen === row) return;
      row.classList.remove("swipe-live", "swipe-settle");
      var act = row.querySelector(".swipe-action");
      if (act) act.remove();
    }, instant ? 0 : 260);
  }
  function swipeRows(o) {
    if (!swipeSheet && "adoptedStyleSheets" in document) {
      try { swipeSheet = new CSSStyleSheet(); document.adoptedStyleSheets = document.adoptedStyleSheets.concat([swipeSheet]); } catch (e) { swipeSheet = false; }
    }
    if (!swipeSheet) return;
    var ACTION_W = 88, EDGE = 24;
    var g = null;
    document.addEventListener("pointerdown", function (e) {
      if (swipeOpen && !swipeOpen.contains(e.target)) swipeClose();
      if (e.pointerType === "mouse" || e.clientX < EDGE) return;
      var row = e.target.closest && e.target.closest(o.rows);
      if (!row || e.target.closest("input, textarea, select")) return;
      var a = o.action(row);
      if (!a) return;
      g = { row: row, a: a, x: e.clientX, y: e.clientY, dx: 0, axis: null, base: swipeOpen === row ? -ACTION_W : 0 };
    }, { passive: true });
    document.addEventListener("pointermove", function (e) {
      if (!g) return;
      var dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.axis) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        g.axis = Math.abs(dx) > Math.abs(dy) * 1.3 ? "x" : "y";
        if (g.axis === "y") { g = null; return; }
        if (swipeOpen && swipeOpen !== g.row) swipeClose(true);
        var row = g.row;
        if (!row.querySelector(".swipe-action")) {
          var btn = document.createElement("button");
          btn.type = "button";
          btn.className = "swipe-action" + (g.a.tone ? " swipe-" + g.a.tone : "");
          btn.textContent = g.a.label;
          var target = g.a.button;
          btn.addEventListener("click", function (ev) { ev.stopPropagation(); swipeClose(true); target.click(); });
          row.appendChild(btn);
        }
        row.classList.remove("swipe-settle");
        row.classList.add("swipe-live");
        swipeOpen = row;
      }
      g.dx = Math.min(0, g.base + dx);
      swipeSet(g.dx);
    }, { passive: true });
    function end() {
      if (!g) return;
      var gest = g;
      g = null;
      if (gest.axis !== "x") return;
      var row = gest.row, w = row.getBoundingClientRect().width;
      if (gest.dx < -w * 0.6) { swipeClose(true); gest.a.button.click(); return; }
      if (gest.dx < -ACTION_W / 2) { row.classList.add("swipe-settle"); swipeSet(-ACTION_W); swipeOpen = row; return; }
      swipeClose();
    }
    document.addEventListener("pointerup", end, { passive: true });
    document.addEventListener("pointercancel", function () { if (g && g.axis !== "x") g = null; else end(); }, { passive: true });
    window.addEventListener("scroll", function () { if (swipeOpen && !g) swipeClose(); }, { passive: true });
  }

  // A phone's bottom sheet follows a finger down and closes, as iOS's do: past
  // a third of its height, or a quick flick; let go sooner and it settles
  // back. It closes by pressing the sheet's own scrim, so a swipe and a tap
  // outside are one thing. A list inside scrolls first: the sheet moves only
  // once everything under the finger is at its top, or from a pinned head.
  // Left alone: a sheet I
  // type or pick several in (a swipe would lose it), a confirmation, and
  // anything with its own drag (a writing pad).
  (function swipeSheets() {
    var SHEETS = ".options-sheet, .tindex-menu, .fc-xw-sheet, .wp-sheet, .kanji-sheet, .tpick-sheet, .icon-picker, .ios-confirm-sheet";
    var SCRIMS = ".options-scrim, .tindex-scrim, .fc-xw-scrim, .wp-scrim, .kanji-scrim, .tpick-scrim, .icon-picker-scrim, .ios-confirm-scrim";
    var KEEP = 'form, textarea, [contenteditable], input[type="text"], input[type="email"], input[type="password"], input[type="url"], ' +
      "input:not([type]), .tpick-done, .ios-confirm-cancel, .ios-confirm-destroy";
    var SLOP = 8, css = null, g = null;
    if ("adoptedStyleSheets" in document) {
      try { css = new CSSStyleSheet(); document.adoptedStyleSheets = document.adoptedStyleSheets.concat([css]); } catch (e) { css = null; }
    }
    function slide(px) { if (css) css.replaceSync(".sheet-drag { translate: 0 " + Math.round(px) + "px; }"); }
    function atTop(node, sheet) {
      for (var el = node; el && el.nodeType === 1; el = el.parentElement) {
        if (el.scrollTop > 0 || getComputedStyle(el).touchAction === "none") return false;
        if (el === sheet) return true;
      }
      return false;
    }
    function scrimOf(sheet) {
      return [].filter.call(sheet.parentElement.children, function (el) { return el.matches(SCRIMS) && !el.hidden; }).pop();
    }
    function settle(sheet, px, then) {
      sheet.classList.add("sheet-settle");
      slide(px);
      setTimeout(function () {
        if (then) then();
        sheet.classList.remove("sheet-drag", "sheet-settle");
        if (!g) slide(0);
      }, 260);
    }
    document.addEventListener("touchstart", function (e) {
      g = null;
      var sheet = e.touches.length === 1 && e.target.closest && e.target.closest(SHEETS);
      if (!sheet || sheet.classList.contains("sheet-settle") || !window.matchMedia || !window.matchMedia("(max-width: 640px)").matches) return;
      if (sheet.querySelector(KEEP) || !scrimOf(sheet) || !(e.target.closest(".ks-top") || atTop(e.target, sheet))) return;
      g = { sheet: sheet, x: e.touches[0].clientX, y: e.touches[0].clientY, dy: 0, on: false, at: e.timeStamp };
    }, { passive: true });
    document.addEventListener("touchmove", function (e) {
      if (!g) return;
      if (e.touches.length !== 1) { end(false); return; }
      var dx = e.touches[0].clientX - g.x, dy = e.touches[0].clientY - g.y;
      if (!g.on) {
        if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
        if (dy <= Math.abs(dx) || !e.cancelable) { g = null; return; }   // a scroll, or the kanji sheet's sideways step
        g.on = true;
        g.sheet.classList.add("sheet-drag");
      }
      if (e.cancelable) e.preventDefault();
      // The speed of the last stretch, so a pause before letting go isn't a flick.
      g.v = (dy - g.dy) / Math.max(1, e.timeStamp - g.at);
      g.dy = dy; g.at = e.timeStamp;
      slide(Math.max(0, dy - SLOP));
    }, { passive: false });
    function end(released, now) {
      var d = g;
      g = null;
      if (!d || !d.on) return;
      var h = d.sheet.offsetHeight, flick = d.v > 0.5 && now - d.at < 80;
      if (!released || !d.sheet.isConnected || !(d.dy > h / 3 || (flick && d.dy > 30))) { settle(d.sheet, 0); return; }
      settle(d.sheet, h, function () { var scrim = d.sheet.isConnected && scrimOf(d.sheet); if (scrim) scrim.click(); });
    }
    document.addEventListener("touchend", function (e) { end(true, e.timeStamp); }, { passive: true });
    document.addEventListener("touchcancel", function () { end(false); }, { passive: true });
  })();

  // What an icon means, the way iPadOS and the Mac say it: rest the pointer
  // on any control drawn as a bare glyph and its name appears in a small
  // glass label under it after half a second (moving straight on to the next
  // glyph shows that one at once). A finger has no hover, so -- like the
  // Large Content Viewer on an iOS tab bar -- touching and holding a glyph
  // shows its name while it's held, and letting go then does nothing; a
  // plain tap still acts. The name is the control's own: its title (taken
  // over so the browser's tooltip doesn't show too), else its aria-label.
  // Controls with words on them already say what they are and are left alone.
  // Placed through one constructed sheet, never a style attribute.
  var TIP_TARGETS = 'button, a[href], [role="button"], [role="tab"], [role="menuitem"], [role="img"][aria-label], [data-tip]';
  // A speaker says what it does by itself, so it never pops a name.
  var SOUND_BUTTONS = ".jp-speak-btn, .nw-say, .fc-ls-play, .fc-ls-say, .fc-kt-say";
  function iconLabel(el) {
    // A surface I draw on (the writing pads) is no glyph: a finger
    // resting to start a stroke mustn't pop its name over the writing.
    if (!el || el.disabled || el.hasAttribute("data-no-tip") || el.matches(SOUND_BUTTONS)) return "";
    var text = el.innerText != null ? el.innerText : el.textContent;
    if (String(text || "").trim()) return "";
    if (el.hasAttribute("title")) {
      if (el.title) el.setAttribute("data-tip", el.title);
      el.removeAttribute("title");
    }
    return (el.getAttribute("data-tip") || el.getAttribute("aria-label") || "").trim();
  }
  (function iconTips() {
    if (!("adoptedStyleSheets" in document) || !window.PointerEvent) return;
    var sheet;
    try { sheet = new CSSStyleSheet(); document.adoptedStyleSheets = document.adoptedStyleSheets.concat([sheet]); } catch (e) { return; }
    var tip = null, owner = null, pending = null, timer = 0, warmUntil = 0, hold = null, swallowClick = 0;
    function hide() {
      clearTimeout(timer);
      pending = null;
      if (tip && owner) warmUntil = Date.now() + 400;
      if (tip) tip.remove();
      tip = owner = null;
    }
    // Under the glyph with a mouse; above it for a finger, which covers
    // what's below. Flips side when there's no room, kept on screen.
    function show(el, label, above) {
      hide();
      tip = document.createElement("div");
      tip.className = "icon-tip";
      tip.setAttribute("aria-hidden", "true");
      tip.textContent = label;
      document.body.appendChild(tip);
      var r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, gap = above ? 14 : 8;
      var left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8));
      var top = above ? r.top - h - gap : r.bottom + gap;
      if (top < 8) top = r.bottom + gap;
      else if (top + h > window.innerHeight - 8) top = r.top - h - gap;
      sheet.replaceSync(".icon-tip { left: " + Math.round(left) + "px; top: " + Math.round(top) + "px; }");
      owner = el;
    }
    document.addEventListener("pointerover", function (e) {
      if (e.pointerType !== "mouse") return;
      var el = e.target.closest && e.target.closest(TIP_TARGETS);
      if (el && (el === owner || el === pending)) return;
      if (!el) { if ((owner || pending) && !(owner || pending).contains(e.target)) hide(); return; }
      var label = iconLabel(el);
      var warm = !!tip || Date.now() < warmUntil;
      hide();
      if (!label) return;
      if (warm) show(el, label, false);
      else {
        pending = el;
        timer = setTimeout(function () { if (el.isConnected && el.matches(":hover")) show(el, label, false); }, 500);
      }
    });
    document.addEventListener("pointerout", function (e) {
      if (e.pointerType !== "mouse") return;
      var el = e.target.closest && e.target.closest(TIP_TARGETS);
      if (el && !el.contains(e.relatedTarget)) hide();
    });
    document.addEventListener("pointerdown", function (e) {
      hide();
      if (e.pointerType === "mouse" || !e.isPrimary) return;
      var el = e.target.closest && e.target.closest(TIP_TARGETS);
      var label = el && iconLabel(el);
      if (!label) return;
      hold = { el: el, x: e.clientX, y: e.clientY };
      timer = setTimeout(function () { if (hold && hold.el === el) { show(el, label, true); hold.shown = true; } }, 500);
    }, { passive: true });
    document.addEventListener("pointermove", function (e) {
      if (hold && !hold.shown && Math.abs(e.clientX - hold.x) + Math.abs(e.clientY - hold.y) > 10) { hold = null; clearTimeout(timer); }
    }, { passive: true });
    function release() {
      if (hold && hold.shown) swallowClick = Date.now() + 600;
      hold = null;
      hide();
    }
    document.addEventListener("pointerup", release, { passive: true });
    document.addEventListener("pointercancel", release, { passive: true });
    // A held glyph that's let go is a look, not a tap.
    document.addEventListener("click", function (e) {
      if (Date.now() < swallowClick) { swallowClick = 0; e.preventDefault(); e.stopPropagation(); }
    }, true);
    document.addEventListener("contextmenu", function (e) { if (hold) e.preventDefault(); });
    window.addEventListener("scroll", hide, { passive: true, capture: true });
    document.addEventListener("keydown", hide);
  })();

  // The focus ring (css/site.css --ring) is for getting about with Tab: it
  // shows from that key until the next click or tap, never after one.
  document.addEventListener("keydown", function (e) {
    if (e.key === "Tab") document.documentElement.setAttribute("data-keys", "");
  }, true);
  document.addEventListener("pointerdown", function () {
    document.documentElement.removeAttribute("data-keys");
  }, { passive: true, capture: true });

  // The study cards' Check button: an arrow at the trailing end of the
  // answer line, like Messages' send. Return still checks; this is the
  // visible way to. It never takes focus from the field (a phone's keyboard
  // stays up) -- see keepFieldFocus.
  // One chevron for the whole app, iOS's disclosure indicator: a 13px
  // glyph, one stroke weight; "right" for a row that opens something,
  // "down" for a fold (CSS turns it), "updown" for a pop-up value. Colour
  // comes from where it sits (--faint on a row, the tint on a control).
  var CHEVRON_PATHS = {
    right: "M6.5 3.5 12 9l-5.5 5.5",
    left: "M11.5 3.5 6 9l5.5 5.5",
    down: "M3.5 6.5 9 12l5.5-5.5",
    updown: "M5.5 7 9 3.5 12.5 7M5.5 11 9 14.5 12.5 11"
  };
  function chevron(dir, cls) {
    return '<svg' + (cls ? ' class="' + cls + '"' : "") + ' viewBox="0 0 18 18" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + CHEVRON_PATHS[dir] + '"/></svg>';
  }
  // One checkmark for every chosen list row (a sheet's table, a kana group,
  // a puzzle or setting picked on a setup screen), trailing the row in the
  // tint.
  // Filter: raume's one filter control -- the word, in the reference bar's
  // white Options capsule, a dot while it narrows what's shown. Its menu
  // (the items) is the caller's; the wrapper is a .section-menu.bar-capsule.
  function filterButtonHtml(on) {
    return '<button type="button" class="section-menu-btn options-btn' + (on ? ' is-on' : '') + '" aria-haspopup="true" aria-expanded="false" aria-label="Filter">Filter</button>';
  }
  var CHECK_GLYPH = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 4.8"/></svg>';
  // Every focus mode's toolbar row (any study activity -- a review, a kana
  // drill, a game or a puzzle): ‹ and its name, what it's doing, then ⋯.
  // crosswords.js builds the games' own; a study session's is studyBarHtml:
  // ‹ ends the session (every rating is already saved), the count, and ⋯
  // with Undo rating (a review's, while there's one to take back), End
  // session and Help -- Help is a push, so its ‹ comes back to the
  // card I left.
  var BACK_ICON = '<svg class="fc-xw-title-back" viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.5 3.5 6 9l5.5 5.5"/></svg>';
  var MENU_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="4" cy="9" r="1.45"/><circle cx="9" cy="9" r="1.45"/><circle cx="14" cy="9" r="1.45"/></svg>';
  var END_ICON = '<svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M5 5l8 8M13 5l-8 8"/></svg>';
  var HELP_ICON = '<svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="9" r="7"/><path d="M7 7.1a2 2 0 0 1 3.9.6c0 1.3-1.9 1.7-1.9 2.9"/><circle cx="9" cy="12.9" r=".8" fill="currentColor" stroke="none"/></svg>';
  var UNDO_ICON = '<svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 4 3 7.5 6.5 11"/><path d="M3.5 7.5h7a4 4 0 0 1 0 8H8"/></svg>';
  function studyBarHtml(name) {
    var item = function (action, label, icon, hidden) {
      return '<button type="button" class="fc-xw-menu-item" role="menuitem" data-study="' + action + '"' + (hidden ? " hidden" : "") + '>' +
        '<span class="menu-item-ic" aria-hidden="true">' + icon + '</span><span class="menu-item-tx">' + label + "</span></button>";
    };
    return '<div class="fc-xw-actions fc-study-bar">' +
      '<button type="button" class="fc-xw-title" data-study="end" aria-label="' + name + ' — end session">' + BACK_ICON +
      '<span class="fc-xw-title-text">' + name + "</span></button>" +
      '<div class="fc-xw-actions-end"><span class="fc-ws-count fc-review-progress"></span>' +
      '<div class="section-menu fc-xw-menu">' +
      '<button type="button" class="section-menu-btn" aria-haspopup="true" aria-expanded="false" aria-label="More">' + MENU_ICON + "</button>" +
      '<div class="section-menu-list fc-xw-menu-list" role="menu" hidden>' +
      item("undo", "Undo rating", UNDO_ICON, true) + item("end", "End session", END_ICON) + item("help", "Help", HELP_ICON) + "</div></div></div>" +
      // Settings › Time per card: a hairline under the row that drains in
      // the tint (cardTimer below). No track, so it never reads as a
      // second progress bar.
      '<div class="fc-card-timer" hidden><span class="fc-card-timer-fill"></span></div></div>';
  }
  // A study card's clock (Settings › Time per card): start() runs it for
  // one card, keyed so a redraw of the same card picks up where it was;
  // stop() ends it once the card is answered. Time only counts while I can
  // see the card -- not while raume is in the background, the ⋯ menu is
  // open or the toolbar isn't on screen (Help opened mid-session). The
  // drain is a Web Animation (no style attribute, and pause / play for
  // free); the count itself is a short tick, so it works without one.
  var cardTimer = (function () {
    var st = null;
    function held() {
      return document.hidden || !st.host.isConnected || !!st.host.closest("[hidden]") ||
        !!st.host.parentNode.querySelector(".section-menu-list:not([hidden])");
    }
    function stop() {
      if (!st) return;
      clearInterval(st.tick);
      if (st.anim) st.anim.cancel();
      if (st.host) st.host.hidden = true;
      st = null;
    }
    function start(host, key, ms, onExpire) {
      if (!host) return;
      if (st && st.key === key && st.host === host && st.ms === ms) return;
      var left = st && st.key === key && st.ms === ms ? st.left : ms;
      stop();
      if (!(ms > 0)) { host.hidden = true; return; }
      host.hidden = false;
      var fill = host.firstChild;
      st = { host: host, key: key, ms: ms, left: left, last: Date.now(), anim: null };
      if (fill && fill.animate) {
        st.anim = fill.animate([{ transform: "scaleX(" + left / ms + ")" }, { transform: "scaleX(0)" }],
          { duration: left, easing: "linear", fill: "forwards" });
      }
      var me = st;
      st.tick = setInterval(function () {
        if (st !== me) return;
        var now = Date.now(), dt = Math.min(now - me.last, 400);
        me.last = now;
        if (held()) {
          if (me.anim && me.anim.playState === "running") me.anim.pause();
          // Toolbar gone (another tab): stop ticking, keep the time
          // left -- start() with the same key resumes it.
          if (!me.host.isConnected) { clearInterval(me.tick); if (me.anim) me.anim.cancel(); st = { key: me.key, ms: me.ms, left: me.left, host: null }; }
          return;
        }
        if (me.anim && me.anim.playState === "paused") me.anim.play();
        me.left -= dt;
        if (me.left <= 0) { stop(); onExpire(); }
      }, 200);
    }
    return { start: start, stop: stop };
  })();
  // The ⋯ itself opens and closes by interactions.js's shared handler; a
  // chosen item closes it here.
  function bindStudyBar(root, endSession, undoRating) {
    var bar = root.querySelector(".fc-study-bar");
    if (!bar) return;
    bar.addEventListener("click", function (e) {
      var t = e.target.closest("[data-study]");
      if (!t) return;
      var list = bar.querySelector(".section-menu-list");
      list.hidden = true;
      bar.querySelector(".section-menu-btn").setAttribute("aria-expanded", "false");
      if (t.dataset.study === "end") { endSession(); return; }
      if (t.dataset.study === "undo") { undoRating(); return; }
      window.RaumeStudy.vocab.showHelpPage({ topic: "reviewing" });
    });
  }
  // The send arrow: a review card's Check and Word chain's Answer both draw it.
  var SEND_ICON = '<svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 15V3.5M4 8.5l5-5 5 5"/></svg>';
  // The big speaker a listening question starts from (Listening, a
  // listening review card): it says a word, it doesn't play media, so no
  // ▶. The viewBox nudges it 0.5 right so the cone and waves sit optically
  // centred in the circle.
  var LISTEN_ICON = '<svg viewBox="0.5 0 18 18" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 7v4h3l4 3V4L5 7H2Z"/><path d="M12 6.3a3 3 0 0 1 0 5.4"/><path d="M14.2 4.3a6 6 0 0 1 0 9.4"/></svg>';
  var CHECK_BUTTON_HTML = '<button type="submit" class="fc-check-btn" aria-label="Check answer">' + SEND_ICON + '</button>';
  // A review's answer, the same in every study card (words, kana, the
  // handwriting pad): the answer in its grey well, then one centred line --
  // the verdict mark with what I typed -- and anything after it (a diff
  // note, Same sound). `kind` is ok / almost / bad.
  var VERDICT_ICONS = {
    ok: '<svg width="10" height="10" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path pathLength="100" d="M4 9.5l3.2 3.2L14 5.8"/></svg>',
    bad: '<svg width="9" height="9" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path pathLength="100" d="M4.5 4.5l9 9M13.5 4.5l-9 9"/></svg>',
    // Time's up isn't a wrong answer: a clock, never the ✕.
    time: '<svg width="11" height="11" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path pathLength="100" d="M9 2.5a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13Z"/><path pathLength="100" d="M9 5.5V9l2.4 1.6"/></svg>',
    almost: '<svg width="11" height="11" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path pathLength="100" d="M9 2.5L16 15.5H2z"/><path pathLength="100" d="M9 7.2v3.4"/><path pathLength="100" d="M9 13.1v.1"/></svg>'
  };
  function answerStageHtml(kind, wellHtml, lineHtml, afterHtml) {
    return '<div class="fc-stage"><div class="fc-answer-well">' + wellHtml + "</div>" +
      '<div class="fc-stage-typed"><span class="fc-verdict-badge fc-verdict-badge-' + kind + '">' + VERDICT_ICONS[kind] + "</span>" +
      "<span>" + lineHtml + "</span></div>" + (afterHtml || "") + "</div>";
  }
  // "You wrote “soto”", or "No answer" for a blank one. `typedHtml` is
  // already escaped (it may carry the letter marks).
  function youWroteHtml(typedHtml) {
    return typedHtml ? "You wrote “" + typedHtml + "”" : "No answer";
  }
  // The end of a study session (word cards, kana), one white card in three
  // layers: the score -- Done at the top right, "7 / 9" large with what it
  // counts under it, and a bar of one segment per word (right teal, missed
  // apricot) -- then a grey strip of stat cells (time, streak, mastered),
  // then the words themselves as tiles, missed first, each group headed by
  // its ✓ / ✕ mark and count. A tile is the word alone (a verb by its
  // dictionary form), nothing to tap.
  // `items`: [{ html, missed }]; `stats`: [{ tile, glyph, value,
  // label }]; `noun` what the score counts; `primaryHtml` the one button.
  var SUMMARY_GLYPHS = {
    time: '<circle cx="9" cy="9" r="6.5"/><path d="M9 5.5V9l2.4 1.6"/>',
    streak: '<path d="M9 16c2.8 0 4.5-1.9 4.5-4.3 0-2.9-2.4-4.3-3.2-7.2-.9 1.6-1.3 2.6-1.3 3.9-.9-.6-1.4-1.4-1.6-2.4C6 7.4 4.5 9.2 4.5 11.7 4.5 14.1 6.2 16 9 16Z"/>',
    mastered: '<path d="M9 2.5l2 4.3 4.6.5-3.4 3.1 1 4.6L9 12.6 4.8 15l1-4.6-3.4-3.1 4.6-.5z"/>',
    cards: '<rect x="3.5" y="5" width="9" height="10" rx="2"/><path d="M6.5 3h6a2 2 0 0 1 2 2v8"/>',
    speed: '<path d="M10.2 2.5 4.5 10h4.2l-.9 5.5 5.7-7.5H9.3z"/>'
  };
  function sessionSummaryHtml(o) {
    var items = o.items || [];
    var missed = items.filter(function (it) { return it.missed; }), right = items.filter(function (it) { return !it.missed; });
    var tiles = function (list) {
      return '<div class="fc-done-tiles">' + list.map(function (it) {
        // A verb shows its dictionary form only: two forms stacked made its
        // tile, and the row beside it, twice as tall as the rest.
        var html = String(it.html).split('<span class="fc-jp-slash">')[0];
        // How wide the word runs, in characters at the answer size: its
        // text, or a longer reading over it (furigana is 10 / 17 of it).
        var rts = html.match(/<rt[^>]*>[\s\S]*?<\/rt>/g) || [];
        var em = rts.reduce(function (m, rt) { return Math.max(m, rt.replace(/<[^>]+>/g, "").length * 10 / 17); },
          html.replace(/<rt[^>]*>[\s\S]*?<\/rt>/g, "").replace(/<[^>]+>/g, "").trim().length);
        return '<span class="fc-done-tile' + (it.missed ? " fc-done-tile-missed" : " fc-done-tile-right") + '" data-em="' + Math.round(em * 100) / 100 + '">' +
          '<span class="fc-done-jp" lang="ja">' + html + "</span></span>";
      }).join("") + "</div>";
    };
    var group = function (kind, name, list) {
      return list.length ? '<p class="fc-done-head"><span class="fc-verdict-badge fc-verdict-badge-' + kind + '">' + VERDICT_ICONS[kind] + "</span>" +
        "<span>" + name + '</span><span class="fc-done-count">' + list.length + "</span></p>" + tiles(list) : "";
    };
    var stats = (o.stats || []).map(function (st) {
      return '<div class="fc-done-stat"><span class="set-tile" data-tile="' + st.tile + '"><svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        SUMMARY_GLYPHS[st.glyph] + '</svg></span><span class="fc-done-stat-text"><span class="fc-done-stat-value">' + escapeHtml(st.value) +
        '</span><span class="fc-done-stat-label">' + escapeHtml(st.label) + "</span></span></div>";
    }).join("");
    var head = items.length
      ? '<p class="fc-session-done-title" tabindex="-1" aria-label="' + right.length + " of " + items.length + " " + escapeHtml(o.noun) + ' right">' +
          right.length + '<span class="fc-done-of"> / ' + items.length + "</span></p>" +
        '<p class="fc-done-cap">' + escapeHtml(o.noun) + " right</p>" +
        '<div class="fc-done-bar" aria-hidden="true">' + missed.concat(right).map(function (it) {
          return '<i class="' + (it.missed ? "fc-done-seg-missed" : "fc-done-seg-right") + '"></i>';
        }).join("") + "</div>"
      : '<p class="fc-session-done-title fc-session-done-title-empty" tabindex="-1">Nothing to review right now</p>';
    return '<div class="fc-session-done">' +
      '<div class="fc-done-top"><button type="button" class="done-btn" id="' + o.doneId + '">Done</button></div>' +
      head + (o.sub ? '<p class="fc-session-done-stats">' + escapeHtml(o.sub) + "</p>" : "") +
      (stats ? '<div class="fc-done-stats">' + stats + "</div>" : "") +
      group("bad", "To look at again", missed) + group("ok", "Right", right) +
      (o.primaryHtml ? '<div class="fc-cta-row">' + o.primaryHtml + "</div>" : "") + "</div>";
  }
  // A word wider than one column spans as many as it needs, the whole row
  // at most (a sentence then breaks between phrases), so a word never
  // breaks inside itself and no tile is wider than its word asks. Measured
  // against the grid's real columns, so it holds at every width.
  function fitSummaryTiles(root) {
    (root || document).querySelectorAll(".fc-done-tiles").forEach(function (grid) {
      var gs = getComputedStyle(grid), cols = gs.gridTemplateColumns.split(" ").length, gap = parseFloat(gs.columnGap) || 0;
      var colW = (grid.clientWidth - gap * (cols - 1)) / cols, first = grid.firstElementChild;
      if (!first || !(colW > 0)) return;
      var ts = getComputedStyle(first), pad = parseFloat(ts.paddingLeft) + parseFloat(ts.paddingRight);
      var fs = parseFloat(getComputedStyle(first.firstElementChild).fontSize);
      grid.querySelectorAll(".fc-done-tile").forEach(function (t) {
        var span = Math.min(cols, Math.ceil((+t.getAttribute("data-em") * fs + pad + gap) / (colW + gap)));
        t.classList.toggle("fc-done-tile-2", span === 2 && cols > 2);
        t.classList.toggle("fc-done-tile-3", span === 3 && cols > 3);
        t.classList.toggle("fc-done-tile-row", span > 1 && span >= Math.min(cols, 4));
      });
    });
  }
  window.addEventListener("resize", function () { if (document.querySelector(".fc-done-tiles")) fitSummaryTiles(document); });
  function keepFieldFocus(form) {
    var btn = form && form.querySelector(".fc-check-btn");
    if (btn) btn.addEventListener("mousedown", function (e) { e.preventDefault(); });
  }
  // Answer feel, shared by the pick-one games (Listening and Sentences'
  // choices) and Kana's pair cards: the right tile washes teal from the
  // middle out and a ✓ draws itself in its corner -- with a small springy
  // press if it was
  // my pick, or a teal ring if I picked another; a wrong pick washes
  // apricot with a shake and a ✕. Colours and marks come from the existing
  // fc-mt-right / fc-mt-wrong classes; this adds only the motion.
  var MARK_RIGHT = '<svg class="fc-fb-mark" viewBox="0 0 18 18" aria-hidden="true"><path pathLength="100" d="M4 9.5l3.2 3L14 5.5"/></svg>';
  var MARK_WRONG = '<svg class="fc-fb-mark" viewBox="0 0 18 18" aria-hidden="true"><path pathLength="100" d="M5.5 5.5l7 7M12.5 5.5l-7 7"/></svg>';
  function answerFeel(rightBtn, pickedBtn) {
    if (rightBtn) {
      rightBtn.classList.add("fc-fb", pickedBtn === rightBtn ? "fc-fb-press" : "fc-fb-ring");
      rightBtn.insertAdjacentHTML("beforeend", MARK_RIGHT);
    }
    if (pickedBtn && pickedBtn !== rightBtn) {
      pickedBtn.classList.add("fc-fb");
      pickedBtn.insertAdjacentHTML("beforeend", MARK_WRONG);
    }
  }
  // What's in sight, top and bottom, in getBoundingClientRect's own
  // coordinates. Never visualViewport.offsetTop: iOS's scrollY already
  // counts its slide over the keyboard, so adding it counts it twice.
  function inSight() {
    var vv = window.visualViewport, top = vv ? vv.pageTop - window.scrollY : 0;
    return { top: top, bottom: top + (vv ? vv.height : window.innerHeight) };
  }
  // That kept focus leaves the on-screen keyboard up after Check, and on
  // an iPad in landscape it covers the answer and the ratings that just
  // appeared under the field. Scroll the rating row up above it; with no
  // keyboard (the visual viewport is the whole window) nothing moves.
  function showAboveKeyboard(el) {
    var vv = window.visualViewport;
    if (!el || !vv || vv.height >= window.innerHeight - 1) return;
    requestAnimationFrame(function () {
      if (el.isConnected && el.getBoundingClientRect().bottom > inSight().bottom) el.scrollIntoView({ block: "end" });
    });
  }
  // A card's field is focused by code, not a tap, so Safari doesn't
  // scroll it clear of the keyboard as it rises: a kana card's big prompt
  // left the field under it. Lift the field, or once checked the ratings.
  if (window.visualViewport) window.visualViewport.addEventListener("resize", function () {
    var field = document.activeElement, card = field && field.closest && field.closest(".fc-review-card");
    if (card && field.matches(".fc-answer-form input")) showAboveKeyboard(card.querySelector(".fc-rating-row") || field.form || field);
  });

  // Tapping the tab I'm already on scrolls back to the top, as in every
  // iOS app; only once I'm at the top does a second tap do the tab's
  // own thing (re-open the section, back to the tab's first screen).
  // Returns true when it scrolled, so the caller stops there.
  function scrollToTopFirst() {
    if ((window.scrollY || window.pageYOffset || 0) < 4) return false;
    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    return true;
  }

  return { escapeHtml: escapeHtml, LOCALE: LOCALE, dateText: dateText, timeText: timeText, numberText: numberText, compareText: compareText, isoDay: isoDay, dateOf: dateOf, singularEnglish: singularEnglish, shareMeaning: shareMeaning, uuid: uuid, timeId: timeId, shuffle: shuffle, plural: plural, composeText: composeText, toHiragana: toHiragana, toKatakana: toKatakana, foldKana: foldKana, foldScript: foldScript, englishHtml: englishHtml, ENGLISH_ARTICLE: ENGLISH_ARTICLE, speech: speech, releaseAudio: releaseAudio, confirmSheet: confirmSheet, openSheet: openSheet, notice: notice, failNotice: failNotice, undoToast: undoToast, keep: keep, onOtherWindow: onOtherWindow, swipeRows: swipeRows, iconLabel: iconLabel, CHECK_BUTTON_HTML: CHECK_BUTTON_HTML, LISTEN_ICON: LISTEN_ICON, SEND_ICON: SEND_ICON, BACK_ICON: BACK_ICON, MENU_ICON: MENU_ICON, studyBarHtml: studyBarHtml, bindStudyBar: bindStudyBar, cardTimer: cardTimer, answerStageHtml: answerStageHtml, sessionSummaryHtml: sessionSummaryHtml, fitSummaryTiles: fitSummaryTiles, youWroteHtml: youWroteHtml, chevron: chevron, CHECK_GLYPH: CHECK_GLYPH, filterButtonHtml: filterButtonHtml, keepFieldFocus: keepFieldFocus, inSight: inSight, showAboveKeyboard: showAboveKeyboard, scrollToTopFirst: scrollToTopFirst, answerFeel: answerFeel, MARK_RIGHT: MARK_RIGHT, MARK_WRONG: MARK_WRONG };
})();
