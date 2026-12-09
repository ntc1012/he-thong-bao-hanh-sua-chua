import { defineConfig } from "@playwright/test";
if (process.env.ALLOW_TEST_DATA !== "1") {
  throw new Error(
    "E2E tests create fixture records. Use a separate test environment and explicitly set ALLOW_TEST_DATA=1.",
  );
}
export default defineConfig({
  testDir: "./tests",
  timeout: 120000,
  workers: 1,
  use: {
    actionTimeout: 15000,
    baseURL: process.env.E2E_BASE_URL || "http://127.0.0.1:5173",
    headless: true,
    viewport: { width: 1440, height: 1000 },
    screenshot: "only-on-failure",
  },
  reporter: "list",
});
