import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [cloudflareTest(async () => ({ wrangler: { configPath: './wrangler.jsonc' }, remoteBindings: false }))],
  test: {
    include: ['test/worker.test.ts'],
  },
});
