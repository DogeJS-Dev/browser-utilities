import { describe, expect, it, beforeAll } from 'vitest';
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const ENTRIES = ['decode', 'address', 'multisig', 'builder', 'units'];
let out = '';
beforeAll(() => {
  out = mkdtempSync(join(tmpdir(), 'dogejs-bundles-'));
});

describe('bundles', () => {
  for (const name of ENTRIES) {
    it(`${name}.js has no hardcoded http(s) URL except W3C namespaces`, async () => {
      const { bundleOptions } = (await import(/* @vite-ignore */ join(root, 'build.mjs'))) as { bundleOptions(n: string, o: string, w: boolean): Record<string, unknown> };
      const res = await build({ ...bundleOptions(name, join(out, 'x.js'), false), write: false } as never);
      const text = res.outputFiles![0]!.text;
      const urls = text.match(/https?:\/\/[A-Za-z0-9][^\s"'`)\\,]*/g) ?? [];
      const bad = urls.filter((u) => !/^http:\/\/www\.w3\.org\//.test(u));
      expect(bad).toEqual([]);
      expect(text).not.toMatch(/\bXMLHttpRequest\b|\bWebSocket\b|\bsendBeacon\b|\bEventSource\b/);
    });
  }
  it('only the builder bundle can call fetch', async () => {
    const { bundleOptions } = (await import(/* @vite-ignore */ join(root, 'build.mjs'))) as { bundleOptions(n: string, o: string, w: boolean): Record<string, unknown> };
    for (const name of ENTRIES) {
      const res = await build({ ...bundleOptions(name, join(out, 'x.js'), false), write: false } as never);
      const uses = /\bfetch\s*\(|\.fetch\b|globalThis\.fetch/.test(res.outputFiles![0]!.text);
      expect(uses, name).toBe(name === 'builder');
    }
  });
  it('source of the five entries imports the backends only from the builder path', () => {
    const files = readdirSync(join(root, 'src/ui'));
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) {
      const src = readFileSync(join(root, 'src/ui', f), 'utf8');
      expect(src.includes('@dogejs/backends'), f).toBe(false);
    }
  });
});
