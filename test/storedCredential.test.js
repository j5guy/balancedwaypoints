const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

global.appRoot = global.appRoot || require('path').join(__dirname, '..');
process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';
// Lets the fake mail hosts below through the public-address check; the TLS test switches it off for itself.
process.env.ALLOW_PRIVATE_OUTBOUND = 'true';

// The controllers take these at load time, so the fakes go in first.
const attempts = { smtp: [], mail: [], ldap: [] };
require('../services/mail/userMailer').testUserSmtp = async (cfg) => { attempts.smtp.push(cfg); return { ok: true }; };
require('../config/ldapAuth').testBind = async (cfg) => { attempts.ldap.push(cfg); return { ok: true }; };
const systemMailer = require('../services/mail/systemMailer');
systemMailer.sendTest = async (cfg) => { attempts.mail.push(cfg); return { ok: true }; };

const User = require('../models/user');
const accountController = require('../controllers/accountController');
const adminController = require('../controllers/adminController');
const settingsDb = require('../services/database/settings');
const { encrypt, decrypt } = require('../utils/secretCrypto');
const { buildTransporterOptions } = require('../services/mail/userMailer');
const { sameSmtpServer, sameLdapServer, DIFFERENT_SERVER, DIFFERENT_LDAP_SERVER } = require('../utils/storedCredential');
const { fakeRes } = require('./helpers');
const db = require('./dbHelpers');

// A saved mail or LDAP password is only ever sent to the server it was saved for: changing the host, port, TLS mode
// or user (or, for LDAP, the address or bind DN) without typing the password again is a 400 and makes no connection.

before(db.connect, { timeout: db.CONNECT_TIMEOUT_MS });
after(db.disconnect);
beforeEach(async () => {
    await db.reset();
    attempts.smtp.length = 0;
    attempts.mail.length = 0;
    attempts.ldap.length = 0;
});

const call = async (fn, userId, body) => {
    const res = fakeRes();
    await fn({ body, session: { userId: String(userId) } }, res);
    return res;
};

async function userWithSmtp(extra = {}) {
    const id = db.newOwner();
    const { iv, ciphertext } = encrypt('real-mail-password', id);
    await User.collection.insertOne({
        _id: id, email: `u${id}@example.test`, displayName: 'Tester',
        smtp: { host: 'smtp.example.com', port: 587, secure: false, user: 'me@example.com', from: null, passIv: iv, passCiphertext: ciphertext, ...extra }
    });
    return id;
}

const SAME = { host: 'smtp.example.com', port: 587, secure: false, user: 'me@example.com' };

test('the same mail server is recognized through defaults and letter case', () => {
    const stored = { host: 'smtp.example.com', port: 587, secure: null, user: 'me@example.com' };
    assert.equal(sameSmtpServer(stored, { host: ' SMTP.Example.com ', port: '', secure: false, user: 'me@example.com' }), true);
    assert.equal(sameSmtpServer({ ...stored, port: 465, secure: null }, { ...stored, port: 465, secure: true }), true);
    for (const change of [{ host: 'smtp.attacker.test' }, { port: 2525 }, { secure: true }, { user: 'other@example.com' }]) {
        assert.equal(sameSmtpServer(stored, { ...stored, secure: false, ...change }), false, JSON.stringify(change));
    }
    assert.equal(sameLdapServer({ url: 'ldaps://ldap.example.com', bindDN: 'cn=svc, dc=x' }, { url: 'LDAPS://ldap.example.com/', bindDN: 'cn=svc,dc=x' }), true);
    assert.equal(sameLdapServer({ url: 'ldaps://ldap.example.com', bindDN: 'cn=svc' }, { url: 'ldaps://evil.test', bindDN: 'cn=svc' }), false);
    assert.equal(sameLdapServer({ url: 'ldaps://ldap.example.com', bindDN: 'cn=svc' }, { url: 'ldaps://ldap.example.com', bindDN: 'cn=admin' }), false);
});

test('My Account test: a changed server without the password is refused and never contacted', async () => {
    const id = await userWithSmtp();
    for (const change of [{ host: 'attacker.example' }, { port: 2525 }, { secure: true }, { user: 'someone-else@example.com' }]) {
        const res = await call(accountController.testSmtp, id, { ...SAME, ...change });
        assert.equal(res.statusCode, 400, JSON.stringify(change));
        assert.equal(res.body.error, DIFFERENT_SERVER);
    }
    assert.equal(attempts.smtp.length, 0);
});

test('My Account test: an unchanged server may use the saved password', async () => {
    const id = await userWithSmtp();
    for (const body of [SAME, { ...SAME, host: 'SMTP.example.com' }, { ...SAME, secure: undefined }]) {
        const res = await call(accountController.testSmtp, id, body);
        assert.equal(res.statusCode, 200);
    }
    assert.equal(attempts.smtp.length, 3);
    assert.ok(attempts.smtp.every((cfg) => cfg.pass === 'real-mail-password'));
});

test('My Account test: a changed server with the password typed again is allowed and uses that password', async () => {
    const id = await userWithSmtp();
    const res = await call(accountController.testSmtp, id, { ...SAME, host: 'other.example.com', pass: 'typed-now' });
    assert.equal(res.statusCode, 200);
    assert.equal(attempts.smtp[0].pass, 'typed-now');
    assert.equal(attempts.smtp[0].host, 'other.example.com');
});

test('My Account test with no body still tests what is saved', async () => {
    const id = await userWithSmtp();
    const res = await call(accountController.testSmtp, id, {});
    assert.equal(res.statusCode, 200);
    assert.equal(attempts.smtp[0].pass, 'real-mail-password');
});

test('My Account save: a changed server without the password is refused and nothing is stored', async () => {
    const id = await userWithSmtp();
    const res = await call(accountController.updateSmtp, id, { ...SAME, host: 'attacker.example' });
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, DIFFERENT_SERVER);
    const row = await User.collection.findOne({ _id: id });
    assert.equal(row.smtp.host, 'smtp.example.com');
});

test('My Account save: the same server keeps the password, a changed one with a new password replaces it', async () => {
    const id = await userWithSmtp();
    const keep = await call(accountController.updateSmtp, id, { ...SAME, from: 'Me <me@example.com>' });
    assert.equal(keep.statusCode, 200);
    let row = await User.collection.findOne({ _id: id });
    assert.equal(decrypt({ iv: row.smtp.passIv, ciphertext: row.smtp.passCiphertext }, id), 'real-mail-password');

    const moved = await call(accountController.updateSmtp, id, { ...SAME, host: 'new.example.com', pass: 'new-password' });
    assert.equal(moved.statusCode, 200);
    row = await User.collection.findOne({ _id: id });
    assert.equal(row.smtp.host, 'new.example.com');
    assert.equal(decrypt({ iv: row.smtp.passIv, ciphertext: row.smtp.passCiphertext }, id), 'new-password');
});

test('Admin mail server: a changed server without the password is refused on test and save', async () => {
    const admin = await userWithSmtp();
    await settingsDb.setMailSettings({ host: 'mail.example.com', port: 587, secure: false, user: 'relay', from: 'Site <site@example.com>', pass: 'site-password' });
    const SITE = { host: 'mail.example.com', port: 587, secure: false, user: 'relay', from: 'Site <site@example.com>' };

    for (const change of [{ host: 'attacker.example' }, { port: 25 }, { user: 'someone' }]) {
        const test = await call(adminController.testMailSettings, admin, { ...SITE, ...change });
        assert.equal(test.statusCode, 400, JSON.stringify(change));
        assert.equal(test.body.error, DIFFERENT_SERVER);
        const save = await call(adminController.updateMailSettings, admin, { ...SITE, ...change });
        assert.equal(save.statusCode, 400);
    }
    assert.equal(attempts.mail.length, 0);
    assert.equal((await settingsDb.getMailSettings()).host, 'mail.example.com');

    const same = await call(adminController.testMailSettings, admin, SITE);
    assert.equal(same.statusCode, 200);
    assert.equal(attempts.mail[0].pass, 'site-password');
    const moved = await call(adminController.testMailSettings, admin, { ...SITE, host: 'other.example.com', pass: 'typed' });
    assert.equal(moved.statusCode, 200);
    assert.equal(attempts.mail[1].pass, 'typed');
});

test('Admin mail server: with no password saved, any server may be tested', async () => {
    const admin = await userWithSmtp();
    await settingsDb.setMailSettings({ host: 'mail.example.com', port: 25, secure: false, user: '', from: 'Site <site@example.com>', pass: '' });
    const res = await call(adminController.testMailSettings, admin, { host: 'elsewhere.example.com', port: 25, secure: false, user: '', from: 'Site <site@example.com>' });
    assert.equal(res.statusCode, 200);
});

test('Admin LDAP: a changed address or bind DN without the bind password is refused on test and save', async () => {
    const admin = await userWithSmtp();
    const LDAP = { enabled: true, url: 'ldaps://ldap.example.com', bindDN: 'cn=svc,dc=example,dc=com', searchBase: 'dc=example,dc=com', searchFilter: '(uid={{username}})' };
    await settingsDb.setLdapSettings({ ...LDAP, bindPassword: 'ldap-secret' }, admin);

    for (const change of [{ url: 'ldaps://attacker.example' }, { bindDN: 'cn=admin,dc=example,dc=com' }]) {
        const test = await call(adminController.testLdapSettings, admin, { ...LDAP, ...change });
        assert.equal(test.statusCode, 400, JSON.stringify(change));
        assert.equal(test.body.error, DIFFERENT_LDAP_SERVER);
        const save = await call(adminController.updateLdapSettings, admin, { ...LDAP, ...change });
        assert.equal(save.statusCode, 400);
    }
    assert.equal(attempts.ldap.length, 0);
    assert.equal((await settingsDb.getLdapSettings()).url, 'ldaps://ldap.example.com');

    const same = await call(adminController.testLdapSettings, admin, { ...LDAP, searchBase: 'ou=people,dc=example,dc=com' });
    assert.equal(same.statusCode, 200);
    assert.equal(attempts.ldap[0].bindPassword, 'ldap-secret');
    const moved = await call(adminController.testLdapSettings, admin, { ...LDAP, url: 'ldaps://other.example.com', bindPassword: 'typed' });
    assert.equal(moved.statusCode, 200);
    assert.equal(attempts.ldap[1].bindPassword, 'typed');
});

test('Admin LDAP: clearing the address drops the bind password so the next address cannot pick it up', async () => {
    const admin = await userWithSmtp();
    const LDAP = { url: 'ldaps://ldap.example.com', bindDN: 'cn=svc,dc=example,dc=com', searchBase: 'dc=example,dc=com', searchFilter: '(uid={{username}})' };
    await settingsDb.setLdapSettings({ ...LDAP, enabled: true, bindPassword: 'ldap-secret' }, admin);

    const cleared = await call(adminController.updateLdapSettings, admin, { enabled: false, url: '', bindDN: '' });
    assert.equal(cleared.statusCode, 200);
    const next = await call(adminController.updateLdapSettings, admin, { ...LDAP, enabled: false, url: 'ldaps://attacker.example' });
    assert.equal(next.statusCode, 200);
    const probe = await call(adminController.testLdapSettings, admin, { ...LDAP, enabled: false, url: 'ldaps://attacker.example' });
    assert.equal(probe.statusCode, 400);
    assert.equal(attempts.ldap.length, 0);
});

test('a connection that is not TLS from the start must upgrade with STARTTLS, except on port 25', () => {
    const before = process.env.ALLOW_PRIVATE_OUTBOUND;
    process.env.ALLOW_PRIVATE_OUTBOUND = 'false';
    try {
        const options = (port, secure) => buildTransporterOptions({ host: 'smtp.example.com', port, secure, user: 'u', pass: 'p' });
        assert.equal(options(587, null).requireTLS, true);
        assert.equal(options(2525, false).requireTLS, true);
        assert.equal(options(465, null).secure, true);
        assert.equal(options(465, null).requireTLS, false);
        assert.equal(options(587, true).requireTLS, false);
        assert.equal(options(25, false).requireTLS, false);

        process.env.ALLOW_PRIVATE_OUTBOUND = 'true';
        assert.equal(options(587, null).requireTLS, false);
    } finally {
        process.env.ALLOW_PRIVATE_OUTBOUND = before;
    }
});
