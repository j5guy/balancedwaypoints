// Run with: npm test  (fetch, the license store and the logger are stand-ins; no network).
const test = require('node:test');
const assert = require('node:assert/strict');

// Two mirrors, so fall-through can be seen. Must be set before the config is loaded.
process.env.LICENSE_SERVER_URL = 'https://a.example.com,https://b.example.com';

function stub(relative, exports) {
    const file = require.resolve(relative);
    require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

const store = { cached: null, saved: [], unreachable: 0 };
stub('../services/database/license', {
    getOrCreateInstanceId: async () => 'instance-1',
    getCachedLicense: async () => store.cached,
    saveValidatedLicense: async (license) => { store.saved.push(license); },
    markUnreachable: async () => { store.unreachable += 1; }
});
stub('../utils/logger', { error() {}, warn() {}, info() {} });

const client = require('../services/licensing/client');
const gate = require('../services/licensing/gate');

const html = '<html><body>Sorry, you have been blocked. cf-ray: 123</body></html>';
const json = (data) => JSON.stringify(data);
const reply = (status, body, contentType) => () => new Response(body, { status, headers: contentType ? { 'content-type': contentType } : {} });
const asJson = (status, data) => reply(status, json(data), 'application/json; charset=utf-8');
const asHtml = (status, body = html) => reply(status, body, 'text/html; charset=UTF-8');

// Each entry answers one request, in order; `calls` records the URLs asked.
let calls = [];
function mockFetch(...answers) {
    calls = [];
    globalThis.fetch = async (url) => {
        calls.push(String(url));
        const answer = answers.shift();
        if (!answer) throw new Error('unexpected extra request');
        const result = answer();
        if (result instanceof Error) throw result;
        return result;
    };
}
const realFetch = globalThis.fetch;
test.after(() => { globalThis.fetch = realFetch; });

function reset(cached) {
    store.cached = cached;
    store.saved = [];
    store.unreachable = 0;
}
const ACTIVE = { key: 'KEY-1', type: 'lifetime', status: 'active', email: 'a@example.com', expiresAt: null };

test('isDefinitiveDenial: only the licensing app\'s own JSON 403/404 counts', () => {
    const { isDefinitiveDenial } = client;
    assert.equal(isDefinitiveDenial(404, 'application/json', { valid: false, error: 'Unknown license key' }), true);
    assert.equal(isDefinitiveDenial(403, 'application/json; charset=utf-8', { valid: false }), true);
    assert.equal(isDefinitiveDenial(403, 'text/html', { valid: false }), false, 'HTML is the edge, not the app');
    assert.equal(isDefinitiveDenial(403, 'application/json', {}), false, 'no valid: false');
    assert.equal(isDefinitiveDenial(403, 'application/json', null), false);
    assert.equal(isDefinitiveDenial(403, undefined, { valid: false }), false);
    assert.equal(isDefinitiveDenial(500, 'application/json', { valid: false }), false);
    assert.equal(isDefinitiveDenial(200, 'application/json', { valid: false }), false, '200 is an ordinary answer');
});

test('a 403 HTML page (Cloudflare) or 404 from a misrouted mirror is not an answer: it falls through to the next server', async () => {
    mockFetch(asHtml(403), asJson(200, { valid: true, ...ACTIVE }));
    const result = await client.validateKey('KEY-1', 'instance-1');
    assert.equal(result.key, 'KEY-1');
    assert.deepEqual(calls, ['https://a.example.com/api/validate', 'https://b.example.com/api/validate']);

    mockFetch(asHtml(404, 'Not Found'), asJson(200, { valid: true, ...ACTIVE }));
    assert.equal((await client.validateKey('KEY-1', 'instance-1')).key, 'KEY-1');
});

test('when every server answers with an edge page, the call fails instead of returning an empty answer', async () => {
    mockFetch(asHtml(403), asHtml(403));
    await assert.rejects(client.validateKey('KEY-1', 'instance-1'), /returned 403/);
    mockFetch(asHtml(200), asHtml(200));
    await assert.rejects(client.validateKey('KEY-1', 'instance-1'), /could not read/, 'a 200 challenge page is not an answer either');
    mockFetch(reply(403, '', null), reply(404, '', null));
    await assert.rejects(client.validateKey('KEY-1', 'instance-1'), /returned 404/);
});

test('the licensing app\'s own JSON denial is returned at once, without trying the next server', async () => {
    mockFetch(asJson(404, { valid: false, error: 'Unknown license key' }));
    const result = await client.validateKey('NOPE', 'instance-1');
    assert.deepEqual(result, { valid: false, error: 'Unknown license key' });
    assert.equal(calls.length, 1);
});

test('network errors and 5xx fall through; a JSON 403 without valid:false does not count as a denial', async () => {
    mockFetch(() => new Error('connect ECONNREFUSED'), asJson(200, { valid: true, ...ACTIVE }));
    assert.equal((await client.validateKey('KEY-1', 'i')).key, 'KEY-1');
    mockFetch(asJson(503, { error: 'busy' }), asJson(200, { valid: true, ...ACTIVE }));
    assert.equal((await client.validateKey('KEY-1', 'i')).key, 'KEY-1');
    mockFetch(asJson(403, { error: 'forbidden' }), asJson(403, { error: 'forbidden' }));
    await assert.rejects(client.validateKey('KEY-1', 'i'), /forbidden/);
});

test('revalidate: an HTML 403 keeps the cached license active and is recorded as unreachable', async () => {
    reset({ ...ACTIVE });
    mockFetch(asHtml(403), asHtml(403));
    await gate.revalidate();
    assert.equal(store.unreachable, 1);
    assert.deepEqual(store.saved, [], 'nothing was saved, so the cached active status stands');
});

test('revalidate: an explicit JSON {valid:false} 403 is saved as revoked', async () => {
    reset({ ...ACTIVE });
    mockFetch(asJson(403, { valid: false, error: 'License key is not valid for this app' }));
    await gate.revalidate();
    assert.equal(store.unreachable, 0);
    assert.equal(store.saved.length, 1);
    assert.equal(store.saved[0].status, 'revoked');
    assert.equal(store.saved[0].key, 'KEY-1');
});

test('revalidate: a normal answer is saved, and an answer with no key and no valid:false is not trusted', async () => {
    reset({ ...ACTIVE });
    mockFetch(asJson(200, { valid: true, ...ACTIVE, expiresAt: '2027-01-01T00:00:00.000Z' }));
    await gate.revalidate();
    assert.equal(store.saved.length, 1);
    assert.equal(store.saved[0].status, 'active');

    reset({ ...ACTIVE });
    mockFetch(asJson(200, {}));
    await gate.revalidate();
    assert.deepEqual(store.saved, []);
    assert.equal(store.unreachable, 1);
});

test('revalidate: a revoked license the service reports (200, valid:false, with its key) is saved as the service says', async () => {
    reset({ ...ACTIVE });
    mockFetch(asJson(200, { valid: false, ...ACTIVE, status: 'revoked' }));
    await gate.revalidate();
    assert.equal(store.saved[0].status, 'revoked');
    assert.equal(store.unreachable, 0);
});

test('activate: an HTML 403 is an error for the user, not a "not valid" key', async () => {
    mockFetch(asHtml(403), asHtml(403));
    await assert.rejects(gate.activate('KEY-1'), /returned 403/);
    mockFetch(asJson(404, { valid: false, error: 'Unknown license key' }));
    await assert.rejects(gate.activate('KEY-X'), /Unknown license key/);
});
