# Canonical folder ownership

Each implementation has one location. Move files when ownership changes; do not keep copies.

```text
P2G-NOC/
  frontend/
    app/             Pages and thin Next.js API adapters
    components/      UI and charts
    lib/             Client utilities and shared PDF rendering
    public/          Canonical static assets
    vercel.json      Only deployment cron configuration
  backend/
    api/             API handler implementations grouped by domain
    contracts/       Shared data types
    lib/             Database and server integration modules
  supabase/
    functions/       Deno Edge Functions
  scripts/
    collectors/      Manual collectors and backfill entry points
    *.js             Audit, verification, and maintenance scripts
  docs/              Structure, development, and database audit documents
  package.json       Workspace commands
  package-lock.json  Single dependency lockfile
```

Next.js adapters exist only to bind URLs and static framework settings to backend handlers. They contain no duplicate business logic. PDF rendering is shared between browser downloads and email attachments from one module.

The original project remains at C:\Users\izhar\Desktop\soliscloud-one-time-test. Credentials were not copied. Collector and maintenance scripts were syntax-checked but have not been executed against a database in this workspace.
