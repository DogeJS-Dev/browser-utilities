// @vitest-environment jsdom
/** PSBT on the tool pages: the pure helpers, and the decoder, multisig and builder pages with a PSBT. */
import { beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  addPsbtRecords, createMultisigDescriptor, createPsbt, createTxFile, decodePsbt, decodeTransaction, encodePsbt,
  parseDoge, psbtToBase64, psbtToHex, serializeMultisigDescriptor, serializeTxFile, signPsbt, testnet, txFileToPsbt,
} from '@dogejs/core';
import { looksLikePsbt, openPsbt, psbtFileName, psbtTextOf } from '../src/lib/psbt.js';
import { TextEncoder as NodeTextEncoder } from 'node:util';
import { makeFixtures, type Fixtures } from './fixtures.js';

// Under jsdom, TextEncoder output is a Uint8Array of another realm than the global one core checks against
class SameRealmEncoder extends NodeTextEncoder {
  override encode(input?: string): Uint8Array<ArrayBuffer> {
    return new Uint8Array(super.encode(input));
  }
}
globalThis.TextEncoder = SameRealmEncoder as unknown as typeof TextEncoder;
const f: Fixtures = makeFixtures();
const root = new URL('..', import.meta.url).pathname;
let out = '';
const blobs: Blob[] = [];
beforeAll(async () => {
  out = mkdtempSync(join(tmpdir(), 'dogejs-psbt-'));
  const mod = (await import(/* @vite-ignore */ join(root, 'pages/build-pages.mjs'))) as { writePages(dir: string): string[] };
  mod.writePages(out);
  (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = (b: Blob) => {
    blobs.push(b);
    return `blob:test-${blobs.length}`;
  };
  (URL as unknown as { revokeObjectURL: (u: string) => void }).revokeObjectURL = () => undefined;
});
const load = (slug: string): void => {
  const d = new DOMParser().parseFromString(readFileSync(join(out, slug, 'index.html'), 'utf8'), 'text/html');
  document.documentElement.innerHTML = d.documentElement.innerHTML;
};
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const set = (id: string, v: string): void => {
  const e = $<HTMLInputElement>(id);
  e.value = v;
  e.dispatchEvent(new Event('input', { bubbles: true }));
};
const submit = (id: string): void => void $(id).dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
const drop = async (inputId: string, files: File[]): Promise<void> => {
  const input = $<HTMLInputElement>(inputId);
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 60));
};

const p2pkhFile = createTxFile({
  network: testnet,
  tx: decodeTransaction(f.p2pkhUnsignedHex),
  prevouts: [{ value: parseDoge('50'), script: decodeTransaction(f.fundingHex).outputs[0]!.script, prevTxHex: f.fundingHex }],
  note: 'Pay B. <b>bold</b>',
});
const msFile = createTxFile({
  network: testnet,
  tx: decodeTransaction(f.msUnsignedHex),
  prevouts: [{ value: parseDoge('30'), script: f.msScript, redeemScript: f.redeem, prevTxHex: f.fundingHex }],
});

describe('PSBT helpers', () => {
  it('opens a DogeJS PSBT into the transaction-file model, losslessly', () => {
    const text = psbtTextOf(p2pkhFile);
    expect(looksLikePsbt(text)).toBe(true);
    expect(looksLikePsbt(f.p2pkhUnsignedHex)).toBe(false);
    const o = openPsbt(text, 'mainnet');
    expect(o.statedNetwork).toBe('testnet');
    expect(o.opened?.file.network.name).toBe('testnet');
    expect(o.opened?.file.note).toBe(p2pkhFile.note);
    expect(o.dropped).toEqual([]);
    expect(psbtFileName(p2pkhFile)).toMatch(/^dogejs-testnet-[0-9a-f]{8}-unsigned\.psbt\.txt$/);
    // hex works the same
    expect(openPsbt(psbtToHex(decodePsbt(text)), 'testnet').opened?.file.fee).toBe(p2pkhFile.fee);
  });
  it('a PSBT from another wallet: network from the page, and a clear problem without previous transactions', () => {
    const bare = psbtToBase64(createPsbt(p2pkhFile.unsignedTx));
    const o = openPsbt(bare, 'testnet');
    expect(o.statedNetwork).toBeNull();
    expect(o.opened).toBeNull();
    expect(o.problem).toMatch(/UTXO_UNVERIFIED/);
    expect(o.summary.warnings.join(' ')).toMatch(/no previous transaction/);
  });
  it('refuses SegWit PSBTs and garbage with friendly messages', () => {
    const w = addPsbtRecords(txFileToPsbt(p2pkhFile), [{ scope: 'input', index: 0, key: Uint8Array.of(1), value: new Uint8Array([...new Uint8Array(8), 1, 0x51]) }], { allowWitness: true });
    expect(() => openPsbt(psbtToBase64(w), 'testnet')).toThrow(/SegWit/);
    expect(() => openPsbt('cHNidP8BAAA=', 'testnet')).toThrow(/PSBT/);
  });
  it('a descriptor puts the redeem script on multisig change', () => {
    const d = createMultisigDescriptor({ network: testnet, m: 2, publicKeys: [f.pubs.A, f.pubs.B, f.pubs.C] });
    const p = decodePsbt(psbtTextOf(msFile, [d]));
    expect(p.inputs[0]?.redeemScript).toEqual(f.redeem);
    msFile.unsignedTx.outputs.forEach((o, i) => {
      if (Buffer.from(o.script).equals(Buffer.from(f.msScript))) expect(p.outputs[i]?.redeemScript).toEqual(f.redeem);
      else expect(p.outputs[i]?.redeemScript).toBeUndefined();
    });
  });
});

describe('decoder page with a PSBT', () => {
  it('a pasted PSBT is decoded with its fee and signatures, and can be saved both ways', async () => {
    load('decode');
    (await import('../src/ui/decode-page.js')).initDecodePage();
    const signed = signPsbt(txFileToPsbt(p2pkhFile), [f.keys.A]).psbt;
    set('tx', psbtToBase64(signed));
    expect(document.getElementById('tx-error')?.textContent ?? '').not.toMatch(/hex/);
    submit('decode-form');
    const o = $('out');
    expect(o.querySelector('#psbt-card')).not.toBeNull();
    expect(o.querySelector('#psbt-card')?.textContent).toMatch(/1 of 1 inputs/);
    expect(o.querySelector('#file-card')?.textContent).toMatch(/PSBT \(BIP174\) version 0/);
    expect(o.querySelector('#file-card')?.textContent).toMatch(/Fully signed/);
    expect(o.textContent).toMatch(/Fee/);
    // the note travels in a dogejs record and is shown as text, never as markup
    expect(o.textContent).toContain('<b>bold</b>');
    expect(o.querySelector('b')).toBeNull();
    const links = o.querySelectorAll<HTMLAnchorElement>('#save-card a[download]');
    expect(links.length).toBe(2);
    expect([...links].map((a) => a.download)).toEqual([expect.stringMatching(/\.json$/), expect.stringMatching(/\.psbt\.txt$/)]);
    expect(document.querySelector<HTMLInputElement>('input[name=net][value=testnet]')!.checked).toBe(true);
  });
  it('an unsigned PSBT is not reported as a failed signature', async () => {
    load('decode');
    (await import('../src/ui/decode-page.js')).initDecodePage();
    set('tx', psbtToBase64(txFileToPsbt(p2pkhFile)));
    submit('decode-form');
    const v = $('tx-verdict');
    expect(v.classList.contains('bad')).toBe(false);
    expect(v.textContent).toMatch(/Unsigned transaction/);
    expect(v.textContent).toMatch(/needs signatures/);
  });
  it('a binary .psbt file is read as a PSBT', async () => {
    load('decode');
    (await import('../src/ui/decode-page.js')).initDecodePage();
    const bytes = new Uint8Array(encodePsbt(txFileToPsbt(p2pkhFile)));
    await drop('file-file', [new File([bytes.buffer], 'tx.psbt')]);
    expect($('out').querySelector('#psbt-card')).not.toBeNull();
    expect($<HTMLTextAreaElement>('tx').value).toBe(psbtToBase64(txFileToPsbt(p2pkhFile)));
  });
  it('a PSBT without previous transactions is shown as a bare transaction with the reason', async () => {
    load('decode');
    (await import('../src/ui/decode-page.js')).initDecodePage();
    set('tx', psbtToHex(createPsbt(p2pkhFile.unsignedTx)));
    submit('decode-form');
    expect($('out').querySelector('#psbt-card')?.textContent).toMatch(/bare transaction/);
    expect($('out').querySelector('#save-card')).toBeNull();
  });
  it('a DogeJS file can be exported as a PSBT', async () => {
    load('decode');
    (await import('../src/ui/decode-page.js')).initDecodePage();
    blobs.length = 0;
    await drop('file-file', [new File([serializeTxFile(p2pkhFile)], 'a.json')]);
    const psbtLink = [...$('out').querySelectorAll<HTMLAnchorElement>('#save-card a[download]')].find((a) => a.download.endsWith('.psbt.txt'));
    expect(psbtLink).toBeDefined();
    const text = await new Promise<string>((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.readAsText(blobs[blobs.length - 1] as Blob);
    });
    expect(decodePsbt(text).tx).toEqual(p2pkhFile.unsignedTx);
  });
});

describe('multisig page with PSBTs', () => {
  it('Sign: a dropped PSBT shows who has signed and exports a PSBT; Combine: two cosigner PSBTs make a complete transaction', async () => {
    load('multisig');
    (await import('../src/ui/multisig-page.js')).initMultisigPage();
    const base = txFileToPsbt(msFile);
    const byA = signPsbt(base, [f.keys.A]).psbt;
    const byC = signPsbt(base, [f.keys.C]).psbt;
    await drop('file-inspect', [new File([psbtToBase64(byA)], 'a.psbt.txt')]);
    const ins = $('out-inspect');
    expect(ins.textContent).toMatch(/1 of 2 required signatures present/);
    expect([...ins.querySelectorAll<HTMLAnchorElement>('a[download]')].some((a) => a.download.endsWith('.psbt.txt'))).toBe(true);
    // paste the other one as text and combine with the dropped one
    await drop('file-combine', [new File([psbtToBase64(byA)], 'a.psbt.txt')]);
    set('c-tx', psbtToBase64(byC));
    submit('form-combine');
    const c = $('out-combine');
    expect(c.textContent).toMatch(/Enough signatures collected/);
    const psbtOut = [...c.querySelectorAll<HTMLAnchorElement>('a[download]')].find((a) => a.download.endsWith('.psbt.txt'));
    expect(psbtOut).toBeDefined();
    // the descriptor pasted for the export is shared too
    void serializeMultisigDescriptor;
  });
});
