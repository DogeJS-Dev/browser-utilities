// "About this tool": the compact documentation block under each tool page. Plain HTML, no inline styles or scripts.
const REPO = 'https://github.com/DogeJS-Dev/browser-utilities';
const li = (a) => a.map((x) => `<li>${x}</li>`).join('\n        ');

export const ABOUT = {
  decode: {
    what: 'Takes a raw transaction, a DogeJS transaction file or a PSBT and shows it in plain words: every input and output, the fee, and whether the signatures check out.',
    formats: ['Raw transaction as hex text.', 'A DogeJS transaction file (JSON, version 2; files from earlier versions open too).', 'A PSBT (BIP174) as base64 or hex text, or a binary <code>.psbt</code> file.'],
    checks: ['Strict parsing: odd characters, truncated data, extra bytes, non-canonical lengths and SegWit encodings are refused with the reason.', 'Fee from inputs minus outputs when the previous transactions are present, with the fee guard.', 'Signatures for the standard templates (pay to key hash, pay to key, multisig, and P2SH of those). It is not full script validation and does not show that the coins are unspent.'],
  },
  address: {
    what: 'Checks a Dogecoin address, turns a public key into its addresses, and verifies a message signed by an address.',
    formats: ['An address (<code>D&hellip;</code> on mainnet, <code>n</code> or <code>m</code> on testnet, P2SH too).', 'A public key as hex: compressed (66 digits) or uncompressed (130).', 'An address, a message and a base64 signature in Dogecoin Core <code>signmessage</code> format.'],
    checks: ['Base58Check checksum and version byte, giving the network and the type.', 'The hash160 inside the address.', 'The signature is recovered and compared with the address. It works for ordinary (P2PKH) addresses.'],
  },
  multisig: {
    what: 'Creates an m-of-n P2SH address from public keys, shows who has signed a transaction, and combines the copies that co-signers send back.',
    formats: ['Public keys in hex, one per line.', 'A DogeJS multisig descriptor (JSON) and a DogeJS transaction file.', 'PSBTs (BIP174) in Sign and Combine, pasted one per line or dropped, and exported again.'],
    checks: ['A loaded descriptor must fit together: network, m, n, keys, redeem script and address.', 'Each signature is checked against the keys in the redeem script.', 'Combine refuses copies that are not the same transaction.'],
  },
  builder: {
    what: 'Picks coins, adds payments, shows the fee and exports an unsigned transaction as a DogeJS file or a PSBT. It never signs.',
    formats: ['Coins typed in, pasted as JSON, or fetched from an endpoint you type (an Esplora-style indexer).', 'Outputs as address and amount.', 'Export: DogeJS transaction file, raw transaction, or PSBT.'],
    checks: ['Each fetched coin is verified against its previous transaction: txid, value and script.', 'Fee guard against the size, the relay minimum and the ceiling; outputs under 0.01 DOGE (dust) are refused.', 'Addresses must belong to the chosen network.'],
  },
  units: {
    what: 'Converts between DOGE and koinu and works out a fee from a size and a rate, using Dogecoin Core&rsquo;s default numbers.',
    formats: ['DOGE with up to 8 decimal places, or whole koinu.', 'A size in bytes and a rate in DOGE per kB.'],
    checks: ['All arithmetic is on whole numbers (bigint), so there is no rounding error.', 'The fee is <code>rate &times; bytes / 1000</code>, rounded down, at least 1 koinu.', 'The policy table shows each Core constant with where it comes from in Core&rsquo;s source.'],
  },
};

export function about(slug) {
  const a = ABOUT[slug];
  return `<section id="about">
      <h2>About this tool</h2>
      <p>${a.what}</p>
      <h3>Formats accepted</h3>
      <ul>
        ${li(a.formats)}
      </ul>
      <h3>Checks it performs</h3>
      <ul>
        ${li(a.checks)}
      </ul>
      <h3>Privacy</h3>
      <p>It runs in your browser. Nothing you enter is sent anywhere, and the page&rsquo;s Content Security Policy blocks connections it does not need${slug === 'builder' ? ' (the builder may reach only an endpoint you type)' : ''}. There is no field for a private key or recovery phrase.</p>
      <h3>Self-hosting</h3>
      <p>The tools are static files. Save the <code>tools</code> folder and open it from any web server, or build it yourself from <a href="${REPO}">github.com/DogeJS-Dev/browser-utilities</a> with <code>npm install</code> and <code>npm run build</code>.</p>
    </section>`;
}
