# Contributing to meterpane

Thanks for helping. This guide covers how to run, test and send a change.

Everyone who takes part, in issues, pull requests or anywhere else in the
project, is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Reporting a bug

Open an issue with:

- what you ran (the full command),
- what the page or `/api/stats` showed, and what you expected,
- your operating system and Node.js version (`node --version`),
- the browser, if the problem is in the page.

## Running and testing

You need Node.js 20 or newer. There is nothing to install.

```sh
node bin/meterpane.js   # start the dashboard at http://127.0.0.1:7650/
npm test                # unit, server and command-line tests (node:test)
npm run check           # check every JavaScript file parses
```

Please run `npm test` before sending a pull request. CI runs the same tests
on Linux with Node.js 20, 22 and 24, and on macOS and Windows with Node.js 22.

## Code layout

| File | Purpose |
| --- | --- |
| `src/stats.js` | Reading CPU, memory and disk use |
| `src/server.js` | The HTTP server, JSON API and live event stream |
| `bin/meterpane.js` | Command-line options |
| `public/index.html`, `public/style.css` | The page |
| `public/app.js` | Drawing the page from live updates |
| `public/format.js` | Formatting numbers, shared by the page and the tests |
| `test/` | Tests for each of the above |
| `scripts/screenshot.js` | Takes the README screenshot with headless Chrome (Node.js 22+) |

## Ideas for a first change

The "Limitations" section of the README lists features that aren't there
yet. Issues labelled "good first issue" are a good place to start too.
Leave a comment on one before you start, so two people don't work on the
same thing.

## Style

- No dependencies, for the server or the page. If a change seems to need one,
  open an issue first so we can talk it over.
- ES modules, tabs for indentation, and the same brace style as the existing
  code.
- The page must keep working under the strict Content Security Policy in
  `src/server.js`: no inline scripts or styles, and no outside requests.
- Add a test for every bug fix and new feature, and update `README.md` and
  `--help` when behavior changes.
- Add a line under "Unreleased" in `CHANGELOG.md`.

## Pull requests

- Keep each pull request to one change, and explain why it is needed.
- For changes to the page, add a screenshot to the pull request.
- Write commit messages with a short summary line (under 72 characters),
  a blank line, then the details.
- Contributions are accepted under the MIT License, the same as the project.
