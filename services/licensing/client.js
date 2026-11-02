const { appName, serverUrls } = require('../../config/licensing');

// Tries each configured server in order, falling through to the next only on
// a genuine reachability problem (network error, timeout, 5xx) — never on a
// definitive 404/403 answer, which returns immediately instead of being
// treated as "this server is down". If every server in the list fails, the
// caller sees the last one's error, same as the single-server case always
// did — gate.js's revalidate() already treats that as "unreachable" and
// keeps whatever license state was last cached, so an all-down list
// degrades exactly like a single down server always has. No shared secret
// is sent — see config/licensing.js's comment for why not.
async function post(path, body) {
    if (!serverUrls.length) throw new Error('LICENSE_SERVER_URL is not configured');

    let lastErr;
    for (const serverUrl of serverUrls) {
        try {
            const res = await fetch(`${serverUrl}${path}`, {
                method: 'POST',
                headers: {
                    'content-type': 'application/json'
                },
                body: JSON.stringify(body),
                signal: AbortSignal.timeout(10_000)
            });
            // A 403/404 only counts as the licensing app's own answer when it is JSON with valid: false
            // (isDefinitiveDenial, below). A Cloudflare/proxy page or any other unexpected answer
            // throws, so it falls through to the next server and finally to "unreachable".
            const contentType = res.headers && res.headers.get ? res.headers.get('content-type') : '';
            const data = await res.json().catch(() => null);
            if (isDefinitiveDenial(res.status, contentType, data)) return data;
            if (!res.ok) {
                throw new Error((data && typeof data === 'object' && data.error) || `Licensing service returned ${res.status}`);
            }
            if (!data || typeof data !== 'object' || Array.isArray(data)) {
                throw new Error('Licensing service sent a response this server could not read');
            }
            return data;
        } catch (err) {
            lastErr = err;
        }
    }
    throw lastErr;
}


function validateKey(key, instanceId) {
    return post('/api/validate', { app: appName, key, instanceId });
}

function startCheckout(email) {
    return post('/api/checkout', { app: appName, email });
}

// A 403/404 is a definitive answer ("this key isn't valid") only when it is the licensing
// app's own: /api/validate answers 404 for an unknown key and 403 for a key that belongs to
// another app, always as JSON with valid: false. The public hostname is behind Cloudflare,
// which answers 403 with an HTML page for WAF blocks, bot checks and challenges, and a
// misrouted mirror or proxy answers 404; treating those as "revoked" would lock every
// install out at once.
function isDefinitiveDenial(status, contentType, data) {
    return (status === 403 || status === 404)
        && /^application\/json\b/i.test(String(contentType || ''))
        && !!data && typeof data === 'object' && data.valid === false;
}

module.exports = { validateKey, startCheckout, isDefinitiveDenial };
