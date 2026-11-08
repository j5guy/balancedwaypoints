---
title: Payees
summary: Add, edit and delete payees, and what the optional details are for.
order: 51
---

# Payees

A payee is who a transaction was with. You rarely need to create them by hand: typing a new payee name in the register, a schedule, an import or bank sync creates it for you. The **Payees** page (in the menu) is for tidying them and keeping optional contact details.

## Add a payee

1. Click **Payees**, then **Add payee**. The **New payee** form opens.
2. Enter the **Name** (required).
3. Optionally fill in **Default category**, **Phone**, **Address** and **Account number**. (**Account number** is your own account number with that payee, for example a utility account.)
4. Click **Save**.

## Edit a payee

Click **Edit** on its row. The form is titled with the payee's name. Change anything and click **Save**, or **Cancel**. Renaming a payee changes its name on every transaction that uses it. The name can't be left blank ("name is required"), and a **Default category** must be one of your own ("Unknown category").

## Delete a payee

Click **Delete** on the row and confirm. A payee that any transaction or [schedule](../schedules/index.md) uses (including a payee set on a single occurrence of a schedule) can't be deleted: "Payee is used by existing transactions or schedules and cannot be deleted". To retire one, edit those transactions and schedules (or use a [rule](../rules/index.md) with **Rename payee to**) first.

## What's stored, and how

The page lists **Name**, **Default category**, **Phone**, **Address** and **Account #**. Payee names and all of the contact details are encrypted before they're stored, which is why the list is sorted by the server after decrypting it. Names must be unique ("A payee with that name already exists").

:::note About "Default category"
You can pick a **Default category** for a payee and it is used in the register: typing that payee into an empty Category box fills the category in. For imports and bank sync, create a [rule](../rules/create-a-rule.md) such as "payee contains Fresh Market → set category Groceries".
:::

## Managing someone else's payees

If another person gave you read-write access to one of their accounts, a **Managing** drop-down appears on this page so you can maintain their payees. See [Share an account](../accounts/share-an-account.md#managing-someone-elses-categories-and-payees).
