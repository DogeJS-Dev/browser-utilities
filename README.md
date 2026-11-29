<p align="center"><img src="docs/logo.png" alt="DogeJS" width="220"></p>

# DogeJS Browser Utilities

Decode a transaction, check an address, coordinate a multisig or build an unsigned transaction. Five static pages, no server.

[Live demo](https://dogejs.com/tools/) · [Documentation](docs/REFERENCE.md) · [All DogeJS projects](https://github.com/DogeJS-Dev)

<p align="center"><img src="docs/hero.jpg" alt="The transaction decoder showing a decoded transaction and its fee check" width="900"></p>

## What it does

- **Transaction decoder**: paste a raw transaction and see every input, output, the fee and the checks, including a signature check when you also paste the previous transactions.
- **Address inspector**: check an address or key, its network and its checksum, and see what it means.
- **Transaction builder**: make an unsigned transaction file to sign somewhere else (your wallet or the CLI). These pages never sign.
- **Multisig coordinator**: share the file, collect signatures and see who has signed and who is missing.
- **Units and fees**: convert between DOGE and koinu and work out fees. It all runs in your browser, with no server and no analytics.

## Try it

Open the five pages: <https://dogejs.com/tools/>

The pages are plain static files, so you can also save the folder and use them offline. To build them yourself:

```sh
npm install && npm run build
```

## Screenshots

<p align="center"><img src="docs/tools-decode-desktop.png" alt="Decode a transaction and see every input, output and fee." width="720"></p>
<p align="center"><em>Decode a transaction and see every input, output and fee.</em></p>

<p align="center"><img src="docs/tools-builder-desktop.png" alt="Build an unsigned transaction file to sign somewhere else." width="720"></p>
<p align="center"><em>Build an unsigned transaction file to sign somewhere else.</em></p>

<p align="center"><img src="docs/tools-multisig-desktop.png" alt="Coordinate a multisig: share the file, collect signatures." width="720"></p>
<p align="center"><em>Coordinate a multisig: share the file, collect signatures.</em></p>

<p align="center"><img src="docs/tools-address-desktop.png" alt="Inspect an address." width="720"></p>
<p align="center"><em>Inspect an address.</em></p>

## Install

This package is private and not on npm: it builds the pages. Clone the repository and build:

```sh
git clone https://github.com/DogeJS-Dev/browser-utilities.git
cd browser-utilities
npm install      # also installs core and backends from their git tags
npm run build    # writes dist/ (index.html, tools.css, js/<tool>.js and one folder per tool)
```

Serve the folder with any static server and open it:

```sh
python3 -m http.server 8080 --directory dist     # then open http://127.0.0.1:8080/
```

To put the build into a checkout of the [website](https://github.com/DogeJS-Dev/website) repository instead, run `SITE_DIR=../website npm run build:site` (it writes `site/tools`).

<!-- run-sh -->
```sh
test -f dist/index.html && test -f dist/js/decode.js && ls dist
```

## How it works

Each page is one script (an IIFE bundle built with esbuild) plus HTML and one shared stylesheet. The pages never ask for a private key or seed, and a test enforces it. One file moves between them: the builder writes a versioned, checksummed transaction file, the multisig page passes it around, and your wallet or the [cli](https://github.com/DogeJS-Dev/cli) signs it. The decoder is for checking the result before you broadcast it yourself.

The details, the file formats and the safety rules are in [docs/REFERENCE.md](docs/REFERENCE.md).

## Works with

- Built on [core](https://github.com/DogeJS-Dev/core) and [backends](https://github.com/DogeJS-Dev/backends) (the builder can optionally look up coins at an endpoint you give it).
- The files it writes are signed by the [cli](https://github.com/DogeJS-Dev/cli) or the [wallet](https://github.com/DogeJS-Dev/wallet).
- The built pages are published by the [website](https://github.com/DogeJS-Dev/website) repository.

## Status

Version 0.5.2, and the package is private. It has had no external security review. It is tested with unit tests in jsdom and checked in headless Chrome. The builder's optional endpoint has only been tried against fakes, and nothing has been run against the real Dogecoin network. The tools build and inspect unsigned data; they never hold keys.

## Contributing

Bug reports, ideas and pull requests are welcome. Read the [contributing guide](https://github.com/DogeJS-Dev/.github/blob/main/CONTRIBUTING.md) first: small, tested, explained.

```sh
npm install
npm run build
npm run typecheck
npm test
```

Report a security problem privately to hello@dogejs.com, never in a public issue. See [SECURITY.md](SECURITY.md).

The maintainers keep one combined development workspace for all DogeJS projects and publish each project from it as a repository of its own. An accepted pull request is applied there and appears here with the next release.

## Licence

MIT, see [LICENSE](LICENSE).
