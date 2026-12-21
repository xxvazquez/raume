-- raume study: Flashcards schema
--
-- Run this once in my Supabase project's SQL editor (Dashboard -> SQL Editor
-- -> New query -> paste -> Run). See docs/supabase-setup.md for the full setup walkthrough.
--
-- Supabase is the sole authoritative store for user learning data. It never
-- holds a copy of the vocabulary itself (that stays in data/vocabulary.js, in
-- Git) -- only a reference to each entry's permanent id ("v0001", ...) plus
-- the per-user FSRS scheduling state, review history, and settings.

create table if not exists public.flashcards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  vocab_id text not null,
  direction text not null check (direction in ('jp-en', 'jp-ro', 'ro-en', 'en-ro')),
  -- Removing ("pausing") a vocab entry sets active = false; a row is never
  -- deleted. Re-adding the same entry flips this back to true and leaves
  -- every FSRS field and its review history below untouched.
  active boolean not null default true,
  -- FSRS-6 Card fields (see ts-fsrs's Card type) -- state: 0 New, 1 Learning,
  -- 2 Review, 3 Relearning.
  state smallint not null default 0,
  due timestamptz not null default now(),
  stability double precision not null default 0,
  difficulty double precision not null default 0,
  scheduled_days integer not null default 0,
  reps integer not null default 0,
  lapses integer not null default 0,
  learning_steps integer not null default 0,
  last_review timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, vocab_id, direction)
);

create index if not exists flashcards_user_due_idx on public.flashcards (user_id, due) where active;
create index if not exists flashcards_user_vocab_idx on public.flashcards (user_id, vocab_id);

create table if not exists public.review_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  card_id uuid not null references public.flashcards (id) on delete cascade,
  -- Client-generated UUID, one per review attempt. Lets an offline review
  -- that gets synced more than once (a retried sync after a dropped
  -- connection, for example) be inserted at most once.
  client_review_id text not null,
  -- Mirrors ts-fsrs's ReviewLog exactly (FSRS-6: no elapsed_days field --
  -- that's a v5-era field this version doesn't produce).
  rating smallint not null,
  state smallint not null,
  due timestamptz,
  stability double precision,
  difficulty double precision,
  scheduled_days integer,
  learning_steps integer,
  reviewed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, client_review_id)
);

create index if not exists review_logs_card_idx on public.review_logs (card_id, reviewed_at);

create table if not exists public.flashcard_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  schema_version integer not null default 1,
  -- FSRS scheduling settings -- the user-tunable FSRS knobs. The weights
  -- ("w") are ts-fsrs's defaults, except the first four when Fit to my
  -- reviews has a fit (fsrs_own_s0, appended below).
  fsrs_request_retention double precision not null default 0.9,
  fsrs_maximum_interval integer not null default 36500,
  fsrs_enable_fuzz boolean not null default true,
  -- Session/queue setting -- NOT part of FSRS itself, kept in its own
  -- clearly-named column so it's never confused with the FSRS settings above.
  queue_new_cards_per_day integer not null default 20,
  -- Daily study streak -- also not an FSRS concept, just a motivational
  -- counter of consecutive calendar days with at least one review.
  -- last_study_date is a plain date (no time/timezone) compared against the
  -- viewer's own local "today" client-side.
  current_streak integer not null default 0,
  longest_streak integer not null default 0,
  last_study_date date,
  updated_at timestamptz not null default now()
);

-- Schema changes after the initial release are appended here as
-- `alter table ... add column if not exists ...` (never edited into the
-- create table above) specifically so this whole file stays safe to paste
-- and re-run in full any time it changes, without dropping or recreating
-- anything -- including on a project that's already live with real data.
--
-- Study Directions (Settings): which directions get studied.
-- Independent of FSRS itself and of which cards exist -- turning one off
-- only changes what the queue/stats pull in, never deletes or resets a
-- card's own state or history.
alter table public.flashcard_settings add column if not exists enabled_jp_en boolean not null default true;
alter table public.flashcard_settings add column if not exists enabled_jp_ro boolean not null default true;
alter table public.flashcard_settings add column if not exists enabled_ro_en boolean not null default false;
-- Romaji -> English starts off for a new deck (an older row keeps its value).
alter table public.flashcard_settings alter column enabled_ro_en set default false;
alter table public.flashcard_settings add column if not exists enabled_en_ro boolean not null default true;

-- English -> Japanese, written (the word handwritten on a pad): en-wr in
-- kana, en-wk with its kanji, each off until switched on. Their cards need
-- the direction check widened -- dropped and re-added under Postgres's own
-- name for the inline check above, so a re-run lands on the same constraint.
alter table public.flashcard_settings add column if not exists enabled_en_wr boolean not null default false;
alter table public.flashcard_settings add column if not exists enabled_en_wk boolean not null default false;
-- jp-vf: a verb -> one of its forms (ません, ました, ませんでした, the
-- て-form), typed in romaji; also off until switched on.
alter table public.flashcard_settings add column if not exists enabled_jp_vf boolean not null default false;
-- jp-vn: a verb -> one of its plain forms (ない, た, なかった); its own card
-- so the plain set keeps its own schedule. Off until switched on.
alter table public.flashcard_settings add column if not exists enabled_jp_vn boolean not null default false;
-- pi-ro: a word's drawing -> the word in romaji. Off until switched on.
alter table public.flashcard_settings add column if not exists enabled_pi_ro boolean not null default false;
-- en-sb: English -> the sentence, built from its tiles. Off until switched on.
alter table public.flashcard_settings add column if not exists enabled_en_sb boolean not null default false;
-- jk-ro: a word's kanji -> its reading, shown without furigana. Off until switched on.
alter table public.flashcard_settings add column if not exists enabled_jk_ro boolean not null default false;
-- au-en / au-ro: a word's recording -> its meaning, or a sentence's ->
-- the sentence in romaji. Off until switched on.
alter table public.flashcard_settings add column if not exists enabled_au_en boolean not null default false;
alter table public.flashcard_settings add column if not exists enabled_au_ro boolean not null default false;
-- kc-ro: a Kanji row's kanji -> its reading in a word (data/kanji-readings.js).
-- Off until switched on.
alter table public.flashcard_settings add column if not exists enabled_kc_ro boolean not null default false;
alter table public.flashcards drop constraint if exists flashcards_direction_check;
alter table public.flashcards add constraint flashcards_direction_check
  check (direction in ('jp-en', 'jp-ro', 'ro-en', 'en-ro', 'en-wr', 'en-wk', 'en-sb', 'jk-ro', 'kc-ro', 'au-en', 'au-ro', 'jp-vf', 'jp-vn', 'pi-ro'));

-- Per-table personalisation for the vocabulary page (the icon I pick for a
-- table header, keyed by the table's permanent id). Not a flashcards concept
-- -- it just rides along in this per-user settings row so it syncs across
-- devices without a table of its own. Shape: { "<tableId>": { "icon": "..." } }.
alter table public.flashcard_settings add column if not exists table_custom jsonb not null default '{}'::jsonb;

-- Kana trainer (the Flashcards "Kana" tab) group picker state, so
-- it follows me across devices like the other settings. Shape:
-- { "groups": ["hira-gojuon", ...] } (older rows may still carry a "dirs" object from
-- the dropped romaji -> kana direction; it is ignored).
alter table public.flashcard_settings add column if not exists kana_prefs jsonb not null default '{}'::jsonb;

-- Kana trainer FSRS knobs -- the same three the vocab cards expose plus a
-- daily new-card cap, kept in their own column so the two trainers can run
-- different retention targets. Empty {} means "use the defaults". Shape:
-- { "fsrs_request_retention": 0.9, "fsrs_maximum_interval": 36500,
--   "fsrs_enable_fuzz": true, "new_per_day": 15 }.
alter table public.flashcard_settings add column if not exists kana_fsrs jsonb not null default '{}'::jsonb;
-- Fuzz is on by default (it was off before 2026-11); existing rows keep their value.
alter table public.flashcard_settings alter column fsrs_enable_fuzz set default true;

-- Fit to my reviews (2026-12): word cards' first four FSRS-6 weights -- a
-- new card's first stability in days after Again / Hard / Good / Easy --
-- fitted from review_logs by the app (FSRS's own first optimizer step).
-- null = not enough history yet: the defaults. fsrs_fit_own off = the
-- defaults whatever the fit says.
alter table public.flashcard_settings add column if not exists fsrs_fit_own boolean not null default true;
alter table public.flashcard_settings add column if not exists fsrs_own_s0 double precision[];

-- Tables paused as a unit before Pause was retired (2026-12). The app reads
-- it once, brings those tables back into review and empties it; nothing adds
-- to it any more. Shape: ["1", "15", ...].
alter table public.flashcard_settings add column if not exists paused_tables jsonb not null default '[]'::jsonb;

-- The reader's own edits to built-in words (js/vocab/word-edits.js): a word's
-- Japanese, romaji, English or note, keyed by its permanent vocab id and laid
-- over the Git dataset. Shape: { "<vocabId>": { "t": <ms>, "jp", "romaji",
-- "english", "enNote" } } ("forms" for a verb), or { "t", "x": 1 } once
-- restored; newest change per word wins on merge.
alter table public.flashcard_settings add column if not exists word_edits jsonb not null default '{}'::jsonb;

-- Stats as rows: Known kanji, finished games and the N5
-- journey (words ever mastered, awards earned) -- each entry is one row here,
-- written on its own, so two devices saving close together can never drop
-- each other's entries the way rewriting a whole blob could. The four old
-- blob columns on flashcard_settings that held them went in 2026-12, once
-- every device had moved its blobs across.
--   kind 'run'      key = the game's id    value = the game's record
--   kind 'mastered' key = vocab id         value = "2026-10-01" (written once)
--   kind 'award'    key = award id         value = "2026-10-01" (written once)
--   kind 'kanji'    key = vocab id         value = { "k": 1 | 0, "t": <ms> } (newest wins)
--   kind 'quiz'     key = the answer's id      value = { "id", "at", "v": vocab id, "d": direction, "r": 1 | 0 } (written once)
--   kind 'keep'     retired; still allowed so any old rows pass the check
--   kind 'use'      key = "<study day>|<device id>"   value = that day's use counts on that
--                   device (flashcards/use-counts.js; replaced with each newer total). Not a
--                   learning stat: the stats read, backup and restore skip it.
create table if not exists public.stat_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('run', 'mastered', 'award', 'kanji', 'quiz', 'keep', 'use')),
  key text not null,
  value jsonb not null,
  unique (user_id, kind, key)
);
-- A table made before the use counts (kind 'use': js/flashcards/use-counts.js, one row a
-- study day per device) has an older check: swap it for this one.
alter table public.stat_records drop constraint if exists stat_records_kind_check;
alter table public.stat_records add constraint stat_records_kind_check
  check (kind in ('run', 'mastered', 'award', 'kanji', 'quiz', 'keep', 'use'));
alter table public.flashcard_settings
  drop column if exists leech_kept,
  drop column if exists known_kanji,
  drop column if exists puzzle_runs,
  drop column if exists journey;

-- Kana trainer cards + review history -- the exact parallel of flashcards /
-- review_logs above, for the "Kana" tab's own hiragana/katakana drill.
-- kana_id is the trainer's stable item id ("hira-gojuon:あ", ...); direction
-- is 'k2r' (type the romaji) or 'r2k' (recall the glyph). Same no-hard-delete
-- rule -- a card is never deleted, only left out of review.
create table if not exists public.kana_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kana_id text not null,
  direction text not null check (direction in ('k2r', 'r2k')),
  active boolean not null default true,
  state smallint not null default 0,
  due timestamptz not null default now(),
  stability double precision not null default 0,
  difficulty double precision not null default 0,
  scheduled_days integer not null default 0,
  reps integer not null default 0,
  lapses integer not null default 0,
  learning_steps integer not null default 0,
  last_review timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, kana_id, direction)
);

create index if not exists kana_cards_user_due_idx on public.kana_cards (user_id, due) where active;

create table if not exists public.kana_review_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  card_id uuid not null references public.kana_cards (id) on delete cascade,
  client_review_id text not null,
  rating smallint not null,
  state smallint not null,
  due timestamptz,
  stability double precision,
  difficulty double precision,
  scheduled_days integer,
  learning_steps integer,
  reviewed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, client_review_id)
);

create index if not exists kana_review_logs_card_idx on public.kana_review_logs (card_id, reviewed_at);

-- How long each right answer took, in ms, from the card showing to the
-- check -- null for a miss or a card left in the background. One value per
-- review row, written once with it, so it syncs and merges like the review
-- itself. The kana drill's reading speed is worked out from these.
alter table public.review_logs add column if not exists answer_ms integer check (answer_ms >= 0);
alter table public.kana_review_logs add column if not exists answer_ms integer check (answer_ms >= 0);

-- Preferences (Answer in kana, Time per card, Study from, the reference's
-- Options, a game's setup...), the way iCloud syncs an app's settings: one
-- entry per localStorage key, with the time it last changed; the newer
-- value wins key by key. Shape: { "raume-card-seconds": { "v": "15",
-- "t": 1764950400000 } } -- "v" null for a key that was cleared.
alter table public.flashcard_settings add column if not exists prefs jsonb not null default '{}'::jsonb;

-- Custom vocabulary -- the reader's own words and tables (Customize page,
-- js/vocab/custom-vocab.js). This IS vocabulary content, unlike everything
-- above, because the reader authored it -- Git only holds the built-in
-- dataset. A custom row's permanent id is "cv-" + this row's id and is what
-- the flashcards table references, exactly like a built-in "v0001". A custom
-- table's id is "ct-" + its id. ids are client-generated (offline-safe) so
-- they are plain text, not uuid. target_table is a built-in table id as text
-- ("3") or a custom_tables.id. Guests can add rows (local only, no account);
-- custom tables need an account. Deleting a row/table is a real delete here --
-- there is no review history on the content itself to preserve.
create table if not exists public.custom_tables (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  category text not null default 'My vocabulary',
  sort_index bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.custom_rows (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  target_table text not null,
  jp jsonb not null,
  romaji text not null,
  english text not null,
  sort_index bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Class notes (the Notes screen, js/notes.js): HTML files the reader
-- uploads, private to their account. The file's whole text lives in `html`;
-- the list only ever selects the other columns. note_date is the lesson's
-- date -- the list is ordered by it. Capped at 5 MB a note (the app refuses
-- larger files before uploading).
create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  note_date date not null default current_date,
  html text not null,
  size integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notes_html_size check (octet_length(html) <= 5242880)
);

create index if not exists custom_tables_user_idx on public.custom_tables (user_id);
create index if not exists notes_user_idx on public.notes (user_id);
-- Where a note comes from, shown as its list icon: my class, or the
-- reader's own. Null = unmarked. ('sakura' stays allowed so this re-runs on
-- a live project; the app no longer offers it and reads it as unmarked.)
alter table public.notes add column if not exists source text
  check (source in ('sakura', 'class', 'mine'));
-- An older class mark becomes 'class', and the check follows it.
alter table public.notes drop constraint if exists notes_source_check;
update public.notes set source = 'class'
  where source is not null and source not in ('sakura', 'class', 'mine');
alter table public.notes add constraint notes_source_check
  check (source in ('sakura', 'class', 'mine'));
-- Report a Problem (js/bug-reports.js): what went wrong and where, with an
-- optional screenshot (a JPEG data URL, at most 1600px on its long side).
-- The id is made on the device, so a report sent again after a dropped
-- connection lands once.
create table if not exists public.bug_reports (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  screen text not null default '',
  body text not null,
  device text not null default '',
  build text not null default '',
  screenshot text,
  has_screenshot boolean not null default false,
  fixed boolean not null default false,
  created_at timestamptz not null default now(),
  fixed_at timestamptz,
  constraint bug_reports_body_size check (char_length(body) <= 20000),
  constraint bug_reports_shot_size check (screenshot is null or octet_length(screenshot) <= 3145728)
);
create index if not exists bug_reports_user_idx on public.bug_reports (user_id, created_at desc);
-- Notes › Journal (js/journal.js): my diary, one row per day. body holds
-- the day's sentences as written ({ v: 1, s: [...] }) -- the Japanese, the
-- English and each sentence's word notes, never rebuilt from the tables.
-- The server's clock stamps every save (journal_touch), so a day changed on
-- two devices is settled by the later save.
create table if not exists public.journal_entries (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null,
  body jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, day),
  constraint journal_body_size check (octet_length(body::text) <= 1048576)
);
create index if not exists journal_entries_user_updated_idx on public.journal_entries (user_id, updated_at);
create or replace function public.journal_touch() returns trigger
  language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists journal_touch on public.journal_entries;
create trigger journal_touch before insert or update on public.journal_entries
  for each row execute function public.journal_touch();
create index if not exists custom_rows_user_idx on public.custom_rows (user_id);
-- A verb of my own carries its polite form and group too:
-- { jp, romaji, verbClass } (js/vocab/custom-vocab.js). Null for other words.
alter table public.custom_rows add column if not exists verb jsonb;
-- The class lessons a word of my own was taught in (1-99, in order), for a
-- table screen's Lessons filter. Null for a word with none.
alter table public.custom_rows add column if not exists lessons smallint[];
-- The JLPT level of a word of my own, 5 (N5) to 1 (N1). Null for one that
-- takes raume's own level for the same word, or has none.
alter table public.custom_rows add column if not exists jlpt smallint;

alter table public.flashcards enable row level security;
alter table public.review_logs enable row level security;
alter table public.flashcard_settings enable row level security;
alter table public.kana_cards enable row level security;
alter table public.kana_review_logs enable row level security;
alter table public.custom_tables enable row level security;
alter table public.custom_rows enable row level security;
alter table public.notes enable row level security;
alter table public.bug_reports enable row level security;
alter table public.journal_entries enable row level security;
alter table public.stat_records enable row level security;

-- drop-then-create (rather than a bare `create policy`) so this file can be
-- re-run after a change like the one above without erroring on policies
-- that already exist from a previous run.
drop policy if exists "flashcards: owner full access" on public.flashcards;
create policy "flashcards: owner full access" on public.flashcards
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "review_logs: owner full access" on public.review_logs;
create policy "review_logs: owner full access" on public.review_logs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "flashcard_settings: owner full access" on public.flashcard_settings;
create policy "flashcard_settings: owner full access" on public.flashcard_settings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "kana_cards: owner full access" on public.kana_cards;
create policy "kana_cards: owner full access" on public.kana_cards
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "kana_review_logs: owner full access" on public.kana_review_logs;
create policy "kana_review_logs: owner full access" on public.kana_review_logs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "custom_tables: owner full access" on public.custom_tables;
create policy "custom_tables: owner full access" on public.custom_tables
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "custom_rows: owner full access" on public.custom_rows;
create policy "custom_rows: owner full access" on public.custom_rows
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "notes: owner full access" on public.notes;
create policy "notes: owner full access" on public.notes
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "bug_reports: owner full access" on public.bug_reports;
create policy "bug_reports: owner full access" on public.bug_reports
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "journal_entries: owner full access" on public.journal_entries;
create policy "journal_entries: owner full access" on public.journal_entries
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "stat_records: owner full access" on public.stat_records;
create policy "stat_records: owner full access" on public.stat_records
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
