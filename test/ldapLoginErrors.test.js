const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';

const ldapDirectory = require('../services/ldapDirectory');
const settingsDb = require('../services/database/settings');
const loginThrottle = require('../middleware/loginThrottle');
const controller = require('../controllers/authController');
const { fakeRes, stub } = require('./helpers');

// When the directory or its setup is at fault, the person must not be told their password is wrong or be slowed down for
// it: that is a 503, it is logged for the administrator, and it does not count as a failed sign-in. A real refusal
// (no such user, wrong password) is still a 401 and still counts.

const CONFIG = { enabled: true, url: 'ldap://dir.example.test', bindDN: 'cn=svc', bindPassword: 'x', searchBase: 'dc=example', searchFilter: '(uid={{username}})' };

let failures;
beforeEach(() => { failures = []; });

function setup(t, authenticate) {
    stub(t, settingsDb, 'getLdapSettings', async () => CONFIG);
    stub(t, ldapDirectory, 'authenticate', authenticate);
    const realFail = loginThrottle.fail;
    stub(t, loginThrottle, 'fail', (scope, name) => { failures.push([scope, name]); return realFail.call(loginThrottle, scope, name); });
    // A fresh name per test, so the real throttle's memory of earlier tests can't block this one.
    return `user-${Math.random().toString(36).slice(2)}`;
}

const login = async (username) => {
    const res = fakeRes();
    await controller.loginLdap({ body: { username, password: 'secret' }, ip: '127.0.0.1', session: {} }, res);
    return res;
};

const serviceAccountError = () => new ldapDirectory.ServiceAccountError('The service account could not sign in to the directory: Invalid credentials', new Error('49'));

test('a service account that cannot sign in is a 503 and not a failed sign-in', async (t) => {
    const username = setup(t, async () => { throw serviceAccountError(); });
    const res = await login(username);
    assert.equal(res.statusCode, 503);
    assert.match(res.body.error, /Log in with your email/);
    assert.deepEqual(failures, []);
});

test('a directory that is down or times out is a 503 and not a failed sign-in', async (t) => {
    for (const message of ['connect ECONNREFUSED 10.0.0.5:389', 'Timed out waiting for the directory', 'getaddrinfo ENOTFOUND dir.example.test']) {
        const username = setup(t, async () => { throw new Error(message); });
        const res = await login(username);
        assert.equal(res.statusCode, 503, message);
        assert.doesNotMatch(res.body.error, /Invalid username or password/);
    }
    assert.deepEqual(failures, []);
});

test('an ambiguous search and missing settings are 503s too', async (t) => {
    for (const message of ['unexpected number of matches (2) for "alex" username', 'LDAP sign-in is not fully configured (URL, search base and search filter are needed)']) {
        const username = setup(t, async () => { throw new Error(message); });
        assert.equal((await login(username)).statusCode, 503, message);
    }
    assert.deepEqual(failures, []);
});

test('a search base that does not exist is a 503: no password can ever work', async (t) => {
    const username = setup(t, async () => ({ ok: false, reason: 'bad-search-base' }));
    const res = await login(username);
    assert.equal(res.statusCode, 503);
    assert.deepEqual(failures, []);
});

test('an untrusted directory certificate still has its own message', async (t) => {
    const username = setup(t, async () => { throw new Error('self-signed certificate'); });
    const res = await login(username);
    assert.equal(res.statusCode, 503);
    assert.match(res.body.error, /certificate/);
    assert.deepEqual(failures, []);
});

test('a wrong password or unknown user is still a 401 and still counts as a failure', async (t) => {
    for (const reason of ['invalid-credentials', 'no-user']) {
        const username = setup(t, async () => ({ ok: false, reason }));
        const res = await login(username);
        assert.equal(res.statusCode, 401, reason);
        assert.equal(res.body.error, 'Invalid username or password');
        assert.deepEqual(failures.pop(), ['ldap', username]);
    }
});

test('an outage does not slow down a person who then types their password correctly', async (t) => {
    const username = setup(t, async () => { throw new Error('connect ECONNREFUSED'); });
    for (let i = 0; i < 8; i++) assert.equal((await login(username)).statusCode, 503);

    // The directory is back and the password is wrong once: the first real failure carries no delay from the outage.
    const again = setup(t, async () => ({ ok: false, reason: 'invalid-credentials' }));
    assert.equal((await login(username)).statusCode, 401);
    assert.equal(loginThrottle.check('ldap', username).blocked, false);
    assert.ok(again);
});
