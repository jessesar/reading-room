# Publishing a demo, and sharing your copy

The Reading Room runs on your own computer and never publishes anything. This page is for when you want to show it to someone: a static demo anyone can open in a browser, or a zip of your copy of the code.

**A demo of a vault publishes that vault.** Every page in it, every title, every name in the frontmatter, the questions and the history, is readable by anyone who has the address. The easy, safe demo is the sample vault that comes with the Reading Room, *A year of slowing down*. Export your own vault only if you mean to publish all of it, and run the [privacy check](#check-for-anything-private) first.

## Export a demo

```sh
npm run demo:export
```

This writes the sample vault's demo to `out/`. To export another vault, or to set the details yourself:

```sh
node tools/export-demo.mjs <vault> <outDir> [--now YYYY-MM-DD] [--name "Vault name"] [--base /path] [--home URL] [--repo URL]
```

- `--now` is the day the demo is frozen at. By default it is the day after the newest date in the vault's `history.dateField`, so the date on the lectern, today's page, "new on the shelves" and the history read the same on every export. File times mean nothing in a fresh checkout, so when the vault has a date field the export takes each note's times from it.
- `--name` is the vault's name in the line at the top of each page.
- `--base` is the path the demo will be served under, if it isn't the root of its domain: `--base /reading-room/demo` for `https://example.com/reading-room/demo/`. Every link, script, font and fetch in the export then points there. Leave it out to serve the demo at the root.
- `--home` and `--repo` are where the line at the top of each page leads: "How to set up yours" goes to `--home` (by default `https://jessesar.com/reading-room/`), "The code" to `--repo` (by default `https://github.com/jessesar/reading-room`).
- The export empties its folder before writing, so it only writes to a folder that is new, empty, or an earlier export (which holds a small marker file, `.reading-room-demo`). It refuses your home folder, the root of a disk, the vault itself, a folder inside the vault and a folder that holds the vault.

### What changes in the demo

Each page carries one quiet line at the top saying it is a demo, and `static/demo.js`, which stands in for the server in the visitor's browser:

- **Search** and **open a page at random** run in the browser, over `search-index.json`.
- **Reading progress** (where you were, what you finished) is kept in the visitor's own browser only, in local storage. Nothing is sent anywhere.
- **The librarian** isn't there. Its panel explains that in your own Reading Room it is a small model running on your computer with Ollama.
- Every file and folder is named with a safe key made from the title (letters, digits, `-`, `_` and `~`), so the export works on Windows, macOS and Linux and on any static host. A page is at `p/<key>/`; a page opened from a book or a thread has its own copy at `p/<key>/via/<key>/`, so the pages around it and the page turns follow that book or thread, as they do in the app.
- An address as the app writes it, such as `/p/A broad margin`, isn't a file in the export. It reaches `404.html`, which sends the visitor on to the page. Two titles that differ only in capitals can't both be kept (they would be one file on macOS and Windows): the export keeps the first and says so.

### Look at it before you publish

Serve `out/` with any static server and read through it, for example `npx serve out` (for an export with `--base`, serve it under that path). Check the lectern, a book, a page and its peek, the contents, search, a voice room, the questions, the history and the cloud.

### Host it

Any static host works (Cloudflare Pages, GitHub Pages, Netlify, or a folder on your own web server). No server runs there and nothing needs securing.

- **At the root of a domain or subdomain:** upload the contents of `out/` as the site's root. On Cloudflare Pages, create a project with direct upload (or `npx wrangler pages deploy out`), no build command.
- **In a folder of a bigger site:** export with `--base` set to that folder, and put the contents of `out/` there.

The export includes a `404.html`: it sends addresses as the app writes them on to their page, and shows a calm "No such page" for anything else. Your host must answer a missing address inside the demo with that file. Cloudflare Pages does this by itself (it uses the nearest `404.html` up the folder tree); on other hosts, check that a missing page inside the demo shows the demo's "No such page".

## Check for anything private

Before you publish a demo or any folder that came near your notes, check it for anything from your own vault:

```sh
npm ci    # the first time: the check reads frontmatter with the same YAML parser as the app
node tools/privacy-check.mjs --vault /path/to/your/vault <folder to check>
```

It looks through the folder for every note title in your vault (and their aliases), every name in the frontmatter fields your settings name in `sources.fields` and `sources.speaker`, and your own name, email and user name from git and this computer. A title matches only as a whole, in any case, at word boundaries; file names are checked as well as contents. Hits print only to your terminal, and it ends with `No hits.` (exit code 0) when there are none.

- `--settings <file>`: your settings file, if it isn't `reading-room.yaml` in the vault.
- `--allow <file>`: your own allow list, one term per line, for ordinary words that happen to be titles in your vault. Keep it private, outside the folder you publish. `tools/privacy-allow.txt`, the public list (the sample vault's teachers and its invented coach), is always read as well.
- `--name <name>`: another name to look for.

It reads files only, not git history, commit messages or authors.

## Share your copy as a zip

```sh
npm run release:zip
```

This writes `reading-room.zip`: the committed code (`HEAD`), in one folder named `reading-room/`, without the design notes (`docs/superpowers/`) and the agents' working notes (`.superpowers/`). Uncommitted changes are not in it. Someone who unzips it runs `./start.sh /path/to/their/vault` inside, as in the README; they don't need git. To offer it on GitHub, attach it to a release.
