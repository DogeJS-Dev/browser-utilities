import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { openTxFile, txFileText } from '../src/lib/files.js';
import { runFeeGuard } from '../src/lib/feeguard.js';
import {
  buildUnsigned,
  emptyForm,
  emptyOutputRow,
  emptyUtxoRow,
  resolveUtxoRow,
  type BuilderForm,
  type BuildFailure,
  type BuildSuccess,
} from '../src/lib/builder.js';
import { makeFixtures, hex } from './fixtures.js';
import { parseTxFile, serializeTxFile, checkTransactionFee } from '@dogejs/core';
import {
  decodeTransaction,
  getNetwork,
  parseDoge,
  signInputs,
  encodeTransactionHex,
  verifyTransaction,
  addressToScript,
  p2pkhAddress,
  mainnet,
} from '@dogejs/core';

const f = makeFixtures();
const net = getNetwork('testnet');

function form(over: Partial<BuilderForm> = {}): BuilderForm {
  return {
    ...emptyForm(),
    network: 'testnet',
    utxos: [{ ...emptyUtxoRow(), vout: '0', prevTxHex: f.fundingHex }],
    outputs: [{ address: f.addr.B, amountDoge: '10' }],
    changeAddress: f.addr.A,
    ...over,
  };
}
const ok = (r: BuildSuccess | BuildFailure): BuildSuccess => {
  if (!r.ok) throw new Error(r.errors.map((e) => e.message).join(' | '));
  return r;
};
const fail = (r: BuildSuccess | BuildFailure): BuildFailure => {
  if (r.ok) throw new Error('expected failure');
  return r;
};

describe('resolveUtxoRow', () => {
  it('derives txid, value and script from the previous transaction and verifies', () => {
    const r = resolveUtxoRow({ ...emptyUtxoRow(), vout: '0', prevTxHex: f.fundingHex }, net);
    expect(r.verified).toBe(true);
    expect(r.utxo.txid).toBe(f.fundingTxid);
    expect(r.utxo.value).toBe(parseDoge('50'));
    expect(hex(r.utxo.script)).toBe(hex(addressToScript(f.addr.A, net)));
  });
  it('manual entry is unverified; an address works as scriptPubKey', () => {
    const r = resolveUtxoRow({ ...emptyUtxoRow(), txid: f.fundingTxid, vout: '0', valueDoge: '50', scriptPubKey: f.addr.A }, net);
    expect(r.verified).toBe(false);
  });
  it('wrong value against the previous transaction is UTXO_MISMATCH', () => {
    expect(() => resolveUtxoRow({ ...emptyUtxoRow(), vout: '0', prevTxHex: f.fundingHex, valueDoge: '51' }, net)).toThrow(/UTXO_MISMATCH|not the stated/);
  });
  it('wrong txid, vout out of range, missing fields, bad vout', () => {
    expect(() => resolveUtxoRow({ ...emptyUtxoRow(), vout: '0', prevTxHex: f.fundingHex, txid: 'aa'.repeat(32) }, net)).toThrow(/not the txid you typed/);
    expect(() => resolveUtxoRow({ ...emptyUtxoRow(), vout: '9', prevTxHex: f.fundingHex }, net)).toThrow(/output 9 does not exist/);
    expect(() => resolveUtxoRow({ ...emptyUtxoRow(), vout: '', prevTxHex: f.fundingHex }, net)).toThrow(/whole number/);
    expect(() => resolveUtxoRow({ ...emptyUtxoRow(), vout: '0' }, net)).toThrow(/Give the txid/);
    expect(() => resolveUtxoRow({ ...emptyUtxoRow(), vout: '0', txid: f.fundingTxid }, net)).toThrow(/Give the value/);
    expect(() => resolveUtxoRow({ ...emptyUtxoRow(), vout: '0', txid: f.fundingTxid, valueDoge: '1' }, net)).toThrow(/scriptPubKey/);
  });
  it('P2SH coins need a redeem script; P2PKH coins refuse one', () => {
    expect(() => resolveUtxoRow({ ...emptyUtxoRow(), vout: '1', prevTxHex: f.fundingHex }, net)).toThrow(/redeem script/);
    const r = resolveUtxoRow({ ...emptyUtxoRow(), vout: '1', prevTxHex: f.fundingHex, redeemScript: hex(f.redeem) }, net);
    expect(r.utxo.redeemScript).toBeDefined();
    expect(() => resolveUtxoRow({ ...emptyUtxoRow(), vout: '0', prevTxHex: f.fundingHex, redeemScript: hex(f.redeem) }, net)).toThrow(/not on a P2SH/);
  });
});

describe('buildUnsigned: success', () => {
  const r = ok(buildUnsigned(form({ opReturn: 'Demo payment' })));
  it('builds an unsigned tx whose inputs have empty scriptSigs', () => {
    const tx = decodeTransaction(r.hex);
    expect(tx.inputs.every((i) => i.scriptSig.length === 0)).toBe(true);
    expect(r.hex).toBe(encodeTransactionHex(r.built.tx));
  });
  it('reports size, fee and fee rate from core', () => {
    expect(r.fee).toBe(r.built.fee);
    expect(r.estimatedSize).toBe(r.built.estimatedSize);
    expect(r.effectiveRate).toBe((r.fee * 1000n) / BigInt(r.estimatedSize));
    expect(r.outputs.map((o) => o.kind)).toEqual(['payment', 'data', 'change']);
    expect(r.inputs[0]!.verified).toBe(true);
    expect(r.inputs[0]!.address).toBe(f.addr.A);
  });
  it('the exported file is core\'s version 2 transaction file and round-trips byte for byte', () => {
    const parsed = parseTxFile(r.json, { requirePrevTx: true });
    expect(encodeTransactionHex(parsed.unsignedTx)).toBe(r.hex);
    expect(parsed.state).toBe('unsigned');
    expect(parsed.source).toMatchObject({ format: 'dogejs-tx', version: 2, checksummed: true });
    expect(parsed.inputs[0]!.value).toBe(parseDoge('50'));
    expect(parsed.inputs[0]!.prevTxHex).toBe(f.fundingHex);
    expect(parsed.network.name).toBe('testnet');
    expect(parsed.changeIndex).toBe(r.built.changeIndex);
    expect(serializeTxFile(parsed)).toBe(r.json);
    expect(JSON.parse(r.json)).toMatchObject({ format: 'dogejs-tx', version: 2, state: 'unsigned' });
    expect(JSON.stringify(JSON.parse(r.json))).not.toMatch(/priv|wif|seed/i);
  });
  it('the file carries the creation time and the fee rate when asked, and stays deterministic without a time', () => {
    const t = ok(buildUnsigned(form(), { now: new Date('2026-11-26T12:00:00.000Z') }));
    expect(parseTxFile(t.json).created).toBe('2026-11-26T12:00:00.000Z');
    expect(parseTxFile(t.json).feeRate).toBe(1_000_000n);
  });
  it('is signable elsewhere: signing the exported tx with the real key verifies', () => {
    const tx = decodeTransaction(r.hex);
    const signed = signInputs(tx, r.built.prevouts, [f.keys.A]);
    expect(verifyTransaction(signed, r.built.prevouts).valid).toBe(true);
  });
  it('is deterministic', () => {
    expect(ok(buildUnsigned(form({ opReturn: 'Demo payment' }))).hex).toBe(r.hex);
  });
  it('a custom fee rate changes the fee', () => {
    const a = ok(buildUnsigned(form({ feeRateDoge: '0.02' })));
    const b = ok(buildUnsigned(form({ feeRateDoge: '0.01' })));
    expect(a.fee).toBeGreaterThan(b.fee);
  });
  it('multisig coin with redeem script is sized as a multisig input', () => {
    const m = ok(
      buildUnsigned(
        form({ utxos: [{ ...emptyUtxoRow(), vout: '1', prevTxHex: f.fundingHex, redeemScript: hex(f.redeem) }], outputs: [{ address: f.addr.D, amountDoge: '12' }], changeAddress: f.msAddress }),
      ),
    );
    expect(m.estimatedSize).toBeGreaterThan(ok(buildUnsigned(form())).estimatedSize - 50);
    expect(hex(parseTxFile(m.json).inputs[0]!.redeemScript!)).toBe(hex(f.redeem));
    expect(parseTxFile(m.json).inputs[0]!.kind).toBe('p2sh-multisig');
  });
  it('warns about unverified inputs and mainnet', () => {
    const w = ok(
      buildUnsigned(
        form({
          network: 'mainnet',
          utxos: [{ ...emptyUtxoRow(), txid: f.fundingTxid, vout: '0', valueDoge: '50', scriptPubKey: p2pkhAddress(f.pubs.A, mainnet) }],
          outputs: [{ address: p2pkhAddress(f.pubs.B, mainnet), amountDoge: '10' }],
          changeAddress: p2pkhAddress(f.pubs.A, mainnet),
        }),
      ),
    );
    expect(w.unverifiedCount).toBe(1);
    expect(w.warnings.join(' ')).toMatch(/no previous transaction/);
    expect(w.warnings.join(' ')).toMatch(/Mainnet transaction/);
  });
  it('change below the discard threshold goes to the fee and says so', () => {
    const w = ok(buildUnsigned(form({ outputs: [{ address: f.addr.B, amountDoge: '49.99' }] })));
    expect(w.discardedChange).toBeGreaterThan(0n);
    expect(w.warnings.join(' ')).toMatch(/discard threshold/);
  });
  it('blank rows are ignored', () => {
    const x = ok(buildUnsigned(form({ utxos: [...form().utxos, emptyUtxoRow()], outputs: [...form().outputs, emptyOutputRow()] })));
    expect(x.inputs).toHaveLength(1);
  });
});

describe('buildUnsigned: core guards surface as friendly messages with codes', () => {
  const one = (r: BuildSuccess | BuildFailure) => fail(r).errors;
  it('INSUFFICIENT_FUNDS', () => {
    const e = one(buildUnsigned(form({ outputs: [{ address: f.addr.B, amountDoge: '500' }] })));
    expect(e[0]).toMatchObject({ kind: 'build', code: 'INSUFFICIENT_FUNDS' });
    expect(e[0]!.message).toMatch(/Not enough funds.*Add another coin/);
  });
  it('DUST_OUTPUT on the offending row', () => {
    const e = one(buildUnsigned(form({ outputs: [{ address: f.addr.B, amountDoge: '0.001' }] })));
    expect(e[0]).toMatchObject({ kind: 'output', index: 0, code: 'DUST_OUTPUT' });
    expect(e[0]!.message).toMatch(/too small \(dust\).*at least 0\.01 DOGE/);
  });
  it('WRONG_NETWORK for a mainnet address on testnet', () => {
    const e = one(buildUnsigned(form({ outputs: [{ address: p2pkhAddress(f.pubs.B, mainnet), amountDoge: '5' }] })));
    expect(e[0]).toMatchObject({ kind: 'output', code: 'WRONG_NETWORK' });
    expect(e[0]!.message).toMatch(/different network/);
  });
  it('FEE_TOO_HIGH from the rate guard', () => {
    const e = one(buildUnsigned(form({ feeRateDoge: '20' })));
    expect(e[0]).toMatchObject({ kind: 'fee', code: 'FEE_TOO_HIGH' });
    expect(e[0]!.message).toMatch(/suspiciously high/);
  });
  it('FEE_TOO_LOW', () => {
    const e = one(buildUnsigned(form({ feeRateDoge: '0.0001' })));
    expect(e[0]).toMatchObject({ code: 'FEE_TOO_LOW' });
    expect(e[0]!.message).toMatch(/at least 0\.001 DOGE per kB/);
  });
  it('DUPLICATE_INPUT', () => {
    const u = form().utxos[0]!;
    const e = one(buildUnsigned(form({ utxos: [u, { ...u }] })));
    expect(e.some((x) => x.code === 'DUPLICATE_INPUT' && x.kind === 'utxo' && x.index === 1)).toBe(true);
  });
  it('UTXO_MISMATCH on the row', () => {
    const e = one(buildUnsigned(form({ utxos: [{ ...emptyUtxoRow(), vout: '0', prevTxHex: f.fundingHex, valueDoge: '49' }] })));
    expect(e[0]).toMatchObject({ kind: 'utxo', index: 0, code: 'UTXO_MISMATCH' });
  });
  it('UTXO_UNVERIFIED when previous transactions are required', () => {
    const e = one(
      buildUnsigned(
        form({ requirePrevTx: true, utxos: [{ ...emptyUtxoRow(), txid: f.fundingTxid, vout: '0', valueDoge: '50', scriptPubKey: f.addr.A }] }),
      ),
    );
    expect(e[0]).toMatchObject({ code: 'UTXO_UNVERIFIED' });
    expect(e[0]!.message).toMatch(/no previous transaction/);
  });
  it('INVALID_AMOUNT for text amounts, and missing pieces are plain messages', () => {
    expect(one(buildUnsigned(form({ outputs: [{ address: f.addr.B, amountDoge: '1e3' }] })))[0]).toMatchObject({ code: 'INVALID_AMOUNT' });
    expect(one(buildUnsigned(form({ outputs: [{ address: f.addr.B, amountDoge: '1.123456789' }] })))[0]!.message).toMatch(/8 decimal/);
    expect(one(buildUnsigned(form({ changeAddress: '' })))[0]).toMatchObject({ kind: 'change' });
    expect(one(buildUnsigned(form({ changeAddress: 'DNotAnAddress' })))[0]!.kind).toBe('change');
    expect(one(buildUnsigned(form({ utxos: [emptyUtxoRow()] })))[0]!.message).toMatch(/at least one coin/);
    expect(one(buildUnsigned(form({ outputs: [emptyOutputRow()] })))[0]!.message).toMatch(/at least one payment/);
    expect(one(buildUnsigned(form({ feeRateDoge: 'abc' })))[0]).toMatchObject({ kind: 'fee' });
  });
  it('NON_STANDARD: a second OP_RETURN is not possible, 81 bytes of data are refused', () => {
    const e = one(buildUnsigned(form({ opReturn: 'x'.repeat(81) })));
    expect(e[0]!.kind).toBe('opreturn');
  });
  it('INVALID_SCRIPT for an unsupported coin script', () => {
    const e = one(buildUnsigned(form({ utxos: [{ ...emptyUtxoRow(), txid: f.fundingTxid, vout: '0', valueDoge: '50', scriptPubKey: '5187' }] })));
    expect(e[0]).toMatchObject({ code: 'INVALID_SCRIPT' });
  });
  it('collects several errors at once', () => {
    const e = one(buildUnsigned(form({ outputs: [{ address: 'x', amountDoge: '1' }, { address: f.addr.B, amountDoge: '0.0001' }], changeAddress: '' })));
    expect(e.length).toBeGreaterThanOrEqual(3);
  });
  it('every message is a non-empty string and never throws for junk', () => {
    const junk = ['', ' ', '0x', 'null', '😀', '-1', '9'.repeat(40)];
    for (const j of junk) {
      const r = buildUnsigned(form({ outputs: [{ address: j, amountDoge: j }], utxos: [{ ...emptyUtxoRow(), txid: j, vout: j, valueDoge: j, scriptPubKey: j, prevTxHex: j, redeemScript: j, uncompressed: false }], changeAddress: j, feeRateDoge: j, opReturn: j }));
      if (!r.ok) expect(r.errors.every((e) => e.message.length > 0)).toBe(true);
    }
  });
});

describe('the old browser-tools export is still read by core (and written back as version 2)', () => {
  it('web v1 file (dogejs-unsigned-tx) opens with the page network and saves as version 2', () => {
    const old = readFileSync(new URL('./legacy/web-v1-unsigned.json', import.meta.url), 'utf8');
    const o = openTxFile(old, { network: 'testnet' });
    expect(o.legacy).toBe(true);
    expect(o.checksum.status).toBe('none');
    const again = parseTxFile(txFileText(o.file));
    expect(again.source.version).toBe(2);
    expect(again.state).toBe('unsigned');
    expect(() => openTxFile(old, { network: 'mainnet' })).toThrow(/WRONG_NETWORK|different network/);
  });
});

describe('sweep ("send everything")', () => {
  const sweep = (over: Partial<BuilderForm> = {}) => ok(buildUnsigned(form({ mode: 'sweep', outputs: [{ address: f.addr.B, amountDoge: '' }], changeAddress: '', ...over })));
  it('spends every coin to one output; the fee comes out of it; there is no change', () => {
    const r = sweep();
    expect(r.built.mode).toBe('sweep');
    expect(r.outputs).toHaveLength(1);
    expect(r.outputs[0]!.valueKoinu + r.fee).toBe(r.built.inputTotal);
    expect(r.outputs[0]!.feePaidKoinu).toBe(r.fee);
    expect(r.built.changeIndex).toBe(-1);
    expect(r.feePayer.kind).toBe('sweep');
    expect(r.feePayer.text).toMatch(/comes out of it/);
  });
  it('the summary says how much arrives and the guard passes with the builder\'s numbers', () => {
    const r = sweep();
    expect(r.feePayer.text).toContain(`${r.outputs[0]!.value} DOGE arrives`);
    expect(r.guard.available && r.guard.ok).toBe(true);
    if (r.guard.available) expect(r.guard.result.expectedFee).toBe(r.built.expectedFee);
  });
  it('takes every listed coin, including two', () => {
    const r = sweep({ utxos: [{ ...emptyUtxoRow(), vout: '0', prevTxHex: f.fundingHex }, { ...emptyUtxoRow(), vout: '1', prevTxHex: f.fundingHex, redeemScript: hex(f.redeem) }] });
    expect(r.built.prevouts).toHaveLength(2);
    expect(r.built.inputTotal).toBe(parseDoge('80'));
  });
  it('can carry a note, and refuses a missing or wrong-network address', () => {
    expect(sweep({ opReturn: 'hi' }).outputs.map((o) => o.kind)).toEqual(['payment', 'data']);
    expect(fail(buildUnsigned(form({ mode: 'sweep', outputs: [emptyOutputRow()] }))).errors[0]!.message).toMatch(/address/i);
    expect(fail(buildUnsigned(form({ mode: 'sweep', outputs: [{ address: p2pkhAddress(f.pubs.B, mainnet), amountDoge: '' }] }))).errors[0]).toMatchObject({ kind: 'output' });
  });
  it('the saved file reads back and carries the same fee', () => {
    const r = sweep();
    expect(parseTxFile(r.json).fee).toBe(r.fee);
  });
});

describe('"take the fee from the amount"', () => {
  const sub = (over: Partial<BuilderForm> = {}) => ok(buildUnsigned(form({ outputs: [{ address: f.addr.B, amountDoge: '10', feeFromAmount: true }], ...over })));
  it('the person paid receives the amount minus the fee; the summary says so', () => {
    const r = sub();
    expect(r.built.mode).toBe('subtract-fee');
    expect(r.outputs[0]!.valueKoinu).toBe(parseDoge('10') - r.fee);
    expect(r.outputs[0]!.askedKoinu).toBe(parseDoge('10'));
    expect(r.outputs[0]!.feePaidKoinu).toBe(r.fee);
    expect(r.feePayer.kind).toBe('recipients');
    expect(r.feePayer.text).toMatch(/The people paid pay the fee/);
    expect(r.feePayer.text).toMatch(/instead of 10\.00 DOGE/);
    expect(r.guard.available && r.guard.ok).toBe(true);
  });
  it('is the default "you pay" mode when no row asks for it', () => {
    const r = ok(buildUnsigned(form()));
    expect(r.feePayer.kind).toBe('you');
    expect(r.feePayer.text).toMatch(/^You pay the fee/);
    expect(r.outputs[0]!.valueKoinu).toBe(parseDoge('10'));
  });
  it('two paying outputs share the fee, the first pays the odd koinu', () => {
    const r = sub({ outputs: [{ address: f.addr.B, amountDoge: '10', feeFromAmount: true }, { address: f.addr.D, amountDoge: '5', feeFromAmount: true }] });
    const paid = r.outputs.filter((o) => o.askedKoinu !== undefined).map((o) => o.feePaidKoinu);
    expect(paid[0]! + paid[1]!).toBe(r.fee);
    expect(paid[0]! - paid[1]!).toBeLessThanOrEqual(1n);
    expect(r.feePayer.text).toMatch(/payment 1.*payment 2/);
  });
  it('only the marked output pays', () => {
    const r = sub({ outputs: [{ address: f.addr.B, amountDoge: '10', feeFromAmount: true }, { address: f.addr.D, amountDoge: '5' }] });
    expect(r.outputs[1]!.valueKoinu).toBe(parseDoge('5'));
    expect(r.outputs[1]!.feePaidKoinu).toBe(0n);
  });
  it('a fee larger than the amount is refused with core\'s message', () => {
    const e = fail(buildUnsigned(form({ outputs: [{ address: f.addr.B, amountDoge: '0.01', feeFromAmount: true }] })));
    expect(e.errors.some((x) => x.code === 'DUST_OUTPUT' || x.code === 'INSUFFICIENT_FUNDS')).toBe(true);
  });
});

describe('fee guard panel', () => {
  it('passes for what the builder made, with four rows and the same expected fee', () => {
    const r = ok(buildUnsigned(form()));
    if (!r.guard.available) throw new Error('guard missing');
    expect(r.guard.ok).toBe(true);
    expect(r.guard.rows.map((x) => x.id)).toEqual(['funds', 'absolute', 'relative', 'relay']);
    expect(r.guard.rows.every((x) => x.ok)).toBe(true);
    expect(r.guard.result.expectedFee).toBe(r.built.expectedFee);
    expect(r.guard.headline).toMatch(/pass/);
  });
  it('fails clearly when the fee is far too high, and when inputs cannot cover the outputs', () => {
    const r = ok(buildUnsigned(form()));
    const tx = { ...r.built.tx, outputs: [{ ...r.built.tx.outputs[0]!, value: 1n }, ...r.built.tx.outputs.slice(1, 2)] };
    const prev = r.built.prevouts.map((p) => ({ value: p.value, script: p.script }));
    const high = runFeeGuard(tx, prev);
    if (!high.available) throw new Error(high.reason);
    expect(high.ok).toBe(false);
    expect(high.rows.find((x) => x.id === 'relative')!.ok).toBe(false);
    expect(high.headline).toMatch(/FAIL/);
    const over = runFeeGuard({ ...r.built.tx, outputs: [{ ...r.built.tx.outputs[0]!, value: parseDoge('60') }] }, prev);
    if (!over.available) throw new Error(over.reason);
    expect(over.rows.find((x) => x.id === 'funds')!.ok).toBe(false);
  });
  it('too low a fee fails the relay row; a bad prevout is reported, never thrown', () => {
    const r = ok(buildUnsigned(form()));
    const prev = r.built.prevouts.map((p) => ({ value: p.value, script: p.script }));
    const total = r.built.inputTotal;
    const tx = { ...r.built.tx, outputs: [{ ...r.built.tx.outputs[0]!, value: parseDoge('10') }, { ...r.built.tx.outputs[1]!, value: total - parseDoge('10') - 1000n }] };
    const low = runFeeGuard(tx, prev);
    if (!low.available) throw new Error(low.reason);
    expect(low.rows.find((x) => x.id === 'relay')!.ok).toBe(false);
    const bad = runFeeGuard(tx, [{ value: 1n, script: new Uint8Array([0x51]) }]);
    expect(bad.available).toBe(false);
    expect(checkTransactionFee(r.built.tx, prev).ok).toBe(true);
  });
});
