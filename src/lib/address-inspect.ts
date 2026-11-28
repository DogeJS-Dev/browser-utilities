import {
  DogeError,
  addressToScript,
  convertPublicKey,
  decodeAddress,
  getNetwork,
  hash160,
  isValidPublicKey,
  p2pkhAddress,
  recoverMessageSigner,
  verifyMessage,
  mainnet,
  testnet,
  regtest,
  type NetworkName,
} from '@dogejs/core';
import { friendlyError } from './errors.js';
import { ToolError, bytesToHex, cleanHex, parseHex } from './hex.js';
import { scriptToAsm } from './script-asm.js';
import { SECRET_WARNING, detectSecret } from './secrets.js';

export type AddressInspection =
  | {
      ok: true;
      address: string;
      type: 'p2pkh' | 'p2sh';
      typeLabel: string;
      networks: NetworkName[];
      versionByte: number;
      hash160: string;
      scriptPubKeyHex: string;
      scriptPubKeyAsm: string;
      notes: string[];
    }
  | { ok: false; secret: boolean; reason: string };

export function inspectAddress(raw: string): AddressInspection {
  const address = raw.trim();
  if (address === '') return { ok: false, secret: false, reason: 'Paste an address first.' };
  if (detectSecret(address)) return { ok: false, secret: true, reason: SECRET_WARNING };
  if (/\s/.test(address)) return { ok: false, secret: false, reason: 'An address has no spaces. Paste one address only.' };
  try {
    const d = decodeAddress(address);
    const net = d.network;
    const script = addressToScript(address, net);
    const versionByte = d.type === 'p2pkh' ? net.pubKeyHash : net.scriptHash;
    const networks = d.networks.map((n) => n.name);
    const notes: string[] = [];
    if (networks.length > 1) {
      notes.push('Testnet and regtest share the same P2SH prefix, so a P2SH address from either network looks identical. Check which network you mean before sending.');
    }
    if (networks[0] !== 'mainnet') notes.push('This is not a mainnet address: coins on it have no real value, and mainnet coins sent to it would be lost.');
    return {
      ok: true,
      address,
      type: d.type,
      typeLabel:
        d.type === 'p2pkh'
          ? 'P2PKH: pays to the hash of a public key (an ordinary wallet address)'
          : 'P2SH: pays to the hash of a script (for example a multisig wallet)',
      networks,
      versionByte,
      hash160: bytesToHex(d.hash),
      scriptPubKeyHex: bytesToHex(script),
      scriptPubKeyAsm: scriptToAsm(script),
      notes,
    };
  } catch (e) {
    let reason = friendlyError(e);
    if (e instanceof DogeError && e.code === 'INVALID_VERSION') {
      reason += ' If this came from another coin, it will not work here.';
    }
    if (/^(bc1|ltc1|tb1)/i.test(address)) reason = 'This is a Bitcoin or Litecoin SegWit (bech32) address. Dogecoin has no SegWit addresses.';
    else if (/^0x[0-9a-fA-F]{40}$/.test(address)) reason = 'This is an Ethereum-style address, not a Dogecoin address.';
    else if (/^[0-9a-fA-F]{64}$/.test(address)) reason = 'This is 64 hex digits (32 bytes): a transaction id or a raw key, not an address. If it is a transaction id, use the transaction decoder with the raw transaction.';
    else if (/^[0-9a-fA-F]{66}$|^[0-9a-fA-F]{130}$/.test(address)) reason = 'This looks like a public key, not an address. Use the public key box below.';
    return { ok: false, secret: false, reason };
  }
}

export interface KeyForm {
  label: string;
  publicKeyHex: string;
  hash160: string;
  addresses: Record<NetworkName, string>;
}

export type PublicKeyInspection =
  | { ok: true; compressed: boolean; forms: KeyForm[]; notes: string[] }
  | { ok: false; secret: boolean; reason: string };

export function inspectPublicKey(raw: string): PublicKeyInspection {
  const text = raw.trim();
  if (text === '') return { ok: false, secret: false, reason: 'Paste a public key first.' };
  if (detectSecret(text)) return { ok: false, secret: true, reason: SECRET_WARNING };
  let bytes: Uint8Array;
  try {
    bytes = parseHex(text, 'The public key');
  } catch (e) {
    if (e instanceof ToolError) {
      const base58ish = /^[1-9A-HJ-NP-Za-km-z]{25,40}$/.test(text);
      return {
        ok: false,
        secret: false,
        reason: base58ish ? 'That looks like an address, not a public key. Use the address box above.' : e.message,
      };
    }
    throw e;
  }
  if (bytes.length !== 33 && bytes.length !== 65) {
    return {
      ok: false,
      secret: false,
      reason: `A public key is 33 bytes (66 hex digits, compressed) or 65 bytes (130 hex digits, uncompressed). This is ${bytes.length} bytes.${bytes.length === 32 ? ' 32 bytes could be a private key: never paste one here.' : ''}`,
    };
  }
  if (!isValidPublicKey(bytes)) {
    return { ok: false, secret: false, reason: 'These bytes are not a valid secp256k1 public key (wrong prefix byte, or the point is not on the curve).' };
  }
  const make = (label: string, key: Uint8Array): KeyForm => ({
    label,
    publicKeyHex: bytesToHex(key),
    hash160: bytesToHex(hash160(key)),
    addresses: {
      mainnet: p2pkhAddress(key, mainnet),
      testnet: p2pkhAddress(key, testnet),
      regtest: p2pkhAddress(key, regtest),
    },
  });
  const compressed = bytes.length === 33;
  const forms = [make('Compressed (33 bytes)', convertPublicKey(bytes, true)), make('Uncompressed (65 bytes)', convertPublicKey(bytes, false))];
  const notes = [
    `You pasted the ${compressed ? 'compressed' : 'uncompressed'} form. The same key gives two different addresses, one per form. Modern wallets use the compressed form; use the address your wallet shows.`,
    'A single public key gives P2PKH addresses only. A P2SH (multisig) address needs the multisig tool.',
  ];
  return { ok: true, compressed, forms: compressed ? forms : [forms[1] as KeyForm, forms[0] as KeyForm], notes };
}

export type MessageVerification =
  | { status: 'valid'; address: string; network: NetworkName }
  | { status: 'invalid'; address: string; recoveredAddress: string | null; explanation: string }
  | { status: 'error'; reason: string };

export function verifyMessageInputs(addressRaw: string, message: string, signatureRaw: string): MessageVerification {
  const address = addressRaw.trim();
  const signature = signatureRaw.replace(/\s+/g, '');
  if (address === '') return { status: 'error', reason: 'Enter the address that is said to have signed.' };
  if (detectSecret(address)) return { status: 'error', reason: SECRET_WARNING };
  if (message.length === 0) return { status: 'error', reason: 'Enter the message. It must match exactly, character for character.' };
  if (signature === '') return { status: 'error', reason: 'Enter the signature (base64 text of 88 characters, as made by signmessage).' };
  let dec;
  try {
    dec = decodeAddress(address);
  } catch (e) {
    return { status: 'error', reason: friendlyError(e) };
  }
  if (dec.type !== 'p2pkh') {
    return {
      status: 'error',
      reason: 'Message signatures (as made by Dogecoin Core signmessage) only work with ordinary P2PKH addresses, not with P2SH (multisig) addresses.',
    };
  }
  const net = getNetwork(dec.network.name);
  if (verifyMessage(message, address, signature, net)) return { status: 'valid', address, network: net.name };
  // Why not? Say who did sign, if the signature is well-formed.
  let recovered: string | null = null;
  let explanation: string;
  try {
    recovered = recoverMessageSigner(message, signature, net).address;
    explanation = `The signature is well-formed, but it was made by a different key: it matches ${recovered}, not ${address}. Either the message differs from what was signed, or someone else signed it.`;
  } catch (e) {
    explanation = `The signature is malformed or cannot be read: ${friendlyError(e)}`;
  }
  if (recovered !== null) {
    const variants = [message.replace(/\r\n/g, '\n'), message.trimEnd(), message.replace(/\r\n/g, '\n').trimEnd(), message + '\n'];
    for (const v of variants) {
      if (v !== message && verifyMessage(v, address, signature, net)) {
        explanation += ' Hint: the signature DOES verify if the message has different line endings or trailing whitespace. Spaces and newlines count.';
        break;
      }
    }
  }
  return { status: 'invalid', address, recoveredAddress: recovered, explanation };
}

export { cleanHex };
