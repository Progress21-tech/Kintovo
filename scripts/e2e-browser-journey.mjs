// Browser test for Kintovo. Requires a running server seeded with demo data
// (ENABLE_DEMO_SEED=1 npm run db:seed) and Google Chrome installed. Run:
//   npm install --no-save playwright-core && BASE_URL=http://localhost:3000 node scripts/e2e-browser-journey.mjs
// Use only against local or staging environments: it creates accounts and records.
// End-to-end browser journey across roles against a running Kintovo server
// seeded with demo data. Every step records real outcomes; nothing is assumed.
import { chromium } from "playwright-core";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const PASSWORD = "Kintovo-demo-only!2026";
const stamp = Date.now().toString(36);
const ERROR_MARKERS = ["We couldn’t complete that request", "We couldn’t load this page", "Application error", "Internal Server Error"];
const browser = await chromium.launch({ channel: "chrome", headless: process.env.HEADED ? false : true });
let failures = 0; const steps = [];

async function newSession(label) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage(); page.setDefaultTimeout(Number(process.env.STEP_TIMEOUT ?? 30000)); page.setDefaultNavigationTimeout(Number(process.env.NAV_TIMEOUT ?? 60000));
  page.__errors = [];
  page.on("pageerror", (e) => page.__errors.push(`pageerror: ${String(e).slice(0, 300)}`));
  page.on("response", (r) => { if (r.status() >= 500 && r.url().startsWith(BASE)) page.__errors.push(`HTTP ${r.status()} ${r.request().method()} ${r.url().replace(BASE, "")}`); });
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource: the server responded with a status of 404/.test(m.text())) page.__errors.push(`console: ${m.text().slice(0, 300)}`); });
  page.__label = label;
  return page;
}
async function signIn(page, email, password = PASSWORD) {
  await page.goto(`${BASE}/sign-in`);
  await page.fill("input[name=email]", email); await page.fill("input[name=password]", password);
  await page.click("button:has-text('Sign in')");
  await page.waitForURL(/\/workspace|\/consent/, { timeout: 30000 });
  await page.waitForLoadState("networkidle");
}
async function settle(page) { await page.waitForLoadState("networkidle", { timeout: 45000 }).catch(() => {}); await page.waitForTimeout(400); }

async function step(page, name, fn, { expectText, expectNoAlert = true } = {}) {
  page.__errors = [];
  let detail = ""; let ok = true;
  try { await fn(); await settle(page); } catch (error) { ok = false; detail = `threw: ${String(error.message ?? error).split("\n")[0].slice(0, 250)}`; }
  const body = await page.locator("body").innerText().catch(() => "");
  const boundary = ERROR_MARKERS.find((m) => body.includes(m));
  if (boundary) { ok = false; detail += ` ERROR BOUNDARY "${boundary}" ${body.match(/Reference: (\S+)/)?.[1] ?? ""}`; }
  if (page.__errors.length) { ok = false; detail += ` ${page.__errors.slice(0, 3).join(" | ")}`; }
  const alerts = await page.locator(".form-alert, main [role=alert]").allInnerTexts().catch(() => []);
  const realAlerts = alerts.filter((a) => a.trim() && !/Something went wrong/.test(a));
  if (expectNoAlert && realAlerts.length) { ok = false; detail += ` form-alert: ${realAlerts.join(" / ").slice(0, 250)}`; }
  if (expectText && !body.includes(expectText)) { ok = false; detail += ` missing text "${expectText}"`; }
  console.log(`${ok ? "PASS" : "FAIL"}  [${page.__label}] ${name}${detail ? ` —${detail}` : ""}  (${page.url().replace(BASE, "")})`);
  steps.push({ actor: page.__label, name, ok, detail, url: page.url() });
  if (!ok) failures += 1;
  return ok;
}
const panelWith = (page, text) => page.locator("section.panel, article.panel, .panel").filter({ hasText: text }).first();

// ---------- 1. Business onboarding ----------
const bizEmail = `qa-biz-${stamp}@example.test`;
const biz = await newSession("new business");
await step(biz, "register business account", async () => {
  await biz.goto(`${BASE}/register?as=BUSINESS`);
  await biz.selectOption("select[name=context]", "BUSINESS").catch(() => {});
  await biz.fill("input[name=name]", "QA Business Owner");
  await biz.fill("input[name=email]", bizEmail);
  await biz.fill("input[name=password]", PASSWORD);
  await biz.fill("input[name=organisation]", `QA Org ${stamp}`);
  await biz.check("input[name=acceptTerms]"); await biz.check("input[name=acceptPrivacy]");
  await biz.click("button:has-text('Create account')");
  await biz.waitForTimeout(3000);
});
await step(biz, "sign in as new business", async () => { if (!biz.url().includes("/workspace")) await signIn(biz, bizEmail); }, { expectText: "Good to see you" });

// ---------- 2. Goal discovery / project creation ----------
const title = `QA launch ${stamp}`;
let projectUrl = "";
await step(biz, "create project brief (rules-based)", async () => {
  await biz.goto(`${BASE}/workspace/projects/new`);
  await biz.fill("input[name=title]", title);
  await biz.fill("textarea[name=objective]", "We want to launch a short video campaign to reach university students in Lagos ahead of exams.");
  await biz.fill("input[name=targetMarket]", "Nigeria");
  const ai = biz.locator("input[name=aiConsent]"); if (await ai.count() && await ai.isChecked()) await ai.uncheck();
  const path = biz.locator("select[name=path]"); if (await path.count()) await path.selectOption("INDIVIDUAL").catch(() => {});
  else await biz.locator("input[name=path][value=INDIVIDUAL]").check().catch(() => {});
  await biz.fill("input[name=budgetMin]", "100000").catch(() => {}); await biz.fill("input[name=budgetMax]", "400000").catch(() => {});
  await biz.click("button:has-text('Save draft and review plan')");
  await biz.waitForURL(/\/workspace\/projects\/(?!new)[^/?]+/, { timeout: 60000 });
  projectUrl = biz.url().split("?")[0];
}, { expectText: "Workstream recommendations" });
const projectId = projectUrl.split("/").pop();
await step(biz, "submit brief for human review", async () => { await biz.click("button:has-text('Submit for human review')"); await biz.waitForURL(/submitted=1/, { timeout: 60000 }); }, { expectText: "operations reviewer" });

// ---------- 3. Operations review ----------
const ops = await newSession("ops");
await step(ops, "sign in ops@example.test", () => signIn(ops, "ops@example.test"));
await step(ops, "move brief to matching", async () => {
  await ops.goto(`${BASE}/workspace/operations/briefs`);
  const card = panelWith(ops, title);
  await card.locator("textarea[name=note]").fill("QA review: scope is clear, ready for matching.");
  await card.locator("button:has-text('Move to matching')").click();
  await ops.waitForTimeout(1500);
}, { expectText: "review was recorded" });

// ---------- 4. Talent discovery, shortlist, invitation ----------
await step(biz, "talent discovery page for project", async () => { await biz.goto(`${BASE}/workspace/talent?projectId=${projectId}`); }, { expectText: "Ada Example" });
await step(biz, "shortlist Ada Example", async () => {
  const card = biz.locator("article, .panel, .talent-card").filter({ hasText: "Ada Example" }).filter({ has: biz.locator("button:has-text('Shortlist')") }).first();
  await card.locator("select[name=projectId]").selectOption({ label: title });
  await card.locator("button:has-text('Shortlist')").click();
  await card.locator(".form-success, .form-alert").first().waitFor({ timeout: 20000 });
});
await step(biz, "invite shortlisted specialist", async () => {
  await biz.goto(projectUrl);
  await biz.click("summary:has-text('Invite to this project')");
  await biz.fill("textarea[name=message]", "QA invitation: please review this project.");
  await biz.click("button:has-text('Send project invitation')");
  await biz.waitForTimeout(2000); await biz.reload();
}, { expectText: "INVITED" });

// ---------- 5. Proposal and negotiation ----------
const spec = await newSession("specialist");
await step(spec, "sign in specialist@example.test", () => signIn(spec, "specialist@example.test"));
const fillProposal = async (page, amount) => {
  const form = page.locator("form.proposal-form").first();
  await form.locator("textarea[name=scope]").fill("Three short-form launch videos with captions and a posting plan for campus channels.");
  await form.locator("input[name=amount]").fill(String(amount));
  await form.locator("textarea[name=deliverables]").fill("Video 1\nVideo 2\nVideo 3");
  await form.locator("input[name=revisionAllowance]").fill("2");
  await form.locator("button:has-text('Send')").click();
  await page.page().waitForTimeout(2500); await page.page().reload();
};
await step(spec, "submit proposal", async () => {
  await spec.goto(`${BASE}/workspace/opportunities`);
  const card = panelWith(spec, title);
  await card.locator("summary:has-text('Prepare a proposal')").click();
  await fillProposal(card, 300000);
}, { expectText: "Latest proposal · version 1" });
await step(biz, "business counteroffers", async () => {
  await biz.goto(projectUrl);
  const s = biz.locator("summary:has-text('counteroffer')").first();
  await s.click();
  const form = biz.locator("form.proposal-form").first();
  await form.locator("input[name=amount]").fill("250000");
  await form.locator("button:has-text('Send counteroffer')").click();
  await biz.waitForTimeout(2500); await biz.reload();
}, { expectText: "version 2" });
await step(spec, "specialist accepts counteroffer → agreement", async () => {
  await spec.goto(`${BASE}/workspace/opportunities`);
  const card = panelWith(spec, title);
  await card.locator("button:has-text('Accept proposal and create agreement')").click();
  await spec.waitForTimeout(2000); await spec.reload();
}, { expectText: "Agreement version 1" });

// ---------- 6. Agreement acceptance ----------
await step(spec, "specialist accepts agreement", async () => {
  const card = panelWith(spec, title);
  await card.locator("input[name=acceptedTerms]").check();
  await card.locator("button:has-text('Accept agreement')").click();
  await spec.waitForTimeout(2000); await spec.reload();
});
await step(biz, "business accepts agreement", async () => {
  await biz.goto(projectUrl);
  const box = biz.locator("input[name=acceptedTerms]");
  if (await box.count()) { await box.first().check(); await biz.locator("button:has-text('Accept agreement')").first().click(); await biz.waitForTimeout(2000); }
  await biz.reload();
}, { expectText: "Milestone" });

// ---------- 7. Workspace, tasks, milestones ----------
await step(biz, "create task", async () => {
  await biz.goto(projectUrl);
  const form = biz.locator("form").filter({ has: biz.locator("button:has-text('Create task')") }).first();
  await form.locator("input[name=title]").fill("QA storyboard");
  await form.locator("textarea[name=description], input[name=description]").first().fill("Draft storyboard for video 1").catch(() => {});
  await form.locator("button:has-text('Create task')").click();
  await biz.waitForTimeout(2000); await biz.reload();
}, { expectText: "QA storyboard" });
await step(biz, "post project message", async () => {
  const form = biz.locator("form.message-form").filter({ has: biz.locator("button:has-text('Send message')") }).first();
  await form.locator("textarea[name=body]").fill("QA message: kickoff notes.");
  await form.locator("button:has-text('Send message')").click();
  await biz.waitForTimeout(2000); await biz.reload();
}, { expectText: "QA message: kickoff notes." });
await step(spec, "start milestone", async () => {
  await spec.goto(projectUrl);
  await spec.locator("button:has-text('Start milestone')").first().click();
  await spec.waitForTimeout(2000); await spec.reload();
});
const submitMilestone = async (note) => {
  await spec.goto(projectUrl);
  const form = spec.locator("form").filter({ has: spec.locator("input[name=evidenceUrl]") }).first();
  await form.locator("textarea[name=note]").fill(note);
  await form.locator("input[name=evidenceUrl]").fill("https://example.com/qa-evidence");
  await form.locator("button").last().click();
  await form.locator(".form-success, .form-alert").first().waitFor({ timeout: 20000 }).catch(() => {});
  await spec.reload();
};
await step(spec, "submit milestone", () => submitMilestone("QA first submission of the milestone deliverables."));
const review = async (decision, note) => {
  await biz.goto(projectUrl);
  const form = biz.locator("form").filter({ has: biz.locator(`input[type=radio][name=decision][value=${decision}]`) }).first();
  await form.locator(`input[type=radio][name=decision][value=${decision}]`).check();
  await form.locator("textarea[name=note]").fill(note);
  await form.locator("button").last().click();
  await biz.waitForTimeout(2500); await biz.reload();
};
await step(biz, "request revision", () => review("REVISION_REQUESTED", "QA: please fix caption timing on video 2."), { expectNoAlert: false, expectText: "QA: please fix caption timing" });
await step(spec, "resubmit milestone", () => submitMilestone("QA resubmission with caption timing fixed."));
await step(biz, "approve milestone", () => review("APPROVED", "QA: approved, thank you."), { expectNoAlert: false });
await step(biz, "financial records page after approval", async () => { await biz.goto(`${BASE}/workspace/payments`); }, { expectNoAlert: false });
await step(spec, "earnings page shows obligation", async () => { await spec.goto(`${BASE}/workspace/earnings`); }, { expectNoAlert: false });
await step(biz, "complete project", async () => {
  await biz.goto(projectUrl);
  await biz.locator("button:has-text('Mark project complete')").first().click(); await biz.waitForTimeout(2500);
  await biz.reload();
}, { expectNoAlert: false });

await step(biz, "project is completed", async () => { await biz.goto(projectUrl); }, { expectText: "Completed", expectNoAlert: false });
const rate = async (page, who) => {
  await page.goto(projectUrl);
  const form = page.locator("form").filter({ has: page.locator("input[name=engagementId]") }).filter({ has: page.locator("[name=rating]") }).first();
  const r = form.locator("[name=rating]").first();
  if (await r.evaluate((el) => el.tagName) === "SELECT") await r.selectOption("5"); else await form.locator("input[name=rating][value='5']").check();
  await form.locator("textarea[name=comment]").fill(`QA rating from ${who}`).catch(() => {});
  await form.locator("button").last().click();
  await page.getByRole("status").filter({ hasText: "Your recorded rating is 5/5." }).waitFor({ timeout: 20000 });
};
await step(biz, "business rates specialist", () => rate(biz, "business"));
await step(spec, "specialist rates business", () => rate(spec, "specialist"));
await step(spec, "duplicate rating is refused cleanly", async () => {
  await spec.goto(projectUrl);
  const forms = await spec.locator("form").filter({ has: spec.locator("input[name=engagementId]") }).filter({ has: spec.locator("[name=rating]") }).count();
  if (forms) throw new Error("rating form still offered after rating");
}, { expectNoAlert: false });

// ---------- Creator campaign ----------
const cbuyer = await newSession("buyer-campaign");
await step(cbuyer, "sign in buyer for campaign", () => signIn(cbuyer, "buyer@example.test"));
const ctitle = `QA campaign ${stamp}`;
const campaignCard = (page) => page.locator("article.campaign-card").filter({
  has: page.getByRole("heading", { name: ctitle, exact: true }),
});
await step(cbuyer, "create campaign inviting creator", async () => {
  await cbuyer.goto(`${BASE}/workspace/campaigns`);
  await cbuyer.click("summary:has-text('Create a campaign')");
  const f = cbuyer.locator("form").filter({ has: cbuyer.locator("button:has-text('Save campaign and send invitations')") });
  await f.locator("input[name=title]").fill(ctitle);
  await f.locator("textarea[name=objective]").fill("Drive exam-season sign-ups among students.");
  await f.locator("textarea[name=brief]").fill("Create one short video showing how the app helps with exam revision schedules.");
  await f.locator("textarea[name=platforms]").fill("Instagram");
  await f.locator("textarea[name=contentTypes]").fill("Short-form video");
  await f.locator("input[name=fixedFee]").fill("50000");
  await f.locator("input[name=creatorProfileIds]").first().check();
  await f.locator("button:has-text('Save campaign and send invitations')").click();
  await cbuyer.waitForURL(/created=|error=/, { timeout: 60000 });
}, { expectText: "Campaign created" });
const creator = await newSession("creator");
await step(creator, "sign in creator", () => signIn(creator, "creator@example.test"));
await step(creator, "creator accepts campaign terms", async () => {
  await creator.goto(`${BASE}/workspace/campaigns`);
  await campaignCard(creator).locator("button:has-text('Accept campaign terms')").click();
  await creator.waitForTimeout(2500); await creator.reload();
}, { expectText: "Submit content for approval" });
await step(creator, "creator submits content", async () => {
  const f = campaignCard(creator).locator("form").filter({ has: creator.locator("button:has-text('Submit content for approval')") }).first();
  await f.locator("input[name=title]").fill("QA exam video");
  await f.locator("input[name=submissionUrl]").fill("https://example.com/qa-video").catch(() => {});
  await f.locator("textarea[name=note]").fill("Draft video for approval, 30 seconds.");
  await f.locator("button:has-text('Submit content for approval')").click();
  await creator.waitForTimeout(2500); await creator.reload();
}, { expectText: "QA exam video" });
await step(cbuyer, "business approves content", async () => {
  await cbuyer.goto(`${BASE}/workspace/campaigns`);
  const content = campaignCard(cbuyer).locator(".submission-card").filter({ hasText: "QA exam video" });
  const form = content.locator("form").filter({ has: cbuyer.locator("button[name=decision][value=APPROVED]") });
  await form.locator("[name=reviewerNote]").fill("QA approved for publishing.");
  await form.locator("button[name=decision][value=APPROVED]").click();
  await cbuyer.waitForTimeout(2500);
});
await step(creator, "creator records publication", async () => {
  await creator.goto(`${BASE}/workspace/campaigns`);
  const f = campaignCard(creator).locator(".submission-card").filter({ hasText: "QA exam video" }).locator("form");
  await f.locator("input[name=publishedUrl]").fill("https://example.com/qa-published");
  await f.locator("button:has-text('Record publication')").click();
  await creator.waitForTimeout(2500); await creator.reload();
}, { expectText: "QA exam video · PUBLISHED" });

// ---------- 8. Notifications ----------
await step(spec, "notifications list + mark all read", async () => {
  await spec.goto(`${BASE}/workspace/notifications`);
  const all = spec.locator("button:has-text('Mark all read')"); if (await all.count()) { await all.click(); await spec.waitForTimeout(1500); }
}, { expectNoAlert: false });

// ---------- 9. Dispute (seed project) ----------
const buyer = await newSession("buyer");
await step(buyer, "sign in buyer@example.test", () => signIn(buyer, "buyer@example.test"));
await step(buyer, "open seed active project", async () => { await buyer.goto(`${BASE}/workspace/projects/seed-project-active`); }, { expectText: "Launch video set", expectNoAlert: false });

// ---------- 10. Admin ----------
const admin = await newSession("admin");
await step(admin, "sign in admin@example.test", () => signIn(admin, "admin@example.test"));
await step(admin, "admin user search", async () => { await admin.goto(`${BASE}/workspace/admin/users?q=qa-biz-${stamp}`); }, { expectText: bizEmail, expectNoAlert: false });
await step(admin, "admin audit filter (invalid date)", async () => { await admin.goto(`${BASE}/workspace/admin/audit?from=not-a-date&page=abc`); }, { expectNoAlert: false });
await step(admin, "admin audit shows QA events", async () => { await admin.goto(`${BASE}/workspace/admin/audit?entityId=${projectId}`); }, { expectText: "PROJECT_BRIEF_DRAFT_CREATED", expectNoAlert: false });

await browser.close();
console.log(`\n${steps.length - failures}/${steps.length} steps passed; project ${projectId}; business ${bizEmail}`);
process.exitCode = failures ? 1 : 0;
