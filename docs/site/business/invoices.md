---
title: Invoices
summary: Create, send, print, duplicate, void and delete invoices.
order: 124
---

# Invoices

Open **Business > Invoices**. The list has filters for **Entity** (**All entities** or one), and **Status**: **All**, **Draft**, **Sent**, **Partly paid**, **Overdue**, **Paid**, **Void**. Columns are **Number**, **Customer**, **Issued**, **Due**, **Status**, **Total** and **Balance**. Click one to open it.

## Create an invoice

1. Click **New invoice**.
2. Choose the **Customer** (use **Manage customers** to add one) and optionally an **Entity**, which "decides which accounts a payment can be matched to."
3. The **Number** is filled in as `INV-0001`, `INV-0002`, and so on (the next number after your highest). You can change it; it must be unique.
4. Set the **Issue date** (today by default) and optionally a **Due date**.
5. Under **Lines** click **Add line** and fill in **Description**, **Qty**, **Price**, and optionally a **Category** and **Project** (which say where the income is recorded in reports). **Amount** is calculated. Use **×** to remove a line. An invoice needs at least one line.
6. Add **Notes (shown on the invoice)** if you want.
7. Click **Save**. The invoice is a **Draft**.

## Send it

- **Mark as sent** moves a draft to **Sent** (it needs a total greater than zero).
- **Send by email** marks it sent **and** emails it to the customer's address through **your own mail server** ([Your mail server](../account/mail-server.md)), from your entity's name (or your display name). The button reads **Email to customer again** once sent. If the customer has no email or your server fails, you'll see a message that it was marked as sent but not emailed.
- **Print / save as PDF** opens a clean print page; use your browser's print dialog and choose **Save as PDF**.

## Status

An invoice's status is worked out for you: **Draft**, **Sent**, **Partly paid** (some payments), **Paid** (payments cover the total), **Overdue** (sent or partly paid and past its due date) or **Void**. An invoice is overdue from the day **after** its due date, by the calendar in your time zone (**My Account > General**, or the site's default): one due today is not overdue until the day is over where you are. Dates must be real days; `2026-02-30` is refused.

## Duplicate, void, delete

- **Duplicate** makes a new draft with today's date, the next number, the same lines and notes, and the same due-date gap. A manual stand-in for recurring invoices.
- **Void** keeps the invoice on record but stops it counting as owed (only for a sent invoice with no payments).
- **Delete** permanently removes a draft or void invoice with no payments. A sent invoice can't be deleted: void it.

## Locking

Once an invoice has payments, its lines, customer and entity are locked ("Remove the payments to change them"). A void invoice can't be edited.

Next: [Record a payment](payments.md).
