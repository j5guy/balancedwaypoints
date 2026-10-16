const { wrapEmail, button, escapeHtml } = require('./emailLayout');
const { formatCents } = require('../../utils/money');
const config = require('../../config/config');

// schedule must have account/payee/transferAccount populated (see
// services/database/schedules.js).
function scheduleReminderEmail(schedule, baseUrl = config.appBaseUrl) {
    const dueDate = new Date(schedule.nextDate).toLocaleDateString();
    const accountName = schedule.account && schedule.account.name ? schedule.account.name : 'an account';
    const transferAccountName = schedule.transferAccount && schedule.transferAccount.name ? schedule.transferAccount.name : null;
    const payeeName = !transferAccountName && schedule.payee && schedule.payee.name ? schedule.payee.name : null;
    const suffix = transferAccountName ? ` — transfer to ${transferAccountName}` : (payeeName ? ` — ${payeeName}` : '');

    const bodyHtml = `
        <p><strong>${escapeHtml(schedule.name)}</strong> is due on ${dueDate}${escapeHtml(suffix)}.</p>
        <p>Amount: <strong>${formatCents(schedule.amountCents)}</strong> (${escapeHtml(accountName)})</p>
        ${schedule.notes ? `<p>${escapeHtml(schedule.notes)}</p>` : ''}
        ${button(`${baseUrl}/schedules`, 'View schedules')}
    `;

    return {
        subject: `Balanced Waypoints: "${schedule.name}" is due ${dueDate}`,
        html: wrapEmail({ title: 'Upcoming scheduled transaction', bodyHtml, baseUrl })
    };
}

module.exports = scheduleReminderEmail;
