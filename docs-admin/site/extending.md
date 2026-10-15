---
title: Extending Balanced
summary: "A checklist for adding a feature end to end: model, data layer, controller, route, page, docs and release."
space: administration
path: balanced-extending
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, howto
sidebar_position: 21
---

# Extending Balanced

## Add a new owned resource (for example "Goals")

1. **Model** `models/goal.js`: include `owner: {ref: 'User', required: true}`, timestamps and an index that starts with `owner`. Add unique indexes as `owner + name`. Anything with an `owner` field is automatically included in personal backups, "Download my data" is *not* (add it to `services/export/personalExport.js`), and user deletion (`userData.js`) handles it automatically.
2. **Data layer** `services/database/goals.js`: every function takes `ownerId` and filters on it. If a field is sensitive, add `<field>Iv`/`<field>Ciphertext`, a `prepareWrite()` and a `decorate()` ([Encryption](encryption.md)). Re-export through the module, never query the model from a controller.
3. **Controller** `controllers/goalsController.js`: validate and trim input, return 400 with a clear `error`, translate duplicate-key errors (`err.code === 11000`) to 409. For data that can be shared, call `resolveActingOwner(req, res, {write})` instead of using `req.session.userId` ([Permissions](permissions.md)).
4. **Route** `routes/api/goals.js` with `router.use(requireApiAuth)`; mount it in `server.js` on `apiRouter`. Express 5 forwards rejected promises, so async handlers need no try/catch.
5. **Page** (if any): a route in `routes/pages.js` with `requireAuth`, a view in `views/goals/index.ejs` (include head, nav, footer with `pageScripts`), a script `public/js/goals.js` following the IIFE pattern ([Frontend](frontend.md)), styles in `public/scss/components/`, and a link in `views/components/nav.ejs`.
6. **Cross-cutting**: backup works automatically; add the resource to the personal export; consider account deletion rules (what happens when an account or category it references is removed).

## Common smaller changes

| Change | Touch |
|---|---|
| New rule condition field/operator/action | `models/rule.js` enums; `services/rules/applyRules.js`; `controllers/rulesController.js` validation; the option lists in `public/js/rules.js` (and the quick-rule modal in `views/accounts/show.ejs` / `register.js`) |
| New dashboard widget | the whitelist in `authController.js` (`DASHBOARD_WIDGETS` + sanitizer), `public/js/dashboard.js` (catalog, builder, customize UI), `views/dashboard/index.ejs`, a report endpoint if it needs data |
| New report | a function in `services/reports/`, an endpoint in `controllers/reportsController.js` and `routes/api/reports.js` (decide if API keys may read it), UI in `reports.js` |
| New account type | `ACCOUNT_TYPES` in `models/account.js`, the type lists in `views/accounts/index.ejs`, `imports`, `accountBankSync.js`, and special handling in `register.js` if it behaves like an asset |
| New user preference | `models/user.js`, validation in `updatePreferences` and `getPreferences` in `authController.js`, `serializeAccount` if shown in My Account |
| New scheduled job | a function in `services/jobs/` and a `cron.schedule` call (see `services/schedules/scheduler.js`). Remember it runs in-process and must be safe if the server restarts mid-run |
| New email | a template in `services/mail/` using `emailLayout.js`; send via `userMailer.sendMailAsUser` with `allowSystem: true` if the site mail server may be used |
| New environment variable | `config/config.js` (or the module that uses it), `dist-example/docker-compose.yml` and `docker-compose.yml`, the public [Environment variables](/balanced-waypoints/administering/environment-variables) page, [Configuration](configuration.md) |
| New admin setting | MongoDB: field in `models/settings.js` + getters/setters in `services/database/settings.js` + `adminController` + route + `views/admin/*`. Operational toggles that must work without MongoDB: `services/settings/store.js` |

## Rules of the house

- Amounts are integer cents; display formatting is client-side.
- Don't store derived balances.
- Dates are calendar dates at UTC midnight; use `BWDate` in the browser.
- Match the surrounding code's comment density and style (4-space indent, single quotes, CommonJS).
- American spelling in all text.

## Release checklist

Version bump, `RELEASE_NOTES`, `config/whatsNew.js`, docs under `docs/site/` and `docs-admin/site/` ([Docs publishing](docs-publishing.md)), then see [Deployment](deployment.md#cutting-a-release).
