const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';
// Read when the config and the controller load.
const OPERATOR = 'operator@example.test';
process.env.ADMIN_EMAIL = OPERATOR;
delete process.env.DISABLE_SIGNUP;

const User = require('../models/user');
const ldapDirectory = require('../services/ldapDirectory');
const settingsDb = require('../services/database/settings');
const { provisionUser } = require('../services/auth/provisionUser');
const createInitialAdmin = require('../services/bootstrap/createInitialAdmin');
const controller = require('../controllers/authController');
const { fakeRes, stub } = require('./helpers');
const db = require('./dbHelpers');

// ADMIN_EMAIL on a sign-up never proves the address is yours, so it only counts while nobody is an administrator; an
// administrator's deliberate demotion survives a restart; and two sign-ups on an empty install can't both be the first.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(db.reset);

const session = () => ({ regenerate: (cb) => cb(), save: (cb) => cb() });

async function signup(email, extra = {}) {
    const res = fakeRes();
    await controller.signup({ body: { email, password: 'a-long-password', ...extra }, session: session(), ip: '127.0.0.1' }, res);
    return res;
}

const adminCount = () => User.countDocuments({ isAdmin: true });
const makeAdmin = (email = 'boss@example.test') => User.create({ email, displayName: 'Boss', isAdmin: true, authSource: 'local', passwordHash: 'x' });

test('the first account on an empty install is the administrator', async () => {
    const res = await signup('first@example.test');
    assert.equal(res.statusCode, 201, JSON.stringify(res.body));
    assert.equal(res.body.isAdmin, true);
});

test('signing up with ADMIN_EMAIL when an administrator exists is an ordinary account', async () => {
    await makeAdmin();

    const res = await signup(OPERATOR);

    assert.equal(res.statusCode, 201, JSON.stringify(res.body));
    assert.equal(res.body.isAdmin, false);
    assert.equal(await adminCount(), 1);
});

test('after the administrator\'s email changes, the old address cannot be claimed for admin', async () => {
    const admin = await makeAdmin(OPERATOR);
    await User.updateOne({ _id: admin._id }, { email: 'new-address@example.test' });

    const res = await signup(OPERATOR);

    assert.equal(res.body.isAdmin, false);
    assert.equal(await adminCount(), 1);
});

test('with users but no administrator at all, signing up with ADMIN_EMAIL is the way back in', async () => {
    await User.create({ email: 'someone@example.test', displayName: 'S', isAdmin: false, authSource: 'local', passwordHash: 'x' });

    const res = await signup(OPERATOR);

    assert.equal(res.body.isAdmin, true);
});

test('other addresses never become administrators once the install has users', async () => {
    await makeAdmin();
    assert.equal((await signup('random@example.test')).body.isAdmin, false);
});

test('two sign-ups racing on an empty install produce one administrator', async () => {
    const results = await Promise.all([signup('a@example.test'), signup('b@example.test'), signup('c@example.test')]);

    assert.deepEqual(results.map((r) => r.statusCode), [201, 201, 201]);
    assert.equal(results.filter((r) => r.body.isAdmin).length, 1);
    assert.equal(await adminCount(), 1);
    assert.equal(await User.countDocuments({ firstUserClaim: true }), 1);
});

test('with sign-up closed, a racing first sign-up lets exactly one account in', async () => {
    const results = await Promise.all(['a', 'b', 'c', 'd'].map((n) => provisionUser(
        { email: `${n}@example.test`, displayName: n, passwordHash: 'x' },
        { refuseIfSignupClosed: true }
    )));

    assert.equal(results.filter((r) => r.user).length, 1);
    assert.equal(results.filter((r) => r.closed).length, 3);
    assert.equal(await User.countDocuments({}), 1);
    assert.equal(await adminCount(), 1);
});

test('a second sign-up with the same email is a 409, not an error', async () => {
    await signup('same@example.test');
    const again = await signup('same@example.test');
    assert.equal(again.statusCode, 409);
});

test('the first-user slot is free again once that account is gone', async () => {
    const first = await signup('first@example.test');
    assert.equal(first.body.isAdmin, true);
    await User.deleteMany({});

    const next = await signup('next@example.test');

    assert.equal(next.body.isAdmin, true);
});

// --- directory sign-in ---

const LDAP = { enabled: true, url: 'ldap://dir.example.test', bindDN: 'cn=svc', bindPassword: 'x', searchBase: 'dc=example', searchFilter: '(uid={{username}})' };

async function ldapLogin(t, username, mail) {
    stub(t, settingsDb, 'getLdapSettings', async () => LDAP);
    stub(t, ldapDirectory, 'authenticate', async () => ({ ok: true, entry: { dn: `uid=${username}`, mail, cn: username } }));
    const res = fakeRes();
    await controller.loginLdap({ body: { username, password: 'secret' }, session: session(), ip: '127.0.0.1' }, res);
    return res;
}

test('a directory account whose mail is ADMIN_EMAIL is not an administrator when one already exists', async (t) => {
    await makeAdmin();

    const res = await ldapLogin(t, 'someone', OPERATOR);

    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(res.body.isAdmin, false);
    assert.equal(await adminCount(), 1);
});

test('the first directory account on an empty install is the administrator', async (t) => {
    const res = await ldapLogin(t, 'first', 'first@example.test');
    assert.equal(res.body.isAdmin, true);
});

// --- the start-up bootstrap ---

function withBootstrapEnv(t) {
    const before = { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD };
    process.env.ADMIN_EMAIL = OPERATOR;
    process.env.ADMIN_PASSWORD = 'bootstrap-password';
    t.after(() => {
        process.env.ADMIN_EMAIL = before.email;
        if (before.password === undefined) delete process.env.ADMIN_PASSWORD; else process.env.ADMIN_PASSWORD = before.password;
    });
}

test('an ADMIN_EMAIL account that was demoted stays demoted when another administrator exists', async (t) => {
    withBootstrapEnv(t);
    await makeAdmin();
    const demoted = await User.create({ email: OPERATOR, displayName: 'Op', isAdmin: false, authSource: 'local', passwordHash: 'x' });

    await createInitialAdmin();
    await createInitialAdmin();

    assert.equal((await User.findById(demoted._id)).isAdmin, false);
});

test('an ADMIN_EMAIL account is promoted only when nobody at all is an administrator', async (t) => {
    withBootstrapEnv(t);
    const account = await User.create({ email: OPERATOR, displayName: 'Op', isAdmin: false, authSource: 'local', passwordHash: 'x' });

    await createInitialAdmin();

    assert.equal((await User.findById(account._id)).isAdmin, true);
});

test('the bootstrap still creates the ADMIN_EMAIL administrator when it is missing', async (t) => {
    withBootstrapEnv(t);

    await createInitialAdmin();

    const created = await User.findOne({ email: OPERATOR });
    assert.ok(created);
    assert.equal(created.isAdmin, true);
});
