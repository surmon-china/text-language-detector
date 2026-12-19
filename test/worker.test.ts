import { exports as workerExports } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import type { LanguageDetectorService } from '../src/contract.js';

const detector = (workerExports as unknown as { LanguageDetector: LanguageDetectorService }).LanguageDetector;
const defaultHandler = (workerExports as unknown as { default: { fetch(request: Request): Promise<Response> } })
  .default;

describe('Cloudflare Worker LanguageDetector RPC (real workerd WASM)', () => {
  it('returns 404 on HTTP fetch by default (private RPC only)', async () => {
    const response = await defaultHandler.fetch(new Request('https://example.com/'));
    expect(response.status).toBe(404);
  });

  it('detects diverse languages accurately through the named WorkerEntrypoint', async () => {
    const cases = [
      ['How does WebAssembly run inside Cloudflare Workers?', 'en'],
      ['这是一段用于测试边缘节点语言识别能力的中文文本。', 'zh'],
      ['今日はとても良い天気ですね。', 'ja'],
      ['안녕하세요, 반갑습니다.', 'ko'],
      ['สวัสดีครับ ยินดีต้อนรับ', 'th'],
      ['איך עובד זיהוי השפה המקומי?', 'he'],
      ['Πώς λειτουργεί η ανίχνευση γλώσσας;', 'el'],
      ['Как работает определение языка текста?', 'ru'],
      ['Як працює визначення мови тексту?', 'uk'],
      ['https://github.com/surmon-china/text-language-detector', null],
    ] as const;

    for (const [text, expected] of cases) {
      expect(await detector.detect(text), `failed on: ${text}`).toBe(expected);
    }
  });

  it('accepts JSON-serializable DetectOptions across RPC', async () => {
    expect(
      await detector.detect('Kubernetes Ingress สอนอะไร', {
        scriptHint: { ignoreTerms: ['Kubernetes', 'Ingress'] },
      }),
    ).toBe('th');
    expect(await detector.detect('今日はとても良い天気ですね。', { scriptHint: false })).toBe('ja');
    expect(await detector.detect('https://example.com')).toBeNull();
    expect(await detector.detect('https://example.com', { ignoreUrls: false })).not.toBe('th');
  });

  it('handles unlisted scripts, script numerals, and stray CJK characters safely', async () => {
    expect(await detector.detect('Հայերենով բացատրեք խնդրում եմ այս հարցը ไทย')).toBe('hy');
    expect(await detector.detect('Please explain this concept ๑๒๓๔๕๖๗๘๙')).toBe('en');
    expect(await detector.detect('请帮我解释一下这个符号 カ 代表什么意思？')).toBe('zh');
    expect(await detector.detect('这是中文句子 안')).toBe('zh');
  });

  it('isolates concurrent RPC requests while reusing the lazy WASM predictor', async () => {
    const inputs = [
      ['What is the difference between UTF-8 and UTF-16?', 'en'],
      ['איך אפשר לשפר את הביצועים?', 'he'],
      ['Πώς να ρυθμίσω τον διακομιστή;', 'el'],
      ['ขอคำแนะนำเกี่ยวกับการออกแบบระบบหน่อยครับ', 'th'],
      ['12345', null],
    ] as const;

    for (let round = 0; round < 3; round++) {
      const results = await Promise.all(inputs.map(([text]) => detector.detect(text)));
      expect(results).toEqual(inputs.map(([, expected]) => expected));
    }
  });
});
