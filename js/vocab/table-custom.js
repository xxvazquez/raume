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

  // A local edit: write through to localStorage, tell the UI, and push the
  // whole object to the account if one is connected (last edit wins).
  function mutate(fn, change) {
    load();
    fn();
    persistLocal();
    announce(change);
    if (remotePush) { try { remotePush(getAll()); } catch (e) {} }
  }

  function entry(id) { return load()[String(id)] || {}; }
  function iconOf(id) { return entry(id).icon || ""; }
  function nameOf(id) { return entry(id).name || ""; }
  function colorOf(id) { return entry(id).color || ""; }
  function getAll() { return JSON.parse(JSON.stringify(load())); }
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
      else if (cache[k]) { delete cache[k][field]; if (!Object.keys(cache[k]).length) delete cache[k]; }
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
  function setName(id, name) {
    setField(id, "name", typeof name === "string" ? name.trim().slice(0, 40) : "");
  }
  // Drop every customisation for one table (the Customise page's per-row reset).
  // Order lives under a separate key, so a table keeps its custom position;
  // hidden survives too -- Reset is about name/icon/colour, and un-hiding has
  // its own control.
  function clear(id) {
    mutate(function () {
      var k = String(id), keep = cache[k] && cache[k].hidden;
      delete cache[k];
      if (keep) cache[k] = { hidden: true };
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

  // Reconcile with the account's copy on sign-in. Per table: the account wins
  // for any table it already has (it's the shared source of truth across
  // devices), but a table customised locally that the account doesn't know
  // about yet -- e.g. set as a guest, before signing in -- is kept and pushed
  // up rather than dropped.
  function applyRemote(obj, localWins) {
    var remote = obj && typeof obj === "object" ? obj : {};
    load();
    var merged = {};
    // `localWins`: this device has edits the account hasn't received yet
    // (made offline), so they outrank the older row instead of being undone.
    var base = localWins ? remote : cache, winner = localWins ? cache : remote;
    Object.keys(base).forEach(function (k) { merged[k] = base[k]; });
    Object.keys(winner).forEach(function (k) { merged[k] = winner[k]; });
    var mergedJson = JSON.stringify(merged);
    var changedLocally = mergedJson !== JSON.stringify(cache);
    var addsToRemote = mergedJson !== JSON.stringify(remote);
    if (!changedLocally && !addsToRemote) return;
    if (changedLocally) {
      cache = JSON.parse(mergedJson);
      persistLocal();
      announce();
    }
    if (addsToRemote && remotePush) { try { remotePush(getAll()); } catch (e) {} }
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
    isHidden: isHidden, setHidden: setHidden,
    isWordHidden: isWordHidden, hiddenWordIds: hiddenWordIds, setWordsHidden: setWordsHidden, onWordsChange: onWordsChange,
    setIcon: setIcon, setColor: setColor, setName: setName, clear: clear, forget: forget,
    tableOrder: tableOrder, categoryOrder: categoryOrder, categoryName: categoryName,
    setTableOrder: setTableOrder, setCategoryOrder: setCategoryOrder,
    hasCustomOrder: hasCustomOrder, resetOrder: resetOrder,
    applyRemote: applyRemote, onChange: onChange, setRemotePush: setRemotePush,
    STORAGE_KEY: KEY
  };
})();
