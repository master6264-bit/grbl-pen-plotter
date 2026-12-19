import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');

export default defineConfig({
  testDir: __dirname,
  testMatch: /.*\.spec\.mjs/,
  outputDir: path.resolve(repoRoot, 'output/e2e/plotter/test-results'),
  timeout: 120000,
  expect: {
    timeout: 15000,
  },
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
