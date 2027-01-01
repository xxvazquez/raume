// Nothing I write may be lost: the parts of raume that talk to the account,
// run against an in-memory copy of it. The real app is loaded in jsdom and
// signed in; the network, the device's storage and a second window are then
// made to fail in the ways they do: offline, a reply that never arrives,
// another device getting there first, no room left, two windows at once.
// It proves the app's own logic, not Supabase or a browser.
const path = require("path");
const fs = require("fs");
const { JSDOM, VirtualConsole, requestInterceptor } = require("jsdom");

const ROOT = path.resolve(__dirname, "..");
const ORIGIN = "http://raume.test/";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
const wait = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
function check(label, ok, got) { if (ok) console.log("  ok  " + label); else { failures++; console.error("  FAIL " + label + (got ? ": " + got : "")); } }

// The account: the tables' keys, unique rules and the Journal's own clock.
const UNIQUE = {
  review_logs: [["client_review_id"]], kana_review_logs: [["client_review_id"]], flashcards: [["user_id", "vocab_id", "direction"]],
  kana_cards: [["user_id", "kana_id", "direction"]], journal_entries: [["user_id", "day"]], stat_records: [["user_id", "kind", "key"]], flashcard_settings: [["user_id"]]
};
const NEW_CARD = { active: true, state: 0, stability: 0, difficulty: 0, scheduled_days: 0, reps: 0, lapses: 0, learning_steps: 0, last_review: null };
function makeAccount() {
  const acc = { db: {}, mode: "ok", clock: Date.parse("2026-12-17T10:00:00Z"), n: 0, onWrite: null };
  acc.now = () => new Date(acc.clock += 1000).toISOString();
  acc.from = table => {
    const rows = acc.db[table] || (acc.db[table] = []);
    const st = { op: "select", filters: [], opts: {}, range: null, cols: "*" };
    const clean = r => JSON.parse(JSON.stringify(r));
    const clash = (r, keys) => rows.find(x => x !== r && keys.every(k => x[k] === r[k]));
    const add = r => {
      const row = Object.assign(table === "flashcards" || table === "kana_cards" ? Object.assign({ due: acc.now() }, NEW_CARD) : {}, clean(r));
      if (!row.user_id) row.user_id = "u";
      if (table === "journal_entries" || !row.updated_at) row.updated_at = acc.now();
      if (table !== "journal_entries" && table !== "flashcard_settings" && !row.id) row.id = table + "-" + (++acc.n);
      rows.push(row);
      return clean(row);
    };
    const run = async () => {
      if (acc.mode === "down") throw new Error("network");
      const hit = r => st.filters.every(f => f(r));
      if (st.op === "select") {
        let out = rows.filter(hit);
        if (st.range) out = out.slice(st.range[0], st.range[1] + 1);
        return { data: out.map(clean), error: null };
      }
      if (acc.onWrite) { const f = acc.onWrite; acc.onWrite = null; await f(); }
      let data = [];
      if (st.op === "delete") rows.filter(hit).forEach(r => rows.splice(rows.indexOf(r), 1));
      else if (st.op === "update") {
        const found = rows.filter(hit);
        found.forEach(r => { Object.assign(r, clean(st.rows)); if (table === "journal_entries") r.updated_at = acc.now(); });
        data = found.map(clean);
      } else {
        for (const r of [].concat(st.rows)) {
          const row = Object.assign({ user_id: "u" }, r);
          const same = st.op === "upsert" ? clash(row, (st.opts.onConflict || "id").split(",")) : null;
          if (same) { if (!st.opts.ignoreDuplicates) { Object.assign(same, clean(r)); data.push(clean(same)); } continue; }
          if ((UNIQUE[table] || []).concat(r.id ? [["id"]] : []).some(k => clash(row, k))) return { data: null, error: { code: "23505", message: "duplicate" } };
          data.push(add(r));
        }
      }
      // It landed, and the reply never came.
      if (acc.mode === "lost reply") { acc.mode = "ok"; throw new Error("timed out"); }
      return { data, error: null };
    };
    const q = {
      select() { return q; }, order() { return q; }, limit() { return q; },
      eq(k, v) { st.filters.push(r => r[k] === v || (k === "updated_at" && Date.parse(r[k]) === Date.parse(v))); return q; },
      neq(k, v) { st.filters.push(r => r[k] !== v); return q; },
      gt(k, v) { st.filters.push(r => r[k] > v); return q; }, gte(k, v) { st.filters.push(r => r[k] >= v); return q; },
      in(k, v) { st.filters.push(r => v.includes(r[k])); return q; },
      not(k, op, v) { st.filters.push(r => r[k] != null); return q; },
      range(a, b) { st.range = [a, b]; return q; },
      insert(r) { st.op = "insert"; st.rows = r; return q; }, update(r) { st.op = "update"; st.rows = r; return q; },
      upsert(r, o) { st.op = "upsert"; st.rows = r; st.opts = o || {}; return q; }, delete() { if (!acc.deletes) throw new Error("nothing here may delete"); st.op = "delete"; return q; },
      single: () => q.maybeSingle(),
      maybeSingle: async () => { const r = await run(); return { data: r.data ? r.data[0] || null : null, error: r.error }; },
      then: (a, b) => run().then(a, b)
    };
    return q;
  };
  return acc;
}

// The device: one store of text and one IndexedDB, shared by its windows.
function makeDevice() {
  const dev = { text: new Map(), notes: new Map(), windows: [], room: Infinity, idb: true, events: true };
  dev.used = () => [...dev.text].reduce((n, e) => n + e[0].length + e[1].length, 0);
  return dev;
}
function storageFor(dev, win) {
  const tell = (key, newValue) => {
    if (dev.events) dev.windows.filter(w => w !== win()).forEach(w => setTimeout(() => {
      const e = new w.Event("storage"); e.key = key; e.newValue = newValue; w.dispatchEvent(e);
    }, 0));
  };
  return {
    getItem: k => dev.text.has(String(k)) ? dev.text.get(String(k)) : null,
    setItem(k, v) {
      k = String(k); v = String(v);
      const was = dev.text.has(k) ? k.length + dev.text.get(k).length : 0;
      if (dev.used() - was + k.length + v.length > dev.room) { const e = new Error("full"); e.name = "QuotaExceededError"; throw e; }
      dev.text.set(k, v); tell(k, v);
    },
    removeItem(k) { dev.text.delete(String(k)); tell(String(k), null); },
    clear() { dev.text.clear(); }, key: i => [...dev.text.keys()][i] ?? null, get length() { return dev.text.size; }
  };
}
function indexedDBFor(dev) {
  const later = (req, result, after) => { setTimeout(() => { req.result = result; if (req.onsuccess) req.onsuccess(); if (after) after(); }, 0); return req; };
  const open = name => {
    const kept = name === "raume-notes" ? dev.notes : new Map();
    return later({}, {
      createObjectStore() {},
      transaction() {
        if (!dev.idb) throw new Error("full");
        // A transaction completes once its requests have answered.
        let open = 1;
        const done = () => { if (--open === 0 && t.oncomplete) t.oncomplete(); };
        const ask = result => { open++; return later({}, result, done); };
        const t = { objectStore: () => ({
          get: k => ask(kept.get(k)), getAll: () => ask([...kept.values()].map(v => Object.assign({}, v))),
          put: (v, k) => { kept.set(k || v.key, JSON.parse(JSON.stringify(v))); }, delete: k => { kept.delete(k); }
        }) };
        setTimeout(done, 0);
        return t;
      }
    });
  };
  return { open };
}

async function openWindow(dev, acc, uid, atLaunch, origin = ORIGIN) {
  let auth = null, self = null;
  const client = () => ({ from: t => acc.from(t), auth: { getSession: () => new Promise(() => {}), onAuthStateChange(fn) { auth = fn; }, signOut() {} } });
  const dom = new JSDOM(fs.readFileSync(path.join(ROOT, "index.html"), "utf8"), {
    url: origin + "index.html", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: new VirtualConsole(),
    resources: { interceptors: [requestInterceptor(req => {
      const f = path.join(ROOT, decodeURIComponent(new URL(req.url).pathname));
      if (!fs.existsSync(f) || !fs.statSync(f).isFile()) return new Response("", { status: 404 });
      return new Response(fs.readFileSync(f), { headers: { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" } });
    })] },
    beforeParse(w) {
      self = w;
      w.RaumeStudy = { config: { url: "", anonKey: "" } }; // never the real project
      if (atLaunch) { // a login already on the device: the account answers only at w.signIn
        w.RaumeStudy.config = { url: "https://raume.test", anonKey: "x" };
        Object.defineProperty(w, "supabase", { value: { createClient: client } });
      }
      Object.defineProperty(w, "localStorage", { configurable: true, value: storageFor(dev, () => self) });
      Object.defineProperty(w, "indexedDB", { configurable: true, value: indexedDBFor(dev) });
      w.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
      w.scrollTo = () => {};
    }
  });
  await new Promise(r => dom.window.addEventListener("load", r));
  const w = dom.window, R = w.RaumeStudy;
  await wait(300); // the app's own start, on an unset project
  if (!atLaunch) {
    R.config = { url: "https://raume.test", anonKey: "x" };
    w.supabase = { createClient: client };
    R.flashcards.dataOps.initAuth();
  }
  w.signIn = id => auth("SIGNED_IN", { user: { id }, access_token: "t" });
  w.signOutNow = () => auth("SIGNED_OUT", null);
  dev.windows.push(w);
  if (atLaunch) return w;
  w.signIn(uid);
  await wait(50);
  return w;
}

function kit(w, acc) {
  const F = w.RaumeStudy.flashcards, { store, dataOps: ops, scheduling: sched } = F;
  const cache = () => store.getCache();
  const card = v => Object.values(cache().cards).find(c => c.vocabId === v && c.direction === "jp-en");
  // As dashboard.js rate() leaves a review.
  const review = (v, rating, at) => {
    const c = cache(), cd = card(v), reps = cd.reps, r = sched.applyRating(sched.wordScheduler(c.settings), sched.fsrsRowFields(cd), at, rating);
    Object.assign(cd, r.card);
    const entry = { clientReviewId: store.uuid(), cardId: cd.id, baseCard: { reps }, answerMs: 900, resultCard: r.card, logFields: r.log };
    c.logsOutbox.push(entry);
    store.saveCache();
    return entry.clientReviewId;
  };
  const server = v => acc.db.flashcards.find(r => r.vocab_id === v && r.direction === "jp-en");
  const same = v => server(v).reps === card(v).reps && server(v).stability === card(v).stability;
  return { F, store, ops, sched, cache, card, review, server, same, queue: () => cache().logsOutbox.length, logs: () => acc.db.review_logs.length };
}
const DAY = 864e5;
const onDisk = dev => JSON.parse(dev.text.get("raume-flashcards-cache-v1"));
const byId = (list, id) => list.find(x => x.id === id);

(async () => {
  const acc = makeAccount(), dev = makeDevice();
  acc.db.flashcard_settings = [{ user_id: "u", enabled_en_ro: true, queue_new_cards_per_day: 7 }];
  const w = await openWindow(dev, acc, "u");
  const k = kit(w, acc);
  await k.ops.addVocabs(["v0010", "v0011", "v0012", "v0013", "v0015", "v0016"]);
  await k.ops.fetchAllFromServer();
  const now = Date.now();

  console.log("Reviews");
  k.review("v0010", "Good", new Date(now - 5 * DAY));
  await k.ops.syncNow();
  check("a review online reaches the account and leaves the queue", k.same("v0010") && k.logs() === 1 && k.queue() === 0);
  acc.mode = "down";
  k.review("v0010", "Good", new Date(now - 4 * DAY)); k.review("v0010", "Good", new Date(now - 3 * DAY));
  await k.ops.syncNow();
  check("offline, reviews wait on the device", k.queue() === 2 && onDisk(dev).logsOutbox.length === 2 && k.ops.getSyncState().pending === 2);
  acc.mode = "ok";
  await k.ops.syncNow();
  check("...and go up in order, each once", k.queue() === 0 && k.same("v0010") && k.logs() === 3 && k.server("v0010").reps === 3);
  acc.mode = "lost reply";
  k.review("v0010", "Good", new Date(now - 2 * DAY));
  await k.ops.syncNow(); await k.ops.syncNow();
  check("a review whose reply was lost isn't counted twice", k.queue() === 0 && k.same("v0010") && k.logs() === 4 && k.server("v0010").reps === 4);
  const there = k.sched.applyRating(k.sched.getScheduler(k.cache().settings), k.sched.fsrsRowFields(k.server("v0010")), new Date(now - DAY), "Again");
  Object.assign(k.server("v0010"), there.card);
  k.review("v0010", "Good", new Date(now - 1000));
  await k.ops.syncNow();
  check("a card another device moved first takes my review on top of it", k.queue() === 0 && k.same("v0010") && k.server("v0010").reps === 6 && k.server("v0010").lapses === there.card.lapses);

  // A refresh reads cards, then settings. What reaches the account between
  // the two has left its queue: the older read mustn't undo it here.
  {
    const duringRead = async (refresh, act) => {
      const real = acc.from;
      let go, reading;
      const gate = new Promise(r => { go = r; }), started = new Promise(r => { reading = r; });
      acc.from = t => {
        const q = real(t);
        if (t === "flashcard_settings") {
          acc.from = real;
          const one = q.maybeSingle;
          q.maybeSingle = async () => { const r = await one(); reading(); await gate; return r; };
        }
        return q;
      };
      const done = refresh();
      await started; await act(); go(); await done;
    };
    await duringRead(k.ops.fetchAllFromServer, async () => { k.review("v0015", "Good", new Date(now - DAY)); await k.ops.syncOutbox(); });
    check("a review that reaches the account during a refresh isn't undone here", k.server("v0015").reps === 1 && k.same("v0015"));
    await duringRead(k.ops.fetchAllFromServer, async () => { k.cache().settings.queue_new_cards_per_day = 9; await k.ops.pushSettings({ queue_new_cards_per_day: 9 }); });
    check("...nor a setting", acc.db.flashcard_settings[0].queue_new_cards_per_day === 9 && k.cache().settings.queue_new_cards_per_day === 9);
    k.cache().settings.queue_new_cards_per_day = 7; await k.ops.pushSettings({ queue_new_cards_per_day: 7 });
  }
  // However often a refresh reads, something lands after each read. On an
  // account of its own, as the checks below count this one's cards.
  {
    const acc = makeAccount(), dev = makeDevice();
    acc.db.flashcard_settings = [{ user_id: "u", enabled_en_ro: true, queue_new_cards_per_day: 7 }];
    const w = await openWindow(dev, acc, "u"), k = kit(w, acc);
    await k.ops.addVocabs(["v0015", "v0016"]);
    await k.ops.fetchAllFromServer();
    const everyRead = async (refresh, act) => {
      const real = acc.from;
      let reads = 0, busy = false;
      acc.from = t => {
        const q = real(t);
        if (t === "flashcard_settings" && !busy) {
          const one = q.maybeSingle;
          q.maybeSingle = async () => { const r = await one(); busy = true; await act(++reads); busy = false; return r; };
        }
        return q;
      };
      await refresh();
      acc.from = real;
      return reads;
    };
    const quiet = await everyRead(k.ops.fetchAllFromServer, async () => {});
    check("a refresh nothing overlaps reads the account once", quiet === 1);
    await everyRead(k.ops.fetchAllFromServer, async n => {
      k.review("v0015", "Good", new Date(now - 2000 + n)); k.review("v0016", "Good", new Date(now - 2000 + n)); await k.ops.syncOutbox();
      k.cache().settings.queue_new_cards_per_day = 10 + n; await k.ops.pushSettings({ queue_new_cards_per_day: 10 + n });
    });
    check("reviews and a setting landing after every read, the last one too, all stay", k.same("v0015") && k.server("v0015").reps > 0 && k.same("v0016") && k.queue() === 0
      && k.cache().settings.queue_new_cards_per_day === acc.db.flashcard_settings[0].queue_new_cards_per_day);
    await everyRead(k.ops.fetchAllFromServer, async n => {
      k.review("v0016", "Good", new Date(now - 1000 + n)); await k.ops.syncOutbox();
      acc.mode = "down"; k.review("v0016", "Good", new Date(now - 900 + n)); await k.ops.syncOutbox(); acc.mode = "ok";
    });
    check("...with a second review of the same word still queued on top of it", k.queue() > 0 && k.card("v0016").reps === k.server("v0016").reps + k.queue());
    await k.ops.syncNow();
    check("...which then goes up as usual", k.queue() === 0 && k.same("v0016"));
    {
      // Another device moves the card on before the cards are read: its row stands.
      const real = acc.from;
      acc.from = t => {
        const q = real(t);
        if (t === "flashcards") {
          acc.from = real;
          const then = q.then;
          q.then = (a, b) => (async () => {
            k.review("v0015", "Good", new Date(now - 800)); await k.ops.syncOutbox();
            const row = k.server("v0015");
            Object.assign(row, k.sched.applyRating(k.sched.getScheduler(k.cache().settings), k.sched.fsrsRowFields(row), new Date(now - 700), "Again").card);
            return new Promise(then);
          })().then(a, b);
        }
        return q;
      };
      await k.ops.fetchAllFromServer();
      check("...but a card another device has since moved on comes from the account", k.same("v0015") && k.card("v0015").state === k.server("v0015").state);
    }

    // A new card type, for words added before it existed: its setting is in,
    // its cards land mid-refresh.
    acc.db.flashcards = acc.db.flashcards.filter(r => r.direction !== "en-wr");
    await k.ops.fetchAllFromServer();
    const serverCards = d => acc.db.flashcards.filter(r => r.direction === d).map(r => r.id).sort().join();
    const localCards = d => Object.values(k.cache().cards).filter(c => c.direction === d).map(c => c.id).sort().join();
    const real = acc.from;
    let go, asked;
    const gate = new Promise(r => { go = r; }), reached = new Promise(r => { asked = r; });
    acc.from = t => {
      const q = real(t);
      if (t === "flashcards") {
        const put = q.upsert;
        q.upsert = (r, o) => { acc.from = real; const u = put(r, o), then = u.then; u.then = (a, b) => gate.then(() => new Promise(then)).then(a, b); asked(); return u; };
      }
      return q;
    };
    const types = Object.assign({}, k.cache().settings.enabled_directions);
    const switching = k.ops.saveDirectionSettings(Object.assign({}, types, { "en-wr": true }));
    await reached;
    // A refresh ends by making any missing again, so look once it has laid
    // the account's cards down, as it goes on to today's reviews.
    let laid = null;
    acc.from = t => { if (t === "review_logs" && laid === null) laid = localCards("en-wr"); return real(t); };
    await everyRead(k.ops.fetchAllFromServer, async n => { if (n === 1) { go(); await switching; } });
    acc.from = real;
    check("a new card type's cards landing during a refresh are never missing here", !!serverCards("en-wr") && laid === serverCards("en-wr") && localCards("en-wr") === laid);
    await k.ops.saveDirectionSettings(types);
    await everyRead(k.ops.fetchAllFromServer, async n => { await k.ops.addVocabs(["v001" + (6 + n)]); });
    check("...nor a new word's, added after every read", !!k.server("v0017") && k.same("v0017") && localCards("ro-en") === serverCards("ro-en"));

    // Kana: a review and the picker, after every read.
    const kc = () => k.store.getKanaCache(), kanaReview = (id, at) => {
      const key = id + "|k2r", cd = kc().cards[key] || { state: 0, due: at.toISOString(), stability: 0, difficulty: 0, scheduled_days: 0, reps: 0, lapses: 0, learning_steps: 0, last_review: null };
      const reps = cd.reps, r = k.sched.applyRating(k.sched.getScheduler(k.cache().settings), k.sched.fsrsRowFields(cd), at, "Good");
      kc().cards[key] = Object.assign({}, cd, r.card);
      kc().logsOutbox.push({ clientReviewId: k.store.uuid(), kanaId: id, direction: "k2r", baseReps: reps, answerMs: 900, resultCard: r.card, logFields: r.log });
    };
    await everyRead(k.ops.fetchKanaFromServer, async n => {
      kanaReview("む", new Date(now - 3000 + n)); await k.ops.syncKanaOutbox();
      kc().groups = ["g" + n]; await k.ops.pushSettings({ kana_prefs: { groups: ["g" + n], dirs: { k2r: true, r2k: true } } });
    });
    const mu = acc.db.kana_cards.find(r => r.kana_id === "む");
    check("a kana review and the kana picker landing after every read stay", kc().logsOutbox.length === 0 && !!mu && (kc().cards["む|k2r"] || {}).reps === mu.reps
      && kc().groups.join() === acc.db.flashcard_settings[0].kana_prefs.groups.join());

    // The parts read or used after the cards: once a table has been read,
    // and before the refresh uses it, `act` runs.
    const onceRead = async (table, act) => {
      const real = acc.from;
      acc.from = t => {
        const q = real(t);
        if (t === table) { acc.from = real; const then = q.then; q.then = (a, b) => new Promise(then).then(async r => { await act(); return r; }).then(a, b); }
        return q;
      };
      await k.ops.fetchAllFromServer();
      acc.from = real;
      await wait(20);
    };
    const tc = w.RaumeStudy.tableCustom, cv = w.RaumeStudy.customVocab, names = () => tc.nameOf("3") + "|" + acc.db.flashcard_settings[0].table_custom["3"].name;
    tc.setName("3", "Old"); await k.ops.saveTableCustomRemoteQueued();
    await onceRead("review_logs", async () => { tc.setName("3", "New"); await k.ops.saveTableCustomRemoteQueued(); });
    const synced = names();
    await onceRead("review_logs", async () => { tc.setName("3", "Newer"); });
    check("a table renamed during the last read keeps its new name, synced or still on its way", synced === "New|New" && names() === "Newer|Newer");

    acc.deletes = true;
    const word = (jp, romaji, english) => cv.parseImport([jp, romaji, english].join("\t")).rows[0];
    const gone = cv.createTable("Gone", "Class").id, kept = cv.createTable("Kept", "Class").id;
    const [dropped] = cv.addRows(kept, [word("ねこ", "neko", "cat")]);
    await wait(20); await k.ops.fetchAllFromServer();
    let fresh;
    await onceRead("custom_rows", async () => {
      fresh = cv.createTable("Fresh", "Class").id; cv.addRows(fresh, [word("いぬ", "inu", "dog")]);
      cv.deleteRow(dropped.id); cv.deleteTable(gone);
      await wait(20);
    });
    const own = () => [cv.customTables().map(t => t.title).sort().join(), cv.customRows().map(r => r.english).join()].join("|");
    const server = [acc.db.custom_tables.map(t => t.title).sort().join(), acc.db.custom_rows.map(r => r.english).join()].join("|");
    check("my own words and tables added or deleted during the last read stay added or deleted", k.ops.getSyncState().pending === 0 && server === "Fresh,Kept|dog" && own() === server);
    w.close();
  }

  // My own words, tables and their names: raume closed, or a refresh, while
  // a change is still on its way, and two devices changing different tables.
  console.log("My own words and table names");
  {
    const a = makeAccount(); a.deletes = true;
    a.db.flashcard_settings = [{ user_id: "u", table_custom: { 3: { name: "Drinks" }, 5: { name: "Fruit" } } }];
    const column = () => a.db.flashcard_settings[0].table_custom;
    const open = async (d, atLaunch) => {
      const w = await openWindow(d, a, "u", atLaunch), ops = w.RaumeStudy.flashcards.dataOps;
      if (!atLaunch) { await ops.fetchAllFromServer(); await wait(30); }
      return { w, ops, tc: w.RaumeStudy.tableCustom, cv: w.RaumeStudy.customVocab };
    };
    const quit = (d, x) => { x.w.close(); d.windows = []; };
    const word = (x, jp, romaji, english) => x.cv.parseImport([jp, romaji, english].join("\t")).rows[0];
    const list = (tables, rows) => tables.map(t => t.title).sort().join() + "|" + rows.map(r => r.english).sort().join();
    const own = x => list(x.cv.customTables(), x.cv.customRows()), kept = () => list(a.db.custom_tables || [], a.db.custom_rows || []);
    // The next write to `table` waits: it lands at go(), or never.
    const hold = table => {
      const real = a.from; let go, reached;
      const gate = new Promise(r => { go = r; }), asked = new Promise(r => { reached = r; });
      a.from = t => {
        const q = real(t);
        if (t === table) ["upsert", "update", "delete"].forEach(op => {
          const f = q[op];
          q[op] = (...args) => { const u = f(...args), then = u.then; a.from = real; u.then = (x, y) => gate.then(() => new Promise(then)).then(x, y); reached(); return u; };
        });
        return q;
      };
      return { go, asked };
    };
    const mac = makeDevice(), pad = makeDevice();

    let m = await open(mac), h = hold("custom_tables");
    const id = m.cv.createTable("Class", "Class").id;
    m.cv.addRows(id, [word(m, "いぬ", "inu", "dog"), word(m, "ねこ", "neko", "cat")]);
    await h.asked;
    const waiting = m.ops.getSyncState().pending;
    await m.ops.fetchAllFromServer();
    check("a new table and its words stay through a refresh while the table is still being sent", waiting === 2 && own(m) === "Class|cat,dog" && kept() === "|");
    quit(mac, m); m = await open(mac); await m.ops.syncNow();
    check("...and raume closed before it's sent loses neither: the next launch sends both, in order", own(m) === "Class|cat,dog" && kept() === own(m) && m.ops.getSyncState().pending === 0);

    const cat = m.cv.customRows().find(r => r.english === "cat").id;
    h = hold("custom_rows"); m.cv.deleteRow(cat); await h.asked;
    quit(mac, m); m = await open(mac); await m.ops.syncNow();
    check("a word deleted as raume closes stays deleted", own(m) === "Class|dog" && kept() === own(m));

    h = hold("custom_rows"); m.cv.addRows(id, [word(m, "とり", "tori", "bird")]); await h.asked;
    const sending = m.ops.syncCvOutbox();
    m.cv.addRows(id, [word(m, "うし", "ushi", "cow")]);
    h.go(); await sending; await wait(30);
    check("a word added while another is being sent isn't dropped from the queue", own(m) === "Class|bird,cow,dog" && kept() === own(m) && m.ops.getSyncState().pending === 0);

    h = hold("flashcard_settings"); m.tc.setName("3", "Café"); await h.asked;
    quit(mac, m); m = await open(mac); await m.ops.syncNow();
    check("a table renamed as raume closes keeps its new name and sends it", m.tc.nameOf("3") === "Café" && column()["3"].name === "Café" && m.ops.getSyncState().pending === 0);

    // Two devices, each not having seen the other's change.
    let p = await open(pad);
    p.tc.setName("5", "Fruit and veg"); await p.ops.syncNow();
    m.tc.setName("3", "Tea"); await m.ops.syncNow();
    check("renaming one table never undoes another device's name for a different one", column()["3"].name === "Tea" && column()["5"].name === "Fruit and veg" && m.tc.nameOf("5") === "Fruit and veg");
    await p.ops.fetchAllFromServer(); await wait(30);
    check("...and both devices end with both names", p.tc.nameOf("3") === "Tea" && p.tc.nameOf("5") === "Fruit and veg");
    // Both read before either writes: the later write lacks the other's.
    h = hold("flashcard_settings"); m.tc.setName("3", "Coffee"); await h.asked;
    const mine = h; p.tc.setName("5", "Greens"); await p.ops.syncNow(); mine.go(); await m.ops.syncNow();
    await p.ops.fetchAllFromServer(); await wait(30); await m.ops.fetchAllFromServer(); await wait(30);
    check("two names sent at the same moment both survive the next refresh", column()["3"].name === "Coffee" && column()["5"].name === "Greens" && m.tc.nameOf("5") === "Greens" && p.tc.nameOf("3") === "Coffee");

    h = hold("flashcard_settings"); m.tc.setName("3", ""); await h.asked;
    await m.ops.fetchAllFromServer();
    const during = m.tc.nameOf("3");
    quit(mac, m); m = await open(mac); await m.ops.syncNow();
    check("a cleared name stays cleared through a refresh and a relaunch", during === "" && m.tc.nameOf("3") === "" && !column()["3"].name && !m.tc.getAll()["3"]);
    await p.ops.fetchAllFromServer(); await wait(30); await p.ops.syncNow(); await m.ops.fetchAllFromServer(); await wait(30);
    check("...and the other device clears it too, instead of bringing it back", p.tc.nameOf("3") === "" && m.tc.nameOf("3") === "" && !column()["3"].name && m.tc.nameOf("5") === "Greens");

    // A rename left unsent by a version that kept no times.
    quit(mac, m);
    column()["7"] = { name: "Old" };
    mac.text.set("raume-table-custom", JSON.stringify(Object.assign(JSON.parse(mac.text.get("raume-table-custom")), { 7: { name: "Unsent" } })));
    mac.text.set("raume-table-custom-dirty-v1", "1");
    m = await open(mac); await m.ops.syncNow();
    check("a rename still waiting from before an update goes up", m.tc.nameOf("7") === "Unsent" && column()["7"].name === "Unsent" && m.ops.getSyncState().pending === 0);

    // Named as a guest: the account's own name wins, anything else goes up.
    m.w.signOutNow(); await wait(30);
    m.tc.setName("5", "Guest"); m.tc.setName("9", "Guest");
    m.w.signIn("u"); await wait(50); await m.ops.fetchAllFromServer(); await wait(30);
    check("signing in, the account keeps its names and takes a guest's for the rest", m.tc.nameOf("5") === "Greens" && column()["5"].name === "Greens" && column()["9"].name === "Guest");
    quit(mac, m); quit(pad, p);
  }

  // A new word rated Good on two devices the same day: the second one's
  // answer lands on a card already in review, never as a second first Good.
  {
    await k.ops.addVocabs(["v0017"]); await k.ops.fetchAllFromServer();
    const before = k.logs(), first = new Date(new Date(now - DAY).setUTCHours(12, 0, 0, 0)); // midday: FSRS counts days in UTC
    const other = k.sched.applyRating(k.sched.wordScheduler(k.cache().settings), k.sched.fsrsRowFields(k.server("v0017")), first, "Good");
    k.review("v0017", "Good", new Date(+first + 36e5));
    Object.assign(k.server("v0017"), other.card);
    await k.ops.syncNow(); await k.ops.syncNow();
    const s = k.server("v0017"), inDays = (new Date(s.due) - first) / DAY;
    check("a new word's first Good on two devices the same day: one card, still in review, due in 2 to 3 days on both", k.same("v0017") && k.queue() === 0 && k.logs() === before + 1
      && acc.db.flashcards.filter(r => r.vocab_id === "v0017" && r.direction === "jp-en").length === 1 && s.state === 2 && s.reps === 2 && s.lapses === 0 && inDays > 1.9 && inDays < 3.1 && s.due === k.card("v0017").due);
  }

  console.log("No room on the device");
  const toast = () => w.document.querySelector(".storage-toast");
  acc.mode = "down";
  dev.room = dev.used() + 100;
  k.review("v0011", "Good", new Date(now - DAY));
  check("the queued review is kept on the device by leaving out cards the account can give back",
    onDisk(dev).logsOutbox.length === 1 && onDisk(dev).cards[k.card("v0011").id].reps === 1 && !onDisk(dev).cards[k.card("v0012").id] && !!k.card("v0012") && !toast());
  dev.room = 10;
  // Still yesterday's study day whatever the hour: a review today would hold
  // v0011's next card for tomorrow and leave Undo's session a word short.
  const lost = k.review("v0011", "Good", new Date((now - DAY + +k.store.studyDayStart(new Date(now))) / 2));
  check("with no room at all it says so, and keeps the review in memory", !!toast() && /Not saved on this device/.test(toast().textContent) && k.queue() === 2 && onDisk(dev).logsOutbox.length === 1);
  dev.room = Infinity;
  k.store.saveCache();
  check("...and once there's room it's saved and the notice goes", !toast() && onDisk(dev).logsOutbox.some(e => e.clientReviewId === lost));
  acc.mode = "ok";
  await k.ops.syncNow();
  check("...and syncs", k.queue() === 0 && k.same("v0011") && k.server("v0011").reps === 2);

  console.log("Two windows");
  const w2 = await openWindow(dev, acc, "u"), k2 = kit(w2, acc);
  await k2.ops.fetchAllFromServer();
  await wait(30);
  for (const events of [false, true]) {
    dev.events = events;
    const how = events ? "with the browser telling them" : "before the browser tells them", before = k.logs();
    acc.mode = "down";
    const a = k.review("v0012", "Good", new Date(Date.now() - 5000)), b = k2.review("v0013", "Good", new Date(Date.now() - 4000));
    await wait(20);
    const ids = onDisk(dev).logsOutbox.map(e => e.clientReviewId);
    check("a review in each window is kept, " + how, ids.includes(a) && ids.includes(b) && onDisk(dev).cards[k.card("v0012").id].reps === k.card("v0012").reps);
    acc.mode = "ok";
    await Promise.all([k.ops.syncNow(), k2.ops.syncNow()]);
    await wait(30);
    await k.ops.syncNow(); await k2.ops.syncNow(); await wait(30);
    check("...and both windows syncing at once send each once, " + how, k.logs() === before + 2 && k.queue() === 0 && k2.queue() === 0
      && k.server("v0012").reps === k.card("v0012").reps && k.server("v0013").reps === k2.card("v0013").reps);
  }
  const reps = k.server("v0012").reps;
  acc.mode = "down";
  k.review("v0012", "Good", new Date(Date.now() - 900)); await wait(20);
  k2.review("v0012", "Good", new Date(Date.now() - 100)); await wait(20);
  acc.mode = "ok";
  await Promise.all([k.ops.syncNow(), k2.ops.syncNow()]); await wait(30); await k.ops.syncNow(); await k2.ops.syncNow();
  check("the same card reviewed in both counts both", k.server("v0012").reps === reps + 2 && k.queue() + k2.queue() === 0);

  console.log("Undoing a rating");
  {
    const D = k.F.dashboard, doc = w.document, sess = () => D.getSession();
    const rateNow = r => {
      doc.getElementById("fcAnswerInput").value = "zzz";
      doc.getElementById("fcAnswerForm").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
      doc.querySelector('.fc-rating-btn[data-rating="' + r + '"]').click();
    };
    const undo = () => doc.querySelector('#fcPanelDashboard [data-study="undo"]:not([hidden])');
    const cur = () => k.cache().cards[sess().queue[sess().index]];
    const row = cd => JSON.stringify(k.sched.fsrsRowFields(cd));
    const sent = id => acc.db.review_logs.some(r => r.client_review_id === id);
    const last = () => k.cache().logsOutbox[k.cache().logsOutbox.length - 1];
    // Back to the real clock, as the app runs.
    const clock = (win, ms) => { const real = win.Date.now; win.Date.now = () => real() + ms; return () => { win.Date.now = real; }; };
    w.location.hash = "#flashcards"; await wait(50);
    D.startSessionForWords(["v0010", "v0011", "v0012", "v0013", "v0015", "v0016"]);
    await wait(20);
    const first = cur(), before = row(first), at = sess().index, logs0 = k.logs(), server0 = row(acc.db.flashcards.find(r => r.id === first.id));
    check("a session of five or more cards to rate", sess().queue.length >= 5 && !!doc.getElementById("fcAnswerInput"));
    rateNow("good");
    const a = last();
    await k.ops.syncNow(); await wait(30);
    check("a rating online waits on the device while it can be undone, not counted as unsynced", !!a && a.cardId === first.id && !sent(a.clientReviewId)
      && k.logs() === logs0 && k.ops.getSyncState().pending === 0 && !!undo());
    undo().click(); await wait(20);
    check("Undo takes it back before it syncs: the card as it was, out of the queue and off the disk, nothing on the account", row(k.cache().cards[first.id]) === before
      && k.queue() === 0 && !onDisk(dev).logsOutbox.length && k.logs() === logs0 && row(acc.db.flashcards.find(r => r.id === first.id)) === server0);
    check("...and the card is back on screen, answered, to rate again", sess().index === at && cur() === k.cache().cards[first.id] && doc.querySelectorAll(".fc-rating-btn").length === 4);
    rateNow("good");
    const b = last();
    rateNow("good"); await wait(30);
    const c2 = last();
    check("rating the next card sends the one before; only the last waits", sent(b.clientReviewId) && c2.clientReviewId !== b.clientReviewId && !sent(c2.clientReviewId)
      && row(acc.db.flashcards.find(r => r.id === b.cardId)) === row(k.cache().cards[b.cardId]));
    // A second window has taken the held rating in; past the hold, it would send it.
    const w2had = k2.cache().logsOutbox.some(e => e.clientReviewId === c2.clientReviewId), w2before = row(k2.cache().cards[c2.cardId]);
    const back2 = clock(w2, 61000);
    undo().click(); await wait(30);
    await k2.ops.syncNow(); await wait(30);
    check("undone in one window, another that had taken it in neither sends it nor keeps its schedule", w2had && !sent(c2.clientReviewId)
      && !k2.cache().logsOutbox.some(e => e.clientReviewId === c2.clientReviewId) && row(k2.cache().cards[c2.cardId]) === row(k.cache().cards[c2.cardId])
      && row(k2.cache().cards[c2.cardId]) !== w2before);
    back2();
    rateNow("easy");
    const late = last(), back = clock(w, 61000);
    undo().click(); await wait(30);
    back();
    check("an Undo tapped past its time does nothing but go from the menu, and the review goes to the account", !undo() && sent(late.clientReviewId) && k.queue() === 0);
    // The rating before is still on its way to the account when this one is undone.
    rateNow("good");
    const d1 = last(), d2card = cur(), d2before = row(d2card);
    acc.onWrite = () => new Promise(res => setTimeout(() => { undo().click(); res(); }, 0));
    rateNow("good");
    const d2 = last();
    await wait(60); await k.ops.syncNow(); await wait(30);
    check("Undo while the rating before is still sending: that one lands, this one never leaves and its card is as it was",
      d2.clientReviewId !== d1.clientReviewId && sent(d1.clientReviewId) && !sent(d2.clientReviewId) && k.queue() === 0
      && row(acc.db.flashcards.find(r => r.id === d1.cardId)) === row(k.cache().cards[d1.cardId]) && row(k.cache().cards[d2card.id]) === d2before
      && cur() === k.cache().cards[d2card.id]);
    rateNow("good");
    const e1 = last(), client = k.ops.getClient(), realOut = client.auth.signOut;
    let sentFirst = null;
    client.auth.signOut = () => { sentFirst = sent(e1.clientReviewId); return Promise.resolve({ error: null }); };
    k.F.signOut(); await wait(40);
    client.auth.signOut = realOut;
    check("signing out sends a rating that could still be undone first, with no warning", sentFirst === true && !doc.querySelector(".ios-confirm-scrim:not([hidden])"));
    D.setSession(null);
  }
  w2.close(); dev.windows.pop();

  console.log("Proven recalls on two devices");
  {
    // As dashboard.js rate() leaves one: the review, then its proven recall.
    const RATING = ["", "Again", "Hard", "Good", "Easy"];
    const rv = (kk, v, rating, at) => {
      const c = kk.cache(), cd = kk.card(v), before = kk.sched.fsrsRowFields(cd);
      kk.review(v, rating, at); kk.sched.noteRecall(c, cd.id, before, RATING.indexOf(rating), at); kk.store.saveCache();
    };
    const devB = makeDevice(), wB = await openWindow(devB, acc, "u"), kB = kit(wB, acc);
    await k.ops.addVocabs(["v0014"]); await k.ops.fetchAllFromServer();
    const t0 = Date.now();
    rv(k, "v0014", "Easy", new Date(t0 - 10 * DAY));
    await k.ops.syncNow(); await k.ops.fetchAllFromServer(); await kB.ops.fetchAllFromServer();
    const both = async () => {
      await Promise.all([k.ops.syncNow(), kB.ops.syncNow()]); await k.ops.syncNow(); await kB.ops.syncNow();
      await k.ops.fetchAllFromServer(); await kB.ops.fetchAllFromServer();
      await k.ops.refitFirstStabilities(); await kB.ops.refitFirstStabilities();
      const id = k.card("v0014").id;
      return [id === kB.card("v0014").id, !!k.cache().proven.ids[id], !!kB.cache().proven.ids[id]];
    };
    const first = await both();
    acc.mode = "down";
    rv(k, "v0014", "Good", new Date(t0 - 2000)); rv(kB, "v0014", "Good", new Date(t0 - 1500));
    acc.mode = "ok";
    const goods = await both();
    acc.mode = "down";
    rv(k, "v0014", "Good", new Date(t0 + 2 * DAY)); rv(kB, "v0014", "Again", new Date(t0 + 2 * DAY + 500));
    acc.mode = "ok";
    const again = await both();
    check("a first Easy proves nothing on either device", first.join() === "true,false,false");
    check("the same card answered right on two devices at once: one proven recall, both devices agree once synced", goods.join() === "true,true,true");
    check("a right answer on one device and an Again just after on the other: no proof on either once synced", again.join() === "true,false,false");
    wB.close();
  }

  console.log("Kana proven recalls from the account's history");
  {
    // The account's kana history, as other devices left it: a first Easy,
    // then right again two days later.
    const kc = () => k.store.getKanaCache(), t0 = Date.now(), at = d => new Date(t0 + d * DAY).toISOString();
    acc.db.kana_cards = acc.db.kana_cards || []; acc.db.kana_review_logs = acc.db.kana_review_logs || [];
    acc.db.kana_cards.push({ id: "kc-shi", user_id: "u", kana_id: "hira-gojuon:し", direction: "k2r", active: true, state: 2, due: at(60),
      stability: 74, difficulty: 2, scheduled_days: 60, reps: 1, lapses: 0, learning_steps: 0, last_review: at(-12) });
    const log = (rating, state, d) => acc.db.kana_review_logs.push({ id: "kl-" + (++acc.n), user_id: "u", card_id: "kc-shi", rating, state, reviewed_at: at(d) });
    // The kana's card as fetchKanaFromServer leaves it (this fake account has
    // no .not() for the reading-times read it also makes).
    const pull = async () => { const r = byId(acc.db.kana_cards, "kc-shi"); kc().cards["hira-gojuon:し|k2r"] = Object.assign({}, r); k.store.saveKanaCache(); await k.ops.refreshKanaProven(); };
    log(4, 0, -12);
    await pull();
    const easyOnly = !kc().proven.ids["hira-gojuon:し|k2r"];
    log(3, 2, -10); Object.assign(byId(acc.db.kana_cards, "kc-shi"), { reps: 2, last_review: at(-10) });
    await pull();
    const proved = kc().proven.ids["hira-gojuon:し|k2r"] === true;
    log(1, 2, -1); Object.assign(byId(acc.db.kana_cards, "kc-shi"), { reps: 3, lapses: 1, state: 3, last_review: at(-1) });
    await pull();
    const lost = !kc().proven.ids["hira-gojuon:し|k2r"];
    check("a kana's first Easy proves nothing; right again two days later does; another device's Again after it ends it", easyOnly && proved && lost);
  }

  console.log("Kana pairs: the day's new pair cards, across devices");
  {
    // Device A meets five pair cards at 3:30am, still the evening's study
    // day, and sends them later; device B, opened at 3:50, has none new left
    // -- and the next study day, from 4am, five again.
    const devA = makeDevice(), wA = await openWindow(devA, acc, "u"), kA = kit(wA, acc);
    const devB = makeDevice(), wB = await openWindow(devB, acc, "u"), kB = kit(wB, acc);
    const kana = w => w.RaumeStudy.flashcards.kana, kst = kA.store;
    const met = new Date(kst.studyDayStart(new Date()).getTime() + 23.5 * 3600e3), later = new Date(met.getTime() + 20 * 60e3), next = new Date(met.getTime() + 3600e3);
    const pairs = wA.RaumeStudy.flashcards.kanaData.itemsFor(["pair-long"]).filter((it, i) => i % 2 === 0).slice(0, 5);
    const kcA = kA.store.getKanaCache();
    pairs.forEach((it, i) => {
      const card = { state: 1, stability: 1, difficulty: 5, reps: 1, lapses: 0, scheduled_days: 0, learning_steps: 1, due: later.toISOString(), last_review: met.toISOString(), introduced: met.toISOString() };
      kcA.cards[it.id + "|k2r"] = card;
      (kcA.logsOutbox = kcA.logsOutbox || []).push({ clientReviewId: "pair-" + i, kanaId: it.id, direction: "k2r", baseReps: 0, resultCard: card,
        logFields: { rating: 3, state: 0, due: later.toISOString(), stability: 1, difficulty: 5, scheduled_days: 0, learning_steps: 0, review: met.toISOString() } });
    });
    kA.store.saveKanaCache();
    await kA.ops.syncKanaOutbox();
    const rows = acc.db.kana_cards.filter(r => /^pair-long:/.test(r.kana_id));
    await kB.ops.fetchKanaFromServer();
    const kcB = kB.store.getKanaCache();
    kcB.groups = ["pair-long"]; kcB.day = null; kB.store.saveKanaCache();
    const freshAt = t => kana(wB).__testHooks.buildQueue(t).filter(u => !kcB.cards[u.item.id + "|k2r"]).length;
    check("pair cards met before 4am and sent after keep that study day on the account", rows.length === 5 && rows.every(r => r.created_at === met.toISOString()));
    check("...so another device that study day deals no new pair cards, and five the next", freshAt(later) === 0 && freshAt(next) === 5);
    wA.close(); wB.close();
  }

  console.log("Notes");
  const N = w.RaumeStudy.notes, H = N.__testHooks, at0 = "2026-12-17T09:00:00.000Z";
  w.document.querySelector("#notesPage");
  const makeNote = id => { const r = { id, user_id: "u", title: "T " + id, note_date: "2026-12-01", html: "<p>old</p>", size: 10, updated_at: at0, created_at: at0, source: null }; (acc.db.notes || (acc.db.notes = [])).push(r); return Object.assign({}, r); };
  const n1 = makeNote("n1"), n2 = makeNote("n2"), n3 = makeNote("n3"), n4 = makeNote("n4"), n5 = makeNote("n5");
  H.setNotes([n1, n2, n3, n4, n5]);
  const note = id => byId(acc.db.notes, id), copies = () => acc.db.notes.filter(n => /copy\)/.test(n.title));
  await Promise.all([H.saveWritten(n1, "T n1", "<p>one</p>"), H.saveWritten(n1, "T n1", "<p>two</p>")]);
  check("two quick saves land in order, as one note", note("n1").html === "<p>two</p>" && copies().length === 0);
  acc.mode = "lost reply";
  await H.saveWritten(n1, "T n1", "<p>three</p>"); await H.saveWritten(n1, "T n1", "<p>four</p>");
  await N.sync();
  check("a save whose reply was lost isn't taken for another device's", note("n1").html === "<p>four</p>" && copies().length === 0 && N.pending() === 0);
  Object.assign(note("n2"), { html: "<p>from the phone</p>", updated_at: acc.now() });
  await H.saveWritten(n2, "T n2", "<p>from here</p>"); await H.saveWritten(n2, "T n2", "<p>from here, more</p>");
  check("a note changed on another device keeps both edits, and I go on writing in mine", note("n2").html === "<p>from the phone</p>"
    && copies().length === 1 && copies()[0].html === "<p>from here, more</p>" && copies()[0].title === "T n2 (edited copy)");
  acc.mode = "down";
  await H.saveWritten(n3, "T n3", "<p>offline</p>"); await H.saveWritten(n4, "T n4", "<p>offline too</p>");
  check("offline, a note waits on the device and is counted as not synced", N.pending() === 2 && k.ops.getSyncState().pending === 2 && note("n3").html === "<p>old</p>");
  Object.assign(note("n4"), { html: "<p>moved on</p>", updated_at: acc.now() });
  const diary = "raume-journal-v1:u", D = (day, dirty) => ({ day, s: [], base: {}, at: at0, server: at0, dirty, rev: 1 });
  w.localStorage.setItem(diary, JSON.stringify({ days: { "2024-01-01": D("2024-01-01", false), "2024-01-02": D("2024-01-02", true) }, pulled: at0 }));
  w.signOutNow(); await wait(40);
  const left = JSON.parse(w.localStorage.getItem(diary) || "null");
  check("signed out, the Journal leaves the device but for a day still to go up, and the next sign-in reads it whole", !!left && Object.keys(left.days).join() === "2024-01-02" && left.pulled === null);
  w.localStorage.removeItem(diary);
  check("signing out doesn't throw it away", !!(await H.deviceGet("u", "n3")) && !(await H.deviceGet("u", "n1")));
  acc.mode = "ok";
  w.signIn("u"); await wait(120); await N.sync();
  check("...signed in again it goes up, and one that clashed arrives beside the account's", note("n3").html === "<p>offline</p>" && note("n4").html === "<p>moved on</p>"
    && copies().some(n => n.title === "T n4 (offline copy)" && n.html === "<p>offline too</p>") && N.pending() === 0);
  acc.mode = "down"; dev.idb = false;
  const refused = await H.saveWritten(n5, "T n5", "<p>nowhere</p>").then(() => false, () => true);
  check("a note saved nowhere is never reported as saved", refused);
  acc.mode = "ok"; dev.idb = true;

  console.log("Journal");
  const J = w.RaumeStudy.journal, JH = J.__testHooks;
  const S = (id, t) => ({ id, how: "own", en: "", jp: [{ text: t }] }), day = "2026-12-10";
  const texts = () => acc.db.journal_entries.find(r => r.day === day).body.s.map(s => s.jp[0].text).join("|");
  const book = { days: { [day]: { day, s: [S("1", "a")], at: at0, server: null, dirty: true, rev: 1 } }, pulled: null };
  const client = { from: acc.from }, u = { id: "u" };
  await JH.push(client, u, book);
  check("a new day goes up", texts() === "a" && !book.days[day].dirty);
  const edit = s => Object.assign(book.days[day], { s: book.days[day].s.concat(s), dirty: true, rev: book.days[day].rev + 1 });
  const remote = s => { const r = acc.db.journal_entries.find(x => x.day === day); r.body = { v: 1, s: r.body.s.concat(s) }; r.updated_at = acc.now(); };
  edit(S("2", "mine")); remote(S("3", "theirs"));
  await JH.push(client, u, book);
  check("a day written on two devices keeps both", texts().split("|").sort().join("|") === "a|mine|theirs" && !book.days[day].dirty);
  edit(S("4", "late")); acc.onWrite = () => remote(S("5", "in between"));
  await JH.push(client, u, book);
  check("...even when the other one lands between my read and my write", /late/.test(texts()) && /in between/.test(texts()));
  edit(S("6", "lost")); acc.mode = "lost reply";
  await JH.push(client, u, book).catch(() => {}); await JH.push(client, u, book);
  check("a day whose reply was lost isn't written twice", texts().split("|").filter(t => t === "lost").length === 1 && !book.days[day].dirty);

  console.log("Backup, there and back");
  acc.db.kana_cards.push(Object.assign({}, NEW_CARD, { id: "kc", user_id: "u", kana_id: "h:あ", direction: "k2r", due: at0, reps: 2, state: 2 }));
  acc.db.kana_review_logs = [{ id: "kl", user_id: "u", card_id: "kc", client_review_id: "kr", rating: 3, state: 2, reviewed_at: at0 }];
  acc.db.custom_tables = [{ id: "ct", user_id: "u", title: "Mine", category: "My vocabulary", sort_index: 0 }];
  acc.db.custom_rows = [{ id: "cr", user_id: "u", target_table: "ct", jp: [{ text: "ねこ" }], romaji: "neko", english: "cat", sort_index: 0, lessons: [2], jlpt: 5 }];
  acc.db.stat_records.push({ id: "st", user_id: "u", kind: "run", key: "g1", value: { id: "g1", at: at0, mode: "match", n: 5, ms: 2000, miss: 0 } });
  acc.db.bug_reports = [{ id: "br", user_id: "u", screen: "Practice", body: "odd", fixed: false, created_at: at0 }];
  for (let i = 0; i < 620; i++) { const d = new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10); acc.db.journal_entries.push({ user_id: "u", day: d, body: { v: 1, s: [S("d" + i, "日" + i)] }, updated_at: at0 }); }
  acc.db.flashcard_settings[0].prefs = { "raume-hidden-words": { v: '["v0001"]', t: 5 }, "raume-links": { v: "[]", t: 9 } };
  const text = await k.F.backup.prepareAccountBackup(), parsed = k.F.backup.parseBackup(text);
  const owned = fs.readFileSync(path.join(ROOT, "supabase/schema.sql"), "utf8").match(/create table if not exists public\.(\w+)/g).map(s => s.split(".")[1]);
  const held = { flashcards: "flashcards", review_logs: "reviewLogs", kana_cards: "kanaCards", kana_review_logs: "kanaReviewLogs", flashcard_settings: "settings", custom_tables: "customTables",
    custom_rows: "customRows", stat_records: "statRecords", notes: "notes", journal_entries: "journal", bug_reports: "bugReports" };
  check("the file holds every table the account has (a new one must join it)", owned.every(t => held[t] && held[t] in JSON.parse(text).account));
  check("...with nothing skipped, and every Journal day past the first page", parsed.ok && parsed.summary.skipped === 0 && parsed.summary.journalDays === 621);

  // Into an empty account: the same rows come out, whatever ids they get.
  const empty = makeAccount(), dev2 = makeDevice();
  empty.db.flashcard_settings = [{ user_id: "v", enabled_en_ro: false, queue_new_cards_per_day: 20 }];
  const w3 = await openWindow(dev2, empty, "v"), B = w3.RaumeStudy.flashcards.backup;
  await B.restoreAccount(B.parseBackup(text).backup);
  const back = JSON.parse(await B.prepareAccountBackup()).account, sent = JSON.parse(text).account;
  const cardName = (a, list, key) => { const c = a[list].find(x => x.id === key); return c && (c.vocab_id || c.kana_id) + "|" + c.direction; };
  const shape = (a, name) => {
    // What the new account gives out itself: ids a restore maps, and its clock.
    if (name === "settings") { const x = a.settings, p = x.prefs || {}; return JSON.stringify([x.enabled_en_ro, x.queue_new_cards_per_day, p["raume-hidden-words"], p["raume-links"]]); }
    const drop = (name === "notes" ? [] : ["updated_at"]).concat("user_id", ["flashcards", "reviewLogs", "kanaCards", "kanaReviewLogs", "statRecords"].includes(name) ? ["id"] : []);
    return [].concat(a[name]).map(r => {
      const o = Object.fromEntries(Object.entries(r).filter(e => !drop.includes(e[0])).sort());
      if (o.card_id) o.card_id = cardName(a, name === "reviewLogs" ? "flashcards" : "kanaCards", o.card_id);
      return JSON.stringify(o);
    }).sort().join("\n");
  };
  Object.keys(sent).forEach(name => check("there and back unchanged: " + name, shape(sent, name) === shape(back, name) && shape(sent, name).length > 2));
  const before = JSON.stringify(empty.db);
  await B.restoreAccount(B.parseBackup(text).backup);
  check("restoring it again changes nothing", JSON.stringify(empty.db) === before);

  // Into an account that went on without the file.
  const jr = empty.db.journal_entries.find(r => r.day === day), lostDay = "2024-01-02";
  jr.body = { v: 1, s: [S("1", "a, corrected"), S("9", "written since")] };
  empty.db.journal_entries = empty.db.journal_entries.filter(r => r.day !== lostDay);
  empty.db.flashcard_settings[0].prefs = { "raume-links": { v: '[{"url":"https://x"}]', t: 20 } };
  await B.restoreAccount(B.parseBackup(text).backup);
  const jt = empty.db.journal_entries.find(r => r.day === day).body.s.map(s => s.jp[0].text);
  check("a Journal day written in since keeps its own and gains what it lacks", jt.includes("a, corrected") && !jt.includes("a") && jt.includes("written since") && jt.includes("mine"));
  check("...a lost day comes back, and a newer preference stays while a lost one returns", empty.db.journal_entries.some(r => r.day === lostDay)
    && empty.db.flashcard_settings[0].prefs["raume-links"].t === 20 && empty.db.flashcard_settings[0].prefs["raume-hidden-words"].v === '["v0001"]');

  const older = JSON.parse(text); older.version = 2; delete older.account.journal; delete older.account.bugReports;
  const broken = JSON.parse(text); broken.account.journal.push({ day: "soon", body: {} }, null); broken.account.notes.push({ id: "x" });
  const worse = JSON.parse(text); worse.account.journal = "gone";
  check("an older file still restores, a broken entry is counted and left out, a broken section is refused",
    B.parseBackup(JSON.stringify(older)).ok && B.parseBackup(JSON.stringify(broken)).summary.skipped === 3 && !B.parseBackup(JSON.stringify(worse)).ok && !B.parseBackup(text.slice(0, -40)).ok);
  w3.signOutNow();
  w3.RaumeStudy.flashcards.store.setStoredMode("guest");
  w3.localStorage.setItem("raume-journal-v1:guest", JSON.stringify({ days: { [day]: { day, s: [S("g", "guest")], at: at0, dirty: true } }, pulled: null }));
  const guest = JSON.stringify(B.buildBackup());
  w3.localStorage.removeItem("raume-journal-v1:guest");
  const applied = B.applyBackup(B.parseBackup(guest).backup);
  check("a guest's Journal is in the guest's file and comes back", applied.ok && JSON.parse(w3.localStorage.getItem("raume-journal-v1:guest")).days[day].s[0].jp[0].text === "guest");
  const noJournal = JSON.parse(guest); delete noJournal.data.journal;
  B.applyBackup(B.parseBackup(JSON.stringify(noJournal)).backup);
  check("...and a guest file from before it leaves the Journal alone", !!w3.localStorage.getItem("raume-journal-v1:guest"));

  // My own tables at launch: the device's copy first, the account's after.
  {
    const acc5 = makeAccount(), dev5 = makeDevice(), LOGIN = "sb-raume-auth-token";
    acc5.db.flashcard_settings = [{ user_id: "u" }];
    acc5.db.custom_tables = [{ id: "ct-mine", user_id: "u", title: "Furniture", category: "People & Daily Life", sort_index: 1 }];
    acc5.db.custom_rows = [{ id: "cv-desk", user_id: "u", target_table: "ct-mine", jp: [{ kanji: "机", reading: "つくえ" }], romaji: "tsukue", english: "desk", sort_index: 1, verb: null, lessons: null, jlpt: 5 }];
    const first = await openWindow(dev5, acc5, "u");
    await first.RaumeStudy.flashcards.dataOps.fetchAllFromServer();
    dev5.windows.length = 0;
    dev5.text.set(LOGIN, "{}");
    const w5 = await openWindow(dev5, acc5, "u", true), ops5 = w5.RaumeStudy.flashcards.dataOps;
    const mine = () => w5.document.querySelector('#vocabulary .table-section[data-table="ct-mine"]');
    const drawn = mine();
    check("my own table is on the page at launch, before the account answers", !!drawn && !ops5.currentUser());
    w5.signIn("u");
    await ops5.fetchAllFromServer();
    check("...and the sync leaves the page alone when nothing changed", mine() === drawn);
    acc5.db.custom_tables[0].title = "Furniture at home";
    await ops5.fetchAllFromServer();
    check("...but draws a change from another device", mine() !== drawn && /Furniture at home/.test(mine().textContent));
    w5.close(); dev5.windows.length = 0;

    const w6 = await openWindow(dev5, acc5, "u", true), ops6 = w6.RaumeStudy.flashcards.dataOps;
    const chair = w6.RaumeStudy.customVocab.addRow("ct-mine", { segments: [{ text: "いす" }], romaji: "isu", english: "chair" });
    await wait(20);
    w6.signIn("u");
    await ops6.fetchAllFromServer();
    await ops6.syncCvOutbox();
    check("a word added before the account answers stays and reaches it", w6.RaumeStudy.customVocab.customRows().some(r => r.id === chair.id) && acc5.db.custom_rows.some(r => r.id === chair.id && r.user_id === "u"));
    acc5.mode = "down";
    w6.RaumeStudy.customVocab.setTableCategory("ct-mine", "At Home");
    await wait(50);
    acc5.mode = "ok";
    const read = ops6.fetchAllFromServer(), shown = [];
    w6.RaumeStudy.customVocab.onChange(() => shown.push(w6.RaumeStudy.customVocab.customTables()[0].category));
    await read;
    await ops6.syncCvOutbox();
    check("a category changed offline never goes back to the old one", !shown.includes("People & Daily Life") && w6.RaumeStudy.customVocab.customTables()[0].category === "At Home"
      && acc5.db.custom_tables[0].category === "At Home", shown.join());
    dev5.text.delete(LOGIN);
    w6.signOutNow();
    check("signing out takes my own tables off the page", !w6.document.querySelector('[data-table="ct-mine"]') && !w6.RaumeStudy.customVocab.customTables().length);
    w6.close();
  }

  console.log("Guest words after sign-in");
  {
    const accG = makeAccount(), devG = makeDevice();
    accG.deletes = true;
    accG.db.flashcard_settings = [{ user_id: "u" }];
    const guest = id => ({ id, tableId: "1", jp: [{ text: "ぬぬ" + id.slice(-1) }], romaji: "nunu", english: id, sort: 1 });
    devG.text.set("raume-custom-vocab-guest-v1", JSON.stringify({ tables: [], rows: [guest("cv-a"), guest("cv-b"), guest("cv-c")] }));
    const wG = await openWindow(devG, accG, "u"), opsG = wG.RaumeStudy.flashcards.dataOps, cvG = wG.RaumeStudy.customVocab;
    const has = () => accG.db.custom_rows.map(r => r.id).sort().join() + " / " + cvG.customRows().map(r => r.id).sort().join();
    await wait(200);
    check("a guest's words move into the account", has() === "cv-a,cv-b,cv-c / cv-a,cv-b,cv-c");
    cvG.deleteRow("cv-a");
    await opsG.syncCvOutbox();
    accG.db.custom_rows = accG.db.custom_rows.filter(r => r.id !== "cv-b"); // deleted on another device
    await opsG.fetchAllFromServer();
    await opsG.syncCvOutbox();
    check("...and one deleted since, here or elsewhere, stays deleted", has() === "cv-c / cv-c", has());
    check("...with the guest's own copy untouched", JSON.parse(devG.text.get("raume-custom-vocab-guest-v1")).rows.length === 3);
    wG.close();
  }

  console.log("An open table while its words change");
  {
    const LOGIN = "sb-raume-auth-token", acc7 = makeAccount(), dev7 = makeDevice(), T = "ct-mine";
    const row = (id, text, english, n, lesson) => ({ id, user_id: "u", target_table: T, jp: [{ text }], romaji: id, english, sort_index: n, verb: null, lessons: [lesson], jlpt: 5 });
    acc7.db.flashcard_settings = [{ user_id: "u" }];
    acc7.db.custom_tables = [{ id: T, user_id: "u", title: "Furniture", category: "People & Daily Life", sort_index: 1 }];
    acc7.db.custom_rows = [row("cv-a", "つくえ", "desk", 1, 1), row("cv-b", "いす", "chair", 2, 1), row("cv-c", "ほんだな", "bookcase", 3, 2)];
    const tricky = id => Object.assign({}, NEW_CARD, { id: "fc-" + id, user_id: "u", vocab_id: id, direction: "jp-en", state: 2, reps: 20, lapses: 12, difficulty: 9, stability: 3, due: acc7.now(), last_review: acc7.now() });
    acc7.db.flashcards = [tricky("cv-b"), tricky("cv-c")];
    const go = (win, h) => { win.location.hash = h; win.dispatchEvent(new win.Event("popstate")); };
    const screen = win => win.document.querySelector("#vocabulary .table-section.screen-open");
    const seen = win => { const s = screen(win); return s && win.document.body.classList.contains("table-screen") ? win.RaumeStudy.vocab.screenStudyIds(s).sort().join() : "closed"; };
    const tr = (win, id) => screen(win).querySelector('tr[data-vocab-id="' + id + '"]');
    const pick = (win, q) => screen(win).querySelector(".tscreen-filter " + q).click();

    // A device that has never had my words, opened at my table's address.
    const w7 = await openWindow(dev7, acc7, "u", true), ops7 = w7.RaumeStudy.flashcards.dataOps;
    dev7.text.set(LOGIN, "{}");
    dev7.text.set("raume-table-filters", JSON.stringify({ [T]: { s: "tricky", l: ["1"] } }));
    go(w7, "#table-" + T);
    const before = seen(w7);
    w7.signIn("u");
    await ops7.fetchAllFromServer();
    check("my table's words landing after sign-in open the table its address asks for, with its saved Lesson 1 + Tricky", before === "closed" && seen(w7) === "cv-b"
      && /^Lesson 1 · Tricky · 1 word$/.test(screen(w7).querySelector(".tscreen-sub").textContent));

    // Another device adds, changes and deletes words while it's open, sorted Z-A.
    const s = screen(w7);
    s.querySelector(".sort-button").click();
    s.querySelector(".tscreen-search input").focus();
    const kept = tr(w7, "cv-b"), stale = tr(w7, "cv-c");
    acc7.db.custom_rows = acc7.db.custom_rows.filter(r => r.id !== "cv-a").concat(row("cv-d", "ベッド", "bed", 4, 1), row("cv-e", "ランプ", "lamp", 5, 1));
    byId(acc7.db.custom_rows, "cv-c").english = "bookshelf";
    acc7.db.flashcards.push(tricky("cv-d"));
    await ops7.fetchAllFromServer();
    w7.RaumeStudy.vocab.refreshKnownRows();
    check("a change from another device leaves the open table open: the same one, its unchanged rows too, the search field still mine to type in", screen(w7) === s && tr(w7, "cv-b") === kept
      && w7.document.activeElement === s.querySelector(".tscreen-search input") && w7.location.hash === "#table-" + T);
    check("...its new word joins, the changed one reads right, the deleted one goes, still Z-A", !tr(w7, "cv-a") && tr(w7, "cv-c") !== stale && /bookshelf/.test(tr(w7, "cv-c").textContent)
      && [...s.querySelectorAll("tbody tr")].map(r => r.dataset.vocabId).join() === "cv-e,cv-b,cv-c,cv-d");
    check("...and Lesson 1 + Tricky still narrows it, the new word included", seen(w7) === "cv-b,cv-d" && s.querySelector('[data-lesson="1"]').getAttribute("aria-checked") === "true"
      && s.querySelector('[data-sfilter="tricky"]').getAttribute("aria-checked") === "true");
    check("...with the list behind it whole", w7.document.querySelectorAll("#vocabulary > .table-section").length === w7.RaumeStudy.data.vocabularyTables.length
      && w7.document.querySelectorAll("#vocabulary > .table-section:not(.page-hidden)").length === 1);

    // A second window on this device adds a word.
    pick(w7, '[data-sfilter="all"]');
    const w8 = await openWindow(dev7, acc7, "u", true);
    const added = w8.RaumeStudy.customVocab.addRow(T, { segments: [{ text: "とけい" }], romaji: "tokei", english: "clock", lessons: [1] });
    await wait(50);
    check("a word added in another window joins the open table under its Lesson 1 filter", screen(w7) === s && tr(w7, "cv-b") === kept && seen(w7) === ["cv-b", "cv-d", "cv-e", added.id].sort().join());

    // A redraw with nothing new, on a lesson opened from the Dashboard.
    go(w7, "#vocabulary");
    w7.RaumeStudy.vocab.openTableFromPractice(T, [2]);
    const first = tr(w7, "cv-c");
    w7.RaumeStudy.vocab.renderAllTables();
    check("a redraw keeps a lesson opened from the Dashboard, and touches no row", seen(w7) === "cv-c" && tr(w7, "cv-c") === first);

    acc7.db.custom_tables = []; acc7.db.custom_rows = [];
    dev7.windows = [w7]; w8.close();
    await ops7.syncCvOutbox();
    acc7.db.custom_rows = [];
    await ops7.fetchAllFromServer();
    check("the open table deleted on another device goes back to the list", seen(w7) === "closed" && !w7.document.querySelector('[data-table="' + T + '"]')
      && w7.document.querySelectorAll("#vocabulary > .table-section:not(.page-hidden)").length > 10);
    w7.close();
  }

  console.log("A removed game");
  {
    const accR = makeAccount(), devA = makeDevice(), devB = makeDevice(), devC = makeDevice();
    accR.db.flashcard_settings = [{ user_id: "u" }];
    const game = (id, ms) => ({ id, at: "2026-12-08T07:26:37.676Z", mode: "crossword", n: 10, ms, help: 0, setup: "tables:0|hiragana|10" });
    accR.db.stat_records = [["gone", 3471], ["kept", 250000]].map(([id, ms]) => ({ id: "s-" + id, user_id: "u", kind: "run", key: id, value: game(id, ms) }));
    const runsOf = w => w.RaumeStudy.flashcards.puzzleRuns;
    const ids = w => runsOf(w).all().filter(r => !runsOf(w).isMarker(r)).map(r => r.id).sort().join();
    const wA = await openWindow(devA, accR, "u"), wB = await openWindow(devB, accR, "u");
    await wait(200);
    check("both devices hold both games first", ids(wA) === "gone,kept" && ids(wB) === "gone,kept");
    check("removing a game takes it out here and leaves a marker; a marker can't be removed, nor an unknown id",
      runsOf(wA).remove(["gone", "nope"]) === 1 && ids(wA) === "kept" && runsOf(wA).live().map(r => r.id).join() === "kept"
      && runsOf(wA).remove(runsOf(wA).all().filter(r => r.removes).map(r => r.id)) === 0);
    const timeIds = [runsOf(wA).all().find(r => r.removes).id, wA.RaumeStudy.shared.timeId(), wA.RaumeStudy.shared.timeId()];
    check("records take one id shape from shared.timeId: base-36 time, a dash, random characters, never the same twice",
      timeIds.every(id => /^[0-9a-z]{8,}-[0-9a-z]{1,8}$/.test(id)) && new Set(timeIds).size === 3);
    await wait(200);
    check("the marker reaches the account", accR.db.stat_records.some(r => r.kind === "run" && r.value.removes === "gone"));
    // The other device still holds the game and puts it back in the account, as a copy from before markers would.
    check("...while the other device, not yet synced, still holds the game", ids(wB) === "gone,kept");
    accR.db.stat_records = accR.db.stat_records.filter(r => r.key !== "gone").concat([{ id: "s-back", user_id: "u", kind: "run", key: "gone", value: game("gone", 3471) }]);
    const wB2 = await openWindow(devB, accR, "u"), wC = await openWindow(devC, accR, "u");
    await wait(200);
    check("yet once a device reads the marker the game is gone there, and a new device never shows it",
      ids(wB2) === "kept" && ids(wC) === "kept" && runsOf(wC).all().some(r => r.removes === "gone"));
    check("the kept game is untouched", JSON.stringify(runsOf(wC).all().find(r => r.id === "kept")) === JSON.stringify(game("kept", 250000)));
  }

  console.log("Signing out");
  {
    const accS = makeAccount(), devS = makeDevice(), U = [{ user_id: "u", prefs: {}, table_custom: {}, word_edits: {} }];
    accS.db.flashcard_settings = U;
    const has = k => devS.text.has(k), again = async () => { devS.windows.length = 0; const w = await openWindow(devS, accS, "u"); await w.RaumeStudy.flashcards.dataOps.fetchAllFromServer(); await wait(100); return w; };
    const change = (w, n) => {
      const R = w.RaumeStudy, F = R.flashcards;
      F.puzzleRuns.record({ mode: "match", n: 6, ms: 9000 + n }); F.quiz.record("v0010", "jp-en", true);
      R.knownKanji.applyRemote({ ["v000" + n]: { on: true, t: n } }); R.tableCustom.setName(String(n), "Name " + n);
      R.wordEdits.save("v001" + n, { jp: [{ text: "ことば" }], romaji: "kotoba", english: "changed " + n });
      w.localStorage.setItem("raume-links", JSON.stringify([{ url: "https://example.com/" + n }]));
    };
    const MINE = ["raume-puzzle-runs", "raume-quiz-answers", "raume-table-custom", "raume-word-edits", "raume-links", "raume-prefs-meta", "raume-custom-vocab-cache-v1"];

    let s = await again();
    change(s, 1); s.localStorage.setItem("raume-journal-drafts", '{"x":"draft"}'); s.localStorage.setItem("raume-custom-vocab-cache-v1", '{"tables":[],"rows":[]}');
    await s.RaumeStudy.flashcards.dataOps.fetchAllFromServer(); await wait(100);
    const stats = () => accS.db.stat_records.filter(r => r.kind === "run" || r.kind === "quiz").length;
    check("before signing out, everything is in the account", stats() === 2 && U[0].table_custom["1"].name === "Name 1" && U[0].word_edits.v0011.english === "changed 1" && /example.com\/1/.test(U[0].prefs["raume-links"].v));
    s.signOutNow(); await wait(60);
    check("signed out, it has left the device", !MINE.some(has), MINE.filter(has).join());
    const kept = () => JSON.parse(devS.text.get("raume-kept-u") || "{}");
    check("...and a Journal draft, which only this device has, waits out of guest mode's sight", !has("raume-journal-drafts") && Object.keys(kept()).join() === "raume-journal-drafts");
    s.close();

    s = await again();
    const E = s.RaumeStudy;
    check("signed in again, it all comes back", E.flashcards.puzzleRuns.all().length === 1 && E.flashcards.quiz.all().length === 1 && E.tableCustom.nameOf("1") === "Name 1" && E.wordEdits.isEdited("v0011") && /example.com\/1/.test(s.localStorage.getItem("raume-links")));
    accS.mode = "down";
    change(s, 2); await wait(60);
    s.signOutNow(); await wait(60);
    check("signed out offline, what hasn't synced waits under the account, none of it where a guest would see it", ["raume-puzzle-runs", "raume-quiz-answers", "raume-table-custom", "raume-word-edits", "raume-links"].every(k => k in kept() && !has(k)), MINE.filter(has).join());
    s.close();
    devS.windows.length = 0;
    let g = await openWindow(devS, accS, null, true);
    const G = g.RaumeStudy;
    G.flashcards.store.setStoredMode("guest");
    check("a guest here sees no games, names or edits of the account's", !G.flashcards.puzzleRuns.all().length && !G.tableCustom.nameOf("2") && !G.wordEdits.isEdited("v0012") && !g.localStorage.getItem("raume-journal-drafts"));
    G.flashcards.puzzleRuns.record({ mode: "match", n: 6, ms: 5000 });
    G.tableCustom.setName("2", "Guest's"); G.tableCustom.setName("3", "Guest's");
    g.localStorage.setItem("raume-journal-drafts", '{"y":"guest draft"}');
    g.close();
    accS.mode = "ok";
    s = await again();
    await s.RaumeStudy.flashcards.dataOps.syncNow(); await s.RaumeStudy.flashcards.dataOps.fetchAllFromServer(); await wait(100);
    check("...and goes up at the next sign-in, beside what was there and what a guest added, overwriting neither", stats() === 5 && U[0].table_custom["1"].name === "Name 1" && U[0].table_custom["2"].name === "Name 2" && U[0].table_custom["3"].name === "Guest's"
      && U[0].word_edits.v0011.english === "changed 1" && U[0].word_edits.v0012.english === "changed 2" && /example.com\/2/.test(U[0].prefs["raume-links"].v), stats() + JSON.stringify(U[0].table_custom) + JSON.stringify(U[0].word_edits) + JSON.stringify(U[0].prefs["raume-links"]));
    check("...with both drafts back in the Journal", s.localStorage.getItem("raume-journal-drafts") === '{"y":"guest draft","x":"draft"}' && !has("raume-kept-u"), s.localStorage.getItem("raume-journal-drafts"));
    s.signOutNow(); await wait(60);
    check("...then leaves the device too", !MINE.some(has), MINE.filter(has).join());
    s.close();

    // Sign Out itself: what would be left without a copy, and both choices.
    const sheet = async del => {
      const dev = makeDevice(), acc = makeAccount(); acc.db.flashcard_settings = [{ user_id: "u", prefs: {}, table_custom: {}, word_edits: {} }];
      const w = await openWindow(dev, acc, "u"), other = await openWindow(dev, acc, "u"), F = w.RaumeStudy.flashcards;
      await F.dataOps.fetchAllFromServer(); await wait(60);
      w.localStorage.setItem("raume-journal-drafts", '{"x":"private"}');
      w.RaumeStudy.tableCustom.setName("1", "private");
      acc.mode = "down";
      F.puzzleRuns.record({ mode: "match", n: 6, ms: 9000 });
      F.dataOps.getClient().auth.signOut = async () => { other.signOutNow(); w.signOutNow(); return { error: null }; };
      F.signOut(); await wait(250);
      const msg = w.document.getElementById("iosConfirmMsg"), text = msg ? msg.textContent : "";
      // A day waiting to sync, written last: a sync would read it from memory.
      w.localStorage.setItem("raume-journal-v1:u", JSON.stringify({ days: { "2026-12-01": { day: "2026-12-01", s: [], base: {}, at: "2026-12-01T00:00:00Z", server: null, dirty: true, rev: 1 } }, pulled: null }));
      if (msg) w.document.getElementById(del ? "iosConfirmOther" : "iosConfirmGo").click();
      await wait(80);
      const left = [...dev.text].filter(e => /private|"match"|2026-12-01/.test(e[1])).map(e => e[0]).sort().join();
      w.close(); other.close();
      return { text, left };
    };
    const keep = await sheet(false), gone = await sheet(true);
    check("Sign Out says what isn't in the account and who could read it", /Not in the account: .*games or marks not synced yet, 1 Journal draft/.test(keep.text) && /readable by anyone who uses it/.test(keep.text), keep.text);
    check("...kept, it waits under the account's own keys alone", keep.left === "raume-journal-v1:u,raume-kept-u", keep.left);
    check("...deleted, nothing of it is left in the browser, a second window open or not", gone.text !== "" && gone.left === "", gone.left);

    // supabase-js offline: the account can't be told, so the login stays.
    const asked = [], off = await openWindow(makeDevice(), makeAccount(), "u"), ops = off.RaumeStudy.flashcards.dataOps, auth = ops.getClient().auth;
    auth.signOut = async o => { asked.push(o && o.scope || "all"); return { error: o ? null : new Error("network") }; };
    await ops.signOut();
    check("offline, Sign Out still signs this device out", asked.join() === "all,local", asked.join());
    off.close();
  }

  console.log("Use counts");
  {
    const accU = makeAccount(), devU = makeDevice();
    accU.db.flashcard_settings = [{ user_id: "u" }];
    // A login already on the device, as at launch: the counts wait for it.
    const wu = await openWindow(devU, accU, "u", true), U = wu.RaumeStudy.flashcards.useCounts, st = wu.RaumeStudy.flashcards.store;
    wu.signIn("u");
    await wait(50);
    const tap = sel => wu.document.querySelector(sel).dispatchEvent(new wu.MouseEvent("click", { bubbles: true }));
    const local = () => JSON.parse(devU.text.get("raume-use"));
    const rows = () => (accU.db.stat_records || []).filter(r => r.kind === "use");
    const day = st.studyDateStr(), row = () => rows().find(r => r.key.startsWith(day + "|"));
    await U.send();
    check("signed in, the day's row reaches the account: a session, a screen and its hour", row() && row().value.sessions === 1
      && row().value.screens.vocabulary === 1 && Object.values(row().value.hours).reduce((a, b) => a + b, 0) === 1 && /^\d{4}-\d\d-\d\d\|/.test(row().key));

    accU.mode = "down";
    tap("#optionsBtn");
    await U.send();
    check("offline, a tap waits on the device", local().users.u[day].controls.options === 1 && !row().value.controls.options);
    accU.mode = "ok";
    await U.send();
    check("...and reaches the account once it's back", row().value.controls.options === 1 && local().users.u[day].sent === local().users.u[day].rev);

    // An upload still on its way while more taps land: the newer counts stay.
    accU.onWrite = async () => { tap("#optionsBtn"); U.flush(); };
    tap("#optionsBtn");
    await U.send();
    check("a tap during an upload isn't marked as sent", local().users.u[day].controls.options === 3 && local().users.u[day].sent < local().users.u[day].rev);
    await U.send();
    check("...and goes up with the next one", row().value.controls.options === 3);

    // A past day leaves the device only once the account holds its last total.
    const past = "2026-01-05", s = local();
    s.users.u[past] = { v: 1, day: past, device: s.device, platform: "mac", rev: 3, sent: 3, sessions: 2, screens: { kanji: 2 }, controls: {}, seconds: { kanji: 40 }, hours: { "21": 2 } };
    devU.text.set("raume-use", JSON.stringify(s));
    accU.db.stat_records.push({ id: "late", user_id: "u", kind: "use", key: past + "|" + s.device, value: Object.assign({}, s.users.u[past], { rev: 2, sessions: 1 }) });
    delete accU.db.stat_records.at(-1).value.sent;
    await U.send();
    check("a past day the account holds an older total of stays on the device", !!local().users.u[past] && local().users.u[past].sent === 2);
    await U.send();
    const pastRow = rows().find(r => r.key.startsWith(past + "|"));
    check("...is sent again, then leaves it once the account holds it", !local().users.u[past] && pastRow.value.rev === 3 && pastRow.value.sessions === 2 && !("sent" in pastRow.value));
    check("today's row stays on the device", !!local().users.u[day]);

    // Active time: a touch now and then while a screen is on show.
    const realNow = wu.Date.now;
    let t = realNow();
    wu.Date.now = () => t;
    wu.document.dispatchEvent(new wu.Event("pointerdown"));
    U.flush();
    const before = local().users.u[day].seconds.vocabulary || 0;
    t += 30000; wu.document.dispatchEvent(new wu.Event("pointerdown"));
    t += 20 * 60000; wu.document.dispatchEvent(new wu.Event("pointerdown"));
    wu.Date.now = realNow;
    U.flush();
    check("active time adds the gaps between touches, five minutes at most", Math.round(local().users.u[day].seconds.vocabulary - before) === 330);

    check("the use rows stay out of a backup", (await wu.RaumeStudy.flashcards.backup.prepareAccountBackup()).indexOf('"use"') < 0 && rows().length === 2);
    check("screens are named by what they are, never which table or note",
      ["#table-v12", "#practice", "#practice/games", "#notes/journal-2026-01-02", "#notes/books", "#help/reviewing", "#customize", ""].map(U.screenOf).join()
        === "table,practice/dashboard,practice/games,journal,books,help,customise,vocabulary");

    // Time by hour, on a clock the test sets.
    const realNow2 = wu.Date.now, total = m => Object.values(m || {}).reduce((x, y) => x + y, 0);
    let now2 = 0, hid = false;
    wu.Date.now = () => now2;
    Object.defineProperty(wu.document, "hidden", { configurable: true, get: () => hid });
    const touch = () => wu.document.dispatchEvent(new wu.Event("pointerdown"));
    // On the study day itself, so the times fall in today's row whenever the test runs.
    const at = (h, m, s = 0) => { const d = new wu.Date(day + "T00:00:00"); d.setHours(h, m, s, 0); return d.getTime(); };
    const snap = () => { U.flush(); return JSON.parse(JSON.stringify(local().users.u[day])); };
    now2 = at(20, 58); touch();
    let a = snap();
    now2 = at(21, 2); touch();
    let b = snap();
    const grew = (k, h) => (b[k][h] || 0) - (a[k][h] || 0);
    check("a stretch across an hour is split between the two hours", Math.round(grew("hourSeconds", "20")) === 120 && Math.round(grew("hourSeconds", "21")) === 120
      && Math.round(total(b.seconds) - total(a.seconds)) === 240);
    now2 = at(21, 10); touch(); a = snap();
    wu.location.hash = "#kanji"; now2 = at(21, 11); touch();
    now2 = at(21, 11, 30); touch(); b = snap();
    check("a screen change gives the time before it to the screen left and after it to the new one",
      Math.round(grew("seconds", "vocabulary")) === 60 && Math.round(grew("seconds", "kanji")) === 30 && grew("screens", "kanji") === 1);
    a = b; now2 = at(21, 40); touch(); b = snap();
    check("five minutes without a touch stops the time: 28 minutes away adds five, to the screen and its hour",
      Math.round(grew("seconds", "kanji")) === 300 && Math.round(grew("hourSeconds", "21")) === 300);
    now2 = at(21, 41); touch(); a = snap();
    now2 = at(21, 42); hid = true; wu.document.dispatchEvent(new wu.Event("visibilitychange"));
    now2 = at(21, 50); touch();
    now2 = at(21, 52); hid = false; wu.document.dispatchEvent(new wu.Event("visibilitychange"));
    now2 = at(21, 52, 20); touch(); b = snap();
    check("in the background the time pauses; back, a new session and the time runs again",
      Math.round(grew("seconds", "kanji")) === 80 && b.sessions === a.sessions + 1);
    now2 = at(21, 50); touch(); b = snap();
    check("a clock set back adds nothing", Math.round(grew("seconds", "kanji")) === 80);
    check("a day's time by hour adds up to its time by screen", Math.abs(total(b.hourSeconds) - total(b.seconds)) < 1);
    wu.Date.now = realNow2;
    delete wu.document.hidden;

    // Stats › Usage: the account's rows with the device's own.
    const addDays = (d, n) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
    const statsPanel = wu.document.createElement("div");
    wu.document.body.appendChild(statsPanel);
    const openStats = async () => { wu.RaumeStudy.flashcards.dashboard.renderStats(statsPanel); await wait(50); };
    const usage = () => statsPanel.querySelector("#fcUsage");
    await U.refresh();
    let sum = U.summary();
    check("under seven days of use: collecting, with what there is so far", !sum.ready && sum.daysUsed === 2 && sum.soFar.seconds > 0);
    await openStats();
    check("...the heading says so once, and each card has its line so far", /^Usage · collecting, 2 of 7 days/.test(usage().textContent)
      && usage().querySelectorAll(".fc-use-card").length === 4 && usage().querySelectorAll(".fc-home-bars").length === 0
      && (usage().textContent.match(/collecting/g) || []).length === 1);

    const other = (d, v) => ({ id: "use-" + d, user_id: "u", kind: "use", key: d + "|phone", value: Object.assign({ v: 2, day: d, device: "phone", platform: "iphone", rev: 1, sessions: 1,
      screens: { "practice/dashboard": 2 }, controls: { study: 1 }, hours: { "08": 2 } }, v) });
    for (let i = 1; i <= 6; i++) accU.db.stat_records.push(other(addDays(day, -i), { seconds: { "practice/dashboard": 600 }, hourSeconds: { "08": 600 } }));
    accU.db.stat_records.push(other(addDays(day, -7), { v: 1, seconds: { "practice/dashboard": 1200 } })); // from before time by hour
    const dev = local().device, mine = local().users.u[day];
    accU.db.stat_records.push({ id: "stale", user_id: "u", kind: "use", key: day + "|" + dev, value: Object.assign({}, mine, { rev: 1, seconds: { vocabulary: 99999 } }) });
    await U.refresh();
    sum = U.summary();
    const daily = d => sum.daily.find(x => x.day === d);
    check("seven days in: the cards show", sum.ready && sum.daysUsed === 9);
    check("a day the device hasn't confirmed shows its own newer total, not the account's older one", Math.round(daily(day).seconds) === Math.round(total(local().users.u[day].seconds)));
    check("a row from before time by hour counts in the day totals but not by hour", daily(addDays(day, -7)).seconds === 1200 && sum.hourDays === 7
      && Math.round(sum.hours[8] - (local().users.u[day].hourSeconds["08"] || 0)) === 3600);
    const thisWeek = sum.weekly[7], thisMonth = sum.monthly[5];
    check("the week and the month add up from the same day totals", Math.round(thisWeek.seconds) === Math.round(sum.daily.filter(x => x.day >= thisWeek.day).reduce((n, x) => n + x.seconds, 0))
      && Math.round(thisMonth.seconds) === Math.round(sum.daily.filter(x => x.day.slice(0, 7) === thisMonth.month).reduce((n, x) => n + x.seconds, 0))
      && Math.round(sum.total30) === Math.round(sum.daily.reduce((n, x) => n + x.seconds, 0)));
    check("where the time goes and what I use most, by name", sum.where.some(w => w[0] === "Flashcards" && w[1] === 4800) && sum.screens[0][0] === "Flashcards"
      && sum.controls.some(c => c[0] === "Study" && c[1] === 7) && sum.notOpened.includes("Links") && !sum.notOpened.includes("Kanji"));
    await openStats();
    check("Stats draws the four cards: hours, a range of days, ranked rows", !/collecting/.test(usage().textContent) && usage().querySelectorAll(".fc-home-bars").length === 2
      && usage().querySelector('.fc-use-axis[data-n="24"]') && usage().querySelector('.fc-use-axis[data-n="14"]') && usage().querySelectorAll(".fc-use-list").length === 2);
    usage().querySelector('[data-use-view="week"]').click();
    check("...and Week redraws Time in raume by week", !!usage().querySelector('.fc-use-axis[data-n="8"]') && usage().querySelector('[data-use-view="week"]').getAttribute("aria-pressed") === "true");

    wu.signOutNow();
    await wait(20);
    const kept = JSON.stringify(local());
    tap("#optionsBtn");
    U.flush();
    check("signed out, nothing is counted", JSON.stringify(local()) === kept);
    wu.close();

    const counted = await Promise.all(["http://127.0.0.1:4173/", "http://localhost:4173/"].map(async origin => {
      const acc = makeAccount(), dev = makeDevice();
      acc.db.flashcard_settings = [{ user_id: "u" }];
      const w = await openWindow(dev, acc, "u", true, origin), use = w.RaumeStudy.flashcards.useCounts;
      w.signIn("u");
      await wait(50);
      w.document.querySelector("#optionsBtn").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      use.flush();
      await use.send();
      const there = (acc.db.stat_records || []).some(r => r.kind === "use"), here = dev.text.has("raume-use");
      w.close();
      return there || here;
    }));
    check("on this Mac's own server nothing is counted, on the device or in the account", counted.join() === "false,false");
  }

  console.log(failures ? "\n" + failures + " failed." : "\nAll sync checks passed.");
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
