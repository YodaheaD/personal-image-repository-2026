# personal-image-repository-2026

Next.js (App Router) UI and API for the personal image repository. Gallery and journal routes under `/api/functions/*` run in this app and read Azure Table/Blob directly.

## Quick start

```bash
cp .env.example .env.local
# set Storage + Auth env vars (see below)
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Stack

Next.js App Router · TypeScript · Tailwind · shadcn-style Radix UI · Axios · Auth.js (next-auth v5) · Microsoft Entra ID · Azure Tables/Blobs

## Auth (Microsoft Entra ID)

Single-tenant Entra sign-in via Auth.js. Who can sign in is gated by the Enterprise app **Assignment required** setting — there is **no** email allowlist in app code.

### Local env (`.env.local`)

| Variable | Purpose |
|----------|---------|
| `AZURE_STORAGE_CONNECTION_STRING` | Storage account connection string (server-only) |
| `AZURE_STORAGE_ACCOUNT` | Optional account name; inferred from the connection string |
| `SAS_TOKEN` | Shared read SAS for `compressedimages` / `thumbnailimages` |
| `CACHE_TTL_MS` | Optional in-process cache TTL (default 10 minutes) |
| `AUTH_SECRET` | Auth.js session encryption (`openssl rand -base64 32`) |
| `AUTH_MICROSOFT_ENTRA_ID_APP_CLIENT_ID` | Entra Application (client) ID |
| `AUTH_MICROSOFT_ENTRA_ID_DIRECTORY_TENANT_ID` | Entra Directory (tenant) ID |
| `AUTH_MICROSOFT_ENTRA_ID_CLIENT_SECRET_VALUE` | Client secret **value** |
| `AUTH_MICROSOFT_ENTRA_ID_CLIENT_SECRET_ID` | Optional; unused by the app |

These Auth names are mapped explicitly in `src/auth.ts` (not Auth.js default auto-discovery names).

### Redirect URIs (Entra app registration → Authentication)

- `http://localhost:3000/api/auth/callback/microsoft-entra-id`
- `https://<image-repo-app host>/api/auth/callback/microsoft-entra-id`

### Routes

- `/` — landing / sign-in (unauthenticated); signed-in users redirect to `/images`
- `/api/auth/*` — Auth.js handlers (public)
- `/albums` — nested albums (session required)
- `/api/functions/*` — gallery, journal, and album API (session required)
- All other routes require a session

The browser still calls `/api/functions/...`. Those handlers query Azure Storage in-process and keep a RAM snapshot of `mainData`, filters, tags, the journal list, and album tables (`albums`, `albumImages`).

## Azure App Service

Production deploy uses **Next.js standalone** zip (not Oryx/`npm start` on the site):

- `output: 'standalone'` in `next.config.ts`
- Startup: `node azure-start.js`
- Workflow builds, packages `.next/standalone`, deploys `release.zip` to `image-repo-app`

Set App Service `AZURE_STORAGE_CONNECTION_STRING`, `SAS_TOKEN`, and the Auth env vars above. Always On keeps the RAM cache warm between visits.
