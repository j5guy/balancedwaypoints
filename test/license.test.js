const test = require('node:test');
const assert = require('node:assert/strict');
const licenseDb = require('../services/database/license');
const { requireLicense } = require('../middleware/license');
const { hasAddon } = require('../services/licensing/addons');
const business = require('../middleware/business');
const { fakeRes, run, stub } = require('./helpers');

// The license gate and the paid Business add-on.

const active = (extra = {}) => ({ key: 'K', type: 'lifetime', status: 'active', addons: [], ...extra });

test('without an active license every page redirects to /license and the API answers 402', async (t) => {
    for (const doc of [null, { key: null, status: null }, active({ status: 'revoked' }), active({ status: 'expired' })]) {
        stub(t, licenseDb, 'getCachedLicense', async () => doc);
        assert.equal(await run(requireLicense, { path: '/accounts' }), 'redirect:/license');
        assert.equal(await run(requireLicense, { path: '/api/transactions' }), 'status:402');
    }
});

test('the activation screen and its API stay reachable without a license', async (t) => {
    stub(t, licenseDb, 'getCachedLicense', async () => null);
    for (const path of ['/license', '/license/anything', '/api/license', '/api/license/activate', '/api/auth/csrf-token']) {
        assert.equal(await run(requireLicense, { path }), 'next', path);
    }
    assert.equal(await run(requireLicense, { path: '/licenses-other' }), 'redirect:/license');
});

test('an active license lets everything through', async (t) => {
    stub(t, licenseDb, 'getCachedLicense', async () => active());
    assert.equal(await run(requireLicense, { path: '/accounts' }), 'next');
    assert.equal(await run(requireLicense, { path: '/api/transactions' }), 'next');
});

test('Business mode comes with every active license, with or without an add-on on the key', async (t) => {
    stub(t, licenseDb, 'getCachedLicense', async () => active({ addons: ['business'] }));
    assert.equal(await hasAddon('business'), true);
    stub(t, licenseDb, 'getCachedLicense', async () => active());
    assert.equal(await hasAddon('business'), true);
    stub(t, licenseDb, 'getCachedLicense', async () => active({ type: 'admin' }));
    assert.equal(await hasAddon('business'), true);
    // Anything not bundled still needs to be on the key (admin keys have every one).
    stub(t, licenseDb, 'getCachedLicense', async () => active());
    assert.equal(await hasAddon('something-else'), false);
    stub(t, licenseDb, 'getCachedLicense', async () => active({ type: 'admin' }));
    assert.equal(await hasAddon('something-else'), true);
    stub(t, licenseDb, 'getCachedLicense', async () => active({ status: 'revoked', addons: ['business'] }));
    assert.equal(await hasAddon('business'), false);
    stub(t, licenseDb, 'getCachedLicense', async () => null);
    assert.equal(await hasAddon('business'), false);
});

test('Business mode needs both an active license and the person turning it on (off by default)', async (t) => {
    stub(t, licenseDb, 'getCachedLicense', async () => active());
    const on = { session: { businessMode: true } };
    const off = { session: { businessMode: false } };
    for (const [req, available, enabled] of [[on, true, true], [off, true, false]]) {
        const res = fakeRes();
        await business.attachBusiness(req, res, () => {});
        assert.equal(req.businessAvailable, available);
        assert.equal(req.businessEnabled, enabled);
    }
    stub(t, licenseDb, 'getCachedLicense', async () => active({ status: 'revoked' }));
    const req = { session: { businessMode: true } };
    await business.attachBusiness(req, fakeRes(), () => {});
    assert.equal(req.businessEnabled, false, 'switched on but not licensed');
});

test('Business routes refuse when it is not enabled (page 403, API 403)', async () => {
    assert.equal(await run(business.requireBusiness, { businessEnabled: false }), 'status:403');
    assert.equal(await run(business.requireBusiness, { businessEnabled: true }), 'next');
    assert.equal(await run(business.requireApiBusiness, { businessEnabled: false }), 'status:403');
    assert.equal(await run(business.requireApiBusiness, { businessEnabled: true }), 'next');
});
