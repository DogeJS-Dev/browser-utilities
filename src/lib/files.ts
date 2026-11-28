/**
 * Shared DogeJS file formats (core's `@dogejs/core/txfile`): read every older format core reads,
 * always write version 2. Pure functions, no DOM.
 */
import {
  encodeTransaction,
  getNetwork,
  getTxid,
  parseMultisigDescriptor,
  parseTxFile,
  serializeMultisigDescriptor,
  serializeTxFile,
  type MultisigDescriptor,
  type NetworkName,
  type TxFile,
} from '@dogejs/core';
import { friendlyError } from './errors.js';
import { ToolError } from './hex.js';

export type FileKind = 'tx' | 'multisig' | 'unknown';

export interface Sniffed {
  kind: FileKind;
  format?: string;
  version?: number;
}

/** Biggest file these pages open (core's own limit for a transaction file is 16,000,000 characters). */
export const MAX_FILE_CHARS = 16_000_000;

const TX_FORMATS = new Set(['dogejs-tx', 'dogejs-unsigned-tx']);
const MULTISIG_FORMATS = new Set(['dogejs-multisig', 'dogejs-multisig-descriptor']);

/** Looks only at `format` and `version` to decide which reader to use. Never throws. */
export function sniffFile(text: string): Sniffed {
  const t = text.replace(/^﻿/, '').trim();
  if (!t.startsWith('{') || t.length > MAX_FILE_CHARS) return { kind: 'unknown' };
  try {
    const o = JSON.parse(t) as unknown;
    if (typeof o !== 'object' || o === null || Array.isArray(o)) return { kind: 'unknown' };
    const format = (o as Record<string, unknown>).format;
    const version = (o as Record<string, unknown>).version;
    if (typeof format !== 'string') return { kind: 'unknown' };
    const base = { format, ...(typeof version === 'number' ? { version } : {}) };
    if (TX_FORMATS.has(format)) return { kind: 'tx', ...base };
    if (MULTISIG_FORMATS.has(format)) return { kind: 'multisig', ...base };
    return { kind: 'unknown', ...base };
  } catch {
    return { kind: 'unknown' };
  }
}

/** How the checksum of a file turned out, for display. */
export interface ChecksumResult {
  status: 'verified' | 'none' | 'failed';
  text: string;
}

export interface OpenedTxFile {
  file: TxFile;
  /** Name of the format as written in the file. */
  formatLabel: string;
  /** True when the file is not version 2 (it will be saved as version 2). */
  legacy: boolean;
  checksum: ChecksumResult;
}

export function formatLabel(source: { format: string; version: number }): string {
  return `${source.format} version ${source.version}`;
}

export function checksumResult(source: TxFile['source'] | MultisigDescriptor['source']): ChecksumResult {
  return source.checksummed
    ? { status: 'verified', text: 'Checksum verified: the file has not been changed since it was written.' }
    : { status: 'none', text: 'This older format has no checksum, so nothing proves it was not changed. Check the outputs yourself.' };
}

/** The checksum line when a file's checksum did not match. */
export const CHECKSUM_FAILED: ChecksumResult = { status: 'failed', text: 'The checksum does not match. The file was changed or damaged. Do not use it.' };

export interface ReadTxOptions {
  /** Refuse files for another network (WRONG_NETWORK). */
  network?: NetworkName;
  requirePrevTx?: boolean;
}

/** Reads a transaction file in any format core knows. Throws a ToolError with a friendly message. */
export function openTxFile(text: string, options: ReadTxOptions = {}): OpenedTxFile {
  if (text.length > MAX_FILE_CHARS) throw new ToolError('This file is larger than 16 MB. It is not a DogeJS transaction file.');
  try {
    const file = parseTxFile(text, {
      ...(options.network ? { network: getNetwork(options.network) } : {}),
      ...(options.requirePrevTx ? { requirePrevTx: true } : {}),
    });
    return { file, formatLabel: formatLabel(file.source), legacy: file.source.version !== 2 || file.source.format !== 'dogejs-tx', checksum: checksumResult(file.source) };
  } catch (e) {
    throw new ToolError(friendlyError(e));
  }
}

export interface OpenedDescriptor {
  descriptor: MultisigDescriptor;
  formatLabel: string;
  legacy: boolean;
  checksum: ChecksumResult;
}

export function openDescriptor(text: string, options: { network?: NetworkName } = {}): OpenedDescriptor {
  if (text.length > MAX_FILE_CHARS) throw new ToolError('This file is too large to be a multisig descriptor.');
  try {
    const descriptor = parseMultisigDescriptor(text, options.network ? { network: getNetwork(options.network) } : {});
    return { descriptor, formatLabel: formatLabel(descriptor.source), legacy: descriptor.source.version !== 2 || descriptor.source.format !== 'dogejs-multisig', checksum: checksumResult(descriptor.source) };
  } catch (e) {
    throw new ToolError(friendlyError(e));
  }
}

/** The text to save: always version 2. */
export function txFileText(file: TxFile): string {
  return serializeTxFile(file);
}

export function descriptorText(d: MultisigDescriptor): string {
  return serializeMultisigDescriptor(d);
}

/** A short, stable file name for a transaction file. */
export function txFileName(file: TxFile): string {
  const id = getTxid(encodeTransaction(file.unsignedTx)).slice(0, 8);
  return `dogejs-tx-${file.network.name}-${id}-${file.state}.json`;
}

export function descriptorFileName(d: MultisigDescriptor): string {
  return `dogejs-multisig-${d.m}-of-${d.n}-${d.network.name}.json`;
}
