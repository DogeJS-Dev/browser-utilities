import {
  DogeError,
  HARD_DUST_LIMIT,
  HIGH_FEE_RATE,
  OPS,
  checkStandardTx,
  checkTransaction,
  classifyScript,
  decodeTransaction,
  feeForSize,
  formatDoge,
  getNetwork,
  getTxid,
  isDust,
  isValidPublicKey,
  isValidSignatureEncoding,
  minRelayFee,
  p2pkhAddress,
  scriptToAddress,
  verifyInput,
  type ClassifiedScript,
  type Network,
  type NetworkName,
  type Transaction,
} from '@dogejs/core';
import { friendlyError } from './errors.js';
import { runFeeGuard, type FeeGuardPanel, type FeeGuardUnavailable } from './feeguard.js';
import { ToolError, bytesToHex, parseHex, splitBlobs } from './hex.js';
import { pushItems, printableUtf8, scriptToAsm } from './script-asm.js';

export type InputTemplate =
  | 'coinbase'
  | 'unsigned'
  | 'p2pkh'
  | 'p2pk'
  | 'p2sh-multisig'
  | 'p2sh-other'
  | 'bare-multisig'
  | 'nonstandard';

export interface SignatureInfo {
  hex: string;
  length: number;
  hashType: number;
  hashTypeName: string;
}

export interface PublicKeyInfo {
  hex: string;
  compressed: boolean;
}

export interface DecodedInput {
  index: number;
  prevTxid: string;
  vout: number;
  coinbase: boolean;
  sequence: number;
  sequenceHex: string;
  scriptSigHex: string;
  scriptSigAsm: string;
  template: InputTemplate;
  templateLabel: string;
  signatures: SignatureInfo[];
  publicKeys: PublicKeyInfo[];
  redeemScript?: { hex: string; asm: string; m: number; n: number } | undefined;
  /** Filled when the previous transaction was supplied. */
  prevout?: { valueKoinu: bigint; value: string; scriptType: string; scriptHex: string; address: string | null } | undefined;
  /** Signature check result, only when the previous transaction was supplied. */
  check?: { valid: boolean; type: string; reason?: string } | undefined;
}

export interface DecodedOutput {
  index: number;
  valueKoinu: bigint;
  value: string;
  scriptHex: string;
  scriptAsm: string;
  /** Core's names: pubkeyhash, scripthash, pubkey, multisig, nulldata, witness_*, nonstandard. */
  type: string;
  address: string | null;
  /** For pubkey outputs: the address of that key's hash, for reference. */
  keyAddress?: string | undefined;
  multisig?: { m: number; n: number; pubkeys: string[] } | undefined;
  data?: { hex: string; utf8: string | null; length: number } | undefined;
  notes: string[];
}

export interface FeeInfo {
  inputTotalKoinu: bigint;
  outputTotalKoinu: bigint;
  feeKoinu: bigint;
  fee: string;
  rateKoinuPerKb: bigint;
  rate: string;
  minRelayKoinu: bigint;
  warnings: string[];
}

export interface DecodedTransaction {
  txid: string;
  size: number;
  version: number;
  locktime: number;
  locktimeNote: string;
  network: NetworkName;
  inputs: DecodedInput[];
  outputs: DecodedOutput[];
  outputTotalKoinu: bigint;
  sanity: { ok: boolean; reason?: string };
  standard: { standard: boolean; reason?: string };
  fee?: FeeInfo | undefined;
  /** Core's fee guards, when every input's value is known. */
  guard?: FeeGuardPanel | FeeGuardUnavailable | undefined;
  signatureCheck?: { performed: boolean; allValid: boolean | null; checked: number; unchecked: number } | undefined;
  prevTxCount: number;
}

export function hashTypeName(hashType: number): string {
  const base = hashType & 0x1f;
  const names: Record<number, string> = { 1: 'SIGHASH_ALL', 2: 'SIGHASH_NONE', 3: 'SIGHASH_SINGLE' };
  const n = names[base] ?? `undefined type 0x${hashType.toString(16)}`;
  return hashType & 0x80 ? `${n} | ANYONECANPAY` : n;
}

const TEMPLATE_LABELS: Record<InputTemplate, string> = {
  coinbase: 'Coinbase (newly mined coins; the scriptSig is free data)',
  unsigned: 'Unsigned (empty scriptSig)',
  p2pkh: 'Pay-to-public-key-hash spend: <signature> <public key>',
  p2pk: 'Pay-to-public-key spend: <signature>',
  'p2sh-multisig': 'Pay-to-script-hash multisig spend: OP_0 <signatures> <redeem script>',
  'p2sh-other': 'Pay-to-script-hash spend with a redeem script that is not multisig',
  'bare-multisig': 'Bare multisig spend: OP_0 <signatures>',
  nonstandard: 'Not a standard spending template',
};

function lockTimeNote(lt: number): string {
  if (lt === 0) return 'No lock time: can be mined at any time.';
  if (lt < 500_000_000) return `Cannot be mined before block height ${lt} (if any input sequence is not final).`;
  return `Cannot be mined before ${new Date(lt * 1000).toISOString().replace('.000Z', 'Z')} (if any input sequence is not final).`;
}

function asSigInfo(sig: Uint8Array): SignatureInfo {
  const hashType = sig[sig.length - 1] as number;
  return { hex: bytesToHex(sig), length: sig.length, hashType, hashTypeName: hashTypeName(hashType) };
}

function asKeyInfo(k: Uint8Array): PublicKeyInfo {
  return { hex: bytesToHex(k), compressed: k.length === 33 };
}

function looksLikeSig(item: Uint8Array): boolean {
  return item.length >= 9 && item.length <= 73 && isValidSignatureEncoding(item);
}

function looksLikeKey(item: Uint8Array): boolean {
  return (item.length === 33 || item.length === 65) && isValidPublicKey(item);
}

/** Reads a scriptSig on its own (no previous output needed). */
export function analyzeScriptSig(scriptSig: Uint8Array, coinbase: boolean): Pick<
  DecodedInput,
  'template' | 'templateLabel' | 'signatures' | 'publicKeys' | 'redeemScript'
> {
  const done = (
    template: InputTemplate,
    signatures: SignatureInfo[] = [],
    publicKeys: PublicKeyInfo[] = [],
    redeemScript?: DecodedInput['redeemScript'],
  ) => ({ template, templateLabel: TEMPLATE_LABELS[template], signatures, publicKeys, redeemScript });
  if (coinbase) return done('coinbase');
  if (scriptSig.length === 0) return done('unsigned');
  const items = pushItems(scriptSig);
  if (!items) return done('nonstandard');
  const sigs = items.filter(looksLikeSig).map(asSigInfo);
  // P2SH: the last push is a redeem script. Try it first when it parses as a multisig script.
  const last = items[items.length - 1] as Uint8Array;
  if (items.length >= 2 && last.length > 3 && !looksLikeKey(last)) {
    const c = classifyScript(last);
    if (c.type === 'multisig' && items[0]!.length === 0) {
      return done(
        'p2sh-multisig',
        items.slice(1, -1).filter(looksLikeSig).map(asSigInfo),
        c.pubkeys.map(asKeyInfo),
        { hex: bytesToHex(last), asm: scriptToAsm(last), m: c.m, n: c.n },
      );
    }
    if (c.type !== 'nonstandard' && !looksLikeSig(last)) {
      return done('p2sh-other', sigs, [], { hex: bytesToHex(last), asm: scriptToAsm(last), m: 0, n: 0 });
    }
  }
  if (items.length === 2 && looksLikeSig(items[0] as Uint8Array) && looksLikeKey(items[1] as Uint8Array)) {
    return done('p2pkh', sigs, [asKeyInfo(items[1] as Uint8Array)]);
  }
  if (items.length === 1 && looksLikeSig(items[0] as Uint8Array)) return done('p2pk', sigs);
  if (items.length >= 2 && (items[0] as Uint8Array).length === 0 && items.slice(1).every(looksLikeSig)) {
    return done('bare-multisig', sigs);
  }
  return done('nonstandard', sigs, items.filter(looksLikeKey).map(asKeyInfo));
}

function describeOutput(index: number, value: bigint, script: Uint8Array, net: Network): DecodedOutput {
  const c: ClassifiedScript = classifyScript(script);
  const out: DecodedOutput = {
    index,
    valueKoinu: value,
    value: formatDoge(value, { minDecimals: 2 }),
    scriptHex: bytesToHex(script),
    scriptAsm: scriptToAsm(script),
    type: c.type,
    address: null,
    notes: [],
  };
  if (c.type === 'pubkeyhash' || c.type === 'scripthash') {
    try {
      out.address = scriptToAddress(script, net);
    } catch {
      out.notes.push('The script has the shape of a standard payment but is not canonical, so it has no address.');
    }
  } else if (c.type === 'pubkey') {
    out.keyAddress = p2pkhAddress(c.pubkey, net);
    out.notes.push('Pays directly to a public key, so it has no address. The address of that key (for reference) is shown below.');
  } else if (c.type === 'multisig') {
    out.multisig = { m: c.m, n: c.n, pubkeys: c.pubkeys.map(bytesToHex) };
    out.notes.push(`Bare ${c.m}-of-${c.n} multisig output (not wrapped in P2SH). Dogecoin nodes only relay bare multisig with up to 3 keys.`);
  } else if (c.type === 'nulldata') {
    const items = pushItems(script.subarray(1));
    if (script[0] === OPS.OP_RETURN && items) {
      const data = new Uint8Array(items.reduce((n, i) => n + i.length, 0));
      let o = 0;
      for (const i of items) {
        data.set(i, o);
        o += i.length;
      }
      out.data = { hex: bytesToHex(data), utf8: printableUtf8(data), length: data.length };
    } else {
      out.notes.push('OP_RETURN followed by something other than data pushes.');
    }
    if (value > 0n) out.notes.push('This output carries coins into an unspendable script: they are burned.');
  } else if (c.type === 'witness_v0_keyhash' || c.type === 'witness_v0_scripthash') {
    out.notes.push('SegWit program. Dogecoin has no SegWit, so these coins could be taken by anyone: nodes treat this as non-standard.');
  } else {
    out.notes.push('Not one of the standard output templates.');
  }
  if (c.type !== 'nulldata' && isDust({ value, script }, HARD_DUST_LIMIT)) {
    out.notes.push(`Below the hard dust limit (${formatDoge(HARD_DUST_LIMIT)} DOGE): default nodes will not relay it.`);
  }
  return out;
}

/** Friendly messages for malformed transaction hex. */
export function explainDecodeError(e: unknown, bytes?: Uint8Array): string {
  if (e instanceof DogeError && e.code === 'INVALID_TRANSACTION') {
    const m = e.message;
    if (/segwit|BIP144/i.test(m)) {
      return 'This is a SegWit-encoded transaction (it has the 0x00 0x01 marker after the version). Dogecoin has no SegWit, so Dogecoin transactions never look like this: it is probably a Bitcoin or Litecoin transaction.';
    }
    if (/trailing/i.test(m)) {
      return 'Extra bytes follow the end of the transaction. Check that you copied the hex exactly once and nothing was appended (for example a second transaction or a newline in the wrong place).';
    }
    if (/end of|truncat|unexpected|too short|out of range|exceeds|remaining/i.test(m)) {
      return `The data ends before the transaction is complete (${m}). Part of the hex is probably missing: copy it again from the start.`;
    }
    if (/non-canonical|canonical/i.test(m)) return `A length field is not in its shortest form (${m}). Dogecoin Core rejects this encoding.`;
    return `Not a valid transaction: ${m}`;
  }
  void bytes;
  return friendlyError(e);
}

export function parseTransactionHex(input: string, what = 'Transaction'): { tx: Transaction; bytes: Uint8Array } {
  const bytes = parseHex(input, `${what} hex`);
  if (bytes.length < 10) throw new ToolError(`${what} hex is only ${bytes.length} bytes long. The smallest possible transaction has 10 bytes of framing; this is incomplete.`);
  try {
    return { tx: decodeTransaction(bytes), bytes };
  } catch (e) {
    throw new ToolError(explainDecodeError(e, bytes));
  }
}

export interface DecodeOptions {
  network?: NetworkName;
  /** Previous transactions, as hex, one per line. */
  prevTxHex?: string;
  /**
   * The outputs the inputs spend, when they are known another way (a transaction file). One entry per input;
   * used instead of `prevTxHex`.
   */
  prevouts?: readonly { value: bigint; script: Uint8Array; redeemScript?: Uint8Array; compressed?: boolean }[];
  /** Fee rate the transaction was meant to pay (koinu per kB), for the fee guard. Default 0.01 DOGE per kB. */
  feeRate?: bigint;
}

export function parsePrevTransactions(text: string): Map<string, Transaction> {
  const map = new Map<string, Transaction>();
  const blobs = splitBlobs(text);
  blobs.forEach((blob, i) => {
    try {
      const { tx, bytes } = parseTransactionHex(blob, `Previous transaction ${i + 1}`);
      map.set(getTxid(bytes), tx);
    } catch (e) {
      const msg = e instanceof ToolError ? e.message : friendlyError(e);
      throw new ToolError(`Previous transaction ${i + 1} (line ${i + 1} of that box): ${msg}`);
    }
  });
  return map;
}

/** Decodes and explains a transaction. Throws ToolError for malformed input. */
export function decodeTx(txHex: string, options: DecodeOptions = {}): DecodedTransaction {
  const networkName: NetworkName = options.network ?? 'mainnet';
  const net = getNetwork(networkName);
  const { tx, bytes } = parseTransactionHex(txHex);
  const prevs = options.prevTxHex && options.prevTxHex.trim() && !options.prevouts ? parsePrevTransactions(options.prevTxHex) : new Map<string, Transaction>();
  if (options.prevouts && options.prevouts.length !== tx.inputs.length) throw new ToolError('The file lists a different number of coins than the transaction has inputs.');
  const known = (i: number, prevTxid: string, vout: number): { value: bigint; script: Uint8Array } | undefined => {
    if (options.prevouts) return options.prevouts[i];
    return prevs.get(prevTxid)?.outputs[vout];
  };

  const inputs: DecodedInput[] = tx.inputs.map((inp, index) => {
    const coinbase = /^0+$/.test(inp.txid) && inp.vout === 0xffffffff;
    const a = analyzeScriptSig(inp.scriptSig, coinbase);
    const d: DecodedInput = {
      index,
      prevTxid: inp.txid,
      vout: inp.vout,
      coinbase,
      sequence: inp.sequence,
      sequenceHex: '0x' + inp.sequence.toString(16).padStart(8, '0'),
      scriptSigHex: bytesToHex(inp.scriptSig),
      scriptSigAsm: coinbase ? `(coinbase data) ${bytesToHex(inp.scriptSig)}` : scriptToAsm(inp.scriptSig),
      ...a,
    };
    return d;
  });

  const outputs = tx.outputs.map((o, i) => describeOutput(i, o.value, o.script, net));
  const outputTotal = tx.outputs.reduce((n, o) => n + o.value, 0n);

  let sanity: DecodedTransaction['sanity'] = { ok: true };
  try {
    checkTransaction(tx);
  } catch (e) {
    sanity = { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
  const std = checkStandardTx(tx);
  const standard: DecodedTransaction['standard'] = std.standard ? { standard: true } : { standard: false, reason: std.reason };

  // previous transactions: fee and signature check
  let resolved = 0;
  let inTotal = 0n;
  let checked = 0;
  let unchecked = 0;
  let allValid = true;
  inputs.forEach((d, i) => {
    if (d.coinbase) return;
    const out = known(i, d.prevTxid, d.vout);
    if (!out) {
      unchecked++;
      return;
    }
    resolved++;
    inTotal += out.value;
    d.prevout = {
      valueKoinu: out.value,
      value: formatDoge(out.value, { minDecimals: 2 }),
      scriptType: classifyScript(out.script).type,
      scriptHex: bytesToHex(out.script),
      address: ((): string | null => {
        try {
          return scriptToAddress(out.script, net);
        } catch {
          return null;
        }
      })(),
    };
    const r = verifyInput(tx, i, out.script);
    d.check = r.valid ? { valid: true, type: r.type } : { valid: false, type: r.type, reason: r.reason };
    checked++;
    if (!r.valid) allValid = false;
  });
  const result: DecodedTransaction = {
    txid: getTxid(bytes),
    size: bytes.length,
    version: tx.version,
    locktime: tx.locktime,
    locktimeNote: lockTimeNote(tx.locktime),
    network: networkName,
    inputs,
    outputs,
    outputTotalKoinu: outputTotal,
    sanity,
    standard,
    prevTxCount: prevs.size,
  };
  const haveSources = prevs.size > 0 || options.prevouts !== undefined;
  if (haveSources) {
    result.signatureCheck = { performed: checked > 0, allValid: checked > 0 ? allValid : null, checked, unchecked };
  }
  const spendable = inputs.filter((d) => !d.coinbase).length;
  if (haveSources && spendable > 0 && resolved === spendable) {
    const fee = inTotal - outputTotal;
    const warnings: string[] = [];
    const rate = (fee * 1000n) / BigInt(bytes.length);
    const minRelay = minRelayFee(bytes.length, tx.outputs);
    if (fee < 0n) warnings.push('The outputs add up to more than the inputs. Such a transaction is invalid.');
    else if (fee < minRelay) warnings.push(`The fee is below the default relay minimum for this size (${formatDoge(minRelay)} DOGE). Default nodes will not relay it.`);
    if (rate >= HIGH_FEE_RATE) warnings.push(`The fee rate is at or above ${formatDoge(HIGH_FEE_RATE)} DOGE per kB, which Dogecoin Core calls high. Check that this is intended.`);
    if (fee > 0n && fee > feeForSize(bytes.length, HIGH_FEE_RATE) * 10n) warnings.push('The fee is more than ten times the "high" rate for this size.');
    result.fee = {
      inputTotalKoinu: inTotal,
      outputTotalKoinu: outputTotal,
      feeKoinu: fee,
      fee: (fee < 0n ? '-' : '') + formatDoge(fee < 0n ? -fee : fee, { minDecimals: 2 }),
      rateKoinuPerKb: rate,
      rate: (rate < 0n ? '-' : '') + formatDoge(rate < 0n ? -rate : rate, { minDecimals: 2 }),
      minRelayKoinu: minRelay,
      warnings,
    };
    result.guard = runFeeGuard(
      tx,
      tx.inputs.map((inp, i) => {
        const o = options.prevouts?.[i] ?? prevs.get(inp.txid)?.outputs[inp.vout];
        const redeem = options.prevouts?.[i]?.redeemScript ?? inputs[i]?.redeemScript;
        return {
          value: (o as { value: bigint }).value,
          script: (o as { script: Uint8Array }).script,
          ...(redeem ? { redeemScript: redeem instanceof Uint8Array ? redeem : parseHex(redeem.hex, 'redeem script') } : {}),
          ...(options.prevouts?.[i]?.compressed === false ? { compressed: false } : {}),
        };
      }),
      { ...(options.feeRate !== undefined ? { feeRate: options.feeRate } : {}) },
    );
  }
  return result;
}
