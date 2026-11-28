import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { samples, SAMPLE_NOTE } from '../src/samples.js';
import { makeFixtures, hex } from './fixtures.js';
import { decodeTx } from '../src/lib/decode.js';
import { createMultisig, inspectMultisigTx, combineSignedCopies } from '../src/lib/multisig.js';
import { inspectAddress, inspectPublicKey, verifyMessageInputs } from '../src/lib/address-inspect.js';
import { buildUnsigned, emptyForm, emptyUtxoRow } from '../src/lib/builder.js';
import { dogeToKoinu, koinuToDoge, calculateFee } from '../src/lib/units.js';

const f = makeFixtures();

describe('src/samples.ts is what core produces (run `npm run gen:samples` if this fails)', () => {
  it('matches the generator output', () => {
    expect(samples.decode.txHex).toBe(f.p2pkhSignedHex);
    expect(samples.decode.prevTxHex).toBe(f.fundingHex);
    expect(samples.multisig.signedByAHex).toBe(f.msByAHex);
    expect(samples.multisig.address).toBe(f.msAddress);
    expect(samples.address.signature).toBe(f.messageSignature);
  });
  it('contains no private key material (no WIF, no 32-byte key, no seed words)', () => {
    const src = readFileSync(new URL('../src/samples.ts', import.meta.url), 'utf8');
    for (const k of Object.values(f.keys)) expect(src).not.toContain(hex(k));
    for (const w of Object.values(f.wif)) expect(src).not.toContain(w);
    expect(SAMPLE_NOTE).toMatch(/Simulated/);
  });
});

describe('every sample produces the output the pages promise', () => {
  it('decoder', () => {
    const d = decodeTx(samples.decode.txHex, { network: samples.decode.network, prevTxHex: samples.decode.prevTxHex });
    expect(d.standard.standard).toBe(true);
    expect(d.signatureCheck).toMatchObject({ allValid: true });
    expect(d.fee).toBeDefined();
  });
  it('address tool', () => {
    expect(inspectAddress(samples.address.address).ok).toBe(true);
    expect(inspectPublicKey(samples.address.publicKeyHex).ok).toBe(true);
    expect(verifyMessageInputs(samples.address.address, samples.address.message, samples.address.signature).status).toBe('valid');
  });
  it('multisig tool', () => {
    const c = createMultisig({ m: samples.multisig.m, keysText: samples.multisig.publicKeys.join('\n'), network: samples.multisig.network });
    expect(c.descriptor.address).toBe(samples.multisig.address);
    expect(inspectMultisigTx(samples.multisig.signedByAHex).inputs[0]).toMatchObject({ have: 1, need: 2 });
    expect(combineSignedCopies(`${samples.multisig.signedByAHex}\n${samples.multisig.signedByCHex}`).allComplete).toBe(true);
  });
  it('builder', () => {
    const b = samples.builder;
    const r = buildUnsigned({
      ...emptyForm(),
      network: b.network,
      utxos: [{ ...emptyUtxoRow(), vout: b.vout, prevTxHex: b.prevTxHex }],
      outputs: [{ address: b.payTo, amountDoge: b.amount }],
      opReturn: b.opReturn,
      changeAddress: b.change,
    });
    expect(r.ok).toBe(true);
  });
  it('units', () => {
    expect(dogeToKoinu(samples.units.doge)).toMatchObject({ ok: true, koinuText: samples.units.koinu });
    expect(koinuToDoge(samples.units.koinu)).toMatchObject({ ok: true, doge: samples.units.doge });
    expect(calculateFee({ sizeBytes: samples.units.size, rateDoge: samples.units.rate })).toMatchObject({ ok: true });
  });
});
