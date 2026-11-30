import { TOOLS } from './layout.mjs';

const ALT = {
  decode: 'The transaction decoder showing a decoded testnet payment: a summary, then one input flowing to three outputs with the fee between them.',
  address: 'The address inspector showing a valid testnet address with its network, type and hash160.',
  multisig: 'The multisig coordinator showing a 2-of-3 key board with two keys signed.',
  builder: 'The transaction builder with one coin and one payment, and a live summary of totals, fee and fee guard.',
  units: 'The units and fees tool converting 12.5 DOGE to koinu, with a fee calculator and a bar.',
};
const SIZE = { decode: [2200, 888], address: [2200, 948], multisig: [2200, 888], builder: [2200, 840], units: [2200, 888] };
const ROWS = {
  decode: ['Read a raw transaction', 'Paste a transaction or open a file and see what it does: who pays, who gets paid, the fee and the signatures.',
    ['Inputs flow to outputs with the fee between them', 'Opens DogeJS transaction files and PSBTs', 'Nothing is sent anywhere']],
  address: ['Check an address, a key or a message', 'Paste an address to see whether it is valid, which network it belongs to and what kind it is. Verify a signed message too.',
    ['Network, type and hash160 at a glance', 'A changed character fails the checksum', 'Public keys and signed messages work too']],
  multisig: ['Coordinate a multisig', 'Create an m-of-n address, share the unsigned transaction, track who has signed and combine the copies.',
    ['A key board shows who has signed', 'Combine copies from each cosigner', 'These pages never sign: use your wallet or the command line']],
  builder: ['Build an unsigned transaction', 'Pick coins, add the payments, see the fee and export the result unsigned, ready to sign somewhere safe.',
    ['A live summary of totals, fee and a fee guard', 'Reads coins from an indexer you type in', 'Exports a DogeJS transaction file']],
  units: ['Convert DOGE and koinu, and work out fees', 'Exact conversions with no rounding, and a fee calculator that uses the numbers Dogecoin Core uses.',
    ['Extra decimals are refused, not rounded', 'A bar shows the fee next to the amount', 'Handy next to the builder']],
};

const frame = (t, hero) => {
  const [w, h] = SIZE[t.slug];
  return `<div class="pr-browser"><div class="pr-bar"><i></i><i></i><i></i><span>dogejs.com/tools/${t.slug}/</span></div><img src="../images/shots/y-tools-${t.slug}.webp" alt="${ALT[t.slug]}" width="${w}" height="${h}"${hero ? '' : ' loading="lazy"'}></div>`;
};
/** The "Doge says" helper (site/product.css, .pr-says): a round guide with a speech bubble. Plain text only; the avatar is decorative. */
const says = (text, { link, variant = '' } = {}) => {
  const size = variant.includes('top') ? 72 : variant.includes('in') ? 44 : 56;
  return `<aside class="pr-says ${variant}" aria-label="Doge says"><img class="pr-says-av" src="../images/doge-helper.webp" alt="" width="${size}" height="${size}" loading="lazy" decoding="async"><div class="pr-says-b"><p>${text}</p>${link ? `<a class="pr-says-go" href="${link[0]}">${link[1]}</a>` : ''}</div></aside>`;
};
const HINTS = {
  address: says('A changed character fails the checksum, so this is a quick way to check an address when a typo worries you.', { variant: 'in' }),
  builder: says('Look at the live summary before you export: it shows the totals, the fee and a fee guard. Very handy.', { variant: 'in r' }),
};
const rows = TOOLS.map((t) => {
  const [head, text, bullets] = ROWS[t.slug];
  return `      <article class="pr-row" id="${t.slug}">
        <div class="pr-row-vis">${frame(t, false)}</div>
        <div class="pr-row-text"><h3>${head}</h3><p>${text}</p><ul class="pr-ticks">${bullets.map((b) => `<li>${b}</li>`).join('')}</ul><p class="pr-cta"><a class="u-btn" href="${t.slug}/">Open ${t.name}</a></p>${HINTS[t.slug] || ''}</div>
      </article>`;
}).join('\n');

export default {
  slug: '',
  title: 'Browser tools for Dogecoin',
  description: 'Free Dogecoin utilities that run entirely in your browser: decode a transaction, inspect an address, coordinate a multisig, build an unsigned transaction.',
  h1: 'Browser utilities',
  lead: 'Decode a transaction, check an address, coordinate a multisig or build an unsigned transaction. Five static pages, no server.',
  script: null,
  hero: (crumbs) => `<section class="pr-hero">
  <div class="u-wrap pr-hero-in">
    <div class="pr-hero-text">
      <p class="u-crumbs">${crumbs}</p>
      <h1>Browser utilities</h1>
      <p class="pr-promise">Decode a transaction, check an address, coordinate a multisig or build an unsigned transaction. Five static pages, no server.</p>
      <div class="pr-cta"><a class="u-btn" href="decode/">Open the decoder</a><a class="u-btn alt" href="#tools">See the five tools</a></div>
      <p class="pr-note">Runs entirely in your browser. Nothing you type is sent anywhere.</p>
    </div>
    <div class="pr-hero-vis">${frame(TOOLS[0], true)}</div>
  </div>
</section>`,
  body: `<div class="u-wrap pr-says-wrap">${says('Like this? Paste a transaction into the decoder and read it.', { variant: 'top', link: ['decode/', 'Open the decoder'] })}</div>

<section class="pr-sec" id="tools" aria-labelledby="h-tools">
  <div class="u-wrap">
    <div class="pr-head"><h2 id="h-tools">Five utilities, each does one thing</h2></div>
    <div class="pr-feats">
${rows}
    </div>
  </div>
</section>

<div class="u-wrap t-after">
  <div class="u-prose">
    <section>
      <h2>One file moves between them</h2>
      <p>The builder, the multisig page and the decoder read and write the same DogeJS transaction file (version 2). The command-line tool and the wallet open it too, and files from earlier versions open here as well.</p>
      <ol class="t-flowline">
        <li><strong>Builder</strong>Build an unsigned file.</li>
        <li><strong>Multisig</strong>Share it, collect signatures.</li>
        <li><strong>Your wallet or the CLI</strong>Sign it. These pages never sign.</li>
        <li><strong>Decoder</strong>Check the result, then broadcast it yourself.</li>
      </ol>
    </section>
    <section>
      <h2>Check it yourself</h2>
      <p>Open your browser&rsquo;s developer tools, go to the Network tab and use a tool: your data causes no requests. Each page carries a strict Content Security Policy that blocks every connection the page does not need. Only the builder may reach out, and only to an endpoint you type. Save the <code>tools</code> folder and the pages work offline.</p>
    </section>
  </div>
</div>`,
};
