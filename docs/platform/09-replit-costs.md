# 9. Keeping the Replit bill low

How Replit bills RestoCool, and what the code does about it. Prices are from Replit's billing
docs (« Publishing and Database Billing », « App Storage Billing », « Publishing costs »).

## What costs money

| Resource | How Replit bills it | Price |
|---|---|---|
| **Production database** | Hours it is *awake*. It wakes on any query and sleeps after **5 minutes without a query**. | $0.16 per hour awake. Storage: $0.35 per GiB-month. |
| **Autoscale deployment** | Only while it answers requests: compute units (CPU + RAM time) and requests. Nothing while nobody uses it. | $1 a month, $0.60 per million compute units, $0.40 per million requests |
| **Outbound data** | Bytes sent to visitors (pages, photos). | 100 GiB a month included with Core, then $0.05/GiB |
| **App Storage** (photos, backups) | Stored GiB, data moved, operations. | $0.015/GiB-month, $0.05/GiB moved, $0.0004 per 1 000 writes, $0.005 per 1 000 reads |

**The database is the bill that can grow.** Awake around the clock it costs about
720 h × $0.16 ≈ **$115 a month**. Anything that sends a query more often than every 5 minutes
keeps it awake. Everything below is about letting it sleep whenever nobody is really working.

## How RestoCool keeps it low

1. **Autoscale**: the app runs only while someone uses it. The first visitor after about 15 quiet
   minutes waits a few seconds while it starts; the app then opens directly (never on a « mise à
   jour » page).
2. **Screens check for news only while used.** Service board, kitchen, floor plan, « Mes tables »,
   WhatsApp orders and customers' orders ask the server every 5 seconds while someone used the
   screen in the last 15 minutes, every minute after that, and every 10 minutes once nobody
   touched it for 2 hours: a tablet left on all night lets the database sleep. Hidden screens
   (phone locked, other tab) ask nothing; showing them again checks at once. Unchanged answers
   are empty (ETag). The bell and the « join the team » prompt check every minute at most.
3. **No scheduler waking the database.** Clean-ups (forgotten tables, reservations, payments,
   deletions, unused photos) run inside the app while it is awake *and* the database already is;
   every page also cleans up its own business when it loads. The backup runs when the app starts
   and the last one is more than 12 hours old.
4. **Health checks never touch the database**: `/api/health`. (`/api/health?db=1` checks it, at
   most once a minute.) Point any uptime monitor at `/api/health`.
5. **Statistics are written in batches**, while the database is awake anyway.
6. **Robots get cached pages.** Search engines and AI crawlers get a copy of a business page up to
   1 hour old (people always get the live menu); the directory and home lists are cached 30
   minutes, sitemap and AI files 1 hour.
7. **Fewer repeated statements**: « last seen » once per 5 minutes per person, the forgotten-table
   clean-up at most once a minute per business on the customers' order list, the shared selection
   slows down after 2 minutes, the « join the team » page after 2 minutes.
8. **Storage**: unused photos (replaced, deleted dishes, picked but never saved) are deleted once a
   day after 24 hours; a business removed for good takes its photos with it; new logos are saved
   at 512 px; photos are cached by browsers for a year.
9. **Old technical records trimmed**: traffic (120 / 400 days), console page views (180 days),
   finished shared selections (60 days), ended PIN sessions, answered join requests and resolved
   errors (90 days), processed payment webhooks (1 year). Orders, payments, attendance,
   reservations, reviews and the audit of changes are never trimmed.

## Settings to check in Replit

- **Deployment type**: Autoscale (set in `.replit`).
- **Uptime monitors** (UptimeRobot, Better Stack…): use `https://restocool.com/api/health`, never
  `?db=1`.
- **Usage page** (Settings → Usage): watch « Database compute time ». A few hours a day while
  businesses are open is normal; 24 hours a day means something is still waking it.
- **Spending limit** (Settings → Usage → budgets): set one so a surprise never becomes a big bill.
- **The development database is free**: tests and the workspace's Run button cost nothing there.
