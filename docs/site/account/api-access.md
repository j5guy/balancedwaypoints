---
title: API access
summary: Create a read-only key so Grafana and other tools can read your report data.
order: 114
---

# API access

A personal **API key** gives a script or a tool such as Grafana's Infinity data source read-only access to your **report data** without a browser session.

## Generate or revoke a key

1. Click **My Account > API access**.
2. Click **Generate new key** and confirm. The new key is shown **once**; copy it immediately.
3. To stop a key working, click **Revoke**. Generating a new key also immediately invalidates the old one.

The page shows the key's first characters, when it was generated and when it was last used. Only a hash is stored, so a lost key can't be recovered: generate a new one.

## Use the key

Send it as a header: `Authorization: Bearer <key>`. Keys start with `bwp_`. They work **only** on the report endpoints below, not on the rest of Balanced, so a leaked key can't read your transactions or change anything.

| Endpoint | Parameters | Returns |
|---|---|---|
| `GET /api/reports/spending-by-category` | `from`, `to` (dates), `month` (YYYY-MM, a real month from 2000-01 to 2100-12) | Spending per category; with `month` includes the assigned amount |
| `GET /api/reports/income-vs-expense` | `from`, `to` | Income, expense per month |
| `GET /api/reports/net-worth` | `months` (whole number, 1 to 120, default 12) | Net worth at each month's end |
| `GET /api/reports/summary` | `from`, `to`, `account` | Total income, expense and net |
| `GET /api/reports/forecast` | `account` (required), `pastAmount`, `pastUnit`, `futureAmount`, `futureUnit` (amounts are whole numbers from 1 to 1000; units are `days`, `weeks`, `months` or `years`) | Daily balance and projected balance |

All amounts are in cents (negative is money out). Example:

```bash
curl -H "Authorization: Bearer bwp_xxxxxxxx" \
  "https://budget.example.com/api/reports/summary?from=2026-03-01&to=2026-03-31"
```

`summary` and `forecast` accept the id of an account that was shared with you, too. The API is rate limited (600 requests per 5 minutes per address).
