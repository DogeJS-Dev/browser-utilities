/** The data behind the visual transaction view. Pure functions: tests cover them, ui/txview.ts draws them. */
import { formatDoge } from '@dogejs/core';
import type { DecodedInput, DecodedOutput, DecodedTransaction } from './decode.js';
import type { BuildSuccess } from './builder.js';

export type FlowTone = 'ok' | 'warn' | 'bad' | 'info' | 'plain';

export interface FlowTag {
  text: string;
  tone?: FlowTone;
  title?: string;
}

export interface FlowSig {
  state: 'signed' | 'partial' | 'unsigned' | 'invalid' | 'unknown';
  text: string;
}

export interface FlowCoin {
  name: string;
  amountKoinu: bigint | null;
  address: string | null;
  reference?: string;
  note?: string;
  tags: FlowTag[];
  sig?: FlowSig;
  feePaidKoinu?: bigint;
}

export interface FlowModel {
  inputs: FlowCoin[];
  outputs: FlowCoin[];
  feeKoinu: bigint | null;
  feeNote?: string;
  feeRateText?: string;
  inputTotalKoinu: bigint | null;
  outputTotalKoinu: bigint;
}

/** Signature progress of one input as a transaction file records it. */
export interface FileInputSigs {
  required: number;
  have: number;
  complete: boolean;
}

const OUT_TAGS: Record<string, string> = {
  pubkeyhash: 'P2PKH',
  scripthash: 'P2SH',
  pubkey: 'P2PK',
  multisig: 'Bare multisig',
  nulldata: 'OP_RETURN data',
  nonstandard: 'Non-standard',
  witness_v0_keyhash: 'SegWit program',
  witness_v0_scripthash: 'SegWit program',
};

const IN_TAGS: Record<string, string> = {
  coinbase: 'Coinbase',
  unsigned: 'Unsigned',
  p2pkh: 'P2PKH spend',
  p2pk: 'P2PK spend',
  'p2sh-multisig': 'P2SH multisig spend',
  'p2sh-other': 'P2SH spend',
  'bare-multisig': 'Bare multisig spend',
  nonstandard: 'Non-standard',
};

export function outputTagText(type: string): string {
  return OUT_TAGS[type] ?? type;
}

function inputSig(i: DecodedInput, fileSigs?: FileInputSigs): FlowSig {
  if (i.coinbase) return { state: 'unknown', text: 'Coinbase: no signature' };
  if (fileSigs) {
    if (fileSigs.complete) return { state: 'signed', text: fileSigs.required > 1 ? `Signed (${fileSigs.have} of ${fileSigs.required})` : 'Signed' };
    return { state: fileSigs.have > 0 ? 'partial' : 'unsigned', text: `${fileSigs.have} of ${fileSigs.required} signatures` };
  }
  if (i.check) return i.check.valid ? { state: 'signed', text: 'Signature verified' } : { state: 'invalid', text: 'Signature does NOT verify' };
  if (i.template === 'unsigned') return { state: 'unsigned', text: 'Not signed' };
  const found = i.signatures.length;
  if (found === 0) return { state: 'unknown', text: 'No signature found' };
  return { state: 'unknown', text: `${found} signature${found === 1 ? '' : 's'} present, not checked (no previous transaction)` };
}

function inputCoin(i: DecodedInput, fileSigs?: FileInputSigs): FlowCoin {
  const tags: FlowTag[] = [{ text: IN_TAGS[i.template] ?? i.template, tone: i.template === 'nonstandard' ? 'warn' : 'plain' }];
  if (i.redeemScript && i.redeemScript.m > 0) tags.push({ text: `${i.redeemScript.m}-of-${i.redeemScript.n}`, tone: 'info' });
  if (i.prevout) tags.push({ text: outputTagText(i.prevout.scriptType), tone: 'plain', title: 'The kind of output this coin sits in' });
  return {
    name: `Input ${i.index}`,
    amountKoinu: i.prevout?.valueKoinu ?? null,
    address: i.prevout?.address ?? null,
    ...(i.coinbase ? {} : { reference: `${i.prevTxid}:${i.vout}` }),
    ...(i.coinbase ? { note: 'New coins from mining.' } : i.prevout ? {} : { note: 'Value unknown: add the previous transaction.' }),
    tags,
    sig: inputSig(i, fileSigs),
  };
}

function outputCoin(o: DecodedOutput): FlowCoin {
  const tags: FlowTag[] = [{ text: outputTagText(o.type), tone: o.type === 'nonstandard' || o.type.startsWith('witness') ? 'warn' : 'plain' }];
  if (o.multisig) tags.push({ text: `${o.multisig.m}-of-${o.multisig.n}`, tone: 'info' });
  const note = o.data ? (o.data.utf8 !== null ? `Note: ${o.data.utf8}` : `Binary data, ${o.data.length} bytes`) : o.keyAddress ? `Pays a bare public key (its address would be ${o.keyAddress})` : undefined;
  return { name: `Output ${o.index}`, amountKoinu: o.valueKoinu, address: o.address, ...(note ? { note } : {}), tags };
}

export function decodedToFlow(d: DecodedTransaction, fileSigs?: readonly FileInputSigs[]): FlowModel {
  const known = d.inputs.every((i) => i.coinbase || i.prevout);
  const inputTotal = d.fee ? d.fee.inputTotalKoinu : known && d.inputs.length > 0 && !d.inputs.every((i) => i.coinbase) ? d.inputs.reduce((n, i) => n + (i.prevout?.valueKoinu ?? 0n), 0n) : null;
  return {
    inputs: d.inputs.map((i, n) => inputCoin(i, fileSigs?.[n])),
    outputs: d.outputs.map(outputCoin),
    feeKoinu: d.fee ? d.fee.feeKoinu : null,
    ...(d.fee ? { feeRateText: `${d.fee.rate} DOGE per kB at ${d.size} bytes` } : { feeNote: 'Add the previous transactions to see it.' }),
    inputTotalKoinu: inputTotal,
    outputTotalKoinu: d.outputTotalKoinu,
  };
}

export function builtToFlow(r: BuildSuccess): FlowModel {
  const inputs: FlowCoin[] = r.inputs.map((i, n) => ({
    name: `Input ${n}`,
    amountKoinu: i.valueKoinu,
    address: i.address,
    reference: `${i.txid}:${i.vout}`,
    tags: [{ text: i.verified ? 'Value verified' : 'Value NOT verified', tone: i.verified ? 'ok' : 'warn' }],
    sig: { state: 'unsigned', text: 'To be signed elsewhere' },
  }));
  const outputs: FlowCoin[] = r.outputs.map((o) => ({
    name: o.kind === 'change' ? 'Change' : o.kind === 'data' ? 'Note' : `Payment ${o.index + 1}`,
    amountKoinu: o.valueKoinu,
    address: o.address,
    tags: [{ text: o.kind === 'change' ? 'Change (back to you)' : o.kind === 'data' ? 'OP_RETURN data' : 'Payment', tone: o.kind === 'change' ? 'info' : 'plain' }],
    ...(o.feePaidKoinu > 0n ? { feePaidKoinu: o.feePaidKoinu } : {}),
  }));
  return {
    inputs,
    outputs,
    feeKoinu: r.fee,
    feeRateText: `${r.effectiveRateText} DOGE per kB at about ${r.estimatedSize} bytes`,
    inputTotalKoinu: r.built.inputTotal,
    outputTotalKoinu: r.built.outputTotal,
  };
}

/** One sentence for a screen reader after a decode or build. */
export function flowAnnouncement(m: FlowModel): string {
  const fee = m.feeKoinu === null ? 'fee not known' : `fee ${formatDoge(m.feeKoinu, { minDecimals: 2 })} DOGE`;
  return `${m.inputs.length} input${m.inputs.length === 1 ? '' : 's'}, ${m.outputs.length} output${m.outputs.length === 1 ? '' : 's'}, ${fee}.`;
}
