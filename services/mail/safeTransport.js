// Mail server addresses typed in by a person (My Account > Mail Server, Admin > Mail Server) are an SSRF
// vector: nodemailer would open a TCP connection to whatever host was entered, including the machine's own
// services and the cloud metadata address. This checks the host with utils/safeUrl.js and then connects to
// the address that was checked (certificate name still verified against the host), so a DNS answer that
// changes between the check and the connection can't redirect it. ALLOW_PRIVATE_OUTBOUND=true skips both.
const net = require('net');
const { assertPublicHost } = require('../../utils/safeUrl');

// Throws UnsafeUrlError if the host is private or can't be resolved.
async function checkMailHost(host) {
    await assertPublicHost(host);
}

// Returns nodemailer options that connect to the checked address.
async function pinTransportOptions(options) {
    const { address } = await assertPublicHost(options.host);
    if (!address || net.isIP(String(options.host).trim())) return { ...options, host: address || options.host };
    return { ...options, host: address, tls: { ...(options.tls || {}), servername: options.host } };
}

// Whether a connection that is not TLS from the start must upgrade with STARTTLS before the password is sent. Without
// it nodemailer only upgrades when the server offers to, so a server that stays quiet gets the login in clear text.
// Port 25 is server-to-server relay and often has no TLS; ALLOW_PRIVATE_OUTBOUND=true is the operator saying the mail
// relay is on a network they trust, the same setting that lets such a host be used at all.
function requireTls({ port, secure }) {
    if (secure) return false;
    if (Number(port) === 25) return false;
    return process.env.ALLOW_PRIVATE_OUTBOUND !== 'true';
}

module.exports = { checkMailHost, pinTransportOptions, requireTls };
