import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Node by default; DOM suites opt in with `// @vitest-environment jsdom`.
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}', 'server/**/*.test.ts', 'tests/**/*.test.ts'],
    setupFiles: ['./vitest.setup.ts'],
  },
});
