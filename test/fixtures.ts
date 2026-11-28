/**
 * Deterministic SAMPLE fixtures built with @dogejs/core. The private keys are derived from
 * public labels and exist only in tests and in scripts/gen-samples.ts; they never reach a page.
 */
import { createHash } from 'node:crypto';
import {
  TransactionBuilder,
  compileScript,
  encodeTransactionHex,
  encodeWif,
  getPublicKey,
  getTxid,
  multisigScript,
  nullDataScript,
  p2pkhAddress,
  p2shAddressFromScript,
  p2shScriptForRedeemScript,
  parseDoge,
  signInputs,
  signMessage,
  testnet,
  OPS,
  addressToScript,
  type Transaction,
} from '@dogejs/core';

export const hex = (b: Uint8Array): string => Buffer.from(b).toString('hex');
export const unhex = (s: string): Uint8Array => new Uint8Array(Buffer.from(s, 'hex'));

export function sampleKey(label: string): Uint8Array {
  return new Uint8Array(createHash('sha256').update(`dogejs-webtools-sample:${label}`).digest());
}

export interface Fixtures {
  keys: { A: Uint8Array; B: Uint8Array; C: Uint8Array; D: Uint8Array };
  wif: { A: string; B: string; C: string };
  pubs: { A: Uint8Array; B: Uint8Array; C: Uint8Array; D: Uint8Array };
  addr: { A: string; B: string; C: string; D: string };
  redeem: Uint8Array;
  msAddress: string;
  msScript: Uint8Array;
  fundingHex: string;
  fundingTxid: string;
  /** P2PKH spend of output 0 of the funding tx: pays B 10 DOGE, OP_RETURN, change to A. */
  p2pkhSignedHex: string;
  p2pkhUnsignedHex: string;
  p2pkhFee: bigint;
  /** 2-of-3 spend of output 1 of the funding tx. */
  msUnsignedHex: string;
  msByAHex: string;
  msByBHex: string;
  msByCHex: string;
  msFullHex: string;
  message: string;
  messageSignature: string;
}

export function makeFixtures(): Fixtures {
  const keys = { A: sampleKey('A'), B: sampleKey('B'), C: sampleKey('C'), D: sampleKey('D') };
  const pubs = { A: getPublicKey(keys.A), B: getPublicKey(keys.B), C: getPublicKey(keys.C), D: getPublicKey(keys.D) };
  const addr = {
    A: p2pkhAddress(pubs.A, testnet),
    B: p2pkhAddress(pubs.B, testnet),
    C: p2pkhAddress(pubs.C, testnet),
    D: p2pkhAddress(pubs.D, testnet),
  };
  const wif = { A: encodeWif(keys.A, { network: testnet }), B: encodeWif(keys.B, { network: testnet }), C: encodeWif(keys.C, { network: testnet }) };
  const redeem = multisigScript(2, [pubs.A, pubs.B, pubs.C]);
  const msScript = p2shScriptForRedeemScript(redeem);
  const msAddress = p2shAddressFromScript(redeem, testnet);

  // A made-up "funding" transaction that creates the coins the samples spend.
  const fundingInputs = [
    {
      txid: createHash('sha256').update('dogejs-webtools-sample:funding-input').digest('hex'),
      vout: 0,
      scriptSig: compileScript([new TextEncoder().encode('Demo funding')]),
      sequence: 0xffffffff,
    },
  ];
  const fundingTx: Transaction = {
    version: 1,
    inputs: fundingInputs,
    outputs: [
      { value: parseDoge('50'), script: p2pkhScriptFor(pubs.A) },
      { value: parseDoge('30'), script: msScript },
    ],
    locktime: 0,
  };
  const fundingHex = encodeTransactionHex(fundingTx);
  const fundingTxid = getTxid(fundingTx);

  const b1 = new TransactionBuilder({ network: testnet, requirePrevTx: true })
    .addUtxo({ txid: fundingTxid, vout: 0, value: parseDoge('50'), script: p2pkhScriptFor(pubs.A), prevTxHex: fundingHex })
    .addOutput(addr.B, parseDoge('10'))
    .addData(new TextEncoder().encode('Demo payment'))
    .setChangeAddress(addr.A)
    .build();
  const p2pkhSigned = signInputs(b1.tx, b1.prevouts, [keys.A]);

  const b2 = new TransactionBuilder({ network: testnet, requirePrevTx: true })
    .addUtxo({ txid: fundingTxid, vout: 1, value: parseDoge('30'), script: msScript, redeemScript: redeem, prevTxHex: fundingHex })
    .addOutput(addr.D, parseDoge('12'))
    .setChangeAddress(msAddress)
    .build();
  const byA = signInputs(b2.tx, b2.prevouts, [keys.A]);
  const byB = signInputs(b2.tx, b2.prevouts, [keys.B]);
  const byC = signInputs(b2.tx, b2.prevouts, [keys.C]);
  const full = signInputs(byA, b2.prevouts, [keys.C]);

  const message = 'Demo message';
  return {
    keys,
    wif,
    pubs,
    addr,
    redeem,
    msAddress,
    msScript,
    fundingHex,
    fundingTxid,
    p2pkhSignedHex: encodeTransactionHex(p2pkhSigned),
    p2pkhUnsignedHex: encodeTransactionHex(b1.tx),
    p2pkhFee: b1.fee,
    msUnsignedHex: encodeTransactionHex(b2.tx),
    msByAHex: encodeTransactionHex(byA),
    msByBHex: encodeTransactionHex(byB),
    msByCHex: encodeTransactionHex(byC),
    msFullHex: encodeTransactionHex(full),
    message,
    messageSignature: signMessage(message, wif.A),
  };
}

function p2pkhScriptFor(pub: Uint8Array): Uint8Array {
  return addressToScript(p2pkhAddress(pub, testnet), testnet);
}

/** A hand-built transaction with a non-standard output and version 3, for negative tests. */
export function nonStandardHex(f: Fixtures): string {
  const tx: Transaction = {
    version: 3,
    inputs: [{ txid: f.fundingTxid, vout: 0, scriptSig: new Uint8Array(0), sequence: 0xffffffff }],
    outputs: [
      { value: parseDoge('1'), script: compileScript([OPS.OP_1, OPS.OP_ADD, OPS.OP_2, OPS.OP_EQUAL]) },
      { value: 0n, script: nullDataScript(new Uint8Array([0xff, 0xfe, 0x00])) },
    ],
    locktime: 0,
  };
  return encodeTransactionHex(tx);
}
