#!/usr/bin/env node
/**
 * Post-build step: generates dist/sw.js with a versioned precache list so every deploy
 * produces a byte-different service worker (which is how browsers detect updates).
 *
 * - SHELL:   HTML, hashed JS/CSS bundles, manifest, icons, registries (precached on install)
 * - ARCHIVE: Drakken .glb models + turnaround previews (cached on first use, or all at once
 *            via Settings → "Download offline archive")
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const EXCLUDE = [/\.map$/, /^sw\.js$/, /(^|\/)\.[^/]+$/, /validation-report\.json$/, /registry\.schema\.json$/, /^draxis\/packages\//];
const ARCHIVE_RE = [/^models\//, /^draxis\/previews\//];

export function listFiles(dir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(relative(dir, p).split(sep).join('/'));
    }
  };
  walk(dir);
  return out.sort();
}

/** Splits built files into precached shell and on-demand archive lists (relative URLs). */
export function buildPrecacheLists(files) {
  const shell = [];
  const archive = [];
  for (const f of files) {
    if (EXCLUDE.some((re) => re.test(f))) continue;
    (ARCHIVE_RE.some((re) => re.test(f)) ? archive : shell).push(`./${f}`);
  }
  if (shell.includes('./index.html')) shell.unshift('./');
  return { shell, archive };
}

export function computeVersion(distDir, files) {
  const h = createHash('sha256');
  for (const f of files) {
    h.update(f);
    h.update(readFileSync(join(distDir, f)));
  }
  return h.digest('hex').slice(0, 12);
}

export function renderServiceWorker(template, { version, shell, archive }) {
  return template
    .replace("'__VERSION__'", JSON.stringify(version))
    .replace('__SHELL__', JSON.stringify(shell))
    .replace('__ARCHIVE__', JSON.stringify(archive));
}

function main() {
  const here = fileURLToPath(new URL('.', import.meta.url));
  const distDir = resolve(here, '../../dist');
  const files = listFiles(distDir).filter((f) => f !== 'sw.js');
  const lists = buildPrecacheLists(files);
  const version = computeVersion(distDir, files.filter((f) => !EXCLUDE.some((re) => re.test(f))));
  const template = readFileSync(join(here, 'sw-template.js'), 'utf8');
  writeFileSync(join(distDir, 'sw.js'), renderServiceWorker(template, { version, ...lists }));
  const bytes = (list) => list.reduce((n, u) => (u === './' ? n : n + statSync(join(distDir, u.slice(2))).size), 0);
  const mb = (n) => (n / 1048576).toFixed(2);
  console.log(
    `[sw] version ${version}: shell ${lists.shell.length} files (${mb(bytes(lists.shell))} MB), archive ${lists.archive.length} files (${mb(bytes(lists.archive))} MB)`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
