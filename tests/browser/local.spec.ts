import { test, expect } from "@playwright/test";

test("local workspace", async ({ page, baseURL }, info) => {
  const unexpected: string[] = [];
  page.on("pageerror", error => unexpected.push(error.message));
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.protocol.startsWith("http") && (url.origin !== baseURL || url.pathname.startsWith("/api/"))) unexpected.push(url.pathname);
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator('input[accept="video/*"]').or(page.getByText(/This device can.t reconstruct/))).toBeVisible();
  await expect(page.getByRole("button", { name: "Test flight" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "3D editor" })).toHaveCount(0);
  for (const asset of ["reconstruction.js", "small.layout", "base.layout"]) {
    const response = await page.request.get("/studio/" + asset);
    expect(response.ok()).toBe(true);
  }
  if (process.env.CAPTURE_DOCS && info.project.name === "touch") await page.screenshot({path: "docs/" + info.project.name + ".png"});
  expect(unexpected).toEqual([]);
});
