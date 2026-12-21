const mongoose = require('mongoose');
const Transaction = require('../../models/transaction');
const Account = require('../../models/account');
const Schedule = require('../../models/schedule');
require('../../models/project'); // registers the model populateOpts' project paths refer to
const { encryptNotes, decryptNotes, decryptSplitsInPlace, encryptSplitsForWrite } = require('./notesCrypto');
const { endOfDay } = require('../../utils/dateRange');
const { decorate: decoratePayee } = require('./payees');
const logger = require('../../utils/logger');

const populateOpts = ['payee', 'category', 'tags', 'splits.category', 'project', 'splits.project'];

// 'newest'/'oldest' sort strictly by date FIRST — a batch import (or any
// other bulk create) assigns sortOrder by insertion order, not by the date
// on each row, so leading with sortOrder here would scramble a register
// that was imported out of chronological order. sortOrder only comes in as
// the tiebreaker for same-date rows, where it reflects the order they were
// entered/imported in (see models/transaction.js's default and
// controllers/importController.js's commit(), which assigns strictly
// decreasing values matching the CSV's own row order) — same direction in
// both modes (descending = earliest-entered-or-imported-of-that-day shown
// first) so a same-day cluster reads the same way regardless of which end
// of the date range you're sorting from. 'manual' is the drag-and-drop
// override for anyone who wants a fully hand-arranged order instead.
const SORTS = {
    newest: { date: -1, sortOrder: -1, createdAt: -1 },
    oldest: { date: 1, sortOrder: -1, createdAt: -1 },
    manual: { sortOrder: -1, date: -1, createdAt: -1 }
};

// notes/splits[].notes are encrypted at rest (AES-256-GCM, see
// utils/secretCrypto.js and services/database/notesCrypto.js) — decorate()
// attaches plaintext back onto the in-memory document. Also decrypts a
// populated `payee` ref — populate() only pulls the stored
// nameIv/nameCiphertext, it doesn't run it through payees.js's own decorate().
function decorate(doc) {
    if (!doc) return doc;
    doc.notes = decryptNotes(doc, doc.owner);
    decryptSplitsInPlace(doc.splits, doc.owner);
    if (doc.payee && doc.payee.nameIv !== undefined) decoratePayee(doc.payee);
    return doc;
}
function decorateAll(docs) { docs.forEach(decorate); return docs; }

// Builds the fields to write from a payload that may carry notes/splits
// (create sends both, update only whichever were actually submitted).
function prepareWrite({ notes, splits, ...rest }, ownerId = rest.owner) {
    const out = { ...rest };
    if (notes !== undefined) Object.assign(out, encryptNotes(notes, ownerId));
    if (splits !== undefined) out.splits = encryptSplitsForWrite(splits, ownerId);
    return out;
}

const list = async (ownerId, { account, category, project, tag, payee, from, to, limit, sort } = {}) => {
    const query = { owner: ownerId };
    if (account) query.account = account;
    if (category) query.$or = [{ category }, { 'splits.category': category }];
    if (project) query.$and = [{ $or: [{ project }, { 'splits.project': project }] }];
    if (tag) query.tags = tag;
    if (payee) query.payee = payee;
    if (from || to) {
        query.date = {};
        if (from) query.date.$gte = new Date(from);
        if (to) query.date.$lte = new Date(endOfDay(to));
    }
    let cursor = Transaction.find(query).sort(SORTS[sort] || SORTS.newest).populate(populateOpts);
    if (limit) cursor = cursor.limit(limit);
    return decorateAll(await cursor.exec());
};

const findById = async (id, ownerId) => decorate(await Transaction.findOne({ _id: id, owner: ownerId }).populate(populateOpts).exec());
// No owner filter — for controllers/transactionsController.js's id-scoped
// actions (get/update/remove/reorder), which now need to read a
// transaction's `account` FIRST, then resolve access via
// services/database/accountShares.js's resolveAccountAccess (a collaborator
// isn't the transaction's `owner`, so the owner-scoped findById above can't
// be used until access — and the real owner — is known).
const findByIdRaw = async (id) => decorate(await Transaction.findById(id).populate(populateOpts).exec());
// accountId (optional): only that account's rows. The CSV/OFX imports pass it (their ids are per account); the bank syncs don't.
const findByImportedIds = (importedIds, ownerId, accountId = null) => Transaction.find({ owner: ownerId, ...(accountId ? { account: accountId } : {}), importedId: { $in: importedIds } }).exec();
// For services/simplefin/syncService.js's first-sync starting-balance
// reconciliation — needs to know whether an account had any activity at all
// before this sync's own imports land, so it can't just check the post-
// import count.
const existsForAccount = (accountId, ownerId) => Transaction.exists({ owner: ownerId, account: accountId });

// When the caller doesn't supply an explicit sortOrder (the CSV/OFX import
// and SimpleFIN sync paths do, to preserve each row's original order — see
// the comment on SORTS above), a new/posted transaction needs to land among
// its account's existing rows by DATE rather than falling back to the
// schema's Date.now() default (models/transaction.js). Date.now() is always
// greater than any sortOrder a manual drag-and-drop reorder() assigns (small
// integers), so without this a backdated add or scheduled post would always
// jump to the very top of a manually-ordered register (SORTS.manual sorts
// sortOrder FIRST) regardless of its actual date — this only matters under
// 'manual' sort, since 'newest'/'oldest' already sort by date first.
const MANUAL_ORDER = { sortOrder: -1, date: -1, createdAt: -1 };
const REVERSE_MANUAL_ORDER = { sortOrder: 1, date: 1, createdAt: 1 };
const DAY_MS = 24 * 60 * 60 * 1000;
const sameCalendarDay = (a, b) => Math.floor(new Date(a).getTime() / DAY_MS) === Math.floor(new Date(b).getTime() / DAY_MS);

// Finds the row the new one goes directly below (the first row, in manual order, dated on or before the new date)
// and the row directly above that one, then takes the midpoint — two single-row index lookups instead of loading
// the account's whole history. Same result as walking the full list: the first row in manual order with
// date <= newDate is the highest-ranked among those with date <= newDate, and the row before it is the lowest-ranked
// of those ranking higher.
const manualSortOrderFor = async (accountId, ownerId, date, excludeId = null) => {
    const base = { owner: ownerId, account: accountId };
    if (excludeId) base._id = { $ne: excludeId };
    const pick = (query, sort) => Transaction.findOne(query).select('sortOrder date createdAt').sort(sort).lean().exec();

    const below = await pick({ ...base, date: { $lte: new Date(date) } }, MANUAL_ORDER);
    const above = below
        ? await pick({
            ...base,
            $or: [
                { sortOrder: { $gt: below.sortOrder } },
                { sortOrder: below.sortOrder, date: { $gt: below.date } },
                { sortOrder: below.sortOrder, date: below.date, createdAt: { $gt: below.createdAt } }
            ]
        }, REVERSE_MANUAL_ORDER)
        : await pick(base, REVERSE_MANUAL_ORDER);

    if (above && below) return (above.sortOrder + below.sortOrder) / 2;
    if (below) return below.sortOrder + 1;
    if (above) return above.sortOrder - 1;
    return Date.now();
};

const create = async (data) => {
    const sortOrder = data.sortOrder !== undefined
        ? data.sortOrder
        : await manualSortOrderFor(data.account, data.owner, data.date);
    return decorate(await Transaction.create({ ...prepareWrite(data), sortOrder }));
};
// Re-derives sortOrder when the date is changing, same as create()'s own
// manualSortOrderFor call — otherwise a manually-sorted register would leave
// the row pinned at its old sortOrder position after an edit moves its date,
// even though 'manual' sort places sortOrder ahead of date (see SORTS above).
// `unlessReconciled` adds cleared != 'reconciled' to the write filter; the result is then null if the row was
// reconciled in the meantime (or doesn't exist).
const update = async (id, data, ownerId, { unlessReconciled = false } = {}) => {
    if (data.date !== undefined) {
        const existing = await Transaction.findOne({ _id: id, owner: ownerId }).select('account date').lean();
        if (existing) {
            const account = data.account !== undefined ? data.account : existing.account;
            // The register sends the whole row on every save, so the date is usually the one already stored; the
            // row keeps its place then (including a hand-arranged one).
            const moved = String(account) !== String(existing.account) || !sameCalendarDay(data.date, existing.date);
            if (moved) data = { ...data, sortOrder: await manualSortOrderFor(account, ownerId, data.date, id) };
        }
    }
    const filter = unlessReconciled ? { _id: id, owner: ownerId, cleared: { $ne: 'reconciled' } } : { _id: id, owner: ownerId };
    return decorate(await Transaction.findOneAndUpdate(filter, prepareWrite(data, ownerId), { returnDocument: 'after', runValidators: true }).populate(populateOpts).exec());
};
const remove = (id, ownerId) => Transaction.findOneAndDelete({ _id: id, owner: ownerId }).exec();

// Finishes a Reconcile session (see controllers/transactionsController.js's
// finishReconcile) — flips every checked transaction to 'reconciled' in one
// go. Scoped to BOTH account and owner (not just id + owner, unlike
// update()/remove() above) so a tampered id list from the client can't
// reach into a different account than the one the reconcile session itself
// was authorized against.
// The filter skips rows that are already reconciled, so a double-submit can't flip them twice; the caller
// compares the returned modifiedCount with ids.length (finishReconcile does).
const markReconciled = async (ids, accountId, ownerId) => {
    const result = await Transaction.updateMany({ _id: { $in: ids }, account: accountId, owner: ownerId, cleared: { $ne: 'reconciled' } }, { cleared: 'reconciled' }).exec();
    return result.modifiedCount;
};
// Undoes markReconciled for rows that went from `previous` to 'reconciled' (finishReconcile's rollback).
const revertReconciled = (ids, accountId, ownerId, previous) =>
    Transaction.updateMany({ _id: { $in: ids }, account: accountId, owner: ownerId, cleared: 'reconciled' }, { cleared: previous }).exec();

// Unreconciling a transaction can't just flip its own `cleared` flag back —
// the account's lastReconciledBalanceCents is a single running checkpoint
// over every transaction reconciled so far (see
// controllers/transactionsController.js's reconcileCandidates/finishReconcile),
// not a per-transaction record, so this transaction's own amount needs
// backing out of it or it'd get double-counted (still baked into the
// checkpoint, AND reappearing as a reconcile candidate). Deliberately
// surgical rather than cascading — every OTHER already-reconciled
// transaction on this account, and lastReconciledDate itself, are left
// exactly as they were; only this one drops back to 'cleared' and reappears
// as a future candidate, adding its amount back in once it's checked off
// again. Returns null if the transaction isn't actually reconciled.
//
// Both writes are single atomic updates: the flip only matches a row that is still 'reconciled' (so a
// double-click or a second tab gets null and backs nothing out twice), and the checkpoint is adjusted with
// $inc (so two different unreconciles can't overwrite each other's result).
const unreconcile = async (id, ownerId) => {
    const target = await Transaction.findOneAndUpdate({ _id: id, owner: ownerId, cleared: 'reconciled' }, { cleared: 'cleared' }).exec();
    if (!target) return null;

    await Account.updateOne(
        { _id: target.account, owner: ownerId, lastReconciledBalanceCents: { $ne: null } },
        { $inc: { lastReconciledBalanceCents: -target.amountCents } }
    ).exec();

    return decorate(await Transaction.findOne({ _id: id, owner: ownerId }).populate(populateOpts).exec());
};

// Both sides of a transfer share a transferId so editing/deleting one can
// keep the other in sync (see updateTransferPair/removeTransferPair below).
// `schedule`/`scheduleOccurrenceDate` are optional — set on both legs when
// this transfer fulfills a transfer schedule (see
// services/schedules/scheduler.js and controllers/schedulesController.js's
// postOccurrence), same two fields a plain scheduled transaction gets.
// Both legs are marked cleared immediately — a transfer moves money between
// two of your own accounts, so unlike a regular transaction there's no
// external institution whose posting you're waiting to reconcile against.
// Saves the two legs of a transfer (or autopay) pair as one unit. Model.create([a, b]) saves each document on
// its own, so when one leg fails (a duplicate-occurrence E11000 from an overlapping run, a validation error)
// the other could already be saved and leave an orphan half-pair that can't be edited. insertMany stops at the
// first failure; whatever it did save for this transferId is then deleted before the error is rethrown. The
// delete is scoped to this call's own transferId, so a pair another run saved is never touched.
const insertPair = async (docs, transferId, ownerId) => {
    try {
        return await Transaction.insertMany(docs, { ordered: true });
    } catch (err) {
        await Transaction.deleteMany({ transferId, owner: ownerId }).exec().catch((cleanupErr) => {
            logger.error(`Transfer cleanup failed for ${transferId}: ${cleanupErr.message}`);
        });
        throw err;
    }
};

const createTransfer = async ({ owner, fromAccount, toAccount, date, amountCents, notes, schedule = null, scheduleOccurrenceDate = null }) => {
    const transferId = new mongoose.Types.ObjectId();
    const encryptedNotes = encryptNotes(notes, owner);
    const [outSortOrder, inSortOrder] = await Promise.all([
        manualSortOrderFor(fromAccount, owner, date),
        manualSortOrderFor(toAccount, owner, date)
    ]);
    const [outgoing, incoming] = await insertPair([
        { owner, account: fromAccount, transferAccount: toAccount, date, amountCents: -Math.abs(amountCents), transferId, ...encryptedNotes, schedule, scheduleOccurrenceDate, cleared: 'cleared', sortOrder: outSortOrder },
        { owner, account: toAccount, transferAccount: fromAccount, date, amountCents: Math.abs(amountCents), transferId, ...encryptedNotes, schedule, scheduleOccurrenceDate, cleared: 'cleared', sortOrder: inSortOrder }
    ], transferId, owner);
    return { outgoing: decorate(outgoing), incoming: decorate(incoming) };
};

// Turns a stored row into one leg of a transfer and adds the other leg. The row is changed in place rather than
// replaced: its importedId/syncKey are all that stop the next bank sync or file import from adding it again, and it
// keeps its cleared state and place in the register too. Returns null if it was reconciled, converted, split, given
// another amount or removed since `existing` was read.
const convertToTransfer = async (existing, toAccount, ownerId) => {
    const transferId = new mongoose.Types.ObjectId();
    const other = await create({
        owner: ownerId, account: toAccount, transferAccount: existing.account, date: existing.date,
        amountCents: -existing.amountCents, transferId, notes: existing.notes, cleared: 'cleared'
    });
    let converted = null;
    try {
        converted = await Transaction.findOneAndUpdate(
            { _id: existing._id, owner: ownerId, transferId: null, cleared: { $ne: 'reconciled' }, amountCents: existing.amountCents, 'splits.0': { $exists: false } },
            { $set: { transferId, transferAccount: toAccount, payee: null, category: null, project: null, tags: [], autopay: false } },
            { returnDocument: 'after' }
        ).populate(populateOpts).exec();
    } finally {
        if (!converted) await Transaction.deleteOne({ _id: other._id, owner: ownerId }).exec();
    }
    if (!converted) return null;
    decorate(converted);
    return existing.amountCents < 0 ? { outgoing: converted, incoming: other } : { outgoing: other, incoming: converted };
};

// True if either leg of the transfer is reconciled (editing or deleting the pair would shift both accounts).
const transferHasReconciledLeg = async (transferId, ownerId) => !!(await Transaction.exists({ transferId, owner: ownerId, cleared: 'reconciled' }));

const removeTransferPair = async (transferId, ownerId) => Transaction.deleteMany({ transferId, owner: ownerId }).exec();

// Keeps both legs of a transfer in sync on edit — date/amountCents/notes are
// the only fields that make sense to change here (see
// controllers/transactionsController.js's update(), which rejects anything
// else for a transfer): `cleared` isn't included since createTransfer above
// always marks both legs cleared immediately, and payee/category/splits/
// tags/account don't apply to a transfer leg at all. Each leg keeps its own
// sign — only the magnitude of amountCents comes from the caller. Returns
// null if transferId doesn't resolve to exactly two legs (already deleted,
// or a data inconsistency), same "not found" shape findOneAndUpdate's null
// already gives update()'s non-transfer path.
// Splits an amount over lines in proportion to their old amounts, in whole cents that add up to exactly `newTotal` (the
// leftover cents go to the lines with the largest remainders). BigInt, since cents times cents can pass 2^53. Returns null
// when the old lines add up to zero, which has no proportions to keep.
function scaleCents(amounts, newTotal) {
    const oldTotal = amounts.reduce((sum, a) => sum + a, 0);
    if (oldTotal === 0) return null;
    const total = BigInt(newTotal);
    const old = BigInt(oldTotal);
    const raw = amounts.map((a) => BigInt(a) * total);
    const scaled = raw.map((r) => r / old);
    let leftover = total - scaled.reduce((sum, v) => sum + v, 0n);
    const step = leftover >= 0n ? 1n : -1n;
    const abs = (v) => (v < 0n ? -v : v);
    const order = raw.map((r, i) => ({ i, frac: abs(r % old) })).sort((x, y) => (x.frac === y.frac ? x.i - y.i : (x.frac > y.frac ? -1 : 1)));
    for (let k = 0; leftover !== 0n; k = (k + 1) % order.length) {
        scaled[order[k].i] += step;
        leftover -= step;
    }
    return scaled.map(Number);
}

// An autopay pair's billed leg: the one that carries the payee, category, project, splits and tags (the other leg is the
// draft from the paying account and carries none). With neither carrying anything, the schedule says which account is billed.
// null for a plain transfer, or when it can't be told.
const autopayBillLeg = async (existing, ownerId) => {
    if (!existing || !existing.autopay || !existing.transferId) return null;
    const legs = await Transaction.find({ transferId: existing.transferId, owner: ownerId }).exec();
    if (legs.length !== 2) return null;
    const hasContent = (l) => !!(l.payee || l.category || l.project || (l.splits && l.splits.length) || (l.tags && l.tags.length));
    const withContent = legs.filter(hasContent);
    if (withContent.length === 1) return decorate(withContent[0]);
    if (existing.schedule) {
        const schedule = await Schedule.findById(existing.schedule).select('account').lean().exec();
        const billed = schedule && legs.find((l) => String(l.account) === String(schedule.account));
        if (billed) return decorate(billed);
    }
    return null;
};

// `bill` ({ id, fields: { payee, category, project, tags, splits } }, fields optional) is the billed leg of an autopay pair
// and what to change on it. It is written in the same update as the amount, together with its split lines: when the amount
// changes and no new lines are given, the lines are scaled to the new amount, so they never stop adding up to it (budget
// activity follows the lines, balances the amount).
const updateTransferPair = async (transferId, ownerId, { date, amountCents, notes, bill = null }) => {
    const legs = await Transaction.find({ transferId, owner: ownerId }).exec();
    if (legs.length !== 2) return null;

    // Both legs share the same notes, so this only needs to encrypt once —
    // see prepareWrite()'s own notes handling above for the general case.
    const encryptedNotes = notes !== undefined ? encryptNotes(notes, ownerId) : null;

    await Promise.all(legs.map(async (leg) => {
        const data = {};
        if (date !== undefined) {
            data.date = date;
            // Same re-derivation as update() above — each leg lives on its
            // own account, so its manual-sort position is computed separately.
            if (!sameCalendarDay(date, leg.date)) data.sortOrder = await manualSortOrderFor(leg.account, ownerId, date, leg._id);
        }
        if (encryptedNotes) Object.assign(data, encryptedNotes);
        if (amountCents !== undefined) data.amountCents = leg.amountCents < 0 ? -Math.abs(amountCents) : Math.abs(amountCents);
        if (bill && String(leg._id) === String(bill.id)) {
            const f = bill.fields || {};
            const splitting = Array.isArray(f.splits) && f.splits.length > 0;
            if (f.payee !== undefined) data.payee = f.payee || null;
            if (f.splits !== undefined) {
                data.splits = encryptSplitsForWrite(f.splits, ownerId);
                data.category = splitting ? null : (f.category || null);
            } else if (f.category !== undefined) {
                data.category = f.category || null;
            }
            if (splitting) data.project = null;
            else if (f.project !== undefined) data.project = f.project || null;
            if (f.tags !== undefined) data.tags = f.tags;
            // The amount moved and the lines weren't given: keep them in proportion, notes and all (they are stored encrypted, so
            // only the amounts are touched here).
            if (f.splits === undefined && data.amountCents !== undefined && leg.splits.length) {
                const lines = leg.toObject().splits;
                const scaled = scaleCents(lines.map((l) => l.amountCents), data.amountCents);
                if (scaled) data.splits = lines.map((l, i) => ({ ...l, amountCents: scaled[i] }));
            }
        }
        return Transaction.updateOne({ _id: leg._id }, data);
    }));

    return decorateAll(await Transaction.find({ transferId, owner: ownerId }).populate(populateOpts).exec());
};

// Posts an autopay bill that drafts from a different account than the one
// it's billed against (a schedule with both autopay and autopayFromAccount
// set — see models/schedule.js). Same paired-transaction shape as
// createTransfer above (linked by a shared transferId, opposite-signed,
// draft leg auto-cleared since there's no external institution to
// reconcile it against), except the billed leg keeps its own payee/
// category/splits instead of being a bare transfer, and both legs are
// flagged `autopay: true` for the register's badge. Deleting/removing
// either leg already cascades to the other via the shared transferId (see
// controllers/transactionsController.js's remove(), which doesn't
// distinguish a transfer pair from an autopay pair).
const createAutopayOccurrence = async ({ owner, account, autopayFromAccount, date, amountCents, payee, category, project = null, splits, tags, notes, schedule = null, scheduleOccurrenceDate = null }) => {
    const transferId = new mongoose.Types.ObjectId();
    const encryptedNotes = encryptNotes(notes, owner);
    const encryptedSplits = encryptSplitsForWrite(splits, owner);
    const [draftSortOrder, billSortOrder] = await Promise.all([
        manualSortOrderFor(autopayFromAccount, owner, date),
        manualSortOrderFor(account, owner, date)
    ]);
    const [draft, bill] = await insertPair([
        { owner, account: autopayFromAccount, transferAccount: account, date, amountCents: -Math.abs(amountCents), transferId, ...encryptedNotes, schedule, scheduleOccurrenceDate, cleared: 'cleared', autopay: true, sortOrder: draftSortOrder },
        { owner, account, transferAccount: autopayFromAccount, date, amountCents, payee, category, project, splits: encryptedSplits, tags: tags || [], transferId, ...encryptedNotes, schedule, scheduleOccurrenceDate, autopay: true, sortOrder: billSortOrder }
    ], transferId, owner);
    return { draft: decorate(draft), bill: decorate(bill) };
};

// Bulk-persists a new manual display order from the register's drag-and-drop
// (see public/js/dragReorder.js) — ids top-to-bottom as currently displayed.
// Allowed even for transfer/schedule-created rows, since this only ever
// touches sortOrder (cosmetic), never the financial fields update() guards.
// The posted rows are often only part of the account (the register's history window), so they are never renumbered from
// the list alone: they trade the sortOrder values they already hold, and every other row keeps its place around them.
// Ids that aren't in this account are ignored.
const TIE_STEP = 0.001;
const reorder = async (ids, accountId, ownerId) => {
    const scope = { account: accountId, owner: ownerId };
    const rows = await Transaction.find({ ...scope, _id: { $in: ids } }).select('sortOrder').lean();
    const here = new Set(rows.map((row) => String(row._id)));
    const ordered = [...new Set(ids.map((id) => String(id).toLowerCase()))].filter((id) => here.has(id));
    const slots = rows.map((row) => row.sortOrder || 0).sort((a, b) => b - a);
    // Equal values would fall back to date order, undoing the drag
    for (let i = 1; i < slots.length; i++) {
        if (slots[i] >= slots[i - 1]) slots[i] = slots[i - 1] - TIE_STEP;
    }
    if (ordered.length) {
        await Transaction.bulkWrite(ordered.map((id, i) => ({ updateOne: { filter: { ...scope, _id: id }, update: { $set: { sortOrder: slots[i] } } } })));
    }
};

// .aggregate() bypasses Mongoose's usual query-side ObjectId casting — both
// owner and accountId/categoryId need an explicit cast here (owner because
// req.session.userId round-trips through the session store's JSON
// serialization as a plain string, same reasoning already applied to
// accountId/categoryId below before this file added owner-scoping).
const sumForAccount = async (accountId, ownerId) => {
    const [agg] = await Transaction.aggregate([
        { $match: { owner: new mongoose.Types.ObjectId(ownerId), account: new mongoose.Types.ObjectId(accountId) } },
        { $group: { _id: null, total: { $sum: '$amountCents' } } }
    ]);
    return agg ? agg.total : 0;
};

// Signed total for a category within a given month ('YYYY-MM'), counting
// both direct-category transactions and any splits assigned to it.
const sumForCategoryMonth = async (categoryId, month, ownerId) => {
    const [year, monthNum] = month.split('-').map(Number);
    const start = new Date(Date.UTC(year, monthNum - 1, 1));
    const end = new Date(Date.UTC(year, monthNum, 1));
    const catId = new mongoose.Types.ObjectId(categoryId);
    const ownerObjectId = new mongoose.Types.ObjectId(ownerId);

    const [direct] = await Transaction.aggregate([
        { $match: { owner: ownerObjectId, category: catId, date: { $gte: start, $lt: end } } },
        { $group: { _id: null, total: { $sum: '$amountCents' } } }
    ]);
    const [splitAgg] = await Transaction.aggregate([
        { $match: { owner: ownerObjectId, 'splits.category': catId, date: { $gte: start, $lt: end } } },
        { $unwind: '$splits' },
        { $match: { 'splits.category': catId } },
        { $group: { _id: null, total: { $sum: '$splits.amountCents' } } }
    ]);
    return (direct ? direct.total : 0) + (splitAgg ? splitAgg.total : 0);
};

module.exports = {
    list, findById, findByIdRaw, findByImportedIds, existsForAccount, create, update, remove,
    createTransfer, convertToTransfer, updateTransferPair, autopayBillLeg, scaleCents, removeTransferPair, createAutopayOccurrence, reorder, sumForAccount, sumForCategoryMonth,
    insertPair, markReconciled, revertReconciled, transferHasReconciledLeg, unreconcile, manualSortOrderFor
};
