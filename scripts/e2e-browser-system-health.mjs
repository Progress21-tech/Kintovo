// Browser check: staff can open System health and see every check; other users cannot.
// Run against a production build with seeded data:
//   npm install --no-save playwright-core && BASE_URL=http://localhost:3000 node scripts/e2e-browser-system-health.mjs
import { chromium } from "playwright-core";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const PASSWORD = "Kintovo-demo-only!2026";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const results = [];
const record = (ok, name, detail = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`); };

async function session(email) {
  const page = await browser.newPage();
  page.errors = [];
  page.on("response", (r) => { if (r.status() >= 500) page.errors.push(`${r.status()} ${r.url()}`); });
  await page.goto(`${BASE}/sign-in`);
  await page.fill("input[name=email]", email);
  await page.fill("input[name=password]", PASSWORD);
  await page.click("button:has-text('Sign in')");
  await page.waitForURL(/\/workspace|\/consent/, { timeout: 60000 });
  await page.waitForLoadState("networkidle");
  return page;
}

const ops = await session("ops@example.test");
await ops.goto(`${BASE}/workspace/admin/health`);
const heading = await ops.locator("h1").first().innerText().catch(() => "");
record(/System health/i.test(heading), "operations user opens System health", heading);
const rows = await ops.locator("table.data-table tbody tr").count();
record(rows >= 10, "every check is listed", `${rows} rows`);
const schemaRow = (await ops.locator("tr", { hasText: "Database schema" }).innerText().catch(() => "")).replace(/\s+/g, " ");
record(/OK/i.test(schemaRow), "database schema check passes", schemaRow);
record(await ops.locator("a[href='/workspace/admin/health']").count() > 0, "sidebar links to System health");
record(ops.errors.length === 0, "no HTTP 5xx for staff", ops.errors.join(", "));

const user = await session("specialist@example.test");
await user.goto(`${BASE}/workspace/admin/health`);
// Next.js may perform the redirect inside the streamed response, so the address bar can keep
// the requested URL; what matters is that no health data reaches the user.
const leaked = await user.locator("text=Database schema").count();
const userHeading = await user.locator("h1").first().innerText().catch(() => "");
record(leaked === 0 && !/System health/i.test(userHeading), "non-staff user does not see System health", `shown instead: "${userHeading}"`);
record(await user.locator("a[href='/workspace/admin/health']").count() === 0, "non-staff sidebar has no System health link");

await browser.close();
console.log(`${results.filter(Boolean).length}/${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
