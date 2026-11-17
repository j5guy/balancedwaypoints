---
title: Projects
summary: Attribute income and spending to products, clients, services or rental units.
order: 122
---

# Projects

A **project** is anything you want to attribute income or spending to: a product, a client, a service, or a rental unit. They let one bill be broken out per service in the reports.

## Create and manage

1. Open **Business > Projects** and click **Add project**.
2. Enter a **Name** and click **Save** (or **Cancel**).

Each row shows the **Name** and **Status** (Active or Archived) with the buttons **Rename**, **Archive** / **Unarchive** (hides it from pickers but keeps it on existing transactions) and **Delete**. Deleting asks `Delete "X"? Transactions that used it stay, but lose this project.` and also clears the project from schedules, rule actions and invoice lines that used it. Names must be unique.

## Use a project

- On a transaction, pick it in the **Project** drop-down of the full form. On a split, each line has its own **Project**, so a $200 hosting bill can be divided across several products.
- On a schedule (unsplit or per split line).
- With a rule action **Set project to**; see [Conditions and actions](../rules/conditions-and-actions.md).

Imports and bank sync apply the project a rule suggests. See [Business reports](reports.md) for totals by project.
