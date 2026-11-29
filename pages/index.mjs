import { TOOLS } from './layout.mjs';

const ALT = {
  decode: 'The transaction decoder showing a decoded testnet payment: a summary, then one input flowing to three outputs with the fee between them.',
  address: 'The address inspector showing a valid testnet address with its network, type and hash160.',
  multisig: 'The multisig coordinator showing a 2-of-3 key board with two keys signed.',
  builder: 'The transaction builder with one coin and one payment, and a live summary of totals, fee and fee guard.',
  units: 'The units and fees tool converting 12.5 DOGE to koinu, with a fee calculator and a bar.',
};
const SIZE = { decode: [2200, 888], address: [2200, 948], multisig: [2200, 888], builder: [2200, 840], units: [2200, 888] };

const cards = TOOLS.map((t) => {
  const [w, h] = SIZE[t.slug];
  return `<a class="u-card u-product" href="${t.slug}/#sample">
        <div class="shot"><div class="u-browser"><img src="../images/shots/y-tools-${t.slug}.webp" alt="${ALT[t.slug]}" width="${w}" height="${h}" loading="lazy"></div></div>
        <div class="body"><h2>${t.name}</h2><p>${t.short}</p><span class="u-btn sm" aria-hidden="true">Open</span><span class="sr-only">Open ${t.name} with an example</span></div>
      </a>`;
}).join('\n      ');

export default {
  slug: '',
  title: 'Browser tools for Dogecoin',
  description: 'Free Dogecoin utilities that run entirely in your browser: decode a transaction, inspect an address, coordinate a multisig, build an unsigned transaction.',
  h1: 'Browser utilities',
  lead: 'Decode a transaction, check an address, coordinate a multisig or build an unsigned transaction. Five static pages, no server.',
  script: null,
  body: `<div class="u-wrap t-page">
  <div class="t-grid">
      ${cards}
  </div>
</div>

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
