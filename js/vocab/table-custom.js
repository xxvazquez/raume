// Per-table personalisation -- a custom icon and tile colour, a custom display name, and a
// custom running order for tables and categories -- layered over the Git-only
// vocabulary data. localStorage is the
// immediate source of truth so
// headers render without waiting on the network; when the flashcards feature
// reports a signed-in account it also syncs through Supabase (see
// js/flashcards/data-ops.js + bootstrap.js), so a chosen icon follows me to
// another device. Never touches the dataset or its validation.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.tableCustom = (function () {
  "use strict";

  var KEY = "raume-table-custom";
  var cache = null;
  var listeners = [];
  var remotePush = null;

  function load() {
    if (cache) return cache;
    try {
      var raw = window.localStorage.getItem(KEY);
      cache = raw ? JSON.parse(raw) : {};
    } catch (e) { cache = {}; }
    if (!cache || typeof cache !== "object") cache = {};
    return cache;
  }
  function persistLocal() {
    window.RaumeStudy.shared.keep(KEY, JSON.stringify(cache));
  }
  window.RaumeStudy.shared.onOtherWindow(KEY, function () { cache = null; announce(); });
  // `change` tells listeners how much moved: { id } when only that one
  // table's look changed (its icon or colour -- patch it in place), nothing
  // when anything else may have (hidden, a name, which can re-sort the A-Z
  // default, order, a reset, a sync) -- re-sequence everything.
  function announce(change) { listeners.forEach(function (fn) { try { fn(change || null); } catch (e) {} }); }

  // Signed in, every record carries the time it last changed (`t`), so the
  // account merges table by table, the newer edit winning. One left empty
  // keeps its time alone, { t }: that's how the account and my other devices
  // learn a name was cleared. A guest's edits carry none: the account wins.
  function stampOf(rec) { return (rec && rec.t) || 0; }
  function holds(rec) { return !!rec && Object.keys(rec).some(function (f) { return f !== "t"; }); }
  function signedIn() { var cv = window.RaumeStudy.customVocab; return !!cv && cv.isSignedIn(); }

  // A local edit: write through to localStorage, tell the UI, and push it to
  // the account if one is connected.
  function mutate(fn, change) {
    var before = JSON.parse(JSON.stringify(load()));
    fn();
    if (signedIn()) Object.keys(Object.assign({}, before, cache)).forEach(function (k) {
      if (JSON.stringify(cache[k]) === JSON.stringify(before[k])) return;
      cache[k] = Object.assign({}, cache[k], { t: Math.max(Date.now(), stampOf(before[k]) + 1) });
    });
    persistLocal();
    announce(change);
    if (remotePush) { try { remotePush(getAll()); } catch (e) {} }
  }

  function entry(id) { return load()[String(id)] || {}; }
  function iconOf(id) { return entry(id).icon || ""; }
  function nameOf(id) { return entry(id).name || ""; }
  function colorOf(id) { return entry(id).color || ""; }
  // Everything customised, without the records that only say "cleared".
  function getAll() {
    var all = JSON.parse(JSON.stringify(load()));
    Object.keys(all).forEach(function (k) { if (!holds(all[k])) delete all[k]; });
    return all;
  }
  // Hidden from the reference pages entirely (Customise brings it back).
  // A hidden table's words keep their flashcards; hiding a word (below)
  // takes it out of study too.
  function isHidden(id) { return !!entry(id).hidden; }

  // Set (or, with a falsy value, clear) one field of a table's record, pruning
  // the record entirely once it holds nothing.
  function setField(id, field, value) {
    mutate(function () {
      var k = String(id);
      if (value) { cache[k] = cache[k] || {}; cache[k][field] = value; }
      else if (cache[k]) { delete cache[k][field]; if (!holds(cache[k])) delete cache[k]; }
    }, field === "icon" || field === "color" ? { id: String(id) } : null);
  }
  function setIcon(id, icon) { setField(id, "icon", icon); }
  // A tile colour key from icons.colors ("green", "clay", …); "" goes back to
  // the automatic one.
  function setColor(id, color) {
    var ic = window.RaumeStudy.icons;
    setField(id, "color", ic && ic.hasColor(color) ? color : "");
  }
  function setHidden(id, hidden) { setField(id, "hidden", !!hidden); }
  // Pinned: listed in its section's Pinned group, above every category. Holds
  // when it was pinned, so pins keep the order I made them in.
  function pinnedAt(id) { return Number(entry(id).pinned) || 0; }
  function setPinned(id, at) { setField(id, "pinned", at === true ? Date.now() : at); }
  function setName(id, name) {
    setField(id, "name", typeof name === "string" ? name.trim().slice(0, 40) : "");
  }
  // Drop every customisation for one table (the Customise page's per-row reset).
  // Order lives under a separate key, so a table keeps its custom position;
  // hidden and pinned survive too -- Reset is about name/icon/colour, and
  // each has its own control.
  function clear(id) {
    mutate(function () {
      var k = String(id), was = cache[k] || {}, kept = {};
      delete cache[k];
      ["hidden", "pinned"].forEach(function (f) { if (was[f]) kept[f] = was[f]; });
      if (holds(kept)) cache[k] = kept;
    });
  }

  // A table of my own was deleted: drop everything held for it -- name,
  // icon, colour, hidden, and its place in any saved order -- so the record
  // doesn't linger in the account's settings row after the table is gone.
  function forget(id) {
    var k = String(id);
    mutate(function () {
      delete cache[k];
      var rec = cache[ORDER_KEY];
      if (rec && rec.tables) {
        Object.keys(rec.tables).forEach(function (cat) {
          rec.tables[cat] = (rec.tables[cat] || []).filter(function (x) { return String(x) !== k; });
        });
      }
    });
  }

  // ---- Running order -------------------------------------------------------
  // One reserved record, "__order", holds the custom sequence the reader set
  // on the Customise page:
  //   { tables: { [categoryName]: [tableId, ...] },
  //     categories: { [sectionName]: [categoryName, ...] } }
  // A list only names the items the reader has moved; anything unlisted keeps
  // its default (A-Z) position after them. Table ids are never "__order", so
  // this can't collide with a real table's record.
  var ORDER_KEY = "__order";
  function orderRecord() {
    var o = load()[ORDER_KEY];
    return o && typeof o === "object" ? o : {};
  }
  // Category names retired on 2026-11-30, when Food & Ingredients and
  // Kitchen & Dining became one Food & Kitchen. A saved order, a folded
  // heading or one of my own tables that still names an old one reads as
  // the new name, so nothing set before the merge is lost. Safe to drop a
  // few releases on.
  var RENAMED_CATEGORIES = { "Food & Ingredients": "Food & Kitchen", "Kitchen & Dining": "Food & Kitchen" };
  function categoryName(name) {
    return Object.prototype.hasOwnProperty.call(RENAMED_CATEGORIES, name) ? RENAMED_CATEGORIES[name] : name;
  }
  function uniq(list) {
    return list.filter(function (x, i) { return list.indexOf(x) === i; });
  }
  function tableOrder(name) {
    var t = orderRecord().tables || {}, ids = [], found = false;
    Object.keys(t).forEach(function (k) {
      if (categoryName(k) !== name || !Array.isArray(t[k])) return;
      found = true;
      ids = ids.concat(t[k].map(String));
    });
    return found ? uniq(ids) : null;
  }
  function categoryOrder(sectionName) {
    var c = orderRecord().categories || {};
    return Array.isArray(c[sectionName]) ? uniq(c[sectionName].map(categoryName)) : null;
  }
  function setTableOrder(name, ids) {
    mutate(function () {
      var rec = cache[ORDER_KEY] && typeof cache[ORDER_KEY] === "object" ? cache[ORDER_KEY] : {};
      rec.tables = rec.tables || {};
      Object.keys(rec.tables).forEach(function (k) { if (k !== name && categoryName(k) === name) delete rec.tables[k]; });
      rec.tables[name] = (ids || []).map(String);
      cache[ORDER_KEY] = rec;
    });
  }
  function setCategoryOrder(sectionName, names) {
    mutate(function () {
      var rec = cache[ORDER_KEY] && typeof cache[ORDER_KEY] === "object" ? cache[ORDER_KEY] : {};
      rec.categories = rec.categories || {};
      rec.categories[sectionName] = (names || []).slice();
      cache[ORDER_KEY] = rec;
    });
  }
  function hasCustomOrder() {
    var rec = orderRecord();
    return !!((rec.tables && Object.keys(rec.tables).length) || (rec.categories && Object.keys(rec.categories).length));
  }
  function resetOrder() {
    mutate(function () { delete cache[ORDER_KEY]; });
  }

  // The account hands a record's fields back in its own order: the same
  // record must not read as a change.
  function text(v) {
    return JSON.stringify(v, function (key, x) {
      if (!x || typeof x !== "object" || Array.isArray(x)) return x;
      return Object.keys(x).sort().reduce(function (out, f) { out[f] = x[f]; return out; }, {});
    });
  }
  // Lay the account's copy over this device's, table by table: the newer
  // edit wins, a cleared one included, and the account wins a tie. A table
  // only this device has -- named as a guest, before signing in -- is kept.
  // Returns the whole merged object when the account lacks something in it,
  // else null. `mineOnTie`: an edit from before records carried a time is
  // still waiting to go up, so this device wins a tie instead.
  function mergeRemote(obj, mineOnTie) {
    var remote = obj && typeof obj === "object" ? obj : {}, merged = {}, ahead = false, changed = false;
    load();
    Object.keys(Object.assign({}, cache, remote)).forEach(function (k) {
      var a = cache[k], b = remote[k], gap = stampOf(a) - stampOf(b);
      var mine = !!a && (!b || gap > 0 || (gap === 0 && !!mineOnTie));
      if (a && b && text(a) === text(b)) { merged[k] = a; return; }
      merged[k] = mine ? a : b;
      if (mine) ahead = true; else changed = true;
    });
    if (changed) {
      cache = JSON.parse(JSON.stringify(merged));
      persistLocal();
      announce();
    }
    return ahead ? merged : null;
  }
  function applyRemote(obj, mineOnTie) {
    if (mergeRemote(obj, mineOnTie) && remotePush) { try { remotePush(getAll()); } catch (e) {} }
  }

  function onChange(fn) { listeners.push(fn); }
  function setRemotePush(fn) { remotePush = fn; }

  // Hidden words (a row's Hide row): out of the tables and out of my
  // flashcards -- Study skips them, reviews, counts and games leave them
  // out, and their cards keep every bit of progress for when Show all
  // brings them back. A list of vocab ids, a synced preference
  // (data-ops SYNCED_PREFS), so it follows me to another device.
  var WORDS_KEY = "raume-hidden-words";
  var hiddenWords = null;
  var wordListeners = [];
  function loadHiddenWords() {
    if (hiddenWords) return hiddenWords;
    hiddenWords = {};
    try {
      var list = JSON.parse(window.localStorage.getItem(WORDS_KEY) || "[]");
      if (Array.isArray(list)) list.forEach(function (id) { hiddenWords[String(id)] = true; });
    } catch (e) {}
    return hiddenWords;
  }
  function isWordHidden(id) { return !!loadHiddenWords()[String(id)]; }
  function hiddenWordIds() { return Object.keys(loadHiddenWords()); }
  function setWordsHidden(ids, hidden) {
    var map = loadHiddenWords(), changed = false;
    (ids || []).forEach(function (id) {
      var k = String(id);
      if (!!map[k] === !!hidden) return;
      if (hidden) map[k] = true; else delete map[k];
      changed = true;
    });
    if (!changed) return;
    var list = Object.keys(map);
    window.RaumeStudy.shared.keep(WORDS_KEY, list.length ? JSON.stringify(list) : null);
    wordListeners.forEach(function (fn) { try { fn(); } catch (e) {} });
  }
  function onWordsChange(fn) { wordListeners.push(fn); }
  // Hidden on another device, or in another window: read the list again.
  document.addEventListener("raume:prefs-applied", rereadHidden);
  window.RaumeStudy.shared.onOtherWindow(WORDS_KEY, rereadHidden);
  function rereadHidden() {
    var before = JSON.stringify(Object.keys(loadHiddenWords()).sort());
    hiddenWords = null;
    if (JSON.stringify(Object.keys(loadHiddenWords()).sort()) === before) return;
    wordListeners.forEach(function (fn) { try { fn(); } catch (e) {} });
  }

  return {
    iconOf: iconOf, nameOf: nameOf, colorOf: colorOf, entry: entry, getAll: getAll,
    isHidden: isHidden, setHidden: setHidden, pinnedAt: pinnedAt, setPinned: setPinned,
    isWordHidden: isWordHidden, hiddenWordIds: hiddenWordIds, setWordsHidden: setWordsHidden, onWordsChange: onWordsChange,
    setIcon: setIcon, setColor: setColor, setName: setName, clear: clear, forget: forget,
    tableOrder: tableOrder, categoryOrder: categoryOrder, categoryName: categoryName,
    setTableOrder: setTableOrder, setCategoryOrder: setCategoryOrder,
    hasCustomOrder: hasCustomOrder, resetOrder: resetOrder,
    applyRemote: applyRemote, mergeRemote: mergeRemote, onChange: onChange, setRemotePush: setRemotePush,
    STORAGE_KEY: KEY
  };
})();
