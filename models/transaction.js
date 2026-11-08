const mongoose = require('mongoose');
const { centsField } = require('../utils/validate');

const CLEARED_STATES = ['pending', 'cleared', 'reconciled'];

// A split line reassigns part of the parent transaction's amount to a
// different category. When splits are present, the parent's own `category`
// is null and sum(splits.amountCents) must equal the parent's amountCents.
const splitSchema = new mongoose.Schema({
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true },
    amountCents: centsField({ required: true }),
    // Business mode: which project this slice of the amount belongs to (see
    // models/project.js). Null for everyone not using it.
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', default: null },
    // Encrypted at rest (AES-256-GCM, see utils/secretCrypto.js and
    // services/database/notesCrypto.js) — a split's memo is as identifying
    // as the parent transaction's own notes below.
    notesIv: { type: String, default: null },
    notesCiphertext: { type: String, default: null }
}, { _id: false });

const transactionSchema = new mongoose.Schema({
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    account: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', required: true },
    date: { type: Date, required: true },
    payee: { type: mongoose.Schema.Types.ObjectId, ref: 'Payee', default: null },
    // Signed integer cents — negative is an outflow, positive is an inflow.
    amountCents: centsField({ required: true }),
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
    splits: { type: [splitSchema], default: [] },
    // Business mode: the project the whole amount belongs to. Null when the
    // transaction is split — each split line carries its own project then,
    // same as `category` above.
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', default: null },
    cleared: { type: String, enum: CLEARED_STATES, default: 'pending' },
    tags: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tag' }], default: [] },
    // Encrypted at rest — see splitSchema's own notesIv/notesCiphertext comment above.
    notesIv: { type: String, default: null },
    notesCiphertext: { type: String, default: null },
    // Set on both sides of a transfer — transferId links the pair so editing/
    // deleting one side can keep the other in sync.
    transferAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null },
    transferId: { type: mongoose.Schema.Types.ObjectId, default: null },
    // Dedup key for CSV/OFX re-import — OFX's FITID directly, or a hash of
    // account+date+amount+payee for CSV (see services/import/dedupe.js).
    importedId: { type: String, default: null },
    // Copy of importedId written only by the SimpleFIN and Stripe syncs (services/simplefin/syncService.js,
    // services/stripe/syncService.js; the Stripe one also keys the bank-side deposit it adds for a payout). The unique
    // partial index below keys on it, so two overlapping syncs (or two servers) can't both insert the same transaction. Kept separate from importedId because CSV fingerprints are legitimately repeated within one file
    // (two identical coffees on one day), so importedId itself can't be unique.
    syncKey: { type: String, default: null },
    // Set when this row was auto-entered by services/schedules/scheduler.js,
    // or manually "posted" from an upcoming occurrence in the register.
    schedule: { type: mongoose.Schema.Types.ObjectId, ref: 'Schedule', default: null },
    // The occurrence date this transaction fulfills, per the schedule's own
    // recurrence — distinct from `date` above, which is when it's actually
    // dated (posting can back/forward-date to today or a custom date). Lets
    // the schedule's upcoming projection know this occurrence is already
    // posted even though it isn't dated on its "natural" schedule date.
    scheduleOccurrenceDate: { type: Date, default: null },
    // Denormalized from the originating schedule at posting time (see
    // services/schedules/scheduler.js and controllers/schedulesController.js's
    // postOccurrence) — lets the register mark this row as an automatic
    // payment without a lookup against the schedule. Purely cosmetic, like
    // `schedule` itself; never affects balance math.
    autopay: { type: Boolean, default: false },
    // Manual display-order override for the register (drag-and-drop) —
    // purely cosmetic, never used for balance math (see
    // services/budget/envelope.js and the register's running-balance
    // calculation, both of which sort by `date` instead). Defaults to the
    // creation timestamp so new transactions land at the top of the
    // register (sorted desc) exactly like before, until manually dragged.
    sortOrder: { type: Number, default: () => Date.now() }
}, { timestamps: true });

transactionSchema.index({ owner: 1, account: 1, date: -1 });
// Manual register order, and the neighbour lookups of manualSortOrderFor() (services/database/transactions.js),
// which sort by exactly these fields. Also serves queries on { owner, account, sortOrder } alone.
transactionSchema.index({ owner: 1, account: 1, sortOrder: -1, date: -1, createdAt: -1 });
transactionSchema.index({ owner: 1, importedId: 1 }, { sparse: true });
transactionSchema.index({ owner: 1, syncKey: 1 }, { unique: true, partialFilterExpression: { syncKey: { $type: 'string' } } });
transactionSchema.index({ owner: 1, category: 1, date: 1 });
// Budget activity for split lines (services/budget/envelope.js activityByCategory, category reports).
transactionSchema.index({ owner: 1, 'splits.category': 1, date: 1 });
transactionSchema.index({ owner: 1, schedule: 1, scheduleOccurrenceDate: 1 }, { sparse: true });
// A schedule occurrence can post at most one row per account (a transfer or
// autopay posts one row on each of two DIFFERENT accounts, hence `account` in
// the key). Backstop against the auto-enter cron posting the same occurrence
// twice when two runs overlap. If duplicates already exist this index can't
// build — run scripts/dedupeScheduledTransactions.js, then restart.
transactionSchema.index(
    { schedule: 1, scheduleOccurrenceDate: 1, account: 1 },
    { unique: true, partialFilterExpression: { schedule: { $type: 'objectId' }, scheduleOccurrenceDate: { $type: 'date' } } }
);

module.exports = mongoose.model('Transaction', transactionSchema);
module.exports.CLEARED_STATES = CLEARED_STATES;
