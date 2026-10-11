const { wrapEmail, button } = require('./emailLayout');
const config = require('../../config/config');

function passwordResetEmail(token, baseUrl = config.appBaseUrl) {
    const url = `${baseUrl}/auth/reset-password?token=${encodeURIComponent(token)}`;
    const bodyHtml = `
        <p>Someone asked to reset the password for this Balanced Waypoints account. If that was you, choose a new one with the button below. The link works once and expires in one hour.</p>
        ${button(url, 'Choose a new password')}
        <p style="color:#666F72;font-size:0.85rem;">If you didn't ask for this, you can ignore this email. Your password has not changed.</p>
    `;
    return {
        subject: 'Balanced Waypoints: reset your password',
        html: wrapEmail({ title: 'Reset your password', bodyHtml, baseUrl })
    };
}

module.exports = passwordResetEmail;
