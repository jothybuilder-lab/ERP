import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    env: {
      NODE_ENV: 'test',
      // Test-only signing key (the app has no built-in fallback). Never reuse in any real environment.
      JWT_SECRET: 'vitest-only-jwt-secret-not-for-production-0123456789abcdef',
    },
    // Aborts the run unless DATABASE_URL points at a local database (tests wipe every table).
    setupFiles: ['./tests/setup.ts'],
    testTimeout: 20000,
    hookTimeout: 20000,
    fileParallelism: false,
  },
});
