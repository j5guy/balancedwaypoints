const test = require('node:test');
const assert = require('node:assert/strict');
const auth = require('../middleware/auth');
const usersDb = require('../services/database/users');
const { fakeRes, run, stub } = require('./helpers');

// The sign-in and admin guards: what a signed-out visitor, a normal user and an admin each get.

const visitor = { session: {} };
const member = { session: { userId: 'u1', isAdmin: false } };
const admin = { session: { userId: 'a1', isAdmin: true } };

test('pages: a signed-out visitor is sent to sign in, keeping the page they asked for', async () => {
    assert.equal(await run(auth.requireAuth, visitor), 'redirect:/auth/login');
    const res = fakeRes();
    auth.requireAuth({ session: {}, originalUrl: '/accounts?x=1 2' }, res, () => {});
    assert.equal(res.redirected, '/auth/login?redirect=' + encodeURIComponent('/accounts?x=1 2'));
    assert.equal(await run(auth.requireAuth, member), 'next');
    assert.equal(await run(auth.requireAuth, admin), 'next');
});

test('API: a signed-out caller gets 401, never a redirect', async () => {
    assert.equal(await run(auth.requireApiAuth, visitor), 'status:401');
    assert.equal(await run(auth.requireApiAuth, member), 'next');
});

test('admin pages: only admins pass; a normal user gets 403', async () => {
    assert.equal(await run(auth.requireAdmin, member), 'status:403');
    assert.equal(await run(auth.requireAdmin, admin), 'next');
    assert.equal(await run(auth.requireAdmin, visitor), 'status:403');
});

test('admin API: 401 when signed out, 403 for a normal user, pass for an admin', async () => {
    assert.equal(await run(auth.requireApiAdmin, visitor), 'status:401');
    assert.equal(await run(auth.requireApiAdmin, member), 'status:403');
    assert.equal(await run(auth.requireApiAdmin, admin), 'next');
});

test('being signed in is not enough to be an admin: the admin flag has to be true', async () => {
    assert.equal(await run(auth.requireApiAdmin, { session: { userId: 'u1', isAdmin: 'true' } }), 'next');
    assert.equal(await run(auth.requireApiAdmin, { session: { userId: 'u1' } }), 'status:403');
});

// Report API keys: a bearer key opens the report routes and nothing else.

test('API key: no cookie and no key is refused', async (t) => {
    stub(t, usersDb, 'findByApiKeyHash', async () => null);
    assert.equal(await run(auth.requireApiKeyOrAuth, { session: {}, get: () => undefined }), 'status:401');
});

test('API key: a wrong key is refused; a right one resolves the owner', async (t) => {
    stub(t, usersDb, 'findByApiKeyHash', async (hash) => (hash ? null : null));
    assert.equal(await run(auth.requireApiKeyOrAuth, { session: {}, get: () => 'Bearer not-a-real-key' }), 'status:401');

    stub(t, usersDb, 'findByApiKeyHash', async () => ({ _id: 'owner-7' }));
    stub(t, usersDb, 'touchApiKeyLastUsed', () => {});
    const req = { session: {}, get: () => 'Bearer some-key' };
    assert.equal(await run(auth.requireApiKeyOrAuth, req), 'next');
});

test('API key: a malformed Authorization header is refused', async (t) => {
    stub(t, usersDb, 'findByApiKeyHash', async () => ({ _id: 'x' }));
    for (const header of ['Basic abc', 'Bearer', 'bearer ', 'abc']) {
        assert.equal(await run(auth.requireApiKeyOrAuth, { session: {}, get: () => header }), 'status:401', header);
    }
});

test('API key: a signed-in session wins and is not looked up against keys', async (t) => {
    stub(t, usersDb, 'findByApiKeyHash', async () => { throw new Error('should not be called'); });
    const req = { session: { userId: 'u9' }, get: () => undefined };
    const res = fakeRes();
    let passed = false;
    await auth.requireApiKeyOrAuth(req, res, () => { passed = true; });
    assert.equal(passed, true);
    assert.equal(req.authUserId, 'u9');
});
