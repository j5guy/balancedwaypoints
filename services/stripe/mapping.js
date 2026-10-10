// Turns one Stripe balance transaction into the register entries it should
// become. Pure (no I/O) so the rules are easy to read and check.
//
// Every balance transaction moves the Stripe balance by `amount - fee`. To keep
// the Stripe account's register balance equal to the real Stripe balance, each
// one becomes an entry for `amount` plus, when `fee` is not zero, a separate
// fee entry of `-fee`. A charge is the usual case: gross income, plus the
// processing fee as an expense, so reports show real sales and real costs
// instead of the net.
//
//   kind        meaning
//   income      a charge (money in at the full amount)
//   refund      money refunded to a customer (negative)
//   dispute     a dispute or its reversal
//   fee         a Stripe fee (negative), including the fee part of a charge
//   payout      money leaving Stripe for your bank (negative); reconciled with
//               the bank deposit by services/stripe/syncService.js
//   other       anything else (top-ups, adjustments, returned payouts, ...)

const KIND_BY_REPORTING_CATEGORY = {
    charge: 'income',
    refund: 'refund',
    dispute: 'dispute',
    dispute_reversal: 'dispute',
    fee: 'fee',
    payout: 'payout'
};

function kindOf(bt) {
    // payout_reversal (a failed/cancelled payout coming back) is deliberately
    // "other": it is not a payout leaving, and the original payout's transfer
    // is the user's to fix.
    return KIND_BY_REPORTING_CATEGORY[bt.reporting_category] || (bt.type === 'payout' ? 'payout' : 'other');
}

// "Customer name or email - what Stripe says it was for", from the expanded
// source object when there is one.
function describe(bt) {
    const source = bt.source && typeof bt.source === 'object' ? bt.source : {};
    const billing = source.billing_details || {};
    const who = billing.name || billing.email || source.receipt_email || '';
    const what = bt.description || source.description || '';
    return [who, what].filter(Boolean).join(' - ') || `Stripe ${bt.type}`;
}

// Returns [{ suffix, kind, amountCents, notes }]. `suffix` keeps each entry's
// importedId unique within the balance transaction ('' main, ':fee' the fee).
function mapBalanceTransaction(bt) {
    const kind = kindOf(bt);
    const text = describe(bt);
    const entries = [];

    if (bt.amount !== 0) {
        entries.push({
            suffix: kind === 'payout' ? ':payout' : '',
            kind,
            amountCents: bt.amount,
            notes: kind === 'payout' ? `Stripe payout${bt.description ? ` - ${bt.description}` : ''}` : text
        });
    }
    if (bt.fee) {
        entries.push({ suffix: ':fee', kind: 'fee', amountCents: -bt.fee, notes: `Stripe fee: ${text}` });
    }
    return entries;
}

module.exports = { mapBalanceTransaction, kindOf };
