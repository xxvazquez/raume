# raume in pictures

What each part of raume does, how to use it, and what happens next. Help,
inside the app, has every detail.

[Overview](#overview) · [First visit](#first-visit) ·
[Flashcards or Quiz](#flashcards-or-quiz) · [Vocabulary](#vocabulary) ·
[Kanji](#kanji) · [Library](#library) · [Flashcards](#flashcards) ·
[Card types](#card-types) · [Kana](#kana) · [Listening](#listening) ·
[Sentences](#sentences) · [Puzzles and games](#puzzles-and-games) ·
[Quiz](#quiz) · [Stats](#stats) · [Settings](#settings) ·
[Learning paths](#learning-paths)

---

## Overview

Four sections. Each has its own colour.

![The four sections: Vocabulary, Kanji, Library and Practice](sections.webp)

| I want to                        | Where                              | Scheduled? |
| -------------------------------- | ---------------------------------- | ---------- |
| Find what a word means           | **Vocabulary**                     | No         |
| See how a kanji is written       | **Kanji**                          | No         |
| Keep class notes                 | **Library** › Notes                | No         |
| Write my own sentences           | **Library** › Journal              | No         |
| Read and listen to a short book  | **Library** › Books                | No         |
| Learn words and remember them    | **Practice** › Dashboard           | **Yes**    |
| Learn hiragana and katakana      | **Practice** › Kana                | **Yes**    |
| Test what I know now             | **Practice** › Quiz                | No         |
| Practise with a game             | **Practice** › Puzzles or Games    | No         |

**Scheduled** means spaced repetition: raume picks the day I see a word again.
Everything else happens when I choose, and never changes those days.

```mermaid
flowchart LR
  R([raume]) --> V[Vocabulary] & K[Kanji] & N[Library] & P[Practice]
  V --> V1[Search, Tables, Options]
  V --> V2[A table: Filter, Study]
  K --> K1[A kanji: readings, strokes, Write it]
  N --> N1[Notes] & N2[Journal] & N3[Books] & N4[Links]
  P --> P1[Dashboard: flashcards, Stats]
  P --> P2[Kana] & P3[Puzzles] & P4[Games] & P5[Quiz]
  classDef v fill:#dbe1ef,stroke:#7689b2,color:#3d3f4d
  classDef k fill:#f1e2d6,stroke:#c09878,color:#3d3f4d
  classDef n fill:#e4e7d9,stroke:#98a282,color:#3d3f4d
  classDef p fill:#e4def0,stroke:#9080b8,color:#3d3f4d
  class V,V1,V2 v
  class K,K1 k
  class N,N1,N2,N3,N4 n
  class P,P1,P2,P3,P4,P5 p
```

The account button, top right, holds **Practice settings**, **Help** and
**Appearance**.

---

## First visit

1. Open **Practice**. Sign in, or tap **Use without an account** (everything
   then stays on this device).
2. Open **Vocabulary** and tap a table, for example Fruits.
3. Tap **Study**. A flashcard opens.
4. Type the meaning. Press Return.
5. Look at the answer. Press Return to accept the rating.
6. Come back tomorrow: **Practice** › **Start**.

Stopping in the middle loses nothing. Every rating is already saved.

---

## Flashcards or Quiz

The cards look the same. The buttons under the answer are different.

![A flashcard with four ratings, beside a Quiz card with Next](review-or-quiz.webp)

|                          | Flashcards (left)                  | Quiz (right)                     |
| ------------------------ | ---------------------------------- | -------------------------------- |
| Name at the top          | Review                             | Quiz                             |
| Buttons                  | **Again · Hard · Good · Easy**     | **Next**                         |
| Who picks the words      | raume: the ones due today          | I do: any tables, any day        |
| What it saves            | My rating and the next date        | Right or wrong                   |
| What it changes          | Rings, Dashboard, next reviews     | Quiz stats and my streak         |
| **Spaced repetition**    | **Yes**                            | **No**                           |
| Use it to                | Learn and remember                 | Check what I know                |

**Study** on a table is flashcards, not a quiz. It is scheduled even when no
word is due.

```mermaid
flowchart TD
  Q{What do I want?} -->|Learn the words in a table| A[Table › Study]
  Q -->|Do today's reviews| B[Practice › Start]
  Q -->|Test myself| C[Practice › Quiz]
  A --> S[Scheduled]
  B --> S
  C --> T[Not scheduled]
  classDef y fill:#e4def0,stroke:#9080b8,color:#3d3f4d
  classDef o fill:#ffffff,stroke:#b9b9c9,color:#3d3f4d,stroke-dasharray:4
  class A,B,S y
  class C,T o
```

---

## Vocabulary

**What it is:** tables of words, by topic.
**What it's for:** looking up a word, and choosing words to learn.
**Scheduled:** no. That starts when I tap **Study**.

<img src="vocabulary.webp" width="280" alt="Vocabulary, with six numbered parts">

1. **Search**: Japanese, kana, romaji or English, in every table.
2. **Tables**: jump to a table.
3. **Options**: show or hide furigana, romaji and English; Print; Customise.
4. **Grammar**: the N5 and N4 grammar points, each with its sentences.
5. **Topic**: tap to fold its tables away.
6. **Table**: tap to open it.

### Inside a table

<img src="table.webp" width="280" alt="The Fruits table, with six numbered parts">

1. **⋯**: columns, Cover answers, Print.
2. **Study**: turns the words shown into flashcards and starts.
3. **Search**: this table only.
4. **Filter**: All, New or Tricky; also lessons or grammar points.
5. **Ring**: empty is new, half is learning, broken is tricky, full is known.
6. **Speaker**: plays the word.

Tap the English or ⓘ for a word's forms and particles. Hold a row for
**Play**, **Copy**, **Mark as known**, **Edit** and **Hide row**.

---

## Kanji

**What it is:** N5 and N4 kanji, in themes.
**What it's for:** seeing what a kanji means, how it's read and how it's
written.
**Scheduled:** no. A theme's **⋯** › **Study** makes flashcards, and those are.

<img src="kanji.webp" width="280" alt="A kanji's sheet, with five numbered parts">

1. **‹ ›**: the next or previous kanji.
2. **Mark as known**: I decide when I know it.
3. **Speaker**: plays the reading. On'yomi is in katakana, kun'yomi in
   hiragana.
4. **Replay**: draws the strokes again, in order.
5. **Write it**: a pad to practise on. Three misses show a hint.

| To practise          | Use                                          | Scheduled? |
| -------------------- | -------------------------------------------- | ---------- |
| Writing, freely      | **Write it**, in the kanji's sheet           | No         |
| Writing, from memory | **English to kanji by hand** flashcards      | **Yes**    |
| Reading              | **Kanji to reading** flashcards              | **Yes**    |

Both kinds of flashcard start off: see [Card types](#card-types).

---

## Library

**What it is:** **Notes** (class notes) and **Books** (graded readers with
audio), which need an account; **Journal** (a few questions a day) and **Links**
(sites I learn from).
**What it's for:** keeping what I learn, reading, and writing in Japanese.
**Scheduled:** no. Nothing here is scored.

<img src="journal.webp" width="280" alt="The Journal, with six numbered parts">

1. **Tabs**: Notes, Journal, Books, Links.
2. **⋯**: 1 to 5 questions a day; Print.
3. **Question**: tap a dotted word for its meaning.
4. **Blurred line**: the English. Tap to show it.
5. **My answer**: tap it for its words and grammar, and **Check**.
6. **↑**: saves the sentence.

**Check** looks for common beginner slips. It doesn't find every mistake.

---

## Flashcards

**What it is:** cards that ask one word at a time.
**What it's for:** learning words and still knowing them later.
**Scheduled:** yes.

<img src="dashboard.webp" width="280" alt="The Dashboard, with six numbered parts">

1. **Tables**: which tables today's words come from.
2. **Stats**: my progress over time.
3. **Start** or **Continue**: today's session.
4. **Ring**: how much of a table I know, and its words due today.
5. **Streak**: days in a row with some practice.
6. **Missed today**: tap a word to practise it.

### After I answer

<img src="answer.webp" width="280" alt="An answered flashcard, with four numbered parts">

1. The question.
2. The correct answer.
3. ✓, or ✕ with what I wrote.
4. The ratings. The time under each is when the card comes back.

```mermaid
flowchart TD
  A[raume picks a rating.<br>Return accepts it] --> G[Again<br>I didn't know it<br>about ten cards later]
  A --> H[Hard<br>right, but difficult<br>a shorter wait]
  A --> O[Good<br>right<br>a normal wait]
  A --> E[Easy<br>right at once<br>a long wait]
  classDef a fill:#ffffff,stroke:#63558a,color:#3d3f4d
  classDef w fill:#f8dbc6,stroke:#e0956a,color:#3d3f4d
  classDef h fill:#f0e9da,stroke:#d4a35b,color:#3d3f4d
  classDef r fill:#dceced,stroke:#5e9ea0,color:#3d3f4d
  classDef e fill:#e4def0,stroke:#9080b8,color:#3d3f4d
  class A a
  class G w
  class H h
  class O r
  class E e
```

Each right answer makes the wait longer. With **Good** every time, for example:

```mermaid
flowchart LR
  A[10 minutes] --> B[2 days] --> C[11 days] --> D[46 days] --> E[5 months]
  classDef e fill:#e4def0,stroke:#9080b8,color:#3d3f4d
  class A,B,C,D,E e
```

- A word is asked in one direction a day. The other cards wait for tomorrow.
- A new word comes back once in the same session, even after **Good**.
- The day runs from 4am to 4am.

---

## Card types

One word can have several cards, named for what I see and what I answer. The
switches are in **Practice settings** › **Card types**.

![Five cards: typed, kanji reading, written, sentence and sound](cards.webp)

| Card                         | I see                    | I do                      | At first |
| ---------------------------- | ------------------------ | ------------------------- | -------- |
| Japanese to English          | The word                 | Type the meaning          | **On**   |
| English to romaji            | The meaning              | Type the Japanese         | **On**   |
| English to kana              | The meaning              | Type it in kana           | Off      |
| Romaji to English            | The romaji               | Type the meaning          | Off      |
| Word in kanji to reading     | The word, no furigana    | Type its reading          | Off      |
| Kanji to reading             | One kanji underlined     | Type that kanji's reading | Off      |
| English to kana by hand      | The meaning              | Write it by hand          | Off      |
| English to kanji by hand     | The meaning              | Write it by hand          | Off      |
| English to Japanese sentence | An English sentence      | Tap the pieces in order   | Off      |
| Sound to English             | Only a speaker           | Type the meaning          | Off      |
| Sound to romaji              | Only a speaker           | Type the sentence         | Off      |

Each card has its own schedule. **English to kana** is English to romaji
typed in kana, the same card, so only one of the two is on. **Word in kanji
to reading** waits until every kanji in the word is marked known.

---

## Kana

**What it is:** a drill for hiragana and katakana.
**What it's for:** reading each kana without stopping to think.
**Scheduled:** yes, apart from words.

1. **Practice** › **Kana**. **Groups** picks which kana.
2. **Start**. Type the reading of the kana.
3. Right: my speed sets the rating. Fast is **Easy**, steady **Good**, slow
   **Hard**.
4. Wrong: the kana I read appears beside the one asked, to compare.
5. **Groups** › Pairs: hear さき or さっき and tap the word I heard. Without a
   recording, the English names the word to pick.

---

## Listening

**What it's for:** understanding Japanese by sound.

| I want to                           | Use                                  | Scheduled? |
| ----------------------------------- | ------------------------------------ | ---------- |
| Hear a word                         | The speaker in any table             | No         |
| Hear it and pick from four meanings | **Games** › Listening                | No         |
| Hear a number and type its digits   | **Games** › Numbers                  | No         |
| Hear it and type the answer         | **Sound to English** / **romaji** cards | **Yes** |
| Hear っ or a long vowel, tap it     | **Kana** › Groups › Pairs            | **Yes**    |

---

## Sentences

**What it's for:** seeing grammar in real sentences, and building them.

| I want to                        | Use                                         | Scheduled? |
| -------------------------------- | ------------------------------------------- | ---------- |
| Read sentences for one point     | Everyday Sentences › **Filter**             | No         |
| Practise order, particles, verbs | **Games** › Sentences                       | No         |
| Remember sentences               | **English to Japanese sentence** cards      | **Yes**    |

Building one: tap the pieces in order, then **Check**. On a card, a few pieces
don't belong. Another natural order counts too.

---

## Puzzles and games

**What it is:** two puzzles and five games, most of them made from my words.
**What it's for:** a different way to practise. All optional.
**Scheduled:** no. A wrong answer never touches my flashcards.

![Crossword, Word search, Match and Listening](games.webp)

| Game            | What I do                                             |
| --------------- | ----------------------------------------------------- |
| **Crossword**   | Read the English, type the Japanese                   |
| **Word search** | Read the English, find the Japanese                   |
| **Match**       | Tap a word, then its meaning, against the clock       |
| **Listening**   | Hear a word, pick its meaning                         |
| **Numbers**     | Hear a price, time or date, type its digits           |
| **Word chain**  | Type a word starting with the last one's final kana   |
| **Sentences**   | Build sentences, choose particles and verb forms      |

Pick a game, pick the words, then **Start**. The result goes to that game's
**Stats** and counts for my streak.

---

## Quiz

**What it is:** every word I choose, once in each card type switched on.
**What it's for:** checking what I know now.
**Scheduled:** no. Answers are saved to Quiz's own stats.

1. **Practice** › **Quiz**. **Words from** picks the tables, or a class table's
   lessons.
2. **Start**. Type the answer, Return, **Next**.
3. A missed word comes back once, at the end.

Kanji themes aren't in **Words from**: **Study** the theme first, then pick
**Flashcards**.

---

## Stats

**Dashboard** › **Stats**. There is nothing to do here, only to look at.

- **Studied**: words with a card reviewed at least once.
- **Mastered**: words I can recognise and say (Meaning and Say held), or
  marked known by hand, counted beside it.
- **Meaning**, **Say**, **Read**: words holding each skill. A card is held
  once it's remembered three weeks and answered right again a day or more
  after the answer before.
- **Retention**: an estimate of what I'd remember today.
- **Recall**: what I really got right in the last 30 days.
- **Awards**: for real progress. One I've earned never disappears. Word,
  table and lesson awards count only what flashcards proved, not words marked
  known by hand.

Puzzles, Games and Quiz each keep their own stats on their own screen.

---

## Settings

Account button › **Practice settings**. Changes save as I make them.

| If                         | Change                               |
| -------------------------- | ------------------------------------ |
| Too many reviews           | Lower **Word recall target**         |
| Too many new words         | Lower **New words a day**            |
| A kind of card is too hard | Switch it off in **Card types**      |
| I don't need a word        | Hold its row › **Hide row**          |
| Romaji is in the way       | **Card types** › **English to kana** |

Signed in, my progress is the same on every device. Without an account it
stays in this browser.

---

## Learning paths

Suggestions, not rules. Start anywhere, skip any step.

```mermaid
flowchart LR
  subgraph Beginner
    A1[Kana: hiragana] --> A2[A small table] --> A3[Study] --> A4[A little each day]
  end
  subgraph Vocabulary
    B1[Choose a table] --> B2[Read and listen] --> B3[Study] --> B4[Quiz or a game]
  end
  subgraph Kanji
    C1[Choose a theme] --> C2[Write it] --> C3[Study] --> C4[Kanji to reading cards]
  end
  subgraph Listening
    D1[Tap speakers] --> D2[Listening game] --> D3[Sound cards]
  end
  subgraph Review
    E1[Start: due words] --> E2[Missed today] --> E3[Filter: Tricky, Study]
  end
```

If the Dashboard has words for today, **Start** is enough. If it has none, the
day's words are done: pick a new table, a quiz, a game, or rest.
