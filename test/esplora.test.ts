import { describe, expect, it } from 'vitest';
import { checkEndpointNetwork, loadUtxosFromEndpoint, parseEndpoint } from '../src/lib/esplora.js';
import { GENESIS_HASHES } from '@dogejs/backends';
import { buildUnsigned, emptyForm } from '../src/lib/builder.js';
import { makeFixtures } from './fixtures.js';
import { ToolError } from '../src/lib/hex.js';
import { p2pkhAddress, mainnet } from '@dogejs/core';

const f = makeFixtures();
const genesis = (n: 'mainnet' | 'testnet' | 'regtest') => ({ '/block-height/0': GENESIS_HASHES[n] });

function mockFetch(routes: Record<string, unknown>, calls: string[] = []) {
  return async (input: string): Promise<Response> => {
    calls.push(input);
    const path = new URL(input).pathname.replace(/^\/api/, '');
    const body = routes[path];
    if (body === undefined) return new Response('not found', { status: 404 });
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return new Response(text, { status: 200, headers: { 'content-type': typeof body === 'string' ? 'text/plain' : 'application/json' } });
  };
}
const utxoJson = (value: number, vout = 0) => [{ txid: f.fundingTxid, vout, value, status: { confirmed: true, block_height: 10, block_hash: 'aa'.repeat(32), block_time: 1 } }];

describe('parseEndpoint', () => {
  it('accepts https and loopback http, strips trailing slashes', () => {
    expect(parseEndpoint('https://example.org/api/')).toBe('https://example.org/api');
    expect(parseEndpoint(' http://localhost:3000 ')).toBe('http://localhost:3000');
    expect(parseEndpoint('http://127.0.0.1:3000/')).toBe('http://127.0.0.1:3000');
  });
  it('rejects empty, junk, plain http, credentials, queries', () => {
    expect(() => parseEndpoint('')).toThrow(/no default/);
    expect(() => parseEndpoint('nope')).toThrow(/not a valid URL/);
    expect(() => parseEndpoint('http://example.org')).toThrow(/https/);
    expect(() => parseEndpoint('ftp://example.org')).toThrow(/https/);
    expect(() => parseEndpoint('https://u:p@example.org')).toThrow(/username/);
    expect(() => parseEndpoint('https://example.org/?k=1')).toThrow(/query/);
  });
});

describe('loadUtxosFromEndpoint (mocked fetch; nothing real is contacted)', () => {
  it('loads a coin, fetches and verifies the previous transaction, and the builder accepts the row', async () => {
    const calls: string[] = [];
    const fetch = mockFetch({ ...genesis('testnet'), [`/address/${f.addr.A}/utxo`]: utxoJson(5000000000), [`/tx/${f.fundingTxid}/hex`]: f.fundingHex }, calls);
    const r = await loadUtxosFromEndpoint('https://explorer.example/api', f.addr.A, 'testnet', fetch);
    expect(r.rows).toHaveLength(1);
    expect(r.skipped).toEqual([]);
    expect(r.endpointHost).toBe('explorer.example');
    expect(calls.every((c) => c.startsWith('https://explorer.example/api/'))).toBe(true);
    const out = buildUnsigned({ ...emptyForm(), network: 'testnet', utxos: r.rows, outputs: [{ address: f.addr.B, amountDoge: '10' }], changeAddress: f.addr.A });
    expect(out.ok).toBe(true);
  });
  it('skips a coin whose server-stated value disagrees with the transaction', async () => {
    const fetch = mockFetch({ ...genesis('testnet'), [`/address/${f.addr.A}/utxo`]: utxoJson(9000000000), [`/tx/${f.fundingTxid}/hex`]: f.fundingHex });
    const r = await loadUtxosFromEndpoint('https://explorer.example/api', f.addr.A, 'testnet', fetch);
    expect(r.rows).toHaveLength(0);
    expect(r.skipped[0]).toMatch(/the server said 90 DOGE but the transaction says 50 DOGE/);
  });
  it('skips a coin that does not pay the address asked about', async () => {
    const fetch = mockFetch({ ...genesis('testnet'), [`/address/${f.addr.B}/utxo`]: utxoJson(5000000000), [`/tx/${f.fundingTxid}/hex`]: f.fundingHex });
    const r = await loadUtxosFromEndpoint('https://explorer.example/api', f.addr.B, 'testnet', fetch);
    expect(r.rows).toHaveLength(0);
    expect(r.skipped[0]).toMatch(/does not pay the address/);
  });
  it('a server that returns the wrong transaction for a txid is rejected by the backend', async () => {
    const fetch = mockFetch({ ...genesis('testnet'), [`/address/${f.addr.A}/utxo`]: utxoJson(5000000000), [`/tx/${f.fundingTxid}/hex`]: f.p2pkhSignedHex });
    await expect(loadUtxosFromEndpoint('https://explorer.example/api', f.addr.A, 'testnet', fetch)).rejects.toBeInstanceOf(ToolError);
  });
  it('network failure and HTTP errors become readable messages', async () => {
    const fail = async () => {
      throw new TypeError('Failed to fetch');
    };
    await expect(loadUtxosFromEndpoint('https://explorer.example/api', f.addr.A, 'testnet', fail)).rejects.toThrow(/Could not confirm which network.*endpoint may be offline.*CORS/);
    await expect(loadUtxosFromEndpoint('https://explorer.example/api', f.addr.A, 'testnet', mockFetch({ ...genesis('testnet') }))).rejects.toThrow(/endpoint answered with an error \(HTTP 404\)/);
  });
  it('wrong-network address and missing endpoint are refused before any request', async () => {
    const calls: string[] = [];
    const fetch = mockFetch({}, calls);
    await expect(loadUtxosFromEndpoint('https://explorer.example/api', p2pkhAddress(f.pubs.A, mainnet), 'testnet', fetch)).rejects.toThrow(/selected network/);
    await expect(loadUtxosFromEndpoint('', f.addr.A, 'testnet', fetch)).rejects.toThrow(/no default/);
    expect(calls).toEqual([]);
  });
});

describe('network detection before any coin is loaded', () => {
  it('a testnet server is accepted for testnet and refused for mainnet, with a plain message and no coin request', async () => {
    const calls: string[] = [];
    const fetch = mockFetch({ ...genesis('testnet'), [`/address/${f.addr.A}/utxo`]: utxoJson(5000000000), [`/tx/${f.fundingTxid}/hex`]: f.fundingHex }, calls);
    const ok = await checkEndpointNetwork('https://explorer.example/api', 'testnet', fetch);
    expect(ok).toMatchObject({ detected: 'testnet', matches: true, endpointHost: 'explorer.example' });
    const mainAddr = p2pkhAddress(f.pubs.A, mainnet);
    calls.length = 0;
    await expect(loadUtxosFromEndpoint('https://explorer.example/api', mainAddr, 'mainnet', fetch)).rejects.toThrow(
      /explorer\.example is on testnet, but this page is set to mainnet\. No coins were loaded\. Switch the network above to testnet/,
    );
    expect(calls.some((c) => c.includes('/utxo') || c.includes('/hex'))).toBe(false);
    expect(calls).toHaveLength(1);
  });
  it('a mainnet server is refused when testnet is selected', async () => {
    const fetch = mockFetch({ ...genesis('mainnet'), [`/address/${f.addr.A}/utxo`]: utxoJson(1) });
    await expect(loadUtxosFromEndpoint('https://explorer.example/api', f.addr.A, 'testnet', fetch)).rejects.toThrow(/is on mainnet, but this page is set to testnet/);
    const c = await checkEndpointNetwork('https://explorer.example/api', 'testnet', fetch);
    expect(c.matches).toBe(false);
    expect(c.message).toMatch(/No coins were loaded/);
  });
  it('regtest and unknown chains are refused', async () => {
    await expect(checkEndpointNetwork('https://x.example/api', 'testnet', mockFetch(genesis('regtest')))).resolves.toMatchObject({ detected: 'regtest', matches: false });
    const unknown = mockFetch({ '/block-height/0': 'ab'.repeat(32) });
    await expect(loadUtxosFromEndpoint('https://x.example/api', f.addr.A, 'testnet', unknown)).rejects.toThrow(/not Dogecoin mainnet, testnet or regtest/);
  });
  it('a server that cannot say which network it is on is not trusted', async () => {
    const calls: string[] = [];
    const none = mockFetch({ [`/address/${f.addr.A}/utxo`]: utxoJson(5000000000) }, calls);
    await expect(loadUtxosFromEndpoint('https://x.example/api', f.addr.A, 'testnet', none)).rejects.toThrow(/Could not confirm which network x\.example serves, so no coins were loaded/);
    expect(calls.some((c) => c.includes('/utxo'))).toBe(false);
  });
  it('the typed endpoint is validated before any request', async () => {
    const calls: string[] = [];
    await expect(checkEndpointNetwork('http://example.org', 'testnet', mockFetch({}, calls))).rejects.toThrow(/https/);
    expect(calls).toEqual([]);
  });
});
