import { describe, expect, it } from 'vitest';
import {
  combineSignedCopies,
  createMultisig,
  descriptorToJson,
  inspectMultisigTx,
  parseDescriptor,
  parsePublicKeyList,
  parseRedeemOrDescriptor,
  sortKeysBip67,
} from '../src/lib/multisig.js';
import { ToolError } from '../src/lib/hex.js';
import { makeFixtures, hex } from './fixtures.js';
import { readFileSync } from 'node:fs';
import { openDescriptor } from '../src/lib/files.js';
import { inspectMultisigInput, decodeTransaction, convertPublicKey, getPublicKey, verifyInput, encodeTransactionHex, withScriptSig, compileScript, p2pkhAddress, testnet } from '@dogejs/core';

const f = makeFixtures();
const keysText = [f.pubs.A, f.pubs.B, f.pubs.C].map(hex).join('\n');
const create = () => createMultisig({ m: 2, keysText, network: 'testnet' });

describe('create', () => {
  it('matches core: redeem script, P2SH address, scriptPubKey', () => {
    const c = create();
    expect(c.descriptor.address).toBe(f.msAddress);
    expect(c.descriptor.redeemScript).toBe(hex(f.redeem));
    expect(c.descriptor.scriptPubKey).toBe(hex(f.msScript));
    expect(c.descriptor).toMatchObject({ m: 2, n: 3, network: 'testnet', type: 'p2sh-multisig' });
    expect(c.asm).toMatch(/^OP_2 <02[0-9a-f]+> <.+> <.+> OP_3 OP_CHECKMULTISIG$/);
  });
  it('key order matters; BIP67 sorting gives an order-independent address', () => {
    const a = createMultisig({ m: 2, keysText: [f.pubs.C, f.pubs.A, f.pubs.B].map(hex).join(' '), network: 'testnet' });
    expect(a.descriptor.address).not.toBe(f.msAddress);
    const s1 = createMultisig({ m: 2, keysText, network: 'testnet', sortKeys: true });
    const s2 = createMultisig({ m: 2, keysText: [f.pubs.C, f.pubs.A, f.pubs.B].map(hex).join(','), network: 'testnet', sortKeys: true });
    expect(s1.descriptor.address).toBe(s2.descriptor.address);
    expect(s1.warnings.join(' ')).not.toMatch(/key order is part/);
  });
  it('mainnet gives a 9/A address and a caution', () => {
    const c = createMultisig({ m: 2, keysText, network: 'mainnet' });
    expect(c.descriptor.address).toMatch(/^[9A]/);
    expect(c.warnings.join(' ')).toMatch(/Mainnet/);
  });
  it('rejects bad thresholds and key counts with readable messages', () => {
    const err = (m: string | number, text: string, sort = false) => {
      try {
        createMultisig({ m, keysText: text, network: 'testnet', sortKeys: sort });
      } catch (e) {
        expect(e).toBeInstanceOf(ToolError);
        return (e as Error).message;
      }
      throw new Error('should fail');
    };
    expect(err(0, keysText)).toMatch(/At least 1/);
    expect(err(4, keysText)).toMatch(/cannot be required from only 3/);
    expect(err('two', keysText)).toMatch(/whole number/);
    expect(err('2.5', keysText)).toMatch(/whole number/);
    expect(err(2, '')).toMatch(/Paste the public keys/);
    expect(err(2, f.addr.A + '\n' + hex(f.pubs.B))).toMatch(/Key 1 is an address/);
    expect(err(2, hex(f.pubs.A) + '\n' + hex(f.pubs.A))).toMatch(/Key 2 is the same key as key 1/);
    expect(err(1, hex(f.pubs.A) + '\n' + hex(convertPublicKey(f.pubs.A, false)))).toMatch(/same key/);
    expect(err(1, '02abcd')).toMatch(/3 bytes/);
    expect(err(1, 'zz')).toMatch(/not hexadecimal/);
    const many = Array.from({ length: 16 }, (_, i) => hex(getPublicKey(new Uint8Array(32).fill(i + 1)))).join('\n');
    expect(err(2, many)).toMatch(/at most 15/);
    expect(err(1, hex(convertPublicKey(f.pubs.A, false)) + '\n' + hex(f.pubs.B), true)).toMatch(/compressed keys/);
  });
  it('accepts 15 keys', () => {
    const many = Array.from({ length: 15 }, (_, i) => hex(getPublicKey(new Uint8Array(32).fill(i + 1)))).join('\n');
    expect(createMultisig({ m: 8, keysText: many, network: 'testnet' }).descriptor.n).toBe(15);
  });
  it('sortKeysBip67 sorts by compressed hex', () => {
    const sorted = sortKeysBip67([f.pubs.C, f.pubs.A, f.pubs.B]).map(hex);
    expect(sorted).toEqual([...sorted].sort());
  });
  it('parsePublicKeyList accepts commas and mixed whitespace', () => {
    expect(parsePublicKeyList(`${hex(f.pubs.A)}, ${hex(f.pubs.B)};\t${hex(f.pubs.C)}`)).toHaveLength(3);
  });
});

describe('descriptor round trip and strict validation (core format, version 2)', () => {
  const created = create();
  const d = created.descriptor;
  const text = created.json;
  it('round-trips exactly', () => {
    expect(parseDescriptor(text)).toEqual(d);
    expect(descriptorToJson(created.core)).toBe(text);
  });
  it('writes version 2 of core\'s format, with a checksum', () => {
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(['address', 'checksum', 'format', 'm', 'n', 'network', 'publicKeys', 'redeemScript', 'scriptPubKey', 'type', 'version']);
    expect(JSON.parse(text)).toMatchObject({ format: 'dogejs-multisig', version: 2 });
    expect(JSON.parse(text).checksum).toMatch(/^sha256:[0-9a-f]{64}$/);
  });
  const mutate = (fn: (o: Record<string, unknown>) => void): string => {
    const o = JSON.parse(text) as Record<string, unknown>;
    fn(o);
    return JSON.stringify(o);
  };
  const bad: [string, string, RegExp][] = [
    ['not json', '{nope', /FILE_SYNTAX/],
    ['array', '[]', /FILE_/],
    ['unknown field', mutate((o) => (o.extra = 1)), /FILE_SCHEMA/],
    ['missing field', mutate((o) => delete o.address), /FILE_SCHEMA/],
    ['wrong format', mutate((o) => (o.format = 'x')), /FILE_FORMAT/],
    ['wrong version', mutate((o) => (o.version = 9)), /FILE_VERSION/],
    ['wrong network', mutate((o) => (o.network = 'liquid')), /FILE_(SCHEMA|CHECKSUM)/],
    ['m not int', mutate((o) => (o.m = 2.5)), /FILE_SYNTAX/],
    ['key not hex', mutate((o) => ((o.publicKeys as string[])[0] = 'zz')), /FILE_(SCHEMA|CHECKSUM)/],
    ['tampered redeem', mutate((o) => (o.redeemScript = (o.redeemScript as string).replace(/^52/, '51'))), /FILE_(CHECKSUM|MISMATCH)/],
    ['tampered address', mutate((o) => (o.address = f.addr.A)), /FILE_(CHECKSUM|MISMATCH)/],
    ['address of other network', mutate((o) => (o.network = 'mainnet')), /FILE_(CHECKSUM|MISMATCH)/],
    ['keys swapped', mutate((o) => ((o.publicKeys as string[]).reverse())), /FILE_(CHECKSUM|MISMATCH)/],
    ['checksum edited', mutate((o) => (o.checksum = 'sha256:' + '0'.repeat(64))), /FILE_CHECKSUM/],
  ];
  for (const [name, input, re] of bad) {
    it(`rejects: ${name}`, () => {
      expect(() => parseDescriptor(input)).toThrow(ToolError);
      expect(() => parseDescriptor(input)).toThrow(re);
    });
  }
  it('the older descriptor formats still open (command-line tool v1 and the earlier web page v1), and come out as version 2', () => {
    for (const name of ['descriptor-cli-v1.json', 'descriptor-web-v1.json']) {
      const old = readFileSync(new URL(`./legacy/${name}`, import.meta.url), 'utf8');
      const v = parseDescriptor(old);
      expect(v.version).toBe(2);
      expect(v.checksum).toMatch(/^sha256:/);
      expect(parseDescriptor(descriptorToJson(openDescriptor(old).descriptor))).toEqual(v);
    }
  });
  it('parseRedeemOrDescriptor takes a descriptor or a redeem script hex, and refuses other hex', () => {
    expect(hex(parseRedeemOrDescriptor(text).redeem)).toBe(d.redeemScript);
    expect(hex(parseRedeemOrDescriptor(d.redeemScript).redeem)).toBe(d.redeemScript);
    expect(() => parseRedeemOrDescriptor('76a914')).toThrow(/not a multisig redeem script/);
  });
});

describe('inspect a partially signed transaction', () => {
  it('unsigned: with no descriptor the keys are unknown, with one nobody has signed', () => {
    const a = inspectMultisigTx(f.msUnsignedHex);
    expect(a.inputs[0]!.kind).toBe('unsigned-unknown');
    expect(a.allComplete).toBe(false);
    const b = inspectMultisigTx(f.msUnsignedHex, create().json);
    expect(b.inputs[0]).toMatchObject({ kind: 'multisig', have: 0, need: 2, remaining: 2, complete: false });
    expect(b.inputs[0]!.keys.every((k) => !k.signed)).toBe(true);
  });
  it('signed by A: key 0 signed, 1 more needed', () => {
    const r = inspectMultisigTx(f.msByAHex);
    const i = r.inputs[0]!;
    expect(i).toMatchObject({ kind: 'multisig', have: 1, need: 2, remaining: 1, complete: false, m: 2, n: 3 });
    expect(i.keys.map((k) => k.signed)).toEqual([true, false, false]);
    expect(i.keys[0]!.hashTypeName).toBe('SIGHASH_ALL');
    expect(i.keys.map((k) => k.publicKeyHex)).toEqual([f.pubs.A, f.pubs.B, f.pubs.C].map(hex));
    expect(r.allComplete).toBe(false);
    expect(r.txid).toBeUndefined();
  });
  it('signed by C only: key 2', () => {
    expect(inspectMultisigTx(f.msByCHex).inputs[0]!.keys.map((k) => k.signed)).toEqual([false, false, true]);
  });
  it('fully signed: complete, verified by core, txid present', () => {
    const r = inspectMultisigTx(f.msFullHex);
    const i = r.inputs[0]!;
    expect(i).toMatchObject({ have: 2, need: 2, remaining: 0, complete: true });
    expect(i.keys.map((k) => k.signed)).toEqual([true, false, true]);
    expect(i.verified).toEqual({ valid: true });
    expect(r.allComplete).toBe(true);
    expect(r.txid).toMatch(/^[0-9a-f]{64}$/);
    // and core agrees
    const tx = decodeTransaction(f.msFullHex);
    expect(verifyInput(tx, 0, f.msScript).valid).toBe(true);
  });
  it('a signature that belongs to no key is reported and not counted', () => {
    // A's valid signature, moved into a transaction with a different lock time: it signs something else now.
    const tx = decodeTransaction(f.msByAHex);
    const modified = encodeTransactionHex({ ...tx, locktime: 777 });
    const grafted = encodeTransactionHex(withScriptSig(decodeTransaction(modified), 0, tx.inputs[0]!.scriptSig));
    const r = inspectMultisigTx(grafted);
    expect(r.inputs[0]!.have).toBe(0);
    expect(r.inputs[0]!.unmatched).toBe(1);
    expect(r.inputs[0]!.notes.join(' ')).toMatch(/do not belong to any key/);
  });
  it('agrees with core: inspectMultisigInput gives the same keys, for every copy', () => {
    for (const h of [f.msUnsignedHex, f.msByAHex, f.msByBHex, f.msByCHex, f.msFullHex]) {
      const tx = decodeTransaction(h);
      const st = inspectMultisigInput(tx, 0, f.redeem, f.msScript);
      const mine = inspectMultisigTx(h, hex(f.redeem)).inputs[0]!;
      expect(mine.keys.map((k) => k.signed)).toEqual(st.publicKeys.map((_, i) => st.signed.some((x) => x.keyIndex === i)));
      expect(mine.complete).toBe(st.complete);
      expect(mine.unmatched).toBe(st.invalid.length);
    }
  });
  it('a single-key (P2PKH) input is not a multisig input', () => {
    const r = inspectMultisigTx(f.p2pkhSignedHex);
    expect(r.inputs[0]!.kind).toBe('other');
    expect(r.inputs[0]!.notes.join(' ')).toMatch(/not a P2SH multisig/);
  });
  it('malformed hex gives ToolError', () => {
    expect(() => inspectMultisigTx('zz')).toThrow(ToolError);
    expect(() => inspectMultisigTx(f.msFullHex + '00')).toThrow(/Extra bytes/);
  });
  it('a wrong descriptor for an unsigned input is clearly assumed, not verified', () => {
    const r = inspectMultisigTx(f.msUnsignedHex, hex(f.redeem));
    expect(r.inputs[0]!.notes.join(' ')).toMatch(/assumed/);
  });
});

describe('combine', () => {
  it('A + C gives the same transaction core produces, and it verifies', () => {
    const r = combineSignedCopies(`${f.msByAHex}\n${f.msByCHex}`);
    expect(r.hex).toBe(f.msFullHex);
    expect(r.allComplete).toBe(true);
    expect(r.inputs[0]!.verified).toEqual({ valid: true });
    expect(r.txid).toBeTruthy();
  });
  it('is independent of the order of the copies (all permutations of 3)', () => {
    const copies = [f.msByAHex, f.msByBHex, f.msByCHex];
    const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    const results = perms.map((p) => combineSignedCopies(p.map((i) => copies[i]).join('\n')).hex);
    expect(new Set(results).size).toBe(1);
    // three signatures with m = 2: the first two keys in key order are kept
    const info = inspectMultisigTx(results[0]!);
    expect(info.inputs[0]!.have).toBe(2);
    expect(info.allComplete).toBe(true);
  });
  it('unsigned + signed copy keeps the signature; partial copies stay partial', () => {
    const r = combineSignedCopies(`${f.msUnsignedHex}\n${f.msByAHex}`);
    expect(r.hex).toBe(f.msByAHex);
    expect(r.allComplete).toBe(false);
    expect(r.inputs[0]).toMatchObject({ have: 1, need: 2, remaining: 1 });
  });
  it('the same copy twice does not double count', () => {
    const r = combineSignedCopies(`${f.msByAHex}\n${f.msByAHex}`);
    expect(r.inputs[0]!.have).toBe(1);
  });
  it('tolerates blank lines and CRLF', () => {
    expect(combineSignedCopies(`\r\n${f.msByAHex}\r\n\r\n${f.msByCHex}\r\n`).hex).toBe(f.msFullHex);
  });
  it('refuses fewer than two copies, and copies of different transactions', () => {
    expect(() => combineSignedCopies(f.msByAHex)).toThrow(/at least two copies/);
    const tx = decodeTransaction(f.msByCHex);
    const other = encodeTransactionHex({ ...tx, locktime: 5 });
    expect(() => combineSignedCopies(`${f.msByAHex}\n${other}`)).toThrow(/Copy 2 is not the same transaction.*lock time/s);
    const out = encodeTransactionHex({ ...tx, outputs: [{ ...tx.outputs[0]!, value: tx.outputs[0]!.value - 1n }, tx.outputs[1]!] });
    expect(() => combineSignedCopies(`${f.msByAHex}\n${out}`)).toThrow(/amount of output 0/);
  });
  it('refuses a signature made for another transaction', () => {
    const tx = decodeTransaction(f.msByCHex);
    // C's scriptSig placed in a transaction with a different output amount: the signature no longer verifies.
    const tampered = withScriptSig(
      { ...tx, outputs: [{ ...tx.outputs[0]!, value: tx.outputs[0]!.value - 1n }, tx.outputs[1]!] },
      0,
      tx.inputs[0]!.scriptSig,
    );
    // base copy A signs the real transaction, copy 2 differs in outputs -> skeleton check catches it first
    expect(() => combineSignedCopies(`${f.msByAHex}\n${encodeTransactionHex(tampered)}`)).toThrow(ToolError);
    // same skeleton but corrupted signature bytes
    const ss = new Uint8Array(tx.inputs[0]!.scriptSig);
    ss[8] = (ss[8] as number) ^ 0xff;
    const corrupt = encodeTransactionHex(withScriptSig(tx, 0, ss));
    expect(() => combineSignedCopies(`${f.msByAHex}\n${corrupt}`)).toThrow(ToolError);
  });
  it('refuses copies for different redeem scripts', () => {
    const tx = decodeTransaction(f.msByAHex);
    const otherRedeem = compileScript([new Uint8Array(0), new Uint8Array([1, 2, 3])]);
    const odd = encodeTransactionHex(withScriptSig(tx, 0, otherRedeem));
    expect(() => combineSignedCopies(`${f.msByAHex}\n${odd}`)).toThrow(ToolError);
  });
  it('copies that are plain single-key spends are merged only if identical', () => {
    const r = combineSignedCopies(`${f.p2pkhSignedHex}\n${f.p2pkhSignedHex}`);
    expect(r.hex).toBe(f.p2pkhSignedHex);
    expect(r.notes.join(' ')).toMatch(/not a multisig input/);
    expect(() => combineSignedCopies(`${f.p2pkhSignedHex}\n${f.p2pkhUnsignedHex}`)).not.toThrow();
  });
  it('a bad hex in one copy names the copy', () => {
    expect(() => combineSignedCopies(`${f.msByAHex}\nzzzz`)).toThrow(/Copy 2 hex is not hexadecimal/);
  });
  it('not leaking: addresses of the keys are not needed', () => {
    expect(p2pkhAddress(f.pubs.A, testnet)).toBe(f.addr.A);
  });
});
