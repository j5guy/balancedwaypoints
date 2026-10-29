const mongoose = require('mongoose');
const { centsField } = require('../utils/validate');

const INVOICE_STATUSES = ['draft', 'sent', 'void'];
const PAYMENT_METHODS = ['check', 'ach', 'card', 'cash', 'other'];

// One billed line. The description is encrypted at rest like any other memo
// (AES-256-GCM, see services/database/invoices.js). `category`/`project`
// are optional bookkeeping hints for the income this line represents.
const lineSchema = new mongoose.Schema({
    descriptionIv: { type: String, default: null },
    descriptionCiphertext: { type: String, default: null },
    quantity: { type: Number, required: true, default: 1 },
    unitPriceCents: { type: Number, required: true, default: 0 },
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', default: null }
}, { _id: false });

// Money received against the invoice. `transaction` links the register
// deposit it arrived as (so nothing is counted twice — the deposit is already
// in the register and in the Business reports); null means "recorded here
// only". Recording a payment never creates or edits a register transaction.
const paymentSchema = new mongoose.Schema({
    date: { type: Date, required: true },
    amountCents: centsField({ required: true }),
    method: { type: String, enum: PAYMENT_METHODS, default: 'other' },
    transaction: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', default: null }
});

const invoiceSchema = new mongoose.Schema({
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    entity: { type: mongoose.Schema.Types.ObjectId, ref: 'Entity', default: null },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
    // Human-facing invoice number, unique per owner (e.g. INV-0007).
    number: { type: String, required: true, trim: true },
    // draft -> sent -> (void). Paid / partial / overdue are derived from the
    // payments and due date (utils/invoiceMath.js), never stored.
    status: { type: String, enum: INVOICE_STATUSES, default: 'draft' },
    issueDate: { type: Date, required: true },
    dueDate: { type: Date, default: null },
    lines: { type: [lineSchema], default: [] },
    payments: { type: [paymentSchema], default: [] },
    notesIv: { type: String, default: null },
    notesCiphertext: { type: String, default: null },
    sentAt: { type: Date, default: null },
    // Bumped by every write to the invoice (services/database/invoices.js). A write that depends on what the
    // controller read (a payment against the balance, void, a change to lines) is made conditional on it, so a
    // request that raced another one finds the document changed and re-checks instead of writing on stale numbers.
    // Invoices from before it existed have none, which reads as 0.
    rev: { type: Number, default: 0 }
}, { timestamps: true });

invoiceSchema.index({ owner: 1, number: 1 }, { unique: true });
invoiceSchema.index({ owner: 1, status: 1, dueDate: 1 });
invoiceSchema.index({ owner: 1, 'payments.transaction': 1 }, { sparse: true });

module.exports = mongoose.model('Invoice', invoiceSchema);
module.exports.INVOICE_STATUSES = INVOICE_STATUSES;
module.exports.PAYMENT_METHODS = PAYMENT_METHODS;
