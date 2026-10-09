const { hasAddon, ADDON_BUSINESS } = require('../services/licensing/addons');

// Business mode is two switches that must both be on: the install is
// entitled to the 'business' add-on (license), AND this person has turned it
// on for themselves (My Account > General — preferences.businessMode, kept in
// the session by controllers/authController.js). `available` is only the
// first; `enabled` is both. Views read res.locals.businessAvailable /
// businessEnabled; routes use req.businessAvailable / req.businessEnabled.
async function attachBusiness(req, res, next) {
    const available = await hasAddon(ADDON_BUSINESS);
    const enabled = available && !!req.session.businessMode;
    req.businessAvailable = available;
    req.businessEnabled = enabled;
    res.locals.businessAvailable = available;
    res.locals.businessEnabled = enabled;
    next();
}

function requireBusiness(req, res, next) {
    if (req.businessEnabled) return next();
    res.status(403).render('error', { message: 'Business mode is not enabled. Turn it on under My Account > General (requires the Business add-on).' });
}

function requireApiBusiness(req, res, next) {
    if (req.businessEnabled) return next();
    res.status(403).json({ error: 'Business mode is not enabled' });
}

module.exports = { attachBusiness, requireBusiness, requireApiBusiness };
