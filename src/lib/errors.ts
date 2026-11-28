import { DogeError, type DogeErrorCode } from '@dogejs/core';
import { ToolError } from './hex.js';

/** Plain-language titles for the error codes of @dogejs/core. */
const TITLES: Record<DogeErrorCode, string> = {
  INVALID_ENCODING: 'Not a valid encoding',
  INVALID_CHECKSUM: 'Checksum does not match (a character is probably mistyped)',
  INVALID_LENGTH: 'Wrong length',
  INVALID_VERSION: 'Unknown version byte (not a Dogecoin address or key for this network)',
  WRONG_NETWORK: 'This belongs to a different network than the one selected',
  INVALID_PRIVATE_KEY: 'Not a usable key',
  INVALID_PUBLIC_KEY: 'Not a valid public key',
  INVALID_AMOUNT: 'Invalid amount',
  INVALID_MNEMONIC: 'Invalid recovery phrase',
  INVALID_PATH: 'Invalid derivation path',
  INVALID_EXTENDED_KEY: 'Invalid extended key',
  INVALID_SIGNATURE: 'Invalid signature',
  INVALID_ARGUMENT: 'Invalid input',
  INVALID_SCRIPT: 'Unsupported or invalid script',
  INVALID_TRANSACTION: 'Not a valid transaction',
  NON_STANDARD: 'A default Dogecoin node would not relay this',
  INSUFFICIENT_FUNDS: 'Not enough funds in the listed inputs',
  DUST_OUTPUT: 'Output is too small (dust)',
  FEE_TOO_HIGH: 'The fee is suspiciously high, so the builder refused it',
  FEE_TOO_LOW: 'The fee rate is below what nodes relay',
  DUPLICATE_INPUT: 'The same coin is listed twice',
  UTXO_MISMATCH: 'The previous transaction does not match the coin you described',
  UTXO_UNVERIFIED: 'This coin has no previous transaction, so its value cannot be checked',
  FILE_TOO_LARGE: 'The file is too large to open here',
  FILE_SYNTAX: 'The file is not valid DogeJS JSON',
  FILE_FORMAT: 'This is not a DogeJS file of the kind this page expects',
  FILE_VERSION: 'This file version is not supported',
  FILE_SCHEMA: 'The file has a missing, unknown or malformed field',
  FILE_CHECKSUM: 'The checksum does not match: the file was changed or damaged',
  FILE_MISMATCH: 'The file contradicts itself',
  PSBT_FORMAT: 'This is not a PSBT',
  PSBT_TOO_LARGE: 'The PSBT is too large to open here',
  PSBT_MALFORMED: 'The PSBT is damaged or cut off',
  PSBT_DUPLICATE_KEY: 'The PSBT lists the same field twice',
  PSBT_INVALID_KEY: 'The PSBT has a malformed field',
  PSBT_INVALID_VALUE: 'The PSBT has a field with a bad value',
  PSBT_UNSIGNED_TX: 'The transaction inside the PSBT is missing or not unsigned',
  PSBT_WITNESS: 'This PSBT is for SegWit, which Dogecoin does not have',
  PSBT_VERSION: 'This PSBT version is not supported',
  PSBT_MISMATCH: 'The PSBT contradicts itself or the other PSBT',
  PSBT_SIGHASH: 'The PSBT asks for a signature type this tool does not accept',
  PSBT_INCOMPLETE: 'The PSBT is not fully signed yet',
};

/** What to do about it, for the codes where a hint helps. */
const HINTS: Partial<Record<DogeErrorCode, string>> = {
  INSUFFICIENT_FUNDS: 'Add another coin, lower an amount, or lower the fee rate.',
  DUST_OUTPUT: 'Dogecoin nodes treat very small outputs as spam. Send at least 0.01 DOGE per output, or remove this one.',
  FEE_TOO_HIGH: 'This guard exists to stop a typo from burning coins. Check the amounts and the fee rate.',
  FEE_TOO_LOW: 'Raise the fee rate to at least 0.001 DOGE per kB (0.01 is the usual default).',
  DUPLICATE_INPUT: 'Remove one of the two identical rows.',
  WRONG_NETWORK: 'Switch the network setting, or use an address from the selected network.',
  UTXO_MISMATCH: 'Check that the previous transaction is the one that created this coin and that the output number is right.',
  UTXO_UNVERIFIED: 'Paste the full previous transaction hex so the amount can be verified, or turn off "Require previous transactions".',
  INVALID_CHECKSUM: 'Copy the text again from the source, character by character.',
  FILE_CHECKSUM: 'Do not use this file. Ask the sender for a fresh copy.',
  FILE_MISMATCH: 'Do not use this file. Ask the sender for a fresh copy.',
  PSBT_WITNESS: 'It was probably made by a Bitcoin wallet. Make the PSBT with a Dogecoin wallet or with DogeJS.',
  PSBT_MALFORMED: 'Copy the whole PSBT again: base64 text must not be cut or wrapped mid-character.',
  PSBT_MISMATCH: 'Do not use this PSBT. Ask the sender for a fresh copy.',
};

export function titleFor(code: DogeErrorCode): string {
  return TITLES[code];
}

/**
 * One displayable sentence group for any thrown value:
 * "<Title> (CODE). <core detail> <hint>".
 */
export function friendlyError(e: unknown): string {
  if (e instanceof ToolError) return e.message;
  if (e instanceof DogeError) {
    const hint = HINTS[e.code];
    const path = (e as { path?: unknown }).path;
    const where = typeof path === 'string' && path !== '' ? ` (at ${path})` : '';
    return `${TITLES[e.code]} (${e.code}). ${e.message}${where}${hint ? ' ' + hint : ''}`;
  }
  if (e instanceof Error) return e.message;
  return 'Something went wrong.';
}

export function errorCode(e: unknown): string | undefined {
  return e instanceof DogeError ? e.code : undefined;
}
