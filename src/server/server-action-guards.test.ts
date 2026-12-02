import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/**
 * Defence in depth (security-and-access-control.md §2): every exported Server Action must check
 * who is calling before it does anything. A Server Action is a public POST endpoint, so a new
 * action that forgets `requireUser()` would be callable by anyone. This test reads the source
 * and fails when an exported action, or any helper it calls, never reaches an auth check.
 *
 * Public actions (sign-up and password reset) are listed explicitly below.
 */
const ROOT = path.resolve(__dirname, "../..");
const PRIMITIVE = /\b(requireUser|getSessionUser|auth)\(/;
const PUBLIC_ACTIONS = new Set([
  "app/register/actions.ts#registerAccount",
  "app/forgot-password/actions.ts#requestPasswordReset",
  "app/reset-password/actions.ts#resetPassword",
]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "node_modules" || name === "generated" ? [] : files(full);
    return /\.(ts|tsx)$/.test(name) && !name.endsWith(".test.ts") ? [full] : [];
  });
}

/** Top-level functions: from `function name(` (or `const name = async (`) to the next line that starts with `}`. */
function functions(source: string) {
  const result = new Map<string, { exported: boolean; body: string }>();
  const pattern = /^(export )?(?:async )?function (\w+)\s*\(|^(export )?const (\w+) = async\b/gm;
  for (const match of source.matchAll(pattern)) {
    const start = match.index!;
    const end = source.indexOf("\n}", start);
    result.set(match[2] ?? match[4], { exported: Boolean(match[1] ?? match[3]), body: source.slice(start, end === -1 ? undefined : end) });
  }
  return result;
}

/** Names of functions (local or imported from src/server) that reach an auth primitive. */
function guardedNames(all: Map<string, { body: string }>) {
  const guarded = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const [name, fn] of all) {
      if (guarded.has(name)) continue;
      const body = fn.body.slice(fn.body.indexOf("(") + 1);
      if (PRIMITIVE.test(body) || [...guarded].some((other) => new RegExp(`\\b${other}\\(`).test(body))) { guarded.add(name); changed = true; }
    }
  }
  return guarded;
}

describe("server action guards", () => {
  const serverHelpers = new Map<string, { body: string }>();
  for (const file of files(path.join(ROOT, "src/server"))) for (const [name, fn] of functions(readFileSync(file, "utf8"))) if (fn.exported) serverHelpers.set(name, fn);
  const actionFiles = files(path.join(ROOT, "app")).filter((file) => /^\s*["']use server["']/.test(readFileSync(file, "utf8")));

  test("finds the Server Action modules", () => {
    assert.ok(actionFiles.length >= 20, `expected at least 20 "use server" modules, found ${actionFiles.length}`);
  });

  test("every exported Server Action checks the caller", () => {
    const unguarded: string[] = [];
    for (const file of actionFiles) {
      const local = functions(readFileSync(file, "utf8"));
      const guarded = guardedNames(new Map([...serverHelpers, ...local]));
      for (const [name, fn] of local) {
        const id = `${path.relative(ROOT, file).replace(/\\/g, "/")}#${name}`;
        if (fn.exported && !guarded.has(name) && !PUBLIC_ACTIONS.has(id)) unguarded.push(id);
      }
    }
    assert.deepEqual(unguarded, [], `Server Actions without an auth check (add requireUser() or list them as public): ${unguarded.join(", ")}`);
  });

  test("the public-action list has no stale entries", () => {
    const exported = new Set(actionFiles.flatMap((file) => [...functions(readFileSync(file, "utf8"))].filter(([, fn]) => fn.exported).map(([name]) => `${path.relative(ROOT, file).replace(/\\/g, "/")}#${name}`)));
    assert.deepEqual([...PUBLIC_ACTIONS].filter((id) => !exported.has(id)), []);
  });
});
