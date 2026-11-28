/** Small DOM helpers. Everything is built with createElement and textContent: no innerHTML anywhere. */

type Child = Node | string | null | undefined | false;
export interface Props {
  class?: string;
  id?: string;
  text?: string;
  attrs?: Record<string, string>;
  on?: Record<string, (e: Event) => void>;
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.class) el.className = props.class;
  if (props.id) el.id = props.id;
  if (props.text !== undefined) el.textContent = props.text;
  if (props.attrs) for (const [k, v] of Object.entries(props.attrs)) el.setAttribute(k, v);
  if (props.on) for (const [k, fn] of Object.entries(props.on)) el.addEventListener(k, fn);
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return el;
}

export function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

export type Tone = 'ok' | 'warn' | 'bad' | 'info';

/** A small status pill. Colour is never the only signal: the words always say it too. */
export function pill(tone: Tone | MarkKind | 'plain', text: string): HTMLElement {
  return h('span', { class: `t-pill ${tone}`, text });
}

/** One quiet line of text, tinted by tone. Errors use role=alert so screen readers announce them at once. */
export function note(tone: Tone, ...children: Child[]): HTMLElement {
  return h('p', { class: `t-msg ${tone}`, attrs: tone === 'bad' ? { role: 'alert' } : {} }, ...children);
}

/** A calm error card: a title and a list or sentence. Used for things the person has to fix. */
export function errorCard(title: string, ...children: Child[]): HTMLElement {
  return h('section', { class: 't-error', attrs: { role: 'alert' } }, h('h3', { text: title }), ...children);
}

export function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text).then(
        () => true,
        () => false,
      );
    }
  } catch {
    /* fall through */
  }
  return Promise.resolve(false);
}

export function copyButton(label: string, getText: () => string, cls = 't-copy'): HTMLButtonElement {
  const btn = h('button', { class: cls, text: 'Copy', attrs: { type: 'button', 'aria-label': `Copy ${label}` } });
  btn.addEventListener('click', () => {
    void copyText(getText()).then((ok) => {
      btn.textContent = ok ? 'Copied' : 'Copy by hand';
      btn.classList.toggle('done', ok);
      announce(ok ? `Copied ${label}.` : `Could not copy ${label}. Select it and copy by hand.`);
      setTimeout(() => {
        btn.textContent = 'Copy';
        btn.classList.remove('done');
      }, 1800);
    });
  });
  return btn;
}

/** A long value (hex, txid, address) that wraps, with an optional copy button. */
export function valueBox(text: string, copyLabel?: string): HTMLElement {
  return h('span', { class: 't-value' }, h('code', { class: 't-mono val', text }), copyLabel ? copyButton(copyLabel, () => text) : null);
}

/** Label and value rows. `right` aligns the values to the right edge with tabular numbers. */
export function kv(rows: [string, Child][], right = false): HTMLElement {
  const dl = h('dl', { class: `t-rows${right ? ' right' : ''}` });
  for (const [k, v] of rows) {
    if (v === null || v === undefined || v === false) continue;
    dl.append(h('div', {}, h('dt', { text: k }), h('dd', {}, v)));
  }
  return dl;
}

/** A download link backed by a Blob the user clicks, drawn as a button. Call revoke() before making a new one. */
export class DownloadLink {
  #url: string | null = null;
  readonly anchor: HTMLAnchorElement;
  constructor(label: string, cls = 'u-btn alt sm') {
    this.anchor = h('a', { class: cls, text: label, attrs: { download: '', hidden: '' } });
  }
  set(filename: string, content: string, mime = 'application/json'): void {
    this.revoke();
    this.#url = URL.createObjectURL(new Blob([content], { type: mime }));
    this.anchor.href = this.#url;
    this.anchor.download = filename;
    this.anchor.hidden = false;
  }
  revoke(): void {
    if (this.#url) URL.revokeObjectURL(this.#url);
    this.#url = null;
    this.anchor.removeAttribute('href');
    this.anchor.hidden = true;
  }
}

// ---------------------------------------------------------------------------
// shared building blocks of the tool pages

const SVG_NS = 'http://www.w3.org/2000/svg';

export function svgEl(tag: string, attrs: Record<string, string> = {}, ...children: Node[]): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const c of children) el.append(c);
  return el;
}

export type MarkKind = 'ok' | 'bad' | 'wait' | 'na';

/** Status as a small pill with words, so colour is never the only signal. */
export function statusMark(kind: MarkKind, text: string): HTMLElement {
  if (kind === 'ok' || kind === 'bad') return h('span', { class: `${kind === 'ok' ? 'u-ok' : 'u-bad'} t-mark ${kind} mark` }, h('span', { class: 'mark-text', text }));
  return h('span', { class: `t-pill ${kind} mark` }, h('span', { class: 'mark-text', text }));
}

/** A small labelled tag such as P2PKH, change or data. */
export function tag(text: string, tone: Tone | 'plain' = 'plain', title?: string): HTMLElement {
  return h('span', { class: `t-tag tagchip ${tone}`, text, ...(title ? { attrs: { title } } : {}) });
}

/** First and last characters of a long value, joined by an ellipsis. */
export function shortText(full: string, head = 8, tail = 6): string {
  return full.length <= head + tail + 3 ? full : `${full.slice(0, head)}\u2026${full.slice(-tail)}`;
}

/** An address or id shown short; one button shows the full value, another copies it. */
export function addrChip(full: string, label: string, opts: { head?: number; tail?: number; copy?: boolean } = {}): HTMLElement {
  const head = opts.head ?? 8;
  const tail = opts.tail ?? 6;
  const code = h('code', { class: 't-mono val addr-text', text: shortText(full, head, tail) });
  const wrap = h('span', { class: 't-value addr' }, code);
  if (full.length > head + tail + 3) {
    const toggle = h('button', { class: 't-copy', text: 'Full', attrs: { type: 'button', 'aria-expanded': 'false', 'aria-label': `Show full ${label}` } });
    toggle.addEventListener('click', () => {
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(open));
      toggle.textContent = open ? 'Short' : 'Full';
      toggle.setAttribute('aria-label', `${open ? 'Show short' : 'Show full'} ${label}`);
      code.textContent = open ? full : shortText(full, head, tail);
      wrap.classList.toggle('open', open);
    });
    wrap.append(toggle);
  }
  if (opts.copy !== false) wrap.append(copyButton(label, () => full));
  return wrap;
}

/** A results card: title row (with optional status pill and actions) and a body. */
export function card(title: string, opts: { actions?: Node[]; tone?: Tone | undefined; id?: string; status?: Node | null } = {}, ...children: Child[]): HTMLElement {
  const right = [opts.status ?? null, ...(opts.actions ?? [])].filter((x): x is Node => x !== null);
  const head = h('div', { class: 't-card-head' }, h('h3', { text: title }), right.length ? h('div', { class: 't-card-actions' }, ...right) : null);
  return h('section', { class: `u-card t-card${opts.tone ? ' ' + opts.tone : ''}`, ...(opts.id ? { id: opts.id } : {}) }, head, h('div', { class: 't-card-body' }, ...children));
}

/** Expandable raw details (hex, readable script, JSON). Closed by default. */
export function rawDetails(label: string, ...children: Child[]): HTMLDetailsElement {
  return h('details', { class: 't-details raw' }, h('summary', { text: label }), h('div', { class: 't-details-body' }, ...children));
}

/** A friendly empty state: one short line, optionally with a hint. */
export function emptyState(title: string, hint?: string): HTMLElement {
  return h('div', { class: 't-empty' }, h('strong', { text: title }), hint ? h('p', { text: hint }) : null);
}

/** Labelled number for a summary row of stats. */
export function stat(label: string, value: Child, noteText?: string): HTMLElement {
  return h('div', { class: 't-stat' }, h('span', { class: 'l', text: label }), h('span', { class: 'v' }, value), noteText ? h('span', { class: 'n', text: noteText }) : null);
}

let flip = false;
/** Says something to screen readers through the page's polite live region (#announcer). */
export function announce(message: string): void {
  let el = document.getElementById('announcer');
  if (!el) {
    el = h('div', { id: 'announcer', class: 'sr-only', attrs: { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' } });
    document.body.append(el);
  }
  flip = !flip;
  el.textContent = message + (flip ? '\u00a0' : '');
}

/** Moves keyboard focus to the first heading of a results area (or the area itself). */
export function focusResults(area: HTMLElement): void {
  const target = area.querySelector<HTMLElement>('h3, h4') ?? area;
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: false });
}

/** Inline validation message under a field. Pass null to clear it. */
export function fieldMessage(input: HTMLElement, message: string | null, tone: Tone = 'bad'): void {
  const id = `${input.id}-msg`;
  let el = document.getElementById(id);
  if (message === null) {
    el?.remove();
    input.removeAttribute('aria-invalid');
    const d = (input.getAttribute('aria-describedby') ?? '').split(' ').filter((x) => x && x !== id);
    if (d.length) input.setAttribute('aria-describedby', d.join(' '));
    else input.removeAttribute('aria-describedby');
    return;
  }
  if (!el) {
    el = h('p', { id });
    (input.closest('.t-field') ?? input.parentElement)?.append(el);
  }
  el.className = `t-msg ${tone}`;
  el.textContent = message;
  if (tone === 'bad') input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
  const d = new Set((input.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean));
  d.add(id);
  input.setAttribute('aria-describedby', [...d].join(' '));
}

/**
 * Makes a tablist keyboard friendly: arrow keys, Home and End move between tabs and select them.
 * `select(tab)` is called with the chosen tab button; the caller shows the matching panel.
 */
export function wireTabs(list: HTMLElement, select: (tab: HTMLElement) => void): { choose: (tab: HTMLElement, focus?: boolean) => void } {
  const tabs = (): HTMLElement[] => Array.from(list.querySelectorAll<HTMLElement>('[role=tab]'));
  const choose = (tab: HTMLElement, focus = false): void => {
    for (const t of tabs()) {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      const panel = t.getAttribute('aria-controls');
      if (panel) {
        const p = document.getElementById(panel);
        if (p) p.hidden = !on;
      }
    }
    if (focus) tab.focus();
    select(tab);
  };
  for (const t of tabs()) t.addEventListener('click', () => choose(t));
  list.addEventListener('keydown', (e) => {
    const ts = tabs();
    const i = ts.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    let n = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = (i + 1) % ts.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = (i - 1 + ts.length) % ts.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = ts.length - 1;
    if (n < 0) return;
    e.preventDefault();
    choose(ts[n]!, true);
  });
  return { choose };
}

/** Reads a File as text. Refuses files over `maxChars` before reading much of them. */
export function readFileText(file: File, maxChars = 16_000_000): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size > maxChars * 3) {
      reject(new Error(`${file.name} is too large to be a DogeJS file (${Math.round(file.size / 1_000_000)} MB).`));
      return;
    }
    const r = new FileReader();
    r.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    r.onload = () => {
      const bytes = r.result instanceof ArrayBuffer ? new Uint8Array(r.result) : new Uint8Array(0);
      // A binary PSBT (BIP174 .psbt file) is handed on as base64 text, which every page reads.
      if (bytes.length >= 5 && bytes[0] === 0x70 && bytes[1] === 0x73 && bytes[2] === 0x62 && bytes[3] === 0x74 && bytes[4] === 0xff) {
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        resolve(btoa(bin));
        return;
      }
      resolve(new TextDecoder('utf-8').decode(bytes));
    };
    r.readAsArrayBuffer(file);
  });
}

export interface DropZoneOptions {
  multiple?: boolean;
  /** Called with each file's name and text. Throw or reject to show a message. */
  onFile: (name: string, text: string) => void | Promise<void>;
  onError?: (message: string) => void;
}

/**
 * Wires a `.drop` block: its file input and drag-and-drop. Both end in the same callback.
 * The block must hold an `<input type=file>` with a label (the page markup provides both).
 */
export function wireDropZone(zone: HTMLElement, opts: DropZoneOptions): void {
  const input = zone.querySelector<HTMLInputElement>('input[type=file]');
  const handle = async (files: FileList | File[] | null): Promise<void> => {
    const list = files ? Array.from(files) : [];
    if (list.length === 0) return;
    for (const f of opts.multiple ? list : list.slice(0, 1)) {
      try {
        await opts.onFile(f.name, await readFileText(f));
      } catch (e) {
        (opts.onError ?? (() => undefined))(e instanceof Error ? e.message : String(e));
      }
    }
  };
  input?.addEventListener('change', () => {
    void handle(input.files).finally(() => {
      input.value = '';
    });
  });
  const stop = (e: Event): void => {
    e.preventDefault();
    e.stopPropagation();
  };
  for (const ev of ['dragenter', 'dragover']) {
    zone.addEventListener(ev, (e) => {
      stop(e);
      zone.classList.add('is-over');
    });
  }
  zone.addEventListener('dragleave', (e) => {
    stop(e);
    zone.classList.remove('is-over');
  });
  zone.addEventListener('drop', (e) => {
    stop(e);
    zone.classList.remove('is-over');
    void handle((e as DragEvent).dataTransfer?.files ?? null);
  });
}

/** Calls `apply` when the page is opened with #sample (and when the sample button is pressed). */
export function wireSample(button: HTMLElement, apply: () => void): void {
  button.addEventListener('click', apply);
  if (location.hash === '#sample') apply();
}

export function showSampleBanner(container: HTMLElement, note: string): void {
  container.textContent = note;
  container.hidden = false;
}

// ---------------------------------------------------------------------------
// product-screen kit: modals, settings rows, green check and red cross marks

/** Green check (.u-ok) or red cross (.u-bad) with words, so the mark is never the only signal. */
export function okMark(text: string): HTMLElement {
  return h('span', { class: 'u-ok', text });
}
export function badMark(text: string): HTMLElement {
  return h('span', { class: 'u-bad', text });
}
export function mark(ok: boolean, text: string): HTMLElement {
  return ok ? okMark(text) : badMark(text);
}

/** The large animated mark with a title and an optional line, for result headers. state: ok | bad */
export function verdict(state: 'ok' | 'bad', title: string, sub?: string): HTMLElement {
  return h(
    'div',
    { class: `t-verdict ${state}` },
    h('span', { class: `u-bigcheck${state === 'bad' ? ' bad' : ''}`, attrs: { 'aria-hidden': 'true' } }),
    h('div', {}, h('p', { class: 't-verdict-t', text: title }), sub ? h('p', { class: 't-verdict-s', text: sub }) : null),
  );
}

export interface Modal {
  dialog: HTMLDialogElement;
  body: HTMLElement;
  foot: HTMLElement;
  open(from?: HTMLElement | null): void;
  close(): void;
}

/** A native <dialog class="u-modal">. Closes on the X, Escape and a click on the backdrop; focus goes back to the opener. */
export function modal(id: string, title: string, opts: { wide?: boolean } = {}): Modal {
  const tid = `${id}-title`;
  const x = h('button', { class: 'm-x', text: '×', attrs: { type: 'button', 'aria-label': 'Close' } });
  const body = h('div', { class: 'm-body' });
  const foot = h('div', { class: 'm-foot' });
  const dialog = h('dialog', { class: `u-modal${opts.wide ? ' wide' : ''}`, id, attrs: { 'aria-labelledby': tid } }, h('div', { class: 'm-head' }, h('h3', { id: tid, text: title }), x), body, foot);
  let opener: HTMLElement | null = null;
  const close = (): void => {
    if (typeof dialog.close === 'function') {
      if (dialog.open) dialog.close();
    } else dialog.removeAttribute('open');
  };
  x.addEventListener('click', close);
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) close();
  });
  dialog.addEventListener('close', () => {
    if (opener && opener.isConnected) opener.focus();
  });
  (document.querySelector('main.ui') ?? document.body).append(dialog);
  return {
    dialog,
    body,
    foot,
    close,
    open(from) {
      opener = from ?? (document.activeElement as HTMLElement | null);
      if (dialog.open) return;
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    },
  };
}

export function doneButton(m: Modal, label = 'Done'): HTMLButtonElement {
  const b = h('button', { class: 'u-btn sm', text: label, attrs: { type: 'button' } });
  b.addEventListener('click', m.close);
  return b;
}

/** A settings row: title and help on the left, the control on the right. */
export function setRow(forId: string, title: string, help: string | null, control: HTMLElement): HTMLElement {
  return h('div', { class: 'u-set' }, h('label', { attrs: { for: forId } }, h('b', { text: title }), help ? h('small', { text: help }) : null), control);
}

export function switchEl(id: string, on: boolean): HTMLInputElement {
  const i = h('input', { class: 'u-switch', id, attrs: { type: 'checkbox', role: 'switch' } });
  i.checked = on;
  return i;
}

export function selectEl(id: string, options: [string, string][], value: string): HTMLSelectElement {
  const s = h('select', { id, class: 't-set-ctl' }, ...options.map(([v, t]) => h('option', { text: t, attrs: { value: v } })));
  s.value = value;
  return s;
}

/** The "Settings" button with a gear. The caller adds the click handler. */
export function settingsButton(id = 'open-settings'): HTMLButtonElement {
  return h('button', { class: 'u-btn alt sm t-gearbtn', id, attrs: { type: 'button', 'aria-haspopup': 'dialog' } }, h('span', { class: 't-gear', attrs: { 'aria-hidden': 'true' } }), 'Settings');
}

/**
 * Adds a slim head row on top of the workspace (inside `.t-work`): small chips that echo the settings, and the Settings button.
 * Returns the button and a function that rewrites the chips.
 */
export function workHead(work: HTMLElement): { button: HTMLButtonElement; chips: (list: string[]) => void } {
  const button = settingsButton();
  const chipBox = h('p', { class: 't-setchips-row', attrs: { 'aria-label': 'Current settings' } });
  const row = h('div', { class: 't-workhead' }, chipBox, button);
  work.prepend(row);
  return {
    button,
    chips: (list) => {
      clear(chipBox);
      for (const t of list) chipBox.append(h('span', { class: 't-setchip', text: t }));
    },
  };
}
