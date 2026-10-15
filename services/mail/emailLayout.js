const config = require('../../config/config');

// baseUrl: the address shown in the footer — callers pass the recipient's
// resolved one (services/settings/appUrl.js's resolveBaseUrl).
function wrapEmail({ title, bodyHtml, baseUrl = config.appBaseUrl }) {
    return `
    <div style="font-family:-apple-system,Helvetica,Arial,sans-serif;max-width:520px;margin:0 auto;padding:32px 24px;background:#F6F5F1;color:#22282A;">
        <div style="text-align:center;margin-bottom:24px;">
            <div style="font-size:1.2rem;font-weight:700;color:#22282A;">Balanced Waypoints</div>
        </div>
        <div style="background:#FFFFFF;border-radius:12px;padding:28px;">
            <h1 style="font-size:1.3rem;margin:0 0 16px;color:#22282A;">${title}</h1>
            ${bodyHtml}
        </div>
        <p style="text-align:center;color:#666F72;font-size:0.8rem;margin-top:24px;">
            Balanced Waypoints — ${baseUrl}
        </p>
    </div>`;
}

function button(url, label) {
    return `<a href="${url}" style="display:inline-block;background:#1B6E6E;color:#ffffff;text-decoration:none;` +
        `padding:12px 24px;border-radius:999px;font-weight:600;margin:16px 0;">${label}</a>`;
}

// Escapes text a person typed (names, notes, error text) before it goes into an email body.
function escapeHtml(value) {
    return String(value == null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

module.exports = { wrapEmail, button, escapeHtml };
