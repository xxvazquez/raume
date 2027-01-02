# raume

A fast, static reference for beginner Japanese (N5 to N4): vocabulary and kanji
tables with furigana, audio and search, plus FSRS-scheduled flashcards and
practice. Made for quick lookups and daily study, and for printing clean A4
study sheets.

**Live at [xxvazquez.github.io/raume](https://xxvazquez.github.io/raume/)**

|               |                                                                  |
| ------------- | ---------------------------------------------------------------- |
| **Reference** | Vocabulary and Kanji tables: furigana, search, audio, print      |
| **Practice**  | FSRS-6 flashcards, a kana drill, puzzles, games and a quiz       |
| **Library**   | My class notes, Journal, graded readers with audio, and links    |
| **Storage**   | Guest (this browser only) or a Supabase account that syncs       |
| **Stack**     | Plain HTML, CSS and `<script>` tags: no framework, no build step |

**[raume in pictures](docs/guide/README.md)** shows each part with screenshots and
flowcharts. Help, inside the app, covers the same features tap by tap.

## Contents

- [Quick start](#quick-start)
- [The reference](#the-reference)
  - [Sections](#sections) · [Finding words](#finding-words) ·
    [Reading the tables](#reading-the-tables) · [Kanji](#kanji) ·
    [Options](#options) · [Making it mine](#making-it-mine) ·
    [Class notes](#class-notes) · [Journal](#journal) · [Books](#books) ·
    [Links](#links) · [Around the app](#around-the-app)
- [Practice](#practice)
  - [How cards work](#how-cards-work) · [Reviewing](#reviewing) ·
    [Writing cards](#writing-cards) · [Sentence cards](#sentence-cards) ·
    [Dashboard](#dashboard) · [Settings](#settings) · [Kana trainer](#kana-trainer) ·
    [Puzzles](#puzzles) · [Games](#games) · [Quiz](#quiz) · [Stats](#stats)
- [Accounts and storage](#accounts-and-storage)
- [Development](#development)
- [Licence](#licence)

---

## Quick start

Open `index.html` in a browser: it runs straight from `file://`, nothing to
install. A local server is only needed to test the service worker (offline):

```bash
python3 -m http.server
```

---

## The reference

### Sections

| Section        | What's in it                                   |
| -------------- | ---------------------------------------------- |
| **Vocabulary** | The landing page: words by topic, then by kind |
| **Kanji**      | 102 N5 and 145 N4 kanji, in themes by level    |
| **Library**    | My class notes, my Journal, books and links    |
| **Practice**   | Flashcards, Kana, Puzzles, Games and Quiz      |

Vocabulary holds:

- **Topics**: Around Town, Food & Kitchen, Numbers & Counting, People & Daily
  Life, Time & Calendar, World.
- **Word Types**: Verbs, Polite Verbs, Adjectives (い / な), Adverbs & Linking
  Words.
- **Small Words**: Particles, Question Words, This / That / Over There.
- **Everyday Sentences**, in People & Daily Life: 227 sentences (195 N5, 32
  N4), polite and casual (in grey), each with its pattern behind the ⓘ. A line
  breaks only between phrases, as on a teacher's board.

### Finding words

One search field for every section takes Japanese, kana, romaji or English;
`/` jumps to it.

- Results rank exact → starts with → ends with → contains, words before
  sentences, with the match highlighted.
- A table's full name lists its words. **n5** … **n1** keeps to a JLPT level
  (**n4 eat** searches within N4); **n0** finds words on no JLPT list.
- **Tables** jumps to a table.
- Every view has its own URL (`#kanji`, `#table-15`, `#practice/games`), so it
  can be bookmarked and a reload lands back on it.

<details>
<summary><b>What search understands</b></summary>

- Kana finds a kanji word by its reading (たべ → 食べる).
- Romaji works with or without long vowels, in a Japanese keyboard's spellings
  (*kohi*, *mittu*), and finds a verb's polite form (*tabemasu*).
- English matches where a word starts: *eat* finds *to eat*, not *heat*. A
  single letter only finds words that start with it.
- A plural or an article finds the word when nothing matches as typed
  (*bananas*, *a banana*).
- A word also in a class table shows once, with a grey "also in" note after
  its meaning.
- Only visible columns are searched, plus romaji.

</details>

### Reading the tables

A Vocabulary table opens as its own screen: its name and word count, a search
of just that table, **Filter**, **⋯** and **Study**. Kanji tables open in
place.

- **Filter** picks **All**, **Not known**, **New** or **Tricky**, a class
  table's lessons, or the Sentences table's grammar points. Each table keeps
  its filter until I change it, and Print prints just those rows.
- **⋯** ticks **Japanese**, **Furigana**, **Romaji**, **English** and
  **Cover answers**, the same switches as Options, so a sheet to write in
  prints from there.
- In Everyday Sentences the English is blurred: tap it to show one, or tick
  **⋯** › **English** for all. It prints only when shown.
- Every kanji carries its furigana. Words are spelled as a native writes them
  (怖い, 猫), in kana only where Japanese is (りんご).
- A word whose reading divides between its kanji shows a reading over each
  one (郵 便 局); one read only as a whole keeps one reading (今日, 部屋).
- Tap a word for its romaji; with a mouse, point at a katakana or a particle
  for how it's read (は is "wa"). The speaker plays a recorded voice; my own
  words use the device's.
- Grey words after a meaning give its context ("before a noun"). On a card, a
  word like あの shows an example after the answer, あの車; its English is in the ⓘ.
- The English header sorts A–Z / Z–A. Sequences (days, counting, family) open
  in their taught order, and Verbs under u-verb, ru-verb and irregular headers.
- A quiet ⓘ opens the word's panel: its type, usage notes, the particles it
  takes and a verb's polite and plain forms.

<details>
<summary><b>How JLPT levels are set</b></summary>

- Levels come from the Tanos / Waller lists. What an N5 class teaches first
  (greetings, counters, numbers, dates, countries) counts as N5.
- A sentence takes the level of its hardest word; its grammar doesn't count.
- Foods and everyday words the lists leave out say **not on the JLPT lists**,
  never a guessed level.
- My own words take the level, grey note and irregular red of the same word in
  raume's tables, else the level those lists give it. I can set one myself.

</details>

### Kanji

Each theme is a grid of tiles, with the kanji, its readings and first meaning.
The themes sit under N5 Kanji, then N4 Kanji, each folding like Vocabulary's.

- Options › **JLPT level** keeps to one level, as the Dashboard's tables pop-up
  can for a day's study.
- Tap a tile for its sheet: readings with audio, stroke count, radical, an
  example and more words with it. **‹ ›** or a swipe steps through the table.
- The sheet draws the stroke order; **Write it** is a pad to practise on. A
  wrong stroke counts a miss, and three misses show a hint.
- **Mark as known** turns a tile teal; Stats counts them.
- A theme's **⋯** › **Study** adds each kanji to Practice: its meaning, and,
  once switched on, its readings and writing it.

### Options

A popover on desktop, a bottom sheet on a phone. The button's edge is
coloured while something is off its default.

| Option                                     | Does                                                 |
| ------------------------------------------ | ---------------------------------------------------- |
| **Japanese / Furigana / Romaji / English** | Show or hide each; Japanese or English always stays  |
| **English in sentences**                   | Every sentence's English; off, a tap shows one       |
| **JLPT level**                             | Keeps tables, topics and search to the levels I tick |
| **Cover answers**                          | Blanks the English; tap a row to reveal it           |
| **Show polite**                            | Verbs in 〜ます, only while a verb table is open     |
| **Highlight progress**                     | The progress rings on words and tables               |
| **Expand all · Print**                     | Open every table; print this section or everything   |
| **Customise**                              | Names, icons, order, hidden tables, my own words     |

### Making it mine

- **Hold a row** (or right-click it): **Play**, **Copy**, **Mark as known**,
  **Edit**, **Hide row**.
- **Rings** show progress on words and tables: full teal known, half learning,
  broken honey tricky, empty new. A word is known by hand (**Mark as known**)
  or once flashcards prove it; a kanji's mark never makes its words known.
- A word marked known leaves my reviews, every card kept as it was;
  **Remove Known mark** brings them straight back.
- **Edit** changes a built-in word everywhere, history kept; **Restore
  original** undoes it.
- **Hide row** takes a word out of its tables and my flashcards; **Show all**
  brings it back. **Hide table** leaves its words in my flashcards.
- **Pin to top** (a table's ⋯) keeps it in a **Pinned** group above the topics.
- **Customise** (at the foot of Options) renames, recolours and reorders
  tables, and adds my own words and tables. A new table needs an account.
- My own words work everywhere: furigana, search, print, audio and every
  flashcard direction.

<details>
<summary><b>Importing a list</b></summary>

Paste text or a `.csv` / `.txt` file, one word per line:

```
帰(かえ)る,kaeru,to return
食(た)べ物(もの),tabemono,food
今日[きょう],kyou,today,N5
帰(かえ)る / 帰(かえ)ります,kaeru / kaerimasu,to go home
```

- Every kanji takes its own reading in `( )`; a word read only as a whole
  (今日, 大人) takes one in `[ ]`.
- The JLPT level is found for me; a last column of `N5` to `N1` sets it
  instead. Words on no list are shown under the import, to set with a tap.
- Columns pasted from a spreadsheet work too. A fourth there names the class
  lessons a word was taught in (`3`, `2, 4`), for the table's **Filter**.
- A word the table already has is skipped, but still takes the list's lessons
  and level. The same spelling with another meaning (そば: soba, beside) is a
  word of its own.
- A word that differs from raume's own row is added and listed, to edit, or to
  settle with **Use raume's** or **Keep mine**.

</details>

### Class notes

My class notes, written here or added as `.html` files (up to 5 MB each),
**private to my account**: never in Git or on the public site.

- The list runs newest lesson first. Search looks inside every note, and
  **Filter** picks **All**, **Class** or **Mine**.
- A note reads with furigana on the words raume knows, one card per part, with
  Japanese | English tables as word lists.
- **⋯** on a note has **Print**, **Mark as**, **Rename**, **Lesson date**,
  **Replace** and **Delete**.
- Older lesson notes keep their own layout; **Convert to Written Note** makes
  one editable.
- Every note is kept on the device too. If another device changed one while I
  was editing it, both stay: mine arrives beside it as a copy.

<details>
<summary><b>Writing a note</b></summary>

- **+** or `/` adds a block: headings, lists, to-dos, toggles, quotes,
  callouts, code, tables, dividers, pictures, a table of contents.
- **Aa** formats text. Highlights, text and row colours are the four colours of
  my palette.
- Markdown works at the start of a line: `#`, `-`, `1.`, `[]`, `>`, `---`.
- The grip beside a line drags it, or opens **Move up**, **Turn into**,
  **Row colour** and **Delete**.
- Tables copied from a web page or a spreadsheet paste as tables.
- It saves as I write; undo (`⌘Z`, the bar or a shake) takes back any change.

</details>

### Journal

Library › **Journal**: my day, written by me in Japanese, the way a teacher sets
a diary. It works signed out too.

- Each day asks 1 to 5 questions (3 at first), from a bank of 380 that keeps to
  N5 grammar and words. One comes back only after the whole bank has gone
  round.
- Each sentence of a question sits over its own English, blurred until I tap
  that line. Its dotted words open their meaning, speaker and table; the
  romaji is a tap on the word.
- What I write gets its readings on words raume knows; `漢字(かんじ)` sets one
  by hand.
- Tap a sentence for its romaji, English, words, particles and grammar.
  **Check** looks for common beginner slips (さむいでした → さむかったです).
  Kana that fits two words (はし) shows both; an unsure word shows none.
- Past days sit under today, listed by date, and can still be changed. On a
  day, **‹** **›** step to the day I wrote before or after it.
- **⋯** › **Print…** prints **To Write In**, the day's questions over lines to
  answer on by hand, or **What I Wrote**, a day or a run of days.

### Books

Library › **Books**: short graded readers, grouped by their own level (not
JLPT's) and private to my account, as my notes are.

- One page at a time, as on paper: its picture, then a few sentences with
  furigana. **‹** **›**, a swipe or the arrow keys turn the page; **3 of 13**
  between them goes to any page. A book opens where I left it, on every device,
  and its row in the list shows the page.
- **Listen** reads from the page I'm on, marks each sentence and turns the pages.
  A sentence's speaker plays just that one.
- The English stays hidden: tap a sentence for its own, or tick **⋯** ›
  **English** for every sentence until I open another book.
- Tap a word for its meaning. An underlined one is in raume and opens in its
  table; a plain one is only in this book.
- **Words not in raume**, under the page, lists them in a table like any other.
- **⋯** › **Print** gives the whole story and that table in plain black, no
  pictures; with **English** on, each line's English too.

### Links

Library › **Links**: the sites I learn from, a tap away. They sync like my
settings and work signed out too.

- **+ Add** takes an address, and a name and a category if I want them: one
  I already use, or a new one. Each has its own header and colour.
- A tap opens the site; ↗ marks a row that leaves raume.
- **Edit Links** under the list: tap a link to change it, or **Delete Link**.

### Around the app

- **Print**: A4, white, no fills, never splitting a row. **Cmd+P** prints what's
  open. With **Japanese** or **English** off, the column stays blank to write
  in. A Kanji table prints as a stroke-order handout.
- **Theme**: System, Light or Dark.
- **Help**: one Help for the whole app, with a search over every line and
  **How do I…** for what's hard to find.
- **Report a Problem**: what went wrong, with an optional screenshot. **My
  Reports** lists them as Open or Fixed.
- **Account button**: an amber dot only when something waits to sync.
- **Screens**: a tab bar on a phone, the sections across the top on an upright
  iPad, a sidebar on desktop or an iPad on its side.

---

## Practice

Flashcards, the Kana drill, Puzzles, Games and Quiz. A table's **Study** is how
words join my flashcards; **Hide row** keeps one out.

### How cards work

Real **FSRS-6** scheduling, via
[`ts-fsrs`](https://github.com/open-spaced-repetition/ts-fsrs). Each word has up
to seven cards, named for what I see and what I answer:

| How I answer    | Cards                                                                            |
| --------------- | -------------------------------------------------------------------------------- |
| Typed           | Japanese to English, English to romaji or kana, Romaji to English (off at first) |
| Reading kanji   | Word in kanji to reading, Kanji to reading (off at first)                        |
| Written by hand | English to kana by hand, English to kanji by hand (off at first)                 |
| Sentences       | English to Japanese sentence, built from its pieces (off at first)               |
| Listening       | Sound to English, or Sound to romaji for a sentence (off at first)               |

- A kanji has up to three: its meaning, **Kanji to reading** and **English to
  kanji by hand**, from its meaning with its readings under it.
- **Kanji to reading** reads a kanji in a word, as a teacher asks it: 富士山
  with 山 underlined, and I type that kanji's reading (さん). Its on'yomi word
  and its kun'yomi word (山, やま) take turns.
- **Word in kanji to reading** is a word's reading card: the word bare, its
  English under it, the whole reading typed. It deals only while every kanji
  in it is marked known.
- **Listening** cards play the word and show nothing written until I answer;
  only words with their own recording get one. A session fetches its
  recordings as it starts, so they still play if the signal goes.

What a session asks, and when:

- A session mixes everything due today with the day's new cards, never the same
  word twice in a row.
- New cards come from the class lessons picked on the Dashboard first, in
  lesson order, then N5, then N4, then the rest, mixed differently each day.
  With no lesson picked, a class word waits at its own level.
- A new word starts with Japanese to English, then English to romaji; its other
  cards join one a day after that.
- A word is mastered when I can recognise and say it: both those cards are
  held, whether English to romaji is on or not (with it off, words stop at
  learning).
- A card is held once it's remembered three weeks and I've answered it right
  again a day or more after the answer before. A first Easy never counts.
- A word is tricky when its meaning or saying card is forgotten twice, or
  rated Again and Hard often; other card types never make it tricky.
- **One direction of a word a day**: the others wait for tomorrow.
- **After a break**, cards two or more days late come in shuffled rounds of 100,
  starting with the 100 I'm least likely to remember; **Keep going** deals the
  next round. New words wait until those are done, then come the
  same day.
- A day runs from 4am to 4am, so a session past midnight still counts as that
  evening's: for held words, new cards, what's due and the streak.
- **Study** and **Missed today** follow the same rules for just those words,
  past the day's new-card limit. With nothing due, they still give a round,
  scheduled as an early review.
- A word in two tables has one schedule, and a session asks it once.
- **Fit to my reviews** sets a new word's first gaps from my own reviews, once
  150 cards have been reviewed again on a later day.

### Reviewing

```
card → type answer, Return → verdict + answer (audio plays) → Return or 1–4 → next
```

- **Return** takes the highlighted rating: **Good** when I was right, **Again**
  when I was wrong. **1–4** picks any.
- **Again** brings the card back later in the session, in a mixed order. One
  right answer then, and it's back the next day.
- A new word rated **Good** the first time it's shown comes back in two days.
- Every rating saves at once, so leaving loses nothing.
- A rating tapped by mistake: ⋯ › **Undo rating** (or `⌘Z`) takes it back and
  shows the card again, for a minute or until I rate the next one.
- The wrap-up shows the score, the time and each word as a tile, missed first,
  then **Keep going** or **Play a game**.

<details>
<summary><b>How answers are checked</b></summary>

Romaji:

- The letters that were off are highlighted (`kaeramasu → kaerimasu`).
- Long vowels go any way (`kōhī`, `koohii`, `kouhii`) but can't be left out:
  `obasan` isn't `obāsan`.
- A Japanese keyboard's spellings count (`tu`, `si`, `sya`, `nn`), as do its
  full-width letters and `ha` / `he` / `wo` for particles.
- A word with two readings takes either (四: *yon*, *shi*), also when only one
  shows (明日: *ashita*, *asu*); a suru verb takes its optional を.

English:

- Any one meaning counts, or several together.
- Never needed: the grey note, words in brackets, a verb's "to", a `~`, plurals
  and articles (unless that makes another word: *glass* isn't *glasses*).
- British or American both count (*film* or *movie*, *colour* or *color*), and so
  does a common other word (*large* for *big*).
- Numbers go in words or digits. Punctuation and accents don't matter.
- A one-letter typo in a meaning of five letters or more gets one more go,
  unless it spells another word (*horse* for *house*). On a touch screen the
  cursor waits at the end of the word; with a mouse the word is selected.
- Romaji to English takes the meaning of any word that sounds the same, and lists
  the others under **Same sound**.

Asked again, not graded: the right answer in the wrong language, or another
word with the same meaning (やさしい / かんたん).

</details>

### Writing cards

English to kana by hand and English to kanji by hand are written on a pad,
stroke by stroke in order, with a pen, a finger or a mouse.

- Strokes are checked as in Kanji's **Write it**, with no outline. A word written
  with misses suggests **Hard**; a hint or **Show answer** means **Again**.
- Once an Apple Pencil has drawn, touches are ignored, so a resting palm
  doesn't count.
- Counters (〜) and words with two readings have no writing card.

### Sentence cards

A row of the Sentences table I study can also ask for the whole sentence:
the English, then its pieces to tap in order.

- The pieces come shuffled with a few that don't belong: another particle, the
  verb in its opposite form. Nothing is marked until **Check**.
- The sentence as written or another natural order counts. A mistake marks each
  piece ✓ / ✕ and shows the sentence; **Show answer** means **Again**.
- **Filter** › a grammar point, then **Study**, reviews just those sentences on
  their usual schedule.

### Dashboard

Today's work, counted in words rather than cards.

| Part              | Shows                                                           |
| ----------------- | --------------------------------------------------------------- |
| **Tables**        | Which tables, lessons and JLPT levels the Dashboard follows     |
| **Today's words** | The day's words practised, with **Start**, then **Continue**    |
| **Rings**         | One per table (or per class lesson), with its words due today   |
| **Streak**        | Days with a review, kana, or a finished puzzle, game or quiz    |
| **Missed today**  | The words I missed today; tap one to practise it                |

Under today's words, a grey line counts the words due or still being learned
outside the tables I picked.

**Stats**, in its header, opens everything that isn't today's work:

- **Progress**: kana practised, kanji known, words mastered, retention (FSRS's
  forecast) and recall (what I really remembered in the last 30 days).
- **Words**: Studied, Mastered (with any marked known by hand) and Still to
  learn; then, in their own card, Meaning, English to romaji and Read, the
  words holding each skill; the days practised, the last 30 days and **What I
  practised** on them: the days of Flashcards, Kana, Puzzles, Games and Quiz,
  and what wasn't played.
- **Details**: card progress, reviews, what's due, then Kana, Puzzles, Games,
  Kanji and JLPT levels. A card with › opens its tab, own Stats or section.
- **Usage**, signed in: when I use raume by hour, my time a day, week or
  month, where the time goes and what I use most, all estimated active time.

### Settings

Changes save as I make them.

- **Card types**: a switch for each kind of card. **English to kana** is
  English to romaji typed in kana (romaji turns into kana, katakana for a
  katakana word; a hyphen is ー), so only one of the two is on.
- **Timer**: an optional clock, **Time per card** and **Time per kana**. A
  card that runs out counts as a miss; written and sentence cards get three
  times as long.
- **New cards a day** (a new word, or a studied word's next card type) and
  **New kana a day**.
- **Word recall target** and **Kana recall target**: higher means more reviews.
- **Palette**: Mist, Washi, Sakura, Matcha, Indigo or Sumi, for light mode. The
  colours named here are Mist's.
- **Badge** on the app icon, and **Back up & restore**.

### Kana trainer

See a kana, type its reading. **Start** begins the drill, with its own
schedule apart from words.

- **Groups** picks what it holds: gojūon, dakuten, handakuten, yōon and sokuon
  for each script, plus katakana's long vowels and foreign sounds.
- **Pairs** tell っ and long vowels apart (さき / さっき, ビル / ビール): I hear
  one word and tap it, or without recordings pick the word its English names.
  Five new pair cards a day, apart from the new kana, one card of a pair a day.
- With the day's kana done, **Learn 5 more** adds five new ones, today only.
- The chart shows each kana in the same progress ring a word has. A kana is
  known by the words' rule: remembered three weeks, and right again a day or
  more after the answer before.
- Tap a kana in the chart for **Mark as known**: it counts as known and sits
  out of the drill until I take the mark off.
- Speed sets the rating: on sight is **Easy**, steady **Good**, slow **Hard**.
  Stats shows my reading speed and the kana still slow.
- A miss shows the kana I read beside the one asked (ろ ro · る ru).

### Puzzles

**Crossword** and **Word search**, built fresh each time from at least 6 words.
Nothing here or in Games is scheduled.

```
setup → Start → play (Hint, Check, ⋯) → finish card → New puzzle or Stats
```

Puzzles and games share one setup screen, and its choices are remembered:

| Setting        | Choices                                                            |
| -------------- | ------------------------------------------------------------------ |
| **Words from** | My flashcards, leaning toward words still being learned, or tables |
| **JLPT level** | All, or any levels                                                 |
| **Script**     | Romaji, Japanese (not in Crossword), Hiragana or Katakana          |
| **Word count** | 10–40; games up to 100 or *All*                                    |

- A ticked class table lists its lessons under it; ticking some narrows the
  words to them.
- Known words come last: only when the others can't fill the puzzle or game.
- The words of the last two rounds sit out when there are enough others.
- **How to play** shows each move as a small diagram.
- *Reveal* ends a puzzle without counting it.
- **Save as PDF** makes an A4 worksheet with an Answers page.

<details>
<summary><b>Crossword</b></summary>

- **Layout** is *Numbered* (clues in a list) or *Arrows* (each clue in a square
  before its answer).
- The current clue sits above the grid. Tap a crossing square again to switch
  direction; romaji turns into kana in a kana grid.
- A right square locks. A word with every square right turns teal and its
  clue gets a ✓; single squares never show.
- **Hint** fills the square I'm on, and **Check** marks the wrong ones.
- Keys: arrows move, Tab goes to the next word, Space switches direction.

</details>

<details>
<summary><b>Word search</b></summary>

- Only the English is given. Words run in all eight directions; drag across one,
  or tap its first and last letter.
- **Write the Japanese first** has me write each word before hunting for it.
- In *Japanese*, the grid's kanji carry their readings; **Furigana** turns them
  off.

</details>

### Games

**Match**, **Listening**, **Numbers**, **Word chain** and **Sentences**, on the
same setup screen as Puzzles.

- A right answer turns teal with a ✓, a wrong one apricot with a ✕. No sounds,
  points or confetti.
- A game left part-way is kept on this device; its setup offers **Resume**.
- On a keyboard, arrows move, Enter or Space picks and 1–4 picks a choice.

<details>
<summary><b>Match</b></summary>

- Tap a word, then its meaning, in rounds of up to 6 pairs against the clock. A
  wrong pair adds a second.
- A medal for pace: **gold** under 2s a pair, **silver** under 3s, **bronze**
  under 4s.
- Two words that share a meaning never meet in one round.

</details>

<details>
<summary><b>Listening</b></summary>

- Hear a word and pick its English from four. Nothing written shows until I
  answer; then a tap plays any choice.
- No two choices share a meaning, and of two words that sound alike only one
  plays.

</details>

<details>
<summary><b>Numbers</b></summary>

- Hear a number and type its digits: prices, times, dates, phone numbers, ages
  and counts of people. **Kind** picks one or mixes them all.
- **月** goes on to the day and **時** to the minutes; はん is 30.
- Only numbers with a recording are asked, and a kind shows once it has some.
- The phone numbers are made up and can't ring anybody. Read digit by digit,
  2 and 5 are said long, にい and ごお; other numbers keep に and ご.

</details>

<details>
<summary><b>Word chain</b></summary>

- しりとり: type a word that starts with the kana the last one ended on. Any
  word in raume counts, except a particle.
- A final ー doesn't count, a final small ゃゅょ counts as its big kana, and ん
  carries on from the kana before it (きっさてん → て).
- Only a link with no miss, hint or skip scores.

</details>

<details>
<summary><b>Sentences</b></summary>

Practises the Everyday Sentences, polite, casual or both:

- *Build*: tap the Japanese pieces into order. Another natural order counts too.
- *Particles*: fill each particle from six. Where は and が both fit, either is
  right.
- *Verb form*: pick the verb's form from four; the English decides.
- *Meaning*: read the Japanese and pick its English from three.

Misses come back at the end.

</details>

### Quiz

Every word of the tables I pick, once in each card type switched on, with no
scheduling: a check of what I know, not a review.

```
setup → Start → type, Return → Next (Return) → wrap-up
```

- The setup shows **Words from**, **Card types** (Settings' switches), and how
  many words and questions that makes.
- The card is the review card's, with **Next** for the ratings.
- A miss comes back once at the end. Every answer is saved as I give it.
- **Earlier answers**, under the card, shows how the word went before in each
  card type.
- A finished round counts as a study day.
- **Stats**, above **Start**: Quiz's own screen, as the games' below, plus
  **By card type** (% right in each) and **Best rounds** for each pick.

### Stats

Each puzzle and game keeps its own (Quiz too, by round):

- **Overview** (played, time, streak) and a trend of the last 30.
- **Personal bests**, one per setup.
- **Tricky words**, missed in two or more games; **Practise these** plays just
  them.
- **Reset** clears one style's stats on every device, after asking.

---

## Accounts and storage

Practice works with or without an account. Cards and Journal days never mix;
signing in from guest moves my words, table names, games and marks up.

|                    | **Guest**                     | **Signed in**                                    |
| ------------------ | ----------------------------- | ------------------------------------------------ |
| Where data lives   | This browser's `localStorage` | My own Supabase project; the one account is mine |
| Network            | None                          | Syncs; works offline and catches up              |
| First visit        | Starts with the Fruits table  | My own deck                                      |
| Restoring a backup | Replaces this browser's data  | Merges, never deletes                            |
| New tables, notes  | No                            | Yes                                              |

- **Local-first**: every change applies at once. What couldn't sync is queued,
  survives a reload, and retries on its own.
- **Everything follows the account**: reviews, stats, settings and preferences,
  the newer change winning. Only the theme, the icon badge and drafts stay on
  the device.
- **Signing out** clears the account's data from the browser. If something isn't
  in the account yet, I choose: keep it there for the next sign-in, or delete it.
- **Two devices at once** never overwrite each other: a review counts once, a
  note keeps both versions, a Journal day the sentences from both.
- **A full device says so**: what can't be saved here shows a notice, never a
  silent loss.
- **One backup file** holds cards, reviews, notes, Journal, my words, stats and
  settings.
- **Use counts**: signed in, raume counts the screens I open, the controls I
  tap and active time, by screen and by hour, a row a day per device; Stats ›
  Usage shows them. Never what I type or which word; not in the backup.
- **Nothing is deleted** except my own words, tables and notes. A hidden word
  keeps its schedule and history.
- **Sync status**: when something can't sync, Practice shows **Sync now** or
  **Sign in**, and **What's pending?** lists it.
- **Updates itself** on coming back to the app, never in the middle of a review,
  game, note or search.
- New accounts are off by default (`allowSignups: false`); see the
  [setup guide](docs/supabase-setup.md).
- The anon key in `js/config.js` is safe to commit, as Row Level Security
  protects the data. The service-role key never is.

---

## Development

Plain HTML, CSS and classic `<script>` tags, all hanging off one global,
`window.RaumeStudy`.

```bash
npm run validate                    # every JS file parses, the vocab data is well-formed
npm install && npm test             # smoke, sync, service-worker, sentence tests
node scripts/smoke-test.js games    # one area: reference | flashcards | games
node scripts/sync-test.js           # sync, two windows, full storage, backups
node scripts/check-import.js my.tsv # a word list against raume's own rows
node scripts/sentence-report.js     # each sentence's checks, and what needs a person
npm run generate:vocab-ids          # give new vocab rows their permanent ids
```

The smoke test can't reach Supabase, so the signed-in path is checked by hand.
It prints its seed: `SMOKE_SEED=<seed>` before it reruns a failure exactly.

Pushing `main` deploys to GitHub Pages only once `npm run validate` and the
full `npm test` pass (`.github/workflows/pages.yml`); a failure stops it.

| Doc                                                  | Covers                                          |
| ---------------------------------------------------- | ----------------------------------------------- |
| [`docs/guide/`](docs/guide/README.md)                | raume in pictures: each part, and what it does  |
| [`docs/architecture.md`](docs/architecture.md)       | Constraints, files, storage, offline, deploying |
| [`docs/design.md`](docs/design.md)                   | Type, palette, controls, dark mode              |
| [`docs/sentence-checks.md`](docs/sentence-checks.md) | How each sentence is checked, reviewed, sourced |
| [`docs/japanese-audit.md`](docs/japanese-audit.md)   | How raume's Japanese is audited, and its limits |
| [`docs/supabase-setup.md`](docs/supabase-setup.md)   | Setting up the optional account backend         |
| [`docs/audits/`](docs/audits/legal-privacy-licensing-audit.md) | Privacy, licences and security, audited |

---

## Licence

The **code** is under the [PolyForm Noncommercial License 1.0.0](LICENSE.md);
the original **content** (the vocabulary and kanji tables, Help and these docs)
is under [CC BY-NC-SA 4.0](LICENSE-CONTENT.md). Either may be used, studied,
shared and adapted for any noncommercial purpose; shared content needs credit
and the same licence. The `raume` name, wordmark and logo are reserved: see
[`NOTICE`](NOTICE). **Support raume** on [Ko-fi](https://ko-fi.com/raume).

Third-party parts keep their own licences:

- **`ts-fsrs`, `supabase-js`** and the code bundled in them: MIT and BSD
  (`vendor/*.LICENSE.txt`).
- **Fit to my reviews**: ported from `fsrs-rs`, BSD (`vendor/*.LICENSE.txt`).
- **Lucide-derived icons**: ISC and MIT (`vendor/*.LICENSE.txt`).
- **Inter**: SIL Open Font License (`fonts/*.LICENSE.txt`).
- **Kanji and kana stroke order** (`data/kanji-strokes.js`,
  `data/kana-strokes.js`): adapted from [KanjiVG](http://kanjivg.tagaini.net),
  © Ulrich Apel, [CC BY-SA 3.0](http://creativecommons.org/licenses/by-sa/3.0/)
  (`data/kanji-strokes.LICENSE.txt`); those files stay under CC BY-SA.
- **Kanji reading words** (`data/kanji-readings.js`): which kana of a word
  each kanji reads, adapted from [JMdict](https://www.edrdg.org/jmdict/j_jmdict.html)
  (EDRDG) via [JmdictFurigana](https://github.com/Doublevil/JmdictFurigana),
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/); that file
  stays under CC BY-SA.
- **Pitch accents** (`data/pitch-accents.js`): adapted from
  [Kanjium](https://github.com/mifunetoshiro/kanjium) by Uros O.,
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/); that file
  stays under CC BY-SA.
- **JLPT levels and word lists** (`data/jlpt-words.js`): from Jonathan Waller's
  [JLPT Resources](http://www.tanos.co.uk/jlpt/),
  CC BY, via
  [open-anki-jlpt-decks](https://github.com/jamsinclair/open-anki-jlpt-decks),
  MIT (`data/jlpt-words.LICENSE.txt`).
- **Pronunciation audio** (`audio/*.mp3`): generated with
  [VOICEVOX](https://voicevox.hiroshiba.jp/), voice VOICEVOX:四国めたん;
  reusing a clip needs that credit and follows the terms in [`NOTICE`](NOTICE).
