// The address links in emails point at, resolved most-specific first:
//   1. the recipient's own address (My Account > Email notifications,
//      preferences.appBaseUrl)
//   2. the admin's instance-wide address (Admin > Settings, stored in the
//      Settings singleton)
//   3. config.appBaseUrl (APP_BASE_URL env var, else WEB_PROTOCOL://WEB_FQDN:PORT)
// The admin value is cached in memory (emails are built from cron jobs and
// request handlers, all synchronous about this) — refreshed on boot and
// whenever an admin saves it, same as services/settings/timezone.js.
const settingsDb = require('../database/settings');
const config = require('../../config/config');

let adminUrl = null;

// Returns the cleaned address ("https://budget.example.com", no trailing
// slash), '' for blank (= unset), or null if it isn't a usable http(s) address.
function normalize(input) {
    const raw = String(input || '').trim();
    if (!raw) return '';
    let url;
    try {
        url = new URL(raw);
    } catch (err) {
        return null;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username || url.password || url.search || url.hash) return null;
    return (url.origin + url.pathname).replace(/\/+$/, '');
}

async function reload() {
    adminUrl = normalize(await settingsDb.getAppBaseUrlSetting()) || null;
}

function getAdminUrl() {
    return adminUrl;
}

// What links use when neither an admin nor the person has set one.
function getEnvUrl() {
    return config.appBaseUrl;
}

function getDefaultUrl() {
    return adminUrl || getEnvUrl();
}

function resolveBaseUrl(userUrl) {
    return normalize(userUrl) || getDefaultUrl();
}

module.exports = { normalize, reload, getAdminUrl, getEnvUrl, getDefaultUrl, resolveBaseUrl };
