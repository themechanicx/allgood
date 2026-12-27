import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const configDir = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(configDir, '../server');
const pnpmBin = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';

const hasExternalServices = Boolean(process.env.MONGO_URL && process.env.REDIS_URL);

const serverEnv: Record<string, string> = {
  NODE_ENV: 'test',
  PORT: '4000',
  WEB_ORIGIN: 'http://localhost:3000',
  JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET ?? 'relay-e2e-access-secret-not-for-prod-123456',
  JWT_REFRESH_SECRET:
    process.env.JWT_REFRESH_SECRET ?? 'relay-e2e-refresh-secret-not-for-prod-654321',
  DEMO_BOT_ENABLED: 'true',
  USE_IN_MEMORY_DB: hasExternalServices ? 'false' : 'true',
};

if (hasExternalServices) {
  serverEnv.MONGO_URL = process.env.MONGO_URL!;
  serverEnv.REDIS_URL = process.env.REDIS_URL!;
}

export default defineConfig({
  testDir: './e2e',
  outputDir: path.resolve(configDir, 'test-results/.artifacts'),
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          args: [
            '--use-fake-ui-for-media-stream',
            '--use-fake-device-for-media-stream',
          ],
        },
      },
    },
  ],
  webServer: [
    {
      command: 'node dist/index.js',
      cwd: serverDir,
      url: 'http://localhost:4000/api/health',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: serverEnv,
    },
    {
      command: `${pnpmBin} start`,
      cwd: configDir,
      url: 'http://localhost:3000/',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        SERVER_URL: 'http://localhost:4000',
        NEXT_PUBLIC_SOCKET_URL: 'http://localhost:4000',
      },
    },
  ],
});
