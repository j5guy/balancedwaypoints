---
title: Business reports
summary: Profit and loss, income and expenses by project, a tax-line summary and a CSV for your accountant.
order: 127
---

# Business reports

Open **Business > Reports**. Choose the **Entity** (or **All entities**), a **From** and **To** date, and for the profit and loss how to group it: **Profit & loss by** **Month**, **Quarter** or **Year**. Click **Run**. **Download CSV for your accountant** downloads the transactions for the same selection.

"Covers only the accounts assigned to the chosen entity (Business setup). Transfers between your accounts are left out. Amounts follow the date each transaction is dated (cash basis)."

## Profit & loss

Income, expenses and net per period, with a row per category and a total. Income is anything in an **income group** category; expense is any other category. Uncategorized entries count as income if positive and expense if negative.

## By project

Income, expenses and net per **Project**, plus a row for entries with no project. A split transaction contributes each line to its own project.

## Tax summary

Shown under **Tax lines**: totals per **Tax line** with the categories under each. The tax line comes from the category's **Business tax line**, or **Rental tax line** for a rental entity (set in [Setup](setup.md#tax-lines)). Entries whose category has no tax line fall under **No tax line**.

## CSV for your accountant

One row per transaction (one per split line) with **Date**, **Account**, **Payee**, **Type**, **Category**, **Tax line**, **Project**, **Amount**, **Cleared** and **Notes**. Cells starting with `=`, `+`, `-` or `@` are prefixed so spreadsheet programs don't run them as formulas.

Reports are for your information; check anything tax-related with your accountant.
