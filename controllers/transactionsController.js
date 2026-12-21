const transactions = require('../services/database/transactions');
const accounts = require('../services/database/accounts');
const rulesDb = require('../services/database/rules');
const accountShares = require('../services/database/accountShares');
const categoriesDb = require('../services/database/categories');
const payeesDb = require('../services/database/payees');
const tagsDb = require('../services/database/tags');
const projectsDb = require('../services/database/projects');
const refs = require('../services/database/refs');
const { applyRules } = require('../services/rules/applyRules');
const { LIMITS, firstProblem, checkInt, checkDate, checkText, isObjectId } = require('../utils/validate');

// A populated project becomes {id, name}; an unpopulated ref (project since
// deleted, or a path that wasn't populated) falls back to its bare id.
function serializeProject(p) {
    if (!p) return null;
    return p._id ? { id: p._id, name: p.name } : p;
}

// Every project a request points at (top level + each split line) must be one
// this owner has — checked before anything is written.
async function projectsAreValid(ownerId, project, splits) {
    const ids = [project, ...(splits || []).map(s => s.project)];
    return projectsDb.allOwnedBy(ids, ownerId);
}

function serialize(t) {
    return {
        id: t._id,
        account: t.account,
        date: t.date,
        payee: t.payee ? { id: t.payee._id, name: t.payee.name } : null,
        amountCents: t.amountCents,
        category: t.category ? { id: t.category._id, name: t.category.name } : null,
        project: serializeProject(t.project),
        splits: (t.splits || []).map(s => ({
            category: s.category && s.category._id ? { id: s.category._id, name: s.category.name } : s.category,
            project: serializeProject(s.project),
            amountCents: s.amountCents,
            notes: s.notes
        })),
        cleared: t.cleared,
        tags: (t.tags || []).map(tag => tag._id ? { id: tag._id, name: tag.name } : tag),
        notes: t.notes,
        transferAccount: t.transferAccount || null,
        transferId: t.transferId || null,
        importedId: t.importedId || null,
        schedule: t.schedule || null,
        autopay: !!t.autopay,
        sortOrder: t.sortOrder,
        createdAt: t.createdAt
    };
}

// Server-side shape checks for anything a transaction request carries, before it reaches the database layer:
// whole-number cents, a real date, and capped notes (notes are stored encrypted, so the schema can't cap them).
const MAX_SPLITS = 200;
function inputProblem(body) {
    const { amountCents, date, notes, splits } = body || {};
    const splitProblems = [];
    if (splits !== undefined && splits !== null) {
        if (!Array.isArray(splits)) return 'splits must be a list';
        if (splits.length > MAX_SPLITS) return `A transaction can have at most ${MAX_SPLITS} splits`;
        for (const s of splits) {
            splitProblems.push(
                checkInt('Split amount', s && s.amountCents),
                checkText('Split notes', s && s.notes, { max: LIMITS.text })
            );
        }
    }
    return firstProblem(
        checkInt('amountCents', amountCents, { required: false }),
        checkDate('date', date, { required: false }),
        checkText('Notes', notes, { max: LIMITS.text }),
        ...splitProblems
    );
}

function validateSplits(amountCents, splits) {
    if (!splits || splits.length === 0) return null;
    const sum = splits.reduce((s, split) => s + Number(split.amountCents), 0);
    if (sum !== Number(amountCents)) return 'Split amounts must add up to the transaction total';
    return null;
}

// Every handler below resolves access via the account in play (not a flat
// req.session.userId match, per Phase 1) — see services/database/accountShares.js's
// resolveAccountAccess. `write` callers additionally require role !== 'readonly'.
// Returns the resolved access object, or writes the error response itself
// and returns null (so callers can just `if (!access) return;`).
async function requireAccountAccess(req, res, accountId, { write = false } = {}) {
    if (!accountId) {
        res.status(400).json({ error: 'account is required' });
        return null;
    }
    const access = await accountShares.resolveAccountAccess(accountId, req.session.userId);
    if (!access) {
        res.status(404).json({ error: 'Not found' });
        return null;
    }
    if (write && access.role === 'readonly') {
        res.status(403).json({ error: 'You have read-only access to this account' });
        return null;
    }
    return access;
}

async function list(req, res) {
    const { account, category, project, tag, payee, from, to, limit, sort } = req.query;
    // No account filter = "everything I own" (existing Phase 1 behavior) —
    // shared access is inherently per-account, so there's no equivalent
    // "everything shared with me" cross-account query.
    const ownerId = account
        ? (await requireAccountAccess(req, res, account))?.ownerId
        : req.session.userId;
    if (account && !ownerId) return;

    const items = await transactions.list(ownerId, { account, category, project, tag, payee, from, to, limit: limit ? Number(limit) : undefined, sort });
    res.json({ transactions: items.map(serialize) });
}

async function get(req, res) {
    const t = await transactions.findByIdRaw(req.params.id);
    if (!t) return res.status(404).json({ error: 'Not found' });
    const access = await requireAccountAccess(req, res, t.account);
    if (!access) return;
    res.json(serialize(t));
}

// A row becomes 'reconciled' only through finishReconcile, which adds its amount to the account's
// lastReconciledBalanceCents checkpoint. Setting it directly would leave the checkpoint short by that amount (and
// unreconcile() would later back out an amount that was never added).
const USE_RECONCILE = 'Transactions are reconciled with Reconcile on the account, not by editing them.';

// True when an edit would move a row into 'reconciled' (an unchanged 'reconciled' on an already reconciled row,
// which the register sends back with the whole row, is fine).
const movesIntoReconciled = (existing, cleared) => cleared === 'reconciled' && existing.cleared !== 'reconciled';

async function create(req, res) {
    const { account, date, payee, amountCents, category, project, splits, cleared, tags, notes } = req.body || {};
    const access = await requireAccountAccess(req, res, account, { write: true });
    if (!access) return;
    if (cleared !== undefined && cleared !== null && cleared !== 'pending' && cleared !== 'cleared') {
        return res.status(400).json({ error: cleared === 'reconciled' ? USE_RECONCILE : 'cleared must be pending or cleared' });
    }
    if (!date) return res.status(400).json({ error: 'date is required' });
    if (amountCents === undefined || amountCents === null) return res.status(400).json({ error: 'amountCents is required' });
    const badInput = inputProblem(req.body);
    if (badInput) return res.status(400).json({ error: badInput });

    const splitError = validateSplits(amountCents, splits);
    if (splitError) return res.status(400).json({ error: splitError });
    if (!(await projectsAreValid(access.ownerId, project, splits))) return res.status(400).json({ error: 'Unknown project' });
    const unknownRefMessage = await refs.unknownRef(access.ownerId, { category, payee, tags, splits });
    if (unknownRefMessage) return res.status(400).json({ error: unknownRefMessage });

    const t = await transactions.create({
        owner: access.ownerId,
        account, date, payee: payee || null,
        amountCents: Number(amountCents),
        category: splits && splits.length ? null : (category || null),
        project: splits && splits.length ? null : (project || null),
        splits: splits || [],
        cleared: cleared || 'pending',
        tags: tags || [],
        notes: notes || ''
    });
    const populated = await transactions.findById(t._id, access.ownerId);
    res.status(201).json(serialize(populated));
}

async function createTransfer(req, res) {
    const { fromAccount, toAccount, date, amountCents, notes } = req.body || {};
    if (!fromAccount || !toAccount) return res.status(400).json({ error: 'fromAccount and toAccount are required' });
    if (fromAccount === toAccount) return res.status(400).json({ error: 'fromAccount and toAccount must differ' });
    if (!date) return res.status(400).json({ error: 'date is required' });
    if (!amountCents) return res.status(400).json({ error: 'amountCents is required' });
    const badInput = inputProblem(req.body);
    if (badInput) return res.status(400).json({ error: badInput });

    const fromAccess = await requireAccountAccess(req, res, fromAccount, { write: true });
    if (!fromAccess) return;
    const toAccess = await requireAccountAccess(req, res, toAccount, { write: true });
    if (!toAccess) return;
    // No cross-owner transfers in v1 — see the Phase 2 plan. Both accounts
    // must belong to the same owner (yourself, or someone you have
    // readwrite access to), even if you reached them via different shares.
    if (String(fromAccess.ownerId) !== String(toAccess.ownerId)) {
        return res.status(400).json({ error: "Can't transfer between accounts with different owners" });
    }

    const { outgoing, incoming } = await transactions.createTransfer({ owner: fromAccess.ownerId, fromAccount, toAccount, date, amountCents: Number(amountCents), notes });
    res.status(201).json({ outgoing: serialize(outgoing), incoming: serialize(incoming) });
}

// Replaces a plain transaction with a transfer pair carrying the same date/
// amount/notes — the register's "Convert to transfer" action, for when an
// entry turns out to have been a transfer all along (see update()'s
// transferId guard: there's no way to turn an existing single-sided entry
// into one in place, only delete-and-recreate, which this does for you in
// one step). Not wrapped in a DB transaction (this app has no replica set to
// support one) — same sequential-writes tradeoff already accepted elsewhere
// in this codebase (e.g. categories.js's reassignAndRemove).
async function convertToTransfer(req, res) {
    const existing = await transactions.findByIdRaw(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Not found' });
    const access = await requireAccountAccess(req, res, existing.account, { write: true });
    if (!access) return;
    if (existing.transferId) return res.status(400).json({ error: 'This is already a transfer' });
    if (existing.cleared === 'reconciled') return res.status(400).json({ error: RECONCILED_LOCKED });
    if (existing.splits && existing.splits.length) {
        return res.status(400).json({ error: "Split transactions can't be converted to a transfer — remove the splits first" });
    }

    const { toAccount } = req.body || {};
    if (!toAccount) return res.status(400).json({ error: 'toAccount is required' });
    if (String(toAccount) === String(existing.account)) {
        return res.status(400).json({ error: "toAccount must be different from this transaction's own account" });
    }
    const toAccess = await requireAccountAccess(req, res, toAccount, { write: true });
    if (!toAccess) return;
    if (String(toAccess.ownerId) !== String(access.ownerId)) {
        return res.status(400).json({ error: "Can't transfer between accounts with different owners" });
    }

    // The existing entry's own sign decides direction — a negative amount
    // means money already left THIS account (so it's the "from" side), a
    // positive one means it arrived here (so the picked account is actually
    // the "from" side) — same as createTransfer's own -Math.abs/+Math.abs
    // convention, just inferred instead of asked for, since the amount here
    // is already fixed by the entry being converted.
    const isOutgoing = existing.amountCents < 0;
    const fromAccount = isOutgoing ? existing.account : toAccount;
    const realToAccount = isOutgoing ? toAccount : existing.account;

    // The pair is created first and the original removed only once that worked, so a failure here can't
    // lose the person's transaction.
    const { outgoing, incoming } = await transactions.createTransfer({
        owner: access.ownerId,
        fromAccount,
        toAccount: realToAccount,
        date: existing.date,
        amountCents: Math.abs(existing.amountCents),
        notes: existing.notes
    });
    let removed;
    try {
        removed = await transactions.remove(req.params.id, access.ownerId);
    } catch (err) {
        await transactions.removeTransferPair(outgoing.transferId, access.ownerId);
        throw err;
    }
    if (!removed) {
        // Someone else removed the original meanwhile; don't leave a transfer made from nothing.
        await transactions.removeTransferPair(outgoing.transferId, access.ownerId);
        return res.status(404).json({ error: 'Not found' });
    }
    res.status(201).json({ outgoing: serialize(outgoing), incoming: serialize(incoming) });
}

// The account's reconcile checkpoint (lastReconciledBalanceCents) already includes every reconciled
// transaction's amount, so changing a reconciled row's amount or date, moving it to another account or
// deleting it would leave the checkpoint wrong and the next Reconcile session unable to match the statement.
// Those changes are refused until the row is unreconciled (which backs its amount out of the checkpoint).
// Category, payee, tags, notes, project and splits (which always add up to the same amount) stay editable.
const RECONCILED_LOCKED = 'This transaction is reconciled. Unreconcile it first (click its lock) before changing its amount or date, moving it to another account or deleting it.';
const sameDay = (a, b) => new Date(a).toISOString().slice(0, 10) === new Date(b).toISOString().slice(0, 10);
function changesReconciledFields(existing, { account, date, amountCents }, { absoluteAmount = false } = {}) {
    const abs = (n) => (absoluteAmount ? Math.abs(n) : n);
    return (amountCents !== undefined && abs(Number(amountCents)) !== abs(existing.amountCents))
        || (date !== undefined && !sameDay(date, existing.date))
        || (account !== undefined && String(account) !== String(existing.account));
}

async function update(req, res) {
    const existing = await transactions.findByIdRaw(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Not found' });
    const access = await requireAccountAccess(req, res, existing.account, { write: true });
    if (!access) return;
    const badInput = inputProblem(req.body);
    if (badInput) return res.status(400).json({ error: badInput });

    // A transfer leg only accepts date/amountCents/notes/cleared — everything
    // else either doesn't apply to a transfer (payee/category/splits/tags) or
    // would require moving which two accounts are involved, which this
    // endpoint doesn't support (delete-and-recreate, or the register's own
    // "Convert to transfer", cover that instead). date/amountCents/notes get
    // kept in sync across both legs by updateTransferPair; `cleared` doesn't
    // go through that — it's a per-account concept (whether reconciled
    // against THIS account's own statement), so it only ever applies to this
    // one leg. createTransfer already marks both legs 'cleared' immediately
    // on creation (a transfer has no external institution to wait on), so in
    // practice this only ever moves a leg into/out of 'reconciled'.
    if (existing.transferId) {
        // Needs write access to BOTH sides to edit — same reasoning as
        // createTransfer/postOccurrence's identical check: a readwrite
        // share on just this leg's account shouldn't be a backdoor into
        // editing the other side of the pair too.
        const transferAccess = await requireAccountAccess(req, res, existing.transferAccount, { write: true });
        if (!transferAccess) return;

        const { account, payee, category, project, splits, tags, cleared, date, amountCents, notes } = req.body || {};
        if (account !== undefined) {
            return res.status(400).json({ error: 'Only date, amount, notes, and cleared status can be edited on a transfer' });
        }
        // An autopay bill is a pair like a transfer, but its billed leg carries a payee, category (or split lines), project and
        // tags, and they are editable there like on any transaction. Treating it as a plain transfer made the amount editable
        // while the split lines were not, so an edited amount left the lines at the old total (budget activity follows the lines,
        // balances the amount) with no way to fix it, and a wrong payee or category could only be fixed by deleting the pair.
        const bill = existing.autopay ? await transactions.autopayBillLeg(existing, access.ownerId) : null;
        const touchesBillFields = payee !== undefined || category !== undefined || project !== undefined || splits !== undefined || tags !== undefined;
        if (touchesBillFields) {
            if (!bill || String(bill._id) !== String(existing._id)) {
                return res.status(400).json({ error: existing.autopay
                    ? 'Payee, category, project, splits and tags of an autopay bill can only be edited on the billed account\'s side'
                    : 'Only date, amount, notes, and cleared status can be edited on a transfer' });
            }
            if (!(await projectsAreValid(access.ownerId, project, splits))) return res.status(400).json({ error: 'Unknown project' });
            const unknownRefMessage = await refs.unknownRef(access.ownerId, { category, payee, tags, splits });
            if (unknownRefMessage) return res.status(400).json({ error: unknownRefMessage });
        }
        let billChange = null;
        if (bill) {
            // The billed leg's amount once this request is applied (the draft leg mirrors the magnitude, each keeps its sign).
            const billAmount = amountCents !== undefined
                ? (bill.amountCents < 0 ? -1 : 1) * Math.abs(Number(amountCents))
                : bill.amountCents;
            if (splits !== undefined) {
                const splitError = validateSplits(billAmount, splits);
                if (splitError) return res.status(400).json({ error: splitError });
            } else if (billAmount !== bill.amountCents && bill.splits && bill.splits.length
                && bill.splits.reduce((sum, s) => sum + s.amountCents, 0) === 0) {
                return res.status(400).json({ error: 'This bill\'s split lines add up to zero, so they can\'t be scaled to the new amount. Send the split lines too.' });
            }
            billChange = { id: bill._id, fields: touchesBillFields ? { payee, category, project, tags, splits } : {} };
        }
        // Moving OUT of 'reconciled' has to go through unreconcile() instead
        // — it also backs this transaction's amount out of the account's
        // lastReconciledBalanceCents checkpoint, which a plain field update
        // here doesn't know to do (see unreconcile()'s own comment).
        if (existing.cleared === 'reconciled' && cleared !== undefined && cleared !== 'reconciled') {
            return res.status(400).json({ error: 'Use the unreconcile action to change a reconciled transaction\'s cleared status' });
        }
        if (movesIntoReconciled(existing, cleared)) return res.status(400).json({ error: USE_RECONCILE });
        if (changesReconciledFields(existing, { date, amountCents }, { absoluteAmount: true })
            && (existing.cleared === 'reconciled' || await transactions.transferHasReconciledLeg(existing.transferId, access.ownerId))) {
            return res.status(400).json({ error: RECONCILED_LOCKED });
        }
        if (date !== undefined || amountCents !== undefined || notes !== undefined || touchesBillFields) {
            const legs = await transactions.updateTransferPair(existing.transferId, access.ownerId, {
                date, amountCents: amountCents !== undefined ? Number(amountCents) : undefined, notes, bill: billChange
            });
            if (!legs) return res.status(404).json({ error: 'Not found' });
        }
        const thisLeg = cleared !== undefined
            ? await transactions.update(existing._id, { cleared }, access.ownerId)
            : await transactions.findById(existing._id, access.ownerId);
        if (!thisLeg) return res.status(404).json({ error: 'Not found' });
        return res.json(serialize(thisLeg));
    }

    const { account, date, payee, amountCents, category, project, splits, cleared, tags, notes } = req.body || {};
    const effectiveAmount = amountCents !== undefined ? amountCents : existing.amountCents;
    const effectiveSplits = splits !== undefined ? splits : existing.splits;
    const splitError = validateSplits(effectiveAmount, effectiveSplits);
    if (splitError) return res.status(400).json({ error: splitError });
    if (!(await projectsAreValid(access.ownerId, project, splits))) return res.status(400).json({ error: 'Unknown project' });
    const unknownRefMessage = await refs.unknownRef(access.ownerId, { category, payee, tags, splits });
    if (unknownRefMessage) return res.status(400).json({ error: unknownRefMessage });

    // Same reasoning as the transfer branch above — moving OUT of
    // 'reconciled' has to go through unreconcile() instead, which also
    // backs this amount out of the account's checkpoint.
    if (existing.cleared === 'reconciled' && cleared !== undefined && cleared !== 'reconciled') {
        return res.status(400).json({ error: 'Use the unreconcile action to change a reconciled transaction\'s cleared status' });
    }
    if (movesIntoReconciled(existing, cleared)) return res.status(400).json({ error: USE_RECONCILE });

    if (existing.cleared === 'reconciled' && changesReconciledFields(existing, { account, date, amountCents })) {
        return res.status(400).json({ error: RECONCILED_LOCKED });
    }

    // Moving a transaction to a different account requires write access to
    // THAT account too — and, same reasoning as createTransfer's no-cross-
    // owner-transfers rule, the target must belong to the SAME owner as the
    // source. The transaction's own `owner` field doesn't change here (still
    // access.ownerId below), so a cross-owner move would otherwise leave it
    // pointing at one owner's account while stamped with a different
    // owner — invisible to that owner's own reports, which match Transaction
    // by `owner` directly rather than joining through Account.
    if (account !== undefined && String(account) !== String(existing.account)) {
        const targetAccess = await requireAccountAccess(req, res, account, { write: true });
        if (!targetAccess) return;
        if (String(targetAccess.ownerId) !== String(access.ownerId)) {
            return res.status(400).json({ error: "Can't move a transaction to an account with a different owner" });
        }
    }

    const data = {};
    if (account !== undefined) data.account = account;
    if (date !== undefined) data.date = date;
    if (payee !== undefined) data.payee = payee || null;
    if (amountCents !== undefined) data.amountCents = Number(amountCents);
    if (splits !== undefined) { data.splits = splits; data.category = splits.length ? null : (category || null); }
    else if (category !== undefined) data.category = category || null;
    // The register only sends `project` while business mode is on, so an
    // absent value must leave an existing project alone (even when splits
    // were sent) rather than clearing it. Splitting does clear it — each
    // split line carries its own.
    if (splits !== undefined && splits.length) data.project = null;
    else if (project !== undefined) data.project = project || null;
    if (cleared !== undefined) data.cleared = cleared;
    if (tags !== undefined) data.tags = tags;
    if (notes !== undefined) data.notes = notes;

    // An unreconciled row is written only while it still is one, so a reconcile that finishes between the check
    // above and this write can't be overwritten with stale amount, date or account values.
    const t = await transactions.update(req.params.id, data, access.ownerId, { unlessReconciled: existing.cleared !== 'reconciled' });
    if (!t) return res.status(409).json({ error: 'This transaction was reconciled while you were editing it. Reload and try again.' });
    res.json(serialize(t));
}

// Breaks a single transaction back out of 'reconciled' — see
// services/database/transactions.js's unreconcile() for why this needs its
// own endpoint instead of being just another field on the plain update()
// above: it also backs this transaction's amount out of the account's
// lastReconciledBalanceCents checkpoint, surgically, without touching any
// other already-reconciled transaction.
async function unreconcile(req, res) {
    const existing = await transactions.findByIdRaw(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Not found' });
    const access = await requireAccountAccess(req, res, existing.account, { write: true });
    if (!access) return;

    const t = await transactions.unreconcile(req.params.id, access.ownerId);
    if (!t) return res.status(400).json({ error: 'That transaction is not reconciled' });
    res.json(serialize(t));
}

async function remove(req, res) {
    const existing = await transactions.findByIdRaw(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Not found' });
    const access = await requireAccountAccess(req, res, existing.account, { write: true });
    if (!access) return;

    if (existing.cleared === 'reconciled' || (existing.transferId && await transactions.transferHasReconciledLeg(existing.transferId, access.ownerId))) {
        return res.status(400).json({ error: RECONCILED_LOCKED });
    }
    if (existing.transferId) {
        await transactions.removeTransferPair(existing.transferId, access.ownerId);
    } else {
        await transactions.remove(req.params.id, access.ownerId);
    }
    res.status(204).end();
}

const MAX_REORDER_IDS = 50000;

// Persists a new manual display order for the register (drag-and-drop) —
// a dedicated action, separate from update(), because it needs to work even
// for transfer-linked or schedule-created rows that update() otherwise
// locks down; sortOrder is purely cosmetic and never affects balances.
// `account` identifies which register this reorder came from (all ids are
// expected to belong to it) so access only needs resolving once.
async function reorder(req, res) {
    const { ids, account } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ error: 'ids must be a non-empty array' });
    if (ids.length > MAX_REORDER_IDS || !ids.every(isObjectId)) return res.status(400).json({ error: 'ids must be transaction ids' });
    const access = await requireAccountAccess(req, res, account, { write: true });
    if (!access) return;
    await transactions.reorder(ids, account, access.ownerId);
    res.status(204).end();
}

// ── Reconcile (Quicken/Actual Budget-style statement reconciliation) ────
// Two-step flow: reconcileCandidates lists what's eligible to check off
// against a bank statement, finishReconcile locks in whichever of those the
// caller actually checked, once the total actually matches the statement.
// Everything already reconciled in an earlier session is excluded from
// candidates entirely — this reviews what's happened SINCE the last
// completed session, never re-litigates transactions already locked in.
async function reconcileCandidates(req, res) {
    const accountId = req.query.account;
    const access = await requireAccountAccess(req, res, accountId, { write: true });
    if (!access) return;
    const account = await accounts.findById(accountId, access.ownerId);
    if (!account) return res.status(404).json({ error: 'Not found' });

    // `through` is a bare statement date (YYYY-MM-DD) from the date picker,
    // which parses as UTC midnight at the START of that day — a transaction
    // dated that same day with any time component (e.g. a bank-synced one)
    // sorts after it and was silently left out of "through this date".
    // Extend to the end of that day so the statement date is inclusive.
    let through = req.query.through ? new Date(req.query.through) : new Date();
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.through || ''))) {
        through = new Date(through.getTime() + 24 * 60 * 60 * 1000 - 1);
    }
    const all = await transactions.list(access.ownerId, { account: accountId, to: through, sort: 'oldest' });
    // Never reconciled before -> starts from the account's own starting
    // balance; otherwise picks up from the last completed session's ending
    // balance, same running-total idea a real bank statement uses.
    const startingBalanceCents = account.lastReconciledBalanceCents != null ? account.lastReconciledBalanceCents : account.startingBalanceCents;

    res.json({
        startingBalanceCents,
        lastReconciledDate: account.lastReconciledDate || null,
        transactions: all.filter((t) => t.cleared !== 'reconciled').map(serialize)
    });
}

async function finishReconcile(req, res) {
    const { account: accountId, statementDate, statementBalanceCents, transactionIds } = req.body || {};
    const access = await requireAccountAccess(req, res, accountId, { write: true });
    if (!access) return;
    if (!statementDate) return res.status(400).json({ error: 'statementDate is required' });
    if (statementBalanceCents === undefined) return res.status(400).json({ error: 'statementBalanceCents is required' });
    if (!Array.isArray(transactionIds) || transactionIds.length === 0) {
        return res.status(400).json({ error: 'Select at least one transaction to reconcile' });
    }

    const account = await accounts.findById(accountId, access.ownerId);
    if (!account) return res.status(404).json({ error: 'Not found' });
    const startingBalanceCents = account.lastReconciledBalanceCents != null ? account.lastReconciledBalanceCents : account.startingBalanceCents;

    // Re-derives the checked total from the DB rather than trusting the
    // client's own arithmetic — the only thing that actually has to match
    // the statement is the real amounts of the transactions being locked
    // in, not whatever sum the client claims it added up to.
    const onAccount = await transactions.list(access.ownerId, { account: accountId });
    const checkedIds = new Set(transactionIds.map(String));
    const matched = onAccount.filter((t) => checkedIds.has(String(t._id)));
    if (matched.length !== transactionIds.length) {
        return res.status(400).json({ error: "One or more selected transactions weren't found on this account" });
    }
    if (matched.some((t) => t.cleared === 'reconciled')) {
        return res.status(400).json({ error: 'One or more selected transactions are already reconciled' });
    }

    const endingBalanceCents = startingBalanceCents + matched.reduce((sum, t) => sum + t.amountCents, 0);
    if (endingBalanceCents !== Number(statementBalanceCents)) {
        return res.status(400).json({
            error: "Selected transactions don't add up to the statement balance — adjust your selection",
            endingBalanceCents
        });
    }

    // A double-submit or a second tab must not reconcile the same rows twice. The checkpoint is moved first,
    // and only if it still holds the values read above, so just one of two identical submits gets past this
    // point; the rows are then flipped only if every one was still unreconciled. If not, everything this
    // request changed is put back.
    const expected = {
        balanceCents: account.lastReconciledBalanceCents != null ? account.lastReconciledBalanceCents : null,
        date: account.lastReconciledDate || null
    };
    const next = { balanceCents: Number(statementBalanceCents), date: statementDate };
    if (!(await accounts.advanceReconcileCheckpoint(accountId, access.ownerId, expected, next))) {
        return res.status(409).json({ error: 'This account was just reconciled in another window. Reload and try again.' });
    }
    const flipped = await transactions.markReconciled(transactionIds, accountId, access.ownerId);
    if (flipped !== transactionIds.length) {
        if (flipped > 0) {
            for (const previous of new Set(matched.map((t) => t.cleared))) {
                await transactions.revertReconciled(matched.filter((t) => t.cleared === previous).map((t) => t._id), accountId, access.ownerId, previous);
            }
        }
        await accounts.advanceReconcileCheckpoint(accountId, access.ownerId, next, expected);
        return res.status(409).json({ error: 'Some of the selected transactions changed while you were reconciling. Reload and try again.' });
    }
    const updated = await accounts.findById(accountId, access.ownerId);
    res.json({ ok: true, lastReconciledDate: updated.lastReconciledDate, lastReconciledBalanceCents: updated.lastReconciledBalanceCents });
}

// Runs the active ruleset against a candidate (not-yet-saved) transaction
// and returns suggested category/payee/tags — never writes anything.
// `account` is optional — omitted means "my own rules" (e.g. previewing
// outside any specific register), same as Phase 1.
async function previewRules(req, res) {
    const { payee, notes, amountCents, account } = req.body || {};
    const ownerId = account
        ? (await requireAccountAccess(req, res, account))?.ownerId
        : req.session.userId;
    if (account && !ownerId) return;

    const rules = await rulesDb.findActive(ownerId);
    const result = await applyRules(rules, { payee, notes, amountCents: Number(amountCents) || 0 });
    res.json(result);
}

// ── Apply rules to an existing account (manual, confirm-before-write) ───
// Rules never run automatically on save (see services/rules/applyRules.js),
// so this is the way to run them over transactions already in a register.
// Two steps like Reconcile: applyRulesPreview lists what WOULD change,
// applyRulesCommit re-derives the same proposals server-side and writes only
// the ones the caller checked. Category/payee/tags only — never touches
// amounts, dates or cleared status, so balances are unaffected. Transfers
// and split transactions are skipped (their category/payee aren't editable
// the normal way). By default only uncategorized transactions get a
// category suggestion; includeCategorized lets rules overwrite existing ones.
// `ruleId` runs just that one rule (even if it's currently inactive — asking
// for it by name is explicit); omitted runs every active rule in priority order.
async function computeRuleChanges(ownerId, accountId, includeCategorized, ruleId = null) {
    let rules;
    if (ruleId) {
        const one = await rulesDb.findById(ruleId, ownerId).catch(() => null);
        rules = one ? [one] : [];
    } else {
        rules = await rulesDb.findActive(ownerId);
    }
    if (rules.length === 0) return { ruleCount: 0, ruleName: null, changes: [] };
    const categories = await categoriesDb.list(ownerId, { includeArchived: true });
    const categoryById = new Map(categories.map((c) => [String(c._id), c]));
    const projectById = new Map((await projectsDb.list(ownerId)).map((p) => [String(p._id), p]));
    const all = await transactions.list(ownerId, { account: accountId, sort: 'oldest' });

    const changes = [];
    for (const t of all) {
        if (t.transferId || (t.splits && t.splits.length)) continue;
        const currentPayee = t.payee ? t.payee.name : '';
        const result = await applyRules(rules, { payee: currentPayee, notes: t.notes, amountCents: t.amountCents });

        const change = { id: String(t._id) };
        const newCategory = result.categoryId ? categoryById.get(String(result.categoryId)) : null;
        if (newCategory && String(t.category && t.category._id) !== String(newCategory._id) && (!t.category || includeCategorized)) {
            change.category = { id: String(newCategory._id), name: newCategory.name };
        }
        // Same rule as category: only fills an empty project unless
        // includeCategorized says overwrite.
        const newProject = result.projectId ? projectById.get(String(result.projectId)) : null;
        if (newProject && String(t.project && t.project._id) !== String(newProject._id) && (!t.project || includeCategorized)) {
            change.project = { id: String(newProject._id), name: newProject.name };
        }
        if (result.payeeName && result.payeeName !== currentPayee) change.payeeName = result.payeeName;
        const haveTags = new Set((t.tags || []).map((tag) => String(tag.name).toLowerCase()));
        const newTags = [...new Set(result.tagNames)].filter((name) => !haveTags.has(name.toLowerCase()));
        if (newTags.length) change.tagNames = newTags;

        if (change.category || change.project || change.payeeName || change.tagNames) {
            changes.push({
                ...change,
                date: t.date,
                amountCents: t.amountCents,
                currentPayee,
                currentCategory: t.category ? t.category.name : '',
                currentProject: t.project ? t.project.name : ''
            });
        }
    }
    return { ruleCount: rules.length, ruleName: ruleId ? rules[0].name : null, changes };
}

async function applyRulesPreview(req, res) {
    const access = await requireAccountAccess(req, res, req.query.account, { write: true });
    if (!access) return;
    const out = await computeRuleChanges(access.ownerId, req.query.account, req.query.includeCategorized === 'true', req.query.rule || null);
    res.json(out);
}

async function applyRulesCommit(req, res) {
    const { account: accountId, ids, includeCategorized, ruleId } = req.body || {};
    const access = await requireAccountAccess(req, res, accountId, { write: true });
    if (!access) return;
    if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ error: 'Select at least one transaction' });

    const { changes } = await computeRuleChanges(access.ownerId, accountId, !!includeCategorized, ruleId || null);
    const wanted = new Set(ids.map(String));
    const approved = changes.filter((c) => wanted.has(c.id));
    const existing = await transactions.list(access.ownerId, { account: accountId });
    const byId = new Map(existing.map((t) => [String(t._id), t]));

    for (const c of approved) {
        const data = {};
        if (c.category) data.category = c.category.id;
        if (c.project) data.project = c.project.id;
        if (c.payeeName) {
            const payee = await payeesDb.findOrCreateByName(c.payeeName, access.ownerId);
            if (payee) data.payee = payee._id;
        }
        if (c.tagNames) {
            const newTags = (await Promise.all(c.tagNames.map((n) => tagsDb.findOrCreateByName(n, access.ownerId)))).filter(Boolean);
            const kept = (byId.get(c.id).tags || []).map((tag) => tag._id);
            data.tags = [...kept, ...newTags.map((tag) => tag._id)];
        }
        await transactions.update(c.id, data, access.ownerId);
    }
    res.json({ ok: true, updated: approved.length });
}

module.exports = { list, get, create, createTransfer, convertToTransfer, update, unreconcile, remove, reorder, previewRules, applyRulesPreview, applyRulesCommit, reconcileCandidates, finishReconcile };
