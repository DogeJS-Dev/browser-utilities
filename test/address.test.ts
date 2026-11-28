import { describe, expect, it } from 'vitest';
import { inspectAddress, inspectPublicKey, verifyMessageInputs } from '../src/lib/address-inspect.js';
import { detectSecret } from '../src/lib/secrets.js';
import { makeFixtures, hex } from './fixtures.js';
import { mainnet, p2pkhAddress, generateMnemonic, encodeWif, testnet, HDNode } from '@dogejs/core';

const f = makeFixtures();

describe('inspectAddress', () => {
  it('testnet P2PKH', () => {
    const r = inspectAddress(f.addr.A);
    expect(r).toMatchObject({ ok: true, type: 'p2pkh', networks: ['testnet'], versionByte: 113 });
    if (r.ok) {
      expect(r.hash160).toMatch(/^[0-9a-f]{40}$/);
      expect(r.scriptPubKeyAsm).toMatch(/^OP_DUP OP_HASH160 <[0-9a-f]{40}> OP_EQUALVERIFY OP_CHECKSIG$/);
    }
  });
  it('mainnet P2PKH from the same key has the same hash160', () => {
    const m = inspectAddress(p2pkhAddress(f.pubs.A, mainnet));
    const t = inspectAddress(f.addr.A);
    expect(m).toMatchObject({ ok: true, networks: ['mainnet'], versionByte: 30 });
    if (m.ok && t.ok) expect(m.hash160).toBe(t.hash160);
  });
  it('P2SH on testnet is shared with regtest', () => {
    const r = inspectAddress(f.msAddress);
    expect(r).toMatchObject({ ok: true, type: 'p2sh', networks: ['testnet', 'regtest'] });
    if (r.ok) expect(r.notes.join(' ')).toMatch(/regtest/);
  });
  it('bad checksum', () => {
    const bad = f.addr.A.slice(0, -1) + (f.addr.A.endsWith('h') ? 'i' : 'h');
    const r = inspectAddress(bad);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/INVALID_CHECKSUM/);
  });
  it('rejects bitcoin bech32, ethereum, txid-like and public-key-like input with specific words', () => {
    const reason = (s: string) => {
      const r = inspectAddress(s);
      return r.ok ? '' : r.reason;
    };
    expect(reason('bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq')).toMatch(/SegWit/);
    expect(reason('0x' + 'ab'.repeat(20))).toMatch(/Ethereum/);
    expect(reason('ab'.repeat(32))).toMatch(/transaction id/);
    expect(reason(hex(f.pubs.A))).toMatch(/public key/);
    expect(reason('')).toMatch(/Paste/);
    expect(reason('D 123')).toMatch(/no spaces/);
  });
  it('refuses and flags a pasted WIF', () => {
    const r = inspectAddress(f.wif.A);
    expect(r).toMatchObject({ ok: false, secret: true });
  });
});

describe('inspectPublicKey', () => {
  it('compressed key gives both forms and addresses for the networks', () => {
    const r = inspectPublicKey(hex(f.pubs.A));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.compressed).toBe(true);
      expect(r.forms).toHaveLength(2);
      expect(r.forms[0]!.addresses.testnet).toBe(f.addr.A);
      expect(r.forms[0]!.addresses.mainnet).toBe(p2pkhAddress(f.pubs.A, mainnet));
      expect(r.forms[0]!.addresses.regtest).toMatch(/^[mn]/);
      expect(r.forms[1]!.publicKeyHex).toHaveLength(130);
      expect(r.forms[1]!.addresses.mainnet).not.toBe(r.forms[0]!.addresses.mainnet);
    }
  });
  it('uncompressed key lists its own form first', () => {
    const first = inspectPublicKey(hex(f.pubs.A));
    if (!first.ok) throw new Error();
    const r = inspectPublicKey(first.forms[1]!.publicKeyHex);
    expect(r.ok && r.compressed).toBe(false);
    if (r.ok) expect(r.forms[0]!.label).toMatch(/Uncompressed/);
  });
  it('errors: wrong length, 32 bytes, not on curve, address, non-hex', () => {
    const reason = (s: string) => {
      const r = inspectPublicKey(s);
      return r.ok ? '' : r.reason;
    };
    expect(reason('02' + '00'.repeat(10))).toMatch(/11 bytes/);
    expect(reason('ab'.repeat(32))).toMatch(/private key/);
    expect(reason('05' + 'ab'.repeat(32))).toMatch(/not a valid/);
    expect(reason(f.addr.A)).toMatch(/address, not a public key/);
    expect(reason('xyz')).toMatch(/not hexadecimal/);
  });
});

describe('verifyMessageInputs', () => {
  it('valid signature', () => {
    expect(verifyMessageInputs(f.addr.A, f.message, f.messageSignature)).toMatchObject({ status: 'valid', network: 'testnet' });
  });
  it('tolerates whitespace inside the pasted signature', () => {
    const wrapped = f.messageSignature.replace(/(.{20})/g, '$1\n');
    expect(verifyMessageInputs(f.addr.A, f.message, wrapped).status).toBe('valid');
  });
  it('wrong message: says who did sign', () => {
    const r = verifyMessageInputs(f.addr.A, f.message + '!', f.messageSignature);
    expect(r.status).toBe('invalid');
    if (r.status === 'invalid') {
      expect(r.recoveredAddress).toMatch(/^n/);
      expect(r.explanation).toMatch(/different key/);
    }
  });
  it('wrong address', () => {
    const r = verifyMessageInputs(f.addr.B, f.message, f.messageSignature);
    expect(r.status).toBe('invalid');
    if (r.status === 'invalid') expect(r.recoveredAddress).toBe(f.addr.A);
  });
  it('hints at trailing newline differences', () => {
    const r = verifyMessageInputs(f.addr.A, f.message + '\n', f.messageSignature);
    expect(r.status).toBe('invalid');
    if (r.status === 'invalid') expect(r.explanation).toMatch(/line endings or trailing whitespace/);
  });
  it('malformed signature', () => {
    const r = verifyMessageInputs(f.addr.A, f.message, 'not-a-signature');
    expect(r.status).toBe('invalid');
    if (r.status === 'invalid') expect(r.explanation).toMatch(/malformed|cannot be read/);
  });
  it('P2SH addresses are not supported, empty fields are explained', () => {
    expect(verifyMessageInputs(f.msAddress, 'm', 'AAAA')).toMatchObject({ status: 'error' });
    expect(verifyMessageInputs('', 'm', 's')).toMatchObject({ status: 'error' });
    expect(verifyMessageInputs(f.addr.A, '', 's')).toMatchObject({ status: 'error' });
    expect(verifyMessageInputs(f.addr.A, 'm', '')).toMatchObject({ status: 'error' });
  });
});

describe('detectSecret', () => {
  it('WIF, extended private key, recovery phrase', () => {
    expect(detectSecret(encodeWif(f.keys.A, { network: testnet }))).toBe('wif');
    const phrase = generateMnemonic(128);
    expect(detectSecret(phrase)).toBe('recovery-phrase');
    expect(detectSecret(phrase, true)).toBe('recovery-phrase');
    const xprv = HDNode.fromMnemonic(phrase).toExtendedPrivateKey();
    expect(detectSecret(xprv)).toBe('extended-private-key');
  });
  it('does not flag addresses, public keys, txids or ordinary sentences', () => {
    expect(detectSecret(f.addr.A)).toBeNull();
    expect(detectSecret(hex(f.pubs.A))).toBeNull();
    expect(detectSecret('ab'.repeat(32))).toBeNull();
    expect(detectSecret('hello world this is a plain sentence of words that is long enough ok yes sure', true)).toBeNull();
    expect(detectSecret('')).toBeNull();
  });
});
