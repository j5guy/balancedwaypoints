// Invoice totals and the derived status, kept in one place so the API, the
// printable page and the emailed copy can never disagree. All money is integer
// cents; a line's total is rounded once, per line.

function lineTotalCents(line) {
    return Math.round(Number(line.quantity) * Number(line.unitPriceCents));
}

function totalCents(invoice) {
    return (invoice.lines || []).reduce((sum, line) => sum + lineTotalCents(line), 0);
}

function paidCents(invoice) {
    return (invoice.payments || []).reduce((sum, p) => sum + p.amountCents, 0);
}

function balanceCents(invoice) {
    return totalCents(invoice) - paidCents(invoice);
}

// A bare calendar day, compared as a UTC day so "due today" is not overdue.
function startOfUtcDay(date) {
    const d = new Date(date);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

// void and draft are as stored. A sent invoice is paid once payments cover the
// total, partial if some money has come in, overdue if still unpaid past its
// due date (overdue wins over partial — it is what needs attention), else sent.
function derivedStatus(invoice, now = Date.now()) {
    if (invoice.status === 'void' || invoice.status === 'draft') return invoice.status;
    const total = totalCents(invoice);
    const paid = paidCents(invoice);
    if (total > 0 && paid >= total) return 'paid';
    if (invoice.dueDate && startOfUtcDay(invoice.dueDate) < startOfUtcDay(now)) return 'overdue';
    if (paid > 0) return 'partial';
    return 'sent';
}

module.exports = { lineTotalCents, totalCents, paidCents, balanceCents, derivedStatus };
