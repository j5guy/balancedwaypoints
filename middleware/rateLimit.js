const rateLimit = require('express-rate-limit');

const make = (opts) => rateLimit({
    standardHeaders: true,
    legacyHeaders: false,
    ...opts
});

// Kept fairly generous — this is a small self-hosted household deployment,
// not a public SaaS — but still bounds brute-force attempts.
const loginLimiter = make({ windowMs: 15 * 60 * 1000, limit: 10 });
const signupLimiter = make({ windowMs: 60 * 60 * 1000, limit: 10 });

// A first-run restore is heavy and only ever done once per install.
const setupRestoreLimiter = make({ windowMs: 60 * 60 * 1000, limit: 20 });

// Password reset: asking for a link sends mail, and using one is a password
// guess surface (tokens are 256-bit, so this is about volume, not guessing).
const forgotLimiter = make({ windowMs: 60 * 60 * 1000, limit: 5 });
const resetLimiter = make({ windowMs: 15 * 60 * 1000, limit: 10 });

// Generous baseline applied to the whole /api router as defense-in-depth.
const apiBaselineLimiter = make({ windowMs: 5 * 60 * 1000, limit: 600 });

// Help tickets and comments: each one is relayed to the Answered service, so this bounds how much one address can
// send. `onLimit` renders the form's own "too many requests" message. A honeypot hit (the hidden "website" field
// bots fill in) is answered with a fake success by the controller and doesn't count.
const supportFormLimiter = (onLimit) => make({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    skip: (req) => !!(req.body && req.body.website),
    handler: onLimit
});

module.exports = { make, loginLimiter, signupLimiter, setupRestoreLimiter, forgotLimiter, resetLimiter, apiBaselineLimiter, supportFormLimiter };
