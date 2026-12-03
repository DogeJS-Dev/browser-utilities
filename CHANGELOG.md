# Changelog

## 0.5.5 (2026-12-02)

### Changed
- Transaction builder and Multisig: Mainnet is now the network selected when the page opens. Testnet is still one tap away.

## 0.5.4 (2026-12-01)

### Changed
- Units and fees: the Dogecoin Core defaults table shows one card per row on phones (labels Constant, Value, Source) instead of scrolling sideways. Numbers and sources unchanged.

## 0.5.3 (2026-11-30)

- Tools index: one Doge hint between the rows instead of two inside the text columns (the hints are larger now). Tools, bundles and CSP unchanged.

## Unreleased

- The tools index (`/tools/`) uses the product pattern: a hero and one feature row per utility with a screenshot and an Open button. `shell()` accepts `hero` (a function returning the page head) and then loads `product.css`. The five tool pages are unchanged.

## 0.5.2

- Every tool page gains a compact "About this tool" section below the tool: what it does, the formats it accepts, the checks it performs, privacy (it runs in the browser) and self-hosting. The text lives in `pages/about.mjs`.
- The tools index shows fresh screenshots and an "Open" button on each tool card.
- No change to the tools, the bundles or the Content Security Policy of any page (still no inline styles or scripts).

## 0.5.1

- Decoder: an unsigned or partly signed file or PSBT is no longer reported as "A signature does not verify" (its empty signatures were being checked). It now reads "Unsigned transaction" or "Partly signed". "Signatures per input" is summarised ("0/1 on 40 inputs") when there are more than 8 inputs.
- Long status text in a pill (for example "1 signature present, not checked (no previous transaction)") wraps inside its box on narrow screens.
- Page footers: the first and last tool link on to the Light wallet and the Command line, like the other documentation pages.
- Tests: 313 (312 before).

## 0.5.0

PSBT (BIP174) on the decoder, the multisig coordinator and the builder. Uses `@dogejs/core` 0.4.0. All 0.4.0 functions are kept.

- Decoder: the transaction box and the drop zone take a PSBT (base64 or hex text, or a binary `.psbt` file). A PSBT with its previous transactions is shown like a transaction file (fee, fee guard, signatures); a PSBT card shows its network, previous transactions, signatures per input and the fields a DogeJS file cannot hold. Without previous transactions it is shown as a bare transaction with the reason. A "Save" card saves an opened file or PSBT as a DogeJS file or exports it as a PSBT.
- Multisig: Sign and Combine take PSBTs (dropped, or pasted one per line). Both export the result as a PSBT; a descriptor in the descriptor box puts the redeem script on multisig change.
- Builder: the export dialog has "Export PSBT". It warns when a coin has no previous transaction (signers refuse that input).
- Drop zones accept `.psbt`; a binary PSBT is handed to the page as base64 text.
- Still no inline styles or scripts, no field for a private key or recovery phrase; the Content-Security-Policy of each page is unchanged.
- Tests: 312 (303 before). Changed: the builder export test counts 3 download links (was 2) and checks the PSBT link; the safety test that opens a file on the decoder stubs `URL.createObjectURL` (the page now makes download links for opened files). Added 9 PSBT tests (helpers, decoder, multisig).

## 0.4.0

Settings dialogs, green check marks and finished result screens. All 0.3.0 functions are kept.

- Every tool has a "Settings" button at the top of the workspace, with a row of small chips that echo the current choices. It opens a native `<dialog class="u-modal">` (closes on the X, Escape and a click outside; focus returns to the button). Decoder: network, amounts in DOGE or koinu, details open. Address inspector: which networks a public key shows addresses for, details open. Multisig: network and key sorting. Builder: network, fee rate, coin selection, previous-transaction rule, amounts in DOGE or koinu. Units: fee figure in DOGE or koinu, digit grouping. The existing network, fee rate and selection controls moved into the dialogs with their ids unchanged. Settings are kept in memory only.
- Result marks: pass and fail states use `.u-ok` (green check) and `.u-bad` (red cross) with words. This covers the decoder's signature, standardness, structure and fee-guard checks, the multisig key board, the unit converter and the fee check. Decoder: a header result ("Signatures verified", "A signature does not verify", "Transaction decoded").
- Address inspector: a large valid or invalid mark on the address, public key and signed-message results.
- Multisig: a completion screen with the big green check when enough signatures are collected (Sign and Combine), and a success header when the address is created.
- Builder: the summary shows "Unsigned transaction ready" (or "Fee guard failed") and one Export button. Export opens a dialog with the file summary, Save file, Save hex and Copy hex.
- Still no inline styles or scripts; the Content-Security-Policy of each page is unchanged.
- Tests: 303 (was 291). Changed assertions: the decoder file test reads the fee guard pass mark as `.u-ok` (was `.t-pill.ok`); the builder save test finds the Save file link inside `#export-modal` (was `#build-out`). Added 12 tests for the Settings dialogs, marks, completion screen, export dialog and units.

## 0.3.0

Design overhaul on the DogeJS design system v2. All 0.2.0 functions are kept.

- Page chrome: every page loads `ui.css`, wraps its content in `<main class="ui">` and uses the v2 page head (breadcrumb, h1, one sentence, "Runs entirely in your browser."). `tools.css` is now a small stylesheet of what the tools need beyond `ui.css`. The Content-Security-Policy of each page is unchanged.
- Removed: the "Not audited" bars, safety and limits sections, warning boxes, stickers, hero blocks and the "Nothing leaves this page" card. The rule that no page has a field for a private key or recovery phrase stays, as quiet help text; a pasted secret is still cleared on the spot, with a short line under the field.
- Two-panel workspace (inputs left, results right, stacked on phones) with labelled fields, an "Open file" dropzone, one primary button and a "Load example" text button (`#load-example`; the `#sample` URL hash still loads the example).
- Decoder: header summary (txid with copy, size, fee, fee rate, signature pill), inputs to outputs flow with a slim fee connector, a checks card, a fee guard card and one collapsible "Details".
- Address inspector: tabs (Address, Public key, Verify message), results as you type, result card with a valid or not-valid pill.
- Multisig: a four-step tablist (Create, Share, Sign, Combine) and a key board with one row and one status pill per key.
- Builder: coins and payments as editable rows, a sticky live summary (inputs, outputs, fee, rate, size, who pays, fee guard pill, export buttons), segmented network (testnet default) and mode controls.
- Units: From/To converter with a swap control, fee calculator with one bar.
- Index: five product cards with real screenshots that open each tool with its example.
- Sample data is now labelled "Simulated"; the demo note and message are plain text.
- Tests: 291 (was 287). Assertions changed are listed in the build report.

## 0.2.0

- Files: the multisig and builder pages open and save `dogejs-tx` and `dogejs-multisig` version 2 files through `@dogejs/core` 0.3.0 (sha256 checksum). They still read CLI version 1 files and the 0.1.0 browser-tools formats. They always write version 2. The decoder also opens a transaction file and shows its summary, signature status and checksum result.
- "Open file" (file input and a marked drop zone) and "Save file" on the multisig and builder pages.
- Multisig: "who has signed" uses `inspectMultisigInput`. New "2 of 3" key board and a four-step indicator. Combining works on files.
- Fee guard: `checkTransactionFee` shown as a pass/fail panel in the decoder and builder.
- Builder: sweep ("send everything") and "take the fee from the amount", with a summary that says who pays the fee.
- Builder endpoint: the page asks the server which network it serves (`@dogejs/backends` 0.2.0, genesis hash) when you press Check or Load, and refuses to load coins on a mismatch.
- Decoder and builder: visual transaction view (inputs, fee, outputs), script-type tags, signature ticks with text.
- Units: two-way converter and a fee bar.
- Tools index: richer cards.
- All pages: shared layout, persistent safety note, inline validation, aria-live announcements, keyboard flow, reduced motion, 400px layouts.
- Unchanged: strict CSP, no private key or seed inputs, no default third-party endpoint.
- Dependencies: `@dogejs/core` 0.3.0, `@dogejs/backends` 0.2.0. Bundles are larger (builder 210 KB, others 100 to 170 KB).

## 0.1.0

First release: five static browser tools.
