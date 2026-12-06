// The Journal (RaumeStudy.journal) -- my diary in Japanese, a day at a
// time. It lives inside Notes (#notes/journal, one past day at
// #notes/journal-YYYY-MM-DD); js/notes.js hands the page over when the
// route asks for it.
//
// I write it myself. Today's page asks a few questions in Japanese, the
// way a teacher sets a diary -- 何時(なんじ)に起(お)きましたか。 -- each over
// the sentences I wrote for it and a field to write in, the question
// already showing the form the answer takes (～ました). The questions come
// from a bank of a few hundred, each practising one N5 pattern; a day deals
// five, I choose how many of them to show (1-5), and one doesn't come back
// for weeks. Tapping a sentence explains it: its words, particles, verb and
// adjective forms, and the two slips a beginner makes most (さむいでした,
// 今日に).
//
// Words raume knows get their readings; 漢字(かんじ) sets one by hand; a
// kanji nobody gave a reading to stays without one rather than a guess.
// Saved as written: each sentence keeps its final Japanese (raume's segment
// format), its English and the word notes it was explained with. Nothing is
// read again from the tables later, so an old entry reads exactly as it did
// even after a table row changes. A word's vocab id is only a link (Words
// in this entry, Add to Practice).
//
// Storage: this device first (localStorage, one record per day, per
// account or the guest), so writing works offline. Signed in, each changed
// day is upserted to Supabase `journal_entries` (supabase/schema.sql) a
// moment after the last edit, and days changed elsewhere come down when the
// page opens or the connection returns. The server's clock stamps each save
// (a trigger); the newer version of a day wins, and a day edited offline
// keeps its changes until they're up.
window.RaumeStudy = window.RaumeStudy || {};
window.RaumeStudy.journal = (function () {
  "use strict";
  var R = window.RaumeStudy;
  var shared = R.shared;
  var esc = shared.escapeHtml;
  var fc = R.flashcards || {};
  var dataOps = fc.dataOps;
  var vidx = fc.vocabIndex;

  // ---------------------------------------------------------------------
  // Segments: raume's { kanji, reading } / { text } / { p } pieces
  // ---------------------------------------------------------------------
  function row(id) { return vidx && vidx.getRawVocabRow ? vidx.getRawVocabRow(id) : null; }
  function segsOf(r) { return r ? (r.type === "verb-pair" ? r.forms[0].jp : r.jp) || [] : []; }
  function copy(x) { return JSON.parse(JSON.stringify(x)); }
  function plainOf(segs) { return (segs || []).map(function (s) { return s.kanji || s.text || s.p || ""; }).join(""); }
  function readingOf(segs) { return (segs || []).map(function (s) { return s.kanji ? (s.reading || s.kanji) : (s.text || s.p || ""); }).join(""); }
  function T(text) { return { text: text }; }
  function P(p) { return { p: p }; }
  // Neighbouring plain text joins up, so a sentence stays a few pieces.
  function tidy(segs) {
    var out = [];
    segs.forEach(function (s) {
      if (s.text === "") return;
      var last = out[out.length - 1];
      if (s.text != null && last && last.text != null && !last.kanji && !last.p) last.text += s.text;
      else out.push(copy(s));
    });
    return out;
  }
  function jpHtml(segs) {
    return (segs || []).map(function (s) {
      if (s.p) return '<span class="particle">' + esc(s.p) + "</span>";
      if (s.kanji) {
        return s.reading ? "<ruby>" + esc(s.kanji) + "<rt>" + esc(s.reading) + "</rt></ruby>"
          : '<span class="jr-noread">' + esc(s.kanji) + "</span>";
      }
      return esc(s.text || "");
    }).join("");
  }
  var PARTICLE_ROMAJI = { "は": "wa", "へ": "e", "を": "o" };
  function romajiOf(segs) {
    var kr = R.kanaRomaji;
    if (!kr) return "";
    var parts = [], run = "";
    function flush() { if (run) parts.push(kr.toRomaji(run)); run = ""; }
    (segs || []).forEach(function (s) {
      if (s.p) { flush(); parts.push(PARTICLE_ROMAJI[s.p] || kr.toRomaji(s.p)); }
      else if (s.kanji) run += s.reading || "…";
      else run += s.text || "";
    });
    flush();
    var out = parts.join(" ").replace(/([a-z])(deshita|desu)\b/g, "$1 $2").replace(/([a-z])(janakatta)/g, "$1 $2").replace(/。/g, ". ").replace(/、/g, ", ").replace(/[？?]/g, "? ").replace(/[！!]/g, "! ")
      .replace(/\s+([.,?!])/g, "$1").replace(/\s+/g, " ").trim();
    return out.charAt(0).toUpperCase() + out.slice(1);
  }
  function meaningOf(r) { return String(r && r.english || "").split(",")[0].trim(); }

  // ---------------------------------------------------------------------
  // Conjugation
  // ---------------------------------------------------------------------
  var CLASS_NAME = { godan: "u-verb", ichidan: "ru-verb", irregular: "irregular verb" };
  // An い-adjective's past drops い for かった (いい is irregular: よかった);
  // a な-adjective or a noun takes でした. Polite either way (です).
  function statePast(id, neg) {
    var r = row(id);
    if (!r) return null;
    var segs = copy(segsOf(r)), last = segs[segs.length - 1];
    if (r.adj === "i") {
      if (!last || last.kanji || !/い$/.test(last.text || "")) return null;
      var irregular = /いい$/.test(last.text);
      last.text = irregular ? last.text.slice(0, -2) + "よ" : last.text.slice(0, -1);
      segs.push(T(neg ? "くなかったです" : "かったです"));
      return {
        jp: tidy(segs),
        note: (irregular ? "いい is irregular: よ" + (neg ? "くなかった" : "かった") : "い-adjective past" + (neg ? " negative" : "") + ": drop い, add " + (neg ? "くなかった" : "かった")) + " (です keeps it polite)"
      };
    }
    segs.push(T(neg ? "じゃなかったです" : "でした"));
    return {
      jp: tidy(segs),
      note: (r.adj === "na" ? "な-adjective" : "noun") + (neg ? " + じゃなかったです: wasn't" : " + でした: the past of です")
    };
  }

  // ---------------------------------------------------------------------
  // The day's questions
  // ---------------------------------------------------------------------
  // Written as a native writes them, with every reading in brackets,
  // 漢字(かんじ) -- JLPT N5 grammar and words only.
  // The questions, by the N5 pattern each one practises (its key) and a
  // topic: "topic|question|English". The question shows the form its
  // answer takes (～ましたか → ～ました). A question's id is its pattern and
  // place (past12), and an answer saved under it keeps the question's text,
  // so add only at the end of a list; never reorder or delete.
  var BANK = {
    past: [
      "am|何時(なんじ)に起(お)きましたか。|What time did you get up?",
      "am|今朝(けさ)、何(なに)を食(た)べましたか。|What did you eat this morning?",
      "am|今朝(けさ)、何(なに)を飲(の)みましたか。|What did you drink this morning?",
      "am|何時(なんじ)に家(いえ)を出(で)ましたか。|What time did you leave home?",
      "am|昨日(きのう)の夜(よる)はよく寝(ね)ましたか。|Did you sleep well last night?",
      "am|今朝(けさ)、シャワーを浴(あ)びましたか。|Did you shower this morning?",
      "am|今朝(けさ)、新聞(しんぶん)を読(よ)みましたか。|Did you read the newspaper this morning?",
      "am|今朝(けさ)、何(なに)を着(き)ましたか。|What did you put on this morning?",
      "am|今朝(けさ)、誰(だれ)と話(はな)しましたか。|Who did you talk to this morning?",
      "food|昼(ひる)ご飯(はん)に何(なに)を食(た)べましたか。|What did you have for lunch?",
      "food|晩(ばん)ご飯(はん)に何(なに)を食(た)べましたか。|What did you have for dinner?",
      "food|どこで昼(ひる)ご飯(はん)を食(た)べましたか。|Where did you have lunch?",
      "food|誰(だれ)と晩(ばん)ご飯(はん)を食(た)べましたか。|Who did you have dinner with?",
      "food|今日(きょう)、料理(りょうり)をしましたか。|Did you cook today?",
      "food|今日(きょう)、何(なに)を作(つく)りましたか。|What did you make today?",
      "food|今日(きょう)、果物(くだもの)を食(た)べましたか。|Did you eat any fruit today?",
      "food|今日(きょう)、野菜(やさい)を食(た)べましたか。|Did you eat any vegetables today?",
      "food|今日(きょう)、お茶(ちゃ)を飲(の)みましたか。|Did you drink tea today?",
      "food|今日(きょう)、お菓子(かし)を食(た)べましたか。|Did you eat any sweets today?",
      "out|今日(きょう)、どこへ行(い)きましたか。|Where did you go today?",
      "out|今日(きょう)、電車(でんしゃ)に乗(の)りましたか。|Did you take a train today?",
      "out|今日(きょう)、バスに乗(の)りましたか。|Did you take a bus today?",
      "out|今日(きょう)、何(なに)を買(か)いましたか。|What did you buy today?",
      "out|今日(きょう)、誰(だれ)に会(あ)いましたか。|Who did you meet today?",
      "out|今日(きょう)、どこを歩(ある)きましたか。|Where did you walk today?",
      "out|何時(なんじ)に家(いえ)へ帰(かえ)りましたか。|What time did you get home?",
      "out|今日(きょう)、外(そと)へ出(で)ましたか。|Did you go outside today?",
      "work|今日(きょう)、仕事(しごと)をしましたか。|Did you work today?",
      "work|今日(きょう)、日本語(にほんご)を勉強(べんきょう)しましたか。|Did you study Japanese today?",
      "work|今日(きょう)、何(なに)を勉強(べんきょう)しましたか。|What did you study today?",
      "work|今日(きょう)、メールを書(か)きましたか。|Did you write any emails today?",
      "work|今日(きょう)、誰(だれ)に電話(でんわ)をかけましたか。|Who did you phone today?",
      "work|今日(きょう)、漢字(かんじ)を書(か)きましたか。|Did you write any kanji today?",
      "work|今日(きょう)、日本語(にほんご)で何(なに)を読(よ)みましたか。|What did you read in Japanese today?",
      "home|今日(きょう)、部屋(へや)を掃除(そうじ)しましたか。|Did you clean your room today?",
      "home|今日(きょう)、洗濯(せんたく)をしましたか。|Did you do the laundry today?",
      "home|今日(きょう)、お風呂(ふろ)に入(はい)りましたか。|Did you have a bath today?",
      "home|今日(きょう)、テレビを見(み)ましたか。何(なに)を見(み)ましたか。|Did you watch TV today? What did you watch?",
      "home|今日(きょう)、本(ほん)を読(よ)みましたか。|Did you read a book today?",
      "home|今日(きょう)、音楽(おんがく)を聞(き)きましたか。|Did you listen to music today?",
      "home|今日(きょう)、お皿(さら)を洗(あら)いましたか。|Did you wash the dishes today?",
      "people|今日(きょう)、誰(だれ)にメッセージを送(おく)りましたか。|Who did you send a message to today?",
      "people|今日(きょう)、家族(かぞく)と話(はな)しましたか。|Did you talk with your family today?",
      "people|今日(きょう)、友達(ともだち)に会(あ)いましたか。|Did you see a friend today?",
      "people|今日(きょう)、誰(だれ)かに何(なに)かをもらいましたか。|Did anyone give you something today?",
      "people|今日(きょう)、誰(だれ)かに何(なに)かをあげましたか。|Did you give anyone something today?",
      "people|今日(きょう)、誰(だれ)に「ありがとう」と言(い)いましたか。|Who did you say “thank you” to today?",
      "free|今日(きょう)、散歩(さんぽ)をしましたか。|Did you go for a walk today?",
      "free|今日(きょう)、運動(うんどう)をしましたか。|Did you exercise today?",
      "free|今日(きょう)、写真(しゃしん)を撮(と)りましたか。何(なに)を撮(と)りましたか。|Did you take any photos today? Of what?",
      "free|今日(きょう)、歌(うた)を歌(うた)いましたか。|Did you sing today?",
      "free|週末(しゅうまつ)は何(なに)をしましたか。|What did you do at the weekend?",
      "free|先週(せんしゅう)の日曜日(にちようび)に何(なに)をしましたか。|What did you do last Sunday?",
      "free|昨日(きのう)の夜(よる)、何(なに)をしましたか。|What did you do last night?",
      "free|先週(せんしゅう)、映画(えいが)を見(み)ましたか。|Did you see a film last week?",
      "weather|今日(きょう)、雨(あめ)が降(ふ)りましたか。|Did it rain today?",
      "body|今日(きょう)、薬(くすり)を飲(の)みましたか。|Did you take any medicine today?",
      "body|今日(きょう)、水(みず)をたくさん飲(の)みましたか。|Did you drink plenty of water today?",
      "time|昨日(きのう)は何時(なんじ)に寝(ね)ましたか。|What time did you go to bed last night?",
      "time|今日(きょう)、何時(なんじ)に昼(ひる)ご飯(はん)を食(た)べましたか。|What time did you have lunch today?"
    ],
    habit: [
      "am|毎朝(まいあさ)、何時(なんじ)に起(お)きますか。|What time do you get up every morning?",
      "am|朝(あさ)ご飯(はん)はいつも何(なに)を食(た)べますか。|What do you usually have for breakfast?",
      "am|毎朝(まいあさ)、コーヒーを飲(の)みますか。|Do you drink coffee every morning?",
      "am|朝(あさ)、新聞(しんぶん)を読(よ)みますか。|Do you read the newspaper in the morning?",
      "am|毎朝(まいあさ)、何時(なんじ)に家(いえ)を出(で)ますか。|What time do you leave home each morning?",
      "food|昼(ひる)ご飯(はん)はいつもどこで食(た)べますか。|Where do you usually have lunch?",
      "food|よく料理(りょうり)をしますか。|Do you cook often?",
      "food|晩(ばん)ご飯(はん)はいつも何時(なんじ)ごろ食(た)べますか。|About what time do you usually have dinner?",
      "food|よく外(そと)で食(た)べますか。|Do you often eat out?",
      "food|毎日(まいにち)、果物(くだもの)を食(た)べますか。|Do you eat fruit every day?",
      "food|お酒(さけ)を飲(の)みますか。|Do you drink alcohol?",
      "out|いつも電車(でんしゃ)に乗(の)りますか。|Do you usually take the train?",
      "out|どこでよく買(か)い物(もの)をしますか。|Where do you often go shopping?",
      "out|週末(しゅうまつ)はよくどこへ行(い)きますか。|Where do you often go at weekends?",
      "out|よく公園(こうえん)へ行(い)きますか。|Do you often go to the park?",
      "out|よく喫茶店(きっさてん)へ行(い)きますか。|Do you often go to cafés?",
      "out|よく図書館(としょかん)へ行(い)きますか。|Do you often go to the library?",
      "work|毎日(まいにち)、日本語(にほんご)を勉強(べんきょう)しますか。|Do you study Japanese every day?",
      "work|いつもどこで勉強(べんきょう)しますか。|Where do you usually study?",
      "home|毎晩(まいばん)、何時(なんじ)に寝(ね)ますか。|What time do you go to bed every night?",
      "home|毎晩(まいばん)、お風呂(ふろ)に入(はい)りますか。|Do you take a bath every night?",
      "home|よくテレビを見(み)ますか。|Do you often watch TV?",
      "home|夜(よる)はいつも何(なに)をしますか。|What do you usually do in the evening?",
      "home|いつ洗濯(せんたく)をしますか。|When do you do the laundry?",
      "people|よく家族(かぞく)に電話(でんわ)をかけますか。|Do you often phone your family?",
      "people|週末(しゅうまつ)はよく誰(だれ)と会(あ)いますか。|Who do you often see at weekends?",
      "people|よく友達(ともだち)と出(で)かけますか。|Do you often go out with friends?",
      "people|家族(かぞく)の中(なか)で、誰(だれ)と一番(いちばん)よく話(はな)しますか。|Who in your family do you talk to most?",
      "free|休(やす)みの日(ひ)は何(なに)をしますか。|What do you do on your days off?",
      "free|よく音楽(おんがく)を聞(き)きますか。どんな音楽(おんがく)ですか。|Do you often listen to music? What kind?",
      "free|よく本(ほん)を読(よ)みますか。|Do you read often?",
      "free|よく写真(しゃしん)を撮(と)りますか。|Do you often take photos?",
      "free|よく散歩(さんぽ)をしますか。|Do you often go for walks?",
      "free|スポーツをしますか。何(なに)をしますか。|Do you play any sport? Which?",
      "weather|雨(あめ)の日(ひ)は何(なに)をしますか。|What do you do on rainy days?",
      "weather|寒(さむ)い日(ひ)は何(なに)を飲(の)みますか。|What do you drink on cold days?"
    ],
    adjPast: [
      "am|今朝(けさ)は眠(ねむ)かったですか。|Were you sleepy this morning?",
      "am|朝(あさ)ご飯(はん)はおいしかったですか。|Was breakfast good?",
      "weather|今日(きょう)は寒(さむ)かったですか。|Was it cold today?",
      "weather|今日(きょう)は暑(あつ)かったですか。|Was it hot today?",
      "weather|今日(きょう)はいい天気(てんき)でしたか。|Was the weather nice today?",
      "weather|今日(きょう)は風(かぜ)が強(つよ)かったですか。|Was it windy today?",
      "weather|昨日(きのう)はどんな天気(てんき)でしたか。|What was the weather like yesterday?",
      "weather|今日(きょう)はどんな天気(てんき)でしたか。|What was the weather like today?",
      "work|今日(きょう)は忙(いそが)しかったですか。|Were you busy today?",
      "work|今日(きょう)の仕事(しごと)は大変(たいへん)でしたか。|Was work hard today?",
      "work|今日(きょう)の日本語(にほんご)の勉強(べんきょう)は難(むずか)しかったですか。|Was studying Japanese hard today?",
      "work|今日(きょう)は暇(ひま)でしたか。|Did you have free time today?",
      "food|昼(ひる)ご飯(はん)はおいしかったですか。|Was lunch good?",
      "food|晩(ばん)ご飯(はん)は高(たか)かったですか。|Was dinner expensive?",
      "food|今日(きょう)食(た)べた物(もの)で、何(なに)が一番(いちばん)おいしかったですか。|Of what you ate today, what was best?",
      "out|今日(きょう)行(い)った店(みせ)はどうでしたか。|How was the shop you went to today?",
      "out|今日(きょう)の電車(でんしゃ)はどうでしたか。|How was the train today?",
      "out|今日(きょう)買(か)った物(もの)は安(やす)かったですか。|Was what you bought today cheap?",
      "free|週末(しゅうまつ)は楽(たの)しかったですか。|Was the weekend fun?",
      "free|今日(きょう)は何(なに)が楽(たの)しかったですか。|What was fun today?",
      "free|この前(まえ)見(み)た映画(えいが)は面白(おもしろ)かったですか。|Was the last film you saw good?",
      "people|今日(きょう)会(あ)った人(ひと)は元気(げんき)でしたか。|Was the person you met today well?",
      "home|今日(きょう)は静(しず)かな日(ひ)でしたか。|Was today a quiet day?",
      "home|今日(きょう)はどんな日(ひ)でしたか。|What kind of day was it?",
      "home|今日(きょう)は何(なに)が大変(たいへん)でしたか。|What was hard today?",
      "body|今日(きょう)は元気(げんき)でしたか。|Were you well today?",
      "body|今日(きょう)、どこか痛(いた)かったですか。|Did anything hurt today?",
      "time|去年(きょねん)の冬(ふゆ)は寒(さむ)かったですか。|Was last winter cold?",
      "time|去年(きょねん)の夏(なつ)はどうでしたか。|How was last summer?"
    ],
    adj: [
      "home|部屋(へや)は広(ひろ)いですか、狭(せま)いですか。|Is your room big or small?",
      "home|家(いえ)の近(ちか)くはどんな所(ところ)ですか。|What is it like near your home?",
      "home|家(いえ)から駅(えき)まで遠(とお)いですか。|Is it far from your home to the station?",
      "out|住(す)んでいる町(まち)はどんな町(まち)ですか。|What is the town you live in like?",
      "out|町(まち)で一番(いちばん)高(たか)い建物(たてもの)は何(なん)ですか。|What is the tallest building in your town?",
      "work|日本語(にほんご)は難(むずか)しいですか。|Is Japanese difficult?",
      "work|仕事(しごと)は面白(おもしろ)いですか。|Is your work interesting?",
      "work|会社(かいしゃ)や学校(がっこう)は家(いえ)から近(ちか)いですか。|Is your work or school near your home?",
      "people|家族(かぞく)はみんな元気(げんき)ですか。|Is everyone in your family well?",
      "people|友達(ともだち)はどんな人(ひと)ですか。|What is your friend like?",
      "people|日本語(にほんご)の先生(せんせい)はどんな人(ひと)ですか。|What is your Japanese teacher like?",
      "weather|今(いま)、外(そと)は寒(さむ)いですか。|Is it cold outside now?",
      "weather|今(いま)、どんな天気(てんき)ですか。|What's the weather like now?",
      "weather|この町(まち)の冬(ふゆ)は寒(さむ)いですか。|Are winters cold in this town?",
      "time|今(いま)、何時(なんじ)ですか。|What time is it now?",
      "time|今日(きょう)は何月(なんがつ)何日(なんにち)ですか。|What's the date today?",
      "time|今日(きょう)は何曜日(なんようび)ですか。|What day of the week is it today?",
      "body|今(いま)、眠(ねむ)いですか。|Are you sleepy now?",
      "free|今(いま)、何(なに)が一番(いちばん)楽(たの)しいですか。|What's the most fun thing for you right now?"
    ],
    like: [
      "food|どんな食(た)べ物(もの)が好(す)きですか。|What kind of food do you like?",
      "food|好(す)きな飲(の)み物(もの)は何(なん)ですか。|What's your favourite drink?",
      "food|甘(あま)い物(もの)が好(す)きですか。|Do you like sweet things?",
      "food|日本(にほん)の料理(りょうり)で、何(なに)が一番(いちばん)好(す)きですか。|Which Japanese dish do you like best?",
      "free|どんな音楽(おんがく)が好(す)きですか。|What kind of music do you like?",
      "free|好(す)きな映画(えいが)は何(なん)ですか。|What's your favourite film?",
      "free|好(す)きなスポーツは何(なん)ですか。|What's your favourite sport?",
      "free|好(す)きな歌(うた)は何(なん)ですか。|What's your favourite song?",
      "free|料理(りょうり)が上手(じょうず)ですか。|Are you good at cooking?",
      "free|歌(うた)が上手(じょうず)ですか。|Are you good at singing?",
      "free|何(なに)が下手(へた)ですか。|What are you bad at?",
      "weather|どの季節(きせつ)が一番(いちばん)好(す)きですか。|Which season do you like best?",
      "weather|雨(あめ)の日(ひ)が好(す)きですか。|Do you like rainy days?",
      "weather|雪(ゆき)が好(す)きですか。|Do you like snow?",
      "out|好(す)きな店(みせ)はどこですか。|Which shop is your favourite?",
      "out|好(す)きな町(まち)はどこですか。|What's your favourite town?",
      "people|どんな人(ひと)が好(す)きですか。|What kind of people do you like?",
      "home|好(す)きな色(いろ)は何色(なにいろ)ですか。|What's your favourite colour?",
      "work|日本語(にほんご)の勉強(べんきょう)は好(す)きですか。|Do you like studying Japanese?",
      "work|好(す)きな漢字(かんじ)は何(なん)ですか。どうしてですか。|What's your favourite kanji? Why?",
      "am|朝(あさ)が好(す)きですか。|Do you like mornings?",
      "time|一週間(いっしゅうかん)で何曜日(なんようび)が一番(いちばん)好(す)きですか。|Which day of the week do you like best?"
    ],
    want: [
      "food|今(いま)、何(なに)が食(た)べたいですか。|What do you want to eat now?",
      "food|明日(あした)、何(なに)を作(つく)りたいですか。|What do you want to make tomorrow?",
      "food|日本(にほん)で何(なに)を食(た)べたいですか。|What do you want to eat in Japan?",
      "food|今日(きょう)、何(なに)が飲(の)みたかったですか。|What did you want to drink today?",
      "out|週末(しゅうまつ)、どこへ行(い)きたいですか。|Where do you want to go at the weekend?",
      "out|日本(にほん)のどこへ行(い)きたいですか。|Where in Japan do you want to go?",
      "out|今(いま)、何(なに)が買(か)いたいですか。|What do you want to buy now?",
      "out|どこに住(す)みたいですか。|Where do you want to live?",
      "free|明日(あした)、何(なに)をしたいですか。|What do you want to do tomorrow?",
      "free|次(つぎ)の休(やす)みに何(なに)をしたいですか。|What do you want to do on your next day off?",
      "free|どんな映画(えいが)が見(み)たいですか。|What kind of film do you want to see?",
      "free|何(なに)を習(なら)いたいですか。|What do you want to learn?",
      "free|どんな本(ほん)を読(よ)みたいですか。|What kind of book do you want to read?",
      "free|今(いま)、一番(いちばん)したいことは何(なん)ですか。|What do you most want to do now?",
      "people|誰(だれ)に会(あ)いたいですか。|Who do you want to see?",
      "people|誰(だれ)と話(はな)したいですか。|Who do you want to talk to?",
      "people|日本(にほん)の人(ひと)と何(なに)を話(はな)したいですか。|What do you want to talk about with Japanese people?",
      "work|日本語(にほんご)で何(なに)がしたいですか。|What do you want to do in Japanese?",
      "work|どんな仕事(しごと)がしたいですか。|What kind of work do you want to do?",
      "home|今晩(こんばん)、何時(なんじ)に寝(ね)たいですか。|What time do you want to go to bed tonight?",
      "home|今(いま)、何(なに)がしたいですか。|What do you want to do now?",
      "home|今日(きょう)、本当(ほんとう)は何(なに)がしたかったですか。|What did you really want to do today?",
      "weather|暑(あつ)い日(ひ)は何(なに)が飲(の)みたいですか。|What do you want to drink on hot days?",
      "body|今(いま)、どこで休(やす)みたいですか。|Where do you want to rest now?",
      "am|明日(あした)の朝(あさ)、何(なに)が食(た)べたいですか。|What do you want for breakfast tomorrow?",
      "am|明日(あした)は何時(なんじ)に起(お)きたいですか。|What time do you want to get up tomorrow?"
    ],
    hoshii: [
      "out|今(いま)、何(なに)が欲(ほ)しいですか。|What would you like to have now?",
      "out|誕生日(たんじょうび)に何(なに)が欲(ほ)しいですか。|What do you want for your birthday?",
      "home|どんな部屋(へや)が欲(ほ)しいですか。|What kind of room would you like?",
      "home|新(あたら)しい服(ふく)が欲(ほ)しいですか。|Do you want new clothes?",
      "free|欲(ほ)しい本(ほん)がありますか。|Is there a book you want?",
      "time|子(こ)どもの時(とき)、何(なに)が欲(ほ)しかったですか。|What did you want as a child?",
      "free|もっと時間(じかん)が欲(ほ)しいですか、お金(かね)が欲(ほ)しいですか。|Would you rather have more time or more money?",
      "food|今(いま)、どんな飲(の)み物(もの)が欲(ほ)しいですか。|What kind of drink would you like now?"
    ],
    te: [
      "am|起(お)きて、まず何(なに)をしましたか。|What did you do first after you got up?",
      "am|朝(あさ)、顔(かお)を洗(あら)って、何(なに)をしましたか。|In the morning, after washing your face, what did you do?",
      "out|家(いえ)を出(で)て、どこへ行(い)きましたか。|After you left home, where did you go?",
      "out|今日(きょう)、どこへ行(い)って、何(なに)をしましたか。|Where did you go today, and what did you do?",
      "out|駅(えき)まで歩(ある)いて行(い)きましたか。|Did you walk to the station?",
      "out|電車(でんしゃ)を降(お)りて、どこへ行(い)きましたか。|Where did you go after you got off the train?",
      "food|晩(ばん)ご飯(はん)を作(つく)って、誰(だれ)と食(た)べましたか。|Did you cook dinner, and who did you eat with?",
      "food|何(なに)を買(か)って、何(なに)を作(つく)りましたか。|What did you buy, and what did you make?",
      "home|家(いえ)へ帰(かえ)って、まず何(なに)をしましたか。|What did you do first when you got home?",
      "home|今朝(けさ)、何(なに)を着(き)て出(で)かけましたか。|What did you wear when you went out this morning?",
      "people|友達(ともだち)に会(あ)って、何(なに)をしましたか。|What did you do when you met your friend?",
      "people|今日(きょう)、誰(だれ)と会(あ)って、何(なに)を話(はな)しましたか。|Who did you see today, and what did you talk about?",
      "free|週末(しゅうまつ)、どこへ行(い)って、何(なに)を見(み)ましたか。|At the weekend, where did you go and what did you see?",
      "free|昨日(きのう)の夜(よる)は何(なに)をして、何時(なんじ)に寝(ね)ましたか。|What did you do last night, and what time did you go to bed?"
    ],
    tekara: [
      "am|朝(あさ)ご飯(はん)を食(た)べてから、何(なに)をしましたか。|What did you do after breakfast?",
      "am|何(なに)をしてから、家(いえ)を出(で)ましたか。|What did you do before you left home?",
      "home|家(いえ)へ帰(かえ)ってから、何(なに)をしましたか。|What did you do after you got home?",
      "work|仕事(しごと)が終(お)わってから、どこへ行(い)きましたか。|Where did you go after work?",
      "home|お風呂(ふろ)に入(はい)ってから、何(なに)をしましたか。|What did you do after your bath?",
      "work|日本語(にほんご)を勉強(べんきょう)してから、何(なに)をしましたか。|What did you do after studying Japanese?",
      "people|友達(ともだち)と会(あ)ってから、どこへ行(い)きましたか。|Where did you go after meeting your friend?",
      "home|今晩(こんばん)、何(なに)をしてから寝(ね)ますか。|What will you do before you go to bed tonight?"
    ],
    mae: [
      "home|寝(ね)る前(まえ)に、何(なに)をしますか。|What do you do before bed?",
      "home|毎晩(まいばん)、寝(ね)る前(まえ)に何(なに)を飲(の)みますか。|What do you drink before bed each night?",
      "am|家(いえ)を出(で)る前(まえ)に、何(なに)をしましたか。|What did you do before you left home?",
      "food|晩(ばん)ご飯(はん)の前(まえ)に、何(なに)をしましたか。|What did you do before dinner?",
      "food|ご飯(はん)を食(た)べる前(まえ)に、手(て)を洗(あら)いますか。|Do you wash your hands before eating?",
      "work|仕事(しごと)の前(まえ)に、何(なに)をしますか。|What do you do before work?",
      "work|日本語(にほんご)を勉強(べんきょう)する前(まえ)に、何(なに)をしますか。|What do you do before studying Japanese?",
      "out|出(で)かける前(まえ)に、天気(てんき)を見(み)ますか。|Do you check the weather before you go out?",
      "people|友達(ともだち)に会(あ)う前(まえ)に、何(なに)をしましたか。|What did you do before meeting your friend?",
      "time|三年前(さんねんまえ)、どこに住(す)んでいましたか。|Where did you live three years ago?",
      "time|十年前(じゅうねんまえ)、何(なに)をしていましたか。|What were you doing ten years ago?"
    ],
    ato: [
      "home|晩(ばん)ご飯(はん)の後(あと)で、何(なに)をしましたか。|What did you do after dinner?",
      "food|昼(ひる)ご飯(はん)の後(あと)で、何(なに)をしましたか。|What did you do after lunch?",
      "work|仕事(しごと)の後(あと)で、何(なに)をしましたか。|What did you do after work?",
      "work|日本語(にほんご)のクラスの後(あと)で、何(なに)をしますか。|What do you do after Japanese class?",
      "food|ご飯(はん)の後(あと)で、何(なに)を飲(の)みますか。|What do you drink after a meal?",
      "am|朝(あさ)ご飯(はん)の後(あと)で、コーヒーを飲(の)みますか。|Do you have coffee after breakfast?",
      "weather|雨(あめ)の後(あと)で、空(そら)はどうでしたか。|After the rain, what was the sky like?",
      "home|お風呂(ふろ)の後(あと)で、何(なに)を飲(の)みますか。|What do you drink after your bath?"
    ],
    because: [
      "work|今日(きょう)は忙(いそが)しかったですか。どうしてですか。|Were you busy today? Why?",
      "body|今日(きょう)は疲(つか)れましたか。どうしてですか。|Are you tired today? Why?",
      "work|どうして日本語(にほんご)を勉強(べんきょう)していますか。|Why are you studying Japanese?",
      "food|好(す)きな食(た)べ物(もの)は何(なん)ですか。どうして好(す)きですか。|What's your favourite food? Why do you like it?",
      "weather|どの季節(きせつ)が嫌(きら)いですか。どうしてですか。|Which season do you dislike? Why?",
      "out|今日(きょう)は出(で)かけましたか。どうしてですか。|Did you go out today? Why, or why not?",
      "people|今日(きょう)はうれしかったですか。どうしてですか。|Were you happy today? Why?",
      "home|今日(きょう)は早(はや)く寝(ね)ますか。どうしてですか。|Are you going to bed early today? Why?",
      "am|今朝(けさ)は早(はや)く起(お)きましたか。どうしてですか。|Did you get up early this morning? Why?",
      "time|一週間(いっしゅうかん)で何曜日(なんようび)が一番(いちばん)忙(いそが)しいですか。どうしてですか。|Which day of the week is your busiest? Why?",
      "free|今(いま)、どこへ一番(いちばん)行(い)きたいですか。どうしてですか。|Where do you most want to go now? Why?",
      "food|嫌(きら)いな食(た)べ物(もの)は何(なん)ですか。どうしてですか。|What food do you dislike? Why?",
      "work|日本語(にほんご)で何(なに)が一番(いちばん)難(むずか)しいですか。どうしてですか。|What's the hardest thing about Japanese? Why?"
    ],
    toDo: [
      "out|今日(きょう)、どこへ何(なに)をしに行(い)きましたか。|Where did you go today, and what for?",
      "out|スーパーへ何(なに)を買(か)いに行(い)きましたか。|What did you go to the supermarket to buy?",
      "out|週末(しゅうまつ)、何(なに)をしに出(で)かけましたか。|What did you go out to do at the weekend?",
      "food|今週(こんしゅう)、何(なに)を食(た)べに行(い)きたいですか。|What do you want to go and eat this week?",
      "free|公園(こうえん)へ何(なに)をしに行(い)きますか。|What do you go to the park to do?",
      "free|日本(にほん)へ何(なに)をしに行(い)きたいですか。|What do you want to go to Japan to do?",
      "people|よく友達(ともだち)の家(いえ)へ遊(あそ)びに行(い)きますか。|Do you often go round to friends' homes?",
      "work|図書館(としょかん)へ何(なに)をしに行(い)きますか。|What do you go to the library to do?",
      "people|今日(きょう)、誰(だれ)かに会(あ)いに行(い)きましたか。|Did you go to see anyone today?",
      "weather|天気(てんき)がいい日(ひ)は、どこへ遊(あそ)びに行(い)きますか。|On a fine day, where do you go to have fun?"
    ],
    exist: [
      "home|部屋(へや)に何(なに)がありますか。|What is there in your room?",
      "home|机(つくえ)の上(うえ)に何(なに)がありますか。|What is on your desk?",
      "home|家(いえ)の近(ちか)くに何(なに)がありますか。|What is there near your home?",
      "home|家(いえ)にペットがいますか。|Do you have a pet?",
      "people|兄弟(きょうだい)がいますか。|Do you have brothers or sisters?",
      "people|日本人(にほんじん)の友達(ともだち)がいますか。|Do you have Japanese friends?",
      "people|今(いま)、家(いえ)に誰(だれ)がいますか。|Who is at home now?",
      "out|駅(えき)の近(ちか)くにどんな店(みせ)がありますか。|What kind of shops are near the station?",
      "out|この町(まち)に大(おお)きい公園(こうえん)がありますか。|Is there a big park in this town?",
      "work|日本語(にほんご)のクラスは何曜日(なんようび)にありますか。|What day is your Japanese class?",
      "work|今週(こんしゅう)、テストがありますか。|Do you have a test this week?",
      "work|明日(あした)は仕事(しごと)がありますか。|Do you have work tomorrow?",
      "time|今日(きょう)、時間(じかん)がありましたか。|Did you have any time today?",
      "food|今(いま)、家(いえ)に何(なに)か食(た)べ物(もの)がありますか。|Is there any food at home now?",
      "free|今日(きょう)、何(なに)かいいことがありましたか。|Did anything good happen today?"
    ],
    count: [
      "food|今日(きょう)、コーヒーを何杯(なんばい)飲(の)みましたか。|How many cups of coffee did you drink today?",
      "food|今日(きょう)、水(みず)を何杯(なんばい)飲(の)みましたか。|How many glasses of water did you drink today?",
      "food|今週(こんしゅう)、卵(たまご)をいくつ食(た)べましたか。|How many eggs did you eat this week?",
      "food|一日(いちにち)に何回(なんかい)ご飯(はん)を食(た)べますか。|How many meals a day do you eat?",
      "food|昼(ひる)ご飯(はん)はいくらでしたか。|How much was lunch?",
      "out|今日(きょう)、いくら使(つか)いましたか。|How much did you spend today?",
      "out|家(いえ)から駅(えき)まで何分(なんぷん)ぐらいかかりますか。|About how many minutes is it from your home to the station?",
      "out|今日(きょう)、何時間(なんじかん)外(そと)にいましたか。|How many hours were you outside today?",
      "work|今日(きょう)、何時間(なんじかん)仕事(しごと)をしましたか。|How many hours did you work today?",
      "work|今日(きょう)、何分(なんぷん)日本語(にほんご)を勉強(べんきょう)しましたか。|How many minutes did you study Japanese today?",
      "work|今日(きょう)、漢字(かんじ)をいくつ書(か)きましたか。|How many kanji did you write today?",
      "work|一週間(いっしゅうかん)に何回(なんかい)日本語(にほんご)のクラスがありますか。|How many Japanese classes do you have a week?",
      "home|昨日(きのう)は何時間(なんじかん)寝(ね)ましたか。|How many hours did you sleep last night?",
      "home|家(いえ)に部屋(へや)がいくつありますか。|How many rooms are there in your home?",
      "home|一週間(いっしゅうかん)に何回(なんかい)部屋(へや)を掃除(そうじ)しますか。|How many times a week do you clean your room?",
      "home|家(いえ)に本(ほん)が何冊(なんさつ)ぐらいありますか。|About how many books are there in your home?",
      "people|家族(かぞく)は何人(なんにん)ですか。|How many people are in your family?",
      "people|今日(きょう)、何人(なんにん)と話(はな)しましたか。|How many people did you talk to today?",
      "people|日本語(にほんご)のクラスに学生(がくせい)が何人(なんにん)いますか。|How many students are in your Japanese class?",
      "time|何年(なんねん)日本語(にほんご)を勉強(べんきょう)していますか。|How many years have you been studying Japanese?",
      "free|一(いっ)か月(げつ)に何回(なんかい)映画(えいが)を見(み)ますか。|How many films do you watch a month?"
    ],
    compare: [
      "food|肉(にく)と魚(さかな)と、どちらが好(す)きですか。|Which do you prefer, meat or fish?",
      "food|コーヒーとお茶(ちゃ)と、どちらをよく飲(の)みますか。|Which do you drink more, coffee or tea?",
      "home|犬(いぬ)と猫(ねこ)と、どちらが好(す)きですか。|Which do you prefer, dogs or cats?",
      "weather|夏(なつ)と冬(ふゆ)と、どちらが好(す)きですか。|Which do you prefer, summer or winter?",
      "weather|今日(きょう)は昨日(きのう)より寒(さむ)かったですか。|Was today colder than yesterday?",
      "work|ひらがなとカタカナと、どちらが難(むずか)しいですか。|Which is harder, hiragana or katakana?",
      "out|電車(でんしゃ)とバスと、どちらによく乗(の)りますか。|Which do you take more, the train or the bus?",
      "free|本(ほん)と映画(えいが)と、どちらが好(す)きですか。|Which do you like better, books or films?",
      "am|朝(あさ)と夜(よる)と、どちらが好(す)きですか。|Which do you prefer, mornings or evenings?",
      "time|一年(いちねん)で何月(なんがつ)が一番(いちばん)好(す)きですか。|Which month of the year do you like best?",
      "people|家族(かぞく)の中(なか)で、誰(だれ)が一番(いちばん)背(せ)が高(たか)いですか。|Who is the tallest in your family?",
      "out|この町(まち)で一番(いちばん)好(す)きな所(ところ)はどこですか。|What's your favourite place in this town?"
    ],
    toki: [
      "body|疲(つか)れた時(とき)、何(なに)をしますか。|What do you do when you're tired?",
      "time|子(こ)どもの時(とき)、何(なに)が好(す)きでしたか。|What did you like as a child?",
      "time|子(こ)どもの時(とき)、どこに住(す)んでいましたか。|Where did you live as a child?",
      "time|子(こ)どもの時(とき)、よく何(なに)をして遊(あそ)びましたか。|What did you often play as a child?",
      "weather|暑(あつ)い時(とき)、何(なに)を食(た)べますか。|What do you eat when it's hot?",
      "body|風邪(かぜ)の時(とき)、何(なに)を食(た)べますか。|What do you eat when you have a cold?",
      "free|暇(ひま)な時(とき)、何(なに)をしますか。|What do you do when you have free time?",
      "time|学生(がくせい)の時(とき)、何(なに)を勉強(べんきょう)しましたか。|What did you study as a student?",
      "work|日本語(にほんご)がわからない時(とき)、どうしますか。|What do you do when you don't understand some Japanese?"
    ],
    already: [
      "home|もう晩(ばん)ご飯(はん)を食(た)べましたか。|Have you had dinner yet?",
      "home|もうお風呂(ふろ)に入(はい)りましたか。|Have you had your bath yet?",
      "work|今日(きょう)の勉強(べんきょう)はもう終(お)わりましたか。|Have you finished today's studying yet?",
      "out|今週(こんしゅう)の買(か)い物(もの)はもうしましたか。|Have you done this week's shopping yet?",
      "home|今週(こんしゅう)はもう洗濯(せんたく)をしましたか。|Have you done the laundry yet this week?",
      "people|今週(こんしゅう)、もう家族(かぞく)に電話(でんわ)をかけましたか。|Have you phoned your family yet this week?",
      "am|もう朝(あさ)ご飯(はん)を食(た)べましたか。|Have you had breakfast yet?"
    ],
    become: [
      "weather|今晩(こんばん)は寒(さむ)くなりましたか。|Has it got cold this evening?",
      "weather|外(そと)はもう暗(くら)くなりましたか。|Has it got dark outside yet?",
      "work|日本語(にほんご)が上手(じょうず)になりましたか。|Has your Japanese got better?",
      "work|日本語(にほんご)の勉強(べんきょう)は面白(おもしろ)くなりましたか。|Has studying Japanese got more interesting?",
      "home|部屋(へや)はきれいになりましたか。|Is your room clean now?",
      "time|子(こ)どもの時(とき)、何(なに)になりたかったですか。|What did you want to be as a child?"
    ],
    plan: [
      "time|明日(あした)は何時(なんじ)に起(お)きますか。|What time will you get up tomorrow?",
      "time|明日(あした)、何(なに)をしますか。|What will you do tomorrow?",
      "out|明日(あした)、どこへ行(い)きますか。|Where will you go tomorrow?",
      "free|今週(こんしゅう)の週末(しゅうまつ)、何(なに)をしますか。|What will you do this weekend?",
      "people|明日(あした)、誰(だれ)に会(あ)いますか。|Who will you see tomorrow?",
      "food|明日(あした)の昼(ひる)ご飯(はん)は何(なに)を食(た)べますか。|What will you have for lunch tomorrow?",
      "home|今晩(こんばん)、何時(なんじ)に寝(ね)ますか。|What time will you go to bed tonight?",
      "work|明日(あした)、何(なに)を勉強(べんきょう)しますか。|What will you study tomorrow?",
      "weather|明日(あした)はいい天気(てんき)でしょうか。|Will it be fine tomorrow?",
      "out|来週(らいしゅう)、どこかへ出(で)かけますか。|Are you going anywhere next week?"
    ],
    now: [
      "home|どこに住(す)んでいますか。|Where do you live?",
      "home|誰(だれ)と住(す)んでいますか。|Who do you live with?",
      "home|今(いま)、何(なに)を着(き)ていますか。|What are you wearing now?",
      "home|今(いま)、何(なに)をしていますか。|What are you doing now?",
      "weather|今(いま)、雨(あめ)が降(ふ)っていますか。|Is it raining now?",
      "home|今(いま)、何(なに)を聞(き)いていますか。|What are you listening to now?",
      "food|今(いま)、お腹(なか)が空(す)いていますか。|Are you hungry now?",
      "food|今(いま)、何(なに)か飲(の)んでいますか。|Are you drinking anything now?",
      "people|日本語(にほんご)を話(はな)す友達(ともだち)を知(し)っていますか。|Do you know anyone who speaks Japanese?",
      "work|どんな仕事(しごと)をしていますか。|What kind of work do you do?",
      "work|どこで日本語(にほんご)を勉強(べんきょう)していますか。|Where are you studying Japanese?",
      "work|今(いま)、どんな本(ほん)を読(よ)んでいますか。|What book are you reading at the moment?",
      "work|今週(こんしゅう)、何(なに)を勉強(べんきょう)していますか。|What are you studying this week?",
      "free|今(いま)、どんな音楽(おんがく)をよく聞(き)いていますか。|What music are you listening to these days?",
      "free|自転車(じてんしゃ)を持(も)っていますか。|Do you have a bicycle?",
      "home|車(くるま)を持(も)っていますか。|Do you have a car?",
      "out|かばんに何(なに)が入(はい)っていますか。|What's in your bag?",
      "time|今日(きょう)の三時(さんじ)ごろ、何(なに)をしていましたか。|What were you doing around three today?",
      "time|昨日(きのう)の今(いま)ごろ、何(なに)をしていましたか。|What were you doing this time yesterday?"
    ],
    open: [
      "am|今朝(けさ)のことを書(か)いてください。|Write about this morning.",
      "food|今日(きょう)のご飯(はん)のことを書(か)いてください。|Write about today's meals.",
      "out|今日(きょう)の午後(ごご)のことを書(か)いてください。|Write about this afternoon.",
      "home|今晩(こんばん)のことを書(か)いてください。|Write about this evening.",
      "people|家族(かぞく)のことを書(か)いてください。|Write about your family.",
      "people|友達(ともだち)のことを書(か)いてください。|Write about a friend.",
      "home|住(す)んでいる部屋(へや)のことを書(か)いてください。|Write about the room you live in.",
      "out|住(す)んでいる町(まち)のことを書(か)いてください。|Write about the town you live in.",
      "weather|今日(きょう)の天気(てんき)のことを書(か)いてください。|Write about today's weather.",
      "food|好(す)きな食(た)べ物(もの)のことを書(か)いてください。|Write about a food you like.",
      "free|週末(しゅうまつ)のことを書(か)いてください。|Write about the weekend.",
      "work|今日(きょう)の仕事(しごと)のことを書(か)いてください。|Write about today's work.",
      "work|日本語(にほんご)の勉強(べんきょう)のことを書(か)いてください。|Write about studying Japanese.",
      "time|子(こ)どもの時(とき)のことを書(か)いてください。|Write about when you were a child.",
      "time|明日(あした)のことを書(か)いてください。|Write about tomorrow.",
      "time|今週(こんしゅう)のことを書(か)いてください。|Write about this week.",
      "free|好(す)きな季節(きせつ)のことを書(か)いてください。|Write about your favourite season."
    ]
  };
  var QUESTIONS = [], QMAP = {};
  Object.keys(BANK).forEach(function (g) {
    BANK[g].forEach(function (line, i) {
      var f = line.split("|"), q = { id: g + (i + 1), g: g, t: f[0], jp: f[1], en: f[2] };
      QUESTIONS.push(q);
      QMAP[q.id] = q;
    });
  });
  // 漢字(よみ) → segments, for the questions above.
  var BRACKETED = /([㐀-鿿豈-﫿々〆ヶ]+)\(([ぁ-ゟ゠-ヿー]+)\)/g;
  function J(str) {
    var out = [], last = 0, m;
    BRACKETED.lastIndex = 0;
    while ((m = BRACKETED.exec(str))) {
      if (m.index > last) out.push(T(str.slice(last, m.index)));
      out.push({ kanji: m[1], reading: m[2] });
      last = m.index + m[0].length;
    }
    if (last < str.length) out.push(T(str.slice(last)));
    return out;
  }
  // Each day deals PER_DAY questions from one fixed order of the whole
  // bank (shuffled once, laid out so a day's questions differ in pattern
  // and, where it can, topic), a day's block after the last, round and
  // round: a question comes back only after the whole bank has (76 days),
  // every device deals the same, and nothing needs storing. The count
  // setting shows 1-5 of the day's questions, starting one further on
  // each time round, so with fewer than five a day every question still
  // gets its turn.
  var PER_DAY = 5, COUNT_KEY = "raume-journal-count", DEFAULT_COUNT = 3;
  function rng(seed) {
    return function () {
      seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  var deck = null;
  function deckOrder() {
    if (deck) return deck;
    var rand = rng(2026), pool = QUESTIONS.slice();
    for (var i = pool.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)), x = pool[i]; pool[i] = pool[j]; pool[j] = x; }
    function fits(day, q, topic) { return day.every(function (d) { return d.g !== q.g && (!topic || d.t !== q.t); }); }
    deck = [];
    while (pool.length) {
      var day = deck.slice(deck.length - deck.length % PER_DAY), pick = -1, k;
      for (k = 0; k < pool.length && pick < 0; k++) if (fits(day, pool[k], true)) pick = k;
      for (k = 0; k < pool.length && pick < 0; k++) if (fits(day, pool[k], false)) pick = k;
      deck.push(pool.splice(Math.max(pick, 0), 1)[0]);
    }
    return deck;
  }
  // The day's questions, in the order they're shown.
  function dealt(iso) {
    var m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(iso || "");
    var n = m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5 : 0;
    var days = Math.floor(QUESTIONS.length / PER_DAY), at = (n % days) * PER_DAY, turn = Math.floor(n / days);
    var block = deckOrder().slice(at, at + PER_DAY);
    return block.slice(turn % PER_DAY).concat(block.slice(0, turn % PER_DAY));
  }
  function count() {
    var n = 0;
    try { n = parseInt(localStorage.getItem(COUNT_KEY), 10); } catch (e) {}
    return n >= 1 && n <= PER_DAY ? n : DEFAULT_COUNT;
  }

  // ---------------------------------------------------------------------
  // My own Japanese: readings and word notes for what I typed
  // ---------------------------------------------------------------------
  var KANJI = /[㐀-鿿豈-﫿々〆ヶ]/;
  var MANUAL = /([㐀-鿿豈-﫿々〆ヶ]+)[(（]([ぁ-ゟ゠-ヿー]+)[)）]/g;
  var wordMap = null, longestKey = 1, verbStems = [];
  // A word goes in under its kanji and under its kana, so さむい finds 寒い
  // (kept as I wrote it -- kana stays kana).
  function addForm(map, segs, info) {
    putForm(map, segs, info);
    var kana = readingOf(segs);
    if (kana !== plainOf(segs)) putForm(map, [T(kana)], info);
  }
  function putForm(map, segs, info) {
    var key = plainOf(segs);
    if (!key || /[〜~]/.test(key)) return;
    if (!KANJI.test(key) && key.length < 2) return;   // a lone kana is never a word here
    if (map[key] && map[key].id) return;              // the first table to have it wins
    map[key] = Object.assign({ segs: segs }, info);
    if (key.length > longestKey) longestKey = key.length;
  }
  function buildWordMap() {
    var map = {};
    verbStems = [];
    (R.data && R.data.vocabularyTables || []).forEach(function (t) {
      if (t.tableClass === "vocab-kanji" || t.tableClass === "vocab-sentences") return;
      t.rows.forEach(function (r) {
        if (!r.id) return;
        if (r.type === "verb-pair") {
          var forms = vidx.verbFormsOf ? vidx.verbFormsOf(r, plainOf, readingOf) : null;
          var base = { t: "verb", id: r.id, base: r.forms[0].jp, en: r.english, cls: CLASS_NAME[r.verbClass] || "" };
          addForm(map, r.forms[0].jp, Object.assign({ note: "dictionary form" }, base));
          addForm(map, r.forms[1].jp, Object.assign({ note: "polite: ～ます" }, base));
          var stem = plainOf(r.forms[1].jp).replace(/ます$/, "");
          if (stem.length > 1 || KANJI.test(stem)) verbStems.push(stem);
          (forms || []).forEach(function (f) { addForm(map, f.jp, Object.assign({ note: f.label }, base)); });
          return;
        }
        if (!r.jp) return;
        addForm(map, r.jp, { t: r.adj ? "adj" : "word", id: r.id, en: r.english, enNote: r.enNote || "", cls: r.adj ? r.adj + "-adjective" : "" });
        if (r.adj === "i") {
          [false, true].forEach(function (neg) {
            var f = statePast(r.id, neg);
            if (f) addForm(map, f.jp, { t: "adj", id: r.id, base: r.jp, en: r.english, cls: "i-adjective", note: f.note });
          });
        }
      });
    });
    return map;
  }
  // Which particles the Particles table explains, for a particle in my own
  // sentence (its general meaning only -- this sentence's role isn't known).
  function particleMeaning(p) {
    var t = (R.data && R.data.vocabularyTables || []).filter(function (x) { return x.title === "Particles"; })[0];
    var r = t && t.rows.filter(function (x) { return plainOf(x.jp) === p; })[0];
    return r ? p + ": usually " + r.english : "";
  }
  // を is only ever a particle. The others count as one only straight after
  // a noun raume knows (今日は, 7時に) -- elsewhere they may be part of a word.
  var AFTER_NOUN = "はがにでともへの";
  // です and its past are never で + a verb (雨でした).
  var COPULA = ["じゃありませんでした", "じゃなかったです", "じゃありません", "じゃないです", "でした", "です"];
  function segmentText(str, manual) {
    if (!wordMap) wordMap = buildWordMap();
    var segs = [], parts = [], i = 0, afterNoun = false;
    while (i < str.length) {
      var m = manual[i];
      if (m) { segs.push({ kanji: m.kanji, reading: m.reading, m: 1 }); i += m.kanji.length; afterNoun = false; continue; }
      var cop = COPULA.filter(function (c) { return str.substr(i, c.length) === c; })[0];
      if (cop && !overlapsManual(manual, i, cop.length)) { segs.push(T(cop)); i += cop.length; afterNoun = false; continue; }
      var hit = null, len;
      for (len = Math.min(longestKey, str.length - i); len > 0; len--) {
        var key = str.substr(i, len);
        if (wordMap[key] && !overlapsManual(manual, i, len)) { hit = wordMap[key]; break; }
      }
      if (hit) {
        segs = segs.concat(copy(hit.segs));
        parts.push(Object.assign({}, hit, { jp: copy(hit.segs), segs: undefined }));
        i += len;
        afterNoun = hit.t === "word";
        continue;
      }
      var ch = str.charAt(i);
      if (ch === "を" || (afterNoun && AFTER_NOUN.indexOf(ch) !== -1)) {
        segs.push(P(ch));
        if (!parts.some(function (p) { return p.t === "particle" && p.jp[0].p === ch; })) {
          var note = particleMeaning(ch);
          if (note) parts.push({ t: "particle", jp: [P(ch)], note: note });
        }
      } else if (KANJI.test(ch)) segs.push({ kanji: ch, reading: "" });
      else segs.push(T(ch));
      afterNoun = false;
      i++;
    }
    return { segs: tidy(segs), parts: parts };
  }
  function overlapsManual(manual, at, len) {
    for (var k = at; k < at + len; k++) if (manual[k]) return true;
    return false;
  }
  // The typed text, with 漢字(よみ) taken out: the plain sentence, plus each
  // hand-set reading by where its kanji starts.
  function readManual(input) {
    var manual = {}, plain = "", last = 0, m;
    MANUAL.lastIndex = 0;
    while ((m = MANUAL.exec(input))) {
      plain += input.slice(last, m.index);
      manual[plain.length] = { kanji: m[1], reading: m[2] };
      plain += m[1];
      last = m.index + m[0].length;
    }
    return { plain: plain + input.slice(last), manual: manual };
  }
  // The sentence as I edit it: its plain text, with a reading I set by hand
  // written out again (漢字(よみ)) so it can be corrected; every other reading
  // stays with its kanji unless I change that stretch (resegment).
  function editableText(segs) {
    return segs.map(function (s) {
      if (s.p) return s.p;
      if (!s.kanji) return s.text || "";
      return s.m && s.reading ? s.kanji + "(" + s.reading + ")" : s.kanji;
    }).join("");
  }
  // An edit keeps whatever it didn't touch: the old pieces before and after
  // the changed stretch stay exactly as they were (readings, particles);
  // only the stretch I changed is read again.
  function resegment(oldSegs, input) {
    var mr = readManual(input), str = mr.plain, old = oldSegs || [];
    var oldStr = plainOf(old), shift = str.length - oldStr.length;
    var pre = 0;
    while (pre < str.length && pre < oldStr.length && str[pre] === oldStr[pre]) pre++;
    var suf = 0;
    while (suf < str.length - pre && suf < oldStr.length - pre && str[str.length - 1 - suf] === oldStr[oldStr.length - 1 - suf]) suf++;
    // A hand-set reading in the new text claims its kanji, so the old piece
    // under it is read again; so is everything in the stretch I changed.
    var manualAt = Object.keys(mr.manual).map(Number);
    function claimed(from, to) {
      return manualAt.some(function (k) { return k < to && k + mr.manual[k].kanji.length > from; });
    }
    var kept = [], pos = 0;
    old.forEach(function (s) {
      var n = (s.kanji || s.text || s.p || "").length, from = pos, to = pos + n;
      pos = to;
      var at = to <= pre ? from : from >= oldStr.length - suf ? from + shift : -1;
      if (at !== -1 && !claimed(at, at + n)) kept.push({ s: s, from: at, to: at + n });
    });
    var segs = [], parts = [], cursor = 0;
    function readGap(to) {
      if (to <= cursor) return;
      var manual = {};
      manualAt.forEach(function (k) { if (k >= cursor && k < to) manual[k - cursor] = mr.manual[k]; });
      var r = segmentText(str.slice(cursor, to), manual);
      segs = segs.concat(r.segs);
      parts = parts.concat(r.parts);
    }
    kept.forEach(function (k) {
      if (k.from < cursor) return;
      readGap(k.from);
      segs.push(copy(k.s));
      cursor = k.to;
    });
    readGap(str.length);
    return { segs: tidy(segs), parts: parts };
  }
  // The kanji in a sentence that have no reading yet.
  function unread(segs) {
    return segs.filter(function (s) { return s.kanji && !s.reading; }).map(function (s) { return s.kanji; });
  }
  // Notes kept from the old sentence where the word is still in it, plus
  // notes for words found in what changed; then the sentence's grammar
  // read again from the whole of it.
  function mergedParts(oldParts, newParts, segs) {
    var text = plainOf(segs), out = [], seen = {};
    function key(p) { return p.t + ":" + plainOf(p.jp); }
    (oldParts || []).concat(newParts || []).forEach(function (p) {
      if (p.t === "grammar" || p.t === "slip") return;
      var k = key(p);
      if (seen[k] || text.indexOf(plainOf(p.jp)) === -1) return;
      seen[k] = 1;
      out.push(p);
    });
    return out.concat(grammarOf(text, out));
  }
  // The joins and forms a diary sentence leans on, and the two slips a
  // beginner makes most -- each said once, in words.
  var NO_NI = /(今日|きょう|毎日|まいにち|きのう|あした|けさ|こんばん|今週|こんしゅう|先週|せんしゅう|毎週|まいしゅう)に(?!は|も)/;
  function goesToDo(text) {
    if (!wordMap) wordMap = buildWordMap();
    return verbStems.some(function (st) { return ["に行", "にいき", "に来", "にき"].some(function (go) { return text.indexOf(st + go) !== -1; }); });
  }
  function grammarOf(text, parts) {
    var out = [];
    function g(jp, note) { out.push({ t: "grammar", jp: [T(jp)], note: note }); }
    if (parts.some(function (p) { return p.t === "verb" && p.note === "て-form"; }) && /[てで]から/.test(text)) g("～てから", "after doing: the first action, then the next");
    else if (parts.some(function (p) { return p.t === "verb" && p.note === "て-form"; }) && /[てで]、/.test(text)) g("～て、", "joins two actions in order: first this, and then that");
    if (/から.*まで/.test(text)) g("～から～まで", "from … until");
    else if (/から、/.test(text) && !/[てで]から、/.test(text)) g("～から、", "because: the reason comes first, then what it caused");
    if (goesToDo(text)) g("～に行きました", "ます-stem + に: went to do it (買います → 買いに)");
    if (/たかった/.test(text)) g("～たかったです", "ます-stem + たかったです: wanted to");
    parts.forEach(function (p) {
      if (p.t !== "adj" || p.cls !== "i-adjective" || p.base) return;
      var w = plainOf(p.jp);
      if (!/い$/.test(w) || text.indexOf(w + "でした") === -1) return;
      var past = /いい$/.test(w) ? w.slice(0, -2) + "よかったです" : w.slice(0, -1) + "かったです";
      out.push({ t: "slip", jp: [T(w + "でした")], fix: past, note: "an い-adjective makes its own past: " + past + ". でした follows a noun or a な-adjective." });
    });
    var m = NO_NI.exec(text);
    if (m) out.push({ t: "slip", jp: [T(m[1] + "に")], fix: m[1], note: m[1] + " takes no に. に goes after a clock time or a date (7時に)." });
    return out;
  }

  // ---------------------------------------------------------------------
  // Storage: this device first, then the account
  // ---------------------------------------------------------------------
  function user() { return dataOps && dataOps.currentUser ? dataOps.currentUser() : null; }
  function client() { return dataOps && dataOps.getClient ? dataOps.getClient() : null; }
  function storeKey() { var u = user(); return "raume-journal-v1:" + (u ? u.id : "guest"); }
  var book = null, bookKey = null;
  function load() {
    var k = storeKey();
    if (book && bookKey === k) return book;
    bookKey = k;
    try { book = JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { book = null; }
    if (!book || typeof book !== "object" || !book.days) book = { days: {}, pulled: null };
    return book;
  }
  function persist() {
    try { localStorage.setItem(bookKey, JSON.stringify(book)); } catch (e) {}
  }
  function dayOf(iso) {
    var b = load();
    return b.days[iso] || { day: iso, s: [], at: null, server: null, dirty: false, rev: 0 };
  }
  function saveDay(d) {
    var b = load();
    d.at = new Date().toISOString();
    d.dirty = true;
    d.rev = (d.rev || 0) + 1;
    b.days[d.day] = d;
    persist();
    schedulePush();
  }
  var pushTimer = null, syncing = null, changed = false;
  function schedulePush() {
    if (!user()) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(sync, 1200);
  }
  function online() { return typeof navigator === "undefined" || navigator.onLine !== false; }
  // Down, then up. A day changed here and not yet saved to the account
  // (dirty) is never overwritten by an older copy from the server.
  function sync() {
    var u = user(), c = client();
    if (!u || !c || !online()) return Promise.resolve(false);
    if (syncing) return syncing;
    var b = load(), key = bookKey;
    syncing = pull(c, u, b).then(function () { return push(c, u, b); }).then(function () {
      syncing = null;
      if (bookKey === key) persist();
      return changed && bookKey === key;
    }, function (err) {
      syncing = null;
      if (bookKey === key) persist();
      console.warn("Journal: couldn't sync", err);
      return false;
    });
    return syncing;
  }
  var PAGE = 500;
  function pull(c, u, b) {
    var since = b.pulled, newest = since;
    changed = false;
    function page(from) {
      var q = c.from("journal_entries").select("day,body,updated_at").eq("user_id", u.id);
      if (since) q = q.gt("updated_at", since);
      return q.order("day").range(from, from + PAGE - 1).then(function (res) {
        if (res.error) throw res.error;
        (res.data || []).forEach(function (r) {
          if (!newest || r.updated_at > newest) newest = r.updated_at;
          changed = true;
          var local = b.days[r.day];
          var take = !local || !local.dirty
            // edited here and there: the later edit wins
            || (local.server !== r.updated_at && r.updated_at > local.at);
          if (take) b.days[r.day] = { day: r.day, s: (r.body && r.body.s) || [], at: r.updated_at, server: r.updated_at, dirty: false, rev: local ? local.rev : 0 };
        });
        if (res.data && res.data.length === PAGE) return page(from + PAGE);
        b.pulled = newest;
      });
    }
    return page(0);
  }
  function push(c, u, b) {
    var dirty = Object.keys(b.days).filter(function (k) { return b.days[k].dirty; });
    return dirty.reduce(function (p, k) {
      return p.then(function () {
        var d = b.days[k], rev = d.rev;
        return c.from("journal_entries").upsert({ user_id: u.id, day: d.day, body: { v: 1, s: d.s } }, { onConflict: "user_id,day" })
          .select("updated_at").single().then(function (res) {
            if (res.error) throw res.error;
            var now = b.days[k];
            now.server = res.data.updated_at;
            if (now.rev === rev) { now.dirty = false; now.at = res.data.updated_at; }
          });
      });
    }, Promise.resolve());
  }

  // ---------------------------------------------------------------------
  // Dates
  // ---------------------------------------------------------------------
  function isoToday() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function dateOf(iso) { var m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(iso || ""); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
  function longDate(iso) {
    var d = dateOf(iso);
    if (!d) return "";
    var o = { weekday: "long", day: "numeric", month: "long" };
    if (d.getFullYear() !== new Date().getFullYear()) o.year = "numeric";
    return d.toLocaleDateString("en-GB", o);
  }
  var WEEKDAY_JP = ["日", "月", "火", "水", "木", "金", "土"];
  function jpDate(iso) {
    var d = dateOf(iso);
    return d ? (d.getMonth() + 1) + "月" + d.getDate() + "日（" + WEEKDAY_JP[d.getDay()] + "）" : "";
  }
  function monthLabel(iso) { var d = dateOf(iso); return d ? d.toLocaleDateString("en-GB", { month: "long", year: "numeric" }) : ""; }

  // ---------------------------------------------------------------------
  // The page
  // ---------------------------------------------------------------------
  var hostEl = null, shownDay = null, wordsOpen = false, pushed = false;
  var BACK = '<svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.5 3.5 6 9l5.5 5.5"/></svg>';
  var SEND = '<svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14.5v-11M4.5 8 9 3.5 13.5 8"/></svg>';
  function chevron() { return shared.chevron ? shared.chevron("right", "jr-chev") : "›"; }
  function speaker(reading) { return R.vocab && R.vocab.speakButtonHtml ? R.vocab.speakButtonHtml(reading) : ""; }

  // What I'm writing but haven't added yet, kept on this device so leaving
  // the page (or the app) never loses it.
  var DRAFT_KEY = "raume-journal-drafts";
  function drafts() { try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || "{}") || {}; } catch (e) { return {}; } }
  function draftKey(key) { return shownDay + ":" + key; }
  function setDraft(key, text) {
    var all = drafts();
    if (text) all[draftKey(key)] = text; else delete all[draftKey(key)];
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(all)); } catch (e) { /* storage full: the field still has it */ }
  }

  function slipsOf(s) { return (s.parts || []).filter(function (p) { return p.t === "slip"; }); }
  function sentenceHtml(s) {
    var slips = slipsOf(s);
    return '<li><button type="button" class="jr-sent" data-sent="' + esc(s.id) + '">' +
      '<span class="jr-jp" lang="ja">' + jpHtml(s.jp) + "</span>" +
      (s.en ? '<span class="jr-en">' + esc(s.en) + "</span>" : "") +
      (slips.length ? '<span class="jr-check">Check: ' + esc(slips.map(function (p) { return plainOf(p.jp); }).join("、")) + "</span>" : "") +
      "</button></li>";
  }
  function questionHtml(q) {
    return '<li class="jr-q"><p class="jr-q-jp" lang="ja">' + jpHtml(J(q.jp)) + '</p><p class="jr-en">' + esc(q.en) + "</p></li>";
  }
  function writeHtml(g) {
    var text = drafts()[draftKey(g.key)] || "";
    var placeholder = g.s.length ? "Add a sentence" : g.q ? "Answer in Japanese" : "Write in Japanese";
    return '<li class="jr-write"><textarea class="jr-field" lang="ja" rows="1" data-write="' + esc(g.key) + '"' +
      ' placeholder="' + placeholder + '" aria-label="' + (g.q ? "Answer" : "Write in Japanese") + '"' +
      ' autocapitalize="off" autocorrect="off" spellcheck="false">' + esc(text) + "</textarea>" +
      '<button type="button" class="jr-send" data-add="' + esc(g.key) + '" aria-label="Add sentence"' + (text.trim() ? "" : " disabled") + ">" + SEND + "</button></li>";
  }
  // A sentence answers a question (q, with the question's text saved beside
  // it, so an old entry reads as it was written) or, in a day written before
  // the questions, belongs to one of the old sections (sec). Either way it's
  // one card per group, the question at its top.
  function groupKey(s) { return s.q || s.sec || ""; }
  function savedQuestion(s) {
    var q = QMAP[s.q] || {};
    return { id: s.q, jp: s.qjp || q.jp || "", en: s.qen || q.en || "" };
  }
  // Today: the first `count` questions of the day's deal, plus any other one
  // of them already answered (the count lowered after writing).
  function todaysQuestions(d) {
    var answered = {}, n = count();
    d.s.forEach(function (s) { if (s.q) answered[s.q] = s; });
    var shown = dealt(d.day).filter(function (q, i) { return i < n || answered[q.id]; });
    Object.keys(answered).forEach(function (id) {
      if (!shown.some(function (q) { return q.id === id; })) shown.push(savedQuestion(answered[id]));
    });
    return shown;
  }
  function groupsOf(d) {
    var groups = [], byKey = {};
    function group(key, q) {
      if (!byKey[key]) { byKey[key] = { key: key, q: q, s: [] }; groups.push(byKey[key]); }
      return byKey[key];
    }
    if (!pushed) {
      d.s.forEach(function (s) { if (!s.q) group(groupKey(s), null); });
      todaysQuestions(d).forEach(function (q) { group(q.id, q); });
    }
    d.s.forEach(function (s) { group(groupKey(s), s.q ? savedQuestion(s) : null).s.push(s); });
    if (!groups.length) group("", null);
    return groups;
  }
  function groupHtml(g) {
    return '<ul class="jr-card" data-group="' + esc(g.key) + '">' + (g.q && g.q.jp ? questionHtml(g.q) : "") +
      g.s.map(sentenceHtml).join("") + writeHtml(g) + "</ul>";
  }
  function entryWords(d) {
    var seen = {}, out = [];
    d.s.forEach(function (s) {
      (s.parts || []).forEach(function (p) {
        if (!p.id || p.t === "particle" || seen[p.id] || !row(p.id)) return;
        seen[p.id] = 1;
        out.push(p);
      });
    });
    return out;
  }
  function wordState(id) { return fc.vocabState ? fc.vocabState(id) : "none"; }
  var STATE_LABEL = { none: "New", active: "In Practice", archived: "Paused" };
  function wordsHtml(d) {
    var words = entryWords(d);
    if (!words.length) return "";
    var fresh = words.filter(function (p) { return wordState(p.id) === "none"; });
    return '<section class="jr-words">' +
      '<button type="button" class="jr-words-head" aria-expanded="' + wordsOpen + '" aria-controls="jrWordsList">' +
      '<span class="jr-words-title">Words in this entry</span><span class="jr-words-count">' + words.length + "</span>" + chevron() + "</button>" +
      '<div id="jrWordsList"' + (wordsOpen ? "" : " hidden") + '><ul class="jr-card jr-word-list">' + words.map(function (p) {
        var st = wordState(p.id);
        return '<li class="jr-word"><span class="jr-word-jp" lang="ja">' + jpHtml(p.base || p.jp) + "</span>" +
          '<span class="jr-word-en">' + esc(meaningOf({ english: p.en })) + "</span>" +
          '<span class="jr-word-st' + (st === "none" ? " jr-new" : "") + '">' + esc(STATE_LABEL[st] || "") + "</span></li>";
      }).join("") + "</ul>" +
      (fresh.length ? '<button type="button" class="fc-btn fc-btn-primary jr-add-words" data-add-words>Add ' + fresh.length + " new word" + (fresh.length === 1 ? "" : "s") + " to Practice</button>" : "") +
      '<p class="jr-flash" role="status" hidden></p></div></section>';
  }
  function entryHtml(d) {
    var reading = d.s.map(function (s) { return readingOf(s.jp); }).join("");
    return '<div class="jr-date"><div><p class="jr-date-jp" lang="ja">' + esc(jpDate(d.day)) + "</p>" +
      '<p class="jr-date-en">' + esc(longDate(d.day)) + "</p></div>" + (reading ? speaker(reading) : "") + "</div>" +
      groupsOf(d).map(groupHtml).join("") + wordsHtml(d);
  }
  function historyHtml() {
    var b = load(), today = isoToday();
    var days = Object.keys(b.days).filter(function (k) { return k !== today && b.days[k].s.length; }).sort().reverse();
    if (!days.length) return "";
    var months = [], by = {};
    days.forEach(function (k) { var m = k.slice(0, 7); if (!by[m]) { by[m] = []; months.push(m); } by[m].push(k); });
    var total = Object.keys(b.days).filter(function (k) { return b.days[k].s.length; }).length;
    return '<div class="jr-history"><p class="jr-count">' + total + " entr" + (total === 1 ? "y" : "ies") + "</p>" + months.map(function (m) {
      return '<h2 class="help-head notes-group-head">' + esc(monthLabel(m + "-01")) + "</h2>" +
        '<ul class="notes-card">' + by[m].map(function (k) {
          var first = b.days[k].s[0];
          return '<li><button type="button" class="jr-day" data-day="' + k + '"><span class="jr-day-tx">' +
            '<span class="jr-day-title">' + esc(longDate(k)) + "</span>" +
            '<span class="jr-day-sub" lang="ja">' + esc(plainOf(first.jp)) + "</span></span>" + chevron() + "</button></li>";
        }).join("") + "</ul>";
    }).join("") + "</div>";
  }
  function segHtml() {
    return '<div class="seg fc-tabs jr-seg" role="tablist" aria-label="Notes or Journal">' +
      '<button type="button" class="fc-tab" role="tab" aria-selected="false" data-notes-seg="lessons">Lessons</button>' +
      '<button type="button" class="fc-tab active" role="tab" aria-selected="true" data-notes-seg="journal">Journal</button></div>';
  }
  // How many questions a day: the toolbar's ⋯ menu, raume's own (a grey
  // header over ticked rows, as a note's Mark as), synced like my other
  // preferences.
  var MENU_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="4" cy="9" r="1.45"/><circle cx="9" cy="9" r="1.45"/><circle cx="14" cy="9" r="1.45"/></svg>';
  var CHECK_ICON = '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 9.5l3.5 3.5 7.5-8"/></svg>';
  function countHtml() {
    var n = count(), items = "";
    for (var i = 1; i <= PER_DAY; i++) {
      items += '<button type="button" class="filter-menu-item" role="menuitemradio" aria-checked="' + (i === n) + '" data-jr-count="' + i + '">' +
        '<span class="menu-item-check">' + CHECK_ICON + '</span><span class="menu-item-tx">' + i + " question" + (i === 1 ? "" : "s") + "</span></button>";
    }
    return '<div class="section-menu notes-menu jr-menu"><button type="button" class="section-menu-btn" aria-haspopup="true" aria-expanded="false" aria-label="Journal options">' + MENU_ICON + "</button>" +
      '<div class="section-menu-list" role="menu" hidden><p class="notes-menu-head" role="presentation">Questions a day</p>' + items + "</div></div>";
  }
  function pageHtml() {
    var d = dayOf(shownDay);
    if (pushed) {
      return '<div class="notes-nav"><button type="button" class="fc-back" id="jrBack">' + BACK + "Journal</button></div>" +
        '<div class="jr-entry">' + entryHtml(d) + "</div>";
    }
    return '<div class="fc-titlebar notes-titlebar"><h1>Notes</h1></div><div class="notes-toolbar">' + segHtml() + countHtml() + "</div>" +
      '<div class="jr-entry">' + entryHtml(d) + "</div>" + historyHtml();
  }
  // host: #notesPage. day: an ISO date for a past day (a pushed screen), or
  // null for today.
  function render(host, opts) {
    opts = opts || {};
    hostEl = host;
    var wasDay = shownDay;
    pushed = !!opts.day;
    shownDay = opts.day || isoToday();
    if (wasDay !== shownDay) wordsOpen = false;
    load();
    host.classList.add("journal-on");
    host.classList.toggle("notes-reading", pushed);
    host.innerHTML = '<div class="notes-wrap jr-wrap">' + pageHtml() + "</div>";
    fitFields();
    if (!wired) { wire(host); wired = true; }
    sync().then(function (fresh) { if (fresh && isShown()) refresh(); });
  }
  function isShown() { return hostEl && hostEl.classList.contains("journal-on") && !hostEl.hidden; }
  // Redraws in place, keeping the scroll, the field I was typing in and
  // where the caret was. Never while the keyboard is still converting: a
  // redraw then throws the half-typed kana away (a sync landing mid-word
  // split it), so it waits for the conversion to finish.
  var composing = false, refreshLater = false;
  function refresh(focusKey) {
    if (!isShown()) return;
    if (composing) { refreshLater = true; return; }
    var y = window.scrollY, active = document.activeElement;
    var keep = focusKey || (active && active.dataset && active.dataset.write);
    var caret = !focusKey && keep ? [active.selectionStart, active.selectionEnd] : null;
    hostEl.innerHTML = '<div class="notes-wrap jr-wrap">' + pageHtml() + "</div>";
    fitFields();
    window.scrollTo(0, y);
    var f = keep && hostEl.querySelector('[data-write="' + keep + '"]');
    if (!f) return;
    f.focus({ preventScroll: true });
    if (caret && caret[1] <= f.value.length) f.setSelectionRange(caret[0], caret[1]);
    else f.setSelectionRange(f.value.length, f.value.length);
  }
  // A field grows with what I write instead of scrolling inside itself.
  function fit(f) {
    f.rows = 1;
    while (f.scrollHeight > f.clientHeight + 1 && f.rows < 12) f.rows++;
  }
  function fitFields() { if (hostEl) Array.prototype.forEach.call(hostEl.querySelectorAll(".jr-field"), fit); }
  function leave(host) { if (host) host.classList.remove("journal-on"); }

  function findSentence(id) {
    var d = dayOf(shownDay);
    for (var i = 0; i < d.s.length; i++) if (d.s[i].id === id) return { d: d, i: i, s: d.s[i] };
    return null;
  }
  function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  // My Japanese, read into a sentence: readings for the words raume knows,
  // a 。 if I left it off, and its notes written down now.
  function sentenceFrom(input, old) {
    var text = String(input || "").replace(/\s*\n\s*/g, "").trim();
    if (!text) return null;
    var r = resegment(old ? old.jp : [], text), segs = r.segs;
    if (!/[。！？!?]$/.test(plainOf(segs))) segs = tidy(segs.concat([T("。")]));
    return { jp: segs, parts: mergedParts(old && old.parts, r.parts, segs) };
  }
  // Several sentences typed at once become several rows; a new line ends
  // one too.
  function splitSentences(text) {
    return (String(text).match(/[^。！？!?\n]+[。！？!?]*/g) || []).map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function addWritten(key) {
    var f = hostEl && hostEl.querySelector('[data-write="' + key + '"]');
    if (!f || !f.value.trim()) return;
    var d = dayOf(shownDay), groups = groupsOf(d), at = 0;
    var keys = groups.map(function (g) { return g.key; }), ki = keys.indexOf(key), g = groups[ki];
    if (!g) return;
    // After the group's last sentence, or where its card sits.
    d.s.forEach(function (x, i) { if (keys.indexOf(groupKey(x)) <= ki) at = i + 1; });
    var of = g.q ? { q: g.q.id, qjp: g.q.jp, qen: g.q.en } : key ? { sec: key } : {};
    var added = splitSentences(f.value).map(function (t) {
      var s = sentenceFrom(t);
      return s && Object.assign({ id: newId() }, of, { how: "own", en: "" }, s);
    }).filter(Boolean);
    if (!added.length) return;
    d.s.splice.apply(d.s, [at, 0].concat(added));
    saveDay(d);
    setDraft(key, "");
    refresh(key);
  }

  // ---------------------------------------------------------------------
  // Sheets: the kanji sheet's card (bottom sheet on a phone)
  // ---------------------------------------------------------------------
  var sheet = null;
  function openSheet(html, cls) {
    closeSheet();
    var scrim = document.createElement("div");
    scrim.className = "kanji-scrim jr-scrim";
    var el = document.createElement("div");
    el.className = "kanji-sheet jr-sheet" + (cls ? " " + cls : "");
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.innerHTML = '<div class="ks-grab" aria-hidden="true"></div>' + html;
    document.body.appendChild(scrim);
    document.body.appendChild(el);
    sheet = { el: el, scrim: scrim, opener: document.activeElement };
    scrim.addEventListener("click", closeSheet);
    el.addEventListener("click", onSheetClick);
    el.addEventListener("input", onSheetInput);
    el.addEventListener("submit", function (e) { e.preventDefault(); });
    document.addEventListener("keydown", onKey);
    var focus = el.querySelector("[autofocus]");
    if (focus) focus.focus({ preventScroll: true });
    return el;
  }
  function closeSheet() {
    if (!sheet) return;
    document.removeEventListener("keydown", onKey);
    sheet.el.remove();
    sheet.scrim.remove();
    var o = sheet.opener;
    sheet = null;
    if (o && o.focus && document.contains(o)) o.focus({ preventScroll: true });
  }
  function onKey(e) { if (e.key === "Escape") closeSheet(); }
  function topBar(left, title, right) {
    return '<div class="we-top">' + left + '<p class="we-title">' + esc(title) + "</p>" + right + "</div>";
  }

  // Tapping a sentence: what's in it, word by word.
  function openSentence(id) {
    var f = findSentence(id);
    if (!f) return;
    var s = f.s;
    var of = function (t) { return (s.parts || []).filter(function (p) { return t(p.t); }); };
    var words = of(function (t) { return t !== "particle" && t !== "grammar" && t !== "slip"; });
    var particles = of(function (t) { return t === "particle"; });
    var grammar = of(function (t) { return t === "grammar"; });
    var slips = of(function (t) { return t === "slip"; });
    var missing = unread(s.jp);
    var html = topBar('<button type="button" class="we-cancel" data-close>Close</button>', "Sentence",
      '<button type="button" class="we-save" data-edit="' + esc(s.id) + '">Edit</button>') +
      '<div class="ks-card jr-big"><div class="jr-big-top"><p class="jr-jp" lang="ja">' + jpHtml(s.jp) + "</p>" + speaker(readingOf(s.jp)) + "</div>" +
      '<p class="jr-ro">' + esc(romajiOf(s.jp)) + "</p>" + (s.en ? '<p class="jr-en">' + esc(s.en) + "</p>" : "") + "</div>" +
      (slips.length ? '<p class="ks-group-head">Check</p><div class="ks-card">' + slips.map(function (p) {
        return '<div class="ks-row ks-row-sub jr-part"><span class="jr-part-jp jr-slip" lang="ja">✕ ' + esc(plainOf(p.jp)) + '</span><span class="jr-part-jp jr-fix" lang="ja">✓ ' + esc(p.fix) + '</span><span class="ks-sub">' + esc(p.note) + "</span></div>";
      }).join("") + "</div>" : "") +
      (missing.length ? '<p class="jr-warn">No reading for ' + esc(missing.join("、")) + " yet: Edit, then write it as " + esc(missing[0]) + "(よみ).</p>" : "") +
      (words.length ? '<p class="ks-group-head">Words</p><div class="ks-card">' + words.map(partRowHtml).join("") + "</div>" : "") +
      (particles.length ? '<p class="ks-group-head">Particles</p><div class="ks-card">' + particles.map(partRowHtml).join("") + "</div>" : "") +
      (grammar.length ? '<p class="ks-group-head">Grammar</p><div class="ks-card">' + grammar.map(partRowHtml).join("") + "</div>" : "") +
      '<div class="ks-card jr-actions"><button type="button" class="ks-row jr-act jr-delete" data-delete="' + esc(s.id) + '">Delete sentence</button></div>';
    openSheet(html, "jr-sent-sheet");
  }
  function partRowHtml(p) {
    var head = jpHtml(p.jp), sub = [];
    if (p.t === "verb" || p.t === "adj") {
      if (p.base && plainOf(p.base) !== plainOf(p.jp)) sub.push(plainOf(p.base) + " → " + p.note);
      else if (p.note) sub.push(p.note);
      if (p.cls) sub.push(p.cls);
    } else if (p.note) sub.push(p.t === "particle" ? p.note.replace(/^[ぁ-ゟ]+:\s*/, "") : p.note);
    var en = p.t === "particle" || p.t === "grammar" ? "" : p.en;
    return '<div class="ks-row ks-row-sub jr-part"><span class="jr-part-jp" lang="ja">' + head + "</span>" +
      (en ? '<span class="ks-val">' + esc(en) + (p.enNote ? ' <span class="jr-part-note">' + esc(p.enNote) + "</span>" : "") + "</span>" : "") +
      (sub.length ? '<span class="ks-sub">' + esc(sub.join(" · ")) + "</span>" : "") + "</div>";
  }
  function remove(id) {
    var f = findSentence(id);
    if (!f) return;
    var gone = f.d.s.splice(f.i, 1)[0], at = f.i;
    saveDay(f.d);
    closeSheet();
    refresh();
    if (shared.undoToast) shared.undoToast({ message: "Sentence deleted", onUndo: function () {
      var d = dayOf(shownDay);
      d.s.splice(Math.min(at, d.s.length), 0, gone);
      saveDay(d);
      refresh();
    } });
  }

  // The editor: a sentence changed by hand, and its English.
  var editing = null;
  function openEditor(id) {
    var f = findSentence(id);
    if (!f) return;
    editing = { id: id, old: f.s };
    openSheet(topBar('<button type="button" class="we-cancel" data-close>Cancel</button>', "Edit sentence",
      '<button type="button" class="we-save" data-edit-save>Save</button>') +
      '<form class="we-form" novalidate><div class="ks-card">' +
      '<label class="ks-row we-row jr-text-row"><span class="ks-label">Japanese</span><textarea class="we-input jr-text" lang="ja" rows="2" data-jp autofocus autocapitalize="off" autocorrect="off" spellcheck="false">' + esc(editableText(f.s.jp)) + "</textarea></label>" +
      '<label class="ks-row we-row"><span class="ks-label">English</span><input class="we-input" data-en value="' + esc(f.s.en || "") + '" placeholder="Optional" autocomplete="off"></label>' +
      '</div><p class="jr-hint">A reading for a kanji: 漢字(かんじ)</p>' +
      '<div class="ks-card jr-preview"><p class="jr-jp" lang="ja" data-preview></p></div>' +
      '<p class="jr-warn" data-unread hidden></p></form>', "word-edit-sheet jr-edit-sheet");
    previewEdit();
  }
  function editResult() {
    var ta = sheet && sheet.el.querySelector("[data-jp]");
    return ta ? sentenceFrom(ta.value, editing.old) : null;
  }
  function previewEdit() {
    if (!sheet) return;
    var r = editResult(), box = sheet.el.querySelector("[data-preview]"), warn = sheet.el.querySelector("[data-unread]");
    box.innerHTML = r ? jpHtml(r.jp) : "";
    var missing = r ? unread(r.jp) : [];
    warn.hidden = !missing.length;
    if (missing.length) warn.textContent = "No reading for " + missing.join("、") + ": write " + missing[0] + "(よみ) to add one, or leave it.";
  }
  function saveEdit() {
    var r = editResult(), f = findSentence(editing.id);
    if (!f) { closeSheet(); return; }
    if (!r) { editing = null; remove(f.s.id); return; }
    var en = (sheet.el.querySelector("[data-en]").value || "").trim();
    var same = JSON.stringify(f.s.jp) === JSON.stringify(r.jp);
    if (!same || (f.s.en || "") !== en) {
      f.d.s[f.i] = Object.assign({}, f.s, { how: "own", jp: r.jp, en: en, parts: same ? f.s.parts : r.parts });
      saveDay(f.d);
    }
    editing = null;
    closeSheet();
    refresh();
  }

  function onSheetInput(e) {
    var t = e.target;
    if (t.matches("[data-jp]")) previewEdit();
  }
  function onSheetClick(e) {
    var t = e.target, el;
    if (!t.closest) return;
    if (t.closest("[data-close]")) { editing = null; closeSheet(); return; }
    if (t.closest("[data-edit-save]")) { if (editing) saveEdit(); return; }
    if ((el = t.closest("[data-edit]"))) { openEditor(el.dataset.edit); return; }
    if ((el = t.closest("[data-delete]"))) { remove(el.dataset.delete); return; }
  }

  // ---------------------------------------------------------------------
  // Wiring
  // ---------------------------------------------------------------------
  var wired = false, fromList = false;
  function onWrite(f) {
    fit(f);
    setDraft(f.dataset.write, f.value);
    var send = f.parentNode.querySelector("[data-add]");
    if (send) send.disabled = !f.value.trim();
  }
  function wire(host) {
    host.addEventListener("input", function (e) { if (isShown() && e.target.matches && e.target.matches("[data-write]")) onWrite(e.target); });
    host.addEventListener("compositionstart", function () { composing = true; });
    host.addEventListener("compositionend", function () {
      composing = false;
      if (refreshLater) { refreshLater = false; setTimeout(refresh, 0); }
    });
    // Return is a new line, as in Messages, so a long answer can run over
    // several; the send button adds it, or ⌘Return on a keyboard -- never
    // while the keyboard is still choosing kanji (Return confirms that).
    host.addEventListener("keydown", function (e) {
      if (!isShown() || e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || composing || e.isComposing || e.keyCode === 229) return;
      if (!e.target.matches || !e.target.matches("[data-write]")) return;
      e.preventDefault();
      addWritten(e.target.dataset.write);
    });
    host.addEventListener("click", function (e) {
      if (!isShown()) return;
      var t = e.target, el;
      if (!t.closest) return;
      if ((el = t.closest("[data-add]"))) { addWritten(el.dataset.add); return; }
      if ((el = t.closest("[data-jr-count]"))) {
        try { localStorage.setItem(COUNT_KEY, el.dataset.jrCount); } catch (err) {}
        refresh();
        return;
      }
      if ((el = t.closest(".jr-sent"))) { openSentence(el.dataset.sent); return; }
      if ((el = t.closest(".jr-day"))) { fromList = true; if (R.vocab && R.vocab.showNotesPage) R.vocab.showNotesPage({ noteId: "journal-" + el.dataset.day }); return; }
      if (t.closest("#jrBack")) {
        if (fromList) { fromList = false; history.back(); }
        else if (R.vocab && R.vocab.showNotesPage) R.vocab.showNotesPage({ noteId: "journal" });
        return;
      }
      if ((el = t.closest(".jr-words-head"))) {
        wordsOpen = !wordsOpen;
        el.setAttribute("aria-expanded", String(wordsOpen));
        var list = host.querySelector("#jrWordsList");
        if (list) list.hidden = !wordsOpen;
        return;
      }
      if ((el = t.closest("[data-add-words]"))) { addWords(el); return; }
    });
  }
  function addWords(btn) {
    var fresh = entryWords(dayOf(shownDay)).map(function (p) { return p.id; }).filter(function (id) { return wordState(id) === "none"; });
    var line = hostEl.querySelector(".jr-flash");
    btn.disabled = true;
    Promise.resolve(fc.addWords ? fc.addWords(fresh) : 0).then(function (n) {
      refresh();
      var l = hostEl.querySelector(".jr-flash");
      if (l) { l.hidden = false; l.textContent = n ? "Added " + n + " word" + (n === 1 ? "" : "s") + " to Practice. They come up in Study now." : "Couldn’t add them here."; }
    }, function (err) {
      btn.disabled = false;
      if (line) { line.hidden = false; line.textContent = "Couldn’t add the words — " + ((err && err.message) || "check the connection."); }
    });
  }

  if (dataOps && dataOps.onAuthChange) {
    dataOps.onAuthChange(function () { book = null; bookKey = null; if (isShown()) refresh(); sync().then(function (fresh) { if (fresh && isShown()) refresh(); }); });
  }
  // The count changed on another device.
  document.addEventListener("raume:prefs-applied", function () { if (isShown()) refresh(); });
  window.addEventListener("online", function () { sync().then(function (fresh) { if (fresh && isShown()) refresh(); }); });

  return {
    render: render,
    leave: leave,
    // Typed Japanese read the Journal's way: raume's words with their
    // readings (a note written in Notes takes its furigana from here).
    segments: function (str) { return segmentText(String(str || ""), {}).segs; },
    __testHooks: {
      J: J, QUESTIONS: QUESTIONS, dealt: dealt, groupsOf: groupsOf, sentenceFrom: sentenceFrom, splitSentences: splitSentences, refresh: refresh,
      resegment: resegment, editableText: editableText, statePast: statePast,
      romajiOf: romajiOf, plainOf: plainOf, readingOf: readingOf, mergedParts: mergedParts, unread: unread,
      pull: pull, push: push, storeKey: storeKey, reset: function () { book = null; bookKey = null; wordMap = null; }
    }
  };
})();
