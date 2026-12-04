import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

// The sandbox ships a pre-installed Chromium; use it directly when Playwright's own lookup has no browsers path.
const LOCAL_CHROME = '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome';
const executablePath = !process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(LOCAL_CHROME) ? LOCAL_CHROME : undefined;

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5173',
    viewport: { width: 1366, height: 768 },
    trace: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1366, height: 768 },
        launchOptions: {
          executablePath,
          // WebGL without a GPU (MapLibre needs it): SwiftShader
          args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
        },
      },
    },
  ],
  webServer: {
    command: 'npx vite --port 5173 --strictPort',
    url: 'http://localhost:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
