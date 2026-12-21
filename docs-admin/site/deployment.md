---
title: Deployment
summary: "The Docker image, the compose files, the entrypoint, CI/CD and how a release is cut."
space: administration
path: balanced-deployment
parent: balanced-waypoints-admin
published: true
app: balanced
tags: balanced, docker, ci
sidebar_position: 14
---

# Deployment

## The image (`Dockerfile`)

- Base `node:24-bookworm-slim` (Debian, so bcrypt's prebuilt native binary works). `npm install --omit=dev` runs with `build-essential` and `python3` as a compile fallback, purged in the same layer; `gosu` stays.
- `COPY . .`, then `npx sass public/scss/main.scss public/css/main.css --style=compressed --no-source-map`.
- An unprivileged `app` user owns `logs`, `public/uploads`, `backups`, `.secrets`, `.secrets/tls`.
- **No session secret is baked in**: `docker-entrypoint.sh` generates one on first start into `.secrets/session-secret`.
- `EXPOSE 5570`, `ENTRYPOINT ["./docker-entrypoint.sh"]`, `CMD ["node", "server.js"]`. There is no `USER` line and no healthcheck on the app.
- `.dockerignore` drops `*.md`, `.env*`, `logs`, `public/uploads`, `public/css/main.css`, `.git`, `.gitea` and `node_modules`, plus everything a running install writes (`.secrets`, `.data`, `backups`, `certs`, `.deploy-state.json`, key and certificate files) and local tooling (`coverage`, `.claude`, `.vscode`, `.githooks`, `.github`, `.gitleaks.toml`). The image is public, so anything new that the app writes must be added there. This is why release notes shown in the app live in `config/whatsNew.js`.

## The entrypoint (`docker-entrypoint.sh`)

Runs as root, then: creates `/app/.data`; `chown -R app:app` on `.secrets`, `.data`, `public/uploads`, `logs`, `backups` (so named volumes, bind mounts and persistent disks all work); generates `.secrets/session-secret` if neither the `sessionSecret` variable nor the file exists; exports `sessionSecret` from the file when the variable is empty; runs `scripts/bootstrapAdmin.js` as `app`; and `exec gosu app "$@"` so signals reach Node.

## Compose files

| File | Purpose |
|---|---|
| `dist-example/docker-compose.yml` | What end users download: pulls `ghcr.io/j5guy/balancedwaypoints:latest` (`pull_policy: always`), a `mongo:7` service with a healthcheck, five volumes (mongo, uploads, logs, backups, secrets). |
| `docker-compose.yml` | Developer file: same, but `build: .`. |
| `docker-compose.pull.yml` | Overlay (`-f docker-compose.yml -f docker-compose.pull.yml`) to test the published image from a checkout. |

Both mount `/app/.data` (`DATA_HOST_DIR`, volume `appdata-data`) so Admin > Settings survive recreation. Environment values use Compose's `$$` escape for a literal `$`.

## Workflows (`.gitea/workflows/`)

| File | Trigger | What it does |
|---|---|---|
| `prod.yml` | push to `master` (ignoring `docs/site/**`, `docs-admin/**` and the docs workflows) | On the production runner: fetch and check out `origin/master` exactly (local commits and edits to tracked files are discarded), `npm install`, compile CSS, **restart the `balancedwaypoints` systemd service**; then publish: make a fresh clone in `/var/tmp`, run the **publish gate** on it, read the version from `package.json`, create a Gitea release for `v<version>` if absent (so **bump the version to publish**), push `master` and tags to GitHub (no `--force`), clone GitHub and run the gate again, create the GitHub release, `docker build` and push `:latest` and `:<version>` to the internal Gitea registry (amd64), then `docker buildx build` for `linux/amd64,linux/arm64` and push the same tags to `ghcr.io/j5guy/balancedwaypoints`. |
| `test.yml` | push to `test` (same ignores) | On the test runner: fetch and check out `origin/test` the same way, `npm install`, compile CSS, create the systemd unit if missing (`npm start`, logs under `/var/log/node/logs`), restart it. |
| `docs.yml` | push to `master` touching `docs/site/**`, `docs-admin/**` | Syncs the Markdown to the docs site; see [Docs publishing](docs-publishing.md). |
| `docs-test.yml` | push to `test` touching the same | Same, to the test docs site. |

**Releasing to Render.** Render builds `master` of the GitHub mirror. `prod.yml` pushes `master` to GitHub after the production deploy succeeds and the publish gate passes, and Render redeploys from that push. There is no separate release branch: a release is a merge from `test` to `master`.

Both deploy workflows run directly on a server (a systemd service), so the same code is deployed two ways: as a plain Node service for the live site, and as the Docker image for self-hosters. The image isn't deployed by `test.yml`.

Runtime state is never committed. `.secrets/`, `.env` and `backups/` are in `.gitignore`, so `git add -A` on a server skips them. `.githooks/pre-commit` refuses a commit that stages them anyway (`git add -f`; it also checks the commit identity, runs gitleaks and checks the private denylist), and both deploy workflows turn the hook on (`git config core.hooksPath .githooks`) after every update. A `Guard against committed secrets` step then fails the run if any of those paths is tracked, before anything is built. To turn the hook on in a local clone, run `git config core.hooksPath .githooks`.

## Publishing to GitHub

Everything public is built from a fresh clone, never from the live install folder, which holds `.env`, `.secrets` and backups.

`scripts/publish-gate.sh` fails if the tree or any commit has: an author or committer other than the project address; a gitleaks finding (`.gitleaks.toml` lists the few allowed placeholders); a match for the private denylist; a file type listed in `.githooks/blocked-paths.regex`; or a ref other than `master`, `test`, remote refs and tags. It refuses to pass without the denylist (`PUBLISH_DENYLIST_FILE`, default `~/.publish-denylist`), which must never be committed. `.githooks/pre-push` runs the same gate.

The workflows need these settings in the repository's Settings > Actions:

| Kind | Name | Use |
|---|---|---|
| Variable | `LOCAL_GITEA_HOST` | Address of the Gitea server (all four workflows). |
| Secret | `PUBLISH_DENYLIST` | The denylist contents. |
| Secret | `REMOTE_REPO_TOKEN` | GitHub token for the mirror push and releases. |
| Secret | `GHCR_USER`, `GHCR_TOKEN` | Image push to GHCR. |
| Secret | `LOCAL_GITEA_REGISTRY_USER`, `LOCAL_GITEA_REGISTRY_TOKEN` | Internal registry and Gitea releases. |

The production runner needs `gitleaks` installed. If the gate fails, the live site is already updated but nothing is published.

## Cutting a release

1. Bump `version` in `package.json` (the footer, update check and release tags read it).
2. Add a section to `RELEASE_NOTES` (developer detail, newest first).
3. Add a plain-language entry to `config/whatsNew.js` (shown at `/whats-new`; highlights for the latest three releases).
4. Update `docs/site/help/whats-new.md` and any affected pages.
5. Push to `test` to check on the test server, then merge to `master`. The workflow builds and pushes images and creates the releases.

## Operating a self-hosted install

Operator instructions (install, update, backup, restore, TLS, proxy) are in the public docs: [Administering Balanced](/balanced-waypoints/administering/index).

## Node and database requirements

Node 20 or newer (nodemailer 10 and node-cron 4 need it). The image installs from the committed `package-lock.json` (the Dockerfile copies it next to `package.json`), so builds are repeatable and `npm audit` reports what ships; refresh it with `npm install --package-lock-only` and re-run `npm audit` after changing a dependency. MongoDB 4.4.18 (Raspberry Pi 4 and earlier) through 7 is used in practice; Mongoose 9 is the client. There are no migrations framework: schema changes rely on Mongoose defaults, `autoIndex`, one start-up repair in `config/mongoose.js`, and one-off scripts in `scripts/`.
