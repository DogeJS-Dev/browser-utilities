# @dogejs/webtools

> The full reference. The short overview, screenshots and status are in the [README](../README.md).

Static browser tools for Dogecoin: decode a transaction, inspect addresses and keys, coordinate a multisig, build an unsigned transaction, convert units. Plain HTML, one script per page, no server, no analytics.

The pages never ask for a private key or seed, and a test enforces it.

## Install

Not published to npm; the package is marked `"private": true`. It is the source of the tool pages on <https://dogejs.com/tools/>. Build it from this repository (`core` and `backends` are installed from their git tags):

```sh
npm install
```

## Quick example

Build the pages into `dist/` and serve them (`DOGEJS_TOOLS_OUT` picks another folder; `SITE_DIR=../website npm run build:site` writes `site/tools` of a website checkout):

```sh
npm run build
python3 -m http.server 8080 --directory dist     # then open http://127.0.0.1:8080/
```

The output is `index.html`, `tools.css`, `js/<tool>.js` and one `<tool>/index.html` per tool: `decode`, `address`, `multisig`, `builder`, `units`.

## API overview

There is no JavaScript API: the package builds pages. The tools are listed below, followed by the file formats they read and write, their security rules and the scripts of this folder.

## Pages

- `decode`: raw transaction, transaction file or PSBT, visual view, signature check, fee guard. Saves an opened file or PSBT as either.
- `address`: validate an address or public key, verify a signed message.
- `multisig`: create a P2SH address, see who has signed, combine signed copies. Opens and saves files and PSBTs.
- `builder`: build an unsigned transaction (payments, sweep, fee from the amount), export it as a file, hex or PSBT. Optional endpoint with network check.
- `units`: DOGE and koinu converter, fee bar, Dogecoin Core policy table.

## Files

Pages read `dogejs-tx` and `dogejs-multisig` files (version 2 with checksum, CLI version 1, and the 0.1.0 browser formats) and always write version 2. See `@dogejs/core` FILE-FORMATS.

PSBTs (BIP174, version 0) are read as base64 or hex text, pasted or opened, and as binary `.psbt` files; they are written as base64 text (`.psbt.txt`). A PSBT is opened into the same model as a transaction file when it carries the previous transactions (values and fee come from those alone), so it gets the same checks and display. SegWit PSBTs are refused: Dogecoin has no SegWit. See `@dogejs/core` docs/PSBT.md.

## Security

Every page has a strict Content Security Policy: no inline script or style. Only the builder may connect, to an endpoint you type (https or loopback), and only when you press a button. Before loading coins it checks that the endpoint serves the selected network.

## Scripts (run inside this folder)

- `npm run build` writes the pages and bundles to `dist/` (`DOGEJS_TOOLS_OUT` to choose a folder). `npm run build:site` with `SITE_DIR=<website checkout>` writes them to `site/tools` there.
- `npm test`, `npm run typecheck`.
- `npm run gen:samples` regenerates `src/samples.ts`.
- `scripts/make-test-files.ts` and `scripts/browser-check.py` run the real-browser check (Playwright with Chrome, pages served from the build folder).

## Status

Version 0.5.1, private (not published to npm). Not audited. Tested with unit tests in jsdom and checked in headless Chrome. The builder's optional endpoint has only been tried against fakes, and nothing has been run against the real Dogecoin network. The tools build and inspect unsigned data; they never hold keys.

## Licence

MIT, see [LICENSE](../LICENSE). DogeJS is an independent community project and is not affiliated with the Dogecoin Foundation.
