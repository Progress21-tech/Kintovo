// Browser check: a portfolio file upload works end to end and the file can be downloaded by its
// owner. With object storage off it uses the form upload; with it on, the direct upload.
// Run against a production build with seeded data:
//   npm install --no-save playwright-core && BASE_URL=http://localhost:3000 node scripts/e2e-browser-upload.mjs
import { chromium } from "playwright-core";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const PASSWORD = "Kintovo-demo-only!2026";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const results = [];
const record = (ok, name, detail = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`); };

const page = await browser.newPage();
const errors = [];
page.on("response", (r) => { if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`); });
await page.goto(`${BASE}/sign-in`);
await page.fill("input[name=email]", "specialist@example.test");
await page.fill("input[name=password]", PASSWORD);
await page.click("button:has-text('Sign in')");
await page.waitForURL(/\/workspace|\/consent/, { timeout: 60000 });
await page.waitForLoadState("networkidle");

await page.goto(`${BASE}/workspace/profile`, { waitUntil: "networkidle" });
// The add form is inside a collapsible section once the profile has items.
await page.locator("summary", { hasText: "Add a portfolio item" }).first().click().catch(() => {});
const form = page.locator("form").filter({ has: page.locator("input[type=file]") }).filter({ has: page.locator("input[name=title]") }).first();
const title = `Upload check ${Date.now()}`;
// A real PNG signature followed by padding: enough for the server's file-signature check.
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(2048, 7)]);
await form.locator("input[name=title]").fill(title);
await form.locator("[name=contribution]").fill("I designed and produced this sample end to end.");
await form.locator("input[type=file]").setInputFiles({ name: "sample.png", mimeType: "image/png", buffer: png });
// The field first asks for a direct upload; wait until it reports its mode.
await page.waitForTimeout(3000);
const status = await form.locator("[role=status], .form-alert").allInnerTexts();
record(!status.some((text) => /failed|error/i.test(text)), "file field accepted the file", status.join(" | ") || "form upload mode");
await form.locator("button:has-text('Add portfolio item')").click();
await form.locator(".form-success, .form-alert").first().waitFor({ timeout: 60000 });
const outcome = await form.locator(".form-success, .form-alert").first().innerText();
record(/Portfolio item added/.test(outcome), "portfolio item with a file is saved", outcome);

await page.goto(`${BASE}/workspace/profile`, { waitUntil: "networkidle" });
const item = page.locator("article, li, div").filter({ hasText: title }).last();
const href = await item.locator("a[href^='/api/files/']").first().getAttribute("href").catch(() => null);
record(Boolean(href), "the saved item links to its file", href ?? "no link");
if (href) {
  const response = await page.request.get(`${BASE}${href}`);
  const body = Buffer.from(await response.body());
  record(response.ok() && body.subarray(0, 8).equals(png.subarray(0, 8)) && body.length === png.length, "the owner downloads the same bytes", `HTTP ${response.status()}, ${body.length} bytes`);
}
record(errors.length === 0, "no HTTP 5xx", errors.join(", "));
await browser.close();
console.log(`${results.filter(Boolean).length}/${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
