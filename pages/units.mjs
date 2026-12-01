import { about } from './about.mjs';
import { actions, field } from './layout.mjs';

export default {
  slug: 'units',
  crumb: 'Units and fees',
  title: 'DOGE and koinu converter, fee calculator',
  description: 'Convert between DOGE and koinu without rounding errors, and work out a Dogecoin fee with the numbers from Dogecoin Core, cited.',
  h1: 'Units and fees',
  lead: 'Convert DOGE and koinu exactly, and calculate a fee with Dogecoin Core’s default numbers.',
  script: 'units',
  body: `<div class="u-wrap t-page">
  <div class="t-work">
    <div class="u-card flat t-in">
      <form id="form-convert" novalidate>
        <h2 class="t-panel-title">Convert</h2>
        <div class="t-convert">
          <div class="t-field"><label for="conv-in" id="conv-in-label">From</label><div class="t-unitbox"><input id="conv-in" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" placeholder="12.5" aria-describedby="conv-in-hint"><span class="u" id="conv-in-unit">DOGE</span></div></div>
          <button type="button" class="t-swap" id="swap" aria-label="Swap direction">&#8646;</button>
          <div class="t-field"><label for="conv-out" id="conv-out-label">To</label><div class="t-unitbox"><input id="conv-out" type="text" readonly autocomplete="off" placeholder="1250000000"><span class="u" id="conv-out-unit">koinu</span></div></div>
        </div>
        <p class="u-help" id="conv-in-hint">DOGE takes up to 8 decimal places. Koinu is a whole number. 1 DOGE = 100,000,000 koinu.</p>
      </form>
      <form id="form-fee" novalidate>
        <div class="t-section-title"><h3>Fee calculator</h3></div>
        <div class="t-grid2">
          ${field('size', 'Transaction size (bytes)', '<input id="size" type="text" inputmode="numeric" autocomplete="off" placeholder="226">')}
          ${field('rate', 'Fee rate (DOGE per kB)', '<input id="rate" type="text" inputmode="decimal" autocomplete="off" placeholder="0.01 (recommended)">')}
          ${field('amount', 'Amount to send (optional)', '<input id="amount" type="text" inputmode="decimal" autocomplete="off" placeholder="12.5">')}
          ${field('dust', 'Outputs under 0.01 DOGE (optional)', '<input id="dust" type="text" inputmode="numeric" autocomplete="off" placeholder="0">')}
        </div>
        <p class="u-help">Typical sizes from DogeJS Core&rsquo;s estimator:</p>
        <div id="presets" class="t-chips"></div>
        ${actions('', { sample: true })}
      </form>
    </div>
    <div class="t-res">
      <div id="out-convert" class="t-res" role="region" aria-label="Converted amount"></div>
      <div id="out-fee" class="t-res" role="region" aria-label="Fee result"></div>
    </div>
  </div>
</div>

<div class="u-wrap t-after">
  <div class="u-prose">
    <section id="policy">
      <h2>Dogecoin Core&rsquo;s numbers</h2>
      <p>Dogecoin Core&rsquo;s defaults, in the version DogeJS Core was written against, with the place in Core&rsquo;s source where each comes from. The table is generated from DogeJS Core&rsquo;s constants. Node operators can change all of these.</p>
      <noscript><p class="u-help">The table is drawn by the page&rsquo;s script, which is switched off here.</p></noscript>
      <div class="u-tablewrap t-stack"><table>
        <caption class="sr-only">Dogecoin Core fee and policy defaults with source references</caption>
        <thead><tr><th scope="col">What</th><th scope="col">Constant</th><th scope="col">Value</th><th scope="col">Source in Dogecoin Core</th></tr></thead>
        <tbody id="policy-body"></tbody>
      </table></div>
      <p class="u-help" id="policy-source"></p>
      <p>The fee for a size is <code>rate &times; bytes / 1000</code>, rounded down, at least 1 koinu. Since Core 1.14.5 there is no rounding up to whole kilobytes. Each output below the soft dust limit makes a default node require 0.01 DOGE more fee.</p>
      <p><strong>Koinu</strong> is the smallest unit, 0.00000001 DOGE. All arithmetic here uses whole numbers, because floating point cannot store amounts like 0.1 exactly.</p>
    </section>
    ${about('units')}
  </div>
</div>`,
};
