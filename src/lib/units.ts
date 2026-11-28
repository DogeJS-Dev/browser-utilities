import {
  DEFAULT_MAX_FEE_MULTIPLE,
  DEFAULT_MAX_TX_FEE,
  DISCARD_THRESHOLD,
  HARD_DUST_LIMIT,
  HIGH_FEE_RATE,
  INCREMENTAL_RELAY_FEE_RATE,
  MAX_MONEY,
  MAX_OP_RETURN_RELAY,
  MAX_P2SH_SIGOPS,
  MAX_STANDARD_TX_WEIGHT,
  MAX_BARE_MULTISIG_KEYS,
  MIN_CHANGE,
  MIN_RELAY_FEE_RATE,
  RECOMMENDED_FEE_RATE,
  SOFT_DUST_LIMIT,
  WALLET_INCREMENTAL_RELAY_FEE_RATE,
  estimateSize,
  feeForSize,
  formatDoge,
  parseDoge,
  parseKoinu,
} from '@dogejs/core';
import { friendlyError } from './errors.js';

export type Converted =
  | { ok: true; koinu: bigint; doge: string; dogeFixed: string; koinuText: string; warning?: string }
  | { ok: false; error: string };

function amountProblem(text: string): string | null {
  if (text === '') return 'Enter a number.';
  if (/[,_\s]/.test(text)) return 'Use digits and one dot only: no commas, spaces or underscores (write 1234.5, not 1,234.5).';
  if (/^\+/.test(text)) return 'Leave out the plus sign.';
  if (/^-/.test(text)) return 'Amounts cannot be negative.';
  if (/[eE]/.test(text)) return 'Scientific notation (1e3) is not accepted: write the full number.';
  if (/^\./.test(text)) return `Write a digit before the dot (0${text}).`;
  if (/\.$/.test(text)) return 'Remove the trailing dot, or add digits after it.';
  return null;
}

const OVER_MAX = `That is more than ${formatDoge(MAX_MONEY)} DOGE, the sanity limit of Dogecoin Core (MAX_MONEY). It cannot appear in a valid transaction.`;

function toConverted(koinu: bigint): Converted {
  const c: Converted = { ok: true, koinu, doge: formatDoge(koinu), dogeFixed: formatDoge(koinu, { minDecimals: 8 }), koinuText: koinu.toString() };
  if (koinu > MAX_MONEY) c.warning = OVER_MAX;
  return c;
}

/** DOGE text to koinu, using bigint arithmetic only. */
export function dogeToKoinu(input: string): Converted {
  const t = input.trim();
  const problem = amountProblem(t);
  if (problem) return { ok: false, error: problem };
  if (!/^\d+(\.\d+)?$/.test(t)) return { ok: false, error: 'Not a plain decimal number. Example: 12.5' };
  if ((t.split('.')[1] ?? '').length > 8) return { ok: false, error: 'DOGE has at most 8 decimal places (the smallest unit, 1 koinu, is 0.00000001 DOGE).' };
  try {
    return toConverted(parseDoge(t));
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}

/** Koinu text (whole number) to DOGE. */
export function koinuToDoge(input: string): Converted {
  const t = input.trim();
  const problem = amountProblem(t);
  if (problem) return { ok: false, error: problem };
  if (/\./.test(t)) return { ok: false, error: 'Koinu are whole numbers: 1 koinu is the smallest unit and cannot be split.' };
  try {
    return toConverted(parseKoinu(t));
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}

export interface FeeCalcInput {
  sizeBytes: string;
  /** DOGE per kB; blank means the recommended rate. */
  rateDoge: string;
  dustOutputs?: string;
}

export type FeeCalc =
  | {
      ok: true;
      sizeBytes: number;
      rateKoinuPerKb: bigint;
      feeKoinu: bigint;
      fee: string;
      minRelayKoinu: bigint;
      minRelay: string;
      recommendedKoinu: bigint;
      recommended: string;
      dustPenaltyKoinu: bigint;
      dustPenalty: string;
      notes: string[];
    }
  | { ok: false; error: string };

export function calculateFee(i: FeeCalcInput): FeeCalc {
  const sizeText = i.sizeBytes.trim();
  if (!/^\d+$/.test(sizeText)) return { ok: false, error: 'The size must be a whole number of bytes, such as 226.' };
  const size = Number(sizeText);
  if (size < 1) return { ok: false, error: 'The size must be at least 1 byte.' };
  if (size > 1_000_000) return { ok: false, error: 'Dogecoin blocks are limited to 1,000,000 bytes, and standard transactions to under 100,000. Enter a smaller size.' };
  let rate = RECOMMENDED_FEE_RATE;
  if (i.rateDoge.trim() !== '') {
    const c = dogeToKoinu(i.rateDoge);
    if (!c.ok) return { ok: false, error: `Fee rate: ${c.error}` };
    rate = c.koinu;
  }
  let dustCount = 0;
  if ((i.dustOutputs ?? '').trim() !== '') {
    if (!/^\d+$/.test((i.dustOutputs as string).trim())) return { ok: false, error: 'The number of tiny outputs must be a whole number.' };
    dustCount = Number((i.dustOutputs as string).trim());
    if (dustCount > 10_000) return { ok: false, error: 'That many outputs does not fit in a transaction.' };
  }
  const fee = feeForSize(size, rate);
  const minRelay = feeForSize(size, MIN_RELAY_FEE_RATE);
  const recommended = feeForSize(size, RECOMMENDED_FEE_RATE);
  const dustPenalty = BigInt(dustCount) * SOFT_DUST_LIMIT;
  const notes: string[] = [];
  if (rate < MIN_RELAY_FEE_RATE) notes.push(`This rate is below the default minimum relay rate (${formatDoge(MIN_RELAY_FEE_RATE)} DOGE per kB): default nodes will not relay it.`);
  else if (rate < RECOMMENDED_FEE_RATE) notes.push(`This rate is above the relay minimum but below the recommended ${formatDoge(RECOMMENDED_FEE_RATE)} DOGE per kB.`);
  if (rate >= HIGH_FEE_RATE) notes.push(`This rate is at or above ${formatDoge(HIGH_FEE_RATE)} DOGE per kB, which Dogecoin Core treats as high.`);
  if (dustCount > 0) notes.push(`Each output below ${formatDoge(SOFT_DUST_LIMIT)} DOGE makes a default node require ${formatDoge(SOFT_DUST_LIMIT)} DOGE more fee: ${dustCount} output(s) add ${formatDoge(dustPenalty)} DOGE.`);
  return {
    ok: true,
    sizeBytes: size,
    rateKoinuPerKb: rate,
    feeKoinu: fee,
    fee: formatDoge(fee, { minDecimals: 2 }),
    minRelayKoinu: minRelay + dustPenalty,
    minRelay: formatDoge(minRelay + dustPenalty, { minDecimals: 2 }),
    recommendedKoinu: recommended,
    recommended: formatDoge(recommended, { minDecimals: 2 }),
    dustPenaltyKoinu: dustPenalty,
    dustPenalty: formatDoge(dustPenalty, { minDecimals: 2 }),
    notes,
  };
}

export interface SizePreset {
  label: string;
  bytes: number;
}

/** Typical sizes, computed by Core's estimator (72-byte signatures). */
export function sizePresets(): SizePreset[] {
  const p2pkh = { type: 'p2pkh' } as const;
  return [
    { label: '1 input, 2 outputs (P2PKH payment with change)', bytes: estimateSize({ inputs: [p2pkh], outputs: [p2pkh, p2pkh] }) },
    { label: '2 inputs, 2 outputs (P2PKH)', bytes: estimateSize({ inputs: [p2pkh, p2pkh], outputs: [p2pkh, p2pkh] }) },
    { label: '1 input from a 2-of-3 multisig, 2 outputs', bytes: estimateSize({ inputs: [{ type: 'p2sh-multisig', m: 2, n: 3 }], outputs: [p2pkh, p2pkh] }) },
  ];
}

export interface PolicyRow {
  name: string;
  constant: string;
  koinu: bigint | null;
  amount: string;
  source: string;
}

const fmt = (v: bigint, unit: string): string => `${formatDoge(v)} ${unit}`;

/** Core's policy numbers with the citations given in the @dogejs/core README. */
export function policyTable(): PolicyRow[] {
  return [
    { name: 'Recommended fee rate (wallet default)', constant: 'RECOMMENDED_FEE_RATE', koinu: RECOMMENDED_FEE_RATE, amount: fmt(RECOMMENDED_FEE_RATE, 'DOGE/kB'), source: 'src/policy/policy.h:23 RECOMMENDED_MIN_TX_FEE = COIN / 100; doc/fee-recommendation.md:17' },
    { name: 'Minimum relay fee rate', constant: 'MIN_RELAY_FEE_RATE', koinu: MIN_RELAY_FEE_RATE, amount: fmt(MIN_RELAY_FEE_RATE, 'DOGE/kB'), source: 'src/validation.h:59 DEFAULT_MIN_RELAY_TX_FEE; doc/fee-recommendation.md:46' },
    { name: 'Soft dust limit (relay adds this much fee per output below it)', constant: 'SOFT_DUST_LIMIT', koinu: SOFT_DUST_LIMIT, amount: fmt(SOFT_DUST_LIMIT, 'DOGE'), source: 'src/policy/policy.h:70 DEFAULT_DUST_LIMIT; src/dogecoin-fees.cpp:79-80, 97-107' },
    { name: 'Hard dust limit (outputs below it are non-standard)', constant: 'HARD_DUST_LIMIT', koinu: HARD_DUST_LIMIT, amount: fmt(HARD_DUST_LIMIT, 'DOGE'), source: 'src/policy/policy.h:81 DEFAULT_HARD_DUST_LIMIT; src/policy/policy.cpp:109-112' },
    { name: 'Wallet discard threshold (smaller change goes to the fee)', constant: 'DISCARD_THRESHOLD', koinu: DISCARD_THRESHOLD, amount: fmt(DISCARD_THRESHOLD, 'DOGE'), source: 'src/wallet/wallet.h:68 DEFAULT_DISCARD_THRESHOLD; src/wallet/wallet.cpp:2524, 2621-2628' },
    { name: 'Wallet target minimum change', constant: 'MIN_CHANGE', koinu: MIN_CHANGE, amount: fmt(MIN_CHANGE, 'DOGE'), source: 'src/wallet/wallet.cpp:2153-2156, src/wallet/wallet.h:109' },
    { name: 'Default absolute fee ceiling (-maxtxfee)', constant: 'DEFAULT_MAX_TX_FEE', koinu: DEFAULT_MAX_TX_FEE, amount: fmt(DEFAULT_MAX_TX_FEE, 'DOGE'), source: 'src/validation.h:62 DEFAULT_TRANSACTION_MAXFEE' },
    { name: 'Default relative fee guard', constant: 'DEFAULT_MAX_FEE_MULTIPLE', koinu: null, amount: `${DEFAULT_MAX_FEE_MULTIPLE} x expected fee (plus a leftover allowance)`, source: 'DogeJS policy, not in Dogecoin Core' },
    { name: '"High" fee rate warning', constant: 'HIGH_FEE_RATE', koinu: HIGH_FEE_RATE, amount: fmt(HIGH_FEE_RATE, 'DOGE/kB'), source: 'src/validation.h:68 HIGH_TX_FEE_PER_KB' },
    { name: 'Incremental relay fee (RBF, mempool)', constant: 'INCREMENTAL_RELAY_FEE_RATE', koinu: INCREMENTAL_RELAY_FEE_RATE, amount: fmt(INCREMENTAL_RELAY_FEE_RATE, 'DOGE/kB'), source: 'src/policy/policy.h:56' },
    { name: 'Wallet RBF increment', constant: 'WALLET_INCREMENTAL_RELAY_FEE_RATE', koinu: WALLET_INCREMENTAL_RELAY_FEE_RATE, amount: fmt(WALLET_INCREMENTAL_RELAY_FEE_RATE, 'DOGE/kB'), source: 'src/wallet/wallet.h:79' },
    { name: 'Max OP_RETURN script', constant: 'MAX_OP_RETURN_RELAY', koinu: null, amount: `${MAX_OP_RETURN_RELAY} bytes (80 data)`, source: 'src/script/standard.h:30' },
    { name: 'Max standard transaction', constant: 'MAX_STANDARD_TX_WEIGHT', koinu: null, amount: `${MAX_STANDARD_TX_WEIGHT} weight (under 100000 bytes)`, source: 'src/policy/policy.h:34' },
    { name: 'Bare multisig keys', constant: 'MAX_BARE_MULTISIG_KEYS', koinu: null, amount: String(MAX_BARE_MULTISIG_KEYS), source: 'src/policy/policy.cpp:45-47' },
    { name: 'P2SH redeem-script sigops', constant: 'MAX_P2SH_SIGOPS', koinu: null, amount: String(MAX_P2SH_SIGOPS), source: 'src/policy/policy.h:36' },
  ];
}

export const SOURCE_NOTE =
  'Dogecoin Core master, commit e7c9581519bea20a93d15b0e78b37e3e0905e589 (1.14.99), as cited in the @dogejs/core README. Node operators can change these defaults.';


/** The fee as a share of what you send, for a simple bar. */
export interface FeeBar {
  /** Widths in percent of the whole bar (they add up to 100). The fee is never drawn thinner than 1.5% so it stays visible. */
  amountWidth: number;
  feeWidth: number;
  /** The fee as a percent of the amount, with up to 4 decimals, for example "0.0226". */
  percentOfAmount: string;
  /** One plain sentence for the legend and for screen readers. */
  sentence: string;
}

/** Percent with 4 decimals from two koinu values, using bigint arithmetic only. */
export function percentText(part: bigint, whole: bigint): string {
  if (whole <= 0n) return '0';
  const scaled = (part * 1_000_000n) / whole; // percent x 10,000
  const intPart = scaled / 10_000n;
  const frac = (scaled % 10_000n).toString().padStart(4, '0').replace(/0+$/, '');
  return frac ? `${intPart}.${frac}` : `${intPart}`;
}

export function feeBar(feeKoinu: bigint, amountKoinu: bigint): FeeBar {
  const total = feeKoinu + amountKoinu;
  const pct = percentText(feeKoinu, amountKoinu);
  let feeWidth = total > 0n ? Number((feeKoinu * 10_000n) / total) / 100 : 0;
  if (feeKoinu > 0n && feeWidth < 1.5) feeWidth = 1.5;
  feeWidth = Math.min(100, feeWidth);
  const sentence =
    amountKoinu === 0n
      ? 'There is no amount to compare the fee with.'
      : feeKoinu > amountKoinu
        ? `The fee (${formatDoge(feeKoinu, { minDecimals: 2 })} DOGE) is larger than the amount (${formatDoge(amountKoinu, { minDecimals: 2 })} DOGE).`
        : `The fee is ${pct}% of the amount: ${formatDoge(feeKoinu, { minDecimals: 2 })} DOGE on top of ${formatDoge(amountKoinu, { minDecimals: 2 })} DOGE.`;
  return { amountWidth: Math.round((100 - feeWidth) * 100) / 100, feeWidth: Math.round(feeWidth * 100) / 100, percentOfAmount: pct, sentence };
}
