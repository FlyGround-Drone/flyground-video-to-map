import { defineConfig } from "@playwright/test";
const baseURL = "http://127.0.0.1:3202";
export default defineConfig({
  testDir: "./tests/browser",
  timeout: 90000,
  expect: { timeout: 35000 },
  workers: 1,
  use: { baseURL, channel: "chrome", locale: "en-US", launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-gpu-compositing"] }, screenshot: "only-on-failure" },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    { name: "touch", use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
  ],
  webServer: process.env.TEST_CONTAINER ? undefined : {
    command: "npm start", url: baseURL, timeout: 90000, reuseExistingServer: false,
  },
});
