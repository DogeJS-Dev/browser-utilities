/**
 * PSBT (BIP174, version 0) for the tool pages, on top of `@dogejs/core/psbt`. Pure functions, no DOM.
 * A PSBT is opened into the same model as a DogeJS transaction file whenever every input value is known,
 * so the pages show it, check its fee and track its signatures exactly as they do for a file.
 */
import {
  addMultisigDescriptorToPsbt,
  decodePsbt,
  encodeTransaction,
  getNetwork,
  getTxid,
  inspectPsbt,
  isPsbtText,
  psbtNetwork,
  psbtToBase64,
  psbtToTxFile,
  txFileToPsbt,
  type MultisigDescriptor,
  type NetworkName,
  type Psbt,
  type PsbtSummary,
  type TxFile,
} from '@dogejs/core';
import { friendlyError } from './errors.js';
import { checksumResult, type OpenedTxFile } from './files.js';
import { ToolError } from './hex.js';

/** True for pasted or opened text that is a PSBT in base64 ("cHNidP8...") or hex ("70736274ff..."). */
export const looksLikePsbt = (text: string): boolean => isPsbtText(text);

export interface OpenedPsbt {
  psbt: Psbt;
  summary: PsbtSummary;
  /** The network the PSBT states in its DogeJS record, or null (a PSBT from another wallet). */
  statedNetwork: NetworkName | null;
  /** The PSBT as a transaction file (same checks and display), when every input value is known. */
  opened: OpenedTxFile | null;
  /** Why `opened` is null. */
  problem?: string;
  /** What a DogeJS file cannot hold (derivations, unknown fields), left out of `opened`. */
  dropped: readonly string[];
}

/**
 * Opens a PSBT. `network` is used when the PSBT does not state one; a PSBT that states another network
 * is refused. SegWit PSBTs are refused (Dogecoin has no SegWit). Throws a ToolError with a friendly message.
 */
export function openPsbt(text: string, network: NetworkName): OpenedPsbt {
  if (text.length > 20_000_000) throw new ToolError('This PSBT is larger than the 10 MB this page opens.');
  let psbt: Psbt;
  try {
    psbt = decodePsbt(text);
  } catch (e) {
    throw new ToolError(friendlyError(e));
  }
  const stated = psbtNetwork(psbt)?.name ?? null;
  const net = getNetwork(stated ?? network);
  const summary = inspectPsbt(psbt, { network: net });
  try {
    const { file, dropped } = psbtToTxFile(psbt, { network: net });
    return {
      psbt,
      summary,
      statedNetwork: stated,
      opened: { file, formatLabel: 'PSBT (BIP174) version 0', legacy: false, checksum: { status: 'none', text: 'A PSBT has no checksum: check every output and the fee below before you sign.' } },
      dropped,
    };
  } catch (e) {
    return { psbt, summary, statedNetwork: stated, opened: null, problem: friendlyError(e), dropped: [] };
  }
}

/** The base64 PSBT of a transaction file (lossless: DogeJS records carry what PSBT has no field for). */
export function psbtTextOf(file: TxFile, descriptors: readonly MultisigDescriptor[] = []): string {
  let p = txFileToPsbt(file, { descriptors });
  for (const d of descriptors) if (d.network.name === file.network.name) p = addMultisigDescriptorToPsbt(p, d);
  return psbtToBase64(p) + '\n';
}

/** A short, stable file name for a PSBT (text, base64). */
export function psbtFileName(file: TxFile): string {
  const id = getTxid(encodeTransaction(file.unsignedTx)).slice(0, 8);
  return `dogejs-${file.network.name}-${id}-${file.state}.psbt.txt`;
}

/** Re-exported for checks. */
export { checksumResult };
