// Pulls new transactions for every local Account linked to a SimplefinConnection
// and auto-commits them straight to the register — unlike CSV/OFX import
// (controllers/importController.js), which stops at a preview the user
// confirms, a scheduled sync has no one to show a preview to. It leans on
// the same dedupe key convention (services/import/dedupe.js's
// partitionNewRows) and the same rules engine (services/rules/applyRules.js)
// CSV/OFX import already uses, so a rule written for one import path also
// categorizes the other automatically.
const { decrypt } = require('../../utils/secretCrypto');
const { fetchAccounts } = require('./simplefinClient');
const { parseRows } = require('../import/simplefinImport');
const { partitionNewRows } = require('../import/dedupe');
const accountsDb = require('../database/accounts');
const transactionsDb = require('../database/transactions');
const rulesDb = require('../database/rules');
const usersDb = require('../database/users');
const timezoneSettings = require('../settings/timezone');
const connectionsDb = require('../database/simplefinConnections');
const { applyRulesResolved } = require('../rules/applyRules');
const logger = require('../../utils/logger');
const Category = require('../../models/category');
const Project = require('../../models/project');

// First-ever sync for a connection backfills this far; subsequent syncs
// only need to look back far enough to cover any gap since the last run,
// plus a small overlap in case a transaction posts/settles a few days after
// it first appears (SimpleFIN accounts for this with `pending`, but a
// margin here is cheap insurance against a missed edge).
const INITIAL_BACKFILL_DAYS = 90;
const SYNC_OVERLAP_DAYS = 7;

function daysAgo(n) {
    return new Date(Date.now() - n * 24 * 60 * 60 * 1000);
}

const isDuplicateKey = (err) => !!err && (err.code === 11000 || err.codeName === 'DuplicateKey' || /E11000/.test(String(err.message)));

// One sync per connection at a time within this process. The boot run, the 4-hourly cron, Sync All and an account's
// own sync button all reach this file, and two overlapping runs would each fetch the same window and each insert
// every new row. Keyed by connection id; syncAccount shares its connection's entry because it touches the same rows.
// (The unique syncKey index on transactions covers a second server.)
const running = new Map();

const ALREADY_RUNNING = 'A sync for this connection is already running. Try again in a minute.';

function runExclusive(connectionId, kind, work) {
    const key = String(connectionId);
    const current = running.get(key);
    if (current) {
        // Two connection-wide syncs want the same outcome, so the second just shares the first's result.
        if (kind === 'connection' && current.kind === 'connection') return current.promise;
        return Promise.resolve({ created: 0, warnings: [ALREADY_RUNNING], alreadyRunning: true });
    }
    const promise = Promise.resolve().then(work).finally(() => running.delete(key));
    running.set(key, { kind, promise });
    return promise;
}

// Pulls and commits new transactions for one local account against its
// already-fetched remote SimpleFIN account data. Shared by syncConnection
// (looping over every linked account in one bridge call) and syncAccount
// (a single account, its own bridge call) below — everything about turning
// a remote account's rows into local transactions is identical either way,
// only how the remote data gets fetched differs.
async function applyAccountSync(ownerId, localAccount, remote, activeRules) {
    const warnings = [];
    let created = 0;

    // Only the backfill window is capped (INITIAL_BACKFILL_DAYS above) — the
    // account's own ledger balance is startingBalanceCents plus every
    // imported transaction, with nothing to represent whatever happened
    // before that window. For a brand-new account (no prior transactions,
    // still at the default $0 starting balance — the common case when
    // "link" created it fresh, see controllers/simplefinController.js) that
    // leaves the register short by the account's entire pre-backfill
    // history, even though the bank-reported balance above it looks right.
    // Reconciled below once this sync's rows are known: starting balance :=
    // bank's current balance minus the transactions just imported, so the
    // two agree immediately instead of drifting by whatever activity fell
    // outside the window. Skipped for an account with any history already
    // (linking an existing, already-in-use account to bank sync for the
    // first time) or a starting balance the user already set on purpose —
    // either way this isn't ours to overwrite.
    const eligibleForReconcile = localAccount.startingBalanceCents === 0
        && !(await transactionsDb.existsForAccount(localAccount._id, ownerId));

    // Each transaction is dated by the calendar day it fell on in the owner's time zone, like a hand-entered one.
    const owner = await usersDb.findById(ownerId);
    const timeZone = timezoneSettings.resolveTimezone(owner && owner.preferences && owner.preferences.timezone);
    const { rows, errors } = parseRows(remote, localAccount._id, timeZone);
    warnings.push(...errors.map(e => `"${localAccount.name}": ${e}`));

    const { newRows } = await partitionNewRows(rows, transactionsDb, ownerId);
    // A rule's category and project are free text in the database. Only this owner's own are used, so a rule holding
    // someone else's id, or no id at all, leaves the row uncategorized instead of writing it or failing the import.
    const ownedIds = async (Model) => new Set((await Model.find({ owner: ownerId }).select('_id').lean().exec()).map((d) => String(d._id)));
    const [categoryIds, projectIds] = newRows.length ? await Promise.all([ownedIds(Category), ownedIds(Project)]) : [new Set(), new Set()];
    const own = (ids, id, what, rule) => {
        if (!id) return null;
        if (ids.has(String(id))) return id;
        logger.warn(`SimpleFIN sync: a rule set a ${what} that is not one of this owner's (${rule}); the transaction was left without it`);
        return null;
    };
    let sortOrder = Date.now();
    let importedCentsSum = 0;
    for (const row of newRows) {
        try {
            const suggestion = await applyRulesResolved(activeRules, { payee: row.payeeName, notes: row.notes, amountCents: row.amountCents }, ownerId);
            warnings.push(...suggestion.problems.map((p) => `"${localAccount.name}": ${p}; the transaction was saved without it`));
            await transactionsDb.create({
                owner: ownerId,
                account: localAccount._id,
                date: row.date,
                payee: suggestion.payee ? suggestion.payee._id : null,
                amountCents: row.amountCents,
                category: own(categoryIds, suggestion.categoryId, 'category', suggestion.categoryId),
                project: own(projectIds, suggestion.projectId, 'project', suggestion.projectId),
                cleared: row.pending ? 'pending' : 'cleared',
                tags: suggestion.tags.map(t => t._id),
                notes: row.notes || '',
                importedId: row.importedId,
                syncKey: row.importedId,
                sortOrder: sortOrder--
            });
            created++;
            importedCentsSum += row.amountCents;
        } catch (err) {
            if (isDuplicateKey(err)) {
                // Another sync (a second server, since one process runs a single sync per connection) stored this
                // row between partitionNewRows and now. It is in the register, so it counts toward the imported
                // total the starting balance is derived from, but it isn't ours to count as created.
                importedCentsSum += row.amountCents;
                continue;
            }
            logger.error(`SimpleFIN sync: failed to create transaction for "${localAccount.name}" (${row.importedId}): ${err.message}`);
            warnings.push(`"${localAccount.name}": couldn't save a transaction dated ${row.date.slice(0, 10)} — ${err.message}`);
        }
    }

    if (remote.balance != null) {
        const accountUpdate = {
            simplefinBalanceCents: Math.round(parseFloat(remote.balance) * 100),
            simplefinBalanceDate: remote['balance-date'] ? new Date(remote['balance-date'] * 1000) : new Date()
        };
        if (eligibleForReconcile) {
            accountUpdate.startingBalanceCents = accountUpdate.simplefinBalanceCents - importedCentsSum;
        }
        await accountsDb.update(localAccount._id, accountUpdate, ownerId);
    }

    return { created, warnings };
}

// Syncs every locally-linked account under one connection, in a single
// bridge call. Always records a lastSyncAt/status/error on the connection,
// even on failure, so the UI can show connection health without a separate
// polling endpoint.
const syncConnection = (connection) => runExclusive(connection._id, 'connection', () => syncConnectionNow(connection));

async function syncConnectionNow(connection) {
    const ownerId = connection.owner;
    const linkedAccounts = (await accountsDb.findLinkedToSimplefin(connection._id, ownerId)).filter((a) => !a.closed);
    if (linkedAccounts.length === 0) {
        await connectionsDb.updateSyncResult(connection._id, { status: 'ok' });
        return { created: 0, warnings: [] };
    }

    const warnings = [];
    let created = 0;

    try {
        const accessUrl = decrypt({ iv: connection.accessUrlIv, ciphertext: connection.accessUrlCiphertext }, connection.owner);
        // connection.lastSyncAt tracks the connection as a whole, not each
        // linked account individually — a newly-linked account under a
        // connection that's already synced before would otherwise only get
        // the short overlap window on its first sync and silently miss its
        // backfill. simplefinBalanceDate stays null until an account has
        // synced at least once, so it doubles as a reliable per-account "has
        // this ever synced" flag. Widening the whole request's window when
        // any linked account is on its first sync is harmless for the
        // already-synced ones — the extra rows just get deduped below.
        const anyFirstSync = linkedAccounts.some(a => !a.simplefinBalanceDate);
        const startDate = (connection.lastSyncAt && !anyFirstSync) ? daysAgo(SYNC_OVERLAP_DAYS) : daysAgo(INITIAL_BACKFILL_DAYS);
        const accountIds = linkedAccounts.map(a => a.simplefinAccountId);
        const { accounts: remoteAccounts, errors: topErrors } = await fetchAccounts(accessUrl, { startDate, accountIds });
        warnings.push(...topErrors);

        const remoteById = new Map(remoteAccounts.map(r => [r.id, r]));
        const activeRules = await rulesDb.findActive(ownerId);

        for (const localAccount of linkedAccounts) {
            const remote = remoteById.get(localAccount.simplefinAccountId);
            if (!remote) {
                warnings.push(`"${localAccount.name}": not returned by SimpleFIN this sync (removed at the bridge?)`);
                continue;
            }
            const result = await applyAccountSync(ownerId, localAccount, remote, activeRules);
            created += result.created;
            warnings.push(...result.warnings);
        }

        await connectionsDb.updateSyncResult(connection._id, { status: 'ok', error: warnings.length ? warnings.join('; ') : null });
        return { created, warnings };
    } catch (err) {
        logger.error(`SimpleFIN sync failed for connection ${connection._id}: ${err.message}`);
        await connectionsDb.updateSyncResult(connection._id, { status: 'error', error: err.message });
        throw err;
    }
}

// Syncs just one locally-linked account, in its own bridge call — the
// Accounts page's per-account "sync now" button (as opposed to syncConnection
// above, which pulls every account under the same bridge connection at
// once). Deliberately does NOT touch the connection's own lastSyncAt/status:
// those describe when the connection as a whole was last fully synced, and
// bumping them from a single-account sync would shorten the backfill window
// a future full sync computes for this connection's OTHER accounts, even
// though they weren't actually touched here. The account's own
// simplefinBalanceDate (set below) is what this sync's own "how far back do
// I need to look" decision is based on, so it stays accurate regardless.
const syncAccount = (connection, localAccount) => runExclusive(connection._id, 'account', () => syncAccountNow(connection, localAccount));

async function syncAccountNow(connection, localAccount) {
    const ownerId = connection.owner;
    if (localAccount.closed) return { created: 0, warnings: [`"${localAccount.name}" is closed, so it was not synced`] };
    try {
        const accessUrl = decrypt({ iv: connection.accessUrlIv, ciphertext: connection.accessUrlCiphertext }, connection.owner);
        const startDate = localAccount.simplefinBalanceDate ? daysAgo(SYNC_OVERLAP_DAYS) : daysAgo(INITIAL_BACKFILL_DAYS);
        const { accounts: remoteAccounts, errors: topErrors } = await fetchAccounts(accessUrl, { startDate, accountIds: [localAccount.simplefinAccountId] });

        const remote = remoteAccounts.find(r => r.id === localAccount.simplefinAccountId);
        if (!remote) {
            return { created: 0, warnings: [...topErrors, `"${localAccount.name}": not returned by SimpleFIN this sync (removed at the bridge?)`] };
        }

        const activeRules = await rulesDb.findActive(ownerId);
        const result = await applyAccountSync(ownerId, localAccount, remote, activeRules);
        return { created: result.created, warnings: [...topErrors, ...result.warnings] };
    } catch (err) {
        logger.error(`SimpleFIN sync failed for account ${localAccount._id}: ${err.message}`);
        throw err;
    }
}

module.exports = { syncConnection, syncAccount };
