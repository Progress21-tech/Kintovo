// Browser check for the Stage 5B sandbox finance screens (docs/finance/24, 25).
// It only opens pages: no form that would call Paystack or Prembly is submitted, so it makes no
// provider request. Run against a production build with seeded demo data, twice:
//   1. sandbox on:  KINTOVO_TEST_RUNTIME=1 PAYSTACK_SANDBOX_ENABLED=true PREMBLY_SANDBOX_ENABLED=true next start
//      then: npm install --no-save playwright-core && MODE=sandbox node scripts/e2e-browser-finance-sandbox.mjs
//   2. production-like (no flags, no KINTOVO_TEST_RUNTIME): MODE=production node scripts/e2e-browser-finance-sandbox.mjs
import { chromium } from "playwright-core";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const MODE = process.env.MODE === "production" ? "production" : "sandbox";
const PASSWORD = "Kintovo-demo-only!2026";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const results = [];
const record = (ok, name, detail = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`); };

async function session(email) {
  const page = await browser.newPage();
  page.errors = [];
  page.providerCalls = [];
  page.on("response", (r) => { if (r.status() >= 500) page.errors.push(`${r.status()} ${r.url()}`); });
  page.on("request", (r) => { if (/paystack|prembly/i.test(new URL(r.url()).host)) page.providerCalls.push(r.url()); });
  await page.goto(`${BASE}/sign-in`);
  await page.fill("input[name=email]", email);
  await page.fill("input[name=password]", PASSWORD);
  await page.click("button:has-text('Sign in')");
  await page.waitForURL(/\/workspace|\/consent/, { timeout: 60000 });
  await page.waitForLoadState("networkidle");
  return page;
}
async function open(page, path) {
  await page.goto(`${BASE}${path}`);
  await page.waitForLoadState("networkidle");
  return (await page.locator("h1").first().innerText().catch(() => "")).trim();
}
const has = async (page, selector) => (await page.locator(selector).count()) > 0;

const specialist = await session("specialist@example.test");
const buyer = await session("buyer@example.test");
const finance = await session("finance@example.test");
const admin = await session("admin@example.test");

if (MODE === "sandbox") {
  record(await has(specialist, "a[href='/workspace/verification']"), "professional sidebar links to Financial verification");
  record(/Financial verification/.test(await open(specialist, "/workspace/verification")), "professional opens Financial verification");
  record(await has(specialist, "select[name=idType]") && await has(specialist, "input[name=idNumber]") && await has(specialist, "input[name=consent][type=checkbox]"), "identity form with ID type, number and consent");
  record(await has(specialist, "text=Finish identity verification first"), "bank account waits for identity verification");
  record(await has(specialist, "text=Sandbox · test data only"), "sandbox is labelled");

  await open(buyer, "/workspace/verification");
  record(await has(buyer, "select[name=companyType]") && await has(buyer, "input[name=rcNumber]"), "business owner sees the CAC form");
  await open(buyer, "/workspace/payments");
  record(await has(buyer, "h2:has-text('Milestone payments')"), "business sees the Milestone payments section");
  record(await has(buyer, "text=This is not escrow"), "payments page says it is not escrow");

  record(await has(finance, "a[href='/workspace/operations/collections']"), "finance sidebar links to Milestone collections");
  record(/Milestone collections/.test(await open(finance, "/workspace/operations/collections")), "finance opens Milestone collections");
  record(await has(finance, "button:has-text('Reconcile the last 7 days')"), "reconciliation button shown");

  record(await has(admin, "a[href='/workspace/operations/verification']"), "admin sidebar links to Verification review");
  record(/Verification review/.test(await open(admin, "/workspace/operations/verification")), "admin opens Verification review");

  const leaked = /Milestone collections/.test(await open(specialist, "/workspace/operations/collections")) || /Verification review/.test(await open(specialist, "/workspace/operations/verification"));
  record(!leaked, "non-staff can't open the staff finance screens");
} else {
  record(!(await has(specialist, "a[href='/workspace/verification']")), "production: no Financial verification link");
  await open(specialist, "/workspace/verification");
  record(await has(specialist, "text=Not available yet"), "production: verification says not available");
  await open(buyer, "/workspace/payments");
  record(!(await has(buyer, "h2:has-text('Milestone payments')")), "production: no Milestone payments section");
  record(!(await has(finance, "a[href='/workspace/operations/collections']")), "production: no Milestone collections link");
  await open(finance, "/workspace/operations/collections");
  record(await has(finance, "text=Milestone collections are unavailable for this account"), "production: collections page says sandbox is off");
}

// The auth service may use a different canonical host from the browser.
await buyer.locator(".signout-button").click();
await buyer.waitForURL(new URL("/", BASE).href, { timeout: 15000 });
const sessionResponse = await buyer.request.get(new URL("/api/auth/session", BASE).href);
record(sessionResponse.ok() && !(await sessionResponse.json())?.user, "sign-out clears the session on the current host");
await buyer.goto(new URL("/workspace", BASE).href);
record(new URL(buyer.url()).pathname === "/sign-in", "signed-out buyer cannot return to workspace");

const pages = [specialist, buyer, finance, admin];
record(pages.every((p) => p.errors.length === 0), "no HTTP 5xx", pages.flatMap((p) => p.errors).join(", "));
record(pages.every((p) => p.providerCalls.length === 0), "the browser made no Paystack or Prembly request", pages.flatMap((p) => p.providerCalls).join(", "));
await browser.close();
console.log(`${results.filter(Boolean).length}/${results.length} checks passed (${MODE})`);
process.exit(results.every(Boolean) ? 0 : 1);
