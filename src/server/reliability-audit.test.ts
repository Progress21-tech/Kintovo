import "dotenv/config";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { z } from "zod";
import { retryHandler } from "@/components/ErrorFallback";
import { EXPECTED_LATEST_MIGRATION, getSchemaStatus } from "./schema-status";

/** Regression tests for the 29 November 2026 reliability audit. */

describe("database schema status", () => {
  test("the expected migration is the newest migration folder", () => {
    const folders = readdirSync(join(process.cwd(), "prisma", "migrations"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
    assert.equal(EXPECTED_LATEST_MIGRATION, folders.at(-1), "Update EXPECTED_LATEST_MIGRATION in src/server/schema-status.ts when adding a migration.");
  });

  test("a fully migrated database reports current", async () => {
    assert.equal(await getSchemaStatus(), "current");
  });
});

describe("error boundary retry", () => {
  test("uses whichever retry callback the installed Next.js version provides", () => {
    const calls: string[] = [];
    retryHandler({ error: new Error("x"), retry: () => calls.push("retry"), reset: () => calls.push("reset") })();
    retryHandler({ error: new Error("x"), unstable_retry: () => calls.push("unstable_retry"), reset: () => calls.push("reset") })();
    retryHandler({ error: new Error("x"), reset: () => calls.push("reset") })();
    assert.deepEqual(calls, ["retry", "unstable_retry", "reset"]);
  });
});

describe("form fields absent from the form", () => {
  // FormData.get() returns null for a field the form does not contain, and Zod's
  // .optional() accepts undefined but not null. The talent shortlist read an optional
  // `note` that its form never sends, so every shortlist attempt was rejected.
  test("null from FormData.get() must be mapped to undefined for optional fields", () => {
    const form = new FormData();
    form.set("projectId", "p1");
    form.set("profileId", "s1");
    const schema = z.object({ projectId: z.string().min(1), profileId: z.string().min(1), note: z.string().trim().max(500).optional() });
    assert.equal(schema.safeParse({ projectId: form.get("projectId"), profileId: form.get("profileId"), note: form.get("note") }).success, false);
    assert.equal(schema.safeParse({ projectId: form.get("projectId"), profileId: form.get("profileId"), note: form.get("note") ?? undefined }).success, true);
  });
});
