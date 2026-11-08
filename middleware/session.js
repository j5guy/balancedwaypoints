const session = require('express-session');

function build(secret) {
    return session({
        secret,
        resave: false,
        saveUninitialized: false,
        rolling: true,
        cookie: {
            // 'auto' trusts req.secure — correct whether this instance is
            // serving plain HTTP, terminating its own HTTPS (Admin > Settings,
            // see services/settings/tlsCerts.js), or sitting behind someone's
            // own TLS-terminating reverse proxy (server.js's trust proxy: true
            // makes req.secure reflect X-Forwarded-Proto in that last case).
            secure: 'auto',
            httpOnly: true,
            sameSite: 'lax',
            maxAge: 1000 * 60 * 60 * 12 // 12 hours
        }
    });
}

let current = build(process.env.sessionSecret);

// express-session reads its secret once, when it is created. A restore that brings back the original session secret
// (services/backup/recoveryRestore.js) swaps it here, so no restart is needed. Everyone's session ends with the
// swap, which is right: the cookies were signed with the old secret.
const sessionConfig = (req, res, next) => current(req, res, next);
sessionConfig.setSecret = (secret) => { current = build(secret); };

module.exports = sessionConfig;
