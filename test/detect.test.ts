import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_DETECT_OPTIONS, isDetectedLanguage } from '../src/contract.js';
import { createDetector, createLazyPredictor } from '../src/detect.js';
import { type Candidate, languageOf } from '../src/fasttext.js';

function mockDetector(candidates: readonly Candidate[] = [{ language: 'en', score: 0.95 }]) {
  const predict = vi.fn(() => candidates);
  const load = vi.fn(async () => predict);
  return { detect: createDetector(load), predict, load };
}

describe('isDetectedLanguage', () => {
  it('accepts valid 2- and 3-letter lowercase BCP-47 primary subtags', () => {
    expect(isDetectedLanguage('en')).toBe(true);
    expect(isDetectedLanguage('zh')).toBe(true);
    expect(isDetectedLanguage('yue')).toBe(true);
    expect(isDetectedLanguage('gsw')).toBe(true);
  });

  it('rejects undetermined, non-linguistic, and malformed values', () => {
    for (const value of ['und', 'mul', 'zxx', '', 'EN', 'zh-Hans', 'e', 'abcd', null, undefined, 42]) {
      expect(isDetectedLanguage(value)).toBe(false);
    }
  });
});

describe('languageOf', () => {
  it('fixes known fastText Wikipedia historical label conflicts', () => {
    expect(languageOf('__label__als')).toBe('gsw');
    expect(languageOf('__label__sh')).toBe('sh');
    expect(languageOf('__label__eml')).toBe('und');
  });

  it('strips __label__ prefix and normalizes standard tags', () => {
    expect(languageOf('__label__en')).toBe('en');
    expect(languageOf('__label__zh')).toBe('zh');
    expect(languageOf('__label__yue')).toBe('yue');
    expect(languageOf('__label__invalid_tag')).toBe('und');
  });
});

describe('createDetector guards & options', () => {
  it('abstains on empty, punctuation-only, single-letter, or URL inputs without loading the model', async () => {
    const { detect, load } = mockDetector();
    expect(await detect('')).toBeNull();
    expect(await detect('   12345 !!! ')).toBeNull();
    expect(await detect('a')).toBeNull();
    expect(await detect('https://example.com/path?q=1')).toBeNull();
    expect(await detect('www.example.com')).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it('allows URLs to reach the model when ignoreUrls is false', async () => {
    const { detect, load } = mockDetector([{ language: 'en', score: 0.95 }]);
    expect(await detect('https://example.com', { ignoreUrls: false })).toBe('en');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('resolves conservative single-language scripts without loading the model', async () => {
    const { detect, load } = mockDetector();
    expect(await detect('สวัสดีครับ ยินดีต้อนรับ')).toBe('th');
    expect(await detect('សួស្តី តើអ្នកសុខសប្បាយជាទេ')).toBe('km');
    expect(await detect('ສະບາຍດີ ຍິນດີຕ້ອນຮັບ')).toBe('lo');
    expect(await detect('ආයුබෝවන් ඔබට කෙසේද')).toBe('si');
    expect(await detect('今日は良い天気ですね')).toBe('ja');
    expect(await detect('안녕하세요 반갑습니다')).toBe('ko');
    expect(load).not.toHaveBeenCalled();
  });

  it('excludes script-specific digits from script counts', async () => {
    const { detect, load } = mockDetector([{ language: 'th', score: 0.9 }]);
    // Two Thai letters plus Thai numerals should not satisfy the 3-letter script fast path.
    expect(await detect('กข ๑๒๓๔๕')).toBe('th');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('defers mixed Japanese + Korean or Chinese with isolated Kana to the model', async () => {
    const { detect, predict } = mockDetector([{ language: 'zh', score: 0.92 }]);
    expect(await detect('这是一段中文句子里只有一个の字')).toBe('zh');
    // Both Kana+Han (10/13) and Hangul+Han (9/13) exceed 58%, so neither claims priority.
    expect(await detect('漢字漢語漢文のテスト한국어')).toBe('zh');
    expect(predict).toHaveBeenCalledTimes(2);
  });

  it('bypasses script fast path when scriptHint is false', async () => {
    const { detect, load } = mockDetector([{ language: 'th', score: 0.99 }]);
    expect(await detect('สวัสดีครับ', { scriptHint: false })).toBe('th');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('applies scriptHint.ignoreTerms only to script evidence, preserving full text for fastText', async () => {
    const { detect, load } = mockDetector([{ language: 'th', score: 0.9 }]);
    // Without ignoreTerms, Latin domain words pull Thai share below 58%, forcing the model path.
    expect(await detect('Abhidhamma Pitaka สอนอะไร')).toBe('th');
    expect(load).toHaveBeenCalledTimes(1);

    const fresh = mockDetector();
    // With ignoreTerms (including NFD-encoded diacritics), Thai dominates script evidence and resolves on the fast path.
    expect(
      await fresh.detect('Maṅgala Sutta สอนอะไร', {
        scriptHint: { ignoreTerms: ['Maṅgala Sutta'.normalize('NFD')] },
      }),
    ).toBe('th');
    expect(fresh.load).not.toHaveBeenCalled();
  });

  it('enforces dynamic confidenceFloor and minMargin with configurable overrides', async () => {
    const shortLow = mockDetector([{ language: 'en', score: 0.65 }]);
    expect(await shortLow.detect('hello')).toBeNull();
    expect(await shortLow.detect('hello', { confidenceFloor: { short: 0.6 } })).toBe('en');

    const closeGap = mockDetector([
      { language: 'id', score: 0.52 },
      { language: 'ms', score: 0.44 },
    ]);
    expect(await closeGap.detect('Selamat pagi teman-teman semua')).toBeNull();
    expect(await closeGap.detect('Selamat pagi teman-teman semua', { minMargin: 0.05 })).toBe('id');
  });

  it('respects minLetters and maxLength overrides', async () => {
    const { detect, predict } = mockDetector([{ language: 'en', score: 0.99 }]);
    expect(await detect('hi', { minLetters: 5 })).toBeNull();
    expect(predict).not.toHaveBeenCalled();

    expect(await detect('a', { minLetters: 1 })).toBe('en');
    expect(predict).toHaveBeenCalledTimes(1);

    const longText = 'hello '.repeat(100);
    await detect(longText, { maxLength: 32 });
    expect(predict).toHaveBeenCalledTimes(2);
    const passed = (predict.mock.calls as unknown[][])[1]?.[0] as string;
    expect(passed.length).toBeLessThanOrEqual(32);
  });

  it('respects scriptHint.minChars and scriptHint.minRatio overrides', async () => {
    // Two Thai letters normally defer to the model (default minChars is 3), but pass with minChars: 2.
    const minCharsCase = mockDetector([{ language: 'th', score: 0.95 }]);
    expect(await minCharsCase.detect('สว', { scriptHint: { minChars: 2 } })).toBe('th');
    expect(minCharsCase.load).not.toHaveBeenCalled();

    // Raising minChars forces the model even for a 4-letter Thai word.
    expect(await minCharsCase.detect('สวัส', { scriptHint: { minChars: 6 } })).toBe('th');
    expect(minCharsCase.load).toHaveBeenCalledTimes(1);

    // Mixed Latin (4) + Thai (6) = 60% Thai: passes default 0.58, defers at 0.8.
    const ratioCase = mockDetector([{ language: 'th', score: 0.95 }]);
    expect(await ratioCase.detect('test สวัสดี')).toBe('th');
    expect(ratioCase.load).not.toHaveBeenCalled();
    expect(await ratioCase.detect('test สวัสดี', { scriptHint: { minRatio: 0.8 } })).toBe('th');
    expect(ratioCase.load).toHaveBeenCalledTimes(1);
  });

  it('exports deeply frozen DEFAULT_DETECT_OPTIONS from the zero-dependency contract', () => {
    expect(DEFAULT_DETECT_OPTIONS).toEqual({
      minLetters: 2,
      maxLength: 2048,
      minMargin: 0.15,
      confidenceFloor: { short: 0.7, medium: 0.5, long: 0.35 },
      scriptHint: { minChars: 3, minRatio: 0.58, minCjkChars: 2, minCjkRatio: 0.15 },
      ignoreUrls: true,
    });
    expect(Object.isFrozen(DEFAULT_DETECT_OPTIONS)).toBe(true);
    expect(Object.isFrozen(DEFAULT_DETECT_OPTIONS.confidenceFloor)).toBe(true);
    expect(Object.isFrozen(DEFAULT_DETECT_OPTIONS.scriptHint)).toBe(true);
  });

  it('uses ignoreTerms for confidenceFloor letter-count bucketing without altering fastText input', async () => {
    const { detect, predict } = mockDetector([{ language: 'en', score: 0.42 }]);
    // Full string has 22 letters (> 15 => long floor 0.35), so 0.42 passes.
    expect(await detect('Kubernetes Ingress hello')).toBe('en');
    // Ignoring the two domain terms leaves 5 letters (<= 5 => short floor 0.70), so 0.42 abstains.
    expect(
      await detect('Kubernetes Ingress hello', {
        scriptHint: { ignoreTerms: ['Kubernetes', 'Ingress'] },
      }),
    ).toBeNull();
    // Both calls still pass the full unmodified text to fastText.
    expect(predict).toHaveBeenNthCalledWith(1, 'Kubernetes Ingress hello');
    expect(predict).toHaveBeenNthCalledWith(2, 'Kubernetes Ingress hello');
  });

  it('handles malformed runtime options (scriptHint: null, non-string ignoreTerms, huge maxLength) safely', async () => {
    const { detect, predict } = mockDetector([{ language: 'en', score: 0.95 }]);
    // Simulate untrusted JSON payloads bypassing TypeScript types.
    expect(await detect('สวัสดีครับ', { scriptHint: null as unknown as boolean })).toBe('th');
    expect(predict).not.toHaveBeenCalled();

    expect(
      await detect('Hello world from runtime', {
        maxLength: 10_000_000,
        scriptHint: { ignoreTerms: [123, null, 'world'] as unknown as string[] },
      }),
    ).toBe('en');
    expect(predict).toHaveBeenCalledTimes(1);
  });
});

describe('createLazyPredictor', () => {
  it('shares a single load across concurrent calls and recovers after failure', async () => {
    let attempts = 0;
    const predict = () => [{ language: 'en', score: 0.99 }];
    const load = vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('transient init failure');
      return predict;
    });

    const lazy = createLazyPredictor(load);
    await expect(lazy()).rejects.toThrow('transient init failure');

    const [first, second] = await Promise.all([lazy(), lazy()]);
    expect(first).toBe(predict);
    expect(second).toBe(predict);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('rejects cleanly without unhandled rejection when given a mismatched WASM module and allows retry', async () => {
    const { createFastText } = await import('../src/fasttext.js');
    // Valid minimal 8-byte WebAssembly module with no fastText exports.
    const emptyWasm = await WebAssembly.compile(new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]));
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);

    try {
      let attempt = 0;
      const fallbackPredict = () => [{ language: 'en', score: 0.99 }];
      const lazy = createLazyPredictor(async () => {
        attempt += 1;
        if (attempt === 1) return createFastText(emptyWasm, new Uint8Array());
        return fallbackPredict;
      });

      await expect(lazy()).rejects.toThrow();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(unhandled).toEqual([]);
      expect(await lazy()).toBe(fallbackPredict);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});
