import { encodeTransactionHex, type NetworkName } from '@dogejs/core';
import { friendlyError } from '../lib/errors.js';
import { descriptorFileName, openDescriptor, openTxFile, sniffFile, txFileName, txFileText, type OpenedTxFile } from '../lib/files.js';
import { ToolError, bytesToHex, hexFieldProblem, splitBlobs } from '../lib/hex.js';
import { looksLikePsbt, openPsbt, psbtFileName, psbtTextOf } from '../lib/psbt.js';
import {
  combineIntoFile,
  combineSignedCopies,
  createMultisig,
  inspectMultisigTx,
  inspectTxFile,
  type CombineSource,
  type InspectResult,
  type MultisigInputReport,
} from '../lib/multisig.js';
import { SAMPLE_NOTE, samples } from '../samples.js';
import { $, DownloadLink, announce, card, clear, copyButton, doneButton, emptyState, errorCard, fieldMessage, focusResults, h, kv, modal, pill, rawDetails, setRow, showSampleBanner, statusMark, valueBox, verdict, wireDropZone, wireSample, wireTabs, workHead } from './dom.js';
import { renderKeyBoard } from './keyboard.js';
import type { MultisigDescriptor } from '@dogejs/core';

/** Descriptors pasted in a descriptor box, if it holds one (to attach the redeem script to multisig change in an exported PSBT). */
function descriptorsIn(text: string): MultisigDescriptor[] {
  if (sniffFile(text).kind !== 'multisig') return [];
  try {
    return [openDescriptor(text).descriptor];
  } catch {
    return [];
  }
}

/** Lines that are PSBTs, and the rest (hex copies). */
function splitPsbts(text: string): { psbts: string[]; rest: string } {
  const lines = splitBlobs(text);
  return { psbts: lines.filter(looksLikePsbt), rest: lines.filter((l) => !looksLikePsbt(l)).join('\n') };
}
import { guardSecrets } from './secret-guard.js';

/** The completion screen: a big green check and what to do next. */
function doneCard(title: string, text: string, ...actions: (Node | null)[]): HTMLElement {
  return h('section', { class: 'u-card t-done-card', id: 'done-card', attrs: { role: 'status' } }, h('span', { class: 'u-bigcheck', attrs: { 'aria-hidden': 'true' } }), h('h3', { text: title }), h('p', { text }), actions.some(Boolean) ? h('div', { class: 't-actions' }, ...actions) : null);
}

const problem = (e: unknown): HTMLElement => errorCard('Problem', h('p', { text: e instanceof ToolError ? e.message : friendlyError(e) }));

function reportCard(r: MultisigInputReport): HTMLElement {
  const title = `Input ${r.index}`;
  if (r.kind === 'single') {
    return card(title, { status: statusMark(r.singleSigned ? 'ok' : 'wait', r.singleSigned ? 'Signed' : 'Not signed yet') }, h('p', { class: 'u-help', text: 'This input spends an ordinary single-key address, not the multisig.' }));
  }
  if (r.kind !== 'multisig') {
    return card(title, {}, h('p', { class: 'u-help', text: (r.notes.length ? r.notes : ['Not a multisig input.']).join(' ') }));
  }
  const body: (Node | null)[] = [
    renderKeyBoard({
      m: r.m ?? r.need,
      n: r.n ?? r.keys.length,
      have: r.have,
      keys: r.keys.map((k) => ({ index: k.index, publicKeyHex: k.publicKeyHex, state: k.signed ? 'signed' : 'waiting', hashTypeName: k.hashTypeName })),
    }),
  ];
  if (r.verified) {
    body.push(h('p', { class: r.verified.valid ? 'u-help' : 'u-help bad', text: r.verified.valid ? 'Core\u2019s signature check passes for this input: the signatures fit this multisig template.' : `Core's signature check fails: ${r.verified.reason ?? ''}` }));
  }
  for (const n of r.notes) body.push(h('p', { class: 'u-help', text: n }));
  return card(title, { status: r.complete ? pill('ok', 'Complete') : pill('wait', `${Math.min(r.have, r.need)} of ${r.need}`) }, ...body);
}

function summaryLine(r: InspectResult): string {
  const multi = r.inputs.filter((i) => i.kind === 'multisig');
  const have = multi.reduce((n, i) => n + Math.min(i.have, i.need), 0);
  const need = multi.reduce((n, i) => n + i.need, 0);
  return r.allComplete ? 'Fully signed.' : multi.length ? `${have} of ${need} required signatures present.` : 'Nothing to count yet.';
}

export function initMultisigPage(): void {
  const sampleNote = $('sample-note');
  const stepIds = ['step-create', 'step-share', 'step-sign', 'step-combine'];
  const outIds: Record<string, string> = { 'step-create': 'out-create', 'step-share': 'out-share', 'step-inspect': 'out-inspect', 'step-sign': 'out-inspect', 'step-combine': 'out-combine' };
  const stepEls = stepIds.map((id) => $(id));
  // progress: steps before n are marked done
  const setStep = (n: number): void => {
    stepEls.forEach((el, i) => el.classList.toggle('done', i < n));
  };
  setStep(0);
  const tabs = wireTabs($('steps'), (tab) => {
    for (const out of ['out-create', 'out-share', 'out-inspect', 'out-combine']) $(out).hidden = out !== outIds[tab.id];
  });
  const goTo = (id: string): void => tabs.choose($(id));

  // (1) create
  const keys = $<HTMLTextAreaElement>('keys');
  const m = $<HTMLInputElement>('m');
  const sort = $<HTMLInputElement>('sort');
  const netRadios = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="net"]'));
  // Settings: network and key order
  const head = workHead(document.querySelector<HTMLElement>('.t-work')!);
  const sm = modal('settings', 'Multisig settings');
  sort.className = 'u-switch';
  sort.setAttribute('role', 'switch');
  const sortBox = sort.closest('.t-check');
  sm.body.append(netRadios[0]!.closest('fieldset')!, setRow('sort', 'Sort the keys (BIP 67)', 'Their order then does not matter.', sort));
  sortBox?.remove();
  sm.foot.append(doneButton(sm));
  const chips = (): void => head.chips([`${netRadios.find((r) => r.checked)?.value === 'mainnet' ? 'Mainnet' : 'Testnet'}`, sort.checked ? 'Keys sorted' : 'Keys in the order given']);
  chips();
  head.button.addEventListener('click', () => sm.open(head.button));
  sort.addEventListener('change', chips);
  for (const r of netRadios) r.addEventListener('change', chips);
  const outCreate = $('out-create');
  const outShare = $('out-share');
  const createFileStatus = $('create-file-status');
  const dl = new DownloadLink('Save descriptor (.json)');
  const network = (): 'mainnet' | 'testnet' => (netRadios.find((r) => r.checked)?.value === 'testnet' ? 'testnet' : 'mainnet');
  const showEmpty = (el: HTMLElement, title: string, hint: string): void => {
    clear(el);
    el.append(emptyState(title, hint));
  };
  showEmpty(outCreate, 'No address yet', 'Add the public keys and create the address, or open a descriptor file.');
  showEmpty(outShare, 'Nothing to share yet', 'Create the address first. The descriptor to send to your co-signers appears here.');

  const runCreate = (focus = true): void => {
    chips();
    clear(outCreate);
    clear(outShare);
    dl.revoke();
    try {
      const c = createMultisig({ m: m.value, keysText: keys.value, network: network(), sortKeys: sort.checked });
      const d = c.descriptor;
      fieldMessage(keys, null);
      fieldMessage(m, null);
      dl.set(descriptorFileName(c.core), c.json);
      outCreate.append(
        verdict('ok', `${d.m}-of-${d.n} multisig address created`, `Share the descriptor with your co-signers next. Any ${d.m} of the ${d.n} keys can sign.`),
        card(
          `${d.m}-of-${d.n} multisig address`,
          { status: pill('ok', 'Created') },
          kv([['P2SH address', valueBox(d.address, 'multisig address')]]),
          renderKeyBoard({ m: d.m, n: d.n, have: 0, keys: d.publicKeys.map((k, i) => ({ index: i, publicKeyHex: k, state: 'idle' as const })) }),
          ...c.warnings.map((w) => h('p', { class: 'u-help', text: w })),
        ),
      );
      outShare.append(
        card(
          'Descriptor',
          { actions: [copyButton('descriptor JSON', () => c.json), dl.anchor] },
          h('p', { class: 'u-help', text: 'One small file with the keys, their order and the address. Every co-signer opens it and checks that it gives the same address.' }),
          rawDetails('Details', kv([['Redeem script (hex)', valueBox(d.redeemScript, 'redeem script')], ['Redeem script (readable)', h('code', { class: 't-mono', text: c.asm })], ['scriptPubKey', valueBox(d.scriptPubKey, 'scriptPubKey')]], false), h('pre', { class: 't-pre', attrs: { tabindex: '0', 'aria-label': 'Descriptor JSON' }, text: c.json })),
        ),
      );
      setStep(1);
      announce(`${d.m}-of-${d.n} multisig created. Address ${d.address}.`);
      if (focus) focusResults(outCreate);
    } catch (e) {
      const msg = e instanceof ToolError ? e.message : friendlyError(e);
      outCreate.append(problem(e));
      showEmpty(outShare, 'Nothing to share yet', 'Create the address first. The descriptor to send to your co-signers appears here.');
      if (/key|Key/.test(msg)) fieldMessage(keys, msg);
      else if (/signatures|m must|m is|whole number/i.test(msg)) fieldMessage(m, msg);
      announce(`Problem. ${msg}`);
    }
  };
  $('form-create').addEventListener('submit', (e) => {
    e.preventDefault();
    runCreate();
  });
  guardSecrets([keys]);
  wireDropZone($('drop-create'), {
    onFile: (name, text) => {
      const kind = sniffFile(text);
      if (kind.kind !== 'multisig') throw new Error(`${name} is not a multisig descriptor. Open transaction files in the Sign and Combine steps.`);
      const o = openDescriptor(text);
      const d = o.descriptor;
      if (d.network.name !== 'mainnet' && d.network.name !== 'testnet') throw new Error('This descriptor is for regtest. This page makes mainnet and testnet addresses.');
      keys.value = d.publicKeys.map(bytesToHex).join('\n');
      m.value = String(d.m);
      sort.checked = false;
      for (const r of netRadios) r.checked = r.value === d.network.name;
      createFileStatus.replaceChildren(h('strong', { text: `Opened ${name}. ` }), `${o.formatLabel}. ${o.checksum.text}`);
      goTo('step-create');
      runCreate();
    },
    onError: (msg) => {
      createFileStatus.replaceChildren(h('span', { class: 'bad', text: msg }));
      announce(msg);
    },
  });

  // (3) sign: see who has signed
  const itx = $<HTMLTextAreaElement>('i-tx');
  const idesc = $<HTMLTextAreaElement>('i-desc');
  const outInspect = $('out-inspect');
  const inspectFileStatus = $('inspect-file-status');
  const dlInspect = new DownloadLink('Save file (.json, version 2)');
  const dlInspectPsbt = new DownloadLink('Export PSBT (.psbt.txt)');
  let inspected: OpenedTxFile | null = null;
  showEmpty(outInspect, 'Nothing to check yet', 'Open a transaction file or paste a partly signed transaction.');

  const runInspect = (focus = true): void => {
    clear(outInspect);
    dlInspect.revoke();
    dlInspectPsbt.revoke();
    const isPsbt = !inspected && looksLikePsbt(itx.value);
    fieldMessage(itx, isPsbt ? null : hexFieldProblem(itx.value, 'The transaction'));
    try {
      if (isPsbt) {
        const p = openPsbt(itx.value, network());
        if (!p.opened) throw new ToolError(`This PSBT cannot be checked here: ${p.problem ?? 'an input has no previous transaction.'}`);
        inspected = p.opened;
        inspectFileStatus.replaceChildren(h('strong', { text: 'PSBT read. ' }), `${inspected.file.network.name}. ${inspected.checksum.text}`);
      }
      const r = inspected ? inspectTxFile(inspected.file) : inspectMultisigTx(itx.value, idesc.value);
      if (r.allComplete) outInspect.append(doneCard('Fully signed', `${summaryLine(r)} Every input has enough signatures, so the transaction can be broadcast.`));
      outInspect.append(
        card('Signatures', { status: r.allComplete ? statusMark('ok', 'Fully signed') : pill('wait', 'Not fully signed') }, h('p', { class: 'u-help', text: `${r.inputs.length} input(s), ${r.size} bytes. ${summaryLine(r)}` })),
      );
      if (inspected) {
        dlInspect.set(txFileName(inspected.file), txFileText(inspected.file));
        dlInspectPsbt.set(psbtFileName(inspected.file), psbtTextOf(inspected.file, descriptorsIn(idesc.value)), 'text/plain');
        outInspect.append(card('Transaction file', { actions: [dlInspect.anchor, dlInspectPsbt.anchor] }, kv([['Format', `${inspected.formatLabel}${inspected.legacy ? ' (older: saving writes version 2)' : ''}`], ['Network', inspected.file.network.name], ['Checksum', inspected.checksum.text]], true), inspected.file.note ? h('p', { class: 'u-help', text: `Note: ${inspected.file.note}` }) : null));
      }
      outInspect.append(...r.inputs.map(reportCard));
      outInspect.append(r.txid ? card('Transaction id', {}, kv([['Transaction id', valueBox(r.txid, 'transaction id')]])) : h('p', { class: 'u-help', text: 'The transaction id is final once every input is fully signed, so it is not shown yet.' }));
      setStep(r.allComplete ? 3 : 2);
      announce(`Signatures checked. ${summaryLine(r)}`);
      if (focus) focusResults(outInspect);
    } catch (e) {
      outInspect.append(problem(e));
      announce(`Problem. ${e instanceof ToolError ? e.message : friendlyError(e)}`);
    }
  };
  $('form-inspect').addEventListener('submit', (e) => {
    e.preventDefault();
    runInspect();
  });
  itx.addEventListener('input', () => {
    if (inspected) {
      inspected = null;
      inspectFileStatus.replaceChildren();
    }
    fieldMessage(itx, looksLikePsbt(itx.value) ? null : hexFieldProblem(itx.value, 'The transaction'));
  });
  wireDropZone($('drop-inspect'), {
    onFile: (name, text) => {
      if (looksLikePsbt(text)) {
        inspected = null;
        itx.value = text.trim();
        goTo('step-sign');
        runInspect();
        return;
      }
      const kind = sniffFile(text);
      if (kind.kind === 'multisig') {
        idesc.value = text;
        const det = idesc.closest('details');
        if (det) det.open = true;
        inspectFileStatus.replaceChildren(h('strong', { text: `Opened ${name}. ` }), 'Descriptor loaded.');
        return;
      }
      if (kind.kind !== 'tx') throw new Error(`${name} is not a DogeJS transaction file or descriptor.`);
      inspected = openTxFile(text);
      itx.value = encodeTransactionHex(inspected.file.tx);
      inspectFileStatus.replaceChildren(h('strong', { text: `Opened ${name}. ` }), `${inspected.formatLabel}, ${inspected.file.network.name}. ${inspected.checksum.text}`);
      goTo('step-sign');
      runInspect();
    },
    onError: (msg) => {
      inspected = null;
      inspectFileStatus.replaceChildren(h('span', { class: 'bad', text: msg }));
      announce(msg);
    },
  });

  // (4) combine
  const ctx = $<HTMLTextAreaElement>('c-tx');
  const cdesc = $<HTMLTextAreaElement>('c-desc');
  const outCombine = $('out-combine');
  const combineFileStatus = $('combine-file-status');
  const fileList = $('c-files');
  const dlTx = new DownloadLink('Save hex (.txt)');
  const dlFile = new DownloadLink('Save file (.json, version 2)', 'u-btn sm');
  const dlPsbtOut = new DownloadLink('Export PSBT (.psbt.txt)');
  const sources: Extract<CombineSource, { kind: 'file' }>[] = [];
  showEmpty(outCombine, 'Nothing combined yet', 'Open the files your co-signers sent back, or paste their copies as hex, then press Combine.');

  const renderFiles = (): void => {
    clear(fileList);
    for (const s of sources) {
      const rm = h('button', { class: 't-copy', text: 'Remove', attrs: { type: 'button', 'aria-label': `Remove ${s.name}` } });
      rm.addEventListener('click', () => {
        sources.splice(sources.indexOf(s), 1);
        renderFiles();
        announce(`Removed ${s.name}.`);
        $('file-combine').focus();
      });
      fileList.append(h('li', { class: 'filechip' }, h('span', {}, h('strong', { text: s.name }), ` ${s.file.state}, ${s.file.network.name}`), rm));
    }
  };

  const runCombine = (focus = true): void => {
    clear(outCombine);
    dlTx.revoke();
    dlFile.revoke();
    dlPsbtOut.revoke();
    const split = splitPsbts(ctx.value);
    fieldMessage(ctx, hexFieldProblem(split.rest, 'A copy', true));
    try {
      const hexes = splitBlobs(split.rest);
      const pasted: CombineSource[] = split.psbts.map((t, i) => {
        const p = openPsbt(t, network());
        if (!p.opened) throw new ToolError(`Pasted PSBT ${i + 1} cannot be combined here: ${p.problem ?? 'an input has no previous transaction.'}`);
        return { kind: 'file', name: `Pasted PSBT ${i + 1}`, file: p.opened.file };
      });
      if (sources.length > 0 || pasted.length > 0) {
        const r = combineIntoFile([...sources, ...pasted, ...hexes.map((hex, i): CombineSource => ({ kind: 'hex', name: `Pasted copy ${i + 1}`, hex }))]);
        dlFile.set(txFileName(r.file), txFileText(r.file));
        dlPsbtOut.set(psbtFileName(r.file), psbtTextOf(r.file, descriptorsIn(cdesc.value)), 'text/plain');
        const hex = encodeTransactionHex(r.file.tx);
        dlTx.set('combined-transaction.txt', hex + '\n', 'text/plain');
        if (r.report.allComplete) outCombine.append(doneCard('Enough signatures collected', `Merged ${r.copies} copies. ${summaryLine(r.report)} Save the file and broadcast it with your wallet or the command-line tool.`, dlFile.anchor));
        outCombine.append(
          card(
            r.report.allComplete ? 'Combined: enough signatures' : 'Combined: more signatures needed',
            { status: r.report.allComplete ? statusMark('ok', 'Fully signed') : pill('wait', 'Not fully signed'), actions: r.report.allComplete ? [dlPsbtOut.anchor] : [dlFile.anchor, dlPsbtOut.anchor] },
            h('p', { class: 'u-help', text: `Merged ${r.copies} copies. ${summaryLine(r.report)} The version 2 file holds every signature collected; the command-line tool and the wallet open it too.` }),
            ...r.notes.map((n) => h('p', { class: 'u-help', text: n })),
          ),
          ...r.report.inputs.map(reportCard),
          ...(r.report.txid ? [card('Transaction id', {}, kv([['Transaction id', valueBox(r.report.txid, 'transaction id')]]))] : []),
          card('Combined transaction (hex)', { actions: [copyButton('combined transaction hex', () => hex), dlTx.anchor] }, h('pre', { class: 't-pre', attrs: { tabindex: '0', 'aria-label': 'Combined transaction hex' }, text: hex }), h('p', { class: 'u-help', text: 'Broadcast it with your own wallet, node or the DogeJS command-line tool.' })),
        );
        setStep(r.report.allComplete ? 4 : 2);
        announce(`Combined ${r.copies} copies. ${summaryLine(r.report)}`);
      } else {
        const r = combineSignedCopies(ctx.value, cdesc.value);
        dlTx.set('combined-transaction.txt', r.hex + '\n', 'text/plain');
        if (r.allComplete) outCombine.append(doneCard('Enough signatures collected', `Merged ${r.copies} copies. Every input has enough signatures. Copy the hex below and broadcast it.`));
        outCombine.append(
          card(
            r.allComplete ? 'Combined: enough signatures' : 'Combined: more signatures needed',
            { status: r.allComplete ? statusMark('ok', 'Fully signed') : pill('wait', 'Not fully signed') },
            h('p', { class: 'u-help', text: `Merged ${r.copies} copies. Plain hex has no coin details, so it cannot be saved as a file. Open transaction files to get a version 2 file.` }),
            ...r.notes.map((n) => h('p', { class: 'u-help', text: n })),
          ),
          ...r.inputs.map(reportCard),
          ...(r.txid ? [card('Transaction id', {}, kv([['Transaction id', valueBox(r.txid, 'transaction id')]]))] : []),
          card('Combined transaction (hex)', { actions: [copyButton('combined transaction hex', () => r.hex), dlTx.anchor] }, h('pre', { class: 't-pre', attrs: { tabindex: '0', 'aria-label': 'Combined transaction hex' }, text: r.hex }), h('p', { class: 'u-help', text: 'Broadcast it with your own wallet, node or the DogeJS command-line tool.' })),
        );
        setStep(r.allComplete ? 4 : 2);
        announce(`Combined ${r.copies} copies. ${r.allComplete ? 'Fully signed.' : 'Not fully signed.'}`);
      }
      if (focus) focusResults(outCombine);
    } catch (e) {
      outCombine.append(problem(e));
      announce(`Problem. ${e instanceof ToolError ? e.message : friendlyError(e)}`);
    }
  };
  $('form-combine').addEventListener('submit', (e) => {
    e.preventDefault();
    runCombine();
  });
  ctx.addEventListener('input', () => fieldMessage(ctx, hexFieldProblem(splitPsbts(ctx.value).rest, 'A copy', true)));
  wireDropZone($('drop-combine'), {
    multiple: true,
    onFile: (name, text) => {
      const kind = sniffFile(text);
      if (kind.kind === 'multisig') {
        cdesc.value = text;
        const det = cdesc.closest('details');
        if (det) det.open = true;
        combineFileStatus.replaceChildren(h('strong', { text: `Opened ${name}. ` }), 'Descriptor loaded.');
        return;
      }
      if (looksLikePsbt(text)) {
        const p = openPsbt(text, network());
        if (!p.opened) throw new Error(`${name} cannot be combined here: ${p.problem ?? 'an input has no previous transaction.'}`);
        sources.push({ kind: 'file', name, file: p.opened.file });
        renderFiles();
        combineFileStatus.replaceChildren(h('strong', { text: `Opened ${name}. ` }), `PSBT, ${p.opened.file.state}.`);
        announce(`Opened ${name}. ${sources.length} file${sources.length === 1 ? '' : 's'} ready to combine.`);
        goTo('step-combine');
        return;
      }
      if (kind.kind === 'tx') {
        const o = openTxFile(text);
        sources.push({ kind: 'file', name, file: o.file });
        renderFiles();
        combineFileStatus.replaceChildren(h('strong', { text: `Opened ${name}. ` }), `${o.formatLabel}, ${o.file.state}. ${o.checksum.text}`);
        announce(`Opened ${name}. ${sources.length} file${sources.length === 1 ? '' : 's'} ready to combine.`);
        goTo('step-combine');
        return;
      }
      const t = text.trim();
      if (/^(0x)?[0-9a-fA-F\s]+$/.test(t)) {
        ctx.value = (ctx.value.trim() ? ctx.value.trim() + '\n' : '') + t;
        return;
      }
      throw new Error(`${name} is not a DogeJS transaction file or plain hex.`);
    },
    onError: (msg) => {
      combineFileStatus.replaceChildren(h('span', { class: 'bad', text: msg }));
      announce(msg);
    },
  });

  guardSecrets([idesc, cdesc]);

  wireSample($('load-example'), () => {
    const s = samples.multisig;
    keys.value = s.publicKeys.join('\n');
    m.value = String(s.m);
    for (const r of netRadios) r.checked = r.value === s.network;
    sort.checked = false;
    inspected = null;
    sources.length = 0;
    renderFiles();
    runCreate(false);
    const descriptor = (() => {
      try {
        return createMultisig({ m: s.m, keysText: s.publicKeys.join('\n'), network: s.network as NetworkName as 'testnet' }).json;
      } catch {
        return '';
      }
    })();
    itx.value = s.signedByAHex;
    idesc.value = descriptor;
    ctx.value = `${s.signedByAHex}\n${s.signedByCHex}`;
    cdesc.value = '';
    showSampleBanner(sampleNote, `Example loaded in all steps. ${SAMPLE_NOTE} Sign shows a transaction signed by key 1 only; Combine merges the copies signed by key 1 and key 3.`);
    runInspect(false);
    runCombine(false);
    setStep(4);
    goTo('step-sign');
  });
}
