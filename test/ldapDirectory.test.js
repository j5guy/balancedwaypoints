const test = require('node:test');
const assert = require('node:assert/strict');
const { InvalidCredentialsError, ConstraintViolationError, NoSuchObjectError, SizeLimitExceededError } = require('ldapts');
const { authenticate, testConnection, clientOptions, escapeFilterValue, buildFilter, ServiceAccountError } = require('../services/ldapDirectory');

const CONFIG = {
    url: 'ldaps://ldap.example.test',
    bindDN: 'cn=svc,dc=example,dc=test',
    bindPassword: 'service-secret',
    searchBase: 'ou=people,dc=example,dc=test',
    searchFilter: '(sAMAccountName={{username}})'
};
const ENTRY = { dn: 'cn=Fry,ou=people,dc=example,dc=test', sAMAccountName: 'fry', cn: 'Philip Fry' };

// A stand-in for ldapts's Client: records every call, and `behave` can make a call fail or answer.
function fakeDirectory(behave = {}) {
    const calls = [];
    const client = {
        async bind(dn, password) {
            calls.push(['bind', dn, password]);
            if (behave.bind) return behave.bind(dn, password, calls.filter(c => c[0] === 'bind').length);
        },
        async search(base, options) {
            calls.push(['search', base, options]);
            if (behave.search) return behave.search(base, options);
            return { searchEntries: [ENTRY], searchReferences: [] };
        },
        async unbind() {
            calls.push(['unbind']);
            if (behave.unbind) return behave.unbind();
        }
    };
    let created = 0;
    return { calls, newClient: () => { created += 1; return client; }, get created() { return created; } };
}
const kinds = (calls) => calls.map(c => c[0]);

test('characters that mean something in a search filter are escaped, so a typed name cannot change the filter', () => {
    assert.equal(escapeFilterValue('fry'), 'fry');
    assert.equal(escapeFilterValue('*'), '\\2a');
    assert.equal(escapeFilterValue('a(b)c'), 'a\\28b\\29c');
    assert.equal(escapeFilterValue('back\\slash'), 'back\\5cslash');
    assert.equal(escapeFilterValue('nul\0byte'), 'nul\\00byte');
    assert.equal(escapeFilterValue('a/b'), 'a\\2fb');
    // the classic injection: becomes a literal name that matches nobody
    assert.equal(escapeFilterValue('*)(uid=*))(|(uid=*'), '\\2a\\29\\28uid=\\2a\\29\\29\\28|\\28uid=\\2a');
});

test('every {{username}} in the filter is replaced, with the escaped name', () => {
    assert.equal(buildFilter('(|(uid={{username}})(mail={{username}}@example.test))', 'a*b'), '(|(uid=a\\2ab)(mail=a\\2ab@example.test))');
    assert.equal(buildFilter('(uid=fixed)', 'x'), '(uid=fixed)');
    // "$&" and friends in a name are text, not replacement patterns
    assert.equal(buildFilter('(uid={{username}})', "$&$'"), "(uid=$&$')");
});

test('a missing, empty or non-text username or password is a refusal and never reaches the directory', async () => {
    const dir = fakeDirectory();
    for (const credentials of [
        {}, null, undefined,
        { username: 'fry' }, { password: 'x' },
        { username: '', password: 'x' }, { username: 'fry', password: '' },
        { username: ['fry'], password: 'x' }, { username: 'fry', password: { $ne: '' } }
    ]) {
        assert.deepEqual(await authenticate(credentials, CONFIG, { newClient: dir.newClient }), { ok: false, reason: 'missing' });
    }
    assert.equal(dir.created, 0, 'no connection was opened');
});

test('LDAP that is not set up is an error, not a refusal', async () => {
    for (const bad of [{ ...CONFIG, url: '' }, { ...CONFIG, searchBase: '' }, { ...CONFIG, searchFilter: '' }]) {
        await assert.rejects(authenticate({ username: 'fry', password: 'x' }, bad, { newClient: fakeDirectory().newClient }), /not fully configured/);
    }
});

test('signs in: service account bind, search with the escaped filter, then a bind as the found entry with the typed password', async () => {
    const dir = fakeDirectory();
    const result = await authenticate({ username: 'fry', password: 'correct horse' }, CONFIG, { newClient: dir.newClient });
    assert.deepEqual(result, { ok: true, entry: ENTRY });
    assert.deepEqual(dir.calls, [
        ['bind', CONFIG.bindDN, CONFIG.bindPassword],
        ['search', CONFIG.searchBase, { scope: 'sub', filter: '(sAMAccountName=fry)' }],
        ['bind', ENTRY.dn, 'correct horse'],
        ['unbind']
    ]);
});

test('a name with filter characters is searched literally', async () => {
    const dir = fakeDirectory({ search: async () => ({ searchEntries: [] }) });
    const result = await authenticate({ username: '*)(uid=*', password: 'x' }, CONFIG, { newClient: dir.newClient });
    assert.deepEqual(result, { ok: false, reason: 'no-user' });
    assert.equal(dir.calls.find(c => c[0] === 'search')[2].filter, '(sAMAccountName=\\2a\\29\\28uid=\\2a)');
});

test('with no service account the search is made without signing in first', async () => {
    const dir = fakeDirectory();
    const result = await authenticate({ username: 'fry', password: 'x' }, { ...CONFIG, bindDN: '' }, { newClient: dir.newClient });
    assert.equal(result.ok, true);
    assert.deepEqual(kinds(dir.calls), ['search', 'bind', 'unbind']);
});

test('no matching entry is a refusal, and nobody is bound as anyone', async () => {
    const dir = fakeDirectory({ search: async () => ({ searchEntries: [] }) });
    assert.deepEqual(await authenticate({ username: 'nobody', password: 'x' }, CONFIG, { newClient: dir.newClient }), { ok: false, reason: 'no-user' });
    assert.equal(dir.calls.filter(c => c[0] === 'bind').length, 1, 'only the service account bound');
});

test('more than one matching entry is an error, never "whichever came first"', async () => {
    const dir = fakeDirectory({ search: async () => ({ searchEntries: [ENTRY, { ...ENTRY, dn: 'cn=Other,ou=people,dc=example,dc=test' }] }) });
    await assert.rejects(authenticate({ username: 'fry', password: 'x' }, CONFIG, { newClient: dir.newClient }), /unexpected number of matches \(2\)/);
    assert.equal(dir.calls.filter(c => c[0] === 'bind').length, 1, 'no one was bound as the user');
    assert.deepEqual(kinds(dir.calls).slice(-1), ['unbind']);
});

test('a wrong password, a locked account and a vanished entry are refusals', async () => {
    for (const error of [new InvalidCredentialsError('bad'), new ConstraintViolationError('locked'), new NoSuchObjectError('gone')]) {
        const dir = fakeDirectory({ bind: async (dn) => { if (dn === ENTRY.dn) throw error; } });
        assert.deepEqual(await authenticate({ username: 'fry', password: 'wrong' }, CONFIG, { newClient: dir.newClient }), { ok: false, reason: 'invalid-credentials' }, error.name);
        assert.deepEqual(kinds(dir.calls).slice(-1), ['unbind']);
    }
});

test('anything else going wrong while binding as the user is thrown, so the page does not say "wrong password"', async () => {
    const tls = Object.assign(new Error('unable to verify the first certificate'), { code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' });
    const dir = fakeDirectory({ bind: async (dn) => { if (dn === ENTRY.dn) throw tls; } });
    await assert.rejects(authenticate({ username: 'fry', password: 'x' }, CONFIG, { newClient: dir.newClient }), (err) => err === tls);
});

test('a service account that cannot sign in is an error naming the cause, not a wrong user password', async () => {
    const dir = fakeDirectory({ bind: async () => { throw new InvalidCredentialsError('service password changed'); } });
    await assert.rejects(authenticate({ username: 'fry', password: 'x' }, CONFIG, { newClient: dir.newClient }), (err) => {
        assert.ok(err instanceof ServiceAccountError);
        assert.match(err.message, /service account could not sign in/);
        assert.match(err.message, /service password changed/);
        return true;
    });
    assert.deepEqual(kinds(dir.calls), ['bind', 'unbind'], 'it stopped there');
});

test('a connection or certificate error from the service bind passes through with its code', async () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
    const dir = fakeDirectory({ bind: async () => { throw refused; } });
    await assert.rejects(authenticate({ username: 'fry', password: 'x' }, CONFIG, { newClient: dir.newClient }), (err) => err === refused && err.code === 'ECONNREFUSED');
});

test('a search base that does not exist is reported as such, as a refusal', async () => {
    const dir = fakeDirectory({ search: async () => { throw new NoSuchObjectError('no such base'); } });
    assert.deepEqual(await authenticate({ username: 'fry', password: 'x' }, CONFIG, { newClient: dir.newClient }), { ok: false, reason: 'bad-search-base' });
});

test('any other search failure is thrown', async () => {
    const dir = fakeDirectory({ search: async () => { throw new Error('operations error'); } });
    await assert.rejects(authenticate({ username: 'fry', password: 'x' }, CONFIG, { newClient: dir.newClient }), /operations error/);
});

test('the connection is closed on every path, and a failing unbind does not hide the result', async () => {
    const dir = fakeDirectory({ unbind: async () => { throw new Error('socket already closed'); } });
    const result = await authenticate({ username: 'fry', password: 'x' }, CONFIG, { newClient: dir.newClient });
    assert.equal(result.ok, true);
    assert.equal(kinds(dir.calls).at(-1), 'unbind');
});

test('every sign-in opens its own connection', async () => {
    const dir = fakeDirectory();
    await authenticate({ username: 'fry', password: 'x' }, CONFIG, { newClient: dir.newClient });
    await authenticate({ username: 'fry', password: 'x' }, CONFIG, { newClient: dir.newClient });
    assert.equal(dir.created, 2);
});

// ── Test connection ──────────────────────────────────────────────

test('test connection: reachable, the service account signs in and the search base exists', async () => {
    const dir = fakeDirectory();
    const r = await testConnection(CONFIG, { newClient: dir.newClient });
    assert.equal(r.ok, true);
    assert.match(r.message, /search base was found/);
    assert.deepEqual(dir.calls.find(c => c[0] === 'search').slice(1), [CONFIG.searchBase, { scope: 'base', filter: '(objectClass=*)', sizeLimit: 1 }]);
    assert.equal(kinds(dir.calls).at(-1), 'unbind');
});

test('test connection: without a search base only the sign-in is checked', async () => {
    const dir = fakeDirectory();
    const r = await testConnection({ ...CONFIG, searchBase: '' }, { newClient: dir.newClient });
    assert.equal(r.ok, true);
    assert.match(r.message, /service account signed in/);
    assert.equal(kinds(dir.calls).includes('search'), false);
});

test('test connection: a refused service account and an unreachable server are told apart', async () => {
    const refused = fakeDirectory({ bind: async () => { throw new InvalidCredentialsError('bad password'); } });
    const a = await testConnection(CONFIG, { newClient: refused.newClient });
    assert.equal(a.ok, false);
    assert.match(a.message, /^The service account could not sign in: /);

    const down = fakeDirectory({ bind: async () => { throw Object.assign(new Error('connect ECONNREFUSED 10.0.0.1:636'), { code: 'ECONNREFUSED' }); } });
    const b = await testConnection(CONFIG, { newClient: down.newClient });
    assert.equal(b.ok, false);
    assert.match(b.message, /^Could not connect: .*ECONNREFUSED/);
});

test('test connection: a search base that is missing is reported, and a size-limit answer counts as found', async () => {
    const missing = fakeDirectory({ search: async () => { throw new NoSuchObjectError('no such object'); } });
    const a = await testConnection(CONFIG, { newClient: missing.newClient });
    assert.equal(a.ok, false);
    assert.match(a.message, /search base was not found or not readable/);

    const limited = fakeDirectory({ search: async () => { throw new SizeLimitExceededError('size limit'); } });
    assert.equal((await testConnection(CONFIG, { newClient: limited.newClient })).ok, true);
});

test('test connection never rejects, whatever the client does', async () => {
    const r = await testConnection(CONFIG, { newClient: () => { throw new Error('bad url'); } });
    assert.deepEqual(r, { ok: false, message: 'bad url' });
});

// ── Connection options ───────────────────────────────────────────

test('TLS options are only given for ldaps://, because ldapts starts a TLS handshake whenever it sees them', () => {
    const plain = clientOptions({ ...CONFIG, url: 'ldap://dc.example.test:389' });
    assert.equal('tlsOptions' in plain, false, 'a plain ldap:// connection must not get tlsOptions');

    const secure = clientOptions({ ...CONFIG, url: 'ldaps://dc.example.test:636' });
    assert.deepEqual(secure.tlsOptions, { rejectUnauthorized: true }, 'the certificate is checked unless turned off');
    assert.deepEqual(clientOptions({ ...CONFIG, url: 'LDAPS://dc.example.test', tlsVerify: false }).tlsOptions, { rejectUnauthorized: false });
    assert.deepEqual(clientOptions({ ...CONFIG, url: 'ldaps://dc.example.test', tlsVerify: true }).tlsOptions, { rejectUnauthorized: true });
});

test('connections time out, and a service account that is a principal name is not parsed as a DN', () => {
    const o = clientOptions(CONFIG);
    assert.ok(o.timeout > 0 && o.connectTimeout > 0);
    assert.equal(o.strictDN, false);
});
