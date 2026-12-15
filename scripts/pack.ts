// Builds the npm package in target/npm. Node does not run TypeScript from node_modules, so the sources are compiled;
// the folder layout stays the same because the code finds web/dist, hook and package.json relative to itself.
import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'target/npm');

rmSync(OUT, { recursive: true, force: true });
execFileSync(process.execPath, [join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', join(ROOT, 'tsconfig.npm.json')], { stdio: 'inherit' });
for (const p of ['hook/fa-hook.sh', 'hook/fa-ask.sh', 'web/dist', 'test/fixtures', 'LICENSE', 'README.md', 'CHANGELOG.md']) {
  cpSync(join(ROOT, p), join(OUT, p), { recursive: true });
}

const { name, version, license, type, engines, dependencies } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const { description, author, homepage, keywords } = JSON.parse(readFileSync(join(ROOT, '.claude-plugin/plugin.json'), 'utf8'));
writeFileSync(join(OUT, 'package.json'), JSON.stringify({
  name, version, description, keywords, homepage, license, author,
  repository: { type: 'git', url: `git+${homepage}.git` },
  type, bin: { [name]: 'src/cli.js' }, engines, dependencies,
}, null, 2) + '\n');
