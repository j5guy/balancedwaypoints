---
title: Demo mode
summary: Run a public demo server where visitors get a throwaway account with sample data. Never use on a real install.
order: 147
---

# Demo mode

:::danger This deletes everything
With `DEMO_MODE: "true"` Balanced **drops the entire database every night at 03:00 and once on every start-up**. There is no safe way to run it on data you want to keep.
:::

Demo mode exists for public demo servers such as the live demo.

## What it does

- Adds **Try the demo** to the signed-out menu and a `/demo` page. **Start the demo** creates a throwaway account with a random login and a private set of sample data: three accounts (Checking, Savings, Credit Card), income and spending categories with budgets, about ten payees, a few months of transactions, rules and schedules of every kind.
- Shows the login (email and password) once in a banner so the visitor can return that day.
- Limits sign-ups to 3 demo accounts per 15 minutes per address.
- At 03:00 the database is dropped; the license record is kept and the `ADMIN_EMAIL` / `ADMIN_PASSWORD` account is created again.
- Regular sign-up remains available.
