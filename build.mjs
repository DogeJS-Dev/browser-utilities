// Builds the static tool pages: one self-contained IIFE bundle per tool, the shared stylesheet and the HTML.
// Output goes to dist/ by default. `SITE_DIR=../website npm run build:site` copies it into a checkout of the
// website repository (site/tools). DOGEJS_TOOLS_OUT overrides both.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writePages } from './pages/build-pages.mjs';

const here = dirname(fileURLToPath(import.meta.url));
// Default: dist/ only. `SITE_DIR=../website npm run build:site` writes into a checkout of the website repository (site/tools).
const siteTarget = process.argv.includes('--site') ? resolve(process.env.SITE_DIR ?? (() => { throw new Error('--site needs SITE_DIR=<checkout of the website repository>'); })(), 'site/tools') : null;
const out = resolve(process.env.DOGEJS_TOOLS_OUT ?? siteTarget ?? join(here, 'dist'));
export const ENTRIES = ['decode', 'address', 'multisig', 'builder', 'units'];

export function bundleOptions(name, outfile, write = true) {
  return {
    entryPoints: [join(here, 'src/entries', `${name}.ts`)],
    bundle: true,
    format: 'iife',
    target: 'es2022',
    minify: true,
    legalComments: 'none',
    platform: 'browser',
    outfile,
    write,
    logLevel: 'warning',
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  mkdirSync(join(out, 'js'), { recursive: true });
  for (const name of ENTRIES) {
    await build(bundleOptions(name, join(out, 'js', `${name}.js`)));
    const file = join(out, 'js', `${name}.js`);
    const raw = statSync(file).size;
    const gz = gzipSync(readFileSync(file)).length;
    console.log(`js/${name}.js  ${raw} bytes  (${gz} gzipped)`);
  }
  copyFileSync(join(here, 'static/tools.css'), join(out, 'tools.css'));
  for (const f of writePages(out)) console.log(f.replace(out, '.'));
  console.log(`\nwritten to ${out}`);
}
