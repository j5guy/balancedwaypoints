const connectionsDb = require('../services/database/simplefinConnections');
const accountsDb = require('../services/database/accounts');
const { ACCOUNT_TYPES } = require('../models/account');
const { claimAccessUrl, fetchAccounts, SimplefinError } = require('../services/simplefin/simplefinClient');
const { syncConnection } = require('../services/simplefin/syncService');
const { encrypt, decrypt } = require('../utils/secretCrypto');
const logger = require('../utils/logger');

// Never includes the access URL (encrypted or not) — the client has no
// legitimate use for it once a connection is saved.
function serializeConnection(connection, linkedAccounts) {
    return {
        id: connection._id,
        label: connection.label,
        createdAt: connection.createdAt,
        lastSyncAt: connection.lastSyncAt,
        lastSyncStatus: connection.lastSyncStatus,
        lastSyncError: connection.lastSyncError,
        linkedAccounts: (linkedAccounts || []).map(a => ({ id: a._id, name: a.name, simplefinAccountId: a.simplefinAccountId }))
    };
}

function serializeRemoteAccount(remote) {
    return {
        id: remote.id,
        name: remote.name,
        org: remote.org ? remote.org.name : null,
        currency: remote.currency || null,
        balanceCents: remote.balance != null ? Math.round(parseFloat(remote.balance) * 100) : null
    };
}

async function list(req, res) {
    const [connections, accounts] = await Promise.all([
        connectionsDb.list(req.session.userId),
        accountsDb.list(req.session.userId)
    ]);
    const result = connections.map(c => serializeConnection(
        c,
        accounts.filter(a => a.simplefinConnection && String(a.simplefinConnection) === String(c._id))
    ));
    res.json({ connections: result });
}

// Claims the one-time setup token, saves the resulting access URL
// (encrypted), and immediately fetches the remote account list once so the
// UI can offer account-linking without a second round trip. That initial
// fetch failing doesn't fail the whole request — the connection is already
// saved and usable, the user just needs to revisit linking (GET
// /:id/remote-accounts) if the bridge was briefly unavailable.
async function create(req, res) {
    const { setupToken, label } = req.body || {};
    if (!String(setupToken || '').trim()) return res.status(400).json({ error: 'setupToken is required' });

    let accessUrl;
    try {
        accessUrl = await claimAccessUrl(setupToken);
    } catch (err) {
        if (err instanceof SimplefinError) return res.status(400).json({ error: err.message });
        throw err;
    }

    const { iv, ciphertext } = encrypt(accessUrl, req.session.userId);
    const connection = await connectionsDb.create({
        owner: req.session.userId,
        label: String(label || '').trim().slice(0, 150) || 'Bank connection',
        accessUrlIv: iv,
        accessUrlCiphertext: ciphertext
    });

    let remoteAccounts = [];
    try {
        const { accounts } = await fetchAccounts(accessUrl);
        remoteAccounts = accounts.map(serializeRemoteAccount);
    } catch (err) {
        logger.error(`SimpleFIN: initial account fetch failed for connection ${connection._id}: ${err.message}`);
    }

    res.status(201).json({ connection: serializeConnection(connection, []), remoteAccounts });
}

// Live re-fetch of the remote account list — used both to (re)populate the
// linking UI and to notice a new account added at the bridge after the
// connection was first set up.
async function remoteAccountsFor(req, res) {
    const connection = await connectionsDb.findById(req.params.id, req.session.userId);
    if (!connection) return res.status(404).json({ error: 'Not found' });

    try {
        const accessUrl = decrypt({ iv: connection.accessUrlIv, ciphertext: connection.accessUrlCiphertext }, connection.owner);
        const { accounts, errors } = await fetchAccounts(accessUrl);
        res.json({ remoteAccounts: accounts.map(serializeRemoteAccount), errors });
    } catch (err) {
        res.status(502).json({ error: err.message });
    }
}

// Body: { simplefinAccountId, accountId } to link an existing Account, or
// { simplefinAccountId, newAccount: { name, type, onBudget } } to create one.
async function link(req, res) {
    const connection = await connectionsDb.findById(req.params.id, req.session.userId);
    if (!connection) return res.status(404).json({ error: 'Not found' });

    const { accountId, newAccount } = req.body || {};
    const simplefinAccountId = String((req.body || {}).simplefinAccountId || '').trim();
    if (!simplefinAccountId) return res.status(400).json({ error: 'simplefinAccountId is required' });
    const ownerId = req.session.userId;

    // The id has to be one this connection really has, or the account would be linked to nothing and every sync
    // would only warn that the bank no longer lists it.
    try {
        const accessUrl = decrypt({ iv: connection.accessUrlIv, ciphertext: connection.accessUrlCiphertext }, connection.owner);
        const { accounts } = await fetchAccounts(accessUrl, { accountIds: [simplefinAccountId] });
        if (!accounts.some((r) => r.id === simplefinAccountId)) return res.status(400).json({ error: 'That bank account is not part of this connection' });
    } catch (err) {
        return res.status(502).json({ error: err.message });
    }

    // Linking one bank account to two local accounts makes every sync import each transaction into both, doubling
    // spending and balances, so a bank account can feed only one local account.
    const linked = await accountsDb.findLinkedToSimplefin(connection._id, ownerId);
    const holder = linked.find((a) => a.simplefinAccountId === simplefinAccountId);
    if (holder && String(holder._id) !== String(accountId)) {
        return res.status(409).json({ error: `That bank account is already linked to "${holder.name}". Unlink it there first.` });
    }

    let targetAccountId = accountId;
    let createdNew = false;
    if (targetAccountId) {
        const target = await accountsDb.findById(targetAccountId, ownerId);
        if (!target) return res.status(404).json({ error: 'Account not found' });
        // Re-pointing a linked account would mix two banks' transactions in one register.
        if (target.simplefinAccountId && (String(target.simplefinConnection) !== String(connection._id) || target.simplefinAccountId !== simplefinAccountId)) {
            return res.status(409).json({ error: `"${target.name}" is already linked to a different bank account. Unlink it first.` });
        }
    } else {
        const name = String((newAccount && newAccount.name) || '').trim();
        if (!name) return res.status(400).json({ error: 'accountId or newAccount.name is required' });
        if (newAccount.type && !ACCOUNT_TYPES.includes(newAccount.type)) return res.status(400).json({ error: 'Invalid account type' });

        const created = await accountsDb.create({
            owner: ownerId,
            name,
            type: newAccount.type || 'checking',
            onBudget: newAccount.onBudget !== false,
            startingBalanceCents: 0
        });
        targetAccountId = created._id;
        createdNew = true;
    }

    let account;
    try {
        account = await accountsDb.update(targetAccountId, { simplefinConnection: connection._id, simplefinAccountId }, ownerId);
    } catch (err) {
        // The unique index on accounts caught a second link request that got past the check above.
        if (createdNew) await accountsDb.remove(targetAccountId, ownerId);
        if (err && err.code === 11000) return res.status(409).json({ error: 'That bank account is already linked to another account. Unlink it there first.' });
        throw err;
    }
    if (!account) return res.status(404).json({ error: 'Account not found' });

    res.json({ id: account._id, name: account.name, simplefinAccountId: account.simplefinAccountId });
}

async function syncNow(req, res) {
    const connection = await connectionsDb.findById(req.params.id, req.session.userId);
    if (!connection) return res.status(404).json({ error: 'Not found' });

    try {
        const result = await syncConnection(connection);
        res.json(result);
    } catch (err) {
        res.status(502).json({ error: err.message });
    }
}

async function remove(req, res) {
    const connection = await connectionsDb.remove(req.params.id, req.session.userId);
    if (!connection) return res.status(404).json({ error: 'Not found' });
    res.status(204).end();
}

// The nav's "Sync All" button (see views/components/nav.ejs) — runs every
// one of this user's connections in one request instead of making the
// client loop calls to syncNow above. One connection failing doesn't stop
// the rest; each result is reported individually so the caller can show
// which (if any) had trouble.
async function syncAll(req, res) {
    const connections = await connectionsDb.list(req.session.userId);
    let created = 0;
    const warnings = [];
    for (const connection of connections) {
        try {
            const result = await syncConnection(connection);
            created += result.created;
            warnings.push(...result.warnings.map(w => `${connection.label}: ${w}`));
        } catch (err) {
            warnings.push(`${connection.label}: ${err.message}`);
        }
    }
    res.json({ connectionsSynced: connections.length, created, warnings });
}

module.exports = { list, create, remoteAccountsFor, link, syncNow, syncAll, remove };
