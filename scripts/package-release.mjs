import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
const root = realpathSync(process.cwd());
const out = join(root, 'release');
const stage = join(out, 'weavestudio-acquisition-package');
const zip = join(out, 'weavestudio-acquisition-package.zip');
const excluded = new Set(['node_modules', '.git', '.vercel', 'dist', 'release', 'work', '.env', '.env.local', 'test-results', 'playwright-report', '.seller-private', '.worktrees', '__pycache__']);
const excludedPaths = new Set(['docs/buyer/OUTREACH_MESSAGES.md', 'docs/buyer/OUTREACH.md']);
const tracked = execFileSync('git', ['ls-files', '--cached', '--deduplicate', '-z'], { cwd: root, encoding: 'utf8' })
  .split('\0')
  .filter(Boolean)
  .sort();
const sourcePaths = tracked.filter((path) =>
  !excludedPaths.has(path) && !path.split('/').some((part) => excluded.has(part)) &&
  !path.endsWith('.log') && !path.endsWith('.pyc'));

// The index selects deliverable paths. Read their current working-tree bytes.
for (const path of sourcePaths) {
  const source = join(root, path);
  if (!lstatSync(source).isFile() || realpathSync(source) !== source) {
    throw new Error('Acquisition package requires regular, non-linked source files.');
  }
}

rmSync(out, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
const files = sourcePaths.map((path) => {
  const destination = join(stage, path);
  mkdirSync(dirname(destination), { recursive: true });
  copyFileSync(join(root, path), destination);
  const bytes = readFileSync(destination);
  return { path, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
});
writeFileSync(join(stage, 'PACKAGE_MANIFEST.json'), JSON.stringify({ product: 'WeaveStudio', formatVersion: 1, files }, null, 2));
execFileSync('python', [join(root, 'scripts', 'create-deterministic-zip.py'), stage, zip], { stdio: 'inherit' });
console.log(JSON.stringify({ zip: relative(root, zip), fileCount: files.length + 1, zipBytes: statSync(zip).size, sha256: createHash('sha256').update(readFileSync(zip)).digest('hex') }, null, 2));
