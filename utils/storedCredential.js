// A saved password belongs to the server it was saved for. The settings forms never send a stored password back to
// the browser, so a blank password field means "keep the one I saved". That is only safe while the server (host,
// port, TLS mode and user for mail; address and bind DN for LDAP) is the same: otherwise anyone able to send a
// request as the signed-in person could point the form at a server they control and have the saved password sent
// there. These checks say whether a typed target is still the stored one, and the controllers demand the password
// again when it is not (on both Save and Test).

const DIFFERENT_SERVER = 'Enter the password again to use a different server';
const DIFFERENT_LDAP_SERVER = 'Enter the bind password again to use a different server or bind DN';

// What a mail server's settings really mean once defaults are applied, so "port left blank" equals 587 and an
// unset TLS mode equals "implicit TLS on port 465 only", exactly as userMailer.js and systemMailer.js read them.
function smtpTarget({ host, port, secure, user }) {
    const effectivePort = Number(port) || 587;
    return {
        host: String(host || '').trim().toLowerCase(),
        port: effectivePort,
        secure: secure === null || secure === undefined ? effectivePort === 465 : !!secure,
        user: String(user || '').trim()
    };
}

function sameSmtpServer(stored, typed) {
    const a = smtpTarget(stored || {});
    const b = smtpTarget(typed || {});
    return a.host === b.host && a.port === b.port && a.secure === b.secure && a.user === b.user;
}

const ldapTarget = ({ url, bindDN }) => ({
    url: String(url || '').trim().replace(/\/+$/, '').toLowerCase(),
    bindDN: String(bindDN || '').trim().replace(/\s*,\s*/g, ',').toLowerCase()
});

function sameLdapServer(stored, typed) {
    const a = ldapTarget(stored || {});
    const b = ldapTarget(typed || {});
    return a.url === b.url && a.bindDN === b.bindDN;
}

module.exports = { DIFFERENT_SERVER, DIFFERENT_LDAP_SERVER, smtpTarget, sameSmtpServer, sameLdapServer };
