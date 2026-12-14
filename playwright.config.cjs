const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: 'tests/e2e',
  use: { baseURL: 'http://127.0.0.1:4317', browserName: 'chromium', launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } },
  webServer: {
    command: 'node tests/serve-static.cjs',
    url: 'http://127.0.0.1:4317',
    reuseExistingServer: false
  }
});
