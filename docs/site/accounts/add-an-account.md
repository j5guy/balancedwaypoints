---
title: Add an account
summary: Create an account and fill in every field on the New account form.
order: 32
---

# Add an account

1. Click **Accounts** in the menu, then **Add account**. The **New account** form opens.
2. Fill in the fields:

| Field | What to enter |
|---|---|
| **Name** | Required. How the account appears everywhere. |
| **Type** | One of Checking, Savings, Credit card, Cash, Loan, Investment, Home, Vehicle, Other. See [Account types](account-types.md). |
| **Starting balance** | The balance on the day you begin tracking (negative for debt). Defaults to 0. Changing it later shifts the account's current balance by the same amount; it doesn't touch existing transactions. |
| **On budget (counts toward envelope budgeting)** | Ticked by default. |
| **Group** | Optional section on the Accounts page. Pick **— no group —**, an existing group, or click **+ New group** to create one. See [Account groups](account-groups.md). |
| **Linked accounts (optional)** | Tick other accounts to pair with this one, for example a home and its mortgage. See [Linked accounts](linked-accounts.md). |
| **Street address / City / State / ZIP** | Only for the Home type; used to build a Zillow link. |
| **Year / Make / Model / Trim (optional) / VIN (optional)** | Only for the Vehicle type; used for the value-lookup hint. |
| **Warning threshold (optional)** | A balance below which the register's [Forecast chart](../register/forecast-chart.md) warns you. Leave blank for no warning. Not shown for Credit card, Loan and Other accounts, where a negative balance is normal. |
| **Warning color** | Color of the forecast danger zone. |
| **Forecast chart maximum (optional)** | Caps the top of the Forecast chart so one huge balance doesn't flatten everything else. |
| **Show the Forecast chart expanded by default on this account's register** | Ticked by default. |

3. Click **Save**.

The account appears in the list and you can click its name to open the register. Use **Cancel** to close the form without saving.

:::tip Pick the starting balance carefully
Use the balance as of the day before your first transaction. If you later import a bank file that covers earlier dates, you'll see a mismatch. The simplest fix is to edit the account and adjust **Starting balance**.
:::

## Create an account while importing

You can also create an account from the **Import** page without leaving it. See [Import a CSV or OFX file](../import-sync/import-csv-or-ofx.md).
