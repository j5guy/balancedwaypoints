// Minimal read-only Stripe REST client — plain HTTPS with the user's own
// restricted key, so there is no Stripe SDK to install. Only GET requests.
const API = 'https://api.stripe.com/v1';
const MAX_PAGES = 100; // 100 per page -> 10,000 balance transactions per sync, a safety stop

async function get(key, path, params) {
    const url = new URL(API + path);
    for (const [name, value] of params || []) url.searchParams.append(name, value);
    const res = await fetch(url, {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(20_000)
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
        const message = (body.error && body.error.message) || `Stripe returned ${res.status}`;
        throw new Error(message);
    }
    return body;
}

// Cheap call that proves the key works (and has Balance read access).
async function verifyKey(key) {
    const balance = await get(key, '/balance');
    return { livemode: !!balance.livemode };
}

// Balance transactions created at or after `createdGte` (unix seconds), oldest
// first. The charge/payout behind each one is expanded so rows can be labelled
// with the customer. Needs the key to be able to read charges and payouts too.
async function listBalanceTransactions(key, { createdGte }) {
    const all = [];
    let startingAfter = null;
    for (let page = 0; page < MAX_PAGES; page++) {
        const params = [['limit', '100'], ['expand[]', 'data.source']];
        if (createdGte) params.push(['created[gte]', String(createdGte)]);
        if (startingAfter) params.push(['starting_after', startingAfter]);
        const body = await get(key, '/balance_transactions', params);
        all.push(...body.data);
        if (!body.has_more || !body.data.length) break;
        startingAfter = body.data[body.data.length - 1].id;
    }
    return all.sort((a, b) => a.created - b.created || (a.id < b.id ? -1 : 1));
}

module.exports = { verifyKey, listBalanceTransactions };
