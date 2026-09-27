const support = require('../config/support');
const pkg = require('../package.json');
const logger = require('../utils/logger');
const usersDb = require('../services/database/users');

const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_WINDOW = 5;
const attemptsByIp = new Map(); // in-memory, like middleware/demoRateLimit.js

// Ticket types come from Answered's registry; if it can't be reached the form
// falls back to these (slugs are the ones an app sends — see answered/README.md)
const FALLBACK_TYPES = [
    { slug: 'bug', name: 'Something is broken' },
    { slug: 'question', name: 'A question' },
    { slug: 'feature', name: 'A feature request' }
];

async function loadTypes() {
    try {
        const res = await fetch(`${support.answeredUrl}/api/registry`, { signal: AbortSignal.timeout(4000) });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const { types } = await res.json();
        if (Array.isArray(types) && types.length) return types;
    } catch (err) {
        logger.warn('help: could not load ticket types from Answered: ' + err.message);
    }
    return FALLBACK_TYPES;
}

async function render(res, { values = {}, error = null, sent = null, status = 200 }) {
    res.status(status).render('help/index', {
        title: 'Help',
        supportEmail: support.email,
        types: await loadTypes(),
        values,
        error,
        sent
    });
}

async function show(req, res) {
    let name = '';
    let email = '';
    if (req.session.userId) {
        const user = await usersDb.findById(req.session.userId);
        if (user) {
            name = user.displayName || '';
            email = user.email || '';
        }
    }
    render(res, { values: { name, email } });
}

async function submit(req, res) {
    const body = req.body || {};
    // Honeypot: bots fill the hidden field; give them a fake success
    if (body.website) return render(res, { sent: { number: 0 } });

    const now = Date.now();
    const attempts = (attemptsByIp.get(req.ip) || []).filter(t => now - t < WINDOW_MS);
    if (attempts.length >= MAX_PER_WINDOW) {
        return render(res, { values: body, error: 'Too many requests — please try again later, or email us.', status: 429 });
    }
    attempts.push(now);
    attemptsByIp.set(req.ip, attempts);

    try {
        const r = await fetch(`${support.answeredUrl}/api/tickets`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                app: support.appSlug,
                type: body.type,
                subject: body.subject,
                message: body.message,
                name: body.name,
                email: body.email,
                context: { mode: 'self-hosted', appVersion: pkg.version }
            }),
            signal: AbortSignal.timeout(10000)
        });
        const data = await r.json().catch(() => ({}));
        if (r.status === 201 && data.ok) return render(res, { sent: data });
        if (r.status === 400) return render(res, { values: body, error: data.error || 'Please check the form.', status: 400 });
        throw new Error('Answered returned HTTP ' + r.status);
    } catch (err) {
        logger.error('help: ticket submit failed: ' + err.message);
        render(res, { values: body, error: `We couldn't send your ticket right now. Please email ${support.email} instead.`, status: 502 });
    }
}

module.exports = { show, submit };
