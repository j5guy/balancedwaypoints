# Debian-based (not alpine) so bcrypt's prebuilt native binary works without
# compiling from source, on the platforms it has one for (notably amd64).
FROM node:24-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json ./
# build-essential/python3 are a fallback for platforms without a prebuilt
# bcrypt binary so npm can compile it from source instead of failing
# outright. Installed and purged within this one layer so they don't end up
# in the final image. gosu is a runtime dependency (drops root -> app in
# docker-entrypoint.sh, see below) — kept, unlike build-essential/python3.
RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential python3 gosu \
    && npm ci --omit=dev \
    && apt-get purge -y --auto-remove build-essential python3 \
    && rm -rf /var/lib/apt/lists/*

COPY . .
RUN npx sass public/scss/main.scss public/css/main.css --style=compressed --no-source-map

RUN groupadd -r -g 999 app && useradd -r -u 999 -g app app \
    && mkdir -p logs public/uploads backups .secrets .secrets/tls \
    && chown -R app:app /app

# No session secret is baked into the image (everyone who pulled it would share
# it). docker-entrypoint.sh generates a unique one the first time a container
# starts with an empty .secrets directory and keeps it in that volume; set the
# sessionSecret env var yourself to override.

RUN chmod +x docker-entrypoint.sh

# No USER app here — the container starts as root so docker-entrypoint.sh
# can fix ownership of whatever got mounted (a named volume seeded wrong, a
# stale volume from before a directory existed in the image, a bind-mounted
# host directory owned by a different uid) on every boot. It drops to the
# unprivileged `app` user itself, via gosu, right before actually running
# node — see that script.
EXPOSE 5570

ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "server.js"]
