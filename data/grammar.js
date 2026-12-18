// Data only: what each sentence's grammar is called. Published as
// RaumeStudy.data.grammarPoints -- see the load-order comment in index.html.
// A Sentences row's `grammar` is one of these ids: its name is what the
// sentence's ⓘ shows, and what the Sentences table's Filter lists, in this
// order. Grammar itself isn't taught here.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.data = window.RaumeStudy.data || {};
window.RaumeStudy.data.grammarPoints = [
  { id: "desu", name: "Saying what something is" },
  { id: "question", name: "Questions" },
  { id: "masu", name: "Polite verbs" },
  { id: "mashita", name: "Polite past" },
  { id: "i-adj", name: "i-adjectives" },
  { id: "na-adj", name: "na-adjectives" },
  { id: "adj-past", name: "Adjectives in the past" },
  { id: "adj-join", name: "Joining adjectives" },
  { id: "aru-iru", name: "There is, there are" },
  { id: "place", name: "Where and how" },
  { id: "going", name: "Going and coming" },
  { id: "time", name: "Times and dates" },
  { id: "counters", name: "Numbers and counting" },
  { id: "request", name: "Requests" },
  { id: "te-iru", name: "Doing now, or regularly" },
  { id: "te-join", name: "One after another" },
  { id: "permission", name: "Allowed or not" },
  { id: "want", name: "Wanting" },
  { id: "invite", name: "Inviting" },
  { id: "ga-like", name: "Likes and skills" },
  { id: "compare", name: "Comparing" },
  { id: "casual", name: "Casual speech" },
  { id: "ne-yo", name: "Sentence endings" },
  { id: "reason-but", name: "Because and but" },
  { id: "negatives", name: "Not any, not very" },
  { id: "sequence", name: "Before, after, already, yet" },
  { id: "to", name: "With, and, also" },
  { id: "phrases", name: "Set phrases" },
  { id: "must", name: "Must" },
  { id: "experience", name: "Have done" },
  { id: "naru", name: "Becoming" },
  { id: "toki", name: "When" },
  { id: "ndesu", name: "Explaining" },
  { id: "cause", name: "Because of" },
  { id: "te-miru", name: "Trying" }
];
