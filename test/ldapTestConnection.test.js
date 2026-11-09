const { test } = require('node:test');
const assert = require('node:assert/strict');
const { NoSuchObjectError, InsufficientAccessError } = require('ldapts');

const path = require('path');

process.env.sessionSecret = process.env.sessionSecret || 'test-session-secret';
global.appRoot = global.appRoot || path.join(__dirname, '..');

const ldapDirectory = require('../services/ldapDirectory');
const ldapAuth = require('../config/ldapAuth');
const settingsDb = require('../services/database/settings');
const adminController = require('../controllers/adminController');
const { fakeRes, stub } = require('./helpers');

// Admin > LDAP > Test connection must check the search base. testBind used to blank it before calling testConnection, so a
// typo in the base (common with Active Directory) passed the test and then refused every user.

const CONFIG = { url: 'ldap://dir.example.test', bindDN: 'cn=svc,dc=example', bindPassword: 'secret', searchBase: 'ou=people,dc=example', searchFilter: '(uid={{username}})' };

// A directory the real testConnection talks to, whose search answers (or throws) as given.
function directory(t, search) {
    const searched = [];
    const realTestConnection = ldapDirectory.testConnection;
    stub(t, ldapDirectory, 'testConnection', (config) => realTestConnection(config, {
        newClient: () => ({
            bind: async () => {},
            search: async (base) => { searched.push(base); return search(base); },
            unbind: async () => {}
        })
    }));
    return searched;
}

test('the test looks up the real search base', async (t) => {
    const searched = directory(t, async () => ({ searchEntries: [] }));

    const result = await ldapAuth.testBind(CONFIG);

    assert.equal(result.ok, true);
    assert.deepEqual(searched, ['ou=people,dc=example']);
    assert.match(result.message, /search base was found/);
});

test('a search base that does not exist fails the test with a message that says so', async (t) => {
    directory(t, async () => { throw new NoSuchObjectError('no such object'); });

    const result = await ldapAuth.testBind({ ...CONFIG, searchBase: 'ou=poeple,dc=example' });

    assert.equal(result.ok, false);
    assert.match(result.message, /search base was not found or not readable/);
});

test('a service account that may not read the base entry passes with a warning, not a failure', async (t) => {
    directory(t, async () => { throw new InsufficientAccessError('insufficient access'); });

    const result = await ldapAuth.testBind(CONFIG);

    assert.equal(result.ok, true);
    assert.equal(result.warning, true);
    assert.match(result.message, /could not read the search base/);
});

test('with no search base set only the sign-in is checked', async (t) => {
    const searched = directory(t, async () => ({ searchEntries: [] }));

    const result = await ldapAuth.testBind({ ...CONFIG, searchBase: '' });

    assert.equal(result.ok, true);
    assert.equal(result.warning, undefined);
    assert.deepEqual(searched, []);
});

test('the admin button gets the search base result for the form values and for the saved settings', async (t) => {
    directory(t, async () => { throw new NoSuchObjectError('no such object'); });

    const fromForm = fakeRes();
    await adminController.testLdapSettings({
        body: { url: CONFIG.url, bindDN: CONFIG.bindDN, bindPassword: 'secret', searchBase: 'ou=typo,dc=example', searchFilter: CONFIG.searchFilter },
        session: {}
    }, fromForm);
    assert.equal(fromForm.body.ok, false, JSON.stringify(fromForm.body));
    assert.match(fromForm.body.message, /search base/);

    stub(t, settingsDb, 'getLdapSettings', async () => ({ ...CONFIG, enabled: true }));
    const saved = fakeRes();
    await adminController.testLdapSettings({ body: {}, session: {} }, saved);
    assert.equal(saved.body.ok, false);
    assert.match(saved.body.message, /search base/);
});
