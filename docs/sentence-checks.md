# Sentence checks

How the Sentences table's content is checked: what a machine decides, what a
person reviews, and what a source can attest. It covers every sentence,
including new ones as they're added.

The wider audit of raume's Japanese, and what its evidence can and can't say,
is in [japanese-audit.md](japanese-audit.md). It keeps its own records and
changes nothing here.

## Statuses

Each sentence has up to three, each with its own evidence. They say only what
was shown, nothing more.

| Status          | Means                                                                       | Evidence                                    |
| --------------- | --------------------------------------------------------------------------- | ------------------------------------------- |
| Machine checked | Passes every deterministic rule below                                       | None kept: worked out on every run          |
| Reviewed here   | Read against the checklist below, every item passed                         | Date, checklist, fingerprint, notes         |
| Source-attested | The same Japanese was written by a contributor who declares native Japanese | Source id, owner, licence, match, dates     |

- **Machine checked** is a floor, not a judgement: the rules catch slips, not
  unnatural Japanese or a loose translation.
- **Reviewed here** is a careful non-native reading. It doesn't claim what a
  native speaker would say.
- **Source-attested** means only that a self-declared native wrote this same
  sentence. Nobody verified the contributor's Japanese or the sentence, and a
  match says nothing about whether it suits raume, its grammar point or its
  level. That's what Reviewed here is for.
- No script ever sets Reviewed here or Source-attested. Both are written by
  hand into `docs/sentence-evidence.json`, one sentence at a time.

## Evidence

`docs/sentence-evidence.json`, keyed by sentence id:

```json
"v1106": {
  "attested": { "source": "tatoeba", "sentence": 227125, "owner": "…", "ownerLevel": 5,
                "approved": true, "licence": "CC BY 2.0 FR", "match": "exact",
                "export": "2026-12-12", "checked": "2026-12-18", "fingerprint": "…" },
  "reviewed": { "date": "…", "fingerprint": "…", "checklist": ["…"], "notes": "…" }
},
"v1225": {
  "assessed": { "date": "…", "fingerprint": "…",
                "results": { "grammar-fits-point": "unsure", "natural-words": "pass", "…": "…" },
                "notes": "…" }
}
```

- **Assessed** is a sentence read against the whole checklist that didn't pass
  it: each item is `pass`, `fail` or `unsure`, and the notes say what's
  unresolved. It isn't a status and never counts as Reviewed here; once it's
  settled, a review replaces it.
- **Fingerprints** tie evidence to the sentence as it was. A review or an
  assessment covers everything shown and taught: Japanese with readings and
  particles, romaji, English and its note, grammar point, level, tiles. An
  attestation covers only the Japanese text the source was matched on.
- **Editing a sentence makes its evidence stale.** Stale evidence stops
  counting and is listed by the report until it's done again.
- **Only provenance is kept.** A source's sentence text is never stored; the
  validator refuses a field it doesn't know, and the test fails on any
  Japanese in the file.

## Machine rules

`scripts/sentence-checks.js`, run by `validate-vocabulary.js` on every
change. A sentence that breaks one fails the validation.

- **Romaji says the furigana:** the same sounds and lengths (below).
- **Particles are marked:** a tile that is only a particle (は, が, を, に, で,
  へ, と, も, から, まで, より, の, か, ね, よ, や, には, では, にも, でも,
  けど) is a `{ p }` segment, unless it isn't a particle there:
  - に making an adverb: 一緒に, 本当に
  - でも opening an utterance ("but")
  - から after a て-form (〜てから)
- **Grammar point:** it exists. It never sets the level.
- **Level** is N5 or N4.
- **Format:**
  - the Japanese ends with 。！？ or …, with no spaces or ASCII punctuation
  - the romaji ends as the Japanese does (。 . ！ ! ？ ? … …)
  - romaji and English start with a capital
  - the English ends with . ! ? or …, and a Japanese ？ is an English ?
  - no stray spaces, and no Japanese in the romaji or English
  - the tiles spell the sentence exactly
- **Duplicates:** the same Japanese (ignoring punctuation) or the same English
  twice.

### Romaji convention

Modified Hepburn, as the rest of raume writes it.

- Long vowels: ā ū ē ō for ああ, うう, ええ, おう / おお and katakana ー;
  えい is `ei`, いい is `ii`.
- Particles as said: は `wa`, へ `e`, を `o` (には `ni wa`).
- ん is `n`, `n'` before a vowel or y (`hon'ya`); っ doubles the next
  consonant, っち is `tch`.
- Spaces between words, a capital to start, the Japanese sentence's own
  punctuation.

What the check enforces is the sound: the same kana and the same lengths. A
macron and a doubled vowel count the same (ō = oo = ou), as do `n'` and `n`,
spaces and capitals. So a spelling choice like `ou` against `ō` isn't failed;
only a wrong or missing sound is. One exception is known: ううん is `uun`, two
separate u's, not a long vowel.

## Reported for review

These need a person, so the report lists them and nothing fails:

- **Level:** a sentence's level is its hardest word's, by raume's own row
  for the word; its grammar doesn't count, and an unlisted word counts for
  nothing. The word finder misses numbers, unlisted words and some forms
  (二つ目), so a sentence it reads otherwise is a question, not an error.
  Once a person settles one, its reason goes in `LEVEL_SETTLED`
  (`scripts/sentence-checks.js`) and the report lists it apart; the test fails
  if a settled one stops disagreeing, so a stale note can't linger.
- **Assessed, with something unresolved:** what failed or is unsure, and why.
- **Not reviewed yet:** every sentence without current review evidence.
- **No recording of its own:** a gap for Sound cards, never a content fault.

## Review checklist

Reviewed here is recorded only when every item passes; a sentence that fails
one, or leaves one unsure, is recorded as assessed instead.

| Item                    | Question                                                                    |
| ----------------------- | --------------------------------------------------------------------------- |
| `grammar-fits-point`    | Does the sentence clearly show the grammar its label names?                |
| `natural-words`         | Do the words go together as Japanese puts them (particle + verb, set phrases)? |
| `consistent-politeness` | Is it all polite or all casual, matching its note?                          |
| `faithful-english`      | Does the English say what the Japanese says, no more and no less?          |
| `level-right`           | Is the level its hardest word's? Its grammar doesn't count.                 |
| `readings-right`        | Is every kanji read as it's meant here (家 いえ or うち)?                  |

## Source attestation

One source so far: **Tatoeba** (tatoeba.org), whose weekly exports list each
sentence's owner and each contributor's self-declared level per language
(5 is "Native level" in Tatoeba's own code).

A Tatoeba sentence attests a raume sentence only when all of these hold:

- **Owner:** it has one (orphans are excluded), and the owner declares
  Japanese at level 5. The level is self-reported and unchecked: Tatoeba's
  terms say it doesn't check contributors' skills.
- **Approved:** Tatoeba doesn't mark it unapproved. The exports don't carry
  this; the API does (`is_unapproved`), so each candidate is looked up there.
- **Tanaka Corpus:** many old sentences come from it. One counts only when a
  level-5 native owns it now. Orphans are excluded anyway, so this needs no
  separate test, but the owner's adopting it doesn't prove they rechecked it.
- **Match:** exact, ignoring only width and the closing 。！？. A comma moved
  is not exact. A one-swap match (one noun, name or number changed) would need
  evidence that the swap keeps the grammar and context; none is recorded, so
  none is attested.

The exports and anything made from them stay in gitignored
`private-notes/tatoeba/`. Tatoeba's sentences are CC BY 2.0 FR and need their
author credited when reused; raume reuses none, keeping only an id, an
owner's username and the licence.

## Adding a sentence

1. Add the row as usual. `npm run validate` fails until it passes every
   machine rule.
2. Run `node scripts/sentence-report.js --tatoeba` (with fresh exports in
   `private-notes/tatoeba/`) for its level question and any source candidate.
3. For an eligible exact candidate, look it up in Tatoeba's API, then record
   the attestation by hand.
4. Review it against the checklist and record the review, or what's
   unresolved, by hand.

## Commands

```bash
npm run validate                           # machine rules + evidence shape
node scripts/sentence-checks-test.js       # the rules catch what they claim to
node scripts/sentence-report.js            # counts, stale evidence, what needs a person
node scripts/sentence-report.js --tatoeba  # plus source candidates
```
