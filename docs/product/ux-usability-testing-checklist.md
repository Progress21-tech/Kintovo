# Kintovo usability testing

## Frontend inventory at 443d167

| Area | Current state | Interaction issue | Visual issue | Priority |
|---|---|---|---|---|
| Public website | App Router marketing group, reusable header and footer, native FAQ disclosures | Mobile menu omits sign-in and stays open after same-page jumps | Sticky header obscures anchor targets and the sample plan fades mid-row | 3 |
| Business dashboard | Server-rendered role overview and project list | Primary action also offered to organisation members unable to create briefs | A positional mobile CSS selector hides recent project titles | 1 |
| Professional dashboard | Private profile summary, opportunities, versioned proposals and agreements | Submitted users see onboarding prompts again. Acceptance lacks a pending state | Key work destinations are buried in body copy | 1 |
| Creator experience | Shared professional home, creator profile and campaign workflows | Campaign decisions can be clicked again while saving | Profile and campaign next steps compete on overview | 2 |
| Admin dashboard | Admin console links to operation settings. Server loads switches and ceiling records | Settings writes lack local confirmation and recovery | Sixteen similar rows repeat currency and level | 1 |
| Project workspace | Single role-aware project route for scope, team, delivery and agreements | Deep scrolling between tasks, messages and offers. Scope editor trims separators while typing | Delivery controls compete with the surrounding brief | 1 |
| Forms and dialogs | React action state, browser constraint validation, native confirmations and details | Resolved validation errors can reset uncontrolled drafts. Plain-action buttons lack pending feedback | Required fields and disabled reasons vary | 1 |
| Shared components | WorkspaceNav, PageHeader, Panel, ActionNotice, FormStatus, FileInput and route boundaries | Closed mobile sidebar remains keyboard reachable. File upload fallback has no ready state | Small helper text, tight controls and narrow layouts | 1 |

Server components load role-scoped Prisma records. Server actions mutate and revalidate paths. Client forms use React state, useActionState and native form submission. Plain-form failures redirect to the shared ActionNotice. Workspace loading has a skeleton, and route error boundaries offer a retry. Navigation groups depend on existing role and sandbox flags. The project uses Onest, Phosphor icons, paper and ink surfaces, coral actions, semantic status colours, CSS transitions and predominantly 680px and 900px breakpoints.

Implementation order is action feedback and draft recovery, admin settings and role journeys, responsive layout, then the public entry points.

## Participant sessions

Use a seeded local or staging workspace with fictional records. Give each participant a role, an objective and a starting page. Ask them to think aloud. Record their first click, whether they finish without help and what they believe has been saved. Run payment-related scenarios against labelled test records.

| Role | Task to give the participant | Expected outcome |
|---|---|---|
| Business owner | Start a brief for a campus launch. Submit an incomplete objective, then correct it. | The summary names the required fields. Selecting an issue focuses that input. The saved draft opens with its planning source and editable workstreams. |
| Business owner | Add two roles separated by a comma and two deliverables on separate lines. Cancel a removal, save, then reopen the project. | Separators survive typing, the cancelled item stays, and the saved plan contains the intended items. |
| Business owner | Shortlist a professional, send an invitation and negotiate the latest offer. Open the agreement from Commercial records. | The correct engagement opens. Each response belongs to a specific version. Acceptance shows which party still needs to act. |
| Project manager | Find an active project on a phone, assign a task and send a message. | Recent project titles are readable. Section links find tasks and messages. The message appears once with the correct author. |
| Specialist | Find an invitation, send an over-ceiling offer, then correct the fee. | The error explains the limit. Scope, deliverables and other terms remain available for correction. A valid offer appears in history. |
| Specialist | Submit a portfolio item without evidence. Correct it with a supported file and download it as its owner. | The draft survives validation. File readiness or upload progress is visible. The saved file opens through the private download route. |
| Specialist and buyer | Submit a deliverable, request a revision, resubmit and approve. | Each party sees the next available action. Requested changes are readable in the milestone and recorded in its history. The buyer can find the corresponding payment record. |
| Creator | Open a campaign invitation, review compensation and usage rights, accept and submit content for review. | The creator can find campaign work from the overview and professional home. Content and review status update after each confirmed action. |
| Administrator | Find Specialist Rate Ceilings. Edit one level while leaving an unsaved edit in another currency. | All four levels appear per currency. Saved and missing values are distinct. Only the active form is busy. A successful write survives reload and leaves the other draft intact. |
| Administrator | Test an invalid ceiling and retry a failed write in a disposable environment. Pause and re-enable a feature. | Invalid input is blocked. Failure keeps the draft and identifies the failed operation. Saved fee and switch state match the server. |
| Administrator | Filter users, inspect verification and financial review queues, then find the audit trail. | Filters retain context and each queue is available only to authorised roles. Cancel a destructive confirmation and verify the account remains usable. |

## Checks for each task

- [ ] Try a normal connection and a delayed response. Repeat a click or press Enter twice. Count the resulting records.
- [ ] On a recoverable rejection, inspect the input, status text and available recovery action. Reload after saving and compare the displayed record.
- [ ] Try the experience at 320, 430, 768, 1366 and 1920 CSS pixels wide. Inspect long names, currency amounts, form labels and table scrolling. Also try 200% zoom.
- [ ] Use Tab, Shift+Tab, Enter, Space and Escape. Check the skip link, drawer focus containment, focus restoration, collapsed desktop navigation and disclosure links.
- [ ] Enable reduced motion. With a screen reader, check field names, required fields, pending and completion announcements and the target of each section link.
- [ ] Test empty and populated lists and a restricted role. Record whether the participant correctly identifies who must act next.

## Observation log

| Role and task | Device and assistive technology | Observed behaviour or participant quote | Outcome and help needed | Severity | Frequency | Owner and retest |
|---|---|---|---|---|---|---|
| | | | | | | |

Use **critical** for lost work, unintended commitments or an inaccessible critical workflow. Use **high** when a core task is blocked without help, **medium** when there is a recoverable detour and **low** for a cosmetic issue with little task impact. Triage critical issues immediately. Within each severity, prioritise repeated observations and frequently used workflows.

## Visual reference

The desktop captures use the same 1366 × 900 viewport. The admin screens contain the repository’s fictional demo data.

| Surface | Before | After |
|---|---|---|
| Specialist Rate Ceilings | [Original settings](screenshots/before-settings.png) | [Currency groups and level cards](screenshots/after-settings.png) |
| Public homepage | [Original hero](screenshots/before-home.png) | [Goal and example plan](screenshots/after-home.png) |

At 320 × 740, review the [admin settings layout](screenshots/mobile-settings.png) and [project workspace section links](screenshots/mobile-seed-project-active.png).

## Engineering verification

These are automated checks on fictional local data. Participant observations belong in the observation log above.

| Browser context | Responsive routes |
|---|---|
| Public | Home, specialist registration and sign-in |
| Business | Overview, project list, new brief, active project, agreements, talent and settings |
| Specialist | Overview, professional home, profile and opportunities |
| Creator | Overview, professional home and campaigns |
| Administrator | Admin console, users and platform settings |

Each of these 20 role and route pairs was loaded in Chromium at 320 × 740, 430 × 932, 768 × 1024, 1366 × 900 and 1920 × 1080. The sweep checked the loaded content for page-level horizontal overflow and route errors. Separate interaction checks exercised native validation, keyboard navigation, focus restoration, clipboard success and denial, draft recovery, a rejected database write and a successful retry. File testing used the local private-storage path.

For a repeat run, use a disposable PostgreSQL database, the repository’s demo seed and the browser setup described at the top of each script. Use UTC for the test database. On the base commit and this branch, the outbox retry timing assertion also depends on the database session time zone.

```sh
npm test
npx --no-install tsc --noEmit
npm run lint
npm run build
node scripts/e2e-browser-action-notice.mjs
node scripts/e2e-browser-upload.mjs
node scripts/e2e-browser-ceilings.mjs
node scripts/e2e-browser-journey.mjs
```

Use the participant sessions to check comprehension of ceiling limits, negotiation status and the next person responsible for a milestone. Screen-reader walkthroughs, physical-device testing, live object storage and external providers need separate verification.

## Account recovery, operations and finance

The follow-up covers missing and expired reset links, specialist assessment assignment and review, operations queue navigation, payment and verification feedback, and section links in the published legal documents. The branch builds on the Paga wallet release. The four main audience links still lead to the matching homepage sections. See the mobile captures for [password recovery](screenshots/mobile-password-recovery.png) and [terms navigation](screenshots/mobile-terms-topics.png).

The additional responsive sweep opens 28 role and route pairs at 320 × 740, 768 × 1024 and 1366 × 900. It covers public About, Contact, Terms, Privacy, the four audience and how-it-works redirects, both password recovery routes, specialist assessments, verification and earnings, business payments, the payment return, verification and funding, plus 11 operations routes including the overview. The Chromium sweep passed all 84 checks. Separate Chromium flows verified a reset with a local fixture token, sign-in with the updated password, and an assessment from assignment through evidence, score and reviewer feedback.

Run the finance screen checks with `MODE=sandbox node scripts/e2e-browser-finance-sandbox.mjs` and `MODE=production node scripts/e2e-browser-finance-sandbox.mjs` against the corresponding local server modes. All 16 sandbox checks and 7 production-mode checks passed with fictional data. The screen tests did not submit requests to payment or verification providers.

Human sessions, assistive technology and physical devices still need direct testing. Use approved test accounts and the providers’ own test environments to verify email delivery, live camera capture, object storage and provider flows.

After the recovery link contrast fix, an axe-core scan reported zero violations across the ten sampled public and Operations pages at 390 × 900. The scan used the WCAG 2.0 and 2.1 A and AA rule tags. Chromium verified keyboard navigation to legal sections, and WebKit reproduced the public recovery and legal navigation checks. The signed-in WebKit run and Firefox run did not complete in this environment.
