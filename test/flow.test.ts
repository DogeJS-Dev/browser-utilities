import { describe, expect, it } from 'vitest';
import { buildUnsigned, emptyForm, emptyUtxoRow } from '../src/lib/builder.js';
import { decodeTx } from '../src/lib/decode.js';
import { builtToFlow, decodedToFlow, flowAnnouncement, outputTagText } from '../src/lib/flow.js';
import { runFeeGuard, feeGuardPanel } from '../src/lib/feeguard.js';
import { feeBar, percentText } from '../src/lib/units.js';
import { makeFixtures } from './fixtures.js';
import { checkTransactionFee, decodeTransaction, parseDoge } from '@dogejs/core';
import { commonDecimals, amountText } from '../src/ui/txview.js';

const f = makeFixtures();

describe('visual model from a decoded transaction', () => {
  const signed = decodeTx(f.p2pkhSignedHex, { network: 'testnet', prevTxHex: f.fundingHex });
  const flow = decodedToFlow(signed);
  it('lists inputs on one side and outputs on the other, with the fee in between', () => {
    expect(flow.inputs).toHaveLength(1);
    expect(flow.outputs.map((o) => o.name)).toEqual(['Output 0', 'Output 1', 'Output 2']);
    expect(flow.feeKoinu).toBe(signed.fee!.feeKoinu);
    expect(flow.inputTotalKoinu).toBe(parseDoge('50'));
    expect(flow.inputTotalKoinu! - flow.outputTotalKoinu).toBe(flow.feeKoinu);
  });
  it('script types become small tags and signature status is verified', () => {
    expect(flow.inputs[0]!.tags.map((t) => t.text)).toEqual(['P2PKH spend', 'P2PKH']);
    expect(flow.inputs[0]!.sig).toEqual({ state: 'signed', text: 'Signature verified' });
    expect(flow.outputs.map((o) => o.tags[0]!.text)).toEqual(['P2PKH', 'OP_RETURN data', 'P2PKH']);
    expect(flow.outputs[1]!.note).toMatch(/Demo payment/);
    expect(outputTagText('scripthash')).toBe('P2SH');
  });
  it('without previous transactions the fee is unknown and says so', () => {
    const d = decodeTx(f.p2pkhSignedHex, { network: 'testnet' });
    const m = decodedToFlow(d);
    expect(m.feeKoinu).toBeNull();
    expect(m.inputs[0]!.amountKoinu).toBeNull();
    expect(m.inputs[0]!.sig!.state).toBe('unknown');
    expect(m.feeNote).toMatch(/previous transactions/);
    expect(d.guard).toBeUndefined();
  });
  it('an unsigned multisig input is shown as not signed; file progress overrides', () => {
    const d = decodeTx(f.msUnsignedHex, { network: 'testnet' });
    expect(decodedToFlow(d).inputs[0]!.sig!.state).toBe('unsigned');
    const partial = decodedToFlow(d, [{ required: 2, have: 1, complete: false }]).inputs[0]!.sig!;
    expect(partial).toEqual({ state: 'partial', text: '1 of 2 signatures' });
    expect(decodedToFlow(d, [{ required: 2, have: 2, complete: true }]).inputs[0]!.sig!.state).toBe('signed');
  });
  it('announcement is one short sentence', () => {
    expect(flowAnnouncement(flow)).toMatch(/^1 input, 3 outputs, fee 0\.00\d+ DOGE\.$/);
  });
});

describe('visual model from a built transaction', () => {
  const r = buildUnsigned({ ...emptyForm(), network: 'testnet', utxos: [{ ...emptyUtxoRow(), vout: '0', prevTxHex: f.fundingHex }], outputs: [{ address: f.addr.B, amountDoge: '10', feeFromAmount: true }], changeAddress: f.addr.A });
  if (!r.ok) throw new Error('x');
  const flow = builtToFlow(r);
  it('names payments and change, marks verified values, and shows what an output paid of the fee', () => {
    expect(flow.outputs.map((o) => o.name)).toEqual(['Payment 1', 'Change']);
    expect(flow.inputs[0]!.tags[0]).toMatchObject({ text: 'Value verified', tone: 'ok' });
    expect(flow.outputs[0]!.feePaidKoinu).toBe(r.fee);
    expect(flow.feeKoinu).toBe(r.fee);
    expect(flow.inputTotalKoinu).toBe(r.built.inputTotal);
  });
});

describe('amount alignment', () => {
  it('uses one number of decimals for every amount so the points line up', () => {
    const d = commonDecimals([parseDoge('50'), parseDoge('0.00226'), null, parseDoge('12.5')]);
    expect(d).toBe(5);
    expect(['50', '0.00226', '12.5'].map((s) => amountText(parseDoge(s), d))).toEqual(['50.00000', '0.00226', '12.50000']);
    expect(commonDecimals([1n * 100_000_000n])).toBe(2);
  });
});

describe('fee guard panel logic', () => {
  const prev = (k: ReturnType<typeof decodeTransaction>) => k.outputs;
  void prev;
  it('maps core failures to rows and a headline', () => {
    const d = decodeTx(f.p2pkhSignedHex, { network: 'testnet', prevTxHex: f.fundingHex });
    expect(d.guard && d.guard.available).toBe(true);
    const tx = decodeTransaction(f.p2pkhSignedHex);
    const funding = decodeTransaction(f.fundingHex);
    const ok = checkTransactionFee(tx, [{ value: funding.outputs[0]!.value, script: funding.outputs[0]!.script }]);
    const panel = feeGuardPanel(ok);
    expect(panel.ok).toBe(true);
    expect(panel.rows.every((x) => x.ok && /Pass|at least|at most/.test(x.detail))).toBe(true);
    // pretend the input is worth much less than the outputs
    const short = feeGuardPanel(checkTransactionFee(tx, [{ value: 1n, script: funding.outputs[0]!.script }]));
    expect(short.ok).toBe(false);
    expect(short.rows.find((x) => x.id === 'funds')!.ok).toBe(false);
    expect(short.headline).toMatch(/FAIL/);
    // pretend it is worth 5000 DOGE more: the fee is absurd
    const huge = feeGuardPanel(checkTransactionFee(tx, [{ value: funding.outputs[0]!.value + parseDoge('5000'), script: funding.outputs[0]!.script }]));
    expect(huge.rows.filter((x) => !x.ok).map((x) => x.id)).toEqual(expect.arrayContaining(['absolute', 'relative']));
  });
  it('an unsigned transaction is checked with an estimated size, and says so', () => {
    const d = decodeTx(f.p2pkhUnsignedHex, { network: 'testnet', prevTxHex: f.fundingHex });
    expect(d.guard && d.guard.available && d.guard.sizeIsEstimate).toBe(true);
  });
  it('reports (does not throw) when it cannot check', () => {
    const r = runFeeGuard(decodeTransaction(f.msUnsignedHex), [{ value: parseDoge('30'), script: f.msScript }]);
    expect(r.available).toBe(false);
    if (!r.available) expect(r.reason).toMatch(/redeemScript|redeem/i);
  });
});

describe('fee bar', () => {
  it('shows the fee next to the amount, never thinner than 1.5 percent, and widths add up to 100', () => {
    const b = feeBar(226_000n, parseDoge('12.5'));
    expect(b.percentOfAmount).toBe('0.018');
    expect(b.feeWidth).toBe(1.5);
    expect(b.amountWidth + b.feeWidth).toBeCloseTo(100, 5);
    expect(b.sentence).toMatch(/0\.018% of the amount/);
  });
  it('a big fee is wide and a fee above the amount is flagged', () => {
    expect(feeBar(parseDoge('5'), parseDoge('5')).feeWidth).toBe(50);
    expect(feeBar(parseDoge('6'), parseDoge('5')).sentence).toMatch(/larger than the amount/);
    expect(feeBar(1n, 0n).sentence).toMatch(/no amount/);
    expect(percentText(1n, 3n)).toBe('33.3333');
    expect(percentText(1n, 0n)).toBe('0');
  });
});

import { hexFieldProblem } from '../src/lib/hex.js';
describe('inline hex validation', () => {
  it('is quiet for empty and valid input and plain for bad input', () => {
    expect(hexFieldProblem('', 'The transaction')).toBeNull();
    expect(hexFieldProblem('0x0100ff', 'The transaction')).toBeNull();
    expect(hexFieldProblem('01zz', 'The transaction')).toMatch(/not hexadecimal/);
    expect(hexFieldProblem('abc', 'The transaction')).toMatch(/odd number/);
    expect(hexFieldProblem('0100\nzz', 'A copy', true)).toMatch(/A copy \(line 2\)/);
  });
});
