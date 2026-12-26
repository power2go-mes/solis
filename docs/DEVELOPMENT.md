# Developing the copied workspace

Run `npm install` and `npm run dev` from the P2G-NOC root. The root uses npm workspaces to make dependencies available to both frontend routes and backend modules.

## Ownership

- frontend: Next.js pages, components, public assets, and API routing adapters.
- backend/api: all 34 API handler implementations, grouped by domain.
- backend/contracts: the single definition of shared data types.
- backend/lib: database queries, Solis synchronization, inverter fetching, and battery report query helpers.
- scripts/collectors: manually invoked collection tools. These are not started by dev/build commands.
- supabase/functions: independently deployed Deno functions.
- scripts: maintenance and audit tools copied from the original project. Review their paths before running.
- docs: migration and operation notes.

Frontend API route files only re-export handlers and declare Next.js route settings. All request handling lives in backend/api. Backend helpers are imported directly through @backend; there are no copied helper implementations in frontend/lib. The backend is bundled with Next.js and does not need a second web server.

Environment values belong in frontend/.env.local for local Next.js use. This copy has no production credentials. Never run collector or maintenance scripts against production as part of a build.

Vercel should use frontend as its project root and include files outside that root so backend is bundled. frontend/vercel.json is the only cron configuration. The root package-lock.json is the only dependency lockfile. No deployment has been changed.

The report schedule copied from the existing project is 01:00 UTC (06:00 PKT); the digest schedule is 03:00 UTC (08:00 PKT). Earlier chat descriptions of the report time were inaccurate.
