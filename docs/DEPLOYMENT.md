# P2G-NOC deployment

## Recommended migration path

Keep the existing production Vercel project unchanged until a preview deployment has passed its checks.

1. Create a new branch in the existing production GitHub repository, for example `refactor/p2g-noc-structure`.
2. Copy the contents of this `P2G-NOC` folder into the repository root. Do not copy `.env.local`, `node_modules`, `.next`, or generated files.
3. In Vercel, create a Preview deployment from that branch first.
4. Set the Vercel project **Root Directory** to the repository root (`P2G-NOC` if this folder is nested in the repository).
5. Use these build settings:
   - Framework: Next.js
   - Install command: `npm install`
   - Build command: `npm run build`
   - Output directory: leave blank/default
6. Copy the existing production environment variables into the Preview environment. Add the same variables used by `frontend/.env.local`; never commit that file.
7. Verify the preview homepage, reports, alarms, plant pages, API routes, and daily-report endpoint.
8. Promote the preview to production only after the checks pass.

## Important deployment details

- The Next.js application is in the `frontend` workspace, but the root build command delegates to it.
- Supabase Edge Functions are not deployed by Vercel. Deploy `supabase/functions/sync-solis/index.ts` separately with the Supabase CLI.
- The Vercel cron definitions are in `frontend/vercel.json` and call the Next.js cron API routes.
- Keep the Supabase cron and any local collector disabled if Vercel/Edge is the single production collector.
- Keep `SUPABASE_SERVICE_ROLE_KEY`, `SOLIS_*` credentials, SMTP credentials, and cron secrets in Vercel/Supabase secrets only.

## Local verification

From the project root:

```powershell
npm install
npm run build
npm run dev
```

The local site runs at `http://localhost:3000`.

## Supabase Edge Function

From the project root, after linking the correct Supabase project:

```powershell
supabase functions deploy sync-solis --project-ref YOUR_PROJECT_REF
```

Set the function secrets in the Supabase dashboard or CLI. Do not put service-role credentials in browser-exposed variables.
