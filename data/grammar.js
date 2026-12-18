// Data only: the grammar curriculum, N5 and N4. Published as
// RaumeStudy.data.grammar (with .grammarPoints, the points alone) -- see the
// load-order comment in index.html. The screens that show it are
// js/vocab/grammar.js; nothing here knows how it is drawn.
//
// Levels follow one textbook's order, never an official list (the JLPT has
// published none since 2010): Minna no Nihongo Shokyū I, lessons 1-25, is N5,
// and Shokyū II, lessons 26-50, is N4. `lessons` names the lessons that teach
// a point, so the level can be checked against them; a point a class meets
// outside the book's grammar notes (set phrases, ね / よ) has none. Where other
// lists file a point differently is in docs/grammar.md.
//
// A point:
//   id        permanent: a Sentences row's `grammar`, the #grammar/<id> address
//   name      its English name: every title, list row and the Sentences
//             table's Filter show only this
//   pattern   the Japanese pattern, when it has one: shown on the point's
//             screen and searched; {は} a particle, 漢字(よみ) a kanji with
//             its reading
//   level     5 or 4
//   group     one of `groups` below
//   lessons   the textbook lessons that teach it
//   journal   the Journal question patterns (js/journal.js BANK keys) that
//             practise it; each key belongs to exactly one point
// Written later, one point at a time, and only once checked -- a card shows
// on the point's screen only when its field is here:
//   formation [{ form: "verb stem + たい", jp: "食(た)べたい" }]
//   meaning   [{ term: "たい", note: "I want to do it" }]
//   mistakes  [{ wrong: "車(くるま){を}ほしい", right: "車(くるま){が}ほしい", note: "ほしい takes が" }]
//   confused  [{ id: "invite", note: "asks someone to join" }]
//   related   ["ga-like"]
// Example sentences are never copied here: they are the Sentences rows
// whose `grammar` is the point's id.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.data = window.RaumeStudy.data || {};
window.RaumeStudy.data.grammar = {
  groups: [
    { id: "basics", name: "Sentences and questions" },
    { id: "particles", name: "Particles" },
    { id: "describing", name: "Describing" },
    { id: "verbs", name: "Verbs" },
    { id: "joining", name: "Joining sentences" },
    { id: "speaking", name: "Speaking" },
    { id: "numbers", name: "Numbers and time" }
  ],
  points: [
    // The 28 points the Sentences table has used from the start, in the
    // order its Filter lists them.
    { id: "desu", name: "Saying what something is", pattern: "X{は}Yです", level: 5, group: "basics", lessons: [1] },
    { id: "question", name: "Questions", level: 5, group: "basics", lessons: [1] },
    { id: "masu", name: "Polite verbs", pattern: "〜ます, 〜ません", level: 5, group: "verbs", lessons: [4], journal: ["habit", "plan"] },
    { id: "mashita", name: "Polite past", pattern: "〜ました", level: 5, group: "verbs", lessons: [4], journal: ["past", "open"] },
    { id: "i-adj", name: "i-adjectives", pattern: "〜い", level: 5, group: "describing", lessons: [8], journal: ["adj"] },
    { id: "na-adj", name: "na-adjectives", pattern: "〜な", level: 5, group: "describing", lessons: [8] },
    { id: "adj-past", name: "Adjectives in the past", level: 5, group: "describing", lessons: [12], journal: ["adjPast"] },
    { id: "adj-join", name: "Joining adjectives", pattern: "〜くて, 〜で", level: 5, group: "describing", lessons: [16] },
    { id: "aru-iru", name: "There is, there are", pattern: "あります, います", level: 5, group: "basics", lessons: [10], journal: ["exist"] },
    { id: "place", name: "Where and how", pattern: "{に}, {で}", level: 5, group: "particles", lessons: [6, 10] },
    { id: "going", name: "Going and coming", level: 5, group: "verbs", lessons: [5] },
    { id: "time", name: "Times and dates", level: 5, group: "numbers", lessons: [4] },
    { id: "counters", name: "Numbers and counting", level: 5, group: "numbers", lessons: [11], journal: ["count"] },
    { id: "request", name: "Requests", pattern: "〜てください", level: 5, group: "verbs", lessons: [14, 17] },
    { id: "te-iru", name: "Doing now, or regularly", pattern: "〜ています", level: 5, group: "verbs", lessons: [14, 15], journal: ["now"] },
    { id: "te-join", name: "One after another", pattern: "〜て", level: 5, group: "joining", lessons: [16], journal: ["te"] },
    { id: "permission", name: "Allowed or not", pattern: "〜てもいい", level: 5, group: "verbs", lessons: [15] },
    { id: "want", name: "Wanting", pattern: "〜たい, ほしい", level: 5, group: "verbs", lessons: [13], journal: ["want", "hoshii"] },
    { id: "invite", name: "Inviting", pattern: "〜ましょう, 〜ませんか", level: 5, group: "verbs", lessons: [6] },
    { id: "ga-like", name: "Likes and skills", pattern: "{が}", level: 5, group: "describing", lessons: [9], journal: ["like"] },
    { id: "compare", name: "Comparing", level: 5, group: "describing", lessons: [12], journal: ["compare"] },
    { id: "casual", name: "Casual speech", level: 5, group: "speaking", lessons: [20] },
    { id: "ne-yo", name: "Sentence endings", pattern: "{ね}, {よ}", level: 5, group: "speaking" },
    { id: "reason-but", name: "Because and but", level: 5, group: "joining", lessons: [9], journal: ["because"] },
    { id: "negatives", name: "Not any, not very", level: 5, group: "describing", lessons: [8] },
    { id: "sequence", name: "Before, after, already, yet", level: 5, group: "joining", lessons: [7, 18], journal: ["mae", "ato", "already"] },
    { id: "to", name: "With, and, also", pattern: "{と}, {も}", level: 5, group: "particles", lessons: [5] },
    { id: "phrases", name: "Set phrases", level: 5, group: "speaking" },

    // The rest of N5, Shokyū I.
    { id: "kosoado", name: "This and that", pattern: "これ, この, ここ", level: 5, group: "basics", lessons: [2, 3] },
    { id: "no", name: "Joining nouns", pattern: "{の}", level: 5, group: "particles", lessons: [2] },
    { id: "kara-made", name: "From and until", pattern: "{から}, {まで}", level: 5, group: "particles", lessons: [4] },
    { id: "wo", name: "What I act on", pattern: "{を}", level: 5, group: "particles", lessons: [6] },
    { id: "give-get", name: "Giving and getting", pattern: "あげる, くれる, もらう", level: 5, group: "verbs", lessons: [7, 24] },
    { id: "ya", name: "Listing some", pattern: "{や}", level: 5, group: "particles", lessons: [10] },
    { id: "position", name: "Where it is", pattern: "上(うえ), 下(した), 中(なか)", level: 5, group: "particles", lessons: [10] },
    { id: "purpose", name: "Going to do", pattern: "〜{に}行(い)く", level: 5, group: "verbs", lessons: [13], journal: ["toDo"] },
    { id: "offer", name: "Offering", pattern: "〜ましょうか", level: 5, group: "verbs", lessons: [14] },
    { id: "te-kara", name: "After doing", pattern: "〜てから", level: 5, group: "joining", lessons: [16], journal: ["tekara"] },
    { id: "must", name: "Must", pattern: "〜なければなりません", level: 5, group: "verbs", lessons: [17] },
    { id: "need-not", name: "Needn't", pattern: "〜なくてもいい", level: 5, group: "verbs", lessons: [17] },
    { id: "can-do", name: "Able to", pattern: "〜ことができる", level: 5, group: "verbs", lessons: [18] },
    { id: "hobby", name: "Hobbies", pattern: "趣味(しゅみ){は}〜ことです", level: 5, group: "basics", lessons: [18] },
    { id: "experience", name: "Have done", pattern: "〜たことがある", level: 5, group: "verbs", lessons: [19] },
    { id: "tari", name: "Things like", pattern: "〜たり〜たりする", level: 5, group: "verbs", lessons: [19] },
    { id: "naru", name: "Becoming", pattern: "〜くなる, 〜になる", level: 5, group: "describing", lessons: [19], journal: ["become"] },
    { id: "omou", name: "I think", pattern: "〜{と}思(おも)う", level: 5, group: "speaking", lessons: [21] },
    { id: "iu", name: "Saying", pattern: "〜{と}言(い)う", level: 5, group: "speaking", lessons: [21] },
    { id: "deshou", name: "Checking", pattern: "〜でしょう？", level: 5, group: "speaking", lessons: [21] },
    { id: "noun-mod", name: "A verb before a noun", level: 5, group: "describing", lessons: [22] },
    { id: "toki", name: "When", pattern: "〜とき", level: 5, group: "joining", lessons: [23], journal: ["toki"] },
    { id: "to-if", name: "Whenever", pattern: "〜{と}", level: 5, group: "joining", lessons: [23] },
    { id: "te-give", name: "Doing for someone", pattern: "〜てあげる, 〜てくれる, 〜てもらう", level: 5, group: "verbs", lessons: [24] },
    { id: "tara", name: "If, when", pattern: "〜たら", level: 5, group: "joining", lessons: [25] },
    { id: "temo", name: "Even if", pattern: "〜ても", level: 5, group: "joining", lessons: [25] },

    // N4, Shokyū II.
    // Lesson 26 is 〜んです's; its casual question 〜の？ is filed here by my own
    // call, not a source's (docs/grammar.md).
    { id: "ndesu", name: "Explaining", pattern: "〜んです, 〜{の}？", level: 4, group: "speaking", lessons: [26],
      meaning: [
        { term: "〜んです", note: "gives or asks for the reason or the details behind something" },
        { term: "〜{の}？", note: "the casual question, for 〜んですか: asks a friend for the reason or the details" }
      ] },
    { id: "itadakemasenka", name: "Asking a favour", pattern: "〜ていただけませんか", level: 4, group: "speaking", lessons: [26] },
    { id: "tara-ii", name: "Asking what to do", pattern: "〜たらいいですか", level: 4, group: "speaking", lessons: [26] },
    { id: "potential", name: "Potential form (can)", level: 4, group: "verbs", lessons: [27] },
    { id: "mieru", name: "Seen and heard", pattern: "見(み)える, 聞(き)こえる", level: 4, group: "verbs", lessons: [27] },
    { id: "shika", name: "Only", pattern: "{しか}〜ない", level: 4, group: "particles", lessons: [27] },
    { id: "nagara", name: "While", pattern: "〜ながら", level: 4, group: "joining", lessons: [28] },
    { id: "shi", name: "And besides", pattern: "〜し", level: 4, group: "joining", lessons: [28] },
    { id: "te-iru-state", name: "How things are", pattern: "〜ている", level: 4, group: "verbs", lessons: [29] },
    { id: "te-shimau", name: "All done, or sadly", pattern: "〜てしまう", level: 4, group: "verbs", lessons: [29] },
    { id: "te-aru", name: "Done and ready", pattern: "〜てある", level: 4, group: "verbs", lessons: [30] },
    { id: "te-oku", name: "In advance", pattern: "〜ておく", level: 4, group: "verbs", lessons: [30] },
    { id: "volitional", name: "Volitional form (let's, I'll)", level: 4, group: "verbs", lessons: [31] },
    { id: "tsumori", name: "Intending", pattern: "〜つもり", level: 4, group: "verbs", lessons: [31] },
    { id: "yotei", name: "Planned", pattern: "〜予定(よてい)", level: 4, group: "verbs", lessons: [31] },
    { id: "hou-ga-ii", name: "Advice", pattern: "〜ほうがいい", level: 4, group: "speaking", lessons: [32] },
    { id: "kamo", name: "Maybe", pattern: "〜でしょう, 〜かもしれない", level: 4, group: "speaking", lessons: [32] },
    { id: "command", name: "Command and don't forms", level: 4, group: "verbs", lessons: [33] },
    { id: "to-iu-imi", name: "What it means", pattern: "〜という意味(いみ)", level: 4, group: "speaking", lessons: [33] },
    { id: "toori", name: "As", pattern: "〜とおりに", level: 4, group: "joining", lessons: [34] },
    { id: "ato-de", name: "After", pattern: "〜あとで", level: 4, group: "joining", lessons: [34] },
    { id: "naide", name: "Without doing", pattern: "〜ないで", level: 4, group: "joining", lessons: [34] },
    { id: "ba", name: "If", pattern: "〜ば", level: 4, group: "joining", lessons: [35] },
    { id: "nara", name: "If it's", pattern: "〜なら", level: 4, group: "joining", lessons: [35] },
    { id: "you-ni", name: "So that", pattern: "〜ように", level: 4, group: "joining", lessons: [36] },
    { id: "you-ni-naru", name: "Coming to", pattern: "〜ようになる, 〜ようにする", level: 4, group: "verbs", lessons: [36] },
    { id: "passive", name: "Passive", level: 4, group: "verbs", lessons: [37] },
    { id: "no-nominal", name: "Doing as a noun", pattern: "〜の{は}, 〜の{が}, 〜の{を}", level: 4, group: "basics", lessons: [38] },
    { id: "cause", name: "Because of", pattern: "〜て, 〜なくて, noun + {で}", level: 4, group: "joining", lessons: [39],
      meaning: [
        { term: "〜て, 〜なくて", note: "what happened, or didn’t, then the feeling or state it led to; never a request or a plan" },
        { term: "noun + {で}", note: "because of something that happened: rain, an illness, an accident" }
      ],
      confused: [{ id: "adj-join", note: "its で only adds a second description; here the first part causes the second" }] },
    { id: "node", name: "Because", pattern: "〜ので", level: 4, group: "joining", lessons: [39] },
    { id: "ka-douka", name: "Whether", pattern: "〜か, 〜かどうか", level: 4, group: "basics", lessons: [40] },
    { id: "te-miru", name: "Trying", pattern: "〜てみる", level: 4, group: "verbs", lessons: [40] },
    { id: "polite-give", name: "Giving politely", pattern: "いただく, くださる, やる", level: 4, group: "verbs", lessons: [41] },
    { id: "tame-ni", name: "In order to", pattern: "〜ために", level: 4, group: "joining", lessons: [42] },
    { id: "noni-use", name: "Used for", pattern: "〜のに", level: 4, group: "joining", lessons: [42] },
    { id: "sou-look", name: "Looks like", pattern: "〜そうです", level: 4, group: "describing", lessons: [43] },
    { id: "te-kuru", name: "Go and come back", pattern: "〜てくる", level: 4, group: "verbs", lessons: [43] },
    { id: "sugiru", name: "Too much", pattern: "〜すぎる", level: 4, group: "describing", lessons: [44] },
    { id: "yasui", name: "Easy or hard to", pattern: "〜やすい, 〜にくい", level: 4, group: "describing", lessons: [44] },
    { id: "ku-suru", name: "Making it", pattern: "〜くする, 〜にする", level: 4, group: "describing", lessons: [44] },
    { id: "baai", name: "In case", pattern: "〜場合(ばあい){は}", level: 4, group: "joining", lessons: [45] },
    { id: "noni", name: "Even though", pattern: "〜のに", level: 4, group: "joining", lessons: [45] },
    { id: "tokoro", name: "About to, just now", pattern: "〜ところ", level: 4, group: "verbs", lessons: [46] },
    { id: "ta-bakari", name: "Just did", pattern: "〜たばかり", level: 4, group: "verbs", lessons: [46] },
    { id: "hazu", name: "Should be", pattern: "〜はず", level: 4, group: "speaking", lessons: [46] },
    { id: "sou-hear", name: "I hear", pattern: "〜そうです", level: 4, group: "speaking", lessons: [47] },
    { id: "you-da", name: "It seems", pattern: "〜ようです", level: 4, group: "speaking", lessons: [47] },
    { id: "causative", name: "Causative (making, letting)", level: 4, group: "verbs", lessons: [48] },
    { id: "sonkei", name: "Respectful speech", pattern: "お〜になる", level: 4, group: "speaking", lessons: [49] },
    { id: "kenjou", name: "Humble speech", pattern: "お〜する", level: 4, group: "speaking", lessons: [50] }
  ]
};
window.RaumeStudy.data.grammarPoints = window.RaumeStudy.data.grammar.points;
