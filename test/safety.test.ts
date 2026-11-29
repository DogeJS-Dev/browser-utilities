// @vitest-environment jsdom
import { describe, expect, it, beforeAll } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const PAGES = ['', 'decode', 'address', 'multisig', 'builder', 'units'];
let out = '';

beforeAll(async () => {
  out = mkdtempSync(join(tmpdir(), 'dogejs-tools-'));
  const mod = (await import(/* @vite-ignore */ join(root, 'pages/build-pages.mjs'))) as { writePages(dir: string): string[] };
  // jsdom has no object URLs; the pages make download links for opened files
  (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL ??= () => 'blob:test';
  (URL as unknown as { revokeObjectURL: (u: string) => void }).revokeObjectURL ??= () => undefined;
  mod.writePages(out);
});

const html = (slug: string): string => readFileSync(join(out, slug, 'index.html'), 'utf8');
const doc = (slug: string): Document => new DOMParser().parseFromString(html(slug), 'text/html');

describe('every tool page', () => {
  for (const slug of PAGES) {
    const name = slug || 'index';
    describe(name, () => {
      it('has a strict Content-Security-Policy meta tag', () => {
        const meta = doc(slug).querySelector('meta[http-equiv="Content-Security-Policy"]');
        expect(meta).not.toBeNull();
        const csp = meta!.getAttribute('content')!;
        expect(csp).toMatch(/default-src 'none'/);
        expect(csp).toMatch(/script-src 'self'(;|$)/);
        expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|unsafe-hashes/);
        expect(csp).toMatch(/style-src 'self' https:\/\/fonts\.googleapis\.com;/);
        expect(csp).toMatch(/font-src https:\/\/fonts\.gstatic\.com;/);
        expect(csp).toMatch(/img-src 'self' data:/);
        if (slug === 'builder') expect(csp).toMatch(/connect-src https: http:\/\/localhost:\* http:\/\/127\.0\.0\.1:\*;/);
        else expect(csp).toMatch(/connect-src 'none'/);
      });
      it('has no inline script, inline handler, style attribute or style block', () => {
        const d = doc(slug);
        for (const s of Array.from(d.querySelectorAll('script'))) {
          expect(s.getAttribute('src')).toMatch(/^(\.\.\/)*(js\/)?[a-z]+\.js$/);
          expect(s.textContent?.trim()).toBe('');
        }
        for (const el of Array.from(d.querySelectorAll('*'))) {
          for (const a of Array.from(el.attributes)) expect(a.name.startsWith('on'), `${el.tagName} ${a.name}`).toBe(false);
          expect(el.hasAttribute('style'), el.outerHTML.slice(0, 80)).toBe(false);
        }
        expect(d.querySelector('style')).toBeNull();
      });
      it('loads only its own files plus the Google Fonts stylesheet', () => {
        const d = doc(slug);
        const urls = [...Array.from(d.querySelectorAll('link[rel="stylesheet"][href], link[rel="icon"][href]')).map((l) => l.getAttribute('href')!), ...Array.from(d.querySelectorAll('img[src],script[src]')).map((l) => l.getAttribute('src')!)];
        for (const u of urls) {
          if (/^https?:/.test(u)) expect(u.startsWith('https://fonts.googleapis.com/'), u).toBe(true);
        }
      });
      it('has the header, footer, a v2 main landmark and none of the removed disclaimer text', () => {
        const d = doc(slug);
        expect(d.querySelector('header.top nav a[aria-current="page"]')).not.toBeNull();
        expect(d.querySelector('footer')).not.toBeNull();
        expect(d.querySelector('main#top.ui')).not.toBeNull();
        expect(d.querySelector('.u-pagehead h1, .pr-hero h1')).not.toBeNull();
        expect(d.querySelector('link[href$="ui.css"]')).not.toBeNull();
        expect(d.querySelector('#limits, .phero, .sticker, .note.danger, .safetybar')).toBeNull();
        expect(html(slug)).not.toMatch(/not audited|never paste private keys|experimental/i);
      });
    });
  }

  it('each tool page has an example button, an aria-live results region and labelled controls', () => {
    for (const slug of PAGES.slice(1)) {
      const d = doc(slug);
      expect(d.querySelector('button#load-example'), slug).not.toBeNull();
      expect(d.querySelectorAll('[aria-live="polite"]').length, slug).toBeGreaterThan(0);
      for (const c of Array.from(d.querySelectorAll('input:not([type=radio]):not([type=checkbox]), textarea, select'))) {
        expect(d.querySelector(`label[for="${c.id}"]`), `${slug} #${c.id}`).not.toBeNull();
      }
    }
  });
});

const SECRETISH = /priv|secret|seed|mnemonic|\bwif\b|passphrase|recovery phrase|xprv|dgpv|password/i;

describe('no page has an input intended for a private key or seed phrase', () => {
  const controls = (d: ParentNode): Element[] => Array.from(d.querySelectorAll('input, textarea, select'));
  const describeControl = (d: Document, c: Element): string => {
    const label = c.id ? d.querySelector(`label[for="${c.id}"]`)?.textContent ?? '' : '';
    const wrapped = c.closest('label')?.textContent ?? '';
    return [c.id, c.getAttribute('name'), c.getAttribute('placeholder'), c.getAttribute('aria-label'), c.getAttribute('type'), c.getAttribute('autocomplete') ? '' : '', label, wrapped].join(' | ');
  };
  for (const slug of PAGES) {
    it(`static controls of ${slug || 'index'}`, () => {
      const d = doc(slug);
      for (const c of controls(d)) {
        const desc = describeControl(d, c);
        expect(desc, desc).not.toMatch(SECRETISH);
        expect(c.getAttribute('type')).not.toBe('password');
      }
    });
  }
  it('controls created by the builder script (rows) are not key fields either', async () => {
    const d = doc('builder');
    document.documentElement.innerHTML = d.documentElement.innerHTML;
    const { initBuilderPage } = await import('../src/ui/builder-page.js');
    initBuilderPage();
    document.getElementById('add-utxo')!.click();
    document.getElementById('add-output')!.click();
    const all = controls(document);
    expect(all.length).toBeGreaterThan(20);
    for (const c of all) {
      const desc = describeControl(document, c);
      expect(desc, desc).not.toMatch(SECRETISH);
      expect(c.getAttribute('type')).not.toBe('password');
    }
  });
});


describe('page scripts cannot add inline script or style, or turn text into markup', () => {
  const srcDir = join(process.cwd(), 'src');
  const walk = (d: string): string[] =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.ts') ? [join(d, e.name)] : []));
  const files = walk(srcDir).filter((f) => !f.endsWith('samples.ts'));
  it('has files to scan', () => {
    expect(files.length).toBeGreaterThan(15);
  });
  it('no innerHTML, outerHTML, insertAdjacentHTML, document.write, eval, new Function, style attributes or event-handler attributes', () => {
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write|\beval\s*\(|new Function\s*\(/);
      expect(src, f).not.toMatch(/setAttribute\(\s*['"]style['"]/);
      expect(src, f).not.toMatch(/attrs:\s*\{[^}]*\bstyle\s*:/);
      expect(src, f).not.toMatch(/setAttribute\(\s*['"]on[a-z]+['"]/);
    }
  });
  it('a note in a file is shown as text, never as markup', async () => {
    document.documentElement.innerHTML = '';
    const { createTxFile, decodeTransaction, testnet, serializeTxFile, parseDoge } = await import('@dogejs/core');
    const { samples } = await import('../src/samples.js');
    const base = createTxFile({
      network: testnet,
      tx: decodeTransaction(samples.decode.txHex),
      prevouts: [{ value: parseDoge('50'), script: decodeTransaction(samples.decode.prevTxHex).outputs[0]!.script, prevTxHex: samples.decode.prevTxHex }],
      note: '<img src=x onerror=alert(1)><script>alert(2)</script>',
    });
    const text = serializeTxFile(base);
    const d = new DOMParser().parseFromString(html('decode'), 'text/html');
    document.documentElement.innerHTML = d.documentElement.innerHTML;
    (await import('../src/ui/decode-page.js')).initDecodePage();
    const input = document.getElementById('file-file') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [new File([text], 'n.json')], configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 40));
    const out = document.getElementById('out')!;
    expect(out.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(out.querySelector('img[src="x"], script')).toBeNull();
  });
});
