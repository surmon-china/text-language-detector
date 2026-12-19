import {
  type ConfidenceFloorOptions,
  DEFAULT_DETECT_OPTIONS,
  type DetectedLanguage,
  type DetectOptions,
  isDetectedLanguage,
  type ScriptHintOptions,
} from './contract.js';
import type { Predict } from './fasttext.js';

const MAX_ALLOWED_LENGTH = 65_536;
const URL_ONLY = /^(?:https?:\/\/\S+|www\.\S+)$/i;
const QUOTE = /「[^」]+」|『[^』]+』|“[^”]+”|‘[^’]+’|"[^"]+"|'[^']+'/gu;

/** Count Unicode letters and combining marks uniformly (excludes script-specific digits, punctuation, and symbols). */
const WORD_CHAR = /[\p{L}\p{M}]/gu;
const HAN = /(?=\p{Script=Han})[\p{L}\p{M}]/gu;
const KANA = /(?=\p{Script=Hiragana}|\p{Script=Katakana})[\p{L}\p{M}]/gu;
const HANGUL = /(?=\p{Script=Hangul})[\p{L}\p{M}]/gu;

/**
 * Conservative single-language scripts that can bypass WASM inference reliably.
 * Multi-language scripts (Han, Latin, Cyrillic, Arabic, Devanagari, Burmese, Tibetan, Hebrew, etc.)
 * always defer to fastText.
 */
const DIRECT_SCRIPTS = [
  ['th', /(?=\p{Script=Thai})[\p{L}\p{M}]/gu],
  ['km', /(?=\p{Script=Khmer})[\p{L}\p{M}]/gu],
  ['lo', /(?=\p{Script=Lao})[\p{L}\p{M}]/gu],
  ['si', /(?=\p{Script=Sinhala})[\p{L}\p{M}]/gu],
] as const;

function countMatches(text: string, pattern: RegExp): number {
  return text.match(pattern)?.length ?? 0;
}

function letterCount(text: string): number {
  return text.match(/\p{L}/gu)?.length ?? 0;
}

function finiteNumber(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clampUnit(value: number | undefined, fallback: number): number {
  return Math.min(1, Math.max(0, finiteNumber(value, fallback)));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildIgnoreTermsPattern(terms: readonly string[] | undefined): RegExp | null {
  if (!Array.isArray(terms) || terms.length === 0) return null;
  const normalized = terms
    .filter((term): term is string => typeof term === 'string')
    .map((term) => term.normalize('NFC').trim())
    .filter((term) => term.length > 0)
    .sort((a, b) => b.length - a.length)
    .map((term) => escapeRegExp(term).replace(/\s+/gu, '\\s+'));
  if (normalized.length === 0) return null;
  return new RegExp(`(?<!\\p{L})(?:${normalized.join('|')})(?!\\p{L})`, 'giu');
}

/**
 * Build text evidence used for script-ratio inspection and effective letter-count bucketing.
 * Strips optional domain terms and paired quotes only when enough letters remain;
 * never modifies the text passed to fastText.
 */
function scriptEvidence(text: string, ignoreTermsPattern: RegExp | null): string {
  const withoutTerms = ignoreTermsPattern ? text.replace(ignoreTermsPattern, ' ').trim() : text;
  const withoutQuotes = withoutTerms.replace(QUOTE, ' ').trim();
  return (letterCount(withoutQuotes) >= 3 ? withoutQuotes : withoutTerms) || text;
}

function scriptHint(
  text: string,
  minChars: number,
  minRatio: number,
  minCjkChars: number,
  minCjkRatio: number,
): DetectedLanguage | null {
  const total = countMatches(text, WORD_CHAR);
  if (total < minChars) return null;

  const threshold = Math.max(minChars, total * minRatio);
  const han = countMatches(text, HAN);
  const kana = countMatches(text, KANA);
  const hangul = countMatches(text, HANGUL);

  // Combine Han with Kana/Hangul only when Kana/Hangul independently meets both count and ratio thresholds.
  // If both ja and ko qualify simultaneously (mixed Japanese/Korean text), defer to fastText instead of biasing by order.
  const isJa = kana >= minCjkChars && kana >= (kana + han) * minCjkRatio && kana + han >= threshold;
  const isKo = hangul >= minCjkChars && hangul >= (hangul + han) * minCjkRatio && hangul + han >= threshold;
  if (isJa && isKo) return null;
  if (isJa) return 'ja';
  if (isKo) return 'ko';

  for (const [language, pattern] of DIRECT_SCRIPTS) {
    if (countMatches(text, pattern) >= threshold) return language;
  }
  return null;
}

function resolveConfidenceFloor(letters: number, floor?: ConfidenceFloorOptions): number {
  if (letters <= 5) return clampUnit(floor?.short, DEFAULT_DETECT_OPTIONS.confidenceFloor.short);
  if (letters <= 15) return clampUnit(floor?.medium, DEFAULT_DETECT_OPTIONS.confidenceFloor.medium);
  return clampUnit(floor?.long, DEFAULT_DETECT_OPTIONS.confidenceFloor.long);
}

/**
 * Share a single lazy initialization promise across concurrent callers.
 * On failure, clears the cached promise so subsequent requests can recover naturally.
 */
export function createLazyPredictor(load: () => Promise<Predict>): () => Promise<Predict> {
  let predictor: Promise<Predict> | undefined;
  return () => {
    predictor ??= load().catch((error) => {
      predictor = undefined;
      throw error;
    });
    return predictor;
  };
}

/**
 * Create a pure language detector around an injected lazy fastText predictor.
 * Requests resolved by the guard or conservative script fast path never trigger `loadPredictor`.
 */
export function createDetector(
  loadPredictor: () => Promise<Predict>,
): (text: string, options?: DetectOptions) => Promise<DetectedLanguage | null> {
  return async (text, options) => {
    const minLetters = Math.max(1, Math.floor(finiteNumber(options?.minLetters, DEFAULT_DETECT_OPTIONS.minLetters)));
    const maxLength = Math.min(
      MAX_ALLOWED_LENGTH,
      Math.max(1, Math.floor(finiteNumber(options?.maxLength, DEFAULT_DETECT_OPTIONS.maxLength))),
    );
    const minMargin = clampUnit(options?.minMargin, DEFAULT_DETECT_OPTIONS.minMargin);
    const ignoreUrls = options?.ignoreUrls ?? DEFAULT_DETECT_OPTIONS.ignoreUrls;

    // Bound normalization work first, then cap the normalized sample passed to the model.
    const sample = text
      .slice(0, maxLength * 2)
      .normalize('NFC')
      .replace(/\s+/gu, ' ')
      .trim()
      .slice(0, maxLength);

    if (letterCount(sample) < minLetters || (ignoreUrls && URL_ONLY.test(sample))) return null;

    const scriptConfig: ScriptHintOptions | false =
      options?.scriptHint === false
        ? false
        : typeof options?.scriptHint === 'object' && options.scriptHint !== null
          ? options.scriptHint
          : {};
    const ignoreTermsPattern = scriptConfig === false ? null : buildIgnoreTermsPattern(scriptConfig.ignoreTerms);
    const evidence = scriptEvidence(sample, ignoreTermsPattern);

    if (scriptConfig !== false) {
      const minChars = Math.max(
        1,
        Math.floor(finiteNumber(scriptConfig.minChars, DEFAULT_DETECT_OPTIONS.scriptHint.minChars)),
      );
      const minRatio = clampUnit(scriptConfig.minRatio, DEFAULT_DETECT_OPTIONS.scriptHint.minRatio);
      const minCjkChars = Math.max(
        1,
        Math.floor(finiteNumber(scriptConfig.minCjkChars, DEFAULT_DETECT_OPTIONS.scriptHint.minCjkChars)),
      );
      const minCjkRatio = clampUnit(scriptConfig.minCjkRatio, DEFAULT_DETECT_OPTIONS.scriptHint.minCjkRatio);
      const hint = scriptHint(evidence, minChars, minRatio, minCjkChars, minCjkRatio);
      if (hint) return hint;
    }

    const predict = await loadPredictor();
    const [best, second] = predict(sample);
    if (!best || !isDetectedLanguage(best.language) || !Number.isFinite(best.score)) return null;

    const margin = best.score - (second?.score ?? 0);
    return best.score >= resolveConfidenceFloor(letterCount(evidence), options?.confidenceFloor) && margin >= minMargin
      ? best.language
      : null;
  };
}
