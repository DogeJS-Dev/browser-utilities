import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { shell } from './layout.mjs';
import index from './index.mjs';
import decode from './decode.mjs';
import address from './address.mjs';
import multisig from './multisig.mjs';
import builder from './builder.mjs';
import units from './units.mjs';

/** Writes every tool page under `outDir` (the site's tools folder). */
export function writePages(outDir) {
  const written = [];
  for (const p of [index, decode, address, multisig, builder, units]) {
    const file = join(outDir, p.slug, 'index.html');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, shell(p));
    written.push(file);
  }
  return written;
}
