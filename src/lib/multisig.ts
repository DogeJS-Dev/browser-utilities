import {
  DogeError,
  addTxFileSignatures,
  classifyScript,
  combineMultisigInput,
  convertPublicKey,
  createMultisigDescriptor,
  encodeTransaction,
  encodeTransactionHex,
  getNetwork,
  getTxid,
  inspectMultisigInput,
  isValidAddress,
  isValidPublicKey,
  multisigDescriptorToJson,
  p2shScriptForRedeemScript,
  verifyInput,
  withScriptSig,
  type MultisigDescriptor,
  type MultisigDescriptorJson,
  type NetworkName,
  type Transaction,
  type TxFile,
} from '@dogejs/core';
import { hashTypeName, parseTransactionHex } from './decode.js';
import { friendlyError } from './errors.js';
import { descriptorText, openDescriptor } from './files.js';
import { ToolError, bytesToHex, equalBytes, parseHex, splitBlobs } from './hex.js';
import { pushItems, scriptToAsm } from './script-asm.js';

export const DESCRIPTOR_FORMAT = 'dogejs-multisig';
export const MAX_P2SH_KEYS = 15;

/** The JSON view of a descriptor (core's version 2 shape, hex strings). */
export type DescriptorView = MultisigDescriptorJson;

// ---------------------------------------------------------------------------
// (a) create

/** Parses a list of public keys (hex) separated by whitespace or commas. */
export function parsePublicKeyList(text: string): Uint8Array[] {
  const items = text
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (items.length === 0) throw new ToolError('Paste the public keys (hex), one per line.');
  const keys: Uint8Array[] = [];
  items.forEach((item, i) => {
    const label = `Key ${i + 1}`;
    if (isValidAddress(item)) {
      throw new ToolError(`${label} is an address, not a public key. An address only holds a hash of the key. Ask the co-signer for the public key itself (66 hex digits starting with 02 or 03).`);
    }
    const bytes = parseHex(item, label);
    if (bytes.length !== 33 && bytes.length !== 65) {
      throw new ToolError(`${label} is ${bytes.length} bytes. A public key is 33 bytes (66 hex digits) or 65 bytes (130 hex digits).`);
    }
    if (!isValidPublicKey(bytes)) throw new ToolError(`${label} is not a valid public key (wrong prefix or not a point on the curve).`);
    keys.push(bytes);
  });
  // duplicates, including the same key written in both encodings
  const canon = keys.map((k) => bytesToHex(convertPublicKey(k, true)));
  canon.forEach((c, i) => {
    const first = canon.indexOf(c);
    if (first !== i) throw new ToolError(`Key ${i + 1} is the same key as key ${first + 1}. A multisig needs distinct keys.`);
  });
  return keys;
}

/** BIP 67 ordering: lexicographic by compressed key. */
export function sortKeysBip67(keys: readonly Uint8Array[]): Uint8Array[] {
  if (keys.some((k) => k.length !== 33)) {
    throw new ToolError('Sorting keys (BIP 67) needs compressed keys (33 bytes). Turn sorting off or use compressed keys.');
  }
  return [...keys].sort((a, b) => bytesToHex(a).localeCompare(bytesToHex(b)));
}

export interface CreateOptions {
  m: number | string;
  keysText: string;
  network: NetworkName;
  sortKeys?: boolean;
}

export interface CreatedMultisig {
  descriptor: DescriptorView;
  /** Core's descriptor object, for saving as a file. */
  core: MultisigDescriptor;
  json: string;
  asm: string;
  warnings: string[];
}

export function parseThreshold(m: number | string): number {
  const s = String(m).trim();
  if (!/^\d+$/.test(s)) throw new ToolError('The number of required signatures (m) must be a whole number such as 2.');
  return Number(s);
}

function buildDescriptor(m: number, keys: Uint8Array[], network: NetworkName): MultisigDescriptor {
  const n = keys.length;
  if (m < 1) throw new ToolError('At least 1 signature must be required (m is 1 or more).');
  if (m > n) throw new ToolError(`${m} signatures cannot be required from only ${n} key${n === 1 ? '' : 's'}. m must not exceed n.`);
  if (n > MAX_P2SH_KEYS) throw new ToolError(`A P2SH multisig can have at most ${MAX_P2SH_KEYS} keys (Dogecoin nodes will not relay a larger one). You gave ${n}.`);
  try {
    return createMultisigDescriptor({ network: getNetwork(network), m, publicKeys: keys });
  } catch (e) {
    throw new ToolError(friendlyError(e));
  }
}

export function createMultisig(opts: CreateOptions): CreatedMultisig {
  const m = parseThreshold(opts.m);
  let keys = parsePublicKeyList(opts.keysText);
  if (opts.sortKeys) keys = sortKeysBip67(keys);
  const core = buildDescriptor(m, keys, opts.network);
  const descriptor = multisigDescriptorToJson(core);
  const warnings: string[] = [];
  if (keys.some((k) => k.length === 65)) warnings.push('Some keys are uncompressed (65 bytes). That works but makes the redeem script and every spend larger (and more expensive). Compressed keys are usual.');
  if (!opts.sortKeys) warnings.push('The key order is part of the script: the same keys in a different order give a different address. Every co-signer must use exactly this order (or the descriptor below).');
  if (opts.network === 'mainnet') warnings.push('Mainnet: this address holds real value once funded. Test the whole flow on testnet first, and keep a backup of the descriptor: without all public keys you cannot rebuild the redeem script.');
  return {
    descriptor,
    core,
    json: descriptorText(core),
    asm: scriptToAsm(core.redeemScript),
    warnings,
  };
}

export function descriptorToJson(d: MultisigDescriptor): string {
  return descriptorText(d);
}

// ---------------------------------------------------------------------------
// descriptor parsing: core's reader (version 2 and the older formats of the command-line tool and these pages)

/** Reads a descriptor file in any known format. Everything is re-derived, so an edited file is rejected. */
export function parseDescriptor(text: string): DescriptorView {
  return multisigDescriptorToJson(openDescriptor(text).descriptor);
}

/** A descriptor (JSON) or a bare redeem script in hex. */
export function parseRedeemOrDescriptor(text: string): { redeem: Uint8Array; descriptor?: DescriptorView } {
  const t = text.trim();
  if (t.startsWith('{')) {
    const opened = openDescriptor(t);
    return { redeem: opened.descriptor.redeemScript, descriptor: multisigDescriptorToJson(opened.descriptor) };
  }
  const redeem = parseHex(t, 'The redeem script');
  const c = classifyScript(redeem);
  if (c.type !== 'multisig') throw new ToolError('That hex is not a multisig redeem script (expected OP_m <keys> OP_n OP_CHECKMULTISIG).');
  return { redeem };
}

// ---------------------------------------------------------------------------
// (b) inspect: which keys have signed (core's inspectMultisigInput)

export interface KeyStatus {
  index: number;
  publicKeyHex: string;
  signed: boolean;
  hashTypeName?: string | undefined;
}

export interface MultisigInputReport {
  index: number;
  kind: 'multisig' | 'single' | 'unsigned-unknown' | 'other';
  /** Why it is not a multisig input, or other remarks. */
  notes: string[];
  redeemScriptHex?: string | undefined;
  m?: number | undefined;
  n?: number | undefined;
  keys: KeyStatus[];
  have: number;
  need: number;
  remaining: number;
  complete: boolean;
  /** Result of the signature check of core when complete. */
  verified?: { valid: boolean; reason?: string } | undefined;
  /** Non-empty signatures present that verify against no key of the redeem script. */
  unmatched: number;
  /** Single-key inputs only. */
  singleSigned?: boolean | undefined;
}

export interface InspectResult {
  size: number;
  version: number;
  inputs: MultisigInputReport[];
  allComplete: boolean;
  /** Only meaningful when every input is signed: the txid of the fully signed transaction. */
  txid?: string | undefined;
}

function lastPushRedeem(scriptSig: Uint8Array): Uint8Array | null {
  const items = pushItems(scriptSig);
  if (!items || items.length < 2 || (items[0] as Uint8Array).length !== 0) return null;
  const last = items[items.length - 1] as Uint8Array;
  const c = classifyScript(last);
  return c.type === 'multisig' ? last : null;
}

function emptyReport(index: number): MultisigInputReport {
  return { index, kind: 'other', notes: [], keys: [], have: 0, need: 0, remaining: 0, complete: false, unmatched: 0 };
}

/** One multisig input, read with core's inspectMultisigInput. */
function statusReport(tx: Transaction, index: number, redeem: Uint8Array, prevScript: Uint8Array, base: MultisigInputReport): MultisigInputReport {
  let st;
  try {
    st = inspectMultisigInput(tx, index, redeem, prevScript);
  } catch (e) {
    base.notes.push(friendlyError(e));
    return base;
  }
  const hashes = new Map(st.signed.map((x) => [x.keyIndex, hashTypeName(x.hashType)]));
  const report: MultisigInputReport = {
    ...base,
    kind: 'multisig',
    redeemScriptHex: bytesToHex(redeem),
    m: st.m,
    n: st.n,
    keys: st.publicKeys.map((k, i) => ({ index: i, publicKeyHex: bytesToHex(k), signed: hashes.has(i), hashTypeName: hashes.get(i) })),
    have: st.signed.length,
    need: st.m,
    remaining: Math.max(0, st.m - st.signed.length),
    complete: st.complete,
    unmatched: st.invalid.length,
  };
  if (st.complete) report.verified = { valid: true };
  else if (st.signed.length >= st.m) {
    const r = verifyInput(tx, index, prevScript);
    report.verified = { valid: false, reason: r.valid ? '' : r.reason };
    report.notes.push('There are enough signatures, but Core\'s signature check still fails for this input. Do not broadcast it.');
  }
  if (report.unmatched > 0) report.notes.push(`${report.unmatched} signature(s) in this input do not belong to any key of the redeem script (or are not valid for this transaction). They do not count.`);
  const nonAll = [...new Set([...hashes.values()].filter((h) => h !== 'SIGHASH_ALL'))];
  if (nonAll.length > 0) report.notes.push(`Some signatures use ${nonAll.join(', ')} instead of SIGHASH_ALL: they do not commit to the whole transaction. Make sure that is intended.`);
  return report;
}

function reportInput(tx: Transaction, index: number, fallbackRedeem?: Uint8Array): MultisigInputReport {
  const inp = tx.inputs[index] as Transaction['inputs'][number];
  const base = emptyReport(index);
  let redeem: Uint8Array | null = null;
  if (inp.scriptSig.length > 0) {
    redeem = lastPushRedeem(inp.scriptSig);
    if (!redeem) {
      base.notes.push('This input is not a P2SH multisig spend (its scriptSig does not end with a multisig redeem script). It may be a normal single-key signature: use the transaction decoder to look at it.');
      return base;
    }
    if (fallbackRedeem && !equalBytes(fallbackRedeem, redeem)) {
      base.notes.push('The redeem script in the transaction differs from the descriptor you supplied; the one in the transaction is used.');
    }
  } else if (fallbackRedeem) {
    redeem = fallbackRedeem;
    base.notes.push('This input has no signatures yet. The descriptor or redeem script you supplied is assumed to be the one it spends; the page cannot check that without the previous transaction.');
  } else {
    base.kind = 'unsigned-unknown';
    base.notes.push('This input has no signatures yet, so the transaction does not say which multisig it spends. Provide the descriptor (or redeem script) to see the keys.');
    return base;
  }
  return statusReport(tx, index, redeem, p2shScriptForRedeemScript(redeem), base);
}

export function inspectMultisigTx(txHex: string, descriptorText?: string): InspectResult {
  const { tx, bytes } = parseTransactionHex(txHex);
  let fallback: Uint8Array | undefined;
  if (descriptorText && descriptorText.trim()) fallback = parseRedeemOrDescriptor(descriptorText).redeem;
  const inputs = tx.inputs.map((_, i) => reportInput(tx, i, fallback));
  const allComplete = inputs.length > 0 && inputs.every((r) => r.kind === 'multisig' && r.complete);
  return { size: bytes.length, version: tx.version, inputs, allComplete, txid: allComplete ? getTxid(bytes) : undefined };
}

/** Who has signed, for a transaction file: the redeem scripts come from the file, so unsigned inputs show their keys too. */
export function inspectTxFile(file: TxFile): InspectResult {
  const tx = file.tx;
  const inputs = file.inputs.map((fi, i) => {
    const base = emptyReport(i);
    if (fi.kind === 'p2sh-multisig' && fi.redeemScript) return statusReport(tx, i, fi.redeemScript, fi.script, base);
    base.kind = 'single';
    base.singleSigned = fi.complete;
    base.complete = fi.complete;
    base.have = fi.signatures.length;
    base.need = 1;
    base.remaining = fi.complete ? 0 : 1;
    return base;
  });
  const allComplete = file.state === 'signed';
  const bytes = encodeTransaction(tx);
  return { size: bytes.length, version: tx.version, inputs, allComplete, txid: allComplete ? getTxid(bytes) : undefined };
}

// ---------------------------------------------------------------------------
// (c) combine

export interface CombineResult {
  hex: string;
  copies: number;
  inputs: MultisigInputReport[];
  allComplete: boolean;
  txid?: string | undefined;
  notes: string[];
}

function sameSkeleton(a: Transaction, b: Transaction, label: string): void {
  const diff = (what: string): never => {
    throw new ToolError(`${label} is not the same transaction as copy 1: ${what} differs. Co-signers must sign the very same unsigned transaction.`);
  };
  if (a.version !== b.version) diff('the version');
  if (a.locktime !== b.locktime) diff('the lock time');
  if (a.inputs.length !== b.inputs.length) diff('the number of inputs');
  if (a.outputs.length !== b.outputs.length) diff('the number of outputs');
  a.inputs.forEach((x, i) => {
    const y = b.inputs[i] as Transaction['inputs'][number];
    if (x.txid !== y.txid || x.vout !== y.vout) diff(`input ${i} (the coin being spent)`);
    if (x.sequence !== y.sequence) diff(`the sequence of input ${i}`);
  });
  a.outputs.forEach((x, i) => {
    const y = b.outputs[i] as Transaction['outputs'][number];
    if (x.value !== y.value) diff(`the amount of output ${i}`);
    if (!equalBytes(x.script, y.script)) diff(`the script (address) of output ${i}`);
  });
}

/**
 * Merges the signatures found in several copies of one transaction into one transaction.
 * `copiesText`: one transaction hex per line. The result does not depend on the order of the copies.
 */
export function combineSignedCopies(copiesText: string, descriptorText?: string): CombineResult {
  const blobs = splitBlobs(copiesText);
  if (blobs.length < 2) throw new ToolError('Paste at least two copies of the transaction, one per line (for example the copies your co-signers sent back).');
  const parsed = blobs.map((b, i) => parseTransactionHex(b, `Copy ${i + 1}`).tx);
  const first = parsed[0] as Transaction;
  parsed.slice(1).forEach((t, i) => sameSkeleton(first, t, `Copy ${i + 2}`));
  let fallback: Uint8Array | undefined;
  if (descriptorText && descriptorText.trim()) fallback = parseRedeemOrDescriptor(descriptorText).redeem;
  const notes: string[] = [];

  let acc: Transaction = first;
  for (let i = 0; i < first.inputs.length; i++) {
    const sigSigs = parsed.map((t) => (t.inputs[i] as Transaction['inputs'][number]).scriptSig).filter((s) => s.length > 0);
    if (sigSigs.length === 0) continue; // unsigned in every copy
    const redeems = sigSigs.map(lastPushRedeem);
    const multisigish = redeems.filter((r): r is Uint8Array => r !== null);
    if (multisigish.length === 0) {
      // single-signature input: copies must agree
      const ref = sigSigs[0] as Uint8Array;
      if (sigSigs.some((s) => !equalBytes(s, ref))) {
        throw new ToolError(`Input ${i}: the copies carry different scriptSigs and it is not a multisig input, so they cannot be merged.`);
      }
      acc = withScriptSig(acc, i, ref);
      notes.push(`Input ${i} is not a multisig input; its scriptSig was copied as it is.`);
      continue;
    }
    if (multisigish.length !== sigSigs.length) {
      throw new ToolError(`Input ${i}: some copies carry a multisig scriptSig and others do not. They cannot be merged.`);
    }
    const redeem = multisigish[0] as Uint8Array;
    if (multisigish.some((r) => !equalBytes(r, redeem))) {
      throw new ToolError(`Input ${i}: the copies were made for different redeem scripts (different multisig wallets).`);
    }
    if (fallback && !equalBytes(fallback, redeem)) {
      notes.push(`Input ${i}: the redeem script in the copies differs from the descriptor you gave; the copies are used.`);
    }
    const prev = p2shScriptForRedeemScript(redeem);
    try {
      acc = withScriptSig(acc, i, new Uint8Array(0));
      acc = combineMultisigInput(acc, i, sigSigs, redeem, prev);
    } catch (e) {
      const detail = e instanceof DogeError && e.code === 'INVALID_SIGNATURE' ? ' A signature in one of the copies is not valid for this transaction (a different transaction was signed, or a copy was altered).' : '';
      throw new ToolError(`Input ${i}: ${friendlyError(e)}${detail}`);
    }
  }
  const hex = encodeTransactionHex(acc);
  const report = inspectMultisigTx(hex, descriptorText);
  return {
    hex,
    copies: blobs.length,
    inputs: report.inputs,
    allComplete: report.allComplete,
    txid: report.txid,
    notes,
  };
}


/** One thing to combine: a transaction file or a transaction in hex. */
export type CombineSource = { kind: 'file'; name: string; file: TxFile } | { kind: 'hex'; name: string; hex: string };

export interface CombineFilesResult {
  file: TxFile;
  copies: number;
  report: InspectResult;
  notes: string[];
}

/**
 * Merges signatures from several copies into one version 2 transaction file. At least one source must be
 * a file (it supplies the coins, redeem scripts and values); the others may be files or plain hex.
 * The result does not depend on the order of the other copies.
 */
export function combineIntoFile(sources: readonly CombineSource[]): CombineFilesResult {
  const first = sources.find((s) => s.kind === 'file') as Extract<CombineSource, { kind: 'file' }> | undefined;
  if (!first) throw new ToolError('Open at least one transaction file, or paste copies as hex.');
  if (sources.length < 2) throw new ToolError('Give at least two copies to combine (for example the files your co-signers sent back).');
  let acc = first.file;
  const notes: string[] = [];
  for (const s of sources) {
    if (s === first) continue;
    let tx: Transaction;
    if (s.kind === 'file') {
      sameCoins(first.file, s.file, s.name);
      tx = s.file.tx;
    } else {
      tx = parseTransactionHex(s.hex, s.name).tx;
    }
    try {
      acc = addTxFileSignatures(acc, tx);
    } catch (e) {
      throw new ToolError(`${s.name}: ${friendlyError(e)} Co-signers must sign the very same unsigned transaction.`);
    }
  }
  if (acc.state !== 'signed') notes.push('Not enough valid signatures yet: ask the remaining co-signers to sign this same file.');
  return { file: acc, copies: sources.length, report: inspectTxFile(acc), notes };
}

function sameCoins(a: TxFile, b: TxFile, label: string): void {
  if (a.network.name !== b.network.name) throw new ToolError(`${label} is for ${b.network.name}, the first file is for ${a.network.name}.`);
  a.inputs.forEach((x, i) => {
    const y = b.inputs[i];
    if (!y || x.value !== y.value || !equalBytes(x.script, y.script)) {
      throw new ToolError(`${label} describes the coin of input ${i} differently (value or script). Do not combine files that disagree about what is being spent.`);
    }
  });
}
