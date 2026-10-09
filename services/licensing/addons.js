const licenseDb = require('../database/license');
const { isLicenseActive } = require('./gate');

// Names of the paid add-ons this app knows about. The licensing service hands
// back a free-form list on the license (see ../../licensing/models/license.js's
// `addons`); anything not named here is ignored.
const ADDON_BUSINESS = 'business';

// Whether the install's cached license is active AND carries the named
// add-on. Read from the same cache middleware/license.js already uses on
// every request, so an add-on granted in the licensing service shows up after
// the next check-in (startup / daily — see scheduler.js), and a lapsed
// license takes its add-ons with it.
//
// Like middleware/accessGate.js, this is a swap point: the cloud build
// replaces this file with an entitlement check against its own subscription
// system.
async function hasAddon(name) {
    const doc = await licenseDb.getCachedLicense();
    if (!isLicenseActive(doc)) return false;
    // An admin (comp/support) license includes every add-on, including ones
    // added after it was issued and offline-signed admin tokens.
    if (doc.type === 'admin') return true;
    return Array.isArray(doc.addons) && doc.addons.includes(name);
}

module.exports = { hasAddon, ADDON_BUSINESS };
