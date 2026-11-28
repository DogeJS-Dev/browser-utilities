import { inspectAddress, inspectPublicKey, verifyMessageInputs } from '../lib/address-inspect.js';
import { SAMPLE_NOTE, samples } from '../samples.js';
import { $, announce, card, clear, doneButton, emptyState, fieldMessage, h, kv, modal, pill, rawDetails, selectEl, setRow, showSampleBanner, switchEl, tag, valueBox, verdict, wireSample, wireTabs, workHead } from './dom.js';
import { guardSecrets } from './secret-guard.js';
import { display } from './settings.js';

const openIf = (d: HTMLDetailsElement): HTMLDetailsElement => {
  d.open = display.expand;
  return d;
};

const big = (v: HTMLElement): HTMLElement => {
  v.classList.add('big');
  return v;
};

export function initAddressPage(): void {
  let booting = true;
  const say = (m: string): void => {
    if (!booting) announce(m);
  };
  const sampleNote = $('sample-note');
  const address = $<HTMLInputElement>('addr');
  const pub = $<HTMLInputElement>('pubkey');
  const msgAddr = $<HTMLInputElement>('v-addr');
  const msg = $<HTMLTextAreaElement>('v-msg');
  const sig = $<HTMLTextAreaElement>('v-sig');
  const outAddr = $('out-addr');
  const outPub = $('out-pub');
  const outMsg = $('out-msg');
  type Show = 'all' | 'mainnet' | 'testnet' | 'regtest';
  let show: Show = 'all';
  guardSecrets([address, pub, msgAddr, sig]);
  guardSecrets([msg], true);

  const runAddress = (): void => {
    clear(outAddr);
    const r = inspectAddress(address.value);
    if (!r.ok) {
      if (r.secret) address.value = '';
      const blank = address.value.trim() === '';
      fieldMessage(address, blank || r.secret ? null : r.reason);
      if (blank) outAddr.append(emptyState('No address yet', 'Type or paste an address. The result appears as you type.'));
      else outAddr.append(card('Address', { status: pill('bad', 'Not valid') }, big(verdict('bad', 'Not a valid address', r.reason))));
      say(blank ? 'Enter an address.' : r.reason);
      return;
    }
    fieldMessage(address, null);
    const nets = r.networks.join(' or ');
    outAddr.append(
      card(
        'Address',
        { status: pill('ok', 'Valid') },
        big(verdict('ok', 'Valid address', `The checksum is correct. It belongs to ${nets}.`)),
        kv([
          ['Address', valueBox(address.value.trim(), 'address')],
          ['Network', h('span', { class: 't-value' }, ...r.networks.map((n) => tag(n, 'info')))],
          ['Type', r.typeLabel],
          ['hash160', valueBox(r.hash160, 'hash160')],
        ]),
        ...r.notes.map((n) => h('p', { class: 'u-help', text: n })),
        openIf(rawDetails(
          'Details',
          kv([
            ['Version byte', `${r.versionByte} (0x${r.versionByte.toString(16)})`],
            ['scriptPubKey', valueBox(r.scriptPubKeyHex, 'scriptPubKey')],
            ['In readable form', h('code', { class: 't-mono', text: r.scriptPubKeyAsm })],
          ]),
        )),
      ),
    );
    say(`Valid address on ${nets}.`);
  };

  const runPub = (): void => {
    clear(outPub);
    const r = inspectPublicKey(pub.value);
    if (!r.ok) {
      if (r.secret) pub.value = '';
      const blank = pub.value.trim() === '';
      fieldMessage(pub, blank || r.secret ? null : r.reason);
      if (blank) outPub.append(emptyState('No public key yet', 'Paste a public key (66 or 130 hex digits). The addresses appear as you type.'));
      else outPub.append(card('Public key', { status: pill('bad', 'Not valid') }, big(verdict('bad', 'Not a valid public key', r.reason))));
      say(blank ? 'Enter a public key.' : r.reason);
      return;
    }
    fieldMessage(pub, null);
    outPub.append(
      big(verdict('ok', 'Valid public key', `${r.compressed ? 'Compressed' : 'Uncompressed'} form. ${r.forms.length > 1 ? 'Both forms are shown, each with its own addresses.' : ''}`.trim())),
      ...r.forms.map((f, i) =>
        card(
          f.label,
          { status: i === 0 ? pill('ok', `Valid, ${r.compressed ? 'compressed' : 'uncompressed'}`) : null },
          kv([
            ['Public key', valueBox(f.publicKeyHex, `${f.label} public key`)],
            ['hash160', valueBox(f.hash160, 'hash160')],
            show === 'all' || show === 'mainnet' ? ['Mainnet (D...)', valueBox(f.addresses.mainnet, 'mainnet address')] : null,
            show === 'all' || show === 'testnet' ? ['Testnet (n...)', valueBox(f.addresses.testnet, 'testnet address')] : null,
            show === 'all' || show === 'regtest' ? ['Regtest', valueBox(f.addresses.regtest, 'regtest address')] : null,
          ].filter((x): x is [string, HTMLElement] => x !== null)),
        ),
      ),
      ...r.notes.map((n) => h('p', { class: 'u-help', text: n })),
    );
    say('Valid public key.');
  };

  const runMsg = (): void => {
    clear(outMsg);
    const r = verifyMessageInputs(msgAddr.value, msg.value, sig.value);
    if (r.status === 'valid') {
      outMsg.append(card('Signed message', { status: pill('ok', 'Signature valid') }, big(verdict('ok', 'Signature verified', `This exact message was signed by the key behind ${r.address} (${r.network}).`))));
      say('Signature is valid.');
    } else if (r.status === 'invalid') {
      outMsg.append(card('Signed message', { status: pill('bad', 'Does not match') }, big(verdict('bad', 'Signature does not match', r.explanation))));
      say('Signature does not match.');
    } else {
      outMsg.append(emptyState('Nothing to verify yet', r.reason));
      say(r.reason);
    }
  };

  // Settings: which networks the public key shows addresses for, and whether details start open
  const head = workHead(document.querySelector<HTMLElement>('.t-work')!);
  const sm = modal('settings', 'Inspector settings');
  const showSel = selectEl('set-show', [['all', 'All networks'], ['mainnet', 'Mainnet (D...)'], ['testnet', 'Testnet (n...)'], ['regtest', 'Regtest']], show);
  const expand = switchEl('set-expand', display.expand);
  sm.body.append(setRow('set-show', 'Show addresses for', 'Which address formats a public key turns into.', showSel), setRow('set-expand', 'Open the details', 'Show the version byte and the script without clicking.', expand));
  sm.foot.append(doneButton(sm));
  const chips = (): void => head.chips([show === 'all' ? 'All address formats' : `${show[0]!.toUpperCase()}${show.slice(1)} addresses`, ...(display.expand ? ['Details open'] : [])]);
  chips();
  head.button.addEventListener('click', () => sm.open(head.button));
  showSel.addEventListener('change', () => {
    show = showSel.value as Show;
    chips();
    runPub();
  });
  expand.addEventListener('change', () => {
    display.expand = expand.checked;
    chips();
    runAddress();
  });

  // tabs: the left panel switches, and so does the matching result
  const tablist = document.querySelector<HTMLElement>('[role=tablist]')!;
  const outs: Record<string, HTMLElement> = { 'tab-addr': outAddr, 'tab-pub': outPub, 'tab-msg': outMsg };
  const focusFor: Record<string, HTMLElement> = { 'tab-addr': address, 'tab-pub': pub, 'tab-msg': msgAddr };
  const tabs = wireTabs(tablist, (tab) => {
    for (const [id, el] of Object.entries(outs)) el.hidden = id !== tab.id;
  });
  tablist.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[role=tab]');
    if (t) focusFor[t.id]?.focus();
  });

  // address and public key results update as you type; a message is verified when you press the button
  address.addEventListener('input', runAddress);
  pub.addEventListener('input', runPub);
  $('form-addr').addEventListener('submit', (e) => {
    e.preventDefault();
    runAddress();
  });
  $('form-pub').addEventListener('submit', (e) => {
    e.preventDefault();
    runPub();
  });
  $('form-msg').addEventListener('submit', (e) => {
    e.preventDefault();
    runMsg();
  });
  runAddress();
  runPub();
  runMsg();
  booting = false;
  wireSample($('load-example'), () => {
    address.value = samples.address.address;
    pub.value = samples.address.publicKeyHex;
    msgAddr.value = samples.address.address;
    msg.value = samples.address.message;
    sig.value = samples.address.signature;
    showSampleBanner(sampleNote, `Example loaded. ${SAMPLE_NOTE} The address, public key and signed message belong to the same demo key (testnet).`);
    runAddress();
    runPub();
    runMsg();
    tabs.choose($('tab-addr'));
  });
}
