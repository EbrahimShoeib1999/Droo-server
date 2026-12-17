#!/usr/bin/env node
/**
 * Fails when the repository carries the obfuscated loader that was appended to
 * four files in d4e21b1 (prisma/seed.ts and three scripts).
 *
 * The loader is a blockchain-hosted EtherHiding stub: it stashes require/module
 * on globals, silences the console, reads a payload out of a BSC transaction and
 * eval()s it. Any file that runs on import (build scripts, seeds) executes it, so
 * a build machine runs attacker code. These markers are the ones its variants
 * share; a match means the file needs a human look, not a rewrite.
 *
 * Run: npm run check:security
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const SKIP = new Set(['node_modules', '.git', 'dist', 'coverage', '.next']);
const SELF = 'scripts/check-no-obfuscated-loader.mjs';
// split so this file does not match its own patterns
const MARKERS = [
  '5-2020' + '-du',
  '_' + '$_',
  'NgR(' + '2302)',
  '8l%S' + 'ljl',
  '596dcc9fda875309' + 'ff85eba09cf5a97d',
  '___' + 'dirname',
  'global.' + '_p_t',
  'eth_getBlock' + 'ByNumber',
];
const TEXT = /\.(ts|tsx|js|mjs|cjs|json|sql|md|yml|yaml|sh|prisma)$/;

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (SKIP.has(entry)) continue;
    const path = join(dir, entry);
    const stat = statSync(path);
    if (stat.isDirectory()) yield* walk(path);
    else if (TEXT.test(entry) && stat.size < 5_000_000) yield path;
  }
}

const hits = [];
for (const file of walk(ROOT)) {
  if (relative(ROOT, file) === SELF) continue;
  const text = readFileSync(file, 'utf8');
  for (const marker of MARKERS) {
    if (text.includes(marker)) hits.push(`${relative(ROOT, file)}: ${marker}`);
  }
  const suspiciousLine = text
    .split('\n')
    .some((line) => line.length > 3000 && (line.includes('eval(') || line.includes('atob(')));
  if (suspiciousLine) hits.push(`${relative(ROOT, file)}: very long line with eval()/atob()`);
}

if (hits.length > 0) {
  console.error('[security] obfuscated loader markers found:');
  for (const hit of hits) console.error(`  ${hit}`);
  process.exit(1);
}
console.log('[security] no obfuscated loader markers found');
