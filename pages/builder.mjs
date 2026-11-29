import { about } from './about.mjs';
import { BUILDER_CONNECT, actions, dropZone, field, segmented } from './layout.mjs';

export default {
  slug: 'builder',
  crumb: 'Transaction builder',
  connect: BUILDER_CONNECT,
  title: 'Unsigned Dogecoin transaction builder',
  description: 'Choose coins, add outputs and a change address, see the fee and checks, and export an unsigned Dogecoin transaction to sign elsewhere. No keys.',
  h1: 'Transaction builder',
  lead: 'Choose the coins to spend and where they go. The builder works out the fee and exports an unsigned transaction to sign in your own wallet.',
  quiet: 'Runs entirely in your browser. The optional coin loader contacts only the endpoint you type, and only when you press its button.',
  script: 'builder',
  body: `<div class="u-wrap t-page">
  <div class="t-work wide">
    <div class="u-card flat t-in">
      <form id="builder-form" novalidate>
        <div class="t-toolbar">
          ${segmented('net', 'Network', [['testnet', 'Testnet', true], ['mainnet', 'Mainnet']])}
          ${segmented('mode', 'What to send', [['payments', 'Amounts I list', true], ['sweep', 'Everything to one address']], 'mode')}
        </div>
        <p id="mainnet-banner" class="u-help" hidden>Mainnet selected: amounts are real DOGE.</p>
        ${dropZone('file', 'or drop a DogeJS transaction file to edit it (.json)')}
        <div id="file-status" class="t-status" role="status" aria-live="polite"></div>
        <div class="t-section-title"><h2>Coins to spend</h2></div>
        <p class="u-help">Paste each coin&rsquo;s previous transaction when you can. The amount is then read from it and verified; a typed amount cannot be checked.</p>
        <div id="utxos" class="t-list"></div>
        <button type="button" class="u-btn alt sm t-add" id="add-utxo">Add a coin</button>
      </form>
      <details id="endpoint-details" class="t-plain t-endpoint">
        <summary>Load coins from an endpoint (optional)</summary>
        <form id="endpoint-form" novalidate>
          <p class="u-help">Contacts only the endpoint you type, and only when you press a button. It checks which network the endpoint serves first. There is no default endpoint: use your own node or indexer.</p>
          <div class="t-grid2">
            ${field('endpoint', 'Endpoint (https)', '<input id="endpoint" type="text" autocomplete="off" spellcheck="false" placeholder="https://your-indexer.example/api">')}
            ${field('load-address', 'Address whose coins to list', '<input id="load-address" type="text" autocomplete="off" spellcheck="false">')}
          </div>
          <div class="t-actions">
            <button type="button" class="u-btn alt sm" id="check-net">Check network</button>
            <button type="button" class="u-btn sm" id="load">Load coins</button>
          </div>
        </form>
        <div id="load-status" class="t-status" role="status" aria-live="polite"></div>
      </details>
      <form id="builder-form-2" novalidate>
        <div class="t-section-title"><h2 id="outputs-title">Where the coins go</h2></div>
        <p id="sweep-note" class="u-help" hidden>Every listed coin is spent. The address receives the total minus the fee, with no change output.</p>
        <div id="outputs" class="t-list"></div>
        <button type="button" class="u-btn alt sm t-add" id="add-output">Add a payment</button>
        <div class="t-section-title"><h2>Options</h2></div>
        <div class="t-grid2">
          ${field('feerate', 'Fee rate (DOGE per kB)', '<input id="feerate" type="text" inputmode="decimal" autocomplete="off" placeholder="0.01 (recommended)">')}
          <div id="selection-wrap" class="t-field"><label for="selection">Which coins to use</label><select id="selection">
            <option value="all" selected>Every listed coin</option>
            <option value="largest-first">Largest first</option>
            <option value="in-order">In the order listed</option>
          </select></div>
        </div>
        <div class="t-grid2">
          ${field('opreturn', 'Note on the chain (OP_RETURN)', '<input id="opreturn" type="text" autocomplete="off" spellcheck="false" aria-describedby="opreturn-hint">', 'At most 80 bytes. Public forever. Start with 0x for hex.')}
          <div id="change-wrap" class="t-field"><label for="change">Change address (yours)</label><input id="change" type="text" autocomplete="off" spellcheck="false" aria-describedby="change-hint"><p class="u-help" id="change-hint">What is left after payments and fee goes here.</p></div>
        </div>
        <div class="t-check"><input id="requireprev" type="checkbox"><label for="requireprev">Require previous transactions (refuse coins whose amount cannot be verified)</label></div>
        <p class="u-help">Nothing here signs. There is no field for a private key or recovery phrase.</p>
        ${actions('<button type="submit" class="u-btn">Build transaction</button>', { clear: true })}
      </form>
    </div>
    <div class="t-res t-sticky">
      <div id="build-out" class="t-res" role="region" aria-label="Built transaction"></div>
    </div>
  </div>
  <div id="build-detail" class="t-res t-detail"></div>
</div>

<div class="u-wrap t-after">
  <div class="u-prose">
    <section>
      <h2>Good to know</h2>
      <ul>
        <li><strong>Unsigned</strong>: nothing here signs. Sign the saved file in your own wallet or with the command-line tool, or collect signatures on the <a href="../multisig/">multisig page</a>.</li>
        <li><strong>Change</strong>: the rest of a coin goes back to you. Less than 0.01 DOGE of leftover goes to the miners, as Dogecoin Core&rsquo;s wallet does.</li>
        <li><strong>Fee</strong>: inputs minus outputs, so a wrong amount quietly changes it. The fee guard checks it against the size, the relay minimum and the ceiling.</li>
        <li><strong>Everything to one address</strong> spends every coin and takes the fee out of the amount. <strong>Fee from this amount</strong> on a payment does the same for that payment, like <code>subtractfeefromamount</code>.</li>
        <li><strong>Dust</strong>: outputs below 0.01 DOGE are refused. Sizes assume 72-byte signatures, so the signed transaction is never larger than shown.</li>
        <li>A loaded endpoint can hide coins or list spent ones. The page verifies each coin against its previous transaction, but cannot know it is still unspent.</li>
      </ul>
    </section>
    ${about('builder')}
  </div>
</div>`,
};
