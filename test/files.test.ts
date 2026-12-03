/** Shared file formats: every older format is read, version 2 is always written, and files move between the pages. */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { encodeTransactionHex, parseTxFile, serializeTxFile } from '@dogejs/core';
import { CHECKSUM_FAILED, openDescriptor, openTxFile, sniffFile, txFileName, txFileText } from '../src/lib/files.js';
import { buildUnsigned, emptyForm, emptyUtxoRow } from '../src/lib/builder.js';
import { combineIntoFile, inspectTxFile, inspectMultisigTx } from '../src/lib/multisig.js';
import { decodeTx } from '../src/lib/decode.js';
import { ToolError } from '../src/lib/hex.js';
import { makeFixtures, hex } from './fixtures.js';

const f = makeFixtures();
const dir = new URL('./legacy/', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, dir), 'utf8');
const txFixtures = readdirSync(dir).filter((n) => /^(cli-v1-.*|web-v1-unsigned)\.json$/.test(n));

describe('sniffFile', () => {
  it('tells transaction files and descriptors apart, in every known format', () => {
    expect(sniffFile(read('cli-v1-p2pkh-signed.json'))).toMatchObject({ kind: 'tx', format: 'dogejs-tx', version: 1 });
    expect(sniffFile(read('web-v1-unsigned.json'))).toMatchObject({ kind: 'tx', format: 'dogejs-unsigned-tx' });
    expect(sniffFile(read('descriptor-cli-v1.json')).kind).toBe('multisig');
    expect(sniffFile(read('descriptor-web-v1.json')).kind).toBe('multisig');
    expect(sniffFile('01000000')).toEqual({ kind: 'unknown' });
    expect(sniffFile('{"format": 5}').kind).toBe('unknown');
    expect(sniffFile('[1]').kind).toBe('unknown');
    expect(sniffFile('{bad')).toEqual({ kind: 'unknown' });
  });
});

describe('older transaction files open and are written back as version 2', () => {
  it('found the fixtures', () => {
    expect(txFixtures.length).toBeGreaterThanOrEqual(7);
  });
  for (const name of txFixtures) {
    it(`${name}: reads, keeps the transaction, saves as v2 that reads back identically`, () => {
      const text = read(name);
      const opened = openTxFile(text);
      expect(opened.legacy).toBe(true);
      const v2 = txFileText(opened.file);
      expect(JSON.parse(v2)).toMatchObject({ format: 'dogejs-tx', version: 2 });
      const again = openTxFile(v2);
      expect(again.legacy).toBe(false);
      expect(again.checksum.status).toBe('verified');
      expect(encodeTransactionHex(again.file.tx)).toBe(encodeTransactionHex(opened.file.tx));
      expect(again.file.state).toBe(opened.file.state);
      expect(txFileText(again.file)).toBe(v2);
      expect(txFileName(again.file)).toMatch(/^dogejs-tx-testnet-[0-9a-f]{8}-(unsigned|partial|signed)\.json$/);
    });
  }
  it('the checksum line says what each format can promise', () => {
    expect(openTxFile(read('cli-v1-p2pkh-signed.json')).checksum.status).toBe('verified');
    expect(openTxFile(read('web-v1-unsigned.json'), { network: 'testnet' }).checksum.status).toBe('none');
  });
  it('a changed v1 file fails with the checksum message, and a wrong network is refused', () => {
    const o = JSON.parse(read('cli-v1-p2pkh-signed.json'));
    o.summary.feeKoinu = '1';
    expect(() => openTxFile(JSON.stringify(o))).toThrow(ToolError);
    expect(() => openTxFile(JSON.stringify(o))).toThrow(/FILE_(CHECKSUM|MISMATCH)/);
    expect(() => openTxFile(read('cli-v1-p2pkh-signed.json'), { network: 'mainnet' })).toThrow(/different network|WRONG_NETWORK/);
    expect(CHECKSUM_FAILED.status).toBe('failed');
  });
  it('garbage gives a plain message, never a crash', () => {
    for (const bad of ['', '{', '[]', '{"format":"dogejs-tx"}', '{"format":"dogejs-tx","version":9}', 'x'.repeat(100)]) {
      expect(() => openTxFile(bad)).toThrow(ToolError);
    }
  });
});

describe('older descriptors', () => {
  it('open with a visible checksum status', () => {
    expect(openDescriptor(read('descriptor-cli-v1.json')).legacy).toBe(true);
    expect(openDescriptor(read('descriptor-web-v1.json')).checksum.status).toBe('none');
  });
});

describe('a file moves between the pages', () => {
  const build = () => {
    const r = buildUnsigned({ ...emptyForm(), network: 'testnet', utxos: [{ ...emptyUtxoRow(), vout: '1', prevTxHex: f.fundingHex, redeemScript: hex(f.redeem) }], outputs: [{ address: f.addr.D, amountDoge: '12' }], changeAddress: f.msAddress });
    if (!r.ok) throw new Error(r.errors.map((e) => e.message).join());
    return r;
  };
  it('builder -> multisig: the saved file opens and shows three waiting keys', () => {
    const r = build();
    const opened = openTxFile(r.json, { requirePrevTx: true });
    const rep = inspectTxFile(opened.file);
    expect(rep.inputs[0]).toMatchObject({ kind: 'multisig', m: 2, n: 3, have: 0, complete: false });
    expect(rep.inputs[0]!.keys.map((k) => k.publicKeyHex)).toEqual([f.pubs.A, f.pubs.B, f.pubs.C].map(hex));
    expect(rep.allComplete).toBe(false);
  });
  it('multisig inspect and combine: files signed by A and by C give a fully signed v2 file the decoder reads', async () => {
    const { signInputs } = await import('@dogejs/core');
    const r = build();
    const base = openTxFile(r.json).file;
    const byA = parseTxFile(serializeTxFile((await import('@dogejs/core')).addTxFileSignatures(base, signInputs(base.tx, base.inputs, [f.keys.A]))));
    const byC = (await import('@dogejs/core')).addTxFileSignatures(base, signInputs(base.tx, base.inputs, [f.keys.C]));
    expect(inspectTxFile(byA).inputs[0]!.keys.map((k) => k.signed)).toEqual([true, false, false]);
    const both = combineIntoFile([
      { kind: 'file', name: 'a.json', file: byA },
      { kind: 'file', name: 'c.json', file: byC },
    ]);
    expect(both.file.state).toBe('signed');
    expect(both.report.allComplete).toBe(true);
    expect(both.report.inputs[0]!.keys.map((k) => k.signed)).toEqual([true, false, true]);
    const text = txFileText(both.file);
    expect(openTxFile(text).file.state).toBe('signed');
    // order does not matter, and a pasted hex copy can stand in for a file
    const swapped = combineIntoFile([
      { kind: 'file', name: 'c.json', file: byC },
      { kind: 'hex', name: 'Pasted copy 1', hex: encodeTransactionHex(byA.tx) },
    ]);
    expect(txFileText(swapped.file)).toBe(text);
    // the decoder reads it with the file's coins: signed, fee guard passes, signatures verify
    const d = decodeTx(encodeTransactionHex(both.file.tx), {
      network: 'testnet',
      prevouts: both.file.inputs.map((i) => ({ value: i.value, script: i.script, ...(i.redeemScript ? { redeemScript: i.redeemScript } : {}) })),
    });
    expect(d.signatureCheck).toMatchObject({ allValid: true, checked: 1 });
    expect(d.guard && d.guard.available && d.guard.ok).toBe(true);
    expect(d.fee?.feeKoinu).toBe(both.file.fee);
  });
  it('combining refuses a different transaction and a lone file', () => {
    const r = build();
    const a = openTxFile(r.json).file;
    const other = buildUnsigned({ ...emptyForm(), network: 'testnet', utxos: [{ ...emptyUtxoRow(), vout: '1', prevTxHex: f.fundingHex, redeemScript: hex(f.redeem) }], outputs: [{ address: f.addr.D, amountDoge: '13' }], changeAddress: f.msAddress });
    if (!other.ok) throw new Error('x');
    const b = openTxFile(other.json).file;
    expect(() => combineIntoFile([{ kind: 'file', name: 'a', file: a }, { kind: 'file', name: 'b', file: b }])).toThrow(/same unsigned transaction|different transaction/);
    expect(() => combineIntoFile([{ kind: 'file', name: 'a', file: a }])).toThrow(/at least two/);
    expect(() => combineIntoFile([{ kind: 'hex', name: 'x', hex: f.msByAHex }, { kind: 'hex', name: 'y', hex: f.msByCHex }])).toThrow(/at least one transaction file/);
  });
  it('who has signed (file path) agrees with the hex path', () => {
    const r = build();
    const file = openTxFile(r.json).file;
    const viaFile = inspectTxFile(file).inputs[0]!;
    const viaHex = inspectMultisigTx(encodeTransactionHex(file.tx), hex(f.redeem)).inputs[0]!;
    expect(viaFile.keys.map((k) => k.signed)).toEqual(viaHex.keys.map((k) => k.signed));
  });
  it('the decoder shows a legacy CLI file with the fee guard result and per-input signature status', () => {
    for (const name of txFixtures) {
      const o = openTxFile(read(name), { network: 'testnet' }).file;
      const d = decodeTx(encodeTransactionHex(o.tx), {
        network: 'testnet',
        prevouts: o.inputs.map((i) => ({ value: i.value, script: i.script, ...(i.redeemScript ? { redeemScript: i.redeemScript } : {}), ...(i.compressed === false ? { compressed: false } : {}) })),
      });
      expect(d.guard, name).toBeDefined();
      expect(d.guard!.available, name).toBe(true);
      expect(d.fee!.feeKoinu, name).toBe(o.fee);
    }
  });
});
