import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';

const require = createRequire(new URL('../artifacts/api-server/package.json', import.meta.url));
const { build } = require('esbuild');
await mkdir('.test-build', { recursive: true });
await build({ entryPoints: ['tests/runtime.test.ts'], outfile: '.test-build/runtime.test.cjs', platform: 'node', format: 'cjs', bundle: true, target: 'node22', logLevel: 'warning' });
const result = spawnSync(process.execPath, ['--test', '.test-build/runtime.test.cjs'], { stdio: 'inherit' });
process.exitCode = result.status ?? 1;
