# Reading Room

A calm place to read your Obsidian vault. It runs on your own computer, reads your notes and **never writes to them**, works with the internet off, and sends nothing anywhere. Obsidian stays the workshop; this is the library. Your notes become books with chapters, every page says whose voice it is in (your own, a teacher's, a session's), the questions you are holding wait in a room of their own, and the whole vault floats as a cloud you can fly through.

> If it helps you, you can support my work: [![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/J1V62CIRLR)

![A page in the Reading Room at night: the contents docked on the left with its chapter open, and the line under the title saying whose voice it is in](docs/read.jpg)

![The Reading Room's home page at night: today's page, the threads running through the year, and the books on their shelf](docs/home.jpg)

## Quick start

You need [Node.js](https://nodejs.org) 20 or newer. Git is optional.

Get the Reading Room in one of two ways, into a folder of its own (not inside your vault):

- **Download it:** `reading-room.zip` from the [latest release](https://github.com/jessesar/reading-room/releases/latest), then unzip it. You get a folder named `reading-room`.
- **Or clone it:** `git clone https://github.com/jessesar/reading-room.git`

Then, in a terminal, in that folder:

```sh
./start.sh /path/to/your/vault
```

Or let your AI start it for you (see [Set it up with your AI](#set-it-up-with-your-ai)). The first run installs what it needs (this needs the internet once) and remembers your vault, so next time `./start.sh` is enough. The terminal then shows:

- `http://localhost:4747`, to read on this computer
- an address with an access code (and a QR code) for a tablet or phone on the same wifi

Leave the window open while you read. Ctrl-C closes it.

Start it with `./start.sh`, not by double-clicking `Reading Room.command`: macOS blocks a `.command` file that came in a downloaded zip. Anywhere, `READING_ROOM_VAULT=/path/to/your/vault npm start` works too.

To look around before pointing it at your own notes, open the sample vault: `./start.sh sample-vault`. It is one invented person's year, kept the way a working vault is kept: patterns, events and decisions from their own life, concepts from five teachers, monthly sessions with a coach, tensions and questions, practices, and three maps.

### Updating

- **If you downloaded it:** download and unzip the new release next to the old folder, then move the `data/` folder from the old folder into the new one. `data/` holds where you left off, what you've read, the access code and the vault it remembers. Your settings live in your vault, so they need nothing. Then start the new folder with `./start.sh`, and delete the old one when you're happy.
- **If you cloned it:** `git pull`, then `npm install`, then `./start.sh`.

## The cloud

![A flight through the cloud of a real vault of about 250 notes](docs/cloud.gif)

Every note is a star, coloured by its book, and every link is a line between two stars. Fly through it with W, A, S and D, or pick a page and the room flies you there. This flight is through a real vault of about 250 notes; the page titles shown are invented.

## Set it up with your AI

The Reading Room works with any vault, even with no settings at all. It gets much better with a small settings file, `reading-room.yaml`, in your vault: which notes are your books, how to tell your voices apart, which notes are questions, reading paths through your notes.

The easiest way to write it is to ask your AI assistant (Claude Code, or the Claude desktop app with access to your files). Send it this first message, with your two paths filled in:

> Read docs/setup-with-your-ai.md in my reading-room folder at <path> and set up the Reading Room for my Obsidian vault at <path to my vault>. Ask me before you change anything in my notes.

It installs and starts the Reading Room if it needs to, looks at your vault, proposes settings and explains them, writes the file, and checks every room. It only adds frontmatter to your notes if you say yes, after seeing a sample.

To write or adjust the file yourself, every setting is in [docs/settings.md](docs/settings.md), and [sample-vault/reading-room.yaml](sample-vault/reading-room.yaml) is a worked example. `npm run inspect -- /path/to/vault` shows your vault's shape and what the Reading Room makes of your settings.

## Platforms

Mac and Linux are supported, and tested on every change. Windows should work (`npm start` with `READING_ROOM_VAULT` set), but it is not yet tested.

## Privacy

- **Read-only.** The Reading Room never writes to your vault. Its own state (where you left off, what you've read, today's page, the access code, the vault it remembers) lives in `data/` in this folder.
- **Offline.** Fonts and code are all local. It makes no outside requests.
- **Your network only.** Other devices on your wifi need the access code once, then are remembered. To change the code, delete `data/config.json` and start again (name your vault again when you do). To keep it to this computer alone: `HOST=127.0.0.1 ./start.sh`.
- **Live.** Every page load reads the vault, so an edit in Obsidian shows when you reload.

## The librarian (optional)

**Ask** in the top bar opens a librarian that finds pages, thinks things through with you, or asks you a question to sit with. It answers from your notes, links the pages it used, and keeps whose voice is whose. Its own words sit behind a dashed rule, so they are never mistaken for your notes.

It runs on a local model through [Ollama](https://ollama.com), on your own computer; the Reading Room refuses to talk to an Ollama anywhere else. Without it, everything else works as before.

- Install Ollama and start it, then `ollama pull qwen3:30b-a3b-instruct-2507-q4_K_M` (the librarian, 18 GB) and `ollama pull bge-m3` (finds pages by meaning, 1.2 GB). Without the second, it falls back to word search.
- To try another model: `READING_ROOM_MODEL=gemma3:27b ./start.sh`.

## Settings for the app itself

Environment variables: `PORT` (default 4747), `HOST` (default all addresses; `127.0.0.1` for this computer only), `READING_ROOM_VAULT`, `READING_ROOM_DATA` (default `data/`), `NO_QR=1` to skip the QR code.

## For developers

- `npm test` runs the tests: unit tests on small fixtures, and the whole app on the sample vault.
- `src/vault.js` reads the vault; `src/settings.js` reads `reading-room.yaml`; `src/voices.js` the voice rules; `src/library.js` books, questions, history and today's page; `src/pages.js` the HTML of each room; `src/server.js` the routes and the access gate; `src/ask.js` the librarian; `public/` the browser side.
- [docs/publishing.md](docs/publishing.md): export a static demo (of the sample vault, say) and host it, check a folder for anything private before you publish it, and make a zip of your copy (`npm run release:zip`).
- `tools/snapshot/` compares every route against a recorded baseline of a private vault. It needs that private data and isn't part of `npm test`. `npm run test:private` runs private checks kept outside the repo, and says so calmly when there are none.

## Licence

MIT. See [LICENSE](LICENSE).
