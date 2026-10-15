---
title: Testing and tooling
summary: "What testing exists (very little), how to check changes locally, and the video and screenshot tools."
space: administration
path: balanced-testing-and-tooling
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, testing
sidebar_position: 20
---

# Testing and tooling

## Automated tests

There is **no automated test suite** in this repository: no unit, integration or end-to-end tests, and no test runner script. `@playwright/test` is installed as a dev dependency only to drive the video and screenshot tools below. The `test` branch pipeline (`.gitea/workflows/test.yml`) deploys to a test server; it is a manual smoke-test environment, not a test run.

Practical checks while developing:

```bash
node --check path/to/file.js     # syntax check one file
npm run build-css                # does the Sass still compile?
npm start                        # needs MongoDB and sessionSecret (see below)
```

### Running locally without Docker

1. Start a MongoDB.
2. Create `.env` with at least `sessionSecret=<long random string>`, `mongoHost`, `mongoPort`, `mongoDBName` (or `MONGO_URI`), and optionally `ADMIN_EMAIL`. `PORT` defaults to 5570.
3. `npm install`, `npm run build-css`, `npm start`.
4. Open `http://localhost:5570`, activate a license (or use an offline/admin key), sign up.

To seed a rich account without typing, set `DEMO_MODE=true` **on a throwaway database only** (demo mode drops the database at start-up and nightly).

## Video scenes (`videos/`)

Playwright scripts in `videos/scenes/` (16 scenes: add an account, budget basics, transactions, transfers, splits, payees, rules, schedules, CSV import, reports, dashboard, dark mode, My Account, admin users, admin settings, What's new) record silent 1080p clips to `videos/out/` (git-ignored). `videos/lib/record.js` provides `login`, `seedDemoBudget` and `cleanupDemoBudget`. Run with `npm run videos` or `npm run videos -- 03-add-transactions`. Needs `E2E_BASE_URL` plus either `E2E_EMAIL`/`E2E_PASSWORD` or `E2E_DEMO=1` against a demo-mode server; `VIDEO_PACE` and `VIDEO_HEADED` tune speed and visibility. Scenes create and then remove their own "Demo ..." data, so don't aim them at an instance whose data matters. Their status (all "new, untested") is tracked in `videos/README.md`.

## Screenshots (`screenshots/`)

`npm run screenshots` takes desktop screenshots of every main page in light and dark into `screenshots/out/` (git-ignored); options `SHOT_THEMES`, `SHOT_BROWSER`, `SHOT_FULLPAGE`, `SHOT_SETTLE`, `SHOT_ADMIN`. Same environment as the videos.

## Where to add tests if you start

The natural seams are pure modules with no I/O: `services/schedules/nextOccurrence.js`, `occurrenceOverrides.js`, `services/rules/applyRules.js`, `services/import/csvImport.js` and `ofxImport.js`, `utils/invoiceMath.js`, `utils/versionCompare.js`, and the envelope math in `services/budget/envelope.js` (with a test MongoDB).
