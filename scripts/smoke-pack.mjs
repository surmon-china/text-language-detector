import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const workDir = mkdtempSync(join(tmpdir(), 'tld-pack-smoke-'));

try {
  // 1. Pack the real publishable tarball using npm pack (offline).
  const packOutput = execFileSync('npm', ['pack', '--pack-destination', workDir], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const tarballName = packOutput.trim().split('\n').pop();
  assert.ok(tarballName?.endsWith('.tgz'), `unexpected npm pack output: ${packOutput}`);
  const tarballPath = join(workDir, tarballName);

  // 2. Unpack tarball into an isolated consumer project's node_modules (zero network).
  const consumerDir = join(workDir, 'consumer');
  const pkgInstallDir = join(consumerDir, 'node_modules', '@surmon', 'text-language-detector');
  mkdirSync(pkgInstallDir, { recursive: true });
  writeFileSync(join(consumerDir, 'package.json'), JSON.stringify({ name: 'smoke-consumer', type: 'module' }));
  execFileSync('tar', ['-xzf', tarballPath, '-C', pkgInstallDir, '--strip-components=1'], {
    stdio: 'inherit',
  });

  // 3. Verify no dangling .d.ts.map files, no worker deployment entry, and all expected .d.ts declarations exist.
  for (const dts of ['index.d.ts', 'contract.d.ts', 'node.d.ts']) {
    assert.ok(existsSync(join(pkgInstallDir, 'dist', dts)), `missing dist/${dts}`);
    assert.ok(!existsSync(join(pkgInstallDir, 'dist', `${dts}.map`)), `unexpected dangling dist/${dts}.map`);
  }
  assert.ok(!existsSync(join(pkgInstallDir, 'dist', 'worker.js')), 'worker deployment entry must not be in dist/');

  // 4. Execute a real ESM consumer script against the unpacked package.
  const verifyScript = `
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { statSync } from 'node:fs';
import * as root from '@surmon/text-language-detector';
import { DEFAULT_DETECT_OPTIONS, isDetectedLanguage } from '@surmon/text-language-detector/contract';
import { detect } from '@surmon/text-language-detector/node';

// Root & contract exports
assert.equal(typeof root.createDetector, 'function');
assert.equal(typeof root.createFastText, 'function');
assert.equal(typeof root.createLazyPredictor, 'function');
assert.equal(isDetectedLanguage('en'), true);
assert.equal(isDetectedLanguage('und'), false);
assert.equal(Object.isFrozen(DEFAULT_DETECT_OPTIONS), true);
assert.equal(Object.isFrozen(DEFAULT_DETECT_OPTIONS.confidenceFloor), true);
assert.equal(Object.isFrozen(DEFAULT_DETECT_OPTIONS.scriptHint), true);

// Real end-to-end detections: model path, script fast path, and abstention
assert.equal(await detect('How does WebAssembly run inside Cloudflare Workers?'), 'en');
assert.equal(await detect('今日はとても良い天気ですね。'), 'ja');
assert.equal(await detect('https://example.com'), null);
assert.equal(await detect('Bonjour le monde !', { scriptHint: null }), 'fr');

// Asset subpath exports resolve to real binaries
const require = createRequire(import.meta.url);
const wasmPath = require.resolve('@surmon/text-language-detector/assets/fasttext.wasm');
const modelPath = require.resolve('@surmon/text-language-detector/assets/lid.176.ftz');
assert.ok(statSync(wasmPath).size > 400_000, 'fasttext.wasm size unexpected');
assert.ok(statSync(modelPath).size > 900_000, 'lid.176.ftz size unexpected');

console.log('pack smoke verified:', { tarball: ${JSON.stringify(tarballName)}, wasmBytes: statSync(wasmPath).size, modelBytes: statSync(modelPath).size });
`;

  const scriptPath = join(consumerDir, 'verify.mjs');
  writeFileSync(scriptPath, verifyScript);
  execFileSync(process.execPath, [scriptPath], { cwd: consumerDir, stdio: 'inherit' });

  // Also verify tarball stays well under 1.1 MB compressed.
  const tarballBytes = statSync(tarballPath).size;
  assert.ok(tarballBytes < 1_100_000, `tarball unexpectedly large: ${tarballBytes} bytes`);
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
