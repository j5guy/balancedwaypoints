/**
 * Tries the LDAP settings against a real directory, the way the app does, without starting the app: the "Test connection" checks,
 * then (if a test user is given) a sign-in. Use it on a new install, after changing the directory's certificate, or to check an
 * Active Directory / OpenLDAP / LLDAP setup before relying on it. Nothing is changed in the directory; the password is never printed.
 *
 * Settings come from the environment, under either naming style the Waypoints apps use:
 *   LDAP_URL / ldapURL, LDAP_BIND_DN / ldapBindDN, LDAP_BIND_PASSWORD / ldapBindPW, LDAP_SEARCH_BASE / ldapSearchBase,
 *   LDAP_SEARCH_FILTER / ldapSearchFilter (default (sAMAccountName={{username}}))
 *   LDAP_TEST_USER, LDAP_TEST_PASSWORD   optional: a person to sign in as
 *   LDAP_TLS_INSECURE=true, LDAP_TLS_REJECT_UNAUTHORIZED=false or LDAP_REJECT_UNAUTHORIZED=false   optional: do not verify an ldaps:// certificate
 * (Settings saved on the app's admin page are in the database and are not read here.)
 *
 * Usage: LDAP_URL=ldaps://dc.example.com LDAP_BIND_DN=... LDAP_BIND_PASSWORD=... LDAP_SEARCH_BASE=... node scripts/ldapSmokeTest.js
 */
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const ldapAuth = require('../services/ldapDirectory');

const config = {
    url: process.env.LDAP_URL || process.env.ldapURL || '',
    bindDN: process.env.LDAP_BIND_DN || process.env.ldapBindDN || '',
    bindPassword: process.env.LDAP_BIND_PASSWORD || process.env.ldapBindPW || '',
    searchBase: process.env.LDAP_SEARCH_BASE || process.env.ldapSearchBase || '',
    searchFilter: process.env.LDAP_SEARCH_FILTER || process.env.ldapSearchFilter || '(sAMAccountName={{username}})',
    tlsVerify: process.env.LDAP_TLS_REJECT_UNAUTHORIZED !== 'false' && process.env.LDAP_REJECT_UNAUTHORIZED !== 'false' && process.env.LDAP_TLS_INSECURE !== 'true'
};

async function run() {
    if (!config.url) throw new Error('Set LDAP_URL (and LDAP_BIND_DN, LDAP_BIND_PASSWORD, LDAP_SEARCH_BASE).');
    console.log(`Directory: ${config.url}  (certificate ${config.tlsVerify ? 'checked' : 'NOT checked'})`);

    const test = await ldapAuth.testConnection(config);
    console.log(`${test.ok ? 'OK  ' : 'FAIL'} test connection: ${test.message}`);
    if (!test.ok) process.exitCode = 1;

    const user = process.env.LDAP_TEST_USER;
    if (user) {
        try {
            const r = await ldapAuth.authenticate({ username: user, password: process.env.LDAP_TEST_PASSWORD || '' }, config);
            if (r.ok) {
                const names = Object.keys(r.entry).filter(k => k !== 'dn' && /^(cn|displayName|sAMAccountName|uid|mail)$/.test(k));
                console.log(`OK   sign-in as "${user}": ${r.entry.dn}  (${names.map(k => `${k}=${[].concat(r.entry[k])[0]}`).join(', ')})`);
            } else {
                console.log(`FAIL sign-in as "${user}": refused (${r.reason})`);
                process.exitCode = 1;
            }
        } catch (err) {
            console.log(`FAIL sign-in as "${user}": error: ${err.message}${err.code ? ` (${err.code})` : ''}`);
            process.exitCode = 1;
        }
    }
}

run().catch(err => {
    console.error(err.message);
    process.exit(1);
});
