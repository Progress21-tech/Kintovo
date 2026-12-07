// Run on a disposable, demo-seeded Kintovo instance. Re-saves the existing NGN Level 1 fee.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const base = process.env.BASE_URL ?? "http://localhost:3000";
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage();
  await page.goto(`${base}/sign-in`);
  await page.getByLabel("Email address").fill("admin@example.test");
  await page.locator("input[name=password]").fill("Kintovo-demo-only!2026");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(/\/workspace/);
  await page.goto(`${base}/workspace/operations/settings`);

  const forms = page.locator(".ceiling-card");
  assert.equal(await forms.count(), 16);
  const target = page.getByRole("form", { name: "NGN · Level 1", exact: true });
  const neighbour = page.getByRole("form", { name: "USD · Level 1", exact: true });
  const amount = target.getByRole("spinbutton");
  const existing = await amount.inputValue();
  assert.ok(existing, "Expected the demo seed's configured NGN ceiling");
  await neighbour.getByRole("spinbutton").fill("17");

  // Hold the action request to inspect pending UI, then model a lost connection.
  const actionUrl = `${base}/workspace/operations/settings`;
  const interruption = Promise.withResolvers();
  await page.route(actionUrl, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await interruption.promise;
    await route.abort("internetdisconnected");
  });
  await target.getByRole("button", { name: "Save ceiling" }).click();
  const saving = target.getByRole("button", { name: "Saving…" });
  await saving.waitFor();
  assert.ok(await saving.isDisabled());
  assert.ok(await neighbour.getByRole("button").isEnabled());
  assert.equal(await target.getByRole("status").count(), 0);
  interruption.resolve();
  await target.getByRole("alert").waitFor();
  assert.equal(await amount.inputValue(), existing);
  await page.unroute(actionUrl);

  await target.getByRole("button", { name: "Save ceiling" }).click();
  await target.getByRole("status").filter({ hasText: "Ceiling saved." }).waitFor();
  assert.equal(await neighbour.getByRole("spinbutton").inputValue(), "17");
  await page.reload();
  assert.equal(await amount.inputValue(), existing);
  console.log("Passed: 16 independent ceilings, local pending, failed save, retry and persisted value.");
} finally {
  await browser.close();
}
