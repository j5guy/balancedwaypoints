// Ends sessions on demand. A session records when its sign-in began (req.session.authAt); every user
// has a `sessionsValidAfter` time, and any session that began before it is ended on its next request.
// So "sign out everywhere", a password reset, or demoting an admin takes effect at once, on every
// device, without needing a list of sessions (the session store here is in memory and can't be searched
// by user). A deleted account is ended the same way.
//
//   revokeSessions(userId)       ends every session for that user (password reset, admin action)
//   revokeSessions(userId, req)  same, but when req is that user's own session it is kept signed in
//                                (the "sign out my other devices" case)
//
// The cutoff is read from the database at most once every few seconds per user (cached), and a revoke in
// this process updates the cache straight away. With more than one instance a revoke can take up to
// CACHE_MS to reach the others.
const User = require('../models/user');

const CACHE_MS = 5000;
const cache = new Map(); // userId -> { cutoff: ms | null (no such user), at }

setInterval(() => {
    const now = Date.now();
    for (const [k, v] of cache) if (now - v.at > CACHE_MS) cache.delete(k);
}, 60 * 1000).unref();

async function cutoffFor(userId) {
    const key = String(userId);
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.cutoff;
    const user = await User.findById(userId).select('sessionsValidAfter').lean();
    const cutoff = user ? (user.sessionsValidAfter ? new Date(user.sessionsValidAfter).getTime() : 0) : null;
    cache.set(key, { cutoff, at: Date.now() });
    return cutoff;
}

async function revokeSessions(userId, req = null) {
    const now = Date.now();
    await User.updateOne({ _id: userId }, { $set: { sessionsValidAfter: new Date(now) } });
    cache.set(String(userId), { cutoff: now, at: now });
    // Keep the caller's own session: stamp it as starting now (not before the cutoff).
    if (req && req.session && String(req.session.userId) === String(userId)) req.session.authAt = now;
}

async function sessionGuard(req, res, next) {
    if (!req.session || !req.session.userId) return next();
    let cutoff;
    try {
        cutoff = await cutoffFor(req.session.userId);
    } catch (err) {
        return next(err);
    }
    if (cutoff !== null && (req.session.authAt || 0) >= cutoff) return next();

    req.session.destroy(() => {
        res.clearCookie('connect.sid');
        if (req.originalUrl.startsWith('/api/')) {
            return res.status(401).json({ error: 'Your session ended. Please sign in again.' });
        }
        res.redirect('/auth/login');
    });
}

module.exports = { sessionGuard, revokeSessions };
