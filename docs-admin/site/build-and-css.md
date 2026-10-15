---
title: Build and CSS
summary: "How the stylesheet is built, how themes work and what runs at build time."
space: administration
path: balanced-build-and-css
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, css, build
sidebar_position: 15
---

# Build and CSS

There is **no JavaScript build step**. Pages are rendered by EJS and browser scripts are served as written from `public/js`. The only compile step is Sass.

## Scripts (`package.json`)

| Script | Command |
|---|---|
| `npm start` | `node server.js` |
| `npm run build-css` | `sass public/scss/main.scss public/css/main.css` |
| `npm run watch-css` | same with `--watch` |
| `npm run create-user` | `node scripts/createUser.js` |
| `npm run videos`, `npm run screenshots` | Playwright tooling ([Testing and tooling](testing-and-tooling.md)) |

`public/css/main.css` is git-ignored. CI runs `npx sass ... main.css` after `npm install`; the Docker build runs it with `--style=compressed --no-source-map`. Nobody commits compiled CSS, so a fresh checkout must compile before the site is styled.

## Source layout (`public/scss/`)

`main.scss` `@use`s, in order: `abstracts/variables`, `layout/base`, then `components/` `nav`, `buttons`, `forms`, `cards`, `tables`, `landing`, `budget`, `dashboard`, `reports`, `chartHover`, `admin`, `modal`.

## Theming

- `layout/_base.scss` defines the palette as CSS custom properties on `:root, [data-theme='light']` and on `[data-theme='dark']`.
- `views/components/head.ejs` sets `data-theme` from `localStorage` (or `prefers-color-scheme`) in an inline, nonce'd script before first paint; `public/js/theme.js` toggles it.
- Per-user color overrides come from `User.themeColors`. `head.ejs` turns them into a nonce'd `<style>` block that redefines the same variables under `[data-theme='light']` / `[data-theme='dark']`. The field list lives in `utils/themeColorFields.js` (server: validation, `head.ejs`) and is duplicated in `public/js/accountAppearance.js`; keep the two in sync by hand. Values must match `^#[0-9a-fA-F]{3,8}$` before they are interpolated into CSS.
- Register badge colors (`preferences.badgeColors`) become inline styles through `public/js/badgeColor.js`, which also picks black or white text.

## Cache busting

`head.ejs` links `/css/main.css?v=<version>-<commit>`. Without git (Docker), the commit part is empty, so the query string changes only when `package.json`'s version changes: bump the version for any release that changes CSS.

## Charts

All charts (sparklines, cash flow, forecast, spending donut and bars, income vs. expense) are hand-written inline SVG built in the page scripts; there's no chart library. `public/js/chartHover.js` adds a shared hover crosshair and tooltip.
