/**
 * Normalized BCP-47 primary language subtag (e.g. `"en"`, `"zh"`, `"ja"`, `"he"`, `"yue"`),
 * excluding undetermined / non-linguistic codes (`"und"`, `"mul"`, `"zxx"`).
 */
export type DetectedLanguage = string;

/**
 * Dynamic minimum top-1 fastText confidence score thresholds bucketed by
 * effective Unicode letter count (`\p{L}`).
 */
export interface ConfidenceFloorOptions {
  /** Minimum top-1 score when letter count is `<= 5`. Default: `0.7`. */
  readonly short?: number;
  /** Minimum top-1 score when letter count is `6–15`. Default: `0.5`. */
  readonly medium?: number;
  /** Minimum top-1 score when letter count is `> 15`. Default: `0.35`. */
  readonly long?: number;
}

/**
 * Configuration for the conservative single-language script fast path
 * (`ja`, `ko`, `th`, `km`, `lo`, `si`).
 */
export interface ScriptHintOptions {
  /**
   * Minimum effective word characters (and dominant script characters)
   * required to trigger the script fast path. Default: `3`.
   */
  readonly minChars?: number;
  /**
   * Minimum share of dominant script characters out of total word characters (`[0, 1]`)
   * required to trigger the script fast path. Default: `0.58`.
   */
  readonly minRatio?: number;
  /**
   * Minimum independent Kana (for `ja`) or Hangul (for `ko`) character count
   * required before combining with Han characters. Default: `2`.
   */
  readonly minCjkChars?: number;
  /**
   * Minimum share of Kana in `Kana + Han` (or Hangul in `Hangul + Han`) (`[0, 1]`)
   * required before claiming `ja` / `ko`. Default: `0.15`.
   */
  readonly minCjkRatio?: number;
  /**
   * Domain-specific terms excluded when computing script ratios and
   * effective letter-count confidence bucketing (never stripped from the
   * text passed to fastText).
   * Matched case-insensitively on Unicode letter boundaries.
   */
  readonly ignoreTerms?: readonly string[];
}

/**
 * Pure JSON-serializable options accepted by both direct JS calls and
 * Cloudflare Worker RPC (`WorkerEntrypoint`).
 */
export interface DetectOptions {
  /** Minimum Unicode letters (`\p{L}`) required before attempting detection. Default: `2`. */
  readonly minLetters?: number;
  /** Maximum normalized UTF-16 code units passed to the detector. Default: `2048`. */
  readonly maxLength?: number;
  /** Minimum score gap (`top1 - top2`) required to accept a fastText prediction. Default: `0.15`. */
  readonly minMargin?: number;
  /** Length-bucketed minimum top-1 fastText score thresholds. */
  readonly confidenceFloor?: ConfidenceFloorOptions;
  /**
   * Enable or configure the conservative single-language script fast path.
   * Set to `false` to always defer to fastText. Default: `true`.
   */
  readonly scriptHint?: boolean | ScriptHintOptions;
  /** Reject standalone URL inputs (`http(s)://...`, `www....`) as `null`. Default: `true`. */
  readonly ignoreUrls?: boolean;
}

/** Default detector thresholds validated across multilingual benchmarks (deeply frozen at runtime). */
export const DEFAULT_DETECT_OPTIONS = Object.freeze({
  minLetters: 2,
  maxLength: 2048,
  minMargin: 0.15,
  confidenceFloor: Object.freeze({
    short: 0.7,
    medium: 0.5,
    long: 0.35,
  }),
  scriptHint: Object.freeze({
    minChars: 3,
    minRatio: 0.58,
    minCjkChars: 2,
    minCjkRatio: 0.15,
  }),
  ignoreUrls: true,
} as const);

/**
 * Minimal service contract shared by direct detectors and Cloudflare Worker RPC bindings.
 * Returns a normalized BCP-47 primary language subtag, or `null` when abstaining.
 */
export interface LanguageDetectorService {
  detect(text: string, options?: DetectOptions): Promise<DetectedLanguage | null>;
}

/**
 * Runtime type guard for a normalized BCP-47 primary language subtag.
 * Validates shape only (2–3 lowercase ASCII letters, excluding `und`, `mul`, `zxx`);
 * does not restrict to a fixed product language allowlist.
 */
export function isDetectedLanguage(value: unknown): value is DetectedLanguage {
  return (
    typeof value === 'string' && /^[a-z]{2,3}$/.test(value) && value !== 'und' && value !== 'mul' && value !== 'zxx'
  );
}
