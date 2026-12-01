import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

/**
 * Feedback for server actions that are submitted by plain `<form action={...}>` elements.
 *
 * Those forms have no state to return an error into, so a failed check used to `return;`
 * and the user saw nothing happen. `actionError` instead sends the browser back to the page
 * the form was on with an `actionError` query parameter, which `ActionNotice` (rendered by
 * the workspace layout) shows as an alert.
 *
 * Call it as `return actionError("...")` and never inside a `try` block or a database
 * transaction callback: `redirect()` works by throwing.
 */

export const ACTION_ERROR_PARAM = "actionError";
/** Makes every failure a distinct URL, so a repeated identical failure is shown again. */
export const ACTION_ERROR_ID_PARAM = "actionErrorId";

// Zod's default English messages ("Too small: expected string to have >=12 characters") are
// not written for end users. A schema's own message still takes precedence over this map;
// it only replaces the library defaults. Messages begin in lower case so `issueMessage` can
// prefix the field label ("Reviewer note must be at least 4 characters.").
z.config({
  customError: (issue) => {
    const sizeKind = "origin" in issue ? issue.origin : undefined;
    switch (issue.code) {
      case "invalid_type":
        if (issue.input === undefined || issue.input === null) return "is required";
        return issue.expected === "number" ? "must be a number" : undefined;
      case "too_small": {
        const minimum = Number(issue.minimum);
        if (sizeKind === "string") return minimum <= 1 ? "is required" : `must be at least ${minimum} characters`;
        if (sizeKind === "array" || sizeKind === "set") return `needs at least ${minimum} item${minimum === 1 ? "" : "s"}`;
        return `must be at least ${minimum}`;
      }
      case "too_big": {
        const maximum = Number(issue.maximum);
        if (sizeKind === "string") return `must be ${maximum} characters or fewer`;
        if (sizeKind === "array" || sizeKind === "set") return `can have at most ${maximum} items`;
        return `must be ${maximum} or less`;
      }
      case "invalid_format":
        if (issue.format === "url") return "must be a valid web address";
        if (issue.format === "email") return "must be a valid email address";
        return "is not in the expected format";
      case "invalid_value":
        // A checkbox submits "on" when ticked and nothing when not.
        if (issue.values.length === 1 && issue.values[0] === "on") return "must be ticked to continue";
        return "must be one of the available options";
      default:
        return undefined;
    }
  },
});

function fieldLabel(path: PropertyKey[]) {
  const key = [...path].reverse().find((part) => typeof part === "string");
  if (!key) return null;
  const words = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * A user-facing message for the first validation issue. Schema-defined messages are returned
 * as written. Generated messages are prefixed with the field name. Failures on identifier
 * fields (hidden inputs such as `projectId`) and top-level values return `fallback`, because
 * the user cannot correct them.
 */
export function issueMessage(error: z.ZodError, fallback: string) {
  const issue = error.issues[0];
  if (!issue?.message) return fallback;
  const first = issue.message.charAt(0);
  // Only the generated messages above start with a lower-case letter.
  if (first === first.toUpperCase()) return issue.message;
  const label = fieldLabel(issue.path);
  if (!label || /\bid$/i.test(label) || /Id$/.test(String(issue.path.at(-1) ?? ""))) return fallback;
  return `${label} ${issue.message}.`;
}

/** The path (and query) of the page that submitted the form, without any earlier action error. */
export function returnPath(referer: string | null, fallback = "/workspace") {
  if (!referer) return fallback;
  let url: URL;
  try { url = new URL(referer); } catch { return fallback; }
  url.searchParams.delete(ACTION_ERROR_PARAM);
  url.searchParams.delete(ACTION_ERROR_ID_PARAM);
  // Only the path is used, so the redirect always stays on this site. Collapsing leading
  // slashes stops a path such as "//other.example" being read as a protocol-relative URL.
  const path = `/${url.pathname.replace(/^\/+/, "")}`;
  return `${path}${url.search}`;
}

/** Ends a server action and shows `message` on the page the form was submitted from. */
export async function actionError(message: string): Promise<never> {
  const target = returnPath((await headers()).get("referer"));
  const separator = target.includes("?") ? "&" : "?";
  redirect(`${target}${separator}${ACTION_ERROR_PARAM}=${encodeURIComponent(message.slice(0, 300))}&${ACTION_ERROR_ID_PARAM}=${Date.now().toString(36)}`);
}
