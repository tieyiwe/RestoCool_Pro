# Scheduled backups and safe restores

Republishing RestoCool on Replit **never deletes** businesses, accounts, orders, photos or settings:

- **Data lives outside the app.** Businesses, members, orders… are in the production PostgreSQL
  database; photos are in Replit Object Storage. Republishing replaces the code only.
- **Backups run on a schedule, not at startup.** The secured `/api/cron/backup` route runs the
  existing `pg_dump` backup logic, stores files under `backups/`, and keeps the 14 most recent.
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

The GitHub Actions workflows run the database backup daily at 06:41 UTC and maintenance sweeps
hourly at minute 17. Before they can run, the owner must add GitHub repository secrets
`CRON_BASE_URL` (set it to `https://restocool.com`) and `CRON_SECRET`, then add a Replit secret named
`CRON_SECRET` with the same value as the GitHub secret. Never put the bearer secret in source code.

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
