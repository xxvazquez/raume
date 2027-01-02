# Architecture

## Constraints

- **Vanilla JS, no build.** Classic `<script>` tags loaded in a fixed order (see
  the comment block in `index.html`) — `defer` in the body, so they download in
  parallel and still run in order; only the two tiny `<head>` scripts block. No bundler, no ES modules, no TypeScript.
  Everything works from `file://`.
- **One global.** Everything hangs off `window.RaumeStudy`, with a sub-namespace
  per area (`.data`, `.config`, `.shared`, `.vocab`, `.flashcards`, …). A file
  may only read namespaces populated by a file loaded *above* it in
  `index.html`. Vendored libraries keep their own globals (`window.FSRS`,
  `window.supabase`).
- **Strict CSP.** `style-src 'self'` with no `'unsafe-inline'` — inline
  `style="…"` attributes are blocked, and the smoke test asserts there are zero
  of them. All positioning and styling goes through CSS classes. `img-src` also
  allows `data:` so uploaded table icons can be data URLs — and so the
  repeated row icons (speaker, chevron, hide, add) can be CSS masks: each is one
  empty `<i class="ic ic-…">` drawn by a data-URL `mask` in `currentColor`
  (`css/site.css` `.ic`), not an inline `<svg>` per row, so a row's element
  count stays low; the smoke test fails on an `<svg>` back inside a table row.
- **Table rows are built on open.** Load renders every table's header with an
  empty `tbody` (`.rows-pending`); `render.js` `ensureRows` builds a table's
  rows the first time it opens, a search shows it, it's printed or Add to
  flashcards reads it, and it keeps them after. Building them all up front
  was ~2 MB of markup and ~40k elements per launch (~4.8k now). So nothing
  may assume a table's rows exist: search ranks rows from the data
  (`tableRows` for a table's order, `rowSearchText` for exactly the text a
  row shows) and builds only the tables it shows -- typed, best match
  first within a frame's budget and the rest over the next frames
  (`interactions.js` `showInTurn`), so one letter's ~45 tables don't stall
  the first paint; the JLPT filter's empty
  tables come from the data too. State that lives on a row — the known /
  tricky wash, `.level-out`, hidden-column `aria-hidden`, the flashcard
  toggle — is applied to built rows and, for a table built later, by an
  `onRowsBuilt` hook. A data change (a word edit, a sync) calls
  `rowDataChanged`, which drops cached orders and search text.
- **Cache-busting.** Asset URLs carry `?v=__CACHEBUST__`; on deploy
  `scripts/stamp-asset-versions.js` replaces it with each file's own content
  hash (and fills `sw.js`'s `ASSET_VERSIONS` map to match), so a deploy
  re-downloads only the files that changed. Leave the token in source.

## Adding a JS file

Update **all** of these or `npm test` fails:

1. `index.html` — the `<script defer>` tag *and* the load-order comment block
2. `sw.js` — the `VERSIONED` precache list
3. `scripts/sw-test.js` — `REFERENCE_SHELL`, `FLASHCARDS_SHELL` or `NOTES_SHELL`
4. `package.json` — add a `node --check` to the `validate` script

## Data and storage model

Built-in vocabulary content lives only in Git. Both storage modes hold nothing
but a reference to it (`vocab_id`) plus the user's own learning data — never a
copy of row content. The **one exception is custom vocabulary** (words and
tables the reader authors on the Customise page): that content has no home in
Git, so it is stored — in `localStorage` for a guest, in Supabase for a signed-in
account. See "Custom vocabulary" below.

```mermaid
flowchart LR
    subgraph git["Git — data/vocabulary.js"]
        V["Built-in vocabulary entries<br/>permanent id, e.g. v0001"]
    end
    subgraph guest["Guest mode"]
        LS[("localStorage<br/>raume-flashcards-guest-v1 / raume-kana-v1<br/>raume-custom-vocab-guest-v1")]
    end
    subgraph account["Signed-in mode"]
        SB[("Supabase Postgres<br/>flashcards / review_logs / flashcard_settings<br/>kana_cards / kana_review_logs<br/>custom_tables / custom_rows / notes")]
        Cache[("localStorage<br/>read-through cache + offline outbox")]
    end

    V -. "referenced by vocab_id, never copied" .-> LS
    V -. "referenced by vocab_id, never copied" .-> SB
    SB -- "read-through" --> Cache
    Cache -. "queued reviews synced back when online" .-> SB
```

- **Guest mode** — `localStorage` only (`raume-flashcards-guest-v1`,
  `raume-kana-v1`), no network.
- **Signed in** — Supabase Postgres is the sole authoritative store, scoped per
  account by Row Level Security. `localStorage` (`raume-flashcards-cache-v1`,
  `raume-kana-cache-v1`) is a read-through cache plus an offline outbox:
  reviews made offline are computed locally, queued, and synced
  on reconnect (`syncOutbox` / `syncKanaOutbox` in `data-ops.js`). The cache
  survives a reload: a restored session for the same account keeps it
  (`store.resetCacheForUser` only empties it for a different user), so the
  dashboard shows at once, works offline, and queued reviews still sync.
  Unsynced work is never dropped when the account changes: signing out (or
  the session ending on its own, even mid-sync) parks a cache that still has
  queued reviews or settings under `raume-flashcards-parked-<userId>` /
  `raume-kana-parked-<userId>`, and the same account signing in here again
  takes it back and syncs it; another account never sees it. Reset and park
  only touch the signed-in keys, never the guest record. Each queued
  review is synced under a 20s timeout so a half-open connection can't leave the
  flag stuck and block every future retry; a review whose card no longer exists
  on the server (FK violation) is dropped rather than wedging the queue.
- The schema is [`supabase/schema.sql`](../supabase/schema.sql) — eight tables
  (`flashcards`, `review_logs`, `flashcard_settings`, `kana_cards`,
  `kana_review_logs`, `custom_tables`, `custom_rows`, `notes`, `stat_records`), all under RLS.
  `flashcard_settings` also holds the FSRS knobs (with `fsrs_fit_own` and
  `fsrs_own_s0`, Fit to my reviews), the streak counters,
  `kana_prefs` (the Kana picker), `kana_fsrs` (the Kana trainer's separate FSRS
  knobs), `paused_tables` (read once, then emptied — see Pause, retired, below) and `word_edits` (my changes to built-in words — see below). Its old `leech_kept`, `known_kanji`, `puzzle_runs` and `journey` blob columns are gone (dropped 2026-12): those stats are rows of `stat_records` (see "Stats as rows" below). Setup
  guide: [`docs/supabase-setup.md`](supabase-setup.md).
- **Today's tracker** — the flashcard cache's `day`: `{ date, count, fresh,
  reviewed }`, the new cards met today (`count`, held to *New cards a day*,
  and their ids in `fresh`) and the cards already past new that were reviewed
  today (`reviewed`). It feeds the daily allowance and the Dashboard's Review
  and Learn rings ([`scheduling.js`](../js/flashcards/scheduling.js)
  `bumpNewToday` / `markReviewedToday` / `todayDay`). Kept on the device;
  signed in, every server fetch also reads today's `review_logs` (`state` 0 =
  a new card introduced) and folds them in (`mergeToday`, a union), so two
  devices share one allowance and one set of rings. Kana's own tracker is
  still device-local, and so is its `times` (each kana's last three
  right-answer times in ms, by kana id: the review card's suggested rating
  and the Dashboard's reading speed; a refresh from the account leaves it
  alone).
- **From guest to account.** Guest flashcards and Journal days stay with the
  guest. Kana progress is seeded up once, if the account has none. Own words,
  table names, edits, games, known kanji and Journal drafts are shared keys or
  copied up, so they join the account; on a clash the account wins (the newer
  edit, for a word).
- **Table customisations** (names / icons / order) follow the same pattern (an
  unset icon falls back to the shipped table's default — or, for my own table, one
  suggested from its name — in `render.js`, never stored; a record is
  `{ name?, icon?, color?, hidden?, pinned? }`, `color` a key from `icons.colors`,
  `pinned` the time it was pinned (the order of the Pinned group, which
  `groupByCategory` puts first; `data-category` stays the table's own, and
  `vocab.groupOf` gives the heading it sits under),
  `hidden: true` = left out of the reference pages, directory and search —
  `render.js` `reflowLayout` marks it `.user-hidden` and parks it after every
  visible table; Reset keeps both, only Show and Unpin clear them):
  `localStorage` is the immediate source of truth; signed in, they also sync via
  a `table_custom` column on `flashcard_settings`. Sign-in merges per table —
  account wins for tables it has; guest customisations for other tables are
  pushed up, not dropped. Signed in, each record also carries `t`, the time it
  last changed, and the newer edit wins table by table; a record cleared of
  everything stays as `{ t }`, so other devices clear it too (`getAll()`
  leaves those out). A change tells listeners what moved
  (`tableCustom.onChange(fn)` gets `{ id }` for an icon or colour pick, `null`
  otherwise): an icon/colour patches just that table's header and directory
  link; anything else (a name can re-sort the A–Z default) runs
  `applyTableOrder`, and `reflowLayout` only moves sections or rebuilds the
  directory when the order or markup actually changed. Customise re-renders
  only while it's on screen. Pushes to the account run one at a time and each
  sends the state as it is when it goes out (`saveTableCustomRemoteQueued`),
  so two quick edits can't land out of order and leave the account holding a
  value this device already cleared. Deleting a table of my own also
  forgets its record and its place in any saved order (`tableCustom.forget`);
  only the time it was cleared stays in the settings row.
- **Word edits** (`js/vocab/word-edits.js`, `RaumeStudy.wordEdits`) — the
  reader's changes to a built-in word (its Japanese, romaji, English or note),
  made from the row's hold menu › Edit. `data/vocabulary.js` is never touched:
  each edit is keyed by the row's permanent vocab id in `raume-word-edits`
  (`{ vocabId: { t, jp, romaji, english, enNote } }`, `forms` in place of
  `jp`/`romaji` for a verb; Restore original keeps `{ t, x: 1 }` so a merge can
  tell it from never-edited) and patched onto `RaumeStudy.data.vocabularyTables`
  before the first render, so search, print, speech and flashcards (answers
  included) all see the edited word and its FSRS history stays with it.
  Signed in, the whole object is pushed to `flashcard_settings.word_edits`;
  `fetchAllFromServer()` merges per word, newest change winning.
- **Custom vocabulary** (`js/vocab/custom-vocab.js`, `RaumeStudy.customVocab`) —
  the reader's own rows and tables. Two `localStorage` keys, mirroring the
  flashcards cache split: `raume-custom-vocab-guest-v1` (guest = authoritative)
  and `raume-custom-vocab-cache-v1` (signed-in = read-through cache of the
  `custom_tables` / `custom_rows` tables). While the device still stores a login
  (`loginStored()`), launch draws from that cache without waiting for the
  account, and the sync redraws only when something differs. A custom row's permanent id is
  `cv-<uuid>` and is what `flashcards.vocab_id` references, exactly like a
  built-in `v0001`; a custom table's id is `ct-<uuid>`. ids are
  client-generated (offline-safe), so both Supabase tables key on `text`, not
  `uuid`. `custom_rows.target_table` is a built-in table id as text (`"3"`) or a
  `custom_tables.id`. `custom_rows.verb` (jsonb, null for other words) holds a
  verb's polite form and group — `{ jp, romaji, verbClass }` — and makes the
  row a `verb-pair` like a built-in verb. `custom_rows.lessons` (`smallint[]`,
  null for none) lists the class lessons a word was taught in — set from an
  import's fourth, tab-separated column, merged into a word already there
  (written and read the same, with a meaning in common: a homograph is its own word) —
  and drives a table screen's Lessons filter. `custom_rows.jlpt` (`smallint`,
  5–1, null for none) is a level of the word's own: typed as a line's last
  column (`N5`), picked on its edit screen, or found in the JLPT lists. `applyToDataset()` merges every custom table/row straight
  into `RaumeStudy.data.vocabularyTables` (marked `__custom`) before the
  reference page renders and again whenever custom vocab changes or syncs, so
  every downstream feature — search, print, furigana, speech, the flashcards
  index — treats a custom word as just another row. A word that is also
  one of raume's (written and read the same, a meaning in common) takes,
  at that merge, the raume row's `enNote`, `infoNote`, `particles`, `adj` /
  `adjNote`, irregular red and, for a verb, its `verbClass` and `verbNote`,
  read from raume's row each time and never stored on mine; its meaning
  stays its own, and the answers join through the flashcards index. That redraw
  (`renderAllTables`) is a change of data, never navigation: the table whose
  screen is open keeps its own section and `patchRows` touches only the rows
  that changed, so its filter, search, sort and scroll stay. A `#table-…`
  address whose table hasn't arrived yet opens once it does. Guests can add rows only
  (no custom tables); guest rows migrate up on first sign-in, like guest
  flashcard progress. Deleting a custom row/table is a real delete (no learning
  history on the content itself to keep).
- Each vocab entry maps to up to seven independently scheduled cards (jp-en,
  en-ro, ro-en, en-sb (a sentence), jk-ro (Word in kanji to reading), kc-ro (Kanji to reading), au-en / au-ro (listening), en-wr, en-wk; `store.DIRECTIONS` order, the order new cards
  join); a Kanji table row gets jp-en, **kc-ro** (Kanji to reading) and en-wk.
  kc-ro is opt-in (`enabled_kc_ro`): `vocab-index.js` `kanjiWordView` shows a
  word from `data/kanji-readings.js` (the kanji's entries: `jp` segments, `t`
  the one asked, `k` on / kun, `r` the readings that answer, `en`) with the
  kanji asked underlined and bare, the rest with furigana; its words take
  turns by `card.reps`. Typing the whole word's reading, or another of the
  kanji's readings, gets a hint, not a grade. Kana typed are checked as kana
  (`kanaAnswers`, a final っ optional), never through romaji, so おう never
  passes for おお. That file holds a word per kind
  a beginner meets (372 for the 247 N5 and N4 kanji), readings checked
  against JmdictFurigana. en-wk on a kanji writes the character from its
  meaning, its readings as the prompt's note (`kanjiReadingsText`). Four
  directions are retired (`store.isRetiredDirection`): **pi-ro** (Name the
  picture, with the drawings), **jp-ro** (Kanji to romaji, any reading of a
  lone kanji), **jp-vf** / **jp-vn** (Verb to polite / plain form). Each
  stays a known direction (`store.DIRECTIONS`, its `enabled_*` column and
  the direction check in `supabase/schema.sql`) so saved cards and their
  history load, but no word offers one and `scheduling.js` never deals one.
  `scheduling.testsRecall` is still false for an old vocabulary jp-ro card
  (its furigana gave the romaji away), so those logs stay out of
  `fitFirstStabilities` and the Recall tile. Rows whose romaji is still
  kana get jp-en only. **en-wr** / **en-wk** (English → Japanese (kana) / (kanji))
  ask for the word handwritten on a pad (`js/flashcards/write-card.js`), judged
  stroke by stroke with `kanjiWrite.judge` against `data/kana-strokes.js` and
  `data/kanji-strokes.js`. `vocab-index.js` `writeCharsOf` gives what each asks
  for (`entry.writeChars`: the reading, furigana for kanji; `entry.writeKanjiChars`:
  the word as written, only when it has kanji) from a verb pair's plain form —
  no 〜, no two readings, at most 12 characters, every one with stroke data;
  `writeCharsFor(entry, direction)` picks one, `store.isWriteDirection(d)` tells
  the two apart from the typed four. Both are off by default (`enabled_en_wr`,
  `enabled_en_wk`, false when absent) and their cards are added beside the others when a word is added, plus
  `ensureWritingCards()` in data-ops.js backfills words already in study when one is
  switched on and after each sign-in fetch. Remotely the written rows go up in
  their own upsert, so a project whose `flashcards_direction_check` predates it
  still adds the word; switching it on there reports that `schema.sql` needs
  re-running. **en-sb** (English to Japanese sentence, "Build the sentence") is for a
  Sentences row whose tiles still spell it (`entry.buildable`, at least three
  pieces): the English, then its tiles and up to three decoys
  (`sentence-card.js` `decoys`: the main verb in its opposite form, particles
  swapped by a fixed map that never touches は / が, に / へ or any `alt`
  in the sentence) to tap in order, then Check. Right is the sentence or one of its
  `orders`, the same `answers` the Sentences game's Build checks; the board
  stays on the card once checked, each piece marked against the nearest
  right order. Off by default (`enabled_en_sb`), sent up with the other
  opt-in cards, never part of `masteredVocab`. Each Sentences row also
  carries one `grammar` key from `data.grammarPoints` (`data/grammar.js`,
  validated), which the table screen's Filter lists in place of a class
  table's lessons.
  **jk-ro** (Word in kanji to reading) is a word's reading card: the written form
  bare (no furigana, no speaker) with its English under it, the reading
  typed in romaji or kana and checked as a romaji card; a verb asks its
  dictionary form (`cardView` → `readingView`). Offered for a word that
  isn't a Kanji row or a sentence and whose every kanji has a Kanji-table
  row (`entry.readKanji`); dealt only while each of those is marked Known
  (`vidx.readingReady`, read live from `knownKanji`, whose change event
  clears `studyableCards`' memo), so un-marking one sits it out, history
  kept. Checked, the prompt takes its furigana back (`jpRevealHtml`). Off
  by default (`enabled_jk_ro`), never part of `masteredVocab`.
  **au-en** / **au-ro** (Sound to English / Sound to romaji) are listen-first
  cards: the prompt is Listening's speaker alone (`promptFor` → `{ listen:
  true }`), the field's label names no word, and the first card of a
  session waits for a tap (iOS plays sound only from one) while later ones
  play themselves. au-en takes a word's meaning (checked as ro-en, so a
  word sharing the sound counts); au-ro a Sentences row's romaji
  (`entry.buildable`, as en-sb), spaces ignored. Only for a row with its
  own clip: `vidx.listenReady` asks `speech.hasClip`, which is null until
  `audio/manifest.json` has loaded -- `ensureWritingCards` waits on
  `speech.audioReady()` and `studyableCards`' memo clears when it lands.
  Off by default (`enabled_au_en`, `enabled_au_ro`), never part of
  `masteredVocab`.
  A card is never deleted: FSRS state and full history are kept forever.
- **Study is the one way in, Hide row the one way out.** A table's Study
  (`views.js`) adds the words shown with `addWords` and starts a round. Hide
  row keeps a word out: `tableCustom` hidden words, a list of vocab ids in
  `raume-hidden-words` (a synced preference). `scheduling.hiddenWordKeys()`
  turns them into `wordKey`s, so both copies of a word in two tables go --
  both rows hide, and Show all in either table brings both back;
  `studyableCards()` skips them (queue, stats, the Dashboard) and the
  puzzle and game pools leave them out, as do the table rings and the JLPT
  counts (`vocab.hiddenWordTest`). The cards themselves are untouched, so
  **Show all** brings a word back exactly where it was. `views.addWords`
  (a table's Study) skips a hidden word too. Hiding a whole table
  (`hidden` in table customisations) is only about browsing; its words stay
  in study.
- **Pause, retired (2026-12).** Words paused one by one (`active: false`) and
  tables paused as a unit (`getCache().pausedTables`, the `paused_tables`
  column) come back into review once: `dataOps.rejoinPaused()` on the first
  render with the cards loaded sets them active (the account first, then the
  cache), spreads the overdue ones 20 a day over the next days, empties the
  list and sets `pauseRetired`. A failed write leaves it all for the next
  load. A restore never brings a pause back: account restore writes every
  card active and no longer merges `paused_tables`; an older guest file has no
  `pauseRetired`, so the rejoin runs again.
- **The Dashboard's tables** narrow its numbers and Continue without
  touching any card: a JSON list of table ids, JLPT levels (`jlpt:4`) and
  a class table's lessons (`lesson:<table id>:<n>`, standing in for that
  table; `scopeLesson` / `studyLessons`) in
  `raume-dashboard-tables` (a synced preference, see Preferences below;
  `store.dashTables` / `setDashTables`, with an in-memory fallback; empty =
  every table). The older single Study from pick
  (`raume-flashcards-study-from`, "12" or "jlpt:5,4") moves across once.
  `scopedCards()` (scheduling.js) filters `studyableCards()` to the union
  of the chosen tables and levels (`scopeTest()`), and feeds
  `readyToStudy`, `buildQueue` and `introducibleCount`; the Stats screen
  still reads everything. `studyScope()` drops a choice with nothing left in
  study, so a stale id reads as every table. The pick comes from
  Customise's table sheet, multi-select (`customize.openTablesSheet`).
- **Fit to my reviews** (`scheduling.fitFirstStabilities`): fsrs-rs's
  FSRS-6 initialisation step (`parameter_initialization.rs`, outlier
  buckets from `dataset.rs`) ported line for line, fitting `w[0..3]` -- a
  new card's first stability after Again / Hard / Good / Easy -- from each
  card's first review 0.5+ days after the one before; `w[4..20]` stay
  ts-fsrs's defaults (6.0.1 ships no optimizer). It returns null (the
  defaults) under fsrs-rs's 8 long-term reviews or raume's own
  `FIT_MIN_CARDS` (150 cards with such a review; below that a simulated
  learner's fit spread from half to nearly four times the truth).
  `dataOps.refitFirstStabilities` reruns it once a day per device from all
  of `review_logs` (`fetchAllRows`) plus the outbox, or the guest
  `reviewLogs` entries that carry `cardId` and `state`, and saves a changed
  fit as the synced setting `fsrs_own_s0`; `fsrs_fit_own` (Settings › Fit to
  my reviews) switches it off. `getScheduler` uses the fit only for word cards;
  kana keep the defaults. Only a card's first rating reads `w[0..3]`, so
  existing cards and their history are untouched.
- **Scheduling settings with no row**: Settings offers the recall targets
  only, but `getScheduler` still reads the longest gap
  (`fsrs_maximum_interval`) and the day's spread (`fsrs_enable_fuzz`), for
  words and in `kana_fsrs` alike. They load, sync, back up and restore as
  saved, and a Settings save leaves them as they are.
- **The study day runs 4am to 4am** (as Anki's). Every "today" in Practice
  goes through `store.studyDate` / `studyDateStr` / `studyDayStart` (the
  time less 4h): the day tracker and new-card allowance, `isReady`'s end of
  day, holds, the streak, Missed today, the week and 30 days, Recall's window,
  kana and the puzzle and game days. `store.localDateStr` stays the calendar
  date, for file names. Dashboard, scheduling, kana and data-ops alias it as
  `localDateStr`.
- **One direction of a word a day** (`scheduling.holdSiblings`, as Anki
  buries siblings). `readyToStudy` and `introducible` leave out a word's
  review and new cards once any of its cards is in today's tracker
  (`day.fresh` / `day.reviewed`, merged with the account's log), and with
  none reviewed yet deal only its most overdue ready card; new directions
  join one a day in `DIRECTIONS` order. Learning-step cards (state 1 / 3)
  are never held; a late review card is (one direction a day after a break
  too, most overdue first).
  By `wordKey`, so twins count as one word. The Dashboard's counts and the
  badge read the same two functions, so they match what Study holds.
  A round of chosen words (a table's Study, Missed today) is
  `queueForWords`: the same two functions on those words' cards, without the
  daily new-card cap; with nothing ready or new, a practice round of one
  card a word (its started card due first, else its first new direction).
- **A new word's step** (`scheduling.wordScheduler`): one 10-minute learning
  step, so its first right answer sends it to review: due in 2 days when it
  was right straight away, the next day after Again or Hard. Session, rating
  labels and the sync replay all rate words with it; kana use `getScheduler`
  and keep FSRS's two steps. A card saved on a step past the last counts as
  on the last one (`applyRating`).
- **Days between reviews are study days** (`cardToFsrsInput`): ts-fsrs counts
  them by the UTC date, so a last review is handed to it a whole number of
  study days (4am to 4am, device time) back. Ratings, recall estimates and the
  fit all count this way; words and kana alike. Stored times stay the real ones.
- **Missed cards' way back** (`scheduling.requeueMissed`, words and kana): 7 to
  25 cards on, at random, never beside the neighbour it just had, so missed
  cards don't return in the order they were missed.
- **Backlog** (`scheduling.inBacklog`): any review card in scope that
  today can deal and is `BACKLOG_OVERDUE_DAYS` (2) or more study days overdue.
  A direction held for tomorrow doesn't count, so new words come back the same
  day, once the late ones are done. Only days away make a backlog.
  While it lasts, `readyToStudy` / `buildQueue` deal a round (`roundOf`):
  every learning-step card, then review cards by FSRS retrievability, lowest
  first, up to `BACKLOG_ROUND` (100) in all, then shuffled -- retrievability
  picks the round, never its order; no new cards, and the Dashboard's new
  count is 0, its note "then new words" when today still allows some. Keep going builds
  the next round.
  FSRS and saved settings are untouched. A table's Study and Missed today
  (`queueForWords`) have no rounds and no pause, as words I picked.
  Chosen from a simulation of breaks (3 / 13 / 30 days, calibrated to my
  account's pass rate and pace): lowest-first lost fewer of the pile's cards
  than highest-first at no later cost; rounds under an ordinary day's load
  (50) never cleared a large pile. 100 is the first fixed size, not a tuned
  one: revisit it if ordinary days grow well past ~70 reviews. No automatic
  adaptation.
- **New cards' order** (`scheduling.newInOrder`, used by `buildQueue` and
  the Dashboard's `todayPractice`, so they pick the same words): a word in a
  class lesson the Dashboard's tables pick (`lesson:<table>:<n>`, or the whole
  class table for all its lessons) by its earliest picked lesson (by
  `wordKey`), then `jlpt` 5, then 4, then the rest; inside a step, a hash of
  the study day and card id, so the mix changes daily but is stable within
  the day. *New cards a day* counts cards: a new word's first card or a
  studied word's next direction. With no lesson picked a class word ranks by
  its level only. Due and learning cards are untouched by it.
- **One word, once.** Each vocab-index entry carries a `wordKey` (reading
  `|` written form, the puzzles' key; a kanji row is only itself), so a word
  in two tables (a class table's copy) is one word in the Dashboard's counts,
  charts and game pools. Both halves go through `shared.foldScript`
  (katakana as hiragana, no spaces), so えび and エビ, or romaji typed two
  ways, still meet; punctuation and 〜 stay, so 〜本 and お大事に。 keep apart. Copies are one word only when they share a meaning
  (`shared.shareMeaning`: a comma-list meaning in common, brackets, "to",
  plurals and accents aside); a homograph (そば noodles / そば beside) gets a
  `wordSense` suffix on its key and keeps its own answers. Mastered is one rule for the tables' rows and rings, the
  Dashboard, Stats and the journey: `scheduling.masteredVocab(cards, hand)`.
  A word's skills (`skillDirections`): Meaning jp-en, English to romaji en-ro (none for a
  Kanji row or a row whose romaji is still kana), Read jk-ro / a Kanji
  row's kc-ro. A skill is held (`wordSkills`, every active card, dealt or
  not) when its card is in review, stability >= `MASTERED_DAYS` (21) and
  the card has a proven recall: a Hard / Good / Easy answered from review
  at least `DAY_MS` after the answer before, with no Again since
  (`provenFromLogs`). Known = Meaning and English to romaji held, whatever is switched
  on, or the row marked Known by hand (`knownKanji.markedIds`, by
  `wordKey`; `hand` collects those); a kanji's mark never reaches its
  words. A vocabulary row marked Known sits out of study: `studyableCards()`
  skips every card of its `wordKey` (`markedWordKeys`; Meaning, English to romaji and
  Read alike), state, due dates and logs untouched, so un-marking hands them back
  as they were; counts (Stats' Words, the journey's Words mastered, a
  session's mastered) read `countedCards()` / `scopedCards(true)`, which
  keep them, so a marked word still counts as mastered ("by hand") and as
  studied. A Kanji row's mark keeps its own cards dealing. Read never
  counts. Tricky (`interactions.js` `trickyVocab`) reads
  only jp-en and en-ro cards. One state per word: Known, Tricky, Learning
  (any active card reviewed), New.
- **Proven recalls** are a device copy in the cache (`proven: { at, reps,
  ids, live }`, never synced). `reps` is every card's reviews added up at the
  last full read, plus each review made here since; when the cards' sum
  differs (another device reviewed), `data-ops` `refitFirstStabilities`
  reads the whole `review_logs` history (plus the outbox) and replaces
  `ids`, keeping only reviews made here while it read (`live`, by this
  device's clock). A failed read changes nothing and retries after five
  minutes; a guest's capped `reviewLogs` only add proofs and Agains.
  `dashboard.js` `rate` updates them live (`scheduling.noteRecall`, twins
  too); `store.joinProven` joins two windows, the later review of a card
  winning. `scripts/sync-test.js` covers two devices reviewing one card.
  Kana use the same rule: the kana cache's own `proven` (keyed `kana id|
  direction`), `kana.js` `rate` calling `noteRecall`, `data-ops`
  `refreshKanaProven` reading `kana_review_logs` after the kana sync, and
  `vocab.cardState(card, proven)` known only with a proof. A guest keeps no
  kana history, so there only reviews from then on prove.
- **Kana pairs** (`kana-data.js` `PAIRS_SOKUON` / `PAIRS_LONG`, groups
  `pair-sokuon` / `pair-long`): two raume rows told apart only by っ or a
  long vowel, each word a kana card (`pair-long:ビール|k2r`, so no new
  direction for `kana_cards`), its meaning and recording from its row. A card
  listens only when both words have a clip (`speech.hasClip`), else asks by
  meaning. New pair cards come from `PAIR_NEW_PER_DAY`, never New kana a
  day, counted from the cards met this study day (a card's `introduced`
  here, its row's `created_at`, the first review's time, from the account),
  so windows, reloads and devices agree; one card of a pair a session, held a day after its twin unless relearning.
  Right is Good, a miss Again; pairs keep no reading time and stay out of the
  kana counts. Every pair is a recorded N5 / N4 word but クッキー (the smoke
  test checks rows, readings and clips).
- **A class copy matches raume's row.** `customVocab.compareWithBuiltIn`
  lists each parsed word that raume's tables lack, or write, translate or
  romanise another way. Customise › Import still adds those rows, then says
  so in a notice and lists them under Import with what differs. A row opens
  its edit screen, which says what differs and offers **Use raume's**
  (`customVocab.builtInAsParsed` through `updateRow`, id and progress kept:
  raume's spelling, romaji and English); under the list, action rows apply
  it to every word or **Keep mine** empties the list and leaves the words
  as they are. The list is re-checked on every render and its row ids kept in
  `raume-import-flags` (browser-local) until each word matches or is kept.
  `node scripts/check-import.js <file>` runs the same check on an import
  file before it goes in (exit 1 on any difference).
- **One word, one schedule.** Twins (active cards with the same `wordKey`
  and direction) share their FSRS fields, never `reps` (each copy's own
  review count: the sync guard and the Reviews total). A review copies its
  result onto the twins (`scheduling.mirrorTwins`, pushed best effort by
  `dataOps.pushTwinCards`, guarded on the twin's reps, no review log).
  Every render lines up twins that drifted (`lineUpTwins`, signed in only
  after the first fetch): the first time on the stronger copy (stability),
  after that on the copy reviewed last (`cache.twinsLinedUp`). A push that
  fails is redone by the next line-up, since the copy is derived from the
  reviewed card, which syncs through the outbox. `scopedCards`,
  `computeStats` and `dueForecast` keep one card per word and direction
  (`onePerWord`, one copy's cards first).
- **Dashboard numbers** come from data already kept: word counts from the
  cards; today's words (`todayPractice`) from `readyToStudy`, the day's
  new-word allowance and today's tracker (`fresh` / `reviewed`), by word;
  "more due outside this selection" from `scheduling.readyOutside`, the words
  with a ready card that no copy in the chosen tables covers and that weren't
  reviewed today (a count only, drawn with the card and kept nowhere);
  the rings (`tableRings`) from the same words and `vocab.wordStateTest`, the
  row states Vocabulary's rings use, by table, or by a class table's
  `lessons` when it's the only one chosen; the charts from the
  review events (`review_logs`, 120 days, plus the outbox; guest
  `reviewLogs`), each word once a day.

### Sentence grammar

`data/grammar.js` names what each sentence shows: `{ id, name }`, the name in
plain English. A Sentences row's `grammar` is one of the ids, and the table's
Filter lists the names in the file's order; the ⓘ shows only the sentence's own
`pattern`. Grammar isn't taught here: no levels, explanations or screens of its
own. Each sentence's content checks (machine rules, review and source evidence
in `docs/sentence-evidence.json`) are in `docs/sentence-checks.md`.

### Class notes

`js/notes.js` (`RaumeStudy.notes`, the Library tab at `#notes`; one note at
`#notes/<id>`). Signed-in only: each note is one row of the `notes` table —
`title`, `note_date` (the lesson's date; the list sorts by it, newest first,
grouped by month), `size`, `source` (the mark: `class` / `mine` — an old `sakura` reads as unmarked —
or null; a later `add column`, so an account whose database predates it
still loads its notes, just without marks, until `supabase/schema.sql` is
re-run), and the file's whole text in `html` (≤ 5 MB, a check constraint). The list selects every column but `html`, through
`fetchAllRows`. There is no outbox: adding, renaming, re-dating, replacing
and deleting need a connection and say so when they fail (a written note's
own saves are the exception, below).

- **Device copy** — IndexedDB `raume-notes`, store `notes`, one record per
  note per account (`key` = `<user id>:<note id>`): the list's columns plus
  `html` once fetched. After each list load every note's text is fetched in
  the background, so the whole set opens offline; a note whose `updated_at`
  changed drops its stale text. Offline, the list comes from this copy.
  Signing out (or switching account) deletes the previous account's records.
- **Lesson notes** — a file with `<meta name="raume-note">` and an
  `article.rn` (the older lesson notes, made by a script now retired) is drawn into the page itself
  after an allowlist pass: text markup, ruby and simple SVG shapes only, and
  only `class`, `lang`, `data-tile` (a known tile hue), ARIA labels and SVG
  geometry and paint attributes (fill, stroke… with plain values only, never
  a `url(…)`) — scripts, styles, `style=""`, `on*`, links, images and
  embeds go. Its look is `.rn` in `css/site.css`; its study controls
  (`raume-notes-study` in `localStorage`), tap-to-reveal and tap-to-hear
  (`shared.speech`) are `notes.js`. Lesson notes are no longer made (see
  Converting below); the reader stays for the ones not converted yet.
- **Written notes** — `js/note-editor.js` (`RaumeStudy.noteEditor`,
  loaded before `notes.js`). Library › Notes › Add › Write a note inserts a row
  (`source` `mine`, today's date) and opens it in the editor; a written
  note is an HTML file with `<meta name="raume-note" content="written">`
  and an `article.rw` of blocks (`p`, `h1`–`h3`, `ul` / `ol`, `ul.rw-todo`
  with `li.rw-done`, `div.rw-tg` toggles, `blockquote`, `div.rw-co`
  callouts, `pre`, `hr`, `table` (a `thead` row of `th`, a `tbody` of `td`, no attributes; cells hold only inline text and `br`, every row the same width -- `fixTables` makes any table so, pasted or saved), `figure.rw-img` (`.rw-sq` for square corners) with a JPEG data URL ≤ 1600px) and
  inline `b i u s code a`, `mark.rw-hl` / `span.rw-c` with `data-c` (a tile
  hue). A row's colour is `data-bg` (the same hues) on a `p`, heading, `li`,
  `tr`, `blockquote`, `pre` or callout. `div.rw-toc` is the table of contents,
  saved empty and filled from the headings whenever the note is drawn or
  changed (`fillToc`). One allowlist (`clean`) runs on load, on save, on reading and on a paste holding a table (`text/html`, or tab-separated lines); a drawn table sits in a `div.rw-tbl` holder that is never saved. The
  editor is one `contenteditable` driven by `execCommand` (native IME);
  colours and inline code wrap the DOM directly. Undo is the editor's own
  (`record` / `history`): Safari refuses `execCommand("undo")` from a
  script, and DOM-built blocks never reach the native stack. Each step is
  the body's HTML plus the caret as a child-index path; typing coalesces
  after 500 ms idle, anything else records at once; ⌘Z / ⇧⌘Z / ⌘Y, the bar
  and `beforeinput` `historyUndo` / `historyRedo` all route there (≤ 100
  steps, ≤ 40 MB). `removeAround` handles Backspace / Delete next to a
  table, `hr` or `figure` that WebKit won't take apart. It saves 1.5 s
  after I stop and on Done (`title`, `html`, `size`); a failed save keeps
  the text in the device copy with `pending: true` (the list sync keeps it),
  sent again on `online` and after the next list load. Pictures decode via
  `createImageBitmap` (the CSP's `img-src` has no `blob:`). Reading draws it
  natively (`.rw` in `css/site.css`), furigana from `journal.segments`;
  drawn only, never saved: a `section.rw-sec` card per `h2` part
  (`sectionCards`), `table.rw-je` on a Japanese -> English table,
  `table.rw-stack` + `data-h` on one with over 14 kana or kanji in a cell,
  `span.rw-gl` round a cell's English line (`markPairTables`) --
  `serialize` unwraps or `clean` drops each.
- **Older lesson pages** — a page from the standalone lesson kit
  (`main.page` with `.st .jp` stacks and a `.tb-group` of `data-pref`
  buttons) is converted on open (`fromKit`): its classes mapped to `rn-*`,
  each `c-<colour>` section to `data-tile` (pink → clay), the section heads
  rebuilt, the toolbar, styles, script and how-to line dropped — then drawn
  as a lesson note. On upload it's named by its date, like the kit's notes ("Sat 21 Nov 2026", shown as the device writes English dates).
- **Any other HTML** — never enters the page. It's copied into
  `notes-frame.html` inside `<iframe sandbox="allow-same-origin allow-popups
  allow-popups-to-escape-sandbox allow-modals">`: no `allow-scripts`, so nothing in it can
  run (`allow-modals` is only for ⋯ › Print, which calls the frame's own
  `print()`), and the frame's own CSP (`script-src 'none'`, styles and https/data
  images and fonts allowed) is what the note's `<style>` and `style=""` are
  checked against. `allow-same-origin` only lets the app write the note in
  and measure it; the frame is sized to the note through a constructed
  stylesheet (no `style=""`). From `file://` the frame can't be reached, and
  the reader says so.
- **Converting to a written note** — ⋯ › Convert to Written Note
  (`convert` / `writtenHtml` in `notes.js`) replaces a lesson note, an
  older lesson page or any other HTML note with a written note under the
  same row (date and mark kept; a lesson's topic, its `h1`, becomes the
  note's name), saved through `saveWritten`. A lesson
  maps onto the editor's blocks (`writtenBlocks`): section heads → `h2`
  (subtitle, date line and topic dropped from the body), `.rn-h3` → `h3`, each `.rn-list` /
  `.rn-tiles` → a `table` (Japanese | English, or one column per stack
  under the list's own header, the English under its line), tips → `ul`
  (examples a nested list, keeping their romaji), `.rn-formula` → `ul`, kind cards →
  `div.rw-co`, a one-row list a paragraph; a lead glyph or particle is
  bold, an emoji plain; particles → bold `span.rw-c[data-c=blue]` (drawn in `--particle`: `markParticles`), `.rn-x` / `.rn-ok`
  → clay / green, a frequency-meter lead → `●●●○○`. Romaji elsewhere goes. Other HTML
  goes through the editor's allowlist as it is. The result passes
  `noteEditor.cleanHtml` before it's saved.
- **Lesson notes are no longer made.** New class notes are written in the
  app; the script that built `article.rn` notes is gone, and the ones
  already saved still render.

### Books

`notes.js`, Library › Books at `#notes/books`; a book opens at `#notes/<id>`.
A book is a `notes` row, so RLS, the device copy, offline and backup are the
notes' own, and no column was added: its `title` says what it is,
`book|<level>|<Japanese title>|<English title>` (`bookOf`), and every list,
count and search of notes leaves it out (`classNotes`).

- **The file**: `<meta name="raume-note" content="book">` and an `article.bk` of
  `section.bk-page` (a page of the paper book; its picture an `img` with a JPEG
  data URL), each `p.bk-s` a sentence:
  `.bk-jp` written `漢字(よみ)` and `{は}` with `|` where a line may break,
  `.bk-en`, and `data-at="start-end"`, its seconds in the recording. Then
  `ul.bk-words`, the story's words raume may not have: each `li` a line as
  Import takes it, tab-separated (a verb as its pair), with `data-note` (the
  grey note) and `data-adj` (`na` / `i`); `readBookWords` leaves out any the
  tables hold by now. Then `p.bk-credit`, and one `<audio>` whose `src` is the
  recording as a base64 data URL (the whole file ≤ 5 MB, as any note). Only text, times and the picture's
  data URL are read from it; `showBook` draws the rest through `journal.markupHtml`, so nothing in
  the file reaches the page as markup.
- **Words** link through `linkWords`, as the Journal's do. `otherWord` drops a
  kana match that is the end of another word (泣きました, 高かった, どうした),
  ある before a noun or ありません after じゃ. `readAs` checks the furigana: 家(いえ)
  is never 家(うち), 3本(ぼん) never a book. The book's own words join the index
  first (`addBookWords`, ids `book:n`), in every form of a verb or い-adjective
  and in kana (ぼくたち for 僕たち) unless raume has that kana; only they may
  hold a particle (水を切る) or explain a counter after a number.
  `otherScript` finds a word written in the other kana (ネコ, えび), never a verb.
  Particles never link, but for `aboutAt`: くらい / ぐらい straight after a
  number, with or without its counter (6分くらい, 3つぐらい), is "about".
- **Sound**: `playBook` turns the data URL into a blob on the first tap (the
  CSP's `media-src` allows `blob:`); `bookTick` stops at the sentence's or the
  book's end, or when another screen opens, marks the line being read and turns
  to its page. An open book is never redrawn by a sync (`rerender`) nor reloaded
  by an update (`appUpdate.atRest`): either would stop the recording.
- **My place**: `raume-book-pages` (`{ <note id>: [page, pages] }`, a synced
  preference; `readPlaces` / `savePlace`), nothing kept for a first page.
- **Content never goes in the repo**: a book's text, pictures and recording are its
  publisher's, kept only in the account.

### Journal

`js/journal.js` (`RaumeStudy.journal`, loaded before `notes.js`; Library ›
Journal at `#notes/journal`, a past day at `#notes/journal-YYYY-MM-DD` —
`notes.js` hands the page over for those ids). One record per day:
`{ day, s: [sentence], at, server, dirty, rev }`. A sentence is
`{ id, q, qjp, qen, how: "own", jp: [segments], en, parts }` (`q` the
question's id, `qjp` / `qen` its text as asked; a day written before the
questions has `sec`, one of the four old sections, instead, and reads as
one card per section):
`jp` is raume's segment format with `m: 1` on a reading set by hand,
`parts` the notes it's explained with (`t: word | verb | adj | particle |
grammar | slip`, `id`, `jp`, `base`, `en`, `cls`, `note`, a slip's `fix`).
The words are written once, when the sentence is added or edited — never
read again from the tables; its `grammar` and `slip` parts are worked out
afresh when it's shown, so a corrected rule reaches old sentences without
touching what is saved.

- **Questions**: `BANK`, by N5 pattern (`past`, `habit`, `adjPast`,
  `like`, `want`, `te`, `because`, `count`…), each line `topic|question|English`,
  written as `漢字(よみ)` with each particle as `{は}` (drawn semibold lavender), in
  standard spelling; each opens a small story (two or three questions:
  what and then what, where, who with, how it was, why), so the answer
  takes three sentences or more, never one fact or a yes or no; an id is
  pattern + place
  (`past12`), so lines are only ever added at the end of a list. `dealt(day)`
  gives a day's five: one fixed order of the bank (a seeded shuffle, laid
  out so a day's five differ in pattern and, where possible, topic), a day's
  block after the last, round and round every `length / 5` days — the same
  on every device, nothing stored. `raume-journal-count` (1–5, default 3, a
  synced preference) shows the first N, starting one further on each time
  round so every question gets its turn; an answered one stays shown. The reference smoke test checks every
  kanji has a reading and stroke data. After every draw the questions'
  words are underlined by Notes' own `notes.linkWordsIn` (one index for
  all of them), so a tap opens the word's popover; my sentences, fields
  and notes are never linked.
- **My own text**: `resegment(oldSegs, text)` keeps every old segment
  outside the changed stretch, reads the rest against a map of every table
  word and verb / adjective form under its kanji and its kana
  (`segmentText`), takes `漢字(よみ)` as a hand reading, and leaves an unknown
  kanji with `reading: ""`. The split is of the whole sentence: `piecesAt`
  lists every piece that could start at a character, `joinCost` says what can
  follow what, and `bestSplit` takes the cheapest path (few words, nothing
  left over). A kana word gets a note only when `sure`: not beside leftover
  kana, not two short words run together, and in both of two equal splits.
  Kana that fits several words (はし) notes each, with its kanji. A
  number and its counter are read by `speech.countKana` (shared.js);
  `readHere`, `falls` and `span` settle 中, 方, 降 and 一日 by the sentence;
  `NAMES` are read without a note. The smoke test reads all 227 table
  sentences in kana (no wrong word) and, with the question bank, in kanji
  (every reading). `grammarOf` names the
  sentence's joins and forms and its slips (an い-adjective or ～かった +
  でした; 今日, 昨日, 毎日… + に, unless the verb after it takes に: 今日になる).
  から is "because" after a finished clause and "from" after a noun; ～て、 needs
  a real て-form at the comma. Both are read again when a sentence is shown. Verbs conjugate through `vocabIndex.verbFormsOf`
  (also returning each form's segments), い-adjectives through
  `vocabIndex.adjFormsOf`, which Books' links use too.
- **Print**: ⋯ › Print… (today's ⋯ and a past day's) opens a sheet of
  From / To pop-up rows over the days with writing; `printRange` builds a
  `.jr-print` block in `#main` (the title, then an `article.rw` per range:
  a day's date as `h2`, each question as `h3`, the answers as `p`), so the
  written note's print rules set it, adds `body.jr-printing` (print hides
  everything else in `#main` but the logo) and clears both on `afterprint`.
- **Drafts**: `raume-journal-drafts` (`{ "YYYY-MM-DD:question id": text }`,
  browser-local) holds what's in a field until it's added.
- **Storage**: `localStorage` `raume-journal-v1:<user id | guest>`
  (`{ days, pulled }`). Signed in, `journal_entries` (`user_id`, `day`,
  `body` jsonb `{ v: 1, s }`, `updated_at` set by the `journal_touch`
  trigger; primary key `(user_id, day)`, owner-only RLS). Sync pulls rows
  newer than `pulled` (paged by day), replacing a day unless it's `dirty`
  here. Signing out (or switching account) drops the days from the device but
  for the dirty ones, which wait under their account's id. A dirty day is joined
  with the account's sentence by sentence
  (`joinDay`): `base` holds a stamp of each sentence as the account last had
  it, so a change or delete on either side is told from what the other never
  saw, and a sentence changed on both stays twice. Each dirty day goes up only
  over the `updated_at` it was made on; refused, the account's copy is read,
  joined and sent once more. Days still dirty count in the sync chip. Runs when the Journal
  renders, 1.2 s after a change, on `online` and on sign-in.

### Problem reports

`js/bug-reports.js` (`RaumeStudy.bugReports`, loaded after `notes.js`; reads
`.flashcards.dataOps` for the account) opens from the account menu's
`[data-menu-go="report"]` and Help's `[data-report-open]` card — it listens
for those clicks itself; the menu closes on any `data-menu-go` as usual. The
sheet reuses the table picker's `.tpick` glass sheet.

- **Signed in:** Supabase `bug_reports` is the store (RLS, own rows). The id
  is made on the device, so a report saved while the account didn't answer
  is kept in this device's copy with its `uid` and upserted (ignoring
  duplicates) the next time the sheet opens, on `online`, or on sign-in.
  Signing out with any still waiting asks first: keep them for this
  account's next sign-in here, or delete them from this device
  (bug-reports.js wraps `flashcards.signOut`; `shared.confirmSheet`'s
  `other` is the second, red choice).
  The list reads every column but `screenshot`; a report's screenshot loads
  when it's opened (`has_screenshot` says whether there is one).
- **This device's copy:** one list in IndexedDB `raume-bug-reports` (store
  `kv`, key `all`) — not localStorage, where a few screenshots would crowd
  out the guest flashcard cache; localStorage under the same key only where
  IndexedDB won't open.
- **Guest:** this device's copy only (entries without `uid`). Guest
  reports aren't moved into an account on sign-in — the two modes never mix.
- **A report:** `screen` (e.g. "Practice › Games › Word chain"; from Help,
  the screen Help was opened from), `body`, `device` (OS version, window
  size, home-screen app or browser, theme), `build` (Help's version
  line), `screenshot` (a JPEG data URL, ≤1600px long side), `fixed` /
  `fixed_at`, `created_at`.

### Reading all of an account's rows

Supabase (PostgREST) returns **at most 1000 rows per request**. Every "load all
my rows" read — `flashcards`, `kana_cards`, `custom_tables`, `custom_rows`, `notes`, and
the dashboard's `review_logs` windows — goes through `dataOps.fetchAllRows`,
which pages with `.order("id").range()` until a short page comes back. A plain
`.select()` silently stopped at 1000: past that, newly added cards were saved
but never loaded, so Add looked like it did nothing. Any new list query must
use the helper too.

### A login the database isn't ready for

Right after signing in, PostgREST can refuse the new login with 401
`PGRST303` "JWT issued at future": Supabase's sign-in server clock runs a
second or two ahead of the database's. The account then opened empty until
something loaded it again. The client is created with its own `fetch`
(`data-ops.js` `skewTolerantFetch`), which waits a second and sends a request
refused that way again, up to four times — every query, Notes included.

### Backup & restore

`js/flashcards/backup.js` (`RaumeStudy.flashcards.backup`) writes one file
format, `{format: "raume-backup", version: 3, exportedAt, data | account}`, in
both modes (`mode()`: `"device"` for a guest, `"account"` signed in). Version 2
added `account`, version 3 the Journal (both) and problem reports (account).
Older files still restore, leaving what they don't mention untouched; files
from a newer `version` are refused. A guest's problem reports (IndexedDB) aren't
in the file, and neither file holds Journal drafts (`raume-journal-drafts`): text
in a field not yet added, kept on that device only.

**Guest (`data`).** `buildBackup()` snapshots the guest
flashcard cache (`raume-flashcards-guest-v1`), the guest Kana cache
(`raume-kana-v1`), table customisations (`raume-table-custom`), the guest
custom vocabulary (`raume-custom-vocab-guest-v1`), Known kanji
(`raume-kanji-known`), word edits, finished puzzle games (`raume-puzzle-runs`), the Journal and
the preferences an account syncs (`dataOps.SYNCED_PREFS`, hidden words among them,
each kept as its own stored text). A backup
made before those last ones existed doesn't mention them, and restoring it leaves
the device's own untouched rather than clearing them. Built-in vocabulary is never
included (cards reference it by `vocab_id`). `parseBackup()` re-runs every
section through the same validator the live app loads it with
(`store.validateCache` / `validateKanaCache`, `customVocab.sanitize`), so a bad
file drops invalid records but can't produce an unreadable shape.
`applyBackup()` **replaces** those keys (a section
the backup lacked is cleared, not merged) and rolls every key back if any write
fails; the Settings tab then reloads the page so every module re-reads storage.
The keys come from constants those modules export
(`store.GUEST_CACHE_KEY` / `KANA_GUEST_KEY`, `tableCustom.STORAGE_KEY`,
`customVocab.GUEST_KEY`) rather than being repeated, so a renamed key carries
the backup along.

**Signed in (`account`).** The account is the only full copy (local caches
clear on sign-out; Supabase's free plan keeps no backups), so
`buildAccountBackup()` reads every row the account owns with the anon key —
`flashcards`, `review_logs`, `kana_cards`, `kana_review_logs`, the
`flashcard_settings` row, `custom_tables`, `custom_rows`, `stat_records`
(less its `use` rows), `bug_reports` and `notes` (html
four notes at a time; they can be 5 MB each) — through `fetchAllRows`, with
`user_id` stripped; `journal_entries`, which has no id, is paged by day.
`scripts/sync-test.js` fails when `schema.sql` has a table the file lacks.
What's queued on the device is sent first (`syncNow`), and Settings says if
some couldn't go. `restoreAccount()` **merges**: custom tables and words
are added by id (`upsert … ignoreDuplicates`); cards are matched on their
natural key (`vocab_id` / `kana_id` + `direction`), missing ones inserted,
and one the account has moved forward only when the file has more `reps`
(guarded on the account's reps, as a review is); reviews are remapped to the
account's card ids and added once (`client_review_id`); a missing settings
row comes back whole, otherwise every setting stays and each list or map
gains what the file adds (`mergedSettings`: word
edits newest-wins, preferences newer key by key, the higher longest streak;
an account with no cards yet takes the file's study settings too); stat rows -- and an older
file's stat blobs, which never go back into settings -- are added or replace an older value by the sync's own
rules (`mergeStats`); a note is added if missing and replaced
only by a newer `updated_at`; a Journal day gains the sentences it lacks. Nothing is ever deleted, so a restore that
fails part way is finished by running it again. Settings then reloads.

`raume-last-backup` (browser-local) is when this device last saved a
backup in either mode; the Save row shows it ("Today", "N days ago",
"Never") — the only reminder, as iOS can't run a background schedule.

`saveText()` saves the file (`downloadBackup()` for a guest): on iPhone / iPad through the share sheet
(`navigator.share({ files })`, when `navigator.canShare` accepts the file —
Save to Files, AirDrop, Mail), since an `<a download>` in the home-screen app
has nowhere to put it; everywhere else an `<a download>` on an object URL,
kept until the next backup or a minute later. It resolves `"shared"`,
`"download"` or `"cancelled"` (the sheet closed — not an error). An account
backup is read from the network first, which outlasts the tap WebKit needs
to open the share sheet, so when `needsShareTap()` Settings shows a "Your
backup is ready" sheet whose Save… tap opens it.

### localStorage keys

Signing out (`leaveDevice` in data-ops.js) clears the account's keys and
reloads, so guest mode never shows them:

- **Before:** `sendBeforeLeaving` syncs for up to 6 s; if `leftBehind` still
  finds something without a copy in the account, a sheet offers *Keep in This
  Browser* or *Delete and Sign Out*.
- **Kept:** groups the account may not hold in full, Journal drafts, a paused
  game and the import's differences move to `raume-kept-<user id>`; queued
  reviews, Journal days and notes wait under the account's id as before. Plain
  text: out of raume's sight, not encrypted.
- **Next sign-in:** `takeBack` joins them with what a guest made meanwhile.
- **A login that ended by itself** (signed out on another device, or while
  raume was closed) keeps everything unsynced, and the sign-in screen says so.
  An expired login offline isn't a sign-out: nothing moves.
- **Deleted:** all of it, with the account's queues, notes and use counts.
  `raume-delete-on-leave` (the time of the choice) tells my other windows.

All prefixed `raume-`:

- `raume-theme`, `raume-show-polite`
- `raume-show-romaji` — Options › Show › Romaji, `'1'` = on
- `raume-sentence-english` — Options › Show › English in sentences, `'1'` = on
  (off: each sentence's English is blurred until tapped, `sentenceCovered` in
  interactions.js)
- `raume-folded-categories` — the Vocabulary category headers folded shut
  (names; browser-local)
- `raume-table-filters` — the Filter left on each Vocabulary table's screen, `{
  "<table id>": { s: "new" | "tricky", l: ["1", "2"] } }` (lessons or grammar
  points in `l`; a table on All is absent; a synced preference)
- `raume-sidebar` — `'hidden'` when the wide window's sidebar is hidden
  (browser-local; theme-init.js applies it before first paint)
- `raume-palette` — Settings › Palette: `washi`, `sakura`, `matcha`, `indigo` or
  `sumi` (absent = Mist; a synced preference; theme-init.js sets `<html
  data-palette>` from it before first paint, `vocab.palette` in interactions.js
  changes it)
- `raume-table-views` — unused while shape views are off (`SHAPE_VIEWS_ON` in
  render.js); a shape-view table (calendar, months, counters, clock, kosoado,
  directions, family) I last left on List (`{ "26": "list" }`; absent = its
  shape; browser-local)
- `raume-highlight-progress` — the Options sheet's Highlight progress switch,
  `'0'` = off
- `raume-bug-reports` — problem reports kept on the device, only where IndexedDB
  won't open (see Problem reports)
- `raume-table-custom`, `raume-custom-vocab-*`, `raume-flashcards-*`,
  `raume-kana-*`
- `raume-games-setup` — the Puzzles and Games setup screens' last choices (`{
  puzzles, games }`, each mode / source / tables / script / size / sortBy /
  register / exercise; browser-local)
- `raume-games-saved` — a game left part-way, one per game mode (`{ v: 1, at,
  settings, puzzle, progress }`, the progress at its last question -- Match's at
  the start of its round; browser-local, never synced: cleared when the game is
  finished, ended or started afresh; `crosswords.js` `saveGame`), the guest
  flashcard cache's `reviewDays` (`{ "YYYY-MM-DD": [reviews, of cards in review,
  remembered] }`, 400 days kept, for the Stats screen's Recall tile,
  `dashboard.measuredRecall` over the last 30 days; signed in, both count a year
  of `review_logs` instead, once a day; the Recall fetch also reads the 30 days'
  `kana_review_logs` days for Stats' What I practised, as a kana card keeps only
  its latest review)
- `raume-answer-kana` — `"1"` while Settings › Card types › English to kana is
  on (English to romaji answered in kana; one en-ro card, so its row and English
  to romaji take turns; a synced preference; `store.answerInKana`, read by
  `vocab-index.js` for English → Romaji and reading cards)
- `raume-card-seconds` / `raume-kana-seconds` — Settings › Timer › Time per card
  / Time per kana in seconds (10, 15, 20 or 30; absent = off; synced
  preferences; `store.cardSeconds` / `kanaSeconds`, run by `shared.cardTimer`)
- `raume-app-badge` — `"1"` when Settings › App › Badge is on (browser-local;
  `bootstrap.js` recounts after every `store.onSave`, on visibility change and
  every five minutes)
- `raume-last-backup` — when this device last saved a backup (ISO time;
  browser-local)
- `raume-table-picker-recent` — the Customise table sheet's Recent tables (ids,
  newest first, at most four; browser-local)
- `raume-import-flags` — the imported words Customise › Import lists as not
  matching raume's tables (row ids; browser-local, dropped as each is fixed)
- `raume-custom-vocab-moved-v1` — the guest words each account has taken in
  (`{ <user id>: [row ids] }`; browser-local), so one deleted later isn't sent
  again from the guest copy
- `raume-use` — the use counts not yet confirmed by the account (`{ device,
  users: { <user id>: { <day>: row } } }`; browser-local, see Use counts)
- `raume-journal-v1:<user id | guest>` — the Journal's days on this device (see
  Journal)
- `raume-journal-drafts` — what's written in a Journal field and not added yet
  (browser-local)
- `raume-journal-count` — how many of the day's Journal questions show, 1–5
  (absent = 3; a synced preference)
- `raume-links` — Notes › Links, the sites I learn from (`[{ url, name, group
  }]`, in order; absent = none; a synced preference, `notes.js` `readLinks` /
  `saveLinks`)
- `raume-notes-study` — a lesson note's English / Furigana choices (a synced
  preference; the notes themselves live in IndexedDB `raume-notes`, see Class
  notes)
- `raume-review-days` — the days I reviewed in the last five weeks with whose
  they are (`{ owner, days }`; browser-local), so the Dashboard's streak draws
  right before the review history loads
- `raume-puzzle-runs` — every finished puzzle and game, for the Dashboard's
  Puzzles / Games cards and the Stats screen
  ([`js/flashcards/puzzle-runs.js`](../js/flashcards/puzzle-runs.js)): an array
  of `{ id, at, mode, n, ms, miss | right | help, setup, splits, missed }` —
  `mode` is match / listening / numbers / wordchain / sentences / crossword /
  arroword / wordsearch (plus `oddone`, `pictures`, `kanatiles` and `speedsort`,
  retired games whose logged runs keep their stats; `arroword` is Crossword's
  Arrows layout, counted under Crossword by `styleOf`, its bests keyed
  `setup|arrows`); `setup` is `source|script|count` (source `flashcards`,
  `tables:<ids>` or `tricky`; script `kana|type` for Word chain; Sentences is
  `sentences|both·polite·casual|count` (`|particles`, `|verbform` or `|meaning`
  added for those exercises); Numbers is `numbers|kind|count`, logged with no
  `missed` (its questions are no vocab ids), `missed` its sentence ids, typed
  since 2026-10 — older `kana` runs were the pick-from-four version); a Word
  chain run also keeps `help` (hints) when it used any; `ended` marks a Match /
  Listening game stopped early (only its finished rounds / answered words, with
  `sizes` = those Match rounds' pair counts — it counts everywhere except
  personal bests and the finish card's rank); `missed` the vocab ids a game
  caught me on (a wrong pair, a wrong answer, a revealed word or letter, a
  square Check marked wrong — Tricky words); a grid or word search is logged
  once when solved, never when revealed in full. Reset stats for a style adds a
  marker `{ mode, reset: true }` and drops that style's older games — the marker
  survives the union merge, so a reset stays reset on every device, and every
  count ignores that style's games up to its latest marker. One game is removed
  the same way (`puzzleRuns.remove(ids)`, run from the console: no screen offers
  it): a marker `{ mode: "removed", removes: <id> }`, a mode no older copy of
  raume reads, and every log the marker reaches drops that game; `isMarker`
  keeps both kinds out of every count and day. Newest 500 kept, plus any older
  game that still holds a record (a personal best, a style's best, Match's
  fastest round of a size) and each style's latest reset marker and every
  removal marker — a record only goes by being beaten or reset; signed in, each
  game is pushed best-effort as its own `stat_records` row and merged back on
  sign-in by id
- `raume-quiz-answers` — every Quiz answer
  ([`js/flashcards/quiz.js`](../js/flashcards/quiz.js)): an array of `{ id, at,
  v, d, r, t }` (vocab id, card type, 1 right / 0 wrong, `t: 1` on a missed
  question's second go, which By card type leaves out), saved as it's checked;
  it feeds Earlier answers and By card type and never touches a card or FSRS
  (answers before Quiz's latest reset marker in `raume-puzzle-runs` don't
  count). Each round is also a `raume-puzzle-runs` record, mode `quiz` (`n`
  first tries, `right`, `missed`, `setup` = source|lessons|card types), for Quiz
  stats; it never counts in a puzzle or game number or their Tricky words.
  Signed in, each answer is a `stat_records` row (`quiz`), merged back by id; a
  guest backup carries it
- `raume-kanji-write-outline` — Write it's Outline switch (a synced preference)
- `raume-kanji-known` — kanji, words *and kana* marked Known
  ([`js/vocab/kanji-known.js`](../js/vocab/kanji-known.js),
  `RaumeStudy.knownKanji`; the name predates words): `{ vocabId | kanaItemId: {
  k: 1|0, t: ms } }` (a kana by its item id, `hira-gojuon:あ`: known in the chart
  and Stats, out of the Kana drill), an un-mark kept as `k: 0` so a merge can
  tell it from never-marked (a marked word is Known and out of study, see
  `masteredVocab` above); signed in, each change is pushed best-effort as its
  own `stat_records` row and `fetchAllFromServer()` merges per kanji, newest
  change winning

Two more, both retry state for the account sync (see "Retrying a failed
account push" below), browser-local, never synced themselves:
`raume-custom-vocab-outbox-v1` (an ordered queue of custom-vocab writes that
haven't reached Supabase yet, each tagged with its account's `userId`) and
`raume-table-custom-dirty-v1` (a flag: the account's copy of table
customisations is stale). Plus the parked caches above. `sw-register.js` asks
for persistent storage (`navigator.storage.persist()`) so the browser doesn't
clear any of it under storage pressure.

**How much fits.** `localStorage` has its own limit, apart from the origin's
quota that `navigator.storage.estimate()` reports (tens of GB, for IndexedDB
and the service worker's cache), and nothing reports it. Measured on iPadOS
27.2 in the simulator: 5 MB an origin, a value of Latin text costing 1 byte a
character and one holding any Japanese 2. A card is ~310 characters, so a deck
of 3,400 takes 1.1 MB and every card type on every word ~4.5 MB. Notes and
pictures are in IndexedDB, so they never compete for it.

**A write that's refused** is never silent. What matters goes through
`shared.keep(key, value)`: it returns false and shows `.storage-toast` until a
later write of that key lands. Signed in, a word cache that won't fit is saved
without its never-studied cards (the account gives them back), so queued
reviews still reach the disk. A note refused by both the account and IndexedDB
keeps its editor open.

**Two windows.** Each keeps its caches in memory and saves them whole. Every
save of a word or Kana cache writes a stamp beside it (`<key>-rev`); a save or
a `storage` event that finds another window's stamp first takes that copy in
(`store.js` `joinCaches`): queued reviews by `clientReviewId`, each card from
the side further on, a setting or day count from the side that changed. Both
windows may then send one review, which is safe (see the outbox). Smaller
stores re-read themselves (`shared.onOtherWindow`).

**Who wins.** Reviews: all of them, each once. Preferences, word edits and
Known: the newer, key by key. Notes: both, the account's as it is and mine as a
copy (`notes.js` `updateNote` names the version an edit was made on; the times
it sent are kept, so a save whose reply was lost isn't taken for another
device's). Journal: both, sentence by sentence.

**The N5 journey.** `getCache().journey` is `{ mastered: { vocabId: day },
awards: { awardId: day } }` — every word ever mastered by its reviews
(`masteredWords(true)`: a mark by hand can come off, so it's left out), with
the local day it happened; `awards` holds only what was earned while raume
had awards, kept as a record and never added to.
`dashboard.js` `noteJourney()` adds to it on each Dashboard / Stats render and
session wrap-up, so the wrap-up can count the words a session mastered.
Guest mode: part of the cache, so a backup carries it. Signed in: one `stat_records` row
per mastered word and per old award — `fetchAllFromServer()` unions both sides
(`store.mergeJourney`, the earlier day winning) and pushes back what the
account lacks (`dataOps.saveJourneyRemote`, best-effort).

### Stats as rows

The journey, Known kanji, finished puzzles and games and Quiz answers are
records, so each entry is its own row of `stat_records` (`kind`, `key`,
`value`; unique per account, kind and key), never part of a blob a save
rewrites -- two devices saving close together can't drop each other's
entries. Kinds: `run` (a game, by its id), `quiz` (an answer, by its id), `mastered` / `award` (the day; the
earlier wins in a merge, the first written stays on the account), `kanji` (`{ k, t }`, newest wins) -- `dataOps` `statWins`. `keep` is retired (the old Leeches card):
any rows left are ignored. `run`, `quiz`, `mastered` and `award` are
written once (`ignoreDuplicates`); the others replace an older row. `quiz`
rows go up after the rest, apart: an account whose table predates that kind
(re-run `schema.sql`) refuses them without holding up the others.

- `fetchAllFromServer()` reads the rows (`readStats`, paged), remembers them
  as `statSeen`, hands each store its part, then pushes everything this
  device holds that the account lacks.
- Each change (`saveJourneyRemote`,
  `saveKnownKanjiRemote`, `savePuzzleRunsRemote`) goes through `pushStats`,
  which diffs against `statSeen` and sends only new or newer rows, one push
  at a time. Nothing is sent before this sign-in's first fetch (it couldn't
  tell a newer row from an older one); a failed push only logs a warning
  and the next fetch sends it.
- A project without the table yet (`PGRST205` / `42P01`) keeps these stats
  on the device until `schema.sql` is
  re-run; the next fetch then sends them all.

### Use counts

`js/flashcards/use-counts.js` (`RaumeStudy.flashcards.useCounts`, loaded
after `quiz.js`, before `dashboard.js`; reads `.flashcards.dataOps` and
`.store`) records how I use raume, signed in only, and sums it for Practice ›
Stats › Usage. Only the deployed app counts: on `localhost`, `127.x.x.x`,
`[::1]`, `*.localhost` or `file:` (`LOCAL`) it gathers and sends nothing,
and rows already in the account stay.

- **One row a study day per device:** `stat_records` kind `use`, key
  `<study day>|<device id>`, value `{ v, day, device, platform, rev, sessions,
  screens, controls, seconds, hourSeconds, hours }` (`v` 2; a `v` 1 row, from
  before `hourSeconds`, has none and never gains it). The device id is made once and kept
  with the counts (`raume-use`); clearing the device starts a new id, so an
  old row is never written over with a smaller one. Rows are never pruned.
- **What counts:** `sessions` (raume coming to the foreground); `screens`
  (an opening by screen name from the address: `table`, `kanji`,
  `practice/<tab>`, `journal`, `book`…, never which table, word or note --
  coming back to raume counts the screen again); `hours` (those openings by
  local hour, `"00"`-`"23"`); `controls` (taps on a fixed list: ids, classes,
  then words such as Filter or Study, a search field's focus, an Options row
  by its setting); `seconds` (estimated active time: at each touch, key,
  wheel or scroll, the time since the last one, five minutes at most, goes
  to the screen on show, the stretch up to going to the background included;
  nothing while hidden; a clock set back adds nothing); `hourSeconds` (the
  same time by local hour, a stretch across an hour split between the two, so
  a day's hours add up to its screens). Days are `store.studyDateStr` (4am to
  4am), so 00-03 sit in the evening before's row.
- **Never lost on the way:** taps add to memory, which goes onto the device
  (`shared.keep`) a second after a change and at once on `visibilitychange`
  hidden / `pagehide`; a refused write keeps them in memory. Each write bumps
  the day's `rev`. Sending (sign-in, back to the foreground, `online`, going
  to the background) upserts every day whose `rev` is past its `sent`, then
  marks `sent` with the `rev` it carried, so counts added mid-upload go next
  time. A past day leaves the device only after a read-back shows the
  account holding its `rev`; else `sent` drops and it goes again. Offline,
  or on a project whose check lacks `use`, it all waits on the device.
- **Apart from the learning stats:** `readStats`, the backup file and
  `mergeStats` all skip kind `use`; it has no `statWins` rule and no store.
- **Stats › Usage** (`dashboard.js` `usageHtml`, signed in only): `refresh()`
  reads the account's `use` rows (`fetchAllRows`), `summary()` joins them with
  the device's own by `day|device`, the higher `rev` winning, and sums one set
  of day totals (`seconds` of every device) into 14 days, 8 Monday weeks, 6
  months and an average over the periods with use. When: `hourSeconds` over
  30 days, only rows that have it, and the best three hours in a row. Where:
  `seconds` by screen over 30 days, top six and Other. Most used: `screens`
  and `controls` over 30 days, five each (three in a narrow column), and the
  main screens not opened. Under seven days with use the heading reads
  "collecting" and each card a line so far. Only the section redraws, when
  the account's rows arrive or Day / Week / Month changes.
- Signed out (or a guest) nothing is counted; what gathered before a sign-out
  stays with that account.

### Preferences and answer times

Every stat already lives in its own rows (reviews, cards, `stat_records`). Two things were device-only and now follow the
account (`supabase/schema.sql` adds both columns; until it's re-run they're
skipped, nothing else stops):

- **Answer times are review-row columns.** `review_logs.answer_ms` and
  `kana_review_logs.answer_ms` hold the ms from a card showing to a right
  answer (null for a miss, a time-out or a card left in the background),
  sent with the review from the outbox (`answerMs` on the entry). Signed in,
  `fetchKanaFromServer` rebuilds the kana cache's `times` (each kana's last
  three) from those rows plus queued reviews; the times this device kept
  before are set aside once as `legacyTimes` and stay in front. Guest mode
  keeps `times` locally as before. Word times aren't shown anywhere yet.
- **Preferences sync per key** (`dataOps.syncPrefs`), like iCloud's
  key-value store. `SYNCED_PREFS` lists the keys (`raume-answer-kana`,
  `raume-card-seconds`, `raume-kana-seconds`,
  `raume-dashboard-tables`, `raume-games-setup`, `raume-jlpt-filter`,
  `raume-show-polite`, `raume-show-romaji`, `raume-sentence-english`,
  `raume-highlight-progress`,
  `raume-folded-categories`, `raume-kanji-write-outline`,
  `raume-notes-study`, `raume-hidden-words`, `raume-palette`, `raume-journal-count`,
  `raume-links`, `raume-book-pages`, `raume-table-filters`). Each screen still reads and writes its own key;
  `notePrefChanges` compares every key with the last value seen
  (`raume-prefs-meta`: `seen`, `t` per key, `dirty`, `user`) and stamps a
  change with the time. `flashcard_settings.prefs` holds
  `{ key: { v, t } }`; on every account read the newer `t` wins key by key,
  and this device pushes back what it has newer. Values a device had before
  its first sync, or before an update added the key, get `t: 1` (`0` when
  unset), so the account's win. Checked every 30 s, on
  going to the background, on reconnect and **Sync now**; an applied value
  fires `raume:prefs-applied`: Practice redraws, and the reference page
  re-applies whichever Options differ (Show polite / romaji, Highlight
  progress, JLPT level, folded categories, the open table's Filter); other screens pick a value up
  the next time they read it. Device-only on purpose: the theme, the
  icon badge, drafts, backups, caches and outboxes.

### Retrying a failed account push

A lost login is handled before any of this: every request goes through
`skewTolerantFetch`, and a `401` from `/rest/v1/` runs `checkSessionSoon()`,
which asks supabase-js for the session (it renews an expired one). A new
token is adopted and `syncNow()` retries; no session at all sets
`authState.sessionLost`, which `getSyncState().signedOut` turns into the
chip's **Sign in** and the account menu's "Sign in" row. Nothing is reset:
signing back in as the same account clears the flag and syncs, and
`customVocab.applyRemote` keeps an owed row's local copy over the account's
older one, so a queued edit doesn't revert on the next fetch.

Reviews, table customisations, and custom vocabulary are all local-first --
the change applies immediately regardless of connectivity -- and all retried
automatically on reconnect (or the Flashcards page's "Sync now"), not just
attempted once and logged. `js/flashcards/data-ops.js`:

- **Reviews** (`logsOutbox` / kana's own outbox, in the flashcards cache) --
  the original pattern here; a queue of individual entries, replayed FIFO by
  `syncOutbox()`/`syncKanaOutbox()`, one entry shifted off on success, the
  whole run stopping (not dropping) on failure. A card update refused because
  the card moved on is replayed on the server's state -- unless the server's
  card already is this review (one rep past the base, this review's
  `last_review`): a request that timed out here can still have landed, and
  replaying it would count the review twice. Nor is one replayed when the
  server's `last_review` is as late or later (another device reviewed it
  since): its log stays, the card keeps the newer review's schedule.
  **A rating's Undo** (`dashboard.js` `rate` / `undoRating`, a minute; six
  seconds after a session's last card):
  the newest entry carries `holdUntil`, and `syncOutbox` stops at it in any
  window, so taking it back needs nothing from the account; the next rating,
  its time passing, the session's end, `pagehide` or raume going to the
  background releases it (its twins' copy is pushed then,
  and `noteJourney` waits for it, so an undone rating never dates a mastered
  word). Undo puts back the card, its twins, `proven`, today's
  lists, the streak, a guest's log and day totals, and the session. Its
  marker, the cache's `undone` (by review id, kept a day), makes a second
  window that already joined the rating drop it too (`store.applyUndone`).
- **Custom vocabulary** (`raume-custom-vocab-outbox-v1`) -- the same shape,
  applied to `js/vocab/custom-vocab.js`'s four remote writes: `*Queued`
  wrappers (`customVocabAddRowsQueued` etc.) store the operation
  (`{id, op, payload}`) before anything is sent, then `syncCvOutbox()` sends
  it the same FIFO way and takes it off once it lands, so closing raume
  mid-send loses nothing. A pull from the account (`applyRemote`)
  takes the account's copy: a row or table this device still holds but the
  account lacks was deleted on another device and goes here too -- only what
  this device still owes (`cvPendingIds()`: its queued adds,
  kept, and deletes, left out) and guest rows survive. (Before 2026-11-30 the
  whole local copy was sent back up, so a table deleted on one device came
  back from the next one that opened.) Deletes go 100 ids per request -- a
  700-word table's ids in one URL was refused.
- **Settings** (`pendingSettings` in the flashcards cache: column -> value)
  -- every `flashcard_settings` write that has to land: the study settings,
  directions, the streak, `paused_tables`, `kana_prefs`, `kana_fsrs`, the
  Fit to my reviews switch and fit.
  `pushSettings()` queues then tries; `syncSettings()` upserts the whole
  queue and clears only what landed (and wasn't changed again meanwhile). A
  batch the server rejects (a column an older schema lacks) is retried one
  column at a time, so the rest still land; only a column the server says
  it lacks (`PGRST204` / `42703`) is let go -- any other refusal, an expired
  sign-in say, keeps it queued. `fetchAllFromServer()` /
  `fetchKanaFromServer()` lay the queue over the row they read
  (`applyPendingSettings`), so an offline change isn't undone by a refresh,
  and whatever reached the account while it was being read -- reviews,
  settings, new cards, kana, table names and icons, my own words and tables
  -- is kept over the rows read (`noteLanded`);
  for the streak the two runs are joined (`joinStreaks`: touching or
  overlapping days count as one run, the longest run always kept).
  `syncSettings()` joins them too, reading the account's row before it
  writes a streak, so a device that slept while another studied can't put
  its old one back. The journey, Known
  kanji and puzzle runs don't need it -- the fetch merges both sides.
- **Word edits** (`raume-word-edits-dirty-v1`) -- the same dirty flag:
  `saveWordEditsRemoteQueued()` pushes the whole current object, one push at
  a time; on failure the flag is set and `syncWordEditsIfDirty()` retries on
  sign-in, on reconnect and with every sync. Each word carries its own
  timestamp, so a late retry never undoes a newer edit from another device.
- **Table customisations** (`raume-table-custom-dirty-v1`) -- a dirty flag
  set before the push and cleared once it lands, so a push cut short is
  retried at the next launch. The column holds every table, so
  `saveTableCustomRemote()` reads it and merges first
  (`tableCustom.mergeRemote`): per table the newer `t` wins, a cleared one
  included, and only then is it written, so another device's change to a
  different table stays. A refresh merges the same way and pushes back
  whatever the account lacks, which also heals two devices writing at once.
  The saved order (`__order`) is one record. A flag reading `1` is from
  before records had times: this device then wins a tie.

All four fold into one `getSyncState()` (`pending`, `online`, `syncing`,
`stalled`), so the Flashcards sync chip and the masthead account icon (green
= synced, amber = offline or something pending) both reflect every source,
not just reviews. `pendingItems()` gives the itemised version of the same
four sources (raw ids/payloads, not display text) -- the chip's **What's
pending?** toggle resolves each one back to a word/kana character via
`vocabIndex`/the kana id's embedded character for its detail list.

## Project layout

```
index.html             page shell; the <script> block documents load order
css/site.css            all styling + A4 print rules
js/
  theme-init.js         sets the theme and palette in <head>, before first paint
  config.js             Supabase URL + anon key
  shared.js             cross-feature helpers (HTML escape, dates and numbers in the device's English or British
                        English, kana scripts and pasted kana, ids, shuffle, plurals,
                        pronunciation playback, the iOS confirm sheet)
  sw-register.js        service-worker registration + persistent-storage request
  vocab/                the reference page
    kana-romaji.js       kana → romaji converter (the reading layer), and
                         romaji → kana (toKana: typed Word chain answers),
                         foldRomaji (one spelling per sound, shared by
                         flashcard answers and search)
    icons.js             curated line-icon set (a Lucide subset)
    icon-picker.js       the reusable icon picker
    table-custom.js      per-table names / icons / order
    kanji-known.js       kanji and words marked Known (green tiles / rows)
    custom-vocab.js      the reader's own rows / tables, merged into the dataset
    word-edits.js        the reader's edits to built-in words, patched onto the dataset
    kanji-write.js       the kanji sheet's Write it pad (stroke-order practice + judge)
    customize.js         the Customise page
    render.js            tables (rows built on open), nav, sorting
    interactions.js      routing, search, view modes, print, theme
  flashcards/            the Flashcards feature
    store.js             state + local storage
    vocab-index.js       lookup + answer checking
    scheduling.js        FSRS-6 + the session queue
    data-ops.js          auth, Supabase sync, guest store, streak
    backup.js            backup & restore: guest data or the whole account (JSON file)
    puzzle-runs.js       every finished puzzle and game: the log, its numbers, Tricky words, reset
    quiz.js              Quiz: the questions a pick of tables makes, every answer given (Earlier answers)
    use-counts.js        how I use raume: screens, controls, active time by screen and hour, a
                         `stat_records` row a day per device, signed in only; Stats › Usage's sums
    puzzle-pdf.js        Puzzles' Save as PDF: A4 canvases packed into a hand-written PDF
    puzzle-stats.js      the Stats screen for Puzzles and Games (a pushed screen)
    write-card.js        written cards' pad: a word written stroke by stroke, in kana or with its kanji
    sentence-card.js     a sentence's pieces, right orders and verb forms (Build, Verb form) + the en-sb card's board
    dashboard.js         the Dashboard tab (today's words, the rings, the streak), its pushed Stats screen (journey, word counts, charts) and Learned / Mastered word lists + the review session
    views.js             the Settings screens + a table's Study
    kana-data.js         built-in kana tables + practice groups
    kana.js              the Kana tab
    how-to-play.js       How to play: each puzzle and game's rules sheet (UI diagrams)
    crosswords.js        the Puzzles + Games tabs: crossword (numbered or arrows layout)/word search generator, play + print; Match, Listening, Numbers
    bootstrap.js         app shell + init
  journal.js            Library › Journal: my day in Japanese (today's questions,
                        my sentences saved as written; localStorage + journal_entries)
  note-editor.js        Notes › Write a note: the editor (blocks, bar, "/" menu, pictures)
                        and reading a written note (allowlist, furigana)
  notes.js              the Notes page: the reader's class notes (Supabase + IndexedDB),
                        lesson notes drawn natively, any other HTML in the sealed frame
  bug-reports.js        Report a Problem: the sheet (new report / My Reports / one report),
                        kept in Supabase `bug_reports` or, as a guest or offline, `raume-bug-reports`
notes-frame.html        the sealed page a non-lesson note is shown in (its own CSP, no scripts)
data/vocabulary.js      the vocabulary as plain data; every row has a permanent id
                        (adjective rows carry adj:"i" / adj:"na" for the type pill;
                        verb-pair rows carry verbClass:"godan" / "ichidan" / "irregular";
                        kanji rows -- type:"kanji", the N5 Kanji tables -- see below;
                        shape views are off (SHAPE_VIEWS_ON = false: viewOf() hands
                        every table no view, so each is its plain list); when on:
                        a table with view:"calendar" -- Days of the Month -- gets a
                        Calendar | List switch and one extra .cal-day cell per dated row;
                        view:"months" -- Months of the Year -- Year | List and the same
                        .cal-day cell per month (each English month name once, checked);
                        view:"counters" -- Counters -- a Grid | List switch and a
                        .ctr-card cell per row with counts: its 1-10 and 何 readings,
                        eleven hiragana forms, checked by validate-vocabulary.js;
                        view:"clock" -- Hours -- a Clock | List switch and a .clk-cell
                        per "N o'clock" row and 何時; each hour 1-12 once;
                        view:"minutes" -- Minutes -- a Clock | List switch and a
                        .min-cell per minute (1-10, every five to 55, 何分, 半), its
                        slice a CSS background; each once;
                        view:"kosoado" -- This, That & Over There -- a Grid | List
                        switch and a .ksd-cell per word, placed by its first sound
                        and the rest; the twelve こそあ words once each;
                        view:"directions" -- Directions & Position -- a Positions |
                        List switch and a .dir-cell per word; the 14 positions and 4
                        directions once each; view:"family" -- Family -- a Family |
                        List switch, My family | Someone's family (data-fam on the
                        section, not stored) and a .fam-person / .fam-head cell per
                        word, keyed by the word; each of its 22 words once;
                        view:"opposites" -- Adjectives -- an Opposites | List switch
                        and an .opp-cell per row, its group, order and size from
                        render.js OPP_DRAWN / OPP_PAIRS / OPP_COLOURS by vocab id;
                        view:"day" -- Time of Day -- a Day | List switch and a
                        .day-cell per word, keyed by the word, data-now on the
                        tbody; each of its 13 words once; view:"weeks" -- Weeks,
                        Months & Years -- a Timeline | List switch and a .tl-cell
                        per word, keyed by the word; each of its 15 points in time once)
                        A table may also carry groupBy (Verbs: "verbClass"): its rows
                        are built group by group (render.js GROUPS), each under a
                        tr.row-group-head; sorting by a column hides those, a third
                        tap restores the groups (vocab.unsortTable)
                        (Everyday Sentences rows carry tiles: the sentence split into
                        the pieces the Sentences game puts in order)
data/kanji-strokes.js   kanji stroke order from KanjiVG (CC BY-SA 3.0, see NOTICE): the N5 and N4 kanji,
                        then (paths only) every other kanji the vocabulary uses; runs after first paint
data/kana-strokes.js    every kana's stroke order (and ー), same source + licence
data/word-readings.js   where each compound's reading divides between its kanji (hand-written, for
                        mono-ruby), and the words read only as a whole; the validator checks both
data/kanji-readings.js  each N5 / N4 kanji's words for Kanji to reading (kc-ro), readings
                        checked against JmdictFurigana (CC BY-SA 4.0, see NOTICE)
data/pitch-accents.js   where the voice drops in each word (Kanjium, CC BY-SA 4.0, see NOTICE), with
                        the helpers render.js and scripts/generate-audio.js share
data/grammar.js         what each sentence's grammar is called (see "Sentence grammar")
data/numbers.js         the Numbers game's questions: digits + reading, made by rules, read by the game
                        and scripts/generate-audio.js; only one with a recording is ever asked
data/jlpt-words.js      the JLPT word lists, N5–N1 (Waller, CC BY, see NOTICE), to level a word I add;
                        fetched by Customise only, and final: the lists no longer change
vendor/                 vendored ts-fsrs + supabase-js
fonts/                  self-hosted Inter (SIL OFL)
audio/                  prerendered pronunciation clips — see "Pronunciation audio" below
                        (not committed until generated; absent means Web Speech only)
supabase/schema.sql     Postgres tables + Row Level Security
sw.js                   service worker (offline app shell)
manifest.webmanifest    PWA manifest
favicon.png             48px favicon (index.html links this, not the master icon)
icons/                  PWA app icons — see scripts/generate-icons.py; launch/ = iOS launch images (generate-launch-images.py)
brand/                  the raume logo kit, not served: logo.png (the master app icon, the mark on
                        white; source of the app icons), every lockup and size in light/ and dark/
scripts/                vocab validator, import checker, id (generate-vocab-ids.js) + icon +
                        launch-image + audio generators, the deploy's CSS-comment strip + asset
                        stamping, smoke + sync + SW tests, the sentence checks (sentence-checks.js),
                        their test (sentence-checks-test.js) and report
docs/guide/             raume in pictures (not served): README.md, its pictures, and screens/, the
                        plain screenshots generate-guide-images.py crops and numbers them from
private-notes/          gitignored: my own class files
```

## Pronunciation audio

Every built-in word/phrase reading gets a prerendered clip so playback sounds
like a native speaker instead of the robotic-ish Web Speech API; anything not
in `data/vocabulary.js` (custom/imported vocab) has no clip and always uses
Web Speech.

- **Engine**: [VOICEVOX](https://voicevox.hiroshiba.jp/) — free, no account,
  no API key, runs as a local HTTP server. Generation only ever happens in
  `.github/workflows/generate-audio.yml`, triggered manually from the Actions
  tab; it is never part of `pages.yml` or any push-triggered deploy, and
  never runs on a contributor's machine automatically.
- **Filenames are content-addressed**: `scripts/generate-audio.js` computes
  `audio/<hash>.mp3` from an FNV-1a hash of `AUDIO_GEN_VERSION + "|" +
  <reading text>`, plus `audio/manifest.json` (the sorted list of hashes that
  exist). `js/shared.js` computes the identical hash at runtime and plays the
  file when the manifest lists it — the two copies of the hash function and
  `AUDIO_GEN_VERSION` **must be bumped together** if the voice or synthesis
  params ever change, so old and new audio never collide under one hash.
  Readings come from `jpSpokenOf` (`js/vocab/render.js`, mirrored in the
  script): the reading `jpReadingOf` builds (kanji read via its furigana,
  never guessed), except a particle standing alone — は / へ are said わ / え.
  It keys on the row's particle segment, not the text, so 歯 (は) keeps "ha";
  inside a phrase the voice reads particles right by itself. A word listed in
  `data/pitch-accents.js` adds its accent, はし|1, so 箸 and 橋 are two
  recordings, and the script makes the voice drop exactly there. Every speaker
  and auto-play (tables, flashcards, puzzles, games) goes through it.
  Beside the rows' readings the script also collects a counter's `counts`
  (the Counters grid's 1-10 + 何 tiles), each kanji's `on` / `kun`
  readings as its sheet speaks them (hiragana, okurigana dot dropped), and
  every word in `data/kanji-readings.js` (Kanji to reading speaks it) and
  every question in `data/numbers.js`, each recorded whole, never joined.
- **Regenerating** (from the GitHub Actions tab, "Generate pronunciation
  audio" workflow):
  1. Run with mode `preview` — asks the engine's own `GET /speakers` for its
     real character/style list (never hardcoded — the id-to-character
     mapping lives in the compiled voice library, not anywhere source code
     can see it), picks a handful of "ノーマル" (Normal) styles, and
     synthesises the sample words in each. Download the `audio-preview`
     artifact: the clips plus a `PREVIEW_SPEAKERS.txt` naming which speaker
     id is which character, straight from the engine.
  2. Listen, then run again with mode `full` and the chosen `speaker_id`
     input — generates every vocabulary reading in that one voice, and
     prunes any clip whose reading no longer exists. With `--words` the
     script leaves the Numbers game's clips alone.
     Mode `numbers` first makes 22 sample numbers in that voice
     (`audio-numbers` artifact), to hear how long kana comes out.
  3. Download the `audio-full` artifact and unzip it over `audio/` in the
     repo (replaces `manifest.json`, adds/removes `*.mp3`). The workflow does
     not commit anything itself — commit `audio/` normally afterward.
- **Licensing**: VOICEVOX's character voice libraries require a credit line
  naming the voice wherever the audio is used. **Once a voice is chosen,
  update the credit in `README.md`'s Licence section** to
  `VOICEVOX:<character name>` for that specific voice.
- **Caching**: `sw.js` keeps prerendered clips in their own `raume-audio-v1`
  cache, separate from the per-deploy `raume-<sha>` cache — content-addressed
  filenames never change, so this cache survives a normal deploy instead of
  being wiped and re-downloaded every time. Clips are cached lazily, not
  precached at install, keeping the initial install small: a review card
  fetches its word's clip as it shows (`speech.preload`), so the answer's
  sound starts the instant it reveals, and rating drops a clip that hasn't
  started yet (`speech.dropPending`), so it never plays over the next card.
  A player asks for byte ranges, which the host answers with a 206 the
  Cache API won't store — so the worker fetches the whole file (no
  `Range`), caches that, and cuts the requested range from it (WebKit
  won't play media without a 206). Failed responses are never cached.
  The list of clips, `audio/manifest.json`, is versioned and precached like a
  script (`index.html`'s `raume-recordings` meta holds its URL), so the page
  never reads an older deploy's list and leaves a new clip's word to the
  device's voice.
- **A session's recordings** (`speech.prefetch`): starting a review, Quiz or
  Kana session fetches the clips its sound cards play (Sound to English /
  romaji, Kana pairs' two words), so they play offline once fetched. Only
  that session's clips, only those `raume-audio-v1` lacks (checked first,
  then remembered for the page), three at a time in session order, each
  given 20 s. The page writes them to the worker's audio cache itself, as
  no worker answers on a first visit. Nothing waits on it: a failed, stalled
  or offline request is let go, that card falls back as before, and the next
  session tries again. `scripts/sw-test.js` covers it end to end.
- **Playback speed**: both paths play at 0.8x (`js/shared.js`) — VOICEVOX's
  and the Web Speech API's default (1x) both read faster than is easy to
  follow for a learner sounding out an unfamiliar word.

## PWA and offline

Installable and offline-capable once visited.

- **Android / Chrome / Edge** show an install prompt automatically; `sw.js`
  precaches the app shell and caches versioned assets as I browse.
- **iOS / Safari** — Share → Add to Home Screen. The `apple-touch-icon` and
  `apple-mobile-web-app-*` tags in `index.html` handle the icon, name, and
  chrome-less launch. The `apple-touch-startup-image` links (one per iPhone /
  iPad screen size, light and dark) show raume's ground colour while the app
  starts instead of a white page -- iOS saves the matching one when the app is
  added to the Home Screen, so an existing install needs re-adding to get it.
  Plain colour, no logo (Apple's launch-screen guidance); built by
  `scripts/generate-launch-images.py` into `icons/launch/`.
- The service-worker cache is named `raume-<sha>` — one per deploy, previous one
  dropped on activate. Installing a new deploy copies every file whose URL
  (content hash) didn't change over from the previous cache, and the fonts
  too (stale-while-revalidate refreshes those); the page, the manifest, the
  icons and changed files are downloaded. The icons are always refetched
  because the browser seldom requests them through the worker, so a copied
  old icon would otherwise stay forever. Only the precache list in `sw.js`
  has to stay in sync with what `index.html` requests.
- Opening the app is network-first (the newest page names the newest asset
  URLs), but waits at most 3 s (`NAV_TIMEOUT_MS`): on a weak signal it opens
  the cached shell instead of sitting blank, and the late answer still
  refreshes the cache for next time. `notes-frame.html` (the Notes page's
  sealed frame) is precached and is a page load of its own: offline it falls
  back to itself, never to the app shell.
- **Self-updating** (`js/sw-register.js`): each time the app comes back on
  screen it calls `registration.update()`; a new worker takes over at once
  (`skipWaiting` + `clients.claim`), and on `controllerchange` the page
  reloads -- only within 15 s of coming back and only at rest (no study
  focus mode, note editor, open `role="dialog"`, focused field or a search
  with text on any page), else it waits for the next return. The first
  install's `controllerchange` is ignored. The check and the reload live on
  `RaumeStudy.appUpdate` so the flashcards smoke test drives them with a
  stand-in service worker. `js/pull-refresh.js` (touch) stays as the manual
  reload.
- App icons are generated from `brand/logo.png` (the master icon:
  the raume mark -- Fuji, the sun, clouds and a wave -- on a white 1024px
  square) by `scripts/generate-icons.py`: 192/512 PWA icons, maskable
  copies and a 180px `apple-touch-icon.png` for iOS. The same script makes the
  48px `favicon.png` from `brand/light/raume-mark-1024.png`, the bare mark with
  no background.
  `brand/logo.png` itself is not served. Rerun the script after editing
  it; it needs Pillow (dev-time only).
- The in-app logo: `icons/logo-horizontal.png` (the desktop / iPad top
  bar) and `icons/logo-vertical.png` (the foot of Help's About raume), each with a
  `-dark` copy whose letters are near white (#fbfcfe; light: #282b35); CSS shows the one
  for the resolved theme. `icons/logo-print.svg` is the lockup redrawn in pale
  greys for paper (printed pages and the puzzle PDF); it has no copy in `brand/`.
  They are precached bare, like the app icons.
  `brand/` holds the full logo kit (vertical, horizontal, app icon, mark,
  every size, light and dark) as the source for any new use.

## Development

```bash
npm run validate            # check every JS file parses + the vocab data is well-formed (no deps)
npm install && npm test     # render the page in jsdom and exercise it; sync, SW and sentence tests too
node scripts/smoke-test.js games   # just one area: reference | flashcards | games
node scripts/sync-test.js          # sync, two windows, full storage, backups, on an in-memory account
npm run generate:vocab-ids  # assign ids to any new vocab rows
node scripts/check-import.js words.tsv   # an import file vs raume's own rows: missing, spelt, translated or romanised another way
node scripts/sentence-report.js --tatoeba # each sentence's status, stale evidence, level questions, source candidates
npm run generate:icons      # rebuild the favicon + PWA icons from brand/ (Pillow)
npm run generate:launch     # rebuild icons/launch/ (--group-ground launch images; re-run after changing it or adding a device size)
npm run vendor:libs         # re-copy the vendored libs after a version bump
python3 scripts/generate-guide-images.py   # redraw docs/guide/*.webp after replacing a screenshot in docs/guide/screens/ (Pillow)
```

Verb rows also carry `particles: [{ p: "を", role: "what you eat" }]` — the core
arguments a verb takes (`p` may be a pair like `"に / へ"`), `[]` for none — and 好き /
嫌い / 上手 / 下手 carry `が`. `npm run validate` requires the field on every verb and
checks each entry is a known particle with a role.

`npm run validate` also guards the い/な-adjective tags (`adj` / `adjNote` on a vocab
row): an `adj: "i"` reading must end in い; a `な`-adjective whose reading ends in い
(きれい, 嫌い, 有名) and an い-adjective in the いい family (いい, かっこいい →
よくない) must each carry an `adjNote`; `かわいい` is the one listed exception
(`REGULAR_II_ADJECTIVES`). A mis-tagged adjective fails the check instead of
shipping a wrong badge. An optional `usageNote` (多い, 古い, 遊ぶ) is a usage trap on a
regular adjective or verb — on a word it needs an `adj`; it keeps the plain
badge and shows in the word's panel.

An optional `jlpt` (5 = N5 … 1 = N1) is the word's JLPT level, assigned from
the Tanos / Waller lists (via the open `yomitan-jlpt-vocab` data, matched by
writing, then by reading + meaning), with an N5 class's basics those lists
file higher or leave out — greetings, counters, numbers, dates, times,
country names and their X人 / X語 — set to 5 by hand; every N5 kanji row is
5. City and sight names aren't vocabulary, so no table holds them; countries stay.
Foods outside the lists carry no `jlpt`: they
render as level 0 (`data-jlpt="0"`, "Not on the JLPT lists" in the ⓘ), a
value every level filter takes like any other — Options, the `n0` token,
the Dashboard's `jlpt:0`, the games' `levels`, the Stats JLPT card. Never a
guessed level. Each
Everyday Sentences row has a level too: its hardest word's, by raume's own
row for the word (an unlisted word counts for nothing). Its grammar doesn't
count: an N5-word sentence showing an N4 point is N5 (reviewed 2026-12-18,
`docs/sentence-checks.md`). The Sentences game filters by it.
Audited 2026-11-26: a word written like a different word in the lists
(十分 "10 minutes" vs "enough", おや "parent" vs "oh!", レバー "liver" vs
"lever") takes its own meaning's level, or none; a set of words at one
stage of study shares one level (小学生 / 中学生 / 高校生 N4). Rows render it as `data-jlpt` (the
Options › JLPT level filter: `body[data-jlpt-filter]` in CSS, `.level-empty`
on tables / headings / directory links left with none; the search's `n4`
token) and a `.level-note` the ⓘ reads. Options › JLPT level is a
checklist on a page pushed inside the sheet (`.opt-page`, `showOptionsPage`
in `interactions.js`; `#levelValue` names the choice on the main page): `body[data-jlpt-filter="5,4"]`, rows outside it `.level-out`; per
device (`raume-jlpt-filter`, "5,4"). A custom row's own level (`custom_rows.jlpt`) wins; without one, at merge time
(`custom-vocab.js` `builtInLevels`) it takes the level of the built-in word
written the same, else of the one read the same when that reading has a
single level. A word raume doesn't have is looked up in `data/jlpt-words.js`
(`listLevel`: written and read the same, else read the same with a meaning in
common, the easiest level winning) and keeps what it finds as its own level.
Customise fetches that file the first time one of its word screens opens
(`loadLists`), which also levels older words (`fillLevels`); what no list has
is listed under the import that brought it. Its `enNote` comes the same way (`builtInNotes`), from the
built-in word written and read the same with a meaning in common
(`shared.shareMeaning`; a homograph's level comes from its own sense too) --
a custom row stores none, so a
class copy's meaning stays what I type and its context shows as raume's
does. Puzzles / Games setup carries a `levels` list — none (All)
or any of "5"…"1" (`wordPool()` filters by the vocab index's `jlpt`; Tricky
words ignores it; a setup saved with the older single `level` is read as a
one-item list).

`english` holds only what a learner types; context for it goes in an optional
`enNote` (どの: `english: "which"`, `enNote: "before a noun"`). The note follows
the English in grey on the same line in the tables, under an English prompt or answer in
Flashcards, and in parentheses in lists and puzzle clues — it's never part of a
right answer. Parentheses left in `english` are optional words inside the answer
itself ("one pair (of shoes)"); answer-checking accepts it with or without them,
and every list and card draws them in grey (`shared.englishHtml`, `.en-paren`).
An optional `accept` (`["large"]` on 大きい) lists other right answers for the
same meaning: they count when typed and never show anywhere. American words and
spellings need no `accept`: `vocab-index.js` has one list of each
(`ALSO_CALLED`, `VERB_ALSO_CALLED`, `SPELLINGS`), applied to every row and
custom word when the index is built. A verb has its own list, so "elevator"
answers エレベーター and never "to lift".
An optional `alsoRead` (`["あす"]` on 明日) lists another standard reading of the
same written word, in hiragana; a verb lists both forms (`["えがく", "えがきます"]`
on 描く). It counts where the reading is typed from the
English or the bare word (`en-ro`, `jk-ro`), in romaji or kana, and never shows.
A copy of the word in a class table takes it too. `validate-vocabulary.js` fails
if it's another row's reading.
An optional `example` on a word (`{ jp, english }`: あの車, "that car over there")
shows in Japanese under its flashcard's answer, never with the question, and with
its English as a line in the row's ⓘ. The card's note drops "before a noun", which
the phrase shows; the tables keep it.
`enNote` is English only. Japanese that helps with a word (a phrase it lives in,
`infoNote: "のどがかわく: to get thirsty"`, or a kanji's other word) goes in an
optional `infoNote`: one plain line in the row's ⓘ, under the meaning in a
kanji's sheet, and never in a flashcard answer. Every kanji in it carries its
furigana as `{足|た}りる` (consecutive kanji share one: `{三時半|さんじはん}`);
`validate-vocabulary.js` fails on a bare kanji, or on Japanese in an `enNote`.

A sentence row (Everyday Sentences) adds what the Sentences game plays
(Grammar's Sentence Patterns table was folded into it on 2026-11-26, ids
kept, so any flashcards on its 11 sentences keep their history):
`pattern` (its grammar, behind the ⓘ, a kanji's reading marked as in an
`infoNote` and checked the same way), `tiles` (the sentence cut into the
pieces Build deals — joined, exactly its Japanese; no kanji run is ever cut)
and, for 77 of them, `mainVerb` (`{ tile, id, span? }` — the piece holding the
sentence's main verb, `span` pieces long, and the verb-pair row it is a form
of; Verb form blanks it). `mainVerb` is marked by hand, only where the
English alone settles the form: never a mid-sentence て-form, a
〜ています / 〜てください helper, an invitation (〜ませんか, casual 〜ない？) or
an idiom whose tense differs from the English (つかれた "I'm tired").
`validate` checks the tile range, that `id` is a verb and that the piece uses
only that verb's kanji; the games smoke test checks every marked piece is one
of the verb's own forms.

A `kanji` row (the N5 Kanji and N4 Kanji tables, `tableClass: "vocab-kanji"`,
the Kanji section, `jlpt` 5 or 4) holds one character: `jp` is that kanji with the reading the speaker
says, `romaji` every reading a learner might type (`"yama / san"` — any one
counts), `english` its meaning, `on` (katakana) and `kun` (hiragana, a `.` before
okurigana: `"み.る"`) the readings its level teaches plus every reading
raume's own words give it (上(あ)げる, 出(しゅっ)発; `validate` fails on one it
lacks), `strokes`, its `radical` (`{ r, name, en }` —
the radical, its Japanese name in hiragana, an English gloss; `sortOnly: true` when
it's only the dictionary's filing slot, like 乙 in 九), and an optional `example`
word (`{ jp, english }`) that contains it. `validate` checks all of that and that
no kanji appears twice. In Flashcards a kanji gets jp-en, prompted by the
bare character (`vocab-index.js` `entry.kanji`), kc-ro (its words in
`data/kanji-readings.js`) and en-wk; Puzzles skips the kanji
tables. The sheet's *Words with* list is computed, not stored
(`render.js` `wordsWithKanji`); its stroke-order drawing reads
`data/kanji-strokes.js` (`RaumeStudy.data.kanjiStrokes`: per kanji, `p` the stroke
paths in order on KanjiVG's 109x109 grid, `n` each stroke number's position). That
file is adapted from KanjiVG, CC BY-SA 3.0 — with `data/kana-strokes.js` (same
shape, `p` only; written cards), not under LICENSE.md
(`data/kanji-strokes.LICENSE.txt`, NOTICE; credited with links on the Help page
and in README, not on each sheet). Keep the Help credit for as long as the data is used;
it isn't on the launch path: `index.html` only preloads it (a `<link rel="preload">`, so the
deploy still stamps its `?v=`), and `bootstrap.js` `loadKanjiStrokes` runs it right after
the first paint, then rebuilds the vocab index (en-wk cards need it) and redraws Practice
unless a review is under way. Never load it on demand: it stays precached. The smoke
test checks every kanji has as many strokes there as its row's `strokes`. Its ⓘ explainers are copy in `render.js`
`KANJI_HELP`, kanji marked `{漢字|かんじ}` for furigana.

Every `verb-pair` row carries the same idea for its group: `verbClass` (`"godan"`
/ `"ichidan"` / `"irregular"`) drives the 五段/一段/変格 badge, and `verbNote` marks
the handful worth a second look (切る/帰る — 五段 despite looking 一段; 来る — its
kanji reading itself changes) with the outlined badge + a footnote. `validate`
checks the classification against the two forms already in the data: an
`"ichidan"` verb's polite form must be its plain form with る swapped for ます and
nothing else touched; a `"godan"` verb ending in -eru/-iru without a `verbNote`
fails, since it would silently read as ichidan in the UI.

- Run `validate` before committing data changes, and `test` before anything
  touching `js/vocab/` or `js/flashcards/`.
- The smoke test (`scripts/smoke-test.js`) is DOM-coupled — expect to update its
  assertions when the markup changes on purpose, and add coverage for new
  behaviour. It runs in three areas, each on a fresh page: **reference** (the
  tables, search, Options, Customise, the Help page), **flashcards** (guest
  mode, reviews, Dashboard, Kana, Settings, Help from Practice) and
  **games** (Puzzles, Games, their stats). With no area named it runs all three
  as parallel processes; `--serial` runs them in one page, in order. A new
  check goes in the area it exercises; a helper more than one area needs goes
  at the top of `main()`. An area that depends on earlier state sets it up
  itself when run alone (games enters guest mode on Practice). The page's
  `Math.random` draws from one seed per area, printed first, so a failure
  reruns exactly: `SMOKE_SEED=<seed> node scripts/smoke-test.js <area>`. A
  puzzle grid there makes every attempt rather than stopping after ~150 ms,
  so a busy machine draws the same randomness as an idle one.
  Fixed counts (rows, tables, kanji, verbs) and Help's line rules (140
  characters at most, none said twice) live in `validate`, so a content change
  needs no smoke run; `npm test` runs the sync test beside the smoke areas.
  The page runs
  on an http origin (`http://raume.test/`) served from the repo, so
  localStorage works and every persistence check really runs (a `file://` page
  in jsdom can't store anything); a refused write is tested with
  `withoutStorage()`. Each area ends with a page-health check that fails on an
  uncaught page error, a missing file or any off-site request. It **cannot** reach Supabase, so the signed-in path needs a manual
  check.
- Testing the service worker needs a real server (`python3 -m http.server`) —
  browsers won't register one on `file://`. Everything else works from `file://`.

## Deploying

Pushing `main` triggers the GitHub Pages workflow
(`.github/workflows/pages.yml`), which first runs `npm run validate`, then
`npm ci` and the full `npm test` (smoke, sync, service-worker and sentence tests;
any failure stops the deploy, so a broken push never goes live), then strips the stylesheet's comments
(`node scripts/strip-css-comments.js` -- about half of `css/site.css`
gzipped; the source keeps them), swaps the cache-busting token for each
asset's content hash (`node scripts/stamp-asset-versions.js`), puts the commit
SHA in the service-worker cache name, stamps Help's version line (the text between
`<!--build-->` and `<!--/build-->` in `index.html` becomes
"Version 1.0 (512) · 2 Oct 2026, 22:09 CEST" — `package.json`'s `version`
(a trailing `.0` dropped), the build number (`git rev-list --count HEAD`, so the
checkout fetches the full history) and the commit time in Warsaw) and deploys only what the app serves --
`index.html`, `notes-frame.html`, `manifest.webmanifest`, `favicon.png`,
`sw.js`, `.nojekyll`, the licence files and `audio/ css/ data/ fonts/ icons/
js/ vendor/`, copied into `_site/`. A new top-level file the app loads has
to join that list; `scripts/sw-test.js` fails when the worker precaches one
it lacks.
Bump `version` for a release worth naming; the build number moves by itself. Set the repo's Pages source to "GitHub Actions" once.

`.github/workflows/tests.yml` runs the same `npm test` by hand only
(`workflow_dispatch`), for a test run without a deploy; a push never
triggers it, so the suite runs once per push. Both install with `npm ci`
from the tracked `package-lock.json`, so a deploy tests the exact versions
I tested here; a registry outage still holds one up.

`.github/workflows/generate-audio.yml` is separate and manual-only
(`workflow_dispatch`, not triggered by push) — see "Pronunciation audio"
above. It never runs as part of a deploy.
