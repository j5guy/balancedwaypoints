const crypto = require('crypto');
const PasswordReset = require('../../models/passwordReset');

const TOKEN_TTL_MS = 60 * 60 * 1000;
// Self-service requests for the same account closer together than this are
// ignored, so the forgot-password form can't be used to flood someone's inbox.
const MIN_REQUEST_GAP_MS = 2 * 60 * 1000;

const hash = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

// Replaces any link already outstanding for this user (only the newest works).
// Returns the raw token — shown/sent once, never stored.
async function issue(userId, createdBy) {
    await PasswordReset.deleteMany({ user: userId });
    const token = crypto.randomBytes(32).toString('hex');
    await PasswordReset.create({
        user: userId,
        tokenHash: hash(token),
        expiresAt: new Date(Date.now() + TOKEN_TTL_MS),
        createdBy
    });
    return token;
}

async function requestedRecently(userId) {
    return !!(await PasswordReset.exists({ user: userId, createdBy: 'self', createdAt: { $gt: new Date(Date.now() - MIN_REQUEST_GAP_MS) } }));
}

// Atomically spends the token: a link can only ever be used once, even if two
// requests race. Returns the user id, or null if it's unknown/expired/used.
async function consume(token) {
    if (!token || typeof token !== 'string') return null;
    const row = await PasswordReset.findOneAndDelete({ tokenHash: hash(token), expiresAt: { $gt: new Date() } }).exec();
    return row ? row.user : null;
}

// Read-only check for the reset page, so a dead link is reported before the
// person types a new password.
async function isValid(token) {
    if (!token || typeof token !== 'string') return false;
    return !!(await PasswordReset.exists({ tokenHash: hash(token), expiresAt: { $gt: new Date() } }));
}

const removeForUser = (userId) => PasswordReset.deleteMany({ user: userId }).exec();

module.exports = { issue, requestedRecently, consume, isValid, removeForUser, TOKEN_TTL_MS };
