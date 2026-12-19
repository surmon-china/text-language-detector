# Deploying on Vercel (Node.js Function)

`@surmon/text-language-detector/node` works out of the box inside Vercel Node.js Functions with zero external API calls.

## Setup

1. Install the package in your Vercel project:

   ```bash
   pnpm add @surmon/text-language-detector
   ```

2. Copy `api/detect.ts` into your Vercel project's `api/` directory.
3. (Recommended) Set `API_TOKEN` in your Vercel project's Environment Variables so the endpoint requires `Authorization: Bearer <token>`.

## Validation & Limits

`api/detect.ts` validates the JSON root object, `text` string, and nested `options` fields, returning `400` on invalid payloads (including JSON `null`, arrays, or invalid `scriptHint` / `confidenceFloor` values) and capping HTTP requests at `maxLength <= 4096` and `ignoreTerms <= 64` items (2,048 total characters).

## Request

```bash
curl -X POST https://example.com/api/detect \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $API_TOKEN" \
  -d '{"text": "Bonjour le monde !"}'
```

Response:

```json
{ "language": "fr" }
```
