# text-language-detector

**English** · [简体中文](./README.zh-CN.md) · [AI Reference (`llms.txt`)](./llms.txt) · [Changelog](./CHANGELOG.md)

Zero-network text language detector powered by **fastText WASM (`lid.176.ftz`)** — works as a universal npm package (Node.js / Bun / Deno / Vercel / Browser) or a directly deployable **Cloudflare Worker private RPC** service.

- **176 upstream model labels** out of the box via quantized `lid.176.ftz` (~916 KiB)
- **Universal WebAssembly runtime** — runs offline in Node.js, Bun, Deno, browsers / Web Workers, and Cloudflare Workers (`workerd`) with zero runtime network fetches
- **Sub-millisecond hot path** — ~0.019 ms warm mean in Node.js (`pnpm bench`); 1.70 ms warm mean / 3 ms p95 over Cloudflare Service Binding RPC
- **Abstains instead of guessing** — conservative single-language script fast path (`ja`, `ko`, `th`, `km`, `lo`, `si`) + dynamic confidence floor + top-2 margin guard
- **Zero-WASM RPC contract** — import `@surmon/text-language-detector/contract` in caller Workers so 0 bytes of WASM/model enter your app bundle
- **Minimalist API** — one method: `detect(text, options?) => Promise<DetectedLanguage | null>`

---

## Quick Start

```bash
pnpm add @surmon/text-language-detector
```

> **Runtime support**: ESM-only (`"type": "module"`, Node.js `>=22`; CommonJS projects can use dynamic `await import('@surmon/text-language-detector/node')`). Verified on Node.js 22/24/25, Bun, and Deno (when using a local `node_modules` install on Deno, grant read access via `--allow-read`).

### 1. Node.js / Bun / Deno / Vercel

```ts
import { detect } from '@surmon/text-language-detector/node';

await detect('How does WebAssembly run inside Cloudflare Workers?'); // 'en'
await detect('这篇文章介绍了如何在边缘节点上运行语言识别模型。'); // 'zh'
await detect('今日はとても良い天気ですね。'); // 'ja'
await detect('https://github.com/surmon-china/text-language-detector'); // null
```

Works identically inside **Vercel Node.js Functions**, AWS Lambda, or any Node-compatible serverless runtime — just import `detect` from `@surmon/text-language-detector/node` in your route handler.

With domain-specific `ignoreTerms` (excluded from script-ratio checks and effective letter-count confidence bucketing, never stripped from the text passed to fastText):

```ts
await detect('Kubernetes Ingress สอนอะไร', {
  scriptHint: { ignoreTerms: ['Kubernetes', 'Ingress'] },
});
// 'th' (resolved immediately on the script fast path without loading WASM)
```

### 2. Browser / Web Worker (Vite, etc.)

Runs 100% client-side in browsers (~950 KiB gzip total, zero backend API):

```ts
import { createDetector, createFastText, createLazyPredictor } from '@surmon/text-language-detector';
import wasmUrl from '@surmon/text-language-detector/assets/fasttext.wasm?url';
import modelUrl from '@surmon/text-language-detector/assets/lid.176.ftz?url';

const detect = createDetector(
  createLazyPredictor(async () => {
    const [wasm, model] = await Promise.all([
      WebAssembly.compileStreaming(fetch(wasmUrl)),
      fetch(modelUrl).then((r) => r.arrayBuffer()),
    ]);
    return createFastText(wasm, model);
  }),
);
```

### 3. Cloudflare Worker (Private RPC Service)

This repository includes a decoupled Worker deployment entry (`worker/index.ts` + `wrangler.jsonc` with `name: "text-language-detector"`, `workers_dev: false`, `preview_urls: false`, `fetch()` returns `404`).

1. Deploy this repository into your Cloudflare account via **Workers Builds** (`pnpm deploy`), or run `pnpm deploy` locally.
2. Bind it from any caller Worker in the **same Cloudflare account** via Service Binding:

```jsonc
// caller-worker/wrangler.jsonc
{
  "services": [
    {
      "binding": "LANGUAGE_DETECTOR",
      "service": "text-language-detector",
      "entrypoint": "LanguageDetector"
    }
  ]
}
```

3. Import **only** the zero-WASM contract in your caller Worker:

```ts
import { isDetectedLanguage, type LanguageDetectorService } from '@surmon/text-language-detector/contract';

export interface Env {
  LANGUAGE_DETECTOR: Service & LanguageDetectorService;
}

const detected = await env.LANGUAGE_DETECTOR.detect(userText);
const language = isDetectedLanguage(detected) ? detected : null;
```

> **Using inside your own Worker directly**: Import `createDetector`, `createFastText`, `createLazyPredictor` from `@surmon/text-language-detector` along with static imports of `@surmon/text-language-detector/assets/fasttext.wasm` and `@surmon/text-language-detector/assets/lid.176.ftz`, and add `"rules": [{ "type": "Data", "globs": ["**/*.ftz"], "fallthrough": true }]` to your `wrangler.jsonc`. For local multi-Worker dev, pass both configs: `wrangler dev -c caller/wrangler.jsonc -c detector/wrangler.jsonc`.

---

## Package Exports

| Subpath                                               | Purpose                                                                                                                                  |  Includes WASM / Model  |
| :---------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------- | :---------------------: |
| `@surmon/text-language-detector`                      | Universal core (`createDetector`, `createLazyPredictor`, `createFastText`, `languageOf`, `isDetectedLanguage`, `DEFAULT_DETECT_OPTIONS`) |           No            |
| `@surmon/text-language-detector/contract`             | Zero-dependency RPC types, deeply frozen `DEFAULT_DETECT_OPTIONS`, & `isDetectedLanguage` guard (for caller Workers)                     |           No            |
| `@surmon/text-language-detector/node`                 | Ready-to-use `detect()` & `createNodeDetector()` for Node.js / Bun / Deno / Vercel                                                       | Loaded lazily from disk |
| `@surmon/text-language-detector/assets/fasttext.wasm` | Raw vendored WASM binary (for browsers, Cloudflare Workers, & custom loaders)                                                            |           Yes           |
| `@surmon/text-language-detector/assets/lid.176.ftz`   | Raw vendored quantized model (for browsers, Cloudflare Workers, & custom loaders)                                                        |           Yes           |

---

## Options (`DetectOptions`)

All options are optional, pure JSON-serializable (safe over Cloudflare Worker RPC), and carry validated defaults (also exported as deeply frozen `DEFAULT_DETECT_OPTIONS` from both root and `/contract`):

| Option                   | Type                           | Default     | Description                                                                                                                              |
| :----------------------- | :----------------------------- | :---------- | :--------------------------------------------------------------------------------------------------------------------------------------- |
| `minLetters`             | `number`                       | `2`         | Minimum Unicode letters (`\p{L}`) required before attempting detection.                                                                  |
| `maxLength`              | `number`                       | `2048`      | Maximum normalized UTF-16 length passed to the detector (clamped to `[1, 65536]`).                                                       |
| `minMargin`              | `number`                       | `0.15`      | Minimum `top1 - top2` score gap required to accept a fastText prediction.                                                                |
| `confidenceFloor.short`  | `number`                       | `0.70`      | Minimum top-1 score when effective Unicode letter count is `<= 5`.                                                                       |
| `confidenceFloor.medium` | `number`                       | `0.50`      | Minimum top-1 score when effective Unicode letter count is `6–15`.                                                                       |
| `confidenceFloor.long`   | `number`                       | `0.35`      | Minimum top-1 score when effective Unicode letter count is `> 15`.                                                                       |
| `scriptHint`             | `boolean \| ScriptHintOptions` | `true`      | Enable/configure conservative single-language script fast path (`ja`, `ko`, `th`, `km`, `lo`, `si`). Set `false` to always run fastText. |
| `scriptHint.minChars`    | `number`                       | `3`         | Minimum word characters (and dominant script characters) required to trigger the script fast path.                                       |
| `scriptHint.minRatio`    | `number`                       | `0.58`      | Minimum share of dominant script characters out of total word characters (`[0, 1]`).                                                     |
| `scriptHint.minCjkChars` | `number`                       | `2`         | Minimum independent Kana or Hangul chars required to combine with Han.                                                                   |
| `scriptHint.minCjkRatio` | `number`                       | `0.15`      | Minimum share of Kana in `Kana + Han` (or Hangul in `Hangul + Han`).                                                                     |
| `scriptHint.ignoreTerms` | `readonly string[]`            | `undefined` | Domain terms excluded from script-ratio checks and effective letter-count confidence bucketing (never alters fastText input).            |
| `ignoreUrls`             | `boolean`                      | `true`      | Reject standalone `http(s)://...` or `www....` inputs as `null`.                                                                         |

---

## Why `text-language-detector`?

High-accuracy language detection in JavaScript edge runtimes has long been stuck between two poor extremes:

1. **Pure-JS n-gram libraries** (`franc`, `tinyld`, etc.) struggle on short queries, mixed scripts, and closely related languages — expanding candidate coverage triggers severe cross-language false positives.
2. **Upstream `fasttext.wasm.js`** throws out of the box inside Cloudflare Workers (`workerd`) because Emscripten's default environment check misclassifies `workerd` as an unsupported shell, falls back to async `fetch()` on instantiation errors, keeps a redundant ~916 KiB model copy in MEMFS, and leaks raw Wikipedia legacy tags (`als`, `sh`, `eml`).
3. **External HTTP / LLM APIs** add network latency, third-party data exposure, API credentials, and per-request cost.

`text-language-detector` solves all five engineering pain points in ~180 lines of zero-dependency TypeScript:

- **Deterministic `workerd` glue**: Reproducibly patches only the 3 Emscripten environment-branch checks at vendor time (`scripts/vendor.mjs`), verified by Git blob SHA-1 digests (`pnpm vendor:check`).
- **Fail-fast instantiation & memory hygiene**: Instantiates the pre-compiled `WebAssembly.Module` asynchronously via `WebAssembly.instantiate` (compatible with browser main threads and `workerd` while blocking Emscripten's `fetch` fallback), unlinks the temporary MEMFS `model.bin` right after `loadModel()` (~916 KiB reclaimed), and frees every C++ prediction vector in `finally`.
- **Lazy isolate-level sharing**: Concurrent requests share a single initialization promise; failed initializations are never cached so subsequent requests recover naturally.
- **Historical label normalization**: Fixes fastText's Wikipedia label conflicts (`als` → `gsw`, preserves `sh`, abstains on deprecated `eml`) before `Intl.Locale` normalization.
- **Conservative script fast path + abstention**: Resolves unambiguous single-language scripts without even instantiating WASM, strips paired quotes and optional domain terms (`scriptHint.ignoreTerms`) from script evidence, and returns `null` when confidence or top-2 margin is too weak.

---

## Architecture

```mermaid
flowchart LR
    I["Input text + options"] --> N["Bound & NFC normalize"]
    N --> G{"Empty / <minLetters<br/>or URL?"}
    G -->|Yes| NULL1["null (abstain)"]
    G -->|No| E["Script evidence<br/>(strip quotes & ignoreTerms)"]
    E --> S{"Conservative script<br/>fast path?<br/>(ja / ko / th / km / lo / si)"}
    S -->|Hit| OUT1["BCP-47 subtag<br/>(WASM skipped)"]
    S -->|Miss| M["Lazy fastText WASM<br/>(lid.176.ftz · Top-2)"]
    M --> C{"score >= floor(len(E))<br/>& margin >= minMargin?"}
    C -->|Yes| OUT2["Normalized BCP-47"]
    C -->|No| NULL2["null (abstain)"]
```

---

## Model Coverage & Known Limitations

- **Upstream labels vs. wrapper output**: The bundled `lid.176.ftz` model predicts 176 upstream fastText labels. `languageOf()` maps `als` → `gsw`, preserves `sh`, abstains (`und` → `null`) on deprecated `eml`, and normalizes remaining tags via `Intl.Locale` to 2–3 letter lowercase BCP-47 primary subtags.
- **Uncovered languages & transliterations**: Languages absent from `lid.176.ftz` (such as Pali `pi`) are not predicted as their own code; transliterated text (e.g., Pali written in Thai or Sinhala script) is classified as the dominant language of that script.
- **Closely related pairs & ultra-short strings**: Remaining edge confusions occur mostly in closely related pairs (`id`/`ms`, `ne`/`hi`, `mr`/`hi`, `uk`/`ru`, `hr`/`sr`, `yue`/`zh`) and single-word inputs, which is why the detector prefers returning `null` over low-margin guesses.

---

## Comparison with Rejected Alternatives

Before settling on vendored `fastText lid.176.ftz` WASM + conservative rules, we evaluated the major JavaScript and model alternatives across controlled V8/Chromium and isolated Cloudflare Workers evaluations.

| Approach / Library                                                                | Coverage & Footprint                                  | Key Issues Observed                                                                                                                                                                                                                                                                                             | Decision    |
| :-------------------------------------------------------------------------------- | :---------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------- |
| **`franc-min` / `franc` / `franc-all`** ([repo](https://github.com/wooorm/franc)) | ~82 / 187 / 414 languages; pure JS                    | `franc-min` lacks Hebrew (`he`), Khmer (`km`), Tibetan (`bo`), Lao (`lo`); on a 168-case short/multilingual eval, `franc 6.2.0` scored **67.3%** default (**76.8%** tuned) with severe false positives (e.g. `What is sati?` → Aymara, 6/6 Indonesian misclassified) and ran **~20x slower** than fastText WASM | Rejected    |
| **`whatlang` / `CLD3` / `ELD`**                                                   | Lightweight; varying coverage                         | Missing critical long-tail scripts/languages depending on build (e.g. `whatlang` lacks `bo`/`lo`, `CLD3` lacks `bo`); raw language count does not translate to short-text accuracy                                                                                                                              | Rejected    |
| **`fastText lid.176.bin`**                                                        | 176 languages; ~126 MB                                | Far too large for Worker bundles and serverless cold starts                                                                                                                                                                                                                                                     | Rejected    |
| **`NLLB lid218e.bin`**                                                            | 218 languages; ~1.2 GB                                | Prohibitive size plus non-commercial license restrictions                                                                                                                                                                                                                                                       | Rejected    |
| **Dual-engine (`fastText` + `franc`)**                                            | 176+ languages                                        | Added ~3.4x latency (`0.071 ms` vs `0.021 ms`) while _reducing_ accuracy (`65/78` vs `70/78`) on mixed-script challenge cases                                                                                                                                                                                   | Rejected    |
| **LLM / External HTTP API**                                                       | Broad                                                 | Extra network hop, per-token cost, credentials, and user-text egress to third parties                                                                                                                                                                                                                           | Rejected    |
| **`text-language-detector` (`lid.176.ftz` WASM)**                                 | **176 labels; ~916 KiB model (~953 KiB gzip Worker)** | **41/41 (100%) on repo smoke bench; on 227-case multilingual/domain/abstention eval: 211/227 (93.0%) with generic defaults and 215/227 (94.7%) with caller-side domain rules; ~0.019 ms warm mean in Node.js; 1.70 ms warm RPC on Cloudflare Workers; zero network**                                            | **Adopted** |

### Warm Inference Latency (Same V8 / Chromium Harness)

```mermaid
xychart-beta
    title "Warm Inference Latency in V8 / Chromium (ms, lower is better)"
    x-axis ["franc (raw)", "franc + rules", "fastText (raw)", "fastText + script path"]
    y-axis "Mean latency (ms)" 0 --> 0.55
    bar [0.491, 0.451, 0.031, 0.022]
```

---

## Performance Metrics

### 1. Reproducible Node.js Smoke Benchmark (`pnpm bench`)

Run `pnpm bench` locally to reproduce the built-in 41-case multilingual + abstention benchmark (27+ languages, short/quoted strings, 5 non-linguistic abstention inputs; 2,000 warm iterations; exits non-zero if any regression occurs). Measured on Node.js `v25.9.0`:

| Metric                                    |      Measured Result |
| :---------------------------------------- | -------------------: |
| Corpus accuracy                           | **41 / 41 (100.0%)** |
| Abstention accuracy                       |   **5 / 5 (100.0%)** |
| Cold WASM + model init (first model call) |         **26.69 ms** |
| Warm mean latency                         |        **0.0191 ms** |
| Warm p50 latency                          |        **0.0193 ms** |
| Warm p95 latency                          |        **0.0384 ms** |

### 2. Historical 227-Case Multilingual / Domain / Abstention Evaluation (Cloudflare Workers RPC)

Evaluated on an external 227-case corpus (100 Buddhist-domain queries, 104 multilingual challenge cases, 23 abstention inputs) across both `@surmon/text-language-detector/node` and local/isolated Cloudflare Worker Service Binding RPC:

| Configuration                                       | Domain (100) | Challenge (104) | Abstention (23) |         Total (227) |
| :-------------------------------------------------- | -----------: | --------------: | --------------: | ------------------: |
| **Generic package defaults** (Node & Worker RPC)    |       98/100 |          95/104 |           18/23 | **211/227 (93.0%)** |
| **With caller-side domain rules** (Tipitaka.ai POC) |       98/100 |          96/104 |           21/23 | **215/227 (94.7%)** |

Warm RPC latency measured in the isolated Cloudflare Workers Service Binding POC (227 cases):

| Execution Path                          |   Calls | Mean RPC Wall | p95 RPC Wall |
| :-------------------------------------- | ------: | ------------: | -----------: |
| Guard abstention (no WASM)              |      16 |       1.50 ms |         2 ms |
| Conservative script fast path (no WASM) |      57 |       1.54 ms |         2 ms |
| fastText WASM model path                |     154 |       1.79 ms |         3 ms |
| **All warm detections**                 | **227** |   **1.70 ms** |     **3 ms** |

- **Zero-WASM hit rate**: 73 / 227 (32.2%) resolved without invoking WASM.
- **Cold isolate initialization**: In historical Workers POC tests, cold WASM + model initialization took ~67 ms RPC wall / ~45 ms CPU (once per isolate, not per request). Because Cloudflare Workers Free plan documents a 10 ms CPU limit, verify cold-start behavior on your target plan; **Workers Paid (Standard)** is recommended for production.
- **Worker bundle footprint**: `1517.24 KiB` total upload / `953.11 KiB` gzip (`lid.176.ftz`: 938,013 B, `fasttext.wasm`: 432,293 B, `fasttext.worker.js`: 122,070 B). WASM linear memory is ~16.125 MiB (isolated inside the detector Worker, not your app Worker).
- **Estimated incremental CPU cost**: On [Cloudflare Workers Standard pricing](https://developers.cloudflare.com/workers/platform/pricing/), Service Bindings incur no extra per-request fee; conservatively estimating 1 ms CPU per warm call + 1% cold calls at 45 ms CPU yields ~1.44M CPU ms per 1M detections (~$0.0288 incremental CPU after the included 30M monthly CPU ms).

---

## Who's Using `text-language-detector`?

- **[Tipitaka.ai](https://tipitaka.ai)** — Runs `text-language-detector` as a private Cloudflare Worker RPC service for real-time multilingual message language identification and analytics across 176 languages, combining caller-side Pali pre-filtering with `scriptHint.ignoreTerms`.

> Using `text-language-detector` in your product or open-source project? Feel free to open a PR and add it to this list!

---

## Reproducible Vendored Assets & Verification

All third-party binaries are committed verbatim with zero CDN dependency during normal builds and verified against pinned upstream Git blob SHA-1 digests (`yunsii/fasttext.wasm.js` commit `72c72a1462074ea465351596571a4cd87a5f2434`):

| File                                  | Upstream Git Blob SHA-1                    |
| :------------------------------------ | :----------------------------------------- |
| `fastText.common.js` (pre-adaptation) | `c9021cda3f660203bde01811952649b1728e3b04` |
| `fastText.common.wasm`                | `f3896d4eccb317c74798a1fb1a4026f3eb4d245b` |
| `lid.176.ftz`                         | `1fb85b357b22f67f019567f0e7003f4d49bda7a0` |

```bash
pnpm vendor:check   # Verify vendored assets offline
pnpm test           # Run Node.js + real Cloudflare Workers (workerd) test suites
pnpm test:pack      # Pack the real npm tarball and smoke-test all exports in an isolated consumer project
pnpm bench          # Reproduce local Node.js accuracy & latency smoke benchmark (fails on misses)
pnpm build          # Build ESM + .d.ts package artifacts
pnpm build:worker   # Dry-run Cloudflare Worker bundle
```

---

## License & Attribution

This package is distributed under **`(MIT AND CC-BY-SA-3.0)`**:

- **Source code & wrapper**: [MIT License](./LICENSE) © Surmon
- **fastText C++ library**: MIT License © Facebook, Inc. ([facebookresearch/fastText](https://github.com/facebookresearch/fastText))
- **fasttext.wasm.js**: MIT License © Yuns ([yunsii/fasttext.wasm.js](https://github.com/yunsii/fasttext.wasm.js))
- **Pretrained model `lid.176.ftz`**: [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) © Facebook AI Research ([model docs](https://fasttext.cc/docs/en/language-identification.html)). See [`vendor/NOTICE.md`](./vendor/NOTICE.md) for file-level scope and attribution.
