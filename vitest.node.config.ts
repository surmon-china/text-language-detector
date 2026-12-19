import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/detect.test.ts', 'test/node.test.ts', 'test/vercel.test.ts'],
  },
});
