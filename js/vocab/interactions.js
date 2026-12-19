// Vocabulary page -- interaction half of RaumeStudy.vocab.
//
// Section routing (Vocabulary / Kanji / Notes / Practice), the
// per-table accordion and overflow menus, print, cross-section search, the
// column-visibility filter, the top navigation and the casual/polite toggle.
// Augments the RaumeStudy.vocab object that js/vocab/render.js creates. Loaded
// after render.js; keeps the exact DOMContentLoaded lifecycle the old
// js/app.js had.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.vocab = window.RaumeStudy.vocab || {};
(function () {
  var vocab = window.RaumeStudy.vocab;

  // Print a clean A4 sheet of one table, a whole section (all its tables), or
  // the whole reference. Every case marks the wanted .table-section(s)
  // .print-target and lets @media print hide the rest.
  //   scope: 'all' | 'section' | a table id
  function printScope(scope){
    let targets;
    if (scope === 'all') {
      targets = document.querySelectorAll('#vocabulary .table-section');
    } else if (scope === 'section') {
      const name = document.body.dataset.activeSection || 'vocabulary';
      targets = document.querySelectorAll('#vocabulary .table-section[data-section="' + name + '"]');
    } else {
      targets = document.querySelectorAll('.table-section[data-table="' + scope + '"]');
    }
    if (!targets.length) return;
    markForPrint(targets);
    window.print();
  }
  function markForPrint(targets){
    document.body.classList.add('print-only');
    document.querySelectorAll('.table-section').forEach(s=>s.classList.remove('print-target', 'print-whole'));
    // A table never opened has no rows yet (render.js ensureRows).
    if (vocab.buildAllRows) vocab.buildAllRows(targets);
    // A table that fits on one A4 sheet prints whole (.print-whole); a longer
    // one runs on under its repeated header. Rows a sheet holds: ~15 word
    // rows, 5 stacked sentences, 24 kanji tiles (four rows of six, each tile
    // carrying its stroke order and example word).
    targets.forEach(s=>{
      const t = s.querySelector('.vocab');
      const n = t ? t.querySelectorAll('tbody tr:not(.row-hidden):not(.level-out):not(.lesson-out):not(.tsearch-out):not(.search-hidden)').length : 0;
      const fits = !t ? true : t.classList.contains('vocab-sentences') ? n <= 5 : t.classList.contains('vocab-kanji') ? n <= 24 : n <= 14;
      s.classList.toggle('print-whole', fits);
      s.classList.add('print-target');
    });
  }
  // The browser's own Print (Cmd+P) prints what's on screen: the open table
  // or tables, or a search's results, exactly as Print does. With every
  // table closed it's the list of their names.
  window.addEventListener('beforeprint',()=>{
    const body = document.body, page = body.dataset.activePage;
    if (body.classList.contains('print-only') || (page !== 'vocabulary' && page !== 'kanji')) return;
    const shown = [...document.querySelectorAll('#vocabulary .table-section:not(.page-hidden):not(.search-hidden):not(.user-hidden)')];
    const asList = !body.classList.contains('is-searching') && !body.classList.contains('table-screen');
    const open = shown.filter(s=>!s.classList.contains('collapsed') && !(asList && s.classList.contains('cat-folded')));
    if (open.length) markForPrint(open);
    else if (asList) body.classList.add('print-list');
  });
  window.addEventListener('afterprint',()=>{
    document.body.classList.remove('print-only', 'print-list');
    document.querySelectorAll('.table-section').forEach(s=>s.classList.remove('print-target', 'print-whole'));
  });

  // Once I've opened/closed tables in a section (or used Expand all), that
  // section keeps its layout when I navigate away and back -- only a section
  // I've never touched falls to the first-table default.
  const sectionLayout = {}; // name -> { touched: true, expandAll: bool }
  function noteSectionLayout(name) {
    if (!name) return;
    sectionLayout[name] = { touched: true, expandAll: document.body.classList.contains('expand-all-mode') };
  }

  function toggleSection(section) {
    // A Vocabulary table opens as its own screen (below); only a search
    // still opens its tables in place.
    if (isScreenTable(section) && !document.body.classList.contains('is-searching')) {
      if (!section.classList.contains('screen-open')) goToTable(section.dataset.table);
      return;
    }
    // Keep the row I tapped under my finger: opening restyles its header
    // and the accordion may close a table above it, both of which would
    // otherwise slide it away -- scroll by however far it moved. Measured on
    // the section, not its title: an open title is sticky, so it reports
    // where it's pinned rather than where it sits, and the correction
    // came out hundreds of pixels wrong.
    const head = section;
    const topBefore = head.getBoundingClientRect().top;
    if (section.classList.contains('collapsed') && vocab.ensureRows) vocab.ensureRows(section);
    section.classList.toggle('collapsed');
    const toggle=section.querySelector('.section-toggle');
    toggle.setAttribute('aria-expanded', String(!section.classList.contains('collapsed')));
    // Accordion: opening one table in a category with several closes the others,
    // so a category only ever shows one open table at a time.
    if (!section.classList.contains('collapsed')) collapseSiblingSections(section);
    updatePoliteVisibility(); // expanding/collapsing the Verbs table changes whether "Show polite" applies
    noteSectionLayout(section.dataset.section);
    const moved = head.getBoundingClientRect().top - topBefore;
    if (moved) window.scrollBy(0, moved);
    if (vocab.syncTableIndexActive) vocab.syncTableIndexActive();
  }
  function expandSection(section) {
    if (vocab.ensureRows) vocab.ensureRows(section);
    section.classList.remove('collapsed');
    section.querySelector('.section-toggle').setAttribute('aria-expanded','true');
  }
  function collapseSection(section) {
    section.classList.add('collapsed');
    const toggle=section.querySelector('.section-toggle');
    if (toggle) toggle.setAttribute('aria-expanded','false');
  }
  // Collapse every other table sharing this one's content category -- unless
  // "Expand all" is on, where every table stays open on purpose. (Search
  // results span sections and set their own state, so this only runs for
  // normal section navigation and manual toggles.)
  function collapseSiblingSections(section) {
    if (document.body.classList.contains('expand-all-mode')) return;
    const category=section.dataset.category;
    document.querySelectorAll('#vocabulary .table-section').forEach(function (s) {
      if (s !== section && s.dataset.category === category) collapseSection(s);
    });
  }

  function visibleSectionTables() {
    return [...document.querySelectorAll('#vocabulary .table-section:not(.page-hidden):not(.search-hidden)')];
  }
  // Land collapsed: every table closed until I open one -- no table's
  // content is presumed more relevant than another's. One click (or Expand
  // all) opens any of them; opening one still collapses its category
  // siblings (collapseSiblingSections), so it stays a one-open accordion
  // from there.
  function collapseAll(list) {
    list.forEach(collapseSection);
  }
  function setExpandAll(on) {
    document.body.classList.toggle('expand-all-mode', on);
    const list = visibleSectionTables();
    if (on) list.forEach(expandSection);
    else collapseAll(list);
    syncExpandAllBtn();
    if (vocab.syncTableIndexActive) vocab.syncTableIndexActive();
    updatePoliteVisibility();
    noteSectionLayout(document.body.dataset.activeSection || 'vocabulary');
  }
  function syncExpandAllBtn() {
    const btn = document.getElementById('expandAllBtn');
    if (!btn) return;
    const on = document.body.classList.contains('expand-all-mode');
    btn.textContent = on ? 'Collapse all' : 'Expand all';
    btn.setAttribute('aria-pressed', String(on));
  }
  function updateHiddenStatus(section) {
    const count = section.querySelectorAll('tbody tr.row-hidden').length;
    const status = section.querySelector('.rows-hidden-status');
    status.hidden = count === 0;
    status.querySelector('.rows-hidden-count').textContent = count + ' row' + (count === 1 ? '' : 's') + ' hidden';
  }
  // Close the open per-table overflow menu, resetting its button's aria
  // state. Only one is ever open (the click handler below opens them), so it
  // is remembered rather than searched for -- this runs on every click.
  let openMenuList = null;
  function closeSectionMenus(except) {
    const list = openMenuList;
    if (!list || list === except) return;
    openMenuList = null;
    list.hidden = true;
    const btn = list.parentElement && list.parentElement.querySelector('.section-menu-btn, .print-menu-btn');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    const section = list.closest('.table-section');
    if (section) section.classList.remove('menu-open');
  }
  // A table screen's ⋯ Show / Cover answers ticks (render.js) mirror the
  // Options switches; read fresh each time the menu opens.
  function tableViewSwitch(key, section) {
    // A sentence table's English is the sentences' own switch.
    if (key === 'english' && section && section.querySelector('.vocab-sentences')) return document.getElementById('sentenceEnToggle');
    return key === 'cover' ? document.getElementById('selftestToggle')
      : key === 'romaji' ? document.getElementById('romajiToggle')
      : key === 'pitch' ? document.getElementById('pitchToggle')
      : document.querySelector('.opt-switch input[data-col="' + key + '"]');
  }
  function syncTableViewItems(list) {
    const section = list.closest('.table-section');
    list.querySelectorAll('.tview-item').forEach(function (item) {
      const sw = tableViewSwitch(item.dataset.tview, section);
      item.setAttribute('aria-checked', String(!!(sw && sw.checked)));
    });
  }
  // A sentence's English is blurred until a tap on it (.en-shown) or
  // Options › English in sentences (css/site.css, the same conditions). Not
  // while searching, nor with the Japanese hidden: then it's what I read.
  function sentenceCovered(row) {
    const cl = document.body.classList;
    return !!(row && row.closest('#vocabulary .vocab-sentences')) && !row.classList.contains('en-shown')
      && !['show-sentence-en', 'is-searching', 'selftest-mode', 'hide-japanese', 'hide-english'].some(function (c) { return cl.contains(c); });
  }
  function coverSentences(root) {
    root.querySelectorAll('tr.en-shown').forEach(function (r) { r.classList.remove('en-shown'); });
  }
  // The "jump to a table" dropdown.
  function closeTableIndexMenu() {
    const menu = document.getElementById('tindexMenu');
    if (menu) menu.hidden = true;
    const trigger = document.querySelector('.tindex-trigger');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
    const bar = document.querySelector('.vocab-toolbar');
    if (bar) bar.classList.remove('tindex-open');
  }
  // The toolbar's Options sheet (column switches, Cover answers, Show polite,
  // Expand all, Print, the row legend).
  function optionsSheetOpen() {
    const sheet = document.getElementById('optionsSheet');
    return !!sheet && !sheet.hidden;
  }
  // A row with a chevron (JLPT level, Print) pushes its own page inside the
  // sheet; "‹ Options" goes back. Closing the sheet always lands on the
  // main page next time.
  function showOptionsPage(name) {
    const sheet = document.getElementById('optionsSheet');
    if (!sheet) return;
    let shown = null;
    sheet.querySelectorAll('.opt-page').forEach(function (p) {
      p.hidden = p.dataset.page !== name;
      if (!p.hidden) shown = p;
    });
    const sub = name !== 'main';
    sheet.classList.toggle('is-sub', sub);
    document.getElementById('optionsBack').hidden = !sub;
    document.getElementById('optionsTitle').textContent = sub && shown ? shown.dataset.title : 'Options';
    sheet.scrollTop = 0;
  }
  function setOptionsSheet(open) {
    const sheet = document.getElementById('optionsSheet');
    if (!sheet) return;
    if (!open && sheet.classList.contains('is-sub')) showOptionsPage('main');
    sheet.hidden = !open;
    const scrim = document.getElementById('optionsScrim');
    if (scrim) scrim.hidden = !open;
    const btn = document.getElementById('optionsBtn');
    if (btn) btn.setAttribute('aria-expanded', String(open));
    const bar = sheet.closest('.vocab-toolbar');
    if (bar) bar.classList.toggle('options-open', open);
  }
  function closeOptionsSheet() { setOptionsSheet(false); }
  // The Options button carries a dot whenever something is off its default --
  // a column hidden, answers covered, polite on -- so a covered table never
  // looks broken with the sheet shut. Polite only counts where it applies (a
  // verb table on screen); elsewhere it does nothing and its row is hidden.
  function updateOptionsDot() {
    const dot = document.getElementById('optionsDot');
    if (!dot) return;
    const cl = document.body.classList;
    const pt = document.getElementById('politeToggle');
    const changed = cl.contains('hide-japanese') || cl.contains('hide-furigana') || cl.contains('hide-english')
      || cl.contains('show-sentence-en') || cl.contains('show-romaji') || cl.contains('show-pitch') || cl.contains('selftest-mode') || cl.contains('no-progress-hl') || (cl.contains('show-polite') && !!pt && !pt.closest('.opt-row').hidden)
      || !!document.body.dataset.jlptFilter;
    dot.hidden = !changed;
    const btn = document.getElementById('optionsBtn');
    if (btn) btn.setAttribute('aria-label', changed ? 'Options (some changed)' : 'Options');
  }

  /* The four main study areas. Vocabulary / Kanji each render a set
     of table-sections (Vocabulary keeps its content-category sub-headings);
     Flashcards is its own page. Search is the one thing that reaches across
     section boundaries -- it reveals matches everywhere, then restores the
     active section when the query is cleared. */
  // Help and Customise are screens I visit from where I am, not places of
  // their own: each opens like a pushed iOS screen -- "‹ Vocabulary" back
  // to where I was, scrolled as I left it, and that tab stays lit in the
  // nav. Going from one to the other keeps the one origin; reached by URL
  // alone (a reload), Back goes to Vocabulary. utilityDepth: the history
  // entries pushed since leaving the origin, so Back is a real Back.
  var UTILITY_PAGES = { help: true, customize: true };
  var UTILITY_HOME = { hash: 'vocabulary', label: 'Vocabulary', page: null, section: 'vocabulary', y: 0 };
  var UTILITY_BACK_ICON = '<svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.5 3.5 6 9l5.5 5.5"/></svg>';
  var utilityFrom = null, utilityDepth = 0;
  function noteUtilityOrigin(fromRoute) {
    const page = document.body.dataset.activePage;
    if (fromRoute) { utilityDepth = 0; return; }
    if (UTILITY_PAGES[page]) return;
    utilityDepth = 0;
    const own = page === 'flashcards' || page === 'notes';
    const section = own ? null : (document.body.dataset.activeSection || 'vocabulary');
    utilityFrom = {
      hash: (location.hash || '').replace(/^#/, '') || section || page,
      label: page === 'flashcards' ? 'Practice' : page === 'notes' ? 'Library' : section === 'kanji' ? 'Kanji' : 'Vocabulary',
      page: own ? page : null, section: section, y: window.scrollY || 0
    };
  }
  vocab.utilityBackHtml = function () {
    return '<button type="button" class="fc-back utility-back">' + UTILITY_BACK_ICON + (utilityFrom || UTILITY_HOME).label + '</button>';
  };
  vocab.leaveUtilityPage = function () {
    const from = utilityFrom || UTILITY_HOME;
    if (utilityDepth > 0) {
      const restore = function () {
        window.removeEventListener('popstate', restore);
        requestAnimationFrame(function () { window.scrollTo(0, from.y); });
      };
      window.addEventListener('popstate', restore);
      history.go(-utilityDepth);
    } else {
      try { history.replaceState(null, '', '#' + from.hash); } catch (e) { /* the route below still runs */ }
      routeFromHash();
      window.scrollTo(0, from.y);
    }
    utilityDepth = 0;
  };
  document.addEventListener('click', function (e) {
    if (e.target.closest('.utility-back')) vocab.leaveUtilityPage();
  });

  function markActiveNav(sectionName) {
    const shown = document.body.dataset.activePage;
    // On Help or Customise, the tab I came from stays lit.
    const from = UTILITY_PAGES[shown] ? (utilityFrom || UTILITY_HOME) : null;
    const page = from ? from.page : shown;
    if (from) sectionName = from.section;
    document.querySelectorAll('#siteNav .site-nav-link').forEach(function (link) {
      // A page tab (Library, Practice) is on while its page is; a section
      // tab while the reference shows that section.
      const on = link.dataset.page
        ? page === link.dataset.page
        : (page !== 'flashcards' && page !== 'notes' && link.dataset.section === sectionName);
      link.classList.toggle('active', on);
    });
    const help = document.getElementById('helpToggle');
    if (help) help.classList.toggle('active', shown === 'help');
  }

  // Reflect the current view in the URL hash (#vocabulary /
  // #kanji / #practice / #table-N) so a section or a specific
  // table can be bookmarked, shared and survive a reload. `fromRoute` = we're
  // already responding to a hash, so don't push it again.
  function setHash(h, fromRoute) {
    if (fromRoute) return false;
    if (('#' + h) === location.hash) return false;
    try { history.pushState(null, '', '#' + h); } catch (e) { location.hash = h; }
    return true;
  }

  // Re-sequence #vocabulary + the table directory to the current custom order
  // (Customise page), then keep search's order snapshot in step. Cheap and
  // idempotent -- safe to call on every section entry and order change.
  function applyTableOrder() {
    if (vocab.reflowLayout) vocab.reflowLayout();
    if (vocab.resyncLayoutSnapshot) vocab.resyncLayoutSnapshot();
    if (vocab.syncTableIndexActive) vocab.syncTableIndexActive();
  }
  vocab.applyTableOrder = applyTableOrder;

  function showSection(name, opts) {
    opts = opts || {};
    const fromScreen = leaveTableScreen();
    closeKanjiSheet();
    setNoteBack(null);
    if (vocab.clearSearchQuery) vocab.clearSearchQuery();
    applyTableOrder();
    document.body.dataset.activeSection = name;
    document.body.dataset.activePage = name;
    // The phone's large screen title names the section (hidden on desktop,
    // where the top nav does).
    const screenTitle = document.getElementById('screenTitle');
    const navLink = document.querySelector('#siteNav .site-nav-link[data-section="' + name + '"]');
    if (screenTitle && navLink) screenTitle.textContent = navLink.textContent;
    // The shared search field is named for the section it searches.
    const search = document.getElementById('tableSearch');
    if (search && navLink) search.setAttribute('aria-label', 'Search ' + navLink.textContent.trim().toLowerCase());
    showStandalonePage('vocab');
    // Reset the "jump to a table" dropdown to this section (closed).
    const tableIndex = document.getElementById('tableIndex');
    if (tableIndex) {
      tableIndex.classList.remove('search-hidden');
      closeTableIndexMenu();
      tableIndex.querySelectorAll('.tindex-panel').forEach(function (p) {
        p.classList.toggle('page-hidden', p.dataset.section !== name);
      });
    }
    // Restore this section's remembered layout; a section never touched falls
    // to the default -- every table collapsed, nothing presumed more
    // relevant than anything else.
    const layout = sectionLayout[name];
    document.body.classList.toggle('expand-all-mode', !!(layout && layout.expandAll));
    syncExpandAllBtn();
    document.querySelectorAll('#vocabulary .table-section').forEach(function (s) {
      const inSection = s.dataset.section === name;
      s.classList.toggle('page-hidden', !inSection);
      s.classList.remove('search-hidden');
      if (!inSection) return;
      if (layout && layout.touched) return; // keep whatever the user left
      collapseSection(s);
    });
    document.querySelectorAll('#vocabulary .cat-heading').forEach(function (h) {
      h.classList.remove('search-hidden');
      h.classList.toggle('page-hidden', h.dataset.section !== name);
    });
    applyCategoryFolds();
    markActiveNav(name);
    updatePoliteVisibility();
    if (vocab.syncTableIndexActive) vocab.syncTableIndexActive();
    setHash(name, opts.fromRoute);
    // Back from a table's screen lands on the list where I left it.
    // (Again a frame later: a Back from history scrolls to #vocabulary's
    // anchor after this runs.)
    if (fromScreen && name === 'vocabulary') {
      const y = overviewY;
      window.scrollTo(0, y);
      requestAnimationFrame(function () { window.scrollTo(0, y); });
    }
    else if (painted && (!opts.fromRoute || !/^#table-/.test(location.hash))) window.scrollTo({ top: 0 });
  }
  vocab.showSection = showSection;
  // Before the first paint the page is already at its top, and a scrollTo
  // there would force the whole first layout early, only to redo it.
  var painted = false; // var: read by showSection, which may run before this line
  requestAnimationFrame(function () { painted = true; });

  // Folded categories (Vocabulary's, Kanji's levels): a header's chevron hides its whole group
  // of tables, and the choice stays across visits (this device only, like
  // Show polite). The tables keep their own open/closed state underneath;
  // a search looks through folded groups too (CSS keys the fold off
  // body:not(.is-searching)).
  // Held in memory and saved best-effort, so folding still works where
  // storage is refused.
  const FOLD_KEY = 'raume-folded-categories';
  function readFolded() {
    const tc = window.RaumeStudy.tableCustom;
    try {
      const v = JSON.parse(localStorage.getItem(FOLD_KEY) || '[]');
      if (!Array.isArray(v)) return [];
      const names = tc && tc.categoryName ? v.map(tc.categoryName) : v;
      return names.filter(function (c, i) { return names.indexOf(c) === i; });
    } catch (e) { return []; }
  }
  let foldedList = readFolded();
  // Folded on another device (data-ops.js syncPrefs): fold to match.
  document.addEventListener('raume:prefs-applied', function () {
    const next = readFolded();
    if (next.join('\n') === foldedList.join('\n')) return;
    foldedList = next;
    applyCategoryFolds();
  });
  function applyCategoryFolds() {
    const folded = new Set(foldedList), headed = new Set();
    document.querySelectorAll('#vocabulary .cat-heading').forEach(function (h) {
      headed.add(h.dataset.category);
      const on = folded.has(h.dataset.category);
      h.classList.toggle('cat-folded', on);
      const b = h.querySelector('.cat-fold');
      if (b) b.setAttribute('aria-expanded', String(!on));
    });
    document.querySelectorAll('#vocabulary .table-section').forEach(function (s) {
      s.classList.toggle('cat-folded', headed.has(s.dataset.category) && folded.has(s.dataset.category));
    });
  }
  function setCategoryFolded(name, on) {
    foldedList = foldedList.filter(function (c) { return c !== name; });
    if (on) foldedList.push(name);
    try {
      if (foldedList.length) localStorage.setItem(FOLD_KEY, JSON.stringify(foldedList));
      else localStorage.removeItem(FOLD_KEY);
    } catch (e) {}
    applyCategoryFolds();
  }
  document.addEventListener('click', function (e) {
    const b = e.target.closest && e.target.closest('#vocabulary .cat-fold');
    if (!b) return;
    const h = b.closest('.cat-heading');
    setCategoryFolded(h.dataset.category, !h.classList.contains('cat-folded'));
    if (vocab.syncTableIndexActive) vocab.syncTableIndexActive();
  });

  // Jump straight to a table: switch section if needed, open it (collapsing
  // its category siblings), scroll it into view. A table in a folded
  // category unfolds that category -- the jump asked to see it.
  function goToTable(id, opts) {
    opts = opts || {};
    const section = document.querySelector('#vocabulary .table-section[data-table="' + id + '"]');
    if (!section) return;
    if (isScreenTable(section)) { openTableScreen(section, opts); return; }
    if (section.classList.contains('cat-folded')) setCategoryFolded(section.dataset.category, false);
    if (document.body.dataset.activeSection !== section.dataset.section) showSection(section.dataset.section, { fromRoute: true });
    expandSection(section);
    collapseSiblingSections(section);
    updatePoliteVisibility(); // opening the Verbs table from a route makes "Show polite" apply
    noteSectionLayout(section.dataset.section);
    section.scrollIntoView({ block: 'start' });
    // Mark this table current in the directory right away -- when it's already
    // on screen no scroll fires, so the scroll-spy alone wouldn't update.
    if (vocab.syncTableIndexActive) vocab.syncTableIndexActive(id);
    setHash('table-' + id, opts.fromRoute);
  }


  // A Vocabulary table is its own pushed screen (#table-N): only that table
  // shows, under its ‹ and ⋯, with a progress bar once anything
  // is studied, then the All / New / Tricky filter (each with its count) and
  // Study over its rows. The search bar and account button step out. The list
  // of tables stays a list -- nothing unfolds inside it. Kanji tables are
  // tile grids and still open in place. A jump from one table's screen to
  // another (Tables) replaces it, so Back always leads to the list.
  var screenSection = null, overviewY = 0, screenPushed = false; // var: showSection runs before these lines
  // Each table keeps the Filter I left on it until I change it: { "<table>":
  // { s: "new" | "tricky", l: ["1", "2"] } }, a part absent while it's All
  // (a synced preference). Held in memory too, for where storage is refused.
  var TABLE_FILTERS_KEY = 'raume-table-filters', tableFiltersMem = {};
  function readTableFilters() {
    try {
      const v = JSON.parse(localStorage.getItem(TABLE_FILTERS_KEY) || '{}');
      return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    } catch (e) { return tableFiltersMem; }
  }
  function saveTableFilter(section) {
    const all = readTableFilters(), one = {}, picked = pickedLessons(section);
    if (section.dataset.statePick !== 'all') one.s = section.dataset.statePick;
    if (picked.length) one.l = picked;
    if (one.s || one.l) all[section.dataset.table] = one;
    else delete all[section.dataset.table];
    tableFiltersMem = all;
    try {
      if (Object.keys(all).length) localStorage.setItem(TABLE_FILTERS_KEY, JSON.stringify(all));
      else localStorage.removeItem(TABLE_FILTERS_KEY);
    } catch (e) {}
    delete section.dataset.filterVisit;
  }
  // `lessons` given (a lesson's ring, or none for a word opened from the
  // Journal): this visit shows just those, and my saved filter waits.
  function setTableFilter(section, lessons) {
    const saved = (!lessons && readTableFilters()[section.dataset.table]) || {};
    section.dataset.statePick = saved.s === 'new' || saved.s === 'tricky' ? saved.s : 'all';
    section.dataset.lessons = (lessons || (Array.isArray(saved.l) ? saved.l : [])).join(' ');
    if (lessons) section.dataset.filterVisit = '1';
    else delete section.dataset.filterVisit;
  }
  // Changed on another device (data-ops.js syncPrefs): the open table follows.
  document.addEventListener('raume:prefs-applied', function () {
    if (!screenSection || screenSection.dataset.filterVisit) return;
    setTableFilter(screenSection);
    refreshTableScreen();
  });
  function isScreenTable(section) { return section.dataset.section === 'vocabulary'; }
  function openTableScreen(section, opts) {
    const already = !!screenSection;
    if (!already) overviewY = document.body.dataset.activePage === 'vocabulary' && document.body.dataset.activeSection === 'vocabulary' ? window.scrollY : 0;
    if (document.body.dataset.activeSection !== 'vocabulary' || document.body.dataset.activePage !== 'vocabulary') showSection('vocabulary', { fromRoute: true });
    if (screenSection && screenSection !== section) leaveTableScreen();
    screenSection = section;
    document.body.classList.add('table-screen');
    document.querySelectorAll('#vocabulary .table-section[data-section="vocabulary"]').forEach(function (s) {
      s.classList.toggle('page-hidden', s !== section);
    });
    section.classList.add('screen-open');
    setTableFilter(section, opts.lessons);
    expandSection(section);
    refreshTableScreen();
    updatePoliteVisibility();
    window.scrollTo(0, 0);
    // A typed or restored #table-N also scrolls to its anchor after this.
    if (opts.fromRoute) requestAnimationFrame(function () { if (screenSection === section) window.scrollTo(0, 0); });
    if (vocab.syncTableIndexActive) vocab.syncTableIndexActive(section.dataset.table);
    const h = 'table-' + section.dataset.table;
    if (opts.fromRoute) screenPushed = false;
    else if (already) { try { history.replaceState(null, '', '#' + h); } catch (e) {} }
    else screenPushed = setHash(h) || screenPushed;
  }
  // Back to the list: the table closes behind me (unless Expand all keeps
  // every table open) and the list comes back as it was.
  function leaveTableScreen() {
    const s = screenSection;
    if (!s) return false;
    screenSection = null;
    document.body.classList.remove('table-screen');
    s.classList.remove('screen-open', 'tsearch-none');
    ['stateFilter', 'statePick', 'lessons', 'filterVisit'].forEach(function (k) { delete s.dataset[k]; });
    coverSentences(s); // each visit starts covered
    s.querySelectorAll('tbody tr.lesson-out').forEach(function (tr) { tr.classList.remove('lesson-out'); });
    // The search is this visit's: the table comes back whole.
    const find = s.querySelector(':scope > .section-head .tscreen-search');
    if (find && find.querySelector('input').value) {
      find.querySelector('input').value = '';
      find.classList.remove('has-value');
      if (vocab.tableSearch) vocab.tableSearch(s, '');
    }
    const empty = document.getElementById('searchEmpty');
    if (empty && !document.body.classList.contains('is-searching')) empty.hidden = true;
    if (!document.body.classList.contains('expand-all-mode')) collapseSection(s);
    document.querySelectorAll('#vocabulary .table-section[data-section="vocabulary"]').forEach(function (x) {
      x.classList.remove('page-hidden');
    });
    return true;
  }
  vocab.openTableSection = function () { return screenSection; };
  // The tables were repainted round the open one (render.js
  // renderAllTables): the list behind it is set up as showSection would, and
  // `patch` brings its rows up to date with the first one on screen kept
  // where it was, as rows may have joined or left above it.
  vocab.keepTableScreen = function (patch) {
    const s = screenSection;
    const top = window.scrollY > 0 ? [...s.querySelectorAll('tbody tr')].find(function (tr) {
      const r = tr.getBoundingClientRect();
      return r.height && r.top >= s.querySelector('.section-head').getBoundingClientRect().bottom;
    }) : null;
    const was = top && top.getBoundingClientRect().top;
    patch();
    document.querySelectorAll('#vocabulary .cat-heading').forEach(function (h) {
      h.classList.toggle('page-hidden', h.dataset.section !== 'vocabulary');
    });
    applyTableOrder();
    applyCategoryFolds();
    refreshTableScreen();
    updatePoliteVisibility();
    if (top && top.isConnected) {
      const moved = top.getBoundingClientRect().top - was;
      if (moved) window.scrollBy(0, moved);
    }
  };
  // The address asks for a table that isn't on the page: my own, before its
  // words have arrived (signing in). It opens once they're here.
  vocab.awaitedTable = function () {
    const m = (location.hash || '').match(/^#table-(.+)$/), search = document.getElementById('tableSearch');
    return m && !screenSection && document.body.dataset.activePage === 'vocabulary' && !(search && search.value)
      && !document.getElementById('table-' + m[1]) ? m[1] : null;
  };
  vocab.openAwaitedTable = function (id) {
    if (document.getElementById('table-' + id)) goToTable(id, { fromRoute: true });
  };
  vocab.leaveTableScreen = function () {
    if (!leaveTableScreen()) return;
    screenPushed = false;
    try { history.replaceState(null, '', '#vocabulary'); } catch (e) {}
  };
  function screenBack() {
    if (noteOrigin) { leaveForNote(); return; }
    if (screenPushed) { screenPushed = false; history.back(); return; }
    showSection('vocabulary');
  }
  // A row's state, as its bar shows it: known, tricky, learning (reviewed
  // at least once) or new.
  function rowState(tr) {
    return tr.classList.contains('known-row') ? 'known' : tr.classList.contains('tricky-row') ? 'tricky'
      : tr.classList.contains('learning-row') ? 'learning' : 'new';
  }
  function screenRows(section) {
    return [...section.querySelectorAll('tbody tr[data-vocab-id]:not(.row-hidden):not(.level-out):not(.lesson-out)')];
  }
  // A class table whose words carry their lessons (custom-vocab.js, from an
  // import's lesson column) narrows to the lessons I tick, one or several,
  // as if those lessons were the whole table: the state counts, bar, search
  // and Study then describe just them. Lesson numbers come from the rows
  // themselves, so a lesson appears in the menu once a word has it.
  // The Sentences table narrows the same way by grammar point (each row's
  // `grammar`, named in data/grammar.js), so Study can
  // review just one point's sentences.
  function grammarPoints() { return (window.RaumeStudy.data && window.RaumeStudy.data.grammarPoints) || []; }
  function tableLessons(section) {
    const id = section.dataset.table, map = {};
    const t = ((window.RaumeStudy.data && window.RaumeStudy.data.vocabularyTables) || []).find(function (x) { return String(x.id) === id; });
    const grammar = !!t && t.tableClass === 'vocab-sentences';
    (t ? t.rows : []).forEach(function (r) {
      if (grammar) { if (r.grammar) map[r.id] = [r.grammar]; }
      else if (r.lessons && r.lessons.length) map[r.id] = r.lessons.map(String);
    });
    return { map: map, grammar: grammar };
  }
  function pickedLessons(section) {
    return (section.dataset.lessons || '').split(' ').filter(Boolean);
  }
  // Lessons in number order, grammar points in the order a class meets them.
  function lessonOrder(a, b) {
    const ids = grammarPoints().map(function (g) { return g.id; });
    return ids.indexOf(a) !== -1 || ids.indexOf(b) !== -1 ? ids.indexOf(a) - ids.indexOf(b) : Number(a) - Number(b);
  }
  // A grammar point's English name (data/grammar.js).
  function pointLabelHtml(id) {
    const g = grammarPoints().find(function (x) { return x.id === id; });
    return window.RaumeStudy.shared.escapeHtml(g ? g.name : id);
  }
  function lessonLabel(list, grammar) {
    if (grammar) {
      const g = list.length === 1 && grammarPoints().find(function (x) { return x.id === list[0]; });
      return g ? g.name : list.length + ' grammar points';
    }
    return (list.length === 1 ? 'Lesson ' : 'Lessons ') + list.join(', ');
  }
  // Marks the rows outside the ticked lessons and fills the menu's Lessons
  // group (hidden while no word has a lesson). Counts are each lesson's
  // whole share of the table.
  function applyLessonFilter(section) {
    const kind = tableLessons(section), map = kind.map;
    const rows = [...section.querySelectorAll('tbody tr[data-vocab-id]:not(.row-hidden):not(.level-out)')];
    const count = {};
    rows.forEach(function (tr) {
      (map[tr.dataset.vocabId] || []).forEach(function (n) { count[n] = (count[n] || 0) + 1; });
    });
    // A ticked lesson with no words here counts for nothing, but stays
    // ticked: its words may only be late (a sync, a level switched back on).
    const picked = pickedLessons(section).filter(function (k) { return count[k]; });
    rows.forEach(function (tr) {
      const ls = map[tr.dataset.vocabId] || [];
      tr.classList.toggle('lesson-out', !!picked.length && !ls.some(function (n) { return picked.indexOf(n) !== -1; }));
    });
    const list = section.querySelector('.tscreen-filter .section-menu-list');
    if (!list) return picked;
    const nums = Object.keys(count).sort(lessonOrder);
    // The same lessons as last time: ticks and counts change in place, so
    // the item just tapped stays in the menu (rebuilt, it would read as a
    // tap outside and close it).
    if (list.dataset.lessonSig === nums.join(' ') && nums.length) {
      list.querySelectorAll('[data-lesson]').forEach(function (b) {
        const k = b.dataset.lesson;
        b.setAttribute('aria-checked', String(k === 'all' ? !picked.length : picked.indexOf(k) !== -1));
        b.lastChild.textContent = String(k === 'all' ? rows.length : count[k]);
      });
      return picked;
    }
    list.dataset.lessonSig = nums.join(' ');
    list.querySelectorAll('.lesson-menu-head, [data-lesson]').forEach(function (el) { el.remove(); });
    if (!nums.length) return [];
    const check = list.querySelector('.menu-item-check');
    const item = function (key, label, n, on) {
      return '<button type="button" class="filter-menu-item" role="menuitemcheckbox" aria-checked="' + on + '" data-lesson="' + key + '">' +
        '<span class="menu-item-check">' + (check ? check.innerHTML : '') + '</span><span class="menu-item-tx">' + label + '</span><span class="filter-menu-n">' + n + '</span></button>';
    };
    list.insertAdjacentHTML('beforeend', '<p class="lesson-menu-head" role="presentation">' + (kind.grammar ? 'Grammar' : 'Lessons') + '</p>' +
      item('all', kind.grammar ? 'All grammar' : 'All lessons', rows.length, !picked.length) +
      nums.map(function (k) { return item(k, kind.grammar ? pointLabelHtml(k) : 'Lesson ' + k, count[k], picked.indexOf(k) !== -1); }).join(''));
    return picked;
  }
  // The words Study practises: the rows the filter and the search show.
  vocab.screenStudyIds = function (section) {
    const f = section.dataset.stateFilter || 'all';
    return screenRows(section).filter(function (tr) { return (f === 'all' || rowState(tr) === f) && !tr.classList.contains('tsearch-out'); })
      .map(function (tr) { return tr.dataset.vocabId; });
  };
  const SCREEN_BAR_PARTS = ['known', 'tricky', 'learning'];
  const SEARCH_GLYPH = '<svg class="search-icon" viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M12.2 12.2 16 16"/></svg>';
  function refreshTableScreen() {
    const section = screenSection;
    if (!section) return;
    // One toolbar row: ‹ · the name with its word count · search and
    // Filter · ⋯ · Study. The progress bar sits under it once anything is studied.
    let box = section.querySelector(':scope > .tscreen');
    const head = section.querySelector(':scope > .section-head');
    if (!box) {
      box = document.createElement('div');
      box.className = 'tscreen';
      box.innerHTML = '<div class="tscreen-bar" aria-hidden="true"><svg viewBox="0 0 100 6" preserveAspectRatio="none">' +
        SCREEN_BAR_PARTS.map(function (k) { return '<rect class="tsb-' + k + '" y="0" height="6" x="0" width="0"/>'; }).join('') + '</svg></div>';
      head.after(box);
      const sub = document.createElement('p');
      sub.className = 'tscreen-sub';
      head.querySelector(':scope > .section-title').after(sub);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fc-btn fc-btn-primary fc-btn-block tscreen-study';
      head.querySelector(':scope > .controls').appendChild(btn);
      // Search this table and Filter: the reference bar's field and white
      // capsule, in the toolbar row's free width (their own row under it on
      // a phone).
      const bar = document.createElement('div');
      bar.className = 'find-bar tscreen-find';
      const find = document.createElement('label');
      find.className = 'search-box tscreen-search';
      find.innerHTML = SEARCH_GLYPH + '<input type="search" placeholder="Search" aria-label="Search this table" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="search">' +
        '<button type="button" class="clear-search tscreen-search-clear" aria-label="Clear search">×</button>';
      bar.appendChild(find);
      const filter = head.querySelector(':scope > .controls > .tscreen-filter');
      if (filter) bar.appendChild(filter);
      head.querySelector(':scope > .controls').before(bar);
    }
    // The lessons I ticked stand in for the whole table; then the search
    // narrows the rows, while the filter, its counts and the bar still
    // describe those lessons.
    const lessons = applyLessonFilter(section);
    const findInput = head.querySelector('.tscreen-search input');
    const found = vocab.tableSearch ? vocab.tableSearch(section, findInput.value) : -1;
    findInput.parentNode.classList.toggle('has-value', found !== -1);
    const n = { total: 0, known: 0, tricky: 0, learning: 0, new: 0 };
    screenRows(section).forEach(function (tr) { n.total++; n[rowState(tr)]++; });
    // An empty bar says nothing "all new" doesn't: it waits for a first review.
    box.querySelector('.tscreen-bar').hidden = n.new === n.total;
    let x = 0;
    SCREEN_BAR_PARTS.forEach(function (k) {
      const w = n.total ? 100 * n[k] / n.total : 0;
      const r = box.querySelector('.tsb-' + k);
      r.setAttribute('x', x.toFixed(2)); r.setAttribute('width', w.toFixed(2));
      x += w;
    });
    // A filter with nothing in it can't be picked; while mine is empty (no
    // tricky word left, or the cards not read yet) the table shows All.
    let f = section.dataset.statePick || 'all';
    if (f !== 'all' && !n[f]) f = 'all';
    section.dataset.stateFilter = f;
    const names = { all: 'All', new: 'New', tricky: 'Tricky' };
    section.querySelectorAll('.tscreen-filter [data-sfilter]').forEach(function (b) {
      const k = b.dataset.sfilter;
      b.setAttribute('aria-checked', String(k === f));
      b.disabled = k !== 'all' && !n[k];
      b.lastChild.textContent = String(k === 'all' ? n.total : n[k]);
    });
    // Filter's dot shows while it narrows the list, and the line under the
    // title says what I'm looking at.
    const fdot = section.querySelector('.tscreen-filter .options-dot');
    if (fdot) fdot.hidden = f === 'all' && !lessons.length;
    let shown = f === 'all' ? n.total : n[f];
    if (found !== -1) shown = vocab.screenStudyIds(section).length;
    const words = shown + (shown === 1 ? ' word' : ' words');
    const lead = lessons.length ? lessonLabel(lessons, tableLessons(section).grammar) + ' · ' : '';
    head.querySelector('.tscreen-sub').textContent = lead + (found !== -1 ? (f === 'all' ? '' : names[f] + ' · ') + shown + ' found'
      : f === 'all' ? words + (n.new === n.total ? ' · all new' : '') : names[f] + ' · ' + words);
    // Nothing found: the reference search's empty state, where the rows were.
    const empty = document.getElementById('searchEmpty');
    section.classList.toggle('tsearch-none', found !== -1 && !shown);
    if (empty) {
      empty.hidden = !(found !== -1 && !shown);
      if (!empty.hidden) document.getElementById('searchEmptyTitle').textContent = 'No Results for “' + findInput.value.trim() + '”';
    }
    const study = head.querySelector('.tscreen-study');
    study.textContent = 'Study';
    study.disabled = !shown;
  }
  vocab.refreshTableScreen = refreshTableScreen;
  // Typing narrows as I go (at most once a frame); Escape or × clears.
  let findQueued = false;
  document.addEventListener('input', function (e) {
    if (!screenSection || !e.target.closest || !e.target.closest('.tscreen-search')) return;
    if (findQueued) return;
    findQueued = true;
    const run = function () { if (!findQueued) return; findQueued = false; refreshTableScreen(); };
    requestAnimationFrame(run);
    setTimeout(run, 100); // a hidden tab pauses frames
  });
  function clearTableFind(focus) {
    const field = screenSection && screenSection.querySelector('.tscreen-search input');
    if (!field) return;
    field.value = '';
    refreshTableScreen();
    if (focus) field.focus(); else field.blur();
  }
  document.addEventListener('keydown', function (e) {
    if (e.target.closest && e.target.closest('.tscreen-search') && (e.key === 'Escape' || e.key === 'Enter')) {
      if (e.key === 'Escape') clearTableFind(false); else e.target.blur();
    }
  });
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('.tscreen-search-clear')) { e.preventDefault(); clearTableFind(true); }
  });
  document.addEventListener('click', function (e) {
    const t = e.target.closest && e.target.closest('.tscreen-back, .tscreen-filter [data-sfilter]');
    if (!t || !screenSection) return;
    if (t.classList.contains('tscreen-back')) { screenBack(); return; }
    if (t.disabled) return;
    closeSectionMenus();
    screenSection.dataset.statePick = t.dataset.sfilter;
    saveTableFilter(screenSection);
    refreshTableScreen();
  });
  // A lesson ticks on or off and the menu stays open for the next one, as
  // a multi-select menu does; All lessons clears them.
  document.addEventListener('click', function (e) {
    const t = e.target.closest && e.target.closest('.tscreen-filter [data-lesson]');
    if (!t || !screenSection) return;
    const k = t.dataset.lesson;
    let picked = pickedLessons(screenSection);
    if (k === 'all') picked = [];
    else if (picked.indexOf(k) !== -1) picked = picked.filter(function (n) { return n !== k; });
    else picked.push(k);
    screenSection.dataset.lessons = picked.sort(lessonOrder).join(' ');
    saveTableFilter(screenSection);
    refreshTableScreen();
  });

  // The reference (#vocabPage) plus four standalone pages that sit alongside
  // the nav sections -- Notes and Flashcards (nav tabs), and the masthead's
  // Customise and Help utility screens. Exactly one is visible; `which` is 'vocab' |
  // 'flashcards' | 'notes' | 'customize' | 'help'.
  // The kanji detail sheet (#kanjiSheet): tap -- or Enter on -- a tile in a
  // Kanji table to open it; a centred card on a wide screen, a bottom sheet
  // on a phone. Built fresh from the data each time (render.js
  // kanjiSheetHtml); the ✕, the scrim, Escape or leaving the page close it.
  let kanjiOpener = null;
  let wordEditId = null; // the word open in the edit sheet (Edit a word, below)
  // ‹ / › under the sheet's title -- or a sideways swipe, or ← / → -- step
  // through the tiles of the table it came from, in the order they show
  // (the table's own sort and filter). It stops at either end, as Photos
  // does, rather than wrapping round.
  function kanjiSiblings(tile) {
    const body = tile.closest('tbody');
    if (!body) return [tile];
    return [...body.querySelectorAll('tr.kanji-tile')]
      .filter(r => r === tile || (!r.matches('.search-hidden, .row-hidden') && getComputedStyle(r).display !== 'none'));
  }
  function kanjiPagerHtml(tile) {
    const list = kanjiSiblings(tile), i = list.indexOf(tile);
    if (list.length < 2) return '';
    const chev = window.RaumeStudy.shared.chevron;
    return '<div class="ks-pager">' +
      '<button type="button" class="ks-step" data-step="-1" aria-label="Previous kanji"' + (i <= 0 ? ' disabled' : '') + '>' + chev('left') + '</button>' +
      '<span class="ks-pos">' + (i + 1) + ' of ' + list.length + '</span>' +
      '<button type="button" class="ks-step" data-step="1" aria-label="Next kanji"' + (i >= list.length - 1 ? ' disabled' : '') + '>' + chev('right') + '</button></div>';
  }
  function stepKanji(dir) {
    const sheet = document.getElementById('kanjiSheet');
    if (!sheet || sheet.hidden || !kanjiOpener || !sheet.querySelector('.ks-pager')) return false;
    const list = kanjiSiblings(kanjiOpener), next = list[list.indexOf(kanjiOpener) + dir];
    if (!next) return false;
    closeKanjiPop();
    openKanjiSheet(next, dir);
    return true;
  }
  function openKanjiSheet(tile, dir) {
    const sheet = document.getElementById('kanjiSheet'), scrim = document.getElementById('kanjiScrim');
    const html = sheet && vocab.kanjiSheetHtml(tile.dataset.vocabId);
    if (!html) return;
    sheet.innerHTML = html.replace('<div class="ks-top">', kanjiPagerHtml(tile) + '<div class="ks-top">');
    // A step slides the new kanji in from the side it came from.
    sheet.classList.remove('ks-from-next', 'ks-from-prev');
    if (dir) { void sheet.offsetWidth; sheet.classList.add(dir > 0 ? 'ks-from-next' : 'ks-from-prev'); }
    sheet.hidden = false;
    if (scrim) scrim.hidden = false;
    // Only once it shows: a hidden sheet has no scroll box, so a reset
    // before this didn't take and it reopened where I last left it.
    sheet.scrollTop = 0;
    kanjiOpener = tile;
    const keep = dir && sheet.querySelector('.ks-step[data-step="' + dir + '"]:not([disabled])');
    (keep || sheet.querySelector('.ks-close')).focus({ preventScroll: true });
  }
  function closeKanjiSheet() {
    const sheet = document.getElementById('kanjiSheet'), scrim = document.getElementById('kanjiScrim');
    if (!sheet || sheet.hidden) return;
    sheet.hidden = true;
    if (scrim) scrim.hidden = true;
    sheet.innerHTML = '';
    sheet.classList.remove('word-edit-sheet');
    wordEditId = null;
    if (window.RaumeStudy.kanjiWrite) window.RaumeStudy.kanjiWrite.close();
    closeKanjiPop();
    if (kanjiOpener && kanjiOpener.isConnected && !kanjiOpener.closest('[hidden]')) kanjiOpener.focus({ preventScroll: true });
    kanjiOpener = null;
  }
  vocab.closeKanjiSheet = closeKanjiSheet;
  // A Known change -- here or synced from another device -- repaints the
  // tiles and the open sheet's button in place.
  // Known words: the flashcards' one rule (scheduling.js masteredVocab --
  // Meaning and Say held, each with a proven recall, or the row marked Known
  // by hand). Flashcards loads
  // later, so it's read at repaint time only. MATURE_DAYS is a kana card's
  // own line (cardState below), the same three weeks.
  const MATURE_DAYS = 21;
  // Tricky words: ones that aren't sticking -- the word's meaning or saying
  // card (Japanese -> English, English -> romaji) forgotten twice after I'd
  // learned it (FSRS lapses), or rated Again / Hard so often it sits near the
  // top of FSRS's difficulty scale (8 of 10, after a few reviews, so one bad
  // first day doesn't count). Other card types, retired ones too, never make
  // a word tricky. Amber, unless Known. A word is one of Known, Tricky,
  // Learning (any card reviewed) or New, in that order.
  const TRICKY_LAPSES = 2, TRICKY_DIFFICULTY = 8, TRICKY_MIN_REPS = 3;
  // One card's state by the same rules, for cards that aren't words (the
  // Kana tab's bar): known once held -- three weeks' stability and a proven
  // recall (`proven`, scheduling noteRecall), as a word's skill -- tricky by
  // lapses or difficulty, learning once reviewed, otherwise new.
  vocab.cardState = function (c, proven) {
    if (!c || !((c.reps || 0) > 0 || c.state)) return 'new';
    if (c.state === 2 && c.stability >= MATURE_DAYS && proven) return 'known';
    if ((c.lapses || 0) >= TRICKY_LAPSES || ((c.reps || 0) >= TRICKY_MIN_REPS && c.difficulty >= TRICKY_DIFFICULTY)) return 'tricky';
    return 'learning';
  };
  function activeFlashcards() {
    const fc = window.RaumeStudy.flashcards;
    try { return fc && fc.store && fc.store.hasActiveSession && fc.store.hasActiveSession() ? fc.store.getCache().cards : null; } catch (e) { return null; }
  }
  function trickyVocab(cards) {
    const out = {};
    if (!cards) return out;
    Object.keys(cards).forEach(function (k) {
      const c = cards[k];
      if (!c || !c.active || (c.direction !== 'jp-en' && c.direction !== 'en-ro')) return;
      if ((c.lapses || 0) >= TRICKY_LAPSES || ((c.reps || 0) >= TRICKY_MIN_REPS && c.difficulty >= TRICKY_DIFFICULTY)) out[c.vocabId] = true;
    });
    return out;
  }
  // The flashcards' one mastered rule (scheduling.js masteredVocab), so a
  // row, a table's ring and the Dashboard never disagree.
  function masteredVocab(cards) {
    const sched = window.RaumeStudy.flashcards && window.RaumeStudy.flashcards.scheduling;
    return sched ? sched.masteredVocab(cards) : {};   // with no cards, the marks by hand alone
  }
  // A row's own mark counts there (scheduling handKnown); a kanji's mark
  // never makes a word written with it Known.
  function wordKnown(id, mastered) {
    return !!(mastered || masteredVocab(activeFlashcards()))[id];
  }
  // For counting many words at once (Dashboard › JLPT levels): the cards
  // are read once, not once per word.
  vocab.knownWordTest = function () {
    const mastered = masteredVocab(activeFlashcards());
    return function (id) { return wordKnown(id, mastered); };
  };
  // Only built rows have a wash to set; a table built later gets its own
  // as it's built (the onRowsBuilt hook below).
  function refreshKnownRows(root) {
    const cards = activeFlashcards();
    const mastered = masteredVocab(cards), tricky = trickyVocab(cards), studied = studiedVocab(cards);
    const whole = !(root && root.querySelectorAll);
    if (whole) refreshTableRings(cards, mastered, tricky, studied);
    const scope = whole ? document.getElementById('vocabulary') : root;
    if (!scope) return;
    scope.querySelectorAll('tbody tr[data-vocab-id]:not(.kanji-tile)').forEach(function (tr) {
      const known = wordKnown(tr.dataset.vocabId, mastered);
      const isTricky = !known && !!tricky[tr.dataset.vocabId];
      tr.classList.toggle('known-row', known);
      tr.classList.toggle('tricky-row', isTricky);
      tr.classList.toggle('learning-row', !known && !isTricky && !!studied[tr.dataset.vocabId]);
      // The bar is the only mark on screen, so say it to VoiceOver.
      const jp = tr.querySelector('td.jp');
      if (jp) {
        if (known || isTricky) jp.setAttribute('aria-description', known ? 'Known' : 'Tricky');
        else jp.removeAttribute('aria-description');
      }
    });
    if (screenSection && (whole || root === screenSection)) refreshTableScreen();
  }
  // The Vocabulary rows' mastery rings: per table, its words known, tricky,
  // learning (a card reviewed at least once) and not studied yet -- the
  // same tests as the washes, from the cards already read above, so a
  // review costs one pass over the dataset's rows (no DOM read), and only
  // the rings whose counts moved are repainted. Built rows aren't needed:
  // a closed table counts too.
  function studiedVocab(cards) {
    const out = {};
    if (!cards) return out;
    Object.keys(cards).forEach(function (k) {
      const c = cards[k];
      if (c && c.active && ((c.reps || 0) > 0 || c.state)) out[c.vocabId] = true;
    });
    return out;
  }
  function stateIn(id, mastered, tricky, studied) {
    return wordKnown(id, mastered) ? 'known' : tricky[id] ? 'tricky' : studied[id] ? 'learning' : 'new';
  }
  // The same test for the Dashboard's rings: the cards are read once, then
  // any number of words asked.
  vocab.wordStateTest = function () {
    const cards = activeFlashcards();
    const mastered = masteredVocab(cards), tricky = trickyVocab(cards), studied = studiedVocab(cards);
    return function (id) { return stateIn(id, mastered, tricky, studied); };
  };
  function refreshTableRings(cards, mastered, tricky, studied) {
    const root = document.getElementById('vocabulary');
    if (!root || !vocab.setTableRing) return;
    const progress = {}, isHidden = hiddenWordTest();
    (window.RaumeStudy.data.vocabularyTables || []).forEach(function (t) {
      if (vocab.sectionOf && vocab.sectionOf(t.category) !== 'vocabulary') return;
      const p = { total: 0, known: 0, tricky: 0, learning: 0 };
      (t.rows || []).forEach(function (r) {
        if (!r || !r.id || isHidden(r.id)) return;   // as the table's own screen counts
        p.total++;
        const st = stateIn(r.id, mastered, tricky, studied);
        if (st !== 'new') p[st]++;
      });
      // A table with nothing studied or marked yet gets no ring, rather
      // than an empty one saying "0 of 18 known" about words never added.
      if (p.known || p.tricky || p.learning) progress[String(t.id)] = p;
    });
    vocab.tableProgress = progress;
    root.querySelectorAll('.table-section[data-section="vocabulary"]').forEach(function (sec) {
      const p = vocab.tableProgress[sec.dataset.table];
      vocab.setTableRing(sec, p && p.total ? p : null);
    });
  }
  vocab.refreshKnownRows = function (root) { refreshKnownRows(root); };
  if (vocab.onRowsBuilt) vocab.onRowsBuilt(function (section) { refreshKnownRows(section); });
  document.addEventListener('DOMContentLoaded', function () {
    refreshKnownRows();
    const fc = window.RaumeStudy.flashcards;
    if (fc && fc.store && fc.store.onSave) fc.store.onSave(refreshKnownRows); // a review can make a word mature
  });

  if (window.RaumeStudy.knownKanji) {
    window.RaumeStudy.knownKanji.onChange(function () {
      refreshKnownRows();
      const kk = window.RaumeStudy.knownKanji;
      document.querySelectorAll('tr.kanji-tile[data-vocab-id]').forEach(function (tile) {
        tile.classList.toggle('kanji-known', kk.isKnown(tile.dataset.vocabId));
      });
      document.querySelectorAll('#kanjiSheet .ks-known').forEach(function (btn) {
        btn.setAttribute('aria-pressed', String(kk.isKnown(btn.dataset.vocabId)));
      });
    });
  }
  // The ⓘ popover: the tables' grammar-popover look (.role-pop), placed
  // above the button (below if there's no room), its arrow on the ⓘ.
  let kanjiPop = null, kanjiPopOwner = null;
  function openKanjiPop(btn) {
    closeKanjiPop();
    const html = kanjiOpener && vocab.kanjiHelpHtml(kanjiOpener.dataset.vocabId, btn.dataset.help);
    if (!html) return;
    kanjiPop = document.createElement('div');
    kanjiPop.className = 'role-pop kanji-help-pop';
    kanjiPop.setAttribute('role', 'note');
    kanjiPop.innerHTML = html;
    document.body.appendChild(kanjiPop);
    const r = btn.getBoundingClientRect();
    const w = kanjiPop.offsetWidth, h = kanjiPop.offsetHeight;
    const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8));
    const above = r.top - h - 10 >= 8;
    kanjiPop.style.left = left + 'px';
    kanjiPop.style.top = (above ? r.top - h - 10 : r.bottom + 10) + 'px';
    kanjiPop.style.setProperty('--arrow-x', (r.left + r.width / 2 - left) + 'px');
    kanjiPop.classList.toggle('role-pop-below', !above);
    btn.setAttribute('aria-expanded', 'true');
    kanjiPopOwner = btn;
  }
  function closeKanjiPop() {
    if (!kanjiPop) return false;
    kanjiPop.remove();
    kanjiPop = null;
    if (kanjiPopOwner) kanjiPopOwner.setAttribute('aria-expanded', 'false');
    kanjiPopOwner = null;
    return true;
  }
  document.addEventListener('scroll', closeKanjiPop, { passive: true, capture: true });
  window.addEventListener('resize', closeKanjiPop);
  document.addEventListener('click', function (event) {
    const t = event.target;
    if (!t || !t.closest) return;
    if (t.closest('.ks-close, #kanjiScrim')) { closeKanjiSheet(); return; }
    const step = t.closest('#kanjiSheet .ks-step');
    if (step) { stepKanji(Number(step.dataset.step)); return; }
    // A card header's ⓘ opens its explainer in a popover (again: closes it); any
    // other tap closes an open one.
    // Replay: a fresh copy of the drawing restarts its CSS animation.
    // Write it: the sheet turns into the writing pad (js/vocab/kanji-write.js);
    // its Back puts this kanji's sheet back.
    const write = t.closest('#kanjiSheet .ks-write');
    if (write && window.RaumeStudy.kanjiWrite && kanjiOpener) {
      closeKanjiPop();
      const sheet = document.getElementById('kanjiSheet');
      window.RaumeStudy.kanjiWrite.open(sheet, kanjiOpener.dataset.vocabId, function (id) {
        // Write it's Next kanji may have moved on: the sheet (and ‹ / ›)
        // follow it to that tile.
        const body = kanjiOpener.closest('tbody');
        const tile = body && [...body.querySelectorAll('tr.kanji-tile')].find(r => r.dataset.vocabId === id);
        if (tile) kanjiOpener = tile;
        sheet.innerHTML = vocab.kanjiSheetHtml(id).replace('<div class="ks-top">', (tile ? kanjiPagerHtml(tile) : '') + '<div class="ks-top">');
        const w = sheet.querySelector('.ks-write');
        if (w) w.focus({ preventScroll: true });
      });
      return;
    }
    const replay = t.closest('#kanjiSheet .ks-replay');
    if (replay) {
      const svg = replay.closest('.ks-so').querySelector('.so-svg');
      if (svg) svg.replaceWith(svg.cloneNode(true));
      return;
    }
    // Known: the tile turns green (and back); the store tells every tile.
    const knownBtn = t.closest('#kanjiSheet .ks-known');
    if (knownBtn && window.RaumeStudy.knownKanji) {
      window.RaumeStudy.knownKanji.setKnown(knownBtn.dataset.vocabId, knownBtn.getAttribute('aria-pressed') !== 'true');
      return;
    }
    // A reading row plays its reading -- the whole row is the touch target,
    // its speaker button the visible sign that it plays (and the keyboard's
    // way in). Only while that button shows, i.e. a voice is ready.
    const reading = t.closest('#kanjiSheet .ks-reading');
    if (reading && !t.closest('button')) {
      const speak = reading.querySelector('.jp-speak-btn');
      if (speak && getComputedStyle(speak).display !== 'none') speak.click();
      return;
    }
    // A kanji sharing the part opens its own tile's sheet, ‹ / › then
    // stepping through that tile's table.
    const rel = t.closest('#kanjiSheet .ks-rel-tile');
    if (rel) {
      const sec = document.querySelector('#vocabulary .table-section[data-table="' + rel.dataset.relTable + '"]');
      if (sec) vocab.ensureRows(sec);
      const relTile = sec && sec.querySelector('tr.kanji-tile[data-vocab-id="' + rel.dataset.relId + '"]');
      if (relTile) { closeKanjiPop(); openKanjiSheet(relTile); }
      return;
    }
    const info = t.closest('#kanjiSheet .ks-info');
    if (info) { if (kanjiPopOwner === info) closeKanjiPop(); else openKanjiPop(info); return; }
    if (kanjiPop && !t.closest('.kanji-help-pop')) closeKanjiPop();
    if (t.closest('button, a, #kanjiSheet')) return;
    // A tile opens its sheet -- romaji, meaning and the rest live there.
    // In a search result a kanji is an ordinary row: a tap on the character
    // shows its romaji, like any word, and the rest of the row opens the
    // sheet. (Cover answers: a tap checks the tile instead -- the handler for
    // that mode, below -- the sheet would give it away.)
    const tile = t.closest('#vocabulary .vocab-kanji tr.kanji-tile');
    const revealTap = document.body.classList.contains('is-searching') && t.closest('.jpword');
    if (tile && !revealTap && !document.body.classList.contains('selftest-mode')) openKanjiSheet(tile);
  });
  document.addEventListener('keydown', function (event) {
    const sheet = document.getElementById('kanjiSheet');
    if (event.key === 'Escape' && sheet && !sheet.hidden) { if (!closeKanjiPop()) closeKanjiSheet(); return; }
    const t = event.target;
    if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && sheet && !sheet.hidden && !(t && t.closest && t.closest('input, textarea, [contenteditable="true"]'))) {
      if (stepKanji(event.key === 'ArrowRight' ? 1 : -1)) event.preventDefault();
      return;
    }
    if ((event.key === 'Enter' || event.key === ' ') && t && t.matches && t.matches('#vocabulary .vocab-kanji tr.kanji-tile')) {
      event.preventDefault();
      openKanjiSheet(t);
    }
  });

  // A sideways swipe on the sheet steps like ‹ / ›; mostly-vertical moves
  // stay the sheet's own scroll, and the Write it pad keeps its strokes.
  (function () {
    let x0 = null, y0 = 0;
    document.addEventListener('touchstart', function (e) {
      const sheet = e.target.closest && e.target.closest('#kanjiSheet');
      x0 = sheet && e.touches.length === 1 && sheet.querySelector('.ks-pager') ? e.touches[0].clientX : null;
      y0 = x0 === null ? 0 : e.touches[0].clientY;
    }, { passive: true });
    document.addEventListener('touchend', function (e) {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) stepKanji(dx < 0 ? 1 : -1);
    }, { passive: true });
  })();

  /* A word's context menu, as iOS shows one: hold a reference row (or
     right-click it) and the word lifts into a small preview with its
     actions under it -- Play, Copy, Mark as known, Edit, Hide row. Play is
     the row's own speaker; Copy puts the Japanese on the clipboard. The preview shows only
     what the row shows -- a hidden column, or Cover answers' blank, stays
     hidden. A hold that moves (a scroll) never opens it; the hold's own
     tap is swallowed so it doesn't also reveal the romaji. Kanji tiles keep
     their own sheet. A mouse gets a computer's menu instead: the actions
     alone, at the pointer, the page left as it is and the row marked. */
  const ROW_MENU_HOLD_MS = 450;
  let rowMenu = null, rowMenuSheet = null;
  function closeRowMenu() {
    if (!rowMenu) return;
    const { el, opener, tr } = rowMenu;
    rowMenu = null;
    el.remove();
    tr.classList.remove('row-menu-from');
    document.removeEventListener('keydown', rowMenuKey, true);
    if (opener && opener.isConnected && opener.focus) opener.focus({ preventScroll: true });
  }
  function rowMenuKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); closeRowMenu(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [...rowMenu.el.querySelectorAll('.row-menu-item')];
    const i = items.indexOf(document.activeElement);
    const next = items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length];
    if (next) { e.preventDefault(); next.focus(); }
  }
  function rowMenuRow(t) {
    const tr = t && t.closest && t.closest('#vocabulary tbody tr[data-vocab-id]');
    return tr && !tr.classList.contains('kanji-tile') && !tr.closest('.vocab-kanji') ? tr : null;
  }
  // Hide row (the hold menu's): the word leaves the table and my
  // flashcards (table-custom.js hidden words) until Show all, with an Undo.
  // Remembered, and synced, so it stays hidden.
  function hideRow(row) {
    const tc = window.RaumeStudy.tableCustom, id = row.dataset.vocabId;
    if (tc) tc.setWordsHidden([id], true);
    window.RaumeStudy.shared.undoToast({
      message: 'Row hidden',
      onUndo: function () { if (tc) tc.setWordsHidden([id], false); }
    });
  }
  // Every built table follows the hidden words: on build, and whenever the
  // list changes (here, Show all, Undo, another device). Then whatever counts
  // the flashcards redraws.
  // A word hidden in one table is hidden in every table it's in (one
  // wordKey, as Practice counts it), so its other copy never shows a row
  // that Study would then skip.
  function hiddenWordTest() {
    const tc = window.RaumeStudy.tableCustom, fc = window.RaumeStudy.flashcards;
    if (!tc) return function () { return false; };
    if (!tc.hiddenWordIds().length) return function () { return false; };
    const index = fc && fc.vocabIndex && fc.vocabIndex.getVocabIndex ? fc.vocabIndex.getVocabIndex() : null;
    if (!index || !fc.scheduling) return function (id) { return tc.isWordHidden(id); };
    const keys = fc.scheduling.hiddenWordKeys(index);
    return function (id) { const e = index[id]; return !!keys[e ? e.wordKey : id]; };
  }
  vocab.hiddenWordTest = hiddenWordTest; // the Dashboard's rings and JLPT levels leave them out too
  function markHiddenRows(section, test) {
    const tc = window.RaumeStudy.tableCustom;
    if (!tc) return;
    const isHidden = test || hiddenWordTest();
    let any = false;
    section.querySelectorAll('tbody tr[data-vocab-id]').forEach(function (tr) {
      const on = isHidden(tr.dataset.vocabId);
      if (tr.classList.contains('row-hidden') !== on) { tr.classList.toggle('row-hidden', on); any = true; }
    });
    if (any || section.querySelector('tbody tr.row-hidden')) updateHiddenStatus(section);
    return any;
  }
  if (vocab.onRowsBuilt) vocab.onRowsBuilt(function (section) { markHiddenRows(section); });
  if (window.RaumeStudy.tableCustom) window.RaumeStudy.tableCustom.onWordsChange(function () {
    const test = hiddenWordTest();
    document.querySelectorAll('#vocabulary .table-section').forEach(function (sec) {
      if (markHiddenRows(sec, test) && sec === screenSection && vocab.refreshTableScreen) vocab.refreshTableScreen();
    });
    const cards = activeFlashcards();
    refreshTableRings(cards, masteredVocab(cards), trickyVocab(cards), studiedVocab(cards));
    const fc = window.RaumeStudy.flashcards;
    if (fc && fc.dashboard && fc.dashboard.invalidateInsights) fc.dashboard.invalidateInsights();
    if (fc && fc.render && document.body.dataset.activePage === 'flashcards') fc.render();
  });
  function openRowMenu(tr, at) {
    closeRowMenu();
    const esc = window.RaumeStudy.shared.escapeHtml;
    const body = document.body.classList;
    const speak = tr.querySelector('.jp-speak-btn');
    const jpCell = tr.querySelector('td.jp');
    const jpWord = jpCell && jpCell.querySelector('.jpword');
    const romaji = jpWord && jpWord.dataset.romaji;
    const enCell = tr.querySelector('td:nth-child(2) .meaning-text');
    const showJp = !body.contains('hide-japanese');
    const showEn = !body.contains('hide-english') && !(body.contains('selftest-mode') && !tr.classList.contains('revealed')) && !sentenceCovered(tr);
    const jpHtml = jpWord ? jpWord.cloneNode(true) : null;
    if (jpHtml) jpHtml.querySelectorAll('mark').forEach(m => m.replaceWith(document.createTextNode(m.textContent)));
    // The meaning with its note, the note grey as in the row.
    const enHtml = enCell ? enCell.cloneNode(true) : null;
    if (enHtml) enHtml.querySelectorAll('mark').forEach(m => m.replaceWith(document.createTextNode(m.textContent)));
    const items = [];
    if (speak && body.contains('ja-voice-ready')) items.push(['play', 'Play', '<path d="M2 7v4h3l4 3V4L5 7H2Z"/><path d="M12 6.3a3 3 0 0 1 0 5.4"/><path d="M14.2 4.3a6 6 0 0 1 0 9.4"/>']);
    if (jpWord) items.push(['copy', 'Copy', '<rect x="6" y="6" width="9" height="9" rx="2"/><path d="M12 6V4.5A1.5 1.5 0 0 0 10.5 3h-6A1.5 1.5 0 0 0 3 4.5v6A1.5 1.5 0 0 0 4.5 12H6"/>']);
    // The mark by hand, apart from what reviews earned: taking it off hands
    // the word back to its reviews.
    const kk = window.RaumeStudy.knownKanji, known = !!(kk && kk.isKnown(tr.dataset.vocabId));
    items.push(['known', known ? 'Remove Known mark' : 'Mark as known', known ? '<path d="M4 9.5l3.2 3L14 5.5"/><path d="M3 15 15 3"/>' : '<path d="M4 9.5l3.2 3L14 5.5"/>']);
    if (editableRow(tr)) items.push(['edit', 'Edit', '<path d="M11.5 3.5l3 3L6 15H3v-3l8.5-8.5Z"/><path d="M10 5l3 3"/>']);
    items.push(['hide', 'Hide row', '<path d="M2 9c1.8-3.2 4.5-4.8 7-4.8s5.2 1.6 7 4.8c-1.8 3.2-4.5 4.8-7 4.8S3.8 12.2 2 9Z"/><circle cx="9" cy="9" r="2"/><path d="M3.5 3.5l11 11"/>']);
    const el = document.createElement('div');
    el.className = at ? 'row-menu row-menu-at' : 'row-menu';
    el.innerHTML = '<div class="row-menu-scrim"></div>' +
      '<div class="row-menu-stack" role="dialog" aria-modal="true" aria-label="Word actions">' +
        (at ? '' : '<div class="row-menu-preview">' +
          (showJp && jpHtml ? '<div class="row-menu-jp" lang="ja"></div>' : '') +
          (romaji ? '<div class="row-menu-ro">' + esc(romaji) + '</div>' : '') +
          (showEn && enHtml ? '<div class="row-menu-en">' + enHtml.innerHTML.trim() + '</div>' : '') +
        '</div>') +
        '<div class="row-menu-list" role="menu">' + items.map(it =>
          '<button type="button" class="row-menu-item" role="menuitem" data-act="' + it[0] + '">' + esc(it[1]) +
          '<svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + it[2] + '</svg></button>'
        ).join('') + '</div>' +
      '</div>';
    const jpSlot = el.querySelector('.row-menu-jp');
    if (jpSlot) { jpHtml.classList.remove('jp-romaji-on'); jpHtml.querySelectorAll('.jp-romaji-line').forEach(n => n.remove()); jpSlot.appendChild(jpHtml); }
    document.body.appendChild(el);
    // Lift the stack next to the row it came from (a mouse: at the pointer),
    // kept on screen.
    const stack = el.querySelector('.row-menu-stack');
    const r = tr.getBoundingClientRect(), h = stack.offsetHeight, vh = window.innerHeight;
    const top = Math.max(16, Math.min(at ? at.y : r.top, vh - h - 16));
    const left = at ? Math.max(16, Math.min(at.x, document.documentElement.clientWidth - stack.offsetWidth - 16)) : null;
    // Placed through a constructed sheet, not a style attribute (the CSP).
    if (!rowMenuSheet && 'adoptedStyleSheets' in document) {
      try { rowMenuSheet = new CSSStyleSheet(); document.adoptedStyleSheets = document.adoptedStyleSheets.concat([rowMenuSheet]); } catch (e) { rowMenuSheet = false; }
    }
    if (rowMenuSheet) { rowMenuSheet.replaceSync('.row-menu-stack.row-menu-placed { top: ' + Math.round(top) + 'px;' + (at ? ' left: ' + Math.round(left) + 'px;' : '') + ' }'); stack.classList.add('row-menu-placed'); }
    if (at) tr.classList.add('row-menu-from');
    rowMenu = { el, tr, at, opener: document.activeElement !== document.body ? document.activeElement : null };
    el.querySelector('.row-menu-scrim').addEventListener('click', closeRowMenu);
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.querySelector('.row-menu-list').addEventListener('click', function (e) {
      const item = e.target.closest('.row-menu-item');
      if (!item) return;
      const act = item.dataset.act;
      closeRowMenu();
      if (act === 'play') speak.click();
      else if (act === 'hide') hideRow(tr);
      else if (act === 'edit') openWordEdit(tr);
      else if (act === 'known' && window.RaumeStudy.knownKanji) window.RaumeStudy.knownKanji.setKnown(tr.dataset.vocabId, !window.RaumeStudy.knownKanji.isKnown(tr.dataset.vocabId));
      else if (act === 'copy') {
        const c = jpWord.cloneNode(true);
        c.querySelectorAll('rt, rp, .jp-romaji-line, .visually-hidden').forEach(n => n.remove());
        const text = c.textContent.replace(/\s+/g, '');
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).catch(function () {});
      }
    });
    document.addEventListener('keydown', rowMenuKey, true);
    const first = el.querySelector('.row-menu-item');
    if (first) first.focus({ preventScroll: true });
  }
  (function () {
    let hold = null, swallowClick = false, pointer = '';
    function cancelHold() { if (hold) { clearTimeout(hold.timer); hold = null; } }
    document.addEventListener('pointerdown', function (e) {
      cancelHold();
      pointer = e.pointerType;
      if (e.pointerType === 'mouse' || e.button) return;
      const tr = rowMenuRow(e.target);
      // A calendar day or a counter's tile is a button standing for its
      // row, so a hold on it opens the row's menu like a hold on a list row.
      const btn = e.target.closest('button, a, input');
      if (!tr || (btn && !btn.classList.contains('shape-btn'))) return;
      hold = { x: e.clientX, y: e.clientY, timer: setTimeout(function () {
        hold = null; swallowClick = true; openRowMenu(tr);
      }, ROW_MENU_HOLD_MS) };
    }, { passive: true });
    document.addEventListener('pointermove', function (e) {
      if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 8) cancelHold();
    }, { passive: true });
    ['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, cancelHold, { passive: true }));
    window.addEventListener('scroll', function () {
      cancelHold();
      if (rowMenu && rowMenu.at) closeRowMenu(); // it would drift off its row
    }, { passive: true });
    // The hold's own tap mustn't reach the row (it would reveal the romaji).
    document.addEventListener('click', function (e) {
      if (!swallowClick) return;
      swallowClick = false;
      if (!e.target.closest('.row-menu')) { e.stopPropagation(); e.preventDefault(); }
    }, true);
    // Right-click on a computer; a hold on Android also arrives as this.
    document.addEventListener('contextmenu', function (e) {
      let target = e.target;
      if (rowMenu) {
        e.preventDefault();
        // Right-clicking another row moves a mouse's menu there.
        if (!rowMenu.at || !target.closest('.row-menu-scrim')) return;
        closeRowMenu();
        target = document.elementFromPoint(e.clientX, e.clientY);
      }
      const tr = rowMenuRow(target);
      if (!tr || target.closest('a, input')) return;
      e.preventDefault();
      cancelHold();
      openRowMenu(tr, pointer === 'mouse' ? { x: e.clientX, y: e.clientY } : null);
    });
  })();

  // The kana a word says high, each run in a .ph that Options › Show › Pitch
  // accent colours (data/pitch-accents.js): the furigana over a kanji, the
  // kana itself anywhere else. The voice drops where the colour ends. Wrapped
  // once, and only once the switch has been on.
  function paintPitch(root) {
    if (!root) return;
    const pitch = window.RaumeStudy.data.pitch;
    root.querySelectorAll('.jpword[data-pitch]:not(.pitch-ready)').forEach(function (word) {
      word.classList.add('pitch-ready');
      const nodes = [], kana = pitch.moras(word.dataset.reading), accent = +word.dataset.pitch;
      const walk = document.createTreeWalker(word, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        if (!n.parentNode.closest('rb, .jp-romaji-line') && n.data.trim()) nodes.push(n);
      }
      if (nodes.map(function (n) { return n.data; }).join('') !== kana.join('')) return;
      const from = kana.slice(0, accent === 1 || kana.length === 1 ? 0 : 1).join('').length;
      const to = kana.slice(0, accent || kana.length).join('').length;
      let at = 0;
      nodes.forEach(function (n) {
        const start = Math.max(0, from - at), end = Math.min(n.length, to - at);
        at += n.length;
        if (start >= end) return;
        if (end < n.length) n.splitText(end);
        const said = start ? n.splitText(start) : n, high = document.createElement('span');
        high.className = 'ph';
        said.replaceWith(high);
        high.appendChild(said);
      });
    });
  }

  /* Edit a word -- the hold menu's Edit. The word opens in the sheet the
     kanji use (#kanjiSheet) as an iOS form: Cancel / the title / Save along
     the top, then the Japanese with each kanji's reading in ( ) after it
     (as when I add a word), its romaji, the English and its note. A
     built-in word's change is kept by js/vocab/word-edits.js, which puts
     it over the dataset for every page (Restore original takes it back
     off); a word of my own is changed at its source,
     js/vocab/custom-vocab.js. Only a change that is really stored closes
     the sheet -- otherwise it stays open and says why. */
  const wordEdits = window.RaumeStudy.wordEdits;
  function editableRow(tr) {
    const row = tr && vocab.rawRow && vocab.rawRow(tr.dataset.vocabId);
    if (!row || (row.type !== 'word' && row.type !== 'verb-pair')) return null;
    return row.__custom ? (window.RaumeStudy.customVocab ? row : null) : (wordEdits ? row : null);
  }
  function segText(jp) {
    // One reading per kanji in ( ); a reading shared by several kanji in [ ].
    return (jp || []).map(s => !s.kanji ? (s.text || s.p || '')
      : s.kanji + (s.kanji.length > 1 ? '[' + s.reading + ']' : '(' + s.reading + ')')).join('');
  }
  function segPlain(jp) { return (jp || []).map(s => s.kanji || s.text || s.p || '').join(''); }
  // A typed edit comes back as plain text and kanji; the word's particles
  // (lavender, semibold) are found again where they were -- the same particle with
  // the same character beside it, the nearest to its old place -- so fixing
  // one word in a sentence doesn't strip the sentence's grammar colour.
  function keepParticles(before, after) {
    const oldPlain = segPlain(before), newPlain = segPlain(after);
    const marks = [];
    let at = 0;
    before.forEach(s => {
      const len = (s.kanji || s.text || s.p || '').length;
      if (s.p) {
        const prev = oldPlain.charAt(at - 1), next = oldPlain.charAt(at + len);
        let best = -1;
        for (let i = newPlain.indexOf(s.p); i !== -1; i = newPlain.indexOf(s.p, i + 1)) {
          const fits = (prev && newPlain.charAt(i - 1) === prev) || (next && newPlain.charAt(i + len) === next);
          const free = !marks.some(m => i < m.end && i + len > m.start);
          if (fits && free && (best === -1 || Math.abs(i - at) < Math.abs(best - at))) best = i;
        }
        if (best !== -1) marks.push({ start: best, end: best + len, p: s.p });
      }
      at += len;
    });
    if (!marks.length) return after;
    const out = [];
    let pos = 0;
    after.forEach(s => {
      if (s.kanji) { out.push(s); pos += s.kanji.length; return; }
      const text = s.text, from = pos;
      let cut = 0;
      marks.filter(m => m.start >= from && m.end <= from + text.length).sort((a, b) => a.start - b.start).forEach(m => {
        if (m.start - from > cut) out.push({ text: text.slice(cut, m.start - from) });
        out.push({ p: m.p });
        cut = m.end - from;
      });
      if (cut < text.length) out.push({ text: text.slice(cut) });
      pos += text.length;
    });
    return out;
  }
  function weField(name, label, value, opts) {
    const esc = window.RaumeStudy.shared.escapeHtml;
    opts = opts || {};
    return '<label class="ks-row we-row"><span class="ks-label">' + label + '</span>' +
      '<input type="text" class="we-input" name="' + name + '" value="' + esc(value || '') + '"' +
      (opts.ja ? ' lang="ja"' : '') + (opts.placeholder ? ' placeholder="' + esc(opts.placeholder) + '"' : '') +
      ' autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="done"></label>';
  }
  function wordEditHtml(row) {
    const verb = row.type === 'verb-pair';
    const own = !!row.__custom;
    const jpCard = verb
      ? weField('jp0', 'Plain form', segText(row.forms[0].jp), { ja: true, placeholder: '食(た)べる' }) +
        weField('ro0', 'Romaji', row.forms[0].romaji, { placeholder: 'taberu' }) +
        weField('jp1', 'Polite form', segText(row.forms[1].jp), { ja: true, placeholder: '食(た)べます' }) +
        weField('ro1', 'Romaji', row.forms[1].romaji, { placeholder: 'tabemasu' })
      : weField('jp0', 'Word', segText(row.jp), { ja: true, placeholder: 'お茶(ちゃ)' }) +
        weField('ro0', 'Romaji', row.romaji, { placeholder: 'ocha' });
    const restore = !own && wordEdits.isEdited(row.id)
      ? '<div class="ks-card"><button type="button" class="ks-row we-restore">Restore original</button></div>' : '';
    return '<div class="ks-grab" aria-hidden="true"></div>' +
      '<form class="we-form" novalidate>' +
      '<div class="we-top"><button type="button" class="we-cancel">Cancel</button>' +
      '<h2 class="we-title" id="kanjiSheetTitle">Edit word</h2>' +
      '<button type="submit" class="we-save">Save</button></div>' +
      '<h3 class="ks-group-head">Japanese</h3><div class="ks-card">' + jpCard + '</div>' +
      '<h3 class="ks-group-head">English</h3><div class="ks-card">' +
        weField('en', 'Meaning', row.english, { placeholder: verb ? 'to eat' : 'green tea' }) +
        (own ? '' : weField('note', 'Note', row.enNote, { placeholder: 'Optional' })) + '</div>' +
      '<p class="we-error" role="alert" hidden></p>' + restore +
      '</form>';
  }
  function openWordEdit(tr) {
    const row = editableRow(tr);
    const sheet = document.getElementById('kanjiSheet'), scrim = document.getElementById('kanjiScrim');
    if (!row || !sheet) return;
    closeKanjiSheet();
    wordEditId = row.id;
    sheet.classList.add('word-edit-sheet');
    sheet.innerHTML = wordEditHtml(row);
    sheet.hidden = false;
    if (scrim) scrim.hidden = false;
    kanjiOpener = tr;
    const first = sheet.querySelector('.we-input');
    if (first) first.focus({ preventScroll: true });
  }
  function weError(sheet, text) {
    const p = sheet.querySelector('.we-error');
    if (p) { p.textContent = text; p.hidden = false; }
  }
  // What a field holds, as segments: unchanged text keeps the word's own
  // segments (particles and all); changed text is parsed afresh.
  function weJapanese(text, before, label) {
    const cv = window.RaumeStudy.customVocab;
    if (text === segText(before)) return { segments: before };
    const parsed = cv.parseFurigana(text);
    if (parsed.error) return { error: label + ': ' + parsed.error + '.' };
    return { segments: keepParticles(before, parsed.segments) };
  }
  // Meanings are separated by commas only, as everywhere in the tables.
  function weMeaning(text) {
    return text.replace(/\s*[;；]\s*|\s+[\/／]\s+/g, ', ').replace(/\s+/g, ' ').trim();
  }
  function saveWordEdit(sheet) {
    const row = wordEditId && vocab.rawRow(wordEditId);
    if (!row) { closeKanjiSheet(); return; }
    const val = name => { const f = sheet.querySelector('.we-input[name="' + name + '"]'); return f ? f.value.trim() : ''; };
    const verb = row.type === 'verb-pair';
    const english = weMeaning(val('en'));
    const fields = { english: english, enNote: val('note') };
    const forms = verb ? row.forms : [{ jp: row.jp, romaji: row.romaji }];
    const parsed = [];
    for (let i = 0; i < forms.length; i++) {
      const label = verb ? (i ? 'Polite form' : 'Plain form') : 'Word';
      const text = val('jp' + i), romaji = val('ro' + i);
      if (!text) { weError(sheet, label + ' is empty.'); return; }
      const jp = weJapanese(text, forms[i].jp, label);
      if (jp.error) { weError(sheet, jp.error); return; }
      if (!romaji) { weError(sheet, 'Romaji is empty.'); return; }
      parsed.push({ jp: jp.segments, romaji: romaji });
    }
    if (!english) { weError(sheet, 'Meaning is empty.'); return; }
    let stored = true;
    try {
      if (row.__custom) {
        window.RaumeStudy.customVocab.updateRow(row.id, {
          segments: parsed[0].jp, romaji: parsed[0].romaji, english: english,
          verb: verb ? { jp: parsed[1].jp, romaji: parsed[1].romaji, verbClass: row.verbClass } : null
        });
      } else {
        if (verb) fields.forms = parsed; else { fields.jp = parsed[0].jp; fields.romaji = parsed[0].romaji; }
        stored = wordEdits.save(row.id, fields);
      }
    } catch (err) { weError(sheet, err.message || 'Couldn’t save that word.'); return; }
    if (!stored) { weError(sheet, 'Couldn’t save on this device: its storage is full.'); return; }
    closeKanjiSheet();
  }
  document.addEventListener('submit', function (event) {
    const form = event.target.closest && event.target.closest('#kanjiSheet .we-form');
    if (!form) return;
    event.preventDefault();
    saveWordEdit(document.getElementById('kanjiSheet'));
  });
  document.addEventListener('click', function (event) {
    const t = event.target;
    if (!t || !t.closest) return;
    if (t.closest('#kanjiSheet .we-cancel')) { closeKanjiSheet(); return; }
    if (t.closest('#kanjiSheet .we-restore') && wordEditId) {
      if (!wordEdits.reset(wordEditId)) { weError(document.getElementById('kanjiSheet'), 'Couldn’t save on this device: its storage is full.'); return; }
      closeKanjiSheet();
    }
  });
  // An edit -- made here, or synced from another device -- repaints just
  // that word's rows in place: open tables, sort and scroll stay as they
  // were, and the row keeps its hidden / known / revealed state.
  function repaintWords(ids) {
    const fc = window.RaumeStudy.flashcards;
    if (fc && fc.vocabIndex && fc.vocabIndex.resetIndex) fc.vocabIndex.resetIndex();
    if (vocab.rowDataChanged) vocab.rowDataChanged();
    (ids || []).forEach(id => {
      const row = vocab.rawRow(id);
      if (!row) return;
      document.querySelectorAll('#vocabulary tbody tr[data-vocab-id]').forEach(old => {
        if (old.dataset.vocabId !== id) return;
        const tmp = document.createElement('tbody');
        tmp.innerHTML = vocab.rowHtml(row, old.closest('.table-section'));
        const tr = tmp.firstElementChild;
        if (!tr) return;
        tr.className = old.className;
        Object.keys(old.dataset).forEach(k => { tr.dataset[k] = old.dataset[k]; });
        old.replaceWith(tr);
        if (document.body.classList.contains('show-pitch')) paintPitch(tr);
      });
    });
    const views = fc && fc.views;
    if (views && views.refreshRowMarks) views.refreshRowMarks();
    const search = document.getElementById('tableSearch');
    if (search && search.value.trim()) search.dispatchEvent(new Event('input'));
  }
  if (wordEdits) wordEdits.onChange(repaintWords);

  function showStandalonePage(which) {
    closeKanjiSheet();
    if (which !== 'vocab') { setNoteBack(null); leaveTableScreen(); }
    var ids = { vocab: 'vocabPage', flashcards: 'flashcardsPage', notes: 'notesPage', customize: 'customizePage', help: 'helpPage' };
    Object.keys(ids).forEach(function (k) {
      var el = document.getElementById(ids[k]);
      if (el) el.hidden = k !== which;
    });
  }

  // Flashcards is a top-level page alongside the three vocabulary sections. Its
  // page-hiding plumbing lives here so js/flashcards/bootstrap.js can reuse it;
  // flashcards.js owns everything inside #flashcardsPage.
  vocab.showFlashcardsPage = function (opts) {
    opts = opts || {};
    if (vocab.clearSearchQuery) vocab.clearSearchQuery();
    document.body.dataset.activeSection = '';
    document.body.dataset.activePage = 'flashcards';
    showStandalonePage('flashcards');
    markActiveNav(null);
    const fc = window.RaumeStudy.flashcards;
    setHash(fc && fc.practiceHash ? fc.practiceHash() : 'practice', opts.fromRoute);
    window.scrollTo({ top: 0 });
  };

  // The Customise page (rename / re-icon / reorder tables) -- a utility screen
  // reached from Options › Customise, not a nav item. js/vocab/customize.js
  // owns everything inside it.
  vocab.showCustomizePage = function (opts) {
    opts = opts || {};
    noteUtilityOrigin(opts.fromRoute);
    if (vocab.clearSearchQuery) vocab.clearSearchQuery();
    document.body.dataset.activeSection = '';
    document.body.dataset.activePage = 'customize';
    showStandalonePage('customize');
    var customizePage = document.getElementById('customizePage');
    if (window.RaumeStudy.customize && customizePage) window.RaumeStudy.customize.open(customizePage);
    markActiveNav(null);
    if (setHash('customize', opts.fromRoute)) utilityDepth++;
    window.scrollTo({ top: 0 });
  };

  // The Library page (#notes): class notes, one open at #notes/<id>, the
  // Journal, Books and Links; a nav tab (where Travel was). js/notes.js owns everything
  // inside it. opts.noteId opens that note.
  vocab.showNotesPage = function (opts) {
    opts = opts || {};
    if (vocab.clearSearchQuery) vocab.clearSearchQuery();
    document.body.dataset.activeSection = '';
    document.body.dataset.activePage = 'notes';
    showStandalonePage('notes');
    markActiveNav(null);
    setHash(opts.noteId ? 'notes/' + encodeURIComponent(opts.noteId) : 'notes', opts.fromRoute);
    window.scrollTo({ top: 0 });
    var notesPage = document.getElementById('notesPage');
    if (window.RaumeStudy.notes && notesPage) window.RaumeStudy.notes.render(notesPage, { noteId: opts.noteId });
  };

  // Help -- one searchable guide for all of raume, as Apple's own guides
  // are (its content lives in index.html): a search over every line, a few
  // topic rows, each pushing its list (#help/reviewing), then Report a
  // Problem and About raume. Practice's Help opens it at Reviewing. A topic
  // replaces the address rather than adding to history, so ‹ Help and the
  // page's own ‹ never get out of step with Back.
  let helpHomeY = 0;
  function showHelpScreen(name) {
    const page = document.getElementById('helpPage');
    if (!page) return;
    if (!page.querySelector('[data-help-screen="' + name + '"]')) name = 'home';
    page.querySelectorAll('[data-help-screen]').forEach(function (s) { s.hidden = s.dataset.helpScreen !== name; });
    page.querySelector('.utility-back').hidden = name !== 'home';
    page.querySelector('.help-back').hidden = name === 'home';
  }
  function helpSearch(q) {
    const page = document.getElementById('helpPage');
    const hits = document.getElementById('helpHits'), none = document.getElementById('helpNoHits');
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    page.querySelector('.help-search').classList.toggle('has-value', !!q);
    page.querySelector('.help-menu').hidden = !!words.length;
    hits.textContent = '';
    if (!words.length) { hits.hidden = true; none.hidden = true; return; }
    page.querySelectorAll('.help-topic').forEach(function (topic) {
      const name = topic.querySelector('h1').textContent;
      topic.querySelectorAll('.help-rows > li').forEach(function (li) {
        const text = li.textContent.toLowerCase();
        if (!words.every(function (w) { return text.includes(w); })) return;
        // The line as its topic has it, the topic named in grey beside it.
        const hit = li.cloneNode(true);
        const where = document.createElement('span');
        where.className = 'help-hit-topic';
        where.textContent = name;
        hit.classList.add('help-hit');
        hit.insertBefore(where, hit.querySelector('.help-desc'));
        hits.appendChild(hit);
      });
    });
    hits.hidden = !hits.children.length;
    none.hidden = !!hits.children.length;
    document.getElementById('helpNoHitsTitle').textContent = 'No Results for “' + q.trim() + '”';
  }
  vocab.showHelpPage = function (opts) {
    opts = opts || {};
    const topic = opts.topic || 'home';
    if (document.body.dataset.activePage !== 'help') {
      const field = document.getElementById('helpSearch');
      if (field && field.value) { field.value = ''; helpSearch(''); }
    }
    noteUtilityOrigin(opts.fromRoute);
    if (vocab.clearSearchQuery) vocab.clearSearchQuery();
    document.body.dataset.activeSection = '';
    document.body.dataset.activePage = 'help';
    const back = document.querySelector('#helpPage > .utility-back');
    if (back) back.outerHTML = vocab.utilityBackHtml();
    showHelpScreen(topic);
    showStandalonePage('help');
    markActiveNav(null);
    if (setHash(topic === 'home' ? 'help' : 'help/' + topic, opts.fromRoute)) utilityDepth++;
    window.scrollTo({ top: 0 });
  };
  document.addEventListener('DOMContentLoaded', function () {
    const page = document.getElementById('helpPage');
    if (!page) return;
    const field = document.getElementById('helpSearch');
    field.addEventListener('input', function () { helpSearch(field.value); });
    document.getElementById('helpSearchClear').addEventListener('click', function () {
      field.value = '';
      helpSearch('');
      field.focus();
    });
    page.addEventListener('click', function (e) {
      const row = e.target.closest('[data-help-topic]');
      if (row) {
        helpHomeY = window.scrollY || 0;
        showHelpScreen(row.dataset.helpTopic);
        try { history.replaceState(null, '', '#help/' + row.dataset.helpTopic); } catch (err) { /* stays on #help */ }
        window.scrollTo(0, 0);
        return;
      }
      if (e.target.closest('.help-back')) {
        showHelpScreen('home');
        try { history.replaceState(null, '', '#help'); } catch (err) { /* stays put */ }
        window.scrollTo(0, helpHomeY);
        return;
      }
      // About's Privacy ⓘ: the rest of the line, under its card.
      const info = e.target.closest('.set-info');
      if (info) {
        const open = info.getAttribute('aria-expanded') !== 'true';
        info.setAttribute('aria-expanded', String(open));
        document.getElementById(info.getAttribute('aria-controls')).hidden = !open;
      }
    });
  });

  // A word tapped in a Journal question or a book (notes.js linkWords): its table
  // opens with the row brought into view and lit for a moment, under a "‹ Library"
  // that takes me back to the line where I left it -- a pushed screen, as Help
  // is. Going anywhere else from here (a tab, another page) drops it. A
  // table opened from the Dashboard's rings goes back to Practice the same way.
  var noteOrigin = null; // var, not let: showSection can run before this line does
  function setNoteBack(origin) {
    noteOrigin = origin;
    let back = document.getElementById('noteBack');
    if (screenSection) {
      // A table's screen has its own back; it's named Library while it leads there.
      const sb = screenSection.querySelector('.tscreen-back');
      if (sb) sb.setAttribute('aria-label', origin ? origin.name || 'Library' : 'Vocabulary');
      if (back) back.hidden = true;
      return;
    }
    if (!origin) { if (back) back.hidden = true; return; }
    if (!back) {
      back = document.createElement('button');
      back.type = 'button';
      back.id = 'noteBack';
      back.className = 'fc-back note-back';
      // Leading the sticky search bar, so it stays in reach at the row.
      const bar = document.querySelector('#vocabPage .vocab-bar');
      if (!bar) return;
      bar.insertBefore(back, bar.firstChild);
      back.addEventListener('click', leaveForNote);
    }
    back.innerHTML = UTILITY_BACK_ICON + (origin.name || 'Library');
    back.hidden = false;
  }
  function leaveForNote() {
    const from = noteOrigin;
    if (!from) return;
    // Back where the note was: once it's drawn again (it loads from the
    // device copy), at the place I tapped the word.
    const restore = function () {
      let tries = 0;
      (function again() {
        const room = document.documentElement.scrollHeight - window.innerHeight;
        if (room >= from.y || ++tries > 30) { window.scrollTo(0, Math.min(from.y, Math.max(0, room))); return; }
        setTimeout(again, 50);
      })();
    };
    if (location.hash === '#table-' + from.table) {
      // A frame on, past the browser's own scroll restoration.
      const once = function () { window.removeEventListener('popstate', once); requestAnimationFrame(restore); };
      window.addEventListener('popstate', once);
      history.back();
    } else {
      try { history.replaceState(null, '', '#' + from.hash); } catch (e) { /* the route below still runs */ }
      routeFromHash();
      restore();
    }
  }
  vocab.openWordFromNote = function (vocabId, tableId) {
    const origin = { hash: (location.hash || '').replace(/^#/, '') || 'notes', y: window.scrollY || 0, table: String(tableId) };
    const section = document.querySelector('#vocabulary .table-section[data-table="' + tableId + '"]');
    if (!section) return;
    goToTable(tableId, { lessons: [] }); // the whole table, or its filter could hide the word
    setNoteBack(origin);
    const row = section.querySelector('tbody tr[data-vocab-id="' + vocabId + '"]');
    if (!row) return;
    row.scrollIntoView({ block: 'center' });
    row.classList.remove('row-found');
    void row.offsetWidth; // restart the fade if it's the same row again
    row.classList.add('row-found');
    setTimeout(function () { row.classList.remove('row-found'); }, 2000);
  };

  // A ring tapped on the Dashboard: its table, or one lesson of my class
  // table, with ‹ leading back to Practice where I left it.
  vocab.openTableFromPractice = function (tableId, lessons) {
    const origin = { hash: (location.hash || '').replace(/^#/, '') || 'practice', y: window.scrollY || 0, table: String(tableId), name: 'Practice' };
    goToTable(tableId, { lessons: lessons });
    setNoteBack(origin);
  };

  // "Show polite" only does anything to verb tables (Verbs and Polite Verbs),
  // so it only shows when a verb table's rows are actually on screen --
  // not just present-but-collapsed (or hidden by section routing / search).
  function updatePoliteVisibility() {
    const pt = document.getElementById('politeToggle');
    if (!pt) return;
    pt.closest('.opt-row').hidden = !document.querySelector('#vocabulary .table-section:not(.page-hidden):not(.collapsed):not(.search-hidden) .verb-form');
    updateOptionsDot();
  }
  vocab.updatePoliteVisibility = updatePoliteVisibility;

  // Route the current URL hash to a view. `fromRoute` everywhere so nothing
  // pushes a new history entry in response to one.
  function routeFromHash() {
    const h = (location.hash || '').replace(/^#/, '');
    const m = h.match(/^table-(.+)$/);
    // #flashcards: the page's old name, so older bookmarks still land here.
    // #practice/games and the like name the segment.
    const practice = h.match(/^(?:practice|flashcards)(?:\/(\w+))?$/);
    if (practice) {
      const fc = window.RaumeStudy.flashcards;
      if (fc && fc.showTabFromSlug) fc.showTabFromSlug(practice[1] || '');
      vocab.showFlashcardsPage({ fromRoute: true });
      return;
    }
    if (h === 'customize') { vocab.showCustomizePage({ fromRoute: true }); return; }
    const help = h.match(/^help(?:\/(\w+))?$/);
    if (help) { vocab.showHelpPage({ topic: help[1], fromRoute: true }); return; }
    if (h === 'notes') { vocab.showNotesPage({ fromRoute: true }); return; }
    const note = h.match(/^notes\/(.+)$/);
    if (note) { vocab.showNotesPage({ noteId: decodeURIComponent(note[1]), fromRoute: true }); return; }
    if (m && document.getElementById('table-' + m[1])) { goToTable(m[1], { fromRoute: true }); return; }
    // #travel and #grammar: sections since folded into Vocabulary -- they
    // fall through to it.
    if (h === 'kanji') { showSection(h, { fromRoute: true }); return; }
    showSection('vocabulary', { fromRoute: true });
  }
  window.addEventListener('popstate', routeFromHash);

  /* iOS navigation on a phone: once the screen's large title has scrolled
     up under the top edge, a small centred copy of it shows in a glass bar
     there (css/site.css .compact-title) -- I always know where I am.
     The bar's height is reserved for good (the sticky search bar stops
     under it), so nothing moves when it appears. The large title itself
     stays the screen's real heading; the bar is aria-hidden. Whichever
     page's h1 is on screen counts, so the reference sections, Practice and
     its pushed screens, Customise and Help all get it. */
  document.addEventListener('DOMContentLoaded', function () {
    const bar = document.getElementById('compactTitle');
    if (!bar || !window.matchMedia) return;
    const phone = window.matchMedia('(max-width: 640px)');
    let queued = false;
    // A book's title has furigana, which the bar leaves out (data-name).
    const nameOf = function (h) { return h.dataset.name || h.textContent.trim(); };
    function sync() {
      if (!queued) return;
      queued = false;
      // A table's screen keeps its name in its own pinned toolbar row.
      // A note being written swaps its h1 for the title field.
      const h1 = !phone.matches ? null : [...document.querySelectorAll('main .page:not([hidden]) :is(h1, .rw-title)')].find(h => h.getClientRects().length && !h.classList.contains('visually-hidden'));
      // The bar without its fade (the bottom padding it has only while shown):
      // counted in, the title at rest already sat under it and never came back.
      const barH = bar.offsetHeight - (parseFloat(getComputedStyle(bar).paddingBottom) || 0);
      const collapsed = !!h1 && h1.getBoundingClientRect().bottom <= barH;
      if (collapsed) {
        const text = nameOf(h1);
        if (bar.textContent !== text) bar.textContent = text;
      } else if (!h1 || bar.textContent !== nameOf(h1)) {
        // Another screen took over (a tab switch): drop the old name rather
        // than let it fade out over the new screen's large title.
        bar.textContent = '';
      }
      document.body.classList.toggle('title-collapsed', collapsed);
    }
    function queue() {
      if (queued) return;
      queued = true;
      // A hidden tab pauses animation frames, so a timer backs the frame up.
      requestAnimationFrame(sync);
      setTimeout(sync, 100);
    }
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    // A tap can swap the screen (a tab, a pushed screen, Back) with the page
    // already scrolled -- recheck once it has rendered.
    document.addEventListener('click', function () { setTimeout(queue, 0); });
    window.addEventListener('hashchange', queue);
    queue();
  });

  /* Search across whichever of Japanese / furigana / romaji / English is
     still visible (the column-visibility toggles below narrow it). Results
     rank exact > starts-with > ends-with > contains, reorder within their
     table, and highlight the matched text. */
  document.addEventListener('DOMContentLoaded', function () {
    const input = document.getElementById('tableSearch');
    if (!input) return;
    const count = document.getElementById('searchCount');
    const box = input.closest('.search-box');
    const vocabHost = document.getElementById('vocabulary');
    const sections = [...vocabHost.querySelectorAll('.table-section')];
    const headings = [...vocabHost.querySelectorAll('.cat-heading')];
    // The full, grouped child order of #vocabulary (headings + sections) --
    // restored verbatim when a search is cleared, since ranking reorders the
    // sections while a query is active.
    const vocabOrder = [...vocabHost.children];
    // vocab.reflowLayout() (a Customise-page reorder) physically moves these
    // same nodes, so re-take the snapshots afterwards or "clear search" would
    // snap the page back to the pre-reorder sequence.
    vocab.resyncLayoutSnapshot = function () {
      sections.length = 0; headings.length = 0; vocabOrder.length = 0;
      vocabHost.querySelectorAll('.table-section').forEach(function (s) { sections.push(s); });
      vocabHost.querySelectorAll('.cat-heading').forEach(function (h) { headings.push(h); });
      [...vocabHost.children].forEach(function (c) { vocabOrder.push(c); });
    };

    // Column visibility: each toolbar button hides its own thing (the
    // Japanese / English columns, or just the furigana readings), any
    // combination -- never both columns at once. Search then only looks at
    // what's still on screen. Romaji isn't a column any more (see jpCell in
    // js/vocab/render.js) -- it's always searchable, so it has no toggle and
    // no entry here.
    const COL_INDEX = { japanese: 1, english: 2 };
    function isHidden(key) { return document.body.classList.contains('hide-' + key); }
    function visibleColKeys() {
      return Object.keys(COL_INDEX).filter(k => !isHidden(k));
    }

    // What search reads off each row -- from the data, not the page, so a
    // table never opened (render.js ensureRows) is searched all the same
    // and only the tables a search shows get built. Taken once per row and
    // kept until the data changes (a word edit, a sync: rowDataChanged).
    // The text is exactly what the row shows (render.js rowSearchText):
    // "Japanese" search covers just the kanji/kana -- the readings are
    // kept apart, and the visually-hidden notes for assistive tech
    // ("(ru-verb)") left out, so "ru" doesn't match every ru-verb.
    let rowInfo = new WeakMap();
    // Every meaning in the data, whole ("news", "glasses"), so a plural
    // typed as itself is never folded into another word (see qx.singular).
    let englishMeanings = new Set();
    if (vocab.onRowDataChange) vocab.onRowDataChange(function () { rowInfo = new WeakMap(); englishMeanings = new Set(); });
    function infoFor(row) {
      let info = rowInfo.get(row);
      if (info) return info;
      const text = vocab.rowSearchText(row);
      // Called with the string alone: foldRomaji's second argument is
      // keepLength, which a bare .map(foldRomaji) would set from the index.
      const fold = s => window.RaumeStudy.kanaRomaji.foldRomaji(s);
      info = {
        level: String(vocab.jlptLevel(row)),
        kanjiTile: text.kanjiTile,
        hasForm: text.forms.length > 0,
        kanji: text.kanji.toLowerCase(),
        furigana: text.furigana.toLowerCase(),
        // ...and in hiragana: a kanji's on readings are katakana (イチ),
        // and いち typed should find them too.
        furiganaKana: toHiragana(text.furigana),
        // Each form's whole reading in hiragana -- furigana in place of its
        // kanji, the kana around it kept -- so たべ finds 食べる and 食べ物.
        // Every form a row shows: a verb's plain and polite form both
        // (tabemasu finds 食べます, not just taberu).
        readings: text.forms.map(f => toHiragana(f.reading)),
        writing: text.forms.length ? text.forms[0].writing.replace(/\s+/g, '') : '',
        // A word with two readings (四: "yon / shi") is each one on its own:
        // "yon" typed is an exact match, ranked above yōniku, which only
        // starts with it.
        romaji: text.forms.map(f => alternativesOf(expandMacronsForSearch(f.romaji).toLowerCase())),
        // ...and folded (see foldRomaji): whole, and each of its words --
        // kin'en also as kinnen (kanaRomaji.romajiSpellings).
        romajiFolded: text.forms.map(f => {
          const spellings = window.RaumeStudy.kanaRomaji.romajiSpellings(f.romaji);
          return {
            whole: spellings.reduce((all, r) => all.concat(alternativesOf(r)), []).map(fold),
            // A sentence's punctuation isn't part of its words (Raishū, / ikimasu.).
            words: spellings.reduce((all, r) => all.concat(String(r).split(/[\s-]+/)
              .map(w => fold(w.replace(/[.,!?;:…"“”()]/g, ''))).filter(Boolean)), [])
          };
        }),
        english: text.english.toLowerCase()
      };
      info.english.replace(/\([^)]*\)/g, ' ').split(/[,;]\s*/)
        .forEach(m => { m = m.replace(/^\s*to\s+/, '').replace(/\s+/g, ' ').trim(); if (m) englishMeanings.add(m); });
      rowInfo.set(row, info);
      return info;
    }
    // The cells a hit is marked in, read off the built row.
    function cellsOf(tr) {
      const jpCell = tr.cells[0], enCell = tr.cells[1];
      return { jpCell, enCell, jpwords: jpCell ? [...jpCell.querySelectorAll('.jpword[data-romaji]')] : [] };
    }
    // Taken ahead of time while the page is idle (and again on focus, for
    // anything added since), so the first letter typed doesn't pay for it.
    function warmIndex() {
      sections.forEach(s => vocab.tableRows(s.dataset.table).forEach(infoFor));
    }
    if (window.requestIdleCallback) requestIdleCallback(warmIndex, { timeout: 3000 });
    else setTimeout(warmIndex, 1500);
    input.addEventListener('focus', warmIndex);

    // "yon / shi" -> the whole, then each reading: both are right.
    function alternativesOf(r) {
      const parts = String(r).split(' / ');
      return parts.length > 1 ? [String(r)].concat(parts) : [String(r)];
    }
    // Text is already lower-cased in the index.
    function rankOf(t, q, prefixOnly) {
      if (!t) return null;
      if (t === q) return 0;
      if (t.startsWith(q)) return 1;
      if (prefixOnly || !t.includes(q)) return null;
      if (t.endsWith(q)) return 2;
      return 3;
    }
    // English is words: past its start, a query matches only where a word
    // starts -- "eat" finds "eat", not "heat", "great" or "seat".
    function rankWords(t, q, prefixOnly) {
      if (!t) return null;
      if (t === q) return 0;
      // Any one of its meanings typed whole is exact too: "see" is
      // "to see, to watch" itself, above sētā, which only starts with it.
      if (t.split(/,\s*/).some(m => m === q || (!/^to\b/.test(q) && m === 'to ' + q))) return 0;
      if (t.startsWith(q)) return 1;
      // A verb's "to" isn't the word: "see" finds "to see" first.
      if (!/^to\b/.test(q) && /^to /.test(t)) {
        const bare = t.slice(3);
        if (bare === q) return 0;
        if (bare.startsWith(q)) return 1;
      }
      if (prefixOnly) return null;
      for (let at = t.indexOf(q); at !== -1; at = t.indexOf(q, at + 1)) {
        if (!/[\p{L}\p{N}']/u.test(t[at - 1])) return 2;
      }
      return null;
    }
    function bestOf(list, fn) {
      let best = null;
      list.forEach(x => { const r = fn(x); if (r !== null && (best === null || r < best)) best = r; });
      return best;
    }
    // My own tables (class tables included) have ct- ids.
    function isOwnTable(section) {
      return /^ct-/.test(section.dataset.table || '') ? 1 : 0;
    }
    // The same word twice: read the same, and either written the same in
    // kanji (先生) or sharing a meaning -- one reading alone isn't enough,
    // はし is chopsticks in one table and bridge in another. Records the
    // row when it's the first of its word. Only a row of my own is ever
    // dropped -- a word raume files under two tables shows in both. Returns
    // the kept row's entry (its .row -- the search's result for it -- and
    // the .also tables it stands for).
    function repeatOf(info, seen, own, row) {
      if (!info.hasForm || info.kanjiTile) return null; // kanji tiles
      const reading = info.readings[0], writing = info.writing;
      const meanings = info.english.replace(/\([^)]*\)/g, ' ').split(',')
        .map(m => m.replace(/^\s*to\s+/, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
      const kin = seen.get(reading) || [];
      const repeat = kin.find(k => (k.writing === writing && /[一-鿿]/.test(writing)) ||
        k.meanings.some(m => meanings.indexOf(m) !== -1));
      if (!repeat || !own) { kin.push({ writing, meanings, row, also: [] }); seen.set(reading, kin); }
      return own ? repeat || null : null;
    }

    // Long vowels in romaji are stored with a macron (ōkii) but can't be
    // typed on a normal keyboard -- a search for "ookii" has to find it too.
    // Expands a macron to its doubled-letter spelling (ō -> oo) rather than
    // flashcards' answer-checking fold (which shrinks doubled letters down
    // to one, e.g. "ou"/"oo" -> "o") -- that shrinking is safe for grading a
    // single expected answer, but applied to a free-text query it also
    // shrinks ordinary English words ("beer" -> "ber"), spuriously matching
    // any romaji that happens to contain "ber" (taberu, kibera, ...). Only
    // expanding never shrinks the query, so it can't create a collision like
    // that -- it just makes "ookii" (typed) and "ōkii" (stored) compare
    // equal, both ways.
    function expandMacronsForSearch(s) {
      return String(s || "")
        .replace(/[āâ]/g, "aa").replace(/[īî]/g, "ii").replace(/[ūû]/g, "uu")
        .replace(/[ēê]/g, "ee").replace(/[ōô]/g, "oo");
    }

    // Only rows highlighted by the last run need clearing -- not all ~900.
    const highlighted = new Set();
    function clearHighlights(row) {
      row.querySelectorAll('mark.search-hit').forEach(mark => mark.replaceWith(...mark.childNodes));
      row.querySelectorAll('.kr.search-hit').forEach(el => el.classList.remove('search-hit'));
      row.querySelectorAll('.jp-romaji-line').forEach(el => el.remove());
      row.querySelectorAll('.jpword.jp-romaji-hit').forEach(el => el.classList.remove('jp-romaji-hit'));
      [...row.cells].forEach(cell => cell.normalize());
    }

    function markTextNode(textNode, idx, len) {
      const text = textNode.textContent;
      const mark = document.createElement('mark');
      mark.className = 'search-hit';
      mark.textContent = text.slice(idx, idx + len);
      const frag = document.createDocumentFragment();
      if (idx > 0) frag.appendChild(document.createTextNode(text.slice(0, idx)));
      frag.appendChild(mark);
      if (idx + len < text.length) frag.appendChild(document.createTextNode(text.slice(idx + len)));
      textNode.replaceWith(frag);
    }
    function highlightCell(cell, q) {
      // The Japanese cell wraps katakana in per-unit <span class="kr">, so a
      // match can straddle several nodes. Walk the cell's leaf nodes with a
      // running offset: split plain text nodes, and flag whole .kr spans that
      // fall inside the match (styled like <mark> via .kr.search-hit).
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT + NodeFilter.SHOW_ELEMENT, {
        acceptNode(n) {
          if (n.nodeType === 3) return n.parentElement.closest('.kr') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
          return n.classList && n.classList.contains('kr') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
        }
      });
      const segs = [];
      let n, pos = 0;
      while ((n = walker.nextNode())) {
        const text = n.textContent;
        segs.push({ node: n, start: pos, text, rt: n.nodeType === 3 ? n.parentElement.closest('rt') : null });
        pos += text.length;
      }
      const full = segs.map(s => s.text).join('').toLowerCase();
      // A match that runs through a kanji's reading tints the word as
      // written: that whole kanji, never its furigana (すこ + し over 少し
      // read as two half-words). The reading stays its own grey; a kanji
      // matched as itself tints only what matched, as before.
      const rubies = new Set();
      let from = 0, at;
      while ((at = full.indexOf(q, from)) !== -1) {
        const end = at + q.length;
        segs.forEach(s => {
          const sEnd = s.start + s.text.length;
          if (sEnd <= at || s.start >= end) return;
          if (s.rt) { const ruby = s.rt.closest('ruby'); if (ruby) rubies.add(ruby); }
          else if (s.node.nodeType === 3) {
            const lo = Math.max(0, at - s.start), hi = Math.min(s.text.length, end - s.start);
            markTextNode(s.node, lo, hi - lo);
          } else {
            s.node.classList.add('search-hit');
          }
        });
        from = end;
      }
      tintKanji(rubies);
    }
    // The kanji under each matched reading, tinted whole (its reading is
    // never tinted, highlightCell / markReading).
    function tintKanji(rubies) {
      rubies.forEach(ruby => {
        ruby.querySelectorAll('rb').forEach(rb => {
          const t = rb.firstChild;
          if (t && t.nodeType === 3 && t.textContent && !rb.querySelector('mark')) markTextNode(t, 0, t.textContent.length);
        });
      });
    }

    // Ranks a row against the query using the indexed text -- no DOM work.
    // `hide` is the current column visibility, read once per search.
    function rankRow(info, q, qx, prefixOnly, hide) {
      let best = null, jpHit = false, enHit = false, readingHit = false, onHit = false;
      const romajiHits = [];
      function take(r) { if (r !== null && (best === null || r < best)) best = r; return r !== null; }
      if (!hide.japanese) {
        if (take(rankOf(info.kanji, q, prefixOnly))) jpHit = true;
        if (!hide.furigana && take(rankOf(info.furigana, q, prefixOnly))) jpHit = true;
        else if (!hide.furigana && qx.kana && take(rankOf(info.furiganaKana, qx.kana, prefixOnly))) onHit = true;
        // Kana typed against the whole reading (たべ -> 食べる).
        if (!jpHit && !onHit && !hide.furigana && qx.kana && take(bestOf(info.readings, t => rankOf(t, qx.kana, false)))) readingHit = true;
      }
      // Romaji is never hidden by a toggle -- it's an always-searchable
      // on-demand reveal in the jp cell, not its own column. Each form is
      // ranked on its own: as typed (macrons expanded, so "gohan" is found
      // inside asagohan) and folded, from the start of the reading or of one
      // of its words (shoyu, kohi, mittu, tabemasu, ramen in miso rāmen). The
      // folded match never runs mid-word: folding shrinks English too ("beer"
      // -> "ber"), which would otherwise turn up taberu. And when folding
      // changed the query itself (a doubled vowel, ou, a Kunrei spelling), it
      // has to be a whole reading or word: "koohii" is kōhī, but "see" folds
      // to "se" and would otherwise start every sen, sensei and sētā, above
      // "to see" itself. Even a whole reading found that way ranks under an
      // exact one, so "see" lists 見る before 背 (se).
      info.romaji.forEach((alts, i) => {
        const folded = info.romajiFolded[i];
        const r = [bestOf(alts, t => rankOf(t, qx.expanded, prefixOnly)),
          qx.folded && folded.whole.includes(qx.folded) ? (qx.foldedWhole ? 1 : 0) : null,
          qx.folded && (qx.foldedWhole ? folded.words.includes(qx.folded)
            : folded.whole.concat(folded.words).some(f => f.startsWith(qx.folded))) ? 1 : null
        ].reduce((a, b) => b === null ? a : (a === null || b < a ? b : a), null);
        if (take(r)) romajiHits.push(i);
      });
      let enQuery = q;
      if (!hide.english && take(rankWords(info.english, q, prefixOnly))) enHit = true;
      else if (!hide.english && qx.singular && take(rankWords(info.english, qx.singular, prefixOnly))) {
        enHit = true;
        enQuery = qx.singular;
      }
      return { rank: best, jpHit, enHit, enQuery, readingHit, onHit, romajiHits };
    }
    function highlightRow(row, hit, q) {
      highlighted.add(row);
      const info = cellsOf(row);
      if (hit.jpHit) highlightCell(info.jpCell, q);
      // Typed in hiragana, shown in katakana: mark it as shown.
      if (hit.onHit) highlightCell(info.jpCell, window.RaumeStudy.shared.toKatakana(q));
      if (hit.enHit) highlightCell(info.enCell, hit.enQuery || q);
      if (hit.readingHit) info.jpwords.forEach(w => markReading(w, q));
      if (hit.romajiHits.length && !markKanjiReadings(row, q)) {
        hit.romajiHits.forEach(i => { const w = info.jpwords[i]; if (w && !markReading(w, q)) markRomaji(w, q); });
      }
    }
    // A word's reading is already on screen -- its kana, or the furigana over
    // its kanji -- so a romaji hit tints the kana it spells there ("mizu"
    // tints the みず over 水) instead of adding the romaji as a line; the
    // romaji stays a tap away, as everywhere. Compared in hiragana, so
    // katakana matches too; a half-typed last syllable is left off ("miz"
    // tints み). Falls back to the romaji line when nothing matches (a long
    // vowel spelt another way, as "kouhii" for コーヒー; furigana hidden).
    const toHiragana = window.RaumeStudy.shared.toHiragana;
    // ー stretches the vowel before it, so for matching it reads as that
    // vowel (コーヒー as こおひい) -- one character for one, so a match's
    // place in the text stays the same. "koohii" then finds コーヒー.
    const VOWEL_KANA = { a: 'あ', i: 'い', u: 'う', e: 'え', o: 'お' };
    function stretchLongVowels(s, kr) {
      let out = '';
      for (const ch of s) {
        const v = ch === 'ー' && out ? VOWEL_KANA[kr.toRomaji(out.slice(-1)).slice(-1)] : null;
        out += v || ch;
      }
      return out;
    }
    function markReading(jpword, q) {
      const kr = window.RaumeStudy.kanaRomaji;
      if (!jpword || !kr) return false;
      const k = stretchLongVowels(toHiragana(kr.toKana(q, false).replace(/[^\u3040-\u30ff]/g, '')), kr);
      if (!k) return false;
      const hideFuri = document.body.classList.contains('hide-furigana');
      // The reading's own pieces in order: furigana and kana text, katakana
      // units whole. A match through a furigana tints its kanji instead.
      const segs = [];
      let pos = 0;
      const walker = document.createTreeWalker(jpword, NodeFilter.SHOW_TEXT + NodeFilter.SHOW_ELEMENT, {
        acceptNode(n) {
          const el = n.nodeType === 3 ? n.parentElement : n;
          if (el.closest('.jp-romaji-line, rb, .jpmain')) return NodeFilter.FILTER_REJECT;
          if (n.nodeType === 3) {
            if (el.closest('.kr')) return NodeFilter.FILTER_REJECT;
            if (el.closest('rt') && hideFuri) return NodeFilter.FILTER_REJECT;
            return NodeFilter.FILTER_ACCEPT;
          }
          return n.classList.contains('kr') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
        }
      });
      let n;
      while ((n = walker.nextNode())) { segs.push({ node: n, start: pos, text: n.textContent }); pos += n.textContent.length; }
      const full = stretchLongVowels(toHiragana(segs.map(x => x.text).join('')), kr);
      const at = full.indexOf(k);
      if (at === -1) return false;
      const end = at + k.length, rubies = new Set();
      segs.forEach(x => {
        const xEnd = x.start + x.text.length;
        if (xEnd <= at || x.start >= end) return;
        const rt = x.node.nodeType === 3 && x.node.parentElement.closest('rt');
        if (rt) { if (rt.closest('ruby')) rubies.add(rt.closest('ruby')); }
        else if (x.node.nodeType === 3) {
          const lo = Math.max(0, at - x.start), hi = Math.min(x.text.length, end - x.start);
          markTextNode(x.node, lo, hi - lo);
        } else x.node.classList.add('search-hit');
      });
      tintKanji(rubies);
      return true;
    }
    // A kanji row already shows its readings (スイ みず), so a romaji hit
    // marks the reading it spells rather than adding the romaji as another
    // line -- "mizu" tints みず. Falls back to the romaji line when no
    // reading matches or readings are hidden.
    function markKanjiReadings(row, q) {
      const el = row.classList.contains('kanji-tile') && row.querySelector('.kanji-readings');
      const kr = window.RaumeStudy.kanaRomaji;
      if (!el || !kr || document.body.classList.contains('hide-furigana')) return false;
      const qx = expandMacronsForSearch(q);
      let any = false;
      [...el.children].map(c => c.textContent).join('・').split('・').filter(Boolean).forEach(r => {
        if (!expandMacronsForSearch(kr.toRomaji(r).toLowerCase()).includes(qx)) return;
        highlightCell(el, r.toLowerCase());
        any = true;
      });
      return any;
    }
    // The romaji reveal is content: attr(...) (css/site.css), with no text
    // to wrap in a <mark> -- so a match there swaps it for a real line of the
    // same reading with just the matched run marked, like any other hit.
    // The query was compared macron-expanded (ō -> oo), so each stored
    // letter is mapped to its run in that spelling to find the run to mark.
    function markRomaji(jpword, q) {
      const raw = jpword.dataset.romaji || '';
      const qx = expandMacronsForSearch(q);
      const starts = [];
      let x = '';
      for (const ch of raw) { starts.push(x.length); x += expandMacronsForSearch(ch.toLowerCase()); }
      starts.push(x.length);
      const rawAt = i => { let k = 0; while (starts[k + 1] <= i) k++; return k; };
      const line = document.createElement('span');
      line.className = 'jp-romaji-line';
      let from = 0, done = 0, at;
      while (qx && (at = x.indexOf(qx, from)) !== -1) {
        const lo = rawAt(at), hi = rawAt(at + qx.length - 1) + 1;
        if (lo > done) line.appendChild(document.createTextNode(raw.slice(done, lo)));
        const mark = document.createElement('mark');
        mark.className = 'search-hit';
        mark.textContent = raw.slice(lo, hi);
        line.appendChild(mark);
        done = hi; from = at + qx.length;
      }
      if (done < raw.length) line.appendChild(document.createTextNode(raw.slice(done)));
      jpword.appendChild(line);
      jpword.classList.add('jp-romaji-hit');
    }

    function byOriginalIndex(a, b) { return Number(a.dataset.originalIndex) - Number(b.dataset.originalIndex); }
    // Moves nodes only when their order actually differs: re-appending
    // hundreds of rows (and every section) on each keystroke forced the
    // browser to redo the whole page's layout even when nothing moved.
    function sameOrder(a, b) {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
      return true;
    }
    function placeInOrder(parent, nodes, current) {
      if (!sameOrder(current, nodes)) nodes.forEach(n => parent.appendChild(n));
    }
    function restoreOrder(tbody) {
      const now = [...tbody.rows];
      placeInOrder(tbody, now.slice().sort(byOriginalIndex), now);
      // A table in groups is back in them, so no column reads as sorted.
      const table = tbody.closest('table');
      if (table && table.classList.contains('is-sorted')) vocab.unsortTable(table);
    }

    // What a query is matched as: as typed, folded romaji, kana, the
    // singular of an English plural -- shared by the reference search and
    // a table's own search (tableSearch).
    function normQuery(raw) {
      // An iPhone keyboard types a curly apostrophe (o’clock); the tables use '.
      return window.RaumeStudy.kanaRomaji.foldWidth(raw).trim().replace(/[‘’ʼ`´]/g, "'").toLowerCase();
    }
    function queryParts(mq) {
      const kr = window.RaumeStudy.kanaRomaji;
      const latin = /^[a-z0-9 '\-āīūēōâîûêô~]+$/.test(mq);
      const qx = {
        expanded: expandMacronsForSearch(mq),
        // Folded romaji, from three letters on (one or two letters folded
        // would match far too much).
        folded: latin && mq.replace(/[\s'-]/g, '').length >= 3 ? kr.foldRomaji(mq) : '',
        // Folding changed more than case, breaks and macrons (see rankRow).
        foldedWhole: latin && kr.foldRomaji(mq) !== mq.replace(/[\s'-]/g, '')
          .replace(/[āâ]/g, 'a').replace(/[īî]/g, 'i').replace(/[ūû]/g, 'u').replace(/[ēê]/g, 'e').replace(/[ōô]/g, 'o'),
        kana: /[\u3040-\u30ff]/.test(mq) ? toHiragana(mq) : '',
        // "bananas" / "a banana" -> "banana", tried on the English only
        // when the query as typed finds nothing there.
        singular: latin ? window.RaumeStudy.shared.singularEnglish(mq) : ''
      };
      if (qx.singular === mq) qx.singular = '';
      else if (qx.singular) { warmIndex(); if (englishMeanings.has(mq)) qx.singular = ''; }
      // A single Latin letter only matches words that start with it: "t"
      // appearing anywhere matches most of the page, which is noise to read
      // and hundreds of rows to lay out on a phone. One kana or kanji (水)
      // still matches anywhere -- it's a real search on its own.
      const prefixOnly = mq.length === 1 && /[a-z0-9]/.test(mq);
      return { qx, prefixOnly };
    }

    let preSearch = null;
    let lastSearchRows = 0;
    let lastQuery = '';
    function runSearch(typed) {
      const q = normQuery(input.value);
      // "n4" in the query, as a word of its own, is a level token ("n0":
      // words not on the JLPT lists): results
      // are that JLPT level's rows -- every one of them on its own ("n5"),
      // or the ones matching the rest ("n5 eat"). mq is the rest, the text
      // actually matched; q still decides whether a search is running.
      const tok = q.match(/(?:^|\s)n([0-5])(?=\s|$)/);
      const lvTok = tok ? tok[1] : '';
      const mq = lvTok ? q.replace(tok[0], ' ').trim() : q;
      // Options › Level narrows results the same way; a typed token wins.
      const lvSet = lvTok ? [lvTok] : (document.body.dataset.jlptFilter || '').split(',').filter(Boolean);
      box.classList.toggle('has-value', Boolean(q));
      const wasSearching = document.body.classList.contains('is-searching');
      document.body.classList.toggle('is-searching', Boolean(q));
      if (q && !wasSearching) {
        // Searching from a table's screen searches every table, from the list.
        if (vocab.leaveTableScreen) vocab.leaveTableScreen();
        // Search opens every table it matches in; clearing it puts back the
        // tables I had open -- leaving thirty tables open was both a
        // different page from the one I left and a long one to lay out.
        preSearch = {
          open: new Set(sections.filter(s => !s.classList.contains('collapsed'))),
          expandAll: document.body.classList.contains('expand-all-mode'),
          y: window.scrollY || 0
        };
      }
      const activeSection = document.body.dataset.activeSection || 'vocabulary';
      let totalRows = 0, totalTables = 0;
      const sectionOrder = [];
      const { qx, prefixOnly } = queryParts(mq);
      const hide = { japanese: isHidden('japanese'), furigana: isHidden('furigana'), english: isHidden('english') };

      highlighted.forEach(clearHighlights);
      // The "Also in" lines are this search's; each search writes its own.
      vocabHost.querySelectorAll('.search-also').forEach(el => {
        el.parentElement.classList.remove('has-also'); el.remove();
      });
      const alsoRows = new Set();
      highlighted.clear();

      // Category sub-headings + the per-section table-index dropdown are
      // noise while results span every section.
      headings.forEach(h => {
        h.classList.toggle('search-hidden', Boolean(q));
        if (!q) h.classList.toggle('page-hidden', h.dataset.section !== activeSection);
      });
      // Tables stays in the bar, dimmed: results span every section, so
      // there's no one section to jump in -- but a bar that drops a button
      // and widens its field on the first letter typed jumps under the thumb.
      const tableIndexEl = document.getElementById('tableIndex');
      if (tableIndexEl) {
        const trigger = tableIndexEl.querySelector('.tindex-trigger');
        if (trigger) trigger.disabled = Boolean(q);
        if (q) closeTableIndexMenu();
        else tableIndexEl.querySelectorAll('.tindex-panel').forEach(p => p.classList.toggle('page-hidden', p.dataset.section !== activeSection));
      }
      // Expand all and Print are meaningless with search results (already
      // all open, and Print sets out whole tables); Customise stays.
      document.querySelectorAll('.expand-bar .opt-browse').forEach(r => r.classList.toggle('search-hidden', Boolean(q)));
      if (q) document.body.classList.remove('expand-all-mode');

      // A word in raume's tables and again in a class table (which
      // holds every word that class taught) turns up once: raume's
      // row, then the first table of my own it's in. raume's tables are
      // searched first so theirs is the one kept; a raume table I hid, or
      // a level filtered out, leaves the class row showing.
      // Everything is ranked from the data first; only then are the tables
      // with a match built and shown, best first (showResults).
      const seen = new Map();
      const passOrder = sections.map((section, originalIndex) => ({ section, originalIndex }))
        .sort((a, b) => isOwnTable(a.section) - isOwnTable(b.section) || a.originalIndex - b.originalIndex);
      passOrder.forEach(({ section, originalIndex }) => {
        const tbody = section.querySelector('tbody');
        if (!q) {
          [...tbody.rows].forEach(row => row.classList.remove('search-hidden'));
          restoreOrder(tbody);
          if (preSearch) {
            if (preSearch.open.has(section)) expandSection(section); else collapseSection(section);
          }
          section.classList.remove('search-hidden');
          section.classList.toggle('page-hidden', section.dataset.section !== activeSection);
          sectionOrder.push({ section, rank: Infinity, originalIndex });
          return;
        }
        // A table the reader hid never turns up in results either.
        const userHidden = section.classList.contains('user-hidden');
        const own = isOwnTable(section);
        // A table's whole name finds the whole table, in any case, its
        // words all showing, even those raume's tables also have.
        // Only the whole name: "adjective" is a word, not the Adjectives table.
        const titleEl = section.querySelector('.section-title-text');
        const title = titleEl ? titleEl.textContent.trim().toLowerCase() : '';
        const named = !!mq && title === mq;
        const results = vocab.tableRows(section.dataset.table).map((data, index) => {
          const info = infoFor(data);
          let hit = userHidden || (lvSet.length && lvSet.indexOf(info.level) === -1) ? { rank: null }
            : mq ? rankRow(info, mq, qx, prefixOnly, hide) : { rank: 0 };
          if (named && hit.rank === null && hit.romajiHits) hit = Object.assign(hit, { rank: 4 });
          const r = { data, index, hit, tr: null, section };
          const kept = hit.rank !== null && !named ? repeatOf(info, seen, own, r) : null;
          if (kept) {
            hit.rank = null;
            const name = section.querySelector('.section-title-text');
            if (name && kept.also.indexOf(name.textContent) === -1) kept.also.push(name.textContent);
            alsoRows.add(kept);
          }
          return r;
        });
        const matches = results.filter(r => r.hit.rank !== null);
        let best = null;
        matches.forEach(r => { if (best === null || r.hit.rank < best) best = r.hit.rank; });
        if (matches.length) { totalTables++; totalRows += matches.length; }
        // A sentence table (Everyday Sentences, or one of my own) follows the
        // word tables: "beer" finds the word first, then sentences using it.
        sectionOrder.push({ section, rank: best === null ? Infinity : best, originalIndex, sentences: !!section.querySelector('table.vocab-sentences'), results, matches });
      });
      // Results start at the top, best match first, as iOS lists them;
      // clearing the search puts the page back where I was.
      let backToY = -1;
      if (!q && preSearch) {
        document.body.classList.toggle('expand-all-mode', preSearch.expandAll);
        syncExpandAllBtn();
        backToY = preSearch.y;
        preSearch = null;
      }
      // Nothing found gets iOS's empty state, centred where the tables were
      // -- what I searched for and what else I could try -- not a small
      // count line that reads like a result.
      count.textContent = !q || !totalRows ? ''
        : totalRows + ' matching row' + (totalRows === 1 ? '' : 's') + ' · ' + totalTables + ' table' + (totalTables === 1 ? '' : 's');
      const empty = document.getElementById('searchEmpty');
      if (empty) {
        empty.hidden = !q || !!totalRows;
        if (!empty.hidden) document.getElementById('searchEmptyTitle').textContent = 'No Results for “' + input.value.trim() + '”';
      }
      lastSearchRows = totalRows;
      syncRecents();

      // The best match overall should be first on the page; ties keep table order.
      const children = [...vocabHost.children];
      const gen = ++searchGen;
      if (q) {
        // Tables with no match go last, behind every result: left between
        // two results (a word table and a sentence table), they split one
        // grouped card into two rounded ones sitting flush.
        const unmatched = s => s.rank === Infinity ? 1 : 0;
        sectionOrder.sort((a, b) => (unmatched(a) - unmatched(b)) || (a.sentences - b.sentences) || a.rank - b.rank || a.originalIndex - b.originalIndex);
        placeInOrder(vocabHost, sectionOrder.map(s => s.section), children.filter(el => el.classList.contains('table-section')));
        showInTurn(sectionOrder, { gen, mq, alsoRows, budget: typed ? 10 : Infinity });
        if (q !== lastQuery) window.scrollTo(0, 0);
      } else {
        placeInOrder(vocabHost, vocabOrder, children);
        searchShown();
        if (backToY >= 0) window.scrollTo(0, backToY);
      }
      lastQuery = q;
    }
    // Building a table never opened is most of a search's cost (one
    // letter opens ~45 of them, ~300 ms). Typed, the tables are built best
    // first within a frame's budget and the rest over the next frames,
    // below the ones already on screen, so nothing above them moves. A
    // newer search stops an unfinished one.
    let searchGen = 0;
    function showInTurn(queue, job) {
      const t0 = performance.now();
      let i = 0;
      for (; i < queue.length; i++) {
        const s = queue[i];
        if (s.matches.length && s.section.classList.contains('rows-pending') && performance.now() - t0 > job.budget) break;
        showResults(s, job);
      }
      const rest = queue.slice(i);
      // Unbuilt and not shown yet: no empty card in the results meanwhile.
      rest.forEach(s => s.section.classList.add('search-hidden'));
      searchShown();
      if (!rest.length) return;
      afterPaint(function () { if (job.gen === searchGen) showInTurn(rest, job); });
    }
    function afterPaint(fn) {
      let done = false;
      const once = function () { if (!done) { done = true; fn(); } };
      requestAnimationFrame(function () { setTimeout(once, 0); });
      setTimeout(once, 100);
    }
    function showResults(s, job) {
      const section = s.section, tbody = section.querySelector('tbody');
      if (s.matches.length) {
        // Only a table with a match is built, then its rows are matched
        // back to the results by id, in order.
        vocab.ensureRows(section);
        const byId = new Map();
        [...tbody.rows].sort(byOriginalIndex).forEach(tr => {
          const k = tr.dataset.vocabId || '';
          if (!byId.has(k)) byId.set(k, []);
          byId.get(k).push(tr);
        });
        s.results.forEach(r => { const list = byId.get(r.data.id || ''); r.tr = list && list.length ? list.shift() : null; });
      }
      const ranked = [], shown = new Set();
      s.matches.forEach(r => {
        if (!r.tr) return;
        shown.add(r.tr);
        ranked.push({ row: r.tr, rank: r.hit.rank, index: r.index });
        if (job.mq) highlightRow(r.tr, r.hit, job.mq);
      });
      [...tbody.rows].forEach(tr => tr.classList.toggle('search-hidden', !shown.has(tr)));
      ranked.sort((a, b) => a.rank - b.rank || a.index - b.index);
      placeInOrder(tbody, ranked.map(r => r.row), [...tbody.rows].filter(row => !row.classList.contains('search-hidden')));
      section.classList.remove('page-hidden');
      section.classList.toggle('search-hidden', shown.size === 0);
      if (shown.size) expandSection(section);
      // The row kept for a word names the tables of mine it stands for, under
      // its meaning: the repeat is gone from the results, not from raume.
      job.alsoRows.forEach(k => {
        if (k.row.section !== section) return;
        const cell = k.row.tr && k.row.tr.querySelector('.meaning-cell');
        if (!cell) return;
        const line = document.createElement('span');
        line.className = 'search-also';
        line.textContent = 'Also in: ' + k.also.join(', ');
        cell.classList.add('has-also');
        cell.appendChild(line);
      });
    }
    // What hangs off the rows on screen, once they've changed.
    function searchShown() {
      if (vocab.updatePoliteVisibility) vocab.updatePoliteVisibility();
      if (!document.body.classList.contains('is-searching') && vocab.syncTableIndexActive) vocab.syncTableIndexActive();
    }
    vocab.refreshSearch = function () { if (input.value.trim()) runSearch(); };
    // A table's own search (its screen's field): the same matching as the
    // reference search, but it only narrows this table's rows, in their
    // own order, and marks the hits. Returns how many rows match, or -1
    // with nothing typed. Rows are matched to the data by id, as
    // showResults does.
    vocab.tableSearch = function (section, raw) {
      const tbody = section.querySelector('tbody');
      highlighted.forEach(tr => { if (section.contains(tr) || !tr.isConnected) { clearHighlights(tr); highlighted.delete(tr); } });
      const mq = normQuery(raw || '');
      if (!mq) {
        tbody.querySelectorAll('tr.tsearch-out').forEach(tr => tr.classList.remove('tsearch-out'));
        return -1;
      }
      const { qx, prefixOnly } = queryParts(mq);
      const hide = { japanese: isHidden('japanese'), furigana: isHidden('furigana'), english: isHidden('english') };
      const hits = new Map();
      vocab.tableRows(section.dataset.table).forEach(data => {
        const hit = rankRow(infoFor(data), mq, qx, prefixOnly, hide);
        if (hit.rank === null) return;
        const k = data.id || '';
        if (!hits.has(k)) hits.set(k, []);
        hits.get(k).push(hit);
      });
      let n = 0;
      [...tbody.rows].sort(byOriginalIndex).forEach(tr => {
        const list = hits.get(tr.dataset.vocabId || '');
        const hit = list && list.length ? list.shift() : null;
        tr.classList.toggle('tsearch-out', !hit);
        if (!hit) return;
        highlightRow(tr, hit, mq);
        if (!tr.matches('.row-hidden, .level-out')) n++;
      });
      return n;
    };
    vocab.clearSearchQuery = function () {
      if (input.value) { input.value = ''; runSearch(); }
    };
    // The `/` shortcut needs a vocabulary section on screen -- search only
    // lives there.
    vocab.focusSearch = function () {
      // On a table's screen, / searches that table.
      const own = screenSection && screenSection.querySelector('.tscreen-search input');
      if (own && document.body.classList.contains('table-screen')) { own.focus(); return; }
      if (document.body.dataset.activePage === 'flashcards') showSection('vocabulary');
      input.scrollIntoView({ block: 'nearest' });
      input.focus();
    };

    // Typing: let the letter paint first, then search -- and when keys come
    // faster than a search runs, only search for the latest text. A
    // scripted input event (not typed) still searches at once. A hidden tab
    // pauses animation frames, so a plain timer backs the frame up.
    let searchQueued = false;
    function queuedSearch() {
      if (!searchQueued) return;
      searchQueued = false;
      runSearch(true);
    }
    input.addEventListener('input', function (event) {
      if (!event.isTrusted) { runSearch(); return; }
      if (searchQueued) return;
      searchQueued = true;
      requestAnimationFrame(function () { setTimeout(queuedSearch, 0); });
      setTimeout(queuedSearch, 100);
    });
    document.getElementById('clearSearch').addEventListener('click', function () {
      input.value = ''; runSearch(); input.focus();
    });
    // Recent searches, as in iOS search: focusing the empty field lists the
    // last few lookups under it, each removable, with Clear for all of
    // them. A query is kept once it was really used -- Enter, a tap on a
    // result, or leaving the field -- and only if it found something, so
    // the half-typed text on the way to it never lands in the list. This
    // device only: it's a convenience, not part of my study record.
    const RECENTS_KEY = 'raume-recent-searches';
    const RECENTS_MAX = 8;
    const recentsEl = document.getElementById('searchRecents');
    function readRecents() {
      try {
        const list = JSON.parse(localStorage.getItem(RECENTS_KEY) || '[]');
        return Array.isArray(list) ? list.filter(s => typeof s === 'string' && s).slice(0, RECENTS_MAX) : [];
      } catch (e) { return []; }
    }
    function writeRecents(list) {
      try {
        if (list.length) localStorage.setItem(RECENTS_KEY, JSON.stringify(list));
        else localStorage.removeItem(RECENTS_KEY);
      } catch (e) {}
    }
    function rememberSearch() {
      const q = input.value.trim();
      if (!q || !lastSearchRows) return;
      const key = q.toLowerCase();
      writeRecents([q].concat(readRecents().filter(s => s.toLowerCase() !== key)).slice(0, RECENTS_MAX));
    }
    function renderRecents(list) {
      const esc = window.RaumeStudy.shared.escapeHtml;
      recentsEl.innerHTML =
        '<div class="recents-head"><h3 class="recents-title" id="recentsTitle">Recent</h3>' +
        '<button type="button" class="recents-clear">Clear</button></div>' +
        '<ul class="recents-list" aria-labelledby="recentsTitle">' + list.map(function (s, i) {
          return '<li class="recents-row">' +
            '<button type="button" class="recents-go" data-i="' + i + '">' +
              '<svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M12.2 12.2 16 16"/></svg>' +
              '<span class="recents-q">' + esc(s) + '</span></button>' +
            '<button type="button" class="recents-remove" data-i="' + i + '" aria-label="Remove ' + esc(s) + '">' +
              '<svg viewBox="0 0 18 18" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M4 4l10 10M14 4 4 14"/></svg></button>' +
          '</li>';
        }).join('') + '</ul>';
    }
    function hideRecents() {
      if (!recentsEl || recentsEl.hidden) return;
      recentsEl.hidden = true;
      recentsEl.closest('.vocab-toolbar').classList.remove('recents-open');
    }
    function syncRecents() {
      if (!recentsEl) return;
      const list = input.value.trim() || document.activeElement !== input ? [] : readRecents();
      if (!list.length) { hideRecents(); return; }
      renderRecents(list);
      recentsEl.hidden = false;
      recentsEl.closest('.vocab-toolbar').classList.add('recents-open');
    }
    if (recentsEl) {
      // Keep the field focused (and a phone keyboard up) through a tap on
      // the list; a recent itself then puts the keyboard away to show results.
      recentsEl.addEventListener('mousedown', function (event) { event.preventDefault(); });
      recentsEl.addEventListener('click', function (event) {
        const list = readRecents();
        const go = event.target.closest('.recents-go');
        const remove = event.target.closest('.recents-remove');
        if (go) {
          input.value = list[Number(go.dataset.i)] || '';
          hideRecents();
          runSearch();
          input.blur();
        } else if (remove) {
          list.splice(Number(remove.dataset.i), 1);
          writeRecents(list);
          input.focus();
          syncRecents();
        } else if (event.target.closest('.recents-clear')) {
          writeRecents([]);
          input.focus();
          hideRecents();
        }
      });
      recentsEl.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') { input.focus(); hideRecents(); }
      });
      // Focus leaving both the field and the list closes it (Tab moves from
      // one into the other without closing).
      const closeIfFocusLeft = function () {
        setTimeout(function () {
          const a = document.activeElement;
          if (a !== input && !recentsEl.contains(a)) hideRecents();
        }, 0);
      };
      recentsEl.addEventListener('focusout', closeIfFocusLeft);
      input.addEventListener('focusout', closeIfFocusLeft);
      input.addEventListener('focus', syncRecents);
    }
    // Kept only once used -- Return, or a tap on a result -- as iOS does:
    // leaving the field (a tab, a scroll that drops the keyboard) mid-word
    // used to save half-typed queries like "on".
    vocabHost.addEventListener('click', function () {
      if (document.body.classList.contains('is-searching')) rememberSearch();
    });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        if (searchQueued) queuedSearch();
        rememberSearch();
        const first = document.querySelector('.table-section:not(.search-hidden) tbody tr:not(.search-hidden)');
        if (first) first.scrollIntoView({ block: 'center' });
      } else if (event.key === 'Escape') {
        input.value = ''; runSearch(); input.blur();
      }
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === '/' && !/input|textarea|select/i.test(document.activeElement.tagName)) {
        event.preventDefault();
        if (vocab.focusSearch) vocab.focusSearch();
      }
    });

    // A hidden column keeps its width and rules (CSS just makes its tbody
    // text transparent -- the header label stays put and visible, so this
    // keeps the accessible state in step -- aria-hidden on the tbody cells
    // / the furigana, not the header (still meaningful on its own); the
    // sort control disables regardless, since sorting by hidden content
    // isn't useful even though the header's still visible -- and reflects
    // each Options switch's state (on = showing).
    function applyColVisibility() {
      document.querySelectorAll('.opt-switch input[data-col]').forEach(b => {
        b.checked = !isHidden(b.dataset.col);
      });
      updateOptionsDot();
      document.querySelectorAll('.vocab').forEach(applyColAria);
    }
    function applyColAria(table) {
      Object.keys(COL_INDEX).forEach(function (key) {
        const col = COL_INDEX[key], hide = isHidden(key);
        table.querySelectorAll('tbody td:nth-child(' + col + ')').forEach(function (cell) {
          if (hide) cell.setAttribute('aria-hidden', 'true'); else cell.removeAttribute('aria-hidden');
        });
        const th = table.querySelector('thead th:nth-child(' + col + ')');
        const sortBtn = th && th.querySelector('.sort-button');
        if (sortBtn) sortBtn.disabled = hide;
      });
      const furiHidden = isHidden('furigana') || isHidden('japanese');
      table.querySelectorAll('.furigana').forEach(function (rt) {
        if (furiHidden) rt.setAttribute('aria-hidden', 'true'); else rt.removeAttribute('aria-hidden');
      });
    }
    // A table built later (render.js ensureRows) starts in step too.
    if (vocab.onRowsBuilt) vocab.onRowsBuilt(function (section) {
      const table = section.querySelector('table.vocab');
      if (table && Object.keys(COL_INDEX).concat('furigana').some(isHidden)) applyColAria(table);
    });
    // Exposed so synthetic tables rendered outside this page (the Flashcards
    // Stats' Studied and Mastered lists) can sync their cells' aria-hidden to
    // the current column state.
    vocab.applyColVisibility = applyColVisibility;
    function toggleColumn(key) {
      const cls = 'hide-' + key;
      const willHide = !document.body.classList.contains(cls);
      // Never hide the last remaining column (furigana isn't a column, so it
      // doesn't count toward that).
      if (willHide && key in COL_INDEX && visibleColKeys().length <= 1) { applyColVisibility(); return; }
      document.body.classList.toggle(cls, willHide);
      // English off is off everywhere, so the two switches never disagree.
      if (key === 'english' && willHide && vocab.setSentenceEnglish) vocab.setSentenceEnglish(false);
      applyColVisibility();
      if (document.body.dataset.activePage !== 'flashcards') runSearch();
    }
    document.addEventListener('change', function (event) {
      const sw = event.target;
      if (sw.matches && sw.matches('.opt-switch input[data-col]')) toggleColumn(sw.dataset.col);
    });
  });

  // A shape-view table's Calendar | List (Grid | List) switch
  // (js/vocab/render.js calendarCell, countersCell, clockCell,
  // kosoadoCell, directionsCell). The calendar reads in date order, so coming back to it
  // from a list sorted 31st → 1st puts the rows back in order first.
  function setTableView(section, view) {
    if (!section) return;
    const shape = view !== 'list';
    if (shape) {
      const sort = section.querySelector('.sort-button.active');
      if (sort && sort.dataset.sortDir === 'desc') vocab.sortTableFromButton(sort);
    }
    section.classList.toggle('view-shape', shape);
    section.querySelectorAll('.view-seg button').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.view === view));
    });
    vocab.storeTableView(section.dataset.table, view);
  }

  // CSP-safe delegated event wiring for the generated vocabulary controls.
  document.addEventListener('DOMContentLoaded', function () {
    document.addEventListener('click', function (event) {
      const t = event.target;
      if (!t || !t.closest) return;
      if (!t.closest('.section-menu')) closeSectionMenus();
      let el;
      if ((el = t.closest('.section-menu-btn, .print-menu-btn'))) {
        event.stopPropagation();
        const list = el.parentElement.querySelector('.section-menu-list');
        const willOpen = list.hidden;
        closeSectionMenus();
        list.hidden = !willOpen;
        if (willOpen) openMenuList = list;
        el.setAttribute('aria-expanded', String(willOpen));
        const section = el.closest('.table-section');
        if (section) section.classList.toggle('menu-open', willOpen);
        if (willOpen) syncTableViewItems(list);
        return;
      }
      if ((el = t.closest('.tview-item'))) {
        // A table screen's ⋯ tick flips the Options switch it names; the
        // menu stays open so several can be set in one go.
        event.stopPropagation();
        const sw = tableViewSwitch(el.dataset.tview, el.closest('.table-section'));
        // A change event, not click(): a click would bubble here from the
        // Options sheet and close this menu.
        if (sw) { sw.checked = !sw.checked; sw.dispatchEvent(new Event('change', { bubbles: true })); }
        syncTableViewItems(el.parentElement);
        return;
      }
      if ((el = t.closest('.section-toggle'))) {
        toggleSection(el.closest('.table-section'));
      } else if ((el = t.closest('.print-one'))) {
        event.stopPropagation();
        closeSectionMenus();
        printScope(el.closest('.table-section').dataset.table);
      } else if ((el = t.closest('.print-scope'))) {
        event.stopPropagation();
        closeSectionMenus();
        closeOptionsSheet();
        printScope(el.dataset.scope);
      } else if ((el = t.closest('.view-seg button'))) {
        event.stopPropagation();
        setTableView(el.closest('.table-section'), el.dataset.view);
      } else if ((el = t.closest('.fam-seg button'))) {
        // Family's My family | Someone's family: every person flips side.
        event.stopPropagation();
        const section = el.closest('.table-section');
        section.dataset.fam = el.dataset.fam;
        el.parentNode.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(b === el)); });
      } else if ((el = t.closest('.shape-btn'))) {
        // A day in the calendar, a counter's tile, an hour on the clock, a
        // minute, a こそあど word, a position, a person: plays it and
        // shows its romaji; the second tap only hides the romaji again. On
        // the clock it also turns the hands to the tapped hour's o'clock.
        event.stopPropagation();
        el.classList.toggle('shape-on');
        const dial = el.closest('tbody');
        if (el.dataset.hour) { dial.dataset.hour = el.dataset.hour; delete dial.dataset.minute; }
        if (el.classList.contains('shape-on')) window.RaumeStudy.shared.speech.speak(el.dataset.jpSpeak);
      } else if ((el = t.closest('.jp-speak-btn'))) {
        event.stopPropagation();
        window.RaumeStudy.shared.speech.speak(el.dataset.jpSpeak);
      } else if ((el = t.closest('.show-all-rows'))) {
        event.stopPropagation();
        const section = el.closest('.table-section');
        // Every hidden id behind these rows -- a row may be hidden by its
        // copy in another table.
        const tc = window.RaumeStudy.tableCustom, fc = window.RaumeStudy.flashcards;
        const index = fc && fc.vocabIndex && fc.vocabIndex.getVocabIndex ? fc.vocabIndex.getVocabIndex() : {};
        const keyOf = function (id) { return index[id] ? index[id].wordKey : id; };
        const keys = {};
        section.querySelectorAll('tbody tr.row-hidden').forEach(function (row) { keys[keyOf(row.dataset.vocabId)] = true; });
        if (tc) tc.setWordsHidden(tc.hiddenWordIds().filter(function (id) { return keys[keyOf(id)]; }), false);
      } else if ((el = t.closest('.sort-button'))) {
        event.stopPropagation();
        vocab.sortTableFromButton(el);
      } else if ((el = t.closest('.hide-table-btn'))) {
        event.stopPropagation();
        closeSectionMenus();
        const tc = window.RaumeStudy.tableCustom, hideId = el.dataset.hideTable;
        if (tc) {
          if (screenSection && screenSection.dataset.table === hideId) screenBack();
          tc.setHidden(hideId, true); // onChange -> reflow
          window.RaumeStudy.shared.undoToast({
            message: 'Table hidden',
            onUndo: function () { tc.setHidden(hideId, false); }
          });
        }
      } else if (t.closest('.table-study-btn') || t.closest('.section-menu-list .section-icon-btn')) {
        closeSectionMenus();
      }
    });
    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      const open = openMenuList;
      if (!open) return;
      const btn = open.parentElement.querySelector('.section-menu-btn, .print-menu-btn');
      closeSectionMenus();
      if (btn) btn.focus({ preventScroll: true });
    });

    // Top navigation -- rendered once by render.js, never rebuilt.
    document.querySelectorAll('#siteNav .site-nav-link').forEach(function (link) {
      link.addEventListener('click', function (event) {
        event.preventDefault();
        if (link.classList.contains('active') && window.RaumeStudy.shared.scrollToTopFirst()) return;
        if (link.dataset.page === 'flashcards') { if (vocab.showFlashcardsPage) vocab.showFlashcardsPage(); }
        else if (link.dataset.page === 'notes') vocab.showNotesPage(); // from a note: back to the list
        else if (link.dataset.section) showSection(link.dataset.section);
      });
    });
    const wordmark = document.querySelector('.wordmark');
    if (wordmark) {
      wordmark.addEventListener('click', function (event) { event.preventDefault(); showSection('vocabulary'); });
    }
    const helpToggle = document.getElementById('helpToggle');
    if (helpToggle) {
      helpToggle.addEventListener('click', function () {
        if (document.body.dataset.activePage === 'help') vocab.leaveUtilityPage();
        // On Practice, Help opens at Reviewing.
        else vocab.showHelpPage({ topic: document.body.dataset.activePage === 'flashcards' ? 'reviewing' : null });
      });
    }
    // Sign-in status lives in the masthead so it's visible everywhere, not
    // just on the Flashcards page where the actual sign-in form is; its
    // signed-in/guest state is set by js/flashcards/bootstrap.js once auth
    // resolves (this file loads before flashcards, so it can only wire the
    // click, not know the state yet).
    // Account: the masthead button opens the account menu (wired with the
    // theme code below); its Account row goes to the Flashcards page, and
    // for a guest straight to its sign-in screen (flashcards.openAccount) --
    // otherwise a guest lands on the dashboard they're already on and
    // nothing seems to happen.
    // A guest's Sign in opens a sheet over this screen; signed in, Account
    // goes to Practice.
    function openAccount() {
      const fc = window.RaumeStudy.flashcards;
      if (fc && fc.openSignIn && fc.openSignIn()) return;
      if (vocab.showFlashcardsPage) vocab.showFlashcardsPage();
      if (fc && fc.openAccount) fc.openAccount();
    }
    const accountToggle = document.getElementById('accountToggle');
    const phoneWidth = window.matchMedia ? window.matchMedia('(max-width: 640px)') : null;
    if (accountToggle) {
      accountToggle.addEventListener('click', function () { if (vocab.toggleAccountMenu) vocab.toggleAccountMenu(); });
    }

    // Table-index dropdown -- rendered once. The trigger opens/closes the
    // menu; picking a table jumps to it and closes; outside-click / Esc
    // close it. The menu's `.current` mark tracks whichever table is in view
    // as I scroll; the trigger always reads "Tables" -- a bar button that
    // renamed itself as I scrolled changed width under my thumb, and an
    // open table's own title already pins under the bar.
    const tableIndex = document.getElementById('tableIndex');
    // Every table link in the visible panel -- the directory shows them all,
    // so keyboard nav walks the whole list.
    function tindexItems() { return [...document.querySelectorAll('#tindexMenu .tindex-panel:not(.page-hidden) a[data-target]')]; }
    function openTindexMenu() {
      const menu = document.getElementById('tindexMenu');
      closeSectionMenus();
      closeOptionsSheet();
      syncTableIndexNow(pendingForceId);
      menu.hidden = false;
      document.querySelector('.tindex-trigger').setAttribute('aria-expanded', 'true');
      // Same lift as the Options sheet: the menu lives in the sticky bar, so
      // the bar rises above the tab bar while it's open.
      document.querySelector('.vocab-toolbar').classList.add('tindex-open');
      const items = tindexItems();
      const target = items.find(a => a.classList.contains('current')) || items[0];
      if (target) requestAnimationFrame(() => target.focus({ preventScroll: true }));
    }
    if (tableIndex) {
      tableIndex.addEventListener('click', function (event) {
        const trigger = event.target.closest('.tindex-trigger');
        if (trigger) {
          if (document.getElementById('tindexMenu').hidden) openTindexMenu();
          else closeTableIndexMenu();
          return;
        }
        // The mobile bottom-sheet scrim.
        if (event.target.closest('.tindex-scrim')) { closeTableIndexMenu(); return; }
        const link = event.target.closest('a[data-target]');
        if (!link) return;
        event.preventDefault();
        closeTableIndexMenu();
        goToTable(link.dataset.target);
        const t = document.querySelector('.tindex-trigger');
        if (t) t.focus({ preventScroll: true });
      });
      // Arrow-key navigation once the menu is open.
      tableIndex.addEventListener('keydown', function (event) {
        const menu = document.getElementById('tindexMenu');
        if (menu.hidden) return;
        const items = tindexItems();
        const i = items.indexOf(document.activeElement);
        if (event.key === 'ArrowDown') { event.preventDefault(); (items[i + 1] || items[0]).focus(); }
        else if (event.key === 'ArrowUp') { event.preventDefault(); (items[i - 1] || items[items.length - 1]).focus(); }
        else if (event.key === 'Home') { event.preventDefault(); items[0] && items[0].focus(); }
        else if (event.key === 'End') { event.preventDefault(); items[items.length - 1] && items[items.length - 1].focus(); }
        else if (event.key === 'Tab') { closeTableIndexMenu(); }
      });
    }
    document.addEventListener('click', function (event) {
      if (!event.target.closest || !event.target.closest('#tableIndex')) closeTableIndexMenu();
    });
    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      const menu = document.getElementById('tindexMenu');
      if (menu && !menu.hidden) {
        closeTableIndexMenu();
        const t = document.querySelector('.tindex-trigger');
        if (t) t.focus({ preventScroll: true });
      }
    });
    // The mark only shows in the open menu, so while it's closed the call
    // just remembers its table and the menu works it out as it opens --
    // reading every table's offsetTop on each scroll forced a layout.
    let pendingForceId;
    vocab.syncTableIndexActive = function (forceId) {
      const menu = document.getElementById('tindexMenu');
      if (menu && menu.hidden) { pendingForceId = forceId; return; }
      syncTableIndexNow(forceId);
    };
    function syncTableIndexNow(forceId) {
      const panel = document.querySelector('#tableIndex .tindex-panel:not(.page-hidden)');
      if (!panel) return;
      const visible = [...document.querySelectorAll('#vocabulary .table-section:not(.page-hidden):not(.search-hidden)')];
      let current = visible[0];
      const y = window.scrollY + 118;
      for (const s of visible) if (s.offsetTop <= y) current = s;
      if (forceId) { const f = visible.find(s => s.dataset.table === String(forceId)); if (f) current = f; }
      panel.querySelectorAll('a[data-target]').forEach(function (a) {
        a.classList.toggle('current', !!current && a.dataset.target === current.dataset.table);
      });
    }
    window.addEventListener('scroll', function () {
      if (document.getElementById('vocabPage').hidden) return;
      if (document.getElementById('tableSearch').value.trim()) return;
      vocab.syncTableIndexActive();
    }, { passive: true });

    // Expand all / collapse all -- read a whole category (or section) straight
    // through, then snap back to every table closed. It lives in the Options
    // sheet; the sheet closes so the result is what I see.
    const expandAllBtn = document.getElementById('expandAllBtn');
    if (expandAllBtn) {
      expandAllBtn.addEventListener('click', function () {
        setExpandAll(!document.body.classList.contains('expand-all-mode'));
        closeOptionsSheet();
        const ob = document.getElementById('optionsBtn');
        if (ob) ob.focus({ preventScroll: true });
      });
    }

    // Options sheet: the button toggles it; the scrim (phone), an outside
    // click, Esc, or focus leaving it closes it. The switches inside stay open
    // so several can be flipped in one visit; Up/Down walks the visible rows.
    const optionsBtn = document.getElementById('optionsBtn');
    const optionsSheet = document.getElementById('optionsSheet');
    // A switch row is a <label>; its switch is what takes focus.
    function optionRows() {
      return [...optionsSheet.querySelectorAll('.opt-page:not([hidden]) .opt-row:not([hidden])')].map(r => r.querySelector('input') || r);
    }
    if (optionsBtn && optionsSheet) {
      optionsBtn.addEventListener('click', function () {
        if (optionsSheetOpen()) { closeOptionsSheet(); return; }
        closeTableIndexMenu();
        closeSectionMenus();
        setOptionsSheet(true);
        const rows = optionRows();
        if (rows[0]) rows[0].focus({ preventScroll: true });
      });
      document.getElementById('optionsScrim').addEventListener('click', closeOptionsSheet);
      optionsSheet.addEventListener('click', function (event) {
        const push = event.target.closest('.opt-push');
        if (push && push.id === 'customizeBtn') {
          // Leaves the sheet for a pushed screen.
          closeOptionsSheet();
          vocab.showCustomizePage();
        } else if (push) {
          showOptionsPage(push.dataset.push);
          const rows = optionRows();
          if (rows[0]) rows[0].focus({ preventScroll: true });
        } else if (event.target.closest('#optionsBack')) {
          const from = optionsSheet.querySelector('.opt-page:not([hidden])');
          showOptionsPage('main');
          const row = from && optionsSheet.querySelector('.opt-push[data-push="' + from.dataset.page + '"]');
          if (row) row.focus({ preventScroll: true });
        }
      });
      optionsSheet.addEventListener('keydown', function (event) {
        const rows = optionRows();
        const i = rows.indexOf(document.activeElement);
        if (event.key === 'ArrowDown') { event.preventDefault(); (rows[i + 1] || rows[0]).focus(); }
        else if (event.key === 'ArrowUp') { event.preventDefault(); (rows[i - 1] || rows[rows.length - 1]).focus(); }
      });
      optionsSheet.addEventListener('focusout', function (event) {
        const to = event.relatedTarget;
        if (to && !optionsSheet.contains(to) && to !== optionsBtn) closeOptionsSheet();
      });
      document.addEventListener('click', function (event) {
        if (optionsSheetOpen() && !event.target.closest('.options-sheet, .options-btn')) closeOptionsSheet();
      });
      document.addEventListener('keydown', function (event) {
        if (event.key !== 'Escape' || !optionsSheetOpen()) return;
        closeOptionsSheet();
        optionsBtn.focus({ preventScroll: true });
      });
    }

    // Light / dark / system theme. js/theme-init.js already set <html
    // data-theme + data-theme-choice> before paint; this wires the toggle
    // (a 3-way cycle: System -> Light -> Dark -> System), keeps "system"
    // following the OS live, and persists the choice.
    const THEME_KEY = 'raume-theme'; // see js/theme-init.js
    const THEME_ORDER = ['system', 'light', 'dark'];
    const THEME_LABEL = { system: 'System', light: 'Light', dark: 'Dark' };
    const themeToggle = document.getElementById('themeToggle');
    const darkMedia = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    function currentThemeChoice() {
      const c = document.documentElement.getAttribute('data-theme-choice');
      return c === 'light' || c === 'dark' ? c : 'system';
    }
    function applyThemeChoice(choice) {
      const resolved = choice === 'system' ? (darkMedia && darkMedia.matches ? 'dark' : 'light') : choice;
      document.documentElement.setAttribute('data-theme', resolved);
      document.documentElement.setAttribute('data-theme-choice', choice);
      // iOS reads a status-bar strip's colour once (.status-ground), so a
      // new theme needs new strips, or the clock keeps the old one behind it.
      document.querySelectorAll('.status-ground').forEach(function (el) { el.replaceWith(el.cloneNode()); });
      if (themeToggle) {
        const next = THEME_ORDER[(THEME_ORDER.indexOf(choice) + 1) % THEME_ORDER.length];
        themeToggle.setAttribute('aria-label', 'Theme: ' + THEME_LABEL[choice] + '. Switch to ' + THEME_LABEL[next] + '.');
        themeToggle.title = 'Theme: ' + THEME_LABEL[choice];
      }
      // The status-bar tint follows the masthead (--paper, the palette's own
      // in light) -- set on every theme-color meta so an explicit Light /
      // Dark wins over the OS setting.
      const paper = getComputedStyle(document.documentElement).getPropertyValue('--paper').trim();
      document.querySelectorAll('meta[name="theme-color"]').forEach(function (meta) {
        meta.setAttribute('content', paper || (resolved === 'dark' ? '#24252d' : '#ffffff'));
      });
      try {
        if (choice === 'system') localStorage.removeItem(THEME_KEY);
        else localStorage.setItem(THEME_KEY, choice);
      } catch (e) {}
      document.querySelectorAll('#accountMenu [data-theme-set]').forEach(function (b) {
        b.setAttribute('aria-checked', String(b.dataset.themeSet === choice));
      });
      const themeValue = document.querySelector('#accountMenu [data-theme-value]');
      if (themeValue) themeValue.textContent = THEME_LABEL[choice];
    }
    // The palette (Settings › Palette, views.js): the light mode's colours,
    // each set of values under its data-palette in css/site.css. Mist is the
    // default, kept as no key at all. A synced preference, so it follows me
    // to another device.
    const PALETTE_KEY = 'raume-palette'; // see js/theme-init.js
    const PALETTES = [
      ['mist', 'Mist'], ['washi', 'Washi'], ['sakura', 'Sakura'],
      ['matcha', 'Matcha'], ['indigo', 'Indigo'], ['sumi', 'Sumi']
    ];
    function knownPalette(id) { return PALETTES.some(function (p) { return p[0] === id; }) ? id : 'mist'; }
    function currentPalette() { return knownPalette(document.documentElement.getAttribute('data-palette')); }
    function showPalette(id) {
      if (id === 'mist') document.documentElement.removeAttribute('data-palette');
      else document.documentElement.setAttribute('data-palette', id);
      applyThemeChoice(currentThemeChoice()); // the status bar takes the new ground
    }
    vocab.palette = {
      list: PALETTES,
      get: currentPalette,
      set: function (id) {
        id = knownPalette(id);
        try { if (id === 'mist') localStorage.removeItem(PALETTE_KEY); else localStorage.setItem(PALETTE_KEY, id); } catch (e) {}
        showPalette(id);
      }
    };
    // Picked on another device (data-ops.js syncPrefs).
    document.addEventListener('raume:prefs-applied', function () {
      let id = null;
      try { id = localStorage.getItem(PALETTE_KEY); } catch (e) { return; }
      if (knownPalette(id) !== currentPalette()) showPalette(knownPalette(id));
    });
    // The wide window's sidebar hides and comes back, as iPadOS's does: one
    // glyph, beside the logo while it shows and at the page's top-leading
    // corner while it's hidden. Remembered on this device only.
    const sidebarToggle = document.getElementById('sidebarToggle');
    if (sidebarToggle) {
      const syncSidebar = function () {
        const hidden = document.documentElement.getAttribute('data-sidebar') === 'hidden';
        sidebarToggle.setAttribute('aria-label', hidden ? 'Show sidebar' : 'Hide sidebar');
        sidebarToggle.setAttribute('aria-expanded', String(!hidden));
      };
      syncSidebar();
      sidebarToggle.addEventListener('click', function () {
        const hide = document.documentElement.getAttribute('data-sidebar') !== 'hidden';
        if (hide) document.documentElement.setAttribute('data-sidebar', 'hidden');
        else document.documentElement.removeAttribute('data-sidebar');
        try { if (hide) localStorage.setItem('raume-sidebar', 'hidden'); else localStorage.removeItem('raume-sidebar'); } catch (e) {}
        syncSidebar();
      });
    }
    if (themeToggle) {
      applyThemeChoice(currentThemeChoice());
      themeToggle.addEventListener('click', function () {
        applyThemeChoice(THEME_ORDER[(THEME_ORDER.indexOf(currentThemeChoice()) + 1) % THEME_ORDER.length]);
      });
    }
    // The account menu (index.html #accountMenu): who I am and the sync
    // state (filled in by js/flashcards/bootstrap.js), Account, Support and
    // Sign out -- plus, on a phone, Customise / Help (the pages the
    // wider masthead's glyphs open), Practice settings while on Practice
    // (its title bar keeps no buttons there), and Appearance as one row with
    // its value, opening ticked System / Light / Dark rows under it, as an
    // iOS menu's inline submenu does; a pick applies at once and folds them
    // away, leaving the menu open. Closes on an outside tap or Escape.
    const accountMenu = document.getElementById('accountMenu');
    function setThemeChoices(open) {
      const row = accountMenu && accountMenu.querySelector('[data-theme-open]');
      const list = document.getElementById('accountMenuThemes');
      if (!row || !list) return;
      row.setAttribute('aria-expanded', String(open));
      list.hidden = !open;
    }
    function setAccountMenu(open) {
      if (!accountMenu) return;
      accountMenu.hidden = !open;
      setThemeChoices(false);
      if (accountToggle) accountToggle.setAttribute('aria-expanded', String(open));
      if (open) { const first = accountMenu.querySelector('.account-menu-item'); if (first) first.focus({ preventScroll: true }); }
    }
    // Practice's Settings, from the menu: on another pushed screen (Stats
    // open, Settings asked for) its title bar has no buttons, so go Back
    // first.
    function openPracticeScreen(tab) {
      const sel = '#flashcardsPage .fc-titlebar-btn[data-tab="' + tab + '"]';
      const pushedTitle = document.querySelector('#flashcardsPage .fc-titlebar-pushed h1');
      if (pushedTitle && pushedTitle.textContent.toLowerCase() === tab) return true;
      // Two Backs at most: a screen pushed from another pushed screen.
      for (let i = 0; i < 2 && !document.querySelector(sel); i++) {
        const back = document.getElementById('fcBack');
        if (!back) break;
        back.click();
      }
      const btn = document.querySelector(sel);
      if (btn) btn.click();
      return !!btn;
    }
    vocab.toggleAccountMenu = function () { setAccountMenu(!!accountMenu && accountMenu.hidden); };
    if (accountMenu) {
      if (themeToggle) applyThemeChoice(currentThemeChoice()); // sync the switch's pressed state
      accountMenu.addEventListener('click', function (e) {
        const set = e.target.closest('[data-theme-set]');
        if (set) { applyThemeChoice(set.dataset.themeSet); setThemeChoices(false); return; }
        const themeRow = e.target.closest('[data-theme-open]');
        if (themeRow) { setThemeChoices(themeRow.getAttribute('aria-expanded') !== 'true'); return; }
        const go = e.target.closest('[data-menu-go]');
        if (!go) return;
        setAccountMenu(false);
        if (go.dataset.menuGo === 'account') openAccount();
        // A menu row opens its screen (already there: stays), never closes it
        // the way the masthead glyph's second tap does.
        else if (go.dataset.menuGo === 'practice-settings') openPracticeScreen('settings');
        else if (go.dataset.menuGo === 'help') {
          // The one Help; from Practice, at Reviewing.
          vocab.showHelpPage({ topic: document.body.dataset.activePage === 'flashcards' ? 'reviewing' : null });
        }
        else if (go.dataset.menuGo === 'signout') { const fc = window.RaumeStudy.flashcards; if (fc && fc.signOut) fc.signOut(); }
      });
      document.addEventListener('click', function (e) {
        if (accountMenu.hidden || accountMenu.contains(e.target) || (accountToggle && accountToggle.contains(e.target))) return;
        setAccountMenu(false);
      });
      document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape' || accountMenu.hidden) return;
        setAccountMenu(false);
        if (accountToggle) accountToggle.focus({ preventScroll: true });
      });
      // Crossing the phone width swaps which rows it shows; start fresh.
      if (phoneWidth && phoneWidth.addEventListener) phoneWidth.addEventListener('change', function () { setAccountMenu(false); });
    }
    if (darkMedia) {
      const onOsThemeChange = function () { if (currentThemeChoice() === 'system') applyThemeChoice('system'); };
      if (darkMedia.addEventListener) darkMedia.addEventListener('change', onOsThemeChange);
      else if (darkMedia.addListener) darkMedia.addListener(onOsThemeChange);
    }

    // Reading layer: on touch there's no hover, so a tap on a katakana unit
    // pins its romaji (`.kr-on`) and a tap anywhere else clears it. On desktop
    // the CSS :hover already handles it; a click just toggles the pin.
    // At most one of each is pinned, and only here, so each is remembered
    // rather than searched for across the page on every click.
    const pinned = {};
    function pin(kind, cls, el) {
      if (pinned[kind] && pinned[kind] !== el) pinned[kind].classList.remove(cls);
      if (el) { el.classList.toggle(cls); pinned[kind] = el.classList.contains(cls) ? el : null; }
      else pinned[kind] = null;
    }
    document.addEventListener('click', function (event) {
      const t = event.target;
      if (!t || !t.closest) return;
      // A tap on a button is that button's action (a game's よ。 tile), never
      // a reading lookup -- it only clears what was pinned.
      const inButton = !!t.closest('button');
      pin('kr', 'kr-on', inButton ? null : t.closest('.kr'));
      // Same touch-pin behaviour for a particle's reading (は -> "wa").
      pin('particle', 'particle-on', inButton ? null : t.closest('.particle[data-r]'));
      // Whole-word/sentence romaji reveal: click/tap the Japanese text to
      // open its romaji, click/tap elsewhere to close it -- no hover trigger
      // here (unlike .kr/.particle above), so this is the only way it opens.
      pin('jw', 'jp-romaji-on', t.closest('.jpword[data-romaji]'));
    });

    // Table personalisation: a chosen icon or custom name (from the section
    // icon picker, or the Customise page) swaps in wherever that table shows --
    // its header and the "jump to a table" directory -- without a re-render.
    function shippedTitle(id) {
      const t = (window.RaumeStudy.data.vocabularyTables || []).filter(function (x) { return String(x.id) === String(id); })[0];
      return t ? t.title : null;
    }
    // `ids` limits the pass to those tables; omitted, every table. One query
    // for all headers and one for all directory links, grouped by id --
    // a query per table was the slow part of every customisation change.
    function refreshTables(ids) {
      const only = ids ? ids.map(String) : null;
      const sections = {}, links = {};
      document.querySelectorAll('#vocabulary .table-section[data-table]').forEach(function (s) {
        const id = s.dataset.table;
        if (!only || only.indexOf(id) !== -1) (sections[id] = sections[id] || []).push(s);
      });
      document.querySelectorAll('#tindexMenu a[data-target]').forEach(function (a) {
        const id = a.dataset.target;
        if (!only || only.indexOf(id) !== -1) (links[id] = links[id] || []).push(a);
      });
      Object.keys(sections).forEach(function (id) { refreshTable(id, sections[id], links[id] || []); });
      if (vocab.syncTableIndexActive) vocab.syncTableIndexActive();
    }
    function refreshTable(id, sections, links) {
      const glyph = window.RaumeStudy.vocab.tableIconGlyph(id);
      const has = !!window.RaumeStudy.vocab.tableIconValue(id);
      const title = window.RaumeStudy.vocab.tableTitle(id, shippedTitle(id));
      const tile = window.RaumeStudy.vocab.tableTile(id, sections[0] && sections[0].dataset.category);
      sections.forEach(function (section) {
        const slot = section.querySelector('.section-icon');
        if (slot) { slot.classList.toggle('section-icon-empty', !has); slot.innerHTML = glyph; }
        if (tile) section.dataset.tile = tile; else delete section.dataset.tile;
        const text = section.querySelector('.section-title-text');
        if (text && title) text.textContent = title;
      });
      links.forEach(function (a) {
        if (tile) a.dataset.tile = tile; else delete a.dataset.tile;
        let el = a.querySelector('.tindex-icon');
        if (has) {
          if (!el) { el = document.createElement('span'); el.className = 'tindex-icon'; a.querySelector('.tindex-count').after(el); }
          el.innerHTML = glyph;
        } else if (el) { el.remove(); }
        const tname = a.querySelector('.tindex-tname');
        if (tname && title) tname.textContent = title;
      });
    }
    function refreshAllTables(change) {
      // An icon or colour pick touches one table: patch just its header and
      // directory link.
      if (change && change.id) { refreshTables([change.id]); return; }
      // Anything else (order, hidden, a name, a sync) may re-sequence the
      // headings/sections and rebuild the directory...
      applyTableOrder();
      // ...then the section headers get their icon/name refreshed in place.
      refreshTables();
    }
    document.addEventListener('click', function (event) {
      const btn = event.target.closest && event.target.closest('.section-icon-btn');
      if (!btn) return;
      // From the table header's "Table options" menu, btn itself is about to
      // be hidden (the menu closes on this same click -- see the delegated
      // handler above), so it can't take focus back when the picker closes.
      // Hand that back to the menu trigger instead, which stays visible.
      const menuBtn = btn.closest('.section-menu');
      vocab.openTableIconPicker(btn.dataset.iconFor, (menuBtn ? menuBtn.querySelector('.section-menu-btn') : btn) || btn);
    });
    // A table's icon and colour picker -- from its ⋯ menu here, and from
    // Customise's Icon and colour row.
    vocab.openTableIconPicker = function (id, focusTarget) {
      if (!window.RaumeStudy.iconPicker) return;
      const tcu = window.RaumeStudy.tableCustom, vocabNs = window.RaumeStudy.vocab;
      const category = (document.querySelector('#vocabulary .table-section[data-table="' + id + '"]') || {}).dataset;
      window.RaumeStudy.iconPicker.open(vocabNs.tableIconValue(id), function (value) {
        tcu.setIcon(id, value); // fires onChange -> redraw
      }, focusTarget, {
        resettable: !!tcu.iconOf(id),
        color: tcu.colorOf(id),
        autoColor: function () { return vocabNs.tableTile(id, category && category.category) || ''; },
        onColor: function (key) { tcu.setColor(id, key); }
      });
    };
    // Redraw on any change -- a local pick, or icons arriving from another
    // device on sign-in (Supabase sync).
    if (window.RaumeStudy.tableCustom) window.RaumeStudy.tableCustom.onChange(refreshAllTables);

    // Landing view -- driven by the URL hash (#kanji, #table-15, …) so a
    // section or table can be linked to and survives a reload.
    routeFromHash();

    // Skip to content: focus <main> (the next Tab lands on the page's first
    // control) without letting "#main" reach the hash router.
    const skip = document.querySelector('.skip-link');
    if (skip) skip.addEventListener('click', function (e) {
      e.preventDefault();
      const main = document.getElementById('main');
      if (main) main.focus();
    });

    // Casual / polite: one page-wide switch. Verb tables carry both forms in the
    // markup; body.show-polite swaps which one is visible via CSS. Preference
    // persists client-side.
    const POLITE_KEY = 'raume-show-polite';
    const politeToggle = document.getElementById('politeToggle');
    function applyPoliteMode(on) {
      document.body.classList.toggle('show-polite', on);
      if (politeToggle) politeToggle.checked = on;
      try { localStorage.setItem(POLITE_KEY, on ? '1' : '0'); } catch (e) {}
      updateOptionsDot();
    }
    if (politeToggle) {
      let startPolite = false;
      try { startPolite = localStorage.getItem(POLITE_KEY) === '1'; } catch (e) {}
      applyPoliteMode(startPolite);
      politeToggle.addEventListener('change', function () { applyPoliteMode(politeToggle.checked); });
    }
    updatePoliteVisibility();

    // Show › Romaji: every row's romaji caption at once (CSS on
    // body.show-romaji); off by default, the tap on a word still works.
    const ROMAJI_KEY = 'raume-show-romaji';
    const romajiToggle = document.getElementById('romajiToggle');
    function applyRomajiMode(on) {
      document.body.classList.toggle('show-romaji', on);
      romajiToggle.checked = on;
      try { localStorage.setItem(ROMAJI_KEY, on ? '1' : '0'); } catch (e) {}
      updateOptionsDot();
    }
    if (romajiToggle) {
      let startRomaji = false;
      try { startRomaji = localStorage.getItem(ROMAJI_KEY) === '1'; } catch (e) {}
      applyRomajiMode(startRomaji);
      romajiToggle.addEventListener('change', function () { applyRomajiMode(romajiToggle.checked); });
    }

    // Show › English in sentences: every sentence's English at once; off by
    // default, a tap on a covered one shows it.
    const SENTENCE_EN_KEY = 'raume-sentence-english';
    const sentenceEnToggle = document.getElementById('sentenceEnToggle');
    function applySentenceEnglish(on) {
      document.body.classList.toggle('show-sentence-en', on);
      sentenceEnToggle.checked = on;
      if (!on) coverSentences(document.getElementById('vocabulary'));
      try { localStorage.setItem(SENTENCE_EN_KEY, on ? '1' : '0'); } catch (e) {}
      updateOptionsDot();
    }
    if (sentenceEnToggle) {
      let startSentenceEn = false;
      try { startSentenceEn = localStorage.getItem(SENTENCE_EN_KEY) === '1'; } catch (e) {}
      applySentenceEnglish(startSentenceEn);
      vocab.setSentenceEnglish = applySentenceEnglish;
      sentenceEnToggle.addEventListener('change', function () {
        if (sentenceEnToggle.checked && document.body.classList.contains('hide-english')) {
          document.body.classList.remove('hide-english');
          vocab.applyColVisibility();
        }
        applySentenceEnglish(sentenceEnToggle.checked);
      });
    }

    // Show › Pitch accent: the kana said high in colour, in every row; off by
    // default.
    const PITCH_KEY = 'raume-show-pitch';
    const pitchToggle = document.getElementById('pitchToggle');
    function applyPitchMode(on) {
      document.body.classList.toggle('show-pitch', on);
      pitchToggle.checked = on;
      if (on) paintPitch(document.getElementById('vocabulary'));
      try { localStorage.setItem(PITCH_KEY, on ? '1' : '0'); } catch (e) {}
      updateOptionsDot();
    }
    if (pitchToggle) {
      let startPitch = false;
      try { startPitch = localStorage.getItem(PITCH_KEY) === '1'; } catch (e) {}
      applyPitchMode(startPitch);
      pitchToggle.addEventListener('change', function () { applyPitchMode(pitchToggle.checked); });
      if (vocab.onRowsBuilt) vocab.onRowsBuilt(function (section) {
        if (document.body.classList.contains('show-pitch')) paintPitch(section);
      });
    }

    // Options › JLPT level: All levels, or any levels ticked (N5 + N4) --
    // only their rows show. Rows outside them get .level-out (hidden by CSS
    // while no search runs); a table left with none goes too, and a
    // Vocabulary category header with none of its tables left, its count
    // following what's still shown. Kept on this device like the other
    // Options, as "5,4".
    const LEVEL_KEY = 'raume-jlpt-filter';
    const levelChecks = document.getElementById('levelChecks');
    function levelSet() { return (document.body.dataset.jlptFilter || '').split(',').filter(Boolean); }
    function markLevelRows(sec, lv, on) {
      sec.querySelectorAll('tbody tr[data-vocab-id]').forEach(function (tr) {
        tr.classList.toggle('level-out', !!lv.length && !on[tr.dataset.jlpt]);
      });
    }
    if (vocab.onRowsBuilt) vocab.onRowsBuilt(function (sec) {
      const lv = levelSet(), on = {};
      lv.forEach(function (v) { on[v] = true; });
      if (lv.length) markLevelRows(sec, lv, on);
    });
    function markLevelEmpty() {
      const lv = levelSet(), on = {};
      lv.forEach(function (v) { on[v] = true; });
      const host = document.getElementById('vocabulary');
      if (!host) return;
      const shownByCat = {};
      host.querySelectorAll('.table-section').forEach(function (sec) {
        // From the data: a table not built yet has no rows to look at.
        const any = !lv.length || vocab.tableRows(sec.dataset.table).some(function (r) { return on[vocab.jlptLevel(r)]; });
        markLevelRows(sec, lv, on);
        const empty = !!lv.length && !any;
        sec.classList.toggle('level-empty', empty);
        const cat = sec.dataset.category || '';
        shownByCat[cat] = (shownByCat[cat] || 0) + (empty || sec.classList.contains('user-hidden') ? 0 : 1);
      });
      host.querySelectorAll('.cat-heading').forEach(function (h) {
        const n = shownByCat[h.dataset.category] || 0;
        h.classList.toggle('level-empty', !!lv.length && n === 0);
        const count = h.querySelector('.cat-heading-count');
        if (count && !h.classList.contains('user-hidden')) { count.textContent = n; count.classList.toggle('is-one', n === 1); count.setAttribute('aria-label', n + ' tables'); }
      });
      // The Tables directory leaves them out too: a jump to nothing.
      const emptyIds = {};
      host.querySelectorAll('.table-section.level-empty').forEach(function (sec) { emptyIds[sec.dataset.table] = true; });
      document.querySelectorAll('#tableIndex a[data-target]').forEach(function (a) { a.classList.toggle('level-empty', !!emptyIds[a.dataset.target]); });
      document.querySelectorAll('#tableIndex .tindex-cat-group').forEach(function (g) {
        g.classList.toggle('level-empty', !g.querySelector('a[data-target]:not(.level-empty)'));
      });
    }
    vocab.markLevelEmpty = markLevelEmpty;
    // Every level ticked, Not on the lists too, is the same as All levels.
    function applyLevelFilter(list) {
      const on = {};
      (list || []).forEach(function (v) { if (/^[0-5]$/.test(String(v))) on[String(v)] = true; });
      let lv = ['5', '4', '3', '2', '1', '0'].filter(function (v) { return on[v]; });
      if (lv.length === 6) lv = [];
      if (lv.length) document.body.dataset.jlptFilter = lv.join(','); else delete document.body.dataset.jlptFilter;
      if (levelChecks) levelChecks.querySelectorAll('.opt-check').forEach(function (b) {
        const v = b.dataset.level;
        b.setAttribute('aria-pressed', String(v ? lv.indexOf(v) !== -1 : !lv.length));
      });
      // The main page's JLPT level row names the choice: "N5", "N5, N4",
      // "3 levels" past two.
      const levelValue = document.getElementById('levelValue');
      if (levelValue) levelValue.textContent = !lv.length ? 'All levels'
        : lv.length > 2 ? lv.length + ' levels'
        : lv.map(function (v) { return v === '0' ? 'Not on the lists' : 'N' + v; }).join(', ');
      try { if (lv.length) localStorage.setItem(LEVEL_KEY, lv.join(',')); else localStorage.removeItem(LEVEL_KEY); } catch (e) {}
      markLevelEmpty();
      updateOptionsDot();
      if (vocab.refreshSearch) vocab.refreshSearch();
    }
    if (levelChecks) {
      let start = [];
      try { start = (localStorage.getItem(LEVEL_KEY) || '').split(','); } catch (e) {}
      applyLevelFilter(start);
      levelChecks.addEventListener('click', function (event) {
        const b = event.target.closest('.opt-check');
        if (!b) return;
        const v = b.dataset.level, lv = levelSet();
        applyLevelFilter(!v ? [] : lv.indexOf(v) !== -1 ? lv.filter(function (x) { return x !== v; }) : lv.concat(v));
      });
    }

    // Highlight progress: the known-green / tricky-amber row washes, on by
    // default. Off hides both at once (body.no-progress-hl) for a clean
    // table; rows keep their classes, so switching back on is instant.
    const PROGRESS_HL_KEY = 'raume-highlight-progress';
    const progressToggle = document.getElementById('progressHlToggle');
    function applyProgressHl(on) {
      document.body.classList.toggle('no-progress-hl', !on);
      if (progressToggle) progressToggle.checked = on;
      try { localStorage.setItem(PROGRESS_HL_KEY, on ? '1' : '0'); } catch (e) {}
      updateOptionsDot();
    }
    if (progressToggle) {
      let startHl = true;
      try { startHl = localStorage.getItem(PROGRESS_HL_KEY) !== '0'; } catch (e) {}
      applyProgressHl(startHl);
      progressToggle.addEventListener('change', function () { applyProgressHl(progressToggle.checked); });
    }

    // Options changed on another device (data-ops.js syncPrefs): apply each
    // one that differs from what's showing, nothing else.
    document.addEventListener('raume:prefs-applied', function () {
      function stored(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
      const polite = stored(POLITE_KEY) === '1';
      if (politeToggle && polite !== document.body.classList.contains('show-polite')) applyPoliteMode(polite);
      const romaji = stored(ROMAJI_KEY) === '1';
      if (romajiToggle && romaji !== document.body.classList.contains('show-romaji')) applyRomajiMode(romaji);
      const sentenceEn = stored(SENTENCE_EN_KEY) === '1';
      if (sentenceEnToggle && sentenceEn !== document.body.classList.contains('show-sentence-en')) applySentenceEnglish(sentenceEn);
      const pitchOn = stored(PITCH_KEY) === '1';
      if (pitchToggle && pitchOn !== document.body.classList.contains('show-pitch')) applyPitchMode(pitchOn);
      const hl = stored(PROGRESS_HL_KEY) !== '0';
      if (progressToggle && hl === document.body.classList.contains('no-progress-hl')) applyProgressHl(hl);
      const lv = (stored(LEVEL_KEY) || '').split(',').filter(Boolean);
      if (levelChecks && lv.join(',') !== levelSet().join(',')) applyLevelFilter(lv);
    });

    // "Cover answers" (id/class keep the older "selftest" name): a session-only
    // study aid, not persisted, like Expand all. body.selftest-mode blanks the
    // English column via CSS and reveals the toolbar hint line; a tap on a row
    // adds `.revealed` to check that one answer, a second tap re-hides it.
    // Leaving the mode clears every revealed row.
    const selftestToggle = document.getElementById('selftestToggle');
    function applySelftestMode(on) {
      document.body.classList.toggle('selftest-mode', on);
      if (!on) document.querySelectorAll('#vocabulary .vocab tbody tr.revealed').forEach(function (r) { r.classList.remove('revealed'); });
      if (selftestToggle) selftestToggle.checked = on;
      updateOptionsDot();
    }
    if (selftestToggle) {
      selftestToggle.addEventListener('change', function () { applySelftestMode(selftestToggle.checked); });
    }
    // Tap anywhere on a row -- but not on one of its buttons (sort, ⓘ,
    // speaker) -- to reveal or re-hide its blanked answer.
    document.addEventListener('click', function (event) {
      if (!document.body.classList.contains('selftest-mode')) return;
      const t = event.target;
      if (!t || !t.closest || t.closest('button')) return;
      const row = t.closest('#vocabulary .vocab tbody tr');
      if (row) row.classList.toggle('revealed');
    });

    // Every small row badge -- a particle chip, an adjective's い/な, a verb's
    // 五段/一段/変格 -- opens the same small popover on tap / click (or hover,
    // with a mouse): one line naming what that specific badge means, in the
    // badge's own colour so the popover reads as "that one, explained," not a
    // generic tooltip. Nothing sits permanently on the row eating space, and
    // every badge type behaves identically -- one badge, one popover, about
    // that badge alone (a word with two particles opens two different
    // popovers, one per chip, never both roles in one). Suppressed while the
    // English is hidden or covered (a role like "what you eat" would give the
    // answer away).
    const BADGE_SEL = 'button.particle-chip, button.adj-badge, button.verb-badge';
    let pop = null, popOwner = null, popPinned = false;
    function closePop() {
      if (pop) { pop.remove(); pop = null; }
      if (popOwner) { popOwner.setAttribute('aria-expanded', 'false'); popOwner = null; }
      popPinned = false;
    }
    function popBlocked() {
      return document.body.classList.contains('hide-english') || document.body.classList.contains('selftest-mode');
    }
    // The popover's glyph reuses the badge's own classes so it renders as the
    // same tinted capsule as the thing I just tapped, not a plain word --
    // the one exception is a verb badge, whose glyph spells its reading out
    // in parentheses (data-reading) since 五段/一段/変格 are kanji a reader who
    // doesn't read kanji can't sound out from the 20px tile alone. That used
    // to be real ruby furigana, but at this size it renders too small to
    // read -- "変格 (へんかく)" reads fine at any size.
    function badgeGlyph(el) {
      const glyph = document.createElement('span');
      if (el.classList.contains('particle-chip')) glyph.className = 'particle-chip';
      else if (el.classList.contains('adj-badge')) glyph.className = 'adj-badge ' + (el.classList.contains('adj-badge-na') ? 'adj-badge-na' : 'adj-badge-i');
      else glyph.className = 'verb-badge ' + ['verb-badge-godan', 'verb-badge-ichidan', 'verb-badge-irregular'].find(function (c) { return el.classList.contains(c); });
      glyph.textContent = el.dataset.reading ? el.dataset.badge + ' (' + el.dataset.reading + ')' : el.dataset.badge;
      return glyph;
    }
    function openPop(el) {
      closePop();
      if (popBlocked()) return;
      pop = document.createElement('div');
      pop.className = 'role-pop';
      pop.setAttribute('aria-hidden', 'true');
      pop.lang = 'ja';
      pop.appendChild(badgeGlyph(el));
      pop.appendChild(document.createTextNode(' ' + el.dataset.role));
      document.body.appendChild(pop);
      const r = el.getBoundingClientRect();
      const w = pop.offsetWidth, h = pop.offsetHeight;
      const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8));
      const above = r.top - h - 10 >= 8;
      pop.style.left = left + 'px';
      pop.style.top = (above ? r.top - h - 10 : r.bottom + 10) + 'px';
      pop.style.setProperty('--arrow-x', (r.left + r.width / 2 - left) + 'px');
      pop.classList.toggle('role-pop-below', !above);
      el.setAttribute('aria-expanded', 'true');
      popOwner = el;
    }
    // A word's panel: everything the row knows beyond its meaning -- what
    // kind of word it is, its notes, the particles it takes, a verb's forms
    // -- in one place, opened by the row's chevron or a tap on its English.
    // One structure on every screen: a bottom sheet sized to its content on
    // a phone, a panel beside the row on anything wider. The JLPT level
    // stays out (it drives filters, not reading). Blocked while the English
    // is hidden or covered, like the badges (it would give the answer away).
    const escapeHtml = window.RaumeStudy.shared.escapeHtml;
    let panel = null, panelScrim = null, panelRow = null, panelBtn = null;
    function closeWordPanel() {
      if (panel) { panel.remove(); panel = null; }
      if (panelScrim) { panelScrim.remove(); panelScrim = null; }
      if (panelRow) { panelRow.classList.remove('wp-selected'); panelRow = null; }
      if (panelBtn) { panelBtn.setAttribute('aria-expanded', 'false'); panelBtn = null; }
    }
    // A form with its furigana: 漢字(よみ) where verbForms marked a reading,
    // otherwise the reading the row itself gives that kanji -- set like the
    // tables' (render.js jpGroupedSegments, the W3C's Japanese layout rules).
    // stem: how many written characters lead the form before its ending
    // (vocab.formStemLength); the rest is drawn in the tint.
    function formHtml(text, readings, stem) {
      const parts = [];
      String(text).replace(/([\u3400-\u9fff々]+)(?:\(([^)]+)\))?|([^\u3400-\u9fff々]+)/g, function (m, kanji, reading, kana) {
        parts.push(kanji ? { kanji: kanji, reading: reading || readings[kanji] || '' } : { kana: kana });
        return m;
      });
      let at = 0;
      return '<span class="jpword">' + parts.map(function (p, i) {
        if (!p.kanji) {
          const cut = stem == null ? p.kana.length : Math.max(0, Math.min(p.kana.length, stem - at));
          at += p.kana.length;
          return escapeHtml(p.kana.slice(0, cut)) + (cut < p.kana.length ? '<span class="vf-end">' + escapeHtml(p.kana.slice(cut)) + '</span>' : '');
        }
        at += p.kanji.length;
        if (!p.reading) return escapeHtml(p.kanji);
        const next = parts[i + 1], room = next && next.kana ? (parts[i + 2] ? Math.min(8, next.kana.length) : 'x') : (next ? 0 : 'x');
        const before = !i ? 'x' : parts[i - 1].kana ? Math.min(8, parts[i - 1].kana.length) : 0;
        return '<ruby class="rb rt-' + Math.min(12, p.reading.length) + ' kb-' + Math.min(8, p.kanji.length) + ' lm-' + before + ' rm-' + room + '"><rb class="jpmain">' +
          escapeHtml(p.kanji) + '</rb><rt class="furigana">' + escapeHtml(p.reading) + '</rt></ruby>';
      }).join('') + '</span>';
    }
    function panelSection(title, body) {
      return '<section class="wp-sec"><h3 class="wp-sec-head">' + title + '</h3>' + body + '</section>';
    }
    function wordPanelHtml(row) {
      const hidden = row.querySelector('.row-badges');
      const q = function (sel) { return hidden ? [...hidden.querySelectorAll(sel)] : []; };
      const jw = row.querySelector('td.jp .jpword') || row.querySelector('.jpword');
      const word = jw ? jw.cloneNode(true) : null;
      if (word) word.querySelectorAll('mark').forEach(function (m) { m.replaceWith(...m.childNodes); });
      let type = '';
      const notes = [];
      const verb = q('.verb-badge')[0], adj = q('.adj-badge')[0];
      if (verb || adj) {
        const parts = ((verb || adj).dataset.role || (adj && adj.dataset.usage) || (adj.dataset.badge + '-adjective')).split(' — ');
        type = parts.shift();
        parts.forEach(function (p) { notes.push(escapeHtml(p)); });
      }
      q('[data-note]').forEach(function (n) { notes.push(n.firstElementChild.innerHTML); });
      const en = row.querySelector('.meaning-text');
      const enCopy = en ? en.cloneNode(true) : null;
      if (enCopy) enCopy.querySelectorAll('mark').forEach(function (m) { m.replaceWith(...m.childNodes); });
      let html = '<div class="ks-grab" aria-hidden="true"></div>' +
        '<button type="button" class="wp-word" lang="ja" aria-label="Show romaji"><span class="jpword">' + (word ? word.innerHTML : '') + '</span></button>' +
        '<div class="wp-sub"><span class="wp-romaji" hidden>' + escapeHtml(jw ? jw.dataset.romaji || '' : '') + '</span>' +
        (type ? '<span class="wp-type">' + escapeHtml(type) + '</span>' : '') + '</div>' +
        (enCopy ? '<p class="wp-en">' + enCopy.innerHTML + '</p>' : '');
      if (notes.length) html += panelSection('Notes', notes.map(function (n) { return '<p class="wp-line" lang="ja">' + n + '</p>'; }).join(''));
      q('[data-pattern]').forEach(function (p) { html += panelSection('Pattern', '<p class="wp-line" lang="ja">' + p.firstElementChild.innerHTML + '</p>'); });
      const chips = q('.particle-chip');
      if (chips.length) {
        html += panelSection('Particles', '<dl class="wp-particles" lang="ja">' + chips.map(function (c) {
          return '<div><dt>' + escapeHtml(c.dataset.badge) + '</dt><dd>' + escapeHtml(c.dataset.role) + '</dd></div>';
        }).join('') + '</dl>');
      }
      const formsEl = q('[data-forms]')[0];
      if (formsEl) {
        const f = JSON.parse(formsEl.dataset.forms), now = JSON.parse(formsEl.dataset.now || 'null');
        const readings = {};
        if (jw) jw.querySelectorAll('ruby').forEach(function (r) {
          const rb = r.querySelector('rb'), rt = r.querySelector('rt');
          if (rb && rt) readings[rb.textContent] = rt.textContent;
        });
        // Each column's shared stem in ink, its endings in the tint; the
        // て-form follows the plain column (書 + いて).
        const stemOf = window.RaumeStudy.vocab.formStemLength;
        const polStem = now ? stemOf([now[0], f[0][0], f[1][0], f[2][0]]) : null;
        const plainStem = now ? stemOf([now[1], f[3][0], f[4][0], f[5][0]]) : null;
        const teStem = plainStem != null && stemOf([now[1], f[6][0]]) >= plainStem ? plainStem : null;
        const cell = function (t, stem) { return '<td class="wp-form">' + formHtml(t, readings, stem) + '</td>'; };
        const line = function (label, a, b) { return '<tr><th scope="row">' + label + '</th>' + cell(a, polStem) + cell(b, plainStem) + '</tr>'; };
        html += panelSection('Forms', '<table class="wp-forms" lang="ja"><thead><tr><th></th><th scope="col">Polite</th><th scope="col">Plain</th></tr></thead><tbody>' +
          (now ? line('Now', now[0], now[1]) : '') + line('Negative', f[0][0], f[3][0]) + line('Past', f[1][0], f[4][0]) +
          line('Past neg.', f[2][0], f[5][0]) +
          '<tr class="wp-te"><th scope="row">て-form</th><td class="wp-form" colspan="2">' + formHtml(f[6][0], readings, teStem) + '</td></tr></tbody></table>');
      }
      return html;
    }
    const phoneSheet = window.matchMedia ? window.matchMedia('(max-width: 640px)') : { matches: false };
    function openWordPanel(row) {
      closeWordPanel();
      closePop();
      if (popBlocked() || !row) return;
      panel = document.createElement('div');
      panel.className = 'word-panel';
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', 'Word details');
      panel.innerHTML = wordPanelHtml(row);
      panelRow = row;
      panelBtn = row.querySelector('.row-info-btn');
      if (panelBtn) panelBtn.setAttribute('aria-expanded', 'true');
      row.classList.add('wp-selected');
      if (phoneSheet.matches) {
        panelScrim = document.createElement('div');
        panelScrim.className = 'wp-scrim';
        // Its own listener: iOS can skip a tap on a bare div that only the document hears.
        panelScrim.addEventListener('click', function (e) { e.stopPropagation(); closeWordPanel(); });
        document.body.appendChild(panelScrim);
        panel.classList.add('wp-sheet');
        document.body.appendChild(panel);
      } else {
        // Beside the table card, its top level with the row; over the card's
        // trailing edge when the window has no room beside it.
        document.body.appendChild(panel);
        const card = (row.closest('section') || row.closest('table')).getBoundingClientRect();
        const r = row.getBoundingClientRect();
        const w = panel.offsetWidth, h = panel.offsetHeight;
        const left = card.right + 12 + w <= window.innerWidth - 12 ? card.right + 12 : Math.max(12, Math.min(card.right, window.innerWidth - 12) - w - 12);
        const top = Math.max(12, Math.min(r.top, window.innerHeight - h - 12));
        panel.style.left = (left + window.scrollX) + 'px';
        panel.style.top = (top + window.scrollY) + 'px';
      }
      // A long form never breaks mid-word: if the forms don't fit, set
      // them a step smaller, and failing that stack polite over plain.
      const forms = panel.querySelector('.wp-forms');
      if (forms && forms.scrollWidth > forms.parentNode.clientWidth) {
        forms.classList.add('wp-forms-tight');
        if (forms.scrollWidth > forms.parentNode.clientWidth) forms.classList.add('wp-forms-stack');
      }
    }
    function panelHasDetails(row) {
      return !!(row && row.querySelector('.row-info-btn'));
    }
    document.addEventListener('click', function (event) {
      const t = event.target;
      if (panel && t.closest) {
        const w = t.closest('.wp-word');
        if (w) { const ro = panel.querySelector('.wp-romaji'); if (ro.textContent) ro.hidden = !ro.hidden; return; }
        if (t.closest('.word-panel')) return;
      }
      const info = t.closest && t.closest('.row-info-btn');
      const meaning = !info && t.closest && !t.closest('button') && t.closest('.vocab .meaning-cell');
      const row = (info || meaning) && (info || meaning).closest('tr');
      // The first tap on a covered sentence's English only shows it.
      if (meaning && sentenceCovered(row)) { row.classList.add('en-shown'); closeWordPanel(); return; }
      if (row && panelHasDetails(row)) {
        event.stopPropagation();
        if (panelRow === row) closeWordPanel(); else openWordPanel(row);
        return;
      }
      if (panel) closeWordPanel();
      const el = event.target.closest && event.target.closest(BADGE_SEL);
      if (el) {
        if (popOwner === el && popPinned) closePop();
        else { openPop(el); popPinned = !!popOwner; }
        return;
      }
      if (pop && !(event.target.closest && event.target.closest('.role-pop'))) closePop();
    });
    document.addEventListener('keydown', function (event) { if (event.key === 'Escape') { closePop(); closeWordPanel(); } });
    window.addEventListener('scroll', closePop, { passive: true, capture: true });
    window.addEventListener('resize', function () { closePop(); closeWordPanel(); });
    window.addEventListener('hashchange', function () { closePop(); closeWordPanel(); });
    if (window.matchMedia) {
      const canHover = window.matchMedia('(hover: hover)');
      document.addEventListener('mouseover', function (event) {
        const el = canHover.matches && event.target.closest && event.target.closest(BADGE_SEL);
        if (el && el !== popOwner && !popPinned) openPop(el);
      });
      document.addEventListener('mouseout', function (event) {
        const el = event.target.closest && event.target.closest(BADGE_SEL);
        if (el && el === popOwner && !popPinned) closePop();
      });
    }

  });
})();
