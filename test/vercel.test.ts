import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@surmon/text-language-detector/node', () => import('../src/node.js'));

const { POST } = await import('../examples/vercel/api/detect.js');

function jsonRequest(rawBody: string, headers: Record<string, string> = {}) {
  return new Request('https://example.com/api/detect', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: rawBody,
  });
}

describe('examples/vercel POST handler', () => {
  afterEach(() => {
    delete process.env.API_TOKEN;
  });

  it('detects valid French text and returns 200', async () => {
    const res = await POST(jsonRequest(JSON.stringify({ text: 'Bonjour le monde !' })));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ language: 'fr' });
  });

  it('returns 400 on malformed JSON, JSON null, arrays, or non-string text', async () => {
    for (const raw of ['{bad json', 'null', '[]', '"hello"', '{}', JSON.stringify({ text: 123 })]) {
      const res = await POST(jsonRequest(raw));
      expect(res.status, `expected 400 for body: ${raw}`).toBe(400);
    }
  });

  it('returns 400 on invalid or oversized options', async () => {
    const invalidPayloads = [
      { text: 'Bonjour le monde !', options: null },
      { text: 'Bonjour le monde !', options: { scriptHint: null } },
      { text: 'Bonjour le monde !', options: { scriptHint: { ignoreTerms: [123] } } },
      { text: 'Bonjour le monde !', options: { maxLength: 100_000 } },
      { text: 'Bonjour le monde !', options: { minMargin: 2 } },
      { text: 'Bonjour le monde !', options: { ignoreUrls: 'yes' } },
    ];
    for (const payload of invalidPayloads) {
      const res = await POST(jsonRequest(JSON.stringify(payload)));
      expect(res.status, `expected 400 for options: ${JSON.stringify(payload.options)}`).toBe(400);
    }
  });

  it('enforces Bearer API_TOKEN when configured', async () => {
    process.env.API_TOKEN = 'secret-token';
    const unauthorized = await POST(jsonRequest(JSON.stringify({ text: 'Bonjour le monde !' })));
    expect(unauthorized.status).toBe(401);

    const authorized = await POST(
      jsonRequest(JSON.stringify({ text: 'Bonjour le monde !' }), { authorization: 'Bearer secret-token' }),
    );
    expect(authorized.status).toBe(200);
    expect(await authorized.json()).toEqual({ language: 'fr' });
  });
});
