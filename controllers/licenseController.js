const licenseDb = require('../services/database/license');
const gate = require('../services/licensing/gate');
const client = require('../services/licensing/client');
const logger = require('../utils/logger');

async function show(req, res) {
    const cached = await licenseDb.getCachedLicense();
    res.render('license/enter', {
        title: 'License',
        license: cached,
        active: gate.isLicenseActive(cached),

        error: req.query.error || null
    });
}


async function activate(req, res) {
    // A fresh or revoked install must be activatable without signing in, but once a license
    // is active only an administrator may replace the key.
    const current = await licenseDb.getCachedLicense();
    if (gate.isLicenseActive(current) && !(req.session && req.session.isAdmin)) {
        return res.status(403).json({ error: 'Only an administrator can change the license key' });
    }
    // Not uppercased here (unlike a plain AWP-XXXX key, which the licensing
    // service itself normalizes on lookup) — an offline token's base64url
    // payload/signature are case-sensitive, so folding case client-side
    // would silently corrupt one. See services/licensing/offline.js.
    const key = String((req.body || {}).key || '').trim();
    if (!key) return res.status(400).json({ error: 'Enter a license key' });
    try {
        const result = await gate.activate(key);
        res.json({ ok: true, license: result });
    } catch (err) {
        logger.error('License activate failed: ' + err.message + (err.cause ? ` (${err.cause})` : ''));
        res.status(400).json({ error: err.message });
    }
}

// Kicks off a Stripe Checkout session for a Lifetime purchase and redirects
// the browser straight to it.
async function checkout(req, res) {
    try {
        const { url } = await client.startCheckout();
        if (!url) throw new Error('Checkout is not available right now');
        res.redirect(url);
    } catch (err) {
        logger.error('License checkout failed: ' + err.message);
        res.redirect('/license?error=' + encodeURIComponent('Purchase is not available right now — please try again later.'));
    }
}

// Admin only (routes/admin.js): starts a Stripe Checkout for an add-on on the
// key this install already has, then sends the browser to it. The add-on shows
// up here after payment once the license is refreshed (see refresh below, or
// the daily check-in).
async function checkoutAddon(req, res) {
    const addon = String(req.query.addon || '');
    try {
        const cached = await licenseDb.getCachedLicense();
        if (!cached || !cached.key) throw new Error('This install has no license key yet');
        const { url, error } = await client.startAddonCheckout(cached.key, addon);
        if (!url) throw new Error(error || 'Purchase is not available right now');
        res.redirect(url);
    } catch (err) {
        logger.error('Add-on checkout failed: ' + err.message);
        res.redirect('/admin/license?error=' + encodeURIComponent(err.message));
    }
}

// Admin only (routes/api/license.js): re-checks the license with the licensing
// service now instead of waiting for the daily check-in, so a freshly granted
// or bought add-on appears straight away.
async function refresh(req, res) {
    await gate.revalidate();
    const cached = await licenseDb.getCachedLicense();
    if (cached && !cached.lastValidationReachable) {
        return res.status(502).json({ error: 'Could not reach the licensing service. Try again shortly.' });
    }
    res.json({ ok: true, addons: (cached && cached.addons) || [] });
}

module.exports = { show, activate, checkout, checkoutAddon, refresh };
