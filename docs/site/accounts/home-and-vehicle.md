---
title: Home and vehicle accounts
summary: Track the estimated value of a house or a car over time instead of recording transactions.
order: 36
---

# Home and vehicle accounts

**Home** and **Vehicle** accounts are for things whose value changes but that you don't spend from. Instead of transactions, you record a fresh **estimated value** from time to time, and Balanced charts the history.

## Create one

1. **Accounts > Add account**, set **Type** to **Home** or **Vehicle**.
2. Enter the **Starting balance**: the current estimated value.
3. Leave **On budget** unticked (these are tracking accounts).
4. For a Home, fill in **Street address**, **City**, **State** and **ZIP**. For a Vehicle, fill in **Year**, **Make**, **Model**, and optionally **Trim** and **VIN**.
5. Click **Save**.

## Record a new value

Open the account's register. The page looks different from a normal register:

- The balance reads **Estimated value**, the amount column is called **Value**, and only the Date, Notes, Value and edit columns are shown.
- A card explains: add an entry with the new value itself (not a change), plus an optional note. It links to **Zillow** (for a Home, built from the address you entered) or **KBB** (for a Vehicle). For a Vehicle the card also reminds you to enter your VIN, or year/make/model, on the KBB site yourself since KBB can't be linked to a specific car.

To add a value:

1. In the top row enter the **Date**, the new estimated value in the amount box (the placeholder shows an example like `17,882.00`) and optional **Notes**.
2. Click **Add**.

Every row in the register shows the value as of that entry, exactly as you typed it (a value of 100 followed by 98 reads 100, then 98). The **Estimated value** at the top, the account's net worth contribution and the **Value History** chart (in place of the Forecast chart) all use the latest entry, not a sum of the entries.

Behind the scenes Balanced stores each entry as the difference from the entry before it, so the totals elsewhere in the app keep working. You don't see or manage those differences: when you add an entry between two dates, change a value, or delete an entry, the entries after it keep the values they had.

To fix a value, click it (or the edit button) and type the corrected value. To remove an entry, delete it.

## Limits

These registers don't offer the full transaction form, transfers, reconcile, rules or imports, and future-dated entries are posted straight away instead of becoming scheduled items.
