import { about } from './about.mjs';
import { actions, dropZone, field, segmented } from './layout.mjs';

export default {
  slug: 'decode',
  crumb: 'Transaction decoder',
  title: 'Dogecoin transaction decoder',
  description: 'Paste a raw Dogecoin transaction and read it: inputs, outputs, addresses, fee, signatures and standardness. Runs in your browser.',
  h1: 'Transaction decoder',
  lead: 'Paste a raw transaction and read it: where the coins come from, where they go, the fee and the signatures.',
  script: 'decode',
  body: `<div class="u-wrap t-page">
  <div class="t-work">
    <form id="decode-form" class="u-card flat t-in" novalidate>
      <h2 class="t-panel-title">Transaction</h2>
      ${field('tx', 'Raw transaction (hex) or PSBT', '<textarea id="tx" rows="6" autocomplete="off" spellcheck="false" placeholder="01000000012a... or cHNidP8..." aria-describedby="tx-hint"></textarea>', 'Spaces, line breaks and a leading 0x are ignored. A PSBT (BIP174) in base64 or hex works too. Public data only: this page never needs a private key or recovery phrase.')}
      ${dropZone('file', 'or drop a DogeJS transaction file or a PSBT here (.json, .psbt)')}
      <div id="file-status" class="t-status" role="status" aria-live="polite"></div>
      <div class="t-field">${segmented('net', 'Show addresses for', [['mainnet', 'Mainnet', true], ['testnet', 'Testnet'], ['regtest', 'Regtest']])}</div>
      <details id="prev-details" class="t-plain">
        <summary>Previous transactions (optional)</summary>
        ${field('prev', 'Previous transactions (hex), one per line', '<textarea id="prev" rows="4" autocomplete="off" spellcheck="false" aria-describedby="prev-hint"></textarea>', 'Adds the fee and checks each signature. A transaction does not say what its inputs are worth, so paste the ones that created the coins it spends.')}
      </details>
      ${actions('<button type="submit" class="u-btn">Decode</button>', { clear: true })}
    </form>
    <div id="out" class="t-res" role="region" aria-label="Decoded transaction"></div>
  </div>
</div>

<div class="u-wrap t-after">
  <div class="u-prose">
    <section>
      <h2>Reading the result</h2>
      <ul>
        <li><strong>Input</strong>: a coin being spent, named by the transaction that created it and its output number. Its script holds the proof that you may spend it.</li>
        <li><strong>Output</strong>: a new coin, an amount and a locking script. An address is a friendly way to write the common locking scripts.</li>
        <li><strong>Fee</strong>: inputs minus outputs. It is not written in the transaction, so it needs the previous transactions.</li>
        <li><strong>Signatures</strong>: checked for the standard templates (pay to key hash, pay to key, multisig and P2SH of those). This is not full script validation, and it does not show that the coins are unspent.</li>
        <li><strong>PSBT</strong>: a partially signed transaction in the BIP174 format that other wallets and hardware-wallet tools use. It carries the previous transactions, so the fee and the signatures are checked. Save it as a DogeJS file or export it again. SegWit PSBTs are refused: Dogecoin has no SegWit.</li>
        <li><strong>Strict input</strong>: odd characters, truncated data, extra bytes, non-canonical lengths and SegWit encodings are refused with the reason.</li>
      </ul>
    </section>
    ${about('decode')}
  </div>
</div>`,
};
