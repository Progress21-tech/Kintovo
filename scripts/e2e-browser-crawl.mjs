// Browser test for Kintovo. Requires a running server seeded with demo data
// (ENABLE_DEMO_SEED=1 npm run db:seed) and Google Chrome installed. Run:
//   npm install --no-save playwright-core && BASE_URL=http://localhost:3000 node scripts/e2e-browser-crawl.mjs
// Use only against local or staging environments: it creates accounts and records.
// Browser crawl of every Kintovo route for every seeded role.
// For each role: sign in through the real form, visit every known workspace route
// (in-nav and out-of-nav), follow same-origin links discovered on pages, and record
// error boundaries, console errors, page errors and failed network requests.
import { chromium } from "playwright-core";
import fs from "node:fs";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const PASSWORD = "Kintovo-demo-only!2026";
const MAX_PAGES = Number(process.env.MAX_PAGES ?? 70);
const OUT = process.env.OUT ?? "crawl-results.json";

const ALL_ROUTES = [
  "/workspace", "/workspace/admin", "/workspace/admin/audit", "/workspace/admin/users", "/workspace/admin/webhooks",
  "/workspace/agreements", "/workspace/campaigns", "/workspace/earnings", "/workspace/funding", "/workspace/notifications",
  "/workspace/operations", "/workspace/operations/assessments", "/workspace/operations/briefs", "/workspace/operations/campaigns",
  "/workspace/operations/complaints", "/workspace/operations/disputes", "/workspace/operations/finance", "/workspace/operations/settings",
  "/workspace/operations/trust", "/workspace/opportunities", "/workspace/organisations", "/workspace/payments", "/workspace/professional",
  "/workspace/profile", "/workspace/profile/assessments", "/workspace/profile/trust", "/workspace/projects", "/workspace/projects/new",
  "/workspace/reports", "/workspace/settings", "/workspace/talent",
  "/workspace/projects/seed-project-active", "/workspace/projects/seed-project-hire", "/workspace/projects/seed-project-submitted",
  "/workspace/projects/does-not-exist", "/workspace/campaigns/does-not-exist/report",
];
const PUBLIC = ["/", "/about", "/contact", "/privacy", "/terms", "/design-system", "/sign-in", "/register", "/forgot-password", "/reset-password", "/reset-password?token=bogus", "/consent", "/google-onboarding", "/invitations/accept", "/invitations/accept?token=bogus", "/verify-email?token=bogus", "/r/NOPE", "/api/health", "/does-not-exist"];
const USERS = (process.env.USERS ?? "buyer,pm,specialist,researcher,newtalent,creator,ops,finance,admin").split(",");

const ERROR_MARKERS = ["We couldn’t complete that request", "We couldn’t load this page", "Application error", "Internal Server Error", "This page couldn’t load"];

const browser = await chromium.launch({ channel: "chrome", headless: true });
const results = [];

async function visit(page, url, role, log) {
  const consoleErrors = []; const failed = []; const pageErrors = [];
  const onConsole = (m) => { if (m.type() === "error") consoleErrors.push(m.text().slice(0, 300)); };
  const onResp = (r) => { if (r.status() >= 400 && r.url().startsWith(BASE)) failed.push(`${r.status()} ${r.request().method()} ${r.url().replace(BASE, "")}`); };
  const onReqFail = (r) => { if (r.url().startsWith(BASE) && !/net::ERR_ABORTED/.test(r.failure()?.errorText ?? "")) failed.push(`FAILED ${r.url().replace(BASE, "")} ${r.failure()?.errorText}`); };
  const onPageErr = (e) => pageErrors.push(String(e).slice(0, 300));
  page.on("console", onConsole); page.on("response", onResp); page.on("requestfailed", onReqFail); page.on("pageerror", onPageErr);
  let status = 0; let finalUrl = url; let errorBoundary = null; let title = ""; let digest = null; const t0 = Date.now();
  try {
    const resp = await page.goto(BASE + url, { waitUntil: "networkidle", timeout: 45000 });
    status = resp?.status() ?? 0;
    finalUrl = page.url().replace(BASE, "");
    const text = await page.locator("body").innerText({ timeout: 5000 }).catch(() => "");
    errorBoundary = ERROR_MARKERS.find((m) => text.includes(m)) ?? null;
    digest = text.match(/Reference: (\S+)/)?.[1] ?? null;
    title = (await page.locator("h1").first().innerText({ timeout: 2000 }).catch(() => "")).slice(0, 80);
  } catch (error) { pageErrors.push(`NAV ${String(error).slice(0, 200)}`); }
  const ms = Date.now() - t0;
  page.off("console", onConsole); page.off("response", onResp); page.off("requestfailed", onReqFail); page.off("pageerror", onPageErr);
  const r = { role, url, finalUrl, status, ms, title, errorBoundary, digest, consoleErrors, failed, pageErrors };
  results.push(r);
  const bad = errorBoundary || status >= 500 || pageErrors.length || failed.some((f) => !f.startsWith("404"));
  log(`${bad ? "BAD " : "ok  "} ${String(status).padEnd(3)} ${String(ms).padStart(5)}ms ${url}${finalUrl !== url ? ` → ${finalUrl}` : ""}${errorBoundary ? `  [ERROR BOUNDARY${digest ? ` ${digest}` : ""}]` : ""}${pageErrors.length ? `  [pageerror: ${pageErrors[0]}]` : ""}${failed.length ? `  [net: ${failed.slice(0, 3).join(" | ")}]` : ""}${consoleErrors.length ? `  [console: ${consoleErrors[0].slice(0, 140)}]` : ""}`);
  return page;
}

async function links(page) {
  return page.$$eval("a[href]", (as) => as.map((a) => a.getAttribute("href")).filter(Boolean)).catch(() => []);
}

// Anonymous
{
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  console.log("\n=== anonymous");
  for (const url of [...PUBLIC, "/workspace", "/workspace/admin"]) await visit(page, url, "anonymous", console.log);
  await ctx.close();
}

for (const who of USERS) {
  const email = `${who}@example.test`;
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  console.log(`\n=== ${email}`);
  await page.goto(`${BASE}/sign-in`);
  await page.fill("input[name=email]", email); await page.fill("input[name=password]", PASSWORD);
  await Promise.all([page.waitForURL(/\/workspace|\/consent/, { timeout: 30000 }).catch(() => null), page.click("button:has-text('Sign in')")]);
  if (!/workspace|consent/.test(page.url())) { console.log(`SIGN-IN FAILED for ${email}: ${page.url()}`); results.push({ role: who, url: "/sign-in", errorBoundary: "SIGN-IN FAILED" }); await ctx.close(); continue; }
  const seen = new Set(); const queue = [...ALL_ROUTES];
  while (queue.length && seen.size < MAX_PAGES) {
    const url = queue.shift(); if (seen.has(url)) continue; seen.add(url);
    await visit(page, url, who, console.log);
    for (const href of await links(page)) {
      if (!href.startsWith("/workspace") || href.startsWith("/api/") ) continue;
      const clean = href.split("#")[0];
      if (!seen.has(clean) && !queue.includes(clean)) queue.push(clean);
    }
  }
  await ctx.close();
}
await browser.close();
fs.writeFileSync(OUT, JSON.stringify(results, null, 2));
const bad = results.filter((r) => r.errorBoundary || r.status >= 500 || r.pageErrors?.length);
console.log(`\nVisited ${results.length}; problems: ${bad.length}`);
for (const r of bad) console.log(`  ${r.role} ${r.url} ${r.status} ${r.errorBoundary ?? ""} ${r.pageErrors?.[0] ?? ""}`);
