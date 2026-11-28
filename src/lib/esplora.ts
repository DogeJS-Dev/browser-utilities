import { EsploraBackend, isBackendError, type DogeNetwork } from '@dogejs/backends';
import { addressToScript, decodeAddress, getNetwork, getTxid, normalizeTxid, verifyUtxo, formatDoge } from '@dogejs/core';
import { bytesToHex, equalBytes, ToolError } from './hex.js';
import { parseTransactionHex } from './decode.js';
import { emptyUtxoRow, type BuilderNetwork, type UtxoRow } from './builder.js';

/** At most this many UTXOs are loaded (each needs one more request for its previous transaction). */
export const MAX_LOADED_UTXOS = 25;

/**
 * The endpoint is typed by the person using the page. Plain http is accepted only for the
 * machine's own loopback addresses: an https page cannot make other http requests anyway.
 */
export function parseEndpoint(text: string): string {
  const t = text.trim();
  if (t === '') throw new ToolError('Type the address of your Esplora-style endpoint first. There is no default: this is the only thing on the page that touches the network.');
  let u: URL;
  try {
    u = new URL(t);
  } catch {
    throw new ToolError('That is not a valid URL. Type it in full, starting with https://');
  }
  const loopback = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]';
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && loopback)) {
    throw new ToolError('Only https:// endpoints are allowed (plain http:// only for localhost).');
  }
  if (u.username || u.password) throw new ToolError('Put no username or password in the URL.');
  if (u.search || u.hash) throw new ToolError('The URL must not contain a query string or a # fragment.');
  return (u.origin + u.pathname).replace(/\/+$/, '');
}

export interface NetworkCheck {
  /** What the server says it serves. */
  detected: DogeNetwork;
  endpointHost: string;
  /** True when it matches the network selected on the page. */
  matches: boolean;
  message: string;
}

/** The plain message for a network that is not the selected one. */
export function networkMismatchMessage(detected: DogeNetwork, selected: BuilderNetwork, host: string): string {
  if (detected === 'unknown') {
    return `${host} serves a chain that is not Dogecoin mainnet, testnet or regtest (its first block is not one of their genesis blocks). No coins were loaded. Check the endpoint address.`;
  }
  return `${host} is on ${detected}, but this page is set to ${selected}. No coins were loaded. Switch the network above to ${detected}, or type the address of a ${selected} endpoint.`;
}

function backendProblem(e: unknown): Error {
  if (isBackendError(e)) {
    const hints: Record<string, string> = {
      NETWORK: 'The request failed: the endpoint may be offline, or it does not allow requests from this page (CORS), or the address is wrong.',
      TIMEOUT: 'The endpoint did not answer in time.',
      HTTP: `The endpoint answered with an error${e.status ? ` (HTTP ${e.status})` : ''}.`,
      BAD_RESPONSE: 'The endpoint answered, but not in the Esplora format this page expects.',
      UNSUPPORTED: 'The endpoint does not support this request.',
      REJECTED: 'The endpoint refused the request.',
    };
    return new ToolError(hints[e.code] ?? e.message);
  }
  return e instanceof Error ? e : new Error(String(e));
}

/**
 * Asks the typed endpoint which network it serves (the hash of its first block, compared by
 * @dogejs/backends with the genesis hashes from Dogecoin Core). One request. A server that cannot
 * answer is treated as unverified: the caller must not load coins from it.
 */
export async function checkEndpointNetwork(endpoint: string, selected: BuilderNetwork, fetchImpl?: FetchFn, signal?: AbortSignal): Promise<NetworkCheck> {
  const baseUrl = parseEndpoint(endpoint);
  const host = new URL(baseUrl).host;
  const backend = new EsploraBackend({ baseUrl, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
  let detected: DogeNetwork;
  try {
    detected = await backend.getNetwork(signal ? { signal } : undefined);
  } catch (e) {
    const p = backendProblem(e);
    throw new ToolError(`Could not confirm which network ${host} serves, so no coins were loaded. ${p.message}`);
  }
  const matches = detected === selected;
  return {
    detected,
    endpointHost: host,
    matches,
    message: matches ? `${host} serves ${detected}, the network selected on this page.` : networkMismatchMessage(detected, selected, host),
  };
}

export interface LoadResult {
  rows: UtxoRow[];
  skipped: string[];
  endpointHost: string;
}

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * Loads the UTXOs of one address from an Esplora-style endpoint. For each coin it also fetches the
 * previous transaction, checks that its hash is the txid, and that the value and script it contains
 * match what the server claimed and pay the address. The rows are then re-verified by the builder.
 */
export async function loadUtxosFromEndpoint(
  endpoint: string,
  addressRaw: string,
  network: BuilderNetwork,
  fetchImpl?: FetchFn,
  signal?: AbortSignal,
): Promise<LoadResult> {
  const baseUrl = parseEndpoint(endpoint);
  const address = addressRaw.trim();
  const net = getNetwork(network);
  let script: Uint8Array;
  try {
    decodeAddress(address, net);
    script = addressToScript(address, net);
  } catch {
    throw new ToolError(`Enter an address of the selected network (${network}) whose coins you want to list.`);
  }
  // Refuse before listing anything when the server is on another network than the page.
  const check = await checkEndpointNetwork(baseUrl, network, fetchImpl, signal);
  if (!check.matches) throw new ToolError(check.message);
  const backend = new EsploraBackend({ baseUrl, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
  const skipped: string[] = [];
  try {
    const list = await backend.getAddressUtxos(address, signal ? { signal } : undefined);
    const rows: UtxoRow[] = [];
    const chosen = list.slice(0, MAX_LOADED_UTXOS);
    if (list.length > MAX_LOADED_UTXOS) skipped.push(`The server listed ${list.length} coins; only the first ${MAX_LOADED_UTXOS} were loaded.`);
    for (const u of chosen) {
      const label = `${u.txid.slice(0, 10)}...:${u.vout}`;
      const hexTx = await backend.getRawTransaction(u.txid, signal ? { signal } : undefined);
      if (!hexTx) {
        skipped.push(`${label}: the server has no raw transaction for it.`);
        continue;
      }
      try {
        const { tx, bytes } = parseTransactionHex(hexTx, 'Previous transaction');
        if (getTxid(bytes) !== normalizeTxid(u.txid)) throw new ToolError('its hash does not match the txid');
        const out = tx.outputs[u.vout];
        if (!out) throw new ToolError('the output does not exist');
        if (out.value !== u.valueKoinu) throw new ToolError(`the server said ${formatDoge(u.valueKoinu)} DOGE but the transaction says ${formatDoge(out.value)} DOGE`);
        if (!equalBytes(out.script, script)) throw new ToolError('the output does not pay the address you asked about');
        verifyUtxo({ txid: u.txid, vout: u.vout, value: out.value, script: out.script, prevTxHex: hexTx });
        rows.push({
          ...emptyUtxoRow(),
          txid: u.txid,
          vout: String(u.vout),
          valueDoge: formatDoge(out.value),
          scriptPubKey: bytesToHex(out.script),
          prevTxHex: hexTx,
        });
      } catch (e) {
        skipped.push(`${label}: skipped, ${e instanceof Error ? e.message : 'invalid data'}.`);
      }
    }
    return { rows, skipped, endpointHost: new URL(baseUrl).host };
  } catch (e) {
    throw backendProblem(e);
  }
}
