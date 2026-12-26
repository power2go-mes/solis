<!-- BEGIN:nextjs-agent-rules -->

## Workspace ownership rule

Keep one authoritative implementation of each module. Frontend UI belongs in frontend; server handlers and database logic belong in backend; all executable maintenance, audit, backfill, and collector scripts belong in scripts; Deno functions belong in supabase; documentation belongs in docs. Never copy scripts into backend or frontend. Next.js route adapters may only export backend handlers and required route configuration. Work only in this new workspace unless explicitly instructed otherwise.

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
