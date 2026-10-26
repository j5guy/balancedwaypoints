// Guards server-side requests to an address a person supplied (SSRF). A request to https://something/ that the
// server makes on someone's behalf must not be able to reach the machine's own services, the cloud metadata
// address (169.254.169.254) or other hosts on the private network. assertPublicHttpsUrl() requires https and
// resolves the host, refusing loopback, private, link-local, carrier-grade NAT and reserved addresses.
//
// Limits: the name is resolved here and again by fetch, so a hostile DNS server could answer differently the
// second time (DNS rebinding); redirects are not followed through this check. Set ALLOW_PRIVATE_OUTBOUND=true
// only if you really need to reach a private-network host.
const dns = require('dns').promises;
const net = require('net');

class UnsafeUrlError extends Error {
    constructor(message) { super(message); this.name = 'UnsafeUrlError'; }
}

function isPrivateV4(ip) {
    const [a, b, c] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224
        || (a === 100 && b >= 64 && b <= 127)
        || (a === 169 && b === 254)
        || (a === 172 && b >= 16 && b <= 31)
        || (a === 192 && b === 0 && c === 0)
        || (a === 192 && b === 168)
        || (a === 198 && (b === 18 || b === 19));
}

function isPrivateAddress(ip) {
    if (net.isIPv4(ip)) return isPrivateV4(ip);
    const v6 = ip.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v6);
    if (mapped) return isPrivateV4(mapped[1]);
    return v6 === '::' || v6 === '::1' || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || v6.startsWith('ff');
}

// Resolves a bare host name or IP (no scheme) and refuses it if any address is private. Returns the first
// address so a caller that connects itself (SMTP) can connect to exactly what was checked instead of
// resolving again; `address` is null when ALLOW_PRIVATE_OUTBOUND=true skips the check.
async function assertPublicHost(rawHost) {
    if (process.env.ALLOW_PRIVATE_OUTBOUND === 'true') return { address: null };
    const host = String(rawHost || '').trim().replace(/^\[|\]$/g, '');
    if (!host) throw new UnsafeUrlError('A host is required');
    let addresses;
    try {
        addresses = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
    } catch (err) {
        throw new UnsafeUrlError(`Couldn't look up ${host}`);
    }
    if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) {
        throw new UnsafeUrlError('That address points to a private or internal network, which isn\'t allowed');
    }
    return { address: addresses[0].address };
}

async function assertPublicHttpsUrl(raw) {
    let url;
    try {
        url = new URL(String(raw));
    } catch (err) {
        throw new UnsafeUrlError('That is not a valid address');
    }
    if (url.protocol !== 'https:') throw new UnsafeUrlError('The address must start with https://');
    await assertPublicHost(url.hostname);
    return url;
}

module.exports = { assertPublicHttpsUrl, assertPublicHost, isPrivateAddress, UnsafeUrlError };
