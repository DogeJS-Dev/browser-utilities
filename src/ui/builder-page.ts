import {
  buildUnsigned,
  emptyOutputRow,
  emptyUtxoRow,
  type BuilderForm,
  type BuilderNetwork,
  type BuildSuccess,
  type OutputRow,
  type RowError,
  type UtxoRow,
} from '../lib/builder.js';
import { checkEndpointNetwork, loadUtxosFromEndpoint } from '../lib/esplora.js';
import { friendlyError } from '../lib/errors.js';
import { openTxFile, sniffFile, type OpenedTxFile } from '../lib/files.js';
import { builtToFlow, flowAnnouncement } from '../lib/flow.js';
import { ToolError, bytesToHex } from '../lib/hex.js';
import { SAMPLE_NOTE, samples } from '../samples.js';
import { $, DownloadLink, announce, card, clear, copyButton, doneButton, emptyState, errorCard, fieldMessage, focusResults, h, kv, modal, note, rawDetails, selectEl, setRow, showSampleBanner, statusMark, verdict, wireDropZone, wireSample, workHead, type Modal } from './dom.js';
import { amountWithUnit, display, formatAmount, unitName, type DisplayUnit } from './settings.js';
import { pushItems } from '../lib/script-asm.js';
import { renderFeeGuard } from './feeguard-panel.js';
import { guardSecrets } from './secret-guard.js';
import { renderFlow } from './txview.js';
import { classifyScript, formatDoge, getNetwork, scriptToAddress, type CoinSelection } from '@dogejs/core';
import type { BuilderMode } from '../lib/builder.js';

let counter = 0;
const uid = (p: string): string => `${p}-${++counter}`;

type Control = HTMLInputElement | HTMLTextAreaElement;

function field(label: string, input: Control, hint?: string): { el: HTMLElement; input: Control } {
  input.id = uid('f');
  const hintId = hint ? `${input.id}-hint` : '';
  if (hint) input.setAttribute('aria-describedby', hintId);
  const el = h('div', { class: 't-field' }, h('label', { attrs: { for: input.id }, text: label }), input, hint ? h('p', { class: 'u-help', id: hintId, text: hint }) : null);
  return { input, el };
}

const text = (placeholder = ''): HTMLInputElement => h('input', { attrs: { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder } });
const area = (rows = 3, placeholder = ''): HTMLTextAreaElement => h('textarea', { attrs: { rows: String(rows), autocomplete: 'off', spellcheck: 'false', placeholder } });

class UtxoRowView {
  readonly el: HTMLElement;
  readonly prev = area(2, '01000000...');
  readonly vout = text('0');
  readonly txid = text('from the previous transaction');
  readonly value = text('from the previous transaction');
  readonly script = text('76a914...88ac, or an address');
  readonly redeem = text('only for multisig (P2SH) coins');
  readonly uncompressed = h('input', { attrs: { type: 'checkbox' } });
  readonly status = h('p', { class: 'rowstatus' });
  readonly title = h('strong');
  readonly more: HTMLDetailsElement;
  constructor(onChange: () => void, onRemove: (v: UtxoRowView) => void, index: number) {
    const remove = h('button', { class: 't-textbtn danger', text: 'Remove', attrs: { type: 'button' } });
    remove.addEventListener('click', () => onRemove(this));
    this.title.textContent = `Coin ${index + 1}`;
    this.uncompressed.id = uid('unc');
    this.more = h(
      'details',
      { class: 't-plain' },
      h('summary', { text: 'More: redeem script, key type' }),
      field('Redeem script (hex)', this.redeem).el,
      h('div', { class: 't-check' }, this.uncompressed, h('label', { attrs: { for: this.uncompressed.id }, text: 'The address was made from an uncompressed public key (rare; makes the transaction larger)' })),
    );
    this.el = h(
      'div',
      { class: 't-item', attrs: { role: 'group' } },
      h('div', { class: 't-item-head' }, this.title, remove),
      field('Previous transaction (hex), recommended', this.prev).el,
      h('div', { class: 't-grid2' }, field('Output number (vout)', this.vout).el, field('Value in DOGE', this.value).el),
      h('div', { class: 't-grid2' }, field('Transaction id (txid)', this.txid).el, field('scriptPubKey (hex) or address', this.script).el),
      this.more,
      this.status,
    );
    this.el.setAttribute('aria-label', `Coin ${index + 1}`);
    for (const i of [this.prev, this.vout, this.txid, this.value, this.script, this.redeem, this.uncompressed]) {
      i.addEventListener('input', onChange);
      i.addEventListener('change', onChange);
    }
  }
  setIndex(i: number): void {
    this.title.textContent = `Coin ${i + 1}`;
    this.el.setAttribute('aria-label', `Coin ${i + 1}`);
  }
  read(): UtxoRow {
    return {
      txid: this.txid.value,
      vout: this.vout.value,
      valueDoge: this.value.value,
      scriptPubKey: this.script.value,
      prevTxHex: this.prev.value,
      redeemScript: this.redeem.value,
      uncompressed: this.uncompressed.checked,
    };
  }
  write(r: UtxoRow): void {
    this.txid.value = r.txid;
    this.vout.value = r.vout;
    this.value.value = r.valueDoge;
    this.script.value = r.scriptPubKey;
    this.prev.value = r.prevTxHex;
    this.redeem.value = r.redeemScript;
    this.uncompressed.checked = r.uncompressed;
    if (r.redeemScript.trim() !== '' || r.uncompressed) this.more.open = true;
  }
}

class OutputRowView {
  readonly el: HTMLElement;
  readonly address = text('address to pay');
  readonly amount = text('amount in DOGE, for example 10');
  readonly feeFrom = h('input', { attrs: { type: 'checkbox' } });
  readonly title = h('strong');
  readonly amountField: HTMLElement;
  readonly feeFromField: HTMLElement;
  readonly addressField: ReturnType<typeof field>;
  readonly remove: HTMLButtonElement;
  constructor(onChange: () => void, onRemove: (v: OutputRowView) => void, index: number) {
    this.remove = h('button', { class: 't-textbtn danger', text: 'Remove', attrs: { type: 'button' } });
    this.remove.addEventListener('click', () => onRemove(this));
    this.title.textContent = `Payment ${index + 1}`;
    this.feeFrom.id = uid('fee');
    this.addressField = field('Pay to address', this.address);
    this.amountField = field('Amount (DOGE)', this.amount).el;
    this.feeFromField = h('div', { class: 't-check' }, this.feeFrom, h('label', { attrs: { for: this.feeFrom.id }, text: 'Fee from this amount (the person paid receives a little less)' }));
    this.el = h('div', { class: 't-item', attrs: { role: 'group', 'aria-label': `Payment ${index + 1}` } }, h('div', { class: 't-item-head' }, this.title, this.remove), h('div', { class: 't-grid2' }, this.addressField.el, this.amountField), this.feeFromField);
    for (const i of [this.address, this.amount, this.feeFrom]) {
      i.addEventListener('input', onChange);
      i.addEventListener('change', onChange);
    }
  }
  setMode(mode: BuilderMode, index: number): void {
    const sweep = mode === 'sweep';
    this.amountField.hidden = sweep;
    this.feeFromField.hidden = sweep;
    this.remove.hidden = sweep;
    this.el.hidden = sweep && index > 0;
    const label = this.addressField.el.querySelector('label');
    if (label) label.textContent = sweep ? 'Send everything to this address' : 'Pay to address';
    const name = sweep ? 'Destination' : `Payment ${index + 1}`;
    this.title.textContent = name;
    this.el.setAttribute('aria-label', name);
  }
  read(): OutputRow {
    return { address: this.address.value, amountDoge: this.amount.value, feeFromAmount: this.feeFrom.checked };
  }
  write(r: OutputRow): void {
    this.address.value = r.address;
    this.amount.value = r.amountDoge;
    this.feeFrom.checked = r.feeFromAmount === true;
  }
}

const PAYER: Record<string, string> = { you: 'You, on top of the payments', recipients: 'The people paid', sweep: 'The swept amount' };

let exportDialog: Modal | null = null;
function exportModal(): Modal {
  if (!exportDialog || !exportDialog.dialog.isConnected) exportDialog = modal('export-modal', 'Export the unsigned transaction');
  return exportDialog;
}

/** The right-hand summary card and the full-width detail cards below the workspace. */
export function renderSuccess(r: BuildSuccess, dlJson: DownloadLink, dlHex: DownloadLink, dlPsbt: DownloadLink = new DownloadLink('Export PSBT (.psbt.txt)')): { summary: HTMLElement; detail: HTMLElement[] } {
  dlJson.set(`dogejs-tx-${r.network}-unsigned.json`, r.json);
  dlHex.set(`unsigned-${r.network}.hex.txt`, r.hex + '\n', 'text/plain');
  dlPsbt.set(`dogejs-tx-${r.network}-unsigned.psbt.txt`, r.psbt, 'text/plain');
  dlPsbt.anchor.id = 'export-psbt';
  const flow = builtToFlow(r);
  const guardPill = r.guard.available ? statusMark(r.guard.ok ? 'ok' : 'bad', r.guard.ok ? 'Fee guard: pass' : 'Fee guard: fail') : statusMark('na', 'Fee guard: not checked');
  dlJson.anchor.className = 'u-btn sm';
  dlHex.anchor.className = 'u-btn alt sm';
  const feeKoinu = r.built.inputTotal - r.built.outputTotal;
  const guardFail = r.guard.available && !r.guard.ok;

  // the export dialog: file summary, Save and Copy
  const em = exportModal();
  clear(em.body);
  clear(em.foot);
  const copyBtn = copyButton('unsigned transaction hex', () => r.hex, 'u-btn alt sm');
  em.body.append(
    h('div', { class: 't-verdict' }, h('span', { class: 'u-bigcheck', attrs: { 'aria-hidden': 'true' } }), h('div', {}, h('p', { class: 't-verdict-t', text: 'Ready to export' }), h('p', { class: 't-verdict-s', text: 'The file holds the unsigned transaction and the coin details. It holds no keys.' }))),
    h('div', { class: 't-spacer' }),
    kv(
      [
        ['File', `dogejs-tx-${r.network}-unsigned.json (version 2)`],
        ['State', 'Unsigned'],
        ['Network', r.network === 'mainnet' ? 'Mainnet' : 'Testnet'],
        ['Inputs', `${r.built.tx.inputs.length}, ${amountWithUnit(r.built.inputTotal)}`],
        ['Outputs', `${r.built.tx.outputs.length}, ${amountWithUnit(r.built.outputTotal)}`],
        ['Fee', amountWithUnit(feeKoinu)],
        ['Size once signed (estimate)', `${r.estimatedSize} bytes`],
      ],
      true,
    ),
    h('p', { class: 'u-help', text: 'Sign the file in your own wallet or with the command-line tool, or collect signatures on the multisig page.' }),
    h('p', { class: 'u-help', text: 'Export PSBT writes the same transaction in the BIP174 format that other wallets and hardware-wallet tools read. It holds the previous transactions and no keys.' }),
    ...(r.unverifiedCount > 0 ? [note('warn', `${r.unverifiedCount} coin${r.unverifiedCount === 1 ? ' has' : 's have'} no previous transaction, so the PSBT only states ${r.unverifiedCount === 1 ? 'its value' : 'their values'}. Signers, DogeJS included, refuse to sign ${r.unverifiedCount === 1 ? 'that input' : 'those inputs'} until the previous transaction is added.`)] : []),
  );
  em.foot.append(copyBtn, dlHex.anchor, dlPsbt.anchor, dlJson.anchor);

  const exportBtn = h('button', { class: 'u-btn', id: 'export-btn', text: 'Export transaction', attrs: { type: 'button', 'aria-haspopup': 'dialog' } });
  exportBtn.addEventListener('click', () => em.open(exportBtn));
  const summary = card(
    'Summary',
    { id: 'summary-card', status: guardPill },
    guardFail ? verdict('bad', 'Fee guard failed', 'Check the amounts before you sign.') : verdict('ok', 'Unsigned transaction ready', r.guard.available ? 'Every check passed. Sign it in your own wallet.' : 'Built. Sign it in your own wallet.'),
    h('div', { class: 't-bigfee' }, h('span', { class: 't-eyebrow', text: 'Fee' }), h('span', { class: 'v' }, display.unit === 'koinu' ? formatAmount(feeKoinu) : r.feeText, h('small', { text: unitName() }))),
    kv(
      [
        ['Inputs total', amountWithUnit(r.built.inputTotal)],
        ['Outputs total', amountWithUnit(r.built.outputTotal)],
        ['Fee rate', `${r.effectiveRateText} DOGE per kB`],
        ['Size once signed (estimate)', `${r.estimatedSize} bytes`],
        ['Fee paid by', PAYER[r.feePayer.kind] ?? r.feePayer.kind],
      ],
      true,
    ),
    h('p', { class: 'u-help', id: 'fee-payer', text: r.feePayer.text }),
    h('div', { class: 't-exports' }, exportBtn),
    h('p', { class: 'u-help', text: 'Unsigned: sign it in your own wallet or with the command-line tool. The file holds no keys.' }),
  );
  const detail: HTMLElement[] = [
    card('Inputs and outputs', { id: 'flow-card' }, renderFlow(flow)),
    renderFeeGuard(r.guard),
  ];
  if (r.warnings.length) detail.push(card('Notes', { id: 'notes-card' }, h('ul', { class: 't-notes' }, ...r.warnings.map((w) => h('li', { text: w })))));
  detail.push(
    rawDetails(
      'Details',
      h('div', {}, h('p', { class: 't-sub', text: 'Unsigned transaction hex' }), h('pre', { class: 't-pre', attrs: { tabindex: '0', 'aria-label': 'Unsigned transaction hex' }, text: r.hex })),
      kv([
        ['Size, unsigned', `${r.unsignedSize} bytes`],
        ['Fee Core expected', `${r.expectedFee.toString()} koinu${r.discardedChange > 0n ? ` (+ ${r.discardedChange.toString()} koinu of change given to the fee)` : ''}`],
        ['Inputs total', `${r.built.inputTotal.toString()} koinu`],
        ['Outputs total', `${r.built.outputTotal.toString()} koinu`],
        ['Mode', r.built.mode],
      ]),
    ),
  );
  return { summary, detail };
}

function describeErrors(errors: RowError[]): HTMLElement {
  const label = (e: RowError): string =>
    e.kind === 'utxo' ? `Coin ${(e.index ?? 0) + 1}` : e.kind === 'output' ? `Payment ${(e.index ?? 0) + 1}` : e.kind === 'change' ? 'Change address' : e.kind === 'fee' ? 'Fee rate' : e.kind === 'opreturn' ? 'OP_RETURN note' : 'Transaction';
  return errorCard(
    errors.length === 1 ? 'One thing to fix' : `${errors.length} things to fix`,
    h('ul', {}, ...errors.map((e) => h('li', {}, h('strong', { text: `${label(e)}: ` }), e.message))),
  );
}

export function initBuilderPage(): void {
  const utxoHost = $('utxos');
  const outHost = $('outputs');
  const out = $('build-out');
  const sampleNote = $('sample-note');
  const detailHost = $('build-detail');
  const banner = $('mainnet-banner');
  const netRadios = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="net"]'));
  const modeRadios = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="mode"]'));
  const change = $<HTMLInputElement>('change');
  const feeRate = $<HTMLInputElement>('feerate');
  const opReturn = $<HTMLInputElement>('opreturn');
  const selection = $<HTMLSelectElement>('selection');
  const requirePrev = $<HTMLInputElement>('requireprev');
  const fileStatus = $('file-status');
  const dlJson = new DownloadLink('Save file (.json, version 2)');
  const dlHex = new DownloadLink('Save hex (.txt)');
  const dlPsbt = new DownloadLink('Export PSBT (.psbt.txt)');
  const utxoViews: UtxoRowView[] = [];
  const outViews: OutputRowView[] = [];
  let lastAnnounced = '';
  let refreshChips = (): void => undefined;

  const network = (): BuilderNetwork => (netRadios.find((r) => r.checked)?.value === 'mainnet' ? 'mainnet' : 'testnet');
  const mode = (): BuilderMode => (modeRadios.find((r) => r.checked)?.value === 'sweep' ? 'sweep' : 'payments');
  const readForm = (): BuilderForm => ({
    network: network(),
    mode: mode(),
    utxos: utxoViews.map((v) => v.read()),
    outputs: outViews.map((v) => v.read()),
    opReturn: opReturn.value,
    changeAddress: change.value,
    feeRateDoge: feeRate.value,
    selection: selection.value as CoinSelection,
    requirePrevTx: requirePrev.checked,
  });

  const relabel = (): void => {
    utxoViews.forEach((v, i) => v.setIndex(i));
    outViews.forEach((v, i) => v.setMode(mode(), i));
  };

  const applyMode = (): void => {
    const sweep = mode() === 'sweep';
    $('change-wrap').hidden = sweep;
    $('selection-wrap').hidden = sweep;
    $('add-output').hidden = sweep;
    $('sweep-note').hidden = !sweep;
    $('outputs-title').textContent = sweep ? 'Where everything goes' : 'Where the coins go';
    relabel();
  };

  const inlineInputs = (): HTMLElement[] => [change, feeRate, opReturn, ...outViews.flatMap((v) => [v.address, v.amount])];

  const isPristine = (f: BuilderForm): boolean =>
    f.utxos.every((u) => Object.values(u).every((x) => x === '' || x === false)) &&
    f.outputs.every((o) => o.address.trim() === '' && o.amountDoge.trim() === '') &&
    f.changeAddress.trim() === '' &&
    f.opReturn.trim() === '' &&
    f.feeRateDoge.trim() === '';

  const recompute = (focus = false): void => {
    refreshChips();
    banner.hidden = network() !== 'mainnet';
    const form = readForm();
    dlJson.revoke();
    dlHex.revoke();
    dlPsbt.revoke();
    clear(out);
    clear(detailHost);
    for (const v of [...utxoViews, ...outViews]) v.el.classList.remove('has-error');
    for (const el of inlineInputs()) fieldMessage(el, null);
    for (const v of utxoViews) v.status.textContent = '';
    if (isPristine(form)) {
      out.append(emptyState('No transaction yet', 'Add a coin and where it should go. The summary and the fee appear here as you type.'));
      return;
    }
    const r = buildUnsigned(form);
    if (!r.ok) {
      for (const e of r.errors) {
        if (e.kind === 'utxo' && e.index !== undefined) {
          utxoViews[e.index]?.el.classList.add('has-error');
          const v = utxoViews[e.index];
          if (v) v.status.textContent = e.message;
        }
        if (e.kind === 'output' && e.index !== undefined) {
          const v = outViews[e.index];
          v?.el.classList.add('has-error');
          if (v) fieldMessage(/amount|DOGE|dust|small|funds|fee/i.test(e.message) && !/address/i.test(e.message) ? v.amount : v.address, e.message);
        }
        if (e.kind === 'change') fieldMessage(change, e.message);
        if (e.kind === 'fee') fieldMessage(feeRate, e.message);
        if (e.kind === 'opreturn') fieldMessage(opReturn, e.message);
      }
      out.append(describeErrors(r.errors));
      const msg = `${r.errors.length} thing${r.errors.length === 1 ? '' : 's'} to fix. ${r.errors[0]?.message ?? ''}`;
      if (msg !== lastAnnounced) announce(msg);
      lastAnnounced = msg;
      if (focus) focusResults(out);
      return;
    }
    const ok = renderSuccess(r, dlJson, dlHex, dlPsbt);
    out.append(ok.summary);
    detailHost.append(...ok.detail);
    const msg = `Unsigned transaction built. ${flowAnnouncement(builtToFlow(r))} ${r.guard.available ? (r.guard.ok ? 'Fee guard passes.' : 'Fee guard FAILS.') : 'Fee guard not checked.'}`;
    if (msg !== lastAnnounced) announce(msg);
    lastAnnounced = msg;
    if (focus) focusResults(out);
  };

  const addUtxo = (row?: UtxoRow): UtxoRowView => {
    const v = new UtxoRowView(
      () => recompute(),
      (rm) => {
        const i = utxoViews.indexOf(rm);
        utxoViews.splice(i, 1);
        rm.el.remove();
        if (utxoViews.length === 0) addUtxo();
        relabel();
        recompute();
        (utxoViews[Math.min(i, utxoViews.length - 1)] ?? utxoViews[0])?.prev.focus();
        announce('Coin removed.');
      },
      utxoViews.length,
    );
    if (row) v.write(row);
    utxoViews.push(v);
    utxoHost.append(v.el);
    return v;
  };
  const addOutput = (row?: OutputRow): OutputRowView => {
    const v = new OutputRowView(
      () => recompute(),
      (rm) => {
        const i = outViews.indexOf(rm);
        outViews.splice(i, 1);
        rm.el.remove();
        if (outViews.length === 0) addOutput();
        relabel();
        recompute();
        (outViews[Math.min(i, outViews.length - 1)] ?? outViews[0])?.address.focus();
        announce('Payment removed.');
      },
      outViews.length,
    );
    if (row) v.write(row);
    outViews.push(v);
    outHost.append(v.el);
    v.setMode(mode(), outViews.length - 1);
    return v;
  };

  const reset = (): void => {
    for (const v of [...utxoViews, ...outViews]) v.el.remove();
    utxoViews.length = 0;
    outViews.length = 0;
    addUtxo();
    addOutput();
  };
  reset();

  $('add-utxo').addEventListener('click', () => {
    addUtxo().prev.focus();
    recompute();
  });
  $('add-output').addEventListener('click', () => {
    addOutput().address.focus();
    recompute();
  });
  for (const el of [change, feeRate, opReturn, selection, requirePrev, ...netRadios]) {
    el.addEventListener('input', () => recompute());
    el.addEventListener('change', () => recompute());
  }
  for (const r of modeRadios) {
    r.addEventListener('change', () => {
      applyMode();
      recompute();
      announce(mode() === 'sweep' ? 'Send everything: every listed coin goes to one address, and the fee comes out of it.' : 'Send specific amounts.');
    });
  }
  for (const id of ['builder-form', 'builder-form-2']) {
    $(id).addEventListener('submit', (e) => {
      e.preventDefault();
      recompute(true);
    });
  }
  $('clear').addEventListener('click', () => {
    reset();
    change.value = '';
    feeRate.value = '';
    opReturn.value = '';
    fileStatus.replaceChildren();
    sampleNote.hidden = true;
    recompute();
    utxoViews[0]?.prev.focus();
  });

  // secrets: never keep one in any field
  guardSecrets([change, feeRate, opReturn, $<HTMLInputElement>('endpoint'), $<HTMLInputElement>('load-address')]);

  // open a transaction file: fills the form (coins with their previous transactions, outputs, change, fee rate)
  const fillFromFile = (name: string, o: OpenedTxFile): void => {
    const f = o.file;
    if (f.network.name !== 'mainnet' && f.network.name !== 'testnet') throw new Error(`${name} is for ${f.network.name}. This page builds mainnet and testnet transactions.`);
    const net = getNetwork(f.network.name);
    for (const r of netRadios) r.checked = r.value === f.network.name;
    for (const r of modeRadios) r.checked = r.value === 'payments';
    reset();
    utxoViews[0]!.el.remove();
    utxoViews.length = 0;
    for (const i of f.inputs) {
      addUtxo({
        ...emptyUtxoRow(),
        txid: i.txid,
        vout: String(i.vout),
        valueDoge: formatDoge(i.value),
        scriptPubKey: bytesToHex(i.script),
        prevTxHex: i.prevTxHex ?? '',
        redeemScript: i.redeemScript ? bytesToHex(i.redeemScript) : '',
        uncompressed: i.compressed === false,
      });
    }
    outViews[0]!.el.remove();
    outViews.length = 0;
    change.value = '';
    opReturn.value = '';
    const problems: string[] = [];
    f.tx.outputs.forEach((out, idx) => {
      if (classifyScript(out.script).type === 'nulldata') {
        opReturn.value = '0x' + bytesToHex(Uint8Array.from((pushItems(out.script.subarray(1)) ?? []).flatMap((x) => Array.from(x))));
        return;
      }
      let address = '';
      try {
        address = scriptToAddress(out.script, net);
      } catch {
        problems.push(`Output ${idx} has no address and was left out.`);
        return;
      }
      if (idx === f.changeIndex) change.value = address;
      else addOutput({ address, amountDoge: formatDoge(out.value), feeFromAmount: false });
    });
    if (outViews.length === 0) addOutput();
    feeRate.value = f.feeRate !== null ? formatDoge(f.feeRate) : '';
    selection.value = 'all';
    applyMode();
    relabel();
    const notes: string[] = [`The form was filled from the file and the transaction was built again, so check the fee below.`];
    if (f.state !== 'unsigned') notes.push('The file already holds signatures. Building again drops them. To keep signing, use the multisig page or your wallet instead.');
    if (f.changeIndex < 0) notes.push('The file does not mark a change output. Type your change address if you want change.');
    fileStatus.replaceChildren(h('strong', { text: `Opened ${name}. ` }), `${o.formatLabel}, ${f.network.name}. ${o.checksum.text} `, ...notes.concat(problems).map((n) => h('div', { text: n })));
    announce(`Opened ${name}. Form filled.`);
    recompute(true);
  };
  wireDropZone($('drop-file'), {
    onFile: (name, text) => {
      const kind = sniffFile(text);
      if (kind.kind === 'multisig') throw new Error(`${name} is a multisig descriptor. Open it on the multisig page.`);
      if (kind.kind !== 'tx') throw new Error(`${name} is not a DogeJS transaction file.`);
      fillFromFile(name, openTxFile(text));
    },
    onError: (m) => {
      fileStatus.replaceChildren(h('span', { class: 'bad', text: m }));
      announce(m);
    },
  });

  // the only network requests on this page: the user-typed endpoint, and only when a button is pressed
  const loadBtn = $<HTMLButtonElement>('load');
  const checkBtn = $<HTMLButtonElement>('check-net');
  const loadStatus = $('load-status');
  const endpointInput = $<HTMLInputElement>('endpoint');
  const busy = (b: boolean): void => {
    loadBtn.disabled = b;
    checkBtn.disabled = b;
  };
  const checkNetwork = (): void => {
    loadStatus.replaceChildren('Asking the endpoint you typed which network it serves.');
    busy(true);
    checkEndpointNetwork(endpointInput.value, network())
      .then((c) => {
        loadStatus.replaceChildren(h('span', { class: c.matches ? 'ok' : 'bad', text: c.message }));
        announce(c.message);
      })
      .catch((e: unknown) => {
        const msg = e instanceof ToolError ? e.message : friendlyError(e);
        loadStatus.replaceChildren(h('span', { class: 'bad', text: msg }));
        fieldMessage(endpointInput, msg);
        announce(msg);
      })
      .finally(() => {
        busy(false);
        checkBtn.focus();
      });
  };
  checkBtn.addEventListener('click', checkNetwork);
  endpointInput.addEventListener('input', () => fieldMessage(endpointInput, null));
  $('endpoint-form').addEventListener('submit', (e) => {
    e.preventDefault();
    checkNetwork();
  });
  loadBtn.addEventListener('click', () => {
    loadStatus.replaceChildren();
    fieldMessage(endpointInput, null);
    const endpoint = endpointInput.value;
    const address = $<HTMLInputElement>('load-address').value;
    busy(true);
    loadStatus.append('Contacting the endpoint you typed. It is asked which network it serves first; coins load only if that is the selected network.');
    loadUtxosFromEndpoint(endpoint, address, network())
      .then((res) => {
        loadStatus.replaceChildren();
        if (res.rows.length === 0) {
          loadStatus.append(`${res.endpointHost} listed no usable coins for that address.`, ...res.skipped.map((s) => h('div', { text: s })));
          announce('No usable coins found.');
          return;
        }
        // replace the blank starter row if it is the only one
        if (utxoViews.length === 1 && utxoViews[0] && !Object.values(utxoViews[0].read()).some((x) => x === true || (typeof x === 'string' && x.trim() !== ''))) {
          utxoViews[0].el.remove();
          utxoViews.length = 0;
        }
        for (const row of res.rows) addUtxo(row);
        relabel();
        loadStatus.append(
          h('span', { class: 'ok', text: `Loaded ${res.rows.length} coin(s) from ${res.endpointHost}. Each one comes with its previous transaction, so its value and script were verified locally.` }), ...res.skipped.map((s) => h('div', { text: s })),
        );
        announce(`Loaded ${res.rows.length} coins.`);
        recompute();
      })
      .catch((e: unknown) => {
        const msg = e instanceof ToolError ? e.message : friendlyError(e);
        loadStatus.replaceChildren(h('span', { class: 'bad', text: msg }));
        announce(msg);
      })
      .finally(() => {
        busy(false);
        loadBtn.focus();
      });
  });

  // Settings: network, fee rate, coin selection, previous-transaction rule, and the unit amounts are shown in
  const head = workHead(document.querySelector<HTMLElement>('.t-work')!);
  const sm = modal('settings', 'Builder settings');
  const unitSel = selectEl('set-unit', [['doge', 'DOGE'], ['koinu', 'Koinu (whole numbers)']], display.unit);
  const feeField = feeRate.closest('.t-field') as HTMLElement;
  const reqBox = requirePrev.closest('.t-check') as HTMLElement;
  const emptyGrid = feeField.parentElement;
  sm.body.append(netRadios[0]!.closest('fieldset')!, feeField, $('selection-wrap'), reqBox, setRow('set-unit', 'Amounts in', 'Koinu is the smallest unit: 100,000,000 per DOGE.', unitSel));
  if (emptyGrid && emptyGrid.classList.contains('t-grid2')) emptyGrid.remove();
  sm.foot.append(doneButton(sm));
  const chips = (): void => head.chips([network() === 'mainnet' ? 'Mainnet' : 'Testnet', `Fee ${feeRate.value.trim() || '0.01 (recommended)'} DOGE/kB`, display.unit === 'koinu' ? 'Koinu' : 'DOGE', ...(requirePrev.checked ? ['Previous transactions required'] : [])]);
  refreshChips = chips;
  chips();
  head.button.addEventListener('click', () => sm.open(head.button));
  for (const el of [feeRate, requirePrev, ...netRadios]) {
    el.addEventListener('input', chips);
    el.addEventListener('change', chips);
  }
  unitSel.addEventListener('change', () => {
    display.unit = unitSel.value as DisplayUnit;
    chips();
    recompute();
  });

  applyMode();
  recompute();
  wireSample($('load-example'), () => {
    const s = samples.builder;
    for (const r of netRadios) r.checked = r.value === s.network;
    for (const r of modeRadios) r.checked = r.value === 'payments';
    reset();
    applyMode();
    utxoViews[0]!.write({ ...emptyUtxoRow(), vout: s.vout, prevTxHex: s.prevTxHex });
    outViews[0]!.write({ ...emptyOutputRow(), address: s.payTo, amountDoge: s.amount });
    opReturn.value = s.opReturn;
    change.value = s.change;
    feeRate.value = '';
    selection.value = 'all';
    requirePrev.checked = false;
    fileStatus.replaceChildren();
    chips();
    showSampleBanner(sampleNote, `Example loaded. ${SAMPLE_NOTE} One coin of 50 DOGE (verified from its previous transaction), a 10 DOGE payment, an OP_RETURN note and change back.`);
    recompute();
  });
}
