// Reads TRUST_PROXY into the value for Express's "trust proxy" setting, which decides whose X-Forwarded-For and
// X-Forwarded-Proto Balanced believes. It drives req.ip (every sign-in, sign-up, reset and help-form limit) and
// req.secure (the Secure flag on the session cookie).
//
// Unset: only a proxy on a private network (loopback, 10/8, 172.16/12, 192.168/16, link-local, the Docker bridge) is
// believed, so a visitor reaching Balanced directly can't invent an address by sending the header, while the usual
// setup with the proxy on the same host or LAN keeps working untouched.
// A number: that many proxies sit in front (the right choice whenever a proxy is exposed to the internet).
// "true" believes the whole forwarded chain (the old default; anyone who can reach Balanced can fake their address).
// "false" believes none. Anything else is passed to Express as a list of addresses or subnets.
const DEFAULT_TRUSTED = 'loopback, linklocal, uniquelocal';

function parseTrustProxy(raw) {
    const value = String(raw === undefined || raw === null ? '' : raw).trim();
    if (!value) return { value: DEFAULT_TRUSTED, explicit: false };
    if (/^\d+$/.test(value)) return { value: parseInt(value, 10), explicit: true };
    if (value.toLowerCase() === 'true') return { value: true, explicit: true };
    if (value.toLowerCase() === 'false') return { value: false, explicit: true };
    return { value, explicit: true };
}

module.exports = { parseTrustProxy, DEFAULT_TRUSTED };
