import { OPS, decompileScript, type ScriptChunk } from '@dogejs/core';
import { bytesToHex } from './hex.js';

const NAMES: Map<number, string> = (() => {
  const m = new Map<number, string>();
  // Prefer the canonical name when several share a value (OP_0 over OP_FALSE, OP_1 over OP_TRUE, OP_CHECKLOCKTIMEVERIFY over OP_NOP2).
  const skip = new Set(['OP_FALSE', 'OP_TRUE', 'OP_NOP2', 'OP_NOP3']);
  for (const [name, value] of Object.entries(OPS)) {
    if (skip.has(name)) continue;
    m.set(value as number, name);
  }
  return m;
})();

export function opcodeName(op: number): string {
  return NAMES.get(op) ?? `OP_UNKNOWN_0x${op.toString(16).padStart(2, '0')}`;
}

export function chunkToAsm(c: ScriptChunk): string {
  if (c.opcode >= 1 && c.opcode <= OPS.OP_PUSHDATA4 && c.data) return `<${bytesToHex(c.data)}>`;
  return opcodeName(c.opcode);
}

/** Readable script: opcode names, data pushes as <hex>. A broken script is shown as hex with a marker. */
export function scriptToAsm(script: Uint8Array): string {
  if (script.length === 0) return '(empty)';
  try {
    return decompileScript(script).map(chunkToAsm).join(' ');
  } catch {
    return `(unparseable script, truncated push) ${bytesToHex(script)}`;
  }
}

/** Pushed data items in order, or null if the script is not made only of pushes (or is truncated). */
export function pushItems(script: Uint8Array): Uint8Array[] | null {
  let chunks: ScriptChunk[];
  try {
    chunks = decompileScript(script);
  } catch {
    return null;
  }
  const items: Uint8Array[] = [];
  for (const c of chunks) {
    if (c.opcode === OPS.OP_0) items.push(new Uint8Array(0));
    else if (c.opcode === OPS.OP_1NEGATE) items.push(Uint8Array.of(0x81));
    else if (c.opcode >= OPS.OP_1 && c.opcode <= OPS.OP_16) items.push(Uint8Array.of(c.opcode - OPS.OP_1 + 1));
    else if (c.opcode <= OPS.OP_PUSHDATA4 && c.data) items.push(c.data);
    else return null;
  }
  return items;
}

/** UTF-8 text if the bytes are valid UTF-8 without control characters, otherwise null. */
export function printableUtf8(bytes: Uint8Array): string | null {
  if (bytes.length === 0) return null;
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
  // allow tab, newline, carriage return; reject other C0/C1 controls and the replacement character
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f�]/.test(text)) return null;
  return text;
}
