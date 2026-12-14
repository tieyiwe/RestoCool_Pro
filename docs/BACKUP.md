# Scheduled backups and safe restores

Republishing RestoCool on Replit **never deletes** businesses, accounts, orders, photos or settings:

- **Data lives outside the app.** Businesses, members, orders… are in the production PostgreSQL
  database; photos are in Replit Object Storage. Republishing replaces the code only.
- **A backup runs at start-up when one is due.** Autoscale starts the app on demand; after the app
  is open (never in the way of the first visitor), `npm run db:backup -- --if-due` makes a
  `pg_dump` when the latest one is more than 12 hours old or was taken before the current
  migrations, stores it under `backups/` in Object Storage and keeps the 14 most recent. The
  secured `/api/cron/backup` route does the same for an optional external scheduler.
- **Startup still opens the port immediately and applies migrations.** `scripts/serve.mjs` starts
  the health-check port, runs additive migrations, then hands requests to `next start`. If a
  migration fails, startup exits with an error.
- **Migrations only add.** A unit test (`tests/unit/migrations-safe.test.ts`) fails if a
  migration drops, empties, renames or retypes a table or column without an explicit
  `-- data-safe: <reason>` line. Never edit an applied migration; add a new one.
- **The seed never wipes.** `npm run db:seed` only creates the demo businesses when they are
  missing (`--reset` recreates them, for tests). Their addresses are reserved, so no real
  business can ever use them.
- **The Shangri-La import never deletes** (`--replace` is manual only).

## When publishing on Replit

If Replit's publish screen proposes database changes, **only accept additions**. Never accept a
change that drops a table or a column: it would delete that data in production.

## Scheduled jobs

None are needed. Backups run at start-up when due (above); clean-ups run inside the app while it
is awake, and every page also cleans up its own business when it loads. The `/api/cron/backup` and
`/api/cron/sweeps` routes (header `Authorization: Bearer <CRON_SECRET>`, Replit secret
`CRON_SECRET`) exist for an external scheduler, but calling them often keeps the database awake.

## Back up / restore by hand

```bash
npm run db:backup
```

```bash
npm run db:restore -- --list
```

```bash
npm run db:restore -- backups/restocool-2026-11-12T08-00-00-m36.dump --yes
```

The restore replaces the current data of `DATABASE_URL` with the backup's. Try it on a copy first
if you can (point `DATABASE_URL` at another database).
