# Grammar levels

raume's Grammar lists every grammar point of a beginner course, N5 and N4,
in `data/grammar.js`. This page records where the levels come from and where
the sources disagree.

## No official list

The JLPT has published no grammar list since 2010. Every "N5 grammar" list is
someone's judgement, so raume never calls a level official: it follows one
textbook's order and says so in Help.

## The reference

- **Minna no Nihongo Shokyū I and II** (3A Corporation), the most widely used
  beginner course: lessons 1-25 are N5, lessons 26-50 N4. A point's `lessons`
  are where the course teaches it, and they set its `level`. The lesson
  highlights were read from the public grammar index at
  vnjpclub.com/en/minna-no-nihongo-grammar.
- **JLPT Sensei**'s N5 and N4 grammar lists, the most used free lists, as a
  comparison.

No text, explanation or example is copied from either: only which lesson
teaches a point.

## Where they disagree

| Point                         | JLPT Sensei | raume (textbook) |
| ----------------------------- | ----------- | ---------------- |
| ので (because)                | N5          | N4, lesson 39    |
| 〜んです (explaining)         | N5          | N4, lesson 26    |
| 〜すぎる (too much)           | N5          | N4, lesson 44    |
| 〜てある (has been done)      | N5          | N4, lesson 30    |
| つもり (intend to)            | N5          | N4, lesson 31    |
| 〜ほうがいい (had better)     | N5          | N4, lesson 32    |
| Casual speech                 | N5          | N5, lesson 20    |

- 〜たことがある and 〜なければなりません are N5 in both.
- Casual 〜の？ (どこで買ったの？) sits with 〜んです, as the casual question for
  〜んですか. That's my own call: the course's lesson 26 highlights cover
  〜んです, and no source I found puts 〜の？ itself in that lesson.
- "Because of" covers 〜て, noun + で and 〜なくて, as lesson 39 does. The で that
  only joins (静かで、きれい) is lesson 16's "Joining adjectives". 昨日は雨で、寒かったね can
  be read either way; filing it under "Because of" is my own call.
- 〜あとで has its own N4 point (lesson 34). The N5 point "Before, after,
  already, yet" keeps the after-a-noun use the N5 sentences and the Journal's
  "after" questions already ask; whether those belong at N4 is still open.
- Some N4 items on other lists aren't points yet, because the course's
  highlights don't teach them as lessons: みたい, らしい, ことにする / ことになる,
  ばかり, まま. They can be added when sentences are written for them.

## The Journal

Each Journal question pattern counts towards one grammar point
(`journal` on the point). Four of them belong to points that had no
sentences before: 〜に行く (going to do), 〜てから, 〜くなる / 〜になる and 〜とき.
The Journal's adjective questions use both kinds of adjective but count
towards i-adjectives. The Journal's own ids and saved answers are unchanged.

## Still to write

- Example sentences for the points showing "No Sentences Yet", most of N4.
- Each point's formation, meaning, common mistakes and look-alikes
  (the optional fields in `data/grammar.js`).
