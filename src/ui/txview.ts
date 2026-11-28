/** The visual transaction view: inputs on the left, outputs on the right, a slim connector with the fee between. */
import { formatDoge } from '@dogejs/core';
import type { FlowCoin, FlowModel, FlowSig } from '../lib/flow.js';
import { addrChip, h, statusMark, tag, type MarkKind } from './dom.js';
import { formatAmount, unitName } from './settings.js';

const SIG_MARK: Record<FlowSig['state'], MarkKind> = { signed: 'ok', partial: 'wait', unsigned: 'wait', invalid: 'bad', unknown: 'na' };

/** Decimals needed to show every amount at the same width, at least 2, so the decimal points line up. */
export function commonDecimals(values: readonly (bigint | null)[]): number {
  let d = 2;
  for (const v of values) {
    if (v === null) continue;
    const t = formatDoge(v < 0n ? -v : v, { minDecimals: 0 });
    const dot = t.indexOf('.');
    if (dot >= 0) d = Math.max(d, t.length - dot - 1);
  }
  return d;
}

export function amountText(v: bigint, decimals: number): string {
  return formatAmount(v, decimals);
}

function amountEl(v: bigint | null, decimals: number, className = 'amt'): HTMLElement {
  return h('span', { class: className, text: v === null ? 'unknown' : amountText(v, decimals) });
}

function coinItem(c: FlowCoin, decimals: number): HTMLElement {
  const li = h('li', { class: 't-flow-row utxo' });
  const who = h('span', { class: 't-flow-who' }, h('span', { class: 't-flow-name coin-name', text: c.name }));
  li.append(h('div', { class: 't-flow-line' }, who, h('span', { class: 't-amt coin-amt' }, amountEl(c.amountKoinu, decimals), c.amountKoinu === null ? null : h('small', { text: unitName() }))));
  if (c.address) li.append(addrChip(c.address, `address of ${c.name}`));
  else if (c.reference) li.append(addrChip(c.reference, `coin spent by ${c.name}`, { head: 8, tail: 6 }));
  const meta = h('div', { class: 't-flow-meta' }, ...c.tags.map((t) => tag(t.text, t.tone ?? 'plain', t.title)));
  if (c.sig) meta.append(statusMark(SIG_MARK[c.sig.state], c.sig.text));
  if (meta.childNodes.length) li.append(meta);
  if (c.note) li.append(h('div', { class: 't-flow-note coin-note', text: c.note }));
  if (c.feePaidKoinu !== undefined && c.feePaidKoinu > 0n) {
    li.append(h('div', { class: 't-flow-note coin-note feepaid' }, `Pays ${amountText(c.feePaidKoinu, 0)} ${unitName()} of the fee out of this amount.`));
  }
  return li;
}

function column(kind: 'in' | 'out', title: string, coins: FlowCoin[], total: bigint | null, decimals: number): HTMLElement {
  return h(
    'section',
    { class: `t-flow-col flow-col flow-${kind}`, attrs: { 'aria-label': title } },
    h('h4', { class: 't-flow-head flow-head' }, h('span', { text: title }), h('span', { class: 'count', text: String(coins.length) })),
    h('ul', { class: 't-flow-list coins' }, ...coins.map((c) => coinItem(c, decimals))),
    h('div', { class: 't-flow-total' }, h('span', { text: kind === 'in' ? 'Total in' : 'Total out' }), h('span', { class: 't-amt' }, amountEl(total, decimals), total === null ? null : h('small', { text: unitName() }))),
  );
}

/** Renders the flow. All text goes through textContent. */
export function renderFlow(m: FlowModel): HTMLElement {
  const decimals = commonDecimals([...m.inputs.map((i) => i.amountKoinu), ...m.outputs.map((o) => o.amountKoinu), m.feeKoinu, m.inputTotalKoinu, m.outputTotalKoinu]);
  const unknownFee = m.feeKoinu === null;
  const negative = m.feeKoinu !== null && m.feeKoinu < 0n;
  const fee = h(
    'div',
    { class: `t-fee feenode${unknownFee ? ' unknown' : ''}${negative ? ' negative' : ''}` },
    h('span', { class: 'fee-label', text: 'Fee' }),
    unknownFee ? h('strong', { class: 'fee-amt', text: 'not known' }) : h('strong', { class: 'fee-amt' }, h('span', { class: 'amt', text: amountText(m.feeKoinu as bigint, decimals) })),
  );
  return h(
    'div',
    { class: 't-flow flow', attrs: { role: 'group', 'aria-label': 'Transaction flow: coins in on the left, the fee in the middle, coins out on the right' } },
    column('in', 'Inputs', m.inputs, m.inputTotalKoinu, decimals),
    h('div', { class: 't-flow-mid flow-mid' }, fee, unknownFee && m.feeNote ? h('span', { class: 't-fee-note', text: 'add previous transactions' }) : null),
    column('out', 'Outputs', m.outputs, m.outputTotalKoinu, decimals),
  );
}
