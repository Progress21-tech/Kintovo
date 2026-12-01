# Object storage setup (Neon Object Storage)

Kintovo can store uploaded files in Neon Object Storage instead of inside the database (ADR-001). The code is in place and **switched off** until the settings below exist. Once it's on:

- files upload straight from the browser, so the 4 MB limit is gone (100 MB for documents and images, 500 MB for video by default);
- files stop filling up the database;
- previews can use their own Neon branch with its own files.

Your Neon project is in `aws-us-east-2`, where Object Storage is available.

## 1. Create the bucket and credentials (Neon Console, about 10 minutes)

1. **Open the project.** Go to Neon Console → your Kintovo project → the `main` (production) branch → **Object storage** tab.
2. **Create the bucket.** Click **New bucket**:
   - **Name:** `kintovo-files`
   - **Access level:** **private**. This can't be changed later, and Kintovo never needs a public bucket.

   Buckets created in the Console come with a browser-upload (CORS) rule, which direct uploads need.
3. **Copy the endpoint.** Open **Connect** → **Storage** tab and copy the **S3 endpoint**. It looks like `https://br-xxxx.storage.c-N.us-east-2.aws.neon.tech`.
4. **Create a credential.** Still under Connect → Storage (or Settings → Credentials), create one with the scopes **storage:read** and **storage:write**. Copy:
   - the **Access key ID** (`token_id`)
   - the **Secret access key** (`s3_secret_access_key`). It's shown once.

The credential is tied to the `main` branch and its child branches. Preview branches created from `main` can read and write their own copy of the files without touching production's.

## 2. Add the settings in Vercel (Production)

| Name | Value | Type |
|---|---|---|
| `PRIVATE_STORAGE_DRIVER` | `s3` | Config |
| `OBJECT_STORAGE_ENDPOINT` | the S3 endpoint from step 3 | Config |
| `OBJECT_STORAGE_BUCKET` | `kintovo-files` | Config |
| `OBJECT_STORAGE_REGION` | `us-east-2` | Config |
| `OBJECT_STORAGE_ACCESS_KEY` | the Access key ID | Secret |
| `OBJECT_STORAGE_SECRET_KEY` | the Secret access key | Secret |
| `NEXT_PUBLIC_UPLOAD_MAX_MB` | `100` (the size shown on upload fields) | Config |

Then **redeploy**. The redeploy matters: the endpoint is added to the site's security policy at build time, so browsers are allowed to upload to it.

## 3. Check it

Open **System health**. **Object storage** should say *Connected to bucket "kintovo-files"*. Then upload a small file, for example a portfolio sample, and open it.

If it says *did not answer correctly (HTTP 403)*, the access key or secret is wrong. If it says *a setting is missing*, one of the variables above wasn't saved.

## 4. Copy the existing files (when you're ready)

Files uploaded before the switch keep working from the database. To move them:

1. **Add the settings to GitHub.** In GitHub → repository → Settings → Secrets and variables → Actions, add `OBJECT_STORAGE_ENDPOINT`, `OBJECT_STORAGE_BUCKET`, `OBJECT_STORAGE_ACCESS_KEY`, `OBJECT_STORAGE_SECRET_KEY` and `OBJECT_STORAGE_REGION`. These have the same values as in Vercel; `NEON_DIRECT_URL` already exists.
2. **Do a dry run.** Actions → **Copy files to object storage** → Run workflow, with **dry run** ticked. It reports how many files would be copied and flags any whose fingerprint doesn't match.
3. **Copy for real.** Run it again with dry run **unticked**. Each file is fingerprint-checked, uploaded, size-checked in the bucket, then switched over. The originals stay in the database.
4. **Leave it for a while.** Wait at least 30 days with no problems. Deleting the database copies is a separate, later step that I'll do only when you ask.

## To switch it off again

Set `PRIVATE_STORAGE_DRIVER` back to `database`, or delete it, and redeploy. New uploads go back to the database. Files already in the bucket stay readable as long as the `OBJECT_STORAGE_*` settings remain.
