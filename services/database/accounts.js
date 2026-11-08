const mongoose = require('mongoose');
const Account = require('../../models/account');
const Transaction = require('../../models/transaction');
const Schedule = require('../../models/schedule');
const Payee = require('../../models/payee');
const StripeConnection = require('../../models/stripeConnection');
const AccountShare = require('../../models/accountShare');
const { encryptNotes, decryptNotes } = require('./notesCrypto');

// notes is encrypted at rest (AES-256-GCM, see utils/secretCrypto.js and
// services/database/notesCrypto.js) — decorate() attaches plaintext back
// onto the in-memory document. `name` stays plaintext — it's the account's
// load-bearing display field, sorted/shown everywhere, not free-form memo text.
function decorate(doc) {
    if (!doc) return doc;
    doc.notes = decryptNotes(doc, doc.owner);
    return doc;
}
function decorateAll(docs) { docs.forEach(decorate); return docs; }

function prepareWrite({ notes, ...rest }, ownerId = rest.owner) {
    const out = { ...rest };
    if (notes !== undefined) Object.assign(out, encryptNotes(notes, ownerId));
    return out;
}

const list = async (ownerId) => decorateAll(await Account.find({ owner: ownerId }).sort({ name: 1 }).exec());
// Every account linked to a given SimpleFIN connection — used by
// services/simplefin/syncService.js to know which local accounts to pull
// transactions into for that connection's sync run.
const findLinkedToSimplefin = async (connectionId, ownerId) => decorateAll(await Account.find({ owner: ownerId, simplefinConnection: connectionId }).exec());
// findOne (not findById) with owner in the filter itself — a request for
// another user's account id resolves to nothing instead of ever loading it.
const findById = async (id, ownerId) => decorate(await Account.findOne({ _id: id, owner: ownerId }).exec());
const create = async (data) => decorate(await Account.create(prepareWrite(data)));
const update = async (id, data, ownerId) => decorate(await Account.findOneAndUpdate({ _id: id, owner: ownerId }, prepareWrite(data, ownerId), { returnDocument: 'after', runValidators: true }).exec());

// Moves the reconcile checkpoint only if it still holds the values the caller read (null matches "never
// reconciled"), so two submits of the same statement can't both advance it. Returns true if this call won.
const advanceReconcileCheckpoint = async (id, ownerId, expected, next) => {
    const result = await Account.updateOne(
        { _id: id, owner: ownerId, lastReconciledBalanceCents: expected.balanceCents, lastReconciledDate: expected.date },
        { $set: { lastReconciledBalanceCents: next.balanceCents, lastReconciledDate: next.date } },
        { runValidators: true }
    ).exec();
    return result.matchedCount === 1;
};

// Everything outside the account's own transactions that still points at it, cleaned up when the account is deleted
// (remove and forceRemove both call this):
//  - shares: an AccountShare left behind would keep granting the person owner-wide access (categories, payees, rules,
//    budget) through "Managing: [owner]" with no account on screen to revoke it from;
//  - schedules on the account can't exist without it, so they go;
//  - a schedule on ANOTHER account that transfers to it, or autopays from it, is switched off and loses the dangling
//    reference (a transfer schedule becomes a plain one; the person can review and re-point it) instead of failing
//    at the next occurrence;
//  - a payee's "Transfer to <account>" shortcut and a Stripe connection's payout account are cleared, not deleted.
async function releaseAccountReferences(id, ownerId) {
    await AccountShare.deleteMany({ account: id }).exec();
    await Schedule.deleteMany({ owner: ownerId, account: id }).exec();
    await Schedule.updateMany({ owner: ownerId, transferAccount: id }, { $set: { transferAccount: null, active: false, autoEnter: false } }).exec();
    await Schedule.updateMany({ owner: ownerId, autopayFromAccount: id }, { $set: { autopayFromAccount: null, autopay: false, active: false, autoEnter: false } }).exec();
    await Payee.updateMany({ owner: ownerId, transferAccount: id }, { transferAccount: null }).exec();
    await StripeConnection.updateMany({ owner: ownerId, payoutAccount: id }, { payoutAccount: null }).exec();
}

const remove = async (id, ownerId) => {
    const inUse = await Transaction.exists({ owner: ownerId, $or: [{ account: id }, { transferAccount: id }] });
    if (inUse) return null;
    const deleted = await Account.findOneAndDelete({ _id: id, owner: ownerId }).exec();
    if (deleted) await releaseAccountReferences(id, ownerId);
    return deleted;
};

// Only for accounts the user has already closed — a hard reset for "this
// account is done and I never want to see it or its history again", not a
// substitute for the normal remove() above (which refuses to touch an
// account with any transaction history, closed or not).
class ForceDeleteError extends Error {}

const forceRemove = async (id, ownerId) => {
    const account = await Account.findOne({ _id: id, owner: ownerId }).exec();
    if (!account) return null;
    if (!account.closed) throw new ForceDeleteError('Only closed accounts can be force-deleted');

    // Transfers store the same transferId on both sides (see
    // services/database/transactions.js's createTransfer) — deleting just
    // this account's own rows would leave the paired row on the other
    // account referencing a transferAccount that no longer exists. Collect
    // those pair ids first so both sides go together.
    const ownTransactions = await Transaction.find({ owner: ownerId, account: id }, { transferId: 1 }).exec();
    const transferIds = ownTransactions.filter(t => t.transferId).map(t => t.transferId);
    await Transaction.deleteMany({ owner: ownerId, $or: [{ account: id }, { transferId: { $in: transferIds } }] }).exec();

    await releaseAccountReferences(id, ownerId);

    return Account.findOneAndDelete({ _id: id, owner: ownerId }).exec();
};

// Current balance = starting balance + signed sum of every transaction
// posted against this account. Split out from balanceFor() below so a
// caller that's already resolved account access some other way (e.g.
// services/database/accountShares.js's resolveAccountAccess, for a shared
// account a collaborator doesn't own) can compute a balance without also
// re-checking ownership here.
const balanceForAccountDoc = async (account) => {
    const [agg] = await Transaction.aggregate([
        { $match: { owner: account.owner, account: account._id } },
        { $group: { _id: null, total: { $sum: '$amountCents' } } }
    ]);
    return account.startingBalanceCents + (agg ? agg.total : 0);
};

const balanceFor = async (accountId, ownerId) => {
    const account = await Account.findOne({ _id: accountId, owner: ownerId }).exec();
    if (!account) return null;
    return balanceForAccountDoc(account);
};

const balancesForAll = async (ownerId) => {
    const accounts = await list(ownerId);
    // .aggregate() bypasses Mongoose's usual query-side ObjectId casting
    // (unlike .find()/.findOne() above) — req.session.userId round-trips
    // through the session store's JSON serialization as a plain string, so
    // this needs an explicit cast or it silently matches nothing.
    const totals = await Transaction.aggregate([
        { $match: { owner: new mongoose.Types.ObjectId(ownerId) } },
        { $group: { _id: '$account', total: { $sum: '$amountCents' } } }
    ]);
    const totalsByAccount = new Map(totals.map(t => [String(t._id), t.total]));
    return accounts.map(a => ({
        account: a,
        balanceCents: a.startingBalanceCents + (totalsByAccount.get(String(a._id)) || 0)
    }));
};

module.exports = {
    advanceReconcileCheckpoint,
    list, findLinkedToSimplefin, findById, create, update, remove, forceRemove, balanceFor, balanceForAccountDoc, balancesForAll, ForceDeleteError,
    // Exported for services/database/accountShares.js, which fetches Account
    // documents directly (resolveAccountAccess, listSharedWithMe) rather than
    // through this file's own find*/update — those need the same
    // decrypt-notes-onto-the-doc treatment before a controller reads `.notes`.
    decorate, decorateAll
};
