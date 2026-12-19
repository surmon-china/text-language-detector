import { WorkerEntrypoint } from 'cloudflare:workers';
import {
  createDetector,
  createFastText,
  createLazyPredictor,
  type DetectedLanguage,
  type DetectOptions,
  type LanguageDetectorService,
} from '../src/index.js';
import wasm from '../vendor/fasttext.wasm';
import model from '../vendor/lid.176.ftz';

// Lazily initialized once per isolate; zero network I/O and zero per-request state.
// Failed initializations are not cached, allowing subsequent requests to recover naturally.
const detect = createDetector(createLazyPredictor(() => createFastText(wasm, model)));

/**
 * Cloudflare Worker named RPC entrypoint (`Service Binding`).
 * Bind via `{ "service": "text-language-detector", "entrypoint": "LanguageDetector" }`.
 */
export class LanguageDetector extends WorkerEntrypoint implements LanguageDetectorService {
  detect(text: string, options?: DetectOptions): Promise<DetectedLanguage | null> {
    return detect(text, options);
  }
}

export default {
  fetch(): Response {
    return new Response('Not found', { status: 404 });
  },
};
