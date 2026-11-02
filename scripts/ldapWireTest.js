// Wire-level check of services/ldapDirectory.js: a tiny in-memory LDAP server and the real ldapts client talking over a real socket.
// The unit tests (test/ldapDirectory.test.js) fake the client; this one proves the code against actual LDAP messages. It caught that
// ldapts starts a TLS handshake whenever it is given tlsOptions, even for ldap://.
//
// The test server is ldapjs, which is no longer a dependency of the app (it is decommissioned upstream), so install it on the side:
//     npm install --no-save ldapjs@3.0.7
//     node scripts/ldapWireTest.js
// Not part of npm test. One check cannot pass here: a UPN-style service account name (svc@corp) is rejected as a DN by this test
// server; Active Directory accepts it. The same file is used by the other Waypoints apps.
const assert = require('node:assert/strict');
const ldap = require('ldapjs');
const { authenticate, testConnection } = require('../services/ldapDirectory');

const BASE = 'dc=example,dc=test';
const PEOPLE = 'ou=people,' + BASE;
const SVC = 'cn=svc,' + BASE;
const users = {
    ['cn=Fry,' + PEOPLE]: { password: 'fry-pass', attrs: { objectClass: 'person', sAMAccountName: 'fry', cn: 'Philip Fry', mail: 'fry@example.test' } },
    ['cn=Leela,' + PEOPLE]: { password: 'leela-pass', attrs: { objectClass: 'person', sAMAccountName: 'leela', cn: 'Turanga Leela' } },
    ['cn=Twin A,' + PEOPLE]: { password: 'x', attrs: { objectClass: 'person', sAMAccountName: 'twin', cn: 'Twin A' } },
    ['cn=Twin B,' + PEOPLE]: { password: 'x', attrs: { objectClass: 'person', sAMAccountName: 'twin', cn: 'Twin B' } }
};
const passwords = { [SVC]: 'svc-pass' };
Object.entries(users).forEach(([dn, u]) => { passwords[dn] = u.password; });

const server = ldap.createServer();
server.on('error', (e) => { console.log('   SERVER PARSER ERROR during:', global.CURRENT, '|', e.jse_cause && e.jse_cause.message); });
server.bind('', (req, res, next) => {
    const dn = req.dn.toString();
    const given = req.credentials;
    // like most directories, an empty-password bind would be "anonymous success" -- the code under test must never send one
    if (given === '') { res.end(); return next(); }
    if (passwords[dn] !== undefined && passwords[dn] === given) { res.end(); return next(); }
    return next(new ldap.InvalidCredentialsError());
});
server.search('', (req, res, next) => {
    const base = req.dn.toString();
    if (base !== PEOPLE && base !== BASE) return next(new ldap.NoSuchObjectError(base));
    server.lastFilter = req.filter.toString();
    for (const [dn, u] of Object.entries(users)) {
        const entry = { dn, attributes: u.attrs };
        if (dn.endsWith(base) && req.filter.matches(u.attrs)) res.send(entry);
    }
    res.end();
    return next();
});

(async () => {
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const url = 'ldap://127.0.0.1:' + server.address().port;
    const cfg = { url, bindDN: SVC, bindPassword: 'svc-pass', searchBase: PEOPLE, searchFilter: '(sAMAccountName={{username}})', tlsVerify: true };
    const results = [];
    const check = async (name, fn) => { global.CURRENT = name; try { await fn(); results.push('ok   ' + name); } catch (e) { results.push('FAIL ' + name + ': ' + e.message); process.exitCode = 1; } };

    await check('valid sign-in returns the entry with dn and attributes', async () => {
        const r = await authenticate({ username: 'fry', password: 'fry-pass' }, cfg);
        assert.equal(r.ok, true);
        assert.equal(r.entry.dn.toLowerCase(), ('cn=Fry,' + PEOPLE).toLowerCase());
        assert.equal(r.entry.sAMAccountName, 'fry');
        assert.equal(r.entry.cn, 'Philip Fry');
    });
    await check('wrong password is a refusal', async () => {
        assert.deepEqual(await authenticate({ username: 'fry', password: 'nope' }, cfg), { ok: false, reason: 'invalid-credentials' });
    });
    await check('unknown user is a refusal', async () => {
        assert.deepEqual(await authenticate({ username: 'zoidberg', password: 'x' }, cfg), { ok: false, reason: 'no-user' });
    });
    await check('injection attempt matches nobody and the server saw it escaped', async () => {
        const r = await authenticate({ username: '*)(sAMAccountName=*', password: 'x' }, cfg);
        assert.deepEqual(r, { ok: false, reason: 'no-user' });
        assert.ok(!/\(sAMAccountName=\*\)/.test(server.lastFilter), 'server filter: ' + server.lastFilter);
    });
    await check('a bare * does not become a wildcard', async () => {
        assert.deepEqual(await authenticate({ username: '*', password: 'x' }, cfg), { ok: false, reason: 'no-user' });
    });
    await check('empty password never binds', async () => {
        assert.deepEqual(await authenticate({ username: 'fry', password: '' }, cfg), { ok: false, reason: 'missing' });
    });
    await check('two entries for one name is an error', async () => {
        await assert.rejects(authenticate({ username: 'twin', password: 'x' }, cfg), /unexpected number of matches \(2\)/);
    });
    await check('wrong service password is a ServiceAccountError, not a wrong user password', async () => {
        await assert.rejects(authenticate({ username: 'fry', password: 'fry-pass' }, { ...cfg, bindPassword: 'wrong' }), (e) => e.name === 'ServiceAccountError');
    });
    await check('missing search base is reported', async () => {
        assert.deepEqual(await authenticate({ username: 'fry', password: 'fry-pass' }, { ...cfg, searchBase: 'ou=nowhere,' + BASE }), { ok: false, reason: 'bad-search-base' });
    });
    await check('server that is not listening is an error with a code', async () => {
        await assert.rejects(authenticate({ username: 'fry', password: 'fry-pass' }, { ...cfg, url: 'ldap://127.0.0.1:1' }), (e) => { results.push('     (code: ' + e.code + ', message: ' + e.message + ')'); return true; });
    });
    await check('UPN-style service account name is passed through (strictDN off)', async () => {
        const upnServer = { ...cfg, bindDN: 'svc@example.test' };
        passwords['svc@example.test'] = 'svc-pass';
        assert.equal((await authenticate({ username: 'leela', password: 'leela-pass' }, upnServer)).ok, true);
    });
    await check('test connection: all good', async () => {
        const r = await testConnection(cfg); assert.equal(r.ok, true, r.message);
    });
    await check('test connection: wrong service password', async () => {
        const r = await testConnection({ ...cfg, bindPassword: 'bad' }); assert.equal(r.ok, false); assert.match(r.message, /^The service account could not sign in/);
    });
    await check('test connection: unreachable', async () => {
        const r = await testConnection({ ...cfg, url: 'ldap://127.0.0.1:1' }); assert.equal(r.ok, false); assert.match(r.message, /^Could not connect/);
    });
    await check('test connection: bad search base', async () => {
        const r = await testConnection({ ...cfg, searchBase: 'ou=nowhere,' + BASE }); assert.equal(r.ok, false); assert.match(r.message, /search base was not found/);
    });
    await check('test connection: search base is the root of the data', async () => {
        const r = await testConnection({ ...cfg, searchBase: PEOPLE }); assert.equal(r.ok, true, r.message);
    });
    console.log(results.join('\n'));
    server.close();
    setTimeout(() => process.exit(process.exitCode || 0), 200);
})();
