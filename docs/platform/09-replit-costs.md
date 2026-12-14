# 9. Keeping the Replit bill low

How Replit bills RestoCool, and what the code does about it. Prices are from Replit's billing
docs (« Publishing and Database Billing », « App Storage Billing », « Publishing costs »).

## What costs money

| Resource | How Replit bills it | Price |
|---|---|---|
| **Production database** | Hours it is *awake*. It wakes on any query and sleeps after **5 minutes without a query**. | $0.16 per hour awake. Storage: $0.35 per GiB-month. |
| **Reserved VM** | A flat price per hour, whatever the traffic. | 0.5 vCPU / 2 GB: about $15 a month |
| **Outbound data** | Bytes sent to visitors (pages, photos). | 100 GiB a month included with Core, then $0.05/GiB |
| **App Storage** (photos, backups) | Stored GiB, data moved, operations. | $0.015/GiB-month, $0.05/GiB moved, $0.0004 per 1 000 writes, $0.005 per 1 000 reads |

**The database is the bill that can grow.** A database awake around the clock costs about
720 h × $0.16 ≈ **$115 a month**. A database awake only while businesses are actually working costs a
fraction of that. Anything that sends a query more often than every 5 minutes keeps it awake.

## What RestoCool does (since this change)

1. **Live updates use visible-tab polling.** Screens request conditional JSON snapshots every five
   seconds while visible and pause while hidden. Unchanged responses return 304; no SSE or
   Postgres LISTEN connection stays open.
2. **Health checks never touch the database.** `/api/health` answers from memory; `/api/health?db=1`
   checks the database. **Point any uptime monitor at `/api/health`**, never at `?db=1`.
3. **Background jobs have scheduled runs.** GitHub Actions calls the secured sweeps route hourly.
   The in-process interval remains best-effort while an instance is awake, and pages keep their
   existing load-time sweeps.
4. **Statistics are written in batches.** Live traffic is counted in memory and written while the
   database is awake anyway (at the latest after 6 hours, or when the console opens its traffic page).
5. **Hidden screens go quiet.** Polling stops when the tab is hidden and refreshes immediately when
   it becomes visible.
6. **Public pages for crawlers are cached** (`src/lib/memo.ts`, production only): directory and home
   lists 5 minutes, sitemap / `llms.txt` / `restaurants.json` 1 hour; emptied as soon as a business
   changes its page.
7. **Backups run on a schedule, not on startup.** The daily backup workflow keeps the latest 14
   backups (`docs/BACKUP.md`).
8. **Photos**: served from memory after the first read, cached by browsers for a year; missing
   photos are not looked up again for 10 minutes.
9. **Old console page views** (« pages opened ») are deleted after 180 days; every real change stays.

## Settings to check in Replit (by hand)

- **Deployment target**: Autoscale. Conditional polling replaces the always-open streams, and the
  GitHub Actions workflows run backups and sweeps independently of instance uptime.
- **Uptime monitors** (UptimeRobot, Better Stack…): use `https://restocool.com/api/health`.
- **Usage page** (Settings → Usage): watch « Database compute time ». A few hours a day while
  businesses are open is normal; 24 hours a day means something is still waking it.
- **Spending limit** (Settings → Usage → budgets): set one so a surprise never becomes a big bill.
- **The development database is free**: tests and the workspace's Run button cost nothing there.
