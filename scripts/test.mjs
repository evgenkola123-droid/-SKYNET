import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { readdirSync } from 'node:fs';

const require = createRequire(new URL('../artifacts/api-server/package.json', import.meta.url));
const { build } = require('esbuild');
await mkdir('.test-build', { recursive: true });
const tests = readdirSync('tests').filter(name => name.endsWith('.test.ts'));
await build({ entryPoints: tests.map(name => 'tests/' + name), outdir: '.test-build', outExtension: { '.js': '.cjs' }, platform: 'node', format: 'cjs', bundle: true, target: 'node22', logLevel: 'warning', nodePaths: ['artifacts/api-server/node_modules'] });
const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...tests.map(name => '.test-build/' + name.replace(/\.ts$/, '.cjs'))], { stdio: 'inherit' });
process.exitCode = result.status ?? 1;
