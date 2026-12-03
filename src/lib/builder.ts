import {
  DISCARD_THRESHOLD,
  DogeError,
  HIGH_FEE_RATE,
  MIN_RELAY_FEE_RATE,
  RECOMMENDED_FEE_RATE,
  TransactionBuilder,
  addressToScript,
  classifyScript,
  createTxFile,
  encodeTransactionHex,
  serializeTxFile,
  formatDoge,
  getNetwork,
  getTxid,
  isP2shScript,
  normalizeTxid,
  parseDoge,
  scriptToAddress,
  verifyUtxo,
  type BuiltTransaction,
  type CoinSelection,
  type Network,
  type Utxo,
} from '@dogejs/core';
import { parseTransactionHex } from './decode.js';
import { errorCode, friendlyError } from './errors.js';
import { ToolError, cleanHex, parseHex } from './hex.js';
import { runFeeGuard, type FeeGuardPanel, type FeeGuardUnavailable } from './feeguard.js';
import { psbtTextOf } from './psbt.js';

export type BuilderNetwork = 'mainnet' | 'testnet';

export interface UtxoRow {
  txid: string;
  vout: string;
  valueDoge: string;
  /** scriptPubKey as hex, or an address (converted for you). */
  scriptPubKey: string;
  prevTxHex: string;
  /** For P2SH multisig coins: the redeem script in hex. */
  redeemScript: string;
  /** The address was made from an uncompressed public key (rare). */
  uncompressed: boolean;
}

export interface OutputRow {
  address: string;
  amountDoge: string;
  /** Take the fee out of this amount (the person paid receives less). */
  feeFromAmount?: boolean;
}

/** `payments`: the amounts you list. `sweep`: every listed coin goes to one address. */
export type BuilderMode = 'payments' | 'sweep';

export interface BuilderForm {
  network: BuilderNetwork;
  /** Default `payments`. */
  mode?: BuilderMode;
  utxos: UtxoRow[];
  outputs: OutputRow[];
  /** Optional OP_RETURN: UTF-8 text, or hex when it starts with 0x. */
  opReturn: string;
  changeAddress: string;
  /** DOGE per kB. Blank means the recommended rate. */
  feeRateDoge: string;
  selection: CoinSelection;
  requirePrevTx: boolean;
}

export function emptyUtxoRow(): UtxoRow {
  return { txid: '', vout: '', valueDoge: '', scriptPubKey: '', prevTxHex: '', redeemScript: '', uncompressed: false };
}
export function emptyOutputRow(): OutputRow {
  return { address: '', amountDoge: '', feeFromAmount: false };
}
export function emptyForm(): BuilderForm {
  return {
    network: 'mainnet',
    utxos: [emptyUtxoRow()],
    outputs: [emptyOutputRow()],
    opReturn: '',
    changeAddress: '',
    feeRateDoge: '',
    selection: 'all',
    requirePrevTx: false,
  };
}

const isBlankUtxo = (r: UtxoRow): boolean =>
  !r.txid.trim() && !r.vout.trim() && !r.valueDoge.trim() && !r.scriptPubKey.trim() && !r.prevTxHex.trim() && !r.redeemScript.trim();
const isBlankOutput = (r: OutputRow): boolean => !r.address.trim() && !r.amountDoge.trim();

export interface ResolvedUtxo {
  utxo: Utxo;
  /** True when the value and script were checked against the previous transaction. */
  verified: boolean;
}

/**
 * Turns one row into a Utxo. With a previous transaction, the txid, value and script are taken from
 * (and checked against) it; without one, the row must give them and is marked unverified.
 */
export function resolveUtxoRow(row: UtxoRow, net: Network): ResolvedUtxo {
  const voutText = row.vout.trim();
  if (!/^\d+$/.test(voutText)) throw new ToolError('The output number (vout) must be a whole number such as 0 or 1.');
  const vout = Number(voutText);
  if (vout >= 0xffffffff) throw new ToolError('The output number (vout) is too large.');
  const prevHex = cleanHex(row.prevTxHex);
  let txid: string;
  let value: bigint | undefined;
  let script: Uint8Array | undefined;

  if (row.valueDoge.trim()) value = parseDoge(row.valueDoge.trim());
  if (row.scriptPubKey.trim()) script = parseScriptOrAddress(row.scriptPubKey.trim(), net);

  if (prevHex) {
    const { tx, bytes } = parseTransactionHex(prevHex, 'Previous transaction');
    txid = getTxid(bytes);
    if (row.txid.trim()) {
      let given: string;
      try {
        given = normalizeTxid(row.txid.trim());
      } catch (e) {
        throw new ToolError(friendlyError(e));
      }
      if (given !== txid) {
        throw new DogeError('UTXO_MISMATCH', `The previous transaction has txid ${txid}, not the txid you typed (${given}).`);
      }
    }
    const out = tx.outputs[vout];
    if (!out) {
      throw new DogeError('UTXO_MISMATCH', `The previous transaction has ${tx.outputs.length} output(s), numbered from 0, so output ${vout} does not exist.`);
    }
    value ??= out.value;
    script ??= out.script;
  } else {
    if (!row.txid.trim()) throw new ToolError('Give the txid, or paste the previous transaction hex (which contains it).');
    txid = normalizeTxid(row.txid.trim());
    if (value === undefined) throw new ToolError('Give the value in DOGE, or paste the previous transaction hex.');
    if (script === undefined) throw new ToolError('Give the scriptPubKey (hex) or the address, or paste the previous transaction hex.');
  }

  let redeem: Uint8Array | undefined;
  if (row.redeemScript.trim()) redeem = parseHex(row.redeemScript, 'The redeem script');
  if (isP2shScript(script) && !redeem) {
    throw new ToolError('This coin sits on a P2SH (multisig) script. Paste its redeem script (the multisig descriptor has it) so the transaction can be sized and later signed.');
  }
  if (!isP2shScript(script) && redeem) throw new ToolError('A redeem script was given, but this coin is not on a P2SH script.');

  const utxo: Utxo = {
    txid,
    vout,
    value,
    script,
    ...(redeem ? { redeemScript: redeem } : {}),
    ...(row.uncompressed ? { compressed: false } : {}),
    ...(prevHex ? { prevTxHex: prevHex } : {}),
  };
  if (prevHex) verifyUtxo(utxo);
  return { utxo, verified: prevHex !== '' };
}

export function parseScriptOrAddress(text: string, net: Network): Uint8Array {
  if (/^[0-9a-fA-F\s]+$/.test(text) && cleanHex(text).length >= 4) return parseHex(text, 'The scriptPubKey');
  try {
    return addressToScript(text, net);
  } catch (e) {
    if (e instanceof DogeError) throw e;
    throw new ToolError('The scriptPubKey must be hex (for example 76a914...88ac) or an address.');
  }
}

export interface RowError {
  kind: 'utxo' | 'output' | 'change' | 'fee' | 'opreturn' | 'build' | 'sweep';
  index?: number;
  code?: string | undefined;
  message: string;
}

export interface BuildSummaryInput {
  txid: string;
  vout: number;
  value: string;
  valueKoinu: bigint;
  address: string | null;
  verified: boolean;
}

export interface BuildSummaryOutput {
  index: number;
  address: string | null;
  value: string;
  valueKoinu: bigint;
  kind: 'payment' | 'change' | 'data';
  /** Koinu of the fee this output paid (subtract-fee and sweep modes), else 0. */
  feePaidKoinu: bigint;
  /** What the amount would have been without the fee (modes that take the fee from it). */
  askedKoinu?: bigint;
}

/** Who pays the fee, in words and numbers. */
export interface FeePayer {
  kind: 'you' | 'recipients' | 'sweep';
  /** One sentence for the summary. */
  text: string;
}

export interface BuildSuccess {
  ok: true;
  network: BuilderNetwork;
  hex: string;
  built: BuiltTransaction;
  estimatedSize: number;
  unsignedSize: number;
  fee: bigint;
  feeText: string;
  /** koinu per kB the fee works out to at the estimated signed size. */
  effectiveRate: bigint;
  effectiveRateText: string;
  expectedFee: bigint;
  discardedChange: bigint;
  inputs: BuildSummaryInput[];
  outputs: BuildSummaryOutput[];
  warnings: string[];
  unverifiedCount: number;
  mode: BuilderMode;
  feePayer: FeePayer;
  /** Koinu moved from the first paying output to raise a small change (subtract-fee mode only). */
  changeTopUp: bigint;
  guard: FeeGuardPanel | FeeGuardUnavailable;
  json: string;
  /** The same unsigned transaction as a PSBT (BIP174, base64 text), for other wallets and hardware-wallet tools. */
  psbt: string;
}

export interface BuildFailure {
  ok: false;
  errors: RowError[];
}

const doge = (v: bigint): string => formatDoge(v, { minDecimals: 2 });

function opReturnBytes(text: string): Uint8Array | null {
  const t = text.trim();
  if (t === '') return null;
  if (/^0x/i.test(t)) return parseHex(t, 'The OP_RETURN hex');
  return Uint8Array.from(new TextEncoder().encode(text.replace(/\s+$/, '')));
}

/** Live validation and build. Never throws: problems come back as friendly RowErrors. */
export function buildUnsigned(form: BuilderForm, options: { now?: Date } = {}): BuildSuccess | BuildFailure {
  const net = getNetwork(form.network);
  const errors: RowError[] = [];
  const add = (kind: RowError['kind'], e: unknown, index?: number): void => {
    errors.push({ kind, ...(index !== undefined ? { index } : {}), code: errorCode(e), message: friendlyError(e) });
  };

  let feeRate = RECOMMENDED_FEE_RATE;
  if (form.feeRateDoge.trim()) {
    try {
      feeRate = parseDoge(form.feeRateDoge.trim());
      if (feeRate === 0n) throw new ToolError('The fee rate must be above zero.');
    } catch (e) {
      add('fee', e);
    }
  }

  const resolved: { i: number; ru: ResolvedUtxo }[] = [];
  const utxoRows = form.utxos.map((r, i) => ({ r, i })).filter(({ r }) => !isBlankUtxo(r));
  for (const { r, i } of utxoRows) {
    try {
      resolved.push({ i, ru: resolveUtxoRow(r, net) });
    } catch (e) {
      add('utxo', e, i);
    }
  }
  if (utxoRows.length === 0) errors.push({ kind: 'utxo', message: 'Add at least one coin (UTXO) to spend.' });

  const mode: BuilderMode = form.mode === 'sweep' ? 'sweep' : 'payments';
  const outRows = form.outputs.map((r, i) => ({ r, i })).filter(({ r }) => !isBlankOutput(r));
  // Output positions count every output in the order added; data comes after the payments.
  const feeFromIdx = mode === 'payments' ? outRows.map(({ r }, pos) => (r.feeFromAmount ? pos : -1)).filter((x) => x >= 0) : [];
  const builder = (() => {
    try {
      return new TransactionBuilder({
        network: net,
        feeRate,
        coinSelection: mode === 'sweep' ? 'all' : form.selection,
        requirePrevTx: form.requirePrevTx,
        ...(feeFromIdx.length > 0 ? { subtractFeeFrom: feeFromIdx } : {}),
      });
    } catch (e) {
      add('fee', e);
      return null;
    }
  })();

  const verifiedFlags = new Map<string, boolean>();
  if (builder) {
    for (const { i, ru } of resolved) {
      try {
        builder.addUtxo(ru.utxo);
        verifiedFlags.set(`${ru.utxo.txid}:${ru.utxo.vout}`, ru.verified);
      } catch (e) {
        add('utxo', e, i);
      }
    }

    if (mode === 'sweep') {
      const dest = outRows[0];
      if (!dest) errors.push({ kind: 'output', index: 0, message: 'Enter the address that should receive everything.' });
      else {
        try {
          builder.sweepTo(dest.r.address.trim());
        } catch (e) {
          add('output', e, dest.i);
        }
      }
    } else {
      if (outRows.length === 0) errors.push({ kind: 'output', message: 'Add at least one payment output (an address and an amount).' });
      for (const { r, i } of outRows) {
        try {
          if (!r.address.trim()) throw new ToolError('Enter the address to pay.');
          if (!r.amountDoge.trim()) throw new ToolError('Enter the amount in DOGE.');
          builder.addOutput(r.address.trim(), parseDoge(r.amountDoge.trim()));
        } catch (e) {
          add('output', e, i);
        }
      }
    }
    try {
      const data = opReturnBytes(form.opReturn);
      if (data) builder.addData(data);
    } catch (e) {
      add('opreturn', e);
    }
    if (mode === 'payments') {
      try {
        if (!form.changeAddress.trim()) throw new ToolError('Enter a change address (yours). Anything left over after the payments and the fee goes there.');
        builder.setChangeAddress(form.changeAddress.trim());
      } catch (e) {
        add('change', e);
      }
    }
  }

  if (errors.length > 0 || !builder) return { ok: false, errors };

  let built: BuiltTransaction;
  try {
    built = builder.build();
  } catch (e) {
    add('build', e);
    return { ok: false, errors };
  }

  const warnings: string[] = [];
  const unverifiedCount = built.prevouts.filter((p) => !verifiedFlags.get(`${p.txid}:${p.vout}`)).length;
  if (unverifiedCount > 0) {
    warnings.push(
      `${unverifiedCount} input(s) have no previous transaction. Legacy signatures do not cover the input value, so a wrong value here silently becomes extra fee. Paste the previous transaction hex to have the value verified.`,
    );
  }
  if (built.discardedChange > 0n) {
    warnings.push(`${doge(built.discardedChange)} DOGE of change is below the ${doge(DISCARD_THRESHOLD)} DOGE discard threshold, so it goes to the miner as extra fee instead of a change output.`);
  }
  if (mode === 'payments' && built.changeIndex < 0 && built.discardedChange === 0n) warnings.push('There is no change output: the inputs match the payments and fee exactly.');
  if (built.changeTopUp > 0n) {
    warnings.push(`The leftover was too small for a change output, so the change was raised to the minimum and ${doge(built.changeTopUp)} DOGE was taken from the first payment to cover it (Dogecoin Core's wallet does the same).`);
  }
  if (built.prevouts.length < resolved.length) {
    warnings.push(`${resolved.length - built.prevouts.length} listed coin(s) were not needed and are not spent. Choose "Spend every listed coin" to include them all.`);
  }
  if (feeRate < RECOMMENDED_FEE_RATE) warnings.push(`The fee rate is below the recommended ${doge(RECOMMENDED_FEE_RATE)} DOGE per kB. It may still relay (minimum ${doge(MIN_RELAY_FEE_RATE)}) but can confirm slowly.`);
  if (feeRate >= HIGH_FEE_RATE) warnings.push(`The fee rate is ${doge(feeRate)} DOGE per kB, which Dogecoin Core considers high.`);
  warnings.push('Sizes and fees are estimates for the SIGNED transaction (72-byte signatures assumed); the exact fee is the value shown, and it is fixed once the transaction is signed.');
  if (form.network === 'mainnet') warnings.push('Mainnet transaction: it spends real coins once signed and broadcast.');

  const prevoutInfo: BuildSummaryInput[] = built.prevouts.map((p) => {
    let address: string | null = null;
    try {
      address = scriptToAddress(p.script, net);
    } catch {
      address = null;
    }
    return { txid: p.txid, vout: p.vout, value: doge(p.value), valueKoinu: p.value, address, verified: verifiedFlags.get(`${p.txid}:${p.vout}`) === true };
  });
  const feeFromOutputs = new Set(built.feeFromOutputs);
  const outputs: BuildSummaryOutput[] = built.tx.outputs.map((o, i) => {
    const isData = classifyScript(o.script).type === 'nulldata';
    let address: string | null = null;
    if (!isData) {
      try {
        address = scriptToAddress(o.script, net);
      } catch {
        address = null;
      }
    }
    const row: BuildSummaryOutput = { index: i, address, value: doge(o.value), valueKoinu: o.value, kind: isData ? 'data' : i === built.changeIndex ? 'change' : 'payment', feePaidKoinu: 0n };
    if (feeFromOutputs.has(i)) {
      const asked = mode === 'sweep' ? built.inputTotal : parseDoge((outRows[i]?.r.amountDoge ?? '0').trim());
      // The top-up (subtract-fee mode) is also taken from the first paying output; it is not part of its fee share.
      row.askedKoinu = asked;
      row.feePaidKoinu = asked - o.value;
    }
    return row;
  });
  const feePayer = describeFeePayer(mode, built, outputs);
  const hasChange = built.changeIndex >= 0 || built.mode !== 'standard';
  const guard = runFeeGuard(
    built.tx,
    built.prevouts.map((p) => ({
      value: p.value,
      script: p.script,
      ...(p.redeemScript ? { redeemScript: p.redeemScript } : {}),
      ...(p.compressed === false ? { compressed: false } : {}),
      ...(p.prevTxHex ? { prevTxHex: p.prevTxHex } : {}),
    })),
    { feeRate, hasChange, ...(form.requirePrevTx ? { requirePrevTx: true } : {}) },
  );
  const hex = encodeTransactionHex(built.tx);
  const effectiveRate = (built.fee * 1000n) / BigInt(built.estimatedSize);
  const result: BuildSuccess = {
    ok: true,
    network: form.network,
    hex,
    built,
    estimatedSize: built.estimatedSize,
    unsignedSize: hex.length / 2,
    fee: built.fee,
    feeText: doge(built.fee),
    effectiveRate,
    effectiveRateText: doge(effectiveRate),
    expectedFee: built.expectedFee,
    discardedChange: built.discardedChange,
    inputs: prevoutInfo,
    outputs,
    warnings,
    unverifiedCount,
    mode,
    feePayer,
    changeTopUp: built.changeTopUp,
    guard,
    json: '',
    psbt: '',
  };
  try {
    const now = options.now ?? new Date();
    result.json = unsignedExportJson(result, feeRate, now);
    result.psbt = psbtTextOf(unsignedExportFile(result, feeRate, now));
  } catch (e) {
    add('build', e);
    return { ok: false, errors };
  }
  return result;
}

function describeFeePayer(mode: BuilderMode, built: BuiltTransaction, outputs: BuildSummaryOutput[]): FeePayer {
  const fee = doge(built.fee);
  if (mode === 'sweep') {
    const o = outputs.find((x) => x.kind === 'payment');
    return {
      kind: 'sweep',
      text: `Everything is sent to one address. The fee (${fee} DOGE) comes out of it: ${o ? `${o.value} DOGE arrives` : 'the rest arrives'}, from ${doge(built.inputTotal)} DOGE of coins.`,
    };
  }
  const paying = outputs.filter((o) => o.askedKoinu !== undefined);
  if (paying.length > 0) {
    const parts = paying.map((o) => `payment ${o.index + 1} arrives as ${o.value} DOGE instead of ${doge(o.askedKoinu as bigint)} DOGE`);
    return { kind: 'recipients', text: `The people paid pay the fee (${fee} DOGE): ${parts.join('; ')}. You send exactly the amounts you listed.` };
  }
  return { kind: 'you', text: `You pay the fee (${fee} DOGE) on top of the payments. Everyone you pay receives the full amount.` };
}

// ---------------------------------------------------------------------------
// export file: core's version 2 transaction file ("dogejs-tx"), shared with the command-line tool and the wallet

export function unsignedExportFile(r: Pick<BuildSuccess, 'network' | 'built'>, feeRate: bigint | null, now: Date | null, requirePrevTx = false) {
  return createTxFile({
    network: getNetwork(r.network),
    tx: r.built.tx,
    prevouts: r.built.prevouts,
    changeIndex: r.built.changeIndex,
    feeRate,
    ...(now ? { created: now.toISOString() } : {}),
    ...(requirePrevTx ? { requirePrevTx: true } : {}),
  });
}

export function unsignedExportJson(r: Pick<BuildSuccess, 'network' | 'built'>, feeRate: bigint | null = null, now: Date | null = null): string {
  return serializeTxFile(unsignedExportFile(r, feeRate, now));
}
