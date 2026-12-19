import initialize from '../vendor/fasttext.worker.js';
import { isDetectedLanguage } from './contract.js';

/** Single fastText language candidate with its heuristic confidence score in `[0, 1]`. */
export interface Candidate {
  readonly language: string;
  readonly score: number;
}

/** Synchronous top-2 fastText prediction function backed by a loaded WASM instance. */
export type Predict = (text: string) => readonly Candidate[];

/**
 * fastText `lid.176` uses several historical Wikipedia language codes whose raw values
 * produce wrong semantics if passed directly to `Intl.Locale`:
 * - `als`: Alemannic Wikipedia (`als.wikipedia.org`); `Intl.Locale` maps `als` to Albanian (`sq`),
 *   so remap explicitly to Alemannic (`gsw`).
 * - `sh`: Serbo-Croatian; `Intl.Locale` collapses `sh` into Serbian (`sr`), so preserve `sh`.
 * - `eml`: Deprecated Emilian-Romagnol code split into `egl`/`rgn`; abstain as `und`.
 */
const FASTTEXT_LABEL_ALIASES: Readonly<Record<string, string>> = {
  als: 'gsw',
  sh: 'sh',
  eml: 'und',
};

/**
 * Normalize a raw fastText label (e.g. `"__label__en"`, `"__label__als"`) into a
 * BCP-47 primary language subtag, or `"und"` when invalid/deprecated.
 */
export function languageOf(label: string): string {
  const raw = label.replace(/^__label__/, '');
  const mapped = Object.hasOwn(FASTTEXT_LABEL_ALIASES, raw) ? FASTTEXT_LABEL_ALIASES[raw]! : raw;
  if (!isDetectedLanguage(mapped)) return 'und';
  if (mapped === 'sh') return 'sh';
  try {
    return new Intl.Locale(mapped).language;
  } catch {
    return 'und';
  }
}

/**
 * Instantiate the vendored fastText WASM engine from a compiled `WebAssembly.Module`
 * and quantized model bytes (`lid.176.ftz`).
 *
 * Performs zero network I/O and zero dynamic compilation across Node.js, browsers, and workerd:
 * - Instantiates the pre-compiled `WebAssembly.Module` asynchronously (compatible with browser main threads
 *   as well as `workerd`), rejecting fail-fast to block Emscripten's async `fetch` fallback.
 * - Unlinks the temporary MEMFS `model.bin` immediately after `loadModel` copies weights into C++ heap (~916 KiB saved).
 * - Explicitly frees the C++ prediction vector in `finally` on every call.
 */
export async function createFastText(wasm: WebAssembly.Module, model: ArrayBuffer | Uint8Array): Promise<Predict> {
  const failed = Promise.withResolvers<never>();
  const core = await Promise.race([
    initialize({
      instantiateWasm(imports, receive) {
        WebAssembly.instantiate(wasm, imports)
          .then((instance) => receive(instance, wasm))
          .catch((error) => failed.reject(error));
        return {};
      },
      print: () => {},
      printErr: () => {},
    }),
    failed.promise,
  ]);

  const modelPath = 'model.bin';
  core.FS.writeFile(modelPath, model instanceof Uint8Array ? model : new Uint8Array(model));
  let fastText: InstanceType<typeof core.FastText> | undefined;
  try {
    fastText = new core.FastText();
    fastText.loadModel(modelPath);
  } catch (error) {
    fastText?.delete();
    throw error;
  } finally {
    // Weights are now resident in C++ heap; remove MEMFS copy to reclaim ~916 KiB.
    core.FS.unlink(modelPath);
  }

  return (text) => {
    const predictions = fastText.predict(`${text}\n`, 2, 0);
    try {
      const candidates: Candidate[] = [];
      for (let i = 0; i < predictions.size(); i++) {
        const [score, label] = predictions.get(i);
        candidates.push({ language: languageOf(label), score: Math.min(1, score) });
      }
      return candidates;
    } finally {
      predictions.delete();
    }
  };
}
