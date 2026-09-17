// Checks the ghcr.io image registry for a newer version-tagged image than
// what's currently running (package.json's version — see utils/buildInfo.js).
// Deliberately NOT the GitHub Releases API: that requires the source repo
// itself to be publicly readable, which it isn't — the GHCR *package* is
// public independently of the repo, and its registry API allows anonymous
// read access (a short-lived pull token, no credentials) once it is, so this
// reads the same repo/image name (config.updateCheckRepoUrl) as a Docker
// Registry v2 "list tags" call instead. Relies on the existing convention of
// tagging every push with both the version number (e.g. "0.20.1") and
// "latest" — see docker-compose.pull.yml.
//
// Not git-based either, for the same reason as before: Docker deployments
// never have a .git directory in the running container (see .dockerignore).
//
// Result is cached in-process (module-level state, mirroring buildInfo.js's
// "computed once, reused" approach) rather than persisted to Mongo — this is
// cron-refreshed status the app computes about itself, not an admin-entered
// setting, so it doesn't need to survive a restart; a fresh check runs again
// a few seconds after boot (see services/updates/updateCheckScheduler.js).
const logger = require('../../utils/logger');
const config = require('../../config/config');
const { compareVersions } = require('../../utils/versionCompare');
const { version: installedVersion } = require('../../package.json');

const VERSION_TAG = /^v?\d+\.\d+\.\d+[a-z]?$/i;

function githubRepoFromUrl(repoUrl) {
    const match = String(repoUrl || '').match(/github\.com[/:]([^/]+)\/([^/.]+?)(\.git)?\/?$/i);
    return match ? `${match[1]}/${match[2]}` : null;
}

// GHCR's registry API is a standard Docker Registry v2 endpoint — even for a
// fully public package, every call still needs a bearer token, but anyone
// can mint one for a public repo with no credentials at all.
async function fetchAnonymousToken(repo) {
    const res = await fetch(`https://ghcr.io/token?service=ghcr.io&scope=repository:${repo}:pull`);
    if (!res.ok) throw new Error(`GHCR token request returned HTTP ${res.status}`);
    const data = await res.json();
    if (!data.token) throw new Error('GHCR token response had no token');
    return data.token;
}

async function fetchTags(repo, token) {
    const res = await fetch(`https://ghcr.io/v2/${repo}/tags/list`, {
        headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'balancedwaypoints-update-check' }
    });
    if (!res.ok) throw new Error(`GHCR tags request returned HTTP ${res.status}`);
    const data = await res.json();
    return Array.isArray(data.tags) ? data.tags : [];
}

// "latest" and any other non-version tags (arch/branch suffixes, etc.) are
// ignored — only tags that look like an actual release version count.
function highestVersionTag(tags) {
    return tags
        .filter((tag) => VERSION_TAG.test(tag))
        .reduce((best, tag) => (best === null || compareVersions(tag, best) > 0 ? tag : best), null);
}

let state = {
    installedVersion,
    checking: false,
    checkedAt: null,
    ok: null,
    latestVersion: null,
    latestUrl: null,
    publishedAt: null,
    updateAvailable: false,
    error: null
};

function getUpdateStatus() {
    return state;
}

async function checkForUpdates() {
    if (state.checking) return state; // don't overlap a cron tick with a manual "Check now" click

    const repo = githubRepoFromUrl(config.updateCheckRepoUrl);
    if (!repo) {
        state = { ...state, checking: false, ok: false, checkedAt: new Date(), error: 'No image repository configured for update checks.' };
        return state;
    }

    state = { ...state, checking: true };
    try {
        const token = await fetchAnonymousToken(repo);
        const tags = await fetchTags(repo, token);
        const latestTag = highestVersionTag(tags);
        if (!latestTag) throw new Error('No version-tagged image found on ghcr.io');
        const latestVersion = latestTag.replace(/^v/i, '');

        state = {
            installedVersion,
            checking: false,
            checkedAt: new Date(),
            ok: true,
            latestVersion,
            latestUrl: `https://github.com/${repo.split('/')[0]}/${repo.split('/')[1]}/pkgs/container/${repo.split('/')[1]}`,
            publishedAt: null, // not available from a tags/list call without fetching every manifest
            updateAvailable: compareVersions(latestVersion, installedVersion) > 0,
            error: null
        };
    } catch (err) {
        // fetch() wraps the actual DNS/TLS/connection failure in `.cause`
        // and leaves `.message` as the unhelpful generic "fetch failed" —
        // surface the real reason in both the log and what the admin page
        // shows, or troubleshooting this is just guesswork.
        const detail = err.cause ? `${err.message}: ${err.cause.message || err.cause}` : err.message;
        logger.error('Update check failed: ' + detail);
        state = { ...state, checking: false, checkedAt: new Date(), ok: false, error: detail };
    }
    return state;
}

module.exports = { checkForUpdates, getUpdateStatus };
