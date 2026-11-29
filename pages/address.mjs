import { about } from './about.mjs';
import { actions, field } from './layout.mjs';

export default {
  slug: 'address',
  crumb: 'Address inspector',
  title: 'Dogecoin address and key inspector',
  description: 'Check a Dogecoin address, turn a public key into addresses, and verify a signed message. No private keys are ever needed or accepted.',
  h1: 'Address inspector',
  lead: 'Check an address, turn a public key into addresses, or verify a signed message.',
  script: 'address',
  body: `<div class="u-wrap t-page">
  <div class="t-work">
    <div class="u-card flat t-in">
      <div class="u-tabs" role="tablist" aria-label="Inspector">
        <button type="button" class="u-tab" role="tab" id="tab-addr" aria-controls="panel-addr" aria-selected="true">Address</button>
        <button type="button" class="u-tab" role="tab" id="tab-pub" aria-controls="panel-pub" aria-selected="false" tabindex="-1">Public key</button>
        <button type="button" class="u-tab" role="tab" id="tab-msg" aria-controls="panel-msg" aria-selected="false" tabindex="-1">Verify message</button>
      </div>
      <div id="panel-addr" role="tabpanel" aria-labelledby="tab-addr">
        <form id="form-addr" novalidate>
          ${field('addr', 'Dogecoin address', '<input id="addr" type="text" autocomplete="off" spellcheck="false" placeholder="D..." aria-describedby="addr-hint">', 'Mainnet starts with D (ordinary) or 9 or A (script). Testnet starts with n or 2. Checked as you type.')}
        </form>
      </div>
      <div id="panel-pub" role="tabpanel" aria-labelledby="tab-pub" hidden>
        <form id="form-pub" novalidate>
          ${field('pubkey', 'Public key (hex)', '<input id="pubkey" type="text" autocomplete="off" spellcheck="false" placeholder="02... or 03... (66 hex digits), or 04... (130)" aria-describedby="pubkey-hint">', 'A public key is safe to share: 33 bytes compressed or 65 uncompressed. This page never needs a private key or recovery phrase.')}
        </form>
      </div>
      <div id="panel-msg" role="tabpanel" aria-labelledby="tab-msg" hidden>
        <form id="form-msg" novalidate>
          ${field('v-addr', 'Address that signed', '<input id="v-addr" type="text" autocomplete="off" spellcheck="false" placeholder="D...">')}
          ${field('v-msg', 'Message', '<textarea id="v-msg" rows="3" autocomplete="off" spellcheck="false" aria-describedby="v-msg-hint"></textarea>', 'Must match exactly, character for character.')}
          ${field('v-sig', 'Signature (base64)', '<textarea id="v-sig" rows="2" autocomplete="off" spellcheck="false" placeholder="H5x...=="></textarea>')}
          <div class="t-actions"><button type="submit" class="u-btn">Verify signature</button></div>
        </form>
      </div>
      ${actions('')}
    </div>
    <div class="t-res">
      <div id="out-addr" class="t-res" role="region" aria-label="Address result"></div>
      <div id="out-pub" class="t-res" role="region" aria-label="Public key result" hidden></div>
      <div id="out-msg" class="t-res" role="region" aria-label="Message verification result" hidden></div>
    </div>
  </div>
</div>

<div class="u-wrap t-after">
  <div class="u-prose">
    <section>
      <h2>Good to know</h2>
      <ul>
        <li><strong>Valid</strong> means well formed with a correct checksum. It does not mean anyone holds the key.</li>
        <li><strong>Network</strong>: mainnet is real Dogecoin, testnet is a practice network, regtest is a local test chain. Testnet and regtest share script (P2SH) prefixes, so those can be ambiguous.</li>
        <li><strong>hash160</strong>: the 20-byte fingerprint inside an address.</li>
        <li><strong>Compressed and uncompressed</strong> keys are two forms of the same key and give two different addresses.</li>
        <li><strong>Signed messages</strong> use the format of Dogecoin Core&rsquo;s <code>signmessage</code> and work for ordinary (P2PKH) addresses.</li>
      </ul>
    </section>
    ${about('address')}
  </div>
</div>`,
};
