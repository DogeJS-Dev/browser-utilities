/**
 * Writes throwaway test files for the real-browser check (scripts/browser-check.py):
 *   <dir>/builder-unsigned-multisig.json   version 2 file from the builder lib (2-of-3 coin, unsigned)
 *   <dir>/signed-by-A.json, signed-by-C.json, signed-by-B.json   the same file with one signature each
 *   <dir>/descriptor-v2.json
 *   <dir>/fixtures.json    addresses, funding tx, genesis hashes (public data only)
 * Usage: npx vite-node scripts/make-test-files.ts /tmp/dogejs-browser-files
 */
import { mkdirSync, writeFileSync, copyFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { addTxFileSignatures, parseTxFile, serializeTxFile, signInputs } from '@dogejs/core';
import { GENESIS_HASHES } from '@dogejs/backends';
import { buildUnsigned, emptyForm, emptyUtxoRow } from '../src/lib/builder.js';
import { createMultisig } from '../src/lib/multisig.js';
import { hex, makeFixtures } from '../test/fixtures.js';

const dir = process.argv[2] ?? '/tmp/dogejs-browser-files';
mkdirSync(dir, { recursive: true });
const f = makeFixtures();
const r = buildUnsigned({ ...emptyForm(), utxos: [{ ...emptyUtxoRow(), vout: '1', prevTxHex: f.fundingHex, redeemScript: hex(f.redeem) }], outputs: [{ address: f.addr.D, amountDoge: '12' }], changeAddress: f.msAddress }, { now: new Date('2026-11-26T12:00:00.000Z') });
if (!r.ok) throw new Error('build failed');
writeFileSync(join(dir, 'builder-unsigned-multisig.json'), r.json);
const base = parseTxFile(r.json);
for (const k of ['A', 'B', 'C'] as const) {
  writeFileSync(join(dir, `signed-by-${k}.json`), serializeTxFile(addTxFileSignatures(base, signInputs(base.tx, base.inputs, [f.keys[k]]))));
}
writeFileSync(join(dir, 'descriptor-v2.json'), createMultisig({ m: 2, keysText: [f.pubs.A, f.pubs.B, f.pubs.C].map(hex).join('\n'), network: 'testnet' }).json);
const legacy = join(process.cwd(), 'test/legacy');
for (const n of readdirSync(legacy)) if (n.endsWith('.json')) copyFileSync(join(legacy, n), join(dir, `legacy-${n}`));
writeFileSync(join(dir, 'fixtures.json'), JSON.stringify({ addrA: f.addr.A, fundingTxid: f.fundingTxid, fundingHex: f.fundingHex, genesis: GENESIS_HASHES }, null, 2));
console.log('wrote', dir);
