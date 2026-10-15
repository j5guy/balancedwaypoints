---
title: How rules work
summary: When rules run, how priority and "stop processing" work, and what rules never change.
order: 61
---

# How rules work

## When rules run

Rules **never** run on their own when you save a transaction, so a bad rule can't quietly alter your register. They run:

- during **CSV/OFX import**, on the preview ([Import](../import-sync/import-csv-or-ofx.md)),
- during **bank sync** ([SimpleFIN](../import-sync/bank-sync-simplefin.md)) and, in Business mode, **Stripe** sync,
- when you click **Suggest from rules** in the register's full form,
- when you run them on existing data: **Run rules now** or **⚙ Apply rules** ([Run rules now](run-rules-now.md), [Apply rules](../register/apply-rules.md)).

## Priority

Only rules that are **Active** are used. They are checked from the **lowest Priority number to the highest** (0 runs before 1). For each transaction every matching rule contributes:

- the **last** matching "Set category to" wins,
- the **last** matching "Rename payee to" wins (and later rules see the renamed payee),
- "Add tag" actions accumulate.

A rule with **Stop processing further rules on match** halts evaluation for that transaction as soon as it matches.

## Matching

A rule matches only if **all** of its conditions match ("Conditions (all must match)"). A rule with no conditions never matches. Text comparisons ignore upper/lower case.

## What rules never change

Rules don't change amounts, dates or the cleared state. When applied to existing transactions they skip transfers and split transactions, and by default they only fill categories that are empty.

## Tips

- Put specific rules at a low number and broad catch-alls higher, with **Stop processing** on the specific ones.
- Use **Rename payee to** to clean up messy bank names ("AMZN Mktp US*2K4" → "Amazon"). A later rule can then match on the clean name.
