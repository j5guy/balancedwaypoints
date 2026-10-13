# Docs Readme: writing the Balanced docs

The documentation for Balanced is plain Markdown kept in this repository. A workflow publishes it to the docs site
whenever it changes, so **the files here are the source of truth**: edits made to these pages in the docs app are
replaced by the next push.

This file explains where the pages live and what can go at the top of each one (the "front matter"). It is not
published to the docs site.

## Where things live

| What | Where |
|---|---|
| The pages | `docs/site/` (sub-folders are fine) |
| The space they appear in | `balanced-waypoints` on the docs site |
| What publishes them | `.gitea/workflows/docs.yml`, on every push to `master` that touches `docs/site/**` |
| The tool it runs | `docs-sync.js`, downloaded from your docs site's `/tools/docs-sync.js` |

How files become pages:

- Every `.md` file under `docs/site/` is one page. Its address comes from its path: `docs/site/install/docker.md`
  becomes `install/docker`.
- `README.md` or `index.md` is the page for its folder (the one at the top is called `overview`), and it is
  automatically the **parent** of the other pages in that folder.
- Files and folders that start with `_` or `.` are ignored.
- The tool creates and updates pages, but never deletes them. If you remove a file, delete the page in the docs app.

## Front matter

Front matter is a block at the very top of a file, between two lines of `---`. Every field is optional.

```yaml
---
title: Installing with Docker
summary: One sentence shown under the title and in search results.
space: balanced-waypoints
path: install/docker
parent: install
order: 20
published: true
app: balanced
collection: Install guides
tags: docker, install
---
```

| Field | What it does | If you leave it out |
|---|---|---|
| `title` | The page's title. | The first `# Heading` in the file (it is lifted out of the body), else the file name. |
| `summary` | One or two sentences under the title, in lists and in search results (300 characters). | Nothing. |
| `space` | Which space the page goes in. | The space the workflow passes (`balanced-waypoints`). |
| `path` | The page's address inside its space: lowercase letters, numbers, dashes and `/`. | The file's path without `.md` (`README.md` and `index.md` take their folder's path). |
| `parent` | The page this one is nested under, given as that page's `path` in the same space. | The folder's `README.md` or `index.md` page, if there is one, else the top of the space. |
| `order` | A number that sorts the page among its siblings (lowest first). `sidebar_position` works too. | Alphabetical by title. |
| `published` | `false` keeps it a draft. `draft: true` does the same. | Published. A token without the publish permission always leaves pages as drafts. |
| `app` | The app this page is about, as its slug in the docs app's Admin > Apps. | The workflow's `--app` default, if any, else none. |
| `collection` | Pages with the same collection are browsed together. `category` works too. | None. |
| `tags` | Up to 10 tags: `docker, install`, `[docker, install]`, or a list with one `- item` per line. Lowercased. | None. |

Things to know:

- **Moving or renaming a file changes its page.** The address comes from the path, so a moved file creates a new
  page and leaves the old one behind. Put `path:` in the front matter to keep the address fixed, then move the
  file freely. (Use `parent:` and `order:` to control where it sits.)
- **A `parent` must already exist** in the same space. Parents are synced before their children in the same run, so
  a parent and its child can arrive together.
- **An unknown `app` or `parent` is skipped, not fatal.** The page keeps what it had and the sync prints a
  warning in the workflow log. Check the log after a push.
- **Tags and collections need no setup.** The first page that uses one creates it.

## Writing the page

- **Links to other pages:** `[Overview](overview.md)` or `[Setup](../install/docker.md#requirements)`. They are
  rewritten to the right addresses on the site. A link to a file outside `docs/site/` is left as written.
- **Images:** `![Dashboard](./img/dashboard.png)`, with the picture in the repository, next to the page or anywhere
  the relative path reaches. The tool uploads it to the docs image library and points the page at it, so an unchanged
  picture is stored once and a changed one updates the page. PNG, JPG, GIF, WebP or SVG, up to 5 MB.
  If your pictures live outside `docs/site/`, add their folder to `paths:` in the workflow, or a change to just a
  picture won't trigger a sync.
- **Videos:** put a YouTube or Vimeo `<iframe ...></iframe>` on a line of its own.
- **Callouts:** `:::tip Title` ... `:::` (also `note`, `info`, `warning`, `danger`), or GitHub's `> [!NOTE]`.
- **Comments:** `<!-- like this -->` are dropped, so they stay in the repository only.

## Try it before you push

Preview what would be synced, without a token and without changing anything:

```bash
curl -fsSL https://YOUR-DOCS-SITE/tools/docs-sync.js -o docs-sync.js
node docs-sync.js docs/site --space balanced-waypoints --dry-run
```

It lists every page it would create or update, with its parent and any images, and warns about links and
images it can't find. Needs Node 18 or newer.

The same tool accepts `--app <slug>`, `--collection <name>` and `--tags <list>` as defaults for files that don't set
their own, `--static <folder>` for Docusaurus-style `/img/...` paths, and `--source <label>`.

## One-time setup (already done for Balanced)

The workflow needs, in this repository's Settings > Actions: the variable `DOCS_URL` (the docs site's address, with no
`/docs` on the end) and the secret `DOCS_TOKEN`: an API token from the docs app (Docs > Updates > API tokens) that may
write the `balanced-waypoints` space, create new pages and, if pages should go live straight away, publish.
