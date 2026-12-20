// The Numbers game's questions: every price, time, date, phone number, age,
// count and plain number it can ask, as the digits I type and how it's read.
// Made from a small set of rules, with every irregular reading written out
// (さんびゃく, よじ, ついたち). Read by the game (js/flashcards/crosswords.js)
// and by scripts/generate-audio.js, which records each one whole -- so the
// list is fixed: no chance, the same every time it loads.
//
// Each question: { id, kind, a: the digits, one string per blank, r: how
// it's read, in the pieces a line may break between }. `say` is what its
// recording says: the pieces together, unless the voice needs a pause.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.data = window.RaumeStudy.data || {};
(function () {
  "use strict";

  var ONES = ["", "いち", "に", "さん", "よん", "ご", "ろく", "なな", "はち", "きゅう"];
  var HUNDREDS = ["", "ひゃく", "にひゃく", "さんびゃく", "よんひゃく", "ごひゃく", "ろっぴゃく", "ななひゃく", "はっぴゃく", "きゅうひゃく"];
  var THOUSANDS = ["", "せん", "にせん", "さんぜん", "よんせん", "ごせん", "ろくせん", "ななせん", "はっせん", "きゅうせん"];
  // 1 to 99,999, a piece for each of 万, 千, 百 and the rest.
  function read(n) {
    var out = [], man = Math.floor(n / 10000), low = n % 100, ten = Math.floor(low / 10);
    if (man) out.push(ONES[man] + "まん");
    if (Math.floor(n / 1000) % 10) out.push(THOUSANDS[Math.floor(n / 1000) % 10]);
    if (Math.floor(n / 100) % 10) out.push(HUNDREDS[Math.floor(n / 100) % 10]);
    if (low) out.push((ten > 1 ? ONES[ten] : "") + (ten ? "じゅう" : "") + ONES[low % 10]);
    return out;
  }
  // The counter joins the last piece: さんぜん はっぴゃくえん.
  function withEnd(pieces, end) {
    return pieces.slice(0, -1).concat(pieces[pieces.length - 1] + end);
  }

  var HOURS = ["", "いちじ", "にじ", "さんじ", "よじ", "ごじ", "ろくじ", "しちじ", "はちじ", "くじ", "じゅうじ", "じゅういちじ", "じゅうにじ"];
  var MINUTES = { 5: "ごふん", 10: "じゅっぷん", 15: "じゅうごふん", 20: "にじゅっぷん", 25: "にじゅうごふん", 30: "はん",
    35: "さんじゅうごふん", 40: "よんじゅっぷん", 45: "よんじゅうごふん", 50: "ごじゅっぷん", 55: "ごじゅうごふん" };
  var MONTHS = ["", "いちがつ", "にがつ", "さんがつ", "しがつ", "ごがつ", "ろくがつ", "しちがつ", "はちがつ", "くがつ", "じゅうがつ", "じゅういちがつ", "じゅうにがつ"];
  var MONTH_DAYS = [0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  var DAYS = ["", "ついたち", "ふつか", "みっか", "よっか", "いつか", "むいか", "なのか", "ようか", "ここのか", "とおか",
    "じゅういちにち", "じゅうににち", "じゅうさんにち", "じゅうよっか", "じゅうごにち", "じゅうろくにち", "じゅうしちにち", "じゅうはちにち", "じゅうくにち", "はつか",
    "にじゅういちにち", "にじゅうににち", "にじゅうさんにち", "にじゅうよっか", "にじゅうごにち", "にじゅうろくにち", "にじゅうしちにち", "にじゅうはちにち", "にじゅうくにち", "さんじゅうにち", "さんじゅういちにち"];
  // Read one digit at a time, as a phone number is, 2 and 5 take two beats
  // like the rest: にい, ごお. Counting and every other number keep に and ご.
  var PHONE_DIGITS = ["ゼロ", "いち", "にい", "さん", "よん", "ごお", "ろく", "なな", "はち", "きゅう"];

  var list = [];
  function add(kind, a, r, say) {
    a = a.map(String);
    list.push({ id: "n-" + kind + "-" + a.join("-"), kind: kind, a: a, r: r, say: say || r.join("") });
  }
  var n, h, m, d;

  // Prices as a shop or a menu shows them: every ten yen to 990, every
  // hundred to 9,900, some in between, then 10,000 and up.
  function price(yen) { add("price", [yen], withEnd(read(yen), "えん")); }
  for (n = 50; n < 1000; n += 10) price(n);
  for (n = 1000; n < 10000; n += 100) price(n);
  for (n = 1080; n < 10000; n += 190) if (n % 100) price(n);
  for (n = 10000; n < 100000; n += 1500) price(n);

  // Times, every five minutes; half past is はん, as it's said.
  for (h = 1; h <= 12; h++) {
    add("time", [h, ""], [HOURS[h]]);
    for (m = 5; m < 60; m += 5) add("time", [h, m], [HOURS[h], MINUTES[m]]);
  }

  // A day of the month alone, then every date in the year.
  for (d = 1; d <= 31; d++) add("day", [d], [DAYS[d]]);
  for (m = 1; m <= 12; m++) for (d = 1; d <= MONTH_DAYS[m]; d++) add("date", [m, d], [MONTHS[m], DAYS[d]]);

  // Made-up mobile numbers. A real one never has a 0 after its 070 / 080 /
  // 090, so none of these rings anybody. The hyphen is said の.
  for (n = 0; n < 48; n++) {
    var digits = ["070", "080", "090"][n % 3] + "0" + ("00" + (137 + n * 577) % 1000).slice(-3) + ("000" + (2459 + n * 3671) % 10000).slice(-4);
    var said = [digits.slice(0, 3), digits.slice(3, 7), digits.slice(7)].map(function (part) {
      return part.split("").map(function (c) { return PHONE_DIGITS[+c]; }).join("");
    });
    add("phone", [digits], said, said.join("の、"));
  }

  // Ages: はたち for 20; いっ, はっ and じゅっ before さい.
  function age(years) {
    var one = years % 10, ten = Math.floor(years / 10), tens = (ten > 1 ? ONES[ten] : "") + (ten ? "じゅう" : "");
    add("age", [years], [years === 20 ? "はたち"
      : one ? tens + ({ 1: "いっ", 8: "はっ" }[one] || ONES[one]) + "さい"
      : tens.replace(/う$/, "っ") + "さい"]);
  }
  for (n = 1; n <= 30; n++) age(n);
  [34, 38, 40, 41, 47, 50, 56, 58, 60, 63, 69, 70, 72, 75, 80, 81, 84, 88, 90, 99].forEach(age);

  // People: ひとり, ふたり, then にん, with よ for 4.
  for (n = 1; n <= 20; n++) {
    add("people", [n], [n === 1 ? "ひとり" : n === 2 ? "ふたり"
      : read(n)[0].replace(/よん$/, "よ") + "にん"]);
  }

  // Plain numbers, the ones the Numbers table already has recorded.
  for (n = 11; n < 20; n++) add("number", [n], read(n));
  [10, 100, 1000].forEach(function (unit) {
    for (d = unit === 10 ? 2 : 1; d <= 9; d++) add("number", [d * unit], read(d * unit));
  });
  add("number", [10000], ["いちまん"]);

  window.RaumeStudy.data.numberQuestions = list;
})();
