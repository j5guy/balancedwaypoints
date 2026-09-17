// Checks GitHub's releases API for a newer tagged release than what's
// currently running (package.json's version — see utils/buildInfo.js).
// Deliberately NOT git-based: Docker deployments never have a .git
// directory in the running container (see .dockerignore).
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

function githubRepoFromUrl(repoUrl) {
    const match = String(repoUrl || '').match(/github\.com[/:]([^/]+)\/([^/.]+?)(\.git)?\/?$/i);
    return match ? `${match[1]}/${match[2]}` : null;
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
        state = { ...state, checking: false, ok: false, checkedAt: new Date(), error: 'No GitHub repository configured for update checks.' };
        return state;
    }

    state = { ...state, checking: true };
    try {
        const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
            headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'balancedwaypoints-update-check' }
        });
        if (!res.ok) throw new Error(`GitHub API returned HTTP ${res.status}`);
        const data = await res.json();
        const latestVersion = String(data.tag_name || '').replace(/^v/i, '').trim();
        if (!latestVersion) throw new Error('GitHub release response had no tag_name');

        state = {
            installedVersion,
            checking: false,
            checkedAt: new Date(),
            ok: true,
            latestVersion,
            latestUrl: data.html_url || `https://github.com/${repo}/releases/latest`,
            publishedAt: data.published_at || null,
            updateAvailable: compareVersions(latestVersion, installedVersion) > 0,
            error: null
        };
    } catch (err) {
        logger.error('Update check failed: ' + err.message);
        state = { ...state, checking: false, checkedAt: new Date(), ok: false, error: err.message };
    }
    return state;
}

module.exports = { checkForUpdates, getUpdateStatus };
