import { describe, expect, it } from 'vitest';
import { decodeTx, parsePrevTransactions, analyzeScriptSig } from '../src/lib/decode.js';
import { ToolError } from '../src/lib/hex.js';
import { makeFixtures, nonStandardHex, hex, unhex } from './fixtures.js';
import { DogeError, encodeTransactionHex, compileScript, nullDataScript, parseDoge, decodeTransaction, getTxid } from '@dogejs/core';

const f = makeFixtures();

describe('decodeTx: P2PKH spend', () => {
  const d = decodeTx(f.p2pkhSignedHex, { network: 'testnet', prevTxHex: f.fundingHex });
  it('reports txid, size, version and locktime', () => {
    expect(d.txid).toMatch(/^[0-9a-f]{64}$/);
    expect(d.size).toBe(f.p2pkhSignedHex.length / 2);
    expect(d.version).toBe(1);
    expect(d.locktime).toBe(0);
    expect(d.locktimeNote).toMatch(/No lock time/);
  });
  it('describes the input: template, signature hash type, public key, sequence', () => {
    const i = d.inputs[0]!;
    expect(i.prevTxid).toBe(f.fundingTxid);
    expect(i.vout).toBe(0);
    expect(i.template).toBe('p2pkh');
    expect(i.signatures).toHaveLength(1);
    expect(i.signatures[0]!.hashTypeName).toBe('SIGHASH_ALL');
    expect(i.publicKeys[0]!.hex).toBe(hex(f.pubs.A));
    expect(i.sequenceHex).toBe('0xffffffff');
    expect(i.scriptSigAsm).toMatch(/^<30[0-9a-f]+> <02[0-9a-f]{64}>$/);
  });
  it('describes the outputs with Core names, addresses and OP_RETURN data', () => {
    expect(d.outputs.map((o) => o.type)).toEqual(['pubkeyhash', 'nulldata', 'pubkeyhash']);
    expect(d.outputs[0]!.address).toBe(f.addr.B);
    expect(d.outputs[0]!.valueKoinu).toBe(parseDoge('10'));
    expect(d.outputs[0]!.value).toBe('10.00');
    expect(d.outputs[1]!.data).toEqual({ hex: hex(new TextEncoder().encode('Demo payment')), utf8: 'Demo payment', length: 12 });
    expect(d.outputs[1]!.address).toBeNull();
    expect(d.outputs[2]!.address).toBe(f.addr.A);
  });
  it('shows the other network for the same hash', () => {
    const m = decodeTx(f.p2pkhSignedHex, { network: 'mainnet' });
    expect(m.outputs[0]!.address).toMatch(/^D/);
    expect(m.outputs[0]!.address).not.toBe(f.addr.B);
  });
  it('is standard, with a sane structure', () => {
    expect(d.standard).toEqual({ standard: true });
    expect(d.sanity.ok).toBe(true);
  });
  it('computes the fee and verifies the signature from previous transactions', () => {
    expect(d.fee!.feeKoinu).toBe(f.p2pkhFee);
    expect(d.fee!.inputTotalKoinu).toBe(parseDoge('50'));
    expect(d.signatureCheck).toEqual({ performed: true, allValid: true, checked: 1, unchecked: 0 });
    expect(d.inputs[0]!.check).toEqual({ valid: true, type: expect.any(String) });
    expect(d.inputs[0]!.prevout!.valueKoinu).toBe(parseDoge('50'));
    expect(d.fee!.warnings).toEqual([]);
  });
  it('without previous transactions there is no fee and no check', () => {
    const x = decodeTx(f.p2pkhSignedHex);
    expect(x.fee).toBeUndefined();
    expect(x.signatureCheck).toBeUndefined();
  });
  it('flags a broken signature', () => {
    const tx = decodeTransaction(f.p2pkhSignedHex);
    const ss = new Uint8Array(tx.inputs[0]!.scriptSig);
    ss[10] = (ss[10] as number) ^ 0x01; // damage the signature body
    const bad = encodeTransactionHex({ ...tx, inputs: [{ ...tx.inputs[0]!, scriptSig: ss }] });
    const r = decodeTx(bad, { prevTxHex: f.fundingHex });
    expect(r.signatureCheck!.allValid).toBe(false);
    expect(r.inputs[0]!.check!.valid).toBe(false);
  });
  it('a previous transaction that does not contain the spent output leaves the input unchecked', () => {
    const r = decodeTx(f.p2pkhSignedHex, { prevTxHex: f.p2pkhSignedHex });
    expect(r.fee).toBeUndefined();
    expect(r.signatureCheck).toEqual({ performed: false, allValid: null, checked: 0, unchecked: 1 });
  });
});

describe('decodeTx: other shapes', () => {
  it('multisig partial spend: template p2sh-multisig with redeem script and 1 signature', () => {
    const d = decodeTx(f.msByAHex, { network: 'testnet' });
    const i = d.inputs[0]!;
    expect(i.template).toBe('p2sh-multisig');
    expect(i.redeemScript).toMatchObject({ m: 2, n: 3 });
    expect(i.signatures).toHaveLength(1);
    expect(i.publicKeys).toHaveLength(3);
    expect(d.outputs.some((o) => o.address === f.msAddress)).toBe(true);
    expect(d.outputs.find((o) => o.address === f.msAddress)!.type).toBe('scripthash');
  });
  it('unsigned input has an empty scriptSig', () => {
    const d = decodeTx(f.p2pkhUnsignedHex);
    expect(d.inputs[0]!.template).toBe('unsigned');
    expect(d.inputs[0]!.scriptSigAsm).toBe('(empty)');
  });
  it('non-standard version and script are reported with a reason', () => {
    const d = decodeTx(nonStandardHex(f));
    expect(d.standard.standard).toBe(false);
    expect(d.standard.reason).toBeTruthy();
    expect(d.outputs[0]!.type).toBe('nonstandard');
    expect(d.outputs[0]!.notes.join(' ')).toMatch(/standard/i);
  });
  it('OP_RETURN with binary data shows hex and no UTF-8', () => {
    const d = decodeTx(nonStandardHex(f));
    expect(d.outputs[1]!.data).toEqual({ hex: 'fffe00', utf8: null, length: 3 });
  });
  it('OP_RETURN with value is flagged as burning', () => {
    const tx = decodeTransaction(f.p2pkhUnsignedHex);
    const hexTx = encodeTransactionHex({ ...tx, outputs: [{ value: 5n, script: nullDataScript(new TextEncoder().encode('hi')) }] });
    expect(decodeTx(hexTx).outputs[0]!.notes.join(' ')).toMatch(/burned/);
  });
  it('coinbase input is recognised', () => {
    const cb = encodeTransactionHex({
      version: 1,
      inputs: [{ txid: '0'.repeat(64), vout: 0xffffffff, scriptSig: compileScript([new Uint8Array([1, 2, 3])]), sequence: 0xffffffff }],
      outputs: [{ value: parseDoge('10000'), script: decodeTransaction(f.p2pkhSignedHex).outputs[0]!.script }],
      locktime: 0,
    });
    const d = decodeTx(cb);
    expect(d.inputs[0]!.coinbase).toBe(true);
    expect(d.inputs[0]!.template).toBe('coinbase');
  });
  it('locktime as a date', () => {
    const tx = decodeTransaction(f.p2pkhSignedHex);
    const d = decodeTx(encodeTransactionHex({ ...tx, locktime: 1_700_000_000 }));
    expect(d.locktimeNote).toMatch(/2023-11-14T22:13:20Z/);
    expect(decodeTx(encodeTransactionHex({ ...tx, locktime: 500 })).locktimeNote).toMatch(/block height 500/);
  });
  it('fee below relay minimum and negative fee are warned about', () => {
    const tx = decodeTransaction(f.p2pkhSignedHex);
    const cheap = encodeTransactionHex({ ...tx, outputs: [{ value: parseDoge('49.9999'), script: tx.outputs[0]!.script }] });
    expect(decodeTx(cheap, { prevTxHex: f.fundingHex }).fee!.warnings.join(' ')).toMatch(/below the default relay minimum/);
    const neg = encodeTransactionHex({ ...tx, outputs: [{ value: parseDoge('60'), script: tx.outputs[0]!.script }] });
    const r = decodeTx(neg, { prevTxHex: f.fundingHex });
    expect(r.fee!.feeKoinu < 0n).toBe(true);
    expect(r.fee!.warnings.join(' ')).toMatch(/more than the inputs/);
  });
});

describe('decodeTx: malformed input gives strict, specific errors', () => {
  const msg = (h: string, what?: string) => {
    try {
      decodeTx(h);
    } catch (e) {
      expect(e).toBeInstanceOf(ToolError);
      return (e as Error).message;
    }
    throw new Error(`expected an error${what ? ' for ' + what : ''}`);
  };
  it('empty', () => expect(msg('')).toMatch(/empty/));
  it('non-hex character with position', () => expect(msg('0100zz')).toMatch(/character "z" at position 5/));
  it('odd length', () => expect(msg(f.p2pkhSignedHex + 'a')).toMatch(/odd number of hex digits/));
  it('too short', () => expect(msg('0100')).toMatch(/only 2 bytes/));
  it('trailing bytes', () => expect(msg(f.p2pkhSignedHex + '00')).toMatch(/Extra bytes follow/));
  it('truncated', () => expect(msg(f.p2pkhSignedHex.slice(0, 120))).toMatch(/ends before|not a valid transaction|Not a valid/i));
  it('SegWit encoding', () => {
    // version | marker 00 | flag 01 | 1 input | 1 output | witness | locktime
    const segwit = '02000000' + '0001' + '01' + '11'.repeat(32) + '00000000' + '00' + 'ffffffff' + '01' + '0100000000000000' + '00' + '00' + '00000000';
    expect(msg(segwit)).toMatch(/SegWit-encoded.*no SegWit/s);
  });
  it('accepts whitespace and a 0x prefix', () => {
    const spaced = '0x' + f.p2pkhSignedHex.replace(/(.{40})/g, '$1\n ');
    expect(decodeTx(spaced).txid).toBe(decodeTx(f.p2pkhSignedHex).txid);
  });
  it('does not throw anything but ToolError for random garbage', () => {
    for (let n = 0; n < 40; n++) {
      const bytes = unhex(f.p2pkhSignedHex).slice(0, 10 + ((n * 7) % 150));
      try {
        decodeTx(hex(bytes));
      } catch (e) {
        expect(e).toBeInstanceOf(ToolError);
      }
    }
  });
  it('errors in previous transactions name the line', () => {
    expect(() => parsePrevTransactions(`${f.fundingHex}\nzzzz`)).toThrow(/Previous transaction 2/);
  });
  it('core errors are DogeErrors we translate', () => {
    expect(() => decodeTransaction('0100')).toThrow(DogeError);
  });
});

describe('analyzeScriptSig', () => {
  it('p2sh with a non-multisig redeem script', () => {
    const redeem = compileScript([81]); // OP_1
    const a = analyzeScriptSig(compileScript([redeem]), false);
    expect(['p2sh-other', 'nonstandard']).toContain(a.template);
  });
  it('non-push scriptSig is nonstandard', () => {
    expect(analyzeScriptSig(Uint8Array.of(0x76), false).template).toBe('nonstandard');
  });
});

describe('txid stability', () => {
  it('txid equals core getTxid of the same bytes', () => {
    expect(decodeTx(f.p2pkhSignedHex).txid).toBe(getTxid(unhex(f.p2pkhSignedHex)));
  });
});
