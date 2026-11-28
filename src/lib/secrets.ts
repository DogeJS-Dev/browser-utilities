import { decodeWif, englishWordlist, validateMnemonic } from '@dogejs/core';

export type SecretKind = 'wif' | 'extended-private-key' | 'recovery-phrase';

let words: Set<string> | null = null;
function wordSet(): Set<string> {
  if (!words) words = new Set(englishWordlist);
  return words;
}

/**
 * Recognises text that is almost certainly a secret: a WIF private key, an extended private key
 * or a BIP39 recovery phrase. The tool pages have no field for these, so when a person pastes one
 * by mistake the page clears it and warns instead of processing it.
 *
 * `strict` (for free-text fields such as a message) only flags a recovery phrase whose checksum
 * is valid, to avoid false alarms on ordinary sentences.
 */
export function detectSecret(text: string, strict = false): SecretKind | null {
  const t = text.trim();
  if (t.length === 0) return null;
  if (/^[1-9A-HJ-NP-Za-km-z]{51,52}$/.test(t)) {
    try {
      decodeWif(t);
      return 'wif';
    } catch {
      /* not a WIF */
    }
  }
  if (/^(dgpv|tprv|xprv|yprv|zprv)[1-9A-HJ-NP-Za-km-z]{100,}$/.test(t)) return 'extended-private-key';
  const parts = t.toLowerCase().split(/\s+/);
  if ([12, 15, 18, 21, 24].includes(parts.length)) {
    if (strict) {
      try {
        if (validateMnemonic(parts.join(' '))) return 'recovery-phrase';
      } catch {
        /* ignore */
      }
    } else if (parts.every((w) => wordSet().has(w))) {
      return 'recovery-phrase';
    }
  }
  return null;
}

/** Like detectSecret, but also looks at each separate word or line, so one secret hidden in a list is found. */
export function findSecret(text: string, strict = false): SecretKind | null {
  const whole = detectSecret(text, strict);
  if (whole) return whole;
  for (const token of text.split(/[\s,;]+/)) {
    const k = detectSecret(token, strict);
    if (k) return k;
  }
  return null;
}

export const SECRET_WARNING =
  'That looks like a private key or recovery phrase, so it was cleared and not processed. This page never needs one. If you pasted it anywhere else, treat it as exposed.';
