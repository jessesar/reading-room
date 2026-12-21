# Set up the Reading Room with your AI

This guide is written for an AI assistant (Claude Code, the Claude desktop app with file access, or similar) helping a person set up the Reading Room for their own Obsidian vault. If you are the person: get the Reading Room first (download the zip from the [latest release](https://github.com/jessesar/reading-room/releases/latest) and unzip it, or clone it with git), then send your assistant this first message, with your two paths filled in:

> Read docs/setup-with-your-ai.md in my reading-room folder at <path> and set up the Reading Room for my Obsidian vault at <path to my vault>. Ask me before you change anything in my notes.

If you are the assistant: everything you need is in this repository. Read this guide, then [settings.md](settings.md) (every setting, with examples and defaults), then the worked example [`sample-vault/reading-room.yaml`](../sample-vault/reading-room.yaml). Work through the steps below in order, and talk to the person at the points marked **Ask**.

## The rules you keep

- **The Reading Room is read-only, and so are you, with two exceptions.** You may write one file, `reading-room.yaml` in the vault root. And, only in the optional step 6 and only with the person's explicit yes, you may add frontmatter to notes. Nothing else: never edit a note's body, never rename, move or delete a note, never touch `.obsidian`.
- **Nothing leaves the computer.** Don't paste the vault's contents into web searches or other services. Quote note titles to the person only as needed.
- **Check on a scratch server.** When you run the Reading Room to check your work, use a spare port, `HOST=127.0.0.1`, and a throwaway data folder (step 5), so your visits don't mark pages as read for the person, and the vault isn't shown on their network.
- **Explain in plain words.** The person may not know YAML or regular expressions. Tell them what they will *see*.
- **When you can't ask, stop.** If you can't reach the person at an **Ask** (you're running unattended, say), do the read-only parts, write down your questions, and wait for answers. Never assume a yes: not for frontmatter, not for a backup, not for who someone is.

## 1. Install

Needs Node.js 20 or newer (`node --version`). Git is optional.

You are most likely reading this file inside the person's `reading-room` folder already (they downloaded the zip, or cloned it). Then, in that folder, just run:

```sh
npm install
```

It only needs the internet once. If there is no `reading-room` folder yet, **Ask** where to put it (not inside the vault), then either download and unzip `reading-room.zip` from https://github.com/jessesar/reading-room/releases/latest, or, if git is there, `git clone https://github.com/jessesar/reading-room.git`, and run `npm install` in it.

Find the vault: **Ask** the person for its path if they haven't given it. It is the folder that holds their notes, usually with an `.obsidian/` folder inside. A copy without `.obsidian/` works just as well; the Reading Room only reads the `.md` files.

## 2. Inspect the vault

```sh
npm run inspect -- /path/to/vault
```

This prints the vault's shape, read-only:

- **Folders**, with note counts and subfolders.
- **Frontmatter fields**, how many notes have each, and their commonest values. A field like `type`, `kind` or `category` tells you what kinds of note there are. `source`, `author`, `from`, `people`, `with` suggest sources. `status` or `state` suggests questions or progress. `date`, `created` suggest history.
- **Fields**: which field the Reading Room reads a note's type and status from, how many notes have them, and, when none do, a field that looks like one.
- **Map-like notes**: notes with many links under `##` headings (or `type: moc`). These are the best books.
- **Links**: how linked the vault is, and the most linked-to notes (often people, teachers, or central ideas).
- **What the Reading Room makes of it** right now: books, voice lines, voices, questions, threads.

**The first decision: the fields.** Much of the Reading Room keys on a note's *type* and *status*: voice rules, questions, today's page, neighbours, which notes count as pages. If the notes say `kind:` and `state:` instead of `type:` and `status:`, the Fields section of the inspect output says so and suggests a line like `fields: { type: kind, status: state }`. Settle this first: every later setting then uses the usual names (`when: { type: journal }`, `questions.types`) and reads the person's own fields. See [settings.md, fields](settings.md#fields). If no field says what kind a note is, voices can still come from folders (see `shelvedIn` below), or from step 6.

Then read, don't guess:

- Open the two or three most promising map notes, and three to five notes of each common type. Notice whose words each kind of note holds: the person's own experience? A book or teacher? A conversation with someone they see (a coach, therapist, mentor, teacher)? A question they are holding? A practice?
- Look at how sources are written in frontmatter (plain names, `[[links]]`, names with the work in brackets).
- Look for a log or journal note with dated headings, and for folders that are working files (templates, inbox, attachments, scratch, daily notes they don't want on the shelves).

**Ask** the person, briefly, and only what the vault doesn't tell you:

1. What are the two to five big areas of your notes? (These become books.)
2. Whose voices are in your notes: books, teachers, people you see? Is anyone someone you have sessions with?
3. Do you keep open questions? How do you mark one as settled?
4. Anything you'd rather keep off the shelves?

## 3. Propose settings, and explain them

Map what you found to settings. Start with what the vault already has; don't invent structure it lacks.

| You found | Set | Notes |
|---|---|---|
| Type and status under other names (`kind`, `state`) | `fields` | Decide this first; see step 2. |
| Map notes (MOCs, indexes, hubs with `##` sections) | `books` with `note:` | 2–5 books is the sweet spot, 8 at most. Choose cloth colours that differ clearly; dark, muted colours suit the spines (`"#34506B"`), lighter ones the cloud (`light`). |
| No map notes, but clear folders | `books` with `folder:` | `- { folder: Reading, name: What I read, colour: "#55603A" }`. Loose notes become the chapter "Pages", subfolders chapters. Left out, the defaults make each top-level folder with three or more notes a book, with palette colours and folder names. |
| Notes sorted into folders, but no type field | voice rules with `shelvedIn` | `when: { shelvedIn: { book: ^Garden$ } }` labels every page on the Garden book's shelf, folder books included. `shelvedIn: {}` catches any shelved page. Put these after the rules that use type or other fields. |
| Templates, inbox, attachments, logs, scratch | `backroom` | Giving `folders` replaces the default list, so include `templates` again if needed. |
| A frontmatter `type` (or similar) with a few clear values | `voices`, `today`, `neighbours`, `pages` | One voice rule per type, most specific first. See below. |
| A field naming where a note came from | `sources` | `fields` lists it (`fields: [author, with]`). Notes about those people or books, with their own type: `voiceTypes`. |
| People who appear only in a field (`with: Anna`), no note of their own | `rooms.groups` with `names`; `{teachers}` in the line | `- { names: [Anna], heading: Conversations }` gives them their own section of the voices page; a `names` group takes them before any `key` group. In the voice line, name them with `{teachers}`: despite its name, it holds every source that isn't a practitioner, so `text: "A conversation with {teachers}"` reads "A conversation with Anna". (`{people}` and `{practitioners}` need a note of their own.) |
| Someone the person has sessions or regular conversations with (a coach, a therapist, a friend) | a `session` rule; with a note of their own, also `sources.roleField` and `practitionerRoles` | `session` is the colour for talking with someone, whoever they are. With a note and a role field (like `role: coach`), they count as a practitioner and `{practitioners}` names them. |
| A `status` on question notes | `questions` | List the words that mean settled; `seed` and `partly` if they use them. In voice rules, write `status:`; it reads the field `fields.status` names. |
| A date field | `history.dateField` | Set it even if only some notes have it. Undated notes fall back to file dates, which in a copied or freshly cloned vault are often all the day of the copy: they pile up on that day in the history, and "New on the shelves" lists them all. Don't invent dates. Tell the person, and offer the remedy: they add a date to those notes (or you do, in step 6, with their consent and the dates they give you). If their notes use another date field, point `dateField` at it. |
| A log note with dated `##` headings | `history.log` | The heading pattern needs two groups: date, then title. Test it (step 5). |
| Notes that read well in sequence | `threads` | Propose two or three; **Ask** before adding. Use exact note titles. |

**Writing voice rules** (see [settings.md, voices](settings.md#voices)):

- Give every common type a rule, so few pages say just "A note".
- Use the colour families as they are meant: `own` for the person's own experience, `outside` for books, teachers and traditions, `session` for sessions or conversations with someone they see or talk with (a coach, a friend), `question` for open questions, `craft` for practices and methods, `map` for structure.
- Write the line as the person would say it, in the second person: "From your own experience", "An idea from {teachers}", "A session with {practitioners|your coach}".
- Put specific rules (`type: question, status: ^settled`) before general ones (`type: question`).
- With named alternatives, put `none` last.

**Explain** the proposal to the person before writing: the books and what is in each, how pages will be labelled (give three real examples: "your note *X* will say 'An idea from Seneca'"), and anything you left out and why. **Ask** for changes.

## 4. Write `reading-room.yaml`

Write it in the vault root. Comment it briefly, so the person can edit it later. Follow the sample's layout. Watch the quoting rules in [settings.md](settings.md#quoting):

- Colours in quotes: `colour: "#34506B"`.
- Text starting with `{` in quotes: `text: "{A role} you see once a month"`. Without quotes the whole file stops being valid YAML and every setting falls back to its default.
- Patterns with backslashes in single quotes: `heading: '^##\s+(\d{4}-\d{2}-\d{2})\s+(.+)$'`.

If the vault is a git repository, the person may want to commit the file; leave that to them.

## 5. Check it, room by room

First, the quick check. Run it after every change:

```sh
npm run inspect -- /path/to/vault
```

The section "What the Reading Room makes of reading-room.yaml" must say **No problems.** Each problem names the setting and what is wrong. Fix them all. Then read the rest of that section:

- **Books**: each has several chapters and pages. A book with 0 pages means its map note's links aren't under `##`/`###` headings, or point to notes that don't exist.
- **Voice lines**: the commonest lines should be your rules' lines, not "A note". If many pages still say "A note", a type has no rule, or a rule's `when` doesn't match (check the exact `type` values, which match exactly).
- **Voices with a room**: real people, teachers and books. If junk appears (like "me" or "own notes"), add it to `sources.skip`.
- **Questions**: the held and settled counts look right. No questions at all, while the vault has question notes, usually means the type or status field isn't mapped (see `fields`).
- **Threads**: every note found. Fix any title listed as not found.

Then look at the real thing, on a scratch server. Start `node` directly (not `npm start`, which runs the server as a child of npm), in the background, and note its process id:

```sh
PORT=4795 HOST=127.0.0.1 NO_QR=1 READING_ROOM_DATA="$(mktemp -d)" READING_ROOM_VAULT=/path/to/vault \
  node src/server.js > /tmp/reading-room-check.log 2>&1 &
echo $!    # the process id: stop exactly this one when you are done
```

Pick another free port if 4795 is taken; never use 4747, the port the person's own Reading Room uses. Wait until the log says "Reading Room is open". With `HOST=127.0.0.1` it says "Only this computer can reach it" and prints no tablet address or access code: nothing is shown on the network.

If Ollama is running on this computer, the log also says "The librarian is in" and the server reads the vault into a search index, in the scratch data folder. That stays on this computer and is fine to leave. To skip it, add `OLLAMA_HOST=http://127.0.0.1:9` to the command.

Fetch the rooms with `curl` (requests from this computer need no access code). Each page is full HTML with a long script, so read its visible text rather than grepping for class names:

```sh
text() { curl -s "http://127.0.0.1:4795$1" | perl -0pe 's/<(script|style)\b.*?<\/\1>//gs; s/<[^>]+>/ /g; s/&amp;/&/g; s/&#39;|&rsquo;/'"'"'/g; s/[ \t]+/ /g; s/\n\s*\n+/\n/g'; }
text /voices
```

Check:

| Room | Address | Look for |
|---|---|---|
| Home | `/` | Each book's name on the shelf, with its chapter and page counts; today's page; the voices; question cards if any are ripe. |
| A book | `/book/<map note title, folder, or the book's name>` | Chapters with pages in them. |
| A page | `/p/<note title>` | The voice line, just under the title, reads well. Try one page of each type. |
| Voices | `/voices` | The right people and sources, grouped as you set in `rooms`. |
| Questions | `/questions` | Open questions; partly settled tagged; settled ones gone. |
| History | `/history` | Dates spread over time. A pile of pages on one recent day means undated notes on their copy date (see the `history.dateField` row in step 3). Log entries, if set. |
| Cloud | `/api/cloud` | JSON: `books` lists your books; `edges` is not empty. |
| Threads | `/path/<id>` | Each thread opens, with its pages in order. |
| Back room | `/backroom` | The working files, and no note saying the settings have a problem. |

Use URL encoding for titles (`/p/My%20note`). When you are done, stop the server with `kill <the process id you noted>`. Never stop processes by name or pattern (`pkill`, `killall`): the person's own Reading Room may be running too.

Adjust and check again until it reads well. Then tell the person how to start it for real (see the README): `./start.sh /path/to/vault` in a terminal, in the `reading-room` folder, on Mac or Linux, then open `http://localhost:4747`. (Not by double-clicking `Reading Room.command`: macOS blocks it when the folder came from a downloaded zip.) If they'd like you to start it for them, run that same command in a terminal they can see and leave open.

## 6. Optional: add frontmatter, with consent

Voices and questions need a little structure in the notes: a type, a sources field, a status. First check whether the notes already have them under other names: then `fields` and `sources.fields` are enough, and no note needs to change. If the vault has none, the Reading Room still works, but every page says "A note" (or what your `shelvedIn` rules say). You may offer to add frontmatter. This step changes the person's notes, so:

- **Is it worth it?** Offer it when a whole kind of note is missing structure (all the questions lack a status, most notes lack a date). A single stray note, like a "Start here" note at the root, is fine as "A note": leave it. Mention it; don't change it unasked.
- **Can't ask?** Skip this step and list what you would propose. Every point below needs the person's own answer.


1. **Explain what it would light up.** For example: "If your book notes get `type: book` and `sources: [the author]`, each page will say 'An idea from the author', and each author gets a room on the voices page." Be concrete about which rooms change.
2. **Show a sample first.** Pick up to five representative notes (all of them, if fewer would change). For each, show the frontmatter before and after, exactly as you would write it.
3. **Recommend a backup.** Ask the person to commit the vault to git, or copy it, before you start. Wait until they say it's done.
4. **Write only after a clear yes**, and only what they agreed to. If they agree to some changes and not others, do only those.
5. **Frontmatter only.** Add or change fields between the `---` lines at the top of the note. Keep every existing field and its value. Never touch the body, the title or the file name. Never add personal names the person didn't already write in the note, and never add a field that labels a person (diagnoses, judgements). A note with no frontmatter gets a new block at the very top.
6. **Report** what you changed: how many notes, which fields, and how to undo it (their backup, or `git checkout` if it's a git repository).

Then run step 5 again.

## A powerful setup: the checklist

The Reading Room is at its best when it can tell the person's voices apart and show how their thinking connects. A strong setup has:

- [ ] **Fields**: `fields` points at the notes' own type and status fields, if they aren't called `type` and `status`.
- [ ] **Books**: 2–5 map notes with `##` chapters, or folders, each with enough pages to browse, in clearly different colours. Most pages sit on a shelf (`npm run inspect`: "N of them on a book's shelf").
- [ ] **Links across books**: the cloud shows bridges between clusters, not separate islands.
- [ ] **Voices**: every common note type has a rule; the person's own notes are `own`; outside ideas name their source with `{teachers}`; few or no pages say "A note".
- [ ] **Sources with rooms**: the people, teachers and books that matter have notes of a `voiceTypes` type, so each has a room even before many pages cite them; practitioners are marked with a role. People without a note of their own are grouped by `names` on the voices page.
- [ ] **Questions**: question notes with a `status`; settled words listed; a `review` month on the ones to come back to, so they ripen onto the home page.
- [ ] **History**: a date field, so the history and "Watch it grow" in the cloud tell the vault's real story.
- [ ] **Threads**: two or three reading paths through the vault's best sequences.
- [ ] **Back room**: templates and working files kept off the shelves.
- [ ] **Neighbours and today**: headings in the person's own words; today's page drawn from the kinds of note worth rereading.
- [ ] **Librarian** (if they use it): `voices` and `apart` describe their voices in one line each.
- [ ] **No problems** in `npm run inspect`, and every room checked on the scratch server.

When you finish, give the person a short summary: what each book holds, how pages are labelled, what you left out, and how to edit `reading-room.yaml` later (save and reload; mistakes are shown in the terminal and the back room).
