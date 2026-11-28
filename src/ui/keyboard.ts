/** The "2 of 3" key board: a progress meter and one row per key with a status pill. */
import { addrChip, h, statusMark, tag } from './dom.js';

export interface BoardKey {
  index: number;
  publicKeyHex: string;
  /** `idle`: no transaction to look at yet. */
  state: 'signed' | 'waiting' | 'idle';
  hashTypeName?: string | undefined;
}

export interface BoardModel {
  m: number;
  n: number;
  keys: BoardKey[];
  /** Valid signatures found (not used when every key is idle). */
  have: number;
}

export function boardHeadline(b: BoardModel): string {
  if (b.keys.every((k) => k.state === 'idle')) return `Any ${b.m} of these ${b.n} keys can sign.`;
  if (b.have >= b.m) return `${b.have} of ${b.m} signatures collected: enough.`;
  return `${b.have} of ${b.m} signatures collected: ${b.m - b.have} more needed.`;
}

export function renderKeyBoard(b: BoardModel): HTMLElement {
  const idle = b.keys.every((k) => k.state === 'idle');
  const enough = !idle && b.have >= b.m;
  const meter = h('div', { class: 't-meter', attrs: { 'aria-hidden': 'true' } }, ...b.keys.map((k) => h('span', { class: k.state === 'signed' ? 'on' : '' })));
  const head = h('div', {}, h('div', { class: 't-kb-head' }, h('span', { class: 't-kb-ratio kb-ratio', text: `${b.m} of ${b.n}` }), h('span', { class: 't-kb-text kb-text', text: boardHeadline(b) })), idle ? null : meter);
  const list = h(
    'ul',
    { class: 't-keys kb-keys' },
    ...b.keys.map((k) =>
      h(
        'li',
        { class: `t-key kb-key ${k.state}` },
        h('strong', { text: `Key ${k.index + 1}` }),
        addrChip(k.publicKeyHex, `public key ${k.index + 1}`, { head: 10, tail: 8 }),
        h(
          'span',
          { class: 't-flow-meta' },
          k.state === 'signed' && k.hashTypeName && k.hashTypeName !== 'SIGHASH_ALL' ? tag(k.hashTypeName, 'warn', 'This signature does not cover the whole transaction') : null,
          k.state === 'signed' ? statusMark('ok', 'Signed') : k.state === 'waiting' ? statusMark('wait', 'Waiting for signature') : statusMark('na', 'No transaction yet'),
        ),
      ),
    ),
  );
  return h('div', { class: `keyboard${enough ? ' enough' : ''}`, attrs: { role: 'group', 'aria-label': `${b.m} of ${b.n} multisig: ${boardHeadline(b)}` } }, head, list);
}
