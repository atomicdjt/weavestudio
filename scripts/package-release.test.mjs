import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('acquisition package includes tracked source and excludes untracked and seller-only files', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'weavestudio-package-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = (file, args) => execFileSync(file, args, { cwd: root });
  for (const directory of ['scripts', 'docs/buyer']) mkdirSync(join(root, directory), { recursive: true });
  for (const file of ['package-release.mjs', 'create-deterministic-zip.py']) {
    copyFileSync(new URL(file, import.meta.url), join(root, 'scripts', file));
  }
  writeFileSync(join(root, 'source.txt'), 'Versioned fixture');
  writeFileSync(join(root, 'docs/buyer/OUTREACH.md'), 'Excluded fixture');
  run('git', ['init', '--quiet']);
  run('git', ['add', '--', 'source.txt', 'scripts', 'docs']);
  writeFileSync(join(root, 'personal-notes.txt'), 'Synthetic untracked note');

  run(process.execPath, ['scripts/package-release.mjs']);
  const manifest = JSON.parse(readFileSync(join(root, 'release', 'weavestudio-acquisition-package', 'PACKAGE_MANIFEST.json'), 'utf8'));
  assert.deepEqual(manifest.files.map(({ path }) => path).sort(),
    ['scripts/create-deterministic-zip.py', 'scripts/package-release.mjs', 'source.txt']);

  const zip = join(root, 'release', 'weavestudio-acquisition-package.zip');
  const first = readFileSync(zip);
  run(process.execPath, ['scripts/package-release.mjs']);
  assert.deepEqual(readFileSync(zip), first);
});
