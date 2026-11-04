// Business mode is on for a person only after they turn it on for themselves
// (My Account > General — preferences.businessMode, kept in the session by
// controllers/authController.js). Views read res.locals.businessEnabled;
// routes use req.businessEnabled.
function attachBusiness(req, res, next) {
    const enabled = !!req.session.businessMode;
    req.businessEnabled = enabled;
    res.locals.businessEnabled = enabled;
    next();
}

function requireBusiness(req, res, next) {
    if (req.businessEnabled) return next();
    res.status(403).render('error', { message: 'Business mode is not enabled. Turn it on under My Account > General.' });
}

function requireApiBusiness(req, res, next) {
    if (req.businessEnabled) return next();
    res.status(403).json({ error: 'Business mode is not enabled' });
}

module.exports = { attachBusiness, requireBusiness, requireApiBusiness };
