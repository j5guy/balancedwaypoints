// Direct bind/search (services/ldapDirectory.js, on ldapts) — not passport-ldapauth — because the LDAP
// server details need to be resolved fresh on every login attempt (an admin
// can change them from the UI without a restart, see services/database/settings.js),
// and driving the client directly here keeps that fully under our control rather
// than depending on a strategy library's less-common dynamic-options path.
const ldapDirectory = require('../services/ldapDirectory');
const settingsDb = require('../services/database/settings');

// ldaps:// certificates are verified unless that has been switched off in one of two places:
//   1. LDAP_TLS_INSECURE=true|false in the environment, which wins when set (lockedByEnv; true = skip the check), or
//   2. the "Verify the directory's certificate" checkbox on Admin > LDAP (settings.ldap.verifyCertificate, default on).
// Read from the resolved config on every connection, so a change on the page applies to the next sign-in with no restart.
function ldapTlsState(config) {
    const env = process.env.LDAP_TLS_INSECURE;
    if (env === 'true' || env === 'false') return { verify: env === 'false', lockedByEnv: true };
    return { verify: !config || config.verifyCertificate !== false, lockedByEnv: false };
}

// Settings saved from Admin > LDAP (services/database/settings.js) take
// priority over .env, so an admin can set up or change LDAP without a
// redeploy; .env remains the bootstrap/fallback path for a fresh install
// (and the only way to configure it during the guided setup wizard) before
// anyone has visited the settings page.
async function resolveLdapConfig() {
    const dbSettings = await settingsDb.getLdapSettings();
    if (dbSettings) return dbSettings;

    if (process.env.LDAP_URL) {
        return {
            enabled: process.env.LDAP_ENABLED === 'true',
            url: process.env.LDAP_URL,
            bindDN: process.env.LDAP_BIND_DN,
            bindPassword: process.env.LDAP_BIND_PASSWORD,
            searchBase: process.env.LDAP_SEARCH_BASE,
            searchFilter: process.env.LDAP_SEARCH_FILTER
        };
    }
    return null;
}

// Resolves { url, bindDN, bindPassword, searchBase, searchFilter } + a
// username/password pair to the matched directory entry, or rejects.
// searchFilter must contain the literal placeholder {{username}}.
// The search and the binds are in services/ldapDirectory (ldapts); this keeps the shape the callers expect:
// resolve with the entry, reject for anything else. A refusal rejects with the usual message plus the reason (for the log).
// A connection or certificate problem rejects as "LDAP connection error: ..." as before (callers match on that text to show the
// certificate hint). A service account that cannot sign in, and an ambiguous search, reject with their own message.
//
// An error with `serverSide: true` is the directory's or the configuration's fault (it cannot be reached, the service account
// cannot sign in, the search is ambiguous or points at a base that does not exist), never the person's password. The login
// controller answers those with a 503 and does not count them as a failed sign-in. Anything else is a refusal of the person.
const serverSide = (err) => { err.serverSide = true; return err; };

async function authenticateLdap(config, username, password) {
    if (!password) throw new Error('Password is required');
    let result;
    try {
        result = await ldapDirectory.authenticate({ username, password }, { ...config, tlsVerify: ldapTlsState(config).verify });
    } catch (err) {
        if (err.name === 'ServiceAccountError' || /^unexpected number of matches|not fully configured/.test(err.message)) throw serverSide(err);
        throw serverSide(new Error('LDAP connection error: ' + err.message));
    }
    // No password can ever succeed against a search base that does not exist: that is the administrator's to fix.
    if (!result.ok && result.reason === 'bad-search-base') throw serverSide(new Error('LDAP search base was not found or is not readable (bad-search-base)'));
    if (!result.ok) throw new Error(`Invalid username or password (${result.reason})`);
    return result.entry;
}

// The admin "Test connection" button: the host is reachable, the service account can bind AND the search base exists (a typo in
// it, common with Active Directory DNs, otherwise passes here and then refuses every user). A person's own password is not
// tested. Resolves { ok, message, warning? }; `warning` marks a pass with a caveat, e.g. a service account that may not read
// the base entry itself.
async function testBind(config) {
    const result = await ldapDirectory.testConnection({ ...config, tlsVerify: ldapTlsState(config).verify });
    return { ok: !!result.ok, message: result.message, ...(result.warning ? { warning: true } : {}) };
}

module.exports = { resolveLdapConfig, authenticateLdap, testBind, ldapTlsState };
