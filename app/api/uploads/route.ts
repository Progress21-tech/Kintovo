import { randomUUID } from "node:crypto";
import path from "node:path";
import { z } from "zod";
import { getSessionUser } from "@/server/access";
import { db } from "@/server/db";
import { objectStorageForUploads } from "@/server/object-storage";
import { consumeRateLimit, rateLimitKey } from "@/server/rate-limit";
import { allowedUploadTypes, directUploadMaxBytes } from "@/server/storage";

export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Starts a direct browser upload (storage-architecture.md §6). Returns a 5-minute presigned PUT
 * for one randomly named object. The file is only attached to a record later, by the form's
 * Server Action, which verifies the uploaded object's owner, size and file signature.
 * Returns 404 when object storage is not configured, and the browser then sends the file with
 * the form as before.
 */
export async function POST(request: Request) {
  const store = objectStorageForUploads();
  if (!store) return json({ enabled: false }, 404);
  const user = await getSessionUser();
  if (!user) return json({ error: "Sign in required" }, 401);
  if (user.unavailable) return json({ error: "Forbidden" }, 403);
  if (!await consumeRateLimit(rateLimitKey("direct-upload", user.id), 60, 60 * 60)) return json({ error: "Too many uploads. Try again later." }, 429);

  const parsed = z.object({
    name: z.string().trim().min(1).max(200),
    type: z.string().trim().min(1).max(120),
    size: z.number().int().positive(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "The file details are incomplete." }, 400);
  const { name, type, size, sha256 } = parsed.data;
  const rule = allowedUploadTypes[type];
  if (!rule) return json({ error: "This file type is not accepted. Use PDF, image, MP4/MOV video, text, CSV, or Office documents." }, 400);
  if (!rule.extensions.includes(path.extname(name).toLowerCase())) return json({ error: "The file extension does not match its type." }, 400);
  const limit = directUploadMaxBytes(type);
  if (size > limit) return json({ error: `Files of this type must be ${Math.round(limit / (1024 * 1024))} MB or smaller.` }, 400);

  const storageKey = `direct/${new Date().toISOString().slice(0, 7)}/${randomUUID()}`;
  const session = await db.uploadSession.create({ data: { ownerId: user.id, storageKey, bucket: store.bucket, originalName: name, contentType: type, sizeBytes: size, sha256, expiresAt: new Date(Date.now() + 5 * 60 * 1000) } });
  const url = await store.presignUpload(storageKey, type, 300);
  return json({ id: session.id, url, contentType: type });
}
