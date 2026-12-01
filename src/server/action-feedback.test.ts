import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { z } from "zod";
import { issueMessage, returnPath } from "./action-feedback";

/** Regression tests for form actions that used to fail without telling the user why. */

describe("validation messages shown to users", () => {
  test("generated messages name the field in plain language", () => {
    const schema = z.object({ password: z.string().min(12), reviewerNote: z.string().trim().min(4), email: z.email(), website: z.url(), decision: z.enum(["APPROVED", "REJECTED"]) });
    const message = (input: Record<string, unknown>) => {
      const result = schema.safeParse({ password: "long-enough-password", reviewerNote: "fine", email: "a@b.co", website: "https://kintovo.com", decision: "APPROVED", ...input });
      assert.equal(result.success, false);
      return issueMessage(result.error!, "fallback");
    };
    assert.equal(message({ password: "short" }), "Password must be at least 12 characters.");
    assert.equal(message({ reviewerNote: "ok" }), "Reviewer note must be at least 4 characters.");
    assert.equal(message({ email: "nope" }), "Email must be a valid email address.");
    assert.equal(message({ website: "nope" }), "Website must be a valid web address.");
    assert.equal(message({ decision: "MAYBE" }), "Decision must be one of the available options.");
    assert.equal(message({ reviewerNote: undefined }), "Reviewer note is required.");
  });

  test("messages written in a schema are kept as written", () => {
    const result = z.object({ amount: z.string().min(1, "Enter an amount.") }).safeParse({ amount: "" });
    assert.equal(issueMessage(result.error!, "fallback"), "Enter an amount.");
  });

  test("hidden identifier fields and top-level values fall back to the action's own message", () => {
    const hidden = z.object({ projectId: z.string().min(1) }).safeParse({ projectId: null });
    assert.equal(issueMessage(hidden.error!, "This brief could not be found."), "This brief could not be found.");
    const single = z.string().min(1).safeParse(null);
    assert.equal(issueMessage(single.error!, "This item could not be found."), "This item could not be found.");
  });

  test("an unticked checkbox is reported as needing to be ticked", () => {
    const result = z.object({ acceptTerms: z.literal("on") }).safeParse({});
    assert.equal(issueMessage(result.error!, "fallback"), "Accept terms must be ticked to continue.");
    const wrong = z.object({ acceptTerms: z.literal("on") }).safeParse({ acceptTerms: "yes" });
    assert.equal(issueMessage(wrong.error!, "fallback"), "Accept terms must be ticked to continue.");
  });
});

describe("returning to the submitting page", () => {
  test("keeps the path and query of the referring page", () => {
    assert.equal(returnPath("https://kintovo.com/workspace/projects/p1?tab=delivery"), "/workspace/projects/p1?tab=delivery");
  });

  test("drops an earlier error so messages do not accumulate", () => {
    assert.equal(returnPath("https://kintovo.com/workspace/campaigns?actionError=old&actionErrorId=abc&x=1"), "/workspace/campaigns?x=1");
  });

  test("never produces an off-site redirect", () => {
    assert.equal(returnPath("https://kintovo.com//evil.example/path"), "/evil.example/path");
    assert.equal(returnPath("https://evil.example/workspace"), "/workspace");
    assert.equal(returnPath("not a url"), "/workspace");
    assert.equal(returnPath(null), "/workspace");
  });
});

describe("form actions report their failures", () => {
  // Every server action used directly by a <form> must explain a rejected submission. A bare
  // `return;` is only acceptable inside a transaction callback, where it means another user
  // changed the record first and the refreshed page shows the current state.
  test("no bare return outside a transaction callback", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/actions\.ts$/.test(name)) files.push(path);
      }
    };
    walk(join(process.cwd(), "app"));
    const offenders: string[] = [];
    for (const file of files) {
      readFileSync(file, "utf8").split(/\r?\n/).forEach((line, index) => {
        if (/\breturn;/.test(line) && !/^\s{4,}if \(!?(changed|claimed)\.count( !== 1)?\) return;/.test(line)) offenders.push(`${file}:${index + 1}`);
      });
    }
    assert.deepEqual(offenders, []);
  });
});
