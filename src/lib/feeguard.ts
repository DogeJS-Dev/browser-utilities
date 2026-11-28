/**
 * The fee guard result as a pass/fail panel, from core's `checkTransactionFee`.
 * Pure logic: the DOM part is in ui/feeguard-panel.ts.
 */
import { checkTransactionFee, formatDoge, type FeeCheckOptions, type FeeCheckPrevout, type FeeCheckResult, type Transaction } from '@dogejs/core';
import { friendlyError } from './errors.js';

export type GuardId = 'funds' | 'absolute' | 'relative' | 'relay';

export interface GuardRow {
  id: GuardId;
  title: string;
  ok: boolean;
  /** One plain sentence: what was checked, with the numbers. */
  detail: string;
}

export interface FeeGuardPanel {
  available: true;
  ok: boolean;
  headline: string;
  rows: GuardRow[];
  /** Number lines for the panel: label, DOGE text. */
  figures: { label: string; value: string }[];
  sizeIsEstimate: boolean;
  result: FeeCheckResult;
}

export interface FeeGuardUnavailable {
  available: false;
  reason: string;
}

const d = (v: bigint): string => `${formatDoge(v, { minDecimals: 2 })} DOGE`;

const TITLES: Record<GuardId, string> = {
  funds: 'Inputs cover the outputs',
  absolute: 'Fee below the absolute ceiling',
  relative: 'Fee in proportion to the size',
  relay: 'Fee at least the relay minimum',
};

export function feeGuardPanel(r: FeeCheckResult): FeeGuardPanel {
  const failed = (id: GuardId): string | undefined => r.failures.find((f) => f.guard === id)?.message;
  const detail = (id: GuardId): string => {
    const f = failed(id);
    if (f) return f;
    switch (id) {
      case 'funds':
        return `Inputs ${d(r.inputTotal)} are at least the outputs ${d(r.outputTotal)}.`;
      case 'absolute':
        return `The fee ${d(r.fee)} is at most ${d(r.maxFee)}.`;
      case 'relative':
        return r.relativeLimit === null ? 'This guard is switched off.' : `The fee ${d(r.fee)} is at most ${d(r.relativeLimit)} (a multiple of the expected ${d(r.expectedFee)}).`;
      case 'relay':
        return `The fee ${d(r.fee)} is at least ${d(r.minRelayFee)}, which a default node asks for at this size.`;
    }
  };
  const rows: GuardRow[] = (['funds', 'absolute', 'relative', 'relay'] as const).map((id) => ({ id, title: TITLES[id], ok: failed(id) === undefined, detail: detail(id) }));
  return {
    available: true,
    ok: r.ok,
    headline: r.ok ? 'Fee guard: pass. The fee looks sane.' : `Fee guard: FAIL. ${r.failures.length === 1 ? 'One check' : `${r.failures.length} checks`} did not pass. Do not sign or send this until you know why.`,
    rows,
    figures: [
      { label: 'Fee', value: d(r.fee) },
      { label: r.sizeIsEstimate ? 'Size once signed (estimate)' : 'Size', value: `${r.size} bytes` },
      { label: 'Effective rate', value: `${formatDoge(r.feeRate, { minDecimals: 2 })} DOGE per kB` },
      { label: 'Expected fee', value: d(r.expectedFee) },
    ],
    sizeIsEstimate: r.sizeIsEstimate,
    result: r,
  };
}

/** Runs core's check and shapes it for display. Never throws. */
export function runFeeGuard(tx: Transaction | Uint8Array | string, prevouts: readonly FeeCheckPrevout[], options: FeeCheckOptions = {}): FeeGuardPanel | FeeGuardUnavailable {
  try {
    return feeGuardPanel(checkTransactionFee(tx, prevouts, options));
  } catch (e) {
    return { available: false, reason: friendlyError(e) };
  }
}
