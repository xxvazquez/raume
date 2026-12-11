# raume

A fast, static reference for Japanese food, kitchen and N5 vocabulary, with an
FSRS-scheduled flashcards trainer built on top. Made for quick lookups while
cooking or studying, and for printing clean A4 study sheets.

**Live at [xxvazquez.github.io/raume](https://xxvazquez.github.io/raume/)**

|               |                                                                                                     |
| ------------- | --------------------------------------------------------------------------------------------------- |
| **Reference** | Vocabulary and Kanji tables — furigana, search, audio, print                                        |
| **Practice**  | FSRS-6 flashcards (up to six directions per word, plus verb forms), a kana drill, puzzles and games |
| **Notes**     | My own class notes, private to my account, and my Journal                                           |
| **Storage**   | Guest (this browser only) or a Supabase account that syncs                                          |
| **Stack**     | Plain HTML, CSS and `<script>` tags — no framework, no build step                                   |

## Contents

- [Quick start](#quick-start)
- [The reference](#the-reference)
  - [Sections](#sections) · [Finding words](#finding-words) ·
    [Reading the tables](#reading-the-tables) · [Kanji](#kanji) ·
    [Options](#options) · [Making it mine](#making-it-mine) ·
    [Class notes](#class-notes) · [Journal](#journal) ·
    [Around the app](#around-the-app)
- [Practice](#practice)
  - [How cards work](#how-cards-work) · [Reviewing](#reviewing) ·
    [Writing cards](#writing-cards) · [Screens](#screens) ·
    [Dashboard](#dashboard) · [Kana trainer](#kana-trainer) ·
    [Puzzles](#puzzles) · [Games](#games) · [Stats](#stats)
- [Accounts and storage](#accounts-and-storage)
- [Development](#development)
- [License](#license)

---

## Quick start

Open `index.html` in a browser — it runs straight from `file://`, nothing to
install. A local server is only needed to test the service worker (offline):

```bash
python3 -m http.server
```

---

## The reference

### Sections

| Section        | What's in it                                                                          |
| -------------- | ------------------------------------------------------------------------------------- |
| **Vocabulary** | The landing page: words by topic, then by kind, as a textbook's glossary groups them  |
| **Kanji**      | The 102 N5 kanji in seven themes — see [Kanji](#kanji)                                |
| **Notes**      | My class notes and my diary — see [Class notes](#class-notes) and [Journal](#journal) |
| **Practice**   | Flashcards, the Kana drill, Puzzles and Games — see [Practice](#practice)             |

Vocabulary holds:

- **Topics** — Around Town, Food & Kitchen, Numbers & Counting, People & Daily
  Life, Time & Calendar, and **World** (Countries, Capital Cities, Languages &
  Nationalities, Famous Places).
- **Word Types** — Verbs (plain and polite), Adjectives (い / な), Adverbs &
  Linking Words.
- **Small Words** — Particles, Question Words, This / That / Over There
  (こそあど).
- **Everyday Sentences** — 211 N5 sentences at the end of People & Daily Life,
  polite and casual (casual ones in grey). Each row's details name the
  grammar it shows.

A sentence breaks onto a new line only where a teacher would break it on the
board: between phrases (このかばんは | いくらですか), never inside a word or
before an ending (べんきょうしています stays whole). A second utterance starts
its own line (高い！ / もう少し安いの、ある？). The same holds in every
Sentences exercise.

### Finding words

One search field for every section — Japanese, kana, romaji or English;
`/` jumps to it.

- Results rank exact → starts with → ends with → contains, words before
  sentences, as one list under one set of column headers.
- The match is highlighted. A match through a reading tints the word as
  written (sukoshi → 少し), never its furigana.
- A single letter only finds words that start with it.
- A word that's also in one of my class tables shows once, in raume's table,
  with "Also in:" and the class table's name under its meaning.
- A table's full name, in any case, shows every word in that table.
- The bar stays as it is while I type (**Tables** dims). Clearing the search
  puts back the tables I had open.
- Nothing found shows **No Results for "…"** where the tables were, with what
  else to try.

<details>
<summary><b>What search understands</b></summary>

- Kana finds a kanji word by its reading (たべ → 食べる).
- Romaji works with or without long vowels and in a Japanese keyboard's
  spellings (*kohi*, *mittu*, *honnya*), and finds a verb's polite form
  (*tabemasu*).
- English matches where a word starts (*eat* finds *to eat*, not *heat*). A
  verb's *to* is never needed, and any one meaning typed whole is an exact
  match (*see* finds *to see, to watch* first).
- A plural or an article finds the word when nothing matches as typed
  (*bananas*, *a banana*).
- **n5** … **n1**, typed as a word of its own, keeps to that JLPT level:
  **n4** lists them all, **n4 eat** only those matching *eat*. **n0** finds
  the words not on the JLPT lists.
- Only visible columns are searched, plus romaji.

</details>

|                     |                                                                                                   |
| ------------------- | ------------------------------------------------------------------------------------------------- |
| **Recent searches** | Tap the empty field for my last eight. **×** removes one, **Clear** all. Only searches I used that found something are kept, on this device |
| **Tables**          | The list button in the pinned search bar: every table in the section, with counts, mine marked    |
| **Topic headers**   | In Vocabulary, tap one to fold its tables away. Search still looks inside                         |
| **Opening a table** | A Vocabulary table opens as its own screen, with the name, its word count, a search field with **Filter** beside it, **⋯** and **Study** on one row (the search and **Filter** under it on a phone) and a progress bar under it once I've studied some of it. The search narrows just that table, matching like the main search; **Filter** picks **All**, **New** or **Tricky**, with their counts, and in a class table whose words carry their lessons, one lesson or several (**All lessons** for the lot). **‹** goes back to the list where I left it. Kanji tables open in place |
| **Back to top**     | Tap the section I'm on to scroll to the top; tap again to go to its start                         |
| **URL**             | Follows the view (`#kanji`, `#table-15`, `#notes/journal`, `#practice/games`, `#practice/stats`…), so any view can be bookmarked and a reload lands back on it |

### Reading the tables

|                     |                                                                                         |
| ------------------- | --------------------------------------------------------------------------------------- |
| **Columns**         | **Japanese** (with furigana) and **English**. Tap a word for its **romaji**, or turn on Options › Show › **Romaji** for every row. Context for a meaning ("before a noun") follows the English in grey |
| **Furigana**        | On every kanji, unless Options › Show › **Furigana** is off. Words are spelled as a native writes them (怖い, 猫, 勉強), in kana only where Japanese is (りんご, きれい). Consecutive kanji share one reading (三十三歳 → さんじゅうさんさい), and each reading starts where its kanji start |
| **Katakana**        | Hover or tap any katakana to see its romaji                                             |
| **Particles**       | Lavender and semibold everywhere; tap one for how it's read (は is "wa")                 |
| **Speaker**         | A recorded native voice; my own words use the device's voice. A particle on its own is said as one: は "wa", へ "e" (歯, tooth, stays "ha") |
| **Sorting**         | The English header sorts A–Z / Z–A. Tables taught as a sequence (counting, days, こそあど, particles, family…) open in that order |
| **Verb groups**     | **Verbs** lists u-verbs, ru-verbs and irregular verbs under their own headers, each A–Z. Sorting by English sets the headers aside; a third tap brings them back |
| **Sentence tables** | A table of my own that's mostly sentences shows the Japanese on its own line, English under it |
| **Lists only**      | Every table opens as its plain list; the shape views (calendar, clock, grids) are off   |
| **Word details**    | A row with grammar to explain has a quiet ⓘ; it or the English opens the word's panel — a sheet on a phone, beside the row on an iPad. Off while the English is covered, so it can't give the answer away |
| **JLPT levels**     | N5 to N1, from the Tanos / Waller lists. What an N5 class teaches first (greetings, counters, numbers, dates, times, countries with their 〜人 and 〜語) counts as N5 |

<details>
<summary><b>How JLPT levels are set</b></summary>

- A sentence takes the level of its grammar or of its hardest word, whichever
  is harder (〜てる, 〜にします, 〜ことがすき are N4).
- City and sight names, and foods the lists leave out, say plainly that
  they're **not on the JLPT lists** — topic words, never given a guessed level.
- My own words, class tables included, take the level of the same word in
  raume's tables, and its grey note (*romantic*, *near you*) beside the
  meaning.

</details>

The word's panel shows, under the word and its meaning:

| Part          | What it shows                                                                 |
| ------------- | ----------------------------------------------------------------------------- |
| **Type**      | い- or な-adjective, u-verb, ru-verb or irregular verb, beside the romaji (tap the word) |
| **Notes**     | Where a word breaks its pattern (きれい, いい, 切る, 帰る, 来る), usage traps (多い doesn't go right before a noun; 遊ぶ isn't for sports), a phrase it lives in |
| **Pattern**   | A sentence's grammar (〜ことがすき)                                           |
| **Particles** | The particles a word takes, e.g. 聞く: を *what you listen to*, に *who you ask* |
| **Forms**     | A verb's polite and plain forms side by side — now, negative, past, past negative (書かない, 行った, 来(こ)ない, ある → ない) — then its て-form (行って, 来(き)て). The stem is in ink and the ending tinted, so what changes stands out |

The JLPT level stays out of it: levels are for filtering. Mimetic words
(*mochimochi*) are 擬態語, not adjectives, and get no type.

### Kanji

|                  |                                                                                           |
| ---------------- | ----------------------------------------------------------------------------------------- |
| **Grid**         | Each theme is a grid of tiles: the kanji, its on (katakana) and kun (hiragana) readings and its first meaning. Themes run in teaching order, kanji in natural order (一 二 三…) |
| **Kanji sheet**  | Tap a tile: each reading with romaji and a speaker, stroke count, radical with the other N5 kanji sharing it, an example word, and **Words with** it. **‹ / ›**, a sideways swipe or `←` / `→` step through the table, stopping at either end. The ⓘ beside **Readings** and **Writing** explains each for a beginner |
| **Stroke order** | The sheet draws the kanji stroke by stroke, each stroke numbered; **Replay** draws it again |
| **Write it**     | A pad under the drawing: draw each stroke in order. A right stroke snaps clean, a wrong one shakes and counts a miss, three misses show a hint. **Outline** shows the kanji to trace. Then **Again** or **Next kanji**. Practice only |
| **Known**        | **Mark as known** turns the tile teal with a check; the Dashboard counts them. Synced when signed in |
| **Flashcards**   | A table's ⋯ › **Study** adds its kanji and starts a round. Two cards per kanji: meaning (山 → mountain) and one reading in romaji (*yama* or *san*). Kanji stay out of Puzzles |

### Options

The **Options** button — a popover on desktop, a bottom sheet on a phone. A
dot on it means something is off its default.

| Option                            | Does                                                                        |
| --------------------------------- | --------------------------------------------------------------------------- |
| **Japanese / Furigana / English** | Hide a column (never both text columns)                                     |
| **Romaji**                        | Every word's romaji under it, in every table. Off by default                |
| **JLPT level**                    | One row; it opens **All levels**, or one level or several (N5 + N4, **Not on the lists**). Tables, topics and search keep to them |
| **Cover answers**                 | Blanks the English (and the kanji readings); tap a row to reveal it         |
| **Show polite**                   | Switches verbs to 〜ます. Only while the Verbs table is open                |
| **Highlight progress**            | The rows' known, tricky and learning rings and the table rings, on or off together |
| **Expand all · Print**            | Open every table; **Print** opens **This section** or **Whole reference**, as A4 |
| **Customise**                     | Opens [Customise](#making-it-mine): names, icons, order, hidden tables, my words. Stays while I search, when Expand all and Print step out |
| **On the rows**                   | Folded at the foot of the sheet: what the marks mean (Known, Tricky, Learning, Irregular), and the ⋯         |

### Making it mine

|                     |                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------ |
| **Hold a word**     | Hold a row (or right-click it): **Play**, **Copy**, **Mark as known**, **Edit**, **Hide row** |
| **Edit a word**     | Change a built-in word's Japanese (readings in brackets: お茶(ちゃ)), romaji, English and grey note. It changes everywhere, flashcard history kept. **Restore original** undoes it |
| **Known words**     | A small teal ring with a dot before the word. Mark them myself, or a word turns teal once I've known its meaning in flashcards for three weeks. **Mark as not known** always wins |
| **Tricky words**    | A broken honey ring for a word I keep forgetting in flashcards. Known wins over it. A word I'm still learning gets half a teal ring, a new one an empty grey ring |
| **Study**           | On a table's screen: the words its filter and search show join my flashcards if they aren't in yet, and Practice opens on their due and new cards (all of them when nothing is due) |
| **Table rings**     | A small ring on each Vocabulary table's row: known teal, tricky honey, learning pale teal, the rest grey. A hold gives the numbers ("9 of 18 known, 2 tricky") |
| **Irregular words** | Exceptions (irregular verbs, 4 / 7 / 9) are written in red                           |
| **Hide a row**      | Hold the row, then **Hide row**: the word leaves its tables and my flashcards, on every device. **Show all** brings it back, progress kept |
| **Hide a table**    | ⋯ › **Hide table** removes it from the pages, Tables list and search; its **Show** switch in Customise brings it back. Its words stay in my flashcards |
| **Undo**            | Hiding or deleting shows **Undo** at the bottom for a few seconds                    |
| **Icon names**      | Point at an icon-only button, or touch and hold it, to see its name                  |

**Customise** (at the foot of Options, on Vocabulary and Kanji) is three
screens: **Vocabulary tables**, **Kanji tables** and **My words**.

|                      |                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------ |
| **A table**          | Tap it for its **Name**, **Icon and colour** (about 165 icons or my own upload, nine muted colours), **Show in Vocabulary** and **Restore original** |
| **Order**            | **Edit**, then drag a grip (or ↑ / ↓) to move a table or a category; **Done** ends it. Tables run A–Z until I move one |
| **Add a word**       | To any table. The **Table** picker searches by name or category, recent picks on top |
| **Import a list**    | Paste text or a `.csv` / `.txt`, one word per line (below). A word the table already has is skipped, but still takes any lessons the list gives it; skipped rows are listed with the reason. A word raume's own tables lack or write, translate or romanise another way is still added, but a notice says so and Import lists it: tap it to edit it or **Use raume's**, or settle the whole list with **Use raume's for 3 words** or **Keep mine** |
| **New table**        | Needs an account. Its **Category** is a Vocabulary category or a new one I name      |
| **Words I've added** | Each table holding my words; tap one to search them, a word to edit or delete it (or swipe it left). Deleting a word has **Undo**; deleting a table asks first |

```
帰(かえ)る,kaeru,to return
食(た)べ物(もの),tabemono,food
今日[きょう],kyou,today
帰(かえ)る / 帰(かえ)ります,kaeru / kaerimasu,to go home
```

Every kanji takes its own reading in `( )`, so each reading sits over its
kanji. A word read only as a whole (今日, 大人) takes one in `[ ]`. Three
columns pasted from a spreadsheet work too, and a fourth there names the class
lessons a word was taught in (`3`, `2, 4`), which its table's filter can pick.
My own words work everywhere — furigana, search, print, audio, every flashcard
direction — and sync when signed in.

### Class notes

The **Notes** tab: my class notes, written here or added as HTML files,
**private to my account** (Supabase behind Row Level Security — never in Git
or on the public site). Needs an account.

|                      |                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------- |
| **Add**              | **Write a note** (below), or pick where files are from (Class, Mine or none), then `.html` files up to 5 MB each |
| **List**             | Newest lesson first, by month, under one row: **Lessons \| Journal**, the search with **Filter** beside it, and **Add**. A note's date is its lesson date, else the file's. **Filter** picks **All**, **Class** or **Mine** once any note is marked |
| **Lesson notes**     | Older notes drawn as raume screens: sections in order and colour, folding lists, tap the Japanese for romaji. **⋯** › **Convert to Written Note** makes one an ordinary note I can edit (asks first, can't be undone) |
| **Reading bar**      | **Quiz** covers the Japanese I should produce; the search glyph searches the note; **⋯** › **English** / **Furigana** hide those lines |
| **Edit**             | Every line becomes editable, with ⊖ to delete a row. **Done** saves, **Cancel** puts it back |
| **Search**           | The field over the list searches every note (offline too), keeps to the filter and carries into the note I open |
| **⋯ on a note**      | **Print**, **Mark as**, **Rename**, **Lesson date**, **Replace**, **Convert to Written Note**, **Delete** (asks first) |
| **Print**            | The note alone on A4, or Save as PDF from the print sheet (on iPhone, Share › Print, then Save to Files). Every section and fold open, nothing covered, always light with no fills to save ink; rows and headings never split across pages, empty rows left out |
| **Other HTML**       | Older lesson-kit pages are drawn the same way; anything else shows as written, in a sealed frame where nothing runs |
| **Offline**          | Every note is also kept on the device; signing out removes that copy. An edit made offline goes up once I'm back; if another device changed the note meanwhile, mine arrives beside it as an "(offline copy)" note, so neither edit is lost |

<details>
<summary><b>Writing a note</b></summary>

- What I see while writing is the finished note: text, three headings,
  bulleted / numbered / to-do lists, toggles, quotes, callouts, code, tables,
  dividers, pictures and a **Table of contents**: the note's headings, each
  jumping to its part, always up to date.
- A bar above the keyboard (under the top bar on iPad) holds **+** (blocks),
  **Aa** (bold, italic, underline, strikethrough, code, link, highlight, text
  colour), a to-do list, a picture and undo / redo. **/** opens the block
  list, narrowing as I type.
- Beside the line I'm on, a grip moves it: hold and drag it anywhere, or
  tap it for **Add below** (a new line with the block list), **Move up**,
  **Move down**, **Turn into** and **Delete** (`⇧⌘↑` / `⇧⌘↓` too).
- **Row colour**, in the grip's menu and in **Aa**, gives a row a pastel
  background: a line, a heading, one list item or one table row, or every row
  I've selected. It prints as a thin frame. These, the highlights and the
  text colours are the four colours of the palette I've chosen.
- Undo (the bar, `⌘Z`, the iPad keyboard or a shake) takes back any change,
  a typed run of words at a time, blocks and tables too.
- Deleting across a table, divider or picture takes the whole block;
  Backspace after a divider or picture deletes it. Tapping a divider picks
  it (tinted), so its grip or Backspace deletes it.
- Markdown at the start of a line: `#`, `##`, `###`, `-`, `1.`, `[]`, `>` or
  ` ``` ` and a space; `---` makes a divider.
- Pictures (Photos, Files or pasted) are shrunk on the device; tapping one
  chooses **Rounded** or **Square** corners, or deletes it.
- **Tables** start with a header row. Tab or Return moves to the next cell
  (past the last, a new row); Shift-Return breaks a line in a cell; Backspace
  in an empty row deletes it; **⋯** adds or deletes a row, a column or the
  table. A table copied from a note, a web page, Numbers or a spreadsheet
  pastes as a table.
- It saves as I write; **Done** closes it, **Edit** reopens it, both always
  in reach at the top and keeping my place in the note. Offline, changes wait
  on the device.
- Reading it adds furigana on words raume knows; to-dos tick, toggles open
  and wide tables scroll sideways.
- Each part (a large heading) reads as its own card. A Japanese | English
  table reads as a word list, and on a phone its rows stack, the English
  under the Japanese in grey; so do tables with sentences on both sides.

</details>

### Journal

Notes › **Journal** (Lessons | Journal over the list): my day, written by me
in Japanese, the way a teacher sets a diary. Works signed out too.

|                         |                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------- |
| **The day**             | Today's date in Japanese, then one card per question: the question, what I wrote for it, and a field with Add (↑, or `⌘Return`). Return starts a new line and the field grows, so an answer can run long; each line or sentence becomes its own row; an unfinished line stays as a draft. The speaker by the date reads the whole entry |
| **Questions**           | Asked in Japanese with their readings, the form of the answer already in them. Each opens a small story, two or three questions (何時に起きましたか。起きてから、何をしましたか。), so an answer takes three sentences or more. Their English stays blurred until I tap it, so I read the Japanese first; my own sentences' English shows only when I tap one. A bank of 380, N5 grammar and words only, each practising one pattern; a day's questions spread across patterns and topics. Words in raume's tables have a dotted underline: tap one for its reading, meaning and speaker, and **Open in Vocabulary** for its row (**‹ Notes** comes back). Numbers, dates, particles and words I know stay plain |
| **How many**            | ⋯ at the end of the **Lessons \| Journal** row picks 1 to 5 questions a day (3 at first), synced across my devices. Lowering it never hides a question I've answered |
| **Rarely the same**     | A question comes back only after the whole bank has gone round (76 days), and every device gets the same ones on the same day |
| **What I write**        | Known words get their readings (さむい finds 寒い), particles after a known noun turn lavender, **漢字(かんじ)** sets a reading by hand. A kanji with no reading stays bare, dotted underline |
| **Tap a sentence**      | Romaji and English, then **Check** (a beginner's two commonest slips, ✕ / ✓: さむいでした → さむかったです), **Words** (dictionary form and what happened to it), **Particles** and **Grammar**. **Edit** changes the Japanese and adds my English, keeping every piece I didn't touch |
| **Words in this entry** | Folded at the foot: each word with New / In Practice |
| **Past days**           | Under today, by month: the date and the first sentence. Each opens as a pushed screen (‹ Journal), each answer under its question, and can still be changed |
| **Saved as written**    | A sentence keeps its own Japanese, English, word notes and question, so an old entry never changes under me |
| **Print**               | ⋯ › **Print…** on today or a past day: **From** and **To** pick the day on screen or a run of days, printed on A4 like a written note — each day's date, its questions and what I wrote under them |
| **Offline and sync**    | Saved on the device as I write. Signed in, a changed day goes up a moment later, others come down when the Journal opens, and the later edit of a day wins |

### Around the app

|                      |                                                                                     |
| -------------------- | ----------------------------------------------------------------------------------- |
| **Print**            | A4 under the raume logo: one table (its ⋯ › **Print**), the section or everything (Options). **Cmd+P** prints what's open: the table, a search's results, or just the list of tables. Folded tables still print; a long one runs on under its header, never splitting a row. **Japanese** or **English** off, or **Cover answers**, leaves that column blank to write in. A Kanji table prints as a teacher's handout, six tiles a row: each kanji's stroke order, numbered, its readings (a key under the title says which is on'yomi and which kun'yomi), its stroke count, meaning and an example word. No fills, to save ink |
| **Theme**            | System, Light or Dark, applied before the first paint                               |
| **Help**             | **Help** in the sidebar (the **?** at the top on a tablet, the account menu on a phone): a search over every line, **How do I…** (where to find what I keep looking for), five topics, **Report a Problem** and **About raume** (privacy, **Support raume** on [Ko-fi](https://ko-fi.com/raume), the licences, the version). From Practice it opens at Reviewing |
| **Text size**        | Follows the iPhone / iPad text size, up to about a third larger; print keeps its own |
| **Screen sizes**     | Phone: a tab bar at the bottom and a large title per screen. Tablet: captioned top icons. Desktop and iPad on its side: a sidebar with the sections, Help and Account, hidden or shown with the glyph beside the logo |
| **Version**          | The deployed commit and its date, at the foot of Help › About raume                 |
| **Report a Problem** | Account menu and Help: where (filled in), what went wrong, an optional screenshot. **My Reports** lists them Open or Fixed; **Copy All Open Reports** copies them as text. Kept in my account when signed in, on this device as a guest |

The **account button** (the person icon; its dot is **teal** when synced,
**amber** when something is waiting; on a phone only at a section's top, not
on a screen with a back button) opens one menu: who I'm signed in as,
**Account** (or **Sign in**), **Report a Problem**, **Support raume** and
**Sign out** — plus **Appearance** (beside the sidebar it's a row of its own)
and, on a phone, **Help**. Sign out asks first if something hasn't synced.

---

## Practice

Flashcards, the Kana drill, Puzzles and Games. A table's **Study** is how words
join my flashcards; **Hide row** keeps one out.

### How cards work

- Real **FSRS-6** scheduling via
  [`ts-fsrs`](https://github.com/open-spaced-repetition/ts-fsrs).
- **Fit to my reviews** (Settings › Word cards, on by default): once 150
  words have had a review a day or more after they were new, how long a new
  word lasts after its first answer is fitted to my own reviews, refitted
  daily (FSRS's own first optimizer step). Until then, or off, FSRS's
  defaults; the rest of the schedule always is.
- Up to six cards per word, each named for what I see and what I answer:

  | How I answer    | Cards                                                                     |
  | --------------- | ------------------------------------------------------------------------- |
  | Typed           | Japanese → English, Japanese → romaji, Romaji → English, English → romaji |
  | Written by hand | English → kana, English → kanji (opt-in)                                  |
  | Verb forms      | **Polite form** (〜ません, 〜ました, 〜ませんでした, て-form), **Plain form** (〜ない, 〜た, 〜なかった) (opt-in) |

- **Card types** in Settings draws each one with an example word (食べる →
  to eat, to eat → たべる), one switch each, grouped as above. In a review
  the field's placeholder says what to type, and a written card says
  **Write it in kana** or **in kanji** above the pad.
- **Type readings in kana** (Settings) has English → romaji take the
  reading in kana: romaji turns into kana as I type, or I use a Japanese
  keyboard. It counts when it spells the reading or sounds like it (こうひい
  for コーヒー).
- **Time per card** (Settings, off by default): 10, 15, 20 or
  30 seconds a card. A thin line under the toolbar runs down; at the end the
  answer shows as a miss, **Again** picked. Cards written by hand get three
  times as long, and the clock waits while raume is in the background or
  the ⋯ menu is open.
- A session mixes everything due today (plus learning steps due within 20
  minutes) with the day's new cards, shuffled, never the same word twice in a
  row. A review is ready all day on its due date.
- One direction of a word a day: once I've reviewed it one way, its other
  due or new directions wait until tomorrow (a card two days late never
  waits), so a recall a few minutes after its answer never counts.
- A new word starts **JP → EN**; its other directions join one a day.
- A table's **Study** and a word in **Missed today** follow the same rules for
  just those words, past the day's new-card limit; with nothing due or new,
  it's a practice round of each word's weakest card.
- A word in two tables (a class table repeating one of raume's) has one
  schedule: reviewing either copy moves both, and a session asks it once.

### Reviewing

```
card → type answer, Return or ↑ → verdict + answer (audio plays) → Return or 1–4 → next
```

- **Return** after the check takes the highlighted rating: **Good** when I was
  right, **Again** when I was wrong (Kana goes by reading speed, below). Any
  other is one tap (or 1–4) away.
- A session is a focus mode, like a game: one toolbar row with **‹ Review**
  (**‹ Kana** in a drill), the count and **⋯** (**End session**, **Help**).
- Every rating saves at once, so **‹** or **End session** never loses
  progress. Help's **‹** comes back to the same card.
- The field stays focused from card to card, so a phone keyboard stays open.
- The answer leaves out the romaji unless it's what I typed: a tap of the
  Japanese word opens it.
- After a wrong answer, **Again / Hard** come first; Good / Easy are dimmed
  but still one tap away for a typo.
- **Again** brings the card back a few cards later in the same session, and
  so does a new card's first **Good**: it's met twice before it leaves for
  days (Kana too). The session's last card waits for the next session
  rather than repeating at once.
- The navigation hides during a session.
- The wrap-up leads with the score ("7 / 9 words right") and a bar of one
  segment per word, then time, streak and words mastered, then each word as a
  tile: missed first in apricot, right in teal, a verb by its dictionary form.
- **Keep going** or **Play a game** under the tiles; **Done** at the top right.
  Kana ends the same way.

<details>
<summary><b>How answers are checked</b></summary>

- A wrong romaji answer highlights the letters that were off
  (`kaeramasu → kaerimasu`).
- Long vowels can be typed any way (`kōhī`, `koohii`, `kouhii`) but not left
  out: `obasan` (aunt) isn't `obāsan` (grandmother).
- Apostrophes, hyphens, spaces and curly quotes don't matter (`kin'en` /
  `kinen`, `deep fry` / `deep-fry`), nor an English accent (`cafe` / `café`)
  or British spelling (`colour` / `color`, `centre` / `center`).
- A number can be typed in words or digits, with or without its commas
  (`eleven` / `11`, `a million` / `1000000`).
- A Japanese keyboard's spellings count — `tu`, `si`, `sya`, `cch`, `nn`,
  `m` before b / p — and the particles は / へ / を take `ha` / `he` / `wo`.
- Its full-width letters and digits (`ｔａｂｅ`, `３`) count as plain ones,
  in answers and in search alike.
- Type only the meaning, never its grey note; words in brackets (grey in the
  tables and on the card) are optional, and so is any verb's "to" and a
  meaning's `~` (*to go* takes `go`, *that ~* takes `that`).
- A word's meanings are a comma list (*job, work*): any one counts, or
  several together.
- A word in two tables (a class table repeating one of raume's) is one word
  when the two share a meaning: either copy's meanings count on both cards.
  そば the noodles and そば *beside* stay two words.
- Japanese has no plural or article, so neither matters: *grape* answers
  ぶどう (*grapes*), *bananas* or *a banana* answers バナナ — unless it's
  another word's own meaning (*glass* isn't *glasses*).
- A word with two readings (四: *yon / shi*) takes either.
- A noun + suru verb takes its optional を (`ryouri o shimasu`).
- Not graded, just asked again: the right answer in the wrong language, or
  on English → romaji another word with the same meaning (*easy*: やさしい /
  かんたん).
- A typo in an English answer — one letter extra, missing, wrong or two
  swapped (*bannana*) on a meaning of five letters or more — gets "Check the
  spelling" and one more go; the same slip twice is graded. Not when the typo
  is a word itself (*horse* for *house*).
- Romaji → English accepts the meaning of any word spelled the same
  (*atsui*: 暑い / 熱い / 厚い) and lists the others under **Same sound**.

</details>

<details>
<summary><b>What the answer reveals</b></summary>

- The answer sits in a grey box under the prompt, never repeating it; under
  the box, ✓ or ✕ and what I typed (or "No answer").
- Japanese → English puts the romaji right under the word — or a
  bare kanji's kana reading — and the English in the box.
- Romaji and English prompts put the Japanese in the box, big with its
  furigana. English → romaji opens the romaji on a tap of the word.
- Same sound lists the other words a romaji prompt could mean, never the
  word itself.
- Then the four ratings as tiles — Again, Hard, Good, Easy, each in its own
  colour. The usual pick (Good after a right answer, Again after a miss) sits
  on its colour's pale fill.

</details>

### Writing cards

**Write it in kana / kanji** cards are written on a pad — best with a pen, but
a finger or mouse works. Under the English, one square per character; write
each character stroke by stroke, in order.

- **(kana)** writes the reading: 水 → みず, loanwords in katakana.
- **(kanji)** writes the word as spelled: 水, 食べる. Only for words with
  kanji.
- Strokes are checked as in Kanji's **Write it**, with no outline. A finished
  character drops into its square; **Undo** takes back a stroke.
- The last stroke checks the card (*Written cleanly*, *Written · 2 misses*)
  and shows the other spelling. A hint or **Show answer** counts as a miss.
- With an Apple Pencil, touches are ignored once the pen has drawn, so a
  resting palm doesn't count.
- Not for counters (〜) or words with two readings.

### Screens

Four segments — **Dashboard**, **Kana**, **Puzzles**, **Games** —
with **Settings** and **Help** beside them on an iPad in portrait. With the
sidebar, **Practice settings** is in the account menu, as on a phone.
Settings, Awards and Stats slide in as pushed screens; each **‹** names where
it returns. Help is the app's one Help, opened at Reviewing; it opens the
same way from any page.

| Screen                  | What it does                                                                    |
| ----------------------- | ------------------------------------------------------------------------------- |
| **Settings**            | One short list: **Card types** (study directions), **Typing & timer** (**Type readings in kana**, **Time per card**, **Time per kana**), **New words a day** and **New kana a day**, the FSRS schedule for **Word cards** (**Recall target**, **Longest gap**, **Spread out reviews**, **Fit to my reviews**) and **Kana cards** (the same three), **Palette** (the light mode's colours: Mist, Washi, Sakura, Matcha, Indigo or Sumi, each with its own right and wrong; the teal and apricot named here are Mist's), **Badge** and **Back up & restore**; each › opens its own screen. Changes save as I make them |
| **Stats** (Dashboard)   | Everything on the Dashboard that isn't today's work — from **Stats** in its header |
| **Awards**              | Every award by kind — from the Stats screen's **Show all**                      |
| **Puzzle / Game stats** | Per puzzle or game style — see [Stats](#stats)                                  |

Nothing is ever deleted: a hidden word keeps its FSRS state and history, and
**Show all** puts it back where it was.

### Dashboard

Today's words, in words rather than cards, and a ring for each table. **Stats**
opens everything else.

| Card                 | Shows                                                                          |
| -------------------- | ------------------------------------------------------------------------------ |
| **Tables**           | The pop-up at the top: every table, or the tables and JLPT levels I tick. Today's words, the rings and **Continue** follow it |
| **Today's words**    | Practised of the day's words, a segment each, with **Continue** (the whole card works) |
| **Rings**            | A ring per table: known, tricky and learning, and how many words are left today; tap one to open it. My class table alone has a ring per lesson. Past nine tables, **Today** shows the ones with words today, **All** the rest |
| **Streak**           | Days in a row I studied anything, whatever tables are chosen, and this week as squares |
| **Missed today**     | Only when I've missed a word today; tap one to practise it                     |
| **Leeches**          | Only when there are any: words forgotten 8+ times, each with *Hide* or *Keep*  |

The **Stats** screen:

| Card           | Shows                                                                                 |
| -------------- | ------------------------------------------------------------------------------------- |
| **Progress**   | Kana practised, Kanji known, Words mastered, cards, reviews, retention (FSRS's forecast; apricot with ↓ under my target) and recall (what I really remembered of cards in review, last 30 days; shown from 50 reviews) |
| **Awards**     | The newest six and the nearest to go; **Show all** for the rest                       |
| **Highlights** | One line, only when there's news                                                      |
| **Words**      | For the Dashboard's tables, each word once: **Learned** (studied at least once) and **Mastered** (likely still recalled in three weeks), each opening its words; **Still to learn**; the streak with my longest run; words practised each day beside last week's; the last 30 days |

Awards mark real learning: streaks, reviews, recall held for a month, words
and whole tables known, kana, kanji known and written, puzzles and games. One
I earned before it was retired stays on the shelf, marked *Retired*.

Under **Details**:

- Card progress, reviews this week, due in the next 7 days.
- **Trends** — the last 90 days against my year: reviews a day, recall, study
  days a week. Shows once there are 120 days of history.
- **Kana** — how many to study now, Hiragana and Katakana practised, and my
  reading speed with the kana still slow.
- **Puzzles** and **Games** — results, this week, the last three,
  **See stats**.
- **Kanji** and **JLPT levels** — each level's words and how many are Known
  (each word once, sentences left out).
- **Words to review**.

### Kana trainer

The tab opens on its study card: how many kana to study now, **Study now**,
and a **Groups** row naming what the drill holds.

- **Groups** opens a sheet of checkmark rows, each with a few of its kana
  under its name: **gojūon, dakuten, handakuten, yōon, sokuon** for each
  script, plus katakana's **chōon** (ー words) and **foreign sounds** (ファ,
  ティ, ヴァ …).
- **Progress** is the gojūon chart (**Hiragana** | **Katakana**): vowels
  across, consonants down, each kana inside the ring a word's row uses. Its
  ⓘ names the rings (full known, half learning, broken tricky, empty new).
- **Practised** shows each script's basic kana practised, with a bar, once
  a kana is practised; **Reading speed** my typical time a kana and the
  kana still slow, once one is timed.

See a kana, type its reading in romaji (common alternates like `si`
count; vowel length counts too). A miss sets the kana I read beside the one
shown (ろ ro · る ru), so look-alikes sit side by side. Same review card as
words, with its own FSRS settings. A new kana comes back once more ten
minutes on, then days apart, so a second session the same day replays the
first one's kana.

- Reading speed counts: a kana read on sight is learned, one worked out is
  still being learned. The time from the kana appearing to the check shows
  beside the tick, and picks the rating **Return** takes.
- About a second plus typing time per romaji letter is **Easy**, up to about
  three seconds plus a little more per letter is **Good**, slower is
  **Hard**. A card left in the background has no time and stays on **Good**.
- **Time per kana** (Settings, off by default) gives each kana a clock, the
  same as **Time per card** for words.
- The wrap-up adds my typical time a kana; the Dashboard's Kana card shows
  my reading speed and the kana still slow, slowest first.

### Puzzles

**Crossword** or **Word search**, built fresh each time from at least 6 words.
Clues that give the answer away are left out. Nothing is scheduled.

- The tab opens on a **setup screen**: the puzzle (each style on its own
  pastel tile), its settings under its name, then **Start** with **How to
  play** and [Stats](#stats) beside it. Choices are remembered, and follow
  my account.
- **Start** is off, with the reason, until there are enough words. When the
  words can't make the puzzle or game, it says so and offers **Choose tables**
  and, where another deal could work, **Try again**.
- Every new puzzle or game is a fresh pick: the words of the last two I
  played sit out unless there aren't enough others to fill it.
- **How to play** (also in ⋯) is two or three steps, each a small diagram of
  the move beside one line.
- In play it's a focus mode: the navigation steps out, leaving one toolbar
  row — **‹** and the name, the count, **Hint**, **Check** and **⋯** (*New
  puzzle*, *How to play*, *Reveal*, *Clear*, *Save as PDF*, *Stats*).
- Solving one ends on a finish card over the grid, as a game ends:
  the time (*New best* for my fastest without hints), the words and hints,
  **New puzzle** and **Stats**. The solved grid stays under it.
- *Reveal* ends it too, on a card that isn't counted; *Clear* then plays
  the same grid again.

| Setting        | Choices                                                                              |
| -------------- | ------------------------------------------------------------------------------------ |
| **Words from** | *Flashcards* (leaning toward words I'm still learning) or any number of tables; **Reset** clears them |
| **JLPT level** | *All*, or one level or several (N5 + N4, *Not on the lists*). Puzzles and every game |
| **Script**     | *Romaji* (*koohii*), *Japanese* (furigana over kanji; not in Crossword), *Hiragana* or *Katakana*. Games start on *Japanese*, Puzzles on *Hiragana*. A word is never forced into a script it isn't written in |
| **Word count** | 10–40; games up to 100 or *All* (Match stops at 100)                                 |
| **Layout**     | Crossword only: *Numbered* (clues in a list) or *Arrows* (each clue in a square before its answer) |
| **Write the Japanese first** | Word search only: a switch, off by default                         |
| **Furigana**   | Word search in *Japanese* only: readings over the grid's kanji, on by default        |

<details>
<summary><b>Crossword</b></summary>

- The grid fills the screen it's on; the current clue sits right above it,
  **‹ ›** stepping through the clues. The list sits beside the grid on a
  wide screen, under it on a phone; a scratch **Notes** pad joins it on an
  iPad or wider.
- Tap a square or clue and type; tap a crossing square again to switch
  direction. On a hardware keyboard, romaji turns into kana in a kana grid.
- A right square locks (typing skips past it); the last right square solves
  it. The toolbar counts the words with every square filled, and their clues
  go grey with a dot.
- Keys: arrows move, Tab / Shift-Tab next / previous word, Space switches
  direction, Backspace steps back, Delete clears.
- **Hint** fills the square I'm on (or the next wrong one) in teal;
  **Check** marks wrong squares and says over the grid how many are wrong
  and left.
- **Save as PDF**: an A4 worksheet with an Answers page, the raume logo in
  its header (on a phone, the share sheet). Printed like a puzzle book:
  only the squares a word uses, no fills but a faint grey on an arroword's
  clue squares; the key rings each word search word.
- A solve goes to the Dashboard and Stats; *Reveal* doesn't count. Both
  layouts share Crossword's Stats, each with its own bests.

</details>

<details>
<summary><b>Word search</b></summary>

- Only the English is given; words run in all eight directions, and spare
  squares use the answers' own letters.
- The words sit under the grid, A–Z, in as many columns as fit (up to three).
- In *Japanese*, each kanji in the grid carries its reading (a compound's
  split kanji by kanji; a word read as a whole, like 今日, stays bare), and a
  found word shows its kanji under their furigana.
- With **Write the Japanese first** on, I write each word's Japanese (kana
  or romaji) in a field beside it before hunting; the answer takes its place
  once found. No **Notes** pad here.
- Drag across a word, or tap its first and last letter. **Hint** reveals one.
- Finding them all counts — unless every word was revealed.

</details>

### Games

**Match**, **Listening**, **Word chain** and **Sentences** — same setup screen
and toolbar as Puzzles. Nothing is scheduled; every finished game goes to the
Dashboard and [Stats](#stats).

- A right answer washes teal with a ✓, a wrong one apricot with a ✕. No
  sounds, points or confetti.
- The toolbar shows the count (Match: the clock); under it one progress line,
  a segment a question, fills teal when right first time, apricot when missed.
- Kanji always carry their furigana. An answer's romaji stays covered until I
  tap the word, so I read the kana first.
- On a keyboard, arrows move, Enter or Space picks and 1–4 picks a choice.
- Switching tab pauses a game; coming back finds it where I left it.
- A game left part-way (‹ back, another page, the app closed) is kept on this
  device: its setup offers **Resume** beside **New game**, with how far I got.

<details>
<summary><b>Match</b></summary>

- Tap a word, then its meaning. A right pair draws together and fades; a wrong one
  shakes and adds a second.
- The progress line has a segment a pair, the rounds set apart. A chip by the
  clock says how far ahead or behind my best I am.
- Rounds of up to 6 pairs, with a break between them; **⏸** pauses and **▶**
  resumes. Two words that share a meaning (やさしい, かんたん) never meet in one round.
- The end card: my time, pairs, misses, and a pace medal — **gold** under 2s a
  pair, **silver** under 3s, **bronze** under 4s — with my last ten games on
  the same words.
- Under each round break and the end card, that round's pairs: the ones I
  missed first, marked ✕, the rest ✓. Each word shows with its furigana;
  a tap on it shows its romaji.

</details>

<details>
<summary><b>Listening</b></summary>

- Tap the **speaker** to hear a word and pick its English from four; nothing
  written shows until I answer.
- Then every choice shows its Japanese, and a tap plays it, so I can hear
  what I picked beside the word that played.
- No two choices share a meaning, and of two words that sound alike (切る,
  着る) only one plays.
- The end card: score, accuracy against my average, and the missed words to
  hear again.

</details>

<details>
<summary><b>Word chain</b></summary>

- しりとり: type a word that starts with the kana the last one ended on.
  Romaji turns into kana as I type; **あ | ア** picks the script.
- Any word in the whole vocabulary counts, except a particle; *Words from*
  picks the first word and the hints.
- The trail's last chip is the word to follow, with its meaning; the card
  under it shows the kana to start with.
- In every chip the kana it starts on and the kana it links on are tinted,
  so the chain and its rules (きっさてん → て) show at a glance.
- Rules (also behind the ⓘ): a final ー doesn't count, a final small ゃゅょ
  counts as its big kana, and a word ending in ん carries on from the kana
  before it (きっさてん → て).
- **Hint** sits beside the field (`H` from a keyboard, `⇧H` while typing):
  one fitting word's first meaning, then its other meanings and grey note
  when the row has them, then the word.
- ⋯ › *Skip* plays a link for me. Only a link with no miss, hint or skip
  scores.

</details>

<details>
<summary><b>Sentences</b></summary>

Practises the Everyday Sentences table. **Register** picks *Polite*, *Casual*
or both; **Exercise** picks how:

- *Build* — see the English, tap the Japanese pieces into order (three or
  more). Pieces carry their furigana, particles are lavender. Each piece then
  takes a ✓ or ✕ where it stands, and a wrong line slides into the right
  order in place. Another natural order counts too, with the table's order
  shown under it.
- *Particles* — each particle is a rounded square to fill from six buttons,
  left to right. Only grammar particles and a question's closing か are blanks, never
  よ / ね / な. Where both は and が are natural, either is right. Once checked,
  each square holds the right particle in teal, a wrong pick struck through
  in apricot beside it, and what each particle does there sits in grey under
  its square (one row per particle under the choices when there are more
  than three, or they don't fit).
- *Verb form* — the verb is a blank; pick its form from four, always in the
  same places and labelled: now on top, past below, don't on the right. The
  stem stays in ink and only the tinted ending changes; the English decides.
- *Meaning* — read the Japanese (▶ plays it) and pick its English from three.
  The wrong two are the sentences that look most like it, never one that means
  the same.

After each answer in Build, Particles and Verb form: the romaji and ▶, under
the sentence as it should be; in Particles and Verb form the sentence's card
takes a teal ✓ or an apricot ✕ edge. Misses come back at the end and join Tricky
words. A sentence I edited sits out of Build and Verb form.

</details>

### Stats

**Puzzle stats** and **Game stats**, with a title menu for the style:

- **Overview** — played / solved, time, day streak, and the style's own
  measure (best pace, accuracy, or best time per word).
- **Last 30 games** — one trend line.
- **Personal bests** — one per setup; tap one for its last ten games.
- **Tricky words** — words missed in two or more games; **Practise these**
  plays just them.
- **Reset** — clears that style's stats on every device, after asking.
- A game I've retired keeps its stats here until I reset them.

Nothing here touches my flashcard schedule.

---

## Accounts and storage

Signed out, Practice opens on **Sign in** under the raume logo, with **Use
without an account** as a link at the foot for guest mode; the two modes
never mix. As a guest, **Sign in** (account menu, or the Notes page) opens a
sheet over the screen I'm on. Cancel leaves the guest cards as they were.

|                            | **Guest**                     | **Signed in**                                                    |
| -------------------------- | ----------------------------- | ---------------------------------------------------------------- |
| Where data lives           | This browser's `localStorage` | My own [Supabase](docs/supabase-setup.md) project, per account via Row Level Security |
| Network                    | None                          | Syncs; works offline and catches up on reconnect                 |
| First visit                | Starts with the Fruits table  | My own deck                                                      |
| Backup                     | One JSON file; restoring replaces this browser's data | One JSON file with every note, card, review and setting; restoring merges, never deletes |
| Custom tables, class notes | —                             | Yes                                                              |
| New accounts               | —                             | Off by default: `allowSignups: false` hides "Sign up" ([setup](docs/supabase-setup.md)) |

- **Local-first** — every change applies immediately; anything that couldn't
  sync is queued, survives a reload and retries on its own.
- **Nothing unsynced is lost** — signing out (or the session ending offline)
  keeps queued changes on this device, hidden from anyone else, until I sign
  in here again. A login that runs out is renewed on its own; if it can't be,
  the app says I'm signed out and nothing queued is dropped.
- **Sync status** — the account dot is teal when synced. Otherwise a chip on
  Practice shows *Syncing N…*, *Offline* or *couldn't sync* with **Sync now**,
  or *signed out* with **Sign in**; **What's pending?** lists what hasn't
  reached my account.
- **Everything follows the account** — every review with its answer time,
  stats, streak, awards and settings, plus preferences (Type readings in kana, Time
  per card, the Dashboard's tables, Options, a game's setup, the palette), the newer
  change winning each one. Only light / dark, the icon badge, recent searches
  and drafts stay on the device.
- **Nothing is hard-deleted**, except my own words and tables.
- **Updates itself** — coming back to the app picks up a new deploy and
  reloads at rest, never mid-review, mid-game, mid-note or mid-search.
  Pulling down at the top reloads by hand.
- The browser is asked to keep raume's storage when space runs low.
- The anon key in `js/config.js` is safe to commit (RLS protects the data).
  Never commit the service-role key.

Full storage model and schema: [`docs/architecture.md`](docs/architecture.md).

---

## Development

Plain HTML, CSS and classic `<script>` tags — no framework, no bundler, no
build step. Everything hangs off one global, `window.RaumeStudy`.

```bash
npm run validate                    # every JS file parses + the vocab data is well-formed
npm install && npm test             # jsdom smoke test of the whole page + service-worker test
node scripts/smoke-test.js games    # one area only: reference | flashcards | games
node scripts/check-import.js my.tsv # a word list vs raume's own rows, before importing it
npm run generate:vocab-ids          # give new vocab rows their permanent ids
```

The smoke test can't reach Supabase, so check the signed-in path by hand.

**Deploying.** Pushing `main` publishes to GitHub Pages
(`.github/workflows/pages.yml`) once the quick checks pass, so a broken
push never goes live. Each asset's URL carries a hash of its contents, so a
returning visitor downloads only what changed.

| Doc                                                | Covers                                                                                |
| -------------------------------------------------- | ------------------------------------------------------------------------------------- |
| [`docs/architecture.md`](docs/architecture.md)     | Vanilla-JS constraints, add-a-file checklist, layout, storage, PWA/offline, deploying |
| [`docs/design.md`](docs/design.md)                 | Type, palette, per-section tone, controls, dark mode                                  |
| [`docs/supabase-setup.md`](docs/supabase-setup.md) | Setting up the optional account backend                                               |

---

## License

The **code** is under the [PolyForm Noncommercial License 1.0.0](LICENSE.md);
the original **content** — the curated vocabulary and kanji tables and the
explanations (Help, ⓘ notes, these docs) — is under
[CC BY-NC-SA 4.0](LICENSE-CONTENT.md). Either way you may use, study, share and
adapt it for any noncommercial purpose; shared content needs credit and the
same licence. The `raume` name, wordmark and logo are reserved — see
[`NOTICE`](NOTICE). **Support raume** on [Ko-fi](https://ko-fi.com/raume).

Third-party parts keep their own licenses:

| Part                                                                          | License |
| ----------------------------------------------------------------------------- | ------- |
| `ts-fsrs`, `supabase-js`                                                      | MIT (`vendor/*.LICENSE.txt`) |
| Lucide-derived icons                                                          | ISC (`vendor/*.LICENSE.txt`) |
| Inter                                                                         | SIL Open Font License (`fonts/*.LICENSE.txt`) |
| Kanji and kana stroke order (`data/kanji-strokes.js`, `data/kana-strokes.js`) | Adapted from [KanjiVG](http://kanjivg.tagaini.net), © Ulrich Apel — [CC BY-SA 3.0](http://creativecommons.org/licenses/by-sa/3.0/) (`data/kanji-strokes.LICENSE.txt`); those files stay under CC BY-SA |
| Pronunciation audio (`audio/*.mp3`)                                           | Generated with [VOICEVOX](https://voicevox.hiroshiba.jp/), voice VOICEVOX:四国めたん |
