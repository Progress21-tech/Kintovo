import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { absoluteUrl, appOrigin, canonicalHostRedirects } from "../lib/app-url";

/** Custom domain (kintovo.xyz): absolute links and the opt-in canonical-host redirect. */
describe("app origin and absolute links", () => {
  test("uses AUTH_URL, normalised to its origin", () => {
    assert.equal(appOrigin({ NODE_ENV: "production", AUTH_URL: "https://kintovo.xyz/" }), "https://kintovo.xyz");
    assert.equal(absoluteUrl("/verify-email?token=abc", { NODE_ENV: "production", AUTH_URL: "https://kintovo.xyz" }), "https://kintovo.xyz/verify-email?token=abc");
    assert.equal(absoluteUrl("/reset-password?token=x", { NODE_ENV: "production", AUTH_URL: "https://kintovo.xyz" }), "https://kintovo.xyz/reset-password?token=x");
  });

  test("Preview deployments without AUTH_URL use their own https address", () => {
    assert.equal(appOrigin({ NODE_ENV: "production", VERCEL_URL: "kintovo-git-branch.vercel.app" }), "https://kintovo-git-branch.vercel.app");
  });

  test("production refuses missing, plain-http or localhost origins instead of emailing them", () => {
    assert.throws(() => appOrigin({ NODE_ENV: "production" }), /AUTH_URL is not set/);
    assert.throws(() => appOrigin({ NODE_ENV: "production", AUTH_URL: "http://kintovo.xyz" }), /HTTPS/);
    assert.throws(() => appOrigin({ NODE_ENV: "production", AUTH_URL: "https://localhost:3000" }), /HTTPS/);
    assert.throws(() => appOrigin({ NODE_ENV: "production", AUTH_URL: "not a url" }), /valid URL/);
    assert.equal(appOrigin({ NODE_ENV: "development" }), "http://localhost:3000");
  });

  test("only same-site paths become absolute links", () => {
    const env = { NODE_ENV: "production", AUTH_URL: "https://kintovo.xyz" };
    assert.throws(() => absoluteUrl("https://evil.example/x", env));
    assert.throws(() => absoluteUrl("//evil.example/x", env));
    assert.throws(() => absoluteUrl("/\\evil.example", env));
  });
});

describe("canonical host redirect (opt-in)", () => {
  const on = { CANONICAL_HOST_REDIRECT: "true", VERCEL_ENV: "production", AUTH_URL: "https://kintovo.xyz" };

  test("is off unless explicitly enabled on a Production build with an https AUTH_URL", () => {
    assert.deepEqual(canonicalHostRedirects({}), []);
    assert.deepEqual(canonicalHostRedirects({ ...on, CANONICAL_HOST_REDIRECT: undefined }), []);
    assert.deepEqual(canonicalHostRedirects({ ...on, VERCEL_ENV: "preview" }), []);
    assert.deepEqual(canonicalHostRedirects({ ...on, AUTH_URL: "http://kintovo.xyz" }), []);
  });

  test("redirects pages on other hosts to kintovo.xyz, keeping the path; never API routes or the canonical host", async () => {
    const [rule] = canonicalHostRedirects(on);
    // The same matchers Next.js uses for redirects.
    const { getPathMatch } = await import("next/dist/shared/lib/router/utils/path-match.js");
    const { matchHas, prepareDestination } = await import("next/dist/shared/lib/router/utils/prepare-destination.js");
    const match = getPathMatch(rule.source, { removeUnnamedParams: true });
    const redirect = (host: string, path: string) => {
      const params = match(path);
      if (!params) return null;
      const hasParams = matchHas({ headers: { host } } as never, {}, [], rule.missing);
      if (!hasParams) return null;
      const { parsedDestination: d } = prepareDestination({ appendParamsToQuery: false, destination: rule.destination, params, query: {} });
      return `${d.protocol}//${d.hostname}${d.port ? `:${d.port}` : ""}${d.pathname}`;
    };
    assert.equal(redirect("kintovo.vercel.app", "/workspace"), "https://kintovo.xyz/workspace");
    assert.equal(redirect("www.kintovo.xyz", "/sign-in"), "https://kintovo.xyz/sign-in");
    assert.equal(redirect("kintovo.vercel.app", "/workspace/admin/health"), "https://kintovo.xyz/workspace/admin/health");
    assert.equal(redirect("kintovo.vercel.app", "/"), "https://kintovo.xyz/");
    assert.equal(redirect("kintovo.xyz", "/workspace"), null, "the canonical host is never redirected");
    assert.equal(redirect("KINTOVO.XYZ:443", "/workspace"), null, "host matching ignores case and port");
    assert.equal(redirect("kintovo.vercel.app", "/api/webhooks/paga/payouts"), null, "webhooks keep working on the old host");
    assert.equal(redirect("kintovo.vercel.app", "/api/auth/callback/google"), null);
    assert.equal(redirect("kintovo.vercel.app", "/api/health"), null);
    assert.equal(redirect("kintovo.vercel.app", "/monitoring"), null);
    assert.equal(redirect("kintovo.vercel.app", "/apiary"), "https://kintovo.xyz/apiary", "only the api/ prefix is excluded");
    assert.equal(redirect("kintovoxxyz.attacker.example", "/x"), "https://kintovo.xyz/x", "dots in the host are matched literally");
  });
});
