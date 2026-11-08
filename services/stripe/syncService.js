// Pulls new Stripe balance transactions into the connection's Balanced account
// and auto-commits them, the same way services/simplefin/syncService.js does
// for a bank: dedupe by a stable imported id, run the user's rules, no preview.
// See ./mapping.js for how a balance transaction becomes register entries.
const mongoose = require('mongoose');
const Transaction = require('../../models/transaction');
const { listBalanceTransactions } = require('./stripeClient');
const { mapBalanceTransaction } = require('./mapping');
const transactionsDb = require('../database/transactions');
const accountsDb = require('../database/accounts');
const payeesDb = require('../database/payees');
const rulesDb = require('../database/rules');
const connectionsDb = require('../database/stripeConnections');
const { applyRulesResolved } = require('../rules/applyRules');
const logger = require('../../utils/logger');

const INITIAL_BACKFILL_DAYS = 90;
// Re-reads a little history each time so a late-appearing entry is not missed;
// the imported-id check makes the repeat harmless.
const SYNC_OVERLAP_DAYS = 7;
const DAY = 24 * 60 * 60;
const DAY_MS = DAY * 1000;
// A payout's bank deposit is expected within a few days; look this far either
// side of the payout date for it.
const PAYOUT_MATCH_BEFORE_DAYS = 1;
const PAYOUT_MATCH_AFTER_DAYS = 7;
const UNMATCHED_PAYOUT_WARN_DAYS = 10;

const DEFAULT_CATEGORY_KINDS = ['income', 'refund', 'dispute'];

async function importEntries(connection, balanceTransactions, warnings) {
    const ownerId = connection.owner;
    const items = [];
    for (const bt of balanceTransactions) {
        if (bt.currency !== 'usd') {
            warnings.push(`Skipped ${bt.id}: it is in ${String(bt.currency).toUpperCase()}, and only USD is supported.`);
            continue;
        }
        for (const entry of mapBalanceTransaction(bt)) {
            items.push({ bt, entry, importedId: `stripe:${bt.id}${entry.suffix}` });
        }
    }
    if (!items.length) return 0;

    const existing = await transactionsDb.findByImportedIds(items.map((i) => i.importedId), ownerId);
    const seen = new Set(existing.map((t) => t.importedId));
    const fresh = items.filter((i) => !seen.has(i.importedId));
    if (!fresh.length) return 0;

    const activeRules = await rulesDb.findActive(ownerId);
    let stripePayeeId = null;
    let sortOrder = Date.now();
    let created = 0;

    for (const { bt, entry, importedId } of fresh) {
        try {
            const isFee = entry.kind === 'fee';
            const suggestion = await applyRulesResolved(activeRules, { payee: isFee ? 'Stripe' : '', notes: entry.notes, amountCents: entry.amountCents }, ownerId);
            let payeeId = suggestion.payee ? suggestion.payee._id : null;
            if (!payeeId && isFee) {
                if (!stripePayeeId) stripePayeeId = (await payeesDb.findOrCreateByName('Stripe', ownerId))._id;
                payeeId = stripePayeeId;
            }
            // A payout is about to become a transfer, so it carries no category.
            let categoryId = null;
            if (entry.kind !== 'payout') {
                categoryId = suggestion.categoryId
                    || (isFee ? connection.feeCategory : (DEFAULT_CATEGORY_KINDS.includes(entry.kind) ? connection.incomeCategory : null))
                    || null;
            }
            await transactionsDb.create({
                owner: ownerId,
                account: connection.account,
                date: new Date(bt.created * 1000),
                payee: entry.kind === 'payout' ? null : payeeId,
                amountCents: entry.amountCents,
                category: categoryId,
                project: entry.kind === 'payout' ? null : (suggestion.projectId || null),
                cleared: 'cleared',
                tags: entry.kind === 'payout' ? [] : suggestion.tags.map((t) => t._id),
                notes: entry.notes,
                importedId,
                sortOrder: sortOrder--
            });
            created++;
        } catch (err) {
            logger.error(`Stripe sync: failed to save ${importedId}: ${err.message}`);
            warnings.push(`Couldn't save ${importedId}: ${err.message}`);
        }
    }
    return created;
}

// Turns each unlinked payout leg into a transfer with your bank account. When
// the bank's deposits are imported elsewhere (bankDepositsImported), the leg
// waits for the matching deposit to appear and the two are paired up, so the
// deposit is never also counted as income. Otherwise the sync adds the bank
// side itself. Only touches the transfer fields of existing rows.
async function reconcilePayouts(connection, warnings) {
    if (!connection.payoutAccount) return 0;
    // Pairing a payout needs a bank side that exists and is a different account: with the same account every payout
    // would become a transfer inside it, and with a deleted one the deposit (or the leg's transferAccount) would point
    // at nothing. Say so on the connection instead of writing orphan rows on every sync.
    if (String(connection.payoutAccount) === String(connection.account)) {
        warnings.push('The payout account is the same as the Stripe account, so payouts were not paired. Choose a different payout account.');
        return 0;
    }
    if (!(await accountsDb.findById(connection.payoutAccount, connection.owner))) {
        warnings.push('The payout account no longer exists, so payouts were not paired. Choose another one.');
        return 0;
    }
    const ownerId = connection.owner;
    const legs = await Transaction.find({
        owner: ownerId, account: connection.account, importedId: /^stripe:.+:payout$/, transferId: null
    }).sort({ date: 1 }).exec();

    let linked = 0;
    let waiting = 0;
    for (const leg of legs) {
        const amountCents = Math.abs(leg.amountCents);
        let depositId;

        if (connection.bankDepositsImported) {
            const deposit = await Transaction.findOne({
                owner: ownerId,
                account: connection.payoutAccount,
                amountCents,
                transferId: null,
                transferAccount: null,
                'splits.0': { $exists: false },
                date: {
                    $gte: new Date(leg.date.getTime() - PAYOUT_MATCH_BEFORE_DAYS * DAY_MS),
                    $lte: new Date(leg.date.getTime() + PAYOUT_MATCH_AFTER_DAYS * DAY_MS)
                }
            }).sort({ date: 1 }).exec();
            if (!deposit) {
                waiting++;
                if (Date.now() - leg.date.getTime() > UNMATCHED_PAYOUT_WARN_DAYS * DAY_MS) {
                    warnings.push(`The ${(amountCents / 100).toFixed(2)} payout on ${leg.date.toISOString().slice(0, 10)} has no matching deposit in your bank account yet.`);
                }
                continue;
            }
            depositId = deposit._id;
        } else {
            const created = await transactionsDb.create({
                owner: ownerId,
                account: connection.payoutAccount,
                date: leg.date,
                amountCents,
                cleared: 'cleared',
                notes: 'Stripe payout'
            });
            depositId = created._id;
        }

        const transferId = new mongoose.Types.ObjectId();
        const clearFields = { category: null, payee: null, tags: [], splits: [] };
        await Transaction.updateOne({ _id: leg._id, owner: ownerId }, { $set: { transferAccount: connection.payoutAccount, transferId, ...clearFields } }).exec();
        await Transaction.updateOne({ _id: depositId, owner: ownerId }, { $set: { transferAccount: connection.account, transferId, ...clearFields } }).exec();
        linked++;
    }
    if (waiting) logger.info(`Stripe sync: ${waiting} payout(s) waiting for a matching bank deposit (connection ${connection._id}).`);
    return linked;
}

async function syncConnection(connection) {
    const warnings = [];
    try {
        const key = connectionsDb.readKey(connection);
        if (!key) throw new Error('The stored Stripe key could not be read. Enter it again.');
        // The mirror account may have been deleted since; importing into a
        // missing account would orphan the rows.
        if (!(await accountsDb.findById(connection.account, connection.owner))) {
            throw new Error('The account that mirrors your Stripe balance no longer exists. Disconnect and connect again.');
        }

        const nowSec = Math.floor(Date.now() / 1000);
        const createdGte = connection.lastCreated
            ? connection.lastCreated - SYNC_OVERLAP_DAYS * DAY
            : nowSec - INITIAL_BACKFILL_DAYS * DAY;
        const balanceTransactions = await listBalanceTransactions(key, { createdGte });

        const created = await importEntries(connection, balanceTransactions, warnings);
        const linkedPayouts = await reconcilePayouts(connection, warnings);

        const newest = balanceTransactions.reduce((max, bt) => Math.max(max, bt.created), connection.lastCreated || 0);
        await connectionsDb.updateSyncResult(connection._id, {
            status: 'ok',
            error: warnings.length ? warnings.join('; ') : null,
            lastCreated: newest || null
        });
        return { created, linkedPayouts, warnings };
    } catch (err) {
        logger.error(`Stripe sync failed for connection ${connection._id}: ${err.message}`);
        await connectionsDb.updateSyncResult(connection._id, { status: 'error', error: err.message });
        throw err;
    }
}

module.exports = { syncConnection, reconcilePayouts };
