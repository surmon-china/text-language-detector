import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

// Pin immutable Git blob identities, including the unmodified upstream Emscripten glue.
// Normal builds and tests are completely offline.
const UPSTREAM_BASE =
  'https://raw.githubusercontent.com/yunsii/fasttext.wasm.js/72c72a1462074ea465351596571a4cd87a5f2434/src/';

const ASSETS = [
  {
    source: 'core/fastText.common.js',
    file: 'fasttext.worker.js',
    sha: 'c9021cda3f660203bde01811952649b1728e3b04',
    glue: true,
  },
  {
    source: 'core/fastText.common.wasm',
    file: 'fasttext.wasm',
    sha: 'f3896d4eccb317c74798a1fb1a4026f3eb4d245b',
  },
  {
    source: 'models/language-identification/assets/lid.176.ftz',
    file: 'lid.176.ftz',
    sha: '1fb85b357b22f67f019567f0e7003f4d49bda7a0',
  },
];

// Emscripten's common build treats workerd as an unsupported shell environment and throws.
// Because we always supply instantiateWasm ourselves, only the environment detection branches change.
// Both workerd and Node.js share this deterministic web-style glue path.
const GLUE_EDITS = [
  ['var ENVIRONMENT_IS_WEB=typeof window=="object";', 'var ENVIRONMENT_IS_WEB=true;'],
  [
    'var ENVIRONMENT_IS_NODE=typeof process=="object"&&typeof process.versions=="object"&&typeof process.versions.node=="string";',
    'var ENVIRONMENT_IS_NODE=false;',
  ],
  ['if(!(typeof window=="object"||typeof importScripts=="function"))throw new Error', 'if(false)throw new Error'],
];

function adaptGlue(source, reverse = false) {
  let result = source;
  for (const [before, after] of GLUE_EDITS) {
    const [from, to] = reverse ? [after, before] : [before, after];
    if (result.split(from).length !== 2) {
      throw new Error(`Unexpected Emscripten glue segment: ${from}`);
    }
    result = result.replace(from, to);
  }
  return result;
}

function verifyBlobSha1(bytes, expectedSha) {
  const actual = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
  if (actual !== expectedSha) {
    throw new Error(`Vendored asset SHA-1 mismatch: expected ${expectedSha}, got ${actual}`);
  }
}

const refresh = process.argv.includes('--refresh');
const pendingWrites = [];

for (const asset of ASSETS) {
  const target = new URL(`../vendor/${asset.file}`, import.meta.url);
  if (refresh) {
    const response = await fetch(UPSTREAM_BASE + asset.source);
    if (!response.ok) {
      throw new Error(`Upstream asset fetch failed: ${asset.source} (HTTP ${response.status})`);
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    verifyBlobSha1(bytes, asset.sha);
    pendingWrites.push([target, asset.glue ? Buffer.from(adaptGlue(bytes.toString('utf8'))) : bytes]);
  } else {
    const bytes = await readFile(target);
    verifyBlobSha1(asset.glue ? Buffer.from(adaptGlue(bytes.toString('utf8'), true)) : bytes, asset.sha);
  }
}

for (const [target, bytes] of pendingWrites) {
  await writeFile(target, bytes);
}

console.info('fastText vendored assets verified');
