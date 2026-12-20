# Japanese accuracy audit

How the Japanese already in raume is checked for being right and natural. It
adds nothing: no new words, sentences or grammar, and no grammar to learn. The
rules a machine runs on every sentence, and the evidence kept so far, are in
[sentence-checks.md](sentence-checks.md), and both stay as they are.

Nothing in raume changes because of a finding until I approve that change.

What it serves: raume isn't a textbook. It's a reliable place to learn from
accurate vocabulary, real sentences and things I enjoy.

## Real Japanese, not only textbook Japanese

I want to meet Japanese as people speak and write it: contractions, dropped
subjects and particles, casual words, different registers.

- **"Not textbook" is never a finding.** 習ってる, a missing は or a plain-form
  question is right when it fits who is speaking.
- A sentence is judged in its own register. Casual is checked against talk,
  polite against polite, writing against writing.
- **Stiff is a finding too:** a correct sentence nobody would say is worth
  raising.
- A casual line that could sound rude to the wrong person gets that said
  beside it. It isn't made polite.
- Mixing registers by accident, in one line or between speakers, is a finding.

## What the evidence can say

Three things are kept apart, and one never stands in for another: what a
program worked out, what a source says, and what a person judged.

| Class                     | Means                                                                  | Doesn't mean                                   |
| ------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------- |
| Source verified           | A reference states this exact point (a reading, a meaning)             | That the sentence round it is natural          |
| Corpus supported          | A corpus shows the pattern used widely, by many writers                | That it's correct, or right for a learner      |
| Native-source supported   | Several independent texts, believed to be by native writers, agree     | That the writers are native, or checked raume  |
| Published usage           | A named published work uses it, by this speaker in this situation      | That it's common, or that people say it outside fiction |
| Assisted assessment       | Read against the checklist with software, its reasoning written down   | Human review, expert review or verification    |
| Human review              | A named person read it, with what qualifies them and the date          | Native-speaker verification, unless they are one |
| Native-speaker verified   | A native speaker checked this very item in raume                       | —                                              |
| Unresolved                | The evidence is missing, thin or disagrees                             | That it's wrong                                |

- **None so far:** no item has Human review by a teacher or expert, or
  Native-speaker verified. Expert assessment is a qualified person's only;
  neither is ever given to an assisted assessment.
- **An assisted assessment is an opinion.** It can raise a finding and argue
  for a fix. Alone, it never settles a doubt about naturalness.
- **What is known about a source is recorded, not assumed.** Who wrote it, and
  whether it says they're native, declares it themselves, or doesn't say.
  Unknown is written as unknown, and no label stands in for it.
- **A check that passes is never evidence of naturalness.**
- A finding can hold several classes, each with its own evidence.

### The statuses that came before

**Reviewed here**, **Source-attested** and **Assessed** keep their names,
meaning, dates, notes and fingerprints. They aren't renamed to a class above:

- The 20 Reviewed here sentences stay a careful non-native reading, as
  [sentence-checks.md](sentence-checks.md) says. Their entries don't name who
  read them, so they're not counted as Human review.
- The 17 Source-attested ones each match one sentence by a self-declared
  native. That is true of that sentence only, and proves no wider rule.
- An assisted assessment made in this audit is never written as Reviewed here.

## Leads and evidence

- **One example is a lead**, a reason to look further: one Tatoeba sentence,
  one web page, one textbook line, one manga panel. It can't support a
  dictionary entry, a particle list or a rule of use.
- A general claim needs a reference that states it, or several independent
  sources that agree. Copies of one text count once.
- Not finding something is not evidence against it.
- Sources that disagree are all recorded, and the finding stays Unresolved.

## Closing a finding

A judgement is never left open just because no native speaker checked it. Each
gets one decision on the best evidence there is:

- **Change**, **accept another answer**, or **keep as it is**, with the reason,
  what the evidence doesn't show, and how confident it is.
- A decision closes the question, not the doubt: a point no source settles
  still has no higher class than Assisted assessment, and says so.
- Confirmed errors, valid alternatives and matters of taste are named as such.
- A decision to change something still waits for my approval. What I approved is
  under `changes`, with any wording I chose over the one proposed.

The decisions are in `closure` in `docs/japanese-audit.json`, beside the
findings, which stay as first written.

## Automated checks

A check is a diagnosis: it says where to look. A pass says only that this one
rule found nothing, and a failure may be the check's own limit.

| A check can show                                 | It can't show                                 |
| ------------------------------------------------ | --------------------------------------------- |
| Romaji and furigana disagree                     | That the reading fits this sentence           |
| A form breaks its verb or adjective class        | That anyone would say it here                 |
| raume and a dictionary label a verb differently  | Which is right, or every particle it takes    |
| A level is harder than a list                    | A true JLPT level: no official list exists    |
| The same word differs between two places         | Which of the two is right                     |

Dictionary labels (word class, transitive or not, common) never establish on
their own that something is natural, that its particles are complete, or that
it fits its context.

## Sources

raume is where I learn, so a source is judged by how well it helps me learn
right, natural Japanese. The repo is public all the same: it keeps references
and findings, never a source's own text.

**Read** below means the source's own page or file was opened on 2026-12-18.
**Reported** means search results describe it, because most NINJAL sites
didn't answer that day (`www2`, `clrd`, `chunagon`, `shonagon`, `npcmj`). A
reported fact is confirmed on the source's page before anything relies on it.

### Which source answers what

Sources aren't interchangeable. Each one answers its own kind of question.

| The doubt                                   | First                                       | Then                                | Can't settle it             |
| ------------------------------------------- | ------------------------------------------- | ----------------------------------- | --------------------------- |
| Which particles a verb takes                | Case Particle Bank                          | Basic Verb Database, BCCWJ          | JMdict, one example         |
| Particles of an adjective, or with 〜たい   | Grammar Pattern Bank, a published grammar   | CEJC, BCCWJ                         | Case Particle Bank: verbs only |
| Whether people say this                     | CEJC                                        | Manga, dialogue in modern fiction   | NPCMJ, JMdict, UniDic       |
| Too polite, too blunt, or odd to this person | CEJC, Irodori                              | Manga, with who speaks to whom      | BCCWJ, dictionaries         |
| Words that go together                      | BCCWJ in writing, CEJC in speech            | Modern fiction                      | JMdict                      |
| Word order                                  | CEJC, BCCWJ                                 | NPCMJ, for which orders are built   | A count of one order alone  |
| A Pattern's form and meaning                | Grammar Pattern Bank                        | Irodori, a published grammar        | Any corpus alone            |
| A word's meaning, reading or class          | JMdict                                      | Basic Verb Database, for verbs      | CEJC, manga                 |
| How a sentence splits, its readings         | UniDic, as a check                          | JMdict                              | UniDic as proof             |
| What learners get wrong                     | I-JAS                                       | —                                   | I-JAS never shows what's right |
| Whether the English is faithful             | JMdict, with the context written down       | —                                   | Any Japanese corpus         |

### First for the sentences

**Japanese Case Particle Bank** (NINJAL, 日本語格助詞バンク)

- **Access:** the [site](https://www2.ninjal.ac.jp/caseparticlebank/) didn't
  open. Its data did: the
  [Case Particle Database](https://repository.ninjal.ac.jp/records/2000644),
  version 2026.04, is an open 2.2 MB download with no account, taken on
  2026-12-18.
- **Search:** by verb with its particles, or by the particle's role (reported).
- **Covers:** 754 verb entries (read). Each sense has its particle patterns,
  each particle's role, whether the verb needs it, and marked examples.
- **Limits:** verbs only, and everyday ones are missing: 習う, 来る, 読む, 書く,
  聞く, 作る, 借りる, 勉強する. A missing verb or particle proves nothing. It
  doesn't say how common or how polite a pattern is.
- **Licence:** the data is CC BY 4.0 (read). The site's own design is all
  rights reserved (reported).

Its sister, the
[Basic Verb Database](https://repository.ninjal.ac.jp/records/2000614)
(2026.02, 800 verbs, CC BY 4.0, read), gives senses and examples, and does
hold 来る, 書く and 借りる. It replaces the verb handbook listed here before.

**Corpus of Everyday Japanese Conversation** (NINJAL, CEJC)

- **Access:** [site](https://www2.ninjal.ac.jp/conversation/cejc.html) not
  reached. Free through the Chunagon search after registering in person; the
  full corpus is paid (reported).
- **Search:** by text or by word and word class, with the sound to listen to
  but not to download (reported).
- **Covers:** 200 hours of everyday conversation (read), in 577 conversations
  with 1,675 speakers, about 2.4 million words (reported).
- **Limits:** small, so a rare phrase not being there means little. Real speech
  has slips and half sentences: one hit shows it was said, not that it's a good
  model. Few beginner phrases come in the same situation as raume's.
- **Licence:** no commercial use on a free account, and machine learning needs
  the paid plan (reported). Full terms not read.

### The two NINJAL downloads

Both came from NINJAL's own repository on 2026-12-18, with no account and no
extra terms. They, and anything made from them, stay on my computer, outside
git.

| Dataset                                        | File                                       | Version    | Licence   | DOI                                                                        |
| ---------------------------------------------- | ------------------------------------------ | ---------- | --------- | -------------------------------------------------------------------------- |
| 日本語格助詞データベース (Case Particle)       | [`nihongo_kakujoshi_database_20260430.zip`](https://repository.ninjal.ac.jp/record/2000644/files/nihongo_kakujoshi_database_20260430.zip) | 2026.04.30 | CC BY 4.0 | [10.15084/0002000644](https://doi.org/10.15084/0002000644) |
| 日本語文型データベース (Grammar Pattern)       | [`nihongo_bunkei_database20260126.zip`](https://repository.ninjal.ac.jp/record/2000610/files/nihongo_bunkei_database20260126.zip) | 2026.01.26 | CC BY 4.0 | [10.15084/0002000610](https://doi.org/10.15084/0002000610) |

**Attribution**, needed wherever their content is shared: name the editors, the
title, the publisher, the DOI and the licence, and say what was changed.

- パルデシ・プラシャント, 岸本秀樹 (eds), 『日本語格助詞データベース』, 国立国語研究所, 2026,
  CC BY 4.0.
- パルデシ・プラシャント, 砂川有里子 (eds), 『日本語文型データベース』, 国立国語研究所, 2026,
  CC BY 4.0.

Who wrote each example, and whether they're native, isn't stated for either.
The credits name the editors, annotators and writers only.

### For particular doubts

**Japanese Grammar Pattern Bank** (NINJAL, 日本語文型バンク): checks the
Pattern lines, nothing else. raume adds no grammar from it.

- **Access:** the [site](https://www2.ninjal.ac.jp/bunkeibank/) didn't open.
  The [Grammar Pattern Database](https://repository.ninjal.ac.jp/records/2000610)
  behind it, version 2026.01, is an open 1.6 MB download, taken on 2026-12-18.
- **Search:** by form or meaning (read, on NINJAL's list of resources).
- **Covers:** 800 patterns (read), with level, use, what comes before and
  examples; 〜たい, 〜てください, 〜前に, 〜後で and 〜ほうがいい are in. About 400
  more are due by March 2028 (reported).
- **Only a check on the Patterns already there.** A pattern it has and raume
  doesn't is never a finding.
- **Limits:** a teaching reference. It explains a pattern, and can't say
  whether raume's sentence is natural. Its levels aren't official JLPT ones.
- **Licence:** data CC BY 4.0 (read).

**BCCWJ, parts 1 and 2** (NINJAL): how Japanese is written.

- **Access:** not reached. Shonagon needs no account, only its conditions
  accepted; Chunagon needs registration (reported).
- **Search:** Shonagon by text only, up to 500 results; Chunagon by word and
  word class (reported).
- **Covers:** part 1, 104.3 million words: books, magazines, newspapers, blogs,
  forums, textbooks, laws (read). Part 2 opened in March 2026 (read) with about
  23 million words from books of 2006 to 2010, growing to 2025 (reported).
- **Limits:** writing, not speech. A blog or a novel's dialogue is nearest to
  talk, and neither is talk. Part 2 is still books only.
- **Licence:** research use, commercial use asked for separately (reported).

**NPCMJ** (NINJAL): how a sentence is built.

- **Access:** not reached. The project ended in March 2022 and its first search
  closed (reported). The same work goes on as the
  [Kainoki Treebank](https://kainoki.github.io/), open, searchable and
  downloadable with no account mentioned (read).
- **Covers:** about 90,000 sentences, written and spoken; Kainoki is near
  1.5 million words (read).
- **Limits:** shows structure only, never how natural or common something is.
  Its own page says mistakes remain.
- **Licence:** Kainoki CC BY 4.0 (read), NPCMJ the same (reported).

**UniDic** (NINJAL): a dictionary for splitting text by program.

- **Access:** [site](https://clrd.ninjal.ac.jp/unidic/) not reached. A 664 MB
  download whose licence has to be agreed to, plus a program to run it
  (reported).
- **Covers:** word class, form and reading, for writing and for speech.
- **Limits:** it guesses, with mistakes on casual speech and on kana. An
  automated check like the others: it points, it proves nothing.
- **Licence:** GPL, LGPL or BSD, commercial use allowed (reported).
- **Worth it?** Not for the sentences: their pieces and readings are already
  set by hand. Perhaps later, for the longer texts.

### Not for this audit

- **I-JAS** (NINJAL): 1,000 learners and 50 native speakers (read). Useful only
  for what learners get wrong. A learner's sentence is never evidence that
  raume's is right. It needs a Chunagon account and its own application, for
  research and education only (reported). No stage needs it.
- **NWJC** (NINJAL): 25.8 billion words of web text from 2014, with no public
  search left: one closed in December 2021, the other in February 2024. The
  data goes to joint research projects only (read). **Not available.**

### Published Japanese

Manga and books by native writers show what corpora often can't: who is
speaking, to whom, and why. They help most with what is right but that nobody
would say.

| Kind                 | Good for                                        | Limits                                                       |
| -------------------- | ----------------------------------------------- | ------------------------------------------------------------ |
| Everyday manga       | Casual talk, what's left out, friend or adult   | Written to be read; some characters speak in a made-up way   |
| Modern fiction       | Dialogue, narration, words that go together     | One writer's style; dialogue is tidier than talk             |
| Children's books     | Simple, clear sentences                         | Storybook wording; more kana than adults write               |
| Aozora Bunko, older works | Reading, older words and kanji             | Never evidence for how people speak or write today           |

- **よつばと！, ドラえもん and チーズスイートホーム** are good places to look, with
  care: a small child, a robot and a kitten talk oddly on purpose. An ordinary
  adult or schoolchild in the same scene is better evidence.
- Only works first written in Japanese count. A translation doesn't.
- **I look it up** in a copy I have, or in a publisher's preview. A passage
  counts only once it's been seen on the page, never from memory.
- Each one is recorded with: work, author, edition and date, volume and page,
  who speaks to whom and why, what it supports, and its limits. No text from
  it goes in the repo, the tests or a screenshot.
- Aozora Bunko's works that are out of copyright can be copied and adapted
  freely; those still in copyright can't (read, in its
  [rules](https://www.aozora.gr.jp/guide/kijyunn.html)).

### The other sources

| Source                        | Good for                              | Limits                                         | Use                                                           |
| ----------------------------- | ------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------- |
| JMdict                        | Meanings, readings, word class        | Not naturalness, context or complete particles | CC BY-SA 4.0, credited                                        |
| KANJIDIC2 (EDRDG)             | A kanji's readings and short meanings | Not which readings a beginner meets, nor sound changes or special readings | CC BY-SA 4.0; kept outside the repo, its version noted |
| Irodori (Japan Foundation)    | What beginners are taught, politeness | One course's choices                           | Read and cite; its material can't go into unrelated materials |
| Tatoeba                       | Leads                                 | Self-declared natives, nothing checked         | CC BY 2.0 FR; only id, owner and licence kept, never text     |
| Waller's JLPT lists           | A level to compare with               | Unofficial, from the old test                  | CC BY, already credited                                       |
| Tsukuba Web Corpus            | Words and particles that go together  | Web text, with parsing errors                  | **Optional, not in use**: see below                           |

### Terms and accounts

- A source's terms are read before it's used, and only I accept any that need
  accepting. Registering for Chunagon, agreeing to Shonagon's conditions and
  taking UniDic are mine to do or leave.
- On Chunagon I'd do the searches myself. Whether a program may read its
  results isn't clear yet, so that waits until I've read the terms.
- A source that can't be reached is left out and named as a limitation, never
  guessed at. What only it could settle stays Unresolved.

### Tsukuba Web Corpus

Not used until I've read and accepted its terms myself. The audit doesn't
depend on it: what only it could settle stays Unresolved.

- Its terms limit it to research and education and forbid copying its search
  results. None are reproduced or stored here: no examples, lists or counts.
- If commercial use may apply, permission has to be asked for separately,
  before any use.

## Order

1. **The 189 sentences with no evidence beyond the machine rules**, each with
   its Pattern line.
2. The other 38 sentences' Pattern lines, which no review covered.
3. Verbs and adjectives: forms, particles, transitivity.
4. N5 words, then N4: meanings, notes, levels.
5. Journal questions: Japanese, readings and English.
6. Kanji rows, Kanji to reading words, Numbers, and the same word across
   screens.
7. Pitch accents by sample, Books (raume's own English, glosses and links
   only), my class table and the N3 to N1 words. The pitch-accent sample
   alone is deferred: the accent data stays and still picks each word's
   recording; only the check of its accuracy waits.

Each stage ends with its findings and a stop. The next one waits for a yes.

## Reading a sentence

The six questions of the
[review checklist](sentence-checks.md#review-checklist), then:

| Item               | Question                                                              |
| ------------------ | --------------------------------------------------------------------- |
| `particles-order`  | Is each particle right here, and the word order natural?              |
| `implied-subject`  | Does the English add a subject or fact the Japanese leaves open?      |
| `learner-fit`      | Would someone really say it, and is it clear when it fits?            |
| `pattern-present`  | Is the Pattern really in the sentence, and the one worth noticing?    |
| `pattern-form`     | Is the form before it right (noun + の, て-form, plain form, stem)?    |
| `pattern-meaning`  | Is its meaning right for this sentence, polite or casual?             |
| `pattern-wording`  | Is the same pattern worded the same everywhere?                       |

Each is `pass`, `fail` or `unsure`. Anything unsure is Unresolved, with what
would settle it, until it gets its decision
([Closing a finding](#closing-a-finding)). A Pattern is corrected or left out;
none is added to teach more grammar.

## Recording a finding

The audit's records go in their own file, `docs/japanese-audit.json`, made with
the first stage. `docs/sentence-evidence.json` isn't edited by it. Findings
about my class table or a book's text stay out of the repo.

| Field         | Holds                                                                       |
| ------------- | --------------------------------------------------------------------------- |
| `item`        | The id and the field in question                                            |
| `fingerprint` | The content as it was read, Pattern included                                |
| `finding`     | Exactly what's wrong or in doubt                                            |
| `evidence`    | For each: class, source, where in it, date checked, what exactly it shows   |
| `limitations` | What the evidence doesn't show, and what couldn't be checked                |
| `confidence`  | High, medium or low, and why                                                |
| `proposed`    | The correction, or none yet                                                 |
| `affects`     | Where else the same content shows                                           |
| `decision`    | Mine: open, approved, rejected or deferred, with the date                   |

**Confidence** is in the finding, not in raume's Japanese:

- **High:** a reference states the exact point, and nothing found disagrees.
- **Medium:** independent sources agree, but none states it outright.
- **Low:** a lead, or an assisted assessment alone, however convincing.

A sentence with nothing wrong found is recorded too, as an assisted
assessment: "nothing found", never "correct". A correction is a new entry, and
no earlier record is edited or deleted. An approved change makes its
sentence's old evidence stale, as it does today.

Approved changes are listed under `changes` in the same file: what it was, what it
is now, why, and the fingerprint before and after. The finding itself stays as
first written. Approving a change says only that raume changed: it raises no
evidence class, and isn't human review or native-speaker verification.

## Example

| Field       | v0752 習う, the particles it takes                                                                                       |
| ----------- | ------------------------------------------------------------------------------------------------------------------------ |
| Finding     | Who I learn from is listed with に only. 借りる, もらう and いただく list に / から, so から may be missing here           |
| Evidence    | A lead: Tatoeba 2280703 (tommy_san, declares native Japanese), checked 2026-12-18, uses から with a person               |
| Limitations | One sentence, its approval not looked up; raume's own rows aren't evidence; no reference found that states it            |
| Class       | Unresolved                                                                                                               |
| Confidence  | Low                                                                                                                      |
| Proposed    | None yet. If a reference confirms it: に / から                                                                           |
| Affects     | The word's panel. に in 誰に習ってるの？ (v1268) isn't in question                                                         |
| Decision    | Open                                                                                                                     |
