# Folio

A Notion-style workspace that runs on your own computer: pages, databases, boards, calendars, charts, forms, automations, reminders and optional AI. Your data stays in plain files on your disk, with no account needed.

## Install on Windows

You need [Node.js](https://nodejs.org) 20 or newer.

```powershell
git clone https://github.com/toulene/folio.git
cd folio
npm install
npm run build:app
mkdir data
```

Then open `app\Folio.exe`. The first build downloads about 160 MB. Keep the `app` and `data` folders together inside `folio`.

To run it in a browser instead, use `npm start` and open http://localhost:4321.

## Your data

Everything you write is in the `data` folder: one file per page, plus history, uploads and settings. It is never committed to Git. Copy that folder to back it up.

## What leaves your computer

- **AI** (off until you add an Anthropic API key): the current page and matching pages go to Anthropic.
- **Phone reminders** (off until you turn them on): task names and times go to [ntfy.sh](https://ntfy.sh).
- Link previews and embeds contact the sites you add.

## Develop

| Command | What it does |
| --- | --- |
| `npm start` | Run the server |
| `npm run desktop` | Run the desktop window without building |
| `npm run build:app` | Build the Windows app into `app` |
| `npm test` | Run the tests |

See [GUIDE.md](GUIDE.md) for how to use every feature.

## License

[MIT](LICENSE)
