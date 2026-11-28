import type { FeeGuardPanel, FeeGuardUnavailable } from '../lib/feeguard.js';
import { card, h, kv, rawDetails, statusMark } from './dom.js';

/** The fee guard as a calm pass/fail card: one status pill, four rows, the numbers. */
export function renderFeeGuard(p: FeeGuardPanel | FeeGuardUnavailable): HTMLElement {
  if (!p.available) {
    return card('Fee guard', { id: 'fee-guard', status: statusMark('na', 'Not checked') }, h('p', { class: 'u-help', text: p.reason }));
  }
  const rows = h(
    'ul',
    { class: 't-checks guardlist' },
    ...p.rows.map((r) =>
      h('li', { class: r.ok ? 'pass' : 'fail' }, h('span', { class: 'what' }, r.title, h('span', { class: 'why', text: r.detail })), statusMark(r.ok ? 'ok' : 'bad', r.ok ? 'Pass' : 'Fail')),
    ),
  );
  const r = p.result;
  const failed = r.failures.length;
  return card(
    'Fee guard',
    { id: 'fee-guard', status: statusMark(p.ok ? 'ok' : 'bad', p.ok ? 'Pass' : 'Fail') },
    p.ok ? null : h('p', { class: 'u-help bad', attrs: { role: 'alert' }, text: `${failed === 1 ? 'One check' : `${failed} checks`} did not pass. Check the amounts and the input values before signing.` }),
    rows,
    kv(p.figures.map((f) => [f.label, f.value] as [string, string]), true),
    p.sizeIsEstimate ? h('p', { class: 'u-help', text: 'Some inputs are not fully signed yet, so the size is estimated with a 72-byte signature per input, as the builder does.' }) : null,
    rawDetails(
      'Raw numbers',
      kv([
        ['Inputs total', `${r.inputTotal} koinu`],
        ['Outputs total', `${r.outputTotal} koinu`],
        ['Fee', `${r.fee} koinu`],
        ['Expected fee', `${r.expectedFee} koinu`],
        ['Relay minimum', `${r.minRelayFee} koinu`],
        ['Absolute ceiling', `${r.maxFee} koinu`],
        ['Relative limit', r.relativeLimit === null ? 'off' : `${r.relativeLimit} koinu`],
        ['Failures', r.failures.length === 0 ? 'none' : r.failures.map((f) => `${f.guard}: ${f.code}`).join(', ')],
      ]),
    ),
  );
}
