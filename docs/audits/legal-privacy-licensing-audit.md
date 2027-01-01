# Legal, privacy and licensing audit

Audited 2026-12-31 to 2027-01-01, from `ac7d19e6`, with the live site. It is meant
to be enough on its own: I have no lawyer and won't hire one. It is my reading of
the code, the laws and official sources, not a statement that raume is compliant.

Each legal point says which kind it is:

- **Obligation**: a law or licence clearly asks for it.
- **Precaution**: cheap, and sensible where the law is unclear.
- **Optional**: nice to have.

Where the law is ambiguous the text says so, and section D gives the reading I
find most reasonable, the practical risk and what to do.

How raume is run, which decides most of what follows:

- I built it for my own use, free and noncommercial. It isn't a service for
  registered users.
- There is one account, mine. Nobody else is authorised to sign in, and new
  sign-ups are off on the server.
- Nobody else has access to the Supabase project or its database. That is my
  statement as its owner; the audit didn't open the dashboard to check its members.
- The site is public, so anyone can use it as a guest. A guest has no account and
  can't reach mine. What a guest makes, problem reports included, stays in their
  browser; nothing of it is sent to me.

Two kinds of conclusion are kept apart. Sections B and F are **technical**: what
the code and the live service do, and how that was checked. Sections C, D and E
are **my reading** of laws and licences, which only an authority or a court could
settle.

## A. Executive summary

**Nothing critical was found.** Account data is closed to anyone not signed in,
sign-ups are refused by the server, and there are no analytics, ads or cookies.
No consent banner, terms of use or impact assessment looks necessary.

| # | Finding | Severity | State |
| - | ------- | -------- | ----- |
| 1 | Licence notices missing for code bundled or ported: `fsrs-rs`, `srs-kit`, `phoenix`, `iceberg-js`, Feather | High | Fixed |
| 2 | The voice behind the recordings wasn't credited in the app | High | Fixed |
| 3 | The Journal stayed readable on a device after signing out | Medium | Fixed |
| 4 | Marks, games, word edits and preferences stayed in the browser after signing out; offline, Sign Out did nothing | Medium | Fixed |
| 5 | The privacy note left out the browser's online voices, who can read the database and what signing out leaves | Medium | Fixed |
| 6 | No contact shown for privacy questions | Low | Accepted; section D says why |
| 7a | A guest's problem report had a **Send** button, though it never leaves the browser | Low | Fixed: it says **Save** |
| 7 | JLPT, JMdict and furigana credits imprecise | Low | Fixed |
| 8 | The page could connect to any Supabase project; a workflow had no permission limit | Low | Fixed |

## B. Processing inventory

| Data | Purpose | Where | Who receives it | Legal basis, if the GDPR applies | Kept | Control |
| ---- | ------- | ----- | --------------- | -------------------------------- | ---- | ------- |
| Email, password hash, sign-in records | Signing in | Supabase Auth | Supabase | Contract / providing the account, Art 6(1)(b) | Until I delete the account | Reset password; deletion in the Supabase dashboard |
| Cards, reviews, kana, streak | Scheduling study | `flashcards`, `review_logs`, `kana_*`, `flashcard_settings` | Supabase | Art 6(1)(b) | Same | Backup file; reviews are never deleted one by one |
| Games, quiz, words known | Stats | `stat_records` | Supabase | Art 6(1)(b) | Same | Backup file; reset per game |
| Use counts: screens, controls, active time, hours, device type | Seeing how I use raume | `stat_records`, kind `use` | Supabase | Legitimate interest, Art 6(1)(f) | Same | Shown in Stats; **not in the backup file** |
| Journal, class notes, books, pictures | Writing and reading | `journal_entries`, `notes` | Supabase | Art 6(1)(b); may hold sensitive content | Until deleted | Edit, delete, backup file |
| My words, tables, links, preferences | Personalising | `custom_*`, `flashcard_settings` | Supabase | Art 6(1)(b) | Until deleted | Edit, delete, backup file |
| My problem reports, signed in: text, screen name, optional screenshot, device type, window size, theme, build | Fixing bugs | `bug_reports`; on the device until sent | Supabase | Legitimate interest | Until deleted | Delete in My Reports |
| A guest's problem reports: the same fields | The guest's own list | IndexedDB `raume-bug-reports`, in that browser | Nobody: never sent, not even if they sign in later | None needed by me | Until deleted or the site's data is cleared | Delete in My Reports |
| A guest's progress, words, Journal | Using raume without an account | `localStorage`, IndexedDB | Nobody | None needed by me: I never receive it | Until the site's data is cleared | Backup file; clear the site's data |
| Visitors' IP addresses | Security, by GitHub | GitHub's logs | GitHub | GitHub's own; see C | Not stated by GitHub | GitHub |
| A word with no recording, spoken aloud | Pronunciation | The browser's voice | Possibly the browser's maker | A feature I ask for with a tap | Unknown | Only recorded words avoid it |

**Problem reports can hold personal information:** the text is free, the screen name
may include a note's title, and a screenshot shows whatever it shows. Without a
login, `saveReport` in `js/bug-reports.js` writes only to the browser, and the
table refuses a row without a signed-in owner (`supabase/schema.sql`).

Checked in the code: a guest makes no request beyond the site's own files (except
that voice); the service worker never caches Supabase traffic (`sw.js`, the
`fetch` handler returns on another origin); use counts are gathered only signed
in and on the deployed site (`js/flashcards/use-counts.js`).

## C. GDPR assessment

**Does it apply?**

The personal-use exemption covers **my own use of my own account**. It doesn't
cover the public website as a whole, so each part is taken on its own:

- **My own account: most likely not.** See question 1 in section D.
- **Guests: nothing to apply it to on my side.** What they make never reaches me.
- **Visitors' IP addresses: GitHub's responsibility, most likely.** See question 3.
- **Ko-fi supporters: yes, probably, if there are any.** See question 2.

**What holds with a single account, whatever the answer above:**

- **Visitors' rules:** storing things on a guest's device falls under art. 399 of
  the Polish Electronic Communications Law, which doesn't depend on accounts or on
  personal data. Its exception covers what raume stores (section D).
- **Licences:** credits and share-alike terms apply to a public site, however
  few people use it.
- **If the exemption didn't apply to some of it,** I would be its controller, with
  the duties below: telling people, answering requests, keeping it secure, and
  reporting a breach to UODO within 72 hours where it puts people at risk.

If the GDPR did apply, this is where raume stands:

| Article | Finding |
| ------- | ------- |
| 5 Principles | Minimal data. Free text is only what I write. Use counts are the one optional set. No retention limit: accounts last until deleted |
| 6, 7 Legal basis | Consent isn't the right basis for any of it, so there's nothing to withdraw |
| 9 Special categories | No field asks for any. A diary can hold some, so it's treated as sensitive in F |
| 12–13 Information | Help › About › Privacy, readable before signing in. It covers place, access, sign-out and clearing a guest's data, problem reports included. It leaves out deleting the account and access records, both set out here, since the only account is mine. It lacks a contact, legal bases and the right to complain to UODO, which a controller's notice would need |
| 15, 20 Access, portability | Back up & restore writes every account table as JSON, less the use counts |
| 16 Rectification | Everything I write can be edited. The email changes only in the dashboard |
| 17 Erasure | No button in the app. Deleting the user in the Supabase dashboard removes the rows of all 11 tables: each `user_id` is `on delete cascade` in `supabase/schema.sql`. Raume puts no files in Supabase Storage. Backup files I saved are mine to delete |
| 18, 21 Restriction, objection | The only account is mine |
| 25, 32 By design, security | Owner-only rows, closed sign-ups, strict content policy. See F |
| 28 Processor | Supabase's data processing addendum is part of its terms; no separate signature |
| 30 Records | Not needed for my own data. Section B would serve |
| 33 Breach | If a breach happened: change my password and the project's keys |
| 35 Impact assessment | Not needed as I read it: one person, no large scale, no profiling with effects, no monitoring of the public |
| 37 Data protection officer | Not required |
| 44–49 Transfers | The database is in the EU: its address belongs to Amazon's Ireland region (`eu-west-1`). Supabase contracts from Singapore, with US support and mostly US subprocessors, so access from outside the EEA is possible; its addendum relies on standard contractual clauses |

**Supabase, as published:** no automatic backups on the Free plan, API and
database logs for a day, sign-in audit logs for 24 hours, and a pause after a
week of low activity. Which plan the project is on is only visible in the
dashboard.

## D. Open legal questions, and documents

Four questions have no official answer that fits raume. None needs my home address
or personal contact details published.

### 1. Is my own account outside the GDPR?

- **Rules:** art. 2(2)(c) leaves out a person's purely personal activity; recital
  18 adds "no connection to a professional or commercial activity".
- **Most reasonable reading: yes.** A study record and diary kept for myself are
  personal. Having one account isn't the reason: the purpose is, and that nothing
  is published. *Lindqvist* and *Ryneš* lost the exemption by publishing to
  everyone and by filming a public street. Ireland's regulator puts it the same
  way: exempt unless used professionally or
  [made publicly available](https://dataprotection.ie/en/faqs/general/what-household-exemption).
- **Unclear:** nothing found covers a diary kept behind a public app. Notes may name
  other people, which the exemption allows while they stay private.
- **Risk: very low.**
- **Do:** keep sign-ups closed; never publish notes or a Journal that name people.
  No further paperwork.

### 2. Does the Ko-fi link make me a service provider?

- **Rules:** art. 5 of the [e-services act](https://eli.gov.pl/api/acts/DU/2024/1513/text.html)
  makes a provider show an electronic address, a name and a home address; art. 23
  sets a fine for leaving them out. Art. 2(6) defines a provider as someone who
  offers such services while carrying on, *even on the side*, a gainful or
  professional activity. The 2026 amendment, in force since 6 November, changes
  none of the three.
- **Most reasonable reading: no.** The act carries out Directive 2000/31, whose
  services "must represent an economic activity"
  ([*McFadden*](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62014CJ0484), 40).
  raume sells nothing, shows no ads, and a donation unlocks nothing.
- **Against it:** "even on the side" is broad, and a free service can count when
  someone else pays for it
  ([*Papasavvas*](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62013CJ0291), on
  advertising). No official source found says where voluntary donations fall, so
  this stays **ambiguous**.
- **Risk: low.** The penalty is a petty-offence fine, and the searches turned up no
  case against a free hobby site. That isn't proof there is none.
- **Do:** keep the link, give nothing in return for it, and don't publish an
  address. **The lowest-risk choice is removing the link:** it takes away the main
  argument, at the cost of the donations. An email alias would be partial cover
  only, since art. 5 also wants the home address.
- **Ask again if** raume gets ads, perks, paid features or a steady income.

**If someone does donate,** two things are firmer than the question above:

- **Their data, likely an obligation.** [Ko-fi's policy](https://more.ko-fi.com/privacy)
  says creators receive a supporter's name and email and are controllers of them
  in their own right. Leave it in Ko-fi, use it only to say thanks, and delete it
  if asked.
- **Tax.** Outside this audit, and only read about second-hand:
  [reported rulings](https://kpmg.com/pl/pl/wiedza/podatki/wiecej-pewnosci-podatkowej-dla-tworcow-internetowych-blog-podatkowy.html)
  treat a named donor's payment as a gift and an anonymous one as taxable income.
  Keep a list of what comes in, and check podatki.gov.pl before filing.

### 3. Am I responsible, with GitHub, for its visitor logs?

- **Rules:** arts. 4(7) and 26: joint controllers decide the purposes and means
  together.
- **Most reasonable reading: no.** GitHub logs IP addresses
  [for its own security](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages).
  In [*Wirtschaftsakademie*](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62016CJ0210)
  the page owner was jointly responsible because it set the parameters of visitor
  statistics for its own promotion (36, 39), while merely using a platform isn't
  enough (35). In [*Fashion ID*](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62017CJ0040)
  the site gained commercially (80). I set nothing, receive nothing and gain nothing.
- **Against it:** access to the data isn't needed for joint responsibility, and
  choosing GitHub is what makes the log happen.
- **Risk: very low.**
- **Do:** keep the Hosting line in Help, which already tells visitors. Nothing else.

### 4. Does storing things in a guest's browser need consent?

- **Rules:** [art. 399](https://eli.gov.pl/api/acts/DU/2024/1221/text.html/dzial%3DVII/rozdzial%3D5/art%3D399)
  of the Electronic Communications Law asks for information and consent, except
  where storing is necessary for a service the user asked for (399(3)). It applies
  whether or not the data is personal.
- **Most reasonable reading: no consent needed.** Progress, settings, the login and
  offline files are the service. Use counts are kept only when signed in.
- **Risk: very low.**
- **Do:** no banner. Adding analytics or ads would change the answer.

### Documents

| Document | Kind | State |
| -------- | ---- | ----- |
| Third-party credits | **Obligation** of those licences | Complete with this audit's fixes |
| Privacy note | **Precaution**: no clear duty while guests' data never reaches me | Help › About, matched to the code |
| Cookie or storage banner | Not needed (question 4) | None |
| Terms of use, provider's address | Not needed on the reading in question 2 | None; my name is in `NOTICE` |
| Software and content licences | **Optional** | `LICENSE.md`, `LICENSE-CONTENT.md` |
| Impact assessment, data protection officer, accessibility statement, trader information | Not needed | None |

Consumer law needs a trader; the European Accessibility Act needs a consumer
service, and exempts microenterprises. The Digital Omnibus proposal
(2025/0360(COD)) would change some storage rules but isn't law.

## E. Licensing matrix

| Component | Licence | Asks for | State |
| --------- | ------- | -------- | ----- |
| raume's code | PolyForm Noncommercial 1.0.0 | Terms and the Required Notice travel with it | OK. Source-available, not "open source" |
| raume's content | CC BY-NC-SA 4.0 | Credit, noncommercial, share alike | OK |
| Name, wordmark, logo | Reserved | | OK. Not a registered trade mark claim |
| `vendor/ts-fsrs.js` 6.0.1, with srs-kit 1.0.1 | MIT, BSD-3-Clause | Both notices | **Fixed**: srs-kit's was missing |
| `vendor/supabase.js` 2.120.0, with phoenix and iceberg-js | MIT | All three notices | **Fixed**: two were missing |
| Fit to my reviews, ported from fsrs-rs | BSD-3-Clause | Notice in the source | **Fixed**: none was there |
| Icons, from Lucide and Feather | ISC, MIT | Both notices | **Fixed**: Feather's was missing |
| Inter | SIL OFL 1.1 | Licence shipped | OK, file unmodified |
| Stroke order, KanjiVG | CC BY-SA 3.0 | Credit, changes, share alike | OK, its own files |
| `data/kanji-readings.js`, JMdict via JmdictFurigana | CC BY-SA 4.0 | Credit in the app with a link; a routine for updating | Credit OK, link now goes to the licence. Update routine: open, below |
| `data/word-readings.js` | My own, checked against JmdictFurigana | Credit, to be safe | **Fixed**: named in `NOTICE` |
| `data/pitch-accents.js`, Kanjium | CC BY-SA 4.0 | Credit, share alike | OK |
| JLPT lists, Jonathan Waller | CC BY, no version stated | Credit | **Fixed**: 4.0 had been assumed |
| JLPT editions: open-anki-jlpt-decks, yomitan-jlpt-vocab | MIT; CC BY-SA 4.0 | Notice; credit | **Fixed**: the second one's licence is now named. Only a word's level number was taken from it |
| Recordings, VOICEVOX:四国めたん | VOICEVOX's and the voice library's terms | Credit where users can find it; terms passed on; no harmful, political or religious use | **Fixed**: now in Help › About, terms in `NOTICE` |
| Tatoeba | CC BY 2.0 FR | Author named if text is reused | OK: 17 records of ids, usernames and licence, no text |
| OJAD, Wiktionary | Study use; CC BY-SA 4.0 | | OK: used to confirm facts |
| Books and class material | Their publishers' | | Not in the repository. Kept only in my account |

**Do they fit together?** Yes. Each share-alike dataset keeps its own file and
licence beside mine, which Creative Commons treats as a collection. MIT, ISC, BSD
and OFL allow noncommercial projects. A word's JLPT level is a single number
inside my own table; treating it as a fact with credit is my reading, not a
settled point. Database rights: the CC 4.0 licences cover them, the 3.0 and
unversioned ones less clearly.

**JMdict's updating clause.** EDRDG asks sites that use its files to have a way of
updating them. `data/kanji-readings.js` is a small fixed extract, and no exception
is written for that. Comparing it with a new release once a year would answer it.

## F. Security and privacy findings

### What holds

- **Row access:** every table has row-level security with one owner-only policy.
  Asked live without signing in, all 11 returned zero rows.
- **Sign-ups:** the live server reports them disabled, with email the only
  method.
- **Secrets:** none in the files or the history. The one key there is the public
  one, meant to be seen.
- **Content policy:** scripts only from the site, no inline code or styles.
- **Notes:** pasted and uploaded HTML goes through an allowlist, or into a frame
  where no script can run.
- **Dependencies:** `npm audit` finds nothing. The browser loads no outside
  script.
- **Deploys:** the Pages workflow has the least permissions it needs.

### Findings

| # | Severity | Evidence | Impact | Correction |
| - | -------- | -------- | ------ | ---------- |
| 3 | Medium | `js/journal.js` kept `raume-journal-v1:<account>` after signing out, while notes and cards were removed | Anyone using that browser later could read the diary from its storage | **Fixed**: signing out removes it, except days still waiting to sync. Tested in `scripts/sync-test.js` |
| 4 | Medium | After signing out, `raume-kanji-known`, `raume-puzzle-runs`, `raume-quiz-answers`, `raume-word-edits`, `raume-table-custom`, the synced preferences and my words stayed in the browser. Offline, supabase-js kept the login, so Sign Out did nothing | Anyone using that browser later could see them | **Fixed** (`js/flashcards/data-ops.js`, `leaveDevice`), offline too. What stays, and who can read it, is set out below |
| 5 | Medium | `js/shared.js` could pick Google's voice in Chrome, which works online | A word of mine would leave the device while the note said it stays | **Fixed**: a voice on the device always comes first, and the note says so of the rest |
| 8 | Low | `connect-src https://*.supabase.co` in `index.html`; no `permissions` in `generate-audio.yml` | Wider than needed if something else went wrong | **Fixed**: this project only; read-only |
| 9 | Low | All my sites under `xxvazquez.github.io` share one browser storage, whatever their path | A flaw in another one, opened in the same browser, could read raume's login and data | **Accepted**, below |
| 10 | Low | Uploaded HTML notes may load pictures, fonts and styles from the web (`notes-frame.html`) | Opening one can tell that server my IP address and when | **Accepted**, below |
| 11 | Low | The sign-in stays in `localStorage`, the usual way for a static site | Readable by any script that got in | Accepted: the content policy is the guard |
| 12 | Maintenance | Workflow actions and the voice engine image follow tags, not exact versions | See below | **Optional** |

### What signing out leaves

Signing out is **not** a full wipe by itself. It sends what it can first; if
something still has no copy in the account, raume lists it and asks: **Keep in
This Browser** or **Delete and Sign Out**.

| What | After signing out | Where |
| ---- | ----------------- | ----- |
| Login, synced cards, reviews, Journal days, notes, words, games, marks, names, links, settings | Removed | |
| Unsynced reviews, Journal days, notes, words | Kept or deleted, as chosen | `raume-flashcards-parked-…`, `raume-kana-parked-…`, `raume-journal-v1:…`, `raume-custom-vocab-outbox-v1`, IndexedDB `raume-notes` |
| Unsynced games, marks, names, links; Journal drafts; a paused game | Kept or deleted, as chosen | `raume-kept-<account>` |
| Unsent problem reports | Kept or deleted, asked first | IndexedDB `raume-bug-reports` |
| Use counts not sent yet | Kept, unless deleted | `raume-use` |
| A guest's own cards and Journal | Kept: they aren't the account's | Guest keys |
| Backup files, printed pages | Untouched | Wherever I saved them |

- **Who can read what's kept:** raume no longer shows it, in guest mode either,
  but it isn't encrypted. Anyone using that browser profile can find it with the
  browser's own tools, and so could another page on the same address. It stays
  until I sign in there again or clear the site's data.
- **Why Keep is offered at all:** deleting by default would lose work with no
  other copy. On a browser that isn't mine, **Delete** is the right answer.
- **A login that ends by itself** (signed out on another device, for example)
  can't ask, so it keeps what may not have synced, and the sign-in screen says so.
- **Offline** the server isn't told, so that login stays valid there, but its
  only copy has left the browser.

### Guest and account

| | Signing in from guest | After signing out |
| --- | --- | --- |
| Flashcards, Journal days | Stay with the guest | The guest's own, as they were |
| Own words | Copied up | The guest keeps its copy |
| Table names, word edits, games, marks, Journal drafts | Move to the account; on a clash the account's name wins, and for a word edit the newer one | Gone from guest mode: they're the account's now |
| Kana progress | Copied up once, if the account has none | The guest keeps its copy |

Nothing of the account's shows in guest mode. That was wrong before this audit:
unsynced names, games and drafts did. Help now says what moves.

### Shared storage, notes and build tools

- **Shared address: a real risk, small today.** Of my other live sites, one
  shares it now. It loads no outside script, only a web font's stylesheet, and
  nothing in its code looks for raume's keys. An attacker would need a flaw in
  that site. **No change needed before release**; keep outside scripts off those
  sites. A domain of its own would end the risk, but start raume's storage afresh.
- **Pictures in uploaded notes: a small privacy leak, to myself only.** No script
  can run, no address of the page is sent, and only I can add a note. Notes
  written in raume, and everything a guest sees, load nothing from outside.
  **No change needed**; only upload HTML I trust.
- **Unpinned build tools: maintenance, not a present flaw.** Every npm package is
  locked to an exact version and checksum (`npm ci`). What follows a tag is
  GitHub's own actions, and a voice engine run by hand that can't write to the
  repository. Pinning them to commits is tidier, not urgent.

### Who can read what is stored

- **Only I have access**, in two ways. In raume, signed in, and straight in the
  database as the project's owner: the dashboard connects as `postgres`, which
  [bypasses row-level security](https://supabase.com/docs/guides/database/postgres/roles),
  and the secret key does too. So the policies don't limit me there. All of it is
  my own data.
- **No one else can read the Journal through Supabase as a user:** not signed in,
  every table returned nothing, and no one else can sign up.
- **Supabase, the host, holds it without end-to-end encryption.** That is a
  technical fact of hosting; I have no sign that anyone there reads it, and its
  addendum limits it to running the service.
- **Direct reads in the database: no record found.** `supabase/schema.sql` sets
  none up; [pgAudit](https://supabase.com/docs/guides/database/extensions/pgaudit)
  has to be switched on, and
  [platform audit logs](https://supabase.com/docs/guides/security/platform-audit-logs)
  are for Team and Enterprise plans. The dashboard wasn't opened. The privacy
  note says nothing about monitoring or logging, so it claims neither.

### A contact for privacy questions

**None is shown, and none is clearly required** (section D). My private address
isn't in the app, the repository or its history, which uses GitHub's no-reply
address. **Optional**, if I ever want one: an alias that forwards to me, a separate
mailbox, or GitHub issues (public, off now).

## G. Remediation plan

| Level | Item |
| ----- | ---- |
| Critical | None |
| High | Findings 1 and 2, fixed |
| Medium | 3, 4 and 5, fixed |
| Low | 7, 7a and 8, fixed. 6, 9, 10 and 11, accepted |

To keep it that way:

- **Obligations:** keep the credits with anything bundled or copied; if anyone
  donates, treat their details as section D says.
- **Precautions:** sign-ups stay closed; no outside scripts on my other sites under
  the same address; nothing given in return for donations; update the privacy note
  with any feature that sends or stores something new.
- **Optional:** compare the JMdict extract once a year; pin the build tools; a
  contact alias.

## H. Release readiness

**Ready to merge with documented limitations.**

- **Technical: no blocking defect found.** Row access, closed sign-ups, the
  content policy, sign-out and guest separation behaved as described, as far as
  the table below shows.
- **Legal: no clear breach found, which isn't a statement of compliance.** Four
  points rest on my reading of unclear law (section D), each with low or very low
  risk. None comes from this change.
- **After deploying, one check only I can do:** sign out and back in once on my
  real account.
- **If the browser's storage is full** while signing out with Keep, the unsynced
  names, games and drafts stay where guest mode shows them rather than being lost.
- **If anyone else ever got an account,** this assessment would no longer hold.

### How it was tested

| Against | What | When | Result |
| ------- | ---- | ---- | ------ |
| In-memory account (`scripts/sync-test.js`) | Sync, offline, sign-out with Keep and Delete, two windows, drafts, guest's view, rejoining | Final code | Passed |
| Simulated page (`scripts/smoke-test.js`), validators, offline worker, sentence checks | The whole app | Final code (`2f89b8ff`) joined with `main` at `a79c6e94` | Passed |
| Chromium, real content policy | raume's own Supabase project reachable; another project, another site, an outside script, an outside image and an inline script all blocked | Before the last privacy note and report button; the policy is unchanged since | Passed |
| Mock server, real sign-in library, Chromium | Guest use, sign-in, sign-out, reload, offline, Keep, Delete, a revoked login, an expired login offline; phone and desktop widths | Before the two last sign-out fixes, for two windows and full storage | Passed; not repeated by hand |
| **Real Supabase**, not signed in | Sign-ups off; made-up logins refused (400, 403); all 11 tables return nothing | During the audit; the server wasn't changed | Passed |
| **Real Supabase**, my own login, reading only | Password login accepted, one-hour tokens, every table readable for my rows and none for anyone else's, nothing waiting to sync | During the audit, on `main`'s code | Passed |

- **One check fails now and then:** an earlier full run stopped on "known words come
  last", when an arroword used words I know. `main` alone fails it with the same
  seed, so it isn't part of this work. The final run passed it.
- **After the final code** only this report changed.

**Not verified:**

- Signing out with Keep while the browser's storage is full: read in the code, no
  test makes it happen.
- Signing out of, or in to, the real account with this code. Doing it would have
  ended my login on every device.
- That signing out ends the other devices' logins: Supabase documents it as the
  default, and the library asks for it; not tried live.
- Safari, iPhone and iPad.
- Isolation between two accounts: there is no second one to try it with. The
  policies in `supabase/schema.sql` were read, and the live tables are assumed
  to match.
- Dashboard-only facts: plan, password rules, redirect addresses, project members
  and any logging switched on there.
- Waller's site was down; an archived copy of his terms was read.
- The recordings' voice: the files don't name it. The commit that added them says
  Shikoku Metan, Normal; the script's default is style 2, which
  [VOICEVOX's own list](https://github.com/VOICEVOX/voicevox_vvm) gives as 四国めたん
  ノーマル, with the credit `VOICEVOX:四国めたん` raume shows.

## Sources

- **Law:** [GDPR](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32016R0679) ·
  [Polish Electronic Communications Law, art. 399](https://eli.gov.pl/api/acts/DU/2024/1221/text.html/dzial%3DVII/rozdzial%3D5/art%3D399) ·
  [e-services act](https://eli.gov.pl/api/acts/DU/2024/1513/text.html), [2026 amendment](https://eli.gov.pl/eli/DU/2026/1296) ·
  [Directive 2000/31](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32000L0031) ·
  [Accessibility Act](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32019L0882) ·
  [UODO's impact assessment list](https://eli.gov.pl/api/acts/MP/2019/666/text/I/M20190666.pdf)
- **Cases:** [Lindqvist](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62001CJ0101) ·
  [Ryneš](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62013CJ0212) ·
  [Wirtschaftsakademie](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62016CJ0210) ·
  [Fashion ID](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62017CJ0040) ·
  [McFadden](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62014CJ0484) ·
  [Papasavvas](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62013CJ0291)
- **Guidance:** [Irish regulator on personal use](https://dataprotection.ie/en/faqs/general/what-household-exemption) ·
  [EDPB 07/2020](https://www.edpb.europa.eu/system/files/documents/2023-10/EDPB_guidelines_202007_controllerprocessor_final_en.pdf) ·
  [EDPB 2/2023](https://www.edpb.europa.eu/system/files/2024-10/edpb_guidelines_202302_technical_scope_art_53_eprivacydirective_v2_en_0.pdf) ·
  [WP194](https://ec.europa.eu/justice/article-29/documentation/opinion-recommendation/files/2012/wp194_en.pdf)
- **Providers:** [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) ·
  [Supabase addendum](https://supabase.com/legal/customer-resources/data-processing-addendum),
  [subprocessors](https://supabase.com/legal/subprocessor-list/December-30-2026.pdf),
  [plans](https://supabase.com/pricing), [deleting users](https://supabase.com/docs/guides/auth/managing-user-data)
- **Licences:** [EDRDG](https://www.edrdg.org/edrdg/licence.html) · [KanjiVG](https://kanjivg.tagaini.net) ·
  [Kanjium](https://github.com/mifunetoshiro/kanjium) · [VOICEVOX](https://voicevox.hiroshiba.jp/term/) ·
  [voice library](https://zunko.jp/con_ongen_kiyaku.html) · [Lucide](https://github.com/lucide-icons/lucide/blob/main/LICENSE) ·
  [fsrs-rs](https://github.com/open-spaced-repetition/fsrs-rs/blob/main/LICENSE) ·
  [PolyForm](https://polyformproject.org/licenses/noncommercial/1.0.0)
