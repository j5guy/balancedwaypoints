const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';
global.appRoot = global.appRoot || path.join(__dirname, '..');

const User = require('../models/user');
const passwordResetsDb = require('../services/database/passwordResets');
const { sessionGuard } = require('../middleware/sessionGuard');
const controller = require('../controllers/adminController');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// Changing someone's login email usually means the old mailbox is lost. A reset link already mailed there, and the sessions
// carrying the old address, must not survive the change.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

async function world() {
    const admin = await User.create({ email: 'admin@example.test', displayName: 'Admin', isAdmin: true, authSource: 'local', passwordHash: 'x' });
    const person = await User.create({ email: 'old@example.test', displayName: 'Person', authSource: 'local', passwordHash: 'x' });
    return { admin, person };
}

const edit = async (admin, id, body) => {
    const res = fakeRes();
    const req = { params: { id: String(id) }, body, session: { userId: String(admin._id), email: admin.email, displayName: admin.displayName, authAt: Date.now() } };
    await controller.updateUser(req, res);
    return { res, req };
};

test('a reset link mailed to the old address stops working when the email changes', async () => {
    const { admin, person } = await world();
    const token = await passwordResetsDb.issue(person._id, 'self');
    assert.equal(await passwordResetsDb.isValid(token), true, 'sanity: the link works first');

    const { res } = await edit(admin, person._id, { email: 'new@example.test', displayName: 'Person' });

    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(await passwordResetsDb.consume(token), null);
    assert.equal(await passwordResetsDb.isValid(token), false);
});

test('a reset link issued after the change, to the new address, works', async () => {
    const { admin, person } = await world();
    await edit(admin, person._id, { email: 'new@example.test', displayName: 'Person' });

    const token = await passwordResetsDb.issue(person._id, 'self');

    assert.equal(String(await passwordResetsDb.consume(token)), String(person._id));
});

test('the person\'s open sessions end when their email changes', async (t) => {
    const { admin, person } = await world();
    const signedInAt = Date.now() - 1000;
    const guard = async () => {
        let outcome = 'next';
        const req = { session: { userId: String(person._id), authAt: signedInAt, destroy: (cb) => cb() }, originalUrl: '/api/auth/me' };
        const res = { clearCookie() {}, status(code) { outcome = `status:${code}`; return this; }, json() { return this; }, redirect() { outcome = 'redirect'; } };
        await sessionGuard(req, res, () => { outcome = 'next'; });
        return outcome;
    };
    assert.equal(await guard(), 'next', 'sanity: signed in before the change');

    await edit(admin, person._id, { email: 'new@example.test', displayName: 'Person' });

    assert.equal(await guard(), 'status:401');
    assert.ok(t);
});

test('changing only the display name leaves reset links and sessions alone', async () => {
    const { admin, person } = await world();
    const token = await passwordResetsDb.issue(person._id, 'self');

    await edit(admin, person._id, { email: 'old@example.test', displayName: 'Renamed' });

    assert.equal(await passwordResetsDb.isValid(token), true);
    assert.equal((await User.findById(person._id)).sessionsValidAfter ?? null, null);
});

test('an admin changing their own email stays signed in and their session shows the new address', async () => {
    const { admin } = await world();

    const { req } = await edit(admin, admin._id, { email: 'me-new@example.test', displayName: 'Admin Two' });

    assert.equal(req.session.email, 'me-new@example.test');
    assert.equal(req.session.displayName, 'Admin Two');
    const cutoff = (await User.findById(admin._id)).sessionsValidAfter.getTime();
    assert.ok(req.session.authAt >= cutoff, 'the admin\'s own session is stamped past the cutoff');
});

test('an email that another account has, or a missing account, changes nothing', async () => {
    const { admin, person } = await world();
    const token = await passwordResetsDb.issue(person._id, 'self');

    const clash = await edit(admin, person._id, { email: 'admin@example.test', displayName: 'Person' });
    assert.equal(clash.res.statusCode, 409);
    assert.equal(await passwordResetsDb.isValid(token), true);

    const missing = await edit(admin, '000000000000000000000001', { email: 'x@example.test', displayName: 'X' });
    assert.equal(missing.res.statusCode, 404);
});
