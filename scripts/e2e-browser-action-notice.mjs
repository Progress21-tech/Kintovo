// Browser check: a rejected plain-form server action shows a readable message (src/components/ActionNotice.tsx).
// Run against a production build with seeded data:
//   npm install --no-save playwright-core && BASE_URL=http://localhost:3000 node scripts/e2e-browser-action-notice.mjs
import { chromium } from "playwright-core";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const PASSWORD = "Kintovo-demo-only!2026";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const results = [];
const record = (ok, name, detail = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`); };

async function signIn(page, email) {
  await page.goto(`${BASE}/sign-in`);
  await page.fill("input[name=email]", email);
  await page.fill("input[name=password]", PASSWORD);
  await page.click("button:has-text('Sign in')");
  await page.waitForURL(/\/workspace|\/consent/, { timeout: 60000 });
  await page.waitForLoadState("networkidle");
}

// Finds a form on the page that posts a server action and has a textarea, removes browser-side
// validation, empties the textarea and submits it, so the server-side check must reject it.
async function submitInvalid(page) {
  return page.evaluate(() => {
    const form = [...document.querySelectorAll("form")].find((f) => f.querySelector("textarea") && f.querySelector("button") && !f.closest("[hidden]") && f.offsetParent !== null);
    if (!form) return false;
    form.noValidate = true;
    form.querySelectorAll("[required],[minlength]").forEach((el) => { el.removeAttribute("required"); el.removeAttribute("minlength"); });
    form.querySelectorAll("textarea").forEach((t) => { t.value = ""; });
    const radios = form.querySelectorAll("input[type=radio]");
    if (radios.length) radios[0].checked = true;
    (form.querySelector("button[type=submit]") ?? form.querySelector("button")).click();
    return true;
  });
}

const page = await browser.newPage();
const serverErrors = [];
page.on("response", (r) => { if (r.status() >= 500) serverErrors.push(`${r.status()} ${r.url()}`); });

await signIn(page, "ops@example.test");
record(page.url().includes("/workspace"), "sign in as operations user", page.url());

let tested = false;
for (const path of ["/workspace/operations/briefs", "/workspace/operations/trust", "/workspace/operations/disputes", "/workspace/operations/complaints", "/workspace/operations"]) {
  await page.goto(`${BASE}${path}`);
  if (!(await submitInvalid(page))) continue;
  const notice = page.locator(".action-notice");
  try {
    await notice.waitFor({ state: "visible", timeout: 30000 });
    const text = (await notice.innerText()).replace("×", "").trim();
    record(text.length > 10 && !/Too small|expected string/i.test(text), `rejected form on ${path} shows a readable message`, `"${text}"`);
    record(page.url().includes(path) && page.url().includes("actionError="), "stays on the same page", page.url().replace(BASE, ""));
    await page.click(".action-notice-dismiss");
    await notice.waitFor({ state: "detached", timeout: 10000 });
    record(!page.url().includes("actionError="), "dismissing removes the message and the URL parameter", page.url().replace(BASE, ""));
    await submitInvalid(page);
    await notice.waitFor({ state: "visible", timeout: 30000 });
    record(true, "a second rejected submission shows the message again");
  } catch (error) {
    record(false, `rejected form on ${path} shows a message`, String(error).slice(0, 200));
  }
  tested = true;
  break;
}
if (!tested) record(false, "found a form with a text field to test");

const response = await page.request.get(`${BASE}/workspace?actionError=${encodeURIComponent("Shown from the URL")}`);
record(response.ok(), "workspace renders with an actionError parameter");

record(serverErrors.length === 0, "no HTTP 5xx responses", serverErrors.join(", "));
await browser.close();
console.log(`${results.filter(Boolean).length}/${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
