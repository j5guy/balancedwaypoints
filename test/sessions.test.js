const test = require('node:test');
const assert = require('node:assert/strict');
const User = require('../models/user');
const { sessionGuard, revokeSessions } = require('../middleware/sessionGuard');
const loginThrottle = require('../middleware/loginThrottle');
const { fakeRes, stub } = require('./helpers');

// Ending sessions, and the growing delay after wrong passwords.

// User.findById(id).select(...).lean() resolves to the stored cutoff for that user.
function users(t, byId) {
    stub(t, User, 'findById', (id) => ({ select: () => ({ lean: async () => byId[id] || null }) }));
    stub(t, User, 'updateOne', async () => ({}));
}

async function guard(req) {
    const res = fakeRes();
    res.clearCookie = () => {};
    let nexted = false;
    const session = { ...req.session, destroy(cb) { this.destroyed = true; cb(); } };
    await sessionGuard({ originalUrl: '/accounts', ...req, session }, res, () => { nexted = true; });
    return { nexted, res, session };
}

test('a visitor with no session is passed on (the sign-in guards deal with them)', async () => {
    assert.equal((await guard({ session: {} })).nexted, true);
});

test('a session that began after the cutoff keeps working', async (t) => {
    users(t, { 'sg-1': { sessionsValidAfter: new Date(1000) } });
    assert.equal((await guard({ session: { userId: 'sg-1', authAt: 2000 } })).nexted, true);
});

test('a session older than the cutoff is ended: pages redirect to sign in, the API gets 401', async (t) => {
    users(t, { 'sg-2': { sessionsValidAfter: new Date(5000) } });
    const page = await guard({ session: { userId: 'sg-2', authAt: 1000 } });
    assert.equal(page.nexted, false);
    assert.equal(page.session.destroyed, true);
    assert.equal(page.res.redirected, '/auth/login');
    const api = await guard({ session: { userId: 'sg-2', authAt: 1000 }, originalUrl: '/api/accounts' });
    assert.equal(api.res.statusCode, 401);
});

test('a session with no sign-in time is ended once a cutoff exists, and fine before one', async (t) => {
    users(t, { 'sg-3': { sessionsValidAfter: new Date(5000) }, 'sg-4': {} });
    assert.equal((await guard({ session: { userId: 'sg-3' } })).nexted, false);
    assert.equal((await guard({ session: { userId: 'sg-4' } })).nexted, true);
});

test('a deleted account ends its sessions', async (t) => {
    users(t, {});
    assert.equal((await guard({ session: { userId: 'sg-gone', authAt: 9e12 } })).nexted, false);
});

test('revoking keeps the caller\'s own session and ends the others', async (t) => {
    users(t, { 'sg-5': { sessionsValidAfter: null } });
    const mine = { session: { userId: 'sg-5', authAt: 1 } };
    await revokeSessions('sg-5', mine);
    assert.ok(mine.session.authAt > 1, 'own session re-stamped');
    users(t, { 'sg-5': { sessionsValidAfter: new Date(mine.session.authAt) } });
    assert.equal((await guard({ session: { userId: 'sg-5', authAt: mine.session.authAt } })).nexted, true);
    assert.equal((await guard({ session: { userId: 'sg-5', authAt: 1 } })).nexted, false);
});

test('five wrong passwords are free, the sixth waits 30 seconds, then it doubles up to 15 minutes', () => {
    const now = 1_000_000;
    const name = 'throttle-a@example.com';
    for (let i = 1; i <= 5; i += 1) assert.equal(loginThrottle.fail('local', name, now).delayMs, 0, `failure ${i}`);
    assert.equal(loginThrottle.check('local', name, now).blocked, false);
    const waits = [30, 60, 120, 240, 480, 900, 900].map(s => s * 1000);
    for (const expected of waits) assert.equal(loginThrottle.fail('local', name, now).delayMs, expected);
});

test('a blocked name is refused until the wait is over, and a correct password clears it', () => {
    const now = 5_000_000;
    const name = 'throttle-b@example.com';
    for (let i = 0; i < 6; i += 1) loginThrottle.fail('local', name, now);
    const blocked = loginThrottle.check('local', name, now + 10_000);
    assert.equal(blocked.blocked, true);
    assert.equal(blocked.retryAfterSec, 20);
    assert.equal(loginThrottle.check('local', name, now + 31_000).blocked, false);
    loginThrottle.succeed('local', name);
    assert.equal(loginThrottle.fail('local', name, now + 40_000).delayMs, 0);
});

test('names are tracked as typed (case and spaces ignored), per method, whether or not the account exists', () => {
    const now = 20_000_000;
    for (let i = 0; i < 6; i += 1) loginThrottle.fail('local', '  Nobody-Here@Example.com ', now);
    assert.equal(loginThrottle.check('local', 'nobody-here@example.com', now).blocked, true);
    assert.equal(loginThrottle.check('ldap', 'nobody-here@example.com', now).blocked, false);
});
