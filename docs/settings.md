# Settings

The Reading Room reads one optional file, `reading-room.yaml`, in the root of your vault. Everything in it is optional: leave a setting out and you get its default. With no file at all, the Reading Room still looks complete; it just knows less about your notes.

The worked example is the sample vault's own file, [`sample-vault/reading-room.yaml`](../sample-vault/reading-room.yaml), commented line by line. Copy what fits and leave the rest.

If you'd like your AI assistant to write the file for you, point it at [setup-with-your-ai.md](setup-with-your-ai.md).

## How the file is read

- **YAML.** Each setting is a `name:` at the start of a line, with its value after it or indented below. Lines starting with `#` are comments.
- **Edits show on reload.** Save the file and reload the page; there is no need to restart.
- **Mistakes don't stop anything.** A part the Reading Room can't use is skipped (it falls back to the default) and reported in two places: the terminal where the Reading Room runs, and a quiet note at the top of the back room (`/backroom`). Everything else in the file still applies. A bad voice rule, for example, is reported and skipped, and the other rules still work. The one exception is a file that isn't valid YAML at all: then nothing in it can be read, so every setting uses its default until it's fixed. The report names the line.
- **Check it any time** with `npm run inspect -- /path/to/your/vault`: it lists the problems, and shows what the Reading Room makes of your settings (books, voice lines, questions, threads).
- **Names are note titles**: the file name without `.md`, as in a `[[link]]`. Matching ignores case.
- **Patterns** are regular expressions, matched anywhere in the text and ignoring case: `walk` matches "Walking", `^reading$` matches only "reading", `coach|therapist` matches either.

### Quoting

Most text needs no quotes. Put text in quotes when it:

- starts with `{`, `[`, `*`, `&`, `!`, `|`, `>`, `%`, `@` or a backtick. This matters most for voice lines: `text: "{A role} you see once a month"`. Without the quotes, YAML reads `{…}` as a set of settings of its own: usually the whole file stops being valid YAML, and every setting falls back to its default until it's fixed.
- contains `: ` (a colon and a space) or ` #` (a space and a hash).
- is a colour: `colour: "#34506B"` (otherwise everything after `#` is a comment).

Patterns with backslashes are easiest in single quotes, where a backslash is just a backslash: `heading: '^##\s+(\d{4}-\d{2}-\d{2})\s+(.+)$'`.

## The settings at a glance

| Setting | What it changes | Default |
|---|---|---|
| [`fields`](#fields) | Which frontmatter fields say what kind a note is, and how far along | `type` and `status` |
| [`books`](#books) | The spines on the home page, their chapters, the clusters in the cloud | Map notes, or top-level folders |
| [`backroom`](#backroom) | Which files are working files, kept off the shelves | `templates`, `_templates`, `Templates` folders |
| [`words`](#words) | What the Reading Room calls your devices | "Mac" or "computer", and "device" |
| [`sources`](#sources) | Which frontmatter fields name where a note came from, and who has a room | the `sources` field |
| [`voices`](#voices) | The line under every page title saying whose voice it is in, and its colour | "A note" |
| [`rooms`](#rooms) | The voices page: its title, introduction and groups | "Voices", one list |
| [`questions`](#questions) | The questions room and the question cards on the home page | type `question` |
| [`pages`](#pages) | Which notes count as pages | every library note |
| [`today`](#today) | Which notes today's page is drawn from | every page |
| [`neighbours`](#neighbours) | The heading above "other pages of this kind" | "Others of this kind" |
| [`history`](#history) | When each page was written, and the vault's log | file dates; no log |
| [`threads`](#threads) | Reading paths: pages to read in order, across the books | none |
| [`librarian`](#librarian) | How the librarian (the optional local assistant) describes your voices | plain wording |

Sections with nothing to show are hidden, along with their links. With no questions there is no questions room; with no threads, no threads.

---

## fields

Much of the Reading Room reads two frontmatter fields: the note's **type** (what kind of note it is) and its **status** (how far along it is). If your notes call them something else, say so here, and everything below uses yours.

```yaml
fields:
  type: kind       # notes say `kind: journal` rather than `type: journal`
  status: state    # questions say `state: open` rather than `status: open`
```

Throughout these docs, "the note's type" means the value of this field: voice rules' `type:` condition, `questions.types` and `settled`, `pages.requireType`, `today.types`, `neighbours`, `rooms.order`, `librarian.gapTypes`, the default books (`moc`), and how open a question looks in the cloud. The type must be a single word or phrase (`kind: journal`), not a list. Settings keep their usual names: you still write `when: { type: journal }`, and it reads your `kind`.

`npm run inspect` points out a field that looks like a type, or a status, when your notes have none.

**Default:** `type: type`, `status: status`.

## books

The shelves on the home page, in order. A book is either a **map note** or a **folder**. A map note links to other notes under `##` and `###` headings: the headings become the book's chapters, and the links its pages, in the order they appear. In a folder book, the loose notes make the chapter "Pages" and each subfolder a chapter of its own, pages in title order. Each book also becomes a cluster, in its own colour, in the cloud (`/cloud`).

```yaml
books:
  - note: Ideas Map      # the title of the map note
    name: Ideas          # the name on the spine (optional; defaults to the title)
    colour: "#34506B"    # the cloth of the spine (required for a map note, #RRGGBB, in quotes)
    light: "#6E8FE0"     # the book's colour in the cloud (optional; a lighter shade of colour)
  - folder: Reading      # a folder, from the vault root (Reading, or Notes/Reading)
    name: What I read    # optional; defaults to the folder's name
    colour: "#55603A"    # optional for a folder; defaults to the palette, in shelf order
```

- Each book has a `note` or a `folder`, not both. Map notes and folders can sit on the same shelf.
- One to eight books. Extra books are left out, and reported.
- A map note's text before its first `##` is the book's introduction. A `##` that has `###` sections under it keeps its own direct links as a chapter of the same name. Headings with no links under them are left out.
- A link in a map to a note that doesn't exist yet shows as a page "not yet written".
- A book note that can't be found, or a folder with no notes in it, is reported and skipped.
- A book's page is `/book/<note title or folder>`; its spine name works too (`/book/What I read`).
- `books: []` means no books: the cloud then arranges pages by their links alone.

**Default (no `books` setting):** notes with `type: moc` become books, in title order (a trailing " MOC" or " Map" is dropped from the name). If there are none, each top-level folder with at least three notes becomes a book, with loose notes as the chapter "Pages" and each subfolder as a chapter. Colours come from a fixed palette.

## backroom

Working files: notes that aren't part of the library (templates, logs, inboxes, scratch). They are kept off the shelves, out of the cloud, search, history and counts, but can still be read in the back room (`/backroom`).

```yaml
backroom:
  folders: [templates, inbox]   # folders, from the vault root; everything inside them
  files: [log.md, README.md]    # single files, from the vault root, with .md
  lede: "The working files: templates and the log."   # the back room's introduction
```

Giving `folders` or `files` replaces that default list; it doesn't add to it.

**Default:** `folders: [templates, _templates, Templates]`, `files: []`, and the introduction "Working files kept out of the library: templates, logs and the like. They are here when you want them." The `.obsidian`, `.git` and `.trash` folders are never read.

## words

What the Reading Room calls your devices, in the terminal and in a few messages ("On this Mac", "On your iPad").

```yaml
words:
  computer: laptop
  tablet: iPad
```

**Default:** `computer` is "Mac" on a Mac and "computer" elsewhere; `tablet` is "device".

## sources

How notes say where their words came from. This feeds the voice lines (see [`voices`](#voices)) and the voices page, where each source has a room with every page that came through it.

```yaml
sources:
  fields: [sources, author]        # frontmatter fields that list a note's sources
  voiceTypes: [source]             # note types that are voices: each gets a room, even before anything cites it
  personTypes: [person]            # note types that are people in your life
  roleField: role                  # the field on a voice's own note saying what they are
  practitionerRoles: coach|therapist   # a pattern: roles you have sessions with, not read
  speaker: speaker                 # a field naming who speaks in a recording
  skip: ^(me|own observation)$     # a pattern: names in sources that aren't voices
```

- A field can hold one name or a list, plain or as `[[links]]`: `sources: [Seneca, "[[Ruth Hale]]"]`.
- A name with a note in brackets after it, like `Seneca (Letters)`, has its room under "Seneca"; the voice line keeps the brackets.
- A **practitioner** is a voice (its note's type is in `voiceTypes`) whose `roleField` matches `practitionerRoles`. Write practitioners' names plainly in `sources` (no brackets after them), so they can be matched to their note.
- A name that starts with a voice's title and a space belongs to that voice: with a voice note called "Ruth", the name "Ruth Hale" goes in Ruth's room. Names starting with a digit are ignored.

**Default:** `fields: [sources]`; everything else empty. So any name in a `sources` field gets a room, and nobody is a practitioner.

## voices

The line under every page title saying whose voice the page is in ("From your own year", "An idea from Seneca"), and a colour family that tints the page. It keeps your own thinking apart from what you read and what others told you.

`voices` is a list of rules. Each note takes the **first** rule that matches it.

```yaml
voices:
  - when: { type: pattern }
    key: own
    text: From your own experience
  - when: { type: concept }
    key: outside
    text:
      teachers: "An idea from {teachers}"
      none: An idea from one of the teachers
```

### key: the colour family

One of six: `own` (plum: your own experience), `outside` (blue: a teacher, a book, a tradition), `session` (amber: a session or conversation with someone you see or talk with: a coach, a therapist, a friend), `question` (olive: something you are asking), `craft` (teal: a practice, a way of working), `map` (grey: maps and everything else).

The voices page can group voices by the key of their own note's line (see [`rooms`](#rooms)).

### when: the conditions

Every condition given must hold. Leave `when` out to match every note (useful as a last rule).

| Condition | Matches |
|---|---|
| `type: concept` | the note's type (see [`fields`](#fields)), exactly; or a list: `type: [concept, quote]` |
| `has: teachers` | the named placeholder (see below) has something in it; or a list: `has: [teachers, practitioners]`, all of them |
| `practitioner: true` | the note is itself a voice whose role is a practitioner role (see [`sources`](#sources)); `false` for the opposite |
| `shelvedIn: { book: Making, chapter: ^Wood }` | the note is on a book's shelf, in a matching chapter of a matching book. Both are patterns; `book` matches the book's name or its note's title. Give either, both, or neither: `shelvedIn: {}` matches any note that is on a shelf at all. |
| any other field, like `status: ^settled` | that frontmatter field matches the pattern. Give a list, like `status: [settled, answered]`, to match any of its patterns. A list field in the note matches when any item does. A note without the field doesn't match. `status:` reads the field named in [`fields`](#fields) (`state`, say); every other name is the frontmatter field itself. |

`type`, `has`, `practitioner` and `shelvedIn` are reserved: they always mean the conditions above, never a frontmatter field of that name.

### text: the line

Plain text, with placeholders in braces:

| Placeholder | Becomes |
|---|---|
| `{teachers}` | the note's sources that aren't practitioners (up to three, "A, B and C"). Despite the name, that is everyone the note names who isn't a practitioner: books, teachers, and people with no note of their own, like a friend in a `with:` field (`"A conversation with {teachers}"`) |
| `{practitioners}` | the note's sources that are practitioners (up to three) |
| `{people}` | sources that are practitioners or whose note is a person type (up to three) |
| `{speaker}` | the name in the `speaker` field (see [`sources`](#sources)) |
| `{role}` | the note's own role, from the role field |
| `{title}` | the note's title |
| `{bookCount}` | how many books there are, as a word: "three" |

- Put "A" or "An" in front of any placeholder to get the right article: `{A role}` gives "A coach" or "An essayist".
- Give a fallback after a bar, for when the placeholder is empty: `{practitioners|your coach}`.
- Text that starts with `{` must be in quotes.

`text` can also be a set of **named alternatives**. Each is named by the placeholders it needs, joined with `+`; the first whose placeholders all have something in them is used:

```yaml
    text:
      teachers+practitioners: "From {teachers}; and from your sessions with {practitioners}"
      teachers: "From a teacher or tradition: {teachers}"
      none: From a teacher or tradition
```

`none` needs nothing, so it is always chosen when it is reached, wherever it sits: put it last. If no alternative fits (and there is no `none`), the rule is passed over and the next rule is tried.

### What is reported

A rule with an unknown key, a placeholder that doesn't exist, a pattern that can't be read, or a part that isn't a rule is reported (as "rule 3 (type: concept): …") and skipped. The other rules still apply, in order.

**Default:** no rules. Every page is "A note" in grey; a book is "One of the three books" (or "A map of your notes" when there is only one); a working file is "A working file".

## rooms

The voices page (`/voices`) and each voice's own room (`/voice/<name>`).

```yaml
rooms:
  title: Voices
  lede: The teachers you read this year and the coach you saw each month.
  groups:                          # sections of the voices page, in order
    - { key: session, heading: Sessions }
    - { key: outside, heading: Teachers }
    - { names: [Anna, Ben], heading: Friends }   # people by name, even without a note of their own
  otherHeading: Others             # the heading for voices in no group
  order: [concept, recording, pattern]   # in a voice's room: pages of these types first, in this order
```

- A group gathers voices by `key` (the colour key of their own note's voice line; a voice with no note of its own counts as `outside`), or by `names` (the voices' names, ignoring case), or both. Groups with `names` take their people first, wherever they sit in the list; then each remaining voice goes in the first `key` group that fits. Groups appear on the page in the order you list them.
- `names` is the way to group someone who appears only in a frontmatter field, like `with: Anna`, and has no note of their own.
- `title` is also the heading of the voices section on the home page.

**Default:** the title "Voices", the introduction "The people and sources named in your notes, each with every page that came through them.", no groups (one list headed "Everyone"), pages in a room in title order.

## questions

The questions room (`/questions`) and the question cards on the home page. A note is a question when its type is one of `types`. It stays open until its status says it is settled. (Type and status are the fields named in [`fields`](#fields).)

```yaml
questions:
  types: [question, tension]
  settled:                         # for each type, the status words that mean settled
    question: [answered, settled, dropped]
    tension: [resolved]
  seed: [seed]                     # status words for a question just planted
  partly: [partly]                 # a status starting with these shows "partly settled"
  review: review                   # a field holding the month to look again, like 2026-03
  title: Questions you are holding
  lede: The questions this year raised, and how far each has come.
```

- `settled` and `seed` are matched on the **first word** of `status`, ignoring case: `settled — in March` is settled.
- `partly` is matched on the **start** of `status`, ignoring case: `Partly settled` and `partly` both match `partly`.
- A question whose `review` month has come is **ripe to revisit**: it moves to the top of the room and onto the home page as a card. The field can hold a month (`2026-03`) or a date.
- The status field is `status`, unless [`fields`](#fields) names another.
- If you give `types` but not `settled`, nothing counts as settled for your types.

**Default:** `types: [question]`, settled when the status is `answered` or `dropped`; no seeds, no partly, no review field; the title "Open questions" and the introduction "The questions still open in your notes."

## pages

Which notes count as **pages**: the notes on today's page, in history, in "new on the shelves" and in the counts. Other notes can still be read and linked.

```yaml
pages:
  requireType: true     # only notes with a type (see fields) count
```

The books and the back room never count as pages, whatever this says.

**Default:** `requireType: false`: every note in the library is a page.

## today

Today's page on the home page is one page a day, kept for the day, preferring pages you haven't opened for a month.

```yaml
today:
  types: [pattern, concept, practice]
```

**Default:** any page.

## neighbours

At the foot of a page opened outside a book, the Reading Room lists the other pages of the same type. This sets the heading above that list, per type.

```yaml
neighbours:
  concept: Other ideas from the teachers
  recording: Other sessions with Ruth
```

**Default:** "Others of this kind". (Opened from a book, a page shows its chapter instead.)

## history

The history page (`/history`) shows what was added, week by week and day by day, coloured by book. "Watch it grow" in the cloud replays it.

```yaml
history:
  dateField: date        # a frontmatter field holding the day a note was written
  log:                   # a note of short dated entries (optional)
    file: log.md         # its path from the vault root, with .md
    heading: '^##\s+(\d{4}-\d{2}-\d{2})\s+[—–-]\s+(.+?)\s*$'
    noun: entry          # what one entry is called
    plural: entries
```

- **The date of a page** comes from `dateField` when the note has it. Otherwise it is the earliest of the file's creation date, its first commit (if the vault is a git repository) and its last change. A copied or freshly cloned vault often gives every undated note the same day, the day of the copy, so they pile up on that day in the history.
- Set `dateField` when your notes carry a date of their own (`date`, `created`), even if only some do: the dated ones spread across the year, and the rest fall back to their file dates.
- **The log** is one note whose entries each start with a heading line. `heading` is a pattern for that line with **two groups in brackets: the date, then the entry's title**. A pattern with fewer groups is reported and the log is left out. The pages an entry links to are shown with it on the history page. Each entry runs until the next `##` heading.
- The log can live in the back room (list it in `backroom: files`) or in the library; in the library it also counts as a page.
- `noun` defaults to "entry", with `plural` "entries"; a `noun` of your own gets an "s" for its plural unless you give one.

**Default:** no date field (file dates as above), no log.

## threads

Threads are reading paths: a few pages to read in order, across the books, each with a short introduction. They appear on the home page, in the cloud, and at `/path/<id>`, where each page leads to the next.

```yaml
threads:
  - id: learning-to-wait         # required: a short key, used in the address /path/learning-to-wait
    title: Learning to wait      # required
    about: From the first impatient weeks to garlic that won't be ready until July.   # optional
    notes:                       # required: note titles, in reading order
      - Waiting loses today
      - Let it flower first
      - Planting garlic in October
```

- `notes` are note titles, as in a `[[link]]`. A title that can't be found is left out of the thread (`npm run inspect` lists them).
- To keep threads in a file of their own, inside the vault: `threads: { file: threads.yaml }`, and in that file, the list as above (without `threads:`).
- A thread that is missing its `id`, `title` or `notes`, or repeats an `id`, is reported and skipped.
- Problems in a separate threads file are reported when the Reading Room starts (or when you save `reading-room.yaml`). If you edit the threads file while it runs, the threads update on reload, but new problems in it aren't reported until you restart.

**Default:** no threads, and no threads section.

## librarian

The librarian is the optional assistant behind **Ask**, running on a local model on your own computer (see the README). These settings go into its instructions, so it keeps your voices apart in its answers.

```yaml
librarian:
  voices: "the reader's own year, an idea from a teacher, a session with their coach, an open question"
  apart: Never present a teacher's or the coach's words as the reader's own, or as fact.
  gapTypes: [pattern, concept, tension]
```

- `voices`: one line naming the kinds of voice in your notes. It completes the sentence "Each page says whose voice it is: …".
- `apart`: one sentence on what must never be mixed up.
- `gapTypes`: when you ask the librarian to ask *you* a question, it may pick a page with a `> [!gap]` callout. This limits those pages to these types.

**Default:** `voices`: "the page's type, if it has one"; `apart`: "Never present a source's claim as the reader's own, or as fact."; `gapTypes`: any type.

---

## Callouts the Reading Room knows

Not settings, but worth knowing when you write notes. Two Obsidian callouts get a gentle look of their own:

```markdown
> [!gap]
> What it feels like to finish something by hand.

> [!contradiction] Montaigne sees this differently
> See [[Idle Hours Count as Lost]].
```

A `gap` is labelled "Not yet written — yours to fill"; a `contradiction` is "Another note sees this differently", with your title if you give one. Other callouts show as quiet asides, with their title.
