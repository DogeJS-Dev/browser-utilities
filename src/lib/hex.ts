/** Strict hex helpers shared by every tool. Pure functions, no DOM. */

/** A problem with what the user typed, already worded for display. */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolError';
  }
}

const HEX_CHARS = /^[0-9a-fA-F]*$/;

export function bytesToHex(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += b.toString(16).padStart(2, '0');
  return s;
}

/** Removes whitespace and one optional 0x prefix. Does not validate. */
export function cleanHex(input: string): string {
  let s = input.replace(/\s+/g, '');
  if (/^0x/i.test(s)) s = s.slice(2);
  return s;
}

/**
 * Parses hex text strictly: whitespace and a 0x prefix are ignored, everything else
 * must be pairs of hex digits. `what` names the field in error messages.
 */
export function parseHex(input: string, what: string): Uint8Array {
  const s = cleanHex(input);
  if (s.length === 0) throw new ToolError(`${what} is empty.`);
  if (!HEX_CHARS.test(s)) {
    const i = s.search(/[^0-9a-fA-F]/);
    const ch = s[i] as string;
    throw new ToolError(`${what} is not hexadecimal: character "${ch}" at position ${i + 1} is not 0-9 or a-f.`);
  }
  if (s.length % 2 !== 0) {
    throw new ToolError(`${what} has an odd number of hex digits (${s.length}). Every byte needs two digits, so a digit was lost or added.`);
  }
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Splits pasted text into hex blobs: one per non-empty line (a line may be wrapped with spaces). */
export function splitBlobs(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}

/** A problem with a hex field as the person types (null when it is fine so far). `what` names the field. */
export function hexFieldProblem(text: string, what: string, perLine = false): string | null {
  const parts = perLine ? splitBlobs(text) : [text];
  if (text.trim() === '') return null;
  for (let i = 0; i < parts.length; i++) {
    try {
      parseHex(parts[i] as string, perLine && parts.length > 1 ? `${what} (line ${i + 1})` : what);
    } catch (e) {
      return e instanceof ToolError ? e.message : 'This is not valid hex.';
    }
  }
  return null;
}
