---
title: Autopay
summary: Mark a bill as paid automatically by the biller, optionally drafted from a different account.
order: 76
---

# Autopay

**Autopay** is a label for bills the biller collects by itself. It is separate from **Auto-enter**, which is about whether *Balanced* posts the transaction.

## Mark a schedule as autopay

Tick **This is autopay (paid automatically by the biller) — shows a badge on posted transactions**. Posted transactions carry a **⟳ Autopay** badge in the register, and upcoming rows show **⟳**. You can change the badge's color under [My Account > Appearance](../account/appearance.md).

## Drafted from a different account

If the money actually comes out of a different account, pick it under **Drafted from account (optional)**; the default is **— same account —**. Example: a credit card bill (the schedule's **Account**) that is autopaid from your checking account (**Drafted from account**).

When such a schedule posts, Balanced creates **two linked entries**: the bill in the schedule's account (with the payee and category) and the draft leaving the other account. They are linked like a transfer, so deleting one deletes the other. The account you choose can't be the same as the schedule's account, must be yours, and isn't available on transfer schedules.

If you change the **Amount** of either entry (the real bill was different), both entries follow, and if the bill is split between categories its split lines are rescaled in the same proportions to the new total (to the cent), so your budget stays in step with the balances. Date and notes also change on both.

:::tip Check both registers after the first posting
Open both accounts' registers after the first occurrence posts to confirm the balances are what you expect, and adjust the setup if not.
:::
