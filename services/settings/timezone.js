// Instance-default timezone, resolved as: admin setting (Admin > Settings,
// stored in the Settings singleton) > DEFAULT_TIMEZONE env var > America/New_York.
// Cached in memory because it's read on every page render (see server.js's
// res.locals.timezone) — refreshed on boot and whenever an admin saves it.
const settingsDb = require('../database/settings');
const config = require('../../config/config');
const { isValidTimezone } = require('../../utils/timezone');

let adminTimezone = null;

async function reload() {
    const tz = await settingsDb.getTimezoneSetting();
    adminTimezone = isValidTimezone(tz) ? tz : null;
}

function getAdminTimezone() {
    return adminTimezone;
}

function getEnvTimezone() {
    return isValidTimezone(config.defaultTimezone) ? config.defaultTimezone : 'America/New_York';
}

function getDefaultTimezone() {
    return adminTimezone || getEnvTimezone();
}

// A user's own preference (null/'' = follow the default) wins.
function resolveTimezone(userTimezone) {
    return isValidTimezone(userTimezone) ? userTimezone : getDefaultTimezone();
}

module.exports = { reload, getAdminTimezone, getEnvTimezone, getDefaultTimezone, resolveTimezone };
