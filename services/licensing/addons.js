const licenseDb = require('../database/license');
const { isLicenseActive } = require('./gate');

// Names of the optional modules this app knows about. Business mode used to be
// a paid add-on; it is now part of every license. It is still a module: off
// until each person turns it on (My Account > General, preferences.businessMode).
const ADDON_BUSINESS = 'business';

// Modules every active license includes. The licensing service can still hand
// back a free-form list on the license (see ../../licensing/models/license.js's
// `addons`), but nothing needs to be granted for these.
const INCLUDED = new Set([ADDON_BUSINESS]);

// Whether the install's cached license is active AND includes the named
// module. Read from the same cache middleware/license.js already uses on
// every request, so a lapsed license takes its modules with it.
//
// Like middleware/accessGate.js, this is a swap point: the cloud build
// replaces this file with an entitlement check against its own subscription
// system.
async function hasAddon(name) {
    const doc = await licenseDb.getCachedLicense();
    if (!isLicenseActive(doc)) return false;
    if (INCLUDED.has(name)) return true;
    // An admin (comp/support) license includes every module, including ones
    // added after it was issued and offline-signed admin tokens.
    if (doc.type === 'admin') return true;
    return Array.isArray(doc.addons) && doc.addons.includes(name);
}

module.exports = { hasAddon, ADDON_BUSINESS };
