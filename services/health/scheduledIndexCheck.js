// The unique { schedule, scheduleOccurrenceDate, account } index on transactions (models/transaction.js) is what
// stops two overlapping runs from posting the same schedule occurrence twice. An install that already holds
// duplicate rows can't build it, and Mongoose only reports that as a rejected index build, so without this the app
// would start normally with no backstop and nobody would know. This tries to build the index at boot; on failure
// it counts the duplicates and raises an admin-visible issue that names the fix.
const Transaction = require('../../models/transaction');
const startupIssues = require('./startupIssues');
const logger = require('../../utils/logger');

const KEY = 'scheduled-transactions-index';

const isDuplicateKey = (err) => !!err && (err.code === 11000 || err.codeName === 'DuplicateKey' || /E11000/.test(String(err.message)));

// Number of schedule occurrences that have more than one row on the same account.
async function countDuplicateOccurrences() {
    const groups = await Transaction.aggregate([
        { $match: { schedule: { $type: 'objectId' }, scheduleOccurrenceDate: { $type: 'date' } } },
        { $group: { _id: { schedule: '$schedule', occ: '$scheduleOccurrenceDate', account: '$account' }, count: { $sum: 1 } } },
        { $match: { count: { $gt: 1 } } },
        { $count: 'groups' }
    ]);
    return groups.length ? groups[0].groups : 0;
}

// Returns the issue message if the index could not be built, else null. Never throws.
async function checkScheduledTransactionIndex() {
    try {
        await Transaction.createIndexes();
        startupIssues.clear(KEY);
        return null;
    } catch (err) {
        let message;
        if (isDuplicateKey(err)) {
            let count = null;
            try { count = await countDuplicateOccurrences(); } catch (countErr) { /* the message below still helps */ }
            message = `Duplicate scheduled transactions were found${count ? ` (${count} occurrence${count === 1 ? '' : 's'})` : ''}, so the protection against posting a schedule twice is off. `
                + 'Run "node scripts/dedupeScheduledTransactions.js" (a dry run that lists what it would remove), then again with --apply, then restart. '
                + 'In Docker: docker compose exec app node scripts/dedupeScheduledTransactions.js';
        } else {
            message = `The index that protects against posting a schedule twice could not be built: ${err.message}`;
        }
        logger.error(message);
        startupIssues.add(KEY, message);
        return message;
    }
}

module.exports = { checkScheduledTransactionIndex, countDuplicateOccurrences, KEY };
