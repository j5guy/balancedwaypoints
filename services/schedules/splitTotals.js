// A split transaction's lines must add up to its amount. The register enforces it for transactions typed by hand
// (transactionsController) and schedules for new ones and per-occurrence edits, but editing a schedule's amount without its
// split lines used to be accepted: every occurrence then posted a transaction whose amount and split lines disagreed. The
// account balance and the register follow `amountCents` while budget activity and reports follow the split lines, so the
// difference silently fell out of category spending and Ready to Assign drifted with every posted occurrence.
//
// Returns null when there are no splits or they add up, else a message. `fields` is anything with `amountCents` and `splits`
// (a schedule, or an occurrence override).
const MESSAGE = 'Split amounts must add up to the schedule total';

function splitTotalProblem(amountCents, splits) {
    if (!Array.isArray(splits) || splits.length === 0) return null;
    const sum = splits.reduce((total, split) => total + Number(split && split.amountCents), 0);
    return sum === Number(amountCents) ? null : MESSAGE;
}

const occurrenceSplitProblem = (fields) => splitTotalProblem(fields && fields.amountCents, fields && fields.splits);

module.exports = { splitTotalProblem, occurrenceSplitProblem, MESSAGE };
