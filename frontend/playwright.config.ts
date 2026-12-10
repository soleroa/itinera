import { defineConfig, devices } from '@playwright/test';

// Ports apart from the dev servers (3001 / 5173), so the tests never meet a developer's own session.
const API = 3101;
const WEB = 5174;

export default defineConfig({
  testDir: './e2e',
  testMatch: '*.pw.ts',
  fullyParallel: false, // one backend with one in-memory database
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${WEB}`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      // The real backend with canned Google and SerpApi answers (see backend/src/e2e/server.ts).
      command: 'npm run e2e:server',
      cwd: '../backend',
      env: { E2E_PORT: String(API) },
      url: `http://localhost:${API}/trips/places/autocomplete?q=ba`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `npx vite --port ${WEB} --strictPort`,
      env: { API_URL: `http://localhost:${API}` },
      url: `http://localhost:${WEB}`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
