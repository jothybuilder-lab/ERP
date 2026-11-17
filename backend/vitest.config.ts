import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    env: {
      NODE_ENV: 'test',
    },
    testTimeout: 20000,
    hookTimeout: 20000,
    fileParallelism: false,
  },
});
