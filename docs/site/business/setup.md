---
title: Entities, accounts and tax lines
summary: Create companies and rental properties, assign accounts to them and map categories to tax lines.
order: 121
---

# Entities, accounts and tax lines

Open **Business > Setup**. There are three sections.

## Entities

An **entity** is a separate set of books: a company or a rental property. Reports run for one entity at a time.

1. Under **Entities** enter a **Name** and choose the **Kind**: **Business** or **Rental property** (pick rental so the entity uses the rental tax lines below).
2. Click **Add entity**.

Each row has **Rename**, **Archive** / **Unarchive** and **Delete**. Deleting an entity makes its accounts personal again; no transactions are removed. An entity that has [invoices](invoices.md) (even a draft or void one) can't be deleted: "This business has invoices. Archive it instead of deleting." Archive it to retire it; the invoices keep the business they were issued under. Names must be unique.

## Accounts

"Assign each account to the entity whose books it belongs to, or leave it as personal. This is a label only — it doesn't change balances or your envelope budget. An account belongs to one entity."

For each account choose an entity in the drop-down (the default is **Personal**). The change saves immediately. Reports include only accounts assigned to the entity you run them for.

## Tax lines

"Optional. Categories are shared by every entity, so each has one tax line for businesses and one for rentals." For each category you can type a **Business tax line** and a **Rental tax line** (up to 80 characters). Suggestions appear as you type, such as `Sch C line 8 - Advertising` or `Sch E line 9 - Insurance`; they're only a convenience, so check the right lines with your accountant. The [tax summary report](reports.md#tax-summary) totals by these lines, using the rental column for rental entities and the business column otherwise. Each box saves when you leave it.
