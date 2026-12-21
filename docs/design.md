# Design

raume follows Apple's design philosophy (clarity, deference, depth,
consistency, simplicity, precision) in five rules every screen keeps:

1. **The Japanese is the content; everything else recedes.** Neutral Mist
   surfaces, the words carry the hierarchy. No illustrations anywhere --
   no drawings, mascots, scenes or picture cards; meaning comes from the
   Japanese, text, tiles, the icon library's line glyphs and small UI
   diagrams made of the app's own pieces.
2. **One structure per kind of thing.** A list is an inset-grouped list of
   44pt rows; a choice opens a sheet; depth is a pushed screen with
   "‹ back"; every study activity (review, kana, games, puzzles) is a focus
   mode: the activity and one toolbar row, navigation chrome out of the way.
3. **Colour has three jobs.** The section tint for where I am and what I
   can act on; `--right` / `--wrong` for right and wrong, always with
   ✓ / ✕; `--particle` lavender for grammar. Everything else is neutral.
4. **One type ramp, one motion vocabulary.** The `--fs-*` / `--game-*`
   tokens, the `--dur-*` / `--ease-*` motion ramp; motion only to explain a
   change of state.
5. **Easy to use by touch, at a glance.** 44pt hit areas; state never by
   colour alone.

Section colours and the Practice segmented control stay as they are.
Changes are incremental: the existing tokens used consistently, no broad
redesigns. The materials today are the iOS 26 generation's -- a grey
grouped ground, white borderless cards sitting directly on it (a list
card 14px, `--radius-list`; a content card 20px, `--radius-card`), hairlines between rows (inset at the text, running to the
card's trailing edge; an open table's title, header and row lines share one
inset, so they start and stop together; a highlighted row, such as the
current crossword clue, hides the hairlines on both sides so it reads as one
band, and hover in such a list is a neutral grey, never the highlight's
colour), rounded rectangle controls, and floating chrome (the sticky
search band, sheets, ⋯ menus) in translucent glass. Calm, not washed out.
This note records the rules so they stay consistent; it is the single
source for the system, and the sections below cover each part of it.

**The one list.** Every inset-grouped list in raume -- the Vocabulary and
Kanji homes, Settings, Help, the Puzzles / Games setups,
Customise, Notes, the Dashboard's Stats link and every sheet -- is drawn
from one set of tokens in `:root`, so a list anywhere matches every other:

| Part                   | Token                                   | Value              |
| ---------------------- | --------------------------------------- | ------------------ |
| Card corner            | `--radius-list`                         | 14px               |
| Row height             | `--row-h`                               | 44px               |
| Row with a second line | `--row-h-sub`                           | 56px               |
| Leading / trailing     | `--row-pad`                             | 16px               |
| Row title / subtitle   | `--fs-row` / `--fs-row-sub`             | 15px / 13px        |
| Their line heights     | `--lh-row` / `--lh-row-sub`             | 20px / 17px        |
| Tile, gap to its title | `--row-tile` / `--row-gap`              | 28px / 12px        |
| Hairline inset         | `--row-pad`, or `--row-inset` past a tile | 16px / 56px      |
| Hairline               | a 1px `--row-line` border, never a fill | 1px                |
| Group header           | `--fs-list-head`, `--list-head-gap`     | 13px grey, 6px above its card |
| Between groups         | `--list-gap`                            | 22px               |
| Between content cards  | `--card-gap`                            | 16px               |
| Highlighted row        | `--row-hover` / `--row-press` fill      | hairlines beside it hidden |

A row's text sits on whole-pixel line heights and every hairline is a
border, so a row that still lands between pixels (furigana, a ring)
never loses its line.

New lists use the shared classes -- `.list-head` over a `.list` card of
`.list-row` rows, `.list-tile` leading a row, `.list-value` or a switch
trailing it, `.list-chev` for a row that pushes, `.list-foot` under the card.
An action on a list's words is an action row (`.set-row.set-action`) in its
own card under the list, never a word inside a row. Older lists keep their own class names but draw
every value from the same tokens. Every group header, whatever its class
(a Vocabulary category, a sheet's group, the Dashboard's Details, a clue
list), is one selector list in `css/site.css` for its size, colour and
spacing; a header inside a sheet, panel or card keeps only its own offset. A content card (a Dashboard or Stats
card, a Customise form card, the Kana tab's study card) keeps
`--radius-card` and pads its content with `--card-pad`, the rows' own
inset, so every left edge lines up; content cards stand `--card-gap` apart
(a Dashboard, Stats, a written note's parts). A study activity's one centred card
-- the review card, its wrap-up, Listening's card, a game's finish, ended,
round-break and pause card -- shares one inset of its own: 15px (20 under)
on a phone, 24 / 22 between, 28 / 26 past 700px. Frames round a grid (the
kana chart, a crossword) and bands (the current clue) keep their own. A
screen's one action is `.fc-btn-block`: 40pt, as wide as its word; every
`.fc-btn-primary` carries it.

## Type

**Dynamic Type.** On an iPhone or iPad the type follows the system text size,
as an iOS app's does: `js/theme-init.js` reads WebKit's `-apple-system-body`
(17px at the default size) and sets `--dt` = its size ÷ 17, held between .88
and 1.35 — the accessibility sizes stop at 1.35, as an iOS app's bars do, so
44px rows and rounded rectangle controls still hold their text. Every `--fs-*` and `--game-*` token,
category headers and the
reference rows' shared first-line geometry (`--row-top` / `--l1` /
`--en-lh`) are `× var(--dt)`, so word, speaker, English and row icons stay on
one line at any size; furigana (`.5em`, half the word as print sets ruby, 10px floor) follows its word. `--dt` lives in a
constructed stylesheet (no `style` attribute), is re-read on returning to
the app, is 1 everywhere else, and is pinned to 1 in print. Tab-bar labels
and fixed glyphs keep their size, as iOS's do.

- **The logo** (`brand/`): the raume mark -- Fuji, the sun, a cloud and a
  wave in the Mist pastels -- with the `raume` wordmark. The horizontal
  lockup tops the desktop / iPad landscape sidebar and the iPad portrait
  masthead, its wordmark as tall as the section names beside it: 36px by the
  bar's 15px names, 32px by the sidebar's 13px ones. The wordmark stands about a
  third of the mark's height clear of it (its own x-height), in every copy.
  The sidebar's hide glyph sits centred on the wordmark's letters, its edge on
  the rows' trailing glyph column. Every printed page and Save as PDF worksheet is
  headed by its print copy: the same shapes in pale greys (#bdbdbd to #e6e6e6)
  with the wordmark in paper's #1b1b1b, so it takes little ink and no colour.
  The vertical one (`.brand-lockup`, 96px) sits at the foot of
  Help's About raume over the version and over the sign-in screen and sheet; the phone has
  no wordmark row. Its letters are the logo sheet's own ink: #282b35 in light,
  #fbfcfe in dark (the dark copies vanish on a white preview -- by design). The mark alone on
  white is the home-screen icon and favicon (`brand/logo.png` → `icons/`). It is
  the brand mark, the one picture in raume; nothing else borrows from it.
- **Inter** is everything else. Both are self-hosted (SIL OFL); there is no
  external font runtime.
- **Japanese** (any `[lang="ja"]`) uses the system's Japanese face through
  `--font-jp` — Noto on Android, Hiragino on Apple, Yu Gothic / Meiryo on
  Windows — never Inter's fallback, so kanji keep Japanese glyph shapes.
  `--font-ui` names the same faces right after Inter, so Japanese typed in a
  field or sitting in an interface line matches the tables. Never
  `-apple-system` between them: its Japanese is narrower on iPhone and lighter
  on a Mac. Text that mixes the two (a note as I read it, the word panel's
  notes) uses `--font-ui` too, so its English stays in Inter, and so does
  every field marked Japanese: its placeholder ("Kana") and romaji on the
  way to kana read in Inter, the kana in the Japanese face.
- Buttons and fields inherit that face (browsers default them to Arial);
  code and keys use `--font-mono` (Menlo, then the Japanese face). A note's
  sealed frame names the same stack, so a note that brings no styles of its
  own still reads in Inter. No serif anywhere, not even an italic glyph.
- Hierarchy comes from size, spacing, position, and colour first; weight is
  one step of the ramp, not decoration. 400 for reading text, 500 for a
  genuinely active or labelled state, 600 for screen, toolbar and sheet
  titles, the selected segment and grammatical particles (a card's own
  title stays 15px / 500: it labels the card, see the list type scale). One type scale, restrained and never
  gigantic, on a few steps far enough apart to read as hierarchy -- 10 ·
  11 · 12 · 13 · 15 · 17 · 19 · 22 · 28, then display sizes; a half-pixel
  step reads as a mistake, so every token lands on one (`--fs-*` tokens:
  `--fs-furigana` 11 (furigana and readings) · `--fs-caption` 12, with
  `--fs-micro` and `--fs-romaji` on it · `--fs-small` 13, with
  `--fs-english` (an English gloss under a Japanese line) on it ·
  `--fs-body` 15, with `--fs-nav` (a bar's words) and `--fs-subhead` /
  `--fs-row` on it -- a row, a button and a word row's meaning are one
  size · `--fs-card-heading` 17 (one step above a row title: every
  toolbar and sheet title) · `--fs-jp` 17 (a Japanese word or line,
  in every row and note) · `--fs-jp-lg` 19 (a Japanese word set one step
  up) · `--fs-tab-label`
  10 (a label under a glyph: the phone tab bar and the tablet masthead) ·
  `--fs-section-title` 19 (also every **stat figure** -- a counted value
  with its label under or beside it: Stats tiles and word cards, the
  Kana tab's count, a puzzle's Stats, Match's pace and its ring, the
  wrap-up -- at 500 in tabular figures, one shared rule; ink on a mixed
  screen, a hue only where the whole screen is one thing (a style's
  Stats, the Kana tab) or the figure warns; a figure in one of a card's
  named rows -- JLPT levels, Hiragana / Katakana, Reading speed, What I
  practised -- drops to the row's 15px, the bars carrying the
  comparison) · `--fs-overview` 22 (Stats' three overview figures, the
  journey, the one step above a stat figure: 500, tabular, on `--dt`
  as every token, the "/total" 13px `--faint` beside it, wrapping under
  it rather than overflow a 375px column); a
  game card's one result is 46px 600 on every finish, ended, round-break
  and pause card) · `--fs-page-title` 22 (every screen's title wider
  than a phone, 600) — each `calc(N px * var(--dt))`, see Dynamic
  Type below) is shared by the reference and Flashcards
  sides — a size that
  duplicates a token is written as the token. Labels are **sentence case**,
  everywhere — no ALL-CAPS labels at all (the masthead is the wordmark alone).
  Deliberate literal sizes
  remain only where a token would be wrong: the prompt and kana glyphs on the
  review card, the verdict badge (a test reads its declared size) and tiny
  chips. The sole exception is a **particle** (`.particle`,
  600 + `--particle` lavender): a grammar signal that needs to jump out of a
  sentence at a glance, and colour alone wasn't enough against Japanese text;
  full bold (700) read too heavy, so it sits at the same weight as a title.
  It holds everywhere, with no exception -- tables, cards, games, the
  Journal, written notes and print. Bold I type in a note is 600 too,
  in written and older lesson notes alike, and so is the editor's **B**.
  A set phrase stored as plain text
  (そうですか, いいですね, a class row) or my own writing (楽しかったよ,
  そうだね) still shows its closing か / ね / よ as a particle (`render.js`
  `finalParticles`).
- An **English → Japanese** (kana / kanji) card swaps the answer line for the
  writing pad: a row of 36px `--group-ground` squares, one per character (the one being written
  ringed in the section tone, finished ones filled in Japanese type), over
  Write it's square pad — no outline, a little larger (340px) since it's
  meant for a tablet and pen — then "2 of 3" and Undo / Show answer as
  white rounded buttons. Its reveal is the usual verdict: what was written as the
  answer (in the Japanese face), one grey line for how it went, the other
  spelling (the word with its kanji, or the reading) under it.
- A review or kana drill is a focus mode under the games' one toolbar row
  (`shared.studyBarHtml`): "‹ Review" / "‹ Kana" (ends the session), the
  count "1 / 14" in `--muted`, ⋯ with End session and Help (Help at
  Reviewing; its ‹ Practice returns to the same card), on the ground above the card and as wide as
  it. With Settings › Timer › Time per card (or per kana) on, a 2px line in
  `--tint` hangs just under the row and drains leftward, linear, with no
  track (a track would read as a second progress bar) and no numbers; it's
  out of the flow, so it never moves the card, and it disappears once the
  card is answered. On the card the prompt is the anchor — Japanese at
  `--game-word` (30px), English or romaji at `--game-prompt` (19px), the
  largest text on the card, with no direction label above it
  at all; only a written card, which has no field, says "Write it in
  kana / kanji" in a grey line over the pad. The answer line ends in the
  Check arrow — a 32px circle in the primary button's colours (pastel
  section wash, arrow in the deep tint; the small controls' height),
  Messages' send, the same button as Word chain's Answer — and pads both sides by its width so the typed text stays
  centred. The answer field's own
  placeholder (English…/Romaji…) already says what to type, so a second label
  saying the same thing was redundant. A kanji prompt always carries
  furigana, and so does the Japanese a Romaji / English card reveals, set as the tables set it (the W3C's Japanese layout: each word's reading centred over it); Japanese to English cards also reveal the reading in small type
  right under the word once checked, the romaji on a tap of the word (the other three directions already show
  the reading elsewhere, so repeating it there would just echo the answer).
  The prompt itself never moves once checked — nothing echoes it again below
  — so it reads as the anchor from contrast, not sheer size. The answer is
  one grey well (`--group-ground`, `--radius-tile`, the rating tiles' fill)
  under the prompt, holding the word and never what the prompt already
  shows: a Japanese prompt's answer (English or romaji at `--game-prompt`,
  500 `--ink`, the size an English or romaji prompt takes too) with the English
  under it when that wasn't asked; a romaji or English prompt's Japanese at
  `--game-word` with its furigana, the English under it only on Romaji →
  English, and on English → Romaji its romaji on a tap of the word (15px
  secondary). One shared builder (`shared.answerStageHtml`) draws it for
  word cards, kana and the writing pad. Under the well, centred, one line:
  the verdict icon (a check, a caution triangle for a one-letter near-miss,
  an ✕, or a clock on the bars' neutral grey when time ran out — not a wrong
  answer, so never the ✕) in a 20px tinted circle, then "You wrote “…”" — left out when
  I typed exactly the answer the well shows (a right kana keeps only its
  time) — never a word for the verdict, never a pill or a filled block.
  Nothing washes the card: when a check lands the icon's circle springs in
  and its mark draws itself, as a right pick does in the games. The answer field collapses out of the way once
  checked (opacity + height, never display/visibility, so it stays focused
  and a phone's on-screen keyboard doesn't close); what I typed is that
  verdict line, never struck through, which was hard to read (a one-letter
  romaji slip gets the same letter-level marks as the answer above it). Once checked, a tap of a Japanese to English
  word opens its romaji right under it (15px secondary; a bare kanji card
  shows its kana reading there unasked), never further down the answer. The card no longer names the word's
  table (noise while studying). The ratings are four equal tiles (`--radius-tile`, 52px tall) on
  `--group-ground`, the Kanji grid's tile — no hairline above — each label
  (15px 500, its interval 12px `--faint` under it) in its own tone, all at
  full strength; the usual choice (Good after a right answer, Again after a
  miss) sits on its tone's pale `-soft` fill instead, its place in the row
  the second cue. Fading the other three read as disabled.
  The speaker glyph beside the prompt stays small but takes a 44pt tap area, and hangs out of the line so the word itself — not word + speaker — is what's centred. The card is top-anchored (no re-centring
  when the answer drops in), and a `<progress>` bar under the meta line shows
  the session. On a phone the chrome (meta line, padding, rating row, the
  "stage" panel) tightens but the prompt keeps its full size and air. Past
  700px the reading text I rate from (the stage panel, rating labels) steps
  up a size off the shared `--fs-*` scale — but not the prompt, which stays
  `--game-word` at every width; a roomier window doesn't need a bigger word, and it
  read as oversized when it scaled up too. That scale is tuned for the
  reference tables and read too small to study from on a desktop window.

## Colour

The **Mist** palette: soft, muted tones that sit together as one family —
nothing bright, nothing neon, never a childish rainbow. Every hue comes from the
logo's own family -- Fuji lavender, the apricot sun, the sage cloud, the
wordmark's violet-slate ink -- so the app and the mark read as one. A pale lavender-grey ground
(`#F2F2F6`), white cards, a soft violet-slate ink (`#3D3F4D`), a pale teal for
right (`#DCECED`, text `#2F6A6C`; the logo's wave) and a pale sun-apricot for wrong (`#F8DBC6`,
text `#94512D`) -- off the green-red axis on purpose, since even a pastel traffic light read as a form error: pastel fills, text in a deep shade of the same hue. Colour
signals meaning rather than decorating. The one red is an irregular reading's
(`--irregular-ink`); an error or a delete is the deep apricot. Every grey is
the ink's violet-slate, never a blue-grey, in Increase Contrast too. Each
colour has one value: a token that means the same thing points at the other
(the table), and nothing outside the tokens carries a hue of its own. Paper is
the exception, plain neutral greys for print and Save as PDF.
Gradients are out. Shadows are kept to three jobs: the soft float shadow under
glass menus and sheets (`--glass-shadow`), the very soft lift under white
controls on the ground (`--control-lift`, with a 0.5px hairline) and the switch
thumb — content cards lift off the ground by fill alone (white on grey; in dark
the ground is *darker* than the card). All CSS custom properties in
`css/site.css`.

| Hex (light) | Variable | Used for |
|---|---|---|
| `#3D3F4D` | `--ink` | primary text — a soft violet-slate (the wordmark's hue) for headings, numbers, Japanese (~10:1, clears AAA) |
| `#585A6A` / `#676979` | `--muted` / `--faint` | secondary text (labels) / tertiary (counts, chevrons) — both AA |
| `#5A5C70` / `#5C5F78` | `--romaji` / `--furigana` | the romaji reveal caption / the reading over each kanji — both WCAG AA on `--paper`; furigana also has a 10px floor |
| `#F2F2F6` | `--group-ground` | the grouped ground (`--page-bg` in dark) — white cards sit directly on it, no border or shadow |
| `#FFFFFF` | `--paper` | the sheet, cards, table surface |
| `#E0E0E8` / `#CBCBD8` | `--line` / `--line-strong` | hairline row rules / masthead and nav rules (table headers use the row hairline too) |
| `#D4D4DC` | `--row-line` | separators between list rows and table rows — iOS's opaque separator weight (`--line` read as barely there) |
| `#DCDCE6` | `--card-line` | only the hairline under the pull-to-refresh bar — cards themselves have no outline |
| `#9080B8` / `#63558A` / `#E4DEF0` | `--accent` / `-strong` / `-soft` | **primary accent** — the logo's Fuji lavender: active tabs, progress fills, focus, key interactive edges. Primary buttons fill with `-strong` so white text clears AA |
| `#7D68B3` | `--particle` | **grammatical particles** (は, を, から, …) — the logo's Fuji lavender, brighter than any section tint, so a marked particle reads as a grammar cue. Rendered **semibold (600)** — the one deliberate use of weight for hierarchy (see below). Hover/tap shows its reading (は → "wa") in a `.particle[data-r]::after` layer, same idea as the katakana `.kr` layer. `#B3A3DC` in dark; plain ink at the text's own weight in print |
| `#7689B2` / `#C09878` / `#98A282` / `#9080B8` | `--sec-*` | the four sections (below), each with `-soft` and `-strong`; `--tint-*` is the `-strong`, `--accent` the flashcards one |
| `#5E9EA0` / `#DCECED` / `#2F6A6C` | `--right` / `-soft` / `-strong` | right, done, known (`--fc-state-review`) |
| `#E0956A` / `#F8DBC6` / `#94512D` | `--wrong` / `-soft` / `-strong` | wrong, an error, a delete; `--warn-soft` / `--warn-strong` are the same |
| `#D4A35B` / `#F0E9DA` / `#6F5628` | `--fc-hard` / `-soft` / `-strong` | Hard and Tricky |
| `#B8392F` | `--irregular-ink` | irregular readings and rows — the only red. `#EC8379` in dark |
| `#FBEEB0` | `--hl` | the search highlight, the one hue not from the logo |
| `#8F9A72` `#BC8755` `#7093BE` `#8487C0` `#9A82BC` `#5E9EA0` `#B08F4C` `#D88A7A` `#8C8EA6` | `--tile-*` | green, orange, blue, indigo, purple, teal, amber, clay, slate: icon tiles, note colours, strokes |

Functional roles, each one job — all muted:

- **wave teal** (`--right` / `-soft` / `-strong`) — right answer, and everywhere
  "done / on schedule / progressing": a known word's ring, the
  Reviews-completed stat rule, a cleared queue;
- **sun apricot** (`--wrong`, its `-soft` / `-strong` also named `--warn-*`) — one
  warm attention family: cards due, words missed, retention slipping, the sync
  chip, **and** a wrong answer in review. Warm enough to pull the eye,
  desaturated enough it never reads as an alarm;
- **honey** (`--fc-hard` / `-soft` / `-strong`) — one meaning, a struggle: the rating row's
  Hard button, which needs a fourth hue distinct from Again (apricot, leaning orange so the two never meet), Good (teal)
  and Easy (lavender), and a Tricky word's broken ring;
- red text (`--irregular-ink`, no wash) marks irregular rows — printed too —
  leaving the row's background for progress (known teal / tricky amber);
- the search-match highlight is a pastel butter yellow (`--hl` `#fbeeb0`, dark
  `#514822`; `--hl-ink`) -- the highlighter colour iOS finds with, the one hue
  not from the logo, since apricot means wrong -- behind
  only the matched run — romaji included — never an underline or a whole-cell bar.
  A match through a kanji's reading tints the word as written, never the
  furigana: "sukoshi" tints 少し (the whole kanji, then the kana after it),
  and the reading above keeps its own grey; a partial reading still tints
  the whole kanji. A kanji matched as itself tints only what matched.
  A search changes nothing above the results: the large title, the account
  button and the bar's **Tables** stay where they were (Tables dimmed and
  disabled -- results span every section), so the field never moves or
  widens on the first letter typed.
  No results is iOS's empty state (`#searchEmpty`, the Notes `.notes-empty`
  look): a large grey magnifier, **No Results for “…”**, one grey line on
  what else to try; the count line stays empty.

### Palettes

Mist is the default and the one the logo comes from. Settings › Palette offers
five more for light mode; dark has the one palette, and print keeps its plain
greys.

| Palette | Ground / card | Vocabulary, Kanji, Library, Practice | Right / wrong |
|---|---|---|---|
| Mist | `#F2F2F6` / `#FFFFFF` | denim, sand, sage, lilac | teal / apricot |
| Washi | `#F7F2E9` / `#FFFDF8` | dusty blue, persimmon, straw, moss | dusty blue / persimmon |
| Sakura | `#F7F0F3` / `#FFFFFF` | rose, wheat, sage, blossom pink | periwinkle / peach |
| Matcha | `#F0F4ED` / `#FFFFFF` | tea green, roasted tea, slate blue, azuki | matcha / roasted tea |
| Indigo | `#EFF3F9` / `#FFFFFF` | sky, linen, celadon, indigo | asagi blue / vermilion |
| Sumi | `#F2F2F3` / `#FFFFFF` | the same four hues, nearly grey | cool grey / warm grey |

Each is one block of token values under `[data-palette]` in `css/site.css`
(the neutrals, the four sections, right / wrong and the tile hues), at Mist's
own lightness, so contrast holds; nothing else in the stylesheet knows about
palettes. Right and wrong are each palette's own pair, always one cool and one
warm and never green against red, with ✓ / ✕ as ever; where this file says
teal or apricot for them, that's Mist's pair. Particles, Hard's honey, the
irregular red and the search highlight are the same in all six, so a palette
keeps its wrong and its Practice colour clear of the honey, and its right
clear of the particles' lavender: Again, Hard, Good and Easy must still read
as four colours. Every palette, Mist and dark too, gives the primary
button, a sheet's Save and the Check arrow a stronger wash than the `-soft`
tone (`--btn-fill`, `--btn-ink`, the word a step deeper -- lighter in
dark): the bare pastel faded into the grey ground, and at that paleness a
blue, a rose and a green read alike. A new colour token gets a value in each block.

### Per-section tone

Four soft, muted hues that sit together as one family (Mist), spread wide
enough to read as genuinely different places: denim, sand, sage, lilac. Used **only** on
structural and interactive elements (the active nav rounded rectangle, category
headings + rules, active tabs/filters, focus, sort accents) — never a row or a
large surface. `-strong` variants are the ones used at body-text size and all
clear AA on `--paper`. `--section` is switched by `body[data-active-*]`:

- `--sec-vocabulary` — periwinkle denim (`#7689B2`, soft `#DBE1EF`, strong `#4A5A82`)
- `--sec-kanji` — peach sand, a step toward the sun (`#C09878`, soft `#F1E2D6`, strong `#835A3D`)
- `--sec-notes` — the logo's sage (`#98A282`, soft `#E4E7D9`, strong `#555E3E`)
- `--sec-flashcards` — Fuji lavender (`#9080B8`, soft `#E4DEF0`, strong `#63558A`),
  the same as the primary accent

The hues sit well over 20° apart (the smoke test enforces it), light and
dark, so moving between sections reads as a change of place.

**The tint** (`--tint`, switched with the section): everything I can act on — filled and secondary buttons, plain action
rows (Options › Expand all / Print, Settings › Back up), every text bar button (Tables, Options, ‹ Practice, Settings /
Help, Done, Show all), checkmarks, a switch that's on, and the table rows'
speaker. One
per section, the deep shade of its soft tone, so it stays in the family
(the same values as `-strong`; the light shade in dark). Each clears 4.5:1
on the card and the grouped ground.

### Shape views (off for now)

Every Vocabulary table opens as its plain list: the shape views below are
switched off (`SHAPE_VIEWS_ON` in `js/vocab/render.js`). raume uses no
illustrations, so the Transport and picture-table views are gone; the rest
of their code and styles are kept, so the sections below describe them as
text, tiles and layout only. A view comes back only with no drawing in it
(Directions, Family, Time of Day and Weeks need rework first).

### Calendar view

A table whose content is a calendar (`view: "calendar"` — Days of the Month)
opens on a **Calendar | List** segmented control under its title, Calendar
first (the last choice is kept per device). The calendar is the kanji grid's
idiom applied to dates: `--group-ground` tiles (14px radius, 8px apart, on the
card's 16px edge), three a row on a phone — a seven-wide week squeezes
にじゅういちにち below a readable size — and a week from 768px. A tile is
top-aligned: the date at 16px in ink (one step above the 15px Japanese, so it
leads without shouting), then the reading at 11px in the furigana tone on a
line of its own over the kanji at 15px — a `<ruby>` would space 二十八日 out to
its reading's width. Irregular days take the irregular red on date, reading
and kanji, as an irregular row's text does in the list; no wash. A tap plays
the day and shows its romaji (11px italic) under the kanji without moving
the row. Search, print and Cover answers show the list (a date would give the English away); a hold opens the row menu; Show romaji and the column switches apply in place. 何日 (no date) is in the list only.

Months of the Year (`view: "months"`) opens on **Year | List** as the same
tiles, each the month's word, then its English name (13px, so September fits a phone's third)
where a day has its date, three a row on a phone and four from 768px.
しがつ, しちがつ and くがつ are red; 何月 is in the list only.

### Counters grid

Counters (`view: "counters"`) opens on **Grid | List** the same way. Each
counter is a `--group-ground` card (14px radius): a two-line header inset
12px -- the counter kanji at 20px with its reading at 12px in the furigana
tone, the meaning under it at 13px in ink with its note in grey, and 何〜 as a
44px white tile at the right -- then 1–10 as white (`--paper`)
tiles, five a row (じゅっぽん at 11px needs ~56px; a phone tile is ~60). A tile
is the number at 13px in grey, the reading at 11px, the kanji at 15px. Only
the sound change is coloured -- the っぽ of いっぽん, the ぼ of さんぼん -- in
the irregular red at 600 weight, so it doesn't rest on colour alone; 枚 and 台
have none and stay plain. Every card is laid out alike, so a number sits in the
same place in each and the changes line up down the page. One card a row on a
phone, two from 768px, tiles at each card's foot so two cards side by side keep
them level. Tap, hold, search, print, Cover answers and the Options switches
behave as in the calendar; 皿 and 切れ (N3, not drilled past two) are in the
list only.

### Clock

Hours (`view: "clock"`) opens on **Clock | List**. The dial is a
`--group-ground` circle as wide as the card allows (400px at most). Each hour
sits where it does on a real clock, at 40.5% of the dial from its centre (3
and 9 a point in): the reading 11px over the kanji at 15px, no tile, a 44px
hit area. 何時 is the white cap at the centre, over the hands' pivot. Two ink
hands: the minute hand long and thin, the hour hand short and heavy, moving
on half a degree a minute as a real one does. The clock opens on the time it
is now (to the five minutes); a tapped hour turns it to that o'clock, with a
short spring (none under reduced motion). Only the sound that breaks the
pattern is red at 600 weight, found as a counter's is (よ of よじ, く of くじ).

### Minutes

Minutes (`view: "minutes"`) opens on **Clock | List** -- not on a dial: its
readings (up to よんじゅうごふん) can't sit round a phone's dial with their
furigana and still be read. Instead every minute is a tile, three a row (520px
at most), in two groups under 12px `--faint` headings: 1 to 10, with 何分 after
十分, then every five minutes, with 半 after 三十分. A tile is a 44px clock with
its minutes filled in as a slice and a hand (as the iPhone timer shows it, in
the tint's blues on a white face) -- so 5 is a thin wedge, 45 three quarters,
半 exactly half and 何分 a "?" -- then the reading (11px, the changed sound red
at 600: いっぷん, さんぷん, にじゅっぷん), the kanji (16px) and the first meaning
(11px `--faint`). The 1-4 and 6-9 minutes the dial had to leave out are here.

### こそあど grid

This, That & Over There (`view: "kosoado"`) opens on **Grid | List**. A
58px first column of row labels (12px `--faint`: thing, before a noun, place,
way / polite), then three equal columns -- こ near me, そ near you, あ over
there -- of `--group-ground` tiles (14px radius, 6px apart, 50px tall), the
word at 16px. Each column has a table-tile hue (teal, indigo, clay): its head
is that hue's 28px glyph tile (a person for me and for you, a mountain for over
there) over the sound at 17px and its meaning at 11px, and the same hue marks
the first sound of every word in the column, darkened 30% toward ink so it
reads as text (plain in dark). A hairline `--line` track joins the three
glyphs, each ringed in the card's white -- the distance axis, near to far,
with no illustration. The grid stops at 520px, so an iPad keeps it a compact
table. A tapped word takes a 16% wash of its column's hue and opens its answer.

### Directions

Directions & Position (`view: "directions"`) opens on **Positions | List**. A
12-column grid (520px at most): each position word spans three -- four a row,
in pairs that belong together (上 下, 中 外, 前 後ろ, 左 右, 横 隣, 間 まんなか,
ちかく むこう) -- a `--group-ground` tile with the reading at 11px over the
kanji at 15px. Under a "Compass" header (12px `--faint`), 北 東 南 西 sit four
columns wide where they do on a compass, round a tint needle pointing north.
A reading line is kept even when a word has none
(まんなか), so the words in a row line up whatever a tap opens under them.
A tapped word opens its answer (here and in the こそあど grid, whose tiles show
no meaning of their own): a white chip under the word, inset 4px, 8px radius,
holding the romaji (11px italic) and the English (11px `--ink-2`), a note on a
line of its own in `--faint` -- what the tap opened stands apart from the word.
Show romaji opens the chip with the romaji alone.

### Opposites

Adjectives (`view: "opposites"`) opens on **Opposites | List**. A 6-column
grid, 520px at most, each opposite group on a row of its own: a pair is two
tiles three columns wide, a group of three (a word with two opposites in the
middle -- 安い 高い 低い) three tiles two wide. A tile is a `--group-ground`
cell: the reading (11px), the word
(15px) and its English (11px `--faint`); the reading line is kept for a kana
word too, so the words of a row line up. Then one header line in the Compass voice (12px
`--faint`): **On their own** (the four colours two a row, then the rest A-Z,
three a row). A tapped word shows its romaji.

### Groups in a list

Verbs (`groupBy: "verbClass"`) lists u-verbs, ru-verbs and irregular verbs
each under a header row in the column headers' voice (13px `--muted`, the
same hairline), 20px above it to set the groups apart. A column sort hides
the headers; a third tap on the column brings the groups back.

### Family

Family (`view: "family"`) opens on **Family | List**, with **My family |
Someone's family** under it (the same segmented control; not remembered --
it always opens on My family). A 12-column grid, 520px at most, a card per
generation: grandparents (two), parents with uncle and aunt (four), brothers
and sisters (four, older first), children. A card is its people's
`--group-ground` cells side by side with no gap, the end ones rounding its
corners. A person is the reading (11px), the word (17px) and what they
are in English (11px `--faint`). The group
words head the cards on their own 44px line (12px `--faint` generation, the
word at 15px, its reading at 11px), おや at the far end of the parents' line.
The switch flips every person at once; on Someone's family the polite お and
さん take the indigo tile hue (darkened toward ink, plain in dark). A person
with no word on this side keeps their English over a grey dash,
and doesn't respond to a tap.

### Time of Day

Time of Day (`view: "day"`) opens on **Day | List**: five equal columns (520px
at most), one per part of the day. 今 is a white rounded button pinned over the
part of the day it is now; at either end it leans inward to stay on the
card. Under it, 午前
and 午後 sit on a rule each, 午前 under the morning, 午後 from the afternoon
on.
Then each part's words stack in its column: the main word on a tile a shade
deeper (18px), then 今〜 and 毎〜 (16px), 今 and 毎 in the indigo tile hue,
so the pattern reads down a column. A tile is its reading (11px), the word,
its first meaning (11px `--faint`, wrapping to two lines, never clipped). No
speaker: in a grid the whole tile plays on tap, as in every grid in raume.

### Weeks, Months & Years

Weeks, Months & Years (`view: "weeks"`) opens on **Timeline | List**: time
going by, top to bottom. A 52px first column of time labels -- before last,
last, this · now, next, after next, then every set a little apart -- each on
a dot on a line running down it, now's dot and words in the tint. Then three
equal columns (520px at most), week, month and year, each under its
header. The
tiles are Time of Day's (reading, word, first meaning; a tap plays it), 92px
tall; the this-row's take a shade of the tint. The prefix that
makes the pattern -- 先, 今, 来, 再来, 毎 -- is in the indigo tile hue; the words
that break it (去年, 今年, 一昨年) stay plain, so they stand out by it. 毎年's two
readings sit one over the other. A missing word (さらいげつ) is a gap.

Every grid opens the same answer on a tap: a white chip under the word
(inset 4px, 8px radius), the romaji in it, and the English too where the
tile doesn't already show its meaning (Directions, こそあど) -- a date, a
number, an hour on the dial or English on the tile count as shown. A heading
or Time of Day's pin and axis keep the chip on their line; on a clock it's a
callout under the hour, over the dial, so no hour moves (and Show romaji
leaves the clock's closed).

All these views are shape views (`.view-shape`, one `td.shape-cell` per row,
`.shape-btn` for what a tap plays): the pattern the next ones follow.
A tile's reading sits over its kanji only, as furigana does in print
(お湯: ゆ over 湯, never おゆ over the whole word) -- each kanji run's reading
drawn from `data-rd` (`.tile-rk::before`, render.js `tileWord`) into the
reading line kept above the word.

### Kanji grid and sheet

A Kanji table is a row like any other table's -- same tile, title, ⋯, print
and chevron, closed until I open it -- and opens as a grid of tiles inside
its card, like a Photos grid, on the title row's 16px edge with 10px between
tiles: each tile a `--group-ground` rounded square (14px), the character at `--game-word` (30px, every lone kanji's size) in
ink, its on readings (katakana) on one line and its kun readings (hiragana)
on the next, 3px below, at 11px in the furigana tone, ・ between readings with its
full-width bearings pulled in (hidden with furigana), then its first
meaning (`.kanji-gloss`, 山 "mountain", 間 "between" -- not every meaning) at
`--fs-micro` muted, hidden with English and covered by Cover answers;
centred -- the full meaning and romaji are in the sheet a tap opens; hover
washes it in the section tone, a press scales it to 97%. It is still a real
table underneath (display swapped to grid), so search, hide, print and the
Tables directory are unchanged; in a search-results table a kanji row is an
ordinary row: the character, its kana readings under it (a romaji match
tints the reading it spells -- here the readings are text, not furigana), the romaji below those on a tap of the
character -- the rest of the row opens the sheet -- and the English beside. On paper each tile
is one rounded (10px) mid-grey hairline frame, with none of the word
tables' cell rules inside it, six to a row, each row as tall as its own
tallest tile. Paper has no kanji sheet to tap, so a tile is a teacher's
handout in small, every line centred: the character drawn from KanjiVG's
strokes (72px, centred on its own strokes, whole strokes in ink; each
stroke's number in 600-weight grey, moved from KanjiVG's spot to the
nearest place clear of every line and every other number; a kanji too
dense for that at full size takes all its numbers a step or more smaller,
11 down to 7 units), its readings (on in katakana, kun in hiragana, 10px
muted), the stroke count (9px faint), the meaning, then the example word (16px, each
kanji with its own 8px furigana -- half its size, as Japanese print sets
it -- so I can see which reading is which kanji's; a word read only as a
whole, 二人, keeps one) and its English (9px muted). One 10px muted
line under the table's title names which reading is which. A Kanji table
of up to 24 tiles prints whole, title and all, on one sheet.

Tapping a tile opens the **kanji sheet** — an iOS sheet: a centred
`--radius-sheet` card over a scrim on a wide screen, a bottom sheet with a grab
bar on a phone, at body level (never under a backdrop-filter). Its ground is
`--group-ground`: the character in a white 76px tile beside the meaning as a
title, then inset-grouped cards under list-header labels — Readings (one row per
reading, as Contacts lists phone numbers: a small grey *on’yomi* / *kun’yomi* over
the 19px kana, okurigana lighter, its romaji grey beside it, and a tinted speaker
trailing — the row plays on tap, the speaker is what says so), Writing (Strokes,
Radical, with a grey line under the radical row when it's the kanji itself or
only there for sorting, then the other kanji (N5, then N4) with that part as the session
wrap-up's word tiles -- the kanji, its reading over it, over its first meaning, a tap opens its
sheet), Example, and In my
tables: one *Words with 新 · 17* disclosure row that unfolds the whole list as
compact rows. A Kanji table's own ⋯ › **Study** is how its kanji join my flashcards.
Under the title sits a small white 32px button (8px corners),
**Write it** sits under Replay in the Writing card (the same button). It
turns the sheet into a pushed view — "‹ Back" (section tint) leading, "Write 三"
centred, the ✕ trailing — over one card holding a square pad (up to 300px,
`--group-ground`, 18px corners, KanjiVG's 109 grid with a faint dashed centre
cross, the kanji's faint outline when Outline is on), the stroke count under it
in the list's grey ("Stroke 2 of 6 · 1 miss", the misses apricot), then an Outline
switch row in its own card (`--list-gap` above it, as any two back-to-back cards in the sheet)
and Undo / Clear as white rounded buttons. Drawn ink is `--ink`; a right stroke becomes
its clean KanjiVG line in its stroke-order colour (the animation's `--so-*`); a
miss shakes the pad (none under reduced motion); three misses on a stroke draw it
faintly as a hint. The finish replaces the count: "3 / 3 strokes" 20px semibold,
"Clean run — no misses" or the miss count, Again (white) and Next kanji (filled).
Every secondary `.fc-btn` takes the screen's section tint, like the filled primary
beside it.

**Mark as known**; pressed, it reads "✓ Known" in the state teal
(`--right-soft` wash, `--right-strong` ink), and the kanji's tile takes the
same wash, teal character and meaning, and a small check badge in its corner. The example
word reads kanji by kanji, as on paper: each kanji its own 11px reading centred
over it, 3px between two that meet (a word read only as a whole, 二人, keeps
one). The words from my tables keep the tables' print-style furigana.

Writing opens with the **stroke-order drawing**: a 156px `--group-ground`
rounded square, the kanji's outline in `--row-line`, each stroke drawn over it
(0.55s, the next 0.7s later) with its number fading in — stroke and number in the
same colour, cycling through the category-tile hues deepened 22% toward the ink
(the stroke-order chart convention, so a number matches its stroke at a glance);
**Replay** beside it, the white button in its on-a-card fill. KanjiVG's
credit is in Help › About, not on every sheet. Reduced motion shows the
finished, numbered drawing.

Readings and Writing each have one ⓘ, on the card's header — the Settings
cards' convention (faint, tinted while open); a row ⓘ in iOS means "details of
this item", never "what does this label mean", so no row has one. It opens the
tables' grammar popover (`.role-pop`), not a pushed page: an iOS Help list —
each term on its own line, one short grey line under it, hairlines between —
with no title (the header it hangs from already names it), never a paragraph. N5 readers: every kanji in it
carries furigana.

## Labels and measure

One label, one style: a category name reads the same Title-Case-in-the-section-
tone wherever it appears (a vocab heading, the *Jump to a table* list, the
Customise page). Card titles are sentence case throughout Settings
and Help.

- **The reference pages are an iOS inset-grouped list.** One grey ground
  (`--group-ground`) behind the page and white `--radius-list` cards sitting
  directly on it — no borders, no coloured
  bars, no rules under headings, no box inside a box. A run of collapsed tables
  is ONE card of list cells (inset hairline between them, the disclosure
  chevron alone at the row's trailing end, as iOS places it — the table's ⋯
  menu, Print inside it, appears on its title row once it's open; the
  hairline is inset to start under the title, and cells only group with
  neighbours that are on screen); every table has a 28px **icon tile** — an 8px-radius
  square in a soft pastel of a muted hue **per content category**, its glyph in a
  deep shade of the same hue (30% of the hue on the card, the glyph 52% of it toward
  dark ink, 4.5:1 or better on the fill for every hue; in dark a dusky fill and a light glyph)
  (`--tile`, set on `.table-section[data-category]`: Food & Kitchen `#8f9a72` sage, World
  `#bc8755` orange, Numbers `#7093be` blue, Time `#8487c0` indigo, Word Types and Small Words `#9a82bc`
  purple (one family: they were the Grammar section), Around Town `#5e9ea0` teal, People & Daily Life
  `#d88a7a` coral, N5 Kanji `#b08f4c` amber, N4 Kanji coral, so the two levels read apart). The tile key is
  `data-tile` on the `.table-section` (and the Customise row), resolved in
  `render.js` `tableTile()`: the reader's pick, else the category's, else — a
  table of my own — the hue of its icon's group (Food & drink green, Travel
  teal, Home & objects orange, Nature & weather blue, the rest slate). The
  picker's nine swatches add clay `#d88a7a` and slate `#8c8ea6`; the hues are
  `--tile-<key>` tokens, dark mode dims the fill to 80%, print drops the tile).
  These dusty mid-tones are the only colour in a row and say which group a
  table is in; the rest of the row stays neutral. **The same `--tile` hues
  are raume's iOS-style accent family elsewhere** (2026-09-28: iOS
  uses colour with purpose, raume read too white), always as identity, never
  decoration: each Dashboard card title leads with the list rows' 28px tile
  (`.fc-title-tile` — Card progress slate, Reviews last 7 days blue, Due next 7
  days indigo, Kana orange あ, Puzzles teal, Games purple, Kanji amber 字,
  JLPT levels green steps, Missed today clay); a stat's small
  label glyph takes its hue (`.fc-stat-glyph[data-tile]` — the streak's
  flame orange, as Health does); a tiled row (`.set-row-tiled`: a setup
  screen's puzzle / game rows) leads with a 28px
  `.set-tile`, its hairline inset to the text -- Settings' own rows carry
  none; and each puzzle /
  game style owns a hue on its Stats screen (crossword blue —
  both layouts — word search teal, Match purple, Listening orange) for its headline
  figures (deepened 72% toward `--ink` to keep text contrast) and its trend
  line, as the Kana tab's count wears Kana's orange: a screen that is one
  thing. On a mixed screen (Stats, the Dashboard) figures are ink and the
  hue stays on the tile. **A category's hue means the same thing on every screen**
  (2026-11-30): a table's tile, in `tableTile`'s hue, marks it in the
  reference list and Customise's table rows. Never on a word being
  answered — in Match a shared hue would be the answer.
  Surfaces stay white; no gradients, no pink. **List type scale** (phone and
  desktop): a category header is the one group header used everywhere --
  13px / 400 in secondary grey (`--muted`), inset 16px to line up with the row content; a collapsed row title is 14px / 400 in
  `--ink` — the same size once the table is open; the phone's large screen title 28px.
- **On a wide desktop window the list is a centred `--column-w` (760px) column**
  (`.page-vocab`), not the full 1180px sheet — an inset list stays an inset
  list, closer to Apple's own measure than the 900px an earlier pass tried.
  Every page shares that one column (Notes, Practice, Customise, Help), so
  switching tabs never moves the content's edges.
  900px still read as stranded on the left rather than centred: the sheet's
  own white edge is nearly invisible against the page past the masthead, so
  the gap either side of a too-wide column doesn't register as "centred," just
  as dead space. Everything in the reading flow — the toolbar, the category rules, the tables, Expand-all — shares the cap on
  one centred axis. Only kicks in above ~700px (a phone or a split-screen
  window never reaches the cap); the top bar stays full width.
  A header is always one step below the rows it labels, as in iOS / macOS lists.
  The same voice runs through the rest of the app: Customise (the same tile rows under the
  reference's category headers) and the Kana picker (each script's name is the grey
  header above one white card of rows). Card titles that carry a description
  beneath them — the Settings and Dashboard cards, and the dashboard's Words to
  review (a synthetic table with no table id, so no tile) — stay 15px / 500 in
  `--ink`, since they title a card rather than label a list. On a phone the grey ground
  (`--group-ground`) is also `html` / `body` / `.app-frame`, so a short page has no
  lighter band beneath it — at every width now, not just the phone.
  **Platform hygiene** (checked against Apple's guidance): text fields keep
  their designed size (13–15px, never larger than the text around them) on
  every screen, and come in two looks only, each one shared rule — on the
  grey ground or a glass sheet, solid white on `--control-lift` (every
  search, the table sheet's search, a field sheet's fields); on a white card,
  sheet or menu, a borderless `--field-fill` fill (a form's fields, the icon
  search, and compact inside a row: a table's Name, a word's edit, the
  Journal). Both 10px corners and one focus ring — never a bordered
  rectangle (the sign-in fields are 44pt tall). iOS Safari's zoom-on-focus is switched off by
  `js/theme-init.js` adding `maximum-scale=1` to the viewport **on iOS only** —
  iOS ignores it for the reader's own pinch-zoom, so zooming stays available,
  and other platforms (where it could block pinch-zoom) never auto-zoom
  anyway. Never `user-scalable=no`, and never force fields up to 16px; hit
  areas are ≥44pt — small controls (the ⋯ button, the reorder arrows, 32–36px rounded rectangle buttons,
  the account button, a table's sort chevrons and print glyph, each row's speaker / hide / add
  glyphs, the Flashcards segments, Settings / Help, the Puzzles links, and the
  wide-window section links an iPad's finger hits) get an invisible `::after`
  grown to 44pt on the short sides only (on touch, a table row's ⋯ and print
  glyphs sit 12px apart so their pads don't overlap;
  Hide row lives only in the row's hold menu, not as an eye on every row), and a
  collapsed table's whole row is its toggle; ⋯ menus use the horizontal ⋯ glyph
  (never Android's vertical ⋮); the
  masthead icons are 44px; `--faint` is AA on both `--paper` and the grey ground
  and each tile's deep glyph clears 3:1 on its pastel fill; sheets use `dvh` so the
  iOS toolbar doesn't clip them; `theme-color` has light and dark variants tinted
  to the masthead.
  The table-index dropdown uses the same tile (22px, `.tindex-icon`, tinted from
  the link's `data-tile`), with the entry count trailing the row as a secondary
  value and its category labels in the same 13px grey header voice.
  The search field is a 36px solid white rounded button with a 0.5px hairline and a
  very soft lift (`--control-lift`), styled exactly like the Tables and Options
  buttons beside it — never grey, never translucent glass (glass read grey
  over the grey ground). Every search shares it: the reference bar's, Notes'
  and a note's own. Segmented controls: UIKit's grey track (`--seg-track`)
  with the selected segment raised on a white thumb (`--seg-thumb-shadow`). Its text is 13px everywhere, under the 15px
  rows it searches; the placeholder is always just "Search", since the screen
  already says what's searched. Focusing the empty field drops a **Recent** list under it (`.search-recents`):
  a glass menu exactly the field's width (the whole bar's on a phone, where the
  field is narrow), a 13px grey "Recent" header with a **Clear** button,
  then 44px rows — faint magnifier, the query, a 44pt **×** — on inset
  hairlines. A dropdown at every width: a bottom sheet would sit under the
  phone keyboard. The glyph comes from a default per shipped table, or — for a table of my own —
  `icons.suggest(name)` (keyword aliases over the icon set, `js/vocab/icons.js`),
  (`DEFAULT_TABLE_ICONS` in `js/vocab/render.js`) unless the reader picked one.
  The category name is a quiet label above its card, and a button: tapping
  it folds the card away (its 13px chevron at the trailing edge, in line
  with the rows' own — down open, right folded; a 44px hit area that
  doesn't move the header). Folded, the label becomes one closed 44px row
  on a white card — name in ink, "5 tables", the chevron — so a folded
  group reads as something to open, not a caption with nothing under it.
  The fold is remembered; search and print
  ignore it. Pinned tables (⋯ › Pin to top) leave their category for a
  **Pinned** group, first on the page and in Tables, drawn and folding like
  any other; it's there only while something is pinned. Scoped to `#vocabulary` /
  `.page-vocab` (Stats' word lists already sit in a card) and
  flattened for print. In dark the ground is *darker* than the card
  (`--page-bg` under `--paper`), as on iOS.
- **Word state rings** (`--ring-fill`): every word row leads with a 12px
  ring, the table ring at word size (a conic fill masked to a 2.5px ring on
  `td:first-child::before`, 14px in, centred on the word's first line; the word
  starts at 36px): a full `--right` ring with a 4px dot known
  (`tr.known-row`), half a teal ring learning (`tr.learning-row`, reviewed
  at least once), a broken `--fc-hard` honey ring tricky
  (`tr.tricky-row`), the empty `--progress-track` new. Shape tells them
  apart as well as hue; never a ✓ or ✕. The row itself never changes.
  `--progress-track` (ink at 15% on the ground, a lavender-grey) is the
  empty part of every progress mark: these rings, the table rings and the
  table screen's bar. The Row colours legend and
  the Kana tab's chart draw the same ring from the same rule (the fills and
  the 2.5px band defined once); the chart's is 38px round its kana, with no
  dot, as the kana fills the middle.
  Known and Tricky are announced (`aria-description`); Known wins. The
  Options sheet's **On the rows** group names them, **Highlight progress**
  turns them off (`body.no-progress-hl`), print leaves them out.
- **Table rings** (`.table-ring`, render.js `tableRingHtml`): a 20px
  Activity-style ring on each Vocabulary table's row, before the chevron —
  known in `--right`, tricky in `--fc-hard`, learning in `--right` at 35% on
  the `--row-line` track, 3.5px stroke from twelve o'clock. Its label is the
  numbers (`role="img"`, so a hold or hover names it). Counts come from
  `refreshKnownRows` in one pass over the dataset and only rings whose
  counts moved repaint. A table has none until one of its words is studied or known;
  Highlight progress and print hide them.
- **Sentence tables** (`tableClass: "vocab-sentences"` — Everyday
  Sentences, or a table of my own that is mostly sentences): stacked rows, not two columns —
  the Japanese full width at 17px / line-height 1.9 (at 16 a reading like わたし
  outran 私は and the readings rule pushed gaps into the sentence), the English under it at 13px
  in the meaning colour (`--ink-2`; secondary grey read too faint), alone on its
  line and blurred until tapped, as a Journal question's (a switch shows them
  all) — a pattern example's grammar (`row.pattern`) waits in the word's panel,
  never as grey text beside the English — romaji on tap between them, speaker
  and chevron at the trailing edge of each line; no column headers (authored order, nothing to sort).
  Kinsoku via `line-break: strict` plus `text-wrap: pretty` against a lone か。.
  A line breaks only where a Japanese teacher would break it on the board:
  between 文節 (phrases), never inside a word or a phrase (おねがいし / ます,
  あ / る？, べんきょうして / います). `word-break: keep-all` plus a `<wbr>`
  between phrases (render.js `phraseSegments`): the row's tiles, except a
  tile joins the one before it when it can't start a phrase — a particle,
  an ending (です, だ, じゃ…, ください, ございます, ごろ, ない, なかった),
  します after its noun, います after a て-form, anything after この / その /
  あの / どの / どんな / もう or a month / 午前 / 午後 (rows without tiles:
  after a particle or 、). After ！ ？ 。 mid-sentence the next utterance
  starts its own line (高い！ / もう少し安いの、ある？). Each phrase is held
  whole in a no-wrap `.jp-phrase` — a ruby is a break point of its own, so
  `<wbr>` alone still split と言 / います — and none is longer than 12
  characters, what a 375px line holds at 22px (the reference smoke test
  checks every sentence).
- **A kanji always carries its furigana**, wherever a word is shown: the
  reference tables, every puzzle and game (Match tiles, Speed
  sort, Listening's answer, Word chain's trail, card and hints),
  My words and Stats' Tricky words. The only bare characters are a Kanji
  table's own rows: their readings sit beside them, and a kanji card asks
  for the reading. In a line of text the word sits on the text's baseline.
  Words set side by side (Match's Japanese tiles, Word chain's trail and finished chain) each keep room for
  furigana, so a kana word and a kanji word share one baseline and
  whatever sits under them one line.
- **Furigana follows the W3C's Japanese layout (JLReq)** everywhere: each
  reading centred over its own segment, overhanging kana by up to half a
  character, never another word's kanji or reading; what can't hang becomes
  space beside the kanji, so two words' readings never touch (一番 好き).
  - **Mono-ruby where the reading divides:** a word of several kanji is set
    kanji by kanji (郵 ゆう 便 びん 局 きょく, 大 だい 好 す き) when
    `data/word-readings.js` gives its split -- each piece a reading that
    kanji has (on or kun, with voicing, a small っ or a fixed ateji
    reading), checked against JmdictFurigana. Inside the word a long reading reaches over the next kanji as
    far as that one's reading leaves room, the readings meeting without
    overlapping; the kanji spread only by what's left. A split word never
    breaks across a line.
  - **Jukugo-ruby where it doesn't:** a word read only as a whole --
    jukujikun (今日, 大人, 部屋) or a reading no kanji owns alone (日本, 天皇) -- and any
    word the file doesn't split keep one reading centred over the word.
    Nothing is split by counting kanji: a split is used only when its kana
    spell the row's reading exactly, and the row keeps its whole reading.
  - **A class row keeps its source's readings:** written a reading per kanji
    (教(きょう)科(か)書(しょ)), every reading stays over the kanji it was
    given to, laid out as a split word.
  - The session wrap-up's word tiles keep every word under one reading
    (their agreed exception).
  - One implementation: `js/vocab/render.js` `jpGroupedSegments` tags each
    ruby with class-set custom properties (`rt-N` reading length, `kb-N`
    kanji count, `lm-N` / `rm-N` room before / after, `jn-N` / `jc` inside a
    split word) and the CSS does the arithmetic in em, at every size; running
    text (Journal, notes, Help) uses `vocab.plainRuby`, the same split.
- **Filter is raume's one filter control** (`shared.filterButtonHtml`):
  the word **Filter**, its own white button (`.options-btn` in a
  `.bar-capsule` row, as **Tables** and **Options**), right after the search
  field it narrows (`.find-bar`, sharing `.vocab-bar`'s rule), with
  Options' tinted edge while anything is picked. Its label never changes; the
  grey line under the title says what shows. It opens a `.section-menu`
  of `.filter-menu-item` rows, each with its count and a tick. Never a
  bare filter glyph, and never a second look for a filter.
- **A Vocabulary table is its own screen** (`body.table-screen`,
  interactions.js `openTableScreen`): tapping a table's row pushes `#table-N`
  and only that table shows, under one toolbar row: "‹" alone (the name
  needs the room, as iOS drops a long back title), the name
  (`--fs-card-heading`, 600) over a grey line saying what shows ("18 words
  · all new", "New · 12 words", "3 found"), as iOS's navigation subtitle,
  then **Search** -- the reference search's white field in the row's free
  width (up to 400px with Filter; the name keeps its width first, and the
  grey line never sets it, so the field holds still as I type), its
  own full-width row under the title on a phone --
  with **Filter** beside it (raume's one filter control, below), then
  trailing the table's ⋯ and **Study** -- the toolbar's glyphs in the
  tint. Filter opens All / Not known / New / Tricky with their counts and one tick,
  and a class table's lessons. Under
  the row, a 6px progress bar once
  anything is studied (known `--right`, tricky `--fc-hard`, learning pale
  teal on the `--progress-track` track, the rings' empty grey: this bar
  sits on the grey ground, where the cards' `--bar-track` would vanish).
  **Study**, the screen's one action, is the primary tinted button at a
  toolbar's size (36px, the white buttons' height). No large title, no rows of
  their own for the count or Study: the rows start right under it. A
  pushed screen has one bar on top: the search bar and the phone's account
  button step out until Back. The table's search matches as the reference
  search does but only hides rows, in the table's own order, marking the
  hits; nothing found shows the same "No Results" empty state where the
  rows were, and Study practises what's found. Back clears it. The rows are one
  white card on the ground, Japanese 17px and English 13px, as every word row is.
  Back returns to the list at the same scroll position, the table closed
  again; a Tables jump replaces the screen, so Back always leads to the
  list. The row pins at the top as I scroll: on a phone in the top bar on
  glass, wider on the page's ground. Search, Expand all and Kanji tables
  still open tables in place, each under its own header band (below).
- **Help** is one screen for all of raume, as Apple's own guides are: the
  search field (the `.search-box` look), then How do I… and the five topics and Report a
  Problem / About raume as two cards of tiled push rows (the one list). A
  topic pushes its own screen under "‹ Help": grey group headers over white
  cards of two-line rows — the term on its own line (15px ink), one short
  plain line under it (13px muted), hairlines between. Typing swaps the
  cards for one card of hits, each the same two-line row with its topic in
  `--faint` on the term's line; nothing found is the reference search's
  empty state. About raume: Privacy as one row with the rest behind its ⓘ,
  Support raume and the licences as ↗ rows, the logo and the version. Keep a
  row to one idea and one line of explanation, said once in all of Help;
  keys are `kbd` chips. Practice's Help opens it at Reviewing. How do I…
  comes first: the things that are hard to find, each a question as I'd
  ask it with the path as its line ("Filter › tick the lessons"), so the
  search finds it in my own words.
- **Settings** (Flashcards › Settings) follows iOS Settings: one short top
  level of three groups (Study: Card types, Timer, New cards a day, New
  kana a day; Scheduling: Word recall target, Kana recall target, Fit to my
  reviews; App: the Badge switch,
  Back up & restore). What I change most sits on it; each › row shows its
  value in plain words ("3 of 8", "Romaji · 15 seconds") and
  pushes its own screen
  with "‹ Settings". Every screen has a 13px grey header
  over each white card of 44px rows (label left, value or control right); the
  card's explainer sits behind a small ⓘ after its header (`.set-info`, the
  Dashboard's retention ⓘ) and shows as a grey footnote only when tapped:
  one line per setting, its name in ink over a short grey line, as Help's
  rows read -- never one block of text. Numbers are plain right-aligned values
  I tap to edit (no grey box), on/off is the one switch (`.set-switch`, 42×26),
  Back up & restore is two tint-text action rows. Card types (study
  directions) are grouped by how I answer (Typed / Written by hand / Verb
  forms); each row (`.set-dir`) is a plain 44px row: the card's name,
  every one the same shape, what I see "to" what I answer, as a textbook
  puts it ("Japanese to English", "Word in kanji to reading"), and
  a switch. No arrows; example words, chips and a grey line under each
  were all tried and dropped. What needs explaining (Study now's rule, the
  pad, the listening cards) sits once behind its group header's ⓘ. Changes save as I make them — a number when I
  leave its field, a switch at once — with no Save button; the last
  direction can't be switched off.
- **Grammar notes** — a row's badges (い / な, 五段 / 一段 / 変格, particle
  chips) are not painted on the row: they stay in the DOM (`.row-badges`,
  hidden) as data and for screen readers. A row with something to explain
  (a type, a note, particles, forms, a pattern) gets one quiet ⓘ, iOS's
  detail button -- a › would promise a pushed screen, and the panel opens
  in place (`.row-info-btn`, `--faint`, the section tint while open) at its trailing
  edge; it and a tap on the English open the word's panel (`.word-panel`).
  The row's controls keep fixed columns in every table: the speaker between
  Japanese and English (a sentence's on its Japanese line, over the
  ⓘ), the ⓘ trailing, its slot empty on a row with nothing to
  explain. The panel:
  one white surface sized to its content — the word (romaji and type
  under it, romaji on a tap of the word), the English under it (200-420px
  wide; a tap elsewhere closes it), then Notes / Pattern / Particles / Forms, each a
  `--faint` micro heading over a hairline. Forms is a grid: polite beside
  plain, a tense a row (now, negative, past, past neg.), the て-form last
  across both; each column's shared stem in ink and its endings in the
  tint (`.vf-end`, the same as Verb form's grid); a form never wraps (a step smaller, then polite stacked
  over plain, if a long one doesn't fit). A bottom sheet on a phone
  (scrim, grabber); on a wider window a 420px panel beside the table card,
  top level with its row (over the card's trailing edge when there's no
  room), the row lit with `--row-hover`. The Japanese tap stays the romaji
  reveal. A row with nothing more to say has no control at all. The JLPT
  level is never shown: it's a filter (Options › JLPT level, the search's
  `n4`), never a colour. Several levels can be picked at once, so Options
  › JLPT level is a list of checkmark rows (All levels, N5 … N1, Not on
  the lists, `.opt-check`), iOS's multi-select, not a pop-up row. It sits
  one level down: the main page has one **JLPT level** row (the choice in
  grey, "N5, N4", then a chevron) that pushes the checklist inside the
  sheet, "‹ Options" leading and the page's name centred in the sheet's
  bar; **Print** pushes the same way (This section / Whole reference).
  Closing the sheet always reopens it on the main page.
- **Controls library** — one set of components everywhere, tokens `--seg-track`,
  `--seg-thumb`, `--seg-thumb-ink`, `--seg-thumb-shadow`, `--tab-select`, `--switch-off`, `--switch-thumb`, `--switch-thumb-shadow`, `--switch-on`, `--tip-fill` (the tap-a-kana romaji bubble), `--radius-button`:
  - **Chevron**: one glyph, `shared.js` `chevron("right" | "down" | "updown")`
    -- 13px, one stroke weight -- and `--chevron`, the same glyph as a CSS
    mask for a chevron drawn in a `::after`. `--faint` on a row's trailing
    edge; the tint only on a control that acts (Tables, a title menu). A fold
    turns it 90deg; nothing draws its own.
  - **Segmented control** — one shared `.seg` class, so a change lands
    everywhere at once (the Flashcards tabs, Notes /
    Journal and the Notes filter, My Reports, Word
    chain's あ | ア, the shape views); each use adds only its margins and
    width. Segments are equal width, 32px tall, labels in ink at 400.
    UIKit's own — a grey rounded rectangle track
    (`--seg-track`, rgba(118,118,128) at 12% light / 24% dark, no border or
    lift) with 2px padding, the selected segment raised on a thumb
    (`--seg-thumb`: white in light, a grey a step above the track in dark;
    `--seg-thumb-shadow`: iOS 26's barely-there lift, a hairline and a
    tight faint shadow, never a soft drop under it), its label in ink (`--seg-thumb-ink`), weight 600.
    Neutral, not the section tone: the pale section wash it used to be
    (2026-09-27) blended into the white and grey around it (2026-11-25). Single-select only — never several segments raised at once. A
    multi-select on/off set is switches (the reference Options sheet's Japanese /
    Furigana / English) or checkmark items in a menu (Filter's lessons:
    `.filter-menu-item`, `role="menuitemcheckbox"`, tick leading, a ground
    band setting the group off from the rest).
  - **Switch** — one component everywhere (`.set-switch`: Settings, the
    Options sheet's Japanese / Furigana / Romaji / English / English in sentences, Cover answers,
    Show polite, Highlight progress, a kanji's Write it outline): an
    `<input type="checkbox" switch>` (WebKit's native switch, with its haptic
    on iPhone), drawn 42×26 — a grey track whose thumb slides right when on,
    the track filling with the section's tint (`--switch-on` = `--tint`; the
    muted section tones read as a disabled grey track; in dark, 60% of the
    tint over `--paper`, since the pale dark tints left the white thumb at
    1.75:1). Its row is a
    `<label>`, so the whole row flips it; a column switch is on while the
    column shows.
  - **Buttons** (all rounded rectangles, never pills): *primary* (`.fc-btn-primary`, the
    tinted style: `--btn-fill` wash, its deep word, no shadow; one per
    screen), and *white* for every other action (one rule in `css/site.css`:
    `.fc-btn`, `.done-btn`, `.fc-titlebar-btn`, `.tpick-cancel` and the rest
    of its list): Stats, How to play, Print, Hint, Check, Show answer, Edit,
    Add, a sheet's Cancel, Done and Send. White on the ground or glass with
    `--control-lift`, the word in the tint at 500 `--fs-small`, 10px corners,
    36px (40px in the primary's row, `--word-h`), 44pt to a finger. On a
    white card it takes the fields' fill with no lift: the card sets
    `--word-fill` / `--word-lift`, since white on white barely shows. Never a
    bare word in the tint -- it didn't read as a button. What stays a word is
    a link: ‹ back (its chevron says so), Forgot password?, Show all inside a
    sentence. A screen's one action, primary or a Dashboard
    card's white one, adds `.fc-btn-block` (40px, body type, as wide as its
    word); only a toolbar steps it down to the toolbar's size. No selector
    list sizes a button by hand. One action, one button: actions side by
    side are separate white buttons 8px apart, never one white shape holding
    two -- that reads as a big button with two inside (Tables and Options
    shipped that way). A row of bar words (`.bar-capsule`) only lays them
    out; the white is on each button.
  - **A toolbar's order**: white buttons, ⋯, then the screen's one primary
    last (Study, Listen). What shows or hides something is a ticked row in
    ⋯, never a button that stays pressed.
  - **Stepping** (`.ks-step`, `.ks-pos`): bare ‹ › in the section's colour
    round a small grey count, never boxes -- the kanji sheet, the Journal's
    days, a book's pages.
  - **Done** (`.done-btn`): only where it finishes something — editing, a
    pick with a Cancel beside it, a search in a note, a session. A sheet
    that only shows something, or saves as I tap, has none: a tap outside
    closes it. It's the white button; a screen only places it. An Edit that turns into Done (Customise) swaps
    onto it while editing. A form's Save keeps the
    primary's pastel, at the white button's size.
  - **Table picker** (`.cv-table-btn` → `.tpick`, Customise › Add a word /
    Import a list): a choice among up to a few hundred tables is never a native
    picker wheel (it can't be searched). It's a pop-up row in the field fill —
    the table's tile, its name, ⌃⌄ — opening a glass sheet (bottom sheet on a
    phone, centred on a wide window): Cancel + title, a white search field
    (table or category name; Return takes the first match), Recent, then each
    category as an inset-grouped card of 44px tile rows, a ✓ on the current one.
  - **Report a Problem** (`.br`, js/bug-reports.js): the same glass sheet,
    as Mail's compose — Cancel, the title, **Send** trailing (semibold,
    dimmed until there's text). Grey group headers over white cards: Where
    (a field, already filled in), What happened (a text area), Add Screenshot
    (a tint row; once picked, a thumbnail and a red Remove), My Reports ›
    with the open count. My Reports pushes in place (‹ Report): an Open |
    Fixed segmented control, rows led by Reminders' circle (tapped: filled
    tint with a ✓, the text greys), then a tint action row (Copy All Open
    Reports) or a red one (Delete Fixed Reports, confirmed first). A report
    opens to its text, a facts card (Where / When / Device / Build), the
    screenshot, and Mark as Fixed / Copy / Delete Report. On Help it's a
    tiled push row beside About raume, a clay ⚠ tile.
  - **Title menu** (`.fc-xw-title`, Puzzle / Game stats): the screen's subject as
    17px text + a small tint chevron, a native `<select>` laid invisibly over
    it (UIKit's navigation title menu). In play on Puzzles / Games the same
    title is a back button instead — ‹ + the name, to the setup screen.
  - **Setup screen** (`.fc-gs`, Puzzles / Games — 2026-10-02: a game
    starts from its own setup, never mid-game with a random one): Settings
    cards — the styles as checkmark rows with a grey line on how each plays,
    then **value rows** (`.fc-gs-pick`: name left, value + faint ⌃⌄ right,
    the value on one line taking the row's free width and ending in "…"
    past it, never wrapping — Settings' pop-up rows share the rule —
    Words from, Script, Word count and Sort by alike, each opening the same
    glass menu under its own row, a bottom sheet on a phone: checkmark rows,
    a tap picks and closes; Words from's is the multi-select checklist with
    a search field. No native `<select>` — its menu looked different on every
    platform and beside Words from's sheet; keyboard focus lights the row in
    the section tone, never an inset ring the card's corners would cut),
    then **Start** as the primary button, as wide as its word, and a
    Stats row. Start stays in its place on a phone too, anchored under the
    settings it starts (no floating glass copy over the rows). One
    column at every width, the same column as Settings — a
    list never splits into side-by-side halves. The 640px game boards centre in
    Practice's column under the full-width toolbar. Never a
    row of pills over the content (2026-09-28).
  - **Options sheet** (`.options-sheet`, opened by the sticky bar's `.options-btn`):
    an inset-grouped list on `--group-ground` — 13px sentence-case group headers
    (Show / Study), white `--radius-list` cards of 44px rows with inset hairlines, switches
    at the trailing edge, a card of Expand all (tint text), Print › and
    Customise › (a search hides the first two), and the folded On the rows
    legend. A 320px popover under the button on a wide screen (no title,
    as an iOS popover); on a phone a bottom sheet with a grab bar, iOS's sheet
    nav bar (**Options** centred) and scrim (same shape as the table index) that
    lifts the toolbar above the tab bar while open (`.options-open`). The sticky
    bar is one row — the search field, then, 8px on at every width, **Tables** and
    **Options** as two white buttons 8px apart (`.bar-capsule` lays them out),
    each with the white button's hover and press, as Filter on a table's
    screen — one shared white shape read as a big button holding two. Wider
    than a phone the bar sits as high as a table screen's title row, so
    opening a table never nudges the search. The **Jump to a table** button (`.tindex-trigger`: the
    word "Tables", never renamed as I scroll — an open table's title
    already pins under the bar; its menu lifts the bar the same way,
    `.tindex-open`, and wraps a long table name rather than truncating it), then
    Options. Both are words at every width, iOS text bar buttons, no
    glyphs. Both buttons are permanent —
    nothing in the bar appears or disappears as tables open and close, and
    opening a table scroll-compensates so the tapped row stays put. Options'
    edge turns the tint (`.is-on`, 1.5px inset) in a non-default state; never a dot. Rows that don't apply hide (Show polite
    outside a verb table; the Expand / Print group while searching). A search
    dims Tables (disabled) rather than removing it.
  - **Menus** (the table ⋯ menu): a glass popover (`--radius-menu`), items
    15px in 12px×14px rows separated by hairlines, label first and its glyph
    trailing. The ⋯ trigger itself is a bare glyph. A popover with no room
    under its row opens over it instead, as iOS's flip, rather than scrolling
    the page to show it.
  - **Nothing jumps.** Opening or closing a menu, sheet or popover, ticking a
    row, or a re-render never scrolls the page: focus moves with
    `preventScroll`, and a row hiding its checkbox is `position: relative`
    so focusing that box can't scroll some outer container.
  - **Checkmark rows** (a game's tables, a setup's choices): the row is the tap
    target and raume's one checkmark (`shared.CHECK_GLYPH`, 16px in the
    tint) appears at the trailing edge -- the same tick in every sheet,
    setup and picker, and leading each ⋯ menu item. They sit in the Settings card
    model — the card has no side padding and clips its rows, so a row's hover /
    press fill (`--row-hover` / `--row-press`: the logo's lavender
    `--accent-soft` in every section, deepened toward `--accent` on press -- a
    grey wash blended into the ground, and a section wash clashed with a row's
    tile (sage read khaki); every tappable list row, vocab rows included, and menu
    item shares the pair, the menus their `-overlay` twins) runs edge
    to edge and rounds with the card, and hides the hairlines it touches;
    44px rows, hairlines inset 16px from the leading edge.
  - **Touch has no hover.** Every `:hover` rule sits behind
    `@media (hover: hover)` (a mouse or an iPad trackpad): iOS Safari leaves a
    tapped element stuck in `:hover` until the next tap, so a tapped row or
    tab stayed highlighted. On touch the same highlight shows only while the
    finger is down (`:active`), as an iOS cell does — except table rows,
    which scroll under the finger. No grey tap-flash box anywhere
    (`-webkit-tap-highlight-color: transparent` on `html`).
  - The Kana tab is one column at every width, capped at the Practice
    column as Settings is: the study card, Progress, Practised, Reading
    speed. The study card is built from the Dashboard cards' parts -- the
    Kana tile and title, the count at the stat size with "kana to
    study" beside it and **Start** trailing (gone, as on today's words, when
    there's nothing to study, and a grey note trailing the title says why) -- and a **Groups** row at its foot (value: the groups
    by name while they fit, a count past that) opening the Groups sheet:
    the Tables sheet's rows and tick under Hiragana and Katakana headers,
    the count as each row's value, opened at the first ticked row. Each group row is a subtitle row: its name, and
    under it in grey a sample a teacher would write (あ か さ た な, が ざ だ
    ば, きゃ しゅ ちょ, a word for sokuon and chōon) -- never wrapped or cut.
  - Progress is a list header whose ⓘ (the Settings ⓘ) holds the ring
    legend, then the gojūon chart: a `.seg` (Hiragana | Katakana) over one
    white card, the column's full width, all 11 rows. Vowels across and
    consonants down in 12px grey labels; each kana (18px) sits inside a 38px
    state ring, the word rows' ring at chart size (full teal known, half
    teal learning, broken honey tricky, the bare track new). No dot on
    known: it would sit under the kana. A tap on a kana opens the word rows'
    hold menu (its preview and **Mark as known**), the one way to mark it.
  - Practised and Reading speed are the one list: a header over a card of
    44pt rows, every value the plain grey row value. Practised has a row
    per script, "8 of 104" with its bar on a line under it; Reading speed a
    Typical time row and a Still slow row, the slow kana on their own line
    under it at the Dashboard Kana card's size (one `.fc-kana-slow` rule).
- **iOS 26 materials** (the "iOS 26 materials" block at the end of
  `css/site.css`): the sticky search bar, the Options / Tables sheets, popovers
  and ⋯ menus are translucent glass — `backdrop-filter` blur with the
  `-webkit-` prefix for iPhone (WebKit), a thin bright top rim and one soft
  float shadow, and a near-opaque `@supports` fallback. Content surfaces (list
  cards, tables, the review card) stay solid. The search bar's blur sits on a
  `::before` layer: backdrop-filter on the bar itself would become the
  containing block for its `position: fixed` bottom sheets. Radii, one token per
  kind of thing: list cards 14px (`--radius-list`, so a one-row card never
  reads as a capsule), content cards 20px (`--radius-card`), menus 22px
  (`--radius-menu`),
  sheet tops 30px (`--radius-sheet`). **No pills, ever**: every button, chip,
  badge, segmented control, tab bar and search field is a rounded
  rectangle whose corner follows its height -- a 50pt control 12px
  (`--radius-button-lg`), a 36-44pt control or segmented track 10px
  (`--radius-button`), a 32-34pt button or segment thumb 8px
  (`--radius-button-sm`), a 20-30pt chip or badge 6px (`--radius-chip`); only
  a round icon button is a circle, and the switch keeps iOS's round-ended
  track and round knob (a squared switch stops reading as one). A tile
  picked or filled by touch in a set -- game tiles and their slots, the
  rating buttons, the Kanji grid -- is 14px (`--radius-tile`); a text field
  or field-styled pop-up row is 10px (`--radius-field`); a 28-30px glyph tile
  is 8px (`--radius-icon-tile`), smaller ones scaled down with it. A word
  on a tile (Match, the wrap-up) is `--word-tile-h` (52px) tall, and tiles
  in a grid sit `--tile-gap` (10px) apart.
- **Swipe actions** (`shared.swipeRows`): one of my own
  words slides left on a touch screen to show its action, an 88px block on
  the right edge in white text — Delete in wrong's apricot, the section
  tone for Add / Restore, both darkened alike — exactly the row's own button. Past halfway it stays
  open (tap it, or anywhere else to close); past 60% it runs at once, as in
  Mail. A gesture from the left 24px is the system back swipe and one more
  vertical than sideways is a scroll — rows are `touch-action: pan-y`, so
  scrolling never waits. Drawn through a constructed sheet; settles in
  .25s, snaps with reduced motion; a mouse keeps the buttons.
- **Swipe a sheet down** (`shared.js` `swipeSheets`): on a phone every bottom
  sheet follows the finger and closes past a third of its height, or on a
  flick; sooner, it settles back. It presses the sheet's own scrim, so it
  does what a tap outside does. The list inside scrolls first. A sheet I
  type or pick several in, and a confirmation, stay put: they have their
  own buttons. The 36px bar on top marks one that swipes.
- **Context menu** (`.row-menu`, `interactions.js` `openRowMenu`): holding a
  reference row (450ms, cancelled by any 8px move or a scroll) opens iOS's context menu — the page dims and blurs, a
  white preview card lifts beside the row (the Japanese 1.3× with its
  furigana, romaji, English — only what the row shows), and a 14px-radius
  glass menu of 44px rows sits under it (label left, glyph right): Play,
  Copy, Mark as known, Edit, Hide row. Each is the row's
  own control, so it adds no hidden gesture. Placed through a constructed
  sheet (never a `style` attribute); focus goes to the first item, ↑ / ↓
  move, Escape or the scrim closes; touch screens get no system callout or
  text selection on rows. Kanji tiles keep their sheet. A right-click with a
  mouse (`.row-menu-at`) opens the same rows at the pointer as a white ⋯
  menu: no preview, no dim or blur, the row marked; a scroll closes it and a
  right-click on another row moves it there.
- **Scroll edges** (iOS 26): content passing under a floating bar dissolves
  into it rather than meeting a hard line. The lowest top bar's glass layer
  fades out over its last 10px with a mask (the search band on the
  reference pages; the small phone title or the iPad portrait masthead elsewhere —
  stacked bars meet flush, and the mask sits on the blur layer, never over
  the pinned table title below); the phone's small title bar is 10px taller for
  it, so the fade starts under its buttons. On a phone a `body::after` veil behind the
  floating tab bar blurs (6px) and washes the rows passing under it toward
  the ground, strongest at the bottom edge; no taps, gone during a review
  (the tab bar is too) and in print. Reduce Transparency removes both.
- **Pinned toolbars have air.** Wider than a phone every pinned toolbar (the
  search bar, a table's, note's, book's or Journal's row, and every pushed
  screen's back row -- Help, Settings, Stats, Customise) is `--toolbar-h`, 60px: a
  36px button with 12px clear above and below. On a phone a pushed screen's
  back row is 52px, 8px clear, as a table's screen.
- **Accessibility display settings** (the block at the very end of
  `css/site.css`): **Reduce Transparency**
  (`prefers-reduced-transparency: reduce`) turns every glass surface solid —
  `--glass-bg` becomes `--paper`, `--glass-blur` `none`, and the surfaces that
  mix their own translucent ground (search band, Options and puzzle sheets,
  account menu, desktop/tablet bars, the phone's small title, the
  confirmation group) take their solid ground. **Increase Contrast**
  (`prefers-contrast: more`) keeps the palette but steps it up once:
  darker hairlines and row rules, secondary / tertiary text, romaji and
  furigana nearer the ink, and a real 1px edge on white controls and glass
  (`--control-lift`, `--glass-edge`), in light and dark. iPhone WebKit
  reports Increase Contrast; it doesn't report Reduce Transparency yet, so
  that one reaches Chrome and Android only.
- **No sheet.** Past phone width there is no bordered white page any more:
  the `--group-ground` runs edge to edge like the phone, and the content keeps
  a centred 1180px column (`.app-frame > .app`). **≥900px (and taller than 500px) the masthead is an iPadOS
  sidebar** (`--sidebar-w: 208px`, iPadOS's compact width), anchored to the window's leading edge on
  `--paper` with a hairline, nothing floating: the logo on top, the four tabs
  (Vocabulary, Kanji, Library, Practice) as 44pt rows of glyph + name at 13px (the
  selected one on the neutral `--tab-select` highlight in its section tint),
  and Help, Appearance and Account as the same rows at its foot (Appearance's value,
  System / Light / Dark, trailing in grey on the label's baseline); every
  row and the sidebar glyph take a list row's `--row-hover` wash under a
  pointer or a finger, as the iPad bar's tabs and glyphs do (wider than a
  phone; the phone's tab bar takes none, as iOS's doesn't), its name in
  ink, never the section's mid tone (too pale on the wash), the selected one
  keeping its highlight and tint;
  the account menu opens just above the Account row. Masthead and `#siteNav`
  share the frame's first grid column, so the markup is the phone's; nothing
  sits above the pages, so the search bar pins at the very top
  (`--nav-h: 1px`). A study session, a puzzle or the note editor hides the
  sidebar and the page takes the window. It also hides on demand, as
  iPadOS's does: the sidebar glyph (`#sidebarToggle`, a bare 44pt glyph
  named by hover or a finger's hold) sits beside the logo, and with the
  sidebar hidden the same glyph stays at the window's top-leading corner,
  level with the page's first row in the ground beside the centred column;
  `data-sidebar="hidden"` on `<html>`, set before first paint, remembered
  on the device (`raume-sidebar`). **641–899px** (iPad portrait) the tabs are the same white
  floating rounded rectangle, centred in the window — iPadOS's top tab bar. From 800px
  (an 11" iPad upright) they sit in the masthead's own row between the logo and the
  glyphs, and the whole 62px row pins (`--nav-h: 62px`); their labels stay 14px at a
  larger text size, as iOS's tab bar does, so the capsule never reaches the glyphs.
  Narrower (iPad mini, split screen) they take their own row under the masthead, pinned
  6px from the top on a ground band (`--nav-h: 54px`). The phone keeps its bottom
  tab bar. On a window under 500px tall (an iPhone on its side) the tabs
  keep the one-row masthead and it scrolls away instead of pinning — pinned, they and the search bar
  took a third of the height; the search bar still pins, at the very top. The masthead
  controls — Help and Account, nothing else — are **bare 20px glyphs** in secondary grey inside 40px tap
  targets: no box, no outline. On a tablet (`hover: none`) each glyph gets a 10px
  caption under it — Help / Account — since a
  tooltip can't explain it there. Appearance is in the account menu, and
  Customise at the foot of the Options sheet, beside the tables it edits. **On a phone (≤640px) the masthead is App
  Store style**: no wordmark row, the large screen title is the top of every
  screen, and one 34px round white account button (`--control-lift`, the sync
  dot on its corner) sits at the title row's trailing edge (the masthead is
  pinned over it; titles leave 48px for it). It belongs to a section's top
  level: every pushed screen (a back row -- a table, Help, Customise,
  Practice's Settings and Stats, a note) drops it, as iOS's navigation bar
  holds only back and the screen's own actions. It opens `#accountMenu`, a glass
  menu of words: who I am + sync state, Account (reads "Sign in" for a guest
  and opens the Sign In sheet over the current screen: the table sheet's
  Cancel · title head, one grey line, the form in a white card with a filled
  Sign in; guest mode ends only when a session lands) / Practice settings (on Practice only — its
  title bar keeps no Settings / Help buttons on a phone or with the sidebar) /
  Help (at Reviewing while on Practice) — plain rows, no › chevrons
  (an iOS menu marks only submenus),
  and Appearance as one row with its value in grey and a chevron, opening
  ticked System / Light / Dark rows under it (an iOS menu's inline submenu;
  a segmented control sat too heavy among plain rows) -- a pick applies at
  once and folds them, then — signed in — a separated **Sign out** row in the apricot
  `--wrong-strong`, iOS's destructive position at the bottom. Wider windows
  open the same menu under the account glyph, minus Help, which has its own
  glyph there (`data-phone-only`); Appearance stays in it everywhere but
  beside the sidebar, whose foot has an Appearance row (`data-menu-appearance`). Because
  the menu says who I am and holds Sign out, Practice has no "Signed in
  as…" line at any width. The button scrolls away with the title, as on iOS. **The rule app-wide: no
  unexplained icon-only control on touch.** The sticky bar's Tables / Options
  become text bar buttons on a phone; the per-row glyphs (speaker, ⓘ, chevron, ⋯ —
  CSS-masked `.ic` elements in the button's colour, see `docs/architecture.md`)
  name themselves on a hold (below); the two a row can't explain on its own,
  + and ⋯, are spelled out in the Options sheet's **On the rows** group
  (the speaker and chevron say what they do) — iOS subtitle cells: the glyph
  in its own column, a 14px name, one 13px grey line under it, the hairline
  starting at the words. The row washes lead the same group — a 16px
  rounded swatch of each wash (Known, Tricky) and a red *Aa* (Irregular) in
  the glyph column. Standard iOS glyphs
  (⋯, ×, chevrons) may stay bare. Every icon-only control also names itself
  (`shared.js` iconTips, `.icon-tip`): the pointer resting on it half a second
  shows its title / `aria-label` in a small glass label under it (the iPadOS
  pointer tooltip — the Undo rounded rectangle's material, 12px, radius 10, no caret;
  moving straight on to the next glyph shows that one at once), and a finger
  holding it shows the same label above it, like the Large Content Viewer on
  an iOS tab bar — letting go then doesn't act. So every new icon-only
  control needs an `aria-label`; one with words on it, and a speaker (its
  glyph says it plays), is left alone. The page a glyph opens (Help) shows
  as the tinted one (`--accent-strong`), the way a selected bar item does on iOS;
  the sync dot stays, sitting on the account glyph's corner (green when signed in,
  amber when offline or something's queued, the glyph tinting to match). The
  nav is still top tabs, but the selected one sits on the neutral rounded
  `--tab-select` highlight (shared with the phone tab bar and the sidebar), `--tint` text (the section's saturated
  tint, as iOS tints a selected tab; the deep `--section-strong` read as one
  more grey), weight 500 — instead of a
  tinted block over a 3px underline; the rest are plain secondary text. Its
  label is the one place a section tone is spent on the chrome. The table
  index marks the table I'm in the same way. That is the layout from 641px up.
- **On a phone (≤640px) the same `#siteNav` becomes an iOS 26 tab bar**: a
  floating Liquid Glass rounded rectangle (`position: fixed`), 12px in from the sides (five tabs need the width; labels `--fs-tab-label`, 10px) and
  just above the home indicator (`--tabbar-gap`: the bottom safe-area inset less
  12px, at least 12px), 58px tall with 4px inside. Its glass is the system's —
  `--glass-blur`, the bright top rim, the hairline edge, the one soft shadow —
  over a denser fill of its own (`--tabbar-bg`: paper 74%, 78% in dark, where
  menus take 62% / 58%), so its 10px labels stay at 4.5:1 or better even over
  a row of table tiles, and content scrolling under it still shows through; the blur sits on
  the bar itself, which has no `position: fixed` children. Five equal tabs, an
  icon over a 10.5px label (iOS's ~10pt), unselected in `--muted`, the selected
  one in its section's `--tint` on a rounded soft highlight of its section colour
  (`--section-soft`, 8px, concentric inside the bar's 12px), same weight. (2026-10-08 — replacing
  the traditional square, full-width bar.) Nothing is added or removed (same
  five links, same taps); the icons are CSS masks on `.site-nav-link::before`
  (inline `data:` SVGs, allowed by the CSP's `img-src`), so the JS-built markup
  is untouched. All five are drawn from the same family as `js/vocab/icons.js`'s
  own picker (24x24 grid, 1.7 stroke, round caps/joins) — a book, a bullet
  list, the 文/A "languages" glyph, a map pin, two stacked cards — so the row reads as
  one matched set rather than five icons with their own stroke weight and
  visual density. `--nav-h` drops to ~0 so the sticky reference toolbar sits at
  the very top with nothing above it, `body` gets bottom padding so the last row
  scrolls clear of the floating bar, plus `env(safe-area-inset-*)` at the sides
  (the meta viewport carries `viewport-fit=cover`), and a
  running study session hides the bar and gives the space back like the rest of the
  chrome. The table-index sheet (`z-index` 60) and its scrim (59) cover the bar.
- **The status bar** (Home Screen app). The page starts under the clock, and
  iOS lays a soft blur ~30px into it unless something solid is fixed at the
  top edge, which fogged the large title. `.status-ground`, a thin strip in
  the ground's colour, is that something: iOS paints the status bar with it.
  It reads a strip's colour once, so a sheet swaps in a second strip
  (`.status-dim`) in the dimmed ground and a theme change swaps in new ones.
  Every sheet dims with the one `--scrim`; a new scrim joins the `:has()`
  list beside the strip.
- **Large screen titles, and every screen's `<h1>`** — every screen names itself
  with a real `<h1>` now (Flashcards, Customise, Help — named as the menu names it — and the
  reference pages' `<h2 class="screen-title" id="screenTitle">` promoted to
  `<h1>`) — one entry point per screen for a screen reader, matched by the
  `hidden` attribute keeping the other screens' `<h1>`s out of the tree so only
  one is ever exposed at once. On a phone the screens that already had a title
  (Flashcards, Customise, the masthead Help) set it at `--fs-large-title` (28px,
  weight 600) instead of `--fs-page-title`; the reference pages' own `<h1>`,
  `showSection()` keeps in step with the active section (Vocabulary /
  Kanji), as an iOS large title names each tab's screen. On screen at
  phone width only — the desktop top nav already names the section visually —
  but *visually-hidden*, not `display: none`, above 641px: `display: none`
  would drop it from the accessibility tree too, leaving desktop with no
  heading at all for the active section. Hidden outright (the `display: none`
  case) while a search is running, since results span every section. It
  scrolls away with the page (the masthead isn't sticky); once it has gone
  under the top edge, its small copy shows centred in a 44px glass bar there
  (`.compact-title`, 15px semibold, the search band's own glass so the two
  read as one header) — iOS navigation's collapsing title, on every screen
  with a large title (reference sections, Practice and its pushed screens,
  Customise, Help). The bar's height is reserved for good on a phone
  (`--compact-h`, which `--nav-h` follows), so the sticky search bar and a
  pinned table title stop under it and nothing moves when it appears; at
  the top it is clear and empty, and lets taps through; once shown it takes
  them, so a tap on it never lands on the row underneath. A pushed screen's
  back row (‹ back plus any trailing buttons) sits in the bar's strip and
  stays there as the title scrolls up, as iOS's navigation bar does. The
  bar is `aria-hidden` (the `<h1>` stays the heading), fades in (just appears with reduced motion),
  and works the same while searching.
- **A table open in place has a header band** -- in a search, under Expand
  all, a Kanji table: its title row is filled with the table's own tile hue
  at `--band-fill` (20%) on white, as a lesson note's section is, the tile
  white on it and the name 500; its rows are white right under it. Closed
  tables stay plain white rows, so a header never reads as a word. An open
  table closes its card, and the next starts a new one 12px below. The title
  row keeps its size and place as it opens, and the band pins under the
  search bar. On paper there is no band. Search results show no column
  labels: they're ranked by match, so there's nothing to sort.
- **Table column headers** (`.vocab th`) are the list's header row in the iOS
  voice: 13px sentence-case regular-weight tertiary text (`--faint`;
  "Japanese", "English" — never a tracked ALL-CAPS micro-label) in a compact
  ~32px strip, so it reads as the label over the rows, not a row: white,
  straight under the title with no hairline between them, closed by the
  rows' own inset hairline. On a table's own screen, where no title row
  sits over the card, the strip is the card's header band instead: the
  tile's hue at `--band-fill` on white, labels `--ink-2` at 500, no
  hairline under it, so the head of the card stands out from the ground
  and the white rows (paper keeps it white). Japanese starts at the card's 16px padding and
  English at 42% of the table (53% on a phone, where a long loanword needs
  the room), on every row. The sort control is one up/down chevron pair (`SORT_ICON` in
  `js/vocab/render.js`) rather than a text arrow glyph: the chevron matching the
  current direction is full strength in the section tone, the other a ghost,
  and both ghosted on an unsorted column, as in iOS Files. Its tap area is
  padded out with negative margins so it stays generous without growing the row.
- **Grammar badges** (`.adj-badge`, `.verb-badge`, `.particle-chip`) are data in
  the row, never painted and with no colour of their own; the word's panel
  names them in words (see *Grammar notes* above), an exception -- a
  な-adjective ending in い, いい / かっこいい, 切る / 帰る, 来る -- with its reason
  (`adjNote` / `verbNote`, else `VERB_CLASS_META.irregular.genericNote`).
  A regular adjective's or verb's `usageNote` (多い, 遊ぶ) keeps the plain
  rounded rectangle and just adds to its line.
- **A meaning's note** (`enNote`: "before a noun", "polite") is part of the
  meaning, so it stays visible: tertiary grey (`.meaning-note`, 13px
  `--note-ink`, `--faint` thinned towards the card, as are a meaning's brackets,
  `.en-paren`) right after the English on its line, an inline-block that drops
  whole under the English only when it doesn't fit — a note on its own line
  made those rows taller than their neighbours. Never in brackets in the
  answer. Flashcards puts it under an English prompt (`.fc-prompt-note`)
  or answer (`.fc-stage-note`) in 15px muted.
  The popover (`.role-pop`, `openPop()` in `js/vocab/interactions.js`) is a
  small white rounded surface with the menu shadow and an arrow at its
  trigger; it closes on an outside tap, Escape, scroll, resize or hash change
  and is suppressed while the English is hidden or covered (a role like "what
  you eat" would give the answer away). A screen
  reader gets each row's type from its visually-hidden note instead.
- **Every vocab table is two columns, Japanese and English** — romaji isn't a
  column anywhere. Instead, the word/sentence itself
  (`.jpword[data-romaji]`) reveals its romaji as a caption line underneath on
  click/tap (`.jp-romaji-on`), set in italic a step down in size from the
  English column so the two don't compete — deliberately no hover trigger, unlike the
  katakana `.kr` reading layer it otherwise mirrors, since a whole word is a
  much bigger, more deliberate target than one kana and a stray hover
  opening it reads as noisy rather than helpful. No dedicated icon either:
  every word has a reading, so there's nothing for an icon to distinguish.
  In flow, not a floating popover, so it grows the row instead of sitting
  over the one below. It stays in the DOM for search (the reading lives in
  the `data-romaji` attribute, read by `content: attr(...)`, so it never
  touches textContent), and prints in place for a pinned-open row. The
  hover-triggered `.kr-on` / `.particle-on` "pinned" rules are declared
  after their `(hover: none)` suppression and repeat enough of the base
  selector to tie its specificity — otherwise a stuck `:hover` state (iOS
  can leave a just-tapped element hovered) could re-hide a reveal the tap
  just pinned open; the old whole-word icon+popover design had this same
  tie (before it dropped hover entirely), and it's the likely explanation
  for reports of the reveal never opening on an iOS PWA. The katakana `.kr`
  layer itself renders as a dark, rounded callout with a small caret pointing
  at the kana — the iOS system-tooltip idiom, fixed dark fill in both themes
  — instead of a bordered box sitting on the page. Every word/verb row
  has one first line that everything sits on: both cells are top-anchored
  with the same room above (`--row-top`, where a furigana reading goes —
  every row gets it, so rows stay one height), the word is set on a
  `--l1` line box with the speaker exactly that tall, and the English (on
  its own `--en-lh`) is pushed down by half the difference so its first
  line (with its note) and the row icons centre on the same line. The romaji
  caption sits *below* that line and grows the row downward without moving
  it. When the English wraps, the Japanese cell (ring, word, speaker) and the
  ⓘ centre on the whole meaning, as an iOS row does; a search result's "also
  in" line is a note, not meaning, so its row stays on the first line. Checked by measuring every row
  (speaker, word and English first-line centres within 0.5px) at 375 /
  760 / 1200px, romaji shown and not.
- **The Customise page** is iOS Settings: one white card of three › rows
  (Vocabulary tables, Kanji tables, My words, each with its count), each a
  pushed screen under a "‹ back" that names the screen below it, with its
  own large title (`customize.js` keeps the stack; opening Customise starts
  at the first screen, Back restores where the screen below was scrolled).
  Every piece is a shared rule -- `.set-card` / `.set-row`, the › row
  `.set-push` (label, a quiet `.set-value`, `.set-chev`), the tile rows of
  `.tpick-list`, `.help-head` group headers, `.cv-edit-input` fields --
  nothing draws a Customise-only look.
  - **A section's tables**: the reference's own categories as grey group
    headers over cards of 44pt tile rows (tile · name · "Hidden" when hidden
    · ›), a hidden table's tile and name dimmed. **Edit** sits at the back
    row's trailing edge (pinned with it on a phone); in Edit every › becomes
    the `.cz-drag-handle` grip (6 dots) and a category with neighbours gets
    one in its header, in the same trailing column; **Done** (semibold) ends
    it. A grip is a real button: drag it, or focus it and press ↑ / ↓ for
    one step, labelled with its place ("Reorder Drinks, 2 of 7"); both go
    through `tc().setTableOrder` / `setCategoryOrder`. Dragging is Pointer
    Events, moving nothing in the DOM while live -- only a `transform` on
    the item and the siblings it passes, from rects taken once at
    `pointerdown` -- and reorders once, on drop; near a viewport edge it
    auto-scrolls. **Reset order** (asks first) is an action row under the
    lists once anything has moved.
  - **A table's screen**: Name (a filled field on the current name; the
    shipped name, or nothing, stores no custom name), Icon and colour (the
    tile as its value, opening the icon picker), Show in Vocabulary / Kanji
    (a switch), then **Restore original**, dimmed when there's nothing to
    restore. A rename updates the title in place, without a re-render.
  - **My words**: Add a word, Import a list and New table (accounts only) as
    › rows, then *Words I've added* -- each table holding my words as a tile
    row with "N words". A table's screen: a white search field on the ground,
    the words as one card of rows (the Japanese with furigana and its romaji
    small beside it, the English under, a ›; sentences wrap only between
    phrases), swipe left to delete; a table of my own adds its Category
    pop-up and **Delete table** in `--wrong` (asks first). A word opens
    **Edit word**: one field in the line format I add with, **Save**, and
    **Delete word** in `--wrong` (at once, with Undo).
  - Forms (Add a word, Import a list, New table, Edit word) are one white
    `.cv-card` of label-over-field filled fields; the parsed-ruby preview and
    the import result sit on `--surface`, an error on `--wrong-soft`; the
    buttons are the primary button (`.fc-btn-primary`) or plain (`.cv-file-btn`). New table's
    **Create table** and Edit word's **Save** are the screen's one action,
    toolbar size at the end of its back row, as a table's **Study**. A title's
    explanation (My words, the import format) is an `.info-panel` behind an
    `.info-btn` beside it.
- **A written note** (`.rw-*`, `js/note-editor.js`): the title and date
  on the grey ground, the note on one white sheet (`--radius-card`, 18px
  in), read and written alike -- read, a note in parts (`h2`) becomes one
  white card per part, 14px apart, like the reference's inset groups;
  text 15px; headings in three steps -- `--fs-page-title` with a hairline
  under it, `--fs-section-title` (a part's name), `--fs-subhead` -- all
  600 in ink. A Japanese -> English table reads as a word list: Japanese
  at `--fs-jp`, English `--fs-english` grey; notes
  carry no speakers; on a phone its rows stack (English under the
  Japanese, no header), and so does a table with sentences on both sides,
  each half under its header's name on the first row. A cell's English
  line under its Japanese is grey too (`.rw-gl`);
  callouts and code on the grey ground colour inside the sheet with the
  tile radius, pictures with `--radius-field` (10px) or square (`.rw-sq`,
  chosen from a glass Rounded | Square | delete rounded rectangle over a tapped
  picture's corner while writing; writing puts the grip of the block the caret is in
  in the sheet's own leading margin, so the text keeps its reading edge,
  in `--faint`, `--tint` on press, the grip's menu the table ⋯'s list,
  a drag dimming the block to 0.35 over a 3px `--tint` drop line),
  quotes a 3px grey rule,
  to-dos a 20px ring filled with the section tint (✓ cut from paper),
  note colours the chosen palette's own (`--nc`: its four sections; its
  warm one only in older notes), numbered in their labels, never named: highlights a 38% wash,
  text the `-strong` shade, a row's colour (`data-bg`) the `-soft` one a
  little lighter, so a highlight still shows on it -- with chip
  corners, reaching 8px past the text each side so the text keeps its edge;
  a list item's takes in its bullet, a table row's fills its cells inside
  the grid's rules; on paper a
  hairline frame (a table row only its grid). The table of contents is the note's headings as 44px rows
  in the tint under a 13px grey "Contents", 18px in per level; left off
  paper. Writing keeps the page where it
  was: the sidebar (or top tabs) stays, only a phone's tab bar steps out for
  the keyboard bar, and Edit and Done keep the line I was on at the same
  height. The title becomes the first field (22px, grey
  placeholder). One set of 44pt glyphs (+, Aa, to-do,
  picture, undo, redo, hide keyboard -- only where an on-screen keyboard
  can show) rides the keyboard on a phone as a glass bar, and on iPad and
  desktop sits in the back row itself, centred between ‹ Notes and Done:
  one bar, nothing floating over the note. The back row stays pinned, reading or writing, so Edit
  and Done are always in reach; + and Aa open a white menu card from it
  (blocks as 44pt rows with a 30px grey glyph tile; Aa a segmented row of
  B / I / U / S / code / link with the iOS thumb, then highlight and text
  swatches). "/" opens the same block list, filtered as I type (only
  while typing it; moving the caret past a "/" never opens it). Markdown
  shortcuts at a line's start (# ## ### - 1. [] > ```, ---) turn into
  their block on the space. Paragraphs are 12px apart. Tables are a real
  grid, as a notes app draws one: a 10px-cornered hairline frame
  (`--row-line`), a rule between every row and column, 8 / 12px cell
  padding, the header row 13px grey 500 on `--group-ground` (white on
  paper); on a phone a word list's rows stack inside the same frame. Cells
  are 72px wide at least, Japanese wrapping only after its
  punctuation (`keep-all`); a wider table scrolls sideways. While the caret
  is in one, a 32px glass ⋯ sits over its top corner and opens a white
  menu card of 44pt rows (Add row / column, Delete row / column greyed
  when they can't, Delete table in `--wrong`).
- **Library › Books** (`#notes/books`, `.bk-*`): grey level headers over white
  cards of `.notes-row`s (an indigo open-book tile, the Japanese title at
  `--fs-jp` with furigana, the English title under it, the page I'm at as a
  grey `.list-value` before the chevron once past the first). A book opens as a
  pushed screen: "‹ Books", ⋯ (**English** and Furigana as ticked rows) and **Listen**, the
  one primary at a toolbar's size, last as a table's **Study** (92px whether it
  reads Listen or Pause); the Japanese title, the English
  one in grey; then one page at a time, as on paper, in one white card: the
  book's own picture (264px tall; 400px and beside the text from 700px) over a
  few sentences at `--fs-jp-lg`. The picture keeps its shape and leaves the
  text at least 360px beside it. The pictures are the book's content, the one
  place raume shows any. ‹ 3 of 13 ⌃⌄ › ends the English title's line
  (`.bk-line`), which pins under the toolbar: the arrows never move with a
  page's length, nothing floats over the text, and the count opens the native
  picker. Every line is plain: the 「」 mark speech, a grey bubble read as
  something picked. A word in raume has the dotted tint underline; a word only
  this book has is tapped the same but stays plain (`.nw-own`), and **Words not
  in raume** under the page lists it in raume's own table (`buildVocabSection`
  on a white `.word-table`, its column header the same filled band as a
  table's own screen, in Library's colour; Stats' word lists share it). A sentence is a row to tap for its
  English (`--fs-english`, grey), its speaker in one column at the end. The one
  being read takes the `--section-soft` wash. The credit waits behind an ⓘ beside the English title. In print: the whole story,
  text only, a hairline between the book's pages, each line's
  English only if **English** is on, then its words on a sheet of their own.
- **Library › Links** (`#notes/links`, `notes.js` `linksHtml`): the Notes
  list's own parts -- **+ Add** beside the segmented control, grey group
  headers over white cards of `.notes-row`s (a globe tile in the group's
  hue, ungrouped links first without a header, the name over the address
  in grey, the address alone when it has no name). A row leaving raume
  draws `--arrow-out` in its chevron's box (`.notes-row-out`), as Help's
  ↗ rows (`.help-out`) and the account menu's Support raume
  (`.out-glyph`) do. **Edit Links** is an action row in its own card
  under the list; while editing, rows take chevrons and open the
  `fieldSheet` (Address, Name, a Category pop-up with None and New
  category…, Delete Link) and **Done**
  replaces **+ Add**.
- **Library › Journal** (`.jr-*`, `js/journal.js`): **Notes | Journal | Books | Links**,
  the app's segmented control (`journal.segHtml`, drawn for all four), in
  the same toolbar row as on Notes. The entry is the
  page: the date as its own white card, a row led by the row tile at
  44px with the day's number, the date in Japanese (17px, 600, the 11px
  furigana clearing the card's top by the row's 12px) over the English one
  in 13px grey, the section-tinted round speaker at its end; then one
  white card per question,
  `--list-gap` apart: the question at the top, each sentence over its own
  English (the Japanese at `--fs-jp` with furigana, particles semibold
  lavender, the English in grey and blurred line by line, no label; its
  words in raume's tables under a dotted underline, a tap opening the
  tables' popover, as wide as it needs: the word and speaker, the meaning,
  romaji only on a tap of the word, then its table as a table row (tile,
  name, ›); a note's own words are never linked; a どうして～ますか line adds, in
  the note grey after its English, what is said in conversation), my
  sentences — Japanese at `--fs-jp` with 10px furigana, the English under it in `--fs-english` grey, the whole row a
  button (a grey press, no hover wash: it's writing to read, not a
  list to pick from), a slip named in `--wrong-strong` words ("Check: さむいでした") —
  and last the field: raume's in-row field (`.cv-edit-input`, 13px,
  growing a row at a time) and Add beside it: the review card's 32px
  answer arrow (↑ in the primary button's colours, grey while empty).
  ⋯ › Print… offers **To Write In** (the day's questions, each sentence
  over its English, then six 12mm hairlines to answer on by hand, a
  question never split across sheets) or **What I Wrote** (From / To). The toolbar's trailing end holds the
  Notes reader's ⋯ menu: a "Questions a day" header over five ticked
  rows (1-5 questions). Words in
  this entry is one quiet grey disclosure row at the foot (count, chevron
  turning); past days are the notes list's card of rows. Every sheet is the
  kanji sheet (bottom sheet on a phone; the edit form from the top, like
  Edit a word). A slip in the sentence sheet
  reads ✕ wrong / ✓ fix in `--wrong-strong` / `--right-strong`. Furigana
  is set like the tables' everywhere in it (print too): a long reading runs
  on over the kana after it, never spreading a word apart (勉強, 難しかった).
  A kanji without a reading has a dotted underline, never a colour.
- **The Library tab** and its Notes (`.page-notes`, `js/notes.js`; Travel's old slot and
  sage tone, `--sec-notes`, a row of book spines in the phone tab bar) is an inset-grouped list
  like Help: a month list header over a white card of 44px rows (indigo
  document tile — or the note's mark: a wave on blue for my class, a panda on slate for my own — the note's name,
  its lesson date in grey, a chevron), newest
  first, under one toolbar row: the segments · Search
  with **Filter** beside it (flexing) · **Add** -- on a phone the search
  and Filter drop to their own row under the rest. **Add** is the standard toolbar word
  (`.fc-titlebar-btn`) with a plus, opening a sheet (Cancel in its head): Write a note, then "Where are they from?":
  Class / Mine (each with its glyph in its hue) / No mark, 44px rows,
  before the file picker. Once any note is marked, Filter
  opens All / Class / Mine with their counts -- the same filter control
  as a Vocabulary table's screen -- and a search keeps to it. Signed out (or with no notes yet) it's iOS's empty-state view
  straight on the ground: a large thin grey document glyph, a 20px title,
  one grey line and the filled tint button — no card. A puzzle or game
  whose words can't make one uses the same view (`.fc-empty`): title, grey
  line, filled **Choose tables**, white **Try again** under it. Every empty
  state is that one rule, at the same height (56px down): Help's no results,
  the Dashboard before anything is studied (**Browse vocabulary**) and a
  picker's or list sheet's one grey line (`.tpick-empty`). Like Practice, its list title is the phone's large title
  and is visually hidden on a wider window (the top bar names it). A note opens as a pushed screen: "‹ Notes", the note's name as
  the large title (plain text — Rename lives in ⋯; a pencil on the title read
  as a second Edit beside the bar's) — then one row — the lesson date left, **Edit** and ⋯ right, clear of the
  phone's account button (the mark's glyph and name lead that line). ⋯ holds Romaji / English / Furigana as checkmark
  items, a ground-coloured band, Print, a grey "Mark as" header over Class /
  Mine (tick leading, the mark's glyph trailing in its hue; the ticked one
  again clears it), another band, then Rename / Lesson date / Replace / Delete
  (red). Name and date edits use `fieldSheet`: Cancel, the title and
  the action in its head as in Report a Problem, a form's own fields
  (`.cv-field`) under it.
- **Lesson notes** (`.rn`, the older class notes, still rendered) all have the
  same shape: sections in
  one order, each kind in its own tile hue and named in its grey subtitle
  (Grammar blue, Conversation teal, Vocabulary green, Practice orange, Watch
  out clay, Reference slate — so a colour never stands alone). Lesson
  notes sit on raume's grey ground like every screen (an all-white page
  was tried and read as glare with too little structure): one white
  `--radius-card` card per section — a chunk, never a box per item —
  under a 56px header band in the kind's hue at 20% on white: the 28px
  tile, the title (`--fs-subhead`, the hue mixed into ink) with
  "1 · Grammar · …" in the strong hue under it, and a chevron; the band
  folds the card (title `--fs-section-title`, band 64px). Inside (16px
  padding) nothing is boxed: each idea is a row led in the list rows'
  30px column, so every line of text in a section starts on one edge — a
  tip by a lightbulb glyph, Watch out by a warning glyph; Note N by a
  numbered dot; the kana or letter a tip is about at 18px; an example by
  nothing. The word (Tip, Watch out, Example) stays for VoiceOver. Only a
  Pattern or an explainer's own name (い-adjective shortened to い-adj.)
  is still a word label, and widens that section's column (a subgrid,
  ≤96px). A hairline under each row draws where one idea ends. What a
  line is for ("leaving home") rides on its English line in grey after a
  "·", never as a header over the Japanese, which would sit it lower than
  its partner in the next column. No drawings: an emoji leads a row where
  it helps the eye (greetings, Q&A drills, objects, places), otherwise a
  glyph, a label or nothing; the one drawn lead is the always-to-never
  frequency meter. A right / wrong example
  (✓ / ✗) is its own 16px Japanese line under the explanation. Two-column lists of short
  pairs (Polite | Casual, Word | Not, Wrong | Right) stay side by side
  with their header on a phone too, as a table would, instead of
  stacking into one tall column; only sentence lists stack. A form
  that doesn't exist (no Japanese, or a bare dash) shows just
  its English, grey italic, saying so. In a word list the English keeps a
  fixed 40%, so it lines up down the list.
  English is one size everywhere in a note, `--fs-english`. One folding rule: whatever has a
  heading of its own inside a section (a word list, a page of practice, a
  dialogue) folds under it — a 15px semibold heading with a grey count and
  chevron over a hairline, closed until tapped; the lesson's ideas
  (patterns, rules, tips) always show. A tip is its short rule, then each
  example on its own lines, and a pattern the same: the Japanese, its
  romaji, its English — three rows, as everywhere in raume; a tip whose
  examples are all word-sized sets them side by side in columns (`.rn-exs`,
  7.5rem minimum: two on a phone, more when wider), sentences stay stacked (a pattern's
  older "romaji · English" line is split on the way in). Word lists read
  like a reference table (hairline rows, a pair's ↔
  faint, the English trailing or from halfway across on a wide window). Patterns are set
  12% larger, the part that changes on a soft chip of the section's hue —
  the hue that marks it in the examples.
  Japanese breaks at its spaces, never inside a word. The bar is
  Notes': "‹ Notes" leading; a 44pt search glyph and ⋯ trailing
  (clear of the phone's account button). Under the title one grey line
  holds the mark and, when the title isn't it, the date. **Edit** (a
  white button before the search, lesson notes only) is iOS's edit mode: the
  bar trades Edit / search / ⋯ and "‹ Notes" for Cancel and a bold
  Done; every section and list opens; each line of text — Japanese,
  romaji (shown), English, tip text, the topic — becomes a plain-text field
  marked by a soft underline in the section's hue (a soft fill while
  focused; Return leaves the line); each row gets a red ⊖ at its trailing
  edge that removes it; covers and folding step aside. Done
  writes the changes back into the note's own HTML (each editable element
  numbered before drawing) and saves it. A note's search
  rounded rectangle (the reference search's) drops in under the bar from the glyph,
  with Done beside it; the list's sits above the list; searching leaves only matching rows, opening
  what they're in. Every
  Japanese item is Japanese with furigana (particles semibold lavender,
  `.particle`, as everywhere in raume), then English, in the tables' own type — `--font-jp` at `--fs-jp`
  (17px), `--fs-english` (13px); as in the
  tables, tapping the Japanese opens its romaji (italic, `--romaji`) as a
  caption under it, one at a time. Colour is only the section's tile hue
  (highlights, slots, dots); the lesson kit's pink becomes clay. The
  English switch blurs what it covers (5px, 55%), and a tap uncovers
  the whole item; reduced motion drops the fade. Non-lesson HTML is shown as its author made it,
  in a white rounded sheet (always light) sized to the note.
- **Help** (the masthead's, reached from any page) and **Customise** (Options ›
  Customise, on Vocabulary and Kanji) open like a
  pushed screen: a "‹ Vocabulary" back (`.utility-back`, named for the page
  I came from) above the large title, that page's tab still lit in the nav,
  Back returning me where I was scrolled. Going from one to the other keeps
  the one origin; reached by URL alone, Back goes to Vocabulary.
- **The masthead Help page** (`.page-help`) is a short menu of four disclosure
  rows in one white card (see the type-scale note above) — no rules between
  bullets, no ALL-CAPS headings, nothing open until tapped. Under it, a
  one-row card for the Ko-fi support link (amber tile, trailing ↗ -- `--arrow-out` -- since it
  leaves the site), its name alone like the topics above — no standing
  footnote, never a banner
  or a prompt elsewhere in the app. Footnotes are iOS section footers:
  ragged-right (never justified), and a link inside one never breaks across
  lines.
- **Sheets** (the table-index popover / bottom sheet, the icon picker) are
  glass surfaces (`--radius-menu`, `--radius-sheet` for a phone bottom sheet's
  top corners) with the one float shadow; the current table in the index is a
  soft fill, not a bar; the picker's group labels are sentence-case
  `--fs-small`.
- **Flashcards header**: the five-segment control and Settings / Help share
  the title bar. On a phone: the large "Practice" title with the account
  button alone (Settings and Help are in its menu, as on every other tab),
  the segments full width under it, every segment the same width (UIKit's
  rule). Wider: the title is visually hidden (the
  top bar names the page, as on the reference pages), segments leading and
  Settings / Help trailing on one row. With the sidebar they'd repeat its
  foot, so they step out: the sidebar's Help opens Practice's Help while
  I'm on Practice, and the account menu adds Practice settings.
- **Flashcards is the one centred `--column-w` column** past phone width — title bar,
  tabs and every panel on the same edges (padding on
  `#flashcardsPage`, so the inline-flex tabs line up too). Customise
  and Help centre on the same column, so no page hugs
  the left edge of a wide window.
- **The Dashboard** gets its own wider cap (900px). Uncapped, its tiles and
  cards are sized as *fractions* of the sheet, so a 2-up row ballooned into two
  ~600px panels holding a couple of words each. Capped, the top row and the
  stat tiles share one 12-column grid past 620px, so a seam in one lines up
  with a seam in another.
- **Stats' cards pair by the column, not the window.** Reviews beside Due and
  Puzzles beside Games share a row only while the Stats column is 680px or
  wider (a container query, as the Words split), so each half keeps 300px
  inside: a recent run's longest grey line stays on one line, clear of its
  time. Narrower, and on every phone, each card takes the whole row.

## Motion

Light throughout — short opacity/transform transitions, chevron rotations, a
verdict mark that springs in and draws itself on a checked answer. One global `@media (prefers-reduced-motion: reduce)`
block near-instants all of it and drops every delay, so nothing staggered
waits hidden; a few components add local overrides of their own.

Scrolling stops dead at a page's top and bottom with a mouse or trackpad
(`overscroll-behavior-y: none` under `(hover: hover) and (pointer: fine)`):
the desktop's elastic bounce pulled the page away from the fixed sidebar and
glass bars. Touch keeps iOS's bounce, which pull-to-refresh starts from.

**The ramp** (tokens in `:root`): `--dur-press` .12s (a press, a tap's
colour), `--dur-quick` .15s (a toggle: chevron, switch, fold), `--dur-fade`
.2s (a fade or colour change, a small popover), `--dur-sheet` .26s (a sheet
or toast rising), `--dur-feedback` .3s (an answer's rise, shake or roll),
`--dur-slow` .45s (a wash, a pop, a pair clearing), `--dur-push` .36s (a
pushed screen, both ways). Easings: `--ease-standard` for state changes,
`--ease-out` for things arriving, `--ease-decel` (.2, .8, .2, 1) for things
that travel, `--ease-spring` (.3, 1.5, .5, 1) for the one small overshoot of
a right answer or a pop, `--ease-in-out` for a stroke being drawn. Drawn
sequences (stroke order, the end card's choreography),
the spinner and every stagger delay keep their own timing.

**Answer feel** (the games and Kana's pair cards; `shared.answerFeel`,
`.fc-fb-*` in CSS). Fitness-quiet, never Duolingo: each motion under half a second and only
in answer to a tap; colour only means right, wrong or the section. A tile
scales to .97 while pressed. Once answered, the right tile's teal wash grows
from its middle (a layer under the label, so nothing moves) and a ✓ draws
itself in its top-right corner — with a springy .95 press if it was my pick,
or a teal ring that pulses out and settles into the shared 1.5px edge if I
picked another (right and wrong rest at one weight); a wrong pick takes the
same `--wrong-soft` wash and `--wrong-strong` text every game uses for a
wrong answer (dark mode has its own tuned pair, never a mix over the
paper), with a decaying 8px shake and a drawn ✕. That shake is the one wrong
answer motion in every game (Match, Sentences, Word search, Word chain,
Write it), and a right answer never changes the label's weight. Every game's
right and wrong states are that one pair: `--right-soft` / `--right-strong`
and `--wrong-soft` / `--wrong-strong`, always with ✓ / ✕ and a 1.5px inset edge
in `--right` / `--wrong` (on the grey ground a pastel wash alone blends in;
the edge sets the tile apart); How to play's diagrams show them the same way. The other choices stay put,
unchanged -- only states change, nothing hides or re-enters. The English
under a word and the explanation line rise 4px into place;
the counter's number rolls up. **Every game shows its progress one way**:
the count (Match: its clock, the split chip beside it) in the toolbar, and
under the toolbar one progress line (`.fc-mt-prog`, 640px like the board) --
raume's progress bar (`--bar-h`, `--bar-radius`) on `--progress-track`, cut
into a segment a question (a pair in Match, its rounds set apart by an 8px
gap), each filling `--right` teal when right first time or `--wrong`
apricot when missed (the wrap-up bar's `.fc-done-seg-*`). Colour only, as
the row bars are; the finish card lists each ✓ / ✕. Past 30 segments the
gaps close into one bar. No streak meter, no second header.

Every control takes the same focus ring: a 2px `--section` outline at a 2px
offset (the search box included). A table's title row and a Vocabulary
category header ring the whole row instead, rounded (12px / 10px) and inset
like an iOS list row, never a square box hugging the title text. Selected
text takes the section's hue as a clear pastel (a lighter, more saturated
step of `--section`; a deep one in dark), never a grey that reads as the
ground. The page
opens with a **Skip to content** link, out of sight until a keyboard focuses
it, then a white rounded button over the masthead; it moves focus to `<main>`
without touching the hash route. Headings run h1 (the section's name) → h2
(a Vocabulary category, named in full on its fold button: "Around Town, 4
tables") → h3 (its tables); Kanji, with no categories, titles
its tables h2. The Kana group picker and the Settings
study-directions block render as iOS Settings-style checkmark rows — the
whole row is the tap target, the native checkbox is visually hidden (kept
for accessibility), and a CSS tick fades in at the trailing edge on
`:checked`. The standalone Fit to my reviews setting is an on/off switch, not a
picker row: `appearance: none` plus a CSS track and thumb (see "Controls
library" below).

## The Flashcards dashboard

The whole Practice page follows the iOS rules the reference pages do: it sits
on the grey ground (`.page-flashcards` → `--group-ground`, the same as
`.page-vocab`), every group is a **white `--radius-list` card straight on the
ground — no border, no shadow, no coloured edge bar**, and rows inside a card are
separated by inset hairlines (`--row-line`). The five sub-tabs are the shared segmented
control (see "Controls library"), full width on a phone. The dashboard has to
be scannable at a glance, so it holds only today's words, a ring a table and
the streak (`.fc-home`, below), then — only when there is something — Missed today
(`.fc-dash-today`). **Stats** is a white button in
the Dashboard's header (`.done-btn.fc-plain`, the one look of Stats, How to
play and Print wherever they stand), across from
the tables pop-up, so it's on screen as soon as the Dashboard opens. Everything else lives on the pushed **Stats**
screen (`renderStats`, tab key `overview`). Stats reads; Practice plays:
none of its cards holds a button. A card with somewhere to go is itself the
button, a chevron by its name, the whole card the target (`button.fc-viz-card`,
as Studied and Mastered's rows are): Kana to the Kana tab, Puzzles and Games one level
deeper to their Stats, their **‹** reading "Stats" and returning there
(bootstrap.js `backTab`), Kanji to the Kanji section. With nothing played
yet a Puzzles or Games card is one grey line and opens nothing.

- **One card per group** — on the Stats screen, `.fc-dash-stats` (the
  journey — see below — over three tiles: Reviews, Retention, Recall,
  on the journey's three columns at every width so the seams meet; a long
  label wraps under its glyph on a phone), a Highlights row when
  there's news, and then, under a quiet "Details" list header (13px muted,
  `.fc-dash-head`), one `.fc-viz-card` each for
  Card progress (its grey title note the cards' total, "418 cards" -- the
  sum of its bar), Reviews last 7 days and Due next 7 days (each only once it
  has something to chart — an empty chart is no news), Kana ("35 to study now"
  trailing its title row, then Hiragana and Katakana "46 of 104
  practised" over teal bars and the reading speed), Puzzles and Games (always
  there, one card each, side by side when both have runs -- an empty one's
  single line keeps the whole row: two stat cells that hold for every game —
  solved / played and how many in the last 7 days (no streak of their own — a
  finished one counts toward the one streak; each game's own measure is in its
  Stats) — Games' week as the Reviews-this-week bars, only when a game was
  played in it, then the last three as
  44px subtitle cells: the game's name, the date and whatever the result
  doesn't already say ("10 pairs · 2 misses") on the grey line, the result
  right in tabular figures ("9 / 10", "0:21.4") — each fact once), Kanji
  ("12 of 102 known" trailing its title row, as Kana's one figure
  (`.fc-card-head`), a thin 6px bar under it, teal as every progress bar).
  Every progress bar is one component (`progressBarHtml`, tokens `--bar-h` /
  `--bar-track` / `--bar-fill` / `--bar-radius`: 6px, 2px corners, never a
  capsule, teal on a faint ink track) — the
  word counts, a session's bar, Kana and Kanji alike; only Still to learn
  fills a neutral grey (what's left, never a palette's progress hue) and
  What I practised its days in Practice's colour (activity, below) — and a
  Dashboard card's one action is Continue's size (40px rounded rectangle). The two small
  charts still pair side by side on a wide window;
- **The Dashboard** (`.fc-home`): its own cards (`.fc-viz-card`),
  `--card-gap` (16px) apart, colour only in the tiles, numbers, rings and
  charts (a tinted card faded into the grey). A header row: the table
  pop-up leading — Customise's `.cv-table-btn` (the table's tile or a list
  glyph, its name, "3 tables" or
  "2 JLPT levels", ⌃⌄), white on `--control-lift` because it
  sits on the ground (it shares `.bar-capsule`'s rule, as Filter),
  opening the table sheet, multi-select (All tables, JLPT level, Recent,
  each category; a ✓ per row, Done) — and **Stats** trailing. With one
  table and nothing to choose between, the table's name stands there;
- **Today's words** — the wrap-up's figure and bar: "14 / 41"
  (`--game-word`) over a grey "words today", **Start** (the global tinted
  primary; **Continue** once I've practised that day, Kana too) beside it, then `.fc-done-bar`, a segment a word, missed
  `--wrong`, right `--right`, still to come `--progress-track`. Past 44
  words, the most that fit at 375px, one `.fc-bar` with the same shares.
  The whole card is a bigger target for Continue. Nothing due: "All done ·
  more tomorrow" in grey takes its place. Under the bar, only when there are
  any, one grey line, "24 more due outside this selection" (`--fs-caption`):
  information, so it isn't part of the card's tap. No time estimate, here or on the
  Kana card: a guess that misses is worse than none;
- **The rings** (`.fc-trings`) — a ring a table, in Vocabulary's order: the
  ring its row wears (`vocab.ringInner`, same colours) at `--ring-lg` 70px
  round a 48px `.list-tile` with the table's glyph and hue, its name
  (500, `--fs-small`) and one grey line: "14 due today", else "32 of 36"
  studied, else "36 new". A word in two tables or lessons counts in both
  rings; with a JLPT level chosen a ring holds only that level's words. A hidden
  word is in no ring. Three across on a phone; wider, one row up to
  six, then four across. The class table chosen alone gives a ring a
  lesson, the number in the tile. A tap opens the table (that lesson
  ticked), ‹ back to Practice. Past nine tables a Today | All `.seg`
  stands over the card: the tables with words today, or every one;
- **The streak** — one row: the flame tile and "7 days", then this week's
  seven day squares in Practice's colour (activity), today outlined until
  practised;
- **Stats, Words** — under a "Words · All my tables" header naming the
  Dashboard's tables, the six counts as the JLPT card's rows
  (`.fc-jlpt-level`): the name, the figure at row size (ink) with grey "of
  480 words" trailing, a thin bar of its share under them, 14px apart, no
  tiles and no hairlines. Two groups: one card split by a hairline
  (Studied level with Meaning, the seam over the streak card's) while the
  column gives each group 340px, else two cards, one under the other -- a
  container query on the column (`.fc-home`), so the sidebar's width counts,
  not the window's (900px with the sidebar stacks): the counts, Studied, Mastered, Still to learn (its bar
  neutral grey); then the skills, Meaning, English to romaji, Read, each "of" the words
  it's asked of. Studied and Mastered are buttons with a chevron by the
  name (none at 0); each row's 7px above and below make the 14px and its
  tap area. Each pushes its words (`renderWordList`), a grey line ("354
  words · All my tables") with **Print** trailing, then raume's own table,
  A–Z, rings included, its header only on paper. Mastered's name is
  followed by "2 by hand" in grey when any are marked Known by hand (it
  wraps under the name before the figure ever squeezes);
- **...then one card split down the middle** (a hairline; stacked on a
  phone) — left, Streak: orange title tile, "12 days in a row" (the number a
  stat figure, ink), "Longest run: 15 days", this week as seven day squares
  across the half in seven even columns, the bars' day columns,
  (practised filled in Practice's colour, today outlined until practised,
  the rest the bar track), "24 of the last 30 days practised"; "Counts every table"
  trailing its title (`.fc-viz-title-note`) while tables are chosen. Right, "Words practised each
  day": last week's bar (pale lilac) beside this week's (lilac) per day,
  day letters under, the legend carrying each week's total ("Last week
  268 · This week 373"). The bars stretch to the height the streak takes,
  never taller (`preserveAspectRatio="none"`, 88px on a phone);
- **...and** "Last 30 days" with a grey "N words" after it and the Fewer /
  More key at the trailing end of the same row (under the title only when the
  card is too narrow for both): thirty day squares spread edge to edge across the
  card (10 a row on a phone, 15 once they fit, all 30 once they fit with
  the week's gap between), the track when nothing, then four steps of
  lilac up to the busiest day;
- **...then "What I practised"** — the JLPT card's rows: Flashcards, Kana,
  Puzzles, Games, Quiz in the Practice tabs' order, each "15 of 19 days"
  (the figure at the row's 15px) over a thin bar in Practice's colour, the
  days out of the streak's last 30; a grey line under them names the games
  and puzzles not finished in those days; "Counts every table" trailing
  the title as on the streak; no card with no day practised;
- **Activity is Practice's colour** — everything that counts days I
  practised, the Dashboard's and Stats' alike, is `--section`: the
  streak's squares, Words practised each day's bars (last week a pale
  step of it), the 30 days' four steps and What I practised's bars. It
  never means known: progress is teal, what's left grey, tricky honey,
  right / wrong teal / apricot with ✓ / ✕. The streak's flame tile stays
  orange, its identity, as a tile's hue always is;
- **One day square** — a day drawn as a square is the same everywhere: one
  rule for the streak's week and the 30 days, `--day-sq` 24px,
  `--day-gap` 6px, `--day-radius` the chip's 6px, never stretched to a
  column (10 a row plus gaps fit a 375px phone; at 16px the week read
  cramped); the Fewer / More key's swatches are the week legend's 10px;
  a grid of them fills its card by spreading the gaps, never by growing the squares. A new day grid uses it;
- **The journey** (`.fc-journey`, the stats card): three equal columns —
  Kana practised, Kanji known, Words mastered — each a tabular
  `--fs-overview` figure, the screen's lead, with "/total" in `--faint` and
  a 12px grey label: information, not a way in (no button, no hit area;
  Kana and Kanji open from their cards below, Vocabulary from the nav); a hairline, then the three stat
  tiles (Retention reads a grey "--" until FSRS can forecast, as does
  Recall under 50 reviews). No
  levels: a "Level N" made up from words mastered was invented points, and
  the Words column already counts the real thing.
- **Highlights** — one tiled 44px row in a white card under a list header,
  its sentence at a row's second-line size (13px), as the wrap-up's news line
  (8px above and below its line, so a line wrapped on a phone isn't cramped),
  only for real news (the last 7 days' reviews up 15%+ on the 7 before, ten
  or more in each; else a new best Match pace in them); never "fewer", never
  an empty card;
- **stat tiles** — a plain figure over a caption, no edge rule; each caption
  leads with a 12px `--faint` glyph (flame, cards, check, target), as iOS
  Health marks its summary cards — never coloured. The empty dashboard ("No
  flashcards yet") carries the one large muted glyph (44px). Colour stays
  sparing: section tone only for what I can act on (tint, hover, current,
  focus); semantic green / red / amber only for state (a table's complete
  "N / N" count is `--right-strong`, not the section tone); titles are ink.
  Settings value rows carry no icon tiles — iOS puts tiles only on rows
  that open another screen. The one signal
  is **Retention**'s figure turning apricot once it drops under the
  Settings target (`.fc-stat-attention`). What the figure means sits behind a
  small ⓘ after its label, shown only when tapped — explanations never stand
  on the screen taking space;
- **Card progress** fills in one hue, as a word's ring does — neutral slate
  `--fc-state-new`, half-strength teal `--fc-state-learning`, teal
  `--fc-state-review` (New → Learning → graduated-to-review). The legend labels
  each, so colour never carries identity alone;
- **Reviews last 7 days** bars are a mid lavender tint; today's bar is the full
  deep `--accent-strong` with its count and label the same colour and weight,
  its label "Today" as in Due next 7 days and the Games chart;
- **Due next 7 days** reuses the Reviews-this-week bar language (same
  lavender tint, deep `--accent-strong` for the first column) with its own
  `.fc-due-*` classes, and pairs beside it; Card progress spans the full width
  above the pair. Nothing due → a single line instead of seven flat baselines;
- **A word on one line** (`.fc-word-line`, `vocab-index.js` `wordLineHtml`): the
  one row of Missed today and the Stats' Tricky words. The word (a verb's
  dictionary form) at `--fs-jp` with 10px furigana, its romaji · meaning from 42%
  (48%, no romaji, on a phone) and an apricot "N×", all centred on one line, with
  the furigana's room over it so the pair sits in the middle of the row. A
  sentence stacks, its meaning under it.

Secondary buttons everywhere (`.fc-btn`)
are white rounded buttons with accent text on `--control-lift` — never a grey tint. **Kana**'s group pickers and **Settings**' / **Help**'s
sections are the same white cards; a picker's rows are checkmark rows with inset
hairlines (the `legend` is floated into flow so a browser doesn't paint the
card's background from the legend's midline). The sync chip is a tinted rounded rectangle
with no outline, and the sign-in fields are one borderless white card, labelled on
the left with no placeholder text (the label already names the field). Signing in
belongs to no section, so every Sign in (the sheet, Notes' button) wears
Practice's colour (`.account-tone`) wherever it opens. Signed
out, Practice is one centred column: the raume logo (no "Practice" title over
it -- two names stacked), a grey line, the fields, **Sign in** as the primary
button across the form, then **Forgot password?** as a link and **Use
without an account** as a white button; a password reset leads with ‹ Sign in --
the column centred under the nav wider, as an iPad sign-in is. A screen's one action (Sign in, a table's Study, a setup's Start) is
always the same primary button: iOS's tinted style -- a wash of the section
(`--btn-fill`) with its word a step deeper, 40px, body type, as
wide as its word. Never a bar across the screen: a big button only takes
room from the content. Sign in alone spans its form, under the fields.
Games and puzzles use it too: a finish, pause or round-break card's Play again /
New puzzle / Resume / Next round, a game's Next, an empty state's action. A
solved puzzle's finish card is the games' one, standing over the solved
grid.
Anything beside it (Stats, Restart, End game, Try again, Show answer, the
writing pad's too) is the white button (Controls, above), 40px in the
action's row: the action stands out by its pastel wash, not by its size.

**Puzzles** (and Games) open on their **setup screen** (above, Controls),
each style a one-line tiled row as in Settings (44px, a name and a tick, no
description -- How to play holds that): a deep glyph on a pastel of the
style's own `--tile` hue (`MODE_TILES` in crosswords.js), the hue its Stats wear, so
no two styles in a tab share one; then the chosen style's own card of
pop-up rows under its name, **How to play ›** and **Stats ›** as push rows
in a card of their own (`.set-push`, as Settings opens a screen), and
**Start** alone under them (the primary button, its normal 40px, never
wider); a game left part-way turns **Start** into
**Resume**, the quiet **New game** beside it and one grey line under them
("Unfinished game from 19:43 · 3 of 5 right so far");
**Start** puts the puzzle first, under one toolbar row, as an iOS game
screen -- a focus mode like a review: the masthead, the Practice title bar and
tabs and the phone's tab bar hide while `#fcXwBack` is on screen (`:has()`, no
JS flag): **‹ and the name** leading (back to setup), and trailing
only what I use mid-play — a puzzle's faint tabular count ("2 / 10" words
filled, a word search's found), then **Hint** and **Check** as white
buttons (`.done-btn`; "Reveal a
letter" / "Reveal a word" as Hint's title) — then ⋯. Games keep their own
row (Hint, pause, count or clock), **New game** in ⋯ at every size. A
puzzle's ⋯: New puzzle, How to play, Reveal puzzle / Clear / Save as PDF,
Stats. **How to play** (also a word beside
Start on the setup screen) is the iOS sheet the confirmations use: one
title line ("How to play Match"), then two or three steps packed close
(10px apart), each a UI diagram in a 148px-wide `--group-ground` well as
tall as its drawing beside a 15px title and one 13px muted line
(`js/flashcards/how-to-play.js`). The diagrams
are made of the app's own pieces at fixed sizes — white chips, letter
squares, the answer field, the section-tone ring for
"tap this", `--right` for right, `--wrong` for wrong — never pictures or screenshots, so they
stay sharp, keep their shape at every width and follow the screens they
show. **Words from** is one multi-select checklist (Mail's mailbox picker,
not a menu of one): Flashcards ticked on top, then every table by category
as checkmark rows under a "Words from" title with **Reset** (regular
weight, dimmed while it's only Flashcards: clears every ticked table at
once) — each
category a grey list header over a white card of 44pt rows, grouped as
the Options sheet is — tick as
many tables as I like; ticking one leaves Flashcards, ticking Flashcards
clears the tables, unticking the last table goes back to Flashcards — in a
glass popover under the setup screen's Words from row
(`.fc-xw-sheet`, the Options pattern) — a bottom sheet over a scrim on a
phone — staying open while I tick, closing on an outside tap or
Escape. The title and search stay put; the list scrolls inside, about
four tables tall with half the next peeking, so the popover never covers
half the screen. No pills over the content: an earlier row of four setting pills
plus a row of actions read as a settings screen stacked on the game.
**The crossword's play screen** (`.fc-xw-play`, P14). Under the toolbar,
the games' progress line, here 3px and unbroken, filling in the accent
lavender as words fill. Then the **clue line**, straight over the grid on the
ground (no card): the number and arrow in the tint ("6 →"), the clue in ink
on one line, ‹ › at its end stepping to the previous / next clue (44pt
each); 19px, 17px on a phone. It shows the first clue from the start and
Check's verdict until the next square. The **grid** is the centrepiece,
straight on the grey ground: white squares 1px apart over `--line-strong`,
blocks (and an arroword's clue squares) a grey a clear step darker than the
ground, 8px outer corners. `fitGrid()` sizes the squares from the room the
grid really has, never past it (96px at most, 22px before it scrolls
sideways), into one constructed sheet (no inline style): kana 0.44 of a
square in the Japanese face at 400 (the reference tables' Hiragino, never
a heavy fallback), the number 12px faint in its top-left corner (10px, then
8px in small squares, the kana stepping down and right clear of it).
States, each distinct: the word I'm in a clear lavender wash (`--xw-word`,
the accent at 34% on paper), the square I'm on a step deeper (`--xw-here`)
with a 2.5px inset edge in the tint -- never heavier type; a typed letter is
ink on white, right or not (a right one locks), until its whole word is
right: then every square of the word takes `--right-soft`, my letters still
ink (only whole words, so no lone square gives an answer away); a letter Hint
or Reveal gave is `--right-soft` with teal kana; a wrong one after Check `--wrong-soft` with
an apricot ✕ in the corner. The **clue list** is one white inset list of 44px
rows: the → / ↓ in an 18px gutter on its group's first row (never a row or
the words Across / Down), the number, the clue in full (a long one takes a
second line), and a lavender dot once every square of the word has a letter (the row goes faint
too), the word search's teal ✓ in its place once every square is right; a full-width line starts the ↓ group; the clue I'm on wears the word's
wash, its number in the tint, and scrolls into view inside the list.
**Layouts**: landscape (iPad, a desktop window, which takes the whole width
in play) -- the grid column (1.6 to the clues' 1, wider where the height lets
the grid grow, the clues keeping 300px) and the clue column 32px apart, the
grid filling its column's height, the list level with the grid's top and
scrolling inside it, **Notes** under it. Portrait iPad -- the clue line, the
grid centred up to 58% of the screen's height, then two columns: the → list
| the ↓ list with Notes under it, each scrolling on its own. Phone -- the
clue line, the grid across the width, the one list scrolling in what's left
(the keyboard only ever covers the list), no Notes. **Notes** is a "Notes"
list header over a plain white `--radius-card` textarea, three lines tall
and growing with what I write; it belongs to the puzzle (blank on New
puzzle). **Arroword**: the same frame; its clues are in their squares (11px
and up with the square, at most three lines; a long clue shows a shorter
form -- bracketed words dropped, then its first meanings), so landscape's
clue column holds only the clue line and Notes. Where the squares are under
50px (a phone) each clue square shows its arrow alone and the clues are
listed under the grid, rows led by the group's arrow, no numbers. Moving
square to square focuses without the browser's scroll; the page moves only
to bring a hidden square (and its clue line) back into view.

A **word search**'s list is the English alone; with setup's **Write the
Japanese first** switch on (off by default, a switch row under the value
rows), each row carries the app's in-row text field (the one my own words
are edited in) for the word I'm hunting for, empty
(no placeholder), the same width in every row however far the English
wraps; hidden once the word is found, the answer
taking its place, so
it has no Notes pad. It swaps Check for a quiet "3 / 15" count — Listening's
format, short enough for a phone's action row; "3 of 15 words found" for a
screen reader — (teal once all are found) and draws no cell lines — a lined grid reads as a crossword.
The letters sit on a white grid card (`.fc-xw-gridwrap`), 44px
squares (a full touch target; 20px letters, 18px on a phone) shrinking with
the row so a 40-word block fits a phone — past ten columns 38px squares and
smaller letters — romaji set in capitals. In Japanese, setup's **Furigana**
switch (on by default) puts each kanji's reading at the top of its square
(`--fs-furigana`, `--furigana`), every letter stepped down 7px so all share
one line; a three- or four-kana reading narrows to its square in a dense
phone grid (`cqw`). A compound's stored reading is split kanji by kanji
(`splitReading`); one read as a whole stays bare. A found word shows its
kanji under furigana, as the tables set it. The list sits under the grid at
every width (side by side, the long list left an empty stretch under the
grid), its words A–Z in as many columns as fit, up to three, reading down
each column (`fitWordList`: 200px a column, 300px while the rows carry the
field); a column's first row draws no hairline. A found
word is a soft `--accent` capsule under its letters (SVG lines in cell units,
so no inline style); the line being dragged is the section tone, a tapped
first letter a round section-tone fill, and a line that spells nothing gives
a small shake (none under reduced motion). The list is one inset-grouped
card headed "Find the Japanese for", 44px rows with the hairline inset to
the text: the English leading, and once found the reading in grey as the
trailing value and a teal checkmark after it (its slot always held, so
nothing shifts).

**Match** keeps ⏸ (a bare 32px glyph, like ⋯; dimmed on a break or at the
end; while paused it turns ▶ and resumes, in every game), its clock where the other games keep their count (tabular, teal once
done) and ⋯ (New game / How to play / Restart / Stats) in the toolbar.
After each round, once a best on the same words exists, a small split
rounded rectangle sits before the clock ("−1.4s" on `--right-soft`,
"+0.9s" on `--wrong-soft`); the progress line under the toolbar
(Motion › Answer feel) groups its pair segments by round. The board is two columns of solid
white tiles on the ground (`--control-lift`, `--radius-tile`), at least 56px
tall and up to 84px on a tall phone (9.5svh) so the board fills the screen
rather than leaving its lower half empty, every word centred: the Japanese
the lead at 20px medium (romaji 16px medium in its place), the English at
`--game-answer` (17px, every game's answer size) in the softer `--ink-2`.
The columns are one grid of rows, so a two- or three-line
English tile makes its whole row taller and every tile stays level with its
neighbour. A new round's tiles rise in row by row (30ms apart); a press
sinks a tile to 97%; a picked tile takes an inset tint ring and faint fill; a
right pair turns `--right-soft` / `--right-strong` with a ✓ and its 1.5px
edge, then the two tiles draw together -- each halfway to the other,
shrinking to 92% -- and fade as one (160ms for the ✓, 240ms to meet, so
the clock loses nothing), their places kept so nothing under my finger
moves; a wrong pair washes `--wrong-soft` / `--wrong-strong` with a ✕ and the
answer shake. Match's marks draw at once, with no wait, since a wrong pair
lets go after .45s.
Reduced motion keeps only the colours. The break and end cards rise in as a
continuation of the board, and under each sits that round's (or game's)
pairs as the missed-words card: the ones I missed first, a clay ✕ before
them, a teal ✓ before the rest, the word (furigana; its romaji hidden until a
tap, the word centred in the row until then, the row's height fixed) left
and its meaning right. The end card (the header gone; the card has the
time) plays once, in order: the time large (46px, semibold, tabular)
counting up over ~700ms; a "★ New best" rounded rectangle in the section wash popping
in; one grey line ("2.1s faster than before · 10 pairs · 1 miss" / "0.8s off
your best · …"); a 120px ring drawing closed around the pace per pair ("1.6s
/ a pair", a stat figure) in the medal's hue — gold `--tile-amber` under 2s, silver
`--tile-slate` under 3s, bronze `--tile-clay` under 4s, the section tint with
no medal yet — on an 18% track, the tier named under it in its own ink and
what the next tier needs in grey; then, over a hairline, "Last 10 games" /
"Your 2nd fastest of 14" and a full-width sparkline of those runs in the
section tint (higher is faster) that draws itself, this run's dot popping
last; then the
primary Play again, the card's one action, and under the
card a Stats › push row in its own list card, as on the setup screen. Listening's end card has two quiet stat cells (this game's accuracy,
my average over all games). **Pause and breaks** use that same white card over
the board, kept small and lead-aligned since the toolbar already shows the
count or clock: *Paused* at 17px, one grey line ("3 right so far",
"Round 2 of 3"), then one row of the primary Resume and the quiet Restart
and End game, the board's tiles hidden
rather than dimmed so a stopped clock isn't study time; between rounds,
"Round 1 of 3 done" with that round's time large, its misses and the split
against my best on one grey line, "Your fastest round yet" in teal when it
is, and a filled Next round — the clock stopped. A game ended early shows its
card with "Ended after 1 of 3 rounds" and a faint line saying what counts
("The 5 pairs I finished count in my stats; a best time needs the whole
game.").

**Word chain** keeps Listening's toolbar ("3 / 10", ⏸), with *Skip this
link* first in ⋯. Typed, never tapped:
the chain so far is a sideways-scrolling row of white chips
(`--control-lift`, 14px corners) — the written form at 17px, kanji with
their furigana, the kana it links on in `--section-strong`, semibold, on a
`--section-soft` wash with 3px corners (in the furigana when that's where it
is; 1px apart when two sit side by side) so the link reads at a glance — the newest sliding in from the right. Under it a white card:
a quiet "Starts with", the kana at 44px in `--section-strong` (the word
it comes from is the trail's last chip, so the card doesn't repeat it),
and a bare ⓘ in its corner opening
the rules as a glass note. Then the field: a 44px white rounded button like the
search field (15px text, a section ring on focus) with a 36px filled ↑
circle inside its trailing end; romaji turns into kana in it as I type.
**Hint** sits beside it as a white button -- in thumb reach above a phone's keyboard, by the field on
iPad and desktop; its steps are the row's own English (first meaning,
then the others and the grey note, then the word).
One line under it (kept tall enough not to jump) says what went wrong in
apricot, with the answer shake on the field, or shows a hint. Under the finish card, a "Your chain"
list header and a white inset-grouped card in the tiled-row style (`.set-row-tiled`):
one 56px row per word in order, a 28px tile saying how the link went
(slate flag for the first word, green ✓ right, amber ! missed — glyph and
hue, named for VoiceOver), the word at 17px with furigana over its romaji,
the English trailing at 15px grey, hairlines inset to the text. Its Stats hue is slate.

**Game furigana is set like the tables'** (2026-12-02, crosswords.js
`rubyHtml`): the W3C's Japanese layout -- each word's reading centred over
it, hanging over kana by up to half a character and never past the tile.
Unlike a table's tall line, a game line gives each reading its
height above the kanji, so nothing above it is ever written over.

**A game card holds only what's on screen** (2026-12-02): whatever an
answer adds beyond filling the blank — Sentences' romaji and ▶ (none in Meaning) — sits
under the choices, over Next (`.fc-next-stack`). Nothing I'm tapping moves,
and no card keeps empty room for an answer to come.

**Game cards share one type scale** (2026-12-02, `--game-*` in `:root`):
`--game-word` 30px for a Japanese word asked (Listening's
revealed word), `--game-prompt` 19px for an English prompt
(Sentences, and the Japanese of a tile or a Verb form choice), `--game-answer` 17px for the answer once shown
(Match's romaji too), `--game-sentence` 22px for a whole sentence on the card
(Particles, Meaning), `--game-note` 13px for a note or the romaji. A Japanese
word is 400 in every game, as in the tables and the word's panel; only a
particle, and the kana that links two words in Word chain, is 600. **The answer appears where the question was**:
Particles' circles and Verb form's rounded rectangle fill with the right form, all in the right answer's teal, popping in
left to right (`.fc-ans-in`, 60ms apart; none under Reduce Motion); my
wrong pick stays beside it in apricot, as a teacher's red pen leaves the
mistake next to the fix.

**Sentences** keeps Listening's toolbar and card: the English at 19px, then
the line I build — a `--group-ground` well (14px corners, at least 60px
tall) that wraps like text, "Tap the pieces in order" in grey while empty.
The well holds the whole sentence's height from the deal — an unseen copy
in the right order shares its grid cell, plus a line for any order that
wraps longer — so the bank never drops under my finger. On the last piece
each placed piece washes teal with a ✓ or apricot with a ✕ (a small round
badge on its corner, so its width never changes), a wrong line shakes, and
a beat later the pieces slide into the right order in the same well (a
flex order per place, `--dur-push` on `--ease-decel`); the ✕ stays on what
I had wrong. Show answer marks what I placed and pops the rest in at
their places, in teal. The bank below is
Match's white tiles sized to their words (44px tall, `--radius-tile`, the
Japanese at 17px (`--game-answer`: the pieces are the answer) with 10px
furigana, particles lavender; every piece's word centred in the tile on one
line across the bank, a reading in the room above it), a used piece dimmed in
place; placed pieces keep full strength once the round locks, so a wrong
order stays readable. The answer rises in under the bank: the line already
reads as the sentence in Build, Particles and Verb form, so only its
romaji and ▶ follow (and "Also right, as written" with the table's order
when another natural order was right). Its Stats hue is
blue (puzzles' blue never shares the Game stats screen). The English →
sentence review card uses the same well and bank inside the review card,
with Show answer · Check under them in place of the answer field; once
checked only my marked line stays, and the answer well shows the sentence
at 19px (the game's sentence size, not a word's 30px), its romaji on a tap. Its **Particles**
exercise sets the sentence at 22px with each particle a **circle** to fill —
how a Japanese worksheet marks one (2026-11-26), never [ ＿ ] — a kana
wide: a 1.5px outline while empty (the next one the same ring in the
tint -- every circle one thickness), my choice inside in particle lavender once
filled; marked, every circle fills teal with
the right particle, a wrong pick in front of it at .7em, apricot and struck
through (in the line, so it never meets the furigana of the line below). Six
choices under the card are the bank's rounded chips, particle lavender, always in
one order (は が を に で へ と も の から まで より か), semibold like every
particle in raume. Answered, what each particle does there is captioned
under its circle (`.fc-sp-role`, `--fs-micro` grey, centred) in a sentence
of up to three blanks; its line is taller from the start (line-height 2.8,
`.fc-sp-roomy`) so the caption sits inside its own line box, clear of the
furigana below, and answering moves nothing. When two captions would meet
or one would pass the line's edge -- or past three blanks -- a dt/dd grid
under the romaji and ▶ names them instead, one row per particle (`.fc-ss-why`,
the same pattern as a word panel's Particles section: the particle semibold
lavender in the `dt`, what it does in grey beside it in the `dd` -- 2026-12-07,
replacing a run-on line joined by "·" that read as one long sentence).
**Verb form** draws the
verb's blank as that circle made long — a rounded rectangle a few kana wide — and
offers the four forms as Listening's 2 × 2 choices at 19px with furigana,
**always in the same places**: present on top, past below, the negative on
the right, named by grey axis labels (Do · Don't over the columns, Now ·
Past beside the rows, the word panel's Forms header voice). Each form's
stem stays ink and its ending takes the tint (`.vf-end`, shared with the
word panel's Forms; an answered tile's state colour wins); a long form
wraps only between the two. The grid itself teaches the pattern, so it
stays 2 × 2 on the narrowest iPhone too (the forms drop to 15px there;
Listening's own grid stacks). A closing 。 never starts a line: it holds on to the blank before
it, the verb's rounded rectangle or a particle's circle. Every sentence in the game
wraps as the sentence tables do — only between its pieces, never inside a
word (食 / べに), into even centred lines (no lone い？ under the rest) — and
a particle's romaji never shows inside a tile: tapping it is the tile's. Answered, Listening's ✓ / ✕
marks the choices and the blank fills teal with the right form, so the line
reads as the finished sentence; under it only the romaji and ▶. Particles'
and Verb form's card then takes the answer's state as an answered tile
does: a 1.5px inset edge in `--right` / `--wrong` and a ✓ / ✕ in its
corner. **Meaning** sits in the same white card as every game's question,
the sentence at 22px, left-aligned, as a teacher writes it on the board -- each utterance on its
own line, a line breaking only between phrases. Its speaker (the row's
tinted glyph, 44pt) keeps a column of its own beside the first line, as in
a table row, never glued to the last word. No romaji, before or after
answering -- the furigana give every reading -- so nothing appears. The three
English choices stack full width as Listening's tiles: sentences are too
long for its 2 × 2.

**Numbers** is Listening's card and toolbar with a typed answer. Under the card
one tile holds the digits at `--game-sentence` with their unit (円, 月, 日) at
`--game-answer` and a tint caret; under that a 3 × 4 pad of Match's tiles, 10px
apart: the digits, 月 / 時 bottom left when there are two blanks (else empty)
and delete bottom right. Check is the 40px primary in Next's row and turns into
Next after a miss, so nothing moves; the card keeps room for a two-line
reading. A miss splits the answer tile in two, mine apricot and the right one
teal, with every answered tile's edge and mark. No keyboard opens over it.

**Listening** keeps Match's toolbar, with a quiet "3 / 15" counter where the
clock was. One white card is one row: a 52px round speaker button in iOS's
tinted style -- a pale wash of the section tint, the tables' speaker glyph
in the tint, never a solid disc or a media ▶ (it says a word, it doesn't
play a track); a press scales it to 94% -- and beside it,
left-aligned, a grey "Tap to listen" — or, once answered, in the same place,
the word as written at 20px (an eleven-kana greeting stays on one line) with
its furigana, and under it its romaji, covered (its room kept) until I tap
the word -- the one tap-to-reveal of every game word list (Match's round
pairs, the missed words), as Cover answers reveals a table cell. The card is always one height -- room for a kanji
word with its furigana -- so the choices never move. Under the card, the four choices are Match's white tiles in
a 2x2 grid (one column under 380px), centred, each 80px tall from the
start. After an answer the right one washes teal with a ✓, a wrong pick
apricot with a ✕ (the mark, not only the hue), the other two stay as they
are; every choice then shows its Japanese under its English (Match's
Japanese size, furigana, no romaji, a small tinted speaker glyph) and a tap
on it plays that word, so a miss is two sounds to compare -- the tiles had
room for that line all along, so nothing moves; Next (filled) appears only after a
wrong pick. The end card is Match's; the missed words sit under it as Word
chain's chain does (`missedListHtml`) — a list header with no colon
("Words to listen to again"), then their own inset-grouped white card of
hairline rows: a round grey speaker, the word and its reading, the English
trailing, never as rows inside the result card; a word missed twice is listed once.

Saved as a PDF (`js/flashcards/puzzle-pdf.js`), a puzzle is a worksheet drawn
on A4 canvases at ~200 dpi — never the browser's print engine, which laid the
grid out differently per browser: a 20pt 600 title (the style), one grey line
under it (source · N words · script), the grid centred as a bought puzzle
book prints it — only the squares a word uses, no blocks, every edge one
shared hairline, no fill but the faintest grey on an arroword's clue squares
(squares up to 12mm for a crossword, room to write a kana; 13mm for an arroword —
its clue text shrinks 5.5→3.6pt to fit whole words in up to three lines, never
breaking a word — 12mm for a word search's letters, in one rounded frame), then Across and Down as
two plain columns — a rule under each heading, no cards, no row rules, a grey
tabular number column — flowing onto more pages as needed. Portrait unless
landscape buys clearly bigger squares. The last page is **Answers**: the
filled grid, or the letter block with each word ringed in a teal outline (no fill) and the words
with their answers. The browser-print rules (`body.print-only`) still cover
the reference tables. A printed reference table is an iOS inset-grouped card drawn
in line on white paper: the table's name at 15px with its glyph in grey,
then one rounded (10px) mid-grey hairline frame, lighter hairlines between
rows and between the two columns (writing lines on a Cover-answers sheet),
small grey column labels, no card fill, and a 24px gap before the next
table. Rows keep the screen's shared first line (the word and the English
on one line, furigana or not) with a little more room above for the
reading; the frame is drawn on the edge cells, so a table split across
sheets closes at the foot of one and reopens under the repeated header.
The browser's own Print (Cmd+P) takes the same rules (`beforeprint`): the
open tables or a search's results as the targets, with no highlight; with
every table closed, `body.print-list` prints their names, a 13px line each
under its category.
Only a table that fits one sheet is kept whole; a longer one starts where
the last ended, and a table's name keeps its first rows with it. A sentence
table frames each stacked row down both sides, a light rule over each
sentence. Paper never takes a fill, to save ink: every wash, band and
callout prints as white with a hairline. A column switched off or Cover
answers prints that column blank, a sheet to write the answers on.

**The session wrap-up** (`shared.sessionSummaryHtml`, for word sessions and
Kana alike) is the session's own words, not a dashboard: the review card's
white card, lead-aligned, in three layers -- 560px like the card on a
phone or narrow window, Practice's whole
`--column-w` (760px) from 900px up so the word grid reflows into
more columns instead of making me scroll. **The score**: Done at its top
right (the button every sheet's Done is); "7 / 9" at `--game-word`
600, the total in `--faint`, its noun under it ("words right" — words, never
cards, so it always matches the tiles); raume's progress bar (`--bar-h`, `--bar-radius`) cut into one segment per word,
`--right` teal or `--wrong` apricot, the missed first as the tiles are; one
grey line only for news (Ended early, a ring closed). **The stats**:
a `--group-ground` strip of cells, each a pastel glyph tile (`.set-tile`), a
stat figure and a micro caption (the tile beside them, over them on a
phone, where three across leave too little room for "12 days") — time (with the card count), the streak,
words mastered when any were. **The words**: one tile each (Japanese with
furigana at `--game-answer`, `--radius-tile`, Match's word-tile height
`--word-tile-h`, `--tile-gap` apart) in an auto-fill grid (84px columns,
packed dense); a word never breaks inside itself: wider than a column, its
tile spans as many as it needs, measured against the real columns
(`shared.fitSummaryTiles`, again on resize), the whole row at most, where a
sentence breaks between phrases only; a verb shows its dictionary form
alone. The grid sits under a 15px header carrying the verdict badge and a count: *To look at
again* first, on `--wrong-soft` in `--wrong-strong` (a word is missed when
any of its cards was), then *Right* on `--right-soft` in `--right-strong`, the bar's colours. Tiles hold only the
Japanese: no romaji, nothing to tap. Furigana is 10px, as on the games' word tiles (an
agreed exception to the 11px floor), starting where its kanji start, set as a game's word tile sets it
(`vocabIndex.wordTileHtml`), so a reading wider than the word counts in its
width; a word ending on its kanji (郵便局, 五) centres its reading over
them, overhanging both sides equally without widening the word (agreed), and each tile centres its word and reading together, as Match's do;
plain kana, no tap-for-romaji. One tinted button under the
tiles: Keep going when more cards came ready, else Play a game while the Play
ring is open; with neither, Done alone. No rings here (they live on the
Dashboard), no sound, no confetti. The score takes focus so the outcome is
read, with no focus ring drawn round it.

The review card's rating row needs a fourth hue: Again / Good / Easy reuse
`--wrong` (apricot) / `--right` (teal) / `--accent` (lavender); Hard gets the
honey `--fc-hard`, also a Tricky word's ring.

A session is the one screen where the masthead, the main nav, and
Flashcards' own title/sync-status/tab row step aside: `body:has(#flashcardsPage
… .fc-review-card, .fc-session-done)` hides them (`css/site.css`, "Review
flow") for as long as either is on screen, and the tabpanel gets a
viewport-relative `min-height` so the card centres in what that frees up
instead of sitting pinned under a stack of chrome it doesn't need. One CSS
rule covers both the vocabulary and Kana review cards, since they share the
same markup — no session-state flag to keep in sync in JS.

**Stats** (`puzzle-stats.js`, `#fcPanelStats`) is a pushed screen like
Settings — "‹ Practice", a large "Puzzle stats" / "Game stats" title — in the
Settings model: the style as a title menu ("Word chain ⌄", the game screens' control — five game names were past a phone's segmented control),
then the headline as Fitness / Game Center lead with it: one white card of
three big figures (the style's measure — best per pair / word, or accuracy —
played, day streak) split by hairlines; then grey-headed white cards of
44px rows (Overview; Personal bests, each row a disclosure with a trailing
chevron that turns, a quiet "N games" under the setup, its history opening
inline; Tricky words as the Dashboard's one-line word rows — with Practise these as the card's
last row in tint text, iOS Settings' action row), and Reset as a lone
apricot-text row in its own card at the foot. Reset asks first with an iOS
**action sheet** (`.ios-confirm`, `confirmSheet`): up from the bottom on a
phone over a dimmed page — one glass sheet holding the grey message ("Every
Match game so far is cleared…"), then raume's own 40px buttons side by side,
each as wide as its word: **Cancel** (focused, so Return backs out) and
**Reset Stats** in the delete colour; a centred 320px alert of the same parts
on a wide window. The sheet is the table sheet's
grey ground, so its buttons and fields are the white ones; two ways to go
(Sign out with unsent reports) are rows in a white card, Cancel in the head. It's the one confirmation
in the app (`RaumeStudy.shared.confirmSheet`, optional semibold title over
the message) — Restore a guest backup (**Restore**) and deleting one of my own
tables (**Delete Table**) use it too; never the browser's `window.confirm`.
With `safe: true`, for the rare sheet whose action destroys nothing (an
account backup's **Save…**, its merging **Restore**), the button is the
primary (`.fc-btn-primary`) instead of red.
Something that went wrong (a failed sync, a name that isn't allowed, an
image too large) is the same sheet as a notice (`shared.notice` /
`failNotice`): what happened as the title, why in grey, and **OK** in
Cancel's place; never the browser's `window.alert`.
Every sheet built when it opens (this one, How to play, a medal, the Notes
sheets, Customise's table pickers, Report a Problem, Sign in, the Journal's
sheets, a note's picture viewer) opens through `shared.openSheet`: it
replaces one of its kind, closes on Escape or its scrim and hands focus back
to what opened it. A new sheet uses it, never its own copy of that plumbing.
The panels that live in the page and are only shown (Options, the kanji
sheet, the word panel, the icon picker, the account, table and row menus,
a puzzle's menus) keep their own code: each layers more on top (arrow keys,
the kanji pager, closing when focus leaves, one menu closing another).
What can be taken back doesn't ask: it happens at once and offers **Undo**,
as in Mail (`.undo-toast`, `RaumeStudy.shared.undoToast`) — a glass bar
centred near the bottom (just above the tab bar on a phone, just above
the keyboard while one is up), what happened on the left ("Row hidden",
"Table hidden", "Word hidden", "Word deleted"), the white
**Undo** button on the right. Never over a review's cards: there it is
**Undo rating** in the ⋯ menu, shown only while there is one to take back; only
a session's last rating, on its wrap-up, uses the bar.
Six seconds, held while pointed at or focused (a rating's ends at six all
the same: by then it is on its way to the account); a new one replaces the last;
`role="status"` announces it without moving focus; it rises in, or just
appears with reduced motion. Personal-best rows are
subtitle cells: the source as a one-line title, "Hiragana · 10 words · 3
games" on the grey line under it. The
trend ("Last 30 games") is a dataviz single series: one 2px accent line on a
hairline baseline, better always up, the newest game a dot ringed in paper,
and two quiet captions under it (the best value, which way is better) — no
gridlines, no axis numbers; tap a point (there's no hover on a phone) and
its date and value replace the best, as Health shows a selected bar. A
finished game's card holds only Play again; Stats is a push row in its own
card right under it.

The sub-tabs are five segments (Dashboard / Kana / Puzzles / Games / Quiz) —
as many as an iOS segmented control holds and still reads at a glance.
Quiz's setup is the games' one column (grey header, one white card of rows:
Words from, Card types › pushing Settings' switches, Words and Questions as
plain values, then a Stats › push row and Start). Its round is the review card with **Next** (the
primary button, centred 16px under the verdict) in place of the ratings, and
under the card its own list, Earlier answers: a row per card type, the
wrap-up's segmented bar (last ten tries) and "3 of 4" in grey. **Stats ›**
over Start opens Quiz stats, the games' Stats screen with no style to
pick: accuracy · rounds · days streak as the games', Overview (questions
answered, time, words asked, longest streak), By card type (the same rows as
Earlier answers, % right), the rounds' trend, Best rounds, Tricky words with
Quiz these, Reset. A white button in one row with the primary takes its
height, type and inset (`--word-h` / `--word-fs` / `--word-pad`): the two
differ only in fill. Settings and Help
are white buttons at the title's trailing edge (an iOS navigation
bar's right-hand items) and open as pushed screens: a "‹ Practice" back
button above their own large title, no segmented control (Help is raume's
one Help, opened at Reviewing). A pushed screen
(Settings, Stats; each with its own address,
`#practice/settings`) slides in from the right over the screen it
came from, which eases a third left and dims; Back runs it in reverse and
puts me back where I was scrolled; as a session ends the review card
turns into the wrap-up. A View Transition (`bootstrap.js` `render`,
`html[data-vt]`), the tab bar and top bar held still as their own layers
(named only while it runs — a named element is a backdrop root and would
stop the top bar's glass blurring). No View Transitions or Reduce Motion:
the screen just changes; a transition that hasn't started within 300ms is
skipped, so the change never waits on it. The active sub-tab
(`.fc-tab.active`) is the raised segment of a segmented control; the active nav link (`.site-nav-link.active`) is a soft rounded rectangle in the
section tone — clearly the live one against the muted rest.

The review card itself is a plain white card (no border or shadow); the answer
panel under it is unboxed — the large answer text does
the work — and the rating row is four equal grey tiles under it, each
label coloured in its own tone rather than a separate chip.

## Dark mode

Not just an inverted palette — a few weights are tuned separately where the
light logic doesn't carry over:

- text fields get their own fill (`--field-fill`) and border (`--field-line`) —
  a well *below* the page ground, so an input reads as something I type into
  rather than a raised panel;
- the grouped ground is *darker* than the cards (`--page-bg` under `--paper`), so
  cards read as raised without borders or shadows, while table row rules gain a
  little (`--row-line`) so they don't vanish;
- every accent hue is lightened but kept muted so it carries against the dark
  without turning neon — the five section tones, the lavender/teal accents,
  the particle lavender, apricot and ochre all re-pitched in the
  `:root[data-theme="dark"]` block;
- `--furigana` drops a clear step below `--romaji` again (it collapses to one
  tone otherwise), still clearing AA over `--paper`.

Theme state: an explicit **Light** or **Dark** choice is stored; absent means
**System**. `js/theme-init.js` applies it in `<head>` before first paint, so
there's no flash.
