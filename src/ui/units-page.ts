import { calculateFee, dogeToKoinu, feeBar, koinuToDoge, policyTable, sizePresets, SOURCE_NOTE } from '../lib/units.js';
import { SAMPLE_NOTE, samples } from '../samples.js';
import { $, announce, badMark, card, clear, doneButton, emptyState, fieldMessage, h, kv, modal, okMark, selectEl, setRow, showSampleBanner, svgEl, switchEl, valueBox, wireSample, workHead } from './dom.js';

/** The bar: amount and fee side by side, widths as SVG attributes (no style attributes, so the CSP stays strict). */
export function renderFeeBar(feeKoinu: bigint, amountKoinu: bigint): HTMLElement {
  const b = feeBar(feeKoinu, amountKoinu);
  const svg = svgEl(
    'svg',
    { class: 'feebar-svg t-bar', viewBox: '0 0 100 8', preserveAspectRatio: 'none', role: 'img', 'aria-label': b.sentence },
    svgEl('rect', { class: 'bar-amount', x: '0', y: '0', width: String(b.amountWidth), height: '8' }),
    svgEl('rect', { class: 'bar-fee', x: String(b.amountWidth), y: '0', width: String(b.feeWidth), height: '8' }),
  );
  return h('figure', { class: 'feebar' }, svg, h('figcaption', { class: 't-legend' }, h('span', { class: 'a' }, h('i'), 'Amount'), h('span', { class: 'f' }, h('i'), 'Fee'), h('span', { text: b.sentence })));
}

type Unit = 'doge' | 'koinu';

export function initUnitsPage(): void {
  const sampleNote = $('sample-note');
  const convIn = $<HTMLInputElement>('conv-in');
  const convOut = $<HTMLInputElement>('conv-out');
  const inUnit = $('conv-in-unit');
  const outUnit = $('conv-out-unit');
  const outConvert = $('out-convert');
  const size = $<HTMLInputElement>('size');
  const rate = $<HTMLInputElement>('rate');
  const dust = $<HTMLInputElement>('dust');
  const amount = $<HTMLInputElement>('amount');
  const outFee = $('out-fee');
  let from: Unit = 'doge';
  let group = false;
  let bigUnit: Unit = 'doge';
  const grp = (t: string): string => (group ? t.replace(/^(-?\d+)/, (m) => m.replace(/\B(?=(\d{3})+(?!\d))/g, ',')) : t);

  const unitName = (u: Unit): string => (u === 'doge' ? 'DOGE' : 'koinu');
  const syncLabels = (): void => {
    inUnit.textContent = unitName(from);
    outUnit.textContent = unitName(from === 'doge' ? 'koinu' : 'doge');
    convIn.placeholder = from === 'doge' ? '12.5' : '1250000000';
    convOut.placeholder = from === 'doge' ? '1250000000' : '12.5';
  };

  const emptyConvert = (): void => {
    clear(outConvert);
    convOut.value = '';
    outConvert.append(emptyState('Type an amount', 'The converted value appears as you type.'));
  };
  const runConvert = (): void => {
    if (convIn.value.trim() === '') {
      fieldMessage(convIn, null);
      emptyConvert();
      return;
    }
    const r = from === 'doge' ? dogeToKoinu(convIn.value) : koinuToDoge(convIn.value);
    fieldMessage(convIn, r.ok ? null : r.error);
    clear(outConvert);
    if (!r.ok) {
      convOut.value = '';
      return;
    }
    convOut.value = from === 'doge' ? r.koinuText : r.doge;
    outConvert.append(
      card(
        'Same amount, both units',
        {},
        kv(
          [
            ['DOGE', valueBox(grp(r.doge), 'DOGE')],
            ['DOGE, 8 decimals', valueBox(grp(r.dogeFixed), 'DOGE with 8 decimals')],
            ['Koinu', valueBox(grp(r.koinuText), 'koinu')],
          ],
          true,
        ),
        okMark('Exact: converted with whole numbers, no rounding'),
        r.warning ? h('p', { class: 'u-help', text: r.warning }) : null,
      ),
    );
    announce(`${r.doge} DOGE is ${r.koinuText} koinu.`);
  };
  const swap = (): void => {
    const result = convOut.value;
    from = from === 'doge' ? 'koinu' : 'doge';
    syncLabels();
    convIn.value = result;
    fieldMessage(convIn, null);
    runConvert();
    convIn.focus();
  };

  const runFee = (): void => {
    clear(outFee);
    for (const el of [size, rate, dust, amount]) fieldMessage(el, null);
    if (size.value.trim() === '') {
      outFee.append(emptyState('Enter a transaction size', 'Or pick one of the typical sizes.'));
      return;
    }
    const r = calculateFee({ sizeBytes: size.value, rateDoge: rate.value, dustOutputs: dust.value });
    if (!r.ok) {
      const target = /^Fee rate/.test(r.error) ? rate : /tiny outputs|outputs/i.test(r.error) && !/size/i.test(r.error) ? dust : size;
      fieldMessage(target, r.error);
      return;
    }
    let bar: HTMLElement | null = null;
    if (amount.value.trim() !== '') {
      const a = dogeToKoinu(amount.value);
      if (a.ok) bar = renderFeeBar(r.feeKoinu, a.koinu);
      else fieldMessage(amount, a.error);
    }
    outFee.append(
      card(
        'Fee at this rate',
        { id: 'fee-card' },
        h('p', { class: 't-big' }, bigUnit === 'doge' ? `${r.fee}` : grp(r.feeKoinu.toString()), h('small', { text: bigUnit === 'doge' ? `DOGE (${grp(r.feeKoinu.toString())} koinu)` : `koinu (${r.fee} DOGE)` })),
        r.feeKoinu >= r.minRelayKoinu ? okMark('At or above the relay minimum for this size') : badMark('Below the relay minimum: a default node would not relay it'),
        bar ?? h('p', { class: 'u-help', text: 'Add the amount you plan to send to see the fee next to it.' }),
        kv(
          [
            ['Rate used', `${r.rateKoinuPerKb.toString()} koinu per kB`],
            ['Relay minimum for this size', `${r.minRelay} DOGE (${r.minRelayKoinu.toString()} koinu)`],
            ['At the recommended rate', `${r.recommended} DOGE`],
          ],
          true,
        ),
        ...r.notes.map((n) => h('p', { class: 'u-help', text: n })),
      ),
    );
  };
  convIn.addEventListener('input', runConvert);
  $('swap').addEventListener('click', swap);
  for (const el of [size, rate, dust, amount]) el.addEventListener('input', runFee);
  for (const f of ['form-convert', 'form-fee']) $(f).addEventListener('submit', (e) => e.preventDefault());

  const presets = $('presets');
  for (const p of sizePresets()) {
    const b = h('button', { class: 't-chip', text: `${p.bytes} bytes: ${p.label}`, attrs: { type: 'button' } });
    b.addEventListener('click', () => {
      size.value = String(p.bytes);
      runFee();
      size.focus();
    });
    presets.append(b);
  }

  const tbody = $('policy-body');
  for (const r of policyTable()) {
    tbody.append(h('tr', {}, h('td', { text: r.name }), h('td', { attrs: { 'data-label': 'Constant' } }, h('code', { text: r.constant })), h('td', { class: 't-num', attrs: { 'data-label': 'Value' }, text: r.amount }), h('td', { attrs: { 'data-label': 'Source' } }, h('code', { text: r.source }))));
  }
  $('policy-source').textContent = SOURCE_NOTE;

  // Settings: how the numbers are shown
  const head = workHead(document.querySelector<HTMLElement>('.t-work')!);
  const sm = modal('settings', 'Display settings');
  const bigSel = selectEl('set-big', [['doge', 'DOGE'], ['koinu', 'Koinu (whole numbers)']], bigUnit);
  const groupSw = switchEl('set-group', group);
  sm.body.append(setRow('set-big', 'Fee figure in', 'The large number in the fee result.', bigSel), setRow('set-group', 'Group digits', 'Show 1,250,000,000 instead of 1250000000.', groupSw));
  sm.foot.append(doneButton(sm));
  const chips = (): void => head.chips([`Fee in ${bigUnit === 'doge' ? 'DOGE' : 'koinu'}`, group ? 'Digits grouped' : 'Plain digits']);
  chips();
  head.button.addEventListener('click', () => sm.open(head.button));
  bigSel.addEventListener('change', () => {
    bigUnit = bigSel.value as Unit;
    chips();
    runFee();
  });
  groupSw.addEventListener('change', () => {
    group = groupSw.checked;
    chips();
    runConvert();
    runFee();
  });

  syncLabels();
  emptyConvert();
  runFee();
  wireSample($('load-example'), () => {
    from = 'doge';
    syncLabels();
    convIn.value = samples.units.doge;
    size.value = samples.units.size;
    rate.value = samples.units.rate;
    dust.value = '';
    amount.value = samples.units.doge;
    showSampleBanner(sampleNote, `Example values loaded. ${SAMPLE_NOTE}`);
    runConvert();
    runFee();
  });
}
