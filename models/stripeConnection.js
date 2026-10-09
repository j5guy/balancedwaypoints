const mongoose = require('mongoose');

// One Stripe account whose activity is imported into a Balanced account (see
// services/stripe/). Business mode only. The credential is a Stripe
// RESTRICTED key with read-only permissions (rk_...), encrypted at rest like
// the SimpleFIN access URL (utils/secretCrypto.js). Balanced never writes to
// Stripe.
const stripeConnectionSchema = new mongoose.Schema({
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    label: { type: String, trim: true, default: 'Stripe' },
    keyIv: { type: String, required: true },
    keyCiphertext: { type: String, required: true },
    // The Balanced account that mirrors the Stripe balance: charges come in
    // here at their full amount, Stripe's fees and refunds go out, payouts leave.
    account: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', required: true },
    // Where payouts land (your bank account). Each payout becomes a transfer
    // between `account` and this one, so the bank deposit isn't counted as
    // income a second time.
    payoutAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', default: null },
    // true: the bank account's deposits are imported separately (bank sync, CSV
    // or typed in), so a payout is matched to the deposit that shows up there.
    // false: nothing else records the deposit, so the sync adds it itself.
    bankDepositsImported: { type: Boolean, default: true },
    // Optional defaults for imported rows (a rule can still override them).
    incomeCategory: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
    feeCategory: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
    // Newest Stripe balance-transaction timestamp (unix seconds) imported so
    // far; the next sync starts a few days before it.
    lastCreated: { type: Number, default: null },
    lastSyncAt: { type: Date, default: null },
    lastSyncStatus: { type: String, enum: ['ok', 'error'], default: null },
    lastSyncError: { type: String, trim: true, default: null }
}, { timestamps: true });

stripeConnectionSchema.index({ owner: 1 });

module.exports = mongoose.model('StripeConnection', stripeConnectionSchema);
