const support = require('../config/support');
const pkg = require('../package.json');
const logger = require('../utils/logger');
const usersDb = require('../services/database/users');

const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_WINDOW = 5;
const attemptsByIp = new Map(); // in-memory, like helpController.js

// General feedback, not a request for help: relayed to Answered's Comments board (POST /api/comments), where
// staff review it by app. No ticket is opened and no reply is promised, so the email is optional.
function render(res, { values = {}, error = null, sent = false, status = 200 }) {
    res.status(status).render('help/comment', { title: 'Leave a comment', values, error, sent });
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
    if (body.website) return render(res, { sent: true });

    const now = Date.now();
    const attempts = (attemptsByIp.get(req.ip) || []).filter(t => now - t < WINDOW_MS);
    if (attempts.length >= MAX_PER_WINDOW) {
        return render(res, { values: body, error: 'Too many requests — please try again later.', status: 429 });
    }
    attempts.push(now);
    attemptsByIp.set(req.ip, attempts);

    try {
        const r = await fetch(`${support.answeredUrl}/api/comments`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                app: support.appSlug,
                message: body.message,
                name: body.name,
                email: body.email,
                context: { mode: 'self-hosted', appVersion: pkg.version }
            }),
            signal: AbortSignal.timeout(10000)
        });
        const data = await r.json().catch(() => ({}));
        if (r.status === 201 && data.ok) return render(res, { sent: true });
        if (r.status === 400) return render(res, { values: body, error: data.error || 'Please check the form.', status: 400 });
        throw new Error('Answered returned HTTP ' + r.status);
    } catch (err) {
        logger.error('comment: submit failed: ' + err.message);
        render(res, { values: body, error: `We couldn't send your comment right now. Please email ${support.email} instead.`, status: 502 });
    }
}

module.exports = { show, submit };
