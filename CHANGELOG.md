# Changelog

All notable changes to this project will be documented in this file.

## 1.0.0

### Highlights

- **Universal fastText WASM detector**: Zero-network, zero-dependency TypeScript language identification engine powered by vendored `fasttext.wasm` + `lid.176.ftz` (176 upstream labels), compatible with Node.js, Bun, Deno, browsers / Web Workers, and Cloudflare Workers (`workerd`).
- **Clean subpath exports**:
  - `@surmon/text-language-detector` — universal core (`createDetector`, `createLazyPredictor`, `createFastText`, `languageOf`, `isDetectedLanguage`, `DEFAULT_DETECT_OPTIONS`).
  - `@surmon/text-language-detector/contract` — zero-WASM RPC types, deeply frozen `DEFAULT_DETECT_OPTIONS`, and `isDetectedLanguage` guard.
  - `@surmon/text-language-detector/node` — out-of-the-box `detect()` and `createNodeDetector()` for Node.js, Bun, Deno, Vercel Node Functions, and AWS Lambda.
  - `@surmon/text-language-detector/assets/fasttext.wasm` & `@surmon/text-language-detector/assets/lid.176.ftz` — raw SHA-1 verified binaries for browsers and Cloudflare Workers.
- **Conservative script fast path & abstention**: Resolves unambiguous single-language scripts (`ja`, `ko`, `th`, `km`, `lo`, `si`) without initializing WASM, supports `scriptHint.ignoreTerms`, and returns `null` when evidence or top-2 margin is insufficient.
- **Decoupled Cloudflare Worker private RPC deployment**: Root `wrangler.jsonc` + `worker/index.ts` ready for direct Cloudflare Workers deployment (`workers_dev: false`, `preview_urls: false`, `404` default `fetch()`).
- **Offline verification & AI reference**: Deterministic `scripts/vendor.mjs` SHA-1 checks, `scripts/smoke-pack.mjs` tarball verification, reproducible `bench/run.mjs`, and bundled `llms.txt`.
