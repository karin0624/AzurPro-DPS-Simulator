import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const proxy = "http://127.0.0.1:9";
const loopback = "127.0.0.1";
const env = {
  ...process.env,
  ASTRO_TELEMETRY_DISABLED: "1",
  NODE_USE_ENV_PROXY: "1",
  HTTP_PROXY: proxy,
  HTTPS_PROXY: proxy,
  NO_PROXY: loopback,
  http_proxy: proxy,
  https_proxy: proxy,
  no_proxy: loopback,
};

const playwright = fileURLToPath(import.meta.resolve("@playwright/test/cli"));
for (const args of [
  ["--test", "tests/*.test.ts"],
  ["--run", "build"],
  [playwright, "test", ...process.argv.slice(2)],
]) {
  const result = spawnSync(process.execPath, args, { env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
