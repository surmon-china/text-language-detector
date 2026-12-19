import { readFile } from 'node:fs/promises';
import type { DetectedLanguage, DetectOptions } from './contract.js';
import { createDetector, createLazyPredictor } from './detect.js';
import { createFastText } from './fasttext.js';

/**
 * Create a standalone detector for Node.js, Bun, or Deno that lazily loads the
 * vendored `fasttext.wasm` and `lid.176.ftz` assets from disk with zero network I/O.
 */
export function createNodeDetector(): (text: string, options?: DetectOptions) => Promise<DetectedLanguage | null> {
  return createDetector(
    createLazyPredictor(async () => {
      const [wasmBytes, modelBytes] = await Promise.all([
        readFile(new URL('../vendor/fasttext.wasm', import.meta.url)),
        readFile(new URL('../vendor/lid.176.ftz', import.meta.url)),
      ]);
      const wasm = await WebAssembly.compile(wasmBytes);
      return createFastText(wasm, modelBytes);
    }),
  );
}

const defaultDetector = createNodeDetector();

/**
 * Detect the language of a text string in Node.js, Bun, or Deno.
 * Lazily initializes a shared fastText WASM instance on first model-path call.
 */
export function detect(text: string, options?: DetectOptions): Promise<DetectedLanguage | null> {
  return defaultDetector(text, options);
}

export * from './index.js';
