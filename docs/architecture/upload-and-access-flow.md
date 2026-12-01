# Upload and access flow

## Today

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as Server Action (Vercel, ≤4.5 MB body)
  participant S as storage.ts
  participant DB as Neon
  B->>A: multipart form with the file (≤4 MB)
  A->>A: requireUser and domain permission
  A->>S: storeUpload(file, folder)
  S->>S: type, extension, magic bytes, size, SHA-256
  S->>DB: INSERT StoredObject(key, bytes)
  A->>DB: INSERT FileAsset(...) and the related record
  Note over B,DB: Download
  B->>A: GET /api/files/{id}
  A->>DB: FileAsset and relationship facts
  A->>A: canAccessFile()
  A->>DB: SELECT bytes
  A-->>B: file bytes (no-store)
```

## Target

```mermaid
sequenceDiagram
  participant B as Browser
  participant K as Kintovo server
  participant O as Object storage
  participant DB as Neon
  participant J as Job runner
  B->>K: request upload (name, type, size, purpose, entity)
  K->>K: session, permission for entity and purpose, allow-list, size, quota
  K->>DB: FileAsset status=PENDING_UPLOAD
  K-->>B: presigned PUT URL (5 min, content type bound)
  B->>O: PUT file bytes directly
  B->>K: complete(fileId)
  K->>O: HEAD (size), read first bytes (signature)
  K->>DB: status=QUARANTINED, outbox file.uploaded
  J->>O: read the object for the malware scan
  J->>DB: status=AVAILABLE or REJECTED
  Note over B,DB: Download
  B->>K: GET /api/files/{id}
  K->>K: canAccessFile(), status must be AVAILABLE
  alt identity evidence
    K->>O: GET
    K-->>B: proxied bytes (no-store)
  else other purposes
    K-->>B: 302 to a presigned GET (60 s, attachment)
  end
```

Rules:

- The browser never receives storage credentials. Upload URLs are bound to one key, one content type and a short expiry.
- File contents are checked after upload (signature and scan), not only the extension or the browser's MIME type.
- Object keys are random, and the original name is kept only in `FileAsset.originalName`.
- Signed URLs are never stored; they are generated on each request.
- Uploads left `PENDING_UPLOAD` for more than 24 hours, and `REJECTED` objects, are removed by the cleanup job. `REJECTED` objects are kept for 7 days first, for investigation.
- Files above 100 MB use multipart upload (both Neon Object Storage and R2 support it). Today's 4 MB limit is raised per purpose: for example, 25 MB for documents and 500 MB for campaign video. The limits live in configuration, not code.
