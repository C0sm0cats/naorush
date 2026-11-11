import { defineConfig, devices } from '@playwright/test';

// E2E_PORT lets a second checkout run the suite while 4173 is in use elsewhere.
const port = Number(process.env.E2E_PORT ?? 4173);

export default defineConfig({
  testDir: 'e2e',
  timeout: 90000,
  retries: 0,
  workers: 1,
  reporter: 'list',
  use: { baseURL: `http://127.0.0.1:${port}/naorush/` },
  webServer: {
    command: `npm run build -- --base=/naorush/ && npx vite preview --port ${port} --strictPort --host 127.0.0.1 --base=/naorush/`,
    url: `http://127.0.0.1:${port}/naorush/`,
    reuseExistingServer: false,
    timeout: 120000,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
});
