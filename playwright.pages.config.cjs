const { defineConfig } = require('@playwright/test');
module.exports = defineConfig({
  testDir: 'tests/pages-browser',
  use: { baseURL: 'http://127.0.0.1:4318', browserName: 'chromium',
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } },
  webServer: { command: 'node tests/pages-browser/serve.cjs',
    url: 'http://127.0.0.1:4318/raapp/', reuseExistingServer: false }
});
