const { currencySymbol } = require('../../config/config');
const { lineTotalCents, totalCents, paidCents, balanceCents } = require('../../utils/invoiceMath');

function esc(value) {
    return String(value == null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function money(cents) {
    return `${cents < 0 ? '-' : ''}${currencySymbol}${(Math.abs(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function day(date) {
    return date ? new Date(date).toISOString().slice(0, 10) : '';
}

// The emailed copy of an invoice, sent through the user's own mail server (see
// controllers/invoicesController.js). Deliberately NOT branded as Balanced
// Waypoints: it goes to the user's customer under the user's own name.
// `fromName` is the entity or the user's display name.
function invoiceEmail(invoice, fromName) {
    const rows = invoice.lines.map((line) => `
        <tr>
            <td style="padding:6px 8px;border-bottom:1px solid #eee;">${esc(line.description)}</td>
            <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right;">${esc(line.quantity)}</td>
            <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right;">${money(line.unitPriceCents)}</td>
            <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right;">${money(lineTotalCents(line))}</td>
        </tr>`).join('');
    const paid = paidCents(invoice);

    const html = `
    <div style="font-family:-apple-system,Helvetica,Arial,sans-serif;max-width:640px;margin:0 auto;padding:24px;color:#22282A;">
        <h1 style="font-size:1.4rem;margin:0 0 4px;">Invoice ${esc(invoice.number)}</h1>
        <p style="margin:0 0 16px;color:#666F72;">From ${esc(fromName)}</p>
        <p style="margin:0 0 16px;">
            Issued ${esc(day(invoice.issueDate))}${invoice.dueDate ? `<br>Due ${esc(day(invoice.dueDate))}` : ''}
        </p>
        <table style="width:100%;border-collapse:collapse;font-size:0.95rem;">
            <thead><tr>
                <th style="text-align:left;padding:6px 8px;border-bottom:2px solid #ccc;">Description</th>
                <th style="text-align:right;padding:6px 8px;border-bottom:2px solid #ccc;">Qty</th>
                <th style="text-align:right;padding:6px 8px;border-bottom:2px solid #ccc;">Price</th>
                <th style="text-align:right;padding:6px 8px;border-bottom:2px solid #ccc;">Amount</th>
            </tr></thead>
            <tbody>${rows}</tbody>
        </table>
        <p style="text-align:right;margin:16px 0 0;font-size:1rem;">
            Total ${money(totalCents(invoice))}
            ${paid ? `<br>Paid ${money(paid)}` : ''}
            <br><strong>Balance due ${money(balanceCents(invoice))}</strong>
        </p>
        ${invoice.notes ? `<p style="margin-top:24px;white-space:pre-wrap;">${esc(invoice.notes)}</p>` : ''}
    </div>`;
    return { subject: `Invoice ${invoice.number} from ${fromName}`, html };
}

module.exports = invoiceEmail;
