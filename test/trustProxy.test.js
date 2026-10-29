const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const proxyaddr = require('proxy-addr');
const { parseTrustProxy, DEFAULT_TRUSTED } = require('../utils/trustProxy');
const { supportFormLimiter } = require('../middleware/rateLimit');

// Whose X-Forwarded-For Balanced believes (TRUST_PROXY), and the Help / Leave a comment send limit.

// The address Express would report for a request from `peer` carrying `forwardedFor`.
function clientIp(setting, peer, forwardedFor) {
    const app = express();
    app.set('trust proxy', setting);
    const req = { connection: { remoteAddress: peer }, socket: { remoteAddress: peer }, headers: forwardedFor ? { 'x-forwarded-for': forwardedFor } : {} };
    return proxyaddr(req, app.get('trust proxy fn'));
}

test('TRUST_PROXY is read as a count, true, false, a list, or the private-network default', () => {
    assert.deepEqual(parseTrustProxy(undefined), { value: DEFAULT_TRUSTED, explicit: false });
    assert.deepEqual(parseTrustProxy('  '), { value: DEFAULT_TRUSTED, explicit: false });
    assert.deepEqual(parseTrustProxy('1'), { value: 1, explicit: true });
    assert.deepEqual(parseTrustProxy('0'), { value: 0, explicit: true });
    assert.deepEqual(parseTrustProxy('true'), { value: true, explicit: true });
    assert.deepEqual(parseTrustProxy('FALSE'), { value: false, explicit: true });
    assert.deepEqual(parseTrustProxy('loopback, 10.0.0.0/8'), { value: 'loopback, 10.0.0.0/8', explicit: true });
});

test('by default a visitor reaching the app directly cannot fake their address', () => {
    const setting = parseTrustProxy('').value;
    assert.equal(clientIp(setting, '203.0.113.9', '1.2.3.4'), '203.0.113.9');
    assert.equal(clientIp(setting, '203.0.113.9', '1.2.3.4, 5.6.7.8'), '203.0.113.9');
});

test('by default a proxy on the same host, a LAN or the Docker network is still believed', () => {
    const setting = parseTrustProxy('').value;
    for (const peer of ['127.0.0.1', '::1', '10.1.2.3', '172.18.0.2', '192.168.1.5']) {
        assert.equal(clientIp(setting, peer, '198.51.100.7'), '198.51.100.7', peer);
    }
    assert.equal(clientIp(setting, '172.18.0.2'), '172.18.0.2');
    // A made-up entry sent by the visitor in front of what the proxy appended is not the one used.
    assert.equal(clientIp(setting, '127.0.0.1', '9.9.9.9, 198.51.100.7'), '198.51.100.7');
});

test('TRUST_PROXY=1 believes one proxy wherever it is, and true keeps the old behavior', () => {
    assert.equal(clientIp(1, '203.0.113.9', '198.51.100.7'), '198.51.100.7');
    assert.equal(clientIp(true, '203.0.113.9', '1.2.3.4, 198.51.100.7'), '1.2.3.4');
});

async function formApp() {
    const app = express();
    app.use(express.urlencoded({ extended: false }));
    app.post('/', supportFormLimiter((req, res) => res.status(429).send('limited')), (req, res) => res.send('sent'));
    const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const post = (body) => fetch(`http://127.0.0.1:${server.address().port}/`, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body)
    });
    return { post, close: () => new Promise((resolve) => server.close(resolve)) };
}

test('the help and comment forms allow five sends per address, then answer 429', async () => {
    const { post, close } = await formApp();
    try {
        const statuses = [];
        for (let i = 0; i < 7; i++) statuses.push((await post({ message: 'hi' })).status);
        assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429, 429]);
    } finally { await close(); }
});

test('a honeypot hit does not use up the allowance', async () => {
    const { post, close } = await formApp();
    try {
        for (let i = 0; i < 12; i++) assert.equal((await post({ message: 'spam', website: 'http://x.example' })).status, 200);
        assert.equal((await post({ message: 'real' })).status, 200);
    } finally { await close(); }
});
