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

module.exports = { checkMailHost, pinTransportOptions };
