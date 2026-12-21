const accounts = require('../services/database/accounts');
const accountShares = require('../services/database/accountShares');
const accountGroups = require('../services/database/accountGroups');
const entitiesDb = require('../services/database/entities');
const schedulesDb = require('../services/database/schedules');
const connectionsDb = require('../services/database/simplefinConnections');
const { syncAccount } = require('../services/simplefin/syncService');
const { ACCOUNT_TYPES } = require('../models/account');
const { PERMISSIONS } = require('../models/accountShare');
const { LIMITS, firstProblem, checkInt, checkText } = require('../utils/validate');
const { HEX_COLOR_RE, DEFAULT_FORECAST_COLOR, checkHexColor } = require('../utils/hexColor');

// Server-side shape checks for the account form (the schema caps the name; notes are stored encrypted, so
// they're capped here, along with the optional address and vehicle text fields and the whole-number cents).
const ACCOUNT_TEXT_FIELDS = ['address', 'city', 'state', 'zip', 'vehicleYear', 'vehicleMake', 'vehicleModel', 'vehicleTrim', 'vehicleVin'];
function inputProblem(body) {
    const b = body || {};
    return firstProblem(
        checkText('Name', b.name, { max: LIMITS.name }),
        checkText('Notes', b.notes, { max: LIMITS.text }),
        ...ACCOUNT_TEXT_FIELDS.map((f) => checkText(f, b[f], { max: LIMITS.name })),
        checkInt('startingBalanceCents', b.startingBalanceCents === '' ? undefined : b.startingBalanceCents, { required: false }),
        checkInt('forecastThresholdCents', b.forecastThresholdCents === '' ? undefined : b.forecastThresholdCents, { required: false }),
        checkInt('forecastMaxCents', b.forecastMaxCents === '' ? undefined : b.forecastMaxCents, { required: false }),
        checkHexColor('forecastThresholdColor', b.forecastThresholdColor)
    );
}

// null clears the group (a fully-supported "ungrouped" state); any other
// value must resolve to a group this owner actually has, same ownership
// check every other owner-scoped lookup in this file already does.
async function resolveGroupId(group, ownerId) {
    if (group === undefined) return undefined;
    if (group === null || group === '') return null;
    const found = await accountGroups.findById(group, ownerId);
    if (!found) throw new Error('Invalid account group');
    return found._id;
}

// Business mode: null/'' unassigns the account from any entity; otherwise it
// must be an entity this owner has.
async function resolveEntityId(entity, ownerId) {
    if (entity === undefined) return undefined;
    if (entity === null || entity === '') return null;
    const found = await entitiesDb.findById(entity, ownerId);
    if (!found) throw new Error('Invalid entity');
    return found._id;
}

// Same idea as resolveGroupId above but for a list — an empty array clears
// every pairing, any other value must be an array of ids this owner
// actually has accounts for. `excludeId` (only set on update, never create)
// blocks pointing an account at itself. Dedupes silently rather than
// erroring — the client always sends whatever's checked, and a double-
// submit or a stale checkbox state shouldn't be a hard failure.
async function resolveLinkedAccountIds(linkedAccounts, ownerId, excludeId) {
    if (linkedAccounts === undefined) return undefined;
    if (!Array.isArray(linkedAccounts)) throw new Error('linkedAccounts must be an array');
    const uniqueIds = [...new Set(linkedAccounts.filter(Boolean).map(String))];
    if (excludeId && uniqueIds.includes(String(excludeId))) throw new Error("An account can't be linked to itself");
    const resolved = [];
    for (const id of uniqueIds) {
        const found = await accounts.findById(id, ownerId);
        if (!found) throw new Error('Invalid linked account');
        resolved.push(found._id);
    }
    return resolved;
}

function serialize({ account, balanceCents, role, ownerName, ownerId, shareId }) {
    return {
        id: account._id,
        name: account.name,
        type: account.type,
        onBudget: account.onBudget,
        entity: account.entity ? String(account.entity) : null,
        startingBalanceCents: account.startingBalanceCents,
        forecastThresholdCents: account.forecastThresholdCents != null ? account.forecastThresholdCents : null,
        forecastMaxCents: account.forecastMaxCents != null ? account.forecastMaxCents : null,
        // Whatever is stored, only a plain #rrggbb ever leaves the server (a bad value from an old bug or a restored file).
        forecastThresholdColor: HEX_COLOR_RE.test(account.forecastThresholdColor || '') ? account.forecastThresholdColor : DEFAULT_FORECAST_COLOR,
        forecastExpandedByDefault: account.forecastExpandedByDefault !== false,
        lastReconciledDate: account.lastReconciledDate || null,
        lastReconciledBalanceCents: account.lastReconciledBalanceCents != null ? account.lastReconciledBalanceCents : null,
        closed: account.closed,
        notes: account.notes,
        sortOrder: account.sortOrder,
        group: account.group || undefined,
        linkedAccounts: account.linkedAccounts || [],
        address: account.address || '',
        city: account.city || '',
        state: account.state || '',
        zip: account.zip || '',
        vehicleYear: account.vehicleYear || '',
        vehicleMake: account.vehicleMake || '',
        vehicleModel: account.vehicleModel || '',
        vehicleTrim: account.vehicleTrim || '',
        vehicleVin: account.vehicleVin || '',
        balanceCents: balanceCents != null ? balanceCents : undefined,
        // 'owner' unless this came through the shared-with-me path — lets
        // the register (public/js/register.js) know whether to show write
        // controls at all, and the Accounts page know which table to render
        // a row in.
        role: role || 'owner',
        ownerName: ownerName || undefined,
        ownerId: ownerId || undefined,
        shareId: shareId || undefined,
        // Bank sync (see services/simplefin/) — both null for a normal
        // manually-managed account. simplefinBalanceCents is the
        // bank-reported balance as of the last sync, purely for the
        // register's own reconciliation display; it never affects
        // balanceCents above, which is always computed from transactions.
        simplefinConnection: account.simplefinConnection || undefined,
        simplefinAccountId: account.simplefinAccountId || undefined,
        simplefinBalanceCents: account.simplefinBalanceCents != null ? account.simplefinBalanceCents : undefined,
        simplefinBalanceDate: account.simplefinBalanceDate || undefined
    };
}

function serializeShare(share) {
    return {
        id: share._id,
        permission: share.permission,
        sharedWith: share.sharedWith ? { id: share.sharedWith._id, email: share.sharedWith.email, displayName: share.sharedWith.displayName } : null
    };
}

async function list(req, res) {
    const withBalances = await accounts.balancesForAll(req.session.userId);
    res.json({ accounts: withBalances.map(serialize) });
}

// Every account shared with the current user by someone else — a distinct
// list from list() above (which stays owned-accounts-only, since that's
// what Dashboard/Reports/the register's own "transfer to" dropdown expect).
async function sharedWithMe(req, res) {
    const shares = await accountShares.listSharedWithMe(req.session.userId);
    const result = await Promise.all(shares.map(async (s) => {
        const balanceCents = await accounts.balanceForAccountDoc(s.account);
        return serialize({
            account: s.account,
            balanceCents,
            role: s.permission,
            ownerName: s.owner ? (s.owner.displayName || s.owner.email) : 'Unknown',
            ownerId: s.owner ? s.owner._id : null,
            shareId: s._id
        });
    }));
    res.json({ accounts: result });
}

async function get(req, res) {
    const access = await accountShares.resolveAccountAccess(req.params.id, req.session.userId);
    if (!access) return res.status(404).json({ error: 'Not found' });
    const balanceCents = await accounts.balanceForAccountDoc(access.account);
    res.json(serialize({ account: access.account, balanceCents, role: access.role }));
}

async function create(req, res) {
    const {
        name, type, onBudget, startingBalanceCents, forecastThresholdCents, forecastMaxCents, forecastThresholdColor, forecastExpandedByDefault, notes, group, linkedAccounts,
        address, city, state, zip, vehicleYear, vehicleMake, vehicleModel, vehicleTrim, vehicleVin
    } = req.body || {};
    if (!String(name || '').trim()) return res.status(400).json({ error: 'name is required' });
    if (type && !ACCOUNT_TYPES.includes(type)) return res.status(400).json({ error: 'Invalid account type' });
    const badInput = inputProblem(req.body);
    if (badInput) return res.status(400).json({ error: badInput });

    let groupId, linkedAccountIds;
    try {
        groupId = await resolveGroupId(group, req.session.userId);
        linkedAccountIds = await resolveLinkedAccountIds(linkedAccounts, req.session.userId);
    } catch (err) {
        return res.status(400).json({ error: err.message });
    }

    const account = await accounts.create({
        owner: req.session.userId,
        name: String(name).trim(),
        type: type || 'checking',
        onBudget: onBudget !== false,
        startingBalanceCents: Number(startingBalanceCents) || 0,
        forecastThresholdCents: forecastThresholdCents != null && forecastThresholdCents !== '' ? Number(forecastThresholdCents) : null,
        forecastMaxCents: forecastMaxCents != null && forecastMaxCents !== '' ? Number(forecastMaxCents) : null,
        forecastThresholdColor: forecastThresholdColor || DEFAULT_FORECAST_COLOR,
        forecastExpandedByDefault: forecastExpandedByDefault !== false,
        notes: notes || '',
        group: groupId || null,
        linkedAccounts: linkedAccountIds || [],
        address: address || '',
        city: city || '',
        state: state || '',
        zip: zip || '',
        vehicleYear: vehicleYear || '',
        vehicleMake: vehicleMake || '',
        vehicleModel: vehicleModel || '',
        vehicleTrim: vehicleTrim || '',
        vehicleVin: vehicleVin || ''
    });
    res.status(201).json(serialize({ account, balanceCents: account.startingBalanceCents }));
}

// Renaming/closing/deleting the account itself stays owner-only at every
// share tier (see the Phase 2 plan's access table) — these three, plus
// forceRemove below, deliberately keep the plain req.session.userId owner
// check rather than resolveAccountAccess.
async function update(req, res) {
    const {
        name, type, onBudget, entity, startingBalanceCents, forecastThresholdCents, forecastMaxCents, forecastThresholdColor, forecastExpandedByDefault, closed, notes, sortOrder, group, linkedAccounts,
        address, city, state, zip, vehicleYear, vehicleMake, vehicleModel, vehicleTrim, vehicleVin
    } = req.body || {};
    if (type && !ACCOUNT_TYPES.includes(type)) return res.status(400).json({ error: 'Invalid account type' });
    const badInput = inputProblem(req.body);
    if (badInput) return res.status(400).json({ error: badInput });

    let groupId, linkedAccountIds, entityId;
    try {
        groupId = await resolveGroupId(group, req.session.userId);
        linkedAccountIds = await resolveLinkedAccountIds(linkedAccounts, req.session.userId, req.params.id);
        entityId = await resolveEntityId(entity, req.session.userId);
    } catch (err) {
        return res.status(400).json({ error: err.message });
    }

    const data = {};
    if (name !== undefined) data.name = String(name).trim();
    if (type !== undefined) data.type = type;
    if (onBudget !== undefined) data.onBudget = !!onBudget;
    if (entityId !== undefined) data.entity = entityId;
    if (startingBalanceCents !== undefined) data.startingBalanceCents = Number(startingBalanceCents) || 0;
    if (forecastThresholdCents !== undefined) data.forecastThresholdCents = forecastThresholdCents != null && forecastThresholdCents !== '' ? Number(forecastThresholdCents) : null;
    if (forecastMaxCents !== undefined) data.forecastMaxCents = forecastMaxCents != null && forecastMaxCents !== '' ? Number(forecastMaxCents) : null;
    if (forecastThresholdColor !== undefined) data.forecastThresholdColor = forecastThresholdColor || DEFAULT_FORECAST_COLOR;
    if (forecastExpandedByDefault !== undefined) data.forecastExpandedByDefault = !!forecastExpandedByDefault;
    if (closed !== undefined) data.closed = !!closed;
    if (notes !== undefined) data.notes = notes;
    if (sortOrder !== undefined) data.sortOrder = Number(sortOrder) || 0;
    if (groupId !== undefined) data.group = groupId;
    if (linkedAccountIds !== undefined) data.linkedAccounts = linkedAccountIds;
    if (address !== undefined) data.address = address;
    if (city !== undefined) data.city = city;
    if (state !== undefined) data.state = state;
    if (zip !== undefined) data.zip = zip;
    if (vehicleYear !== undefined) data.vehicleYear = vehicleYear;
    if (vehicleMake !== undefined) data.vehicleMake = vehicleMake;
    if (vehicleModel !== undefined) data.vehicleModel = vehicleModel;
    if (vehicleTrim !== undefined) data.vehicleTrim = vehicleTrim;
    if (vehicleVin !== undefined) data.vehicleVin = vehicleVin;

    const account = await accounts.update(req.params.id, data, req.session.userId);
    if (!account) return res.status(404).json({ error: 'Not found' });
    const balanceCents = await accounts.balanceFor(account._id, req.session.userId);
    // Left running, they would keep moving money into or out of an account nobody looks at any more
    const pausedSchedules = data.closed ? await schedulesDb.pauseForAccounts([account._id], req.session.userId) : 0;
    res.json({ ...serialize({ account, balanceCents }), pausedSchedules });
}

async function remove(req, res) {
    const account = await accounts.remove(req.params.id, req.session.userId);
    if (!account) return res.status(409).json({ error: 'Account has transactions and cannot be deleted — close it instead' });
    res.status(204).end();
}

// Deliberately separate from remove() above — this one deletes a closed
// account along with every transaction (including its half of any
// transfers) and schedule tied to it. Only reachable for accounts already
// marked closed (see services/database/accounts.js's forceRemove), so an
// active account can't be wiped by hitting the wrong endpoint.
async function forceRemove(req, res) {
    try {
        const account = await accounts.forceRemove(req.params.id, req.session.userId);
        if (!account) return res.status(404).json({ error: 'Not found' });
        res.status(204).end();
    } catch (err) {
        if (err instanceof accounts.ForceDeleteError) return res.status(400).json({ error: err.message });
        throw err;
    }
}

// Detaches this account from whatever SimpleFIN connection it's linked to —
// its transaction history stays put, it just stops receiving new synced
// rows and goes back to being a plain manual account. Doesn't touch the
// connection itself or any other account linked to it.
async function unlinkSimplefin(req, res) {
    const account = await accounts.update(req.params.id, {
        simplefinConnection: null,
        simplefinAccountId: null,
        simplefinBalanceCents: null,
        simplefinBalanceDate: null
    }, req.session.userId);
    if (!account) return res.status(404).json({ error: 'Not found' });
    const balanceCents = await accounts.balanceForAccountDoc(account);
    res.json(serialize({ account, balanceCents }));
}

// Syncs just this one account against its SimpleFIN bridge — the Accounts
// page's per-account "sync now" button, as opposed to the connection-wide
// "Sync all" (controllers/simplefinController.js's syncAll/syncNow), which
// pulls every account under the same bridge connection at once. See
// services/simplefin/syncService.js's syncAccount for why this deliberately
// doesn't touch the connection's own lastSyncAt/status.
async function syncSimplefin(req, res) {
    const account = await accounts.findById(req.params.id, req.session.userId);
    if (!account) return res.status(404).json({ error: 'Not found' });
    if (!account.simplefinConnection || !account.simplefinAccountId) {
        return res.status(400).json({ error: 'This account is not linked to a SimpleFIN connection' });
    }

    const connection = await connectionsDb.findById(account.simplefinConnection, req.session.userId);
    if (!connection) return res.status(404).json({ error: 'Its SimpleFIN connection no longer exists' });

    try {
        const result = await syncAccount(connection, account);
        res.json(result);
    } catch (err) {
        res.status(502).json({ error: err.message });
    }
}

// ── Sharing (owner-only management of who else can see/use this account) ──
async function listShares(req, res) {
    const account = await accounts.findById(req.params.id, req.session.userId);
    if (!account) return res.status(404).json({ error: 'Not found' });
    const shares = await accountShares.listForAccount(req.params.id, req.session.userId);
    res.json({ shares: shares.map(serializeShare) });
}

async function createShare(req, res) {
    const email = String((req.body || {}).email || '').trim();
    const { permission } = req.body || {};
    if (!email) return res.status(400).json({ error: 'email is required' });
    if (!PERMISSIONS.includes(permission)) return res.status(400).json({ error: 'permission must be "readonly" or "readwrite"' });

    const result = await accountShares.create({ accountId: req.params.id, ownerId: req.session.userId, sharedWithEmail: email, permission });
    if (result.error === 'not_found') return res.status(404).json({ error: 'Not found' });
    if (result.error === 'user_not_found') return res.status(404).json({ error: 'No user with that email — they need to sign up first' });
    if (result.error === 'self') return res.status(400).json({ error: "You can't share an account with yourself" });
    res.status(201).json(serializeShare(result.share));
}

async function updateShare(req, res) {
    const { permission } = req.body || {};
    if (!PERMISSIONS.includes(permission)) return res.status(400).json({ error: 'permission must be "readonly" or "readwrite"' });
    const share = await accountShares.update(req.params.shareId, req.params.id, req.session.userId, permission);
    if (!share) return res.status(404).json({ error: 'Not found' });
    res.json(serializeShare(share));
}

async function removeShare(req, res) {
    const share = await accountShares.remove(req.params.shareId, req.params.id, req.session.userId);
    if (!share) return res.status(404).json({ error: 'Not found' });
    res.status(204).end();
}

// Distinct owners the current user holds >=1 readwrite share with — powers
// the "Managing: [owner]" switcher on Budget/Payees/Rules/Schedules
// (routes/api/accountShares.js, a separate small router since this isn't
// scoped to one particular account the way everything above is).
async function actingOwners(req, res) {
    const owners = await accountShares.listActingOwners(req.session.userId);
    res.json({ owners: owners.map(o => ({ id: o._id, email: o.email, displayName: o.displayName })) });
}

module.exports = {
    list, sharedWithMe, get, create, update, remove, forceRemove, unlinkSimplefin, syncSimplefin,
    listShares, createShare, updateShare, removeShare, actingOwners
};
