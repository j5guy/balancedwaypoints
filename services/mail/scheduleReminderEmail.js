const { wrapEmail, button, escapeHtml } = require('./emailLayout');
const { formatCents } = require('../../utils/money');
const config = require('../../config/config');
const { effectiveOccurrence } = require('../schedules/occurrenceOverrides');

// schedule must have account/payee/transferAccount populated (see
// services/database/schedules.js).
function scheduleReminderEmail(schedule, baseUrl = config.appBaseUrl) {
    // The next occurrence as it will really post: an edit of "this and every occurrence after" (or a moved or
    // re-worded one) lives in an override, not in the schedule's own fields.
    const next = effectiveOccurrence(schedule, schedule.nextDate);
    const dueDate = next.date.toLocaleDateString();
    const accountName = schedule.account && schedule.account.name ? schedule.account.name : 'an account';
    const transferAccountName = schedule.transferAccount && schedule.transferAccount.name ? schedule.transferAccount.name : null;
    const payeeName = !transferAccountName && next.payee && next.payee.name ? next.payee.name : null;
    const suffix = transferAccountName ? ` — transfer to ${transferAccountName}` : (payeeName ? ` — ${payeeName}` : '');

    const bodyHtml = `
        <p><strong>${escapeHtml(schedule.name)}</strong> is due on ${dueDate}${escapeHtml(suffix)}.</p>
        <p>Amount: <strong>${formatCents(next.amountCents)}</strong> (${escapeHtml(accountName)})</p>
        ${next.notes ? `<p>${escapeHtml(next.notes)}</p>` : ''}
        ${button(`${baseUrl}/schedules`, 'View schedules')}
    `;

    return {
        subject: `Balanced Waypoints: "${schedule.name}" is due ${dueDate}`,
        html: wrapEmail({ title: 'Upcoming scheduled transaction', bodyHtml, baseUrl })
    };
}

module.exports = scheduleReminderEmail;
