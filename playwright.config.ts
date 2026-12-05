import { defineConfig } from "@playwright/test";

const origin = "http://127.0.0.1:4322";
const route = "/AzurPro-DPS-Simulator/";

export default defineConfig({
  testDir: "tests/browser",
  use: {
    baseURL: new URL(route, origin).href,
    serviceWorkers: "block",
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
      proxy: { server: "http://127.0.0.1:9", bypass: "127.0.0.1" },
    },
  },
  webServer: {
    command: "npm run preview -- --ignore-lock --host 127.0.0.1 --port 4322",
    env: { ASTRO_TELEMETRY_DISABLED: "1" },
    url: new URL(route, origin).href,
  },
});
