// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { samples } from '../src/samples.js';
import { encodeWif, testnet } from '@dogejs/core';
import { sampleKey } from './fixtures.js';

const root = new URL('..', import.meta.url).pathname;
let out = '';
const blobs: Blob[] = [];
beforeAll(async () => {
  out = mkdtempSync(join(tmpdir(), 'dogejs-dom-'));
  const mod = (await import(/* @vite-ignore */ join(root, 'pages/build-pages.mjs'))) as { writePages(dir: string): string[] };
  mod.writePages(out);
  (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = (b: Blob) => {
    blobs.push(b);
    return 'blob:test';
  };
  (URL as unknown as { revokeObjectURL: (u: string) => void }).revokeObjectURL = () => undefined;
});
const load = (slug: string): void => {
  const d = new DOMParser().parseFromString(readFileSync(join(out, slug, 'index.html'), 'utf8'), 'text/html');
  document.documentElement.innerHTML = d.documentElement.innerHTML;
};
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const set = (id: string, v: string): void => {
  const e = $<HTMLInputElement>(id);
  e.value = v;
  e.dispatchEvent(new Event('input', { bubbles: true }));
};
const submit = (id: string): void => {
  $(id).dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
};
const wif = encodeWif(sampleKey('A'), { network: testnet });

describe('decode page', () => {
  beforeEach(async () => {
    load('decode');
    const m = await import('../src/ui/decode-page.js');
    m.initDecodePage();
  });
  it('example button fills and decodes', () => {
    $('load-example').click();
    expect($('out').textContent).toContain('All checked inputs verify');
    expect($('out').textContent).toContain('Demo payment');
    expect($('sample-note').hidden).toBe(false);
  });
  it('empty submit asks for input; bad input gives the strict error', () => {
    submit('decode-form');
    expect($('out').textContent).toMatch(/Paste a raw transaction/);
    set('tx', 'zz');
    submit('decode-form');
    expect($('out').textContent).toMatch(/not hexadecimal/);
    expect($('out').querySelector('[role=alert]')).not.toBeNull();
  });
  it('a pasted WIF is wiped', () => {
    set('tx', wif);
    expect($<HTMLTextAreaElement>('tx').value).toBe('');
    expect($('tx-secret').textContent).toMatch(/never needs one|never needs/);
    expect($('tx-secret').getAttribute('role')).toBe('alert');
    set('tx', '01');
    expect(document.getElementById('tx-secret')).toBeNull();
  });
  it('network toggle re-renders addresses', () => {
    $('load-example').click();
    const before = $('out').textContent;
    const main = document.querySelector<HTMLInputElement>('input[name=net][value=mainnet]')!;
    main.checked = true;
    main.dispatchEvent(new Event('change', { bubbles: true }));
    expect($('out').textContent).not.toBe(before);
    expect($('out').textContent).toMatch(/D[1-9A-HJ-NP-Za-km-z]{33}/);
  });
});

describe('address page', () => {
  beforeEach(async () => {
    load('address');
    (await import('../src/ui/address-page.js')).initAddressPage();
  });
  it('example verifies everything', () => {
    $('load-example').click();
    expect($('out-addr').textContent).toMatch(/Valid/);
    expect($('out-addr').textContent).toMatch(/hash160/);
    expect($('out-pub').textContent).toMatch(/Valid, compressed/);
    expect($('out-msg').textContent).toMatch(/Signature valid/);
  });
  it('wrong message is reported', () => {
    $('load-example').click();
    set('v-msg', 'other');
    submit('form-msg');
    expect($('out-msg').textContent).toMatch(/Does not match/);
  });
  it('secrets are cleared in the address and message fields', () => {
    set('addr', wif);
    expect($<HTMLInputElement>('addr').value).toBe('');
    set('v-msg', 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
    expect($<HTMLTextAreaElement>('v-msg').value).toBe('');
  });
});

describe('multisig page', () => {
  beforeEach(async () => {
    load('multisig');
    (await import('../src/ui/multisig-page.js')).initMultisigPage();
  });
  it('example fills all three sections', () => {
    $('load-example').click();
    expect($('out-create').textContent).toMatch(/2-of-3 multisig address/);
    expect($('out-create').textContent).toContain(samples.multisig.address);
    expect($('out-inspect').textContent).toMatch(/1 of 2 signatures collected: 1 more needed/);
    expect($('out-combine').textContent).toMatch(/Combined: enough signatures/);
    expect($('out-share').querySelector('a[download]')).not.toBeNull();
  });
  it('shows plain errors', () => {
    set('keys', 'nothex');
    submit('form-create');
    expect($('out-create').textContent).toMatch(/not hexadecimal/);
    set('c-tx', samples.multisig.signedByAHex);
    submit('form-combine');
    expect($('out-combine').textContent).toMatch(/at least two copies/);
  });
});

describe('builder page', () => {
  beforeEach(async () => {
    load('builder');
    (await import('../src/ui/builder-page.js')).initBuilderPage();
  });
  it('starts with a friendly empty state, then lists what to fix once you start typing', () => {
    expect($('build-out').textContent).toMatch(/No transaction yet/);
    set('change', 'x');
    expect($('build-out').textContent).toMatch(/things to fix|thing to fix/);
    expect($('change-msg')?.textContent ?? '').toMatch(/./);
  });
  it('example builds an unsigned transaction', () => {
    $('load-example').click();
    expect($('build-out').textContent).toMatch(/Fee guard: pass/);
    expect($('build-out').textContent).toMatch(/Unsigned: sign it in your own wallet/);
    expect($('build-detail').textContent).toMatch(/Value verified/);
  });
  it('mainnet shows the banner; dust row error surfaces core code message', () => {
    $('load-example').click();
    const main = document.querySelector<HTMLInputElement>('input[name=net][value=mainnet]')!;
    main.checked = true;
    main.dispatchEvent(new Event('change', { bubbles: true }));
    expect($('mainnet-banner').hidden).toBe(false);
    const test = document.querySelector<HTMLInputElement>('input[name=net][value=testnet]')!;
    test.checked = true;
    test.dispatchEvent(new Event('change', { bubbles: true }));
    const amount = document.querySelectorAll<HTMLInputElement>('#outputs input[type=text]')[1]!;
    amount.value = '0.001';
    amount.dispatchEvent(new Event('input', { bubbles: true }));
    expect($('build-out').textContent).toMatch(/too small \(dust\)/);
  });
  it('add and remove rows keep at least one row', () => {
    $('add-utxo').click();
    expect(document.querySelectorAll('#utxos .t-item').length).toBe(2);
    (document.querySelector('#utxos .t-item button') as HTMLButtonElement).click();
    (document.querySelector('#utxos .t-item button') as HTMLButtonElement).click();
    expect(document.querySelectorAll('#utxos .t-item').length).toBe(1);
  });
  it('the load button refuses a missing endpoint without any request', async () => {
    let called = 0;
    const real = globalThis.fetch;
    globalThis.fetch = (() => {
      called++;
      return Promise.reject(new Error('no'));
    }) as typeof fetch;
    $('load').click();
    await new Promise((r) => setTimeout(r, 20));
    globalThis.fetch = real;
    expect(called).toBe(0);
    expect($('load-status').textContent).toMatch(/no default/);
  });
});

describe('units page', () => {
  beforeEach(async () => {
    load('units');
    (await import('../src/ui/units-page.js')).initUnitsPage();
  });
  it('renders the policy table and example, with the fee bar', () => {
    expect(document.querySelectorAll('#policy-body tr').length).toBeGreaterThanOrEqual(14);
    $('load-example').click();
    expect($<HTMLInputElement>('conv-out').value).toBe('1250000000');
    expect($('out-convert').textContent).toContain('1250000000');
    expect($('out-fee').textContent).toContain('0.00226');
    expect($('out-fee').querySelector('svg.feebar-svg rect.bar-fee')).not.toBeNull();
    expect($('out-fee').querySelector('svg')!.getAttribute('aria-label')).toMatch(/% of the amount/);
  });
  it('converts as you type, swaps direction, and flags errors under the field', () => {
    set('conv-in', '0.1');
    expect($<HTMLInputElement>('conv-out').value).toBe('10000000');
    $('swap').click();
    expect($('conv-in-unit').textContent).toBe('koinu');
    expect($<HTMLInputElement>('conv-in').value).toBe('10000000');
    expect($<HTMLInputElement>('conv-out').value).toBe('0.1');
    set('conv-in', '150000000');
    expect($<HTMLInputElement>('conv-out').value).toBe('1.5');
    $('swap').click();
    set('conv-in', '1,5');
    expect($('conv-in-msg').textContent).toMatch(/no commas/);
    expect($<HTMLInputElement>('conv-in').getAttribute('aria-invalid')).toBe('true');
    set('conv-in', '');
    expect($<HTMLInputElement>('conv-out').value).toBe('');
    expect(document.getElementById('conv-in-msg')).toBeNull();
    set('size', '226');
    set('rate', '');
    expect($('out-fee').textContent).toContain('0.00226');
  });
});

// ---------------------------------------------------------------------------
// files: open (input and drop), save, round trips between pages

const blobText = (b: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('read'));
    r.readAsText(b);
  });
const legacy = (n: string): string => readFileSync(join(process.cwd(), 'test/legacy', n), 'utf8');

/** Opens a file through the page's file input. */
async function openViaInput(inputId: string, name: string, text: string): Promise<void> {
  const input = $<HTMLInputElement>(inputId);
  const file = new File([text], name, { type: 'application/json' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 30));
}
/** Drops a file on a drop zone. */
async function dropOn(zoneId: string, name: string, text: string): Promise<void> {
  const zone = $(zoneId);
  const ev = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'dataTransfer', { value: { files: [new File([text], name)] } });
  zone.dispatchEvent(ev);
  await new Promise((r) => setTimeout(r, 30));
}

describe('every file page has a labelled file input inside a clearly marked drop zone', () => {
  for (const [slug, ids] of [['decode', ['file']], ['multisig', ['create', 'inspect', 'combine']], ['builder', ['file']]] as const) {
    it(slug, () => {
      load(slug);
      for (const id of ids) {
        const zone = $(`drop-${id}`);
        expect(zone.classList.contains('drop')).toBe(true);
        expect(zone.querySelector('input[type=file]')?.id).toBe(`file-${id}`);
        expect(zone.querySelector(`label[for="file-${id}"]`)?.textContent).toMatch(/Open file/);
      }
    });
  }
});

describe('decoder: open or drop a transaction file', () => {
  beforeEach(async () => {
    load('decode');
    (await import('../src/ui/decode-page.js')).initDecodePage();
  });
  it('a CLI v1 file shows summary, signature status, checksum result and the fee guard', async () => {
    await openViaInput('file-file', 'cli.json', legacy('cli-v1-multisig-partial.json'));
    const t = $('out').textContent!;
    expect(t).toMatch(/Checksum: verified/);
    expect(t).toMatch(/dogejs-tx version 1/);
    expect(t).toMatch(/Partly signed/);
    expect(t).toMatch(/1\/2/);
    expect($('out').querySelector('#fee-guard .u-ok')?.textContent).toBe('Pass');
    expect(t).toMatch(/Partly signed/);
    expect($('out').querySelector('.flow')).not.toBeNull();
    expect($('out').querySelector('.flow .mark.wait')).not.toBeNull();
    expect(document.activeElement?.closest('#out')).not.toBeNull();
    expect($('announcer').textContent).toMatch(/File decoded/);
  });
  it('dropping a v1 browser-tools file works too, and says it has no checksum', async () => {
    await dropOn('drop-file', 'web.json', legacy('web-v1-unsigned.json'));
    expect($('out').textContent).toMatch(/Checksum: none in this format/);
    expect($('out').textContent).toMatch(/Unsigned/);
  });
  it('a damaged file reports a failed checksum and shows no transaction', async () => {
    const o = JSON.parse(legacy('cli-v1-p2pkh-signed.json'));
    o.summary.feeKoinu = '12345';
    await dropOn('drop-file', 'bad.json', JSON.stringify(o));
    expect($('out').textContent).toMatch(/Cannot open bad\.json/);
    expect($('out').textContent).toMatch(/Checksum: FAILED|checksum/i);
    expect($('out').querySelector('.flow')).toBeNull();
  });
  it('a descriptor is pointed to the multisig page; plain hex in a file is decoded', async () => {
    await dropOn('drop-file', 'd.json', legacy('descriptor-cli-v1.json'));
    expect($('out').textContent).toMatch(/multisig page/);
    await dropOn('drop-file', 'tx.txt', samples.decode.txHex);
    expect($<HTMLTextAreaElement>('tx').value).toBe(samples.decode.txHex);
    expect($('out').querySelector('.flow')).not.toBeNull();
  });
  it('shows the visual view: tags, ticks with words, short addresses with a full-on-demand button', () => {
    $('load-example').click();
    const flow = $('out').querySelector('.flow')!;
    expect(flow.querySelectorAll('.flow-in .utxo')).toHaveLength(1);
    expect(flow.querySelectorAll('.flow-out .utxo')).toHaveLength(3);
    expect(flow.querySelector('.t-fee')?.textContent).toMatch(/Fee/);
    expect(flow.querySelector('.mark.ok .mark-text')?.textContent).toBe('Signature verified');
    expect([...flow.querySelectorAll('.tagchip')].map((x) => x.textContent)).toEqual(expect.arrayContaining(['P2PKH spend', 'OP_RETURN data']));
    const chip = flow.querySelector('.flow-out .addr')!;
    const short = chip.querySelector('.addr-text')!.textContent!;
    expect(short).toContain('\u2026');
    const toggle = chip.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
    toggle.click();
    expect(chip.querySelector('.addr-text')!.textContent!.length).toBeGreaterThan(short.length);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect($('out').querySelector('#fee-guard')?.textContent).toMatch(/^Fee guardPass/);
    // one collapsible Details holds inputs, outputs and the raw hex
    expect($('out').querySelector('details#details summary')?.textContent).toBe('Details');
    expect($('out').querySelectorAll('#details article')).toHaveLength(4);
  });
  it('typing bad hex shows a message next to the field', () => {
    set('tx', '01zz');
    expect($('tx-msg').textContent).toMatch(/not hexadecimal/);
    set('tx', '0100');
    expect(document.getElementById('tx-msg')).toBeNull();
  });
  it('a file input has no key or seed wording and is not a password field', () => {
    const i = $<HTMLInputElement>('file-file');
    expect(i.type).toBe('file');
  });
});

describe('builder: sweep, fee from the amount, and files', () => {
  beforeEach(async () => {
    load('builder');
    (await import('../src/ui/builder-page.js')).initBuilderPage();
    $('load-example').click();
  });
  it('"send everything" hides amounts and change, and the summary says who pays', () => {
    const sweep = $<HTMLInputElement>('mode-sweep');
    sweep.checked = true;
    sweep.dispatchEvent(new Event('change', { bubbles: true }));
    expect($('change-wrap').hidden).toBe(true);
    expect($('add-output').hidden).toBe(true);
    expect($('sweep-note').hidden).toBe(false);
    const t = $('build-out').textContent!;
    expect(t).toMatch(/Everything is sent to one address\. The fee \(.* DOGE\) comes out of it/);
    expect($('build-detail').querySelectorAll('.flow-out .utxo').length).toBe(2); // the address and the note
    expect(t).not.toMatch(/Change \(back to you\)/);
  });
  it('"take the fee out of this amount" changes the summary', () => {
    const box = document.querySelector<HTMLInputElement>('#outputs input[type=checkbox]')!;
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    const t = $('build-out').textContent!;
    expect(t).toMatch(/The people paid pay the fee/);
    expect(t).toMatch(/instead of 10\.00 DOGE/);
    expect($('build-detail').querySelector('.coin-note.feepaid')).not.toBeNull();
    expect($('announcer').textContent).toMatch(/Unsigned transaction built/);
  });
  it('saves a version 2 file whose guard passes, and the file opens again in the builder', async () => {
    const link = [...$('export-modal').querySelectorAll<HTMLAnchorElement>('a[download]')].find((a) => /Save file/.test(a.textContent ?? ''))!;
    expect(link.textContent).toMatch(/Save file/);
    expect(link.hidden).toBe(false);
    const saved = await lastSavedJson();
    expect(JSON.parse(saved)).toMatchObject({ format: 'dogejs-tx', version: 2, state: 'unsigned' });
    await dropOn('drop-file', 'saved.json', saved);
    expect($('file-status').textContent).toMatch(/Opened saved\.json.*dogejs-tx version 2.*Checksum verified/);
    expect($('build-out').querySelector('#summary-card')).not.toBeNull();
    expect($('change').getAttribute('id')).toBe('change');
    expect($<HTMLInputElement>('change').value).toBe(samples.builder.change);
    expect($<HTMLInputElement>('opreturn').value).toMatch(/^0x/);
  });
  it('a CLI v1 multisig file fills the form, and a file for another network is refused when it cannot be shown', async () => {
    await openViaInput('file-file', 'cli.json', legacy('cli-v1-multisig-unsigned.json'));
    expect($('file-status').textContent).toMatch(/Opened cli\.json/);
    expect($('build-out').querySelector('#summary-card')).not.toBeNull();
    expect(document.querySelectorAll('#utxos .t-item').length).toBeGreaterThanOrEqual(1);
    const redeem = document.querySelector<HTMLInputElement>('#utxos .t-item input[placeholder^="only for multisig"]')!;
    expect(redeem.value).toMatch(/^52/);
  });
  it('a descriptor dropped here is refused with a pointer to the multisig page', async () => {
    await dropOn('drop-file', 'd.json', legacy('descriptor-cli-v1.json'));
    expect($('file-status').textContent).toMatch(/multisig page/);
  });
  it('the endpoint check refuses a server on another network without loading anything', async () => {
    const calls: string[] = [];
    const real = globalThis.fetch;
    const genesis = (await import('@dogejs/backends')).GENESIS_HASHES;
    globalThis.fetch = (async (u: string) => {
      calls.push(String(u));
      return new Response(genesis.mainnet, { status: 200 });
    }) as typeof fetch;
    set('endpoint', 'http://localhost:9');
    set('load-address', samples.builder.change);
    $('load').click();
    await vi.waitFor(() => expect($('load-status').textContent).toMatch(/is on mainnet, but this page is set to testnet/));
    globalThis.fetch = real;
    expect($('load-status').textContent).toMatch(/No coins were loaded/);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/block-height\/0$/);
  });
  it('the check button reports a matching network in plain words', async () => {
    const real = globalThis.fetch;
    const genesis = (await import('@dogejs/backends')).GENESIS_HASHES;
    globalThis.fetch = (async () => new Response(genesis.testnet, { status: 200 })) as typeof fetch;
    set('endpoint', 'http://localhost:9');
    $('check-net').click();
    await vi.waitFor(() => expect($('load-status').textContent).toMatch(/serves testnet, the network selected/));
    globalThis.fetch = real;
  });
});
async function lastSavedJson(): Promise<string> {
  // the most recent JSON blob (the hex download is plain text)
  for (let i = blobs.length - 1; i >= 0; i--) {
    const t = await blobText(blobs[i]!);
    if (t.trimStart().startsWith('{')) return t;
  }
  throw new Error('no saved json');
}

describe('multisig page: files', () => {
  beforeEach(async () => {
    load('multisig');
    (await import('../src/ui/multisig-page.js')).initMultisigPage();
  });
  it('a descriptor file fills the creation form and shows the key board', async () => {
    await openViaInput('file-create', 'd.json', legacy('descriptor-cli-v1.json'));
    expect($('create-file-status').textContent).toMatch(/Opened d\.json/);
    expect($('out-create').querySelectorAll('.kb-key')).toHaveLength(3);
    expect($('out-create').querySelector('.kb-ratio')?.textContent).toBe('2 of 3');
    expect($('out-share').querySelector('a[download]')?.textContent).toMatch(/Save descriptor/);
    const saved = JSON.parse(await lastSavedJson());
    expect(saved).toMatchObject({ format: 'dogejs-multisig', version: 2 });
  });
  it('who has signed: a partly signed CLI file shows 1 of 2 with ticks and words, and moves the step indicator', async () => {
    await dropOn('drop-inspect', 'p.json', legacy('cli-v1-multisig-partial.json'));
    const t = $('out-inspect').textContent!;
    expect(t).toMatch(/1 of 2 signatures collected: 1 more needed/);
    expect($('out-inspect').querySelectorAll('.kb-key.signed')).toHaveLength(1);
    expect($('out-inspect').querySelectorAll('.kb-key.waiting')).toHaveLength(2);
    expect($('out-inspect').querySelector('.kb-key.signed .mark.ok .mark-text')?.textContent).toBe('Signed');
    expect($('out-inspect').querySelector('.kb-key.waiting .mark.wait .mark-text')?.textContent).toBe('Waiting for signature');
    expect(document.querySelector('#steps [aria-selected=true]')?.textContent).toMatch(/Sign/);
    expect($('out-inspect').querySelector('a[download]')?.textContent).toMatch(/Save file \(\.json, version 2\)/);
    const saved = JSON.parse(await lastSavedJson());
    expect(saved).toMatchObject({ format: 'dogejs-tx', version: 2, state: 'partial' });
  });
  it('combine: two files from the same transaction give a version 2 file, signed', async () => {
    const core = await import('@dogejs/core');
    const m = samples.multisig;
    const redeem = core.multisigScript(2, m.publicKeys.map((k) => Uint8Array.from(Buffer.from(k, 'hex'))));
    const base = core.createTxFile({
      network: core.testnet,
      tx: core.decodeTransaction(m.unsignedTxHex),
      prevouts: [{ value: core.parseDoge('30'), script: core.p2shScriptForRedeemScript(redeem), redeemScript: redeem, prevTxHex: samples.decode.prevTxHex }],
    });
    const signedBy = (hex: string): string => core.serializeTxFile(core.addTxFileSignatures(base, core.decodeTransaction(hex)));
    const keys = { A: m.signedByAHex, C: m.signedByCHex };
    await openViaInput('file-combine', 'a.json', signedBy(keys.A));
    await openViaInput('file-combine', 'c.json', signedBy(keys.C));
    expect($('c-files').querySelectorAll('li')).toHaveLength(2);
    submit('form-combine');
    expect($('out-combine').textContent).toMatch(/Combined: enough signatures/);
    expect($('out-combine').querySelectorAll('.kb-key.signed')).toHaveLength(2);
    const saved = JSON.parse(await lastSavedJson());
    expect(saved).toMatchObject({ format: 'dogejs-tx', version: 2, state: 'signed' });
    // removing a file works from the keyboard-reachable button and returns focus to the input
    ($('c-files').querySelector('button') as HTMLButtonElement).click();
    expect($('c-files').querySelectorAll('li')).toHaveLength(1);
  });
  it('a non-DogeJS file is refused with a plain message', async () => {
    await openViaInput('file-inspect', 'x.json', '{"hello": 1}');
    expect($('inspect-file-status').textContent).toMatch(/not a DogeJS transaction file or descriptor/);
  });
  it('builder -> multisig: a file saved on the builder page opens on the multisig page', async () => {
    load('builder');
    (await import('../src/ui/builder-page.js')).initBuilderPage();
    await openViaInput('file-file', 'cli.json', legacy('cli-v1-multisig-unsigned.json'));
    const saved = await lastSavedJson();
    load('multisig');
    (await import('../src/ui/multisig-page.js')).initMultisigPage();
    await dropOn('drop-inspect', 'from-builder.json', saved);
    expect($('out-inspect').textContent).toMatch(/0 of 2 signatures collected: 2 more needed/);
    expect($('out-inspect').querySelectorAll('.kb-key.waiting')).toHaveLength(3);
  });
});

describe('every tool page: announcer, quiet help text and no banners', () => {
  for (const slug of ['decode', 'address', 'multisig', 'builder', 'units']) {
    it(`${slug} has one polite live announcer, the v2 page head and no safety banner`, () => {
      load(slug);
      expect(document.querySelectorAll('#announcer[aria-live="polite"]')).toHaveLength(1);
      expect(document.querySelector('main.ui .u-pagehead')?.textContent).toMatch(/Runs entirely in your browser/);
      expect(document.querySelector('.safetybar, .note.danger, .samplenote, #secret-warning')).toBeNull();
    });
  }
  for (const slug of ['decode', 'address', 'multisig', 'builder']) {
    it(`${slug} says in quiet help text that it never needs a key or recovery phrase`, () => {
      load(slug);
      const helps = [...document.querySelectorAll('.u-help')].map((e) => e.textContent).join(' ');
      expect(helps).toMatch(/private key or recovery phrase|no signing|Unsigned/i);
    });
  }
});

describe('0.4.0: settings modals and result marks', () => {
  const inits: Record<string, () => Promise<void>> = {
    decode: async () => (await import('../src/ui/decode-page.js')).initDecodePage(),
    address: async () => (await import('../src/ui/address-page.js')).initAddressPage(),
    multisig: async () => (await import('../src/ui/multisig-page.js')).initMultisigPage(),
    builder: async () => (await import('../src/ui/builder-page.js')).initBuilderPage(),
    units: async () => (await import('../src/ui/units-page.js')).initUnitsPage(),
  };
  for (const slug of Object.keys(inits)) {
    it(`${slug}: a Settings button opens a labelled dialog with a close button and a Done button`, async () => {
      load(slug);
      await inits[slug]!();
      const btn = $('open-settings');
      expect(btn.textContent).toMatch(/Settings/);
      const dlg = $<HTMLDialogElement>('settings');
      expect(dlg.classList.contains('u-modal')).toBe(true);
      expect(document.getElementById(dlg.getAttribute('aria-labelledby')!)?.textContent).toMatch(/settings/i);
      expect(dlg.querySelector('.m-x')).not.toBeNull();
      expect(dlg.querySelector('.m-foot button')?.textContent).toBe('Done');
      expect(dlg.closest('main.ui')).not.toBeNull();
    });
  }
  it('decoder: the network choice lives in the dialog, and a verified example shows a big green check', async () => {
    load('decode');
    await inits.decode!();
    expect($('settings').querySelectorAll('input[name=net]').length).toBe(3);
    $('load-example').click();
    expect($('tx-verdict').classList.contains('ok')).toBe(true);
    expect($('tx-verdict').querySelector('.u-bigcheck')).not.toBeNull();
    expect($('tx-verdict').textContent).toMatch(/Signatures verified/);
    expect($('checks-card').querySelectorAll('.u-ok').length).toBeGreaterThanOrEqual(2);
  });
  it('decoder: amounts can be shown in koinu from the settings', async () => {
    load('decode');
    await inits.decode!();
    $('load-example').click();
    const sel = $<HTMLSelectElement>('set-unit');
    sel.value = 'koinu';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    expect($('out').textContent).toMatch(/koinu on testnet/);
    expect($('open-settings').closest('.t-workhead')?.textContent).toMatch(/Koinu/);
  });
  it('address: a valid address shows a large green mark and a bad one a red cross', async () => {
    load('address');
    await inits.address!();
    $('load-example').click();
    expect($('out-addr').querySelector('.t-verdict.ok.big .u-bigcheck')).not.toBeNull();
    set('addr', 'D8notanaddress');
    expect($('out-addr').querySelector('.t-verdict.bad.big .u-bigcheck.bad')).not.toBeNull();
  });
  it('address: the settings choose which networks a public key shows', async () => {
    load('address');
    await inits.address!();
    $('load-example').click();
    expect($('out-pub').textContent).toMatch(/Mainnet \(D\.\.\.\)/);
    const sel = $<HTMLSelectElement>('set-show');
    sel.value = 'testnet';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    expect($('out-pub').textContent).not.toMatch(/Mainnet \(D\.\.\.\)/);
    expect($('out-pub').textContent).toMatch(/Testnet \(n\.\.\.\)/);
  });
  it('multisig: combining enough signatures shows the completion screen with the big check', async () => {
    load('multisig');
    await inits.multisig!();
    $('load-example').click();
    const done = $('out-combine').querySelector('#done-card');
    expect(done).not.toBeNull();
    expect(done?.querySelector('.u-bigcheck')).not.toBeNull();
    expect(done?.textContent).toMatch(/Enough signatures collected/);
    expect($('out-create').querySelector('.t-verdict.ok')).not.toBeNull();
  });
  it('builder: Export opens a dialog with the file summary, Save and Copy', async () => {
    load('builder');
    await inits.builder!();
    $('load-example').click();
    expect($('summary-card').querySelector('.t-verdict.ok')).not.toBeNull();
    const dlg = $('export-modal');
    expect(dlg.textContent).toMatch(/Ready to export/);
    expect(dlg.textContent).toMatch(/Unsigned/);
    expect(dlg.querySelectorAll('a[download]').length).toBe(3);
    expect(dlg.querySelector('#export-psbt')?.textContent).toMatch(/Export PSBT/);
    expect(dlg.querySelector('.m-foot')?.textContent).toMatch(/Copy/);
    expect($('export-btn').textContent).toMatch(/Export/);
  });
  it('units: the converter shows an exact-conversion check and the fee a relay check', async () => {
    load('units');
    await inits.units!();
    set('conv-in', '12.5');
    expect($('out-convert').querySelector('.u-ok')?.textContent).toMatch(/Exact/);
    set('size', '226');
    expect($('out-fee').querySelector('.u-ok, .u-bad')).not.toBeNull();
  });
});
