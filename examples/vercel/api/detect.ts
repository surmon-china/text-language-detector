import {
  type ConfidenceFloorOptions,
  type DetectOptions,
  detect,
  type ScriptHintOptions,
} from '@surmon/text-language-detector/node';

const MAX_HTTP_TEXT_LENGTH = 4096;
const MAX_IGNORE_TERMS = 64;
const MAX_IGNORE_TERMS_CHARS = 2048;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function parseConfidenceFloor(value: unknown): ConfidenceFloorOptions | null {
  if (!isPlainObject(value)) return null;
  const floor: { short?: number; medium?: number; long?: number } = {};
  for (const key of ['short', 'medium', 'long'] as const) {
    if (value[key] !== undefined) {
      if (!isFiniteNumber(value[key]) || value[key] < 0 || value[key] > 1) return null;
      floor[key] = value[key];
    }
  }
  return floor;
}

function parseScriptHint(value: unknown): boolean | ScriptHintOptions | null {
  if (typeof value === 'boolean') return value;
  if (!isPlainObject(value)) return null;

  const hint: {
    minChars?: number;
    minRatio?: number;
    minCjkChars?: number;
    minCjkRatio?: number;
    ignoreTerms?: string[];
  } = {};

  if (value.minChars !== undefined) {
    if (!isFiniteNumber(value.minChars) || value.minChars < 1) return null;
    hint.minChars = value.minChars;
  }
  if (value.minRatio !== undefined) {
    if (!isFiniteNumber(value.minRatio) || value.minRatio < 0 || value.minRatio > 1) return null;
    hint.minRatio = value.minRatio;
  }
  if (value.minCjkChars !== undefined) {
    if (!isFiniteNumber(value.minCjkChars) || value.minCjkChars < 1) return null;
    hint.minCjkChars = value.minCjkChars;
  }
  if (value.minCjkRatio !== undefined) {
    if (!isFiniteNumber(value.minCjkRatio) || value.minCjkRatio < 0 || value.minCjkRatio > 1) return null;
    hint.minCjkRatio = value.minCjkRatio;
  }
  if (value.ignoreTerms !== undefined) {
    if (!Array.isArray(value.ignoreTerms) || value.ignoreTerms.length > MAX_IGNORE_TERMS) return null;
    let totalChars = 0;
    const terms: string[] = [];
    for (const term of value.ignoreTerms) {
      if (typeof term !== 'string') return null;
      totalChars += term.length;
      if (totalChars > MAX_IGNORE_TERMS_CHARS) return null;
      terms.push(term);
    }
    hint.ignoreTerms = terms;
  }
  return hint;
}

function parseOptions(value: unknown): DetectOptions | undefined | null {
  if (value === undefined) return undefined;
  if (!isPlainObject(value)) return null;

  const options: {
    minLetters?: number;
    maxLength?: number;
    minMargin?: number;
    confidenceFloor?: ConfidenceFloorOptions;
    scriptHint?: boolean | ScriptHintOptions;
    ignoreUrls?: boolean;
  } = {};

  if (value.minLetters !== undefined) {
    if (!isFiniteNumber(value.minLetters) || value.minLetters < 1) return null;
    options.minLetters = value.minLetters;
  }
  if (value.maxLength !== undefined) {
    if (!isFiniteNumber(value.maxLength) || value.maxLength < 1 || value.maxLength > MAX_HTTP_TEXT_LENGTH) return null;
    options.maxLength = value.maxLength;
  }
  if (value.minMargin !== undefined) {
    if (!isFiniteNumber(value.minMargin) || value.minMargin < 0 || value.minMargin > 1) return null;
    options.minMargin = value.minMargin;
  }
  if (value.ignoreUrls !== undefined) {
    if (typeof value.ignoreUrls !== 'boolean') return null;
    options.ignoreUrls = value.ignoreUrls;
  }
  if (value.confidenceFloor !== undefined) {
    const floor = parseConfidenceFloor(value.confidenceFloor);
    if (!floor) return null;
    options.confidenceFloor = floor;
  }
  if (value.scriptHint !== undefined) {
    const hint = parseScriptHint(value.scriptHint);
    if (hint === null) return null;
    options.scriptHint = hint;
  }
  return options;
}

/**
 * Minimal Vercel Node.js Function example with strict JSON payload validation.
 * Set `API_TOKEN` in Vercel Environment Variables to require Bearer authentication.
 */
export async function POST(request: Request): Promise<Response> {
  const expectedToken = process.env.API_TOKEN;
  if (expectedToken) {
    const auth = request.headers.get('authorization');
    if (auth !== `Bearer ${expectedToken}`) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (!isPlainObject(body)) {
    return Response.json({ error: 'Request body must be a JSON object' }, { status: 400 });
  }

  if (typeof body.text !== 'string') {
    return Response.json({ error: 'Field "text" must be a string' }, { status: 400 });
  }

  const options = parseOptions(body.options);
  if (options === null) {
    return Response.json({ error: 'Field "options" is invalid or exceeds limits' }, { status: 400 });
  }

  const language = await detect(body.text, options);
  return Response.json({ language });
}
