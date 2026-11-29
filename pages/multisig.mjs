import { about } from './about.mjs';
import { actions, dropZone, field, segmented } from './layout.mjs';

export default {
  slug: 'multisig',
  crumb: 'Multisig coordinator',
  title: 'Dogecoin multisig coordinator',
  description: 'Create an m-of-n multisig address, see which keys have signed a transaction, and combine co-signers’ signatures. No private keys accepted.',
  h1: 'Multisig coordinator',
  lead: 'Create an m-of-n address from public keys, track who has signed, and combine everyone’s signatures.',
  script: 'multisig',
  body: `<div class="u-wrap t-page">
  <div class="t-stepper" id="steps" role="tablist" aria-label="Steps of a multisig spend">
    <button type="button" class="t-step" role="tab" id="step-create" aria-controls="panel-create" aria-selected="true"><span class="n"><span>1</span></span><span>Create<small>the address</small></span></button>
    <button type="button" class="t-step" role="tab" id="step-share" aria-controls="panel-share" aria-selected="false" tabindex="-1"><span class="n"><span>2</span></span><span>Share<small>descriptor and transaction</small></span></button>
    <button type="button" class="t-step" role="tab" id="step-sign" aria-controls="panel-sign" aria-selected="false" tabindex="-1"><span class="n"><span>3</span></span><span>Sign<small>see who has signed</small></span></button>
    <button type="button" class="t-step" role="tab" id="step-combine" aria-controls="panel-combine" aria-selected="false" tabindex="-1"><span class="n"><span>4</span></span><span>Combine<small>then broadcast</small></span></button>
  </div>
  <div class="t-work">
    <div class="u-card flat t-in">
      <div id="panel-create" role="tabpanel" aria-labelledby="step-create">
        <form id="form-create" novalidate>
          <h2 class="t-panel-title">Create the address</h2>
          ${field('keys', 'Public keys (hex), one per line', '<textarea id="keys" rows="5" autocomplete="off" spellcheck="false" placeholder="02...&#10;03...&#10;02..." aria-describedby="keys-hint"></textarea>', 'Ask each co-signer for their public key (66 hex digits), up to 15 keys. Public keys only: this page never needs a private key or recovery phrase.')}
          <div class="t-grid2">
            ${field('m', 'Signatures required (m)', '<input id="m" type="text" inputmode="numeric" autocomplete="off" value="2">')}
            <div class="t-field">${segmented('net', 'Network', [['testnet', 'Testnet', true], ['mainnet', 'Mainnet']])}</div>
          </div>
          <div class="t-check"><input id="sort" type="checkbox"><label for="sort">Sort the keys (BIP 67), so their order does not matter</label></div>
          ${dropZone('create', 'or drop a multisig descriptor here (.json)')}
          <div id="create-file-status" class="t-status" role="status" aria-live="polite"></div>
          <div class="t-actions"><button type="submit" class="u-btn">Create address</button></div>
        </form>
      </div>
      <div id="panel-share" role="tabpanel" aria-labelledby="step-share" hidden>
        <h2 class="t-panel-title">Share with co-signers</h2>
        <p>Send the descriptor, and the unsigned transaction when you have one, to each co-signer. Everyone opens the descriptor and checks that it gives the same address.</p>
        <p class="u-help">Each co-signer signs in their own wallet or with the command-line tool and sends back their copy. The descriptor holds public keys only. Keep a backup: without every key in the right order the address cannot be rebuilt.</p>
        <p class="u-help">The descriptor appears on the right once you have created the address.</p>
      </div>
      <div id="panel-sign" role="tabpanel" aria-labelledby="step-sign" hidden>
        <form id="form-inspect" novalidate>
          <h2 class="t-panel-title">See who has signed</h2>
          ${dropZone('inspect', 'or drop a transaction file or a PSBT here (.json, .psbt)')}
          <div id="inspect-file-status" class="t-status" role="status" aria-live="polite"></div>
          ${field('i-tx', 'Partly signed transaction (hex) or PSBT', '<textarea id="i-tx" rows="4" autocomplete="off" spellcheck="false" aria-describedby="i-tx-hint"></textarea>', 'A PSBT (BIP174) from another wallet, in base64 or hex, shows who has signed it too.')}
          <details class="t-plain">
            <summary>Descriptor (optional)</summary>
            ${field('i-desc', 'Descriptor (JSON) or redeem script (hex)', '<textarea id="i-desc" rows="4" autocomplete="off" spellcheck="false" aria-describedby="i-desc-hint"></textarea>', 'Only needed when nobody has signed yet. A transaction file already holds it.')}
          </details>
          <div class="t-actions"><button type="submit" class="u-btn">Check signatures</button></div>
        </form>
      </div>
      <div id="panel-combine" role="tabpanel" aria-labelledby="step-combine" hidden>
        <form id="form-combine" novalidate>
          <h2 class="t-panel-title">Combine signatures</h2>
          ${dropZone('combine', 'or drop the files or PSBTs your co-signers sent back (.json, .psbt)', { multiple: true })}
          <div id="combine-file-status" class="t-status" role="status" aria-live="polite"></div>
          <ul id="c-files" class="t-filelist" aria-label="Files to combine"></ul>
          ${field('c-tx', 'Or paste copies of the same transaction, one hex per line', '<textarea id="c-tx" rows="5" autocomplete="off" spellcheck="false" aria-describedby="c-tx-hint"></textarea>', 'PSBTs (base64 or hex) are accepted too, one per line. Files and PSBTs give you a version 2 file and a PSBT back. Plain hex gives hex only.')}
          <details class="t-plain">
            <summary>Descriptor (optional)</summary>
            ${field('c-desc', 'Descriptor (JSON) or redeem script (hex)', '<textarea id="c-desc" rows="3" autocomplete="off" spellcheck="false"></textarea>')}
          </details>
          <div class="t-actions"><button type="submit" class="u-btn">Combine</button></div>
        </form>
      </div>
      ${actions('')}
    </div>
    <div class="t-res">
      <div id="out-create" class="t-res" role="region" aria-label="Created multisig"></div>
      <div id="out-share" class="t-res" role="region" aria-label="Descriptor to share" hidden></div>
      <div id="out-inspect" class="t-res" role="region" aria-label="Signature status" hidden></div>
      <div id="out-combine" class="t-res" role="region" aria-label="Combined transaction" hidden></div>
    </div>
  </div>
</div>

<div class="u-wrap t-after">
  <div class="u-prose">
    <section>
      <h2>Good to know</h2>
      <ul>
        <li><strong>m-of-n</strong>: m signatures needed out of n keys. Funds on the address move only when m keys agree.</li>
        <li><strong>Descriptor</strong>: a small JSON file with the network, m, n, the keys in order, the redeem script and the address. Loading one checks that all of it fits together.</li>
        <li><strong>Key order</strong> is part of the script. The same keys in another order make another address, unless you sort them (BIP 67).</li>
        <li><strong>Signature status</strong> is found by checking each signature against the keys in the redeem script. It does not know whether the coins being spent belong to this multisig.</li>
        <li><strong>PSBT</strong> (BIP174) is the format other wallets and hardware-wallet tools pass around. Open one in Sign or Combine, and export the result as a PSBT again. It must carry the previous transactions; SegWit PSBTs are refused, since Dogecoin has no SegWit.</li>
        <li>Build the transaction in the <a href="../builder/">builder</a>, sign it elsewhere, then combine the copies here.</li>
      </ul>
    </section>
    ${about('multisig')}
  </div>
</div>`,
};
