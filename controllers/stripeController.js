const mongoose = require('mongoose');
const connectionsDb = require('../services/database/stripeConnections');
const accountsDb = require('../services/database/accounts');
const categoriesDb = require('../services/database/categories');
const entitiesDb = require('../services/database/entities');
const { verifyKey } = require('../services/stripe/stripeClient');
const { syncConnection } = require('../services/stripe/syncService');

// Only a restricted key is accepted: a full secret key (sk_...) could create
// charges and refunds, which this feature never needs.
const KEY_RE = /^rk_(live|test)_[A-Za-z0-9]{10,}$/;
const MAX_LABEL = 60;
const isId = (v) => mongoose.isValidObjectId(v);

function serialize(c, { accountNames } = {}) {
    const name = (id) => (id && accountNames ? accountNames.get(String(id)) || null : null);
    return {
        id: c._id,
        label: c.label,
        account: c.account ? { id: c.account, name: name(c.account) } : null,
        payoutAccount: c.payoutAccount ? { id: c.payoutAccount, name: name(c.payoutAccount) } : null,
        bankDepositsImported: c.bankDepositsImported,
        incomeCategory: c.incomeCategory || null,
        feeCategory: c.feeCategory || null,
        lastSyncAt: c.lastSyncAt,
        lastSyncStatus: c.lastSyncStatus,
        lastSyncError: c.lastSyncError
    };
}

async function accountNameMap(ownerId) {
    const accounts = await accountsDb.list(ownerId);
    return new Map(accounts.map((a) => [String(a._id), a.name]));
}

// Validates the settings shared by create and update. `partial` = only what
// was submitted. Returns { data } or { error }.
async function parseSettings(req, { partial, existing }) {
    const ownerId = req.session.userId;
    const b = req.body || {};
    const data = {};
    let newAccount = null;

    if (b.label !== undefined) {
        const label = String(b.label).trim();
        if (!label || label.length > MAX_LABEL) return { error: `label is required and must be ${MAX_LABEL} characters or fewer` };
        data.label = label;
    }
    if (b.key !== undefined && b.key !== '') {
        const key = String(b.key).trim();
        if (!KEY_RE.test(key)) {
            return { error: 'Use a restricted key (it starts with rk_live_ or rk_test_). Create one in the Stripe dashboard under Developers > API keys with read-only access.' };
        }
        try {
            await verifyKey(key);
        } catch (err) {
            return { error: `Stripe rejected that key: ${err.message}` };
        }
        data.key = key;
    } else if (!partial) {
        return { error: 'A Stripe restricted key is required' };
    }

    // The Balanced account mirroring the Stripe balance: an existing one, or a
    // new off-budget one created here.
    if (b.account !== undefined && b.account !== '') {
        if (!isId(b.account) || !(await accountsDb.findById(b.account, ownerId))) return { error: 'Unknown Stripe account' };
        data.account = b.account;
    } else if (b.newAccount) {
        const name = String(b.newAccount.name || '').trim();
        if (!name) return { error: 'Give the new account a name' };
        let entity = null;
        if (b.newAccount.entity) {
            if (!isId(b.newAccount.entity) || !(await entitiesDb.findById(b.newAccount.entity, ownerId))) return { error: 'Unknown entity' };
            entity = b.newAccount.entity;
        }
        // Only validated here; saveWithNewAccount creates it once every other field has passed, so a rejected
        // form (say a stale category id) doesn't leave an empty account behind each time it's retried.
        newAccount = { name, entity };
    } else if (!partial) {
        return { error: 'Choose or create the account that mirrors your Stripe balance' };
    }

    if (b.payoutAccount !== undefined) {
        if (b.payoutAccount === null || b.payoutAccount === '') data.payoutAccount = null;
        else if (!isId(b.payoutAccount) || !(await accountsDb.findById(b.payoutAccount, ownerId))) return { error: 'Unknown payout account' };
        else data.payoutAccount = b.payoutAccount;
    }
    // Compared after merging with what is saved, so changing only the Stripe account to the one already used for payouts
    // (or only the payout account to the Stripe account) is caught too. A new account replaces the connection's current
    // one, and can't be the payout account since it doesn't exist yet.
    const stripeAccount = newAccount ? null : (data.account || (existing && existing.account));
    const payoutAccount = data.payoutAccount !== undefined ? data.payoutAccount : (existing && existing.payoutAccount);
    if (payoutAccount && stripeAccount && String(payoutAccount) === String(stripeAccount)) {
        return { error: 'The payout account must be a different account from the Stripe account' };
    }

    for (const field of ['incomeCategory', 'feeCategory']) {
        if (b[field] === undefined) continue;
        if (b[field] === null || b[field] === '') data[field] = null;
        else if (!isId(b[field]) || !(await categoriesDb.findById(b[field], ownerId))) return { error: `Unknown ${field}` };
        else data[field] = b[field];
    }
    if (b.bankDepositsImported !== undefined) data.bankDepositsImported = !!b.bankDepositsImported;
    return { data, newAccount };
}

// Creates the requested new account (if any) just before `write` saves the connection, and deletes it again if that
// write fails. The account is off-budget: the Stripe balance is business money, not part of the personal envelope
// budget.
async function saveWithNewAccount(ownerId, parsed, write) {
    let created = null;
    if (parsed.newAccount) {
        const { name, entity } = parsed.newAccount;
        created = await accountsDb.create({ owner: ownerId, name, type: 'other', onBudget: false, entity, startingBalanceCents: 0 });
        parsed.data.account = created._id;
    }
    try {
        return await write();
    } catch (err) {
        if (created) await accountsDb.remove(created._id, ownerId).catch(() => {});
        throw err;
    }
}

async function list(req, res) {
    const ownerId = req.session.userId;
    const [connections, accountNames] = await Promise.all([connectionsDb.list(ownerId), accountNameMap(ownerId)]);
    res.json({ connections: connections.map((c) => serialize(c, { accountNames })) });
}

async function create(req, res) {
    const ownerId = req.session.userId;
    const parsed = await parseSettings(req, { partial: false });
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const connection = await saveWithNewAccount(ownerId, parsed, () => connectionsDb.create({ owner: ownerId, label: 'Stripe', ...parsed.data }));
    res.status(201).json(serialize(connection, { accountNames: await accountNameMap(ownerId) }));
}

async function update(req, res) {
    const ownerId = req.session.userId;
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const existing = await connectionsDb.findById(req.params.id, ownerId);
    if (!existing) return res.status(404).json({ error: 'Not found' });
    const parsed = await parseSettings(req, { partial: true, existing });
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const connection = await saveWithNewAccount(ownerId, parsed, () => connectionsDb.update(existing._id, parsed.data, ownerId));
    res.json(serialize(connection, { accountNames: await accountNameMap(ownerId) }));
}

async function sync(req, res) {
    const ownerId = req.session.userId;
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const connection = await connectionsDb.findById(req.params.id, ownerId);
    if (!connection) return res.status(404).json({ error: 'Not found' });
    try {
        const result = await syncConnection(connection);
        res.json(result);
    } catch (err) {
        res.status(502).json({ error: `Stripe sync failed: ${err.message}` });
    }
}

async function remove(req, res) {
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const connection = await connectionsDb.remove(req.params.id, req.session.userId);
    if (!connection) return res.status(404).json({ error: 'Not found' });
    res.status(204).end();
}

module.exports = { list, create, update, sync, remove };
