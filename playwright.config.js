import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/browser",
  timeout: 45000,
  use: {
    baseURL: "http://127.0.0.1:3011",
    headless: true,
    viewport: { width: 1440, height: 1000 },
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "npm run demo",
    url: "http://127.0.0.1:3011/api/health",
    env: { PORT: "3011", STORAGE: "memory" },
    timeout: 120000,
    reuseExistingServer: !process.env.CI,
  },
});
