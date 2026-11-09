// Checks a username and password against the directory (LDAP / Active Directory). Replaces the ldapjs code this app used to carry (the same file is used by the other Waypoints apps):
//
//   1. A missing username or password is a failed sign-in. (An empty password must never reach a bind: most directories accept an
//      empty-password bind as an "unauthenticated" success.)
//   2. Bind as the service account (or stay anonymous when none is set) and search the search base, scope "sub", with the filter in which
//      {{username}} is replaced by the escaped username (RFC 4515: * ( ) \ NUL, and / as the old code did).
//   3. No entry is a failed sign-in; more than one is an error (the filter is not specific enough, and picking one would let a person
//      sign in as someone else).
//   4. Bind as the entry's own DN with the typed password. The directory refusing it (wrong password, locked account) is a failed
//      sign-in; anything else, such as a dropped connection or an untrusted certificate, is thrown, and the caller
//      reports it as a server problem (the certificate hint, if the app has one, reads err.code / err.message).
//
// On purpose: a service account that cannot bind is an error (ServiceAccountError), not a wrong user password. A wrong user password
// is a refusal; a broken service account is the administrator's problem and must not look like everyone typing their password wrong.
//
// A new connection is made per sign-in and always closed. Settings are passed in on every call, so a change in the admin pages applies
// without a restart.
//
// This file is deliberately self-contained (it requires nothing from the project but the ldapts package), so the same file can be
// copied into the other apps. The project supplies the settings in `config`:
//   { url, bindDN, bindPassword, searchBase, searchFilter, tlsVerify }
// tlsVerify (default true) says whether an ldaps:// certificate is checked.
const { Client, InvalidCredentialsError, ConstraintViolationError, NoSuchObjectError, SizeLimitExceededError, InsufficientAccessError, ResultCodeError } = require('ldapts');

const TIMEOUT_MS = 10000;

class ServiceAccountError extends Error {
    constructor(message, cause) {
        super(message);
        this.name = 'ServiceAccountError';
        if (cause) this.cause = cause;
        if (cause && cause.code !== undefined) this.code = cause.code;
    }
}

// Characters that have a meaning inside an LDAP search filter, as \hh. This is what stops a typed name such as
// "*)(uid=*" from changing the filter.
const escapeFilterValue = (value) => String(value).replace(/[*()\\\x00/]/g, (c) => '\\' + c.charCodeAt(0).toString(16).padStart(2, '0'));

const buildFilter = (template, username) => String(template).replace(/\{\{username\}\}/g, () => escapeFilterValue(username));

// ldapts decides to use TLS from the URL scheme OR from the mere presence of tlsOptions, so tlsOptions must only be given for
// ldaps://. (ldapjs ignored them on ldap://. Passing them there makes ldapts start a TLS handshake against a plain-text port, and
// every ldap:// directory fails with "socket disconnected before secure TLS connection was established".)
const clientOptions = (config) => ({
    url: config.url,
    timeout: TIMEOUT_MS,
    connectTimeout: TIMEOUT_MS,
    // Not strict: a service account is often given as a user principal name (svc@corp.example), which is not a DN
    strictDN: false,
    ...(/^ldaps:/i.test(String(config.url)) ? { tlsOptions: { rejectUnauthorized: config.tlsVerify !== false } } : {})
});

const createClient = (config) => new Client(clientOptions(config));

const isA = (err, Type, name) => err instanceof Type || (err && err.name === name);

// config: the object from ldapConfig.resolve(). credentials: { username, password } as typed.
// Resolves { ok: true, entry } (the directory entry: dn plus its attributes) or { ok: false, reason }, reason being one of
// 'missing', 'no-user', 'invalid-credentials', 'bad-search-base'. Rejects for anything that is an error rather than a refusal.
async function authenticate(credentials, config, { newClient = createClient } = {}) {
    const username = credentials && credentials.username;
    const password = credentials && credentials.password;
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) return { ok: false, reason: 'missing' };
    if (!config.url || !config.searchBase || !config.searchFilter) throw new Error('LDAP sign-in is not fully configured (URL, search base and search filter are needed)');

    const client = newClient(config);
    try {
        if (config.bindDN) {
            try {
                await client.bind(config.bindDN, config.bindPassword);
            } catch (err) {
                if (isA(err, InvalidCredentialsError, 'InvalidCredentialsError')) {
                    throw new ServiceAccountError('The service account could not sign in to the directory: ' + err.message, err);
                }
                throw err;
            }
        }

        let found;
        try {
            found = await client.search(config.searchBase, { scope: 'sub', filter: buildFilter(config.searchFilter, username) });
        } catch (err) {
            if (isA(err, NoSuchObjectError, 'NoSuchObjectError')) return { ok: false, reason: 'bad-search-base' };
            throw err;
        }
        const entries = (found && found.searchEntries) || [];
        if (entries.length === 0) return { ok: false, reason: 'no-user' };
        if (entries.length > 1) throw new Error(`unexpected number of matches (${entries.length}) for "${username}" username`);
        const entry = entries[0];

        try {
            await client.bind(entry.dn, password);
        } catch (err) {
            if (isA(err, InvalidCredentialsError, 'InvalidCredentialsError')
                || isA(err, ConstraintViolationError, 'ConstraintViolationError')
                || isA(err, NoSuchObjectError, 'NoSuchObjectError')) {
                return { ok: false, reason: 'invalid-credentials' };
            }
            throw err;
        }
        return { ok: true, entry };
    } finally {
        try { await client.unbind(); } catch (err) { /* already closed */ }
    }
}

// The "Test connection" button: checks what an administrator can get wrong before anyone tries to sign in. The server is reachable, the
// service account can bind, and the search base exists. It does not check a person's own password. Resolves { ok, message }, never rejects.
async function testConnection(config, { newClient = createClient } = {}) {
    let timer;
    const guard = new Promise((resolve) => {
        timer = setTimeout(() => resolve({ ok: false, message: 'Timed out waiting for the directory.' }), TIMEOUT_MS + 2000);
    });
    const run = async () => {
        let client;
        try { client = newClient(config); } catch (err) { return { ok: false, message: err.message }; }
        try {
            if (config.bindDN) {
                try {
                    await client.bind(config.bindDN, config.bindPassword);
                } catch (err) {
                    // A refusal from the directory means it was reached; anything else is the network or TLS
                    return err instanceof ResultCodeError
                        ? { ok: false, message: 'The service account could not sign in: ' + err.message }
                        : { ok: false, message: 'Could not connect: ' + err.message };
                }
            }
            if (!config.searchBase) {
                return { ok: true, message: config.bindDN ? 'Connected and the service account signed in.' : 'Connected (no service account is set, so the directory was reached without signing in).' };
            }
            try {
                await client.search(config.searchBase, { scope: 'base', filter: '(objectClass=*)', sizeLimit: 1 });
            } catch (err) {
                // The size limit of 1 is only there to keep the answer small; a server may report it as an error even though the base exists
                if (isA(err, SizeLimitExceededError, 'SizeLimitExceededError')) {
                    return { ok: true, message: 'Connected, the service account signed in and the search base was found.' };
                }
                // Some directories don't let the service account read the base entry itself while still letting it search below it,
                // so this is a warning, not a failure: sign-in may work, and a base that really is wrong is NoSuchObject (below).
                if (isA(err, InsufficientAccessError, 'InsufficientAccessError')) {
                    return { ok: true, warning: true, message: 'Signed in, but the service account could not read the search base itself (access denied). Sign-in can still work if it may search below it; try a real sign-in to be sure.' };
                }
                return err instanceof ResultCodeError
                    ? { ok: false, message: 'Signed in, but the search base was not found or not readable: ' + err.message }
                    : { ok: false, message: 'Could not connect: ' + err.message };
            }
            return { ok: true, message: 'Connected, the service account signed in and the search base was found.' };
        } finally {
            try { await client.unbind(); } catch (err) { /* already closed */ }
        }
    };
    try {
        return await Promise.race([run(), guard]);
    } finally {
        clearTimeout(timer);
    }
}

module.exports = { authenticate, testConnection, clientOptions, escapeFilterValue, buildFilter, ServiceAccountError, TIMEOUT_MS };
