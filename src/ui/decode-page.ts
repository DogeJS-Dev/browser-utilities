import { encodeTransactionHex, type NetworkName } from '@dogejs/core';
import type { DecodedInput, DecodedOutput, DecodedTransaction } from '../lib/decode.js';
import { decodeTx } from '../lib/decode.js';
import { friendlyError } from '../lib/errors.js';
import { CHECKSUM_FAILED, openTxFile, sniffFile, txFileName, txFileText, type ChecksumResult, type OpenedTxFile } from '../lib/files.js';
import { looksLikePsbt, openPsbt, psbtFileName, psbtTextOf, type OpenedPsbt } from '../lib/psbt.js';
import { decodedToFlow, flowAnnouncement, type FileInputSigs } from '../lib/flow.js';
import { ToolError, bytesToHex, cleanHex, hexFieldProblem } from '../lib/hex.js';
import { SAMPLE_NOTE, samples } from '../samples.js';
import { $, DownloadLink, announce, card, clear, copyButton, doneButton, emptyState, errorCard, fieldMessage, focusResults, h, kv, modal, note, pill, selectEl, setRow, showSampleBanner, stat, statusMark, switchEl, tag, valueBox, verdict, wireDropZone, wireSample, workHead } from './dom.js';
import { amountWithUnit, display, unitName, type DisplayUnit } from './settings.js';
import { renderFeeGuard } from './feeguard-panel.js';
import { guardSecrets } from './secret-guard.js';
import { renderFlow } from './txview.js';

function inputCard(i: DecodedInput): HTMLElement {
  const rows: [string, Node | string | null][] = [
    ['Spends', i.coinbase ? 'Nothing: this is a coinbase input (new coins from mining).' : valueBox(`${i.prevTxid}:${i.vout}`, `previous output ${i.index}`)],
    ['Template', h('span', { class: 't-value' }, tag(i.template, i.template === 'nonstandard' ? 'warn' : 'plain'), i.templateLabel)],
    ['scriptSig (readable)', h('code', { class: 't-mono', text: i.scriptSigAsm })],
    ['Sequence', `${i.sequenceHex}${i.sequence === 0xffffffff ? ' (final: lock time does not apply to this input)' : ''}`],
  ];
  if (i.signatures.length) {
    rows.push([
      i.signatures.length === 1 ? 'Signature' : 'Signatures',
      h('ul', { class: 't-notes' }, ...i.signatures.map((s) => h('li', {}, h('code', { class: 't-mono', text: s.hex }), h('br'), `${s.length} bytes, hash type ${s.hashTypeName} (0x${s.hashType.toString(16).padStart(2, '0')})`))),
    ]);
  }
  if (i.publicKeys.length) {
    rows.push([
      i.template === 'p2sh-multisig' ? 'Keys in the redeem script' : 'Public key',
      h('ul', { class: 't-notes' }, ...i.publicKeys.map((k) => h('li', {}, h('code', { class: 't-mono', text: k.hex }), ` (${k.compressed ? 'compressed' : 'uncompressed'})`))),
    ]);
  }
  if (i.redeemScript) {
    rows.push(['Redeem script', h('span', {}, h('code', { class: 't-mono', text: i.redeemScript.asm }), i.redeemScript.m ? h('div', { text: `${i.redeemScript.m}-of-${i.redeemScript.n} multisig; ${i.signatures.length} of ${i.redeemScript.m} signatures present.` }) : null)]);
  }
  if (i.prevout) {
    rows.push(['Value spent', `${amountWithUnit(i.prevout.valueKoinu, 0)} (${i.prevout.valueKoinu.toString()} koinu), from a ${i.prevout.scriptType} output`]);
  }
  if (i.check) {
    rows.push(['Signature check', i.check.valid ? pill('ok', `Valid (${i.check.type})`) : h('span', { class: 't-value' }, pill('bad', 'Not valid'), i.check.reason ?? '')]);
  }
  return h('article', {}, h('p', { class: 't-sub', text: `Input ${i.index}` }), kv(rows));
}

function outputCard(o: DecodedOutput): HTMLElement {
  const rows: [string, Node | string | null][] = [
    ['Amount', h('span', {}, h('strong', { text: amountWithUnit(o.valueKoinu, 0) }), ` (${o.valueKoinu.toString()} koinu)`)],
    ['Script type', tag(o.type, o.type === 'nonstandard' ? 'warn' : 'plain')],
  ];
  if (o.address) rows.push(['Address', valueBox(o.address, `address of output ${o.index}`)]);
  if (o.keyAddress) rows.push(['Address of that key', valueBox(o.keyAddress, `key address of output ${o.index}`)]);
  if (o.multisig) rows.push(['Multisig', `${o.multisig.m}-of-${o.multisig.n}`]);
  if (o.data) {
    rows.push(['OP_RETURN data (hex)', valueBox(o.data.hex || '(empty)')]);
    rows.push(['OP_RETURN data (text)', o.data.utf8 !== null ? h('code', { class: 't-mono', text: o.data.utf8 }) : 'Not printable UTF-8 text.']);
  }
  rows.push(['scriptPubKey (readable)', h('code', { class: 't-mono', text: o.scriptAsm })]);
  for (const n of o.notes) rows.push(['Note', n]);
  return h('article', {}, h('p', { class: 't-sub', text: `Output ${o.index}` }), kv(rows));
}

export interface DecodeView {
  d: DecodedTransaction;
  file?: OpenedTxFile;
}

function fileCard(f: OpenedTxFile): HTMLElement {
  const file = f.file;
  const sigs = sigSummary(file.inputs.map((i) => `${i.signatures.length}/${i.required}`));
  const verified = f.checksum.status === 'verified';
  return card(
    'Transaction file',
    { id: 'file-card', status: statusMark(verified ? 'ok' : 'na', verified ? 'Checksum: verified' : 'Checksum: none in this format') },
    h('p', { class: 'u-help', text: f.checksum.text }),
    kv([
      ['Format', `${f.formatLabel}${f.legacy ? ' (older format: saving writes version 2)' : ''}`],
      ['Network', file.network.name],
      ['State', file.state === 'signed' ? 'Fully signed' : file.state === 'partial' ? 'Partly signed' : 'Unsigned'],
      ['Signatures per input', sigs],
      file.created ? ['Created', file.created] : null,
      file.note ? ['Note (plain text)', file.note] : null,
    ].filter((x): x is [string, string] => x !== null), true),
  );
}

/** "0/1, 1/1" for a few inputs; "0/1 on 30 inputs, 1/1 on 10" when there are many. */
function sigSummary(items: string[]): string {
  if (items.length <= 8) return items.join(', ');
  const counts = new Map<string, number>();
  for (const i of items) counts.set(i, (counts.get(i) ?? 0) + 1);
  return [...counts].map(([k, n]) => `${k} on ${n} input${n === 1 ? '' : 's'}`).join(', ');
}

function sigPill(sig: DecodedTransaction['signatureCheck'], f?: OpenedTxFile): HTMLElement {
  if (f && f.file.state !== 'signed') return pill('wait', f.file.state === 'partial' ? 'Partly signed' : 'Unsigned');
  if (!sig || sig.allValid === null) return pill('plain', 'Signatures not checked');
  return sig.allValid ? statusMark('ok', 'Signatures verified') : statusMark('bad', 'Signature failed');
}

export function renderDecoded(d: DecodedTransaction, f?: OpenedTxFile, rawHex = ''): HTMLElement {
  const root = h('div', { class: 't-res' });
  const net = d.network === 'testnet' ? 'Testnet' : d.network === 'regtest' ? 'Regtest' : 'Mainnet';
  const sig = d.signatureCheck;
  const fileSigs: FileInputSigs[] | undefined = f?.file.inputs.map((i) => ({ required: i.required, have: i.signatures.length, complete: i.complete }));
  const flow = decodedToFlow(d, fileSigs);

  const headline = ((): HTMLElement => {
    if (!d.sanity.ok) return verdict('bad', 'Structure check failed', d.sanity.reason ?? '');
    const pending = f && f.file.state !== 'signed';
    if (pending) return verdict('ok', f.file.state === 'partial' ? 'Partly signed' : 'Unsigned transaction', `${d.inputs.length} input${d.inputs.length === 1 ? '' : 's'}, ${d.outputs.length} output${d.outputs.length === 1 ? '' : 's'}, ${d.size} bytes. It needs ${f.file.state === 'partial' ? 'more' : ''} signatures before it can be sent.`.replace('needs  ', 'needs '));
    if (sig && sig.allValid === false) return verdict('bad', 'A signature does not verify', 'At least one checked input fails. Do not send this transaction.');
    if (sig && sig.allValid === true && !(f && f.file.state !== 'signed')) return verdict('ok', 'Signatures verified', `${d.inputs.length} input${d.inputs.length === 1 ? '' : 's'} checked. ${d.standard.standard ? 'Standard: a default node would relay it.' : 'Not standard: default nodes would not relay it.'}`);
    return verdict('ok', 'Transaction decoded', `${d.inputs.length} input${d.inputs.length === 1 ? '' : 's'}, ${d.outputs.length} output${d.outputs.length === 1 ? '' : 's'}, ${d.size} bytes. Signatures were not checked.`);
  })();
  headline.id = 'tx-verdict';
  root.append(headline);
  root.append(
    card(
      'Transaction',
      { id: 'tx-card', status: sigPill(sig, f) },
      h('div', {}, h('span', { class: 't-eyebrow', text: 'Transaction id' }), h('div', { class: 't-txid' }, h('code', { class: 't-mono val', text: d.txid }), copyButton('transaction id', () => d.txid))),
      h(
        'div',
        { class: 't-stats' },
        stat('Size', `${d.size} bytes`),
        stat('Fee', d.fee ? (display.unit === 'koinu' ? amountWithUnit(d.fee.feeKoinu) : `${d.fee.fee} DOGE`) : 'Unknown', d.fee ? undefined : 'Needs previous transactions'),
        stat('Fee rate', d.fee ? `${d.fee.rate}` : 'Unknown', d.fee ? 'DOGE per kB' : undefined),
        stat('Flow', `${d.inputs.length} \u2192 ${d.outputs.length}`, 'inputs to outputs'),
        stat('Total out', amountWithUnit(d.outputTotalKoinu).replace(` ${unitName()}`, ''), `${unitName()} on ${net.toLowerCase()}`),
      ),
    ),
  );
  if (f) root.append(fileCard(f));
  root.append(card('Inputs and outputs', { id: 'flow-card' }, renderFlow(flow)));
  const guardRows: (HTMLElement | null)[] = [
    h('li', {}, h('span', { class: 'what' }, 'Structure', h('span', { class: 'why', text: d.sanity.ok ? 'Passes the context-free checks.' : (d.sanity.reason ?? '') })), statusMark(d.sanity.ok ? 'ok' : 'bad', d.sanity.ok ? 'Pass' : 'Fail')),
    h('li', {}, h('span', { class: 'what' }, 'Standardness', h('span', { class: 'why', text: d.standard.standard ? 'A default Dogecoin node would relay it, fees permitting.' : `Default nodes would not relay it: ${d.standard.reason ?? ''}` })), statusMark(d.standard.standard ? 'ok' : 'wait', d.standard.standard ? 'Standard' : 'Non-standard')),
  ];
  if (sig) {
    guardRows.push(
      h(
        'li',
        {},
        h('span', { class: 'what' }, 'Signatures', h('span', { class: 'why', text: `${sig.allValid === true ? 'All checked inputs verify.' : sig.allValid === false ? 'At least one input does not verify.' : 'Nothing could be checked.'} ${sig.checked} checked, ${sig.unchecked} without a matching previous transaction.` })),
        f && f.file.state !== 'signed' ? statusMark('wait', 'Incomplete') : statusMark(sig.allValid === true ? 'ok' : sig.allValid === false ? 'bad' : 'na', sig.allValid === true ? 'Verified' : sig.allValid === false ? 'Failed' : 'Not checked'),
      ),
    );
  }
  root.append(
    card(
      'Checks',
      { id: 'checks-card' },
      h('ul', { class: 't-checks' }, ...guardRows),
      d.fee && d.fee.warnings.length ? h('ul', { class: 't-notes' }, ...d.fee.warnings.map((w) => h('li', { text: w }))) : null,
      !d.fee && d.prevTxCount > 0 ? note('info', 'Fee not computed: not every input is covered by the previous transactions you pasted.') : null,
      h('p', { class: 'u-help', text: 'Signatures are checked for the standard templates (P2PKH, P2PK, multisig, P2SH of those). This does not run scripts and does not show that the coins are unspent or will be accepted by the network.' }),
    ),
  );
  if (d.guard) root.append(renderFeeGuard(d.guard));
  root.append(
    h(
      'details',
      { class: 't-details raw', id: 'details', ...(display.expand ? { attrs: { open: '' } } : {}) },
      h('summary', { text: 'Details' }),
      h(
        'div',
        { class: 't-details-body' },
        h('div', {}, h('p', { class: 't-sub', text: `Inputs (${d.inputs.length})` }), h('div', { class: 't-res' }, ...d.inputs.map(inputCard))),
        h('div', {}, h('p', { class: 't-sub', text: `Outputs (${d.outputs.length})` }), h('div', { class: 't-res' }, ...d.outputs.map(outputCard))),
        h('div', {}, h('p', { class: 't-sub', text: 'Transaction fields' }), kv([['Version', String(d.version)], ['Lock time', `${d.locktime}. ${d.locktimeNote}`], ['Addresses shown for', net]])),
        h('div', {}, h('p', { class: 't-sub', text: 'Raw transaction (hex)' }), valueBox(rawHex, 'raw transaction hex')),
      ),
    ),
  );
  return root;
}

/** What the PSBT holds beyond the transaction: network, signatures, finalized inputs, fields a DogeJS file cannot hold. */
export function psbtCard(p: OpenedPsbt, shownFor: NetworkName): HTMLElement {
  const s = p.summary;
  const sigs = sigSummary(s.inputs.map((i) => (i.finalized ? 'final' : i.required === null ? `${i.signatures}` : `${i.signatures}/${i.required}`)));
  const prevs = s.inputs.filter((i) => i.utxo === 'verified').length;
  return card(
    'PSBT',
    { id: 'psbt-card', status: statusMark(s.finalized ? 'ok' : 'wait', s.finalized ? 'Finalized' : 'Not finalized') },
    h('p', { class: 'u-help', text: 'A partially signed transaction (BIP174, version 0). Values and the fee come only from the previous transactions inside it.' }),
    kv([
      ['Network', p.statedNetwork ? p.statedNetwork : `not stated in the PSBT; addresses shown for ${shownFor}`],
      ['Previous transactions', `${prevs} of ${s.inputs.length} inputs`],
      ['Signatures per input', sigs],
      ['Size', `${s.size} bytes`],
      p.dropped.length ? ['Not kept in a DogeJS file', p.dropped.join('; ')] : null,
    ].filter((x): x is [string, string] => x !== null), true),
    p.problem ? note('warn', `Shown as a bare transaction only: ${p.problem}`) : null,
    ...s.warnings.map((w) => note('warn', w)),
  );
}

function netOf(n: string): NetworkName {
  return n === 'testnet' ? 'testnet' : n === 'regtest' ? 'regtest' : 'mainnet';
}

export function initDecodePage(): void {
  const tx = $<HTMLTextAreaElement>('tx');
  const prev = $<HTMLTextAreaElement>('prev');
  const out = $('out');
  const sampleNote = $('sample-note');
  const fileStatus = $('file-status');
  const radios = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="net"]'));
  const network = (): NetworkName => netOf(radios.find((r) => r.checked)?.value ?? 'mainnet');
  let opened: OpenedTxFile | null = null;
  let refreshChips = (): void => undefined;
  const dlFile = new DownloadLink('Save as DogeJS file (.json)');
  const dlPsbt = new DownloadLink('Export PSBT (.psbt.txt)');

  const empty = (): void => {
    clear(out);
    out.append(emptyState('Nothing decoded yet', 'Paste a raw transaction, open a DogeJS transaction file, or load the example.'));
  };

  const run = (focus = true): void => {
    refreshChips();
    clear(out);
    if (tx.value.trim() === '') {
      out.append(emptyState('Nothing to decode', 'Paste a raw transaction in hex first.'));
      fieldMessage(tx, 'Paste a raw transaction in hex first.', 'info');
      return;
    }
    const isPsbt = !opened && looksLikePsbt(tx.value);
    fieldMessage(tx, isPsbt ? null : hexFieldProblem(tx.value, 'The transaction'));
    dlFile.revoke();
    dlPsbt.revoke();
    try {
      let view: HTMLElement;
      let summary: string;
      let fileView: OpenedTxFile | null = opened;
      let psbtView: OpenedPsbt | null = null;
      let hexIn = tx.value;
      if (isPsbt) {
        psbtView = openPsbt(tx.value, network());
        fileView = psbtView.opened;
        if (psbtView.statedNetwork) for (const r of radios) r.checked = r.value === psbtView.statedNetwork;
        hexIn = encodeTransactionHex(fileView ? fileView.file.tx : psbtView.psbt.tx);
      }
      if (fileView) {
        const f = fileView.file;
        const d = decodeTx(hexIn, {
          network: f.network.name as NetworkName,
          prevouts: f.inputs.map((i) => ({ value: i.value, script: i.script, ...(i.redeemScript ? { redeemScript: i.redeemScript } : {}), ...(i.compressed === false ? { compressed: false } : {}) })),
          ...(f.feeRate !== null ? { feeRate: f.feeRate } : {}),
        });
        view = renderDecoded(d, fileView, cleanHex(hexIn));
        summary = `${psbtView ? 'PSBT' : 'File'} decoded. ${flowAnnouncement(decodedToFlow(d))} ${d.guard?.available ? (d.guard.ok ? 'Fee guard passes.' : 'Fee guard FAILS.') : ''}`;
        dlFile.set(txFileName(f), txFileText(f));
        dlPsbt.set(psbtFileName(f), psbtTextOf(f), 'text/plain');
      } else if (psbtView) {
        const prevHex = psbtView.psbt.inputs.flatMap((x) => (x.previousTxBytes ? [bytesToHex(x.previousTxBytes)] : [])).join('\n');
        const d = decodeTx(hexIn, { network: network() as 'mainnet' | 'testnet', prevTxHex: prevHex });
        view = renderDecoded(d, undefined, cleanHex(hexIn));
        summary = `PSBT decoded. ${flowAnnouncement(decodedToFlow(d))}`;
      } else {
        const d = decodeTx(tx.value, { network: network() as 'mainnet' | 'testnet', prevTxHex: prev.value });
        view = renderDecoded(d, undefined, cleanHex(tx.value));
        summary = `Decoded. ${flowAnnouncement(decodedToFlow(d))} ${d.guard?.available ? (d.guard.ok ? 'Fee guard passes.' : 'Fee guard FAILS.') : ''}`;
      }
      if (psbtView) view.insertBefore(psbtCard(psbtView, network()), view.children[1] ?? null);
      if (fileView) {
        view.append(
          card(
            'Save',
            { id: 'save-card', actions: [dlFile.anchor, dlPsbt.anchor] },
            h('p', { class: 'u-help', text: 'The DogeJS file and the PSBT hold the same transaction, signatures and coin details. Other wallets and hardware-wallet tools read the PSBT; the DogeJS tools read both.' }),
          ),
        );
      }
      out.append(view);
      announce(summary);
      if (focus) focusResults(out);
    } catch (e) {
      const msg = e instanceof ToolError ? e.message : friendlyError(e);
      out.append(errorCard('Cannot decode', h('p', { text: msg })));
      announce(`Cannot decode. ${msg}`);
    }
  };

  const forgetFile = (): void => {
    opened = null;
    fileStatus.replaceChildren();
  };

  const showFileProblem = (name: string, message: string, checksum: ChecksumResult | null): void => {
    clear(out);
    out.append(
      errorCard(`Cannot open ${name}`, h('p', { text: message }), checksum ? h('p', { class: 't-flow-meta' }, statusMark('bad', 'Checksum: FAILED'), checksum.text) : null),
    );
    announce(`Cannot open ${name}. ${message}`);
    focusResults(out);
  };

  const onFile = (name: string, text: string): void => {
    if (looksLikePsbt(text)) {
      forgetFile();
      tx.value = text.trim();
      prev.value = '';
      fileStatus.replaceChildren(h('strong', { text: `Opened ${name}. ` }), 'PSBT (BIP174). The transaction box now holds it.');
      run();
      return;
    }
    const kind = sniffFile(text);
    if (kind.kind === 'multisig') {
      showFileProblem(name, 'This is a multisig descriptor, not a transaction. Open it on the multisig page.', null);
      return;
    }
    if (kind.kind !== 'tx') {
      // plain text: treat as hex
      const t = text.trim();
      if (/^(0x)?[0-9a-fA-F\s]+$/.test(t)) {
        forgetFile();
        tx.value = t;
        run();
        return;
      }
      showFileProblem(name, 'This is not a DogeJS transaction file (version 1 or 2) and not plain hex.', null);
      return;
    }
    try {
      opened = openTxFile(text);
    } catch (e) {
      const raw = e instanceof Error ? e.message : 'The file could not be read.';
      const checksum: ChecksumResult | null = /\(FILE_CHECKSUM\)/.test(raw) ? CHECKSUM_FAILED : null;
      showFileProblem(name, raw, checksum);
      return;
    }
    const f = opened.file;
    tx.value = encodeTransactionHex(f.tx);
    prev.value = '';
    for (const r of radios) r.checked = r.value === f.network.name;
    fileStatus.replaceChildren(h('strong', { text: `Opened ${name}. ` }), `${opened.formatLabel}, ${f.network.name}. The transaction box now holds the transaction with the signatures collected so far.`);
    run();
  };

  // Settings: network (the radio group moves into the dialog), amounts in DOGE or koinu, details open or closed
  const work = document.querySelector<HTMLElement>('.t-work')!;
  const head = workHead(work);
  const sm = modal('settings', 'Decoder settings');
  const unitSel = selectEl('set-unit', [['doge', 'DOGE'], ['koinu', 'Koinu (whole numbers)']], display.unit);
  const expand = switchEl('set-expand', display.expand);
  const netGroup = radios[0]!.closest('fieldset')!;
  sm.body.append(netGroup, setRow('set-unit', 'Amounts in', 'Koinu is the smallest unit: 100,000,000 per DOGE.', unitSel), setRow('set-expand', 'Open the details', 'Show inputs, outputs and the raw hex without clicking.', expand));
  sm.foot.append(doneButton(sm));
  const chips = (): void => head.chips([`${network()[0]!.toUpperCase()}${network().slice(1)} addresses`, display.unit === 'koinu' ? 'Koinu' : 'DOGE', ...(display.expand ? ['Details open'] : [])]);
  refreshChips = chips;
  chips();
  head.button.addEventListener('click', () => sm.open(head.button));
  unitSel.addEventListener('change', () => {
    display.unit = unitSel.value as DisplayUnit;
    chips();
    if (tx.value.trim()) run(false);
  });
  expand.addEventListener('change', () => {
    display.expand = expand.checked;
    chips();
    const d = document.getElementById('details') as HTMLDetailsElement | null;
    if (d) d.open = expand.checked;
  });
  for (const r of radios) r.addEventListener('change', chips);

  guardSecrets([tx, prev]);
  tx.addEventListener('input', () => {
    if (opened) forgetFile();
    fieldMessage(tx, looksLikePsbt(tx.value) ? null : hexFieldProblem(tx.value, 'The transaction'));
  });
  prev.addEventListener('input', () => {
    if (opened) forgetFile();
    fieldMessage(prev, hexFieldProblem(prev.value, 'The previous transaction', true));
  });
  $('decode-form').addEventListener('submit', (e) => {
    e.preventDefault();
    run();
  });
  for (const r of radios) r.addEventListener('change', () => tx.value.trim() && run(false));
  $('clear').addEventListener('click', () => {
    tx.value = '';
    prev.value = '';
    forgetFile();
    fieldMessage(tx, null);
    fieldMessage(prev, null);
    empty();
    sampleNote.hidden = true;
    tx.focus();
  });
  wireDropZone($('drop-file'), {
    onFile,
    onError: (m) => {
      fileStatus.replaceChildren(h('span', { class: 'bad', text: m }));
      announce(m);
    },
  });
  empty();
  wireSample($('load-example'), () => {
    forgetFile();
    tx.value = samples.decode.txHex;
    prev.value = samples.decode.prevTxHex;
    for (const r of radios) r.checked = r.value === samples.decode.network;
    const d = $<HTMLDetailsElement>('prev-details');
    d.open = true;
    showSampleBanner(sampleNote, `Example loaded. ${SAMPLE_NOTE} A testnet payment with a note; its previous transaction is in the second box.`);
    run(false);
  });
}
