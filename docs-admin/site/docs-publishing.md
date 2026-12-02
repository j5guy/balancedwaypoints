---
title: Docs publishing
summary: "How the Markdown in docs/site and docs-admin/site reaches the docs site, and how to write pages."
space: administration
path: balanced-docs-publishing
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, docs
sidebar_position: 22
---

# Docs publishing

Product documentation is Markdown kept in git next to the code.

| Folder | Audience | Docs space |
|---|---|---|
| `docs/site/` | End users and server operators | `balanced-waypoints` (public) |
| `docs-admin/site/` | Developers and administrators (this space) | `administration` |

## The pipeline

Both docs workflows take the Gitea server's address from the repository variable `LOCAL_GITEA_HOST`.

`.gitea/workflows/docs.yml` runs on every push to `master` that touches `docs/site/**`, `docs-admin/site/**` or the workflow. For each folder it clones the repository, downloads `docs-sync.js` from the docs host and runs:

```
node docs-sync.js <folder> --space <space> --prune
```

with `DOCS_TOKEN` (public docs) or `ADMIN_DOCS_TOKEN` (administration). `--prune` deletes pages whose file no longer exists, so **don't rename or delete a file casually**: its page address (and anyone's links) go with it. `docs-test.yml` does the same for the `test` branch against the test docs site. The variables and secrets (`DOCS_URL`, `DOCS_TOKEN`, `ADMIN_DOCS_TOKEN`, and the test equivalents) are set in the repository's Actions settings. The application workflows ignore docs-only pushes, so a docs change doesn't rebuild the image.

You can preview what would be synced without a token:

```bash
node docs-sync.js docs/site --space balanced-waypoints --dry-run
```

## Page addresses and front matter

- A file's path inside the folder is its page address: `docs/site/budget/assign-money.md` → `/balanced-waypoints/budget/assign-money`. `overview.md` is the landing page; use `index.md` inside subfolders. **Never put a `README.md` in `docs/site/`** (it would become the overview).
- Optional front matter: `title`, `summary`, `order` (or `sidebar_position`), `parent`, `published` / `draft`, `app`, `tags`. **Quote any value containing a colon.**
- The public pages use only `title`, `summary` and `order`; the space comes from the workflow.
- The pages in **this** space set `space: administration`, a `path:` (the address, for example `balanced-architecture`) and `parent: balanced-waypoints-admin`, which hangs them under the landing page. The landing page `balanced-waypoints-admin.md` has neither `path` nor `parent`. Keep these file names and paths stable.

## Writing

- Relative links between pages in the same space: `[Assign money](../budget/assign-money.md)`, including `#anchor` links to headings. Links to the other space use the site path, such as `/balanced-waypoints/administering/index`. Don't link to a missing file.
- Callouts: `:::tip Title` ... `:::` (also `note`, `info`, `warning`, `danger`) or `> [!NOTE]`. Collapsible: `::: details Title`.
- HTML comments are dropped. Images: `![alt](./img/x.png)` next to the page (uploaded by the sync tool, 5 MB limit).
- American spelling. Name buttons and fields exactly as they appear on screen.
- Update the matching page in the same change as any behavior change (a feature, a setting, a route, an environment variable, an install step), and add a "What's new" line for releases ([Deployment](deployment.md#cutting-a-release)).

## Checks before pushing

A small script that walks both folders and verifies relative `.md` links and `#anchors` exist, that no file has a `README.md` name in `docs/site/`, and that front matter values containing colons are quoted catches almost every publishing mistake. A British-spelling grep (`colour`, `organis`, `behaviour`, `licence`, `cancelled`) is also worthwhile.
